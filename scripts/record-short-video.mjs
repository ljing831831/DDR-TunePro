#!/usr/bin/env node
/**
 * DDR-TunePro 30-Second Warm-Paper Hardware Hook Film Renderer.
 *
 * Inspired by Braun / Teenage Engineering industrial-instrument aesthetics:
 *   - Warm lab-paper backdrop (#f7f6f2), deep charcoal typography (#1f221e),
 *     vermilion action accent (#d84315), emerald pass indicator (#006c57).
 *   - 2.5D dark-green PCB (SoC + LPDDR4 BGA, L1 copper microstrip, L3 buried stripline,
 *     gold vias, exploded 6-layer cutaway, C1 serpentine arc growth) paired with a
 *     cream-white physical oscilloscope OLED box.
 *   - 5 crisp beats in ~30 seconds (1280x720, 24fps, H.264 + AAC, < 8 MB) built for
 *     instant WeChat/social sharing and inline playback on GitHub Pages.
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    outPath: path.join(REPO_ROOT, 'docs', 'assets', 'demo-short.mp4'),
    copyPath: null,
    ttsDir: process.env.KOKORO_TTS_DIR ? path.resolve(process.env.KOKORO_TTS_DIR) : null,
    sid: 50,
    speed: 1.18,
    fps: 24
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) opts.outPath = path.resolve(argv[++i]);
    else if (a === '--copy' && argv[i + 1]) opts.copyPath = path.resolve(argv[++i]);
    else if (a === '--tts-dir' && argv[i + 1]) opts.ttsDir = path.resolve(argv[++i]);
    else if (a === '--sid' && argv[i + 1]) opts.sid = Number(argv[++i]);
    else if (a === '--speed' && argv[i + 1]) opts.speed = Number(argv[++i]) || 1.18;
    else if (a === '--fps' && argv[i + 1]) opts.fps = Number(argv[++i]) || 24;
  }
  return opts;
}

function detectMp4Codecs(fp) {
  const b = fs.readFileSync(fp);
  let video = 'unknown', audio = 'none';
  for (const c of ['avc1', 'hvc1', 'vp09', 'av01']) if (b.includes(Buffer.from(c, 'ascii'))) { video = c; break; }
  for (const c of ['mp4a', 'Opus', 'opus']) if (b.includes(Buffer.from(c, 'ascii'))) { audio = c; break; }
  return { video, audio };
}

async function synthesizeClips(beats, { ttsDir, sid, speed }) {
  if (!ttsDir) throw new Error('Specify --tts-dir or KOKORO_TTS_DIR');
  const sherpaEntry = path.join(ttsDir, 'node_modules/sherpa-onnx-node/sherpa-onnx.js');
  const modelDir = path.join(ttsDir, 'kokoro-int8-multi-lang-v1_1');
  const sherpaMod = await import(pathToFileURL(sherpaEntry).href);
  const sherpa = sherpaMod.default || sherpaMod;
  const customLex = path.join(modelDir, 'lexicon-custom-zh.txt');
  const zhLex = fs.existsSync(customLex) ? customLex : path.join(modelDir, 'lexicon-zh.txt');

  const tts = new sherpa.OfflineTts({
    model: {
      kokoro: {
        model: path.join(modelDir, 'model.int8.onnx'),
        voices: path.join(modelDir, 'voices.bin'),
        tokens: path.join(modelDir, 'tokens.txt'),
        dictDir: path.join(modelDir, 'dict'),
        lexicon: `${path.join(modelDir, 'lexicon-us-en.txt')},${zhLex}`
      },
      numThreads: 4,
      debug: 0,
      provider: 'cpu'
    },
    ruleFsts: `${path.join(modelDir, 'phone-zh.fst')},${path.join(modelDir, 'date-zh.fst')},${path.join(modelDir, 'number-zh.fst')}`,
    maxNumSentences: 1
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_short30_'));
  const clips = [];
  try {
    for (let i = 0; i < beats.length; i++) {
      const audio = tts.generate({ text: beats[i].speech, sid, speed });
      const wp = path.join(tmpDir, `b_${i}.wav`);
      sherpa.writeWave(wp, { samples: audio.samples, sampleRate: audio.sampleRate });
      const durSec = audio.samples.length / audio.sampleRate;
      console.log(`[Short30 TTS ${i + 1}/${beats.length}] ${beats[i].id}: ${durSec.toFixed(2)}s`);
      clips.push({ buf: fs.readFileSync(wp), durSec });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return clips;
}

function findChrome() {
  for (const c of [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean)) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Chrome not found');
}

class Cdp {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.nid = 1; this.pend = new Map(); }
  async connect() {
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pend.has(m.id)) {
        const { resolve, reject } = this.pend.get(m.id);
        this.pend.delete(m.id);
        if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nid++;
    return new Promise((resolve, reject) => {
      this.pend.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

function buildShortHtml(beats, fps) {
  const safeBeats = JSON.stringify(beats).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /></head>
<body style="margin:0;background:#f7f6f2;overflow:hidden">
<canvas id="c" width="1280" height="720"></canvas>
<script>
const W = 1280, H = 720, FPS = ${fps};
const BEATS = ${safeBeats};
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut = (t) => { const x = clamp01(t); return x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2; };
const lerp = (a, b, t) => a + (b - a) * clamp01(t);

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawPaperBg() {
  ctx.fillStyle = '#f7f6f2';
  ctx.fillRect(0, 0, W, H);
  // Ultra-subtle architectural drafting grid
  ctx.strokeStyle = 'rgba(31, 34, 30, 0.045)';
  ctx.lineWidth = 1;
  for (let x = 40; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 40; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
}

function drawOledTester(x, y, w, h, ledCol, bigText, bigCol, subText, badgeText) {
  ctx.save();
  // Soft physical drop shadow on warm lab bench
  ctx.shadowColor = 'rgba(28, 32, 26, 0.16)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 14;
  rr(x, y, w, h, 26);
  ctx.fillStyle = '#ece9e0';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#cbc7bb'; ctx.lineWidth = 2; ctx.stroke();

  // Top status LED + speaker grille vents
  ctx.beginPath(); ctx.arc(x + 30, y + 26, 7, 0, Math.PI * 2);
  ctx.fillStyle = ledCol; ctx.fill();
  ctx.fillStyle = '#b4b0a3';
  for (let i = 0; i < 6; i++) {
    rr(x + w - 76 + i * 9, y + 19, 4, 14, 2); ctx.fill();
  }

  // Dark OLED screen recessed bezel
  rr(x + 22, y + 48, w - 44, h - 122, 16);
  ctx.fillStyle = '#121816'; ctx.fill();
  ctx.strokeStyle = '#2a3330'; ctx.lineWidth = 2; ctx.stroke();

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = bigCol;
  ctx.font = '800 38px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText(bigText, x + w / 2, y + 48 + (h - 122) * 0.44);
  ctx.fillStyle = '#a3b3ac';
  ctx.font = '600 17px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText(subText, x + w / 2, y + 48 + (h - 122) * 0.78);

  // Bottom physical binding posts / channel badge
  ctx.fillStyle = '#4b4e47';
  ctx.font = '700 15px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText(badgeText, x + w / 2, y + h - 36);
  ctx.textAlign = 'left';
  ctx.restore();
}

// Draw crisp 2.5D dark-emerald physical PCB with BGA SoC + LPDDR4 + glowing DQ0/DM0 traces + optional C1 meander + optional 6-layer explode!
function drawPhysicalBoard(bx, by, bw, bh, opts) {
  const { morph = 0, explode = 0, pulseFracDq = 0, pulseFracDm = 0, showGap = false, showSync = false } = opts;
  ctx.save();

  // Board drop shadow
  ctx.shadowColor = 'rgba(18, 28, 22, 0.22)';
  ctx.shadowBlur = 34; ctx.shadowOffsetY = 18;
  rr(bx, by + explode * 36, bw, bh, 20);
  ctx.fillStyle = '#144434'; // Classic high-precision emerald solder mask!
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#0d3125'; ctx.lineWidth = 3; ctx.stroke();

  // Board edge thickness bevel (2.5D FR-4 core visible on bottom edge)
  ctx.fillStyle = '#7e6a40';
  ctx.fillRect(bx + 12, by + bh + explode * 36 - 2, bw - 24, 9);

  // Corner mounting holes (gold ENIG rings)
  for (const [mx, my] of [[bx + 22, by + 22 + explode * 36], [bx + bw - 22, by + 22 + explode * 36], [bx + 22, by + bh - 22 + explode * 36], [bx + bw - 22, by + bh - 22 + explode * 36]]) {
    ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2); ctx.fillStyle = '#d4a64a'; ctx.fill();
    ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.fillStyle = '#f7f6f2'; ctx.fill();
  }

  // Exploded inner L3 FR-4 dielectric slice sliding slightly above/between when explode > 0!
  if (explode > 0.05) {
    const sy = by + bh * 0.44 + explode * 18;
    rr(bx + 16, sy, bw - 32, 92, 12);
    ctx.fillStyle = 'rgba(182, 148, 72, ' + (0.28 * explode).toFixed(2) + ')'; ctx.fill();
    ctx.strokeStyle = 'rgba(245, 198, 92, ' + (0.85 * explode).toFixed(2) + ')';
    ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fde68a'; ctx.font = '700 15px "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('L3 内层带状线 · FR-4 全埋 · 145.6 mm/ns (慢 19%)', bx + bw / 2, sy + 28);
    ctx.textAlign = 'left';
  }

  // Left SoC BGA & Right LPDDR4 BGA matte obsidian packages
  const chipY = by + 44 + explode * 10;
  const drawChip = (cx, cy, cw, ch, title, sub) => {
    rr(cx, cy, cw, ch, 10);
    ctx.fillStyle = '#202422'; ctx.fill();
    ctx.strokeStyle = '#3c4340'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + 14, cy + 14, 3.5, 0, Math.PI * 2); ctx.fillStyle = '#6f7872'; ctx.fill();
    ctx.fillStyle = '#e6eae6'; ctx.font = '800 17px "Inter", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(title, cx + cw / 2, cy + ch / 2 - 10);
    ctx.fillStyle = '#8b9690'; ctx.font = '600 13px "Inter", sans-serif';
    ctx.fillText(sub, cx + cw / 2, cy + ch / 2 + 12);
    ctx.textAlign = 'left';
  };
  drawChip(bx + 34, chipY, 104, bh - 88, 'SoC', 'U1');
  drawChip(bx + bw - 138, chipY, 104, bh - 88, 'LPDDR4', 'U2');

  // Traces geometry
  const x0 = bx + 138, x1 = bx + bw - 138;
  const yDq = by + 114 - explode * 22;
  const yDm = by + bh - 104 + explode * 42;

  // Build DQ0 C1 meander path
  const dqPts = [];
  const lobeStart = x0 + (x1 - x0) * 0.22;
  const lobeSpan = (x1 - x0) * 0.56;
  const amp = 44 * morph;
  for (let i = 0; i <= 140; i++) {
    const u = i / 140;
    const px = x0 + (x1 - x0) * u;
    let py = yDq;
    if (amp > 0.2 && px >= lobeStart && px <= lobeStart + lobeSpan) {
      const local = ((px - lobeStart) / lobeSpan) * 4;
      const env = Math.sin(Math.min(1, (px - lobeStart) / 14) * Math.PI / 2) *
                  Math.sin(Math.min(1, (lobeStart + lobeSpan - px) / 14) * Math.PI / 2);
      py = yDq - Math.sin(local * Math.PI * 2) * amp * env;
    }
    dqPts.push([px, py]);
  }
  const samplePts = (pts, frac) => {
    const f = clamp01(frac);
    let tot = 0; const acc = [0];
    for (let i = 1; i < pts.length; i++) { tot += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]); acc.push(tot); }
    const tgt = tot * f;
    for (let i = 1; i < acc.length; i++) {
      if (acc[i] >= tgt) {
        const r = (tgt - acc[i-1]) / Math.max(1e-6, acc[i] - acc[i-1]);
        return [pts[i-1][0] + (pts[i][0] - pts[i-1][0])*r, pts[i-1][1] + (pts[i][1] - pts[i-1][1])*r];
      }
    }
    return pts[pts.length - 1];
  };

  // DQ0 top microstrip trace (bright warm copper-cyan)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#38d9c0'; ctx.lineWidth = 6;
  ctx.beginPath(); dqPts.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }); ctx.stroke();

  // DM0 buried inner trace (dashed subtle bronze-amber + 2 ENIG gold vias!)
  ctx.save();
  ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 6;
  if (explode < 0.3) ctx.setLineDash([12, 6]);
  ctx.beginPath(); ctx.moveTo(x0, yDm); ctx.lineTo(x1, yDm); ctx.stroke();
  ctx.restore();

  // 2 ENIG gold vias on DM0
  for (const vx of [x0 + 54, x1 - 54]) {
    if (explode > 0.05) {
      // Vertical Z-barrel cylinder drawn when exploded!
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(vx, yDq + 24); ctx.lineTo(vx, yDm); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(vx, yDm, 10, 0, Math.PI * 2); ctx.fillStyle = '#e5b954'; ctx.fill();
    ctx.beginPath(); ctx.arc(vx, yDm, 4.5, 0, Math.PI * 2); ctx.fillStyle = '#144434'; ctx.fill();
  }

  // Labels on board silkscreen (placed cleanly above C1 wave crest!)
  ctx.fillStyle = '#d1fae5'; ctx.font = '700 15px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText(morph > 0.5 ? 'DQ0 · 外层 54.04 mm (+8.32)' : 'DQ0 · 外层空气边 45.72 mm', x0 + 6, yDq - 20 - amp * 1.15);
  ctx.fillStyle = '#fde68a';
  ctx.fillText('DM0 · 内层全埋 45.72 mm + 2 过孔', x0 + 6, yDm + 28);

  // Glowing pulses
  const drawPulse = (px, py, col) => {
    const g = ctx.createRadialGradient(px, py, 2, px, py, 26);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, 26, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(px, py, 9, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 2.8; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  };
  if (pulseFracDq > 0) {
    const p1 = samplePts(dqPts, pulseFracDq);
    drawPulse(p1[0], p1[1], '#4ee6d2');
  }
  if (pulseFracDm > 0) {
    drawPulse(lerp(x0, x1, pulseFracDm), yDm, '#fbbf24');
  }

  // Gap bracket callout
  if (showGap) {
    const lagX = lerp(x0, x1, 270.82 / 320.08);
    ctx.save();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = '#ff6b4a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(lagX, yDm - 26); ctx.lineTo(x1, yDm - 26); ctx.stroke();
    ctx.restore();
    rr(lagX - 74, yDm - 72, 168, 38, 10);
    ctx.fillStyle = '#d84315'; ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '800 18px "Inter", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('晚到 49.26 ps', lagX + 10, yDm - 53);
    ctx.textAlign = 'left';
  }
  if (showSync) {
    rr(x1 - 180, (yDq + yDm) / 2 - 20, 174, 40, 10);
    ctx.fillStyle = '#006c57'; ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '800 18px "Inter", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('✔ 同步抵达 0.00 ps', x1 - 93, (yDq + yDm) / 2);
    ctx.textAlign = 'left';
  }
  ctx.restore();
}

function drawCaption(text) {
  if (!text) return;
  ctx.save();
  ctx.font = '700 22px "Noto Sans SC", "Microsoft YaHei", sans-serif';
  const tw = Math.min(W - 120, ctx.measureText(text).width + 44);
  const bx = (W - tw) / 2, by = H - 64;
  rr(bx, by, tw, 44, 10);
  ctx.fillStyle = 'rgba(31, 34, 30, 0.90)'; ctx.fill();
  ctx.fillStyle = '#f7f6f2';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, by + 22.5, W - 150);
  ctx.restore();
}

function renderBeat0_Paradox(p) {
  drawPaperBg();
  // Giant warm-paper headline left
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1f221e'; ctx.font = '900 58px "Noto Sans SC", sans-serif';
  ctx.fillText('明明', 64, 54);
  ctx.fillStyle = '#d84315'; ctx.fillText('一样长', 184, 54);
  ctx.fillStyle = '#1f221e'; ctx.fillText('，', 362, 54);
  ctx.fillText('信号却晚到了。', 64, 124);

  const raceP = clamp01((p - 0.14) / 0.56);
  const tPs = raceP < 0.78 ? 270.82 * (raceP / 0.78) : 270.82;
  const fDq = Math.min(1, tPs / 270.82);
  const fDm = Math.min(1, tPs / 320.08);
  const frozen = raceP >= 0.78;

  drawPhysicalBoard(64, 224, 780, 386, {
    pulseFracDq: p > 0.14 ? fDq : 0,
    pulseFracDm: p > 0.14 ? fDm : 0,
    showGap: frozen
  });
  drawOledTester(
    876, 224, 340, 386,
    frozen ? '#d84315' : '#10b981',
    frozen ? '晚到 49.26 ps' : '✓ DRC 0 报错',
    frozen ? '#ff7c57' : '#5ef0be',
    frozen ? '超出 LPDDR4 10 ps 限值' : '2D 长度差 0.00 mm',
    '45.72 mm = 45.72 mm'
  );
}

function renderBeat1_Stackup(p) {
  drawPaperBg();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1f221e'; ctx.font = '900 54px "Noto Sans SC", sans-serif';
  ctx.fillText('外层空气，内层全埋。', 64, 54);
  ctx.fillStyle = '#d84315'; ctx.font = '800 38px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText('速度差 19%  ·  再加 2 颗 Z 向过孔', 64, 126);

  const exp = easeInOut(clamp01(p / 0.45));
  drawPhysicalBoard(64, 224, 780, 370, { explode: exp, pulseFracDq: 1, pulseFracDm: 270.82 / 320.08, showGap: true });
  drawOledTester(
    876, 224, 340, 370,
    '#f59e0b',
    '173 vs 146',
    '#fcd34d',
    'mm/ns · 外层 vs 内层',
    'JLC06161H 六层板实算'
  );
}

function renderBeat2_Fix(p) {
  drawPaperBg();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1f221e'; ctx.font = '900 54px "Noto Sans SC", sans-serif';
  ctx.fillText('按皮秒绕出 ', 64, 54);
  ctx.fillStyle = '#006c57'; ctx.fillText('C¹ 圆弧', 348, 54);
  ctx.fillStyle = '#1f221e'; ctx.fillText('，', 540, 54);
  ctx.fillText('两路同步抵达。', 64, 122);

  const morph = easeInOut(clamp01((p - 0.10) / 0.35));
  const race = p > 0.46 ? clamp01((p - 0.46) / 0.38) : 0;
  const done = race >= 0.98;

  drawPhysicalBoard(64, 224, 780, 386, {
    morph,
    pulseFracDq: race,
    pulseFracDm: race,
    showSync: done
  });
  drawOledTester(
    876, 224, 340, 386,
    done ? '#10b981' : '#f59e0b',
    done ? '✓ 0.00 ps' : '+8.32 mm',
    done ? '#5ef0be' : '#fcd34d',
    done ? '54 项未改图元哈希锁死' : '自动合成避障圆弧中...',
    '直接写回 .epcb2 工程'
  );
}

function renderBeat3_Proof(p) {
  drawPaperBg();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#1f221e'; ctx.font = '900 52px "Noto Sans SC", sans-serif';
  ctx.fillText('不靠嘴说，实机原生重开复验。', 64, 78);

  const cards = [
    { k: '嘉立创 EDA 无头重开', v: '4 / 4 DRC=0', s: '铺铜全重建 · 飞线归零 · 格式 0 错', col: '#006c57', a: easeOut(p / 0.25) },
    { k: '独立 ngspice-47 复证', v: '仅差 0.1 ps', s: '同口径阶跃 t50 · 端接排序 ρ = 1.000', col: '#d84315', a: easeOut((p - 0.22) / 0.25) },
    { k: '开源高速实板盲测', v: '19,487 走线', s: 'OrangeCrab / Antmicro / ButterStick 0 断路', col: '#1f221e', a: easeOut((p - 0.44) / 0.25) }
  ];
  cards.forEach((c, i) => {
    const cx = 64 + i * 394, cy = 210;
    ctx.save(); ctx.globalAlpha = Math.max(0.15, c.a);
    rr(cx, cy + (1 - c.a) * 24, 366, 340, 22);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.strokeStyle = '#d3d0c6'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#55574f'; ctx.font = '700 20px "Noto Sans SC", sans-serif';
    ctx.fillText(c.k, cx + 28, cy + 44 + (1 - c.a) * 24);
    ctx.fillStyle = c.col; ctx.font = '900 46px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText(c.v, cx + 28, cy + 124 + (1 - c.a) * 24);
    ctx.fillStyle = '#55574f'; ctx.font = '500 18px "Noto Sans SC", sans-serif';
    ctx.fillText(c.s, cx + 28, cy + 236 + (1 - c.a) * 24, 310);
    ctx.restore();
  });
}

function renderBeat4_End(p) {
  drawPaperBg();
  const a = easeOut(p / 0.22);
  ctx.save(); ctx.globalAlpha = a;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  rr(W / 2 - 220, 124, 440, 44, 22);
  ctx.fillStyle = 'rgba(216, 67, 21, 0.10)'; ctx.fill();
  ctx.strokeStyle = 'rgba(216, 67, 21, 0.35)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#d84315'; ctx.font = '700 19px "Noto Sans SC", sans-serif';
  ctx.fillText('#嘉立创EDA AI生态热身赛 · MIT 开源', W / 2, 146);

  ctx.fillStyle = '#1f221e'; ctx.font = '900 92px "Inter", sans-serif';
  ctx.fillText('DDR-TunePro', W / 2, 268);

  ctx.fillStyle = '#d84315'; ctx.font = '800 46px "Noto Sans SC", sans-serif';
  ctx.fillText('等长，不等于等时。', W / 2, 376);

  rr(W / 2 - 360, 456, 720, 74, 16);
  ctx.fillStyle = '#1f221e'; ctx.fill();
  ctx.fillStyle = '#f7f6f2'; ctx.font = '700 28px "Consolas", "Inter", monospace';
  ctx.fillText('ljing831831.github.io/DDR-TunePro', W / 2, 493);

  ctx.fillStyle = '#55574f'; ctx.font = '600 22px "Noto Sans SC", sans-serif';
  ctx.fillText('网页点一下就能玩 · 本地一行命令 node tools/demo.mjs', W / 2, 578);
  ctx.restore();
}

const RENDERERS = [renderBeat0_Paradox, renderBeat1_Stackup, renderBeat2_Fix, renderBeat3_Proof, renderBeat4_End];

window.runShortEncode = async () => {
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 2000))]);
  const buffers = [];
  for (let i = 0; i < BEATS.length; i++) {
    buffers.push(await audioCtx.decodeAudioData(await (await fetch('/audio/' + i + '.wav')).arrayBuffer()));
  }
  const dest = audioCtx.createMediaStreamDestination();
  const totalMs = BEATS.reduce((s, b) => s + b.durationMs, 0);

  // Subtle light marimba-like rhythmic pulse (-26 dB) matching clean warm-paper hardware aesthetic
  const bed = audioCtx.createGain(); bed.gain.value = 0.036;
  const lpf = audioCtx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = 820;
  bed.connect(lpf); lpf.connect(dest);
  const notes = [261.63, 329.63, 392.00, 493.88, 392.00, 329.63, 293.66, 392.00];
  const step = 0.25;
  const t0 = audioCtx.currentTime + 0.05;
  for (let s = 0; s < Math.ceil((totalMs / 1000 + 1) / step); s++) {
    const t = t0 + s * step;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(notes[s % notes.length], t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(s % 2 === 0 ? 0.28 : 0.14, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + step * 0.85);
    o.connect(g); g.connect(bed); o.start(t); o.stop(t + step);
  }

  const vStream = canvas.captureStream(FPS);
  const stream = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) || 'video/mp4';
  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1900000, audioBitsPerSecond: 128000 });
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });

  RENDERERS[0](0);
  rec.start(1000);
  const startWall = performance.now();
  let beforeMs = 0;

  for (let i = 0; i < BEATS.length; i++) {
    const b = BEATS[i];
    const segStart = beforeMs, segEnd = beforeMs + b.durationMs;
    const src = audioCtx.createBufferSource();
    src.buffer = buffers[i];
    const vg = audioCtx.createGain(); vg.gain.value = 1.15;
    src.connect(vg); vg.connect(dest);
    src.start(audioCtx.currentTime + 0.08);

    while (true) {
      const now = performance.now() - startWall;
      if (now >= segEnd) break;
      const p = clamp01((now - segStart) / b.durationMs);
      RENDERERS[i](p);
      drawCaption(b.caption);
      ctx.fillStyle = 'rgba(31, 34, 30, 0.10)'; ctx.fillRect(0, H - 5, W, 5);
      ctx.fillStyle = '#d84315'; ctx.fillRect(0, H - 5, Math.round(W * clamp01(now / totalMs)), 5);
      await new Promise((r) => setTimeout(r, Math.round(1000 / FPS)));
    }
    beforeMs = segEnd;
  }

  bed.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
  await new Promise((r) => setTimeout(r, 400));
  rec.stop();
  await stopped;

  const blob = new Blob(chunks, { type: rec.mimeType || mime });
  const up = await (await fetch('/upload-mp4', { method: 'POST', body: blob })).json();
  return { mime: rec.mimeType || mime, bytes: blob.size, totalSec: +(totalMs / 1000).toFixed(1), ...up };
};
</script>
</body></html>`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });

  const beats = [
    {
      id: 'paradox',
      caption: '两条完全等长的走线，DRC 零报错，打板回来却起不来？',
      speech: '两条完全等长的走线，都是45.72毫米，嘉立创 D R C 零报错。但打板回来，照样起不来。'
    },
    {
      id: 'stackup',
      caption: '外层走空气边，内层全埋介质，速度相差 19%，硬生生晚到 49.26 ps',
      speech: '剖开六层板就懂了：外层贴空气，内层埋在板子里，速度相差近百分之十九，硬生生晚到49.26皮秒。'
    },
    {
      id: 'fix',
      caption: '点一下按皮秒绕圆弧：自动延长外层快线 8.32 mm，同步抵达 0.00 ps',
      speech: '点一下按皮秒绕圆弧，程序把外层快线自动拉长8.32毫米，两路信号同步抵达，直接写回工程。'
    },
    {
      id: 'proof',
      caption: '4/4 嘉立创原生重开 DRC=0 · 独立 ngspice 复证仅差 0.1 ps · 3 块开源实板',
      speech: '四套工程全过嘉立创原生重开，D R C 归零，独立仿真器复证仅相差零点一皮秒。'
    },
    {
      id: 'end',
      caption: 'DDR-TunePro · 网页点一下就能试 · MIT 开源 · #嘉立创EDA AI生态热身赛',
      speech: 'D D R Tune Pro，点开网页就能试。等长，不等于等时。'
    }
  ];

  const clips = await synthesizeClips(beats, opts);
  let tot = 0;
  for (let i = 0; i < beats.length; i++) {
    beats[i].durationMs = Math.max(4600, Math.ceil(clips[i].durSec * 1000) + 650);
    tot += beats[i].durationMs;
  }
  console.log(`[Short30] Total duration = ${(tot / 1000).toFixed(1)}s`);

  const html = buildShortHtml(beats, opts.fps);
  const srv = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
    const ma = req.url?.match(/^\/audio\/(\d+)\.wav$/);
    if (ma && clips[Number(ma[1])]) { res.writeHead(200, { 'Content-Type': 'audio/wav' }); res.end(clips[Number(ma[1])].buf); return; }
    if (req.url === '/upload-mp4' && req.method === 'POST') {
      const ws = fs.createWriteStream(opts.outPath);
      let bytes = 0; req.on('data', (d) => { bytes += d.length; }); req.pipe(ws);
      ws.on('finish', () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ saved: true, bytes })); });
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_short30_chr_'));
  const chrome = spawn(findChrome(), [
    '--headless=new', '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0',
    '--no-first-run', '--disable-gpu-sandbox', '--window-size=1280,720',
    `--user-data-dir=${userData}`, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  try {
    let stderr = '';
    const wsBase = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Chrome timeout')), 20000);
      chrome.stderr.on('data', (c) => {
        stderr += c;
        const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(t); resolve(m[1].replace(/^ws:/, 'http:').replace(/\/devtools\/.*/, '')); }
      });
    });
    const tab = (await (await fetch(`${wsBase}/json/list`)).json()).find((x) => x.type === 'page');
    const cdp = new Cdp(tab.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await new Promise((r) => setTimeout(r, 700));
    const enc = await cdp.evalJs('window.runShortEncode()');
    cdp.close();

    if (opts.copyPath) {
      fs.mkdirSync(path.dirname(opts.copyPath), { recursive: true });
      fs.copyFileSync(opts.outPath, opts.copyPath);
    }
    const codecs = detectMp4Codecs(opts.outPath);
    const sizeMB = +(fs.statSync(opts.outPath).size / (1024 * 1024)).toFixed(2);
    console.log(JSON.stringify({ ok: true, outPath: opts.outPath, copyPath: opts.copyPath, sizeMB, codecs, enc }, null, 2));
  } finally {
    chrome.kill();
    await new Promise((r) => srv.close(r));
    await new Promise((r) => setTimeout(r, 300));
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => { console.error(err); process.exit(1); });

#!/usr/bin/env node
/**
 * DDR-TunePro Flagship Motion-Graphics Product Launch Film Renderer.
 *
 * Renders a smooth kinetic 1600x900 H.264 + AAC product launch video driven by live
 * benchmark/test/ngspice JSON artifacts, animated hardware instruments (dual-trace
 * race, C1 meander growth, animated cursor clicks, PRBS-7 oscilloscope eye morphing,
 * Case 4 collision zoom, and 3-pillar proof cards), studio neural Chinese voiceover
 * (Kokoro-82M v1.1-zh via sherpa-onnx-node when available, falling back to WinRT TTS),
 * subtle ambient chord bed, and synchronized .srt subtitles.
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
    outPath: path.join(REPO_ROOT, 'output', 'DDR-TunePro_launch_v2.mp4'),
    srtPath: path.join(REPO_ROOT, 'output', 'DDR-TunePro_launch_v2.srt'),
    ttsDir: process.env.KOKORO_TTS_DIR ? path.resolve(process.env.KOKORO_TTS_DIR) : null,
    testLogPath: null,
    summaryPath: path.join(REPO_ROOT, 'output/benchmarks/benchmark-summary.json'),
    ngspicePath: path.join(REPO_ROOT, 'docs/validation/ngspice-crosscheck.json'),
    previewDir: path.join(REPO_ROOT, 'output', 'launch_video_previews'),
    sid: 50,
    speed: 1.14,
    fps: 30
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) opts.outPath = path.resolve(argv[++i]);
    else if (a === '--srt' && argv[i + 1]) opts.srtPath = path.resolve(argv[++i]);
    else if (a === '--tts-dir' && argv[i + 1]) opts.ttsDir = path.resolve(argv[++i]);
    else if (a === '--test-log' && argv[i + 1]) opts.testLogPath = path.resolve(argv[++i]);
    else if (a === '--preview-dir' && argv[i + 1]) opts.previewDir = path.resolve(argv[++i]);
    else if (a === '--sid' && argv[i + 1]) opts.sid = Number(argv[++i]);
    else if (a === '--fps' && argv[i + 1]) opts.fps = Number(argv[++i]) || 30;
  }
  return opts;
}

function readTextAuto(fp) {
  if (!fp || !fs.existsSync(fp)) return '';
  const b = fs.readFileSync(fp);
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return b.slice(2).toString('utf16le');
  if (b.length >= 4 && b[1] === 0x00 && b[3] === 0x00) return b.toString('utf16le');
  return b.toString('utf8');
}

function parseTestStats(logPath) {
  const txt = readTextAuto(logPath);
  const get = (k) => {
    const m = txt.match(new RegExp(`^[ℹ#]\\s+${k}\\s+(\\d+)`, 'm'));
    return m ? Number(m[1]) : null;
  };
  const tests = get('tests');
  const pass = get('pass');
  const fail = get('fail') ?? 0;
  const skipped = get('skipped') ?? 0;
  return tests != null && pass != null ? { tests, pass, fail, skipped } : null;
}

function detectMp4Codecs(fp) {
  const b = fs.readFileSync(fp);
  let video = 'unknown';
  for (const c of ['avc1', 'hvc1', 'vp09', 'av01']) {
    if (b.includes(Buffer.from(c, 'ascii'))) { video = c; break; }
  }
  let audio = 'none';
  for (const c of ['mp4a', 'Opus', 'opus']) {
    if (b.includes(Buffer.from(c, 'ascii'))) { audio = c; break; }
  }
  return { video, audio };
}

function formatSrtTime(ms) {
  const t = Math.max(0, Math.round(ms));
  const h = String(Math.floor(t / 3600000)).padStart(2, '0');
  const m = String(Math.floor((t % 3600000) / 60000)).padStart(2, '0');
  const s = String(Math.floor((t % 60000) / 1000)).padStart(2, '0');
  const msStr = String(t % 1000).padStart(3, '0');
  return `${h}:${m}:${s},${msStr}`;
}

async function synthesizeKokoroScenes(scenes, { ttsDir, sid, speed }) {
  if (!ttsDir) {
    throw new Error('请通过 --tts-dir 或环境变量 KOKORO_TTS_DIR 指定 Kokoro v1.1-zh + sherpa-onnx-node 目录');
  }
  const sherpaEntry = path.join(ttsDir, 'node_modules/sherpa-onnx-node/sherpa-onnx.js');
  const modelDir = path.join(ttsDir, 'kokoro-int8-multi-lang-v1_1');
  if (!fs.existsSync(sherpaEntry) || !fs.existsSync(path.join(modelDir, 'model.int8.onnx'))) {
    throw new Error(`Kokoro neural TTS not found in ${ttsDir}`);
  }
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_kokoro_scenes_'));
  const clips = [];
  try {
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const t0 = Date.now();
      const audio = tts.generate({ text: sc.speech, sid, speed });
      const wavPath = path.join(tmpDir, `scene_${i}.wav`);
      sherpa.writeWave(wavPath, { samples: audio.samples, sampleRate: audio.sampleRate });
      const buf = fs.readFileSync(wavPath);
      const durSec = audio.samples.length / audio.sampleRate;
      console.log(`[TTS ${i + 1}/${scenes.length}] ${sc.id}: ${durSec.toFixed(2)}s (${Date.now() - t0}ms)`);
      clips.push({ buf, durSec });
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
  throw new Error('Chrome/Edge not found');
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nid = 1;
    this.pend = new Map();
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pend.has(m.id)) {
        const { resolve, reject } = this.pend.get(m.id);
        this.pend.delete(m.id);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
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

function buildMotionStageHtml(scenes, data, fps) {
  const safeScenes = JSON.stringify(scenes).replace(/</g, '\\u003c');
  const safeData = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>DDR-TunePro Launch Film Renderer</title></head>
<body style="margin:0;background:#07111c;overflow:hidden">
<canvas id="c" width="1600" height="900"></canvas>
<script>
const W = 1600, H = 900, FPS = ${fps};
const SCENES = ${safeScenes};
const DATA = ${safeData};
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut = (t) => { const x = clamp01(t); return x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2; };
const lerp = (a, b, t) => a + (b - a) * clamp01(t);

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawDotGrid(dark = true) {
  ctx.fillStyle = dark ? 'rgba(94, 230, 210, 0.08)' : 'rgba(8, 127, 140, 0.07)';
  for (let x = 36; x < W; x += 40) {
    for (let y = 36; y < H; y += 40) ctx.fillRect(x, y, 2, 2);
  }
}

function drawCursor(x, y, clickPulse = 0) {
  ctx.save();
  if (clickPulse > 0) {
    const r = 10 + clickPulse * 34;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(78, 230, 210, ' + (1 - clickPulse).toFixed(2) + ')';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.translate(x, y);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0a1521';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 28);
  ctx.lineTo(7, 21);
  ctx.lineTo(13, 33);
  ctx.lineTo(18, 30);
  ctx.lineTo(12, 19);
  ctx.lineTo(22, 19);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawPulseDot(px, py, col, r = 10) {
  const g = ctx.createRadialGradient(px, py, 2, px, py, r * 3.1);
  g.addColorStop(0, col);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(px, py, r * 3.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fillStyle = col; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.stroke();
}

function drawTopChapterBar(sceneIdx, totalProg, lightMode) {
  const chapters = ['01 等长陷阱', '02 物理内核', '03 圆弧调优', '04 端接眼图', '05 物理底线', '06 独立复证', '07 在线体验'];
  ctx.save();
  ctx.fillStyle = lightMode ? 'rgba(246,248,251,0.92)' : 'rgba(8,17,27,0.86)';
  ctx.fillRect(0, 0, W, 56);
  ctx.strokeStyle = lightMode ? 'rgba(200,212,224,0.7)' : 'rgba(148,163,184,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, 56); ctx.lineTo(W, 56); ctx.stroke();

  // Left brand pill
  rr(32, 12, 32, 32, 8);
  ctx.fillStyle = '#0b1623'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(37, 28); ctx.lineTo(43, 28);
  ctx.arc(47, 28, 4, Math.PI, 0, false); ctx.arc(55, 28, 4, Math.PI, 0, true); ctx.lineTo(59, 28); ctx.stroke();
  ctx.fillStyle = lightMode ? '#102030' : '#f8fafc';
  ctx.font = '700 18px "Inter", "Noto Sans SC", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('DDR-TunePro', 76, 28);

  // Center chapter pills
  let cx = 310;
  chapters.forEach((lbl, idx) => {
    const active = idx === sceneIdx;
    const done = idx < sceneIdx;
    ctx.font = (active ? '700 ' : '500 ') + '14.5px "Noto Sans SC", sans-serif';
    const pw = ctx.measureText(lbl).width + 24;
    if (active) {
      rr(cx, 13, pw, 30, 15);
      ctx.fillStyle = lightMode ? '#0b1623' : 'rgba(78, 230, 210, 0.18)';
      ctx.fill();
      if (!lightMode) { ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 1.2; ctx.stroke(); }
    }
    ctx.fillStyle = active ? (lightMode ? '#5ee6d2' : '#5ee6d2') : done ? (lightMode ? '#087f8c' : '#94a3b8') : (lightMode ? '#94a3b8' : '#475569');
    ctx.fillText(lbl, cx + 12, 28.5);
    cx += pw + 10;
  });

  // Right tag
  ctx.fillStyle = lightMode ? '#087f8c' : '#8cf1d5';
  ctx.font = '600 14px "Noto Sans SC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('#嘉立创EDA AI生态热身赛', W - 32, 28.5);
  ctx.textAlign = 'left';

  // Bottom progress bar
  ctx.fillStyle = lightMode ? 'rgba(16,32,48,0.12)' : 'rgba(255,255,255,0.14)';
  ctx.fillRect(0, H - 5, W, 5);
  ctx.fillStyle = '#4ee6d2';
  ctx.fillRect(0, H - 5, Math.round(W * clamp01(totalProg)), 5);
  ctx.restore();
}

function drawCaption(text, lightMode) {
  if (!text) return;
  ctx.save();
  ctx.font = '600 24px "Noto Sans SC", "Microsoft YaHei", sans-serif';
  const maxW = W - 140;
  const tw = Math.min(maxW, ctx.measureText(text).width + 52);
  const bx = (W - tw) / 2, by = H - 76, bh = 54;
  rr(bx, by, tw, bh, 14);
  ctx.fillStyle = lightMode ? 'rgba(10, 21, 33, 0.92)' : 'rgba(8, 17, 27, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(78, 230, 210, 0.42)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, by + bh / 2 + 1, maxW - 28);
  ctx.restore();
}

function buildMeanderPts(x0, x1, yBase, morph) {
  const pts = [];
  const lobeStart = x0 + (x1 - x0) * 0.25;
  const lobeSpan = (x1 - x0) * 0.50;
  const lobes = 4;
  const amp = 62 * morph;
  for (let i = 0; i <= 180; i++) {
    const u = i / 180;
    const x = x0 + (x1 - x0) * u;
    let y = yBase;
    if (amp > 0.2 && x >= lobeStart && x <= lobeStart + lobeSpan) {
      const local = ((x - lobeStart) / lobeSpan) * lobes;
      const env = Math.sin(Math.min(1, (x - lobeStart) / 22) * Math.PI / 2) *
                  Math.sin(Math.min(1, (lobeStart + lobeSpan - x) / 22) * Math.PI / 2);
      y = yBase - Math.sin(local * Math.PI * 2) * amp * env;
    }
    pts.push([x, y]);
  }
  return pts;
}

function samplePath(pts, frac) {
  const f = clamp01(frac);
  let tot = 0;
  const acc = [0];
  for (let i = 1; i < pts.length; i++) {
    tot += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]);
    acc.push(tot);
  }
  const target = tot * f;
  for (let i = 1; i < acc.length; i++) {
    if (acc[i] >= target) {
      const r = (target - acc[i-1]) / Math.max(1e-6, acc[i] - acc[i-1]);
      return [pts[i-1][0] + (pts[i][0] - pts[i-1][0])*r, pts[i-1][1] + (pts[i][1] - pts[i-1][1])*r];
    }
  }
  return pts[pts.length - 1];
}

// ============================================================================
// SCENE RENDERERS (ALL 7 SCENES, SILKY 30FPS MOTION GRAPHICS)
// ============================================================================
function renderScene0_Hook(p) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#07111c'); grad.addColorStop(1, '#0e2033');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  drawDotGrid(true);

  const a1 = easeOut(p / 0.14);
  ctx.save(); ctx.globalAlpha = a1;
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 58px "Inter", "Noto Sans SC", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('45.72 mm  =  45.72 mm', 110, 108 + (1 - a1) * 18);

  rr(835, 114, 210, 48, 24);
  ctx.fillStyle = 'rgba(52, 211, 153, 0.16)'; ctx.fill();
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#6ee7b7';
  ctx.font = '700 22px "Noto Sans SC", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('✔ DRC 0 报错', 874, 139);
  ctx.restore();

  // Hardware trace stage
  const sx = 110, sy = 210, sw = 1380, sh = 390;
  rr(sx, sy, sw, sh, 22);
  ctx.fillStyle = 'rgba(8, 17, 27, 0.88)'; ctx.fill();
  ctx.strokeStyle = 'rgba(78, 230, 210, 0.25)'; ctx.lineWidth = 1.6; ctx.stroke();

  const x0 = 330, x1 = 1230, y1 = 340, y2 = 490;
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = 'rgba(148,163,184,0.35)';
  ctx.beginPath(); ctx.moveTo(x1, 250); ctx.lineTo(x1, 560); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 17px "Noto Sans SC", sans-serif';
  ctx.fillText('DRAM 接收端 U2', x1 - 58, 236);

  // Traces draw in
  const drawProg = easeOut((p - 0.08) / 0.16);
  const curX = lerp(x0, x1, drawProg);
  ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.strokeStyle = '#4ee6d2'; ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(curX, y1); ctx.stroke();
  ctx.strokeStyle = '#a7afff'; ctx.beginPath(); ctx.moveTo(x0, y2); ctx.lineTo(curX, y2); ctx.stroke();
  if (drawProg > 0.35) {
    for (const vx of [460, 1100]) {
      ctx.beginPath(); ctx.arc(vx, y2, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#07111c'; ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#a7afff'; ctx.stroke();
    }
  }
  ctx.fillStyle = '#4ee6d2'; ctx.font = '800 28px "Inter", sans-serif'; ctx.fillText('DQ0', 160, y1 - 8);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 18px "Noto Sans SC", sans-serif'; ctx.fillText('45.72 mm · 外层微带', 160, y1 + 24);
  ctx.fillStyle = '#a7afff'; ctx.font = '800 28px "Inter", sans-serif'; ctx.fillText('DM0', 160, y2 - 8);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 18px "Noto Sans SC", sans-serif'; ctx.fillText('45.72 mm · 内层 + 2过孔', 160, y2 + 24);

  // Pulses race between p=0.22 and p=0.58 (pause at 270.82 ps!), then finish at 0.72
  let tPs = 0;
  if (p >= 0.22 && p < 0.56) tPs = 270.82 * ((p - 0.22) / 0.34);
  else if (p >= 0.56 && p < 0.76) tPs = 270.82;
  else if (p >= 0.76) tPs = lerp(270.82, 320.08, (p - 0.76) / 0.14);

  if (p >= 0.22) {
    const px1 = lerp(x0, x1, Math.min(1, tPs / 270.82));
    const px2 = lerp(x0, x1, Math.min(1, tPs / 320.08));
    drawPulseDot(px1, y1, '#4ee6d2', 13);
    drawPulseDot(px2, y2, '#a7afff', 13);
    ctx.font = '800 26px "Inter", monospace';
    ctx.fillStyle = '#4ee6d2'; ctx.fillText(Math.min(270.82, tPs).toFixed(2) + ' ps', x1 + 28, y1 + 8);
    ctx.fillStyle = '#e2ecf5'; ctx.fillText(tPs.toFixed(2) + ' ps', x1 + 28, y2 + 8);
  }

  // Amber gap callout pops at p>=0.56
  if (p >= 0.56) {
    const ga = easeOut((p - 0.56) / 0.12);
    const lagX = lerp(x0, x1, 270.82 / 320.08);
    ctx.save(); ctx.globalAlpha = ga;
    ctx.setLineDash([7, 5]); ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(lagX, y2 - 36); ctx.lineTo(x1, y2 - 36); ctx.stroke();
    ctx.setLineDash([]);
    rr(lagX - 24, y2 - 96, 214, 48, 12);
    ctx.fillStyle = 'rgba(180, 83, 9, 0.36)'; ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.font = '800 23px "Inter", "Noto Sans SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('晚到 49.26 ps', lagX + 8, y2 - 72);
    ctx.restore();
  }

  // Giant punchy conclusion headline at bottom-left above caption
  if (p >= 0.68) {
    const ha = easeOut((p - 0.68) / 0.14);
    ctx.save(); ctx.globalAlpha = ha;
    ctx.font = '800 62px "Noto Sans SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f8fafc'; ctx.fillText('等长，', 110, 650 + (1 - ha) * 16);
    ctx.fillStyle = '#4ee6d2'; ctx.fillText('不等于等时。', 298, 650 + (1 - ha) * 16);
    ctx.fillStyle = '#94a3b8'; ctx.font = '500 24px "Noto Sans SC", sans-serif';
    ctx.fillText('DDR-TunePro · 嘉立创 EDA 专业版物理时延引擎', 110, 730);
    ctx.restore();
  }
}

function renderScene1_Physics(p) {
  ctx.fillStyle = '#f6f8fb'; ctx.fillRect(0, 0, W, H);
  drawDotGrid(false);

  ctx.fillStyle = '#087f8c'; ctx.font = '700 18px "Inter", "Noto Sans SC", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('02 / 物理场建模 · JLC06161H-3313 标准六层板', 96, 94);
  ctx.fillStyle = '#102030'; ctx.font = '800 48px "Noto Sans SC", sans-serif';
  ctx.fillText('长度差 0.00 mm。相速度差 19%。', 96, 128);

  // Left: Dark cross-section instrument
  const lx = 96, ly = 218, lw = 760, lh = 520;
  rr(lx, ly, lw, lh, 22);
  ctx.fillStyle = '#0b1623'; ctx.fill();
  ctx.strokeStyle = 'rgba(8, 127, 140, 0.35)'; ctx.lineWidth = 1.6; ctx.stroke();

  const activeIdx = p < 0.34 ? 0 : p < 0.68 ? 2 : 6; // 0=L1, 2=L3, 6=Via
  const layers = [
    { y: 274, h: 38, col: '#4ee6d2', name: 'L1 Top · 外层微带线 (DQ0)', val: '173.4 mm/ns · 5.77 ps/mm' },
    { y: 340, h: 28, col: '#475569', name: 'L2 GND 完整参考地层', val: '返回电流平面' },
    { y: 396, h: 38, col: '#a7afff', name: 'L3 Inner1 · 内层带状线 (DM0)', val: '145.6 mm/ns · 6.87 ps/mm' },
    { y: 462, h: 28, col: '#475569', name: 'L4 PWR / GND 平面', val: '双侧 FR-4 包裹' },
    { y: 518, h: 24, col: '#334155', name: 'L5 Inner2 信号层', val: '内层带状线' },
    { y: 568, h: 24, col: '#334155', name: 'L6 Bottom 信号层', val: '底层微带线' }
  ];
  layers.forEach((l, idx) => {
    const hi = idx === activeIdx;
    if (hi) {
      rr(lx + 24, l.y - 8, lw - 48, l.h + 16, 12);
      ctx.fillStyle = 'rgba(78, 230, 210, 0.14)'; ctx.fill();
      ctx.strokeStyle = l.col; ctx.lineWidth = 1.8; ctx.stroke();
    }
    ctx.fillStyle = l.col;
    ctx.globalAlpha = hi ? 1 : 0.48;
    rr(lx + 38, l.y, 260, l.h, 6); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = hi ? '#f8fafc' : '#94a3b8';
    ctx.font = (hi ? '700 ' : '500 ') + '18px "Noto Sans SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(l.name, lx + 320, l.y + l.h / 2 - 8);
    ctx.fillStyle = hi ? '#5ee6d2' : '#64748b';
    ctx.font = '600 15px "Inter", monospace';
    ctx.fillText(l.val, lx + 320, l.y + l.h / 2 + 14);
  });

  // Via barrel
  const viaHi = activeIdx === 6;
  ctx.fillStyle = viaHi ? '#fbbf24' : 'rgba(167,175,255,0.45)';
  ctx.fillRect(lx + 220, 270, 24, 330);
  ctx.fillStyle = '#0b1623';
  ctx.fillRect(lx + 226, 274, 12, 322);
  if (viaHi) {
    rr(lx + 40, 624, lw - 80, 74, 14);
    ctx.fillStyle = 'rgba(180, 83, 9, 0.30)'; ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.font = '700 22px "Noto Sans SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('Z 向过孔 ×2：+1.38 mm 垂直路径，叠加 +10.2 ps 与残桩谐振模型', lx + 64, 661);
  }

  // Right: 3 clean light metric cards + dark formula card
  const rx = 900, rw = 604;
  const cards = [
    { k: '外层微带线 · Hammerstad-Jensen', v: '270.82 ps', sub: '45.72 mm · 有效介电常数 ε_eff ≈ 2.99', col: '#087f8c', hi: activeIdx === 0 },
    { k: '内层带状线 · Wadell / IPC-2141', v: '320.08 ps', sub: '45.72 mm + 2 过孔 · 有效介电常数 ε_eff ≈ 4.24', col: '#4f46e5', hi: activeIdx === 2 || activeIdx === 6 }
  ];
  cards.forEach((c, i) => {
    const cy = 218 + i * 168;
    rr(rx, cy, rw, 148, 18);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.strokeStyle = c.hi ? c.col : '#dfe6ee'; ctx.lineWidth = c.hi ? 2.5 : 1.5; ctx.stroke();
    ctx.fillStyle = '#64778b'; ctx.font = '600 17px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(c.k, rx + 26, cy + 22);
    ctx.fillStyle = c.col; ctx.font = '800 44px "Inter", sans-serif';
    ctx.fillText(c.v, rx + 26, cy + 52);
    ctx.fillStyle = '#435669'; ctx.font = '500 16px "Noto Sans SC", sans-serif';
    ctx.fillText(c.sub, rx + 26, cy + 108);
  });

  // Dark floating summary HUD card
  const fa = easeOut((p - 0.55) / 0.18);
  ctx.save(); ctx.globalAlpha = Math.max(0.25, fa);
  rr(rx, 558, rw, 180, 20);
  ctx.fillStyle = '#0b1623'; ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 17px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText('真实到达时间差（超出 LPDDR4-3200 的 10 ps 限值）', rx + 28, 584);
  ctx.fillStyle = '#fbbf24'; ctx.font = '800 46px "Inter", sans-serif';
  ctx.fillText('320.08 − 270.82 = 49.26 ps', rx + 28, 622);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 17px "Noto Sans SC", sans-serif';
  ctx.fillText('常规按毫米拉等长看到的是 0.00 mm 差异，完全漏检', rx + 28, 692);
  ctx.restore();
}

function renderScene2_ArcTune(p) {
  ctx.fillStyle = '#f6f8fb'; ctx.fillRect(0, 0, W, H);
  drawDotGrid(false);

  ctx.fillStyle = '#087f8c'; ctx.font = '700 18px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText('03 / 闭环避障圆弧绕线 · 真实交互体验', 96, 90);
  ctx.fillStyle = '#102030'; ctx.font = '800 46px "Noto Sans SC", sans-serif';
  ctx.fillText('主动延长快线 8.32 mm，两路同步抵达。', 96, 124);

  // Dark main interactive instrument
  const sx = 96, sy = 202, sw = 1408, sh = 556;
  rr(sx, sy, sw, sh, 24);
  ctx.fillStyle = '#0a1521'; ctx.fill();
  ctx.strokeStyle = 'rgba(78, 230, 210, 0.25)'; ctx.lineWidth = 1.6; ctx.stroke();

  const clicked = p >= 0.26;
  const morph = clicked ? easeInOut((p - 0.26) / 0.22) : 0;

  // Toggle buttons inside stage
  rr(sx + 28, sy + 24, 530, 50, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
  rr(sx + 34, sy + 30, 240, 38, 10);
  ctx.fillStyle = !clicked ? 'rgba(194, 94, 10, 0.34)' : 'transparent'; ctx.fill();
  ctx.fillStyle = !clicked ? '#fde68a' : '#8fa6bc';
  ctx.font = '700 16px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('优化前 · 差 49.26 ps', sx + 68, sy + 49);

  const btnAfterX = sx + 280, btnAfterY = sy + 30, btnAfterW = 272, btnAfterH = 38;
  rr(btnAfterX, btnAfterY, btnAfterW, btnAfterH, 10);
  ctx.fillStyle = clicked ? '#134252' : 'transparent'; ctx.fill();
  if (clicked) { ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.fillStyle = clicked ? '#5ee6d2' : '#9eb3c8';
  ctx.fillText('应用 C¹ 圆弧调优 · 0.00 ps', btnAfterX + 26, sy + 49);

  // Right status pill
  rr(sx + sw - 310, sy + 28, 280, 42, 21);
  ctx.fillStyle = clicked ? 'rgba(52, 211, 153, 0.16)' : 'rgba(251, 191, 36, 0.16)'; ctx.fill();
  ctx.strokeStyle = clicked ? '#34d399' : '#fbbf24'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = clicked ? '#6ee7b7' : '#fde68a';
  ctx.font = '700 16px "Noto Sans SC", sans-serif';
  ctx.fillText(clicked ? '✔ 符合 10 ps · 54 项图元锁死' : '⚠ 超出 10 ps 限值', sx + sw - 284, sy + 49);

  // Trace viewport
  const x0 = 330, x1 = 1230, y1 = 418, y2 = 576;
  const dqPts = buildMeanderPts(x0, x1, y1, morph);

  // Ghost original straight line
  if (morph > 0.05) {
    ctx.save(); ctx.setLineDash([7, 6]); ctx.strokeStyle = 'rgba(78, 230, 210, 0.25)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore();
  }

  ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#4ee6d2';
  ctx.beginPath(); dqPts.forEach(([x, y], i) => { if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); ctx.stroke();

  ctx.strokeStyle = '#a7afff';
  ctx.beginPath(); ctx.moveTo(x0, y2); ctx.lineTo(x1, y2); ctx.stroke();
  for (const vx of [460, 1100]) {
    ctx.beginPath(); ctx.arc(vx, y2, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#0a1521'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#a7afff'; ctx.stroke();
  }

  ctx.fillStyle = '#4ee6d2'; ctx.font = '800 26px "Inter", sans-serif'; ctx.fillText('DQ0', 160, y1 - 8);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 17px "Noto Sans SC", sans-serif';
  ctx.fillText(morph > 0.5 ? '54.04 mm (+8.32)' : '45.72 mm · 外层', 160, y1 + 22);
  ctx.fillStyle = '#a7afff'; ctx.font = '800 26px "Inter", sans-serif'; ctx.fillText('DM0', 160, y2 - 8);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 17px "Noto Sans SC", sans-serif'; ctx.fillText('45.72 mm · 内层', 160, y2 + 22);

  // Synchronized pulse race after meander finishes growing (p >= 0.48)
  const raceFrac = p < 0.48 ? 0 : clamp01((p - 0.48) / 0.36);
  const dqPos = samplePath(dqPts, raceFrac);
  const dmPos = [lerp(x0, x1, raceFrac), y2];
  drawPulseDot(dqPos[0], dqPos[1], '#4ee6d2', 13);
  drawPulseDot(dmPos[0], dmPos[1], '#a7afff', 13);

  ctx.font = '800 24px "Inter", monospace';
  ctx.fillStyle = '#4ee6d2'; ctx.fillText((raceFrac * 320.08).toFixed(2) + ' ps', x1 + 26, y1 + 4);
  ctx.fillStyle = '#a7afff'; ctx.fillText((raceFrac * 320.08).toFixed(2) + ' ps', x1 + 26, y2 + 4);

  // Floating dark callout HUD card popping over meander detail
  if (morph > 0.65) {
    const ha = easeOut((morph - 0.65) / 0.35);
    ctx.save(); ctx.globalAlpha = ha;
    rr(620, 620, 600, 108, 16);
    ctx.fillStyle = 'rgba(13, 30, 46, 0.96)'; ctx.fill();
    ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#5ee6d2'; ctx.font = '800 28px "Inter", "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText('+8.32 mm · 4 组 C¹ 相切圆弧', 648, 638);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '500 18px "Noto Sans SC", sans-serif';
    ctx.fillText('R ≥ 2W · 边到边 ≥ 3W 抗自耦 · 组内偏斜 49.26 → 0.00 ps', 648, 682);
    ctx.restore();
  }

  // Animated mouse pointer gliding to click [ 应用 C¹ 圆弧调优 ]
  if (p < 0.42) {
    const moveP = easeInOut(p / 0.24);
    const mx = lerp(1280, btnAfterX + 120, moveP);
    const my = lerp(640, btnAfterY + 20, moveP);
    const clickP = p >= 0.24 ? clamp01((p - 0.24) / 0.14) : 0;
    drawCursor(mx, my, clickP);
  }
}

function renderScene3_EyeSweep(p) {
  ctx.fillStyle = '#f6f8fb'; ctx.fillRect(0, 0, W, H);
  drawDotGrid(false);

  ctx.fillStyle = '#087f8c'; ctx.font = '700 18px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText('04 / DDR3 T 型分支 · 串联端接扫参与眼高权衡', 96, 90);
  ctx.fillStyle = '#102030'; ctx.font = '800 46px "Noto Sans SC", sans-serif';
  ctx.fillText('过冲清零，同时把眼高代价摊开看。', 96, 124);

  const sx = 96, sy = 202, sw = 1408, sh = 556;
  rr(sx, sy, sw, sh, 24);
  ctx.fillStyle = '#0a1521'; ctx.fill();
  ctx.strokeStyle = 'rgba(78, 230, 210, 0.25)'; ctx.lineWidth = 1.6; ctx.stroke();

  const sweep = DATA.sweep;
  const phase = p < 0.28 ? 0 : p < 0.56 ? 3 : p < 0.78 ? 5 : 99; // 0=0Ω, 3=22Ω raw, 5=47Ω raw, 99=joint 22Ω
  const activeRow = phase === 99 ? sweep[3] : sweep[phase];
  const isJoint = phase === 99;
  const os = isJoint ? 0 : activeRow.os;
  const eh = isJoint ? 1039.6 : activeRow.eh;

  // Resistor buttons
  const btnPositions = [];
  sweep.forEach((r, idx) => {
    const bx = sx + 30 + idx * 104, by = sy + 24, bw = 92, bh = 42;
    btnPositions.push({ x: bx + bw / 2, y: by + bh / 2 });
    const sel = (!isJoint && idx === phase) || (isJoint && r.ohm === 22);
    rr(bx, by, bw, bh, 11);
    ctx.fillStyle = sel ? '#123e4d' : 'rgba(255,255,255,0.05)'; ctx.fill();
    ctx.strokeStyle = sel ? '#4ee6d2' : 'rgba(148,163,184,0.28)'; ctx.lineWidth = sel ? 2 : 1.2; ctx.stroke();
    ctx.fillStyle = sel ? '#5ee6d2' : '#cbd5e1';
    ctx.font = '700 17px "Inter", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(r.ohm + ' Ω', bx + bw / 2, by + bh / 2);
  });
  ctx.textAlign = 'left';

  // Joint mode pill
  const jx = sx + sw - 332, jy = sy + 24, jw = 300, jh = 42;
  rr(jx, jy, jw, jh, 11);
  ctx.fillStyle = isJoint ? 'rgba(52, 211, 153, 0.18)' : 'rgba(255,255,255,0.05)'; ctx.fill();
  ctx.strokeStyle = isJoint ? '#34d399' : 'rgba(148,163,184,0.28)'; ctx.lineWidth = isJoint ? 2 : 1.2; ctx.stroke();
  ctx.fillStyle = isJoint ? '#6ee7b7' : '#cbd5e1';
  ctx.font = '700 16px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('改线 + 22 Ω 联合优化（同步原理图）', jx + 18, jy + 21);

  // Left oscilloscope eye diagram
  const ox = sx + 74, oy = sy + 114, ow = 610, oh = 310;
  rr(ox - 44, oy - 22, ow + 68, oh + 48, 16);
  ctx.fillStyle = '#07111c'; ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1; ctx.stroke();
  for (let i = 0; i <= 4; i++) {
    const gy = oy + (oh * i) / 4;
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.beginPath(); ctx.moveTo(ox, gy); ctx.lineTo(ox + ow, gy); ctx.stroke();
  }
  ctx.fillStyle = '#8aa1b8'; ctx.font = '600 14px "Inter", monospace';
  ctx.fillText('1.8 V', ox - 38, oy + 4); ctx.fillText('0.9 V', ox - 38, oy + oh / 2 + 4); ctx.fillText('0.0 V', ox - 38, oy + oh);

  const ringF = os / 100;
  const highV = Math.min(1.68, 0.72 + (eh / 1800) * 0.85);
  const lowV = Math.max(0.08, 0.9 - (highV - 0.9));
  const vToY = (v) => oy + oh * (1 - v / 1.8);
  const edgeS = activeRow.ohm >= 33 ? 0.14 : activeRow.ohm >= 22 ? 0.10 : 0.075;
  for (let tr = 0; tr < 14; tr++) {
    const jit = ((tr % 5) - 2) * (isJoint ? 0.004 : 0.011);
    const isRise = tr % 2 === 0;
    ctx.strokeStyle = isJoint ? 'rgba(78, 230, 210, 0.48)' : os > 15 ? 'rgba(251, 191, 36, 0.42)' : 'rgba(78, 230, 210, 0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let s = 0; s <= 120; s++) {
      const u = s / 120, t = u + jit;
      const rise = 1 / (1 + Math.exp(-(t - 0.22) / edgeS));
      const fall = 1 / (1 + Math.exp((t - 0.78) / edgeS));
      const base = isRise ? rise * fall : 1 - rise * fall;
      const ring = Math.exp(-Math.max(0, t - 0.22) * 7.5) * Math.sin(Math.max(0, t - 0.22) * 28) * ringF * 0.65 * (isRise ? 1 : -1);
      const v = lowV + (highV - lowV) * base + (t > 0.22 && t < 0.74 ? ring : 0);
      const px = ox + u * ow, py = Math.max(oy + 2, Math.min(oy + oh - 2, vToY(v)));
      if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Right: ngspice vs DDR-TunePro bar chart + floating metric card
  const rx = sx + 740, ry = sy + 114, rw = 630, rh = 310;
  rr(rx, ry - 22, rw, rh + 48, 16);
  ctx.fillStyle = '#07111c'; ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.16)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 15px "Noto Sans SC", sans-serif';
  ctx.fillText('6 档评分对照：DDR-TunePro (青) vs ngspice-47 (灰) · ρ = 1.000', rx + 20, ry + 4);
  const yZero = ry + rh * 0.62;
  ctx.strokeStyle = 'rgba(148,163,184,0.35)'; ctx.beginPath(); ctx.moveTo(rx + 20, yZero); ctx.lineTo(rx + rw - 20, yZero); ctx.stroke();
  const stepW = (rw - 40) / sweep.length;
  sweep.forEach((r, idx) => {
    const cx = rx + 20 + idx * stepW + stepW / 2;
    const sel = (!isJoint && idx === phase) || (isJoint && r.ohm === 22);
    if (sel) {
      rr(cx - stepW * 0.42, ry + 26, stepW * 0.84, rh - 44, 8);
      ctx.fillStyle = 'rgba(78, 230, 210, 0.12)'; ctx.fill();
      ctx.strokeStyle = 'rgba(78, 230, 210, 0.5)'; ctx.stroke();
    }
    const mh = (v) => (v / 115) * (rh * 0.46);
    const db = (bx, v, col) => { const h = mh(v); ctx.fillStyle = col; if (h >= 0) ctx.fillRect(bx, yZero - h, 22, h); else ctx.fillRect(bx, yZero, 22, -h); };
    db(cx - 24, r.score, sel ? '#4ee6d2' : '#0b7e8a');
    db(cx + 2, r.ngScore, sel ? '#cbd5e1' : '#64748b');
    ctx.fillStyle = sel ? '#5ee6d2' : '#94a3b8'; ctx.font = '700 15px "Inter", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(r.ohm + ' Ω', cx, ry + rh + 4);
  });
  ctx.textAlign = 'left';

  // Bottom HUD metrics strip inside stage
  const mCards = [
    { k: '反射过冲 (Overshoot)', v: os.toFixed(1).replace(/\.0$/, '') + '%', col: os > 15 ? '#fbbf24' : '#5ee6d2' },
    { k: '接收端眼高 (Eye Height)', v: eh.toFixed(1) + ' mV' + (isJoint ? ' (−21.5% 权衡)' : ''), col: isJoint ? '#fde68a' : '#f8fafc' },
    { k: '综合评分 (ABCD / ngspice)', v: isJoint ? '联合优化 · 过冲归零' : activeRow.score.toFixed(1) + ' / ' + activeRow.ngScore.toFixed(1), col: '#6ee7b7' }
  ];
  mCards.forEach((mc, i) => {
    const mx = sx + 30 + i * 456, my = sy + 458, mw = 436, mh = 78;
    rr(mx, my, mw, mh, 12);
    ctx.fillStyle = 'rgba(15, 31, 48, 0.9)'; ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.2)'; ctx.stroke();
    ctx.fillStyle = '#8fa6bc'; ctx.font = '500 14px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(mc.k, mx + 18, my + 12);
    ctx.fillStyle = mc.col; ctx.font = '800 24px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText(mc.v, mx + 18, my + 38);
  });

  // Animated mouse pointer clicking 0Ω -> 22Ω -> 47Ω -> Joint
  let cx = btnPositions[0].x, cy = btnPositions[0].y, cp = 0;
  if (p < 0.28) { cx = btnPositions[0].x; cy = btnPositions[0].y; cp = clamp01((p - 0.04) / 0.10); }
  else if (p < 0.56) { const t = easeInOut((p - 0.28) / 0.12); cx = lerp(btnPositions[0].x, btnPositions[3].x, t); cy = btnPositions[3].y; cp = p > 0.40 ? clamp01((p - 0.40) / 0.09) : 0; }
  else if (p < 0.78) { const t = easeInOut((p - 0.56) / 0.10); cx = lerp(btnPositions[3].x, btnPositions[5].x, t); cy = btnPositions[5].y; cp = p > 0.66 ? clamp01((p - 0.66) / 0.08) : 0; }
  else { const t = easeInOut((p - 0.78) / 0.10); cx = lerp(btnPositions[5].x, jx + 140, t); cy = jy + 21; cp = p > 0.88 ? clamp01((p - 0.88) / 0.08) : 0; }
  drawCursor(cx, cy, cp < 1 ? cp : 0);
}

function renderScene4_Safety(p) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#09131f'); grad.addColorStop(1, '#121f2f');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  drawDotGrid(true);

  ctx.textBaseline = 'top';
  ctx.font = '800 54px "Noto Sans SC", sans-serif';
  ctx.fillStyle = '#f8fafc'; ctx.fillText('空间不够。', 96, 94);
  ctx.fillStyle = '#f87171'; ctx.fillText('绝不乱绕。', 382, 94);
  ctx.fillStyle = '#fbbf24'; ctx.fillText('绝不伪造通过。', 670, 94);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 22px "Noto Sans SC", sans-serif';
  ctx.fillText('Case 4 · DDR4-2400 对抗拥挤走廊 + 参考面跨分割 + 防覆写原子护栏', 96, 166);

  // Left: Congested corridor canvas
  const cx = 96, cy = 226, cw = 810, ch = 516;
  rr(cx, cy, cw, ch, 20);
  ctx.fillStyle = '#07111c'; ctx.fill();
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.35)'; ctx.lineWidth = 1.6; ctx.stroke();

  // Reference plane split
  ctx.fillStyle = 'rgba(30, 58, 86, 0.36)';
  ctx.fillRect(cx + 36, cy + 40, 320, ch - 80);
  ctx.fillRect(cx + 420, cy + 40, 354, ch - 80);
  ctx.fillStyle = 'rgba(248, 113, 113, 0.16)';
  ctx.fillRect(cx + 356, cy + 40, 64, ch - 80);
  ctx.strokeStyle = '#f87171'; ctx.setLineDash([6, 5]); ctx.lineWidth = 2;
  ctx.strokeRect(cx + 356, cy + 40, 64, ch - 80); ctx.setLineDash([]);
  ctx.fillStyle = '#fecaca'; ctx.font = '700 15px "Noto Sans SC", sans-serif';
  ctx.fillText('地平面分割缝（5 网跨分割）', cx + 306, cy + 16);

  const nets = ['DQ0', 'DQ1 (受阻)', 'DQ2 (受阻)', 'DQS0_P', 'DQS0_N', 'DQ3'];
  const hiDq = p < 0.50 ? 1 : 2;
  nets.forEach((name, idx) => {
    const ty = cy + 92 + idx * 70;
    const isHi = idx === hiDq;
    ctx.strokeStyle = isHi ? '#f87171' : idx === 1 || idx === 2 ? '#b91c1c' : '#3d637d';
    ctx.lineWidth = isHi ? 6 : 3.5;
    ctx.beginPath(); ctx.moveTo(cx + 58, ty); ctx.lineTo(cx + cw - 58, ty); ctx.stroke();
    ctx.fillStyle = isHi ? '#fecaca' : '#8aa1b8';
    ctx.font = (isHi ? '700 ' : '500 ') + '18px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText(name, cx + 64, ty - 26);
    if (isHi) {
      const pulse = 0.65 + 0.35 * Math.sin(p * 26);
      rr(cx + 220, ty - 24, 340, 48, 12);
      ctx.fillStyle = 'rgba(200, 58, 58, ' + (0.28 * pulse).toFixed(2) + ')'; ctx.fill();
      ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#fecaca'; ctx.font = '700 19px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
      ctx.fillText('⛔ 邻线碰撞拦截 · 外推 ≥ 35 mil', cx + 240, ty);
      ctx.textBaseline = 'top';
    }
  });

  // Right: 2 bold HUD cards (Honest FAIL + Atomic Output Guard)
  const rx = 944, rw = 560;
  rr(rx, cy, rw, 246, 20);
  ctx.fillStyle = 'rgba(20, 32, 48, 0.94)'; ctx.fill();
  ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fecaca'; ctx.font = '800 26px "Noto Sans SC", sans-serif';
  ctx.fillText('诚实维持超限（FAIL）', rx + 28, cy + 26);
  ctx.fillStyle = '#5ee6d2'; ctx.font = '800 44px "Inter", sans-serif';
  ctx.fillText('30.77 → 15.72 ps', rx + 28, cy + 74);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 19px "Noto Sans SC", sans-serif';
  ctx.fillText('Minimax 策略降偏斜 48.91%，仍超 12 ps 限值', rx + 28, cy + 142);
  ctx.fillStyle = '#6ee7b7'; ctx.font = '700 19px "Noto Sans SC", sans-serif';
  ctx.fillText('✔ 0 段违例铜皮发射 · 嘉立创原生 DRC = 0', rx + 28, cy + 186);

  const ga = easeOut((p - 0.52) / 0.16);
  ctx.save(); ctx.globalAlpha = Math.max(0.3, ga);
  rr(rx, cy + 272, rw, 244, 20);
  ctx.fillStyle = 'rgba(13, 27, 42, 0.96)'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#5ee6d2'; ctx.font = '800 24px "Inter", monospace';
  ctx.fillText('UNSAFE_OUTPUT_CONFLICT', rx + 28, cy + 300);
  ctx.fillStyle = '#f8fafc'; ctx.font = '700 22px "Noto Sans SC", sans-serif';
  ctx.fillText('原子预检防覆写护栏', rx + 28, cy + 344);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 18px "Noto Sans SC", sans-serif';
  ctx.fillText('拒绝原地覆写源工程，拒绝覆盖用户新增同名文件', rx + 28, cy + 388);
  ctx.fillStyle = '#6ee7b7'; ctx.font = '700 18px "Noto Sans SC", sans-serif';
  ctx.fillText('✔ CLI 与 MCP 工具链双重强制拦截，源目录字节零变动', rx + 28, cy + 432);
  ctx.restore();
}

function renderScene5_Proof(p) {
  ctx.fillStyle = '#f6f8fb'; ctx.fillRect(0, 0, W, H);
  drawDotGrid(false);

  ctx.fillStyle = '#087f8c'; ctx.font = '700 18px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
  ctx.fillText('06 / 三重独立验证 · 全量证据可复跑', 96, 88);
  ctx.fillStyle = '#102030'; ctx.font = '800 46px "Noto Sans SC", sans-serif';
  ctx.fillText('不靠嘴说。原生 EDA、ngspice 与云端 CI 同证。', 96, 122);

  const cW = 448, cH = 540, gap = 32, y0 = 206;
  const cols = [
    {
      a: easeOut(p / 0.18),
      tag: '验证 01 · 嘉立创 EDA 实机复验',
      big: '4 / 4 DRC=0',
      bigCol: '#34d399',
      note: '根据本次实机 CLI 输出整理（非原生终端录屏）',
      rows: [
        '✔ format validate 严格校验 0 错误',
        '✔ 原生无头重开铺铜全重建 2/2 ~ 3/3',
        '✔ 原生 DRC = 0 · 飞线 = 0',
        '✔ Case 3 受保护图元 54/54 哈希一致',
        '✔ --strict-verify 离线返回退出码 2'
      ]
    },
    {
      a: easeOut((p - 0.26) / 0.18),
      tag: '验证 02 · 独立 ngspice-47 交叉仿真',
      big: '仅差 0.1 ps',
      bigCol: '#4ee6d2',
      note: '统一参数构造器（存档 ' + DATA.ngDate + ' + Ubuntu 实时 CI）',
      rows: [
        '✔ 跨层阶跃 t50：59.2 vs 59.3 ps（差 0.1 ps）',
        '✔ 7 通道无损核最大 |Δt50| = ' + DATA.tierAMax + ' ps',
        '✔ 6 档端接排序 Spearman ρ = 1.000',
        '✔ 32 段共线分段不变性：逐比特一致',
        '✔ 诚实区分：共享提取拓扑的求解器一致'
      ]
    },
    {
      a: easeOut((p - 0.52) / 0.18),
      tag: '验证 03 · 开源实板 + 跨平台 CI + MCP',
      big: '7 / 7 全绿 CI',
      bigCol: '#a7afff',
      note: '实测 ' + DATA.testLine + ' · 48/48 浏览器与 15 探针',
      rows: [
        '✔ OrangeCrab (6L DDR3L)：50 网 0 断路',
        '✔ Antmicro (6L LPDDR4)：35 网 5/5 格式 0 错',
        '✔ ButterStick (8L 双颗粒)：55 网 0 断路',
        '✔ GitHub Actions Win/Linux × Node 20/22/24',
        '✔ OpenAI 兼容 MCP 4 题反幻觉门禁通过'
      ]
    }
  ];

  cols.forEach((col, i) => {
    const x = 96 + i * (cW + gap);
    const dy = (1 - col.a) * 28;
    ctx.save(); ctx.globalAlpha = Math.max(0.12, col.a);
    rr(x, y0 + dy, cW, cH, 22);
    ctx.fillStyle = '#0b1623'; ctx.fill();
    ctx.strokeStyle = 'rgba(78, 230, 210, 0.25)'; ctx.lineWidth = 1.6; ctx.stroke();

    ctx.fillStyle = '#8fa6bc'; ctx.font = '600 16px "Noto Sans SC", sans-serif';
    ctx.fillText(col.tag, x + 26, y0 + dy + 28);
    ctx.fillStyle = col.bigCol; ctx.font = '800 46px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText(col.big, x + 26, y0 + dy + 68);
    ctx.fillStyle = '#94a3b8'; ctx.font = '500 14.5px "Noto Sans SC", sans-serif';
    ctx.fillText(col.note, x + 26, y0 + dy + 132, cW - 52);

    ctx.strokeStyle = 'rgba(148,163,184,0.18)';
    ctx.beginPath(); ctx.moveTo(x + 26, y0 + dy + 168); ctx.lineTo(x + cW - 26, y0 + dy + 168); ctx.stroke();

    col.rows.forEach((r, ri) => {
      ctx.fillStyle = '#e2ecf5'; ctx.font = '500 17.5px "Noto Sans SC", sans-serif';
      ctx.fillText(r, x + 26, y0 + dy + 194 + ri * 62, cW - 52);
    });
    ctx.restore();
  });
}

function renderScene6_Finale(p) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#07111c'); grad.addColorStop(0.55, '#0f2235'); grad.addColorStop(1, '#091624');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  drawDotGrid(true);

  const a = easeOut(p / 0.16);
  ctx.save(); ctx.globalAlpha = a;
  rr(110, 108, 410, 44, 22);
  ctx.fillStyle = 'rgba(78, 230, 210, 0.14)'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#8cf1d5'; ctx.font = '700 19px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('#嘉立创EDA AI生态热身赛 · MIT 开源', 134, 130);

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f8fafc'; ctx.font = '800 56px "Noto Sans SC", sans-serif';
  ctx.fillText('点开网页直接玩，本地一行命令复现。', 110, 180);

  const boxes = [
    { k: '🌐 在线免安装互动体验站（含 7 块实板交互报告）', v: 'https://ljing831831.github.io/DDR-TunePro/', col: '#5ee6d2' },
    { k: '⚡ 本地零依赖一行命令体验（仅需 Node.js ≥ 20，无需 API Key）', v: 'node tools/demo.mjs', col: '#6ee7b7' },
    { k: '🐙 GitHub 全部源码、7/7 CI 与 MCP Server', v: 'https://github.com/ljing831831/DDR-TunePro', col: '#a7afff' }
  ];
  boxes.forEach((b, i) => {
    const by = 282 + i * 124;
    rr(110, by, W - 220, 104, 16);
    ctx.fillStyle = 'rgba(13, 28, 44, 0.92)'; ctx.fill();
    ctx.strokeStyle = 'rgba(78, 230, 210, 0.30)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 16px "Noto Sans SC", sans-serif';
    ctx.fillText(b.k, 138, by + 18);
    ctx.fillStyle = b.col; ctx.font = '700 28px "Consolas", "Inter", monospace';
    ctx.fillText(b.v, 138, by + 52);
  });

  // Honest scope bar
  rr(110, 666, W - 220, 90, 14);
  ctx.fillStyle = 'rgba(180, 83, 9, 0.14)'; ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#fde68a'; ctx.font = '600 16.5px "Noto Sans SC", sans-serif';
  ctx.fillText('诚实限制说明：内置线性解析传输线模型不含 IBIS 与 3D 全波电磁仿真；', 138, 684);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 16px "Noto Sans SC", sans-serif';
  ctx.fillText('外部 3 块开源板由 KiCad 转换用于只读审计（不宣称第三方零 DRC）；多模型云端对比待配置个人 Key 实测。', 138, 718);
  ctx.restore();
}

const RENDERERS = [
  renderScene0_Hook,
  renderScene1_Physics,
  renderScene2_ArcTune,
  renderScene3_EyeSweep,
  renderScene4_Safety,
  renderScene5_Proof,
  renderScene6_Finale
];
const LIGHT_SCENES = new Set([1, 2, 3, 5]);

window.runLaunchEncode = async () => {
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') {
    await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 2000))]);
  }
  const buffers = [];
  for (let i = 0; i < SCENES.length; i++) {
    const resp = await fetch('/audio/' + i + '.wav');
    buffers.push(await audioCtx.decodeAudioData(await resp.arrayBuffer()));
  }

  const dest = audioCtx.createMediaStreamDestination();
  // Subtle warm ambient pad (-27 dB) so the launch video has rich studio polish without competing with voice
  const padGain = audioCtx.createGain();
  padGain.gain.value = 0.022;
  const padFilter = audioCtx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.value = 460;
  padGain.connect(padFilter);
  padFilter.connect(dest);
  const padOscs = [130.81, 196.0, 246.94, 293.66].map((freq) => {
    const o = audioCtx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    o.connect(padGain);
    o.start();
    return o;
  });

  const vStream = canvas.captureStream(FPS);
  const stream = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const candidates = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4'
  ].filter((m) => MediaRecorder.isTypeSupported(m));
  const mime = candidates[0] || 'video/mp4';

  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5200000, audioBitsPerSecond: 160000 });
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });

  const totalMs = SCENES.reduce((s, sc) => s + sc.durationMs, 0);
  RENDERERS[0](0);
  drawTopChapterBar(0, 0, false);
  rec.start(1000);

  let elapsedBefore = 0;
  let lastReport = -15;
  const startWall = performance.now();

  for (let i = 0; i < SCENES.length; i++) {
    const sc = SCENES[i];
    const segStart = elapsedBefore;
    const segEnd = elapsedBefore + sc.durationMs;
    const isLight = LIGHT_SCENES.has(i);

    // Schedule neural voiceover clip right at scene entry
    const src = audioCtx.createBufferSource();
    src.buffer = buffers[i];
    const vGain = audioCtx.createGain();
    vGain.gain.value = 1.05;
    src.connect(vGain);
    vGain.connect(dest);
    src.start(audioCtx.currentTime + 0.12);

    while (true) {
      const now = performance.now() - startWall;
      if (now >= segEnd) break;
      const p = clamp01((now - segStart) / sc.durationMs);
      const prog = clamp01(now / totalMs);
      RENDERERS[i](p);
      drawTopChapterBar(i, prog, isLight);
      drawCaption(sc.caption, isLight);

      // Smooth fade-in on scene switch
      const localMs = now - segStart;
      if (localMs < 260) {
        ctx.fillStyle = (isLight ? 'rgba(246,248,251,' : 'rgba(7,17,28,') + (1 - localMs / 260).toFixed(2) + ')';
        ctx.fillRect(0, 56, W, H - 61);
      }

      const curSec = Math.floor(now / 1000);
      if (curSec >= lastReport + 15) {
        lastReport = curSec;
        fetch('/progress?sec=' + curSec + '&total=' + Math.round(totalMs / 1000) + '&chunks=' + chunks.length).catch(() => {});
      }
      await new Promise((r) => setTimeout(r, Math.round(1000 / FPS)));
    }
    elapsedBefore = segEnd;
  }

  // Smooth audio pad fade-out
  padGain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.45);
  await new Promise((r) => setTimeout(r, 500));
  rec.stop();
  await stopped;
  padOscs.forEach((o) => { try { o.stop(); } catch {} });

  const blob = new Blob(chunks, { type: rec.mimeType || mime });
  const up = await fetch('/upload-mp4', { method: 'POST', body: blob });
  const upJson = await up.json();
  return { mime: rec.mimeType || mime, bytes: blob.size, totalSec: +(totalMs / 1000).toFixed(1), ...upJson };
};
</script>
</body>
</html>`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  fs.mkdirSync(opts.previewDir, { recursive: true });

  const testStats = parseTestStats(opts.testLogPath);
  const ngData = fs.existsSync(opts.ngspicePath) ? JSON.parse(fs.readFileSync(opts.ngspicePath, 'utf8')) : null;
  const testLine = testStats ? `${testStats.pass}/${testStats.tests} 自动化测试通过` : '全量自动化测试';
  const ngDate = String(ngData?.generatedAt || '2026-12-27').slice(0, 10);
  const tierAMax = ngData?.tierA_maxAbsDeltaT50Ps ?? 1.64;
  const sweep = (ngData?.terminationSweepTierB?.rows || []).map((r) => ({
    ohm: r.seriesResistorOhm,
    os: r.ddrTunePro.overshootPct,
    eh: r.ddrTunePro.eyeHeightMv,
    score: r.ddrTunePro.score,
    ngScore: r.ngspice.score
  }));

  const scenes = [
    {
      id: 'hook',
      caption: '45.72 mm = 45.72 mm，DRC 零报错，信号到达却晚了 49.26 ps —— 等长，不等于等时',
      speech:
        '在嘉立创 E D A 里，把两条高速数据线拉到一模一样长，都是45.72毫米，D R C零报错，差点就直接发去打板了。结果一算物理飞行时间，信号到达却晚了49.26皮秒。等长，不等于等时。'
    },
    {
      id: 'physics',
      caption: '六层板外层微带 173.4 mm/ns vs 内层带状 145.6 mm/ns，叠加过孔 Z 向延时',
      speech:
        '原因很简单：在嘉立创标准六层板上，外层微带线一面是空气，内层带状线全被介质包裹，传播速度差了近百分之十九，再叠加过孔垂直延时，传统按毫米拉等长根本看不出这颗雷。'
    },
    {
      id: 'arctune',
      caption: '主动延长外层快线 8.32 mm（4 组 C¹ 相切圆弧），偏斜 49.26 → 0.00 ps，54 项未改图元锁死',
      speech:
        'D D R Tune Pro 直接解析嘉立创工程文件，按物理飞行时间自动合成避障相切圆弧。把快线延长8.32毫米后，两路信号精准同步抵达，所有未修改图元双哈希锁定保护。'
    },
    {
      id: 'eyesweep',
      caption: 'Case 2 串联端接 6 档扫参推荐 22 Ω，联合优化过冲 39.6% → 0%，同步披露眼高权衡 −21.5%',
      speech:
        '端接电阻也不是拍脑袋选的。在 T 型分支案例里，引擎从零欧到四十七欧逐档扫参，给出22欧推荐值并自动改好原理图，联合优化把过冲彻底压到零，同时也如实标出眼高下降百分之二十一点五的工程代价。'
    },
    {
      id: 'safety',
      caption: '空间不够绝不乱绕：拦截 DQ1/DQ2 碰线走廊，零违例铜皮，诚实维持 FAIL 并拒绝原地覆写',
      speech:
        '遇到物理空间实在不够的拥挤走廊怎么办？程序绝不强行发射违例铜皮，也不会把超限伪装成通过。它直接拦截碰撞网络、给出外推建议，并拒绝原地覆写源工程目录。'
    },
    {
      id: 'proof',
      caption: '三重独立复证：嘉立创 4/4 原生 DRC=0 · ngspice 复证仅差 0.1 ps · 3 块开源实板与 7/7 跨平台 CI',
      speech:
        '为了经得起复测，我们做了三重独立验证：四套原生基准全部通过嘉立创 E D A 原生重开，D R C 与飞线归零；独立仿真器同口径复证仅差0.1皮秒，端接排序完全一致；还在三块真实开源高速板上跑通核验，云端跨平台与实时仿真 C I 七项全绿。'
    },
    {
      id: 'finale',
      caption: '在线体验 ljing831831.github.io/DDR-TunePro · 本地一行命令 node tools/demo.mjs',
      speech:
        '项目如实标注解析模型与外部板边界，全部源码以 M I T 协议开源，零第三方依赖，不用配密钥。点开网页就能在线试玩全部七块实板，本地也只需一行命令即可完整复现。欢迎点个 Star，或者丢来你的真实高速板一起打磨。'
    }
  ];

  console.log('[LaunchVideo] Synthesizing 7 studio neural Chinese narration clips (Kokoro v1.1-zh)...');
  const clips = await synthesizeKokoroScenes(scenes, opts);

  const srtLines = [];
  let cursorMs = 0;
  for (let i = 0; i < scenes.length; i++) {
    const durMs = Math.max(8500, Math.ceil(clips[i].durSec * 1000) + 1200);
    scenes[i].durationMs = durMs;
    srtLines.push(
      `${i + 1}\n${formatSrtTime(cursorMs + 120)} --> ${formatSrtTime(cursorMs + 120 + clips[i].durSec * 1000)}\n${scenes[i].speech}\n`
    );
    cursorMs += durMs;
  }
  fs.writeFileSync(opts.srtPath, srtLines.join('\n'), 'utf8');
  console.log(`[LaunchVideo] Total film duration = ${(cursorMs / 1000).toFixed(1)}s. Exported SRT -> ${opts.srtPath}`);

  const html = buildMotionStageHtml(scenes, { testLine, ngDate, tierAMax, sweep }, opts.fps);
  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    const ma = req.url?.match(/^\/audio\/(\d+)\.wav$/);
    if (ma) {
      const c = clips[Number(ma[1])];
      if (!c) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      res.end(c.buf);
      return;
    }
    if (req.url?.startsWith('/progress')) {
      const u = new URL(req.url, 'http://127.0.0.1');
      console.log(`[LaunchEncoder] ${u.searchParams.get('sec')}s / ${u.searchParams.get('total')}s (chunks=${u.searchParams.get('chunks')})`);
      res.writeHead(200); res.end('ok'); return;
    }
    if (req.url === '/upload-mp4' && req.method === 'POST') {
      const ws = fs.createWriteStream(opts.outPath);
      let bytes = 0;
      req.on('data', (d) => { bytes += d.length; });
      req.pipe(ws);
      ws.on('finish', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ saved: true, bytes, outPath: opts.outPath }));
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_launch_vid_'));
  const chrome = spawn(findChrome(), [
    '--headless=new',
    '--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--disable-gpu-sandbox',
    '--window-size=1600,900',
    `--user-data-dir=${userData}`,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  try {
    let stderr = '';
    const wsBase = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Chrome launch timeout')), 20000);
      chrome.stderr.on('data', (c) => {
        stderr += c;
        const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(t); resolve(m[1].replace(/^ws:/, 'http:').replace(/\/devtools\/.*/, '')); }
      });
    });
    const tab = (await (await fetch(`${wsBase}/json/list`)).json()).find((x) => x.type === 'page');
    const cdp = new Cdp(tab.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await new Promise((r) => setTimeout(r, 800));

    const encRes = await cdp.evalJs('window.runLaunchEncode()');
    cdp.close();

    const codecs = detectMp4Codecs(opts.outPath);
    const sizeMB = +(fs.statSync(opts.outPath).size / (1024 * 1024)).toFixed(2);
    console.log(JSON.stringify({ ok: true, outPath: opts.outPath, srtPath: opts.srtPath, sizeMB, codecs, encodeResult: encRes }, null, 2));
  } finally {
    chrome.kill();
    await new Promise((r) => srv.close(r));
    await new Promise((r) => setTimeout(r, 400));
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

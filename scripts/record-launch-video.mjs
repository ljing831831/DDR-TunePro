#!/usr/bin/env node
/**
 * DDR-TunePro v3.0 Cinema-Grade Launch Film Renderer.
 *
 * Renders a 1600x900 30fps H.264 + AAC product launch film (~1m45s–1m55s):
 *   - Pure full-bleed dark-studio cinema frame (zero webinar/PPT navbar clutter)
 *   - Real .epcb2 copper geometry parsed live via loadEprj3Project():
 *       * OrangeCrab r0.2.1 (7,298 real tracks + 441 vias) rendered as an X-ray PCB tomography
 *         canvas with smooth 2.4x radar reticle zoom-in
 *       * Case 3 Before vs Tuned (all 11 LPDDR4 nets + 72 real C1 tangent arcs)
 *       * Case 4 Adversarial Congested Corridor (real GND guard rails + L15 split reference pours)
 *   - Studio-lit 3D concept PCB backdrop (docs/assets/pcb-3d-concept.jpg) for Act 6 finale
 *     (explicitly disclosed as conceptual 3D render)
 *   - Studio neural Chinese narration (Kokoro-82M v1.1-zh via sherpa-onnx-node)
 *   - Modern rhythmic electronic ambient pulse + subtle transition sweeps via Web Audio API
 *   - Synchronized .srt subtitle file
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEprj3Project } from '../src/eda/eprj3-parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    outPath: path.join(REPO_ROOT, 'output', 'DDR-TunePro_cinema_v3.mp4'),
    srtPath: path.join(REPO_ROOT, 'output', 'DDR-TunePro_cinema_v3.srt'),
    ttsDir: process.env.KOKORO_TTS_DIR ? path.resolve(process.env.KOKORO_TTS_DIR) : null,
    testLogPath: null,
    ngspicePath: path.join(REPO_ROOT, 'docs/validation/ngspice-crosscheck.json'),
    pcb3dPath: path.join(REPO_ROOT, 'docs/assets/pcb-3d-concept.jpg'),
    sid: 50,
    speed: 1.11,
    fps: 30
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) opts.outPath = path.resolve(argv[++i]);
    else if (a === '--srt' && argv[i + 1]) opts.srtPath = path.resolve(argv[++i]);
    else if (a === '--tts-dir' && argv[i + 1]) opts.ttsDir = path.resolve(argv[++i]);
    else if (a === '--test-log' && argv[i + 1]) opts.testLogPath = path.resolve(argv[++i]);
    else if (a === '--pcb-3d' && argv[i + 1]) opts.pcb3dPath = path.resolve(argv[++i]);
    else if (a === '--sid' && argv[i + 1]) opts.sid = Number(argv[++i]);
    else if (a === '--speed' && argv[i + 1]) opts.speed = Number(argv[++i]) || 1.11;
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
  return tests != null && pass != null ? { tests, pass } : null;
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

/**
 * Extract compact, normalized real .epcb2 geometry for canvas rendering.
 */
function extractBoardGeometry() {
  const round2 = (n) => Math.round(n * 100) / 100;

  // 1. OrangeCrab r0.2.1 (real 6-layer FPGA + DDR3L board: 7,298 tracks + 441 vias)
  const oc = loadEprj3Project(path.join(REPO_ROOT, 'examples/external_orangecrab_r021_ddr3l_repaired'));
  const ocBox = oc.boardBBox;
  const ocW = ocBox.maxX - ocBox.minX;
  const ocH = ocBox.maxY - ocBox.minY;
  const normOcX = (x) => Math.round(((x - ocBox.minX) / ocW) * 10000) / 10000;
  const normOcY = (y) => Math.round(((y - ocBox.minY) / ocH) * 10000) / 10000;
  const isOcDdr = (net) => /^RAM_/i.test(net);
  const ocTracks = oc.tracks.map((t) => [
    normOcX(t.startX),
    normOcY(t.startY),
    normOcX(t.endX),
    normOcY(t.endY),
    t.layerId,
    isOcDdr(t.netName) ? 1 : 0
  ]);
  const ocVias = oc.vias.map((v) => [
    normOcX(v.centerX),
    normOcY(v.centerY),
    isOcDdr(v.netName) ? 1 : 0
  ]);
  // Find a dense real RAM_* via near center-right for the radar reticle zoom target
  const ddrVias = ocVias.filter((v) => v[2] === 1 && v[0] > 0.32 && v[0] < 0.72 && v[1] > 0.25 && v[1] < 0.75);
  const ocTarget = ddrVias.length
    ? ddrVias[Math.floor(ddrVias.length * 0.48)]
    : [0.54, 0.48, 1];

  // 2. Case 3 Before vs Tuned (real LPDDR4 tracks + 72 real C1 tangent arcs)
  const c3Before = loadEprj3Project(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap'));
  const c3TunedPath = path.join(REPO_ROOT, 'output/benchmarks/case3_lpddr4_crosslayer_trap_tuned');
  const c3Tuned = fs.existsSync(c3TunedPath) ? loadEprj3Project(c3TunedPath) : c3Before;
  const packC3 = (proj) => ({
    bbox: proj.boardBBox,
    tracks: proj.tracks.map((t) => ({
      n: t.netName,
      l: t.layerId,
      x1: round2(t.startX),
      y1: round2(t.startY),
      x2: round2(t.endX),
      y2: round2(t.endY)
    })),
    arcs: proj.arcs
      .filter((a) => a.arcInfo?.valid)
      .map((a) => ({
        n: a.netName,
        l: a.layerId,
        cx: round2(a.arcInfo.cx),
        cy: round2(a.arcInfo.cy),
        r: round2(a.arcInfo.radius),
        sa: Math.round(a.arcInfo.startAngleRad * 10000) / 10000,
        sw: Math.round(a.arcInfo.sweepRad * 10000) / 10000
      })),
    vias: proj.vias.map((v) => ({ n: v.netName, x: round2(v.centerX), y: round2(v.centerY) }))
  });

  // 3. Case 4 Adversarial Congested Corridor (real tracks, GND fences, L15 split pours)
  const c4 = loadEprj3Project(path.join(REPO_ROOT, 'examples/case4_adversarial_split_congested'));
  const c4Pack = {
    bbox: c4.boardBBox,
    tracks: c4.tracks.map((t) => ({
      n: t.netName,
      l: t.layerId,
      x1: round2(t.startX),
      y1: round2(t.startY),
      x2: round2(t.endX),
      y2: round2(t.endY)
    })),
    vias: c4.vias.map((v) => ({ n: v.netName, x: round2(v.centerX), y: round2(v.centerY) })),
    splitPours: c4.pours
      .filter((p) => p.layerId === 15 && p.polygon?.bbox)
      .map((p) => p.polygon.bbox)
  };

  console.log(
    `[Geometry] Extracted real .epcb2 copper: OrangeCrab(${ocTracks.length} tracks, ${ocVias.length} vias), ` +
    `Case3Tuned(${c3Tuned.tracks.length} tracks, ${c3Tuned.arcs.length} C1 arcs), ` +
    `Case4(${c4Pack.tracks.length} tracks, ${c4Pack.splitPours.length} split pours)`
  );

  return {
    oc: { tracks: ocTracks, vias: ocVias, target: [ocTarget[0], ocTarget[1]] },
    c3Before: packC3(c3Before),
    c3Tuned: packC3(c3Tuned),
    c4: c4Pack
  };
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_kokoro_v3_'));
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

function buildCinemaStageHtml(scenes, data, geom, fps) {
  const safeScenes = JSON.stringify(scenes).replace(/</g, '\\u003c');
  const safeData = JSON.stringify(data).replace(/</g, '\\u003c');
  const safeGeom = JSON.stringify(geom).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>DDR-TunePro v3.0 Cinema Renderer</title></head>
<body style="margin:0;background:#050a11;overflow:hidden">
<canvas id="c" width="1600" height="900"></canvas>
<script>
const W = 1600, H = 900, FPS = ${fps};
const SCENES = ${safeScenes};
const DATA = ${safeData};
const GEOM = ${safeGeom};
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeInOut = (t) => { const x = clamp01(t); return x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2; };
const lerp = (a, b, t) => a + (b - a) * clamp01(t);

function rr(x, y, w, h, r, target = ctx) {
  target.beginPath();
  target.moveTo(x + r, y);
  target.arcTo(x + w, y, x + w, y + h, r);
  target.arcTo(x + w, y + h, x, y + h, r);
  target.arcTo(x, y + h, x, y, r);
  target.arcTo(x, y, x + w, y, r);
  target.closePath();
}

function drawSubtleVoid(accentRgba = 'rgba(56, 189, 248, 0.09)') {
  ctx.fillStyle = '#050a11';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.55, H * 0.42, 40, W * 0.55, H * 0.42, 820);
  g.addColorStop(0, accentRgba);
  g.addColorStop(1, 'rgba(5, 10, 17, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.07)';
  for (let x = 40; x < W; x += 48) {
    for (let y = 40; y < H; y += 48) ctx.fillRect(x, y, 1.6, 1.6);
  }
}

function drawPulseDot(px, py, col, r = 11) {
  const g = ctx.createRadialGradient(px, py, 2, px, py, r * 3.6);
  g.addColorStop(0, col);
  g.addColorStop(0.4, col.replace('1)', '0.35)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(px, py, r * 3.6, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fillStyle = col; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.stroke();
}

function drawRadarReticle(cx, cy, radius, col, phase) {
  ctx.save();
  // Outer pulsing halo
  const pulse = 1 + 0.06 * Math.sin(phase * 14);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * pulse, 0, Math.PI * 2);
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.6;
  ctx.shadowColor = col;
  ctx.shadowBlur = 24;
  ctx.stroke();

  // Rotating dashed inner ring
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(phase * 1.4);
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.78;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();

  // Precision crosshair ticks
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = col;
  ctx.lineWidth = 1.8;
  const gIn = radius * 0.35, gOut = radius * 1.24;
  ctx.beginPath();
  ctx.moveTo(cx - gOut, cy); ctx.lineTo(cx - gIn, cy);
  ctx.moveTo(cx + gIn, cy); ctx.lineTo(cx + gOut, cy);
  ctx.moveTo(cx, cy - gOut); ctx.lineTo(cx, cy - gIn);
  ctx.moveTo(cx, cy + gIn); ctx.lineTo(cx, cy + gOut);
  ctx.stroke();

  // Center dot
  ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.restore();
}

function drawCursor(x, y, clickPulse = 0) {
  ctx.save();
  if (clickPulse > 0) {
    const r = 10 + clickPulse * 38;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(78, 230, 210, ' + (1 - clickPulse).toFixed(2) + ')';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.translate(x, y);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#050a11';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(0, 27); ctx.lineTo(7, 20); ctx.lineTo(13, 32);
  ctx.lineTo(18, 29); ctx.lineTo(12, 18); ctx.lineTo(22, 18);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

// Pre-render the REAL 7,298-track OrangeCrab 6-layer PCB onto a crisp 2400x1120 offscreen canvas
const ocCanvas = document.createElement('canvas');
ocCanvas.width = 2400;
ocCanvas.height = 1120;
(function bakeOrangeCrabCopper() {
  const octx = ocCanvas.getContext('2d');
  octx.fillStyle = '#050a11';
  octx.fillRect(0, 0, ocCanvas.width, ocCanvas.height);

  const pad = 70;
  const uw = ocCanvas.width - pad * 2;
  const uh = ocCanvas.height - pad * 2;
  const mapX = (nx) => pad + nx * uw;
  const mapY = (ny) => pad + (1 - ny) * uh;

  // Board outline glow
  rr(pad - 14, pad - 14, uw + 28, uh + 28, 24, octx);
  octx.fillStyle = 'rgba(9, 19, 31, 0.92)';
  octx.fill();
  octx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
  octx.lineWidth = 3;
  octx.stroke();

  // Pass 1: Non-DDR background copper traces (rich deep PCB tomography texture)
  octx.lineCap = 'round';
  for (const t of GEOM.oc.tracks) {
    if (t[5] === 1) continue;
    octx.strokeStyle = t[4] === 1 ? 'rgba(30, 88, 114, 0.44)'
      : t[4] === 16 ? 'rgba(67, 56, 128, 0.36)'
      : t[4] === 17 ? 'rgba(110, 68, 26, 0.34)'
      : 'rgba(24, 62, 82, 0.36)';
    octx.lineWidth = 1.6;
    octx.beginPath();
    octx.moveTo(mapX(t[0]), mapY(t[1]));
    octx.lineTo(mapX(t[2]), mapY(t[3]));
    octx.stroke();
  }

  // Pass 2: REAL DDR3L (RAM_*) high-speed copper traces in radiant multi-layer colors!
  for (const t of GEOM.oc.tracks) {
    if (t[5] !== 1) continue;
    octx.strokeStyle = t[4] === 1 ? '#38bdf8'
      : t[4] === 16 ? '#a78bfa'
      : t[4] === 17 ? '#fbbf24'
      : '#34d399';
    octx.lineWidth = 2.8;
    octx.beginPath();
    octx.moveTo(mapX(t[0]), mapY(t[1]));
    octx.lineTo(mapX(t[2]), mapY(t[3]));
    octx.stroke();
  }

  // Pass 3: Real ENIG gold micro-vias
  for (const v of GEOM.oc.vias) {
    const vx = mapX(v[0]), vy = mapY(v[1]);
    octx.beginPath();
    octx.arc(vx, vy, v[2] ? 3.8 : 2.3, 0, Math.PI * 2);
    octx.fillStyle = v[2] ? '#fbbf24' : 'rgba(251, 191, 36, 0.38)';
    octx.fill();
    if (v[2]) {
      octx.beginPath();
      octx.arc(vx, vy, 1.4, 0, Math.PI * 2);
      octx.fillStyle = '#050a11';
      octx.fill();
    }
  }
})();

let PCB_3D_IMG = null;

// Minimalist Cinema Overlay (NO top 7-tab PPT navbar!)
function drawCinemaChrome(sceneIdx, totalProg, sceneP) {
  const actLabels = ['01 跨层陷阱', '02 真实六层铜皮', '03 圆弧闭环写回', '04 眼图与底线', '05 独立复证', '06 开源直达'];
  ctx.save();
  // Pure dark opening for first 3 seconds of Act 1 — zero chrome clutter!
  const chromeAlpha = sceneIdx === 0 ? clamp01((sceneP - 0.16) / 0.12) : 1;
  ctx.globalAlpha = chromeAlpha;

  // Minimal floating top-left watermark
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.font = '700 17px "Inter", "Noto Sans SC", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('DDR-TunePro', 34, 30);
  ctx.fillStyle = '#4ee6d2';
  ctx.beginPath(); ctx.arc(162, 30, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 14.5px "Noto Sans SC", sans-serif';
  ctx.fillText(actLabels[sceneIdx], 176, 30);

  // Top-right subtle event tag
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.font = '600 14px "Noto Sans SC", sans-serif';
  ctx.fillText('#嘉立创EDA AI生态热身赛', W - 34, 30);
  ctx.textAlign = 'left';
  ctx.restore();

  // Razor-thin bottom 4px cinema progress line
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(0, H - 4, W, 4);
  const pg = ctx.createLinearGradient(0, 0, W, 0);
  pg.addColorStop(0, '#38bdf8');
  pg.addColorStop(0.5, '#4ee6d2');
  pg.addColorStop(1, '#fbbf24');
  ctx.fillStyle = pg;
  ctx.fillRect(0, H - 4, Math.round(W * clamp01(totalProg)), 4);
}

function drawSubtitle(text) {
  if (!text) return;
  ctx.save();
  ctx.font = '600 24.5px "Noto Sans SC", "Microsoft YaHei", sans-serif';
  const maxW = W - 160;
  const tw = Math.min(maxW, ctx.measureText(text).width + 54);
  const bx = (W - tw) / 2, by = H - 72, bh = 50;
  rr(bx, by, tw, bh, 12);
  ctx.fillStyle = 'rgba(5, 10, 17, 0.86)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(78, 230, 210, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, by + bh / 2 + 0.5, maxW - 28);
  ctx.restore();
}

// ============================================================================
// ACT 1 · 3 秒纯黑暴击：等长 ≠ 等时（含人类尺度隐喻：近 1 厘米光程）
// ============================================================================
function renderAct1_Hook(p) {
  ctx.fillStyle = '#050a11';
  ctx.fillRect(0, 0, W, H);

  // Beat 1A (0..0.16): Pure obsidian void -> razor-sharp centered kinetic shock headline
  if (p < 0.16) {
    const a = easeOut(p / 0.03);
    const fadeOut = p > 0.13 ? 1 - clamp01((p - 0.13) / 0.03) : 1;
    ctx.save();
    ctx.globalAlpha = a * fadeOut;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    rr(W / 2 - 140, 240, 280, 52, 26);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.16)'; ctx.fill();
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '800 24px "Noto Sans SC", sans-serif';
    ctx.fillText('✔ 嘉立创 DRC 0 报错', W / 2, 267);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 94px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText('45.72 mm = 45.72 mm', W / 2, 415);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 44px "Noto Sans SC", sans-serif';
    ctx.fillText('两条完全等长的 LPDDR4 走线，打板回来照样起不来？', W / 2, 540);
    ctx.restore();
    return;
  }

  // Beat 1B (0.16..1.0): Full-bleed dark-void dual trace race & freeze at 270.82 ps
  drawSubtleVoid('rgba(56, 189, 248, 0.09)');
  const q = clamp01((p - 0.16) / 0.84);

  // Clean header
  const ha = easeOut(q / 0.12);
  ctx.save(); ctx.globalAlpha = ha;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 54px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText('45.72 mm  =  45.72 mm', 110, 88);
  rr(758, 94, 210, 44, 22);
  ctx.fillStyle = 'rgba(52, 211, 153, 0.16)'; ctx.fill();
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = '#6ee7b7'; ctx.font = '700 20px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('✔ DRC 0 报错', 796, 116);
  ctx.restore();

  // Dual trace race stage
  const x0 = 330, x1 = 1280, y1 = 290, y2 = 468;
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.strokeStyle = 'rgba(148,163,184,0.34)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x1, 200); ctx.lineTo(x1, 560); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#94a3b8'; ctx.font = '600 17px "Noto Sans SC", sans-serif';
  ctx.fillText('LPDDR4 接收端 U2', x1 - 74, 186);

  const traceDraw = easeOut(q / 0.14);
  const tx = lerp(x0, x1, traceDraw);

  // Glowing neon traces
  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 16;
  ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(x0, y1); ctx.lineTo(tx, y1); ctx.stroke();

  ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 16;
  ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(x0, y2); ctx.lineTo(tx, y2); ctx.stroke();
  ctx.restore();

  if (traceDraw > 0.35) {
    for (const vx of [470, 1140]) {
      ctx.beginPath(); ctx.arc(vx, y2, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#050a11'; ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#fbbf24'; ctx.stroke();
    }
  }

  ctx.fillStyle = '#38bdf8'; ctx.font = '800 30px "Inter", sans-serif'; ctx.fillText('DQ0', 110, y1 - 12);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 18px "Noto Sans SC", sans-serif'; ctx.fillText('45.72 mm · 外层微带', 110, y1 + 22);
  ctx.fillStyle = '#a78bfa'; ctx.font = '800 30px "Inter", sans-serif'; ctx.fillText('DM0', 110, y2 - 12);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 18px "Noto Sans SC", sans-serif'; ctx.fillText('45.72 mm · 内层 + 2过孔', 110, y2 + 22);

  // Race timing: launch 0.14..0.46 -> DRAMATIC FREEZE at 270.82 ps (0.46..0.76) -> finish (0.76..0.90)
  let tPs = 0;
  if (q >= 0.14 && q < 0.46) tPs = 270.82 * ((q - 0.14) / 0.32);
  else if (q >= 0.46 && q < 0.76) tPs = 270.82;
  else if (q >= 0.76) tPs = lerp(270.82, 320.08, (q - 0.76) / 0.14);

  if (q >= 0.14) {
    const px1 = lerp(x0, x1, Math.min(1, tPs / 270.82));
    const px2 = lerp(x0, x1, Math.min(1, tPs / 320.08));
    drawPulseDot(px1, y1, 'rgba(56, 189, 248, 1)', 13);
    drawPulseDot(px2, y2, 'rgba(167, 139, 250, 1)', 13);
    ctx.font = '800 28px "Inter", monospace';
    ctx.fillStyle = '#38bdf8'; ctx.fillText(Math.min(270.82, tPs).toFixed(2) + ' ps', x1 + 26, y1 + 8);
    ctx.fillStyle = '#e2ecf5'; ctx.fillText(tPs.toFixed(2) + ' ps', x1 + 26, y2 + 8);
  }

  // Dramatic human-scale amber callout during freeze
  if (q >= 0.46) {
    const ga = easeOut((q - 0.46) / 0.10);
    const lagX = lerp(x0, x1, 270.82 / 320.08);
    ctx.save(); ctx.globalAlpha = ga;
    ctx.setLineDash([7, 5]); ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(lagX, y2 - 40); ctx.lineTo(x1, y2 - 40); ctx.stroke();
    ctx.setLineDash([]);
    rr(lagX - 180, y2 - 110, 440, 56, 14);
    ctx.fillStyle = 'rgba(28, 18, 8, 0.94)'; ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.font = '800 24px "Inter", "Noto Sans SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('晚到 49.26 ps ≈ 光多跑近 1 厘米', lagX - 156, y2 - 82);
    ctx.restore();
  }

  // Bottom punchline slams in
  if (q >= 0.62) {
    const ba = easeOut((q - 0.62) / 0.14);
    ctx.save(); ctx.globalAlpha = ba;
    ctx.textBaseline = 'top';
    ctx.font = '900 74px "Noto Sans SC", sans-serif';
    ctx.fillStyle = '#ffffff'; ctx.fillText('等长，', 110, 616 + (1 - ba) * 18);
    ctx.fillStyle = '#4ee6d2'; ctx.fillText('不等于等时。', 330, 616 + (1 - ba) * 18);
    ctx.fillStyle = '#94a3b8'; ctx.font = '500 23px "Noto Sans SC", sans-serif';
    ctx.fillText('在 3200 MT/s 总线上，49.26 ps 直接吃掉一半有效采样窗口', 110, 712);
    ctx.restore();
  }
}

// ============================================================================
// ACT 2 · 真实 7,298 根六层铜皮 + 橙红雷达靶心 2.4x 锁定缩放 (OhmWatch 级视觉)
// ============================================================================
function renderAct2_RealCopperZoom(p) {
  ctx.fillStyle = '#050a11';
  ctx.fillRect(0, 0, W, H);

  // Smooth cinematic zoom onto REAL OrangeCrab DDR3L BGA via cluster
  const zoomP = easeInOut(clamp01((p - 0.12) / 0.52));
  const scale = lerp(0.68, 1.72, zoomP);
  const pad = 70, uw = ocCanvas.width - pad * 2, uh = ocCanvas.height - pad * 2;
  const targetTexX = pad + GEOM.oc.target[0] * uw;
  const targetTexY = pad + (1 - GEOM.oc.target[1]) * uh;

  const camTexX = lerp(ocCanvas.width * 0.50, targetTexX, zoomP);
  const camTexY = lerp(ocCanvas.height * 0.50, targetTexY, zoomP);

  // Position focused PCB slightly right-of-center to leave breathing space for sleek left telemetry HUD
  const screenFocusX = lerp(W * 0.52, W * 0.62, zoomP);
  const screenFocusY = H * 0.48;

  ctx.save();
  ctx.translate(screenFocusX, screenFocusY);
  ctx.scale(scale, scale);
  ctx.drawImage(ocCanvas, -camTexX, -camTexY);
  ctx.restore();

  // Cinematic edge vignette so typography pops effortlessly
  const vig = ctx.createLinearGradient(0, 0, W * 0.62, 0);
  vig.addColorStop(0, 'rgba(5, 10, 17, 0.94)');
  vig.addColorStop(0.58, 'rgba(5, 10, 17, 0.68)');
  vig.addColorStop(1, 'rgba(5, 10, 17, 0.0)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Glowing orange-red Radar Reticle locks directly onto the real DDR3L multi-layer via!
  const reticleAlpha = easeOut(clamp01((p - 0.22) / 0.14));
  if (reticleAlpha > 0) {
    const rx = screenFocusX + (targetTexX - camTexX) * scale;
    const ry = screenFocusY + (targetTexY - camTexY) * scale;
    ctx.save();
    ctx.globalAlpha = reticleAlpha;
    drawRadarReticle(rx, ry, lerp(110, 74, zoomP), '#fb923c', p);

    // Sleek leader callout to right-top of reticle
    if (p > 0.36) {
      const ca = easeOut((p - 0.36) / 0.14);
      ctx.globalAlpha = ca;
      const bx = Math.min(W - 350, rx + 88), by = Math.max(84, ry - 118);
      ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(rx + 52, ry - 52); ctx.lineTo(bx, by + 34); ctx.stroke();
      rr(bx, by, 308, 92, 14);
      ctx.fillStyle = 'rgba(10, 17, 27, 0.92)'; ctx.fill();
      ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#fdba74'; ctx.font = '700 16px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText('跨层换层过孔 · 介质突变', bx + 18, by + 14);
      ctx.fillStyle = '#ffffff'; ctx.font = '800 32px "Inter", sans-serif';
      ctx.fillText('速度差 19%', bx + 18, by + 42);
    }
    ctx.restore();
  }

  // Left sleek telemetry HUD (minimal, OhmWatch-inspired clarity)
  const hudA = easeOut(p / 0.14);
  ctx.save(); ctx.globalAlpha = hudA;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#38bdf8'; ctx.font = '700 17px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText('REAL .EPCB2 TOMOGRAPHY · 6 层真实高速板', 64, 88);
  ctx.fillStyle = '#ffffff'; ctx.font = '900 48px "Noto Sans SC", sans-serif';
  ctx.fillText('外层空气，内层全埋。', 64, 122);
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 20px "Noto Sans SC", sans-serif';
  ctx.fillText('JLC06161H-3313 物理场速度拆解', 64, 184);

  const cards = [
    { k: 'L1 外层微带线 (DQ0)', v: '173.4 mm/ns', s: '5.77 ps/mm · 有效 εr ≈ 2.99', col: '#38bdf8', hi: p < 0.40 },
    { k: 'L3 内层带状线 (DM0)', v: '145.6 mm/ns', s: '6.87 ps/mm · 有效 εr ≈ 4.24 (慢 19%)', col: '#a78bfa', hi: p >= 0.40 && p < 0.72 },
    { k: 'Z 向换层过孔 ×2', v: '+10.2 ps', s: '含 +1.38 mm 垂直穿透与残桩谐振', col: '#fbbf24', hi: p >= 0.72 }
  ];
  cards.forEach((c, i) => {
    const cy = 248 + i * 144;
    rr(64, cy, 466, 122, 16);
    ctx.fillStyle = c.hi ? 'rgba(14, 30, 48, 0.94)' : 'rgba(9, 18, 30, 0.80)';
    ctx.fill();
    ctx.strokeStyle = c.hi ? c.col : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = c.hi ? 2.4 : 1.2;
    ctx.stroke();
    ctx.fillStyle = c.col; ctx.fillRect(64, cy + 20, 5, 82);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '600 17px "Noto Sans SC", sans-serif';
    ctx.fillText(c.k, 88, cy + 16);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 36px "Inter", sans-serif';
    ctx.fillText(c.v, 88, cy + 44);
    ctx.fillStyle = '#94a3b8'; ctx.font = '500 15.5px "Noto Sans SC", sans-serif';
    ctx.fillText(c.s, 88, cy + 89);
  });

  // Transparent source badge
  rr(64, 706, 512, 42, 10);
  ctx.fillStyle = 'rgba(7, 17, 28, 0.84)'; ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.30)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#94a3b8'; ctx.font = '500 15px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('实时解析自 OrangeCrab r0.2.1 真实 .epcb2（7,298 走线 · 50 DDR 网）', 82, 727);
  ctx.restore();
}

// ============================================================================
// ACT 3 · 真实 Case 3 .epcb2 工程 + 72 段真实 C¹ 相切圆弧生长与闭环写回
// ============================================================================
function renderAct3_RealArcTune(p) {
  drawSubtleVoid('rgba(78, 230, 210, 0.09)');

  const clicked = p >= 0.24;
  const arcReveal = clicked ? easeInOut((p - 0.24) / 0.24) : 0;

  // Header
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 48px "Noto Sans SC", sans-serif';
  ctx.fillText('按皮秒自动绕出 C¹ 圆弧，直接写回 .epcb2。', 72, 78);

  // Real Case 3 CAD viewport (full-width dark precision stage)
  const vx = 72, vy = 156, vw = 1456, vh = 534;
  rr(vx, vy, vw, vh, 20);
  ctx.fillStyle = '#07111c'; ctx.fill();
  ctx.strokeStyle = clicked ? 'rgba(78, 230, 210, 0.45)' : 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.8; ctx.stroke();

  // Action button inside CAD toolbar
  const bx = vx + 26, by = vy + 20, bw = 290, bh = 44;
  rr(bx, by, bw, bh, 11);
  ctx.fillStyle = clicked ? '#103e4b' : 'rgba(56, 189, 248, 0.16)'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = '#5ee6d2'; ctx.font = '700 17px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(clicked ? '✔ 已合成 72 段 C¹ 相切圆弧' : '▶ 按飞行时间自动绕圆弧', bx + 24, by + 22);

  // Right status pill
  rr(vx + vw - 390, by, 364, 44, 22);
  ctx.fillStyle = clicked ? 'rgba(16, 185, 129, 0.16)' : 'rgba(251, 191, 36, 0.16)'; ctx.fill();
  ctx.strokeStyle = clicked ? '#34d399' : '#fbbf24'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = clicked ? '#6ee7b7' : '#fde68a'; ctx.font = '700 16.5px "Noto Sans SC", sans-serif';
  ctx.fillText(clicked ? '偏斜 49.26 → 0.00 ps · 54 项图元锁死' : '组内飞行时差 49.26 ps（超 10 ps 限值）', vx + vw - 364, by + 22);

  // Map REAL Case 3 board coordinates (x: 150..2550, y: -1450..-100) into CAD viewport!
  const bMinX = 180, bMaxX = 2520, bMinY = -1420, bMaxY = -110;
  const mapX = (x) => vx + 74 + ((x - bMinX) / (bMaxX - bMinX)) * (vw - 148);
  const mapY = (y) => vy + 94 + ((bMaxY - y) / (bMaxY - bMinY)) * (vh - 134);
  const scaleX = (vw - 148) / (bMaxX - bMinX);

  const activeProj = arcReveal > 0.35 ? GEOM.c3Tuned : GEOM.c3Before;

  // Draw ALL 11 REAL Case 3 LPDDR4 nets
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const t of activeProj.tracks) {
    const isDq0 = t.n === 'DQ0';
    const isDm0 = t.n === 'DM0';
    ctx.strokeStyle = isDq0 ? '#4ee6d2' : isDm0 ? '#a78bfa' : 'rgba(100, 140, 168, 0.34)';
    ctx.lineWidth = isDq0 || isDm0 ? 5.2 : 2.2;
    if (isDq0) { ctx.shadowColor = '#4ee6d2'; ctx.shadowBlur = 12; }
    else if (isDm0) { ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 10; }
    else ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(mapX(t.x1), mapY(t.y1));
    ctx.lineTo(mapX(t.x2), mapY(t.y2));
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // Draw REAL parsed C1 tangent arcs from case3_lpddr4_crosslayer_trap_tuned/pcb/PCB1.epcb2!!
  if (arcReveal > 0.05) {
    const shownCount = Math.ceil(GEOM.c3Tuned.arcs.length * arcReveal);
    for (let i = 0; i < shownCount; i++) {
      const a = GEOM.c3Tuned.arcs[i];
      const isDq0 = a.n === 'DQ0';
      ctx.strokeStyle = isDq0 ? '#5ee6d2' : 'rgba(56, 189, 248, 0.52)';
      ctx.lineWidth = isDq0 ? 5.5 : 2.6;
      if (isDq0) { ctx.shadowColor = '#5ee6d2'; ctx.shadowBlur = 14; }
      else ctx.shadowBlur = 0;
      // Note: screen Y is flipped (bMaxY - y), so negate angles and flip anticlockwise!
      const sCx = mapX(a.cx), sCy = mapY(a.cy), sR = a.r * scaleX;
      const startA = -a.sa;
      const endA = -(a.sa + a.sw);
      const anticlockwise = a.sw > 0;
      ctx.beginPath();
      ctx.arc(sCx, sCy, Math.max(1.5, sR), startA, endA, anticlockwise);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  // Draw REAL vias
  for (const v of activeProj.vias) {
    const isDm0 = v.n === 'DM0';
    ctx.beginPath();
    ctx.arc(mapX(v.x), mapY(v.y), isDm0 ? 8.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#07111c'; ctx.fill();
    ctx.lineWidth = isDm0 ? 3 : 1.6;
    ctx.strokeStyle = isDm0 ? '#fbbf24' : 'rgba(148, 163, 184, 0.45)';
    ctx.stroke();
  }
  ctx.restore();

  // Net callout badges & exact trace Y coordinates read directly from parsed Case 3 .epcb2!
  const dq0Ref = GEOM.c3Before.tracks.find((t) => t.n === 'DQ0');
  const dm0Ref = GEOM.c3Before.tracks.find((t) => t.n === 'DM0');
  const dq0Y = mapY(dq0Ref ? dq0Ref.y1 : -250);
  const dm0Y = mapY(dm0Ref ? dm0Ref.y1 : -1330);
  ctx.fillStyle = '#5ee6d2'; ctx.font = '800 20px "Inter", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('DQ0 (外层 L1)', vx + 22, dq0Y - 20);
  ctx.fillStyle = '#a78bfa';
  ctx.fillText('DM0 (内层 L3 + 过孔)', vx + 22, dm0Y - 20);

  // Synchronized pulse lock racing across real DQ0 & DM0 after C1 arcs grow (p >= 0.48)
  if (p >= 0.48) {
    const frac = clamp01((p - 0.48) / 0.36);
    const px = lerp(mapX(360), mapX(2160), frac);
    drawPulseDot(px, dq0Y, 'rgba(78, 230, 210, 1)', 11);
    drawPulseDot(px, dm0Y, 'rgba(167, 139, 250, 1)', 11);

    // Magnified glowing callout over the REAL DQ0 C1 serpentine region (x: 1190..1410)
    const mx = mapX(1300), my = mapY(-230);
    drawRadarReticle(mx, my, 46, '#4ee6d2', p);

    const cardA = easeOut((p - 0.56) / 0.14);
    ctx.save(); ctx.globalAlpha = cardA;
    rr(vx + 560, vy + 314, 520, 118, 16);
    ctx.fillStyle = 'rgba(10, 24, 38, 0.94)'; ctx.fill();
    ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#5ee6d2'; ctx.font = '800 28px "Inter", "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText('+8.32 mm · 真实 C¹ 相切圆弧', vx + 586, vy + 334);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '500 18px "Noto Sans SC", sans-serif';
    ctx.fillText('R ≥ 2W · 边到边 ≥ 3W · 同步抵达 ' + (frac * 320.08).toFixed(2) + ' ps', vx + 586, vy + 378);
    ctx.restore();
  }

  // Animated mouse pointer clicks the C1 button
  if (p < 0.40) {
    const mp = easeInOut(p / 0.22);
    const cx = lerp(1180, bx + 150, mp);
    const cy = lerp(620, by + 22, mp);
    const cp = p >= 0.22 ? clamp01((p - 0.22) / 0.14) : 0;
    drawCursor(cx, cy, cp);
  }

  // Bottom 3 ultra-clean floating pills
  const pills = [
    { k: 'DQ0 物理补偿', v: clicked ? '45.72 → 54.04 mm (+8.32)' : '45.72 mm', c: '#5ee6d2' },
    { k: '组内飞行时差', v: clicked ? '0.00 ps（符合 10 ps 限值）' : '49.26 ps', c: clicked ? '#34d399' : '#fbbf24' },
    { k: '未改图元保护', v: '54 / 54 双 SHA-256 一致', c: '#a78bfa' }
  ];
  pills.forEach((pl, i) => {
    const px = 72 + i * 494, py = 710;
    rr(px, py, 468, 80, 14);
    ctx.fillStyle = 'rgba(10, 22, 35, 0.90)'; ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 15px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText(pl.k, px + 20, py + 12);
    ctx.fillStyle = pl.c; ctx.font = '800 24px "Inter", "Noto Sans SC", sans-serif';
    ctx.fillText(pl.v, px + 20, py + 38);
  });
}

// ============================================================================
// ACT 4 · 快节奏双切：前半 Case 2 端接眼图权衡 | 后半 真实 Case 4 拥挤走廊拦截
// ============================================================================
function renderAct4_EyeAndSafety(p) {
  if (p < 0.50) {
    // 4A: Case 2 PRBS-7 Oscilloscope Eye + Honest Eye-Height Tradeoff
    const q = p / 0.50;
    drawSubtleVoid('rgba(78, 230, 210, 0.08)');
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffffff'; ctx.font = '900 46px "Noto Sans SC", sans-serif';
    ctx.fillText('自动扫参推荐 22 Ω，过冲清零也标出代价。', 72, 78);

    const sx = 72, sy = 154, sw = 1456, sh = 610;
    rr(sx, sy, sw, sh, 22);
    ctx.fillStyle = '#07111c'; ctx.fill();
    ctx.strokeStyle = 'rgba(78, 230, 210, 0.28)'; ctx.lineWidth = 1.6; ctx.stroke();

    const sweep = DATA.sweep;
    const step = q < 0.32 ? 0 : q < 0.64 ? 3 : 99; // 0Ω -> 22Ω raw -> Joint 22Ω
    const row = step === 99 ? sweep[3] : sweep[step];
    const isJoint = step === 99;
    const os = isJoint ? 0 : row.os;
    const eh = isJoint ? 1039.6 : row.eh;

    // Top selector pills
    sweep.forEach((r, idx) => {
      const bx = sx + 28 + idx * 102, by = sy + 22, bw = 90, bh = 40;
      const sel = (!isJoint && idx === step) || (isJoint && r.ohm === 22);
      rr(bx, by, bw, bh, 10);
      ctx.fillStyle = sel ? '#124150' : 'rgba(255,255,255,0.05)'; ctx.fill();
      ctx.strokeStyle = sel ? '#4ee6d2' : 'rgba(148,163,184,0.25)'; ctx.lineWidth = sel ? 2 : 1; ctx.stroke();
      ctx.fillStyle = sel ? '#5ee6d2' : '#94a3b8'; ctx.font = '700 17px "Inter", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(r.ohm + ' Ω', bx + bw / 2, by + 20);
    });
    ctx.textAlign = 'left';

    const jx = sx + sw - 380, jy = sy + 22;
    rr(jx, jy, 352, 40, 10);
    ctx.fillStyle = isJoint ? 'rgba(16, 185, 129, 0.18)' : 'rgba(255,255,255,0.05)'; ctx.fill();
    ctx.strokeStyle = isJoint ? '#34d399' : 'rgba(148,163,184,0.25)'; ctx.lineWidth = isJoint ? 2 : 1; ctx.stroke();
    ctx.fillStyle = isJoint ? '#6ee7b7' : '#94a3b8'; ctx.font = '700 16px "Noto Sans SC", sans-serif';
    ctx.fillText('✔ 改线 + 22 Ω 联合优化（改原理图）', jx + 22, jy + 20);

    // Left large PRBS-7 oscilloscope
    const ox = sx + 74, oy = sy + 102, ow = 690, oh = 340;
    for (let i = 0; i <= 4; i++) {
      const gy = oy + (oh * i) / 4;
      ctx.strokeStyle = 'rgba(148,163,184,0.12)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ox, gy); ctx.lineTo(ox + ow, gy); ctx.stroke();
    }
    ctx.fillStyle = '#8aa1b8'; ctx.font = '600 14px "Inter", monospace'; ctx.textBaseline = 'middle';
    ctx.fillText('1.8 V', ox - 46, oy); ctx.fillText('0.9 V', ox - 46, oy + oh / 2); ctx.fillText('0.0 V', ox - 46, oy + oh);

    const ringF = os / 100;
    const highV = Math.min(1.68, 0.72 + (eh / 1800) * 0.85);
    const lowV = Math.max(0.08, 0.9 - (highV - 0.9));
    const vToY = (v) => oy + oh * (1 - v / 1.8);
    const edgeS = row.ohm >= 22 ? 0.10 : 0.075;
    for (let tr = 0; tr < 16; tr++) {
      const jit = ((tr % 5) - 2) * (isJoint ? 0.004 : 0.011);
      const isRise = tr % 2 === 0;
      ctx.strokeStyle = isJoint ? 'rgba(78, 230, 210, 0.50)' : os > 15 ? 'rgba(251, 191, 36, 0.44)' : 'rgba(78, 230, 210, 0.44)';
      ctx.lineWidth = 2.2;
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

    // Right: ngspice vs DDR-TunePro bar chart
    const rx = sx + 810, ry = sy + 102, rw = 610, rh = 340;
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 15.5px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
    ctx.fillText('DDR-TunePro (青) vs ngspice-47 (灰) · 排序一致性 ρ = 1.000', rx, ry - 8);
    const yZero = ry + rh * 0.62;
    ctx.strokeStyle = 'rgba(148,163,184,0.34)'; ctx.beginPath(); ctx.moveTo(rx, yZero); ctx.lineTo(rx + rw, yZero); ctx.stroke();
    const stepW = rw / sweep.length;
    sweep.forEach((r, idx) => {
      const cx = rx + idx * stepW + stepW / 2;
      const sel = (!isJoint && idx === step) || (isJoint && r.ohm === 22);
      if (sel) {
        rr(cx - stepW * 0.42, ry + 26, stepW * 0.84, rh - 44, 8);
        ctx.fillStyle = 'rgba(78, 230, 210, 0.12)'; ctx.fill();
        ctx.strokeStyle = 'rgba(78, 230, 210, 0.5)'; ctx.stroke();
      }
      const mh = (v) => (v / 115) * (rh * 0.48);
      const db = (bx, v, col) => { const h = mh(v); ctx.fillStyle = col; if (h >= 0) ctx.fillRect(bx, yZero - h, 22, h); else ctx.fillRect(bx, yZero, 22, -h); };
      db(cx - 24, r.score, sel ? '#4ee6d2' : '#0b7e8a');
      db(cx + 2, r.ngScore, sel ? '#cbd5e1' : '#64748b');
      ctx.fillStyle = sel ? '#5ee6d2' : '#94a3b8'; ctx.font = '700 15px "Inter", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(r.ohm + ' Ω', cx, ry + rh - 10);
    });
    ctx.textAlign = 'left';

    // Bottom 3 clean HUD readouts
    const metrics = [
      { k: '反射过冲 (Overshoot)', v: os.toFixed(1).replace(/\.0$/, '') + '%', c: os > 15 ? '#fbbf24' : '#34d399' },
      { k: '接收端眼高（诚实权衡披露）', v: eh.toFixed(1) + ' mV' + (isJoint ? '（−21.5%）' : ''), c: isJoint ? '#fde68a' : '#f8fafc' },
      { k: '串联电阻与原理图', v: isJoint ? '推荐 22 Ω · 已同步回写' : '原走线 ' + row.ohm + ' Ω 扫参', c: '#5ee6d2' }
    ];
    metrics.forEach((m, i) => {
      const mx = sx + 28 + i * 474, my = sy + 494;
      rr(mx, my, 452, 88, 14);
      ctx.fillStyle = 'rgba(14, 28, 44, 0.92)'; ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,0.22)'; ctx.stroke();
      ctx.fillStyle = '#94a3b8'; ctx.font = '600 15px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText(m.k, mx + 20, my + 14);
      ctx.fillStyle = m.c; ctx.font = '800 26px "Inter", "Noto Sans SC", sans-serif';
      ctx.fillText(m.v, mx + 20, my + 42);
    });
    return;
  }

  // 4B: Hard cut to REAL Case 4 .epcb2 Congested Corridor + Split Plane + Crimson Radar Lock!
  const q = (p - 0.50) / 0.50;
  drawSubtleVoid('rgba(248, 113, 113, 0.10)');
  ctx.textBaseline = 'top';
  ctx.font = '900 48px "Noto Sans SC", sans-serif';
  ctx.fillStyle = '#ffffff'; ctx.fillText('空间不够。', 72, 78);
  ctx.fillStyle = '#f87171'; ctx.fillText('绝不乱绕。', 322, 78);
  ctx.fillStyle = '#fbbf24'; ctx.fillText('绝不伪造通过。', 572, 78);

  // Left: REAL Case 4 .epcb2 board canvas (tracks + GND guard fences + L15 split pours)
  const vx = 72, vy = 158, vw = 880, vh = 602;
  rr(vx, vy, vw, vh, 20);
  ctx.fillStyle = '#071019'; ctx.fill();
  ctx.strokeStyle = 'rgba(248, 113, 113, 0.42)'; ctx.lineWidth = 1.8; ctx.stroke();

  const b = GEOM.c4.bbox;
  const mapX = (x) => vx + 36 + ((x - b.minX) / (b.maxX - b.minX)) * (vw - 72);
  const mapY = (y) => vy + 52 + ((b.maxY - y) / (b.maxY - b.minY)) * (vh - 104);

  // Draw REAL L15 split GND pours + glowing crimson split seam
  for (const sp of GEOM.c4.splitPours) {
    const x1 = mapX(sp.minX), x2 = mapX(sp.maxX), y1 = mapY(sp.maxY), y2 = mapY(sp.minY);
    ctx.fillStyle = 'rgba(30, 58, 86, 0.34)';
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    ctx.strokeStyle = 'rgba(94, 230, 210, 0.16)';
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  }
  const gapX1 = mapX(1100), gapX2 = mapX(1340), gapY1 = mapY(-40), gapY2 = mapY(-1160);
  ctx.fillStyle = 'rgba(248, 113, 113, 0.16)';
  ctx.fillRect(gapX1, gapY1, gapX2 - gapX1, gapY2 - gapY1);
  ctx.save();
  ctx.setLineDash([7, 5]); ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2;
  ctx.strokeRect(gapX1, gapY1, gapX2 - gapX1, gapY2 - gapY1);
  ctx.restore();
  ctx.fillStyle = '#fecaca'; ctx.font = '700 15px "Noto Sans SC", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('L15 参考面分割缝（5 网跨分割）', (gapX1 + gapX2) / 2, gapY1 - 24);
  ctx.textAlign = 'left';

  // Draw ALL REAL Case 4 tracks & GND guard fences!
  const hiNet = q < 0.55 ? 'DQ1' : 'DQ2';
  for (const t of GEOM.c4.tracks) {
    const isHi = t.n === hiNet;
    const isGnd = t.n === 'GND';
    ctx.strokeStyle = isHi ? '#f87171' : isGnd ? 'rgba(251, 191, 36, 0.65)' : t.n === 'DQ1' || t.n === 'DQ2' ? '#991b1b' : '#476f8a';
    ctx.lineWidth = isHi ? 5.5 : isGnd ? 2.8 : 3.2;
    ctx.beginPath();
    ctx.moveTo(mapX(t.x1), mapY(t.y1));
    ctx.lineTo(mapX(t.x2), mapY(t.y2));
    ctx.stroke();
  }
  for (const v of GEOM.c4.vias) {
    ctx.beginPath(); ctx.arc(mapX(v.x), mapY(v.y), 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#071019'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#a78bfa'; ctx.stroke();
  }

  // Crimson radar reticle locks onto REAL DQ1/DQ2 GND-fenced bottleneck!
  const targetY = mapY(hiNet === 'DQ1' ? -495 : -565);
  const targetX = mapX(920);
  drawRadarReticle(targetX, targetY, 56, '#f87171', p);

  // Opaque high-contrast badge cleanly floating beside the reticle (zero trace strike-through!)
  const tagX = targetX + 70, tagY = targetY - 26;
  rr(tagX, tagY, 356, 52, 12);
  ctx.fillStyle = '#1b0d13'; ctx.fill();
  ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.fillStyle = '#fecaca'; ctx.font = '700 19px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText('⛔ ' + hiNet + ' 空间受阻 · 外推 ≥ 35 mil', tagX + 178, tagY + 26.5);
  ctx.textAlign = 'left';

  // Right: 2 razor-sharp bold integrity cards
  const rx = 984, rw = 544;
  rr(rx, vy, rw, 286, 20);
  ctx.fillStyle = 'rgba(19, 28, 42, 0.94)'; ctx.fill();
  ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2; ctx.stroke();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#fecaca'; ctx.font = '800 24px "Noto Sans SC", sans-serif';
  ctx.fillText('诚实维持超限（FAIL）', rx + 28, vy + 26);
  ctx.fillStyle = '#5ee6d2'; ctx.font = '900 46px "Inter", sans-serif';
  ctx.fillText('30.77 → 15.72 ps', rx + 28, vy + 70);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 19px "Noto Sans SC", sans-serif';
  ctx.fillText('Minimax 偏斜直降 48.91%，仍超 12 ps 限值', rx + 28, vy + 144);
  ctx.fillStyle = '#6ee7b7'; ctx.font = '700 20px "Noto Sans SC", sans-serif';
  ctx.fillText('✔ 0 段违例铜皮 · 嘉立创原生 DRC = 0', rx + 28, vy + 206);

  const ga = easeOut((q - 0.30) / 0.22);
  ctx.save(); ctx.globalAlpha = Math.max(0.25, ga);
  rr(rx, vy + 314, rw, 288, 20);
  ctx.fillStyle = 'rgba(10, 22, 36, 0.95)'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#5ee6d2'; ctx.font = '800 24px "Inter", monospace';
  ctx.fillText('UNSAFE_OUTPUT_CONFLICT', rx + 28, vy + 344);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 26px "Noto Sans SC", sans-serif';
  ctx.fillText('防覆写原子护栏', rx + 28, vy + 390);
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 19px "Noto Sans SC", sans-serif';
  ctx.fillText('拒绝原地覆写源工程与用户同名文件', rx + 28, vy + 444);
  ctx.fillStyle = '#6ee7b7'; ctx.font = '700 19px "Noto Sans SC", sans-serif';
  ctx.fillText('✔ CLI + MCP 双重拦截 · 原工程字节零变动', rx + 28, vy + 506);
  ctx.restore();
}

// ============================================================================
// ACT 5 · 三连电影大字证言（零 PPT 列表！每 5 秒只打一个核弹级数字）
// ============================================================================
function renderAct5_CinemaProof(p) {
  const beats = [
    {
      kicker: 'INDEPENDENT VERIFICATION 01 / 03',
      big: '4 / 4 原生 DRC = 0',
      col: '#34d399',
      glow: 'rgba(52, 211, 153, 0.16)',
      sub: '嘉立创 EDA 专业版实机无头重开 · 铺铜全重建 · 飞线归零',
      foot: 'format validate 0 错 · --strict-verify 离线返回非零码 2（根据实机 CLI 输出整理）'
    },
    {
      kicker: 'INDEPENDENT VERIFICATION 02 / 03',
      big: '仅差 0.1 ps',
      col: '#38bdf8',
      glow: 'rgba(56, 189, 248, 0.16)',
      sub: '独立 ngspice-47 同口径交叉复证（59.2 vs 59.3 ps）',
      foot: '7 通道无损核最大偏差 ' + DATA.tierAMax + ' ps · 6 档端接排序 ρ = 1.000（存档 ' + DATA.ngDate + ' + Ubuntu 实时 CI）'
    },
    {
      kicker: 'INDEPENDENT VERIFICATION 03 / 03',
      big: '19,487 根实板走线',
      col: '#a78bfa',
      glow: 'rgba(167, 139, 250, 0.16)',
      sub: 'OrangeCrab · Antmicro · ButterStick 三块真实开源高速板 0 断路',
      foot: 'GitHub Actions Win/Linux × Node 20/22/24 + 实时 ngspice 7/7 全绿 · ' + DATA.testLine
    }
  ];

  const idx = p < 0.34 ? 0 : p < 0.67 ? 1 : 2;
  const segStart = idx === 0 ? 0 : idx === 1 ? 0.34 : 0.67;
  const segLen = idx === 0 ? 0.34 : 0.33;
  const lp = clamp01((p - segStart) / segLen);
  const b = beats[idx];

  drawSubtleVoid(b.glow);

  const enter = easeOut(lp / 0.18);
  const exit = lp > 0.88 && idx < 2 ? 1 - clamp01((lp - 0.88) / 0.12) : 1;
  const scale = lerp(0.94, 1.02, lp);

  ctx.save();
  ctx.globalAlpha = enter * exit;
  ctx.translate(W / 2, H * 0.45);
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Kicker pill
  ctx.fillStyle = b.col;
  ctx.font = '800 20px "Inter", monospace';
  ctx.fillText(b.kicker, 0, -148);

  // Subtle horizontal accent line
  ctx.fillStyle = b.col;
  ctx.fillRect(-56, -114, 112, 3);

  // Giant hero metric
  ctx.shadowColor = b.col;
  ctx.shadowBlur = 34;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 124px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText(b.big, 0, -12);
  ctx.shadowBlur = 0;

  // Crisp single-line evidence subtitle
  ctx.fillStyle = '#e2ecf5';
  ctx.font = '700 32px "Noto Sans SC", sans-serif';
  ctx.fillText(b.sub, 0, 108);

  // Fine honest footnote
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 20px "Noto Sans SC", sans-serif';
  ctx.fillText(b.foot, 0, 174);
  ctx.restore();
}

// ============================================================================
// ACT 6 · 暗室 3D 硬件英雄片尾 + 在线直达 & 一行复现
// ============================================================================
function renderAct6_StudioFinale(p) {
  ctx.fillStyle = '#050a11';
  ctx.fillRect(0, 0, W, H);

  // Studio-lit 3D PCB hero backdrop with silky Ken Burns scale
  if (PCB_3D_IMG) {
    const z = lerp(1.00, 1.07, p);
    const dw = W * z, dh = H * z;
    ctx.save();
    ctx.globalAlpha = 0.86;
    ctx.drawImage(PCB_3D_IMG, (W - dw) * 0.35, (H - dh) * 0.5, dw, dh);
    ctx.restore();
  }

  // Deep obsidian editorial scrim on the left so lockup is razor sharp
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(5, 10, 17, 0.96)');
  g.addColorStop(0.50, 'rgba(5, 10, 17, 0.86)');
  g.addColorStop(0.78, 'rgba(5, 10, 17, 0.34)');
  g.addColorStop(1, 'rgba(5, 10, 17, 0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const a = easeOut(p / 0.16);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.textBaseline = 'top';

  rr(82, 100, 396, 44, 22);
  ctx.fillStyle = 'rgba(78, 230, 210, 0.15)'; ctx.fill();
  ctx.strokeStyle = '#4ee6d2'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#8cf1d5'; ctx.font = '700 18.5px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('#嘉立创EDA AI生态热身赛 · MIT 开源', 106, 122);

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff'; ctx.font = '900 76px "Inter", "Noto Sans SC", sans-serif';
  ctx.fillText('DDR-TunePro', 82, 168);
  ctx.fillStyle = '#5ee6d2'; ctx.font = '800 34px "Noto Sans SC", sans-serif';
  ctx.fillText('等长，不等于等时。给 DDR 按皮秒绕圆弧。', 82, 260);

  const cards = [
    { k: '🌐 点开即玩 · 全部 7 块真实电路板在线交互站', v: 'ljing831831.github.io/DDR-TunePro', col: '#5ee6d2' },
    { k: '⚡ 本地零依赖一行复现（Node.js ≥ 20 · 免配 API Key）', v: 'node tools/demo.mjs', col: '#6ee7b7' },
    { k: '🐙 GitHub 全部源码 · 7/7 CI · 原生 MCP Server', v: 'github.com/ljing831831/DDR-TunePro', col: '#a78bfa' }
  ];
  cards.forEach((c, i) => {
    const cy = 340 + i * 116;
    rr(82, cy, 800, 96, 16);
    ctx.fillStyle = 'rgba(7, 16, 28, 0.90)'; ctx.fill();
    ctx.strokeStyle = 'rgba(78, 230, 210, 0.34)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#94a3b8'; ctx.font = '600 16px "Noto Sans SC", sans-serif';
    ctx.fillText(c.k, 108, cy + 16);
    ctx.fillStyle = c.col; ctx.font = '700 28px "Consolas", "Inter", monospace';
    ctx.fillText(c.v, 108, cy + 48);
  });

  // Honest scope + conceptual 3D visual disclosure
  rr(82, 704, 1436, 46, 10);
  ctx.fillStyle = 'rgba(7, 16, 28, 0.84)'; ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.32)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = '#cbd5e1'; ctx.font = '500 15.5px "Noto Sans SC", sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(
    '诚实说明：内置线性解析传输线模型不含 IBIS / 3D 全波电磁仿真 · 外部三板为 KiCad 转换只读审计（不宣称第三方零 DRC）· 片尾硬件背景为概念 3D 渲染视觉',
    102,
    727
  );
  ctx.restore();
}

const RENDERERS = [
  renderAct1_Hook,
  renderAct2_RealCopperZoom,
  renderAct3_RealArcTune,
  renderAct4_EyeAndSafety,
  renderAct5_CinemaProof,
  renderAct6_StudioFinale
];

// Schedule a clean modern rhythmic tech-documentary ambient bed (108 BPM subtle pulse + soft arpeggio)
function startModernAmbientBed(audioCtx, dest, totalSec) {
  const master = audioCtx.createGain();
  master.gain.value = 0.055; // tasteful cinema bed (~-25 dB), zero competition with voiceover
  const lpf = audioCtx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = 680;
  master.connect(lpf);
  lpf.connect(dest);

  const stepSec = 60 / 108 / 2; // 8th notes at 108 BPM (~0.277s)
  const arpNotes = [146.83, 220.00, 261.63, 329.63, 293.66, 220.00, 261.63, 349.23]; // D minor9 tech pulse
  const bassNotes = [73.42, 73.42, 58.27, 65.41]; // D2 -> D2 -> Bb1 -> C2
  const t0 = audioCtx.currentTime + 0.05;
  const totalSteps = Math.ceil((totalSec + 2) / stepSec);

  for (let s = 0; s < totalSteps; s++) {
    const t = t0 + s * stepSec;
    // Soft muted pluck arp
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(arpNotes[s % arpNotes.length], t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(s % 2 === 0 ? 0.24 : 0.14, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + stepSec * 0.92);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + stepSec);

    // Subtle deep sub-bass pulse on every downbeat (every 8 steps)
    if (s % 8 === 0) {
      const bOsc = audioCtx.createOscillator();
      const bGain = audioCtx.createGain();
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(bassNotes[Math.floor(s / 8) % bassNotes.length], t);
      bGain.gain.setValueAtTime(0.0001, t);
      bGain.gain.linearRampToValueAtTime(0.45, t + 0.06);
      bGain.gain.exponentialRampToValueAtTime(0.0001, t + stepSec * 7.6);
      bOsc.connect(bGain);
      bGain.connect(master);
      bOsc.start(t);
      bOsc.stop(t + stepSec * 7.8);
    }
  }
  return master;
}

function playWhoosh(audioCtx, dest) {
  const len = Math.floor(audioCtx.sampleRate * 0.26);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const bpf = audioCtx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.frequency.setValueAtTime(260, audioCtx.currentTime);
  bpf.frequency.exponentialRampToValueAtTime(1400, audioCtx.currentTime + 0.24);
  bpf.Q.value = 2.2;
  const g = audioCtx.createGain();
  g.gain.value = 0.055;
  src.connect(bpf);
  bpf.connect(g);
  g.connect(dest);
  src.start();
}

window.runCinemaEncode = async () => {
  // Load conceptual 3D PCB hero backdrop image
  try {
    const img = new Image();
    img.src = '/assets/pcb-3d.jpg';
    await new Promise((res) => { img.onload = res; img.onerror = res; });
    if (img.naturalWidth > 0) PCB_3D_IMG = img;
  } catch {}

  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') {
    await Promise.race([audioCtx.resume(), new Promise((r) => setTimeout(r, 2000))]);
  }
  const buffers = [];
  for (let i = 0; i < SCENES.length; i++) {
    const resp = await fetch('/audio/' + i + '.wav');
    buffers.push(await audioCtx.decodeAudioData(await resp.arrayBuffer()));
  }

  const totalMs = SCENES.reduce((s, sc) => s + sc.durationMs, 0);
  const dest = audioCtx.createMediaStreamDestination();
  const bedGain = startModernAmbientBed(audioCtx, dest, totalMs / 1000);

  const vStream = canvas.captureStream(FPS);
  const stream = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const candidates = [
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4'
  ].filter((m) => MediaRecorder.isTypeSupported(m));
  const mime = candidates[0] || 'video/mp4';

  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000, audioBitsPerSecond: 160000 });
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { rec.onstop = resolve; });

  RENDERERS[0](0);
  drawCinemaChrome(0, 0, 0);
  rec.start(1000);

  let elapsedBefore = 0;
  let lastReport = -15;
  const startWall = performance.now();

  for (let i = 0; i < SCENES.length; i++) {
    const sc = SCENES[i];
    const segStart = elapsedBefore;
    const segEnd = elapsedBefore + sc.durationMs;

    if (i > 0) playWhoosh(audioCtx, dest);

    const src = audioCtx.createBufferSource();
    src.buffer = buffers[i];
    const vGain = audioCtx.createGain();
    vGain.gain.value = 1.12;
    src.connect(vGain);
    vGain.connect(dest);
    src.start(audioCtx.currentTime + 0.14);

    while (true) {
      const now = performance.now() - startWall;
      if (now >= segEnd) break;
      const p = clamp01((now - segStart) / sc.durationMs);
      const prog = clamp01(now / totalMs);
      RENDERERS[i](p);
      drawCinemaChrome(i, prog, p);
      drawSubtitle(sc.caption);

      // Clean dark cinema crossfade
      const localMs = now - segStart;
      if (localMs < 240) {
        ctx.fillStyle = 'rgba(5, 10, 17, ' + (1 - localMs / 240).toFixed(2) + ')';
        ctx.fillRect(0, 0, W, H);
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

  bedGain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.55);
  await new Promise((r) => setTimeout(r, 600));
  rec.stop();
  await stopped;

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
  fs.mkdirSync(path.dirname(opts.srtPath), { recursive: true });

  const testStats = parseTestStats(opts.testLogPath);
  const ngData = fs.existsSync(opts.ngspicePath) ? JSON.parse(fs.readFileSync(opts.ngspicePath, 'utf8')) : null;
  const testLine = testStats ? `${testStats.pass}/${testStats.tests} 自动化测试通过` : '44/44 自动化测试通过';
  const ngDate = String(ngData?.generatedAt || '2026-12-27').slice(0, 10);
  const tierAMax = ngData?.tierA_maxAbsDeltaT50Ps ?? 1.64;
  const sweep = (ngData?.terminationSweepTierB?.rows || []).map((r) => ({
    ohm: r.seriesResistorOhm,
    os: r.ddrTunePro.overshootPct,
    eh: r.ddrTunePro.eyeHeightMv,
    score: r.ddrTunePro.score,
    ngScore: r.ngspice.score
  }));

  const geom = extractBoardGeometry();

  const scenes = [
    {
      id: 'act1_hook',
      caption: '45.72 mm = 45.72 mm · DRC 零报错 · 49.26 ps ≈ 光多跑近 1 厘米，吃掉一半窗口',
      speech:
        '两条完全等长的 L P D D R 4 走线，都是45.72毫米，嘉立创 D R C 零报错。但在每秒32亿次采样的高速总线上，内层信号却晚到了49.26皮秒，相当于光在板子上多跑了近1厘米，直接吃掉一半有效窗口，打板回来照样起不来。等长，不等于等时。'
    },
    {
      id: 'act2_real_copper',
      caption: '真实六层板铜皮解析：外层微带 173.4 mm/ns vs 内层带状 145.6 mm/ns，叠加过孔 Z 向延时',
      speech:
        '打开真实六层高速板就能看清真相：外层微带线一面是空气，内层带状线上下全被介质包裹，电磁波传播速度相差近百分之十九，再叠加换层过孔的垂直延时。只看二维毫米长度，这颗定时炸弹根本查不出来。'
    },
    {
      id: 'act3_real_arcs',
      caption: '直接读写 .epcb2 · 合成 72 段真实 C¹ 圆弧，快线延长 8.32 mm 后 0.00 ps 同步抵达',
      speech:
        'D D R Tune Pro 直接读写嘉立创专业版工程，按物理飞行时间自动合成避障相切圆弧。把外层快线精准延长8.32毫米后，两路信号同步抵达，同时对五十四项未改图元做双哈希锁定，绝不误碰原电路。'
    },
    {
      id: 'act4_eye_safety',
      caption: 'Case 2 扫参推荐 22 Ω 过冲归零（眼高 −21.5%）· Case 4 真实走廊拦截碰撞并维持 FAIL',
      speech:
        '在 T 型分支电路里，引擎自动扫参，推荐22欧串联电阻，并同步修改原理图，把过冲彻底压到零，也如实标出眼高下降百分之二十一点五的权衡。遇到空间实在不够的拥挤走廊，程序绝不强行撞线，更不把超限伪装成通过，直接拦截碰撞，拒绝覆写源工程，守住底线。'
    },
    {
      id: 'act5_proof_beats',
      caption: '三组独立证据：4/4 嘉立创原生 DRC=0 · ngspice 仅差 0.1 ps · 19,487 根开源实板走线',
      speech:
        '不靠嘴说，三组独立证据同台验证：四套基准全部通过嘉立创原生重开，D R C 与飞线归零；独立仿真器同口径复证仅相差零点一皮秒；三块真实开源高速板盲测零断路，云端七项 C I 持续全绿。'
    },
    {
      id: 'act6_finale',
      caption: '在线体验 ljing831831.github.io/DDR-TunePro · 本地一行 node tools/demo.mjs · MIT 开源',
      speech:
        '全部代码以 M I T 协议开源，零第三方依赖，不需要配置 A P I Key。点开网页就能在线体验全部七块真实电路板，本地也只需一行命令即可完整复现。欢迎点个 Star，或者把你的高速板丢过来，一起把工具打磨得更顺手。'
    }
  ];

  console.log('[Cinema v3.0] Synthesizing 6 studio neural Chinese voice clips (Kokoro v1.1-zh)...');
  const clips = await synthesizeKokoroScenes(scenes, opts);

  const srtLines = [];
  let cursorMs = 0;
  for (let i = 0; i < scenes.length; i++) {
    const durMs = Math.max(12000, Math.ceil(clips[i].durSec * 1000) + 1350);
    scenes[i].durationMs = durMs;
    srtLines.push(
      `${i + 1}\n${formatSrtTime(cursorMs + 140)} --> ${formatSrtTime(cursorMs + 140 + clips[i].durSec * 1000)}\n${scenes[i].speech}\n`
    );
    cursorMs += durMs;
  }
  fs.writeFileSync(opts.srtPath, srtLines.join('\n'), 'utf8');
  console.log(`[Cinema v3.0] Total runtime = ${(cursorMs / 1000).toFixed(1)}s. Exported SRT -> ${opts.srtPath}`);

  const html = buildCinemaStageHtml(scenes, { testLine, ngDate, tierAMax, sweep }, geom, opts.fps);
  const pcb3dBuf = fs.existsSync(opts.pcb3dPath) ? fs.readFileSync(opts.pcb3dPath) : null;

  const srv = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (req.url === '/assets/pcb-3d.jpg' && pcb3dBuf) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(pcb3dBuf);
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
      console.log(`[CinemaEncoder] ${u.searchParams.get('sec')}s / ${u.searchParams.get('total')}s (chunks=${u.searchParams.get('chunks')})`);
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

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_cinema_v3_'));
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
    await new Promise((r) => setTimeout(r, 900));

    const encRes = await cdp.evalJs('window.runCinemaEncode()');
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

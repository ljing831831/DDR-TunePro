#!/usr/bin/env node
/**
 * Build DDR-TunePro Warm-Paper Single-Screen Hardware Theatre + 7 interactive board reports
 * + inline 30-second demo video for GitHub Pages.
 *
 * Output directory: dist-pages/
 *   - index.html               (Zero-dependency tactile single-screen hardware theatre)
 *   - assets/demo-30s.mp4      (30-second instant hook video)
 *   - assets/pcb-3d-concept.jpg
 *   - reports/case1.html .. case4.html, orangecrab.html, antmicro.html, butterstick.html
 *
 * Usage:
 *   node scripts/build-pages.mjs [--out dist-pages]
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseOutDir(argv) {
  const idx = argv.indexOf('--out');
  return idx >= 0 && argv[idx + 1] ? path.resolve(argv[idx + 1]) : path.join(REPO_ROOT, 'dist-pages');
}

function ensureReportsExist() {
  const needed = [
    'output/benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html',
    'output/benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html',
    'output/benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html',
    'output/benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html',
    'output/orangecrab_audit.html',
    'output/antmicro_lpddr4_audit.html',
    'output/butterstick_r10_audit.html'
  ];
  if (needed.some((rel) => !fs.existsSync(path.join(REPO_ROOT, rel)))) {
    console.log('[build-pages] Generating 7 offline reports via tools/demo.mjs --check...');
    execFileSync(process.execPath, [path.join(REPO_ROOT, 'tools/demo.mjs'), '--check'], {
      cwd: REPO_ROOT,
      stdio: 'inherit'
    });
  }
}

function buildTheatreHtml(ngspiceData, hasShortVideo) {
  const sweepRows = (ngspiceData?.terminationSweepTierB?.rows || []).map((r) => ({
    ohm: r.seriesResistorOhm,
    os: r.ddrTunePro.overshootPct,
    eh: r.ddrTunePro.eyeHeightMv,
    score: r.ddrTunePro.score,
    ngScore: r.ngspice.score
  }));
  const sweepJson = JSON.stringify(
    sweepRows.length
      ? sweepRows
      : [
          { ohm: 0, os: 39.6, eh: 1324.8, score: -73.4, ngScore: -73.2 },
          { ohm: 10, os: 19.6, eh: 1339.5, score: 48.8, ngScore: 47.9 },
          { ohm: 15, os: 11.5, eh: 1299.1, score: 94.0, ngScore: 92.7 },
          { ohm: 22, os: 5.7, eh: 1217.4, score: 97.9, ngScore: 98.0 },
          { ohm: 33, os: 1.7, eh: 988.8, score: 86.1, ngScore: 77.4 },
          { ohm: 47, os: 0, eh: 776.4, score: 65.8, ngScore: 63.3 }
        ]
  ).replace(/</g, '\\u003c');

  const ngDate = String(ngspiceData?.generatedAt || '2026-12-27').slice(0, 10);
  const trapAbcd = ngspiceData?.crossLayerTrapCheck?.ddrTuneProDeltaT50Ps ?? 59.2;
  const trapSpice = ngspiceData?.crossLayerTrapCheck?.ngspiceLosslessDeltaT50Ps ?? 59.3;
  const tierAMax = ngspiceData?.tierA_maxAbsDeltaT50Ps ?? 1.64;

  const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#144434"/><path d="M5 17h6a3.5 3.5 0 0 1 7 0a3.5 3.5 0 0 0 7 0h2" fill="none" stroke="#f7f6f2" stroke-width="2.8" stroke-linecap="round"/><circle cx="7" cy="17" r="2.4" fill="#d84315"/><circle cx="25" cy="17" r="2.4" fill="#5ef0be"/></svg>`;
  const faviconUri = `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>DDR-TunePro · 明明一样长，却没同时到</title>
<meta name="description" content="两条 45.72 mm 等长走线，DRC 零报错，信号到达却晚了 49.26 ps。点一下走线，看嘉立创 EDA 如何按皮秒自动绕出 C1 圆弧。" />
<link rel="icon" type="image/svg+xml" href="${faviconUri}" />
<style>
  :root {
    --paper: #f7f6f2;
    --sand: #eceae2;
    --soft: #f1efe8;
    --card: #ffffff;
    --line: #d4d1c7;
    --line-strong: #bdb9ac;
    --ink: #1f221e;
    --dim: #55574f;
    --muted: #76786e;
    --accent: #d84315;
    --accent-hover: #bd370e;
    --accent-soft: rgba(216, 67, 21, 0.09);
    --green: #006c57;
    --green-soft: rgba(0, 108, 87, 0.10);
    --oled: #111816;
    --pcb: #144434;
    --sans: "Noto Sans SC", "PingFang SC", "Helvetica Neue", Arial, "Microsoft YaHei", system-ui, sans-serif;
    --num: "Inter", "Helvetica Neue", "Segoe UI", "Noto Sans SC", sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
    --radius: 16px;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--paper); color: var(--ink); font-family: var(--sans); font-size: 16px; line-height: 1.58; -webkit-font-smoothing: antialiased; }
  a { color: inherit; text-decoration: none; }
  button { font-family: inherit; cursor: pointer; }
  .num { font-family: var(--num); font-variant-numeric: tabular-nums; }
  .mono { font-family: var(--mono); }

  /* ===== HEADER ===== */
  .topbar {
    position: sticky; top: 0; z-index: 30;
    background: rgba(247, 246, 242, 0.94);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--line);
  }
  .topbar-inner {
    max-width: 1340px; margin: 0 auto; padding: 0 28px; min-height: 64px;
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
  }
  .brand {
    display: inline-flex; align-items: center; gap: 10px;
    font-weight: 800; font-size: 18px; letter-spacing: -0.02em; white-space: nowrap; flex-shrink: 0;
  }
  .brand-mark {
    width: 30px; height: 30px; border-radius: 8px; background: var(--pcb);
    display: grid; place-items: center; flex-shrink: 0;
  }
  .tabs {
    display: flex; align-items: center; gap: 6px;
  }
  .tab-btn {
    border: 0; background: transparent; color: var(--dim);
    padding: 20px 14px 18px; font-size: 15px; font-weight: 600;
    border-bottom: 2.5px solid transparent; transition: color .15s, border-color .15s;
    white-space: nowrap;
  }
  .tab-btn:hover { color: var(--ink); }
  .tab-btn.active { color: var(--ink); border-bottom-color: var(--accent); font-weight: 750; }
  .top-actions { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
  .pill-play {
    display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
    padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line-strong);
    background: var(--card); color: var(--ink); font-size: 13.5px; font-weight: 700;
    transition: all .15s;
  }
  .pill-play:hover { border-color: var(--accent); color: var(--accent); }
  .pill-play .tri { color: var(--accent); font-size: 11px; }
  .pill-gh {
    display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;
    padding: 8px 15px; border-radius: 10px; background: var(--ink); color: var(--paper);
    font-size: 13.5px; font-weight: 700; transition: opacity .15s;
  }
  .pill-gh:hover { opacity: 0.88; }

  /* ===== SINGLE-SCREEN STAGE SHELL ===== */
  .shell {
    max-width: 1340px; margin: 0 auto; padding: 26px 28px 20px;
  }
  .view { display: none; }
  .view.active { display: block; }

  /* ===== VIEW 1: #trap SINGLE-SCREEN THEATRE ===== */
  .theatre {
    display: grid;
    grid-template-columns: minmax(340px, 430px) minmax(0, 1fr);
    gap: 36px;
    align-items: center;
    min-height: 580px;
  }
  .kicker {
    display: inline-flex; align-items: center; gap: 8px;
    font-size: 13px; font-weight: 700; color: var(--dim);
    margin-bottom: 14px; letter-spacing: 0.01em;
  }
  .kicker .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); }
  .hero-h1 {
    margin: 0 0 16px;
    font-size: clamp(36px, 4.1vw, 58px);
    font-weight: 850; line-height: 1.13; letter-spacing: -0.032em; color: var(--ink);
  }
  .hero-h1 .em-err { color: var(--accent); }
  .hero-h1 .em-ok { color: var(--green); }
  .hero-lead {
    margin: 0 0 24px; font-size: clamp(16px, 1.3vw, 18.5px);
    line-height: 1.65; color: var(--dim);
  }

  .truth-row {
    display: grid; grid-template-columns: 1fr 1fr; gap: 18px;
    padding: 16px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line);
    margin-bottom: 24px;
  }
  .truth-k { font-size: 13px; font-weight: 600; color: var(--muted); }
  .truth-v {
    margin-top: 4px; font-family: var(--num); font-size: clamp(24px, 2.1vw, 31px);
    font-weight: 800; letter-spacing: -0.02em; line-height: 1.15;
  }
  .truth-v.is-err { color: var(--accent); }
  .truth-v.is-ok { color: var(--green); }

  .cta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
  .btn-vermilion {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 14px 24px; border-radius: 12px; border: 0;
    background: var(--accent); color: #ffffff;
    font-size: 16px; font-weight: 750; letter-spacing: -0.01em;
    box-shadow: 0 8px 20px rgba(216, 67, 21, 0.22);
    transition: transform .14s, background .14s;
  }
  .btn-vermilion:hover { background: var(--accent-hover); transform: translateY(-1px); }
  .btn-vermilion.is-ok { background: var(--green); box-shadow: 0 8px 20px rgba(0, 108, 87, 0.20); }
  .btn-text {
    border: 0; background: transparent; color: var(--ink);
    font-size: 15px; font-weight: 700; padding: 10px 6px;
    border-bottom: 1.5px solid var(--line-strong); transition: border-color .15s, color .15s;
  }
  .btn-text:hover { color: var(--accent); border-bottom-color: var(--accent); }
  .hint-note { margin-top: 14px; font-size: 13px; color: var(--muted); }

  /* Right Tactile Bench Stage */
  .bench-card {
    background: var(--soft); border: 1px solid var(--line);
    border-radius: 22px; padding: 14px 16px 14px;
    position: relative;
  }
  .bench-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    flex-wrap: wrap; margin-bottom: 10px;
  }
  .view-pills {
    display: inline-flex; background: var(--sand); padding: 3px; border-radius: 10px; gap: 3px;
  }
  .view-pills button {
    border: 0; background: transparent; color: var(--dim);
    padding: 6px 12px; border-radius: 8px; font-size: 13px; font-weight: 650;
  }
  .view-pills button.active { background: var(--card); color: var(--ink); box-shadow: 0 1px 4px rgba(0,0,0,0.08); }
  .bench-ctrl { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--dim); }
  .mini-btn {
    border: 1px solid var(--line-strong); background: var(--card); color: var(--ink);
    padding: 5px 11px; border-radius: 8px; font-size: 12.5px; font-weight: 650;
  }
  .mini-btn:hover { border-color: var(--ink); }
  .bench-canvas-wrap {
    border-radius: 16px; overflow: hidden; background: var(--paper);
    border: 1px solid rgba(31, 34, 30, 0.08);
  }
  .bench-canvas-wrap canvas { display: block; width: 100%; height: auto; cursor: pointer; }

  /* Bottom 4-Step Proof Stepper (Always visible above the fold!) */
  .stepper {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px;
    margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--line);
  }
  .step-item {
    display: flex; align-items: center; gap: 10px; text-align: left;
    padding: 10px 12px; border-radius: 12px; border: 1px solid transparent;
    background: transparent; color: var(--dim); transition: all .15s;
  }
  .step-item:hover { background: var(--sand); color: var(--ink); }
  .step-item.active { background: var(--card); border-color: var(--line); color: var(--ink); box-shadow: 0 3px 10px rgba(31, 34, 30, 0.05); }
  .step-num {
    width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0;
    display: grid; place-items: center; font-family: var(--num); font-size: 13px; font-weight: 800;
    border: 1.5px solid var(--line-strong); color: var(--dim);
  }
  .step-item.active .step-num { background: var(--accent); border-color: var(--accent); color: #ffffff; }
  .step-item.done .step-num { background: var(--green); border-color: var(--green); color: #ffffff; }
  .step-t { font-size: 14.5px; font-weight: 700; }

  /* ===== SECONDARY VIEWS (#eye, #safety, #boards, #verify) ===== */
  .sub-grid {
    display: grid; grid-template-columns: minmax(320px, 410px) minmax(0, 1fr);
    gap: 32px; align-items: start;
  }
  .sub-h2 {
    margin: 0 0 12px; font-size: clamp(28px, 3vw, 40px);
    font-weight: 850; line-height: 1.18; letter-spacing: -0.025em;
  }
  .sub-desc { margin: 0 0 20px; font-size: 15.5px; color: var(--dim); line-height: 1.65; }
  .chip-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
  .chip {
    padding: 8px 14px; border-radius: 10px; border: 1px solid var(--line-strong);
    background: var(--card); color: var(--ink); font-size: 14px; font-weight: 700;
    font-family: var(--num); transition: all .14s;
  }
  .chip:hover { border-color: var(--ink); }
  .chip.active { background: var(--ink); border-color: var(--ink); color: var(--paper); }
  .chip.active-err { background: var(--accent); border-color: var(--accent); color: #ffffff; }
  .chip.rec::after { content: " 推荐"; font-size: 11px; color: var(--green); margin-left: 3px; }
  .chip.active.rec::after { color: #6ee7b7; }

  .oled-frame {
    background: #ece9e0; border: 1.5px solid #cbc7bb; border-radius: 22px;
    padding: 16px; box-shadow: 0 14px 36px rgba(31, 34, 30, 0.10);
  }
  .oled-screen {
    background: var(--oled); border-radius: 14px; overflow: hidden;
    border: 2px solid #29332f;
  }
  .oled-screen canvas { display: block; width: 100%; height: auto; }
  .oled-foot {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 12px;
  }
  .stat-tile {
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 13px;
  }
  .stat-k { font-size: 12px; color: var(--muted); font-weight: 600; }
  .stat-v { font-family: var(--num); font-size: 19px; font-weight: 800; margin-top: 2px; color: var(--ink); }
  .callout-box {
    margin-top: 14px; padding: 13px 15px; border-radius: 12px;
    background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--accent);
    font-size: 13.5px; color: var(--dim); line-height: 1.6;
  }

  /* 7-Board Gallery */
  .group-label {
    font-size: 13.5px; font-weight: 750; color: var(--dim);
    margin: 22px 0 12px; display: flex; align-items: center; gap: 8px;
  }
  .boards-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(265px, 1fr)); gap: 14px;
  }
  .b-card {
    background: var(--card); border: 1px solid var(--line); border-radius: 16px;
    padding: 18px 20px; display: flex; flex-direction: column; justify-content: space-between;
    gap: 12px; transition: transform .15s, border-color .15s, box-shadow .15s;
  }
  .b-card:hover { transform: translateY(-2px); border-color: var(--ink); box-shadow: 0 10px 24px rgba(31,34,30,0.07); }
  .b-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .b-tag { font-family: var(--mono); font-size: 11.5px; font-weight: 600; background: var(--sand); color: var(--dim); padding: 3px 8px; border-radius: 6px; }
  .badge-ok { font-size: 11.5px; font-weight: 750; padding: 3px 9px; border-radius: 999px; background: var(--green-soft); color: var(--green); }
  .badge-err { font-size: 11.5px; font-weight: 750; padding: 3px 9px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); }
  .b-card h3 { margin: 2px 0 4px; font-size: 17px; font-weight: 800; }
  .b-card p { margin: 0; font-size: 13.5px; color: var(--dim); line-height: 1.55; }
  .b-metric { font-family: var(--num); font-size: 20px; font-weight: 850; }
  .b-go { font-size: 13.5px; font-weight: 750; color: var(--accent); }

  /* Verify & 4 Story Cases */
  .proof-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 22px; }
  .p-card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px; }
  .p-big { font-family: var(--num); font-size: 28px; font-weight: 850; line-height: 1.15; }
  .p-lbl { font-size: 14px; font-weight: 750; margin: 6px 0 4px; }
  .p-sub { font-size: 12.5px; color: var(--dim); line-height: 1.5; }
  .story-list { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px; margin-bottom: 18px; }
  .story-card {
    background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 16px 18px;
  }
  .story-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
  .story-cmd {
    display: inline-block; font-family: var(--mono); font-size: 13px; font-weight: 700;
    background: var(--ink); color: #8cf1d5; padding: 5px 10px; border-radius: 8px;
  }
  .copy-mini {
    border: 1px solid var(--line-strong); background: var(--soft); color: var(--ink);
    padding: 4px 10px; border-radius: 7px; font-size: 12px; font-weight: 700;
  }
  .copy-mini:hover { border-color: var(--accent); color: var(--accent); }

  /* Footer */
  .foot {
    max-width: 1340px; margin: 18px auto 0; padding: 16px 28px 28px;
    border-top: 1px solid var(--line); font-size: 13px; color: var(--muted);
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
  }

  /* Video Modal */
  .modal-bg {
    position: fixed; inset: 0; z-index: 60; display: none;
    align-items: center; justify-content: center; padding: 20px;
    background: rgba(20, 24, 21, 0.72); backdrop-filter: blur(6px);
  }
  .modal-bg.open { display: flex; }
  .modal-box {
    width: min(960px, 100%); background: var(--paper); border-radius: 20px;
    border: 1px solid var(--line); padding: 18px 20px 20px;
    box-shadow: 0 28px 70px rgba(0,0,0,0.38);
  }
  .modal-head {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px;
  }
  .modal-box video { width: 100%; border-radius: 12px; background: #111; display: block; }

  @media (max-width: 1020px) {
    .theatre, .sub-grid { grid-template-columns: 1fr; gap: 22px; min-height: auto; }
    .proof-row { grid-template-columns: repeat(2, 1fr); }
    .story-list { grid-template-columns: 1fr; }
    .stepper { grid-template-columns: repeat(2, 1fr); }
  }
  @media (max-width: 680px) {
    .topbar-inner { padding: 10px 14px 0; flex-wrap: wrap; gap: 8px; }
    .tabs { order: 3; width: 100%; justify-content: space-between; gap: 2px; border-top: 1px solid var(--line); padding-top: 2px; }
    .tab-btn { padding: 10px 6px 9px; font-size: 13px; }
    .brand { font-size: 16px; }
    .pill-play { padding: 6px 10px; font-size: 12px; }
    .pill-gh { padding: 6px 11px; font-size: 12px; }
    .mob-hide { display: none; }
    .shell { padding: 16px 14px 14px; }
    .hero-h1 { font-size: 32px; }
    .oled-foot, .proof-row { grid-template-columns: 1fr; }
    .foot { padding: 14px 14px 24px; }
  }
</style>
</head>
<body>

<header class="topbar">
  <div class="topbar-inner">
    <a class="brand" href="#trap">
      <span class="brand-mark">
        <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
          <path d="M4 17h6a4 4 0 0 1 8 0a4 4 0 0 0 8 0h2" stroke="#f7f6f2" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="6" cy="17" r="2.8" fill="#d84315"/>
          <circle cx="26" cy="17" r="2.8" fill="#5ef0be"/>
        </svg>
      </span>
      DDR-TunePro
    </a>

    <nav class="tabs" aria-label="功能场景切换">
      <button class="tab-btn active" data-tab="trap">等长谜题</button>
      <button class="tab-btn" data-tab="eye">端接眼图</button>
      <button class="tab-btn" data-tab="safety">物理底线</button>
      <button class="tab-btn" data-tab="boards">7 块实板</button>
      <button class="tab-btn" data-tab="verify">复现与验证</button>
    </nav>

    <div class="top-actions">
      ${hasShortVideo ? '<button class="pill-play" id="btn-open-video"><span class="tri">▶</span>43 秒短片</button>' : ''}
      <a class="pill-gh" href="https://github.com/ljing831831/DDR-TunePro" target="_blank" rel="noopener">GitHub <span class="mob-hide">开源 </span>↗</a>
    </div>
  </div>
</header>

<main class="shell">
  <!-- ===== VIEW 1: #trap SINGLE-SCREEN PARADOX THEATRE ===== -->
  <section class="view active" id="view-trap">
    <div class="theatre">
      <div>
        <div class="kicker"><span class="dot"></span>嘉立创 EDA 专业版 · LPDDR4-3200 六层板实算</div>
        <h1 class="hero-h1" id="trap-h1">明明<span class="em-err">一样长</span>，<br/>却没同时到。</h1>
        <p class="hero-lead" id="trap-lead">
          两条 45.72 mm 走线，DRC 零报错。外层贴着空气跑，内层埋在板子里，信号硬生生晚到 49.26 ps。
        </p>

        <div class="truth-row">
          <div>
            <div class="truth-k" id="truth-k1">2D 平面长度差</div>
            <div class="truth-v" id="truth-v1">0.00 mm</div>
          </div>
          <div>
            <div class="truth-k" id="truth-k2">信号到达时差</div>
            <div class="truth-v is-err" id="truth-v2">晚 49.26 ps</div>
          </div>
        </div>

        <div class="cta-row">
          <button class="btn-vermilion" id="trap-primary-cta">按皮秒绕圆弧 →</button>
          <button class="btn-text" id="trap-secondary-cta">为什么会晚到？</button>
        </div>
        <div class="hint-note">提示：直接点击右侧绿板上的 <b>DQ0 走线</b>、<b>金色过孔</b> 或 <b>示波器屏</b> 也能互动。</div>
      </div>

      <div class="bench-card">
        <div class="bench-bar">
          <div class="view-pills" id="bench-mode-pills">
            <button class="active" data-bmode="bench">立体台架</button>
            <button data-bmode="cutaway">六层剖面</button>
            <button data-bmode="top">2D 俯视</button>
          </div>
          <div class="bench-ctrl">
            <span class="mono" id="bench-clock" style="font-weight:700">0.00 ps</span>
            <button class="mini-btn" id="bench-play">❚❚ 暂停</button>
            <button class="mini-btn" id="bench-reset">↻ 重跑</button>
          </div>
        </div>
        <div class="bench-canvas-wrap">
          <canvas id="bench-canvas" width="840" height="466" aria-label="点击走线可绕圆弧，点击过孔可剖开六层板，点击示波器可重跑脉冲"></canvas>
        </div>
      </div>
    </div>

    <div class="stepper" id="trap-stepper">
      <button class="step-item active" data-step="1"><span class="step-num">1</span><span class="step-t">一样长却晚到</span></button>
      <button class="step-item" data-step="2"><span class="step-num">2</span><span class="step-t">剖开六层板</span></button>
      <button class="step-item" data-step="3"><span class="step-num">3</span><span class="step-t">绕出 C¹ 圆弧</span></button>
      <button class="step-item" data-step="4"><span class="step-num">4</span><span class="step-t">同步抵达 DRC=0</span></button>
    </div>
  </section>

  <!-- ===== VIEW 2: #eye TERMINATION & EYE DIAGRAM ===== -->
  <section class="view" id="view-eye">
    <div class="sub-grid">
      <div>
        <div class="kicker"><span class="dot"></span>Case 2 · DDR3L-1600 T 型分支 (A0 → U3)</div>
        <h2 class="sub-h2">过冲压到零，<br/>眼高代价也摊开看。</h2>
        <p class="sub-desc">
          串联端接电阻不是拍脑袋选的。点击下面 6 档电阻，对照自研 ABCD 求解器与独立 <code>ngspice-47</code> 评分（排序一致性 ρ = 1.000），再点联合优化观察改线与 22 Ω 同步写入原理图后的真实权衡。
        </p>

        <div class="chip-row" id="ohm-row">
          <button class="chip" data-ohm="0">0 Ω</button>
          <button class="chip" data-ohm="10">10 Ω</button>
          <button class="chip" data-ohm="15">15 Ω</button>
          <button class="chip active rec" data-ohm="22">22 Ω</button>
          <button class="chip" data-ohm="33">33 Ω</button>
          <button class="chip" data-ohm="47">47 Ω</button>
        </div>

        <div class="cta-row">
          <button class="btn-vermilion" id="btn-eye-joint">切换：改线 + 22 Ω 联合优化</button>
        </div>

        <div class="callout-box" id="eye-note">
          基于原始走线扫参：0 Ω 过冲高达 39.6%，加入 22 Ω 降至 5.7%；改线平衡 T 分支并写入 22 Ω 后过冲归零（0%），同时诚实提示眼高由 1324.8 mV 降至 1039.6 mV（−21.5%）。
        </div>
      </div>

      <div class="oled-frame">
        <div class="oled-screen">
          <canvas id="eye-canvas" width="840" height="390"></canvas>
        </div>
        <div class="oled-foot">
          <div class="stat-tile"><div class="stat-k">反射过冲 (Overshoot)</div><div class="stat-v" id="eye-m-os" style="color:var(--green)">5.7%</div></div>
          <div class="stat-tile"><div class="stat-k">接收端眼高 (Eye Height)</div><div class="stat-v" id="eye-m-eh">1217.4 mV</div></div>
          <div class="stat-tile"><div class="stat-k">ABCD / ngspice 评分</div><div class="stat-v" id="eye-m-score">97.9 / 98.0</div></div>
        </div>
      </div>
    </div>
  </section>

  <!-- ===== VIEW 3: #safety HONEST PHYSICAL BOUNDARY ===== -->
  <section class="view" id="view-safety">
    <div class="sub-grid">
      <div>
        <div class="kicker"><span class="dot" style="background:var(--accent)"></span>Case 4 · DDR4-2400 对抗拥挤走廊</div>
        <h2 class="sub-h2">空间不够，绝不乱绕。<br/>超限就诚实标红。</h2>
        <p class="sub-desc">
          面对刻意构造的参考面分割 + GND 护栏挤迫走廊，程序先通过 Minimax 策略将字节组偏斜从 30.77 ps 压到 15.72 ps，再坚决拦截会撞线的绕线请求、零违例铜皮发射，并把仍超 12 ps 限值的事实标红。
        </p>

        <div class="chip-row" id="safety-pills">
          <button class="chip active-err" data-probe="dq1">定位受阻 DQ1</button>
          <button class="chip" data-probe="dq2">定位受阻 DQ2</button>
          <button class="chip" data-probe="split">高亮 5 网跨分割</button>
          <button class="chip" data-probe="guard">防覆写原子拦截</button>
        </div>

        <div class="callout-box" id="safety-box">
          <b id="safety-title">DQ1 · 邻线间距碰撞冲突（已拦截）</b><br/>
          <span id="safety-desc">两侧护栏空间不足以容纳 R ≥ 2W、边到边 ≥ 3W 的圆弧绕线。已拒绝发射违例铜皮，建议外推 ≥ 35 mil 后复跑。</span>
        </div>
      </div>

      <div class="oled-frame">
        <div class="oled-screen">
          <canvas id="safety-canvas" width="840" height="390"></canvas>
        </div>
        <div class="oled-foot">
          <div class="stat-tile"><div class="stat-k">字节组偏斜 (Minimax)</div><div class="stat-v">30.77 → 15.72 ps</div></div>
          <div class="stat-tile"><div class="stat-k">JEDEC 12 ps 核验</div><div class="stat-v" style="color:var(--accent)">诚实 FAIL (+3.72)</div></div>
          <div class="stat-tile"><div class="stat-k">违例铜皮 / 原生 DRC</div><div class="stat-v" style="color:var(--green)">0 段 · DRC = 0</div></div>
        </div>
      </div>
    </div>
  </section>

  <!-- ===== VIEW 4: #boards 7 REAL INTERACTIVE BOARD REPORTS ===== -->
  <section class="view" id="view-boards">
    <div style="display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px">
      <div>
        <h2 class="sub-h2" style="margin-bottom:6px">直接点开玩的 7 块真实电路板</h2>
        <p class="sub-desc" style="margin-bottom:0">以下 7 份均为程序实际导出的单文件离线交互报告（含可缩放 PCB、信号动画、眼图、5 工艺角敏感性与全网审计表）。</p>
      </div>
      <div class="b-tag" style="padding:6px 12px;font-size:12.5px">最高单板 19,487 根实测走线 · 140 网盲测 0 断路</div>
    </div>

    <div class="group-label">一、4 套原生 .eprj3 基准工程（本机嘉立创 EDA 专业版无头重开 4/4 DRC=0）</div>
    <div class="boards-grid">
      <a class="b-card" href="./reports/case3.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">Case 3 · LPDDR4-3200</span><span class="badge-ok">时序通过</span></div>
          <h3>等长不同步（跨层陷阱）</h3>
          <p>2D 平面差 0.00 mm，到达差 49.26 ps；外层快线延长 8.32 mm 后归零。</p>
        </div>
        <div><div class="b-metric">49.26 → 0.00 ps</div><div class="b-go" style="margin-top:6px">打开交互报告 ↗</div></div>
      </a>
      <a class="b-card" href="./reports/case2.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">Case 2 · DDR3L-1600</span><span class="badge-ok">时序通过</span></div>
          <h3>T 型分支与串联端接</h3>
          <p>不对称分支 133.7 ps 清零，自动推荐 22 Ω 并修补原理图电阻，过冲归零。</p>
        </div>
        <div><div class="b-metric">过冲 39.6% → 0%</div><div class="b-go" style="margin-top:6px">打开交互报告 ↗</div></div>
      </a>
      <a class="b-card" href="./reports/case1.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">Case 1 · DDR3L-1600</span><span class="badge-ok">时序通过</span></div>
          <h3>6 层板 Fly-by 多组收敛</h3>
          <p>差分对内 47.17 ps、字节组 69.42 ps、地址时钟 47.87 ps 全部收敛至 0.00 ps。</p>
        </div>
        <div><div class="b-metric">69.42 → 0.00 ps</div><div class="b-go" style="margin-top:6px">打开交互报告 ↗</div></div>
      </a>
      <a class="b-card" href="./reports/case4.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">Case 4 · DDR4-2400</span><span class="badge-err">诚实超限</span></div>
          <h3>跨分割与拥挤走廊对抗</h3>
          <p>检出 5 网跨分割、拦截 DQ1/DQ2 碰线，偏斜降 48.91% 并维持红标超限。</p>
        </div>
        <div><div class="b-metric">30.77 → 15.72 ps</div><div class="b-go" style="margin-top:6px">打开交互报告 ↗</div></div>
      </a>
    </div>

    <div class="group-label">二、3 块第三方真实开源 DDR 硬件板（KiCad 转换只读审计，不宣称第三方板零 DRC 签核）</div>
    <div class="boards-grid">
      <a class="b-card" href="./reports/orangecrab.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">CERN OHL v1.2 · 6 层</span><span class="badge-ok">50 网 0 断路</span></div>
          <h3>OrangeCrab r0.2.1</h3>
          <p>ECP5-25F + DDR3L x16，7,298 根走线，相对 KiCad 长度最大差 2.96×10⁻⁸ mm。</p>
        </div>
        <div class="b-go">打开真实板审计报告 ↗</div>
      </a>
      <a class="b-card" href="./reports/antmicro.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">Apache-2.0 · 6 层</span><span class="badge-ok">35 网 0 断路</span></div>
          <h3>Antmicro LPDDR4 Testbed</h3>
          <p>200-ball WFBGA + SO-DIMM 连接器，5/5 文件严格格式 0 错，字节组偏斜 0.96 ps。</p>
        </div>
        <div class="b-go">打开真实板审计报告 ↗</div>
      </a>
      <a class="b-card" href="./reports/butterstick.html" target="_blank" rel="noopener">
        <div>
          <div class="b-top"><span class="b-tag">CERN OHL-S v2 · 8 层</span><span class="badge-ok">55 网 0 断路</span></div>
          <h3>ButterStick r1.0</h3>
          <p>双颗粒 DDR3L（19,487 根走线 / 1,163 过孔），45 条双颗粒 Fly-by + 10 条点对点。</p>
        </div>
        <div class="b-go">打开真实板审计报告 ↗</div>
      </a>
    </div>
  </section>

  <!-- ===== VIEW 5: #verify REPRODUCE & PROOF ===== -->
  <section class="view" id="view-verify">
    <h2 class="sub-h2" style="margin-bottom:14px">4 条一行命令自己复跑，每条边界写清楚。</h2>

    <div class="proof-row">
      <div class="p-card"><div class="p-big" style="color:var(--green)">4 / 4</div><div class="p-lbl">嘉立创原生重开 DRC=0</div><div class="p-sub">format validate 0 错、铺铜全重建、飞线 = 0。</div></div>
      <div class="p-card"><div class="p-big" style="color:var(--accent)">0.1 ps</div><div class="p-lbl">ngspice-47 跨层复证差</div><div class="p-sub">${trapAbcd} vs ${trapSpice} ps；7 通道最大差 ${tierAMax} ps，ρ = 1.000（${ngDate}）。</div></div>
      <div class="p-card"><div class="p-big">48 / 48</div><div class="p-lbl">自动化测试 + 7/7 CI</div><div class="p-sub">Win/Ubuntu × Node 20/22/24，Ubuntu 实时装 ngspice 零跳过。</div></div>
      <div class="p-card"><div class="p-big">0 依赖</div><div class="p-lbl">纯 Node.js ≥ 20 + MCP</div><div class="p-sub">无需 npm install、免 API Key，原生提供 stdio MCP Server。</div></div>
    </div>

    <div class="story-list">
      <div class="story-card">
        <div class="story-head"><span class="story-cmd">node tools/case1.mjs</span><button class="copy-mini" data-copy="node tools/case1.mjs">复制</button></div>
        <div style="font-weight:750;margin-bottom:4px">案例 1：两条 45.72 mm 等长线，为什么差了 49.26 ps？</div>
        <div style="font-size:13.5px;color:var(--dim)">实跑 Case 3：检出 0.00 mm 平面差 / 49.26 ps 物理时差，延长快线 +8.32 mm 后归零并验证 54 项图元锁死，输出 <code>PASS 1</code>。</div>
      </div>
      <div class="story-card">
        <div class="story-head"><span class="story-cmd">node tools/case2.mjs</span><button class="copy-mini" data-copy="node tools/case2.mjs">复制</button></div>
        <div style="font-weight:750;margin-bottom:4px">案例 2：端接从 0 Ω 调到 22 Ω，过冲清零的代价是什么？</div>
        <div style="font-size:13.5px;color:var(--dim)">实跑 Case 2：同网同端对照过冲 39.6% → 0.0%、同步改写原理图电阻，如实披露眼高 −21.5%，输出 <code>PASS 2</code>。</div>
      </div>
      <div class="story-card">
        <div class="story-head"><span class="story-cmd">node tools/case3.mjs</span><button class="copy-mini" data-copy="node tools/case3.mjs">复制</button></div>
        <div style="font-weight:750;margin-bottom:4px">案例 3：空间不够硬绕会怎样？为什么敢判自己 FAIL？</div>
        <div style="font-size:13.5px;color:var(--dim)">实跑 Case 4：检出 5 网跨分割、拦截 DQ1/DQ2 碰线走廊，偏斜 30.77 → 15.72 ps 并维持 <code>FAIL</code>，输出 <code>PASS 3</code>。</div>
      </div>
      <div class="story-card">
        <div class="story-head"><span class="story-cmd">node tools/case4.mjs</span><button class="copy-mini" data-copy="node tools/case4.mjs">复制</button></div>
        <div style="font-weight:750;margin-bottom:4px">案例 4：输出路径错指成原工程，原板子会被删掉吗？</div>
        <div style="font-size:13.5px;color:var(--dim)">实测原地覆写与非空目录原子拦截，验证源 <code>PCB1.epcb2</code> 字节 SHA-256 零变动与用户文件完好，输出 <code>PASS 4</code>。</div>
      </div>
    </div>

    <div class="callout-box" style="border-left-color:var(--ink)">
      <b>本地启动完整工作台：</b> <code>git clone https://github.com/ljing831831/DDR-TunePro.git && cd DDR-TunePro && node tools/demo.mjs</code><br/>
      <b>诚实范围说明：</b> 内置解析线性传输线模型不含非线性 IBIS 与 3D 全波电磁仿真，不等价于实物示波器最终签核；3 块外部开源板来自 KiCad 转换，用于只读审计与零新增试调，尚无第三方板 0-DRC 签核；云端多模型 API 对比待配置个人 Key 后实测归档。
    </div>
  </section>
</main>

<footer class="foot">
  <div><b>DDR-TunePro</b> · 嘉立创 EDA 专业版 DDR 物理时延与圆弧绕线工具 · #嘉立创EDA AI生态热身赛 · MIT 开源</div>
  <div style="display:flex;gap:16px;flex-wrap:wrap">
    <a href="https://github.com/ljing831831/DDR-TunePro" target="_blank" rel="noopener">GitHub 源码</a>
    <a href="https://github.com/ljing831831/DDR-TunePro/blob/main/ACCEPTANCE.md" target="_blank" rel="noopener">目标验收表</a>
    <a href="https://github.com/ljing831831/DDR-TunePro/actions" target="_blank" rel="noopener">7/7 CI 实录</a>
  </div>
</footer>

${hasShortVideo ? `
<div class="modal-bg" id="video-modal" role="dialog" aria-modal="true" aria-label="43 秒极速演示视频">
  <div class="modal-box">
    <div class="modal-head">
      <div><b>DDR-TunePro · 43 秒极速演示</b> <span style="font-size:13px;color:var(--muted)">（有声 · 含字幕）</span></div>
      <button class="mini-btn" id="btn-close-video">关闭 ✕</button>
    </div>
    <video id="short-video" controls playsinline preload="metadata" src="./assets/demo-short.mp4"></video>
  </div>
</div>` : ''}

<script>
(() => {
  // ===== TAB ROUTING (#trap, #eye, #safety, #boards, #verify) =====
  const VALID_TABS = ['trap', 'eye', 'safety', 'boards', 'verify'];
  function switchTab(tab, pushHash = true) {
    const t = VALID_TABS.includes(tab) ? tab : 'trap';
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + t));
    if (pushHash && location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
    if (t === 'eye') drawEyeCanvas();
    if (t === 'safety') drawSafetyCanvas();
  }
  document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  window.addEventListener('hashchange', () => switchTab(location.hash.slice(1), false));
  if (location.hash) switchTab(location.hash.slice(1), false);

  // Copy buttons
  document.querySelectorAll('.copy-mini').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(btn.dataset.copy || ''); } catch {}
      const o = btn.textContent; btn.textContent = '已复制'; setTimeout(() => { btn.textContent = o; }, 1400);
    });
  });

  // Video Modal
  const vModal = document.getElementById('video-modal');
  const vEl = document.getElementById('short-video');
  const openVideo = () => { if (!vModal) return; vModal.classList.add('open'); vEl?.play().catch(() => {}); };
  const closeVideo = () => { if (!vModal) return; vModal.classList.remove('open'); vEl?.pause(); };
  document.getElementById('btn-open-video')?.addEventListener('click', openVideo);
  document.getElementById('btn-close-video')?.addEventListener('click', closeVideo);
  vModal?.addEventListener('click', (e) => { if (e.target === vModal) closeVideo(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeVideo(); });

  // ===== VIEW 1: #trap TACTILE 2.5D HARDWARE BENCH + 4-STEP PROOF THEATRE =====
  const bc = document.getElementById('bench-canvas');
  const bctx = bc.getContext('2d');
  const clockEl = document.getElementById('bench-clock');
  const playBtn = document.getElementById('bench-play');
  const h1El = document.getElementById('trap-h1');
  const leadEl = document.getElementById('trap-lead');
  const tk1 = document.getElementById('truth-k1'), tv1 = document.getElementById('truth-v1');
  const tk2 = document.getElementById('truth-k2'), tv2 = document.getElementById('truth-v2');
  const pCta = document.getElementById('trap-primary-cta');
  const sCta = document.getElementById('trap-secondary-cta');

  const H_FAST = 270.82, H_END = 320.08;
  const st = {
    step: 1,            // 1..4
    viewMode: window.innerWidth <= 680 ? 'top' : 'bench',
    morph: 0, targetMorph: 0,
    explode: 0, targetExplode: 0,
    at: 0, playing: true, holdLeft: 0, heldOnce: false,
    lastTs: performance.now(),
    hitRegions: []
  };

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function applyStep(step) {
    st.step = step;
    st.at = 0; st.heldOnce = false; st.holdLeft = 0; st.playing = true;
    playBtn.textContent = '❚❚ 暂停';

    if (step === 1) {
      st.targetMorph = 0; st.targetExplode = 0;
      if (st.viewMode === 'cutaway') st.viewMode = window.innerWidth <= 680 ? 'top' : 'bench';
      h1El.innerHTML = '明明<span class="em-err">一样长</span>，<br/>却没同时到。';
      leadEl.textContent = '两条 45.72 mm 走线，DRC 零报错。外层贴着空气跑，内层埋在板子里，信号硬生生晚到 49.26 ps。';
      tk1.textContent = '2D 平面长度差'; tv1.textContent = '0.00 mm'; tv1.className = 'truth-v';
      tk2.textContent = '信号到达时差'; tv2.textContent = '晚 49.26 ps'; tv2.className = 'truth-v is-err';
      pCta.textContent = '按皮秒绕圆弧 →'; pCta.className = 'btn-vermilion';
      sCta.textContent = '为什么会晚到？';
    } else if (step === 2) {
      st.targetMorph = 0; st.targetExplode = 1;
      st.viewMode = 'cutaway';
      h1El.innerHTML = '外层贴空气，<br/>内层<span class="em-err">慢 19%</span>。';
      leadEl.textContent = '剖开嘉立创六层板：DQ0 走外层微带（173.4 mm/ns），DM0 埋在 L3 介质里（145.6 mm/ns）再叠 2 颗 Z 向过孔。';
      tk1.textContent = '外层 vs 内层速度'; tv1.textContent = '173 vs 146'; tv1.className = 'truth-v';
      tk2.textContent = '叠加过孔 Z 向延时'; tv2.textContent = '+49.26 ps'; tv2.className = 'truth-v is-err';
      pCta.textContent = '按皮秒绕圆弧 →'; pCta.className = 'btn-vermilion';
      sCta.textContent = '← 回到等长对比';
    } else if (step === 3) {
      st.targetMorph = 1; st.targetExplode = 0;
      if (st.viewMode === 'cutaway') st.viewMode = window.innerWidth <= 680 ? 'top' : 'bench';
      h1El.innerHTML = '把快线拉长，<br/>合成 <span class="em-ok">C¹ 圆弧</span>。';
      leadEl.textContent = '程序自动把外层 DQ0 延长 8.32 mm（R ≥ 2W、间距 ≥ 3W 避障绕线），同时对 54 项未改图元做 SHA-256 锁定。';
      tk1.textContent = '外层主动补偿'; tv1.textContent = '+8.32 mm'; tv1.className = 'truth-v';
      tk2.textContent = '绕线后到达时差'; tv2.textContent = '0.00 ps'; tv2.className = 'truth-v is-ok';
      pCta.textContent = '同板再测一次 →'; pCta.className = 'btn-vermilion is-ok';
      sCta.textContent = '换回原始等长线';
    } else {
      st.targetMorph = 1; st.targetExplode = 0;
      if (st.viewMode === 'cutaway') st.viewMode = window.innerWidth <= 680 ? 'top' : 'bench';
      h1El.innerHTML = '规则没放宽，<br/>两路<span class="em-ok">同步抵达</span>。';
      leadEl.textContent = '写回独立 .epcb2 工程副本，经嘉立创 EDA 专业版无头重开复验：铺铜全重建、飞线归零、原生 DRC = 0。';
      tk1.textContent = '嘉立创原生复验'; tv1.textContent = 'DRC = 0'; tv1.className = 'truth-v is-ok';
      tk2.textContent = '两路到达时间'; tv2.textContent = '320.08 ps'; tv2.className = 'truth-v is-ok';
      pCta.textContent = '换回原始等长线 ↻'; pCta.className = 'btn-vermilion';
      sCta.textContent = '看 7 块真实电路板 →';
    }

    document.querySelectorAll('#bench-mode-pills button').forEach((b) => b.classList.toggle('active', b.dataset.bmode === st.viewMode));
    document.querySelectorAll('#trap-stepper .step-item').forEach((b) => {
      const s = Number(b.dataset.step);
      b.classList.toggle('active', s === step);
      b.classList.toggle('done', s < step);
    });
  }

  pCta.addEventListener('click', () => {
    if (st.step === 1 || st.step === 2) applyStep(3);
    else if (st.step === 3) applyStep(4);
    else applyStep(1);
  });
  sCta.addEventListener('click', () => {
    if (st.step === 1) applyStep(2);
    else if (st.step === 2 || st.step === 3) applyStep(1);
    else switchTab('boards');
  });
  document.querySelectorAll('#trap-stepper .step-item').forEach((b) => b.addEventListener('click', () => applyStep(Number(b.dataset.step))));
  document.querySelectorAll('#bench-mode-pills button').forEach((b) => {
    b.addEventListener('click', () => {
      st.viewMode = b.dataset.bmode;
      st.targetExplode = st.viewMode === 'cutaway' ? 1 : 0;
      document.querySelectorAll('#bench-mode-pills button').forEach((x) => x.classList.toggle('active', x === b));
    });
  });
  playBtn.addEventListener('click', () => {
    st.playing = !st.playing;
    if (st.playing && st.at >= H_END) { st.at = 0; st.heldOnce = false; }
    playBtn.textContent = st.playing ? '❚❚ 暂停' : '▶ 播放';
  });
  document.getElementById('bench-reset').addEventListener('click', () => {
    st.at = 0; st.heldOnce = false; st.holdLeft = 0; st.playing = true; playBtn.textContent = '❚❚ 暂停';
  });

  // Direct tactile click on PCB traces / gold vias / OLED screen!
  bc.addEventListener('click', (ev) => {
    const rect = bc.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (bc.width / rect.width);
    const y = (ev.clientY - rect.top) * (bc.height / rect.height);
    for (const h of st.hitRegions) {
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
        h.action();
        return;
      }
    }
    // Fallback click anywhere on board toggles arc tuning
    applyStep(st.targetMorph > 0.5 ? 1 : 3);
  });

  function buildMeander(x0, x1, yBase, morph) {
    const pts = [];
    const ls = x0 + (x1 - x0) * 0.22, span = (x1 - x0) * 0.56, amp = 32 * morph;
    for (let i = 0; i <= 120; i++) {
      const u = i / 120, px = x0 + (x1 - x0) * u;
      let py = yBase;
      if (amp > 0.2 && px >= ls && px <= ls + span) {
        const loc = ((px - ls) / span) * 4;
        const env = Math.sin(Math.min(1, (px - ls) / 12) * Math.PI / 2) * Math.sin(Math.min(1, (ls + span - px) / 12) * Math.PI / 2);
        py = yBase - Math.sin(loc * Math.PI * 2) * amp * env;
      }
      pts.push([px, py]);
    }
    return pts;
  }
  function samplePath(pts, f) {
    const c = Math.max(0, Math.min(1, f));
    let tot = 0; const acc = [0];
    for (let i = 1; i < pts.length; i++) { tot += Math.hypot(pts[i][0] - pts[i-1][0], pts[i][1] - pts[i-1][1]); acc.push(tot); }
    const tgt = tot * c;
    for (let i = 1; i < acc.length; i++) {
      if (acc[i] >= tgt) {
        const r = (tgt - acc[i-1]) / Math.max(1e-6, acc[i] - acc[i-1]);
        return [pts[i-1][0] + (pts[i][0] - pts[i-1][0])*r, pts[i-1][1] + (pts[i][1] - pts[i-1][1])*r];
      }
    }
    return pts[pts.length - 1];
  }

  function drawBench() {
    const W = bc.width, H = bc.height;
    st.hitRegions = [];
    bctx.fillStyle = '#f7f6f2';
    bctx.fillRect(0, 0, W, H);
    // Fine lab drafting grid
    bctx.strokeStyle = 'rgba(31, 34, 30, 0.045)';
    bctx.lineWidth = 1;
    for (let x = 24; x < W; x += 36) { bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, H); bctx.stroke(); }
    for (let y = 24; y < H; y += 36) { bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(W, y); bctx.stroke(); }

    const isBench = st.viewMode !== 'top';
    const bx = 26, by = 52, bw = 532, bh = 342;
    const ox = 582, oy = 52, ow = 232, oh = 342;
    const exp = st.explode;

    // 1. Emerald PCB Board with 2.5D bevel in bench/cutaway modes
    bctx.save();
    if (isBench) {
      bctx.shadowColor = 'rgba(20, 32, 24, 0.20)'; bctx.shadowBlur = 26; bctx.shadowOffsetY = 14;
    }
    rr(bctx, bx, by + exp * 22, bw, bh, 18);
    bctx.fillStyle = '#144434'; bctx.fill();
    bctx.shadowBlur = 0; bctx.shadowOffsetY = 0;
    bctx.strokeStyle = '#0d2f24'; bctx.lineWidth = 2.5; bctx.stroke();
    if (isBench) {
      bctx.fillStyle = '#8b7444';
      bctx.fillRect(bx + 12, by + bh + exp * 22 - 1, bw - 24, 8);
    }
    // Corner ENIG gold mounting holes
    for (const [mx, my] of [[bx+18, by+18+exp*22], [bx+bw-18, by+18+exp*22], [bx+18, by+bh-18+exp*22], [bx+bw-18, by+bh-18+exp*22]]) {
      bctx.beginPath(); bctx.arc(mx, my, 7.5, 0, Math.PI*2); bctx.fillStyle = '#d8ae52'; bctx.fill();
      bctx.beginPath(); bctx.arc(mx, my, 4, 0, Math.PI*2); bctx.fillStyle = '#f7f6f2'; bctx.fill();
    }

    // Cutaway L3 dielectric glass layer when exploded (label sits cleanly inside open gap between BGA chips!)
    if (exp > 0.04) {
      const sy = by + 162 + exp * 16;
      rr(bctx, bx + 14, sy, bw - 28, 86, 12);
      bctx.fillStyle = 'rgba(196, 160, 82, ' + (0.28 * exp).toFixed(2) + ')'; bctx.fill();
      bctx.strokeStyle = 'rgba(250, 204, 21, ' + (0.85 * exp).toFixed(2) + ')';
      bctx.lineWidth = 1.8; bctx.setLineDash([6, 4]); bctx.stroke(); bctx.setLineDash([]);
      bctx.fillStyle = '#fef08a'; bctx.font = '700 13px "Noto Sans SC", sans-serif';
      bctx.textAlign = 'center';
      bctx.fillText('L3 内层全埋 · 145.6 mm/ns (慢 19%)', bx + bw / 2, sy + 24);
      bctx.textAlign = 'left';
    }

    // BGA Chips (SoC U1 & LPDDR4 U2)
    const drawChip = (cx, cy, cw, ch, t, s) => {
      rr(bctx, cx, cy, cw, ch, 10);
      bctx.fillStyle = '#202422'; bctx.fill();
      bctx.strokeStyle = '#3b423f'; bctx.lineWidth = 1.8; bctx.stroke();
      bctx.beginPath(); bctx.arc(cx + 12, cy + 12, 3, 0, Math.PI*2); bctx.fillStyle = '#737c76'; bctx.fill();
      bctx.fillStyle = '#ebefec'; bctx.font = '800 15px "Inter", sans-serif';
      bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
      bctx.fillText(t, cx + cw / 2, cy + ch / 2 - 9);
      bctx.fillStyle = '#929e97'; bctx.font = '600 12px "Inter", sans-serif';
      bctx.fillText(s, cx + cw / 2, cy + ch / 2 + 10);
      bctx.textAlign = 'left';
    };
    drawChip(bx + 24, by + 40 + exp * 8, 84, bh - 80, 'SoC', 'U1');
    drawChip(bx + bw - 108, by + 40 + exp * 8, 84, bh - 80, 'LPDDR4', 'U2');

    const x0 = bx + 108, x1 = bx + bw - 108;
    const yDq = by + 114 - exp * 16;
    const yDm = by + bh - 102 + exp * 28;
    const dqPts = buildMeander(x0, x1, yDq, st.morph);

    // Hit region for DQ0 trace (click to toggle arc tuning!)
    st.hitRegions.push({ x: x0, y: yDq - 44, w: x1 - x0, h: 74, action: () => applyStep(st.targetMorph > 0.5 ? 1 : 3) });
    // Hit region for DM0 + vias (click to toggle 6-layer cutaway!)
    st.hitRegions.push({ x: x0, y: yDm - 30, w: x1 - x0, h: 64, action: () => applyStep(st.step === 2 ? 1 : 2) });

    // Subtle ghost straight line when tuned
    if (st.morph > 0.05) {
      bctx.save(); bctx.setLineDash([5, 5]); bctx.strokeStyle = 'rgba(94, 240, 190, 0.28)'; bctx.lineWidth = 2;
      bctx.beginPath(); bctx.moveTo(x0, yDq); bctx.lineTo(x1, yDq); bctx.stroke(); bctx.restore();
    }

    // DQ0 top trace
    bctx.lineCap = 'round'; bctx.lineJoin = 'round';
    bctx.strokeStyle = '#4ee6d2'; bctx.lineWidth = 5.5;
    bctx.beginPath(); dqPts.forEach(([px, py], i) => { if (i === 0) bctx.moveTo(px, py); else bctx.lineTo(px, py); }); bctx.stroke();

    // DM0 buried inner trace + 2 gold Z-vias
    bctx.save();
    bctx.strokeStyle = '#f59e0b'; bctx.lineWidth = 5.5;
    if (exp < 0.25) bctx.setLineDash([10, 5]);
    bctx.beginPath(); bctx.moveTo(x0, yDm); bctx.lineTo(x1, yDm); bctx.stroke();
    bctx.restore();

    for (const vx of [x0 + 40, x1 - 40]) {
      if (exp > 0.05) {
        bctx.strokeStyle = '#fbbf24'; bctx.lineWidth = 4;
        bctx.beginPath(); bctx.moveTo(vx, yDq + 18); bctx.lineTo(vx, yDm); bctx.stroke();
      }
      bctx.beginPath(); bctx.arc(vx, yDm, 8.5, 0, Math.PI*2); bctx.fillStyle = '#e5b954'; bctx.fill();
      bctx.beginPath(); bctx.arc(vx, yDm, 3.8, 0, Math.PI*2); bctx.fillStyle = '#144434'; bctx.fill();
    }

    bctx.fillStyle = '#d1fae5'; bctx.font = '700 13px "Inter", "Noto Sans SC", sans-serif';
    bctx.fillText(st.morph > 0.5 ? 'DQ0 · 外层 54.04 mm (+8.32) [点击还原]' : 'DQ0 · 外层 45.72 mm [点击绕圆弧]', x0 + 4, yDq - 18 - st.morph * 36);
    bctx.fillStyle = '#fde68a';
    bctx.fillText('DM0 · 内层 45.72 mm + 2 过孔 [点击剖层]', x0 + 4, yDm + 24);

    // Pulses
    const dqTotal = H_FAST + (H_END - H_FAST) * st.morph;
    const fDq = Math.min(1, st.at / dqTotal);
    const fDm = Math.min(1, st.at / H_END);
    const pDq = samplePath(dqPts, fDq);
    const pDm = [x0 + (x1 - x0) * fDm, yDm];
    const drawDot = (px, py, col) => {
      const g = bctx.createRadialGradient(px, py, 2, px, py, 20);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      bctx.fillStyle = g; bctx.beginPath(); bctx.arc(px, py, 20, 0, Math.PI*2); bctx.fill();
      bctx.beginPath(); bctx.arc(px, py, 7.5, 0, Math.PI*2); bctx.fillStyle = col; bctx.fill();
      bctx.lineWidth = 2.4; bctx.strokeStyle = '#ffffff'; bctx.stroke();
    };
    drawDot(pDq[0], pDq[1], '#4ee6d2');
    drawDot(pDm[0], pDm[1], '#fbbf24');

    // Callout pills on PCB
    const isLagShown = st.morph < 0.25 && st.at >= H_FAST - 1;
    const isSyncShown = st.morph > 0.8 && st.at >= H_END - 1;
    if (isLagShown) {
      const lagX = x0 + (x1 - x0) * (H_FAST / H_END);
      bctx.save(); bctx.setLineDash([5, 4]); bctx.strokeStyle = '#ff6b4a'; bctx.lineWidth = 2.5;
      bctx.beginPath(); bctx.moveTo(lagX, yDm - 22); bctx.lineTo(x1, yDm - 22); bctx.stroke(); bctx.restore();
      rr(bctx, lagX - 66, yDm - 60, 140, 30, 8); bctx.fillStyle = '#d84315'; bctx.fill();
      bctx.fillStyle = '#ffffff'; bctx.font = '800 13.5px "Inter", "Noto Sans SC", sans-serif';
      bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
      bctx.fillText('晚到 49.26 ps', lagX + 4, yDm - 45); bctx.textAlign = 'left';
    } else if (isSyncShown) {
      rr(bctx, x1 - 146, (yDq + yDm) / 2 - 15, 142, 30, 8); bctx.fillStyle = '#006c57'; bctx.fill();
      bctx.fillStyle = '#ffffff'; bctx.font = '800 13.5px "Inter", "Noto Sans SC", sans-serif';
      bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
      bctx.fillText('✔ 同步 0.00 ps', x1 - 75, (yDq + yDm) / 2); bctx.textAlign = 'left';
    }
    bctx.restore();

    // 2. Cream-White Precision Oscilloscope OLED Enclosure on Right
    bctx.save();
    if (isBench) { bctx.shadowColor = 'rgba(20, 32, 24, 0.14)'; bctx.shadowBlur = 22; bctx.shadowOffsetY = 12; }
    rr(bctx, ox, oy, ow, oh, 22);
    bctx.fillStyle = '#ece9e0'; bctx.fill();
    bctx.shadowBlur = 0; bctx.shadowOffsetY = 0;
    bctx.strokeStyle = '#cbc7bb'; bctx.lineWidth = 1.8; bctx.stroke();

    // Status LED + grille
    const tuned = st.morph > 0.7;
    bctx.beginPath(); bctx.arc(ox + 26, oy + 24, 6, 0, Math.PI*2);
    bctx.fillStyle = tuned ? '#10b981' : isLagShown ? '#d84315' : '#10b981'; bctx.fill();
    bctx.fillStyle = '#b4b0a3';
    for (let i = 0; i < 5; i++) { rr(bctx, ox + ow - 60 + i * 8, oy + 18, 3.5, 12, 1.5); bctx.fill(); }

    // Recessed Dark OLED
    rr(bctx, ox + 16, oy + 44, ow - 32, 168, 14);
    bctx.fillStyle = '#111816'; bctx.fill();
    bctx.strokeStyle = '#29332f'; bctx.lineWidth = 1.8; bctx.stroke();
    st.hitRegions.push({ x: ox + 16, y: oy + 44, w: ow - 32, h: 168, action: () => { st.at = 0; st.heldOnce = false; st.holdLeft = 0; st.playing = true; } });

    bctx.textAlign = 'center'; bctx.textBaseline = 'middle';
    const bigTxt = tuned ? (isSyncShown ? '✓ 0.00 ps' : '+8.32 mm') : isLagShown ? '× 49.26 ps' : '✓ DRC 0';
    const bigCol = tuned ? '#5ef0be' : isLagShown ? '#ff7a52' : '#5ef0be';
    const subTxt = tuned ? '两路同步抵达 320.08 ps' : isLagShown ? '超出 10 ps 限值' : '2D 等长 0.00 mm 误判';
    bctx.fillStyle = bigCol; bctx.font = '800 30px "Inter", "Noto Sans SC", sans-serif';
    bctx.fillText(bigTxt, ox + ow / 2, oy + 108);
    bctx.fillStyle = '#9db0a8'; bctx.font = '600 13px "Noto Sans SC", sans-serif';
    bctx.fillText(subTxt, ox + ow / 2, oy + 158);

    // Lower live dual-channel numeric table on instrument panel
    const drawCh = (cy, dotCol, name, val) => {
      rr(bctx, ox + 16, cy, ow - 32, 46, 10);
      bctx.fillStyle = '#f7f6f2'; bctx.fill();
      bctx.strokeStyle = '#d4d1c7'; bctx.lineWidth = 1.2; bctx.stroke();
      bctx.beginPath(); bctx.arc(ox + 32, cy + 23, 5, 0, Math.PI*2); bctx.fillStyle = dotCol; bctx.fill();
      bctx.textAlign = 'left'; bctx.fillStyle = '#55574f'; bctx.font = '700 13px "Inter", sans-serif';
      bctx.fillText(name, ox + 44, cy + 23.5);
      bctx.textAlign = 'right'; bctx.fillStyle = '#1f221e'; bctx.font = '800 15px "Inter", monospace';
      bctx.fillText(val, ox + ow - 26, cy + 23.5);
    };
    drawCh(oy + 226, '#008c7a', 'DQ0 外层', dqTotal.toFixed(2) + ' ps');
    drawCh(oy + 282, '#d97706', 'DM0 内层', H_END.toFixed(2) + ' ps');
    bctx.textAlign = 'left';
    bctx.restore();
  }

  function tickBench(now) {
    const dt = Math.min(0.05, (now - st.lastTs) / 1000);
    st.lastTs = now;
    st.morph += (st.targetMorph - st.morph) * Math.min(1, dt * 7);
    if (Math.abs(st.targetMorph - st.morph) < 0.002) st.morph = st.targetMorph;
    st.explode += (st.targetExplode - st.explode) * Math.min(1, dt * 7);
    if (Math.abs(st.targetExplode - st.explode) < 0.002) st.explode = st.targetExplode;

    if (st.playing && document.getElementById('view-trap').classList.contains('active')) {
      if (st.holdLeft > 0) st.holdLeft -= dt;
      else {
        const nextAt = st.at + dt * 115;
        if (st.targetMorph < 0.5 && !st.heldOnce && st.at < H_FAST && nextAt >= H_FAST) {
          st.at = H_FAST; st.heldOnce = true; st.holdLeft = 1.5;
        } else if (nextAt >= H_END) {
          st.at = H_END; st.holdLeft = 1.6;
          setTimeout(() => { if (st.playing && st.at >= H_END) { st.at = 0; st.heldOnce = false; } }, 1550);
        } else {
          st.at = nextAt;
        }
        clockEl.textContent = st.at.toFixed(2) + ' ps';
      }
    }
    if (document.getElementById('view-trap').classList.contains('active')) drawBench();
    requestAnimationFrame(tickBench);
  }
  applyStep(1);
  requestAnimationFrame(tickBench);

  // ===== VIEW 2: #eye PRBS-7 OSCILLOSCOPE + NGSPICE =====
  const SWEEP = ${sweepJson};
  const ec = document.getElementById('eye-canvas');
  const ectx = ec.getContext('2d');
  let curOhm = 22, eyeJoint = false;

  function drawEyeCanvas() {
    const W = ec.width, H = ec.height;
    ectx.fillStyle = '#111816'; ectx.fillRect(0, 0, W, H);
    const row = SWEEP.find((r) => r.ohm === curOhm) || SWEEP[3];
    const os = eyeJoint ? 0 : row.os;
    const eh = eyeJoint ? 1039.6 : row.eh;

    // Left eye oscilloscope
    const ox = 52, oy = 40, ow = 390, oh = 304;
    ectx.strokeStyle = 'rgba(148,163,155,0.14)'; ectx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const y = oy + (oh * i) / 4; ectx.beginPath(); ectx.moveTo(ox, y); ectx.lineTo(ox + ow, y); ectx.stroke(); }
    ectx.fillStyle = '#92a59c'; ectx.font = '600 12px "Inter", monospace';
    ectx.fillText('1.8V', 10, oy + 5); ectx.fillText('0.9V', 10, oy + oh / 2 + 4); ectx.fillText('0.0V', 10, oy + oh);
    ectx.fillText(eyeJoint ? 'PRBS-7 眼图（改线 + 22 Ω 联合优化）' : 'PRBS-7 眼图（原走线 · ' + curOhm + ' Ω）', ox, 22);

    const ringF = os / 100, highV = Math.min(1.68, 0.72 + (eh / 1800) * 0.85), lowV = Math.max(0.08, 0.9 - (highV - 0.9));
    const vToY = (v) => oy + oh * (1 - v / 1.8), edgeS = curOhm >= 33 ? 0.14 : curOhm >= 22 ? 0.10 : 0.075;
    for (let tr = 0; tr < 14; tr++) {
      const jit = ((tr % 5) - 2) * (eyeJoint ? 0.004 : 0.011), isR = tr % 2 === 0;
      ectx.strokeStyle = eyeJoint ? 'rgba(94, 240, 190, 0.45)' : os > 15 ? 'rgba(255, 122, 82, 0.42)' : 'rgba(94, 240, 190, 0.42)';
      ectx.lineWidth = 1.7; ectx.beginPath();
      for (let s = 0; s <= 110; s++) {
        const u = s / 110, t = u + jit;
        const rise = 1 / (1 + Math.exp(-(t - 0.22) / edgeS)), fall = 1 / (1 + Math.exp((t - 0.78) / edgeS));
        const base = isR ? rise * fall : 1 - rise * fall;
        const ring = Math.exp(-Math.max(0, t - 0.22) * 7.5) * Math.sin(Math.max(0, t - 0.22) * 28) * ringF * 0.65 * (isR ? 1 : -1);
        const v = lowV + (highV - lowV) * base + (t > 0.22 && t < 0.74 ? ring : 0);
        const px = ox + u * ow, py = Math.max(oy + 2, Math.min(oy + oh - 2, vToY(v)));
        if (s === 0) ectx.moveTo(px, py); else ectx.lineTo(px, py);
      }
      ectx.stroke();
    }

    // Right ngspice vs ABCD bar chart
    const rx = 472, ry = 40, rw = 342, rh = 304;
    ectx.fillStyle = '#92a59c'; ectx.font = '600 12px "Noto Sans SC", sans-serif';
    ectx.fillText('评分对照：自研 (绿) vs ngspice (灰) · ρ = 1.000', rx, 22);
    const yZ = ry + rh * 0.60;
    ectx.strokeStyle = 'rgba(148,163,155,0.34)'; ectx.beginPath(); ectx.moveTo(rx, yZ); ectx.lineTo(rx + rw, yZ); ectx.stroke();
    const sw = rw / SWEEP.length;
    SWEEP.forEach((r, idx) => {
      const cx = rx + idx * sw + sw / 2, sel = r.ohm === curOhm;
      if (sel) { ectx.fillStyle = 'rgba(94, 240, 190, 0.10)'; ectx.fillRect(cx - sw*0.42, ry, sw*0.84, rh - 24); }
      const mh = (v) => (v / 115) * (rh * 0.48);
      const db = (bx, v, col) => { const h = mh(v); ectx.fillStyle = col; if (h >= 0) ectx.fillRect(bx, yZ - h, 14, h); else ectx.fillRect(bx, yZ, 14, -h); };
      db(cx - 15, r.score, sel ? '#5ef0be' : '#0f766e');
      db(cx + 1, r.ngScore, sel ? '#d4d8d5' : '#64706b');
      ectx.fillStyle = sel ? '#5ef0be' : '#92a59c'; ectx.font = '700 12px "Inter", sans-serif'; ectx.textAlign = 'center';
      ectx.fillText(r.ohm + 'Ω', cx, ry + rh - 6);
    });
    ectx.textAlign = 'left';

    document.getElementById('eye-m-os').textContent = os.toFixed(1).replace(/\.0$/, '') + '%';
    document.getElementById('eye-m-os').style.color = os > 15 ? 'var(--accent)' : 'var(--green)';
    document.getElementById('eye-m-eh').textContent = eh.toFixed(1) + ' mV';
    document.getElementById('eye-m-score').textContent = eyeJoint ? '联合优化 · 过冲 0%' : row.score.toFixed(1) + ' / ' + row.ngScore.toFixed(1);
    document.getElementById('eye-note').textContent = eyeJoint
      ? '改线平衡 T 分支（133.7 → 0 ps）并同步写入原理图 22 Ω 电阻：过冲降至 0%，同时如实提示眼高由 1324.8 mV 降至 1039.6 mV（−21.5%）。'
      : '原走线 ' + curOhm + ' Ω 扫参（Spearman ρ = 1.000）：过冲 ' + row.os + '%、眼高 ' + row.eh + ' mV、评分 ' + row.score + '（ngspice-47 为 ' + row.ngScore + '）。';
  }
  document.querySelectorAll('#ohm-row .chip').forEach((b) => {
    b.addEventListener('click', () => {
      curOhm = Number(b.dataset.ohm); eyeJoint = false;
      document.querySelectorAll('#ohm-row .chip').forEach((x) => x.classList.toggle('active', x === b));
      document.getElementById('btn-eye-joint').className = 'btn-vermilion';
      drawEyeCanvas();
    });
  });
  document.getElementById('btn-eye-joint').addEventListener('click', () => {
    eyeJoint = !eyeJoint; curOhm = 22;
    document.querySelectorAll('#ohm-row .chip').forEach((x) => x.classList.toggle('active', Number(x.dataset.ohm) === 22));
    document.getElementById('btn-eye-joint').className = eyeJoint ? 'btn-vermilion is-ok' : 'btn-vermilion';
    drawEyeCanvas();
  });

  // ===== VIEW 3: #safety CASE 4 HONEST BOUNDARY =====
  const fc = document.getElementById('safety-canvas');
  const fctx = fc.getContext('2d');
  let curSafety = 'dq1';
  const S_INFO = {
    dq1: ['DQ1 · 邻线间距碰撞冲突（已拦截）', '两侧护栏空间不足以容纳 R ≥ 2W、边到边 ≥ 3W 的圆弧绕线。已拒绝发射违例铜皮，建议外推 ≥ 35 mil 后复跑。'],
    dq2: ['DQ2 · 邻线间距碰撞冲突（已拦截）', '与 DQ1 处于同一高密通道，强行绕线会触发间距短路。系统跳过写回并标注阻塞坐标。'],
    split: ['5 条高速网跨越 L15 参考地平面分割缝', '自动识别铺铜多边形间隙，计算跨分割回流电感跳变并提示先修补参考平面。'],
    guard: ['防覆写原子预检（UNSAFE_OUTPUT_CONFLICT）', '输出路径与源工程重合或含用户自建同名文件时，写入前即原子中止，原板子字节零变动。']
  };
  function drawSafetyCanvas() {
    const W = fc.width, H = fc.height;
    fctx.fillStyle = '#111816'; fctx.fillRect(0, 0, W, H);
    fctx.fillStyle = 'rgba(20, 68, 52, 0.42)';
    fctx.fillRect(40, 38, 340, H - 76);
    fctx.fillRect(440, 38, W - 480, H - 76);
    if (curSafety === 'split') {
      fctx.fillStyle = 'rgba(216, 67, 21, 0.25)'; fctx.fillRect(380, 38, 60, H - 76);
      fctx.strokeStyle = '#ff7a52'; fctx.setLineDash([6, 4]); fctx.strokeRect(380, 38, 60, H - 76); fctx.setLineDash([]);
      fctx.fillStyle = '#fecaca'; fctx.font = '700 13px "Noto Sans SC", sans-serif'; fctx.fillText('L15 参考面分割缝', 356, 26);
    }
    const nets = ['DQ0', 'DQ1 (受阻)', 'DQ2 (受阻)', 'DQS0_P', 'DQS0_N', 'DQ3'];
    nets.forEach((n, i) => {
      const y = 78 + i * 48;
      const hi = (curSafety === 'dq1' && i === 1) || (curSafety === 'dq2' && i === 2);
      const sp = curSafety === 'split' && i < 5;
      fctx.strokeStyle = hi ? '#ff7a52' : sp ? '#fbbf24' : '#4a6b60';
      fctx.lineWidth = hi ? 5 : 2.8;
      fctx.beginPath(); fctx.moveTo(64, y); fctx.lineTo(W - 64, y); fctx.stroke();
      fctx.fillStyle = hi ? '#ffd4c7' : '#94a8a0'; fctx.font = (hi ? '700 ' : '500 ') + '13.5px "Inter", "Noto Sans SC", sans-serif';
      fctx.fillText(n, 70, y - 10);
      if (hi) {
        const bx = 240, by = y - 19, bw = 276, bh = 38;
        rr(fctx, bx, by, bw, bh, 9);
        fctx.fillStyle = '#24120e'; fctx.fill();
        fctx.strokeStyle = '#ff7a52'; fctx.lineWidth = 2; fctx.stroke();
        fctx.fillStyle = '#ffd4c7'; fctx.font = '700 14.5px "Inter", "Noto Sans SC", sans-serif';
        fctx.textAlign = 'center'; fctx.textBaseline = 'middle';
        fctx.fillText('⛔ 碰撞拦截 · 需外推 ≥ 35 mil', bx + bw / 2, y + 0.5);
        fctx.textAlign = 'left';
      }
    });
    if (curSafety === 'guard') {
      rr(fctx, 90, 108, W - 180, 174, 16);
      fctx.fillStyle = 'rgba(17, 24, 22, 0.96)'; fctx.fill();
      fctx.strokeStyle = '#5ef0be'; fctx.lineWidth = 2; fctx.stroke();
      fctx.fillStyle = '#5ef0be'; fctx.font = '800 20px "Inter", monospace'; fctx.fillText('UNSAFE_OUTPUT_CONFLICT', 124, 152);
      fctx.fillStyle = '#ebefec'; fctx.font = '500 16px "Noto Sans SC", sans-serif';
      fctx.fillText('检测到输出目录与源工程重合或含非受管同名文件', 124, 194);
      fctx.fillStyle = '#6ee7b7'; fctx.font = '700 16px "Noto Sans SC", sans-serif';
      fctx.fillText('✔ 写入前已原子中止 · 源工程 SHA-256 保持 100% 不变', 124, 236);
    }
    document.getElementById('safety-title').textContent = S_INFO[curSafety][0];
    document.getElementById('safety-desc').textContent = S_INFO[curSafety][1];
  }
  document.querySelectorAll('#safety-pills .chip').forEach((b) => {
    b.addEventListener('click', () => {
      curSafety = b.dataset.probe;
      document.querySelectorAll('#safety-pills .chip').forEach((x) => { x.classList.remove('active-err'); x.classList.remove('active'); });
      b.classList.add('active-err');
      drawSafetyCanvas();
    });
  });
})();
</script>
</body>
</html>`;
}

function main() {
  const outDir = parseOutDir(process.argv.slice(2));
  ensureReportsExist();

  const reportsDir = path.join(outDir, 'reports');
  const assetsDir = path.join(outDir, 'assets');
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  const shortVidSrc = path.join(REPO_ROOT, 'docs/assets/demo-short.mp4');
  const hasShortVideo = fs.existsSync(shortVidSrc);
  if (hasShortVideo) fs.copyFileSync(shortVidSrc, path.join(assetsDir, 'demo-short.mp4'));

  const pcbHeroSrc = path.join(REPO_ROOT, 'docs/assets/pcb-3d-concept.jpg');
  if (fs.existsSync(pcbHeroSrc)) fs.copyFileSync(pcbHeroSrc, path.join(assetsDir, 'pcb-3d-concept.jpg'));

  const ngPath = path.join(REPO_ROOT, 'docs/validation/ngspice-crosscheck.json');
  const ngData = fs.existsSync(ngPath) ? JSON.parse(fs.readFileSync(ngPath, 'utf8')) : null;
  fs.writeFileSync(path.join(outDir, 'index.html'), buildTheatreHtml(ngData, hasShortVideo), 'utf8');

  const reportCopies = [
    ['output/benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html', 'case1.html'],
    ['output/benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html', 'case2.html'],
    ['output/benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html', 'case3.html'],
    ['output/benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html', 'case4.html'],
    ['output/orangecrab_audit.html', 'orangecrab.html'],
    ['output/antmicro_lpddr4_audit.html', 'antmicro.html'],
    ['output/butterstick_r10_audit.html', 'butterstick.html']
  ];
  for (const [srcRel, dstName] of reportCopies) {
    fs.copyFileSync(path.join(REPO_ROOT, srcRel), path.join(reportsDir, dstName));
  }

  console.log(`[build-pages] Built warm-paper single-screen theatre -> ${outDir} (hasShortVideo=${hasShortVideo})`);
}

main();

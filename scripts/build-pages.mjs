#!/usr/bin/env node
/**
 * Build static flagship product site + bundled 7 interactive board reports for GitHub Pages.
 *
 * Output directory: dist-pages/
 *   - index.html          (Precision-instrument interactive landing page, zero external CDN deps)
 *   - reports/case1.html  .. case4.html, orangecrab.html, antmicro.html, butterstick.html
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

function buildLandingHtml(ngspiceData) {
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

  const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#0b1623"/><path d="M5 17h6a3.5 3.5 0 0 1 7 0a3.5 3.5 0 0 0 7 0h2" fill="none" stroke="#4ee6d2" stroke-width="2.8" stroke-linecap="round"/><circle cx="7" cy="17" r="2.2" fill="#4ee6d2"/><circle cx="25" cy="17" r="2.2" fill="#b1b8ff"/></svg>`;
  const faviconUri = `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>DDR-TunePro · 等长，不等于等时</title>
<meta name="description" content="给嘉立创 EDA 专业版的 DDR 走线，按皮秒自动绕圆弧。物理飞行时间引擎、交互眼图扫参、避障 C1 圆弧写回、ngspice-47 交叉验证与原生 DRC 闭环。" />
<link rel="icon" type="image/svg+xml" href="${faviconUri}" />
<style>
  :root {
    --bg: #f6f8fb;
    --surface: #ffffff;
    --surface-soft: #eef3f7;
    --dark: #0a1521;
    --dark-2: #102132;
    --dark-border: rgba(148, 163, 184, 0.2);
    --border: #dfe6ee;
    --border-strong: #c8d4e0;
    --text: #102030;
    --text-2: #435669;
    --muted: #64778b;
    --accent: #087f8c;
    --accent-bright: #4ee6d2;
    --accent-soft: rgba(8, 127, 140, 0.09);
    --violet: #a7afff;
    --ok: #13805a;
    --ok-bright: #34d399;
    --warn: #c25e0a;
    --warn-bright: #fbbf24;
    --err: #c83a3a;
    --err-bright: #f87171;
    --sans: "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
    --num: "Inter", "Segoe UI", "Noto Sans SC", sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", Consolas, monospace;
    --radius: 18px;
    --shadow: 0 14px 40px rgba(15, 29, 44, 0.07), 0 2px 6px rgba(15, 29, 44, 0.04);
    --shadow-dark: 0 24px 60px rgba(5, 12, 22, 0.34), 0 2px 10px rgba(5, 12, 22, 0.22);
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 16px;
    line-height: 1.65;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; text-decoration: none; }
  button { font-family: inherit; cursor: pointer; }
  .mono { font-family: var(--mono); }
  .num { font-family: var(--num); font-variant-numeric: tabular-nums; }

  /* Top Glass Nav */
  .nav {
    position: sticky; top: 0; z-index: 40;
    backdrop-filter: blur(14px);
    background: rgba(246, 248, 251, 0.86);
    border-bottom: 1px solid rgba(200, 212, 224, 0.55);
  }
  .nav-inner {
    max-width: 1220px; margin: 0 auto; padding: 12px 24px;
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
  }
  .brand {
    display: flex; align-items: center; gap: 10px; white-space: nowrap; flex-shrink: 0;
    font-weight: 700; font-size: 17px; letter-spacing: -0.02em; color: var(--text);
  }
  .brand-mark {
    width: 30px; height: 30px; border-radius: 8px; flex-shrink: 0;
    background: var(--dark); display: grid; place-items: center;
    box-shadow: 0 4px 12px rgba(8, 127, 140, 0.22);
  }
  .brand-ver {
    font-size: 11px; font-weight: 600; color: var(--accent);
    background: var(--accent-soft); padding: 2px 7px; border-radius: 999px;
  }
  .nav-links { display: flex; align-items: center; gap: 22px; font-size: 14px; font-weight: 500; color: var(--text-2); }
  .nav-links a:hover { color: var(--accent); }
  .nav-cta {
    display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; flex-shrink: 0;
    padding: 8px 15px; border-radius: 10px; font-size: 13.5px; font-weight: 600;
    background: var(--dark); color: #f8fafc; transition: transform .15s, background .15s;
  }
  .nav-cta:hover { background: #14283e; transform: translateY(-1px); }

  /* Layout Container */
  .wrap { max-width: 1220px; margin: 0 auto; padding: 0 24px; }
  section { padding: 84px 0; scroll-margin-top: 68px; }

  /* Hero */
  .hero {
    padding: 54px 0 72px;
    background:
      radial-gradient(900px 420px at 82% 18%, rgba(8, 127, 140, 0.09), transparent 65%),
      radial-gradient(640px 360px at 12% 8%, rgba(167, 175, 255, 0.12), transparent 65%),
      var(--bg);
  }
  .hero-grid {
    display: grid; grid-template-columns: minmax(0, 1.02fr) minmax(0, 1.18fr);
    gap: 44px; align-items: center;
  }
  .eyebrow {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 5px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
    color: var(--accent); background: rgba(8, 127, 140, 0.1);
    border: 1px solid rgba(8, 127, 140, 0.22); margin-bottom: 18px;
  }
  .eyebrow-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
  .hero h1 {
    margin: 0 0 18px; font-size: clamp(27px, 3.5vw, 46px);
    line-height: 1.18; letter-spacing: -0.025em; font-weight: 800; color: var(--text);
  }
  .hero h1 .hl { color: var(--accent); }
  .hero-sub {
    margin: 0 0 28px; font-size: 17px; line-height: 1.7; color: var(--text-2); max-width: 520px;
  }
  .hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 28px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    padding: 12px 20px; border-radius: 12px; font-size: 14.5px; font-weight: 600;
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--text);
    transition: all .15s;
  }
  .btn:hover { border-color: var(--accent); color: var(--accent); transform: translateY(-1px); }
  .btn-primary {
    background: var(--dark); color: #f8fafc; border-color: var(--dark);
    box-shadow: 0 8px 22px rgba(10, 21, 33, 0.18);
  }
  .btn-primary:hover { background: #142a40; color: #ffffff; border-color: #142a40; }
  .btn-cmd {
    font-family: var(--mono); font-size: 13.5px; background: #ffffff;
    border: 1px solid var(--border-strong); padding: 12px 16px;
  }
  .proof-strip {
    display: flex; flex-wrap: wrap; gap: 10px 18px; font-size: 13px; color: var(--muted);
    padding-top: 16px; border-top: 1px solid var(--border);
  }
  .proof-strip span { display: inline-flex; align-items: center; gap: 6px; }
  .proof-strip b { color: var(--text); font-weight: 650; }
  .dot-ok { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); display: inline-block; }

  /* Dark Hardware Instrument Stage */
  .stage {
    background: linear-gradient(155deg, #0b1623 0%, #0f2032 60%, #0a1521 100%);
    border-radius: 22px; padding: 20px 22px 18px; color: #eef5fb;
    border: 1px solid rgba(94, 230, 210, 0.2);
    box-shadow: var(--shadow-dark);
    position: relative; overflow: hidden;
  }
  .stage::before {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background-image: radial-gradient(rgba(94, 230, 210, 0.10) 1px, transparent 1px);
    background-size: 24px 24px; opacity: 0.55;
  }
  .stage > * { position: relative; z-index: 1; }
  .stage-top {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    flex-wrap: wrap; margin-bottom: 14px;
  }
  .seg {
    display: inline-flex; background: rgba(255, 255, 255, 0.06); padding: 4px;
    border-radius: 11px; border: 1px solid rgba(148, 163, 184, 0.18); gap: 4px;
  }
  .seg button {
    border: 0; background: transparent; color: #9eb3c8; font-size: 13px; font-weight: 600;
    padding: 7px 13px; border-radius: 8px; transition: all .18s;
  }
  .seg button.active { background: #143147; color: #5ee6d2; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28); }
  .seg button.active.is-warn { background: rgba(194, 94, 10, 0.28); color: #fcd34d; }
  .stage-badge {
    font-size: 12.5px; font-weight: 600; padding: 4px 11px; border-radius: 999px;
    font-family: var(--num);
  }
  .stage-badge.warn { background: rgba(251, 191, 36, 0.16); color: #fde68a; border: 1px solid rgba(251, 191, 36, 0.35); }
  .stage-badge.ok { background: rgba(52, 211, 153, 0.15); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.38); }
  .stage-badge.err { background: rgba(248, 113, 113, 0.16); color: #fecaca; border: 1px solid rgba(248, 113, 113, 0.4); }

  .canvas-box {
    background: rgba(6, 13, 21, 0.66); border-radius: 14px;
    border: 1px solid rgba(148, 163, 184, 0.16); overflow: hidden;
  }
  .canvas-box canvas { display: block; width: 100%; height: auto; }

  .stage-controls {
    display: flex; align-items: center; gap: 12px; margin-top: 14px;
  }
  .play-btn {
    padding: 7px 14px; border-radius: 9px; border: 1px solid rgba(94, 230, 210, 0.35);
    background: rgba(8, 127, 140, 0.22); color: #8cf1d5; font-size: 13px; font-weight: 600;
    flex-shrink: 0;
  }
  .play-btn:hover { background: rgba(8, 127, 140, 0.38); }
  .stage-slider { flex: 1; accent-color: #4ee6d2; cursor: pointer; }
  .stage-clock { font-family: var(--mono); font-size: 13.5px; color: #cbd5e1; min-width: 78px; text-align: right; }

  .stage-metrics {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 14px;
  }
  .sm-card {
    background: rgba(15, 31, 48, 0.72); border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 11px; padding: 10px 12px;
  }
  .sm-k { font-size: 11.5px; color: #8fa6bc; }
  .sm-v { font-family: var(--num); font-size: 19px; font-weight: 700; margin-top: 2px; color: #f8fafc; }

  /* Section Headers */
  .sec-kicker {
    font-size: 12.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;
    color: var(--accent); margin-bottom: 10px;
  }
  .sec-title {
    margin: 0 0 12px; font-size: clamp(28px, 3.2vw, 38px);
    line-height: 1.2; letter-spacing: -0.025em; font-weight: 800; color: var(--text);
  }
  .sec-desc { margin: 0 0 36px; font-size: 16.5px; color: var(--text-2); max-width: 680px; }

  /* Two-Column Story Blocks */
  .split-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr); gap: 36px; align-items: center; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius); padding: 24px; box-shadow: var(--shadow);
  }

  /* Stackup Interactive Layers */
  .layer-list { display: flex; flex-direction: column; gap: 10px; }
  .layer-item {
    display: flex; align-items: center; justify-content: space-between; gap: 14px;
    padding: 14px 16px; border-radius: 13px; border: 1.5px solid var(--border);
    background: var(--surface); text-align: left; transition: all .16s;
  }
  .layer-item:hover { border-color: var(--accent); }
  .layer-item.active {
    border-color: var(--accent); background: rgba(8, 127, 140, 0.06);
    box-shadow: 0 6px 18px rgba(8, 127, 140, 0.09);
  }
  .layer-tag {
    font-family: var(--mono); font-size: 12px; font-weight: 700; padding: 4px 8px;
    border-radius: 7px; background: var(--surface-soft); color: var(--text);
  }
  .layer-item.active .layer-tag { background: var(--dark); color: var(--accent-bright); }
  .layer-vel { font-family: var(--num); font-weight: 700; font-size: 16px; color: var(--text); }
  .layer-sub { font-size: 13px; color: var(--muted); }
  .formula-box {
    margin-top: 16px; padding: 18px 20px; border-radius: 14px;
    background: var(--dark); color: #e2ecf5;
  }
  .formula-box .big { font-family: var(--num); font-size: 28px; font-weight: 800; color: var(--warn-bright); }

  /* Case 2 Eye & Termination Explorer */
  .ohm-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
  .ohm-btn {
    padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(148, 163, 184, 0.28);
    background: rgba(255, 255, 255, 0.05); color: #cbd5e1; font-family: var(--num);
    font-size: 14px; font-weight: 600; transition: all .15s;
  }
  .ohm-btn:hover { border-color: var(--accent-bright); color: #ffffff; }
  .ohm-btn.active { background: #0f3a47; border-color: var(--accent-bright); color: var(--accent-bright); }
  .ohm-btn.rec::after { content: " 推荐"; font-size: 11px; color: #6ee7b7; }
  .tradeoff-note {
    margin-top: 14px; padding: 12px 14px; border-radius: 11px; font-size: 13.5px;
    background: rgba(251, 191, 36, 0.11); border: 1px solid rgba(251, 191, 36, 0.3); color: #fde68a;
  }

  /* Case 4 Honest Boundary */
  .dark-band {
    background: linear-gradient(180deg, #0b1623 0%, #0e1c2c 100%);
    color: #eef5fb;
  }
  .dark-band .sec-title { color: #f8fafc; }
  .dark-band .sec-desc { color: #b6c6d8; }
  .dark-band .sec-kicker { color: var(--accent-bright); }
  .probe-pills { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
  .probe-pill {
    padding: 9px 15px; border-radius: 11px; border: 1px solid rgba(148, 163, 184, 0.26);
    background: rgba(255, 255, 255, 0.05); color: #dbe7f3; font-size: 13.5px; font-weight: 600;
  }
  .probe-pill.active {
    background: rgba(200, 58, 58, 0.24); border-color: #f87171; color: #fecaca;
  }

  /* 7-Board Gallery */
  .board-group-title {
    font-size: 14px; font-weight: 700; color: var(--muted);
    margin: 0 0 14px; display: flex; align-items: center; gap: 8px;
  }
  .boards-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(265px, 1fr));
    gap: 16px; margin-bottom: 30px;
  }
  .board-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
    padding: 20px; display: flex; flex-direction: column; justify-content: space-between;
    gap: 14px; transition: all .18s; box-shadow: 0 4px 14px rgba(15, 29, 44, 0.04);
  }
  .board-card:hover { border-color: var(--accent); transform: translateY(-3px); box-shadow: var(--shadow); }
  .board-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .board-tag {
    font-family: var(--mono); font-size: 11.5px; font-weight: 600;
    padding: 3px 8px; border-radius: 6px; background: var(--surface-soft); color: var(--text-2);
  }
  .pill-ok { font-size: 11.5px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(19, 128, 90, 0.11); color: var(--ok); }
  .pill-err { font-size: 11.5px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: rgba(200, 58, 58, 0.11); color: var(--err); }
  .pill-info { font-size: 11.5px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); }
  .board-card h3 { margin: 4px 0 4px; font-size: 17px; font-weight: 750; color: var(--text); }
  .board-card p { margin: 0; font-size: 13.5px; color: var(--text-2); line-height: 1.55; }
  .board-metric { font-family: var(--num); font-size: 21px; font-weight: 800; color: var(--text); }
  .board-link {
    display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 650; color: var(--accent);
  }

  /* Proof Wall */
  .proof-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 24px; }
  .proof-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 20px;
  }
  .proof-num { font-family: var(--num); font-size: 30px; font-weight: 800; color: var(--text); line-height: 1.15; }
  .proof-label { font-size: 14px; font-weight: 700; color: var(--text); margin: 8px 0 6px; }
  .proof-sub { font-size: 13px; color: var(--muted); line-height: 1.55; }

  .code-panel {
    background: var(--dark); color: #e2ecf5; border-radius: 16px; padding: 20px 22px;
    border: 1px solid rgba(94, 230, 210, 0.22); overflow-x: hidden; min-width: 0;
  }
  .code-head {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px;
    font-size: 13px; color: #94a3b8;
  }
  .copy-btn {
    padding: 5px 11px; border-radius: 8px; border: 1px solid rgba(94, 230, 210, 0.35);
    background: rgba(8, 127, 140, 0.22); color: #8cf1d5; font-size: 12.5px; font-weight: 600;
    white-space: nowrap; flex-shrink: 0;
  }
  pre {
    margin: 0; font-family: var(--mono); font-size: 13.2px; line-height: 1.72; color: #8cf1d5;
    white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
  }

  .hw-banner {
    position: relative; border-radius: 20px; overflow: hidden; margin-bottom: 30px;
    min-height: 220px; background: #070d14;
    border: 1px solid rgba(78, 230, 210, 0.24);
    box-shadow: var(--shadow-dark);
    display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); align-items: center;
  }
  .hw-banner-bg {
    position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 62% 52%;
    opacity: 0.72; pointer-events: none;
  }
  .hw-banner-scrim {
    position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(96deg, rgba(7, 13, 20, 0.96) 0%, rgba(7, 13, 20, 0.82) 52%, rgba(7, 13, 20, 0.22) 100%);
  }
  .hw-banner-body { position: relative; z-index: 1; padding: 28px 32px; color: #f8fafc; }
  .hw-banner-stats { display: flex; flex-wrap: wrap; gap: 18px 26px; margin-top: 14px; }
  .hw-stat-v { font-family: var(--num); font-size: 26px; font-weight: 800; color: #5ee6d2; line-height: 1.1; }
  .hw-stat-k { font-size: 12.5px; color: #b6c6d8; margin-top: 3px; }
  .hw-banner-note {
    position: relative; z-index: 1; align-self: end; justify-self: end;
    padding: 6px 12px; margin: 14px 16px; border-radius: 999px;
    background: rgba(7, 13, 20, 0.74); border: 1px solid rgba(148, 163, 184, 0.24);
    font-size: 11.5px; color: #94a3b8;
  }

  .scope-banner {
    margin-top: 22px; padding: 16px 20px; border-radius: 14px;
    background: #ffffff; border: 1px solid var(--border); font-size: 13.5px; color: var(--text-2);
  }
  .scope-banner b { color: var(--text); }

  footer {
    border-top: 1px solid var(--border); padding: 34px 0 48px;
    font-size: 13.5px; color: var(--muted);
  }
  .foot-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; }

  @media (max-width: 980px) {
    .hero-grid, .split-2, .hw-banner { grid-template-columns: 1fr; }
    .proof-grid { grid-template-columns: repeat(2, 1fr); }
    .nav-links { display: none; }
    .hw-banner-scrim { background: linear-gradient(180deg, rgba(7, 13, 20, 0.92) 0%, rgba(7, 13, 20, 0.76) 65%, rgba(7, 13, 20, 0.88) 100%); }
  }
  @media (max-width: 600px) {
    section { padding: 52px 0; }
    .wrap { padding: 0 16px; }
    .nav-inner { padding: 10px 14px; gap: 8px; }
    .brand { font-size: 15.5px; gap: 7px; }
    .brand-mark { width: 26px; height: 26px; }
    .brand-ver { font-size: 10.5px; padding: 1px 6px; }
    .nav-cta { padding: 7px 11px; font-size: 12.5px; }
    .mob-hide { display: none; }
    .hero { padding: 28px 0 44px; }
    .eyebrow { font-size: 11.5px; padding: 4px 10px; gap: 6px; line-height: 1.45; }
    .hero h1 { font-size: 28px; line-height: 1.24; }
    .hero-sub { font-size: 15px; }
    .hw-banner-body { padding: 20px; }
    .proof-grid, .stage-metrics { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>

<nav class="nav">
  <div class="nav-inner">
    <a class="brand" href="#">
      <span class="brand-mark">
        <svg width="20" height="20" viewBox="0 0 32 32" fill="none">
          <path d="M4 17h6a4 4 0 0 1 8 0a4 4 0 0 0 8 0h2" stroke="#4ee6d2" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="6" cy="17" r="2.6" fill="#4ee6d2"/>
          <circle cx="26" cy="17" r="2.6" fill="#a7afff"/>
        </svg>
      </span>
      DDR-TunePro
      <span class="brand-ver">v1.2.1</span>
    </a>
    <div class="nav-links">
      <a href="#trap">等长陷阱</a>
      <a href="#eye">端接眼图</a>
      <a href="#safety">物理底线</a>
      <a href="#boards">7 块实板</a>
      <a href="#proof">独立复证</a>
    </div>
    <a class="nav-cta" href="https://github.com/ljing831831/DDR-TunePro" target="_blank" rel="noopener">
      GitHub <span class="mob-hide">开源仓库 </span>↗
    </a>
  </div>
</nav>

<!-- HERO -->
<header class="hero">
  <div class="wrap">
    <div class="hero-grid">
      <div>
        <div class="eyebrow"><span class="eyebrow-dot"></span><span>#嘉立创EDA AI生态热身赛 · 工具生态 · <span style="white-space:nowrap">MIT 开源</span></span></div>
        <h1>等长，<span class="hl">不等于等时。</span><br/>给 DDR 按皮秒<span style="white-space:nowrap">绕圆弧。</span></h1>
        <p class="hero-sub">
          两条 2D 平面长度一模一样（<b>45.72 mm</b>）的 LPDDR4 走线，DRC 零报错，信号到达却相差 <b>49.26 ps</b>。DDR-TunePro 直连嘉立创 EDA 专业版 <code>.eprj3</code> 工程，按物理飞行时间自动合成避障 C¹ 圆弧，并经原生重开复验。
        </p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#boards">在线体验 7 块实板 ↓</a>
          <button class="btn btn-cmd" id="btn-hero-copy" title="点击复制命令">node tools/demo.mjs</button>
        </div>
        <div class="proof-strip">
          <span><i class="dot-ok"></i><b>44/44</b> 自动化测试</span>
          <span><i class="dot-ok"></i><b>4/4</b> 嘉立创原生 DRC=0</span>
          <span><i class="dot-ok"></i><b>0.1 ps</b> ngspice 跨层复证</span>
          <span><i class="dot-ok"></i><b>7/7</b> 跨平台 + SPICE CI</span>
        </div>
      </div>

      <!-- LIVE 60FPS INTERACTIVE HERO INSTRUMENT -->
      <div class="stage" id="hero-stage">
        <div class="stage-top">
          <div class="seg" role="tablist" aria-label="切换优化前后">
            <button id="hero-mode-before" class="active is-warn" data-mode="before">优化前 · 差 49.26 ps</button>
            <button id="hero-mode-after" data-mode="after">应用 C¹ 圆弧调优 · 0.00 ps</button>
          </div>
          <span class="stage-badge warn" id="hero-badge">超出 10 ps 限值</span>
        </div>
        <div class="canvas-box">
          <canvas id="hero-canvas" width="660" height="316" aria-label="信号传播实时对比画布"></canvas>
        </div>
        <div class="stage-controls">
          <button class="play-btn" id="hero-play">❚❚ 暂停</button>
          <input class="stage-slider" id="hero-slider" type="range" min="0" max="320.08" step="0.01" value="0" aria-label="飞行时间进度条" />
          <span class="stage-clock" id="hero-clock">0.00 ps</span>
        </div>
        <div class="stage-metrics">
          <div class="sm-card">
            <div class="sm-k">DQ0 2D 平面长度</div>
            <div class="sm-v" id="hero-m-len">45.72 mm</div>
          </div>
          <div class="sm-card">
            <div class="sm-k">组内计算飞行时差</div>
            <div class="sm-v" id="hero-m-skew" style="color:#fbbf24">49.26 ps</div>
          </div>
          <div class="sm-card">
            <div class="sm-k">未改图元双 SHA-256</div>
            <div class="sm-v" style="color:#6ee7b7">54 / 54 一致</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</header>

<!-- SECTION 1: CROSS-LAYER TRAP -->
<section id="trap">
  <div class="wrap">
    <div class="sec-kicker">01 · 跨层速度陷阱</div>
    <h2 class="sec-title">长度差 0.00 mm。信号晚到 49.26 ps。</h2>
    <p class="sec-desc">
      在嘉立创标准 6 层板（<code>JLC06161H-3313</code>）上，外层微带线一面是空气，内层带状线上下全被 FR-4 介质包裹。电磁波在两层里的传播速度差了近 19%，只看毫米长度必然漏掉这颗雷。
    </p>
    <div class="split-2">
      <div class="layer-list" id="layer-list">
        <button class="layer-item active" data-layer="l1">
          <div>
            <span class="layer-tag">L1 · 外层微带线 (DQ0)</span>
            <div class="layer-sub" style="margin-top:6px">空气 + 阻焊 + FR-4 混合介质，有效介电常数低</div>
          </div>
          <div style="text-align:right">
            <div class="layer-vel">173.4 mm/ns</div>
            <div class="layer-sub">约 5.77 ps/mm</div>
          </div>
        </button>
        <button class="layer-item" data-layer="l3">
          <div>
            <span class="layer-tag">L3 · 内层带状线 (DM0)</span>
            <div class="layer-sub" style="margin-top:6px">上下全由高 εr 介质包裹，传播速度明显更慢</div>
          </div>
          <div style="text-align:right">
            <div class="layer-vel">145.6 mm/ns</div>
            <div class="layer-sub">约 6.87 ps/mm</div>
          </div>
        </button>
        <button class="layer-item" data-layer="via">
          <div>
            <span class="layer-tag">Z 向过孔 × 2 (换层垂直路径)</span>
            <div class="layer-sub" style="margin-top:6px">含垂直穿透长度、过孔 π 模型与 λ/4 残桩谐振校验</div>
          </div>
          <div style="text-align:right">
            <div class="layer-vel">+10.2 ps</div>
            <div class="layer-sub">含 1.38 mm 垂直穿透</div>
          </div>
        </button>
      </div>

      <div class="card">
        <div style="font-size:13px;font-weight:700;color:var(--muted);margin-bottom:10px">Case 3（LPDDR4-3200）实算分解</div>
        <canvas id="stackup-canvas" width="540" height="232" style="width:100%;height:auto;border-radius:12px;background:#0b1623;display:block"></canvas>
        <div class="formula-box">
          <div style="font-size:13px;color:#94a3b8;margin-bottom:4px">两条 45.72 mm 走线的真实到达时间差</div>
          <div class="big">320.08 ps − 270.82 ps = 49.26 ps</div>
          <div style="font-size:13px;color:#cbd5e1;margin-top:6px">
            DDR-TunePro 主动将外层快线延长 <b style="color:#5ee6d2">+8.32 mm</b>（4 组 C¹ 相切圆弧，间距 ≥ 3W），将组内飞行时差收敛至 <b style="color:#6ee7b7">0.00 ps</b>。
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- SECTION 2: EYE DIAGRAM & TERMINATION -->
<section id="eye" style="background:#ffffff;border-top:1px solid var(--border);border-bottom:1px solid var(--border)">
  <div class="wrap">
    <div class="sec-kicker">02 · 端接权衡与交互眼图</div>
    <h2 class="sec-title">端接不是拍脑袋。过冲与眼高同时摊开看。</h2>
    <p class="sec-desc">
      在 DDR3 T 型分支工程（Case 2 · <code>A0 → U3</code>）上，点击不同串联电阻阻值，实时观察 PRBS-7 眼图波形变化与 <code>ngspice-47</code> 评分对照——不仅展示过冲清零，也诚实标出眼高下降 21.5% 的工程代价。
    </p>
    <div class="stage">
      <div class="stage-top">
        <div class="ohm-row" id="ohm-row" style="margin-bottom:0">
          <button class="ohm-btn" data-ohm="0">0 Ω</button>
          <button class="ohm-btn" data-ohm="10">10 Ω</button>
          <button class="ohm-btn" data-ohm="15">15 Ω</button>
          <button class="ohm-btn active rec" data-ohm="22">22 Ω</button>
          <button class="ohm-btn" data-ohm="33">33 Ω</button>
          <button class="ohm-btn" data-ohm="47">47 Ω</button>
        </div>
        <div class="seg">
          <button id="eye-mode-raw" class="active" data-eyemode="raw">原走线扫参</button>
          <button id="eye-mode-joint" data-eyemode="joint">改线 + 22 Ω 联合优化</button>
        </div>
      </div>
      <div class="canvas-box">
        <canvas id="eye-canvas" width="1120" height="330" aria-label="PRBS-7 眼图与端接评分对比"></canvas>
      </div>
      <div class="stage-metrics">
        <div class="sm-card">
          <div class="sm-k">反射过冲 (Overshoot)</div>
          <div class="sm-v" id="eye-m-os" style="color:#5ee6d2">5.7%</div>
        </div>
        <div class="sm-card">
          <div class="sm-k">接收端眼高 (Eye Height)</div>
          <div class="sm-v" id="eye-m-eh">1217.4 mV</div>
        </div>
        <div class="sm-card">
          <div class="sm-k">ABCD vs ngspice 综合评分</div>
          <div class="sm-v" id="eye-m-score" style="color:#6ee7b7">97.9 / 98.0</div>
        </div>
      </div>
      <div class="tradeoff-note" id="eye-note">
        当前基于原始走线扫参（Spearman 排序一致性 ρ = 1.000）：0 Ω 反射过冲高达 39.6%，加入 22 Ω 后过冲降至 5.7%；切换到「改线 + 22 Ω 联合优化」后过冲归零（0%），同时如实提示眼高由 1324.8 mV 降至 1039.6 mV（−21.5%）。
      </div>
    </div>
  </div>
</section>

<!-- SECTION 3: HONEST PHYSICAL BOUNDARY -->
<section id="safety" class="dark-band">
  <div class="wrap">
    <div class="sec-kicker">03 · 物理底线与安全门禁</div>
    <h2 class="sec-title">空间不够。绝不乱绕。绝不伪造通过。</h2>
    <p class="sec-desc">
      面对刻意构造的跨分割 + 拥挤走廊对抗工程（Case 4 · DDR4-2400），程序通过 Minimax 策略把偏斜降幅压到 48.91%，同时直接拦截会碰撞邻线的绕线请求、零违例铜皮发射，并诚实标红超限。
    </p>
    <div class="probe-pills" id="safety-pills">
      <button class="probe-pill active" data-probe="dq1">定位受阻网络 DQ1</button>
      <button class="probe-pill" data-probe="dq2">定位受阻网络 DQ2</button>
      <button class="probe-pill" data-probe="split">高亮 5 条跨分割网</button>
      <button class="probe-pill" data-probe="guard">原地覆写安全拦截</button>
    </div>
    <div class="split-2">
      <div class="canvas-box" style="padding:10px;background:#071019">
        <canvas id="safety-canvas" width="560" height="300" aria-label="Case 4 冲突走廊与拦截示意"></canvas>
      </div>
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="sm-card" style="padding:18px 20px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px">
            <b style="font-size:16px" id="safety-title">DQ1 · 邻线间距碰撞冲突（已拦截）</b>
            <span class="stage-badge err" id="safety-badge">维持 FAIL</span>
          </div>
          <p style="margin:0;font-size:14.5px;color:#cbd5e1;line-height:1.65" id="safety-desc">
            目标走廊两侧间距不足以容纳 R ≥ 2W 且 ≥ 3W 边到边间距的圆弧蛇形线。程序已拒绝发射任何违例铜皮，建议将相邻走线外推 ≥ 35 mil 后重新执行调优。
          </p>
        </div>
        <div class="stage-metrics" style="margin-top:0">
          <div class="sm-card">
            <div class="sm-k">偏斜降幅 (Minimax)</div>
            <div class="sm-v" style="color:#5ee6d2">30.77 → 15.72 ps</div>
          </div>
          <div class="sm-card">
            <div class="sm-k">JEDEC 限值核验</div>
            <div class="sm-v" style="color:#f87171">超 12 ps (+3.72)</div>
          </div>
          <div class="sm-card">
            <div class="sm-k">违例铜皮发射</div>
            <div class="sm-v" style="color:#6ee7b7">0 段 · 零短路</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<!-- SECTION 4: LIVE 7-BOARD GALLERY -->
<section id="boards">
  <div class="wrap">
    <div class="sec-kicker">04 · 免安装在线体验</div>
    <h2 class="sec-title">点开即玩：7 块实板的真实交互报告</h2>
    <p class="sec-desc">
      以下 7 份均为 DDR-TunePro 实际生成的完整离线单文件 HTML 报告（含缩放 PCB 画布、信号动画、眼图扫参、5 工艺角敏感性与全网审计表），直接点击即可在浏览器操作。
    </p>

    <div class="hw-banner">
      <img class="hw-banner-bg" src="./assets/pcb-3d-concept.jpg" alt="DDR-TunePro 高速 DDR 多层电路板概念 3D 视觉" loading="eager" />
      <div class="hw-banner-scrim"></div>
      <div class="hw-banner-body">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#5ee6d2;margin-bottom:6px">REAL .EPCB2 GEOMETRY PARSING</div>
        <div style="font-size:24px;font-weight:800;line-height:1.25">4 套原生基准 + 3 块真实开源高速板，全部可在线交互</div>
        <div class="hw-banner-stats">
          <div><div class="hw-stat-v">19,487</div><div class="hw-stat-k">单板最高实测走线数 (ButterStick 8L)</div></div>
          <div><div class="hw-stat-v">140 网</div><div class="hw-stat-k">第三方开源板盲测提取 · 0 断路</div></div>
          <div><div class="hw-stat-v">2.96×10⁻⁸</div><div class="hw-stat-k">相对 KiCad 长度最大差 (mm)</div></div>
        </div>
      </div>
      <div class="hw-banner-note">概念 3D 渲染视觉 · 下方 7 份均为真实解析交互报告</div>
    </div>

    <div class="board-group-title">一、4 套原生 <code>.eprj3</code> 基准工程（本机嘉立创 EDA 无头重开 4/4 DRC=0）</div>
    <div class="boards-grid">
      <a class="board-card" href="./reports/case3.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">Case 3 · LPDDR4-3200</span><span class="pill-ok">时序通过</span></div>
          <h3>等长不同步（跨层陷阱）</h3>
          <p>2D 平面差 0.00 mm，实算飞行时差 49.26 ps；主动延长外层快线 8.32 mm 后归零。</p>
        </div>
        <div>
          <div class="board-metric">49.26 → 0.00 ps</div>
          <div class="board-link" style="margin-top:8px">打开完整交互报告 ↗</div>
        </div>
      </a>
      <a class="board-card" href="./reports/case2.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">Case 2 · DDR3L-1600</span><span class="pill-ok">时序通过</span></div>
          <h3>T 型分支与串联端接</h3>
          <p>不对称分支 133.7 ps 清零，自动扫参推荐 22 Ω 并修补原理图电阻，联合优化过冲归零。</p>
        </div>
        <div>
          <div class="board-metric">过冲 39.6% → 0%</div>
          <div class="board-link" style="margin-top:8px">打开完整交互报告 ↗</div>
        </div>
      </a>
      <a class="board-card" href="./reports/case1.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">Case 1 · DDR3L-1600</span><span class="pill-ok">时序通过</span></div>
          <h3>6 层板 Fly-by 多组收敛</h3>
          <p>差分对内 47.17 ps、字节组 69.42 ps、地址时钟 47.87 ps 全部收敛至 0.00 ps。</p>
        </div>
        <div>
          <div class="board-metric">69.42 → 0.00 ps</div>
          <div class="board-link" style="margin-top:8px">打开完整交互报告 ↗</div>
        </div>
      </a>
      <a class="board-card" href="./reports/case4.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">Case 4 · DDR4-2400</span><span class="pill-err">诚实超限</span></div>
          <h3>跨分割与拥挤走廊对抗</h3>
          <p>检出 5 条跨分割网、拦截 2 条碰线走廊，偏斜降低 48.91% 并诚实维持红标超限。</p>
        </div>
        <div>
          <div class="board-metric">30.77 → 15.72 ps</div>
          <div class="board-link" style="margin-top:8px">打开完整交互报告 ↗</div>
        </div>
      </a>
    </div>

    <div class="board-group-title">二、3 块第三方真实开源 DDR 硬件板（盲测提取 140 网、0 断路；只读审计，不宣称第三方零 DRC）</div>
    <div class="boards-grid" style="margin-bottom:0">
      <a class="board-card" href="./reports/orangecrab.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">CERN OHL v1.2 · 6 层</span><span class="pill-info">50 网提取</span></div>
          <h3>OrangeCrab r0.2.1</h3>
          <p>Lattice ECP5-25F + DDR3L x16，7,298 走线，50 网长度相对 KiCad 最大差 2.96×10⁻⁸ mm。</p>
        </div>
        <div class="board-link">打开真实板审计报告 ↗</div>
      </a>
      <a class="board-card" href="./reports/antmicro.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">Apache-2.0 · 6 层</span><span class="pill-info">35 网提取</span></div>
          <h3>Antmicro LPDDR4 Testbed</h3>
          <p>200-ball WFBGA + SO-DIMM 连接器，5/5 文件严格格式 0 错，字节组偏斜 0.96 ps。</p>
        </div>
        <div class="board-link">打开真实板审计报告 ↗</div>
      </a>
      <a class="board-card" href="./reports/butterstick.html" target="_blank" rel="noopener">
        <div>
          <div class="board-top"><span class="board-tag">CERN OHL-S v2 · 8 层</span><span class="pill-info">55 网提取</span></div>
          <h3>ButterStick r1.0</h3>
          <p>双颗粒 DDR3L（19,487 走线 / 1,163 过孔），45 条双颗粒 Fly-by + 10 条点对点零断路。</p>
        </div>
        <div class="board-link">打开真实板审计报告 ↗</div>
      </a>
    </div>
  </div>
</section>

<!-- SECTION 5: VERIFICATION WALL & QUICK START -->
<section id="proof" style="background:#ffffff;border-top:1px solid var(--border)">
  <div class="wrap">
    <div class="sec-kicker">05 · 独立复证与本地一键复现</div>
    <h2 class="sec-title">每个数字都可复跑，每条边界都写清楚。</h2>
    <div class="proof-grid">
      <div class="proof-card">
        <div class="proof-num" style="color:var(--ok)">4 / 4</div>
        <div class="proof-label">嘉立创 EDA 原生重开</div>
        <div class="proof-sub">4 套原生基准本机实测 format validate 0 错、铺铜全重建、DRC = 0、飞线 = 0。</div>
      </div>
      <div class="proof-card">
        <div class="proof-num" style="color:var(--accent)">0.1 ps</div>
        <div class="proof-label">ngspice-47 跨层复证差</div>
        <div class="proof-sub">统一参数下阶跃 t50 为 ${trapAbcd} vs ${trapSpice} ps；7 通道无损核最大差 ${tierAMax} ps，端接排序 ρ = 1.000（存档 ${ngDate}）。</div>
      </div>
      <div class="proof-card">
        <div class="proof-num">7 / 7</div>
        <div class="proof-label">跨平台 + 实时 SPICE CI</div>
        <div class="proof-sub">GitHub Actions 覆盖 Win/Ubuntu × Node 20/22/24，Ubuntu 任务实时安装 ngspice 跑 44/44 零跳过。</div>
      </div>
      <div class="proof-card">
        <div class="proof-num">48 / 48</div>
        <div class="proof-label">Chrome 端到端 + 15 探针</div>
        <div class="proof-sub">覆盖 15 组验证异常探针（空记录、冲突、跨批次、未知状态），绝不误亮绿灯。</div>
      </div>
    </div>

    <div class="split-2" style="align-items:stretch">
      <div class="code-panel">
        <div class="code-head">
          <span>本地一行命令启动交互工作台（仅需 Node.js ≥ 20，零依赖）</span>
          <button class="copy-btn" data-copy="git clone https://github.com/ljing831831/DDR-TunePro.git&#10;cd DDR-TunePro&#10;node tools/demo.mjs">复制命令</button>
        </div>
        <pre>git clone https://github.com/ljing831831/DDR-TunePro.git
cd DDR-TunePro
node tools/demo.mjs

# 对单个工程生成独立优化副本（原工程 100% 不变）：
node bin/ddr-tunepro.mjs tune \\
  examples/case3_lpddr4_crosslayer_trap --out ./out/case3</pre>
      </div>

      <div class="code-panel">
        <div class="code-head">
          <span>零依赖 stdio MCP Server（接入任意 AI Agent / 大模型）</span>
          <button class="copy-btn" data-copy='{"mcpServers":{"ddr-tunepro":{"command":"node","args":["<DDR-TunePro路径>/bin/ddr-tunepro.mjs","mcp"]}}}'>复制配置</button>
        </div>
        <pre>{
  "mcpServers": {
    "ddr-tunepro": {
      "command": "node",
      "args": ["&lt;DDR-TunePro路径&gt;/bin/ddr-tunepro.mjs", "mcp"]
    }
  }
}</pre>
      </div>
    </div>

    <div class="scope-banner">
      <b>诚实范围与局限说明：</b>
      ① 内置电磁引擎为频域解析线性传输线模型（微带/带状线 + 过孔 π 模型 + ABCD 树），用于板级快速闭环预审，未导入非线性 IBIS 模型，亦不等价于 3D 全波电磁仿真或实物示波器测量；
      ② 3 块外部真实开源板由 KiCad 工程转换而来，目前仅作为只读分析、格式修复与零新增试调样本，尚无第三方板 0-DRC 签核结论；
      ③ 多模型 MCP 同题评测已完成本地协议与反幻觉门禁验证，云端商业模型对比待配置个人 API Key 后实测归档。
    </div>
  </div>
</section>

<footer>
  <div class="wrap foot-row">
    <div><b>DDR-TunePro</b> · #嘉立创EDA AI生态热身赛 · MIT License</div>
    <div style="display:flex;gap:18px;flex-wrap:wrap">
      <a href="https://github.com/ljing831831/DDR-TunePro" target="_blank" rel="noopener">GitHub 源码</a>
      <a href="https://github.com/ljing831831/DDR-TunePro/blob/main/ACCEPTANCE.md" target="_blank" rel="noopener">目标验收表</a>
      <a href="https://github.com/ljing831831/DDR-TunePro/blob/main/docs/MODEL_COMPAT.md" target="_blank" rel="noopener">多模型与 MCP</a>
      <a href="https://github.com/ljing831831/DDR-TunePro/actions" target="_blank" rel="noopener">GitHub Actions CI</a>
    </div>
  </div>
</footer>

<script>
(() => {
  // ===== Copy buttons =====
  const heroCopyBtn = document.getElementById('btn-hero-copy');
  heroCopyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText('node tools/demo.mjs'); } catch {}
    const orig = heroCopyBtn.textContent;
    heroCopyBtn.textContent = '已复制：node tools/demo.mjs';
    setTimeout(() => { heroCopyBtn.textContent = orig; }, 1600);
  });
  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(btn.dataset.copy || ''); } catch {}
      const orig = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(() => { btn.textContent = orig; }, 1500);
    });
  });

  // ===== 1. LIVE 60FPS HERO DUAL-TRACE RACE INSTRUMENT =====
  const hc = document.getElementById('hero-canvas');
  const hctx = hc.getContext('2d');
  const heroSlider = document.getElementById('hero-slider');
  const heroClock = document.getElementById('hero-clock');
  const heroPlayBtn = document.getElementById('hero-play');
  const heroBadge = document.getElementById('hero-badge');
  const heroMLen = document.getElementById('hero-m-len');
  const heroMSkew = document.getElementById('hero-m-skew');

  const H_END = 320.08;
  const H_FAST = 270.82;
  const heroState = {
    mode: 'before',
    morph: 0,       // 0 = straight, 1 = C1 meander grown
    targetMorph: 0,
    at: 0,
    playing: true,
    holdLeft: 0,
    heldOnce: false,
    lastTs: performance.now()
  };

  function buildDq0Points(morph) {
    const pts = [];
    const x0 = 104, x1 = 548, yBase = 102;
    const lobeStart = 216, lobeCount = 4, pitch = 52;
    const amp = 32 * morph;
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = x0 + (x1 - x0) * u;
      let y = yBase;
      if (amp > 0.2 && x >= lobeStart && x <= lobeStart + lobeCount * pitch) {
        const local = (x - lobeStart) / pitch;
        const phase = local * Math.PI * 2;
        const env = Math.sin(Math.min(1, Math.max(0, (x - lobeStart) / 14)) * Math.PI / 2) *
                    Math.sin(Math.min(1, Math.max(0, (lobeStart + lobeCount * pitch - x) / 14)) * Math.PI / 2);
        y = yBase - Math.sin(phase) * amp * env;
      }
      pts.push([x, y]);
    }
    return pts;
  }

  function pointAlong(pts, frac) {
    const clamped = Math.max(0, Math.min(1, frac));
    let total = 0;
    const lens = [0];
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      lens.push(total);
    }
    const target = total * clamped;
    for (let i = 1; i < lens.length; i++) {
      if (lens[i] >= target) {
        const seg = Math.max(1e-6, lens[i] - lens[i - 1]);
        const r = (target - lens[i - 1]) / seg;
        return [
          pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * r,
          pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * r
        ];
      }
    }
    return pts[pts.length - 1];
  }

  function drawHeroFrame() {
    const W = hc.width, H = hc.height;
    hctx.clearRect(0, 0, W, H);
    hctx.fillStyle = '#07111c';
    hctx.fillRect(0, 0, W, H);

    // Subtle board grid
    hctx.strokeStyle = 'rgba(148,163,184,0.08)';
    hctx.lineWidth = 1;
    for (let x = 20; x < W; x += 40) { hctx.beginPath(); hctx.moveTo(x, 0); hctx.lineTo(x, H); hctx.stroke(); }
    for (let y = 20; y < H; y += 40) { hctx.beginPath(); hctx.moveTo(0, y); hctx.lineTo(W, y); hctx.stroke(); }

    const x0 = 104, x1 = 548, y1 = 102, y2 = 224;
    const dqPts = buildDq0Points(heroState.morph);
    const dqTotalPs = H_FAST + (H_END - H_FAST) * heroState.morph;
    const dmTotalPs = H_END;

    // Finish line
    hctx.save();
    hctx.setLineDash([4, 4]);
    hctx.strokeStyle = 'rgba(148,163,184,0.34)';
    hctx.beginPath(); hctx.moveTo(x1, 40); hctx.lineTo(x1, 272); hctx.stroke();
    hctx.restore();
    hctx.fillStyle = '#8aa1b8';
    hctx.font = '600 11.5px "Noto Sans SC", sans-serif';
    hctx.fillText('接收端 U2', x1 - 24, 30);

    // DQ0 ghost original line when morphed
    if (heroState.morph > 0.05) {
      hctx.save();
      hctx.setLineDash([5, 5]);
      hctx.strokeStyle = 'rgba(94,230,210,0.22)';
      hctx.lineWidth = 2;
      hctx.beginPath(); hctx.moveTo(x0, y1); hctx.lineTo(x1, y1); hctx.stroke();
      hctx.restore();
    }

    // DQ0 trace
    hctx.strokeStyle = '#4ee6d2';
    hctx.lineWidth = 4.5;
    hctx.lineCap = 'round';
    hctx.lineJoin = 'round';
    hctx.beginPath();
    dqPts.forEach(([x, y], i) => { if (i === 0) hctx.moveTo(x, y); else hctx.lineTo(x, y); });
    hctx.stroke();

    // DM0 trace (inner layer + 2 vias)
    hctx.strokeStyle = '#a7afff';
    hctx.lineWidth = 4.5;
    hctx.beginPath(); hctx.moveTo(x0, y2); hctx.lineTo(x1, y2); hctx.stroke();
    for (const vx of [164, 492]) {
      hctx.beginPath(); hctx.arc(vx, y2, 7.5, 0, Math.PI * 2);
      hctx.fillStyle = '#07111c'; hctx.fill();
      hctx.lineWidth = 2.6; hctx.strokeStyle = '#a7afff'; hctx.stroke();
    }

    // Pads
    for (const [y, col] of [[y1, '#4ee6d2'], [y2, '#a7afff']]) {
      hctx.fillStyle = col;
      hctx.fillRect(x0 - 6, y - 6, 12, 12);
      hctx.fillRect(x1 - 6, y - 6, 12, 12);
    }

    // Labels
    hctx.fillStyle = '#4ee6d2';
    hctx.font = '700 16px "Inter", sans-serif';
    hctx.fillText('DQ0', 22, y1 - 2);
    hctx.fillStyle = '#8aa1b8';
    hctx.font = '500 12px "Noto Sans SC", sans-serif';
    hctx.fillText(heroState.morph > 0.5 ? '外层 +8.32 mm' : '外层 45.72 mm', 22, y1 + 17);

    hctx.fillStyle = '#a7afff';
    hctx.font = '700 16px "Inter", sans-serif';
    hctx.fillText('DM0', 22, y2 - 2);
    hctx.fillStyle = '#8aa1b8';
    hctx.font = '500 12px "Noto Sans SC", sans-serif';
    hctx.fillText('内层 45.72 mm', 22, y2 + 17);

    // Pulses
    const fDq = Math.min(1, heroState.at / dqTotalPs);
    const fDm = Math.min(1, heroState.at / dmTotalPs);
    const pDq = pointAlong(dqPts, fDq);
    const pDm = [x0 + (x1 - x0) * fDm, y2];

    const drawPulse = (px, py, col) => {
      const g = hctx.createRadialGradient(px, py, 2, px, py, 20);
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      hctx.fillStyle = g;
      hctx.beginPath(); hctx.arc(px, py, 20, 0, Math.PI * 2); hctx.fill();
      hctx.beginPath(); hctx.arc(px, py, 7.5, 0, Math.PI * 2);
      hctx.fillStyle = col; hctx.fill();
      hctx.lineWidth = 2.4; hctx.strokeStyle = '#ffffff'; hctx.stroke();
    };
    drawPulse(pDq[0], pDq[1], '#4ee6d2');
    drawPulse(pDm[0], pDm[1], '#a7afff');

    // Right-side arrival readouts
    hctx.font = '700 15px "Inter", monospace';
    hctx.fillStyle = '#4ee6d2';
    hctx.fillText(dqTotalPs.toFixed(2) + ' ps', x1 + 14, y1 + 5);
    hctx.fillStyle = '#a7afff';
    hctx.fillText(dmTotalPs.toFixed(2) + ' ps', x1 + 14, y2 + 5);

    // Gap bracket in before mode when DQ0 arrives
    if (heroState.morph < 0.25 && heroState.at >= H_FAST - 1) {
      const lagX = x0 + (x1 - x0) * (H_FAST / H_END);
      hctx.save();
      hctx.setLineDash([5, 4]);
      hctx.strokeStyle = '#fbbf24';
      hctx.lineWidth = 2;
      hctx.beginPath(); hctx.moveTo(lagX, y2 - 22); hctx.lineTo(x1, y2 - 22); hctx.stroke();
      hctx.restore();
      hctx.fillStyle = 'rgba(180, 83, 9, 0.35)';
      hctx.fillRect(lagX - 8, y2 - 54, 118, 25);
      hctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      hctx.strokeRect(lagX - 8, y2 - 54, 118, 25);
      hctx.fillStyle = '#fde68a';
      hctx.font = '700 13px "Inter", "Noto Sans SC", sans-serif';
      hctx.fillText('晚到 49.26 ps', lagX + 2, y2 - 37);
    } else if (heroState.morph > 0.8 && heroState.at >= H_END - 1) {
      hctx.fillStyle = 'rgba(19, 128, 90, 0.32)';
      hctx.fillRect(x1 - 156, 148, 146, 28);
      hctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
      hctx.strokeRect(x1 - 156, 148, 146, 28);
      hctx.fillStyle = '#6ee7b7';
      hctx.font = '700 13px "Inter", "Noto Sans SC", sans-serif';
      hctx.fillText('同步抵达 · 差 0.00 ps', x1 - 147, 167);
    }
  }

  function setHeroMode(mode) {
    heroState.mode = mode;
    heroState.targetMorph = mode === 'after' ? 1 : 0;
    heroState.at = 0;
    heroState.heldOnce = false;
    heroState.holdLeft = 0;
    heroState.playing = true;
    heroPlayBtn.textContent = '❚❚ 暂停';
    document.getElementById('hero-mode-before').classList.toggle('active', mode === 'before');
    document.getElementById('hero-mode-after').classList.toggle('active', mode === 'after');
    if (mode === 'after') {
      heroBadge.className = 'stage-badge ok';
      heroBadge.textContent = '符合 10 ps 限值 · 原生 DRC=0';
      heroMLen.textContent = '54.04 mm (+8.32)';
      heroMSkew.textContent = '0.00 ps';
      heroMSkew.style.color = '#6ee7b7';
    } else {
      heroBadge.className = 'stage-badge warn';
      heroBadge.textContent = '超出 10 ps 限值';
      heroMLen.textContent = '45.72 mm';
      heroMSkew.textContent = '49.26 ps';
      heroMSkew.style.color = '#fbbf24';
    }
  }
  document.getElementById('hero-mode-before').addEventListener('click', () => setHeroMode('before'));
  document.getElementById('hero-mode-after').addEventListener('click', () => setHeroMode('after'));
  heroPlayBtn.addEventListener('click', () => {
    heroState.playing = !heroState.playing;
    if (heroState.playing && heroState.at >= H_END) { heroState.at = 0; heroState.heldOnce = false; }
    heroPlayBtn.textContent = heroState.playing ? '❚❚ 暂停' : '▶ 播放';
  });
  heroSlider.addEventListener('input', () => {
    heroState.playing = false;
    heroPlayBtn.textContent = '▶ 播放';
    heroState.at = Number(heroSlider.value);
    heroClock.textContent = heroState.at.toFixed(2) + ' ps';
  });

  function tickHero(now) {
    const dt = Math.min(0.05, (now - heroState.lastTs) / 1000);
    heroState.lastTs = now;
    heroState.morph += (heroState.targetMorph - heroState.morph) * Math.min(1, dt * 7);
    if (Math.abs(heroState.targetMorph - heroState.morph) < 0.002) heroState.morph = heroState.targetMorph;

    if (heroState.playing) {
      if (heroState.holdLeft > 0) {
        heroState.holdLeft -= dt;
      } else {
        const nextAt = heroState.at + dt * 115;
        if (heroState.mode === 'before' && !heroState.heldOnce && heroState.at < H_FAST && nextAt >= H_FAST) {
          heroState.at = H_FAST;
          heroState.heldOnce = true;
          heroState.holdLeft = 1.4;
        } else if (nextAt >= H_END) {
          heroState.at = H_END;
          heroState.holdLeft = 1.5;
          setTimeout(() => {
            if (heroState.playing && heroState.at >= H_END) {
              heroState.at = 0;
              heroState.heldOnce = false;
            }
          }, 1450);
        } else {
          heroState.at = nextAt;
        }
        heroSlider.value = heroState.at.toFixed(2);
        heroClock.textContent = heroState.at.toFixed(2) + ' ps';
      }
    }
    drawHeroFrame();
    requestAnimationFrame(tickHero);
  }
  requestAnimationFrame(tickHero);

  // ===== 2. STACKUP CROSS-SECTION CANVAS =====
  const sc = document.getElementById('stackup-canvas');
  const sctx = sc.getContext('2d');
  let activeLayer = 'l1';
  function drawStackup() {
    const W = sc.width, H = sc.height;
    sctx.fillStyle = '#0b1623';
    sctx.fillRect(0, 0, W, H);
    const layers = [
      { id: 'l1', y: 30, h: 20, label: 'L1 Top (微带线 DQ0)', col: '#4ee6d2', meta: '173.4 mm/ns · ε_eff ≈ 2.99' },
      { id: 'l2', y: 66, h: 16, label: 'L2 GND 参考平面', col: '#475569', meta: '完整回流地层' },
      { id: 'l3', y: 100, h: 20, label: 'L3 Inner1 (带状线 DM0)', col: '#a7afff', meta: '145.6 mm/ns · ε_eff ≈ 4.24' },
      { id: 'l4', y: 136, h: 16, label: 'L4 PWR / GND 平面', col: '#475569', meta: '双参考面屏蔽' },
      { id: 'l5', y: 170, h: 14, label: 'L5 Inner2 信号层', col: '#334155', meta: '内层带状线' },
      { id: 'l6', y: 198, h: 14, label: 'L6 Bottom 信号层', col: '#334155', meta: '底层微带线' }
    ];
    for (const l of layers) {
      const hi = activeLayer === l.id;
      sctx.fillStyle = hi ? 'rgba(94,230,210,0.16)' : 'rgba(148,163,184,0.06)';
      sctx.fillRect(20, l.y - 3, W - 40, l.h + 6);
      sctx.fillStyle = l.col;
      sctx.globalAlpha = hi ? 1 : 0.45;
      sctx.fillRect(28, l.y, 196, l.h);
      sctx.globalAlpha = 1;
      sctx.fillStyle = hi ? '#f8fafc' : '#94a3b8';
      sctx.font = (hi ? '700 ' : '500 ') + '12.5px "Noto Sans SC", sans-serif';
      sctx.fillText(l.label, 240, l.y + 14);
      sctx.fillStyle = hi ? '#5ee6d2' : '#64748b';
      sctx.font = '500 11.5px "Inter", monospace';
      sctx.fillText(l.meta, 405, l.y + 14);
    }
    // Via column highlight
    const viaHi = activeLayer === 'via';
    sctx.fillStyle = viaHi ? '#fbbf24' : 'rgba(167,175,255,0.45)';
    sctx.fillRect(178, 28, 12, 184);
    sctx.fillStyle = '#0b1623';
    sctx.fillRect(181, 30, 6, 180);
    if (viaHi) {
      sctx.fillStyle = '#fde68a';
      sctx.font = '700 12px "Noto Sans SC", sans-serif';
      sctx.fillText('Z 向过孔延时 + 残桩', 44, 224);
    }
  }
  document.querySelectorAll('#layer-list .layer-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLayer = btn.dataset.layer;
      document.querySelectorAll('#layer-list .layer-item').forEach((b) => b.classList.toggle('active', b === btn));
      drawStackup();
    });
  });
  drawStackup();

  // ===== 3. INTERACTIVE CASE 2 EYE DIAGRAM & SWEEP =====
  const SWEEP = ${sweepJson};
  const ec = document.getElementById('eye-canvas');
  const ectx = ec.getContext('2d');
  let curOhm = 22;
  let eyeMode = 'raw';

  function drawEyeCanvas() {
    const W = ec.width, H = ec.height;
    ectx.fillStyle = '#07111c';
    ectx.fillRect(0, 0, W, H);

    const row = SWEEP.find((r) => r.ohm === curOhm) || SWEEP[3];
    const os = eyeMode === 'joint' ? 0 : row.os;
    const eh = eyeMode === 'joint' ? 1039.6 : row.eh;

    // Left half: PRBS-7 oscilloscope eye (0..560)
    const ox = 56, oy = 32, ow = 480, oh = 250;
    ectx.strokeStyle = 'rgba(148,163,184,0.14)';
    ectx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = oy + (oh * i) / 4;
      ectx.beginPath(); ectx.moveTo(ox, y); ectx.lineTo(ox + ow, y); ectx.stroke();
    }
    ectx.fillStyle = '#8aa1b8';
    ectx.font = '600 12px "Inter", monospace';
    ectx.fillText('1.8 V', 12, oy + 6);
    ectx.fillText('0.9 V', 12, oy + oh / 2 + 4);
    ectx.fillText('0.0 V', 12, oy + oh);
    ectx.fillText(eyeMode === 'joint' ? 'PRBS-7 眼图（改线 + 22 Ω 联合优化）' : 'PRBS-7 眼图（原始走线 · ' + curOhm + ' Ω）', ox, 20);

    const ringFactor = os / 100;
    const highV = Math.min(1.68, 0.72 + (eh / 1800) * 0.85);
    const lowV = Math.max(0.08, 0.9 - (highV - 0.9));
    const vToY = (v) => oy + oh * (1 - v / 1.8);
    const edgeSharp = curOhm >= 33 ? 0.14 : curOhm >= 22 ? 0.10 : 0.075;

    for (let tr = 0; tr < 14; tr++) {
      const jitter = ((tr % 5) - 2) * (eyeMode === 'joint' ? 0.004 : 0.011);
      const isRise = tr % 2 === 0;
      ectx.strokeStyle = eyeMode === 'joint' ? 'rgba(78, 230, 210, 0.42)' : os > 15 ? 'rgba(251, 191, 36, 0.36)' : 'rgba(78, 230, 210, 0.38)';
      ectx.lineWidth = 1.6;
      ectx.beginPath();
      for (let s = 0; s <= 120; s++) {
        const u = s / 120;
        const t = u + jitter;
        const rise = 1 / (1 + Math.exp(-(t - 0.22) / edgeSharp));
        const fall = 1 / (1 + Math.exp((t - 0.78) / edgeSharp));
        const base = isRise ? rise * fall : 1 - rise * fall;
        const ring = Math.exp(-Math.max(0, t - 0.22) * 7.5) * Math.sin(Math.max(0, t - 0.22) * 28) * ringFactor * 0.65 * (isRise ? 1 : -1);
        const v = lowV + (highV - lowV) * base + (t > 0.22 && t < 0.74 ? ring : 0);
        const px = ox + u * ow;
        const py = Math.max(oy + 2, Math.min(oy + oh - 2, vToY(v)));
        if (s === 0) ectx.moveTo(px, py); else ectx.lineTo(px, py);
      }
      ectx.stroke();
    }

    // Eye height double arrow
    const mx = ox + ow * 0.5;
    const yHi = vToY(highV - 0.05), yLo = vToY(lowV + 0.05);
    ectx.strokeStyle = '#6ee7b7';
    ectx.lineWidth = 2;
    ectx.beginPath(); ectx.moveTo(mx, yHi); ectx.lineTo(mx, yLo); ectx.stroke();
    ectx.fillStyle = '#07111c';
    ectx.fillRect(mx - 48, (yHi + yLo) / 2 - 13, 96, 26);
    ectx.fillStyle = '#6ee7b7';
    ectx.font = '700 13px "Inter", monospace';
    ectx.textAlign = 'center';
    ectx.fillText(eh.toFixed(1) + ' mV', mx, (yHi + yLo) / 2 + 5);
    ectx.textAlign = 'left';

    // Right half: 6-point ABCD vs ngspice bar chart (600..1080)
    const rx = 610, ry = 36, rw = 470, rh = 246;
    ectx.fillStyle = '#8aa1b8';
    ectx.font = '600 12px "Noto Sans SC", sans-serif';
    ectx.fillText('6 档串联端接综合评分：DDR-TunePro (青) vs ngspice-47 (灰) · ρ = 1.000', rx, 20);
    const yZero = ry + rh * 0.58;
    ectx.strokeStyle = 'rgba(148,163,184,0.32)';
    ectx.beginPath(); ectx.moveTo(rx, yZero); ectx.lineTo(rx + rw, yZero); ectx.stroke();

    const stepW = rw / SWEEP.length;
    SWEEP.forEach((r, idx) => {
      const cx = rx + idx * stepW + stepW / 2;
      const selected = r.ohm === curOhm;
      if (selected) {
        ectx.fillStyle = 'rgba(78, 230, 210, 0.10)';
        ectx.fillRect(cx - stepW * 0.42, ry, stepW * 0.84, rh - 24);
        ectx.strokeStyle = 'rgba(78, 230, 210, 0.45)';
        ectx.strokeRect(cx - stepW * 0.42, ry, stepW * 0.84, rh - 24);
      }
      const mapH = (val) => (val / 115) * (rh * 0.5);
      const drawB = (bx, val, col) => {
        const bh = mapH(val);
        ectx.fillStyle = col;
        if (bh >= 0) ectx.fillRect(bx, yZero - bh, 18, bh);
        else ectx.fillRect(bx, yZero, 18, -bh);
      };
      drawB(cx - 20, r.score, selected ? '#4ee6d2' : '#0b7e8a');
      drawB(cx + 2, r.ngScore, selected ? '#cbd5e1' : '#64748b');
      ectx.fillStyle = selected ? '#4ee6d2' : '#94a3b8';
      ectx.font = (selected ? '700 ' : '500 ') + '12.5px "Inter", sans-serif';
      ectx.textAlign = 'center';
      ectx.fillText(r.ohm + ' Ω', cx, ry + rh - 4);
    });
    ectx.textAlign = 'left';

    document.getElementById('eye-m-os').textContent = os.toFixed(1).replace(/\.0$/, '') + '%';
    document.getElementById('eye-m-os').style.color = os > 15 ? '#fbbf24' : '#5ee6d2';
    document.getElementById('eye-m-eh').textContent = eh.toFixed(1) + ' mV';
    document.getElementById('eye-m-score').textContent =
      eyeMode === 'joint' ? '联合优化 · 过冲 0%' : row.score.toFixed(1) + ' / ' + row.ngScore.toFixed(1);
    document.getElementById('eye-note').textContent =
      eyeMode === 'joint'
        ? '改线平衡 T 分支（133.7 → 0 ps）并同步写入原理图 22 Ω 串联电阻：过冲降至 0%，系统眼宽由 1093.6 ps 提升至 1169.3 ps，同时如实提示眼高由 1324.8 mV 降至 1039.6 mV（−21.5%）。'
        : '当前基于原始走线扫参（Spearman 排序一致性 ρ = 1.000）：' +
          curOhm + ' Ω 下过冲 ' + row.os + '%、眼高 ' + row.eh + ' mV、综合评分 ' + row.score + '（ngspice-47 为 ' + row.ngScore + '）。';
  }

  document.querySelectorAll('#ohm-row .ohm-btn').forEach((b) => {
    b.addEventListener('click', () => {
      curOhm = Number(b.dataset.ohm);
      eyeMode = 'raw';
      document.getElementById('eye-mode-raw').classList.add('active');
      document.getElementById('eye-mode-joint').classList.remove('active');
      document.querySelectorAll('#ohm-row .ohm-btn').forEach((x) => x.classList.toggle('active', x === b));
      drawEyeCanvas();
    });
  });
  document.getElementById('eye-mode-raw').addEventListener('click', () => {
    eyeMode = 'raw';
    document.getElementById('eye-mode-raw').classList.add('active');
    document.getElementById('eye-mode-joint').classList.remove('active');
    drawEyeCanvas();
  });
  document.getElementById('eye-mode-joint').addEventListener('click', () => {
    eyeMode = 'joint';
    curOhm = 22;
    document.querySelectorAll('#ohm-row .ohm-btn').forEach((x) => x.classList.toggle('active', Number(x.dataset.ohm) === 22));
    document.getElementById('eye-mode-joint').classList.add('active');
    document.getElementById('eye-mode-raw').classList.remove('active');
    drawEyeCanvas();
  });
  drawEyeCanvas();

  // ===== 4. CASE 4 HONEST SAFETY BOUNDARY CANVAS =====
  const fc = document.getElementById('safety-canvas');
  const fctx = fc.getContext('2d');
  const SAFETY_MODES = {
    dq1: {
      title: 'DQ1 · 邻线间距碰撞冲突（已拦截）',
      badge: '维持 FAIL',
      desc: '目标走廊两侧间距不足以容纳 R ≥ 2W 且 ≥ 3W 边到边间距的圆弧蛇形线。程序已拒绝发射任何违例铜皮，建议将相邻走线外推 ≥ 35 mil 后重新执行调优。',
      hiIdx: 1
    },
    dq2: {
      title: 'DQ2 · 邻线间距碰撞冲突（已拦截）',
      badge: '维持 FAIL',
      desc: '与 DQ1 处于同一高密通道，任何侧向绕线均会触发与邻线/过孔间距违规。系统跳过写回并在诊断抽屉标出精确阻塞坐标。',
      hiIdx: 2
    },
    split: {
      title: '5 条网络跨越地平面分割缝（回流突变）',
      badge: '已检出 5 网',
      desc: '自动识别底层参考平面 POUR 多边形间隙，计算跨分割引入的串联回流电感跳变并给出先修补参考面的整改顺序。',
      hiIdx: -1
    },
    guard: {
      title: '输出目录防覆写原子预检（UNSAFE_OUTPUT_CONFLICT）',
      badge: '100% 保护原工程',
      desc: '无论通过 CLI 还是 AI Agent（MCP）调用，只要输出路径与源目录相同、存在包含关系或命中用户新增同名文件，写入前即原子中止，原工程字节零改动。',
      hiIdx: -2
    }
  };
  let curSafety = 'dq1';
  function drawSafetyCanvas() {
    const W = fc.width, H = fc.height;
    fctx.fillStyle = '#07111c';
    fctx.fillRect(0, 0, W, H);

    // Reference plane polygons + split gap
    fctx.fillStyle = 'rgba(30, 58, 86, 0.36)';
    fctx.fillRect(28, 28, 232, H - 56);
    fctx.fillRect(298, 28, W - 326, H - 56);
    if (curSafety === 'split') {
      fctx.fillStyle = 'rgba(248, 113, 113, 0.22)';
      fctx.fillRect(260, 28, 38, H - 56);
      fctx.strokeStyle = '#f87171';
      fctx.setLineDash([5, 4]);
      fctx.strokeRect(260, 28, 38, H - 56);
      fctx.setLineDash([]);
      fctx.fillStyle = '#fecaca';
      fctx.font = '700 12px "Noto Sans SC", sans-serif';
      fctx.fillText('参考面分割缝', 240, 20);
    }

    const traces = ['DQ0', 'DQ1 (受阻)', 'DQ2 (受阻)', 'DQS0_P', 'DQS0_N', 'DQ3'];
    traces.forEach((name, idx) => {
      const y = 58 + idx * 38;
      const isHi = (curSafety === 'dq1' && idx === 1) || (curSafety === 'dq2' && idx === 2);
      const isSplitHi = curSafety === 'split' && idx < 5;
      fctx.strokeStyle = isHi ? '#f87171' : isSplitHi ? '#fbbf24' : '#3d637d';
      fctx.lineWidth = isHi ? 4 : 2.5;
      fctx.beginPath();
      fctx.moveTo(48, y);
      fctx.lineTo(512, y);
      fctx.stroke();
      fctx.fillStyle = isHi ? '#fecaca' : '#8aa1b8';
      fctx.font = (isHi ? '700 ' : '500 ') + '12px "Inter", "Noto Sans SC", sans-serif';
      fctx.fillText(name, 52, y - 7);

      if (isHi) {
        const bx = 152, by = y - 16, bw = 216, bh = 32;
        fctx.save();
        fctx.fillStyle = '#1c0d13';
        fctx.strokeStyle = '#f87171';
        fctx.lineWidth = 2;
        fctx.beginPath();
        if (typeof fctx.roundRect === 'function') fctx.roundRect(bx, by, bw, bh, 8);
        else fctx.rect(bx, by, bw, bh);
        fctx.fill();
        fctx.stroke();
        fctx.fillStyle = '#fecaca';
        fctx.font = '700 12.5px "Inter", "Noto Sans SC", sans-serif';
        fctx.textAlign = 'center';
        fctx.textBaseline = 'middle';
        fctx.fillText('碰撞拦截 · 需外推 ≥ 35 mil', bx + bw / 2, y + 0.5);
        fctx.restore();
      }
    });

    if (curSafety === 'guard') {
      fctx.fillStyle = 'rgba(10, 21, 33, 0.90)';
      fctx.fillRect(46, 78, W - 92, 144);
      fctx.strokeStyle = '#5ee6d2';
      fctx.lineWidth = 2;
      fctx.strokeRect(46, 78, W - 92, 144);
      fctx.fillStyle = '#5ee6d2';
      fctx.font = '700 16px "Inter", monospace';
      fctx.fillText('UNSAFE_OUTPUT_CONFLICT', 74, 118);
      fctx.fillStyle = '#e2ecf5';
      fctx.font = '500 13.5px "Noto Sans SC", sans-serif';
      fctx.fillText('检测到输出目录与源工程重合或含非受管同名文件', 74, 150);
      fctx.fillStyle = '#6ee7b7';
      fctx.fillText('✔ 写入前已原子中止 · 源工程 SHA-256 保持 100% 不变', 74, 184);
    }

    const meta = SAFETY_MODES[curSafety];
    document.getElementById('safety-title').textContent = meta.title;
    document.getElementById('safety-badge').textContent = meta.badge;
    document.getElementById('safety-desc').textContent = meta.desc;
  }

  document.querySelectorAll('#safety-pills .probe-pill').forEach((b) => {
    b.addEventListener('click', () => {
      curSafety = b.dataset.probe;
      document.querySelectorAll('#safety-pills .probe-pill').forEach((x) => x.classList.toggle('active', x === b));
      drawSafetyCanvas();
    });
  });
  drawSafetyCanvas();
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

  const pcbHeroSrc = path.join(REPO_ROOT, 'docs/assets/pcb-3d-concept.jpg');
  if (fs.existsSync(pcbHeroSrc)) {
    fs.copyFileSync(pcbHeroSrc, path.join(assetsDir, 'pcb-3d-concept.jpg'));
  }

  const ngPath = path.join(REPO_ROOT, 'docs/validation/ngspice-crosscheck.json');
  const ngData = fs.existsSync(ngPath) ? JSON.parse(fs.readFileSync(ngPath, 'utf8')) : null;
  fs.writeFileSync(path.join(outDir, 'index.html'), buildLandingHtml(ngData), 'utf8');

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

  console.log(`[build-pages] Built flagship GitHub Pages site -> ${outDir} (index.html + 7 interactive board reports)`);
}

main();

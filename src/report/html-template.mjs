/**
 * DDR-TunePro v1.2.1 — Clean Architectural Standalone Offline HTML Template.
 * Zero external CDN dependencies — runs 100% offline on desktop, laptop, and mobile.
 *
 * UI/UX Guarantees:
 * - Light architectural shell (#F4F6F8 / #FFFFFF) framing a deep (#101F2D) PCB & Eye stage + Dark toggle.
 * - Readable 15px body typography, zero bare `monospace` fallback (no Windows NSimSun), nowrap numeric units.
 * - Single unified PCB view control: [ 优化前 ] [ 优化后 ] [ 并排对比 ] [ 叠加对比 ] (desktop L/R, mobile T/B).
 * - Proper `scroll-margin-top: 76px` on every anchor target so sticky nav NEVER obscures section headings.
 * - Result-first Eye comparison table + interactive 6-point termination trade-off SVG chart.
 * - Exact clock preservation on pause+zoom/pan, exact non-zero residual disclosure, Esc drawer close.
 */

const FAVICON_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="8" fill="#132637"/>' +
      '<path d="M5 12h7a4 4 0 1 1 8 0h7M5 20h22" stroke="#63edc5" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
    '</svg>'
  );

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonEmbed(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function renderReportHtml(data) {
  const title = `DDR-TunePro ${data.meta.toolVersion} 工程分析 — ${data.meta.projectName}`;

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
<title>${esc(title)}</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f4f6f8;
    --surface: #ffffff;
    --surface-2: #f8fafc;
    --surface-3: #edf2f5;
    --border: #dfe5ec;
    --border-strong: #c7d2dd;
    --text: #152536;
    --text-2: #4b5e71;
    --muted: #617184;
    --accent: #087f8c;
    --accent-soft: rgba(8, 127, 140, 0.10);
    --ok: #16835c;
    --ok-soft: rgba(22, 131, 92, 0.11);
    --warn: #b45309;
    --warn-soft: rgba(180, 83, 9, 0.11);
    --err: #c84040;
    --err-soft: rgba(200, 64, 64, 0.10);
    --canvas-bg: #101f2d;
    --shadow-sm: 0 2px 10px rgba(20, 38, 58, 0.045);
    /* Unified CJK-safe font stacks: NEVER bare monospace before Chinese sans-serif */
    --sans: "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    --num: "Inter", "Segoe UI", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", Consolas, "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  [data-theme="dark"] {
    color-scheme: dark;
    --bg: #0b1320;
    --surface: #111c2d;
    --surface-2: #162337;
    --surface-3: #0d1624;
    --border: rgba(148, 163, 184, 0.16);
    --border-strong: rgba(148, 163, 184, 0.28);
    --text: #eef3f8;
    --text-2: #c2cfde;
    --muted: #8a9bb0;
    --accent: #4dd8c9;
    --accent-soft: rgba(77, 216, 201, 0.14);
    --ok: #34d399;
    --ok-soft: rgba(52, 211, 153, 0.14);
    --warn: #f59e0b;
    --warn-soft: rgba(245, 158, 11, 0.15);
    --err: #f87171;
    --err-soft: rgba(248, 113, 113, 0.14);
    --canvas-bg: #0a1420;
    --shadow-sm: 0 4px 16px rgba(0, 0, 0, 0.28);
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; overflow-x: clip; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    font-size: 15px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
    overflow-x: clip;
  }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .num { font-family: var(--num); font-variant-numeric: tabular-nums; }
  .nw { white-space: nowrap; }
  .ico { width: 15px; height: 15px; flex-shrink: 0; display: inline-block; vertical-align: -2px; }

  /* Sticky Single-Row Sub-Navigation */
  .topbar {
    position: sticky; top: 0; z-index: 40;
    background: color-mix(in srgb, var(--surface) 94%, transparent);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
    padding: 0 24px; height: 54px;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
  }
  body.is-embed .brand, body.is-embed #btn-theme { display: none; }
  body.is-embed .topbar { height: 42px; padding: 0 16px; }
  body.is-embed .nav-row { width: 100%; justify-content: space-between; }
  body.is-embed .container { padding: 10px 18px 52px; }
  body.is-embed .hero { padding: 10px 16px; margin-bottom: 10px; }
  body.is-embed .hero-compact-row {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px;
  }
  body.is-embed .hero-compact-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-width: 0; }
  body.is-embed .hero-compact-title { font-size: 15.5px; font-weight: 650; color: var(--text); }
  body.is-embed .hero-compact-meta { font-size: 13px; color: var(--muted); }
  body.is-embed .hero-compact-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 22px; }
  body.is-embed .hc-stat { display: flex; align-items: baseline; gap: 6px; font-size: 13.5px; white-space: nowrap; }
  body.is-embed .hc-stat .k { color: var(--muted); }
  body.is-embed .hc-stat .v { font-family: var(--num); font-variant-numeric: tabular-nums; font-size: 16.5px; font-weight: 650; }
  body.is-embed .hero-notice { margin-top: 8px; padding: 7px 12px; font-size: 13.5px; }
  body.is-embed .section { padding: 14px 18px; margin-bottom: 14px; scroll-margin-top: 56px; }
  body.is-embed .sec-head { margin-bottom: 10px; }
  body.is-embed .pcb-stage { height: clamp(360px, 50vh, 470px); }

  .brand { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 0 1 auto; }
  .brand-name {
    font-size: 15.5px; font-weight: 700; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; max-width: 280px; cursor: default;
  }
  .brand-name.expanded { white-space: normal; word-break: break-all; }

  .nav-row { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .nav-links { display: flex; align-items: center; gap: 4px; overflow-x: auto; }
  a.nav-link {
    text-decoration: none; color: var(--muted); font-size: 14px; font-weight: 500;
    padding: 6px 12px; border-radius: 7px; transition: color .15s, background-color .15s; white-space: nowrap;
  }
  a.nav-link:hover { color: var(--text); background: var(--surface-3); }
  a.nav-link.active { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
  .nav-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

  button.ui-btn, a.ui-btn {
    appearance: none; -webkit-appearance: none; cursor: pointer; text-decoration: none;
    background: var(--surface); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 8px; padding: 7px 13px; font: 500 14px/1.25 var(--sans);
    display: inline-flex; align-items: center; gap: 6px;
    transition: border-color .15s, color .15s, background-color .15s; white-space: nowrap;
  }
  button.ui-btn:hover, a.ui-btn:hover { background: var(--surface-3); border-color: var(--accent); color: var(--accent); }
  button.ui-btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }
  button.ui-btn.primary, a.ui-btn.primary { background: var(--accent); border-color: var(--accent); color: #ffffff; }
  [data-theme="dark"] button.ui-btn.primary, [data-theme="dark"] a.ui-btn.primary { color: #052025; font-weight: 600; }
  button.ui-btn.compact { padding: 6px 11px; font-size: 13.5px; }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2.5px solid var(--accent); outline-offset: 1px; }

  .container { max-width: 1200px; margin: 0 auto; padding: 20px 24px 68px; }

  /* Critical Anchor Scroll Offset — Prevents Sticky Nav Occlusion! */
  .section, details.eng-details {
    scroll-margin-top: 74px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: var(--shadow-sm);
    margin-bottom: 20px;
    transition: box-shadow .35s ease, border-color .35s ease;
  }
  .section.flash-target, details.eng-details.flash-target {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
  .section { padding: 20px 22px; }

  /* Clean Executive Summary Header */
  .hero {
    padding: 20px 24px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: var(--shadow-sm);
    margin-bottom: 20px;
  }
  .hero-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .hero-copy { flex: 1 1 480px; min-width: 0; }
  .hero-eyebrow { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 13.5px; color: var(--muted); }
  .tag {
    display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 999px;
    font-size: 13px; font-weight: 500; white-space: nowrap;
  }
  .tag.ok { background: var(--ok-soft); color: var(--ok); }
  .tag.warn { background: var(--warn-soft); color: var(--warn); }
  .tag.err { background: var(--err-soft); color: var(--err); }
  .tag.neutral { background: var(--surface-3); color: var(--muted); }
  .tag.accent { background: var(--accent-soft); color: var(--accent); }

  .hero-title { margin: 0; font-size: clamp(22px, 2.4vw, 30px); font-weight: 700; letter-spacing: -0.02em; line-height: 1.28; }
  .hero-desc { margin: 8px 0 0; font-size: 15.5px; color: var(--text-2); max-width: 760px; line-height: 1.6; }
  .hero-cta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }

  .hero-stats {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border); gap: 18px;
  }
  .h-stat { min-width: 0; }
  .h-stat + .h-stat { padding-left: 18px; border-left: 1px solid var(--border); }
  .h-stat-k { font-size: 13.5px; color: var(--muted); font-weight: 500; }
  .h-stat-v {
    font-family: var(--num); font-variant-numeric: tabular-nums;
    font-size: 26px; font-weight: 600; letter-spacing: -0.025em; margin-top: 4px; line-height: 1.22;
  }
  .h-stat-v .u { font-family: var(--sans); font-size: 15px; font-weight: 500; color: var(--text-2); margin-left: 3px; }
  .h-stat-v .arr { color: var(--muted); font-weight: 400; margin: 0 6px; font-size: 18px; }
  .h-stat-s { font-size: 13.5px; color: var(--muted); margin-top: 4px; }
  .c-ok { color: var(--ok); }
  .c-err { color: var(--err); }
  .c-warn { color: var(--warn); }
  .c-accent { color: var(--accent); }

  .hero-notice {
    margin-top: 14px; padding: 10px 14px; border-radius: 10px; font-size: 14px;
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;
  }
  .hero-notice.warn { background: var(--warn-soft); color: var(--text); }
  .hero-notice.err { background: var(--err-soft); color: var(--text); border: 1px solid color-mix(in srgb, var(--err) 28%, transparent); }
  .hero-notice.ok { background: var(--ok-soft); color: var(--text); }
  .hero-notice-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .hero-notice a { color: var(--accent); text-decoration: none; font-weight: 600; }
  .hero-notice a:hover { text-decoration: underline; }

  .sec-head {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px;
    margin-bottom: 14px;
  }
  .sec-title { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.015em; }
  .sec-sub { font-size: 14px; color: var(--muted); margin-top: 3px; }
  .sec-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

  /* Unified Segmented Control */
  .seg {
    display: inline-flex; background: var(--surface-3); border: 1px solid var(--border);
    border-radius: 8px; padding: 3px; gap: 2px;
  }
  .seg button {
    appearance: none; -webkit-appearance: none; cursor: pointer; border: 0; background: transparent;
    color: var(--muted); font: 500 13.5px var(--sans); padding: 6px 12px; border-radius: 6px;
    transition: all .15s; white-space: nowrap;
  }
  .seg button:hover { color: var(--text); }
  .seg button.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,0.08); font-weight: 600; }
  [data-theme="dark"] .seg button.active { background: var(--accent); color: #052025; }

  /* Collapsible View & Layer Toolbar */
  .layer-drawer {
    display: none; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 12px 14px; margin-bottom: 12px;
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px;
  }
  .layer-drawer.open { display: flex; }
  .layer-sep { width: 1px; height: 22px; background: var(--border-strong); margin: 0 4px; }
  .layer-chip {
    cursor: pointer; user-select: none; display: inline-flex; align-items: center; gap: 6px;
    padding: 5px 11px; border-radius: 999px; font-size: 13px; font-weight: 500;
    background: var(--surface); border: 1px solid var(--border); color: var(--text-2);
  }
  .layer-chip.off { opacity: 0.4; text-decoration: line-through; }
  .layer-chip .sw { width: 8px; height: 8px; border-radius: 99px; }

  /* PCB Viewport */
  .pcb-stage {
    position: relative; width: 100%; height: 420px; border-radius: 12px; overflow: hidden;
    background: var(--canvas-bg); border: 1px solid var(--border); cursor: grab;
  }
  .pcb-stage.dragging { cursor: grabbing; }
  .pcb-stage canvas { width: 100%; height: 100%; display: block; }
  .pcb-zoom-br {
    position: absolute; bottom: 10px; right: 10px; display: flex; gap: 6px; z-index: 4;
  }
  .pcb-zoom-br button {
    width: 30px; height: 30px; padding: 0; display: grid; place-items: center;
    background: rgba(16, 31, 45, 0.88); color: #e2ecf5; border: 1px solid rgba(148, 163, 184, 0.28);
    border-radius: 8px; cursor: pointer; backdrop-filter: blur(6px);
  }
  .pcb-zoom-br button:hover { border-color: #5ee6d2; color: #5ee6d2; }

  .pcb-sel-pill {
    position: absolute; top: 10px; left: 10px; z-index: 5;
    background: rgba(16, 31, 45, 0.94); border: 1px solid #5ee6d2; color: #eef7fc;
    backdrop-filter: blur(8px); padding: 4px 10px; border-radius: 999px; font-size: 13px; font-weight: 500;
    display: none; align-items: center; gap: 7px; max-width: calc(100% - 24px);
  }
  .pcb-sel-pill button {
    cursor: pointer; border: 0; background: rgba(255,255,255,0.14); color: #fff;
    border-radius: 99px; padding: 2px 9px; font-size: 13px; font-family: inherit;
  }
  .pcb-transient-hud {
    position: absolute; bottom: 10px; left: 12px; pointer-events: none;
    background: rgba(10, 20, 32, 0.86); color: #d5e2ee; border: 1px solid rgba(148,163,184,0.22);
    border-radius: 7px; padding: 4px 10px; font-size: 12.5px; font-family: var(--mono);
    opacity: 0; transition: opacity .25s ease;
  }
  .pcb-transient-hud.show { opacity: 1; }
  .pcb-tooltip {
    position: absolute; pointer-events: none; z-index: 10; display: none;
    background: rgba(10, 20, 32, 0.94); border: 1px solid rgba(94, 230, 210, 0.45);
    color: #f8fafc; padding: 9px 12px; border-radius: 9px; font-size: 13px;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.4); max-width: 280px;
  }

  /* Single Clean Playback Strip (ZERO duplicate view switches!) */
  .pulse-bar {
    margin-top: 12px; padding: 12px 16px; border-radius: 10px;
    background: var(--surface-2); border: 1px solid var(--border);
    display: none; flex-wrap: wrap; align-items: center; gap: 14px;
  }
  .pulse-bar.show { display: flex; }
  .pulse-scrub { flex: 1 1 180px; min-width: 120px; accent-color: var(--accent); cursor: pointer; }
  .pulse-readout { font-family: var(--num); font-variant-numeric: tabular-nums; font-size: 14px; font-weight: 600; color: var(--text); }
  .pulse-readout.warn { color: var(--warn); }

  /* Section 2: Flight-Time vs Planar Length */
  .ft-caption {
    font-size: 14px; color: var(--text-2); padding: 9px 14px; border-radius: 8px;
    background: var(--surface-2); margin-bottom: 12px;
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
  }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .ft-list { display: flex; flex-direction: column; gap: 6px; max-height: 440px; overflow-y: auto; padding-right: 4px; }
  .ft-row {
    display: grid; grid-template-columns: 124px 1fr 190px; align-items: center; gap: 12px;
    padding: 7px 10px; border-radius: 8px; cursor: pointer; transition: background .12s;
  }
  .ft-row:hover { background: var(--surface-2); }
  .ft-row.selected { background: var(--accent-soft); outline: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); }
  .ft-name { font-family: var(--mono); font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ft-track { position: relative; height: 22px; background: var(--surface-3); border-radius: 5px; overflow: hidden; }
  .ft-bar-b { position: absolute; left: 0; top: 3px; height: 7px; border-radius: 3px; background: #d97706; }
  .ft-bar-a { position: absolute; left: 0; bottom: 3px; height: 7px; border-radius: 3px; background: var(--accent); }
  .ft-bar-single { position: absolute; left: 0; top: 5px; height: 12px; border-radius: 4px; background: var(--accent); }
  .ft-val { font-family: var(--mono); font-size: 13.5px; color: var(--text-2); text-align: right; white-space: nowrap; }

  /* Section 3: Result-First Signal Quality & Interactive Termination Chart */
  .eye-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 16px; }
  .eye-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 12px; padding: 14px; min-width: 0; }
  .eye-box-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; }
  .eye-box-title { font-weight: 600; font-size: 15px; }
  .eye-svg-wrap { position: relative; border-radius: 8px; overflow: hidden; border: 1px solid var(--border); background: #0d1926; }
  .eye-svg-wrap svg { display: block; width: 100%; height: auto; }
  .eye-readout {
    position: absolute; top: 8px; right: 10px; background: rgba(10, 20, 32, 0.9); color: #5ee6d2;
    border: 1px solid rgba(94, 230, 210, 0.4); border-radius: 6px; padding: 3px 8px; font-size: 12.5px; font-family: var(--mono);
    pointer-events: none; display: none;
  }
  .eye-cmp-wrap { margin-top: 16px; }
  .eye-summary-line {
    margin: 12px 0 0; font-size: 15px; color: var(--text); font-weight: 500;
  }
  details.eye-extra { margin-top: 10px; }
  details.eye-extra summary { cursor: pointer; font-size: 14px; color: var(--accent); font-weight: 500; }
  .eye-extra-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 10px;
  }
  .eye-extra-item { background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; font-size: 13.5px; }
  .eye-extra-item span { display: block; font-size: 12.5px; color: var(--muted); }
  .eye-extra-item b { font-family: var(--mono); font-size: 14.5px; }

  .sweep-panel { margin-top: 22px; padding-top: 18px; border-top: 1px solid var(--border); }
  .sweep-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
  .sweep-title { font-size: 16.5px; font-weight: 600; }
  .sweep-cond-note {
    margin: 0 0 12px; padding: 9px 13px; border-radius: 9px;
    background: var(--surface-2); border-left: 3px solid var(--accent);
    font-size: 13.5px; color: var(--text-2); line-height: 1.55;
  }
  .sweep-chart-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 11px; padding: 10px 12px; }
  .sweep-chart-box svg { width: 100%; height: auto; display: block; }
  .sweep-pt { cursor: pointer; }
  .sweep-picker {
    display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; align-items: center;
  }
  .sweep-chip {
    appearance: none; -webkit-appearance: none; cursor: pointer;
    background: var(--surface); color: var(--text-2); border: 1px solid var(--border-strong);
    border-radius: 8px; padding: 6px 12px; font: 500 13.5px/1.25 var(--mono);
    display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;
    transition: border-color .15s, background-color .15s, color .15s;
  }
  .sweep-chip:hover { border-color: var(--accent); color: var(--accent); }
  .sweep-chip.is-rec { border-color: color-mix(in srgb, var(--ok) 55%, var(--border-strong)); }
  .sweep-chip .rec-dot {
    font-family: var(--sans); font-size: 11.5px; font-weight: 600;
    padding: 1px 5px; border-radius: 4px; background: var(--ok-soft); color: var(--ok);
  }
  .sweep-chip.is-sel {
    background: var(--accent); border-color: var(--accent); color: #ffffff; font-weight: 600;
  }
  [data-theme="dark"] .sweep-chip.is-sel { color: #052025; }
  .sweep-chip.is-sel .rec-dot { background: rgba(255,255,255,0.22); color: inherit; }
  .sweep-detail {
    margin-top: 10px; padding: 11px 15px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border);
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; font-size: 14px; color: var(--text-2);
  }
  .sweep-detail strong { color: var(--text); }
  .mob-scroll-hint { display: none; font-size: 12px; color: var(--muted); margin: 0 0 6px; text-align: right; }

  /* Section 4: Network Audit Table */
  .table-controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
  .search-input, select.ui-select {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong); border-radius: 8px;
    padding: 8px 12px; font-size: 14px; font-family: inherit; outline: none;
  }
  .search-input { width: 100%; max-width: 300px; }
  .search-input:focus, select.ui-select:focus { border-color: var(--accent); }
  .tbl-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; -webkit-overflow-scrolling: touch; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
  th, td { padding: 10px 14px; text-align: left; border-bottom: 1px solid var(--border); white-space: nowrap; }
  th { background: var(--surface-2); color: var(--muted); font-size: 13px; font-weight: 600; cursor: pointer; user-select: none; }
  th:hover { color: var(--text); }
  tbody tr { cursor: pointer; transition: background .12s; }
  tbody tr:last-child td { border-bottom: 0; }
  tbody tr:hover { background: var(--accent-soft); }
  tbody tr.selected { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  td.wrap-cell { white-space: normal; min-width: 180px; }

  /* Section 5: Collapsible Engineering Details */
  details.eng-details summary {
    cursor: pointer; list-style: none; padding: 18px 22px;
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
    font-size: 18px; font-weight: 650; user-select: none;
  }
  details.eng-details summary::-webkit-details-marker { display: none; }
  details.eng-details summary .sum-hint { font-size: 14px; color: var(--muted); font-weight: 400; }
  details.eng-details[open] summary { border-bottom: 1px solid var(--border); }
  .eng-body { padding: 20px 22px 24px; display: flex; flex-direction: column; gap: 24px; }
  .sub-h { font-size: 16px; font-weight: 600; margin: 0 0 12px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }

  .budget-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 12px; }
  .b-item { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .b-top { display: flex; justify-content: space-between; align-items: center; font-size: 13.5px; color: var(--muted); font-weight: 500; }
  .b-val { font-family: var(--num); font-variant-numeric: tabular-nums; font-size: 20px; font-weight: 600; margin: 6px 0 4px; }
  .b-sub { font-size: 13px; color: var(--muted); display: flex; justify-content: space-between; gap: 8px; }
  .gauge { height: 5px; border-radius: 99px; background: var(--surface-3); margin-top: 8px; overflow: hidden; }
  .gauge > i { display: block; height: 100%; border-radius: 99px; }

  .stackup-bar { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 175px), 1fr)); gap: 10px; }
  .stack-layer {
    cursor: pointer; padding: 11px 13px; border-radius: 10px; background: var(--surface-2);
    border: 1px solid var(--border); transition: border-color .15s;
  }
  .stack-layer:hover, .stack-layer.focused { border-color: var(--accent); }
  .sl-top { display: flex; align-items: center; justify-content: space-between; font-weight: 600; font-size: 14px; }
  .sl-dot { width: 9px; height: 9px; border-radius: 3px; display: inline-block; margin-right: 6px; }
  .sl-meta { font-size: 13px; color: var(--muted); margin-top: 4px; font-family: var(--mono); }

  .verify-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 12px; }
  .v-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .v-card .vk { font-size: 13px; color: var(--muted); }
  .v-card .vv { font-size: 15.5px; font-weight: 600; margin-top: 4px; }
  .v-card .vs { font-size: 13px; color: var(--muted); margin-top: 4px; font-family: var(--mono); }

  .log-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .log-list { margin: 8px 0 0; padding-left: 18px; font-size: 14px; color: var(--text-2); line-height: 1.7; }

  /* Slide-Over Net Inspector Drawer */
  .drawer-backdrop {
    position: fixed; inset: 0; background: rgba(12, 24, 38, 0.42); backdrop-filter: blur(2px);
    z-index: 60; display: none;
  }
  .drawer-backdrop.open { display: block; }
  .drawer {
    position: fixed; top: 0; right: -460px; width: min(440px, 96vw); height: 100vh; z-index: 70;
    background: var(--surface); border-left: 1px solid var(--border); box-shadow: -16px 0 40px rgba(0,0,0,0.22);
    transition: right .24s cubic-bezier(.16,1,.3,1); display: flex; flex-direction: column;
  }
  .drawer.open { right: 0; }
  .drawer-head { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .drawer-body { padding: 16px 22px 28px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 14px; }
  .d-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 13px 15px; }
  .d-card h4 { margin: 0 0 8px 0; font-size: 13.5px; color: var(--muted); font-weight: 600; }
  .layer-stack-bar { display: flex; height: 10px; border-radius: 5px; overflow: hidden; margin: 8px 0; background: var(--surface-3); }
  .kv-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 13.5px; }
  .kv-item .k { font-size: 12.5px; color: var(--muted); }
  .kv-item .v { font-weight: 600; font-family: var(--mono); margin-top: 2px; }

  @media (max-width: 760px) {
    /* Standalone mobile: clean 2-row sticky topbar (Row 1 = project title + theme, Row 2 = all 5 nav links!) */
    body:not(.is-embed) .topbar {
      height: auto; padding: 8px 12px 6px;
      flex-wrap: wrap; gap: 6px 8px;
    }
    body:not(.is-embed) .brand { order: 1; flex: 1 1 0; min-width: 0; max-width: calc(100% - 76px); }
    body:not(.is-embed) .brand-name { max-width: 100%; font-size: 15px; cursor: pointer; }
    body:not(.is-embed) .nav-row { display: contents; }
    body:not(.is-embed) .nav-actions { order: 2; flex-shrink: 0; }
    body:not(.is-embed) .nav-links {
      order: 3; width: 100%; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 2px;
      padding-top: 5px; border-top: 1px solid var(--border); overflow: visible;
    }
    body:not(.is-embed) a.nav-link {
      padding: 5px 2px; font-size: 12px; text-align: center;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    body:not(.is-embed) .section, body:not(.is-embed) details.eng-details { scroll-margin-top: 98px; }
    body.is-embed .topbar { padding: 0 10px; height: 42px; }
    body.is-embed .nav-links { gap: 2px; }
    body.is-embed a.nav-link { padding: 5px 7px; font-size: 12.5px; }
    .mob-hide { display: none !important; }
    .mob-scroll-hint { display: block; }
    .container { padding: 12px 12px 48px; }
    .hero { padding: 14px 15px; margin-bottom: 14px; }
    .hero-title { font-size: 20px; }
    .hero-desc { font-size: 14px; }
    .hero-cta { display: none; }
    .hero-stats { grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; padding-top: 12px; }
    .h-stat:first-child { grid-column: 1 / -1; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
    .h-stat + .h-stat { padding-left: 0; border-left: 0; }
    .h-stat-v { font-size: 20px; }
    .section { padding: 13px; margin-bottom: 14px; }
    .sec-title { font-size: 17.5px; }
    .pcb-stage { height: 320px; }
    .pcb-stage.split-mobile { height: 480px; }
    .pcb-zoom-br { bottom: 8px; right: 8px; gap: 4px; }
    .pcb-zoom-br button { width: 28px; height: 28px; }
    .pulse-bar { padding: 10px 12px; gap: 8px; }
    .pulse-readout { font-size: 13px; line-height: 1.45; white-space: normal; width: 100%; }
    .ft-row { grid-template-columns: 96px 1fr; gap: 6px 10px; }
    .ft-val { grid-column: 1 / -1; text-align: left; font-size: 13px; color: var(--muted); }
    /* Compact 4-column Eye comparison table fits 390px cleanly with ZERO clipping! */
    #eye-cmp-wrap table { font-size: 12.5px; table-layout: fixed; }
    #eye-cmp-wrap th, #eye-cmp-wrap td { padding: 7px 6px; white-space: normal; word-break: keep-all; }
    #eye-cmp-wrap th:first-child, #eye-cmp-wrap td:first-child { width: 23%; }
    .sweep-chart-box { padding: 8px 6px; }
    .sweep-picker { gap: 6px; }
    .sweep-chip { padding: 5px 9px; font-size: 12.5px; }
    .sweep-detail { padding: 10px 12px; font-size: 13px; }
  }
  @media print {
    .topbar, .pcb-zoom-br, .drawer, .drawer-backdrop, .pulse-bar { display: none !important; }
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#132637"/>
        <path d="M5 12h7a4 4 0 1 1 8 0h7M5 20h22" stroke="#63edc5" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      </svg>
      <span class="brand-name" id="brand-name" title="${esc(data.meta.projectName)}">${esc(data.meta.projectName)}</span>
    </div>
    <nav class="nav-row" aria-label="报告分区">
      <div class="nav-links">
        <a class="nav-link active" href="#sec-pcb">PCB 对比</a>
        <a class="nav-link" href="#sec-timing">时延与长度</a>
        <a class="nav-link" href="#sec-eye">信号质量</a>
        <a class="nav-link" href="#sec-table">网络检查</a>
        <a class="nav-link" href="#sec-details">工程详情</a>
      </div>
      <div class="nav-actions">
        <button class="ui-btn compact" id="btn-theme">深色</button>
        <button class="ui-btn compact mob-hide" id="btn-export">导出 JSON</button>
      </div>
    </nav>
  </header>

  <main class="container">
    <section class="hero" id="sec-hero"></section>

    <!-- Section 1: Unified PCB Viewer (SINGLE view control + Desktop L/R & Mobile T/B Split!) -->
    <section class="section" id="sec-pcb">
      <div class="sec-head">
        <div>
          <h2 class="sec-title">PCB 布线对比</h2>
        </div>
        <div class="sec-tools">
          <div class="seg" id="pcb-view-seg"></div>
          <button class="ui-btn compact" id="btn-toggle-layers">视图与图层</button>
        </div>
      </div>

      <div class="layer-drawer" id="pcb-layer-drawer"></div>

      <div class="pcb-stage" id="pcb-stage">
        <canvas id="pcb-canvas"></canvas>
        <div class="pcb-zoom-br">
          <button id="btn-zoom-in" title="放大" aria-label="放大">
            <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <button id="btn-zoom-out" title="缩小" aria-label="缩小">
            <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
        </div>
        <div class="pcb-sel-pill" id="pcb-sel-pill">
          <span id="pcb-sel-name">已选中</span>
          <button id="btn-open-drawer">查看详情</button>
          <button id="btn-clear-sel">清除</button>
        </div>
        <div class="pcb-transient-hud" id="pcb-hud"></div>
        <div class="pcb-tooltip" id="pcb-tooltip"></div>
      </div>

      <div class="pulse-bar" id="pulse-bar">
        <button class="ui-btn primary compact" id="btn-pulse-play">暂停</button>
        <input type="range" class="pulse-scrub" id="pulse-scrub" min="0" max="1000" value="0" aria-label="传播进度" />
        <span class="pulse-readout" id="pulse-readout">t = 0.0 ps</span>
        <button class="ui-btn compact" id="btn-pulse-replay">重播</button>
      </div>
    </section>

    <!-- Section 2: Flight-Time vs Planar Length -->
    <section class="section" id="sec-timing">
      <div class="sec-head">
        <div>
          <h2 class="sec-title">时延与长度</h2>
          <div class="sec-sub">点击任意网络可在 PCB 定位并打开详情抽屉</div>
        </div>
        <div class="sec-tools">
          <div class="seg" id="ft-metric-group">
            <button class="active" data-metric="ps">飞行时间 (ps)</button>
            <button data-metric="mm">平面长度 (mm)</button>
          </div>
          <div class="seg" id="ft-sort-group">
            <button class="active" data-sort="delay">按数值</button>
            <button data-sort="name">按名称</button>
          </div>
        </div>
      </div>
      <div class="ft-caption" id="ft-caption"></div>
      <div class="chip-row" id="ft-group-chips"></div>
      <div class="ft-list" id="ft-list"></div>
    </section>

    <!-- Section 3: Signal Quality & Termination Trade-off -->
    <section class="section" id="sec-eye">
      <div class="sec-head">
        <div>
          <h2 class="sec-title">信号质量</h2>
          <div class="sec-sub">同一网络与接收端、统一电压纵轴对比，悬停可读取 (t, V)</div>
        </div>
        <div class="sec-tools">
          <select id="eye-channel-select" class="ui-select"></select>
          <div class="seg" id="eye-view-group">
            <button class="active" data-view="side">并排对照</button>
            <button data-view="overlay">叠加对比</button>
            <button data-view="step">阶跃响应</button>
          </div>
        </div>
      </div>
      <div id="eye-stage"></div>
      <div class="eye-cmp-wrap" id="eye-cmp-wrap"></div>
      <div class="sweep-panel" id="sweep-panel" style="display:none"></div>
    </section>

    <!-- Section 4: Network Audit Table -->
    <section class="section" id="sec-table">
      <div class="sec-head">
        <div>
          <h2 class="sec-title">网络检查</h2>
          <div class="sec-sub">点击表头排序，点击任意行查看分层电磁参数与过孔残桩</div>
        </div>
        <div class="mono" style="font-size:13.5px;color:var(--muted)" id="tbl-count"></div>
      </div>
      <div class="table-controls">
        <input type="search" id="tbl-search" class="search-input" placeholder="搜索网络名、分组或拓扑..." />
        <div class="chip-row" id="tbl-filter-chips" style="margin-bottom:0"></div>
      </div>
      <div class="mob-scroll-hint">← 左右滑动查看完整列 →</div>
      <div class="tbl-wrap">
        <table>
          <thead>
            <tr>
              <th data-col="netName">网络名</th>
              <th data-col="group">分组 / 角色</th>
              <th data-col="topologyType">拓扑</th>
              <th data-col="afterPlanarMm">平面长度 (mm)</th>
              <th data-col="afterPs">飞行时间 (ps)</th>
              <th data-col="viaDelayPs">过孔延时</th>
              <th data-col="splitCrossMm">跨分割</th>
              <th data-col="rssNextPct">串扰 NEXT</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody id="tbl-body"></tbody>
        </table>
      </div>
    </section>

    <!-- Section 5: Collapsible Engineering Details -->
    <details class="eng-details" id="sec-details">
      <summary>
        <span>工程详情</span>
        <span class="sum-hint mob-hide">JEDEC 预算、叠层物理剖面、5 工艺角敏感性与验证记录</span>
      </summary>
      <div class="eng-body" id="eng-body"></div>
    </details>
  </main>

  <div class="drawer-backdrop" id="drawer-backdrop"></div>
  <aside class="drawer" id="net-drawer" aria-label="网络详情">
    <div class="drawer-head">
      <div>
        <div class="mono" style="font-size:18px;font-weight:700" id="drawer-title">Net</div>
        <div style="font-size:13.5px;color:var(--muted)" id="drawer-sub"></div>
      </div>
      <button class="ui-btn compact" id="btn-close-drawer">关闭</button>
    </div>
    <div class="drawer-body" id="drawer-body"></div>
  </aside>

  <script id="ddr-data" type="application/json">${safeJsonEmbed(data)}</script>
  <script>
  (() => {
    const D = JSON.parse(document.getElementById('ddr-data').textContent);
    const LAYER_META = {
      1:  { name: 'L1 顶层微带', color: '#f43f5e' },
      15: { name: 'L15 内层1', color: '#10b981' },
      16: { name: 'L16 内层2 带状', color: '#22c55e' },
      17: { name: 'L17 内层3 带状', color: '#f59e0b' },
      18: { name: 'L18 内层4', color: '#a855f7' },
      19: { name: 'L19 内层5 带状', color: '#06b6d4' },
      20: { name: 'L20 内层6', color: '#6366f1' },
      2:  { name: 'L2 底层微带', color: '#3b82f6' }
    };
    const getLayerColor = (lid) => (LAYER_META[lid]?.color || '#94a3b8');
    const getLayerName = (lid) => {
      const sl = (D.meta.stackup?.layers || []).find((x) => x.layerId === lid);
      if (sl) {
        if (lid === 1) return 'L1 顶层微带';
        if (lid === 2) return 'L2 底层微带';
        return 'L' + lid + (sl.role === 'PLANE' ? ' 参考平面' : ' 内层带状');
      }
      return LAYER_META[lid]?.name || ('L' + lid);
    };
    const escH = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const fmtDate = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      const p = (n) => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    };
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const urlTheme = new URLSearchParams(window.location.search).get('theme');
    const initialTheme = urlTheme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', initialTheme);

    const canSplit = Boolean(D.pcb.after && D.spotlight?.afterPaths);
    const defaultViewMode = canSplit && D.spotlight?.defaultSpotlightOn ? 'split' : (D.pcb.after ? 'diff' : 'before');

    const state = {
      theme: initialTheme,
      selectedNet: null,
      focusedLayer: null,
      // Single canonical PCB view state: 'before' | 'after' | 'split' | 'diff'
      viewMode: defaultViewMode,
      spotlightOn: Boolean(D.spotlight?.defaultSpotlightOn),
      ddrOnly: (D.pcb.before?.tracks?.length || 0) > 600,
      visibleLayers: new Set(),
      overlays: { pours: true, keepouts: true, vias: true, splits: true, labels: true, meanders: true },
      pulsePlaying: Boolean(D.spotlight?.defaultSpotlightOn && !reducedMotion),
      pulseClockPs: 0,
      userAdjustedCam: false,
      ftMetric: 'ps',
      ftSort: 'delay',
      ftGroup: 'ALL',
      eyeIdx: 0,
      eyeView: 'side',
      selectedSweepOhm: null,
      tblSearch: '',
      tblFilter: 'ALL',
      tblSortCol: 'afterPs',
      tblSortDir: -1
    };

    const activeLayers = new Set();
    for (const l of D.meta.stackup.layers || []) activeLayers.add(l.layerId);
    for (const t of (D.pcb.after || D.pcb.before)?.tracks || []) activeLayers.add(t[4]);
    for (const l of activeLayers) state.visibleLayers.add(l);

    const isEmbed = window.self !== window.top;
    if (isEmbed) {
      document.body.classList.add('is-embed');
      window.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'set-theme' && (e.data.theme === 'dark' || e.data.theme === 'light')) {
          state.theme = e.data.theme;
          document.documentElement.setAttribute('data-theme', state.theme);
          renderPcb();
        }
      });
    }
    const brandNameEl = document.getElementById('brand-name');
    if (brandNameEl) {
      brandNameEl.addEventListener('click', () => brandNameEl.classList.toggle('expanded'));
    }

    const btnTheme = document.getElementById('btn-theme');
    btnTheme.textContent = state.theme === 'light' ? '深色' : '浅色';
    btnTheme.addEventListener('click', () => {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', state.theme);
      btnTheme.textContent = state.theme === 'light' ? '深色' : '浅色';
      renderPcb();
    });

    // Smooth anchor navigation + target highlight
    function flashSection(id) {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.tagName === 'DETAILS') el.open = true;
      el.classList.add('flash-target');
      setTimeout(() => el.classList.remove('flash-target'), 950);
    }
    document.querySelectorAll('a[href^="#sec-"]').forEach((a) => {
      a.addEventListener('click', () => {
        const targetId = a.getAttribute('href').slice(1);
        document.querySelectorAll('a.nav-link').forEach((x) => x.classList.toggle('active', x.getAttribute('href') === '#' + targetId));
        flashSection(targetId);
      });
    });

    document.getElementById('btn-export').addEventListener('click', () => {
      const summary = {
        meta: D.meta, verdicts: D.verdicts, nativeClassified: D.nativeClassified,
        applicability: D.applicability, beforeSummary: D.beforeSummary,
        afterSummary: D.afterSummary, tuningSummary: D.tuningSummary,
        sensitivity: D.sensitivity, formatCheck: D.formatCheck,
        headlessVerify: D.headlessVerify, nets: D.nets
      };
      const blob = new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = D.meta.projectName + '-ddr-tunepro-summary.json';
      a.click();
      URL.revokeObjectURL(url);
    });

    const CAUSE_ZH = {
      TRACK_COLLISION: '邻线间距碰撞冲突',
      PAD_COLLISION: '焊盘净空冲突',
      VIA_COLLISION: '过孔净空冲突',
      CORRIDOR_FULL: '绕线走廊净空不足',
      KEEP_OUT: '命中禁布区边界',
      KEEPOUT_BLOCKED: '命中禁布区边界',
      KEEPOUT_COLLISION: '命中禁布区边界',
      BOARD_EDGE_COLLISION: '触及板框安全边距',
      ADJACENT_TRACE_CLEARANCE: '邻线间距不足',
      NO_UNLOCKED_SEGMENT: '无可用未锁定直线段',
      LOCKED_SEGMENT: '走线已锁定',
      SPLIT_PLANE: '跨越参考平面分割',
      VIA_OBSTRUCTION: '过孔/焊盘阻挡'
    };
    function explainCause(code) {
      return CAUSE_ZH[code] ? CAUSE_ZH[code] + ' (' + code + ')' : code;
    }
    function explainRemediation(txt) {
      if (!txt) return '';
      if (/Insufficient DRC-legal lateral corridor/i.test(txt)) {
        return '横向绕线走廊不足（受邻线/焊盘/过孔/禁布区阻挡），建议增大字节组线距或将相邻非关键走线外推 ≥ 35 mil 后重调。';
      }
      if (/No unlocked straight segment/i.test(txt)) {
        return '无可用未锁定直线段，建议解锁合适直线段或手动腾出绕线空间。';
      }
      return txt;
    }

    function locateBlockedNet(netName) {
      if (!netName) return;
      selectNet(netName, true);
      focusNet(netName);
      document.getElementById('sec-pcb')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // 1. Clean Data-Driven Executive Hero (Compact Engineering Bar when embedded so PCB starts <= 360px!)
    function buildHeroContent() {
      const b = D.beforeSummary, a = D.afterSummary, bud = D.meta.profile.budgetsPs;
      const app = D.applicability || {};
      const ch0 = D.channels[0] || null;
      const profName = D.meta.profile.name;
      const layerCnt = (D.meta.stackup.layers || []).length;

      let title = '', compactTitle = '', descHtml = '', stats = [];

      if (D.meta.hasTuning && (D.blockedReports.length > 0 || a.splitCrossingNetCount > 0)) {
        const limitPs = bud.byteLaneDqToDqsMaxPs;
        const excessPs = Math.max(0, a.byteLaneWorstSkewPs - limitPs);
        const rawPct = limitPs > 0 ? Math.round((a.byteLaneWorstSkewPs / limitPs) * 100) : 0;
        const redPct = b.byteLaneWorstSkewPs > 0 ? (((b.byteLaneWorstSkewPs - a.byteLaneWorstSkewPs) / b.byteLaneWorstSkewPs) * 100).toFixed(1) : '0.0';
        const mainConclusion = excessPs > 0.01
          ? '整组偏斜 ' + a.byteLaneWorstSkewPs.toFixed(2) + ' ps，超出限值 ' + excessPs.toFixed(2) + ' ps'
          : '参考面跨分割与布线受阻边界分析';
        title = mainConclusion;
        compactTitle = mainConclusion + '（限值 ≤ ' + limitPs + ' ps）';
        descHtml = '在 ' + escH(D.meta.projectName) + ' 中检出 ' + a.splitCrossingNetCount + ' 条跨分割网络与 ' + D.blockedReports.length + ' 条受阻走廊，已拒绝违规绕线并通过 DQS 居中使偏斜降低 ' + redPct + '%。';
        stats = [
          { k: '字节组偏斜', v: b.byteLaneWorstSkewPs + '<span class="arr">→</span><span class="c-err nw">' + a.byteLaneWorstSkewPs + '<span class="u">ps</span></span>', s: '降低 ' + redPct + '% · 占限值 ' + rawPct + '%（≤ ' + limitPs + ' ps）' },
          { k: '参考面跨分割', v: '<span class="c-err nw">' + a.splitCrossingNetCount + '<span class="u">条</span></span>', s: '需人工修补参考平面' },
          { k: '布线受阻', v: '<span class="c-warn nw">' + D.blockedReports.length + '<span class="u">条</span></span>', s: '走廊间距不足，未生成违规铜皮' }
        ];
      } else if (D.crossLayerTrap?.detected && D.meta.hasTuning) {
        const tr = D.crossLayerTrap;
        const laneOk = a.byteLaneWorstSkewPs <= bud.byteLaneDqToDqsMaxPs;
        const samePlanar = Math.abs((tr.fastBeforePlanarMm ?? tr.planarSampleMm) - (tr.slowBeforePlanarMm ?? tr.planarSampleMm)) <= 0.05;
        const lenTxt = samePlanar
          ? '平面长度均为 <span class="nw">' + tr.planarSampleMm.toFixed(2) + '&nbsp;mm</span>'
          : '平面长度分别为 <span class="nw">' + (tr.fastBeforePlanarMm ?? tr.planarSampleMm).toFixed(2) + '&nbsp;mm</span> 与 <span class="nw">' + (tr.slowBeforePlanarMm ?? tr.planarSampleMm).toFixed(2) + '&nbsp;mm</span>';
        title = '走线等长，信号为何先后到达？';
        compactTitle = escH(D.meta.projectName) + ' · 跨层时延补偿';
        descHtml = escH(tr.fastNet || '快线') + ' 与 ' + escH(tr.slowNet || '慢线') + ' ' + lenTxt + '，因布线层与过孔不同产生 <span class="nw">' + tr.beforeSkewPs.toFixed(2) + '&nbsp;ps</span> 时差；将较快走线延长 <span class="nw">' + tr.fastAddedPlanarMm.toFixed(2) + '&nbsp;mm</span> 后，两路时差降至 <span class="nw">' + tr.afterSkewPs.toFixed(2) + '&nbsp;ps</span>。';
        stats = [
          { k: '优化前', v: '<span class="nw">' + b.byteLaneWorstSkewPs.toFixed(2) + '<span class="u">ps</span></span>', s: '优化前平面长度差 ' + tr.planarSpreadMm.toFixed(2) + ' mm' },
          { k: '优化后', v: '<span class="' + (laneOk ? 'c-ok' : 'c-err') + ' nw">' + a.byteLaneWorstSkewPs.toFixed(2) + '<span class="u">ps</span></span>', s: laneOk ? '符合 ' + bud.byteLaneDqToDqsMaxPs + ' ps 限值' : '超出 ' + bud.byteLaneDqToDqsMaxPs + ' ps 限值' },
          { k: '实际补偿', v: '<span class="c-accent nw">+' + tr.fastAddedPlanarMm.toFixed(2) + '<span class="u">mm</span></span>', s: escH(tr.fastNet || '快线') + ' 圆弧时延补偿' }
        ];
      } else if (D.meta.hasTuning && app.tBranch && b.tBranchWorstAsymPs > 0) {
        title = 'T 型分支平衡与串联端接优化';
        compactTitle = escH(D.meta.projectName) + ' · T 分支与串联端接优化';
        descHtml = '自动平衡 ' + escH(D.meta.projectName) + ' 的 T 分支两臂到达时间差，并同步更新原理图串联电阻以抑制信号过冲。';
        const ovB = ch0?.beforeEye?.overshootPct ?? null;
        const ovA = ch0?.afterEye?.overshootPct ?? null;
        stats = [
          { k: 'T 分支时差', v: b.tBranchWorstAsymPs + '<span class="arr">→</span><span class="c-ok nw">' + a.tBranchWorstAsymPs + '<span class="u">ps</span></span>', s: '限值 ≤ ' + bud.tBranchAsymMaxPs + ' ps' },
          { k: '信号过冲', v: ovB != null && ovA != null ? ovB + '%<span class="arr">→</span><span class="c-ok">' + ovA + '%</span>' : '—', s: ch0?.afterEye ? '端接 ' + ch0.beforeEye.seriesResistorOhm + ' → ' + ch0.afterEye.seriesResistorOhm + ' Ω' : '' },
          { k: '端接修改', v: '<span class="c-accent nw">' + D.appliedSchPatches.length + '<span class="u">处电阻</span></span>', s: '差分对内偏斜 ' + b.intraPairWorstSkewPs + ' → ' + a.intraPairWorstSkewPs + ' ps' }
        ];
      } else if (D.meta.hasTuning) {
        title = escH(D.meta.projectName) + ' · 多组时序优化';
        compactTitle = escH(D.meta.projectName) + ' · 多组时序收敛';
        descHtml = '基于 ' + escH(profName) + ' 规则统一求解各组物理飞行时间差，通过平滑圆弧绕线完成多组收敛。';
        const cands = [];
        if (app.byteLane) cands.push({ k: '字节组偏斜', v: b.byteLaneWorstSkewPs + '<span class="arr">→</span><span class="c-ok nw">' + a.byteLaneWorstSkewPs + '<span class="u">ps</span></span>', s: '限值 ≤ ' + bud.byteLaneDqToDqsMaxPs + ' ps' });
        if (app.intraPair) cands.push({ k: '差分对内', v: b.intraPairWorstSkewPs + '<span class="arr">→</span><span class="c-ok nw">' + a.intraPairWorstSkewPs + '<span class="u">ps</span></span>', s: '限值 ≤ ' + bud.intraPairMaxPs + ' ps' });
        if (app.addrCmd) cands.push({ k: '地址相对 CK', v: b.addrCmdWorstSkewPs + '<span class="arr">→</span><span class="c-ok nw">' + a.addrCmdWorstSkewPs + '<span class="u">ps</span></span>', s: '限值 ≤ ' + bud.addrCmdToCkMaxPs + ' ps' });
        stats = cands.slice(0, 3);
      } else {
        if (D.crossLayerTrap?.detected) {
          const tr = D.crossLayerTrap;
          title = '走线等长，信号到达时间相差 ' + tr.beforeSkewPs.toFixed(2) + ' ps';
          compactTitle = escH(D.meta.projectName) + ' · 检出跨层时差 ' + tr.beforeSkewPs.toFixed(2) + ' ps';
          descHtml = escH(D.meta.projectName) + ' 只读分析：' + escH(tr.fastNet || '快线') + ' 与 ' + escH(tr.slowNet || '慢线') + ' 平面长度均为 <span class="nw">' + tr.planarSampleMm.toFixed(2) + '&nbsp;mm</span>，因跨层与过孔产生时延差。';
        } else {
          title = escH(D.meta.projectName) + ' · ' + escH(profName) + ' 时序分析';
          compactTitle = escH(D.meta.projectName) + ' · 只读分析';
          descHtml = '只读分析（' + layerCnt + ' 层板）：共识别 ' + a.ddrNetCount + ' 条 DDR 网络，' + (a.errorCount > 0 ? '检出 ' + a.errorCount + ' 项超限或回流异常。' : (a.status === 'INCONCLUSIVE' ? '缺少必要参考信号，无法判定。' : '全部适用时序组均在限值内。'));
        }
        const dyn = [];
        if (app.byteLane) {
          const pct = bud.byteLaneDqToDqsMaxPs > 0 ? Math.round((a.byteLaneWorstSkewPs / bud.byteLaneDqToDqsMaxPs) * 100) : 0;
          const ok = a.byteLaneWorstSkewPs <= bud.byteLaneDqToDqsMaxPs;
          const ex = Math.max(0, a.byteLaneWorstSkewPs - bud.byteLaneDqToDqsMaxPs);
          dyn.push({ prio: ok ? 2 : 0, k: '字节组偏斜', v: '<span class="' + (ok ? 'c-ok' : 'c-err') + ' nw">' + a.byteLaneWorstSkewPs + '<span class="u">ps</span></span>', s: ok ? '限值 ≤ ' + bud.byteLaneDqToDqsMaxPs + ' ps' : '超限 +' + ex.toFixed(2) + ' ps（' + pct + '%）' });
        }
        if (app.addrCmd) {
          const pct = bud.addrCmdToCkMaxPs > 0 ? Math.round((a.addrCmdWorstSkewPs / bud.addrCmdToCkMaxPs) * 100) : 0;
          const ok = a.addrCmdWorstSkewPs <= bud.addrCmdToCkMaxPs;
          const ex = Math.max(0, a.addrCmdWorstSkewPs - bud.addrCmdToCkMaxPs);
          dyn.push({ prio: ok ? 3 : 0, k: '地址相对 CK', v: '<span class="' + (ok ? 'c-ok' : 'c-err') + ' nw">' + a.addrCmdWorstSkewPs + '<span class="u">ps</span></span>', s: ok ? '限值 ≤ ' + bud.addrCmdToCkMaxPs + ' ps' : '超限 +' + ex.toFixed(2) + ' ps（' + pct + '%）' });
        }
        if (app.intraPair) {
          const ok = a.intraPairWorstSkewPs <= bud.intraPairMaxPs;
          dyn.push({ prio: ok ? 4 : 1, k: '差分对内', v: '<span class="' + (ok ? 'c-ok' : 'c-err') + ' nw">' + a.intraPairWorstSkewPs + '<span class="u">ps</span></span>', s: '限值 ≤ ' + bud.intraPairMaxPs + ' ps' });
        }
        dyn.sort((x, y) => x.prio - y.prio);
        stats = [
          { k: 'DDR 网络', v: '<span class="c-accent nw">' + a.ddrNetCount + '<span class="u">条</span></span>', s: a.byteLaneCount + ' 个字节组 · ' + layerCnt + ' 层板' },
          ...(dyn.length > 0 ? dyn.slice(0, 2) : [{ k: '时序分组', v: '<span style="color:var(--muted)">不适用</span>', s: '未识别完整参考组' }])
        ];
        if (stats.length < 3) {
          stats.push({ k: '跨分割', v: '<span class="' + (a.splitCrossingNetCount > 0 ? 'c-err' : 'c-ok') + ' nw">' + a.splitCrossingNetCount + '<span class="u">条</span></span>', s: a.splitCrossingNetCount > 0 ? '存在回流中断' : '参考面连续' });
        }
      }

      const tc = D.timingClassified || {
        state: D.verdicts.timingAfter,
        tone: D.verdicts.timingAfter === 'PASS' ? 'ok' : (D.verdicts.timingAfter === 'INCONCLUSIVE' ? 'warn' : 'err'),
        label: D.verdicts.timingAfter === 'PASS' ? '时序计算通过' : (D.verdicts.timingAfter === 'INCONCLUSIVE' ? '无法判定' : '存在时序超限')
      };

      let noticeHtml = '';
      if (D.blockedReports.length > 0) {
        const firstBlocked = D.blockedReports[0].netName;
        const perNetBtns = D.blockedReports.map((x) =>
          '<button type="button" class="ui-btn compact locate-blocked-btn" data-locate-blocked="' + escH(x.netName) + '">定位 ' + escH(x.netName) + '</button>'
        ).join('');
        noticeHtml =
          '<div class="hero-notice err">' +
            '<span><b>' + D.blockedReports.length + ' 条受阻网络</b>（' + D.blockedReports.map((x) => escH(x.netName)).join('、') + '）走廊空间不足，未生成违规铜皮。</span>' +
            '<div class="hero-notice-actions">' +
              '<button type="button" class="ui-btn primary compact locate-blocked-btn" data-locate-blocked="' + escH(firstBlocked) + '">定位受阻网络</button>' +
              perNetBtns +
            '</div>' +
          '</div>';
      } else if (D.appliedSchPatches.length > 0 && !isEmbed) {
        noticeHtml = '<div class="hero-notice ok"><span>已同步更新 <b>' + D.appliedSchPatches.length + '</b> 处原理图串联端接电阻（' + D.appliedSchPatches.map((p) => escH(p.designator + ': ' + p.oldValue + ' → ' + p.newValue)).join('，') + '）。</span><a href="#sec-details">查看详情</a></div>';
      }

      const heroEl = document.getElementById('sec-hero');
      if (isEmbed) {
        // Compact engineering summary bar: eliminates homepage copy/CTA duplication & puts PCB <= 360px!
        heroEl.innerHTML =
          '<div class="hero-compact-row">' +
            '<div class="hero-compact-head">' +
              '<span class="hero-compact-title">' + compactTitle + '</span>' +
              '<span class="hero-compact-meta mono">' + escH(profName) + ' · ' + layerCnt + ' 层板</span>' +
            '</div>' +
            '<div class="hero-compact-stats">' +
              stats.slice(0, 3).map((s) =>
                '<div class="hc-stat" title="' + escH(s.s) + '"><span class="k">' + escH(s.k) + '</span><span class="v">' + s.v + '</span></div>'
              ).join('') +
            '</div>' +
          '</div>' +
          noticeHtml;
      } else {
        heroEl.innerHTML =
          '<div class="hero-top">' +
            '<div class="hero-copy">' +
              '<div class="hero-eyebrow">' +
                '<span class="tag ' + tc.tone + '">' + escH(tc.label) + '</span>' +
                '<span class="mono">' + escH(profName) + ' · ' + D.meta.profile.dataRateMtps + ' MT/s</span>' +
              '</div>' +
              '<h1 class="hero-title">' + title + '</h1>' +
              '<p class="hero-desc">' + descHtml + '</p>' +
            '</div>' +
            '<div class="hero-cta">' +
              '<a class="ui-btn primary" href="#sec-timing">查看时延对比</a>' +
              '<a class="ui-btn" href="#sec-eye">信号质量</a>' +
            '</div>' +
          '</div>' +
          '<div class="hero-stats">' +
            stats.slice(0, 3).map((s) =>
              '<div class="h-stat">' +
                '<div class="h-stat-k">' + escH(s.k) + '</div>' +
                '<div class="h-stat-v">' + s.v + '</div>' +
                '<div class="h-stat-s">' + escH(s.s) + '</div>' +
              '</div>'
            ).join('') +
          '</div>' +
          noticeHtml;
      }

      heroEl.querySelectorAll('a[href^="#sec-"]').forEach((a) => {
        a.addEventListener('click', () => flashSection(a.getAttribute('href').slice(1)));
      });
      heroEl.querySelectorAll('.locate-blocked-btn').forEach((btn) => {
        btn.addEventListener('click', () => locateBlockedNet(btn.dataset.locateBlocked));
      });
    }

    // 2. Unified Interactive PCB Viewer (ONE view control, Desktop L/R + Mobile T/B Split!)
    const stage = document.getElementById('pcb-stage');
    const canvas = document.getElementById('pcb-canvas');
    const ctx = canvas.getContext('2d');
    const tooltip = document.getElementById('pcb-tooltip');
    const selPill = document.getElementById('pcb-sel-pill');
    const selNameEl = document.getElementById('pcb-sel-name');
    const hudEl = document.getElementById('pcb-hud');
    const deletedSet = new Set(D.pcb.deletedLineIds || []);
    const spotlightNetSet = new Set(D.spotlight?.nets || []);

    let hudTimer = null;
    function flashHud(text) {
      hudEl.textContent = text;
      hudEl.classList.add('show');
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => hudEl.classList.remove('show'), 1400);
    }

    const cam = { cx: 0, cy: 0, scale: 1 };
    function getSplitLayout() {
      if (state.viewMode !== 'split' || !canSplit) return 'single';
      const w = stage.getBoundingClientRect().width || window.innerWidth;
      return w >= 680 ? 'horizontal' : 'vertical';
    }
    function syncSplitStageClass() {
      stage.classList.toggle('split-mobile', getSplitLayout() === 'vertical');
    }
    function getDefaultBBox() { return D.pcb.ddrBBox || D.pcb.bbox; }

    function fitBBox(bb, padFrac = 0.06, resetUser = true) {
      syncSplitStageClass();
      const rect = stage.getBoundingClientRect();
      const cw = Math.max(240, rect.width);
      const ch = Math.max(240, rect.height);
      const layout = getSplitLayout();
      const paneW = layout === 'horizontal' ? cw / 2 : cw;
      const paneH = layout === 'vertical' ? ch / 2 : ch;
      const bw = Math.max(50, bb.maxX - bb.minX);
      const bh = Math.max(50, bb.maxY - bb.minY);
      cam.cx = (bb.minX + bb.maxX) / 2;
      cam.cy = (bb.minY + bb.maxY) / 2;
      cam.scale = Math.min((paneW * (1 - padFrac * 2)) / bw, (paneH * (1 - padFrac * 2)) / bh);
      if (resetUser) state.userAdjustedCam = false;
      renderPcb();
    }

    function focusNet(netName) {
      const geom = state.viewMode === 'before' || !D.pcb.after ? D.pcb.before : D.pcb.after;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      const expand = (x, y) => {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      };
      for (const t of geom.tracks) if (t[6] === netName) { expand(t[0], t[1]); expand(t[2], t[3]); }
      for (const a of geom.arcs) if (a.n === netName) for (const p of a.pts) expand(p[0], p[1]);
      for (const p of geom.pads) if (p[6] === netName) expand(p[0], p[1]);
      if (Number.isFinite(minX)) {
        const pad = Math.max(60, Math.hypot(maxX - minX, maxY - minY) * 0.14);
        fitBBox({ minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad }, 0.10, false);
        state.userAdjustedCam = true;
      }
    }

    const worldToPane = (wx, wy, ox, oy, pw, ph) => [ox + pw / 2 + (wx - cam.cx) * cam.scale, oy + ph / 2 - (wy - cam.cy) * cam.scale];
    const screenToWorldPane = (sx, sy, cw, ch) => {
      const layout = getSplitLayout();
      if (layout === 'horizontal') {
        const half = cw / 2;
        const lx = sx >= half ? sx - half : sx;
        return { wx: cam.cx + (lx - half / 2) / cam.scale, wy: cam.cy - (sy - ch / 2) / cam.scale, pane: sx >= half ? 'after' : 'before' };
      }
      if (layout === 'vertical') {
        const half = ch / 2;
        const ly = sy >= half ? sy - half : sy;
        return { wx: cam.cx + (sx - cw / 2) / cam.scale, wy: cam.cy - (ly - half / 2) / cam.scale, pane: sy >= half ? 'after' : 'before' };
      }
      return {
        wx: cam.cx + (sx - cw / 2) / cam.scale,
        wy: cam.cy - (sy - ch / 2) / cam.scale,
        pane: state.viewMode === 'before' || !D.pcb.after ? 'before' : 'after'
      };
    };

    function samplePulsePoint(pathObj, tPs) {
      const pts = pathObj.pts;
      if (!pts || pts.length < 2) return null;
      if (tPs <= 0) return { x: pts[0][0], y: pts[0][1], arrived: false };
      const last = pts[pts.length - 1];
      if (tPs >= last[2]) return { x: last[0], y: last[1], arrived: true };
      for (let i = 1; i < pts.length; i++) {
        if (pts[i][2] >= tPs) {
          const p0 = pts[i - 1], p1 = pts[i];
          const f = Math.max(0, Math.min(1, (tPs - p0[2]) / Math.max(1e-6, p1[2] - p0[2])));
          return { x: p0[0] + (p1[0] - p0[0]) * f, y: p0[1] + (p1[1] - p0[1]) * f, arrived: false };
        }
      }
      return { x: last[0], y: last[1], arrived: true };
    }

    function getActivePulsePaths() {
      if (!D.spotlight) return null;
      if (state.viewMode === 'before') return D.spotlight.beforePaths || null;
      return D.spotlight.afterPaths || D.spotlight.beforePaths || null;
    }

    function getMaxPulseTimePs() {
      if (!D.spotlight) return 100;
      const all = [];
      if (state.viewMode === 'split') {
        if (D.spotlight.beforePaths) all.push(...D.spotlight.beforePaths);
        if (D.spotlight.afterPaths) all.push(...D.spotlight.afterPaths);
      } else {
        const curP = getActivePulsePaths();
        if (curP) all.push(...curP);
      }
      return Math.max(...all.map((p) => p.totalPs || 0), 1);
    }

    function syncPulsePlayBtn() {
      const btn = document.getElementById('btn-pulse-play');
      if (btn) btn.textContent = state.pulsePlaying ? '暂停' : '播放';
    }

    function initPcbControls() {
      const seg = document.getElementById('pcb-view-seg');
      if (D.pcb.after) {
        const opts = [
          ['before', '优化前'],
          ['after', '优化后'],
          ...(canSplit ? [['split', '并排对比']] : []),
          ['diff', '叠加对比']
        ];
        seg.innerHTML = opts.map(([m, lbl]) =>
          '<button class="' + (state.viewMode === m ? 'active' : '') + '" data-mode="' + m + '">' + lbl + '</button>'
        ).join('');
        seg.querySelectorAll('button').forEach((btn) => {
          btn.addEventListener('click', () => {
            const prevLayout = getSplitLayout();
            state.viewMode = btn.dataset.mode;
            seg.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
            syncSplitStageClass();
            if (prevLayout !== getSplitLayout() && !state.userAdjustedCam) fitBBox(getDefaultBBox(), 0.06, true);
            else renderPcb();
          });
        });
      } else {
        seg.style.display = 'none';
      }

      // Build unified View & Layer drawer (consolidates all secondary tools cleanly)
      const drawerEl = document.getElementById('pcb-layer-drawer');
      const btnLayers = document.getElementById('btn-toggle-layers');
      btnLayers.addEventListener('click', () => {
        const open = drawerEl.classList.toggle('open');
        btnLayers.classList.toggle('active', open);
      });

      let dHtml = '<button class="ui-btn compact" id="btn-fit">适应视图</button>';
      if (D.pcb.meanderBBox) dHtml += '<button class="ui-btn compact" id="btn-focus-meander">聚焦圆弧</button>';
      if (D.spotlight) dHtml += '<button class="ui-btn compact' + (state.spotlightOn ? ' active' : '') + '" id="btn-spotlight">仅突出对比网</button>';
      dHtml += '<button class="ui-btn compact' + (state.ddrOnly ? ' active' : '') + '" id="btn-ddr-only">仅看 DDR</button>';
      dHtml += '<span class="layer-sep"></span>';

      const sortedLayers = [...activeLayers].sort((a, b) => a - b);
      for (const lid of sortedLayers) {
        dHtml += '<span class="layer-chip" data-kind="layer" data-id="' + lid + '"><i class="sw" style="background:' + getLayerColor(lid) + '"></i>' + escH(getLayerName(lid)) + '</span>';
      }
      const ovDefs = [
        ['meanders', '圆弧绕线', '#5ee6d2'],
        ['pours', '参考铜皮', '#16835c'],
        ['keepouts', '禁布区', '#c84040'],
        ['splits', '跨分割', '#d97706'],
        ['vias', '过孔', '#cbd5e1'],
        ['labels', '位号', '#94a3b8']
      ];
      for (const [k, label, col] of ovDefs) {
        dHtml += '<span class="layer-chip" data-kind="ov" data-id="' + k + '"><i class="sw" style="background:' + col + '"></i>' + label + '</span>';
      }
      drawerEl.innerHTML = dHtml;

      document.getElementById('btn-fit').addEventListener('click', () => fitBBox(getDefaultBBox(), 0.06, true));
      const fmBtn = document.getElementById('btn-focus-meander');
      if (fmBtn) fmBtn.addEventListener('click', () => { fitBBox(D.pcb.meanderBBox, 0.20, false); state.userAdjustedCam = true; });
      const spBtn = document.getElementById('btn-spotlight');
      if (spBtn) spBtn.addEventListener('click', () => { state.spotlightOn = !state.spotlightOn; spBtn.classList.toggle('active', state.spotlightOn); renderPcb(); });
      const ddrBtn = document.getElementById('btn-ddr-only');
      ddrBtn.addEventListener('click', () => { state.ddrOnly = !state.ddrOnly; ddrBtn.classList.toggle('active', state.ddrOnly); renderPcb(); });

      drawerEl.querySelectorAll('.layer-chip').forEach((el) => {
        el.addEventListener('click', () => {
          if (el.dataset.kind === 'layer') {
            const lid = Number(el.dataset.id);
            if (state.visibleLayers.has(lid)) state.visibleLayers.delete(lid);
            else state.visibleLayers.add(lid);
            el.classList.toggle('off', !state.visibleLayers.has(lid));
          } else {
            const k = el.dataset.id;
            state.overlays[k] = !state.overlays[k];
            el.classList.toggle('off', !state.overlays[k]);
          }
          renderPcb();
        });
      });

      // Single clean playback bar
      if (D.spotlight) {
        document.getElementById('pulse-bar').classList.add('show');
        if (reducedMotion) state.pulseClockPs = getMaxPulseTimePs();
        syncPulsePlayBtn();
        document.getElementById('btn-pulse-play').addEventListener('click', () => {
          const maxT = getMaxPulseTimePs();
          state.pulsePlaying = !state.pulsePlaying;
          if (state.pulsePlaying && state.pulseClockPs >= maxT - 0.1) state.pulseClockPs = 0;
          syncPulsePlayBtn();
          if (state.pulsePlaying) startPulseLoop();
          else renderPcb();
        });
        document.getElementById('btn-pulse-replay').addEventListener('click', () => {
          state.pulseClockPs = 0;
          state.pulsePlaying = true;
          state.spotlightOn = true;
          if (spBtn) spBtn.classList.add('active');
          syncPulsePlayBtn();
          renderPcb();
          startPulseLoop();
        });
        document.getElementById('pulse-scrub').addEventListener('input', (e) => {
          const maxT = getMaxPulseTimePs();
          state.pulsePlaying = false;
          state.spotlightOn = true;
          if (spBtn) spBtn.classList.add('active');
          state.pulseClockPs = (Number(e.target.value) / 1000) * maxT;
          syncPulsePlayBtn();
          renderPcb();
        });
      }

      document.getElementById('btn-zoom-in').addEventListener('click', () => { state.userAdjustedCam = true; cam.scale *= 1.35; renderPcb(); flashHud('缩放 ' + Math.round(cam.scale * 100) + '%'); });
      document.getElementById('btn-zoom-out').addEventListener('click', () => { state.userAdjustedCam = true; cam.scale /= 1.35; renderPcb(); flashHud('缩放 ' + Math.round(cam.scale * 100) + '%'); });
      document.getElementById('btn-clear-sel').addEventListener('click', () => selectNet(null, false));
      document.getElementById('btn-open-drawer').addEventListener('click', () => { if (state.selectedNet) openNetDrawer(state.selectedNet); });
    }

    function drawCanvasPill(x, y, text, borderCol, textCol = '#f8fafc', align = 'left') {
      ctx.save();
      ctx.font = '600 12px "Noto Sans SC", "Microsoft YaHei", sans-serif';
      const padX = 9, h = 22;
      const w = ctx.measureText(text).width + padX * 2;
      const rx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
      const ry = y - h / 2;
      ctx.fillStyle = 'rgba(10, 20, 32, 0.90)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(rx, ry, w, h, 6) : ctx.rect(rx, ry, w, h);
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = textCol;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, rx + padX, y + 0.5);
      ctx.restore();
    }

    function drawBoardPane(ox, oy, pw, ph, geom, paneMode, activePaths, curT, bannerText, bannerCol) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, pw, ph);
      ctx.clip();

      const w2s = (wx, wy) => worldToPane(wx, wy, ox, oy, pw, ph);
      const gridStep = cam.scale > 1.5 ? 25 : cam.scale > 0.4 ? 100 : 250;
      const wMinX = cam.cx - (pw / 2) / cam.scale;
      const wMaxX = cam.cx + (pw / 2) / cam.scale;
      const wMinY = cam.cy - (ph / 2) / cam.scale;
      const wMaxY = cam.cy + (ph / 2) / cam.scale;
      ctx.fillStyle = 'rgba(148, 179, 204, 0.14)';
      if ((wMaxX - wMinX) / gridStep < 120 && (wMaxY - wMinY) / gridStep < 120) {
        for (let gx = Math.floor(wMinX / gridStep) * gridStep; gx <= wMaxX; gx += gridStep) {
          for (let gy = Math.floor(wMinY / gridStep) * gridStep; gy <= wMaxY; gy += gridStep) {
            const [sx, sy] = w2s(gx, gy);
            ctx.fillRect(sx - 0.65, sy - 0.65, 1.3, 1.3);
          }
        }
      }

      if (D.pcb.outline.length >= 3) {
        ctx.beginPath();
        D.pcb.outline.forEach(([x, y], i) => {
          const [sx, sy] = w2s(x, y);
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(16, 31, 45, 0.55)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(148, 179, 204, 0.34)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      if (state.overlays.pours) {
        for (const p of D.pcb.pours) {
          if (!state.visibleLayers.has(p.l) && p.l !== 15 && p.l !== 18 && p.l !== 17 && p.l !== 20) continue;
          ctx.beginPath();
          p.pts.forEach(([x, y], i) => {
            const [sx, sy] = w2s(x, y);
            if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(22, 131, 92, 0.05)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(22, 131, 92, 0.20)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }

      if (state.overlays.keepouts) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        for (const k of D.pcb.keepouts) {
          ctx.beginPath();
          k.pts.forEach(([x, y], i) => {
            const [sx, sy] = w2s(x, y);
            if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
          });
          ctx.closePath();
          ctx.fillStyle = 'rgba(200, 64, 64, 0.16)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        ctx.restore();
      }

      const sel = state.selectedNet;
      const fl = state.focusedLayer;
      const useSpot = !sel && state.spotlightOn && spotlightNetSet.size > 0;
      const isFocusedNet = (net, lid) => {
        if (fl && lid !== fl) return false;
        if (sel) return net === sel;
        if (useSpot) return spotlightNetSet.has(net);
        return true;
      };

      if (paneMode === 'diff' && D.pcb.before && deletedSet.size > 0) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineCap = 'round';
        for (const t of D.pcb.before.tracks) {
          if (!deletedSet.has(t[9]) || !state.visibleLayers.has(t[4])) continue;
          const focus = isFocusedNet(t[6], t[4]);
          const [x1, y1] = w2s(t[0], t[1]);
          const [x2, y2] = w2s(t[2], t[3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = focus ? 'rgba(245, 158, 11, 0.82)' : 'rgba(245, 158, 11, 0.15)';
          ctx.lineWidth = Math.max(focus ? 1.8 : 1.0, t[5] * cam.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        for (const t of geom.tracks) {
          const lid = t[4], net = t[6], locked = t[7], isDdr = t[8];
          if (!state.visibleLayers.has(lid)) continue;
          if (state.ddrOnly && !isDdr && (!sel || net !== sel)) continue;
          const focus = isFocusedNet(net, lid);
          if (pass === 0 && focus) continue;
          if (pass === 1 && !focus) continue;
          const [x1, y1] = w2s(t[0], t[1]);
          const [x2, y2] = w2s(t[2], t[3]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          let strokeCol = locked ? '#64748b' : getLayerColor(lid);
          if (useSpot && focus && D.spotlight?.nets) {
            strokeCol = net === D.spotlight.nets[0] ? '#5ee6d2' : '#b1b8ff';
          }
          ctx.strokeStyle = strokeCol;
          ctx.globalAlpha = focus ? (sel === net || useSpot ? 1.0 : 0.88) : (useSpot ? 0.16 : 0.10);
          ctx.lineWidth = Math.max(focus && (sel === net || useSpot) ? 2.6 : 1.15, t[5] * cam.scale);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;

      if (state.overlays.meanders) {
        for (const a of geom.arcs) {
          if (!state.visibleLayers.has(a.l)) continue;
          if (state.ddrOnly && !a.d && (!sel || a.n !== sel)) continue;
          const focus = isFocusedNet(a.n, a.l);
          if (a.pts.length < 2) continue;
          ctx.save();
          ctx.beginPath();
          a.pts.forEach(([x, y], i) => {
            const [sx, sy] = w2s(x, y);
            if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
          });
          ctx.strokeStyle = paneMode === 'diff' || paneMode === 'after' ? '#5ee6d2' : getLayerColor(a.l);
          ctx.globalAlpha = focus ? 1 : (useSpot ? 0.18 : 0.12);
          ctx.lineWidth = Math.max(focus ? 2.6 : 1.1, (a.w + 0.8) * cam.scale);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (state.overlays.splits && D.pcb.splitSpans.length > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        for (const sp of D.pcb.splitSpans) {
          const [x1, y1] = w2s(sp.x1, sp.y1);
          const [x2, y2] = w2s(sp.x2, sp.y2);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = '#f59e0b';
          ctx.globalAlpha = !sel || sp.n === sel ? 0.92 : 0.18;
          ctx.lineWidth = Math.max(4, 12 * cam.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      for (const pd of geom.pads) {
        if (state.ddrOnly && !pd[7] && (!sel || pd[6] !== sel)) continue;
        const focus = isFocusedNet(pd[6], 0) || !useSpot;
        const [sx, sy] = w2s(pd[0], pd[1]);
        const pw2 = Math.max(2.5, pd[2] * cam.scale);
        const ph2 = Math.max(2.5, pd[3] * cam.scale);
        ctx.fillStyle = sel === pd[6] ? '#5ee6d2' : '#d9a441';
        ctx.globalAlpha = focus ? 0.85 : 0.20;
        ctx.fillRect(sx - pw2 / 2, sy - ph2 / 2, pw2, ph2);
      }
      ctx.globalAlpha = 1;

      if (state.overlays.vias) {
        for (const v of geom.vias) {
          if (state.ddrOnly && !v[5] && (!sel || v[4] !== sel)) continue;
          const focus = !useSpot || spotlightNetSet.has(v[4]);
          const [sx, sy] = w2s(v[0], v[1]);
          const rOut = Math.max(2.2, (v[2] / 2) * cam.scale);
          const rIn = Math.max(1.0, (v[3] / 2) * cam.scale);
          ctx.globalAlpha = (!sel || v[4] === sel) && focus ? 0.92 : 0.18;
          ctx.beginPath();
          ctx.arc(sx, sy, rOut, 0, Math.PI * 2);
          ctx.fillStyle = sel === v[4] ? '#5ee6d2' : '#dce6f2';
          ctx.fill();
          ctx.beginPath();
          ctx.arc(sx, sy, rIn, 0, Math.PI * 2);
          ctx.fillStyle = '#101f2d';
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      if (state.overlays.labels) {
        ctx.font = '600 12px "Inter", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const c of geom.comps) {
          if (state.ddrOnly && !c[4]) continue;
          const [sx, sy] = w2s(c[0], c[1]);
          if (sx < ox - 40 || sx > ox + pw + 40 || sy < oy - 40 || sy > oy + ph + 40) continue;
          ctx.fillStyle = 'rgba(10, 20, 32, 0.80)';
          const tw = ctx.measureText(c[2]).width + 10;
          ctx.fillRect(sx - tw / 2, sy - 9, tw, 18);
          ctx.strokeStyle = c[4] ? 'rgba(94, 230, 210, 0.45)' : 'rgba(148,163,184,0.25)';
          ctx.lineWidth = 1;
          ctx.strokeRect(sx - tw / 2, sy - 9, tw, 18);
          ctx.fillStyle = '#eef5fb';
          ctx.fillText(c[2], sx, sy);
        }
      }

      // Spotlight Annotations & Clock-Frozen Signal Pulses (collision-free placement away from banners & bottom-right zoom controls!)
      if (activePaths && activePaths.length >= 2 && (state.spotlightOn || state.pulsePlaying)) {
        const placedYs = [];
        activePaths.forEach((p, idx) => {
          const sigCol = idx === 0 ? '#5ee6d2' : '#b1b8ff';
          if (pw >= 240 && p.pts.length >= 2) {
            const pStart = p.pts[0];
            const pEnd = p.pts[p.pts.length - 1];
            const [sx0, sy0] = w2s(pStart[0], pStart[1]);
            const [sx1, sy1] = w2s(pEnd[0], pEnd[1]);
            const yOff = idx === 0 ? -24 : 24;
            const minSafeY = oy + (pw >= 440 && bannerText ? 44 : 20);
            const maxSafeY = oy + ph - (pw < 440 ? 44 : 38);
            let lblY = Math.max(minSafeY, Math.min(maxSafeY, sy0 + yOff));
            for (const py of placedYs) {
              if (Math.abs(lblY - py) < 26) {
                lblY = lblY >= py ? Math.min(maxSafeY, py + 26) : Math.max(minSafeY, py - 26);
              }
            }
            placedYs.push(lblY);
            const lblX = Math.max(ox + 10, Math.min(ox + pw - 165, sx0));
            drawCanvasPill(lblX, lblY, p.netName + ' · ' + p.totalPs.toFixed(2) + ' ps', sigCol, '#f8fafc', 'left');
            if (curT >= p.totalPs - 0.1) {
              ctx.save();
              ctx.beginPath();
              ctx.arc(sx1, sy1, 8, 0, Math.PI * 2);
              ctx.strokeStyle = sigCol;
              ctx.lineWidth = 2;
              ctx.stroke();
              ctx.restore();
            }
          }
          const sp = samplePulsePoint(p, curT);
          if (sp) {
            const [px, py] = w2s(sp.x, sp.y);
            ctx.save();
            ctx.beginPath();
            ctx.arc(px, py, 10, 0, Math.PI * 2);
            ctx.fillStyle = sigCol;
            ctx.globalAlpha = 0.26;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(px, py, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = sigCol;
            ctx.lineWidth = 2.4;
            ctx.stroke();
            ctx.fill();
            ctx.restore();
          }
        });
      }

      if (bannerText) {
        drawCanvasPill(ox + pw - 12, oy + 22, bannerText, bannerCol, '#f8fafc', 'right');
      }
      ctx.restore();
    }

    function formatPairDeltaText(deltaPs) {
      if (deltaPs < 0.005) return '时差 0.00 ps（同步到达）';
      if (deltaPs < 0.5) return '当前两路时差 ' + deltaPs.toFixed(2) + ' ps（已达同步容差）';
      return '到达时间差 ' + deltaPs.toFixed(2) + ' ps';
    }

    function renderPcb() {
      syncSplitStageClass();
      const rect = stage.getBoundingClientRect();
      const cw = Math.max(240, Math.floor(rect.width));
      const ch = Math.max(240, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== cw * dpr || canvas.height !== ch * dpr) {
        canvas.width = cw * dpr;
        canvas.height = ch * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim() || '#101f2d';
      ctx.fillRect(0, 0, cw, ch);

      const layout = getSplitLayout();
      const maxT = getMaxPulseTimePs();
      // Preserve exact paused timestamp on zoom, pan, or resize!
      const curT = Math.max(0, Math.min(maxT, state.pulseClockPs));

      if (layout === 'horizontal' || layout === 'vertical') {
        const bPaths = D.spotlight.beforePaths;
        const aPaths = D.spotlight.afterPaths;
        const bDelta = bPaths?.length >= 2 ? Math.abs(bPaths[1].totalPs - bPaths[0].totalPs) : 0;
        const aDelta = aPaths?.length >= 2 ? Math.abs(aPaths[1].totalPs - aPaths[0].totalPs) : 0;
        if (layout === 'horizontal') {
          const half = Math.floor(cw / 2);
          drawBoardPane(0, 0, half, ch, D.pcb.before, 'before', bPaths, curT, '优化前 · 时差 ' + bDelta.toFixed(2) + ' ps', '#f59e0b');
          drawBoardPane(half, 0, cw - half, ch, D.pcb.after, 'diff', aPaths, curT, '优化后 · 时差 ' + aDelta.toFixed(2) + ' ps', aDelta < 0.5 ? '#5ee6d2' : '#b1b8ff');
          ctx.strokeStyle = 'rgba(148, 179, 204, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(half + 0.5, 0); ctx.lineTo(half + 0.5, ch); ctx.stroke();
        } else {
          const half = Math.floor(ch / 2);
          drawBoardPane(0, 0, cw, half, D.pcb.before, 'before', bPaths, curT, '优化前 · 时差 ' + bDelta.toFixed(2) + ' ps', '#f59e0b');
          drawBoardPane(0, half, cw, ch - half, D.pcb.after, 'diff', aPaths, curT, '优化后 · 时差 ' + aDelta.toFixed(2) + ' ps', aDelta < 0.5 ? '#5ee6d2' : '#b1b8ff');
          ctx.strokeStyle = 'rgba(148, 179, 204, 0.35)';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(0, half + 0.5); ctx.lineTo(cw, half + 0.5); ctx.stroke();
        }
      } else {
        const geom = state.viewMode === 'before' || !D.pcb.after ? D.pcb.before : D.pcb.after;
        drawBoardPane(0, 0, cw, ch, geom, state.viewMode, getActivePulsePaths(), curT, null, null);
      }

      // Sync scrubber & exact truthful propagation status readout
      if (D.spotlight) {
        const scrubEl = document.getElementById('pulse-scrub');
        if (scrubEl && maxT > 0) scrubEl.value = String(Math.round((curT / maxT) * 1000));
        const roEl = document.getElementById('pulse-readout');
        const activePaths = getActivePulsePaths();
        if (roEl && activePaths && activePaths.length >= 2) {
          const gc = D.spotlight.groupContext;
          const showGroupWarn = Boolean(gc?.groupStillViolating && state.viewMode !== 'before');
          roEl.classList.toggle('warn', showGroupWarn);
          if (layout !== 'single') {
            const bPaths = D.spotlight.beforePaths;
            const aPaths = D.spotlight.afterPaths;
            const bDelta = Math.abs(bPaths[1].totalPs - bPaths[0].totalPs);
            const aDelta = Math.abs(aPaths[1].totalPs - aPaths[0].totalPs);
            const stateTxt = state.pulsePlaying ? '播放中' : '已暂停';
            roEl.textContent = curT >= maxT - 0.1
              ? 't = ' + curT.toFixed(1) + ' ps · 局部两网 ' + bDelta.toFixed(2) + ' → ' + aDelta.toFixed(2) + ' ps' +
                (showGroupWarn ? ' ｜ ' + gc.groupName + ' 整组最大偏斜仍为 ' + gc.groupAfterWorstSkewPs.toFixed(2) + ' ps（超 ' + gc.groupBudgetPs + ' ps 限制）' : '')
              : 't = ' + curT.toFixed(1) + ' / ' + maxT.toFixed(1) + ' ps · ' + stateTxt;
          } else {
            const deltaPs = Math.abs(activePaths[1].totalPs - activePaths[0].totalPs);
            const stateTxt = state.pulsePlaying ? '播放中' : '已暂停';
            if (curT >= maxT - 0.1) {
              roEl.textContent = 't = ' + curT.toFixed(1) + ' ps · ' + formatPairDeltaText(deltaPs) +
                (showGroupWarn ? ' ｜ ' + gc.groupName + ' 整组最大偏斜仍为 ' + gc.groupAfterWorstSkewPs.toFixed(2) + ' ps（超 ' + gc.groupBudgetPs + ' ps 限制）' : '');
            } else {
              const arrivedOne = activePaths.find((p) => curT >= p.totalPs);
              roEl.textContent = arrivedOne
                ? 't = ' + curT.toFixed(1) + ' ps · ' + arrivedOne.netName + ' 已到达（' + stateTxt + '）'
                : 't = ' + curT.toFixed(1) + ' / ' + maxT.toFixed(1) + ' ps · ' + stateTxt;
            }
          }
        }
      }
    }

    let rafId = null, lastTs = 0;
    function startPulseLoop() {
      if (rafId != null) return;
      lastTs = performance.now();
      const tick = (now) => {
        if (!state.pulsePlaying) { rafId = null; return; }
        const dtSec = Math.min(0.08, (now - lastTs) / 1000);
        lastTs = now;
        const maxT = getMaxPulseTimePs();
        const travelSec = 2.8;
        const holdPs = (1.1 / travelSec) * maxT;
        state.pulseClockPs += (maxT / travelSec) * dtSec;
        if (state.pulseClockPs > maxT + holdPs) state.pulseClockPs = 0;
        renderPcb();
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    function distToSeg(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1, dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, len2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTestWorld(wx, wy, pane = 'after') {
      const geom = pane === 'before' || !D.pcb.after ? D.pcb.before : D.pcb.after;
      const tolWorld = Math.max(6, 10 / cam.scale);
      let best = null, bestD = tolWorld;
      for (const a of geom.arcs) {
        if (!state.visibleLayers.has(a.l) || !state.overlays.meanders) continue;
        if (state.ddrOnly && !a.d) continue;
        for (let i = 1; i < a.pts.length; i++) {
          const d = distToSeg(wx, wy, a.pts[i - 1][0], a.pts[i - 1][1], a.pts[i][0], a.pts[i][1]);
          if (d < bestD) { bestD = d; best = { kind: 'ARC', net: a.n, layer: a.l, width: a.w, angle: a.ang }; }
        }
      }
      for (const t of geom.tracks) {
        if (!state.visibleLayers.has(t[4])) continue;
        if (state.ddrOnly && !t[8]) continue;
        const d = distToSeg(wx, wy, t[0], t[1], t[2], t[3]);
        if (d < bestD) { bestD = d; best = { kind: 'TRACK', net: t[6], layer: t[4], width: t[5], locked: Boolean(t[7]) }; }
      }
      return best;
    }

    let dragging = false, didDrag = false, dragStartX = 0, dragStartY = 0, camStartCx = 0, camStartCy = 0;
    stage.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true; didDrag = false;
      dragStartX = e.clientX; dragStartY = e.clientY;
      camStartCx = cam.cx; camStartCy = cam.cy;
      stage.classList.add('dragging');
    });
    window.addEventListener('mousemove', (e) => {
      const rect = stage.getBoundingClientRect();
      if (dragging) {
        const dx = e.clientX - dragStartX, dy = e.clientY - dragStartY;
        if (Math.hypot(dx, dy) > 3) { didDrag = true; state.userAdjustedCam = true; }
        cam.cx = camStartCx - dx / cam.scale;
        cam.cy = camStartCy + dy / cam.scale;
        renderPcb();
        return;
      }
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        tooltip.style.display = 'none';
        return;
      }
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      const { wx, wy, pane } = screenToWorldPane(sx, sy, rect.width, rect.height);
      const hit = hitTestWorld(wx, wy, pane);
      if (hit && hit.net) {
        const nr = D.nets.find((n) => n.netName === hit.net);
        tooltip.innerHTML =
          '<div class="mono" style="font-weight:600;color:#5ee6d2">' + escH(hit.net) + (hit.locked ? ' [锁定]' : '') + '</div>' +
          '<div style="color:#cbd5e1;margin-top:2px">' + escH(getLayerName(hit.layer)) + ' · ' + hit.width + ' mil</div>' +
          (nr ? '<div class="mono" style="color:#94a3b8;margin-top:3px">' + nr.beforePs + ' → <b style="color:#5ee6d2">' + nr.afterPs + ' ps</b></div>' : '');
        tooltip.style.left = Math.min(rect.width - 250, sx + 14) + 'px';
        tooltip.style.top = Math.max(8, sy - 10) + 'px';
        tooltip.style.display = 'block';
        stage.style.cursor = 'pointer';
      } else {
        tooltip.style.display = 'none';
        stage.style.cursor = 'grab';
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('dragging');
      if (!didDrag) {
        const rect = stage.getBoundingClientRect();
        const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
        if (sx >= 0 && sx <= rect.width && sy >= 0 && sy <= rect.height) {
          const { wx, wy, pane } = screenToWorldPane(sx, sy, rect.width, rect.height);
          const hit = hitTestWorld(wx, wy, pane);
          if (hit && hit.net) selectNet(hit.net, D.nets.some((n) => n.netName === hit.net));
          else selectNet(null, false);
        }
      }
    });
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      state.userAdjustedCam = true;
      const rect = stage.getBoundingClientRect();
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      const layout = getSplitLayout();
      const pw = layout === 'horizontal' ? rect.width / 2 : rect.width;
      const ph = layout === 'vertical' ? rect.height / 2 : rect.height;
      const lx = layout === 'horizontal' && sx >= pw ? sx - pw : sx;
      const ly = layout === 'vertical' && sy >= ph ? sy - ph : sy;
      const wxB = cam.cx + (lx - pw / 2) / cam.scale;
      const wyB = cam.cy - (ly - ph / 2) / cam.scale;
      cam.scale = Math.max(0.05, Math.min(25, cam.scale * (e.deltaY < 0 ? 1.18 : 1 / 1.18)));
      cam.cx = wxB - (lx - pw / 2) / cam.scale;
      cam.cy = wyB + (ly - ph / 2) / cam.scale;
      renderPcb();
      flashHud('缩放 ' + Math.round(cam.scale * 100) + '%');
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (drawer.classList.contains('open')) closeNetDrawer();
        else selectNet(null, false);
      }
    });
    window.addEventListener('resize', () => {
      if (!state.userAdjustedCam) fitBBox(getDefaultBBox(), 0.06, false);
      else renderPcb();
    });

    function selectNet(netName, openDrawerFlag = false) {
      state.selectedNet = netName;
      if (netName) {
        selNameEl.textContent = '已高亮：' + netName;
        selPill.style.display = 'inline-flex';
      } else {
        selPill.style.display = 'none';
      }
      renderPcb();
      renderFlightChart();
      renderTable();
      if (openDrawerFlag && netName) openNetDrawer(netName);
    }

    // 3. Flight-Time vs 2D Planar Length Explorer
    function renderFlightControls() {
      const groups = ['ALL', ...new Set(D.nets.map((n) => n.group))];
      const wrap = document.getElementById('ft-group-chips');
      wrap.innerHTML = groups.map((g) =>
        '<button class="ui-btn compact' + (state.ftGroup === g ? ' active' : '') + '" data-grp="' + escH(g) + '">' + (g === 'ALL' ? '全部 (' + D.nets.length + ')' : escH(g)) + '</button>'
      ).join('');
      wrap.querySelectorAll('button').forEach((b) => {
        b.addEventListener('click', () => {
          state.ftGroup = b.dataset.grp;
          wrap.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
          renderFlightChart();
        });
      });
      document.querySelectorAll('#ft-metric-group button').forEach((b) => {
        b.addEventListener('click', () => {
          state.ftMetric = b.dataset.metric;
          document.querySelectorAll('#ft-metric-group button').forEach((x) => x.classList.toggle('active', x === b));
          renderFlightChart();
        });
      });
      document.querySelectorAll('#ft-sort-group button').forEach((b) => {
        b.addEventListener('click', () => {
          state.ftSort = b.dataset.sort;
          document.querySelectorAll('#ft-sort-group button').forEach((x) => x.classList.toggle('active', x === b));
          renderFlightChart();
        });
      });
    }

    function renderFlightChart() {
      let list = D.nets.filter((n) => state.ftGroup === 'ALL' || n.group === state.ftGroup);
      const isPs = state.ftMetric === 'ps';
      list = [...list].sort((a, b) => state.ftSort === 'name' ? a.netName.localeCompare(b.netName) : (isPs ? b.beforePs - a.beforePs : b.beforePlanarMm - a.beforePlanarMm));
      const bVals = list.map((n) => isPs ? n.beforePs : n.beforePlanarMm);
      const aVals = list.map((n) => isPs ? n.afterPs : n.afterPlanarMm);
      const bSpread = bVals.length ? (Math.max(...bVals) - Math.min(...bVals)).toFixed(2) : '0.00';
      const aSpread = aVals.length ? (Math.max(...aVals) - Math.min(...aVals)).toFixed(2) : '0.00';
      const unit = isPs ? 'ps' : 'mm';

      document.getElementById('ft-caption').innerHTML =
        '<span>' + (isPs ? '物理飞行时间（含微带/带状相速度及过孔延时）' : '2D 平面长度（不含过孔垂直高度）') + '</span>' +
        '<span class="mono">' + (D.meta.hasTuning ? '组内极差：' + bSpread + ' → <b>' + aSpread + ' ' + unit + '</b>' : '组内极差：<b>' + bSpread + ' ' + unit + '</b>') + '</span>';

      const vals = [...bVals, ...aVals];
      const maxV = Math.max(1, ...vals) * 1.04;
      const minV = Math.max(0, Math.min(...vals) * 0.65);
      const mapPct = (v) => Math.max(3, Math.min(100, ((v - minV) / Math.max(0.01, maxV - minV)) * 100)).toFixed(1);

      const container = document.getElementById('ft-list');
      container.innerHTML = list.map((n) => {
        const bv = isPs ? n.beforePs : n.beforePlanarMm;
        const av = isPs ? n.afterPs : n.afterPlanarMm;
        const bars = D.meta.hasTuning
          ? '<div class="ft-bar-b" style="width:' + mapPct(bv) + '%"></div><div class="ft-bar-a" style="width:' + mapPct(av) + '%"></div>'
          : '<div class="ft-bar-single" style="width:' + mapPct(bv) + '%"></div>';
        const valTxt = D.meta.hasTuning
          ? '<span style="color:var(--warn)">' + bv.toFixed(2) + '</span> → <b class="c-accent">' + av.toFixed(2) + ' ' + unit + '</b>'
          : '<b>' + bv.toFixed(2) + ' ' + unit + '</b>';
        return '<div class="ft-row' + (state.selectedNet === n.netName ? ' selected' : '') + '" data-net="' + escH(n.netName) + '">' +
          '<div class="ft-name" title="' + escH(n.netName) + '">' + escH(n.netName) + '</div>' +
          '<div class="ft-track">' + bars + '</div>' +
          '<div class="ft-val">' + valTxt + '</div>' +
        '</div>';
      }).join('');
      container.querySelectorAll('.ft-row').forEach((row) => row.addEventListener('click', () => selectNet(row.dataset.net, true)));
    }

    // 4. Result-First Signal Quality & Interactive 6-Point Termination Trend Chart
    function computeSharedVoltageRange(eyes) {
      const allPts = [];
      let maxSteady = 500;
      for (const e of eyes) {
        if (!e) continue;
        if (e.steadyHighMv > maxSteady) maxSteady = e.steadyHighMv;
        for (const tr of e.eyeTraces || []) for (const v of tr) allPts.push(v);
      }
      const rawMax = Math.max(maxSteady * 1.15, ...allPts, 500);
      const rawMin = Math.min(-maxSteady * 0.12, ...allPts, -60);
      const padV = Math.max(60, (rawMax - rawMin) * 0.12);
      return { minV: rawMin - padV, maxV: rawMax + padV };
    }

    function buildEyeSvgHtml(eye, color, overlayEye = null, idSuffix = 'a', forcedRange = null) {
      const W = 500, H = 250, mL = 54, mR = 16, mT = 16, mB = 32;
      const pW = W - mL - mR, pH = H - mT - mB;
      const { minV, maxV } = forcedRange || computeSharedVoltageRange([eye, overlayEye]);
      const mapY = (v) => mT + pH * (1 - (v - minV) / (maxV - minV));
      let grid = '';
      for (let i = 0; i <= 4; i++) {
        const gx = (mL + (pW * i) / 4).toFixed(1);
        grid += '<line x1="' + gx + '" y1="' + mT + '" x2="' + gx + '" y2="' + (mT + pH) + '" stroke="rgba(148,179,204,0.14)" stroke-dasharray="3,4" />';
      }
      const refLevels = [
        { v: eye.steadyHighMv, lbl: Math.round(eye.steadyHighMv) + 'mV', col: 'rgba(148,179,204,0.40)' },
        { v: eye.steadyHighMv * 0.5, lbl: Math.round(eye.steadyHighMv * 0.5) + 'mV', col: 'rgba(94,230,210,0.42)' },
        { v: 0, lbl: '0mV', col: 'rgba(148,179,204,0.40)' }
      ];
      let refs = '';
      for (const rl of refLevels) {
        const y = mapY(rl.v).toFixed(1);
        refs += '<line x1="' + mL + '" y1="' + y + '" x2="' + (mL + pW) + '" y2="' + y + '" stroke="' + rl.col + '" stroke-dasharray="4,4" />';
        refs += '<text x="' + (mL - 6) + '" y="' + (Number(y) + 3) + '" fill="#a3b5c7" font-size="10.5" text-anchor="end" font-family="Inter,Segoe UI,sans-serif">' + rl.lbl + '</text>';
      }
      let aperture = '';
      if (eye.eyeHeightMv > 20 && eye.effectiveEyeWidthPs > 10) {
        const cxFrac = (eye.bestSamplePhasePct || 50) / 100;
        const wFrac = Math.min(0.95, eye.effectiveEyeWidthPs / Math.max(1, eye.uiPs));
        const ax1 = mL + Math.max(0, cxFrac - wFrac / 2) * pW;
        const ax2 = mL + Math.min(1, cxFrac + wFrac / 2) * pW;
        const ay1 = mapY(eye.steadyHighMv * 0.5 + eye.eyeHeightMv / 2);
        const ay2 = mapY(eye.steadyHighMv * 0.5 - eye.eyeHeightMv / 2);
        aperture = '<rect x="' + ax1.toFixed(1) + '" y="' + ay1.toFixed(1) + '" width="' + Math.max(2, ax2 - ax1).toFixed(1) + '" height="' + Math.max(2, ay2 - ay1).toFixed(1) + '" fill="rgba(94,230,210,0.14)" stroke="rgba(94,230,210,0.55)" stroke-dasharray="3,2" rx="3" />';
      }
      const drawTraces = (eObj, strokeCol, opacity) => (eObj.eyeTraces || []).map((tr) => {
        const n = tr.length;
        const d = tr.map((v, i) => (i === 0 ? 'M' : 'L') + (mL + (i / (n - 1)) * pW).toFixed(1) + ',' + mapY(v).toFixed(1)).join(' ');
        return '<path d="' + d + '" fill="none" stroke="' + strokeCol + '" stroke-width="1.45" stroke-opacity="' + opacity + '" />';
      }).join('');
      const clipId = 'eyeclip-' + idSuffix;
      return '<div class="eye-svg-wrap" data-minv="' + minV + '" data-maxv="' + maxV + '" data-ui="' + eye.uiPs + '" data-ml="' + mL + '" data-pw="' + pW + '" data-mt="' + mT + '" data-ph="' + pH + '">' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">' +
          '<defs><clipPath id="' + clipId + '"><rect x="' + mL + '" y="' + mT + '" width="' + pW + '" height="' + pH + '" /></clipPath></defs>' +
          '<rect x="' + mL + '" y="' + mT + '" width="' + pW + '" height="' + pH + '" fill="#0d1926" stroke="#223548" />' +
          grid + refs +
          '<g clip-path="url(#' + clipId + ')">' + aperture + (overlayEye ? drawTraces(overlayEye, '#f59e0b', 0.40) : '') + drawTraces(eye, color, overlayEye ? 0.72 : 0.58) + '</g>' +
          '<line class="xhair-x" x1="0" y1="' + mT + '" x2="0" y2="' + (mT + pH) + '" stroke="#5ee6d2" stroke-width="1" stroke-dasharray="3,3" style="display:none" />' +
          '<line class="xhair-y" x1="' + mL + '" y1="0" x2="' + (mL + pW) + '" y2="0" stroke="#5ee6d2" stroke-width="1" stroke-dasharray="3,3" style="display:none" />' +
          '<text x="' + (mL + pW / 2) + '" y="' + (H - 9) + '" fill="#9cb0c4" font-size="11" text-anchor="middle">1 UI = ' + eye.uiPs.toFixed(1) + ' ps (' + eye.dataRateMtps + ' MT/s)</text>' +
        '</svg><div class="eye-readout"></div></div>';
    }

    function buildStepSvgHtml(bEye, aEye) {
      const W = 920, H = 270, mL = 58, mR = 20, mT = 22, mB = 34;
      const pW = W - mL - mR, pH = H - mT - mB;
      const bArr = bEye.stepPreviewMv || [], aArr = aEye?.stepPreviewMv || [];
      const n = Math.max(bArr.length, aArr.length, 2), maxT = (n - 1) * (bEye.dtPs || 20);
      const allPts = [...bArr, ...aArr, bEye.steadyHighMv * 1.15, 0];
      const maxV = Math.max(...allPts) * 1.1, minV = Math.min(...allPts, -40) - 30;
      const mapX = (i) => mL + (i / (n - 1)) * pW;
      const mapY = (v) => mT + pH * (1 - (v - minV) / (maxV - minV));
      const toPath = (arr) => arr.map((v, i) => (i === 0 ? 'M' : 'L') + mapX(i).toFixed(1) + ',' + mapY(v).toFixed(1)).join(' ');
      return '<div class="eye-svg-wrap" data-minv="' + minV + '" data-maxv="' + maxV + '" data-ui="' + maxT + '" data-ml="' + mL + '" data-pw="' + pW + '" data-mt="' + mT + '" data-ph="' + pH + '">' +
        '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">' +
          '<defs><clipPath id="stepclip"><rect x="' + mL + '" y="' + mT + '" width="' + pW + '" height="' + pH + '" /></clipPath></defs>' +
          '<rect x="' + mL + '" y="' + mT + '" width="' + pW + '" height="' + pH + '" fill="#0d1926" stroke="#223548" />' +
          '<g clip-path="url(#stepclip)"><path d="' + toPath(bArr) + '" fill="none" stroke="#f59e0b" stroke-width="2.2" />' +
          (aArr.length ? '<path d="' + toPath(aArr) + '" fill="none" stroke="#5ee6d2" stroke-width="2.4" />' : '') + '</g>' +
          '<line class="xhair-x" x1="0" y1="' + mT + '" x2="0" y2="' + (mT + pH) + '" stroke="#5ee6d2" stroke-width="1" stroke-dasharray="3,3" style="display:none" />' +
          '<line class="xhair-y" x1="' + mL + '" y1="0" x2="' + (mL + pW) + '" y2="0" stroke="#5ee6d2" stroke-width="1" stroke-dasharray="3,3" style="display:none" />' +
          '<text x="' + (mL + 10) + '" y="' + (mT + 15) + '" fill="#f59e0b" font-size="12">━━ 优化前 (过冲 ' + bEye.overshootPct + '%)</text>' +
          (aEye ? '<text x="' + (mL + 210) + '" y="' + (mT + 15) + '" fill="#5ee6d2" font-size="12">━━ 优化后 (过冲 ' + aEye.overshootPct + '%)</text>' : '') +
        '</svg><div class="eye-readout"></div></div>';
    }

    function wireCrosshairs(container) {
      container.querySelectorAll('.eye-svg-wrap').forEach((wrap) => {
        const svg = wrap.querySelector('svg');
        const lx = svg.querySelector('.xhair-x'), ly = svg.querySelector('.xhair-y'), ro = wrap.querySelector('.eye-readout');
        const mL = Number(wrap.dataset.ml), pW = Number(wrap.dataset.pw), mT = Number(wrap.dataset.mt), pH = Number(wrap.dataset.ph);
        const minV = Number(wrap.dataset.minv), maxV = Number(wrap.dataset.maxv), ui = Number(wrap.dataset.ui);
        const vb = svg.viewBox.baseVal;
        svg.addEventListener('mousemove', (e) => {
          const r = svg.getBoundingClientRect();
          const x = ((e.clientX - r.left) / r.width) * vb.width;
          const y = ((e.clientY - r.top) / r.height) * vb.height;
          if (x < mL || x > mL + pW || y < mT || y > mT + pH) { lx.style.display = ly.style.display = ro.style.display = 'none'; return; }
          lx.setAttribute('x1', x); lx.setAttribute('x2', x); ly.setAttribute('y1', y); ly.setAttribute('y2', y);
          lx.style.display = ly.style.display = ro.style.display = 'block';
          ro.textContent = 't = ' + (((x - mL) / pW) * ui).toFixed(1) + ' ps · V = ' + (maxV - ((y - mT) / pH) * (maxV - minV)).toFixed(0) + ' mV';
        });
        svg.addEventListener('mouseleave', () => { lx.style.display = ly.style.display = ro.style.display = 'none'; });
      });
    }

    function buildSweepTrendSvg(sorted, bestOhm, selectedOhm) {
      // Vertically stacked dual-subplot SVG sharing a proportional Ohm X-axis (ZERO unscaled overlays!)
      const W = 760, H = 316, mL = 62, mR = 24;
      const pW = W - mL - mR;
      const minOhm = Math.min(0, ...sorted.map((s) => s.seriesResistorOhm));
      const maxOhm = Math.max(47, ...sorted.map((s) => s.seriesResistorOhm));
      const mapX = (ohm) => mL + ((ohm - minOhm) / Math.max(1, maxOhm - minOhm)) * pW;

      // Top subplot: Step Overshoot (%)
      const ovTop = 30, ovH = 102, ovBot = ovTop + ovH;
      const maxOvVal = Math.max(40, ...sorted.map((s) => s.overshootPct));
      const ovCeiling = Math.ceil((maxOvVal + 6) / 10) * 10;
      const mapYOv = (v) => ovTop + ovH * (1 - Math.max(0, v) / Math.max(10, ovCeiling));
      const ovStep = ovCeiling <= 50 ? 10 : 20;
      let ovGrid = '';
      for (let v = 0; v <= ovCeiling; v += ovStep) {
        const y = mapYOv(v).toFixed(1);
        ovGrid += '<line x1="' + mL + '" y1="' + y + '" x2="' + (mL + pW) + '" y2="' + y + '" stroke="rgba(97,113,132,0.18)" stroke-dasharray="' + (v === 0 ? 'none' : '3,3') + '" />';
        ovGrid += '<text x="' + (mL - 8) + '" y="' + (Number(y) + 3.5) + '" text-anchor="end" fill="#617184" font-size="11" font-family="Inter,Segoe UI,sans-serif">' + v + '%</text>';
      }

      // Bottom subplot: Composite Score (分) — extra headroom prevents label-vs-dot collisions!
      const scTop = 168, scH = 104, scBot = scTop + scH;
      const scores = sorted.map((s) => s.score);
      const minSc = Math.floor(Math.min(0, ...scores) / 20) * 20;
      const maxSc = Math.ceil((Math.max(100, ...scores) + 20) / 20) * 20;
      const mapYSc = (v) => scTop + scH * (1 - (v - minSc) / Math.max(20, maxSc - minSc));
      const scSpan = maxSc - minSc;
      const scStep = scSpan <= 120 ? 30 : 40;
      let scGrid = '';
      for (let v = minSc; v <= maxSc; v += scStep) {
        const y = mapYSc(v).toFixed(1);
        scGrid += '<line x1="' + mL + '" y1="' + y + '" x2="' + (mL + pW) + '" y2="' + y + '" stroke="rgba(97,113,132,0.18)" stroke-dasharray="' + (v === 0 ? 'none' : '3,3') + '" />';
        scGrid += '<text x="' + (mL - 8) + '" y="' + (Number(y) + 3.5) + '" text-anchor="end" fill="#617184" font-size="11" font-family="Inter,Segoe UI,sans-serif">' + v + '</text>';
      }

      const ovPath = sorted.map((s, i) => (i === 0 ? 'M' : 'L') + mapX(s.seriesResistorOhm).toFixed(1) + ',' + mapYOv(s.overshootPct).toFixed(1)).join(' ');
      const scPath = sorted.map((s, i) => (i === 0 ? 'M' : 'L') + mapX(s.seriesResistorOhm).toFixed(1) + ',' + mapYSc(s.score).toFixed(1)).join(' ');

      let ovPts = '', scPts = '', xTicks = '', selGuide = '';
      sorted.forEach((s) => {
        const x = mapX(s.seriesResistorOhm);
        const yO = mapYOv(s.overshootPct);
        const yS = mapYSc(s.score);
        const isSel = s.seriesResistorOhm === selectedOhm;
        const isBest = s.seriesResistorOhm === bestOhm;
        const ovLblY = (yO - ovTop < 18) ? (yO + 17) : (yO - 10);
        const scLblY = (yS - scTop < 22) ? (yS + 19) : (yS - 12);

        if (isSel) {
          selGuide += '<line x1="' + x.toFixed(1) + '" y1="' + ovTop + '" x2="' + x.toFixed(1) + '" y2="' + scBot + '" stroke="rgba(8,127,140,0.45)" stroke-width="1.5" stroke-dasharray="4,3" />';
        }
        ovPts += '<g class="sweep-pt" data-ohm="' + s.seriesResistorOhm + '">' +
          '<rect x="' + (x - 18).toFixed(1) + '" y="' + ovTop + '" width="36" height="' + ovH + '" fill="transparent" />' +
          (isSel ? '<circle cx="' + x.toFixed(1) + '" cy="' + yO.toFixed(1) + '" r="9.5" fill="rgba(217,119,6,0.20)" />' : '') +
          '<circle cx="' + x.toFixed(1) + '" cy="' + yO.toFixed(1) + '" r="' + (isSel ? 5.5 : 4.2) + '" fill="#d97706" stroke="#ffffff" stroke-width="1.8" />' +
          (isSel || isBest ? '<text x="' + x.toFixed(1) + '" y="' + ovLblY.toFixed(1) + '" text-anchor="middle" fill="#b45309" font-size="11" font-weight="700" font-family="Inter,Segoe UI,sans-serif">' + s.overshootPct + '%</text>' : '') +
        '</g>';

        scPts += '<g class="sweep-pt" data-ohm="' + s.seriesResistorOhm + '">' +
          '<rect x="' + (x - 18).toFixed(1) + '" y="' + scTop + '" width="36" height="' + scH + '" fill="transparent" />' +
          (isBest ? '<circle cx="' + x.toFixed(1) + '" cy="' + yS.toFixed(1) + '" r="9.5" fill="none" stroke="#16835c" stroke-width="1.6" stroke-dasharray="2,2" />' : '') +
          (isSel ? '<circle cx="' + x.toFixed(1) + '" cy="' + yS.toFixed(1) + '" r="8.5" fill="rgba(8,127,140,0.20)" />' : '') +
          '<circle cx="' + x.toFixed(1) + '" cy="' + yS.toFixed(1) + '" r="' + (isSel ? 5.8 : 4.4) + '" fill="' + (isBest ? '#16835c' : '#087f8c') + '" stroke="#ffffff" stroke-width="1.8" />' +
          (isSel || isBest ? '<text x="' + x.toFixed(1) + '" y="' + scLblY.toFixed(1) + '" text-anchor="middle" fill="' + (isBest ? '#16835c' : '#087f8c') + '" font-size="11" font-weight="700" font-family="Inter,Segoe UI,sans-serif">' + s.score + '</text>' : '') +
        '</g>';

        xTicks += '<line x1="' + x.toFixed(1) + '" y1="' + scBot + '" x2="' + x.toFixed(1) + '" y2="' + (scBot + 5) + '" stroke="rgba(97,113,132,0.5)" />' +
          '<text x="' + x.toFixed(1) + '" y="' + (scBot + 19) + '" text-anchor="middle" font-size="11.5" font-weight="' + (isSel || isBest ? '700' : '500') + '" fill="' + (isSel ? '#087f8c' : isBest ? '#16835c' : '#617184') + '" font-family="Inter,Segoe UI,sans-serif">' + s.seriesResistorOhm + ' Ω</text>';
      });

      return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="串联端接阻值与过冲/评分双子图趋势" xmlns="http://www.w3.org/2000/svg">' +
        selGuide +
        '<g data-subplot="overshoot">' +
          '<text x="' + mL + '" y="16" fill="#b45309" font-size="12.5" font-weight="650">阶跃过冲 (%) · 越低越稳</text>' +
          '<text x="' + (W - mR) + '" y="16" text-anchor="end" fill="#617184" font-size="11.5">共享横轴：按实际阻值 (Ω) 比例排布</text>' +
          '<rect x="' + mL + '" y="' + ovTop + '" width="' + pW + '" height="' + ovH + '" fill="none" stroke="rgba(97,113,132,0.22)" />' +
          ovGrid +
          '<path d="' + ovPath + '" fill="none" stroke="#d97706" stroke-width="2.2" />' +
          ovPts +
        '</g>' +
        '<g data-subplot="score">' +
          '<text x="' + mL + '" y="' + (scTop - 10) + '" fill="#087f8c" font-size="12.5" font-weight="650">综合评分 (分) · 越高越优</text>' +
          '<text x="' + (W - mR) + '" y="' + (scTop - 10) + '" text-anchor="end" fill="#16835c" font-size="11.5">虚线圈 = 推荐 ' + bestOhm + ' Ω · 实线光标 = 当前查看 ' + selectedOhm + ' Ω</text>' +
          '<rect x="' + mL + '" y="' + scTop + '" width="' + pW + '" height="' + scH + '" fill="none" stroke="rgba(97,113,132,0.22)" />' +
          scGrid +
          '<path d="' + scPath + '" fill="none" stroke="#087f8c" stroke-width="2.4" />' +
          scPts +
        '</g>' +
        xTicks +
        '<text x="' + (mL + pW / 2) + '" y="' + (H - 6) + '" text-anchor="middle" fill="#617184" font-size="11.5">串联端接电阻值 (Ω)</text>' +
      '</svg>';
    }

    function renderEyeWorkbench() {
      const sel = document.getElementById('eye-channel-select');
      if (D.channels.length === 0) {
        document.getElementById('eye-stage').innerHTML = '<div style="color:var(--muted);padding:12px">当前工程未生成通道眼图仿真。</div>';
        sel.style.display = 'none';
        return;
      }
      if (!sel.dataset.init) {
        sel.innerHTML = D.channels.map((c, idx) =>
          '<option value="' + idx + '">' + escH(c.netName + ' → ' + c.targetDesignator) + '</option>'
        ).join('');
        sel.dataset.init = '1';
        sel.addEventListener('change', () => { state.eyeIdx = Number(sel.value); renderEyeWorkbench(); });
        document.querySelectorAll('#eye-view-group button').forEach((b) => {
          b.addEventListener('click', () => {
            state.eyeView = b.dataset.view;
            document.querySelectorAll('#eye-view-group button').forEach((x) => x.classList.toggle('active', x === b));
            renderEyeWorkbench();
          });
        });
      }

      const ch = D.channels[state.eyeIdx] || D.channels[0];
      const stageEl = document.getElementById('eye-stage');
      if (state.eyeView === 'step') {
        stageEl.innerHTML = '<div class="eye-box"><div class="eye-box-head"><div class="eye-box-title">阶跃响应 — ' + escH(ch.netName) + ' → ' + escH(ch.targetDesignator) + '</div></div>' + buildStepSvgHtml(ch.beforeEye, ch.afterEye) + '</div>';
      } else if (state.eyeView === 'overlay' && ch.afterEye) {
        stageEl.innerHTML = '<div class="eye-box"><div class="eye-box-head"><div class="eye-box-title">叠加对比（橙：优化前 · 青：优化后）</div></div>' + buildEyeSvgHtml(ch.afterEye, '#5ee6d2', ch.beforeEye, 'ov') + '</div>';
      } else {
        const sharedRange = computeSharedVoltageRange([ch.beforeEye, ch.afterEye]);
        let html = '<div class="eye-grid">';
        html += '<div class="eye-box"><div class="eye-box-head"><div class="eye-box-title">优化前</div><span class="tag ' + (ch.beforeEye.overshootPct > 15 ? 'err' : 'neutral') + '">R=' + ch.beforeEye.seriesResistorOhm + ' Ω · 过冲 ' + ch.beforeEye.overshootPct + '%</span></div>' + buildEyeSvgHtml(ch.beforeEye, '#f59e0b', null, 'b', sharedRange) + '</div>';
        if (ch.afterEye) {
          html += '<div class="eye-box"><div class="eye-box-head"><div class="eye-box-title">优化后</div><span class="tag ok">R=' + ch.afterEye.seriesResistorOhm + ' Ω · 过冲 ' + ch.afterEye.overshootPct + '%</span></div>' + buildEyeSvgHtml(ch.afterEye, '#5ee6d2', null, 'a', sharedRange) + '</div>';
        }
        html += '</div>';
        stageEl.innerHTML = html;
      }
      wireCrosshairs(stageEl);

      // Single clean Result Comparison Table (zero mobile clipping + honest trade-off disclosure!)
      const cmpWrap = document.getElementById('eye-cmp-wrap');
      const bE = ch.beforeEye, aE = ch.afterEye;
      if (bE && aE) {
        const dOv = +(aE.overshootPct - bE.overshootPct).toFixed(1);
        const dEw = +(aE.effectiveEyeWidthPs - bE.effectiveEyeWidthPs).toFixed(1);
        const dEhPct = bE.eyeHeightMv > 0 ? +(((aE.eyeHeightMv - bE.eyeHeightMv) / bE.eyeHeightMv) * 100).toFixed(1) : 0;
        const dR = aE.seriesResistorOhm - bE.seriesResistorOhm;
        const notes = [];
        if (dOv < -1) notes.push('过冲得到抑制');
        if (dEw > 1) notes.push('有效眼宽增加 ' + dEw + ' ps');
        if (dEhPct < -2) notes.push('同时眼高下降 ' + Math.abs(dEhPct) + '%（串联阻尼的典型幅度权衡）');
        const conclusion = notes.length ? notes.join('，') + '。' : '波形与端接状态保持稳定。';
        cmpWrap.innerHTML =
          '<div class="tbl-wrap"><table>' +
            '<thead><tr><th>指标</th><th>优化前</th><th>优化后</th><th>变化</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>过冲</td><td class="mono">' + bE.overshootPct + '%</td><td class="mono">' + aE.overshootPct + '%</td><td class="mono ' + (dOv < 0 ? 'c-ok' : '') + '">' + (dOv < 0 ? '↓ ' + Math.abs(dOv) + ' pp' : dOv > 0 ? '↑ ' + dOv + ' pp' : '持平') + '</td></tr>' +
              '<tr><td>有效眼宽</td><td class="mono">' + bE.effectiveEyeWidthPs + ' ps</td><td class="mono">' + aE.effectiveEyeWidthPs + ' ps</td><td class="mono ' + (dEw > 0 ? 'c-ok' : '') + '">' + (dEw > 0 ? '↑ ' + dEw + ' ps' : dEw < 0 ? '↓ ' + Math.abs(dEw) + ' ps' : '持平') + '</td></tr>' +
              '<tr><td>眼高</td><td class="mono">' + bE.eyeHeightMv + ' mV</td><td class="mono">' + aE.eyeHeightMv + ' mV</td><td class="mono ' + (dEhPct < -2 ? 'c-warn' : '') + '">' + (dEhPct < 0 ? '↓ ' + Math.abs(dEhPct) + '%' : dEhPct > 0 ? '↑ ' + dEhPct + '%' : '持平') + '</td></tr>' +
              '<tr><td>串联电阻</td><td class="mono">' + bE.seriesResistorOhm + ' Ω</td><td class="mono">' + aE.seriesResistorOhm + ' Ω</td><td class="mono">' + (dR > 0 ? '+' + dR + ' Ω' : dR < 0 ? dR + ' Ω' : '未变更') + '</td></tr>' +
            '</tbody>' +
          '</table></div>' +
          '<p class="eye-summary-line">' + escH(conclusion) + '</p>' +
          '<details class="eye-extra"><summary>详细参数</summary><div class="eye-extra-grid">' +
            '<div class="eye-extra-item"><span>纯波形眼宽</span><b>' + bE.waveformEyeWidthPs + ' → ' + aE.waveformEyeWidthPs + ' ps</b></div>' +
            '<div class="eye-extra-item"><span>扣除偏斜</span><b>' + bE.skewPenaltyPs + ' → ' + aE.skewPenaltyPs + ' ps</b></div>' +
            '<div class="eye-extra-item"><span>50% 交越时延 t50</span><b>' + bE.t50DelayPs + ' → ' + aE.t50DelayPs + ' ps</b></div>' +
            '<div class="eye-extra-item"><span>眼高摆幅占比</span><b>' + bE.eyeHeightPct + '% → ' + aE.eyeHeightPct + '%</b></div>' +
          '</div></details>';
      } else if (bE) {
        cmpWrap.innerHTML =
          '<div class="tbl-wrap"><table><thead><tr><th>过冲</th><th>有效眼宽</th><th>眼高</th><th>串联电阻</th></tr></thead>' +
          '<tbody><tr><td class="mono">' + bE.overshootPct + '%</td><td class="mono">' + bE.effectiveEyeWidthPs + ' ps</td><td class="mono">' + bE.eyeHeightMv + ' mV</td><td class="mono">' + bE.seriesResistorOhm + ' Ω</td></tr></tbody></table></div>';
      } else {
        cmpWrap.innerHTML = '';
      }

      // Interactive Dual-Subplot 6-Point Termination Trend Chart + Mouse/Touch/Keyboard Candidate Bar
      const swPanel = document.getElementById('sweep-panel');
      if (ch.terminationSweep && ch.terminationSweep.length > 0) {
        const sorted = [...ch.terminationSweep].sort((a, b) => a.seriesResistorOhm - b.seriesResistorOhm);
        if (state.selectedSweepOhm == null || !sorted.some((x) => x.seriesResistorOhm === state.selectedSweepOhm)) {
          state.selectedSweepOhm = ch.recommendedSeriesOhm;
        }
        const recRow = sorted.find((x) => x.seriesResistorOhm === ch.recommendedSeriesOhm);
        const ehDropPct = bE && aE && bE.eyeHeightMv > 0 ? +(((bE.eyeHeightMv - aE.eyeHeightMv) / bE.eyeHeightMv) * 100).toFixed(1) : 0;
        const condNoteHtml = recRow && aE
          ? '<div class="sweep-cond-note"><b>条件对照：</b>下方扫参基于<b>原始走线</b>（原始走线，' + recRow.seriesResistorOhm + ' Ω，过冲 ' + recRow.overshootPct + '%）；上方“优化后”眼图为<b>改线及端接联合优化</b>结果（过冲 ' + aE.overshootPct + '%' + (ehDropPct > 1 ? '，同时眼高下降 ' + ehDropPct + '%' : '') + '）。</div>'
          : '<div class="sweep-cond-note"><b>扫描条件：</b>基于当前提取走线拓扑，在 6 个标准串联阻值档位下评估过冲与眼图权衡。</div>';

        const renderSweepPanel = (focusOhm = null) => {
          const curSw = sorted.find((x) => x.seriesResistorOhm === state.selectedSweepOhm) || sorted[0];
          const isBest = curSw.seriesResistorOhm === ch.recommendedSeriesOhm;
          const note = isBest
            ? '推荐档位：过冲与眼图张开度取得最佳平衡。'
            : curSw.seriesResistorOhm < ch.recommendedSeriesOhm
              ? '欠阻尼区间：源端阻尼不足，反射导致过冲升高。'
              : '过阻尼区间：上升沿变缓，眼高与眼宽开始收缩。';
          const pickerBtns = sorted.map((s) => {
            const selB = s.seriesResistorOhm === state.selectedSweepOhm;
            const recB = s.seriesResistorOhm === ch.recommendedSeriesOhm;
            return '<button type="button" class="sweep-chip' + (recB ? ' is-rec' : '') + (selB ? ' is-sel' : '') + '" role="radio" aria-checked="' + (selB ? 'true' : 'false') + '" data-ohm="' + s.seriesResistorOhm + '">' +
              s.seriesResistorOhm + ' Ω' + (recB ? '<span class="rec-dot">推荐</span>' : '') +
            '</button>';
          }).join('');

          swPanel.style.display = 'block';
          swPanel.innerHTML =
            '<div class="sweep-head">' +
              '<div class="sweep-title">串联端接电阻趋势（基于原始走线）</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
                '<span class="tag ok">推荐：' + ch.recommendedSeriesOhm + ' Ω' + (ch.seriesResistorDesignator ? ' (' + escH(ch.seriesResistorDesignator) + ')' : '') + '</span>' +
                '<span class="tag accent">当前查看：' + curSw.seriesResistorOhm + ' Ω</span>' +
              '</div>' +
            '</div>' +
            condNoteHtml +
            '<div class="sweep-chart-box">' + buildSweepTrendSvg(sorted, ch.recommendedSeriesOhm, state.selectedSweepOhm) + '</div>' +
            '<div class="sweep-picker" role="radiogroup" aria-label="选择端接阻值">' + pickerBtns + '</div>' +
            '<div class="sweep-detail">' +
              '<div><strong>' + curSw.seriesResistorOhm + ' Ω' + (isBest ? '（推荐）' : '（当前选中）') + '：</strong>' + note + '</div>' +
              '<div class="mono">过冲 <b>' + curSw.overshootPct + '%</b> · 眼高 <b>' + curSw.eyeHeightMv + ' mV</b> · 眼宽 <b>' + curSw.waveformEyeWidthPs + ' ps</b> · 评分 <b class="c-accent">' + curSw.score + '</b></div>' +
            '</div>';

          const selectOhm = (ohm, moveFocus = false) => {
            state.selectedSweepOhm = ohm;
            renderSweepPanel(moveFocus ? ohm : null);
          };
          swPanel.querySelectorAll('.sweep-pt').forEach((g) => {
            g.addEventListener('click', () => selectOhm(Number(g.dataset.ohm), false));
          });
          swPanel.querySelectorAll('.sweep-chip').forEach((btn, idx) => {
            btn.addEventListener('click', () => selectOhm(Number(btn.dataset.ohm), false));
            btn.addEventListener('keydown', (e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                const next = sorted[(idx + 1) % sorted.length];
                selectOhm(next.seriesResistorOhm, true);
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                const prev = sorted[(idx - 1 + sorted.length) % sorted.length];
                selectOhm(prev.seriesResistorOhm, true);
              } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectOhm(Number(btn.dataset.ohm), true);
              }
            });
          });
          if (focusOhm !== null) {
            const targetBtn = swPanel.querySelector('.sweep-chip[data-ohm="' + focusOhm + '"]');
            if (targetBtn) {
              targetBtn.focus();
              targetBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
          }
        };
        renderSweepPanel();
      } else {
        swPanel.style.display = 'none';
      }
    }

    // 5. Network Audit Table & Slide-Over Drawer
    function initTableControls() {
      const filters = [
        ['ALL', '全部 (' + D.nets.length + ')'],
        ['TUNED', '已优化 (' + D.nets.filter((n) => n.tuned).length + ')'],
        ['BLOCKED', '布线受阻 (' + D.nets.filter((n) => n.blocked).length + ')'],
        ['SPLIT', '跨分割 (' + D.nets.filter((n) => n.hasSplitCrossing).length + ')']
      ];
      const fc = document.getElementById('tbl-filter-chips');
      fc.innerHTML = filters.map(([k, lbl]) =>
        '<button class="ui-btn compact' + (state.tblFilter === k ? ' active' : '') + '" data-f="' + k + '">' + lbl + '</button>'
      ).join('');
      fc.querySelectorAll('button').forEach((b) => {
        b.addEventListener('click', () => {
          state.tblFilter = b.dataset.f;
          fc.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
          renderTable();
        });
      });
      document.getElementById('tbl-search').addEventListener('input', (e) => { state.tblSearch = e.target.value.trim().toLowerCase(); renderTable(); });
      document.querySelectorAll('#sec-table th[data-col]').forEach((th) => {
        th.addEventListener('click', () => {
          const col = th.dataset.col;
          if (state.tblSortCol === col) state.tblSortDir *= -1;
          else { state.tblSortCol = col; state.tblSortDir = col === 'netName' || col === 'group' ? 1 : -1; }
          renderTable();
        });
      });
    }

    function renderTable() {
      let rows = D.nets.filter((n) => {
        if (state.tblFilter === 'TUNED' && !n.tuned) return false;
        if (state.tblFilter === 'BLOCKED' && !n.blocked) return false;
        if (state.tblFilter === 'SPLIT' && !n.hasSplitCrossing) return false;
        if (state.tblSearch && !(n.netName + ' ' + n.group + ' ' + n.role + ' ' + n.topologyType).toLowerCase().includes(state.tblSearch)) return false;
        return true;
      });
      rows.sort((a, b) => typeof a[state.tblSortCol] === 'string'
        ? a[state.tblSortCol].localeCompare(b[state.tblSortCol]) * state.tblSortDir
        : ((a[state.tblSortCol] || 0) - (b[state.tblSortCol] || 0)) * state.tblSortDir);
      document.getElementById('tbl-count').textContent = rows.length + ' / ' + D.nets.length + ' 条网络';
      const tbody = document.getElementById('tbl-body');
      tbody.innerHTML = rows.map((n) => {
        const tags = [];
        if (n.tuned) tags.push('<span class="tag ok">已优化</span>');
        if (n.blocked) tags.push('<span class="tag warn">布线受阻</span>');
        if (n.hasSplitCrossing) tags.push('<span class="tag err">跨分割</span>');
        if (n.disconnectedSinks.length > 0) tags.push('<span class="tag err">断路</span>');
        if (tags.length === 0) tags.push('<span class="tag neutral">正常</span>');
        return '<tr class="' + (state.selectedNet === n.netName ? 'selected' : '') + '" data-net="' + escH(n.netName) + '">' +
          '<td class="mono" style="font-weight:600">' + escH(n.netName) + '</td>' +
          '<td>' + escH(n.group) + ' <span style="color:var(--muted)">/ ' + escH(n.role) + '</span></td>' +
          '<td class="mono">' + escH(n.topologyType) + '</td>' +
          '<td class="mono">' + (D.meta.hasTuning ? n.beforePlanarMm.toFixed(2) + ' → <b>' + n.afterPlanarMm.toFixed(2) + '</b>' : '<b>' + n.afterPlanarMm.toFixed(2) + '</b>') + ' mm</td>' +
          '<td class="mono">' + (D.meta.hasTuning ? n.beforePs + ' → <b class="c-accent">' + n.afterPs + '</b>' : '<b class="c-accent">' + n.afterPs + '</b>') + ' ps</td>' +
          '<td class="mono">' + n.viaCount + ' 孔 (' + n.viaDelayPs + ' ps)</td>' +
          '<td class="mono ' + (n.hasSplitCrossing ? 'c-err' : '') + '">' + (n.splitCrossMm > 0 ? n.splitCrossMm + ' mm' : '0') + '</td>' +
          '<td class="mono ' + (n.rssNextPct > 5.5 ? 'c-warn' : '') + '">' + n.rssNextPct + '%</td>' +
          '<td>' + tags.join(' ') + '</td>' +
        '</tr>';
      }).join('');
      tbody.querySelectorAll('tr').forEach((tr) => tr.addEventListener('click', () => selectNet(tr.dataset.net, true)));
    }

    // 6. Collapsible Engineering Details (Budgets + Stackup + 5-Corner PVT + Logs + Verification)
    function renderEngineeringDetails() {
      const b = D.beforeSummary, a = D.afterSummary, bud = D.meta.profile.budgetsPs, app = D.applicability || {};
      const budgetCard = (label, applicable, absentTxt, bVal, aVal, budget) => {
        if (!applicable) {
          return '<div class="b-item"><div class="b-top"><span>' + label + '</span><span class="tag neutral">不适用</span></div>' +
            '<div class="b-val" style="color:var(--muted)">不适用</div><div class="b-sub"><span>' + escH(absentTxt) + '</span><span>≤ ' + budget + ' ps</span></div></div>';
        }
        const rawPct = budget > 0 ? Math.round((aVal / budget) * 100) : 0;
        const ok = aVal <= budget;
        const valHtml = D.meta.hasTuning ? bVal + ' → <span class="' + (ok ? 'c-ok' : 'c-err') + '">' + aVal + ' ps</span>' : '<span class="' + (ok ? 'c-ok' : 'c-err') + '">' + aVal + ' ps</span>';
        return '<div class="b-item"><div class="b-top"><span>' + label + '</span><span class="tag ' + (ok ? 'ok' : 'err') + '">' + (ok ? '达标' : '超限 ' + rawPct + '%') + '</span></div>' +
          '<div class="b-val">' + valHtml + '</div>' +
          '<div class="b-sub"><span>限值 ≤ ' + budget + ' ps</span><span class="mono">' + rawPct + '%</span></div>' +
          '<div class="gauge"><i style="width:' + Math.min(100, Math.max(aVal > 0 ? 4 : 0, rawPct)) + '%;background:' + (ok ? 'var(--ok)' : 'var(--err)') + '"></i></div></div>';
      };

      const budgetsHtml =
        '<div><h3 class="sub-h"><span>JEDEC 时序预算</span></h3><div class="budget-grid">' +
          budgetCard('字节组 DQ↔DQS', app.byteLane, '无字节组', b.byteLaneWorstSkewPs, a.byteLaneWorstSkewPs, bud.byteLaneDqToDqsMaxPs) +
          budgetCard('差分对内偏斜', app.intraPair, '无差分对', b.intraPairWorstSkewPs, a.intraPairWorstSkewPs, bud.intraPairMaxPs) +
          budgetCard('地址相对时钟', app.addrCmd, '无地址组', b.addrCmdWorstSkewPs, a.addrCmdWorstSkewPs, bud.addrCmdToCkMaxPs) +
          budgetCard('T 分支两臂时差', app.tBranch, '无 T 分支', b.tBranchWorstAsymPs, a.tBranchWorstAsymPs, bud.tBranchAsymMaxPs) +
        '</div></div>';

      const stackHtml =
        '<div><h3 class="sub-h"><span>叠层物理剖面（' + escH(D.meta.stackup.name) + '）</span><span class="mono" style="font-size:13px;color:var(--muted);font-weight:400">板厚 ' + D.meta.stackup.totalThicknessMm + ' mm</span></h3>' +
        '<div class="stackup-bar" id="stackup-bar">' +
          (D.meta.stackup.layers || []).map((l) => {
            const isPlane = l.role === 'PLANE';
            const vpStr = l.vpMmPerNs ? (l.vpMmPerNs + ' mm/ns · ' + l.delayPsPerMm + ' ps/mm') : (isPlane ? '参考平面' : '无 DDR 走线');
            const z0Str = l.z0 ? ('Z₀ ≈ ' + l.z0 + ' Ω') : ('εr=' + l.er);
            return '<div class="stack-layer" data-lid="' + l.layerId + '">' +
              '<div class="sl-top"><span><i class="sl-dot" style="background:' + getLayerColor(l.layerId) + '"></i>' + escH(getLayerName(l.layerId)) + '</span><span class="tag neutral">' + (isPlane ? '平面' : l.kind === 'MICROSTRIP' ? '微带' : '带状') + '</span></div>' +
              '<div class="sl-meta">' + vpStr + '</div><div class="sl-meta">' + z0Str + ' · 铜厚 ' + (l.cuMm * 1000).toFixed(0) + ' μm</div></div>';
          }).join('') +
        '</div></div>';

      let sensHtml = '';
      if (D.sensitivity && D.sensitivity.corners?.length) {
        const sn = D.sensitivity;
        const zCards = (sn.impedanceEnvelope || []).map((z) =>
          '<div class="v-card"><div class="vk">' + escH(getLayerName(z.layerId)) + ' · ' + z.widthMil + ' mil</div>' +
          '<div class="vv mono">' + z.nominalZ0Ohm + ' Ω <span style="font-size:13px;color:var(--muted)">(' + z.minZ0Ohm + '–' + z.maxZ0Ohm + ' Ω)</span></div>' +
          '<div class="vs">波动包络 ±' + z.tolerancePct + '%</div></div>'
        ).join('');
        const cRows = sn.corners.map((c) =>
          '<tr>' +
            '<td class="wrap-cell" style="font-weight:500">' + escH(c.label) + '</td>' +
            '<td class="mono">' + c.byteLaneWorstSkewPs + ' ps</td>' +
            '<td class="mono">' + c.addrCmdWorstSkewPs + ' ps</td>' +
            '<td class="mono">' + (c.eye ? c.eye.eyeHeightMv + ' mV' : '—') + '</td>' +
            '<td class="mono">' + (c.eye ? c.eye.effectiveEyeWidthPs + ' ps' : '—') + '</td>' +
            '<td class="mono ' + ((c.eye?.overshootPct ?? 0) > 15 ? 'c-err' : 'c-ok') + '">' + (c.eye ? c.eye.overshootPct + '%' : '—') + '</td>' +
            '<td><span class="tag ' + (c.timingStatus === 'PASS' ? 'ok' : c.timingStatus === 'INCONCLUSIVE' ? 'warn' : 'err') + '">' + escH(c.timingStatus) + '</span></td>' +
          '</tr>'
        ).join('');
        sensHtml =
          '<div><h3 class="sub-h"><span>板材工艺与 PVT 敏感性（5 工艺角）</span><span class="tag ' + (sn.allCornersTimingPass ? 'ok' : 'warn') + '">' + (sn.allCornersTimingPass ? '全 5 角达标' : '部分工艺角超限') + '</span></h3>' +
          (zCards ? '<div class="verify-grid" style="margin-bottom:12px">' + zCards + '</div>' : '') +
          '<div class="mob-scroll-hint">← 左右滑动查看完整列 →</div>' +
          '<div class="tbl-wrap"><table><thead><tr><th>工艺角</th><th>字节组偏斜</th><th>地址相对 CK</th><th>眼高</th><th>有效眼宽</th><th>过冲</th><th>判定</th></tr></thead><tbody>' + cRows + '</tbody></table></div></div>';
      }

      let logsHtml = '';
      if (D.appliedSchPatches.length > 0) {
        logsHtml += '<div class="log-box"><div style="font-weight:600">原理图端接修改记录</div><ul class="log-list">' +
          D.appliedSchPatches.map((p) => '<li><span class="mono" style="font-weight:600">' + escH(p.designator) + '</span>（' + escH(p.file) + '）：<code class="mono">' + escH(p.oldValue) + ' → ' + escH(p.newValue) + '</code></li>').join('') + '</ul></div>';
      }
      if (D.blockedReports.length > 0) {
        logsHtml += '<div class="log-box"><div style="font-weight:600;color:var(--err)">布线受阻清单（点击可直接定位并查看诊断）</div><ul class="log-list">' +
          D.blockedReports.map((br) =>
            '<li><span class="mono" style="font-weight:600">' + escH(br.netName) + '</span>：需补 +' + br.requestedDelayPs + ' ps，实际 +' + br.achievedDelayPs + ' ps（余 ' + br.unresolvedDelayPs + ' ps）· 原因：' +
            escH((br.causes || ['CORRIDOR_FULL']).map(explainCause).join('；')) +
            ' <button type="button" class="ui-btn compact locate-blocked-detail-btn" data-locate-blocked="' + escH(br.netName) + '" style="margin-left:6px;padding:2px 8px;font-size:12.5px">定位 ' + escH(br.netName) + '</button></li>'
          ).join('') + '</ul></div>';
      }

      const tc = D.timingClassified || {
        state: D.verdicts.timingAfter,
        tone: D.verdicts.timingAfter === 'PASS' ? 'ok' : (D.verdicts.timingAfter === 'INCONCLUSIVE' ? 'warn' : 'err'),
        label: D.verdicts.timingAfter === 'PASS' ? '时序计算通过' : (D.verdicts.timingAfter === 'INCONCLUSIVE' ? '无法判定' : '存在时序超限'),
        reason: ''
      };
      const fc = D.formatClassified || (D.formatCheck
        ? (D.formatCheck.ok === true && typeof D.formatCheck.errorCount === 'number' && Number.isInteger(D.formatCheck.errorCount) && D.formatCheck.errorCount === 0
          ? { state: 'PASSED', tone: 'ok', label: '0 错误', checkedAt: D.formatCheck.checkedAt, reason: null }
          : D.formatCheck.ok === false || (typeof D.formatCheck.errorCount === 'number' && D.formatCheck.errorCount > 0)
            ? { state: 'FAILED', tone: 'err', label: '格式检查失败（' + (D.formatCheck.errorCount ?? '?') + ' 处错误）', checkedAt: D.formatCheck.checkedAt, reason: '格式检查未通过' }
            : { state: 'INCOMPLETE', tone: 'warn', label: '格式记录不完整', checkedAt: D.formatCheck.checkedAt, reason: '缺少 errorCount 计数，请重新验证' })
        : { state: 'NOT_RUN', tone: 'neutral', label: '未检查', checkedAt: null, reason: null });
      const nc = D.nativeClassified || { state: 'NOT_RUN', label: 'EDA 复验待执行', tone: 'neutral', verifiedAt: null, reason: null };
      const toneCls = (t) => t === 'ok' ? 'c-ok' : t === 'err' ? 'c-err' : t === 'warn' ? 'c-warn' : '';
      const verifyHtml =
        '<div><h3 class="sub-h"><span>校验与验证记录（三维度独立分列）</span><span class="mono" style="font-size:13px;color:var(--muted);font-weight:400">' + fmtDate(D.meta.generatedAt) + '</span></h3>' +
        '<div class="verify-grid">' +
          '<div class="v-card"><div class="vk">时序计算</div><div class="vv ' + toneCls(tc.tone) + '">' + escH(tc.label) + '</div><div class="vs">' + escH(tc.reason || (D.meta.hasTuning ? '已完成调优后复算' : '只读物理飞行时间分析')) + '</div></div>' +
          '<div class="v-card"><div class="vk">格式检查</div><div class="vv ' + toneCls(fc.tone) + '">' + escH(fc.state === 'PASSED' ? '通过（0 错误）' : fc.label) + '</div><div class="vs">' + escH(fc.reason || (fc.checkedAt ? fmtDate(fc.checkedAt) : 'lceda-pro format validate')) + '</div></div>' +
          '<div class="v-card"><div class="vk">EDA 原生复验</div><div class="vv ' + toneCls(nc.tone) + '">' + escH(nc.state === 'NOT_RUN' ? 'EDA 复验待执行' : nc.label) + '</div><div class="vs">' + escH(nc.reason || (nc.verifiedAt ? fmtDate(nc.verifiedAt) : '连接桌面端后可加 --verify 执行')) + '</div></div>' +
          '<div class="v-card"><div class="vk">未修改区域校验</div><div class="vv ' + (D.integrityGuard?.verified ? 'c-ok' : '') + '">' + (D.integrityGuard ? (D.integrityGuard.verified ? '未修改区域校验通过' : '校验异常') : '只读分析模式') + '</div><div class="vs">' + (D.integrityGuard ? 'SHA-256 保护 ' + D.integrityGuard.protectedPrimitiveCount + ' 项图元' : '未修改源工程') + '</div></div>' +
        '</div></div>';

      document.getElementById('eng-body').innerHTML = budgetsHtml + stackHtml + sensHtml + logsHtml + verifyHtml;
      document.querySelectorAll('#eng-body .locate-blocked-detail-btn').forEach((btn) => {
        btn.addEventListener('click', () => locateBlockedNet(btn.dataset.locateBlocked));
      });
      document.querySelectorAll('#stackup-bar .stack-layer').forEach((el) => {
        el.addEventListener('click', () => {
          const lid = Number(el.dataset.lid);
          state.focusedLayer = state.focusedLayer === lid ? null : lid;
          document.querySelectorAll('#stackup-bar .stack-layer').forEach((x) => x.classList.toggle('focused', Number(x.dataset.lid) === state.focusedLayer));
          renderPcb();
          document.getElementById('sec-pcb').scrollIntoView({ behavior: 'smooth' });
        });
      });
    }

    const drawer = document.getElementById('net-drawer');
    const backdrop = document.getElementById('drawer-backdrop');
    function closeNetDrawer() { drawer.classList.remove('open'); backdrop.classList.remove('open'); }
    document.getElementById('btn-close-drawer').addEventListener('click', closeNetDrawer);
    backdrop.addEventListener('click', closeNetDrawer);

    function openNetDrawer(netName) {
      const n = D.nets.find((x) => x.netName === netName);
      if (!n) return;
      document.getElementById('drawer-title').textContent = n.netName;
      document.getElementById('drawer-sub').textContent = n.group + ' · ' + n.role + ' · ' + n.topologyType;
      const totalL = Math.max(0.01, (n.layerBreakdown || []).reduce((s, x) => s + x.lengthMm, 0));
      const stackSegs = (n.layerBreakdown || []).map((lb) =>
        '<div style="width:' + ((lb.lengthMm / totalL) * 100).toFixed(1) + '%;background:' + getLayerColor(lb.layerId) + '"></div>'
      ).join('');
      let body = '<button class="ui-btn primary" id="btn-drawer-locate" style="justify-content:center">在 PCB 中定位该网络</button>';
      body += '<div class="d-card"><h4>时延与路径长度</h4><div class="kv-grid">' +
        '<div class="kv-item"><div class="k">飞行时间</div><div class="v">' + n.beforePs + ' → ' + n.afterPs + ' ps</div></div>' +
        '<div class="kv-item"><div class="k">2D 平面长度</div><div class="v">' + n.beforePlanarMm.toFixed(2) + ' → ' + n.afterPlanarMm.toFixed(2) + ' mm</div></div>' +
        '<div class="kv-item"><div class="k">含过孔总长</div><div class="v">' + n.beforeRoutedMm.toFixed(2) + ' → ' + n.afterRoutedMm.toFixed(2) + ' mm</div></div>' +
        '<div class="kv-item"><div class="k">过孔 / 延时</div><div class="v">' + n.viaCount + ' 孔 / ' + n.viaDelayPs + ' ps</div></div>' +
        '<div class="kv-item"><div class="k">残桩 / 谐振</div><div class="v">' + n.worstViaStubMm + ' mm / ' + (n.worstViaStubResonanceGhz || '—') + ' GHz</div></div>' +
        '<div class="kv-item"><div class="k">串扰 NEXT</div><div class="v">' + n.rssNextPct + '%</div></div>' +
      '</div></div>';
      body += '<div class="d-card"><h4>分铜层参数</h4><div class="layer-stack-bar">' + stackSegs + '</div>' +
        (n.layerBreakdown || []).map((lb) =>
          '<div class="mono" style="font-size:12.5px;display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px dashed var(--border)">' +
          '<span>L' + lb.layerId + ' (' + lb.kind + ')</span><span>' + lb.lengthMm + 'mm · ' + lb.delayPs + 'ps · Z₀=' + lb.z0 + 'Ω</span></div>'
        ).join('') + '</div>';
      if (n.sinkPaths?.length) {
        body += '<div class="d-card"><h4>接收端路径</h4>' +
          n.sinkPaths.map((sp) => '<div class="mono" style="font-size:13px;padding:3px 0">→ <b>' + escH(sp.designator) + '.' + escH(sp.padNum) + '</b>：' + sp.lengthMm + ' mm / <b>' + sp.delayPs + ' ps</b></div>').join('') + '</div>';
      }
      if (n.blocked) {
        body += '<div class="d-card" style="border-color:color-mix(in srgb, var(--err) 40%, var(--border))"><h4 style="color:var(--err)">布线受阻诊断</h4><div style="font-size:13.5px;line-height:1.65">' +
          '请求补偿：<b class="mono">+' + n.blocked.requestedDelayPs + ' ps</b> · 实际补偿：<b class="mono">+' + n.blocked.achievedDelayPs + ' ps</b><br>' +
          '未解偏斜：<b class="mono c-err">' + n.blocked.unresolvedDelayPs + ' ps</b><br>' +
          '阻塞原因：' + escH((n.blocked.causes || ['CORRIDOR_FULL']).map(explainCause).join('；')) +
          (n.blocked.remediation ? '<br>整改建议：' + escH(explainRemediation(n.blocked.remediation)) : '') +
        '</div></div>';
      }
      document.getElementById('drawer-body').innerHTML = body;
      document.getElementById('btn-drawer-locate').addEventListener('click', () => {
        closeNetDrawer();
        focusNet(n.netName);
        document.getElementById('sec-pcb').scrollIntoView({ behavior: 'smooth' });
      });
      drawer.classList.add('open');
      backdrop.classList.add('open');
    }

    // Boot
    buildHeroContent();
    renderEngineeringDetails();
    initPcbControls();
    fitBBox(getDefaultBBox(), 0.06, true);
    if (state.pulsePlaying) startPulseLoop();
    renderFlightControls();
    renderFlightChart();
    renderEyeWorkbench();
    initTableControls();
    renderTable();
  })();
  </script>
</body>
</html>`;
}

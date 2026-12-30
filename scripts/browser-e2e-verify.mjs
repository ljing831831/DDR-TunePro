#!/usr/bin/env node
/**
 * Zero-dependency Real Chrome CDP End-to-End Browser Interaction & Visual Audit Harness.
 * Launches local Chrome/Edge headless via CDP (using Node >= 22 native WebSocket & fetch),
 * executes real clicks, keyboard presses, drag/scrubs, offline file:// audits, and isolated
 * network fault-injection checks, and writes structured JSON logs + PNG screenshots.
 *
 * Usage:
 *   node scripts/browser-e2e-verify.mjs --out <dir> [--mode before|after] [--port 18771]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createWorkbenchServer } from '../src/workbench/server.mjs';
import { CANONICAL_BENCHMARK_CASES, CANONICAL_BENCHMARK_META } from '../src/report/verification-status.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const REQUIRED_REPORTS = [
  'benchmarks/benchmark-summary.json',
  'benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html',
  'benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html',
  'benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html',
  'benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html',
  'orangecrab_audit.html',
  'antmicro_lpddr4_audit.html',
  'butterstick_r10_audit.html'
];

function checkPrerequisites(outputRoot) {
  if (typeof WebSocket !== 'function' || typeof fetch !== 'function') {
    console.error('[前置检查失败] scripts/browser-e2e-verify.mjs 需要 Node.js >= 22（全局 WebSocket 与 fetch）。');
    console.error(`当前 Node.js 版本：${process.version}。基础 CLI（doctor / test:all / benchmarks:run / workbench）仅需 Node.js >= 20。`);
    process.exit(2);
  }
  const missing = REQUIRED_REPORTS.filter((rel) => !fs.existsSync(path.join(outputRoot, rel)));
  if (missing.length > 0) {
    console.error('[前置检查失败] 缺少离线报告或基准汇总文件，无法执行浏览器端到端验证：');
    for (const m of missing) console.error(`  - ${path.join(outputRoot, m)}`);
    console.error('\n请先按顺序生成全部 7 份离线报告：');
    console.error('  1. npm run benchmarks:run');
    console.error('  2. npm run external:reports');
    console.error('（如需包含嘉立创 EDA 原生重开复验，请在连接桌面端后运行：node bin/ddr-tunepro.mjs benchmark --verify）');
    process.exit(2);
  }
}

function buildProbeFixtureSuite(tmpDir) {
  const batchTs = '2026-12-29T02:45:00.000Z';
  const specs = [
    { caseId: CANONICAL_BENCHMARK_CASES[0], projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[0]].projectName, profile: 'DDR3L-1600', timingAfter: 'PASS', byteLaneCount: 2, byteLanePs: 0, addrCmdPs: 0, tBranchPs: 0, splitNets: 0, errorCount: 0, pourCount: 2 },
    { caseId: CANONICAL_BENCHMARK_CASES[1], projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[1]].projectName, profile: 'DDR3L-1600', timingAfter: 'PASS', byteLaneCount: 0, byteLanePs: 0, addrCmdPs: 2.56, tBranchPs: 0, splitNets: 0, errorCount: 0, pourCount: 2 },
    { caseId: CANONICAL_BENCHMARK_CASES[2], projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[2]].projectName, profile: 'LPDDR4-3200', timingAfter: 'PASS', byteLaneCount: 1, byteLanePs: 0, addrCmdPs: 0, tBranchPs: 0, splitNets: 0, errorCount: 0, pourCount: 2 },
    { caseId: CANONICAL_BENCHMARK_CASES[3], projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[3]].projectName, profile: 'DDR4-2400', timingAfter: 'FAIL', byteLaneCount: 1, byteLanePs: 15.72, addrCmdPs: 0, tBranchPs: 0, splitNets: 5, errorCount: 6, pourCount: 3 }
  ];
  const baseRows = specs.map((s) => {
    const cDir = path.join(tmpDir, `${s.caseId}_tuned`);
    fs.mkdirSync(cDir, { recursive: true });
    const htmlPath = path.join(cDir, 'ddr-tunepro-report.html');
    const jsonPath = path.join(cDir, 'ddr-tunepro-report.json');
    const fmt = { ok: true, errorCount: 0, warningCount: 0, checkedAt: batchTs };
    const hv = {
      status: 'PASS',
      ok: true,
      drcState: 'passed',
      drcCount: 0,
      ratlineCount: 0,
      pourCount: s.pourCount,
      rebuiltPouredCount: s.pourCount,
      verifiedAt: batchTs
    };
    fs.writeFileSync(htmlPath, '<!doctype html>', 'utf8');
    fs.writeFileSync(
      jsonPath,
      JSON.stringify(
        {
          generatedAt: batchTs,
          projectName: s.projectName,
          profile: s.profile,
          verdicts: { timingAfter: s.timingAfter, nativeVerify: 'PASS' },
          before: { byteLaneWorstSkewPs: s.caseId.includes('case3') ? 49.26 : 30.77 },
          after: {
            status: s.timingAfter,
            ddrNetCount: 11,
            evaluatedCheckGroups: 2,
            byteLaneCount: s.byteLaneCount,
            byteLaneWorstSkewPs: s.byteLanePs,
            intraPairWorstSkewPs: 0,
            addrCmdWorstSkewPs: s.addrCmdPs,
            tBranchWorstAsymPs: s.tBranchPs,
            splitCrossingNetCount: s.splitNets,
            disconnectedNetCount: 0,
            errorCount: s.errorCount
          },
          formatCheck: fmt,
          headlessVerify: hv
        },
        null,
        2
      ),
      'utf8'
    );
    return {
      case: s.caseId,
      generatedAt: batchTs,
      profile: s.profile,
      verdicts: { timingAfter: s.timingAfter, nativeVerify: 'PASS' },
      byteLanePs: `30.77 -> ${s.byteLanePs}`,
      intraPairPs: '0 -> 0',
      addrCmdPs: `39.24 -> ${s.addrCmdPs}`,
      tBranchAsymPs: `0 -> ${s.tBranchPs}`,
      splitNets: s.splitNets,
      formatCheck: fmt,
      headlessVerify: hv,
      reportHtml: htmlPath
    };
  });

  // Prepare edited-detail for after-fail probe (verdicts.timingAfter=PASS vs after.status=FAIL in same file)
  const editedDir = path.join(tmpDir, 'edited-detail');
  fs.mkdirSync(editedDir, { recursive: true });
  const c3Json = JSON.parse(fs.readFileSync(baseRows[2].reportHtml.replace(/html$/, 'json'), 'utf8'));
  c3Json.after.status = 'FAIL';
  fs.writeFileSync(path.join(editedDir, 'ddr-tunepro-report.json'), JSON.stringify(c3Json, null, 2), 'utf8');
  fs.writeFileSync(path.join(editedDir, 'ddr-tunepro-report.html'), '<!doctype html>', 'utf8');

  const transforms = {
    control: (x) => x,
    'no-counts': (x) => {
      x[0].headlessVerify = { status: 'PASS', ok: true };
      x[0].formatCheck = { ok: true };
      return x;
    },
    'bad-drc-and-pour': (x) => {
      Object.assign(x[0].headlessVerify, { drcState: 'failed', rebuiltPouredCount: 0 });
      return x;
    },
    'false-timing-pass': (x) => {
      x[3].verdicts.timingAfter = 'PASS';
      return x;
    },
    'missing-case4': (x) => x.slice(0, 3),
    'duplicate-case1': (x) => [x[0], x[1], x[2], x[0]],
    'positive-drc': (x) => {
      x[0].headlessVerify.drcCount = 2;
      return x;
    },
    'empty-timing': (x) => {
      x[2] = { case: x[2].case, verdicts: { timingAfter: 'PASS' } };
      return x;
    },
    'after-fail': (x) => {
      x[2].reportHtml = 'edited-detail/ddr-tunepro-report.html';
      return x;
    },
    'byte-conflict': (x) => {
      x[2].byteLanePs = '49.26 -> 49.26';
      return x;
    },
    'unknown-native': (x) => {
      x[0].headlessVerify.status = 'UNKNOWN';
      return x;
    },
    'wrong-detail': (x) => {
      x[2].reportHtml = x[0].reportHtml;
      delete x[2].generatedAt;
      return x;
    },
    'stale-detail': (x) => {
      x[2].generatedAt = '2000-01-01T00:00:00.000Z';
      return x;
    },
    'stale-row': (x) => {
      x[2].headlessVerify.verifiedAt = '2000-01-01T00:00:00.000Z';
      return x;
    },
    'lost-case3': (x) => x.filter((_, i) => i !== 2)
  };

  const out = {};
  for (const [name, fn] of Object.entries(transforms)) {
    const p = path.join(tmpDir, `probe-${name}.json`);
    fs.writeFileSync(p, JSON.stringify(fn(structuredClone(baseRows)), null, 2), 'utf8');
    out[name] = p;
  }
  return out;
}

const RGB_OK = 'rgb(22, 131, 92)';
const RGB_WARN = 'rgb(180, 83, 9)';
const RGB_ERR = 'rgb(200, 64, 64)';

async function runSevenChromeProbes(cdp, outputRoot, outDir, onlyKeys = null) {
  const probeTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_chrome_probes_'));
  const probePaths = buildProbeFixtureSuite(probeTmp);
  const results = {};
  await cdp.setViewport(1440, 900, false);

  try {
    const keys = onlyKeys || Object.keys(probePaths);
    for (const key of keys) {
      const summaryPath = probePaths[key];
      const pSrv = createWorkbenchServer({ outputRoot, benchmarkSummaryPath: summaryPath });
      await new Promise((resolve) => pSrv.listen(0, '127.0.0.1', resolve));
      const pBase = `http://127.0.0.1:${pSrv.address().port}/`;
      try {
        const api = await (await fetch(`${pBase}api/status`)).json();
        await cdp.goto(pBase, 420);
        await cdp.evalJs(`document.querySelector('[data-pillar="verify"]').click()`);
        await sleep(550);
        const ui = await cdp.evalJs(`(() => {
          const root = document.getElementById('verify-root');
          const fmtEl = root.querySelector('[data-kpi="format"]');
          const natEl = root.querySelector('[data-kpi="native"]');
          const rows = [...root.querySelectorAll('table.v-tbl tbody tr')].slice(0, 4).map((tr) => {
            const tds = [...tr.querySelectorAll('td')];
            const pillInfo = (td) => {
              const p = td?.querySelector('.pill');
              return {
                text: td?.innerText.trim() || '',
                pillText: p?.innerText.trim() || '',
                pillCls: p?.className || '',
                pillColor: p ? getComputedStyle(p).color : ''
              };
            };
            return {
              name: tds[0]?.innerText.trim() || '',
              timing: pillInfo(tds[2]),
              format: pillInfo(tds[3]),
              native: pillInfo(tds[4])
            };
          });
          const banner = root.querySelector('.scope-box')?.innerText.trim() || '';
          const fmtCard = fmtEl?.closest('.v-kpi');
          const natCard = natEl?.closest('.v-kpi');
          const trapFlight = root.querySelector('.trap-box .big')?.innerText.trim() || '';
          return {
            banner,
            trapFlight,
            formatKpi: {
              text: fmtEl?.innerText.trim() || '',
              cardText: fmtCard?.innerText.trim() || '',
              height: fmtEl ? Math.round(fmtEl.getBoundingClientRect().height) : 0,
              color: fmtEl ? getComputedStyle(fmtEl).color : ''
            },
            nativeKpi: {
              text: natEl?.innerText.trim() || '',
              cardText: natCard?.innerText.trim() || '',
              height: natEl ? Math.round(natEl.getBoundingClientRect().height) : 0,
              color: natEl ? getComputedStyle(natEl).color : ''
            },
            fullTextHead: root.innerText.split('第三方')[0].slice(0, 1200),
            rows
          };
        })()`);
        const shotPath = outDir ? path.join(outDir, `probe_${key}.png`) : null;
        if (shotPath) await cdp.screenshot(shotPath);
        results[key] = { api, ui, screenshot: shotPath };
      } finally {
        await new Promise((resolve) => pSrv.close(resolve));
      }
    }
  } finally {
    fs.rmSync(probeTmp, { recursive: true, force: true });
  }
  return results;
}

function evaluateProbeAssertions(probeResults, assertions, { selfTestFail = false } = {}) {
  const check = (name, cond, detail) => assertions.push({ name, ok: Boolean(cond), detail });

  if (selfTestFail) {
    const bad = probeResults['bad-drc-and-pour'];
    check(
      'SELF_TEST_INTENTIONAL_FAILURE',
      bad?.ui?.nativeKpi?.text?.includes('4/4 DRC 通过'),
      `Deliberately expected false-green '4/4 DRC 通过' on bad-drc-and-pour; actual UI showed '${bad?.ui?.nativeKpi?.text}' (${bad?.ui?.nativeKpi?.color})`
    );
    return;
  }

  // 1. control
  const ctrl = probeResults.control;
  check('probe_control_api_format_pass', ctrl?.api?.formatSummary?.state === 'PASSED', ctrl?.api?.formatSummary?.label);
  check('probe_control_api_native_pass', ctrl?.api?.nativeSummary?.state === 'PASSED' && ctrl?.api?.nativeSummary?.label === '4/4 DRC 通过', ctrl?.api?.nativeSummary?.label);
  check('probe_control_ui_green', ctrl?.ui?.formatKpi?.color === RGB_OK && ctrl?.ui?.nativeKpi?.color === RGB_OK, `${ctrl?.ui?.formatKpi?.color} / ${ctrl?.ui?.nativeKpi?.color}`);
  check('probe_control_case4_fail', ctrl?.ui?.rows?.[3]?.timing?.pillColor === RGB_ERR && ctrl?.ui?.rows?.[3]?.timing?.text.includes('15.72'), ctrl?.ui?.rows?.[3]?.timing?.text);

  // 2. no-counts -> INCOMPLETE (warn), NEVER green or 4/4 DRC 通过
  const nc = probeResults['no-counts'];
  check('probe_nocounts_api_incomplete', nc?.api?.formatSummary?.state === 'INCOMPLETE' && nc?.api?.nativeSummary?.state === 'INCOMPLETE', `${nc?.api?.formatSummary?.state} / ${nc?.api?.nativeSummary?.state}`);
  check('probe_nocounts_ui_warn_not_green', nc?.ui?.formatKpi?.color === RGB_WARN && nc?.ui?.nativeKpi?.color === RGB_WARN && !nc?.ui?.nativeKpi?.text.includes('4/4 DRC 通过'), `${nc?.ui?.formatKpi?.text} (${nc?.ui?.formatKpi?.color}) | ${nc?.ui?.nativeKpi?.text} (${nc?.ui?.nativeKpi?.color})`);
  check('probe_nocounts_ui_prompt_reverify', nc?.ui?.fullTextHead.includes('记录不完整') && nc?.ui?.fullTextHead.includes('重新验证'), nc?.ui?.fullTextHead.slice(0, 260));

  // 3. bad-drc-and-pour -> FAILED (red), names 铺铜 0/2, NEVER green
  const bp = probeResults['bad-drc-and-pour'];
  check('probe_badpour_api_failed', bp?.api?.nativeSummary?.state === 'FAILED' && bp?.api?.nativeSummary?.label.includes('铺铜 0/2'), bp?.api?.nativeSummary?.label);
  check('probe_badpour_ui_red_pour02', bp?.ui?.nativeKpi?.color === RGB_ERR && bp?.ui?.nativeKpi?.cardText.includes('铺铜 0/2') && !bp?.ui?.nativeKpi?.cardText.includes('4/4 DRC 通过'), `${bp?.ui?.nativeKpi?.cardText} (${bp?.ui?.nativeKpi?.color})`);
  check('probe_badpour_case1_row_red', bp?.ui?.rows?.[2]?.native?.pillColor === RGB_ERR && bp?.ui?.rows?.[2]?.native?.text.includes('铺铜 0/2'), bp?.ui?.rows?.[2]?.native?.text);

  // 4. false-timing-pass -> Case 4 summary/detail conflict, red, shows 15.72 ps / 12 ps / 3.72 ps
  const ft = probeResults['false-timing-pass'];
  const c4Row = ft?.ui?.rows?.[3]?.timing;
  check('probe_falsetiming_api_conflict', ft?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[3]]?.timing?.label === '摘要与明细冲突', ft?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[3]]?.timing?.reason);
  check(
    'probe_falsetiming_ui_red_numbers',
    c4Row?.pillColor === RGB_ERR &&
      c4Row?.pillText === '摘要与明细冲突' &&
      c4Row?.text.includes('15.72') &&
      c4Row?.text.includes('12') &&
      c4Row?.text.includes('3.72') &&
      !c4Row?.pillText.includes('时序计算通过'),
    c4Row?.text
  );

  // 5. missing-case4 -> denominator /4 preserved on BOTH API and UI + clean 1-line KPI main text
  const mc = probeResults['missing-case4'];
  check('probe_missing_api_3of4', mc?.api?.formatSummary?.total === 4 && mc?.api?.formatSummary?.passed === 3 && mc?.api?.nativeSummary?.total === 4 && mc?.api?.nativeSummary?.passed === 3, `${mc?.api?.formatSummary?.label} | ${mc?.api?.nativeSummary?.label}`);
  check('probe_missing_ui_3of4_clean_wrap', mc?.ui?.formatKpi?.text === '3/4 通过' && mc?.ui?.nativeKpi?.text === '3/4 通过' && mc?.ui?.formatKpi?.height <= 42 && mc?.ui?.nativeKpi?.height <= 42 && mc?.ui?.formatKpi?.cardText.includes('1 例未检查') && mc?.ui?.nativeKpi?.cardText.includes('1 例待执行') && mc?.ui?.rows?.[3]?.timing?.pillText === '未生成', JSON.stringify({ f: mc?.ui?.formatKpi, n: mc?.ui?.nativeKpi }));

  // 6. duplicate-case1 -> INVALID (red) on BOTH API and UI
  const dc = probeResults['duplicate-case1'];
  check('probe_dup_api_invalid', dc?.api?.suiteIntegrity?.ok === false && dc?.api?.formatSummary?.state === 'INVALID' && dc?.api?.nativeSummary?.state === 'INVALID', `${dc?.api?.formatSummary?.label} | ${dc?.api?.nativeSummary?.label}`);
  check(
    'probe_dup_ui_red_invalid',
    dc?.ui?.formatKpi?.color === RGB_ERR &&
      dc?.ui?.nativeKpi?.color === RGB_ERR &&
      dc?.ui?.formatKpi?.text.includes('记录异常') &&
      dc?.ui?.nativeKpi?.text.includes('记录异常') &&
      dc?.ui?.fullTextHead.includes('重复案例'),
    `${dc?.ui?.formatKpi?.text} (${dc?.ui?.formatKpi?.color}) | ${dc?.ui?.nativeKpi?.text}`
  );

  // 7. positive-drc -> red 检出 2 项 DRC 违规
  const pd = probeResults['positive-drc'];
  check('probe_posdrc_api_2', pd?.api?.nativeSummary?.state === 'FAILED' && pd?.api?.nativeSummary?.totalDrcViolations === 2, pd?.api?.nativeSummary?.label);
  check('probe_posdrc_ui_red_2', pd?.ui?.nativeKpi?.color === RGB_ERR && pd?.ui?.nativeKpi?.text.includes('检出 2 项 DRC 违规'), `${pd?.ui?.nativeKpi?.text} (${pd?.ui?.nativeKpi?.color})`);

  // 8. empty-timing -> Case 3 bare PASS without profile/metrics/detail -> amber 证据不足 (NEVER green!)
  const et = probeResults['empty-timing'];
  const etC3 = et?.ui?.rows?.[0]?.timing;
  check('probe_emptytiming_ui_warn', et?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.timing?.state === 'INCOMPLETE' && etC3?.pillColor === RGB_WARN && etC3?.pillText === '证据不足' && !etC3?.pillText.includes('时序计算通过'), JSON.stringify(etC3));

  // 9. after-fail -> same detail file verdicts.timingAfter=PASS vs after.status=FAIL -> red 明细内部冲突
  const af = probeResults['after-fail'];
  const afC3 = af?.ui?.rows?.[0]?.timing;
  check('probe_afterfail_ui_red', af?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.timing?.state === 'FAIL' && afC3?.pillColor === RGB_ERR && afC3?.pillText === '明细内部冲突', JSON.stringify(afC3));

  // 10. byte-conflict -> summary 49.26 ps vs detail 0 ps -> red 摘要与明细数值冲突 showing BOTH values
  const bc = probeResults['byte-conflict'];
  const bcC3 = bc?.ui?.rows?.[0]?.timing;
  check('probe_byteconflict_ui_red', bc?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.timing?.state === 'FAIL' && bcC3?.pillColor === RGB_ERR && bcC3?.text.includes('49.26') && bcC3?.text.includes('0.00'), JSON.stringify(bcC3));

  // 11. unknown-native -> status=UNKNOWN + ok=true -> red INVALID, NEVER green 4/4
  const un = probeResults['unknown-native'];
  check('probe_unknownnative_ui_red', un?.api?.nativeSummary?.state === 'INVALID' && un?.ui?.nativeKpi?.color === RGB_ERR && !un?.ui?.nativeKpi?.cardText.includes('4/4 DRC 通过') && un?.ui?.rows?.[2]?.native?.pillColor === RGB_ERR, JSON.stringify({ kpi: un?.ui?.nativeKpi, row: un?.ui?.rows?.[2]?.native }));

  // 12. wrong-detail -> Case 3 pointing to Case 1 detail without generatedAt -> red INVALID
  const wd = probeResults['wrong-detail'];
  check('probe_wrongdetail_ui_red', wd?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.timing?.state === 'INVALID' && wd?.ui?.nativeKpi?.color === RGB_ERR && wd?.ui?.rows?.[0]?.timing?.pillColor === RGB_ERR, JSON.stringify({ kpi: wd?.ui?.nativeKpi, row: wd?.ui?.rows?.[0]?.timing }));

  // 13. stale-detail -> Case 3 generatedAt=2000-01-01 -> red INVALID
  const sd = probeResults['stale-detail'];
  check('probe_staledetail_ui_red', sd?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.timing?.state === 'INVALID' && sd?.ui?.nativeKpi?.color === RGB_ERR && sd?.ui?.rows?.[0]?.timing?.pillColor === RGB_ERR, JSON.stringify({ kpi: sd?.ui?.nativeKpi, row: sd?.ui?.rows?.[0]?.timing }));

  // 14. stale-row -> Case 3 verifiedAt=2000-01-01 -> red INVALID
  const sr = probeResults['stale-row'];
  check('probe_stalerow_ui_red', sr?.api?.byCase?.[CANONICAL_BENCHMARK_CASES[2]]?.native?.state === 'INVALID' && sr?.ui?.nativeKpi?.color === RGB_ERR && sr?.ui?.rows?.[0]?.native?.pillColor === RGB_ERR, JSON.stringify({ kpi: sr?.ui?.nativeKpi, row: sr?.ui?.rows?.[0]?.native }));

  // 15. lost-case3 -> Case 3 missing -> flight time box shows 未生成 (NEVER hardcoded 49.26 ps)
  const lc = probeResults['lost-case3'];
  check('probe_lostcase3_no_hardcoded_4926', lc?.api?.case3FlightSkewPs === null && lc?.ui?.trapFlight === '未生成' && !lc?.ui?.trapFlight.includes('49.26'), JSON.stringify({ api: lc?.api?.case3FlightSkewPs, ui: lc?.ui?.trapFlight }));
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) flags[k] = true;
      else {
        flags[k] = next;
        i++;
      }
    }
  }
  return flags;
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No local Chrome/Edge binary found for CDP verification');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.listeners.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  off(method, fn) {
    const list = this.listeners.get(method) || [];
    this.listeners.set(method, list.filter((x) => x !== fn));
  }
  async evalJs(expression, { awaitPromise = true, contextId = undefined } = {}) {
    const params = { expression, returnByValue: true, awaitPromise };
    if (contextId != null) params.contextId = contextId;
    const res = await this.send('Runtime.evaluate', params);
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS eval error');
    }
    return res.result?.value;
  }
  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
      screenWidth: width,
      screenHeight: height
    });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
    await sleep(180);
  }
  async goto(url, waitMs = 450) {
    const loaded = new Promise((resolve) => {
      const fn = () => {
        this.off('Page.loadEventFired', fn);
        resolve();
      };
      this.on('Page.loadEventFired', fn);
    });
    await this.send('Page.navigate', { url });
    await Promise.race([loaded, sleep(5000)]);
    await sleep(waitMs);
  }
  async screenshot(outPath) {
    await sleep(160);
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
    return outPath;
  }
  async pressKey(key, code = key, keyCode = 27) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
    await sleep(120);
  }
  async clickPoint(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(150);
  }
  async close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

async function launchChromeCdp() {
  const chromeBin = findChromeBinary();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_cdp_profile_'));
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank'
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );

  let wsEndpoint = null;
  const stderrChunks = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for Chrome DevTools WS')), 15000);
    proc.stderr.on('data', (buf) => {
      const txt = buf.toString('utf8');
      stderrChunks.push(txt);
      const m = txt.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        wsEndpoint = m[1];
        clearTimeout(timer);
        resolve();
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early (${code}): ${stderrChunks.join('')}`));
    });
  });

  const httpPort = new URL(wsEndpoint).port;
  const targets = await (await fetch(`http://127.0.0.1:${httpPort}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const versionInfo = await (await fetch(`http://127.0.0.1:${httpPort}/json/version`)).json();
  const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('DOM.enable');

  return {
    cdp,
    browserVersion: versionInfo.Browser || 'unknown',
    async shutdown() {
      await cdp.close();
      try {
        proc.kill();
      } catch {}
      await sleep(250);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    }
  };
}

async function measureFirstScreen(cdp) {
  return cdp.evalJs(`(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    let chars = 0, smallChars = 0;
    const sizeMap = {};
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const el = node.parentElement;
      if (!el || el.closest('svg, script, style, dialog:not([open])')) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= vh) continue;
      const t = node.textContent.replace(/\\s+/g, '');
      if (!t) continue;
      const fs = parseFloat(st.fontSize) || 15;
      chars += t.length;
      if (fs <= 13) smallChars += t.length;
      const k = String(Math.round(fs * 2) / 2);
      sizeMap[k] = (sizeMap[k] || 0) + t.length;
    }
    const btns = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select')].filter((el) => {
      if (el.closest('dialog:not([open])')) return false;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh;
    });
    const bar = document.querySelector('.demo-bar');
    const barBottom = bar ? bar.getBoundingClientRect().bottom : null;
    const nwSpan = document.querySelector('#demo-sub .nw');
    const nwRect = nwSpan ? nwSpan.getBoundingClientRect() : null;
    // Check top-nav button overlap
    const navBtns = [...document.querySelectorAll('.top-nav button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { text: b.innerText.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom };
    });
    let navOverlap = false;
    for (let i = 0; i < navBtns.length; i++) {
      for (let j = i + 1; j < navBtns.length; j++) {
        const a = navBtns[i], b = navBtns[j];
        if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) navOverlap = true;
      }
    }
    return {
      vw, vh,
      scrollWidth: document.documentElement.scrollWidth,
      chars, smallChars, sizeMap,
      controlCount: btns.length,
      controls: btns.map((b) => (b.innerText || b.id || b.tagName).trim()),
      barBottom,
      nwSingleLine: nwRect ? nwRect.height <= 30 : null,
      navOverlap
    };
  })()`);
}

async function run() {
  const flags = parseFlags(process.argv.slice(2));
  const outputRoot = path.resolve(flags['output-root'] || path.join(REPO_ROOT, 'output'));
  const selfTestFail = Boolean(flags['self-test-fail']);
  const outDir = path.resolve(flags.out || path.join(outputRoot, 'browser_verify'));
  const mode = flags.mode || 'after';
  const port = Number(flags.port || 18771);

  if (selfTestFail) {
    if (typeof WebSocket !== 'function' || typeof fetch !== 'function') {
      console.error('[SELF-TEST] Requires Node.js >= 22');
      process.exit(2);
    }
    const chrome = await launchChromeCdp();
    try {
      const probeRes = await runSevenChromeProbes(chrome.cdp, outputRoot, null, ['bad-drc-and-pour']);
      const assertions = [];
      evaluateProbeAssertions(probeRes, assertions, { selfTestFail: true });
      const failed = assertions.filter((a) => !a.ok);
      console.error(JSON.stringify({ selfTestFail: true, failedCount: failed.length, failed }, null, 2));
      process.exit(failed.length > 0 ? 1 : 0);
    } finally {
      await chrome.shutdown();
    }
  }

  checkPrerequisites(outputRoot);
  fs.mkdirSync(outDir, { recursive: true });

  const srv = createWorkbenchServer({
    outputRoot,
    benchmarkSummaryPath: path.join(outputRoot, 'benchmarks', 'benchmark-summary.json')
  });
  await new Promise((resolve) => srv.listen(port, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${port}/`;

  const chrome = await launchChromeCdp();
  const { cdp } = chrome;
  const pageErrors = [];
  const consoleErrors = [];
  const httpErrors = [];

  cdp.on('Runtime.exceptionThrown', (p) => pageErrors.push(p.exceptionDetails?.text || 'exception'));
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') consoleErrors.push(p.args.map((a) => a.value || a.description).join(' '));
  });
  cdp.on('Network.responseReceived', (p) => {
    if (p.response.status >= 400) httpErrors.push({ url: p.response.url, status: p.response.status });
  });

  const report = {
    mode,
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    browserVersion: chrome.browserVersion,
    baseUrl,
    homepageFreeze: {},
    p0_1_statusConsistency: {},
    p0_2_openProject: {},
    p0_3_offlineMobile: [],
    p1_1_engineeringPage: {},
    p1_2_playbackStateMachine: {},
    p1_3_terminationChart: {},
    pageErrors,
    consoleErrors,
    httpErrors
  };

  try {
    // =========================================================================
    // 0. HOMEPAGE FREEZE (4 Viewports + Dark Mode)
    // =========================================================================
    for (const [label, w, h, mob] of [
      ['1920x1080', 1920, 1080, false],
      ['1440x900', 1440, 900, false],
      ['1280x720', 1280, 720, false],
      ['390x844', 390, 844, true]
    ]) {
      await cdp.setViewport(w, h, mob);
      await cdp.goto(baseUrl, 500);
      await cdp.evalJs(`new Promise((res) => {
        const iv = setInterval(() => { if (document.querySelector('#demo-svg-after svg')) { clearInterval(iv); res(true); } }, 50);
        setTimeout(() => { clearInterval(iv); res(false); }, 4000);
      })`);
      const m = await measureFirstScreen(cdp);
      const shotPath = path.join(outDir, `home_${label}.png`);
      await cdp.screenshot(shotPath);
      report.homepageFreeze[label] = { ...m, screenshot: shotPath };
    }
    // Dark mode check at 1440x900
    await cdp.setViewport(1440, 900, false);
    await cdp.goto(baseUrl, 450);
    await cdp.evalJs(`document.getElementById('btn-theme').click()`);
    await sleep(200);
    report.homepageFreeze.dark1440 = {
      theme: await cdp.evalJs(`document.documentElement.getAttribute('data-theme')`),
      screenshot: await cdp.screenshot(path.join(outDir, 'home_dark_1440.png'))
    };
    await cdp.evalJs(`document.getElementById('btn-theme').click()`);

    // =========================================================================
    // P1-2. PLAYBACK STATE MACHINE (Pause during 270.82 auto-hold -> Resume!)
    // =========================================================================
    await cdp.goto(baseUrl, 450);
    const initialAt = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    // 1. First click plays from 0 -> reaches 270.82 auto-hold
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    await sleep(120);
    const firstStartAt = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    // Wait until auto-hold at 270.82 ps (up to 7s)
    const reachedHold = await cdp.evalJs(`new Promise((res) => {
      const iv = setInterval(() => {
        if (document.getElementById('demo-time').textContent.trim() === '270.82 ps') { clearInterval(iv); res(true); }
      }, 30);
      setTimeout(() => { clearInterval(iv); res(false); }, 7000);
    })`);
    // Pause DURING exact 270.82 ps auto-hold
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    const pausedDuringHold = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    await sleep(250);
    const stillPausedAt = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    // Resume! Check 230ms and 1600ms after resume
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    await sleep(230);
    const afterResume230ms = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    await sleep(1370);
    const afterResume1600ms = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    // 2. Ordinary mid-frame scrub (150.00 ps) -> play -> check no rewind
    await cdp.evalJs(`(() => { const s = document.getElementById('demo-slider'); s.value = '150'; s.dispatchEvent(new Event('input')); })()`);
    const scrubbedMid = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    await sleep(260);
    const midResume260ms = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    // 3. End (320.08 ps) -> click Replay -> returns to ~0 and advances
    await cdp.evalJs(`(() => { const s = document.getElementById('demo-slider'); s.value = s.max; s.dispatchEvent(new Event('input')); })()`);
    const atEndBtn = await cdp.evalJs(`document.getElementById('demo-play').textContent`);
    await cdp.evalJs(`document.getElementById('demo-play').click()`);
    await sleep(180);
    const replay180ms = await cdp.evalJs(`document.getElementById('demo-time').textContent`);
    await cdp.evalJs(`document.getElementById('demo-play').click()`);

    report.p1_2_playbackStateMachine = {
      initialAt,
      firstStartAt,
      reachedHold,
      pausedDuringHold,
      stillPausedAt,
      afterResume230ms,
      afterResume1600ms,
      scrubbedMid,
      midResume260ms,
      atEndBtn,
      replay180ms
    };

    // =========================================================================
    // P1-1 & P1-3. ENGINEERING ANALYSIS PAGE (1440x900 & 1280x720)
    // =========================================================================
    await cdp.setViewport(1440, 900, false);
    await cdp.goto(baseUrl, 450);
    await cdp.evalJs(`document.getElementById('btn-enter-eng').click()`);
    await sleep(800);
    const engCase3Metrics = await cdp.evalJs(`(() => {
      const f = document.getElementById('report-frame');
      const fr = f.getBoundingClientRect();
      const doc = f.contentDocument;
      const stg = doc.getElementById('pcb-stage');
      const sr = stg ? stg.getBoundingClientRect() : null;
      const hero = doc.getElementById('sec-hero');
      return {
        iframeTop: fr.top,
        pcbStageTopInViewport: sr ? Math.round((fr.top + sr.top) * 10) / 10 : null,
        pcbStageHeight: sr ? Math.round(sr.height) : null,
        heroHeight: hero ? Math.round(hero.getBoundingClientRect().height) : null,
        heroText: hero ? hero.innerText.trim() : '',
        viewModes: [...doc.querySelectorAll('#pcb-view-seg button')].map((b) => b.innerText.trim()),
        topPills: [
          document.getElementById('eng-pill-timing')?.innerText.trim(),
          document.getElementById('eng-pill-native')?.innerText.trim()
        ]
      };
    })()`);
    const eng1440Shot = await cdp.screenshot(path.join(outDir, 'eng_case3_1440.png'));

    // Check single-project tune command dialog opens and closes cleanly
    await cdp.evalJs(`document.getElementById('btn-tune-guide')?.click()`);
    await sleep(180);
    const tuneGuideCheck = await cdp.evalJs(`({
      open: Boolean(document.getElementById('tune-dlg')?.open),
      basicCmd: document.getElementById('tune-cmd-basic')?.innerText.trim() || '',
      verifyCmd: document.getElementById('tune-cmd-verify')?.innerText.trim() || ''
    })`);
    await cdp.pressKey('Escape', 'Escape', 27);
    await sleep(120);
    engCase3Metrics.tuneGuideCheck = tuneGuideCheck;

    // Check view switching preserves selectedNet & paused time
    const viewPreserveCheck = await cdp.evalJs(`(async () => {
      const doc = document.getElementById('report-frame').contentDocument;
      // Pause animation and scrub to 400/1000 (~128 ps)
      const scrub = doc.getElementById('pulse-scrub');
      if (scrub) { scrub.value = '400'; scrub.dispatchEvent(new Event('input')); }
      const tBefore = doc.getElementById('pulse-readout')?.innerText || '';
      // Click DQ0 in timing list to select it without leaving view
      const row = doc.querySelector('.ft-row[data-net="DQ0"]');
      if (row) row.click();
      doc.getElementById('btn-close-drawer')?.click();
      const selBefore = doc.getElementById('pcb-sel-name')?.innerText || '';
      // Switch through all 4 modes
      const afterModes = [];
      for (const m of ['before', 'after', 'diff', 'split']) {
        const b = doc.querySelector('#pcb-view-seg button[data-mode="' + m + '"]');
        if (b) b.click();
        afterModes.push({
          mode: m,
          sel: doc.getElementById('pcb-sel-name')?.innerText || '',
          readout: doc.getElementById('pulse-readout')?.innerText || ''
        });
      }
      return { tBefore, selBefore, afterModes };
    })()`);

    // 1280x720 Engineering Analysis check
    await cdp.setViewport(1280, 720, false);
    await sleep(300);
    const eng1280Top = await cdp.evalJs(`(() => {
      const f = document.getElementById('report-frame');
      const sr = f.contentDocument.getElementById('pcb-stage').getBoundingClientRect();
      return Math.round(f.getBoundingClientRect().top + sr.top);
    })()`);
    const eng1280Shot = await cdp.screenshot(path.join(outDir, 'eng_case3_1280.png'));

    // Case 4 Blocked Net Direct Locate Check (1440x900) — tests BOTH DQ1 and DQ2 + drawer close keeps selection!
    await cdp.setViewport(1440, 900, false);
    await cdp.evalJs(`document.querySelector('#eng-sidebar .nav-item[data-id="case4"]').click()`);
    await sleep(800);
    const case4Locate = await cdp.evalJs(`(() => {
      const doc = document.getElementById('report-frame').contentDocument;
      const heroText = doc.getElementById('sec-hero')?.innerText || '';
      const locBtn1 = doc.querySelector('[data-locate-blocked="DQ1"]');
      const locBtn2 = doc.querySelector('[data-locate-blocked="DQ2"]');
      const hasLocateBtn = Boolean(locBtn1 && locBtn2);
      if (locBtn1) locBtn1.click();
      const dq1DrawerOpen = doc.getElementById('net-drawer')?.classList.contains('open');
      const dq1DrawerTitle = doc.getElementById('drawer-title')?.innerText || '';
      const dq1SelName = doc.getElementById('pcb-sel-name')?.innerText || '';
      const dq1DrawerBody = doc.getElementById('drawer-body')?.innerText || '';
      // Close drawer -> verify selection stays intact!
      doc.getElementById('btn-close-drawer')?.click();
      const selAfterDrawerClose = doc.getElementById('pcb-sel-name')?.innerText || '';
      const pillVisibleAfterClose = doc.getElementById('pcb-sel-pill')?.style.display === 'inline-flex';
      // Locate DQ2 as well
      if (locBtn2) locBtn2.click();
      const dq2DrawerTitle = doc.getElementById('drawer-title')?.innerText || '';
      const dq2SelName = doc.getElementById('pcb-sel-name')?.innerText || '';
      return {
        heroText,
        hasLocateBtn,
        drawerOpen: dq1DrawerOpen,
        drawerTitle: dq1DrawerTitle,
        selName: dq1SelName,
        selAfterDrawerClose,
        pillVisibleAfterClose,
        dq2DrawerTitle,
        dq2SelName,
        drawerBodySnippet: dq1DrawerBody.slice(0, 320)
      };
    })()`);
    const case4LocateShot = await cdp.screenshot(path.join(outDir, 'eng_case4_locate.png'));

    // Switch from Case 4 -> Case 2: confirm previous Case 4 selection/drawer cleared AND inspect P1-3 Termination Trend Chart!
    await cdp.evalJs(`document.querySelector('#eng-sidebar .nav-item[data-id="case2"]').click()`);
    await sleep(850);
    const case2Check = await cdp.evalJs(`(() => {
      const doc = document.getElementById('report-frame').contentDocument;
      const prevDrawerCleared = !doc.getElementById('net-drawer')?.classList.contains('open');
      const prevSelCleared = doc.getElementById('pcb-sel-pill')?.style.display !== 'inline-flex';
      // Navigate to Signal Quality
      doc.querySelector('a[href="#sec-eye"]')?.click();
      const swPanel = doc.getElementById('sweep-panel');
      swPanel?.scrollIntoView({ block: 'center' });
      const svgTexts = [...(swPanel?.querySelectorAll('svg text') || [])].map((t) => t.textContent.trim());
      const condText = swPanel?.innerText || '';
      const cmpText = doc.getElementById('eye-cmp-wrap')?.innerText || '';
      // Test selecting 47 Ohm via button/SVG point and keyboard ArrowLeft -> 33 Ohm
      const el47 = swPanel?.querySelector('button[data-ohm="47"], [data-ohm="47"]');
      if (el47) el47.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const afterClick47 = swPanel?.querySelector('.sweep-detail')?.innerText || '';
      let afterArrowLeft = '';
      const activeBtn = swPanel?.querySelector('button[data-ohm="47"]');
      if (activeBtn) {
        activeBtn.focus();
        activeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        afterArrowLeft = swPanel?.querySelector('.sweep-detail')?.innerText || '';
      }
      return {
        prevDrawerCleared,
        prevSelCleared,
        hasDualSubplots: (swPanel?.querySelectorAll('svg [data-subplot]')?.length || 0) >= 2,
        hasYAxisTicks: svgTexts.some((t) => t.endsWith('%')) && svgTexts.some((t) => /^-?\d+$/.test(t) || t.includes('分')),
        svgTextSample: svgTexts.slice(0, 24),
        cmpText,
        condText: condText.slice(0, 480),
        afterClick47,
        afterArrowLeft
      };
    })()`);
    await sleep(250);
    const case2SweepShot = await cdp.screenshot(path.join(outDir, 'eng_case2_sweep_1440.png'));

    report.p1_1_engineeringPage = {
      engCase3Metrics,
      eng1440Shot,
      eng1280Top,
      eng1280Shot,
      viewPreserveCheck,
      case4Locate,
      case4LocateShot
    };
    report.p1_3_terminationChart = { ...case2Check, screenshot: case2SweepShot };

    // =========================================================================
    // P0-2. OPEN PROJECT VALIDATION (Folder, .epcb2, .eprj3 Reject, Edge Cases)
    // =========================================================================
    // Test direct API contracts + UI dialog behavior
    const apiTests = {};
    const postJson = async (endpoint, payload) => {
      const r = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return { status: r.status, body: await r.json() };
    };
    apiTests.case3Folder = await postJson('/api/analyze-local', { projectPath: 'examples/case3_lpddr4_crosslayer_trap', profile: 'auto' });
    const case3PcbTxt = fs.readFileSync(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap/pcb/PCB1.epcb2'), 'utf8');
    const case3ManifestTxt = fs.readFileSync(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap/lpddr4-crosslayer-trap.eprj3'), 'utf8');
    apiTests.case3PcbUpload = await postJson('/api/analyze-upload', { fileName: 'PCB1.epcb2', content: case3PcbTxt, profile: 'auto' });
    apiTests.manifestUploadReject = await postJson('/api/analyze-upload', { fileName: 'lpddr4-crosslayer-trap.eprj3', content: case3ManifestTxt, profile: 'auto' });
    apiTests.emptyFileReject = await postJson('/api/analyze-upload', { fileName: 'empty.epcb2', content: '   ', profile: 'auto' });
    apiTests.wrongExtReject = await postJson('/api/analyze-upload', { fileName: 'notes.txt', content: 'hello', profile: 'auto' });
    apiTests.invalidDirReject = await postJson('/api/analyze-local', { projectPath: 'examples/does_not_exist_dir_xyz', profile: 'auto' });
    // Chinese path with spaces test in OS temp dir
    const cnSpaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'DDR测试 含空格目录_'));
    const copyTree = (src, dst) => {
      fs.mkdirSync(dst, { recursive: true });
      for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, ent.name);
        const d = path.join(dst, ent.name);
        if (ent.isDirectory()) copyTree(s, d);
        else fs.copyFileSync(s, d);
      }
    };
    copyTree(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap'), cnSpaceDir);
    try {
      apiTests.chineseSpaceDir = await postJson('/api/analyze-local', { projectPath: cnSpaceDir, profile: 'auto' });
    } finally {
      fs.rmSync(cnSpaceDir, { recursive: true, force: true });
    }

    // Real UI dialog interaction test: open -> pick .eprj3 -> verify client error + keep current report -> recover with valid folder -> Esc/cancel hygiene
    await cdp.evalJs(`document.getElementById('btn-open-proj').click()`);
    await sleep(200);
    const uiRejectManifest = await cdp.evalJs(`(() => {
      const inp = document.getElementById('inp-file');
      const dt = new DataTransfer();
      dt.items.add(new File(['{"project":"manifest"}'], 'lpddr4-crosslayer-trap.eprj3', { type: 'application/json' }));
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change'));
      return {
        acceptAttr: inp.getAttribute('accept'),
        msg: document.getElementById('open-msg').innerText.trim(),
        dropTitle: document.getElementById('drop-title').innerText.trim(),
        btnDisabled: document.getElementById('btn-run-open').disabled
      };
    })()`);
    const manifestShot = await cdp.screenshot(path.join(outDir, 'open_manifest_reject.png'));

    // Recover by pasting valid Case 3 folder path -> submit -> verify report opens with 11 nets & 49.26 ps
    const uiRecoverFolder = await cdp.evalJs(`(async () => {
      const pInp = document.getElementById('inp-proj-path');
      pInp.value = 'examples/case3_lpddr4_crosslayer_trap';
      pInp.dispatchEvent(new Event('input'));
      document.getElementById('btn-run-open').click();
      await new Promise((r) => setTimeout(r, 900));
      const dlgOpen = document.getElementById('open-dlg').open;
      const title = document.getElementById('eng-title').innerText.trim();
      const doc = document.getElementById('report-frame').contentDocument;
      return {
        dlgOpen,
        title,
        iframeHero: doc?.getElementById('sec-hero')?.innerText.trim() || ''
      };
    })()`);
    const folderOkShot = await cdp.screenshot(path.join(outDir, 'open_folder_recover_ok.png'));

    // Cancel/Esc hygiene: open -> select file -> press Esc -> reopen -> ensure stale file cleared!
    await cdp.evalJs(`document.getElementById('btn-open-proj').click()`);
    await sleep(150);
    await cdp.evalJs(`(() => {
      const inp = document.getElementById('inp-file');
      const dt = new DataTransfer();
      dt.items.add(new File(['dummy'], 'stale.epcb2', { type: 'text/plain' }));
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change'));
    })()`);
    await cdp.pressKey('Escape', 'Escape', 27);
    await sleep(150);
    await cdp.evalJs(`document.getElementById('btn-open-proj').click()`);
    await sleep(150);
    const reopenHygiene = await cdp.evalJs(`({
      dropTitle: document.getElementById('drop-title').innerText.trim(),
      pathVal: document.getElementById('inp-proj-path').value,
      msg: document.getElementById('open-msg').innerText.trim()
    })`);
    await cdp.pressKey('Escape', 'Escape', 27);

    report.p0_2_openProject = {
      apiTests,
      uiRejectManifest,
      manifestShot,
      uiRecoverFolder,
      folderOkShot,
      reopenHygiene
    };

    // Capture REAL non-simulated Verification Center snapshot before fault injection
    await cdp.evalJs(`document.querySelector('[data-pillar="verify"]').click()`);
    await sleep(600);
    const liveVerifyShot = await cdp.screenshot(path.join(outDir, 'verify_center_live_1440.png'));
    const liveVerifySummary = await cdp.evalJs(`(() => {
      const root = document.getElementById('verify-root');
      return [...root.querySelectorAll('.v-kpi')].map((k) => ({
        k: k.querySelector('.k')?.innerText.trim(),
        v: k.querySelector('.v')?.innerText.trim()
      }));
    })()`);

    // =========================================================================
    // P0-1. ISOLATED SIMULATED VERIFICATION CONSISTENCY (CDP Fetch Intercept)
    // =========================================================================
    const realDemo = await (await fetch(`${baseUrl}api/demo-data`)).json();
    const realStatus = await (await fetch(`${baseUrl}api/status`)).json();
    const c3Key = Object.keys(realStatus.byCase || {}).find((k) => k.startsWith('case3'));

    // Build isolated simulated failure payloads (NEVER touches real files on disk!)
    const simDemoFail = {
      ...realDemo,
      nativeClassified: { state: 'FAILED', label: '检出 2 项 DRC 违规', shortLabel: '检出 2 项 DRC 违规', tone: 'err', drcCount: 2, ratlineCount: 0 }
    };
    const simStatusMixed = JSON.parse(JSON.stringify(realStatus));
    if (c3Key && simStatusMixed.byCase[c3Key]) {
      simStatusMixed.byCase[c3Key].formatOk = false;
      simStatusMixed.byCase[c3Key].formatCheck = { ok: false, errorCount: 3 };
      simStatusMixed.byCase[c3Key].timingAfter = 'INCONCLUSIVE';
      simStatusMixed.byCase[c3Key].inconclusiveReason = '缺少参考信号 DQS0_P';
      simStatusMixed.byCase[c3Key].native = { state: 'FAILED', tone: 'err', label: '检出 2 项 DRC 违规', drcCount: 2, ratlineCount: 0 };
      simStatusMixed.formatPassed = Math.max(0, (simStatusMixed.formatPassed || 4) - 1);
      simStatusMixed.formatSummary = { state: 'FAILED', tone: 'err', passed: 3, total: 4, failed: 1, notRun: 0, label: '3 / 4 通过（1 例失败）' };
      simStatusMixed.nativeSummary = { state: 'FAILED', tone: 'err', passed: 0, total: 4, failed: 1, unavailable: 0, notRun: 3, totalDrcViolations: 2, label: '检出 2 项 DRC 违规' };
    }
    const simDemoOverBudget = {
      ...realDemo,
      timingAfter: 'FAIL',
      afterSkewPs: 15.72,
      budgetPs: 12,
      nativeClassified: { state: 'UNAVAILABLE', label: '环境不可用（EDA 未连接）', shortLabel: '环境不可用', tone: 'warn' }
    };

    let activeSimMode = 'mixed';
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: `${baseUrl}api/*`, requestStage: 'Request' }] });
    const fetchHandler = async (ev) => {
      const u = ev.request.url;
      let payload = null;
      if (u.includes('/api/demo-data')) {
        payload = activeSimMode === 'overbudget' ? simDemoOverBudget : simDemoFail;
      } else if (u.includes('/api/status')) {
        payload = activeSimMode === 'corrupt' ? { corrupted: true } : simStatusMixed;
      }
      if (payload) {
        await cdp.send('Fetch.fulfillRequest', {
          requestId: ev.requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }],
          body: Buffer.from(JSON.stringify(payload), 'utf8').toString('base64')
        });
      } else {
        await cdp.send('Fetch.continueRequest', { requestId: ev.requestId });
      }
    };
    cdp.on('Fetch.requestPaused', fetchHandler);

    // Run Sim 1: Basis dialog + Verification Center + Engineering Topbar under injected mixed failures
    activeSimMode = 'mixed';
    await cdp.goto(baseUrl, 550);
    await cdp.evalJs(`document.getElementById('btn-demo-basis').click()`);
    await sleep(200);
    const basisFailText = await cdp.evalJs(`document.getElementById('basis-dlg').innerText.trim()`);
    const simBasisShot = await cdp.screenshot(path.join(outDir, 'sim_p01_basis_fail.png'));
    await cdp.pressKey('Escape', 'Escape', 27);

    await cdp.evalJs(`document.querySelector('[data-pillar="verify"]').click()`);
    await sleep(600);
    const verifyMixed = await cdp.evalJs(`(() => {
      const root = document.getElementById('verify-root');
      const kpis = [...root.querySelectorAll('.v-kpi')].map((k) => ({
        k: k.querySelector('.k')?.innerText.trim(),
        v: k.querySelector('.v')?.innerText.trim(),
        color: getComputedStyle(k.querySelector('.v')).color
      }));
      const firstRow = root.querySelector('table.v-tbl tbody tr')?.innerText.trim() || '';
      return { kpis, firstRow };
    })()`);
    const simVerifyShot = await cdp.screenshot(path.join(outDir, 'sim_p01_verify_mixed.png'));

    // Click through to Case 3 in Engineering Analysis -> verify top bar also shows 无法判定 + 检出 2 项 DRC 违规!
    await cdp.evalJs(`document.querySelector('[data-cid="case3"]').click()`);
    await sleep(600);
    const engMixedPills = await cdp.evalJs(`({
      timing: document.getElementById('eng-pill-timing')?.innerText.trim(),
      timingCls: document.getElementById('eng-pill-timing')?.className,
      native: document.getElementById('eng-pill-native')?.innerText.trim(),
      nativeCls: document.getElementById('eng-pill-native')?.className
    })`);
    const simEngShot = await cdp.screenshot(path.join(outDir, 'sim_p01_eng_mixed.png'));

    // Run Sim 2: Compensated-but-still-over-budget counterexample on Demo tag
    activeSimMode = 'overbudget';
    await cdp.goto(baseUrl, 500);
    const overBudgetTag = await cdp.evalJs(`({
      tagText: document.getElementById('demo-budget-tag')?.innerText.trim(),
      tagClass: document.getElementById('demo-budget-tag')?.className,
      afterVal: document.getElementById('demo-after-val')?.innerText.trim()
    })`);
    await cdp.evalJs(`document.getElementById('btn-demo-basis').click()`);
    await sleep(150);
    const overBudgetBasis = await cdp.evalJs(`document.getElementById('basis-note-2')?.innerText.trim()`);
    await cdp.pressKey('Escape', 'Escape', 27);

    // Run Sim 3: Corrupted /api/status record handling
    activeSimMode = 'corrupt';
    await cdp.goto(baseUrl, 450);
    await cdp.evalJs(`document.querySelector('[data-pillar="verify"]').click()`);
    await sleep(500);
    const corruptVerifyText = await cdp.evalJs(`document.getElementById('verify-root')?.innerText.slice(0, 320)`);

    cdp.off('Fetch.requestPaused', fetchHandler);
    await cdp.send('Fetch.disable');

    report.p0_1_statusConsistency = {
      _note: 'ISOLATED_SIMULATED_FAULT_INJECTION (real disk reports untouched)',
      liveVerifySummary,
      liveVerifyShot,
      basisFailText,
      simBasisShot,
      verifyMixed,
      simVerifyShot,
      engMixedPills,
      simEngShot,
      overBudgetTag,
      overBudgetBasis,
      corruptVerifyText
    };

    // =========================================================================
    // P0-1B. ALL 7 VERIFICATION FAULT PROBES (Real Server API + Chrome UI)
    // =========================================================================
    report.p0_1_sevenProbes = await runSevenChromeProbes(cdp, outputRoot, outDir);

    // =========================================================================
    // P0-3. OFFLINE STANDALONE 7 REPORTS AT 390x844 (Real file:// + Offline!)
    // =========================================================================
    await cdp.setViewport(390, 844, true);
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });

    const outRoot = outputRoot;
    const standaloneFiles = [
      'benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html',
      'benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html',
      'benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html',
      'benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html',
      'orangecrab_audit.html',
      'antmicro_lpddr4_audit.html',
      'butterstick_r10_audit.html'
    ];

    for (const rel of standaloneFiles) {
      const full = path.join(outRoot, rel);
      if (!fs.existsSync(full)) {
        report.p0_3_offlineMobile.push({ file: rel, exists: false });
        continue;
      }
      await cdp.goto(pathToFileURL(full).href, 500);
      const mobCheck = await cdp.evalJs(`(() => {
        const brand = document.querySelector('.topbar .brand')?.getBoundingClientRect();
        const navLinks = [...document.querySelectorAll('.topbar .nav-link')].map((a) => {
          const r = a.getBoundingClientRect();
          return { text: a.innerText.trim(), l: r.left, r: r.right, t: r.top, b: r.bottom };
        });
        const brandOverlapsNav = brand ? navLinks.some((n) => brand.left < n.r - 1 && brand.right > n.l + 1 && brand.top < n.b - 1 && brand.bottom > n.t + 1) : false;
        const navAllInViewport = navLinks.every((n) => n.l >= 0 && n.r <= window.innerWidth + 1);
        const topbarBottom = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
        // Test clicking #sec-timing anchor and verifying title is NOT covered by topbar
        document.querySelector('a[href="#sec-timing"]')?.click();
        return {
          scrollWidth: document.documentElement.scrollWidth,
          rowCount: document.querySelectorAll('#tbl-body tr').length,
          brandTitleAttr: document.querySelector('.brand-name')?.getAttribute('title') || '',
          brandOverlapsNav,
          navAllInViewport,
          navCount: navLinks.length,
          topbarBottom: Math.round(topbarBottom)
        };
      })()`);
      await sleep(350);
      const anchorTopAfterJump = await cdp.evalJs(`(() => {
        const tb = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
        const t = document.querySelector('#sec-timing .sec-title')?.getBoundingClientRect().top || 0;
        window.scrollTo(0, 0);
        return { topbarBottom: Math.round(tb), timingTitleTop: Math.round(t), clear: t >= tb - 1 };
      })()`);

      let extraShot = null;
      let extraInfo = null;
      let topShot = null;
      if (rel.includes('case3')) {
        topShot = await cdp.screenshot(path.join(outDir, 'off_case3_top_390.png'));
      }
      if (rel.includes('case3') || rel.includes('case4')) {
        await cdp.evalJs(`(() => {
          const sp = document.querySelector('#pcb-view-seg button[data-mode="split"]');
          if (sp) sp.click();
          const sc = document.getElementById('pulse-scrub');
          if (sc) { sc.value = '1000'; sc.dispatchEvent(new Event('input')); }
          document.getElementById('sec-pcb')?.scrollIntoView({ block: 'start' });
        })()`);
        await sleep(350);
        extraInfo = await cdp.evalJs(`document.getElementById('pulse-readout')?.innerText || ''`);
        extraShot = await cdp.screenshot(path.join(outDir, rel.includes('case3') ? 'off_case3_390.png' : 'off_case4_390.png'));
      } else if (rel.includes('case2')) {
        await cdp.evalJs(`(() => {
          const el47 = document.querySelector('#sweep-panel button[data-ohm="47"], #sweep-panel [data-ohm="47"]');
          if (el47) el47.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          document.getElementById('eye-cmp-wrap')?.scrollIntoView({ block: 'start' });
        })()`);
        await sleep(350);
        extraInfo = await cdp.evalJs(`(() => {
          const tblWrap = document.querySelector('#eye-cmp-wrap .tbl-wrap');
          return {
            eyeTableOverflowPx: tblWrap ? Math.max(0, tblWrap.scrollWidth - tblWrap.clientWidth) : 0,
            sweepDetail: document.querySelector('#sweep-panel .sweep-detail')?.innerText || ''
          };
        })()`);
        extraShot = await cdp.screenshot(path.join(outDir, 'off_case2_47ohm_390.png'));
      } else if (rel.includes('butterstick')) {
        extraShot = await cdp.screenshot(path.join(outDir, 'off_butterstick_390.png'));
      }

      report.p0_3_offlineMobile.push({
        file: rel,
        exists: true,
        ...mobCheck,
        anchorTopAfterJump,
        topShot,
        extraInfo,
        extraShot
      });
    }

    // Extra long-project-name offline mobile check (verifies ellipsis + tap-to-expand + zero overlap!)
    const longHtmlPath = path.join(outDir, '_tmp_long_name_report.html');
    const c3Html = fs.readFileSync(path.join(outRoot, 'benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html'), 'utf8');
    const longName = 'industrial_ultra_long_lpddr4x_motherboard_rev3_validation_project_2026';
    fs.writeFileSync(longHtmlPath, c3Html.replaceAll('lpddr4-crosslayer-trap', longName), 'utf8');
    await cdp.goto(pathToFileURL(longHtmlPath).href, 450);
    const longNameCheck = await cdp.evalJs(`(() => {
      const bn = document.getElementById('brand-name');
      const br = bn?.getBoundingClientRect();
      const navs = [...document.querySelectorAll('.topbar .nav-link')].map((a) => a.getBoundingClientRect());
      const overlaps = br ? navs.some((n) => br.left < n.right - 1 && br.right > n.left + 1 && br.top < n.bottom - 1 && br.bottom > n.top + 1) : false;
      const allInView = navs.every((n) => n.left >= 0 && n.right <= window.innerWidth + 1);
      const truncated = bn ? bn.scrollWidth > bn.clientWidth : false;
      const titleAttr = bn?.getAttribute('title') || '';
      if (bn) bn.click();
      const expandedHeight = bn?.getBoundingClientRect().height || 0;
      if (bn) bn.click();
      return { scrollWidth: document.documentElement.scrollWidth, overlaps, allInView, truncated, titleAttr, expandedHeight };
    })()`);
    const longNameShot = await cdp.screenshot(path.join(outDir, 'off_long_name_390.png'));
    fs.rmSync(longHtmlPath, { force: true });
    report.p0_3_longNameMobile = { ...longNameCheck, screenshot: longNameShot };

    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });
  } finally {
    await chrome.shutdown();
    await new Promise((resolve) => srv.close(resolve));
  }

  // =========================================================================
  // STRICT ASSERTION GATE (Non-zero exit on ANY regression or false-green!)
  // =========================================================================
  const assertions = [];
  const check = (name, cond, detail = '') => assertions.push({ name, ok: Boolean(cond), detail });

  check('zero_page_errors', report.pageErrors.length === 0, JSON.stringify(report.pageErrors));
  check('zero_console_errors', report.consoleErrors.length === 0, JSON.stringify(report.consoleErrors));
  check('zero_http_errors', report.httpErrors.length === 0, JSON.stringify(report.httpErrors));

  for (const vp of ['1920x1080', '1440x900', '1280x720', '390x844']) {
    const m = report.homepageFreeze[vp];
    check(`home_${vp}_no_overflow_no_overlap`, m && m.scrollWidth <= m.vw && !m.navOverlap && m.nwSingleLine !== false, JSON.stringify({ sw: m?.scrollWidth, vw: m?.vw, navOverlap: m?.navOverlap, nwSingleLine: m?.nwSingleLine }));
  }
  check('home_1440_bar_above_fold', report.homepageFreeze['1440x900']?.barBottom <= 900, String(report.homepageFreeze['1440x900']?.barBottom));
  check('home_1280_bar_above_fold', report.homepageFreeze['1280x720']?.barBottom <= 720, String(report.homepageFreeze['1280x720']?.barBottom));
  check('home_dark_mode', report.homepageFreeze.dark1440?.theme === 'dark', report.homepageFreeze.dark1440?.theme);

  const pb = report.p1_2_playbackStateMachine;
  check('playback_hold_and_resume_no_rewind', pb.reachedHold && pb.pausedDuringHold === '270.82 ps' && pb.stillPausedAt === '270.82 ps' && parseFloat(pb.afterResume230ms) > 270.82, JSON.stringify(pb));
  check('playback_mid_resume_no_rewind', parseFloat(pb.midResume260ms) > 150, pb.midResume260ms);

  const eng = report.p1_1_engineeringPage;
  check('eng_pcb_top_1440', eng.engCase3Metrics?.pcbStageTopInViewport <= 340, String(eng.engCase3Metrics?.pcbStageTopInViewport));
  check('eng_pcb_top_1280', eng.eng1280Top <= 340, String(eng.eng1280Top));
  check(
    'eng_tune_command_guide',
    eng.engCase3Metrics?.tuneGuideCheck?.open &&
      eng.engCase3Metrics?.tuneGuideCheck?.basicCmd.includes('node bin/ddr-tunepro.mjs tune examples/case3_lpddr4_crosslayer_trap --out ./output/case3-review') &&
      eng.engCase3Metrics?.tuneGuideCheck?.verifyCmd.includes('--verify'),
    JSON.stringify(eng.engCase3Metrics?.tuneGuideCheck)
  );
  check(
    'eng_case4_locate_dq1_dq2',
    eng.case4Locate?.hasLocateBtn &&
      eng.case4Locate?.drawerOpen &&
      eng.case4Locate?.drawerTitle === 'DQ1' &&
      eng.case4Locate?.selName.includes('DQ1') &&
      eng.case4Locate?.dq2DrawerTitle === 'DQ2' &&
      eng.case4Locate?.dq2SelName.includes('DQ2'),
    JSON.stringify(eng.case4Locate)
  );

  const sw = report.p1_3_terminationChart;
  check('case2_dual_subplots_and_keyboard', sw.hasDualSubplots && sw.hasYAxisTicks && sw.afterClick47.includes('47 Ω') && sw.afterArrowLeft.includes('33 Ω'), JSON.stringify({ dual: sw.hasDualSubplots, y: sw.hasYAxisTicks, c47: sw.afterClick47, left: sw.afterArrowLeft }));

  const op = report.p0_2_openProject;
  check('open_valid_inputs_200', op.apiTests.case3Folder.status === 200 && op.apiTests.case3PcbUpload.status === 200 && op.apiTests.chineseSpaceDir.status === 200 && op.apiTests.case3Folder.body.ddrNetCount === 11, 'folder/pcb/cn-space');
  check('open_invalid_inputs_400', op.apiTests.manifestUploadReject.status === 400 && op.apiTests.emptyFileReject.status === 400 && op.apiTests.wrongExtReject.status === 400 && op.apiTests.invalidDirReject.status === 400, '4 invalid inputs rejected');
  check('open_ui_recover_and_esc_hygiene', op.uiRecoverFolder?.dlgOpen === false && op.reopenHygiene?.dropTitle === '选择 .epcb2 单板文件' && op.reopenHygiene?.pathVal === '', JSON.stringify(op.reopenHygiene));

  evaluateProbeAssertions(report.p0_1_sevenProbes, assertions);

  check('offline_mobile_7_reports', report.p0_3_offlineMobile.length === 7 && report.p0_3_offlineMobile.every((r) => r.exists && r.scrollWidth <= 390 && !r.brandOverlapsNav && r.navAllInViewport && r.anchorTopAfterJump?.clear), `${report.p0_3_offlineMobile.filter((r) => r.exists).length}/7`);
  check('offline_mobile_long_name', report.p0_3_longNameMobile && report.p0_3_longNameMobile.scrollWidth <= 390 && !report.p0_3_longNameMobile.overlaps && report.p0_3_longNameMobile.truncated, JSON.stringify(report.p0_3_longNameMobile));

  const failedAssertions = assertions.filter((a) => !a.ok);
  report.assertionsSummary = {
    total: assertions.length,
    passed: assertions.length - failedAssertions.length,
    failed: failedAssertions.length,
    failedItems: failedAssertions
  };

  const logPath = path.join(outDir, `browser-verify-${mode}.json`);
  fs.writeFileSync(logPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(
    JSON.stringify(
      {
        mode,
        logPath,
        assertions: report.assertionsSummary,
        pageErrors: report.pageErrors,
        consoleErrors: report.consoleErrors,
        httpErrors: report.httpErrors
      },
      null,
      2
    )
  );

  if (failedAssertions.length > 0) {
    console.error(`[FAIL] ${failedAssertions.length}/${assertions.length} browser verification assertions failed.`);
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeProjectFromPath, tuneProjectFromPath } from '../src/index.mjs';
import {
  CANONICAL_BENCHMARK_CASES,
  CANONICAL_BENCHMARK_META,
  classifyCaseNativeVerify,
  classifyFormatCheck,
  classifyTimingStatus,
  summarizeExternalBoardAudit,
  summarizeSuiteFormatCheck,
  summarizeSuiteNativeVerify
} from '../src/report/verification-status.mjs';
import { buildLiveStatusPayload, createWorkbenchServer } from '../src/workbench/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempHtml(name) {
  return path.join(os.tmpdir(), `ddrtune_rep_${name}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.html`);
}

function extractEmbeddedData(html) {
  const m = html.match(/<script id="ddr-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'HTML report must contain embedded ddr-data JSON');
  return JSON.parse(m[1]);
}

test('Generic Read-Only Reports: never leak preset DDR3L/production-board copy onto LPDDR4 or DDR4 boards', () => {
  const cases = [
    { dir: 'case3_lpddr4_crosslayer_trap', expectedProfile: 'LPDDR4-3200', expectAddrCmd: false, expectByteLane: true },
    { dir: 'case2_ddr3_tbranch_termination', expectedProfile: 'DDR3L-1600', expectAddrCmd: true, expectByteLane: false },
    { dir: 'case4_adversarial_split_congested', expectedProfile: 'DDR4-2400', expectAddrCmd: false, expectByteLane: true }
  ];

  for (const c of cases) {
    const htmlPath = makeTempHtml(c.dir);
    try {
      analyzeProjectFromPath(path.join(REPO_ROOT, 'examples', c.dir), {
        profile: 'auto',
        reportHtmlPath: htmlPath
      });
      const html = fs.readFileSync(htmlPath, 'utf8');
      assert.equal(html.includes('真实 6 层 DDR3L 量产板'), false, `${c.dir} read-only report must NOT contain preset DDR3L production-board text`);
      assert.equal(html.includes('OrangeCrab'), false, `${c.dir} read-only report must NOT leak OrangeCrab name`);
      // Font stack must NOT end with bare monospace before Chinese sans-serif (anti-NSimSun regression)
      const monoDecl = html.match(/--mono:\s*([^;]+);/);
      assert.ok(monoDecl, 'Report CSS must define --mono variable');
      assert.equal(/\bmonospace\b/.test(monoDecl[1]), false, '--mono must not use bare monospace which causes Windows NSimSun CJK fallback');

      const data = extractEmbeddedData(html);
      assert.equal(data.meta.hasTuning, false);
      assert.equal(data.meta.profile.name, c.expectedProfile);
      assert.equal(data.applicability.addrCmd, c.expectAddrCmd);
      assert.equal(data.applicability.byteLane, c.expectByteLane);
    } finally {
      if (fs.existsSync(htmlPath)) fs.rmSync(htmlPath, { force: true });
    }
  }
});

test('Native Verification Classifier: strict evidence completeness, contradiction rejection, and 6-state separation', () => {
  const validPass = {
    status: 'PASS',
    ok: true,
    drcState: 'passed',
    drcCount: 0,
    ratlineCount: 0,
    pourCount: 2,
    rebuiltPouredCount: 2
  };

  // 1. All skipped -> NOT_RUN
  const skipped = [1, 2, 3, 4].map(() => classifyCaseNativeVerify(null, 'SKIPPED'));
  assert.equal(skipped[0].state, 'NOT_RUN');
  assert.equal(skipped[0].tone, 'neutral');
  const sumNotRun = summarizeSuiteNativeVerify(skipped);
  assert.equal(sumNotRun.state, 'NOT_RUN');
  assert.equal(sumNotRun.label, '待执行');

  // 2. Bridge offline -> UNAVAILABLE
  const offline = [1, 2, 3, 4].map(() => classifyCaseNativeVerify({ status: 'BRIDGE_OFFLINE', ok: false }));
  assert.equal(offline[0].state, 'UNAVAILABLE');
  assert.equal(offline[0].tone, 'warn');
  const sumOffline = summarizeSuiteNativeVerify(offline);
  assert.equal(sumOffline.state, 'UNAVAILABLE');
  assert.equal(sumOffline.label, '环境不可用（EDA 未连接）');

  // 3. Complete evidence all pass -> PASSED
  const allPass = [1, 2, 3, 4].map(() => classifyCaseNativeVerify(validPass));
  const sumPass = summarizeSuiteNativeVerify(allPass);
  assert.equal(sumPass.state, 'PASSED');
  assert.equal(sumPass.tone, 'ok');
  assert.equal(sumPass.label, '4/4 DRC 通过');

  // 4. Incomplete counts claiming PASS -> MUST return INCOMPLETE (warn), NEVER PASSED!
  const noCounts = classifyCaseNativeVerify({ status: 'PASS', ok: true });
  assert.equal(noCounts.state, 'INCOMPLETE');
  assert.equal(noCounts.tone, 'warn');
  assert.ok(noCounts.label.includes('记录不完整'));
  assert.ok(noCounts.reason.includes('重新验证'));

  const missingPours = classifyCaseNativeVerify({ status: 'PASS', ok: true, drcState: 'passed', drcCount: 0, ratlineCount: 0 });
  assert.equal(missingPours.state, 'INCOMPLETE');
  assert.equal(missingPours.tone, 'warn');

  const noFormatCounts = classifyFormatCheck({ ok: true });
  assert.equal(noFormatCounts.state, 'INCOMPLETE');
  assert.equal(noFormatCounts.tone, 'warn');
  assert.ok(noFormatCounts.label.includes('记录不完整'));

  // 5. Simulated mixed failure (3 PASS + 1 FAIL with 2 DRC errors) -> MUST report FAILED in red!
  const mixed = [
    classifyCaseNativeVerify(validPass),
    classifyCaseNativeVerify(validPass),
    classifyCaseNativeVerify(validPass),
    classifyCaseNativeVerify({ status: 'DRC_FAILED', ok: false, drcState: 'failed', drcCount: 2, ratlineCount: 0, pourCount: 2, rebuiltPouredCount: 2 })
  ];
  assert.equal(mixed[3].state, 'FAILED');
  assert.equal(mixed[3].tone, 'err');
  assert.equal(mixed[3].label, '检出 2 项 DRC 违规');
  const sumFail = summarizeSuiteNativeVerify(mixed);
  assert.equal(sumFail.state, 'FAILED');
  assert.equal(sumFail.tone, 'err');
  assert.equal(sumFail.label, '检出 2 项 DRC 违规');
  assert.equal(sumFail.totalDrcViolations, 2);

  // 6. Contradictory PASS with drcState='failed' and rebuiltPouredCount=0 (of 2) -> FAILED (red) naming 铺铜 0/2!
  const badDrcPour = classifyCaseNativeVerify({
    ...validPass,
    drcState: 'failed',
    rebuiltPouredCount: 0
  });
  assert.equal(badDrcPour.state, 'FAILED');
  assert.equal(badDrcPour.tone, 'err');
  assert.equal(badDrcPour.contradictory, true);
  assert.ok(badDrcPour.label.includes('铺铜 0/2'));
  assert.ok(badDrcPour.label.includes('记录矛盾'));

  // 7. Partial copper rebuild failure -> FAILED
  const partialPour = classifyCaseNativeVerify({ status: 'COPPER_REBUILD_INCOMPLETE', ok: false, drcCount: 0, ratlineCount: 0 });
  assert.equal(partialPour.state, 'FAILED');
  assert.equal(partialPour.tone, 'err');

  // 8. Contradictory ok:true with drcCount>0 or corrupt non-object record -> err, never green!
  const contradict = classifyCaseNativeVerify({ ...validPass, drcCount: 2 });
  assert.equal(contradict.state, 'FAILED');
  assert.equal(contradict.tone, 'err');
  const corrupt = classifyCaseNativeVerify('corrupted-string');
  assert.equal(corrupt.state, 'INVALID');
  assert.equal(corrupt.tone, 'err');
});

test('Round-5 P0-1: Unified Timing + Format + External Board Audit Classifiers (no binary fallbacks, denominator preserved)', () => {
  // Timing: INCONCLUSIVE must NEVER collapse to 存在时序超限
  const tInc = classifyTimingStatus({ status: 'INCONCLUSIVE' }, { reason: '缺少 DQS0_P' });
  assert.equal(tInc.state, 'INCONCLUSIVE');
  assert.equal(tInc.tone, 'warn');
  assert.equal(tInc.label, '无法判定');
  assert.ok(tInc.reason.includes('DQS0_P'));

  // Timing: Compensated-but-still-over-budget counterexample (15.72 ps > 12 ps) even if marked PASS -> FAIL!
  const tOver = classifyTimingStatus({ status: 'PASS' }, { actualPs: 15.72, limitPs: 12 });
  assert.equal(tOver.state, 'FAIL');
  assert.equal(tOver.tone, 'err');
  assert.equal(tOver.contradictory, true);
  assert.ok(tOver.reason.includes('3.72'));

  // Format: ok:false must NEVER collapse to 未检查
  const fFail = classifyFormatCheck({ ok: false, errorCount: 3 });
  assert.equal(fFail.state, 'FAILED');
  assert.equal(fFail.tone, 'err');
  assert.equal(fFail.label, '格式检查失败（3 处错误）');

  // Format contradiction (ok:true with errorCount>0) -> FAILED
  const fContra = classifyFormatCheck({ ok: true, errorCount: 2 });
  assert.equal(fContra.state, 'FAILED');
  assert.equal(fContra.tone, 'err');

  // Format suite aggregates: preserve denominator & never green on partial/failed
  const sumFmtFail = summarizeSuiteFormatCheck([
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck({ ok: false, errorCount: 3 })
  ]);
  assert.equal(sumFmtFail.state, 'FAILED');
  assert.equal(sumFmtFail.tone, 'err');
  assert.equal(sumFmtFail.label, '3/4 通过，1 例失败');

  const sumFmtPartial = summarizeSuiteFormatCheck([
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck({ ok: true, errorCount: 0 }),
    classifyFormatCheck(null)
  ]);
  assert.equal(sumFmtPartial.state, 'PARTIAL');
  assert.equal(sumFmtPartial.tone, 'warn');
  assert.equal(sumFmtPartial.label, '3/4 通过，1 例未检查');

  // External board audit reading from real REPAIR_AUDIT.json files (zero hardcoded strings)
  const livePayload = buildLiveStatusPayload();
  assert.equal(Array.isArray(livePayload.externalBoards), true);
  assert.equal(livePayload.externalBoards.length, 3);
  const oc = livePayload.externalBoards.find((b) => b.id === 'orangecrab');
  const am = livePayload.externalBoards.find((b) => b.id === 'lpddr4');
  const bs = livePayload.externalBoards.find((b) => b.id === 'butterstick');
  assert.equal(oc?.format?.label, '8/8 0 错误');
  assert.equal(am?.format?.label, '5/5 0 错误');
  assert.equal(bs?.format?.state, 'PARTIAL');
  assert.ok(bs?.format?.label.includes('PCB 0 错'));
  const missingExt = summarizeExternalBoardAudit(null);
  assert.equal(missingExt.available, false);
  assert.equal(missingExt.format.label, '未核验');
});

test('Case 3 Spotlight & Signal Propagation Paths: exact 0.00mm pre-tuning planar match and +8.32mm timed extension', () => {
  const outDir = path.join(os.tmpdir(), `ddrtune_spot_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`);
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), {
      outDir,
      verifyNative: false,
      reportHtml: true
    });
    const html = fs.readFileSync(res.reportHtmlPath, 'utf8');
    const data = extractEmbeddedData(html);
    assert.equal(data.crossLayerTrap.detected, true);
    assert.equal(data.crossLayerTrap.planarSpreadMm, 0);
    assert.equal(data.crossLayerTrap.planarSampleMm, 45.72);
    assert.ok(data.crossLayerTrap.fastAddedPlanarMm > 8 && data.crossLayerTrap.fastAddedPlanarMm < 8.6);
    assert.ok(data.spotlight, 'Case 3 must build spotlight contrasting pair');
    assert.equal(data.spotlight.defaultSpotlightOn, true);
    assert.equal(data.spotlight.beforePaths.length, 2);
    assert.equal(data.spotlight.afterPaths.length, 2);
    const bDelta = Math.abs(data.spotlight.beforePaths[1].totalPs - data.spotlight.beforePaths[0].totalPs);
    const aDelta = Math.abs(data.spotlight.afterPaths[1].totalPs - data.spotlight.afterPaths[0].totalPs);
    assert.ok(bDelta > 45, `Before pulse paths must differ by >45 ps, got ${bDelta}`);
    assert.ok(aDelta < 0.5, `After pulse paths must synchronize within 0.5 ps, got ${aDelta}`);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('Blind Generalization — Net-Name Permutation (DQ0<->DQ4 Swap): hero & spotlight select true fast net without hardcoding', () => {
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_swap_'));
  const srcCopy = path.join(workRoot, 'case3_swapped');
  const outDir = path.join(workRoot, 'out_tuned');
  try {
    fs.cpSync(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), srcCopy, { recursive: true });
    const pcbPath = path.join(srcCopy, 'pcb', 'PCB1.epcb2');
    let pcbText = fs.readFileSync(pcbPath, 'utf8');
    // Swap DQ0 <-> DQ4 net names while keeping physical geometry & layers 100% identical
    pcbText = pcbText.replace(/"DQ0"/g, '"__TMP_DQ__"').replace(/"DQ4"/g, '"DQ0"').replace(/"__TMP_DQ__"/g, '"DQ4"');
    fs.writeFileSync(pcbPath, pcbText, 'utf8');

    const res = tuneProjectFromPath(srcCopy, { outDir, verifyNative: false, reportHtml: true });
    assert.equal(res.verdicts.timingAfter, 'PASS');
    const html = fs.readFileSync(res.reportHtmlPath, 'utf8');
    const data = extractEmbeddedData(html);

    assert.equal(data.crossLayerTrap.detected, true);
    // After swap, DQ0 is now on the SLOW inner layer (~320.08 ps), so fastNet MUST NOT be DQ0!
    assert.notEqual(data.crossLayerTrap.fastNet, 'DQ0', 'Must not hardcode DQ0 as fast net when DQ0 is on slow layer');
    assert.ok(data.crossLayerTrap.fastAddedPlanarMm > 8.0, `Expected >8 mm extension on true fast net, got ${data.crossLayerTrap.fastAddedPlanarMm}`);
    assert.ok(data.spotlight && data.spotlight.beforePaths.length === 2 && data.spotlight.afterPaths.length === 2);
    const bDelta = Math.abs(data.spotlight.beforePaths[1].totalPs - data.spotlight.beforePaths[0].totalPs);
    const aDelta = Math.abs(data.spotlight.afterPaths[1].totalPs - data.spotlight.afterPaths[0].totalPs);
    assert.ok(bDelta > 45, `Swapped beforePaths must reflect ~49 ps skew, got ${bDelta}`);
    assert.ok(aDelta < 0.5, `Swapped afterPaths must converge within 0.5 ps, got ${aDelta}`);
  } finally {
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
});

test('Blind Generalization — Byte-Lane Renaming (LANE2: DQ16..23, DQS2, DM2): detects trap & converges cleanly', () => {
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_lane2_'));
  const srcCopy = path.join(workRoot, 'case3_lane2');
  const outDir = path.join(workRoot, 'out_tuned');
  try {
    fs.cpSync(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), srcCopy, { recursive: true });
    const pcbPath = path.join(srcCopy, 'pcb', 'PCB1.epcb2');
    let pcbText = fs.readFileSync(pcbPath, 'utf8');
    for (let i = 0; i <= 7; i++) {
      pcbText = pcbText.replace(new RegExp(`"DQ${i}"`, 'g'), `"DQ${i + 16}"`);
    }
    pcbText = pcbText
      .replace(/"DQS0_P"/g, '"DQS2_P"')
      .replace(/"DQS0_N"/g, '"DQS2_N"')
      .replace(/"DM0"/g, '"DM2"');
    fs.writeFileSync(pcbPath, pcbText, 'utf8');

    const res = tuneProjectFromPath(srcCopy, { outDir, verifyNative: false, reportHtml: true });
    assert.equal(res.verdicts.timingAfter, 'PASS');
    const html = fs.readFileSync(res.reportHtmlPath, 'utf8');
    const data = extractEmbeddedData(html);
    assert.equal(data.crossLayerTrap.detected, true);
    assert.equal(data.crossLayerTrap.laneKey, 'LANE2');
    assert.ok(data.crossLayerTrap.fastAddedPlanarMm > 8.0);
  } finally {
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
});

test('Case 4 Non-Zero Residual & Group Context: never rewrites 0.28 ps to 0.00 ps and discloses whole-lane violation', () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_c4_'));
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case4_adversarial_split_congested'), {
      outDir,
      overwrite: true,
      verifyNative: false,
      reportHtml: true
    });
    const html = fs.readFileSync(res.reportHtmlPath, 'utf8');
    const data = extractEmbeddedData(html);
    assert.ok(data.spotlight?.groupContext, 'Case 4 spotlight must attach whole-group violation context');
    assert.equal(data.spotlight.groupContext.groupStillViolating, true);
    assert.ok(data.spotlight.groupContext.groupAfterWorstSkewPs > 12);
    // Ensure non-zero delta (< 0.5 ps) is NOT rewritten to literal "时差 0.00 ps"
    assert.equal(html.includes('deltaPs < 0.5\n                ? '), false);
    assert.ok(html.includes('已达同步容差'), 'Report must preserve exact non-zero tolerance readout');
    assert.ok(html.includes('整组最大偏斜仍为'), 'Report must disclose whole-group residual skew');
    // Ensure pause-then-zoom bug is fixed (never falls back to maxT when paused)
    assert.equal(html.includes('state.pulsePlaying ? Math.min(maxT, state.pulseClockPs) : maxT'), false);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('5-Corner Manufacturing Tolerance & Silicon PVT Sensitivity: physical Z0 & delay monotonicity', () => {
  const res = analyzeProjectFromPath(path.join(REPO_ROOT, 'examples', 'case2_ddr3_tbranch_termination'), {
    profile: 'auto',
    sensitivity: true
  });
  assert.ok(res.sensitivity, 'Sensitivity report must be produced');
  assert.equal(res.sensitivity.corners.length, 5);
  assert.ok(res.sensitivity.impedanceEnvelope.length >= 1);
  const byId = Object.fromEntries(res.sensitivity.corners.map((c) => [c.id, c]));
  assert.ok(byId.fast_low_er.eye.t50DelayPs < byId.slow_high_er.eye.t50DelayPs, 'Fast/low-er corner must arrive earlier than slow/high-er corner');
  assert.ok(byId.er_minus_10.eye.t50DelayPs < byId.er_plus_10.eye.t50DelayPs, 'er -10% must propagate faster than er +10%');
  assert.ok(byId.fast_low_er.eye.overshootPct >= byId.slow_high_er.eye.overshootPct, 'Lower driver Zdrv + higher Z0 fast corner must have >= overshoot vs slow corner');
});

test('External Real Hardware #2 — Antmicro LPDDR4 Testbed (6-Layer SO-DIMM, Apache-2.0)', () => {
  const dir = path.join(REPO_ROOT, 'examples', 'external_antmicro_lpddr4');
  const res = analyzeProjectFromPath(dir, { profile: 'LPDDR4-3200', sensitivity: true });
  assert.equal(res.analysisPublic.stackup.layers.length, 6);
  assert.equal(res.analysisPublic.summary.ddrNetCount, 35);
  assert.equal(res.analysisPublic.summary.byteLaneCount, 2);
  assert.equal(res.analysisPublic.summary.disconnectedNetCount, 0);
  assert.ok(res.analysisPublic.summary.intraPairWorstSkewPs < 1.0);
  assert.ok(res.analysisPublic.summary.byteLaneWorstSkewPs < 2.0);
  assert.ok(res.analysisPublic.nets.some((n) => n.sourceDesignator === 'J1'), 'Must launch LPDDR4 nets from SO-DIMM edge connector J1');
  const audit = JSON.parse(fs.readFileSync(path.join(dir, 'REPAIR_AUDIT.json'), 'utf8'));
  assert.equal(audit.invariants.ddrTimingSummaryIdentical, true);
  assert.equal(audit.nativeVerify.formatChecks.every((f) => f.ok && f.errorCount === 0), true);
});

test('External Real Hardware #3 — ButterStick r1.0 (8-Layer Dual-Chip DDR3L, CERN OHL-S v2)', () => {
  const dir = path.join(REPO_ROOT, 'examples', 'external_butterstick_r10_ddr3l');
  const res = analyzeProjectFromPath(dir, { profile: 'DDR3L-1600', sensitivity: false });
  assert.equal(res.analysisPublic.stackup.layers.length, 8);
  assert.equal(res.analysisPublic.summary.ddrNetCount, 55);
  assert.equal(res.analysisPublic.summary.byteLaneCount, 2);
  assert.equal(res.analysisPublic.summary.disconnectedNetCount, 0);
  assert.equal(res.analysisPublic.summary.splitCrossingNetCount, 0);
  const flyByCount = res.analysisPublic.nets.filter((n) => n.topologyType === 'FLY_BY').length;
  assert.ok(flyByCount >= 40, `Expected >=40 dual-chip Fly-by nets across U11/U12, got ${flyByCount}`);
  const audit = JSON.parse(fs.readFileSync(path.join(dir, 'REPAIR_AUDIT.json'), 'utf8'));
  assert.equal(audit.invariants.ddrTimingSummaryIdentical, true);
  const pcbFmt = audit.nativeVerify.formatChecks.find((f) => f.file.endsWith('PCB1.epcb2'));
  assert.equal(pcbFmt?.ok, true);
  assert.equal(pcbFmt?.errorCount, 0);
});

test('Tracked Workbench Server (src/workbench/server.mjs): 3-pillar shell, real /api/demo-data, Esc dialogs, & live local/upload analysis APIs', async () => {
  const srv = createWorkbenchServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const { port } = srv.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const idx = await fetch(`${base}/`);
    assert.equal(idx.status, 200);
    const idxHtml = await idx.text();
    assert.ok(idxHtml.includes('交互演示'), 'Workbench must expose 交互演示 pillar');
    assert.ok(idxHtml.includes('工程分析'), 'Workbench must expose 工程分析 pillar');
    assert.ok(idxHtml.includes('验证中心'), 'Workbench must expose 验证中心 pillar');
    assert.ok(idxHtml.includes('打开工程'), 'Workbench must expose concise 打开工程 trigger');
    assert.ok(idxHtml.includes('<dialog class="clean-dlg" id="open-dlg">'), 'Open project modal must use native <dialog> supporting Esc close');
    assert.ok(idxHtml.includes('OrangeCrab') && idxHtml.includes('Antmicro') && idxHtml.includes('ButterStick'));

    // Verify 100% data-driven Interactive Demo endpoint reads real Case 3 model output
    const demoRes = await fetch(`${base}/api/demo-data`);
    assert.equal(demoRes.status, 200);
    const demo = await demoRes.json();
    if (demo.available) {
      assert.ok(demo.beforeSkewPs > 45);
      assert.ok(demo.afterSkewPs < 0.5);
      assert.ok(demo.spotlight?.beforePaths?.length === 2 && demo.spotlight?.afterPaths?.length === 2);
    }

    // Verify local-path read-only analysis API
    const postRes = await fetch(`${base}/api/analyze-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectPath: 'examples/external_antmicro_lpddr4', profile: 'LPDDR4-3200' })
    });
    assert.equal(postRes.status, 200);
    const body = await postRes.json();
    assert.equal(body.ddrNetCount, 35);
    assert.equal(body.profile, 'LPDDR4-3200');
    assert.ok(body.reportUrl.startsWith('/live-report/'));

    const repRes = await fetch(`${base}${body.reportUrl}`);
    assert.equal(repRes.status, 200);
    const repHtml = await repRes.text();
    const repData = extractEmbeddedData(repHtml);
    assert.equal(repData.meta.profile.name, 'LPDDR4-3200');
    assert.equal(repData.sensitivity?.corners?.length, 5);
    assert.equal(repHtml.includes('OrangeCrab'), false);
    // Verify UI/UX architecture invariants in generated HTML report
    assert.ok(repHtml.includes('scroll-margin-top: 74px'), 'Report sections must set scroll-margin-top so sticky header never occludes headings');
    assert.ok(repHtml.includes('id="pcb-view-seg"'), 'Report must expose unified single PCB view switcher');
    assert.equal(repHtml.includes('id="pulse-phase-seg"'), false, 'Report must NOT contain duplicate pulse-bar view switcher');

    // Verify file-upload single-board read-only analysis API
    const pcbContent = fs.readFileSync(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap/pcb/PCB1.epcb2'), 'utf8');
    const upRes = await fetch(`${base}/api/analyze-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'case3_blind.epcb2', content: pcbContent, profile: 'LPDDR4-3200' })
    });
    assert.equal(upRes.status, 200);
    const upBody = await upRes.json();
    assert.equal(upBody.ddrNetCount, 11);
    assert.ok(upBody.reportUrl.startsWith('/live-report/'));

    // Round-5 P0-2: Open-Project strict validation (never append .epcb2 to .eprj3, zero temp paths/English leaks)
    assert.ok(idxHtml.includes('accept=".epcb2"'), 'File picker must restrict accept to .epcb2');
    assert.equal(idxHtml.includes('accept=".epcb2,.eprj3"'), false, 'File picker must NOT accept .eprj3');
    assert.equal(idxHtml.includes('Math.abs(ds.at - ds.fastArrivePs) < 0.05'), false, 'P1-2 FSM must NOT use timestamp equality rewind');

    const manifestTxt = fs.readFileSync(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap/lpddr4-crosslayer-trap.eprj3'), 'utf8');
    const rejManifest = await fetch(`${base}/api/analyze-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'lpddr4-crosslayer-trap.eprj3', content: manifestTxt, profile: 'auto' })
    });
    assert.equal(rejManifest.status, 400);
    const rejManifestBody = await rejManifest.json();
    assert.equal(rejManifestBody.error, '请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。');
    assert.equal(/Temp|ddrtune_upload_|DOCHEAD|\.eprj3\.epcb2/i.test(rejManifestBody.error), false);

    const rejWrongExt = await fetch(`${base}/api/analyze-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'notes.txt', content: 'plain text', profile: 'auto' })
    });
    assert.equal(rejWrongExt.status, 400);
    const rejWrongBody = await rejWrongExt.json();
    assert.equal(/Temp|ddrtune_upload_|DOCHEAD/i.test(rejWrongBody.error), false);

    const rejEmpty = await fetch(`${base}/api/analyze-upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: 'empty.epcb2', content: '   ', profile: 'auto' })
    });
    assert.equal(rejEmpty.status, 400);

    const rejBadDir = await fetch(`${base}/api/analyze-local`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectPath: 'examples/nonexistent_dir_round5', profile: 'auto' })
    });
    assert.equal(rejBadDir.status, 400);
    const rejBadDirBody = await rejBadDir.json();
    assert.equal(/[A-Za-z]:\\|ENOENT/i.test(rejBadDirBody.error), false);

    // Chinese path with spaces must analyze cleanly (use explicit copy helper to avoid Node 22 Windows fs.cpSync non-ASCII quirks)
    const cnDir = fs.mkdtempSync(path.join(os.tmpdir(), 'DDR测试 含空格路径_'));
    const copyTreeSync = (src, dst) => {
      fs.mkdirSync(dst, { recursive: true });
      for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
        const s = path.join(src, ent.name);
        const d = path.join(dst, ent.name);
        if (ent.isDirectory()) copyTreeSync(s, d);
        else fs.copyFileSync(s, d);
      }
    };
    copyTreeSync(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap'), cnDir);
    assert.ok(fs.existsSync(path.join(cnDir, 'pcb', 'PCB1.epcb2')), 'Copied Chinese/space dir must contain pcb/PCB1.epcb2');
    try {
      const cnRes = await fetch(`${base}/api/analyze-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: cnDir, profile: 'auto' })
      });
      const cnRaw = await cnRes.text();
      assert.equal(cnRes.status, 200, `Expected 200 for Chinese/space dir (${cnDir}), got ${cnRes.status}: ${cnRaw}`);
      const cnBody = JSON.parse(cnRaw);
      assert.equal(cnBody.ddrNetCount, 11);
      assert.equal(cnBody.profile, 'LPDDR4-3200');
    } finally {
      fs.rmSync(cnDir, { recursive: true, force: true });
    }
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('Round-5 P0-3 / P1-1 / P1-3 Template Invariants: 2-row mobile topbar, zoom-br, Case 4 blocked locate, and dual-subplot sweep', () => {
  const out2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_r5_c2_'));
  const out4 = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_r5_c4_'));
  try {
    const r2 = tuneProjectFromPath(path.join(REPO_ROOT, 'examples/case2_ddr3_tbranch_termination'), {
      outDir: out2,
      overwrite: true,
      verifyNative: false,
      reportHtml: true
    });
    const h2 = fs.readFileSync(r2.reportHtmlPath, 'utf8');
    assert.ok(h2.includes('data-subplot="overshoot"'), 'Case 2 trend chart must render separate overshoot subplot');
    assert.ok(h2.includes('data-subplot="score"'), 'Case 2 trend chart must render separate score subplot');
    assert.ok(h2.includes('role="radiogroup"'), 'Termination sweep must provide keyboard-accessible candidate picker');
    assert.ok(h2.includes('改线及端接联合优化'), 'Case 2 must explicitly disclose baseline vs joint optimization conditions');
    assert.ok(h2.includes('pcb-zoom-br'), 'Zoom buttons must move to bottom-right away from top-left net pills');
    assert.equal(h2.includes('pcb-zoom-tl'), false, 'Old top-left overlapping zoom buttons must be removed');
    assert.ok(h2.includes('grid-template-columns: repeat(5'), 'Standalone mobile topbar must use 2-row layout exposing all 5 nav links');

    const r4 = tuneProjectFromPath(path.join(REPO_ROOT, 'examples/case4_adversarial_split_congested'), {
      outDir: out4,
      overwrite: true,
      verifyNative: false,
      reportHtml: true
    });
    const h4 = fs.readFileSync(r4.reportHtmlPath, 'utf8');
    assert.ok(h4.includes('locate-blocked-btn'), 'Case 4 must render direct blocked-net locate buttons');
    assert.ok(h4.includes('定位受阻网络'), 'Case 4 must expose primary 定位受阻网络 action');
    assert.ok(h4.includes('超出限值'), 'Case 4 must elevate whole-group excess as primary conclusion');
  } finally {
    fs.rmSync(out2, { recursive: true, force: true });
    fs.rmSync(out4, { recursive: true, force: true });
  }
});

test('Final Audit P0-1: All 15 Verification Fault Probes + Unknown-ID & Cross-Batch Guards on buildLiveStatusPayload', () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_p01_probes_'));
  try {
    const batchTs = '2026-12-29T02:45:00.000Z';
    const specs = [
      {
        caseId: CANONICAL_BENCHMARK_CASES[0],
        projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[0]].projectName,
        profile: 'DDR3L-1600',
        timingAfter: 'PASS',
        byteLaneCount: 2,
        byteLanePs: 0,
        addrCmdPs: 0,
        tBranchPs: 0,
        splitNets: 0,
        errorCount: 0,
        pourCount: 2
      },
      {
        caseId: CANONICAL_BENCHMARK_CASES[1],
        projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[1]].projectName,
        profile: 'DDR3L-1600',
        timingAfter: 'PASS',
        byteLaneCount: 0,
        byteLanePs: 0,
        addrCmdPs: 2.56,
        tBranchPs: 0,
        splitNets: 0,
        errorCount: 0,
        pourCount: 2
      },
      {
        caseId: CANONICAL_BENCHMARK_CASES[2],
        projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[2]].projectName,
        profile: 'LPDDR4-3200',
        timingAfter: 'PASS',
        byteLaneCount: 1,
        byteLanePs: 0,
        addrCmdPs: 0,
        tBranchPs: 0,
        splitNets: 0,
        errorCount: 0,
        pourCount: 2
      },
      {
        caseId: CANONICAL_BENCHMARK_CASES[3],
        projectName: CANONICAL_BENCHMARK_META[CANONICAL_BENCHMARK_CASES[3]].projectName,
        profile: 'DDR4-2400',
        timingAfter: 'FAIL',
        byteLaneCount: 1,
        byteLanePs: 15.72,
        addrCmdPs: 0,
        tBranchPs: 0,
        splitNets: 5,
        errorCount: 6,
        pourCount: 3
      }
    ];

    const baseRows = specs.map((s) => {
      const caseDir = path.join(workDir, `${s.caseId}_tuned`);
      fs.mkdirSync(caseDir, { recursive: true });
      const htmlPath = path.join(caseDir, 'ddr-tunepro-report.html');
      const jsonPath = path.join(caseDir, 'ddr-tunepro-report.json');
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

    const evalProbe = (name, mutator) => {
      const rows = mutator(structuredClone(baseRows));
      const p = path.join(workDir, `probe-${name}.json`);
      fs.writeFileSync(p, JSON.stringify(rows, null, 2), 'utf8');
      return buildLiveStatusPayload({ summaryPath: p, outputRoot: workDir });
    };

    // 1. control
    const pCtrl = evalProbe('control', (x) => x);
    assert.equal(pCtrl.suiteIntegrity.ok, true);
    assert.equal(pCtrl.formatSummary.state, 'PASSED');
    assert.equal(pCtrl.formatSummary.label, '4 / 4 通过');
    assert.equal(pCtrl.nativeSummary.state, 'PASSED');
    assert.equal(pCtrl.nativeSummary.label, '4/4 DRC 通过');
    assert.equal(pCtrl.case3FlightSkewPs, 49.26);
    assert.equal(pCtrl.byCase[CANONICAL_BENCHMARK_CASES[3]].timing.state, 'FAIL');
    assert.equal(pCtrl.byCase[CANONICAL_BENCHMARK_CASES[3]].timing.actualPs, 15.72);

    // 2. no-counts -> INCOMPLETE (warn), NEVER 4/4 PASSED or 0 错误
    const pNoCnt = evalProbe('no-counts', (x) => {
      x[0].headlessVerify = { status: 'PASS', ok: true };
      x[0].formatCheck = { ok: true };
      return x;
    });
    assert.equal(pNoCnt.formatSummary.state, 'INCOMPLETE');
    assert.equal(pNoCnt.formatSummary.tone, 'warn');
    assert.ok(pNoCnt.formatSummary.label.includes('记录不完整'));
    assert.equal(pNoCnt.nativeSummary.state, 'INCOMPLETE');
    assert.equal(pNoCnt.nativeSummary.tone, 'warn');
    assert.ok(pNoCnt.nativeSummary.label.includes('记录不完整'));
    assert.equal(pNoCnt.byCase[CANONICAL_BENCHMARK_CASES[0]].format.state, 'INCOMPLETE');
    assert.equal(pNoCnt.byCase[CANONICAL_BENCHMARK_CASES[0]].native.state, 'INCOMPLETE');

    // 3. bad-drc-and-pour -> FAILED (red), explicitly names 铺铜 0/2
    const pBadPour = evalProbe('bad-drc-and-pour', (x) => {
      Object.assign(x[0].headlessVerify, { drcState: 'failed', rebuiltPouredCount: 0 });
      return x;
    });
    assert.equal(pBadPour.nativeSummary.state, 'FAILED');
    assert.equal(pBadPour.nativeSummary.tone, 'err');
    assert.ok(pBadPour.nativeSummary.label.includes('铺铜 0/2'));
    assert.equal(pBadPour.byCase[CANONICAL_BENCHMARK_CASES[0]].native.state, 'FAILED');
    assert.equal(pBadPour.byCase[CANONICAL_BENCHMARK_CASES[0]].native.tone, 'err');
    assert.ok(pBadPour.byCase[CANONICAL_BENCHMARK_CASES[0]].native.label.includes('铺铜 0/2'));

    // 4. false-timing-pass -> Case 4 summary PASS vs detail FAIL (15.72 ps > 12 ps, +3.72 ps)
    const pFalseTiming = evalProbe('false-timing-pass', (x) => {
      x[3].verdicts.timingAfter = 'PASS';
      return x;
    });
    const c4Timing = pFalseTiming.byCase[CANONICAL_BENCHMARK_CASES[3]].timing;
    assert.equal(c4Timing.state, 'FAIL');
    assert.equal(c4Timing.tone, 'err');
    assert.equal(c4Timing.label, '摘要与明细冲突');
    assert.equal(c4Timing.contradictory, true);
    assert.ok(c4Timing.reason.includes('15.72'));
    assert.ok(c4Timing.reason.includes('12'));
    assert.ok(c4Timing.reason.includes('3.72'));

    // 5. missing-case4 -> denominator preserved as 3/4, PARTIAL, crisp KPI main/sub split
    const pMissing = evalProbe('missing-case4', (x) => x.slice(0, 3));
    assert.equal(pMissing.totalBenchmarks, 3);
    assert.equal(pMissing.formatSummary.total, 4);
    assert.equal(pMissing.formatSummary.passed, 3);
    assert.equal(pMissing.formatSummary.state, 'PARTIAL');
    assert.equal(pMissing.formatSummary.kpiLabel, '3/4 通过');
    assert.equal(pMissing.formatSummary.kpiSub, '1 例未检查');
    assert.equal(pMissing.nativeSummary.total, 4);
    assert.equal(pMissing.nativeSummary.passed, 3);
    assert.equal(pMissing.nativeSummary.state, 'PARTIAL');
    assert.equal(pMissing.nativeSummary.kpiLabel, '3/4 通过');
    assert.equal(pMissing.nativeSummary.kpiSub, '1 例待执行');

    // 6. duplicate-case1 -> INVALID (red) on BOTH formatSummary & nativeSummary
    const pDup = evalProbe('duplicate-case1', (x) => [x[0], x[1], x[2], x[0]]);
    assert.equal(pDup.suiteIntegrity.ok, false);
    assert.deepEqual(pDup.suiteIntegrity.duplicateCaseIds, [CANONICAL_BENCHMARK_CASES[0]]);
    assert.equal(pDup.formatSummary.state, 'INVALID');
    assert.equal(pDup.formatSummary.tone, 'err');
    assert.equal(pDup.nativeSummary.state, 'INVALID');
    assert.equal(pDup.nativeSummary.tone, 'err');
    assert.equal(pDup.byCase[CANONICAL_BENCHMARK_CASES[0]].duplicate, true);

    // 7. positive-drc -> FAILED (red), 2 DRC violations
    const pPosDrc = evalProbe('positive-drc', (x) => {
      x[0].headlessVerify.drcCount = 2;
      return x;
    });
    assert.equal(pPosDrc.nativeSummary.state, 'FAILED');
    assert.equal(pPosDrc.nativeSummary.tone, 'err');
    assert.equal(pPosDrc.nativeSummary.label, '检出 2 项 DRC 违规');
    assert.equal(pPosDrc.nativeSummary.totalDrcViolations, 2);

    // 8. empty-timing -> Case 3 bare PASS without profile/metrics/detail MUST return INCOMPLETE (证据不足, warn)
    const pEmptyTiming = evalProbe('empty-timing', (x) => {
      x[2] = { case: CANONICAL_BENCHMARK_CASES[2], verdicts: { timingAfter: 'PASS' } };
      return x;
    });
    const c3Empty = pEmptyTiming.byCase[CANONICAL_BENCHMARK_CASES[2]].timing;
    assert.equal(c3Empty.state, 'INCOMPLETE');
    assert.equal(c3Empty.tone, 'warn');
    assert.equal(c3Empty.label, '证据不足');

    // 9. after-fail -> same detail file has verdicts.timingAfter=PASS vs after.status=FAIL -> red FAIL (明细内部冲突)
    const editedDir = path.join(workDir, 'edited-detail');
    fs.mkdirSync(editedDir, { recursive: true });
    const c3OrigJson = JSON.parse(fs.readFileSync(baseRows[2].reportHtml.replace(/html$/, 'json'), 'utf8'));
    c3OrigJson.after.status = 'FAIL';
    fs.writeFileSync(path.join(editedDir, 'ddr-tunepro-report.json'), JSON.stringify(c3OrigJson, null, 2), 'utf8');
    fs.writeFileSync(path.join(editedDir, 'ddr-tunepro-report.html'), '<!doctype html>', 'utf8');
    const pAfterFail = evalProbe('after-fail', (x) => {
      x[2].reportHtml = 'edited-detail/ddr-tunepro-report.html';
      return x;
    });
    const c3AfterFail = pAfterFail.byCase[CANONICAL_BENCHMARK_CASES[2]].timing;
    assert.equal(c3AfterFail.state, 'FAIL');
    assert.equal(c3AfterFail.tone, 'err');
    assert.equal(c3AfterFail.label, '明细内部冲突');
    assert.equal(c3AfterFail.contradictory, true);

    // 10. byte-conflict -> summary says 49.26 ps while detail says 0 ps -> red FAIL showing BOTH values
    const pByteConflict = evalProbe('byte-conflict', (x) => {
      x[2].byteLanePs = '49.26 -> 49.26';
      return x;
    });
    const c3Byte = pByteConflict.byCase[CANONICAL_BENCHMARK_CASES[2]].timing;
    assert.equal(c3Byte.state, 'FAIL');
    assert.equal(c3Byte.tone, 'err');
    assert.equal(c3Byte.label, '摘要与明细数值冲突');
    assert.ok(c3Byte.reason.includes('49.26'));
    assert.ok(c3Byte.reason.includes('0.00'));

    // 11. unknown-native -> status='UNKNOWN' with ok=true MUST NOT promote to PASS -> INVALID (red)
    const pUnkNative = evalProbe('unknown-native', (x) => {
      x[0].headlessVerify.status = 'UNKNOWN';
      return x;
    });
    assert.equal(pUnkNative.byCase[CANONICAL_BENCHMARK_CASES[0]].native.state, 'INVALID');
    assert.equal(pUnkNative.byCase[CANONICAL_BENCHMARK_CASES[0]].native.tone, 'err');
    assert.equal(pUnkNative.nativeSummary.state, 'INVALID');
    assert.equal(pUnkNative.nativeSummary.tone, 'err');

    // 12. wrong-detail -> Case 3 points to Case 1 detail & lacks generatedAt -> INVALID (red)
    const pWrongDetail = evalProbe('wrong-detail', (x) => {
      x[2].reportHtml = x[0].reportHtml;
      delete x[2].generatedAt;
      return x;
    });
    assert.equal(pWrongDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].timing.state, 'INVALID');
    assert.equal(pWrongDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].format.state, 'INVALID');
    assert.equal(pWrongDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].native.state, 'INVALID');
    assert.equal(pWrongDetail.nativeSummary.state, 'INVALID');

    // 13. stale-detail -> Case 3 generatedAt=2000-01-01 mismatches detail -> INVALID (red)
    const pStaleDetail = evalProbe('stale-detail', (x) => {
      x[2].generatedAt = '2000-01-01T00:00:00.000Z';
      return x;
    });
    assert.equal(pStaleDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].timing.state, 'INVALID');
    assert.equal(pStaleDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].format.state, 'INVALID');
    assert.equal(pStaleDetail.byCase[CANONICAL_BENCHMARK_CASES[2]].native.state, 'INVALID');
    assert.equal(pStaleDetail.nativeSummary.state, 'INVALID');

    // 14. stale-row -> Case 3 headlessVerify.verifiedAt=2000-01-01 disagrees with batch/detail -> INVALID (red)
    const pStaleRow = evalProbe('stale-row', (x) => {
      x[2].headlessVerify.verifiedAt = '2000-01-01T00:00:00.000Z';
      return x;
    });
    assert.equal(pStaleRow.byCase[CANONICAL_BENCHMARK_CASES[2]].native.state, 'INVALID');
    assert.equal(pStaleRow.byCase[CANONICAL_BENCHMARK_CASES[2]].native.tone, 'err');
    assert.equal(pStaleRow.nativeSummary.state, 'INVALID');
    assert.equal(pStaleRow.nativeSummary.tone, 'err');

    // 15. lost-case3 -> Case 3 absent -> case3FlightSkewPs is null (never hardcoded 49.26), 3/4 PARTIAL
    const pLostC3 = evalProbe('lost-case3', (x) => x.filter((_, i) => i !== 2));
    assert.equal(pLostC3.case3FlightSkewPs, null);
    assert.equal(pLostC3.formatSummary.state, 'PARTIAL');
    assert.equal(pLostC3.nativeSummary.state, 'PARTIAL');

    // 16. unknown case ID -> INVALID (red)
    const pUnknown = evalProbe('unknown-id', (x) => [...x.slice(0, 3), { ...x[3], case: 'case99_unknown' }]);
    assert.equal(pUnknown.suiteIntegrity.ok, false);
    assert.deepEqual(pUnknown.suiteIntegrity.unknownCaseIds, ['case99_unknown']);
    assert.equal(pUnknown.formatSummary.state, 'INVALID');
    assert.equal(pUnknown.nativeSummary.state, 'INVALID');
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Final Audit P0-1/P0-2: Browser Verify & Demo Recorder Pre-Flight Guards + Non-Zero Failure Self-Test', () => {
  const emptyOut = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_empty_out_'));
  const hasGlobalWs = typeof WebSocket === 'function';
  try {
    // Running browser-e2e-verify before generating reports must exit non-zero cleanly with Chinese guide (no TypeError crash)
    const rBrowser = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/browser-e2e-verify.mjs'), '--output-root', emptyOut],
      { encoding: 'utf8' }
    );
    assert.notEqual(rBrowser.status, 0, 'browser-e2e-verify must exit non-zero when prerequisites are unmet');
    const browserOut = `${rBrowser.stdout}\n${rBrowser.stderr}`;
    assert.equal(browserOut.includes('getBoundingClientRect'), false, 'Must not crash with null DOM TypeError');
    if (hasGlobalWs) {
      assert.ok(browserOut.includes('npm run benchmarks:run'), 'Must instruct user to run benchmarks:run');
      assert.ok(browserOut.includes('npm run external:reports'), 'Must instruct user to run external:reports');
    } else {
      assert.ok(browserOut.includes('Node.js >= 22'), 'On Node < 22 must emit clear Chinese Node >= 22 pre-flight error');
    }

    // Intentional broken-expectation negative self-test must exit non-zero (requires Node >= 22 global WebSocket)
    if (hasGlobalWs) {
      const rSelfFail = spawnSync(
        process.execPath,
        [path.join(REPO_ROOT, 'scripts/browser-e2e-verify.mjs'), '--self-test-fail'],
        { encoding: 'utf8' }
      );
      assert.notEqual(rSelfFail.status, 0, '--self-test-fail must exit non-zero to prove assertion enforcement');
      const selfOut = `${rSelfFail.stdout}\n${rSelfFail.stderr}`;
      assert.ok(
        selfOut.includes('SELF_TEST_INTENTIONAL_FAILURE') || selfOut.includes('前置检查失败'),
        'Self-test output must clearly report triggered failure or missing prerequisite'
      );
    }

    // Running record-demo-video before generating reports must also fail cleanly with Chinese instructions
    const rRec = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/record-demo-video.mjs'), '--output-root', emptyOut],
      { encoding: 'utf8' }
    );
    assert.notEqual(rRec.status, 0, 'record-demo-video must exit non-zero when prerequisites are unmet');
    const recOut = `${rRec.stdout}\n${rRec.stderr}`;
    if (hasGlobalWs) {
      assert.ok(recOut.includes('npm run benchmarks:run'), 'Recorder pre-flight must list benchmarks:run');
      assert.ok(recOut.includes('npm run external:reports'), 'Recorder pre-flight must list external:reports');
    } else {
      assert.ok(recOut.includes('Node.js >= 22'), 'On Node < 22 recorder must emit clear Chinese Node >= 22 pre-flight error');
    }

    // Single-project tune CLI command creates standalone output directory + report without modifying source
    const tuneOut = path.join(emptyOut, 'case3-review');
    const rTune = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin/ddr-tunepro.mjs'), 'tune', path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap'), '--out', tuneOut],
      { encoding: 'utf8' }
    );
    assert.equal(rTune.status, 0, `Single-project tune CLI failed: ${rTune.stderr}`);
    assert.ok(fs.existsSync(path.join(tuneOut, 'lpddr4-crosslayer-trap.eprj3')), 'Tune CLI must emit new .eprj3 manifest');
    assert.ok(fs.existsSync(path.join(tuneOut, 'ddr-tunepro-report.html')), 'Tune CLI must emit HTML report');
    const tuneJson = JSON.parse(rTune.stdout.slice(rTune.stdout.indexOf('{')));
    assert.equal(tuneJson.verdicts.timingAfter, 'PASS');
    assert.equal(tuneJson.after.byteLaneWorstSkewPs, 0);
    assert.equal(rTune.stdout.includes('undefined/undefined'), false);
  } finally {
    fs.rmSync(emptyOut, { recursive: true, force: true });
  }
});

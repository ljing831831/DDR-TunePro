import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuneProjectFromPath, detectLcedaCli } from '../src/index.mjs';
import { validateFormatFile } from '../src/eda/lceda-cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const HAS_CLI = Boolean(detectLcedaCli());

function makeTempOut(name) {
  return path.join(os.tmpdir(), `ddrtune_e2e_${name}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`);
}

test('Case 1 (6-Layer DDR3L Fly-by): converges all timing budgets, paired same-net eye, ID-level SHA-256 locked guard', () => {
  const outDir = makeTempOut('case1');
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case1_ddr3l_flyby_6layer'), {
      outDir,
      verifyNative: false,
      reportHtml: true
    });
    assert.ok(res.beforeAnalysis.summary.intraPairWorstSkewPs > 10);
    assert.ok(res.beforeAnalysis.summary.byteLaneWorstSkewPs > 30);
    assert.ok(res.afterAnalysis.summary.intraPairWorstSkewPs < 3.0);
    assert.ok(res.afterAnalysis.summary.byteLaneWorstSkewPs < 6.0);
    assert.ok(res.afterAnalysis.summary.addrCmdWorstSkewPs < 8.0);
    assert.equal(res.afterAnalysis.summary.status, 'PASS');
    assert.equal(res.verdicts.timingAfter, 'PASS');
    assert.equal(res.writeResult.integrityGuard.scope, 'PRIMITIVE_ID_AND_LOCKED_EXACT');
    assert.equal(res.writeResult.integrityGuard.verified, true);
    assert.ok(res.pairedEyeComparisons.length > 0);
    for (const pair of res.pairedEyeComparisons) {
      assert.equal(pair.sameNet, true);
      assert.equal(pair.before.net, pair.after.net);
      assert.equal(pair.before.targetDesignator, pair.after.targetDesignator);
    }
    assert.ok(fs.existsSync(res.reportHtmlPath));
    if (HAS_CLI) {
      const fmt = validateFormatFile(res.writeResult.outPcbPath);
      assert.equal(fmt.ok, true);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('Case 2 (DDR3 T-Branch + 0R Termination): balances asymmetric T-branches, independent per-net termination patches, same-net eye improvement', () => {
  const outDir = makeTempOut('case2');
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case2_ddr3_tbranch_termination'), {
      outDir,
      verifyNative: false,
      reportHtml: true
    });
    assert.ok(res.beforeAnalysis.summary.tBranchWorstAsymPs > 40);
    assert.ok(res.afterAnalysis.summary.tBranchWorstAsymPs < 6.0);
    assert.equal(res.afterAnalysis.summary.status, 'PASS');
    assert.ok(res.writeResult.appliedSchPatches.length > 0, 'Should patch mismatched 0R series resistors via per-net ABCD sweep');
    assert.equal(res.writeResult.integrityGuard.verified, true);
    const pair = res.pairedEyeComparisons[0];
    assert.equal(pair.before.net, pair.after.net);
    assert.ok(pair.after.overshootPct < pair.before.overshootPct, `Overshoot should decrease: ${pair.before.overshootPct}% -> ${pair.after.overshootPct}%`);
    if (HAS_CLI) {
      const fmt = validateFormatFile(res.writeResult.outPcbPath);
      assert.equal(fmt.ok, true);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('Case 3 (LPDDR4-3200 Cross-Layer Trap): catches 0.00mm geometric / >45ps physical skew trap and equalizes flight time', () => {
  const outDir = makeTempOut('case3');
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), {
      outDir,
      verifyNative: false,
      reportHtml: true
    });
    const lane0Before = res.beforeAnalysis.byteLanes[0];
    assert.equal(lane0Before.crossLayerTrap, true);
    assert.ok(lane0Before.totalLenSpreadMm < 0.1, `Expected 0.00 mm planar spread, got ${lane0Before.totalLenSpreadMm}`);
    assert.ok(lane0Before.worstDqToDqsSkewPs > 45);
    const dm0Before = res.beforeAnalysis.nets.find((n) => n.netName === 'DM0');
    const dq0Before = res.beforeAnalysis.nets.find((n) => n.netName === 'DQ0');
    assert.equal(dm0Before.planarLengthMm, dq0Before.planarLengthMm, 'DM0 and DQ0 2D planar length must match exactly (0.00 mm spread)');
    assert.ok(dm0Before.routedLengthMm > dm0Before.planarLengthMm, 'DM0 routed length includes vertical via barrel height');
    const reportHtml = fs.readFileSync(res.reportHtmlPath, 'utf8');
    const m = reportHtml.match(/<script id="ddr-data" type="application\/json">([\s\S]*?)<\/script>/);
    assert.ok(m, 'HTML report must embed structured ddr-data JSON');
    const embedded = JSON.parse(m[1]);
    const embDm0 = embedded.nets.find((n) => n.netName === 'DM0');
    const embDq0 = embedded.nets.find((n) => n.netName === 'DQ0');
    assert.equal(embDm0.beforePlanarMm, embDq0.beforePlanarMm, 'HTML 2D planar view must display identical planar length for DM0 and DQ0');
    assert.ok(res.afterAnalysis.summary.byteLaneWorstSkewPs < 5.0);
    assert.equal(res.afterAnalysis.summary.status, 'PASS');
    assert.equal(res.pairedEyeComparisons[0].before.net, res.pairedEyeComparisons[0].after.net);
    assert.equal(res.writeResult.integrityGuard.verified, true);
    if (HAS_CLI) {
      const fmt = validateFormatFile(res.writeResult.outPcbPath);
      assert.equal(fmt.ok, true);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test('Case 4 (Adversarial Split + Congested Corridor): detects splits, blocks illegal meanders, avoids skew degradation via minimax DQS, and keeps timing FAIL honest', () => {
  const outDir = makeTempOut('case4');
  try {
    const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case4_adversarial_split_congested'), {
      outDir,
      verifyNative: false,
      reportHtml: true
    });
    assert.ok(res.beforeAnalysis.summary.splitCrossingNetCount >= 4);
    assert.ok(res.tunePlan.blockedReports.length >= 2);
    // Minimax DQS centering guarantees skew does NOT degrade (must strictly improve or stay <= before!)
    assert.ok(
      res.afterAnalysis.summary.byteLaneWorstSkewPs <= res.beforeAnalysis.summary.byteLaneWorstSkewPs,
      `Byte-lane skew must not degrade: ${res.beforeAnalysis.summary.byteLaneWorstSkewPs} -> ${res.afterAnalysis.summary.byteLaneWorstSkewPs}`
    );
    // Timing status must honestly remain FAIL (because 5 nets still cross reference split & 2 nets are corridor-blocked)
    assert.equal(res.afterAnalysis.summary.status, 'FAIL');
    assert.equal(res.verdicts.tuningOutcome, 'PARTIAL_BLOCKED_REQUIRES_MANUAL_FIX');
    assert.equal(res.pairedEyeComparisons[0].before.net, res.pairedEyeComparisons[0].after.net);
    assert.equal(res.writeResult.integrityGuard.verified, true);
    if (HAS_CLI) {
      const fmt = validateFormatFile(res.writeResult.outPcbPath);
      assert.equal(fmt.ok, true);
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

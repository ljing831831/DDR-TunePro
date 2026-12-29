import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { analyzeProjectFromPath, tuneProjectFromPath } from '../src/index.mjs';
import { detectLcedaCli, validateFormatFile } from '../src/eda/lceda-cli.mjs';

const ORANGECRAB_RAW_DIR = path.resolve('examples/external_orangecrab_r021_ddr3l');
const ORANGECRAB_REPAIRED_DIR = path.resolve('examples/external_orangecrab_r021_ddr3l_repaired');

function listEdaFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(epcb2|esch2)$/i.test(ent.name)) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

test('External Real Board (OrangeCrab r0.2.1 CERN OHL 6-Layer DDR3L x16): extracts 50 DDR nets with zero false positives, catches real CK path & cross-layer ADDR skew, safely blocks congested BGA corridors, and preserves raw vs repaired format audit invariants', () => {
  assert.equal(fs.existsSync(path.join(ORANGECRAB_RAW_DIR, 'LICENCE-CERN-OHL')), true, 'CERN OHL v1.2 license must be preserved');
  assert.equal(fs.existsSync(path.join(ORANGECRAB_RAW_DIR, 'ATTRIBUTION.md')), true, 'Attribution & conversion audit must be present');

  const { analysis } = analyzeProjectFromPath(ORANGECRAB_RAW_DIR, { profile: 'DDR3L-1600' });

  // 1. Exact 50 DDR3L x16 nets (zero false positives on Feather analog IO_A0..A5 or FPGA_RESET)
  assert.equal(analysis.summary.ddrNetCount, 50);
  assert.equal(analysis.summary.byteLaneCount, 2);
  assert.equal(analysis.summary.missingReferenceCount, 0);
  assert.equal(analysis.summary.disconnectedNetCount, 0);
  assert.equal(analysis.nets.some((n) => /^IO_A\d+$/.test(n.netName)), false, 'Analog IO_A* must not be misclassified as DDR');
  assert.equal(analysis.nets.some((n) => n.netName === 'FPGA_RESET'), false, 'Non-DRAM FPGA_RESET must not be misclassified as DDR');

  // 2. Real component role recognition: U3 (Lattice ECP5 FPGA) -> U4 (Micron MT41K64M16TW DDR3L)
  const ckPlus = analysis.nets.find((n) => n.netName === 'RAM_CK+');
  assert.ok(ckPlus);
  assert.equal(ckPlus.sourceDesignator, 'U3');
  assert.equal(ckPlus.sinkPaths[0]?.designator, 'U4');
  assert.equal(ckPlus.viaCount, 2, '3-layer via must not be double-counted as 4 vias');
  assert.equal(ckPlus.terminationResistors[0]?.designator, 'R5');
  assert.equal(ckPlus.terminationResistors[0]?.ohms, 51, 'KiCad-converted 51R in comp.name must be parsed');
  assert.equal(ckPlus.terminationResistors[0]?.kind, 'PARALLEL_AC_SPLIT', 'R5->C27 AC split-termination must NOT be misclassified as a series damping resistor');

  // 3. Asynchronous RAM_RESET# must be classified as RESET_ASYNC (not CK-synchronous ADDR_CMD)
  const resetNet = analysis.nets.find((n) => n.netName === 'RAM_RESET#');
  assert.ok(resetNet);
  assert.equal(resetNet.role, 'RESET_ASYNC');
  assert.equal(resetNet.group, 'ASYNC_CTRL');

  // 4. Fine serpentine meanders (<2.5 mil KiCad chords) must NOT collapse: DQS0/DQS1 & LANE0/LANE1 match tightly
  const dqs0 = analysis.intraPairChecks.find((c) => c.pairName === 'DQS0');
  const dqs1 = analysis.intraPairChecks.find((c) => c.pairName === 'DQS1');
  assert.ok(dqs0 && dqs0.pass && dqs0.skewPs < 1.0, `DQS0 should pass tightly (got ${dqs0?.skewPs} ps)`);
  assert.ok(dqs1 && dqs1.pass && dqs1.skewPs < 1.0, `DQS1 should pass tightly (got ${dqs1?.skewPs} ps)`);
  assert.equal(analysis.byteLanes.every((l) => l.pass), true);
  assert.ok(analysis.summary.byteLaneWorstSkewPs < 3.0, `Real board byte lanes match within 3 ps (got ${analysis.summary.byteLaneWorstSkewPs} ps)`);

  // 5. Real-board path-model findings: CK0 ~5.33 ps & ADDR_CMD > 30 ps
  const ck0 = analysis.intraPairChecks.find((c) => c.pairName === 'CK0');
  assert.ok(ck0 && ck0.skewPs > 4.5 && ck0.skewPs < 6.5, `Expected ~5.33 ps CK0 path skew, got ${ck0?.skewPs} ps`);
  assert.ok(analysis.summary.addrCmdWorstSkewPs > 30 && analysis.summary.addrCmdWorstSkewPs < 45);
  assert.equal(analysis.summary.status, 'FAIL');
  assert.equal(analysis.summary.pass, false);

  // 6. Auto-tune on dense 0.8 mm BGA Feather board must safely block congested corridors & preserve AC split-term resistors
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'ddr-tunepro-orangecrab-'));
  try {
    const res = tuneProjectFromPath(ORANGECRAB_REPAIRED_DIR, {
      profile: 'DDR3L-1600',
      outDir: tmpOut,
      overwrite: true,
      verifyNative: false
    });
    assert.ok(res.tunePlan.summary.netsBlocked > 0, 'Dense 0.8 mm BGA board must report corridor-blocked nets honestly');
    assert.equal(res.tunePlan.summary.schematicPatches, 0, 'AC split-termination resistors R5/R13 must NEVER be overwritten as series resistors');
    assert.equal(res.afterAnalysis.summary.disconnectedNetCount, 0, 'Tuned real board must preserve 100% connectivity');
    assert.equal(res.afterAnalysis.summary.status, 'FAIL', 'Unresolved congested worst-case net must remain honest FAIL');
    assert.deepEqual(
      res.beforeAnalysis.summary,
      analysis.summary,
      'Format-repaired OrangeCrab copy must have 100% identical DDR timing summary to untouched raw converted copy'
    );

    // 7. When lceda-pro CLI is available: verify raw copy has exact 995 documented errors while repaired & tuned repaired pass 8/8 with 0 errors!
    const cli = detectLcedaCli();
    if (cli) {
      const rawChecks = listEdaFiles(ORANGECRAB_RAW_DIR).map((f) => validateFormatFile(f, { cliPath: cli }));
      const rawErrTotal = rawChecks.reduce((s, c) => s + (c.errorCount || 0), 0);
      assert.equal(rawErrTotal, 995, `Untouched raw converted OrangeCrab must retain exact 995 documented format errors (got ${rawErrTotal})`);

      const repChecks = listEdaFiles(ORANGECRAB_REPAIRED_DIR).map((f) => validateFormatFile(f, { cliPath: cli }));
      assert.equal(repChecks.length, 8);
      assert.equal(repChecks.every((c) => c.ok && c.errorCount === 0), true, 'Repaired OrangeCrab copy must pass 8/8 strict format validate with 0 errors');

      const tunedRepChecks = listEdaFiles(tmpOut).map((f) => validateFormatFile(f, { cliPath: cli }));
      assert.equal(tunedRepChecks.length, 8);
      assert.equal(tunedRepChecks.every((c) => c.ok && c.errorCount === 0), true, 'Tuned repaired OrangeCrab copy must pass 8/8 strict format validate with 0 errors');
    }
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

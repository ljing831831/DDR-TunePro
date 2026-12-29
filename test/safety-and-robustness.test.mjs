import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeDdrProject,
  assertSafeOutputDirectory,
  loadEprj3Project,
  tuneProjectFromPath,
  writeTunedProject
} from '../src/index.mjs';
import { cloneProjectDirectory, OUTPUT_MARKER_FILE } from '../src/eda/eprj3-writer.mjs';
import { classifyComponentRole, classifyDdrNet } from '../src/ddr/topology.mjs';
import { evaluateHeadlessVerifyPayload } from '../src/eda/lceda-cli.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('Output Directory Safety Guard: rejects same/parent/child/unrelated/empty-JSON/forged-marker/wrong-source AND preserves user-added files on valid refresh', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_safety_v12_'));
  try {
    const srcCopy = path.join(sandbox, 'src_case3');
    const srcCase1 = path.join(sandbox, 'src_case1');
    fs.cpSync(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), srcCopy, { recursive: true });
    fs.cpSync(path.join(REPO_ROOT, 'examples', 'case1_ddr3l_flyby_6layer'), srcCase1, { recursive: true });
    const sentinelFile = path.join(srcCopy, 'SENTINEL_KEEP.txt');
    fs.writeFileSync(sentinelFile, 'DO_NOT_DELETE', 'utf8');

    // 1. Same directory, parent directory, nested child directory
    assert.throws(() => tuneProjectFromPath(srcCopy, { outDir: srcCopy, overwrite: true }), /UNSAFE_OUTPUT_DIR/);
    assert.throws(() => tuneProjectFromPath(srcCopy, { outDir: sandbox, overwrite: true }), /UNSAFE_OUTPUT_DIR/);
    assert.throws(() => tuneProjectFromPath(srcCopy, { outDir: path.join(srcCopy, 'out_inside'), overwrite: true }), /UNSAFE_OUTPUT_DIR/);
    assert.equal(fs.readFileSync(sentinelFile, 'utf8'), 'DO_NOT_DELETE');

    // 2. Unrelated dir with plain file + empty `{}` ddr-tunepro-report.json MUST BE REJECTED!
    const unrelated = path.join(sandbox, 'user_docs');
    fs.mkdirSync(unrelated, { recursive: true });
    const userDoc = path.join(unrelated, 'other.txt');
    fs.writeFileSync(userDoc, 'keep this file', 'utf8');
    assert.throws(() => assertSafeOutputDirectory(srcCopy, unrelated, { overwrite: true }), /UNSAFE_OUTPUT_DIR/);

    fs.writeFileSync(path.join(unrelated, 'ddr-tunepro-report.json'), '{}', 'utf8');
    assert.throws(() => assertSafeOutputDirectory(srcCopy, unrelated, { overwrite: true }), /UNSAFE_OUTPUT_DIR/);

    // 3. Forged `.ddr-tunepro-output` marker (empty JSON, missing version/managedFiles, malformed JSON) MUST BE REJECTED!
    fs.writeFileSync(path.join(unrelated, OUTPUT_MARKER_FILE), '{}', 'utf8');
    assert.throws(() => assertSafeOutputDirectory(srcCopy, unrelated, { overwrite: true }), /UNSAFE_OUTPUT_DIR/);

    fs.writeFileSync(path.join(unrelated, OUTPUT_MARKER_FILE), JSON.stringify({ tool: 'DDR-TunePro', sourceDir: srcCopy }), 'utf8');
    assert.throws(() => assertSafeOutputDirectory(srcCopy, unrelated, { overwrite: true }), /UNSAFE_OUTPUT_DIR/);

    fs.writeFileSync(path.join(unrelated, OUTPUT_MARKER_FILE), 'NOT_JSON', 'utf8');
    assert.throws(() => assertSafeOutputDirectory(srcCopy, unrelated, { overwrite: true }), /UNSAFE_OUTPUT_DIR/);
    assert.equal(fs.readFileSync(userDoc, 'utf8'), 'keep this file');

    // 4. Legitimate tune output -> reject different source with overwrite=true!
    const validOut = path.join(sandbox, 'valid_case3_out');
    tuneProjectFromPath(srcCopy, { outDir: validOut, overwrite: false, verifyNative: false });
    assert.throws(() => assertSafeOutputDirectory(srcCase1, validOut, { overwrite: true }), /source mismatch/i);

    // 5. User adds extra files & subfolder inside validOut -> refresh with overwrite=true MUST preserve them 100%!
    const extraFile = path.join(validOut, 'my_lab_notes.txt');
    const extraSubFile = path.join(validOut, 'measurements', 'scope_capture.csv');
    fs.writeFileSync(extraFile, 'USER_ADDED_NOTE_KEEP', 'utf8');
    fs.mkdirSync(path.dirname(extraSubFile), { recursive: true });
    fs.writeFileSync(extraSubFile, 't_ps,v_mv\n0,0\n', 'utf8');

    const refreshed = tuneProjectFromPath(srcCopy, { outDir: validOut, overwrite: true, verifyNative: false });
    assert.equal(refreshed.afterAnalysis.summary.status, 'PASS');
    assert.equal(fs.readFileSync(extraFile, 'utf8'), 'USER_ADDED_NOTE_KEEP');
    assert.equal(fs.readFileSync(extraSubFile, 'utf8'), 't_ps,v_mv\n0,0\n');

    // Helper: snapshot every file path + exact bytes inside a directory
    const snapshotDir = (root) => {
      const snap = {};
      const walk = (d) => {
        for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          const full = path.join(d, ent.name);
          const rel = path.relative(root, full).split(path.sep).join('/');
          if (ent.isDirectory()) walk(full);
          else if (ent.isFile()) snap[rel] = fs.readFileSync(full, 'utf8');
        }
      };
      walk(root);
      return snap;
    };

    // 6. Codex Round 3 P0-1 Counterexample: source later adds `clash.txt` colliding with user's unmanaged `clash.txt`
    //    Refresh MUST throw UNSAFE_OUTPUT_CONFLICT BEFORE deleting or writing a single byte!
    const clashSrc = path.join(sandbox, 'clash_src');
    const clashOut = path.join(sandbox, 'clash_out');
    fs.mkdirSync(clashSrc, { recursive: true });
    fs.writeFileSync(path.join(clashSrc, 'original.txt'), 'original-v1', 'utf8');
    cloneProjectDirectory(clashSrc, clashOut);
    fs.writeFileSync(path.join(clashOut, 'keep.txt'), 'reviewer-note', 'utf8');
    fs.writeFileSync(path.join(clashOut, 'clash.txt'), 'from-user', 'utf8');
    fs.writeFileSync(path.join(clashSrc, 'clash.txt'), 'from-source', 'utf8');
    fs.writeFileSync(path.join(clashSrc, 'original.txt'), 'original-v2', 'utf8');

    const snapBeforeClash = snapshotDir(clashOut);
    assert.throws(
      () => cloneProjectDirectory(clashSrc, clashOut, { overwrite: true }),
      /UNSAFE_OUTPUT_CONFLICT/
    );
    const snapAfterClash = snapshotDir(clashOut);
    assert.deepEqual(snapAfterClash, snapBeforeClash, 'Failed refresh must preserve EVERY file (user + prior output) byte-for-byte');
    assert.equal(fs.readFileSync(path.join(clashOut, 'clash.txt'), 'utf8'), 'from-user');
    assert.equal(fs.readFileSync(path.join(clashOut, 'keep.txt'), 'utf8'), 'reviewer-note');
    assert.equal(fs.readFileSync(path.join(clashOut, 'original.txt'), 'utf8'), 'original-v1');

    // 7. Path-prefix collision: user creates file `sub` while source later adds `sub/nested.txt`
    const prefixSrc = path.join(sandbox, 'prefix_src');
    const prefixOut = path.join(sandbox, 'prefix_out');
    fs.mkdirSync(prefixSrc, { recursive: true });
    fs.writeFileSync(path.join(prefixSrc, 'base.txt'), 'base-v1', 'utf8');
    cloneProjectDirectory(prefixSrc, prefixOut);
    fs.writeFileSync(path.join(prefixOut, 'sub'), 'user-file-named-sub', 'utf8');
    fs.mkdirSync(path.join(prefixSrc, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(prefixSrc, 'sub', 'nested.txt'), 'from-src', 'utf8');
    const snapBeforePrefix = snapshotDir(prefixOut);
    assert.throws(
      () => cloneProjectDirectory(prefixSrc, prefixOut, { overwrite: true }),
      /UNSAFE_OUTPUT_CONFLICT/
    );
    assert.deepEqual(snapshotDir(prefixOut), snapBeforePrefix);

    // 8. Planned report-file collision: first run with reportHtml=false, user adds unmanaged `ddr-tunepro-report.html`,
    //    then refresh with reportHtml=true MUST abort atomically without touching report or prior output!
    const repOut = path.join(sandbox, 'rep_clash_out');
    tuneProjectFromPath(srcCopy, { outDir: repOut, overwrite: false, verifyNative: false, reportHtml: false });
    fs.writeFileSync(path.join(repOut, 'ddr-tunepro-report.html'), '<html>user-custom-html</html>', 'utf8');
    const snapBeforeRep = snapshotDir(repOut);
    assert.throws(
      () => tuneProjectFromPath(srcCopy, { outDir: repOut, overwrite: true, verifyNative: false, reportHtml: true }),
      /UNSAFE_OUTPUT_CONFLICT/
    );
    assert.deepEqual(snapshotDir(repOut), snapBeforeRep);

    // 9. Single-file `.epcb2` writeback collision: unmanaged planned report collides -> abort atomically!
    const singlePcb = path.join(srcCopy, 'pcb', 'PCB1.epcb2');
    const singleOut = path.join(sandbox, 'single_out');
    tuneProjectFromPath(singlePcb, { outDir: singleOut, overwrite: false, verifyNative: false, reportHtml: false });
    fs.writeFileSync(path.join(singleOut, 'ddr-tunepro-report.html'), 'user-single-html', 'utf8');
    const snapBeforeSingle = snapshotDir(singleOut);
    assert.throws(
      () => tuneProjectFromPath(singlePcb, { outDir: singleOut, overwrite: true, verifyNative: false, reportHtml: true }),
      /UNSAFE_OUTPUT_CONFLICT/
    );
    assert.deepEqual(snapshotDir(singleOut), snapBeforeSingle);
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Locked Primitive Guard: refuses to delete any locked track primitive', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_lock_'));
  try {
    const proj = loadEprj3Project(path.join(REPO_ROOT, 'examples', 'case1_ddr3l_flyby_6layer'));
    const lockedTrack = proj.tracks.find((t) => t.locked);
    assert.ok(lockedTrack, 'Case 1 must contain at least one locked track');
    assert.throws(
      () => writeTunedProject(proj, { outDir: path.join(sandbox, 'out'), deleteLineIds: [lockedTrack.id] }),
      /LOCKED_PRIMITIVE_VIOLATION/
    );
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Component Role & Topology Correctness: controllers with DDR in name are CONTROLLER, P2P nets never misclassified as Fly-by or include U1 in sinks', () => {
  assert.equal(classifyComponentRole({ designator: 'U1', name: 'RK3528_LPDDR4_SOC', value: 'LPDDR4_SOC', mpn: 'RK3528' }), 'CONTROLLER');
  assert.equal(classifyComponentRole({ designator: 'U1', name: 'DDR4_HOST', value: 'DDR4_SOC', mpn: 'XC7Z020' }), 'CONTROLLER');
  assert.equal(classifyComponentRole({ designator: 'U2', name: 'MT53E512M32_LPDDR4', value: 'LPDDR4', mpn: 'MT53E512M32D1' }), 'DRAM');
  assert.equal(classifyComponentRole({ designator: 'U2', name: 'MT40A512M16_DDR4', value: 'DDR4', mpn: 'MT40A512M16LY' }), 'DRAM');

  const a3 = analyzeDdrProject(loadEprj3Project(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap')));
  assert.equal(a3.nets.length, 11);
  for (const n of a3.nets) {
    assert.equal(n.topologyType, 'POINT_TO_POINT');
    assert.equal(n.sourceDesignator, 'U1');
    assert.deepEqual(n.sinkPaths.map((s) => s.designator), ['U2']);
  }

  const a4 = analyzeDdrProject(loadEprj3Project(path.join(REPO_ROOT, 'examples', 'case4_adversarial_split_congested')));
  assert.equal(a4.nets.length, 6);
  for (const n of a4.nets) {
    assert.equal(n.topologyType, 'POINT_TO_POINT');
    assert.equal(n.sourceDesignator, 'U1');
    assert.deepEqual(n.sinkPaths.map((s) => s.designator), ['U2']);
  }
});

test('Reference Completeness & Multi-Channel Clock Isolation: missing DQS, single DQS leg, single ADDR without CK, and cross-channel CH0 CK / CH1 signals NEVER return PASS', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_refcheck_'));
  try {
    // Tune Case 3 and Case 1 into clean passing states first so any INCONCLUSIVE is purely from missing reference (not skew errors!)
    const tuned3 = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'), {
      outDir: path.join(sandbox, 'c3'),
      verifyNative: false,
      reportHtml: false
    });
    const tuned1 = tuneProjectFromPath(path.join(REPO_ROOT, 'examples', 'case1_ddr3l_flyby_6layer'), {
      outDir: path.join(sandbox, 'c1'),
      verifyNative: false,
      reportHtml: false
    });

    const cloneAndRename = (eprjPath, renameFn) => {
      const p = loadEprj3Project(eprjPath);
      for (const list of [p.tracks, p.arcs, p.pads, p.vias, p.pours]) {
        for (const item of list) item.netName = renameFn(item.netName);
      }
      p.nets = new Map([...p.nets].map(([k, v]) => [renameFn(k), v]));
      return p;
    };

    // 1. Control Case 3 -> PASS
    const aCtrl3 = analyzeDdrProject(loadEprj3Project(tuned3.writeResult.outEprj3Path));
    assert.equal(aCtrl3.summary.status, 'PASS');
    assert.equal(aCtrl3.summary.pass, true);

    // 2. One DQS leg unknown (10 nets) -> INCOMPLETE_DIFF_PAIR -> MUST BE INCONCLUSIVE, pass=false!
    const aOneLeg = analyzeDdrProject(
      cloneAndRename(tuned3.writeResult.outEprj3Path, (n) => (n === 'DQS0_N' ? 'FOO_DQS0_N' : n))
    );
    assert.equal(aOneLeg.summary.ddrNetCount, 10);
    assert.equal(aOneLeg.summary.status, 'INCONCLUSIVE');
    assert.equal(aOneLeg.summary.pass, false);
    assert.ok(aOneLeg.diagnostics.some((d) => d.category === 'INCOMPLETE_DIFF_PAIR'));

    // 3. Both DQS legs unknown (9 nets) -> MISSING_DQS_REFERENCE -> MUST BE INCONCLUSIVE, pass=false!
    const aNoDqs = analyzeDdrProject(
      cloneAndRename(tuned3.writeResult.outEprj3Path, (n) => (n.startsWith('DQS') ? `FOO_${n}` : n))
    );
    assert.equal(aNoDqs.summary.ddrNetCount, 9);
    assert.equal(aNoDqs.summary.status, 'INCONCLUSIVE');
    assert.equal(aNoDqs.summary.pass, false);
    assert.ok(aNoDqs.diagnostics.some((d) => d.category === 'MISSING_DQS_REFERENCE'));

    // 4. Single address net A0 with NO CK -> MISSING_CK_REFERENCE -> MUST BE INCONCLUSIVE, pass=false!
    const aSingleAddr = analyzeDdrProject(
      cloneAndRename(tuned3.writeResult.outEprj3Path, (n) => (n === 'DQ0' ? 'A0' : `FOO_${n}`))
    );
    assert.equal(aSingleAddr.summary.ddrNetCount, 1);
    assert.equal(aSingleAddr.summary.status, 'INCONCLUSIVE');
    assert.equal(aSingleAddr.summary.pass, false);
    assert.ok(aSingleAddr.diagnostics.some((d) => d.category === 'MISSING_CK_REFERENCE'));

    // 5. All unknown (0 nets) -> NO_DDR_NETS_DETECTED -> INCONCLUSIVE, pass=false
    const aAllUnknown = analyzeDdrProject(
      cloneAndRename(tuned3.writeResult.outEprj3Path, (n) => (n ? `FOO_${n}` : n))
    );
    assert.equal(aAllUnknown.summary.ddrNetCount, 0);
    assert.equal(aAllUnknown.summary.status, 'INCONCLUSIVE');
    assert.equal(aAllUnknown.summary.pass, false);

    // 6. CH0_ prefixed Case 3 -> all 11 nets recognized in CH0:LANE0 -> PASS
    const aCh0 = analyzeDdrProject(
      cloneAndRename(tuned3.writeResult.outEprj3Path, (n) => (/^(DQ|DM|DQS)/.test(n) ? `CH0_${n}` : n))
    );
    assert.equal(aCh0.summary.ddrNetCount, 11);
    assert.equal(aCh0.byteLanes[0].laneKey, 'CH0:LANE0');
    assert.equal(aCh0.summary.status, 'PASS');

    // 7. Cross-channel clock isolation: CH0_CK0_P/N vs CH1_DQ/DQS/A0..A3!
    // Without explicit sharedClockMap, CH1 MUST NOT borrow CH0's CK -> INCONCLUSIVE + CROSS_CHANNEL_CLOCK_ISOLATION!
    const pCross = cloneAndRename(tuned1.writeResult.outEprj3Path, (n) =>
      /^CK0_/.test(n) ? `CH0_${n}` : /^(DQ|DM|DQS|A[0-3]$)/.test(n) ? `CH1_${n}` : n
    );
    const aCross = analyzeDdrProject(pCross);
    assert.equal(aCross.summary.status, 'INCONCLUSIVE');
    assert.equal(aCross.summary.pass, false);
    assert.equal(aCross.writeLevelingChecks.length, 0, 'Must NOT compute cross-channel write-leveling without explicit sharedClockMap');
    assert.equal(aCross.addrCmdSummary.hasCkRef, false, 'CH1 ADDR_CMD must NOT borrow CH0 CK');
    assert.ok(aCross.diagnostics.some((d) => d.category === 'CROSS_CHANNEL_CLOCK_ISOLATION'));

    // 8. When user EXPLICITLY configures sharedClockMap: { CH1: 'CH0' }, it evaluates CH1 against CH0 transparently!
    const aCrossExplicit = analyzeDdrProject(pCross, { sharedClockMap: { CH1: 'CH0' } });
    assert.equal(aCrossExplicit.summary.status, 'PASS');
    assert.equal(aCrossExplicit.writeLevelingChecks.length, 1);
    assert.equal(aCrossExplicit.writeLevelingChecks[0].ckSourceChannel, 'CH0');
    assert.equal(aCrossExplicit.writeLevelingChecks[0].explicitSharedClock, true);
    assert.equal(aCrossExplicit.addrCmdSummary.ckSourceChannel, 'CH0');
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Flexible Net Naming & Disconnected Net Detection', () => {
  assert.equal(classifyDdrNet('CH0_DQ0')?.laneKey, 'CH0:LANE0');
  assert.equal(classifyDdrNet('CH1_DQS0_P')?.laneKey, 'CH1:LANE0');
  assert.equal(classifyDdrNet('BANK34_DDR3_A[12]')?.role, 'ADDR_CMD');
  assert.equal(classifyDdrNet('DDR0_CK0#')?.polarity, 'N');
  assert.equal(classifyDdrNet('SYS_SPI_CLK'), null);
  assert.equal(classifyDdrNet('SRC_A0'), null);

  const pDisc = loadEprj3Project(path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap'));
  pDisc.tracks = pDisc.tracks.filter((t) => t.netName !== 'DQ0');
  const aDisc = analyzeDdrProject(pDisc);
  assert.equal(aDisc.summary.disconnectedNetCount, 1);
  assert.ok(aDisc.violations.some((v) => v.category === 'DISCONNECTED_NET' && v.netName === 'DQ0'));
  assert.equal(aDisc.summary.status, 'FAIL');
  assert.equal(aDisc.summary.pass, false);
});

test('Strict Headless Native Payload Evaluator rejects empty, malformed, partial rebuild, missing copper telemetry, and DRC contradictions', () => {
  const validDrc = { state: 'passed', totalCount: 0, failedItems: 0, violations: [] };
  const base = {
    drc: validDrc,
    pourQueryValid: true,
    pourCount: 3,
    copperRebuilt: true,
    rebuiltPouredCount: 3,
    ratlineQueryValid: true,
    ratlineCount: 0
  };

  assert.equal(evaluateHeadlessVerifyPayload(base).ok, true);
  assert.equal(evaluateHeadlessVerifyPayload(base).copperRebuildState, 'REBUILT_COMPLETE');

  // Confirmed 0 pours is valid
  const noPours = evaluateHeadlessVerifyPayload({ ...base, pourCount: 0, rebuiltPouredCount: 0, copperRebuilt: true });
  assert.equal(noPours.ok, true);
  assert.equal(noPours.copperRebuildState, 'CONFIRMED_NO_POURS');

  // Empty / malformed
  assert.equal(evaluateHeadlessVerifyPayload(null).ok, false);
  assert.equal(evaluateHeadlessVerifyPayload({ drc: {} }).status, 'UNVERIFIED_INVALID_DRC_PAYLOAD');

  // Zero rebuild on 3 pours
  assert.equal(evaluateHeadlessVerifyPayload({ ...base, rebuiltPouredCount: 0 }).status, 'COPPER_REBUILD_FAILED');

  // Partial rebuild (1 of 3 pours) MUST FAIL!
  const partial = evaluateHeadlessVerifyPayload({ ...base, rebuiltPouredCount: 1 });
  assert.equal(partial.ok, false);
  assert.equal(partial.status, 'COPPER_REBUILD_INCOMPLETE');

  // Missing pourCount & copperRebuilt=false MUST FAIL!
  const missing = evaluateHeadlessVerifyPayload({ ...base, pourCount: undefined, rebuiltPouredCount: undefined, copperRebuilt: false });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 'UNVERIFIED_COPPER_STATUS');

  // DRC contradiction: totalCount=0 yet violations non-empty MUST FAIL!
  const contra = evaluateHeadlessVerifyPayload({ ...base, drc: { ...validDrc, violations: [{ id: 'test' }] } });
  assert.equal(contra.ok, false);
  assert.equal(contra.status, 'UNVERIFIED_DRC_CONTRADICTION');

  // DRC contradiction: group sum != totalCount MUST FAIL!
  const groupContra = evaluateHeadlessVerifyPayload({
    ...base,
    drc: { ...validDrc, groups: [{ name: 'Clearance Error', count: 2 }] }
  });
  assert.equal(groupContra.ok, false);
  assert.equal(groupContra.status, 'UNVERIFIED_DRC_CONTRADICTION');

  // DRC engine failed with 0 totalCount MUST FAIL!
  assert.equal(
    evaluateHeadlessVerifyPayload({ ...base, drc: { ...validDrc, state: 'failed' } }).status,
    'UNVERIFIED_DRC_ENGINE_FAILED'
  );
});

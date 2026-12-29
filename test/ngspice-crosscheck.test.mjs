import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProjectFromPath } from '../src/index.mjs';
import { buildChannelCfgForNet } from '../src/ddr/timing-analyzer.mjs';
import {
  assertChannelConfigConsistency,
  buildChannelConfigFromAnalysis,
  buildNgspiceNetlist,
  compareChannelWithNgspice,
  compareTerminationSweepWithNgspice,
  detectNgspiceBinary
} from '../src/validation/ngspice-crosscheck.mjs';

const ngspiceBin = detectNgspiceBinary();

test('Unified ngspice-47 config constructor matches production buildChannelCfgForNet across all 5 boards and emits valid SPICE3 netlists', () => {
  const cases = [
    ['examples/case1_ddr3l_flyby_6layer', 'DQ7', 'U2', 'DDR3L-1600', 34, 60, 1.8, 1600],
    ['examples/case2_ddr3_tbranch_termination', 'A0', 'U3', 'DDR3L-1600', 24, null, 1.8, 800],
    ['examples/case3_lpddr4_crosslayer_trap', 'DM0', 'U2', 'LPDDR4-3200', 40, 60, 1.8, 3200],
    ['examples/case4_adversarial_split_congested', 'DQ3', 'U2', 'DDR4-2400', 34, 48, 1.8, 2400],
    ['examples/external_orangecrab_r021_ddr3l', 'RAM_D10', 'U4', 'DDR3L-1600', 34, 60, 1.8, 1600]
  ];

  for (const [dir, netName, sink, expProfile, expDrv, expOdt, expCap, expRate] of cases) {
    const { analysis } = analyzeProjectFromPath(dir, { profile: 'auto' });
    assert.equal(analysis.profile.name, expProfile, `${dir} auto profile should be ${expProfile}`);
    const nr = analysis._internal.netReports.get(netName);
    const liveCfg = buildChannelCfgForNet(nr, 0, analysis.profile, sink);
    const simCfg = buildChannelConfigFromAnalysis(analysis, netName, { targetDesignator: sink });

    const audit = assertChannelConfigConsistency(liveCfg, simCfg);
    assert.equal(audit.verified, true);
    assert.equal(simCfg.driverZOhm, expDrv);
    assert.equal(Number.isFinite(simCfg.rxLoad.odtOhm) ? simCfg.rxLoad.odtOhm : null, expOdt);
    assert.equal(simCfg.rxLoad.capPf, expCap);
    assert.equal(simCfg.dataRateMtps, expRate);
  }

  // Verify SPICE3 netlist syntax for Case 2 with 24R driver + 22R series resistor
  const { analysis: a2 } = analyzeProjectFromPath('examples/case2_ddr3_tbranch_termination', { profile: 'auto' });
  const cfg2 = buildChannelConfigFromAnalysis(a2, 'A0', { targetDesignator: 'U3', seriesResistorOhm: 22 });
  const lossless = buildNgspiceNetlist(cfg2, { mode: 'lossless', outDataPath: 'wave.dat' });
  assert.match(lossless.netlist, /Rdrv n_src n_drv_mid 24/);
  assert.match(lossless.netlist, /Rser n_drv_mid n_drv 22/);
  assert.match(lossless.netlist, /Crx n_rx 0 1\.80000p/);
  assert.match(lossless.netlist, /Ttl_\d+/);
  assert.match(lossless.netlist, /Lvia_\d+/);

  const ltra = buildNgspiceNetlist(cfg2, { mode: 'ltra', outDataPath: 'wave.dat' });
  assert.match(ltra.netlist, /\.MODEL MLTRA_\d+ LTRA\(/);
  assert.match(ltra.netlist, /Otl_\d+/);
});

test(
  'Independent ngspice-47 live transient cross-validation (unified production params): matches t50, overshoot, waveform RMSE, cross-layer trap, and 6-point termination sweep across synthetic + real OrangeCrab boards',
  { skip: !ngspiceBin.available ? 'ngspice executable not available on this host' : false },
  () => {
    // 1. Case 1 DQ7 -> U2 (auto -> DDR3L-1600)
    const { analysis: a1 } = analyzeProjectFromPath('examples/case1_ddr3l_flyby_6layer', { profile: 'auto' });
    const c1 = buildChannelConfigFromAnalysis(a1, 'DQ7', { targetDesignator: 'U2' });
    const r1A = compareChannelWithNgspice(c1, { ngspicePath: ngspiceBin.path, mode: 'lossless', compareLosslessAbcd: true });
    assert.ok(r1A.error.absDeltaT50Ps <= 1.0, `Case 1 Tier A |dT50| expected <= 1 ps, got ${r1A.error.absDeltaT50Ps}`);
    assert.ok(r1A.error.absDeltaOvershootPp <= 0.5, `Case 1 Tier A |dOS| expected <= 0.5 pp, got ${r1A.error.absDeltaOvershootPp}`);
    assert.ok(r1A.error.waveformRmsePctSwing <= 0.5, `Case 1 Tier A RMSE expected <= 0.5%, got ${r1A.error.waveformRmsePctSwing}%`);

    // 2. Case 3 Cross-Layer Velocity Trap independent SPICE confirmation (auto -> LPDDR4-3200)
    const { analysis: a3 } = analyzeProjectFromPath('examples/case3_lpddr4_crosslayer_trap', { profile: 'auto' });
    const c3Dq0 = buildChannelConfigFromAnalysis(a3, 'DQ0', { targetDesignator: 'U2' });
    const c3Dm0 = buildChannelConfigFromAnalysis(a3, 'DM0', { targetDesignator: 'U2' });
    const r3Dq0 = compareChannelWithNgspice(c3Dq0, { ngspicePath: ngspiceBin.path, mode: 'lossless', compareLosslessAbcd: true });
    const r3Dm0 = compareChannelWithNgspice(c3Dm0, { ngspicePath: ngspiceBin.path, mode: 'lossless', compareLosslessAbcd: true });
    const abcdTrapPs = r3Dm0.ddrTunePro.t50DelayPs - r3Dq0.ddrTunePro.t50DelayPs;
    const spiceTrapPs = r3Dm0.ngspice.t50DelayPs - r3Dq0.ngspice.t50DelayPs;
    assert.ok(spiceTrapPs > 50, `ngspice-47 must independently confirm >50 ps cross-layer trap (got ${spiceTrapPs} ps)`);
    assert.ok(Math.abs(abcdTrapPs - spiceTrapPs) <= 1.5, `Cross-layer delta mismatch: ABCD=${abcdTrapPs} vs ngspice=${spiceTrapPs}`);

    // 3. Case 4 Split-Plane Series Inductance (auto -> DDR4-2400)
    const { analysis: a4 } = analyzeProjectFromPath('examples/case4_adversarial_split_congested', { profile: 'auto' });
    assert.equal(a4.profile.name, 'DDR4-2400');
    const c4 = buildChannelConfigFromAnalysis(a4, 'DQ3', { targetDesignator: 'U2' });
    const r4A = compareChannelWithNgspice(c4, { ngspicePath: ngspiceBin.path, mode: 'lossless', compareLosslessAbcd: true });
    assert.ok(r4A.error.absDeltaT50Ps <= 1.0);
    assert.ok(r4A.error.waveformRmsePctSwing <= 0.5);

    // 4. External Real CERN OHL Board (OrangeCrab r0.2.1 RAM_D10 -> U4)
    const { analysis: aExt } = analyzeProjectFromPath('examples/external_orangecrab_r021_ddr3l', { profile: 'auto' });
    const cExt = buildChannelConfigFromAnalysis(aExt, 'RAM_D10', { targetDesignator: 'U4' });
    const rExtA = compareChannelWithNgspice(cExt, { ngspicePath: ngspiceBin.path, mode: 'lossless', compareLosslessAbcd: true });
    assert.ok(rExtA.error.absDeltaT50Ps <= 1.0, `OrangeCrab RAM_D10 |dT50|=${rExtA.error.absDeltaT50Ps}`);
    assert.ok(rExtA.error.waveformRmsePctSwing <= 0.5, `OrangeCrab RAM_D10 RMSE=${rExtA.error.waveformRmsePctSwing}%`);

    // 5. Case 2 Asymmetric T-Branch 6-point Series Termination Sweep (production 24R driver, 1.8pF rxCap, 800 MT/s)
    const { analysis: a2 } = analyzeProjectFromPath('examples/case2_ddr3_tbranch_termination', { profile: 'auto' });
    const c2 = buildChannelConfigFromAnalysis(a2, 'A0', { targetDesignator: 'U3' });
    const sweepA = compareTerminationSweepWithNgspice(c2, {
      candidates: [0, 10, 15, 22, 33, 47],
      ngspicePath: ngspiceBin.path,
      mode: 'lossless',
      compareLosslessAbcd: true
    });
    assert.equal(sweepA.top1Agreement, true);
    assert.equal(sweepA.ddrTuneProRecommendedOhm, 33);
    assert.equal(sweepA.ngspiceRecommendedOhm, 33);
    assert.ok(sweepA.spearmanRankCorrelation >= 0.95);

    const sweepB = compareTerminationSweepWithNgspice(c2, {
      candidates: [0, 10, 15, 22, 33, 47],
      ngspicePath: ngspiceBin.path,
      mode: 'ltra',
      compareLosslessAbcd: false
    });
    assert.equal(sweepB.top1Agreement, true);
    assert.equal(sweepB.ddrTuneProRecommendedOhm, 22);
    assert.equal(sweepB.ngspiceRecommendedOhm, 22);
    assert.equal(
      sweepB.ddrTuneProRecommendedOhm,
      a2.perNetTerminationSweeps.A0.recommendedOhm,
      'Tier B sweep recommendation must exactly match official CLI recommendation (22 Ohm)'
    );
    assert.ok(sweepB.spearmanRankCorrelation >= 0.95);
  }
);

#!/usr/bin/env node
/**
 * Reproducible Independent ngspice-47 Cross-Validation Runner (v1.2.1 Unified Production Config).
 *
 * Uses the EXACT production `buildChannelCfgForNet` constructor and `profile: 'auto'` selection
 * (identical to `ddr-tunepro analyze / tune / benchmark`) with automatic consistency assertions
 * and full parameter recording in `docs/validation/ngspice-crosscheck.json`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { analyzeProjectFromPath } from '../src/index.mjs';
import { buildChannelCfgForNet } from '../src/ddr/timing-analyzer.mjs';
import {
  assertChannelConfigConsistency,
  buildChannelConfigFromAnalysis,
  compareChannelWithNgspice,
  compareTerminationSweepWithNgspice,
  detectNgspiceBinary
} from '../src/validation/ngspice-crosscheck.mjs';

const bin = detectNgspiceBinary();
if (!bin.available) {
  console.error('ERROR: ngspice binary not found. Set NGSPICE_PATH or extract to tools/ngspice/Spice64/bin/ngspice_con.exe');
  process.exit(1);
}

const scenarios = [
  {
    id: 'case1_dq7_u2',
    label: 'Case 1 (6-Layer DDR3L Fly-by) DQ7 -> U2 (microstrip + stripline + 2 vias + 60R ODT)',
    projectPath: 'examples/case1_ddr3l_flyby_6layer',
    profile: 'auto',
    netName: 'DQ7',
    targetDesignator: 'U2'
  },
  {
    id: 'case2_a0_u3_0r',
    label: 'Case 2 (DDR3 Asymmetric T-Branch) A0 -> U3 @ R_series = 0R (24R T-branch driver, open-ODT)',
    projectPath: 'examples/case2_ddr3_tbranch_termination',
    profile: 'auto',
    netName: 'A0',
    targetDesignator: 'U3'
  },
  {
    id: 'case3_dq0_l1_microstrip',
    label: 'Case 3 (LPDDR4-3200 Cross-Layer Trap) DQ0 -> U2 (L1 microstrip, 0 vias)',
    projectPath: 'examples/case3_lpddr4_crosslayer_trap',
    profile: 'auto',
    netName: 'DQ0',
    targetDesignator: 'U2'
  },
  {
    id: 'case3_dm0_l15_stripline',
    label: 'Case 3 (LPDDR4-3200 Cross-Layer Trap) DM0 -> U2 (L16 stripline + 2 vias)',
    projectPath: 'examples/case3_lpddr4_crosslayer_trap',
    profile: 'auto',
    netName: 'DM0',
    targetDesignator: 'U2'
  },
  {
    id: 'case4_dq3_split_inductance',
    label: 'Case 4 (DDR4-2400 Adversarial Split-Plane) DQ3 -> U2 (48R ODT + split-return inductance)',
    projectPath: 'examples/case4_adversarial_split_congested',
    profile: 'auto',
    netName: 'DQ3',
    targetDesignator: 'U2'
  },
  {
    id: 'external_orangecrab_ram_d10',
    label: 'External Real Board (OrangeCrab r0.2.1 CERN OHL) RAM_D10 -> U4 (L1+L16 + 2 vias + 60R ODT)',
    projectPath: 'examples/external_orangecrab_r021_ddr3l',
    profile: 'auto',
    netName: 'RAM_D10',
    targetDesignator: 'U4'
  },
  {
    id: 'external_orangecrab_ram_a4',
    label: 'External Real Board (OrangeCrab r0.2.1 CERN OHL) RAM_A4 -> U4 (L1 microstrip 0-via ADDR/CMD)',
    projectPath: 'examples/external_orangecrab_r021_ddr3l',
    profile: 'auto',
    netName: 'RAM_A4',
    targetDesignator: 'U4'
  }
];

const analysisCache = new Map();
function getAnalysis(projectPath, profile) {
  const key = `${projectPath}|${profile}`;
  if (!analysisCache.has(key)) {
    analysisCache.set(key, analyzeProjectFromPath(projectPath, { profile }).analysis);
  }
  return analysisCache.get(key);
}

const results = [];
for (const sc of scenarios) {
  const analysis = getAnalysis(sc.projectPath, sc.profile);
  const netRep = analysis._internal.netReports.get(sc.netName);
  const liveCfg = buildChannelCfgForNet(netRep, 0, analysis.profile, sc.targetDesignator);
  const cfg = buildChannelConfigFromAnalysis(analysis, sc.netName, {
    targetDesignator: sc.targetDesignator
  });
  const consistencyAudit = assertChannelConfigConsistency(liveCfg, cfg, { allowSeriesOverride: false });

  const tierA_lossless = compareChannelWithNgspice(cfg, {
    ngspicePath: bin.path,
    mode: 'lossless',
    compareLosslessAbcd: true
  });
  const tierB_ltra = compareChannelWithNgspice(cfg, {
    ngspicePath: bin.path,
    mode: 'ltra',
    compareLosslessAbcd: false
  });
  const tierB_vsLosslessSpice = compareChannelWithNgspice(cfg, {
    ngspicePath: bin.path,
    mode: 'lossless',
    compareLosslessAbcd: false
  });

  results.push({
    id: sc.id,
    label: sc.label,
    projectPath: sc.projectPath,
    profileRequested: sc.profile,
    profileResolved: analysis.profile.name,
    stackup: {
      name: analysis.stackup.name,
      source: analysis.stackup.source,
      copperLayers: analysis.stackup.copperLayers?.length ?? analysis.stackup.copperCount ?? null
    },
    netName: cfg.netName,
    targetDesignator: cfg.targetDesignator,
    channelConfig: {
      driverZOhm: cfg.driverZOhm,
      seriesResistorOhm: cfg.seriesResistorOhm,
      seriesResistorDesignator: cfg.seriesResistorDesignator,
      rxLoad: {
        odtOhm: Number.isFinite(cfg.rxLoad?.odtOhm) ? cfg.rxLoad.odtOhm : null,
        capPf: cfg.rxLoad?.capPf ?? null
      },
      dataRateMtps: cfg.dataRateMtps,
      vSwingMv: cfg.vSwingMv,
      riseTimePs: cfg.riseTimePs,
      crosstalkNoisePctIsolated: cfg.crosstalkNoisePct,
      skewJitterPsIsolated: cfg.skewJitterPs,
      elementCount: cfg.elements.length
    },
    configConsistencyAudit: consistencyAudit,
    tierA_losslessCore: tierA_lossless,
    tierB_lossyVsLtra: tierB_ltra,
    tierB_lossyVsLosslessSpice: tierB_vsLosslessSpice
  });
}

// Cross-layer velocity trap independent confirmation: Case 3 (DM0 L16 - DQ0 L1)
const c3Analysis = getAnalysis('examples/case3_lpddr4_crosslayer_trap', 'auto');
const c3Dq0 = results.find((r) => r.id === 'case3_dq0_l1_microstrip');
const c3Dm0 = results.find((r) => r.id === 'case3_dm0_l15_stripline');
const crossLayerTrapCheck = {
  profileResolved: c3Analysis.profile.name,
  dq0GeometricLengthMm: c3Analysis.nets.find((n) => n.netName === 'DQ0').totalCopperLenMm,
  dm0GeometricLengthMm: c3Analysis.nets.find((n) => n.netName === 'DM0').totalCopperLenMm,
  ddrTuneProDeltaT50Ps: Number((c3Dm0.tierB_lossyVsLtra.ddrTunePro.t50DelayPs - c3Dq0.tierB_lossyVsLtra.ddrTunePro.t50DelayPs).toFixed(2)),
  ngspiceLosslessDeltaT50Ps: Number((c3Dm0.tierA_losslessCore.ngspice.t50DelayPs - c3Dq0.tierA_losslessCore.ngspice.t50DelayPs).toFixed(2)),
  ngspiceLtraDeltaT50Ps: Number((c3Dm0.tierB_lossyVsLtra.ngspice.t50DelayPs - c3Dq0.tierB_lossyVsLtra.ngspice.t50DelayPs).toFixed(2))
};

// 6-point Series Termination Sweep on Case 2 A0 -> U3 using EXACT unified production config
const c2Analysis = getAnalysis('examples/case2_ddr3_tbranch_termination', 'auto');
const c2Cfg = buildChannelConfigFromAnalysis(c2Analysis, 'A0', { targetDesignator: 'U3' });
const officialCliSweep = c2Analysis.perNetTerminationSweeps.A0;
const terminationSweepTierA = compareTerminationSweepWithNgspice(c2Cfg, {
  candidates: [0, 10, 15, 22, 33, 47],
  ngspicePath: bin.path,
  mode: 'lossless',
  compareLosslessAbcd: true
});
const terminationSweepTierB = compareTerminationSweepWithNgspice(c2Cfg, {
  candidates: [0, 10, 15, 22, 33, 47],
  ngspicePath: bin.path,
  mode: 'ltra',
  compareLosslessAbcd: false
});

if (terminationSweepTierB.ddrTuneProRecommendedOhm !== officialCliSweep.recommendedOhm) {
  throw new Error(
    `SWEEP_CLI_MISMATCH: crosscheck Tier B recommended ${terminationSweepTierB.ddrTuneProRecommendedOhm} Ohm != official CLI ${officialCliSweep.recommendedOhm} Ohm`
  );
}

const summary = {
  generatedAt: new Date().toISOString(),
  toolVersion: '1.2.1',
  configPolicy: 'UNIFIED_PRODUCTION_buildChannelCfgForNet (single-channel isolated: crosstalk=0, skew=0)',
  verificationScopeNote:
    'Both solvers operate on the exact same extracted equivalent circuit topology and stackup parameters; agreement validates solver & numerical equivalence for the extracted circuit, NOT physical board measurement or IBIS/3D-EM fidelity.',
  ngspice: { version: bin.version, executable: path.basename(bin.path) },
  scenarioCount: results.length,
  allConfigsVerifiedConsistent: results.every((r) => r.configConsistencyAudit.verified === true),
  tierA_maxAbsDeltaT50Ps: Number(Math.max(...results.map((r) => r.tierA_losslessCore.error.absDeltaT50Ps)).toFixed(2)),
  tierA_maxAbsDeltaOvershootPp: Number(Math.max(...results.map((r) => r.tierA_losslessCore.error.absDeltaOvershootPp)).toFixed(2)),
  tierA_maxWaveformRmsePctSwing: Number(Math.max(...results.map((r) => r.tierA_losslessCore.error.waveformRmsePctSwing)).toFixed(2)),
  tierB_ltra_maxAbsDeltaT50Ps: Number(Math.max(...results.map((r) => r.tierB_lossyVsLtra.error.absDeltaT50Ps)).toFixed(2)),
  tierB_ltra_maxAbsDeltaOvershootPp: Number(Math.max(...results.map((r) => r.tierB_lossyVsLtra.error.absDeltaOvershootPp)).toFixed(2)),
  tierB_ltra_maxWaveformRmsePctSwing: Number(Math.max(...results.map((r) => r.tierB_lossyVsLtra.error.waveformRmsePctSwing)).toFixed(2)),
  crossLayerTrapCheck,
  terminationSweepConfig: {
    netName: c2Cfg.netName,
    targetDesignator: c2Cfg.targetDesignator,
    profileResolved: c2Analysis.profile.name,
    driverZOhm: c2Cfg.driverZOhm,
    rxCapPf: c2Cfg.rxLoad.capPf,
    rxOdtOhm: Number.isFinite(c2Cfg.rxLoad.odtOhm) ? c2Cfg.rxLoad.odtOhm : null,
    dataRateMtps: c2Cfg.dataRateMtps,
    vSwingMv: c2Cfg.vSwingMv,
    riseTimePs: c2Cfg.riseTimePs,
    officialCliRecommendedOhm: officialCliSweep.recommendedOhm,
    tierBMatchesOfficialCli: terminationSweepTierB.ddrTuneProRecommendedOhm === officialCliSweep.recommendedOhm
  },
  terminationSweepTierA,
  terminationSweepTierB,
  scenarios: results
};

const outDir = path.resolve('docs/validation');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'ngspice-crosscheck.json');
fs.writeFileSync(outFile, JSON.stringify(summary, null, 2) + '\n', 'utf8');

console.log('=== NGSPICE-47 UNIFIED PRODUCTION-CONFIG CROSS-VALIDATION SUMMARY ===');
console.log(
  JSON.stringify(
    {
      ngspice: summary.ngspice,
      allConfigsVerifiedConsistent: summary.allConfigsVerifiedConsistent,
      resolvedProfiles: Object.fromEntries(results.map((r) => [r.id, `${r.profileResolved} (Zdrv=${r.channelConfig.driverZOhm}R, Crx=${r.channelConfig.rxLoad.capPf}pF, ODT=${r.channelConfig.rxLoad.odtOhm ?? 'OPEN'}, rate=${r.channelConfig.dataRateMtps})`])),
      tierA_maxAbsDeltaT50Ps: summary.tierA_maxAbsDeltaT50Ps,
      tierA_maxAbsDeltaOvershootPp: summary.tierA_maxAbsDeltaOvershootPp,
      tierA_maxWaveformRmsePctSwing: summary.tierA_maxWaveformRmsePctSwing,
      tierB_ltra_maxAbsDeltaT50Ps: summary.tierB_ltra_maxAbsDeltaT50Ps,
      tierB_ltra_maxAbsDeltaOvershootPp: summary.tierB_ltra_maxAbsDeltaOvershootPp,
      tierB_ltra_maxWaveformRmsePctSwing: summary.tierB_ltra_maxWaveformRmsePctSwing,
      crossLayerTrapCheck: summary.crossLayerTrapCheck,
      sweepTierA: {
        ddrRec: terminationSweepTierA.ddrTuneProRecommendedOhm,
        spiceRec: terminationSweepTierA.ngspiceRecommendedOhm,
        agree: terminationSweepTierA.top1Agreement,
        spearman: terminationSweepTierA.spearmanRankCorrelation
      },
      sweepTierB: {
        ddrRec: terminationSweepTierB.ddrTuneProRecommendedOhm,
        spiceRec: terminationSweepTierB.ngspiceRecommendedOhm,
        officialCliRec: officialCliSweep.recommendedOhm,
        agree: terminationSweepTierB.top1Agreement,
        matchesOfficialCli: summary.terminationSweepConfig.tierBMatchesOfficialCli,
        spearman: terminationSweepTierB.spearmanRankCorrelation
      }
    },
    null,
    2
  )
);
console.log('Saved full report to', outFile);

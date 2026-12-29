/**
 * Deterministic PCB Manufacturing Tolerance & Silicon PVT Corner Sensitivity Analyzer.
 *
 * Evaluates how real-world fabrication tolerances (FR-4 dielectric constant er ±10%,
 * dielectric thickness H ±10%, copper trace etch W ±0.5 mil) and silicon driver PVT
 * variations (Z_drv ±15%) impact:
 *   1. Per-layer characteristic impedance Z0 envelope (min..max Ohm & ±% spread)
 *   2. DDR group timing skew stability across ±10% dielectric corners
 *   3. Primary channel eye height, effective eye width, overshoot, and termination robustness
 *
 * Uses the exact production StackupModel + analyzeDdrProject + simulateChannelEye solvers.
 */

import { createPerturbedStackup } from './stackup.mjs';
import { simulateChannelEye } from './channel-sim.mjs';

function r1(v) {
  return Math.round((Number(v) || 0) * 10) / 10;
}
function r2(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

export const DEFAULT_CORNERS = [
  { id: 'nominal', label: '标称工艺 (Nominal)', erScale: 1.0, hScale: 1.0, widthDeltaMil: 0, driverZScale: 1.0 },
  { id: 'fast_low_er', label: '快工艺角 (εr -10%, H +10%, W -0.5mil, Zdrv -15%)', erScale: 0.9, hScale: 1.1, widthDeltaMil: -0.5, driverZScale: 0.85 },
  { id: 'slow_high_er', label: '慢工艺角 (εr +10%, H -10%, W +0.5mil, Zdrv +15%)', erScale: 1.1, hScale: 0.9, widthDeltaMil: 0.5, driverZScale: 1.15 },
  { id: 'er_plus_10', label: '高介电常数 (εr +10%)', erScale: 1.1, hScale: 1.0, widthDeltaMil: 0, driverZScale: 1.0 },
  { id: 'er_minus_10', label: '低介电常数 (εr -10%)', erScale: 0.9, hScale: 1.0, widthDeltaMil: 0, driverZScale: 1.0 }
];

/**
 * Run deterministic 5-corner manufacturing & PVT sensitivity analysis on a parsed project.
 */
export function runSensitivityAnalysis(project, baseAnalysis, { analyzeFn, buildChannelCfgFn, corners = DEFAULT_CORNERS } = {}) {
  if (!project || !baseAnalysis || !analyzeFn) return null;
  const baseStackup = baseAnalysis._internal?.stackup;
  if (!baseStackup) return null;

  const focusNet = baseAnalysis.channelSimulations?.[0]?.netName || null;
  const focusSink = baseAnalysis.channelSimulations?.[0]?.targetDesignator || null;
  const focusSims = focusNet ? [{ netName: focusNet, targetDesignator: focusSink, label: baseAnalysis.channelSimulations[0].label }] : null;

  // Observe representative trace width per active routed copper layer
  const widthByLayer = new Map();
  for (const n of baseAnalysis.nets || []) {
    const netTracks = project.tracks.filter((t) => t.netName === n.netName);
    for (const t of netTracks) {
      if (!widthByLayer.has(t.layerId) && t.width > 0) widthByLayer.set(t.layerId, t.width);
    }
  }

  const cornerResults = [];
  const layerZ0Samples = new Map();

  for (const c of corners) {
    const pStack = createPerturbedStackup(baseStackup, {
      erScale: c.erScale,
      hScale: c.hScale,
      widthDeltaMil: c.widthDeltaMil,
      nameSuffix: c.id
    });

    for (const [lid, wMil] of widthByLayer) {
      const tl = pStack.solveTrackPhysics(lid, wMil);
      if (!layerZ0Samples.has(lid)) layerZ0Samples.set(lid, { layerId: lid, kind: tl.kind, widthMil: r2(wMil), z0List: [], vpList: [] });
      layerZ0Samples.get(lid).z0List.push(tl.z0);
      layerZ0Samples.get(lid).vpList.push(tl.vpMmPerNs);
    }

    const res =
      c.id === 'nominal'
        ? baseAnalysis
        : analyzeFn(project, {
            profile: baseAnalysis.profile.name,
            stackupObj: pStack,
            planeIndex: baseAnalysis._internal?.planeIndex || null,
            focusSims
          });

    let eye = res.channelSimulations?.[0]?.eye || null;
    if (c.driverZScale !== 1.0 && focusNet && buildChannelCfgFn && res._internal?.netReports?.has(focusNet)) {
      const nr = res._internal.netReports.get(focusNet);
      const baseSkewPen = res.channelSimulations?.[0]?.eye?.skewPenaltyPs || 0;
      const cfg = buildChannelCfgFn(nr, baseSkewPen, res.profile, focusSink);
      eye = simulateChannelEye({ ...cfg, driverZOhm: r1(cfg.driverZOhm * c.driverZScale) });
    }

    cornerResults.push({
      id: c.id,
      label: c.label,
      params: { erScale: c.erScale, hScale: c.hScale, widthDeltaMil: c.widthDeltaMil, driverZScale: c.driverZScale },
      timingStatus: res.summary.status,
      byteLaneWorstSkewPs: res.summary.byteLaneWorstSkewPs,
      intraPairWorstSkewPs: res.summary.intraPairWorstSkewPs,
      addrCmdWorstSkewPs: res.summary.addrCmdWorstSkewPs,
      tBranchWorstAsymPs: res.summary.tBranchWorstAsymPs,
      eye: eye
        ? {
            netName: focusNet,
            targetDesignator: focusSink,
            eyeHeightMv: eye.eyeHeightMv,
            effectiveEyeWidthPs: eye.effectiveEyeWidthPs,
            overshootPct: eye.overshootPct,
            t50DelayPs: eye.t50DelayPs
          }
        : null
    });
  }

  const impedanceEnvelope = [...layerZ0Samples.values()].map((entry) => {
    const nomZ0 = entry.z0List[0];
    const minZ0 = Math.min(...entry.z0List);
    const maxZ0 = Math.max(...entry.z0List);
    const spreadPct = nomZ0 > 0 ? ((maxZ0 - minZ0) / (2 * nomZ0)) * 100 : 0;
    return {
      layerId: entry.layerId,
      kind: entry.kind,
      widthMil: entry.widthMil,
      nominalZ0Ohm: r2(nomZ0),
      minZ0Ohm: r2(minZ0),
      maxZ0Ohm: r2(maxZ0),
      tolerancePct: r1(spreadPct)
    };
  });

  const nom = cornerResults[0];
  const worstByteSkew = Math.max(...cornerResults.map((x) => x.byteLaneWorstSkewPs));
  const worstAddrSkew = Math.max(...cornerResults.map((x) => x.addrCmdWorstSkewPs));
  const worstOvershoot = Math.max(...cornerResults.map((x) => x.eye?.overshootPct ?? 0));
  const minEyeHeight = Math.min(...cornerResults.map((x) => x.eye?.eyeHeightMv ?? Infinity));
  const minEyeWidth = Math.min(...cornerResults.map((x) => x.eye?.effectiveEyeWidthPs ?? Infinity));
  const allCornersTimingPass = cornerResults.every((x) => x.timingStatus === 'PASS');

  return {
    scopeNote: 'Deterministic 5-corner sweep over JLCPCB fabrication tolerances (εr ±10%, H ±10%, W ±0.5 mil) and silicon driver PVT (Zdrv ±15%).',
    focusChannel: focusNet ? `${focusNet} -> ${focusSink || 'SINK'}` : null,
    allCornersTimingPass,
    summary: {
      nominalByteSkewPs: nom.byteLaneWorstSkewPs,
      worstCornerByteSkewPs: r2(worstByteSkew),
      byteSkewDriftPs: r2(worstByteSkew - nom.byteLaneWorstSkewPs),
      nominalAddrSkewPs: nom.addrCmdWorstSkewPs,
      worstCornerAddrSkewPs: r2(worstAddrSkew),
      worstCornerOvershootPct: r1(worstOvershoot),
      minCornerEyeHeightMv: Number.isFinite(minEyeHeight) ? r1(minEyeHeight) : null,
      minCornerEyeWidthPs: Number.isFinite(minEyeWidth) ? r1(minEyeWidth) : null
    },
    impedanceEnvelope,
    corners: cornerResults
  };
}

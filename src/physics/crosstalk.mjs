/**
 * Parallel coupled-segment crosstalk (NEXT / FEXT) & meander self-coupling delay derating analyzer.
 */

import { MIL_TO_MM } from '../geometry/primitives.mjs';

/**
 * Compute parallel overlap length and edge-to-edge gap between two collinear/parallel segments.
 * Returns null if segments are not parallel (angle > 12 deg) or do not overlap along projection.
 */
function measureParallelCoupling(s1, s2, maxEdgeGapMil) {
  const dx1 = s1.endX - s1.startX;
  const dy1 = s1.endY - s1.startY;
  const l1 = Math.hypot(dx1, dy1);
  const dx2 = s2.endX - s2.startX;
  const dy2 = s2.endY - s2.startY;
  const l2 = Math.hypot(dx2, dy2);
  if (l1 < 5 || l2 < 5) return null;

  const ux = dx1 / l1;
  const uy = dy1 / l1;
  const vx = dx2 / l2;
  const vy = dy2 / l2;
  const cosAng = Math.abs(ux * vx + uy * vy);
  if (cosAng < 0.978) return null; // > ~12 degrees

  // Project s2 endpoints onto s1 axis (origin at s1.start)
  const p2a = (s2.startX - s1.startX) * ux + (s2.startY - s1.startY) * uy;
  const p2b = (s2.endX - s1.startX) * ux + (s2.endY - s1.startY) * uy;
  const lo = Math.max(0, Math.min(p2a, p2b));
  const hi = Math.min(l1, Math.max(p2a, p2b));
  const overlapMil = hi - lo;
  if (overlapMil < 4) return null;

  // Perpendicular center-to-center distance
  const perp1 = Math.abs(-(s2.startX - s1.startX) * uy + (s2.startY - s1.startY) * ux);
  const perp2 = Math.abs(-(s2.endX - s1.startX) * uy + (s2.endY - s1.startY) * ux);
  const centerDistMil = (perp1 + perp2) / 2;
  const edgeGapMil = centerDistMil - (s1.width + s2.width) / 2;
  if (edgeGapMil < -1 || edgeGapMil > maxEdgeGapMil) return null;

  return {
    overlapMil,
    overlapMm: overlapMil * MIL_TO_MM,
    centerDistMil,
    edgeGapMil: Math.max(0.5, edgeGapMil)
  };
}

/**
 * Analyze inter-net crosstalk (NEXT / FEXT) among DDR nets and same-net meander self-coupling.
 * Excludes intentional differential pair partners (P vs N) from aggressor crosstalk count.
 */
export function analyzeCrosstalk(ddrTracks, stackup, diffPartnerMap, riseTimePs = 110) {
  const byLayer = new Map();
  for (const t of ddrTracks) {
    if (!byLayer.has(t.layerId)) byLayer.set(t.layerId, []);
    byLayer.get(t.layerId).push(t);
  }

  const netCouplingEvents = new Map();
  const selfCouplingByNet = new Map();

  for (const [layerId, segs] of byLayer) {
    const layerInfo = stackup.getLayer(layerId);
    const hMm = layerInfo?.hRefMm ?? layerInfo?.h1Mm ?? 0.1;
    const isStripline = layerInfo?.kind === 'STRIPLINE';
    const tl = stackup.solveTrackPhysics(layerId, segs[0]?.width || 5);

    for (let i = 0; i < segs.length; i++) {
      const a = segs[i];
      for (let j = i + 1; j < segs.length; j++) {
        const b = segs[j];
        const maxGap = Math.max(25, 5 * Math.max(a.width, b.width));
        const m = measureParallelCoupling(a, b, maxGap);
        if (!m) continue;

        // Same-net parallel legs -> meander self-coupling check
        if (a.netName === b.netName) {
          const spacingRatioW = m.edgeGapMil / Math.max(2, a.width);
          if (spacingRatioW < 3.0) {
            // Self-coupling causes odd-mode speed-up -> effective delay shrinks!
            const kSelf = 1 / (1 + Math.pow(m.centerDistMil * MIL_TO_MM / Math.max(0.05, hMm), 2));
            const speedUpFrac = Math.min(0.18, 0.22 * kSelf * (3.0 - spacingRatioW) / 3.0);
            const delayLossPs = m.overlapMm * tl.delayPsPerMm * speedUpFrac;
            const prev = selfCouplingByNet.get(a.netName) || {
              coupledLenMm: 0,
              minSpacingW: Infinity,
              delayReductionPs: 0,
              tightLegsCount: 0
            };
            prev.coupledLenMm += m.overlapMm;
            prev.minSpacingW = Math.min(prev.minSpacingW, spacingRatioW);
            prev.delayReductionPs += delayLossPs;
            prev.tightLegsCount += 1;
            selfCouplingByNet.set(a.netName, prev);
          }
          continue;
        }

        // Skip intentional differential pair partner
        if (diffPartnerMap.get(a.netName) === b.netName) continue;

        // Microstrip/stripline saturated NEXT & FEXT estimation (Bogatin / Howard Johnson closed-form)
        const dMm = m.centerDistMil * MIL_TO_MM;
        const dh = dMm / Math.max(0.05, hMm);
        const kGeometric = 1 / (1 + dh * dh);
        const kb = (isStripline ? 0.22 : 0.28) * kGeometric; // Backward coupling coefficient
        const kf = (isStripline ? 0.015 : 0.09) * kGeometric; // Forward coupling (stripline ~0, microstrip nonzero)

        // Saturation length: L_sat = (t_r * v_p) / 2
        const lSatMm = (riseTimePs * 1e-3 * tl.vpMmPerNs) / 2;
        const satFactor = Math.min(1.0, m.overlapMm / Math.max(1.0, lSatMm));
        const nextPct = kb * satFactor * 100;
        const fextPct = Math.min(25, kf * (m.overlapMm / Math.max(1.0, lSatMm)) * 100);

        if (nextPct >= 0.8 || fextPct >= 0.5) {
          for (const [victim, aggressor] of [
            [a.netName, b.netName],
            [b.netName, a.netName]
          ]) {
            if (!netCouplingEvents.has(victim)) netCouplingEvents.set(victim, []);
            netCouplingEvents.get(victim).push({
              aggressor,
              layerId,
              overlapMm: m.overlapMm,
              edgeGapMil: m.edgeGapMil,
              spacingW: m.edgeGapMil / Math.max(2, a.width),
              nextPct,
              fextPct
            });
          }
        }
      }
    }
  }

  const perNet = new Map();
  const allNets = new Set([...netCouplingEvents.keys(), ...selfCouplingByNet.keys()]);
  for (const net of allNets) {
    const events = netCouplingEvents.get(net) || [];
    // RSS summation across distinct aggressors
    const byAgg = new Map();
    for (const ev of events) {
      const prev = byAgg.get(ev.aggressor) || { nextPct: 0, fextPct: 0, overlapMm: 0, minGapMil: Infinity };
      prev.nextPct = Math.min(35, prev.nextPct + ev.nextPct);
      prev.fextPct = Math.min(35, prev.fextPct + ev.fextPct);
      prev.overlapMm += ev.overlapMm;
      prev.minGapMil = Math.min(prev.minGapMil, ev.edgeGapMil);
      byAgg.set(ev.aggressor, prev);
    }
    let totalNextSq = 0;
    let totalFextSq = 0;
    let worstAggressor = null;
    let worstNext = 0;
    for (const [agg, info] of byAgg) {
      totalNextSq += info.nextPct * info.nextPct;
      totalFextSq += info.fextPct * info.fextPct;
      if (info.nextPct > worstNext) {
        worstNext = info.nextPct;
        worstAggressor = { aggressor: agg, ...info };
      }
    }
    const self = selfCouplingByNet.get(net) || {
      coupledLenMm: 0,
      minSpacingW: null,
      delayReductionPs: 0,
      tightLegsCount: 0
    };
    perNet.set(net, {
      rssNextPct: Math.sqrt(totalNextSq),
      rssFextPct: Math.sqrt(totalFextSq),
      worstAggressor,
      selfCoupling: self
    });
  }

  return perNet;
}

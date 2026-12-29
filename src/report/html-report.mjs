/**
 * DDR-TunePro v1.2.1 — Standalone Offline Interactive Engineering Report.
 * Zero external CDN dependencies — runs 100% offline on desktop & mobile viewports.
 *
 * Design & engineering invariants:
 * 1. 100% generic & data-driven copy: zero preset board names or hardcoded DDR standards.
 * 2. Strict length口径 separation: 2D planar copper length (`planarLengthMm`, excl. via Z-barrel)
 *    vs 3D routed length (`routedLengthMm`, incl. via Z-barrel).
 * 3. Honest 4-state native verification (`PASSED` / `FAILED` / `UNAVAILABLE` / `NOT_RUN`),
 *    true unclamped over-budget percentages, explicit `不适用` for absent check groups,
 *    shared Y-axis scaling on side-by-side eye plots, and explicit trade-off disclosures.
 * 4. Unified typography with zero `NSimSun` CJK fallback, spotlight framing for contrasting nets,
 *    pauseable physics-scaled signal propagation demo (before out-of-sync vs after synchronized),
 *    and compact 390px mobile first-screen layout with zero horizontal overflow.
 */

import fs from 'node:fs';
import { sampleDotArc } from '../geometry/primitives.mjs';
import {
  classifyCaseNativeVerify,
  classifyFormatCheck,
  classifyTimingStatus
} from './verification-status.mjs';
import { renderReportHtml } from './html-template.mjs';

const MIL_TO_MM = 0.0254;

const FAVICON_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="7" fill="#0b1528"/>' +
      '<path d="M5 20h6l3-8 4 12 3-7h6" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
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

function r1(x) {
  return Math.round((Number(x) || 0) * 10) / 10;
}

function r2(x) {
  return Math.round((Number(x) || 0) * 100) / 100;
}

function buildCompactGeometry(project, ddrNetSet) {
  if (!project) return null;
  const tracks = [];
  for (const t of project.tracks || []) {
    tracks.push([
      r1(t.startX),
      r1(t.startY),
      r1(t.endX),
      r1(t.endY),
      t.layerId,
      r1(t.width),
      t.netName || '',
      t.locked ? 1 : 0,
      ddrNetSet.has(t.netName) ? 1 : 0,
      t.id || ''
    ]);
  }
  const arcs = [];
  for (const a of project.arcs || []) {
    const pts = sampleDotArc(a, 5).map((p) => [r1(p.x), r1(p.y)]);
    arcs.push({
      id: a.id || '',
      l: a.layerId,
      w: r1(a.width),
      n: a.netName || '',
      ang: r1(a.angle),
      d: ddrNetSet.has(a.netName) ? 1 : 0,
      pts
    });
  }
  const vias = (project.vias || []).map((v) => [
    r1(v.centerX),
    r1(v.centerY),
    r1(v.viaDiameter),
    r1(v.holeDiameter),
    v.netName || '',
    ddrNetSet.has(v.netName) ? 1 : 0
  ]);
  const pads = (project.pads || [])
    .filter((p) => ddrNetSet.has(p.netName) || (project.pads || []).length <= 400)
    .map((p) => [
      r1(p.x),
      r1(p.y),
      r1(Math.max(8, p.width || 10)),
      r1(Math.max(8, p.height || 10)),
      p.designator || '',
      p.num || '',
      p.netName || '',
      ddrNetSet.has(p.netName) ? 1 : 0
    ]);
  const comps = [];
  if (project.components && typeof project.components.values === 'function') {
    for (const c of project.components.values()) {
      const hasDdrPad = (c.pads || []).some((p) => ddrNetSet.has(p.netName));
      if (hasDdrPad || project.components.size <= 30) {
        comps.push([r1(c.x), r1(c.y), c.designator || '', c.value || c.name || '', hasDdrPad ? 1 : 0]);
      }
    }
  }
  return { tracks, arcs, vias, pads, comps };
}

/**
 * Trace an ordered geometric + cumulative physical flight-time polyline
 * `[[x, y, cumulativePs], ...]` for a net from its controller/source pad to a target sink pad.
 * Used for the pauseable physics-scaled signal propagation comparison animation.
 */
function traceSignalPulsePath(project, netReport, targetDesignator = null) {
  if (!project || !netReport) return null;
  const netName = netReport.netName;
  const tracks = (project.tracks || []).filter((t) => t.netName === netName);
  const arcs = (project.arcs || []).filter((a) => a.netName === netName);
  const vias = (project.vias || []).filter((v) => v.netName === netName);
  const pads = (project.pads || []).filter((p) => p.netName === netName);
  if (tracks.length + arcs.length === 0 || pads.length < 2) return null;

  const layerDelayMap = new Map();
  for (const lb of netReport.layerBreakdown || []) {
    if (lb.vpMmPerNs > 0) layerDelayMap.set(lb.layerId, 1000 / lb.vpMmPerNs);
  }
  const delayRate = (lid) => layerDelayMap.get(lid) || (lid === 1 || lid === 2 ? 5.95 : 6.85);
  const perViaPs = netReport.viaCount > 0 ? netReport.viaDelayPs / netReport.viaCount : 8.2;

  const nodes = [];
  const MERGE_TOL = 0.6;
  const findOrAdd = (lid, x, y) => {
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].l === lid && Math.hypot(nodes[i].x - x, nodes[i].y - y) <= MERGE_TOL) return i;
    }
    const id = nodes.length;
    nodes.push({ id, l: lid, x, y, adj: [] });
    return id;
  };

  for (const t of tracks) {
    const u = findOrAdd(t.layerId, t.startX, t.startY);
    const v = findOrAdd(t.layerId, t.endX, t.endY);
    const dMm = Math.hypot(t.endX - t.startX, t.endY - t.startY) * MIL_TO_MM;
    const ps = Math.max(0.01, dMm * delayRate(t.layerId));
    const pts = [[t.startX, t.startY], [t.endX, t.endY]];
    nodes[u].adj.push({ to: v, ps, pts });
    nodes[v].adj.push({ to: u, ps, pts: [...pts].reverse() });
  }
  for (const a of arcs) {
    const sampled = sampleDotArc(a, 6).map((p) => [p.x, p.y]);
    if (sampled.length < 2) continue;
    const u = findOrAdd(a.layerId, sampled[0][0], sampled[0][1]);
    const v = findOrAdd(a.layerId, sampled[sampled.length - 1][0], sampled[sampled.length - 1][1]);
    let lenMil = 0;
    for (let i = 1; i < sampled.length; i++) {
      lenMil += Math.hypot(sampled[i][0] - sampled[i - 1][0], sampled[i][1] - sampled[i - 1][1]);
    }
    const ps = Math.max(0.01, lenMil * MIL_TO_MM * delayRate(a.layerId));
    nodes[u].adj.push({ to: v, ps, pts: sampled });
    nodes[v].adj.push({ to: u, ps, pts: [...sampled].reverse() });
  }

  for (const via of vias) {
    const tol = Math.max(2, (via.viaDiameter || 16) * 0.6);
    const byLayer = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - via.centerX, nodes[i].y - via.centerY);
      if (d <= tol) {
        const prev = byLayer.get(nodes[i].l);
        if (!prev || d < prev.d) byLayer.set(nodes[i].l, { id: i, d });
      }
    }
    const ids = [...byLayer.values()].map((x) => x.id);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const u = ids[i], v = ids[j];
        const pts = [[nodes[u].x, nodes[u].y], [nodes[v].x, nodes[v].y]];
        nodes[u].adj.push({ to: v, ps: perViaPs, pts });
        nodes[v].adj.push({ to: u, ps: perViaPs, pts });
      }
    }
  }

  const nearestNode = (pad) => {
    let best = -1, bestD = 30;
    for (let i = 0; i < nodes.length; i++) {
      if (pad.layerId !== 12 && nodes[i].l !== pad.layerId) continue;
      const d = Math.hypot(nodes[i].x - pad.x, nodes[i].y - pad.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== -1) return best;
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - pad.x, nodes[i].y - pad.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  const srcPad =
    pads.find((p) => netReport.sourceDesignator && p.designator === netReport.sourceDesignator) ||
    [...pads].sort((a, b) => a.x - b.x)[0];
  const sinkDes = targetDesignator || netReport.sinkPaths?.[netReport.sinkPaths.length - 1]?.designator || null;
  const dstPad =
    pads.find((p) => p !== srcPad && sinkDes && p.designator === sinkDes) ||
    pads.find((p) => p !== srcPad);
  if (!srcPad || !dstPad) return null;

  const sIdx = nearestNode(srcPad);
  const tIdx = nearestNode(dstPad);
  if (sIdx === -1 || tIdx === -1 || sIdx === tIdx) return null;

  const dist = new Float64Array(nodes.length).fill(Infinity);
  const prevNode = new Int32Array(nodes.length).fill(-1);
  const prevEdge = new Array(nodes.length).fill(null);
  const visited = new Uint8Array(nodes.length);
  dist[sIdx] = 0;

  for (let step = 0; step < nodes.length; step++) {
    let u = -1, best = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      if (!visited[i] && dist[i] < best) { best = dist[i]; u = i; }
    }
    if (u === -1 || u === tIdx) break;
    visited[u] = 1;
    for (const e of nodes[u].adj) {
      if (dist[u] + e.ps < dist[e.to]) {
        dist[e.to] = dist[u] + e.ps;
        prevNode[e.to] = u;
        prevEdge[e.to] = e;
      }
    }
  }
  if (!Number.isFinite(dist[tIdx]) || dist[tIdx] <= 0) return null;

  const edgeChain = [];
  let cur = tIdx;
  while (cur !== sIdx && cur !== -1) {
    if (prevEdge[cur]) edgeChain.push(prevEdge[cur]);
    cur = prevNode[cur];
  }
  edgeChain.reverse();

  const rawPts = [];
  let accPs = 0;
  for (const e of edgeChain) {
    const pts = e.pts;
    let segTotal = 0;
    for (let i = 1; i < pts.length; i++) {
      segTotal += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    if (rawPts.length === 0) rawPts.push([pts[0][0], pts[0][1], 0]);
    if (segTotal < 1e-4) {
      accPs += e.ps;
      rawPts.push([pts[pts.length - 1][0], pts[pts.length - 1][1], accPs]);
    } else {
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        accPs += e.ps * (d / segTotal);
        rawPts.push([pts[i][0], pts[i][1], accPs]);
      }
    }
  }
  if (rawPts.length < 2 || accPs <= 0) return null;

  // Match the exact reported target delay (sink path delay if specified, else net effectiveFlightTimePs)
  const sinkMatch = targetDesignator
    ? (netReport.sinkPaths || []).find((sp) => sp.designator === targetDesignator)
    : null;
  const targetPs = sinkMatch ? sinkMatch.delayPs : netReport.effectiveFlightTimePs;
  const scale = targetPs > 0 ? targetPs / accPs : 1;
  return {
    netName,
    targetDesignator: dstPad.designator || sinkDes || '',
    totalPs: r2(targetPs),
    pts: rawPts.map(([x, y, t]) => [r1(x), r1(y), r2(t * scale)])
  };
}

function buildReportData(payload) {
  const {
    project,
    beforeAnalysis,
    afterProject = null,
    afterAnalysis = null,
    verdicts = null,
    tunePlan = null,
    writeResult = null,
    sensitivity = null,
    formatCheck = null,
    headlessVerify = null,
    generatedAt = new Date().toISOString()
  } = payload;

  const cur = afterAnalysis || beforeAnalysis;
  const ddrNetSet = new Set((beforeAnalysis.nets || []).map((n) => n.netName));

  const layerPhysSummary = new Map();
  for (const n of cur.nets || []) {
    for (const lb of n.layerBreakdown || []) {
      if (!layerPhysSummary.has(lb.layerId)) {
        layerPhysSummary.set(lb.layerId, {
          z0: lb.z0,
          vpMmPerNs: lb.vpMmPerNs,
          delayPsPerMm: lb.vpMmPerNs > 0 ? r2(1000 / lb.vpMmPerNs) : null
        });
      }
    }
  }

  const stackupLayers = (beforeAnalysis.stackup?.layers || []).map((l) => {
    const obs = layerPhysSummary.get(l.layerId) || null;
    return {
      layerId: l.layerId,
      role: l.role,
      kind: l.kind,
      cuMm: r2(l.cuMm || 0.035),
      er: r2(l.er || 4.2),
      zMm: r2(l.zMm || 0),
      z0: obs?.z0 ?? null,
      vpMmPerNs: obs?.vpMmPerNs ?? null,
      delayPsPerMm: obs?.delayPsPerMm ?? null
    };
  });

  const deletedLineIds = [...(tunePlan?.deleteLineIds || [])];
  const tunedNetSet = new Set((tunePlan?.appliedTunes || []).map((t) => t.netName));
  const blockedMap = new Map((tunePlan?.blockedReports || []).map((b) => [b.netName, b]));
  const appliedMap = new Map((tunePlan?.appliedTunes || []).map((t) => [t.netName, t]));
  const afterNetMap = new Map((cur.nets || []).map((n) => [n.netName, n]));

  const nets = (beforeAnalysis.nets || []).map((bn) => {
    const an = afterNetMap.get(bn.netName) || bn;
    const blk = blockedMap.get(bn.netName) || null;
    const app = appliedMap.get(bn.netName) || null;
    const bPlanar = bn.planarLengthMm ?? bn.totalCopperLenMm ?? bn.routedLengthMm;
    const aPlanar = an.planarLengthMm ?? an.totalCopperLenMm ?? an.routedLengthMm;
    return {
      netName: bn.netName,
      channel: bn.channel,
      group: bn.group,
      role: bn.role,
      lane: bn.lane,
      laneKey: bn.laneKey,
      topologyType: bn.topologyType,
      sourceDesignator: bn.sourceDesignator,
      beforePlanarMm: r2(bPlanar),
      afterPlanarMm: r2(aPlanar),
      beforeRoutedMm: r2(bn.routedLengthMm),
      afterRoutedMm: r2(an.routedLengthMm),
      beforeViaZMm: r2(Math.max(0, (bn.routedLengthMm || 0) - bPlanar)),
      afterViaZMm: r2(Math.max(0, (an.routedLengthMm || 0) - aPlanar)),
      beforePs: bn.effectiveFlightTimePs,
      afterPs: an.effectiveFlightTimePs,
      viaCount: an.viaCount,
      viaDelayPs: an.viaDelayPs,
      worstViaStubMm: an.worstViaStubMm,
      worstViaStubResonanceGhz: an.worstViaStubResonanceGhz,
      viaStubRisk: Boolean(an.viaStubRisk),
      hasSplitCrossing: Boolean(an.hasSplitCrossing),
      splitCrossMm: an.splitCrossMm,
      splitDelayPenaltyPs: an.splitDelayPenaltyPs,
      extraLoopInductanceNh: an.extraLoopInductanceNh,
      splitSpans: an.splitSpans || [],
      rssNextPct: an.rssNextPct,
      rssFextPct: an.rssFextPct,
      worstAggressor: an.worstAggressor || null,
      layerBreakdown: an.layerBreakdown || [],
      sinkPaths: an.sinkPaths || [],
      disconnectedSinks: an.disconnectedSinks || [],
      tBranchInfo: an.tBranchInfo || null,
      flyByInfo: an.flyByInfo || null,
      terminationResistors: an.terminationResistors || [],
      tuned: tunedNetSet.has(bn.netName),
      appliedTune: app
        ? {
            reason: app.reason,
            requestedDelayPs: r2(app.requestedDelayPs),
            achievedDelayPs: r2(app.achievedDelayPs),
            residualDeficitPs: r2(app.residualDeficitPs),
            fullySatisfied: Boolean(app.fullySatisfied),
            addedArcs: (app.segments || []).reduce((s, x) => s + (x.addedArcsCount || 0), 0),
            addedLines: (app.segments || []).reduce((s, x) => s + (x.addedLinesCount || 0), 0)
          }
        : null,
      blocked: blk
        ? {
            reason: blk.reason,
            requestedDelayPs: r2(blk.requestedDelayPs),
            achievedDelayPs: r2(blk.achievedDelayPs),
            unresolvedDelayPs: r2(blk.unresolvedDelayPs),
            causes: [...new Set((blk.blockingCauses || []).map((c) => c.reason))],
            remediation: blk.remediation
          }
        : null
    };
  });

  const tBranchNets = (beforeAnalysis.nets || []).filter((n) => Boolean(n.tBranchInfo) || n.topologyType === 'T_BRANCH');
  const applicability = {
    byteLane: (beforeAnalysis.byteLanes || []).length > 0,
    byteLaneCount: (beforeAnalysis.byteLanes || []).length,
    intraPair: (beforeAnalysis.intraPairChecks || []).length > 0,
    intraPairCount: (beforeAnalysis.intraPairChecks || []).length,
    addrCmd: (beforeAnalysis.addrCmdGroups || []).length > 0,
    addrCmdCount: (beforeAnalysis.addrCmdGroups || []).length,
    tBranch: tBranchNets.length > 0,
    tBranchCount: tBranchNets.length
  };

  const describePathLayers = (netObj) => {
    if (!netObj) return '信号路径';
    const lbs = netObj.layerBreakdown || [];
    const hasStrip = lbs.some((x) => x.kind === 'STRIPLINE');
    const hasMicro = lbs.some((x) => x.kind === 'MICROSTRIP');
    const vc = netObj.viaCount || 0;
    if (hasStrip && !hasMicro) return vc > 0 ? '内层带状+' + vc + '孔' : '内层带状';
    if (hasStrip && hasMicro) return vc > 0 ? '跨层带状+' + vc + '孔' : '跨层混走';
    if (hasMicro) return vc > 0 ? '外层微带+' + vc + '孔' : '外层微带';
    return vc > 0 ? vc + ' 过孔路径' : '铜层路径';
  };

  // Detect cross-layer equal-length trap & representative contrasting pair (100% physics-driven, ZERO hardcoded net names!)
  const trapLane = (beforeAnalysis.byteLanes || []).find((bl) => bl.crossLayerTrap) || null;
  let crossLayerTrap = { detected: false };
  if (trapLane) {
    const laneNets = nets.filter((n) => n.laneKey === trapLane.laneKey);
    const byBeforePs = [...laneNets].sort((a, b) => a.beforePs - b.beforePs);
    const minBeforePs = byBeforePs[0]?.beforePs ?? 0;
    const maxBeforePs = byBeforePs[byBeforePs.length - 1]?.beforePs ?? 0;

    // Pick true fastest net: among min-delay tie group (<= +0.5 ps), prefer actually tuned DQ net with largest added length
    const fastCandidates = byBeforePs.filter((n) => n.beforePs <= minBeforePs + 0.5);
    fastCandidates.sort((a, b) => {
      const aAdd = a.afterPlanarMm - a.beforePlanarMm;
      const bAdd = b.afterPlanarMm - b.beforePlanarMm;
      if (Math.abs(bAdd - aAdd) > 0.05) return bAdd - aAdd;
      if ((b.tuned ? 1 : 0) !== (a.tuned ? 1 : 0)) return (b.tuned ? 1 : 0) - (a.tuned ? 1 : 0);
      if ((a.role === 'DQ' ? 0 : 1) !== (b.role === 'DQ' ? 0 : 1)) return (a.role === 'DQ' ? 0 : 1) - (b.role === 'DQ' ? 0 : 1);
      return a.beforePs - b.beforePs;
    });
    const fast = fastCandidates[0] || byBeforePs[0] || null;

    // Pick true slowest net: among max-delay tie group (>= max - 0.5 ps), prefer one with stripline/vias contrasting with `fast`
    const slowCandidates = byBeforePs.filter((n) => n.netName !== fast?.netName && n.beforePs >= maxBeforePs - 0.5);
    slowCandidates.sort((a, b) => {
      const aStrip = (a.layerBreakdown || []).some((x) => x.kind === 'STRIPLINE') ? 1 : 0;
      const bStrip = (b.layerBreakdown || []).some((x) => x.kind === 'STRIPLINE') ? 1 : 0;
      if (bStrip !== aStrip) return bStrip - aStrip;
      if ((b.viaCount || 0) !== (a.viaCount || 0)) return (b.viaCount || 0) - (a.viaCount || 0);
      return b.beforePs - a.beforePs;
    });
    const slow = slowCandidates[0] || byBeforePs[byBeforePs.length - 1] || null;
    const afterTrapLane = (cur.byteLanes || []).find((bl) => bl.laneKey === trapLane.laneKey);

    crossLayerTrap = {
      detected: true,
      laneKey: trapLane.laneKey,
      planarSpreadMm: r2(trapLane.totalLenSpreadMm),
      fastBeforePlanarMm: fast ? r2(fast.beforePlanarMm) : 0,
      slowBeforePlanarMm: slow ? r2(slow.beforePlanarMm) : 0,
      planarSampleMm: fast ? r2(fast.beforePlanarMm) : 0,
      fastNet: fast ? fast.netName : null,
      slowNet: slow ? slow.netName : null,
      fastLayerLabel: describePathLayers(fast),
      slowLayerLabel: describePathLayers(slow),
      fastBeforePs: fast ? fast.beforePs : 0,
      fastAfterPs: fast ? fast.afterPs : 0,
      slowBeforePs: slow ? slow.beforePs : 0,
      slowAfterPs: slow ? slow.afterPs : 0,
      fastAddedPlanarMm: fast ? r2(fast.afterPlanarMm - fast.beforePlanarMm) : 0,
      beforeSkewPs: r2(trapLane.worstDqToDqsSkewPs),
      afterSkewPs: r2(afterTrapLane?.worstDqToDqsSkewPs ?? 0)
    };
  }

  const budgets = beforeAnalysis.profile?.budgetsPs || {};
  // Build representative spotlight + signal-propagation comparison paths (100% physics-driven, ZERO hardcoded net names!)
  let spotlight = null;
  if (crossLayerTrap.detected && crossLayerTrap.fastNet && crossLayerTrap.slowNet) {
    const fastBeforeRep = (beforeAnalysis.nets || []).find((n) => n.netName === crossLayerTrap.fastNet);
    const slowBeforeRep = (beforeAnalysis.nets || []).find((n) => n.netName === crossLayerTrap.slowNet);
    const fastAfterRep = (cur.nets || []).find((n) => n.netName === crossLayerTrap.fastNet);
    const slowAfterRep = (cur.nets || []).find((n) => n.netName === crossLayerTrap.slowNet);
    const bFastPath = traceSignalPulsePath(project, fastBeforeRep);
    const bSlowPath = traceSignalPulsePath(project, slowBeforeRep);
    const aFastPath = afterProject ? traceSignalPulsePath(afterProject, fastAfterRep) : null;
    const aSlowPath = afterProject ? traceSignalPulsePath(afterProject, slowAfterRep) : null;
    const afterLaneSkew = crossLayerTrap.afterSkewPs;
    const laneBudget = budgets.byteLaneDqToDqsMaxPs ?? 15;
    if (bFastPath && bSlowPath) {
      spotlight = {
        kind: 'NET_PAIR',
        defaultSpotlightOn: true,
        title: crossLayerTrap.fastNet + '（' + crossLayerTrap.fastLayerLabel + '）vs ' + crossLayerTrap.slowNet + '（' + crossLayerTrap.slowLayerLabel + '）',
        nets: [crossLayerTrap.fastNet, crossLayerTrap.slowNet],
        groupContext: {
          groupName: crossLayerTrap.laneKey,
          groupAfterWorstSkewPs: afterLaneSkew,
          groupBudgetPs: laneBudget,
          groupStillViolating: afterLaneSkew > laneBudget
        },
        beforePaths: [
          { ...bFastPath, tag: crossLayerTrap.fastNet + ' · ' + crossLayerTrap.fastLayerLabel, color: '#22d3ee', role: 'fast' },
          { ...bSlowPath, tag: crossLayerTrap.slowNet + ' · ' + crossLayerTrap.slowLayerLabel, color: '#fb923c', role: 'slow' }
        ],
        afterPaths:
          aFastPath && aSlowPath
            ? [
                { ...aFastPath, tag: crossLayerTrap.fastNet + ' · 已延长 +' + crossLayerTrap.fastAddedPlanarMm.toFixed(2) + ' mm', color: '#22d3ee', role: 'fast' },
                { ...aSlowPath, tag: crossLayerTrap.slowNet + ' · 参考路径', color: '#10b981', role: 'slow' }
              ]
            : null
      };
    }
  } else if (tBranchNets.length > 0 && afterProject) {
    // Pick T-branch net with the LARGEST pre-tuning arm asymmetry (ZERO hardcoded 'A0'!)
    const tb = [...tBranchNets].sort(
      (a, b) => (b.tBranchInfo?.asymmetryDelayPs || 0) - (a.tBranchInfo?.asymmetryDelayPs || 0)
    )[0];
    const tbAfter = (cur.nets || []).find((n) => n.netName === tb.netName);
    const sinks = tb.sinkPaths || [];
    const tbBudget = budgets.tBranchAsymMaxPs ?? 5;
    const afterAsym = cur.summary?.tBranchWorstAsymPs ?? 0;
    if (sinks.length >= 2) {
      const sortedSinks = [...sinks].sort((a, b) => a.delayPs - b.delayPs);
      const s0 = sortedSinks[0].designator;
      const s1 = sortedSinks[sortedSinks.length - 1].designator;
      const b0 = traceSignalPulsePath(project, tb, s0);
      const b1 = traceSignalPulsePath(project, tb, s1);
      const a0 = traceSignalPulsePath(afterProject, tbAfter, s0);
      const a1 = traceSignalPulsePath(afterProject, tbAfter, s1);
      if (b0 && b1 && a0 && a1) {
        spotlight = {
          kind: 'T_BRANCH_ARMS',
          defaultSpotlightOn: false,
          title: tb.netName + ' T 分支两臂（→' + s0 + ' vs →' + s1 + '）',
          nets: [tb.netName],
          groupContext: {
            groupName: 'T-Branch',
            groupAfterWorstSkewPs: r2(afterAsym),
            groupBudgetPs: tbBudget,
            groupStillViolating: afterAsym > tbBudget
          },
          beforePaths: [
            { ...b0, tag: tb.netName + '→' + s0 + '（短臂）', color: '#22d3ee', role: 'fast' },
            { ...b1, tag: tb.netName + '→' + s1 + '（长臂）', color: '#fb923c', role: 'slow' }
          ],
          afterPaths: [
            { ...a0, tag: tb.netName + '→' + s0 + '（已补偿）', color: '#22d3ee', role: 'fast' },
            { ...a1, tag: tb.netName + '→' + s1 + '（参考臂）', color: '#10b981', role: 'slow' }
          ]
        };
      }
    }
  } else if ((beforeAnalysis.byteLanes || []).length > 0 && afterProject) {
    // Pick the byte lane with the worst initial DQ-to-DQS skew
    const bl = [...beforeAnalysis.byteLanes].sort((a, b) => b.worstDqToDqsSkewPs - a.worstDqToDqsSkewPs)[0];
    const afterBl = (cur.byteLanes || []).find((x) => x.laneKey === bl.laneKey);
    const afterLaneSkew = r2(afterBl?.worstDqToDqsSkewPs ?? cur.summary?.byteLaneWorstSkewPs ?? 0);
    const laneBudget = budgets.byteLaneDqToDqsMaxPs ?? 15;
    const laneNets = (beforeAnalysis.nets || []).filter((n) => n.laneKey === bl.laneKey);
    const sorted = [...laneNets].sort((a, b) => a.effectiveFlightTimePs - b.effectiveFlightTimePs);
    const fastB = sorted[0];
    const slowB = sorted[sorted.length - 1];
    if (fastB && slowB && fastB.netName !== slowB.netName) {
      const fastA = (cur.nets || []).find((n) => n.netName === fastB.netName);
      const slowA = (cur.nets || []).find((n) => n.netName === slowB.netName);
      const b0 = traceSignalPulsePath(project, fastB);
      const b1 = traceSignalPulsePath(project, slowB);
      const a0 = traceSignalPulsePath(afterProject, fastA);
      const a1 = traceSignalPulsePath(afterProject, slowA);
      if (b0 && b1 && a0 && a1) {
        spotlight = {
          kind: 'NET_PAIR',
          defaultSpotlightOn: false,
          title: fastB.netName + ' vs ' + slowB.netName + '（' + bl.laneKey + ' 极值对比）',
          nets: [fastB.netName, slowB.netName],
          groupContext: {
            groupName: bl.laneKey,
            groupAfterWorstSkewPs: afterLaneSkew,
            groupBudgetPs: laneBudget,
            groupStillViolating: afterLaneSkew > laneBudget
          },
          beforePaths: [
            { ...b0, tag: fastB.netName + '（最快）', color: '#22d3ee', role: 'fast' },
            { ...b1, tag: slowB.netName + '（最慢）', color: '#fb923c', role: 'slow' }
          ],
          afterPaths: [
            { ...a0, tag: fastB.netName + '（优化后）', color: '#22d3ee', role: 'fast' },
            { ...a1, tag: slowB.netName + '（优化后）', color: '#10b981', role: 'slow' }
          ]
        };
      }
    }
  }

  const channels = [];
  for (const bSim of beforeAnalysis.channelSimulations || []) {
    const aSim = afterAnalysis
      ? (afterAnalysis.channelSimulations || []).find(
          (s) => s.netName === bSim.netName && s.targetDesignator === bSim.targetDesignator
        ) || null
      : null;
    channels.push({
      label: bSim.label,
      netName: bSim.netName,
      targetDesignator: bSim.targetDesignator,
      topologyType: bSim.topologyType,
      seriesResistorDesignator: bSim.seriesResistorDesignator || null,
      currentSeriesOhm: bSim.currentSeriesOhm,
      recommendedSeriesOhm: bSim.recommendedSeriesOhm,
      terminationSweep: bSim.terminationSweep || [],
      beforeEye: bSim.eye || null,
      afterEye: aSim?.eye || null
    });
  }

  const outline = project?.boardOutlines?.[0]?.ring
    ? project.boardOutlines[0].ring.map((p) => [r1(p.x), r1(p.y)])
    : [];
  const pours = (project?.pours || [])
    .filter((p) => p.polygon?.outer?.length >= 3)
    .map((p) => ({
      l: p.layerId,
      n: p.netName || '',
      pts: p.polygon.outer.map((pt) => [r1(pt.x), r1(pt.y)])
    }));
  const keepouts = (project?.keepouts || [])
    .filter((k) => k.polygon?.outer?.length >= 3)
    .map((k) => ({
      l: k.layerId,
      pts: k.polygon.outer.map((pt) => [r1(pt.x), r1(pt.y)])
    }));
  const splitSpans = [];
  for (const sc of cur.splitCrossingNets || []) {
    for (const sp of sc.splitSpans || []) {
      splitSpans.push({
        n: sc.netName,
        x1: r1(sp.startX),
        y1: r1(sp.startY),
        x2: r1(sp.endX),
        y2: r1(sp.endY),
        lenMm: r2(sp.lengthMm)
      });
    }
  }

  let meanderBBox = null;
  if (afterProject && tunePlan?.addArcs?.length > 0) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const a of tunePlan.addArcs) {
      for (const p of sampleDotArc(a, 4)) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (Number.isFinite(minX)) {
      meanderBBox = { minX: r1(minX), maxX: r1(maxX), minY: r1(minY), maxY: r1(maxY) };
    }
  }

  // Tighter content bbox around DDR copper so small boards don't leave huge blank canvas margins
  let ddrBBox = null;
  const activeProj = afterProject || project;
  if (activeProj) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const ex = (x, y) => {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    };
    for (const t of activeProj.tracks || []) if (ddrNetSet.has(t.netName)) { ex(t.startX, t.startY); ex(t.endX, t.endY); }
    for (const a of activeProj.arcs || []) if (ddrNetSet.has(a.netName)) for (const p of sampleDotArc(a, 4)) ex(p.x, p.y);
    for (const p of activeProj.pads || []) if (ddrNetSet.has(p.netName)) ex(p.x, p.y);
    if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
      const padX = Math.max(90, (maxX - minX) * 0.14);
      const padY = Math.max(80, (maxY - minY) * 0.18);
      ddrBBox = { minX: r1(minX - padX), maxX: r1(maxX + padX), minY: r1(minY - padY), maxY: r1(maxY + padY) };
    }
  }

  const nativeClassified = classifyCaseNativeVerify(headlessVerify, verdicts?.nativeVerify || 'SKIPPED');
  const formatClassified = classifyFormatCheck(formatCheck);
  const resolvedVerdicts = verdicts || {
    timingBefore: beforeAnalysis.summary.status,
    timingAfter: cur.summary.status,
    tuningOutcome: afterAnalysis
      ? cur.summary.status === 'PASS'
        ? 'CONVERGED_JEDEC_PASS'
        : 'PARTIAL_RESIDUAL_VIOLATIONS'
      : 'ANALYZE_ONLY',
    primitiveIntegrity: writeResult ? (writeResult.integrityGuard?.verified ? 'PASS' : 'FAIL') : 'READ_ONLY',
    nativeVerify: headlessVerify ? headlessVerify.status : 'SKIPPED'
  };
  const inconclusiveViolation = (cur.violations || []).find((v) =>
    /INCONCLUSIVE|MISSING|NO_DDR|DQS|CK|REFERENCE/i.test(String(v.code || v.message || ''))
  );
  const timingMetrics = [];
  if (applicability.byteLane) {
    timingMetrics.push({ name: '字节组 DQ↔DQS', actualPs: cur.summary.byteLaneWorstSkewPs, limitPs: budgets.byteLaneDqToDqsMaxPs });
  }
  if (applicability.intraPair) {
    timingMetrics.push({ name: '差分对内偏斜', actualPs: cur.summary.intraPairWorstSkewPs, limitPs: budgets.intraPairMaxPs });
  }
  if (applicability.addrCmd) {
    timingMetrics.push({ name: '地址相对 CK', actualPs: cur.summary.addrCmdWorstSkewPs, limitPs: budgets.addrCmdToCkMaxPs });
  }
  if (applicability.tBranch) {
    timingMetrics.push({ name: 'T 分支两臂时差', actualPs: cur.summary.tBranchWorstAsymPs, limitPs: budgets.tBranchAsymMaxPs });
  }
  const timingClassified = classifyTimingStatus(
    { status: resolvedVerdicts.timingAfter },
    {
      detailStatus: cur.summary.status,
      metrics: timingMetrics,
      splitCrossingNetCount: cur.summary.splitCrossingNetCount ?? 0,
      errorCount: cur.summary.errorCount ?? 0,
      disconnectedNetCount: cur.summary.disconnectedNetCount ?? 0,
      reason: inconclusiveViolation?.message || null
    }
  );

  return {
    meta: {
      toolVersion: 'v1.2.1',
      generatedAt,
      projectName: beforeAnalysis.projectName,
      hasTuning: Boolean(afterAnalysis),
      profile: beforeAnalysis.profile,
      stackup: {
        name: beforeAnalysis.stackup?.name || 'Unknown',
        source: beforeAnalysis.stackup?.source || 'UNKNOWN',
        totalThicknessMm: r2(beforeAnalysis.stackup?.totalThicknessMm || 1.6),
        layers: stackupLayers
      }
    },
    applicability,
    crossLayerTrap,
    spotlight,
    verdicts: resolvedVerdicts,
    timingClassified,
    formatClassified,
    nativeClassified,
    beforeSummary: beforeAnalysis.summary,
    afterSummary: cur.summary,
    tuningSummary: tunePlan?.summary || null,
    integrityGuard: writeResult?.integrityGuard || null,
    appliedSchPatches: writeResult?.appliedSchPatches || [],
    blockedReports: (tunePlan?.blockedReports || []).map((b) => ({
      netName: b.netName,
      requestedDelayPs: r2(b.requestedDelayPs),
      achievedDelayPs: r2(b.achievedDelayPs),
      unresolvedDelayPs: r2(b.unresolvedDelayPs),
      causes: [...new Set((b.blockingCauses || []).map((c) => c.reason))],
      remediation: b.remediation
    })),
    formatCheck: formatCheck || null,
    sensitivity: sensitivity || null,
    headlessVerify: headlessVerify
      ? {
          status: headlessVerify.status,
          ok: headlessVerify.ok,
          drcState: headlessVerify.drcState ?? null,
          drcCount: headlessVerify.drcCount ?? null,
          ratlineCount: headlessVerify.ratlineCount ?? null,
          pourCount: headlessVerify.pourCount ?? null,
          rebuiltPouredCount: headlessVerify.rebuiltPouredCount ?? null,
          verifiedAt: headlessVerify.verifiedAt ?? null,
          reason: headlessVerify.reason ?? null
        }
      : null,
    violations: cur.violations || [],
    nets,
    channels,
    pcb: {
      bbox: project?.boardBBox || { minX: 0, minY: -2000, maxX: 3000, maxY: 0 },
      ddrBBox,
      meanderBBox,
      outline,
      pours,
      keepouts,
      splitSpans,
      deletedLineIds,
      before: buildCompactGeometry(project, ddrNetSet),
      after: afterProject ? buildCompactGeometry(afterProject, ddrNetSet) : null
    }
  };
}

export function generateHtmlReport(payload, outHtmlPath = null) {
  const data = buildReportData(payload);
  const html = renderReportHtml(data);
  if (outHtmlPath) {
    fs.writeFileSync(outHtmlPath, html, 'utf8');
  }
  return html;
}

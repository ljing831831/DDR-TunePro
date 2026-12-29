/**
 * Collision-aware continuous C1-tangent-arc serpentine meander synthesizer & DDR timing tuner.
 *
 * Key engineering guarantees:
 * 1. Exact C1 tangent continuity at every LINE <-> ARC and ARC <-> ARC transition.
 * 2. Smooth coverage from sub-picosecond micro-phase bumps (shallow 4-arc wave, Newton-solved
 *    to <0.001 mil) up to large byte-lane equalizations (multi-lobe rounded-U trombone).
 * 3. Enforces >= 3W edge-to-edge leg spacing (R >= 2W) to eliminate meander self-coupling speedup.
 * 4. Full 2D obstacle clearance verification against pads, vias, other-net tracks/arcs (including
 *    previously tuned nets in the same session), keepout regions, board outline, and reference plane.
 * 5. Never emits DRC-violating copper: when corridors are blocked, reports exact deficit & obstacle.
 */

import {
  MIL_TO_MM,
  MM_TO_MIL,
  RAD_TO_DEG,
  arcToSegments,
  pointInComplexPolygon,
  pointInPolygon,
  pointToSegmentDist,
  round4,
  segmentToOrientedRectDist,
  segmentToSegmentDist
} from './primitives.mjs';

/**
 * Solve shallow tangent-arc bump angle alpha in (0, pi/2] such that:
 *   4 * R * (alpha - sin(alpha)) = targetDeltaMil
 */
export function solveShallowBumpAngle(targetDeltaMil, radiusMil) {
  const maxDelta = (2 * Math.PI - 4) * radiusMil;
  if (targetDeltaMil <= 1e-6) return 0;
  if (targetDeltaMil >= maxDelta) return Math.PI / 2;

  // Initial guess from Taylor expansion: alpha - sin(alpha) ≈ alpha^3 / 6
  const rhs = targetDeltaMil / (4 * radiusMil);
  let alpha = Math.min(Math.PI / 2, Math.cbrt(6 * rhs));
  for (let i = 0; i < 12; i++) {
    const f = alpha - Math.sin(alpha) - rhs;
    const df = 1 - Math.cos(alpha);
    if (Math.abs(f) < 1e-10 || df < 1e-12) break;
    alpha = Math.max(1e-4, Math.min(Math.PI / 2, alpha - f / df));
  }
  return alpha;
}

/**
 * Generate a shallow 4-arc C1-tangent wave bump starting at P0 along unit tangent u,
 * protruding toward side s (+1 left normal, -1 right normal) by angle alpha in (0, pi/2].
 * Footprint along u: 4 * R * sin(alpha).
 * Exact added path length: 4 * R * (alpha - sin(alpha)).
 */
export function buildShallowArcBump(p0, u, n, side, radiusMil, alphaRad, layerId, netName, widthMil) {
  const s = side >= 0 ? 1 : -1;
  const sinA = Math.sin(alphaRad);
  const cosA = Math.cos(alphaRad);
  const deg = alphaRad * RAD_TO_DEG;

  const pt = (along, lat) => ({
    x: p0.x + along * u.x + lat * s * n.x,
    y: p0.y + along * u.y + lat * s * n.y
  });

  const q0 = pt(0, 0);
  const q1 = pt(radiusMil * sinA, radiusMil * (1 - cosA));
  const q2 = pt(2 * radiusMil * sinA, 2 * radiusMil * (1 - cosA));
  const q3 = pt(3 * radiusMil * sinA, radiusMil * (1 - cosA));
  const q4 = pt(4 * radiusMil * sinA, 0);

  // Arc 1: q0 -> q1, curves toward +s*n => sweep = +s * deg
  // Arc 2: q1 -> q2, curves back to +u => sweep = -s * deg
  // Arc 3: q2 -> q3, curves toward -s*n => sweep = -s * deg
  // Arc 4: q3 -> q4, curves back to +u => sweep = +s * deg
  const arcs = [
    { layerId, netName, startX: q0.x, startY: q0.y, endX: q1.x, endY: q1.y, angle: s * deg, width: widthMil },
    { layerId, netName, startX: q1.x, startY: q1.y, endX: q2.x, endY: q2.y, angle: -s * deg, width: widthMil },
    { layerId, netName, startX: q2.x, startY: q2.y, endX: q3.x, endY: q3.y, angle: -s * deg, width: widthMil },
    { layerId, netName, startX: q3.x, startY: q3.y, endX: q4.x, endY: q4.y, angle: s * deg, width: widthMil }
  ];

  return {
    lines: [],
    arcs,
    endPoint: q4,
    footprintMil: 4 * radiusMil * sinA,
    addedLengthMil: 4 * radiusMil * (alphaRad - sinA),
    peakAmplitudeMil: 2 * radiusMil * (1 - cosA)
  };
}

/**
 * Generate a single rounded-U continuous tangent-arc meander lobe starting at P0 along u,
 * protruding on side s (+1 / -1), with radius R and straight leg height h >= 0.
 * Footprint along u: 4 * R.
 * Exact added path length: (2*pi - 4) * R + 2 * h.
 * Edge-to-edge leg clearance: 2 * R - W (so R >= 2W ensures >= 3W anti-self-coupling spacing!).
 */
export function buildRoundedULobe(p0, u, n, side, radiusMil, legHeightMil, layerId, netName, widthMil) {
  const s = side >= 0 ? 1 : -1;
  const h = Math.max(0, legHeightMil);
  const R = radiusMil;

  const pt = (along, lat) => ({
    x: p0.x + along * u.x + lat * s * n.x,
    y: p0.y + along * u.y + lat * s * n.y
  });

  const q0 = pt(0, 0);
  const q1 = pt(R, R);
  const q2 = pt(R, R + h);
  const q3 = pt(3 * R, R + h);
  const q4 = pt(3 * R, R);
  const q5 = pt(4 * R, 0);

  const lines = [];
  const arcs = [
    // Entry 90 deg bend: tangent +u -> +s*n
    { layerId, netName, startX: q0.x, startY: q0.y, endX: q1.x, endY: q1.y, angle: s * 90, width: widthMil },
    // 180 deg U-cap: tangent +s*n -> -s*n
    { layerId, netName, startX: q2.x, startY: q2.y, endX: q3.x, endY: q3.y, angle: -s * 180, width: widthMil },
    // Exit 90 deg bend: tangent -s*n -> +u
    { layerId, netName, startX: q4.x, startY: q4.y, endX: q5.x, endY: q5.y, angle: s * 90, width: widthMil }
  ];

  if (h > 0.05) {
    lines.push(
      { layerId, netName, startX: q1.x, startY: q1.y, endX: q2.x, endY: q2.y, width: widthMil },
      { layerId, netName, startX: q3.x, startY: q3.y, endX: q4.x, endY: q4.y, width: widthMil }
    );
  }

  return {
    lines,
    arcs,
    endPoint: q5,
    footprintMil: 4 * R,
    addedLengthMil: (2 * Math.PI - 4) * R + 2 * h,
    peakAmplitudeMil: 2 * R + h
  };
}

/**
 * Build a complete replacement primitive set (lines + arcs) for a straight segment
 * with an inserted meander of exact added length `targetDeltaMil`.
 */
export function synthesizeMeanderOnSegment(seg, targetDeltaMil, cfg) {
  const {
    radiusMil,
    sideMode = 'POS', // 'POS' (+1), 'NEG' (-1), 'ALT_POS' (+1,-1,...), 'ALT_NEG' (-1,+1,...)
    numLobes = 1,
    startOffsetFrac = 0.5, // Center of meander along segment
    endMarginMil = 12
  } = cfg;

  const dx = seg.endX - seg.startX;
  const dy = seg.endY - seg.startY;
  const segLen = Math.hypot(dx, dy);
  const usableLen = segLen - 2 * endMarginMil;
  if (usableLen < 4 * radiusMil * 0.25) return null;

  const u = { x: dx / segLen, y: dy / segLen };
  const n = { x: -u.y, y: u.x };
  const minOneFullLobeDelta = (2 * Math.PI - 4) * radiusMil;

  const lines = [];
  const arcs = [];
  let totalAdded = 0;
  let maxAmp = 0;
  let footprint = 0;
  let meanderStartAlong = 0;

  if (numLobes === 1 && targetDeltaMil < minOneFullLobeDelta) {
    const alpha = solveShallowBumpAngle(targetDeltaMil, radiusMil);
    footprint = 4 * radiusMil * Math.sin(alpha);
    if (footprint > usableLen) return null;
    meanderStartAlong = endMarginMil + (usableLen - footprint) * startOffsetFrac;
    const pStart = { x: seg.startX + meanderStartAlong * u.x, y: seg.startY + meanderStartAlong * u.y };
    const side = sideMode === 'NEG' || sideMode === 'ALT_NEG' ? -1 : 1;
    const bump = buildShallowArcBump(pStart, u, n, side, radiusMil, alpha, seg.layerId, seg.netName, seg.width);

    if (meanderStartAlong > 0.05) {
      lines.push({
        layerId: seg.layerId,
        netName: seg.netName,
        startX: seg.startX,
        startY: seg.startY,
        endX: pStart.x,
        endY: pStart.y,
        width: seg.width
      });
    }
    arcs.push(...bump.arcs);
    if (segLen - (meanderStartAlong + footprint) > 0.05) {
      lines.push({
        layerId: seg.layerId,
        netName: seg.netName,
        startX: bump.endPoint.x,
        startY: bump.endPoint.y,
        endX: seg.endX,
        endY: seg.endY,
        width: seg.width
      });
    }
    totalAdded = bump.addedLengthMil;
    maxAmp = bump.peakAmplitudeMil;
  } else {
    // N full rounded-U lobes with inter-lobe gap = 2 * radiusMil (when same side) or 0 (when alternating side)
    const isAlt = sideMode === 'ALT_POS' || sideMode === 'ALT_NEG';
    const gapBetweenLobes = isAlt ? 0 : Math.max(seg.width * 3, 2 * radiusMil);
    footprint = numLobes * 4 * radiusMil + (numLobes - 1) * gapBetweenLobes;
    if (footprint > usableLen) return null;

    const perLobeDelta = targetDeltaMil / numLobes;
    if (perLobeDelta < minOneFullLobeDelta - 1e-6) return null;
    const legH = (perLobeDelta - minOneFullLobeDelta) / 2;

    meanderStartAlong = endMarginMil + (usableLen - footprint) * startOffsetFrac;
    let cursorAlong = meanderStartAlong;
    let cursorPt = { x: seg.startX + cursorAlong * u.x, y: seg.startY + cursorAlong * u.y };

    if (cursorAlong > 0.05) {
      lines.push({
        layerId: seg.layerId,
        netName: seg.netName,
        startX: seg.startX,
        startY: seg.startY,
        endX: cursorPt.x,
        endY: cursorPt.y,
        width: seg.width
      });
    }

    const baseSide = sideMode === 'NEG' || sideMode === 'ALT_NEG' ? -1 : 1;
    for (let k = 0; k < numLobes; k++) {
      const s = isAlt ? (k % 2 === 0 ? baseSide : -baseSide) : baseSide;
      const lobe = buildRoundedULobe(cursorPt, u, n, s, radiusMil, legH, seg.layerId, seg.netName, seg.width);
      lines.push(...lobe.lines);
      arcs.push(...lobe.arcs);
      totalAdded += lobe.addedLengthMil;
      maxAmp = Math.max(maxAmp, lobe.peakAmplitudeMil);
      cursorPt = lobe.endPoint;
      cursorAlong += lobe.footprintMil;

      if (k < numLobes - 1 && gapBetweenLobes > 0.05) {
        const nextAlong = cursorAlong + gapBetweenLobes;
        const nextPt = { x: seg.startX + nextAlong * u.x, y: seg.startY + nextAlong * u.y };
        lines.push({
          layerId: seg.layerId,
          netName: seg.netName,
          startX: cursorPt.x,
          startY: cursorPt.y,
          endX: nextPt.x,
          endY: nextPt.y,
          width: seg.width
        });
        cursorPt = nextPt;
        cursorAlong = nextAlong;
      }
    }

    if (segLen - cursorAlong > 0.05) {
      lines.push({
        layerId: seg.layerId,
        netName: seg.netName,
        startX: cursorPt.x,
        startY: cursorPt.y,
        endX: seg.endX,
        endY: seg.endY,
        width: seg.width
      });
    }
  }

  return {
    lines,
    arcs,
    addedLengthMil: totalAdded,
    peakAmplitudeMil: maxAmp,
    footprintMil: footprint,
    sideMode,
    numLobes,
    radiusMil
  };
}

/**
 * Spatial obstacle container dynamically updated as nets are tuned.
 */
class ObstacleChecker {
  constructor(project, stackup, planeIndex, clearanceMil) {
    this.project = project;
    this.stackup = stackup;
    this.planeIndex = planeIndex;
    this.clearanceMil = clearanceMil;
    this.boardOutline = project.boardOutlines[0]?.ring || null;
    this.boardBBox = project.boardBBox;
    this.boardMarginMil = 12;

    // Live tracks/arcs per layer keyed by id so replaced segments can be removed & new ones added
    this.tracksById = new Map();
    this.arcsById = new Map();
    for (const t of project.tracks) this.tracksById.set(t.id, t);
    for (const a of project.arcs) this.arcsById.set(a.id, a);
  }

  applyReplacement(deletedLineIds, addedLines, addedArcs) {
    for (const id of deletedLineIds) this.tracksById.delete(id);
    let idx = 0;
    for (const l of addedLines) this.tracksById.set(`__new_l_${Date.now()}_${idx++}`, l);
    for (const a of addedArcs) this.arcsById.set(`__new_a_${Date.now()}_${idx++}`, a);
  }

  /**
   * Validate that candidate lines + arcs for `netName` have zero DRC collisions with:
   * - board outline
   * - keepout REGIONs
   * - other-net pads, vias, tracks, arcs
   * - reference plane splits (do not protrude over a missing reference plane)
   */
  checkCandidate(netName, layerId, candidateLines, candidateArcs, ignoreLineId = null) {
    const linearSegs = [];
    for (const l of candidateLines) {
      linearSegs.push({ x1: l.startX, y1: l.startY, x2: l.endX, y2: l.endY, width: l.width });
    }
    for (const a of candidateArcs) {
      for (const s of arcToSegments(a, 5)) linearSegs.push(s);
    }

    const halfW = (candidateLines[0]?.width || candidateArcs[0]?.width || 5) / 2;
    const minClr = this.clearanceMil;
    const layerInfo = this.stackup.getLayer(layerId);
    const refLayers = layerInfo?.refLayers || [15, 18];

    // Quick bbox of candidate
    let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
    for (const s of linearSegs) {
      cMinX = Math.min(cMinX, s.x1, s.x2);
      cMinY = Math.min(cMinY, s.y1, s.y2);
      cMaxX = Math.max(cMaxX, s.x1, s.x2);
      cMaxY = Math.max(cMaxY, s.y1, s.y2);
    }
    const padBuf = halfW + minClr + 30;

    // 1. Board outline containment + edge margin
    if (this.boardOutline) {
      for (const s of linearSegs) {
        const mx = (s.x1 + s.x2) / 2;
        const my = (s.y1 + s.y2) / 2;
        if (!pointInPolygon(s.x1, s.y1, this.boardOutline) || !pointInPolygon(mx, my, this.boardOutline) || !pointInPolygon(s.x2, s.y2, this.boardOutline)) {
          return { ok: false, reason: 'BOARD_OUTLINE_EXIT', detail: { x: round4(mx), y: round4(my) } };
        }
        for (let i = 0; i < this.boardOutline.length; i++) {
          const p1 = this.boardOutline[i];
          const p2 = this.boardOutline[(i + 1) % this.boardOutline.length];
          const d = segmentToSegmentDist(s.x1, s.y1, s.x2, s.y2, p1.x, p1.y, p2.x, p2.y);
          if (d < this.boardMarginMil + halfW) {
            return { ok: false, reason: 'BOARD_EDGE_CLEARANCE', detail: { clearanceMil: round4(d - halfW) } };
          }
        }
      }
    }

    // 2. Keepout regions on this layer
    for (const ko of this.project.keepouts) {
      if (ko.layerId !== layerId && ko.layerId !== 12) continue;
      if (!ko.polygon) continue;
      const blocksTrack =
        ko.prohibitType.length === 0 || ko.prohibitType.includes('TRACK') || ko.prohibitType.includes('ALL');
      if (!blocksTrack) continue;
      for (const s of linearSegs) {
        const mx = (s.x1 + s.x2) / 2;
        const my = (s.y1 + s.y2) / 2;
        if (pointInComplexPolygon(mx, my, ko.polygon) || pointInComplexPolygon(s.x1, s.y1, ko.polygon)) {
          return { ok: false, reason: 'KEEPOUT_COLLISION', detail: { keepoutId: ko.id, x: round4(mx), y: round4(my) } };
        }
      }
    }

    // 3. Other-net pads on same layer or multi-layer (12)
    for (const pad of this.project.pads) {
      if (pad.netName === netName) continue;
      if (pad.layerId !== layerId && pad.layerId !== 12) continue;
      if (pad.x < cMinX - padBuf || pad.x > cMaxX + padBuf || pad.y < cMinY - padBuf || pad.y > cMaxY + padBuf) continue;
      const req = halfW + minClr;
      for (const s of linearSegs) {
        const d = segmentToOrientedRectDist(s.x1, s.y1, s.x2, s.y2, pad.x, pad.y, pad.width, pad.height, pad.angle);
        if (d < req) {
          return {
            ok: false,
            reason: 'PAD_COLLISION',
            detail: { obstacleNet: pad.netName, designator: pad.designator, padNum: pad.num, x: round4(pad.x), y: round4(pad.y), gapMil: round4(d - halfW) }
          };
        }
      }
    }

    // 4. Other-net vias (through-hole vias span all layers)
    for (const via of this.project.vias) {
      if (via.netName === netName) continue;
      if (via.centerX < cMinX - padBuf || via.centerX > cMaxX + padBuf || via.centerY < cMinY - padBuf || via.centerY > cMaxY + padBuf) continue;
      const req = via.viaDiameter / 2 + halfW + minClr;
      for (const s of linearSegs) {
        const d = pointToSegmentDist(via.centerX, via.centerY, s.x1, s.y1, s.x2, s.y2);
        if (d < req) {
          return {
            ok: false,
            reason: 'VIA_COLLISION',
            detail: { obstacleNet: via.netName, x: round4(via.centerX), y: round4(via.centerY), gapMil: round4(d - via.viaDiameter / 2 - halfW) }
          };
        }
      }
    }

    // 5. Other-net tracks (and non-replaced segments of same net to avoid self-crossing)
    for (const [tid, tr] of this.tracksById) {
      if (tid === ignoreLineId) continue;
      if (tr.layerId !== layerId) continue;
      const tMinX = Math.min(tr.startX, tr.endX);
      const tMaxX = Math.max(tr.startX, tr.endX);
      const tMinY = Math.min(tr.startY, tr.endY);
      const tMaxY = Math.max(tr.startY, tr.endY);
      if (tMaxX < cMinX - padBuf || tMinX > cMaxX + padBuf || tMaxY < cMinY - padBuf || tMinY > cMaxY + padBuf) continue;

      const sameNet = tr.netName === netName;
      const req = tr.width / 2 + halfW + (sameNet ? Math.max(minClr, tr.width * 1.5) : minClr);

      for (let idx = 0; idx < linearSegs.length; idx++) {
        const s = linearSegs[idx];
        // Skip direct endpoint touch on same net (first/last segment connecting to neighbor track)
        if (sameNet) {
          const touchesEnd =
            Math.hypot(s.x1 - tr.startX, s.y1 - tr.startY) < 1.5 ||
            Math.hypot(s.x1 - tr.endX, s.y1 - tr.endY) < 1.5 ||
            Math.hypot(s.x2 - tr.startX, s.y2 - tr.startY) < 1.5 ||
            Math.hypot(s.x2 - tr.endX, s.y2 - tr.endY) < 1.5;
          if (touchesEnd) continue;
        }
        const d = segmentToSegmentDist(s.x1, s.y1, s.x2, s.y2, tr.startX, tr.startY, tr.endX, tr.endY);
        if (d < req) {
          return {
            ok: false,
            reason: sameNet ? 'SELF_TRACK_COLLISION' : 'TRACK_COLLISION',
            detail: { obstacleNet: tr.netName, gapMil: round4(d - tr.width / 2 - halfW) }
          };
        }
      }
    }

    // 6. Other-net arcs on same layer
    for (const arc of this.arcsById.values()) {
      if (arc.layerId !== layerId) continue;
      if (arc.netName === netName) continue;
      const aSegs = arcToSegments(arc, 6);
      const req = arc.width / 2 + halfW + minClr;
      for (const s of linearSegs) {
        for (const as of aSegs) {
          const d = segmentToSegmentDist(s.x1, s.y1, s.x2, s.y2, as.x1, as.y1, as.x2, as.y2);
          if (d < req) {
            return {
              ok: false,
              reason: 'ARC_COLLISION',
              detail: { obstacleNet: arc.netName, gapMil: round4(d - arc.width / 2 - halfW) }
            };
          }
        }
      }
    }

    // 7. Reference plane continuity guard for added meander excursions
    const hasAnyRefPlane = refLayers.some((rl) => (this.planeIndex.planePolysByLayer.get(rl) || []).length > 0);
    if (hasAnyRefPlane) {
      for (const a of candidateArcs) {
        const pts = arcToSegments(a, 10);
        for (const p of pts) {
          const mx = (p.x1 + p.x2) / 2;
          const my = (p.y1 + p.y2) / 2;
          let covered = false;
          for (const rl of refLayers) {
            const polys = this.planeIndex.planePolysByLayer.get(rl) || [];
            const kos = this.planeIndex.keepoutsByLayer.get(rl) || [];
            if (
              polys.some((pl) => pointInComplexPolygon(mx, my, pl)) &&
              !kos.some((ko) => ko.polygon && pointInComplexPolygon(mx, my, ko.polygon))
            ) {
              covered = true;
              break;
            }
          }
          if (!covered) {
            return { ok: false, reason: 'REF_PLANE_SPLIT_EXCURSION', detail: { x: round4(mx), y: round4(my), refLayers } };
          }
        }
      }
    }

    return { ok: true };
  }
}

/**
 * Plan and synthesize collision-free continuous tangent-arc meanders across all DDR groups
 * to bring intra-pair, byte-lane, T-branch, and ADDR/CMD flight-times within JEDEC budgets.
 */
export function planDdrTuning(project, analysis, options = {}) {
  const {
    targetMarginRatio = 0.35, // Aim well inside JEDEC budget (default target <= 35% of max skew)
    clearanceMarginMil = 1.5, // Extra safety buffer above board DRC clearance
    maxAmplitudeMil = 180,
    applyTerminationPatch = true
  } = options;

  const { netReports, stackup, planeIndex, diffGroups } = analysis._internal;
  const profile = analysis.profile;
  const baseClearance = Math.max(5.0, project.designRules.minClearanceMil || 5.0) + clearanceMarginMil;
  const checker = new ObstacleChecker(project, stackup, planeIndex, baseClearance);

  const tuningTasks = []; // { netName, neededDelayPs, reason, restrictTrackIds? }
  const blockedReports = [];

  // ---- Step 1: Intra-pair differential skew (bring shorter leg up to longer leg) ----
  const plannedAddedDelayPs = new Map();
  const getProjectedDelay = (netName) =>
    (netReports.get(netName)?.effectiveFlightTimePs || 0) + (plannedAddedDelayPs.get(netName) || 0);

  // Helper: extract trunk track IDs strictly upstream of a T-branch junctionNodeId
  const getTrunkTrackIds = (nr) => {
    if (!nr?.tBranchInfo) return undefined;
    const topo = nr._topology;
    const lcaNode = nr.tBranchInfo.junctionNodeId;
    const refPath = topo.sinkPaths[0];
    if (!refPath) return undefined;
    const lcaPos = refPath.pathNodes.indexOf(lcaNode);
    const trunkIds = new Set();
    for (let k = 0; k < lcaPos; k++) {
      const pe = refPath.pathEdges[k];
      if (pe?.edge?.kind === 'LINE') trunkIds.add(pe.edge.id);
    }
    return trunkIds.size > 0 ? trunkIds : undefined;
  };

  for (const [pairName, pair] of diffGroups) {
    if (!pair.P || !pair.N) continue;
    const nrP = netReports.get(pair.P);
    // Defer byte-lane DQS_DIFF pairs to Step 3b so intra-pair alignment + lane centering execute in ONE clean pass
    if (nrP?.role === 'DQS_DIFF') continue;
    const dP = getProjectedDelay(pair.P);
    const dN = getProjectedDelay(pair.N);
    const diff = Math.abs(dP - dN);
    if (diff > profile.budgetsPs.intraPairMaxPs * targetMarginRatio) {
      const shorter = dP < dN ? pair.P : pair.N;
      const shorterNr = netReports.get(shorter);
      tuningTasks.push({
        netName: shorter,
        neededDelayPs: diff,
        priority: 1,
        reason: `Intra-pair phase alignment (${pairName})`,
        restrictTrackIds: getTrunkTrackIds(shorterNr)
      });
      plannedAddedDelayPs.set(shorter, (plannedAddedDelayPs.get(shorter) || 0) + diff);
    }
  }

  // ---- Step 2: T-Branch symmetry balancing (tune shorter branch downstream of junction) ----
  for (const nr of netReports.values()) {
    if (!nr.tBranchInfo || nr.tBranchInfo.asymmetryDelayPs <= profile.budgetsPs.tBranchAsymMaxPs * targetMarginRatio) {
      continue;
    }
    const topo = nr._topology;
    const lcaNode = nr.tBranchInfo.junctionNodeId;
    if (topo.sinkPaths.length >= 2) {
      const shorterSink = topo.sinkPaths[0];
      const longerSink = topo.sinkPaths[topo.sinkPaths.length - 1];
      const deltaPs = longerSink.delayPs - shorterSink.delayPs;
      // Extract only track IDs strictly downstream of lcaNode on the shorter branch
      const lcaPos = shorterSink.pathNodes.indexOf(lcaNode);
      const branchTrackIds = new Set();
      if (lcaPos >= 0) {
        for (let k = lcaPos; k < shorterSink.pathEdges.length; k++) {
          const pe = shorterSink.pathEdges[k];
          if (pe.edge && pe.edge.kind === 'LINE') branchTrackIds.add(pe.edge.id);
        }
      }
      if (deltaPs > 0.5 && branchTrackIds.size > 0) {
        tuningTasks.push({
          netName: nr.netName,
          neededDelayPs: deltaPs,
          priority: 2,
          reason: `T-branch symmetry balancing (${shorterSink.designator} -> ${longerSink.designator})`,
          restrictTrackIds: branchTrackIds
        });
      }
    }
  }

  // ---- Step 3: Byte-lane DQ/DM <-> DQS flight-time equalization (with blocked-net minimax protection) ----
  // Schedule DQ/DM nets BEFORE DQS so we know if any DQ/DM is corridor-blocked before moving DQS!
  const deferredDqsLanes = [];
  for (const bl of analysis.byteLanes) {
    const members = bl.nets.map((n) => netReports.get(n)).filter(Boolean);
    if (members.length < 2) continue;
    const dqsMembers = members.filter((m) => m.role === 'DQS_DIFF');
    const dqMembers = members.filter((m) => m.role === 'DQ' || m.role === 'DM');

    const maxDelayPs = Math.max(...members.map((m) => getProjectedDelay(m.netName)));
    const targetTolPs = profile.budgetsPs.byteLaneDqToDqsMaxPs * targetMarginRatio;

    for (const m of dqMembers) {
      const cur = getProjectedDelay(m.netName);
      const deficit = maxDelayPs - cur;
      if (deficit > targetTolPs) {
        tuningTasks.push({
          netName: m.netName,
          neededDelayPs: deficit,
          priority: 3,
          reason: `${bl.laneKey} DQ/DM flight-time equalization (target ${round4(maxDelayPs)} ps)`
        });
        plannedAddedDelayPs.set(m.netName, (plannedAddedDelayPs.get(m.netName) || 0) + deficit);
      }
    }

    if (dqsMembers.length > 0) {
      deferredDqsLanes.push({ bl, dqsMembers, dqMembers, targetTolPs });
    }
  }

  // ---- Step 4: ADDR/CMD vs CK flight-time equalization ----
  if (analysis.addrCmdSummary) {
    const ckNets = [...netReports.values()].filter((n) => n.group === 'CK');
    const addrNets = analysis.addrCmdSummary.nets.map((n) => netReports.get(n)).filter(Boolean);
    const groupNets = [...ckNets, ...addrNets];
    if (groupNets.length >= 2) {
      const maxPs = Math.max(...groupNets.map((n) => getProjectedDelay(n.netName)));
      const tolPs = profile.budgetsPs.addrCmdToCkMaxPs * targetMarginRatio;
      for (const n of groupNets) {
        const deficit = maxPs - getProjectedDelay(n.netName);
        if (deficit > tolPs) {
          // For T-branch nets, restrict equalization to trunk segments upstream of junctionNodeId
          // so T-branch symmetry remains untouched!
          let trunkIds = null;
          if (n.tBranchInfo) {
            const topo = n._topology;
            const lcaNode = n.tBranchInfo.junctionNodeId;
            const refPath = topo.sinkPaths[0];
            if (refPath) {
              const lcaPos = refPath.pathNodes.indexOf(lcaNode);
              trunkIds = new Set();
              for (let k = 0; k < lcaPos; k++) {
                const pe = refPath.pathEdges[k];
                if (pe?.edge?.kind === 'LINE') trunkIds.add(pe.edge.id);
              }
            }
          }
          tuningTasks.push({
            netName: n.netName,
            neededDelayPs: deficit,
            priority: 4,
            reason: `ADDR/CMD-to-CK flight-time matching (target ${round4(maxPs)} ps)`,
            restrictTrackIds: trunkIds && trunkIds.size > 0 ? trunkIds : undefined
          });
          plannedAddedDelayPs.set(n.netName, (plannedAddedDelayPs.get(n.netName) || 0) + deficit);
        }
      }
    }
  }

  // Merge tasks for the same net (unless restricted to a specific branch)
  const mergedTasks = [];
  const taskByNet = new Map();
  for (const t of tuningTasks) {
    if (t.restrictTrackIds) {
      mergedTasks.push(t);
    } else if (taskByNet.has(t.netName)) {
      const ex = taskByNet.get(t.netName);
      ex.neededDelayPs += t.neededDelayPs;
      ex.reason += ` + ${t.reason}`;
    } else {
      const copy = { ...t };
      taskByNet.set(t.netName, copy);
      mergedTasks.push(copy);
    }
  }
  mergedTasks.sort((a, b) => a.priority - b.priority || b.neededDelayPs - a.neededDelayPs);

  // ---- Execute collision-aware continuous tangent-arc synthesis for each task ----
  const deleteLineIds = [];
  const addLines = [];
  const addArcs = [];
  const appliedTunes = [];
  const usedTrackIds = new Set();
  const actualAddedDelayPs = new Map();

  const executeTask = (task) => {
    const nr = netReports.get(task.netName);
    if (!nr) return;

    let candidates = nr._topology.tracks
      .filter((tr) => !tr.locked && !usedTrackIds.has(tr.id) && tr.lengthMil >= 35)
      .sort((a, b) => b.lengthMil - a.lengthMil);
    if (task.restrictTrackIds) {
      candidates = candidates.filter((tr) => task.restrictTrackIds.has(tr.id));
    }

    let remainingPs = task.neededDelayPs;
    const netAppliedSegments = [];
    const failureDiagnostics = [];

    for (const seg of candidates) {
      if (remainingPs <= 0.4) break;
      const tl = stackup.solveTrackPhysics(seg.layerId, seg.width);
      const targetDeltaMm = remainingPs / tl.delayPsPerMm;
      const targetDeltaMil = targetDeltaMm * MM_TO_MIL;

      const minRadius = Math.max(10, seg.width * 2.0);
      const radiusCandidates = [minRadius, minRadius * 1.25, minRadius * 1.5];
      const sideModes = ['POS', 'NEG', 'ALT_POS', 'ALT_NEG'];
      const offsets = [0.5, 0.35, 0.65, 0.2, 0.8];

      let bestSolution = null;
      const fractions = [1.0, 0.75, 0.5, 0.35];
      for (const frac of fractions) {
        if (bestSolution) break;
        const attemptDeltaMil = targetDeltaMil * frac;
        if (attemptDeltaMil < 1.5) continue;

        for (const R of radiusCandidates) {
          if (bestSolution) break;
          const minOneLobe = (2 * Math.PI - 4) * R;
          const maxLobesByLen = Math.max(1, Math.floor((seg.lengthMil - 24) / (4 * R)));
          const idealLobes = Math.max(1, Math.min(maxLobesByLen, Math.ceil(attemptDeltaMil / (minOneLobe + 60))));
          const lobeCounts = [...new Set([idealLobes, Math.min(maxLobesByLen, idealLobes + 1), Math.min(maxLobesByLen, idealLobes + 2), 1])].filter((k) => k >= 1);

          for (const nLobes of lobeCounts) {
            if (bestSolution) break;
            for (const sideMode of sideModes) {
              if (bestSolution) break;
              for (const off of offsets) {
                const synth = synthesizeMeanderOnSegment(seg, attemptDeltaMil, {
                  radiusMil: R,
                  sideMode,
                  numLobes: nLobes,
                  startOffsetFrac: off,
                  endMarginMil: 12
                });
                if (!synth) continue;
                if (synth.peakAmplitudeMil > maxAmplitudeMil) continue;

                const chk = checker.checkCandidate(seg.netName, seg.layerId, synth.lines, synth.arcs, seg.id);
                if (chk.ok) {
                  bestSolution = { seg, synth, tl, achievedPs: (synth.addedLengthMil * MIL_TO_MM) * tl.delayPsPerMm };
                  break;
                } else if (failureDiagnostics.length < 6) {
                  failureDiagnostics.push({
                    trackId: seg.id,
                    layerId: seg.layerId,
                    sideMode,
                    numLobes: nLobes,
                    amplitudeMil: round4(synth.peakAmplitudeMil),
                    ...chk
                  });
                }
              }
            }
          }
        }
      }

      if (bestSolution) {
        usedTrackIds.add(bestSolution.seg.id);
        deleteLineIds.push(bestSolution.seg.id);
        addLines.push(...bestSolution.synth.lines);
        addArcs.push(...bestSolution.synth.arcs);
        checker.applyReplacement([bestSolution.seg.id], bestSolution.synth.lines, bestSolution.synth.arcs);
        remainingPs -= bestSolution.achievedPs;
        actualAddedDelayPs.set(task.netName, (actualAddedDelayPs.get(task.netName) || 0) + bestSolution.achievedPs);
        netAppliedSegments.push({
          replacedTrackId: bestSolution.seg.id,
          layerId: bestSolution.seg.layerId,
          addedLengthMm: round4(bestSolution.synth.addedLengthMil * MIL_TO_MM),
          addedDelayPs: round4(bestSolution.achievedPs),
          numLobes: bestSolution.synth.numLobes,
          radiusMil: round4(bestSolution.synth.radiusMil),
          minSpacingW: round4((2 * bestSolution.synth.radiusMil - bestSolution.seg.width) / bestSolution.seg.width),
          sideMode: bestSolution.synth.sideMode,
          peakAmplitudeMil: round4(bestSolution.synth.peakAmplitudeMil),
          addedArcsCount: bestSolution.synth.arcs.length,
          addedLinesCount: bestSolution.synth.lines.length
        });
      }
    }

    const totalAddedPs = netAppliedSegments.reduce((s, x) => s + x.addedDelayPs, 0);
    if (netAppliedSegments.length > 0) {
      appliedTunes.push({
        netName: task.netName,
        reason: task.reason,
        requestedDelayPs: round4(task.neededDelayPs),
        achievedDelayPs: round4(totalAddedPs),
        residualDeficitPs: round4(Math.max(0, remainingPs)),
        fullySatisfied: remainingPs <= 1.0,
        segments: netAppliedSegments
      });
    }

    if (remainingPs > 2.0) {
      blockedReports.push({
        netName: task.netName,
        reason: task.reason,
        requestedDelayPs: round4(task.neededDelayPs),
        achievedDelayPs: round4(totalAddedPs),
        unresolvedDelayPs: round4(remainingPs),
        candidateSegmentsChecked: candidates.length,
        blockingCauses: failureDiagnostics,
        remediation:
          failureDiagnostics.some((d) => d.reason === 'REF_PLANE_SPLIT_EXCURSION')
            ? 'Adjacent reference plane has a split/cutout along this corridor. Restore continuous GND/PWR copper or reroute track away from split before length tuning.'
            : 'Insufficient DRC-legal lateral corridor (blocked by adjacent tracks/pads/vias/keepouts). Widen lane pitch or push neighboring non-critical traces outward by >= 35 mil.'
      });
    }
  };

  for (const task of mergedTasks) {
    executeTask(task);
  }

  // ---- Step 3b: Combined Single-Pass DQS Intra-Pair + Minimax Byte-Lane Centering ----
  // Guarantees:
  // 1) DQS_P and DQS_N are always tuned in ONE pass to the same target >= max(DQS_P, DQS_N), achieving ~0 ps intra-pair skew.
  // 2) When DQ/DM nets are corridor-blocked (e.g. Case 4), target centers at midpoint of [min(DQ), max(DQ)],
  //    strictly minimizing worst-case |DQ - DQS| skew without degradation.
  for (const { bl, dqsMembers, dqMembers, targetTolPs } of deferredDqsLanes) {
    if (dqMembers.length === 0) continue;
    const dqActualDelays = dqMembers.map(
      (m) => (netReports.get(m.netName)?.effectiveFlightTimePs || 0) + (actualAddedDelayPs.get(m.netName) || 0)
    );
    const minDqPs = Math.min(...dqActualDelays);
    const maxDqPs = Math.max(...dqActualDelays);
    const dqsCurDelays = dqsMembers.map(
      (d) => (netReports.get(d.netName)?.effectiveFlightTimePs || 0) + (actualAddedDelayPs.get(d.netName) || 0)
    );
    const maxDqsCurPs = Math.max(...dqsCurDelays);
    const optimalDqsPs = Math.max(maxDqsCurPs, (minDqPs + maxDqPs) / 2);

    for (const dqs of dqsMembers) {
      const curDqsPs = (netReports.get(dqs.netName)?.effectiveFlightTimePs || 0) + (actualAddedDelayPs.get(dqs.netName) || 0);
      const deficit = optimalDqsPs - curDqsPs;
      if (deficit > Math.min(targetTolPs, profile.budgetsPs.intraPairMaxPs * targetMarginRatio, 1.5)) {
        executeTask({
          netName: dqs.netName,
          neededDelayPs: deficit,
          priority: 3.5,
          reason: `${bl.laneKey} DQS single-pass intra-pair & minimax centering (target ${round4(optimalDqsPs)} ps across DQ [${round4(minDqPs)}, ${round4(maxDqPs)}] ps)`
        });
      }
    }
  }

  // ---- Independent per-net schematic series termination resistor recommendations ----
  // Each net is evaluated strictly by its OWN topology-ordered ABCD sweep (never blindly copying one net's value to siblings!)
  const schematicResistorUpdates = [];
  if (applyTerminationPatch && analysis.perNetTerminationSweeps) {
    const seenRes = new Set();
    for (const sweepInfo of Object.values(analysis.perNetTerminationSweeps)) {
      if (!sweepInfo.designator || seenRes.has(sweepInfo.designator)) continue;
      const curScore = sweepInfo.currentScore ?? -Infinity;
      const recScore = sweepInfo.recommendedScore;
      const meaningfulGain = recScore - curScore >= 4.0;
      const overshootImproved =
        sweepInfo.currentOvershootPct !== null &&
        sweepInfo.recommendedOvershootPct < sweepInfo.currentOvershootPct - 2.0;

      if (sweepInfo.recommendedOhm !== sweepInfo.currentOhm && (meaningfulGain || overshootImproved)) {
        seenRes.add(sweepInfo.designator);
        schematicResistorUpdates.push({
          designator: sweepInfo.designator,
          netName: sweepInfo.netName,
          oldValue: `${sweepInfo.currentOhm}R`,
          newValue: `${sweepInfo.recommendedOhm}R`,
          reason: `Per-net ABCD sweep for ${sweepInfo.netName}: score ${curScore} -> ${recScore}, overshoot ${sweepInfo.currentOvershootPct}% -> ${sweepInfo.recommendedOvershootPct}%`
        });
      }
    }
  }

  const uniqueTunedNets = [...new Set(appliedTunes.map((t) => t.netName))].sort();

  return {
    deleteLineIds,
    deleteArcIds: [],
    addLines,
    addArcs,
    schematicResistorUpdates,
    appliedTunes,
    blockedReports,
    summary: {
      tasksPlanned: mergedTasks.length + deferredDqsLanes.reduce((s, x) => s + x.dqsMembers.length, 0),
      tasksApplied: appliedTunes.length,
      uniqueNetsTuned: uniqueTunedNets.length,
      netsTuned: uniqueTunedNets.length,
      netsBlocked: blockedReports.length,
      replacedTracks: deleteLineIds.length,
      generatedLines: addLines.length,
      generatedArcs: addArcs.length,
      schematicPatches: schematicResistorUpdates.length
    }
  };
}

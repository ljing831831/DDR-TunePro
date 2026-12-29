/**
 * Adjacent reference-plane return-path continuity & split-plane crossing analyzer.
 * Evaluates actual copper pours (POUR/POURED/FILL) and keepout cutouts (REGION)
 * on the stackup's adjacent reference plane layer(s) along every DDR track and arc.
 */

import {
  MIL_TO_MM,
  arcToSegments,
  pointInComplexPolygon
} from '../geometry/primitives.mjs';

/**
 * Determine whether point (x, y) has valid continuous reference copper on at least one of `refLayerIds`.
 */
function hasReferenceCopperAt(x, y, refLayerIds, planePolysByLayer, keepoutsByLayer) {
  for (const lid of refLayerIds) {
    const polys = planePolysByLayer.get(lid) || [];
    if (polys.length === 0) continue;
    let covered = false;
    for (const poly of polys) {
      if (pointInComplexPolygon(x, y, poly)) {
        covered = true;
        break;
      }
    }
    if (!covered) continue;

    // Subtract any keepout / cutout REGION on that plane layer
    const kos = keepoutsByLayer.get(lid) || [];
    let cutOut = false;
    for (const ko of kos) {
      if (ko.polygon && pointInComplexPolygon(x, y, ko.polygon)) {
        cutOut = true;
        break;
      }
    }
    if (!cutOut) return true;
  }
  return false;
}

/**
 * Build spatial lookup of reference plane polygons & cutout keepouts by layerId.
 */
export function buildPlaneCoverageIndex(project) {
  const planePolysByLayer = new Map();
  const keepoutsByLayer = new Map();

  for (const pour of project.pours) {
    // Prefer computed POURED fills if present and valid in same coordinate frame; otherwise POUR outline
    // Note: in JLCEDA Pro, POUR paths are always in exact PCB mil coordinates!
    if (pour.polygon) {
      if (!planePolysByLayer.has(pour.layerId)) planePolysByLayer.set(pour.layerId, []);
      planePolysByLayer.get(pour.layerId).push(pour.polygon);
    }
  }
  for (const fill of project.fills) {
    if (fill.polygon && /^(GND|VSS|VDD|DDR_VDD|VTT|1V|3V3|5V)/i.test(fill.netName || '')) {
      if (!planePolysByLayer.has(fill.layerId)) planePolysByLayer.set(fill.layerId, []);
      planePolysByLayer.get(fill.layerId).push(fill.polygon);
    }
  }
  for (const ko of project.keepouts) {
    if (!ko.polygon) continue;
    const blocksCopper =
      ko.prohibitType.length === 0 ||
      ko.prohibitType.includes('COPPER') ||
      ko.prohibitType.includes('POUR') ||
      ko.prohibitType.includes('ALL') ||
      ko.regionType === 'CUTOUT';
    if (blocksCopper) {
      if (!keepoutsByLayer.has(ko.layerId)) keepoutsByLayer.set(ko.layerId, []);
      keepoutsByLayer.get(ko.layerId).push(ko);
    }
  }

  return { planePolysByLayer, keepoutsByLayer };
}

/**
 * Analyze return-path continuity for a list of tracks and arcs belonging to a single net.
 */
export function analyzeNetReturnPath(netName, tracks, arcs, stackup, planeIndex, stepMil = 5) {
  const segs = [];
  for (const t of tracks) {
    segs.push({ x1: t.startX, y1: t.startY, x2: t.endX, y2: t.endY, layerId: t.layerId });
  }
  for (const a of arcs) {
    for (const s of arcToSegments(a, 5)) segs.push(s);
  }

  let totalLenMil = 0;
  let splitLenMil = 0;
  const splitSpans = [];

  for (const s of segs) {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (len < 1e-4) continue;
    totalLenMil += len;

    const layerInfo = stackup.getLayer(s.layerId);
    const refLayers = layerInfo?.refLayers || [15, 18];
    const samples = Math.max(2, Math.ceil(len / stepMil));
    const dl = len / samples;

    let inSplit = false;
    let spanStart = null;
    let spanLen = 0;

    for (let i = 0; i < samples; i++) {
      const f = (i + 0.5) / samples;
      const px = s.x1 + (s.x2 - s.x1) * f;
      const py = s.y1 + (s.y2 - s.y1) * f;
      const ok = hasReferenceCopperAt(
        px,
        py,
        refLayers,
        planeIndex.planePolysByLayer,
        planeIndex.keepoutsByLayer
      );
      if (!ok) {
        splitLenMil += dl;
        if (!inSplit) {
          inSplit = true;
          spanStart = { x: s.x1 + (s.x2 - s.x1) * (i / samples), y: s.y1 + (s.y2 - s.y1) * (i / samples) };
          spanLen = dl;
        } else {
          spanLen += dl;
        }
      } else if (inSplit) {
        const spanEnd = { x: s.x1 + (s.x2 - s.x1) * (i / samples), y: s.y1 + (s.y2 - s.y1) * (i / samples) };
        splitSpans.push({
          layerId: s.layerId,
          refLayers,
          startX: spanStart.x,
          startY: spanStart.y,
          endX: spanEnd.x,
          endY: spanEnd.y,
          lengthMil: spanLen,
          lengthMm: spanLen * MIL_TO_MM
        });
        inSplit = false;
      }
    }

    if (inSplit) {
      splitSpans.push({
        layerId: s.layerId,
        refLayers,
        startX: spanStart.x,
        startY: spanStart.y,
        endX: s.x2,
        endY: s.y2,
        lengthMil: spanLen,
        lengthMm: spanLen * MIL_TO_MM
      });
    }
  }

  const splitLenMm = splitLenMil * MIL_TO_MM;
  // Loop inductance penalty (~1.1 nH/mm across an unreferenced return-path slot)
  const extraLoopInductanceNh = splitLenMm * 1.1;
  // Additional delay distortion across split (~2.5 ps/mm)
  const splitDelayPenaltyPs = splitLenMm * 2.5;

  return {
    netName,
    totalLenMm: totalLenMil * MIL_TO_MM,
    splitLenMil,
    splitLenMm,
    coveragePct: totalLenMil > 0 ? Math.max(0, 100 * (1 - splitLenMil / totalLenMil)) : 100,
    hasSplitCrossing: splitLenMm > 0.25,
    extraLoopInductanceNh,
    splitDelayPenaltyPs,
    splitSpans
  };
}

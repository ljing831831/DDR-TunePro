/**
 * Exact 2D computational geometry primitives for JLCEDA Pro (.epcb2) layouts.
 * Internal coordinate unit: mil (1 mil = 0.0254 mm), matching JLCEDA Pro .epcb2 natively.
 */

export const MIL_TO_MM = 0.0254;
export const MM_TO_MIL = 1 / 0.0254;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

export function milToMm(mil) {
  return mil * MIL_TO_MM;
}

export function mmToMil(mm) {
  return mm * MM_TO_MIL;
}

export function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function round4(v) {
  return Math.round(v * 10000) / 10000;
}

/**
 * Decode EasyEDA Pro TPcbArc (arcType === "DOT") into circle center, radius, start/end angles, and exact arc length.
 * Coordinate convention: Cartesian +Y up, angle in degrees, CCW positive, CW negative, angle != 0 && |angle| < 360.
 */
export function decodeDotArc(startX, startY, endX, endY, angleDeg) {
  const dx = endX - startX;
  const dy = endY - startY;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9 || !Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-6 || Math.abs(angleDeg) >= 360) {
    return {
      valid: false,
      cx: (startX + endX) / 2,
      cy: (startY + endY) / 2,
      radius: 0,
      startAngleRad: 0,
      sweepRad: 0,
      length: chord
    };
  }
  const sweepRad = angleDeg * DEG_TO_RAD;
  const halfSweep = sweepRad / 2;
  const sinHalf = Math.sin(halfSweep);
  const tanHalf = Math.tan(halfSweep);
  const radius = Math.abs(chord / (2 * sinHalf));

  const mx = (startX + endX) / 2;
  const my = (startY + endY) / 2;
  const ux = dx / chord;
  const uy = dy / chord;
  // Left unit normal (+90 deg CCW from chord)
  const nx = -uy;
  const ny = ux;
  const offset = Math.abs(Math.abs(angleDeg) - 180) < 1e-7 ? 0 : chord / (2 * tanHalf);
  const cx = mx + offset * nx;
  const cy = my + offset * ny;
  const startAngleRad = Math.atan2(startY - cy, startX - cx);
  const length = radius * Math.abs(sweepRad);

  return {
    valid: true,
    cx,
    cy,
    radius,
    startAngleRad,
    sweepRad,
    length
  };
}

/**
 * Sample a TPcbArc (DOT) into polyline points (including start and end).
 */
export function sampleDotArc(arc, maxSegLenMil = 4) {
  const info = decodeDotArc(arc.startX, arc.startY, arc.endX, arc.endY, arc.angle);
  if (!info.valid) {
    return [
      { x: arc.startX, y: arc.startY },
      { x: arc.endX, y: arc.endY }
    ];
  }
  const steps = Math.max(6, Math.min(64, Math.ceil(info.length / Math.max(1, maxSegLenMil))));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = info.startAngleRad + info.sweepRad * t;
    pts.push({
      x: info.cx + info.radius * Math.cos(a),
      y: info.cy + info.radius * Math.sin(a)
    });
  }
  pts[0] = { x: arc.startX, y: arc.startY };
  pts[pts.length - 1] = { x: arc.endX, y: arc.endY };
  return pts;
}

/**
 * Convert an arc to an array of linear segments for collision/overlap queries.
 */
export function arcToSegments(arc, maxSegLenMil = 4) {
  const pts = sampleDotArc(arc, maxSegLenMil);
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push({
      x1: pts[i].x,
      y1: pts[i].y,
      x2: pts[i + 1].x,
      y2: pts[i + 1].y,
      width: arc.width,
      layerId: arc.layerId,
      netName: arc.netName
    });
  }
  return segs;
}

/**
 * Exact shortest distance from point (px, py) to segment (x1, y1)-(x2, y2).
 */
export function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-12) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * vx + (py - y1) * vy) / l2, 0, 1);
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function orient2d(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(ax, ay, bx, by, px, py) {
  return (
    px <= Math.max(ax, bx) + 1e-9 &&
    px >= Math.min(ax, bx) - 1e-9 &&
    py <= Math.max(ay, by) + 1e-9 &&
    py >= Math.min(ay, by) - 1e-9
  );
}

export function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orient2d(ax, ay, bx, by, cx, cy);
  const o2 = orient2d(ax, ay, bx, by, dx, dy);
  const o3 = orient2d(cx, cy, dx, dy, ax, ay);
  const o4 = orient2d(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  if (Math.abs(o1) < 1e-9 && onSegment(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(o2) < 1e-9 && onSegment(ax, ay, bx, by, dx, dy)) return true;
  if (Math.abs(o3) < 1e-9 && onSegment(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(o4) < 1e-9 && onSegment(cx, cy, dx, dy, bx, by)) return true;
  return false;
}

/**
 * Exact shortest center-to-center distance between two 2D line segments.
 */
export function segmentToSegmentDist(ax, ay, bx, by, cx, cy, dx, dy) {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
  return Math.min(
    pointToSegmentDist(ax, ay, cx, cy, dx, dy),
    pointToSegmentDist(bx, by, cx, cy, dx, dy),
    pointToSegmentDist(cx, cy, ax, ay, bx, by),
    pointToSegmentDist(dx, dy, ax, ay, bx, by)
  );
}

/**
 * Shortest distance from segment (x1, y1)-(x2, y2) to an axis-aligned rectangle [minX, maxX] x [minY, maxY].
 */
export function segmentToAabbDist(x1, y1, x2, y2, minX, minY, maxX, maxY) {
  if (
    (x1 >= minX && x1 <= maxX && y1 >= minY && y1 <= maxY) ||
    (x2 >= minX && x2 <= maxX && y2 >= minY && y2 <= maxY)
  ) {
    return 0;
  }
  return Math.min(
    segmentToSegmentDist(x1, y1, x2, y2, minX, minY, maxX, minY),
    segmentToSegmentDist(x1, y1, x2, y2, maxX, minY, maxX, maxY),
    segmentToSegmentDist(x1, y1, x2, y2, maxX, maxY, minX, maxY),
    segmentToSegmentDist(x1, y1, x2, y2, minX, maxY, minX, minY)
  );
}

/**
 * Shortest distance from a point to an oriented rectangle (pad) centered at (cx, cy),
 * width w, height h, rotated by angleDeg CCW.
 */
export function pointToOrientedRectDist(px, py, cx, cy, w, h, angleDeg) {
  const rad = -(angleDeg || 0) * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const qx = Math.max(Math.abs(lx) - w / 2, 0);
  const qy = Math.max(Math.abs(ly) - h / 2, 0);
  return Math.hypot(qx, qy);
}

/**
 * Shortest distance from a segment to an oriented rectangle (pad) by transforming the segment into the pad's local frame.
 */
export function segmentToOrientedRectDist(x1, y1, x2, y2, cx, cy, w, h, angleDeg) {
  const rad = -(angleDeg || 0) * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const lx1 = (x1 - cx) * c - (y1 - cy) * s;
  const ly1 = (x1 - cx) * s + (y1 - cy) * c;
  const lx2 = (x2 - cx) * c - (y2 - cy) * s;
  const ly2 = (x2 - cx) * s + (y2 - cy) * c;
  return segmentToAabbDist(lx1, ly1, lx2, ly2, -w / 2, -h / 2, w / 2, h / 2);
}

/**
 * Compute bounding box of a polygon [{x, y}, ...].
 */
export function polyBBox(pts) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Ray-casting point-in-polygon test.
 */
export function pointInPolygon(px, py, poly) {
  if (!poly || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Point-in-complex-polygon with holes: { outer: [...], holes: [[...], ...] }.
 */
export function pointInComplexPolygon(px, py, complexPoly) {
  if (!complexPoly || !complexPoly.outer) return false;
  const bb = complexPoly.bbox;
  if (bb && (px < bb.minX || px > bb.maxX || py < bb.minY || py > bb.maxY)) return false;
  if (!pointInPolygon(px, py, complexPoly.outer)) return false;
  if (complexPoly.holes) {
    for (const h of complexPoly.holes) {
      if (pointInPolygon(px, py, h)) return false;
    }
  }
  return true;
}

/**
 * Parse a single EasyEDA Pro path array into a polygon point list [{x, y}, ...].
 * Supports:
 * - ["R", x, y, width, height, rotation?, cornerRadius?] (note: in JLCEDA Pro +Y up, rect extends +x by width, -y by height!)
 * - ["CIRCLE", cx, cy, r]
 * - [x0, y0, "L", x1, y1, "ARC", angle, x2, y2, ...]
 */
export function parseEasyEdaPathRing(pathArr) {
  if (!Array.isArray(pathArr) || pathArr.length === 0) return [];
  const first = pathArr[0];
  if (first === 'R' && pathArr.length >= 5) {
    const x = Number(pathArr[1]);
    const y = Number(pathArr[2]);
    const w = Number(pathArr[3]);
    const h = Number(pathArr[4]);
    const rot = Number(pathArr[5] || 0);
    // EasyEDA Pro rectangle ["R", x, y, w, h, rot, cornerR]:
    // In standard .epcb2, x is left, y is top, w extends +x, h extends -y (verified against prompt-badge-4layer board outline & POUR!)
    const corners = [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: -h },
      { x: 0, y: -h }
    ];
    const rad = rot * DEG_TO_RAD;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return corners.map((pt) => ({
      x: x + pt.x * c - pt.y * s,
      y: y + pt.x * s + pt.y * c
    }));
  }
  if (first === 'CIRCLE' && pathArr.length >= 4) {
    const cx = Number(pathArr[1]);
    const cy = Number(pathArr[2]);
    const r = Number(pathArr[3]);
    const pts = [];
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    return pts;
  }
  if (typeof first === 'number' && typeof pathArr[1] === 'number') {
    const pts = [{ x: first, y: pathArr[1] }];
    let i = 2;
    while (i < pathArr.length) {
      const tok = pathArr[i];
      if (tok === 'L' || tok === 'M') {
        i++;
        while (i + 1 < pathArr.length && typeof pathArr[i] === 'number' && typeof pathArr[i + 1] === 'number') {
          pts.push({ x: pathArr[i], y: pathArr[i + 1] });
          i += 2;
        }
      } else if (tok === 'ARC') {
        const ang = Number(pathArr[i + 1]);
        const ex = Number(pathArr[i + 2]);
        const ey = Number(pathArr[i + 3]);
        const prev = pts[pts.length - 1];
        const sampled = sampleDotArc({ startX: prev.x, startY: prev.y, endX: ex, endY: ey, angle: ang }, 6);
        for (let k = 1; k < sampled.length; k++) pts.push(sampled[k]);
        i += 4;
      } else if (typeof tok === 'number' && typeof pathArr[i + 1] === 'number') {
        pts.push({ x: tok, y: pathArr[i + 1] });
        i += 2;
      } else {
        i++;
      }
    }
    return pts;
  }
  return [];
}

/**
 * Parse EasyEDA Pro complex polygon `path` (array of rings: [outerRing, hole1, hole2, ...]).
 */
export function parseEasyEdaComplexPolygon(complexPath) {
  if (!Array.isArray(complexPath) || complexPath.length === 0) return null;
  // Distinguish single ring vs array of rings
  const rings = Array.isArray(complexPath[0]) ? complexPath : [complexPath];
  const parsed = rings.map(parseEasyEdaPathRing).filter((r) => r.length >= 3);
  if (parsed.length === 0) return null;
  return {
    outer: parsed[0],
    holes: parsed.slice(1),
    bbox: polyBBox(parsed[0])
  };
}

/**
 * Signed area of a polygon (>0 CCW, <0 CW).
 */
export function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return a / 2;
}

/**
 * Transform a local footprint coordinate (lx, ly) into PCB world space given component (cx, cy, angleDeg, isBottom).
 */
export function transformFootprintPoint(lx, ly, cx, cy, angleDeg = 0, isBottom = false) {
  const mx = isBottom ? -lx : lx;
  const my = ly;
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    x: cx + mx * c - my * s,
    y: cy + mx * s + my * c
  };
}

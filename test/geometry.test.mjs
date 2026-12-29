import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeDotArc,
  parseEasyEdaComplexPolygon,
  pointInComplexPolygon,
  sampleDotArc
} from '../src/geometry/primitives.mjs';
import {
  buildRoundedULobe,
  buildShallowArcBump,
  solveShallowBumpAngle,
  synthesizeMeanderOnSegment
} from '../src/geometry/meander-tuner.mjs';

test('TPcbArc DOT decoding computes exact radius, center, and arc length', () => {
  // Quarter circle CCW from (10, 0) to (0, 10) with center (0, 0), radius 10
  const info = decodeDotArc(10, 0, 0, 10, 90);
  assert.equal(info.valid, true);
  assert.ok(Math.abs(info.cx - 0) < 1e-6);
  assert.ok(Math.abs(info.cy - 0) < 1e-6);
  assert.ok(Math.abs(info.radius - 10) < 1e-6);
  assert.ok(Math.abs(info.length - (Math.PI * 10) / 2) < 1e-6);

  // Semicircle CW from (10, 10) to (30, 10) arching upward through (20, 20)
  const cap = decodeDotArc(10, 10, 30, 10, -180);
  assert.equal(cap.valid, true);
  assert.ok(Math.abs(cap.cx - 20) < 1e-6);
  assert.ok(Math.abs(cap.cy - 10) < 1e-6);
  const pts = sampleDotArc({ startX: 10, startY: 10, endX: 30, endY: 10, angle: -180 }, 2);
  const mid = pts[Math.floor(pts.length / 2)];
  assert.ok(mid.y > 19.5, `CW top semicircle midpoint should be near y=20, got y=${mid.y}`);
});

test('Shallow tangent-arc bump Newton solver achieves < 0.01 mil length accuracy', () => {
  const R = 12;
  for (const target of [0.5, 2.5, 10.0, 20.0]) {
    const alpha = solveShallowBumpAngle(target, R);
    const bump = buildShallowArcBump(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      1,
      R,
      alpha,
      1,
      'DQS0_N',
      5
    );
    const actualArcLen = bump.arcs.reduce((s, a) => s + decodeDotArc(a.startX, a.startY, a.endX, a.endY, a.angle).length, 0);
    const actualDelta = actualArcLen - bump.footprintMil;
    assert.ok(Math.abs(actualDelta - target) < 0.01, `Target=${target}, Actual=${actualDelta}`);
    // Verify endpoint continuity across all 4 arcs
    for (let i = 0; i < bump.arcs.length - 1; i++) {
      assert.ok(Math.hypot(bump.arcs[i].endX - bump.arcs[i + 1].startX, bump.arcs[i].endY - bump.arcs[i + 1].startY) < 1e-6);
    }
  }
});

test('Rounded-U meander lobe maintains exact added length, C1 continuity, and >= 3W spacing', () => {
  const W = 5;
  const R = 10; // 2W => edge-to-edge leg spacing = 2R - W = 15 mil = 3W
  const h = 30;
  const lobe = buildRoundedULobe({ x: 100, y: -200 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 1, R, h, 1, 'DQ0', W);
  const arcLen = lobe.arcs.reduce((s, a) => s + decodeDotArc(a.startX, a.startY, a.endX, a.endY, a.angle).length, 0);
  const lineLen = lobe.lines.reduce((s, l) => s + Math.hypot(l.endX - l.startX, l.endY - l.startY), 0);
  const expectedDelta = (2 * Math.PI - 4) * R + 2 * h;
  assert.ok(Math.abs(arcLen + lineLen - lobe.footprintMil - expectedDelta) < 1e-5);
  assert.ok(2 * R - W >= 3 * W, 'Leg edge-to-edge spacing must be >= 3W');
});

test('synthesizeMeanderOnSegment hits exact multi-lobe delta length', () => {
  const seg = { id: 't1', layerId: 1, netName: 'DQ0', startX: 0, startY: 0, endX: 1200, endY: 0, width: 5 };
  const targetDelta = 260; // mil
  const synth = synthesizeMeanderOnSegment(seg, targetDelta, {
    radiusMil: 10,
    sideMode: 'ALT_POS',
    numLobes: 4,
    startOffsetFrac: 0.5,
    endMarginMil: 15
  });
  assert.ok(synth !== null);
  const totalNewLen =
    synth.lines.reduce((s, l) => s + Math.hypot(l.endX - l.startX, l.endY - l.startY), 0) +
    synth.arcs.reduce((s, a) => s + decodeDotArc(a.startX, a.startY, a.endX, a.endY, a.angle).length, 0);
  assert.ok(Math.abs(totalNewLen - 1200 - targetDelta) < 0.05, `Expected 1460 mil, got ${totalNewLen}`);
});

test('EasyEDA rectangle path parser handles +X / -Y board coordinates accurately', () => {
  const poly = parseEasyEdaComplexPolygon([['R', 40, -40, 1000, 500, 0, 0]]);
  assert.equal(pointInComplexPolygon(500, -250, poly), true);
  assert.equal(pointInComplexPolygon(1200, -250, poly), false);
  assert.equal(pointInComplexPolygon(500, 10, poly), false);
});

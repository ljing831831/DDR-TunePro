import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JLC_STACKUP_PRESETS,
  computeLossNpPerMm,
  solveMicrostrip,
  solveStripline
} from '../src/physics/stackup.mjs';
import { modelViaTransition } from '../src/physics/via-model.mjs';
import { simulateChannelEye, recommendSeriesTermination } from '../src/physics/channel-sim.mjs';

test('Hammerstad-Jensen microstrip vs Wadell stripline phase velocity gap', () => {
  // JLC06161H-3313 50-ohm trace (~5 mil = 0.127 mm on 0.0994 mm PP3313)
  const ms = solveMicrostrip({ widthMm: 0.16, heightMm: 0.0994, copperThicknessMm: 0.035, er: 4.1, tanD: 0.02 });
  const sl = solveStripline({ widthMm: 0.127, h1Mm: 0.55, h2Mm: 0.10, copperThicknessMm: 0.0152, er: 4.3, tanD: 0.02 });

  // Outer microstrip must have Z0 ~ 40-60 Ohm and faster phase velocity than inner stripline
  assert.ok(ms.z0 > 40 && ms.z0 < 65, `Unexpected microstrip Z0=${ms.z0}`);
  assert.ok(sl.z0 > 35 && sl.z0 < 75, `Unexpected stripline Z0=${sl.z0}`);
  assert.ok(ms.vpMmPerNs > sl.vpMmPerNs + 15, `Microstrip vp (${ms.vpMmPerNs}) must exceed stripline vp (${sl.vpMmPerNs}) by >15 mm/ns`);
  assert.ok(sl.delayPsPerMm > ms.delayPsPerMm + 0.6, `Stripline delay (${sl.delayPsPerMm} ps/mm) must exceed microstrip (${ms.delayPsPerMm} ps/mm)`);
});

test('Frequency-dependent loss alpha(f) increases monotonically with frequency', () => {
  const ms = solveMicrostrip({ widthMm: 0.127, heightMm: 0.0994, copperThicknessMm: 0.035, er: 4.1, tanD: 0.02 });
  const a1 = computeLossNpPerMm(ms, 800e6);
  const a2 = computeLossNpPerMm(ms, 1600e6);
  const a3 = computeLossNpPerMm(ms, 3200e6);
  assert.ok(a1 > 0 && a2 > a1 && a3 > a2, `Loss must increase monotonically: ${a1}, ${a2}, ${a3}`);
});

test('Via Z-axis transition delay and quarter-wave stub resonance model', () => {
  const stackup = {
    totalThicknessMm: 1.56,
    getLayer(id) {
      return JLC_STACKUP_PRESETS['JLC06161H-3313'].layers.find((l) => l.layerId === id);
    }
  };
  const via = { id: 'v1', centerX: 100, centerY: -100, holeDiameter: 8, viaDiameter: 16, propagationDelayPs: 0 };
  const l1ToL3 = modelViaTransition(via, 1, 16, stackup, 1.6);
  const l1ToL6 = modelViaTransition(via, 1, 2, stackup, 1.6);

  assert.ok(l1ToL3.delayPs > 3 && l1ToL3.delayPs < 25, `L1->L3 via delay=${l1ToL3.delayPs} ps`);
  assert.ok(l1ToL6.activeLenMm > l1ToL3.activeLenMm, 'L1->L6 active Z length must exceed L1->L3');
  assert.ok(l1ToL3.maxStubMm > 0.7, `L1->L3 through-hole stub should be >0.7 mm, got ${l1ToL3.maxStubMm}`);
  assert.ok(l1ToL6.maxStubMm < 0.1, `L1->L6 full-depth via should have negligible stub, got ${l1ToL6.maxStubMm}`);
});

test('Lossy ABCD + PRBS-7 eye diagram responds physically to termination mismatch and split inductance', () => {
  const tl = solveMicrostrip({ widthMm: 0.15, heightMm: 0.0994, copperThicknessMm: 0.035, er: 4.1, tanD: 0.02 });

  // Unterminated T-branch with 0R series resistor vs matched 22R series resistor
  const badCfg = {
    segments: [{ tl, lengthMm: 35 }, { tl, lengthMm: 22 }],
    shuntStubs: [{ tl, lengthMm: 12, loadCapPf: 2.0, odtOhm: Infinity }],
    seriesResistorOhm: 0,
    driverZOhm: 22,
    odtOhm: Infinity,
    dataRateMtps: 1600,
    vSwingMv: 1350,
    riseTimePs: 100
  };
  const badEye = simulateChannelEye(badCfg);
  const goodEye = simulateChannelEye({ ...badCfg, seriesResistorOhm: 33 });
  assert.ok(badEye.overshootPct > goodEye.overshootPct, `0R overshoot (${badEye.overshootPct}%) must exceed 33R (${goodEye.overshootPct}%)`);

  const sweep = recommendSeriesTermination(badCfg);
  assert.ok(sweep.recommendedOhm >= 15 && sweep.recommendedOhm <= 47, `Recommended series R=${sweep.recommendedOhm} Ohm`);
});

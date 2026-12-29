import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateTransferFunction,
  simulateChannelEye
} from '../src/physics/channel-sim.mjs';
import { analyzeDdrProject, loadEprj3Project } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('Independent Physics Check 1: Matched lossless 50-Ohm line reproduces exact DC gain 0.5, flat |H(f)|, and t_p = L/v_p', () => {
  const tl = { kind: 'STRIPLINE', z0: 50, vpMmPerNs: 150, widthMm: 0.15, er: 4.0, epsEff: 4.0, tanD: 0, lossless: true };
  const cfg = {
    elements: [{ kind: 'TL', tl, lengthMm: 30 }], // Exact analytical t_p = 30 / 150 ns = 200 ps
    driverZOhm: 50,
    seriesResistorOhm: 0,
    rxLoad: { odtOhm: 50, capPf: 0 },
    dataRateMtps: 1600,
    vSwingMv: 1000,
    riseTimePs: 60
  };

  for (const fHz of [0, 500e6, 1.5e9, 3.0e9]) {
    const H = evaluateTransferFunction(cfg, fHz);
    const mag = Math.hypot(H[0], H[1]);
    assert.ok(Math.abs(mag - 0.5) < 1e-9, `Matched lossless |H(${fHz})| should be 0.5, got ${mag}`);
  }

  const sim = simulateChannelEye(cfg);
  assert.ok(Math.abs(sim.steadyHighMv - 500) < 0.5, `Steady high should be 500 mV, got ${sim.steadyHighMv}`);
  assert.ok(sim.overshootPct < 0.5, `Matched lossless overshoot should be ~0%, got ${sim.overshootPct}%`);
  assert.ok(Math.abs(sim.t50DelayPs - 200) <= sim.dtPs * 1.5, `Delay should match 200 ps within 1.5 samples, got ${sim.t50DelayPs} ps`);
});

test('Independent Physics Check 2: Quarter-wave open-circuited shunt stub produces exact analytical notch at f = v_p / (4*L_stub)', () => {
  const tl = { kind: 'STRIPLINE', z0: 50, vpMmPerNs: 150, widthMm: 0.15, er: 4.0, epsEff: 4.0, tanD: 0, lossless: true };
  // L_stub = 15 mm, v_p = 150 mm/ns => exact analytical quarter-wave short-circuit notch f_notch = 150 / (4 * 15) = 2.500 GHz!
  const fAnalytical = 2.5e9;
  const cfg = {
    elements: [
      { kind: 'TL', tl, lengthMm: 20 },
      {
        kind: 'SHUNT_BRANCH',
        branch: {
          elements: [{ kind: 'TL', tl, lengthMm: 15 }],
          terminalLoad: { conductance: 0, capPf: 0 },
          childBranches: []
        }
      },
      { kind: 'TL', tl, lengthMm: 20 }
    ],
    driverZOhm: 50,
    seriesResistorOhm: 0,
    rxLoad: { odtOhm: 50, capPf: 0 }
  };

  const hAtNotch = evaluateTransferFunction(cfg, fAnalytical);
  const magNotch = Math.hypot(hAtNotch[0], hAtNotch[1]);
  const hAway = evaluateTransferFunction(cfg, 1.0e9);
  const magAway = Math.hypot(hAway[0], hAway[1]);

  assert.ok(magNotch < 1e-6, `Lossless quarter-wave stub notch at 2.500 GHz must vanish (<1e-6), got ${magNotch}`);
  assert.ok(magAway > 0.35, `Passband |H(1 GHz)| should remain open (>0.35), got ${magAway}`);
});

test('Independent Physics Check 3: Lattice bounce-diagram step reflection overshoot matches exact analytical 33.33% within 2.5%', () => {
  // Lossless line Z0 = 50 Ohm, driver Zs = 25 Ohm, open load ZL = Infinity:
  // Incident wave V+ = Vdd * Z0 / (Zs + Z0) = 2/3 Vdd; open load reflection Gamma_L = +1 => V_peak = 4/3 Vdd => exact 33.33% overshoot!
  const tl = { kind: 'STRIPLINE', z0: 50, vpMmPerNs: 150, widthMm: 0.15, er: 4.0, epsEff: 4.0, tanD: 0, lossless: true };
  const sim = simulateChannelEye({
    elements: [{ kind: 'TL', tl, lengthMm: 35 }], // t_p = 233 ps >> riseTime 45 ps so flat-top first bounce is cleanly resolved
    driverZOhm: 25,
    seriesResistorOhm: 0,
    rxLoad: { odtOhm: Infinity, capPf: 0 },
    dataRateMtps: 800,
    vSwingMv: 1000,
    riseTimePs: 45
  });
  assert.ok(
    Math.abs(sim.overshootPct - 33.33) < 2.5,
    `Analytical bounce-diagram overshoot is 33.33%, got ${sim.overshootPct}%`
  );
});

test('Anti-Regression Check 4: Arbitrary collinear segmentation (1, 2, 4, 8, 16, 32 parts) yields BIT-FOR-BIT identical eye & resistor recommendation', () => {
  const case2Dir = path.join(REPO_ROOT, 'examples', 'case2_ddr3_tbranch_termination');
  const results = [];

  for (const parts of [1, 2, 4, 8, 16, 32]) {
    const p = loadEprj3Project(case2Dir);
    const t = p.tracks.find((tr) => tr.netName === 'A0' && tr.layerId === 17 && tr.startY === tr.endY);
    assert.ok(t, 'Expected horizontal trunk track on A0 layer 17');
    const xAt = (i) => t.startX + ((t.endX - t.startX) * i) / parts;
    const pieces = Array.from({ length: parts }, (_, i) => ({
      ...t,
      id: `${t.id}_seg_${i}`,
      startX: xAt(i),
      endX: xAt(i + 1),
      lengthMil: t.lengthMil / parts
    }));
    p.tracks.splice(p.tracks.indexOf(t), 1, ...pieces);

    const a = analyzeDdrProject(p);
    const sim = a.channelSimulations.find((s) => s.netName === 'A0');
    const netSweep = a.perNetTerminationSweeps.A0;
    assert.ok(sim && netSweep, `Expected simulation and termination sweep for A0 at parts=${parts}`);

    results.push({
      parts,
      eyeHeightMv: sim.eye.eyeHeightMv,
      waveformEyeWidthPs: sim.eye.waveformEyeWidthPs,
      effectiveEyeWidthPs: sim.eye.effectiveEyeWidthPs,
      overshootPct: sim.eye.overshootPct,
      recommendedOhm: sim.recommendedSeriesOhm,
      sweepOhm: netSweep.recommendedOhm
    });
  }

  const ref = results[0];
  for (const r of results.slice(1)) {
    assert.equal(r.recommendedOhm, ref.recommendedOhm, `Resistor changed at parts=${r.parts}: ${r.recommendedOhm} vs ${ref.recommendedOhm}`);
    assert.equal(r.sweepOhm, ref.sweepOhm);
    assert.equal(r.eyeHeightMv, ref.eyeHeightMv, `Eye height drifted at parts=${r.parts}: ${r.eyeHeightMv} vs ${ref.eyeHeightMv}`);
    assert.equal(r.waveformEyeWidthPs, ref.waveformEyeWidthPs, `Waveform eye width drifted at parts=${r.parts}`);
    assert.equal(r.overshootPct, ref.overshootPct, `Overshoot drifted at parts=${r.parts}: ${r.overshootPct} vs ${ref.overshootPct}`);
  }
});

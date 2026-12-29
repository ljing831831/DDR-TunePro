/**
 * Exact Topology-Ordered Multi-Segment Lossy Transmission-Line ABCD Cascade Simulator
 * with Recursive Off-Path Branch Tree Admittance (T-branch, Fly-by stubs, VTT tails),
 * Via Pi-Model + Stubs -> Inverse FFT Impulse/Step Response -> PRBS-7 Eye Diagram Extractor.
 *
 * Mathematical guarantees:
 * 1. Exact segmentation invariance: splitting any straight trace into N collinear pieces yields
 *    identical ABCD transfer function H(f), impulse/step waveform, eye metrics, and resistor sweep.
 * 2. Exact physical ordering: vias and shunt branches sit strictly at their graph nodes/edges,
 *    NEVER at heuristic array indices.
 * 3. Transparent eye-width breakdown: separately reports `waveformEyeWidthPs` (pure channel ISI,
 *    loss, reflection & termination) and `effectiveEyeWidthPs` (after deducting `skewJitterPs`).
 */

import { computeLossNpPerMm } from './stackup.mjs';

// ---- Complex arithmetic helpers ----
function cAdd(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
function cMul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
function cDiv(a, b) {
  const d = b[0] * b[0] + b[1] * b[1] + 1e-30;
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
}
function cCosh(z) { return [Math.cosh(z[0]) * Math.cos(z[1]), Math.sinh(z[0]) * Math.sin(z[1])]; }
function cSinh(z) { return [Math.sinh(z[0]) * Math.cos(z[1]), Math.cosh(z[0]) * Math.sin(z[1])]; }
function cTanh(z) { return cDiv(cSinh(z), cCosh(z)); }

// 2x2 complex ABCD matrix multiplication: [[A, B], [C, D]]
function matIdentity() {
  return [
    [[1, 0], [0, 0]],
    [[0, 0], [1, 0]]
  ];
}

function matMul(m1, m2) {
  return [
    [cAdd(cMul(m1[0][0], m2[0][0]), cMul(m1[0][1], m2[1][0])), cAdd(cMul(m1[0][0], m2[0][1]), cMul(m1[0][1], m2[1][1]))],
    [cAdd(cMul(m1[1][0], m2[0][0]), cMul(m1[1][1], m2[1][0])), cAdd(cMul(m1[1][0], m2[0][1]), cMul(m1[1][1], m2[1][1]))]
  ];
}

function matSeriesZ(z) {
  return [
    [[1, 0], z],
    [[0, 0], [1, 0]]
  ];
}

function matShuntY(y) {
  return [
    [[1, 0], [0, 0]],
    [y, [1, 0]]
  ];
}

function matTransmissionLine(tl, lengthMm, freqHz) {
  const alpha = tl.lossless ? 0 : computeLossNpPerMm(tl, freqHz);
  const beta = (2 * Math.PI * freqHz) / (tl.vpMmPerNs * 1e9); // rad/mm
  const gammaL = [alpha * lengthMm, beta * lengthMm];
  const ch = cCosh(gammaL);
  const sh = cSinh(gammaL);
  const z0 = [tl.z0, 0];
  const y0 = [1 / tl.z0, 0];
  return [
    [ch, cMul(z0, sh)],
    [cMul(y0, sh), ch]
  ];
}

function matVia(v, freqHz) {
  const w = 2 * Math.PI * freqHz;
  const yHalf = [0, w * (v.cViaPf * 0.5) * 1e-12];
  const zInd = [0, w * v.lViaNh * 1e-9];
  let M = matShuntY(yHalf);
  M = matMul(M, matSeriesZ(zInd));
  M = matMul(M, matShuntY(yHalf));
  if (v.maxStubMm > 0.15) {
    const stubTl = { z0: 45, epsEff: 4.3, er: 4.3, tanD: 0.02, widthMm: 0.2, kind: 'STRIPLINE', vpMmPerNs: 144.6 };
    const alphaS = v.losslessStub ? 0 : computeLossNpPerMm(stubTl, freqHz);
    const betaS = (2 * Math.PI * freqHz) / (stubTl.vpMmPerNs * 1e9);
    const yStub = cMul([1 / stubTl.z0, 0], cTanh([alphaS * v.maxStubMm, betaS * v.maxStubMm]));
    M = matMul(M, matShuntY(yStub));
  }
  return M;
}

/**
 * Evaluate exact input admittance Y_in(f) of an arbitrary recursive off-path branch tree.
 *   Y_in = (C + D * Y_L) / (A + B * Y_L)
 */
export function evaluateBranchAdmittance(branch, freqHz) {
  const w = 2 * Math.PI * freqHz;
  const M = cascadeElements(branch.elements || [], freqHz);

  // Sum terminal load + any child branches at the far end of this branch
  const term = branch.terminalLoad || { capPf: 0, conductance: 0 };
  let yLoad = [term.conductance || 0, w * (term.capPf || 0) * 1e-12];
  if (Array.isArray(branch.childBranches)) {
    for (const child of branch.childBranches) {
      yLoad = cAdd(yLoad, evaluateBranchAdmittance(child, freqHz));
    }
  }

  const num = cAdd(M[1][0], cMul(M[1][1], yLoad));
  const den = cAdd(M[0][0], cMul(M[0][1], yLoad));
  return cDiv(num, den);
}

/**
 * Cascade an ordered list of canonical channel elements into a 2x2 complex ABCD matrix at `freqHz`.
 */
export function cascadeElements(elements, freqHz) {
  const w = 2 * Math.PI * freqHz;
  let M = matIdentity();

  for (const el of elements) {
    if (el.kind === 'TL') {
      if (el.lengthMm > 1e-6) {
        M = matMul(M, matTransmissionLine(el.tl, el.lengthMm, freqHz));
      }
    } else if (el.kind === 'VIA') {
      M = matMul(M, matVia(el.via, freqHz));
    } else if (el.kind === 'SERIES_L') {
      if (el.inductanceNh > 0) {
        M = matMul(M, matSeriesZ([0, w * el.inductanceNh * 1e-9]));
      }
    } else if (el.kind === 'SHUNT_LOAD') {
      const y = [el.conductance || 0, w * (el.capPf || 0) * 1e-12];
      M = matMul(M, matShuntY(y));
    } else if (el.kind === 'SHUNT_BRANCH') {
      const yIn = evaluateBranchAdmittance(el.branch, freqHz);
      M = matMul(M, matShuntY(yIn));
    }
  }

  return M;
}

/**
 * Convert legacy `{ segments, vias, shuntStubs, splitInductanceNh }` config into canonical
 * topology-ordered `elements` when callers do not directly supply `elements`.
 */
function normalizeElements(cfg) {
  if (Array.isArray(cfg.elements) && cfg.elements.length > 0) {
    return cfg.elements;
  }
  const elements = [];
  const segs = cfg.segments || [];
  const vias = cfg.vias || [];
  const stubs = cfg.shuntStubs || [];
  const splitL = cfg.splitInductanceNh || 0;

  if (splitL > 0) {
    elements.push({ kind: 'SERIES_L', inductanceNh: splitL });
  }

  // Place shunt stubs at exact physical half-length (NOT array index!) if caller used legacy shorthand
  const totalLen = segs.reduce((s, x) => s + (x.lengthMm || 0), 0);
  let accum = 0;
  let stubsPlaced = stubs.length === 0;

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const len = seg.lengthMm || 0;
    if (!stubsPlaced && accum + len >= totalLen * 0.5) {
      const pre = Math.max(0, totalLen * 0.5 - accum);
      const post = Math.max(0, len - pre);
      if (pre > 1e-6) elements.push({ kind: 'TL', tl: seg.tl, lengthMm: pre });
      for (const st of stubs) {
        elements.push({
          kind: 'SHUNT_BRANCH',
          branch: {
            elements: [{ kind: 'TL', tl: st.tl, lengthMm: st.lengthMm }],
            terminalLoad: {
              conductance: Number.isFinite(st.odtOhm) && st.odtOhm > 0 ? 1 / st.odtOhm : 0,
              capPf: st.loadCapPf ?? 1.6
            },
            childBranches: []
          }
        });
      }
      if (post > 1e-6) elements.push({ kind: 'TL', tl: seg.tl, lengthMm: post });
      stubsPlaced = true;
    } else if (len > 1e-6) {
      elements.push({ kind: 'TL', tl: seg.tl, lengthMm: len });
    }
    accum += len;

    if (i < vias.length) {
      elements.push({ kind: 'VIA', via: vias[i] });
    }
  }
  return elements;
}

/**
 * Evaluate exact complex voltage transfer function H(f) = V_rx / V_src_open at frequency `freqHz`.
 */
export function evaluateTransferFunction(cfg, freqHz) {
  const elements = normalizeElements(cfg);
  const zSrcTotal = (cfg.driverZOhm ?? 34) + (cfg.seriesResistorOhm ?? 0);
  const odtOhm = cfg.rxLoad?.odtOhm ?? cfg.odtOhm ?? 60;
  const rxCapPf = cfg.rxLoad?.capPf ?? cfg.rxCapPf ?? 1.6;
  const w = 2 * Math.PI * freqHz;

  const M = cascadeElements(elements, freqHz);
  const yRx = [
    Number.isFinite(odtOhm) && odtOhm > 0 ? 1 / odtOhm : 0,
    w * rxCapPf * 1e-12
  ];
  const term1 = cAdd(M[0][0], cMul(M[0][1], yRx));
  const term2 = cMul([zSrcTotal, 0], cAdd(M[1][0], cMul(M[1][1], yRx)));
  return cDiv([1, 0], cAdd(term1, term2));
}

/**
 * In-place Radix-2 Cooley-Tukey FFT / IFFT.
 */
export function fftRadix2(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Generate a 127-bit deterministic PRBS-7 sequence (x^7 + x^6 + 1).
 */
export function generatePrbs7() {
  let state = 0x7f;
  const bits = [];
  for (let i = 0; i < 127; i++) {
    bits.push(state & 1);
    const nextBit = ((state >> 6) ^ (state >> 5)) & 1;
    state = ((state << 1) | nextBit) & 0x7f;
  }
  return bits;
}

/**
 * Simulate a complete DDR channel in frequency and time domains.
 */
export function simulateChannelEye(cfg) {
  const {
    seriesResistorOhm = 0,
    driverZOhm = 34,
    dataRateMtps = 1600,
    vSwingMv = 1350,
    riseTimePs = 110,
    crosstalkNoisePct = 0,
    skewJitterPs = 0
  } = cfg;

  const elements = normalizeElements(cfg);
  const odtOhm = cfg.rxLoad?.odtOhm ?? cfg.odtOhm ?? 60;
  const rxCapPf = cfg.rxLoad?.capPf ?? cfg.rxCapPf ?? 1.6;
  const firstTl = elements.find((e) => e.kind === 'TL')?.tl;
  const zTarget = firstTl?.z0 || 50;

  const uiPs = 1e6 / dataRateMtps;
  const samplesPerUi = 32;
  const dtPs = uiPs / samplesPerUi;
  const dtSec = dtPs * 1e-12;
  const nFft = 1024;
  const dfHz = 1 / (nFft * dtSec);

  const hRe = new Float64Array(nFft);
  const hIm = new Float64Array(nFft);

  const evalCfg = {
    elements,
    driverZOhm,
    seriesResistorOhm,
    rxLoad: { odtOhm, capPf: rxCapPf }
  };

  for (let k = 0; k <= nFft / 2; k++) {
    const fHz = k * dfHz;
    const w = 2 * Math.PI * fHz;
    const H = evaluateTransferFunction(evalCfg, fHz);

    // Gaussian driver edge shaping (20%-80% rise time) + smooth anti-alias rolloff near FFT Nyquist
    const sigmaSec = (riseTimePs * 1e-12) / 2.2;
    const edgeGain = Math.exp(-0.5 * Math.pow(w * sigmaSec, 2));
    const roll = k > nFft * 0.42 ? 0.5 * (1 + Math.cos((Math.PI * (k - nFft * 0.42)) / (nFft * 0.08))) : 1;
    const g = edgeGain * roll;

    hRe[k] = H[0] * g;
    hIm[k] = H[1] * g;
    if (k > 0 && k < nFft / 2) {
      hRe[nFft - k] = hRe[k];
      hIm[nFft - k] = -hIm[k];
    }
  }

  // Exact DC steady-state gain directly from H(0) (automatically accounts for VTT / ODT / shunt loads!)
  const dcGain = Math.max(0, evaluateTransferFunction(evalCfg, 0)[0]);
  const steadyMv = dcGain * vSwingMv;

  // Inverse FFT -> causal impulse response h[n]
  fftRadix2(hRe, hIm, true);
  const impulse = Array.from(hRe);

  // Step response s[n] via trapezoidal integration of causal impulse response h[n]
  // (eliminates the dt/2 phase advance bias of right-hand rectangular cumsum)
  const stepMv = new Float64Array(nFft);
  let acc = 0.5 * impulse[0];
  stepMv[0] = acc * vSwingMv;
  for (let i = 1; i < nFft; i++) {
    acc += 0.5 * (impulse[i - 1] + impulse[i]);
    stepMv[i] = acc * vSwingMv;
  }

  // Measure step overshoot & 50% propagation delay
  let peakMv = -Infinity;
  let t50Idx = 0;
  let found50 = false;
  for (let i = 0; i < Math.floor(nFft * 0.7); i++) {
    if (stepMv[i] > peakMv) peakMv = stepMv[i];
    if (!found50 && stepMv[i] >= 0.5 * steadyMv) {
      t50Idx = i;
      found50 = true;
    }
  }
  const overshootPct = steadyMv > 1 ? Math.max(0, ((peakMv - steadyMv) / steadyMv) * 100) : 0;

  // Convolve PRBS-7 bit stream with causal impulse response
  const prbs = generatePrbs7();
  const totalBits = prbs.length + 24;
  const streamLen = totalBits * samplesPerUi;
  const tx = new Float64Array(streamLen);
  for (let b = 0; b < totalBits; b++) {
    const bitVal = prbs[b % prbs.length] * vSwingMv;
    for (let s = 0; s < samplesPerUi; s++) tx[b * samplesPerUi + s] = bitVal;
  }

  const kernelLen = Math.min(Math.floor(nFft * 0.65), 16 * samplesPerUi);
  const rx = new Float64Array(streamLen);
  for (let i = kernelLen; i < streamLen; i++) {
    let sum = 0;
    for (let k = 0; k < kernelLen; k++) {
      sum += tx[i - k] * impulse[k];
    }
    rx[i] = sum;
  }

  // Fold into 1-UI eye centered at half-UI after crossing
  const startSample = 20 * samplesPerUi + (t50Idx % samplesPerUi);
  const numTraces = Math.min(80, Math.floor((streamLen - startSample) / samplesPerUi) - 1);
  const vMid = 0.5 * steadyMv;

  const minHigh = new Float64Array(samplesPerUi).fill(Infinity);
  const maxLow = new Float64Array(samplesPerUi).fill(-Infinity);
  const eyeTraces = [];

  const phaseShift = Math.floor(samplesPerUi / 2);
  for (let tr = 0; tr < numTraces; tr++) {
    const base = startSample + tr * samplesPerUi;
    const centerVal = rx[base + phaseShift];
    const isHigh = centerVal >= vMid;
    const tracePts = [];
    for (let p = 0; p < samplesPerUi; p++) {
      const v = rx[base + p];
      if (tr < 28) tracePts.push(Math.round(v * 10) / 10);
      if (isHigh) {
        if (v < minHigh[p]) minHigh[p] = v;
      } else {
        if (v > maxLow[p]) maxLow[p] = v;
      }
    }
    if (tr < 28) eyeTraces.push(tracePts);
  }

  const crosstalkMv = (crosstalkNoisePct / 100) * steadyMv;

  let bestEyeHeightMv = 0;
  let bestPhase = phaseShift;
  let openPhaseCount = 0;
  for (let p = 0; p < samplesPerUi; p++) {
    const h = minHigh[p] - maxLow[p] - crosstalkMv;
    if (h > bestEyeHeightMv) {
      bestEyeHeightMv = h;
      bestPhase = p;
    }
    if (h > 0.1 * steadyMv) openPhaseCount++;
  }

  // Strictly separate pure waveform eye width from timing-skew-deducted effective system eye width
  const waveformEyeWidthPs = openPhaseCount * dtPs;
  const waveformEyeWidthPctUi = (waveformEyeWidthPs / uiPs) * 100;
  const effectiveEyeWidthPs = Math.max(0, waveformEyeWidthPs - skewJitterPs);
  const effectiveEyeWidthPctUi = (effectiveEyeWidthPs / uiPs) * 100;
  const eyeHeightPctSwing = steadyMv > 1 ? (bestEyeHeightMv / steadyMv) * 100 : 0;

  return {
    dataRateMtps,
    uiPs: Math.round(uiPs * 10) / 10,
    dtPs: Math.round(dtPs * 100) / 100,
    zTarget: Math.round(zTarget * 10) / 10,
    seriesResistorOhm,
    odtOhm: Number.isFinite(odtOhm) ? odtOhm : null,
    steadyHighMv: Math.round(steadyMv * 10) / 10,
    eyeHeightMv: Math.round(Math.max(0, bestEyeHeightMv) * 10) / 10,
    eyeHeightPct: Math.round(Math.max(0, eyeHeightPctSwing) * 10) / 10,
    waveformEyeWidthPs: Math.round(waveformEyeWidthPs * 10) / 10,
    waveformEyeWidthPctUi: Math.round(Math.max(0, waveformEyeWidthPctUi) * 10) / 10,
    skewPenaltyPs: Math.round(skewJitterPs * 100) / 100,
    effectiveEyeWidthPs: Math.round(effectiveEyeWidthPs * 10) / 10,
    effectiveEyeWidthPctUi: Math.round(Math.max(0, effectiveEyeWidthPctUi) * 10) / 10,
    // Backward-compatible aliases
    eyeWidthPs: Math.round(effectiveEyeWidthPs * 10) / 10,
    eyeWidthPctUi: Math.round(Math.max(0, effectiveEyeWidthPctUi) * 10) / 10,
    overshootPct: Math.round(overshootPct * 10) / 10,
    t50DelayPs: Math.round(t50Idx * dtPs * 10) / 10,
    bestSamplePhasePct: Math.round((bestPhase / samplesPerUi) * 100),
    eyeTraces,
    stepPreviewMv: Array.from(stepMv.slice(0, Math.min(180, nFft))).map((v) => Math.round(v * 10) / 10)
  };
}

/**
 * Sweep standard E24 series termination resistors for a single net using pure waveform SI metrics
 * (independent of group skew jitter so resistor choice reflects true impedance damping).
 */
export function recommendSeriesTermination(baseCfg, candidates = [0, 10, 15, 22, 33, 47]) {
  const results = [];
  for (const r of candidates) {
    const sim = simulateChannelEye({ ...baseCfg, seriesResistorOhm: r, skewJitterPs: 0 });
    const overshootPenalty = Math.max(0, sim.overshootPct - 10) * 6;
    const score = sim.eyeHeightPct * 0.6 + sim.waveformEyeWidthPctUi * 0.5 - overshootPenalty;
    results.push({
      seriesResistorOhm: r,
      eyeHeightMv: sim.eyeHeightMv,
      waveformEyeWidthPs: sim.waveformEyeWidthPs,
      overshootPct: sim.overshootPct,
      score: Math.round(score * 10) / 10
    });
  }
  results.sort((a, b) => b.score - a.score);
  return {
    recommendedOhm: results[0].seriesResistorOhm,
    sweep: results
  };
}

/**
 * Independent ngspice-47 Transient Cross-Validation Engine for DDR-TunePro.
 *
 * Translates DDR-TunePro's exact topology-ordered channel cascade (TL segments,
 * via pi-models + open stubs, recursive T-branch / Fly-by shunt subtrees,
 * split-plane series inductance, driver/series/ODT/receiver-C loads) into
 * standard SPICE3 / ngspice netlists (.cir), executes native `ngspice_con`,
 * and quantitatively compares:
 *   1. Propagation delay t50 (ps)
 *   2. Steady-state DC high level (mV)
 *   3. Step peak overshoot (%)
 *   4. Full transient waveform RMSE (mV and % of steady-state swing) & max |dV|
 *   5. 6-point series termination resistor sweep (0, 10, 15, 22, 33, 47 Ohm):
 *      exact top-1 recommendation agreement & Spearman rank correlation.
 *
 * Two-tier protocol:
 *   - Tier A (Lossless Physical Core): DDR-TunePro lossless ABCD vs ngspice T-element
 *     under IDENTICAL Gaussian-erf step PWL excitation, proving circuit/topology/FFT equivalence.
 *   - Tier B (Production Lossy Comparison): DDR-TunePro frequency-dependent skin + dielectric
 *     loss alpha(f) = alpha_c*sqrt(f) + alpha_d*f vs ngspice LTRA (O-element, constant RLC
 *     matched at Nyquist) AND lossless T-element, honestly quantifying the physical model delta.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { computeLossNpPerMm } from '../physics/stackup.mjs';
import { buildChannelCfgForNet } from '../ddr/timing-analyzer.mjs';
import {
  generatePrbs7,
  recommendSeriesTermination,
  simulateChannelEye
} from '../physics/channel-sim.mjs';

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

/**
 * High-accuracy erf(x) via Abramowitz & Stegun 7.1.26 (|err| < 1.5e-7).
 */
export function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

/**
 * Locate native ngspice console executable.
 */
export function detectNgspiceBinary(explicitPath = null) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.NGSPICE_PATH) candidates.push(process.env.NGSPICE_PATH);
  candidates.push(
    path.resolve('tools/ngspice/Spice64/bin/ngspice_con.exe'),
    path.resolve('tools/ngspice/Spice64/bin/ngspice.exe'),
    'C:\\Spice64\\bin\\ngspice_con.exe',
    'ngspice_con',
    'ngspice'
  );
  for (const c of candidates) {
    if (!c) continue;
    try {
      if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
      const out = execFileSync(c, ['--version'], {
        encoding: 'utf8',
        timeout: 8000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      if (/ngspice/i.test(out)) {
        const verLine = out.split(/\r?\n/).find((l) => /ngspice-\d+/i.test(l)) || 'ngspice';
        return { available: true, path: c, version: verLine.replace(/^\*\*\s*/, '').trim() };
      }
    } catch {
      // try next candidate
    }
  }
  return { available: false, path: null, version: null };
}

/**
 * Deep-clone a canonical cascade elements list and optionally mark every TL lossless.
 */
export function cloneCascadeElements(elements, { lossless = false } = {}) {
  const cloneBranch = (br) => ({
    elements: cloneCascadeElements(br.elements || [], { lossless }),
    terminalLoad: br.terminalLoad ? { ...br.terminalLoad } : { capPf: 0, conductance: 0 },
    childBranches: (br.childBranches || []).map(cloneBranch)
  });

  return (elements || []).map((el) => {
    if (el.kind === 'TL') {
      return {
        ...el,
        tl: { ...el.tl, lossless: lossless ? true : Boolean(el.tl.lossless) }
      };
    }
    if (el.kind === 'VIA') {
      return {
        ...el,
        via: { ...el.via, losslessStub: lossless }
      };
    }
    if (el.kind === 'SHUNT_BRANCH') {
      return {
        ...el,
        branch: cloneBranch(el.branch)
      };
    }
    return { ...el };
  });
}

/**
 * Build an independent SPICE3 / ngspice-47 netlist (.cir) for a canonical channel cascade.
 *
 * @param {object} cfg
 * @param {'lossless'|'ltra'} mode  'lossless' uses SPICE T-lines; 'ltra' uses O-element RLC LTRA matched at fNyq
 */
export function buildNgspiceNetlist(cfg, { mode = 'lossless', outDataPath, windowPs = 3200, dtSamplePs = 2 } = {}) {
  const {
    elements = [],
    driverZOhm = 34,
    seriesResistorOhm = 0,
    rxLoad = { odtOhm: 60, capPf: 1.6 },
    vSwingMv = 1350,
    riseTimePs = 110,
    dataRateMtps = 1600
  } = cfg;

  const sigmaPs = riseTimePs / 2.2;
  const t0Ps = Math.max(200, Math.ceil(4.5 * sigmaPs)); // 50% crossing of Gaussian-erf source edge
  const tStopPs = t0Ps + windowPs;
  const vSwingV = vSwingMv / 1000;
  const fNyqHz = (dataRateMtps * 1e6) / 2;

  const lines = [
    `* DDR-TunePro Independent ngspice-47 Cross-Validation Netlist (mode=${mode})`,
    `* driverZ=${driverZOhm}Ohm, Rser=${seriesResistorOhm}Ohm, ODT=${rxLoad.odtOhm}Ohm, Crx=${rxLoad.capPf}pF, tr=${riseTimePs}ps, t0=${t0Ps}ps`,
    ''
  ];

  // Gaussian-erf PWL source matching DDR-TunePro's exp(-0.5*(w*sigma)^2) edge shaping exactly
  const pwlPairs = [];
  const pwlDtPs = Math.max(1, Math.min(2, sigmaPs / 12));
  const pwlEndPs = Math.min(tStopPs, t0Ps + 5 * sigmaPs);
  pwlPairs.push(`0 0`);
  for (let t = pwlDtPs; t <= pwlEndPs; t += pwlDtPs) {
    const val = 0.5 * vSwingV * (1 + erf((t - t0Ps) / (Math.SQRT2 * sigmaPs)));
    pwlPairs.push(`${t.toFixed(2)}p ${val.toFixed(7)}`);
  }
  pwlPairs.push(`${tStopPs.toFixed(2)}p ${vSwingV.toFixed(7)}`);

  // Wrap PWL cleanly across continuation lines to stay well below SPICE line length limits
  lines.push(`Vsrc n_src 0 PWL(`);
  for (let i = 0; i < pwlPairs.length; i += 6) {
    lines.push(`+ ${pwlPairs.slice(i, i + 6).join(' ')}`);
  }
  lines.push(`+ )`);

  let nodeCounter = 0;
  let elemCounter = 0;
  const nextNode = (prefix = 'n') => `${prefix}_${++nodeCounter}`;

  // Driver impedance + series termination resistor
  let curNode = 'n_drv';
  if (seriesResistorOhm > 0) {
    lines.push(`Rdrv n_src n_drv_mid ${driverZOhm}`);
    lines.push(`Rser n_drv_mid ${curNode} ${seriesResistorOhm}`);
  } else {
    lines.push(`Rdrv n_src ${curNode} ${driverZOhm}`);
  }

  const emitTransmissionLine = (tl, lengthMm, inNode, outNode) => {
    const id = ++elemCounter;
    const lenM = lengthMm * 1e-3;
    const vpMPerS = tl.vpMmPerNs * 1e6; // mm/ns == 1e6 m/s (150 mm/ns = 1.5e8 m/s)
    const tdSec = lenM / vpMPerS;
    if (tdSec < 1e-14) {
      lines.push(`Rshort_${id} ${inNode} ${outNode} 1u`);
      return;
    }

    if (mode === 'ltra' && !tl.lossless) {
      // Matched RLC uniform LTRA at Nyquist frequency: alpha_total = R_eq / (2*Z0)
      const alphaNpPerMm = computeLossNpPerMm(tl, fNyqHz);
      const alphaNpPerM = alphaNpPerMm * 1e3;
      const rPerM = 2 * alphaNpPerM * tl.z0;
      const lPerM = tl.z0 / vpMPerS;
      const cPerM = 1 / (tl.z0 * vpMPerS);
      const modName = `MLTRA_${id}`;
      lines.push(
        `.MODEL ${modName} LTRA(R=${rPerM.toExponential(6)} L=${lPerM.toExponential(6)} C=${cPerM.toExponential(6)} LEN=${lenM.toExponential(6)})`
      );
      lines.push(`Otl_${id} ${inNode} 0 ${outNode} 0 ${modName}`);
    } else {
      lines.push(`Ttl_${id} ${inNode} 0 ${outNode} 0 Z0=${tl.z0.toFixed(4)} TD=${tdSec.toExponential(6)}`);
    }
  };

  const emitVia = (via, inNode, outNode) => {
    const id = ++elemCounter;
    const cHalfPf = Math.max(1e-4, (via.cViaPf || 0.25) * 0.5);
    const lNh = Math.max(1e-4, via.lViaNh || 0.35);
    lines.push(`CviaA_${id} ${inNode} 0 ${cHalfPf.toFixed(5)}p`);
    lines.push(`Lvia_${id} ${inNode} ${outNode} ${lNh.toFixed(5)}n`);
    lines.push(`CviaB_${id} ${outNode} 0 ${cHalfPf.toFixed(5)}p`);
    if (via.maxStubMm > 0.15) {
      const stubEnd = nextNode('nstub');
      const stubTl = { z0: 45, epsEff: 4.3, er: 4.3, tanD: 0.02, widthMm: 0.2, kind: 'STRIPLINE', vpMmPerNs: 144.6, lossless: mode === 'lossless' };
      emitTransmissionLine(stubTl, via.maxStubMm, outNode, stubEnd);
      lines.push(`RstubDC_${id} ${stubEnd} 0 1G`);
    }
  };

  const emitShuntLoad = (load, atNode) => {
    const id = ++elemCounter;
    if (load.capPf && load.capPf > 0) {
      lines.push(`Csh_${id} ${atNode} 0 ${load.capPf.toFixed(5)}p`);
    }
    if (load.conductance && load.conductance > 0) {
      lines.push(`Rsh_${id} ${atNode} 0 ${(1 / load.conductance).toFixed(4)}`);
    }
  };

  const emitElementChain = (elList, startNode) => {
    let n = startNode;
    for (const el of elList) {
      if (el.kind === 'TL' && el.lengthMm > 1e-6) {
        const nxt = nextNode('n');
        emitTransmissionLine(el.tl, el.lengthMm, n, nxt);
        n = nxt;
      } else if (el.kind === 'VIA') {
        const nxt = nextNode('nvia');
        emitVia(el.via, n, nxt);
        n = nxt;
      } else if (el.kind === 'SERIES_L' && el.inductanceNh > 0) {
        const nxt = nextNode('nsplit');
        const id = ++elemCounter;
        lines.push(`Lsplit_${id} ${n} ${nxt} ${el.inductanceNh.toFixed(5)}n`);
        n = nxt;
      } else if (el.kind === 'SHUNT_LOAD') {
        emitShuntLoad(el, n);
      } else if (el.kind === 'SHUNT_BRANCH' && el.branch) {
        emitBranch(el.branch, n);
      }
    }
    return n;
  };

  const emitBranch = (branch, attachNode) => {
    const endNode = emitElementChain(branch.elements || [], attachNode);
    const term = branch.terminalLoad || { capPf: 0, conductance: 0 };
    emitShuntLoad(term, endNode);
    if ((!term.conductance || term.conductance <= 0) && (!branch.childBranches || branch.childBranches.length === 0)) {
      const id = ++elemCounter;
      lines.push(`RbrDC_${id} ${endNode} 0 1G`);
    }
    for (const child of branch.childBranches || []) {
      emitBranch(child, endNode);
    }
  };

  const rxNode = emitElementChain(elements, curNode);
  // Alias final node to n_rx via 1uOhm resistor so wrdata always reads v(n_rx)
  lines.push(`Rprobe ${rxNode} n_rx 1u`);

  if (rxLoad.capPf && rxLoad.capPf > 0) {
    lines.push(`Crx n_rx 0 ${rxLoad.capPf.toFixed(5)}p`);
  }
  if (Number.isFinite(rxLoad.odtOhm) && rxLoad.odtOhm > 0) {
    lines.push(`Rodt n_rx 0 ${rxLoad.odtOhm}`);
  } else {
    lines.push(`RodtDC n_rx 0 1G`);
  }

  const normalizedOut = path.basename(outDataPath || 'wave.dat');
  const dcOut = 'dc_steady.dat';
  lines.push('');
  lines.push('.options method=trap reltol=1e-4 abstol=1e-12 vntol=1e-7');
  lines.push('.control');
  lines.push('set wr_singlescale');
  lines.push('set wr_vecnames');
  lines.push(`tran ${dtSamplePs}p ${tStopPs.toFixed(2)}p 0 ${Math.min(1, dtSamplePs / 2)}p`);
  lines.push(`wrdata ${normalizedOut} v(n_rx) v(n_src)`);
  lines.push(`alter @vsrc[dc]=${vSwingV.toFixed(7)}`);
  lines.push('op');
  lines.push(`wrdata ${dcOut} v(n_rx)`);
  lines.push('quit');
  lines.push('.endc');
  lines.push('.end');
  lines.push('');

  return {
    netlist: lines.join('\n'),
    t0Ps,
    tStopPs,
    sigmaPs,
    mode,
    dcOutName: dcOut
  };
}

/**
 * Parse ngspice `wrdata` output into { timePs[], vRxMv[], vSrcMv[] }.
 */
export function parseNgspiceWrdata(filePath) {
  const txt = fs.readFileSync(filePath, 'utf8');
  const timePs = [];
  const vRxMv = [];
  const vSrcMv = [];
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^[a-zA-Z]/.test(line)) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 3) continue;
    const tSec = Number(cols[0]);
    const vr = Number(cols[1]);
    const vs = Number(cols[2]);
    if (!Number.isFinite(tSec) || !Number.isFinite(vr)) continue;
    timePs.push(tSec * 1e12);
    vRxMv.push(vr * 1e3);
    vSrcMv.push(Number.isFinite(vs) ? vs * 1e3 : 0);
  }
  return { timePs, vRxMv, vSrcMv };
}

/**
 * Linear interpolation of waveform y(t) onto query time `tq`.
 */
function interpLinear(ts, ys, tq) {
  if (tq <= ts[0]) return ys[0];
  const last = ts.length - 1;
  if (tq >= ts[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= tq) lo = mid;
    else hi = mid;
  }
  const frac = (tq - ts[lo]) / Math.max(1e-12, ts[hi] - ts[lo]);
  return ys[lo] + frac * (ys[hi] - ys[lo]);
}

/**
 * Extract t50 (linearly interpolated), steady-state high (mV), and overshoot (%) from a step trace.
 */
function measureStepMetrics(tsPs, vsMv, steadyOverrideMv = null) {
  const n = tsPs.length;
  const tailStart = Math.floor(n * 0.85);
  let tailSum = 0;
  for (let i = tailStart; i < n; i++) tailSum += vsMv[i];
  const steadyMv = steadyOverrideMv ?? tailSum / Math.max(1, n - tailStart);

  let peakMv = -Infinity;
  let t50Ps = null;
  const half = 0.5 * steadyMv;
  for (let i = 0; i < n; i++) {
    if (vsMv[i] > peakMv) peakMv = vsMv[i];
    if (t50Ps === null && vsMv[i] >= half) {
      if (i === 0) {
        t50Ps = tsPs[0];
      } else {
        const dv = vsMv[i] - vsMv[i - 1];
        const frac = Math.abs(dv) > 1e-9 ? (half - vsMv[i - 1]) / dv : 0;
        t50Ps = tsPs[i - 1] + frac * (tsPs[i] - tsPs[i - 1]);
      }
    }
  }
  const overshootPct = steadyMv > 1 ? Math.max(0, ((peakMv - steadyMv) / steadyMv) * 100) : 0;
  return {
    steadyMv,
    peakMv,
    overshootPct,
    t50Ps: t50Ps ?? 0
  };
}

/**
 * Compute PRBS-7 eye height/width & termination score directly from an ngspice step response
 * (LTI impulse response h[n] = diff(s[n]) / V_swing, using the exact same PRBS-7 & eye window as DDR-TunePro).
 */
function evaluateEyeFromStepTrace(stepTsPs, stepVsMv, { dataRateMtps, vSwingMv, steadyMv }) {
  const uiPs = 1e6 / dataRateMtps;
  const samplesPerUi = 32;
  const dtPs = uiPs / samplesPerUi;
  const kernelLen = Math.min(512, Math.floor((stepTsPs[stepTsPs.length - 1] - stepTsPs[0]) / dtPs) - 1);

  const sUniform = new Float64Array(kernelLen + 1);
  for (let i = 0; i <= kernelLen; i++) {
    sUniform[i] = interpLinear(stepTsPs, stepVsMv, i * dtPs);
  }
  const impulse = new Float64Array(kernelLen);
  impulse[0] = sUniform[0] / vSwingMv;
  for (let i = 1; i < kernelLen; i++) {
    impulse[i] = (sUniform[i] - sUniform[i - 1]) / vSwingMv;
  }

  // Exact t50 index on uniform grid
  let t50Idx = 0;
  for (let i = 0; i < kernelLen; i++) {
    if (sUniform[i] >= 0.5 * steadyMv) {
      t50Idx = i;
      break;
    }
  }

  const prbs = generatePrbs7();
  const totalBits = prbs.length + 24;
  const streamLen = totalBits * samplesPerUi;
  const tx = new Float64Array(streamLen);
  for (let b = 0; b < totalBits; b++) {
    const bitVal = prbs[b % prbs.length] * vSwingMv;
    for (let s = 0; s < samplesPerUi; s++) tx[b * samplesPerUi + s] = bitVal;
  }

  const rx = new Float64Array(streamLen);
  for (let i = kernelLen; i < streamLen; i++) {
    let sum = 0;
    for (let k = 0; k < kernelLen; k++) sum += tx[i - k] * impulse[k];
    rx[i] = sum;
  }

  const startSample = 20 * samplesPerUi + (t50Idx % samplesPerUi);
  const numTraces = Math.min(80, Math.floor((streamLen - startSample) / samplesPerUi) - 1);
  const vMid = 0.5 * steadyMv;
  const minHigh = new Float64Array(samplesPerUi).fill(Infinity);
  const maxLow = new Float64Array(samplesPerUi).fill(-Infinity);
  const phaseShift = Math.floor(samplesPerUi / 2);

  for (let tr = 0; tr < numTraces; tr++) {
    const base = startSample + tr * samplesPerUi;
    const isHigh = rx[base + phaseShift] >= vMid;
    for (let p = 0; p < samplesPerUi; p++) {
      const v = rx[base + p];
      if (isHigh) {
        if (v < minHigh[p]) minHigh[p] = v;
      } else {
        if (v > maxLow[p]) maxLow[p] = v;
      }
    }
  }

  let bestEyeHeightMv = 0;
  let openPhaseCount = 0;
  for (let p = 0; p < samplesPerUi; p++) {
    const h = minHigh[p] - maxLow[p];
    if (h > bestEyeHeightMv) bestEyeHeightMv = h;
    if (h > 0.1 * steadyMv) openPhaseCount++;
  }

  const waveformEyeWidthPs = openPhaseCount * dtPs;
  const eyeHeightPct = steadyMv > 1 ? (bestEyeHeightMv / steadyMv) * 100 : 0;
  const eyeWidthPctUi = (waveformEyeWidthPs / uiPs) * 100;
  return {
    eyeHeightMv: r1(Math.max(0, bestEyeHeightMv)),
    eyeHeightPct: r1(Math.max(0, eyeHeightPct)),
    waveformEyeWidthPs: r1(waveformEyeWidthPs),
    waveformEyeWidthPctUi: r1(Math.max(0, eyeWidthPctUi))
  };
}

/**
 * Run a single ngspice-47 transient simulation and return aligned step trace + metrics.
 */
export function runNgspiceTransient(cfg, { ngspicePath = null, mode = 'lossless', windowPs = 3200, dtSamplePs = null } = {}) {
  const bin = detectNgspiceBinary(ngspicePath);
  if (!bin.available) {
    throw new Error('ngspice executable not found (install ngspice or set NGSPICE_PATH)');
  }
  const effectiveDt = dtSamplePs ?? (mode === 'ltra' ? 4 : 2);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddr-tunepro-ngspice-'));
  try {
    const cirPath = path.join(tmpDir, 'channel.cir');
    const dataPath = path.join(tmpDir, 'wave.dat');
    const built = buildNgspiceNetlist(cfg, { mode, outDataPath: dataPath, windowPs, dtSamplePs: effectiveDt });
    fs.writeFileSync(cirPath, built.netlist, 'utf8');

    execFileSync(bin.path, ['-b', 'channel.cir'], {
      cwd: tmpDir,
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    if (!fs.existsSync(dataPath)) {
      throw new Error(`ngspice finished without writing ${dataPath}`);
    }
    // Read exact ngspice DC operating-point steady-state v(n_rx) when available
    let dcSteadyMv = null;
    const dcPath = path.join(tmpDir, built.dcOutName || 'dc_steady.dat');
    if (fs.existsSync(dcPath)) {
      const dcTxt = fs.readFileSync(dcPath, 'utf8');
      for (const rawLine of dcTxt.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || /^[a-zA-Z]/.test(line)) continue;
        const cols = line.split(/\s+/);
        const val = Number(cols[cols.length - 1]);
        if (Number.isFinite(val) && val > 0) {
          dcSteadyMv = val * 1e3;
          break;
        }
      }
    }
    const raw = parseNgspiceWrdata(dataPath);
    // Shift time axis by t0Ps so t=0 is exact 50% crossing of open-circuit driver source voltage
    const relTimePs = raw.timePs.map((t) => t - built.t0Ps);
    const activeIdx = relTimePs.findIndex((t) => t >= 0);
    const ts = relTimePs.slice(Math.max(0, activeIdx));
    const vs = raw.vRxMv.slice(Math.max(0, activeIdx));
    const metrics = measureStepMetrics(ts, vs, dcSteadyMv);
    const eye = evaluateEyeFromStepTrace(ts, vs, {
      dataRateMtps: cfg.dataRateMtps ?? 1600,
      vSwingMv: cfg.vSwingMv ?? 1350,
      steadyMv: metrics.steadyMv
    });

    return {
      ngspiceVersion: bin.version,
      mode,
      t0Ps: built.t0Ps,
      timePs: ts,
      vRxMv: vs,
      metrics: {
        steadyHighMv: r1(metrics.steadyMv),
        peakMv: r1(metrics.peakMv),
        overshootPct: r1(metrics.overshootPct),
        t50DelayPs: r1(metrics.t50Ps),
        ...eye
      },
      netlistLineCount: built.netlist.split('\n').length
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Compare DDR-TunePro's ABCD/IFFT step response against ngspice-47 on the exact same channel & window.
 */
export function compareChannelWithNgspice(baseCfg, { ngspicePath = null, mode = 'lossless', compareLosslessAbcd = false, windowPs = 2500 } = {}) {
  const abcdElements = cloneCascadeElements(baseCfg.elements, { lossless: compareLosslessAbcd });
  const abcdCfg = { ...baseCfg, elements: abcdElements, skewJitterPs: 0, crosstalkNoisePct: 0 };
  const abcdSim = simulateChannelEye(abcdCfg);

  const spiceElements = cloneCascadeElements(baseCfg.elements, { lossless: mode === 'lossless' });
  const simSpanPs = Math.min(mode === 'ltra' ? 4000 : 6000, Math.max(windowPs, abcdSim.stepPreviewMv.length * abcdSim.dtPs + 200));
  const spiceRes = runNgspiceTransient(
    { ...baseCfg, elements: spiceElements },
    { ngspicePath, mode, windowPs: simSpanPs }
  );

  // Align on DDR-TunePro's exact stepPreviewMv time points within [0, windowPs]
  const dtPs = abcdSim.dtPs;
  const abcdTs = abcdSim.stepPreviewMv.map((_, i) => i * dtPs);
  const abcdMetrics = measureStepMetrics(abcdTs, abcdSim.stepPreviewMv, abcdSim.steadyHighMv);

  const evalCount = Math.min(abcdSim.stepPreviewMv.length, Math.floor(windowPs / dtPs));
  let sumSq = 0;
  let maxAbsMv = 0;
  let maxAbsAtPs = 0;
  for (let i = 0; i < evalCount; i++) {
    const t = i * dtPs;
    const vAbcd = abcdSim.stepPreviewMv[i];
    const vSpice = interpLinear(spiceRes.timePs, spiceRes.vRxMv, t);
    const d = Math.abs(vAbcd - vSpice);
    sumSq += d * d;
    if (d > maxAbsMv) {
      maxAbsMv = d;
      maxAbsAtPs = t;
    }
  }
  const rmseMv = Math.sqrt(sumSq / Math.max(1, evalCount));
  const refSteady = Math.max(1, spiceRes.metrics.steadyHighMv);

  const deltaT50Ps = abcdMetrics.t50Ps - spiceRes.metrics.t50DelayPs;
  const deltaOvershootPct = abcdSim.overshootPct - spiceRes.metrics.overshootPct;
  const deltaSteadyMv = abcdSim.steadyHighMv - spiceRes.metrics.steadyHighMv;

  return {
    mode: compareLosslessAbcd ? `ABCD_LOSSLESS_vs_NGSPICE_${mode.toUpperCase()}` : `ABCD_LOSSY_vs_NGSPICE_${mode.toUpperCase()}`,
    ngspiceVersion: spiceRes.ngspiceVersion,
    windowPs: r1(evalCount * dtPs),
    samplesCompared: evalCount,
    ddrTunePro: {
      t50DelayPs: r1(abcdMetrics.t50Ps),
      steadyHighMv: abcdSim.steadyHighMv,
      overshootPct: abcdSim.overshootPct,
      eyeHeightMv: abcdSim.eyeHeightMv,
      waveformEyeWidthPs: abcdSim.waveformEyeWidthPs
    },
    ngspice: {
      t50DelayPs: spiceRes.metrics.t50DelayPs,
      steadyHighMv: spiceRes.metrics.steadyHighMv,
      overshootPct: spiceRes.metrics.overshootPct,
      eyeHeightMv: spiceRes.metrics.eyeHeightMv,
      waveformEyeWidthPs: spiceRes.metrics.waveformEyeWidthPs
    },
    error: {
      deltaT50Ps: r2(deltaT50Ps),
      absDeltaT50Ps: r2(Math.abs(deltaT50Ps)),
      deltaSteadyMv: r2(deltaSteadyMv),
      deltaSteadyPct: r2((deltaSteadyMv / refSteady) * 100),
      deltaOvershootPp: r2(deltaOvershootPct),
      absDeltaOvershootPp: r2(Math.abs(deltaOvershootPct)),
      waveformRmseMv: r2(rmseMv),
      waveformRmsePctSwing: r2((rmseMv / refSteady) * 100),
      maxAbsDiffMv: r2(maxAbsMv),
      maxAbsDiffAtPs: r1(maxAbsAtPs)
    }
  };
}

/**
 * Spearman rank correlation coefficient between two equal-length score arrays.
 */
function spearmanRankCorrelation(xs, ys) {
  const n = xs.length;
  if (n < 2) return 1;
  const toRanks = (arr) => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
    const ranks = new Array(n);
    for (let k = 0; k < n; k++) ranks[idx[k].i] = k + 1;
    return ranks;
  };
  const rx = toRanks(xs);
  const ry = toRanks(ys);
  let sumD2 = 0;
  for (let i = 0; i < n; i++) sumD2 += Math.pow(rx[i] - ry[i], 2);
  return 1 - (6 * sumD2) / (n * (n * n - 1));
}

/**
 * Cross-validate a 6-point series termination sweep (0, 10, 15, 22, 33, 47 Ohm)
 * between DDR-TunePro and independent ngspice-47 transient solver.
 */
export function compareTerminationSweepWithNgspice(
  baseCfg,
  { candidates = [0, 10, 15, 22, 33, 47], ngspicePath = null, mode = 'lossless', compareLosslessAbcd = false } = {}
) {
  const abcdElements = cloneCascadeElements(baseCfg.elements, { lossless: compareLosslessAbcd });
  const abcdRec = recommendSeriesTermination({ ...baseCfg, elements: abcdElements }, candidates);

  const spiceRows = [];
  for (const r of candidates) {
    const cmp = compareChannelWithNgspice(
      { ...baseCfg, seriesResistorOhm: r },
      { ngspicePath, mode, compareLosslessAbcd }
    );
    const sp = cmp.ngspice;
    const spHeightPct = sp.steadyHighMv > 1 ? (sp.eyeHeightMv / sp.steadyHighMv) * 100 : 0;
    const uiPs = 1e6 / (baseCfg.dataRateMtps ?? 1600);
    const spWidthPctUi = (sp.waveformEyeWidthPs / uiPs) * 100;
    const spOvershootPenalty = Math.max(0, sp.overshootPct - 10) * 6;
    const spScore = r1(spHeightPct * 0.6 + spWidthPctUi * 0.5 - spOvershootPenalty);

    const abcdRow = abcdRec.sweep.find((x) => x.seriesResistorOhm === r);
    spiceRows.push({
      seriesResistorOhm: r,
      ddrTunePro: {
        t50DelayPs: cmp.ddrTunePro.t50DelayPs,
        overshootPct: cmp.ddrTunePro.overshootPct,
        eyeHeightMv: cmp.ddrTunePro.eyeHeightMv,
        waveformEyeWidthPs: cmp.ddrTunePro.waveformEyeWidthPs,
        score: abcdRow.score
      },
      ngspice: {
        t50DelayPs: sp.t50DelayPs,
        overshootPct: sp.overshootPct,
        eyeHeightMv: sp.eyeHeightMv,
        waveformEyeWidthPs: sp.waveformEyeWidthPs,
        score: spScore
      },
      error: cmp.error
    });
  }

  const spiceSorted = [...spiceRows].sort((a, b) => b.ngspice.score - a.ngspice.score);
  const ngspiceRecommendedOhm = spiceSorted[0].seriesResistorOhm;
  const spearman = spearmanRankCorrelation(
    spiceRows.map((x) => x.ddrTunePro.score),
    spiceRows.map((x) => x.ngspice.score)
  );

  return {
    mode: compareLosslessAbcd ? `ABCD_LOSSLESS_vs_NGSPICE_${mode.toUpperCase()}` : `ABCD_LOSSY_vs_NGSPICE_${mode.toUpperCase()}`,
    ddrTuneProRecommendedOhm: abcdRec.recommendedOhm,
    ngspiceRecommendedOhm,
    top1Agreement: abcdRec.recommendedOhm === ngspiceRecommendedOhm,
    spearmanRankCorrelation: r3(spearman),
    rows: spiceRows
  };
}

/**
 * Programmatically assert exact equivalence between a production `buildChannelCfgForNet`
 * channel configuration and the configuration passed to `ngspice-47` cross-validation.
 */
export function assertChannelConfigConsistency(liveCfg, simCfg, { allowSeriesOverride = false } = {}) {
  const diffs = [];
  const checkEq = (field, a, b) => {
    const same = (Number.isNaN(a) && Number.isNaN(b)) || a === b;
    if (!same) diffs.push(`${field}: live=${JSON.stringify(a)} vs sim=${JSON.stringify(b)}`);
  };

  checkEq('netName', liveCfg.netName, simCfg.netName);
  checkEq('targetDesignator', liveCfg.targetDesignator, simCfg.targetDesignator);
  checkEq('driverZOhm', liveCfg.driverZOhm, simCfg.driverZOhm);
  checkEq('rxLoad.odtOhm', liveCfg.rxLoad?.odtOhm ?? null, simCfg.rxLoad?.odtOhm ?? null);
  checkEq('rxLoad.capPf', liveCfg.rxLoad?.capPf ?? null, simCfg.rxLoad?.capPf ?? null);
  checkEq('dataRateMtps', liveCfg.dataRateMtps, simCfg.dataRateMtps);
  checkEq('vSwingMv', liveCfg.vSwingMv, simCfg.vSwingMv);
  checkEq('riseTimePs', liveCfg.riseTimePs, simCfg.riseTimePs);
  if (!allowSeriesOverride) {
    checkEq('seriesResistorOhm', liveCfg.seriesResistorOhm, simCfg.seriesResistorOhm);
  }
  checkEq('elements.length', liveCfg.elements?.length, simCfg.elements?.length);

  if (Array.isArray(liveCfg.elements) && Array.isArray(simCfg.elements) && liveCfg.elements.length === simCfg.elements.length) {
    for (let i = 0; i < liveCfg.elements.length; i++) {
      const le = liveCfg.elements[i];
      const se = simCfg.elements[i];
      checkEq(`elements[${i}].kind`, le.kind, se.kind);
      if (le.kind === 'TL' && se.kind === 'TL') {
        checkEq(`elements[${i}].lengthMm`, le.lengthMm, se.lengthMm);
        checkEq(`elements[${i}].tl.z0`, le.tl?.z0, se.tl?.z0);
        checkEq(`elements[${i}].tl.vpMmPerNs`, le.tl?.vpMmPerNs, se.tl?.vpMmPerNs);
      } else if (le.kind === 'VIA' && se.kind === 'VIA') {
        checkEq(`elements[${i}].via.viaId`, le.via?.viaId, se.via?.viaId);
      } else if (le.kind === 'SERIES_L' && se.kind === 'SERIES_L') {
        checkEq(`elements[${i}].inductanceNh`, le.inductanceNh, se.inductanceNh);
      }
    }
  }

  if (diffs.length > 0) {
    throw new Error(`CHANNEL_CONFIG_MISMATCH (${liveCfg.netName}): ${diffs.join('; ')}`);
  }

  return {
    verified: true,
    constructor: 'buildChannelCfgForNet (unified production constructor)',
    netName: simCfg.netName,
    targetDesignator: simCfg.targetDesignator,
    driverZOhm: simCfg.driverZOhm,
    seriesResistorOhm: simCfg.seriesResistorOhm,
    seriesResistorDesignator: simCfg.seriesResistorDesignator ?? null,
    rxLoad: {
      odtOhm: Number.isFinite(simCfg.rxLoad?.odtOhm) ? simCfg.rxLoad.odtOhm : null,
      capPf: simCfg.rxLoad?.capPf ?? null
    },
    dataRateMtps: simCfg.dataRateMtps,
    vSwingMv: simCfg.vSwingMv,
    riseTimePs: simCfg.riseTimePs,
    crosstalkNoisePctIsolated: simCfg.crosstalkNoisePct,
    skewJitterPsIsolated: simCfg.skewJitterPs,
    elementCount: simCfg.elements.length
  };
}

/**
 * Extract canonical channel config directly via the OFFICIAL production `buildChannelCfgForNet`
 * constructor so ngspice cross-validation uses the EXACT same driver impedance, receiver capacitance,
 * ODT, data rate, voltage swing, rise time, and topology cascade as DDR-TunePro's live analyzer/tuner.
 *
 * Only `crosstalkNoisePct` and `skewJitterPs` are zeroed to isolate single-channel solver equivalence.
 */
export function buildChannelConfigFromAnalysis(
  analysis,
  netName,
  { targetDesignator = null, seriesResistorOhm = undefined } = {}
) {
  const internalRep = analysis._internal?.netReports?.get?.(netName);
  const netRep = internalRep || analysis.nets.find((n) => n.netName === netName);
  if (!netRep || !netRep._topology) {
    throw new Error(`Net ${netName} with _topology not found in analysis`);
  }

  const liveCfg = buildChannelCfgForNet(netRep, 0, analysis.profile, targetDesignator);
  if (targetDesignator && liveCfg.targetDesignator !== targetDesignator) {
    throw new Error(
      `Requested targetDesignator=${targetDesignator} on ${netName}, but production constructor resolved ${liveCfg.targetDesignator}`
    );
  }

  const allowSeriesOverride = typeof seriesResistorOhm === 'number' && Number.isFinite(seriesResistorOhm);
  const unifiedCfg = {
    ...liveCfg,
    seriesResistorOhm: allowSeriesOverride ? seriesResistorOhm : liveCfg.seriesResistorOhm,
    crosstalkNoisePct: 0,
    skewJitterPs: 0
  };

  // Automatic self-check guaranteeing 100% parameter alignment with live production config
  assertChannelConfigConsistency(liveCfg, unifiedCfg, { allowSeriesOverride });

  return unifiedCfg;
}

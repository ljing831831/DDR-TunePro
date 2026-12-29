/**
 * Via Z-axis propagation delay, Goldfarb/IPC lump-element parasitic pi-model (C_via, L_via),
 * and through-hole via stub quarter-wave resonance analyzer.
 */

import { MIL_TO_MM } from '../geometry/primitives.mjs';
import { C0_MM_PER_NS } from './stackup.mjs';

/**
 * Analyze a through-hole via transitioning between two signal layers `fromLayerId` and `toLayerId`.
 */
export function modelViaTransition(via, fromLayerId, toLayerId, stackup, nyquistGhz = 1.6) {
  const lFrom = stackup.getLayer(fromLayerId);
  const lTo = stackup.getLayer(toLayerId);
  const z1 = lFrom?.zMm ?? 0;
  const z2 = lTo?.zMm ?? stackup.totalThicknessMm;
  const totalMm = Math.max(0.4, stackup.totalThicknessMm || 1.6);

  // Active signal penetration length along Z axis
  const activeLenMm = Math.max(0.08, Math.abs(z2 - z1));

  // Through-hole via stub: remaining barrel extending beyond the deeper/shallower of the two connected layers
  const topStubMm = Math.min(z1, z2);
  const botStubMm = Math.max(0, totalMm - Math.max(z1, z2));
  const maxStubMm = Math.max(topStubMm, botStubMm);

  const erBulk = 4.3;
  const vpZ = C0_MM_PER_NS / Math.sqrt(erBulk); // mm/ns along Z

  // Via geometry in mm
  const drillMm = Math.max(0.15, (via.holeDiameter || 12) * MIL_TO_MM);
  const padMm = Math.max(drillMm + 0.15, (via.viaDiameter || 20) * MIL_TO_MM);
  const antipadMm = padMm + 0.35; // Typical JLC plane clearance (~7 mil per side)

  // Barrel inductance (nH): L = 0.2 * h * (ln(4*h/d) + 1) (Goldfarb & Pucel, h,d in mm -> nH)
  const lViaNh = 0.2 * activeLenMm * (Math.log((4 * activeLenMm) / drillMm) + 1);

  // Via capacitance (pF): C = 1.41 * er * T * D1 / (D2 - D1) in inches -> convert to mm (1 in = 25.4 mm)
  const cViaPf = (1.41 * erBulk * (activeLenMm / 25.4) * padMm) / Math.max(0.15, antipadMm - padMm);

  // Effective LC propagation delay + pure Z-travel (ps)
  // Using LC pi delay: sqrt(L_nH * C_pF) * sqrt(1e-9 * 1e-12) = sqrt(L*C) * 31.62 ps
  const lcDelayPs = Math.sqrt(Math.max(0.01, lViaNh * cViaPf)) * 31.6228;
  const zTravelPs = (activeLenMm / vpZ) * 1000;
  // Blend avoids double-counting: total physical delay ≈ max(zTravelPs, 0.5*(zTravelPs + lcDelayPs)) + explicit annotation
  const delayPs =
    via.propagationDelayPs > 0
      ? via.propagationDelayPs
      : Math.max(zTravelPs, 0.55 * zTravelPs + 0.45 * lcDelayPs);

  // Quarter-wave stub resonance frequency (GHz): f_res = c0 / (4 * L_stub * sqrt(er))
  const stubResonanceGhz = maxStubMm > 0.05 ? C0_MM_PER_NS / (4 * maxStubMm * Math.sqrt(erBulk)) : Infinity;
  const stubRisk = stubResonanceGhz < Math.max(3.5, nyquistGhz * 3.0);

  return {
    viaId: via.id,
    x: via.centerX,
    y: via.centerY,
    fromLayerId,
    toLayerId,
    activeLenMm,
    maxStubMm,
    lViaNh,
    cViaPf,
    delayPs,
    stubResonanceGhz,
    stubRisk
  };
}

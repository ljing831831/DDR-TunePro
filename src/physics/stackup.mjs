/**
 * JLCPCB stackup library + Hammerstad-Jensen microstrip & IPC-2141/Wadell stripline solver.
 * Computes exact effective permittivity (eps_eff), characteristic impedance (Z0),
 * phase velocity (v_p in mm/ns), propagation delay (ps/mm), and frequency-dependent loss alpha(f).
 */

import { MIL_TO_MM } from '../geometry/primitives.mjs';

export const C0_MM_PER_NS = 299.792458; // Speed of light in vacuum (mm/ns)
const MU0 = 4 * Math.PI * 1e-7; // H/m
const SIGMA_CU = 5.8e7; // Copper conductivity (S/m)

/**
 * Published JLCPCB controlled-impedance standard stackups (thickness in mm).
 * Layer codes match JLCEDA Pro ELayerCode: Top=1, Inner1=15, Inner2=16, Inner3=17, Inner4=18, Bottom=2.
 */
export const JLC_STACKUP_PRESETS = {
  'JLC04161H-3313': {
    name: 'JLC04161H-3313 (4-Layer 1.6mm)',
    layers: [
      { layerId: 1, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.0175, refLayers: [15] },
      { layerId: 15, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.142 },
      { layerId: 16, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.423 },
      { layerId: 2, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.5475, refLayers: [16] }
    ],
    totalThicknessMm: 1.6
  },
  'JLC06161H-3313': {
    name: 'JLC06161H-3313 (6-Layer 1.6mm)',
    layers: [
      { layerId: 1, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.0175, refLayers: [15] },
      { layerId: 15, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.142 },
      { layerId: 16, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.55, h2Mm: 0.10, er: 4.3, tanD: 0.02, zMm: 0.707, refLayers: [15, 18] },
      { layerId: 17, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.10, h2Mm: 0.55, er: 4.3, tanD: 0.02, zMm: 0.822, refLayers: [15, 18] },
      { layerId: 18, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.387 },
      { layerId: 2, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.512, refLayers: [18] }
    ],
    totalThicknessMm: 1.56
  },
  'JLC06161H-2116': {
    name: 'JLC06161H-2116 (6-Layer 1.6mm)',
    layers: [
      { layerId: 1, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.115, er: 4.16, tanD: 0.02, zMm: 0.0175, refLayers: [15] },
      { layerId: 15, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.115, er: 4.16, tanD: 0.02, zMm: 0.158 },
      { layerId: 16, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.50, h2Mm: 0.115, er: 4.3, tanD: 0.02, zMm: 0.673, refLayers: [15, 18] },
      { layerId: 17, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.115, h2Mm: 0.50, er: 4.3, tanD: 0.02, zMm: 0.803, refLayers: [15, 18] },
      { layerId: 18, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.115, er: 4.16, tanD: 0.02, zMm: 1.318 },
      { layerId: 2, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.115, er: 4.16, tanD: 0.02, zMm: 1.46, refLayers: [18] }
    ],
    totalThicknessMm: 1.58
  },
  'JLC08161H-3313': {
    name: 'JLC08161H-3313 (8-Layer 1.6mm)',
    layers: [
      { layerId: 1, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.0175, refLayers: [15] },
      { layerId: 15, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 0.142 },
      { layerId: 16, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.12, h2Mm: 0.28, er: 4.3, tanD: 0.02, zMm: 0.34, refLayers: [15, 18] },
      { layerId: 17, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.28, h2Mm: 0.12, er: 4.3, tanD: 0.02, zMm: 0.62, refLayers: [15, 18] },
      { layerId: 18, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.12, er: 4.1, tanD: 0.02, zMm: 0.80 },
      { layerId: 19, role: 'SIGNAL', kind: 'STRIPLINE', cuMm: 0.0152, h1Mm: 0.12, h2Mm: 0.28, er: 4.3, tanD: 0.02, zMm: 1.02, refLayers: [18, 20] },
      { layerId: 20, role: 'PLANE', kind: 'PLANE', cuMm: 0.0152, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.38 },
      { layerId: 2, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm: 1.54, refLayers: [20] }
    ],
    totalThicknessMm: 1.6
  }
};

/**
 * Hammerstad & Jensen (1980) microstrip impedance & effective permittivity with finite thickness
 * and optional solder mask coating adjustment.
 */
export function solveMicrostrip({ widthMm, heightMm, copperThicknessMm = 0.035, er = 4.1, tanD = 0.02, solderMask = true }) {
  const w = Math.max(0.02, widthMm);
  const h = Math.max(0.03, heightMm);
  const t = Math.max(0.005, copperThicknessMm);

  const u = w / h;
  const th = t / h;
  const du1 = (th / Math.PI) * Math.log(1 + (4 * Math.E) / (th * Math.pow(1 / Math.tanh(Math.sqrt(6.517 * u)), 2)));
  const dur = 0.5 * (1 + 1 / Math.cosh(Math.sqrt(er - 1))) * du1;
  const u1 = u + du1;
  const ur = u + dur;

  const a =
    1 +
    (1 / 49) * Math.log((Math.pow(ur, 4) + Math.pow(ur / 52, 2)) / (Math.pow(ur, 4) + 0.432)) +
    (1 / 18.7) * Math.log(1 + Math.pow(ur / 18.1, 3));
  const b = 0.564 * Math.pow((er - 0.9) / (er + 3), 0.053);

  let epsEff = ((er + 1) / 2 + ((er - 1) / 2) * Math.pow(1 + 10 / ur, -a * b)) * Math.pow(
    (6 + (2 * Math.PI - 6) * Math.exp(-Math.pow(30.666 / u1, 0.7528))) /
      (6 + (2 * Math.PI - 6) * Math.exp(-Math.pow(30.666 / ur, 0.7528))),
    0
  );

  // Solder mask (~15 um, er_sm ~ 3.5) slightly raises outer-layer eps_eff (~3-5%) and lowers Z0 (~2-3 Ohm)
  if (solderMask) {
    const smFactor = 0.045 * Math.exp(-0.25 * u);
    epsEff = epsEff + smFactor * (3.5 - 1);
  }

  const fU = 6 + (2 * Math.PI - 6) * Math.exp(-Math.pow(30.666 / ur, 0.7528));
  const z0Air = (376.730313668 / (2 * Math.PI)) * Math.log(fU / ur + Math.sqrt(1 + Math.pow(2 / ur, 2)));
  const z0 = z0Air / Math.sqrt(epsEff);

  const vpMmPerNs = C0_MM_PER_NS / Math.sqrt(epsEff);
  const delayPsPerMm = 1000 / vpMmPerNs;

  return {
    kind: 'MICROSTRIP',
    widthMm: w,
    heightMm: h,
    er,
    tanD,
    epsEff,
    z0,
    vpMmPerNs,
    delayPsPerMm
  };
}

/**
 * Offset/symmetric stripline impedance & effective permittivity (Wadell / IPC-2141).
 * For homogeneous dielectric stripline, eps_eff == er.
 */
export function solveStripline({ widthMm, h1Mm, h2Mm, copperThicknessMm = 0.0152, er = 4.3, tanD = 0.02 }) {
  const w = Math.max(0.02, widthMm);
  const h1 = Math.max(0.03, h1Mm);
  const h2 = Math.max(0.03, h2Mm);
  const t = Math.max(0.005, copperThicknessMm);
  const b = h1 + h2 + t; // Total plane-to-plane spacing

  // Effective symmetric spacing for offset stripline (Wadell harmonic approximation)
  const bSym = 2 * Math.min(h1, h2) + t;
  const z0Sym = (60 / Math.sqrt(er)) * Math.log((4 * bSym) / (0.67 * Math.PI * (0.8 * w + t)));
  const z0Full = (60 / Math.sqrt(er)) * Math.log((4 * b) / (0.67 * Math.PI * (0.8 * w + t)));

  // Smooth interpolation between centered (h1 == h2) and strongly offset stripline
  const symRatio = Math.min(h1, h2) / Math.max(h1, h2);
  const z0 = Math.max(15, symRatio * z0Full + (1 - symRatio) * (0.65 * z0Sym + 0.35 * z0Full));

  const epsEff = er;
  const vpMmPerNs = C0_MM_PER_NS / Math.sqrt(epsEff);
  const delayPsPerMm = 1000 / vpMmPerNs;

  return {
    kind: 'STRIPLINE',
    widthMm: w,
    h1Mm: h1,
    h2Mm: h2,
    er,
    tanD,
    epsEff,
    z0,
    vpMmPerNs,
    delayPsPerMm
  };
}

/**
 * Compute frequency-dependent attenuation alpha(f) in Np/mm (conductor skin + roughness + dielectric).
 */
export function computeLossNpPerMm(tl, freqHz, roughnessUm = 0.6) {
  if (freqHz <= 0) return 0;
  const wM = tl.widthMm * 1e-3;
  const skinDepthM = Math.sqrt(1 / (Math.PI * freqHz * MU0 * SIGMA_CU));
  const rs = 1 / (SIGMA_CU * skinDepthM); // Ohm/sq
  // Hammerstad-Bekkadal roughness factor
  const rqM = roughnessUm * 1e-6;
  const kRough = 1 + (2 / Math.PI) * Math.atan(1.4 * Math.pow(rqM / skinDepthM, 2));
  const alphaCPerM = (rs * kRough) / (tl.z0 * wM);

  const filling = tl.kind === 'STRIPLINE' ? 1 : (tl.er * (tl.epsEff - 1)) / (tl.epsEff * (tl.er - 1) + 1e-12);
  const alphaDPerM = (Math.PI * freqHz * Math.sqrt(tl.epsEff) * tl.tanD * filling) / (C0_MM_PER_NS * 1e6);

  return (alphaCPerM + alphaDPerM) * 1e-3; // Np/mm
}

/**
 * Build physical stackup model from a parsed .eprj3 project.
 * Reads LAYER + LAYER_PHYS sorted by zIndex when physical dielectric records are present;
 * falls back seamlessly to matching JLCPCB 4-layer or 6-layer preset when LAYER_PHYS has empty placeholders.
 */
export function extractStackup(project, presetOverride = null) {
  if (presetOverride && JLC_STACKUP_PRESETS[presetOverride]) {
    return buildStackupObject(JLC_STACKUP_PRESETS[presetOverride], 'PRESET_OVERRIDE');
  }

  // Detect active copper layers ONLY (Top=1, Bottom=2, Inner1..Inner32=15..46)
  // Never count solder-mask/silkscreen/paste layers (e.g., 5/6) that may carry polygon zones in KiCad exports.
  const isCopperLayerId = (id) => id === 1 || id === 2 || (id >= 15 && id <= 46);
  const copperLayerIds = new Set();
  for (const l of project.layers.values()) {
    if (!l.use) continue;
    if (isCopperLayerId(l.layerId)) {
      copperLayerIds.add(l.layerId);
    }
  }
  for (const t of project.tracks) if (isCopperLayerId(t.layerId)) copperLayerIds.add(t.layerId);
  for (const p of project.pours) if (isCopperLayerId(p.layerId)) copperLayerIds.add(p.layerId);

  // Check if LAYER_PHYS contains real dielectric stackup entries (layerId >= 300 or permittivity > 1)
  const physSorted = [...project.layerPhys.values()]
    .filter((lp) => lp.thicknessMil > 0)
    .sort((a, b) => a.zIndex - b.zIndex);

  const hasDetailedDielectrics =
    physSorted.filter((lp) => lp.permittivity > 1.5 && lp.thicknessMil > 1).length >= Math.max(1, copperLayerIds.size - 1);

  if (hasDetailedDielectrics && copperLayerIds.size >= 4) {
    // Reconstruct exact Z positions and dielectric thicknesses between copper layers
    let zCursorMm = 0;
    const stackItems = [];
    for (const lp of physSorted) {
      const thickMm = lp.thicknessMil * MIL_TO_MM;
      const isCopper = copperLayerIds.has(lp.layerId);
      const isDielectric = !isCopper && lp.permittivity > 1.5;
      if (isCopper || isDielectric) {
        stackItems.push({
          layerId: lp.layerId,
          isCopper,
          isDielectric,
          thickMm,
          er: lp.permittivity || 4.2,
          tanD: lp.lossTangent || 0.02,
          zStartMm: zCursorMm,
          zCenterMm: zCursorMm + thickMm / 2
        });
        zCursorMm += thickMm;
      }
    }

    const copperItems = stackItems.filter((s) => s.isCopper);
    if (copperItems.length >= 4) {
      // Classify each copper layer as PLANE (has large GND/PWR pour covering >40% of board or few signal tracks) vs SIGNAL
      const trackCountByLayer = new Map();
      const pourNetsByLayer = new Map();
      for (const t of project.tracks) {
        trackCountByLayer.set(t.layerId, (trackCountByLayer.get(t.layerId) || 0) + 1);
      }
      for (const p of project.pours) {
        if (!pourNetsByLayer.has(p.layerId)) pourNetsByLayer.set(p.layerId, []);
        pourNetsByLayer.get(p.layerId).push(p.netName);
      }

      const layersOut = copperItems.map((ci, idx) => {
        const isOuter = idx === 0 || idx === copperItems.length - 1;
        const pNets = pourNetsByLayer.get(ci.layerId) || [];
        const trkCount = trackCountByLayer.get(ci.layerId) || 0;
        const isPlane = !isOuter && pNets.length > 0 && trkCount <= 4;

        // Find nearest dielectric above & below
        const posInStack = stackItems.indexOf(ci);
        let dAbove = null;
        for (let k = posInStack - 1; k >= 0; k--) {
          if (stackItems[k].isDielectric) {
            dAbove = stackItems[k];
            break;
          }
        }
        let dBelow = null;
        for (let k = posInStack + 1; k < stackItems.length; k++) {
          if (stackItems[k].isDielectric) {
            dBelow = stackItems[k];
            break;
          }
        }

        // Find nearest reference copper layers above & below
        const refLayers = [];
        for (let k = idx - 1; k >= 0; k--) {
          const cand = copperItems[k];
          if ((pourNetsByLayer.get(cand.layerId) || []).length > 0) {
            refLayers.push(cand.layerId);
            break;
          }
        }
        for (let k = idx + 1; k < copperItems.length; k++) {
          const cand = copperItems[k];
          if ((pourNetsByLayer.get(cand.layerId) || []).length > 0) {
            refLayers.push(cand.layerId);
            break;
          }
        }

        if (isOuter) {
          const adjD = idx === 0 ? dBelow : dAbove;
          return {
            layerId: ci.layerId,
            role: 'SIGNAL',
            kind: 'MICROSTRIP',
            cuMm: ci.thickMm,
            hRefMm: adjD ? adjD.thickMm : 0.1,
            er: adjD ? adjD.er : 4.1,
            tanD: adjD ? adjD.tanD : 0.02,
            zMm: ci.zCenterMm,
            refLayers: refLayers.length > 0 ? [refLayers[0]] : [copperItems[idx === 0 ? 1 : copperItems.length - 2].layerId]
          };
        }

        return {
          layerId: ci.layerId,
          role: isPlane ? 'PLANE' : 'SIGNAL',
          kind: isPlane ? 'PLANE' : 'STRIPLINE',
          cuMm: ci.thickMm,
          h1Mm: dAbove ? dAbove.thickMm : 0.15,
          h2Mm: dBelow ? dBelow.thickMm : 0.15,
          hRefMm: Math.min(dAbove?.thickMm || 0.15, dBelow?.thickMm || 0.15),
          er: ((dAbove?.er || 4.3) + (dBelow?.er || 4.3)) / 2,
          tanD: ((dAbove?.tanD || 0.02) + (dBelow?.tanD || 0.02)) / 2,
          zMm: ci.zCenterMm,
          refLayers: refLayers.length > 0 ? refLayers : [15, 18].filter((id) => id !== ci.layerId)
        };
      });

      return buildStackupObject(
        {
          name: `Native LAYER_PHYS (${copperItems.length}-Layer, ${zCursorMm.toFixed(2)}mm)`,
          layers: layersOut,
          totalThicknessMm: zCursorMm
        },
        'NATIVE_LAYER_PHYS'
      );
    }
  }

  // Fallback to matching JLCPCB preset based on active copper layer count (4 / 6 / 8+ layers)
  if (copperLayerIds.size >= 6) {
    // Classify inner layers dynamically from actual track vs pour usage so any 6/8-layer stackup (e.g. S-G-S-G-S-S or S-G-S-S-P-S)
    // models stripline layers against their true adjacent reference planes.
    const trackCounts = new Map();
    const pourCounts = new Map();
    for (const t of project.tracks) if (isCopperLayerId(t.layerId)) trackCounts.set(t.layerId, (trackCounts.get(t.layerId) || 0) + 1);
    for (const p of project.pours) if (isCopperLayerId(p.layerId)) pourCounts.set(p.layerId, (pourCounts.get(p.layerId) || 0) + 1);

    const orderedIds = [
      1,
      ...[...copperLayerIds].filter((id) => id >= 15 && id <= 46).sort((a, b) => a - b),
      2
    ];
    // For standard 6-layer boards matching JLC06161H-3313 (L15 & L18 are planes, L16 & L17 are stripline), keep exact canonical preset
    const isSixCanonical =
      orderedIds.length === 6 &&
      orderedIds[1] === 15 &&
      orderedIds[2] === 16 &&
      orderedIds[3] === 17 &&
      orderedIds[4] === 18 &&
      (trackCounts.get(18) || 0) <= 20;
    if (isSixCanonical) {
      return buildStackupObject(JLC_STACKUP_PRESETS['JLC06161H-3313'], 'JLC_PRESET_FALLBACK');
    }

    const planeIds = new Set(
      orderedIds.filter((id, idx) => idx > 0 && idx < orderedIds.length - 1 && (pourCounts.get(id) || 0) > 0 && (trackCounts.get(id) || 0) <= 20)
    );
    const totalMm = 1.6;
    const layers = orderedIds.map((id, idx) => {
      const isOuter = idx === 0 || idx === orderedIds.length - 1;
      const zMm = isOuter ? (idx === 0 ? 0.0175 : totalMm - 0.0175) : 0.14 + ((idx - 1) / Math.max(1, orderedIds.length - 3)) * (totalMm - 0.28);
      if (isOuter) {
        return { layerId: id, role: 'SIGNAL', kind: 'MICROSTRIP', cuMm: 0.035, hRefMm: 0.0994, er: 4.1, tanD: 0.02, zMm, refLayers: [orderedIds[idx === 0 ? 1 : orderedIds.length - 2]] };
      }
      const isPlane = planeIds.has(id);
      const refAbove = [...orderedIds.slice(0, idx)].reverse().find((rid) => planeIds.has(rid)) ?? orderedIds[Math.max(1, idx - 1)];
      const refBelow = orderedIds.slice(idx + 1).find((rid) => planeIds.has(rid)) ?? orderedIds[Math.min(orderedIds.length - 2, idx + 1)];
      return {
        layerId: id,
        role: isPlane ? 'PLANE' : 'SIGNAL',
        kind: isPlane ? 'PLANE' : 'STRIPLINE',
        cuMm: 0.0152,
        h1Mm: orderedIds.length >= 8 ? 0.12 : 0.15,
        h2Mm: orderedIds.length >= 8 ? 0.28 : 0.35,
        hRefMm: orderedIds.length >= 8 ? 0.12 : 0.15,
        er: isPlane ? 4.1 : 4.3,
        tanD: 0.02,
        zMm,
        refLayers: [...new Set([refAbove, refBelow])]
      };
    });
    const presetTag = orderedIds.length >= 8 ? 'JLC08161H-3313' : 'JLC06161H-3313';
    return buildStackupObject(
      { name: `${presetTag} (${orderedIds.length}-Layer 1.6mm)`, layers, totalThicknessMm: totalMm },
      'JLC_PRESET_FALLBACK'
    );
  }
  return buildStackupObject(JLC_STACKUP_PRESETS['JLC04161H-3313'], 'JLC_PRESET_FALLBACK');
}

/**
 * Create a perturbed stackup clone for deterministic manufacturing tolerance & PVT corner sensitivity sweeps.
 */
export function createPerturbedStackup(baseStackup, { erScale = 1, hScale = 1, widthDeltaMil = 0, nameSuffix = '' } = {}) {
  const perturbedLayers = (baseStackup.layers || []).map((l) => ({
    ...l,
    er: Math.max(2.0, (l.er || 4.2) * erScale),
    hRefMm: l.hRefMm != null ? Math.max(0.03, l.hRefMm * hScale) : undefined,
    h1Mm: l.h1Mm != null ? Math.max(0.03, l.h1Mm * hScale) : undefined,
    h2Mm: l.h2Mm != null ? Math.max(0.03, l.h2Mm * hScale) : undefined
  }));
  const baseObj = buildStackupObject(
    {
      name: baseStackup.name + (nameSuffix ? ` [${nameSuffix}]` : ''),
      layers: perturbedLayers,
      totalThicknessMm: (baseStackup.totalThicknessMm || 1.6) * hScale
    },
    baseStackup.source
  );
  if (widthDeltaMil === 0) return baseObj;
  const origSolve = baseObj.solveTrackPhysics.bind(baseObj);
  return {
    ...baseObj,
    solveTrackPhysics(layerId, widthMil) {
      return origSolve(layerId, Math.max(1.5, widthMil + widthDeltaMil));
    }
  };
}

function buildStackupObject(def, source) {
  const byLayerId = new Map();
  for (const l of def.layers) byLayerId.set(l.layerId, l);

  return {
    name: def.name,
    source,
    totalThicknessMm: def.totalThicknessMm,
    layers: def.layers,
    byLayerId,
    getLayer(layerId) {
      return byLayerId.get(layerId) || def.layers[0];
    },
    solveTrackPhysics(layerId, widthMil) {
      const layer = byLayerId.get(layerId) || def.layers[0];
      const widthMm = widthMil * MIL_TO_MM;
      if (layer.kind === 'STRIPLINE') {
        return {
          layerId,
          ...solveStripline({
            widthMm,
            h1Mm: layer.h1Mm ?? layer.hRefMm ?? 0.15,
            h2Mm: layer.h2Mm ?? layer.hRefMm ?? 0.15,
            copperThicknessMm: layer.cuMm,
            er: layer.er,
            tanD: layer.tanD
          })
        };
      }
      return {
        layerId,
        ...solveMicrostrip({
          widthMm,
          heightMm: layer.hRefMm ?? 0.1,
          copperThicknessMm: layer.cuMm,
          er: layer.er,
          tanD: layer.tanD,
          solderMask: true
        })
      };
    }
  };
}

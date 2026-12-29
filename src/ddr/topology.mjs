/**
 * Automatic DDR protocol net classifier (multi-channel & production-prefix aware),
 * component role classifier (Controller / DRAM / Resistor / Capacitor),
 * copper connectivity graph builder, Fly-by vs T-branch vs Point-to-Point topology extractor,
 * disconnected-net detector, and exact topology-ordered channel tree builder.
 */

import { MIL_TO_MM } from '../geometry/primitives.mjs';
import { modelViaTransition } from '../physics/via-model.mjs';

/**
 * Parse resistor value strings such as "22R", "33", "49.9Ω", "0R", "100R", "1K" into Ohms.
 */
export function parseOhms(valStr) {
  if (!valStr) return null;
  const s = String(valStr).trim().toUpperCase().replace(/Ω|OHM|OHMS/g, '');
  let m = s.match(/^(\d+(?:\.\d+)?)\s*K$/);
  if (m) return parseFloat(m[1]) * 1000;
  m = s.match(/^(\d+)K(\d+)$/);
  if (m) return parseFloat(`${m[1]}.${m[2]}`) * 1000;
  m = s.match(/^(\d+)R(\d+)$/);
  if (m) return parseFloat(`${m[1]}.${m[2]}`);
  m = s.match(/^(\d+(?:\.\d+)?)\s*R?$/);
  if (m) return parseFloat(m[1]);
  return null;
}

const NON_DDR_TOKEN_RE = /^(GND|VSS|VDD|VCC|VTT|VREF|3V3|5V|1V\d*|2V5|12V|VBAT|VBUS|AGND|DGND|PGND|SPI|QSPI|OSPI|UART|USART|I2C|I2S|USB|ETH|RGMII|RMII|MDIO|PCIE|SATA|HDMI|DP|CAN|PWM|GPIO|ADC|DAC|SWD|JTAG|LCD|RGB|LVDS|MIPI|CSI|DSI|SDIO|SDMMC|EMMC|AUDIO|LED|KEY|BTN|SYS|SRC|DBG|TEST|NC|TP)$/;

/**
 * Classify a net name into DDR signal role, optional channel, byte lane index, and differential pair group.
 * Supports arbitrary real-world hierarchical/channel/bank prefixes (e.g. CH0_DQ0, DDR0_CH1_DQS0_P,
 * BANK34_DDR3_A[12], PS_DDR_CK0_T, LPDDR4_CA3, MEM_DQS0#, etc.) plus user-supplied `netRules`.
 */
export function classifyDdrNet(netName, netRules = null) {
  if (!netName) return null;
  const raw = netName.trim();
  if (!raw) return null;

  // Explicit user override map
  if (netRules?.netMap && netRules.netMap[raw]) {
    return { netName: raw, channel: null, ...netRules.netMap[raw] };
  }

  // Normalize slashes/dots/brackets & trim leading separators / trailing underscores (NEVER strip trailing '-' diff polarity!)
  let up = raw
    .toUpperCase()
    .replace(/\[(\d+)\]/g, '$1')
    .replace(/[/.]/g, '_')
    .replace(/^[_\-]+|_+$/g, '');

  // Exclude explicit power/ground rails & non-DDR peripheral prefixes
  const tokens = up.split(/[_\-]+/).filter(Boolean);
  if (tokens.length === 0) return null;
  if (tokens.some((tok) => NON_DDR_TOKEN_RE.test(tok))) return null;
  if (/^(GND|VSS|VDD|VCC|VTT|VREF|3V3|5V|1V|2V5|DDR_VDD|DDR_VTT|DDR_VREF|SRC_|P_\d|V_DRAM)/.test(up)) {
    return null;
  }

  // Optional custom prefix stripping supplied by user
  if (Array.isArray(netRules?.stripPrefixes)) {
    for (const pfx of netRules.stripPrefixes) {
      const re = new RegExp(`^${String(pfx).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[_\\-]?`);
      up = up.replace(re, '');
    }
  }

  // Detect explicit memory namespace prefix (needed to recognize RAM_D0 / DDR_D0 as DQ0 without false-matching non-memory D0)
  const hasMemPrefix = /(?:^|[_\-])((?:LP)?DDR[2345]?L?\d*|DRAM\d*|MEM\d*|MEMORY|RAM\d*)[_\-]/.test(up);

  // Detect optional channel tag (prefix CH0/CH1/CHA/CHB/DDR0/DDR1)
  let channel = null;
  const chMatch = up.match(/(?:^|[_\-])(CH[0-3AB]|DDR[0-3])[_\-]/);
  if (chMatch) {
    channel = chMatch[1];
  }

  // Iteratively strip recognized hierarchical/controller/channel/bank namespace prefixes
  // Including KiCad memory sheet prefixes like "FPGA-DDR3L_" or "MEMORY-DDR3L_" (while preserving bare "FPGA_RESET")
  let s = up;
  const prefixRe = /^(?:(?:[A-Z0-9]+[_\-])?(?:(?:LP)?DDR[2345]?L?\d*|DRAM\d*|MEM\d*|MEMORY|RAM\d*)|CH[0-3AB]|BANK\d+|EMC\d*|PS|PL|BUS\d*)[_\-]/;
  for (let i = 0; i < 6; i++) {
    const next = s.replace(prefixRe, '');
    if (next === s) break;
    s = next;
  }

  // Normalize active-low hash suffix for differential clock/strobe: DQS0# -> DQS0_N, CK0# -> CK0_N
  if (s.endsWith('#')) {
    s = s.slice(0, -1) + '_N';
  }

  // Detect JEDEC LPDDR4 channel suffix on DDR nets (e.g. DQ00_A, CA0_A, CK_T_A, CKE0_A, CS0_A, ODT_CA_A, DMI_0A, DQ_S0_TA)
  if (!channel) {
    let sm = s.match(/^((?:DQ\d+|CA\d+|CK\d*[_\-]?[PNTC]|CKE\d*|CS\d*|ODT(?:_CA)?\d*|DM[I]?\d*))[_\-](?:CH)?([AB])$/);
    if (sm) {
      channel = `CH${sm[2]}`;
      s = sm[1];
    } else if ((sm = s.match(/^(DMI?)[_\-]?(\d)([AB])$/))) {
      channel = `CH${sm[3]}`;
      s = `${sm[1]}${sm[2]}`;
    } else if ((sm = s.match(/^DQ_?S(\d+)[_\-]?([PNTC])([AB])$/))) {
      channel = `CH${sm[3]}`;
      s = `DQS${sm[1]}_${sm[2]}`;
    }
  }

  const chPrefix = channel ? `${channel}:` : '';

  // 1. Differential clock: CK_P / CK_N / CLK_P / CLK_N / CK0_T / CK0_C / CK+ / CK-
  let m = s.match(/^(?:CLK|CK)(\d*)[_\-]?([PNTC+\-])$/);
  if (m) {
    const idx = m[1] ? Number(m[1]) : 0;
    const pol = m[2] === 'P' || m[2] === 'T' || m[2] === '+' ? 'P' : 'N';
    return {
      netName: raw,
      channel,
      group: `${chPrefix}CK`,
      role: 'CLOCK_DIFF',
      lane: null,
      laneKey: null,
      diffPair: `${chPrefix}CK${idx}`,
      polarity: pol
    };
  }

  // 2a. JEDEC x16 Lower/Upper Differential Strobe: LDQS+ / LDQS- / LDQS_P / UDQS+ / UDQS- / UDQS_N
  m = s.match(/^([LU])DQS[_\-]?([PNTC+\-])$/);
  if (m) {
    const lane = m[1] === 'L' ? 0 : 1;
    const pol = m[2] === 'P' || m[2] === 'T' || m[2] === '+' ? 'P' : 'N';
    return {
      netName: raw,
      channel,
      group: `${chPrefix}LANE${lane}`,
      role: 'DQS_DIFF',
      lane,
      laneKey: `${chPrefix}LANE${lane}`,
      diffPair: `${chPrefix}DQS${lane}`,
      polarity: pol
    };
  }

  // 2b. Numeric Differential data strobe: DQS0_P / DQS0_N / DQS0_T / DQS0_C / DQS0+ / DQS0- / DQ_S0_T
  m = s.match(/^DQ_?S(\d+)[_\-]?([PNTC+\-])$/);
  if (m) {
    const lane = Number(m[1]);
    const pol = m[2] === 'P' || m[2] === 'T' || m[2] === '+' ? 'P' : 'N';
    return {
      netName: raw,
      channel,
      group: `${chPrefix}LANE${lane}`,
      role: 'DQS_DIFF',
      lane,
      laneKey: `${chPrefix}LANE${lane}`,
      diffPair: `${chPrefix}DQS${lane}`,
      polarity: pol
    };
  }

  // 3a. JEDEC x16 Lower/Upper Data Mask: LDM -> Lane 0, UDM -> Lane 1
  m = s.match(/^([LU])D[QM]I?$/);
  if (m) {
    const lane = m[1] === 'L' ? 0 : 1;
    return {
      netName: raw,
      channel,
      group: `${chPrefix}LANE${lane}`,
      role: 'DM',
      lane,
      laneKey: `${chPrefix}LANE${lane}`,
      diffPair: null,
      polarity: null
    };
  }

  // 3b. Numeric Data mask / DBI: DM0 / DMI0 / DQM0 / DBI0 / DMI_0
  m = s.match(/^(?:DQ?MI?|DBI)[_\-]?(\d+)$/);
  if (m) {
    const lane = Number(m[1]);
    return {
      netName: raw,
      channel,
      group: `${chPrefix}LANE${lane}`,
      role: 'DM',
      lane,
      laneKey: `${chPrefix}LANE${lane}`,
      diffPair: null,
      polarity: null
    };
  }

  // 4. Data bits: DQ0..DQ63 (including zero-padded DQ00..DQ15), or D0..D63 when explicitly qualified by a memory prefix
  m = s.match(/^DQ(\d{1,2})$/) || (hasMemPrefix ? s.match(/^D(\d{1,2})$/) : null);
  if (m) {
    const bit = Number(m[1]);
    if (bit <= 63) {
      const lane = Math.floor(bit / 8);
      return {
        netName: raw,
        channel,
        group: `${chPrefix}LANE${lane}`,
        role: 'DQ',
        bit,
        lane,
        laneKey: `${chPrefix}LANE${lane}`,
        diffPair: null,
        polarity: null
      };
    }
  }

  // 5a. Asynchronous DDR3/DDR4/LPDDR4 RESET# (CMOS async reset, NOT CK-synchronous per JEDEC)
  if (/^(?:RESET(?:[_\-]?[NBL])?|RST(?:[_\-]?[NBL])?)$/.test(s)) {
    return {
      netName: raw,
      channel,
      group: `${chPrefix}ASYNC_CTRL`,
      role: 'RESET_ASYNC',
      lane: null,
      laneKey: null,
      diffPair: null,
      polarity: null
    };
  }

  // 5b. Synchronous Address / Bank / Command / Control (including LPDDR4 CA0..CA6, ODT_CA)
  if (/^(?:M?A\d{1,2}|CA\d{1,2}|BA\d+|BG\d+|RAS(?:[_\-]?[NBL])?|CAS(?:[_\-]?[NBL])?|WE(?:[_\-]?[NBL])?|CS\d*(?:[_\-]?[NBL])?|CKE\d*|ODT(?:_CA)?\d*|ACT(?:[_\-]?[NBL])?|PAR)$/.test(s)) {
    return {
      netName: raw,
      channel,
      group: `${chPrefix}ADDR_CMD`,
      role: 'ADDR_CMD',
      lane: null,
      laneKey: null,
      diffPair: null,
      polarity: null
    };
  }

  return null;
}

const CONTROLLER_RE = /(?:^|[^A-Z0-9])(SOC|MCU|CPU|MPU|FPGA|APU|CTRL|CONTROLLER|HOST|ASIC|DSP)(?:[^A-Z0-9]|$)|RK3\d+|ESP32|STM32|IMX\d+|ZYNQ|XC[67]|XCZU|XCKU|LFE5|ECP5|ICE40|EP4CE|5CE|GW[125][AN]|T113|H616|V3S|ALLWINNER|AM335|AM62|SAMA5|BCM27|MT8\d+|QCS\d+|S905/;
const DRAM_PART_RE = /(?:^|[^A-Z0-9])(SDRAM|DRAM|MT41\w*|MT40\w*|MT46\w*|MT47\w*|MT48\w*|MT53\w*|NT5C\w*|NT5D\w*|K4B\w*|K4A\w*|K4E\w*|K4F\w*|K4U\w*|H5AN\w*|H5TC\w*|H5TQ\w*|H9H\w*|W63\w*|W97\w*|IS43\w*|IS46\w*|EDB\w*|EM6\w*|AS4C\w*)(?:[^A-Z0-9]|$)/;

/**
 * Identify component role (CONTROLLER, DRAM, RESISTOR, CAPACITOR, IC_OTHER).
 * Checks explicit overrides -> passives -> CONTROLLER signatures BEFORE generic "DDR" text
 * so controllers named e.g. "RK3528_LPDDR4_SOC" or "DDR4_HOST" are NEVER misclassified as DRAM!
 */
export function classifyComponentRole(comp, roleOverrides = null) {
  if (!comp) return 'IC_OTHER';
  const des = (comp.designator || '').toUpperCase();
  if (roleOverrides && roleOverrides[comp.designator]) return roleOverrides[comp.designator];
  if (roleOverrides && roleOverrides[des]) return roleOverrides[des];

  if (/^R\d+|^RN\d+|^RP\d+/.test(des)) return 'RESISTOR';
  if (/^C\d+/.test(des)) return 'CAPACITOR';
  if (/^L\d+|^FB\d+/.test(des)) return 'INDUCTOR';

  const txt = `${comp.designator || ''} ${comp.name || ''} ${comp.mpn || ''} ${comp.value || ''}`.toUpperCase();

  // Check board-edge / DIMM / mezzanine connectors BEFORE generic DDR substring (e.g. J1: Bus_DDR4_Edge_Conn)
  if (/^(?:J|CN|CON|P)\d+$/.test(des) || /(?:^|[^A-Z0-9])(EDGE_CONN|CONN|CONNECTOR|SODIMM|DIMM|MEZZ|HEADER|SOCKET)(?:[^A-Z0-9]|$)/.test(txt)) {
    return 'CONNECTOR';
  }

  // Check explicit controller keywords & SoC/FPGA families FIRST
  if (CONTROLLER_RE.test(txt)) return 'CONTROLLER';

  // Check specific DRAM manufacturer part families & explicit SDRAM/DRAM tokens
  if (DRAM_PART_RE.test(txt)) return 'DRAM';

  // Generic DDR string only indicates DRAM when no controller token matched
  if (/(?:LP)?DDR[2345]?L?/.test(txt)) return 'DRAM';

  if (des === 'U1') return 'CONTROLLER';
  return 'IC_OTHER';
}

/**
 * Build copper connectivity graph for a single net, trace paths from Controller to every DRAM sink,
 * detect Fly-by vs T-branch vs Point-to-Point topology, detect disconnected sinks, and measure
 * exact per-branch flight time, via transitions, and stub lengths.
 */
export function extractNetTopology(netName, project, stackup, nyquistGhz = 1.6, roleOverrides = null) {
  const tracks = project.tracks.filter((t) => t.netName === netName);
  const arcs = project.arcs.filter((a) => a.netName === netName);
  const vias = project.vias.filter((v) => v.netName === netName);
  const pads = project.pads.filter((p) => p.netName === netName);

  // Merge copper vertices on the same (layerId, x, y) within tight 0.25 mil (6.35 um) tolerance
  // so discretized smooth serpentine chords (~0.9-2.0 mil) NEVER short-circuit across adjacent vertices.
  const nodes = [];
  const MERGE_TOL_MIL = 0.25;

  function findOrAddNode(layerId, x, y) {
    let bestIdx = -1;
    let bestDist = MERGE_TOL_MIL;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.layerId !== layerId) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) return bestIdx;
    const idx = nodes.length;
    nodes.push({ id: idx, layerId, x, y, pads: [], vias: [], adj: [] });
    return idx;
  }

  // Register pads
  const usedLayers = new Set([...tracks.map((t) => t.layerId), ...arcs.map((a) => a.layerId)]);
  for (const p of pads) {
    const comp = p.compId ? project.components.get(p.compId) : null;
    const role = comp ? classifyComponentRole(comp, roleOverrides) : 'OTHER';
    const targetLayers = p.layerId === 12 ? [...(usedLayers.size ? usedLayers : [1])] : [p.layerId];
    let firstIdx = null;
    for (const lid of targetLayers) {
      const idx = findOrAddNode(lid, p.x, p.y);
      nodes[idx].pads.push({ ...p, role, comp });
      if (firstIdx !== null && firstIdx !== idx) {
        nodes[firstIdx].adj.push({ to: idx, kind: 'TH_PAD', lengthMil: 0, lengthMm: 0, delayPs: 0 });
        nodes[idx].adj.push({ to: firstIdx, kind: 'TH_PAD', lengthMil: 0, lengthMm: 0, delayPs: 0 });
      }
      if (firstIdx === null) firstIdx = idx;
    }
  }

  // Register track & arc edges with exact per-layer physical flight time
  const edges = [];
  const addCopperEdge = (prim, kind) => {
    const u = findOrAddNode(prim.layerId, prim.startX, prim.startY);
    const v = findOrAddNode(prim.layerId, prim.endX, prim.endY);
    const tl = stackup.solveTrackPhysics(prim.layerId, prim.width);
    const lengthMm = prim.lengthMil * MIL_TO_MM;
    const delayPs = lengthMm * tl.delayPsPerMm;
    const edgeObj = {
      id: prim.id,
      kind,
      from: u,
      to: v,
      layerId: prim.layerId,
      width: prim.width,
      lengthMil: prim.lengthMil,
      lengthMm,
      delayPs,
      tl,
      prim
    };
    edges.push(edgeObj);
    nodes[u].adj.push({ to: v, kind: 'COPPER', edge: edgeObj, delayPs, lengthMm });
    nodes[v].adj.push({ to: u, kind: 'COPPER', edge: edgeObj, delayPs, lengthMm });
  };

  for (const t of tracks) addCopperEdge(t, 'LINE');
  for (const a of arcs) addCopperEdge(a, 'ARC');

  // Real KiCad/EDA boards with rounded-endcap copper segments occasionally leave sub-width center-to-center
  // micro-offsets (e.g., 0.9–1.5 mil on a 4 mil trace) where copper endcaps still physically overlap.
  // Bridge ONLY degree-1 copper endpoints on the same layer whose rounded endcaps physically overlap
  // (dist <= 0.45 * (w1 + w2)), preserving exact geodesic delay without ever shorting degree-2 meander chords.
  const degree1CopperNodes = [];
  for (let i = 0; i < nodes.length; i++) {
    const copperAdj = nodes[i].adj.filter((a) => a.kind === 'COPPER');
    if (copperAdj.length === 1) {
      degree1CopperNodes.push({ id: i, width: copperAdj[0].edge.width, tl: copperAdj[0].edge.tl });
    }
  }
  for (let a = 0; a < degree1CopperNodes.length; a++) {
    const na = nodes[degree1CopperNodes[a].id];
    const wa = degree1CopperNodes[a].width;
    let bestB = -1;
    let bestD = Infinity;
    for (let b = a + 1; b < degree1CopperNodes.length; b++) {
      const nb = nodes[degree1CopperNodes[b].id];
      if (na.layerId !== nb.layerId) continue;
      if (na.adj.some((e) => e.to === nb.id)) continue;
      const d = Math.hypot(na.x - nb.x, na.y - nb.y);
      const overlapTol = Math.min(3.0, (wa + degree1CopperNodes[b].width) * 0.45);
      if (d > MERGE_TOL_MIL && d <= overlapTol && d < bestD) {
        bestD = d;
        bestB = b;
      }
    }
    if (bestB !== -1) {
      const nb = nodes[degree1CopperNodes[bestB].id];
      const lenMm = bestD * MIL_TO_MM;
      const delayPs = lenMm * degree1CopperNodes[a].tl.delayPsPerMm;
      na.adj.push({ to: nb.id, kind: 'ENDCAP_OVERLAP', lengthMil: bestD, lengthMm: lenMm, delayPs });
      nb.adj.push({ to: na.id, kind: 'ENDCAP_OVERLAP', lengthMil: bestD, lengthMm: lenMm, delayPs });
    }
  }

  // If a track terminated off-center within a pad's copper area (>0.25 mil from pad center),
  // attach that isolated pad node to the nearest copper vertex on the same layer within pad radius.
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.pads.length === 0) continue;
    const hasCopper = n.adj.some((a) => a.kind === 'COPPER');
    if (hasCopper) continue;
    const padRadius = Math.max(
      3.5,
      ...n.pads.map((p) => Math.max(p.width || 0, p.height || 0) * 0.55)
    );
    let bestJ = -1;
    let bestD = padRadius;
    for (let j = 0; j < nodes.length; j++) {
      if (j === i || nodes[j].layerId !== n.layerId) continue;
      if (!nodes[j].adj.some((a) => a.kind === 'COPPER')) continue;
      const d = Math.hypot(nodes[j].x - n.x, nodes[j].y - n.y);
      if (d <= bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    if (bestJ !== -1) {
      n.adj.push({ to: bestJ, kind: 'PAD_LANDING', lengthMil: 0, lengthMm: 0, delayPs: 0 });
      nodes[bestJ].adj.push({ to: i, kind: 'PAD_LANDING', lengthMil: 0, lengthMm: 0, delayPs: 0 });
    }
  }

  // Connect vias across distinct layers using the closest node per layer within the via barrel radius
  const allViaModels = [];
  for (const via of vias) {
    const viaTol = Math.max(0.5, via.viaDiameter * 0.45);
    const byLayer = new Map();
    for (let i = 0; i < nodes.length; i++) {
      const d = Math.hypot(nodes[i].x - via.centerX, nodes[i].y - via.centerY);
      if (d <= viaTol) {
        const prev = byLayer.get(nodes[i].layerId);
        if (!prev || d < prev.dist) {
          byLayer.set(nodes[i].layerId, { nodeId: i, dist: d });
        }
      }
    }
    const layerIds = [...byLayer.keys()];
    for (let a = 0; a < layerIds.length; a++) {
      for (let b = a + 1; b < layerIds.length; b++) {
        const lA = layerIds[a];
        const lB = layerIds[b];
        const vm = modelViaTransition(via, lA, lB, stackup, nyquistGhz);
        allViaModels.push(vm);
        const u = byLayer.get(lA).nodeId;
        const v = byLayer.get(lB).nodeId;
        nodes[u].vias.push(vm);
        nodes[v].vias.push(vm);
        nodes[u].adj.push({ to: v, kind: 'VIA', viaModel: vm, delayPs: vm.delayPs, lengthMm: vm.activeLenMm });
        nodes[v].adj.push({ to: u, kind: 'VIA', viaModel: vm, delayPs: vm.delayPs, lengthMm: vm.activeLenMm });
      }
    }
  }

  // Locate controller pad(s), host connector pad(s), DRAM pad(s), and series/VTT resistor pad(s)
  const controllerNodes = [];
  const connectorNodes = [];
  const dramNodes = [];
  const resistorPads = [];

  for (const n of nodes) {
    for (const p of n.pads) {
      if (p.role === 'CONTROLLER') controllerNodes.push({ nodeId: n.id, pad: p });
      else if (p.role === 'CONNECTOR') connectorNodes.push({ nodeId: n.id, pad: p });
      else if (p.role === 'DRAM') dramNodes.push({ nodeId: n.id, pad: p });
      else if (p.role === 'RESISTOR') resistorPads.push({ nodeId: n.id, pad: p });
    }
  }

  // Detect termination / series resistors connected to this net
  const terminationResistors = [];
  const seriesSourceNodes = [];
  for (const rp of resistorPads) {
    const comp = rp.pad.comp;
    if (!comp) continue;
    const otherPad =
      comp.pads.find((pp) => pp.num !== rp.pad.num && pp.netName && pp.netName !== netName) ||
      comp.pads.find((pp) => pp.num !== rp.pad.num && pp.netName) ||
      comp.pads.find((pp) => pp.num !== rp.pad.num);
    const otherNet = otherPad?.netName || '';
    const ohms = parseOhms(comp.value || comp.name);
    const isVtt = /VTT|GND|VSS|VDD/.test(otherNet.toUpperCase());
    // Inspect components on otherNet to distinguish true series damping resistors from AC-coupled split-termination shunts (e.g. CK+ -> 51R -> C_mid <- 51R <- CK-)
    let kind = 'SERIES';
    if (isVtt) {
      kind = 'PARALLEL_VTT';
    } else if (otherNet) {
      const otherRoles = new Set();
      for (const p of project.pads) {
        if (p.netName !== otherNet || p.compId === comp.id) continue;
        const oc = p.compId ? project.components.get(p.compId) : null;
        if (oc) otherRoles.add(classifyComponentRole(oc, roleOverrides));
      }
      if (
        (otherRoles.has('CAPACITOR') && !otherRoles.has('CONTROLLER') && !otherRoles.has('DRAM')) ||
        (controllerNodes.length > 0 && dramNodes.length > 0 && !otherRoles.has('CONTROLLER') && !otherRoles.has('DRAM'))
      ) {
        kind = 'PARALLEL_AC_SPLIT';
      }
    }
    terminationResistors.push({
      designator: comp.designator,
      valueStr: comp.value || comp.name || '',
      ohms,
      kind,
      otherNet,
      nodeId: rp.nodeId
    });
    if (kind === 'SERIES') {
      seriesSourceNodes.push(rp);
    }
  }

  // Pick source node:
  // 1) Explicit CONTROLLER pad on this net
  // 2) Else host edge/mezzanine CONNECTOR pad (for SO-DIMM / UDIMM / LPDDR4 breakout boards without onboard SoC)
  // 3) Else SERIES resistor driving this net (e.g. Case 2 where controller drives SRC_A0 -> R1 -> A0)
  // 4) Else leftmost non-VTT pad (guaranteed excluded from sinks below!)
  let sourceNodeId = controllerNodes[0]?.nodeId ?? null;
  let sourcePad = controllerNodes[0]?.pad ?? null;
  if (sourceNodeId === null && connectorNodes.length > 0 && dramNodes.length > 0) {
    sourceNodeId = connectorNodes[0].nodeId;
    sourcePad = connectorNodes[0].pad;
  }
  if (sourceNodeId === null && seriesSourceNodes.length > 0) {
    sourceNodeId = seriesSourceNodes[0].nodeId;
    sourcePad = seriesSourceNodes[0].pad;
  }
  if (sourceNodeId === null && pads.length >= 2) {
    const sorted = [...nodes].filter((n) => n.pads.length > 0).sort((a, b) => a.x - b.x);
    sourceNodeId = sorted[0]?.id ?? null;
    sourcePad = sorted[0]?.pads[0] ?? null;
  }

  // Dijkstra shortest physical-delay path from sourceNodeId to all reachable nodes
  const distDelay = new Float64Array(nodes.length).fill(Infinity);
  const distLenMm = new Float64Array(nodes.length).fill(Infinity);
  const parent = new Int32Array(nodes.length).fill(-1);
  const parentEdge = new Array(nodes.length).fill(null);

  if (sourceNodeId !== null) {
    distDelay[sourceNodeId] = sourcePad?.propagationDelayPs || 0;
    distLenMm[sourceNodeId] = (sourcePad?.padLenMil || 0) * MIL_TO_MM;
    const visited = new Uint8Array(nodes.length);
    for (let iter = 0; iter < nodes.length; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        if (!visited[i] && distDelay[i] < best) {
          best = distDelay[i];
          u = i;
        }
      }
      if (u === -1) break;
      visited[u] = 1;
      for (const e of nodes[u].adj) {
        const nd = distDelay[u] + e.delayPs;
        if (nd < distDelay[e.to]) {
          distDelay[e.to] = nd;
          distLenMm[e.to] = distLenMm[u] + (e.lengthMm || 0);
          parent[e.to] = u;
          parentEdge[e.to] = e;
        }
      }
    }
  }

  // Build target sinks — HARD INVARIANT: NEVER include sourceNodeId or same component as sourcePad!
  const isSourcePad = (cand) =>
    cand.nodeId === sourceNodeId ||
    (sourcePad?.compId && cand.pad?.compId && cand.pad.compId === sourcePad.compId);

  const rawTargets =
    dramNodes.length > 0
      ? dramNodes.filter((d) => !isSourcePad(d))
      : nodes
          .filter((n) => n.id !== sourceNodeId && n.pads.some((p) => p.role !== 'RESISTOR'))
          .map((n) => ({ nodeId: n.id, pad: n.pads.find((p) => p.role !== 'RESISTOR') || n.pads[0] }))
          .filter((d) => !isSourcePad(d));

  // Deduplicate sinks by (compId, padNum)
  const seenSinkKey = new Set();
  const targetSinks = [];
  for (const s of rawTargets) {
    const k = `${s.pad?.compId || s.nodeId}:${s.pad?.num || ''}`;
    if (seenSinkKey.has(k)) continue;
    seenSinkKey.add(k);
    targetSinks.push(s);
  }

  const sinkPaths = [];
  const disconnectedSinks = [];

  for (const sink of targetSinks) {
    if (!Number.isFinite(distDelay[sink.nodeId])) {
      disconnectedSinks.push({
        designator: sink.pad?.designator || 'SINK',
        padNum: sink.pad?.num || '',
        nodeId: sink.nodeId
      });
      continue;
    }
    const pathNodes = [];
    const pathEdges = [];
    let cur = sink.nodeId;
    while (cur !== -1) {
      pathNodes.push(cur);
      if (parentEdge[cur]) pathEdges.push(parentEdge[cur]);
      cur = parent[cur];
    }
    pathNodes.reverse();
    pathEdges.reverse();
    const sinkPinDelayPs = sink.pad?.propagationDelayPs || 0;
    sinkPaths.push({
      designator: sink.pad?.designator || 'SINK',
      padNum: sink.pad?.num || '',
      nodeId: sink.nodeId,
      delayPs: distDelay[sink.nodeId] + sinkPinDelayPs,
      lengthMm: distLenMm[sink.nodeId] + (sink.pad?.padLenMil || 0) * MIL_TO_MM,
      pathNodes,
      pathEdges
    });
  }
  sinkPaths.sort((a, b) => a.delayPs - b.delayPs);

  // Classify topology: DISCONNECTED vs POINT_TO_POINT vs FLY_BY vs T_BRANCH
  let topologyType = 'POINT_TO_POINT';
  let tBranchInfo = null;
  let flyByInfo = null;

  if (disconnectedSinks.length > 0 && sinkPaths.length === 0) {
    topologyType = 'DISCONNECTED';
  } else if (sinkPaths.length >= 2) {
    const p0 = sinkPaths[0];
    const p1 = sinkPaths[sinkPaths.length - 1];
    let lcaIdx = 0;
    while (lcaIdx + 1 < p0.pathNodes.length && lcaIdx + 1 < p1.pathNodes.length && p0.pathNodes[lcaIdx + 1] === p1.pathNodes[lcaIdx + 1]) {
      lcaIdx++;
    }
    const lcaNodeId = p0.pathNodes[lcaIdx];
    const branch0DelayPs = p0.delayPs - distDelay[lcaNodeId];
    const branch1DelayPs = p1.delayPs - distDelay[lcaNodeId];
    const branch0LenMm = p0.lengthMm - distLenMm[lcaNodeId];
    const branch1LenMm = p1.lengthMm - distLenMm[lcaNodeId];

    if (branch0LenMm <= 4.0 && branch1LenMm > Math.max(5.0, branch0LenMm * 2.2)) {
      topologyType = 'FLY_BY';
      flyByInfo = {
        daisyChainOrder: sinkPaths.map((sp) => ({
          designator: sp.designator,
          delayPs: Math.round(sp.delayPs * 100) / 100,
          lengthMm: Math.round(sp.lengthMm * 100) / 100
        })),
        interChipFlightPs: Math.round((p1.delayPs - p0.delayPs) * 100) / 100,
        maxStubMm: Math.round(branch0LenMm * 100) / 100,
        hasVttTermination: terminationResistors.some((r) => r.kind === 'PARALLEL_VTT')
      };
    } else {
      topologyType = 'T_BRANCH';
      tBranchInfo = {
        junctionNodeId: lcaNodeId,
        junctionCoord: { x: nodes[lcaNodeId].x, y: nodes[lcaNodeId].y, layerId: nodes[lcaNodeId].layerId },
        trunkLenMm: Math.round(distLenMm[lcaNodeId] * 100) / 100,
        trunkDelayPs: Math.round(distDelay[lcaNodeId] * 100) / 100,
        branches: sinkPaths.map((sp) => ({
          designator: sp.designator,
          branchLenMm: Math.round((sp.lengthMm - distLenMm[lcaNodeId]) * 100) / 100,
          branchDelayPs: Math.round((sp.delayPs - distDelay[lcaNodeId]) * 100) / 100,
          totalDelayPs: Math.round(sp.delayPs * 100) / 100
        })),
        asymmetryLenMm: Math.round(Math.abs(branch1LenMm - branch0LenMm) * 100) / 100,
        asymmetryDelayPs: Math.round(Math.abs(branch1DelayPs - branch0DelayPs) * 100) / 100
      };
    }
  }

  // Total copper length & per-layer breakdown
  const layerBreakdown = new Map();
  let totalCopperLenMm = 0;
  let totalCopperDelayPs = 0;
  for (const e of edges) {
    totalCopperLenMm += e.lengthMm;
    totalCopperDelayPs += e.delayPs;
    const prev = layerBreakdown.get(e.layerId) || { layerId: e.layerId, kind: e.tl.kind, lengthMm: 0, delayPs: 0, vpMmPerNs: e.tl.vpMmPerNs, z0: e.tl.z0 };
    prev.lengthMm += e.lengthMm;
    prev.delayPs += e.delayPs;
    layerBreakdown.set(e.layerId, prev);
  }

  const primarySink = sinkPaths.length > 0 ? sinkPaths[sinkPaths.length - 1] : null;
  // Count only unique traversed via transitions along the primary signal path (prevents 3-layer via double-counting)
  let viaModels;
  if (primarySink) {
    viaModels = primarySink.pathEdges.filter((pe) => pe.kind === 'VIA' && pe.viaModel).map((pe) => pe.viaModel);
  } else {
    const seenViaIds = new Set();
    viaModels = [];
    for (const vm of allViaModels) {
      if (vm.viaId && seenViaIds.has(vm.viaId)) continue;
      if (vm.viaId) seenViaIds.add(vm.viaId);
      viaModels.push(vm);
    }
  }
  const totalViaDelayPs = viaModels.reduce((acc, v) => acc + v.delayPs, 0);
  const flightTimePs = primarySink ? primarySink.delayPs : totalCopperDelayPs + totalViaDelayPs;
  const routedLengthMm = primarySink ? primarySink.lengthMm : totalCopperLenMm;
  const primaryPathPlanarMm = primarySink
    ? primarySink.pathEdges
        .filter((pe) => pe.kind === 'COPPER')
        .reduce((acc, pe) => acc + (pe.lengthMm || 0), 0)
    : totalCopperLenMm;

  return {
    netName,
    topologyType,
    tracks,
    arcs,
    vias,
    viaModels,
    pads,
    nodes,
    edges,
    sourceNodeId,
    sourcePad,
    sourceDesignator: sourcePad?.designator || null,
    sinkPaths,
    disconnectedSinks,
    tBranchInfo,
    flyByInfo,
    terminationResistors,
    layerBreakdown: [...layerBreakdown.values()],
    totalCopperLenMm,
    primaryPathPlanarMm,
    routedLengthMm,
    viaDelayPs: totalViaDelayPs,
    rawFlightTimePs: flightTimePs
  };
}

/**
 * Coalesce consecutive identical-TL segments in an ordered element list so arbitrary
 * collinear segmentation (1, 2, 4, 8, 16+ pieces) produces an IDENTICAL canonical network.
 */
function coalesceElements(elements) {
  const out = [];
  for (const el of elements) {
    if (el.kind === 'TL' && out.length > 0 && out[out.length - 1].kind === 'TL') {
      const prev = out[out.length - 1];
      const sameTl =
        prev.tl.kind === el.tl.kind &&
        Math.abs(prev.tl.z0 - el.tl.z0) < 1e-6 &&
        Math.abs(prev.tl.vpMmPerNs - el.tl.vpMmPerNs) < 1e-6 &&
        Math.abs(prev.tl.widthMm - el.tl.widthMm) < 1e-6 &&
        Math.abs(prev.tl.epsEff - el.tl.epsEff) < 1e-6;
      if (sameTl) {
        prev.lengthMm += el.lengthMm;
        continue;
      }
    }
    out.push(el.kind === 'TL' ? { ...el } : el);
  }
  return out;
}

/**
 * Build an EXACT topology-ordered electrical cascade tree from `topo.sourceNodeId`
 * to a specific `targetSinkPath` (default: furthest DRAM sink).
 *
 * Every VIA sits at its exact graph transition edge.
 * Every off-path subtree (T-branch sibling arm, Fly-by intermediate DRAM load, VTT termination tail)
 * attaches at its exact graph junction node and is solved recursively via exact ABCD -> Y_in(w).
 * Consecutive collinear TL pieces are coalesced, guaranteeing 100% mathematical segmentation invariance!
 */
export function buildTopologyChannelCascade(topo, targetSinkPath, opts = {}) {
  const {
    defaultOdtOhm = 60,
    rxCapPf = 1.8,
    hasVtt = false,
    vttOhm = 49.9,
    splitInductanceNh = 0
  } = opts;

  if (!targetSinkPath || !targetSinkPath.pathNodes || targetSinkPath.pathNodes.length < 2) {
    return {
      elements: [],
      rxLoad: { odtOhm: defaultOdtOhm, capPf: rxCapPf },
      targetDesignator: targetSinkPath?.designator || 'SINK'
    };
  }

  const mainNodeSet = new Set(targetSinkPath.pathNodes);
  const visitedOffPath = new Set(mainNodeSet);

  // Determine shunt load on a non-target graph node (e.g. intermediate DRAM pad or VTT resistor)
  const getNodeShuntLoad = (nodeId, isMainTerminal = false) => {
    const n = topo.nodes[nodeId];
    if (!n) return null;
    let capPf = 0;
    let conductance = 0;
    for (const p of n.pads) {
      if (p.role === 'DRAM' && !isMainTerminal) {
        capPf += rxCapPf;
        if (Number.isFinite(defaultOdtOhm) && defaultOdtOhm > 0 && !opts.noBranchOdt) {
          conductance += 1 / defaultOdtOhm;
        }
      } else if (p.role === 'RESISTOR') {
        const tr = topo.terminationResistors.find(
          (r) => r.designator === p.designator && (r.kind === 'PARALLEL_VTT' || r.kind === 'PARALLEL_AC_SPLIT')
        );
        if (tr) {
          const rVal = tr.ohms && tr.ohms > 0 ? tr.ohms : vttOhm;
          conductance += 1 / rVal;
        }
      }
    }
    if (capPf === 0 && conductance === 0) return null;
    return { capPf, conductance };
  };

  // Recursively build an off-path branch tree starting from edge `firstAdj` leaving `parentNodeId`
  const buildOffPathSubtree = (fromNodeId, firstAdj) => {
    const branchElems = [];
    let curAdj = firstAdj;
    let curNode = curAdj.to;

    while (true) {
      if (curAdj.kind === 'COPPER' && curAdj.edge) {
        if (curAdj.edge.lengthMm > 1e-6) {
          branchElems.push({ kind: 'TL', tl: curAdj.edge.tl, lengthMm: curAdj.edge.lengthMm });
        }
      } else if (curAdj.kind === 'VIA' && curAdj.viaModel) {
        branchElems.push({ kind: 'VIA', via: curAdj.viaModel });
      }

      visitedOffPath.add(curNode);

      // Find unvisited outgoing edges from curNode
      const nextAdjs = topo.nodes[curNode].adj.filter((a) => !visitedOffPath.has(a.to));
      const localLoad = getNodeShuntLoad(curNode, false);

      if (nextAdjs.length === 0) {
        return {
          elements: coalesceElements(branchElems),
          terminalLoad: localLoad || { capPf: 0, conductance: 0 },
          childBranches: []
        };
      }
      if (nextAdjs.length === 1 && !localLoad) {
        // Continue linearly along degree-2 chain (will coalesce collinear TL pieces automatically!)
        curAdj = nextAdjs[0];
        curNode = curAdj.to;
        continue;
      }

      // Junction or loaded intermediate node inside off-path subtree
      const children = nextAdjs.map((na) => buildOffPathSubtree(curNode, na));
      return {
        elements: coalesceElements(branchElems),
        terminalLoad: localLoad || { capPf: 0, conductance: 0 },
        childBranches: children
      };
    }
  };

  // Walk main path node-by-node and edge-by-edge in exact physical order
  const mainElements = [];
  const pNodes = targetSinkPath.pathNodes;
  const pEdges = targetSinkPath.pathEdges;

  // Put split-plane inductance at midpoint of total physical length if non-zero (invariant to segmentation!)
  const totalMainLenMm = pEdges.reduce((s, e) => s + (e.kind === 'COPPER' ? e.edge.lengthMm : 0), 0);
  let splitInserted = splitInductanceNh <= 0;
  let accumLenMm = 0;

  for (let i = 0; i < pNodes.length; i++) {
    const u = pNodes[i];
    const isSource = i === 0;
    const isTarget = i === pNodes.length - 1;

    // 1. Any intermediate pad shunt load directly on node u (e.g. Fly-by intermediate DRAM U2)
    if (!isSource && !isTarget) {
      const nodeLoad = getNodeShuntLoad(u, false);
      if (nodeLoad) {
        mainElements.push({ kind: 'SHUNT_LOAD', capPf: nodeLoad.capPf, conductance: nodeLoad.conductance });
      }
    }

    // 2. Any off-path branches hanging off node u (e.g. T-branch sibling arm at lcaNodeId, or VTT tail after U3!)
    if (!isSource) {
      const offAdjs = topo.nodes[u].adj.filter((a) => !visitedOffPath.has(a.to));
      for (const oa of offAdjs) {
        if (visitedOffPath.has(oa.to)) continue;
        const subtree = buildOffPathSubtree(u, oa);
        mainElements.push({ kind: 'SHUNT_BRANCH', branch: subtree });
      }
    }

    // 3. Advance along the i-th main-path edge to pNodes[i+1]
    if (i < pEdges.length) {
      const pe = pEdges[i];
      if (pe.kind === 'COPPER' && pe.edge) {
        const segLen = pe.edge.lengthMm;
        if (!splitInserted && accumLenMm + segLen >= totalMainLenMm * 0.5) {
          const pre = Math.max(0, totalMainLenMm * 0.5 - accumLenMm);
          const post = Math.max(0, segLen - pre);
          if (pre > 1e-6) mainElements.push({ kind: 'TL', tl: pe.edge.tl, lengthMm: pre });
          mainElements.push({ kind: 'SERIES_L', inductanceNh: splitInductanceNh });
          if (post > 1e-6) mainElements.push({ kind: 'TL', tl: pe.edge.tl, lengthMm: post });
          splitInserted = true;
        } else if (segLen > 1e-6) {
          mainElements.push({ kind: 'TL', tl: pe.edge.tl, lengthMm: segLen });
        }
        accumLenMm += segLen;
      } else if (pe.kind === 'VIA' && pe.viaModel) {
        mainElements.push({ kind: 'VIA', via: pe.viaModel });
      }
    }
  }

  // Receiver load at targetSinkPath.nodeId
  const rxOdt = opts.noRxOdt ? Infinity : defaultOdtOhm;

  return {
    elements: coalesceElements(mainElements),
    rxLoad: {
      odtOhm: rxOdt,
      capPf: rxCapPf
    },
    targetDesignator: targetSinkPath.designator
  };
}

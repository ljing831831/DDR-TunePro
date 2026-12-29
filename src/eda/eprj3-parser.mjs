/**
 * Complete multi-document JLCEDA Pro (.eprj3 / .epcb2 / .esch2) journal parser.
 * Faithfully replays append-only records, handles tombstones (`|||`), resolves FOOTPRINT pads
 * into PCB world coordinates, and extracts stackup (LAYER_PHYS by zIndex), copper pours,
 * keepout regions, board outline, traces (LINE/ARC), vias, nets, and schematic component values.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  decodeDotArc,
  parseEasyEdaComplexPolygon,
  parseEasyEdaPathRing,
  polyBBox,
  transformFootprintPoint
} from '../geometry/primitives.mjs';

export function parseRecordLine(line) {
  const sep = line.indexOf('||');
  if (sep < 0) return null;
  const headStr = line.slice(0, sep);
  let bodyStr = line.slice(sep + 2);
  if (bodyStr.endsWith('|')) bodyStr = bodyStr.slice(0, -1);
  let head;
  try {
    head = JSON.parse(headStr);
  } catch {
    return null;
  }
  if (!bodyStr) {
    return { head, body: null, tombstone: true, raw: line };
  }
  try {
    return { head, body: JSON.parse(bodyStr), tombstone: false, raw: line };
  } catch {
    return null;
  }
}

export function serializeRecord(head, body) {
  if (body === null || body === undefined) {
    return `${JSON.stringify(head)}|||`;
  }
  return `${JSON.stringify(head)}||${JSON.stringify(body)}|`;
}

/**
 * Parse a complete multi-DOCHEAD source file (.epcb2 or .esch2) into segmented documents.
 */
export function parseDocumentStream(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const lines = text.split(/\r?\n/);
  const documents = [];
  let currentDoc = null;
  let maxTicket = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) continue;
    const rec = parseRecordLine(raw);
    if (!rec) continue;
    if (typeof rec.head.ticket === 'number' && rec.head.ticket > maxTicket) {
      maxTicket = rec.head.ticket;
    }
    if (rec.head.type === 'DOCHEAD' && rec.body) {
      currentDoc = {
        docType: rec.body.docType,
        uuid: rec.body.uuid || '',
        headRecord: rec,
        startLine: i,
        endLine: i,
        records: new Map(),
        rawRecords: [rec],
        maxTicket: rec.head.ticket || 0
      };
      documents.push(currentDoc);
      continue;
    }
    if (!currentDoc) continue;
    currentDoc.endLine = i;
    currentDoc.rawRecords.push(rec);
    if (typeof rec.head.ticket === 'number' && rec.head.ticket > currentDoc.maxTicket) {
      currentDoc.maxTicket = rec.head.ticket;
    }
    const idKey = `${rec.head.type}::${rec.head.id ?? ''}`;
    if (rec.tombstone) {
      currentDoc.records.delete(idKey);
    } else {
      currentDoc.records.set(idKey, rec);
    }
  }

  return { filePath, lines, documents, maxTicket };
}

/**
 * Locate .eprj3, primary .epcb2, and all .esch2 files given either a project directory,
 * a .eprj3 manifest path, or a direct .epcb2 file path.
 */
export function resolveProjectFiles(inputPath) {
  const abs = path.resolve(inputPath);
  const stat = fs.statSync(abs);

  let projectDir = null;
  let eprj3Path = null;
  let pcbPath = null;
  let schPaths = [];

  if (stat.isFile() && abs.toLowerCase().endsWith('.epcb2')) {
    pcbPath = abs;
    const maybeParent = path.dirname(path.dirname(abs));
    const candidates = fs.readdirSync(maybeParent).filter((f) => f.toLowerCase().endsWith('.eprj3'));
    if (candidates.length > 0) {
      projectDir = maybeParent;
      eprj3Path = path.join(maybeParent, candidates[0]);
    }
  } else {
    if (stat.isFile() && abs.toLowerCase().endsWith('.eprj3')) {
      eprj3Path = abs;
      projectDir = path.dirname(abs);
    } else if (stat.isDirectory()) {
      projectDir = abs;
      const candidates = fs.readdirSync(projectDir).filter((f) => f.toLowerCase().endsWith('.eprj3'));
      if (candidates.length > 0) eprj3Path = path.join(projectDir, candidates[0]);
    }
  }

  if (projectDir) {
    const pcbDir = path.join(projectDir, 'pcb');
    if (fs.existsSync(pcbDir)) {
      const pcbs = fs.readdirSync(pcbDir).filter((f) => f.toLowerCase().endsWith('.epcb2')).sort();
      if (!pcbPath && pcbs.length > 0) pcbPath = path.join(pcbDir, pcbs[0]);
    }
    const schDir = path.join(projectDir, 'sch');
    if (fs.existsSync(schDir)) {
      const walk = (d) => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.name.toLowerCase().endsWith('.esch2')) schPaths.push(full);
        }
      };
      walk(schDir);
      schPaths.sort();
    }
  }

  if (!pcbPath) {
    throw new Error(`Could not locate any .epcb2 file from path: ${inputPath}`);
  }

  let manifest = null;
  if (eprj3Path && fs.existsSync(eprj3Path)) {
    manifest = JSON.parse(fs.readFileSync(eprj3Path, 'utf8'));
  }

  return { projectDir, eprj3Path, pcbPath, schPaths, manifest };
}

function parseKeyedId(idStr) {
  if (typeof idStr !== 'string' || !idStr.startsWith('[')) return null;
  try {
    const arr = JSON.parse(idStr);
    return Array.isArray(arr) ? arr : null;
  } catch {
    return null;
  }
}

/**
 * Parse schematic component attributes (Designator -> { value, name, mpn, cNumber, partId, pins })
 * so termination resistor values and IC names can be cross-referenced with PCB layout.
 */
function parseSchematicComponents(schPaths) {
  const byDesignator = new Map();
  for (const schPath of schPaths) {
    const stream = parseDocumentStream(schPath);
    for (const doc of stream.documents) {
      if (doc.docType !== 'SCH_PAGE') continue;
      const comps = new Map();
      const attrsByParent = new Map();

      for (const rec of doc.records.values()) {
        if (rec.head.type === 'COMPONENT') {
          comps.set(rec.head.id, rec);
        } else if (rec.head.type === 'ATTR' && rec.body.parentId) {
          if (!attrsByParent.has(rec.body.parentId)) attrsByParent.set(rec.body.parentId, {});
          attrsByParent.get(rec.body.parentId)[rec.body.key] = {
            value: rec.body.value,
            id: rec.head.id,
            rec
          };
        }
      }

      for (const [compId, compRec] of comps) {
        const attrMap = attrsByParent.get(compId) || {};
        const compAttrs = compRec.body.attrs || {};
        const designator = attrMap.Designator?.value || compAttrs.Designator || '';
        if (!designator) continue;
        byDesignator.set(designator, {
          designator,
          compId,
          schPath,
          value: attrMap.Value?.value ?? compAttrs.Value ?? '',
          valueAttrId: attrMap.Value?.id ?? null,
          name: attrMap.Name?.value ?? compAttrs.Name ?? '',
          mpn: attrMap['Manufacturer Part']?.value ?? compAttrs['Manufacturer Part'] ?? '',
          supplierPart: attrMap['Supplier Part']?.value ?? compAttrs['Supplier Part'] ?? ''
        });
      }
    }
  }
  return byDesignator;
}

/**
 * Load and fully parse a JLCEDA Pro project (.eprj3 / .epcb2).
 */
export function loadEprj3Project(inputPath) {
  const files = resolveProjectFiles(inputPath);
  const pcbStream = parseDocumentStream(files.pcbPath);

  const footprints = new Map();
  let pcbDoc = null;

  for (const doc of pcbStream.documents) {
    if (doc.docType === 'FOOTPRINT') {
      const pads = [];
      let title = '';
      for (const rec of doc.records.values()) {
        if (rec.head.type === 'META') title = rec.body.title || '';
        if (rec.head.type === 'PAD') {
          pads.push({
            id: rec.head.id,
            num: String(rec.body.num ?? ''),
            layerId: rec.body.layerId,
            centerX: Number(rec.body.centerX || 0),
            centerY: Number(rec.body.centerY || 0),
            padAngle: Number(rec.body.padAngle || 0),
            defaultPad: rec.body.defaultPad || { padType: 'ELLIPSE', width: 20, height: 20 },
            hole: rec.body.hole || null,
            padLen: Number(rec.body.padLen || 0),
            propagationDelay: Number(rec.body.propagationDelay || 0)
          });
        }
      }
      footprints.set(doc.uuid, { uuid: doc.uuid, title, pads });
    } else if (doc.docType === 'PCB') {
      pcbDoc = doc;
    }
  }

  if (!pcbDoc) {
    throw new Error(`No PCB DOCHEAD document found inside ${files.pcbPath}`);
  }

  const layers = new Map();
  const layerPhys = new Map();
  const nets = new Map();
  const components = new Map();
  const compAttrs = new Map();
  const padNetMap = new Map();
  const tracks = [];
  const arcs = [];
  const vias = [];
  const pours = [];
  const pouredMap = new Map();
  const keepouts = [];
  const boardOutlines = [];
  const fills = [];
  const rules = [];
  const standalonePads = [];
  let meta = {};

  for (const rec of pcbDoc.records.values()) {
    const t = rec.head.type;
    const b = rec.body;
    if (t === 'META') {
      meta = b;
    } else if (t === 'LAYER') {
      const keyed = parseKeyedId(rec.head.id);
      const layerId = b.layerId ?? (keyed ? Number(keyed[1]) : null);
      if (layerId !== null) {
        layers.set(layerId, {
          layerId,
          layerType: b.layerType,
          layerName: b.layerName,
          use: Boolean(b.use),
          show: Boolean(b.show),
          locked: Boolean(b.locked)
        });
      }
    } else if (t === 'LAYER_PHYS') {
      const keyed = parseKeyedId(rec.head.id);
      const layerId = keyed ? Number(keyed[1]) : null;
      if (layerId !== null) {
        layerPhys.set(layerId, {
          layerId,
          material: b.material || '',
          thicknessMil: Number(b.thickness || 0),
          permittivity: Number(b.permittivity || 0),
          lossTangent: Number(b.lossTangent || 0),
          zIndex: Number(b.zIndex ?? 0)
        });
      }
    } else if (t === 'NET') {
      const keyed = parseKeyedId(rec.head.id);
      const netName = keyed ? String(keyed[1] ?? '') : '';
      if (netName) {
        nets.set(netName, {
          netName,
          netType: b.netType || null,
          differentialName: b.differentialName || null,
          isPositiveNet: Boolean(b.isPositiveNet),
          equalLengthGroupName: b.equalLengthGroupName || null
        });
      }
    } else if (t === 'COMPONENT') {
      components.set(rec.head.id, {
        id: rec.head.id,
        layerId: Number(b.layerId || 1),
        x: Number(b.x || 0),
        y: Number(b.y || 0),
        angle: Number(b.angle || 0),
        locked: Boolean(b.locked),
        attrs: b.attrs || {},
        designator: '',
        footprintUuid: '',
        value: '',
        mpn: '',
        pads: []
      });
    } else if (t === 'ATTR' && b.parentId) {
      if (!compAttrs.has(b.parentId)) compAttrs.set(b.parentId, {});
      compAttrs.get(b.parentId)[b.key] = b.value;
    } else if (t === 'PAD_NET') {
      const keyed = parseKeyedId(rec.head.id);
      if (keyed && keyed.length >= 4) {
        const compId = String(keyed[1]);
        const padNum = String(keyed[2]);
        const padElemId = String(keyed[3]);
        padNetMap.set(`${compId}::${padElemId}`, {
          compId,
          padNum,
          padElemId,
          netName: b.padNet || '',
          padLenMil: b.padLen != null ? Number(b.padLen) : 0,
          propagationDelayPs: b.propagationDelay != null ? Number(b.propagationDelay) : 0
        });
        padNetMap.set(`${compId}::NUM::${padNum}`, {
          compId,
          padNum,
          padElemId,
          netName: b.padNet || '',
          padLenMil: b.padLen != null ? Number(b.padLen) : 0,
          propagationDelayPs: b.propagationDelay != null ? Number(b.propagationDelay) : 0
        });
      }
    } else if (t === 'LINE') {
      const lengthMil = Math.hypot(b.endX - b.startX, b.endY - b.startY);
      tracks.push({
        id: rec.head.id,
        ticket: rec.head.ticket,
        type: 'LINE',
        layerId: Number(b.layerId),
        netName: b.netName || '',
        startX: Number(b.startX),
        startY: Number(b.startY),
        endX: Number(b.endX),
        endY: Number(b.endY),
        width: Number(b.width),
        locked: Boolean(b.locked),
        lengthMil,
        raw: rec
      });
    } else if (t === 'ARC') {
      const info = decodeDotArc(b.startX, b.startY, b.endX, b.endY, b.angle);
      arcs.push({
        id: rec.head.id,
        ticket: rec.head.ticket,
        type: 'ARC',
        layerId: Number(b.layerId),
        netName: b.netName || '',
        startX: Number(b.startX),
        startY: Number(b.startY),
        endX: Number(b.endX),
        endY: Number(b.endY),
        angle: Number(b.angle),
        arcType: b.arcType || 'DOT',
        width: Number(b.width),
        locked: Boolean(b.locked),
        lengthMil: info.length,
        arcInfo: info,
        raw: rec
      });
    } else if (t === 'VIA') {
      vias.push({
        id: rec.head.id,
        ticket: rec.head.ticket,
        type: 'VIA',
        netName: b.netName || '',
        ruleName: b.ruleName || '',
        centerX: Number(b.centerX),
        centerY: Number(b.centerY),
        holeDiameter: Number(b.holeDiameter),
        viaDiameter: Number(b.viaDiameter),
        viaType: b.viaType || 'NORMAL',
        locked: Boolean(b.locked),
        propagationDelayPs: Number(b.propagationDelay || 0),
        raw: rec
      });
    } else if (t === 'PAD') {
      standalonePads.push({
        id: rec.head.id,
        compId: null,
        designator: 'FREE',
        num: String(b.num ?? ''),
        layerId: Number(b.layerId),
        netName: b.netName || '',
        x: Number(b.centerX),
        y: Number(b.centerY),
        angle: Number(b.padAngle || 0),
        width: Number(b.defaultPad?.width || 20),
        height: Number(b.defaultPad?.height || 20),
        padType: b.defaultPad?.padType || 'ELLIPSE',
        hole: b.hole || null,
        padLenMil: Number(b.padLen || 0),
        propagationDelayPs: Number(b.propagationDelay || 0)
      });
    } else if (t === 'POUR') {
      const poly = parseEasyEdaComplexPolygon(b.path);
      pours.push({
        id: rec.head.id,
        layerId: Number(b.layerId),
        netName: b.netName || '',
        name: b.name || '',
        order: Number(b.order ?? 0),
        locked: Boolean(b.locked),
        polygon: poly,
        raw: rec
      });
    } else if (t === 'POURED') {
      const keyed = parseKeyedId(rec.head.id);
      const pourId = keyed ? String(keyed[1]) : rec.head.id;
      const fillsArr = [];
      for (const pf of b.pourFill || []) {
        const poly = parseEasyEdaComplexPolygon(pf.path);
        if (poly) fillsArr.push(poly);
      }
      pouredMap.set(pourId, fillsArr);
    } else if (t === 'REGION') {
      const poly = parseEasyEdaComplexPolygon(b.path);
      keepouts.push({
        id: rec.head.id,
        layerId: Number(b.layerId),
        regionType: b.regionType || 'PROHIBIT',
        prohibitType: Array.isArray(b.prohibitType) ? b.prohibitType : [],
        name: b.name || '',
        polygon: poly
      });
    } else if (t === 'POLY') {
      if (Number(b.layerId) === 11 && Array.isArray(b.path)) {
        const ring = parseEasyEdaPathRing(b.path);
        if (ring.length >= 3) {
          boardOutlines.push({
            id: rec.head.id,
            ring,
            bbox: polyBBox(ring)
          });
        }
      }
    } else if (t === 'FILL') {
      const poly = parseEasyEdaComplexPolygon(b.path);
      if (poly) {
        fills.push({
          id: rec.head.id,
          layerId: Number(b.layerId),
          netName: b.netName || '',
          polygon: poly
        });
      }
    } else if (t === 'RULE') {
      rules.push({ id: rec.head.id, body: b });
    }
  }

  // Merge schematic component values (resistor ohms, IC names)
  const schComps = parseSchematicComponents(files.schPaths);

  // Bind component attributes and resolve footprint pads into PCB world coordinates
  const allPads = [...standalonePads];
  for (const [compId, comp] of components) {
    const am = compAttrs.get(compId) || {};
    comp.designator = am.Designator || comp.attrs.Designator || compId.slice(0, 6);
    comp.footprintUuid = am.Footprint || '';
    const schInfo = schComps.get(comp.designator);
    comp.value = am.Value || comp.attrs.Value || schInfo?.value || '';
    comp.mpn = am['Manufacturer Part'] || comp.attrs['Manufacturer Part'] || schInfo?.mpn || '';
    comp.name = am.Name || comp.attrs.Name || schInfo?.name || '';
    if (!comp.name && comp.attrs.DeviceName) {
      try {
        comp.name = JSON.parse(comp.attrs.DeviceName).name || '';
      } catch {
        comp.name = String(comp.attrs.DeviceName);
      }
    }

    const fp = footprints.get(comp.footprintUuid);
    if (fp) {
      comp.footprintTitle = fp.title;
      const isBottom = comp.layerId === 2;
      for (const fpad of fp.pads) {
        const wpt = transformFootprintPoint(fpad.centerX, fpad.centerY, comp.x, comp.y, comp.angle, isBottom);
        const pnet =
          padNetMap.get(`${compId}::${fpad.id}`) ||
          padNetMap.get(`${compId}::NUM::${fpad.num}`) ||
          null;
        let worldLayerId = fpad.layerId;
        if (isBottom) {
          if (fpad.layerId === 1) worldLayerId = 2;
          else if (fpad.layerId === 2) worldLayerId = 1;
        }
        const padObj = {
          id: `${compId}:${fpad.id}`,
          compId,
          designator: comp.designator,
          num: fpad.num,
          layerId: worldLayerId,
          netName: pnet?.netName || '',
          x: wpt.x,
          y: wpt.y,
          angle: (comp.angle + (isBottom ? -fpad.padAngle : fpad.padAngle)) % 360,
          width: Number(fpad.defaultPad?.width || 20),
          height: Number(fpad.defaultPad?.height || 20),
          padType: fpad.defaultPad?.padType || 'ELLIPSE',
          hole: fpad.hole || null,
          padLenMil: pnet?.padLenMil || fpad.padLen || 0,
          propagationDelayPs: pnet?.propagationDelayPs || fpad.propagationDelay || 0
        };
        comp.pads.push(padObj);
        allPads.push(padObj);
      }
    }
  }

  // Extract default clearance rule from RULE_SAFE if present (default JLC 3.5–5 mil)
  let minClearanceMil = 5.0;
  let minTrackWidthMil = 3.5;
  for (const r of rules) {
    if (r.body.ruleState === 'DEFAULT' && r.body.ruleContext?.safeSpacing) {
      const ss = r.body.ruleContext.safeSpacing[0];
      if (ss?.content?.[0]?.[0]) {
        const v = Number(ss.content[0][0]);
        if (v > 0 && v < 25) minClearanceMil = v;
      }
    }
  }

  // Board bounding box
  let boardBBox = null;
  if (boardOutlines.length > 0) {
    boardBBox = boardOutlines[0].bbox;
  } else if (allPads.length > 0) {
    boardBBox = polyBBox(allPads.map((p) => ({ x: p.x, y: p.y })));
  }

  return {
    files,
    meta,
    pcbStream,
    pcbDoc,
    layers,
    layerPhys,
    nets,
    components,
    schComps,
    footprints,
    pads: allPads,
    tracks,
    arcs,
    vias,
    pours,
    pouredMap,
    keepouts,
    boardOutlines,
    boardBBox,
    fills,
    rules,
    designRules: {
      minClearanceMil,
      minTrackWidthMil
    }
  };
}

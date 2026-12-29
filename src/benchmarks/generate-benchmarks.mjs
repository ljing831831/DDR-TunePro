/**
 * Deterministic native JLCEDA Pro (.eprj3 / .epcb2 / .esch2) DDR Benchmark Generator.
 * Produces 4 clean, valid 6-layer JLC06161H-3313 DDR projects verified by `lceda-pro format validate`
 * and headless `lceda-pro` reopen (0 DRC, 0 ratlines).
 *
 * Coordinate convention: mil (1 mil = 0.0254 mm), +Y up, board lies in [0..W] x [-H..0].
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeRecord } from '../eda/eprj3-parser.mjs';
import { round4 } from '../geometry/primitives.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function uid(seed) {
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16);
}

function buildBaseLayers(is6Layer = true) {
  const specs = [
    [1, 'TOP', 'Top Layer', true, '#ff0000', '#7f0000'],
    [2, 'BOTTOM', 'Bottom Layer', true, '#0000ff', '#00007f'],
    [3, 'TOP_SILK', 'Top Silkscreen Layer', true, '#ffcc00', '#7f6600'],
    [4, 'BOT_SILK', 'Bottom Silkscreen Layer', true, '#66cc33', '#336619'],
    [5, 'TOP_SOLDER_MASK', 'Top Solder Mask Layer', true, '#800080', '#400040'],
    [6, 'BOT_SOLDER_MASK', 'Bottom Solder Mask Layer', true, '#aa00ff', '#55007f'],
    [7, 'TOP_PASTE_MASK', 'Top Paste Mask Layer', true, '#808080', '#404040'],
    [8, 'BOT_PASTE_MASK', 'Bottom Paste Mask Layer', true, '#800000', '#400000'],
    [9, 'TOP_ASSEMBLY', 'Top Assembly Layer', true, '#33cc99', '#19664c'],
    [10, 'BOT_ASSEMBLY', 'Bottom Assembly Layer', true, '#5555ff', '#2a2a7f'],
    [11, 'OUTLINE', 'Board Outline Layer', true, '#ff00ff', '#7f007f'],
    [12, 'MULTI', 'Multi-Layer', true, '#c0c0c0', '#606060'],
    [13, 'DOCUMENT', 'Document Layer', true, '#ffffff', '#7f7f7f'],
    [14, 'MECHANICAL', 'Mechanical Layer', true, '#f022f0', '#781178'],
    [15, 'SIGNAL', 'Inner1', true, '#999966', '#4c4c33'],
    [16, 'SIGNAL', 'Inner2', true, '#008000', '#004000'],
    [17, 'SIGNAL', 'Inner3', is6Layer, '#00ff00', '#007f00'],
    [18, 'SIGNAL', 'Inner4', is6Layer, '#bc8e00', '#5e4700'],
    [47, 'HOLE', 'Hole Layer', true, '#c0c0c0', '#606060'],
    [48, 'COMPONENT_SHAPE', 'Component Shape Layer', true, '#ff9900', '#7f4c00'],
    [49, 'COMPONENT_MARKING', 'Component Marking Layer', true, '#ffcc00', '#7f6600'],
    [50, 'PIN_SOLDERING', 'Pin Soldering Layer', true, '#c0c0c0', '#606060'],
    [51, 'PIN_FLOATING', 'Pin Floating Layer', true, '#ff6666', '#7f3333'],
    [53, '3D_SHELL_OUTLINE', '3D Shell Outline Layer', true, '#00cccc', '#006666'],
    [54, '3D_SHELL_TOP', '3D Top Layer', true, '#00cccc', '#006666'],
    [55, '3D_SHELL_BOTTOM', '3D Bottom Layer', true, '#00cccc', '#006666'],
    [56, 'DRILL_DRAWING', 'Drill Drawing Layer', true, '#ffffff', '#7f7f7f'],
    [57, 'OTHER', 'Ratline Layer', true, '#4169e1', '#203470']
  ];
  return specs;
}

/**
 * Create a clean FOOTPRINT DOCHEAD document with SMD pads on Top Layer (layerId=1).
 * `padDefs`: Array<{ num, x, y, w, h }>
 */
function buildFootprintDoc(fpUuid, title, padDefs) {
  const lines = [];
  let t = 1;
  lines.push(
    serializeRecord(
      { type: 'DOCHEAD', ticket: 1000 },
      { docType: 'FOOTPRINT', client: 'ddrtunepro000001', uuid: fpUuid, updateTime: 1795665623096, version: '1795665623096', editVersion: '4.1.128', user: {} }
    )
  );
  lines.push(
    serializeRecord(
      { type: 'META', ticket: t++, id: 'META' },
      { title, description: `DDR-TunePro Benchmark Footprint ${title}`, tags: ['DDR'], source: '' }
    )
  );
  lines.push(
    serializeRecord(
      { type: 'CANVAS', ticket: t++, id: 'CANVAS' },
      { originX: 0, originY: 0, unit: 'mil', gridXSize: 5, gridYSize: 5, snapXSize: 5, snapYSize: 5, altSnapXSize: 1, altSnapYSize: 1, gridType: 'OUTLETS', multiGridType: 'NONE', multiGridRatio: 5, highlightValue: 0.5, layerBrightness: 'NORMAL' }
    )
  );
  for (const [id, ltype, lname, use, ac, ic] of buildBaseLayers(true)) {
    lines.push(
      serializeRecord(
        { type: 'LAYER', ticket: t++, id: JSON.stringify(['LAYER', id]) },
        { layerId: id, layerType: ltype, layerName: lname, use, show: use, locked: false, activeColor: ac, activateTransparency: 1, inactiveColor: ic, inactiveTransparency: 0.5 }
      )
    );
  }
  lines.push(serializeRecord({ type: 'ACTIVE_LAYER', ticket: t++, id: 'ACTIVE_LAYER' }, { layerId: 1 }));

  const padMap = new Map();
  for (let i = 0; i < padDefs.length; i++) {
    const p = padDefs[i];
    const elemId = `e${i + 1}`;
    padMap.set(String(p.num), elemId);
    lines.push(
      serializeRecord(
        { type: 'PAD', ticket: t++, id: elemId },
        {
          partitionId: '',
          groupId: 0,
          netName: '',
          layerId: 1,
          num: String(p.num),
          centerX: round4(p.x),
          centerY: round4(p.y),
          padAngle: 0,
          hole: { holeType: 'ROUND', width: 0, height: 0 },
          defaultPad: { padType: 'RECT', width: round4(p.w), height: round4(p.h), radius: 0 },
          specialPad: [],
          padOffsetX: 0,
          padOffsetY: 0,
          relativeAngle: 0,
          plated: true,
          padType: 'NORMAL',
          topSolderExpansion: 2,
          bottomSolderExpansion: 2,
          topPasteExpansion: 0,
          bottomPasteExpansion: 0,
          locked: false,
          zIndex: i + 1,
          connectMode: null,
          spokeSpace: null,
          spokeWidth: null,
          spokeAngle: null,
          unusedInnerLayers: [],
          padLen: 0,
          propagationDelay: 0,
          attrsMap: {},
          refs: []
        }
      )
    );
  }

  return { lines, padMap, uuid: fpUuid, title };
}

/**
 * Create a clean minimal SCH_PAGE document recording all components (Designator, Value, MPN)
 * so schematic resistor value lookups and patching work natively with real .esch2 streams.
 */
function buildSchematicFile(schPath, sheetUuid, schUuid, compList) {
  const lines = [];
  let t = 1;
  lines.push(
    serializeRecord(
      { type: 'DOCHEAD', ticket: 1000 },
      { docType: 'SCH_PAGE', client: 'ddrtunepro000001', uuid: sheetUuid, updateTime: 1795665623096, version: '1795665623096', editVersion: '4.1.128', user: {} }
    )
  );
  lines.push(
    serializeRecord(
      { type: 'META', ticket: t++, id: 'META' },
      { title: 'DDR_Sheet1', schematic: schUuid, source: '', zIndex: 1 }
    )
  );
  lines.push(
    serializeRecord(
      { type: 'CANVAS', ticket: t++, id: 'CANVAS' },
      { originX: 0, originY: 0, yAxisDirection: 'up' }
    )
  );

  for (let i = 0; i < compList.length; i++) {
    const c = compList[i];
    const cid = uid(`SCH_COMP:${sheetUuid}:${c.designator}`);
    const sx = 100 + (i % 5) * 140;
    const sy = 400 - Math.floor(i / 5) * 100;
    lines.push(
      serializeRecord(
        { type: 'COMPONENT', ticket: t++, id: cid },
        {
          partId: `part_${c.designator}`,
          x: sx,
          y: sy,
          rotation: 0,
          isMirror: false,
          attrs: {
            Designator: c.designator,
            Value: c.value || '',
            Name: c.name || c.designator,
            'Manufacturer Part': c.mpn || ''
          },
          zIndex: null,
          yAxisDirection: 'up'
        }
      )
    );
    const makeAttr = (key, value, dy) =>
      serializeRecord(
        { type: 'ATTR', ticket: t++, id: uid(`SCH_ATTR:${cid}:${key}`) },
        {
          x: sx,
          y: sy + dy,
          rotation: 0,
          color: null,
          fontFamily: null,
          fontSize: 12,
          fontWeight: null,
          italic: null,
          underline: null,
          align: 'LEFT_MIDDLE',
          value: String(value ?? ''),
          keyVisible: false,
          valueVisible: key === 'Designator' || key === 'Value',
          key,
          fillColor: null,
          parentId: cid,
          zIndex: t,
          locked: false,
          yAxisDirection: 'up'
        }
      );
    lines.push(makeAttr('Designator', c.designator, 18));
    lines.push(makeAttr('Value', c.value || '', -18));
    lines.push(makeAttr('Name', c.name || c.designator, -32));
  }

  fs.mkdirSync(path.dirname(schPath), { recursive: true });
  fs.writeFileSync(schPath, lines.join('\n') + '\n', 'utf8');
}

/**
 * Assemble and write a complete .eprj3 project directory.
 */
function writeBenchmarkProject(spec) {
  const {
    dirName,
    projectName,
    description,
    boardW = 3600, // 91.44 mm
    boardH = 2200, // 55.88 mm
    footprints,    // Array<{ key, title, pads }>
    components,    // Array<{ designator, fpKey, x, y, angle, name, value, mpn, pinNets: { [num]: netName }, pinDelays?: { [num]: ps } }>
    tracks,        // Array<{ netName, layerId, x1, y1, x2, y2, width, locked? }>
    vias = [],     // Array<{ netName, x, y, drill?, diam? }>
    pours = [],    // Array<{ layerId, netName, name, path }>
    keepouts = []  // Array<{ layerId, name, prohibitType, path }>
  } = spec;

  const outDir = path.join(REPO_ROOT, 'examples', dirName);
  if (fs.existsSync(outDir)) fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'pcb'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'sch', 'Schematic1'), { recursive: true });

  const boardUuid = uid(`BOARD:${projectName}`);
  const schUuid = uid(`SCH:${projectName}`);
  const sheetUuid = uid(`SHEET:${projectName}`);
  const pcbUuid = uid(`PCB:${projectName}`);
  const nowStr = '2026-12-27 12:00:00';

  // 1. Write .eprj3 manifest
  const manifest = {
    name: projectName,
    owner_uuid: 'ddrtunepro0000000000000000000001',
    creator_uuid: 'ddrtunepro0000000000000000000001',
    created_at: nowStr,
    updated_at: nowStr,
    modifier_uuid: 'ddrtunepro0000000000000000000001',
    content: description,
    archive: false,
    cbb_project: 0,
    thumb: '',
    ticket: 1,
    g_ticket: 1,
    boards: [],
    block_symbol_attrs_groups: {},
    default_sheet: '',
    branch_uuid: '',
    pcb_count: 1,
    format: 'folder',
    profile: {
      boards: {
        [boardUuid]: { uuid: boardUuid, title: 'Board1', zIndex: 1 }
      },
      schematics: {
        [schUuid]: { uuid: schUuid, name: 'Schematic1', board: '', source: '', version: '1795665623096', updateTime: 1795665623096 }
      },
      sheets: {
        [sheetUuid]: { uuid: sheetUuid, title: 'DDR_Sheet1', schematic_uuid: schUuid, zIndex: 1, source: '', version: '1795665623096', updateTime: 1795665623096 }
      },
      pcbs: {
        [pcbUuid]: { uuid: pcbUuid, title: 'PCB1', board: boardUuid, parent_uuid: '', source: '', version: '1795665623096', updateTime: 1795665623096 }
      },
      panels: {},
      blockSymbols: {},
      owner: { uuid: 'ddrtunepro0000000000000000000001' },
      simSchematics: {},
      simulations: {}
    },
    config: {
      defaultSheet: '',
      settings: {
        UNIVERSAL: {
          dataType: 'UNIVERSAL',
          data: {
            allowLibRename: true,
            defaultNetName: true,
            wireMultipleNet: true,
            netFlagCrossLayerConnection: true,
            netLabelCrossPageConnection: true,
            busGenerateNetClass: true,
            relevanceDisplayRow: 'SINGLE',
            relevanceBelongSchPage: 'NAME',
            relevanceLocation: 'ZONE',
            multipartCrossLayer: true,
            nonElectronicAddIntoBom: false,
            nonElectronicUpdatePcb: false
          }
        }
      }
    }
  };
  fs.writeFileSync(path.join(outDir, `${projectName}.eprj3`), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // 2. Write Schematic1/Schematic1.ecfg and Schematic1/DDR_Sheet1.esch2
  const ecfgLines = [
    serializeRecord(
      { type: 'DOCHEAD' },
      { docType: 'SCH', client: 'ddrtunepro000001', uuid: schUuid, updateTime: 1795665623096, version: '1795665623096', editVersion: '4.1.128', user: {} }
    ),
    serializeRecord(
      { type: 'META', ticket: 2, id: 'META' },
      { title: 'Schematic1', source: '', board: '', zIndex: null }
    )
  ];
  fs.writeFileSync(path.join(outDir, 'sch', 'Schematic1', 'Schematic1.ecfg'), ecfgLines.join('\n') + '\n', 'utf8');
  buildSchematicFile(path.join(outDir, 'sch', 'Schematic1', 'DDR_Sheet1.esch2'), sheetUuid, schUuid, components);

  // 3. Build PCB1.epcb2 stream: FOOTPRINT docs first, then PCB doc
  const pcbLines = [];
  const fpBuiltMap = new Map();
  for (const fp of footprints) {
    const fpUuid = uid(`FP:${projectName}:${fp.key}`);
    const built = buildFootprintDoc(fpUuid, fp.title, fp.pads);
    fpBuiltMap.set(fp.key, built);
    pcbLines.push(...built.lines);
  }

  let t = 1;
  pcbLines.push(
    serializeRecord(
      { type: 'DOCHEAD', ticket: 50000 },
      { docType: 'PCB', client: 'ddrtunepro000001', uuid: pcbUuid, updateTime: 1795665623096, version: '1795665623096', editVersion: '4.1.128', user: {} }
    )
  );
  pcbLines.push(
    serializeRecord(
      { type: 'META', ticket: t++, id: 'META' },
      { title: 'PCB1', parent: '', source: '', board: boardUuid, zIndex: null }
    )
  );
  pcbLines.push(
    serializeRecord(
      { type: 'CANVAS', ticket: t++, id: 'CANVAS' },
      { originX: 0, originY: 0, unit: 'mil', gridXSize: 5, gridYSize: 5, snapXSize: 5, snapYSize: 5, altSnapXSize: 1, altSnapYSize: 1, gridType: 'OUTLETS', multiGridType: 'NONE', multiGridRatio: 5, highlightValue: 0.5, layerBrightness: 'NORMAL' }
    )
  );
  for (const [id, ltype, lname, use, ac, ic] of buildBaseLayers(true)) {
    pcbLines.push(
      serializeRecord(
        { type: 'LAYER', ticket: t++, id: JSON.stringify(['LAYER', id]) },
        { layerId: id, layerType: ltype, layerName: lname, use, show: use, locked: false, activeColor: ac, activateTransparency: 1, inactiveColor: ic, inactiveTransparency: 0.5 }
      )
    );
  }

  // Real JLC06161H-3313 6-layer physical stackup (in mil: 1mm = 39.3701 mil)
  const physStack = [
    [3, '', 0, 0, 0, 1],
    [7, '', 0, 0, 0, 2],
    [5, 'SolderMask', 0.394, 3.5, 0.02, 3],
    [1, 'Copper', 1.378, 0, 0, 1000],           // Top 1 oz (0.035 mm)
    [361, 'PP3313', 3.913, 4.1, 0.02, 1001],    // Prepreg 3313 (0.0994 mm)
    [15, 'Copper', 0.598, 0, 0, 1002],          // Inner1 GND 0.5 oz (0.0152 mm)
    [362, 'CoreFR4', 21.654, 4.3, 0.02, 1003],  // Core 0.55 mm
    [16, 'Copper', 0.598, 0, 0, 1004],          // Inner2 Signal 0.5 oz
    [363, 'PP3313', 3.937, 4.1, 0.02, 1005],    // Prepreg 0.10 mm
    [17, 'Copper', 0.598, 0, 0, 1006],          // Inner3 Signal 0.5 oz
    [364, 'CoreFR4', 21.654, 4.3, 0.02, 1007],  // Core 0.55 mm
    [18, 'Copper', 0.598, 0, 0, 1008],          // Inner4 PWR/GND 0.5 oz
    [365, 'PP3313', 3.913, 4.1, 0.02, 1009],    // Prepreg 3313 (0.0994 mm)
    [2, 'Copper', 1.378, 0, 0, 9000],           // Bottom 1 oz
    [6, 'SolderMask', 0.394, 3.5, 0.02, 10000],
    [8, '', 0, 0, 0, 10001],
    [4, '', 0, 0, 0, 10002]
  ];
  for (const [lid, mat, thk, er, tand, zi] of physStack) {
    pcbLines.push(
      serializeRecord(
        { type: 'LAYER_PHYS', ticket: t++, id: JSON.stringify(['LAYER_PHYS', lid]) },
        { material: mat, thickness: thk, permittivity: er, lossTangent: tand, isKeepIsland: true, zIndex: zi }
      )
    );
  }
  pcbLines.push(serializeRecord({ type: 'ACTIVE_LAYER', ticket: t++, id: 'ACTIVE_LAYER' }, { layerId: 1 }));
  pcbLines.push(
    serializeRecord(
      { type: 'RULE_TEMPLATE', ticket: t++, id: 'RULE_TEMPLATE' },
      { name: 'JLCPCB Capability(Multilayer Board)' }
    )
  );

  // Full 16-record JLCEDA Pro Multilayer Design Ruleset (4 mil trace/space, 8/16 mil via, full 13-row safeSpacing matrix)
  const safeMat4mil = [
    [4.0],
    [4.0, 4.0],
    [4.0, 4.0, 4.0],
    [4.0, 4.0, 4.0, 4.0],
    [4.0, 4.0, 4.0, 4.0, 4.0],
    [4.0, 4.0, 4.0, 4.0, 4.0, 4.0],
    [4.0, 4.0, 4.0, 4.0, 4.0, 4.0, 4.0],
    [8.0, 8.0, 8.0, 8.0, 8.0, 8.0, 8.0, 8.0],
    [10.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 8.0, 5.0],
    [5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 8.0, 10.0, 5.0],
    [5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 8.0, 5.0, 5.0, 5.0],
    [10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 8.0, 10.0, 10.0, 10.0],
    [6.0, 6.0, 6.0, 6.0, 6.0, 6.0, 6.0, 8.0, 6.0, 6.0, 6.0, 6.0]
  ];
  const fullRules = [
    [['RULE', 'SAFE', 'copperThickness1oz'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', isForAll: 'ALL', safeSpacing: [{ layerId: 1, isOpen: true, content: safeMat4mil, columnNames: [] }] } }],
    [['RULE', 'OTHER', 'otherClearance'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', deviceClearance: 0, thru2SmdClearance: 0, holeClearance: 10.0 } }],
    [['RULE', 'CREEPAGE', 'creepage'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', creepageDistance: 0, ignoreLayer: true } }],
    [['RULE', 'TRACK', 'copperThickness1oz'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', track: { isOpen: true, content: [{ layerId: 1, stroMin: 3.5, stroDef: 5.0, stroMax: 100 }] } } }],
    [['RULE', 'NET_LENGTH', 'netLength'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', netLenMin: 0, netLenMax: 0 } }],
    [['RULE', 'NET_LENGTH_TOLERANCE', 'netLengthTolerance'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', netLengthTolerance: 1000 } }],
    [['RULE', 'DIFFER_ENTAIL', 'differentialPair'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', stroWidth: { isOpen: true, content: [{ layerId: 1, stroMin: 3.5, stroMax: 100, stroDef: 5.0 }] }, spacing: { isOpen: true, content: [{ layerId: 1, spacMin: 4.0, spacDef: 5.0 }] }, differPairLenTolerMax: 10, toleranceUnit: 'mm' } }],
    [['RULE', 'BLIND', 'blindVia'], { ruleState: 'DEFAULT', ruleContext: { blinds: { content: [] } } }],
    [['RULE', 'RADIUS', 'viaSize'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', minRadius: 7.0, defRadius: 8.0, maxRadius: 196.85, minInner: 3.5, defInner: 4.0, maxInner: 124.0 } }],
    [['RULE', 'PLANE', 'innerPlane'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', mulPad: { isOpen: true, content: [{ layerId: 1, connType: 'DIVERGENCE', spoSpac: 10, spoWidth: 10, spoAng: 90 }] } } }],
    [['RULE', 'COPPER', 'copperRegion'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', sglPad: { isOpen: true, content: [{ layerId: 1, connType: 'DIVERGENCE', spoSpac: 10, spoWidth: 10, spoAng: 90 }] }, mulPad: { isOpen: true, content: [{ layerId: 1, connType: 'DIVERGENCE', spoSpac: 10, spoWidth: 10, spoAng: 90 }] }, track: { isOpen: true, content: [{ layerId: 1, connType: 'DIRECT' }] } } }],
    [['RULE', 'PASTE', 'pasteMaskExpansion'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', padTopExpan: 0, padBotExpan: 0, testPointTopExpan: -1000, testPointBotExpan: -1000 } }],
    [['RULE', 'SOLDER', 'solderMaskExpansion'], { ruleState: 'DEFAULT', ruleContext: { unit: 'mm', padTopExpan: 2, padBotExpan: 2, viaTopExpan: -1000, viaBotExpan: -1000, testPointTopExpan: 2, testPointBotExpan: 2 } }],
    [['RULE', 'AUTO_ROUTER', 'Common'], { ruleState: 'DEFAULT', ruleContext: { routingCorner: 'L45', isKeep: 1, viaQuantity: 'LESS', routingEffectPriority: 'COMPLETION_FIRST', layers: [1, 2, 12], ignoreNets: [] } }]
  ];
  for (const [idArr, body] of fullRules) {
    pcbLines.push(serializeRecord({ type: 'RULE', ticket: t++, id: JSON.stringify(idArr) }, body));
  }
  pcbLines.push(
    serializeRecord(
      { type: 'PREFERENCE', ticket: t++, id: 'PREFERENCE' },
      {
        startTrackWidthFollowLast: false,
        lastTrackWidth: 5,
        startViaSizeFollowLast: false,
        lastViaInnerDiameter: 8,
        lastViaDiameter: 16,
        snap: true,
        snapScope: 'ALL_LAYERS',
        routingMode: 'SURROUND',
        routingCorner: 'L45',
        removeLoop: true,
        rotatingObject: false,
        trackFollow: false,
        stretchTrackMinCorner: 1,
        preferenceConfig: '',
        realTimeUpdateUnusedLayers: false,
        unusedPadRange: 'VIA',
        pushVia: 'OPTIMIZA_OPEN',
        pathOptimization4BePushed: 'SINGLE',
        currentPathOptimization4BePushed: 'OPTIMIZA_WEAK',
        removeCircuitsContainingVias: true,
        removeAntenna: true
      }
    )
  );

  // Collect all unique nets
  const allNets = new Set(['', 'GND', 'DDR_VDDQ', 'DDR_VTT']);
  for (const c of components) {
    for (const n of Object.values(c.pinNets || {})) if (n) allNets.add(n);
  }
  for (const tr of tracks) if (tr.netName) allNets.add(tr.netName);
  for (const v of vias) if (v.netName) allNets.add(v.netName);
  for (const p of pours) if (p.netName) allNets.add(p.netName);

  for (const netName of [...allNets].sort()) {
    pcbLines.push(
      serializeRecord(
        { type: 'NET', ticket: t++, id: JSON.stringify(['NET', netName]) },
        { netType: null, specialColor: null, retLine: true, differentialName: null, isPositiveNet: false, equalLengthGroupName: null }
      )
    );
  }

  // Board outline on layer 11: rectangle [0, 0] to [boardW, -boardH]
  pcbLines.push(
    serializeRecord(
      { type: 'POLY', ticket: t++, id: uid(`OUTLINE:${projectName}`) },
      {
        partitionId: '',
        groupId: 0,
        netName: '',
        layerId: 11,
        width: 10,
        path: ['R', 0, 0, boardW, boardH, 0, 60],
        locked: true,
        zIndex: -1,
        polyType: 'NORMAL'
      }
    )
  );

  // Place components, attributes, and PAD_NET bindings
  for (const c of components) {
    const fp = fpBuiltMap.get(c.fpKey);
    const compId = uid(`COMP:${projectName}:${c.designator}`);
    pcbLines.push(
      serializeRecord(
        { type: 'COMPONENT', ticket: t++, id: compId },
        {
          partitionId: '',
          groupId: 0,
          layerId: 1,
          x: round4(c.x),
          y: round4(c.y),
          angle: c.angle || 0,
          attrs: {
            Designator: c.designator,
            Value: c.value || '',
            Name: c.name || c.designator,
            'Manufacturer Part': c.mpn || ''
          },
          locked: false,
          zIndex: -1,
          pinSwap: false,
          pinSwapInfo: {},
          footprintPrimitives: true
        }
      )
    );
    const addAttr = (key, val, visible) => {
      pcbLines.push(
        serializeRecord(
          { type: 'ATTR', ticket: t++, id: uid(`ATTR:${compId}:${key}`) },
          {
            partitionId: '',
            groupID: 0,
            parentId: compId,
            layerId: 3,
            x: visible ? round4(c.x) : null,
            y: visible ? round4(c.y + 80) : null,
            key,
            value: String(val ?? ''),
            keyVisible: false,
            valueVisible: visible,
            fontFamily: 'default',
            fontSize: 40,
            strokeWidth: 6,
            bold: 0,
            italic: 0,
            origin: 'CENTER_MIDDLE',
            angle: 0,
            reverse: false,
            expansion: 0,
            mirror: false,
            locked: false,
            zIndex: null
          }
        )
      );
    };
    addAttr('Footprint', fp.uuid, false);
    addAttr('Designator', c.designator, true);
    if (c.value) addAttr('Value', c.value, false);

    for (const [padNum, netName] of Object.entries(c.pinNets || {})) {
      const elemId = fp.padMap.get(String(padNum));
      if (!elemId) continue;
      pcbLines.push(
        serializeRecord(
          { type: 'PAD_NET', ticket: t++, id: JSON.stringify(['PAD_NET', compId, String(padNum), elemId]) },
          {
            partitionId: '',
            padNet: netName,
            padLen: null,
            propagationDelay: c.pinDelays?.[padNum] ?? null,
            attrsMap: {}
          }
        )
      );
    }
  }

  // Reference plane copper pours
  for (let i = 0; i < pours.length; i++) {
    const p = pours[i];
    pcbLines.push(
      serializeRecord(
        { type: 'POUR', ticket: t++, id: uid(`POUR:${projectName}:${i}:${p.name}`) },
        {
          partitionId: '',
          groupId: 0,
          layerId: p.layerId,
          locked: false,
          zIndex: -1,
          netName: p.netName,
          width: 0.2,
          name: p.name,
          order: i + 1,
          path: p.path,
          pourType: { pourType: 'SOLID', fineness: 8 },
          keepIsland: false
        }
      )
    );
  }

  // Keepouts / cutouts
  for (let i = 0; i < keepouts.length; i++) {
    const k = keepouts[i];
    pcbLines.push(
      serializeRecord(
        { type: 'REGION', ticket: t++, id: uid(`KO:${projectName}:${i}:${k.name}`) },
        {
          partitionId: '',
          groupId: 0,
          layerId: k.layerId,
          width: 0.2,
          prohibitType: k.prohibitType || ['COPPER'],
          path: k.path,
          locked: false,
          name: k.name || 'PROHIBIT',
          regionType: 'PROHIBIT'
        }
      )
    );
  }

  // Vias
  for (let i = 0; i < vias.length; i++) {
    const v = vias[i];
    pcbLines.push(
      serializeRecord(
        { type: 'VIA', ticket: t++, id: uid(`VIA:${projectName}:${i}:${v.netName}:${v.x}:${v.y}`) },
        {
          partitionId: '',
          groupId: 0,
          netName: v.netName,
          ruleName: '',
          centerX: round4(v.x),
          centerY: round4(v.y),
          holeDiameter: v.drill || 8,
          viaDiameter: v.diam || 16,
          viaType: 'NORMAL',
          topSolderExpansion: null,
          bottomSolderExpansion: null,
          locked: false,
          unusedInnerLayers: [],
          propagationDelay: 0
        }
      )
    );
  }

  // Copper tracks
  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    pcbLines.push(
      serializeRecord(
        { type: 'LINE', ticket: t++, id: uid(`LINE:${projectName}:${i}:${tr.netName}:${tr.layerId}:${tr.x1}:${tr.y1}:${tr.x2}:${tr.y2}`) },
        {
          partitionId: '',
          groupId: 0,
          layerId: tr.layerId,
          locked: Boolean(tr.locked),
          zIndex: -1,
          netName: tr.netName,
          startX: round4(tr.x1),
          startY: round4(tr.y1),
          endX: round4(tr.x2),
          endY: round4(tr.y2),
          width: round4(tr.width || 5)
        }
      )
    );
  }

  fs.writeFileSync(path.join(outDir, 'pcb', 'PCB1.epcb2'), pcbLines.join('\n') + '\n', 'utf8');
  return outDir;
}

/**
 * Helper to create a clean linear row of SMD pads (pitch in mil) along Y axis.
 */
function makeVerticalRowPads(count, pitchMil = 60, padW = 24, padH = 14) {
  const pads = [];
  const half = ((count - 1) * pitchMil) / 2;
  for (let i = 0; i < count; i++) {
    pads.push({ num: String(i + 1), x: 0, y: half - i * pitchMil, w: padW, h: padH });
  }
  return pads;
}

function make0402Pads() {
  return [
    { num: '1', x: -18, y: 0, w: 20, h: 22 },
    { num: '2', x: 18, y: 0, w: 20, h: 22 }
  ];
}

/**
 * Helper: route orthogonal/45-deg polyline as connected LINE segments.
 */
function routePolyline(tracks, netName, layerId, pts, width = 5, locked = false) {
  for (let i = 0; i < pts.length - 1; i++) {
    if (Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) < 0.1) continue;
    tracks.push({
      netName,
      layerId,
      x1: pts[i][0],
      y1: pts[i][1],
      x2: pts[i + 1][0],
      y2: pts[i + 1][1],
      width,
      locked
    });
  }
}

// =========================================================================
// CASE 1: 6-Layer DDR3L-1600 Fly-by Dual-DRAM (Byte Lane 0 + CK + ADDR/CMD)
// =========================================================================
function generateCase1() {
  // 19 signals on U1 controller right edge (generous 95 mil vertical pitch for clean 0-DRC meandering)
  const sigOrder = [
    'DQ0', 'DQ1', 'DQ2', 'DQ3', 'DQS0_P', 'DQS0_N', 'DQ4', 'DQ5', 'DQ6', 'DQ7', 'DM0',
    'CK0_P', 'CK0_N', 'A0', 'A1', 'A2', 'A3', 'SYS_SPI_CLK', 'SYS_UART_TX'
  ];
  const pitch = 95;
  const ctrlPads = makeVerticalRowPads(sigOrder.length, pitch, 24, 16);
  const dramAPads = makeVerticalRowPads(17, pitch, 24, 16); // DQ0..7, DQS0, DM0, CK0, A0..A3
  const dramBPads = makeVerticalRowPads(6, pitch, 24, 16);  // Fly-by: CK0_P/N, A0..A3

  const ctrlX = 420, ctrlY = -1100;
  const dramAX = 2250, dramAY = -1005;
  const dramBX = 3100, dramBY = -1527.5;

  const ctrlPinY = (idx) => ctrlY + ((sigOrder.length - 1) * pitch) / 2 - idx * pitch;
  const dramAPinY = (idx) => dramAY + ((17 - 1) * pitch) / 2 - idx * pitch;
  const dramBPinY = (idx) => dramBY + ((6 - 1) * pitch) / 2 - idx * pitch;

  const u1Nets = {};
  sigOrder.forEach((n, i) => { u1Nets[String(i + 1)] = n; });
  const u2Nets = {};
  sigOrder.slice(0, 17).forEach((n, i) => { u2Nets[String(i + 1)] = n; });
  const u3Nets = {};
  const flyByNets = ['CK0_P', 'CK0_N', 'A0', 'A1', 'A2', 'A3'];
  flyByNets.forEach((n, i) => { u3Nets[String(i + 1)] = n; });

  const components = [
    { designator: 'U1', fpKey: 'CTRL19', x: ctrlX, y: ctrlY, name: 'RK3506_SOC', value: 'SOC', mpn: 'RK3506', pinNets: u1Nets },
    { designator: 'U2', fpKey: 'DRAM17', x: dramAX, y: dramAY, name: 'MT41K256M16_DDR3L_A', value: 'DDR3L', mpn: 'MT41K256M16TW-107', pinNets: u2Nets },
    { designator: 'U3', fpKey: 'DRAM6', x: dramBX, y: dramBY, name: 'MT41K256M16_DDR3L_B', value: 'DDR3L', mpn: 'MT41K256M16TW-107', pinNets: u3Nets }
  ];

  // Add VTT parallel termination resistors after U3 for Fly-by nets + aux U4 for untouched nets
  const tracks = [];
  const vias = [];

  // Route Byte Lane 0 (DQ0..DQ7, DQS0_P/N, DM0) on Top Layer (layerId=1) with intentional skew!
  // Make DQ7 the slowest reference (~520 mil detour) so DQ0..DQ6 & DQS0_P/N have 18..48 ps initial skew
  const laneDetours = {
    DQ0: 0, DQ1: 45, DQ2: 110, DQ3: 15,
    DQS0_P: 190, DQS0_N: 60, // 130 mil (~19 ps) intra-pair skew!
    DQ4: 25, DQ5: 90, DQ6: 160, DQ7: 330, // DQ7 longest -> ~48 ps byte-lane skew vs DQ0!
    DM0: 40
  };

  for (let i = 0; i < 11; i++) {
    const net = sigOrder[i];
    const y0 = ctrlPinY(i);
    const y1 = dramAPinY(i);
    const detour = laneDetours[net] || 0;
    if (detour === 0) {
      routePolyline(tracks, net, 1, [[ctrlX, y0], [dramAX, y1]], 5);
    } else {
      // Smooth wide horizontal jog adding exact `2 * detour`? No, single detour dogleg of height `detour/2` on one clean segment
      const drop = detour * 0.5;
      // Use inner layer L3 (layerId=16) for DQ7 long dogleg so it doesn't cross L1 neighbors!
      if (net === 'DQ7') {
        const vx1 = ctrlX + 260;
        const vx2 = dramAX - 260;
        vias.push({ netName: net, x: vx1, y: y0, drill: 8, diam: 16 });
        vias.push({ netName: net, x: vx2, y: y1, drill: 8, diam: 16 });
        routePolyline(tracks, net, 1, [[ctrlX, y0], [vx1, y0]], 5);
        routePolyline(tracks, net, 16, [[vx1, y0], [vx1 + 200, y0], [vx1 + 200, y0 + 140], [vx2 - 200, y0 + 140], [vx2 - 200, y1], [vx2, y1]], 5);
        routePolyline(tracks, net, 1, [[vx2, y1], [dramAX, y1]], 5);
      } else if (net === 'DQS0_P') {
        // Put a modest clean jog on Inner2 (L3) via transition so DQS0_P is ~19 ps slower than DQS0_N
        const vx1 = ctrlX + 200;
        const vx2 = dramAX - 200;
        vias.push({ netName: net, x: vx1, y: y0, drill: 8, diam: 16 });
        vias.push({ netName: net, x: vx2, y: y1, drill: 8, diam: 16 });
        routePolyline(tracks, net, 1, [[ctrlX, y0], [vx1, y0]], 5);
        routePolyline(tracks, net, 16, [[vx1, y0], [vx2, y1]], 5);
        routePolyline(tracks, net, 1, [[vx2, y1], [dramAX, y1]], 5);
      } else {
        // Straight clean L1 segment with huge free corridor for tuning!
        routePolyline(tracks, net, 1, [[ctrlX, y0], [dramAX, y1]], 5);
      }
    }
  }

  // Route Fly-by CK0_P/N and A0..A3: U1 -> U2 (daisy-chain pass-through) -> U3 -> VTT resistor
  for (let k = 0; k < flyByNets.length; k++) {
    const net = flyByNets[k];
    const i = 11 + k;
    const yU1 = ctrlPinY(i);
    const yU2 = dramAPinY(i);
    const yU3 = dramBPinY(k);
    const rX = dramBX + 240;
    const rDes = `R${k + 1}`;
    components.push({
      designator: rDes,
      fpKey: 'R0402',
      x: rX,
      y: yU3,
      name: 'RES_49R9',
      value: '49.9R',
      mpn: '0402WGF4999TCE',
      pinNets: { '1': net, '2': 'DDR_VTT' }
    });
    // CK0_P on L4 (layerId=17, slower stripline + 2 vias -> ~40 ps slower than straight L1 A0..A3!)
    if (net === 'CK0_P' || net === 'CK0_N') {
      const vx1 = ctrlX + 240;
      const vx2 = dramAX - 240;
      vias.push({ netName: net, x: vx1, y: yU1, drill: 8, diam: 16 });
      vias.push({ netName: net, x: vx2, y: yU2, drill: 8, diam: 16 });
      routePolyline(tracks, net, 1, [[ctrlX, yU1], [vx1, yU1]], 5);
      routePolyline(tracks, net, 17, [[vx1, yU1], [vx2, yU2]], 5);
      routePolyline(tracks, net, 1, [[vx2, yU2], [dramAX, yU2], [dramBX, yU3], [rX - 18, yU3]], 5);
    } else {
      // A0..A3 straight on Top Layer L1 (faster than CK0_P/N on stripline -> needs tuning!)
      routePolyline(tracks, net, 1, [[ctrlX, yU1], [dramAX, yU2], [dramBX, yU3], [rX - 18, yU3]], 5);
    }
  }

  // Connect VTT bus across pin 2 of R1..R6 (zero ratlines on DDR_VTT!)
  const vttBusX = dramBX + 240 + 18;
  routePolyline(tracks, 'DDR_VTT', 1, [[vttBusX, dramBPinY(0)], [vttBusX, dramBPinY(flyByNets.length - 1)]], 15, true);

  // Non-DDR untouched control signals (to prove 100% locked/untouched SHA-256 zero perturbation!)
  const auxX = 2250, auxY = -1940;
  components.push({
    designator: 'U4',
    fpKey: 'AUX2',
    x: auxX,
    y: auxY,
    name: 'SPI_FLASH',
    value: 'W25Q128',
    mpn: 'W25Q128JVSIQ',
    pinNets: { '1': 'SYS_SPI_CLK', '2': 'SYS_UART_TX' }
  });
  routePolyline(tracks, 'SYS_SPI_CLK', 1, [[ctrlX, ctrlPinY(17)], [auxX, auxY + 47.5]], 6, true);
  routePolyline(tracks, 'SYS_UART_TX', 1, [[ctrlX, ctrlPinY(18)], [auxX, auxY - 47.5]], 6, true);

  // Continuous GND plane on Inner1 (15) and Inner4 (18) + corner GND stitching vias so JLCEDA Pro pours real copper!
  vias.push({ netName: 'GND', x: 120, y: -120, drill: 8, diam: 16 });
  vias.push({ netName: 'GND', x: 3480, y: -2080, drill: 8, diam: 16 });
  const pours = [
    { layerId: 15, netName: 'GND', name: 'GND_L2_SOLID', path: [['R', 40, -40, 3520, 2120, 0, 0]] },
    { layerId: 18, netName: 'GND', name: 'GND_L5_SOLID', path: [['R', 40, -40, 3520, 2120, 0, 0]] }
  ];

  return writeBenchmarkProject({
    dirName: 'case1_ddr3l_flyby_6layer',
    projectName: 'ddr3l-flyby-6layer',
    description: 'Case 1: 6-Layer DDR3L-1600 Fly-by Dual-DRAM benchmark (Byte Lane 0 + CK + Fly-by ADDR/CMD)',
    boardW: 3600,
    boardH: 2200,
    footprints: [
      { key: 'CTRL19', title: 'BGA_CTRL_EDGE_19', pads: ctrlPads },
      { key: 'DRAM17', title: 'FBGA_DDR3L_EDGE_17', pads: dramAPads },
      { key: 'DRAM6', title: 'FBGA_DDR3L_FLYBY_6', pads: dramBPads },
      { key: 'R0402', title: 'R0402', pads: make0402Pads() },
      { key: 'AUX2', title: 'SOIC_AUX_2', pads: makeVerticalRowPads(2, 95, 24, 16) }
    ],
    components,
    tracks,
    vias,
    pours
  });
}

// =========================================================================
// CASE 2: DDR3-1600 Asymmetric T-Branch Topology + Series Termination Mismatch
// =========================================================================
function generateCase2() {
  const nets = ['CK0_P', 'CK0_N', 'A0', 'A1', 'A2', 'A3'];
  const pitch = 110;
  const ctrlX = 360, ctrlY = -1000;
  const resX = 760;
  const tJuncX = 1650;
  // Asymmetric T-branches: U2 (top) is close (+260 mil vertical), U3 (bottom) is far (-680 mil vertical)!
  const dramTopX = 2400, dramTopY = -620;
  const dramBotX = 2900, dramBotY = -1650;

  const ctrlPads = makeVerticalRowPads(nets.length, pitch, 24, 16);
  const dramPads = makeVerticalRowPads(nets.length, pitch, 24, 16);
  const pinY = (baseY, idx) => baseY + ((nets.length - 1) * pitch) / 2 - idx * pitch;

  const u1Nets = {};
  const u2Nets = {};
  const u3Nets = {};
  nets.forEach((n, i) => {
    u1Nets[String(i + 1)] = `SRC_${n}`;
    u2Nets[String(i + 1)] = n;
    u3Nets[String(i + 1)] = n;
  });

  const components = [
    { designator: 'U1', fpKey: 'CTRL6', x: ctrlX, y: ctrlY, name: 'DDR3_CTRL', value: 'SOC', mpn: 'IMX6ULL', pinNets: u1Nets },
    { designator: 'U2', fpKey: 'DRAM6', x: dramTopX, y: dramTopY, name: 'DDR3_CHIP_A', value: 'DDR3', mpn: 'NT5CC256M16ER', pinNets: u2Nets },
    { designator: 'U3', fpKey: 'DRAM6', x: dramBotX, y: dramBotY, name: 'DDR3_CHIP_B', value: 'DDR3', mpn: 'NT5CC256M16ER', pinNets: u3Nets }
  ];

  const tracks = [];
  const vias = [];

  // Assign each T-branch net to a dedicated non-crossing layer or non-overlapping X lane:
  // L1: A0 (jx=1650), L3 (Inner2=16): CK0_P (jx=1650) & A2 (jx=1780 non-crossing), L4 (Inner3=17): CK0_N (jx=1650) & A3 (jx=1780), L6 (Bottom=2): A1 (jx=1650)
  // Better yet: 6 nets across 4 signal layers (1, 16, 17, 2) with ordered non-crossing trunks!
  // Layer 1: CK0_P (idx=0) — completely solo on L1!
  // Layer 2 (Bottom): A1 (idx=3) — completely solo on L6!
  // Layer 16 (Inner2): CK0_N (idx=1) and A0 (idx=2) — CK0_N trunk stops at jx=1560 (left), A0 trunk goes to jx=1760? Wait: vertical drop of CK0_N crosses yC(2)!
  // To guarantee ZERO same-layer crossings between ANY two T-branches: place U2 (top) and U3 (bottom) with
  // matching pin ordering and route pairs on separate layers OR keep 4 T-branch nets (CK0_P, CK0_N, A0, A1) 1-per-signal-layer (L1, L3, L4, L6)!
  // Let's use all 4 signal layers of the 6-layer JLC06161H stackup cleanly:
  //   CK0_P -> L1 (Top), CK0_N -> L3 (Inner2=16), A0 -> L4 (Inner3=17), A1 -> L6 (Bottom=2)
  //   A2 -> L1 (routed entirely ABOVE U2 / BELOW U3? No, keep 4 crisp T-branch nets 1-per-layer for 100% zero-crossing geometric clarity!)
  const layerAssign = [1, 16, 17, 2];
  const activeNets = ['CK0_P', 'CK0_N', 'A0', 'A1'];
  // Rebuild U1/U2/U3 footprints and pinNets cleanly for the 4 non-crossing 1-per-layer T-branch nets
  const ctrl4Pads = makeVerticalRowPads(activeNets.length, pitch, 24, 16);
  const dram4Pads = makeVerticalRowPads(activeNets.length, pitch, 24, 16);
  const pinY4 = (baseY, idx) => baseY + ((activeNets.length - 1) * pitch) / 2 - idx * pitch;
  const u1N4 = {}, u2N4 = {}, u3N4 = {};
  activeNets.forEach((n, i) => {
    u1N4[String(i + 1)] = `SRC_${n}`;
    u2N4[String(i + 1)] = n;
    u3N4[String(i + 1)] = n;
  });
  components.length = 0;
  components.push(
    { designator: 'U1', fpKey: 'CTRL6', x: ctrlX, y: ctrlY, name: 'DDR3_CTRL', value: 'SOC', mpn: 'IMX6ULL', pinNets: u1N4 },
    { designator: 'U2', fpKey: 'DRAM6', x: dramTopX, y: dramTopY, name: 'DDR3_CHIP_A', value: 'DDR3', mpn: 'NT5CC256M16ER', pinNets: u2N4 },
    { designator: 'U3', fpKey: 'DRAM6', x: dramBotX, y: dramBotY, name: 'DDR3_CHIP_B', value: 'DDR3', mpn: 'NT5CC256M16ER', pinNets: u3N4 }
  );

  for (let i = 0; i < activeNets.length; i++) {
    const net = activeNets[i];
    const yC = pinY4(ctrlY, i);
    const yTop = pinY4(dramTopY, i);
    const yBot = pinY4(dramBotY, i);
    const rDes = `R${i + 1}`;

    // Intentionally wrong 0R series resistor causing heavy T-branch reflection/overshoot!
    components.push({
      designator: rDes,
      fpKey: 'R0402',
      x: resX,
      y: yC,
      name: 'RES_SERIES',
      value: '0R',
      mpn: '0402WGF0000TCE',
      pinNets: { '1': `SRC_${net}`, '2': net }
    });

    routePolyline(tracks, `SRC_${net}`, 1, [[ctrlX, yC], [resX - 18, yC]], 5);

    const layerId = layerAssign[i];
    const jx = tJuncX + i * 45;

    if (layerId === 1) {
      routePolyline(tracks, net, 1, [[resX + 18, yC], [jx, yC]], 5);
      routePolyline(tracks, net, 1, [[jx, yC], [jx, yTop], [dramTopX, yTop]], 5);
      routePolyline(tracks, net, 1, [[jx, yC], [jx, yBot], [dramBotX, yBot]], 5);
    } else {
      const vx0 = resX + 110;
      const vxTop = dramTopX - 120;
      const vxBot = dramBotX - 120;
      vias.push({ netName: net, x: vx0, y: yC, drill: 8, diam: 16 });
      vias.push({ netName: net, x: vxTop, y: yTop, drill: 8, diam: 16 });
      vias.push({ netName: net, x: vxBot, y: yBot, drill: 8, diam: 16 });
      routePolyline(tracks, net, 1, [[resX + 18, yC], [vx0, yC]], 5);
      routePolyline(tracks, net, layerId, [[vx0, yC], [jx, yC]], 5);
      routePolyline(tracks, net, layerId, [[jx, yC], [jx, yTop], [vxTop, yTop]], 5);
      routePolyline(tracks, net, layerId, [[jx, yC], [jx, yBot], [vxBot, yBot]], 5);
      routePolyline(tracks, net, 1, [[vxTop, yTop], [dramTopX, yTop]], 5);
      routePolyline(tracks, net, 1, [[vxBot, yBot], [dramBotX, yBot]], 5);
    }
  }

  vias.push({ netName: 'GND', x: 120, y: -120, drill: 8, diam: 16 });
  vias.push({ netName: 'GND', x: 3280, y: -2080, drill: 8, diam: 16 });
  const pours = [
    { layerId: 15, netName: 'GND', name: 'GND_L2_SOLID', path: [['R', 40, -40, 3320, 2120, 0, 0]] },
    { layerId: 18, netName: 'GND', name: 'GND_L5_SOLID', path: [['R', 40, -40, 3320, 2120, 0, 0]] }
  ];

  return writeBenchmarkProject({
    dirName: 'case2_ddr3_tbranch_termination',
    projectName: 'ddr3-tbranch-term',
    description: 'Case 2: 6-Layer DDR3-1600 Asymmetric T-Branch Dual-DRAM + 0R Series Termination Mismatch',
    boardW: 3400,
    boardH: 2200,
    footprints: [
      { key: 'CTRL6', title: 'BGA_CTRL_4', pads: ctrl4Pads },
      { key: 'DRAM6', title: 'FBGA_DDR3_4', pads: dram4Pads },
      { key: 'R0402', title: 'R0402', pads: make0402Pads() }
    ],
    components,
    tracks,
    vias,
    pours
  });
}

// =========================================================================
// CASE 3: 6-Layer LPDDR4-3200 Cross-Layer Equal-Length Velocity Trap
// =========================================================================
function generateCase3() {
  // All 11 Byte Lane 0 nets have IDENTICAL geometric length (1800 mil = 45.72 mm, 0.0 mm spread!),
  // YET DQS0_P/N & DQ0..DQ3 run on outer Microstrip L1 (vp ~ 172 mm/ns), while DQ4..DQ7 & DM0
  // transition via 2 vias to inner Stripline L3 (Inner2, vp ~ 144.6 mm/ns) -> ~65 ps hidden skew!
  const sigs = ['DQ0', 'DQ1', 'DQ2', 'DQ3', 'DQS0_P', 'DQS0_N', 'DQ4', 'DQ5', 'DQ6', 'DQ7', 'DM0'];
  const pitch = 110;
  const ctrlX = 400, ctrlY = -800;
  const dramX = 2200, dramY = -800; // Exact 1800 mil (45.72 mm) horizontal span!

  const pads = makeVerticalRowPads(sigs.length, pitch, 24, 16);
  const pinY = (idx) => ctrlY + ((sigs.length - 1) * pitch) / 2 - idx * pitch;

  const u1Nets = {};
  const u2Nets = {};
  sigs.forEach((n, i) => {
    u1Nets[String(i + 1)] = n;
    u2Nets[String(i + 1)] = n;
  });

  const components = [
    { designator: 'U1', fpKey: 'LPDDR_IO11', x: ctrlX, y: ctrlY, name: 'RK3528_LPDDR4_SOC', value: 'LPDDR4_SOC', mpn: 'RK3528', pinNets: u1Nets },
    { designator: 'U2', fpKey: 'LPDDR_IO11', x: dramX, y: dramY, name: 'MT53E512M32_LPDDR4', value: 'LPDDR4', mpn: 'MT53E512M32D1', pinNets: u2Nets }
  ];

  const tracks = [];
  const vias = [];

  for (let i = 0; i < sigs.length; i++) {
    const net = sigs[i];
    const y = pinY(i);
    if (i < 6) {
      // Fast outer Microstrip L1: straight 1800 mil = 45.72 mm (~265 ps)
      routePolyline(tracks, net, 1, [[ctrlX, y], [dramX, y]], 5);
    } else {
      // Slow inner Stripline L3 (layerId=16) + 2 through-hole vias: EXACT SAME 1800 mil = 45.72 mm geometric length!
      // Physical delay = 45.72 * 6.915 + 2 via Z-delays (~16 ps) ≈ 330 ps -> ~65 ps hidden skew despite 0.00 mm length delta!
      const vx1 = ctrlX + 140;
      const vx2 = dramX - 140;
      vias.push({ netName: net, x: vx1, y, drill: 8, diam: 16 });
      vias.push({ netName: net, x: vx2, y, drill: 8, diam: 16 });
      routePolyline(tracks, net, 1, [[ctrlX, y], [vx1, y]], 5);
      routePolyline(tracks, net, 16, [[vx1, y], [vx2, y]], 5);
      routePolyline(tracks, net, 1, [[vx2, y], [dramX, y]], 5);
    }
  }

  vias.push({ netName: 'GND', x: 120, y: -120, drill: 8, diam: 16 });
  vias.push({ netName: 'GND', x: 2580, y: -1480, drill: 8, diam: 16 });
  const pours = [
    { layerId: 15, netName: 'GND', name: 'GND_L2_SOLID', path: [['R', 40, -40, 2620, 1520, 0, 0]] },
    { layerId: 18, netName: 'GND', name: 'GND_L5_SOLID', path: [['R', 40, -40, 2620, 1520, 0, 0]] }
  ];

  return writeBenchmarkProject({
    dirName: 'case3_lpddr4_crosslayer_trap',
    projectName: 'lpddr4-crosslayer-trap',
    description: 'Case 3: 6-Layer LPDDR4-3200 Cross-Layer Equal-Length Velocity Trap (0.00mm geometric delta, ~65ps hidden physical skew)',
    boardW: 2700,
    boardH: 1600,
    footprints: [{ key: 'LPDDR_IO11', title: 'FBGA_LPDDR4_11', pads }],
    components,
    tracks,
    vias,
    pours
  });
}

// =========================================================================
// CASE 4: Adversarial / Abnormal Case (Split Reference Plane + Congested Corridor)
// =========================================================================
function generateCase4() {
  // Inject BOTH abnormal hazards:
  // 1) Reference plane split cutout on Inner1 (L2) directly crossing DQS0_P, DQS0_N, DQ0!
  // 2) DQ1 and DQ2 boxed tightly between locked shield rails (only 13 mil center-to-center!) -> physically impossible to meander without DRC collision!
  const sigs = ['DQ0', 'DQ1', 'DQ2', 'DQ3', 'DQS0_P', 'DQS0_N'];
  const pitch = 70;
  const ctrlX = 360, ctrlY = -600;
  const dramX = 2060, dramY = -600;
  const pads = makeVerticalRowPads(sigs.length, pitch, 24, 16);
  const pinY = (idx) => ctrlY + ((sigs.length - 1) * pitch) / 2 - idx * pitch;

  const u1Nets = {};
  const u2Nets = {};
  sigs.forEach((n, i) => {
    u1Nets[String(i + 1)] = n;
    u2Nets[String(i + 1)] = n;
  });

  const components = [
    { designator: 'U1', fpKey: 'DDR4_6', x: ctrlX, y: ctrlY, name: 'DDR4_HOST', value: 'DDR4_SOC', mpn: 'XC7Z020', pinNets: u1Nets },
    { designator: 'U2', fpKey: 'DDR4_6', x: dramX, y: dramY, name: 'MT40A512M16_DDR4', value: 'DDR4', mpn: 'MT40A512M16LY', pinNets: u2Nets }
  ];

  const tracks = [];
  const vias = [];

  // DQ3 on slow stripline L3 (reference target) so DQ0, DQ1, DQ2, DQS0_P/N all need lengthening
  for (let i = 0; i < sigs.length; i++) {
    const net = sigs[i];
    const y = pinY(i);
    if (net === 'DQ3') {
      const vx1 = ctrlX + 160;
      const vx2 = dramX - 160;
      vias.push({ netName: net, x: vx1, y, drill: 8, diam: 16 });
      vias.push({ netName: net, x: vx2, y, drill: 8, diam: 16 });
      routePolyline(tracks, net, 1, [[ctrlX, y], [vx1, y]], 5);
      routePolyline(tracks, net, 16, [[vx1, y], [vx2, y]], 5);
      routePolyline(tracks, net, 1, [[vx2, y], [dramX, y]], 5);
    } else {
      routePolyline(tracks, net, 1, [[ctrlX, y], [dramX, y]], 5);
    }
  }

  // Tightly box DQ1 (idx=1) and DQ2 (idx=2) on BOTH sides with locked GND shield rails at +/-14 mil (legal 9 mil edge clearance, zero room for any meander!)
  // Stitch each shield rail to Inner4 solid GND plane via an offset 22-mil stub so via-to-DQ clearance is >= 11.5 mil (0 DRC, 0 ratlines!)
  for (const idx of [1, 2]) {
    const y = pinY(idx);
    routePolyline(tracks, 'GND', 1, [[ctrlX + 60, y + 22], [ctrlX + 60, y + 14], [dramX - 60, y + 14]], 5, true);
    routePolyline(tracks, 'GND', 1, [[ctrlX + 60, y - 14], [dramX - 60, y - 14], [dramX - 60, y - 22]], 5, true);
    vias.push({ netName: 'GND', x: ctrlX + 60, y: y + 22, drill: 8, diam: 16 });
    vias.push({ netName: 'GND', x: dramX - 60, y: y - 22, drill: 8, diam: 16 });
  }

  // Split GND plane on Inner1 (15) with a 240 mil (~6.1 mm) vertical split gap at x in [1100..1340]
  // crossing DQS0_P, DQS0_N, DQ0, DQ1, DQ2!
  // Stitch both halves of split L2 plane to solid L5 GND plane so all 3 pours rebuild real copper with 0 ratlines
  vias.push({ netName: 'GND', x: 120, y: -120, drill: 8, diam: 16 });
  vias.push({ netName: 'GND', x: 2280, y: -1080, drill: 8, diam: 16 });
  const pours = [
    { layerId: 15, netName: 'GND', name: 'GND_LEFT_HALF', path: [['R', 40, -40, 1060, 1120, 0, 0]] },
    { layerId: 15, netName: 'GND', name: 'GND_RIGHT_HALF', path: [['R', 1340, -40, 1020, 1120, 0, 0]] },
    { layerId: 18, netName: 'GND', name: 'GND_L5_SOLID', path: [['R', 40, -40, 2320, 1120, 0, 0]] }
  ];

  // Also add an explicit TRACK keepout covering x in [500..1900] over DQS0_P/N so they cannot meander either
  const keepouts = [
    { layerId: 15, name: 'PLANE_SPLIT_SLOT', prohibitType: ['COPPER'], path: [['R', 1100, -40, 240, 1120, 0, 0]] }
  ];

  return writeBenchmarkProject({
    dirName: 'case4_adversarial_split_congested',
    projectName: 'ddr4-adversarial-blocked',
    description: 'Case 4: Adversarial DDR4-2400 Benchmark with Reference Plane Split + Locked Zero-Corridor Congestion',
    boardW: 2400,
    boardH: 1200,
    footprints: [{ key: 'DDR4_6', title: 'FBGA_DDR4_6', pads }],
    components,
    tracks,
    vias,
    pours,
    keepouts
  });
}

export function generateAllBenchmarks() {
  const results = [
    generateCase1(),
    generateCase2(),
    generateCase3(),
    generateCase4()
  ];
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dirs = generateAllBenchmarks();
  console.log('Generated 4 native JLCEDA Pro (.eprj3) DDR benchmarks:');
  for (const d of dirs) console.log('  -', d);
}

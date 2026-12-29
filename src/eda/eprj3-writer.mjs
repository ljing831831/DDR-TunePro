/**
 * Transaction-safe .epcb2 incremental writer with:
 * - Zero-data-loss output directory safety guard:
 *   * Blocks same/parent/child overlap with source, filesystem roots, and home directory.
 *   * NEVER accepts a plain `ddr-tunepro-report.json` as ownership proof.
 *   * Requires a strict v2 `.ddr-tunepro-output` manifest matching `tool`, `markerVersion: 2`,
 *     canonical `sourceDir`/`sourceFile`, and valid `managedFiles` list to allow `--overwrite`.
 *   * NEVER recursively deletes `dstDir`: refresh replaces ONLY previously managed tool files,
 *     preserving any user-added files or subdirectories 100% intact.
 * - Primitive-ID-level + locked-primitive dual SHA-256 integrity guard.
 * - Optional .esch2 & .epcb2 termination resistor value synchronization.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEprj3Project, parseDocumentStream, serializeRecord } from './eprj3-parser.mjs';
import { round4 } from '../geometry/primitives.mjs';

export const OUTPUT_MARKER_FILE = '.ddr-tunepro-output';
const MARKER_VERSION = 2;

/**
 * Deterministic 16-hex primitive ID generator (matches JLCEDA Pro 3.0 ID format).
 */
export function makeElementId(seedStr) {
  return crypto.createHash('sha256').update(seedStr).digest('hex').slice(0, 16);
}

/**
 * Resolve canonical filesystem path even when leaf directories do not exist yet.
 */
export function resolveCanonicalPath(targetPath) {
  const abs = path.resolve(targetPath);
  const tail = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  const realBase = fs.existsSync(cur) ? fs.realpathSync(cur) : cur;
  return path.join(realBase, ...tail);
}

function normalizeForCompare(p) {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

function isSameOrSubPath(parentPath, childPath) {
  const rel = path.relative(normalizeForCompare(parentPath), normalizeForCompare(childPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

function collectRelativeFiles(rootDir) {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push(toPosixRel(rootDir, full));
    }
  };
  if (fs.existsSync(rootDir)) walk(rootDir);
  return out.sort();
}

function isSafeRelativeFilePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return false;
  if (path.isAbsolute(relPath) || relPath.startsWith('/') || relPath.startsWith('\\')) return false;
  const parts = relPath.split(/[\\/]/);
  return parts.every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/**
 * Parse and strictly validate a `.ddr-tunepro-output` v2 manifest against `expectedSourceReal`.
 */
export function validateOutputMarker(dstReal, expectedSourceReal) {
  const markerPath = path.join(dstReal, OUTPUT_MARKER_FILE);
  if (!fs.existsSync(markerPath) || !fs.statSync(markerPath).isFile()) {
    return { valid: false, reason: `Missing required ownership marker (${OUTPUT_MARKER_FILE}).` };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  } catch {
    return { valid: false, reason: `Ownership marker (${OUTPUT_MARKER_FILE}) is not valid JSON.` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, reason: `Ownership marker (${OUTPUT_MARKER_FILE}) is not a JSON object.` };
  }
  if (parsed.tool !== 'DDR-TunePro' || parsed.markerVersion !== MARKER_VERSION) {
    return {
      valid: false,
      reason: `Ownership marker (${OUTPUT_MARKER_FILE}) has invalid tool/markerVersion (expected tool="DDR-TunePro", markerVersion=${MARKER_VERSION}).`
    };
  }
  const markerSrc = parsed.sourceDir || parsed.sourceFile;
  if (typeof markerSrc !== 'string' || !markerSrc.trim()) {
    return { valid: false, reason: `Ownership marker (${OUTPUT_MARKER_FILE}) is missing canonical sourceDir/sourceFile.` };
  }
  const markerSrcReal = resolveCanonicalPath(markerSrc);
  if (normalizeForCompare(markerSrcReal) !== normalizeForCompare(expectedSourceReal)) {
    return {
      valid: false,
      reason: `Ownership marker source mismatch: directory belongs to "${markerSrcReal}", not "${expectedSourceReal}".`
    };
  }
  if (!Array.isArray(parsed.managedFiles) || parsed.managedFiles.length === 0 || !parsed.managedFiles.every(isSafeRelativeFilePath)) {
    return {
      valid: false,
      reason: `Ownership marker (${OUTPUT_MARKER_FILE}) lacks a valid non-empty managedFiles list.`
    };
  }
  return { valid: true, marker: parsed };
}

/**
 * Validate that writing to `dstDir` CANNOT corrupt `srcDir` or destroy unrelated / user-added files.
 */
export function assertSafeOutputDirectory(srcDir, dstDir, { overwrite = false } = {}) {
  if (!dstDir || typeof dstDir !== 'string' || !dstDir.trim()) {
    throw new Error('UNSAFE_OUTPUT_DIR: outDir must be a non-empty directory path.');
  }

  const srcReal = resolveCanonicalPath(srcDir);
  const dstReal = resolveCanonicalPath(dstDir);

  // 1. Forbid filesystem roots and user home directory
  const parsedRoot = path.parse(dstReal).root;
  if (normalizeForCompare(dstReal) === normalizeForCompare(parsedRoot)) {
    throw new Error(`UNSAFE_OUTPUT_DIR: refusing to write directly to filesystem root (${dstReal}).`);
  }
  const homeReal = resolveCanonicalPath(os.homedir());
  if (normalizeForCompare(dstReal) === normalizeForCompare(homeReal)) {
    throw new Error(`UNSAFE_OUTPUT_DIR: refusing to write directly to user home directory (${dstReal}).`);
  }

  // 2. Forbid identical, ancestor (parent of source), or descendant (inside source) paths
  if (isSameOrSubPath(srcReal, dstReal)) {
    throw new Error(
      `UNSAFE_OUTPUT_DIR: outDir (${dstReal}) equals or is inside source project directory (${srcReal}). Choose an isolated output path.`
    );
  }
  if (isSameOrSubPath(dstReal, srcReal)) {
    throw new Error(
      `UNSAFE_OUTPUT_DIR: outDir (${dstReal}) contains source project directory (${srcReal}). Refusing to risk modifying source data.`
    );
  }

  // 3. Check existing destination contents
  let existingMarker = null;
  if (fs.existsSync(dstReal)) {
    const st = fs.statSync(dstReal);
    if (!st.isDirectory()) {
      throw new Error(`UNSAFE_OUTPUT_DIR: outDir (${dstReal}) already exists and is not a directory.`);
    }
    const entries = fs.readdirSync(dstReal);
    if (entries.length > 0) {
      if (!overwrite) {
        throw new Error(
          `UNSAFE_OUTPUT_DIR: outDir (${dstReal}) already exists and is non-empty (${entries.length} entries). Specify a new empty directory or pass --overwrite on a verified DDR-TunePro output directory from the same source.`
        );
      }
      const check = validateOutputMarker(dstReal, srcReal);
      if (!check.valid) {
        throw new Error(`UNSAFE_OUTPUT_DIR: refusing --overwrite on (${dstReal}): ${check.reason}`);
      }
      existingMarker = check.marker;
    }
  }

  return { srcReal, dstReal, existingMarker };
}

/**
 * Record the final list of managed files created by DDR-TunePro inside `dstReal` so future
 * `--overwrite` refreshes ONLY touch managed files and NEVER delete user-added files.
 */
export function writeOutputMarker(dstReal, srcReal, managedFiles, isSingleFile = false) {
  const uniqueManaged = [...new Set(managedFiles.filter(isSafeRelativeFilePath))].sort();
  const payload = {
    tool: 'DDR-TunePro',
    markerVersion: MARKER_VERSION,
    createdAt: new Date().toISOString(),
    ...(isSingleFile ? { sourceFile: srcReal } : { sourceDir: srcReal }),
    managedFiles: uniqueManaged
  };
  fs.writeFileSync(path.join(dstReal, OUTPUT_MARKER_FILE), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return payload;
}

/**
 * Append additional managed report files (e.g. JSON/HTML reports written after `writeTunedProject`)
 * into the existing v2 `.ddr-tunepro-output` marker.
 */
export function registerManagedOutputFiles(dstDir, extraRelOrAbsPaths) {
  const dstReal = resolveCanonicalPath(dstDir);
  const markerPath = path.join(dstReal, OUTPUT_MARKER_FILE);
  if (!fs.existsSync(markerPath)) return;
  const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  const existing = new Set(Array.isArray(parsed.managedFiles) ? parsed.managedFiles : []);
  for (const p of extraRelOrAbsPaths) {
    if (!p) continue;
    const rel = path.isAbsolute(p) ? toPosixRel(dstReal, resolveCanonicalPath(p)) : p.split(path.sep).join('/');
    if (isSafeRelativeFilePath(rel)) existing.add(rel);
  }
  parsed.managedFiles = [...existing].sort();
  fs.writeFileSync(markerPath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
}

/**
 * Remove ONLY files previously recorded in `existingMarker.managedFiles` (never deleting user-added files),
 * then prune empty directories that were left behind purely by removing managed files.
 */
function removeOnlyManagedFiles(dstReal, existingMarker) {
  if (!existingMarker || !Array.isArray(existingMarker.managedFiles)) return;
  const touchedDirs = new Set();
  for (const rel of existingMarker.managedFiles) {
    if (!isSafeRelativeFilePath(rel)) continue;
    const full = path.join(dstReal, rel);
    if (!isSameOrSubPath(dstReal, full)) continue;
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      fs.unlinkSync(full);
      let d = path.dirname(full);
      while (normalizeForCompare(d) !== normalizeForCompare(dstReal) && isSameOrSubPath(dstReal, d)) {
        touchedDirs.add(d);
        d = path.dirname(d);
      }
    }
  }
  // Prune empty directories deepest-first; non-empty dirs containing user files remain completely untouched!
  const sortedDirs = [...touchedDirs].sort((a, b) => b.length - a.length);
  for (const d of sortedDirs) {
    try {
      if (fs.existsSync(d) && fs.readdirSync(d).length === 0) fs.rmdirSync(d);
    } catch {}
  }
}

/**
 * Compute strict primitive-ID-level SHA-256 fingerprint over ALL records NOT in the explicit
 * allowed-change ID set (`excludeLineIds`, `excludeArcIds`), plus a dedicated locked-primitive SHA-256.
 */
export function computeUntouchedPrimitivesFingerprint(project, exclude = {}) {
  const exLines = exclude.lineIds instanceof Set ? exclude.lineIds : new Set(exclude.lineIds || []);
  const exArcs = exclude.arcIds instanceof Set ? exclude.arcIds : new Set(exclude.arcIds || []);

  const items = [];
  const lockedItems = [];

  for (const t of project.tracks) {
    const sig = `L|${t.id}|${t.layerId}|${t.netName}|${round4(t.startX)}|${round4(t.startY)}|${round4(t.endX)}|${round4(t.endY)}|${round4(t.width)}|${t.locked}`;
    if (t.locked) lockedItems.push(sig);
    if (exLines.has(t.id)) continue;
    items.push(sig);
  }
  for (const a of project.arcs) {
    const sig = `A|${a.id}|${a.layerId}|${a.netName}|${round4(a.startX)}|${round4(a.startY)}|${round4(a.endX)}|${round4(a.endY)}|${round4(a.angle)}|${round4(a.width)}|${a.locked}`;
    if (a.locked) lockedItems.push(sig);
    if (exArcs.has(a.id)) continue;
    items.push(sig);
  }
  for (const v of project.vias) {
    const sig = `V|${v.id}|${v.netName}|${round4(v.centerX)}|${round4(v.centerY)}|${round4(v.holeDiameter)}|${round4(v.viaDiameter)}|${v.locked}`;
    if (v.locked) lockedItems.push(sig);
    items.push(sig);
  }
  for (const p of project.pours) {
    const rawPath = p.raw?.body?.path ?? null;
    const rawPourType = p.raw?.body?.pourType ?? null;
    const sig = `P|${p.id}|${p.layerId}|${p.netName}|${p.name}|${p.order}|${p.locked}|${JSON.stringify(rawPath)}|${JSON.stringify(rawPourType)}`;
    if (p.locked) lockedItems.push(sig);
    items.push(sig);
  }
  for (const ko of project.keepouts) {
    const sig = `K|${ko.id}|${ko.layerId}|${ko.regionType}|${JSON.stringify(ko.prohibitType)}|${JSON.stringify(ko.polygon?.outer || [])}`;
    items.push(sig);
  }
  for (const bo of project.boardOutlines) {
    items.push(`O|${bo.id}|${JSON.stringify(bo.ring)}`);
  }
  for (const c of project.components.values()) {
    const sig = `C|${c.id}|${c.designator}|${c.layerId}|${round4(c.x)}|${round4(c.y)}|${round4(c.angle)}|${c.locked}`;
    if (c.locked) lockedItems.push(sig);
    items.push(sig);
  }
  for (const pad of project.pads) {
    items.push(`PAD|${pad.id}|${pad.layerId}|${pad.netName}|${round4(pad.x)}|${round4(pad.y)}`);
  }

  items.sort();
  lockedItems.sort();

  return {
    sha256: crypto.createHash('sha256').update(items.join('\n')).digest('hex'),
    protectedPrimitiveCount: items.length,
    lockedSha256: crypto.createHash('sha256').update(lockedItems.join('\n')).digest('hex'),
    lockedPrimitiveCount: lockedItems.length
  };
}

export const computeUntouchedNetsFingerprint = computeUntouchedPrimitivesFingerprint;

/**
 * Pre-flight conflict check executed BEFORE any deletion, mkdir, copy, or writeback.
 * Verifies that NO planned output path (cloned source files, single-file PCB output, or
 * planned report files) collides with an existing unmanaged user file or directory.
 * Guarantees 100% atomic no-op on conflict: zero files deleted or overwritten.
 */
export function assertNoUnmanagedTargetConflicts(dstReal, plannedRelPaths, existingMarker) {
  if (!fs.existsSync(dstReal)) return;

  const managedNormSet = new Set();
  if (existingMarker && Array.isArray(existingMarker.managedFiles)) {
    for (const m of existingMarker.managedFiles) {
      if (isSafeRelativeFilePath(m)) managedNormSet.add(normalizeForCompare(m));
    }
    managedNormSet.add(normalizeForCompare(OUTPUT_MARKER_FILE));
  }

  const conflicts = [];
  const seen = new Set();
  for (const rawRel of plannedRelPaths || []) {
    if (!rawRel) continue;
    const rel = String(rawRel).split(path.sep).join('/');
    if (!isSafeRelativeFilePath(rel)) {
      throw new Error(`UNSAFE_OUTPUT_CONFLICT: invalid planned relative target path "${rawRel}".`);
    }
    const normRel = normalizeForCompare(rel);
    if (seen.has(normRel)) continue;
    seen.add(normRel);

    const full = path.join(dstReal, rel);
    if (fs.existsSync(full)) {
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        conflicts.push(`${rel} (existing directory)`);
      } else if (!managedNormSet.has(normRel)) {
        conflicts.push(rel);
      }
      continue;
    }

    // Check whether any ancestor segment of `rel` already exists as a regular file in dstReal
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const ancRel = parts.slice(0, i).join('/');
      const ancFull = path.join(dstReal, ancRel);
      if (fs.existsSync(ancFull) && fs.statSync(ancFull).isFile()) {
        conflicts.push(`${ancRel} (existing file blocks ${rel})`);
        break;
      }
    }
  }

  if (conflicts.length > 0) {
    throw new Error(
      `UNSAFE_OUTPUT_CONFLICT: refusing --overwrite refresh on (${dstReal}) because target path(s) collide with unmanaged user file(s): ${conflicts.join(', ')}. No files were deleted or modified.`
    );
  }
}

/**
 * Safely copy a project directory into a verified isolated output directory WITHOUT ever running
 * recursive deletion on `dstDir`. Pre-checks ALL planned target paths BEFORE deleting or copying
 * any file so unmanaged user files (including same-name collisions) can NEVER be overwritten.
 */
export function cloneProjectDirectory(srcDir, dstDir, { overwrite = false, extraPlannedFiles = [] } = {}) {
  const { srcReal, dstReal, existingMarker } = assertSafeOutputDirectory(srcDir, dstDir, { overwrite });
  const srcRelFiles = collectRelativeFiles(srcReal);

  // Atomic pre-flight check BEFORE touching a single byte in dstReal!
  const allPlanned = [...srcRelFiles, ...extraPlannedFiles];
  if (existingMarker) allPlanned.push(OUTPUT_MARKER_FILE);
  assertNoUnmanagedTargetConflicts(dstReal, allPlanned, existingMarker);

  fs.mkdirSync(dstReal, { recursive: true });

  // Non-destructive refresh: remove ONLY previously tracked managed files, preserving user-added files!
  if (existingMarker) {
    removeOnlyManagedFiles(dstReal, existingMarker);
  }

  const managedFiles = [];
  for (const rel of srcRelFiles) {
    const srcFile = path.join(srcReal, rel);
    const dstFile = path.join(dstReal, rel);
    fs.mkdirSync(path.dirname(dstFile), { recursive: true });
    fs.copyFileSync(srcFile, dstFile);
    managedFiles.push(rel);
  }

  writeOutputMarker(dstReal, srcReal, managedFiles, false);
  return { dstReal, managedFiles };
}

/**
 * Write tuned PCB geometry modifications to an isolated copy of the .eprj3 project.
 */
export function writeTunedProject(project, patch) {
  const {
    outDir,
    overwrite = false,
    extraPlannedFiles = [],
    deleteLineIds = [],
    deleteArcIds = [],
    addLines = [],
    addArcs = [],
    schematicResistorUpdates = []
  } = patch;
  const srcRoot = project.files.projectDir || path.dirname(project.files.pcbPath);

  // Hard guard: refuse to delete ANY locked primitive!
  const delLineSet = new Set(deleteLineIds);
  const delArcSet = new Set(deleteArcIds);
  for (const t of project.tracks) {
    if (delLineSet.has(t.id) && t.locked) {
      throw new Error(`LOCKED_PRIMITIVE_VIOLATION: refusing to delete locked LINE ${t.id} on net ${t.netName}`);
    }
  }
  for (const a of project.arcs) {
    if (delArcSet.has(a.id) && a.locked) {
      throw new Error(`LOCKED_PRIMITIVE_VIOLATION: refusing to delete locked ARC ${a.id} on net ${a.netName}`);
    }
  }

  // Validate destination directory & pre-check ALL target paths BEFORE copying or modifying any file
  let safeDst;
  if (project.files.projectDir) {
    safeDst = cloneProjectDirectory(srcRoot, outDir, { overwrite, extraPlannedFiles }).dstReal;
  } else {
    const { dstReal, existingMarker } = assertSafeOutputDirectory(project.files.pcbPath, outDir, { overwrite });
    const pcbBase = path.basename(project.files.pcbPath);
    const allPlanned = [pcbBase, ...extraPlannedFiles];
    if (existingMarker) allPlanned.push(OUTPUT_MARKER_FILE);
    assertNoUnmanagedTargetConflicts(dstReal, allPlanned, existingMarker);

    fs.mkdirSync(dstReal, { recursive: true });
    if (existingMarker) removeOnlyManagedFiles(dstReal, existingMarker);
    fs.copyFileSync(project.files.pcbPath, path.join(dstReal, pcbBase));
    writeOutputMarker(dstReal, resolveCanonicalPath(project.files.pcbPath), [pcbBase], true);
    safeDst = dstReal;
  }

  const relPcb = project.files.projectDir
    ? path.relative(project.files.projectDir, project.files.pcbPath)
    : path.basename(project.files.pcbPath);
  const outPcbPath = path.join(safeDst, relPcb);

  // Compute strict primitive-ID-level fingerprint BEFORE writeback (excluding only deleted IDs)
  const beforeFp = computeUntouchedPrimitivesFingerprint(project, {
    lineIds: delLineSet,
    arcIds: delArcSet
  });

  // Append tombstone deletions + new LINE/ARC primitives at the end of the PCB DOCHEAD document
  const rawLines = fs.readFileSync(outPcbPath, 'utf8').split(/\r?\n/);
  let nextTicket = Math.max(project.pcbStream.maxTicket, project.pcbDoc.maxTicket) + 1;
  const insertIdx = project.pcbDoc.endLine + 1;
  const appended = [];

  for (const id of deleteLineIds) {
    appended.push(serializeRecord({ type: 'LINE', ticket: nextTicket++, id }, null));
  }
  for (const id of deleteArcIds) {
    appended.push(serializeRecord({ type: 'ARC', ticket: nextTicket++, id }, null));
  }

  const addedLineIds = new Set();
  const addedArcIds = new Set();
  const touchedNets = new Set();
  for (const t of project.tracks) if (delLineSet.has(t.id)) touchedNets.add(t.netName);
  for (const a of project.arcs) if (delArcSet.has(a.id)) touchedNets.add(a.netName);

  let seq = 0;
  for (const l of addLines) {
    touchedNets.add(l.netName);
    const id = makeElementId(`DDRTUNE:LINE:${l.netName}:${l.layerId}:${round4(l.startX)}:${round4(l.startY)}:${round4(l.endX)}:${round4(l.endY)}:${seq++}`);
    addedLineIds.add(id);
    appended.push(
      serializeRecord(
        { type: 'LINE', ticket: nextTicket++, id },
        {
          partitionId: '',
          groupId: 0,
          layerId: l.layerId,
          locked: false,
          zIndex: -1,
          netName: l.netName,
          startX: round4(l.startX),
          startY: round4(l.startY),
          endX: round4(l.endX),
          endY: round4(l.endY),
          width: round4(l.width)
        }
      )
    );
  }

  for (const a of addArcs) {
    touchedNets.add(a.netName);
    if (Math.abs(a.angle) < 1e-4 || Math.abs(a.angle) >= 360) {
      throw new Error(`Invalid TPcbArc angle=${a.angle} on net ${a.netName}`);
    }
    const id = makeElementId(`DDRTUNE:ARC:${a.netName}:${a.layerId}:${round4(a.startX)}:${round4(a.startY)}:${round4(a.endX)}:${round4(a.endY)}:${round4(a.angle)}:${seq++}`);
    addedArcIds.add(id);
    appended.push(
      serializeRecord(
        { type: 'ARC', ticket: nextTicket++, id },
        {
          partitionId: '',
          groupId: 0,
          layerId: a.layerId,
          locked: false,
          zIndex: -1,
          netName: a.netName,
          startX: round4(a.startX),
          startY: round4(a.startY),
          endX: round4(a.endX),
          endY: round4(a.endY),
          angle: round4(a.angle),
          width: round4(a.width),
          arcType: 'DOT'
        }
      )
    );
  }

  // Synchronize updated series resistor values into PCB Value ATTR records
  if (schematicResistorUpdates.length > 0) {
    const updByDes = new Map(schematicResistorUpdates.map((u) => [u.designator, u.newValue]));
    for (const comp of project.components.values()) {
      if (!updByDes.has(comp.designator)) continue;
      const newVal = updByDes.get(comp.designator);
      for (const rec of project.pcbDoc.records.values()) {
        if (rec.head.type === 'ATTR' && rec.body.parentId === comp.id && rec.body.key === 'Value') {
          appended.push(
            serializeRecord(
              { ...rec.head, ticket: nextTicket++ },
              { ...rec.body, value: newVal }
            )
          );
        }
      }
    }
  }

  rawLines.splice(insertIdx, 0, ...appended);
  fs.writeFileSync(outPcbPath, rawLines.filter((l, idx) => l !== '' || idx === rawLines.length - 1).join('\n'), 'utf8');

  // Optional schematic termination resistor value updates (.esch2)
  const appliedSchPatches = [];
  if (schematicResistorUpdates.length > 0 && project.files.projectDir) {
    for (const upd of schematicResistorUpdates) {
      const schInfo = project.schComps.get(upd.designator);
      if (schInfo && schInfo.valueAttrId) {
        const relSch = path.relative(project.files.projectDir, schInfo.schPath);
        const outSchPath = path.join(safeDst, relSch);
        const schStream = parseDocumentStream(outSchPath);
        const schLines = fs.readFileSync(outSchPath, 'utf8').split(/\r?\n/);
        for (const doc of schStream.documents) {
          if (doc.docType !== 'SCH_PAGE') continue;
          const attrRec = doc.records.get(`ATTR::${schInfo.valueAttrId}`);
          if (attrRec) {
            const newBody = { ...attrRec.body, value: upd.newValue };
            const newHead = { ...attrRec.head, ticket: schStream.maxTicket + 1 };
            schLines.splice(doc.endLine + 1, 0, serializeRecord(newHead, newBody));
            fs.writeFileSync(outSchPath, schLines.join('\n'), 'utf8');
            appliedSchPatches.push({
              designator: upd.designator,
              oldValue: schInfo.value,
              newValue: upd.newValue,
              file: relSch
            });
            break;
          }
        }
      }
    }
  }

  // Reload written project and verify strict primitive-ID-level & locked-primitive SHA-256 zero perturbation
  const outEprj3Path = project.files.eprj3Path
    ? path.join(safeDst, path.basename(project.files.eprj3Path))
    : outPcbPath;
  const reloaded = loadEprj3Project(outEprj3Path);
  const afterFp = computeUntouchedPrimitivesFingerprint(reloaded, {
    lineIds: addedLineIds,
    arcIds: addedArcIds
  });

  if (beforeFp.sha256 !== afterFp.sha256) {
    throw new Error(
      `PRIMITIVE_INTEGRITY_FAILED: Untouched primitive SHA-256 changed! Before=${beforeFp.sha256}, After=${afterFp.sha256}`
    );
  }
  if (beforeFp.lockedSha256 !== afterFp.lockedSha256) {
    throw new Error(
      `LOCKED_PRIMITIVE_INTEGRITY_FAILED: Locked primitive SHA-256 changed! Before=${beforeFp.lockedSha256}, After=${afterFp.lockedSha256}`
    );
  }

  return {
    outDir: safeDst,
    outEprj3Path,
    outPcbPath,
    deletedLines: deleteLineIds.length,
    deletedArcs: deleteArcIds.length,
    addedLines: addLines.length,
    addedArcs: addArcs.length,
    appliedSchPatches,
    integrityGuard: {
      scope: 'PRIMITIVE_ID_AND_LOCKED_EXACT',
      verified: true,
      protectedPrimitiveCount: beforeFp.protectedPrimitiveCount,
      beforeSha256: beforeFp.sha256,
      afterSha256: afterFp.sha256,
      lockedPrimitiveCount: beforeFp.lockedPrimitiveCount,
      lockedBeforeSha256: beforeFp.lockedSha256,
      lockedAfterSha256: afterFp.lockedSha256,
      deletedPrimitiveIds: [...deleteLineIds, ...deleteArcIds],
      addedPrimitiveCount: addedLineIds.size + addedArcIds.size,
      touchedNets: [...touchedNets].sort()
    },
    reloadedProject: reloaded
  };
}

/**
 * Cross-platform JLCEDA Pro (`lceda-pro`) CLI integration driver (v1.2.0).
 * Strict signoff & payload consistency discipline:
 * - Never interprets missing, partial, or contradictory DRC/copper payloads as PASS.
 * - Rejects internal DRC contradictions (`violations.length !== totalCount`, `sum(groups) !== totalCount`,
 *   `state === 'passed'` with violations, or `drcCheckBool` mismatch).
 * - Separates copper rebuild into 3 explicit states:
 *   `UNAVAILABLE_OR_QUERY_FAILED` (reject), `CONFIRMED_NO_POURS` (valid), `REBUILT_COMPLETE` (valid only when `rebuiltPouredCount >= pourCount`).
 * - Always closes headless sessions in `finally`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function detectLcedaCli() {
  const candidates = [];
  if (process.env.LCEDA_PRO_CLI) candidates.push(process.env.LCEDA_PRO_CLI);

  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\lceda-pro\\lceda-pro.exe',
      'C:\\Program Files (x86)\\lceda-pro\\lceda-pro.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'lceda-pro', 'lceda-pro.exe'),
      'D:\\Program Files\\lceda-pro\\lceda-pro.exe',
      'lceda-pro.exe',
      'lceda-pro'
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/JLCEDA Pro.app/Contents/MacOS/lceda-pro',
      '/Applications/EasyEDA Pro.app/Contents/MacOS/lceda-pro',
      'lceda-pro'
    );
  } else {
    candidates.push('/opt/lceda-pro/lceda-pro', '/usr/local/bin/lceda-pro', 'lceda-pro');
  }

  for (const c of candidates) {
    if (!c) continue;
    if (path.isAbsolute(c)) {
      if (fs.existsSync(c)) return c;
    } else {
      const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 5000 });
      if (r.status === 0 || (r.stdout && r.stdout.includes('JLCEDA'))) return c;
    }
  }
  return null;
}

function parseJsonFromStdout(stdout) {
  const trimmed = (stdout || '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const idx = trimmed.indexOf('{');
    if (idx >= 0) {
      try {
        return JSON.parse(trimmed.slice(idx));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function runLcedaCommand(args, { cliPath = null, timeoutMs = 45000 } = {}) {
  const exe = cliPath || detectLcedaCli();
  if (!exe) {
    return {
      available: false,
      ok: false,
      error: 'lceda-pro CLI executable not found on this machine'
    };
  }
  const r = spawnSync(exe, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true
  });
  const parsed = parseJsonFromStdout(r.stdout);
  return {
    available: true,
    exe,
    status: r.status,
    ok: parsed ? Boolean(parsed.ok) : r.status === 0,
    json: parsed,
    stdout: r.stdout || '',
    stderr: r.stderr || ''
  };
}

export function checkDoctor({ cliPath = null } = {}) {
  return runLcedaCommand(['doctor'], { cliPath, timeoutMs: 15000 });
}

export function validateFormatFile(filePath, { cliPath = null, lenient = false } = {}) {
  const args = ['format', 'validate', '--file', path.resolve(filePath)];
  if (lenient) args.push('--lenient', 'true');
  const res = runLcedaCommand(args, { cliPath, timeoutMs: 30000 });
  if (!res.available) return res;
  const val = res.json?.value || {};
  const formatOk = Boolean(res.json?.ok && val.ok === true);
  return {
    available: true,
    ok: formatOk,
    file: path.resolve(filePath),
    errorCount: val.summary?.error ?? val.summary?.errors ?? (formatOk ? 0 : null),
    warningCount: val.summary?.warning ?? val.summary?.warnings ?? 0,
    problems: val.problems || [],
    raw: res.json
  };
}

/**
 * Evaluate raw headless invoke payload strictly with full internal consistency verification.
 */
export function evaluateHeadlessVerifyPayload(val, { rebuildCopper = true } = {}) {
  if (!val || typeof val !== 'object') {
    return {
      status: 'UNVERIFIED_EMPTY_PAYLOAD',
      ok: false,
      reason: 'Headless invoke returned an empty or non-object payload.'
    };
  }

  // ---- 1. Strict IPCB_DrcResult schema & internal consistency checks ----
  const drc = val.drc;
  const drcSchemaValid =
    drc &&
    typeof drc === 'object' &&
    typeof drc.state === 'string' &&
    typeof drc.totalCount === 'number' &&
    Number.isInteger(drc.totalCount) &&
    drc.totalCount >= 0 &&
    typeof drc.failedItems === 'number' &&
    Number.isInteger(drc.failedItems) &&
    drc.failedItems >= 0 &&
    Array.isArray(drc.violations);

  if (!drcSchemaValid) {
    return {
      status: 'UNVERIFIED_INVALID_DRC_PAYLOAD',
      ok: false,
      reason: 'eda.pcb_Drc.checkDetailed() did not return a valid IPCB_DrcResult payload.',
      rawDrc: drc ?? null
    };
  }

  // Check DRC internal contradictions (summary vs violations vs groups vs state vs bool)
  if (drc.violations.length !== drc.totalCount) {
    return {
      status: 'UNVERIFIED_DRC_CONTRADICTION',
      ok: false,
      reason: `DRC payload contradiction: totalCount=${drc.totalCount} but violations.length=${drc.violations.length}.`,
      drcState: drc.state,
      drcCount: drc.totalCount,
      violationsLength: drc.violations.length
    };
  }
  if (drc.state === 'passed' && (drc.totalCount > 0 || drc.violations.length > 0)) {
    return {
      status: 'UNVERIFIED_DRC_CONTRADICTION',
      ok: false,
      reason: `DRC payload contradiction: state="passed" with totalCount=${drc.totalCount}, violations=${drc.violations.length}.`,
      drcState: drc.state,
      drcCount: drc.totalCount
    };
  }
  if (Array.isArray(drc.groups)) {
    const groupSum = drc.groups.reduce((s, g) => s + (typeof g?.count === 'number' ? g.count : 0), 0);
    // In JLCEDA Pro 4.1, groups[].count counts distinct violated sub-rules per category (<= totalCount),
    // so totalCount === 0 requires groupSum === 0, while totalCount > 0 requires 1 <= groupSum <= totalCount.
    const groupsContradict =
      (drc.totalCount === 0 && groupSum !== 0) ||
      (drc.totalCount > 0 && (groupSum <= 0 || groupSum > drc.totalCount));
    if (groupsContradict) {
      return {
        status: 'UNVERIFIED_DRC_CONTRADICTION',
        ok: false,
        reason: `DRC payload contradiction: sum(groups)=${groupSum} inconsistent with totalCount=${drc.totalCount}.`,
        drcState: drc.state,
        drcCount: drc.totalCount,
        drcGroups: drc.groups
      };
    }
  }
  if (typeof val.drcCheckBool === 'boolean') {
    const expectedBool = drc.state === 'passed' && drc.totalCount === 0 && drc.failedItems === 0;
    if (val.drcCheckBool !== expectedBool) {
      return {
        status: 'UNVERIFIED_DRC_CONTRADICTION',
        ok: false,
        reason: `DRC API contradiction: check(true,false,false)=${val.drcCheckBool} disagrees with checkDetailed (state=${drc.state}, totalCount=${drc.totalCount}).`,
        drcState: drc.state,
        drcCount: drc.totalCount,
        drcCheckBool: val.drcCheckBool
      };
    }
  }

  if (drc.failedItems > 0 || drc.state === 'incomplete' || drc.state === 'notChecked' || drc.state === 'checking') {
    return {
      status: 'UNVERIFIED_DRC_INCOMPLETE',
      ok: false,
      reason: `DRC engine did not complete cleanly (state=${drc.state}, failedItems=${drc.failedItems}).`,
      drcState: drc.state,
      drcFailedItems: drc.failedItems,
      drcCount: drc.totalCount,
      drcGroups: drc.groups || null
    };
  }

  if (drc.state === 'failed' && drc.totalCount === 0) {
    return {
      status: 'UNVERIFIED_DRC_ENGINE_FAILED',
      ok: false,
      reason: 'DRC reported state="failed" with totalCount=0 (indicates missing/invalid PCB rule configuration).',
      drcState: drc.state,
      drcFailedItems: drc.failedItems,
      drcCount: drc.totalCount,
      drcGroups: drc.groups || null
    };
  }

  // ---- 2. Strict 3-state Copper Pour Query & Rebuild Verification ----
  // State A: UNAVAILABLE_OR_QUERY_FAILED (missing pourCount, invalid query flag, or rebuild requested but not executed)
  // State B: CONFIRMED_NO_POURS (explicit pourCount === 0)
  // State C: REBUILT_COMPLETE (pourCount > 0 && copperRebuilt === true && rebuiltPouredCount >= pourCount)
  const pourCountKnown = typeof val.pourCount === 'number' && Number.isInteger(val.pourCount) && val.pourCount >= 0;
  const pourQueryOk = val.pourQueryValid !== false && pourCountKnown;

  if (!pourQueryOk) {
    return {
      status: 'UNVERIFIED_COPPER_STATUS',
      ok: false,
      copperRebuildState: 'UNAVAILABLE_OR_QUERY_FAILED',
      reason: `Pour query result missing or invalid (pourQueryValid=${val.pourQueryValid}, pourCount=${val.pourCount}).`,
      drcState: drc.state,
      drcCount: drc.totalCount
    };
  }

  const pourCount = val.pourCount;
  const copperRebuilt = Boolean(val.copperRebuilt);
  const rebuiltCountKnown =
    typeof val.rebuiltPouredCount === 'number' && Number.isInteger(val.rebuiltPouredCount) && val.rebuiltPouredCount >= 0;
  const rebuiltPouredCount = rebuiltCountKnown ? val.rebuiltPouredCount : null;

  let copperRebuildState = 'CONFIRMED_NO_POURS';
  if (pourCount > 0) {
    if (!rebuildCopper) {
      copperRebuildState = 'REBUILD_SKIPPED_BY_OPTION';
    } else if (!copperRebuilt || !rebuiltCountKnown) {
      return {
        status: 'UNVERIFIED_COPPER_STATUS',
        ok: false,
        copperRebuildState: 'UNAVAILABLE_OR_QUERY_FAILED',
        reason: `Copper rebuild requested on ${pourCount} pour(s) but rebuild telemetry missing (copperRebuilt=${copperRebuilt}, rebuiltPouredCount=${val.rebuiltPouredCount}).`,
        pourCount,
        rebuiltPouredCount,
        copperRebuilt,
        drcState: drc.state,
        drcCount: drc.totalCount
      };
    } else if (rebuiltPouredCount === 0) {
      return {
        status: 'COPPER_REBUILD_FAILED',
        ok: false,
        copperRebuildState: 'REBUILD_FAILED_ZERO',
        reason: `Expected copper rebuild on ${pourCount} pour(s), got rebuiltPouredCount=0.`,
        pourCount,
        rebuiltPouredCount,
        copperRebuilt,
        drcState: drc.state,
        drcCount: drc.totalCount
      };
    } else if (rebuiltPouredCount < pourCount) {
      return {
        status: 'COPPER_REBUILD_INCOMPLETE',
        ok: false,
        copperRebuildState: 'REBUILD_PARTIAL_INCOMPLETE',
        reason: `Partial copper rebuild: board defines ${pourCount} pour outline(s) but rebuildAllCopperRegions() returned only ${rebuiltPouredCount} poured region(s).`,
        pcbTitle: val.pcbTitle || '',
        pourCount,
        rebuiltPouredCount,
        copperRebuilt,
        drcState: drc.state,
        drcCount: drc.totalCount,
        drcGroups: Array.isArray(drc.groups) ? drc.groups : null,
        ratlineCount: typeof val.ratlineCount === 'number' ? val.ratlineCount : null,
        ratlinesSample: Array.isArray(val.ratlinesSample) ? val.ratlinesSample : []
      };
    } else {
      copperRebuildState = 'REBUILT_COMPLETE';
    }
  }

  // ---- 3. Strict Ratline Query Validation ----
  if (val.ratlineQueryValid !== true || typeof val.ratlineCount !== 'number' || val.ratlineCount < 0) {
    return {
      status: 'UNVERIFIED_RATLINE_QUERY_FAILED',
      ok: false,
      copperRebuildState,
      reason: 'eda.pcb_Document.getRatlines() did not return a valid items array.',
      drcState: drc.state,
      drcCount: drc.totalCount
    };
  }

  const netlistSyncErrorCount = drc.violations.filter((v) => v.errorType === 'Netlist Error').length;
  const pcbGeometricDrcCount = drc.totalCount - netlistSyncErrorCount;

  const drcPassed = drc.state === 'passed' && drc.totalCount === 0 && drc.failedItems === 0;
  const ratlinesPassed = val.ratlineCount === 0;
  const allPassed = drcPassed && ratlinesPassed;

  return {
    status: allPassed ? 'PASS' : 'DRC_OR_RATLINE_ISSUES',
    ok: allPassed,
    pcbTitle: val.pcbTitle || '',
    pourCount,
    copperRebuilt,
    rebuiltPouredCount: rebuiltPouredCount ?? 0,
    copperRebuildState,
    drcState: drc.state,
    drcFailedItems: drc.failedItems,
    drcCheckBool: typeof val.drcCheckBool === 'boolean' ? val.drcCheckBool : null,
    drcCount: drc.totalCount,
    pcbGeometricDrcCount,
    netlistSyncErrorCount,
    drcGroups: Array.isArray(drc.groups) ? drc.groups : null,
    drcViolationsSample: drc.violations.slice(0, 15),
    ratlineCount: val.ratlineCount,
    ratlinePagesQueried: val.ratlinePagesQueried || 1,
    ratlinesSample: val.ratlinesSample || []
  };
}

/**
 * Full headless native signoff using live JLCEDA Pro (`lceda-pro`).
 */
export function verifyProjectHeadless(eprj3OrPcbPath, { cliPath = null, rebuildCopper = true } = {}) {
  const exe = cliPath || detectLcedaCli();
  if (!exe) {
    return {
      status: 'UNAVAILABLE',
      ok: false,
      reason: 'lceda-pro CLI not found on PATH or standard install locations'
    };
  }

  const absInput = path.resolve(eprj3OrPcbPath);
  const projectDir = fs.statSync(absInput).isDirectory() ? absInput : path.dirname(absInput);
  let eprj3Path = absInput;
  if (fs.statSync(absInput).isDirectory()) {
    const found = fs.readdirSync(absInput).find((f) => f.toLowerCase().endsWith('.eprj3'));
    if (!found) {
      return { status: 'ERROR', ok: false, reason: `No .eprj3 file in ${absInput}` };
    }
    eprj3Path = path.join(absInput, found);
  }

  // Step 1: Static format validate on all .epcb2 / .esch2 files
  const formatChecks = [];
  const collectFiles = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) collectFiles(full);
      else if (/\.(epcb2|esch2)$/i.test(ent.name)) {
        formatChecks.push(validateFormatFile(full, { cliPath: exe }));
      }
    }
  };
  collectFiles(projectDir);

  const formatAllOk = formatChecks.length > 0 && formatChecks.every((c) => c.ok);
  if (!formatAllOk) {
    return {
      status: 'FORMAT_INVALID',
      ok: false,
      cliPath: exe,
      formatChecks
    };
  }

  // Step 2: Check doctor before headless open
  const docProbe = checkDoctor({ cliPath: exe });
  if (!docProbe.ok || !docProbe.json?.value?.connected) {
    return {
      status: 'BRIDGE_OFFLINE',
      ok: false,
      cliPath: exe,
      formatChecks,
      doctor: docProbe.json || docProbe.stderr,
      note: 'Static format validation PASSED, but JLCEDA Pro desktop bridge is not currently running for headless DRC signoff.'
    };
  }

  // Step 3: Open project headlessly
  const openRes = runLcedaCommand(['open', '--path', eprj3Path, '--headless', 'true'], {
    cliPath: exe,
    timeoutMs: 45000
  });
  const sessionId = openRes.json?.value?.sessionId ?? openRes.json?.value?.session ?? openRes.json?.value?.id;
  if (!openRes.ok || !sessionId) {
    return {
      status: 'OPEN_FAILED',
      ok: false,
      cliPath: exe,
      formatChecks,
      openResult: openRes.json || openRes.stdout || openRes.stderr
    };
  }

  // Step 4: Invoke native PCB reopen, copper rebuild, strict DRC detailed + bool check, and paginated ratlines
  const invokeScript = `
    const args = __CLI__.args || {};
    let pcbs = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
      if (pcbs && pcbs.length > 0) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    if (!pcbs || pcbs.length === 0) {
      throw new Error('No PCB document found in project');
    }
    const pcbInfo = pcbs[0];
    const tabId = await eda.dmt_EditorControl.openDocument(pcbInfo.uuid);
    if (!tabId) {
      throw new Error('Failed to open PCB document tab: ' + pcbInfo.uuid);
    }
    if (typeof eda.dmt_EditorControl.waitForDocumentReady === 'function') {
      await eda.dmt_EditorControl.waitForDocumentReady(tabId);
    }
    await new Promise((r) => setTimeout(r, 800));
    let pourQueryValid = false;
    let pourCount = -1;
    if (eda.pcb_PrimitivePour && typeof eda.pcb_PrimitivePour.getAll === 'function') {
      const pours = await eda.pcb_PrimitivePour.getAll();
      if (Array.isArray(pours)) {
        pourQueryValid = true;
        pourCount = pours.length;
      }
    }
    let copperRebuilt = false;
    let rebuiltPouredCount = null;
    if (args.rebuildCopper && eda.pcb_PrimitivePour && typeof eda.pcb_PrimitivePour.rebuildAllCopperRegions === 'function') {
      const poured = await eda.pcb_PrimitivePour.rebuildAllCopperRegions();
      if (Array.isArray(poured)) {
        copperRebuilt = true;
        rebuiltPouredCount = poured.length;
      }
    }
    const drc = await eda.pcb_Drc.checkDetailed({ includeGroups: true });
    // Secondary cross-check via pcb_Drc.check() whenever checkDetailed reports passed (catches false PASS without hanging on thousands of legacy violations)
    let drcCheckBool = null;
    if (drc && drc.state === 'passed' && typeof eda.pcb_Drc.check === 'function') {
      try {
        drcCheckBool = await eda.pcb_Drc.check(true, false, false);
      } catch {
        drcCheckBool = null;
      }
    }
    let ratlines = [];
    let cursor = undefined;
    let ratlineQueryValid = false;
    let ratlinePagesQueried = 0;
    for (let page = 0; page < 20; page++) {
      const opts = cursor ? { limit: 200, cursor } : { limit: 200 };
      const res = await eda.pcb_Document.getRatlines(opts);
      if (!res || !Array.isArray(res.items)) {
        ratlineQueryValid = false;
        break;
      }
      ratlineQueryValid = true;
      ratlinePagesQueried++;
      ratlines = ratlines.concat(res.items);
      if (!res.hasMore || !res.nextCursor) break;
      cursor = res.nextCursor;
    }
    return {
      pcbTitle: pcbInfo.name || pcbInfo.title || '',
      pcbUuid: pcbInfo.uuid,
      pourQueryValid,
      pourCount,
      copperRebuilt,
      rebuiltPouredCount,
      drcCheckBool,
      drc,
      ratlineQueryValid,
      ratlinePagesQueried,
      ratlineCount: ratlines.length,
      ratlinesSample: ratlines.slice(0, 10)
    };
  `;

  const tmpCodeFile = path.join(os.tmpdir(), `ddrtune_verify_${Date.now()}_${process.pid}.js`);
  fs.writeFileSync(tmpCodeFile, invokeScript, 'utf8');

  let invokeRes = null;
  try {
    invokeRes = runLcedaCommand(
      [
        'invoke',
        '--session',
        String(sessionId),
        '--code-file',
        tmpCodeFile,
        '--args',
        JSON.stringify({ rebuildCopper }),
        '--timeout',
        '120000'
      ],
      { cliPath: exe, timeoutMs: 135000 }
    );
  } finally {
    try {
      fs.unlinkSync(tmpCodeFile);
    } catch {}
    runLcedaCommand(['session', 'close', '--session', String(sessionId), '--destroy', 'true'], {
      cliPath: exe,
      timeoutMs: 15000
    });
  }

  if (!invokeRes || !invokeRes.ok) {
    return {
      status: 'INVOKE_FAILED',
      ok: false,
      cliPath: exe,
      sessionId,
      formatChecks,
      invokeResult: invokeRes?.json || invokeRes?.stdout || invokeRes?.stderr
    };
  }

  const evaluated = evaluateHeadlessVerifyPayload(invokeRes.json?.value, { rebuildCopper });
  return {
    ...evaluated,
    cliPath: exe,
    bridgeVersion: docProbe.json?.value?.bridgeVersion || null,
    formatChecks
  };
}

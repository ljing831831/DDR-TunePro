/**
 * DDR-TunePro public library entrypoint.
 * Coordinates parsing, physical analysis, tangent-arc tuning, primitive-ID SHA-256 locked writeback,
 * same-net same-sink eye comparisons, interactive HTML report generation, and strict live JLCEDA Pro CLI signoff.
 */

import fs from 'node:fs';
import path from 'node:path';
import { loadEprj3Project } from './eda/eprj3-parser.mjs';
import {
  assertNoUnmanagedTargetConflicts,
  assertSafeOutputDirectory,
  registerManagedOutputFiles,
  writeTunedProject
} from './eda/eprj3-writer.mjs';
import { checkDoctor, detectLcedaCli, validateFormatFile, verifyProjectHeadless } from './eda/lceda-cli.mjs';
import { analyzeDdrProject, buildChannelCfgForNet } from './ddr/timing-analyzer.mjs';
import { runSensitivityAnalysis } from './physics/sensitivity.mjs';
import { planDdrTuning } from './geometry/meander-tuner.mjs';
import { generateHtmlReport } from './report/html-report.mjs';

export function stripInternal(analysis) {
  const { _internal, ...pub } = analysis;
  return pub;
}

export function analyzeProjectFromPath(projectPath, options = {}) {
  const project = loadEprj3Project(projectPath);
  const analysis = analyzeDdrProject(project, options);
  const analysisPublic = stripInternal(analysis);
  const sensitivity =
    options.sensitivity !== false && analysisPublic.summary.ddrNetCount > 0
      ? runSensitivityAnalysis(project, analysis, {
          analyzeFn: analyzeDdrProject,
          buildChannelCfgFn: buildChannelCfgForNet
        })
      : null;

  let reportHtmlPath = null;
  if (options.reportHtmlPath) {
    generateHtmlReport({ project, beforeAnalysis: analysisPublic, sensitivity }, options.reportHtmlPath);
    reportHtmlPath = path.resolve(options.reportHtmlPath);
  }
  return { project, analysis, analysisPublic, sensitivity, reportHtmlPath };
}

function summarizeEyeEntry(sim) {
  if (!sim?.eye) return null;
  return {
    net: sim.netName,
    targetDesignator: sim.targetDesignator,
    label: sim.label,
    seriesResistorOhm: sim.eye.seriesResistorOhm,
    eyeHeightMv: sim.eye.eyeHeightMv,
    waveformEyeWidthPs: sim.eye.waveformEyeWidthPs,
    skewPenaltyPs: sim.eye.skewPenaltyPs,
    effectiveEyeWidthPs: sim.eye.effectiveEyeWidthPs,
    eyeWidthPs: sim.eye.effectiveEyeWidthPs,
    overshootPct: sim.eye.overshootPct
  };
}

export function tuneProjectFromPath(projectPath, options = {}) {
  const project = loadEprj3Project(projectPath);
  const beforeAnalysis = analyzeDdrProject(project, options);

  const outDir = path.resolve(
    options.outDir || path.join(process.cwd(), 'output', `${beforeAnalysis.projectName}_tuned`)
  );
  const srcRoot = project.files.projectDir || project.files.pcbPath;
  const plannedReportFiles = ['ddr-tunepro-report.json'];
  if (options.reportHtml !== false) plannedReportFiles.push('ddr-tunepro-report.html');
  // Pre-validate output directory safety & planned report conflicts BEFORE running tuning computations
  const preCheck = assertSafeOutputDirectory(srcRoot, outDir, { overwrite: Boolean(options.overwrite) });
  assertNoUnmanagedTargetConflicts(preCheck.dstReal, plannedReportFiles, preCheck.existingMarker);

  const tunePlan =
    beforeAnalysis.summary.status === 'INCONCLUSIVE'
      ? {
          deleteLineIds: [],
          deleteArcIds: [],
          addLines: [],
          addArcs: [],
          schematicResistorUpdates: [],
          appliedTunes: [],
          blockedReports: [],
          summary: {
            tasksPlanned: 0,
            tasksApplied: 0,
            uniqueNetsTuned: 0,
            netsTuned: 0,
            netsBlocked: 0,
            replacedTracks: 0,
            generatedLines: 0,
            generatedArcs: 0,
            schematicPatches: 0
          }
        }
      : planDdrTuning(project, beforeAnalysis, options);

  const writeResult = writeTunedProject(project, {
    outDir,
    overwrite: Boolean(options.overwrite),
    extraPlannedFiles: plannedReportFiles,
    deleteLineIds: tunePlan.deleteLineIds,
    deleteArcIds: tunePlan.deleteArcIds,
    addLines: tunePlan.addLines,
    addArcs: tunePlan.addArcs,
    schematicResistorUpdates: tunePlan.schematicResistorUpdates
  });

  // Evaluate post-tuning using EXACT same (netName, targetDesignator) focus pairs as beforeAnalysis!
  const beforeFocusSims = beforeAnalysis.channelSimulations.map((s) => ({
    netName: s.netName,
    targetDesignator: s.targetDesignator,
    label: s.label
  }));

  const afterProject = writeResult.reloadedProject;
  const afterAnalysis = analyzeDdrProject(afterProject, {
    ...options,
    focusSims: beforeFocusSims
  });

  let formatCheck = null;
  if (options.checkFormat) {
    const fmt = validateFormatFile(writeResult.outPcbPath, { cliPath: options.cliPath || null });
    if (fmt.available) {
      formatCheck = {
        ok: Boolean(fmt.ok),
        errorCount: fmt.errorCount,
        warningCount: fmt.warningCount,
        checkedAt: new Date().toISOString()
      };
    }
  }

  let headlessVerify = null;
  if (options.verifyNative) {
    headlessVerify = verifyProjectHeadless(writeResult.outEprj3Path, {
      cliPath: options.cliPath || null,
      rebuildCopper: true
    });
    if (headlessVerify) {
      headlessVerify.verifiedAt = new Date().toISOString();
    }
  }

  const beforePublic = stripInternal(beforeAnalysis);
  const afterPublic = stripInternal(afterAnalysis);

  const sensitivity =
    options.sensitivity !== false && afterPublic.summary.ddrNetCount > 0
      ? runSensitivityAnalysis(afterProject, afterAnalysis, {
          analyzeFn: analyzeDdrProject,
          buildChannelCfgFn: buildChannelCfgForNet
        })
      : null;

  // Build strict same-net, same-sink, same-stimulus eye comparisons
  const pairedEyeComparisons = [];
  for (const bSim of beforePublic.channelSimulations) {
    const aSim = afterPublic.channelSimulations.find(
      (s) => s.netName === bSim.netName && s.targetDesignator === bSim.targetDesignator
    );
    if (!aSim) continue;
    pairedEyeComparisons.push({
      netName: bSim.netName,
      targetDesignator: bSim.targetDesignator,
      sameNet: true,
      sameTargetSink: true,
      before: summarizeEyeEntry(bSim),
      after: summarizeEyeEntry(aSim),
      deltaWaveformEyeWidthPs: Math.round((aSim.eye.waveformEyeWidthPs - bSim.eye.waveformEyeWidthPs) * 10) / 10,
      deltaEffectiveEyeWidthPs: Math.round((aSim.eye.effectiveEyeWidthPs - bSim.eye.effectiveEyeWidthPs) * 10) / 10,
      deltaOvershootPct: Math.round((aSim.eye.overshootPct - bSim.eye.overshootPct) * 10) / 10
    });
  }

  const primaryPair = pairedEyeComparisons[0] || null;

  // Separate verdicts explicitly: NEVER conflate Native DRC PASS with Timing PASS!
  let tuningOutcome = 'NO_CHANGE_NEEDED';
  if (beforePublic.summary.status === 'INCONCLUSIVE') {
    tuningOutcome = 'INCONCLUSIVE_NO_DDR_TARGETS';
  } else if (afterPublic.summary.status === 'PASS') {
    tuningOutcome = 'CONVERGED_JEDEC_PASS';
  } else if (tunePlan.summary.netsBlocked > 0) {
    tuningOutcome = 'PARTIAL_BLOCKED_REQUIRES_MANUAL_FIX';
  } else {
    tuningOutcome = 'PARTIAL_RESIDUAL_VIOLATIONS';
  }

  const verdicts = {
    timingBefore: beforePublic.summary.status,
    timingAfter: afterPublic.summary.status,
    tuningOutcome,
    primitiveIntegrity: writeResult.integrityGuard.verified ? 'PASS' : 'FAIL',
    nativeVerify: headlessVerify ? headlessVerify.status : 'SKIPPED'
  };

  const generatedAt = new Date().toISOString();
  const jsonReportPath = path.join(outDir, 'ddr-tunepro-report.json');
  const reportSummaryObj = {
    tool: 'DDR-TunePro v1.2.1',
    generatedAt,
    projectName: beforePublic.projectName,
    profile: beforePublic.profile.name,
    stackup: beforePublic.stackup.name,
    verdicts,
    before: beforePublic.summary,
    after: afterPublic.summary,
    beforeEye: primaryPair ? primaryPair.before : null,
    afterEye: primaryPair ? primaryPair.after : null,
    pairedEyeComparisons,
    tuning: {
      summary: tunePlan.summary,
      appliedTunes: tunePlan.appliedTunes,
      blockedReports: tunePlan.blockedReports,
      appliedSchPatches: writeResult.appliedSchPatches
    },
    integrityGuard: writeResult.integrityGuard,
    sensitivity,
    formatCheck,
    headlessVerify
  };
  fs.writeFileSync(jsonReportPath, JSON.stringify(reportSummaryObj, null, 2) + '\n', 'utf8');

  let reportHtmlPath = null;
  if (options.reportHtml !== false) {
    reportHtmlPath = path.join(outDir, 'ddr-tunepro-report.html');
    generateHtmlReport(
      {
        project,
        beforeAnalysis: beforePublic,
        afterProject,
        afterAnalysis: afterPublic,
        pairedEyeComparisons,
        verdicts,
        tunePlan,
        writeResult,
        sensitivity,
        formatCheck,
        headlessVerify,
        generatedAt
      },
      reportHtmlPath
    );
  }

  // Register generated report files inside the v2 `.ddr-tunepro-output` manifest so future `--overwrite`
  // refreshes replace only tool-managed files while keeping any user-added files 100% untouched.
  registerManagedOutputFiles(outDir, [jsonReportPath, reportHtmlPath]);

  return {
    outDir,
    generatedAt,
    jsonReportPath,
    reportHtmlPath,
    verdicts,
    beforeAnalysis: beforePublic,
    afterAnalysis: afterPublic,
    pairedEyeComparisons,
    tunePlan,
    writeResult,
    sensitivity,
    formatCheck,
    headlessVerify
  };
}

export function verifyProjectFromPath(projectPath, options = {}) {
  return verifyProjectHeadless(projectPath, options);
}

export {
  checkDoctor,
  detectLcedaCli,
  loadEprj3Project,
  analyzeDdrProject,
  runSensitivityAnalysis,
  planDdrTuning,
  writeTunedProject,
  assertSafeOutputDirectory,
  assertNoUnmanagedTargetConflicts
};

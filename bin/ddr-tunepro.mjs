#!/usr/bin/env node
/**
 * DDR-TunePro CLI Entrypoint
 * Usage:
 *   ddr-tunepro doctor
 *   ddr-tunepro analyze <projectPath> [--profile auto|DDR3L-1600|DDR4-2400|LPDDR4-3200] [--html out.html] [--json out.json]
 *   ddr-tunepro tune <projectPath> --out <outDir> [--profile auto] [--verify] [--no-html]
 *   ddr-tunepro verify <projectPath>
 *   ddr-tunepro benchmark [--all] [--verify] [--out <dir>]
 *   ddr-tunepro mcp
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeProjectFromPath,
  checkDoctor,
  detectLcedaCli,
  tuneProjectFromPath,
  verifyProjectFromPath
} from '../src/index.mjs';
import { startMcpServer } from '../src/mcp/server.mjs';
import { startWorkbenchServer } from '../src/workbench/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      pos.push(a);
    }
  }
  return { cmd: pos[0] || 'help', args: pos.slice(1), flags };
}

function printHelp() {
  console.log(`DDR-TunePro v1.2.1 — Deterministic DDR Timing Budget, Topology & Tangent-Arc Tuning Engine for JLCEDA Pro (.eprj3)

Commands:
  doctor                                      Detect local JLCEDA Pro CLI and check bridge health
  analyze <projectPath> [options]             Full physical flight-time, topology, split-plane, crosstalk & ABCD eye audit
    --profile <auto|DDR3-1600|DDR3L-1600|DDR4-2400|LPDDR4-3200>
    --stackup <JLC04161H-3313|JLC06161H-3313|JLC06161H-2116>
    --json <out.json>                         Write structured JSON report
    --html <out.html>                         Write offline interactive HTML/SVG report
  tune <projectPath> --out <dir> [options]    Run closed-loop C1 tangent-arc meander tuning + ID-level SHA-256 guard
    --profile <auto|...>
    --net-prefix <PREFIX>                     Optional custom DDR signal prefix to strip
    --overwrite                               Allow refreshing an existing DDR-TunePro output folder
    --no-patch-termination                    Keep schematic termination resistors read-only (advisory only)
    --verify                                  Run live headless lceda-pro format validate + copper rebuild + DRC + ratlines
    --strict-verify                           Exit non-zero (code 2) if --verify does not achieve native PASS
    --no-html                                 Skip HTML report generation
  verify <projectPath>                        Run lceda-pro format validate + live headless DRC & ratlines signoff
  sensitivity <projectPath> [--profile auto]  Run 5-corner PCB fabrication (er/H/W) & silicon PVT (Zdrv) sensitivity sweep
  benchmark [--verify] [--strict-verify] [--out <dir>] [--overwrite]  Run analyze -> tune -> verify across all 4 built-in DDR benchmarks
  serve [--port 18765] [--host 127.0.0.1]     Launch local interactive engineering workbench & blind local-board analyzer
  mcp                                         Start stdio JSON-RPC 2.0 MCP Server for AI Agent integration
`);
}

function formatNativeVerifySummary(hv) {
  if (!hv || typeof hv !== 'object') return 'SKIPPED';
  const status = hv.status || 'UNKNOWN';
  const parts = [];
  if (hv.drcState != null) parts.push(`drcState=${hv.drcState}`);
  if (hv.drcCount != null) parts.push(`DRC=${hv.drcCount}`);
  if (hv.ratlineCount != null) parts.push(`Ratlines=${hv.ratlineCount}`);
  if (hv.rebuiltPouredCount != null && hv.pourCount != null) {
    parts.push(`Pours=${hv.rebuiltPouredCount}/${hv.pourCount}`);
  }
  if (parts.length > 0) return `${status} (${parts.join(', ')})`;
  if (status === 'BRIDGE_OFFLINE') return 'BRIDGE_OFFLINE (本地嘉立创 EDA 桥接未连接)';
  if (status === 'CLI_NOT_FOUND') return 'CLI_NOT_FOUND (未检测到本地 lceda-pro CLI)';
  return hv.reason ? `${status} (${hv.reason})` : status;
}

function main() {
  const { cmd, args, flags } = parseArgs(process.argv.slice(2));

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'mcp') {
    startMcpServer();
    return;
  }

  if (cmd === 'serve') {
    const port = flags.port ? Number(flags.port) : 18765;
    const host = flags.host || '127.0.0.1';
    startWorkbenchServer({ port, host });
    return;
  }

  if (cmd === 'sensitivity') {
    const target = args[0];
    if (!target) {
      console.error('Error: sensitivity requires <projectPath>');
      process.exit(1);
    }
    const netRules = flags['net-prefix'] ? { stripPrefixes: [flags['net-prefix']] } : null;
    const res = analyzeProjectFromPath(target, {
      profile: flags.profile || 'auto',
      stackup: flags.stackup || null,
      netRules,
      sensitivity: true
    });
    if (flags.json) {
      fs.mkdirSync(path.dirname(path.resolve(flags.json)), { recursive: true });
      fs.writeFileSync(flags.json, JSON.stringify(res.sensitivity, null, 2) + '\n', 'utf8');
    }
    console.log(JSON.stringify(res.sensitivity, null, 2));
    return;
  }

  if (cmd === 'doctor') {
    const cli = detectLcedaCli();
    const doc = cli ? checkDoctor({ cliPath: cli }) : { available: false, ok: false };
    console.log(
      JSON.stringify(
        {
          tool: 'DDR-TunePro v1.2.1',
          nodeVersion: process.version,
          platform: process.platform,
          lcedaCliDetected: Boolean(cli),
          lcedaCliPath: cli,
          bridgeConnected: Boolean(doc.json?.value?.connected),
          bridgeVersion: doc.json?.value?.bridgeVersion || null
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'analyze') {
    const target = args[0];
    if (!target) {
      console.error('Error: analyze requires <projectPath>');
      process.exit(1);
    }
    const netRules = flags['net-prefix'] ? { stripPrefixes: [flags['net-prefix']] } : null;
    const res = analyzeProjectFromPath(target, {
      profile: flags.profile || 'auto',
      stackup: flags.stackup || null,
      netRules,
      reportHtmlPath: flags.html || null
    });
    if (flags.json) {
      fs.mkdirSync(path.dirname(path.resolve(flags.json)), { recursive: true });
      fs.writeFileSync(flags.json, JSON.stringify(res.analysisPublic, null, 2) + '\n', 'utf8');
    }
    console.log(
      JSON.stringify(
        {
          projectName: res.analysisPublic.projectName,
          profile: res.analysisPublic.profile.name,
          stackup: res.analysisPublic.stackup.name,
          summary: res.analysisPublic.summary,
          violations: res.analysisPublic.violations,
          eyePreview: res.analysisPublic.channelSimulations.map((s) => ({
            label: s.label,
            eyeHeightMv: s.eye.eyeHeightMv,
            eyeWidthPs: s.eye.eyeWidthPs,
            overshootPct: s.eye.overshootPct,
            recommendedSeriesOhm: s.recommendedSeriesOhm
          })),
          reportHtmlPath: res.reportHtmlPath
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === 'tune') {
    const target = args[0];
    if (!target) {
      console.error('Error: tune requires <projectPath>');
      process.exit(1);
    }
    const netRules = flags['net-prefix'] ? { stripPrefixes: [flags['net-prefix']] } : null;
    const res = tuneProjectFromPath(target, {
      outDir: flags.out || null,
      overwrite: Boolean(flags.overwrite),
      profile: flags.profile || 'auto',
      stackup: flags.stackup || null,
      netRules,
      applyTerminationPatch: !flags['no-patch-termination'],
      checkFormat: Boolean(flags.verify || flags['strict-verify'] || flags['check-format']),
      verifyNative: Boolean(flags.verify || flags['strict-verify']),
      reportHtml: !flags['no-html']
    });
    console.log(
      JSON.stringify(
        {
          outDir: res.outDir,
          jsonReportPath: res.jsonReportPath,
          reportHtmlPath: res.reportHtmlPath,
          verdicts: res.verdicts,
          before: res.beforeAnalysis.summary,
          after: res.afterAnalysis.summary,
          pairedEyeComparisons: res.pairedEyeComparisons,
          tuning: res.tunePlan.summary,
          blockedNets: res.tunePlan.blockedReports.map((b) => ({
            netName: b.netName,
            unresolvedDelayPs: b.unresolvedDelayPs,
            causes: [...new Set((b.blockingCauses || []).map((c) => c.reason))]
          })),
          appliedSchPatches: res.writeResult.appliedSchPatches,
          integrityGuard: res.writeResult.integrityGuard,
          formatCheck: res.formatCheck,
          headlessVerify: res.headlessVerify
            ? {
                status: res.headlessVerify.status,
                ok: res.headlessVerify.ok,
                drcState: res.headlessVerify.drcState ?? null,
                drcCount: res.headlessVerify.drcCount ?? null,
                ratlineCount: res.headlessVerify.ratlineCount ?? null,
                copperRebuilt: res.headlessVerify.copperRebuilt ?? null,
                pourCount: res.headlessVerify.pourCount ?? null,
                rebuiltPouredCount: res.headlessVerify.rebuiltPouredCount ?? null
              }
            : null
        },
        null,
        2
      )
    );
    if (flags['strict-verify'] && !(res.headlessVerify?.status === 'PASS' && res.headlessVerify?.ok === true)) {
      process.exit(2);
    }
    return;
  }

  if (cmd === 'verify') {
    const target = args[0];
    if (!target) {
      console.error('Error: verify requires <projectPath>');
      process.exit(1);
    }
    const res = verifyProjectFromPath(target);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(2);
    return;
  }

  if (cmd === 'benchmark') {
    const outRoot = path.resolve(flags.out || path.join(REPO_ROOT, 'output', 'benchmarks'));
    const caseDirs = [
      'case1_ddr3l_flyby_6layer',
      'case2_ddr3_tbranch_termination',
      'case3_lpddr4_crosslayer_trap',
      'case4_adversarial_split_congested'
    ];
    const summaryRows = [];
    for (const c of caseDirs) {
      const src = path.join(REPO_ROOT, 'examples', c);
      const dst = path.join(outRoot, `${c}_tuned`);
      const res = tuneProjectFromPath(src, {
        outDir: dst,
        overwrite: Boolean(flags.overwrite || !flags.out),
        checkFormat: true,
        verifyNative: Boolean(flags.verify || flags['strict-verify']),
        reportHtml: true
      });
      const pair = res.pairedEyeComparisons[0] || null;
      summaryRows.push({
        case: c,
        generatedAt: res.generatedAt,
        profile: res.beforeAnalysis.profile.name,
        verdicts: res.verdicts,
        intraPairPs: `${res.beforeAnalysis.summary.intraPairWorstSkewPs} -> ${res.afterAnalysis.summary.intraPairWorstSkewPs}`,
        byteLanePs: `${res.beforeAnalysis.summary.byteLaneWorstSkewPs} -> ${res.afterAnalysis.summary.byteLaneWorstSkewPs}`,
        addrCmdPs: `${res.beforeAnalysis.summary.addrCmdWorstSkewPs} -> ${res.afterAnalysis.summary.addrCmdWorstSkewPs}`,
        tBranchAsymPs: `${res.beforeAnalysis.summary.tBranchWorstAsymPs} -> ${res.afterAnalysis.summary.tBranchWorstAsymPs}`,
        splitNets: res.afterAnalysis.summary.splitCrossingNetCount,
        blockedNets: res.tunePlan.summary.netsBlocked,
        eyeNet: pair ? `${pair.netName}->${pair.targetDesignator}` : 'N/A',
        waveformEyePs: pair ? `${pair.before.waveformEyeWidthPs} -> ${pair.after.waveformEyeWidthPs}` : 'N/A',
        systemEyePs: pair ? `${pair.before.effectiveEyeWidthPs} -> ${pair.after.effectiveEyeWidthPs}` : 'N/A',
        overshootPct: pair ? `${pair.before.overshootPct}% -> ${pair.after.overshootPct}%` : 'N/A',
        sha256Locked: res.writeResult.integrityGuard.verified,
        formatCheck: res.formatCheck,
        headlessVerify: res.headlessVerify
          ? {
              status: res.headlessVerify.status,
              ok: Boolean(res.headlessVerify.ok),
              drcState: res.headlessVerify.drcState || null,
              drcCount: res.headlessVerify.drcCount ?? null,
              ratlineCount: res.headlessVerify.ratlineCount ?? null,
              pourCount: res.headlessVerify.pourCount ?? null,
              rebuiltPouredCount: res.headlessVerify.rebuiltPouredCount ?? null,
              verifiedAt: res.headlessVerify.verifiedAt || null
            }
          : null,
        nativeVerify: formatNativeVerifySummary(res.headlessVerify),
        reportHtml: res.reportHtmlPath
      });
    }
    fs.writeFileSync(path.join(outRoot, 'benchmark-summary.json'), JSON.stringify(summaryRows, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(summaryRows, null, 2));
    if (flags['strict-verify'] && summaryRows.some((r) => !(r.headlessVerify?.status === 'PASS' && r.headlessVerify?.ok === true))) {
      process.exit(2);
    }
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main();

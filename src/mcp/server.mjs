/**
 * Zero-dependency JSON-RPC 2.0 stdio MCP Server for DDR-TunePro.
 * Allows any MCP-compatible AI Agent (Antigravity, Codex, Claude Code, Qwen, DeepSeek)
 * to invoke DDR-TunePro's deterministic timing analyzer, tangent-arc tuner, and native CLI verifier.
 */

import path from 'node:path';
import readline from 'node:readline';
import { JEDEC_PROFILES } from '../ddr/jedec-profiles.mjs';
import { JLC_STACKUP_PRESETS } from '../physics/stackup.mjs';
import { analyzeProjectFromPath, tuneProjectFromPath, verifyProjectFromPath } from '../index.mjs';

const SERVER_INFO = {
  name: 'ddr-tunepro-mcp',
  version: '1.2.1'
};

const TOOLS = [
  {
    name: 'ddr_list_profiles',
    description: 'List supported JEDEC DDR profiles (DDR3/DDR3L/DDR4/LPDDR4) and JLCPCB controlled-impedance stackup presets.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'ddr_analyze',
    description: 'Analyze a JLCEDA Pro (.eprj3 or .epcb2) project for DDR topology (Fly-by/T-branch/P2P), per-layer physical flight-time (ps), via Z-delay & stubs, reference-plane split crossings, crosstalk, and PRBS-7 ABCD eye diagram.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to .eprj3 directory, .eprj3 file, or .epcb2 file' },
        profile: { type: 'string', description: 'JEDEC profile (auto, DDR3-1600, DDR3L-1600, DDR4-2400, LPDDR4-3200)', default: 'auto' },
        stackup: { type: 'string', description: 'Optional JLCPCB stackup preset override' }
      },
      required: ['projectPath']
    }
  },
  {
    name: 'ddr_tune',
    description: 'Synthesize collision-free C1 tangent-arc meanders and optional schematic termination patches for a JLCEDA Pro (.eprj3) project, write to an isolated output directory with SHA-256 untouched-net guard, and optionally run live headless lceda-pro DRC/ratlines verification.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Input .eprj3 project directory or file' },
        outDir: { type: 'string', description: 'Output directory for tuned isolated project copy' },
        profile: { type: 'string', default: 'auto' },
        verifyNative: { type: 'boolean', default: true, description: 'Run lceda-pro format validate + headless DRC & ratlines check' },
        reportHtml: { type: 'boolean', default: true, description: 'Generate interactive offline HTML/SVG report in outDir' }
      },
      required: ['projectPath', 'outDir']
    }
  },
  {
    name: 'ddr_verify',
    description: 'Run official JLCEDA Pro (`lceda-pro`) static format validation and live headless reopen (rebuild copper + pcb_Drc.checkDetailed + getRatlines) on an .eprj3 project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectPath: { type: 'string', description: 'Path to .eprj3 project directory or file' }
      },
      required: ['projectPath']
    }
  }
];

function sendJson(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function handleRequest(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return sendJson({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO
      }
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'tools/list') {
    return sendJson({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};
    try {
      let resultObj;
      if (toolName === 'ddr_list_profiles') {
        resultObj = { jedecProfiles: JEDEC_PROFILES, stackupPresets: Object.keys(JLC_STACKUP_PRESETS) };
      } else if (toolName === 'ddr_analyze') {
        const res = analyzeProjectFromPath(args.projectPath, { profile: args.profile, stackup: args.stackup });
        resultObj = res.analysisPublic;
      } else if (toolName === 'ddr_tune') {
        const res = tuneProjectFromPath(args.projectPath, {
          outDir: path.resolve(args.outDir),
          profile: args.profile || 'auto',
          verifyNative: args.verifyNative !== false,
          reportHtml: args.reportHtml !== false
        });
        resultObj = {
          outDir: res.outDir,
          reportHtmlPath: res.reportHtmlPath,
          beforeSummary: res.beforeAnalysis.summary,
          afterSummary: res.afterAnalysis.summary,
          tuneSummary: res.tunePlan.summary,
          blockedReports: res.tunePlan.blockedReports,
          integrityGuard: res.writeResult.integrityGuard,
          appliedSchPatches: res.writeResult.appliedSchPatches,
          headlessVerify: res.headlessVerify
        };
      } else if (toolName === 'ddr_verify') {
        resultObj = verifyProjectFromPath(args.projectPath);
      } else {
        throw new Error(`Unknown tool: ${toolName}`);
      }
      return sendJson({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(resultObj, null, 2) }]
        }
      });
    } catch (err) {
      return sendJson({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `Error: ${err.message}` }]
        }
      });
    }
  }
  if (id !== undefined) {
    sendJson({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

export function startMcpServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      handleRequest(req);
    } catch (err) {
      sendJson({ jsonrpc: '2.0', id: null, error: { code: -32700, message: `Parse error: ${err.message}` } });
    }
  });
}

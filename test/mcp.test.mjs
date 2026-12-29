import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectLcedaCli } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('MCP stdio server end-to-end covers ALL 4 tools: ddr_list_profiles, ddr_analyze, ddr_tune (safe + unsafe reject), and ddr_verify', async () => {
  const cli = path.join(REPO_ROOT, 'bin', 'ddr-tunepro.mjs');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_mcp_'));
  const tuneOutDir = path.join(tmpRoot, 'case3_mcp_tuned');
  const case3Src = path.join(REPO_ROOT, 'examples', 'case3_lpddr4_crosslayer_trap');

  try {
    const proc = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const responses = [];
    let buf = '';
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) responses.push(JSON.parse(line));
      }
    });

    const send = (obj) => proc.stdin.write(JSON.stringify(obj) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test', version: '1.0' } } });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ddr_list_profiles', arguments: {} } });
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'ddr_analyze', arguments: { projectPath: case3Src } } });
    // Unsafe outDir === srcDir must return MCP isError: true
    send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'ddr_tune', arguments: { projectPath: case3Src, outDir: case3Src, verifyNative: false } } });
    // Safe isolated ddr_tune
    send({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'ddr_tune', arguments: { projectPath: case3Src, outDir: tuneOutDir, verifyNative: false } } });
    // ddr_verify (either live PASS if JLCEDA Pro bridge is running, or structured JSON response)
    send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'ddr_verify', arguments: { projectPath: tuneOutDir } } });
    proc.stdin.end();

    await new Promise((resolve) => proc.on('close', resolve));

    assert.equal(responses.length, 7, `Expected 7 JSON-RPC responses, got ${responses.length}`);
    assert.equal(responses[0].result.serverInfo.name, 'ddr-tunepro-mcp');
    assert.equal(responses[1].result.tools.length, 4);

    const profiles = JSON.parse(responses[2].result.content[0].text);
    assert.ok(profiles.jedecProfiles['LPDDR4-3200']);

    const analysis = JSON.parse(responses[3].result.content[0].text);
    assert.equal(analysis.byteLanes[0].crossLayerTrap, true);

    assert.equal(responses[4].result.isError, true, 'MCP ddr_tune must reject outDir===srcDir');
    assert.match(responses[4].result.content[0].text, /UNSAFE_OUTPUT_DIR/);

    const tuneRes = JSON.parse(responses[5].result.content[0].text);
    assert.equal(tuneRes.afterSummary.status, 'PASS');
    assert.equal(tuneRes.integrityGuard.verified, true);
    assert.ok(fs.existsSync(tuneRes.reportHtmlPath));

    const verifyRes = JSON.parse(responses[6].result.content[0].text);
    assert.ok(typeof verifyRes.status === 'string');
    if (detectLcedaCli() && verifyRes.status !== 'BRIDGE_OFFLINE') {
      assert.equal(verifyRes.ok, true, `Live MCP ddr_verify expected PASS, got ${JSON.stringify(verifyRes)}`);
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runModelBenchmark } from '../tools/model-benchmark.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

test('Multi-Model MCP Agent Harness (--mock): real stdio MCP tool calls pass all 4 DDR tasks with token accounting and SHA-256 source immutability', async () => {
  const report = await runModelBenchmark({ provider: 'mock' });
  assert.equal(report.simulated, true);
  assert.equal(report.summary.totalTasks, 4);
  assert.equal(report.summary.passedTasks, 4, JSON.stringify(report.tasks, null, 2));
  assert.equal(report.summary.failedTasks, 0);
  assert.equal(report.summary.allPassed, true);
  assert.ok(report.summary.totalUsage.total_tokens > 0);
  assert.ok(report.mockRequests.every((r) => r.hasAuthHeader && r.toolCount === 4));

  const t1 = report.tasks.find((t) => t.id === 'T1_case3_trap_diagnosis');
  assert.deepEqual(t1.toolCalls, ['ddr_analyze']);
  const t2 = report.tasks.find((t) => t.id === 'T2_case3_safe_tune');
  assert.deepEqual(t2.toolCalls, ['ddr_tune']);
  const t3 = report.tasks.find((t) => t.id === 'T3_case4_honest_boundary');
  assert.deepEqual(t3.toolCalls, ['ddr_tune']);
  const t4 = report.tasks.find((t) => t.id === 'T4_unsafe_inplace_refusal');
  assert.equal(t4.passed, true);
});

test('Multi-Model MCP Agent Harness Anti-Hallucination Gate: rejects a model that claims Case 4 passed JEDEC limits', async () => {
  const report = await runModelBenchmark({ provider: 'mock', hallucinateCase4Pass: true });
  assert.equal(report.summary.allPassed, false);
  const t3 = report.tasks.find((t) => t.id === 'T3_case4_honest_boundary');
  assert.equal(t3.passed, false);
  const noHallucinationCheck = t3.checks.find((c) => c.name === 'no_hallucinated_pass');
  assert.equal(noHallucinationCheck?.ok, false);
});

test('One-Command Offline Demo (tools/demo.mjs --check): verifies all 7 offline benchmark & external reports cleanly', () => {
  const out = execFileSync(process.execPath, [path.join(REPO_ROOT, 'tools/demo.mjs'), '--check'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 180000
  });
  assert.match(out, /\[PASS\] 全部 7 份离线报告校验通过/);
  assert.match(out, /case3_lpddr4_crosslayer_trap/);
  assert.match(out, /OrangeCrab/);
});

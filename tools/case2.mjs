#!/usr/bin/env node
/**
 * 故事案例 2：端接从 0 Ω 换到 22 Ω，过冲清零的工程代价是什么？
 * 运行：node tools/case2.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuneProjectFromPath } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const tmpOut = path.join(os.tmpdir(), `ddrtune_case2_${Date.now()}`);

try {
  const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples/case2_ddr3_tbranch_termination'), {
    outDir: tmpOut,
    verifyNative: false,
    reportHtml: false
  });

  const pair = res.pairedEyeComparisons.find((p) => p.before.net === 'A0') || res.pairedEyeComparisons[0];
  const patch = res.writeResult.appliedSchPatches[0];
  const osBefore = pair.before.overshootPct;
  const osAfter = pair.after.overshootPct;
  const ehBefore = pair.before.eyeHeightMv;
  const ehAfter = pair.after.eyeHeightMv;
  const ehDropPct = ((ehBefore - ehAfter) / ehBefore) * 100;

  console.log('[案例 2] 端接从 0 Ω 换到 22 Ω，过冲清零的工程代价是什么？');
  console.log(`  代表通道：${pair.before.net} -> ${pair.before.targetDesignator}（同网同端对照）`);
  console.log(`  原走线 0 Ω：过冲 = ${osBefore.toFixed(1)}%，眼高 = ${ehBefore.toFixed(1)} mV`);
  console.log(`  改线 + 22 Ω 联合优化：过冲 = ${osAfter.toFixed(1)}%，眼高 = ${ehAfter.toFixed(1)} mV（眼高下降 ${ehDropPct.toFixed(1)}%）`);
  console.log(`  原理图串联电阻自动更新：${res.writeResult.appliedSchPatches.length} 处（示例 ${patch?.designator}: ${patch?.oldValue} -> ${patch?.newValue}）`);

  assert.ok(osBefore > 30, 'Before overshoot must exceed 30%');
  assert.ok(osAfter < 2, 'Joint optimized overshoot must collapse near 0%');
  assert.ok(ehDropPct > 10 && ehDropPct < 35, 'Eye height tradeoff must be disclosed honestly');
  assert.ok(res.writeResult.appliedSchPatches.length >= 1, 'Schematic resistor patch must be applied');

  console.log('PASS 2');
} finally {
  fs.rmSync(tmpOut, { recursive: true, force: true });
}

#!/usr/bin/env node
/**
 * 故事案例 1：两条 45.72 mm 等长线，为什么 DRC 零报错却差了 49.26 ps？
 * 运行：node tools/case1.mjs
 * 无需 npm install、无需 API Key、无需启动嘉立创 EDA。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuneProjectFromPath } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const tmpOut = path.join(os.tmpdir(), `ddrtune_case1_${Date.now()}`);

try {
  const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap'), {
    outDir: tmpOut,
    verifyNative: false,
    reportHtml: false
  });

  const beforeDq0 = res.beforeAnalysis.nets.find((n) => n.netName === 'DQ0');
  const beforeDm0 = res.beforeAnalysis.nets.find((n) => n.netName === 'DM0');
  const afterDq0 = res.afterAnalysis.nets.find((n) => n.netName === 'DQ0');
  const afterDm0 = res.afterAnalysis.nets.find((n) => n.netName === 'DM0');

  const planarDiffBefore = Math.abs(beforeDm0.planarLengthMm - beforeDq0.planarLengthMm);
  const skewBeforePs = Math.abs(beforeDm0.effectiveFlightTimePs - beforeDq0.effectiveFlightTimePs);
  const skewAfterPs = Math.abs(afterDm0.effectiveFlightTimePs - afterDq0.effectiveFlightTimePs);
  const addedMm = afterDq0.planarLengthMm - beforeDq0.planarLengthMm;

  console.log('[案例 1] 两条 45.72 mm 等长线，为什么 DRC 零报错却差了 49.26 ps？');
  console.log(`  调优前：DQ0(外层)      = ${beforeDq0.planarLengthMm.toFixed(2)} mm (${beforeDq0.effectiveFlightTimePs.toFixed(2)} ps)`);
  console.log(`          DM0(内层+过孔) = ${beforeDm0.planarLengthMm.toFixed(2)} mm (${beforeDm0.effectiveFlightTimePs.toFixed(2)} ps)`);
  console.log(`          2D 平面长度差  = ${planarDiffBefore.toFixed(2)} mm，物理到达时差 = ${skewBeforePs.toFixed(2)} ps（超 10 ps 限值）`);
  console.log(`  调优后：DQ0 主动延长 +${addedMm.toFixed(2)} mm，生成避障 C1 圆弧，未改图元 SHA-256 锁死 = ${res.writeResult.integrityGuard.verified}`);
  console.log(`          最终到达时差   = ${skewAfterPs.toFixed(2)} ps，时序状态 = ${res.afterAnalysis.summary.status}`);

  assert.ok(planarDiffBefore < 0.01, 'Before planar lengths must match');
  assert.ok(skewBeforePs > 45 && skewBeforePs < 55, 'Before cross-layer delay trap must exceed 45 ps');
  assert.ok(addedMm > 7.5 && addedMm < 9.5, 'Added meander length must be around +8.32 mm');
  assert.ok(skewAfterPs < 0.5, 'After skew must converge near 0 ps');
  assert.equal(res.afterAnalysis.summary.status, 'PASS');
  assert.equal(res.writeResult.integrityGuard.verified, true);

  console.log('PASS 1');
} finally {
  fs.rmSync(tmpOut, { recursive: true, force: true });
}

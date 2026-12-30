#!/usr/bin/env node
/**
 * 故事案例 3：走线空间不够硬绕会怎样？为什么程序敢把自己判成 FAIL？
 * 运行：node tools/case3.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuneProjectFromPath } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const tmpOut = path.join(os.tmpdir(), `ddrtune_case3_${Date.now()}`);

try {
  const res = tuneProjectFromPath(path.join(REPO_ROOT, 'examples/case4_adversarial_split_congested'), {
    outDir: tmpOut,
    verifyNative: false,
    reportHtml: false
  });

  const beforeSkew = res.beforeAnalysis.summary.byteLaneWorstSkewPs;
  const afterSkew = res.afterAnalysis.summary.byteLaneWorstSkewPs;
  const blocked = res.tunePlan?.blockedReports || [];
  const splits = res.beforeAnalysis.summary.splitCrossingNetCount;

  console.log('[案例 3] 走线空间不够硬绕会怎样？为什么程序敢把自己判成 FAIL？');
  console.log(`  检出跨参考面分割网络：${splits} 条`);
  console.log(`  拦截会碰撞邻线的拥挤走廊：${blocked.length} 条（${blocked.map((b) => b.netName || b.net).join(', ')}，发射 0 段违例铜皮）`);
  console.log(`  字节组偏斜：${beforeSkew.toFixed(2)} ps -> ${afterSkew.toFixed(2)} ps（仍超 12 ps 限值）`);
  console.log(`  最终时序结论：${res.afterAnalysis.summary.status}（绝不伪造通过）`);

  assert.ok(splits >= 4, 'Must detect split-plane violations');
  assert.ok(blocked.length >= 2, 'Must block at least 2 congested corridors (DQ1, DQ2)');
  assert.ok(afterSkew < beforeSkew, 'Minimax strategy must still improve skew');
  assert.equal(res.afterAnalysis.summary.status, 'FAIL', 'Must honestly stay FAIL when over JEDEC limit');

  console.log('PASS 3');
} finally {
  fs.rmSync(tmpOut, { recursive: true, force: true });
}

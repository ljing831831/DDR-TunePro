#!/usr/bin/env node
/**
 * 故事案例 4：如果把输出目录错指成原工程，原板子会被覆盖或删掉吗？
 * 运行：node tools/case4.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tuneProjectFromPath } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const srcDir = path.join(REPO_ROOT, 'examples/case3_lpddr4_crosslayer_trap');
const pcbFile = path.join(srcDir, 'pcb/PCB1.epcb2');
const sha256 = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');

const hashBefore = sha256(pcbFile);
let caughtSame = null;

try {
  tuneProjectFromPath(srcDir, {
    outDir: srcDir, // 故意把输出目录指成源工程本身
    verifyNative: false,
    reportHtml: false
  });
} catch (err) {
  caughtSame = err.code || err.message;
}

const hashAfter = sha256(pcbFile);

const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_case4_guard_'));
const userNote = path.join(tmpOut, 'my-notes.txt');
fs.writeFileSync(userNote, 'engineer-manual-note', 'utf8');
let caughtNonEmpty = null;
try {
  tuneProjectFromPath(srcDir, {
    outDir: tmpOut,
    verifyNative: false,
    reportHtml: false
  });
} catch (err) {
  caughtNonEmpty = err.code || err.message;
}
const noteStillIntact = fs.readFileSync(userNote, 'utf8') === 'engineer-manual-note';
fs.rmSync(tmpOut, { recursive: true, force: true });

console.log('[案例 4] 如果把输出目录错指成原工程，原板子会被覆盖或删掉吗？');
console.log(`  原地覆写拦截：${caughtSame}`);
console.log(`  原工程 PCB1.epcb2 SHA-256 前后一致：${hashBefore === hashAfter}`);
console.log(`  非空陌生目录拦截：${caughtNonEmpty}，用户自建文件完好：${noteStillIntact}`);

assert.ok(caughtSame, 'Must refuse in-place overwrite of source project');
assert.equal(hashBefore, hashAfter, 'Source PCB bytes must remain bit-for-bit identical');
assert.ok(caughtNonEmpty, 'Must refuse writing over unrelated non-empty directory');
assert.ok(noteStillIntact, 'User file in unrelated directory must remain untouched');

console.log('PASS 4');

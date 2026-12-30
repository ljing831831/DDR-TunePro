import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

for (const [idx, title] of [
  [1, 'Story Case 1 (cross-layer delay trap: 0.00 mm planar / 49.26 ps skew -> 0.00 ps)'],
  [2, 'Story Case 2 (T-branch termination 0 -> 22 Ohm: overshoot 0% + honest eye-height tradeoff)'],
  [3, 'Story Case 3 (congested corridor DQ1/DQ2 blocked + honest FAIL)'],
  [4, 'Story Case 4 (in-place & unrelated output directory safety guard)']
]) {
  test(title, () => {
    const out = execFileSync(process.execPath, [path.join(REPO_ROOT, `tools/case${idx}.mjs`)], {
      cwd: REPO_ROOT,
      encoding: 'utf8'
    });
    assert.match(out, new RegExp(`PASS ${idx}\\s*$`));
  });
}

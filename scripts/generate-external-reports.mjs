#!/usr/bin/env node
/**
 * Generate offline interactive HTML reports for all 3 bundled real open-source external DDR boards
 * into `output/` so `ddr-tunepro serve` / `npm run workbench` works out-of-the-box after a clean clone.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProjectFromPath } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_ROOT = path.join(REPO_ROOT, 'output');
fs.mkdirSync(OUT_ROOT, { recursive: true });

const EXTERNAL_BOARDS = [
  {
    name: 'OrangeCrab r0.2.1 (6-Layer DDR3L)',
    src: path.join(REPO_ROOT, 'examples/external_orangecrab_r021_ddr3l_repaired'),
    profile: 'DDR3L-1600',
    outHtml: path.join(OUT_ROOT, 'orangecrab_audit.html')
  },
  {
    name: 'Antmicro LPDDR4 Testbed (6-Layer SO-DIMM)',
    src: path.join(REPO_ROOT, 'examples/external_antmicro_lpddr4'),
    profile: 'LPDDR4-3200',
    outHtml: path.join(OUT_ROOT, 'antmicro_lpddr4_audit.html')
  },
  {
    name: 'ButterStick r1.0 (8-Layer Dual-Chip DDR3L)',
    src: path.join(REPO_ROOT, 'examples/external_butterstick_r10_ddr3l'),
    profile: 'DDR3L-1600',
    outHtml: path.join(OUT_ROOT, 'butterstick_r10_audit.html')
  }
];

const results = [];
for (const b of EXTERNAL_BOARDS) {
  const t0 = Date.now();
  const res = analyzeProjectFromPath(b.src, {
    profile: b.profile,
    sensitivity: true,
    reportHtmlPath: b.outHtml
  });
  results.push({
    board: b.name,
    projectName: res.analysisPublic.projectName,
    profile: res.analysisPublic.profile.name,
    stackup: res.analysisPublic.stackup.name,
    ddrNetCount: res.analysisPublic.summary.ddrNetCount,
    byteLaneWorstSkewPs: res.analysisPublic.summary.byteLaneWorstSkewPs,
    addrCmdWorstSkewPs: res.analysisPublic.summary.addrCmdWorstSkewPs,
    disconnectedNetCount: res.analysisPublic.summary.disconnectedNetCount,
    sensitivityCorners: res.sensitivity?.corners?.length || 0,
    elapsedMs: Date.now() - t0,
    reportHtml: b.outHtml
  });
}

console.log(JSON.stringify(results, null, 2));

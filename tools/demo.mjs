#!/usr/bin/env node
/**
 * One-command offline interactive demo launcher for DDR-TunePro.
 *
 * Usage:
 *   node tools/demo.mjs                # Ensure 7 offline reports exist, start workbench & open browser
 *   node tools/demo.mjs --refresh      # Force regenerate all 4 benchmarks + 3 external boards
 *   node tools/demo.mjs --check        # Generate/verify all 7 reports + print summary, then exit 0 (CI mode)
 *   node tools/demo.mjs --no-open      # Start workbench without auto-launching system browser
 *   node tools/demo.mjs --port 18765   # Prefer a specific localhost port (auto-fallback if busy)
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorkbenchServer } from '../src/workbench/server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = {
    refresh: false,
    checkOnly: false,
    noOpen: Boolean(process.env.CI),
    port: 18765
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--refresh') opts.refresh = true;
    else if (a === '--check' || a === '--no-server') opts.checkOnly = true;
    else if (a === '--no-open') opts.noOpen = true;
    else if (a === '--port' && argv[i + 1]) opts.port = Number(argv[++i]) || 18765;
    else if (a === '--help' || a === '-h') {
      console.log(`DDR-TunePro 一键离线交互演示\n
用法:
  node tools/demo.mjs                生成/检查 7 份离线报告并启动本地工作台
  node tools/demo.mjs --refresh      强制重新生成全部 4 套基准 + 3 块外部开源板报告
  node tools/demo.mjs --check        仅生成并校验 7 份报告后退出（适用于 CI）
  node tools/demo.mjs --no-open      启动工作台但不自动拉起浏览器
  node tools/demo.mjs --port 18765   指定首选端口（被占用时自动顺延）`);
      process.exit(0);
    }
  }
  return opts;
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(major) || major < 20) {
    console.error(`[环境错误] DDR-TunePro 需要 Node.js >= 20，当前为 v${process.versions.node}`);
    process.exit(1);
  }
}

const REQUIRED_BENCH_FILES = [
  'output/benchmarks/benchmark-summary.json',
  'output/benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html',
  'output/benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html',
  'output/benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html',
  'output/benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html'
];

const REQUIRED_EXTERNAL_FILES = [
  'output/orangecrab_audit.html',
  'output/antmicro_lpddr4_audit.html',
  'output/butterstick_r10_audit.html'
];

function allExist(relPaths) {
  return relPaths.every((p) => fs.existsSync(path.join(REPO_ROOT, p)));
}

function runNodeScript(relScript, args = []) {
  execFileSync(process.execPath, [path.join(REPO_ROOT, relScript), ...args], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: 180000
  });
}

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function pickAvailablePort(preferred) {
  for (let p = preferred; p < preferred + 15; p++) {
    if (await isPortFree(p)) return p;
  }
  return 0;
}

function openBrowserUrl(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // Non-fatal: user can open printed URL manually
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  checkNodeVersion();

  console.log('================================================================');
  console.log(' DDR-TunePro v1.2.1 · 一键离线交互演示（零外部依赖 / 无需 API Key）');
  console.log('================================================================');

  const needBench = opts.refresh || !allExist(REQUIRED_BENCH_FILES);
  const needExt = opts.refresh || !allExist(REQUIRED_EXTERNAL_FILES);

  if (needBench) {
    console.log('[1/2] 正在运行 4 套基准工程（物理时延分析 + C1 圆弧绕线 + 离线报告）...');
    runNodeScript('bin/ddr-tunepro.mjs', ['benchmark', '--all', '--overwrite']);
  } else {
    console.log('[1/2] 已检测到现成 4 套基准报告（如需强制重算请加 --refresh）');
  }

  if (needExt) {
    console.log('[2/2] 正在运行 3 块外部真实开源 DDR 硬件板分析报告...');
    runNodeScript('scripts/generate-external-reports.mjs', []);
  } else {
    console.log('[2/2] 已检测到现成 3 块外部开源板审计报告');
  }

  const missing = [...REQUIRED_BENCH_FILES, ...REQUIRED_EXTERNAL_FILES].filter(
    (p) => !fs.existsSync(path.join(REPO_ROOT, p))
  );
  if (missing.length > 0) {
    console.error('[失败] 以下离线报告未能生成：');
    for (const m of missing) console.error(`  - ${m}`);
    process.exit(2);
  }

  const summary = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'output/benchmarks/benchmark-summary.json'), 'utf8')
  );
  console.log('\n4 套内置基准工程实测摘要：');
  for (const row of summary) {
    const verdict = row.verdicts?.timingAfter || 'UNKNOWN';
    const nat = row.headlessVerify?.status || row.verdicts?.nativeVerify || 'SKIPPED';
    const metric =
      row.case === 'case2_ddr3_tbranch_termination'
        ? `T分支 ${row.tBranchAsymPs} ps, 过冲 ${row.overshootPct}`
        : row.case === 'case1_ddr3l_flyby_6layer'
          ? `字节组 ${row.byteLanePs} ps, 差分 ${row.intraPairPs} ps`
          : `字节组 ${row.byteLanePs} ps`;
    console.log(`  - ${row.case} (${row.profile}): ${metric} | 时序=${verdict} | 原生复验=${nat}`);
  }
  console.log('\n3 块外部真实开源 DDR 硬件板只读审计：');
  console.log('  - OrangeCrab r0.2.1 (6 层 DDR3L, CERN OHL v1.2): 50 网提取');
  console.log('  - Antmicro LPDDR4 Testbed (6 层 SO-DIMM, Apache-2.0): 35 网提取');
  console.log('  - ButterStick r1.0 (8 层双颗 DDR3L, CERN OHL-S v2): 55 网提取');

  console.log('\n单工程调优命令示例（输出至独立新目录，保留原工程不变）：');
  console.log('  node bin/ddr-tunepro.mjs tune examples/case3_lpddr4_crosslayer_trap --out ./output/case3-review');

  if (opts.checkOnly) {
    console.log('\n[PASS] 全部 7 份离线报告校验通过（--check 模式已退出）。');
    return;
  }

  const port = await pickAvailablePort(opts.port);
  const srv = createWorkbenchServer();
  srv.listen(port, '127.0.0.1', () => {
    const actualPort = srv.address().port;
    const url = `http://127.0.0.1:${actualPort}`;
    console.log(`\n交互式工作台已就绪：${url}`);
    console.log('包含：「交互演示（双屏传播动画）」「工程分析（7 块板 + 打开本地工程）」「验证中心（ngspice + 实板矩阵）」');
    console.log('按 Ctrl+C 停止本地工作台服务。');
    if (!opts.noOpen) {
      openBrowserUrl(url);
    }
  });
}

main().catch((err) => {
  console.error('[demo 启动失败]', err.message);
  process.exit(1);
});

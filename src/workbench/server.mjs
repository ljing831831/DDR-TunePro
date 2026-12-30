import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  CANONICAL_BENCHMARK_CASES,
  CANONICAL_BENCHMARK_META,
  classifyCaseNativeVerify,
  classifyFormatCheck,
  classifyTimingStatus,
  isNonNegInt,
  summarizeExternalBoardAudit,
  summarizeSuiteFormatCheck,
  summarizeSuiteNativeVerify
} from '../report/verification-status.mjs';
import { JEDEC_PROFILES, resolveJedecProfile } from '../ddr/jedec-profiles.mjs';
import { analyzeProjectFromPath } from '../index.mjs';
import { generateHtmlReport } from '../report/html-report.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const defaultOutputRoot = path.join(REPO_ROOT, 'output');
const defaultNgspiceJsonPath = path.join(REPO_ROOT, 'docs/validation/ngspice-crosscheck.json');
const defaultBenchmarkSummaryPath = path.join(REPO_ROOT, 'output/benchmarks/benchmark-summary.json');

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<rect width="32" height="32" rx="8" fill="#132637"/>' +
    '<path d="M5 12h7a4 4 0 1 1 8 0h7M5 20h22" stroke="#63edc5" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
  '</svg>';
const FAVICON_DATA_URI = 'data:image/svg+xml,' + encodeURIComponent(FAVICON_SVG);

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8'
};

function readJsonSafe(p) {
  try {
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function extractReportDataFromHtml(htmlPath) {
  try {
    if (!fs.existsSync(htmlPath)) return null;
    const html = fs.readFileSync(htmlPath, 'utf8');
    const m = html.match(/<script id="ddr-data" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return null;
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

const EXTERNAL_BOARD_DEFS = [
  {
    id: 'orangecrab',
    name: 'OrangeCrab r0.2.1',
    license: 'CERN OHL v1.2',
    specLabel: '6 层 DDR3L',
    auditPath: path.join(REPO_ROOT, 'examples/external_orangecrab_r021_ddr3l_repaired/REPAIR_AUDIT.json'),
    htmlFile: 'orangecrab_audit.html'
  },
  {
    id: 'lpddr4',
    name: 'Antmicro LPDDR4',
    license: 'Apache-2.0',
    specLabel: '6 层 SO-DIMM LPDDR4',
    auditPath: path.join(REPO_ROOT, 'examples/external_antmicro_lpddr4/REPAIR_AUDIT.json'),
    htmlFile: 'antmicro_lpddr4_audit.html'
  },
  {
    id: 'butterstick',
    name: 'ButterStick r1.0',
    license: 'CERN OHL-S v2',
    specLabel: '8 层双 DDR3L',
    auditPath: path.join(REPO_ROOT, 'examples/external_butterstick_r10_ddr3l/REPAIR_AUDIT.json'),
    htmlFile: 'butterstick_r10_audit.html'
  }
];

function sanitizeUserErrorMessage(err) {
  const raw = String(err?.message || err || '').trim();
  if (!raw) return '分析失败，请检查输入工程文件后重试。';
  if (/ddrtune_upload_|AppData[\\/]|\\Temp\\|\/tmp\//i.test(raw) || /No PCB DOCHEAD/i.test(raw)) {
    return '文件格式无效：未在所选文件中检测到有效的嘉立创 EDA PCB 数据。请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。';
  }
  if (/Could not locate any \.epcb2/i.test(raw)) {
    return '该目录或文件中未找到 .epcb2 单板文件。请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。';
  }
  if (/ENOENT|no such file or directory/i.test(raw)) {
    return '指定的本地路径不存在，请检查目录或文件路径是否正确。';
  }
  if (/EISDIR/i.test(raw)) {
    return '所选路径为目录，请确保目录内包含 pcb/*.epcb2 文件。';
  }
  if (/Unexpected token|JSON/i.test(raw)) {
    return '请求或工程清单格式无效，请检查文件完整性后重试。';
  }
  if (/[\u4e00-\u9fa5]/.test(raw) && !/[A-Za-z]:\\/.test(raw) && !raw.includes('\n')) {
    return raw;
  }
  return '工程解析失败，请确认输入为有效的嘉立创 EDA 专业版工程目录或 .epcb2 文件。';
}

function parseArrowAfterPs(str) {
  if (typeof str === 'number' && Number.isFinite(str)) return str;
  if (typeof str !== 'string') return null;
  const parts = str.split('->');
  const raw = (parts.length > 1 ? parts[parts.length - 1] : parts[0]).replace(/ps/gi, '').trim();
  if (!raw || raw === '—' || raw === 'N/A') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function resolveDetailJsonPath(reportHtml, summaryPath) {
  if (!reportHtml || typeof reportHtml !== 'string') return null;
  const relDir = path.dirname(reportHtml);
  if (path.isAbsolute(reportHtml)) {
    return path.join(relDir, 'ddr-tunepro-report.json');
  }
  const bySummary = path.resolve(path.dirname(summaryPath), relDir, 'ddr-tunepro-report.json');
  if (fs.existsSync(bySummary)) return bySummary;
  return path.resolve(relDir, 'ddr-tunepro-report.json');
}

function checkSameBatch(summaryGeneratedAt, detailGeneratedAt, hasDetail = false) {
  if (!hasDetail) return { sameBatch: true, batchMismatch: false, missingTimestamp: false };
  if (!summaryGeneratedAt || !detailGeneratedAt) {
    return { sameBatch: false, batchMismatch: false, missingTimestamp: true };
  }
  const t1 = Date.parse(summaryGeneratedAt);
  const t2 = Date.parse(detailGeneratedAt);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) {
    const mismatch = String(summaryGeneratedAt) !== String(detailGeneratedAt);
    return { sameBatch: !mismatch, batchMismatch: mismatch, missingTimestamp: false };
  }
  const mismatch = Math.abs(t1 - t2) > 5000;
  return { sameBatch: !mismatch, batchMismatch: mismatch, missingTimestamp: false };
}

function checkDetailIdentity(caseId, row, reportJsonRaw) {
  const meta = CANONICAL_BENCHMARK_META[caseId] || null;
  const reasons = [];
  if (typeof row?.reportHtml === 'string') {
    for (const otherId of CANONICAL_BENCHMARK_CASES) {
      if (otherId !== caseId && row.reportHtml.includes(otherId)) {
        reasons.push(`reportHtml 路径指向其他案例（${otherId}）`);
        break;
      }
    }
  }
  if (reportJsonRaw && typeof reportJsonRaw === 'object') {
    if (meta?.projectName && reportJsonRaw.projectName && reportJsonRaw.projectName !== meta.projectName) {
      reasons.push(`工程名不匹配（预期 ${meta.projectName}，明细为 ${reportJsonRaw.projectName}）`);
    }
    if (meta?.profile && reportJsonRaw.profile && reportJsonRaw.profile !== meta.profile) {
      reasons.push(`标准不匹配（预期 ${meta.profile}，明细为 ${reportJsonRaw.profile}）`);
    }
    if (row?.profile && reportJsonRaw.profile && row.profile !== reportJsonRaw.profile) {
      reasons.push(`摘要与明细标准不一致（${row.profile} vs ${reportJsonRaw.profile}）`);
    }
  }
  return {
    mismatch: reasons.length > 0,
    reason: reasons.length > 0 ? `明细归属冲突：${reasons.join('；')}，请重新生成` : null
  };
}

function checkSubTimestamp(rowTs, detailTs, batchTs, label) {
  if (rowTs && detailTs) {
    const t1 = Date.parse(rowTs);
    const t2 = Date.parse(detailTs);
    const diff = Number.isFinite(t1) && Number.isFinite(t2) ? Math.abs(t1 - t2) > 5000 : String(rowTs) !== String(detailTs);
    if (diff) {
      return {
        conflict: true,
        reason: `${label}时间戳与同批次明细不一致（摘要 ${rowTs} vs 明细 ${detailTs}），请重新验证`
      };
    }
  }
  if (rowTs && batchTs) {
    const tSub = Date.parse(rowTs);
    const tBatch = Date.parse(batchTs);
    if (Number.isFinite(tSub) && Number.isFinite(tBatch) && Math.abs(tSub - tBatch) > 600000) {
      return {
        conflict: true,
        reason: `${label}时间戳（${rowTs}）与同批次生成时间（${batchTs}）偏差过大，请重新验证`
      };
    }
  }
  return { conflict: false, reason: null };
}

function buildApplicableMetrics(profileName, reportJson, row) {
  const prof = profileName && JEDEC_PROFILES[profileName] ? JEDEC_PROFILES[profileName] : null;
  const bud = prof?.budgetsPs || {};
  const after = reportJson?.after || null;
  const metrics = [];
  const metricConflicts = [];
  let hasMeasuredEvidence = false;

  const specs = [
    { name: '字节组 DQ↔DQS', rowKey: 'byteLanePs', afterKey: 'byteLaneWorstSkewPs', limit: bud.byteLaneDqToDqsMaxPs ?? null, forceIfCount: (after?.byteLaneCount ?? 0) > 0 },
    { name: '差分对内偏斜', rowKey: 'intraPairPs', afterKey: 'intraPairWorstSkewPs', limit: bud.intraPairMaxPs ?? null, forceIfCount: false },
    { name: '地址相对 CK', rowKey: 'addrCmdPs', afterKey: 'addrCmdWorstSkewPs', limit: bud.addrCmdToCkMaxPs ?? null, forceIfCount: false },
    { name: 'T 分支两臂时差', rowKey: 'tBranchAsymPs', afterKey: 'tBranchWorstAsymPs', limit: bud.tBranchAsymMaxPs ?? null, forceIfCount: false }
  ];

  for (const sp of specs) {
    const rowVal = parseArrowAfterPs(row?.[sp.rowKey]);
    const detailVal = typeof after?.[sp.afterKey] === 'number' && Number.isFinite(after[sp.afterKey]) ? after[sp.afterKey] : null;
    if (rowVal !== null || detailVal !== null) hasMeasuredEvidence = true;
    if (rowVal !== null && detailVal !== null && Math.abs(rowVal - detailVal) > 0.05) {
      metricConflicts.push({ name: sp.name, summaryPs: rowVal, detailPs: detailVal });
    }
    const worstVal =
      rowVal !== null && detailVal !== null
        ? Math.max(rowVal, detailVal)
        : detailVal !== null
          ? detailVal
          : rowVal;
    if (worstVal !== null && (sp.forceIfCount || worstVal > 0)) {
      metrics.push({ name: sp.name, actualPs: worstVal, limitPs: sp.limit });
    }
  }
  if ((after?.ddrNetCount ?? 0) > 0 || (after?.evaluatedCheckGroups ?? 0) > 0) {
    hasMeasuredEvidence = true;
  }

  return { metrics, metricConflicts, hasMeasuredEvidence, hasKnownProfile: Boolean(prof) };
}

const FORMAT_SEVERITY = { INVALID: 5, FAILED: 4, INCOMPLETE: 3, NOT_RUN: 2, PASSED: 1 };
const NATIVE_SEVERITY = { INVALID: 6, FAILED: 5, INCOMPLETE: 4, UNAVAILABLE: 3, NOT_RUN: 2, PASSED: 1 };

function pickStricterClassification(primary, secondary, severityMap) {
  if (!secondary) return primary;
  if (!primary) return secondary;
  return (severityMap[secondary.state] || 0) > (severityMap[primary.state] || 0) ? secondary : primary;
}

export function buildDemoPayload({ outputRoot = defaultOutputRoot, summaryPath = defaultBenchmarkSummaryPath } = {}) {
  const htmlPath = path.join(
    outputRoot,
    'benchmarks',
    'case3_lpddr4_crosslayer_trap_tuned',
    'ddr-tunepro-report.html'
  );
  const d = extractReportDataFromHtml(htmlPath);
  if (!d || !d.spotlight || !d.spotlight.beforePaths || !d.spotlight.afterPaths) {
    return { available: false };
  }
  const trap = d.crossLayerTrap || {};
  const fastNet = d.nets.find((n) => n.netName === trap.fastNet) || d.nets[0];
  const slowNet = d.nets.find((n) => n.netName === trap.slowNet) || d.nets[d.nets.length - 1];
  const budgetPs = d.meta?.profile?.budgetsPs?.byteLaneDqToDqsMaxPs ?? 10;
  const afterSkewPs = trap.afterSkewPs ?? d.afterSummary.byteLaneWorstSkewPs;
  const timingAfter = d.verdicts?.timingAfter || d.afterSummary?.status || 'UNKNOWN';
  let timingClassified =
    d.timingClassified ||
    classifyTimingStatus(
      { status: timingAfter },
      {
        detailStatus: d.afterSummary?.status || null,
        actualPs: afterSkewPs,
        limitPs: budgetPs,
        splitCrossingNetCount: d.afterSummary?.splitCrossingNetCount ?? 0,
        errorCount: d.afterSummary?.errorCount ?? 0,
        disconnectedNetCount: d.afterSummary?.disconnectedNetCount ?? 0
      }
    );
  let formatClassified = d.formatClassified || classifyFormatCheck(d.formatCheck);
  let nativeClassified =
    d.nativeClassified || classifyCaseNativeVerify(d.headlessVerify, d.verdicts?.nativeVerify || 'SKIPPED');

  // Keep Calculation Basis dialog strictly synchronized with live benchmark summary when available
  const live = buildLiveStatusPayload({ summaryPath, outputRoot });
  const liveCase3 = live?.byCase?.case3_lpddr4_crosslayer_trap;
  if (liveCase3) {
    timingClassified = liveCase3.timing;
    formatClassified = liveCase3.format;
    nativeClassified = liveCase3.native;
  }

  return {
    available: true,
    caseId: 'case3',
    projectName: d.meta.projectName,
    profileName: d.meta.profile.name,
    layerCount: (d.meta.stackup?.layers || []).length,
    budgetPs,
    beforeSkewPs: trap.beforeSkewPs ?? d.beforeSummary.byteLaneWorstSkewPs,
    afterSkewPs,
    fastNetName: fastNet?.netName || 'DQ0',
    slowNetName: slowNet?.netName || 'DM0',
    fastAddedPlanarMm: trap.fastAddedPlanarMm ?? 0,
    planarSampleMm: trap.planarSampleMm ?? fastNet?.beforePlanarMm ?? 0,
    spotlight: d.spotlight,
    timingClassified,
    formatClassified,
    nativeClassified,
    timingAfter: timingClassified.state,
    pairRows: [
      fastNet
        ? {
            label: `${fastNet.netName} 优化前`,
            planarMm: fastNet.beforePlanarMm,
            delayPs: fastNet.beforePs,
            viaCount: fastNet.viaCount
          }
        : null,
      fastNet
        ? {
            label: `${fastNet.netName} 优化后`,
            planarMm: fastNet.afterPlanarMm,
            delayPs: fastNet.afterPs,
            viaCount: fastNet.viaCount
          }
        : null,
      slowNet
        ? {
            label: `${slowNet.netName} 前后相同`,
            planarMm: slowNet.afterPlanarMm,
            delayPs: slowNet.afterPs,
            viaCount: slowNet.viaCount
          }
        : null
    ].filter(Boolean)
  };
}

export function buildLiveStatusPayload({
  summaryPath = defaultBenchmarkSummaryPath,
  ngPath = defaultNgspiceJsonPath,
  outputRoot = defaultOutputRoot
} = {}) {
  const benchmarksRaw = readJsonSafe(summaryPath);
  const benchmarks = Array.isArray(benchmarksRaw) ? benchmarksRaw : [];
  const ng = readJsonSafe(ngPath);
  const canonicalSet = new Set(CANONICAL_BENCHMARK_CASES);

  const byCase = {};
  const seenCounts = new Map();
  const duplicateCaseIds = [];
  const unknownCaseIds = [];
  let latestGeneratedAt = null;
  let case3FlightSkewPs = null;

  for (const row of benchmarks) {
    if (!row || typeof row !== 'object') {
      unknownCaseIds.push('(invalid-row)');
      continue;
    }
    const caseId = typeof row.case === 'string' && row.case.trim() ? row.case.trim() : null;
    if (!caseId) {
      unknownCaseIds.push('(missing-case-id)');
      continue;
    }
    const prevCount = seenCounts.get(caseId) || 0;
    seenCounts.set(caseId, prevCount + 1);
    if (!canonicalSet.has(caseId)) {
      if (!unknownCaseIds.includes(caseId)) unknownCaseIds.push(caseId);
      continue;
    }
    if (prevCount >= 1) {
      if (!duplicateCaseIds.includes(caseId)) duplicateCaseIds.push(caseId);
      if (byCase[caseId]) byCase[caseId].duplicate = true;
      continue;
    }

    const reportJsonPath = resolveDetailJsonPath(row.reportHtml, summaryPath);
    const reportJsonRaw = reportJsonPath ? readJsonSafe(reportJsonPath) : null;
    const identity = checkDetailIdentity(caseId, row, reportJsonRaw);
    const batch = checkSameBatch(row.generatedAt || null, reportJsonRaw?.generatedAt || null, Boolean(reportJsonRaw));
    const linkBroken = identity.mismatch || batch.batchMismatch || batch.missingTimestamp;
    // NEVER stitch mismatched, unverified-timestamp, or stale detail reports!
    const reportJson = linkBroken ? null : reportJsonRaw;

    const genAt = row.generatedAt || reportJson?.generatedAt || null;
    if (genAt && (!latestGeneratedAt || genAt > latestGeneratedAt)) latestGeneratedAt = genAt;

    const brokenLabel = identity.mismatch ? '明细归属冲突' : batch.missingTimestamp ? '批次时间缺失' : '批次不匹配';
    const brokenShort = identity.mismatch ? '归属冲突' : batch.missingTimestamp ? '批次缺失' : '批次冲突';
    const brokenReason = identity.mismatch
      ? identity.reason
      : batch.missingTimestamp
        ? '摘要或明细缺少 generatedAt 时间戳，无法确认属于同一批次，请重新验证'
        : '汇总记录与明细生成时间不一致，禁止跨批次拼接，请重新验证';

    const hasOwnFormat = Object.prototype.hasOwnProperty.call(row, 'formatCheck') && row.formatCheck !== undefined;
    const rowFormatCls = hasOwnFormat ? classifyFormatCheck(row.formatCheck) : null;
    const detailFormatCls = reportJson && Object.prototype.hasOwnProperty.call(reportJson, 'formatCheck')
      ? classifyFormatCheck(reportJson.formatCheck)
      : null;
    const fmtTsCheck = checkSubTimestamp(
      row.formatCheck?.checkedAt || null,
      reportJson?.formatCheck?.checkedAt || null,
      genAt,
      '格式检查'
    );
    const fCls = linkBroken
      ? {
          state: 'INVALID',
          tone: 'err',
          label: brokenLabel,
          shortLabel: brokenShort,
          errorCount: null,
          warningCount: null,
          checkedAt: null,
          reason: brokenReason
        }
      : fmtTsCheck.conflict
        ? {
            state: 'INVALID',
            tone: 'err',
            label: '校验时间冲突',
            shortLabel: '时间冲突',
            errorCount: null,
            warningCount: null,
            checkedAt: row.formatCheck?.checkedAt || null,
            reason: fmtTsCheck.reason
          }
        : hasOwnFormat
          ? pickStricterClassification(rowFormatCls, detailFormatCls, FORMAT_SEVERITY)
          : detailFormatCls || classifyFormatCheck(null);

    const hasOwnNative = Object.prototype.hasOwnProperty.call(row, 'headlessVerify') && row.headlessVerify !== undefined;
    const rowNativeFallback = row.verdicts?.nativeVerify || (hasOwnNative ? undefined : 'SKIPPED');
    const rowNativeCls = hasOwnNative
      ? classifyCaseNativeVerify(row.headlessVerify, rowNativeFallback)
      : row.verdicts?.nativeVerify
        ? classifyCaseNativeVerify(null, row.verdicts.nativeVerify)
        : null;
    const detailNativeCls = reportJson && (reportJson.headlessVerify !== undefined || reportJson.verdicts?.nativeVerify)
      ? classifyCaseNativeVerify(reportJson.headlessVerify ?? null, reportJson.verdicts?.nativeVerify || 'SKIPPED')
      : null;
    const natTsCheck = checkSubTimestamp(
      row.headlessVerify?.verifiedAt || null,
      reportJson?.headlessVerify?.verifiedAt || null,
      genAt,
      '原生复验'
    );
    const nc = linkBroken
      ? {
          state: 'INVALID',
          tone: 'err',
          label: brokenLabel,
          shortLabel: brokenShort,
          rawStatus: identity.mismatch ? 'IDENTITY_MISMATCH' : batch.missingTimestamp ? 'MISSING_TIMESTAMP' : 'BATCH_MISMATCH',
          drcState: null,
          drcCount: null,
          ratlineCount: null,
          pourCount: null,
          rebuiltPouredCount: null,
          verifiedAt: null,
          reason: brokenReason
        }
      : natTsCheck.conflict
        ? {
            state: 'INVALID',
            tone: 'err',
            label: '复验时间冲突',
            shortLabel: '时间冲突',
            rawStatus: 'STALE_VERIFIED_AT',
            drcState: row.headlessVerify?.drcState ?? null,
            drcCount: null,
            ratlineCount: null,
            pourCount: null,
            rebuiltPouredCount: null,
            verifiedAt: row.headlessVerify?.verifiedAt || null,
            reason: natTsCheck.reason
          }
        : rowNativeCls
          ? pickStricterClassification(rowNativeCls, detailNativeCls, NATIVE_SEVERITY)
          : detailNativeCls || classifyCaseNativeVerify(null, 'SKIPPED');

    const profileName = row.profile || reportJson?.profile || '';
    const { metrics, metricConflicts, hasMeasuredEvidence, hasKnownProfile } = buildApplicableMetrics(profileName, reportJson, row);
    const rawTiming =
      row.verdicts?.timingAfter ??
      reportJson?.verdicts?.timingAfter ??
      reportJson?.after?.status ??
      null;
    const detailVerdictStatus = reportJson?.verdicts?.timingAfter ?? null;
    const detailAfterStatus = reportJson?.after?.status ?? null;
    const splitNets = isNonNegInt(reportJson?.after?.splitCrossingNetCount)
      ? reportJson.after.splitCrossingNetCount
      : isNonNegInt(row.splitNets)
        ? row.splitNets
        : 0;
    const errCount = isNonNegInt(reportJson?.after?.errorCount) ? reportJson.after.errorCount : 0;
    const discNets = isNonNegInt(reportJson?.after?.disconnectedNetCount) ? reportJson.after.disconnectedNetCount : 0;

    const tc = classifyTimingStatus(
      { status: rawTiming },
      {
        identityMismatch: identity.mismatch,
        missingTimestamp: batch.missingTimestamp,
        batchMismatch: batch.batchMismatch,
        detailVerdictStatus,
        detailAfterStatus,
        metrics,
        metricConflicts,
        requireEvidence: true,
        hasProfile: hasKnownProfile,
        hasDetail: Boolean(reportJson),
        hasMeasuredEvidence,
        splitCrossingNetCount: splitNets,
        errorCount: errCount,
        disconnectedNetCount: discNets,
        reason: identity.mismatch
          ? identity.reason
          : row.inconclusiveReason || reportJson?.after?.inconclusiveReason || null
      }
    );

    if (caseId === 'case3_lpddr4_crosslayer_trap' && reportJson) {
      case3FlightSkewPs = reportJson?.before?.byteLaneWorstSkewPs ?? null;
    }

    const afterSummary = reportJson?.after || null;
    byCase[caseId] = {
      caseId,
      duplicate: false,
      source: reportJson ? 'summary+detail' : 'summary-only',
      generatedAt: genAt,
      profile: profileName,
      timingAfter: tc.state,
      timing: { ...tc, source: reportJson ? 'summary+detail' : 'summary-only', generatedAt: genAt },
      formatOk:
        fCls.state === 'PASSED'
          ? true
          : fCls.state === 'FAILED' || fCls.state === 'INVALID'
            ? false
            : null,
      formatCheck: hasOwnFormat ? row.formatCheck : reportJson?.formatCheck ?? null,
      format: { ...fCls, source: hasOwnFormat ? 'summary' : 'detail', generatedAt: fCls.checkedAt || genAt },
      formatCheckedAt: fCls.checkedAt,
      native: { ...nc, source: hasOwnNative ? 'summary' : 'detail', generatedAt: nc.verifiedAt || genAt },
      afterSummary: afterSummary
        ? {
            byteLaneWorstSkewPs: afterSummary.byteLaneWorstSkewPs,
            addrCmdWorstSkewPs: afterSummary.addrCmdWorstSkewPs,
            tBranchWorstAsymPs: afterSummary.tBranchWorstAsymPs,
            splitCrossingNetCount: afterSummary.splitCrossingNetCount
          }
        : null
    };
  }

  const missingCaseIds = CANONICAL_BENCHMARK_CASES.filter((id) => !byCase[id]);
  const formatList = CANONICAL_BENCHMARK_CASES.map((id) =>
    byCase[id] ? byCase[id].format : classifyFormatCheck(null)
  );
  const nativeList = CANONICAL_BENCHMARK_CASES.map((id) =>
    byCase[id] ? byCase[id].native : classifyCaseNativeVerify(null, 'SKIPPED')
  );

  let formatChecked = 0;
  let formatPassed = 0;
  for (const f of formatList) {
    if (f.state !== 'NOT_RUN') {
      formatChecked++;
      if (f.state === 'PASSED') formatPassed++;
    }
  }

  const suiteMeta = {
    expectedCount: CANONICAL_BENCHMARK_CASES.length,
    duplicateCaseIds,
    unknownCaseIds,
    missingCaseIds
  };
  const formatSummary = summarizeSuiteFormatCheck(formatList, suiteMeta);
  const nativeSummary = summarizeSuiteNativeVerify(nativeList, suiteMeta);

  const integrityReasons = [];
  if (duplicateCaseIds.length > 0) integrityReasons.push(`重复案例：${duplicateCaseIds.join('、')}`);
  if (unknownCaseIds.length > 0) integrityReasons.push(`未知案例：${unknownCaseIds.join('、')}`);
  if (missingCaseIds.length > 0) integrityReasons.push(`缺失案例：${missingCaseIds.join('、')}`);
  const suiteIntegrity = {
    ok: duplicateCaseIds.length === 0 && unknownCaseIds.length === 0,
    expectedCaseIds: [...CANONICAL_BENCHMARK_CASES],
    presentCount: Object.keys(byCase).length,
    duplicateCaseIds,
    unknownCaseIds,
    missingCaseIds,
    reason: integrityReasons.length > 0 ? integrityReasons.join('；') : null
  };

  const externalBoards = EXTERNAL_BOARD_DEFS.map((def) => {
    const audit = readJsonSafe(def.auditPath);
    const auditSummary = summarizeExternalBoardAudit(audit);
    const repHtmlPath = path.join(outputRoot, def.htmlFile);
    const repData = extractReportDataFromHtml(repHtmlPath);
    const counts = auditSummary.counts;
    const traceCount = counts ? (counts.tracks || 0) + (counts.arcs || 0) : null;
    const ddrNetCount = repData?.afterSummary?.ddrNetCount ?? counts?.ddrNets ?? null;
    const disconnectedNetCount = repData?.afterSummary?.disconnectedNetCount ?? null;
    const layerCount = repData?.meta?.stackup?.layers?.length ?? null;
    const timing = repData
      ? repData.timingClassified || classifyTimingStatus({ status: repData.verdicts?.timingAfter || repData.afterSummary?.status })
      : null;

    return {
      id: def.id,
      name: def.name,
      license: def.license,
      specLabel: def.specLabel,
      layerCount,
      traceCount,
      ddrNetCount,
      disconnectedNetCount,
      reportGeneratedAt: repData?.meta?.generatedAt || null,
      auditUpdatedAt: auditSummary.repairedAt,
      timing,
      format: auditSummary.format,
      native: auditSummary.native
    };
  });

  return {
    toolVersion: 'v1.2.1',
    statusValid: Array.isArray(benchmarksRaw),
    expectedBenchmarks: CANONICAL_BENCHMARK_CASES.length,
    totalBenchmarks: Object.keys(byCase).length,
    suiteIntegrity,
    latestGeneratedAt,
    formatChecked,
    formatPassed,
    formatSummary,
    nativeSummary,
    case3FlightSkewPs,
    byCase,
    externalBoards,
    ngspice: ng
      ? {
          generatedAt: ng.generatedAt || null,
          scenarioCount: ng.scenarioCount || 0,
          tierAMaxDeltaT50Ps: ng.tierA_maxAbsDeltaT50Ps ?? null,
          spearmanRho: ng.terminationSweepTierB?.spearmanRankCorrelation ?? null
        }
      : null
  };
}

const indexHtml = `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
<title>DDR-TunePro · 高速 DDR 时延分析与布线优化</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f4f6f8;
    --surface: #ffffff;
    --surface-2: #f8fafc;
    --surface-3: #edf2f5;
    --border: #dfe5ec;
    --border-strong: #c8d3de;
    --text: #152536;
    --text-2: #4c5f72;
    --muted: #617184;
    --accent: #087f8c;
    --accent-soft: rgba(8, 127, 140, 0.10);
    --accent-hi: #0b6b76;
    --ok: #16835c;
    --ok-soft: rgba(22, 131, 92, 0.11);
    --warn: #b45309;
    --warn-soft: rgba(180, 83, 9, 0.11);
    --err: #c84040;
    --err-soft: rgba(200, 64, 64, 0.10);
    --stage-bg: #101f2d;
    --stage-line: #2f4354;
    --sig-a: #5ee6d2;
    --sig-b: #b1b8ff;
    --shadow-card: 0 10px 28px rgba(20, 38, 58, 0.06), 0 1px 3px rgba(20, 38, 58, 0.08);
    --sans: "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    --num: "Inter", "Segoe UI", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    --mono: "JetBrains Mono", "Cascadia Code", Consolas, "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  [data-theme="dark"] {
    color-scheme: dark;
    --bg: #0b1320;
    --surface: #111c2d;
    --surface-2: #162337;
    --surface-3: #0d1624;
    --border: rgba(148, 163, 184, 0.16);
    --border-strong: rgba(148, 163, 184, 0.28);
    --text: #eef3f8;
    --text-2: #c2cfde;
    --muted: #8a9bb0;
    --accent: #4dd8c9;
    --accent-soft: rgba(77, 216, 201, 0.14);
    --accent-hi: #6ee7da;
    --ok: #34d399;
    --ok-soft: rgba(52, 211, 153, 0.14);
    --warn: #f59e0b;
    --warn-soft: rgba(245, 158, 11, 0.15);
    --err: #f87171;
    --err-soft: rgba(248, 113, 113, 0.14);
    --stage-bg: #0a1420;
    --stage-line: #233547;
    --shadow-card: 0 12px 32px rgba(0, 0, 0, 0.35);
  }
  * { box-sizing: border-box; }
  html, body {
    height: 100%; margin: 0;
    background: var(--bg); color: var(--text);
    font-family: var(--sans); font-size: 15px; line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .num { font-family: var(--num); font-variant-numeric: tabular-nums; }
  .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
  .nw { white-space: nowrap; }
  .ico { width: 16px; height: 16px; flex-shrink: 0; display: inline-block; vertical-align: -2px; }

  /* Unified Single-Row Top Navigation (58px) */
  .app { display: flex; flex-direction: column; height: 100vh; width: 100vw; overflow: hidden; }
  .top-nav {
    height: 60px; min-height: 60px;
    background: var(--surface); border-bottom: 1px solid var(--border);
    padding: 0 24px; display: flex; align-items: center; justify-content: space-between; gap: 16px;
    z-index: 40;
  }
  .nav-left { display: flex; align-items: center; gap: 22px; min-width: 0; }
  .brand {
    display: flex; align-items: center; gap: 10px; cursor: pointer;
    background: none; border: 0; padding: 0; color: var(--text); font-family: inherit;
  }
  .brand strong { font-family: var(--num); font-size: 19px; font-weight: 700; letter-spacing: -0.025em; }
  .pillar-tabs { display: flex; align-items: center; gap: 4px; }
  .pillar-tab {
    appearance: none; -webkit-appearance: none; cursor: pointer;
    background: transparent; border: 0; border-radius: 8px;
    padding: 8px 14px; font: 500 14.5px var(--sans); color: var(--muted);
    transition: color .15s, background-color .15s; white-space: nowrap;
  }
  .pillar-tab:hover { color: var(--text); background: var(--surface-3); }
  .pillar-tab.active { color: var(--accent); background: var(--accent-soft); font-weight: 600; }

  .nav-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
  button.btn, a.btn {
    appearance: none; -webkit-appearance: none; cursor: pointer; text-decoration: none;
    background: var(--surface); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 8px; padding: 7px 14px; font: 500 14px/1.25 var(--sans);
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    transition: background-color .15s, border-color .15s, color .15s; white-space: nowrap;
  }
  button.btn:hover, a.btn:hover { background: var(--surface-3); border-color: var(--accent); color: var(--accent); }
  button.btn.primary {
    background: var(--accent); border-color: var(--accent); color: #ffffff;
  }
  [data-theme="dark"] button.btn.primary { color: #062126; font-weight: 600; }
  button.btn.primary:hover { background: var(--accent-hi); border-color: var(--accent-hi); color: #ffffff; }
  [data-theme="dark"] button.btn.primary:hover { color: #062126; }
  button.btn.ghost { border-color: transparent; background: transparent; color: var(--text-2); }
  button.btn.ghost:hover { background: var(--surface-3); color: var(--text); }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2.5px solid var(--accent); outline-offset: 1px; }

  /* Workspace Views */
  .view { display: none; flex: 1; min-height: 0; overflow: hidden; }
  .view.active { display: flex; }

  /* =========================================================
     PILLAR 1: INTERACTIVE DEMO (Minimalist Flagship Showcase)
     ========================================================= */
  .demo-view {
    flex-direction: column; overflow-y: auto; overflow-x: clip;
  }
  .demo-wrap {
    width: min(1140px, 92%); margin: 0 auto;
    padding: clamp(22px, 4vh, 46px) 0 28px;
  }
  .demo-head { margin-bottom: clamp(18px, 3vh, 28px); }
  .demo-head h1 {
    margin: 0; font-size: clamp(28px, 3.1vw, 40px); font-weight: 700;
    letter-spacing: -0.028em; line-height: 1.26; color: var(--text);
  }
  .demo-head p {
    margin: 10px 0 0; font-size: 16.5px; color: var(--text-2); line-height: 1.55; max-width: 760px;
  }

  .demo-card {
    border-radius: 16px; overflow: hidden; background: var(--surface);
    box-shadow: var(--shadow-card); border: 1px solid var(--border);
  }
  .demo-pair {
    display: grid; grid-template-columns: 1fr 1fr;
    background: var(--stage-bg); color: #ffffff;
  }
  .demo-pane { padding: 24px 28px 10px; min-width: 0; }
  .demo-pane + .demo-pane { border-left: 1px solid var(--stage-line); }
  .pane-top { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .pane-label { font-size: 14.5px; color: #bdcbd8; font-weight: 500; }
  .pane-metric {
    font-family: var(--num); font-variant-numeric: tabular-nums;
    font-size: clamp(32px, 3.2vw, 42px); font-weight: 600; letter-spacing: -0.03em; line-height: 1.24;
    margin-top: 2px;
  }
  .pane-metric .u { font-size: 18px; font-weight: 500; letter-spacing: 0; margin-left: 4px; color: #bdcbd8; }
  .demo-pane.after .pane-metric { color: var(--sig-a); }
  .pane-tag {
    font-size: 14px; font-weight: 500; color: #8cf1d5; background: rgba(22, 131, 92, 0.28);
    padding: 4px 10px; border-radius: 6px; white-space: nowrap;
  }
  .pane-tag.err { color: #fecaca; background: rgba(200, 64, 64, 0.34); }
  .pane-tag.warn { color: #fde68a; background: rgba(180, 83, 9, 0.34); }
  .demo-pane.after.is-err .pane-metric { color: #f87171; }
  .demo-pane.after.is-warn .pane-metric { color: #fbbf24; }
  .demo-svg-box {
    margin-top: 8px;
    background-image: radial-gradient(rgba(148, 179, 204, 0.16) 1px, transparent 1px);
    background-size: 19px 19px;
  }
  .demo-svg-box svg { width: 100%; height: auto; display: block; overflow: visible; }

  .demo-bar {
    padding: 16px 26px; display: flex; align-items: center; gap: 18px;
    background: var(--surface); border-top: 1px solid var(--border);
  }
  .demo-play-btn {
    min-width: 96px; background: #15293b; color: #ffffff; border: 0;
    border-radius: 8px; padding: 10px 16px; font: 500 14.5px var(--sans);
    cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  }
  .demo-play-btn:hover { background: #223c54; }
  [data-theme="dark"] .demo-play-btn { background: var(--accent); color: #052025; font-weight: 600; }
  .demo-bar input[type="range"] {
    flex: 1; min-width: 0; accent-color: var(--accent); cursor: pointer; height: 6px;
  }
  .demo-time {
    font-family: var(--num); font-variant-numeric: tabular-nums;
    font-size: 15px; font-weight: 600; min-width: 86px; text-align: right; color: var(--text);
  }

  .demo-tip { margin: 12px 0 0; font-size: 14px; color: var(--muted); }
  .demo-foot {
    margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap;
  }
  .demo-narrate b { font-size: 16.5px; font-weight: 600; color: var(--text); display: block; }
  .demo-narrate span { font-size: 15px; color: var(--text-2); display: block; margin-top: 3px; }
  .demo-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

  /* Laptop Short-Viewport Optimization (1280x720 fits Hero + Both Panes + Play Bar above the fold!) */
  @media (min-width: 761px) and (max-height: 760px) {
    .top-nav { height: 54px; min-height: 54px; }
    .demo-wrap { padding: 16px 0 20px; }
    .demo-head { margin-bottom: 14px; }
    .demo-head h1 { font-size: 30px; }
    .demo-head p { font-size: 15.5px; margin-top: 6px; }
    .demo-pane { padding: 14px 22px 6px; }
    .pane-metric { font-size: 32px; }
    .demo-svg-box svg { max-height: 205px; }
    .demo-bar { padding: 12px 22px; }
    .demo-tip { margin-top: 9px; }
    .demo-foot { margin-top: 12px; padding-top: 12px; }
  }

  /* =========================================================
     PILLAR 2: ENGINEERING ANALYSIS (Clean Minimalist Workbench)
     ========================================================= */
  .eng-view { position: relative; }
  .sb-backdrop {
    display: none; position: fixed; inset: 0; background: rgba(12, 24, 38, 0.45);
    backdrop-filter: blur(2px); z-index: 35;
  }
  .sb-backdrop.open { display: block; }
  .eng-sidebar {
    width: 212px; min-width: 212px; background: var(--surface); border-right: 1px solid var(--border);
    display: flex; flex-direction: column; overflow-y: auto; padding: 12px 10px 20px;
    transition: margin-left .2s ease, transform .22s ease; z-index: 36;
  }
  .eng-sidebar.collapsed { margin-left: -212px; }
  .sb-group {
    font-size: 13px; font-weight: 600; color: var(--muted);
    padding: 12px 10px 6px;
  }
  .sb-group:first-child { padding-top: 4px; }
  .nav-item {
    width: 100%; text-align: left; cursor: pointer;
    background: transparent; border: 0; border-radius: 8px;
    padding: 8px 12px; margin-bottom: 2px; color: var(--text-2);
    font: 500 14.5px/1.35 var(--sans);
    transition: background-color .15s, color .15s; display: block;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .nav-item:hover { background: var(--surface-3); color: var(--text); }
  .nav-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }

  .eng-main { flex: 1; display: flex; flex-direction: column; min-width: 0; background: var(--bg); }
  .eng-ctx {
    height: 46px; min-height: 46px; background: var(--surface-2); border-bottom: 1px solid var(--border);
    padding: 0 16px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  }
  .eng-ctx-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .eng-ctx-title { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pill {
    font-size: 13px; font-weight: 500; padding: 3px 10px; border-radius: 999px;
    white-space: nowrap; flex-shrink: 0;
  }
  .pill.ok { background: var(--ok-soft); color: var(--ok); }
  .pill.warn { background: var(--warn-soft); color: var(--warn); }
  .pill.err { background: var(--err-soft); color: var(--err); }
  .pill.neutral { background: var(--surface-3); color: var(--muted); }
  .pill.accent { background: var(--accent-soft); color: var(--accent); }
  .eng-frame-wrap { flex: 1; min-height: 0; position: relative; }
  iframe.report-frame { width: 100%; height: 100%; border: 0; display: block; background: var(--bg); }

  /* =========================================================
     PILLAR 3: VERIFICATION CENTER (Trust & Evidence Hub)
     ========================================================= */
  .verify-view { flex-direction: column; overflow-y: auto; overflow-x: clip; }
  .verify-wrap { width: min(1140px, 92%); margin: 0 auto; padding: 28px 0 56px; }
  .v-head { margin-bottom: 20px; }
  .v-head h1 { margin: 0; font-size: 28px; font-weight: 700; letter-spacing: -0.02em; }
  .v-head p { margin: 8px 0 0; font-size: 15.5px; color: var(--text-2); }

  .v-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 20px; }
  .v-kpi {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px;
  }
  .v-kpi .k { font-size: 13.5px; color: var(--muted); font-weight: 500; }
  .v-kpi .v { font-family: var(--num); font-variant-numeric: tabular-nums; font-size: 24px; font-weight: 600; line-height: 1.3; margin: 6px 0 4px; word-break: keep-all; overflow-wrap: break-word; }
  .v-kpi .s { font-size: 13px; color: var(--muted); line-height: 1.45; }

  .v-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    padding: 20px 22px; margin-bottom: 18px;
  }
  .v-card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
  .v-card-title { font-size: 18px; font-weight: 600; }
  .seg { display: inline-flex; background: var(--surface-3); border: 1px solid var(--border); border-radius: 8px; padding: 3px; gap: 2px; }
  .seg button {
    appearance: none; -webkit-appearance: none; cursor: pointer; border: 0; background: transparent;
    color: var(--muted); font: 500 13.5px var(--sans); padding: 6px 12px; border-radius: 6px;
  }
  .seg button.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,0.08); font-weight: 600; }
  [data-theme="dark"] .seg button.active { background: var(--accent); color: #052025; }

  .tbl-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; }
  table.v-tbl { width: 100%; border-collapse: collapse; font-size: 14px; font-variant-numeric: tabular-nums; }
  table.v-tbl th {
    text-align: left; padding: 10px 14px; background: var(--surface-2); color: var(--muted);
    font-size: 13px; font-weight: 600; border-bottom: 1px solid var(--border); white-space: nowrap;
  }
  table.v-tbl td { padding: 11px 14px; border-bottom: 1px solid var(--border); white-space: nowrap; vertical-align: top; }
  .cell-reason { white-space: normal; max-width: 280px; font-size: 12px; line-height: 1.45; margin-top: 4px; color: var(--text-2); }
  .cell-reason.err { color: var(--err); }
  .cell-reason.warn { color: var(--warn); }
  table.v-tbl tbody tr:last-child td { border-bottom: 0; }
  table.v-tbl tbody tr:hover { background: var(--surface-2); }

  .trap-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 12px; }
  .trap-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
  .trap-box .lbl { font-size: 13.5px; color: var(--muted); }
  .trap-box .big { font-family: var(--num); font-variant-numeric: tabular-nums; font-size: 24px; font-weight: 600; margin-top: 4px; }
  .note-box {
    margin-top: 14px; padding: 12px 16px; border-radius: 10px;
    background: var(--surface-2); border-left: 3px solid var(--accent);
    font-size: 14px; color: var(--text-2); line-height: 1.65;
  }
  .sweep-svg-box { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 12px; margin-bottom: 14px; overflow-x: auto; }
  .sweep-svg-box svg { width: 100%; min-width: 520px; height: auto; display: block; }
  .scope-box {
    background: var(--warn-soft); border: 1px solid color-mix(in srgb, var(--warn) 32%, transparent);
    border-radius: 12px; padding: 14px 18px; font-size: 14px; color: var(--text-2); line-height: 1.65;
  }

  /* =========================================================
     MODALS & DIALOGS (Unified Esc Support + Minimalist Open)
     ========================================================= */
  dialog.clean-dlg {
    border: 1px solid var(--border-strong); background: var(--surface); color: var(--text);
    border-radius: 16px; padding: 26px; width: min(92vw, 560px);
    box-shadow: 0 24px 64px rgba(10, 22, 36, 0.35);
  }
  dialog.clean-dlg::backdrop { background: rgba(12, 28, 46, 0.52); backdrop-filter: blur(3px); }
  dialog.clean-dlg h2 { margin: 0; font-size: 20px; font-weight: 700; }
  .dlg-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 14px; }
  .dlg-sub { margin: 0 0 16px; font-size: 14.5px; color: var(--muted); }
  dialog.clean-dlg table { width: 100%; border-collapse: collapse; font-size: 14.5px; font-variant-numeric: tabular-nums; margin-bottom: 16px; }
  dialog.clean-dlg th, dialog.clean-dlg td { padding: 10px 4px; border-bottom: 1px solid var(--border); text-align: right; }
  dialog.clean-dlg th:first-child, dialog.clean-dlg td:first-child { text-align: left; }
  dialog.clean-dlg p { font-size: 14.5px; color: var(--text-2); margin: 8px 0 0; line-height: 1.6; }

  .drop-zone {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
    padding: 26px 18px; border: 1.5px dashed var(--border-strong); border-radius: 12px;
    background: var(--surface-2); cursor: pointer; text-align: center; transition: border-color .15s, background-color .15s;
  }
  .drop-zone:hover, .drop-zone.over { border-color: var(--accent); background: var(--accent-soft); }
  .drop-zone strong { font-size: 15.5px; color: var(--text); }
  .drop-zone span { font-size: 13.5px; color: var(--muted); }
  .or-row { margin: 14px 0 8px; font-size: 13.5px; color: var(--muted); }
  .txt-input, .sel-input {
    width: 100%; background: var(--surface-2); color: var(--text); border: 1px solid var(--border-strong);
    border-radius: 8px; padding: 9px 12px; font-size: 14px; font-family: var(--mono); outline: none;
  }
  .txt-input:focus, .sel-input:focus { border-color: var(--accent); }
  details.adv-opt { margin-top: 14px; }
  details.adv-opt summary {
    cursor: pointer; font-size: 14px; font-weight: 500; color: var(--text-2); user-select: none;
  }
  .adv-body { margin-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .adv-field label { display: block; font-size: 13px; color: var(--muted); margin-bottom: 5px; }
  .dlg-foot {
    margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  }
  .dlg-note { font-size: 13.5px; color: var(--muted); }
  .dlg-msg { margin-top: 10px; font-size: 13.5px; min-height: 20px; }
  .dlg-msg.err { color: var(--err); }

  /* Mobile Responsive Breakpoints (390x844 Dual Stacked First-Screen!) */
  @media (max-width: 900px) {
    .eng-sidebar {
      position: fixed; left: 0; top: 60px; bottom: 0;
      margin-left: 0 !important; transform: translateX(-100%);
      box-shadow: 12px 0 32px rgba(0, 0, 0, 0.25);
    }
    .eng-sidebar.mobile-open { transform: translateX(0); }
    .v-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 760px) {
    .top-nav {
      height: auto; min-height: 0; padding: 8px 12px 6px;
      flex-wrap: wrap; gap: 6px 8px;
    }
    .nav-left { display: contents; }
    .brand { order: 1; }
    .nav-right { order: 2; gap: 6px; }
    .pillar-tabs {
      order: 3; width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
      padding-top: 6px; border-top: 1px solid var(--border);
    }
    .brand strong { font-size: 16.5px; }
    .pillar-tab { padding: 6px 4px; font-size: 13.5px; text-align: center; }
    button.btn, a.btn { padding: 6px 10px; font-size: 13px; }
    .mob-hide { display: none !important; }
    .demo-wrap { width: 93%; padding: 12px 0 20px; }
    .demo-head { margin-bottom: 10px; }
    .demo-head h1 { font-size: 23px; line-height: 1.25; }
    .demo-head p { font-size: 14px; margin-top: 5px; }
    .demo-pair { grid-template-columns: 1fr; }
    .demo-pane { padding: 10px 15px 4px; }
    .demo-pane + .demo-pane { border-left: 0; border-top: 1px solid var(--stage-line); }
    .pane-label, .pane-tag { font-size: 13px; }
    .pane-metric { font-size: 25px; }
    .pane-metric .u { font-size: 14px; }
    .demo-svg-box { margin-top: 2px; }
    .demo-svg-box svg { max-height: 132px; }
    .demo-bar { padding: 11px 14px; gap: 10px; }
    .demo-play-btn { min-width: 78px; padding: 8px 12px; font-size: 13.5px; }
    .demo-time { min-width: 70px; font-size: 13.5px; }
    .demo-tip { font-size: 13px; margin-top: 8px; }
    .demo-foot { margin-top: 10px; padding-top: 10px; }
    .eng-sidebar { top: 88px; }
    .v-kpis { grid-template-columns: 1fr; }
    .adv-body { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="app">
  <!-- Single Clean Top Navigation Bar -->
  <header class="top-nav">
    <div class="nav-left">
      <button class="brand" id="btn-home" aria-label="返回交互演示">
        <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="8" fill="#132637"/>
          <path d="M5 12h7a4 4 0 1 1 8 0h7M5 20h22" stroke="#63edc5" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        </svg>
        <strong>DDR-TunePro</strong>
      </button>
      <nav class="pillar-tabs" aria-label="主导航">
        <button class="pillar-tab active" data-pillar="demo">交互演示</button>
        <button class="pillar-tab" data-pillar="analysis">工程分析</button>
        <button class="pillar-tab" data-pillar="verify">验证中心</button>
      </nav>
    </div>
    <div class="nav-right">
      <button class="btn" id="btn-open-proj">打开工程</button>
      <button class="btn ghost" id="btn-theme" title="切换浅色或深色界面">深色</button>
    </div>
  </header>

  <!-- PILLAR 1: INTERACTIVE DEMO (Minimalist Flagship Entry) -->
  <main class="view demo-view active" id="view-demo">
    <div class="demo-wrap">
      <section class="demo-head">
        <h1 id="demo-h1">走线等长，信号为何先后到达？</h1>
        <p id="demo-sub">正在载入模型计算结果...</p>
      </section>

      <div class="demo-card">
        <div class="demo-pair">
          <section class="demo-pane before">
            <div class="pane-label">优化前 · 到达时差</div>
            <div class="pane-metric" id="demo-before-val">— <span class="u">ps</span></div>
            <div class="demo-svg-box" id="demo-svg-before"></div>
          </section>
          <section class="demo-pane after">
            <div class="pane-label">优化后 · 到达时差</div>
            <div class="pane-top">
              <div class="pane-metric" id="demo-after-val">— <span class="u">ps</span></div>
              <span class="pane-tag" id="demo-budget-tag">符合限值</span>
            </div>
            <div class="demo-svg-box" id="demo-svg-after"></div>
          </section>
        </div>
        <div class="demo-bar">
          <button class="demo-play-btn" id="demo-play">▶ 播放</button>
          <input type="range" id="demo-slider" aria-label="传播时间" min="0" max="320.08" step="0.01" value="0" />
          <output class="demo-time" id="demo-time">0.00 ps</output>
        </div>
      </div>

      <div class="demo-tip">慢速演示 · 路径间距已缩放，时钟按计算飞行时间同步推进</div>

      <div class="demo-foot">
        <div class="demo-narrate">
          <b id="demo-what">正在准备信号传播演示</b>
          <span id="demo-more"></span>
        </div>
        <div class="demo-actions">
          <button class="btn" id="btn-demo-basis">查看计算依据</button>
          <button class="btn primary" id="btn-enter-eng">进入工程分析</button>
        </div>
      </div>
    </div>
  </main>

  <!-- PILLAR 2: ENGINEERING ANALYSIS WORKBENCH -->
  <section class="view eng-view" id="view-analysis">
    <div class="sb-backdrop" id="sb-backdrop"></div>
    <aside class="eng-sidebar" id="eng-sidebar" aria-label="工程目录">
      <div class="sb-group">示例</div>
      <button class="nav-item active" data-id="case3">等长不同步</button>
      <button class="nav-item" data-id="case2">T 型分支优化</button>
      <button class="nav-item" data-id="case1">多组时序优化</button>
      <button class="nav-item" data-id="case4">布线冲突</button>

      <div class="sb-group">开源硬件</div>
      <button class="nav-item" data-id="orangecrab">OrangeCrab</button>
      <button class="nav-item" data-id="lpddr4">Antmicro</button>
      <button class="nav-item" data-id="butterstick">ButterStick</button>

      <div id="live-nav-section" style="display:none">
        <div class="sb-group">已打开工程</div>
        <div id="live-nav-list"></div>
      </div>
    </aside>

    <div class="eng-main">
      <div class="eng-ctx">
        <div class="eng-ctx-left">
          <button class="btn ghost" id="btn-toggle-sb" aria-label="展开或收起目录" style="padding:5px 8px">
            <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <div class="eng-ctx-title" id="eng-title">等长不同步</div>
          <span class="pill ok" id="eng-pill-timing">时序计算通过</span>
          <span class="pill neutral mob-hide" id="eng-pill-native">EDA 复验待执行</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
          <button class="btn ghost mob-hide" id="btn-tune-guide" style="padding:5px 10px">调优命令</button>
          <a class="btn ghost" id="btn-open-raw" href="/benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html" target="_blank" style="padding:5px 10px">独立页面 ↗</a>
        </div>
      </div>
      <div class="eng-frame-wrap">
        <iframe class="report-frame" id="report-frame" src=""></iframe>
      </div>
    </div>
  </section>

  <!-- PILLAR 3: VERIFICATION CENTER -->
  <section class="view verify-view" id="view-verify">
    <div class="verify-wrap" id="verify-root">正在加载验证记录...</div>
  </section>
</div>

<!-- Calculation Basis Dialog (Native <dialog> -> Esc closes automatically!) -->
<dialog class="clean-dlg" id="basis-dlg">
  <div class="dlg-head">
    <h2>计算依据</h2>
    <button class="btn" id="btn-close-basis">关闭</button>
  </div>
  <p class="dlg-sub" id="basis-meta"></p>
  <table>
    <thead><tr><th>网络</th><th>平面长度</th><th>飞行时间</th></tr></thead>
    <tbody id="basis-tbody"></tbody>
  </table>
  <p id="basis-note-1"></p>
  <p id="basis-note-2"></p>
</dialog>

<!-- Minimalist Open Project Dialog (Esc closes automatically!) -->
<dialog class="clean-dlg" id="open-dlg">
  <div class="dlg-head">
    <h2>打开工程</h2>
    <button class="btn ghost" id="btn-close-open" aria-label="关闭" style="padding:4px 10px;font-size:18px">×</button>
  </div>

  <label class="drop-zone" id="drop-zone" for="inp-file">
    <input type="file" id="inp-file" accept=".epcb2" hidden />
    <strong id="drop-title">选择 .epcb2 单板文件</strong>
    <span>支持拖拽或点击选择单个 .epcb2 文件；完整 .eprj3 工程请在下方粘贴目录</span>
  </label>

  <div class="or-row" style="display:flex;justify-content:space-between;align-items:center">
    <span>或粘贴完整工程目录 / 本地 .epcb2 路径</span>
    <button type="button" class="btn ghost" id="btn-clear-file" style="display:none;padding:2px 8px;font-size:12.5px">清除已选文件</button>
  </div>
  <input type="text" class="txt-input" id="inp-proj-path" placeholder="例如：examples/case3_lpddr4_crosslayer_trap" />

  <details class="adv-opt">
    <summary>高级选项</summary>
    <div class="adv-body">
      <div class="adv-field">
        <label for="inp-profile">DDR 标准</label>
        <select class="sel-input" id="inp-profile">
          <option value="auto">自动识别</option>
          <option value="DDR3-1600">DDR3-1600</option>
          <option value="DDR3L-1600">DDR3L-1600</option>
          <option value="DDR4-2400">DDR4-2400</option>
          <option value="LPDDR4-3200">LPDDR4-3200</option>
        </select>
      </div>
      <div class="adv-field">
        <label for="inp-prefix">自定义网络前缀</label>
        <input type="text" class="txt-input" id="inp-prefix" placeholder="留空自动识别" />
      </div>
    </div>
  </details>

  <div class="dlg-msg" id="open-msg"></div>

  <div class="dlg-foot">
    <span class="dlg-note">只读分析，不会修改原工程。</span>
    <div style="display:flex;gap:8px">
      <button class="btn" id="btn-cancel-open">取消</button>
      <button class="btn primary" id="btn-run-open">开始分析</button>
    </div>
  </div>
</dialog>

<!-- Single-Project Tune Command Dialog -->
<dialog class="clean-dlg" id="tune-dlg">
  <div class="dlg-head">
    <h2>生成修改后的 PCB 工程副本</h2>
    <button class="btn ghost" id="btn-close-tune" aria-label="关闭" style="padding:4px 10px;font-size:18px">×</button>
  </div>
  <p class="dlg-sub" id="tune-dlg-sub">工作台「打开工程」默认执行只读分析，不修改源文件。如需生成绕线后的新工程与报告，请在终端执行以下命令：</p>
  <pre id="tune-cmd-basic" class="mono" style="margin:0 0 12px;padding:12px 14px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);overflow-x:auto;font-size:13px;line-height:1.55;user-select:all"></pre>
  <p style="margin:0 0 8px;font-size:13.5px;color:var(--text-2)">如需同时在本地嘉立创 EDA 专业版中无头重开并做 DRC / 铺铜复验，请先连接桥接并输出到新目录：</p>
  <pre id="tune-cmd-verify" class="mono" style="margin:0 0 14px;padding:12px 14px;border-radius:8px;background:var(--surface-2);border:1px solid var(--border);overflow-x:auto;font-size:13px;line-height:1.55;user-select:all"></pre>
  <div class="dlg-foot">
    <span class="dlg-note" id="tune-copy-msg">输出到独立新目录，保留原工程不变。</span>
    <div style="display:flex;gap:8px">
      <button class="btn" id="btn-copy-tune">复制基础命令</button>
      <button class="btn primary" id="btn-ok-tune">关闭</button>
    </div>
  </div>
</dialog>

<script>
(() => {
  const CASES = {
    case3: { caseKey: 'case3_lpddr4_crosslayer_trap', srcPath: 'examples/case3_lpddr4_crosslayer_trap', outHint: './output/case3-review', title: '等长不同步', url: '/benchmarks/case3_lpddr4_crosslayer_trap_tuned/ddr-tunepro-report.html' },
    case2: { caseKey: 'case2_ddr3_tbranch_termination', srcPath: 'examples/case2_ddr3_tbranch_termination', outHint: './output/case2-review', title: 'T 型分支优化', url: '/benchmarks/case2_ddr3_tbranch_termination_tuned/ddr-tunepro-report.html' },
    case1: { caseKey: 'case1_ddr3l_flyby_6layer', srcPath: 'examples/case1_ddr3l_flyby_6layer', outHint: './output/case1-review', title: '多组时序优化', url: '/benchmarks/case1_ddr3l_flyby_6layer_tuned/ddr-tunepro-report.html' },
    case4: { caseKey: 'case4_adversarial_split_congested', srcPath: 'examples/case4_adversarial_split_congested', outHint: './output/case4-review', title: '布线冲突', url: '/benchmarks/case4_adversarial_split_congested_tuned/ddr-tunepro-report.html' },
    orangecrab: { caseKey: null, extId: 'orangecrab', srcPath: 'examples/external_orangecrab_r021_ddr3l_repaired', outHint: './output/orangecrab-tuned', title: 'OrangeCrab', url: '/orangecrab_audit.html' },
    lpddr4: { caseKey: null, extId: 'lpddr4', srcPath: 'examples/external_antmicro_lpddr4', outHint: './output/antmicro-tuned', title: 'Antmicro', url: '/antmicro_lpddr4_audit.html' },
    butterstick: { caseKey: null, extId: 'butterstick', srcPath: 'examples/external_butterstick_r10_ddr3l', outHint: './output/butterstick-tuned', title: 'ButterStick', url: '/butterstick_r10_audit.html' }
  };

  let curPillar = 'demo';
  let activeCaseId = 'case3';
  let curTheme = 'light';
  let liveStatus = null;
  let ngData = null;
  let ngTier = 'tierA';
  let ngSweepTier = 'tierB';
  let iframeLoadedOnce = false;
  let pickedFile = null;
  let isSubmittingOpen = false;

  const MANIFEST_HINT = '请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。';

  const isNNInt = (x) => typeof x === 'number' && Number.isInteger(x) && x >= 0;

  function normTiming(rec, opts = {}) {
    if (!rec || typeof rec !== 'object') {
      return { state: 'INVALID', tone: 'err', label: '状态记录异常', reason: '缺少时序判定记录' };
    }
    if (rec.timing && typeof rec.timing === 'object' && rec.timing.state && rec.timing.tone && rec.timing.label) {
      const t = rec.timing;
      const actualPs = typeof opts.actualPs === 'number' ? opts.actualPs : t.actualPs;
      const limitPs = typeof opts.limitPs === 'number' ? opts.limitPs : t.limitPs;
      const over = typeof actualPs === 'number' && typeof limitPs === 'number' && actualPs > limitPs + 0.01;
      if (t.state === 'PASS' && over) {
        const excess = +(actualPs - limitPs).toFixed(2);
        return {
          state: 'FAIL',
          tone: 'err',
          label: '摘要与明细冲突',
          reason: '摘要标 PASS，实值 ' + actualPs.toFixed(2) + ' ps，上限 ' + limitPs + ' ps，超出 ' + excess.toFixed(2) + ' ps'
        };
      }
      return t;
    }
    const raw = rec.timingAfter ?? rec.status ?? null;
    const actualPs = typeof opts.actualPs === 'number' ? opts.actualPs : null;
    const limitPs = typeof opts.limitPs === 'number' ? opts.limitPs : null;
    const over = actualPs !== null && limitPs !== null && actualPs > limitPs + 0.01;
    const reason = rec.inconclusiveReason || opts.reason || null;
    if (raw === 'NOT_RUN') return { state: 'NOT_RUN', tone: 'neutral', label: '未生成', reason: reason || '尚未生成分析结果' };
    if (raw === 'INCOMPLETE') return { state: 'INCOMPLETE', tone: 'warn', label: '证据不足', reason: reason || '缺少适用标准或关键实值，请重新生成' };
    if (raw === 'INCONCLUSIVE') {
      return { state: 'INCONCLUSIVE', tone: 'warn', label: '无法判定', reason: reason || '缺少必要参考信号（DQS / CK）' };
    }
    if (raw === 'PASS' && over) {
      const excess = (actualPs - limitPs).toFixed(2);
      return {
        state: 'FAIL',
        tone: 'err',
        label: '摘要与明细冲突',
        reason: '摘要标 PASS，实值 ' + actualPs.toFixed(2) + ' ps，上限 ' + limitPs + ' ps，超出 ' + excess + ' ps'
      };
    }
    if (raw === 'FAIL' || over) {
      const excess = over ? (actualPs - limitPs).toFixed(2) : null;
      return {
        state: 'FAIL',
        tone: 'err',
        label: '存在时序超限',
        reason: reason || (excess ? '实值 ' + actualPs.toFixed(2) + ' ps，上限 ' + limitPs + ' ps，超出 ' + excess + ' ps' : '存在超限或跨分割项')
      };
    }
    if (raw === 'PASS') {
      return { state: 'PASS', tone: 'ok', label: '时序计算通过', reason: limitPs !== null ? '符合 ≤ ' + limitPs + ' ps 限值' : null };
    }
    return { state: 'INVALID', tone: 'err', label: '状态记录异常', reason: '无法识别的时序状态' };
  }

  function normFormat(rec) {
    if (!rec || typeof rec !== 'object') return { state: 'NOT_RUN', tone: 'neutral', label: '未检查', errorCount: null, reason: null };
    if (rec.format && typeof rec.format === 'object' && rec.format.state && rec.format.tone && rec.format.label) {
      return rec.format;
    }
    const fc = rec.formatCheck;
    if (fc && typeof fc === 'object' && typeof fc.ok === 'boolean') {
      const ec = isNNInt(fc.errorCount) ? fc.errorCount : null;
      if (fc.ok === false || (ec !== null && ec > 0)) {
        return { state: 'FAILED', tone: 'err', label: ec > 0 ? '格式检查失败（' + ec + ' 错）' : '格式检查失败', errorCount: ec, reason: '格式检查未通过' };
      }
      if (ec === null) {
        return { state: 'INCOMPLETE', tone: 'warn', label: '格式记录不完整', errorCount: null, reason: '缺少 errorCount 计数，请重新验证' };
      }
      return { state: 'PASSED', tone: 'ok', label: '0 错误', errorCount: 0, reason: null };
    }
    return { state: 'NOT_RUN', tone: 'neutral', label: '未检查', errorCount: null, reason: null };
  }

  function normNative(nat) {
    if (!nat || typeof nat !== 'object') {
      return { state: 'NOT_RUN', tone: 'neutral', label: '待执行', longLabel: 'EDA 原生复验待执行', reason: null };
    }
    const st = nat.state || nat.status;
    if (nat.state && nat.tone && nat.label) {
      const longLabel =
        st === 'PASSED' ? 'EDA 原生复验已通过（DRC = 0）'
        : st === 'NOT_RUN' ? 'EDA 原生复验待执行'
        : st === 'UNAVAILABLE' ? 'EDA 原生复验' + nat.label
        : st === 'INCOMPLETE' ? 'EDA 原生复验记录不完整（' + (nat.reason || '请重新验证') + '）'
        : 'EDA 原生复验异常（' + nat.label + '）';
      return { ...nat, longLabel };
    }
    const drc = isNNInt(nat.drcCount) ? nat.drcCount : null;
    const rat = isNNInt(nat.ratlineCount) ? nat.ratlineCount : null;
    const pour = isNNInt(nat.pourCount) ? nat.pourCount : null;
    const rebuilt = isNNInt(nat.rebuiltPouredCount) ? nat.rebuiltPouredCount : null;
    const badState = typeof nat.drcState === 'string' && nat.drcState && nat.drcState !== 'passed';
    const pourBad = pour !== null && pour > 0 && rebuilt !== null && rebuilt < pour;
    if (st === 'FAILED' || st === 'FAIL' || st === 'DRC_FAILED' || badState || pourBad || (drc !== null && drc > 0) || (rat !== null && rat > 0)) {
      const lbl = drc > 0 ? '检出 ' + drc + ' 项 DRC 违规' : pourBad ? '记录矛盾（铺铜 ' + rebuilt + '/' + pour + '）' : (nat.label || '复验失败');
      return { state: 'FAILED', tone: 'err', label: lbl, longLabel: 'EDA 原生复验失败（' + lbl + '）', drcCount: drc, ratlineCount: rat, reason: nat.reason || lbl };
    }
    if (st === 'UNAVAILABLE' || st === 'BRIDGE_OFFLINE' || st === 'CLI_NOT_FOUND') {
      const lbl = nat.label || '环境不可用（EDA 未连接）';
      return { state: 'UNAVAILABLE', tone: 'warn', label: lbl, longLabel: 'EDA 原生复验' + lbl, reason: nat.reason || lbl };
    }
    if (st === 'INCOMPLETE') {
      return { state: 'INCOMPLETE', tone: 'warn', label: nat.label || '复验记录不完整', longLabel: 'EDA 原生复验记录不完整（请重新验证）', reason: nat.reason || '缺少关键计数，请重新验证' };
    }
    if (st === 'PASSED' || st === 'PASS') {
      if (nat.drcState !== 'passed' || drc === null || rat === null || pour === null || (pour > 0 && rebuilt === null)) {
        return { state: 'INCOMPLETE', tone: 'warn', label: '复验记录不完整', longLabel: 'EDA 原生复验记录不完整（请重新验证）', reason: '缺少关键计数，请重新验证' };
      }
      return { state: 'PASSED', tone: 'ok', label: 'DRC 通过', longLabel: 'EDA 原生复验已通过（DRC = 0）', reason: null };
    }
    if (st === 'NOT_RUN' || st === 'SKIPPED') {
      return { state: 'NOT_RUN', tone: 'neutral', label: '待执行', longLabel: 'EDA 原生复验待执行', reason: null };
    }
    return { state: 'INVALID', tone: 'err', label: '复验记录异常', longLabel: 'EDA 原生复验记录异常', reason: nat.reason || '状态记录异常' };
  }

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const frame = document.getElementById('report-frame');
  const sidebar = document.getElementById('eng-sidebar');
  const sbBackdrop = document.getElementById('sb-backdrop');
  const isMobile = () => window.innerWidth <= 900;

  function closeMobileSidebar() {
    sidebar.classList.remove('mobile-open');
    sbBackdrop.classList.remove('open');
  }

  function syncIframeTheme() {
    try { frame.contentWindow.postMessage({ type: 'set-theme', theme: curTheme }, '*'); } catch {}
  }
  frame.addEventListener('load', syncIframeTheme);

  // Pillar Switching
  function switchPillar(pillar) {
    curPillar = pillar;
    document.querySelectorAll('.pillar-tab').forEach((b) => b.classList.toggle('active', b.dataset.pillar === pillar));
    document.getElementById('view-demo').classList.toggle('active', pillar === 'demo');
    document.getElementById('view-analysis').classList.toggle('active', pillar === 'analysis');
    document.getElementById('view-verify').classList.toggle('active', pillar === 'verify');
    if (pillar === 'analysis' && !iframeLoadedOnce) {
      activateCase(activeCaseId);
    }
    if (pillar === 'verify') {
      loadVerifyCenter();
    }
  }

  document.querySelectorAll('.pillar-tab').forEach((b) => b.addEventListener('click', () => switchPillar(b.dataset.pillar)));
  document.getElementById('btn-home').addEventListener('click', () => switchPillar('demo'));
  document.getElementById('btn-enter-eng').addEventListener('click', () => {
    switchPillar('analysis');
    activateCase('case3');
  });

  // Theme Toggle
  const btnTheme = document.getElementById('btn-theme');
  btnTheme.addEventListener('click', () => {
    curTheme = curTheme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', curTheme);
    btnTheme.textContent = curTheme === 'light' ? '深色' : '浅色';
    syncIframeTheme();
  });

  // Sidebar Toggle
  document.getElementById('btn-toggle-sb').addEventListener('click', () => {
    if (isMobile()) {
      const open = sidebar.classList.toggle('mobile-open');
      sbBackdrop.classList.toggle('open', open);
    } else {
      sidebar.classList.toggle('collapsed');
    }
  });
  sbBackdrop.addEventListener('click', closeMobileSidebar);
  window.addEventListener('resize', () => { if (!isMobile()) closeMobileSidebar(); });

  // Engineering Case Selection
  function updateEngPills(id) {
    const cfg = CASES[id];
    if (!cfg) return;
    const tEl = document.getElementById('eng-pill-timing');
    const nEl = document.getElementById('eng-pill-native');
    if (cfg.staticTiming) {
      tEl.textContent = cfg.staticTiming.text;
      tEl.className = 'pill ' + cfg.staticTiming.cls;
      tEl.title = cfg.staticTiming.reason || '';
      nEl.textContent = cfg.staticNative.text;
      nEl.className = 'pill ' + cfg.staticNative.cls + ' mob-hide';
      return;
    }
    if (cfg.extId) {
      const ext = (liveStatus?.externalBoards || []).find((b) => b.id === cfg.extId);
      tEl.textContent = '只读分析';
      tEl.className = 'pill accent';
      tEl.title = '';
      if (ext?.format) {
        nEl.textContent = '格式：' + ext.format.label;
        nEl.className = 'pill ' + ext.format.tone + ' mob-hide';
      } else {
        nEl.textContent = '开源硬件 · 未核验';
        nEl.className = 'pill neutral mob-hide';
      }
      return;
    }
    if (!liveStatus || liveStatus.statusValid === false || !liveStatus.byCase) {
      tEl.textContent = liveStatus ? '状态记录异常' : '正在读取状态';
      tEl.className = 'pill ' + (liveStatus ? 'err' : 'neutral');
      nEl.textContent = liveStatus ? '记录异常' : 'EDA 复验待执行';
      nEl.className = 'pill ' + (liveStatus ? 'err' : 'neutral') + ' mob-hide';
      return;
    }
    const rec = liveStatus.byCase[cfg.caseKey];
    if (!rec) {
      tEl.textContent = '未生成报告';
      tEl.className = 'pill neutral';
      nEl.textContent = '待执行';
      nEl.className = 'pill neutral mob-hide';
      return;
    }
    const tc = normTiming(rec);
    tEl.textContent = tc.label;
    tEl.className = 'pill ' + tc.tone;
    tEl.title = tc.reason || '';
    const nat = normNative(rec.native);
    nEl.textContent = nat.state === 'NOT_RUN' ? 'EDA 复验待执行' : nat.label;
    nEl.className = 'pill ' + nat.tone + ' mob-hide';
    nEl.title = nat.longLabel || '';
  }

  function activateCase(id) {
    activeCaseId = id;
    const cfg = CASES[id];
    if (!cfg) return;
    iframeLoadedOnce = true;
    document.querySelectorAll('.nav-item').forEach((x) => x.classList.toggle('active', x.dataset.id === id));
    document.getElementById('eng-title').textContent = cfg.title;
    updateEngPills(id);
    closeMobileSidebar();
    const rawBtn = document.getElementById('btn-open-raw');
    rawBtn.href = cfg.url;
    const embedUrl = cfg.url + (cfg.url.includes('?') ? '&' : '?') + 'theme=' + curTheme;
    if (frame.getAttribute('src') !== embedUrl) frame.src = embedUrl;
  }

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => activateCase(btn.dataset.id));
  });

  // =========================================================
  // PILLAR 1: 100% DATA-DRIVEN INTERACTIVE DEMO ENGINE (Explicit FSM)
  // States: 'initial' | 'playing' | 'auto_hold' | 'paused' | 'scrubbed' | 'ended'
  // =========================================================
  const demoState = {
    data: null,
    els: [],
    dots: [],
    endPs: 320.08,
    fastArrivePs: 270.82,
    mode: 'initial',
    at: 0,
    holdTriggered: false,
    holdRemainingMs: 0,
    lastTs: 0,
    raf: null
  };

  function buildDemoSvg(pairPaths) {
    const allX = pairPaths.flatMap((p) => p.pts.map((pt) => pt[0]));
    const minX = Math.min(...allX);
    const spanX = Math.max(1, Math.max(...allX) - minX);
    const mappedList = [];
    let g = '<svg viewBox="0 0 520 240" role="img" aria-label="信号传播路径对比">';
    pairPaths.forEach((p, j) => {
      const col = j === 0 ? '#5ee6d2' : '#b1b8ff';
      const base = j === 0 ? 86 : 190;
      const y0 = p.pts[0][1];
      const maxDy = Math.max(1, ...p.pts.map((pt) => Math.abs(pt[1] - y0)));
      const yScale = maxDy > 60 ? 44 / maxDy : 0.78;
      const pts = p.pts.map(([x, y, t]) => [
        +(18 + ((x - minX) * 484) / spanX).toFixed(2),
        +(base - (y - y0) * yScale).toFixed(2),
        t
      ]);
      mappedList.push(pts);
      const poly = pts.map((a) => a[0] + ',' + a[1]).join(' ');
      // Detect real via points (zero/tiny XY step with positive propagation delay jump)
      const viaXs = [];
      for (let k = 1; k < pts.length; k++) {
        const dxy = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        const dt = pts[k][2] - pts[k - 1][2];
        if (dxy < 1.5 && dt > 1.0) viaXs.push([pts[k][0], pts[k][1]]);
      }
      g += '<g fill="' + col + '">' +
        '<text x="14" y="' + (base - 30) + '" font-size="20" font-weight="650" font-family="Inter,Segoe UI,sans-serif">' + esc(p.netName) + '</text>' +
        '<text x="506" y="' + (base - 30) + '" text-anchor="end" fill="#e3edf6" font-size="19" font-family="Inter,Segoe UI,sans-serif">' + p.totalPs.toFixed(2) + ' ps</text>' +
        '<polyline fill="none" stroke="' + col + '" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" points="' + poly + '" />' +
        '<rect x="12" y="' + (base - 6) + '" width="12" height="12" rx="2" />' +
        '<rect x="496" y="' + (base - 6) + '" width="12" height="12" rx="2" />';
      for (const [vx, vy] of viaXs) {
        g += '<circle cx="' + vx + '" cy="' + vy + '" r="5.5" stroke="' + col + '" fill="#101f2d" stroke-width="3" />';
      }
      g += '<g class="demo-dot"><circle r="15" opacity="0.22" /><circle r="7.5" stroke="#ffffff" stroke-width="2.8" /></g></g>';
    });
    g += '</svg>';
    return { svgHtml: g, mappedList };
  }

  function renderDemoFrame() {
    const ds = demoState;
    const slider = document.getElementById('demo-slider');
    const timeOut = document.getElementById('demo-time');
    const playBtn = document.getElementById('demo-play');
    const whatEl = document.getElementById('demo-what');
    const moreEl = document.getElementById('demo-more');

    slider.value = ds.at.toFixed(2);
    timeOut.textContent = ds.at.toFixed(2) + ' ps';
    ds.els.forEach((pts, idx) => {
      let n = pts.findIndex((p) => p[2] >= ds.at);
      if (n < 0) n = pts.length - 1;
      const b = pts[n];
      const a = pts[Math.max(0, n - 1)];
      const f = Math.max(0, Math.min(1, (ds.at - a[2]) / (b[2] - a[2] || 1)));
      const cx = a[0] + f * (b[0] - a[0]);
      const cy = a[1] + f * (b[1] - a[1]);
      if (ds.dots[idx]) ds.dots[idx].setAttribute('transform', 'translate(' + cx.toFixed(2) + ',' + cy.toFixed(2) + ')');
    });

    if (ds.data) {
      const fName = ds.data.fastNetName;
      const sName = ds.data.slowNetName;
      if (ds.at >= ds.endPs - 0.05) {
        whatEl.textContent = '优化后，两路同时到达';
        moreEl.textContent = '两条路径的计算飞行时间均为 ' + ds.endPs.toFixed(2) + ' ps。';
      } else if (ds.at >= ds.fastArrivePs - 0.05) {
        whatEl.textContent = '优化前，' + fName + ' 已经到达';
        moreEl.textContent = '此刻，原线路上的 ' + sName + ' 还需 ' + Math.max(0, ds.endPs - ds.at).toFixed(2) + ' ps。';
      } else {
        whatEl.textContent = '两路信号正在传播';
        moreEl.textContent = '青色为 ' + fName + '，紫色为跨层的 ' + sName + '，两幅图共用同一时钟。';
      }
    }
    const isActive = ds.mode === 'playing' || ds.mode === 'auto_hold';
    playBtn.textContent = isActive ? 'Ⅱ 暂停' : ds.mode === 'ended' ? '↺ 重播' : '▶ 播放';
  }

  function demoTick(now) {
    const ds = demoState;
    if (ds.mode !== 'playing' && ds.mode !== 'auto_hold') return;
    const dt = Math.min(80, Math.max(0, now - ds.lastTs));
    ds.lastTs = now;
    if (ds.mode === 'auto_hold') {
      ds.holdRemainingMs -= dt;
      if (ds.holdRemainingMs <= 0) {
        ds.holdRemainingMs = 0;
        ds.mode = 'playing';
      }
    } else {
      const prev = ds.at;
      ds.at = Math.min(ds.endPs, ds.at + (dt * ds.endPs) / 4800);
      if (!ds.holdTriggered && prev < ds.fastArrivePs && ds.at >= ds.fastArrivePs) {
        ds.at = ds.fastArrivePs;
        ds.holdTriggered = true;
        ds.holdRemainingMs = 1350;
        ds.mode = 'auto_hold';
      }
    }
    if (ds.at >= ds.endPs - 0.001) {
      ds.at = ds.endPs;
      ds.mode = 'ended';
    }
    renderDemoFrame();
    if (ds.mode === 'playing' || ds.mode === 'auto_hold') {
      ds.raf = requestAnimationFrame(demoTick);
    }
  }

  async function initDemo() {
    try {
      const res = await fetch('/api/demo-data');
      const d = await res.json();
      if (!d.available) {
        document.getElementById('demo-sub').textContent = '尚未生成演示报告，请先运行 npm run benchmarks:run。';
        return;
      }
      demoState.data = d;
      document.getElementById('demo-sub').innerHTML =
        esc(d.slowNetName) + ' 跨层，信号到得晚。将 ' + esc(d.fastNetName) + ' 延长 <span class="nw">' +
        d.fastAddedPlanarMm.toFixed(2) + '&nbsp;mm</span>，两路信号就能同时到达。';
      document.getElementById('demo-before-val').innerHTML = d.beforeSkewPs.toFixed(2) + '<span class="u">ps</span>';
      document.getElementById('demo-after-val').innerHTML = d.afterSkewPs.toFixed(2) + '<span class="u">ps</span>';

      const tc = normTiming(
        { timing: d.timingClassified, timingAfter: d.timingAfter },
        { actualPs: d.afterSkewPs, limitPs: d.budgetPs }
      );
      const afterPane = document.querySelector('#view-demo .demo-pane.after');
      const tagEl = document.getElementById('demo-budget-tag');
      afterPane.classList.remove('is-err', 'is-warn');
      tagEl.classList.remove('err', 'warn');
      if (tc.state === 'PASS' && d.afterSkewPs <= d.budgetPs + 0.01) {
        tagEl.textContent = '符合 ' + d.budgetPs + ' ps 限值';
      } else if (tc.state === 'INCONCLUSIVE') {
        tagEl.textContent = '无法判定（缺少参考信号）';
        tagEl.classList.add('warn');
        afterPane.classList.add('is-warn');
      } else {
        const excess = Math.max(0, d.afterSkewPs - d.budgetPs);
        tagEl.textContent = excess > 0.01
          ? '超出 ' + d.budgetPs + ' ps 限值 (+' + excess.toFixed(2) + ' ps)'
          : '存在时序超限';
        tagEl.classList.add('err');
        afterPane.classList.add('is-err');
      }

      const bSvg = buildDemoSvg(d.spotlight.beforePaths);
      const aSvg = buildDemoSvg(d.spotlight.afterPaths);
      document.getElementById('demo-svg-before').innerHTML = bSvg.svgHtml;
      document.getElementById('demo-svg-after').innerHTML = aSvg.svgHtml;

      demoState.els = [...bSvg.mappedList, ...aSvg.mappedList];
      demoState.dots = [...document.querySelectorAll('#view-demo .demo-dot')];
      const allTotals = [...d.spotlight.beforePaths, ...d.spotlight.afterPaths].map((p) => p.totalPs);
      demoState.endPs = Math.max(...allTotals);
      demoState.fastArrivePs = Math.min(...d.spotlight.beforePaths.map((p) => p.totalPs));
      const slider = document.getElementById('demo-slider');
      slider.max = demoState.endPs.toFixed(2);
      demoState.mode = 'initial';
      demoState.at = demoState.fastArrivePs;
      demoState.holdTriggered = false;
      demoState.holdRemainingMs = 0;
      renderDemoFrame();

      document.getElementById('basis-meta').textContent =
        d.projectName + ' · ' + d.profileName + ' · ' + d.layerCount + ' 层板';
      document.getElementById('basis-tbody').innerHTML = (d.pairRows || []).map((r) =>
        '<tr><td>' + esc(r.label) + '</td><td>' + r.planarMm.toFixed(2) + ' mm</td><td>' + r.delayPs.toFixed(2) + ' ps</td></tr>'
      ).join('');
      document.getElementById('basis-note-1').textContent =
        d.slowNetName + ' 经过过孔与内层带状线。飞行时间按各层相速度与过孔垂直延迟计算，精度显示至 0.01 ps。';
      const nat = normNative(d.nativeClassified);
      const timingSentence = tc.state === 'PASS'
        ? '本例优化后整组最大偏斜为 ' + d.afterSkewPs.toFixed(2) + ' ps（限值 ≤ ' + d.budgetPs + ' ps，时序计算通过）。'
        : tc.state === 'INCONCLUSIVE'
          ? '本例时序状态：无法判定（' + tc.reason + '）。'
          : '本例优化后整组最大偏斜为 ' + d.afterSkewPs.toFixed(2) + ' ps（限值 ≤ ' + d.budgetPs + ' ps，仍超出 ' + Math.max(0, d.afterSkewPs - d.budgetPs).toFixed(2) + ' ps，存在时序超限）。';
      const basisNote2 = document.getElementById('basis-note-2');
      basisNote2.textContent = timingSentence + nat.longLabel + '。';
      basisNote2.style.color = (tc.tone === 'err' || nat.tone === 'err') ? 'var(--err)' : (tc.tone === 'warn' || nat.tone === 'warn') ? 'var(--warn)' : '';
    } catch (err) {
      document.getElementById('demo-sub').textContent = '载入演示数据失败：' + err.message;
    }
  }

  document.getElementById('demo-play').addEventListener('click', () => {
    const ds = demoState;
    cancelAnimationFrame(ds.raf);
    if (ds.mode === 'playing' || ds.mode === 'auto_hold') {
      ds.mode = 'paused';
      ds.holdRemainingMs = 0;
      renderDemoFrame();
      return;
    }
    if (ds.mode === 'initial' || ds.mode === 'ended' || (ds.mode === 'scrubbed' && ds.at >= ds.endPs - 0.05)) {
      ds.at = 0;
      ds.holdTriggered = false;
      ds.holdRemainingMs = 0;
    }
    ds.mode = 'playing';
    ds.lastTs = performance.now();
    renderDemoFrame();
    ds.raf = requestAnimationFrame(demoTick);
  });
  document.getElementById('demo-slider').addEventListener('input', (e) => {
    const ds = demoState;
    cancelAnimationFrame(ds.raf);
    ds.at = Number(e.target.value);
    ds.holdRemainingMs = 0;
    ds.holdTriggered = ds.at >= ds.fastArrivePs - 0.01;
    ds.mode = ds.at >= ds.endPs - 0.001 ? 'ended' : 'scrubbed';
    renderDemoFrame();
  });

  // Calculation Basis Dialog
  const basisDlg = document.getElementById('basis-dlg');
  document.getElementById('btn-demo-basis').addEventListener('click', () => basisDlg.showModal());
  document.getElementById('btn-close-basis').addEventListener('click', () => basisDlg.close());
  basisDlg.addEventListener('click', (e) => { if (e.target === basisDlg) basisDlg.close(); });

  // Open Project Dialog (Esc closes automatically via native <dialog> + full state hygiene!)
  const openDlg = document.getElementById('open-dlg');
  const inpFile = document.getElementById('inp-file');
  const dropZone = document.getElementById('drop-zone');
  const dropTitle = document.getElementById('drop-title');
  const btnClearFile = document.getElementById('btn-clear-file');
  const inpPath = document.getElementById('inp-proj-path');
  const inpProf = document.getElementById('inp-profile');
  const inpPrefix = document.getElementById('inp-prefix');
  const openMsg = document.getElementById('open-msg');
  const btnRunOpen = document.getElementById('btn-run-open');

  function clearPickedFile() {
    pickedFile = null;
    inpFile.value = '';
    dropTitle.textContent = '选择 .epcb2 单板文件';
    btnClearFile.style.display = 'none';
  }

  function resetOpenModalState() {
    clearPickedFile();
    inpPath.value = '';
    openMsg.textContent = '';
    openMsg.className = 'dlg-msg';
    isSubmittingOpen = false;
    btnRunOpen.disabled = false;
  }

  function showOpenError(msg) {
    openMsg.className = 'dlg-msg err';
    openMsg.textContent = msg;
  }

  function validateClientFile(file) {
    if (!file) return { ok: false, error: '请选择工程文件或粘贴本地工程目录。' };
    const lower = String(file.name || '').toLowerCase();
    if (lower.endsWith('.eprj3')) {
      return { ok: false, error: MANIFEST_HINT };
    }
    if (!lower.endsWith('.epcb2')) {
      return { ok: false, error: '仅支持上传单个 .epcb2 单板文件；完整工程请在下方粘贴本地工程目录。' };
    }
    if (file.size === 0) {
      return { ok: false, error: '所选 .epcb2 文件为空，请检查文件完整性后重试。' };
    }
    return { ok: true };
  }

  document.getElementById('btn-open-proj').addEventListener('click', () => {
    resetOpenModalState();
    openDlg.showModal();
  });
  document.getElementById('btn-close-open').addEventListener('click', () => openDlg.close());
  document.getElementById('btn-cancel-open').addEventListener('click', () => openDlg.close());
  openDlg.addEventListener('click', (e) => { if (e.target === openDlg) openDlg.close(); });
  openDlg.addEventListener('close', resetOpenModalState);
  btnClearFile.addEventListener('click', () => {
    clearPickedFile();
    openMsg.textContent = '';
    openMsg.className = 'dlg-msg';
  });

  function selectUploadFile(file) {
    if (!file) return;
    const check = validateClientFile(file);
    if (!check.ok) {
      clearPickedFile();
      showOpenError(check.error);
      return;
    }
    pickedFile = file;
    dropTitle.textContent = '已选择：' + file.name;
    btnClearFile.style.display = 'inline-flex';
    inpPath.value = '';
    openMsg.textContent = '';
    openMsg.className = 'dlg-msg';
  }
  inpFile.addEventListener('change', () => selectUploadFile(inpFile.files[0]));
  inpPath.addEventListener('input', () => {
    if (pickedFile || inpFile.value) clearPickedFile();
    if (openMsg.classList.contains('err')) {
      openMsg.textContent = '';
      openMsg.className = 'dlg-msg';
    }
  });
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('over');
    if (e.dataTransfer.files?.length) selectUploadFile(e.dataTransfer.files[0]);
  });

  btnRunOpen.addEventListener('click', async () => {
    if (isSubmittingOpen) return;
    const rawPath = inpPath.value.trim();
    if (!pickedFile && !rawPath) {
      showOpenError('请选择 .epcb2 单板文件，或粘贴完整工程目录。');
      return;
    }
    if (pickedFile && !rawPath) {
      const check = validateClientFile(pickedFile);
      if (!check.ok) {
        clearPickedFile();
        showOpenError(check.error);
        return;
      }
    }
    isSubmittingOpen = true;
    btnRunOpen.disabled = true;
    openMsg.className = 'dlg-msg';
    openMsg.textContent = '正在执行只读分析...';
    try {
      let res;
      if (pickedFile && !rawPath) {
        const content = await pickedFile.text();
        if (!content.trim()) {
          throw new Error('所选 .epcb2 文件为空，无法执行分析。');
        }
        res = await fetch('/api/analyze-upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: pickedFile.name,
            content,
            profile: inpProf.value || 'auto',
            netPrefix: inpPrefix.value.trim() || null
          })
        });
      } else {
        res = await fetch('/api/analyze-local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectPath: rawPath,
            profile: inpProf.value || 'auto',
            netPrefix: inpPrefix.value.trim() || null
          })
        });
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '分析失败，请检查输入工程。');

      const liveId = 'live_' + data.id;
      const tc = normTiming({ timing: data.timing, timingAfter: data.status });
      const liveSrcHint = rawPath || '<你的工程目录>';
      const safeOutSlug = String(data.projectName || 'project').replace(/[^a-zA-Z0-9_-]/g, '-');
      CASES[liveId] = {
        caseKey: null,
        srcPath: liveSrcHint,
        outHint: './output/' + safeOutSlug + '-tuned',
        title: data.projectName,
        staticTiming: { text: tc.label, cls: tc.tone, reason: tc.reason },
        staticNative: { text: data.profile + ' · ' + data.ddrNetCount + ' 网', cls: 'accent' },
        url: data.reportUrl
      };
      document.getElementById('live-nav-section').style.display = 'block';
      const btn = document.createElement('button');
      btn.className = 'nav-item';
      btn.dataset.id = liveId;
      btn.textContent = data.projectName;
      btn.addEventListener('click', () => activateCase(liveId));
      document.getElementById('live-nav-list').prepend(btn);

      openDlg.close();
      switchPillar('analysis');
      activateCase(liveId);
    } catch (err) {
      showOpenError(err.message || '分析失败，请检查输入工程。');
    } finally {
      isSubmittingOpen = false;
      btnRunOpen.disabled = false;
    }
  });

  // =========================================================
  // PILLAR 3: VERIFICATION CENTER (Status + ngspice + Boards)
  // =========================================================
  function buildSweepCompareSvg(sweepObj) {
    const rows = sweepObj.rows || [];
    const W = 900, H = 250, mL = 54, mR = 24, mT = 28, mB = 40;
    const pW = W - mL - mR, pH = H - mT - mB;
    const vals = rows.flatMap((r) => [r.ddrTunePro.score, r.ngspice.score]);
    const maxV = Math.max(100, ...vals) + 12;
    const minV = Math.min(-20, ...vals) - 12;
    const mapY = (v) => mT + pH * (1 - (v - minV) / (maxV - minV));
    const y0 = mapY(0);
    const groupW = pW / Math.max(1, rows.length);
    let bars = '';
    rows.forEach((r, idx) => {
      const cx = mL + idx * groupW + groupW / 2;
      const bw = Math.min(34, groupW * 0.28);
      const isBest = r.seriesResistorOhm === sweepObj.ddrTuneProRecommendedOhm;
      if (isBest) {
        bars += '<rect x="' + (cx - bw - 10).toFixed(1) + '" y="' + mT + '" width="' + (bw * 2 + 24).toFixed(1) + '" height="' + pH + '" fill="rgba(22,131,92,0.10)" stroke="rgba(22,131,92,0.45)" stroke-dasharray="3,3" rx="6" />';
      }
      const drawBar = (x, val, col) => {
        const yv = mapY(val);
        const top = Math.min(yv, y0);
        const h = Math.max(2, Math.abs(yv - y0));
        return '<rect x="' + x.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="4" fill="' + col + '" />' +
          '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (val >= 0 ? top - 5 : top + h + 13).toFixed(1) + '" fill="' + col + '" font-size="11" font-weight="600" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif">' + val + '</text>';
      };
      bars += drawBar(cx - bw - 3, r.ddrTunePro.score, '#087f8c');
      bars += drawBar(cx + 3, r.ngspice.score, '#7c8ea3');
      bars += '<text x="' + cx.toFixed(1) + '" y="' + (H - 14) + '" fill="' + (isBest ? '#16835c' : '#617184') + '" font-size="12.5" font-weight="' + (isBest ? '700' : '500') + '" text-anchor="middle" font-family="Noto Sans SC,Microsoft YaHei,sans-serif">' + r.seriesResistorOhm + ' Ω' + (isBest ? ' (推荐)' : '') + '</text>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">' +
      '<line x1="' + mL + '" y1="' + y0.toFixed(1) + '" x2="' + (mL + pW) + '" y2="' + y0.toFixed(1) + '" stroke="rgba(97,113,132,0.35)" />' +
      '<text x="' + (mL - 8) + '" y="' + (y0 + 4).toFixed(1) + '" fill="#617184" font-size="11" text-anchor="end">0</text>' +
      '<text x="' + mL + '" y="16" fill="#087f8c" font-size="12.5" font-weight="600">■ DDR-TunePro</text>' +
      '<text x="' + (mL + 135) + '" y="16" fill="#7c8ea3" font-size="12.5" font-weight="600">■ ngspice-47</text>' +
      '<text x="' + (W - mR) + '" y="16" fill="#16835c" font-size="12.5" font-weight="600" text-anchor="end">Spearman ρ = ' + Number(sweepObj.spearmanRankCorrelation).toFixed(3) + ' · 推荐 ' + sweepObj.ddrTuneProRecommendedOhm + ' Ω / ' + sweepObj.ngspiceRecommendedOhm + ' Ω</text>' +
      bars +
    '</svg>';
  }

  async function loadVerifyCenter() {
    if (!liveStatus) await loadLiveStatus();
    if (!ngData) {
      try {
        const res = await fetch('/api/ngspice');
        if (res.ok) ngData = await res.json();
      } catch {}
    }
    renderVerifyCenter();
  }

  function renderVerifyCenter() {
    const root = document.getElementById('verify-root');
    const st = liveStatus;
    const statusCorrupt = !st || typeof st !== 'object' || st.statusValid === false || !st.byCase || typeof st.byCase !== 'object';
    const d = ngData;

    const caseNames = {
      case3_lpddr4_crosslayer_trap: ['等长不同步', 'case3'],
      case2_ddr3_tbranch_termination: ['T 型分支优化', 'case2'],
      case1_ddr3l_flyby_6layer: ['多组时序优化', 'case1'],
      case4_adversarial_split_congested: ['布线冲突', 'case4']
    };
    const caseKeys = Object.keys(caseNames);
    const fmtSummary = statusCorrupt || !st.formatSummary
      ? { state: 'INVALID', tone: 'err', label: '记录异常', detail: '无法读取格式检查汇总' }
      : st.formatSummary;
    const natSummary = statusCorrupt || !st.nativeSummary
      ? { state: 'INVALID', tone: 'err', label: '记录异常', detail: '无法读取原生复验汇总' }
      : st.nativeSummary;
    const suiteIntegrity = !statusCorrupt ? st.suiteIntegrity : null;

    const benchRows = Object.entries(caseNames).map(([key, [label, cid]]) => {
      const r = !statusCorrupt ? st.byCase?.[key] : null;
      if (statusCorrupt) {
        return '<tr><td style="font-weight:600">' + esc(label) + '</td><td class="mono">—</td><td><span class="pill err">状态记录异常</span></td><td><span class="pill err">记录异常</span></td><td><span class="pill err">记录异常</span></td><td><button class="btn ghost open-case-btn" data-cid="' + cid + '" style="padding:4px 10px">查看工程</button></td></tr>';
      }
      if (!r) {
        return '<tr><td style="font-weight:600">' + esc(label) + '</td><td class="mono">—</td><td><span class="pill neutral">未生成</span></td><td><span class="pill neutral">未检查</span></td><td><span class="pill neutral">待执行</span></td><td><button class="btn ghost open-case-btn" data-cid="' + cid + '" style="padding:4px 10px">查看工程</button></td></tr>';
      }
      const tc = normTiming(r);
      const fc = normFormat(r);
      const nc = normNative(r.native);
      const dupBadge = r.duplicate ? ' <span class="pill err" style="margin-left:6px">重复案例</span>' : '';
      const tExtra = (tc.state !== 'PASS' && tc.state !== 'NOT_RUN' && tc.reason)
        ? '<div class="cell-reason ' + (tc.tone === 'err' ? 'err' : tc.tone === 'warn' ? 'warn' : '') + '">' + esc(tc.reason) + '</div>'
        : '';
      const fExtra = (fc.state !== 'PASSED' && fc.state !== 'NOT_RUN' && fc.reason)
        ? '<div class="cell-reason ' + (fc.tone === 'err' ? 'err' : fc.tone === 'warn' ? 'warn' : '') + '">' + esc(fc.reason) + '</div>'
        : '';
      const nExtra = (nc.state !== 'PASSED' && nc.state !== 'NOT_RUN' && nc.reason)
        ? '<div class="cell-reason ' + (nc.tone === 'err' ? 'err' : nc.tone === 'warn' ? 'warn' : '') + '">' + esc(nc.reason) + '</div>'
        : '';
      const tPill = '<span class="pill ' + tc.tone + '"' + (tc.reason ? ' title="' + esc(tc.reason) + '"' : '') + '>' + esc(tc.label) + '</span>' + tExtra;
      const fPill = '<span class="pill ' + fc.tone + '"' + (fc.reason ? ' title="' + esc(fc.reason) + '"' : '') + '>' + esc(fc.label) + '</span>' + fExtra;
      const nPill = '<span class="pill ' + nc.tone + '"' + (nc.reason ? ' title="' + esc(nc.reason) + '"' : '') + '>' + esc(nc.label) + '</span>' + nExtra;
      return '<tr><td style="font-weight:600">' + esc(label) + dupBadge + '</td><td class="mono">' + esc(r.profile || '—') + '</td><td>' + tPill + '</td><td>' + fPill + '</td><td>' + nPill + '</td><td><button class="btn ghost open-case-btn" data-cid="' + cid + '" style="padding:4px 10px">查看工程</button></td></tr>';
    }).join('');

    const extBoards = (!statusCorrupt && Array.isArray(st.externalBoards)) ? st.externalBoards : [];
    const extRows = extBoards.length > 0
      ? extBoards.map((b) => {
          const spec = (b.layerCount ? b.layerCount + ' 层' : b.specLabel) + (b.traceCount != null ? ' · ' + b.traceCount.toLocaleString() + ' 段走线' : '');
          const netsTxt = b.ddrNetCount != null
            ? b.ddrNetCount + ' 网' + (b.disconnectedNetCount != null ? '（' + b.disconnectedNetCount + ' 断路）' : '')
            : '未生成报告';
          const fmtObj = b.format || { tone: 'neutral', label: '未核验' };
          return '<tr><td><b>' + esc(b.name) + '</b></td><td>' + esc(b.license) + '</td><td>' + esc(spec) + '</td><td class="mono">' + esc(netsTxt) + '</td><td><span class="pill ' + esc(fmtObj.tone) + '">' + esc(fmtObj.label) + '</span></td><td><button class="btn ghost open-case-btn" data-cid="' + esc(b.id) + '" style="padding:4px 10px">查看工程</button></td></tr>';
        }).join('')
      : '<tr><td colspan="6" style="color:var(--err)">未能读取第三方开源硬件核验记录（REPAIR_AUDIT.json 或离线报告缺失）。</td></tr>';

    const corruptBanner = statusCorrupt
      ? '<div class="scope-box" style="background:var(--err-soft);border-color:var(--err);color:var(--err);margin-bottom:16px"><b>验证状态记录异常：</b>未能读取有效的基准汇总数据（/api/status 缺失或结构损坏），以下状态均标记为异常而非默认通过，请运行 <code>npm run benchmarks:run</code> 后刷新。</div>'
      : (suiteIntegrity && suiteIntegrity.ok === false)
        ? '<div class="scope-box" style="background:var(--err-soft);border-color:var(--err);color:var(--err);margin-bottom:16px"><b>摘要清单完整性异常：</b>' + esc(suiteIntegrity.reason || '检测到重复或未知案例 ID') + '，已拒绝汇总为通过，请重新运行 <code>npm run benchmarks:run</code> 或 <code>node bin/ddr-tunepro.mjs benchmark --verify</code>。</div>'
        : '';
    const kpiCol = (tone) => tone === 'ok' ? 'var(--ok)' : tone === 'err' ? 'var(--err)' : tone === 'warn' ? 'var(--warn)' : 'var(--muted)';

    let ngHtml = '';
    if (d) {
      const trap = d.crossLayerTrapCheck;
      const swCfg = d.terminationSweepConfig;
      const swA = d.terminationSweepTierA;
      const swB = d.terminationSweepTierB;
      const swObj = ngSweepTier === 'tierB' ? swB : swA;
      const trapDiff = Math.abs(trap.ddrTuneProDeltaT50Ps - trap.ngspiceLosslessDeltaT50Ps).toFixed(1);
      const flightSkew = (!statusCorrupt && st.case3FlightSkewPs != null) ? Number(st.case3FlightSkewPs).toFixed(2) + ' ps' : '未生成';

      const scenRows = (d.scenarios || []).map((s) => {
        const m = ngTier === 'tierA' ? s.tierA_losslessCore : s.tierB_lossyVsLtra;
        return '<tr>' +
          '<td><b>' + esc(s.netName + ' → ' + s.targetDesignator) + '</b> <span style="color:var(--muted);font-size:12.5px">' + esc(s.profileResolved) + '</span></td>' +
          '<td class="mono">' + m.ddrTunePro.t50DelayPs + ' / ' + m.ngspice.t50DelayPs + ' ps</td>' +
          '<td class="mono" style="font-weight:600;color:var(--ok)">' + m.error.absDeltaT50Ps + ' ps</td>' +
          '<td class="mono">' + m.ddrTunePro.overshootPct + '% / ' + m.ngspice.overshootPct + '%</td>' +
          '<td class="mono">' + m.error.waveformRmsePctSwing + '%</td>' +
        '</tr>';
      }).join('');

      ngHtml =
        '<div class="v-card">' +
          '<div class="v-card-head"><div class="v-card-title">Case 3 时延交叉复证（DQ0 vs DM0）</div><span class="pill ok">同口径偏差 ' + trapDiff + ' ps</span></div>' +
          '<div class="trap-grid">' +
            '<div class="trap-box"><div class="lbl">路径飞行时间差</div><div class="big">' + flightSkew + '</div></div>' +
            '<div class="trap-box"><div class="lbl">自研瞬态 t50 时差</div><div class="big" style="color:var(--accent)">' + trap.ddrTuneProDeltaT50Ps + ' ps</div></div>' +
            '<div class="trap-box"><div class="lbl">ngspice 无损 t50 时差</div><div class="big" style="color:var(--ok)">' + trap.ngspiceLosslessDeltaT50Ps + ' ps</div></div>' +
            '<div class="trap-box"><div class="lbl">ngspice 有损 t50 时差</div><div class="big">' + trap.ngspiceLtraDeltaT50Ps + ' ps</div></div>' +
          '</div>' +
          '<div class="note-box">飞行时间主要反映走线和过孔的传播延迟；50% 电平交越时间（t50）还受驱动阻抗、负载与边沿波形影响。在统一 t50 口径下，自研求解器与 ngspice-47 偏差仅 <b>' + trapDiff + ' ps</b>。</div>' +
        '</div>' +

        '<div class="v-card">' +
          '<div class="v-card-head"><div class="v-card-title">' + d.scenarioCount + ' 通道瞬态误差对照</div>' +
            '<div class="seg" id="ng-tier-seg">' +
              '<button class="' + (ngTier === 'tierA' ? 'active' : '') + '" data-t="tierA">无损核 (≤' + d.tierA_maxAbsDeltaT50Ps + ' ps)</button>' +
              '<button class="' + (ngTier === 'tierB' ? 'active' : '') + '" data-t="tierB">有损 vs LTRA (≤' + d.tierB_ltra_maxAbsDeltaT50Ps + ' ps)</button>' +
            '</div>' +
          '</div>' +
          '<div class="tbl-wrap"><table class="v-tbl"><thead><tr><th>验证通道</th><th>t50（自研 / SPICE）</th><th>|Δt50|</th><th>过冲（自研 / SPICE）</th><th>波形 RMSE</th></tr></thead><tbody>' + scenRows + '</tbody></table></div>' +
        '</div>' +

        '<div class="v-card">' +
          '<div class="v-card-head"><div class="v-card-title">端接电阻排序对照（' + esc(swCfg.netName + ' → ' + swCfg.targetDesignator) + '）</div>' +
            '<div class="seg" id="ng-sw-seg">' +
              '<button class="' + (ngSweepTier === 'tierB' ? 'active' : '') + '" data-t="tierB">有损模型（推荐 ' + swB.ddrTuneProRecommendedOhm + ' Ω）</button>' +
              '<button class="' + (ngSweepTier === 'tierA' ? 'active' : '') + '" data-t="tierA">无损模型（推荐 ' + swA.ddrTuneProRecommendedOhm + ' Ω）</button>' +
            '</div>' +
          '</div>' +
          '<div class="sweep-svg-box">' + buildSweepCompareSvg(swObj) + '</div>' +
        '</div>';
    }

    root.innerHTML =
      '<div class="v-head"><h1>验证中心</h1><p>独立分列时序计算、格式检查与嘉立创 EDA 原生复验三维度记录，并汇总 ngspice-47 交叉仿真与开源硬件核验结果（DDR-TunePro ' + esc((!statusCorrupt && st.toolVersion) || 'v1.2.1') + '）。</p></div>' +
      corruptBanner +
      '<div class="v-kpis">' +
        '<div class="v-kpi"><div class="k">格式检查</div><div class="v" data-kpi="format" style="color:' + kpiCol(fmtSummary.tone) + '">' + esc(fmtSummary.kpiLabel || fmtSummary.label) + '</div><div class="s">' + esc(fmtSummary.kpiSub || fmtSummary.detail || fmtSummary.sub || '') + '</div></div>' +
        '<div class="v-kpi"><div class="k">EDA 原生复验</div><div class="v" data-kpi="native" style="color:' + kpiCol(natSummary.tone) + '">' + esc(natSummary.kpiLabel || natSummary.label) + '</div><div class="s">' + esc(natSummary.kpiSub || natSummary.detail || natSummary.sub || '') + '</div></div>' +
        '<div class="v-kpi"><div class="k">SPICE 最大 t50 差</div><div class="v" style="color:var(--accent)">' + (d ? d.tierA_maxAbsDeltaT50Ps + ' ps' : '—') + '</div><div class="s">' + (d ? d.scenarioCount + ' 通道无损核对照' + (d.generatedAt ? ' · ' + esc(String(d.generatedAt).slice(0, 10)) : '') : '未加载') + '</div></div>' +
        '<div class="v-kpi"><div class="k">开源硬件实板</div><div class="v">' + (extBoards.length ? extBoards.length + ' 块' : '未加载') + '</div><div class="s">' + (extBoards.length ? extBoards.map((b) => esc(b.specLabel)).join(' / ') : '需核验记录文件') + '</div></div>' +
      '</div>' +

      '<div class="v-card">' +
        '<div class="v-card-head"><div class="v-card-title">基准工程验证状态</div></div>' +
        '<div class="tbl-wrap"><table class="v-tbl"><thead><tr><th>示例</th><th>标准</th><th>时序计算</th><th>格式检查</th><th>EDA 原生复验</th><th></th></tr></thead><tbody>' + benchRows + '</tbody></table></div>' +
      '</div>' +

      '<div class="v-card">' +
        '<div class="v-card-head"><div class="v-card-title">第三方开源硬件验证矩阵（实时读取审计文件）</div></div>' +
        '<div class="tbl-wrap"><table class="v-tbl"><thead><tr><th>开源硬件</th><th>协议</th><th>规格与规模</th><th>提取网络</th><th>格式检查</th><th></th></tr></thead><tbody>' + extRows + '</tbody></table></div>' +
      '</div>' +

      ngHtml +

      '<div class="scope-box"><b>验证范围说明：</b>时序计算通过不代表格式检查或 EDA 原生复验通过；ngspice-47 交叉验证基于同一提取等效电路，用于核验数值求解一致性，不代表实物示波器测量或三维全波电磁仿真；各案例的 5 工艺角敏感性分析可在「工程分析 → 工程详情」中查看。</div>';

    root.querySelectorAll('.open-case-btn').forEach((b) => {
      b.addEventListener('click', () => {
        switchPillar('analysis');
        activateCase(b.dataset.cid);
      });
    });
    root.querySelectorAll('#ng-tier-seg button').forEach((b) => {
      b.addEventListener('click', () => { ngTier = b.dataset.t; renderVerifyCenter(); });
    });
    root.querySelectorAll('#ng-sw-seg button').forEach((b) => {
      b.addEventListener('click', () => { ngSweepTier = b.dataset.t; renderVerifyCenter(); });
    });
  }

  async function loadLiveStatus() {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      liveStatus = await res.json();
    } catch {
      liveStatus = { statusValid: false };
    }
    updateEngPills(activeCaseId);
  }

  // Single-Project Tune Command Dialog
  const tuneDlg = document.getElementById('tune-dlg');
  const tuneBasicEl = document.getElementById('tune-cmd-basic');
  const tuneVerifyEl = document.getElementById('tune-cmd-verify');
  const tuneCopyMsg = document.getElementById('tune-copy-msg');
  document.getElementById('btn-tune-guide').addEventListener('click', () => {
    const cfg = CASES[activeCaseId] || CASES.case3;
    const src = cfg.srcPath || 'examples/case3_lpddr4_crosslayer_trap';
    const out = cfg.outHint || './output/case3-review';
    const quotedSrc = src.indexOf(' ') >= 0 ? '"' + src + '"' : src;
    tuneBasicEl.textContent = 'node bin/ddr-tunepro.mjs tune ' + quotedSrc + ' --out ' + out;
    tuneVerifyEl.textContent = 'node bin/ddr-tunepro.mjs tune ' + quotedSrc + ' --out ' + out + '-verified --verify';
    tuneCopyMsg.textContent = '输出到独立新目录，保留原工程不变。';
    tuneDlg.showModal();
  });
  document.getElementById('btn-close-tune').addEventListener('click', () => tuneDlg.close());
  document.getElementById('btn-ok-tune').addEventListener('click', () => tuneDlg.close());
  tuneDlg.addEventListener('click', (e) => { if (e.target === tuneDlg) tuneDlg.close(); });
  document.getElementById('btn-copy-tune').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(tuneBasicEl.textContent);
      tuneCopyMsg.textContent = '已复制到剪贴板。';
    } catch {
      tuneCopyMsg.textContent = '请手动选中上方命令复制。';
    }
  });

  // Boot
  initDemo();
  loadLiveStatus();
})();
</script>
</body>
</html>`;

export function createWorkbenchServer({
  outputRoot = defaultOutputRoot,
  ngspiceJsonPath = defaultNgspiceJsonPath,
  benchmarkSummaryPath = defaultBenchmarkSummaryPath
} = {}) {
  const liveReports = new Map();

  function storeLiveReport(result) {
    const html = generateHtmlReport({
      project: result.project,
      beforeAnalysis: result.analysisPublic,
      sensitivity: result.sensitivity
    });
    const id = crypto.randomBytes(6).toString('hex');
    liveReports.set(id, html);
    if (liveReports.size > 16) {
      const oldestKey = liveReports.keys().next().value;
      liveReports.delete(oldestKey);
    }
    const timing = classifyTimingStatus({ status: result.analysisPublic.summary.status });
    return {
      id,
      projectName: result.analysisPublic.projectName,
      profile: result.analysisPublic.profile.name,
      status: result.analysisPublic.summary.status,
      timing,
      ddrNetCount: result.analysisPublic.summary.ddrNetCount,
      reportUrl: `/live-report/${id}.html`
    };
  }

  return http.createServer((req, res) => {
    const cleanUrl = decodeURIComponent((req.url || '/').split('?')[0]);

    if (cleanUrl === '/' || cleanUrl === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(indexHtml);
      return;
    }
    if (cleanUrl === '/favicon.ico') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
      res.end(FAVICON_SVG);
      return;
    }
    if (cleanUrl === '/api/demo-data') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(JSON.stringify(buildDemoPayload({ outputRoot, summaryPath: benchmarkSummaryPath })));
      return;
    }
    if (cleanUrl === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(
        JSON.stringify(
          buildLiveStatusPayload({
            summaryPath: benchmarkSummaryPath,
            ngPath: ngspiceJsonPath,
            outputRoot
          })
        )
      );
      return;
    }
    if (cleanUrl === '/api/ngspice') {
      if (!fs.existsSync(ngspiceJsonPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'ngspice-crosscheck.json not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      fs.createReadStream(ngspiceJsonPath).pipe(res);
      return;
    }
    if (cleanUrl === '/api/benchmarks') {
      if (!fs.existsSync(benchmarkSummaryPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'benchmark-summary.json not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      fs.createReadStream(benchmarkSummaryPath).pipe(res);
      return;
    }
    if (cleanUrl === '/api/analyze-local' && req.method === 'POST') {
      const chunks = [];
      let totalBytes = 0;
      req.on('data', (chunk) => {
        chunks.push(chunk);
        totalBytes += chunk.length;
        if (totalBytes > 32768) req.destroy();
      });
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        try {
          const parsed = JSON.parse(body || '{}');
          let rawPath = String(parsed.projectPath || '').trim();
          if ((rawPath.startsWith('"') && rawPath.endsWith('"')) || (rawPath.startsWith("'") && rawPath.endsWith("'"))) {
            rawPath = rawPath.slice(1, -1).trim();
          }
          if (!rawPath) {
            throw new Error('请输入本地工程目录或 .epcb2 文件路径。');
          }
          const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(REPO_ROOT, rawPath);
          if (!fs.existsSync(resolved)) {
            throw new Error('指定的本地路径不存在，请检查目录或文件路径是否正确。');
          }
          const stat = fs.statSync(resolved);
          if (stat.isFile()) {
            const lower = resolved.toLowerCase();
            if (!lower.endsWith('.epcb2') && !lower.endsWith('.eprj3')) {
              throw new Error('不支持的文件类型：请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。');
            }
          }
          const netRules = parsed.netPrefix ? { stripPrefixes: [String(parsed.netPrefix)] } : null;
          const result = analyzeProjectFromPath(resolved, {
            profile: parsed.profile || 'auto',
            netRules,
            sensitivity: true
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(storeLiveReport(result)));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: sanitizeUserErrorMessage(err) }));
        }
      });
      return;
    }
    if (cleanUrl === '/api/analyze-upload' && req.method === 'POST') {
      const chunks = [];
      let totalBytes = 0;
      req.on('data', (chunk) => {
        chunks.push(chunk);
        totalBytes += chunk.length;
        if (totalBytes > 25 * 1024 * 1024) req.destroy();
      });
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let tmpDir = null;
        try {
          const parsed = JSON.parse(body || '{}');
          const rawName = path.basename(String(parsed.fileName || '')).trim();
          const lower = rawName.toLowerCase();
          if (lower.endsWith('.eprj3')) {
            throw new Error('请粘贴完整工程目录，或选择 pcb 文件夹中的 .epcb2 文件。');
          }
          if (!rawName || !lower.endsWith('.epcb2')) {
            throw new Error('仅支持上传单个 .epcb2 单板文件；完整工程请粘贴本地工程目录。');
          }
          const content = String(parsed.content || '');
          if (!content.trim()) {
            throw new Error('上传的 .epcb2 文件为空，无法执行分析。');
          }
          if (!content.includes('"DOCHEAD"') || !content.includes('||')) {
            throw new Error('文件格式无效：未在所选文件中检测到有效的嘉立创 EDA PCB 数据。');
          }
          tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ddrtune_upload_'));
          const safeBase = rawName.replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_');
          const tmpFile = path.join(tmpDir, safeBase);
          fs.writeFileSync(tmpFile, content, 'utf8');
          const netRules = parsed.netPrefix ? { stripPrefixes: [String(parsed.netPrefix)] } : null;
          const result = analyzeProjectFromPath(tmpFile, {
            profile: parsed.profile || 'auto',
            netRules,
            sensitivity: true
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(storeLiveReport(result)));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: sanitizeUserErrorMessage(err) }));
        } finally {
          if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      });
      return;
    }
    if (cleanUrl.startsWith('/live-report/') && cleanUrl.endsWith('.html')) {
      const id = cleanUrl.slice('/live-report/'.length, -'.html'.length);
      const html = liveReports.get(id);
      if (!html) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Live report expired or not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(html);
      return;
    }

    const filePath = path.resolve(outputRoot, '.' + cleanUrl);
    if (!filePath.startsWith(outputRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><meta charset="utf-8"><body style="background:#f4f6f8;color:#152536;font-family:sans-serif;padding:32px">' +
        '<h3>未找到报告文件：' + cleanUrl + '</h3>' +
        '<p>如刚克隆仓库，请先运行 <code>npm run benchmarks:run</code> 与 <code>npm run external:reports</code> 生成全部离线报告。</p></body>'
      );
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

export function startWorkbenchServer({ port = 18765, host = '127.0.0.1' } = {}) {
  const srv = createWorkbenchServer();
  srv.listen(port, host, () => {
    console.log(`DDR-TunePro Workbench listening on http://${host}:${port}`);
  });
  return srv;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const portIdx = process.argv.indexOf('--port');
  const port = portIdx >= 0 ? Number(process.argv[portIdx + 1]) || 18765 : 18765;
  startWorkbenchServer({ port });
}

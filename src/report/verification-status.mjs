/**
 * Unified 3-Dimension Verification Status Classifier (Timing / Format Check / Native EDA).
 *
 * Strict engineering evidence invariants:
 * 1. Never conflate timing calculation, format validation, and native JLCEDA Pro reopen verification.
 * 2. Never default missing counts (`errorCount`, `drcCount`, `ratlineCount`, `pourCount`,
 *    `rebuiltPouredCount`) to `0` — incomplete pass claims MUST return `INCOMPLETE` (warn).
 * 3. Reject every contradiction (`status: PASS` with `drcState !== 'passed'`, `rebuiltPouredCount < pourCount`,
 *    `drcCount > 0`, `ok: true` with `errorCount > 0`, or summary `timingAfter: PASS` vs detail `FAIL` /
 *    over-budget skew / split-plane errors) as red `FAILED` / `INVALID` with explicit cause & numbers.
 * 4. Suite aggregates enforce fixed canonical benchmark case IDs, preserve total denominator,
 *    and flag duplicate or unknown case IDs as `INVALID` (red) consistently on both API and UI.
 */

export const CANONICAL_BENCHMARK_CASES = [
  'case1_ddr3l_flyby_6layer',
  'case2_ddr3_tbranch_termination',
  'case3_lpddr4_crosslayer_trap',
  'case4_adversarial_split_congested'
];

export const CANONICAL_BENCHMARK_META = {
  case1_ddr3l_flyby_6layer: { projectName: 'ddr3l-flyby-6layer', profile: 'DDR3L-1600' },
  case2_ddr3_tbranch_termination: { projectName: 'ddr3-tbranch-term', profile: 'DDR3L-1600' },
  case3_lpddr4_crosslayer_trap: { projectName: 'lpddr4-crosslayer-trap', profile: 'LPDDR4-3200' },
  case4_adversarial_split_congested: { projectName: 'ddr4-adversarial-blocked', profile: 'DDR4-2400' }
};

const EXPLICIT_PASS_STATUSES = new Set(['PASS', 'PASSED']);
const KNOWN_UNAVAILABLE_STATUSES = new Set(['BRIDGE_OFFLINE', 'CLI_NOT_FOUND', 'UNAVAILABLE']);
const KNOWN_NOT_RUN_STATUSES = new Set(['SKIPPED', 'NOT_RUN']);

export function isNonNegInt(x) {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0;
}

function r2(x) {
  return Math.round((Number(x) || 0) * 100) / 100;
}

export function classifyTimingStatus(input = {}, options = {}) {
  if (!input || typeof input !== 'object') {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '状态记录异常',
      shortLabel: '记录异常',
      reason: '缺少有效时序判定记录',
      actualPs: null,
      limitPs: null,
      excessPs: null,
      contradictory: false
    };
  }

  if (options.identityMismatch) {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '明细归属冲突',
      shortLabel: '归属冲突',
      reason: options.reason || '汇总条目与关联明细的工程身份或适用标准不一致，禁止引用，请重新生成',
      actualPs: null,
      limitPs: null,
      excessPs: null,
      contradictory: true
    };
  }

  if (options.missingTimestamp) {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '批次时间缺失',
      shortLabel: '批次缺失',
      reason: options.reason || '摘要或明细缺少 generatedAt 时间戳，无法确认属于同一批次，请重新运行验证',
      actualPs: null,
      limitPs: null,
      excessPs: null,
      contradictory: true
    };
  }

  if (options.batchMismatch) {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '摘要与明细批次不匹配',
      shortLabel: '批次冲突',
      reason: options.reason || '汇总记录与单工程明细生成时间不一致，禁止跨批次拼接，请重新运行验证',
      actualPs: null,
      limitPs: null,
      excessPs: null,
      contradictory: true
    };
  }

  const rawStatus = input.status ?? input.timingAfter ?? null;
  if (rawStatus === 'NOT_RUN' || rawStatus === 'MISSING') {
    return {
      state: 'NOT_RUN',
      tone: 'neutral',
      label: '未生成',
      shortLabel: '未生成',
      reason: options.reason || '尚未生成该基准工程的分析结果',
      actualPs: null,
      limitPs: null,
      excessPs: null,
      contradictory: false
    };
  }

  // Evaluate worst applicable metric across provided constraint list (or single actualPs/limitPs)
  const metricList = Array.isArray(options.metrics) ? [...options.metrics] : [];
  if (typeof options.actualPs === 'number' && Number.isFinite(options.actualPs) && typeof options.limitPs === 'number' && Number.isFinite(options.limitPs)) {
    metricList.push({
      name: options.metricName || '主约束',
      actualPs: options.actualPs,
      limitPs: options.limitPs
    });
  }

  let worstOver = null;
  for (const m of metricList) {
    if (typeof m?.actualPs !== 'number' || !Number.isFinite(m.actualPs)) continue;
    if (typeof m?.limitPs !== 'number' || !Number.isFinite(m.limitPs) || m.limitPs <= 0) continue;
    const ex = r2(m.actualPs - m.limitPs);
    if (ex > 0.01 && (!worstOver || ex > worstOver.excessPs)) {
      worstOver = { name: m.name || '时序约束', actualPs: r2(m.actualPs), limitPs: r2(m.limitPs), excessPs: ex };
    }
  }

  const firstMetric = metricList.find((m) => typeof m?.actualPs === 'number' && typeof m?.limitPs === 'number') || null;
  const actualPs = worstOver ? worstOver.actualPs : (firstMetric ? r2(firstMetric.actualPs) : null);
  const limitPs = worstOver ? worstOver.limitPs : (firstMetric ? r2(firstMetric.limitPs) : null);
  const excessPs = worstOver ? worstOver.excessPs : (actualPs !== null && limitPs !== null ? r2(actualPs - limitPs) : null);
  const overBudget = Boolean(worstOver);

  const detailVerdictStatus = options.detailVerdictStatus ?? null;
  const detailAfterStatus = options.detailAfterStatus ?? null;
  if (detailVerdictStatus && detailAfterStatus && detailVerdictStatus !== detailAfterStatus) {
    return {
      state: 'FAIL',
      tone: 'err',
      label: '明细内部冲突',
      shortLabel: '明细内部冲突',
      reason: `同份明细判定冲突：verdicts.timingAfter=${detailVerdictStatus} 与 after.status=${detailAfterStatus} 不一致，请重新生成`,
      actualPs,
      limitPs,
      excessPs,
      contradictory: true
    };
  }

  const metricConflicts = Array.isArray(options.metricConflicts) ? options.metricConflicts : [];
  if (metricConflicts.length > 0) {
    const desc = metricConflicts
      .map((c) => `${c.name}（摘要 ${Number(c.summaryPs).toFixed(2)} ps vs 明细 ${Number(c.detailPs).toFixed(2)} ps）`)
      .join('；');
    return {
      state: 'FAIL',
      tone: 'err',
      label: '摘要与明细数值冲突',
      shortLabel: '数值冲突',
      reason: `同批次指标不一致：${desc}，请重新生成`,
      actualPs,
      limitPs,
      excessPs,
      contradictory: true
    };
  }

  const detailStatus = detailAfterStatus || detailVerdictStatus || options.detailStatus || null;
  const splitNets = isNonNegInt(options.splitCrossingNetCount) ? options.splitCrossingNetCount : 0;
  const errCount = isNonNegInt(options.errorCount) ? options.errorCount : 0;
  const discNets = isNonNegInt(options.disconnectedNetCount) ? options.disconnectedNetCount : 0;
  const hasDetailError = detailStatus === 'FAIL' || overBudget || splitNets > 0 || errCount > 0 || discNets > 0;
  const explicitReason = options.reason || input.inconclusiveReason || input.reason || null;

  // Contradiction: summary claims PASS while detail / measurements show FAIL or INCONCLUSIVE
  if (rawStatus === 'PASS' && (hasDetailError || detailStatus === 'INCONCLUSIVE')) {
    const parts = [];
    if (detailStatus && detailStatus !== 'PASS') parts.push(`摘要标 PASS，明细为 ${detailStatus}`);
    else parts.push('摘要标 PASS，但实测指标超限');
    if (overBudget) {
      parts.push(`实值 ${actualPs.toFixed(2)} ps，上限 ${limitPs} ps，超出 ${excessPs.toFixed(2)} ps`);
    }
    if (splitNets > 0) parts.push(`跨分割 ${splitNets} 网`);
    if (discNets > 0) parts.push(`断路 ${discNets} 网`);
    return {
      state: 'FAIL',
      tone: 'err',
      label: '摘要与明细冲突',
      shortLabel: '摘要与明细冲突',
      reason: parts.join('：'),
      actualPs,
      limitPs,
      excessPs,
      contradictory: true
    };
  }

  // Reverse contradiction: summary claims FAIL while same-batch detail cleanly reports PASS with no errors
  if (rawStatus === 'FAIL' && detailStatus === 'PASS' && !overBudget && splitNets === 0 && errCount === 0 && discNets === 0) {
    return {
      state: 'FAIL',
      tone: 'err',
      label: '摘要与明细冲突',
      shortLabel: '摘要与明细冲突',
      reason: '摘要标 FAIL，同批次明细标 PASS，请重新运行验证',
      actualPs,
      limitPs,
      excessPs,
      contradictory: true
    };
  }

  if (rawStatus === 'INCONCLUSIVE' || detailStatus === 'INCONCLUSIVE') {
    return {
      state: 'INCONCLUSIVE',
      tone: 'warn',
      label: '无法判定',
      shortLabel: '无法判定',
      reason: explicitReason || '缺少必要参考信号（如 DQS / CK 或差分对不完整）',
      actualPs,
      limitPs,
      excessPs,
      contradictory: false
    };
  }

  if (rawStatus === 'FAIL' || overBudget) {
    let reason = explicitReason;
    if (!reason) {
      const parts = [];
      if (overBudget) {
        parts.push(`实值 ${actualPs.toFixed(2)} ps，上限 ${limitPs} ps，超出 ${excessPs.toFixed(2)} ps`);
      }
      if (splitNets > 0) parts.push(`跨分割 ${splitNets} 网`);
      if (discNets > 0) parts.push(`断路 ${discNets} 网`);
      reason = parts.length > 0 ? parts.join('；') : '存在超限项或参考面跨分割';
    }
    return {
      state: 'FAIL',
      tone: 'err',
      label: '存在时序超限',
      shortLabel: '时序超限',
      reason,
      actualPs,
      limitPs,
      excessPs,
      contradictory: false
    };
  }

  if (rawStatus === 'PASS') {
    if (options.requireEvidence) {
      const missingParts = [];
      if (options.hasProfile === false) missingParts.push('适用 DDR 标准');
      if (options.hasDetail === false && options.hasMeasuredEvidence === false) {
        missingParts.push('关键时序实值与同批次明细');
      }
      if (missingParts.length > 0) {
        return {
          state: 'INCOMPLETE',
          tone: 'warn',
          label: '证据不足',
          shortLabel: '证据不足',
          reason: `缺少${missingParts.join('、')}，无法确认通过，请重新生成`,
          actualPs,
          limitPs,
          excessPs,
          contradictory: false
        };
      }
    }
    return {
      state: 'PASS',
      tone: 'ok',
      label: '时序计算通过',
      shortLabel: '时序通过',
      reason: limitPs !== null ? `符合 ≤ ${limitPs} ps 限值` : null,
      actualPs,
      limitPs,
      excessPs,
      contradictory: false
    };
  }

  return {
    state: 'INVALID',
    tone: 'err',
    label: '状态记录异常',
    shortLabel: '记录异常',
    reason: rawStatus ? `无法识别的时序状态：${String(rawStatus)}` : '缺少有效时序判定记录',
    actualPs,
    limitPs,
    excessPs,
    contradictory: false
  };
}

export function classifyFormatCheck(formatCheck) {
  if (formatCheck === null || formatCheck === undefined) {
    return {
      state: 'NOT_RUN',
      tone: 'neutral',
      label: '未检查',
      shortLabel: '未检查',
      errorCount: null,
      warningCount: null,
      checkedAt: null,
      reason: '本次未执行格式检查'
    };
  }

  if (typeof formatCheck !== 'object' || typeof formatCheck.ok !== 'boolean') {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '格式记录异常',
      shortLabel: '记录异常',
      errorCount: null,
      warningCount: null,
      checkedAt: null,
      reason: '格式检查数据结构损坏，请重新验证'
    };
  }

  const errorCount = isNonNegInt(formatCheck.errorCount) ? formatCheck.errorCount : null;
  const warningCount = isNonNegInt(formatCheck.warningCount) ? formatCheck.warningCount : null;
  const checkedAt = formatCheck.checkedAt || null;

  if (formatCheck.ok === true && errorCount !== null && errorCount > 0) {
    return {
      state: 'FAILED',
      tone: 'err',
      label: `格式检查失败（${errorCount} 处错误，记录矛盾）`,
      shortLabel: `失败（${errorCount} 错）`,
      errorCount,
      warningCount,
      checkedAt,
      contradictory: true,
      reason: `ok=true 与 errorCount=${errorCount} 矛盾，请重新验证`
    };
  }

  if (formatCheck.ok === false || (errorCount !== null && errorCount > 0)) {
    const label = errorCount !== null && errorCount > 0
      ? `格式检查失败（${errorCount} 处错误）`
      : '格式检查失败';
    const shortLabel = errorCount !== null && errorCount > 0
      ? `失败（${errorCount} 错）`
      : '格式检查失败';
    return {
      state: 'FAILED',
      tone: 'err',
      label,
      shortLabel,
      errorCount,
      warningCount,
      checkedAt,
      reason: formatCheck.reason || label
    };
  }

  // Strict evidence completeness: NEVER fill missing errorCount with 0!
  if (errorCount === null) {
    return {
      state: 'INCOMPLETE',
      tone: 'warn',
      label: '格式记录不完整',
      shortLabel: '记录不完整',
      errorCount: null,
      warningCount,
      checkedAt,
      missingFields: ['errorCount'],
      reason: '缺少 errorCount 非负整数计数，无法确认零错误，请重新验证'
    };
  }

  return {
    state: 'PASSED',
    tone: 'ok',
    label: '0 错误',
    shortLabel: '0 错误',
    errorCount: 0,
    warningCount: warningCount ?? 0,
    checkedAt,
    reason: null
  };
}

export function summarizeSuiteFormatCheck(caseFormatClassifications, meta = {}) {
  const list = Array.isArray(caseFormatClassifications) ? caseFormatClassifications : [];
  const duplicateCaseIds = Array.isArray(meta.duplicateCaseIds) ? meta.duplicateCaseIds : [];
  const unknownCaseIds = Array.isArray(meta.unknownCaseIds) ? meta.unknownCaseIds : [];
  const missingCaseIds = Array.isArray(meta.missingCaseIds) ? meta.missingCaseIds : [];
  const total = Math.max(isNonNegInt(meta.expectedCount) ? meta.expectedCount : 0, list.length);

  let passed = 0;
  let failed = 0;
  let invalid = 0;
  let incomplete = 0;
  let notRun = 0;
  let totalErrors = 0;

  for (const c of list) {
    if (c?.state === 'PASSED') passed++;
    else if (c?.state === 'FAILED') {
      failed++;
      if (isNonNegInt(c.errorCount)) totalErrors += c.errorCount;
    } else if (c?.state === 'INVALID') invalid++;
    else if (c?.state === 'INCOMPLETE') incomplete++;
    else notRun++;
  }
  if (list.length < total) notRun += total - list.length;

  if (duplicateCaseIds.length > 0 || unknownCaseIds.length > 0) {
    const reasons = [];
    if (duplicateCaseIds.length > 0) reasons.push(`重复案例：${duplicateCaseIds.join('、')}`);
    if (unknownCaseIds.length > 0) reasons.push(`未知案例：${unknownCaseIds.join('、')}`);
    if (missingCaseIds.length > 0) reasons.push(`缺失 ${missingCaseIds.length} 例`);
    return {
      state: 'INVALID',
      tone: 'err',
      label: `记录异常（${passed}/${total} 有效）`,
      kpiLabel: '记录异常',
      kpiSub: `${passed}/${total} 有效；${reasons.join('；')}，请重新运行 benchmark`,
      detail: `${reasons.join('；')}，请重新运行 benchmark`,
      total,
      passed,
      failed,
      invalid: invalid + duplicateCaseIds.length + unknownCaseIds.length,
      incomplete,
      notRun,
      totalErrors
    };
  }

  if (total === 0) {
    return {
      state: 'NOT_RUN',
      tone: 'neutral',
      label: '尚未检查',
      kpiLabel: '尚未检查',
      kpiSub: '未找到格式检查记录',
      detail: '未找到格式检查记录',
      total: 0,
      passed: 0,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      notRun: 0,
      totalErrors: 0
    };
  }

  if (failed > 0 || invalid > 0) {
    const parts = [`${passed}/${total} 通过`];
    if (failed > 0) parts.push(`${failed} 例失败`);
    if (invalid > 0) parts.push(`${invalid} 例记录异常`);
    if (incomplete > 0) parts.push(`${incomplete} 例不完整`);
    if (notRun > 0) parts.push(`${notRun} 例未检查`);
    const onlyInvalid = failed === 0 && invalid > 0;
    return {
      state: onlyInvalid ? 'INVALID' : 'FAILED',
      tone: 'err',
      label: parts.join('，'),
      kpiLabel: onlyInvalid ? '记录异常' : '格式检查失败',
      kpiSub: parts.join('，'),
      detail: totalErrors > 0 ? `累计检出 ${totalErrors} 处格式错误` : '存在未通过或损坏的格式校验记录',
      total,
      passed,
      failed,
      invalid,
      incomplete,
      notRun,
      totalErrors
    };
  }

  if (incomplete > 0) {
    const parts = [`${passed}/${total} 通过`, `${incomplete} 例记录不完整`];
    if (notRun > 0) parts.push(`${notRun} 例未检查`);
    return {
      state: 'INCOMPLETE',
      tone: 'warn',
      label: parts.join('，'),
      kpiLabel: '记录不完整',
      kpiSub: `${parts.join('，')}，请重新验证`,
      detail: '缺少 errorCount 计数，请重新验证',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete,
      notRun,
      totalErrors: 0
    };
  }

  if (passed === total && missingCaseIds.length === 0) {
    return {
      state: 'PASSED',
      tone: 'ok',
      label: `${passed} / ${total} 通过`,
      kpiLabel: `${passed} / ${total} 通过`,
      kpiSub: '全部 0 错误（lceda-pro format validate）',
      detail: '全部 0 错误（lceda-pro format validate）',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      notRun: 0,
      totalErrors: 0
    };
  }

  if (passed > 0) {
    return {
      state: 'PARTIAL',
      tone: 'warn',
      label: `${passed}/${total} 通过，${notRun} 例未检查`,
      kpiLabel: `${passed}/${total} 通过`,
      kpiSub: `${notRun} 例未检查`,
      detail: '存在尚未执行格式检查或缺失的工程',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      notRun,
      totalErrors: 0
    };
  }

  return {
    state: 'NOT_RUN',
    tone: 'neutral',
    label: '尚未检查',
    kpiLabel: '尚未检查',
    kpiSub: '当前离线报告尚未执行格式检查',
    detail: '当前离线报告尚未执行格式检查',
    total,
    passed: 0,
    failed: 0,
    invalid: 0,
    incomplete: 0,
    notRun,
    totalErrors: 0
  };
}

export function classifyCaseNativeVerify(headlessVerify, fallbackStatus = 'SKIPPED') {
  if (headlessVerify !== null && headlessVerify !== undefined && typeof headlessVerify !== 'object') {
    return {
      state: 'INVALID',
      tone: 'err',
      label: '复验记录异常',
      shortLabel: '记录异常',
      rawStatus: 'CORRUPT',
      drcState: null,
      drcCount: null,
      ratlineCount: null,
      pourCount: null,
      rebuiltPouredCount: null,
      verifiedAt: null,
      reason: '原生复验数据结构损坏，请重新验证'
    };
  }

  const rawStatus = headlessVerify?.status || fallbackStatus || 'SKIPPED';
  const drcState = typeof headlessVerify?.drcState === 'string' && headlessVerify.drcState.trim()
    ? headlessVerify.drcState.trim()
    : null;
  const drcCount = isNonNegInt(headlessVerify?.drcCount) ? headlessVerify.drcCount : null;
  const ratlineCount = isNonNegInt(headlessVerify?.ratlineCount) ? headlessVerify.ratlineCount : null;
  const pourCount = isNonNegInt(headlessVerify?.pourCount) ? headlessVerify.pourCount : null;
  const rebuiltPouredCount = isNonNegInt(headlessVerify?.rebuiltPouredCount) ? headlessVerify.rebuiltPouredCount : null;
  const verifiedAt = headlessVerify?.verifiedAt || null;

  if (KNOWN_UNAVAILABLE_STATUSES.has(rawStatus)) {
    return {
      state: 'UNAVAILABLE',
      label: rawStatus === 'CLI_NOT_FOUND' ? '环境不可用（未检测到 EDA CLI）' : '环境不可用（EDA 未连接）',
      shortLabel: '环境不可用',
      tone: 'warn',
      rawStatus,
      drcState,
      drcCount,
      ratlineCount,
      pourCount,
      rebuiltPouredCount,
      verifiedAt,
      reason: headlessVerify?.reason || (rawStatus === 'CLI_NOT_FOUND' ? '未检测到本地 lceda-pro CLI' : '本地嘉立创 EDA 桌面端桥接未连接')
    };
  }

  const hasDrcViolation = drcCount !== null && drcCount > 0;
  const hasRatlineViolation = ratlineCount !== null && ratlineCount > 0;
  const badDrcState = drcState !== null && drcState !== 'passed';
  const pourIncomplete = pourCount !== null && pourCount > 0 && rebuiltPouredCount !== null && rebuiltPouredCount < pourCount;
  // STRICT WHITELIST: ONLY explicit PASS / PASSED status may enter the pass path — NEVER promote UNKNOWN status via ok=true!
  const claimsPass = EXPLICIT_PASS_STATUSES.has(rawStatus);

  const explicitFailStatus =
    rawStatus === 'FAIL' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'DRC_FAILED' ||
    rawStatus === 'RATLINE_FAILED' ||
    rawStatus === 'DRC_OR_RATLINE_ISSUES' ||
    rawStatus === 'COPPER_REBUILD_INCOMPLETE' ||
    rawStatus === 'COPPER_REBUILD_FAILED' ||
    rawStatus === 'INVALID_PAYLOAD' ||
    rawStatus === 'INVOKE_FAILED' ||
    rawStatus === 'FORMAT_INVALID' ||
    rawStatus === 'ERROR' ||
    /^UNVERIFIED_/.test(String(rawStatus));

  const isUnknownStatus =
    !claimsPass &&
    !explicitFailStatus &&
    !KNOWN_NOT_RUN_STATUSES.has(rawStatus) &&
    !KNOWN_UNAVAILABLE_STATUSES.has(rawStatus);

  if (isUnknownStatus) {
    return {
      state: 'INVALID',
      label: `复验状态异常（${String(rawStatus)}）`,
      shortLabel: '记录异常',
      tone: 'err',
      rawStatus: String(rawStatus),
      drcState,
      drcCount,
      ratlineCount,
      pourCount,
      rebuiltPouredCount,
      verifiedAt,
      contradictory: headlessVerify?.ok === true,
      reason: `原生复验状态为未知值（${String(rawStatus)}），禁止提升为通过，请重新验证`
    };
  }

  const contradictory =
    (claimsPass && (hasDrcViolation || hasRatlineViolation || badDrcState || pourIncomplete || explicitFailStatus || headlessVerify?.ok === false)) ||
    (rawStatus === 'PASS' && headlessVerify?.ok === false);

  const explicitFail =
    contradictory ||
    headlessVerify?.ok === false ||
    explicitFailStatus ||
    hasDrcViolation ||
    hasRatlineViolation ||
    badDrcState ||
    pourIncomplete;

  if (explicitFail) {
    const details = [];
    if (hasDrcViolation) details.push(`DRC ${drcCount} 项`);
    if (hasRatlineViolation) details.push(`飞线 ${ratlineCount} 条`);
    if (badDrcState) details.push(`DRC 状态 ${drcState}`);
    if (pourIncomplete) details.push(`铺铜 ${rebuiltPouredCount}/${pourCount}`);

    let label = 'EDA 原生复验失败';
    let shortLabel = '复验失败';
    if (contradictory && (badDrcState || pourIncomplete)) {
      label = `记录矛盾（${details.join('，')}）`;
      shortLabel = pourIncomplete ? `记录矛盾（铺铜 ${rebuiltPouredCount}/${pourCount}）` : `记录矛盾（DRC ${drcState}）`;
    } else if (hasDrcViolation && hasRatlineViolation) {
      label = `检出 ${drcCount} 项 DRC / ${ratlineCount} 飞线`;
      shortLabel = label;
    } else if (hasDrcViolation) {
      label = `检出 ${drcCount} 项 DRC 违规`;
      shortLabel = label;
    } else if (hasRatlineViolation) {
      label = `检出 ${ratlineCount} 条飞线`;
      shortLabel = label;
    } else if (pourIncomplete) {
      label = `复验失败（铺铜 ${rebuiltPouredCount}/${pourCount}）`;
      shortLabel = label;
    } else if (badDrcState) {
      label = `复验失败（DRC 状态 ${drcState}）`;
      shortLabel = label;
    } else if (rawStatus === 'COPPER_REBUILD_INCOMPLETE') {
      label = '复验失败（铺铜未完全重建）';
      shortLabel = label;
    } else if (contradictory) {
      label = '复验记录矛盾';
      shortLabel = label;
    }

    const reasonParts = [];
    if (contradictory) reasonParts.push(`原记录标 ${rawStatus} 但存在矛盾`);
    if (details.length > 0) reasonParts.push(details.join('，'));
    if (headlessVerify?.reason) reasonParts.push(headlessVerify.reason);

    return {
      state: 'FAILED',
      label,
      shortLabel,
      tone: 'err',
      rawStatus,
      drcState,
      drcCount,
      ratlineCount,
      pourCount,
      rebuiltPouredCount,
      verifiedAt,
      contradictory,
      pourIncomplete,
      reason: reasonParts.join('：') || label
    };
  }

  if (rawStatus === 'SKIPPED' || (!headlessVerify && !fallbackStatus)) {
    return {
      state: 'NOT_RUN',
      label: 'EDA 复验待执行',
      shortLabel: '待执行',
      tone: 'neutral',
      rawStatus,
      drcState,
      drcCount,
      ratlineCount,
      pourCount,
      rebuiltPouredCount,
      verifiedAt,
      reason: '当前离线报告尚未执行嘉立创 EDA 原生重开复验'
    };
  }

  if (claimsPass) {
    // STRICT EVIDENCE GATE: all counts & drcState & pour match MUST be explicitly present!
    const missingFields = [];
    if (drcState !== 'passed') missingFields.push('drcState');
    if (drcCount === null) missingFields.push('drcCount');
    if (ratlineCount === null) missingFields.push('ratlineCount');
    if (pourCount === null) missingFields.push('pourCount');
    if (pourCount !== null && pourCount > 0 && rebuiltPouredCount === null) missingFields.push('rebuiltPouredCount');

    if (!headlessVerify || typeof headlessVerify !== 'object' || headlessVerify.ok !== true || missingFields.length > 0) {
      return {
        state: 'INCOMPLETE',
        label: '复验记录不完整',
        shortLabel: '记录不完整',
        tone: 'warn',
        rawStatus,
        drcState,
        drcCount,
        ratlineCount,
        pourCount,
        rebuiltPouredCount,
        verifiedAt,
        missingFields,
        reason: `缺少关键字段（${missingFields.join('、') || 'headlessVerify'}），无法确认零违规通过，请重新验证`
      };
    }

    return {
      state: 'PASSED',
      label: `DRC 通过 (0)`,
      shortLabel: 'DRC 通过',
      tone: 'ok',
      rawStatus,
      drcState,
      drcCount: 0,
      ratlineCount: 0,
      pourCount,
      rebuiltPouredCount: rebuiltPouredCount ?? 0,
      verifiedAt,
      reason: null
    };
  }

  return {
    state: 'INVALID',
    label: '复验记录异常',
    shortLabel: '记录异常',
    tone: 'err',
    rawStatus: String(rawStatus),
    drcState,
    drcCount,
    ratlineCount,
    pourCount,
    rebuiltPouredCount,
    verifiedAt,
    reason: `无法识别的原生复验状态：${String(rawStatus)}`
  };
}

/**
 * Aggregate per-case native verification results across a benchmark suite with strict worst-case precedence:
 * INVALID (duplicate/unknown IDs) > FAILED > INCOMPLETE > UNAVAILABLE / PARTIAL > PASSED > NOT_RUN.
 */
export function summarizeSuiteNativeVerify(caseClassifications, meta = {}) {
  const list = Array.isArray(caseClassifications) ? caseClassifications : [];
  const duplicateCaseIds = Array.isArray(meta.duplicateCaseIds) ? meta.duplicateCaseIds : [];
  const unknownCaseIds = Array.isArray(meta.unknownCaseIds) ? meta.unknownCaseIds : [];
  const missingCaseIds = Array.isArray(meta.missingCaseIds) ? meta.missingCaseIds : [];
  const total = Math.max(isNonNegInt(meta.expectedCount) ? meta.expectedCount : 0, list.length);

  let passed = 0;
  let failed = 0;
  let invalid = 0;
  let incomplete = 0;
  let unavailable = 0;
  let notRun = 0;
  let totalDrcViolations = 0;
  let totalRatlines = 0;
  const pourFailDetails = [];
  let contradictoryCount = 0;

  for (const c of list) {
    if (c?.state === 'PASSED') passed++;
    else if (c?.state === 'FAILED') {
      failed++;
      if (isNonNegInt(c.drcCount) && c.drcCount > 0) totalDrcViolations += c.drcCount;
      if (isNonNegInt(c.ratlineCount) && c.ratlineCount > 0) totalRatlines += c.ratlineCount;
      if (c.contradictory) contradictoryCount++;
      if (c.pourIncomplete && isNonNegInt(c.pourCount) && isNonNegInt(c.rebuiltPouredCount)) {
        pourFailDetails.push(`铺铜 ${c.rebuiltPouredCount}/${c.pourCount}`);
      }
    } else if (c?.state === 'INVALID') invalid++;
    else if (c?.state === 'INCOMPLETE') incomplete++;
    else if (c?.state === 'UNAVAILABLE') unavailable++;
    else notRun++;
  }
  if (list.length < total) notRun += total - list.length;

  if (duplicateCaseIds.length > 0 || unknownCaseIds.length > 0) {
    const reasons = [];
    if (duplicateCaseIds.length > 0) reasons.push(`重复案例：${duplicateCaseIds.join('、')}`);
    if (unknownCaseIds.length > 0) reasons.push(`未知案例：${unknownCaseIds.join('、')}`);
    if (missingCaseIds.length > 0) reasons.push(`缺失 ${missingCaseIds.length} 例`);
    return {
      state: 'INVALID',
      tone: 'err',
      label: `记录异常（${passed}/${total} 有效）`,
      kpiLabel: '记录异常',
      kpiSub: `${passed}/${total} 有效；${reasons.join('；')}，请重新运行 benchmark --verify`,
      detail: `${reasons.join('；')}，请重新运行 benchmark --verify`,
      total,
      passed,
      failed,
      invalid: invalid + duplicateCaseIds.length + unknownCaseIds.length,
      incomplete,
      unavailable,
      notRun,
      totalDrcViolations,
      totalRatlines
    };
  }

  if (failed > 0 || invalid > 0) {
    const onlyInvalid = failed === 0 && invalid > 0;
    let label;
    let kpiLabel;
    if (totalDrcViolations > 0) {
      label = `检出 ${totalDrcViolations} 项 DRC 违规`;
      kpiLabel = `检出 ${totalDrcViolations} 项 DRC 违规`;
    } else if (totalRatlines > 0) {
      label = `检出 ${totalRatlines} 条飞线`;
      kpiLabel = `检出 ${totalRatlines} 条飞线`;
    } else if (contradictoryCount > 0 && pourFailDetails.length > 0) {
      label = `记录矛盾（${pourFailDetails[0]}）`;
      kpiLabel = '记录矛盾';
    } else if (pourFailDetails.length > 0) {
      label = `复验失败（${pourFailDetails[0]}）`;
      kpiLabel = '复验失败';
    } else if (contradictoryCount > 0) {
      label = '复验记录矛盾';
      kpiLabel = '记录矛盾';
    } else if (onlyInvalid) {
      label = `记录异常（${passed}/${total} 有效）`;
      kpiLabel = '记录异常';
    } else {
      label = `${failed + invalid}/${total} 复验失败`;
      kpiLabel = '复验失败';
    }
    const parts = [`${passed}/${total} 通过`];
    if (failed > 0) parts.push(`${failed} 例失败`);
    if (invalid > 0) parts.push(`${invalid} 例异常`);
    if (incomplete > 0) parts.push(`${incomplete} 例不完整`);
    if (unavailable > 0) parts.push(`${unavailable} 例环境不可用`);
    if (notRun > 0) parts.push(`${notRun} 例待执行`);
    if (pourFailDetails.length > 0) parts.unshift(pourFailDetails.join('、'));
    return {
      state: onlyInvalid ? 'INVALID' : 'FAILED',
      tone: 'err',
      label,
      kpiLabel,
      kpiSub: parts.join('，'),
      detail: parts.join('，'),
      total,
      passed,
      failed,
      invalid,
      incomplete,
      unavailable,
      notRun,
      totalDrcViolations,
      totalRatlines
    };
  }

  if (incomplete > 0) {
    const parts = [`${passed}/${total} 通过`, `${incomplete} 例记录不完整`];
    if (notRun > 0) parts.push(`${notRun} 例待执行`);
    return {
      state: 'INCOMPLETE',
      tone: 'warn',
      label: parts.join('，'),
      kpiLabel: '记录不完整',
      kpiSub: `${parts.join('，')}，请重新验证`,
      detail: '关键计数或铺铜/DRC 状态字段缺失，请重新验证',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete,
      unavailable,
      notRun,
      totalDrcViolations: 0,
      totalRatlines: 0
    };
  }

  if (total > 0 && passed === total && missingCaseIds.length === 0) {
    return {
      state: 'PASSED',
      tone: 'ok',
      label: `${passed}/${total} DRC 通过`,
      kpiLabel: `${passed}/${total} DRC 通过`,
      kpiSub: '全部通过原生重开、铺铜重建与 DRC',
      detail: '全部通过原生重开、铺铜重建与 DRC',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      unavailable: 0,
      notRun: 0,
      totalDrcViolations: 0,
      totalRatlines: 0
    };
  }

  if (unavailable > 0) {
    const label = passed > 0
      ? `${passed}/${total} 通过，${unavailable} 例环境不可用`
      : '环境不可用（EDA 未连接）';
    return {
      state: 'UNAVAILABLE',
      tone: 'warn',
      label,
      kpiLabel: passed > 0 ? `${passed}/${total} 通过` : 'EDA 未连接',
      kpiSub: passed > 0 ? `${unavailable} 例环境不可用` : '本地嘉立创 EDA 桌面端桥接未连接',
      detail: '本地嘉立创 EDA 桌面端桥接未连接',
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      unavailable,
      notRun,
      totalDrcViolations: 0,
      totalRatlines: 0
    };
  }

  if (passed > 0) {
    return {
      state: 'PARTIAL',
      tone: 'warn',
      label: `${passed}/${total} 通过，${notRun} 例待执行`,
      kpiLabel: `${passed}/${total} 通过`,
      kpiSub: `${notRun} 例待执行`,
      detail: `${notRun} 例尚未执行原生复验或缺失`,
      total,
      passed,
      failed: 0,
      invalid: 0,
      incomplete: 0,
      unavailable: 0,
      notRun,
      totalDrcViolations: 0,
      totalRatlines: 0
    };
  }

  return {
    state: 'NOT_RUN',
    tone: 'neutral',
    label: '待执行',
    kpiLabel: '待执行',
    kpiSub: '当前离线报告尚未执行 EDA 原生复验',
    detail: '当前离线报告尚未执行 EDA 原生复验',
    total,
    passed: 0,
    failed: 0,
    invalid: 0,
    incomplete: 0,
    unavailable: 0,
    notRun,
    totalDrcViolations: 0,
    totalRatlines: 0
  };
}

/**
 * Dynamically summarize an external open-source hardware board's REPAIR_AUDIT.json
 * without hardcoding file counts, track counts, or pass badges.
 */
export function summarizeExternalBoardAudit(auditJson) {
  if (!auditJson || typeof auditJson !== 'object') {
    return {
      available: false,
      repairedAt: null,
      format: { state: 'NOT_RUN', tone: 'neutral', label: '未核验', totalFiles: 0, passedFiles: 0, failedFiles: 0 },
      native: classifyCaseNativeVerify(null, 'SKIPPED'),
      counts: null
    };
  }

  const checks = Array.isArray(auditJson.nativeVerify?.formatChecks) ? auditJson.nativeVerify.formatChecks : [];
  const totalFiles = checks.length;
  let passedFiles = 0;
  let failedFiles = 0;
  let pcbOk = null;
  let pcbErrorCount = 0;
  let schTotal = 0;
  let schPassed = 0;
  let schFailed = 0;
  let schErrorCount = 0;

  for (const fc of checks) {
    const cls = classifyFormatCheck(fc);
    const ok = cls.state === 'PASSED';
    const errs = isNonNegInt(fc?.errorCount) ? fc.errorCount : (ok ? 0 : 1);
    const fileStr = String(fc?.file || '').toLowerCase();
    if (ok) passedFiles++;
    else failedFiles++;
    if (fileStr.endsWith('.epcb2')) {
      pcbOk = ok;
      pcbErrorCount += errs;
    } else if (fileStr.endsWith('.esch2')) {
      schTotal++;
      if (ok) schPassed++;
      else {
        schFailed++;
        schErrorCount += errs;
      }
    }
  }

  let format;
  if (totalFiles === 0) {
    format = { state: 'NOT_RUN', tone: 'neutral', label: '未检查', totalFiles: 0, passedFiles: 0, failedFiles: 0 };
  } else if (failedFiles === 0) {
    format = {
      state: 'PASSED',
      tone: 'ok',
      label: `${passedFiles}/${totalFiles} 0 错误`,
      totalFiles,
      passedFiles,
      failedFiles,
      pcbOk,
      pcbErrorCount,
      schTotal,
      schPassed,
      schFailed,
      schErrorCount
    };
  } else if (pcbOk === true && schFailed > 0) {
    format = {
      state: 'PARTIAL',
      tone: 'warn',
      label: `PCB 0 错 · 原理图 ${schPassed}/${schTotal} 通过（${schFailed} 页未通过）`,
      totalFiles,
      passedFiles,
      failedFiles,
      pcbOk,
      pcbErrorCount,
      schTotal,
      schPassed,
      schFailed,
      schErrorCount
    };
  } else {
    format = {
      state: 'FAILED',
      tone: 'err',
      label: `格式检查失败（${passedFiles}/${totalFiles} 通过，PCB ${pcbErrorCount} 错）`,
      totalFiles,
      passedFiles,
      failedFiles,
      pcbOk,
      pcbErrorCount,
      schTotal,
      schPassed,
      schFailed,
      schErrorCount
    };
  }

  const nativeRaw = auditJson.nativeVerify
    ? { ...auditJson.nativeVerify, verifiedAt: auditJson.repairedAt || null }
    : null;
  const native = classifyCaseNativeVerify(nativeRaw, 'SKIPPED');

  return {
    available: true,
    repairedAt: auditJson.repairedAt || null,
    format,
    native,
    counts: auditJson.invariants?.counts || null
  };
}

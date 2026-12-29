/**
 * Unified 3-Dimension Verification Status Classifier (Timing / Format Check / Native EDA).
 *
 * Strict invariants:
 * 1. Never conflate timing calculation, format validation, and native JLCEDA Pro reopen verification.
 * 2. Never collapse `FAILED` into `NOT_RUN` / `未检查` / `待执行`, or `INCONCLUSIVE` into `存在时序超限`.
 * 3. Detect missing, corrupt, or self-contradictory records (e.g., `ok: true` with `errorCount > 0`,
 *    or `timingAfter: PASS` while measured skew exceeds budget) instead of showing false green.
 * 4. Suite aggregates always preserve the total denominator and never render partial/failed sets in green.
 */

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
      excessPs: null
    };
  }

  const rawStatus = input.status ?? input.timingAfter ?? null;
  const actualPs = typeof options.actualPs === 'number' && Number.isFinite(options.actualPs) ? options.actualPs : null;
  const limitPs = typeof options.limitPs === 'number' && Number.isFinite(options.limitPs) ? options.limitPs : null;
  const excessPs = actualPs !== null && limitPs !== null ? Math.round((actualPs - limitPs) * 100) / 100 : null;
  const overBudget = excessPs !== null && excessPs > 0.01;
  const explicitReason = options.reason || input.inconclusiveReason || input.reason || null;

  if (rawStatus === 'INCONCLUSIVE') {
    return {
      state: 'INCONCLUSIVE',
      tone: 'warn',
      label: '无法判定',
      shortLabel: '无法判定',
      reason: explicitReason || '缺少必要参考信号（如 DQS / CK 或差分对不完整）',
      actualPs,
      limitPs,
      excessPs
    };
  }

  if (rawStatus === 'FAIL' || (rawStatus === 'PASS' && overBudget)) {
    const contradictory = rawStatus === 'PASS' && overBudget;
    let reason = explicitReason;
    if (!reason && overBudget) {
      reason = `实测 ${actualPs.toFixed(2)} ps，限值 ≤ ${limitPs} ps，超出 ${excessPs.toFixed(2)} ps`;
    } else if (!reason) {
      reason = '存在超限项或参考面跨分割';
    }
    if (contradictory) {
      reason = `判定记录存在矛盾：${reason}`;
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
      contradictory
    };
  }

  if (rawStatus === 'PASS') {
    return {
      state: 'PASS',
      tone: 'ok',
      label: '时序计算通过',
      shortLabel: '时序通过',
      reason: limitPs !== null ? `符合 ≤ ${limitPs} ps 限值` : null,
      actualPs,
      limitPs,
      excessPs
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
    excessPs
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
      reason: '格式检查数据结构损坏'
    };
  }

  const errorCount = typeof formatCheck.errorCount === 'number' && Number.isFinite(formatCheck.errorCount)
    ? formatCheck.errorCount
    : null;
  const warningCount = typeof formatCheck.warningCount === 'number' && Number.isFinite(formatCheck.warningCount)
    ? formatCheck.warningCount
    : 0;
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
      reason: `ok=true 与 errorCount=${errorCount} 矛盾`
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

  return {
    state: 'PASSED',
    tone: 'ok',
    label: '0 错误',
    shortLabel: '0 错误',
    errorCount: 0,
    warningCount,
    checkedAt,
    reason: null
  };
}

export function summarizeSuiteFormatCheck(caseFormatClassifications) {
  const list = Array.isArray(caseFormatClassifications) ? caseFormatClassifications : [];
  const total = list.length;
  let passed = 0;
  let failed = 0;
  let invalid = 0;
  let notRun = 0;
  let totalErrors = 0;

  for (const c of list) {
    if (c?.state === 'PASSED') passed++;
    else if (c?.state === 'FAILED') {
      failed++;
      if (typeof c.errorCount === 'number' && c.errorCount > 0) totalErrors += c.errorCount;
    } else if (c?.state === 'INVALID') invalid++;
    else notRun++;
  }

  if (total === 0) {
    return {
      state: 'NOT_RUN',
      tone: 'neutral',
      label: '尚未检查',
      detail: '未找到格式检查记录',
      total: 0,
      passed: 0,
      failed: 0,
      invalid: 0,
      notRun: 0,
      totalErrors: 0
    };
  }

  if (failed > 0 || invalid > 0) {
    const bad = failed + invalid;
    const parts = [`${passed}/${total} 通过`];
    if (failed > 0) parts.push(`${failed} 例失败`);
    if (invalid > 0) parts.push(`${invalid} 例记录异常`);
    if (notRun > 0) parts.push(`${notRun} 例未检查`);
    return {
      state: 'FAILED',
      tone: 'err',
      label: parts.join('，'),
      detail: totalErrors > 0 ? `累计检出 ${totalErrors} 处格式错误` : `${bad} 例未通过格式校验`,
      total,
      passed,
      failed,
      invalid,
      notRun,
      totalErrors
    };
  }

  if (passed === total) {
    return {
      state: 'PASSED',
      tone: 'ok',
      label: `${passed} / ${total} 通过`,
      detail: '全部 0 错误（lceda-pro format validate）',
      total,
      passed,
      failed: 0,
      invalid: 0,
      notRun: 0,
      totalErrors: 0
    };
  }

  if (passed > 0) {
    return {
      state: 'PARTIAL',
      tone: 'warn',
      label: `${passed}/${total} 通过，${notRun} 例未检查`,
      detail: '存在尚未执行格式检查的工程',
      total,
      passed,
      failed: 0,
      invalid: 0,
      notRun,
      totalErrors: 0
    };
  }

  return {
    state: 'NOT_RUN',
    tone: 'neutral',
    label: '尚未检查',
    detail: '当前离线报告尚未执行格式检查',
    total,
    passed: 0,
    failed: 0,
    invalid: 0,
    notRun,
    totalErrors: 0
  };
}

export function classifyCaseNativeVerify(headlessVerify, fallbackStatus = 'SKIPPED') {
  if (headlessVerify !== null && headlessVerify !== undefined && typeof headlessVerify !== 'object') {
    return {
      state: 'FAILED',
      tone: 'err',
      label: '复验记录异常',
      shortLabel: '记录异常',
      rawStatus: 'CORRUPT',
      drcCount: null,
      ratlineCount: null,
      verifiedAt: null,
      reason: '原生复验数据结构损坏'
    };
  }

  const rawStatus = headlessVerify?.status || fallbackStatus || 'SKIPPED';
  const drcCount = typeof headlessVerify?.drcCount === 'number' && Number.isFinite(headlessVerify.drcCount)
    ? headlessVerify.drcCount
    : null;
  const ratlineCount = typeof headlessVerify?.ratlineCount === 'number' && Number.isFinite(headlessVerify.ratlineCount)
    ? headlessVerify.ratlineCount
    : null;
  const verifiedAt = headlessVerify?.verifiedAt || null;

  const hasDrcViolation = drcCount !== null && drcCount > 0;
  const hasRatlineViolation = ratlineCount !== null && ratlineCount > 0;

  if (rawStatus === 'BRIDGE_OFFLINE' || rawStatus === 'CLI_NOT_FOUND' || rawStatus === 'UNAVAILABLE') {
    return {
      state: 'UNAVAILABLE',
      label: rawStatus === 'CLI_NOT_FOUND' ? '环境不可用（未检测到 EDA CLI）' : '环境不可用（EDA 未连接）',
      shortLabel: '环境不可用',
      tone: 'warn',
      rawStatus,
      drcCount,
      ratlineCount,
      verifiedAt,
      reason: headlessVerify?.reason || (rawStatus === 'CLI_NOT_FOUND' ? '未检测到本地 lceda-pro CLI' : '本地嘉立创 EDA 桌面端桥接未连接')
    };
  }

  const contradictoryPass =
    (headlessVerify?.ok === true && (hasDrcViolation || hasRatlineViolation || rawStatus === 'FAIL' || rawStatus === 'DRC_FAILED' || rawStatus === 'RATLINE_FAILED')) ||
    (rawStatus === 'PASS' && headlessVerify?.ok === false);

  const explicitFail =
    contradictoryPass ||
    headlessVerify?.ok === false ||
    rawStatus === 'FAIL' ||
    rawStatus === 'FAILED' ||
    rawStatus === 'DRC_FAILED' ||
    rawStatus === 'RATLINE_FAILED' ||
    rawStatus === 'COPPER_REBUILD_INCOMPLETE' ||
    rawStatus === 'INVALID_PAYLOAD' ||
    rawStatus === 'INVOKE_FAILED' ||
    rawStatus === 'FORMAT_INVALID' ||
    rawStatus === 'ERROR' ||
    hasDrcViolation ||
    hasRatlineViolation;

  if (explicitFail) {
    let label = 'EDA 原生复验失败';
    if (hasDrcViolation && hasRatlineViolation) {
      label = `检出 ${drcCount} 项 DRC / ${ratlineCount} 飞线`;
    } else if (hasDrcViolation) {
      label = `检出 ${drcCount} 项 DRC 违规`;
    } else if (hasRatlineViolation) {
      label = `检出 ${ratlineCount} 条飞线`;
    } else if (rawStatus === 'COPPER_REBUILD_INCOMPLETE') {
      label = '复验失败（铺铜未完全重建）';
    } else if (contradictoryPass) {
      label = '复验记录异常（存在矛盾）';
    }
    return {
      state: 'FAILED',
      label,
      shortLabel: hasDrcViolation ? `检出 ${drcCount} 项 DRC 违规` : '复验失败',
      tone: 'err',
      rawStatus,
      drcCount,
      ratlineCount,
      verifiedAt,
      contradictory: contradictoryPass,
      reason: headlessVerify?.reason || label
    };
  }

  if (rawStatus === 'SKIPPED' || (!headlessVerify && !fallbackStatus)) {
    return {
      state: 'NOT_RUN',
      label: 'EDA 复验待执行',
      shortLabel: '待执行',
      tone: 'neutral',
      rawStatus,
      drcCount,
      ratlineCount,
      verifiedAt,
      reason: '当前离线报告尚未执行嘉立创 EDA 原生重开复验'
    };
  }

  if (headlessVerify?.ok === true || rawStatus === 'PASS' || rawStatus === 'PASSED') {
    return {
      state: 'PASSED',
      label: drcCount !== null ? `DRC 通过 (${drcCount})` : 'DRC 通过',
      shortLabel: 'DRC 通过',
      tone: 'ok',
      rawStatus,
      drcCount: drcCount ?? 0,
      ratlineCount: ratlineCount ?? 0,
      verifiedAt,
      reason: null
    };
  }

  return {
    state: 'FAILED',
    label: '复验记录异常',
    shortLabel: '记录异常',
    tone: 'err',
    rawStatus: String(rawStatus),
    drcCount,
    ratlineCount,
    verifiedAt,
    reason: `无法识别的原生复验状态：${String(rawStatus)}`
  };
}

/**
 * Aggregate per-case native verification results across a benchmark suite with strict worst-case precedence:
 * FAILED > UNAVAILABLE / PARTIAL > PASSED > NOT_RUN.
 */
export function summarizeSuiteNativeVerify(caseClassifications) {
  const list = Array.isArray(caseClassifications) ? caseClassifications : [];
  const total = list.length;
  let passed = 0;
  let failed = 0;
  let unavailable = 0;
  let notRun = 0;
  let totalDrcViolations = 0;
  let totalRatlines = 0;

  for (const c of list) {
    if (c?.state === 'PASSED') passed++;
    else if (c?.state === 'FAILED') {
      failed++;
      if (typeof c.drcCount === 'number' && c.drcCount > 0) totalDrcViolations += c.drcCount;
      if (typeof c.ratlineCount === 'number' && c.ratlineCount > 0) totalRatlines += c.ratlineCount;
    } else if (c?.state === 'UNAVAILABLE') unavailable++;
    else notRun++;
  }

  if (failed > 0) {
    const label =
      totalDrcViolations > 0
        ? `检出 ${totalDrcViolations} 项 DRC 违规`
        : totalRatlines > 0
          ? `检出 ${totalRatlines} 条飞线`
          : `${failed}/${total} 复验失败`;
    const parts = [`${passed}/${total} 通过`, `${failed} 例失败`];
    if (unavailable > 0) parts.push(`${unavailable} 例环境不可用`);
    if (notRun > 0) parts.push(`${notRun} 例待执行`);
    return {
      state: 'FAILED',
      tone: 'err',
      label,
      detail: parts.join('，'),
      total,
      passed,
      failed,
      unavailable,
      notRun,
      totalDrcViolations,
      totalRatlines
    };
  }

  if (total > 0 && passed === total) {
    return {
      state: 'PASSED',
      tone: 'ok',
      label: `${passed}/${total} DRC 通过`,
      detail: '全部通过原生重开与 DRC',
      total,
      passed,
      failed: 0,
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
      detail: '本地嘉立创 EDA 桌面端桥接未连接',
      total,
      passed,
      failed: 0,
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
      detail: `${notRun} 例尚未执行原生复验`,
      total,
      passed,
      failed: 0,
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
    detail: '当前离线报告尚未执行 EDA 原生复验',
    total,
    passed: 0,
    failed: 0,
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
    const ok = Boolean(fc?.ok) && !(Number(fc?.errorCount) > 0);
    const errs = Number(fc?.errorCount) || 0;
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

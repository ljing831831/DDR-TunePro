/**
 * JEDEC DDR3 / DDR3L / DDR4 / LPDDR4 high-speed timing & electrical profiles.
 * All timing tolerances are in picoseconds (ps), matching real flight-time budgeting
 * rather than naive geometric mm matching.
 */

export const JEDEC_PROFILES = {
  'DDR3-1600': {
    name: 'DDR3-1600',
    dataRateMtps: 1600,
    clockMhz: 800,
    uiPs: 625,
    vSwingMv: 1500,
    riseTimePs: 120,
    driverZOhm: 34,
    defaultOdtOhm: 60,
    targetSingleEndedZ0: 50,
    targetDiffZ0: 100,
    budgetsPs: {
      intraPairMaxPs: 5.0,          // |DQS_P - DQS_N| or |CK_P - CK_N|
      byteLaneDqToDqsMaxPs: 20.0,   // |DQ/DM - DQS| within same byte lane
      dqsToCkMinPs: -150.0,         // Write-leveling lower bound (DQS - CK)
      dqsToCkMaxPs: 150.0,          // Write-leveling upper bound (DQS - CK)
      addrCmdToCkMaxPs: 35.0,       // |ADDR/CMD/CTRL - CK|
      tBranchAsymMaxPs: 10.0        // |BranchA - BranchB| for T-topology
    },
    maxStubMm: 3.0,
    maxSplitCrossMm: 0.25,
    maxCrosstalkPct: 6.0,
    preferredTopology: 'FLY_BY_OR_T'
  },
  'DDR3L-1600': {
    name: 'DDR3L-1600',
    dataRateMtps: 1600,
    clockMhz: 800,
    uiPs: 625,
    vSwingMv: 1350,
    riseTimePs: 115,
    driverZOhm: 34,
    defaultOdtOhm: 60,
    targetSingleEndedZ0: 50,
    targetDiffZ0: 100,
    budgetsPs: {
      intraPairMaxPs: 5.0,
      byteLaneDqToDqsMaxPs: 18.0,
      dqsToCkMinPs: -150.0,
      dqsToCkMaxPs: 150.0,
      addrCmdToCkMaxPs: 30.0,
      tBranchAsymMaxPs: 8.0
    },
    maxStubMm: 2.5,
    maxSplitCrossMm: 0.25,
    maxCrosstalkPct: 5.5,
    preferredTopology: 'FLY_BY'
  },
  'DDR4-2400': {
    name: 'DDR4-2400',
    dataRateMtps: 2400,
    clockMhz: 1200,
    uiPs: 416.7,
    vSwingMv: 1200,
    riseTimePs: 85,
    driverZOhm: 34,
    defaultOdtOhm: 48,
    targetSingleEndedZ0: 45,
    targetDiffZ0: 90,
    budgetsPs: {
      intraPairMaxPs: 3.5,
      byteLaneDqToDqsMaxPs: 12.0,
      dqsToCkMinPs: -120.0,
      dqsToCkMaxPs: 120.0,
      addrCmdToCkMaxPs: 20.0,
      tBranchAsymMaxPs: 6.0
    },
    maxStubMm: 1.8,
    maxSplitCrossMm: 0.15,
    maxCrosstalkPct: 4.5,
    preferredTopology: 'FLY_BY'
  },
  'LPDDR4-3200': {
    name: 'LPDDR4-3200',
    dataRateMtps: 3200,
    clockMhz: 1600,
    uiPs: 312.5,
    vSwingMv: 1100,
    riseTimePs: 65,
    driverZOhm: 40,
    defaultOdtOhm: 60,
    targetSingleEndedZ0: 45,
    targetDiffZ0: 90,
    budgetsPs: {
      intraPairMaxPs: 2.5,
      byteLaneDqToDqsMaxPs: 10.0,
      dqsToCkMinPs: -100.0,
      dqsToCkMaxPs: 100.0,
      addrCmdToCkMaxPs: 15.0,
      tBranchAsymMaxPs: 5.0
    },
    maxStubMm: 1.2,
    maxSplitCrossMm: 0.1,
    maxCrosstalkPct: 4.0,
    preferredTopology: 'P2P_OR_T'
  }
};

export function resolveJedecProfile(nameOrAuto, project = null) {
  if (nameOrAuto && nameOrAuto !== 'auto') {
    const key = Object.keys(JEDEC_PROFILES).find((k) => k.toLowerCase() === nameOrAuto.toLowerCase());
    if (key) return JEDEC_PROFILES[key];
  }
  // Auto-detect from project metadata / component names / net names
  const haystack = [
    project?.meta?.title || '',
    project?.files?.manifest?.name || '',
    project?.files?.manifest?.content || '',
    ...[...(project?.components?.values() || [])].map((c) => `${c.name} ${c.mpn} ${c.value}`)
  ]
    .join(' ')
    .toUpperCase();

  if (/LPDDR4|MT53/.test(haystack)) return JEDEC_PROFILES['LPDDR4-3200'];
  if (/DDR4|MT40A/.test(haystack)) return JEDEC_PROFILES['DDR4-2400'];
  if (/DDR3L|MT41K|NT5CC/.test(haystack)) return JEDEC_PROFILES['DDR3L-1600'];
  return JEDEC_PROFILES['DDR3-1600'];
}

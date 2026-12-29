/**
 * End-to-end DDR Timing Budget, Physical Flight-Time, Return-Path, Crosstalk,
 * and Exact Topology-Ordered Lossy ABCD Eye-Diagram Analyzer for JLCEDA Pro (.eprj3) projects.
 *
 * Key integrity guarantees (v1.2.0):
 * - Strict reference-signal completeness: missing DQS, incomplete differential pairs (P/N),
 *   or ADDR/CMD without a matching-channel differential CK NEVER return `PASS` (yield `INCONCLUSIVE`,
 *   or `FAIL` if explicit electrical/timing violations exist).
 * - Strict multi-channel clock isolation: CH1 never borrows CH0's CK unless explicitly authorized via
 *   `options.sharedClockMap` (e.g. `{ CH1: 'CH0' }`).
 * - Exact topology-ordered channel trees (`buildTopologyChannelCascade`) for 100% segmentation-invariant
 *   ABCD eye simulation and per-net independent series termination sweeps.
 * - Supports `options.focusSims` so before/after tuning always compares the exact same net & receiver sink.
 */

import { resolveJedecProfile } from './jedec-profiles.mjs';
import {
  buildTopologyChannelCascade,
  classifyComponentRole,
  classifyDdrNet,
  extractNetTopology
} from './topology.mjs';
import { extractStackup } from '../physics/stackup.mjs';
import { analyzeNetReturnPath, buildPlaneCoverageIndex } from '../physics/return-path.mjs';
import { analyzeCrosstalk } from '../physics/crosstalk.mjs';
import { recommendSeriesTermination, simulateChannelEye } from '../physics/channel-sim.mjs';

function r2(v) {
  return Math.round(v * 100) / 100;
}

function chKeyOf(channel) {
  return channel || 'DEFAULT';
}

/**
 * Analyze all DDR nets in a parsed JLCEDA Pro project.
 */
export function analyzeDdrProject(project, options = {}) {
  const profile = resolveJedecProfile(options.profile || 'auto', project);
  const stackup = options.stackupObj || extractStackup(project, options.stackup || null);
  const planeIndex = options.planeIndex || buildPlaneCoverageIndex(project);
  const nyquistGhz = profile.dataRateMtps / 2000;
  const netRules = options.netRules || null;
  const baseRoleOverrides = options.roleOverrides || null;
  const sharedClockMap = options.sharedClockMap || null;

  // 1. Collect all net names appearing in NET, TRACK, ARC, PAD
  const allNetNames = new Set([
    ...project.nets.keys(),
    ...project.tracks.map((t) => t.netName),
    ...project.arcs.map((a) => a.netName),
    ...project.pads.map((p) => p.netName)
  ]);

  // Pre-classify candidate DDR nets so unlabeled secondary DRAM BGA packages (e.g. 2nd DDR3L chip with footprint-only value)
  // connected to >= 8 DDR signals are automatically inferred as DRAM when a controller/connector is present.
  const preClassifiedNames = new Set();
  for (const name of allNetNames) {
    if (classifyDdrNet(name, netRules)) preClassifiedNames.add(name);
  }
  const effectiveRoleOverrides = baseRoleOverrides ? { ...baseRoleOverrides } : {};
  let hasHostOrCtrl = false;
  for (const comp of project.components.values()) {
    const r = classifyComponentRole(comp, baseRoleOverrides);
    if (r === 'CONTROLLER' || r === 'CONNECTOR') hasHostOrCtrl = true;
  }
  if (hasHostOrCtrl) {
    for (const comp of project.components.values()) {
      if (classifyComponentRole(comp, baseRoleOverrides) !== 'IC_OTHER') continue;
      if (!/^U\d+|^IC\d+/i.test(comp.designator || '')) continue;
      const ddrHitNets = new Set();
      for (const pd of comp.pads || []) {
        if (pd.netName && preClassifiedNames.has(pd.netName)) ddrHitNets.add(pd.netName);
      }
      if (ddrHitNets.size >= 8 && !effectiveRoleOverrides[comp.designator]) {
        effectiveRoleOverrides[comp.designator] = 'DRAM';
      }
    }
  }
  const roleOverrides = Object.keys(effectiveRoleOverrides).length > 0 ? effectiveRoleOverrides : baseRoleOverrides;

  // If the board contains identified DRAM component(s), gather nets electrically attached to DRAM
  // (directly or via a series resistor) so non-DDR signals with coincidental names (e.g. analog IO_A0 or FPGA_RESET)
  // are automatically excluded from DDR timing checks!
  const dramCompIds = new Set();
  for (const comp of project.components.values()) {
    if (classifyComponentRole(comp, roleOverrides) === 'DRAM') dramCompIds.add(comp.id);
  }
  const dramConnectedNets = new Set();
  if (dramCompIds.size > 0) {
    for (const pad of project.pads) {
      if (pad.compId && dramCompIds.has(pad.compId) && pad.netName) {
        dramConnectedNets.add(pad.netName);
      }
    }
    // Also include 1-hop nets across series resistors connected to a DRAM net
    for (const comp of project.components.values()) {
      if (classifyComponentRole(comp, roleOverrides) !== 'RESISTOR') continue;
      if (comp.pads.some((p) => dramConnectedNets.has(p.netName))) {
        for (const p of comp.pads) if (p.netName) dramConnectedNets.add(p.netName);
      }
    }
  }

  const ddrClassified = [];
  for (const name of allNetNames) {
    const cls = classifyDdrNet(name, netRules);
    if (!cls) continue;
    // Exclude non-DRAM coincidental nets when board has known DRAM chips and this net has zero DRAM pads
    if (dramCompIds.size > 0 && !dramConnectedNets.has(name) && !netRules?.netMap?.[name]) {
      continue;
    }
    ddrClassified.push(cls);
  }
  ddrClassified.sort((a, b) => a.netName.localeCompare(b.netName));

  // Build differential partner lookup (P <-> N)
  const diffGroups = new Map();
  for (const c of ddrClassified) {
    if (c.diffPair) {
      if (!diffGroups.has(c.diffPair)) {
        diffGroups.set(c.diffPair, { pairName: c.diffPair, role: c.role, channel: c.channel || null });
      }
      diffGroups.get(c.diffPair)[c.polarity] = c.netName;
    }
  }
  const diffPartnerMap = new Map();
  for (const pair of diffGroups.values()) {
    if (pair.P && pair.N) {
      diffPartnerMap.set(pair.P, pair.N);
      diffPartnerMap.set(pair.N, pair.P);
    }
  }

  // 2. Analyze crosstalk & meander self-coupling across all DDR tracks
  const ddrNetSet = new Set(ddrClassified.map((c) => c.netName));
  const ddrTracks = project.tracks.filter((t) => ddrNetSet.has(t.netName));
  const crosstalkMap = analyzeCrosstalk(ddrTracks, stackup, diffPartnerMap, profile.riseTimePs);

  // 3. Extract topology, physical flight-time, via stubs, and return-path split crossing per DDR net
  const netReports = new Map();
  for (const cls of ddrClassified) {
    const topo = extractNetTopology(cls.netName, project, stackup, nyquistGhz, roleOverrides);
    const retPath = analyzeNetReturnPath(cls.netName, topo.tracks, topo.arcs, stackup, planeIndex);
    const xtalk = crosstalkMap.get(cls.netName) || {
      rssNextPct: 0,
      rssFextPct: 0,
      worstAggressor: null,
      selfCoupling: { coupledLenMm: 0, minSpacingW: null, delayReductionPs: 0, tightLegsCount: 0 }
    };

    const effectiveFlightTimePs =
      topo.rawFlightTimePs + retPath.splitDelayPenaltyPs - (xtalk.selfCoupling.delayReductionPs || 0);

    const worstViaStub = topo.viaModels.reduce(
      (best, vm) => (!best || vm.maxStubMm > best.maxStubMm ? vm : best),
      null
    );

    netReports.set(cls.netName, {
      ...cls,
      topologyType: topo.topologyType,
      sourceDesignator: topo.sourceDesignator,
      planarLengthMm: r2(topo.primaryPathPlanarMm ?? topo.totalCopperLenMm),
      routedLengthMm: r2(topo.routedLengthMm),
      totalCopperLenMm: r2(topo.totalCopperLenMm),
      rawFlightTimePs: r2(topo.rawFlightTimePs),
      viaCount: topo.viaModels.length,
      viaDelayPs: r2(topo.viaDelayPs),
      worstViaStubMm: worstViaStub ? r2(worstViaStub.maxStubMm) : 0,
      worstViaStubResonanceGhz: worstViaStub && Number.isFinite(worstViaStub.stubResonanceGhz) ? r2(worstViaStub.stubResonanceGhz) : null,
      viaStubRisk: Boolean(worstViaStub?.stubRisk),
      selfCouplingDeratePs: r2(xtalk.selfCoupling.delayReductionPs || 0),
      splitCrossMm: r2(retPath.splitLenMm),
      splitDelayPenaltyPs: r2(retPath.splitDelayPenaltyPs),
      refCoveragePct: r2(retPath.coveragePct),
      hasSplitCrossing: retPath.hasSplitCrossing,
      splitSpans: retPath.splitSpans,
      extraLoopInductanceNh: r2(retPath.extraLoopInductanceNh),
      rssNextPct: r2(xtalk.rssNextPct),
      rssFextPct: r2(xtalk.rssFextPct),
      worstAggressor: xtalk.worstAggressor,
      effectiveFlightTimePs: r2(effectiveFlightTimePs),
      layerBreakdown: topo.layerBreakdown.map((lb) => ({
        layerId: lb.layerId,
        kind: lb.kind,
        lengthMm: r2(lb.lengthMm),
        delayPs: r2(lb.delayPs),
        vpMmPerNs: r2(lb.vpMmPerNs),
        z0: r2(lb.z0)
      })),
      sinkPaths: topo.sinkPaths.map((sp) => ({
        designator: sp.designator,
        padNum: sp.padNum,
        delayPs: r2(sp.delayPs),
        lengthMm: r2(sp.lengthMm)
      })),
      disconnectedSinks: topo.disconnectedSinks,
      tBranchInfo: topo.tBranchInfo,
      flyByInfo: topo.flyByInfo,
      terminationResistors: topo.terminationResistors.map(({ nodeId, ...rest }) => rest),
      _topology: topo
    });
  }

  // 4. Evaluate JEDEC skew budgets with strict reference-signal completeness & multi-channel isolation
  const violations = [];
  const diagnostics = [];
  const missingReferenceChecks = [];
  const uncoveredChecks = [];
  let evaluatedCheckGroups = 0;

  // Disconnected nets check
  for (const nr of netReports.values()) {
    if (nr.disconnectedSinks.length > 0) {
      violations.push({
        severity: 'ERROR',
        category: 'DISCONNECTED_NET',
        group: nr.group,
        netName: nr.netName,
        message: `${nr.netName} has ${nr.disconnectedSinks.length} unreachable sink(s): ${nr.disconnectedSinks.map((s) => `${s.designator}.${s.padNum}`).join(', ')}`
      });
    }
  }

  // 4a. Intra-pair differential checks (incomplete P/N pair blocks PASS -> INCONCLUSIVE!)
  const intraPairChecks = [];
  for (const [pairName, pair] of diffGroups) {
    if (!pair.P || !pair.N) {
      const msg = `Differential pair ${pairName} is missing its ${pair.P ? 'N' : 'P'} partner leg; intra-pair skew and differential reference cannot be verified.`;
      diagnostics.push({ severity: 'ERROR', category: 'INCOMPLETE_DIFF_PAIR', group: pairName, message: msg });
      missingReferenceChecks.push({ category: 'INCOMPLETE_DIFF_PAIR', group: pairName, message: msg });
      uncoveredChecks.push(`INTRA_PAIR:${pairName}`);
      continue;
    }
    evaluatedCheckGroups++;
    const np = netReports.get(pair.P);
    const nn = netReports.get(pair.N);
    const skewPs = Math.abs(np.effectiveFlightTimePs - nn.effectiveFlightTimePs);
    const lenDiffMm = Math.abs(np.routedLengthMm - nn.routedLengthMm);
    const pass = skewPs <= profile.budgetsPs.intraPairMaxPs;
    intraPairChecks.push({
      pairName,
      channel: pair.channel,
      netP: pair.P,
      netN: pair.N,
      delayP_ps: np.effectiveFlightTimePs,
      delayN_ps: nn.effectiveFlightTimePs,
      skewPs: r2(skewPs),
      lenDiffMm: r2(lenDiffMm),
      budgetPs: profile.budgetsPs.intraPairMaxPs,
      pass
    });
    if (!pass) {
      violations.push({
        severity: 'ERROR',
        category: 'INTRA_PAIR_SKEW',
        group: pairName,
        message: `${pairName} intra-pair skew ${r2(skewPs)} ps exceeds ${profile.name} budget ${profile.budgetsPs.intraPairMaxPs} ps`
      });
    }
  }

  // 4b. Channel-isolated Clock reference map (ONLY complete P+N CK pairs qualify as verified CK reference!)
  const ckByChannel = new Map(); // channelKey -> { refPs, completePairCount, nets }
  const allCkChannels = new Set();
  for (const pair of diffGroups.values()) {
    if (pair.role !== 'CLOCK_DIFF') continue;
    const ch = chKeyOf(pair.channel);
    allCkChannels.add(ch);
    if (pair.P && pair.N) {
      const np = netReports.get(pair.P);
      const nn = netReports.get(pair.N);
      const avg = (np.effectiveFlightTimePs + nn.effectiveFlightTimePs) / 2;
      if (!ckByChannel.has(ch)) ckByChannel.set(ch, { sumPs: 0, pairCount: 0, nets: [] });
      const rec = ckByChannel.get(ch);
      rec.sumPs += avg;
      rec.pairCount += 1;
      rec.nets.push(pair.P, pair.N);
    }
  }

  function resolveChannelClock(channel) {
    const ch = chKeyOf(channel);
    const own = ckByChannel.get(ch);
    if (own && own.pairCount > 0) {
      return {
        available: true,
        refPs: own.sumPs / own.pairCount,
        sourceChannel: ch,
        explicitShared: false
      };
    }
    // Check explicit user-configured sharedClockMap (e.g. { CH1: 'CH0' })
    const mapped = sharedClockMap && (sharedClockMap[channel] || sharedClockMap[ch]);
    if (mapped) {
      const mappedKey = chKeyOf(mapped);
      const sharedRec = ckByChannel.get(mappedKey);
      if (sharedRec && sharedRec.pairCount > 0) {
        return {
          available: true,
          refPs: sharedRec.sumPs / sharedRec.pairCount,
          sourceChannel: mappedKey,
          explicitShared: true
        };
      }
    }
    // Distinguish whether OTHER channels have CK (cross-channel isolation block!) vs no CK on board at all
    const otherCkChannels = [...ckByChannel.keys()].filter((k) => k !== ch);
    return {
      available: false,
      refPs: null,
      sourceChannel: null,
      explicitShared: false,
      blockedCrossChannelCk: otherCkChannels
    };
  }

  // 4c. Byte lanes (grouped by channel-aware laneKey; require COMPLETE DQS_P + DQS_N reference!)
  const laneKeys = [...new Set(ddrClassified.filter((c) => c.laneKey !== null).map((c) => c.laneKey))].sort();
  const byteLanes = [];
  for (const laneKey of laneKeys) {
    const members = [...netReports.values()].filter((n) => n.laneKey === laneKey);
    const laneNum = members[0].lane;
    const channel = members[0].channel || null;
    const dqsMembers = members.filter((n) => n.role === 'DQS_DIFF');
    const dqMembers = members.filter((n) => n.role === 'DQ' || n.role === 'DM');

    const dqsP = dqsMembers.find((d) => d.polarity === 'P') || null;
    const dqsN = dqsMembers.find((d) => d.polarity === 'N') || null;
    const hasCompleteDqsRef = Boolean(dqsP && dqsN);
    const dqsRefSource = hasCompleteDqsRef
      ? 'COMPLETE_DQS_DIFF_PAIR'
      : dqsMembers.length === 1
        ? 'INCOMPLETE_SINGLE_DQS_ADVISORY'
        : 'ADVISORY_GROUP_MEAN';

    if (!hasCompleteDqsRef) {
      const cat = dqsMembers.length === 0 ? 'MISSING_DQS_REFERENCE' : 'INCOMPLETE_DQS_REFERENCE';
      const msg =
        dqsMembers.length === 0
          ? `${laneKey} has ${dqMembers.length} DQ/DM net(s) but NO DQS differential strobe; group-mean skew is advisory only and cannot pass JEDEC signoff.`
          : `${laneKey} has only one DQS leg (${dqsMembers[0].netName}); missing complementary strobe leg prevents JEDEC byte-lane signoff.`;
      diagnostics.push({ severity: 'ERROR', category: cat, group: laneKey, message: msg });
      missingReferenceChecks.push({ category: cat, group: laneKey, message: msg });
      uncoveredChecks.push(`BYTE_LANE_SIGNOFF:${laneKey}`);
    } else if (dqMembers.length > 0) {
      evaluatedCheckGroups++;
    }

    const dqsAvgPs =
      hasCompleteDqsRef
        ? (dqsP.effectiveFlightTimePs + dqsN.effectiveFlightTimePs) / 2
        : dqsMembers.length === 1
          ? dqsMembers[0].effectiveFlightTimePs
          : members.reduce((s, n) => s + n.effectiveFlightTimePs, 0) / Math.max(1, members.length);

    let worstDqSkewPs = -1;
    let worstDqNet = null;
    const allDelays = members.map((n) => n.effectiveFlightTimePs);
    const allLens = members.map((n) => n.planarLengthMm);
    const totalSpreadPs = allDelays.length ? Math.max(...allDelays) - Math.min(...allDelays) : 0;
    const totalLenSpreadMm = allLens.length ? Math.max(...allLens) - Math.min(...allLens) : 0;

    for (const dq of dqMembers) {
      const sk = Math.abs(dq.effectiveFlightTimePs - dqsAvgPs);
      if (sk > worstDqSkewPs) {
        worstDqSkewPs = sk;
        worstDqNet = dq.netName;
      }
    }
    if (worstDqSkewPs < 0) worstDqSkewPs = 0;

    const distinctLayers = new Set(members.flatMap((n) => n.layerBreakdown.map((l) => l.kind)));
    const crossLayerTrap =
      distinctLayers.size >= 2 && totalLenSpreadMm <= 1.5 && totalSpreadPs > profile.budgetsPs.byteLaneDqToDqsMaxPs;

    const withinBudget = worstDqSkewPs <= profile.budgetsPs.byteLaneDqToDqsMaxPs;
    const laneSignoffStatus = !withinBudget ? 'FAIL' : hasCompleteDqsRef ? 'PASS' : 'INCONCLUSIVE';

    byteLanes.push({
      lane: laneNum,
      laneKey,
      channel,
      hasDqsRef: dqsMembers.length > 0,
      hasCompleteDqsRef,
      dqsRefSource,
      dqsRefPs: r2(dqsAvgPs),
      worstDqToDqsSkewPs: r2(worstDqSkewPs),
      worstDqNet,
      totalSpreadPs: r2(totalSpreadPs),
      totalLenSpreadMm: r2(totalLenSpreadMm),
      budgetPs: profile.budgetsPs.byteLaneDqToDqsMaxPs,
      crossLayerTrap,
      signoffStatus: laneSignoffStatus,
      pass: laneSignoffStatus === 'PASS',
      nets: members.map((m) => m.netName)
    });

    if (!withinBudget) {
      violations.push({
        severity: 'ERROR',
        category: crossLayerTrap ? 'CROSS_LAYER_VELOCITY_TRAP' : 'BYTE_LANE_SKEW',
        group: laneKey,
        message: crossLayerTrap
          ? `${laneKey} exhibits Cross-Layer Equal-Length Trap: geometric spread is only ${r2(totalLenSpreadMm)} mm, but Microstrip vs Stripline phase-velocity & via Z-delay create ${r2(totalSpreadPs)} ps skew (worst DQ↔DQS ${r2(worstDqSkewPs)} ps > ${profile.budgetsPs.byteLaneDqToDqsMaxPs} ps)`
          : `${laneKey} worst DQ↔DQS skew (${worstDqNet}) = ${r2(worstDqSkewPs)} ps exceeds ${profile.name} budget ${profile.budgetsPs.byteLaneDqToDqsMaxPs} ps`
      });
    }
  }

  // 4d. Channel-isolated Write-Leveling (DQS vs same-channel CK)
  const writeLevelingChecks = [];
  for (const bl of byteLanes) {
    const ckRes = resolveChannelClock(bl.channel);
    if (!bl.hasCompleteDqsRef) {
      uncoveredChecks.push(`WRITE_LEVELING:${bl.laneKey}:MISSING_DQS`);
      continue;
    }
    if (!ckRes.available) {
      if (ckRes.blockedCrossChannelCk.length > 0) {
        const msg = `${bl.laneKey} (channel ${chKeyOf(bl.channel)}) cannot borrow CK from other channel(s) [${ckRes.blockedCrossChannelCk.join(', ')}] without explicit sharedClockMap configuration.`;
        diagnostics.push({ severity: 'ERROR', category: 'CROSS_CHANNEL_CLOCK_ISOLATION', group: bl.laneKey, message: msg });
        missingReferenceChecks.push({ category: 'CROSS_CHANNEL_CLOCK_ISOLATION', group: bl.laneKey, message: msg });
        uncoveredChecks.push(`WRITE_LEVELING:${bl.laneKey}:CROSS_CHANNEL_CK_BLOCKED`);
      } else {
        // Pure DQ/DQS lane-only board with no CK anywhere on board: note as out-of-scope / uncovered, not cross-channel error
        uncoveredChecks.push(`WRITE_LEVELING:${bl.laneKey}:NO_CK_IN_PROJECT`);
      }
      continue;
    }
    const deltaPs = bl.dqsRefPs - ckRes.refPs;
    const pass = deltaPs >= profile.budgetsPs.dqsToCkMinPs && deltaPs <= profile.budgetsPs.dqsToCkMaxPs;
    writeLevelingChecks.push({
      lane: bl.lane,
      laneKey: bl.laneKey,
      channel: bl.channel,
      ckSourceChannel: ckRes.sourceChannel,
      explicitSharedClock: ckRes.explicitShared,
      dqsPs: bl.dqsRefPs,
      ckPs: r2(ckRes.refPs),
      dqsMinusCkPs: r2(deltaPs),
      windowPs: [profile.budgetsPs.dqsToCkMinPs, profile.budgetsPs.dqsToCkMaxPs],
      pass
    });
    if (!pass) {
      violations.push({
        severity: 'ERROR',
        category: 'WRITE_LEVELING_SKEW',
        group: bl.laneKey,
        message: `${bl.laneKey} DQS-CK delta ${r2(deltaPs)} ps is outside write-leveling window [${profile.budgetsPs.dqsToCkMinPs}, ${profile.budgetsPs.dqsToCkMaxPs}] ps`
      });
    }
  }

  // 4e. Channel-isolated ADDR/CMD vs same-channel CK (REQUIRES matching-channel complete CK!)
  const addrCmdByChannelMap = new Map();
  for (const nr of netReports.values()) {
    if (nr.role !== 'ADDR_CMD') continue;
    const ch = chKeyOf(nr.channel);
    if (!addrCmdByChannelMap.has(ch)) addrCmdByChannelMap.set(ch, { channel: nr.channel, nets: [] });
    addrCmdByChannelMap.get(ch).nets.push(nr);
  }

  const addrCmdGroups = [];
  for (const [ch, entry] of addrCmdByChannelMap) {
    const ckRes = resolveChannelClock(entry.channel);
    const nets = entry.nets;
    const groupLabel = entry.channel ? `${entry.channel}:ADDR_CMD` : 'ADDR_CMD';

    if (!ckRes.available) {
      const cat = ckRes.blockedCrossChannelCk.length > 0 ? 'CROSS_CHANNEL_CLOCK_ISOLATION' : 'MISSING_CK_REFERENCE';
      const msg =
        ckRes.blockedCrossChannelCk.length > 0
          ? `${groupLabel} has ${nets.length} address/command net(s) but no CK on channel ${ch}; refusing to borrow CK from [${ckRes.blockedCrossChannelCk.join(', ')}] without explicit sharedClockMap.`
          : `${groupLabel} has ${nets.length} address/command net(s) but NO differential CK reference; ADDR/CMD-to-CK timing cannot be verified${nets.length < 2 ? ' (single address net has zero self-skew)' : ''}.`;
      diagnostics.push({ severity: 'ERROR', category: cat, group: groupLabel, message: msg });
      missingReferenceChecks.push({ category: cat, group: groupLabel, message: msg });
      uncoveredChecks.push(`ADDR_CMD_VS_CK:${groupLabel}`);

      // Compute advisory internal spread if >=2 nets (strictly advisory, signoffStatus = INCONCLUSIVE)
      const meanPs = nets.reduce((s, n) => s + n.effectiveFlightTimePs, 0) / nets.length;
      let worstAdvisory = 0;
      let worstNet = nets[0].netName;
      for (const n of nets) {
        const sk = Math.abs(n.effectiveFlightTimePs - meanPs);
        if (sk > worstAdvisory) {
          worstAdvisory = sk;
          worstNet = n.netName;
        }
      }
      addrCmdGroups.push({
        channel: entry.channel,
        group: groupLabel,
        hasCkRef: false,
        ckSourceChannel: null,
        refSource: 'ADVISORY_MEAN_NO_CK',
        refPs: r2(meanPs),
        worstSkewPs: r2(worstAdvisory),
        worstNet,
        budgetPs: profile.budgetsPs.addrCmdToCkMaxPs,
        signoffStatus: 'INCONCLUSIVE',
        pass: false,
        nets: nets.map((n) => n.netName)
      });
      continue;
    }

    evaluatedCheckGroups++;
    const refPs = ckRes.refPs;
    let worstSkewPs = -1;
    let worstNet = null;
    for (const n of nets) {
      const sk = Math.abs(n.effectiveFlightTimePs - refPs);
      if (sk > worstSkewPs) {
        worstSkewPs = sk;
        worstNet = n.netName;
      }
    }
    if (worstSkewPs < 0) worstSkewPs = 0;
    const pass = worstSkewPs <= profile.budgetsPs.addrCmdToCkMaxPs;
    addrCmdGroups.push({
      channel: entry.channel,
      group: groupLabel,
      hasCkRef: true,
      ckSourceChannel: ckRes.sourceChannel,
      explicitSharedClock: ckRes.explicitShared,
      refSource: ckRes.explicitShared ? 'EXPLICIT_SHARED_CK' : 'SAME_CHANNEL_CK',
      refPs: r2(refPs),
      worstSkewPs: r2(worstSkewPs),
      worstNet,
      budgetPs: profile.budgetsPs.addrCmdToCkMaxPs,
      signoffStatus: pass ? 'PASS' : 'FAIL',
      pass,
      nets: nets.map((n) => n.netName)
    });

    if (!pass) {
      violations.push({
        severity: 'ERROR',
        category: 'ADDR_CMD_SKEW',
        group: groupLabel,
        message: `${groupLabel} worst skew vs CK (${worstNet}) = ${r2(worstSkewPs)} ps exceeds ${profile.name} budget ${profile.budgetsPs.addrCmdToCkMaxPs} ps`
      });
    }
  }

  // Primary addrCmdSummary for backward compatibility (prefer worst failing/inconclusive group, else first)
  const addrCmdSummary =
    addrCmdGroups.find((g) => g.signoffStatus === 'FAIL') ||
    addrCmdGroups.find((g) => g.signoffStatus === 'INCONCLUSIVE') ||
    addrCmdGroups[0] ||
    null;

  // 4f. T-branch symmetry, split crossings, via stubs, crosstalk violations
  const tBranchIssues = [];
  const splitCrossingNets = [];
  for (const nr of netReports.values()) {
    if (nr.tBranchInfo) evaluatedCheckGroups++;
    if (nr.tBranchInfo && nr.tBranchInfo.asymmetryDelayPs > profile.budgetsPs.tBranchAsymMaxPs) {
      tBranchIssues.push({
        netName: nr.netName,
        ...nr.tBranchInfo,
        budgetPs: profile.budgetsPs.tBranchAsymMaxPs
      });
      violations.push({
        severity: 'ERROR',
        category: 'T_BRANCH_ASYMMETRY',
        group: nr.group,
        netName: nr.netName,
        message: `${nr.netName} T-branch asymmetry ${nr.tBranchInfo.asymmetryDelayPs} ps (${nr.tBranchInfo.asymmetryLenMm} mm) exceeds ${profile.budgetsPs.tBranchAsymMaxPs} ps`
      });
    }
    if (nr.hasSplitCrossing) {
      splitCrossingNets.push({
        netName: nr.netName,
        splitCrossMm: nr.splitCrossMm,
        extraLoopInductanceNh: nr.extraLoopInductanceNh,
        splitSpans: nr.splitSpans
      });
      violations.push({
        severity: 'ERROR',
        category: 'RETURN_PATH_SPLIT',
        group: nr.group,
        netName: nr.netName,
        message: `${nr.netName} crosses reference plane split for ${nr.splitCrossMm} mm (+${nr.extraLoopInductanceNh} nH loop inductance)`
      });
    }
    if (nr.viaStubRisk) {
      violations.push({
        severity: 'WARNING',
        category: 'VIA_STUB_RESONANCE',
        group: nr.group,
        netName: nr.netName,
        message: `${nr.netName} through-hole via stub ${nr.worstViaStubMm} mm resonates at ${nr.worstViaStubResonanceGhz} GHz`
      });
    }
    if (nr.rssNextPct > profile.maxCrosstalkPct) {
      violations.push({
        severity: 'WARNING',
        category: 'CROSSTALK_NEXT',
        group: nr.group,
        netName: nr.netName,
        message: `${nr.netName} estimated RSS NEXT ${nr.rssNextPct}% exceeds ${profile.maxCrosstalkPct}% (worst aggressor: ${nr.worstAggressor?.aggressor})`
      });
    }
  }

  // 5. Strict Tri-State Precedence: FAIL > INCONCLUSIVE > PASS
  const errorCount = violations.filter((v) => v.severity === 'ERROR').length;
  const warningCount = violations.filter((v) => v.severity === 'WARNING').length;
  let status = 'PASS';
  let inconclusiveReason = null;

  if (errorCount > 0) {
    status = 'FAIL';
  } else if (netReports.size === 0) {
    status = 'INCONCLUSIVE';
    inconclusiveReason =
      'No DDR signals detected in this project. If your schematic uses custom non-standard net prefixes, pass --net-prefix <PREFIX> or provide a netRules config.';
    diagnostics.push({ severity: 'ERROR', category: 'NO_DDR_NETS_DETECTED', message: inconclusiveReason });
  } else if (missingReferenceChecks.length > 0) {
    status = 'INCONCLUSIVE';
    inconclusiveReason = `Missing required DDR reference signal(s) (${[...new Set(missingReferenceChecks.map((m) => m.category))].join(', ')}): cannot issue PASS verdict.`;
  } else if (evaluatedCheckGroups === 0) {
    status = 'INCONCLUSIVE';
    inconclusiveReason =
      'Detected DDR net(s) could not form any evaluable timing group with complete reference signals.';
    diagnostics.push({ severity: 'ERROR', category: 'NO_EVALUABLE_TIMING_GROUP', message: inconclusiveReason });
  }

  // 6. Run exact topology-ordered ABCD + PRBS-7 Eye Diagram Simulations
  const { channelSimulations, perNetTerminationSweeps } = runChannelSimulations(
    netReports,
    byteLanes,
    addrCmdGroups,
    profile,
    options.focusSims || null
  );

  const netsList = [...netReports.values()].map(({ _topology, ...rest }) => rest);

  return {
    projectName: project.files.manifest?.name || project.meta.title || 'Unnamed-PCB',
    pcbPath: project.files.pcbPath,
    profile,
    stackup: {
      name: stackup.name,
      source: stackup.source,
      totalThicknessMm: r2(stackup.totalThicknessMm),
      layers: stackup.layers
    },
    summary: {
      status,
      pass: status === 'PASS',
      inconclusiveReason,
      ddrNetCount: netsList.length,
      evaluatedCheckGroups,
      missingReferenceCount: missingReferenceChecks.length,
      byteLaneCount: byteLanes.length,
      intraPairWorstSkewPs: r2(Math.max(0, ...intraPairChecks.map((c) => c.skewPs))),
      byteLaneWorstSkewPs: r2(Math.max(0, ...byteLanes.map((b) => b.worstDqToDqsSkewPs))),
      addrCmdWorstSkewPs: addrCmdSummary ? addrCmdSummary.worstSkewPs : 0,
      tBranchWorstAsymPs: r2(Math.max(0, ...tBranchIssues.map((t) => t.asymmetryDelayPs))),
      splitCrossingNetCount: splitCrossingNets.length,
      disconnectedNetCount: [...netReports.values()].filter((n) => n.disconnectedSinks.length > 0).length,
      errorCount,
      warningCount
    },
    diagnostics,
    missingReferenceChecks,
    uncoveredChecks: [...new Set(uncoveredChecks)],
    intraPairChecks,
    byteLanes,
    writeLevelingChecks,
    addrCmdGroups,
    addrCmdSummary,
    tBranchIssues,
    splitCrossingNets,
    channelSimulations,
    perNetTerminationSweeps,
    violations,
    nets: netsList,
    _internal: { netReports, stackup, planeIndex, diffGroups }
  };
}

/**
 * Compute per-net skew penalty (relative to its own same-channel DQS / CK reference).
 */
function getNetSkewPenaltyPs(nr, byteLanes, addrCmdGroups) {
  if (nr.laneKey) {
    const bl = byteLanes.find((b) => b.laneKey === nr.laneKey);
    if (bl) return Math.abs(nr.effectiveFlightTimePs - bl.dqsRefPs);
  }
  if (nr.role === 'ADDR_CMD') {
    const grp = addrCmdGroups.find((g) => chKeyOf(g.channel) === chKeyOf(nr.channel));
    if (grp && grp.hasCkRef) return Math.abs(nr.effectiveFlightTimePs - grp.refPs);
  }
  if (nr.tBranchInfo) {
    return nr.tBranchInfo.asymmetryDelayPs;
  }
  return 0;
}

/**
 * Build an EXACT topology-ordered channel simulation config for `(nr, targetDesignator)`.
 */
export function buildChannelCfgForNet(nr, skewJitterPs, profile, targetDesignator = null) {
  const topo = nr._topology;
  let targetSink = null;
  if (targetDesignator && topo.sinkPaths.length > 0) {
    targetSink = topo.sinkPaths.find((sp) => sp.designator === targetDesignator) || null;
  }
  if (!targetSink && topo.sinkPaths.length > 0) {
    targetSink = topo.sinkPaths[topo.sinkPaths.length - 1];
  }

  const hasVtt = nr.terminationResistors.some((r) => r.kind === 'PARALLEL_VTT');
  const vttRes = nr.terminationResistors.find((r) => r.kind === 'PARALLEL_VTT' && r.ohms > 0);
  const seriesRes = nr.terminationResistors.find((r) => r.kind === 'SERIES' && r.ohms !== null);
  const seriesResistorOhm = seriesRes ? seriesRes.ohms : 0;

  const isUnTermAddrOrT = (nr.role === 'ADDR_CMD' || nr.tBranchInfo) && !hasVtt;

  const cascade = buildTopologyChannelCascade(topo, targetSink, {
    defaultOdtOhm: isUnTermAddrOrT ? Infinity : profile.defaultOdtOhm,
    rxCapPf: 1.8,
    hasVtt,
    vttOhm: vttRes?.ohms || 49.9,
    noBranchOdt: isUnTermAddrOrT,
    noRxOdt: isUnTermAddrOrT,
    splitInductanceNh: nr.extraLoopInductanceNh
  });

  const busRateMtps = nr.role === 'ADDR_CMD' ? profile.clockMhz : profile.dataRateMtps;

  return {
    netName: nr.netName,
    targetDesignator: cascade.targetDesignator,
    elements: cascade.elements,
    rxLoad: cascade.rxLoad,
    seriesResistorOhm,
    seriesResistorDesignator: seriesRes?.designator || null,
    driverZOhm: nr.tBranchInfo ? 24 : profile.driverZOhm,
    dataRateMtps: busRateMtps,
    vSwingMv: profile.vSwingMv,
    riseTimePs: profile.riseTimePs,
    crosstalkNoisePct: nr.rssNextPct,
    skewJitterPs
  };
}

function runChannelSimulations(netReports, byteLanes, addrCmdGroups, profile, focusSims = null) {
  const sims = [];
  const simulatedKeys = new Set();

  const simulateAndPush = (nr, label, targetDesignator = null) => {
    const sk = getNetSkewPenaltyPs(nr, byteLanes, addrCmdGroups);
    const cfg = buildChannelCfgForNet(nr, sk, profile, targetDesignator);
    const key = `${cfg.netName}::${cfg.targetDesignator}`;
    if (simulatedKeys.has(key)) return;
    simulatedKeys.add(key);

    const eye = simulateChannelEye(cfg);
    const termSweep = recommendSeriesTermination(cfg);
    sims.push({
      label,
      netName: cfg.netName,
      targetDesignator: cfg.targetDesignator,
      topologyType: nr.topologyType,
      seriesResistorDesignator: cfg.seriesResistorDesignator,
      currentSeriesOhm: cfg.seriesResistorOhm,
      recommendedSeriesOhm: termSweep.recommendedOhm,
      terminationSweep: termSweep.sweep,
      eye
    });
  };

  if (Array.isArray(focusSims)) {
    for (const fs of focusSims) {
      const nr = netReports.get(fs.netName);
      if (nr) simulateAndPush(nr, fs.label || `${nr.netName} -> ${fs.targetDesignator}`, fs.targetDesignator);
    }
  }

  let worstLane = null;
  for (const bl of byteLanes) {
    if (!worstLane || bl.worstDqToDqsSkewPs > worstLane.worstDqToDqsSkewPs) worstLane = bl;
  }
  if (worstLane && worstLane.worstDqNet && netReports.has(worstLane.worstDqNet)) {
    const nr = netReports.get(worstLane.worstDqNet);
    simulateAndPush(nr, `${worstLane.laneKey} Worst DQ (${nr.netName})`);
  }

  const primaryAddr = addrCmdGroups[0] || null;
  const addrTarget =
    (primaryAddr?.worstNet && netReports.get(primaryAddr.worstNet)) ||
    [...netReports.values()].find((n) => n.tBranchInfo) ||
    null;
  if (addrTarget) {
    simulateAndPush(addrTarget, `ADDR/CMD Worst Channel (${addrTarget.netName})`);
  }

  const perNetTerminationSweeps = {};
  for (const nr of netReports.values()) {
    const seriesRes = nr.terminationResistors.find((r) => r.kind === 'SERIES' && r.ohms !== null);
    if (!seriesRes) continue;
    const sk = getNetSkewPenaltyPs(nr, byteLanes, addrCmdGroups);
    const cfg = buildChannelCfgForNet(nr, sk, profile);
    const sweep = recommendSeriesTermination(cfg);
    const curEntry = sweep.sweep.find((x) => x.seriesResistorOhm === cfg.seriesResistorOhm) || null;
    const recEntry = sweep.sweep[0];
    perNetTerminationSweeps[nr.netName] = {
      netName: nr.netName,
      targetDesignator: cfg.targetDesignator,
      designator: seriesRes.designator,
      currentOhm: cfg.seriesResistorOhm,
      recommendedOhm: sweep.recommendedOhm,
      currentScore: curEntry?.score ?? null,
      recommendedScore: recEntry.score,
      currentOvershootPct: curEntry?.overshootPct ?? null,
      recommendedOvershootPct: recEntry.overshootPct,
      sweep: sweep.sweep
    };
  }

  return { channelSimulations: sims, perNetTerminationSweeps };
}

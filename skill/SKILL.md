---
name: ddr-tunepro
description: Deterministic DDR3/DDR3L/DDR4/LPDDR4 physical flight-time budgeting, Fly-by/T-branch topology audit, return-path split detection, ABCD eye simulation, and collision-free C1 tangent-arc meander tuning for JLCEDA Pro (.eprj3) projects.
---

# DDR-TunePro Agent Skill

Use this skill whenever the user wants to analyze, diagnose, or tune DDR3 / DDR3L / DDR4 / LPDDR4 high-speed memory buses in a JLCEDA Pro (`.eprj3` / `.epcb2`) project.

## Why Delegate to DDR-TunePro Instead of Manual Math

- Do **NOT** approximate DDR timing by naive 2D geometric trace length (`mm`): microstrip outer layers (`L1`/`L6`, $v_p \approx 174$ mm/ns) and stripline inner layers (`L3`/`L4`, $v_p \approx 145$ mm/ns) plus through-hole via Z-axis delays introduce 15–20% velocity mismatch.
- Do **NOT** hand-edit `.epcb2` coordinates without collision checks or locked-net SHA-256 verification.

## Standard Workflow

1. **Check local JLCEDA Pro environment**:
   ```bash
   node bin/ddr-tunepro.mjs doctor
   ```
2. **Run read-only physical audit first**:
   ```bash
   node bin/ddr-tunepro.mjs analyze <projectPath> --profile auto --html <out.html>
   ```
   Inspect `summary`, `violations`, `splitCrossingNets`, `byteLanes[].crossLayerTrap`, and `channelSimulations`.
3. **Run isolated closed-loop tuning + native JLCEDA Pro headless verification**:
   ```bash
   node bin/ddr-tunepro.mjs tune <projectPath> --out <isolatedOutDir> --verify
   ```
   - Confirm `integrityGuard.verified === true` (untouched/locked nets SHA-256 identical).
   - Confirm `headlessVerify.ok === true` (`drcCount === 0`, `ratlineCount === 0`).
   - If `blockedNets` is non-empty, report exact obstacle coordinates and remediation advice honestly — never override DRC clearance rules.

## MCP Integration

Register DDR-TunePro as a stdio MCP Server in any Agent host:

```json
{
  "mcpServers": {
    "ddr-tunepro": {
      "command": "node",
      "args": ["<path-to-DDR-TunePro>/bin/ddr-tunepro.mjs", "mcp"]
    }
  }
}
```

Available MCP tools: `ddr_list_profiles`, `ddr_analyze`, `ddr_tune`, `ddr_verify`.

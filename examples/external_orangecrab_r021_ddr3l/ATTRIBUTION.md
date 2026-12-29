# External Open-Source Hardware Provenance & Attribution

## Source Design

- **Project**: OrangeCrab r0.2.1 (6-layer Lattice ECP5 FPGA + DDR3L x16 Feather Board)
- **Original Author / Copyright**: Gregory Davill
- **Upstream Repository**: https://github.com/orangecrab-fpga/orangecrab-hardware
- **Branch & Commit**: `feat/update-kicad` @ `e0711d8c2bdf503d8a65e3bb7eccdb83b2afdc0d` (2024-11-06, native KiCad 8.0 format)
- **OSHWA Certification**: [AU000015](https://certification.oshwa.org/au000015.html)
- **Hardware License**: **CERN Open Hardware Licence v1.2** (full unmodified license text preserved in [`LICENCE-CERN-OHL`](./LICENCE-CERN-OHL))

## Format Conversion & Modification Notice (CERN OHL v1.2 §3.1, §3.4)

- **Date of Conversion**: 2026-12-27
- **Converter Used**: Official EasyEDA/JLCEDA KiCad converter `https://github.com/easyeda/kicad-to-easyeda-eprj3` (`v1.0.9`, commit `c9ee416a8cf52bae403d70e8fabe6d6b08e52ddd`)
- **Modifications Made**: Automated format conversion from upstream `hardware/orangecrab_r0.2.1/OrangeCrab.kicad_pro` + `OrangeCrab.kicad_pcb` + 7 schematic sheets into JLCEDA Pro folder project (`orangecrab-r021-ddr3l.eprj3`, `pcb/PCB1.epcb2`, `sch/*.esch2`). **No manual or automated post-conversion edits were applied to the files in this directory** (preserved verbatim as the raw converted baseline; a separate traceable schema-repaired copy lives in `../external_orangecrab_r021_ddr3l_repaired/`).
- **License of Converted Hardware Files**: In accordance with CERN OHL v1.2 §3.4(e), the converted hardware documentation in this directory (`examples/external_orangecrab_r021_ddr3l/`) remains licensed under **CERN OHL v1.2**. Per CERN OHL v1.2 §2.3, the `DDR-TunePro` software source code in `src/` remains licensed separately under MIT.

## Pre- vs Post-Conversion Integrity & Strict Format Audit

| Check Item | Upstream KiCad 8.0 (`OrangeCrab.kicad_pcb` / `*.kicad_sch`) | Raw Converted `.eprj3` (`examples/external_orangecrab_r021_ddr3l/`) | Status / Honest Disclosure |
|---|---:|---:|---|
| Copper Layers | 6 (`F.Cu`, `In1..In4`, `B.Cu`) | 6 (`1, 15, 16, 17, 18, 2`) | Exact match (6/6) |
| Stackup Dielectric Table | Absent (`hasStackupBlock = false`) | `JLC_PRESET_FALLBACK` (`JLC06161H-3313`) | **Disclosed gap**: upstream KiCad PCB omits `(stackup ...)`; `DDR-TunePro` explicitly labels fallback to standard 6-layer JLC preset |
| Design Rules | `OrangeCrab.kicad_pro`: `0.0889 mm` (`3.5 mil`) clearance & width across 6 layers | `RULE_TEMPLATE: "JLCPCB Capability(Two Layers Board)"` (`4.02 / 5.98 mil` clearance) | **Disclosed converter mismatch**: `kicad-to-easyeda-eprj3 v1.0.9` ignored KiCad 6-layer `3.5 mil` rules and stamped a 2-layer clearance template |
| Components / Footprints | 163 (`U3=LFE5U-25F-8MG285C`, `U4=MT41K64M16TW-107`) | 163 | Exact match (163/163) |
| Vias (total / 50 DDR3L nets) | 441 / exact per-net match | 441 / 0 mismatches across 50 DDR3L nets | Exact match (441/441) |
| Track Segments (50 DDR3L nets) | 7,280 KiCad segments (0 arcs) | 7,298 `.epcb2` tracks (0 arcs) | Unrounded 50-net copper delta $\approx 2.96 \times 10^{-8}\text{ mm}$; display-rounded (0.01 mm) max diff `0.005 mm` (`RAM_D15`) |
| Copper Zones & Keepouts | 40 KiCad zones (`35` copper pours + `5` 6-layer keepouts) | `35` `POUR` + `30` `REGION` (`PROHIBIT: COPPER`, `5 × 6` layers) | All 40 zones converted (`35` pours + `30` per-layer keepout regions) |
| Termination Resistors (`R5`, `R13`) | `51R` (AC split-termination `RAM_CK±` via `C27`) | Preserved in `comp.name = "51R"` | Parsed via `comp.value \|\| comp.name` as `PARALLEL_AC_SPLIT` |
| Strict `lceda-pro format validate` (8 files total) | N/A | **995 errors total**: `PCB1.epcb2` (`975`: `878` `SCHEMA_REQUIRED` + `97` `TYPE_NOT_IN_DOC`), `FPGA.esch2` (`12` `LINE_GROUP_DANGLING` from 6 KiCad `no_connect` markers), `IO.esch2` (`6`: `4` `LINE_GROUP_DANGLING` from 2 `no_connect` markers + `2` `GEOM_DEGENERATE` 0×0 `RECT` in upstream `Device:LED_ARGB`), `POWER.esch2` (`2` `GEOM_DEGENERATE` 0×0 `RECT` in upstream `Device:LED_ARGB`); `DECOUPLING`, `DRAM`, `OrangeCrab`, `SDMMC` = `0` errors each | **Honest raw-conversion verdict**: `FORMAT_INVALID`; static check halts before JLCEDA Pro reopen. See `../external_orangecrab_r021_ddr3l_repaired/` for the traceable schema-repaired copy (8/8 files `0` errors). |

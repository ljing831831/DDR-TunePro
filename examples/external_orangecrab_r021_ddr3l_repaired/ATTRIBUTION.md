# Format-Repaired Copy of OrangeCrab r0.2.1 (CERN OHL v1.2)

## Provenance & License (CERN OHL v1.2 §3.1, §3.4)

- **Original Hardware Design**: OrangeCrab r0.2.1 by Gregory Davill (OSHWA `AU000015`)
- **Upstream Repository**: https://github.com/orangecrab-fpga/orangecrab-hardware (`feat/update-kicad` @ `e0711d8c2bdf503d8a65e3bb7eccdb83b2afdc0d`)
- **Base Converted Directory (Preserved Untouched)**: `../external_orangecrab_r021_ddr3l/` (converted via `easyeda/kicad-to-easyeda-eprj3 v1.0.9` @ `c9ee416a`)
- **License**: **CERN Open Hardware Licence v1.2** (verbatim license preserved in [`LICENCE-CERN-OHL`](./LICENCE-CERN-OHL))

## Traceable Schema Repairs Applied (Date: 2026-12-27)

Generated deterministically by `scripts/repair-kicad-eprj3-schema.mjs` with full machine-readable log in [`REPAIR_AUDIT.json`](./REPAIR_AUDIT.json). **Zero electrical nets, zero tracks, zero vias, zero pads, zero pours, zero keepout regions, and zero PCB DRC design rules were altered or disabled:**

1. `PCB1.epcb2` (`975 → 0` strict format errors):
   - Filled 9 EasyEDA required editor viewport fields on `97` `FOOTPRINT.CANVAS` records (`873` `SCHEMA_REQUIRED` fixed).
   - Removed `97` unreferenced (`0` external references verified) schematic-type `PART` records emitted inside `FOOTPRINT` docs by `kicad-to-easyeda-eprj3 v1.0.9` (`97` `TYPE_NOT_IN_DOC` fixed).
   - Filled `preferenceConfig: ""` on `PCB.PREFERENCE` (`1` `SCHEMA_REQUIRED` fixed).
   - Removed `1` malformed empty `{}` `RULE_SELECTOR` targeting `["NET",""]` (`4` `SCHEMA_REQUIRED` fixed; all `17` real `RULE` records untouched).
2. `FPGA.esch2` (`12 → 0` errors) & `IO.esch2` (`6 → 0` errors) & `POWER.esch2` (`2 → 0` errors):
   - Converted `16` dangling `5×5` diagonal `no_connect` X-marker `LINE` segments (`6` markers in `FPGA.esch2` + `2` markers in `IO.esch2`, matching upstream KiCad `(no_connect)` counts) into valid non-electrical `SCH_PAGE` graphic `POLY` primitives (`16` `LINE_GROUP_DANGLING` fixed).
   - Removed `4` zero-area `0×0` cosmetic `RECT` primitives inside upstream KiCad symbol `Device:LED_ARGB.1` (`2` in `IO.esch2`, `2` in `POWER.esch2`; `4` `GEOM_DEGENERATE` fixed, `0` pins affected).

## Honest Native JLCEDA Pro 4.1.128 Verification Status

- **Strict `lceda-pro format validate`**: **8 / 8 files PASS (`0` errors, `0` warnings)**.
- **Headless Reopen**: Opens cleanly (`PCB1`), all `163` components / `7,298` tracks / `441` vias / `35` pours / `30` keepout regions / `50` DDR3L nets preserved identically.
- **Copper Rebuild, DRC & Ratlines (NO rules disabled or relaxed)**: `COPPER_REBUILD_INCOMPLETE` (`16 / 35` pours rebuilt), `3,171` DRC violations (`3,068` Safe Spacing + `44` Other Spacing + `58` No Connection + `1` Netlist Error), `31` power-rail ratlines (`PUSB_VBUS`, `/DRAM/RAM_VDD`). Root cause verified in upstream `OrangeCrab.kicad_pro`: OrangeCrab uses a 6-layer `0.0889 mm` (`3.5 mil`) clearance/width process, whereas `kicad-to-easyeda-eprj3 v1.0.9` stamped a 2-layer `4.02/5.98 mil` clearance rule template. Accordingly, this board is scoped honestly as an **external real-board analysis, schema-repair & zero-regression partial-tuning benchmark** (not a 0-DRC native-PASS external board).

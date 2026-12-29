# External Hardware Attribution — ButterStick r1.0 (8-Layer Dual-Chip DDR3L)

- **Upstream Project**: ButterStick Hardware r1.0 (`butterstick-fpga/butterstick-hardware`, `hardware/ButterStick_r1.0`)
- **Upstream Repository**: https://github.com/butterstick-fpga/butterstick-hardware
- **Author**: Greg Davill (gsd / ButterStick FPGA)
- **License**: CERN Open Hardware Licence Version 2 — Strongly Reciprocal (`CERN-OHL-S v2`, full text preserved in [`LICENSE`](./LICENSE))
- **Hardware Architecture**: 8-layer PCB (`L1 / L15(GND) / L16 / L17 / L18 / L19 / L20(GND) / L2`), Lattice `ECP5UM5G_85_CABGA381` FPGA + dual 96-ball DDR3L chips (`U11` & `U12`, `MT41K64M16TW-107`), 350 components, 19,487 tracks, 1,163 vias, 53 copper pours, 55 classified DDR3L nets (45 Fly-by multi-drop nets + 10 Point-to-Point nets, 0 disconnected nets, 0 reference-plane split crossings).
- **Conversion & Auditable Schema Repair**: Converted from upstream KiCad 6 files via official `easyeda/kicad-to-easyeda-eprj3` v1.0.9, then passed through `scripts/repair-kicad-eprj3-schema.mjs` (zero electrical/copper changes; full invariant log and `lceda-pro format validate` counts recorded in [`REPAIR_AUDIT.json`](./REPAIR_AUDIT.json)).
- **Disclaimer**: Included solely as a third-party open-source hardware test benchmark to verify DDR-TunePro's blind generalization on dense 8-layer multi-chip DDR3L layouts. No affiliation with or endorsement by the upstream author is implied.

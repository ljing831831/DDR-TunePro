# External Hardware Attribution — Antmicro LPDDR4 Testbed

- **Upstream Project**: Antmicro LPDDR4 Testbed (`antmicro/lpddr4-testbed`)
- **Upstream Repository**: https://github.com/antmicro/lpddr4-testbed
- **License**: Apache License 2.0 (full text preserved in [`LICENSE`](./LICENSE))
- **Hardware Architecture**: 6-layer PCB (`L1 / L15(GND) / L16 / L17(GND) / L18 / L2`), Micron `MT53E1G32D2NP-046` 200-ball WFBGA LPDDR4 SDRAM + 260-pin SO-DIMM edge connector (`J1`), 68 components, 1,240 straight tracks, 258 curved arc segments, 248 vias, 35 classified LPDDR4 signal nets (Channel A: 16-bit DQ, 2× differential DQS, 2× DMI, differential CK, CA0–CA5, CKE0, CS0, ODT_CA, RESET_N).
- **Conversion & Auditable Schema Repair**: Converted from upstream KiCad 7/8 files via official `easyeda/kicad-to-easyeda-eprj3` v1.0.9, then passed through `scripts/repair-kicad-eprj3-schema.mjs` (zero electrical/copper changes; every invariant and `lceda-pro format validate` 5/5 0-error check logged in [`REPAIR_AUDIT.json`](./REPAIR_AUDIT.json)).
- **Disclaimer**: Included solely as a third-party open-source hardware test benchmark to verify DDR-TunePro's blind generalization across real LPDDR4 SO-DIMM layouts. No affiliation with or endorsement by Antmicro Ltd. is implied.

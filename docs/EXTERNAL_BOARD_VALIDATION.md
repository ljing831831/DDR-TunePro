# 外部授权真实开源 DDR3L 板卡验证报告（OrangeCrab r0.2.1，`v1.2.1`）

> 验证时间：`2026-12-27` · 自动化回归测试：[`test/external-orangecrab.test.mjs`](../test/external-orangecrab.test.mjs)  
> 原始转换原件（原样保留未改动）：[`examples/external_orangecrab_r021_ddr3l/`](../examples/external_orangecrab_r021_ddr3l/) · [`ATTRIBUTION.md`](../examples/external_orangecrab_r021_ddr3l/ATTRIBUTION.md)  
> 独立格式修复副本（零电气/规则改动）：[`examples/external_orangecrab_r021_ddr3l_repaired/`](../examples/external_orangecrab_r021_ddr3l_repaired/) · [`REPAIR_AUDIT.json`](../examples/external_orangecrab_r021_ddr3l_repaired/REPAIR_AUDIT.json)

---

## 一、明确验收定位（严守口径边界）

> **严谨表述**：已在真实开源 6 层 DDR3L 工程（OrangeCrab r0.2.1）上完成**网络提取、物理时延模型分析、局部避障调优、以及可追溯格式修复后的 8/8 严格格式校验与 `JLCEDA Pro` 无头重开（调优前后原生 DRC/飞线零新增）**；但因上游转换器将 2 层板间距规则模板写入了 6 层 0.8 mm BGA 工程，原生全量铺铜重建（`16/35`）与 DRC（`3,171` 项，不关闭任何规则）尚未达到 0-DRC 原生 PASS，也**未进行实物板卡示波器/TDR 电气测量**。本案例明确限定为**外部真实板卡分析与零退化局部调优实证案例**。

---

## 二、外部板卡选型与开源授权合规

- **设计名称**：**OrangeCrab r0.2.1**（`22.86 mm × 50.8 mm` Feather 尺寸，6 层板）
- **核心器件**：Lattice ECP5 FPGA（`U3: LFE5U-25F-8MG285C`，0.8 mm csfBGA285）+ Micron DDR3L x16（`U4: MT41K64M16TW-107`，96-ball FBGA）
- **原作者 / 仓库**：Gregory Davill · `https://github.com/orangecrab-fpga/orangecrab-hardware`（`feat/update-kicad` 分支 commit `e0711d8c`，原生 KiCad 8.0 格式）
- **开源协议**：**CERN Open Hardware Licence v1.2**（OSHWA `AU000015`）；完整原文保留于两个目录的 `LICENCE-CERN-OHL` 中，并按 §3.1/§3.4 记录转换器版本与修复清单。
- **转换工具**：嘉立创官方开源转换器 `https://github.com/easyeda/kicad-to-easyeda-eprj3`（`v1.0.9`，commit `c9ee416a`）。

---

## 三、原始转换件完整性核对与 995 项格式错误溯源

| 核对维度 | 原始 KiCad 8.0 | 原始转换原件 (`external_orangecrab_r021_ddr3l`) | 溯源与核对结论 |
|---|---:|---:|---|
| 铜层数 | `6`（`F.Cu`, `In1..In4`, `B.Cu`） | `6`（`1, 15, 16, 17, 18, 2`） | ✅ 完整保留 (`6/6`) |
| 叠层介质参数 | 缺失 `(stackup ...)` 块 | `stackupSource: JLC_PRESET_FALLBACK` (`JLC06161H-3313`) | ⚠️ **如实披露**：源板无叠层块，工具透明回退嘉立创 6 层标准预设 |
| 设计规则模板 | `OrangeCrab.kicad_pro`：`0.0889 mm` (`3.5 mil`) 线宽与间距，`0.25 mm` 孔间距 | `RULE_TEMPLATE: "JLCPCB Capability(Two Layers Board)"`（`4.02/5.98 mil` 间距，`11.81 mil` 孔间距） | ⚠️ **如实披露**：上游转换器忽略了 KiCad 6 层 3.5 mil 规则，套用了 2 层默认规则模板 |
| 器件 / 封装 | `163` | `163`（含 `U3`、`U4`、`R5=51R`、`R13=51R`） | ✅ 完整保留 (`163/163`) |
| 过孔（全板 / 50 DDR 网） | `441` / 逐网核对 | `441` / 50 条 DDR 网 `0` 偏差 | ✅ 完整保留 (`441/441`) |
| 走线段与 50 DDR 网几何长度 | `7,280` 段（`0` 圆弧） | `7,298` `LINE`（`0` `ARC`） | ✅ 50 条 DDR3L 网未取整最大长度差约 **`2.96×10⁻⁸ mm`**（0.01 mm 展示舍入差 `0.005 mm`）；注：该几何保真度仅说明走线坐标无损，不代表介质/电气模型实测精度 |
| 铜区与禁布区（Zone） | `40` 个 Zone（`35` 铺铜 + `5` 六层禁布区） | `35` `POUR` + `30` `REGION` (`PROHIBIT: COPPER`, `5 × 6` 层) | ✅ 全部 40 个 Zone 均已转换 |
| 严格格式校验 (`lceda-pro format validate`, 8 文件) | — | **合计 `995` 个错误**：<br>• `PCB1.epcb2`: **`975`**（`878` `SCHEMA_REQUIRED` + `97` `TYPE_NOT_IN_DOC`）<br>• `FPGA.esch2`: **`12`**（`LINE_GROUP_DANGLING`，对应源图 6 处 `no_connect` 叉号）<br>• `IO.esch2`: **`6`**（`4` `LINE_GROUP_DANGLING` 对应 2 处 `no_connect` + `2` `GEOM_DEGENERATE` 对应源符号 `Device:LED_ARGB` 0×0 退化矩形）<br>• `POWER.esch2`: **`2`**（`GEOM_DEGENERATE` 同上）<br>• `DECOUPLING` / `DRAM` / `OrangeCrab` / `SDMMC`: 各 `0` 错误 | ❌ 原始转换件为 `FORMAT_INVALID`（`v1.2.0` 文档曾误写“7 页原理图全通过”，已在 `v1.2.1` 彻底更正）；其中 `991` 项为转换器结构缺陷，`4` 项为上游 KiCad 符号 `Device:LED_ARGB` 原生退化矩形 |

---

## 四、独立可追溯格式修复副本与 `JLCEDA Pro` 原生复验（零规则关闭）

在完整保留上述原始转换件的前提下，使用确定性脚本 [`scripts/repair-kicad-eprj3-schema.mjs`](../scripts/repair-kicad-eprj3-schema.mjs) 生成独立副本 [`examples/external_orangecrab_r021_ddr3l_repaired/`](../examples/external_orangecrab_r021_ddr3l_repaired/)：
- **仅修复上述 995 项纯格式/图形结构缺陷**（补全 97 处 `FOOTPRINT.CANVAS` 编辑器网格字段、移除 97 处 `0` 引用的 `FOOTPRINT.PART`、补齐 `PREFERENCE.preferenceConfig`、移除空 `{}` `RULE_SELECTOR`、将 16 条非电气 `no_connect` 叉号线转为非电气 `POLY`、移除 4 处 0×0 不可见装饰矩形）；**不改任何网络、不改任何走线/过孔/焊盘/铺铜/禁布区、不放宽也不关闭任何 DRC 规则**。
- **不变量校验**：修复前后器件 `163/163`、走线 `7,298/7,298`、过孔 `441/441`、铺铜 `35/35`、禁布区 `30/30`、50 条 DDR3L 网络及完整时序分析摘要 **100% 逐字段一致**。
- **实机 `JLCEDA Pro 4.1.128` 调优前后无头对比**：

| 原生实机核验指标 | 原始转换件 | 独立格式修复副本（调优前） | 修复副本经 `DDR-TunePro tune` 后（调优 3 网 / 阻塞 24 网 / 0 原理图补丁） | `DDR-TunePro` 变更增量 |
|---|---:|---:|---:|---:|
| 严格 `format validate`（1 PCB + 7 SCH） | `4 / 8`（`995` 错误） | **`8 / 8`（`0` 错误 `0` 警告）** | **`8 / 8`（`0` 错误 `0` 警告）** | **`+0` 错误** |
| `JLCEDA Pro` 无头打开 PCB | ❌ 未挂载 | ✅ 成功打开 (`PCB1`) | ✅ 成功打开 (`PCB1`) | 正常 |
| ID 级 + 锁定图元双 SHA-256 保护 | — | — | **`PASS`** | 零误改 |
| 铺铜重建 (`rebuildAllCopperRegions`) | 未执行 | `16 / 35`（`COPPER_REBUILD_INCOMPLETE`） | `16 / 35`（`COPPER_REBUILD_INCOMPLETE`） | **`0` 变化** |
| 原生全规则 DRC 数量 (`checkDetailed`) | 未执行 | `3,171`（`3,068` 2 层安全间距 + `44` 孔间距 + `58` 未连接 + `1` 网表同步） | **`3,171`** | **`+0` 新增 DRC 违规** |
| 分页飞线数量 (`getRatlines`) | 未执行 | `31`（均为电源网如 `PUSB_VBUS`、`/DRAM/RAM_VDD`） | **`31`** | **`+0` 新增飞线** |

> **关键结论**：① 在不关闭任何 DRC 规则的前提下，上游转换器的 2 层默认规则模板导致该 6 层 0.8 mm BGA 板原件即存在 `3,171` 项基础间距违规与 `19` 处电源铜皮无法填充，因此修复副本按 `DDR-TunePro` 严格门禁诚实返回 `COPPER_REBUILD_INCOMPLETE (ok: false)`，不伪造原生 PASS；② 在此基础上，`DDR-TunePro` 对其 3 条可绕线 DDR 网络插入 `12` 条线段 + `9` 段相切圆弧后，**`8/8` 严格格式仍全过、原板 `3,171` 项 DRC 与 `31` 条飞线均实现零新增**。

---

## 五、在真实量产板上暴露并修复的 4 项通用工程问题及分析发现

首次在 OrangeCrab r0.2.1 上运行暴露并通用化修复了 4 项真实问题：
1. **细离散蛇形绕线防短路**（`MERGE_TOL_MIL: 2.5 → 0.25 mil` + 独立偏心焊盘着陆边）；
2. **三层共用通孔防重复计数**（按主路径唯一遍历过孔边统计，消除 `2 → 4` 过孔虚增）；
3. **JEDEC 异步 `RESET#` 独立归类**（`RAM_RESET# → RESET_ASYNC`，不再误入 `ADDR_CMD` 同步偏斜检查）；
4. **交流分裂端接识别**（通过另一端所连器件角色识别 `R5/R13 (51R) → C27` 为 `PARALLEL_AC_SPLIT`，调优时 `schematicPatches = 0` 不误改）。

在 `DDR3L-1600` 标准预算下（分析耗时 `487 ms`）：
- 精确提取全部 **`50` 条 DDR3L 网络**（同板 `IO_A0..A5` 与 `FPGA_RESET` **0 误报**），`DQS0/DQS1` 偏斜 `0.01 / 0.24 ps`，`LANE0/LANE1` 偏斜 `1.98 / 1.25 ps`（PASS）；
- **`CK0` 模型路径差 `5.33 ps`**：`RAM_CK+` 与 `RAM_CK-` 整网总铜长分别为 `21.70 / 21.71 mm`，但 `U3 → U4` 路径长为 `17.50 / 18.31 mm`（模型飞行时间 `123.14 / 128.47 ps`），L2 端接支路尾段为 `5.58 / 4.78 mm`。**口径说明**：该 `5.33 ps` 为基于路径层段与过孔延时模型的计算差值（尾段长度解释了整网总长为何接近），尚不能等同于实测支路反射电气偏斜；且交流分裂端接在拓扑仿真中按等效并联电导折算，并非完整差分耦合端接网络实测。
- **`ADDR_CMD` 跨层与过孔模型时延差 `37.61 ps`**：`RAM_A4`（L1 0 过孔微带 `15.00 mm → 88.20 ps`）与 `CK`（L16 2 过孔带状 `125.81 ps`）在模型内相差 `37.61 ps`（超 DDR3L-1600 30 ps 预算；在 OrangeCrab 实际 ECP5 DDR3L-800 运行速率下裕量充足）。

---

## 六、新增两块真实开源 DDR 外部实板盲测验证（3 实板矩阵）

为验证 DDR-TunePro 在未见过的架构（SO-DIMM 边缘连接器、LPDDR4 200-ball WFBGA、8 层双颗粒 Fly-by 19k 走线）上的盲测泛化能力，新增引入两块授权清晰的现代 KiCad 开源硬件并纳入自动化回归测试（[`test/report-and-workbench.test.mjs`](../test/report-and-workbench.test.mjs)）：

| 外部开源实板 | 开源协议 | 层数与核心器件 | 规模（器件 / 走线 / 过孔） | 提取 DDR 网络与拓扑 | 严格 `format validate` 核验 | 盲测暴露并通用化修复的引擎能力 |
|---|---|---|---|---|---|---|
| **1. OrangeCrab r0.2.1** | CERN OHL v1.2 | 6 层 · Lattice ECP5-25F + Micron DDR3L x16 | `163` / `7,298` / `441` | `50` 网 DDR3L（`0` 断路） | 修复副本 **`8/8` 文件 `0` 错误** | 0.25 mil 精细防短路、三层通孔去重、`RESET_ASYNC`、交流分裂端接 |
| **2. Antmicro LPDDR4 Testbed** (`examples/external_antmicro_lpddr4/`) | **Apache-2.0** | 6 层 · Micron `MT53E1G32D2NP-046` WFBGA-200 + 260-pin SO-DIMM `J1` | `68` / `1,240` 线 + `258` 弧 / `248` | `35` 网 LPDDR4（Channel A 2 字节组，**`0` 断路**，字节组偏斜 `0.96 ps`，`ODT_CA_A` 偏斜 `36.96 ps`） | **`5/5` 文件（PCB + 4 原理图）`0` 错误 `0` 警告** | 非铜层（阻焊 L5/L6）叠层过滤、6 层非对称平面自动识别（L15/L17）、LPDDR4 `_A/_B`/`DMI`/`CA`/`DQ_S0_TA` 解析、SO-DIMM 边缘连接器源端提升、圆头端帽微重叠连通 |
| **3. ButterStick r1.0** (`examples/external_butterstick_r10_ddr3l/`) | **CERN OHL-S v2** | **8 层** · Lattice `ECP5-85F` + **双颗粒** 96-ball DDR3L (`U11` / `U12`) | `350` / **`19,487`** / `1,163` | `55` 网 DDR3L（`45` Fly-by + `10` P2P，**`0` 断路、`0` 跨分割**；检出 `LANE0` `21.36 ps`、`ADDR_CMD` `52.65 ps`） | **`PCB1.epcb2` `0` 错误**（17 页原理图中 2 页 `0` 错，15 页保留上游转换器格式错误，如实披露） | 8 层动态平面/带状线叠层模型、KiCad 层次路径 `/FPGA-DDR3L/*` 剥离、无 MPN 副 DRAM BGA 自动拓扑推断、超大规模密板闭环试调（安全调优 4 网 / 拦截 34 拥挤网 / `22,688` 图元 SHA-256 零扰动） |

> **统一诚实边界**：以上 3 块外部板卡均已完成原生解析、物理时延/拓扑/跨分割/5 工艺角敏感性分析与严格格式校验审计；当前本机未开启 `JLCEDA Pro` 桌面桥接，且未对任何外部板开展实物示波器/TDR 实测，上述结果严格限定为**第三方开源实板数字化工程验证与求解器盲测证据**。

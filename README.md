# DDR-TunePro (`v1.2.1`)

> **#嘉立创EDA AI生态热身赛**  
> **面向嘉立创 EDA 专业版（`.eprj3`）的 DDR / 高速并行总线物理时延预算、拓扑诊断与闭环圆弧等长调优引擎**
>
> 参赛赛道：**工具生态赛道**（对应官方参考方向「工具 #2：DDR 布线调优助手」；核心求解与写回引擎完全不依赖大模型即可独立运行，同时提供零依赖 stdio MCP Server 与 Agent Skill 无缝接入任意 AI Agent）

---

## 为什么做 DDR-TunePro？

常规 PCB 工具的“等长绕线”仅按 **2D 毫米几何长度**拉齐，但高速 DDR3 / DDR3L / DDR4 / LPDDR4 走线决定成败的是 **物理飞行时间（ps）与通道信号完整性**：

1. **跨层相速度陷阱（Cross-Layer Velocity Trap）**：在嘉立创 6 层板（`JLC06161H-3313`）上，外层微带线相速度约 `172–178 mm/ns`（约 `5.7 ps/mm`），内层带状线相速度约 `144–148 mm/ns`（约 `6.9 ps/mm`），再叠加过孔 Z 向穿透延时。两条 2D 平面长度差为 `0.00 mm` 的跨层走线，实际潜伏高达 **49.26 ps**（统一正式参数下 `ngspice-47` 独立复证阶跃时延差 **59.3 ps**）隐藏偏斜，直接吞噬 LPDDR4-3200（UI = `312.5 ps`）有效采样窗口。
2. **多颗粒拓扑、端接支路尾巴与参考面盲区**：Fly-by 菊花链颗粒时延梯度、T 型分支不对称反射、DRAM 焊盘之后的分裂端接支路、相邻参考平面跨分割以及 `0R` 串联端接失配，在常规 ERC/DRC 中无法检出。
3. **蛇形自耦与改线安全**：间距过密（`< 3W`）的蛇形绕线会引起奇模自耦加速效应；粗暴覆写输出目录或同名文件存在误删原工程或覆盖用户新增文件的风险。

`DDR-TunePro` 采用 **纯 Node.js ≥ 20 ESM（零第三方依赖、零编译、跨平台开箱即用）**，实现 `.eprj3`/`.epcb2`/`.esch2` 原生解析 → 物理时延与拓扑有序 ABCD 树眼图求解 → 避障 $C^1$ 连续相切圆弧绕线 → **全目标预检防覆盖 + 图元 ID 级与锁定图元双 SHA-256 零扰动门禁** → **`lceda-pro` 原生无头重开（完整重铺铜 + 一致性 DRC `state="passed"` + 0 飞线）** 的完整闭环。

---

## 核心工程架构与正确性保证（`v1.2.1` 加固）

```text
.eprj3 / .epcb2 / .esch2 原始工程
   │
   ▼ [1] 原生日志流解析器 (src/eda/eprj3-parser.mjs)
   │     支持多 DOCHEAD 流、墓碑删除记录、封装焊盘世界坐标变换、LAYER_PHYS(zIndex)、POUR/REGION
   ▼ [2] 物理场、拓扑与精确 ABCD 树内核 (src/physics/* & src/ddr/*)
   │     ├─ Hammerstad-Jensen 微带 + Wadell/IPC-2141 偏置带状线 ε_eff / Z0 / v_p / α(f)
   │     ├─ 0.25 mil 精细顶点容差（不短路 0.9 mil 离散蛇形圆弧）+ 路径唯一过孔计数（杜绝三层通孔重复计数）
   │     ├─ 过孔 Z 向穿透延时 + Goldfarb L/C π 模型 + λ/4 过孔残桩谐振预警
   │     ├─ 相邻参考面多边形（POUR/REGION）跨分割长度与回路电感跳变审计
   │     ├─ 并行耦合段 NEXT/FEXT 串扰 + <3W 蛇形自耦加速折扣
   │     ├─ 严格参考信号完备性与多通道时钟隔离：缺失 DQS / 差分对不完整 / 单地址无 CK / CH0-CH1 未授权跨通道借用时钟绝不返回 PASS（返回 INCONCLUSIVE）
   │     ├─ JEDEC 异步 RESET# 独立归类（RESET_ASYNC）+ 交流分裂端接识别（PARALLEL_AC_SPLIT）+ DRAM 连通性防误匹配
   │     └─ 拓扑有序递归 ABCD 树（梯形积分消除 dt/2 偏置，100% 满足共线分段不变性）+ PRBS-7 眼图 + 逐网独立端接扫参（与 ngspice-47 交叉验证统一复用 buildChannelCfgForNet）
   ▼ [3] 避障 C¹ 连续相切圆弧绕线器 (src/geometry/meander-tuner.mjs)
   │     ├─ 亚皮秒级浅波微调（4 圆弧 Newton 求解，<0.01 mil 误差）
   │     ├─ 大偏斜圆弧 U 型多波（强制 R ≥ 2W => 边到边间距 ≥ 3W 抗自耦）
   │     ├─ 局部走廊受阻时启用 Minimax DQS 居中策略，防止偏斜退化，并诚实上报阻塞坐标与整改建议
   │     └─ 物理不可解走廊绝不发射违例铜皮
   ▼ [4] 安全写回与严格原生重开签核 (src/eda/eprj3-writer.mjs & lceda-cli.mjs)
         ├─ v2 受管文件所有权清单 + 刷新前全目标非受管冲突原子预检：在删除或复制任何文件之前预检全部源工程、单文件与报告路径；命中任何非受管用户文件同名/路径前缀冲突立即抛出 UNSAFE_OUTPUT_CONFLICT 并保持目录字节 100% 不变
         ├─ 图元 ID 级 + 锁定图元双 SHA-256 零扰动检验（涵盖非删除 LINE/ARC、全部 VIA、完整 POUR 轮廓、REGION、板框、器件、焊盘）
         ├─ lceda-pro format validate（0 错误）+ 无头重开（三态铺铜校验拒收部分重建/缺失字段 + DRC 内部一致性校验 + ratlineCount === 0）
         └─ 严格分列 5 项独立裁决（timingBefore / timingAfter / tuningOutcome / primitiveIntegrity / nativeVerify）
```

---

## 3 分钟快速上手（零安装依赖 · 干净环境一键复现）

前置环境：**Node.js ≥ 20**（离线分析、调优、交互式工作台与单元测试无需任何外部 npm 包；原生重开签核自动探测本机 **嘉立创 EDA 专业版 `lceda-pro` CLI**；独立瞬态交叉验证自动探测 `ngspice_con`）。

```bash
# 1. 检测本地运行环境与 lceda-pro CLI 桥接状态
node bin/ddr-tunepro.mjs doctor

# 2. 运行全部 39 项自动化测试（物理公式、统一参数 ngspice-47 瞬态交叉验证、3 块真实开源外部 DDR 板卡、盲测网络名置换/字节组重命名泛化、5 工艺角 PVT 敏感性、全目标冲突防覆盖/多通道隔离/载荷一致性、三维度统一状态判定/工程导入校验、受跟踪工作台与现场盲测 API、4 项 MCP 工具及 4 案例端到端闭环）
npm run test:all

# 2b. 运行真实 Chrome 浏览器端到端交互与离线移动端验收脚本（输出截图与结构化日志）
npm run verify:browser -- --mode after --out ./output/browser-verify

# 2c. 自动录制 1600×900 端到端实操演示视频（零依赖原生 H.264 MP4）
npm run record:demo -- --out ./output/DDR-TunePro_demo_1600x900.mp4

# 3. 只读分析单套工程（示例：外部开源 6 层 DDR3L / 6 层 LPDDR4 / 8 层双 DDR3L 真实板卡）
node bin/ddr-tunepro.mjs analyze examples/external_orangecrab_r021_ddr3l_repaired --profile DDR3L-1600
node bin/ddr-tunepro.mjs analyze examples/external_antmicro_lpddr4 --profile LPDDR4-3200
node bin/ddr-tunepro.mjs analyze examples/external_butterstick_r10_ddr3l --profile DDR3L-1600

# 4. 运行 5 工艺角板材制造偏差（εr/H/W）与硅片驱动 PVT（Zdrv ±15%）敏感性分析
node bin/ddr-tunepro.mjs sensitivity examples/case2_ddr3_tbranch_termination

# 5. 一键生成全部 4 套内置基准工程与 3 块真实外部实板的交互式离线报告
npm run benchmarks:run
npm run external:reports

# 6. 启动已入库受跟踪的交互式工程工作台（src/workbench/server.mjs，内置「分析本地工程」现场盲测入口与左右同步传播动画）
npm run workbench
# 或直接执行：node bin/ddr-tunepro.mjs serve --port 18765

# 7. 若本机已安装嘉立创 EDA 专业版，可通过无头命令拉起桥接并执行 4/4 原生重开 DRC / 铺铜 / 飞线复验
"C:\Program Files\lceda-pro\lceda-pro.exe" open --headless true
node bin/ddr-tunepro.mjs benchmark --verify --overwrite
"C:\Program Files\lceda-pro\lceda-pro.exe" stop

# 8. 运行统一正式参数的独立 ngspice-47 跨 5 套工程瞬态交叉仿真与 6 档端接扫参验证
npm run validate:ngspice
```

---

## 四套基准工程实测成绩单

> 说明：下表时序、眼图与 `lceda-pro format validate` 结果已在最新提交版本中实时复跑；**嘉立创 EDA 原生无头重开（`--verify`）需在本地运行嘉立创 EDA 专业版桌面端以建立桥接**——下表原生重开列对应已连桥环境的实机复跑结果；若桌面端未启动，`benchmark --verify` 将如实返回 `BRIDGE_OFFLINE` 并记为未验证（详见 `ACCEPTANCE.md`）。**每一例眼图均严格在「同一网络、同一接收端、同一激励条件」下前后对比，明确拆列纯波形眼宽与系统眼宽，时序计算、格式检查与原生复验三维度独立汇报。**

| 基准案例 | JEDEC 规格 | 差分对内偏斜 (ps) | 字节组 DQ↔DQS (ps) | ADDR/CMD↔CK (ps) | T 分支不对称 (ps) | 同网同端眼图对照（纯波形 → 系统眼宽 / 过冲） | 时序裁决 (`timingAfter`) | 嘉立创 EDA 原生重开 (`nativeVerify`) |
|---|---|---:|---:|---:|---:|---|---|---|
| **Case 1** (`case1_ddr3l_flyby_6layer`) | DDR3L-1600 | `47.17 → 0` | `69.42 → 0` | `47.87 → 0` | `0 → 0` | `DQ7 → U2`：波形 `605.5 → 605.5 ps`；系统 `536.0 → 605.5 ps`；过冲 `1.3% → 1.3%` | **`PASS`** | **`PASS` (`drcState=passed`, DRC=0, 飞线=0, 铺铜 `2/2`)** |
| **Case 2** (`case2_ddr3_tbranch_termination`) | DDR3L-1600 (ADDR 1T=800MT/s) | `73.36 → 0` | `—` | `39.24 → 2.56` | `133.70 → 0` | `A0 → U3`：波形 `1132.8 → 1171.9 ps`；系统 `1093.6 → 1169.3 ps`；过冲 **`39.6% → 0%`** | **`PASS`** | **`PASS` (`drcState=passed`, DRC=0, 飞线=0, 铺铜 `2/2`)** |
| **Case 3** (`case3_lpddr4_crosslayer_trap`) | LPDDR4-3200 | `0 → 0` | `49.26 → 0`（平面差 `0.00 mm`） | `—` | `—` | `DM0 → U2`：波形 `293.0 → 293.0 ps`；系统 `243.7 → 293.0 ps`；过冲 `0.3% → 0.3%` | **`PASS`** | **`PASS` (`drcState=passed`, DRC=0, 飞线=0, 铺铜 `2/2`)** |
| **Case 4** (`case4_adversarial_split_congested`) | DDR4-2400 | `0 → 0` | **`30.77 → 15.72`**（降幅 **`48.91%`**，Minimax 防退化；5 网跨分割 + 2 网走廊阻塞） | `—` | `—` | `DQ3 → U2`：波形 `390.6 → 390.6 ps`；系统 `359.9 → 375.2 ps`；过冲 `0.6% → 0.6%` | **`FAIL`**（预期：仍余跨分割与受阻网，需先人工修补参考面并扩宽走廊） | **`PASS` (`drcState=passed`, DRC=0, 飞线=0, 铺铜 `3/3`)** |

---

## 独立外部验证证据（`v1.2.1` 统一参数与严谨口径）

1. **3 块授权明确的外部真实开源 DDR 硬件实板盲测验证（[`docs/EXTERNAL_BOARD_VALIDATION.md`](./docs/EXTERNAL_BOARD_VALIDATION.md)）**：
   - **OrangeCrab r0.2.1**（CERN OHL v1.2，6 层 Lattice ECP5-25F + DDR3L x16，`7,298` 走线 / `50` 条 DDR3L 网）：原始转换件原样保留（`995` 项转换器格式错）；可追溯修复副本（零电气改动）达成 **`8/8` 文件严格格式 `0` 错误**、`JLCEDA Pro` 无头打开及调优 3 网零新增违规（因上游 2 层规则模板限制，原板即有 `3,171` 项基础间距违规，诚实返回 `COPPER_REBUILD_INCOMPLETE`，绝不关闭规则）。
   - **Antmicro LPDDR4 Testbed**（Apache-2.0，6 层 Micron `MT53E1G32D2NP-046` 200-ball WFBGA + 260-pin SO-DIMM 边缘连接器 `J1`，`1,240` 走线 + `258` 弧线 / `35` 条 LPDDR4 网）：暴露并通用化修复了非铜层阻焊区过滤、LPDDR4 `_A/_B`/`DMI`/`CA`/`DQ_S0_TA` 命名、SO-DIMM 边缘连接器发射源识别与 KiCad 圆头端帽微重叠连通；可追溯修复后达成 **`5/5`（1 PCB + 4 原理图）严格格式 `0` 错误 `0` 警告**，`0` 断路，字节组偏斜 `0.96 ps`，并自动检出金手指区 `~1.5 mm` 合理地平面回缩与 `ODT_CA_A` 相对时钟 `36.96 ps` 偏斜。
   - **ButterStick r1.0**（CERN OHL-S v2，8 层 Lattice `ECP5-85F` + **双颗粒** 96-ball DDR3L `U11`/`U12`，`19,487` 走线 / `1,163` 过孔 / `350` 器件 / `55` 条 DDR3L 网）：暴露并通用化修复了 8 层动态平面/带状线叠层模型、KiCad 层次网络路径 `/FPGA-DDR3L/*` 与无 MPN 副颗粒自动拓扑推断；实现 **`45` 条双颗粒 Fly-by + `10` 条点对点零断路解析**、`PCB1.epcb2` 严格格式 `0` 错误（17 页原理图中 2 页 0 错、15 页保留上游转换器格式问题，如实披露），闭环试调安全优化 4 网（生成 33 段圆弧）、诚实拦截 34 条 BGA 拥挤网且 `22,688` 项未改图元 SHA-256 零扰动。
2. **板材制造偏差与硅片 PVT 5 工艺角敏感性分析（`src/physics/sensitivity.mjs`）**：
   - 自动扫描 FR-4 介电常数 $\varepsilon_r \pm 10\%$、介质厚度 $H \pm 10\%$、铜线蚀刻 $W \pm 0.5\text{ mil}$ 及硅片驱动阻抗 $Z_{\text{drv}} \pm 15\%$ 五个工艺角（`Nominal` / `Fast-Low-εr` / `Slow-High-εr` / `εr +10%` / `εr -10%`），输出各铜层特征阻抗 $Z_0$ 波动包络与最坏工艺角眼图/过冲边界。
2. **独立 `ngspice-47` 瞬态交叉仿真与定量误差表（[`docs/NGSPICE_CROSSCHECK.md`](./docs/NGSPICE_CROSSCHECK.md)）**：
   - 与正式调优器 **100% 统一复用 `buildChannelCfgForNet` 与 `profile: "auto"`**（附 `assertChannelConfigConsistency` 自动核验并将完整配置落盘至 [`docs/validation/ngspice-crosscheck.json`](./docs/validation/ngspice-crosscheck.json)）：
     - **Tier A（无损物理核心，7 通道跨 5 板）**：最大 $|\Delta t_{50}| = \mathbf{1.64\text{ ps}}$（48–60 Ω 端接线 $\le 0.27\text{ ps}$），最大过冲差 **`0.6 pp`**，最大波形 RMSE **`0.36%`**；Case 3 跨层陷阱复证偏差仅 **`0.1 ps`**（`59.2` vs `59.3 ps`）；Case 2 正式参数（`24 Ω` / `1.8 pF` / `800 MT/s`）6 档端接扫参推荐 **`33 Ω` vs `33 Ω`**（Spearman $\rho = \mathbf{1.000}$）。
     - **Tier B（生产级频变损耗 $\alpha(f)$ vs `ngspice` 常数 RLC `LTRA`）**：最大 $|\Delta t_{50}| = 4.00\text{ ps}$，开路地址线波形 RMSE `1.23%–2.36%`，Case 2 正式参数 6 档端接扫参推荐 **`22 Ω` vs `22 Ω`**（**与正式 CLI 推荐 `22 Ω` 完全一致**，Spearman $\rho = \mathbf{1.000}$）；并诚实量化 `LTRA` 常数直流电阻在 48–60 Ω ODT 线上导致的 `7.1%–11.6%` DC 压降差异，同时明确声明两者共享提取的等效电路拓扑，验证的是**求解器一致性而非实物实测**。
3. **同任务人工操作基线说明（[`docs/MANUAL_BASELINE.md`](./docs/MANUAL_BASELINE.md)）**：
   - 严格区分自动化实测耗时（`75–353 ms`；50 网外部实板审计 `487 ms`）与人工工序估算范围，在完成真人同条件计时实测前不宣称具体加速倍数。

---

## AI Agent 生态接入（MCP Server + Agent Skill）

内置零依赖 JSON-RPC 2.0 **stdio MCP Server** 与标准 **Agent Skill**（`skill/SKILL.md`），已通过 4 项工具端到端自动化测试（`test/mcp.test.mjs`）：

```json
{
  "mcpServers": {
    "ddr-tunepro": {
      "command": "node",
      "args": ["<DDR-TunePro路径>/bin/ddr-tunepro.mjs", "mcp"]
    }
  }
}
```

提供工具：`ddr_list_profiles`、`ddr_analyze`、`ddr_tune`（带输出目录安全拦截）、`ddr_verify`。

---

## 诚实模型边界与当前局限

1. **解析传输线与线性激励边界**：内置微带/带状线解析公式、Goldfarb 过孔 $\pi$ 模型及线性戴维南驱动源/ODT 模型面向板级快速闭环预审，尚未导入芯片厂商非线性 IBIS 模型，亦不等价于 3D 全波电磁场（FEM/FDTD）多导体耦合仿真或实板示波器/TDR 最终签核；交流分裂端接按等效并联电导折算。
2. **外部 KiCad 转换工程原生 DRC 边界**：外部真实板 OrangeCrab r0.2.1 的格式修复副本已实现 `8/8` 严格格式 0 错误、无头打开及调优零新增违规，但受上游转换器 2 层规则模板限制，原板即存在 `3,171` 项基础间距违规与 `16/35` 铺铜，尚无 0-DRC 原生 PASS 的第三方外部实板；原生 `.eprj3` 基准（Case 1–4）则实现 `4/4` 全闭环原生重开签核。
3. **局部避障走廊边界**：当前引擎只对未锁定线段在合法安全净空走廊内合成圆弧蛇形线，不自动移动器件、不自动修补跨分割参考面、不执行全局推挤重布。

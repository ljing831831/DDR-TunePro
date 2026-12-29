# DDR-TunePro (`v1.2.1`) 立项目标逐项验收与状态核查表（ACCEPTANCE MATRIX）

> 最近一次全量自动化、浏览器与实机 EDA 复验时间：`2026-12-29` · 运行环境：Windows + `Node.js v26.14.0` + `Chrome 159` + `JLCEDA Pro 4.1.128.eafc08c8` + `ngspice-47`  
> 自动化回归测试：**`39 / 39` 全部通过（`0` 失败、`0` 跳过）**；真实 Chrome 端到端交互与 7 份离线手机端报告复验通过（`0` 页面报错、`0` 控制台报错、`0` HTTP 错误）；4 套内置基准工程实机 `JLCEDA Pro` 无头重开 **`4 / 4 PASS`（`drcState=passed`、`DRC=0`、`飞线=0`、铺铜全重建 `2/2`~`3/3`）**。  
> 说明：本表严格区分**「本地已完成并可一键复现的自动化/浏览器/实机 EDA/独立仿真证据」**与**「尚待用户确认授权或真人参与的外部开源与社区验证项」**，不做夸大宣称。

---

## 一、核心技术目标（G1–G4）逐项核验

| 目标 ID | 核心目标 | 对应源码模块 | 一键复现命令 | 证据路径与实测指标 | 当前核验状态 |
|---|---|---|---|---|---|
| **G1** | 原生 `.eprj3`/`.epcb2` 解析、角色/命名鲁棒识别、多通道时钟隔离与 DDR 物理时延/拓扑引擎 | `src/eda/eprj3-parser.mjs`<br>`src/physics/stackup.mjs`<br>`src/physics/via-model.mjs`<br>`src/ddr/topology.mjs`<br>`src/ddr/timing-analyzer.mjs` | `npm run test`<br>`node bin/ddr-tunepro.mjs analyze examples/external_orangecrab_r021_ddr3l --profile DDR3L-1600` | `test/safety-and-robustness.test.mjs`、`test/external-orangecrab.test.mjs`<br>① Case 3/4 全部 17 条点对点网准确识别且 `U1=CONTROLLER` 不入接收端；<br>② 缺失单/双 DQS、差分对残缺、单地址无 CK、CH0/CH1 未授权跨通道借用 CK 均严格返回 `INCONCLUSIVE / pass: false`；<br>③ 外部真实开源 6 层 DDR3L 工程 **OrangeCrab r0.2.1** 精确提取全部 50 网（`0` 误报，50 网走线长度相对 KiCad 未取整最大差 `2.96×10⁻⁸ mm`），`DQS0/1` `0.01/0.24 ps`、`LANE0/1` `1.98/1.25 ps`，`CK0` 模型路径差 `5.33 ps`、`ADDR_CMD` 跨层差 `37.61 ps`；准确识别异步 `RESET#` 与交流分裂端接 `R5/R13`。 | **本地全量验证通过**（含外部真实 DDR3L 工程分析与无 DDR 官方案例板；未含实物电气测量） |
| **G2** | 参考面跨分割、串扰、拓扑有序 ABCD 树通道仿真与统一正式参数 `ngspice-47` 交叉验证 | `src/physics/return-path.mjs`<br>`src/physics/crosstalk.mjs`<br>`src/physics/channel-sim.mjs`<br>`src/validation/ngspice-crosscheck.mjs` | `npm run validate:ngspice`<br>`node --test test/physics.test.mjs test/validation-cross-check.test.mjs test/ngspice-crosscheck.test.mjs` | `docs/NGSPICE_CROSSCHECK.md`、`docs/validation/ngspice-crosscheck.json`<br>① 通过解析闭式电磁真值检验及 `1/2/4/8/16/32` 共线分段不变性检验；<br>② 与正式调优器 **100% 复用 `buildChannelCfgForNet` 与 `profile: "auto"`** 并启用 `assertChannelConfigConsistency` 自动核验（Case 4 自动 `DDR4-2400`，Case 2 自动 `24 Ω / 1.8 pF / 800 MT/s`）；<br>③ 独立 **`ngspice-47`** 覆盖 5 板 7 通道：Tier A 无损核心 $|\Delta t_{50}|_{\max} = \mathbf{1.64\text{ ps}}$（48–60 Ω 端接线 $\le 0.27\text{ ps}$）、过冲最大差 `0.6 pp`、波形 RMSE `0.03%–0.36%`；Case 3 跨层陷阱复证偏差 `0.1 ps`；<br>④ Case 2 6 档串联端接扫参在 Tier A（`33 Ω`）与 Tier B 有损 `LTRA`（**`22 Ω` = 正式 CLI 推荐**）均实现 **Top-1 一致且 Spearman $\rho = 1.000$**（明确限定为同一等效电路下的求解器一致性）。 | **本地全量验证通过**（已明确声明共享提取拓扑、线性激励与未含 IBIS/3D EM 边界） |
| **G3** | 避障 $C^1$ 连续相切圆弧绕线、防覆盖原子预检、双 SHA-256 保护与严格原生重开签核 | `src/geometry/primitives.mjs`<br>`src/geometry/meander-tuner.mjs`<br>`src/eda/eprj3-writer.mjs`<br>`src/eda/lceda-cli.mjs` | `npm run test:all`<br>`node bin/ddr-tunepro.mjs benchmark --verify --overwrite` | `output/benchmarks/benchmark-summary.json`、`test/safety-and-robustness.test.mjs`<br>① `v2` `.ddr-tunepro-output` 受管清单 + **刷新前全目标非受管冲突原子预检**：命中源工程同名文件（如 `clash.txt`）、路径前缀或计划报告文件冲突时在删除/写回任何文件前终止，100% 保持原目录字节不变；<br>② 图元 ID 级 + 锁定图元双 SHA-256 `4/4` 验证通过；<br>③ Case 4 Minimax DQS 使偏斜由 `30.77 → 15.72 ps`（降幅 **`48.91%`**）并诚实保持 `timingAfter: FAIL`；<br>④ 4/4 原生基准工程实机 `JLCEDA Pro` 重开 **`drcState=passed`, DRC=0, 飞线=0, 铺铜重建 `2/2`~`3/3`**；外部修复版 OrangeCrab 实现 **`8/8` 严格格式 0 错误**、无头打开与调优前后 DRC（`3,171`）/飞线（`31`）零新增（不关闭规则，诚实回报 `COPPER_REBUILD_INCOMPLETE`）。 | **原生 4/4 全闭环通过**（外部 KiCad 转换板限定为分析/格式修复/零新增局部调优案例，尚无 0-DRC 原生 PASS 外部实板） |
| **G4** | 4 套原生基准 + 3 块外部真实开源板（6L DDR3L / 6L LPDDR4 / 8L 双 DDR3L）+ 5 工艺角 PVT 敏感性 + 受跟踪交互工作台 / CLI / HTML / MCP / Skill 生态 | `src/benchmarks/generate-benchmarks.mjs`<br>`src/physics/sensitivity.mjs`<br>`src/report/verification-status.mjs`<br>`src/report/html-template.mjs`<br>`src/workbench/server.mjs`<br>`scripts/browser-e2e-verify.mjs`<br>`bin/ddr-tunepro.mjs`<br>`src/mcp/server.mjs`<br>`skill/SKILL.md` | `npm run test:all`<br>`npm run benchmarks:run`<br>`npm run external:reports`<br>`npm run verify:browser -- --mode after --out ./output/browser-verify`<br>`npm run workbench` | `examples/case1..case4`、`examples/external_orangecrab_r021_ddr3l_repaired/`、`examples/external_antmicro_lpddr4/`（Apache-2.0，**5/5 严格格式 0 错**，35 网 LPDDR4）、`examples/external_butterstick_r10_ddr3l/`（CERN OHL-S v2，8 层双颗粒 19,487 走线，PCB 格式 0 错，55 网 Fly-by）、`test/report-and-workbench.test.mjs`（含 `DQ0↔DQ4` 盲测置换、`LANE2` 重命名、三维度状态判定与 `.eprj3` 上传拦截回归）与 `scripts/browser-e2e-verify.mjs`（4 分辨率首屏冻结、P0/P1 真机浏览器复验及 7 份离线 `390×844` 验收） | **本地封装、3 实板盲测、39/39 回归与真实浏览器交互验收通过**（待补：最终版本连桥实机 EDA 原生重开复验、公开 GitHub 仓库、实操视频、真人计时对照与第三方试用反馈） |

---

## 二、正式提交前待补齐清单（尚未完成项，如实列示）

1. **公开 GitHub 仓库与真实连续开发提交记录**：当前按前期约定暂未公开发布，待确认后即可初始化/推送至公开 GitHub 仓库，并在简介与 README 保留 `#嘉立创EDA AI生态热身赛`。
2. **真人同条件人工基线计时实测**：当前 [MANUAL_BASELINE.md](./docs/MANUAL_BASELINE.md) 中人工耗时为工序估算，尚未开展真实工程师同输入/同停止条件计时对照（实测前不宣传具体加速倍数）。
3. **完整实操演示视频与第三方社区试用反馈**：录制端到端实操视频并收集外部硬件工程师复测反馈。
4. **原生 `.eext` 桌面扩展封装（可选项，按计划暂缓）**：待上述外部验证与社区反馈后再按需评估。

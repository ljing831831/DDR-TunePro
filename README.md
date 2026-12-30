<h1 align="center">DDR-TunePro</h1>

<p align="center"><strong>等长，不等于等时。</strong> · 给嘉立创 EDA 的 DDR 走线，按皮秒自动绕圆弧。</p>

<p align="center">
  #嘉立创EDA AI生态热身赛 · 工具生态赛道 · MIT License
</p>

<p align="center">
  <a href="https://github.com/ljing831831/DDR-TunePro/actions/workflows/ci.yml"><img src="https://github.com/ljing831831/DDR-TunePro/actions/workflows/ci.yml/badge.svg" alt="DDR-TunePro CI" /></a>
  <a href="https://ljing831831.github.io/DDR-TunePro/"><strong>🌐 在线互动体验（免装代码）↗</strong></a> ·
  <a href="#一条命令本地体验"><strong>一行命令启动</strong></a> ·
  <a href="./ACCEPTANCE.md"><strong>目标验收表</strong></a> ·
  <a href="./docs/MODEL_COMPAT.md"><strong>多模型与 MCP</strong></a>
</p>

[![DDR-TunePro 在线互动演示：45.72 mm 平面等长线实算晚到 49.26 ps，点击打开 GitHub Pages 在线体验](docs/assets/hero-cover.png)](https://ljing831831.github.io/DDR-TunePro/)

> **痛点就一句话**：在嘉立创 6 层板（`JLC06161H-3313`）上，外层微带线与内层带状线相速度相差近 19%，再叠加过孔 Z 向延时。两条 2D 平面长度一模一样（`45.72 mm` vs `45.72 mm`）、DRC 零报错的 LPDDR4 走线，信号到达时间相差 **`49.26 ps`**，直接爆掉 JEDEC `10 ps` 时序预算。

| 你直接拿到什么 | 具体能力与验证依据 |
| :--- | :--- |
| **皮秒级物理体检** | 直读嘉立创 EDA 专业版 `.eprj3`/`.epcb2`/`.esch2`，识别 Fly-by / T 分支 / 点对点、跨层飞行时间、过孔 Z 向延时与残桩、参考面跨分割、串扰及 5 工艺角敏感性。 |
| **避障 C¹ 圆弧与眼图调优** | 按物理飞行时间自动合成 $R \ge 2W$、间距 $\ge 3W$ 的避障 $C^1$ 相切圆弧，6 档串联端接扫参并同步修补原理图阻值；**空间不足直接拦截、零违例铜皮、诚实标红超限**。 |
| **独立复证与安全写回** | 仅输出至独立新目录（原子预检防覆写 + 未改图元双 SHA-256 锁定），经本地 `lceda-pro` 原生无头重开（**4/4 基准 `DRC=0`、飞线 `0`、铺铜全重建**）与独立 **`ngspice-47`** 瞬态交叉验证（跨层复证差 `0.1 ps`，端接排序 $\rho = 1.000$）。 |

---

## 一条命令本地体验（零依赖 · 无需 API Key · 无需启动 EDA）

仅需 **Node.js ≥ 20**，零第三方 npm 包，克隆后无需 `npm install`：

```powershell
git clone https://github.com/ljing831831/DDR-TunePro.git
cd DDR-TunePro
node tools/demo.mjs
```

自动离线生成全部 4 套原生基准 + 3 块外部真实开源 DDR 硬件板分析报告，并拉起本地交互式工作台（含「交互演示」「工程分析」「验证中心」与本地只读「打开工程」入口；不想下载代码也可直接打开 **[在线体验站 ↗](https://ljing831831.github.io/DDR-TunePro/)** 试玩全部 7 块板）。

### 对单个工程输出调优副本（保留原工程 100% 不变）

```powershell
node bin/ddr-tunepro.mjs tune examples/case3_lpddr4_crosslayer_trap --out ./output/case3-review
```

- **实测结果**：在 `./output/case3-review` 生成调优后的 `.eprj3` 工程与交互报告，Case 3 组内偏斜由 **`49.26 ps` 收敛至 `0.00 ps`**（54 项未改图元 SHA-256 校验一致）。
- **附加原生复验**：连接本机嘉立创 EDA 桌面端后，追加 `--verify` 执行原生重开、铺铜重建与 DRC 复验；CI/脚本中可追加 `--strict-verify`（原生非 `PASS` 时退出码 `2`）。

---

## 交互眼图、端接权衡与 `ngspice-47` 独立复证

[![DDR-TunePro 交互眼图与 ngspice-47 六档端接评分对照](docs/assets/eye-sweep.png)](https://ljing831831.github.io/DDR-TunePro/#eye)

- **Case 2（DDR3L-1600 T 型分支 `A0 → U3`）**：原走线加 `22 Ω` 后过冲由 `39.6%` 降至 `5.7%`；改线平衡 T 分支（`133.7 → 0 ps`）与 `22 Ω` 联合优化后过冲降至 **`0%`**，系统眼宽 `1093.6 → 1169.3 ps`，并如实提示眼高下降 `21.5%`（`1324.8 → 1039.6 mV`）的工程权衡。
- **独立 `ngspice-47` 瞬态交叉验证（[`docs/NGSPICE_CROSSCHECK.md`](./docs/NGSPICE_CROSSCHECK.md)）**：与正式调优器共用 `buildChannelCfgForNet` 与 `profile: "auto"`——7 通道无损核最大 $|\Delta t_{50}| = \mathbf{1.64\text{ ps}}$，Case 3 阶跃 $t_{50}$ 为 `59.2` vs `59.3 ps`（差 **`0.1 ps`**），Case 2 6 档串联端接排序 **Spearman $\rho = 1.000$**（存档日期 `2026-12-27`，且 GitHub Actions Ubuntu CI 实时安装 `ngspice` 复跑全部验证）。

---

## 7 块实板验收成绩单

> 注：下表原生重开列对应已连桥本机 `JLCEDA Pro 4.1.128.eafc08c8` 实机复跑结果；未连桥环境下 `benchmark --verify` 如实记录 `BRIDGE_OFFLINE`（不伪造通过）。详细逐项核验见 [`ACCEPTANCE.md`](./ACCEPTANCE.md)。

### 一、4 套原生 `.eprj3` 基准工程

| 案例 | 规格 | 核心指标变化 | 时序裁决 | 嘉立创 EDA 原生重开 | 在线报告 |
|---|---|---|---|---|---|
| **Case 1** · Fly-by 6 层板 | DDR3L-1600 | 差分 `47.17 → 0` · 字节组 `69.42 → 0` · 地址 `47.87 → 0 ps` | **`PASS`** | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case1.html) |
| **Case 2** · T 型分支端接 | DDR3L-1600 | T 分支 `133.7 → 0 ps` · 联合优化过冲 `39.6% → 0%` | **`PASS`** | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case2.html) |
| **Case 3** · 跨层速度陷阱 | LPDDR4-3200 | 平面差 `0.00 mm` · 飞行时差 **`49.26 → 0.00 ps`**（延长 `8.32 mm`） | **`PASS`** | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case3.html) |
| **Case 4** · 对抗拥挤走廊 | DDR4-2400 | 字节组 `30.77 → 15.72 ps`（降 `48.91%`）· 5 网跨分割 · 拦截 `DQ1/DQ2` | **`FAIL`**（诚实超限） | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `3/3`) | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case4.html) |

### 二、3 块第三方真实开源 DDR 硬件板（[`docs/EXTERNAL_BOARD_VALIDATION.md`](./docs/EXTERNAL_BOARD_VALIDATION.md)）

| 开源硬件板 | 协议与规模 | 提取与核验结果 | 透明边界声明 | 在线报告 |
|---|---|---|---|---|
| **OrangeCrab r0.2.1**（CERN OHL v1.2） | 6 层 DDR3L · 7,298 走线 | 精确提取 50 网（与 KiCad 长度最大差 `2.96×10⁻⁸ mm`），修复版 `8/8` 格式 0 错 | KiCad 转换板原含 3,171 项间距违规，**不宣称第三方零 DRC** | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/orangecrab.html) |
| **Antmicro LPDDR4 Testbed**（Apache-2.0） | 6 层 LPDDR4 · SO-DIMM | 提取 35 网 `0` 断路，`5/5` 文件严格格式 0 错，字节组偏斜 `0.96 ps` | 只读审计与格式修复样本，**不宣称第三方零 DRC** | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/antmicro.html) |
| **ButterStick r1.0**（CERN OHL-S v2） | 8 层双 DDR3L · 19,487 走线 | 45 条双颗粒 Fly-by + 10 条点对点 `0` 断路，PCB 格式 0 错，安全拦截 34 条 BGA 拥挤网 | 15 页原理图保留上游转换器格式问题，**不宣称第三方零 DRC** | [在线查看 ↗](https://ljing831831.github.io/DDR-TunePro/reports/butterstick.html) |

---

## AI Agent 与多模型生态接入（MCP + Skill）

核心算法不依赖大模型即可独立运行；同时提供零依赖 JSON-RPC 2.0 **stdio MCP Server**（`ddr_list_profiles` / `ddr_analyze` / `ddr_tune` / `ddr_verify`）、标准 **Agent Skill**（[`skill/SKILL.md`](./skill/SKILL.md)）及 **OpenAI 兼容多模型同题评测脚本**（[`docs/MODEL_COMPAT.md`](./docs/MODEL_COMPAT.md)）：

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

---

## 全量测试与进阶复现命令

| 验证项 | 命令 | 预期结果 |
|---|---|---|
| 环境自检 | `node bin/ddr-tunepro.mjs doctor` | 汇报 Node 版本、CLI 与桥接连接状态 |
| 全量自动化测试 | `npm run test:all` | 干净克隆默认 `43/44` 通过（`1` 跳过 `ngspice`）；配置 `NGSPICE_PATH` 或 Ubuntu CI 为 **`44/44` 全过** |
| 一键演示自检 | `node tools/demo.mjs --check` | 离线校验全部 7 份基准与外部板报告 |
| 多模型 MCP 协议与反幻觉自检 | `node tools/model-benchmark.mjs --mock` | 离线模拟协议驱动真实 MCP 跑通 4 题并校验反幻觉拦截 |
| 嘉立创 EDA 原生无头复验 | `node bin/ddr-tunepro.mjs benchmark --verify --strict-verify --overwrite` | 需先连本地桌面端桥接；未全通过退出码为 `2` |
| Chrome 端到端与 15 组探针校验 | `npm run verify:browser -- --mode after` | 需 Node ≥ 22 + Chrome/Edge + 7 份报告；实测 **`48/48` 断言通过**，`--self-test-fail` 反向必报非零 |
| 独立 `ngspice` 交叉仿真 | `npm run validate:ngspice` | 需配置 `NGSPICE_PATH` 或 `PATH` 中的 `ngspice` |

---

## 诚实模型边界与现有限制

1. **解析传输线与线性激励边界**：内置微带/带状线解析模型、Goldfarb 过孔 $\pi$ 模型与线性戴维南/ODT 激励面向板级快速闭环预审，**未导入芯片厂商非线性 IBIS 模型，亦不等价于 3D 全波电磁仿真（FEM/FDTD）或实板示波器/TDR 最终签核**。
2. **局部绕线与外部板边界**：当前引擎只对未锁定线段在安全净空走廊内合成圆弧蛇形线，不自动移动器件、不自动修补跨分割参考面；外部 3 块真实开源板均来自 KiCad 转换工程，目前尚无原生 `0-DRC PASS` 第三方外部实板。
3. **待补外部对照**：人工耗时对比（[`docs/MANUAL_BASELINE.md`](./docs/MANUAL_BASELINE.md)）仍为工序估算，尚未采集真人同条件计时样本；多模型云端 API 对比（DeepSeek/千问/Kimi）待配置个人 Key 后实测归档。

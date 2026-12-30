# DDR-TunePro · 嘉立创 EDA 高速 DDR 物理时延与圆弧绕线工具

[![明明一样长，却没同时到。点击进入在线互动演示，按皮秒绕出 C1 圆弧。](docs/assets/hero-cover.png)](https://ljing831831.github.io/DDR-TunePro/#trap)

[动手绕一次线](https://ljing831831.github.io/DDR-TunePro/#trap) · [看 43 秒极速演示](https://ljing831831.github.io/DDR-TunePro/assets/demo-short.mp4) · [端接与眼图扫参](https://ljing831831.github.io/DDR-TunePro/#eye) · [在线玩 7 块真实电路板](https://ljing831831.github.io/DDR-TunePro/#boards) · [目标验收表](./ACCEPTANCE.md) · [![DDR-TunePro CI](https://github.com/ljing831831/DDR-TunePro/actions/workflows/ci.yml/badge.svg)](https://github.com/ljing831831/DDR-TunePro/actions/workflows/ci.yml)

**两条 45.72 mm 走线一模一样长，DRC 零报错，信号到达却晚了 49.26 ps。** 在嘉立创 6 层板（`JLC06161H-3313`）上，外层贴着空气跑，内层埋在 FR-4 介质里，电磁波速度相差近 19%，再叠加换层过孔的 Z 向延时。常规按毫米拉等长看到的是 `0.00 mm` 差异，板子打回来照样起不来。

点开上方互动台架，直接点绿板上的 **DQ0 走线** 或 **按皮秒绕圆弧 →**，看程序把外层快线自动延长 `8.32 mm`（避障 $C^1$ 相切圆弧），让两路信号同步抵达 `320.08 ps`；再点金色过孔剖开六层板，看看时差到底从哪来。

#嘉立创EDA AI生态热身赛

---

## 安装步骤与 4 个可单独运行的故事案例

安装 [Node.js](https://nodejs.org/) **20 或更高版本**，零第三方 npm 包，**不需要 `npm install`、不需要 API Key、不需要启动嘉立创 EDA**：

```powershell
git clone https://github.com/ljing831831/DDR-TunePro.git
cd DDR-TunePro
node --version
```

**下面四条命令任选一条即可单独运行。** 每条案例自带工程输入，直接调用正式算法并自动校验结果，最后一行输出 `PASS 1` ~ `PASS 4`（失败返回非零退出码）。

### 测试案例 1　两条 45.72 mm 等长线，为什么 DRC 零报错却差了 49.26 ps？

读取 LPDDR4-3200 六层跨层陷阱工程，对比 2D 平面长度与物理飞行时间，随后按皮秒合成避障 $C^1$ 圆弧并复核 54 项未改图元 SHA-256。[查看脚本](tools/case1.mjs)

```powershell
node tools/case1.mjs
```

预期结果：调优前 `2D 平面长度差 = 0.00 mm`、`物理到达时差 = 49.26 ps`；自动延长外层 `DQ0 +8.32 mm` 后时差归零至 `0.00 ps`，输出 `PASS 1`。

### 测试案例 2　端接从 0 Ω 换到 22 Ω，过冲清零的工程代价是什么？

读取 DDR3L-1600 T 型分支工程，平衡两臂偏斜，自动 6 档扫参并同步修改原理图串联电阻，同网同端对照过冲与眼高。[查看脚本](tools/case2.mjs)

```powershell
node tools/case2.mjs
```

预期结果：`A0 -> U3` 过冲由 `39.6%` 压至 `0.0%`，自动修补 4 处原理图电阻（`0R -> 22R`），同时如实报出眼高由 `1324.8 mV` 降至 `1039.6 mV`（`−21.5%`），输出 `PASS 2`。

### 测试案例 3　走线空间不够硬绕会怎样？为什么程序敢把自己判成 FAIL？

读取刻意构造的跨分割 + GND 护栏挤迫走廊对抗板（DDR4-2400），验证碰线拦截与诚实超限裁决。[查看脚本](tools/case3.mjs)

```powershell
node tools/case3.mjs
```

预期结果：检出 `5` 条跨分割网、拦截 `DQ1, DQ2` 拥挤走廊（`0` 段违例铜皮），偏斜由 `30.77 ps` 压至 `15.72 ps`（仍超 `12 ps` 限值），维持 `FAIL`，输出 `PASS 3`。

### 测试案例 4　如果把输出目录错指成原工程，原板子会被删掉吗？

故意把输出路径指成源工程目录，以及指向含用户自建文件的非空目录，验证原子拦截与源工程字节零改动。[查看脚本](tools/case4.mjs)

```powershell
node tools/case4.mjs
```

预期结果：原地覆写与非空目录均被 `UNSAFE_OUTPUT_DIR` 拦截，原 `PCB1.epcb2` SHA-256 前后一致、用户文件完好，输出 `PASS 4`。

---

## 一行命令本地启动完整工作台（或单独调优一块板）

```powershell
# 一键生成全部 7 份离线报告并打开本地交互工作台：
node tools/demo.mjs

# 对单个工程输出调优后的独立副本（原工程 100% 不变）：
node bin/ddr-tunepro.mjs tune examples/case3_lpddr4_crosslayer_trap --out ./output/case3-review
```

---

## 7 块实板验收成绩单与独立 `ngspice-47` 复证

> 下表「嘉立创 EDA 原生重开」对应本机连接 `JLCEDA Pro 4.1.128.eafc08c8` 无头实测结果；未连桥环境下 `benchmark --verify` 如实记录 `BRIDGE_OFFLINE`（不伪造通过）。完整验收证据见 [`ACCEPTANCE.md`](./ACCEPTANCE.md) 与 [`docs/NGSPICE_CROSSCHECK.md`](./docs/NGSPICE_CROSSCHECK.md)。

| 工程 | 规格 | 核心实测结果 | 嘉立创原生重开 / 边界 | 在线报告 |
|---|---|---|---|---|
| **Case 1** · Fly-by 6 层板 | DDR3L-1600 | 差分 `47.17 → 0` · 字节组 `69.42 → 0` · 地址 `47.87 → 0 ps` | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case1.html) |
| **Case 2** · T 型分支端接 | DDR3L-1600 | T 分支 `133.7 → 0 ps` · 联合优化过冲 `39.6% → 0%`（眼高 `−21.5%`） | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case2.html) |
| **Case 3** · 跨层速度陷阱 | LPDDR4-3200 | 平面差 `0.00 mm` · 飞行时差 **`49.26 → 0.00 ps`**（延长 `8.32 mm`） | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `2/2`) | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case3.html) |
| **Case 4** · 拥挤走廊对抗 | DDR4-2400 | 字节组 `30.77 → 15.72 ps`（降 `48.91%`）· 拦截 `DQ1/DQ2` · **诚实 `FAIL`** | **`PASS`** (`DRC=0` · 飞线 `0` · 铺铜 `3/3`) | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/case4.html) |
| **OrangeCrab r0.2.1** | 6L DDR3L · 7,298 走线 | 盲测提取 50 网 `0` 断路（相对 KiCad 长度最大差 `2.96×10⁻⁸ mm`） | KiCad 转换板只读审计，**不宣称第三方零 DRC** | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/orangecrab.html) |
| **Antmicro Testbed** | 6L LPDDR4 · SO-DIMM | 提取 35 网 `0` 断路，`5/5` 文件严格格式 0 错，偏斜 `0.96 ps` | 只读审计与格式修复样本，**不宣称第三方零 DRC** | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/antmicro.html) |
| **ButterStick r1.0** | 8L 双 DDR3L · 19,487 走线 | 45 条双颗粒 Fly-by + 10 条点对点 `0` 断路，安全拦截 34 条 BGA 拥挤网 | 15 页原理图留有上游转换问题，**不宣称第三方零 DRC** | [打开 ↗](https://ljing831831.github.io/DDR-TunePro/reports/butterstick.html) |

- **独立 `ngspice-47` 瞬态交叉验证**：与正式调优器共用参数构造器，7 通道无损核最大 $|\Delta t_{50}| = \mathbf{1.64\text{ ps}}$；Case 3 阶跃 $t_{50}$ 为 `59.2` vs `59.3 ps`（差 **`0.1 ps`**）；Case 2 6 档串联端接排序 **Spearman $\rho = 1.000$**（存档 `2026-12-27`，GitHub Actions Ubuntu CI 每次提交实时安装 `ngspice` 复跑）。

---

## AI Agent 生态接入（零依赖 stdio MCP Server + Skill）

核心物理计算、圆弧绕线与原生复验不依赖大模型即可独立运行；同时提供标准 stdio MCP Server（`ddr_list_profiles` / `ddr_analyze` / `ddr_tune` / `ddr_verify`）、[`skill/SKILL.md`](./skill/SKILL.md) 与多模型同题反幻觉评测脚本（[`docs/MODEL_COMPAT.md`](./docs/MODEL_COMPAT.md)）：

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

## 全量自动化测试与复核命令

| 验证项 | 命令 | 预期结果 |
|---|---|---|
| 4 条故事案例一键复核 | `node --test test/story-cases.test.mjs` | `4/4` 通过，无需安装依赖 |
| 全量自动化测试 | `npm run test:all` | 无 `ngspice` 默认 `47/48`（`1` 跳过）；配置 `NGSPICE_PATH` 或 Ubuntu CI 为 **`48/48` 全过** |
| 多模型 MCP 反幻觉门禁 | `node tools/model-benchmark.mjs --mock` | 校验真实 MCP 4 题与反幻觉拦截 |
| 嘉立创原生无头重开 | `node bin/ddr-tunepro.mjs benchmark --verify --strict-verify --overwrite` | 需先连本地桌面端桥接；未全通过退出码 `2` |
| 独立 `ngspice` 交叉仿真 | `npm run validate:ngspice` | 需 `NGSPICE_PATH` 或 `PATH` 中安装 `ngspice` |

## 诚实限制与未覆盖范围

1. 内置传输线/过孔/端接引擎为频域解析线性模型，**不含非线性 IBIS 模型、三维全波电磁场提取或实物示波器测量**，打板前最终电气签核仍需工程师把关；
2. 当前仅对未锁定线段在安全净空走廊内做局部圆弧绕线，不自动移动器件、不自动修补参考面跨分割；外部 3 块真实开源板均来自 KiCad 转换工程，目前尚无原生 `0-DRC PASS` 第三方实板；
3. 人工耗时对比（[`docs/MANUAL_BASELINE.md`](./docs/MANUAL_BASELINE.md)）为工序估算，尚未采集真人同条件计时样本；云端商业模型对比待配置个人 API Key 后实测归档。

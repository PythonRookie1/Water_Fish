# 文件与目录说明（File Guide）

> 这份文档回答一个问题：**每个文件 / 文件夹是干什么的，我该不该动它。**
> 当前版本：**v1.7.11**。规则与算法细节见 [ARCHITECTURE.md](ARCHITECTURE.md)，玩法逐条对照见 [GAMEPLAY_LOGIC.md](GAMEPLAY_LOGIC.md)，启动排障见 [RUNBOOK.md](RUNBOOK.md)。

## 一、先按用途分五类

| 类别 | 内容 | 要不要部署 | 能不能手改 |
|---|---|---|---|
| 运行时代码 | `index.html`、`styles.css`、`js/`、`modules/` | **必须** | 可以，改完刷新即可 |
| 运行时数据 | `data/*.js` | **必须** | 不建议手改（由构建生成） |
| 数据源与构建 | `data/*.json`、`tools/build-data.js` | 不必（本地用） | `.json` 可改，改完必须重建 |
| 静态资源 | `assets/` | 必须（缺了只是没背景图） | 可以换图 |
| 文档与存档 | `*.md`、`specs/`、`versions/` | 不必 | 随意 |

## 二、目录总树（逐行注释）

```
Water_Fish/
├── index.html                 页面骨架 + 全部脚本加载入口
├── start_server.py            一键启动器：起本地服务器并打印局域网地址（零依赖）
├── styles.css                 全部样式（牌桌、扑克牌、动画、六角图浮层）
├── README.md                  项目说明（根目录唯一保留的 md）
├── docs/                      其余全部说明文档
│   ├── GAMEPLAY_LOGIC.md      当前游玩逻辑总表：闲家/庄家操作 → 比牌模式 → 倍率 → 谁喝
│   ├── ARCHITECTURE.md        架构说明：状态机、数据结构、算法、V1.3 决策细节
│   ├── RUNBOOK.md             运行指南：启动、端口、局域网、部署、数据重建
│   ├── CHANGELOG.md           更新日志：每个版本改了什么、怎么验证的
│   └── FILE_GUIDE.md          本文件：每个文件/目录的用途
│
├── js/                        核心运行时代码（4 个经典 script）
│   ├── cards.js               牌与牌型：建牌、洗牌、鬼牌变点、比牌、摆牌枚举
│   ├── ai.js                  AI 适配层：把决策请求转发给 modules/decision.js
│   ├── game.js                游戏状态机：发牌、摆牌、结算、动画事件、状态触发、胜负
│   └── ui.js                  全部 DOM 渲染与交互：按钮、拖拽、弹窗、动画层、六角图悬停
│
├── modules/                   V1.3 拆出的独立模块（挂 window 全局）
│   ├── persona.js             人物六维属性、预设人格、隐藏属性、revealPersona
│   ├── status.js              临时状态：定义、触发、修正器汇总、持续回合、叠加、tilt()
│   ├── hand-score.js          手牌得分查询：多策略表（bal/def/t00）、pct 分位、getFull
│   ├── placement.js           场景化摆牌：PlacementMetrics + balanced/defend/walk/suicide/tactical00
│   ├── decision.js            三类效用、Softmax、类内动作细化、案例偏置、走不信公式、决策日志
│   ├── format.js              结算文案统一格式（头/尾/结果/飘字），0 杯写「不喝」
│   └── radar.js               六角属性图 SVG（纯展示，不参与计算）
│
├── data/                      配置 + 预计算数据（.json 是源，.js 是运行时打包）
│   ├── personas.json          六轴定义、8 种预设人格、9 名 AI 的 roster、隐藏标记
│   ├── statuses.json          上头/顺风/谨慎/背水 四种状态及修正器
│   ├── actionCases.json       24 条常规/激进/保守典型案例（类内权重偏置）
│   ├── handScoreTable.json    395010 个手牌签名 → 得分 S（约 8 MB，离线产物）
│   ├── pairPowerDist.json     1485 个两张组合的最优牌力分布（变点查询用）
│   ├── data.js                上述三个配置 json 的运行时打包（window.DATA）
│   ├── handScoreTable.js      得分表的运行时打包（window.HAND_SCORE_TABLE）
│   └── pairPowerDist.js       牌力分布的运行时打包（window.PAIR_POWER_DIST）
│
├── tools/
│   └── build-data.js          离线构建脚本：重算得分表并生成 data/*.js
│
├── assets/
│   ├── bg-night-market.jpg    起始界面背景图（夜宵摊扎啤 + 扑克）
│   ├── avatars/               V1.6.0：10 张 Q 版插画头像（ai_01~ai_09 + you.jpg，256×256）
│   ├── food/                  V1.6.1：3 张桌面夜宵图（skewer/beer/snacks.jpg，192×192）
│   ├── icon.png               V1.7.0：favicon / 窗口图标（256×256 圆角）
│   └── app.ico                V1.7.0：exe 图标（16~256 多尺寸）
│
├── specs/                     各版本需求原文存档（不参与运行）
│   ├── V1.1版本内容.txt
│   ├── V1.2.1版本内容.txt
│   └── V1.3版本内容.txt
│
└── versions/                  历史版本的可运行快照（用于对比与回滚）
    ├── HISTORY.md             各版本差异对照表
    ├── v1.0/                  首版（旧规则）
    ├── v1.1/                  v1.1.0
    ├── v1.1.1/                升级 v1.2.1 前的备份
    ├── v1.2.1/                开牌博弈 + 动画版（升级 v1.3.0 前的备份）
    ├── v1.3.0/                升级 v1.3.1 前的备份
    ├── v1.3.7/                升级 v1.3.8 前的备份
    ├── v1.3.8/                升级 v1.3.9 前的备份
    ├── v1.3.9/                升级 v1.3.10 前的备份
    ├── v1.3.10/               升级 v1.3.11 前的备份
    ├── v1.3.11/               升级 v1.3.12 前的备份
    ├── v1.3.12/               升级 v1.3.13 前的备份
    ├── v1.3.13/               升级 v1.4.0 前的备份
    ├── v1.4.0/                升级 v1.5.0 前的备份
    ├── v1.6.0/                升级 v1.6.1 前的备份
    ├── v1.6.1/                升级 v1.7.0 前的备份
    ├── v1.7.2/                升级 v1.7.3 前的备份
    ├── v1.7.3/                升级 v1.7.4 前的备份
    ├── v1.7.4/                升级 v1.7.5 前的备份
    ├── v1.7.5/                升级 v1.7.6 前的备份
    ├── v1.7.6/                升级 v1.7.7 前的备份
    ├── v1.7.7/                升级 v1.7.8 前的备份
    ├── v1.7.8/                升级 v1.7.9 前的备份
    ├── v1.7.9/                升级 v1.7.10 前的备份
    ├── v1.7.10/               升级 v1.7.11 前的备份
    └── v1.7.11/               当前版本快照（含 modules/data/tools/assets）
```

## 三、运行时代码：每个文件具体做什么

### `index.html`（约 10 KB）

- 起始屏：标题、版本号胶囊、人数/套数/是否做庄三项设置、进入游戏按钮。
- 牌桌屏：顶栏（局数、下酒值、牌堆、动画开关、规则、重开）、对手区、舞台提示、我的面板、战报。
- 弹窗：规则、操作确认、单局结算、终局。
- `#persona-tip`：六角图浮动层容器。
- **末尾按固定顺序加载脚本**（顺序错了会报 `xxx is not defined`）：

```
data/data.js → data/pairPowerDist.js → data/handScoreTable.js
→ js/cards.js → modules/persona.js → modules/status.js
→ modules/hand-score.js → modules/radar.js → modules/decision.js
→ js/ai.js → js/game.js → js/ui.js
```

### `styles.css`（约 29 KB）

- 设计变量（`--gold` 等）、夜宵霓虹配色、响应式布局。
- 纯 CSS 绘制的扑克牌（牌面、牌背、翻转动画），所以不需要任何卡面图片。
- V1.2.1 动画层：飘字、酒杯、震屏、血条平滑下滑。
- V1.3：`.persona-tip` 六角图浮层、`.st-icon` 状态图标、`.ver-chip` 版本号胶囊。

### `js/cards.js` → `window.Deck`

- 纯计算，**不碰 DOM**，可在 Node 里直接 require 做测试。
- 建牌（含多套牌）、洗牌、鬼牌变点（`effective`）、两张组合牌力编码（`makeCombo`）、比大小（`compare`）。
- 四张牌的全部合法摆法枚举（`enumerate`，含鬼牌变点、头≥尾过滤）、最优摆法（`bestArrangement`）。
- 被 `game.js`、`decision.js`、`hand-score.js`、`tools/build-data.js` 使用。

### `js/ai.js` → `window.AI`

- V1.3 起是**薄薄的适配层**，没有自己的策略逻辑。
- `arrange()` 用 `Deck.bestArrangement` 摆牌；`declare / bankerDecision / bankerOpen / allKillWanted / doubtRelease` 全部转发给 `Decision`。
- 保留它是为了让 `game.js` 的调用方式不变。

### `js/game.js` → `window.Game`

- 唯一的状态来源 `G`：玩家、牌靴、局数、下酒值、阶段、动画、结算结果。
- 角色装配：从 `Persona.roster()` 取人并 `Persona.attach()` 装上六维属性与隐藏标记。
- 流程：`deal → 摆牌 → declare → aiResolve/review → settleAll → result/gameover`。
- 结算三段式：`buildEvent()` 纯计算 → `applyEvent()` 扣酒量 + 播动画 + 触发状态 → `settleAll()` 逐笔主循环。
- 状态触发入口：`deal()` 回合开始 `Status.tick`，`drink()` 里 `Status.checkHp`，`applyEvent()` 里按输赢 `Status.onEvent`。
- `G.seed` + 每次决策的调用序号，保证决策可复现。

### `js/ui.js`

- 监听 `Game.listen`，每次状态变化全量重绘。
- 摆牌交互（点击 + 拖拽）、鬼牌变点下拉、操作按钮、坐庄的开/不开与走/走杀按钮。
- **V1.7.11 界面缩放**：`ZOOM` 配置 + `zoomFit / applyZoom / cycleZoom`，把 `#app` 按 1280×800 版心等比缩放，窗口变窄时座位不会叠住；选择存 `localStorage.wf_zoom`。
- 动画层 `renderFx()` 只读 `G.fx`，不影响结果。
- 六角图：`attachPersonaHover()` 在头像/名称上挂悬停，`Radar.render()` 出图，`statusRow()` 画状态图标。

## 四、modules/：V1.3 的五个独立模块

| 模块 | 输入 | 输出 | 谁会调它 |
|---|---|---|---|
| `persona.js` | `data/personas.json` | 六维属性、可见性、揭示结果 | `game.js` 装配、`decision.js` 读属性、`radar.js` 判断可见轴 |
| `status.js` | `data/statuses.json` + 输赢/酒量事件 | 汇总修正器 `modifiers()`、状态列表、上头值 `tilt()` | `decision.js` 读修正器、`ui.js` 画图标、`game.js` 触发 |
| `hand-score.js` | `data/handScoreTable.js`、`pairPowerDist.js` | 手牌得分（按策略）、`pct(power)` 分位 | `decision.js`、`placement.js` |
| `placement.js` | 4 张牌 + `PlacementContext` | 最佳摆法 + `PlacementMetrics` | `game.js`、`js/ai.js` |
| `decision.js` | 属性 + 修正器 + S + `actionCases.json` | 具体动作、走不信概率、决策日志 | `js/ai.js` 转发 |
| `format.js` | 结算事件 | 头/尾/结果/飘字文本 | `js/game.js`（日志）、`js/ui.js`（弹窗与飘字） |
| `radar.js` | 玩家对象 + `Persona.axisVisible` | SVG 字符串 | `js/ui.js` 悬停浮层 |

设计要点：**属性与状态只通过「修正器」影响决策**，六角图只负责展示，隐藏属性不阻断计算。

## 五、data/：源文件与打包文件的关系

```
personas.json ─┐
statuses.json ─┼─→ tools/build-data.js ─→ data.js（window.DATA）
actionCases.json ┘

cards.js 的牌力枚举 ─→ 穷举 395010 个手牌 ─→ handScoreTable.json + handScoreTable.js
                     └→ 两张组合牌力分布 ─→ pairPowerDist.json + pairPowerDist.js
```

- **为什么要有 `.js` 副本**：`file://` 双击打开时浏览器不允许 `fetch` 本地 JSON，所以构建时把 JSON 包成 `window.XXX = {...}` 的脚本。
- **改了 `.json` 不重跑构建 = 没改**，运行时读的是 `.js`。
- `handScoreTable.*` 约 8 MB，是最大的文件；首次加载略慢属正常，刷新有缓存。
- `handScoreTable.json` 只是离线产物/备查，运行时实际加载的是同名 `.js`。

## 六、tools/build-data.js

- 只在**本机**用 Node 运行，浏览器用不到，也不必上传服务器。
- 作用：重算手牌得分表与牌力分布，并把三个配置 JSON 打包成 `data.js`。
- 运行：
ode --max-old-space-size=3072 tools\build-data.js`（约 20 秒）。

## 七、assets / specs / versions

| 路径 | 用途 | 备注 |
|---|---|---|
| `assets/bg-night-market.jpg` | 起始页背景 | 换图保持同名即可；缺图不影响游戏，只是背景变深色 |
| `assets/avatars/*.jpg` | 座位 / 我的面板头像（V1.6.0） | 文件名必须与人物 id 一致（`ai_01`…`ai_09`、`you`）；建议 256×256 方图、头肩居中；缺图时该位置显示空白圆
| `assets/food/*.jpg` | 桌面上的夜宵（V1.6.1） | `skewer` 烤串、`beer` 啤酒、`snacks` 花生毛豆；192×192 方图，CSS 径向遮罩羽化进桌面；缺图只是少个摆盘 |
| `assets/icon.png` / `app.ico` | favicon 与 exe 图标（V1.7.0） | 源图由 AI 生成后转圆角 PNG + 多尺寸 ICO；换图标后需重跑 `tools/launcher/build.ps1` 才能编进 exe |
| `tools/exe-pack/build-exe.ps1` | 工具①：按当前版本打包两个 exe（V1.7.9） | 读 `index.html` 版本号 → 调 `tools/launcher/build.ps1` → 校验两个产物；双击 `双击-打包EXE.bat` 同效 |
| `tools/github-pack/build-github.js` | 工具②：生成 GitHub 上传文件夹（V1.7.9） | 输出 `release/<版本>/`；排除 versions/ 与 exe，附带 .gitignore + MANIFEST.txt；双击 `双击-生成GitHub上传包.bat` 同效 |
| `tools/launcher/*.cs` / `build.ps1` | exe 启动器源码与打包脚本（V1.7.0） | 桌面/手机两个启动器：内嵌资源 + HttpListener + 单实例 Mutex + 端口重试；build.ps1 必须 UTF-8 带 BOM |
| `specs/*.txt` | 各版本需求原文 | 纯资料，方便对照「当时到底要求做什么」 |
| `versions/v1/<系列>/<版本>/` | 各版本完整可运行副本（v1.3.x 收在 `versions/v1/v1.3/`，v1.7.x 收在 `versions/v1/v1.7/`） | 双击其中 `index.html` 即可跑该版本；含自己的版本号标签 |
| `versions/HISTORY.md` | 版本差异对照 | 只记录版本间差异，流水账看 `CHANGELOG.md` |

## 八、「我想改 X，该动哪个文件」速查

| 需求 | 改哪里 | 还要做什么 |
|---|---|---|
| 改人数/套数/默认值 | `index.html` 起始屏 + `js/ui.js` 默认配置 | 无 |
| 改比牌规则、牌力编码 | `js/cards.js` | 重跑 `tools/build-data.js`（得分表会失效） |
| 改倍率、结算分支 | `js/game.js` 的 `buildEvent()` | 无 |
| 加一种操作按钮 | `js/ui.js` + `js/game.js` 对应分支 | 无 |
| 改 AI 性格 / 加预设人格 | `data/personas.json` | 重跑构建 |
| 加临时状态 | `data/statuses.json` | 重跑构建，**不用改决策代码** |
| 调 AI 在某类情况下的倾向 | `data/actionCases.json` | 重跑构建 |
| 改决策公式、Softmax 温度 | `modules/decision.js` | 无 |
| 改六角图样式 | `modules/radar.js` + `styles.css` | 无 |
| 改动画表现 | `js/ui.js renderFx()` + `styles.css` | 无 |
| 换背景图 | `assets/bg-night-market.jpg` | 无 |

## 九、`start_server.py`：一键局域网启动器

| 入参 | 默认 | 说明 |
|---|---|---|
| `--port` | 8123 | 监听端口，被占用会提示并建议换端口 |
| `--host` | 0.0.0.0 | 监听地址，默认允许局域网访问 |
| `--ip` | 无 | 手动指定对外展示的局域网 IP |
| `--no-browser` | 关 | 不自动打开浏览器 |

- 只用 Python 标准库，**删掉它不影响游戏**，只是少了一种方便的启动方式。
- 自动列出本机局域网地址：**真实网卡标「推荐」置顶**，虚拟网卡（vEthernet / VMware / VirtualBox / WSL 等）排在后面可忽略。
- 示例：`python start_server.py --ip 192.168.1.210 --port 9000`。
- 局域网手机 / 其他电脑访问 `http://<推荐IP>:<端口>/index.html` 即可游玩；历史版本路径同样可用。

---

相关文档：[README](../README.md) · [GAMEPLAY_LOGIC](GAMEPLAY_LOGIC.md) · [ARCHITECTURE](ARCHITECTURE.md) · [RUNBOOK](RUNBOOK.md) · [CHANGELOG](CHANGELOG.md) · [版本差异](../versions/HISTORY.md)

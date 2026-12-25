# 水鱼 · 架构与代码说明

本文档面向要读代码或改代码的人，说明模块划分、数据结构、状态机、核心算法与扩展方式。
面向玩家的玩法说明见 [README.md](../README.md)。

---

## 一、整体架构

> 每个文件 / 文件夹的具体用途（含 data、tools、specs、versions）见 [FILE_GUIDE.md](FILE_GUIDE.md)。

### 1.1 设计原则

- **零依赖、零构建**：不用框架、不用打包器、不用 npm；四个 `<script>` 顺序加载，挂到 `window` 上。
- **故意不用 ES Module**：`type="module"` 在 `file://` 下会被 CORS 拦住，而本项目要求双击 `index.html` 就能玩。
- **计算与渲染彻底分离**：`cards.js / ai.js / game.js` 不碰 DOM，`ui.js` 不含任何游戏规则判断。
- **状态只有一个源**：所有对局数据集中在 `Game.state`（全局对象 `G`），UI 是它的纯投影。

### 1.2 分层

```
┌──────────────────────────────────────────────┐
│  index.html          页面骨架 / 弹窗容器        │
├──────────────────────────────────────────────┤
│  ui.js               渲染层：DOM 生成、事件绑定   │
│                      （只读 state，只调 Game API）│
├──────────────────────────────────────────────┤
│  game.js             状态机：发牌/摆牌/结算/喝倒   │
│                      （读写 state，广播 notify）  │
├──────────────────────────────────────────────┤
│  ai.js               策略层：性格 + 摆牌 + 决策    │
├──────────────────────────────────────────────┤
│  cards.js            规则内核：牌型与大小比较      │
└──────────────────────────────────────────────┘
```

依赖方向严格单向：`ui → game → ai → cards`。
`cards.js` 不认识玩家、不认识酒量、不认识界面，只回答「这两张牌有多强」。

### 1.3 文件职责

| 文件 | 大小 | 职责 | 是否依赖 DOM |
|---|---|---|---|
| [index.html](../index.html) | ~7 KB | 起始屏、牌桌骨架、规则/结算/选择/终局 4 个弹窗 | 是 |
| [styles.css](../styles.css) | ~25 KB | 全部样式，含 CSS 绘制的扑克牌与响应式断点 | 是 |
| [js/cards.js](../js/cards.js) | ~8 KB | 牌堆生成、生效牌面、组合求值、比大小、摆牌枚举 | **否** |
| [js/ai.js](../js/ai.js) | ~3 KB | 牌力度量、四种性格、开局决策、庄家决策、全杀/走不信判定 | **否** |
| [js/game.js](../js/game.js) | ~19 KB | 游戏状态机、牌靴、结算、喝酒淘汰、胜负判定、事件广播 | **否** |
| [js/ui.js](../js/ui.js) | ~23 KB | 全量重绘、卡片节点工厂、按钮与弹窗绑定 | 是 |

`cards.js / ai.js / game.js` 三个文件可以在 Node 里 `global.window = global` 之后直接 require，用来跑纯逻辑测试（开发时正是这么验证的）。

### 1.4 版本存档

根目录的代码始终是**当前版本**（v1.1）。`versions/` 下另存了各版本的完整自包含副本（含 `index.html`、`styles.css`、`js/`、`assets/`），双击即可独立运行，用于对比与回滚：

```
versions/
├── HISTORY.md   # v1.0 → v1.3.0 的完整差异记录
├── v1.0/        # 首版（旧规则）
├── v1.1/        # v1.1.0
├── v1.1.1/      # 升级 v1.2.1 前的备份（可回滚）
├── v1.2.1/      # 开牌博弈 + 动画版（升级 v1.3.0 前的备份）
└── v1.3.0/      # 当前版本快照（含 modules/data/tools）
```

改动规则或界面时，建议先把当前代码复制一份到 `versions/vX.Y/` 再动手，并在 `HISTORY.md` 追加变更条目。

---

## 二、数据模型

### 2.1 卡牌 Card

```js
// 普通牌
{ id: 'c123', kind: 'normal', rank: 'A', suit: 'S', deck: 0 }
// 鬼牌
{ id: 'c124', kind: 'joker', joker: 'big' | 'small', deck: 0 }
```

- `id` 全局唯一，用于摆牌时做映射（牌对象在数组间搬来搬去，靠 id 认人）。
- `rank` 用字符串（`'10'` 而非 10），避免和花色/序号的类型混淆。
- `deck` 记录来自第几副牌，只用于调试。

### 2.2 生效牌面 Effective

鬼牌需要「变成某个点数」才能参与比较，因此每次求值前先做一次转换：

```js
Deck.effective(card, jokerRank) => {
  card, rank, rankOrder, suitOrder, point,
  jokerLevel,   // 0=普通牌, 1=小王, 2=大王
  isJoker
}
```

关键点：**鬼牌的 `suitOrder` 恒为 0**（低于方块 1），这就是规则里「鬼牌花色最低」的实现方式，不需要任何特判。

### 2.3 组合 Combo

两张牌求值后的结果，是比大小的唯一输入：

```js
// 对子
{ type:'pair', rank:13, rankName:'K', suits:[4,2], jokerLevel:0, power: 1.013e9, label:'对K', detail:'对子' }
// 非对子
{ type:'nonpair', value:9, cards:[e1,e2], jokerLevel:0, power: 9.0e8, label:'9点', detail:'1 + 8 → 9点' }
```

`power` 见 §4.1。

### 2.4 玩家 Player

```js
{
  idx, name, avatar, persona, personaText,
  isHuman, isBanker,
  hpMax,          // 酒量上限（杯）
  hp,             // 剩余酒量（杯，0.5 精度），初始 = hpMax
  out,            // 是否退场（hp 到 0）
  cards: [],      // 本局 4 张牌
  reserve: [],    // 尚未摆进槽位的牌
  slots: { head:[null,null], tail:[null,null] },
  jokerAs: { cardId: 'K' },  // 每张鬼牌当前变化的点数
  combos: null,   // { head: Combo, tail: Combo }，refreshCombos 后填充
  valid: false,   // 是否满足「头 ≥ 尾」
  declared: null, // 闲家操作：surrender | flee | kill | strongkill
  decision: null, // 庄家决策：let | block | compare | open | noopen | allkill
  open: null,     // 「杀」的庄家开牌选择：open | noopen（null = 还没到这一步）
  actFx: false,   // 本局操作动画是否已播（避免重播）
  skipped: false, // 庄家退场导致本局未结算
  revealed: false,
  revealBlocked: false, // 选「不开」后本局保持盖牌，任何环节都不揭示
  confirmed: false
}
```

### 2.5 全局状态 G

```js
G = {
  token,                        // 建局时的唯一标识（调试用；异步流程失效判断见 §5.2）
  cfg:   { playerCount, decks, humanIsBanker },
  bet:   1,                     // 本局下酒值（0.5 ~ 4）
  round: 0,                     // 已发牌局数
  shoe: [], shoeTotal: 0,       // 牌靴（不放回）
  players: [], bankerIdx, banker, human,
  phase: 'idle',                // 见 §3
  log: [],                      // 战报，最多 300 条
  results: null,                // 本局结算事件数组
  allKill: false,               // 本局是否触发全杀
  rearranging: false,           // 是否处于「因强杀重新摆牌」
  gameOver: null,               // { win, text }
  prompt: null,                 // 等待人类选择时的弹窗数据
  anim: { skip, speed },        // 动画开关：skip=true 直接出结果；speed 为播放倍速
  fx: null,                     // 当前正在播放的动画事件（UI 只读，不参与结算）
  lastSettle: null,             // 最近一笔结算（结算区 / 舞台条展示）
  settling: false               // 结算流程锁，防止重复进入
}
```

`G.players[0]` 恒为人类；庄家索引在 `start()` 里确定（人类坐庄时是 0，否则是 1）。

---

## 三、状态机

### 3.1 相位定义

| phase | 含义 | 谁能操作 |
|---|---|---|
| `idle` | 上一局结束，等待发牌 | 人类改下酒值 / 点发牌 |
| `arrange` | 发牌完成，摆牌中 | 人类摆牌；庄家点确认，闲家选操作 |
| `review` | **仅人类坐庄**：逐个查看并决策闲家 | 走水 →「走 / 走杀」；杀 →「开 / 不开」；强杀 →「应战」；或「全杀」 |
| `resolving` | 定决策 → 播动画 → **逐笔**扣酒量 | 无（动画期间锁按钮；关掉动画时无停顿） |
| `result` | 本局结算完成 | 人类点「下一局」 |
| `gameover` | 有人酒量到 0 触发终局 | 人类点「再来一局」 |

`arrange` 有一个子状态 `G.rearranging = true`：人类坐庄遇到强杀时，可回到摆牌再确认一次。

### 3.2 流转图

```
            ┌──────────── 点「发牌」 ────────────┐
            │                                   ▼
        ┌───────┐                          ┌──────────┐
        │ idle  │ ───────────────────────► │ arrange  │
        └───────┘                          └──────────┘
            ▲                                │      │
            │                     人类坐庄确认│      │人类是闲家：选操作
            │                                ▼      ▼
            │                          ┌────────┐ ┌────────────┐
            │                          │ review │ │ resolving  │
            │                          └────────┘ └────────────┘
            │                                │      │
            │                                └──┬───┘
            │                                   ▼
            │        「下一局」            ┌──────────┐
            └──────────────────────────── │  result  │
                                          └──────────┘
                                                │ 有人酒量到 0
                                                ▼
                                          ┌──────────┐
                                          │ gameover │
                                          └──────────┘
```

- 人类是闲家时，电脑庄家走 `resolving` 分支：`runResolution()` 用 `async/await + sleep` 串起「逐个看牌 → 决策 → 下一位」的节奏，中途可能用 `promptChoice()` 停下来问「走不信」。
- 人类坐庄时，`review` 阶段的按钮直接调 `reviewDecide()`，全部闲家都有 `decision` 后自动进 `settleAll()`。

### 3.3 一局的完整时序

```
deal()
 ├─ 牌靴不足 → newShoe() 重洗整副
 ├─ 按「庄家 → 闲家1 → 闲家2 …」顺序逐张循环发满 4 张
 ├─ 重置 slots/reserve/jokerAs/declared/skipped
 ├─ 电脑玩家：AI.arrange() 自动摆牌 + AI.declare() 决定操作
 └─ phase = 'arrange'

人类摆牌：拖拽/点击 → moveCard()；placeCard / unplaceCard 都是它的快捷封装
 └─ refreshCombos() 实时算出 combos 与 valid

人类点操作：
 ├─ 人类坐庄 → confirmArrange() → phase='review' → 逐个 reviewDecide()
 └─ 人类闲家 → declare(kind) → phase='resolving' → runResolution()

settleAll()
 ├─ 按座位顺序逐个闲家 buildEvent() → applyEvent()（播动画 + drink 扣酒量）
 ├─ 庄家喝到 0 → 剩余闲家 skipped，且不再播动画
 ├─ phase='result'，G.results 存事件数组
 └─ checkVictory() → 有结局则 phase='gameover'
```

---

## 四、核心算法

### 4.1 比大小：单数字编码（power）

整个项目最核心的技巧：**把「对子/非对子、点数、牌面、花色、鬼牌等级」压成一个浮点数**，比大小时只需 `a.power - b.power > 0`。

```js
// 非对子：点数 > 大牌rank > 大牌花色 > 小牌rank > 小牌花色 > 大王/小王
power = value * 1e10 + r0 * 1e7 + s0 * 1e5 + r1 * 1e3 + s1 * 1e2 + j0 * 10 + j1

// 对子：对子等级 > 点数 > 大花色 > 小花色 > 第一张鬼牌 > 第二张鬼牌
power = 1e11 + rank * 1e8 + s0 * 1e6 + s1 * 1e4 + j0 * 1e2 + j1
```

其中 `j0/j1` 是两张牌的鬼牌等级（0=普通牌、1=小王、2=大王，降序排列）。把「第二张鬼牌」也纳入编码后，`大王+小王` 与 `小王+小王` 这类双鬼对子、以及非对子里 `大王+A` 与 `小王+A` 的差异都能自动比出来，不需要任何特判分支。

**为什么不会串位**（每一段都比后面所有段的最大可能值大）：

| 段 | 取值 | 权重间隔 | 后面最大和 |
|---|---|---|---|
| 非对子 value | 0~9 | 1e10 | ≈1.404e8 |
| 非对子 r0 | 2~14 | 1e7 | 415422 |
| 非对子 s0 | 0~4 | 1e5 | 14422 |
| 非对子 r1 | 2~14 | 1e3 | 422 |
| 非对子 s1 | 0~4 | 100 | 22 |
| 非对子 j0 | 0~2 | 10 | 2 |
| 对子基数 | — | 1e11 | 非对子最大 ≈9.014e10，**保证对子恒大于非对子** |
| 对子 rank | 2~14 | 1e8 | 4.0402e6 |
| 对子 s0 | 0~4 | 1e6 | 40402 |
| 对子 s1 | 0~4 | 1e4 | 202 |
| 对子 j0 | 0~2 | 100 | 2 |
| j1 | 0~2 | — | 末位决胜：大王 > 小王 > 无鬼 |

所有 power 远小于 `Number.MAX_SAFE_INTEGER`（约 9.007e15）：最大值出现在对子段的 `1e11 + 14×1e8 + 4×1e6 + 4×1e4 + 202 ≈ 1.014e11`，因此全程在整数意义上精确，不存在浮点误差。

好处：排序、取最大、AI 牌力评估全部退化成数字比较，没有分支爆炸。

对应代码：[cards.js `makeCombo()`](../js/cards.js) 与 [`compare()`](../js/cards.js)（`compare` 就是 `a.power - b.power`）。

### 4.2 摆牌合法性：「头 ≥ 尾」

```js
function isValidHeadTail(cards, headCombo, tailCombo) {
  return headCombo.power >= tailCombo.power;
}
```

头 < 尾 直接非法。而「头 = 尾 只允许牌面完全一致」这条不需要额外判断：两个组合的 power 完全相等，就意味着**点数、两个花色、两张鬼牌等级逐个相等**，即牌面完全一致；反之花色不同则 power 必不相等。

由于 4 张牌总有 3 种切分 × 2 种头尾方向，任何一种切分都至少有一个方向满足头 ≥ 尾，因此不会出现「无解手牌」。

### 4.3 摆牌枚举与最优解

`Deck.enumerate(cards)` 穷举所有合法摆法：

```
4 张牌的切分方式：C(4,2) = 6 种（含头尾互换的镜像）
每种切分下，鬼牌可变的点数组合：无鬼 1 种 / 1 张鬼 13 种 / 2 张鬼 169 种
总枚举量上限 ≈ 6 × 169 = 1014 次，单次 O(1)
```

于是「自动摆牌」不是启发式，而是**真正的最优解**，一次计算在毫秒级以内。

`bestArrangement(cards, strategy, opts)` 的取舍：

| strategy | 比较方式 | 用途 |
|---|---|---|
| `'head'` | 先比头、头相同比尾（字典序） | 默认，符合「头最硬」的传统打法 |
| `'balance'` | 先比 `min(头,尾)`、再比 `max(头,尾)` | 玩家「自动摆牌」，适合「杀」要求头尾都赢的场合 |

`opts.preferSpecial` 打开时会先按**牌型等级**筛选：`2 = 水鱼（头尾皆对子）` > `1 = 00（头尾皆 0 点非对子）` > `0 = 普通`，同级内再按 strategy 比较。AI 摆牌固定开启；玩家的「自动摆牌」不开启，优先取牌力最高的常规摆法。

### 4.4 结算判定

```js
function compareEvent(x, mult, label) {
  hc = compare(闲家头, 庄家头);
  tc = compare(闲家尾, 庄家尾);
  xWins = hc > 0 && tc > 0;                       // 必须两头都严格大于
  if (isDoubleZero(闲家) && isWaterFish(庄家)) xWins = true;   // 00 杀水鱼（闲家 00）
  if (isDoubleZero(庄家) && isWaterFish(闲家)) xWins = false;  // 00 杀水鱼（庄家 00）
  loser = xWins ? 庄家 : 闲家;
}
```

- **庄大于闲** 通过「闲家必须严格大于才算赢」实现，平局天然归庄家，不需要额外分支。
- **00 杀水鱼是双向的**：00 方（不论庄闲）无条件压过水鱼方。这里必须显式写两个分支，因为按常规则比较「对子 > 非对子」会让水鱼反而赢。
- **部分赢=全输**：只赢一头仍算输，这是酒桌规则里「杀」的残酷之处。

倍率表（`buildEvent()` 里分派）：

| 场景 | 倍率 | 谁喝 |
|---|---|---|
| 自杀 | ×1 | 闲家 |
| 走水 + 庄家放走 | ×0 | 都不喝 |
| 走杀（庄家对走水闲家不放） | ×1 | 输的一方 |
| 杀 + 庄家**不开** | ×1 | **庄家**（闲家牌不揭示） |
| 杀 + 庄家**开** | ×2 | 输的一方 |
| 闲家强杀 | ×3 | 输的一方（强制开牌，无「不开」） |
| 走不信 → 转杀 | 同「杀」 | 先开/不开，再按 ×2 结算 |
| 全杀 | ×3 | 每个比输的闲家各喝，庄家输给谁就自己喝 |

**开 / 不开**：`x.open === 'noopen'` 时不走 `compareEvent`，直接产出「庄家喝 1×」的事件，并给该闲家打上 `revealBlocked`，此后任何渲染分支都不会揭示其牌面（结算弹窗里显示「未开牌」）。

**逐笔结算**：`settleAll()` 按座位顺序逐个闲家：先播该闲家的操作动画 → 「杀」再播开/不开动画 → `applyEvent()` 扣酒量并播喝酒动画 → 下一笔。循环开头 `if (b.out) { x.skipped = true; continue; }`，庄家被喝到 0 之后剩余闲家既不再结算也不再播动画。

### 4.5 牌力度量（AI 用）

```js
sideStrength(combo):
  对子   → 0.78 + (rank / 14) * 0.22     // 0.78 ~ 1.00
  非对子 → (value / 9) * 0.72            // 0.00 ~ 0.72

overall = min(头, 尾) * 0.68 + max(头, 尾) * 0.32
```

刻意给「弱的一端」更高权重（0.68），因为「杀」要求头尾**都**赢，单边强毫无意义。

### 4.6 AI 决策

**闲家 `AI.declare()`**：按 `overall` 分档 + 性格阈值 + 随机扰动，最后叠加一条**酒量修正**。

| 性格 | 高牌（>0.8） | 中牌 | 低牌 |
|---|---|---|---|
| 激进 aggressive | 强杀 / 杀 | 杀为主 | 走水为主 |
| 保守 conservative | 杀 / 走水 | 走水 | 走水 / 自杀 |
| 诈唬 bluffer | 强杀 | 有概率低牌也「杀」 | 走水 / 自杀混用 |
| 均衡 balanced | 强杀 / 杀 | 杀 | 走水 |

酒量修正（`hp / hpMax < 30%`）：强杀降级为走水；普通「杀」在牌力 < 0.75 时降级为走水；走水在牌力 < 0.25 时降级为自杀。

**庄家 `AI.bankerDecision()`**：先算自己头尾是否都严格大于该闲家——

- 闲家走水 + 庄家两头都赢 → 按性格概率（激进 72%、诈唬 55%、均衡 45%、保守 30%）选择「走杀」，否则放走；
- 闲家走水 + 庄家没把握 → 一律放走（不冒 1 倍风险）；
- 庄家酒量 < 30% → 一律放走，不冒险；
- 闲家杀 → 交给 `bankerOpen()` 决定「开 / 不开」；
- 闲家强杀 → 必须应战（强制开牌）。

**开 / 不开 `AI.bankerOpen()`**：闲家的牌是盖着的，所以**绝不读取 `x.combos`**——只看自己的牌力、酒量和性格：

```
p = clamp((overall - 0.34) / 0.52, 0.05, 0.92)     // 估「自己头尾都赢」的概率
酒量 < 25% → p -= 0.08（不敢冒险）
激进 +0.10 / 保守 -0.12
p > 0.25 则开，否则不开
```

0.25 来自盈亏平衡：不开稳付 1×，开是 ±2×，`4p - 2 = -1 → p = 0.25`。

**全杀 `AI.allKillWanted()`**：`overall ≥ 0.88`、闲家 ≥ 2 人、且庄家酒量 ≥ 40% 时，按性格概率决定（激进 55%、均衡/诈唬 35%、保守 20%）。触发时只把**尚未决策**的闲家标记为 `decision = 'allkill'`，已放走/已结算的不受影响。

**走不信 `AI.doubtRelease()`**：闲家被放走时，`overall > 0.72` 有 35% 反悔转杀，`> 0.5` 有 15%。

### 4.7 动画管线与「开牌博弈」（v1.2.1）

**原则：动画是纯表现层，规则层只产出事件。** 结算结果在一次计算里定死，动画只负责把过程演出来；关掉动画后事件序列完全一致。

**事件对象**（`settleAll` 产出，写进 `G.results`）：

```js
{
  xIdx, xName, label,        // '自杀' | '走水' | '走杀' | '杀' | '杀 · 不开' | '强杀' | '全杀'
  mult,                      // 倍率 0 / 1 / 2 / 3
  loserIdx, loserName,       // -1 表示双方都不喝
  cups,                      // 底杯 × 倍率
  xWins, note,
  reveal,                    // false = 牌不揭示（不开 / 放走）
  hpBefore, hpAfter, outNow  // 追加给动画用：扣血前后的酒量、是否因此退场
}
```

**三个核心函数**：

| 函数 | 职责 |
|---|---|
| `buildEvent(x)` | 纯计算：把「闲家操作 + 庄家决策」翻译成一条事件，不碰 DOM、不改酒量 |
| `applyEvent(ev)` | 扣酒量（`drink`）→ 写 `G.lastSettle` → `playFx` 播喝酒动画 |
| `settleAll()` | 主循环：逐笔 `buildEvent` + `applyEvent`，庄家退场即停，最后统一出结算弹窗 |

**`playFx(evt)` 的约定**：

```js
G.fx = evt; notify('fx');          // UI 从 G.fx 读取并渲染动画层
await sleep((evt.dur || 700) / speed);
G.fx = null; notify('fx-end');
```

- `G.anim.skip === true` 时直接 `resolve()`，不发事件也不等待 → 关掉动画零延迟。
- 动画期间 `G.phase` 仍是 `resolving`，操作按钮天然被禁用。
- 同一时刻只有一个 `G.fx`：结算本身是串行的，单槽足够。

**开 / 不开的两种触发路径**：

| 庄家 | 决策点 | 播放时机 |
|---|---|---|
| 电脑 | `aiResolve()` 循环里调 `AI.bankerOpen()` | 决策后立刻，与逐笔结算同序 |
| 人类 | `review` 阶段点「开 / 不开」按钮 → `reviewDecide(idx,'open'\\|'noopen')` | 全部决策完，由 `settleAll()` 统一播放 |

**不泄露闲家牌的三个约束**：

1. `settleAll` 里先 `x.revealBlocked = true` 再播「不开」动画；
2. 收尾揭示时 `if (p.revealBlocked) { p.revealed = false; return; }`；
3. 结算弹窗对 `ev.reveal === false` 的行只显示「未开牌」，不输出 `xHead/xTail`（事件里这两个字段就是 `null`）。

---

## 五、通信与渲染

### 5.1 事件广播

`game.js` 只做一件事沟通外界：状态变了就 `notify(event)`。

```js
Game.listen(fn)           // 注册回调（ui.js 注册一个即可）
notify('deal' | 'place' | 'review' | 'result' | ...)  // 广播
```

`ui.js` 的 `onState(G, event)` 是唯一入口，里面按顺序调 7 个渲染函数：

```
onState
 ├─ renderTop        顶栏：局数、牌靴余量、下酒值高亮
 ├─ renderOpponents  对手区（含坐庄时的决策按钮）
 ├─ renderMe         我的面板：手牌、头/尾槽位、操作按钮
 ├─ renderStage      舞台提示条（当前该做什么）
 ├─ renderLog        战报滚动（自动滚底）
 └─ renderModals     规则/选择/结算/终局弹窗
```

**全量重绘**：每次状态变化都清空并重建对应 DOM。牌最多几十张，性能完全够用，换来的是「不用维护 diff 逻辑、不会出现状态与界面不一致」。

### 5.2 需要人类输入的异步流程

电脑庄家逐个看牌时，可能中途要问玩家「走不信」。做法是把回调转成 Promise：

```js
// game.js
var ans = await promptChoice({ title, text, options:[...] });

// ui.js 渲染按钮 → 点击时
Game.resolveChoice('doubt');
```

同时用 `var myG = G` 记录当时的对局对象，每个 `await` 之后检查 `if (G !== myG) return;`，防止玩家中途「重开」导致旧流程继续跑。

### 5.3 牌面渲染

不用图片，全部 CSS 绘制：

```js
cardNode(card, { small, clickable, onClick, jokerRank, draggable, reveal })
cardBack({ small })
```

- 红黑由 `Deck.isRed()` 决定（♥♦ 与大王为红）。
- 鬼牌显示「大王/小王 + ★」，若已指定变化点数，右下角追加 `=K` 小标记。
- 槽位里放的是 `<div class="slot">`，空槽画虚线框，有牌时直接塞卡片节点。
- `draggable: true` 时挂上 HTML5 拖拽事件；槽位与手牌区各自监听 `dragover/drop`，统一落到 `Game.moveCard(cardId, part, pos)`，`part === null` 表示放回手牌。点击路径保留，触屏也能玩。
- `reveal: true` 会给卡牌加上翻转入场动画（`@keyframes flipIn`），用于「开牌」观感。

### 5.4 牌的可见性规则

| 场景 | 对手的牌 |
|---|---|
| 发牌后、摆牌中 | 牌背 |
| 人类坐庄、`phase === 'review'`、闲家**走水/自杀** | **明牌**（庄家看牌） |
| 人类坐庄、`phase === 'review'`、闲家**杀** | **牌背**（盖牌提交，庄家只能凭自己判断开不开） |
| 结算后 `revealed === true` | 明牌 |
| 庄家选「不开」`revealBlocked === true` | 牌背（本局永久不揭示） |
| 已退场 | 牌背变暗 |

规则集中在 `oppNode()`：

```js
var concealed = p.declared === 'kill' && !p.revealed;
var visible = p.revealed || (human.isBanker && G.phase === 'review' && !concealed);
```

### 5.5 弹窗管理

`setModal(id, show)` 内部缓存了每个弹窗的显隐状态，只有状态真的变化才操作 DOM —— 避免每次重绘都把弹窗重新 `display` 一遍导致按钮点击丢失。

---

## 六、关键函数索引

> 行号以当前版本为准，改动后可能位移。

### cards.js

| 函数 | 行 | 说明 |
|---|---|---|
| `build(deckCount)` | 20 | 生成 N 副牌（每副 52 + 2 鬼） |
| `effective(card, jokerRank)` | 61 | 牌 → 生效牌面（鬼牌按指定点数、花色置 0） |
| `makeCombo(e1, e2)` | 86 | 两张生效牌 → 组合（含 power 编码、双鬼等级） |
| `compare(c1, c2)` | 126 | 比大小，返回正/负/0 |
| `sideOptions(two)` | 133 | 一侧两张牌的鬼牌点数组合枚举 |
| `isValidHeadTail()` | 150 | 头 ≥ 尾 校验 |
| `specialClass()` | 155 | 牌型等级：2=水鱼 / 1=00 / 0=普通 |
| `enumerate(cards)` | 164 | 枚举全部合法摆法 |
| `bestArrangement(cards, strategy, opts)` | 196 | 最优摆法（head / balance + preferSpecial） |

### ai.js

| 函数 | 行 | 说明 |
|---|---|---|
| `sideStrength(combo)` | 11 | 单侧牌力 0~1 |
| `metrics(player)` | 17 | 头/尾/综合牌力 |
| `arrange(cards, persona)` | 28 | 按性格选摆牌策略（AI 开启 preferSpecial） |
| `declare(player)` | 38 | 闲家开局操作（含低酒量修正） |
| `bankerDecision(banker, x)` | 76 | 庄家对走水闲家的「走 / 走杀」 |
| `bankerOpen(banker, x)` | 96 | 「杀」的开 / 不开（只读自己牌力，不偷看闲家） |
| `allKillWanted(banker, xs)` | 109 | 是否全杀 |
| `doubtRelease(x)` | 119 | 被放走后是否走不信 |

### game.js

| 函数 | 行 | 说明 |
|---|---|---|
| `start(cfg)` | 97 | 建局：玩家、酒量、牌靴 |
| `setAnim / playFx / playActionFx` | 64 / 73 / 84 | 动画开关、播放一段动画、操作动画 |
| `deal()` | 241 | 逐张轮流发牌 + 电脑自动摆牌 |
| `findCard / moveCard` | 309 / 340 | 定位牌、移动/互换牌（拖拽与点击共用） |
| `placeCard / unplaceCard / setJokerRank` | 377 / 388 / 395 | 点击摆牌的三个快捷入口 |
| `autoArrange()` | 404 | 人类一键最优摆牌 |
| `confirmArrange()` | 420 | 确认摆牌（庄家 → review） |
| `declare(kind)` | 451 | 闲家宣布操作（杀 = 盖牌提交） |
| `runResolution()` | 464 | 结算入口：人类庄家直接返回，电脑庄家走 `aiResolve` |
| `aiResolve()` | 474 | 电脑庄家逐个决策（含开 / 不开、强杀重摆牌） |
| `reviewDecide / allKill / beginRearrange` | 574 / 600 / 610 | 人类庄家的决策（含 `open` / `noopen`） |
| `compareEvent(x, mult, label)` | 619 | 单次比牌结算（含双向 00 杀水鱼） |
| `plainEvent / buildEvent` | 655 / 671 | 自杀·走水的简化事件；操作+决策 → 结算事件 |
| `applyEvent(ev)` | 698 | 扣酒量 + 播喝酒动画 |
| `settleAll()` | 716 | 逐笔结算主循环 + 庄家退场中止 |
| `checkVictory()` | 805 | 胜负判定 |
| `promptChoice / resolveChoice` | 828 / 836 | 人类选择弹窗的 Promise 桥 |

### ui.js

| 函数 | 行 | 说明 |
|---|---|---|
| `onState(G, event)` | 179 | 渲染总入口 |
| `renderTop / applyAnim` | 192 / 199 | 顶栏与动画档位切换（开 / 快 / 关） |
| `oppNode()` | 216 | 单个对手卡片（含坐庄决策按钮、盖牌显示） |
| `statusText()` | 326 | 状态标签（自杀/走水/杀/盖牌·待决定/开/不开） |
| `renderMe()` | 355 | 我的面板 |
| `buildSlotGroup()` | 435 | 头/尾槽位 + 鬼牌下拉 + 拖放 |
| `buildActions()` | 504 | 按 phase 生成操作按钮 |
| `renderStage()` | 559 | 舞台提示（含「最近一笔」） |
| `renderResult()` | 634 | 结算弹窗内容（未开牌行不显示牌面） |
| `renderFx()` | 699 | 动画层：飘字、酒杯、震屏、退场 |

---

## 七、扩展指南

### 7.1 加一条新规则

| 需求 | 改哪里 |
|---|---|
| 改比牌大小（如加「豹子」牌型） | `cards.js` `makeCombo()` 新增 type，并给它一段更高的 power 基数（如 2e11，需大于现有对子段上限 1.014e11） |
| 加特殊胜负判定 | `game.js` `compareEvent()`，参考 `00 杀水鱼` 的写法 |
| 改倍率 / 加新操作 | `game.js` `buildEvent()` 的分支 + `ui.js` `buildActions()` / `oppNode()` 加按钮 |
| 改酒量范围 | `game.js` `start()` 里的 `rnd(15,40)` / `rnd(30,60)` |

### 7.2 加一种 AI 性格

1. `game.js` 顶部 `PERSONA_TEXT` 加中文名；
2. `ROSTER` 里给某个角色换 `persona` 值；
3. `ai.js` 的 `declare()` / `bankerDecision()` / `allKillWanted()` 各加一段分支。

### 7.3 改成联机

现有结构已经比较适合改造：

- `game.js` 本质是「输入事件 → 状态变更 → 广播」，把 `notify` 换成 WebSocket 下行、把人类的按钮回调换成上行消息即可；
- 电脑玩家（`isHuman === false`）的 `AI.*` 调用点，替换成「等待远端玩家输入」；
- 唯一要注意的是 `runResolution()` 里的 `await`，联机时改成等所有玩家都提交后再统一结算。

---

## 八、测试与验证

### 8.1 纯逻辑测试（Node）

三个计算层文件不依赖 DOM，可以直接在 Node 里跑：

```js
global.window = global;
require('./js/cards.js');
require('./js/ai.js');
require('./js/game.js');
```

已验证的断言（v1.1 共 34 项，v1.2.1 追加 18 项）：

v1.2.1 追加的部分：

- 「杀」结算倍率只会是 1×（不开）或 2×（开）；
- 不开：`loserIdx === bankerIdx`、`cups === bet`、`reveal === false`、闲家 `revealed === false`、`xHead/xTail === null`；
- 开：`reveal === true` 且牌面字段非空；
- 强杀：倍率 3× 且强制 `reveal === true`；
- 自杀：闲家喝 1×；
- 人类庄家：`reviewDecide(idx,'noopen'|'open')` 生效，结算后庄家酒量下降；
- 动画开启时流程不卡死，`G.fx` 结束后被清空。

v1.1 的部分：

- 牌序 / 花色：`对2 > ♠A♠8`、`♠Q♣Q > ♠Q♦Q`；
- 非对子：`A+8 > 9+10`、`9+K > 9+Q`、`♠A♦8 > ♥A♠8`、`K+10 = 0点`；
- 鬼牌：`♠A+鬼牌 < ♠A+♦A`、`♠A+鬼牌 > ♥A♥A`、双鬼可组对子、`大王+小王 > 小王+小王`、`大王+大王 > 大王+小王`、双鬼对子 < 普通对子、非对子同牌面大王 > 小王；
- 摆牌：600 手随机牌枚举结果全部满足「头 ≥ 尾」；头 = 尾 时 power 必然相等（即牌面完全一致）；
- 建局：总人数含庄家、酒量区间与「初始酒量 = 上限」；
- 发牌：逐张轮流顺序与牌靴出牌顺序逐张比对一致；
- 00 杀水鱼：闲家 00 胜庄家水鱼、庄家 00 胜闲家水鱼，双向都验证；
- 全杀：已放走的闲家按 0 倍、其余按 3 倍，不重复结算；
- 庄家退场：只结算第一笔，其余闲家标记 `skipped`，玩家坐庄退场判负；
- AI 摆牌：有 00 时优先摆 00，玩家的自动摆牌仍优先点数。

### 8.2 全流程模拟

写一个按 `phase` 自动推进的驱动器（发牌 → 自动摆牌 → 随机操作 → 随机决策），跑完 3/6/10 人、1~6 套牌等多种配置，各数十局无异常、无死循环。

### 8.3 浏览器实测

通过浏览器自动化依次验证过：起始界面渲染、闲家流程、坐庄逐个查牌、结算弹窗内容、连打两局的主循环 —— 控制台全程无报错。

---

## 九、已知限制

| 限制 | 说明 |
|---|---|
| 单机人机 | 不支持联机 / 多人同屏 |
| 无存档 | 刷新页面即重开，对局进度不落盘 |
| 无音效 | 纯视觉反馈 |
| 极小窗口需滚动 | 视口高度 < 400px 时牌桌需要滚动，属预期降级 |
| 局数为「已发牌局数」 | 点「下一局」后顶栏数字不变，下次发牌才 +1 |

---

## 十、V1.3 AI 行为与状态系统

### 10.1 新增模块与文件

| 文件 | 全局名 | 职责 |
|---|---|---|
| `modules/persona.js` | `Persona` | 六维属性、8 种预设人格、隐藏属性、`revealPersona()` 按轴揭示 |
| `modules/status.js` | `Status` | 临时状态定义/触发/叠加/持续回合，输出汇总修正器 |
| `modules/hand-score.js` | `HandScore` | 手牌得分 S 的查表接口与带鬼牌变点的精确求值 |
| `modules/decision.js` | `Decision` | 三类效用、Softmax、类内动作细化、案例偏置、决策日志 |
| `modules/radar.js` | `Radar` | 六角属性图 SVG（展示层，不参与计算） |
| `data/personas.json` | — | 轴定义、预设人格、9 名 AI 的 roster（含 `personaHidden`） |
| `data/statuses.json` | — | 上头/顺风/谨慎/背水 四种状态及修正器 |
| `data/actionCases.json` | — | 24 条常规/激进/保守典型案例（class/role/condition/bias） |
| `data/handScoreTable.json` | — | 395010 个手牌签名 → S（约 8 MB，离线产物） |
| `data/pairPowerDist.json` | — | 1485 个两张组合的最优牌力分布（变点查询用） |
| `tools/build-data.js` | — | 离线构建脚本，重新生成上述表与 `data/*.js` |

`data/*.js` 是同内容 JSON 的运行时包装（`window.DATA / HAND_SCORE_TABLE / PAIR_POWER_DIST`），
因为 `file://` 下不能 `fetch` JSON；**改了 JSON 必须重跑 `node tools/build-data.js`**。

加载顺序：`data/* → cards.js → modules/*(persona/status/hand-score/radar/decision) → ai.js → game.js → ui.js`。

### 10.2 手牌得分 S 的定义与构建

```
S(hand) = max over 合法摆牌 of [ pct(头.power) × pct(尾.power) ]
pct(p)  = p 在「全部两张组合各自最优牌力」分布中的分位，同分按 0.5 计
```

- 即「两头都压过随机对手最优摆牌」的近似胜率分位，**不区分庄闲**，同牌面按中性处理。
- 穷举范围：54 种牌面类型取 4 张的**多重集合**（允许重复，覆盖多套牌的重复牌），共 `C(57,4) = 395010` 个签名。
- 鬼牌变点在构建时由 `Deck.enumerate()` 全枚举，非法摆牌（头 < 尾）被过滤，不参与最高分。
- 缓存键：`sorted(rank+suit+ghostAssign).join('|')`；鬼牌签名为 `BJ/SJ + J`（鬼牌没有 rank/suit 字段，这是本版修过的一个坑）。
- 运行时：`HandScore.get(cards)` 直接查表（O(1)）；`HandScore.get(cards, ghostAs)` 走分布 + `makeCombo` 的**确定性**求值（不是蒙特卡洛），用于指定变点的场景与测试。
- 缺失 key 视为构建错误：`HandScore.stats().misses` 计数，`window.HAND_SCORE_STRICT = true` 时直接抛错。

### 10.3 决策流程（对应规格第 6 节）

```
1 Persona.get(player) + Status.modifiers(player)      // 属性 + 状态修正器
2 S = HandScore.forPlayer(player)                     // 查表
3 uAgg / uNorm / uSafe / T                            // 三类效用与温度
4 加状态修正、防呆门槛 strongKillMinS
5 Softmax 采样 常规 normal / 激进 aggressive / 保守 conservative
6 类内：基础权重 + 案例偏置 + 状态 actionWeight → 裁剪 → 归一化 → 采样具体动作
7 走水后 Decision.doubtRelease() 二次判定走不信
8 庄家对盖牌杀 Decision.bankerOpen()；强杀强制开，无「不开」
9 Decision.records 写入 {属性, 状态, S, L, probs, T, 案例, 种子}
```

效用公式（`modules/decision.js utilities()`）：

```
uAgg  = .45A + .25R + .20B + .10C + (S-.5)*.6 + (L-.3)*.25C + mods.uAgg
uSafe = .35E + .25(1-R) + .20(1-A) + (.5-S)*.6 + (.3-L)*.4 + mods.uSafe
uNorm = .30 + .20E + (S-.5)*.1 + mods.uNorm
T     = clamp(.30 - .12E + .08B + mods.T, .06, .8)
```

### 10.4 临时状态

| 状态 | 触发 | 持续 | 叠加 | 主要影响 |
|---|---|---|---|---|
| 上头 tilting | 连输 ≥2 或酒量 <20% | 2 回合 | 否 | uAgg+0.12、T-0.05、openBias+0.08、强杀权重×1.2 |
| 顺风 confident | 连赢 ≥2 | 2 回合 | 可（≤2 层） | uAgg/uNorm 上升、全杀偏置上升 |
| 谨慎 cautious | 被走杀或开牌输掉 | 1 回合 | 否 | uSafe+0.1、走水权重×1.25 |
| 背水 desperate | 酒量 <20% | 2 回合 | 否 | uAgg+0.1、强杀门槛 -0.08、强杀权重×1.3 |

新增状态**只改 `data/statuses.json`**，重跑构建后即生效，决策代码零改动。

### 10.5 隐藏属性与揭示

- `personaHidden: true` 的 AI：悬停显示锁定遮罩 + 问号，状态显示「状态未知」。
- `Persona.get()` 仍返回真实六维，**AI 决策不受隐藏影响**。
- `Persona.revealPersona(roleId, source, axes?)`：`axes` 省略则全部揭示并取消隐藏；传部分轴则只揭示这些轴，雷达图对已揭示轴显示数值。
- 本版不含解密玩法，仅提供展示与接口。

### 10.6 可复现性

`G.seed` 建局时生成；每次决策的随机流由 `seed = G.seed : round : playerId : tag : 调用序号` 经 LCG 产生。
同一种子 + 同样的调用顺序 ⇒ 同样的动作序列，`Decision.records` 里保存了每次决策的全部输入输出。

---

## 十一、启动器与工程文件

### 11.1 `start_server.py`（局域网启动器）

纯标准库实现的静态服务器，职责是「双击就能把游戏分享给同一 WiFi 下的其他设备」。

| 入参 | 默认 | 作用 |
|---|---|---|
| `--port` | 8123 | 监听端口；被占用时提示并建议换端口 |
| `--host` | 0.0.0.0 | 监听地址，默认允许局域网连入 |
| `--ip` | 无 | 手动指定对外展示的局域网 IP（多网卡 / 虚拟网卡干扰时用） |
| `--no-browser` | 关 | 加上后不自动打开浏览器 |

实现要点：

- `ThreadingHTTPServer` + `SimpleHTTPRequestHandler(directory=ROOT)`，多线程、目录锁定在项目根。
- `extensions_map` 显式声明 `.js / .json / .css / .md` 的 MIME，规避 Windows 注册表把 `.js` 映射成 `text/plain` 的坑。
- **IP 选择**：`default_route_ip()` 用 UDP 连接确定出口网卡（真实网卡，标「推荐」置顶）；`windows_nic_ips()` 解析 `ipconfig`，按网卡名剔除 vEthernet / VMware / VirtualBox / WSL / Hyper-V / Bluetooth 等虚拟网卡；`--ip` 直接覆盖整个展示列表。
- `sys.stdout.reconfigure(line_buffering=True)` 让启动信息立即输出；`Ctrl+C` 停止并 `server_close()`。

它**不参与游戏逻辑**，删掉也不影响双击 `index.html` 的玩法。

### 11.2 文档结构（根目录只留 README）

| 文件 | 回答的问题 |
|---|---|
| `README.md`（根目录） | 这是什么、怎么玩、规则是什么 |
| `docs/FILE_GUIDE.md` | 每个文件 / 文件夹是干什么的、改 X 该动哪 |
| `docs/ARCHITECTURE.md` | 状态机、数据结构、算法与 V1.3 决策细节 |
| `docs/RUNBOOK.md` | 怎么启动、端口 / 防火墙、部署、数据重建 |
| `docs/CHANGELOG.md` | 每次改动的明细与验证结果 |
| `versions/HISTORY.md` | 相邻版本之间的规则与代码差异 |
| `specs/*.txt` | 各版本需求原文 |

文档间链接已按新结构修正：README → `docs/`，docs 内部 → `../README.md` 与 `../versions/HISTORY.md`。

---

## 十二、V1.3.1 阶段一：场景化摆牌、多策略得分与文案

### 12.1 摆牌指标与策略（modules/placement.js）

每个合法摆法先算指标，再按场景取分。强度一律用「牌力分位」：

```
strength(power) = HandScore.pct(power)      // 该两张组合在 1485 种组合中的分位，0~1
pair 的 power 恒大于非对子，所以对子强度集中在 0.91~1.00，非对子在 0~0.91
```

指标字段：

| 字段 | 含义 |
|---|---|
| headStrength / tailStrength | 头 / 尾组合强度（分位） |
| minSide / maxSide / avgSide / gap | 短板 / 长板 / 均值 / 差距 |
| isPairHead / isPairTail / isWaterFish / is00 | 牌型标记（水鱼=两头都是对子；00=两头都是 0 点非对子） |
| anchorEligible | 头是对子 且 点数 ≥ Q 且 headStrength ≥ 0.85 |
| balancedScore | 0.60·min + 0.25·avg + 0.15·max − 0.35·gap − 0.05·gap |
| defendScore | 有锚点：0.70·head + 0.20·tail + 0.10·avg；无锚点：等于 balancedScore |
| walkScore | (1−w)·defendScore + w·balancedScore，w = clamp(P(走不信)×0.5, 0, 0.18) |
| tactical00Score | 仅战术场景使用；00 时 = balanced + 0.55 |

`Placement.CONFIG` 可调：`anchorMinPairRank=12`、`anchorMinStrength=0.85`、`imbalancePenalty=0.05`、
`walkWeightScale=0.5`、`walkWeightCap=0.18`、`tactical00Penalty=0.5`。

> 说明：spec 建议 w 上限 0.35，实测会让「AA/1 强锚点」在走水时输给「7/6 均衡」，与案例 2 验收冲突，
> 故上限取 0.18，并在 CHANGELOG 记录该偏差。案例 2 的验收在测试中覆盖。

场景 → 策略（`Placement.contextFor`）：

| actionType | policy | 说明 |
|---|---|---|
| normal / kill / strongKill / walkBelieve / walkKill / allKill | balanced | 自己是挑战方，必须两头胜 |
| walk | walk | 走水，防守为主 + 有限挑战权重 |
| openKill / defendStrongKill / wander | defend | 对方必须两头胜 |
| suicide | suicide | 禁止凑 00，其余同均衡 |
| rearrange | tactical00 | 战术重摆，允许 00 |

00 处理：`allowTactical00=false` 且存在非 00 摆法 → 完全排除 00；整手牌只有 00（如 10 J Q K 全 0 点）→ 用重罚兜底
`max(0, balanced)×0.15 + maxSide×0.02`，保留牌面差异（10JQK 的 00 高于 46 37 的 00）。

### 12.2 多策略得分表（data/handScoreTable.*）

```
key   = sorted(rank+suit).join('|')         // 395010 个四张多重集合
value = "bal,def,t00"                       // 0~1000 整数，即得分×1000
```

- `bal` / `def` / `t00` 分别是三种策略下的最优分；**walk 不存表**，运行期按 `(1-w)*def + w*bal` 混合。
- 构建（`tools/build-data.js`）直接 `require('../modules/placement.js')` 打分，与运行期同一套公式。
- 运行期 `HandScore.getFull(cards, ghostAs, policy)` 先查表拿分数，再用 `Placement.choose` 现场选摆法
  （只有 3~6 个候选，开销可忽略）；带鬼牌变点时跳过查表，改为确定性求值并计入 `stats().calcs`。
- 文件从 7.45 MB 增至 10.67 MB，属预期；`file://` 双击仍然可用（不 fetch）。

`HandScore` 对外接口：

```js
HandScore.get(cards[, ghostAs][, policy])   // -> number
HandScore.getFull(cards[, ghostAs][, policy]) // -> {score, raw, bestPlacement, metrics, candidates, source}
HandScore.forPlayer(player[, policy])
HandScore.pct(power)                         // 牌力分位，placement 依赖
HandScore.logs                               // 最近 300 条查询日志
```

### 12.3 决策层改动（modules/decision.js）

```
ctx(player) = {
  Sb: 挑战分（balanced）   -> kill / strongkill / surrender
  Sw: 走水分（walk）        -> 只影响 flee 权重（w.flee *= 0.70 + 0.60*Sw）
  argmax 仍用 Sb 判断激进程度
}
```

走不信（规格 5.2）：

```
P = clamp(0.45*S + 0.25*B + 0.20*U + 0.10*D − 0.10*Hd + 0.15*Hw + walkBelieveBias, 0.08, 0.85)
S = 手牌挑战分；B = 诈唬；U = Status.tilt(连输/上头/残血)；D = 疑心
Hd = 庄家历史强杀率；Hw = 庄家历史放走率（来自 player._bankerHist）
案例偏置只按 ×0.5 微调，避免把概率压到下限
```

### 12.4 走不信流程（js/game.js）

```
闲家走水 → 庄家决策
  ├ 走杀(block) → 直接 1× 开牌结算（不进入走不信）
  └ 走(let)    → 走不信判定
        ├ AI 闲家：AI.doubtRelease()（日志写 walkLogs）
        └ 人类闲家：弹窗选择 走人 / 走不信
        ├ 成功 → declared='kill'、decision=null → 回到该闲家的「开 / 不开」
        └ 失败 → 接受放走，双方不喝
```

**修复的人类坐庄 bug**：`reviewDecide(idx,'let')` 原先直接置 `decision='let'` 结束，
AI 闲家永远没机会走不信。现在放走后立即判定，成功则把该闲家重置为待决策，
UI 依据 `declared==='kill'` 自动渲染「不开 · 庄喝1倍 / 开 · 2倍」按钮。

庄家历史统计：`bankerHist(b)` 惰性初始化 `{rounds, strongKills, fleeFaced, lets}`，
`noteFaced(b,x)` 在每个闲家被处理时累计，`lets` 在同意放走时 +1。

### 12.5 结算文案（modules/format.js）

```js
Format.build(ev) -> { head, tail, result, float, full }
Format.cupsBySide(ev) -> { b, x }        // 两侧喝酒量
Format.cmpText(cmp)  -> '庄家胜' | '闲家胜' | '同牌面庄家胜'
```

- `ev.reveal === false`（庄家不开）时，头 / 尾行只写「未开牌」，绝不输出闲家牌面。
- 0 杯写「不喝」，飘字用 `float`（`-X 杯 · N倍` 或「双方不喝」），不可能出现 `-0杯·0杯`。
- 结算列表、飘字、战报三处统一调用，玩家名称统一显示「你」。

### 12.6 本版文件变化

| 文件 | 变化 |
|---|---|
| `modules/placement.js` | 新增：指标、5 种策略、contextFor、choose |
| `modules/format.js` | 新增：结算文案统一格式 |
| `modules/hand-score.js` | 表格式改为三策略；新增 `pct` / `getFull` / `logs` |
| `modules/decision.js` | 走不信新公式 + walkLogs；ctx 双得分；flee 权重按 Sw |
| `modules/status.js` | 新增 `tilt()` |
| `js/game.js` | AI 先决策后摆牌、场景化摆牌、人类庄家走不信流程、庄家历史、事件文案 |
| `js/ui.js` | 结算弹窗与飘字改用 `Format` |
| `js/ai.js` | 新增 `AI.place(cards, context)` |
| `tools/build-data.js` | 复用 placement 打分，产出三策略表 |
| `data/handScoreTable.*` | 重建（10.67 MB） |

### 12.7 v1.3.2 修正

**差距惩罚打折（大对子锁头）**

```
gapScale = (anchorEligible || 头是对子且点数 >= Q) ? 0.25 : 1
gapPenalty = (0.35 + imbalancePenalty) * gap * gapScale
balancedScore = 0.60*min + 0.25*avg + 0.15*max - gapPenalty
```

原因：`A + 大王 + 5 + 4` 的 `对A/9点`（gap≈0.45）原先被 `0.35×gap` 扣到 0.494，
反而输给 `9点/9点`（gap≈0.05，0.544）。大对子头是「锁死的一头」，差距不等于「尾太烂」，
因此打折而不取消惩罚。修正后 `对A/9` = 0.629 > `9/9` = 0.544；
`AA 5 6` 的 `对A/1点` 因 tail 强度仅 0.02，仍只有 0.19，挑战场景继续选 7/6。

**走不信改为明牌直接比较**

旧流程：走水 → 庄家放走 → 闲家走不信 → `declared='kill'`（盖牌）→ 庄家再决定开/不开 → 2× 或 1×。

新流程：走水阶段双方牌面已互见，走不信不再盖牌：

```
x.doubt = true; x.doubtLabel = '走不信'
x.open  = 'open'; x.decision = 'compare'      // 直接进入比较，倍率沿用杀规则 2×
```

`buildEvent` 用 `doubtLabel` 作为标签，结算显示「走不信 · 2倍」，不再出现「转杀 / 开不开」。
三处入口（AI 闲家、人类闲家、人类坐庄放走后 AI 闲家）行为一致；`doubt` / `doubtLabel` 每局重置。

### 12.8 v1.3.3 修正

**翻牌动画只播一次**

`ui.js` 原来在每次重绘时对 `p.revealed` 的闲家都加 `.reveal`（触发 `flipIn` 关键帧），于是 A 已明牌后，
轮到 B 结算时 A 又翻一次。现在按 `revealSeen[idx] = round` 记账：

```js
var key = p.idx + ':' + G.round;
var playReveal = visible && p.revealed && !revealSeen[key];
if (playReveal) revealSeen[key] = true;      // 本局只播一次
```

`round` 变化后自动失效，新一局照常翻转。

**强杀 = 自杀：无需点击，自动比牌**

| 场景 | v1.3.2 | v1.3.3 |
|---|---|---|
| 闲家自杀 | `autoMarkSurrender()` 自动 `compare`（无需点击） | 不变 |
| 闲家强杀 | 庄家需点「应强杀 · 3倍」 | `confirmArrange()` 自动 `compare`，直接 3× 比牌 |
| 重新摆牌按钮 | 只要有强杀就显示 | 仅当仍有未决策的强杀时显示 |

人类庄家可在「摆牌阶段」看到闲家的操作标签（杀/强杀/走水），据此自行摆牌；确认后强杀自动开比，
不再打断流程。

### 12.9 v1.3.4 修正

**决定后即明牌**

新增 `revealOnDecision(x)`：

```js
if (x.revealBlocked)                -> 保持盖牌
if (杀 && !走不信 && open==='noopen') -> revealBlocked = true，永不揭示
否则                                -> revealed = true（立即明牌）
```

调用点：AI 庄家逐个决策后、人类庄家 `reviewDecide`、双方全杀、强杀自动应战。
`settleAll` 中非「杀」分支统一 `revealed=true`；「杀·开」只在开牌动画后亮牌，不再先盖回。
结果：除「杀 + 不开」外，庄家一决定该闲家就明牌，并一直保持到结算。

**手机比例适配**

`styles.css` 末尾新增两档媒体查询，不改任何 JS：

| 断点 | 处理 |
|---|---|
| ≤560px | 顶栏压缩、下注档横向滚动、对手两列紧凑卡（小明牌 26px）、手牌/槽位 40px、操作按钮纵向排布且高 ≥38px、弹窗铺满 |
| ≤380px | 卡片再收一档（36px / 23px），对手卡 minmax 126px |

桌面 >560px 完全不受影响；手机与电脑访问同一 `index.html` 即可。

### 12.10 v1.3.5 桌面 / 移动模式切换

```
viewMode ∈ { desktop, mobile }，存 localStorage('wf_view')
默认：读本地存储；无则按 window.innerWidth <= 560 自动选一次
applyView()：body.classList.toggle('force-mobile', viewMode==='mobile')
```

- 起始界面 `opt-view` 段与顶栏 `btn-view` 按钮共用 `setView()`，两处同步。
- `mobile.css` 由 `tools/build-mobile-css.js` 从 `styles.css` 的 V1.3.4 手机 @media 段生成，
  选择器统一加 `body.force-mobile` 前缀，因此**宽屏也能强制手机比例**。
- 强制移动模式附加：`.start-wrap / .game-body` 限宽 480px 居中、`.side-panel` 隐藏、`.game-body` 单列。
- 原 @media 自动适配保留，手机不手动选择也能正常使用。

| 模式 | 表现 |
|---|---|
| 桌面 | 原宽屏布局（含战报侧栏） |
| 移动 | 手机比例布局，宽屏下也限宽居中 |

### 12.11 v1.3.6 真正双向切换

问题：v1.3.5 在手机上切「桌面」无效——去掉 `force-mobile` 后，手机自动 @media 适配仍在生效。

解法：把自动适配抽成可开关的样式表，桌面模式直接禁用它。

```html
<link rel="stylesheet" href="styles.css">                          <!-- 桌面基础样式 -->
<link rel="stylesheet" href="responsive.css" id="css-responsive">  <!-- 手机自动 @media -->
<link rel="stylesheet" href="mobile.css">                          <!-- 强制手机（force-mobile） -->
```

```js
applyView() {
  mobile = viewMode === 'mobile'
  body.classList.toggle('force-mobile',  mobile)   // 强制手机比例（宽屏也生效）
  body.classList.toggle('force-desktop', !mobile)
  cssResponsive.disabled = !mobile                 // 桌面模式关闭手机媒体查询
}
```

| 模式 | force-mobile | responsive.css | 结果 |
|---|---|---|---|
| 移动 | 有 | 启用 | 任何宽度都按手机比例（宽屏限宽 480 居中） |
| 桌面 | 无 | **禁用** | 任何宽度都是桌面布局（手机上 720px 宽，可横向滚动） |

`tools/build-mobile-css.js` 现在从 `responsive.css` 生成 `mobile.css`。

### 12.12 v1.3.7 移动端紧凑布局

问题：`grid-template-rows: auto auto auto` 让三行被拉伸，中间大片空白；卡片也偏小。

修正：

```css
.table-area { grid-template-rows: auto minmax(0, 1fr) auto; }  /* 对手/我 紧凑，中间桌面区吸收空白 */
.card     { width: 52px; height: 76px; }   /* 手牌/槽位（原 40px） */
.card.sm  { width: 34px; height: 50px; }   /* 对手小明牌（原 26px） */
```

| 元素 | 改前 | 改后 |
|---|---|---|
| 手牌 / 槽位 | 40×58 | 52×76（≤380px 为 46×68） |
| 对手小明牌 | 26×38 | 34×50 |
| 三区排列 | 三行拉伸、空白分散 | 对手/我 紧凑，空白集中到中间桌面区 |

改 `responsive.css` 后需重跑 `node tools\build-mobile-css.js` 同步 `mobile.css`。

## 13. v1.3.8 结算展示与状态系统

### 13.1 结算汇总表

`renderSummary(G)` 从 `G.results` 反推每人杯数：

```js
庄家杯数 = Σ { ev.loserIdx === banker.idx } ev.cups
闲家杯数 = ev(xIdx === p.idx) 且 ev.loserIdx === p.idx ? ev.cups : 0
无对应 ev（庄家退场中止） -> 标「未结算」
```

只读 `results`，不另存状态，因此**天然与详情行、实际扣减一致**；逐笔结算时随 notify 重绘刷新。

### 13.2 颜色规范（四处统一生效）

| 类型 | 颜色 | class |
|---|---|---|
| 玩家喝酒 | `#ffcf5c` 金黄 | `.me` |
| AI 喝酒 | `#d98b83` 暗红 | `.ai` |
| 不喝 | `#7fbf9a` 绿灰 | `.zero` |
| 退场 | `#ff6b5e` 警示红 | `.out` |

作用于 `.rr-cups`（详情行）、`.rs-cups`（汇总表）、`.fx-hit`（飘字）、`.nums .drank`（酒量提示）。

### 13.3 说明系统

`rules-tabs` 两个标签 + `#rules-simple` / `#rules-detail` 两块内容，`setRulesTab()` 切换 `hidden`。
每次打开都回到简易版（`setRulesTab('simple')`）。

### 13.4 统一胜负判定

```js
determineGameResult(g):
  庄家玩家: g.human.out -> 'lose'（优先）; 闲家全退 -> 'win'
  闲家玩家: g.banker.out -> 'win'; g.human.out -> 'lose'
  其余 -> 'ongoing'
```

`checkVictory()` 复用它；`renderOver()` 按 `gameOver.win` 渲染
金色「胜利」/ 红色「喝咩了」+ 内联 SVG 倒地图 + 最终酒量与局数。

### 13.5 酒量范围

```js
HP_DEFAULT = { xsMin:15, xsMax:40, bkMin:40, bkMax:65 }
hpRange(cfg): 逐对校验 5<=lo<hi<=100，非法整对回退默认
```

`start()` 用 `cfg.hp` 生成 `hpMax`，并记录 `G.hpRange`；UI 侧 `readHpInputs()` 每次输入都走同一校验函数。

## 14. v1.3.9 多套应战牌组与结算文案

### 14.1 数据结构：主牌组 + 对手牌组

```js
p.combos            // 主牌组（牌组 A）：由 p.slots / p.jokerAs 算出，对普通闲家
p.vs[oppIdx]        // 应战牌组（牌组 B / C…）：{ slots, jokerAs, combos }，只对某个对手
combosFor(p, opp)   // opp 有 vs 就返回 vs[opp].combos，否则返回 p.combos
```

- `combosFrom(slots, jokerAs)` 是唯一的「槽位 → 头尾组合」算法，`refreshCombos()` 与 `setVsPlacement()` 都复用它，保证主牌组与应战牌组口径一致。
- `compareEvent(x, mult, label)` 内 `xc = combosFor(x, b.idx)`、`bc = combosFor(b, x.idx)`，
  头尾比较、`isWaterFish/isDoubleZero`（00 杀水鱼）、结算文案里的牌面全部取自这对有效牌组。
- `isWaterFish(c)` / `isDoubleZero(c)` 接收「头尾组合」而非玩家，避免调用方再去猜该用哪套牌组。

### 14.2 写入路径

| 场景 | 写入 | 是否动主牌组 |
|---|---|---|
| 发牌后 AI 摆牌 / 人类确认摆牌 | `p.slots` + `refreshCombos(p)` | 是（这就是牌组 A） |
| AI 庄家应强杀 | `setVsPlacement(b, x.idx, AI.place(...,'defendStrongKill'))` | 否 |
| 人类庄家「重摆应战」 | `beginRearrange(idx)` → 暂存主牌组 → 确认时写 `p.vs[idx]` → 恢复主牌组 | 否 |
| 人类闲家被全杀重摆 | 直接改自己的 `slots`（只与庄家比较一次） | 是 |
| AI 闲家被全杀 | `applyPlacement(...'defendStrongKill')` | 是 |

`G.rearrangeFor` 记录「正在为谁重摆」，非 null 时：`buildActions` 显示「确认重摆 / 放弃重摆」，
`declare()` 被禁用，`renderStage` 提示重摆对象；`finishRearrange()` 收尾，`cancelRearrange()` 原样回滚。

### 14.3 人类闲家被全杀的异步衔接

```js
if (AI.allKillWanted(b, xs)) {
  if (human 闲家且 declared 为 kill/strongkill) {
    ans = await promptChoice({ '按现在的牌应战', '重新摆牌应战' })
    if (ans === 'rearrange') await enterHumanRearrange(b.idx)   // 挂起，等 confirm/cancel
  }
  markAllKill(); settleAll()
}
```

`enterHumanRearrange()` 返回一个 Promise，resolver 存在 `arrangeWaiter`；`finishRearrange()` / `cancelRearrange()`
都会调用 `endArrangeWait()` 恢复 `aiResolve` 的后续流程，`relaunch()` 也会清掉它，避免重开时悬挂。

### 14.4 喝酒文案

| 位置 | 之前 | 现在 |
|---|---|---|
| 结算飘字（`Format.build().float`） | `-3 杯 · 3倍` | `阿杰 喝 6 杯` / `阿杰 不喝` / `双方不喝` |
| 飘字倍率 | 拼在杯数之后 | 次级小字 `强杀 · 3 倍` |
| 详情行杯数 | `+3 杯` | `阿杰 喝 3 杯` |
| 汇总表 | `+3 杯` | `喝 3 杯` |

玩家统一显示「你」；`renderFx()` 只从 `f.float` 取文案，不再自己拼负数与倍率。

## 15. v1.3.10 快速结算与明牌一致性

### 15.1 快速结算模式

```js
fastPref                     // 模块级偏好，跨局保留（UI 存 localStorage('wf_fast')）
G.fast = fastPref            // start() 时写入状态
setFast(on)                  // 改偏好 + 改当前局 + notify('fast')

sleep(ms)   -> setTimeout(ms = G.fast ? 0 : ms)     // 停顿归零
playFx(evt) -> G.anim.skip || G.fast ? 立即 resolve  // 动画全部跳过
```

- 规则层完全不感知快速模式：`compareEvent` / `applyEvent` 产出的杯数、倍率、退场判定与逐笔模式一致；
  差别只在「等不等」。
- 结算仍然逐笔 `applyEvent`（血条、`G.results`、战报都照常生成），只是没有动画与停顿，
  因此 `settleAll` 结束后 `phase='result'` → `renderModals` 直接弹出最终结算与汇总表。
- 与「动画 · 关」的区别：动画关仍保留流程停顿（AI 逐个决策的 `sleep`、逐笔之间的等待），
  快速结算把停顿一起归零，适合连打多局 / 压测。

### 15.2 重摆期间的明牌一致性

```js
var concealed = p.declared === 'kill' && !p.revealed;
var bankerWatching = human.isBanker &&
  (G.phase === 'review' || (G.phase === 'arrange' && G.rearrangeFor != null));
var visible = p.revealed || (bankerWatching && !concealed);
```

- 旧逻辑只认 `phase === 'review'`，庄家点「重摆应战」进入 `arrange` 后所有明牌翻回牌背。
- 新逻辑把「为某人重摆」也算作庄家的看牌时机：已公开的牌（走水 / 强杀 / 全杀 / 已开牌）保持明牌，
  只有「杀」的盖牌者继续隐藏（`concealed`），与决策界面的信息完全一致。

## 16. v1.3.11 说明弹窗的「简易版」内容

`#rules-simple` 由纯静态 HTML 组成（无 JS 渲染），本次在「基本玩法」后补三块：

| 块 | 内容 | 与详细版的关系 |
|---|---|---|
| 牌大小与花色 | 点数 `A>K>Q>J>10>…>2`；花色 `♠>♥>♣>♦>鬼牌`；红色牌 `♥>♦` 及对子同点比花色的顺序 | 与详细版「一、牌序与花色」「三、两牌组合」同源 |
| 鬼牌 | 大王>小王、必须声明变点、花色最低、双鬼对子小于普通对子、`2+鬼牌` 两种用法 | 与详细版「三、两牌组合 · 鬼牌」一致 |
| （修正）走不信 | 简易版旧文案「转为杀」→「直接明牌比较（2 倍）」 | 与 v1.3.2 起的实际规则一致 |

由于是静态文案，规则数值（点数 / 花色 / 鬼牌）如需调整，`index.html`、`README.md` 第四节、详细版三处要一起改。

## 17. v1.3.12 开牌时机与飘字配方

### 17.1 「杀」的明牌时机

| 阶段 | v1.3.11 | v1.3.12 |
|---|---|---|
| 庄家点「开」 | `revealOnDecision()` 立即 `revealed = true`（提前亮牌） | 先保持牌背 |
| 逐笔结算轮到本人 | 播一次「开 牌」，再 `revealed = true`（等于开了两次） | 播「开 牌」并 `revealed = true`（唯一一次开牌） |
| 「不开」 | `revealBlocked = true`，永不揭示 | 不变 |
| 走水 / 强杀 / 全杀 / 自杀 / 走不信 | 决定即明牌 | 不变 |

```js
function revealOnDecision(x) {
  if (x.revealBlocked) return;                       // 已判不开
  if (x.declared === 'kill' && !x.doubt) {           // 杀（走不信除外）
    if (x.open === 'noopen') x.revealBlocked = true;
    x.revealed = false;                              // 交给 settleAll 的开牌步骤
    return;
  }
  x.revealed = true;                                 // 其余操作决定即明牌
}
```

### 17.2 飘字配方

`playFx` 的结算事件带 `bet`（本局底杯）；`renderFx()`：

```
大字：ev.text.float       -> 「琳达 喝 3 杯」/「阿杰 不喝」/「双方不喝」
小字：label + N 倍底杯     -> 「强杀 · 3 倍底杯（底杯 1 杯）」
      label（1 倍时）      -> 「走杀（底杯 1 杯）」
```

`Format.build().result` 同步在括号里补 `<操作> <N> 倍`，保证「飘字 / 详情行 / 汇总表」三处杯数可互相核对。

## 18. v1.3.13 庄家强杀与玩家属性隐藏

### 18.1 庄家强杀（`x.bankerStrong`）

| 目标 | 入口 | 结算事件 |
|---|---|---|
| 盖牌的「杀」（`declared='kill' && !doubt`） | 庄家决策按钮「强杀 · 3倍」 | `compareEvent(x, 3, '庄强杀')` |
| 「走不信」转成的杀（`doubt=true`，已 `compare`） | 同一按钮（把 2 倍升级为 3 倍） | 同上 |

```js
// reviewDecide(): 允许把已 compare 的走不信升级
var upgrade = action === 'strongkill' && x.decision === 'compare' && x.declared === 'kill' && !x.bankerStrong;
if (x.decision && !upgrade) return;

// 强杀：强制开牌 3 倍；闲家可重新摆牌应战
x.open = 'open'; x.bankerStrong = true; x.decision = 'compare';
```

- **明牌时机**：仍走 v1.3.12 的规则——决策阶段保持牌背，`settleAll()` 里检测 `x.bankerStrong` 播「强 杀」再 `revealed = true`。
- **闲家重摆**：电脑闲家用 `AI.place(..., 'defendStrongKill')` 就地重摆；人类闲家由 `aiResolve()` 弹
  「按现在的牌应战 / 重新摆牌应战」，选重摆则 `await enterHumanRearrange(b.idx, 提示文案)` 挂起流程，确认 / 放弃后继续。
- **电脑庄家**：`bankerStrongWanted(b, x)` 按牌力估概率（水鱼 0.5 / 头对 Q 以上 0.4 / 其他 0.12），
  命中则 `setVsPlacement(b, x.idx, defendStrongKill)` 只针对该闲家换应战牌组（沿用 v1.3.9 的多套牌组）。

### 18.2 玩家不显示六维

`renderMe()` 不再调用 `attachPersonaHover(head)`，`me-head` 也去掉 `has-tip` 类；
`Persona` 属性只参与电脑决策，不再在界面上暴露给玩家。电脑闲家的悬停雷达图保持不变。

## 19. v1.4.0 美食圆润风与酒桌围坐

### 19.1 座位分布算法（`js/ui.js`）

`#opponents` 从 CSS 网格改为 `display:block` 的绝对定位画布，每位闲家由 `.opp-seat`（0×0 定位锚点）
包住原有的 `.opp` 卡片，四步算出座位：

| 步骤 | 函数 | 说明 |
|---|---|---|
| 1 | `seatSpan(n)` | 圆弧张开角度：`min(310, 110 + (n-2)*28)`，2 人 110°、9 人 306° |
| 2 | `arcPoints(a,b,t0,t1,N)` | 椭圆参数方程采样，累计弧长 |
| 3 | `fitScale(...)` | 二分式迭代：按相邻两席实际中心距反解「刚好不叠」的最大缩放 |
| 4 | `layoutSeats()` | 按等弧长取点 → 写 `left/top/transform:scale(k)/z-index` |

```js
// 不重叠判据：任一方向让开即可（矩形 AABB）
var dx = |x1-x2|, dy = |y1-y2|;
var need = Math.max(dx / nw, dy / nh);   // 允许的最大缩放
```

- **等弧长而非等角度**：椭圆上等角度会让两侧座位在垂直方向挤成一列，等弧长保证相邻席位实际距离均匀。
- **按最大卡片反解**：庄家过牌阶段每个座位多出 2~3 个按钮，卡片变高；先测出所有 `.opp` 的最大宽高，
  再迭代求缩放，避免「按第一张卡算、后面几张压在一起」。
- **定位细节**：`transform-origin: 0 0` + `left = cx - w·k/2`，缩放不会偏移中心；`.opp` 本身不带
  transform，`shake` 抖动动画与 `fx-active` 高亮照旧可用。
- **z-index 由纵坐标决定**（`cy*10`），靠前的座位自然压在上面。
- **自适应时机**：`renderOpponents()` 末尾调用一次；`window.resize`（节流 120ms）与 `applyView()`
  （桌面↔移动切换）各再调用一次；手机模式检测到 `display:grid` 时清空内联样式，交回网格。

### 19.2 手机 / 强制移动模式回退

`responsive.css` 的 ≤560px 段把 `.opponents` 改回 `grid`，并让 `.opp-seat { display: contents; }`
把包裹层从布局中抹掉；`.table-round / .seat-me` 隐藏。`tools/build-mobile-css.js` 会把同一段规则
前缀成 `body.force-mobile`，所以宽屏下切「移动」模式也得到同样的双列卡片。

### 19.3 视觉层（`styles.css` §V1.4.0）

- 只覆盖变量与具体选择器，不改任何布局骨架：`:root` 换成奶油/暖木色板（`--ink:#43301f`、
  `--gold:#b57f2c`、`--c-card-1/#fffdf7`…），深色底一律改浅。
- 圆角：顶栏按钮 / 阶段条 `999px`、座位 `22px`、我的面板 `26px`、弹窗 `28px`、扑克牌 `11px`。
- 投影统一为暖棕柔光（`0 10px 24px rgba(148,104,58,.13)`），不再用纯黑。
- 战报侧栏隐藏断点 1080 → **1240px**，小窗口下把宽度让给酒桌。

## 20. v1.5.0 卡通贴纸风的实现方式

纯 CSS 的「贴纸」质感由三件套构成，`styles.css` §V1.5.0 统一使用：

```css
:root {
  --ink-line: #cfa877;   /* 描边：比填充深一档的暖棕 */
  --ink-line-3: #e6cda6; /* 贴纸底边 */
  --sticker: 0 5px 0 var(--ink-line-3), 0 11px 18px rgba(160,118,68,.16);
}
.panel { border: 2px solid var(--ink-line); border-radius: 26px; box-shadow: var(--sticker); }
.panel:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--ink-line-3); }
```

| 要素 | 做法 | 作用 |
|---|---|---|
| 描边 | 2px 暖棕，颜色比填充深一档 | 手绘轮廓，替代 1px 灰边 |
| 底边 | `0 5px 0` 无模糊实心阴影 | 实体贴纸/按键的厚度 |
| 按压 | `:active` 下沉 3px 且底边归零 | 回弹手感 |
| 糖果色 | 危险 `#ffe7e1`、确认 `#e6f7e8`、备选 `#e2f3fb` | 状态靠颜色区分，不再一片奶油白 |
| 文字描边 | 8 方向 `text-shadow` 白边 + 厚投影 | 标题与飘字的贴纸字效果 |
| 气泡 | `.stage::after` 旋转 45° 的小方块 + 双边描边 | 阶段条的对话尾巴 |

> 全部靠渐变 / 圆角 / 阴影实现，没有新增图片或图标字体；`--seat-w`、`fitScale` 等布局量一律不动，
> 所以座位算法、手机回退、结算流程与 v1.4.0 完全一致。

## 21. v1.6.0 插画头像

### 21.1 数据与文件

| 项 | 值 |
|---|---|
| 目录 | `assets/avatars/` |
| 文件 | `ai_01.jpg` … `ai_09.jpg`、`you.jpg`（与 `data/data.js` 的人物 `id` 同名） |
| 规格 | 256×256 方图，头肩居中，总大小约 131 KB |
| 生成 | AI 生成 1920×1920 后裁掉右下角水印区，再压到 256×256（`PIL`），所以仓库里只留小图 |

`js/game.js`：`avatarOf(id)` 拼出路径，建局时写入 `player.avatar`。因为按 id 取图，
同一位「老周」在任何人数、任何一局都是同一张脸。

### 21.2 渲染与兜底

```js
// js/ui.js
function avatarNode(cls, p) {
  var box = el('div', cls);
  if (typeof p.avatar === 'string' && p.avatar.indexOf('assets/') === 0) {
    box.classList.add('has-img');
    var img = document.createElement('img');
    img.src = p.avatar;
    box.appendChild(img);
  } else {
    box.textContent = p.avatar || '🙂';   // 兼容旧数据 / emoji
  }
  return box;
}
```

- 三处复用：座位 `.opp-avatar`、我的面板 `.me-avatar`、自己的座位芯片 `.ms-avatar`。
- CSS 用 `overflow: hidden` + `border-radius: 50%` + `object-fit: cover` 做圆形画框，
  并保留 2px 暖棕描边（贴纸风一致）。图片是方图，`cover` 不会变形。
- 头像尺寸属于「座位内容高度」的一部分，`fitScale()` 每次都会重新量 `.opp` 的最大宽高，
  所以放大头像不会导致座位重叠。

## 22. v1.6.1 桌心美食与结算虚化

### 22.1 桌上夜宵

`tableCenter()` 往 `.table-round` 里放 3 张图（`assets/food/`），位置与尺寸都用**百分比**，
随桌面大小缩放，小桌上不会挤成一团：

| 图 | 位置（left/top） | 宽度 | 旋转 |
|---|---|---|---|
| `skewer.jpg` 烤串 | 16% / 26% | 16% | -7° |
| `beer.jpg` 啤酒 | 84% / 28% | 13% | +6° |
| `snacks.jpg` 花生毛豆 | 50% / 85% | 15% | -2° |

方形底图用 `mask-image: radial-gradient(ellipse 100% 100%, #000 68%, transparent 97%)` 羽化边缘，
看起来像直接摆在桌面上，而不是一块矩形贴片。

配套：`.tr-inner` 改成 100% 宽，`.tr-meta` 限宽 46%，所以**中心文案永远留在中间 46% 的带子里**，
左右两道菜各占约 16%，比例上不会相撞。

### 22.2 飘字时虚化桌心

```js
// js/ui.js renderFx()
var roundEl = document.querySelector('.table-round');
if (roundEl) roundEl.classList.toggle('is-quiet', !!f);   // 有飘字就虚化
```

| 元素 | `is-quiet` 时 |
|---|---|
| `.tr-inner` 局况文案 | `blur(3px)` + `opacity:.18` |
| `.tr-food` 夜宵 | `blur(4px) saturate(.7)` + `opacity:.26` |
| `.table-round::before` | 暖白径向光淡入，给大字垫底 |
| `.fx-box::before` | 常驻柔光，保证「杀！」「XX 喝 N 杯」读得清 |

因为 toggle 放在 `if (!f) return;` 之前，飘字一结束类名就被摘掉，文案恢复清晰。
`onState` 里 `renderOpponents()`（重建桌心）早于 `renderFx()`，所以不会出现类名残留。

## 23. v1.7.0 手机竖屏布局、战报抽屉与 exe 打包

### 23.1 竖屏 App 布局（移动模式）

旧版 `.table-area { grid-template-rows: auto minmax(0,1fr) auto }` 让第二个子元素 `.stage`
吃掉全部剩余高度，变成一个大白框。现改为 flex 列布局（`responsive.css` V1.7.0 块 + 生成到 `mobile.css`）：

```
#screen-game.is-active  height:100dvh
.game-body              flex列, flex:1, z-index:auto
.table-area             flex列, flex:1, overflow:hidden
.opponents              flex:1, overflow-y:auto   ← 弹性占满，人多可滚
.stage                  flex:none                 ← 恢复一条舞台提示
.me-panel               flex:none                 ← 沉底
```

### 23.2 战报抽屉与堆叠上下文陷阱

- 默认 `.side-panel { position:fixed; transform:translateX(105%); visibility:hidden }` 藏在屏外；
  `#screen-game.log-open` 时 `transform:none; visibility:visible`（打开态用 none，避免合成层残留）。
- 把手 `#btn-log`（右缘竖排）、遮罩 `#log-mask`、✕ `#btn-log-close`，Esc 也关闭；桌面模式全部 `display:none`。
- **关键坑**：`.game-body` 基础样式是 `position:relative; z-index:2`，会创建堆叠上下文。
  抽屉的 `z-index:70` 若被困其中，就压不住 `#screen-game` 级的遮罩(65) 与顶栏——表现为抽屉空白、✕ 点不到。
  修复：移动模式 `.game-body { z-index:auto }`。
- **另一个坑**：`build-mobile-css.js` 旧版只跳过以 `/*` 开头的注释行，跨行注释的续行会作为孤立文本
  写入 `mobile.css`，导致紧随其后的规则被 CSS 解析器丢弃（本次 `z-index:auto` 就因此失效过）。
  现已改为完整剥离块注释。**改手机样式只改 `responsive.css` 再重跑脚本**，不要手改 `mobile.css`。

### 23.3 exe 打包（入口 tools/exe-pack/，引擎 tools/launcher/）

| 文件 | 说明 |
|---|---|
| `Launcher.cs` | 桌面版：HttpListener 内嵌服务(8123) + 默认浏览器 + WinForms 控制窗 |
| `MobileLauncher.cs` | 手机版：端口 8124，Edge `--app=url#mobile --window-size=430,932` 独立窗口 |
| `build.ps1` | 调 Windows 自带 `csc.exe`（.NET Framework 4.x），39+ 资源 `/resource` 内嵌、`/win32icon` 图标 |

- 单实例：命名 Mutex（桌面/手机各一个），重复双击只打开页面不抢端口；
  端口直接尝试绑定、失败换空闲端口（最多 8 次），不做"先探测后启动"（有竞态）。
- `#mobile` hash：`ui.js` 初始化 viewMode 时优先识别，手机窗口始终移动布局。
- `build.ps1` 必须保存为 **UTF-8 带 BOM**，否则 PowerShell 5 按 ANSI 读取，中文 exe 名变乱码。

### 23.4 v1.7.1 无窗口与页面心跳

exe 不再有控制窗，主线程 `ManualResetEvent.WaitOne()` 常驻，退出由看门狗触发：

| 端点（exe 返回 204） | 页面侧（`js/ui.js`） | exe 侧 |
|---|---|---|
| `/__hello?id=` | pageshow 登记（含 bfcache 恢复） | `_pages[id]=now` |
| `/__heartbeat?id=` | 每 2 秒一次 | 刷新存活时间 |
| `/__bye?id=` | pagehide（sendBeacon，POST 也接受） | 移除 id |

看门狗每 3 秒检查：90 秒无心跳的 id 清除（容忍后台标签节流）；`_pages` 为空且持续 4 秒 →
`Environment.Exit(0)`（刷新时旧页面 bye、新页面 hello，4 秒宽限避免误退）；
启动 60 秒从未有页面报到也退出（浏览器没能打开时不留幽灵进程）。
页面只在探测到 exe（`/__ping` 返回 204）时启用心跳，普通静态服务器下完全不请求。

### 23.5 v1.7.2 为什么"关掉网页还删不掉 exe"

| 缺陷 | 表现 | 修法 |
|---|---|---|
| 探测请求被登记成页面 | 页面启动时探测 `/__heartbeat`（无 id），`TrackPage` 把 id 兜底成 `"?"` 登记；这个"幽灵页"永远不发 bye，关网页后 `_pages` 仍非空 → 必须等 90 秒超时才退 | 探测改走 `/__ping`（只回 204 不登记）；心跳无 id 一律不登记 |
| `Environment.Exit` 跳过 finally | 看门狗退出时不执行 `Main` 的 `finally`，端口文件残留，下次可能打开死地址 | 退出前显式 `File.Delete(PortFile)` |
| 第二个实例不校验端口 | 直接打开陈旧地址 | 先 `/__ping` 探测（最多 3 秒），失败即清文件 |
| Edge 启动失败静默 | 手机窗口不出现也不报错 | 等 1.5 秒读退出码，非 0 回退默认浏览器 |
| 强杀场景只能等超时 | 浏览器崩溃/被结束 → 等 90 秒 | 快速通道：心跳停 12 秒且 `EstablishedClients()==0` 立即退出 |

`EstablishedClients()` 用 `IPGlobalProperties.GetActiveTcpConnections()` 统计本端口上 Established 的连接数；
读不到时返回 -1，不参与退出判断（避免误杀）。
页面侧另有 `beforeunload` + `pagehide` 双保险发 bye、`visibilitychange` 回前台补心跳，防止后台节流误判。

## 24. v1.7.3 游玩界面的自适应与排布规范

### 24.1 三档排布策略（牌面可读优先）

`layoutSeats()` 不再"能缩就缩"，而是按顺序退化，**保证牌面不低于可读尺寸**：

| 档位 | 触发条件 | 表现 |
|---|---|---|
| 椭圆围坐 | 缩放 k ≥ 0.82 | 座位沿椭圆弧排布（原效果），整体按 k 缩放 |
| 紧凑 `.dense` | k < 0.82 | 只收内边距/次要信息，牌面尺寸基本不变，重算 k |
| 整齐 `.grid-mode` | 收紧后 k 仍 < 0.82 | 座位按原尺寸 flex 换行排列，酒桌 `order:999` 移到下方居中 |

关键常量：`MIN_SEAT_SCALE = 0.82`（`js/ui.js`）。改这个值等于改"宁可换排布也不缩字"的阈值。

### 24.2 尺寸全部走 CSS 变量 + clamp

| 变量 / 属性 | 值 | 作用 |
|---|---|---|
| `--seat-w` | `clamp(178px, 15vw, 234px)` | 对手面板宽（1024 宽 ≈178，1920 宽 ≈234） |
| `--seat-card` | `clamp(36px, 3.1vw, 46px)` | 明牌宽；字号 `calc(var(--seat-card) * .34)` 等比 |
| `.table-round` | `min(46%, clamp(340px, 30vw, 660px))` | 桌子随视口放大，但给座位让位 |
| `.opponents` | `min-height: clamp(240px, 42vh, 500px)` | 矮窗口不再被 `minmax(320px,1fr)` 强撑 |

移动端（≤560）另一套：列宽 `minmax(min(44vw,168px),1fr)`、牌 `clamp(30px,8.4vw,38px)`，
用 `.opponents .opp .card.sm`（权重高于桌面规则）覆盖；改完必须重跑 `node tools/build-mobile-css.js`。

### 24.3 版本与发布

- 备份：`versions/<大版本>/<版本号>/`（v1.7.3 起），`versions/v1/` 汇总全部 v1.x。
- 发布包：`tools/github-pack/build-github.js` 生成 `release/<版本>/`，白名单包含运行时目录，
  黑名单排除 `versions/`、`release/`、`*.exe`、日志缓存；附带 `.gitignore` 与 `MANIFEST.txt`。

## 25. v1.7.4 走水的可见性状态机

走水不再"牌直接亮出来"，而是四步：**盖着 → 庄家看 → 庄家决定 → 明牌**。

| 阶段 | 闲家可见性 | 庄家可见性 | 状态位 |
|---|---|---|---|
| 宣布走水 | 盖牌（背面） | 盖牌（还没轮到他看） | `declared=flee`、`revealed=false`、`peekable=true` |
| 庄家决策 | 仍然盖牌 | **能看**（`bankerWatching`） | 同上 + `phase=review` |
| 庄家决定后 | 明牌 | 明牌 | `revealed=true`、`peekable=false`、`decision=let/block` |

### 25.1 可见性判据（`js/ui.js`）

```js
var bankerWatching = human.isBanker &&
  (G.phase === 'review' || (G.phase === 'arrange' && G.rearrangeFor != null));
var visible = p.revealed || (bankerWatching && p.declared !== 'kill');
var peeking = !p.revealed && p.declared === 'flee' && bankerWatching;
```

- `p.revealed` 是所有视角的总开关：一旦明牌，谁都能看。
- `bankerWatching` 只对"人类庄家"成立，所以闲家视角永远看不到别人的走水牌。
- `p.declared !== 'kill'` 保留原有规则：**杀连庄家也不给看**，庄家只能盲选开 / 不开。

### 25.2 明牌时机（`js/game.js` `revealOnDecision`）

- 走水 / 强杀 / 全杀 / 自杀 / 走不信：庄家一决定就 `revealed = true`。
- 「杀」：保持盖牌，等到逐笔结算本人时由开牌动画揭开；「不开」则永远不揭示。
- 决定时统一 `peekable = false`，避免决定后还能"回看"造成状态歧义——联机时这一点很关键。

### 25.3 联机预留

后续做联动时，只需把 `peekable` 与 `revealed` 当作服务端下发的可见性字段：
客户端渲染统一走上面的判据，不必再各自判断"这手牌该不该给谁看"。

## 26. v1.7.5 四种宣布的可见性与结算状态机（定稿）

这是"谁能看牌、什么时候明牌"的唯一事实来源。联机时 `revealed` / `revealBlocked` / `peekable` 由服务端下发。

### 26.1 走水（flee）

| 步骤 | 闲家视角 | 庄家视角 | 其他闲家 | 状态位 |
|---|---|---|---|---|
| 宣布走水 | 盖牌 | 盖牌 | 盖牌 | `declared=flee` `revealed=false` `peekable=true` |
| 庄家决策 | 盖牌 | **可看** | 盖牌 | `phase=review` |
| 庄家「走 · 同意」 | 明牌 | 明牌 | 明牌 | `decision=let`（0×，双方不喝） |
| 庄家「走杀」 | 明牌 | 明牌 | 明牌 | `decision=block`（1×） |
| 闲家反悔「走不信」 | 明牌比较 | 明牌比较 | 明牌比较 | `declared=kill` `doubt=true` `revealed=true`（2×） |

要点：**走不信只在"庄家同意走水"之后可选**，且一旦转杀就立刻明牌（`revealOnDecision` 对 `doubt` 直接置 `revealed=true`）。

### 26.2 杀（kill）

| 庄家决定 | 结果 | 状态位 |
|---|---|---|
| 不开 | 庄家喝 1×，闲家**一直盖牌到下一局** | `revealBlocked=true` `revealed=false` |
| 开牌接受 | 明牌比较 2× | `open=open` `revealed=true` |
| 强杀 | **按下即双方明牌**，3×；闲家看着庄家牌况**重新摆位** | `bankerStrong=true` `revealed=true`（庄家同步 `revealed`） |

`revealBlocked` 与 `peekable` 都在 `newRound` 时重置，所以「不开」的牌不会泄漏到下一局。

### 26.3 全杀（allkill）＝同强杀逻辑

- 庄家明牌，对**所有尚未结算**的闲家逐个 3× 比较。
- **一按下就双方明牌**（庄家与所有闲家立刻公开），随后每个闲家再决定是否重新摆位：电脑按 `defendStrongKill` 自动换牌，人类弹「按现在的牌应战 / 重新摆牌应战」。
- 走水但还没被裁决的闲家同样会被全杀覆盖（走水不再提供保护）。

### 26.4 可见性判据

```js
var bankerWatching = human.isBanker &&
  (G.phase === 'review' || (G.phase === 'arrange' && G.rearrangeFor != null));
var visible = p.revealed || (bankerWatching && p.declared !== 'kill');
var peeking = !p.revealed && p.declared === 'flee' && bankerWatching;
```

- `revealed` 是总开关；`peekable` 只表示"庄家此刻有权看这手走水牌"。
- `declared !== 'kill'`：**杀连庄家也不给看**，庄家只能盲选开 / 不开 / 强杀。

## 27. v1.7.6 强杀 / 全杀：先明牌，再重摆位

旧实现是"先盲选重摆 → 结算才开牌"。v1.7.6 反过来：

```
庄家按【强杀 / 全杀】
  ├─ G.banker.revealed = true      // 庄家立刻亮牌
  ├─ x.decision = compare/allkill
  ├─ revealOnDecision(x) → revealed = true   // 闲家立刻亮牌
  └─ 再问闲家：按现牌应战 / 重新摆位（此时能看到庄家的牌）
```

- `revealOnDecision()` 的前两个分支：`bankerStrong || decision === "allkill"` → 直接 `revealed = true` 后返回。
- 四条入口都要遵守这个顺序：`reviewDecide("strongkill")`、电脑庄家强杀、`allKill()`、电脑庄家全杀。
- 重摆位走 `enterHumanRearrange()`（人类）或 `AI.place(cards, contextFor("player","defendStrongKill"))`（电脑），
  重摆后 `refreshCombos()` 刷新牌组，结算仍按 3 倍取对应牌组比较。

## 28. v1.7.7 对手面板的酒量信息与玩家面板精简

### 28.1 三档面板里的酒量

| 面板状态 | `.opp-nums` 表现 |
|---|---|
| 常规（≤6 人） | 两行：「酒量 X / Y」+「已喝 N」 |
| `.dense`（≥7 人） | **一行**「酒量 X / Y」，字号 9px，「已喝」隐藏 |
| 手机网格 | 由 `responsive.css` 的 ≤560 规则控制 |

> 教训：紧凑模式只能"减信息"，不能"减到看不懂"。进度条必须配数值，否则无法判断剩余酒量。

### 28.2 玩家面板只留必要信息

- `renderMe()` 不再渲染 `statusRow(p)`（临时状态图标 + 剩余回合）。
- 玩家仍能从自己的手牌、酒量条、`me-flag`（头尾已锁定）判断局势；
  临时状态属于"对手情报"，放在对手面板与悬停详情里更合理。

## 29. v1.7.8 结算事件的牌面载荷

结算弹窗不再用文字描述点数，而是直接摆牌。为此结算事件必须自带牌面。

### 29.1 事件字段

| 字段 | 含义 |
|---|---|
| `bSlots` / `xSlots` | 庄家 / 闲家 实际参与比较的摆法 `{head:[c0,c1], tail:[c2,c3]}` |
| `bJoker` / `xJoker` | 鬼牌当作几点的映射，用于牌面角标 `=N` |
| `reveal` | `false` 表示没开牌（杀·不开 / 走水放走），UI 画两张背面 |

**取牌规则**：优先用 `p.vs[oppIdx].slots`（针对该对手单独换过的应战牌组），否则用 `p.slots`。
这样"结算里看到的牌"和"实际比过的牌"一定一致。

### 29.2 渲染结构

```
头 [庄家两张 + 点数]  VS  [闲家两张 + 点数]  闲家胜
尾 [庄家两张 + 点数]  VS  [闲家两张 + 点数]  庄家胜
```

- 小牌：`.rr-pair .card` 21×29px，点数 10px、花色 9px。
- 分组：`.rr-grp.bank`（暖橙）/ `.rr-grp.idle`（浅蓝）/ `.rr-grp.hid`（灰，盖牌）。
- 不开时：`[头][庄家牌] 点数 [盖牌][背面×2] 未开牌`。
- 旧文字分支（`Format.build`）仍保留，事件缺少牌面时自动回退，不会白屏。

## 30. v1.7.9 工具代码文件夹

`tools/` 下按用途分两个独立子目录，各自一个入口脚本 + 一个双击 `.bat`。

```
tools/
├── exe-pack/                 ① 打包 exe
│   ├── build-exe.ps1           读 index.html 版本 → 调 launcher/build.ps1 → 校验产物
│   └── 双击-打包EXE.bat
├── github-pack/              ② 生成 GitHub 上传文件夹
│   ├── build-github.js         白名单拷包 + .gitignore + MANIFEST
│   └── 双击-生成GitHub上传包.bat
├── launcher/                 编译引擎与 C# 启动器源码（被 exe-pack 调用）
├── build-data.js             离线重建得分表
└── build-mobile-css.js       由 responsive.css 生成 mobile.css
```

### 30.1 职责边界

| 工具 | 输入 | 输出 | 不做什么 |
|---|---|---|---|
| `exe-pack` | 根目录当前源码 + 版本号 | 根目录两个 exe | 不建快照、不改版本号 |
| `github-pack` | 根目录当前源码 + 版本号 | `release/<版本>/` | 不回写源码、不带 versions/ |

### 30.2 两个坑

1. **PowerShell 脚本必须 UTF-8 带 BOM**：PowerShell 5 无 BOM 时按 ANSI 解码，中文注释会变成乱码并导致语法错误。
2. **exe 不再内嵌 `tools/`**：开发脚本对运行时无用，去掉后内嵌资源从 42 降到 39，exe 略小。
   页面里没有任何 `tools/` 引用，所以不影响运行。

## 31. v1.7.10 比牌判定：挑起方必须头尾都不输

### 31.1 问题与根因

v1.7.9 及以前，`compareEvent` 只约束闲家：

```js
var xWins = hc > 0 && tc > 0;   // 闲家必须两头全胜，否则庄家赢
```

这条对称性缺失让**庄家赢一段就算赢**——庄家宣布强杀 / 全杀 / 走杀时没有任何额外风险，
「一胜一负」也一律判庄家胜。玩家摆出 9 点 / 4 点对庄家 8 点 / 7 点（头赢尾输）仍被判喝酒，
就是这个原因。

### 31.2 新判定

```js
var xSweep = hc > 0 && tc > 0;     // 闲家两头全胜
var bSweep = hc <= 0 && tc <= 0;   // 庄家两头都不输（同牌面仍算庄家胜）
var xWins = (who === 'b') ? !bSweep : xSweep;
```

`who` 表示**谁挑起这次比较**，由 `buildEvent` 在构造事件时给出：

| 事件 label | 触发条件 | who | 倍率 |
|---|---|---|---|
| 全杀 | `x.decision === 'allkill'` | `b` | 3 |
| 庄强杀 | `x.bankerStrong` | `b` | 3 |
| 走杀 | `x.declared === 'flee'` 且庄家不放走 | `b` | 1 |
| 杀 | 闲家 `declared = kill` 且庄家开牌 | `x` | 2 |
| 走不信 | `x.doubt` 转比较 | `x` | 2 |
| 强杀（闲家） | `x.declared = strongkill` | `x` | 3 |

### 31.3 边界

1. **同牌面**：某段打平返回 `0`，`bSweep` 用 `<= 0` 判断，所以打平不算庄家输，符合「同牌面庄家胜」。
2. **00 杀水鱼**：在判定之后覆盖，无条件优先，不受 `who` 影响。
3. **闲家挑起不变**：`杀 / 强杀 / 走不信` 仍要求两头全胜，否则闲家喝——本版只给庄家的主动动作加了门槛。
4. **AI 无需改**：`Decision.allKill` 用 `S >= 0.55` 的整手强度门槛，`bankerFlee` 也用「两头都大」判断，
   与新手势方向一致；新规则只是让 AI 的全杀/强杀风险变大，符合设计意图。

### 31.4 教训

「谁赢」的判定必须把**主动权**作为输入，不能只按角色固定偏向。
旧写法把「庄家优势」硬编码进比较式，规则一改（庄家主动杀要两头全胜）就没有落点了。

## 32. v1.7.11 界面缩放：用「版心 + transform」解决窄窗口堆叠

### 32.1 问题

`.opponents` 里的座位是**绝对定位**在椭圆酒桌四周的（`layoutSeats()` 用等弧长算法算坐标），
它的输入是容器的**实际像素尺寸** `host.clientWidth / clientHeight`。
容器随窗口变窄后，椭圆曲线变短、可用面积变少，`fitScale()` 再努力也只能把座位缩到
`MIN_SEAT_SCALE = 0.82`，还不够就降级为 `.dense` / `.grid-mode`。
在 1024 宽、9 人局这种「差一点」的尺寸下，座位仍会互相压住，顶栏也会被挤成两三行。

### 32.2 方案：布局空间固定，视觉整体缩放

不再让布局去适应窗口，而是**反过来**：给桌面布局一个固定的「版心」1280×800，
窗口比它小就把整个 `#app` 用 `transform: scale()` 缩小。

```js
function zoomFit() {                        // 自适应比例
  var z = Math.min(window.innerWidth / 1280, window.innerHeight / 800);
  return Math.max(0.55, Math.min(1.6, Math.round(z * 100) / 100));
}

function applyZoom() {
  var z = zoomCurrent(), app = $('app');
  app.style.transformOrigin = '0 0';
  app.style.transform = z === 1 ? '' : 'scale(' + z + ')';
  app.style.width  = z === 1 ? '' : (100 / z) + '%';   // 关键补偿
  app.style.height = z === 1 ? '' : (100 / z) + '%';
  document.body.classList.toggle('is-zoomed', z !== 1);
  layoutSeats();
}
```

三个要点：

1. **宽高必须同时放大到 `100% / z`**。`transform` 不参与布局，若保持 `width:100%`，
   缩放后只占窗口的 `z` 比例，右侧/下方会留黑边；放大到 `100%/z` 再乘 `z` 才正好铺满。
2. **`transform-origin: 0 0`**：不留负边距，缩放后左上角对齐窗口。
3. **锁滚动**：`#app` 布局尺寸已经超过窗口，`body.is-zoomed { overflow: hidden !important }`
   压掉 `body.force-desktop` 的 `overflow-x: auto`，否则会出现横向滚动条。

缩放之后，`host.clientWidth` 恒为 1280（`100%/z` 的百分比宽度 × 窗口宽 = 1280），
`layoutSeats()` 拿到的永远是设计尺寸，座位自然不再叠。

### 32.3 与既有响应式的关系

| 层 | 作用 | 缩放后 |
|---|---|---|
| `@media` 断点（真实窗口宽） | 隐藏战报、缩牌面等 | 仍按真实窗口判定（1024 时会隐藏战报，属预期） |
| `clamp(…vw…)` 变量 | 座位宽 / 牌面随视口微调 | `vw` 取真实视口，变小只会让座位更小，不会更挤 |
| `layoutSeats()` | 椭圆围坐 | 输入恒为 1280 版心，稳定 |
| 移动模式 | `force-mobile` + `mobile.css` 网格 | `zoomCurrent()` 返回 1，不叠加缩放 |

### 32.4 边界与坑

1. **`position: fixed` 的子元素**：`#app` 有 `transform` 后会成为它们的包含块。
   由于 `#app` 缩放后正好铺满窗口，弹窗遮罩、战报抽屉、`log-fab` 的定位保持不变。
2. **`getBoundingClientRect` 返回的是缩放后的设备像素**：结算酒杯动画用它算相对位置时，
   必须除以当前缩放：`(ar.left - lr.left) / ZOOM.applied`，否则杯子会偏移到 `z` 倍位置。
3. **容器尺寸变化不会触发 window.resize**：顶栏换行、字体加载、抽屉展开都会改变
   `.opponents` 尺寸，所以补了 `ResizeObserver`，并用「尺寸变化 < 2px 就跳过」防抖，
   避免与 `layoutSeats()` 内部加 `.dense` / `.grid-mode` 形成反复触发。
4. **手动档位是「绝对比例」**：100% 就是 1:1（等于旧行为，窄窗口仍会挤），
   自适应才是防堆叠的推荐值；用户想放大看细节时可以主动切到 100%。


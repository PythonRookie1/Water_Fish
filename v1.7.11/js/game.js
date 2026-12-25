/* ============================================================
 *  水鱼 · 游戏主流程 / 状态机
 * ============================================================ */
(function (global) {
  'use strict';

  var Deck = global.Deck;
  var AI = global.AI;

  // V1.6.0：头像改为 Q 版插画，按人物 id 取图（assets/avatars/*.jpg）
  function avatarOf(id) { return 'assets/avatars/' + id + '.jpg'; }

  var G = null;
  var listeners = [];
  var promptResolver = null;
  var arrangeWaiter = null;   // 人类「重摆应战」时挂起的流程（确认/放弃后恢复）

  function notify(event) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](G, event || 'update'); } catch (e) { console.error(e); }
    }
  }

  function sleep(ms) {
    // 快速结算模式：所有流程停顿归零，一局直接出最终结果
    var t = (G && G.fast) ? 0 : ms;
    return new Promise(function (r) { setTimeout(r, t); });
  }

  function rnd(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function log(text, type) {
    if (!G) return;
    G.log.push({ text: text, type: type || 'info', round: G.round });
    if (G.log.length > 300) G.log.shift();
  }

  /* ---------------- 动画（纯表现层，不影响任何结算结果） ---------------- */
  var animPref = { skip: false, speed: 1 };
  var fastPref = false;   // 快速结算：跳过动画与停顿，直接出最终结果

  // 操作动画文案：盖牌 / 求饶 / 认输 / 强杀
  var ACTION_FX = {
    surrender: { text: '认 输', sub: '闲家牌盖下，直接喝 1× 底杯', tone: 'calm' },
    flee: { text: '求 饶', sub: '闲家牌盖下，等庄家发落', tone: 'calm' },
    kill: { text: '杀！', sub: '牌已盖下，等庄家决定开不开', tone: 'danger' },
    strongkill: { text: '强 杀', sub: '庄家可重新摆牌，随后强制开牌', tone: 'strong' }
  };

  function setAnim(patch) {
    if (!G) return;
    if (patch && typeof patch.skip === 'boolean') G.anim.skip = patch.skip;
    if (patch && typeof patch.speed === 'number') G.anim.speed = patch.speed;
    animPref = { skip: G.anim.skip, speed: G.anim.speed };
    notify('anim');
  }

  /* 快速结算开关：开 = 不播动画、不留停顿，摆牌与宣布后直接出最终结果 */
  function setFast(on) {
    fastPref = !!on;
    if (G) { G.fast = fastPref; notify('fast'); }
  }

  // 播放一段动画：跳过开关打开时立即返回，不影响流程
  function playFx(evt) {
    if (!G || !evt || G.anim.skip || G.fast) return Promise.resolve();
    var myG = G;
    var dur = (evt.dur || 700) / (G.anim.speed || 1);
    G.fx = evt;
    notify('fx');
    return sleep(dur).then(function () {
      if (G && G === myG && G.fx === evt) { G.fx = null; notify('fx-end'); }
    });
  }

  function playActionFx(x) {
    if (!x || x.actFx) return Promise.resolve();
    x.actFx = true;
    var f = ACTION_FX[x.declared];
    if (!f) return Promise.resolve();
    return playFx({
      kind: 'action', xIdx: x.idx, actor: x.name,
      text: f.text, sub: x.name + ' · ' + f.sub, tone: f.tone,
      dur: f.tone === 'strong' ? 900 : 720
    });
  }

  /* ---------------- 初始化 ---------------- */
  // 酒量范围默认值（开局可在设置界面调整）
  var HP_DEFAULT = { xsMin: 15, xsMax: 40, bkMin: 40, bkMax: 65 };

  function hpRange(cfg) {
    var r = (cfg && cfg.hp) || {};
    function clampPair(lo, hi, dLo, dHi) {
      lo = Math.round(Number(lo)); hi = Math.round(Number(hi));
      if (!isFinite(lo) || lo < 5) lo = dLo;
      if (!isFinite(hi) || hi > 100) hi = dHi;
      if (lo >= hi) { lo = dLo; hi = dHi; }        // 非法（下限 >= 上限）回退默认
      return [lo, hi];
    }
    var xs = clampPair(r.xsMin, r.xsMax, HP_DEFAULT.xsMin, HP_DEFAULT.xsMax);
    var bk = clampPair(r.bkMin, r.bkMax, HP_DEFAULT.bkMin, HP_DEFAULT.bkMax);
    return { xsMin: xs[0], xsMax: xs[1], bkMin: bk[0], bkMax: bk[1] };
  }

  function start(cfg) {
    var players = [];
    var pool = Persona.roster();
    Deck.shuffle(pool);
    var HR = hpRange(cfg);   // 本局酒量范围（开局可配置）

    var human = {
      idx: 0,
      id: 'you',
      name: '你',
      avatar: avatarOf('you'),
      persona: 'balanced',
      isHuman: true,
      isBanker: !!cfg.humanIsBanker,
      hpMax: cfg.humanIsBanker ? rnd(HR.bkMin, HR.bkMax) : rnd(HR.xsMin, HR.xsMax),
      hp: 0,                 // 初始酒量 = 酒量上限，建局后统一赋值
      out: false,
      cards: [],
      reserve: [],
      slots: { head: [null, null], tail: [null, null] },
      jokerAs: {},
      combos: null,
      vs: {},                // 按对手单独保存的应战牌组（庄家牌组 A/B/C）
      valid: false,
      declared: null,
      decision: null,
      revealed: false,
      revealBlocked: false,
      open: null,
      actFx: false,
      confirmed: false
    };
    Persona.attach(human, Persona.humanEntry());
    players.push(human);

    for (var i = 1; i < cfg.playerCount; i++) {
      var r = pool[(i - 1) % pool.length];
      var isBanker = (!cfg.humanIsBanker && i === 1);
      var ai = {
        idx: i,
        id: r.id,
        name: r.name,
        avatar: avatarOf(r.id),
        isHuman: false,
        isBanker: isBanker,
        hpMax: 0,
        hp: 0,
        out: false,
        cards: [],
        reserve: [],
        slots: { head: [null, null], tail: [null, null] },
        jokerAs: {},
        combos: null,
        vs: {},
        valid: false,
        declared: null,
        decision: null,
        revealed: false,
        confirmed: false
      };
      Persona.attach(ai, r);
      players.push(ai);
    }

    // 酒量上限：闲家默认 15~40 杯，庄家默认 40~65 杯（可在开局设置中调整）；初始酒量 = 上限
    players.forEach(function (p) {
      if (!p.isHuman) p.hpMax = p.isBanker ? rnd(HR.bkMin, HR.bkMax) : rnd(HR.xsMin, HR.xsMax);
      p.hp = p.hpMax;
    });

    var bankerIdx = 0;
    for (var k = 0; k < players.length; k++) if (players[k].isBanker) bankerIdx = k;

    G = {
      token: Date.now() + Math.random(),
      seed: Math.floor(Math.random() * 1e9),   // 决策可复现种子
      cfg: cfg,
      hpRange: HR,
      bet: 1,
      round: 0,
      shoe: [],
      shoeTotal: 0,
      players: players,
      bankerIdx: bankerIdx,
      banker: players[bankerIdx],
      human: players[0],
      phase: 'idle',
      log: [],
      results: null,
      allKill: false,
      rearranging: false,
      rearrangeFor: null,     // 正在为哪个对手重摆（null = 普通摆牌）
      gameOver: null,
      prompt: null,
      anim: { skip: animPref.skip, speed: animPref.speed },
      fast: fastPref,
      fx: null,
      lastSettle: null,
      settling: false
    };

    players.forEach(function (p) { p._gameSeed = G.seed; p._round = 0; });
    newShoe();
    log('开局：' + cfg.playerCount + ' 人，' + cfg.decks + ' 套牌，你' + (cfg.humanIsBanker ? '坐庄' : '做闲家'), 'sys');
    notify('start');
  }

  function newShoe() {
    G.shoe = Deck.shuffle(Deck.build(G.cfg.decks));
    G.shoeTotal = G.shoe.length;
  }

  /* ---------------- 工具 ---------------- */
  function activeXs() {
    return G.players.filter(function (p) { return !p.out && !p.isBanker; });
  }

  /* 由槽位 + 鬼牌变点算出头/尾组合（不写回玩家，供「牌组 A/B/C」复用） */
  function combosFrom(slots, jokerAs) {
    if (!slots || !slots.head[0] || !slots.head[1] || !slots.tail[0] || !slots.tail[1]) return null;
    var hc = Deck.makeCombo(
      Deck.effective(slots.head[0], jokerAs[slots.head[0].id]),
      Deck.effective(slots.head[1], jokerAs[slots.head[1].id])
    );
    var tc = Deck.makeCombo(
      Deck.effective(slots.tail[0], jokerAs[slots.tail[0].id]),
      Deck.effective(slots.tail[1], jokerAs[slots.tail[1].id])
    );
    return { head: hc, tail: tc };
  }

  function refreshCombos(p) {
    p.combos = combosFrom(p.slots, p.jokerAs);
    p.valid = !!(p.combos && p.combos.head.power >= p.combos.tail.power);
  }

  /* 对阵某个对手时实际用的牌组：有单独应战牌组就用它，否则用主牌组 */
  function combosFor(p, oppIdx) {
    if (!p) return null;
    if (p.vs && oppIdx != null && p.vs[oppIdx] && p.vs[oppIdx].combos) return p.vs[oppIdx].combos;
    return p.combos;
  }

  function copyRanks(src) {
    var out = {};
    for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    return out;
  }

  function cloneSlots(s) {
    return { head: [s.head[0], s.head[1]], tail: [s.tail[0], s.tail[1]] };
  }

  /* 把一套摆法单独存为「针对某对手的应战牌组」，不动主牌组 */
  function setVsPlacement(p, oppIdx, best) {
    if (!p.vs) p.vs = {};
    var jokerAs = {};
    best.head.forEach(function (s) { if (s.jokerRank) jokerAs[s.card.id] = s.jokerRank; });
    best.tail.forEach(function (s) { if (s.jokerRank) jokerAs[s.card.id] = s.jokerRank; });
    var slots = { head: [best.head[0].card, best.head[1].card], tail: [best.tail[0].card, best.tail[1].card] };
    p.vs[oppIdx] = { slots: slots, jokerAs: jokerAs, combos: combosFrom(slots, jokerAs) };
    return p.vs[oppIdx];
  }

  /* 把场景化摆牌结果写入玩家（含鬼牌指定点数） */
  function applyPlacement(p, best) {
    p.slots.head = [best.head[0].card, best.head[1].card];
    p.slots.tail = [best.tail[0].card, best.tail[1].card];
    p.jokerAs = {};
    best.head.forEach(function (s) { if (s.jokerRank) p.jokerAs[s.card.id] = s.jokerRank; });
    best.tail.forEach(function (s) { if (s.jokerRank) p.jokerAs[s.card.id] = s.jokerRank; });
    if (best.metrics) p.placeMetrics = best.metrics;
    if (best.policy) p.placePolicy = best.policy;
    return best;
  }

  /* 庄家历史统计：Hd（强杀率）/ Hw（放走率）供走不信公式使用 */
  function bankerHist(b) {
    if (!b.hist) b.hist = { rounds: 0, strongKills: 0, fleeFaced: 0, lets: 0 };
    return b.hist;
  }
  function noteFaced(b, x) {
    var h = bankerHist(b);
    h.rounds++;
    if (x.declared === 'strongkill') h.strongKills++;
    if (x.declared === 'flee') h.fleeFaced++;
  }

  function isWaterFish(c) {
    return !!(c && c.head.type === 'pair' && c.tail.type === 'pair');
  }
  function isDoubleZero(c) {
    return !!(c && c.head.type === 'nonpair' && c.tail.type === 'nonpair'
      && c.head.value === 0 && c.tail.value === 0);
  }

  // 喝酒：酒量 = max(0, 当前酒量 - 喝酒量)，酒量到 0 退场
  function drink(p, cups) {
    if (p.out) return;
    p.hp = Math.max(0, Math.round((p.hp - cups) * 10) / 10);
    Status.checkHp(p);              // 酒量阈值触发临时状态
    if (p.hp <= 0) {
      p.out = true;
      log('💀【' + p.name + '】酒量见底，退场！', 'danger');
    }
  }

  /* ---------------- 发牌 ---------------- */
  function deal() {
    if (!G || G.phase !== 'idle') return;
    Status.tick(G.players);        // 每回合开始统一结算状态持续回合
    G.round++;
    G.players.forEach(function (p) { p._round = G.round; });
    G.allKill = false;
    G.results = null;
    G.rearranging = false;
    G.rearrangeFor = null;
    G.settling = false;
    G.fx = null;
    G.lastSettle = null;

    var alive = G.players.filter(function (p) { return !p.out; });
    var need = alive.length * 4;
    if (G.shoe.length < need) {
      newShoe();
      log('牌堆剩余不足 ' + need + ' 张，重新洗牌开新牌堆', 'sys');
    }

    G.players.forEach(function (p) {
      p.declared = null;
      p.decision = null;
      p.open = null;
      p.doubt = false;
      p.doubtLabel = null;
      p.bankerStrong = false;
      p.actFx = false;
      p.revealed = false;
      p.revealBlocked = false;
      p.peekable = false;
      p.confirmed = false;
      p.skipped = false;
      p._mainSlots = null;
      p._mainJokerAs = null;
      p.combos = null;
      p.vs = {};
      p.valid = false;
      p.jokerAs = {};
      p.slots = { head: [null, null], tail: [null, null] };
      p.reserve = [];
      p.cards = [];
    });

    // 发牌顺序：庄家 → 闲家 1 → 闲家 2 …… 逐张循环发满 4 张
    var order = [G.banker].concat(activeXs());
    for (var r = 0; r < 4; r++) {
      for (var oi = 0; oi < order.length; oi++) {
        var dp = order[oi];
        var c = G.shoe.pop();
        if (!c) break;
        dp.cards.push(c);
      }
    }
    order.forEach(function (p) { p.reserve = p.cards.slice(); });

    G.phase = 'arrange';

    // 电脑玩家：先按手牌决定操作，再按该操作的场景策略摆牌（不能用一套摆法评估所有动作）
    G.players.forEach(function (p) {
      if (p.out || p.isHuman) return;
      if (!p.isBanker) p.declared = AI.declare(p);
      var ctx = Placement.contextFor(p.isBanker ? 'banker' : 'player',
        p.isBanker ? 'normal' : (p.declared || 'normal'),
        { wBelieve: p.isBanker ? 0 : Decision.walkBelieveParams(p).finalP });
      var best = AI.place(p.cards, ctx);
      applyPlacement(p, best);
      p.reserve = [];
      refreshCombos(p);
      p.confirmed = true;
      p.placeCtx = ctx;
    });

    log('—— 第 ' + G.round + ' 局 · 发牌 ——', 'round');
    notify('deal');
  }

  /* ---------------- 人类摆牌 ---------------- */
  function findCard(p, cardId) {
    for (var i = 0; i < p.reserve.length; i++) {
      if (p.reserve[i].id === cardId) return { type: 'reserve', idx: i };
    }
    var parts = ['head', 'tail'];
    for (var pi = 0; pi < parts.length; pi++) {
      for (var k = 0; k < 2; k++) {
        var c = p.slots[parts[pi]][k];
        if (c && c.id === cardId) return { type: 'slot', part: parts[pi], pos: k };
      }
    }
    return null;
  }

  // 槽位里的鬼牌若还没有指定点数，按搭档给个默认值
  function ensureJokerRanks(p) {
    ['head', 'tail'].forEach(function (part) {
      var pair = p.slots[part];
      for (var i = 0; i < 2; i++) {
        var card = pair[i];
        if (card && card.kind === 'joker' && !p.jokerAs[card.id]) {
          p.jokerAs[card.id] = Deck.defaultJokerRank(card, pair[i === 0 ? 1 : 0]);
        }
      }
    });
  }

  /**
   * 移动牌：part 为 null 表示放回手牌
   * 支持 手牌→槽位、槽位→手牌、槽位↔槽位（互换）
   */
  function moveCard(cardId, part, pos) {
    if (!G || G.phase !== 'arrange') return;
    var p = G.human;
    var from = findCard(p, cardId);
    if (!from) return;

    if (part === null) {
      if (from.type === 'reserve') return;
      var back = p.slots[from.part][from.pos];
      p.slots[from.part][from.pos] = null;
      delete p.jokerAs[back.id];
      p.reserve.push(back);
    } else {
      if (from.type === 'slot' && from.part === part && from.pos === pos) return;
      var moving = from.type === 'reserve' ? p.reserve[from.idx] : p.slots[from.part][from.pos];
      var occupant = p.slots[part][pos];

      if (from.type === 'reserve') {
        p.reserve.splice(from.idx, 1);
      } else {
        p.slots[from.part][from.pos] = null;
        delete p.jokerAs[moving.id];
      }

      p.slots[part][pos] = moving;

      if (occupant && occupant !== moving) {
        if (from.type === 'reserve') p.reserve.push(occupant);
        else p.slots[from.part][from.pos] = occupant;
      }
      ensureJokerRanks(p);
    }
    refreshCombos(p);
    notify('place');
  }

  // 点击手牌：放进第一个空槽位
  function placeCard(cardId) {
    if (!G || G.phase !== 'arrange') return;
    var p = G.human;
    var parts = ['head', 'tail'];
    for (var pi = 0; pi < parts.length; pi++) {
      for (var k = 0; k < 2; k++) {
        if (!p.slots[parts[pi]][k]) { moveCard(cardId, parts[pi], k); return; }
      }
    }
  }

  function unplaceCard(part, pos) {
    if (!G || G.phase !== 'arrange') return;
    var card = G.human.slots[part][pos];
    if (!card) return;
    moveCard(card.id, null);
  }

  function setJokerRank(cardId, rank) {
    if (!G) return;
    var p = G.human;
    if (!p.jokerAs.hasOwnProperty(cardId)) return;
    p.jokerAs[cardId] = rank;
    refreshCombos(p);
    notify('place');
  }

  function autoArrange() {
    if (!G || G.phase !== 'arrange') return;
    var p = G.human;
    if (!p.cards || !p.cards.length) return;
    var best = Deck.bestArrangement(p.cards, 'balance');
    p.slots.head = [best.head[0].card, best.head[1].card];
    p.slots.tail = [best.tail[0].card, best.tail[1].card];
    p.jokerAs = {};
    best.head.forEach(function (s) { if (s.jokerRank) p.jokerAs[s.card.id] = s.jokerRank; });
    best.tail.forEach(function (s) { if (s.jokerRank) p.jokerAs[s.card.id] = s.jokerRank; });
    p.reserve = [];
    refreshCombos(p);
    notify('place');
  }

  /* ---------------- 摆牌确认 ---------------- */
  function confirmArrange() {
    if (!G || G.phase !== 'arrange') return;
    var p = G.human;
    if (!p.combos || !p.valid) { notify('invalid'); return; }
    p.confirmed = true;

    // 重摆应战：这套摆法只用于某个对手，确认后回到原来的流程
    if (G.rearrangeFor != null) { finishRearrange(); return; }

    if (p.isBanker) {
      G.phase = 'review';
      autoMarkSurrender();
      // 强杀不再自动应战：庄家可以逐个选「应战（原牌组）」或「重摆应战（换一套牌组）」
      var xs = activeXs();
      if (!xs.length || xs.every(function (x) { return !!x.decision; })) {
        settleAll();
        return;
      }
      notify('review');
    } else {
      notify('declared-needed');
    }
  }

  function autoMarkSurrender() {
    activeXs().forEach(function (x) {
      if (x.declared === 'surrender') x.decision = 'compare';
    });
  }

  /* ---------------- 闲家宣布操作 ---------------- */
  function declare(kind) {
    if (!G || G.phase !== 'arrange' || G.human.isBanker || G.rearrangeFor != null) return;
    var p = G.human;
    if (!p.combos || !p.valid) { notify('invalid'); return; }
    p.declared = kind;
    p.confirmed = true;
    var map = { surrender: '自杀（认输）', flee: '走水（求饶）', kill: '杀', strongkill: '强杀' };
    // V1.7.4：走水＝盖牌求饶。牌对其他人一律盖着，只有庄家能看；庄家决定后才明牌
    if (kind === 'flee') {
      p.revealed = false;
      p.peekable = true;
      log('你选择【走水】——牌已盖下，等庄家决定「同意走水」或「走杀」后才明牌', 'human');
    } else {
      log('你选择【' + map[kind] + '】', 'human');
    }
    notify('declared');
    runResolution();
  }

  /* ---------------- 结算流程 ---------------- */
  function runResolution() {
    var myG = G;
    G.phase = 'resolving';
    notify('resolving');

    // 庄家是人类：他在 review 阶段逐个决策，全部决定后由 settleAll 统一逐笔结算
    if (G.banker.isHuman) return;
    aiResolve();
  }

  /* 电脑庄家是否选择「强杀」盖牌闲家（强制开牌 3 倍）：自己牌够硬才敢 */
  function bankerStrongWanted(b, x) {
    if (!b || !b.combos || b.out) return false;
    var strongHead = b.combos.head.type === 'pair' && b.combos.head.value >= 11;
    var p = isWaterFish(b.combos) ? 0.5 : (strongHead ? 0.4 : 0.12);
    return Math.random() < p;
  }

  async function aiResolve() {
    var myG = G;
    var b = G.banker;
    var xs = activeXs();
    await sleep(420);
    if (G !== myG) return;

    // 电脑庄家考虑全杀（只影响尚未结算的闲家）
    if (AI.allKillWanted(b, xs)) {
      G.allKill = true;
      // 全杀＝同强杀逻辑（V1.7.6）：庄家立刻明牌，闲家也立刻明牌，
      // 随后每个闲家都能「看着庄家的牌况」重新摆位应战（3 倍）
      b.revealed = true;
      var pendAll = xs.filter(function (x) { return !x.decision; });
      pendAll.forEach(function (x) {
        x.decision = 'allkill';
        revealOnDecision(x);            // 立刻明牌
      });
      var hx = (G.human && !G.human.isBanker && !G.human.out &&
        G.human.decision === 'allkill' && G.human.declared !== 'surrender') ? G.human : null;
      if (hx) {
        var ka = await promptChoice({
          title: '庄家全杀 · 已明牌',
          text: '庄家【' + b.name + '】明牌全杀（3 倍）。你可以看着庄家的牌重新摆位应战。',
          options: [
            { label: '按现在的牌应战', value: 'keep', cls: 'ghost' },
            { label: '重新摆牌应战', value: 'rearrange', cls: 'blue' }
          ]
        });
        if (G !== myG) return;
        if (ka === 'rearrange') {
          await enterHumanRearrange(b.idx, '庄家全杀（3倍）：可以看着庄家的牌重新摆位');
          if (G !== myG) return;
        }
      }
      // 电脑闲家：明牌之后按防守型换一套牌
      pendAll.forEach(function (x) {
        if (!x.isHuman && x.cards && x.cards.length === 4) {
          applyPlacement(x, AI.place(x.cards, Placement.contextFor('player', 'defendStrongKill')));
          refreshCombos(x);
        }
      });
      log('庄家【' + b.name + '】明牌【全杀】所有闲家！（3倍）', 'danger');
      notify('allkill');
      await sleep(700);
      if (G !== myG) return;
      settleAll();
      return;
    }

    for (var i = 0; i < xs.length; i++) {
      if (b.out) break;
      var x = xs[i];
      noteFaced(b, x);
      x._bankerHist = bankerHist(b);

      await playActionFx(x);
      if (G !== myG) return;

      if (x.declared === 'surrender') {
        x.decision = 'compare';
      } else if (x.declared === 'flee') {
        var d = AI.bankerDecision(b, x);   // V1.7.4：走水牌对庄家可见，庄家看过后才决定
        if (d === 'let') {
          x.decision = 'let';
          log('庄家【' + b.name + '】看过牌后同意【' + x.name + '】走水（双方不喝），明牌', 'info');
          await playFx({ kind: 'let', actor: b.name, text: '放 走', sub: '庄家看牌后同意走水，双方不喝', dur: 650 });
          if (G !== myG) return;

          if (x.isHuman) {
            var ans = await promptChoice({
              title: '庄家放你走',
              text: '庄家【' + b.name + '】同意你走水。他到底是真的大牌，还是虚张声势？',
              options: [
                { label: '走人（不喝酒）', value: 'leave', cls: 'ghost' },
                { label: '走不信 · 明牌比较', value: 'doubt', cls: 'danger' }
              ]
            });
            if (G !== myG) return;
            if (ans === 'doubt') {
              // 走水阶段双方牌面已互相看过，不再盖牌，直接明牌比较
              x.declared = 'kill';
              x.doubt = true;
              x.doubtLabel = '走不信';
              x.open = 'open';
              x.decision = 'compare';
              log('你选择【走不信】，直接明牌比较（2倍）', 'human');
              await playFx({ kind: 'action', xIdx: x.idx, actor: x.name, text: '走不信', sub: '明牌比较，不再盖牌', tone: 'danger', dur: 750 });
              if (G !== myG) return;
            }
          } else if (AI.doubtRelease(x)) {
            x.declared = 'kill';
            x.doubt = true;
            x.doubtLabel = '走不信';
            x.open = 'open';
            x.decision = 'compare';
            log('【' + x.name + '】走不信，直接明牌比较（2倍）', 'danger');
            await playFx({ kind: 'action', xIdx: x.idx, actor: x.name, text: '走不信', sub: '明牌比较，不再盖牌', tone: 'danger', dur: 750 });
            if (G !== myG) return;
          }

          // 仅真正的「杀」（闲家直接杀）才进入开 / 不开博弈；走不信直接比牌
          if (x.declared === 'kill' && !x.doubt) {
            x.open = AI.bankerOpen(b, x);
            x.decision = 'compare';
            log('庄家【' + b.name + '】对【' + x.name + '】的杀选择' +
              (x.open === 'open' ? '开牌' : '不开（直接喝 1 倍）'), x.open === 'open' ? 'danger' : 'info');
          } else if (x.doubt && bankerStrongWanted(b, x)) {
            // 走不信转杀：庄家可以再强杀一次（强制开牌，3 倍）
            x.bankerStrong = true;
            setVsPlacement(b, x.idx, AI.place(b.cards, Placement.contextFor('banker', 'defendStrongKill')));
            log('庄家【' + b.name + '】对【' + x.name + '】的走不信直接【强杀】（3倍）！', 'danger');
          }
        } else {
          x.decision = 'block';
          log('庄家【' + b.name + '】看过【' + x.name + '】的牌后不同意走水，走杀！（1 倍）', 'danger');
          await playFx({ kind: 'action', actor: b.name, text: '走 杀', sub: '看过牌后决定，开牌比较 1 倍', tone: 'danger', dur: 700 });
        }
      } else if (x.declared === 'kill') {
        // 闲家已盖牌提交：庄家可选 开 / 不开，也可以直接【强杀】（强制开牌 3 倍）
        if (bankerStrongWanted(b, x)) {
          x.open = 'open';
          x.bankerStrong = true;
          x.decision = 'compare';
          setVsPlacement(b, x.idx, AI.place(b.cards, Placement.contextFor('banker', 'defendStrongKill')));
          // V1.7.6 强杀立刻明牌：庄家与闲家同时亮牌，闲家可以看着庄家的牌况改摆位
          b.revealed = true;
          x.revealed = true;
          log('庄家【' + b.name + '】对【' + x.name + '】直接【强杀】，双方立刻明牌（3倍）！', 'danger');
          if (x.isHuman) {
            var ks = await promptChoice({
              title: '庄家强杀 · 已明牌',
              text: '庄家【' + b.name + '】强杀你的盖牌，双方已明牌，按 3 倍比较。你可以看着庄家的牌况重新摆位应战。',
              options: [
                { label: '按现在的牌应战', value: 'keep', cls: 'ghost' },
                { label: '重新摆牌应战', value: 'rearrange', cls: 'blue' }
              ]
            });
            if (G !== myG) return;
            if (ks === 'rearrange') {
              await enterHumanRearrange(b.idx, '庄家已明牌强杀（3倍）：可以看着庄家的牌重新摆位');
              if (G !== myG) return;
            }
          } else {
            applyPlacement(x, AI.place(x.cards, Placement.contextFor('player', 'defendStrongKill')));
            refreshCombos(x);
          }
        } else {
          x.open = AI.bankerOpen(b, x);
          x.decision = 'compare';
          log('庄家【' + b.name + '】对【' + x.name + '】的杀选择' +
            (x.open === 'open' ? '开牌' : '不开（直接喝 1 倍）'), x.open === 'open' ? 'danger' : 'info');
        }
      } else if (x.declared === 'strongkill') {
        x.decision = 'compare';
        // 庄家应强杀：只针对这个闲家换一套应战牌组（其他闲家仍用主牌组）
        setVsPlacement(b, x.idx, AI.place(b.cards, Placement.contextFor('banker', 'defendStrongKill')));
        log('【' + x.name + '】强杀，庄家换了一套牌组专门应战！', 'danger');
      }

      revealOnDecision(x);
      notify('step');
      await sleep(150);
      if (G !== myG) return;
    }

    settleAll();
  }

  /* 庄家对某闲家做出决定后的明牌时机：
   * - 走水 / 强杀 / 全杀 / 自杀 / 走不信：决定即明牌
   * - 「杀」：先盖着，等逐笔结算轮到本人再开牌（不开的永远不揭示），避免「提前亮牌 + 结算再喊开牌」的重复 */
  function revealOnDecision(x) {
    // V1.7.4：庄家已对这位闲家做出决定，收回「可看牌」权限，随后统一明牌
    x.peekable = false;
    // V1.7.6：强杀 / 全杀一按下就立刻明牌——闲家要能看着庄家的牌况重新摆位
    if (x.bankerStrong || x.decision === 'allkill') { x.revealed = true; return; }
    if (x.revealBlocked) { x.revealed = false; return; }
    if (x.declared === 'kill' && !x.doubt) {
      if (x.open === 'noopen') {
        x.revealBlocked = true;
        x.revealed = false;
      } else {
        x.revealed = false;   // 结算到本人时由 settleAll 的开牌动画揭开
      }
      return;
    }
    x.revealed = true;
  }

  /* ---------------- 庄家（人类）逐个决策 ---------------- */
  function reviewDecide(xIdx, action) {
    if (!G || G.phase !== 'review') return;
    var x = G.players[xIdx];
    if (!x || x.isBanker || x.out) return;
    // 走不信已经转成比较的闲家，庄家仍可以「升级」为强杀（3 倍）
    var upgrade = action === 'strongkill' && x.decision === 'compare' && x.declared === 'kill' && !x.bankerStrong;
    if (x.decision && !upgrade) return;
    noteFaced(G.banker, x);
    x._bankerHist = bankerHist(G.banker);
    x.decision = action;

    if (action === 'let') {
      log('你同意【' + x.name + '】走水（双方不喝），明牌', 'human');
      bankerHist(G.banker).lets++;
      // 放走后闲家可能「走不信」：牌面已互相看过，直接明牌比较，不再盖牌
      if (!x.isHuman && AI.doubtRelease(x)) {
        x.declared = 'kill';
        x.doubt = true;
        x.doubtLabel = '走不信';
        x.open = 'open';
        x.decision = 'compare';
        log('【' + x.name + '】不信你放走，直接明牌比较（2倍）', 'danger');
      }
    } else if (action === 'block') {
      log('你不同意走水，选择走杀【' + x.name + '】（1 倍），明牌比较', 'human');
    } else if (action === 'open') {
      x.open = 'open';
      log('你选择【开牌】，应战【' + x.name + '】的杀（2倍）', 'human');
    } else if (action === 'noopen') {
      x.open = 'noopen';
      log('你选择【不开】，直接喝 1 倍底杯，【' + x.name + '】的牌不揭示', 'human');
    } else if (action === 'strongkill') {
      // 庄家强杀：V1.7.6 一按下就双方立刻明牌，闲家看着庄家的牌况决定要不要重新摆位（3 倍）
      x.open = 'open';
      x.bankerStrong = true;
      x.decision = 'compare';
      G.banker.revealed = true;
      x.revealed = true;
      if (!x.isHuman && !x.doubt && x.cards && x.cards.length === 4) {
        applyPlacement(x, AI.place(x.cards, Placement.contextFor('player', 'defendStrongKill')));
        refreshCombos(x);
      }
      log('你选择【强杀】，双方立刻明牌，应战【' + x.name + '】的' + (x.doubt ? '走不信' : '杀') + '（3倍）', 'danger');
    } else {
      log('你应战【' + x.name + '】的' + (x.declared === 'strongkill' ? '强杀（3倍）' : '杀'), 'human');
    }
    revealOnDecision(x);
    notify('review-step');

    var xs = activeXs();
    var all = xs.every(function (p) { return !!p.decision; });
    if (all) settleAll();
  }

  async function allKill() {
    if (!G || G.phase !== 'review' || !G.human.isBanker) return;
    var myG = G;
    var pending = activeXs().filter(function (x) { return !x.decision; });
    if (!pending.length) return;
    G.allKill = true;

    // V1.7.6 全杀＝同强杀逻辑：一按下双方立刻明牌，闲家看着你的牌况重新摆位应战
    G.banker.revealed = true;
    pending.forEach(function (x) {
      x.decision = 'allkill';
      revealOnDecision(x);              // 立刻明牌
    });

    var hx = pending.filter(function (x) {
      return x.isHuman && x.declared !== 'surrender' && x.cards && x.cards.length === 4;
    })[0];
    if (hx) {
      var ka = await promptChoice({
        title: '全杀 · 已明牌',
        text: '你已明牌【全杀】，双方牌面都公开（3 倍）。你可以重新摆位应战。',
        options: [
          { label: '按现在的牌应战', value: 'keep', cls: 'ghost' },
          { label: '重新摆牌应战', value: 'rearrange', cls: 'blue' }
        ]
      });
      if (G !== myG) return;
      if (ka === 'rearrange') {
        await enterHumanRearrange(G.banker.idx, '全杀（3倍）：双方已明牌，可以重新摆位');
        if (G !== myG) return;
      }
    }

    // 电脑闲家：明牌之后按防守型换一套牌
    pending.forEach(function (x) {
      if (!x.isHuman && !x.isBanker && x.cards && x.cards.length === 4) {
        applyPlacement(x, AI.place(x.cards, Placement.contextFor('player', 'defendStrongKill')));
        refreshCombos(x);
      }
    });
    log('你明牌【全杀】' + pending.length + ' 个尚未结算的闲家！（3倍）', 'danger');
    settleAll();
  }

  /* ---------------- 重摆应战（庄家对强杀 / 闲家对全杀） ---------------- */
  /* 庄家：为某个强杀闲家单独换一套牌组，主牌组（对其他闲家）保持不变 */
  function beginRearrange(targetIdx) {
    if (!G || G.phase !== 'review' || !G.human.isBanker) return;
    var x = G.players[targetIdx];
    if (!x || x.isBanker || x.out || x.decision) return;
    var p = G.human;
    // 暂存主牌组，重摆只影响这一个对手
    p._mainSlots = cloneSlots(p.slots);
    p._mainJokerAs = copyRanks(p.jokerAs);
    var prev = p.vs && p.vs[targetIdx];
    if (prev) { p.slots = cloneSlots(prev.slots); p.jokerAs = copyRanks(prev.jokerAs); }
    refreshCombos(p);
    p.confirmed = false;
    G.rearranging = true;
    G.rearrangeFor = targetIdx;
    G.phase = 'arrange';
    log('你为【' + x.name + '】的强杀重新摆牌（其他闲家仍用原牌组）', 'human');
    notify('rearrange');
  }

  /* 闲家：庄家全杀时，可以选择重新摆牌应战（3 倍明牌） */
  function enterHumanRearrange(oppIdx, note) {
    var p = G.human;
    p.confirmed = false;
    G.rearranging = true;
    G.rearrangeFor = oppIdx;
    G.phase = 'arrange';
    log(note || '庄家全杀：你可以重新摆牌应战（3倍）', 'human');
    notify('rearrange');
    return new Promise(function (res) { arrangeWaiter = res; });
  }

  function endArrangeWait() {
    var r = arrangeWaiter;
    arrangeWaiter = null;
    if (r) r();
  }

  function finishRearrange() {
    var p = G.human;
    var target = G.rearrangeFor;
    var x = G.players[target];
    G.rearrangeFor = null;
    G.rearranging = false;
    p.confirmed = true;

    if (p.isBanker) {
      if (!p.vs) p.vs = {};
      p.vs[target] = { slots: cloneSlots(p.slots), jokerAs: copyRanks(p.jokerAs), combos: p.combos };
      // 恢复主牌组，其他闲家仍按原牌组比较
      if (p._mainSlots) { p.slots = p._mainSlots; p.jokerAs = p._mainJokerAs || {}; }
      p._mainSlots = null; p._mainJokerAs = null;
      refreshCombos(p);
      x.decision = 'compare';
      revealOnDecision(x);
      log('你换上新牌组专门应战【' + x.name + '】的强杀（3倍）', 'human');
      G.phase = 'review';
      var xs = activeXs();
      if (xs.length && xs.every(function (q) { return !!q.decision; })) { settleAll(); return; }
      notify('review');
    } else {
      log('你重新摆牌应战全杀（3倍）', 'human');
      G.phase = 'resolving';
      notify('resolving');
      endArrangeWait();
    }
  }

  function cancelRearrange() {
    if (!G || G.rearrangeFor == null) return;
    var p = G.human;
    var banker = p.isBanker;
    if (p._mainSlots) {
      p.slots = p._mainSlots;
      p.jokerAs = p._mainJokerAs || {};
      p._mainSlots = null;
      p._mainJokerAs = null;
      refreshCombos(p);
    }
    p.confirmed = true;
    G.rearrangeFor = null;
    G.rearranging = false;
    if (banker) {
      G.phase = 'review';
      log('取消重摆，沿用原牌组应战强杀', 'sys');
      notify('review');
    } else {
      G.phase = 'resolving';
      log('取消重摆，按现在的牌应战全杀', 'sys');
      notify('resolving');
      endArrangeWait();
    }
  }

  /* ---------------- 结算 ---------------- */
  // who：谁挑起了这次比较——'b' 庄家（强杀 / 全杀 / 走杀），'x' 闲家（杀 / 强杀 / 走不信）
  // V1.7.10：谁挑起，谁就必须头尾两段都不输才赢；一胜一负判挑起方喝
  function compareEvent(x, mult, label, who) {
    var b = G.banker;
    // 庄家可能针对这个闲家单独换过牌组（牌组 B/C），闲家同理
    var xc = combosFor(x, b.idx);
    var bc = combosFor(b, x.idx);
    var hc = Deck.compare(xc.head, bc.head);
    var tc = Deck.compare(xc.tail, bc.tail);
    var xSweep = hc > 0 && tc > 0;    // 闲家两头全胜；同牌面仍算庄家胜
    var bSweep = hc <= 0 && tc <= 0;  // 庄家两头都不输（同牌面庄家胜）
    var xWins = (who === 'b') ? !bSweep : xSweep;
    var note = '';
    if (who === 'b' && !bSweep) {
      note = xSweep ? '闲家两头全胜' : '一胜一负·' + label + '未成';
    }
    // 00 杀水鱼：00 方无条件胜水鱼方，庄闲双向都成立
    if (isDoubleZero(xc) && isWaterFish(bc)) {
      xWins = true;
      note = '00 杀水鱼';
    } else if (isDoubleZero(bc) && isWaterFish(xc)) {
      xWins = false;
      note = '00 杀水鱼（庄）';
    }
    var loser = xWins ? b : x;
    // V1.7.8：结算界面改成摆牌面对比，这里把双方「实际使用的牌组」一起带出去
    // （含针对对手单独换过的应战牌组，保证看到的牌就是比过的牌）
    var xVs = (x.vs && x.vs[b.idx]) || null;
    var bVs = (b.vs && b.vs[x.idx]) || null;
    return {
      xIdx: x.idx,
      xName: x.name,
      bName: b.name,
      bIdx: b.idx,
      label: label,
      mult: mult,
      xWins: xWins,
      note: note,
      headCmp: hc,
      tailCmp: tc,
      xHead: xc.head.label,
      xTail: xc.tail.label,
      bHead: bc.head.label,
      bTail: bc.tail.label,
      bSlots: (bVs && bVs.slots) || b.slots,
      xSlots: (xVs && xVs.slots) || x.slots,
      bJoker: (bVs && bVs.jokerAs) || b.jokerAs,
      xJoker: (xVs && xVs.jokerAs) || x.jokerAs,
      loserIdx: loser.idx,
      loserName: loser.name,
      cups: Math.round(G.bet * mult * 10) / 10,
      reveal: true
    };
  }

  // 自杀 / 走水（不喝酒）这类没有比牌过程的结算
  function plainEvent(x, label, mult, xWins, note, loserIdx, loserName, reveal) {
    var b = G.banker;
    var xVs = (x.vs && x.vs[b.idx]) || null;
    var bVs = (b.vs && b.vs[x.idx]) || null;
    return {
      xIdx: x.idx, xName: x.name, bName: b.name, bIdx: b.idx, label: label, mult: mult, xWins: xWins, note: note,
      headCmp: 0, tailCmp: 0,
      xHead: reveal && x.combos ? x.combos.head.label : null,
      xTail: reveal && x.combos ? x.combos.tail.label : null,
      bHead: b.combos ? b.combos.head.label : '-',
      bTail: b.combos ? b.combos.tail.label : '-',
      // V1.7.8：结算界面要摆牌面——走水放走这种也把牌带出去，方便显示「盖牌」
      bSlots: (bVs && bVs.slots) || b.slots,
      xSlots: (xVs && xVs.slots) || x.slots,
      bJoker: (bVs && bVs.jokerAs) || b.jokerAs,
      xJoker: (xVs && xVs.jokerAs) || x.jokerAs,
      loserIdx: loserIdx, loserName: loserName,
      cups: loserIdx >= 0 ? Math.round(G.bet * mult * 10) / 10 : 0,
      reveal: !!reveal
    };
  }

  // 规则层只产出结算事件：{label, loserIdx, cups, mult, reveal}
  function buildEvent(x) {
    var b = G.banker;
    if (x.decision === 'allkill') return compareEvent(x, 3, '全杀', 'b');
    if (x.declared === 'surrender') return plainEvent(x, '自杀', 1, false, '认输', x.idx, x.name, true);
    if (x.declared === 'flee' && x.decision === 'let') return plainEvent(x, '走水', 0, null, '庄家放走', -1, '—', false);
    if (x.declared === 'flee') return compareEvent(x, 1, '走杀', 'b');
    if (x.declared === 'kill') {
      if (x.open === 'noopen') {
        // 不开：不揭示闲家牌，庄家喝 1× 底杯
        return {
          xIdx: x.idx, xName: x.name, bName: b.name, bIdx: b.idx, label: '杀 · 不开', mult: 1, xWins: false,
          note: '庄家不开，牌不揭示', headCmp: 0, tailCmp: 0,
          xHead: null, xTail: null,
          bHead: b.combos ? b.combos.head.label : '-',
          bTail: b.combos ? b.combos.tail.label : '-',
          // V1.7.8：不开也要把庄家的牌带出去，结算界面用「庄家牌 + 闲家盖牌」表达
          bSlots: b.slots, xSlots: x.slots, bJoker: b.jokerAs, xJoker: x.jokerAs,
          loserIdx: b.idx, loserName: b.name,
          cups: Math.round(G.bet * 10) / 10,
          reveal: false
        };
      }
      if (x.bankerStrong) return compareEvent(x, 3, '庄强杀', 'b');
      return compareEvent(x, 2, x.doubtLabel || '杀', 'x');
    }
    if (x.declared === 'strongkill') return compareEvent(x, 3, '强杀', 'x');
    return null;
  }

  // 扣酒量 + 播放结算动画（表现层，不改结果）
  function applyEvent(ev) {
    var myG = G;
    var loser = ev.loserIdx >= 0 ? G.players[ev.loserIdx] : null;
    ev.hpBefore = loser ? loser.hp : null;
    if (loser && ev.cups > 0) {
      drink(loser, ev.cups);
      // 状态触发：输家记 lose，对手记 win（连输上头 / 连赢顺风 / 被开牌后谨慎）
      var winner = ev.loserIdx === ev.xIdx ? G.banker : G.players[ev.xIdx];
      Status.onEvent(loser, 'lose');
      if (winner && winner !== loser && !winner.out) Status.onEvent(winner, 'win');
    }
    ev.hpAfter = loser ? loser.hp : null;
    ev.outNow = loser ? loser.out : false;
    ev.text = ev.text || Format.build(ev);
    G.lastSettle = ev;
    notify('settle');
    return playFx({
      kind: 'settle', loserIdx: ev.loserIdx, loserName: ev.loserName, xName: ev.xName,
      label: ev.label, mult: ev.mult, cups: ev.cups, float: ev.text.float, bet: G.bet,
      hpBefore: ev.hpBefore, hpAfter: ev.hpAfter, outNow: ev.outNow, reveal: ev.reveal,
      dur: ev.outNow ? 1150 : 820
    }).then(function () { return G === myG; });
  }

  // 逐笔结算：每一笔都先播动画、再扣酒量；庄家退场后停止
  function settleAll() {
    if (!G || G.settling) return;
    G.settling = true;
    G.phase = 'resolving';
    notify('settling');

    (async function () {
      var myG = G;
      var b = G.banker;
      var xs = activeXs();
      var results = [];
      var skipped = [];

      if (G.allKill) {
        await playFx({ kind: 'allkill', actor: b.name, text: '全 杀', sub: '庄家明牌，逐一开杀', tone: 'strong', dur: 950 });
        if (G !== myG) return;
      }

      for (var i = 0; i < xs.length; i++) {
        var x = xs[i];

        // 庄家已退场：本局剩余闲家不再结算，也不再播动画
        if (b.out) {
          x.skipped = true;
          x.revealBlocked = true;
          x.revealed = false;
          skipped.push(x);
          continue;
        }

        await playActionFx(x);
        if (G !== myG) return;

        // 「杀」的开牌动画：不开不揭示，开则亮牌；其余情况决定后即保持明牌
        if (x.declared === 'kill' && x.open) {
          if (x.open === 'noopen') {
            x.revealBlocked = true;
            x.revealed = false;
            await playFx({ kind: 'noopen', xIdx: x.idx, actor: b.name, text: '不 开', sub: '牌不揭示，庄家喝 1× 底杯', dur: 950 });
          } else if (x.bankerStrong) {
            await playFx({ kind: 'open', xIdx: x.idx, actor: b.name, text: '强 杀', sub: '庄家强杀，强制开牌（3 倍）', tone: 'danger', dur: 950 });
            x.revealed = true;
            notify('open');
          } else {
            await playFx({ kind: 'open', xIdx: x.idx, actor: b.name, text: '开 牌', sub: '双方头尾依次亮出', tone: 'danger', dur: 900 });
            x.revealed = true;
            notify('open');
          }
          if (G !== myG) return;
        } else if (!x.revealBlocked) {
          x.revealed = true;   // 走水 / 走杀 / 强杀 / 全杀 / 自杀 / 走不信：全部明牌
        }

        var ev = buildEvent(x);
        if (ev) {
          ev.text = Format.build(ev);
          var alive = await applyEvent(ev);
          if (!alive) return;
          results.push(ev);
        }
      }

      // 收尾：未开牌者保持盖牌（不泄露）
      G.players.forEach(function (p) {
        if (p.revealBlocked) { p.revealed = false; return; }
        if (!p.out || p.cards.length) p.revealed = true;
      });

      G.results = results;
      G.settling = false;
      G.phase = 'result';

      results.forEach(function (ev) {
        if (ev.loserIdx < 0) {
          log('【' + ev.xName + '】' + ev.label + ' → 双方不喝', 'info');
        } else {
          log('【' + ev.xName + '】' + ev.label + '（' + ev.mult + '倍）→ ' +
            ev.text.result.replace(/^结果：/, ''), ev.xWins ? 'danger' : 'win');
          if (ev.text.head) log('  ' + ev.text.head, 'sys');
          if (ev.text.tail) log('  ' + ev.text.tail, 'sys');
        }
      });
      if (skipped.length) {
        log('庄家已退场，' + skipped.map(function (p) { return p.name; }).join('、') + ' 本局未结算', 'sys');
      }

      G.gameOver = checkVictory();
      if (G.gameOver) {
        G.phase = 'gameover';
        log(G.gameOver.win ? '🏆 ' + G.gameOver.text : '☠ ' + G.gameOver.text, 'sys');
      }
      notify('result');
    })();
  }

  /* 统一胜负判定：所有入口（结算、结局、重开）复用同一结果
   * 闲家：庄家退场 → 胜；自己退场 → 负
   * 庄家：所有闲家退场 → 胜；自己退场 → 负
   * 其余 → ongoing */
  function determineGameResult(g) {
    if (!g) return 'ongoing';
    var human = g.human;
    if (!human) return 'ongoing';
    var xsAlive = g.players.filter(function (p) { return !p.isBanker && !p.out; }).length;
    if (human.isBanker) {
      if (human.out) return 'lose';        // 自己先退场，判负（优先）
      if (xsAlive === 0) return 'win';
    } else {
      if (g.banker && g.banker.out) return 'win';   // 庄家退场，闲家胜
      if (human.out) return 'lose';
    }
    return 'ongoing';
  }

  function checkVictory() {
    var human = G.human;
    var r = determineGameResult(G);
    if (r === 'win') {
      return {
        win: true,
        text: human.isBanker
          ? '所有闲家都被你喝退，坐庄通杀！共 ' + G.round + ' 局'
          : '庄家【' + G.banker.name + '】喝倒退场，闲家翻身！共 ' + G.round + ' 局'
      };
    }
    if (r === 'lose') {
      return { win: false, text: '你的酒量喝到 0，只能趴桌上歇着……喝咩了' };
    }
    return null;
  }

  function nextRound() {
    if (!G || G.phase !== 'result') return;
    G.phase = 'idle';
    G.results = null;
    notify('next');
  }

  /* ---------------- 人类选择弹窗 ---------------- */
  function promptChoice(opts) {
    return new Promise(function (resolve) {
      promptResolver = resolve;
      G.prompt = opts;
      notify('prompt');
    });
  }

  function resolveChoice(value) {
    G.prompt = null;
    var r = promptResolver;
    promptResolver = null;
    notify('prompt-done');
    if (r) r(value);
  }

  function setBet(v) {
    if (!G) return;
    G.bet = v;
    notify('bet');
  }

  function relaunch() {
    G = null;
    endArrangeWait();
    notify('reset');
  }

  global.Game = {
    listen: function (fn) { listeners.push(fn); },
    start: start,
    setBet: setBet,
    setAnim: setAnim,
    setFast: setFast,
    deal: deal,
    placeCard: placeCard,
    unplaceCard: unplaceCard,
    moveCard: moveCard,
    setJokerRank: setJokerRank,
    autoArrange: autoArrange,
    confirmArrange: confirmArrange,
    declare: declare,
    reviewDecide: reviewDecide,
    allKill: allKill,
    beginRearrange: beginRearrange,
    cancelRearrange: cancelRearrange,
    nextRound: nextRound,
    resolveChoice: resolveChoice,
    relaunch: relaunch,
    determineGameResult: determineGameResult,
    hpRange: hpRange,
    HP_DEFAULT: HP_DEFAULT,
    helpers: { isWaterFish: isWaterFish, isDoubleZero: isDoubleZero, activeXs: activeXs },
    get state() { return G; }
  };
})(window);

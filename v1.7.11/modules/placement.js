/* ============================================================
 *  V1.3.1 场景化摆牌策略
 *  每个合法摆法先算 PlacementMetrics，再按场景取对应策略分：
 *    balanced  —— 挑战型（必须两头胜）：杀 / 强杀 / 庄走杀 / 庄杀 / 全杀
 *    defend    —— 防守型（对方必须两头胜）：走水、庄开盖牌、庄应强杀
 *    walk      —— 走水混合：以防守为主，叠加有限「走不信」挑战权重
 *    suicide   —— 禁止主动凑 00，其余同均衡
 *    tactical00—— 仅战术重摆启用，允许 00 杀水鱼
 * ============================================================ */
(function (global) {
  'use strict';

  var CONFIG = {
    anchorMinPairRank: 12,      // 对 Q 及以上可作锚点（Q=12,K=13,A=14）
    anchorMinStrength: 0.85,    // 锚点还需足够强
    imbalancePenalty: 0.05,     // 头尾差距惩罚系数
    anchorGapScale: 0.25,       // 头为大对子（≥Q）时，差距惩罚打折到这个比例
    walkWeightScale: 0.5,       // wBelieve = P * scale
    walkWeightCap: 0.18,        // 上限，保证强锚点防守不被走不信权重压过
    tactical00Penalty: 0.5      // 战术 00 兜底分：raw - 0.5（下限 0）
  };

  function strength(power) {
    if (global.HandScore && HandScore.pct) return HandScore.pct(power);
    return 0.5;
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- 单摆法的全部指标 ---------- */
  function metrics(headCombo, tailCombo) {
    var hs = strength(headCombo.power);
    var ts = strength(tailCombo.power);
    var minSide = Math.min(hs, ts), maxSide = Math.max(hs, ts);
    var avgSide = (hs + ts) / 2, gap = Math.abs(hs - ts);
    var isPairHead = headCombo.type === 'pair';
    var isPairTail = tailCombo.type === 'pair';
    var isWaterFish = isPairHead && isPairTail;
    var is00 = !isPairHead && !isPairTail && headCombo.value === 0 && tailCombo.value === 0;

    // 锚点：头是对子且牌面足够大且强度足够
    var anchorEligible = isPairHead &&
      headCombo.rank >= CONFIG.anchorMinPairRank &&
      hs >= CONFIG.anchorMinStrength;

    // 头尾差距惩罚：头是「大对子」时差距来自锁死的强头，不应被重罚
    // （否则 A A 5 4 会选出 9点/9点，而不是明显更强的 对A/9点）
    var bigPairHead = isPairHead && headCombo.rank >= CONFIG.anchorMinPairRank;
    var gapScale = (anchorEligible || bigPairHead) ? CONFIG.anchorGapScale : 1;
    var gapPenalty = (0.35 + CONFIG.imbalancePenalty) * gap * gapScale;
    var balancedScore = 0.60 * minSide + 0.25 * avgSide + 0.15 * maxSide - gapPenalty;
    var defendScore = anchorEligible
      ? 0.70 * hs + 0.20 * ts + 0.10 * avgSide
      : balancedScore;

    return {
      headStrength: hs, tailStrength: ts, minSide: minSide, maxSide: maxSide,
      avgSide: avgSide, gap: gap,
      isPairHead: isPairHead, isPairTail: isPairTail,
      isWaterFish: isWaterFish, is00: is00,
      anchorEligible: anchorEligible,
      balancedScore: balancedScore, defendScore: defendScore,
      // 以下由策略函数按上下文填充
      walkScore: defendScore, anchorScore: anchorEligible ? defendScore : 0, tactical00Score: 0
    };
  }

  /* ---------- 按策略取分 ---------- */
  // opts.wBelieve：走不信概率（0~1），用于 walk 混合
  function policyScore(m, policy, opts) {
    opts = opts || {};
    if (policy === 'tactical00') {
      var base = m.isWaterFish ? 1.0 : (m.is00 ? 0.55 : m.balancedScore);
      // 00 杀水鱼特攻：水鱼高分；普通 00 保留基础分，便于战术场景命中
      m.tactical00Score = m.is00 ? Math.max(0, m.balancedScore + 0.55) : base;
      return m.tactical00Score;
    }
    if (m.is00) {
      // 非战术场景：凑 00 一律重罚（接近 0），避免为凑 00 牺牲牌力
      m.walkScore = m.defendScore;
      m.anchorScore = 0;
      return -1;
    }
    if (policy === 'defend' || policy === 'suicide' || policy === 'walk') {
      if (policy === 'defend') return m.defendScore;
      if (policy === 'suicide') return m.balancedScore;
      var w = clamp((opts.wBelieve || 0) * CONFIG.walkWeightScale, 0, CONFIG.walkWeightCap);
      m.walkScore = (1 - w) * m.defendScore + w * m.balancedScore;
      return m.walkScore;
    }
    return m.balancedScore;   // balanced（默认）
  }

  /* ---------- 枚举所有候选摆法 ---------- */
  function candidates(cards, opts) {
    if (!cards || cards.length !== 4) return [];
    var list = Deck.enumerate(cards);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var m = metrics(p.headCombo, p.tailCombo);
      out.push({
        head: p.head, tail: p.tail,
        headCombo: p.headCombo, tailCombo: p.tailCombo,
        metrics: m
      });
    }
    return out;
  }

  /* ---------- 选摆法 ---------- */
  function choose(cards, context) {
    context = context || {};
    var policy = context.policy || 'balanced';
    var opts = { wBelieve: context.wBelieve || 0 };
    var list = candidates(cards, opts);
    if (!list.length) {
      var hc = Deck.makeCombo(Deck.effective(cards[0], null), Deck.effective(cards[1], null));
      var tc = Deck.makeCombo(Deck.effective(cards[2], null), Deck.effective(cards[3], null));
      return { head: [{ card: cards[0] }, { card: cards[1] }], tail: [{ card: cards[2] }, { card: cards[3] }], headCombo: hc, tailCombo: tc, metrics: metrics(hc, tc), score: 0, policy: policy, candidates: [] };
    }

    var allowTactical00 = !!context.allowTactical00;
    var nonZero = list.filter(function (c) { return !c.metrics.is00; });
    // 普通/走水/自杀：只要存在非 00 方案，就完全排除 00
    if (!allowTactical00 && nonZero.length) list = nonZero;

    // 整手牌只有 00 方案（如 10 J Q K 全是 0 点）：重罚但保留牌面差异，
    // 使 10JQK 的 00 高于 46 37 的 00，而不是一律归零
    var onlyZero = !allowTactical00 && !nonZero.length;

    var best = null, bestScore = -Infinity;
    list.forEach(function (c) {
      var s = onlyZero
        ? Math.max(0, c.metrics.balancedScore) * 0.15 + (c.metrics.maxSide * 0.02)
        : policyScore(c.metrics, policy, opts);
      if (s > bestScore) { bestScore = s; best = c; }
    });

    return {
      head: best.head, tail: best.tail,
      headCombo: best.headCombo, tailCombo: best.tailCombo,
      metrics: best.metrics,
      score: clamp(bestScore, 0, 1),
      policy: policy,
      candidates: list.map(function (c) {
        return {
          head: c.headCombo.label, tail: c.tailCombo.label,
          metrics: c.metrics,
          score: clamp(policyScore(c.metrics, policy, opts), 0, 1)
        };
      })
    };
  }

  /* ---------- 场景 → 策略映射（规格第四章） ---------- */
  function contextFor(role, actionType, extra) {
    var map = {
      normal: { policy: 'balanced', allowTactical00: false },
      kill: { policy: 'balanced', allowTactical00: false },
      strongKill: { policy: 'balanced', allowTactical00: false },
      walk: { policy: 'walk', allowTactical00: false },
      wander: { policy: 'defend', allowTactical00: false },
      suicide: { policy: 'suicide', allowTactical00: false },
      walkBelieve: { policy: 'balanced', allowTactical00: false },
      walkKill: { policy: 'balanced', allowTactical00: false },   // 庄家走杀：挑战方
      openKill: { policy: 'defend', allowTactical00: false },     // 庄家开盖牌：防守
      allKill: { policy: 'balanced', allowTactical00: false },    // 庄家全杀：挑战方
      defendStrongKill: { policy: 'defend', allowTactical00: false },
      rearrange: { policy: 'tactical00', allowTactical00: true }  // 战术重摆
    };
    var base = map[actionType] || map.normal;
    var ctx = { role: role, actionType: actionType, policy: base.policy, allowTactical00: base.allowTactical00 };
    if (extra) {
      if (extra.wBelieve != null) ctx.wBelieve = extra.wBelieve;
      if (extra.allowTactical00 != null) ctx.allowTactical00 = extra.allowTactical00;
      if (extra.policy) ctx.policy = extra.policy;
    }
    return ctx;
  }

  global.Placement = {
    CONFIG: CONFIG,
    metrics: metrics,
    policyScore: policyScore,
    candidates: candidates,
    choose: choose,
    contextFor: contextFor,
    strength: strength
  };
})(window);

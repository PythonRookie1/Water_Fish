/* ============================================================
 *  V1.3.1 手牌得分查询（运行时只查表）
 *  表格式：key -> "bal,def,t00"（各为 0~1000 的整数，即得分 ×1000）
 *    bal = balanced 策略最优分（挑战型）
 *    def = defend   策略最优分（防守型）
 *    t00 = tactical00 策略最优分（仅战术重摆）
 *    walk 不存表：walk = (1-w)*def + w*bal，运行期按实际走不信概率混合
 *  接口：
 *    get(cards[, ghostAs[, policy]])        -> number（兼容旧用法）
 *    getFull(cards[, ghostAs[, policy]])    -> {score, raw, bestPlacement, metrics, candidates}
 *    forPlayer(p[, policy])                 -> number
 * ============================================================ */
(function (global) {
  'use strict';
  var TABLE = global.HAND_SCORE_TABLE || {};
  var DIST = global.PAIR_POWER_DIST || [];
  var hits = 0, misses = 0, calcs = 0;
  var logs = [];

  function sig(c, ghost) {
    var base = c.kind === 'joker' ? (c.joker === 'big' ? 'BJ' : 'SJ') + 'J' : c.rank + c.suit;
    return base + (c.kind === 'joker' ? (ghost || '') : '');
  }

  // 缓存键：sorted(rank+suit+ghostAssign).join('|')
  function key(cards, ghostAs) {
    return cards.map(function (c) {
      return sig(c, ghostAs ? ghostAs[c.id] : null);
    }).sort().join('|');
  }

  /* 牌力分位：p 在两张组合最优牌力分布中的分位（同分按 0.5 计） */
  function pct(p) {
    if (!DIST.length) return 0.5;
    var lo = 0, hi = DIST.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (DIST[m] < p) lo = m + 1; else hi = m; }
    var less = lo, k = lo;
    while (k < DIST.length && DIST[k] === p) k++;
    return (less + 0.5 * (k - less)) / DIST.length;
  }

  function parseRow(str) {
    if (str == null) return null;
    if (typeof str === 'number') return { bal: str, def: str, t00: 0 };
    var a = String(str).split(',');
    return { bal: (+a[0] || 0) / 1000, def: (+a[1] || 0) / 1000, t00: (+a[2] || 0) / 1000 };
  }

  function hasAssign(cards, ghostAs) {
    return !!(ghostAs && cards.some(function (c) { return c.kind === 'joker' && ghostAs[c.id]; }));
  }

  // 取得某策略的手牌得分：先查表，查不到或带鬼牌变点时按摆法确定性求值
  function getFull(cards, ghostAs, policy, opts) {
    policy = policy || 'balanced';
    opts = opts || {};
    var ctx = {
      policy: policy,
      allowTactical00: policy === 'tactical00',
      wBelieve: opts.wBelieve || 0
    };
    if (!cards || cards.length !== 4) {
      return { score: 0.5, raw: 0.5, bestPlacement: null, metrics: null, candidates: [], source: 'default' };
    }

    var row = null;
    if (!hasAssign(cards, ghostAs)) {
      var k = key(cards);
      row = parseRow(TABLE[k]);
      if (row) hits++; else {
        misses++;
        if (global.HAND_SCORE_STRICT) throw new Error('handScoreTable 缺失 key（构建错误）: ' + k);
        console.error('[HandScore] 缺失 key（请重跑 tools/build-data.js）: ' + k);
      }
    }

    // 没有表项（例如指定了鬼牌变点）：现场按候选摆法求值（确定性，不是蒙特卡洛）
    if (!row) {
      calcs++;
      var res = Placement.choose(cards, ctx);
      var entry = {
        score: res.score, raw: res.score,
        bestPlacement: { head: res.headCombo.label, tail: res.tailCombo.label },
        metrics: res.metrics, candidates: res.candidates, source: 'calc'
      };
      pushLog(entry, policy);
      return entry;
    }

    // 表项命中：策略分直接取表；摆法按同一策略现场选（仅 3~6 个候选，开销极小）
    var chosen = Placement.choose(cards, ctx);
    var score;
    if (policy === 'defend') score = row.def;
    else if (policy === 'tactical00') score = row.t00;
    else if (policy === 'walk') {
      var cfg = Placement.CONFIG;
      var wWalk = Math.max(0, Math.min(cfg.walkWeightCap, ctx.wBelieve * cfg.walkWeightScale));
      score = (1 - wWalk) * row.def + wWalk * row.bal;
    } else score = row.bal;   // balanced / suicide 共用挑战分

    var out = {
      score: score, raw: score,
      bestPlacement: { head: chosen.headCombo.label, tail: chosen.tailCombo.label },
      metrics: chosen.metrics, candidates: chosen.candidates, source: 'table'
    };
    pushLog(out, policy);
    return out;
  }

  function pushLog(entry, policy) {
    logs.push({
      policy: policy,
      S: +entry.score.toFixed(4), raw: +entry.raw.toFixed(4),
      bestPlacement: entry.bestPlacement,
      headStrength: entry.metrics ? +entry.metrics.headStrength.toFixed(3) : null,
      tailStrength: entry.metrics ? +entry.metrics.tailStrength.toFixed(3) : null,
      minSide: entry.metrics ? +entry.metrics.minSide.toFixed(3) : null,
      gap: entry.metrics ? +entry.metrics.gap.toFixed(3) : null,
      anchorEligible: entry.metrics ? entry.metrics.anchorEligible : null,
      source: entry.source
    });
    if (logs.length > 300) logs.shift();
  }

  function get(cards, ghostAs, policy) {
    if (typeof ghostAs === 'string') { policy = ghostAs; ghostAs = null; }
    return getFull(cards, ghostAs, policy).score;
  }
  global.HandScore = {
    get: get,
    getFull: getFull,
    key: key,
    pct: pct,
    forPlayer: function (p, policy) { return get(p.cards, null, policy); },
    logs: logs,
    stats: function () { return { hits: hits, misses: misses, calcs: calcs }; },
    size: function () { return Object.keys(TABLE).length; }
  };
})(window);

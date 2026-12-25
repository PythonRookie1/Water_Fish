/* V1.3 决策层：三类效用 + Softmax 互斥采样 + 类内动作细化
 * 输入：人物六维属性（Persona）、状态修正器（Status）、手牌得分（HandScore）
 * 输出：常规 / 激进 / 保守三类之一，再在类内按 基础权重 + 案例偏置 + 状态权重 选具体动作
 */
(function () {
  'use strict';
  var CASES = (window.DATA && window.DATA.actionCases && window.DATA.actionCases.cases) || [];
  var records = [];

  /* ---------- 可复现随机数（LCG） ---------- */
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h >>> 0;
  }
  function rng(seedStr) {
    var s = hash(seedStr) || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /* ---------- 分档与案例匹配 ---------- */
  function bandS(S) { return S < 0.35 ? 'low' : (S > 0.65 ? 'high' : 'mid'); }
  function bandL(L) { return L < 0.3 ? 'low' : 'high'; }
  function condOk(cond, S, L) {
    cond = cond || {};
    var cs = cond.S || 'any', cl = cond.L || 'any';
    var sOk = cs === 'any' || cs === bandS(S) ||
      (cs === 'belowMid' && S < 0.5) || (cs === 'aboveMid' && S >= 0.5);
    var lOk = cl === 'any' || cl === bandL(L);
    return sOk && lOk;
  }
  function matchCases(cls, role, S, L) {
    var out = [];
    CASES.forEach(function (c, i) {
      if (c.class === cls && c.role === role && condOk(c.condition, S, L)) out.push({ idx: i, bias: c.bias });
    });
    return out;
  }
  function caseBias(cases, name) {
    var v = 0;
    cases.forEach(function (c) { if (c.bias && c.bias[name]) v += c.bias[name]; });
    return v;
  }

  /* ---------- 走不信概率（V1.3.1 基准公式，规格 5.2） ---------- */
  // Hd = 庄家历史强杀率，Hw = 庄家历史放走率，由 game.js 挂在闲家 _bankerHist 上
  function walkBelieveParams(player) {
    var hist = player._bankerHist || {};
    var Hd = hist.rounds ? clamp(hist.strongKills / hist.rounds, 0, 1) : 0.2;
    var Hw = hist.fleeFaced ? clamp(hist.lets / hist.fleeFaced, 0, 1) : 0.3;
    var S = HandScore.forPlayer(player, 'balanced');
    var B = Persona.get(player).B;
    var U = Status.tilt ? Status.tilt(player) : 0;
    var D = Persona.get(player).D;
    var bias = Status.modifiers(player).walkBelieveBias || 0;
    var finalP = clamp(0.45 * S + 0.25 * B + 0.20 * U + 0.10 * D - 0.10 * Hd + 0.15 * Hw + bias, 0.08, 0.85);
    return { S: S, B: B, U: U, D: D, Hd: Hd, Hw: Hw, walkBelieveBias: bias, finalP: finalP };
  }
  function estimateWalkBelieve(player) { return walkBelieveParams(player).finalP; }

  /* ---------- 上下文：属性 + 状态 + 按策略的手牌得分 ---------- */
  // 每个动作先按其对应策略取该手牌的最佳摆法与得分（不能用一个摆法评估所有动作）
  function ctx(player) {
    var walkP = estimateWalkBelieve(player);
    var Sb = HandScore.forPlayer(player, 'balanced');            // 杀 / 强杀 / 自杀
    var Sw = HandScore.get(player.cards, null, 'walk', { wBelieve: walkP });  // 走水
    var S = Sb;
    var L = player.hpMax ? player.hp / player.hpMax : 1;
    return {
      S: S, Sb: Sb, Sw: Sw, walkP: walkP, L: L,
      p: Persona.get(player), mods: Status.modifiers(player), player: player
    };
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- 三类效用与 Softmax ---------- */
  function utilities(c) {
    var p = c.p, m = c.mods, S = c.S, L = c.L;
    var uAgg = 0.45 * p.A + 0.25 * p.R + 0.20 * p.B + 0.10 * p.C + (S - 0.5) * 0.6 + (L - 0.3) * 0.25 * p.C + m.uAgg;
    var uSafe = 0.35 * p.E + 0.25 * (1 - p.R) + 0.20 * (1 - p.A) + (0.5 - S) * 0.6 + (0.3 - L) * 0.4 + m.uSafe;
    var uNorm = 0.30 + 0.20 * p.E + (S - 0.5) * 0.1 + m.uNorm;
    var T = clamp(0.30 - 0.12 * p.E + 0.08 * p.B + m.T, 0.06, 0.8);
    return { uAgg: uAgg, uNorm: uNorm, uSafe: uSafe, T: T };
  }
  function softmax(u) {
    var arr = [u.uAgg / u.T, u.uNorm / u.T, u.uSafe / u.T];
    var mx = Math.max.apply(null, arr);
    var ex = arr.map(function (v) { return Math.exp(v - mx); });
    var sum = ex[0] + ex[1] + ex[2];
    return { aggressive: ex[0] / sum, normal: ex[1] / sum, conservative: ex[2] / sum };
  }
  function sampleClass(c, rand) {
    var u = utilities(c), probs = softmax(u), r = rand();
    var cls = r < probs.aggressive ? 'aggressive' : (r < probs.aggressive + probs.normal ? 'normal' : 'conservative');
    return { cls: cls, probs: probs, u: u };
  }

  /* ---------- 类内动作细化（基础权重 + 案例偏置 + 状态权重，归一化 + 防呆裁剪） ---------- */
  var ACT_NAME = { kill: '杀', strongkill: '强杀', flee: '走水', surrender: '自杀' };

  function baseWeights(cls, S, minS) {
    if (cls === 'aggressive') {
      return { kill: 0.55 + 0.25 * S, strongkill: S >= minS ? 0.25 : 0.04, flee: 0.10, surrender: 0 };
    }
    if (cls === 'conservative') {
      return { kill: 0.08, strongkill: 0, flee: 0.55 + 0.25 * (1 - S), surrender: S < 0.35 ? 0.18 : 0.03 };
    }
    return {
      kill: 0.30 + 0.5 * S,
      strongkill: S >= minS ? 0.12 : 0,
      flee: 0.35 + 0.4 * (1 - S),
      surrender: S < 0.25 ? 0.10 : 0.01
    };
  }

  function refine(c, cls, rand) {
    var minS = clamp(0.55 - 0.15 * c.p.R + c.mods.strongKillMinS, 0.2, 0.85);
    var w = baseWeights(cls, c.Sb, minS);
    // 走水用走水场景的得分：Sw 越高越愿意走水（不是拿挑战分评估走水）
    w.flee *= (0.70 + 0.60 * c.Sw);
    var cases = matchCases(cls, 'x', c.S, c.L);
    Object.keys(w).forEach(function (a) {
      w[a] += caseBias(cases, ACT_NAME[a]);                       // 案例偏置
      w[a] *= (c.mods.actionWeight[ACT_NAME[a]] || 1);            // 状态权重
      w[a] = clamp(w[a], 0, 0.95);                                // 上限裁剪，防呆不被覆盖
    });
    if (c.S < minS) w.strongkill = Math.min(w.strongkill, 0.05);  // 防呆：低分不强杀
    var total = 0;
    Object.keys(w).forEach(function (a) { total += w[a]; });
    if (total <= 0) return { action: 'flee', cases: cases };
    var r = rand() * total, acc = 0, pick = 'flee';
    var keys = Object.keys(w);
    for (var i = 0; i < keys.length; i++) {
      acc += w[keys[i]];
      if (r <= acc) { pick = keys[i]; break; }
    }
    return { action: pick, cases: cases, weights: w };
  }

  function record(player, c, clsInfo, action, cases, seed) {
    records.push({
      round: player._round || null, player: player.name, seed: seed,
      S: +(c.Sb != null ? c.Sb : c.S).toFixed(4),
      S_walk: c.Sw != null ? +c.Sw.toFixed(4) : null,
      L: +c.L.toFixed(3),
      persona: c.p, statuses: Status.list(player).map(function (s) { return s.id; }),
      probs: clsInfo ? clsInfo.probs : null, T: clsInfo ? +clsInfo.u.T.toFixed(3) : null,
      cls: clsInfo ? clsInfo.cls : null, action: action,
      cases: (cases || []).map(function (x) { return x.idx; })
    });
    if (records.length > 400) records.shift();
  }

  /* 走不信判定日志（规格 5.4 要求的字段） */
  var walkLogs = [];
  function logWalk(player, prm, sampled, seed) {
    walkLogs.push({
      type: 'walkBelieve', roleId: player.id, name: player.name,
      S: +prm.S.toFixed(4), B: +prm.B.toFixed(3), U: +prm.U.toFixed(3), D: +prm.D.toFixed(3),
      Hd: +prm.Hd.toFixed(3), Hw: +prm.Hw.toFixed(3),
      walkBelieveBias: prm.walkBelieveBias, finalP: +prm.finalP.toFixed(4),
      sampled: !!sampled, seed: seed
    });
    if (walkLogs.length > 200) walkLogs.shift();
  }

  /* ---------- 对外动作接口 ---------- */
  function seedOf(player, tag) {
    player._dcount = (player._dcount || 0) + 1;
    return (player._gameSeed || 0) + ':' + (player._round || 0) + ':' + player.id + ':' + tag + ':' + player._dcount;
  }

  window.Decision = {
    rng: rng,
    ctx: ctx,
    utilities: utilities,
    softmax: softmax,
    matchCases: matchCases,
    caseBias: caseBias,
    records: records,
    walkLogs: walkLogs,
    walkBelieveParams: walkBelieveParams,

    // 闲家开局操作
    declare: function (player) {
      var seed = seedOf(player, 'declare'), rand = rng(seed);
      var c = ctx(player), clsInfo = sampleClass(c, rand);
      var r = refine(c, clsInfo.cls, rand);
      record(player, c, clsInfo, r.action, r.cases, seed);
      return r.action;
    },

    // 走不信：放走后二次判定（规格 5.2 基准公式）
    doubtRelease: function (player) {
      var seed = seedOf(player, 'doubt'), rand = rng(seed);
      var prm = walkBelieveParams(player);
      var c = ctx(player), clsInfo = sampleClass(c, rand);
      var cases = matchCases(clsInfo.cls, 'x', c.S, c.L);
      // 案例偏置只做小幅修正，不得把概率压到下限
      var p = clamp(prm.finalP + caseBias(cases, '走不信') * 0.5, 0.08, 0.85);
      var yes = rand() < p;
      prm.finalP = p;
      logWalk(player, prm, yes, seed);
      record(player, c, clsInfo, yes ? '走不信' : '走人', cases, seed);
      return yes;
    },

    // 庄家：对盖牌杀 开 / 不开（不读闲家牌）
    bankerOpen: function (banker) {
      var seed = seedOf(banker, 'open'), rand = rng(seed);
      var c = ctx(banker), clsInfo = sampleClass(c, rand);
      var cases = matchCases(clsInfo.cls, 'banker', c.S, c.L);
      var pBoth = clamp((c.S - 0.34) / 0.52, 0.05, 0.92)
        + 0.10 * (c.p.R - 0.5) + 0.08 * (c.p.A - 0.5)
        + c.mods.openBias + caseBias(cases, '开') - caseBias(cases, '不开');
      var open = pBoth > 0.25 + (rand() - 0.5) * 0.06;
      record(banker, c, clsInfo, open ? '开' : '不开', cases, seed);
      return open ? 'open' : 'noopen';
    },

    // 庄家：对走水闲家 走 / 走杀（走水为明牌，可比牌）
    bankerFlee: function (banker, x) {
      var seed = seedOf(banker, 'flee'), rand = rng(seed);
      var c = ctx(banker), clsInfo = sampleClass(c, rand);
      var cases = matchCases(clsInfo.cls, 'banker', c.S, c.L);
      var bothWin = false;
      if (banker.combos && x.combos) {
        bothWin = Deck.compare(banker.combos.head, x.combos.head) > 0 &&
          Deck.compare(banker.combos.tail, x.combos.tail) > 0;
      }
      var p = (bothWin ? 0.35 : 0.03) + 0.35 * c.p.A + 0.15 * c.p.R
        + caseBias(cases, '走杀') - caseBias(cases, '走');
      if (c.L < 0.3 && !bothWin) p = 0;
      p = clamp(p, 0, 0.95);
      var block = rand() < p;
      record(banker, c, clsInfo, block ? '走杀' : '走', cases, seed);
      return block ? 'block' : 'let';
    },

    // 庄家：是否全杀
    allKill: function (banker, xs) {
      if (!xs || xs.length < 2) return false;
      var seed = seedOf(banker, 'allkill'), rand = rng(seed);
      var c = ctx(banker), clsInfo = sampleClass(c, rand);
      var cases = matchCases(clsInfo.cls, 'banker', c.S, c.L);
      if (c.L < 0.35 || c.S < 0.55) return false;
      var p = 0.05 + 0.25 * c.p.A + 0.2 * c.p.R + (c.S - 0.55) * 0.8
        + c.mods.allKillBias + caseBias(cases, '全杀');
      var yes = rand() < clamp(p, 0, 0.6);
      record(banker, c, clsInfo, yes ? '全杀' : '不全杀', cases, seed);
      return yes;
    }
  };
})();

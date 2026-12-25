/* ============================================================
 *  水鱼 · 牌型核心逻辑
 *  牌序： A > K > Q > J > 10 > 9 > ... > 3 > 2
 *  花色： ♠ > ♥ > ♣ > ♦ （鬼牌花色低于 ♦）
 *  两牌组合：对子 > 非对子；非对子先比个位点数，再比牌面与花色
 * ============================================================ */
(function (global) {
  'use strict';

  var RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
  var RANK_ORDER = { A: 14, K: 13, Q: 12, J: 11, '10': 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2 };
  var POINT = { A: 1, K: 10, Q: 10, J: 10, '10': 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2 };
  var SUITS = ['S', 'H', 'C', 'D'];
  var SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };
  var SUIT_ORDER = { S: 4, H: 3, C: 2, D: 1 };

  var uid = 0;

  /* ---------- 牌堆 ---------- */
  function build(deckCount) {
    var cards = [];
    for (var d = 0; d < deckCount; d++) {
      for (var si = 0; si < SUITS.length; si++) {
        for (var ri = 0; ri < RANKS.length; ri++) {
          cards.push({ id: 'c' + (uid++), kind: 'normal', rank: RANKS[ri], suit: SUITS[si], deck: d });
        }
      }
      cards.push({ id: 'c' + (uid++), kind: 'joker', joker: 'big', deck: d });
      cards.push({ id: 'c' + (uid++), kind: 'joker', joker: 'small', deck: d });
    }
    return cards;
  }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------- 牌面展示 ---------- */
  function isRed(card) {
    if (card.kind === 'joker') return card.joker === 'big';
    return card.suit === 'H' || card.suit === 'D';
  }
  function cardRankText(card) {
    if (card.kind === 'joker') return card.joker === 'big' ? '大王' : '小王';
    return card.rank;
  }
  function cardSuitText(card) {
    if (card.kind === 'joker') return '★';
    return SUIT_SYMBOL[card.suit];
  }
  function cardName(card) {
    if (card.kind === 'joker') return card.joker === 'big' ? '大王' : '小王';
    return SUIT_SYMBOL[card.suit] + card.rank;
  }

  /* ---------- 生效牌面（鬼牌按指定点数变化） ---------- */
  function effective(card, jokerRank) {
    if (card.kind === 'joker') {
      var r = jokerRank || 'A';
      return {
        card: card,
        rank: r,
        rankOrder: RANK_ORDER[r],
        suitOrder: 0,               // 鬼牌花色最低，低于方块
        point: POINT[r],
        jokerLevel: card.joker === 'big' ? 2 : 1,
        isJoker: true
      };
    }
    return {
      card: card,
      rank: card.rank,
      rankOrder: RANK_ORDER[card.rank],
      suitOrder: SUIT_ORDER[card.suit],
      point: POINT[card.rank],
      jokerLevel: 0,
      isJoker: false
    };
  }

  /* ---------- 两牌组合 ---------- */
  function makeCombo(e1, e2) {
    // 鬼牌优先级从高到低排：0=普通牌 1=小王 2=大王
    var jokers = [e1.jokerLevel, e2.jokerLevel].sort(function (a, b) { return b - a; });
    var jokerLevel = jokers[0];
    var combo;
    if (e1.rankOrder === e2.rankOrder) {
      var suits = [e1.suitOrder, e2.suitOrder].sort(function (a, b) { return b - a; });
      combo = {
        type: 'pair',
        rank: e1.rankOrder,
        rankName: e1.rank,
        suits: suits,
        jokerLevels: jokers,
        jokerLevel: jokerLevel,
        hasJoker: jokerLevel > 0,
        power: 1e11 + e1.rankOrder * 1e8 + suits[0] * 1e6 + suits[1] * 1e4 + jokers[0] * 1e2 + jokers[1]
      };
      combo.label = '对' + e1.rank;
      combo.detail = '对子';
    } else {
      var cards = [e1, e2].sort(function (a, b) {
        return (b.rankOrder - a.rankOrder) || (b.suitOrder - a.suitOrder);
      });
      var value = (e1.point + e2.point) % 10;
      combo = {
        type: 'nonpair',
        value: value,
        cards: cards,
        jokerLevels: jokers,
        jokerLevel: jokerLevel,
        hasJoker: jokerLevel > 0,
        power: value * 1e10 + cards[0].rankOrder * 1e7 + cards[0].suitOrder * 1e5
          + cards[1].rankOrder * 1e3 + cards[1].suitOrder * 1e2 + jokers[0] * 1e1 + jokers[1]
      };
      combo.label = value + '点';
      combo.detail = e1.point + ' + ' + e2.point + ' → ' + value + '点';
    }
    return combo;
  }

  function compare(c1, c2) {
    if (!c1 || !c2) return 0;
    return c1.power - c2.power;
  }

  /* ---------- 四张牌摆头尾 ---------- */
  // 单侧的两张牌，列出鬼牌所有可变化的点数组合
  function sideOptions(two) {
    var aOpts = two[0].kind === 'joker' ? RANKS : [null];
    var bOpts = two[1].kind === 'joker' ? RANKS : [null];
    var out = [];
    for (var i = 0; i < aOpts.length; i++) {
      for (var j = 0; j < bOpts.length; j++) {
        out.push([aOpts[i], bOpts[j]]);
      }
    }
    return out;
  }

  function comboOfSide(two, opts) {
    return makeCombo(effective(two[0], opts[0]), effective(two[1], opts[1]));
  }

  // 摆牌合法性：头必须 >= 尾；头 = 尾 时 power 相等即代表牌面完全一致
  function isValidHeadTail(cards, headCombo, tailCombo) {
    return headCombo.power >= tailCombo.power;
  }

  // 特殊牌型等级：2=水鱼 1=00 0=普通
  function specialClass(headCombo, tailCombo) {
    if (headCombo.type === 'pair' && tailCombo.type === 'pair') return 2;
    if (headCombo.type === 'nonpair' && tailCombo.type === 'nonpair'
      && headCombo.value === 0 && tailCombo.value === 0) return 1;
    return 0;
  }

  var SPLITS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

  function enumerate(cards) {
    var out = [];
    for (var s = 0; s < SPLITS.length; s++) {
      var i = SPLITS[s][0], j = SPLITS[s][1];
      var rest = [0, 1, 2, 3].filter(function (k) { return k !== i && k !== j; });
      var headTwo = [cards[i], cards[j]];
      var tailTwo = [cards[rest[0]], cards[rest[1]]];
      var hOpts = sideOptions(headTwo);
      var tOpts = sideOptions(tailTwo);
      for (var h = 0; h < hOpts.length; h++) {
        var hc = comboOfSide(headTwo, hOpts[h]);
        for (var t = 0; t < tOpts.length; t++) {
          var tc = comboOfSide(tailTwo, tOpts[t]);
          if (!isValidHeadTail(cards, hc, tc)) continue;
          out.push({
            head: [{ card: headTwo[0], jokerRank: hOpts[h][0] }, { card: headTwo[1], jokerRank: hOpts[h][1] }],
            tail: [{ card: tailTwo[0], jokerRank: tOpts[t][0] }, { card: tailTwo[1], jokerRank: tOpts[t][1] }],
            headCombo: hc,
            tailCombo: tc
          });
        }
      }
    }
    return out;
  }

  /**
   * 最佳摆法
   * strategy: 'head'    —— 头优先（默认）
   *           'balance' —— 均衡，优先抬高较弱的一边
   * opts.preferSpecial —— 优先 水鱼 / 00（AI 摆牌用）
   */
  function bestArrangement(cards, strategy, opts) {
    var list = enumerate(cards);
    if (!list.length) {
      // 理论上不会发生，兜底：随便摆
      var fallback = comboOfSide([cards[0], cards[1]], [null, null]);
      return {
        head: [{ card: cards[0] }, { card: cards[1] }],
        tail: [{ card: cards[2] }, { card: cards[3] }],
        headCombo: fallback,
        tailCombo: comboOfSide([cards[2], cards[3]], [null, null])
      };
    }
    var better;
    if (strategy === 'balance') {
      better = function (a, b) {
        var aMin = Math.min(a.headCombo.power, a.tailCombo.power);
        var bMin = Math.min(b.headCombo.power, b.tailCombo.power);
        if (aMin !== bMin) return aMin > bMin ? a : b;
        var aMax = Math.max(a.headCombo.power, a.tailCombo.power);
        var bMax = Math.max(b.headCombo.power, b.tailCombo.power);
        return aMax >= bMax ? a : b;
      };
    } else {
      better = function (a, b) {
        if (a.headCombo.power !== b.headCombo.power) return a.headCombo.power > b.headCombo.power ? a : b;
        return a.tailCombo.power >= b.tailCombo.power ? a : b;
      };
    }
    var preferSpecial = !!(opts && opts.preferSpecial);
    var best = null;
    var bestCls = -1;
    for (var k = 0; k < list.length; k++) {
      var cur = list[k];
      var cls = preferSpecial ? specialClass(cur.headCombo, cur.tailCombo) : 0;
      if (cls > bestCls) { best = cur; bestCls = cls; continue; }
      if (cls < bestCls) continue;
      best = better(best, cur);
    }
    return best;
  }

  // 单张鬼牌在某侧的默认变化点数：优先凑对子
  function defaultJokerRank(jokerCard, partnerCard) {
    if (partnerCard && partnerCard.kind === 'normal') return partnerCard.rank;
    return 'A';
  }

  global.Deck = {
    RANKS: RANKS,
    RANK_ORDER: RANK_ORDER,
    POINT: POINT,
    SUITS: SUITS,
    SUIT_SYMBOL: SUIT_SYMBOL,
    SUIT_ORDER: SUIT_ORDER,
    build: build,
    shuffle: shuffle,
    isRed: isRed,
    cardRankText: cardRankText,
    cardSuitText: cardSuitText,
    cardName: cardName,
    effective: effective,
    makeCombo: makeCombo,
    compare: compare,
    enumerate: enumerate,
    bestArrangement: bestArrangement,
    defaultJokerRank: defaultJokerRank,
    specialClass: specialClass
  };
})(window);

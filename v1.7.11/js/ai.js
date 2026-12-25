/* ============================================================
 *  AI 适配层（V1.3.1）
 *  摆牌走 modules/placement.js 的场景化策略；行为决策走 modules/decision.js。
 * ============================================================ */
(function (global) {
  'use strict';

  global.AI = {
    // 场景化摆牌：context 见 Placement.contextFor(role, actionType)
    place: function (cards, context) {
      return Placement.choose(cards, context || { policy: 'balanced' });
    },

    // 兼容旧调用（默认均衡挑战型，禁止主动凑 00）
    arrange: function (cards) {
      return Placement.choose(cards, { policy: 'balanced', allowTactical00: false });
    },

    // 闲家开局操作：自杀 / 走水 / 杀 / 强杀
    declare: function (player) { return Decision.declare(player); },

    // 庄家对走水闲家：走 / 走杀
    bankerDecision: function (banker, x) { return Decision.bankerFlee(banker, x); },

    // 庄家对盖牌杀：开 / 不开（不读闲家牌）
    bankerOpen: function (banker) { return Decision.bankerOpen(banker); },

    // 庄家是否全杀
    allKillWanted: function (banker, xs) { return Decision.allKill(banker, xs); },

    // 被放走后是否走不信
    doubtRelease: function (player) { return Decision.doubtRelease(player); },

    // 手牌相对得分 S（查表，可按策略）
    handScore: function (player, policy) { return HandScore.forPlayer(player, policy); }
  };
})(window);

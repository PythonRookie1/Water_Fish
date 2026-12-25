/* V1.3 临时状态模块：状态定义、事件触发、修正器汇总、持续回合
 * 新增状态只需改 data/statuses.json 并重跑 tools/build-data.js，决策代码零改动。
 */
(function () {
  'use strict';
  var DEFS = (window.DATA && window.DATA.statuses && window.DATA.statuses.statuses) || [];
  var byId = {};
  DEFS.forEach(function (d) { byId[d.id] = d; });
  var NUM_KEYS = ['uAgg', 'uSafe', 'uNorm', 'T', 'strongKillMinS', 'openBias', 'walkBelieveBias', 'allKillBias'];

  function ensure(p) {
    if (!p.statuses) p.statuses = [];
    if (p.winStreak == null) p.winStreak = 0;
    if (p.loseStreak == null) p.loseStreak = 0;
  }

  function add(p, id) {
    ensure(p);
    var d = byId[id];
    if (!d) return;
    var cur = null;
    p.statuses.forEach(function (s) { if (s.id === id) cur = s; });
    if (cur) {
      cur.left = d.duration;
      if (d.stackable && cur.stacks < (d.maxStacks || 1)) cur.stacks++;
      return;
    }
    p.statuses.push({ id: id, left: d.duration, stacks: 1 });
  }

  // 决策层唯一入口：把所有状态的修正器汇总成一个对象
  function modifiers(p) {
    ensure(p);
    var m = { uAgg: 0, uSafe: 0, uNorm: 0, T: 0, strongKillMinS: 0, openBias: 0, walkBelieveBias: 0, allKillBias: 0, actionWeight: {} };
    p.statuses.forEach(function (s) {
      var d = byId[s.id];
      if (!d) return;
      var md = d.modifiers || {};
      NUM_KEYS.forEach(function (k) { if (md[k]) m[k] += md[k] * s.stacks; });
      var aw = md.actionWeight || {};
      Object.keys(aw).forEach(function (k) {
        m.actionWeight[k] = (m.actionWeight[k] || 1) * Math.pow(aw[k], s.stacks);
      });
    });
    return m;
  }

  function checkHp(p) {
    if (p.hpMax && p.hp / p.hpMax < 0.2) { add(p, 'tilting'); add(p, 'desperate'); }
  }

  function onEvent(p, ev) {
    ensure(p);
    if (ev === 'lose') {
      p.loseStreak++; p.winStreak = 0;
      if (p.loseStreak >= 2) add(p, 'tilting');
      add(p, 'cautious');
    } else if (ev === 'win') {
      p.winStreak++; p.loseStreak = 0;
      if (p.winStreak >= 2) add(p, 'confident');
    }
    checkHp(p);
  }

  // 每回合开始统一结算持续回合
  function tick(players) {
    players.forEach(function (p) {
      ensure(p);
      p.statuses = p.statuses.filter(function (s) { s.left--; return s.left > 0; });
    });
  }

  function list(p) {
    ensure(p);
    return p.statuses.map(function (s) {
      var d = byId[s.id] || {};
      return { id: s.id, name: d.name || s.id, icon: d.icon || '●', left: s.left, stacks: s.stacks, desc: d.desc || '', trigger: d.trigger || '' };
    });
  }

  /* 上头值 U（0~1）：走不信等概率公式的直接输入
   * = 连输贡献 + 上头状态贡献 + 残血贡献，三者加权后裁剪到 0~1 */
  function tilt(p) {
    ensure(p);
    var stacks = 0;
    p.statuses.forEach(function (s) { if (s.id === 'tilting' || s.id === 'desperate') stacks += s.stacks; });
    var lowHp = (p.hpMax && p.hp / p.hpMax < 0.2) ? 1 : 0;
    var v = 0.30 * (p.loseStreak || 0) + 0.25 * stacks + 0.25 * lowHp;
    return Math.max(0, Math.min(1, v));
  }

  window.Status = { add: add, modifiers: modifiers, onEvent: onEvent, checkHp: checkHp, tick: tick, list: list, tilt: tilt, defs: DEFS };
})();

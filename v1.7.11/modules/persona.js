/* V1.3 人物属性模块：六维属性、预设人格、隐藏属性与逐步揭示
 * 决策层只读 get(player) 的六维数值；隐藏只影响展示，不影响计算。
 */
(function () {
  'use strict';
  var DATA = (window.DATA && window.DATA.personas) || {};
  var AXES = DATA.axes || ['A', 'B', 'E', 'R', 'D', 'C'];
  var NAMES = DATA.axisNames || { A: '攻击性', B: '诈唬倾向', E: '情绪稳定', R: '风险偏好', D: '疑心', C: '酒量胆量' };
  var registry = {};

  function preset(id) {
    var list = DATA.presets || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return { id: 'balanced', name: '均衡派', desc: '', persona: { A: 0.5, B: 0.5, E: 0.5, R: 0.5, D: 0.5, C: 0.5 } };
  }

  function attach(player, entry) {
    var p = preset(entry.preset);
    player.personaId = p.id;
    player.personaName = p.name;
    player.personaText = p.name;
    player.desc = p.desc;
    player.persona = {};
    AXES.forEach(function (a) { player.persona[a] = p.persona[a]; });
    player.personaHidden = !!entry.personaHidden && !player.isHuman;
    player.revealedAxes = [];
    registry[player.id] = player;
    return player;
  }

  window.Persona = {
    AXES: AXES,
    NAMES: NAMES,
    preset: preset,
    roster: function () { return (DATA.roster || []).slice(); },
    humanEntry: function () { return DATA.human || { id: 'you', name: '你', preset: 'balanced', personaHidden: false }; },
    attach: attach,
    get: function (player) { return player.persona; },        // 决策层读取（隐藏也能读）
    axisVisible: function (player, axis) {
      if (!player.personaHidden || player.isHuman) return true;
      return player.revealedAxes.indexOf(axis) >= 0;
    },
    // 解密接口：revealPersona(roleId, source, axes?)，axes 省略 = 全部揭示
    revealPersona: function (roleId, source, axes) {
      var pl = registry[roleId];
      if (!pl) return null;
      (axes && axes.length ? axes : AXES).forEach(function (a) {
        if (pl.revealedAxes.indexOf(a) < 0) pl.revealedAxes.push(a);
      });
      if (pl.revealedAxes.length >= AXES.length) pl.personaHidden = false;
      pl.revealSource = source || 'unknown';
      return { id: pl.id, revealedAxes: pl.revealedAxes.slice(), hidden: pl.personaHidden };
    },
    byId: function (roleId) { return registry[roleId] || null; }
  };
})();

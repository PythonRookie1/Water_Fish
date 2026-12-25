/* ============================================================
 *  V1.3.1 结算文案统一格式
 *  规则：
 *    - 0 杯一律写「不喝」，绝不出现 -0 杯 / 0杯·0杯
 *    - 头、尾逐项输出，明确胜者；同牌面标注「同牌面庄家胜」
 *    - 结果行明确谁喝几杯 / 谁不喝；玩家统一标注「你」
 * ============================================================ */
(function (global) {
  'use strict';

  function roleTag(role) { return role === 'banker' ? '庄家' : '闲家'; }

  // 「庄家（琳达）」/「闲家（你）」；玩家单独显示「你」
  function who(role, name) {
    if (name === '你' || name == null) return roleTag(role) + '（你）';
    return roleTag(role) + '（' + name + '）';
  }

  function short(whoRole, name, cups) {
    if (name === '你' || name == null) return cups > 0 ? '你 喝 ' + cups + ' 杯' : '你 不喝';
    var tag = whoRole === 'banker' ? '庄家（' + name + '）' : '闲家（' + name + '）';
    return cups > 0 ? tag + ' 喝 ' + cups + ' 杯' : tag + ' 不喝';
  }

  function cmpText(cmp) {
    if (cmp > 0) return '闲家胜';
    if (cmp < 0) return '庄家胜';
    return '同牌面庄家胜';
  }

  // 从事件里拆分两边的喝酒量
  function cupsBySide(ev) {
    var bCups = 0, xCups = 0;
    if (ev.loserIdx >= 0 && ev.cups > 0) {
      if (ev.loserIdx === ev.bIdx) bCups = ev.cups; else xCups = ev.cups;
    }
    return { b: bCups, x: xCups };
  }

  function build(ev) {
    var bName = ev.bName == null ? '庄家' : ev.bName;
    var xName = ev.xName;
    var lines = { head: null, tail: null, result: '', float: '' };

    if (ev.reveal === false) {
      lines.head = '头：未开牌（' + (ev.note || '牌面不揭示') + '）';
      lines.tail = '尾：未开牌（' + (ev.note || '牌面不揭示') + '）';
    } else if (ev.bHead != null && ev.xHead != null) {
      lines.head = '头：' + who('banker', bName) + ' ' + ev.bHead + ' vs ' + who('x', xName) + ' ' + ev.xHead +
        ' → ' + cmpText(ev.headCmp);
      lines.tail = '尾：' + who('banker', bName) + ' ' + ev.bTail + ' vs ' + who('x', xName) + ' ' + ev.xTail +
        ' → ' + cmpText(ev.tailCmp);
    }

    // 结果行
    if (ev.loserIdx < 0) {
      lines.result = '结果：双方不喝（' + (ev.note || '平安无事') + '）';
      lines.float = '双方不喝';
    } else {
      var c = cupsBySide(ev);
      var extra = [];
      if (ev.note) extra.push(ev.note);
      if (ev.mult > 1) extra.push((ev.label || '') + ' ' + ev.mult + ' 倍');
      lines.result = '结果：' + short('banker', bName, c.b) + '｜' + short('x', xName, c.x) +
        (extra.length ? '（' + extra.join('，') + '）' : '');
      // 飘字只写「谁 喝几杯 / 谁 不喝」，不再出现「-3 杯 · 3倍」这种看不懂的格式
      var drinker = ev.loserName == null ? '' : ev.loserName;
      lines.float = drinker + (ev.cups > 0 ? ' 喝 ' + ev.cups + ' 杯' : ' 不喝');
    }
    lines.full = [lines.head, lines.tail, lines.result].filter(Boolean).join('\n');
    return lines;
  }

  // 单行紧凑版（日志 / 列表用）
  function inline(ev) {
    var l = build(ev);
    return l.result;
  }

  global.Format = { build: build, inline: inline, who: who, cmpText: cmpText, cupsBySide: cupsBySide };
})(window);

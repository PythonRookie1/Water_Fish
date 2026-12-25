/* V1.3 六角属性图（纯 SVG，无依赖）
 * 轴顺序固定：攻击性 A、诈唬 B、情绪稳定 E、风险偏好 R、疑心 D、酒量胆量 C
 * 隐藏角色：锁定遮罩 + 问号；已揭示的轴照常显示数值。
 */
(function () {
  'use strict';

  function pt(cx, cy, r, i) {
    var a = -Math.PI / 2 + i * Math.PI / 3;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }
  function ring(cx, cy, r) {
    var p = [];
    for (var i = 0; i < 6; i++) p.push(pt(cx, cy, r, i).map(function (v) { return v.toFixed(1); }).join(','));
    return p.join(' ');
  }

  // opts: { size, showValues }
  function render(player, opts) {
    opts = opts || {};
    var size = opts.size || 168;
    var showValues = opts.showValues !== false;
    var cx = size / 2, cy = size / 2, R = size / 2 - 30;
    var axes = Persona.AXES, names = Persona.NAMES;
    var s = [];
    s.push('<svg class="radar" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">');
    [1, 0.66, 0.33].forEach(function (k) {
      s.push('<polygon points="' + ring(cx, cy, R * k) + '" fill="none" stroke="rgba(160,190,185,.25)" stroke-width="1"/>');
    });
    for (var i = 0; i < 6; i++) {
      var p = pt(cx, cy, R, i);
      s.push('<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="rgba(160,190,185,.2)"/>');
    }

    var visible = axes.map(function (a) { return Persona.axisVisible(player, a); });
    var anyVisible = visible.some(Boolean);
    var pts = [];
    for (i = 0; i < 6; i++) {
      if (!visible[i]) continue;
      var v = Math.max(0, Math.min(1, player.persona[axes[i]]));
      var q = pt(cx, cy, R * (0.12 + 0.88 * v), i);
      pts.push(q.map(function (n) { return n.toFixed(1); }).join(','));
    }
    if (pts.length >= 3) {
      s.push('<polygon points="' + pts.join(' ') + '" fill="rgba(245,194,107,.28)" stroke="#f5c26b" stroke-width="1.6"/>');
    }
    pts.forEach(function (p) {
      var xy = p.split(',');
      s.push('<circle cx="' + xy[0] + '" cy="' + xy[1] + '" r="2.4" fill="#f5c26b"/>');
    });

    for (i = 0; i < 6; i++) {
      var lp = pt(cx, cy, R + 17, i);
      var val = visible[i] ? (showValues ? ' ' + player.persona[axes[i]].toFixed(2) : '') : ' ?';
      var color = visible[i] ? '#cfe0db' : '#7b8a86';
      s.push('<text x="' + lp[0].toFixed(1) + '" y="' + lp[1].toFixed(1) + '" fill="' + color +
        '" font-size="9" text-anchor="middle" dominant-baseline="middle">' +
        names[axes[i]] + val + '</text>');
    }

    if (!anyVisible) {
      s.push('<polygon points="' + ring(cx, cy, R) + '" fill="rgba(10,16,15,.55)" stroke="rgba(160,190,185,.35)" stroke-dasharray="4 3"/>');
      s.push('<text x="' + cx + '" y="' + (cy - 4) + '" fill="#f5c26b" font-size="34" text-anchor="middle">?</text>');
      s.push('<text x="' + cx + '" y="' + (cy + 20) + '" fill="#9fb3ad" font-size="11" text-anchor="middle">属性已隐藏</text>');
    }
    s.push('</svg>');
    return s.join('');
  }

  window.Radar = { render: render };
})();

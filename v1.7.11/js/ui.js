/* ============================================================
 *  水鱼 · UI 渲染与交互
 * ============================================================ */
(function (global) {
  'use strict';

  var Deck = global.Deck;
  var Game = global.Game;

  var cfg = {
    playerCount: 4, decks: 2, humanIsBanker: false,
    hp: { xsMin: 15, xsMax: 40, bkMin: 40, bkMax: 65 }   // 酒量范围（开局可调）
  };
  var BETS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];
  var modalState = {};
  var lastLogLen = -1;
  var revealSeen = {};      // 每位闲家本局是否已播过翻转动画（idx:round）

  /* ==================== 界面模式：桌面 / 移动 ==================== */
  var viewMode = (function () {
    try { if (window.location.hash === '#mobile') return 'mobile'; } catch (e) { } // 手机版 exe 强制移动布局
    try {
      var v = localStorage.getItem('wf_view');
      if (v === 'mobile' || v === 'desktop') return v;
    } catch (e) { }
    return (window.innerWidth <= 560) ? 'mobile' : 'desktop';
  })();

  function applyView() {
    var mobile = viewMode === 'mobile';
    document.body.classList.toggle('force-mobile', mobile);
    document.body.classList.toggle('force-desktop', !mobile);
    // 关键：桌面模式要关闭手机媒体查询，否则手机上切桌面仍是手机布局
    var rc = $('css-responsive');
    if (rc) rc.disabled = !mobile;
    var bv = $('btn-view');
    if (bv) bv.textContent = '模式 · ' + (mobile ? '移动' : '桌面');
    var seg = $('opt-view');
    if (seg) markSeg(seg, viewMode);
    try { localStorage.setItem('wf_view', viewMode); } catch (e) { }
    applyZoom();     // 移动模式不缩放、桌面模式按版心等比缩放（V1.7.11）
    layoutSeats();   // 模式切换后重新围坐
  }
  function setView(m) { viewMode = m; applyView(); }

  // 动画档位：开 / 快 / 关（关 = 跳过动画，直接看结果）
  var ANIM_MODES = [
    { label: '动画 · 开', skip: false, speed: 1 },
    { label: '动画 · 快', skip: false, speed: 2.2 },
    { label: '动画 · 关', skip: true, speed: 1 }
  ];
  var animMode = 0;

  // 快速结算：开 = 不逐笔播放，摆牌与宣布后直接弹出最终结果
  var fastMode = (function () {
    try { return localStorage.getItem('wf_fast') === '1'; } catch (e) { return false; }
  })();

  function applyFast() {
    var b = $('btn-fast');
    if (b) b.textContent = fastMode ? '结算 · 快速' : '结算 · 逐笔';
    Game.setFast(fastMode);
    try { localStorage.setItem('wf_fast', fastMode ? '1' : '0'); } catch (e) { }
  }

  function $(id) { return document.getElementById(id); }

  /* ==================== V1.7.11 界面缩放 ====================
     桌面布局按 1280×800 的版心排布。窗口比它窄/矮时，把 #app 整体等比缩小，
     布局空间仍是 1280 宽，所以对手座位不会因为窗口变窄而互相叠住。
     自适应之外还提供手动档位（100/90/80/70/60%），选择写入 localStorage。 */
  var ZOOM = {
    designW: 1280, designH: 800,
    min: 0.55, max: 1.6,
    presets: [1, 0.9, 0.8, 0.7, 0.6],
    auto: true, value: 1,
    applied: 1
  };

  // 当前窗口能容纳的最大等比缩放（不超过 min~max）
  function zoomFit() {
    var z = Math.min(window.innerWidth / ZOOM.designW, window.innerHeight / ZOOM.designH);
    z = Math.round(z * 100) / 100;
    return Math.max(ZOOM.min, Math.min(ZOOM.max, z));
  }

  // 实际生效的缩放：移动模式（自带自适应网格）不缩放
  function zoomCurrent() {
    if (viewMode === 'mobile') return 1;
    return ZOOM.auto ? zoomFit() : ZOOM.value;
  }

  function applyZoom() {
    var z = zoomCurrent();
    ZOOM.applied = z;
    var app = $('app');
    if (app) {
      app.style.transformOrigin = '0 0';
      app.style.transform = (z === 1) ? '' : 'scale(' + z + ')';
      app.style.width = (z === 1) ? '' : (100 / z) + '%';
      app.style.height = (z === 1) ? '' : (100 / z) + '%';
    }
    document.body.classList.toggle('is-zoomed', z !== 1);
    var btn = $('btn-zoom');
    if (btn) {
      btn.textContent = '缩放 · ' + (ZOOM.auto ? '自适应' : Math.round(z * 100) + '%');
      btn.classList.toggle('is-manual', !ZOOM.auto && z !== zoomFit());
      btn.title = ZOOM.auto
        ? '自适应：窗口比 1280×800 小时整体等比缩小（点击切换档位）'
        : '手动缩放（点击切换档位，含自适应）';
    }
    layoutSeats();   // 版心尺寸变了，立即重排座位
  }

  function setZoom(auto, value) {
    ZOOM.auto = !!auto;
    if (!auto && typeof value === 'number') ZOOM.value = value;
    try { localStorage.setItem('wf_zoom', ZOOM.auto ? 'auto' : String(ZOOM.value)); } catch (e) { }
    applyZoom();
  }

  // 顶栏「缩放」按钮：自适应 → 100% → 90% → 80% → 70% → 60% → 自适应
  function cycleZoom() {
    if (viewMode === 'mobile') return;
    var seq = ['auto'].concat(ZOOM.presets);
    var cur = ZOOM.auto ? 'auto' : ZOOM.value;
    var i = seq.indexOf(cur);
    if (i < 0) i = 0;
    var next = seq[(i + 1) % seq.length];
    if (next === 'auto') setZoom(true);
    else setZoom(false, next);
  }

  // 读取上次的缩放选择
  (function loadZoomPref() {
    try {
      var v = localStorage.getItem('wf_zoom');
      if (!v || v === 'auto') return;
      var n = parseFloat(v);
      if (isFinite(n) && n >= ZOOM.min && n <= ZOOM.max) { ZOOM.auto = false; ZOOM.value = n; }
    } catch (e) { }
  })();

  // 头像：插画路径走 <img>，其余仍按 emoji 渲染
  function avatarNode(cls, p) {
    var box = el('div', cls);
    var src = p && p.avatar;
    if (typeof src === 'string' && src.indexOf('assets/') === 0) {
      box.classList.add('has-img');
      var img = document.createElement('img');
      img.src = src;
      img.alt = p.name || '';
      img.draggable = false;
      box.appendChild(img);
    } else {
      box.textContent = src || '🙂';
    }
    return box;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function setScreen(name) {
    var s = $('screen-start'), g = $('screen-game');
    if (name === 'start') {
      s.classList.add('is-active');
      g.classList.remove('is-active');
    } else {
      s.classList.remove('is-active');
      g.classList.add('is-active');
    }
  }

  function setModal(id, show) {
    if (modalState[id] === show) return;
    modalState[id] = show;
    $(id).classList.toggle('show', show);
  }

  /* ==================== 起始界面 ==================== */
  function buildStartOptions() {
    var elP = $('opt-players'), elD = $('opt-decks'), elB = $('opt-banker');
    elP.innerHTML = ''; elD.innerHTML = ''; elB.innerHTML = '';

    for (var n = 3; n <= 10; n++) {
      (function (n) {
        var b = el('button', null, String(n));
        b.dataset.v = n;
        b.onclick = function () { cfg.playerCount = n; refreshStart(); };
        elP.appendChild(b);
      })(n);
    }
    for (var d = 1; d <= 6; d++) {
      (function (d) {
        var b = el('button', null, String(d));
        b.dataset.v = d;
        b.onclick = function () { cfg.decks = d; refreshStart(); };
        elD.appendChild(b);
      })(d);
    }
    [['是', true], ['否', false]].forEach(function (it) {
      var b = el('button', null, it[0]);
      b.dataset.v = String(it[1]);
      b.onclick = function () { cfg.humanIsBanker = it[1]; refreshStart(); };
      elB.appendChild(b);
    });

    // 界面模式：桌面 / 移动
    var elV = $('opt-view');
    if (elV) {
      elV.innerHTML = '';
      [['desktop', '桌面'], ['mobile', '移动']].forEach(function (it) {
        var b = el('button', null, it[1]);
        b.dataset.v = it[0];
        b.onclick = function () { setView(it[0]); };
        elV.appendChild(b);
      });
    }

    refreshStart();
  }

  function refreshStart() {
    markSeg($('opt-players'), String(cfg.playerCount));
    markSeg($('opt-decks'), String(cfg.decks));
    markSeg($('opt-banker'), String(cfg.humanIsBanker));

    var total = cfg.playerCount;
    var banker = cfg.humanIsBanker ? '你' : '电脑';
    var xs = total - 1;
    $('setup-summary').innerHTML =
      '共 <b>' + total + '</b> 人 · <b>' + cfg.decks + '</b> 套牌（' + (cfg.decks * 54) + ' 张） · ' +
      '庄家 <b>' + banker + '</b> · 闲家 <b>' + xs + '</b> 人<br>' +
      '酒量：庄家 <b>' + cfg.hp.bkMin + '~' + cfg.hp.bkMax + '</b> 杯 · 闲家 <b>' + cfg.hp.xsMin + '~' + cfg.hp.xsMax + '</b> 杯<br>' +
      (cfg.humanIsBanker
        ? '你坐庄，要把所有闲家喝退才算赢'
        : '你做闲家，把庄家喝退即获胜');
  }

  /* ---------- 酒量范围输入 ---------- */
  function readHpInputs() {
    var r = cfg.hp;
    var v = {
      xsMin: parseInt($('hp-xs-min').value, 10),
      xsMax: parseInt($('hp-xs-max').value, 10),
      bkMin: parseInt($('hp-bk-min').value, 10),
      bkMax: parseInt($('hp-bk-max').value, 10)
    };
    cfg.hp = Game.hpRange({ hp: v });   // 统一校验：非法值回退默认
    syncHpInputs();
    refreshStart();
  }

  function syncHpInputs() {
    $('hp-xs-min').value = cfg.hp.xsMin;
    $('hp-xs-max').value = cfg.hp.xsMax;
    $('hp-bk-min').value = cfg.hp.bkMin;
    $('hp-bk-max').value = cfg.hp.bkMax;
  }

  /* ---------- 说明弹窗分栏 ---------- */
  function setRulesTab(tab) {
    var isSimple = tab !== 'detail';
    var es = $('rules-simple'), ed = $('rules-detail');
    if (es) es.hidden = !isSimple;
    if (ed) ed.hidden = isSimple;
    var tabs = document.querySelectorAll('.rules-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].dataset.tab === (isSimple ? 'simple' : 'detail'));
    }
  }

  function markSeg(host, value) {
    var kids = host.children;
    for (var i = 0; i < kids.length; i++) {
      kids[i].classList.toggle('on', kids[i].dataset.v === value);
    }
  }

  /* ==================== 下酒值 ==================== */
  function buildBetOptions() {
    var host = $('opt-bet');
    host.innerHTML = '';
    BETS.forEach(function (v) {
      var b = el('button', null, v + '杯');
      b.dataset.v = String(v);
      b.onclick = function () {
        var G = Game.state;
        if (!G || G.phase !== 'idle') return;
        Game.setBet(v);
      };
      host.appendChild(b);
    });
  }

  function markBet(G) {
    var host = $('opt-bet');
    var locked = !G || G.phase !== 'idle';
    for (var i = 0; i < host.children.length; i++) {
      var b = host.children[i];
      b.classList.toggle('on', Number(b.dataset.v) === (G ? G.bet : 1));
      b.disabled = locked;
      b.style.opacity = locked ? .45 : 1;
      b.style.cursor = locked ? 'not-allowed' : 'pointer';
    }
  }

  /* ==================== 牌面节点 ==================== */
  function cardNode(card, opts) {
    opts = opts || {};
    var e = el('div', 'card');
    if (opts.small) e.classList.add('sm');
    if (Deck.isRed(card)) e.classList.add('red');
    if (card.kind === 'joker') e.classList.add('joker');

    var r = el('div', 'r');
    var s = el('div', 's');
    if (card.kind === 'joker') {
      r.textContent = card.joker === 'big' ? '大王' : '小王';
      s.textContent = '★';
    } else {
      r.textContent = card.rank;
      s.textContent = Deck.SUIT_SYMBOL[card.suit];
    }
    e.appendChild(r);
    e.appendChild(s);

    if (card.kind === 'joker' && opts.jokerRank) {
      e.appendChild(el('div', 'jv', '=' + opts.jokerRank));
    }
    if (opts.clickable) {
      e.classList.add('clickable');
      e.onclick = opts.onClick;
    }
    if (opts.draggable) {
      e.draggable = true;
      e.ondragstart = function (ev) {
        ev.dataTransfer.setData('text/plain', card.id);
        ev.dataTransfer.effectAllowed = 'move';
        e.classList.add('dragging');
      };
      e.ondragend = function () { e.classList.remove('dragging'); };
    }
    if (opts.reveal) e.classList.add('reveal');
    return e;
  }

  function cardBack(opts) {
    opts = opts || {};
    var e = el('div', 'card back');
    if (opts.small) e.classList.add('sm');
    return e;
  }

  /* ==================== 状态回调 ==================== */
  function onState(G, event) {
    if (event === 'reset' || !G) { setScreen('start'); return; }
    setScreen('game');
    renderTop(G);
    renderOpponents(G);
    renderMe(G);
    renderStage(G, event);
    renderLog(G);
    renderFx(G);
    renderModals(G, event);
  }

  /* ==================== 顶栏 ==================== */
  function renderTop(G) {
    $('hud-round').textContent = G.round;
    $('hud-shoe').textContent = G.shoe.length + '/' + G.shoeTotal;
    $('btn-anim').textContent = ANIM_MODES[animMode].label;
    markBet(G);
  }

  function applyAnim() {
    var m = ANIM_MODES[animMode];
    $('btn-anim').textContent = m.label;
    Game.setAnim({ skip: m.skip, speed: m.speed });
  }

  /* ==================== 对手（V1.4.0：酒桌围坐） ==================== */
  // V1.7.3：座位面板的最小可读缩放。低于此值不再硬缩，改为紧凑模式或整齐排布
  var MIN_SEAT_SCALE = 0.82;

  // 人越多，铺开的圆弧越大；人少也把两侧撑开，不再留大片空白
  function seatSpan(n) {
    if (n <= 1) return 0;
    return Math.min(310, 110 + (n - 2) * 28);
  }

  function renderOpponents(G) {
    var host = $('opponents');
    host.innerHTML = '';
    var human = G.human;
    var list = [];
    G.players.forEach(function (p) { if (!p.isHuman) list.push(p); });

    host.classList.toggle('dense', list.length >= 7);
    host.appendChild(tableCenter(G, list.length));
    list.forEach(function (p) {
      var seat = el('div', 'opp-seat');
      seat.appendChild(oppNode(G, p, human));
      host.appendChild(seat);
    });
    host.appendChild(meSeatNode(G, human));
    layoutSeats();
  }

  // 桌子中央的装饰与局况
  function tableCenter(G, n) {
    var box = el('div', 'table-round');
    // 桌上的夜宵（V1.6.1）：烤串 / 啤酒 / 花生毛豆
    [
      ['skewer', 16, 26, 16, -7],
      ['beer', 84, 28, 13, 6],
      ['snacks', 50, 85, 15, -2]
    ].forEach(function (d) {
      var food = document.createElement('img');
      food.className = 'tr-food';
      food.src = 'assets/food/' + d[0] + '.jpg';
      food.alt = '';
      food.draggable = false;
      food.style.left = d[1] + '%';
      food.style.top = d[2] + '%';
      food.style.width = d[3] + '%';
      food.style.transform = 'translate(-50%, -50%) rotate(' + d[4] + 'deg)';
      box.appendChild(food);
    });
    var inner = el('div', 'tr-inner');
    inner.appendChild(el('div', 'tr-logo', '水鱼 · 夜宵局'));
    inner.appendChild(el('div', 'tr-meta',
      '第 ' + G.round + ' 局 · ' + (n + 1) + ' 人围坐 · 牌堆 ' + G.shoe.length + '/' + G.shoeTotal));
    var phase = {
      idle: '洗牌待发', arrange: '各人摆牌', review: '庄家过牌',
      resolving: '开牌中', result: '本局已结', gameover: '散局'
    }[G.phase] || '';
    inner.appendChild(el('div', 'tr-phase', phase));
    box.appendChild(inner);
    return box;
  }

  // 自己那一位（酒桌正下方，把环收口）
  function meSeatNode(G, p) {
    var seat = el('div', 'opp-seat seat-me');
    var box = el('div', 'me-seat' + (p.isBanker ? ' banker' : ''));
    box.appendChild(avatarNode('ms-avatar', p));
    var txt = el('div', 'ms-text');
    txt.appendChild(el('div', 'ms-name', '你'));
    txt.appendChild(el('div', 'ms-role',
      (p.isBanker ? '庄家' : '闲家') + ' · ' + Math.max(0, Math.round(p.hp * 10) / 10) + ' 杯'));
    box.appendChild(txt);
    seat.appendChild(box);
    return seat;
  }

  // 按「等弧长」把每位对手摆到椭圆酒桌四周：距离均匀，人少也铺满、人多不叠
  function arcPoints(a, b, t0, t1, N) {
    var pts = [], acc = [0], j, dx, dy;
    for (j = 0; j <= N; j++) {
      var t = t0 + (t1 - t0) * j / N;
      var x = Math.sin(t) * a, y = -Math.cos(t) * b;
      pts.push([x, y]);
      if (j > 0) {
        dx = x - pts[j - 1][0]; dy = y - pts[j - 1][1];
        acc.push(acc[j - 1] + Math.sqrt(dx * dx + dy * dy));
      }
    }
    return { pts: pts, acc: acc, total: acc[N] };
  }

  // 座位放大系数：按相邻两席的实际中心距反解，刚好不压住的最大缩放
  function fitScale(n, W, H, nw, nh, t0, t1) {
    if (n <= 1) return 1;
    var k = 1, it, arc, i, pts;
    for (it = 0; it < 6; it++) {
      var a = Math.max(20, W / 2 - nw * k / 2);
      var b = Math.max(20, H / 2 - nh * k / 2);
      arc = arcPoints(a, b, t0, t1, 240);
      pts = [];
      for (i = 0; i < n; i++) {
        var target = arc.total * (i + 0.5) / n;
        var idx = 0;
        while (idx < 240 && arc.acc[idx] < target) idx++;
        pts.push(arc.pts[idx]);
      }
      var lim = 1;
      for (i = 0; i < n; i++) {
        var p1 = pts[i], p2 = pts[(i + 1) % n];
        var dx = Math.abs(p1[0] - p2[0]), dy = Math.abs(p1[1] - p2[1]);
        var need = Math.max(dx / nw, dy / nh);   // 任一方向让开即可
        if (need < lim) lim = need;
      }
      var kk = Math.min(1, Math.max(0.5, lim * 0.995));
      kk = Math.min(kk, Math.max(0.5, (H - 24) / nh));
      if (Math.abs(kk - k) < 0.004) { k = kk; break; }
      k = kk;
    }
    return k;
  }

  // 量出座位里最大面板的尺寸（缩放前）
  function measureSeats(list) {
    var w = 0, h = 0;
    for (var i = 0; i < list.length; i++) {
      var b = list[i].firstChild;
      if (!b) continue;
      if (b.offsetWidth > w) w = b.offsetWidth;
      if (b.offsetHeight > h) h = b.offsetHeight;
    }
    return { w: w || 196, h: h || 140 };
  }

  function clearSeatPos(seats) {
    for (var i = 0; i < seats.length; i++) {
      seats[i].style.left = '';
      seats[i].style.top = '';
      seats[i].style.transform = '';
      seats[i].style.zIndex = '';
    }
  }

  function layoutSeats() {
    var host = $('opponents');
    if (!host) return;
    var seats = host.querySelectorAll('.opp-seat');
    if (!seats.length) return;
    var W = host.clientWidth, H = host.clientHeight;
    var grid = false;
    try { grid = window.getComputedStyle(host).display === 'grid'; } catch (e) { }
    // 手机网格 / 整齐排布兜底：位置交回 CSS 流式布局
    if (grid || host.classList.contains('grid-mode') || !W || !H) {
      clearSeatPos(seats);
      return;
    }
    var others = [], me = null, i;
    for (i = 0; i < seats.length; i++) {
      if (seats[i].className.indexOf('seat-me') >= 0) me = seats[i];
      else others.push(seats[i]);
    }
    var n = others.length;
    if (!n) return;

    var m = measureSeats(others);
    var nw = m.w, nh = m.h;
    var span = seatSpan(n);
    var t0 = -span / 2 * Math.PI / 180, t1 = span / 2 * Math.PI / 180;
    var k = fitScale(n, W, H, nw, nh, t0, t1);

    // V1.7.3 牌面可读优先：椭圆放不下时，先收紧面板（dense），仍不够就改用整齐排布，
    // 绝不把整张面板缩到字看不清
    if (k < MIN_SEAT_SCALE && !host.classList.contains('dense')) {
      host.classList.add('dense');
      m = measureSeats(others);
      nw = m.w; nh = m.h;
      k = fitScale(n, W, H, nw, nh, t0, t1);
    }
    if (k < MIN_SEAT_SCALE) {
      host.classList.add('grid-mode');
      clearSeatPos(seats);
      return;
    }
    host.classList.remove('grid-mode');

    var a = Math.max(20, W / 2 - nw * k / 2);
    var b = Math.max(20, H / 2 - nh * k / 2);
    var arc = arcPoints(a, b, t0, t1, 720);

    for (i = 0; i < n; i++) {
      var target = n === 1 ? arc.total / 2 : arc.total * (i + 0.5) / n;
      var idx = 0;
      while (idx < 720 && arc.acc[idx] < target) idx++;
      var cx = W / 2 + arc.pts[idx][0];
      var cy = H / 2 + arc.pts[idx][1];
      var bw = (others[i].firstChild && others[i].firstChild.offsetWidth) || nw;
      var bh = (others[i].firstChild && others[i].firstChild.offsetHeight) || nh;
      // 以座位中心定位：原点在左上角，transform-origin:0 0 缩放后正好居中
      others[i].style.transform = 'scale(' + k.toFixed(3) + ')';
      others[i].style.left = Math.round(cx - bw * k / 2) + 'px';
      others[i].style.top = Math.round(cy - bh * k / 2) + 'px';
      others[i].style.zIndex = Math.round(cy * 10);   // 靠前的座位压在上面
    }
    if (me) {
      var mw = me.firstChild && me.firstChild.offsetWidth ? me.firstChild.offsetWidth : 122;
      var mh = me.firstChild && me.firstChild.offsetHeight ? me.firstChild.offsetHeight : 40;
      me.style.left = Math.round(W / 2 - mw / 2) + 'px';
      me.style.top = Math.round(H - mh - 2) + 'px';
      me.style.zIndex = Math.round(H * 10) + 1;
    }
  }

  function oppNode(G, p, human) {
    var node = el('div', 'opp');
    node.dataset.idx = p.idx;
    if (p.isBanker) node.classList.add('banker');
    if (p.out) node.classList.add('out');

    // 头部
    var top = el('div', 'opp-top has-tip');
    top.appendChild(avatarNode('opp-avatar', p));
    attachPersonaHover(top, p);
    var meta = el('div', 'opp-meta');
    var nameRow = el('div', 'opp-name');
    nameRow.appendChild(el('span', null, p.name));
    if (p.personaText) nameRow.appendChild(el('span', 'persona', p.personaText));
    meta.appendChild(nameRow);
    meta.appendChild(statusRow(p));

    var ratio = p.hpMax ? p.hp / p.hpMax : 0;
    var pct = Math.max(0, Math.min(100, ratio * 100));
    var bar = el('div', 'bar');
    var fill = el('i');
    fill.style.width = pct + '%';
    if (ratio <= 0.3) fill.classList.add('danger');
    else if (ratio <= 0.5) fill.classList.add('warn');
    // 结算动画期间：血条从扣减前的位置平滑滑到新位置
    if (G.fx && G.fx.kind === 'settle' && G.fx.loserIdx === p.idx && G.fx.hpBefore != null && p.hpMax) {
      fill.classList.add('drop');
      fill.style.setProperty('--from', Math.max(0, Math.min(100, G.fx.hpBefore / p.hpMax * 100)) + '%');
    }
    bar.appendChild(fill);
    meta.appendChild(bar);
    var nums = el('div', 'opp-nums');
    nums.appendChild(el('span', null, '酒量 ' + p.hp + ' / ' + p.hpMax));
    nums.appendChild(el('span', null, '已喝 ' + (Math.round((p.hpMax - p.hp) * 10) / 10)));
    meta.appendChild(nums);
    top.appendChild(meta);
    node.appendChild(top);

    // 牌
    var row = el('div', 'opp-cards');
    // 庄家能看牌的两个时机：逐个决策（review）、为某个强杀闲家重摆（arrange + rearrangeFor）
    var bankerWatching = human.isBanker &&
      (G.phase === 'review' || (G.phase === 'arrange' && G.rearrangeFor != null));
    // V1.7.4 走水规则：走水＝盖牌求饶，牌对其他人一律盖着；
    // 只有庄家在决策阶段能看（走水 / 未决定），决定之后对所有人明牌。
    // 「杀」则连庄家也不给看，庄家只能盲选开 / 不开。
    var visible = p.revealed || (bankerWatching && p.declared !== 'kill');
    var peeking = !p.revealed && p.declared === 'flee' && bankerWatching;
    // 翻转动画只在「刚揭示」的那一次播放，后续重绘不再重复
    var revealKey = p.idx + ':' + (G.round || 0);
    var playReveal = !!(visible && p.revealed && !revealSeen[revealKey]);
    if (playReveal) revealSeen[revealKey] = true;
    var cards = [];
    if (p.cards && p.cards.length === 4) {
      cards = [p.slots.head[0] || p.cards[0], p.slots.head[1] || p.cards[1],
        p.slots.tail[0] || p.cards[2], p.slots.tail[1] || p.cards[3]];
    }
    if (p.out || !p.cards || p.cards.length !== 4) {
      for (var i = 0; i < 4; i++) row.appendChild(cardBack({ small: true }));
      row.style.opacity = p.out ? '.25' : '.6';
    } else {
      cards.forEach(function (c, i) {
        if (i === 2) {
          var gap = el('div');
          gap.style.width = '6px';
          row.appendChild(gap);
        }
        if (visible) {
          row.appendChild(cardNode(c, {
            small: true,
            jokerRank: p.jokerAs[c.id],
            reveal: playReveal
          }));
        } else {
          row.appendChild(cardBack({ small: true }));
        }
      });
    }
    node.appendChild(row);

    if (peeking) {
      node.appendChild(el('div', 'opp-peek', '庄家看牌中 · 决定后明牌'));
    }

    // 状态
    var st = el('div', 'opp-status');
    var txt = statusText(G, p);
    if (txt) st.appendChild(txt);
    node.appendChild(st);

    // 庄家（人类）的决策按钮
    if (human.isBanker && G.phase === 'review' && !p.isBanker && !p.out) {
      var box = el('div', 'opp-review');
      if (!p.decision) {
        if (p.declared === 'flee') {
          // V1.7.4：走水是盖牌求饶——庄家先看这手牌，再决定同意走水还是走杀，决定后明牌
          var b1 = el('button', 'go', '走 · 同意');
          b1.onclick = function () { Game.reviewDecide(p.idx, 'let'); };
          var b2 = el('button', 'danger', '走杀');
          b2.onclick = function () { Game.reviewDecide(p.idx, 'block'); };
          box.appendChild(b1); box.appendChild(b2);
          box.appendChild(el('div', 'review-tip', '对方牌已盖下，只有你能看；你决定之后才明牌'));
        } else if (p.declared === 'kill') {
          // 杀：闲家已盖牌；庄家可开 / 不开，也可以直接强杀（强制开牌 3 倍）
          var b3 = el('button', '', '不开 · 庄喝1倍');
          b3.onclick = function () { Game.reviewDecide(p.idx, 'noopen'); };
          var b4 = el('button', 'danger', '开 · 2倍');
          b4.onclick = function () { Game.reviewDecide(p.idx, 'open'); };
          var b7 = el('button', 'gold', '强杀 · 3倍');
          b7.onclick = function () { Game.reviewDecide(p.idx, 'strongkill'); };
          box.appendChild(b3); box.appendChild(b4); box.appendChild(b7);
          box.appendChild(el('div', 'review-tip', '对方已盖牌；强杀＝强制开牌按 3 倍'));
        } else if (p.declared === 'strongkill') {
          // 强杀：可以沿用原牌组直接应战，也可以单独换一套牌组（牌组 B / C）
          var b5 = el('button', 'danger', '应战 · 3倍');
          b5.onclick = function () { Game.reviewDecide(p.idx, 'compare'); };
          var b6 = el('button', 'blue', '重摆应战 · 3倍');
          b6.onclick = function () { Game.beginRearrange(p.idx); };
          box.appendChild(b5); box.appendChild(b6);
        } else {
          box.appendChild(el('button', 'ghost', '已认输'));
        }
      } else {
        var done = { let: '已放走', block: '已走杀', open: '已开牌', noopen: '已不开', compare: '已应战', allkill: '已全杀' };
        var label = done[p.decision] || '已应战';
        if (p.decision === 'compare' && p.declared === 'strongkill') {
          label = (human.vs && human.vs[p.idx]) ? '已换牌组应战 · 3倍' : '已应强杀 · 3倍';
        }
        if (p.decision === 'compare' && p.declared === 'surrender') label = '已认输 · 1倍';
        if (p.decision === 'compare' && p.bankerStrong) label = '已庄强杀 · 3倍';
        box.appendChild(el('button', 'ghost', label));
        box.lastChild.disabled = true;
        // 走不信转杀的闲家：庄家还可以再强杀一次（3 倍）
        if (p.decision === 'compare' && p.declared === 'kill' && p.doubt && !p.bankerStrong) {
          var b8 = el('button', 'danger', '强杀 · 3倍');
          b8.onclick = function () { Game.reviewDecide(p.idx, 'strongkill'); };
          box.appendChild(b8);
        }
      }
      node.appendChild(box);
    }

    return node;
  }

  function statusText(G, p) {
    var wrap = document.createDocumentFragment();
    if (p.out) { wrap.appendChild(el('span', 'tag surrender', '已退场')); return wrap; }
    if (p.isBanker) return wrap;
    if (!p.cards || !p.cards.length) { wrap.appendChild(el('span', 'tag wait', '等待发牌')); return wrap; }

    var map = { surrender: ['自杀', 'surrender'], flee: ['走水', 'flee'], kill: ['杀', 'kill'], strongkill: ['强杀', 'strongkill'] };
    if (p.declared) {
      var m = map[p.declared];
      wrap.appendChild(el('span', 'tag ' + m[1], m[0]));
    } else {
      wrap.appendChild(el('span', 'tag wait', '未决定'));
    }
    if (p.decision === 'let') wrap.appendChild(el('span', 'tag let', ' 放走'));
    if (p.decision === 'block') wrap.appendChild(el('span', 'tag kill', ' 走杀'));
    if (p.declared === 'flee' && !p.revealed && !p.decision) wrap.appendChild(el('span', 'tag flee', ' 盖牌'));
    if (p.decision === 'allkill') wrap.appendChild(el('span', 'tag kill', ' 全杀'));
    if (p.open === 'noopen') wrap.appendChild(el('span', 'tag kill', ' 不开'));
    else if (p.open === 'open') wrap.appendChild(el('span', 'tag let', ' 开牌'));
    if (p.declared === 'kill' && !p.open && !p.revealed) {
      wrap.appendChild(el('span', 'tag wait', ' 盖牌 · 待庄家决定'));
    }
    if (p.decision === 'compare' && p.declared === 'strongkill') {
      wrap.appendChild(el('span', 'tag kill', ' 应战'));
    }
    if (p.skipped) wrap.appendChild(el('span', 'tag wait', ' 未结算'));
    return wrap;
  }

  /* ==================== 我的面板 ==================== */
  function renderMe(G, event) {
    var p = G.human;
    var host = $('me-panel');
    host.dataset.idx = p.idx;
    host.innerHTML = '';

    // 玩家不需要六维属性：不挂 persona 悬停（属性只服务于电脑决策）
    var head = el('div', 'me-head');
    head.appendChild(avatarNode('me-avatar', p));

    var info = el('div', 'me-info');
    var nameRow = el('div', 'me-name');
    nameRow.appendChild(el('span', null, '你'));
    nameRow.appendChild(el('span', 'role ' + (p.isBanker ? 'banker' : 'player'), p.isBanker ? '庄家' : '闲家'));
    info.appendChild(nameRow);
    // V1.7.7：玩家面板不再显示临时状态（上头/醉意等只在对手面板与悬停详情里看）
    head.appendChild(info);

    var stam = el('div', 'me-stam');
    var ratio = p.hpMax ? p.hp / p.hpMax : 0;
    var pct = Math.max(0, Math.min(100, ratio * 100));
    var bar = el('div', 'bar');
    var fill = el('i');
    fill.style.width = pct + '%';
    if (ratio <= 0.3) fill.classList.add('danger');
    else if (ratio <= 0.5) fill.classList.add('warn');
    // 结算动画期间：血条从扣减前的位置平滑滑到新位置
    if (G.fx && G.fx.kind === 'settle' && G.fx.loserIdx === p.idx && G.fx.hpBefore != null && p.hpMax) {
      fill.classList.add('drop');
      fill.style.setProperty('--from', Math.max(0, Math.min(100, G.fx.hpBefore / p.hpMax * 100)) + '%');
    }
    bar.appendChild(fill);
    stam.appendChild(bar);
    var nums = el('div', 'nums');
    nums.appendChild(el('span', null, '酒量 ' + p.hp + ' / ' + p.hpMax + ' 杯'));
    var drank = Math.round((p.hpMax - p.hp) * 10) / 10;
    nums.appendChild(el('span', 'drank' + (drank > 0 ? ' me' : ' zero'), '已喝 ' + drank + ' 杯'));
    stam.appendChild(nums);
    head.appendChild(stam);

    if (p.confirmed && p.cards.length) head.appendChild(el('div', 'me-flag', '头尾已锁定'));
    host.appendChild(head);

    // 主体
    var body = el('div', 'me-body');

    var hand = el('div', 'hand-area');
    hand.appendChild(el('div', 'group-title', '手牌'));
    var row = el('div', 'card-row');
    if (p.reserve.length) {
      p.reserve.forEach(function (c) {
        row.appendChild(cardNode(c, {
          clickable: G.phase === 'arrange',
          draggable: G.phase === 'arrange',
          onClick: function () { Game.placeCard(c.id); }
        }));
      });
    } else {
      row.appendChild(el('div', 'hint', p.cards.length ? '牌已全部摆好' : '等待发牌'));
    }
    hand.appendChild(row);
    // 拖回手牌 = 取消摆放
    if (G.phase === 'arrange') {
      hand.ondragover = function (ev) { ev.preventDefault(); hand.classList.add('over'); };
      hand.ondragleave = function () { hand.classList.remove('over'); };
      hand.ondrop = function (ev) {
        ev.preventDefault();
        hand.classList.remove('over');
        Game.moveCard(ev.dataTransfer.getData('text/plain'), null);
      };
    }
    body.appendChild(hand);

    body.appendChild(buildSlotGroup(G, p, 'head', '头'));
    body.appendChild(buildSlotGroup(G, p, 'tail', '尾'));

    var actions = el('div', 'action-area');
    buildActions(G, p, actions);
    body.appendChild(actions);

    host.appendChild(body);
  }

  function buildSlotGroup(G, p, part, label) {
    var group = el('div', 'slot-group');
    group.appendChild(el('div', 'group-title', label));
    var row = el('div', 'slot-row');
    for (var i = 0; i < 2; i++) {
      var card = p.slots[part][i];
      var slot = el('div', 'slot');
      if (card) {
        slot.classList.add('filled');
        var node = cardNode(card, {
          jokerRank: card.kind === 'joker' ? p.jokerAs[card.id] : null,
          clickable: G.phase === 'arrange',
          draggable: G.phase === 'arrange',
          onClick: function (part, i) {
            return function () { Game.unplaceCard(part, i); };
          }(part, i)
        });
        slot.appendChild(node);
      }
      if (G.phase === 'arrange') {
        (function (part, i, slotEl) {
          slotEl.ondragover = function (ev) { ev.preventDefault(); slotEl.classList.add('over'); };
          slotEl.ondragleave = function () { slotEl.classList.remove('over'); };
          slotEl.ondrop = function (ev) {
            ev.preventDefault();
            slotEl.classList.remove('over');
            Game.moveCard(ev.dataTransfer.getData('text/plain'), part, i);
          };
        })(part, i, slot);
      }
      row.appendChild(slot);
    }
    group.appendChild(row);

    // 鬼牌点数选择
    var jokers = p.slots[part].filter(function (c) { return c && c.kind === 'joker'; });
    jokers.forEach(function (jc) {
      var line = el('div', 'joker-line');
      line.appendChild(el('span', null, '鬼牌→'));
      var sel = document.createElement('select');
      Deck.RANKS.forEach(function (r) {
        var o = document.createElement('option');
        o.value = r;
        o.textContent = r;
        if ((p.jokerAs[jc.id] || 'A') === r) o.selected = true;
        sel.appendChild(o);
      });
      sel.disabled = G.phase !== 'arrange';
      sel.onchange = function () { Game.setJokerRank(jc.id, sel.value); };
      line.appendChild(sel);
      group.appendChild(line);
    });

    var tag = el('div', 'combo-tag');
    if (p.combos) {
      var c = p.combos[part];
      tag.textContent = c.label + '（' + c.detail + '）';
    } else {
      tag.textContent = '—';
    }
    if (p.combos && !p.valid && part === 'head') {
      tag.classList.add('bad');
      tag.textContent = '头必须不小于尾';
    }
    group.appendChild(tag);
    return group;
  }

  /* ==================== 操作按钮 ==================== */
  function buildActions(G, p, host) {
    var actRow = el('div', 'act-row');
    var hint = el('div', 'hint');

    function addBtn(label, cls, fn, disabled) {
      var b = el('button', 'btn-act ' + (cls || ''), label);
      if (disabled) b.disabled = true;
      b.onclick = fn;
      actRow.appendChild(b);
      return b;
    }

    if (G.phase === 'idle') {
      addBtn('发 牌', 'gold', function () { Game.deal(); });
      hint.innerHTML = p.isBanker
        ? '你坐庄，先选好<b>本局下酒</b>值再发牌'
        : '选好<b>本局下酒</b>值后发牌';
    } else if (G.phase === 'arrange') {
      var ready = !!(p.combos && p.valid);
      var reFor = G.rearrangeFor != null ? G.players[G.rearrangeFor] : null;
      addBtn('自动摆牌', 'sm ghost', function () { Game.autoArrange(); }, !p.cards.length || p.confirmed);
      if (reFor) {
        // 重摆应战：这套牌只用于指定对手，确认后回到原流程
        addBtn('确认重摆', 'gold', function () { Game.confirmArrange(); }, !ready || p.confirmed);
        addBtn('放弃重摆', 'sm blue', function () { Game.cancelRearrange(); });
      } else if (p.isBanker) {
        addBtn('确认摆牌', 'gold', function () { Game.confirmArrange(); }, !ready || p.confirmed);
      } else {
        addBtn('自杀', 'red', function () { Game.declare('surrender'); }, !ready || p.confirmed);
        addBtn('走水', 'blue', function () { Game.declare('flee'); }, !ready || p.confirmed);
        addBtn('杀', 'red', function () { Game.declare('kill'); }, !ready || p.confirmed);
        addBtn('强杀', 'gold', function () { Game.declare('strongkill'); }, !ready || p.confirmed);
      }
      if (!p.cards.length) hint.textContent = '等待发牌';
      else if (reFor) hint.innerHTML = '为【<b>' + reFor.name + '</b>】重新摆牌：<b>确认重摆</b>后只用于这一次应战，其他对手仍用原牌组';
      else if (!p.combos) hint.innerHTML = '点手牌放进<b>头 / 尾</b>';
      else if (!p.valid) hint.innerHTML = '<b>头必须不小于尾</b>，调整一下';
      else if (p.isBanker) hint.innerHTML = '摆好后点<b>确认摆牌</b>，随后逐个看闲家的牌';
      else hint.innerHTML = '确认无误后选择：<b>自杀 / 走水 / 杀 / 强杀</b>';
    } else if (G.phase === 'review') {
      addBtn('全 杀（3倍）', 'red', function () { Game.allKill(); });
      hint.innerHTML = '逐个给闲家决定：<b>走 / 走杀</b>，对「杀」选 <b>开 / 不开</b> 或 <b>强杀（3倍）</b>；对闲家强杀可选 <b>应战</b> 或 <b>重摆应战</b>，也可以<b>全杀</b>';
    } else if (G.phase === 'resolving') {
      addBtn('对局进行中…', 'sm', null, true);
      if (!p.isBanker && p.declared === 'kill' && !p.open && !p.revealBlocked) {
        hint.innerHTML = '你的牌已<b>盖牌提交</b>，等庄家决定 <b>开 / 不开</b>……';
      } else {
        hint.textContent = '庄家正在逐个看牌';
      }
    } else if (G.phase === 'result' || G.phase === 'gameover') {
      addBtn('下一局', 'gold', function () { gotoNextRound(); });
      hint.textContent = '本局结束';
    }

    host.appendChild(actRow);
    host.appendChild(hint);
  }

  /* ==================== 舞台提示 ==================== */
  function renderStage(G, event) {
    var stage = $('stage');
    stage.innerHTML = '';
    var p = G.human;
    var txt = '';
    if (G.phase === 'idle') {
      txt = '第 <b>' + (G.round + 1) + '</b> 局准备中 · 本局下酒 <b>' + G.bet + ' 杯</b> · 点【发牌】开局';
    } else if (G.phase === 'arrange') {
      if (G.rearrangeFor != null) {
        var rf = G.players[G.rearrangeFor];
        txt = '为【<b>' + (rf ? rf.name : '') + '</b>】重新摆牌：确认后这套牌只用于这次应战（3倍），其他对手不受影响';
      } else {
        txt = p.isBanker
          ? '摆好头尾后点【确认摆牌】，庄家要面对 <b>' + Game.helpers.activeXs().length + '</b> 个闲家'
          : '摆好头尾，再选一个开局操作：<b>自杀 / 走水 / 杀 / 强杀</b>';
      }
    } else if (G.phase === 'resolving') {
      txt = '庄家【' + G.banker.name + '】正在逐个看牌、做决定……';
      if (G.lastSettle && G.lastSettle.loserIdx >= 0) {
        txt = '最近一笔：<b>' + G.lastSettle.xName + '</b> · ' + G.lastSettle.label +
          ' → ' + G.lastSettle.loserName + ' 喝 <b>' + G.lastSettle.cups + '</b> 杯（剩 ' +
          G.lastSettle.hpAfter + ' 杯）';
      }
    } else if (G.phase === 'review') {
      txt = '你是庄家：对「杀」选 <b>开 / 不开</b>（对方已盖牌）；走水的闲家牌已盖下、<b>只有你能看</b>，选 <b>走（同意）/ 走杀</b> 之后才明牌；强杀可 <b>应战 / 重摆应战</b>';
    } else if (G.phase === 'result') {
      txt = '第 ' + G.round + ' 局结束，看看谁喝了多少';
    } else if (G.phase === 'gameover') {
      txt = G.gameOver && G.gameOver.win ? '🏆 你赢下了这一桌' : '☠ 这一局到此为止';
    }
    if (G.phase !== 'result' && G.phase !== 'gameover') {
      var dot = el('div', 'pulse');
      stage.appendChild(dot);
    }
    var span = el('div');
    span.innerHTML = txt;
    stage.appendChild(span);
  }

  /* ---------- 终局：胜利 / 失败（喝咩了）---------- */
  function renderOver(G) {
    var g = G.gameOver || {};
    var win = !!g.win;
    var emoji = $('over-emoji');
    var art = $('over-art');
    if (emoji) {
      emoji.textContent = win ? '🏆' : '🍶';
      emoji.classList.toggle('lose', !win);
    }
    if (art) {
      art.hidden = win;
      if (!win && !art.dataset.built) {
        art.dataset.built = '1';
        art.innerHTML =
          '<svg viewBox="0 0 200 96" width="200" height="96" aria-label="喝趴下了">' +
          '<ellipse cx="100" cy="86" rx="78" ry="8" fill="rgba(0,0,0,.35)"/>' +
          '<rect x="24" y="70" width="152" height="7" rx="3.5" fill="#3b2f26"/>' +
          '<g fill="#c9a86b">' +
          '<circle cx="66" cy="64" r="12"/>' +
          '<rect x="74" y="58" width="52" height="16" rx="8"/>' +
          '<rect x="120" y="40" width="13" height="30" rx="6" transform="rotate(-32 126 55)"/>' +
          '<circle cx="143" cy="38" r="9"/>' +
          '</g>' +
          '<g fill="none" stroke="#f5c26b" stroke-width="3" stroke-linecap="round">' +
          '<path d="M38 52 q7 -9 14 0"/><path d="M48 40 q6 -8 12 0"/><path d="M60 31 q5 -7 10 0"/>' +
          '</g>' +
          '<g fill="#b8563f"><rect x="150" y="74" width="26" height="20" rx="6"/><rect x="156" y="66" width="14" height="10" rx="4"/></g>' +
          '</svg>';
      }
    }
    $('over-title').textContent = win ? '胜利' : '喝咩了';
    $('over-title').className = win ? 'win' : 'lose';
    var human = G.human;
    var summary = '最终酒量：你 ' + Math.max(0, Math.round(human.hp * 10) / 10) + ' / ' + human.hpMax + ' 杯 · 共 ' + G.round + ' 局';
    $('over-text').textContent = (win ? '你赢下了这一桌！' : '你被喝趴下了……') + ' ' + summary;
  }

  /* ==================== 战报 ==================== */
  function renderLog(G) {
    var host = $('log');
    var atBottom = host.scrollTop + host.clientHeight >= host.scrollHeight - 30;
    host.innerHTML = '';
    G.log.forEach(function (l) {
      host.appendChild(el('div', 'line ' + l.type, l.text));
    });
    if (G.log.length !== lastLogLen || atBottom) {
      host.scrollTop = host.scrollHeight;
      lastLogLen = G.log.length;
    }
  }

  /* ==================== 弹窗 ==================== */
  function renderModals(G, event) {
    // 选择弹窗
    if (G.prompt) {
      $('prompt-title').textContent = G.prompt.title || '提示';
      $('prompt-text').textContent = G.prompt.text || '';
      var acts = $('prompt-actions');
      acts.innerHTML = '';
      (G.prompt.options || []).forEach(function (opt) {
        var b = el('button', opt.cls || '', opt.label);
        b.onclick = function () { Game.resolveChoice(opt.value); };
        acts.appendChild(b);
      });
      setModal('modal-prompt', true);
    } else {
      setModal('modal-prompt', false);
    }

    // 结算
    var showResult = (G.phase === 'result' || G.phase === 'gameover') && !G.resultClosed;
    if (showResult) renderResult(G);
    setModal('modal-result', !!showResult);

    // 终局
    if (G.phase === 'gameover' && G.overClosed) renderOver(G);
    setModal('modal-over', G.phase === 'gameover' && !!G.overClosed);
  }

  /* ---------- 本局喝酒汇总表（只反映 人名 + 本次喝酒杯数） ---------- */
  function renderSummary(G) {
    var host = $('result-summary');
    if (!host) return;
    host.innerHTML = '';
    host.appendChild(el('div', 'rs-title', '本局喝酒汇总'));
    var evs = G.results || [];

    function pushRow(p, isB, cups, out, settled) {
      var row = el('div', 'rs-row');
      var nm = el('span', 'rs-name' + (p.isHuman ? ' me' : ''),
        (p.isHuman ? '你' : p.name) + '（' + (isB ? '庄' : '闲') + '）');
      row.appendChild(nm);
      var v;
      if (!settled) v = el('span', 'rs-cups aborted', '未结算');
      else if (cups > 0) v = el('span', 'rs-cups ' + (p.isHuman ? 'me' : 'ai') + (out ? ' out' : ''),
        '喝 ' + cups + ' 杯' + (out ? ' · 退场' : ''));
      else v = el('span', 'rs-cups zero', '不喝');
      row.appendChild(v);
      host.appendChild(row);
    }

    // 庄家：累计所有落在庄家头上的杯数
    var bCups = 0, bOut = false;
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].loserIdx === G.banker.idx) { bCups += evs[i].cups || 0; if (evs[i].outNow) bOut = true; }
    }
    pushRow(G.banker, true, bCups, bOut || G.banker.out, true);

    // 闲家：每人一条，未结算（庄家退场中止）单独标注
    G.players.forEach(function (p) {
      if (p.isBanker) return;
      var ev = null;
      for (var k = 0; k < evs.length; k++) if (evs[k].xIdx === p.idx) { ev = evs[k]; break; }
      var cups = (ev && ev.loserIdx === p.idx) ? (ev.cups || 0) : 0;
      var out = (ev && ev.outNow) || p.out;
      pushRow(p, false, cups, out, !!ev);
    });
  }


  /* ---------- 结算行：牌面对比（V1.7.8） ---------- */
  function rrPair(slots, joker) {
    var w = el('span', 'rr-pair');
    if (!slots) return w;
    slots.forEach(function (c) {
      if (c) w.appendChild(cardNode(c, { small: true, jokerRank: joker ? joker[c.id] : null }));
    });
    return w;
  }

  function rrCmpText(cmp) {
    if (cmp == null) return '';
    if (cmp > 0) return '闲家胜';
    if (cmp < 0) return '庄家胜';
    return '同点 · 庄家胜';
  }

  // 一行：头 [庄家两张 + 点数]  VS  [闲家两张 + 点数]  胜负
  // 不开（reveal === false）：头 [庄家两张 + 点数]  盖牌[背面×2]  未开牌
  function rrSide(ev, which) {
    var line = el('div', 'rr-side');
    line.appendChild(el('span', 'rr-tag', which === 'head' ? '头' : '尾'));
    var bSlots = ev.bSlots && ev.bSlots[which];
    var xSlots = ev.xSlots && ev.xSlots[which];
    var bLabel = which === 'head' ? ev.bHead : ev.bTail;
    var xLabel = which === 'head' ? ev.xHead : ev.xTail;
    var cmp = which === 'head' ? ev.headCmp : ev.tailCmp;

    var bGrp = el('span', 'rr-grp bank');
    bGrp.appendChild(rrPair(bSlots, ev.bJoker));
    bGrp.appendChild(el('span', 'rr-pt', bLabel == null ? '—' : bLabel));
    line.appendChild(bGrp);

    if (ev.reveal === false) {
      var backGrp = el('span', 'rr-grp hid');
      backGrp.appendChild(el('span', 'rr-pt', '盖牌'));
      for (var i = 0; i < 2; i++) backGrp.appendChild(cardBack({ small: true }));
      line.appendChild(backGrp);
      line.appendChild(el('span', 'rr-res muted', '未开牌'));
      return line;
    }

    line.appendChild(el('span', 'rr-vs', 'VS'));
    var xGrp = el('span', 'rr-grp idle');
    xGrp.appendChild(rrPair(xSlots, ev.xJoker));
    xGrp.appendChild(el('span', 'rr-pt', xLabel == null ? '—' : xLabel));
    line.appendChild(xGrp);
    line.appendChild(el('span', 'rr-res', rrCmpText(cmp)));
    return line;
  }

  function renderResult(G) {
    $('result-title').textContent = '第 ' + G.round + ' 局结算';
    var b = G.banker;
    var rb = $('result-banker');
    rb.innerHTML = '';
    var left = el('div');
    left.appendChild(el('div', 'rb-name', '庄家 · ' + b.name));
    var tags = el('div', 'rb-tags');
    if (b.combos) {
      tags.appendChild(el('span', null, '头 ' + b.combos.head.label));
      tags.appendChild(el('span', null, '尾 ' + b.combos.tail.label));
      if (Game.helpers.isWaterFish(b.combos)) tags.appendChild(el('span', null, '水鱼'));
      if (Game.helpers.isDoubleZero(b.combos)) tags.appendChild(el('span', null, '00'));
    }
    left.appendChild(tags);
    rb.appendChild(left);
    var cards = el('div', 'rb-cards');
    if (b.cards.length === 4) {
      [b.slots.head[0], b.slots.head[1], b.slots.tail[0], b.slots.tail[1]].forEach(function (c) {
        if (c) cards.appendChild(cardNode(c, { small: true, jokerRank: b.jokerAs[c.id] }));
      });
    }
    rb.appendChild(cards);

    var list = $('result-list');
    list.innerHTML = '';
    (G.results || []).forEach(function (ev) {
      var row = el('div', 'result-row ' + (ev.loserIdx < 0 ? '' : (ev.xWins ? 'win' : 'lose')));
      var nm = el('div', 'rr-name');
      nm.appendChild(el('span', null, ev.xName));
      nm.appendChild(el('small', null, ev.label + (ev.mult ? ' · ' + ev.mult + '倍' : '')));
      row.appendChild(nm);

      var mid = el('div', 'rr-mid');
      var txt = ev.text || (window.Format ? Format.build(ev) : { head: '', tail: '', result: '' });
      if (ev.bSlots && ev.xSlots) {
        // V1.7.8：直接摆牌面对比，点数只作为小标注；不开则显示盖牌
        mid.appendChild(rrSide(ev, 'head'));
        mid.appendChild(rrSide(ev, 'tail'));
      } else {
        var lines = [];
        if (txt.head) lines.push(txt.head);
        if (txt.tail) lines.push(txt.tail);
        var t = lines.map(function (s) {
          return s.replace(/^头：/, '<b>头</b>：').replace(/^尾：/, '<b>尾</b>：');
        }).join('<br>');
        if (!t) t = '<span style="opacity:.5">未开牌 · 牌面不揭示</span>';
        mid.innerHTML = t;
      }
      if (ev.note) mid.appendChild(el('span', 'badge-note', ev.note));
      var resEl = el('div', 'rr-result', txt.result.replace(/^结果：/, ''));
      resEl.style.color = ev.loserIdx < 0 ? '#9faeaa' : (ev.xWins ? '#8ee2b6' : '#ff9b8f');
      mid.appendChild(resEl);
      row.appendChild(mid);

      var c = window.Format ? Format.cupsBySide(ev) : { b: 0, x: 0 };
      // 颜色区分：玩家=金黄、AI=暗红、不喝=绿灰、退场=警示红
      var loserIsMe = ev.loserIdx === G.human.idx;
      var cupCls = 'rr-cups';
      if (!ev.cups) cupCls += ' zero';
      else cupCls += loserIsMe ? ' me' : ' ai';
      if (ev.outNow) cupCls += ' out';
      var cupTxt = ev.loserIdx < 0
        ? '双方不喝'
        : (loserIsMe ? '你' : ev.loserName) + (ev.cups > 0 ? ' 喝 ' + ev.cups + ' 杯' : ' 不喝');
      var cups = el('div', cupCls, cupTxt);
      cups.title = '庄家 ' + (c.b ? c.b + ' 杯' : '不喝') + ' ／ 闲家 ' + (c.x ? c.x + ' 杯' : '不喝');
      row.appendChild(cups);
      list.appendChild(row);
    });

    renderSummary(G);

    var last = G.lastSettle;
    $('result-tip').textContent = G.phase === 'gameover'
      ? '对局结束 · 下酒值 ' + G.bet + ' 杯'
      : (last && last.loserIdx >= 0
        ? '最近一笔：' + last.loserName + ' 喝 ' + last.cups + ' 杯 · 剩 ' + last.hpAfter + ' 杯 ｜ 底杯 ' + G.bet
        : '下酒值 ' + G.bet + ' 杯');    $('btn-next-round').textContent = G.phase === 'gameover' ? '查看结局' : '下一局';
  }

  /* ==================== V1.3 人物六角图与状态提示 ==================== */
  function statusRow(p) {
    var row = el('div', 'st-row');
    Status.list(p).forEach(function (s) {
      var ic = el('span', 'st-icon', s.icon + s.left);
      ic.title = p.personaHidden
        ? '状态未知'
        : s.name + ' · 剩 ' + s.left + ' 回合' + (s.stacks > 1 ? ' ×' + s.stacks : '') + '\n' + s.desc;
      row.appendChild(ic);
    });
    return row;
  }

  function attachPersonaHover(node, p) {
    node.addEventListener('mouseenter', function (e) { showTip(p, e); });
    node.addEventListener('mousemove', moveTip);
    node.addEventListener('mouseleave', hideTip);
  }

  function showTip(p, e) {
    var tip = $('persona-tip');
    var html = '<div class="pt-title">' + p.name + ' · ' + (p.personaName || '') +
      (p.personaHidden ? '<span class="pt-lock">隐藏</span>' : '') + '</div>';
    html += Radar.render(p, { size: 168, showValues: true });
    html += '<div class="pt-st">';
    var list = Status.list(p);
    if (p.personaHidden) html += '状态未知';
    else if (!list.length) html += '暂无临时状态';
    else list.forEach(function (s) {
      html += '<div>' + s.icon + ' ' + s.name + ' · 剩 ' + s.left + ' 回合 — ' + s.desc + '</div>';
    });
    html += '</div>';
    if (p.desc && !p.personaHidden) html += '<div class="pt-desc">' + p.desc + '</div>';
    tip.innerHTML = html;
    tip.classList.add('show');
    moveTip(e);
  }

  function moveTip(e) {
    var tip = $('persona-tip');
    if (!tip.classList.contains('show')) return;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    var x = e.clientX + 16, y = e.clientY + 16;
    if (x + w > window.innerWidth - 8) x = e.clientX - w - 16;
    if (y + h > window.innerHeight - 8) y = window.innerHeight - h - 8;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function hideTip() { $('persona-tip').classList.remove('show'); }

  /* ==================== 动画层（纯表现） ==================== */
  function renderFx(G) {
    var layer = $('fx-layer');
    if (!layer) return;
    var table = document.querySelector('.table-area');
    if (table) table.classList.remove('shake');
    layer.innerHTML = '';
    var f = G.fx;
    // 有飘字时把桌心的局况与夜宵虚化，避免大字压住小字（v1.6.1）
    var roundEl = document.querySelector('.table-round');
    if (roundEl) roundEl.classList.toggle('is-quiet', !!f);
    if (!f) return;

    if (f.tone === 'strong' && table) {
      void table.offsetWidth;
      table.classList.add('shake');
    }

    // 高亮本次动作的当事人
    if (f.xIdx != null) {
      var who = document.querySelector('[data-idx="' + f.xIdx + '"]');
      if (who) who.classList.add('fx-active');
    }

    // 酒杯飞向喝酒的人
    if (f.kind === 'settle' && f.loserIdx >= 0) {
      var anchor = document.querySelector('[data-idx="' + f.loserIdx + '"]');
      if (anchor) {
        var lr = layer.getBoundingClientRect();
        var ar = anchor.getBoundingClientRect();
        // V1.7.11：#app 可能整体缩放，rect 是缩放后的设备像素，要换算回层内坐标
        var zz = ZOOM.applied || 1;
        var cup = el('div', 'fx-cup', '🍺');
        cup.style.left = Math.round((ar.left - lr.left) / zz + (ar.width / zz) / 2 - 16) + 'px';
        cup.style.top = Math.round((ar.top - lr.top) / zz + 4) + 'px';
        layer.appendChild(cup);
      }
    }

    var box = el('div', 'fx-box ' + (f.tone || ''));
    if (f.text) box.appendChild(el('div', 'fx-text', f.text));
    if (f.sub) box.appendChild(el('div', 'fx-sub', f.sub));
    if (f.kind === 'settle') {
      // 只写「XX 喝 N 杯 / XX 不喝」，绝不出现 -3 杯 · 3倍 这类看不懂的格式
      var hit = f.float || (f.loserIdx >= 0
        ? (f.loserName || '') + (f.cups > 0 ? ' 喝 ' + f.cups + ' 杯' : ' 不喝')
        : '双方不喝');
      var drinks = f.loserIdx >= 0 && f.cups > 0;
      var hitNode = el('div', 'fx-hit' + (drinks ? (f.loserIdx === G.human.idx ? ' me' : ' ai') : ' zero'), hit);
      box.appendChild(hitNode);
      // 倍率与底杯放到次级小字，说明「这几杯是怎么算出来的」
      if (f.label) {
        var sub = f.label + (f.mult > 1 ? ' · ' + f.mult + ' 倍底杯' : '');
        if (f.bet) sub += '（底杯 ' + f.bet + ' 杯）';
        box.appendChild(el('div', 'fx-sub', sub));
      }
    }
    layer.appendChild(box);

    if (f.outNow) {
      layer.appendChild(el('div', 'fx-out', (f.loserName || '') + ' 退场'));
    }
  }

  function gotoNextRound() {
    var G = Game.state;
    if (!G) return;
    if (G.phase === 'gameover') {
      G.resultClosed = true;
      G.overClosed = true;
      renderModals(G, 'over');
      return;
    }
    if (G.phase === 'result') {
      G.resultClosed = true;
      Game.nextRound();
    }
  }

  /* ==================== 事件绑定 ==================== */
  function bind() {
    $('btn-start').onclick = function () {
      Game.start({
        playerCount: cfg.playerCount,
        decks: cfg.decks,
        humanIsBanker: cfg.humanIsBanker,
        hp: cfg.hp
      });
      applyAnim();
    };

    $('btn-anim').onclick = function () {
      animMode = (animMode + 1) % ANIM_MODES.length;
      applyAnim();
    };

    $('btn-view').onclick = function () {
      setView(viewMode === 'mobile' ? 'desktop' : 'mobile');
    };

    $('btn-zoom').onclick = cycleZoom;

    $('btn-fast').onclick = function () {
      fastMode = !fastMode;
      applyFast();
    };

    // 酒量范围：输入即校验（失焦/回车），恢复默认按钮
    ['hp-xs-min', 'hp-xs-max', 'hp-bk-min', 'hp-bk-max'].forEach(function (id) {
      var inp = $(id);
      if (!inp) return;
      inp.onchange = readHpInputs;
      inp.onblur = readHpInputs;
      inp.onkeydown = function (e) { if (e.key === 'Enter') readHpInputs(); };
    });
    $('btn-hp-reset').onclick = function () {
      cfg.hp = { xsMin: 15, xsMax: 40, bkMin: 40, bkMax: 65 };
      syncHpInputs();
      refreshStart();
    };

    // 说明弹窗：简易版 / 详细版
    var tabs = document.querySelectorAll('.rules-tab');
    for (var ti = 0; ti < tabs.length; ti++) {
      (function (btn) {
        btn.onclick = function () { setRulesTab(btn.dataset.tab); };
      })(tabs[ti]);
    }

    $('btn-rules').onclick = function () { setRulesTab('simple'); setModal('modal-rules', true); };
    $('btn-rules-start').onclick = function () { setRulesTab('simple'); setModal('modal-rules', true); };

    $('btn-restart').onclick = function () {
      if (confirm('确定重新开始？当前对局进度会清空。')) {
        Game.relaunch();
      }
    };

    // v1.7.0 移动端战报抽屉：右侧把手开合，遮罩 / ✕ / Esc 关闭
    function closeLog() { $('screen-game').classList.remove('log-open'); }
    $('btn-log').onclick = function () { $('screen-game').classList.toggle('log-open'); };
    $('btn-log-close').onclick = closeLog;
    $('log-mask').onclick = closeLog;

    $('btn-next-round').onclick = function () { gotoNextRound(); };

    $('btn-again').onclick = function () {
      setModal('modal-over', false);
      Game.relaunch();
    };

    var closers = document.querySelectorAll('[data-close]');
    for (var i = 0; i < closers.length; i++) {
      (function (btn) {
        btn.onclick = function () { setModal(btn.dataset.close, false); };
      })(closers[i]);
    }
  }

  /* ==================== 启动 ==================== */
  buildStartOptions();
  buildBetOptions();
  bind();
  syncHpInputs();
  applyView();
  applyFast();
  Game.listen(onState);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      setModal('modal-rules', false);
      setModal('modal-result', false);
      $('screen-game').classList.remove('log-open');
    }
  });

  // 窗口尺寸变化后重新计算缩放并重新围坐（等弧长布局依赖容器实际尺寸）
  var seatResizeTimer = null;
  window.addEventListener('resize', function () {
    applyZoom();                      // 自适应比例跟着窗口走（版心尺寸变了）
    clearTimeout(seatResizeTimer);
    seatResizeTimer = setTimeout(layoutSeats, 120);
  });

  // 容器尺寸被其它因素改变（顶栏换行、字号加载、抽屉展开）时也重排一次，避免座位叠住
  if (window.ResizeObserver) {
    try {
      var seatBox = { w: 0, h: 0 };
      var roHost = $('opponents');
      if (roHost) {
        new ResizeObserver(function () {
          var w = roHost.clientWidth, h = roHost.clientHeight;
          if (Math.abs(w - seatBox.w) < 2 && Math.abs(h - seatBox.h) < 2) return;
          seatBox.w = w; seatBox.h = h;
          layoutSeats();
        }).observe(roHost);
      }
    } catch (e) { }
  }

  /* ==================== v1.7.1 exe 页面心跳 ====================
     仅当服务端是 exe 启动器（/__heartbeat 返回 204）时启用；
     普通静态服务器 / file:// 下不启用。网页全部关闭后 exe 自动退出。 */
  (function () {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    var pageId = 'p' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    var started = false;
    function send(path) {
      try {
        var x = new XMLHttpRequest();
        x.open('GET', path, true);
        x.send();
      } catch (e) { }
    }
    function start() {
      if (started) return;
      started = true;
      send('/__hello?id=' + pageId);
      setInterval(function () { send('/__heartbeat?id=' + pageId); }, 2000);
      window.addEventListener('pageshow', function () { send('/__hello?id=' + pageId); }); // bfcache 恢复重新登记
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) send('/__heartbeat?id=' + pageId); // 回到前台立刻补一次，防后台节流被误判掉线
      });
      function bye() {
        try {
          if (navigator.sendBeacon) { navigator.sendBeacon('/__bye?id=' + pageId); return; }
        } catch (e) { }
        send('/__bye?id=' + pageId);
      }
      window.addEventListener('pagehide', bye);
      window.addEventListener('beforeunload', bye); // 双保险：个别内核只触发其一
    }
    // 探测：exe 对 /__ping 总是 204；普通静态服务器为 404 → 不启用
    try {
      var probe = new XMLHttpRequest();
      probe.open('GET', '/__ping', true);
      probe.onreadystatechange = function () {
        if (probe.readyState === 4 && probe.status === 204) start();
      };
      probe.send();
    } catch (e) { }
  })();

  // 让外部（game.js 的 resultClosed 重置）保持简单：每次发牌重置
  var _origDeal = Game.deal;
  Game.deal = function () {
    var G = Game.state;
    if (G) { G.resultClosed = false; G.overClosed = false; }
    _origDeal();
  };
})(window);

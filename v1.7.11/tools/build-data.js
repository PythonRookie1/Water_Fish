/* ============================================================
 *  V1.3.1 离线数据构建（Node 一次性运行，不属于运行时）
 *  产出：
 *    data/handScoreTable.json / .js   key -> "bal,def,t00"（0~1000 整数）
 *    data/pairPowerDist.json  / .js   两张组合最优牌力分布（分位计算用）
 *    data/data.js                     personas + statuses + actionCases 运行时打包
 *
 *  评分与运行期完全一致：直接复用 modules/placement.js 的指标与策略公式，
 *  避免构建与运行两套算法漂移。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
global.window = global;
require('../js/cards.js');

const OUT = path.join(__dirname, '..', 'data');
const deck = Deck.build(1);           // 54 种牌面类型（含大小王）
const N = deck.length;
const t0 = Date.now();
const log = (s) => console.log('[' + ((Date.now() - t0) / 1000).toFixed(1) + 's] ' + s);

/* ---------- 1. 两张组合的最优牌力分布 ---------- */
function sideBestPower(a, b) {
  const oa = a.kind === 'joker' ? Deck.RANKS : [null];
  const ob = b.kind === 'joker' ? Deck.RANKS : [null];
  let best = -1;
  for (const ra of oa) for (const rb of ob) {
    const c = Deck.makeCombo(Deck.effective(a, ra), Deck.effective(b, rb));
    if (c.power > best) best = c.power;
  }
  return best;
}

const dist = [];
for (let i = 0; i < N; i++) for (let j = i; j < N; j++) dist.push(sideBestPower(deck[i], deck[j]));
dist.sort((a, b) => a - b);
log('两张组合分布构建完成：' + dist.length + ' 项');

function pct(p) {
  let lo = 0, hi = dist.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (dist[m] < p) lo = m + 1; else hi = m; }
  const less = lo;
  let k = lo;
  while (k < dist.length && dist[k] === p) k++;
  return (less + 0.5 * (k - less)) / dist.length;
}

/* ---------- 2. 复用运行期摆牌策略模块 ---------- */
global.HandScore = { pct: pct };
require('../modules/placement.js');
const Placement = global.Placement;

/* ---------- 3. 四张手牌（多重集合）穷举 ---------- */
const sig = (c) => c.kind === 'joker' ? (c.joker === 'big' ? 'BJ' : 'SJ') + 'J' : c.rank + c.suit;
const handKey = (cards) => cards.map(sig).sort().join('|');

const table = {};
let done = 0;
const chosen = [];
const enc = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1000);

(function rec(start) {
  if (chosen.length === 4) {
    const cards = chosen.map((i) => deck[i]);
    const bal = Placement.choose(cards, { policy: 'balanced', allowTactical00: false }).score;
    const def = Placement.choose(cards, { policy: 'defend', allowTactical00: false }).score;
    const t00 = Placement.choose(cards, { policy: 'tactical00', allowTactical00: true }).score;
    table[handKey(cards)] = enc(bal) + ',' + enc(def) + ',' + enc(t00);
    done++;
    if (done % 40000 === 0) log('已穷举手牌 ' + done);
    return;
  }
  for (let i = start; i < N; i++) { chosen.push(i); rec(i); chosen.pop(); }
})(0);
log('手牌穷举完成：' + done + ' 个签名');

/* ---------- 4. 写文件 ---------- */
function writeJson(name, obj) {
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(obj));
}
function writeJs(name, globalName, obj) {
  fs.writeFileSync(path.join(OUT, name + '.js'),
    '/* 本文件由 tools/build-data.js 生成，请勿手改 */\nwindow.' + globalName + ' = ' + JSON.stringify(obj) + ';\n');
}

writeJson('handScoreTable', table);
writeJs('handScoreTable', 'HAND_SCORE_TABLE', table);
writeJson('pairPowerDist', dist);
writeJs('pairPowerDist', 'PAIR_POWER_DIST', dist);

const data = {
  personas: JSON.parse(fs.readFileSync(path.join(OUT, 'personas.json'), 'utf8')),
  statuses: JSON.parse(fs.readFileSync(path.join(OUT, 'statuses.json'), 'utf8')),
  actionCases: JSON.parse(fs.readFileSync(path.join(OUT, 'actionCases.json'), 'utf8'))
};
writeJs('data', 'DATA', data);

log('全部产出完成');
for (const f of ['handScoreTable.json', 'handScoreTable.js', 'pairPowerDist.js', 'data.js']) {
  const st = fs.statSync(path.join(OUT, f));
  console.log('  ' + f + '  ' + (st.size / 1024 / 1024).toFixed(2) + ' MB');
}

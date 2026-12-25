/* 生成 mobile.css：把 responsive.css 里的手机 @media 规则转成
 * body.force-mobile 前缀的类选择器，供「强制移动模式」在宽屏下也生效。 */
const fs = require('fs');
const css = fs.readFileSync('responsive.css', 'utf8');
const marker = 'V1.3.4 手机比例适配';
const idx = css.indexOf(marker);
if (idx < 0) { console.error('marker not found'); process.exit(1); }
const seg = css.slice(css.indexOf('/*', idx));

const lines = seg.split('\n');
const out = [];
let inMedia = false;
let inComment = false;   // 跨行 /* ... */ 状态：续行若泄漏为孤立文本会破坏后续规则解析
for (let raw of lines) {
  const line = raw.replace(/\r$/, '');
  if (/^@media/.test(line.trim())) { inMedia = true; continue; }
  if (inMedia && line === '}') { inMedia = false; continue; }
  if (!inMedia) continue;

  // 剥离 /* ... */ 注释（含跨行与行内）
  let clean = line;
  if (inComment) {
    const end = clean.indexOf('*/');
    if (end < 0) continue;
    clean = clean.slice(end + 2);
    inComment = false;
  }
  let guard = 0;
  while (clean.indexOf('/*') >= 0 && guard++ < 10) {
    const start = clean.indexOf('/*');
    const end = clean.indexOf('*/', start + 2);
    if (end >= 0) { clean = clean.slice(0, start) + clean.slice(end + 2); }
    else { clean = clean.slice(0, start); inComment = true; }
  }

  const trimmed = clean.trim();
  if (!trimmed) continue;

  if (/\{\s*$/.test(trimmed) || /\{.*\}/.test(trimmed)) {
    // 选择器行（可能单行规则）
    const braceIdx = trimmed.indexOf('{');
    let sel = trimmed.slice(0, braceIdx).trim();
    const rest = trimmed.slice(braceIdx);
    if (/^html\s*,\s*body$/.test(sel)) {
      out.push('body.force-mobile ' + rest);
      continue;
    }
    sel = sel.split(',').map(s => 'body.force-mobile ' + s.trim()).join(', ');
    out.push(sel + ' ' + rest);
  } else {
    out.push(trimmed);
  }
}

const header = '/* 本文件由 tools/build-mobile-css.js 生成：强制移动模式样式（body.force-mobile）\n' +
  '   与 styles.css 中 V1.3.4 手机 @media 规则一一对应。修改手机样式请先改 styles.css 再重跑本脚本。 */\n\n' +
  '/* 宽屏强制移动模式时，画面限宽居中，模拟手机比例 */\n' +
  'body.force-mobile .start-wrap,\n' +
  'body.force-mobile .game-body { max-width: 480px; margin-left: auto; margin-right: auto; width: 100%; }\n' +
  'body.force-mobile .topbar { flex-wrap: wrap; }\n' +
  'body.force-mobile .game-body { grid-template-columns: minmax(0, 1fr); }\n\n';
fs.writeFileSync('mobile.css', header + out.join('\n') + '\n');
console.log('mobile.css 生成，规则行数: ' + out.length);

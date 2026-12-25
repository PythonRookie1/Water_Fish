#!/usr/bin/env node
/**
 * 工具②：生成「可直接上传到 GitHub」的完整可运行项目文件夹
 *
 * 用法（在项目根目录执行）：
 *   node tools/github-pack/build-github.js              # 生成 release/<版本号>/
 *   node tools/github-pack/build-github.js --with-exe   # 同时带上两个 exe（体积大，默认不带）
 *
 * 产物：release/vX.Y.Z/
 *   ├── index.html / styles.css / responsive.css / mobile.css   游戏入口与样式
 *   ├── js/ modules/ data/ assets/                              运行时全部依赖
 *   ├── docs/ tools/ README.md / start_server.py                文档与本地服务
 *   ├── .gitignore                                              防止把构建产物提交上去
 *   └── MANIFEST.txt                                            文件数/大小/哈希，上传前对账
 *
 * 明确排除：versions/（历史备份，可达数百 MB）、release/、*.exe、日志与缓存
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const withExe = process.argv.includes('--with-exe');

// 进包的内容（相对根目录）
const INCLUDE = [
  'index.html', 'styles.css', 'responsive.css', 'mobile.css',
  'start_server.py', 'README.md',
  'js', 'modules', 'data', 'assets', 'docs', 'tools'
];

// 任何层级下都排除
const EXCLUDE_NAMES = new Set([
  '__pycache__', '.screenshots', '.trae-html-share-packages',
  '.git', 'node_modules', 'release', 'versions'
]);
const EXCLUDE_EXT = new Set(['.log', '.tmp']);
const EXE_EXT = new Set(['.exe']);

function readVersion() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/v(\d+\.\d+\.\d+)/);
  if (!m) throw new Error('index.html 里找不到版本号（形如 v1.7.9）');
  return 'v' + m[1];
}

const version = readVersion();
const outDir = path.join(ROOT, 'release', version);

function clean(dir) {
  if (fs.existsSync(dir)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (e) {
      // 目录正被占用（例如里面有正在运行的服务）：退化为逐个删子项
      console.warn('  目录被占用，改为逐项清理：' + path.basename(dir));
      for (const name of fs.readdirSync(dir)) {
        try { fs.rmSync(path.join(dir, name), { recursive: true, force: true }); } catch (e2) { }
      }
    }
  }
  fs.mkdirSync(dir, { recursive: true });
}

const manifest = [];

function copyFile(src, dstRel) {
  const dst = path.join(outDir, dstRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  const buf = fs.readFileSync(dst);
  manifest.push({
    file: dstRel.replace(/\\/g, '/'),
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)
  });
}

function walk(srcDir, relBase) {
  for (const name of fs.readdirSync(srcDir)) {
    if (EXCLUDE_NAMES.has(name)) continue;
    const abs = path.join(srcDir, name);
    const rel = relBase ? relBase + '/' + name : name;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      walk(abs, rel);
      continue;
    }
    const ext = path.extname(name).toLowerCase();
    if (EXCLUDE_EXT.has(ext)) continue;
    if (EXE_EXT.has(ext) && !withExe) continue;
    copyFile(abs, rel);
  }
}

clean(outDir);

for (const item of INCLUDE) {
  const abs = path.join(ROOT, item);
  if (!fs.existsSync(abs)) {
    console.warn('  跳过（不存在）：' + item);
    continue;
  }
  const st = fs.statSync(abs);
  if (st.isDirectory()) walk(abs, item);
  else copyFile(abs, item);
}

// 两个 exe 在根目录，按需额外收进来
if (withExe) {
  for (const f of fs.readdirSync(ROOT)) {
    if (/\.exe$/i.test(f)) copyFile(path.join(ROOT, f), f);
  }
}

// .gitignore：让 clone 下来的人不会把构建产物、备份目录提交上去
fs.writeFileSync(path.join(outDir, '.gitignore'), [
  '# 构建产物 / 本地文件',
  '*.exe',
  'release/',
  'versions/',
  '*.log',
  '__pycache__/',
  '.screenshots/',
  '.trae-html-share-packages/',
  '.DS_Store',
  'Thumbs.db',
  ''
].join('\n'), 'utf8');

// MANIFEST：上传前可对照校验
manifest.sort((a, b) => a.file.localeCompare(b.file));
const total = manifest.reduce((s, x) => s + x.bytes, 0);
fs.writeFileSync(path.join(outDir, 'MANIFEST.txt'), [
  '# 水鱼 · 夜宵局 ' + version + ' 发布包清单',
  '# 生成时间：' + new Date().toISOString(),
  '# 文件数：' + manifest.length + '　合计：' + (total / 1048576).toFixed(2) + ' MB',
  '# 用法：解压后双击 index.html，或 python start_server.py 后访问 http://127.0.0.1:8123/',
  '',
  manifest.map(x => x.sha256 + '  ' + String(x.bytes).padStart(9) + '  ' + x.file).join('\n'),
  ''
].join('\n'), 'utf8');

console.log('GitHub 上传文件夹已生成：release/' + version + '/');
console.log('  文件数：' + manifest.length + '　合计：' + (total / 1048576).toFixed(2) + ' MB');
console.log('  附带：.gitignore、MANIFEST.txt' + (withExe ? '、两个 exe' : '（未含 exe）'));
console.log('  排除：versions/（历史备份）、release/、*.exe' + (withExe ? '' : '、日志与缓存'));
console.log('  下一步：把该目录内容整体推送到 GitHub 仓库即可直接运行');

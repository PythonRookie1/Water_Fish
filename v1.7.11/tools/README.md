# 工具说明（tools/）

项目里所有"每次发版都要跑一遍"的脚本都放在这里。日常只需要用到**两个工具**，各自都能双击运行。

---

## 一、工具① 打包两个 exe

**目录**：`tools/exe-pack/`

| 运行方式 | 操作 |
|---|---|
| 双击（推荐） | 双击 `tools/exe-pack/双击-打包EXE.bat` |
| 命令行 | 在项目根目录执行下面这行 |

```powershell
powershell -ExecutionPolicy Bypass -File tools\exe-pack\build-exe.ps1
```

### 它做什么

1. 从 `index.html` 读出当前版本号（形如 `v1.7.9`）
2. 调用编译引擎 `tools/launcher/build.ps1`，用 Windows 自带 .NET Framework 编译
3. 校验产物并打印版本、大小、生成时间

### 产物（在**项目根目录**，不在 tools 里）

| 文件 | 效果 |
|---|---|
| `水鱼夜宵局.exe` | 双击 → 本地服务（默认 8123）→ 默认浏览器打开游戏 |
| `水鱼夜宵局手机版.exe` | 双击 → 430×932 手机尺寸独立窗口（Edge app 模式，8124） |

单个约 22 MB，资源全部内嵌，可复制到任意 Win10/11 电脑直接运行；关闭游戏网页后程序会自动退出。

### 成功输出长这样

```
=== 水鱼 · 夜宵局  v1.7.9  exe 打包 ===

OK  水鱼夜宵局.exe  22.4 MB  （内嵌资源 39 个）
OK  水鱼夜宵局手机版.exe  22.4 MB  （内嵌资源 39 个）

  完成：v1.7.9 两个 exe 已生成在项目根目录
```

---

## 二、工具② 生成 GitHub 上传文件夹

**目录**：`tools/github-pack/`

| 运行方式 | 操作 |
|---|---|
| 双击（推荐） | 双击 `tools/github-pack/双击-生成GitHub上传包.bat` |
| 命令行 | 在项目根目录执行下面两行之一 |

```powershell
node tools\github-pack\build-github.js              # 默认不带 exe（推荐，包小）
node tools\github-pack\build-github.js --with-exe   # 连两个 exe 一起打进去（体积翻倍）
```

### 它做什么

把"运行时真正需要的东西"拷成一个独立文件夹，让 clone / 下载的人不用碰 `versions/` 那几百 MB 历史备份。

### 产物位置

```
<项目根目录>\release\<当前版本号>\
例如：d:\Xingjian_Project\Working_Man\Game\Water_Fish\release\v1.7.9\
```

内容结构：

```
release/v1.7.9/
├── index.html                 ← 双击即可运行
├── styles.css
├── responsive.css
├── mobile.css
├── js/                        ← cards / ai / game / ui
├── modules/                   ← persona / status / hand-score / placement / decision / format / radar
├── data/                      ← 得分表、牌力分布、人物与状态配置
├── assets/                    ← 头像、美食、背景、图标
├── docs/                      ← 架构 / 变更 / 运行 / 文件说明
├── tools/                     ← 打包脚本（给别人也能自己重新打包）
├── README.md
├── start_server.py            ← 本地服务（可选）
├── .gitignore                 ← 排除 *.exe / versions/ / release/ / 日志
└── MANIFEST.txt               ← 文件数、大小、每个文件的 sha256 前 16 位
```

> 这个工具**只生成文件夹，不会自动 push**。上传动作见下一节。

---

## 三、上传到 GitHub

在**生成的文件夹里**执行（PowerShell 或 Git Bash）：

```powershell
cd release\v1.7.9
git init
git add .
git commit -m "水鱼夜宵局 v1.7.9"
git branch -M main
git remote add origin https://github.com/你的用户名/仓库名.git
git push -u origin main
```

想让人直接用浏览器玩（不用下载），在仓库里开 Pages：

1. 仓库 → **Settings → Pages**
2. Source 选 **Deploy from a branch** → 分支 `main`、目录 `/ (root)` → Save
3. 等 1~2 分钟，访问 `https://<用户名>.github.io/<仓库名>/`

> 游戏是纯静态资源（无后端、无跨域请求），所以 Pages 能直接跑。

---

## 四、两个工具的推荐执行顺序

```powershell
# 1. 先改 index.html 里的版本号（两处）
# 2. 打包 exe
powershell -ExecutionPolicy Bypass -File tools\exe-pack\build-exe.ps1
# 3. 生成上传文件夹
node tools\github-pack\build-github.js
# 4. 建版本快照（见 docs/RUNBOOK.md 第 1.5 节）
# 5. 推送 release 目录
```

顺序不能反：`--with-exe` 需要两个 exe 已经存在。

---

## 五、常见问题

| 现象 | 原因 / 解决 |
|---|---|
| 双击 bat 一闪而过 | 必须确认 `tools/` 在项目内；bat 会自动切到项目根目录。看提示，多半是缺 Node.js |
| `无法加载文件 … 未数字签名` | 右键 `.ps1` → 属性 → 勾选「解除锁定」，或改用 `.bat` |
| `未检测到 Node.js` | 装 Node.js（https://nodejs.org）后重开命令行 |
| exe 名称乱码 / 脚本报语法错误 | `.ps1` 必须保存为 **UTF-8 带 BOM**（PowerShell 5 无 BOM 会按 ANSI 解码） |
| 端口被占用 | 不用管，exe 会自动换空闲端口；本地服务可 `python start_server.py --port 8124` |
| 上传后 GitHub 上放不了 exe | 正常，`.gitignore` 已排除 `*.exe`；exe 单独发给人，或做 Release 附件 |
| 想让别人手机也能玩 | 开 GitHub Pages 给网址；或本地 `python start_server.py` 后用打印出的局域网地址 |

---

## 六、其他脚本（一般不用动）

| 文件 | 作用 |
|---|---|
| `launcher/Launcher.cs` / `MobileLauncher.cs` | 两个 exe 的启动器源码（内嵌资源 + HttpListener + 单实例 + 心跳退出） |
| `launcher/build.ps1` | 编译引擎，被工具①调用；单独用：`powershell -File tools\launcher\build.ps1 -Target desktop\|mobile\|both` |
| `build-data.js` | 离线重算得分表并打包 `data/*.js`（改规则/牌型才需要） |
| `build-mobile-css.js` | 由 `responsive.css` 生成 `mobile.css`（改手机样式后重跑） |

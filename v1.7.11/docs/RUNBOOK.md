# 水鱼 · 服务运行指南（RUNBOOK）

> 本文只讲「怎么把游戏跑起来 / 放到服务器上」。
> 玩法说明见 [README.md](../README.md)，代码架构见 [ARCHITECTURE.md](ARCHITECTURE.md)。

---

## 0. 一句话结论

**双击根目录的 `index.html` 就能玩。**
需要多个版本同时对比、或想用手机访问时，起一个静态服务器（推荐用 Python 一行命令）。

本项目是**纯静态前端**：没有后端、没有数据库、没有构建步骤、没有 npm 依赖，任何静态文件服务器都能跑。

---

## 1. 环境要求

| 项目 | 要求 | 说明 |
|---|---|---|
| 浏览器 | Chrome / Edge / Firefox / Safari 现代版本 | 需要 CSS 变量、`backdrop-filter`、`position: sticky` |
| 操作系统 | 不限 | Windows / macOS / Linux 均可 |
| Python 3 | 可选 | 仅方式 B 需要，用来起静态服务器 |
| Node.js | 可选 | 仅方式 C 需要 |

> 不用 Python / Node 也能玩，见方式 A。

---

## 1.5 版本发布与备份流程（v1.7.3 起）

### 备份：大版本 / 小版本系列 / 完整版本号

```
versions/
├── HISTORY.md
└── v1/                     ← 大版本 1
    ├── v1.0.0/             ← 首版
    ├── v1.1.0/  v1.1.1/
    ├── v1.2.1/
    ├── v1.3/               ← 1.3 系列收在一起
    │   └── v1.3.0/ … v1.3.13/
    ├── v1.4.0/  v1.5.0/
    ├── v1.6/               ← v1.6.0、v1.6.1
    └── v1.7/               ← v1.7.0 … v1.7.11
        └── v1.7.11/        ← 当前版本快照
```

- 归档层级：`versions/<大版本>/<小版本系列>/<完整版本号>/`；**同一小版本有多个备份时收进系列文件夹**（v1.3.x → `versions/v1/v1.3/`），
  只有一个版本的直接放 `<大版本>/` 下（如 `versions/v1/v1.5.0/`）；将来 v2 就建 `versions/v2/`。
- 命名：两位目录名（`v1.3` `v1.6` `v1.7`）= 系列文件夹，三位（`v1.3.13`）= 具体版本，一眼可区分。
- 每个快照都是自包含副本，双击其中的 `index.html` 即可单独运行。

### 发布包：给 GitHub 用的完整可运行结构

```powershell
node tools\github-pack\build-github.js              # 生成 release/<版本>/
node tools\github-pack\build-github.js --with-exe   # 连两个 exe 一起打进去
```

> 也可以双击 `tools\github-pack\双击-生成GitHub上传包.bat`，效果相同。

- `release/<版本>/` = 运行时必需文件（`index.html`、三份 CSS、`js/ modules/ data/ assets/`）+ `docs/` + `tools/` + `README.md` + `start_server.py`。
- 自动附带 `.gitignore`（排除 `*.exe`、`versions/`、`release/`、日志缓存）与 `MANIFEST.txt`（文件数/大小/哈希，上传前可对账）。
- 明确排除 `versions/`（历史备份约 460 MB），所以整包只有 20 MB 出头，适合直接推到 GitHub。
- 上传：把 `release/<版本>/` 里的内容作为仓库根目录提交即可；换版本时重新生成一次。

## 2. 五种运行方式

### 方式 0：双击 exe（v1.7.0 新增，v1.7.1 起无窗口，最适合分享）

| 文件 | 效果 |
|---|---|
| `水鱼夜宵局.exe` | 内嵌全部游戏文件 → 本地服务（默认 8123）→ 默认浏览器打开 |
| `水鱼夜宵局手机版.exe` | 同上（默认 8124），但用 Edge `--app` 打开 **430×932 手机尺寸独立窗口**，无地址栏，像原生 App |

- 单文件约 22 MB，可随意复制到其他 Win10/11 电脑，**无需安装任何运行库**（用系统自带 .NET Framework 编译）。
- **双击即玩，没有任何多余窗口**；**关闭游戏网页（标签页 / 手机窗口）后程序自动退出**（页面心跳机制，刷新不误退；所有游戏标签都关了才退出）。
- 关闭网页后约 **4~10 秒** exe 退出；浏览器被强杀时约 **12 秒**退出（快速通道），最迟 90 秒兜底超时。
- 若确实遇到 exe 残留：任务管理器结束 `水鱼夜宵局*.exe` 即可；正常情况下关掉网页就不该再有进程。
- 卡通小鱼图标；重复双击不会报错（单实例，只会再开一个页面/窗口）；端口被占自动换空闲端口；启动 60 秒没打开页面也会自动退出，不留后台幽灵进程。
- 手机版窗口强制 `#mobile` 移动布局；无 Edge 时回退默认浏览器（仍是移动布局，窗口大小不可控）。
- 重新打包（推荐）：双击 `tools\exe-pack\双击-打包EXE.bat`，或
  `powershell -ExecutionPolicy Bypass -File tools\exe-pack\build-exe.ps1`——会自动读取 `index.html` 的当前版本号、编译两个 exe 并校验产物。
  底层编译引擎是 `tools\launcher\build.ps1`（C# 源码在 `tools/launcher/`，脚本须保存为 UTF-8 **带 BOM**，否则中文 exe 名乱码）。

### 方式 A：直接双击（零环境，最快）

在文件资源管理器里双击：

```
d:\Xingjian_Project\Working_Man\Game\Water_Fish\index.html
```

浏览器会以 `file://` 协议打开，直接开始游戏。

- 项目刻意没有使用 ES Module（`type="module"` 在 `file://` 下会被 CORS 拦截），所以双击可用。
- 想开控制台排查：按 `F12` → Console。

### 方式 B：Python 静态服务器（推荐）

**启动**（在项目根目录执行，不要用 `cd` 进 `js/`）：

```powershell
cd d:\Xingjian_Project\Working_Man\Game\Water_Fish
python -m http.server 8123
```

看到下面这行即启动成功：

```
Serving HTTP on 0.0.0.0 port 8123 (http://0.0.0.0:8123/) ...
```

**访问**：浏览器打开 <http://127.0.0.1:8123/index.html>

**停止**：在该终端窗口按 `Ctrl + C`。

> 只想本机访问、不暴露到局域网时加 `--bind 127.0.0.1`：
> `python -m http.server 8123 --bind 127.0.0.1`

### 方式 C：Node 静态服务器

```powershell
cd d:\Xingjian_Project\Working_Man\Game\Water_Fish

# 任选其一（首次执行会临时下载，不需要提前 npm install）
npx serve . -l 8123
npx http-server -p 8123
```

访问 <http://127.0.0.1:8123/index.html>，停止同样是 `Ctrl + C`。

> `npx serve` 默认端口是 3000，`-l 8123` 是为了和其他方式统一。

### 方式 D：VS Code / Trae 的 Live Server 插件

1. 用编辑器打开项目根目录；
2. 右键 `index.html` → **Open with Live Server**；
3. 编辑器会自动分配端口（通常是 5500）并打开浏览器。

适合改样式时热刷新。

---

## 3. 访问地址一览

服务器根目录 = 项目根目录，因此：

| 入口 | `file://` 直开 | 服务器地址（端口以 8123 为例） |
|---|---|---|
| 当前版本（根目录，v1.7.11） | `index.html` | http://127.0.0.1:8123/index.html |
| v1.7.11 快照 | `versions\v1\v1.7\v1.7.11\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.11/index.html |
| v1.7.10 备份 | `versions\v1\v1.7\v1.7.10\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.10/index.html |
| v1.7.9 备份 | `versions\v1\v1.7\v1.7.9\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.9/index.html |
| v1.7.8 备份 | `versions\v1\v1.7\v1.7.8\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.8/index.html |
| v1.7.7 备份 | `versions\v1\v1.7\v1.7.7\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.7/index.html |
| v1.7.6 备份 | `versions\v1\v1.7\v1.7.6\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.6/index.html |
| v1.7.5 备份 | `versions\v1\v1.7\v1.7.5\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.5/index.html |
| v1.7.4 备份 | `versions\v1\v1.7\v1.7.4\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.4/index.html |
| v1.7.3 备份 | `versions\v1\v1.7\v1.7.3\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.3/index.html |
| v1.7.2 备份 | `versions\v1\v1.7\v1.7.2\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.2/index.html |
| v1.7.1 备份 | `versions\v1\v1.7\v1.7.1\index.html` | http://127.0.0.1:8123/versions/v1/v1.7/v1.7.1/index.html |
| v1.6.1 备份 | `versions\v1\v1.6\v1.6.1\index.html` | http://127.0.0.1:8123/versions/v1/v1.6/v1.6.1/index.html |
| v1.6.0 备份 | `versions\v1\v1.6\v1.6.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.6/v1.6.0/index.html |
| v1.5.0 备份 | `versions\v1\v1.5.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.5.0/index.html |
| v1.4.0 备份 | `versions\v1\v1.4.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.4.0/index.html |
| v1.3.13 备份 | `versions\v1\v1.3\v1.3.13\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.13/index.html |
| v1.3.12 备份 | `versions\v1\v1.3\v1.3.12\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.12/index.html |
| v1.3.11 备份 | `versions\v1\v1.3\v1.3.11\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.11/index.html |
| v1.3.10 备份 | `versions\v1\v1.3\v1.3.10\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.10/index.html |
| v1.3.9 备份 | `versions\v1\v1.3\v1.3.9\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.9/index.html |
| v1.3.8 备份 | `versions\v1\v1.3\v1.3.8\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.8/index.html |
| v1.3.0 备份 | `versions\v1\v1.3\v1.3.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.3/v1.3.0/index.html |
| v1.2.1 快照 | `versions\v1\v1.2.1\index.html` | http://127.0.0.1:8123/versions/v1/v1.2.1/index.html |
| v1.1.1 备份 | `versions\v1\v1.1.1\index.html` | http://127.0.0.1:8123/versions/v1/v1.1.1/index.html |
| v1.1.0 快照 | `versions\v1\v1.1.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.1.0/index.html |
| v1.0 存档 | `versions\v1\v1.0.0\index.html` | http://127.0.0.1:8123/versions/v1/v1.0.0/index.html |

三个入口互相独立、可同时开在不同标签页里对比。版本差异见 [versions/HISTORY.md](../versions/HISTORY.md)。

---

## 4. 局域网 / 手机访问

`python -m http.server` 默认监听 `0.0.0.0`，同网段设备可直接访问：

1. 查本机 IP：

   ```powershell
   ipconfig | Select-String "IPv4"
   ```

2. 手机与电脑连同一个 Wi-Fi，浏览器访问：

   ```
   http://<你的IPv4地址>:8123/index.html
   ```

3. 若打不开，通常是 Windows 防火墙拦了 Python 的入站连接 —— 在弹窗里勾选「专用网络」允许即可。

> 手机竖屏下界面会自动切换为单列布局，操作按钮、手牌、头尾槽位都在可视区内。

---

## 5. 常用运维命令

```powershell
# 看端口是否被占用
Get-NetTCPConnection -LocalPort 8123 -ErrorAction SilentlyContinue

# 或
netstat -ano | findstr :8123

# 被占用时，换端口启动即可
python -m http.server 8124

# 强制结束占用端口的进程（把 <PID> 换成上面查到的进程号）
Stop-Process -Id <PID> -Force

# 验证服务是否正常（应返回 200）
(Invoke-WebRequest -Uri "http://127.0.0.1:8123/index.html" -Method Head).StatusCode
```

---

## 6. 常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 双击后页面全黑但能点 | `assets/bg-night-market.jpg` 没跟着走 | 确认 `assets/` 与 `index.html` 同级；缺图不影响玩，只是背景退化为深色 |
| 页面白屏 / 什么都不显示 | JS 报错（多为文件没加载成功） | `F12` 看 Console 与 Network，确认 4 个 `js/*.js` 都是 200 |
| 控制台报 `type="module"` / CORS | 用到了模块加载或被装进某些限制环境 | 本项目不使用 module；若你改造过，请起静态服务器而不是 `file://` |
| 改了代码刷新没变化 | 浏览器缓存 | `Ctrl + F5` 强制刷新 |
| `python` 不是内部命令 | 未装 Python 或未加入 PATH | 改用方式 A 双击，或装 Node 用方式 C |
| `Address already in use` | 端口被占用 | 换端口（8124 等）或结束占用进程 |
| 手机打不开 | 不同网段 / 防火墙 | 确认同一 Wi-Fi、允许 Python 入站 |
| 结算弹窗不出现 | 还没点「发牌」或没选操作 | 流程是：发牌 → 摆牌 → 选操作（坐庄则逐个给闲家决策） |

---

## 7. 部署到服务器（可选）

因为全是静态文件，把下面这些**整体**上传到任意静态站点即可（Nginx / IIS / GitHub Pages / 对象存储）：

```
index.html
styles.css
js/
modules/        ← V1.3 起必须（persona/status/hand-score/decision/radar）
data/           ← V1.3 起必须（.js 为运行时加载，.json 建议一并带上便于重建）
assets/
（versions/ 可选，只是历史存档；tools/ 不需要上传，仅本机构建用）
```

> 只上传 `js/` 而不带 `modules/` 或 `data/`，页面会因 `Persona is not defined` 白屏。

Nginx 最小配置示例：

```nginx
server {
    listen 80;
    server_name water-fish.local;

    root  /var/www/water_fish;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

> 不需要任何后端、反向代理、环境变量或数据库。

---

## 8. 发布前自检清单

- [ ] 根目录 `index.html` 能打开且样式正常（背景图可见）
- [ ] 起始页标题旁与牌桌顶栏都能看到版本号（当前应为 `v1.7.11`；打开 `versions/` 里的存档则为该存档自己的版本）
- [ ] 把浏览器窗口拉窄到约 1000 宽：界面整体等比缩小，对手座位不重叠，顶栏保持单行
- [ ] 点顶栏「缩放」按钮：在 `自适应 / 100% / 90% / 80% / 70% / 60%` 之间循环，刷新后保持上次选择
- [ ] 座位与我的面板显示的是 Q 版插画头像（`assets/avatars/`），不是 emoji；若显示空圆说明头像文件缺失
- [ ] 悬停任意对手头像/名称能弹出六角雷达图；隐藏人格显示锁定遮罩；头像旁能看到状态图标
- [ ] 起始页三项设置可选，点「进入游戏」能进牌桌
- [ ] 顶栏「动画」按钮可在 开 / 快 / 关 之间切换
- [ ] 点「发牌」出 4 张手牌，可拖拽/点击摆进头尾
- [ ] 选「杀」后能看到「杀！」飘字，随后结算弹窗出现「杀 · 2倍 / 杀 · 不开」
- [ ] 选「做庄」时，对「杀」的闲家出现「不开 · 庄喝1倍 / 开 · 2倍」两个按钮，且对方牌是牌背
- [ ] 结算后酒量数值下降、血条平滑滑动
- [ ] `F12` 控制台无红色报错
- [ ] `versions/` 下的历史版本也能各自打开

---

## 九、V1.3 数据重建（改了配置才需要做）

`data/` 下 `.json` 是源文件，`.js` 是运行时打包（`file://` 无法 fetch JSON）。
修改 `personas.json` / `statuses.json` / `actionCases.json`，或需要重算手牌得分表时：

```powershell
cd d:\Xingjian_Project\Working_Man\Game\Water_Fish
node --max-old-space-size=3072 tools\build-data.js
```

- 全程约 35 秒，会重新生成 `handScoreTable.json/.js`（约 10.7 MB，三策略表）、`pairPowerDist.json/.js`、`data.js`。
- 新增临时状态只改 `statuses.json` 再跑上面的命令即可，**不需要动决策代码**。
- 构建后无需重启服务，刷新浏览器即可（必要时 `Ctrl + F5` 强刷，避免大文件被缓存）。
- 排障：页面报 `HandScore 缺失 key` 说明运行时手牌签名不在表里，重跑构建即可；`stats().misses` 可在控制台查看。

---

## 十、一键启动脚本 `start_server.py`（局域网游玩推荐）

根目录自带零依赖启动器，只用 Python 标准库，双击即可：

```powershell
python start_server.py                  # 默认 8123，自动打开浏览器
python start_server.py --port 9000      # 换端口
python start_server.py --no-browser     # 不自动打开浏览器
python start_server.py --ip 192.168.1.210   # 手动指定对外展示的局域网 IP
```

启动后它会自动打印可分享的地址，**默认路由所在的真实网卡会标为「推荐」并排在最前**，虚拟网卡（vEthernet / VMware / VirtualBox / WSL 等）排在后面可忽略：

```
本机游玩：    http://127.0.0.1:8123/index.html
局域网游玩：  http://192.168.1.210:8123/index.html （推荐，真实网卡）
局域网游玩：  http://172.26.80.1:8123/index.html  （虚拟网卡，可忽略）
```

> 手机打不开时先确认用的是「推荐」那一行；多网卡或地址仍不对时，用 `--ip` 显式指定。

- 监听 `0.0.0.0`，同一 WiFi 下的手机、平板、其他电脑都能直接访问。
- 自动列出所有检测到的局域网 IPv4；有多个网卡时会列多行，选和你在同一网段的那个。
- 历史版本照样可用：`http://<局域网IP>:8123/versions/v1/v1.2.1/index.html`。
- 端口被占用会提示失败原因并建议 `--port` 换端口；`Ctrl+C` 停止。
- 显式设置了 `.js / .json / .css` 的 MIME，避免 Windows 注册表把 JS 当成纯文本导致白屏。

**防火墙**：首次启动 Windows 可能弹「允许应用通过防火墙」，勾选专用网络即可；
若局域网仍打不开，手动放行：

```powershell
# 管理员 PowerShell
New-NetFirewallRule -DisplayName "WaterFish 8123" -Direction Inbound -Protocol TCP -LocalPort 8123 -Action Allow
```

---

## 十一、上传到 GitHub 仓库（含克隆后运行指南）

> 本章解决两件事：**把项目传到 GitHub**、**别人克隆下来怎么跑起来**。
> 项目是纯静态前端（无后端 / 无数据库 / 无构建 / 无 npm 依赖），所以「运行」只需要浏览器 + 一个可选的静态服务器。

### 11.1 上传前先看：哪些要提交、哪些要忽略

先看体积（当前工作区实测）：

| 目录 / 文件 | 体积 | 是否运行必需 |
|---|---|---|
| `index.html` / `styles.css` / `responsive.css` / `mobile.css` | 约 83 KB | **必需**（页面骨架与样式） |
| `js/`（cards / ai / game / ui） | 约 100 KB | **必需**（全部游戏逻辑） |
| `modules/`（persona / status / hand-score / placement / format / decision / radar） | 约 60 KB | **必需**（V1.3 模块） |
| `data/`（含 `handScoreTable.json` 与打包后的 `handScoreTable.js`） | 21.4 MB | **必需**（运行时只读 `.js`） |
| `assets/bg-night-market.jpg` | 0.3 MB | **必需**（起始页背景） |
| `specs/` | < 0.1 MB | 可选（需求原文存档，纯资料） |
| `docs/`、`README.md` | 约 0.1 MB | **建议提交**（文档） |
| `start_server.py` | 6.6 KB | **建议提交**（零依赖启动脚本） |
| `versions/`（17 个历史快照，350 个文件） | **281.4 MB** | 运行不需要；体积主要来源 |
| `__pycache__/`、`.screenshots/`、`.trae-html-share-packages/` | 少量 | **必须忽略**（缓存 / 临时产物） |
| `good_idea/`、`提交的提示词/` | 0.3 MB | 可选（个人素材，介意可忽略） |

**必须提交（缺一个就打不开或玩不了）**

```
index.html
styles.css
responsive.css
mobile.css
js/
modules/
data/
assets/
README.md
docs/            # 可选但建议
start_server.py  # 可选但建议
specs/           # 可选
```

**建议忽略（`.gitignore`）**

```
__pycache__/
*.py[cod]
.screenshots/
.trae-html-share-packages/
.trae/
.uploads/
.vscode/
.idea/
node_modules/
.DS_Store
Thumbs.db
versions/
```

> **`versions/` 怎么办？** 它保存了每个版本的完整快照（含 10.68 MB 的得分表 ×17），共 281 MB。
> - **推荐**：直接忽略。历史版本用 Git 提交记录 + `git tag` 代替（见 11.3 第 6 步），仓库能控制在 25 MB 左右。
> - 如果一定要把历史快照也放上去，请用 **Git LFS**（GitHub 单文件上限 100 MB、单仓库建议 < 1 GB）：
>
> ```powershell
> git lfs install
> git lfs track "versions/**"
> git add .gitattributes
> ```
>
> - 只想留最近两版：把 `versions/` 里除 `v1.3.11/`、`v1.3.12/` 之外的目录删掉再提交。

**不要提交**：任何 `.env` / token / 账号密码类文件；本项目本身没有密钥，也没有个人隐私数据，正常提交即可。

### 11.2 上传前确认工作区干净

本项目**没有 `.git` 目录**（是本地存档式开发），首次上传就是一次 `git init`。上传前建议：

```powershell
cd d:\Xingjian_Project\Working_Man\Game\Water_Fish
# 1) 确认没有缓存与临时目录（有就删掉，或写进 .gitignore）
Get-ChildItem -Force
# 2) 确认体积可控（versions 是否要传）
"{0:N1} MB" -f ((Get-ChildItem -Recurse -File versions | Measure-Object Length -Sum).Sum / 1MB)
```

在项目根目录新建 `.gitignore`，内容用 11.1 的模板即可（Windows 记事本保存时选 **UTF-8 无 BOM**）。

### 11.3 分步上传流程

**第 0 步：安装并配置 Git（只需一次）**

```powershell
git --version                      # 没装就去 https://git-scm.com/download/win 下载
git config --global user.name  "你的名字"
git config --global user.email "你的邮箱@example.com"
```

**第 1 步：在 GitHub 建空仓库**

1. 打开 https://github.com/new ；
2. Repository name 填 `water-fish`（随意），可见性选 Public / Private；
3. **不要**勾选 `Add a README file` / `Add .gitignore` / `Choose a license`（本地已有文件，勾了会产生冲突，需要额外 merge）；
4. 点 Create repository，记下仓库地址：`https://github.com/<用户名>/water-fish.git`。

**第 2 步：本地初始化仓库**

```powershell
cd d:\Xingjian_Project\Working_Man\Game\Water_Fish
git init
git add .
git status                         # 关键一步：确认列出的文件里没有 __pycache__、versions（若决定忽略）等
```

> `git status` 里如果看到 `versions/` 且你选择忽略，先补 `.gitignore` 再执行 `git rm -r --cached versions`（未提交时直接 `git reset` 即可）。

**第 3 步：首次提交**

```powershell
git commit -m "feat: 水鱼 v1.3.12 首次提交（纯静态前端）"
git branch -M main
```

**第 4 步：关联远程并推送**

```powershell
git remote add origin https://github.com/<用户名>/water-fish.git
git push -u origin main
```

推送时要认证，两种方式任选：

| 方式 | 操作 |
|---|---|
| HTTPS + PAT（简单） | GitHub → Settings → Developer settings → Personal access tokens → Fine-grained token，给该仓库 `Contents: Read and write` 权限；推送时密码处粘贴 token |
| SSH（一次配置长期用） | `ssh-keygen -t ed25519 -C "邮箱"` → 把 `~/.ssh/id_ed25519.pub` 内容贴到 GitHub → Settings → SSH and GPG keys；远程地址改用 `git@github.com:<用户名>/water-fish.git` |

**第 5 步：验证**

```powershell
git log --oneline -1
git remote -v
```

浏览器打开仓库页面，确认能看到 `index.html`、`js/`、`modules/`、`data/`、`assets/`。

**第 6 步（可选）：给版本打 tag，代替 `versions/` 目录**

```powershell
git tag -a v1.3.12 -m "水鱼 v1.3.12"
git push origin --tags
```

以后每个版本提交一次并打 tag，GitHub 的 **Releases / Tags** 页面就能直接下载对应版本的源码包，效果等同于本地 `versions/` 快照。

**第 7 步（可选）：开启 GitHub Pages 在线游玩**

仓库 Settings → Pages → Source 选 `Deploy from a branch` → 分支 `main`、目录 `/ (root)` → Save。
稍等 1 分钟即可通过 `https://<用户名>.github.io/water-fish/index.html` 直接玩（纯静态项目零配置）。

### 11.4 其他人克隆后怎么运行

**前置依赖**

| 项目 | 是否必需 | 说明 |
|---|---|---|
| 现代浏览器 | **必需** | Chrome / Edge / Firefox / Safari，需要 CSS 变量、`backdrop-filter` |
| Git | 仅克隆时需要 | 直接下载 ZIP 解压也可以 |
| Python 3.8+ | 可选 | 只用标准库起静态服务器 / 用 `start_server.py` |
| Node.js 18+ | 可选 | 只想用 `npx serve` 时才需要，**不需要 `npm install`** |

> **不需要**安装任何依赖、**不需要**构建，`data/*.js` 已是预打包好的运行数据（`.json` 只是离线构建的源文件）。

**第 1 步：拿到代码**

```powershell
git clone https://github.com/<用户名>/water-fish.git
cd water-fish
```

**第 2 步：运行（三种方式，任选其一）**

```powershell
# 方式 A：直接双击（零环境）
start index.html

# 方式 B：自带启动脚本（推荐，会打印局域网地址）
python start_server.py

# 方式 C：Python / Node 静态服务器
python -m http.server 8123
npx serve .
```

然后访问：

| 入口 | 地址 |
|---|---|
| 当前版本 | `http://127.0.0.1:8123/index.html` |
| 历史快照（若上传了 `versions/`） | `http://127.0.0.1:8123/versions/v1/v1.3/v1.3.11/index.html` |
| 手机 / 同 WiFi 设备 | `http://<本机局域网IP>:8123/index.html` |

**第 3 步：跑通自检**

1. 起始页标题旁显示版本号（当前应为 `v1.3.12`）；
2. 选人数 → 进入游戏 → 发牌 → 自动摆牌 → 确认 → 能正常结算；
3. 浏览器控制台（F12）无红色报错。

### 11.5 克隆后常见问题

| 现象 | 原因 | 解决 |
|---|---|---|
| 双击 `index.html` 白屏 | 浏览器对本地文件限制（少见，项目刻意没有用 ES Module） | 改用 `python start_server.py` 或 `python -m http.server 8123` |
| 控制台报 `404 data/handScoreTable.js` | `data/` 没传全，或被 `.gitignore` 误排除 | `git ls-files data` 检查，补提交 `data/` 整个目录 |
| 页面还是旧版本 / 改了没生效 | 浏览器缓存 | `Ctrl + F5` 强刷，或开发者工具勾选 Disable cache |
| `OSError: [WinError 10048] 端口被占用` | 8123 被占用 | `python start_server.py --port 9000` |
| 手机打不开局域网地址 | Windows 防火墙 / 选错网卡 IP | 按第十章放行端口；用脚本输出里标「推荐」的那行 IP |
| `git push` 报 `file is 100.00 MB` 或极慢 | 提交了 `versions/`（281 MB） | `git rm -r --cached versions`，写进 `.gitignore` 后重新提交；或改用 Git LFS |
| 中文目录名在 `git status` 里显示成 `\346\217\220...` | Git 默认转义非 ASCII | `git config --global core.quotepath false` |
| 每行都提示 `LF will be replaced by CRLF` | Windows 行尾转换提示 | 仅提示无害；需要统一用 `git config --global core.autocrlf true` |
| `git push` 提示 `Support for password authentication was removed` | GitHub 不再支持账号密码 | 改用 Personal Access Token 或 SSH（见 11.3 第 4 步） |

### 11.6 推荐的仓库结构（上传后）

```
water-fish/
├── .gitignore              # 见 11.1 模板
├── README.md               # 项目说明（根目录唯一保留的 md）
├── index.html              # 页面骨架（起始屏 / 牌桌 / 各类弹窗）
├── styles.css              # 主样式
├── responsive.css          # 手机 @media（可整体禁用，用于桌面/移动切换）
├── mobile.css              # body.force-mobile 前缀的强制移动端样式（脚本生成）
├── start_server.py         # 零依赖启动脚本
├── assets/                 # 背景图
├── js/                     # cards / ai / game / ui
├── modules/                # persona / status / hand-score / placement / format / decision / radar
├── data/                   # 配置 json + 运行时打包 js（含 10.68 MB 得分表）
├── docs/                   # ARCHITECTURE / FILE_GUIDE / RUNBOOK / CHANGELOG
├── specs/                  # 各版本需求原文（可选）
└── tools/                  # build-data.js / build-mobile-css.js（离线构建，运行不需要）
```

> `tools/` 只在改了 `data/*.json` 或 `responsive.css` 后重建产物时才用；普通玩家克隆后**不需要执行**。


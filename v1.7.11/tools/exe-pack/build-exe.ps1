# 工具①：按当前版本打包两个 exe（桌面版 + 手机版）
#
# 用法（在项目根目录或任意目录执行均可）：
#   powershell -ExecutionPolicy Bypass -File tools\exe-pack\build-exe.ps1
# 也可以直接双击同目录下的「双击-打包EXE.bat」。
#
# 流程：
#   1. 从 index.html 读取当前版本号（形如 v1.7.9）
#   2. 调用 tools\launcher\build.ps1 用 Windows 自带 .NET Framework 编译两个 exe
#   3. 校验两个 exe 是否生成成功，并打印版本、大小、时间
#
# 产物（放在项目根目录）：
#   水鱼夜宵局.exe        桌面版：默认浏览器打开游戏
#   水鱼夜宵局手机版.exe  手机版：430×932 独立窗口（Edge app 模式）

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$engine = Join-Path $root 'tools\launcher\build.ps1'

if (-not (Test-Path $engine)) { throw "找不到打包引擎：$engine" }

# 1) 当前版本号
$html = Get-Content (Join-Path $root 'index.html') -Raw
$m = [regex]::Match($html, 'v\d+\.\d+\.\d+')
if (-not $m.Success) { throw 'index.html 里找不到版本号（形如 v1.7.9）' }
$version = $m.Value

Write-Host ''
Write-Host ('=== 水鱼 · 夜宵局  ' + $version + '  exe 打包 ===') -ForegroundColor Cyan
Write-Host ''

# 2) 编译两个 exe
& $engine -Target both

# 3) 校验产物
$targets = @('水鱼夜宵局.exe', '水鱼夜宵局手机版.exe')
$missing = @()
foreach ($name in $targets) {
  $p = Join-Path $root $name
  if (Test-Path $p) {
    $f = Get-Item $p
    Write-Host ('  {0,-22} {1,6:N1} MB   {2}' -f $f.Name, ($f.Length / 1MB), $f.LastWriteTime.ToString('HH:mm:ss')) -ForegroundColor Green
  } else {
    $missing += $name
  }
}

if ($missing.Count -gt 0) {
  Write-Host ('打包失败，缺少：' + ($missing -join '、')) -ForegroundColor Red
  exit 1
}

Write-Host ''
Write-Host ('  完成：' + $version + ' 两个 exe 已生成在项目根目录') -ForegroundColor Green
Write-Host '  提示：exe 已内嵌全部游戏资源，单个文件即可发给别人，双击运行。'
Write-Host ''

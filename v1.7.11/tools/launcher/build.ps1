# 水鱼 · 夜宵局 exe 打包脚本（无需安装任何编译环境，用 Windows 自带 .NET Framework）
# 用法：powershell -ExecutionPolicy Bypass -File tools\launcher\build.ps1 [-Target desktop|mobile|both]
param([ValidateSet('desktop', 'mobile', 'both')] [string]$Target = 'both')

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$here = $PSScriptRoot
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "未找到 .NET Framework 编译器：$csc" }

# 游戏资源：全部内嵌（只收运行时目录；tools/ 是开发工具，不打进 exe）
$files = @()
foreach ($d in @('assets', 'data', 'js', 'modules')) {
  $files += Get-ChildItem -Recurse -File (Join-Path $root $d)
}
$files += Get-ChildItem -File (Join-Path $root 'index.html'), (Join-Path $root 'styles.css'), `
  (Join-Path $root 'responsive.css'), (Join-Path $root 'mobile.css')
$files = $files | Where-Object { $_.Extension -notin '.cs', '.ps1', '.md' }

function Build-Exe([string]$Source, [string]$OutName) {
  $rsp = New-Object System.Collections.Generic.List[string]
  $rsp.Add('/target:winexe')
  $rsp.Add('/platform:anycpu')
  $rsp.Add('/optimize+')
  $rsp.Add('/out:"' + (Join-Path $root $OutName) + '"')
  $rsp.Add('/win32icon:"' + (Join-Path $root 'assets\app.ico') + '"')
  $rsp.Add('/reference:System.dll')
  $rsp.Add('/reference:System.Drawing.dll')
  $rsp.Add('/reference:System.Windows.Forms.dll')
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
    $rsp.Add('/resource:"' + $f.FullName + '","game/' + $rel + '"')
  }
  $rsp.Add('"' + (Join-Path $here $Source) + '"')
  $rspPath = Join-Path $env:TEMP ("wf_build_" + $Target + ".rsp")
  [System.IO.File]::WriteAllLines($rspPath, $rsp, [System.Text.Encoding]::UTF8)
  & $csc /nologo "@$rspPath"
  if ($LASTEXITCODE -ne 0) { throw "编译失败：$Source" }
  $exe = Get-Item (Join-Path $root $OutName)
  Write-Host ("OK  {0}  {1:N1} MB  （内嵌资源 {2} 个）" -f $exe.Name, ($exe.Length / 1MB), $files.Count)
}

if ($Target -eq 'desktop' -or $Target -eq 'both') { Build-Exe 'Launcher.cs' '水鱼夜宵局.exe' }
if ($Target -eq 'mobile' -or $Target -eq 'both') { Build-Exe 'MobileLauncher.cs' '水鱼夜宵局手机版.exe' }

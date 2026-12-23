# SimTicket Plus 一键本地启动脚本（Windows PowerShell 5.1+）
# 放在项目根目录，双击 start-simticket.bat 即可；脚本不依赖固定的盘符/用户名路径。
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
Set-Location -LiteralPath $root

function Test-NodeDir {
	param([string]$Dir)
	if ([string]::IsNullOrWhiteSpace($Dir)) { return $false }
	return (Test-Path -LiteralPath (Join-Path $Dir 'node.exe')) -and (Test-Path -LiteralPath (Join-Path $Dir 'npm.cmd'))
}

# 1) 找到 Node.js：优先用自带的 runtime，其次 PATH，再试常见安装位置
$candidates = New-Object System.Collections.Generic.List[string]
if ($env:SIMTICKET_NODE_DIR) { $candidates.Add($env:SIMTICKET_NODE_DIR) }
$candidates.Add((Join-Path $root 'runtime\nodejs'))
$candidates.Add((Join-Path $root 'runtime\node'))
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCmd -and $nodeCmd.Source) { $candidates.Add((Split-Path -Parent $nodeCmd.Source)) }
if ($env:ProgramFiles) { $candidates.Add((Join-Path $env:ProgramFiles 'nodejs')) }
if (${env:ProgramFiles(x86)}) { $candidates.Add((Join-Path ${env:ProgramFiles(x86)} 'nodejs')) }
if ($env:LOCALAPPDATA) { $candidates.Add((Join-Path $env:LOCALAPPDATA 'Programs\nodejs')) }
if ($env:NVM_SYMLINK) { $candidates.Add($env:NVM_SYMLINK) }
foreach ($drive in @('C:', 'D:', 'E:', 'F:')) { if (Test-Path -LiteralPath ($drive + '\')) { $candidates.Add((Join-Path ($drive + '\') 'Program Files\nodejs')) } }

$nodeDir = $null
foreach ($dir in $candidates) {
	if (Test-NodeDir $dir) { $nodeDir = $dir; break }
}
if (-not $nodeDir) {
	Write-Host ''
	Write-Host '找不到 Node.js（node.exe / npm.cmd）。' -ForegroundColor Red
	Write-Host '请先安装 Node.js 20 或更新版本（https://nodejs.org/zh-cn），或把自带依赖的便携版解压后运行。'
	Write-Host '如果 Node 已安装，可设置环境变量 SIMTICKET_NODE_DIR 指向它的安装目录。'
	exit 1
}

$env:PATH = "$nodeDir;$env:PATH"
$nodeExe = Join-Path $nodeDir 'node.exe'
$npmCmd = Join-Path $nodeDir 'npm.cmd'
Write-Host "使用 Node.js：$(& $nodeExe -v)（$nodeDir）" -ForegroundColor Cyan
Write-Host "npm：$(& $npmCmd -v)"

# 允许用 SIMTICKET_PORT 临时换端口做测试；正常启动固定 3000
$port = 3000
if ($env:SIMTICKET_PORT -match '^\d+$') { $port = [int]$env:SIMTICKET_PORT }
$url = "http://127.0.0.1:$port/simticket?com=0&ticket=4"

# 2) 如果端口已经在监听，直接打开浏览器（服务已经在跑）
try {
	$probe = New-Object System.Net.Sockets.TcpClient
	$probe.Connect('127.0.0.1', $port)
	$probe.Close()
	Write-Host "检测到 http://127.0.0.1:$port 已有服务在运行，直接打开浏览器。" -ForegroundColor Green
	Start-Process $url
	exit 0
} catch { }

# 3) 自动安装依赖（首次启动或缺少 node_modules 时；已安装则跳过）
$needInstall = -not (Test-Path -LiteralPath (Join-Path $root 'node_modules\next\package.json'))
if ($needInstall) {
	Write-Host ''
	Write-Host '首次启动：正在自动安装依赖（npm install --legacy-peer-deps，可能需要几分钟）…' -ForegroundColor Yellow
	& $npmCmd install --legacy-peer-deps --no-audit --no-fund
	if ($LASTEXITCODE -ne 0) {
		Write-Host ''
		Write-Host 'npm install 失败。请检查网络/代理或 npm 镜像，然后重新运行本脚本。' -ForegroundColor Red
		exit 1
	}
} else {
	Write-Host '依赖已安装，跳过 npm install。' -ForegroundColor DarkGray
}

# 3.5) 原版项目使用 Prisma 生成客户端；全新下载后如果缺少生成产物就自动补上
if (-not (Test-Path -LiteralPath (Join-Path $root 'src\generated\prisma'))) {
	$prismaCmd = Join-Path $root 'node_modules\.bin\prisma.cmd'
	if (Test-Path -LiteralPath $prismaCmd) {
		Write-Host '正在生成 Prisma 客户端（prisma generate）…'
		& $prismaCmd generate
	}
}

# 4) 后台等待端口就绪后自动打开浏览器
$job = Start-Job -ScriptBlock {
	param($u, $p)
	for ($i = 0; $i -lt 180; $i++) {
		try {
			$c = New-Object System.Net.Sockets.TcpClient
			$c.Connect('127.0.0.1', $p)
			$c.Close()
			Start-Process $u
			break
		} catch {
			Start-Sleep -Milliseconds 1000
		}
	}
} -ArgumentList $url, $port

Write-Host ''
Write-Host "正在启动 SimTicket Plus：$url" -ForegroundColor Green
Write-Host '（保持本窗口开启；按 Ctrl+C 可停止服务）'
Write-Host ''
& $npmCmd run dev -- -p $port

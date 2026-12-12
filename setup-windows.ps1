# PANDA AI MCP - Windows setup and check script (PowerShell 5.1 compatible)
# Run from the repo folder:
#   powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
# It checks tools, restores LFS binaries, installs packages, builds the native CLIs and runs tests.

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Need($cmd, $hint) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    Write-Host "MISSING: $cmd. $hint" -ForegroundColor Red
    $script:Missing = $true
  } else {
    Write-Host "ok: $cmd" -ForegroundColor Green
  }
}

$script:Missing = $false

Step 'Checking tools'
Need 'git' 'Install from https://git-scm.com'
Need 'git-lfs' 'Install Git LFS, then run: git lfs install'
Need 'node' 'Install Node.js 20 or newer from https://nodejs.org'
Need 'npm' 'Comes with Node.js'
if (-not (Get-Command g++ -ErrorAction SilentlyContinue)) { Write-Host 'Optional: g++ not found. Native CLIs (meshopt, Recast, Jolt, ozz) will be skipped. Install WinLibs (winget install BrechtSanders.WinLibs.POSIX.UCRT) and open a new PowerShell to enable them.' -ForegroundColor Yellow } else { Write-Host 'ok: g++' -ForegroundColor Green }

if ($script:Missing) {
  Write-Host ""
  Write-Host 'Install the missing tools above, open a new PowerShell window, and run this script again.' -ForegroundColor Yellow
  exit 1
}

Step 'Checking Node version'
$nodeMajor = [int]((node -p "process.versions.node.split('.')[0]") | Out-String).Trim()
if ($nodeMajor -lt 20) {
  Write-Host "Node $nodeMajor found. Node 20 or newer is required." -ForegroundColor Red
  exit 1
}
Write-Host "Node major version: $nodeMajor" -ForegroundColor Green

Step 'Restoring LFS binaries (restore-lfs.ps1)'
if (Test-Path (Join-Path $Root 'restore-lfs.ps1')) {
  & (Join-Path $Root 'restore-lfs.ps1')
} else {
  Write-Host 'restore-lfs.ps1 not found; skipping LFS restore.' -ForegroundColor Yellow
}

Step 'Installing npm packages'
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }

Step 'Building native CLIs (meshopt, Recast, Jolt, ozz)'
npm run build:native
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Native build failed. Check the compiler output above. Other features still work without native CLIs.' -ForegroundColor Yellow
}

Step 'Running tests'
npm test
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Some tests failed. Copy the output and send it for help.' -ForegroundColor Red
  exit 1
}

Step 'Checking typecheck and build'
npm run typecheck
if ($LASTEXITCODE -ne 0) { throw 'typecheck failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'build failed' }

Write-Host ""
Write-Host 'All checks passed.' -ForegroundColor Green
Write-Host 'Next: copy .env.example to .env, set PANDA_MCP_TOKEN, then run: npm start' -ForegroundColor Green

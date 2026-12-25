param(
  [string]$OutRoot = "$env:LOCALAPPDATA\SPICI\FlyHigh-0.9.3-release"
)
$ErrorActionPreference = 'Stop'
$desk = Split-Path -Parent $PSScriptRoot
$electronDist = Join-Path $desk 'node_modules\electron\dist'
if (!(Test-Path (Join-Path $electronDist 'electron.exe'))) {
  throw "Electron dist not found at $electronDist. Run npm install in $desk first."
}
$target = Join-Path $OutRoot 'SPICI Fly High-win32-x64'
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item -ItemType Directory -Force $target | Out-Null

# 1. Copy Electron runtime fresh from node_modules/electron/dist
Copy-Item "$electronDist\*" $target -Recurse -Force
Rename-Item (Join-Path $target 'electron.exe') 'SpiciFlyHigh.exe'

# 2. Remove Electron default_app.asar so our clean resources/app runs directly
$defaultAsar = Join-Path $target 'resources\default_app.asar'
if (Test-Path $defaultAsar) { Remove-Item $defaultAsar -Force }

# 3. Copy clean app source, assets, LICENSE, package.json and runtime dependencies
$appDir = Join-Path $target 'resources\app'
New-Item -ItemType Directory -Force $appDir | Out-Null
Copy-Item (Join-Path $desk 'package.json') $appDir -Force
Copy-Item (Join-Path $desk 'LICENSE') $appDir -Force
Copy-Item (Join-Path $desk 'app') $appDir -Recurse -Force
Copy-Item (Join-Path $desk 'assets') $appDir -Recurse -Force

$deps = @('koffi', 'tesseract-wasm', '@tesseract.js-data', 'ws', 'comlink', '@koromix', '@types')
$nmOut = Join-Path $appDir 'node_modules'
New-Item -ItemType Directory -Force $nmOut | Out-Null
foreach ($d in $deps) {
  $src = Join-Path $desk "node_modules\$d"
  if (Test-Path $src) {
    Copy-Item $src (Join-Path $nmOut $d) -Recurse -Force
  }
}

# 4. Bundle verified offline Whisper & llama runtimes if present under vendor/
foreach ($rt in 'whisper', 'llama') {
  $rtSrc = Join-Path $desk "vendor\$rt\win-x64"
  if (Test-Path $rtSrc) {
    Copy-Item $rtSrc (Join-Path $target "resources\$rt") -Recurse -Force
  }
}

# 5. Record build manifest (SHA-256 of main entry + EXE size)
$manifest = [ordered]@{
  name = 'SPICI Fly High'
  version = (Get-Content -Raw (Join-Path $desk 'package.json') | ConvertFrom-Json).version
  builtAt = (Get-Date).ToUniversalTime().ToString('o')
  electronVersion = (Get-Content -Raw (Join-Path $target 'version')).Trim()
  exeSha256 = (Get-FileHash (Join-Path $target 'SpiciFlyHigh.exe') -Algorithm SHA256).Hash.ToLower()
  mainSha256 = (Get-FileHash (Join-Path $appDir 'app\main.js') -Algorithm SHA256).Hash.ToLower()
  whisperBundled = Test-Path (Join-Path $target 'resources\whisper\whisper-server.exe')
  llamaBundled = Test-Path (Join-Path $target 'resources\llama\llama-server.exe')
}
$manifest | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $target 'build-manifest.json') -Encoding UTF8
Write-Output ("PACKAGED: " + (Join-Path $target 'SpiciFlyHigh.exe'))
Write-Output ($manifest | ConvertTo-Json -Compress)

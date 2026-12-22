param([Parameter(Mandatory)][string]$WixBin,[Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$work = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))
$exe = Join-Path $work.FullName 'SpiciFlyHigh.exe'
$msi = Join-Path $OutputDirectory 'SpiciFlyHigh-Preview.msi'
if (Test-Path -LiteralPath $msi) { throw 'Choose an output directory without an existing installer.' }
& "$PSScriptRoot\build.ps1" -OutputPath $exe
& "$WixBin\candle.exe" -nologo "-dPanelPath=$exe" -out "$work\Panel.wixobj" "$PSScriptRoot\Panel.wxs"
if ($LASTEXITCODE) { throw 'WiX compilation failed' }
& "$WixBin\light.exe" -nologo -spdb -out $msi "$work\Panel.wixobj"
if ($LASTEXITCODE) { throw 'WiX linking failed' }
Get-FileHash -LiteralPath $msi

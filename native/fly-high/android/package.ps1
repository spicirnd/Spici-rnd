# Portable preview build. No release key is used.
param(
    [Parameter(Mandatory)][string]$Jdk,
    [Parameter(Mandatory)][string]$Platform,
    [Parameter(Mandatory)][string]$Tools,
    [Parameter(Mandatory)][string]$Bundletool,
    [Parameter(Mandatory)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Invoke-FlyTool {
    param([string]$File, [string[]]$Arguments)
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Failed to run $File" }
}
$work = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))).FullName
$apk = Join-Path $OutputDirectory 'SpiciFlyHigh-debug.apk'
$aab = Join-Path $OutputDirectory 'SpiciFlyHigh-unsigned.aab'
if ((Test-Path $apk) -or (Test-Path $aab)) { throw 'Choose a new output directory.' }
$src = Join-Path $PSScriptRoot 'app\src\main'
$java = "$Jdk\bin\java.exe"
$android = "$Platform\android.jar"
foreach ($dir in 'assets','classes','dex','base') { New-Item -ItemType Directory -Path "$work\$dir" | Out-Null }
Invoke-FlyTool 'node.exe' @("$PSScriptRoot\export.mjs","$work\assets\commands.json")
$public = Join-Path $PSScriptRoot '..\..\..\public'
$deskApp = Join-Path $PSScriptRoot '..\desktop\app'
$deskAssets = Join-Path $PSScriptRoot '..\desktop\assets'
foreach ($f in 'jiwa.css','mic-input.js','mic-check.js','jiwa-view.js') {
    Copy-Item -LiteralPath "$deskApp\$f" -Destination "$work\assets\$f"
}
Copy-Item -LiteralPath "$PSScriptRoot\app\src\main\assets\android-bridge.js" -Destination "$work\assets\android-bridge.js"
Copy-Item -LiteralPath "$deskAssets\spici.png" -Destination "$work\assets\spici.png"
$html = Get-Content -LiteralPath "$deskApp\fly-high.html" -Raw -Encoding UTF8
$html = $html.Replace(
    '../assets/spici.png',
    'spici.png'
).Replace(
    "content=`"default-src 'self'; object-src 'none'`"",
    "content=`"default-src 'self' file:; img-src 'self' file: data:; style-src 'self' file: 'unsafe-inline'; script-src 'self' file: 'unsafe-inline'; connect-src 'self' https://generativelanguage.googleapis.com https://api.openai.com https://openrouter.ai https://api.deepseek.com https://ai-gateway.vercel.sh https://api.trustedrouter.com https://api.aimlapi.com wss://generativelanguage.googleapis.com wss://api.openai.com wss://openrouter.ai; object-src 'none'`""
).Replace(
    '<script src="jiwa-view.js"></script>',
    "<script src=`"android-bridge.js`"></script>`n    <script src=`"jiwa-view.js`"></script>"
)
Set-Content -LiteralPath "$work\assets\fly-high.html" -Value $html -Encoding UTF8
foreach ($notice in 'android-privacy.txt','android-terms.txt') {
    Copy-Item -LiteralPath "$public\fly-high\$notice" -Destination "$work\assets"
}
New-Item -ItemType Directory -Path "$work\res\drawable-xxxhdpi" | Out-Null
Copy-Item -LiteralPath "$public\spici-icon-192.png" -Destination "$work\res\drawable-xxxhdpi\spici.png"
Invoke-FlyTool "$Tools\aapt2.exe" @('compile','--dir',"$work\res",'-o',"$work\res.zip")
[xml]$xml = Get-Content -LiteralPath "$src\AndroidManifest.xml" -Raw
$xml.manifest.SetAttribute('package','io.spici.flyhigh')
$xml.Save("$work\AndroidManifest.xml")
# JDK 17 command-line paths can lose characters outside the Windows code page.
$files = Get-ChildItem -LiteralPath "$src\java\io\spici\flyhigh" -Filter '*.java' |
    Copy-Item -Destination $work -PassThru | Select-Object -ExpandProperty FullName
Invoke-FlyTool "$Jdk\bin\javac.exe" (@('-encoding','UTF-8','--release','8','-classpath',$android,'-d',"$work\classes") + $files)
Invoke-FlyTool "$Jdk\bin\jar.exe" @('cf',"$work\classes.jar",'-C',"$work\classes",'.')
Invoke-FlyTool $java @('-cp',"$Tools\lib\d8.jar",'com.android.tools.r8.D8','--lib',$android,'--min-api','31','--output',"$work\dex","$work\classes.jar")
$gradle = Get-Content -LiteralPath "$PSScriptRoot\app\build.gradle" -Raw
$versionCode = [regex]::Match($gradle,'(?m)^\s*versionCode\s+(\d+)\s*$').Groups[1].Value
$versionName = [regex]::Match($gradle,"(?m)^\s*versionName\s+'(\d+\.\d+\.\d+)'\s*$").Groups[1].Value
if (!$versionCode -or !$versionName) { throw 'Missing Android preview version' }
$link = @('link','-I',$android,'--manifest',"$work\AndroidManifest.xml",'--min-sdk-version','31','--target-sdk-version','36','--version-code',$versionCode,'--version-name',$versionName,'-A',"$work\assets","$work\res.zip")
Invoke-FlyTool "$Tools\aapt2.exe" ($link + @('-o',"$work\preview.apk"))
Invoke-FlyTool "$Jdk\bin\jar.exe" @('uf',"$work\preview.apk",'-C',"$work\dex",'classes.dex')
Invoke-FlyTool "$Tools\zipalign.exe" @('4',"$work\preview.apk","$work\aligned.apk")
try {
    $env:FLY_TEMP_DEBUG_PASSWORD = [guid]::NewGuid().ToString('N')
    Invoke-FlyTool "$Jdk\bin\keytool.exe" @('-genkeypair','-alias','androiddebugkey','-keystore',"$work\preview.p12",'-storepass:env','FLY_TEMP_DEBUG_PASSWORD','-keyalg','RSA','-keysize','2048','-validity','90','-dname','CN=Android Debug,O=Android,C=US')
    Invoke-FlyTool $java @('-jar',"$Tools\lib\apksigner.jar",'sign','--ks',"$work\preview.p12",'--ks-pass','env:FLY_TEMP_DEBUG_PASSWORD','--out',"$work\signed.apk","$work\aligned.apk")
} finally { Remove-Item Env:\FLY_TEMP_DEBUG_PASSWORD -ErrorAction SilentlyContinue }
Invoke-FlyTool $java @('-jar',"$Tools\lib\apksigner.jar",'verify','--verbose',"$work\signed.apk")
Invoke-FlyTool "$Tools\zipalign.exe" @('-c','4',"$work\signed.apk")
Invoke-FlyTool "$Tools\aapt2.exe" ($link + @('--proto-format','-o',"$work\proto.zip"))
[IO.Compression.ZipFile]::ExtractToDirectory("$work\proto.zip","$work\base")
New-Item -ItemType Directory -Path "$work\base\manifest" | Out-Null
Move-Item -LiteralPath "$work\base\AndroidManifest.xml" -Destination "$work\base\manifest\AndroidManifest.xml"
Copy-Item -LiteralPath "$work\dex" -Destination "$work\base\dex" -Recurse
Invoke-FlyTool "$Jdk\bin\jar.exe" @('cfM',"$work\base.zip",'-C',"$work\base",'.')
Invoke-FlyTool $java @('-jar',$Bundletool,'build-bundle',"--modules=$work\base.zip","--output=$work\unsigned.aab")
Invoke-FlyTool $java @('-jar',$Bundletool,'validate',"--bundle=$work\unsigned.aab")
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
Copy-Item -LiteralPath "$work\signed.apk" -Destination $apk
Copy-Item -LiteralPath "$work\unsigned.aab" -Destination $aab

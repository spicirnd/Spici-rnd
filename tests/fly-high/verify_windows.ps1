# Exercise the locally built Windows preview in memory, without installation or real input.
# Run in Windows PowerShell 5.1 with the .NET Framework WinForms runtime.
$ErrorActionPreference='Stop'
$windows = "$PSScriptRoot\..\..\native\fly-high\windows"
[xml]$source = Get-Content -LiteralPath "$windows\Panel.wxs" -Raw
$product = $source.Wix.Product
$msiPath = (Resolve-Path "$windows\out\$($product.Version)\SpiciFlyHigh-Preview.msi").Path
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msiPath,0)
$properties = $db.OpenView('SELECT `Property`, `Value` FROM `Property`')
$properties.Execute()
$values = @{}
while ($item = $properties.Fetch()) { $values[$item.StringData(1)] = $item.StringData(2) }
$properties.Close()
if ($values.ProductVersion -ne $product.Version -or $values.ProductName -ne $product.Name -or
    $values.UpgradeCode -ne "{$($product.UpgradeCode)}" -or $values.ALLUSERS) {
    throw 'Unexpected MSI identity, upgrade family or installation scope'
}
$view = $db.OpenView('SELECT `Data` FROM `_Streams` WHERE `Name`=''cab1.cab''')
$view.Execute()
$row = $view.Fetch()
$size = $row.DataSize(1)
$raw = $row.ReadStream(1,$size,1)
$view.Close()
if ($raw.Length -ne $size) { throw 'Incomplete cabinet' }
$work = (New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid()))).FullName
[IO.File]::WriteAllBytes("$work\panel.cab",[byte[]]$raw.ToCharArray())
& "$env:SystemRoot\System32\tar.exe" -xf "$work\panel.cab" -C $work PanelExe
if ($LASTEXITCODE -ne 0) { throw 'Cannot extract panel' }
Add-Type -AssemblyName System.Windows.Forms
$assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes("$work\PanelExe"))
$type = $assembly.GetType('FlyPanel',$true)
$form = [Activator]::CreateInstance($type,$true)
$flags = [Reflection.BindingFlags]'NonPublic,Instance'
function Get-PanelField([string]$name) { $type.GetField($name,$flags).GetValue($form) }
function Invoke-PanelButton($button) {
    [Windows.Forms.Button].GetMethod('OnClick',$flags).Invoke($button,@([EventArgs]::Empty))
}
try {
    if ($form.Visible -or $form.TopMost -or (Get-PanelField 'engine')) {throw 'Unsafe startup'}
    if ((Get-PanelField 'shortcut').Checked -or (Get-PanelField 'registered')) {throw 'Shortcut enabled at startup'}
    if ((Get-PanelField 'bridgeToggle').Checked -or (Get-PanelField 'bridgeListener') -or (Get-PanelField 'bridgeToken')) {throw 'Bridge enabled at startup'}
    $originOk = $type.GetMethod('AllowedOrigin',[Reflection.BindingFlags]'Static,NonPublic')
    if (!$originOk.Invoke($null,@('http://localhost:8080')) -or $originOk.Invoke($null,@('https://evil.example'))) {throw 'Bridge origin check failed'}
    $actOk = $type.GetMethod('AllowedBridgeAction',[Reflection.BindingFlags]'Static,NonPublic')
    if (!$actOk.Invoke($null,@('open_app','whatsapp')) -or $actOk.Invoke($null,@('open_app','cmd')) -or $actOk.Invoke($null,@('shell',''))) {throw 'Bridge allowlist failed'}
    $draft = Get-PanelField 'draft'
    if ($draft.TextLength -or (Get-PanelField 'speaker') -or (Get-PanelField 'read').Enabled) {throw 'Unsafe playback startup'}
    $mode = Get-PanelField 'mode'
    $pauseBtn = Get-PanelField 'pauseBtn'
    $history = Get-PanelField 'history'
    if ($mode.SelectedIndex -ne 0 -or (Get-PanelField 'paused') -or $history.Items.Count -ne 0) {throw 'Unsafe mode/pause/history startup'}
    $draft.Text = 'Synthetic installer test'
    if (!(Get-PanelField 'read').Enabled) {throw 'Draft playback disabled'}
    $mode.SelectedIndex = 1
    if ($history.Items.Count -lt 1 -or ($history.Items -join ' ') -match 'Synthetic installer test') {throw 'History leaked draft or missed mode'}
    $command = $type.GetMethod('Command',[Reflection.BindingFlags]'Static,NonPublic')
    $shared = Get-Content "$PSScriptRoot\..\..\native\fly-high\apple\commands.json" -Encoding UTF8 -Raw | ConvertFrom-Json
    foreach ($lang in 'en','hi','te') {
        $words = $type.GetMethod('Phrases',[Reflection.BindingFlags]'Static,NonPublic').Invoke($null,@($lang))
        if ($shared.($words[0]) -ne 'stop' -or $command.Invoke($null,@($lang,$words[0])) -ne 'stop') {
            throw "Missing packaged Stop command for $lang"
        }
    }
    $timer = Get-PanelField 'timer'
    $start = Get-PanelField 'inspect'
    $stop = $form.Controls[0].Controls | Where-Object Text -eq 'Stop'
    Invoke-PanelButton $start
    if (!$timer.Enabled -or $timer.Interval -ne 3000) {throw 'Guide countdown'}
    Invoke-PanelButton $pauseBtn
    if (!(Get-PanelField 'paused') -or $timer.Enabled) {throw 'Pause did not cancel Guide'}
    Invoke-PanelButton $start
    if ($timer.Enabled) {throw 'Paused state permitted Guide'}
    Invoke-PanelButton $stop
    if ($timer.Enabled -or (Get-PanelField 'paused') -or $mode.SelectedIndex -ne 0 -or $history.Items.Count -ne 0) {throw 'Stop did not reset session'}
    if ($draft.TextLength -or $draft.CanUndo) {throw 'Stop retained draft data'}
    Invoke-PanelButton $start
    $method = [Windows.Forms.Form].GetMethod('OnKeyDown',$flags)
    $key = [Windows.Forms.KeyEventArgs]::new([Windows.Forms.Keys]::Escape)
    $method.Invoke($form,@($key))
    if (!$timer.Enabled) {throw 'Single Escape cancelled'}
    $method.Invoke($form,@($key))
    if ($timer.Enabled -or (Get-PanelField 'target') -or (Get-PanelField 'engine')) {throw 'Double Escape failed'}
    $allowed = $type.GetMethod('Allowed',[Reflection.BindingFlags]'Static,NonPublic')
    foreach ($password in $false,$true) {
        foreach ($offscreen in $false,$true) {
            foreach ($enabled in $false,$true) {
                if ($allowed.Invoke($null,@($password,$offscreen,$enabled)) -ne ($enabled -and !$password -and !$offscreen)) {throw 'Eligibility mismatch'}
            }
        }
    }
    "PASS MSI $($product.Version) identity, per-user scope, extraction, private startup, three Stop languages, Guide, double Escape and 8 eligibility cases"
} finally { $form.Dispose() }

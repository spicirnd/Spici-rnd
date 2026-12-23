# Exercise the locally built Windows preview in memory, without installation or real input.
# Run in Windows PowerShell 5.1 with the .NET Framework WinForms runtime.
$ErrorActionPreference='Stop'
$msiPath = (Resolve-Path "$PSScriptRoot\..\..\native\fly-high\windows\out\SpiciFlyHigh-0.2.0.msi").Path
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msiPath,0)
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
    $timer = Get-PanelField 'timer'
    $start = Get-PanelField 'inspect'
    $stop = $form.Controls[0].Controls | Where-Object Text -eq 'Stop'
    Invoke-PanelButton $start
    if (!$timer.Enabled -or $timer.Interval -ne 3000) {throw 'Guide countdown'}
    Invoke-PanelButton $stop
    if ($timer.Enabled) {throw 'Stop did not cancel'}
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
    'PASS: MSI extraction, private startup, Guide, Stop, double Escape and 8 eligibility cases'
} finally { $form.Dispose() }

param([string]$OutputPath = (Join-Path $env:TEMP 'SpiciFlyHigh.exe'))
$ErrorActionPreference = 'Stop'
$fw = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$speech = Get-ChildItem "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL\System.Speech" -Filter System.Speech.dll -Recurse | Select-Object -First 1
$png = (Resolve-Path "$PSScriptRoot\..\..\..\public\spici-icon-192.png").Path
$icon = [IO.Path]::GetTempFileName()
try {
    # Single 192px PNG icon entry. Embed the original for the in-app artwork too.
    $image = [IO.File]::ReadAllBytes($png)
    [byte[]]$entry = 0,0,1,0,1,0,192,192,0,0,1,0,32,0
    [IO.File]::WriteAllBytes($icon, $entry + [BitConverter]::GetBytes($image.Length) + [BitConverter]::GetBytes(22) + $image)
    & "$fw\csc.exe" /nologo /target:winexe /optimize+ "/out:$OutputPath" "/win32icon:$icon" "/resource:$png,spici.png" "/reference:$($speech.FullName)" /reference:System.Web.Extensions.dll "/reference:$fw\WPF\WindowsBase.dll" "/reference:$fw\WPF\UIAutomationClient.dll" "/reference:$fw\WPF\UIAutomationTypes.dll" "$PSScriptRoot\FlyPanel.cs" "$PSScriptRoot\Dashboard.cs" "$PSScriptRoot\QuickSettings.cs" "$PSScriptRoot\Desktop.cs"
    if ($LASTEXITCODE) { throw 'Compilation failed' }
} finally {
    Remove-Item -LiteralPath $icon
}
Write-Output $OutputPath

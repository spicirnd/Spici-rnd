param([string]$OutputPath = (Join-Path $env:TEMP 'SpiciFlyHigh.exe'))
$ErrorActionPreference = 'Stop'
$fw = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$speech = Get-ChildItem "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL\System.Speech" -Filter System.Speech.dll -Recurse | Select-Object -First 1
& "$fw\csc.exe" /nologo /target:winexe /optimize+ "/out:$OutputPath" "/reference:$($speech.FullName)" /reference:System.Web.Extensions.dll "/reference:$fw\WPF\WindowsBase.dll" "/reference:$fw\WPF\UIAutomationClient.dll" "/reference:$fw\WPF\UIAutomationTypes.dll" "$PSScriptRoot\FlyPanel.cs" "$PSScriptRoot\Dashboard.cs" "$PSScriptRoot\Desktop.cs"
if ($LASTEXITCODE) { throw 'Compilation failed' }
Write-Output $OutputPath

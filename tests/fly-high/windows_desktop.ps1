# Run with Windows PowerShell. The only target is this script's invisible child window.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -Name TestDpi -Namespace FlyHigh -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
$null=[FlyHigh.TestDpi]::SetProcessDPIAware()
# WPF exposes native UI Automation peers even without Win32 client-side proxies.
$fixture=Join-Path $env:TEMP ("FlyHighTest-"+[guid]::NewGuid()+".exe")
$wpf="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\WPF"
Add-Type -OutputAssembly $fixture -OutputType WindowsApplication -ReferencedAssemblies System.Core,System.Xaml,"$wpf\WindowsBase.dll","$wpf\PresentationFramework.dll","$wpf\PresentationCore.dll" -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using System.IO.MemoryMappedFiles;
class Target {
    [STAThread] public static void Main(string[] args) {
        using(var channel=MemoryMappedFile.OpenExisting(args[0]))
        using(var slot=channel.CreateViewAccessor())
        {
            var app=new Application();
            var window=new Window { Opacity=0,ShowInTaskbar=false,ShowActivated=false,Left=100,Top=100,Width=440,Height=320 };
            window.Title="Fly High isolated test target "+Process.GetCurrentProcess().Id;
            var elements=new StackPanel();
            var edit=new TextBox { Height=40 };
            var button=new Button { Content="Next", Height=40 };
            button.Click+=delegate { button.Content="Completed"; };
            elements.Children.Add(edit);
            elements.Children.Add(button);
            window.Content=elements;
            var expiry=new DispatcherTimer { Interval=TimeSpan.FromSeconds(55) };
            expiry.Tick+=delegate { window.Close(); };
            expiry.Start();
            window.ContentRendered+=delegate { slot.Write(0,new System.Windows.Interop.WindowInteropHelper(window).Handle.ToInt64()); };
            app.Run(window);
        }
    }
}
'@
$exe = Join-Path $env:TEMP ("FlyHigh-Drive-"+[guid]::NewGuid()+".exe")
& "$PSScriptRoot\..\..\native\fly-high\windows\build.ps1" -OutputPath $exe | Out-Null
$type=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exe)).GetType('FlyPanel',$true)
$flags=[Reflection.BindingFlags]'Instance,NonPublic'
$static=[Reflection.BindingFlags]'Static,NonPublic'
$panel=[Activator]::CreateInstance($type,$true)
function Get-DriveControl([string]$name) { $type.GetField($name,$flags).GetValue($panel) }
function Wait-DriveCondition([scriptblock]$check) {
    $until=[datetime]::UtcNow.AddSeconds(10)
    while(!(& $check)) {
        if([datetime]::UtcNow -gt $until) { throw "Timeout waiting for $check" }
        [Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 20
    }
}
function Request-DriveAction($action,$task) {
    $http=[Net.Http.HttpClient]::new()
    try {
        $http.DefaultRequestHeaders.Add('Origin','http://localhost:8080')
        $http.DefaultRequestHeaders.Authorization=[Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',(Get-DriveControl 'bridgeToken'))
        $body=@{action=$action;text=$task} | ConvertTo-Json -Compress
        $request=$http.PostAsync('http://127.0.0.1:47831/v1/action',[Net.Http.StringContent]::new($body,[Text.Encoding]::UTF8,'application/json'))
        Wait-DriveCondition {$request.IsCompleted}
        if(!$request.Result.IsSuccessStatusCode) {throw "Controller status $($request.Result.StatusCode)"}
        return $request.Result.Content.ReadAsStringAsync().Result | ConvertFrom-Json
    } finally { $http.Dispose() }
}
Add-Type -AssemblyName System.Net.Http
$name="FlyHighTest"+[guid]::NewGuid().ToString('N')
$channel=[IO.MemoryMappedFiles.MemoryMappedFile]::CreateNew($name,8)
$slot=$channel.CreateViewAccessor()
$child=$null
$root=$null
try {
    $null=$panel.Handle
    $child=Start-Process -FilePath $fixture -ArgumentList $name -PassThru -WindowStyle Hidden
    $title="Fly High isolated test target $($child.Id)"
    Wait-DriveCondition { if($child.HasExited){throw "Child exit $($child.ExitCode)"}; $slot.ReadInt64(0) -ne 0 }
    $handle=[IntPtr]::new($slot.ReadInt64(0))
    $root=[Windows.Automation.AutomationElement]::FromHandle($handle)
    if ($root.Current.ProcessId -ne $child.Id -or $root.Current.Name -ne $title) {throw 'Unexpected test target'}
    Wait-DriveCondition { $root.Current.IsOffscreen -eq $false }
    'PASS verified test window handle and process'
    if (!$type.GetMethod('SelectWindow',$flags).Invoke($panel,@($handle,$false))) {throw 'Window binding failed'}
    (Get-DriveControl 'bridgeToggle').Checked=$true
    if (!(Get-DriveControl 'bridgeListener')) {throw 'Test bridge unavailable'}
    if (!(Request-DriveAction 'ping' '').desktop) {throw 'No desktop capability'}
    if ((Request-DriveAction 'desktop_task' 'maximize window').reason -ne 'drive') {throw 'Drive guard'}
    (Get-DriveControl 'mode').SelectedIndex=2
    if ((Request-DriveAction 'desktop_task' 'maximize window then delete files').reason -ne 'unsupported') {throw 'Invalid plan not rejected'}
    $result=Request-DriveAction 'desktop_task' 'maximize window then restore window then snap left'
    if (!$result.ok -or $result.steps -ne 3) {throw "Window sequence failed $($result.reason)"}
    $area=[Windows.Forms.Screen]::FromHandle($handle).WorkingArea
    if ([math]::Abs($root.Current.BoundingRectangle.Width-$area.Width/2) -gt 20) {throw 'Snap geometry'}
    'PASS paired loopback, Drive guard, invalid plan rejection, real maximize, restore and snap'
    $parse=$type.GetMethod('ParseTask',$static)
    $perform=$type.GetMethod('PerformStep',$static)
    function Invoke-TestStep($command) {
        $step=$parse.Invoke($null,@($command))[0]
        $perform.Invoke($null,@($step,$handle,$child.Id,[Threading.CancellationToken]::None))
    }
    if (!(Invoke-TestStep 'type Fly High real desktop test')) {throw 'UI Automation typing failed'}
    if (Invoke-TestStep 'type do not overwrite') {throw 'Overwrote a nonempty edit'}
    if (!(Invoke-TestStep 'click Next')) {throw 'UI Automation click failed'}
    $condition=[Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty,'Completed')
    Wait-DriveCondition {$null -ne $root.FindFirst([Windows.Automation.TreeScope]::Descendants,$condition)}
    'PASS real UI Automation text entry, overwrite rejection, button invocation and verified result'
    $type.GetMethod('Stop',$flags).Invoke($panel,@())
    if ((Get-DriveControl 'bridgeListener') -or (Get-DriveControl 'boundWindow') -ne [IntPtr]::Zero) {throw 'Stop failed'}
    'PASS Stop disconnected bridge and released target'
} finally {
    $slot.Dispose()
    $channel.Dispose()
    if($root -and !$child.HasExited -and $root.Current.ProcessId -eq $child.Id) {
        $root.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
    }
    $panel.Dispose()
}

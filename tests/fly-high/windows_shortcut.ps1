# Windows PowerShell 5.1. Hidden forms only. No key injection or microphone access.
$ErrorActionPreference='Stop'
$exe = Join-Path $env:TEMP ("FlyHigh-"+[guid]::NewGuid()+".exe")
& "$PSScriptRoot\..\..\native\fly-high\windows\build.ps1" -OutputPath $exe | Out-Null
Add-Type -AssemblyName System.Windows.Forms
$type = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exe)).GetType('FlyPanel',$true)
$flags = [Reflection.BindingFlags]'Instance,NonPublic'
function Get-PanelValue($panel,$name) { $type.GetField($name,$flags).GetValue($panel) }
$first = [Activator]::CreateInstance($type,$true)
$second = [Activator]::CreateInstance($type,$true)
try {
    $static = [Reflection.BindingFlags]'NonPublic,Static'
    Add-Type -AssemblyName UIAutomationClient
    $local = [System.Windows.Automation.AutomationElement]::FromHandle($second.Handle)
    if ($local.Current.ProcessId -ne $PID -or $type.GetMethod('Eligible',$static).Invoke($null,@($local))) {
        throw 'Local panel must never be an action target'
    }
    $type.GetField('target',$flags).SetValue($first,$local)
    $take = $type.GetMethod('TakeSelection',$flags)
    if (![object]::ReferenceEquals($take.Invoke($first,@()),$local) -or $null -ne $take.Invoke($first,@())) {
        throw 'Selection must be consumed exactly once'
    }
    $current = $type.GetMethod('CurrentSelection',$flags)
    $generation = Get-PanelValue $first 'generation'
    $now = (Get-PanelValue $first 'clock').ElapsedMilliseconds
    $deadline = $now + 12000
    if (!$current.Invoke($first,@($generation,$deadline))) {throw 'Live selection rejected'}
    if ($current.Invoke($first,@($generation,$now))) {throw 'Expired selection allowed'}
    $type.GetMethod('Stop',$flags).Invoke($first,@())
    if ($current.Invoke($first,@($generation,$deadline))) {throw 'Stopped selection allowed'}
    'PASS real UI Automation self-target rejection, single use, selection deadline and Stop invalidation'
    $command = $type.GetMethod('Command',$static)
    $shared = Get-Content "$PSScriptRoot\..\..\native\fly-high\apple\commands.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($lang in 'en','hi','te') {
        $words = $type.GetMethod('Phrases',$static).Invoke($null,@($lang))
        foreach ($word in $words[0..2]) {
            if (!$shared.$word -or $command.Invoke($null,@($lang,$word)) -ne $shared.$word) {throw "Command mismatch $lang"}
        }
        if ($command.Invoke($null,@($lang,$words[3])) -ne 'guide' -or $command.Invoke($null,@($lang,'send'))) {throw "Unsafe grammar $lang"}
    }
    $languages = Get-PanelValue $first 'language'
    if ((Get-PanelValue $first 'engine') -or ((Get-PanelValue $first 'voice').Enabled -ne ($languages.Items.Count -gt 0))) {throw 'Voice startup'}
    Write-Output "PASS three language command maps. Installed engines: $($languages.Items.Count)"
    Add-Type -AssemblyName System.Speech
    foreach ($culture in $languages.Items) {
        $recognizer = [System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
        try {
            $recognizer.LoadGrammar($type.GetMethod('LocalGrammar',$static).Invoke($null,@($culture)))
            $words = $type.GetMethod('Phrases',$static).Invoke($null,@($culture.TwoLetterISOLanguageName))
            foreach ($word in $words) {
                if ($recognizer.EmulateRecognize($word).Text -ne $word) {throw 'Recognition mismatch'}
            }
            if ($culture.TwoLetterISOLanguageName -eq 'en') {
                $recognizer.UnloadAllGrammars()
                $recognizer.LoadGrammar($type.GetMethod('WakeGrammar',$static).Invoke($null,@($culture)))
                if ($recognizer.EmulateRecognize('hey fly high show controls').Text -ne 'hey fly high show controls') {throw 'Wake command missing'}
                if ($recognizer.EmulateRecognize('show controls')) {throw 'Missing wake gate'}
            }
            Write-Output "PASS offline speech emulation $($culture.Name)"
        } finally { $recognizer.Dispose() }
    }
    $null = $first.Handle
    $run = $type.GetMethod('RunCommand',$flags)
    $run.Invoke($first,@('drive'))
    $run.Invoke($first,@('click'))
    if ((Get-PanelValue $first 'status').Text -notmatch 'guide to a button') {throw 'Unguarded click'}
    $run.Invoke($first,@('take a note'))
    if (!(Get-PanelValue $first 'tabs')[3].Selected) {throw 'Note navigation'}
    (Get-PanelValue $first 'quick').Text='private floating command'
    (Get-PanelValue $first 'search').Text='private search'
    $run.Invoke($first,@('stop'))
    if ((Get-PanelValue $first 'quick').TextLength -or (Get-PanelValue $first 'search').TextLength -or !(Get-PanelValue $first 'tabs')[0].Selected) {throw 'Dashboard reset'}
    'PASS Drive guard, note navigation and dashboard reset'
    $draft = Get-PanelValue $first 'draft'
    $read = Get-PanelValue $first 'read'
    $play = $type.GetMethod('ReadDraft',$flags)
    $audio = [IO.MemoryStream]::new()
    try {
        if ($read.Enabled -or (Get-PanelValue $first 'speaker')) {throw 'Playback must default off'}
        $draft.Text = 'x' * 801
        $play.Invoke($first,@($audio))
        if ($read.Enabled -or $audio.Length) {throw 'Oversized draft accepted'}
        $draft.Text = 'Local playback test.'
        $play.Invoke($first,@($audio))
        if (!(Get-PanelValue $first 'speaker')) {throw 'No English synthesis engine available'}
        $until = [DateTime]::UtcNow.AddSeconds(8)
        while ((Get-PanelValue $first 'speaker') -and [DateTime]::UtcNow -lt $until) {
            [Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 20
        }
        if ((Get-PanelValue $first 'speaker') -or $audio.Length -le 44 -or
            [Text.Encoding]::ASCII.GetString($audio.ToArray(),0,4) -ne 'RIFF') {throw 'Wave output missing or unfinished'}
        $draft.Text = 'Cancel this draft. ' * 30
        $play.Invoke($first,@($audio))
        $draft.Text = 'Edited'
        if ((Get-PanelValue $first 'speaker') -or $draft.Text -ne 'Edited') {throw 'Edit cancellation'}
        $reader = Get-PanelValue $first 'reader'
        $play.Invoke($first,@($audio))
        if (!(Get-PanelValue $first 'speaker')) {throw 'Playback restart failed'}
        $reader.SelectedIndex=1
        if ((Get-PanelValue $first 'speaker') -or $draft.Text -ne 'Edited') {throw 'Language switch cancellation'}
        $reader.SelectedIndex=0
        $play.Invoke($first,@($audio))
        $type.GetMethod('Stop',$flags).Invoke($first,@())
        if ((Get-PanelValue $first 'speaker') -or $draft.TextLength -or $draft.CanUndo) {throw 'Stop retained playback or draft'}
        'PASS offline WAV synthesis, draft length, edit and language cancellation and Stop clearing'
    } finally { $audio.Dispose() }
    $toggle = Get-PanelValue $first 'shortcut'
    $other = Get-PanelValue $second 'shortcut'
    if ($toggle.Checked -or $other.Checked) {throw 'Shortcut must default off'}
    $toggle.Checked = $true
    if (!(Get-PanelValue $first 'registered')) {throw 'Shortcut unavailable on this desktop'}
    $other.Checked = $true
    if ($other.Checked -or $other.Text -notmatch 'unavailable') {throw 'Collision handling'}
    $timer = Get-PanelValue $first 'timer'
    $draft.Text='Shortcut cancellation'
    $type.GetMethod('Schedule',$flags).Invoke($first,@())
    foreach ($id in 102,101) {
        $msg = [Windows.Forms.Message]::Create($first.Handle,0x312,[IntPtr]$id,[IntPtr]::Zero)
        $type.GetMethod('WndProc',$flags).Invoke($first,@($msg))
        if ($timer.Enabled -ne ($id -eq 102)) {throw 'Wrong emergency stop dispatch'}
        if (($draft.TextLength -gt 0) -ne ($id -eq 102)) {throw 'Shortcut draft clearing'}
    }
    $toggle.Checked = $false
    $other.Checked = $true
    if (!$other.Checked) {throw 'Disable failed to release shortcut'}
    $second.Dispose()
    $toggle.Checked = $true
    if (!$toggle.Checked) {throw 'Close failed to release shortcut'}
    'PASS Windows registration, conflict, simulated Stop, disable and disposal'
} finally {
    $first.Dispose()
    $second.Dispose()
}

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;

sealed partial class FlyPanel {
    sealed class BridgeRequest {
        public string action {get;set;}
        public string app {get;set;}
        public string text {get;set;}
    }
    readonly SemaphoreSlim bridgeSlots=new SemaphoreSlim(6);
    readonly TextBox siteOrigin=new TextBox { Width=330,AccessibleName="Trusted HTTPS site origin",MaxLength=240 };
    volatile string bridgeOrigin="";
    readonly Label boundLabel=new Label { AutoSize=true,Text="No window selected" };
    CancellationTokenSource runningTask;
    int pickTicket;
    IntPtr boundWindow;
    int boundPid;
    bool newNotepad;
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd,int how);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,uint flags);

    void CancelDesktop() {
        pickTicket++;
        if(runningTask!=null) runningTask.Cancel();
    }
    void UnbindWindow() {
        boundWindow=IntPtr.Zero;
        boundPid=0;
        newNotepad=false;
        boundLabel.Text="No window selected";
    }
    bool SelectWindow(IntPtr window,bool freshNote) {
        int pid;
        if(window==IntPtr.Zero || !IsWindowVisible(window) || GetWindowThreadProcessId(window,out pid)==0 ||
           pid==panelProcess || pid<=0) return false;
        using(var process=Process.GetProcessById(pid)) {
            if(process.SessionId!=Process.GetCurrentProcess().SessionId) return false;
            string name=process.ProcessName;
            if(Regex.IsMatch(name,@"^(?:cmd|conhost|powershell|pwsh|WindowsTerminal|CredentialUIBroker|LogonUI|consent)$",RegexOptions.IgnoreCase)) return false;
            boundWindow=window;
            boundPid=pid;
            newNotepad=freshNote && name.Equals("notepad",StringComparison.OrdinalIgnoreCase);
            boundLabel.Text="Selected · "+name;
            return true;
        }
    }
    async void PickWindow() {
        if(paused || runningTask!=null) return;
        UnbindWindow();
        int ticket=++pickTicket;
        status.Text="Switch to the window to control within three seconds.";
        await Task.Delay(3000);
        if(ticket!=pickTicket || IsDisposed || paused) return;
        try {
            if(SelectWindow(GetForegroundWindow(),false)) {
                status.Text="Window selected. Choose Drive to run commands.";
                Record("Window · selected");
                return;
            }
        } catch(Exception) {}
        status.Text="Window unavailable. Pick a different window.";
    }
    sealed class Step {
        public string Verb,Value;
        public Step(string verb,string value) { Verb=verb; Value=value; }
    }
    static List<Step> ParseTask(string input) {
        if(String.IsNullOrWhiteSpace(input) || input.Length>800 || Regex.IsMatch(input,@"[\x00-\x1f]")) return null;
        var clauses=Regex.Split(input.Trim(),@"\s+(?:and then|then|తర్వాత|తరువాత|फिर|and(?=\s+(?:type|scroll|click|focus|maximize|minimize|snap|restore)\b))\s+",RegexOptions.IgnoreCase);
        if(clauses.Length>8) return null;
        var steps=new List<Step>();
        foreach(var phrase in clauses) {
            string text=Regex.Replace(phrase.Trim(),@"^(?:(?:please|desktop|windows)[ ,:]+)+","",RegexOptions.IgnoreCase);
            var edit=Regex.Match(text,@"^(?:type|enter text|టైప్|टाइप)\s+(.+)$",RegexOptions.IgnoreCase);
            if(edit.Success) { steps.Add(new Step("type",edit.Groups[1].Value)); continue; }
            text=text.TrimEnd('.',',','!','?','।');
            var control=Regex.Match(text,@"^(click|press|focus|క్లిక్|क्लिक)\s+(?:on\s+)?(.{1,100})$",RegexOptions.IgnoreCase);
            if(control.Success) {
                steps.Add(new Step(control.Groups[1].Value.ToLowerInvariant()=="focus" ? "focus" : "click",control.Groups[2].Value));
                continue;
            }
            text=text.ToLowerInvariant();
            if(Regex.IsMatch(text,@"^(?:నోట్‌ప్యాడ్|నోట్ ప్యాడ్|नोटपैड) (?:ఓపెన్ చేయి|తెరువు|खोलो)$")) text="open notepad";
            if(Regex.IsMatch(text,@"^(?:క్యాలిక్యులేటర్|कैलकुलेटर) (?:తెరువు|ఓపెన్ చేయి|खोलो)$")) text="open calculator";
            var app=Regex.Match(text,@"^(open|start|launch|switch to) (notepad|calculator|whatsapp)$");
            if(app.Success) { steps.Add(new Step(app.Groups[1].Value=="switch to" ? "switch" : "open",app.Groups[2].Value)); continue; }
            var move=Regex.Match(text,@"^(maximize|minimize|restore)(?: (?:the )?window)?$");
            if(move.Success) { steps.Add(new Step(move.Groups[1].Value,"")); continue; }
            var direction=Regex.Match(text,@"^(scroll (?:up|down)|(?:snap|tile) (?:left|right))$");
            if(!direction.Success) return null;
            steps.Add(new Step(text.StartsWith("scroll") ? "scroll" : "snap",text.Split(' ')[1]));
        }
        return steps;
    }
    static string Failure(string reason) { return "{\"ok\":false,\"reason\":\""+reason+"\"}"; }
    static bool SameWindow(IntPtr handle,int pid) {
        int actual;
        return handle!=IntPtr.Zero && IsWindowVisible(handle) && GetWindowThreadProcessId(handle,out actual)!=0 && actual==pid;
    }
    async void RunDesktop(string input,TaskCompletionSource<string> response) {
        var plan=ParseTask(input);
        string reason=paused || mode.SelectedIndex!=2 ? "drive" : runningTask!=null ? "busy" : plan==null ? "unsupported" : "";
        if(reason!="") {
            if(response!=null) response.TrySetResult(Failure(reason));
            status.Text=reason=="busy" ? "Desktop task in progress." : reason=="drive" ? "Select Drive and resume first." : "Unsupported steps. No action taken.";
            return;
        }
        pickTicket++;
        var job=runningTask=new CancellationTokenSource(45000);
        var cancel=job.Token;
        int completed=0;
        try {
            foreach(var step in plan) {
                cancel.ThrowIfCancellationRequested();
                status.Text="Windows · step "+(completed+1)+" of "+plan.Count+" · "+step.Verb;
                if(step.Verb=="open" || step.Verb=="switch") {
                    if(!await OpenDesktop(step,cancel)) { reason="target"; break; }
                } else {
                    var window=boundWindow;
                    int pid=boundPid;
                    if(!SameWindow(window,pid)) { UnbindWindow(); reason="target"; break; }
                    bool allowWrite=newNotepad;
                    if(step.Verb=="click" || step.Verb=="type" && !allowWrite) {
                        string prompt=step.Verb=="click" ? "Click “"+step.Value+"” once?" : "Enter this text in the empty edit field?\n\n"+step.Value;
                        if(MessageBox.Show(this,boundLabel.Text+"\n"+prompt,Text,MessageBoxButtons.YesNo,
                            MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) { reason="cancelled"; break; }
                    }
                    cancel.ThrowIfCancellationRequested();
                    var action=Task.Run(()=>PerformStep(step,window,pid,cancel),cancel);
                    if(await Task.WhenAny(action,Task.Delay(6000,cancel))!=action) {
                        job.Cancel();
                        reason="cancelled";
                        break;
                    }
                    if(!await action) { reason="blocked"; break; }
                    if(step.Verb=="type") newNotepad=false;
                }
                cancel.ThrowIfCancellationRequested();
                completed++;
                Record("Desktop · "+step.Verb);
                if(completed<plan.Count) await Task.Delay(180,cancel);
            }
        } catch(OperationCanceledException) { reason="cancelled"; }
          catch(Exception) { reason="blocked"; }
        finally {
            if(cancel.IsCancellationRequested) reason="cancelled";
            if(!IsDisposed && reason!="cancelled") {
                status.Text=reason=="" ? "Windows completed "+completed+" step(s)." : "Stopped after "+completed+" step(s). Check the selected window and control.";
            } else if(!IsDisposed && !paused && status.Text.StartsWith("Windows ·")) status.Text="Task cancelled.";
            runningTask=null;
            job.Dispose();
            if(response!=null) response.TrySetResult(reason=="" ? "{\"ok\":true,\"steps\":"+completed+"}" : Failure(reason));
        }
    }
    static bool AppMatches(int pid,string app) {
        using(var p=Process.GetProcessById(pid)) {
            string name=p.ProcessName.ToLowerInvariant();
            return name==app || app=="calculator" && (name=="calculatorapp" || name=="calc");
        }
    }
    async Task<bool> OpenDesktop(Step step,CancellationToken cancel) {
        if(step.Value=="whatsapp") {
            if(step.Verb!="open" || MessageBox.Show(this,"Open WhatsApp?",Text,MessageBoxButtons.YesNo,
                MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) return false;
            cancel.ThrowIfCancellationRequested();
            UnbindWindow();
            Process.Start("whatsapp://");
            return true;
        }
        UnbindWindow();
        if(step.Verb=="switch") {
            IntPtr match=IntPtr.Zero;
            foreach(var p in Process.GetProcessesByName(step.Value=="calculator" ? "CalculatorApp" : "notepad")) {
                using(p) {
                    if(p.MainWindowHandle==IntPtr.Zero) continue;
                    if(match!=IntPtr.Zero) return false;
                    match=p.MainWindowHandle;
                }
            }
            if(!SelectWindow(match,false)) return false;
            if(IsIconic(match)) ShowWindowAsync(match,9);
            return SetForegroundWindow(match);
        }
        string path=System.IO.Path.Combine(Environment.SystemDirectory,step.Value=="notepad" ? "notepad.exe" : "calc.exe");
        using(var app=Process.Start(path)) {
            for(int retry=0;retry<45;retry++) {
                await Task.Delay(120,cancel);
                cancel.ThrowIfCancellationRequested();
                if(app!=null && !app.HasExited) {
                    app.Refresh();
                    if(app.MainWindowHandle!=IntPtr.Zero && AppMatches(app.Id,step.Value) && SelectWindow(app.MainWindowHandle,true)) return true;
                }
                var active=GetForegroundWindow();
                int pid;
                if(GetWindowThreadProcessId(active,out pid)!=0 && AppMatches(pid,step.Value) && SelectWindow(active,false)) return true;
            }
        }
        return false;
    }
    static bool PerformStep(Step step,IntPtr handle,int pid,CancellationToken cancel) {
        cancel.ThrowIfCancellationRequested();
        if(!SameWindow(handle,pid)) return false;
        if(step.Verb=="maximize" || step.Verb=="minimize" || step.Verb=="restore" || step.Verb=="snap") {
            int kind=step.Verb=="maximize" ? 3 : step.Verb=="minimize" ? 6 : 9;
            if(!ShowWindowAsync(handle,kind)) return false;
            for(int j=0;j<20;j++) {
                cancel.ThrowIfCancellationRequested();
                if(!SameWindow(handle,pid)) return false;
                if(kind==3 ? IsZoomed(handle) : kind==6 ? IsIconic(handle) : !IsIconic(handle) && !IsZoomed(handle)) break;
                if(j==19) return false;
                Thread.Sleep(35);
            }
            if(step.Verb!="snap") return true;
            var area=Screen.FromHandle(handle).WorkingArea;
            return SetWindowPos(handle,IntPtr.Zero,step.Value=="left" ? area.Left : area.Left+area.Width/2,area.Top,area.Width/2,area.Height,0x14);
        }
        if(IsIconic(handle)) return false;
        var root=AutomationElement.FromHandle(handle);
        Condition filter;
        if(step.Verb=="type") {
            filter=new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit),
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document));
        } else if(step.Verb=="scroll") filter=new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty,true);
        else {
            filter=new PropertyCondition(AutomationElement.NameProperty,step.Value,PropertyConditionFlags.IgnoreCase);
            if(step.Verb=="click") filter=new AndCondition(filter,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button));
        }
        var matches=root.FindAll(TreeScope.Subtree,filter);
        AutomationElement found=null;
        foreach(AutomationElement item in matches) {
            cancel.ThrowIfCancellationRequested();
            if(!Eligible(item) || item.Current.ProcessId!=pid) continue;
            if(found!=null) return false;
            found=item;
        }
        if(found==null || !Eligible(found) || !SameWindow(handle,pid)) return false;
        var bounds=found.Current.BoundingRectangle;
        if(bounds.IsEmpty || bounds.Width<2 || bounds.Height<2) return false;
        cancel.ThrowIfCancellationRequested();
        switch(step.Verb) {
            case "focus":
                if(!found.Current.IsKeyboardFocusable) return false;
                found.SetFocus();
                return found.Current.HasKeyboardFocus;
            case "click":
                var invoke=(InvokePattern)found.GetCurrentPattern(InvokePattern.Pattern);
                if(!String.Equals(found.Current.Name,step.Value,StringComparison.OrdinalIgnoreCase) || found.Current.BoundingRectangle!=bounds) return false;
                cancel.ThrowIfCancellationRequested();
                invoke.Invoke();
                return true;
            case "type":
                var edit=(ValuePattern)found.GetCurrentPattern(ValuePattern.Pattern);
                if(edit.Current.IsReadOnly || !String.IsNullOrEmpty(edit.Current.Value) || !Eligible(found)) return false;
                cancel.ThrowIfCancellationRequested();
                edit.SetValue(step.Value);
                return edit.Current.Value==step.Value;
            case "scroll":
                var scroll=(ScrollPattern)found.GetCurrentPattern(ScrollPattern.Pattern);
                if(!scroll.Current.VerticallyScrollable) return false;
                cancel.ThrowIfCancellationRequested();
                scroll.Scroll(ScrollAmount.NoAmount,step.Value=="up" ? ScrollAmount.LargeDecrement : ScrollAmount.LargeIncrement);
                return true;
            default: return false;
        }
    }
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
}

using System;
using System.Drawing;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Speech.Recognition;
using System.Speech.Synthesis;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics;

sealed partial class FlyPanel : Form {
    readonly Label status = new Label { AutoSize=true, MaximumSize=new Size(300,0), Text="Microphone off" };
    readonly Label guide = new Label { AutoSize=true, MaximumSize=new Size(300,0), Text="Guide reads the control type under your pointer after 3 seconds." };
    readonly Button voice = new Button { Text="Start listening", AutoSize=true };
    readonly TextBox draft = new TextBox { AccessibleName="Local draft", Multiline=true, Width=280, Height=72, ScrollBars=ScrollBars.Vertical };
    readonly ComboBox reader = new ComboBox { AccessibleName="Read-aloud language", DropDownStyle=ComboBoxStyle.DropDownList, Width=155 };
    readonly Button read = new Button { Text="Read aloud", AutoSize=true };
    SpeechSynthesizer speaker;
    readonly ComboBox mode = new ComboBox { AccessibleName="Operating mode", DropDownStyle=ComboBoxStyle.DropDownList, Width=160 };
    readonly Button pauseBtn = new Button { Text="Pause", AutoSize=true };
    readonly ListBox history = new ListBox { AccessibleName="Recent actions", Width=280, Height=68 };
    bool paused;
    readonly ComboBox language = new ComboBox { AccessibleName="Local speech language", DropDownStyle=ComboBoxStyle.DropDownList, Width=230 };
    readonly Button inspect = new Button { Text="Guide pointer", AutoSize=true };
    readonly Button focus = new Button { Text="Focus highlighted control", AutoSize=true, Visible=false };
    readonly Button scroll = new Button { Text="Scroll highlighted control down", AutoSize=true, Visible=false };
    readonly Button click = new Button { Text="Click highlighted button", AutoSize=true, Visible=false };
    System.Windows.Point targetPoint;
    AutomationElement target;
    const int SelectionMs = 12000;
    readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
    long deadline;
    static readonly int panelProcess=System.Diagnostics.Process.GetCurrentProcess().Id;
    System.Windows.Rect bounds;
    readonly Timer timer = new Timer { Interval=3000 };
    SpeechRecognitionEngine engine;
    Form marker;
    volatile int generation;
    DateTime lastEscape = DateTime.MinValue;
    const int StopId = 101, HotKeyMessage = 0x0312;
    const string ShortcutLabel = "Global Stop (Ctrl+Alt+Shift+F10)";
    readonly CheckBox shortcut = new CheckBox { Text=ShortcutLabel, AutoSize=true };
    bool registered;
    readonly CheckBox bridgeToggle = new CheckBox { Text="Enable Local Bridge (127.0.0.1:47831)", AutoSize=true };
    readonly TextBox bridgeTokenBox = new TextBox { AccessibleName="Bridge pairing token", ReadOnly=true, Width=240, Visible=false };
    readonly Button copyTokenBtn = new Button { Text="Copy token", AutoSize=true, Visible=false };
    TcpListener bridgeListener;
    string bridgeToken = "";
    const int BridgePort = 47831;
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window,int id,uint modifiers,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr window,int id);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread] static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--self-test") {
            if (!Supported("stop") || Supported("send") || !Supported("guide") ||
                Allowed(true,false,true) || Allowed(false,true,false) || !Allowed(false,false,true)) Environment.Exit(1);
            return;
        }
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.Run(new FlyPanel());
    }
    static string[] Phrases(string lang) {
        switch(lang) {
            case "en": return new[]{"stop","cancel","mute","guide","show controls","take a note","find a video","open notepad","open whatsapp","home","pause","click"};
            case "te": return new[]{"ఆపు","రద్దు","మ్యూట్","చూపించు"};
            case "hi": return new[]{"रुको","रद्द करो","म्यूट","दिखाओ"};
            default: throw new ArgumentException("Unsupported language");
        }
    }
    static string Command(string lang,string text) {
        int index=Array.IndexOf(Phrases(lang),text);
        switch(index) {
            case 0: case 1: return "stop";
            case 2: return "mute";
            case 3: return "guide";
            default: return index>=4 ? text : "";
        }
    }
    static bool Supported(string cmd) { return Command("en",cmd)!=""; }
    static bool Allowed(bool password,bool offscreen,bool enabled) {
        return !password && !offscreen && enabled;
    }
    static bool Eligible(AutomationElement element) {
        var info=element.Current;
        return info.ProcessId!=panelProcess && Allowed(info.IsPassword,info.IsOffscreen,info.IsEnabled);
    }
    bool CurrentSelection(int ticket,long expires) {
        return clock.ElapsedMilliseconds<expires && generation==ticket;
    }
    FlyPanel() {
        Text="Spici Fly High";
        StartPosition=FormStartPosition.CenterScreen;
        WindowState=FormWindowState.Maximized;
        AutoScaleMode=AutoScaleMode.None;
        var pin=new CheckBox { Text="Always on top", AutoSize=true };
        pin.CheckedChanged += delegate { TopMost=pin.Checked; };
        focus.Click += delegate { Act(false); };
        scroll.Click += delegate { Act(true); };
        click.Click += delegate { Act(false,true); };
        pauseBtn.Click += delegate { TogglePause(); };
        mode.Items.AddRange(new object[]{"Guide","Dry-run","Drive"});
        mode.SelectedIndex=0;
        mode.SelectedIndexChanged += delegate {
            CancelDesktop();
            ResetGuide();
            Record("Mode · "+mode.SelectedItem);
        };
        voice.Click += delegate { if(engine==null) Listen(); else Mute(); };
        inspect.Click += delegate { Schedule(); };
        timer.Tick += delegate { timer.Stop(); if(marker!=null) ResetGuide(); else Locate(); };
        shortcut.CheckedChanged += delegate {
            if(!shortcut.Checked) { ReleaseShortcut(); return; }
            // Alt + Control + Shift + MOD_NOREPEAT. No keyboard hook.
            registered=RegisterHotKey(Handle,StopId,0x4007,(uint)Keys.F10);
            shortcut.Checked=registered;
            shortcut.Text=registered ? ShortcutLabel : ShortcutLabel+" unavailable";
        };
        bridgeToggle.CheckedChanged += delegate {
            if(bridgeToggle.Checked) StartBridge();
            else StopBridge();
        };
        copyTokenBtn.Click += delegate {
            if(!String.IsNullOrEmpty(bridgeToken)) Clipboard.SetText(bridgeToken);
        };
        language.DisplayMember="DisplayName";
        try {
            foreach(var recognizer in SpeechRecognitionEngine.InstalledRecognizers()) {
                var code=recognizer.Culture.TwoLetterISOLanguageName;
                if(code=="en" || code=="te" || code=="hi") language.Items.Add(recognizer.Culture);
            }
        } catch(Exception) { language.Items.Clear(); }
        if(language.Items.Count>0) language.SelectedIndex=0;
        else {
            language.Enabled=voice.Enabled=false;
            status.Text="Mic off · no supported local speech engine";
        }
        reader.Items.AddRange(new object[]{"English","తెలుగు","हिन्दी"});
        reader.SelectedIndex=0;
        read.Enabled=false;
        var caption=new Label { Text="Offline draft · 800 characters · Stop clears", AutoSize=true };
        read.Click += delegate { if(speaker==null) ReadDraft(null); else Silence(); };
        reader.SelectedIndexChanged += delegate { Silence(); };
        draft.TextChanged += delegate {
            Silence();
            read.Enabled=draft.TextLength<=800 && !String.IsNullOrWhiteSpace(draft.Text);
            caption.Text=draft.TextLength>800 ? "Shorten the draft to 800 characters." : "Offline draft · 800 characters · Stop clears";
        };
        BuildDashboard(pin,caption);
        KeyPreview=true;
        KeyDown += DashboardKeys;
        FormClosing += delegate { Stop(); };
    }
    void ReleaseShortcut() {
        if(registered && IsHandleCreated) UnregisterHotKey(Handle,StopId);
        registered=false;
    }
    protected override void OnHandleDestroyed(EventArgs e) {
        ReleaseBarShortcut();
        ReleaseShortcut();
        StopBridge();
        shortcut.Checked=false;
        base.OnHandleDestroyed(e);
    }
    static bool AllowedOrigin(string origin) {
        return origin=="http://localhost:8080" || origin=="http://127.0.0.1:8080";
    }
    static bool FixedTimeEquals(string a,string b) {
        if(a==null || b==null || a.Length!=b.Length) return false;
        int diff=0;
        for(int i=0;i<a.Length;i++) diff |= a[i]^b[i];
        return diff==0;
    }
    static bool AllowedBridgeAction(string action,string app) {
        if(action=="desktop_task" || action=="cancel_task") return true;
        if(action=="ping" || action=="status" || action=="stop" || action=="pause" || action=="resume" || action=="guide_point") return true;
        if(action=="open_app") return app=="whatsapp" || app=="notepad";
        return false;
    }
    static string NewBridgeToken() {
        var bytes=new byte[16];
        using(var rng=new RNGCryptoServiceProvider()) rng.GetBytes(bytes);
        var sb=new StringBuilder(32);
        for(int i=0;i<bytes.Length;i++) sb.Append(bytes[i].ToString("x2"));
        return sb.ToString();
    }
    void StartBridge() {
        if(bridgeListener!=null) return;
        try {
            var site=siteOrigin.Text.Trim().TrimEnd('/');
            Uri parsed;
            if(site!="" && (!Uri.TryCreate(site,UriKind.Absolute,out parsed) || parsed.Scheme!="https" ||
                parsed.UserInfo!="" || parsed.GetLeftPart(UriPartial.Authority)!=site)) {
                bridgeToggle.Checked=false;
                status.Text="Enter an exact HTTPS site origin or leave it blank for localhost.";
                return;
            }
            bridgeOrigin=site;
            siteOrigin.Enabled=false;
            bridgeToken=NewBridgeToken();
            var listener=new TcpListener(IPAddress.Loopback,BridgePort);
            listener.Start();
            bridgeListener=listener;
            bridgeTokenBox.Text=bridgeToken;
            bridgeTokenBox.Visible=copyTokenBtn.Visible=true;
            Record("Bridge · started");
            Task.Run(delegate { AcceptBridgeLoop(listener,bridgeToken); });
        } catch(Exception) {
            StopBridge();
            status.Text="Local bridge unavailable on port "+BridgePort;
        }
    }
    void StopBridge() {
        var listener=bridgeListener;
        if(listener!=null) CancelDesktop();
        bridgeOrigin="";
        siteOrigin.Enabled=true;
        bridgeListener=null;
        bridgeToken="";
        if(listener!=null) {
            try { listener.Stop(); } catch(Exception) {}
        }
        if(bridgeTokenBox!=null) {
            bridgeTokenBox.Text="";
            bridgeTokenBox.Visible=copyTokenBtn.Visible=false;
        }
        if(bridgeToggle!=null && bridgeToggle.Checked) bridgeToggle.Checked=false;
    }
    void AcceptBridgeLoop(TcpListener listener,string token) {
        while(bridgeListener==listener) {
            TcpClient client=null;
            try {
                client=listener.AcceptTcpClient();
                client.ReceiveTimeout=client.SendTimeout=2000;
                if(!bridgeSlots.Wait(0)) continue;
                var connection=client;
                client=null;
                Task.Run(delegate {
                    try { using(connection) HandleBridgeClient(connection,listener,token); }
                    catch(System.IO.IOException) {}
                    catch(ObjectDisposedException) {}
                    finally { bridgeSlots.Release(); }
                });
            } catch(Exception) {
                if(bridgeListener!=listener) break;
            } finally {
                if(client!=null) { try { client.Close(); } catch(Exception) {} }
            }
        }
    }
    bool TrustedSite(string origin) { return AllowedOrigin(origin) || (origin!="" && origin==bridgeOrigin); }
    void WriteHttp(NetworkStream stream,string statusLine,string origin,string json) {
        var sb=new StringBuilder();
        sb.Append("HTTP/1.1 ").Append(statusLine).Append("\r\n");
        sb.Append("Cache-Control: no-store\r\nConnection: close\r\n");
        if(TrustedSite(origin)) {
            sb.Append("Access-Control-Allow-Origin: ").Append(origin).Append("\r\n");
            sb.Append("Access-Control-Allow-Headers: Content-Type, Authorization\r\n");
            sb.Append("Access-Control-Allow-Methods: POST, OPTIONS\r\n");
            sb.Append("Access-Control-Allow-Private-Network: true\r\n");
        }
        var bodyBytes=Encoding.UTF8.GetBytes(json ?? "");
        sb.Append("Content-Type: application/json\r\nContent-Length: ").Append(bodyBytes.Length).Append("\r\n\r\n");
        var headBytes=Encoding.ASCII.GetBytes(sb.ToString());
        stream.Write(headBytes,0,headBytes.Length);
        if(bodyBytes.Length>0) stream.Write(bodyBytes,0,bodyBytes.Length);
    }
    void HandleBridgeClient(TcpClient client,TcpListener listener,string token) {
        var stream=client.GetStream();
        var buf=new byte[8192];
        int total=0;
        while(total<buf.Length) {
            int n=stream.Read(buf,total,buf.Length-total);
            if(n<=0) break;
            total+=n;
            if(Encoding.ASCII.GetString(buf,0,total).Contains("\r\n\r\n")) break;
        }
        if(total==0 || bridgeListener!=listener) return;
        string raw=Encoding.UTF8.GetString(buf,0,total);
        int sep=raw.IndexOf("\r\n\r\n",StringComparison.Ordinal);
        if(sep<0) { WriteHttp(stream,"400 Bad Request","","{}"); return; }
        var lines=raw.Substring(0,sep).Split(new[]{"\r\n"},StringSplitOptions.None);
        var parts=lines[0].Split(' ');
        if(parts.Length<2 || parts[1]!="/v1/action") { WriteHttp(stream,"404 Not Found","","{}"); return; }
        string origin="", auth="";
        int contentLen=0;
        for(int i=1;i<lines.Length;i++) {
            int c=lines[i].IndexOf(':');
            if(c<=0) continue;
            string k=lines[i].Substring(0,c).Trim().ToLowerInvariant();
            string v=lines[i].Substring(c+1).Trim();
            if(k=="origin") origin=v;
            else if(k=="authorization") auth=v;
            else if(k=="content-length") int.TryParse(v,out contentLen);
        }
        if(!TrustedSite(origin)) { WriteHttp(stream,"403 Forbidden","","{}"); return; }
        if(parts[0]=="OPTIONS") { WriteHttp(stream,"204 No Content",origin,""); return; }
        if(parts[0]!="POST") { WriteHttp(stream,"405 Method Not Allowed",origin,"{}"); return; }
        if(!auth.StartsWith("Bearer ",StringComparison.Ordinal) || !FixedTimeEquals(auth.Substring(7),token)) {
            WriteHttp(stream,"401 Unauthorized",origin,"{}");
            return;
        }
        int start=sep+4;
        if(contentLen<2 || contentLen>buf.Length-start) { WriteHttp(stream,"400 Bad Request",origin,"{}"); return; }
        while(total<start+contentLen) {
            int read=stream.Read(buf,total,start+contentLen-total);
            if(read<=0) return;
            total+=read;
        }
        BridgeRequest payload;
        try {
            var parser=new System.Web.Script.Serialization.JavaScriptSerializer { RecursionLimit=3, MaxJsonLength=8192 };
            payload=parser.Deserialize<BridgeRequest>(Encoding.UTF8.GetString(buf,start,contentLen));
            if(payload==null) throw new ArgumentException();
        } catch(Exception) { WriteHttp(stream,"400 Bad Request",origin,"{}"); return; }
        string action=payload.action, app=payload.app;
        if(!AllowedBridgeAction(action,app)) { WriteHttp(stream,"400 Bad Request",origin,"{\"ok\":false}"); return; }
        if(IsDisposed || !IsHandleCreated) { WriteHttp(stream,"503 Service Unavailable",origin,"{}"); return; }
        if(action=="ping") { WriteHttp(stream,"200 OK",origin,"{\"ok\":true,\"desktop\":true,\"platform\":\"windows\",\"version\":\"0.7.0\"}"); return; }
        if(action=="desktop_task") {
            var result=new TaskCompletionSource<string>();
            BeginInvoke((MethodInvoker)delegate {
                if(IsDisposed || listener!=bridgeListener) { result.TrySetResult(Failure("cancelled")); return; }
                RunDesktop(payload.text,result);
            });
            WriteHttp(stream,"200 OK",origin,result.Task.Wait(50000) ? result.Task.Result : Failure("cancelled"));
            return;
        }
        if(action=="status") {
            WriteHttp(stream,"200 OK",origin,"{\"ok\":true,\"paused\":"+(paused?"true":"false")+",\"listening\":"+(engine!=null?"true":"false")+"}");
            return;
        }
        BeginInvoke((MethodInvoker)delegate {
            if(IsDisposed || listener!=bridgeListener) return;
            Record("Bridge · "+action);
            if(action=="stop") Stop();
            else if(action=="cancel_task") CancelDesktop();
            else if(action=="pause" && !paused) TogglePause();
            else if(action=="resume" && paused) TogglePause();
            else if(action=="guide_point") Schedule();
            else if(action=="open_app" && !paused) OpenApp(app);
        });
        WriteHttp(stream,"200 OK",origin,"{\"ok\":true}");
    }
    protected override void WndProc(ref Message message) {
        if(message.Msg==HotKeyMessage && message.WParam==(IntPtr)BarId && barRegistered) {
            ToggleBar();
            return;
        }
        if(message.Msg==HotKeyMessage && message.WParam==(IntPtr)StopId && registered) {
            Stop();
            return;
        }
        base.WndProc(ref message);
    }
    void Silence() {
        var old=speaker;
        if(old==null) return;
        speaker=null;
        read.Text="Read aloud";
        status.Text="Microphone off";
        try { old.SpeakAsyncCancelAll(); }
        catch(InvalidOperationException) {}
        finally { old.Dispose(); }
    }
    void Record(string label) {
        // Fixed operational labels only; never store drafts, window titles or control values.
        history.Items.Insert(0,DateTime.Now.ToString("HH:mm:ss")+" · "+label);
        while(history.Items.Count>10) history.Items.RemoveAt(history.Items.Count-1);
    }
    void TogglePause() {
        paused=!paused;
        if(paused) {
            CancelDesktop();
            ResetGuide();
            Mute();
            pauseBtn.Text="Resume";
            status.Text="Paused";
            Record("Session · paused");
        } else {
            pauseBtn.Text="Pause";
            status.Text="Microphone off";
            Record("Session · resumed");
        }
    }
    void ReadDraft(System.IO.Stream output) {
        if(paused || draft.TextLength>800 || String.IsNullOrWhiteSpace(draft.Text)) return;
        Mute();
        try {
            var active=speaker=new SpeechSynthesizer();
            var code=new[]{"en","te","hi"}[reader.SelectedIndex];
            var installed=System.Linq.Enumerable.FirstOrDefault(active.GetInstalledVoices(),
                v=>v.Enabled && v.VoiceInfo.Culture.TwoLetterISOLanguageName==code);
            if(installed==null) {
                Silence();
                status.Text="Install a local voice for this language.";
                return;
            }
            active.SelectVoice(installed.VoiceInfo.Name);
            if(output!=null) active.SetOutputToWaveStream(output);
            else active.SetOutputToDefaultAudioDevice();
            active.SpeakCompleted += delegate(object sender,SpeakCompletedEventArgs e) {
                if(IsDisposed || !IsHandleCreated) return;
                BeginInvoke((MethodInvoker)delegate {
                    if(active!=speaker) return;
                    Silence();
                    if(e.Error!=null) status.Text="Playback unavailable";
                });
            };
            read.Text="Mute audio";
            status.Text="Reading aloud · microphone off";
            Record("Draft · read requested");
            active.SpeakAsync(draft.Text);
        } catch(Exception) { Silence(); status.Text="Playback unavailable"; }
    }
    void Mute() {
        Silence();
        wakeOnly=false;
        var old=engine;
        engine=null;
        if(old!=null) {
            try { old.RecognizeAsyncCancel(); } catch(InvalidOperationException) {}
            old.Dispose();
        }
        voice.Text="Start listening";
        status.Text="Microphone off";
        UpdateMic();
        language.Enabled=language.Items.Count>0;
    }
    static Grammar LocalGrammar(System.Globalization.CultureInfo culture) {
        var grammar=new GrammarBuilder { Culture=culture };
        grammar.Append(new Choices(Phrases(culture.TwoLetterISOLanguageName)));
        return new Grammar(grammar);
    }
    static Grammar WakeGrammar(System.Globalization.CultureInfo culture) {
        var grammar=new GrammarBuilder { Culture=culture };
        var words=new Choices("stop","cancel","mute","hey fly high");
        foreach(string phrase in Phrases("en")) words.Add("hey fly high "+phrase);
        grammar.Append(words);
        return new Grammar(grammar);
    }
    void Listen() {
        if(paused) return;
        Silence();
        try {
            var culture=language.SelectedItem as System.Globalization.CultureInfo;
            if(culture==null) return;
            string code=culture.TwoLetterISOLanguageName;
            var active=new SpeechRecognitionEngine(culture);
            engine=active;
            active.LoadGrammar(wakeOnly ? WakeGrammar(culture) : LocalGrammar(culture));
            active.SpeechRecognized += delegate(object sender,SpeechRecognizedEventArgs e) {
                if(active!=engine || e.Result.Confidence<0.75) return;
                var text=e.Result.Text;
                if(wakeOnly && text=="hey fly high") { Mute(); Listen(); return; }
                const string prefix="hey fly high ";
                if(wakeOnly && text.StartsWith(prefix)) text=text.Substring(prefix.Length);
                string action=Command(code,text);
                if(action!="") RunCommand(action);
            };
            active.RecognizeCompleted += delegate { if(active==engine) Mute(); };
            active.SetInputToDefaultAudioDevice();
            active.RecognizeAsync(RecognizeMode.Multiple);
            voice.Text="Mute";
            language.Enabled=false;
            status.Text=wakeOnly ? "Listening for “Hey Fly High”" : "Listening locally · "+culture.DisplayName;
            UpdateMic();
        } catch(Exception) { Mute(); status.Text="Mic off · check local speech and microphone access."; }
    }
    void ResetGuide() {
        generation++;
        timer.Stop();
        target=null;
        click.Visible=focus.Visible=scroll.Visible=false;
        if(marker!=null) { marker.Dispose(); marker=null; }
        guide.Text="Guide reads the control type under your pointer after 3 seconds.";
    }
    void Stop() {
        lastEscape=DateTime.MinValue;
        CancelDesktop();
        UnbindWindow();
        StopBridge();
        paused=false;
        pauseBtn.Text="Pause";
        mode.SelectedIndex=0;
        ResetGuide();
        draft.Clear();
        draft.ClearUndo();
        history.Items.Clear();
        Mute();
        ClearDashboard();
    }
    void Schedule() {
        if(paused) return;
        Navigate(3);
        ResetGuide();
        guide.Text="Move pointer to a control · reading in 3 seconds";
        timer.Interval=3000;
        timer.Start();
    }
    AutomationElement TakeSelection() {
        var selected=target;
        target=null;
        return selected;
    }
    async void Act(bool down,bool invoke=false) {
        if(paused || mode.SelectedIndex!=2) { ResetGuide(); return; }
        var selected=TakeSelection();
        if(selected==null) return;
        long expires=deadline;
        var expected=bounds;
        int ticket=generation;
        click.Visible=focus.Visible=scroll.Visible=false;
        var point=targetPoint;
        if(invoke && MessageBox.Show(this,"Click the highlighted Windows button once? Check the target before continuing.",
            Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) {
            if(ticket==generation) ResetGuide();
            return;
        }
        if(ticket!=generation) return;
        if(marker!=null) marker.Hide();
        guide.Text="Verifying highlighted control…";
        try {
            await Task.Run(delegate {
                if(!CurrentSelection(ticket,expires) || !Eligible(selected) ||
                   selected.Current.BoundingRectangle!=expected) throw new InvalidOperationException();
                if(invoke) {
                    if(selected.Current.ControlType!=ControlType.Button ||
                       !Automation.Compare(selected,AutomationElement.FromPoint(point))) throw new InvalidOperationException();
                    var pattern=(InvokePattern)selected.GetCurrentPattern(InvokePattern.Pattern);
                    if(!CurrentSelection(ticket,expires)) throw new InvalidOperationException();
                    pattern.Invoke();
                } else if(down) {
                    var pattern=(ScrollPattern)selected.GetCurrentPattern(ScrollPattern.Pattern);
                    if(pattern.Current.VerticallyScrollable && CurrentSelection(ticket,expires))
                        pattern.Scroll(ScrollAmount.NoAmount,ScrollAmount.SmallIncrement);
                    else throw new InvalidOperationException();
                } else if(selected.Current.IsKeyboardFocusable && CurrentSelection(ticket,expires)) selected.SetFocus();
                else throw new InvalidOperationException();
            });
            if(ticket!=generation) return;
            ResetGuide();
            guide.Text=invoke ? "Click requested" : down ? "Scroll requested" : "Focus requested";
            Record("Drive · "+guide.Text);
        } catch(Exception) {
            if(ticket!=generation) return;
            ResetGuide();
            Record("Drive · target unavailable");
            guide.Text="Target changed or unavailable. Guide again.";
        }
    }
    async void Locate() {
        if(paused) return;
        int ticket=generation;
        int currentMode=mode.SelectedIndex;
        var p=Cursor.Position;
        guide.Text="Checking control type…";
        try {
            var result=await Task.Run(delegate {
                var element=AutomationElement.FromPoint(new System.Windows.Point(p.X,p.Y));
                if(!Eligible(element)) throw new InvalidOperationException();
                var info=element.Current;
                object pattern;
                bool canScroll=element.TryGetCurrentPattern(ScrollPattern.Pattern,out pattern) &&
                    ((ScrollPattern)pattern).Current.VerticallyScrollable;
                bool canClick=info.ControlType==ControlType.Button && element.TryGetCurrentPattern(InvokePattern.Pattern,out pattern);
                return new { Bounds=info.BoundingRectangle, Kind=info.LocalizedControlType,
                    Element=element, Focus=info.IsKeyboardFocusable, Scroll=canScroll, Click=canClick };
            });
            if(ticket!=generation) return;
            var r=result.Bounds;
            if(r.IsEmpty || r.Width<4 || r.Height<4 || r.Width>2000 || r.Height>1400) throw new InvalidOperationException();
            if(currentMode==1) {
                guide.Text="Dry-run · "+result.Kind+" · focus "+(result.Focus?"yes":"no")+", scroll "+(result.Scroll?"yes":"no")+", click "+(result.Click?"yes":"no");
                Record("Dry-run · inspected");
                return;
            }
            guide.Text=currentMode==2
                ? "Drive · "+result.Kind+" · selection expires in 12 seconds"
                : "Guide · "+result.Kind+" · highlighted for 12 seconds";
            target=currentMode==2 ? result.Element : null;
            deadline=clock.ElapsedMilliseconds+SelectionMs;
            bounds=r;
            targetPoint=new System.Windows.Point(p.X,p.Y);
            click.Visible=currentMode==2 && result.Click;
            focus.Visible=currentMode==2 && result.Focus;
            scroll.Visible=currentMode==2 && result.Scroll;
            Record(currentMode==2 ? "Drive · target selected" : "Guide · highlighted");
            marker=new Outline(bar.Visible ? bar.Location : PointToScreen(new Point(Px(45),Px(45))),Px(36));
            marker.Bounds=new Rectangle((int)r.X,(int)r.Y,(int)r.Width,(int)r.Height);
            marker.Show();
            timer.Interval=SelectionMs;
            timer.Start();
        } catch(Exception) { if(ticket==generation) { ResetGuide(); guide.Text="Control unavailable"; } }
    }
    class Overlay : Form {
        public Overlay() {
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.Manual;
            ShowInTaskbar=false;
            TopMost=true;
            BackColor=TransparencyKey=Color.Magenta;
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams {
            get { var cp=base.CreateParams; cp.ExStyle |= 0x08080020; return cp; }
        }
    }
    sealed class Outline : Overlay {
        readonly Overlay wing=new Overlay();
        readonly Timer flight=new Timer { Interval=16 };
        public Outline(Point start,int size) {
            wing.Size=new Size(size,size);
            wing.Paint+=delegate(object sender,PaintEventArgs e) {
                e.Graphics.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                e.Graphics.FillEllipse(Brushes.RoyalBlue,0,0,size-1,size-1);
                Wing(e.Graphics,Color.White,size/6,size/6,size*2/3);
            };
            Shown+=delegate {
                var area=Screen.FromRectangle(Bounds).WorkingArea;
                var end=new Point(Math.Min(area.Right-size,Right-size/2),Top-size>=area.Top ? Top-size : Math.Min(area.Bottom-size,Bottom));
                bool animate=SystemInformation.IsMenuAnimationEnabled;
                wing.Location=animate ? start : end;
                wing.Show(this);
                if(!animate) return;
                var elapsed=Stopwatch.StartNew();
                flight.Tick+=delegate {
                    double t=Math.Min(1,elapsed.ElapsedMilliseconds/480.0);
                    double ease=1-Math.Pow(1-t,3);
                    wing.Location=new Point(start.X+(int)((end.X-start.X)*ease),start.Y+(int)((end.Y-start.Y)*ease-50*Math.Sin(Math.PI*ease)));
                    if(t>=1) flight.Stop();
                };
                flight.Start();
            };
            VisibleChanged+=delegate { if(!Visible) { flight.Stop(); wing.Hide(); } };
            Disposed+=delegate { flight.Dispose(); wing.Dispose(); };
        }
        protected override void OnPaint(PaintEventArgs e) {
            using(var pen=new Pen(Color.DeepSkyBlue,5)) e.Graphics.DrawRectangle(pen,0,0,Width-1,Height-1);
        }
    }
}

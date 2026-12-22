using System;
using System.Drawing;
using System.Windows.Forms;
using System.Windows.Automation;
using System.Speech.Recognition;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

sealed class FlyPanel : Form {
    readonly Label status = new Label { AutoSize=true, MaximumSize=new Size(300,0), Text="Microphone off" };
    readonly Label guide = new Label { AutoSize=true, MaximumSize=new Size(300,0), Text="Guide reads the control type under your pointer after 3 seconds." };
    readonly Button voice = new Button { Text="Start listening", AutoSize=true };
    readonly Button inspect = new Button { Text="Guide pointer", AutoSize=true };
    readonly Button focus = new Button { Text="Focus highlighted control", AutoSize=true, Visible=false };
    readonly Button scroll = new Button { Text="Scroll highlighted control down", AutoSize=true, Visible=false };
    AutomationElement target;
    System.Windows.Rect bounds;
    readonly Timer timer = new Timer { Interval=3000 };
    SpeechRecognitionEngine engine;
    Form marker;
    volatile int generation;
    DateTime lastEscape = DateTime.MinValue;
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
    static bool Supported(string cmd) { return cmd=="stop" || cmd=="guide" || cmd=="mute"; }
    static bool Allowed(bool password,bool offscreen,bool enabled) {
        return !password && !offscreen && enabled;
    }
    FlyPanel() {
        Text="Spici Fly High";
        FormBorderStyle=FormBorderStyle.FixedToolWindow;
        AutoSize=true;
        AutoSizeMode=AutoSizeMode.GrowAndShrink;
        Font=new Font("Segoe UI",10);
        BackColor=Color.FromArgb(15,22,42);
        ForeColor=Color.White;
        StartPosition=FormStartPosition.Manual;
        SizeChanged += delegate {
            if(!Visible) return;
            Rectangle area=Screen.FromControl(this).WorkingArea;
            if(Bottom>area.Bottom) Top=Math.Max(area.Top,area.Bottom-Height-12);
        };
        Shown += delegate {
            Rectangle area=Screen.FromControl(this).WorkingArea;
            Location=new Point(area.Right-Width-20,area.Bottom-Height-20);
        };
        var box=new FlowLayoutPanel { AutoSize=true, FlowDirection=FlowDirection.TopDown, Padding=new Padding(16), WrapContents=false };
        var pin=new CheckBox { Text="Always on top", AutoSize=true };
        pin.CheckedChanged += delegate { TopMost=pin.Checked; };
        var stop=new Button { Text="Stop", BackColor=Color.Crimson, AutoSize=true };
        focus.BackColor=scroll.BackColor=inspect.BackColor=voice.BackColor=Color.FromArgb(49,72,110);
        focus.Click += delegate { Act(false); };
        scroll.Click += delegate { Act(true); };
        stop.Click += delegate { Stop(); };
        voice.Click += delegate { if(engine==null) Listen(); else Mute(); };
        inspect.Click += delegate { Schedule(); };
        timer.Tick += delegate { timer.Stop(); if(marker!=null) ResetGuide(); else Locate(); };
        box.Controls.AddRange(new Control[]{status,voice,pin,guide,inspect,stop,focus,scroll});
        Controls.Add(box);
        KeyPreview=true;
        KeyDown += delegate(object sender,KeyEventArgs e) {
            if(e.KeyCode!=Keys.Escape) return;
            if((DateTime.UtcNow-lastEscape).TotalMilliseconds<600) Stop();
            lastEscape=DateTime.UtcNow;
        };
        FormClosing += delegate { Stop(); };
    }
    void Mute() {
        var old=engine;
        engine=null;
        if(old!=null) {
            try { old.RecognizeAsyncCancel(); } catch(InvalidOperationException) {}
            old.Dispose();
        }
        status.Text="Microphone off";
        voice.Text="Start listening";
    }
    void Listen() {
        try {
            var active=new SpeechRecognitionEngine(new System.Globalization.CultureInfo("en-US"));
            engine=active;
            active.LoadGrammar(new Grammar(new GrammarBuilder(new Choices("stop","guide","mute")) {
                Culture=active.RecognizerInfo.Culture
            }));
            active.SpeechRecognized += delegate(object sender,SpeechRecognizedEventArgs e) {
                if(active!=engine || e.Result.Confidence<0.75 || !Supported(e.Result.Text)) return;
                if(e.Result.Text=="stop") Stop();
                else if(e.Result.Text=="mute") Mute();
                else Schedule();
            };
            active.RecognizeCompleted += delegate { if(active==engine) Mute(); };
            active.SetInputToDefaultAudioDevice();
            active.RecognizeAsync(RecognizeMode.Multiple);
            voice.Text="Mute";
            status.Text="Listening locally · say guide, mute or stop";
        } catch(Exception) { Mute(); status.Text="Mic off · check English (US) speech and microphone access."; }
    }
    void ResetGuide() {
        generation++;
        timer.Stop();
        target=null;
        focus.Visible=scroll.Visible=false;
        if(marker!=null) { marker.Dispose(); marker=null; }
        guide.Text="Guide reads the control type under your pointer after 3 seconds.";
    }
    void Stop() { ResetGuide(); Mute(); }
    void Schedule() {
        ResetGuide();
        guide.Text="Move pointer to a control · reading in 3 seconds";
        timer.Interval=3000;
        timer.Start();
    }
    async void Act(bool down) {
        var selected=target;
        if(selected==null) return;
        var expected=bounds;
        int ticket=generation;
        focus.Visible=scroll.Visible=false;
        guide.Text="Verifying highlighted control…";
        try {
            await Task.Run(delegate {
                var info=selected.Current;
                if(!Allowed(info.IsPassword,info.IsOffscreen,info.IsEnabled) ||
                   info.BoundingRectangle!=expected) throw new InvalidOperationException();
                if(down) {
                    var pattern=(ScrollPattern)selected.GetCurrentPattern(ScrollPattern.Pattern);
                    if(pattern.Current.VerticallyScrollable && ticket==generation)
                        pattern.Scroll(ScrollAmount.NoAmount,ScrollAmount.SmallIncrement);
                    else throw new InvalidOperationException();
                } else if(info.IsKeyboardFocusable && ticket==generation) selected.SetFocus();
                else throw new InvalidOperationException();
            });
            if(ticket!=generation) return;
            ResetGuide();
            guide.Text=down ? "Scroll requested" : "Focus requested";
        } catch(Exception) {
            if(ticket!=generation) return;
            ResetGuide();
            guide.Text="Target changed or unavailable. Guide again.";
        }
    }
    async void Locate() {
        int ticket=generation;
        var p=Cursor.Position;
        guide.Text="Checking control type…";
        try {
            var result=await Task.Run(delegate {
                var element=AutomationElement.FromPoint(new System.Windows.Point(p.X,p.Y));
                var info=element.Current;
                if(!Allowed(info.IsPassword,info.IsOffscreen,info.IsEnabled) ||
                    info.ProcessId==System.Diagnostics.Process.GetCurrentProcess().Id) throw new InvalidOperationException();
                object pattern;
                bool canScroll=element.TryGetCurrentPattern(ScrollPattern.Pattern,out pattern) &&
                    ((ScrollPattern)pattern).Current.VerticallyScrollable;
                return new { Bounds=info.BoundingRectangle, Kind=info.LocalizedControlType,
                    Element=element, Focus=info.IsKeyboardFocusable, Scroll=canScroll };
            });
            if(ticket!=generation) return;
            var r=result.Bounds;
            if(r.IsEmpty || r.Width<4 || r.Height<4 || r.Width>2000 || r.Height>1400) throw new InvalidOperationException();
            guide.Text="Control · "+result.Kind+" · selection expires in 12 seconds";
            target=result.Element;
            bounds=r;
            focus.Visible=result.Focus;
            scroll.Visible=result.Scroll;
            marker=new Outline();
            marker.Bounds=new Rectangle((int)r.X,(int)r.Y,(int)r.Width,(int)r.Height);
            marker.Show();
            timer.Interval=12000;
            timer.Start();
        } catch(Exception) { if(ticket==generation) { ResetGuide(); guide.Text="Control unavailable"; } }
    }
    sealed class Outline : Form {
        public Outline() {
            FormBorderStyle=FormBorderStyle.None;
            ShowInTaskbar=false;
            TopMost=true;
            BackColor=TransparencyKey=Color.Magenta;
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams {
            get { var cp=base.CreateParams; cp.ExStyle |= 0x08080020; return cp; }
        }
        protected override void OnPaint(PaintEventArgs e) {
            using(var pen=new Pen(Color.DeepSkyBlue,5)) e.Graphics.DrawRectangle(pen,0,0,Width-1,Height-1);
        }
    }
}

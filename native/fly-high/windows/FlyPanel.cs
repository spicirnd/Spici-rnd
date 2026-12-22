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
    readonly Timer timer = new Timer { Interval=3000 };
    SpeechRecognitionEngine engine;
    Form marker;
    int generation;
    DateTime lastEscape = DateTime.MinValue;
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread] static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--self-test") {
            if (!Supported("stop") || Supported("send") || !Supported("guide")) Environment.Exit(1);
            return;
        }
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.Run(new FlyPanel());
    }
    static bool Supported(string cmd) { return cmd=="stop" || cmd=="guide" || cmd=="mute"; }
    FlyPanel() {
        Text="Spici Fly High";
        FormBorderStyle=FormBorderStyle.FixedToolWindow;
        AutoSize=true;
        AutoSizeMode=AutoSizeMode.GrowAndShrink;
        Font=new Font("Segoe UI",10);
        BackColor=Color.FromArgb(15,22,42);
        ForeColor=Color.White;
        StartPosition=FormStartPosition.Manual;
        Shown += delegate {
            Rectangle area=Screen.FromControl(this).WorkingArea;
            Location=new Point(area.Right-Width-20,area.Bottom-Height-20);
        };
        var box=new FlowLayoutPanel { AutoSize=true, FlowDirection=FlowDirection.TopDown, Padding=new Padding(16), WrapContents=false };
        var pin=new CheckBox { Text="Always on top", AutoSize=true };
        pin.CheckedChanged += delegate { TopMost=pin.Checked; };
        var stop=new Button { Text="Stop", BackColor=Color.Crimson, AutoSize=true };
        inspect.BackColor=voice.BackColor=Color.FromArgb(49,72,110);
        stop.Click += delegate { Stop(); };
        voice.Click += delegate { if(engine==null) Listen(); else Mute(); };
        inspect.Click += delegate { Schedule(); };
        timer.Tick += delegate { timer.Stop(); if(marker!=null) ResetGuide(); else Locate(); };
        box.Controls.AddRange(new Control[]{status,voice,pin,guide,inspect,stop});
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
        if(marker!=null) { marker.Dispose(); marker=null; }
        guide.Text="Guide reads the control type under your pointer after 3 seconds.";
    }
    void Stop() { ResetGuide(); Mute(); }
    void Schedule() {
        ResetGuide();
        guide.Text="Move pointer to a control · reading in 3 seconds";
        timer.Start();
    }
    async void Locate() {
        int ticket=generation;
        var p=Cursor.Position;
        guide.Text="Checking control type…";
        try {
            var result=await Task.Run(delegate {
                var element=AutomationElement.FromPoint(new System.Windows.Point(p.X,p.Y));
                var info=element.Current;
                if(info.IsPassword) throw new InvalidOperationException();
                return new { Bounds=info.BoundingRectangle, Kind=info.LocalizedControlType };
            });
            if(ticket!=generation) return;
            var r=result.Bounds;
            if(r.IsEmpty || r.Width<4 || r.Height<4 || r.Width>2000 || r.Height>1400) throw new InvalidOperationException();
            guide.Text="Control · "+result.Kind;
            marker=new Outline();
            marker.Bounds=new Rectangle((int)r.X,(int)r.Y,(int)r.Width,(int)r.Height);
            marker.Show();
            timer.Start();
        } catch(Exception) { if(ticket==generation) guide.Text="Control unavailable"; }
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

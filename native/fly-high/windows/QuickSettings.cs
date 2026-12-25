using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

sealed partial class FlyPanel {
    readonly Panel menuMain=new Panel(), menuMore=new Panel();
    readonly Panel menuAI=new Panel(), menuModes=new Panel();
    readonly Face[] barThemes=new Face[3];
    Face menuButton, barClose, menuVoice, menuMode, menuAccess, menuShortcut;
    bool menuOpen, changingPin;
    Form setupWindow;

    void BringDashboard(int page) {
        if(WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
        Activate();
        Navigate(page);
    }
    Face MenuRow(Panel parent,int y,string label,string detail,Action click) {
        var row=ButtonOn(parent,label,"option",18,click);
        row.AccessibleDescription=detail;
        Place(row,0,y,414,detail==null ? 54 : 70);
        return row;
    }
    void BuildMenu(CheckBox pin) {
        menuButton=ButtonOn(bar,"Quick settings","tool",17,SwitchMenu,"\uE9E9");
        barClose=ButtonOn(bar,"Hide floating bar","plain",16,ToggleBar,"\uE8BB");
        menuMain.Visible=menuMore.Visible=menuAI.Visible=menuModes.Visible=false;
        bar.Controls.AddRange(new Control[]{menuMain,menuMore,menuAI,menuModes});
        Place(menuMain,13,56,414,514);
        Place(menuMore,13,56,414,320);
        Place(menuAI,13,56,414,195);
        Place(menuModes,13,56,414,320);
        MenuRow(menuMain,0,"Your AI","Local commands",delegate { OpenMenu(menuAI); });
        menuVoice=MenuRow(menuMain,70,"Voice","Windows speech",delegate { BringDashboard(1); });
        menuMode=MenuRow(menuMain,140,"Task mode","Guide",delegate { OpenMenu(menuModes); });
        menuAccess=MenuRow(menuMain,210,"Access","Windows",delegate { BringDashboard(2); });
        menuShortcut=MenuRow(menuMain,280,"Shortcut","Ctrl + Space",delegate { BringDashboard(5); });
        var label=new Label { Text="Appearance",Font=Typeface(18),TextAlign=ContentAlignment.MiddleLeft };
        menuMain.Controls.Add(label);
        Place(label,9,353,156,52);
        for(int i=0;i<3;i++) {
            int choice=i;
            barThemes[i]=ButtonOn(menuMain,themes[i].Text,"theme",15,delegate { ApplyTheme(choice); });
            Place(barThemes[i],197+i*70,360,70,37);
        }
        var top=ButtonOn(menuMain,"Always on top","pin",18,delegate {
            // Setting TopMost activates the dashboard even when the user stays in the menu.
            changingPin=true;
            try { pin.Checked=!pin.Checked; bar.Activate(); }
            finally { changingPin=false; }
        });
        Place(top,0,406,414,54);
        pin.CheckedChanged+=delegate {
            top.Selected=pin.Checked;
            top.AccessibleName=pin.Text+(pin.Checked ? " on" : " off");
            top.Invalidate();
        };
        MenuRow(menuMain,460,"More",null,delegate { OpenMenu(menuMore); });
        MenuBack(menuMore,"More");
        MenuBack(menuAI,"Your AI");
        MenuBack(menuModes,"Task mode");
        MenuRow(menuAI,48,"Local commands","Windows speech and accessibility",delegate { BringDashboard(1); });
        MenuRow(menuAI,118,"Spici AI and Gemini Live","Pair Fly High in your browser",delegate { BringDashboard(2); });
        string[] hints={"Highlight a control.","Preview a selection.","Confirm before clicking a control."};
        for(int i=0;i<mode.Items.Count;i++) {
            int choice=i;
            var button=MenuRow(menuModes,48+i*70,mode.Items[i].ToString(),hints[i],delegate { mode.SelectedIndex=choice; });
            button.Tag=choice;
            button.Selected=choice==mode.SelectedIndex;
            mode.SelectedIndexChanged+=delegate {
                button.Selected=choice==mode.SelectedIndex;
                button.Invalidate();
            };
        }
        MenuRow(menuModes,258,"Open Tasks",null,delegate { BringDashboard(3); });
        MenuRow(menuMore,48,"What you can say","Voice and local phrases",delegate { BringDashboard(1); });
        MenuRow(menuMore,118,"Activity","Actions in this session",delegate { BringDashboard(4); });
        MenuRow(menuMore,188,"Settings","Window and shortcuts",delegate { BringDashboard(5); });
        MenuRow(menuMore,258,"Set up again",null,ShowSetup);
        ResizeBar(330,53);
    }
    void MenuBack(Panel page,string text) {
        var back=ButtonOn(page,"‹    "+text,"plain",18,delegate { OpenMenu(menuMain); });
        Place(back,0,0,32+text.Length*12,48);
    }
    void ResizeBar(int width,int height) {
        var area=Screen.FromControl(bar).WorkingArea;
        int x=bar.Left+(bar.Width-Px(width))/2;
        bar.Bounds=new Rectangle(Math.Max(area.Left,Math.Min(x,area.Right-Px(width))),
            Math.Max(area.Top,Math.Min(bar.Top,area.Bottom-Px(height))),Px(width),Px(height));
        using(var path=Round(bar.ClientRectangle,Px(16))) bar.Region=new Region(path);
        Place(quick,54,14,width-198,25);
        Place(menuButton,width-131,7,38,38);
        Place(barMic,width-86,7,38,38);
        Place(barClose,width-42,7,36,38);
        bar.Invalidate();
    }
    void SwitchMenu() {
        if(menuOpen) CloseMenu();
        else OpenMenu(menuMain);
    }
    void OpenMenu(Panel page) {
        menuOpen=true;
        menuVoice.AccessibleDescription=language.SelectedIndex<0 ? "Speech unavailable" : "Windows speech · "+language.Text;
        menuMode.AccessibleDescription=mode.SelectedItem.ToString();
        menuAccess.AccessibleDescription=bridgeToggle.Checked ? "Local bridge enabled" : "Windows only";
        menuShortcut.AccessibleDescription=barRegistered ? "Ctrl + Space" : "Ctrl + Space in Fly High";
        ResizeBar(440,page==menuMain ? 578 : page==menuAI ? 257 : 378);
        foreach(var panel in new[]{menuMain,menuMore,menuAI,menuModes}) panel.Visible=panel==page;
        bar.Invalidate(true);
    }
    void CloseMenu() {
        if(!menuOpen) return;
        menuOpen=menuMain.Visible=menuMore.Visible=menuAI.Visible=menuModes.Visible=false;
        ResizeBar(330,53);
    }

    sealed class SetupDialog : Form {
        public SetupDialog() {
            DoubleBuffered=KeyPreview=true;
            AutoScaleMode=AutoScaleMode.None;
            ShowInTaskbar=false;
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.Manual;
        }
    }
    void ShowSetup() {
        if(setupWindow!=null) { setupWindow.Activate(); return; }
        CloseMenu();
        bar.Hide();
        var dialog=setupWindow=new SetupDialog { Text="Set up Fly High",BackColor=paper,ForeColor=ink,Icon=Icon };
        var area=Screen.FromControl(this).WorkingArea;
        float scale=Math.Min(unit,Math.Min((area.Width-20)/900f,(area.Height-20)/744f));
        Func<int,int> size=n=>(int)Math.Round(n*scale);
        dialog.ClientSize=new Size(size(900),size(744));
        dialog.Location=new Point(area.Left+(area.Width-dialog.Width)/2,area.Top+(area.Height-dialog.Height)/2);
        using(var path=Round(dialog.ClientRectangle,size(14))) dialog.Region=new Region(path);
        int step=0;
        int frame=24;
        var animation=new Timer { Interval=80 };
        animation.Tick+=delegate { frame=(frame+1)%50; dialog.Invalidate(new Rectangle(0,size(160),dialog.Width,size(244))); };
        dialog.Disposed+=delegate { animation.Dispose(); };
        string[] titles={"Your computer, by voice","Let Fly High hear you","Try “Show controls”","Choose your AI",
            barRegistered ? "Call it from anywhere" : "Call it from Fly High"};
        string[] copy={"Say what you want, or type it. Start with a note, a video or a task.",
            "Choose a language and start local listening in Voice. You can also keep typing.",
            "Use these phrases in the command box or with Windows speech.",
            "Windows uses local commands. For Spici AI or Gemini Live, open Connections to pair the browser.",
            "Press Ctrl + Space together to open the floating bar."};
        string[] actions={"Set up Fly High","Voice settings","Continue","Connections","Finish"};
        var heading=new Label { Font=new Font("Segoe UI Semibold",size(43),GraphicsUnit.Pixel) };
        var description=new Label { Font=new Font("Segoe UI",size(19),GraphicsUnit.Pixel) };
        dialog.Controls.AddRange(new Control[]{heading,description});
        heading.SetBounds(size(86),size(510),size(775),size(66));
        description.SetBounds(size(89),size(578),size(700),size(64));
        var close=ButtonOn(dialog,"Close setup","plain",16,dialog.Close,"\uE8BB");
        var back=ButtonOn(dialog,"Previous step","mic",16,null,"\uE76B");
        var skip=ButtonOn(dialog,"Continue without voice","hint",17,null);
        var next=ButtonOn(dialog,actions[0],"action",18,null);
        close.SetBounds(size(851),size(6),size(42),size(42));
        back.SetBounds(size(24),size(665),size(50),size(50));
        skip.SetBounds(size(397),size(665),size(245),size(50));
        next.SetBounds(size(648),size(661),size(216),size(54));
        Recolor(dialog);
        description.ForeColor=muted;
        Action<int> show=delegate(int page) {
            step=page;
            animation.Enabled=SystemInformation.IsMenuAnimationEnabled && (step==0 || step==4);
            frame=animation.Enabled ? 1 : 35;
            heading.Text=titles[step];
            description.Text=copy[step];
            next.AccessibleName=next.Text=actions[step];
            skip.Visible=step==1 || step==3;
            skip.Text=step==1 ? "Continue without voice" : "Keep local commands";
            back.Visible=step>0;
            next.Focus();
            dialog.Invalidate();
        };
        back.Click+=delegate { show(step-1); };
        skip.Click+=delegate { show(step+1); };
        next.Click+=delegate {
            if(step==0 || step==2) { show(step+1); return; }
            dialog.Close();
            BringDashboard(step==1 ? 1 : step==3 ? 2 : 0);
        };
        dialog.Paint+=delegate(object sender,PaintEventArgs e) {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.ScaleTransform(scale,scale);
            using(var border=new Pen(edge))
            using(var path=Round(new Rectangle(1,1,898,742),14))
            using(var tick=new Pen(muted))
            using(var accent=new Pen(ink,3)) {
                g.DrawPath(border,path);
                for(int i=0;i<=20;i++) g.DrawLine(tick,24,140+i*23,37,140+i*23);
                g.DrawLine(accent,24,600-step*115,49,600-step*115);
            }
            DrawSetupArt(g,step,frame);
        };
        dialog.FormClosed+=delegate {
            setupWindow=null;
            if(barOn && !IsDisposed && Visible) bar.Show();
        };
        dialog.KeyDown+=DashboardKeys;
        show(0);
        dialog.Show(this);
    }
    void DrawSetupArt(Graphics g,int step,int frame) {
        using(var text=new SolidBrush(ink))
        using(var f=new Font("Segoe UI",19,GraphicsUnit.Pixel))
        using(var bold=new Font("Segoe UI Semibold",23,GraphicsUnit.Pixel))
        using(var pen=new Pen(edge,2))
        using(var gradient=new LinearGradientBrush(new Rectangle(0,64,1,396),Color.FromArgb(25,100,170),Color.FromArgb(52,57,205),90f)) {
            if(step==0) {
                using(var box=Round(new Rectangle(237,235,466,60),15)) g.DrawPath(pen,box);
                SpiciMark(g,246,244,42);
                const string phrase="Take a note";
                g.DrawString(phrase.Substring(0,Math.Min(phrase.Length,frame)),f,text,298,251);
                if(frame>=19) g.DrawString("✓",bold,Brushes.SeaGreen,657,248);
            } else if(step==1) {
                g.FillEllipse(gradient,399,199,142,142);
                using(var mic=new Font("Segoe MDL2 Assets",52,GraphicsUnit.Pixel))
                    g.DrawString("\uE720",mic,Brushes.White,438,242);
            } else if(step==2) {
                using(var box=Round(new Rectangle(90,64,760,400),12))
                using(var fill=new SolidBrush(Color.FromArgb(25,26,30))) g.FillPath(fill,box);
                g.DrawString("Things you can say",f,Brushes.White,380,86);
                string[] examples={"“Show controls”","“Take a note”","“Find a video”"};
                string[] icons={"\uE9E9","\uE70F","\uE714"};
                using(var icon=new Font("Segoe MDL2 Assets",44,GraphicsUnit.Pixel))
                    for(int i=0;i<3;i++) {
                        g.DrawString(icons[i],icon,Brushes.LightSkyBlue,236,157+i*103);
                        g.DrawString(examples[i],bold,Brushes.White,336,165+i*103);
                    }
            } else if(step==3) {
                using(var box=Round(new Rectangle(90,65,395,394),12)) g.FillPath(gradient,box);
                g.DrawString("Local commands",bold,Brushes.White,119,375);
                for(int i=0;i<2;i++) {
                    using(var box=Round(new Rectangle(502,65+i*205,347,188),12)) g.DrawPath(pen,box);
                    g.DrawString(i==0 ? "Spici AI" : "Gemini Live",bold,text,536,137+i*205);
                }
            } else {
                int press=Math.Max(0,Math.Min(10,30-Math.Abs(frame-23)*3));
                g.TranslateTransform(0,press);
                using(var keys=new LinearGradientBrush(new Rectangle(0,180,1,166),Color.FromArgb(51,52,56),Color.FromArgb(211,225,241),90f))
                    for(int i=0;i<2;i++) {
                        int x=i==0 ? 90 : 327, w=i==0 ? 215 : 523;
                        using(var bottom=Round(new Rectangle(x,199-press,w,166),17)) g.FillPath(Brushes.LightSteelBlue,bottom);
                        using(var key=Round(new Rectangle(x,180,w,166),17)) g.FillPath(keys,key);
                        g.DrawString(i==0 ? "Ctrl" : "Space",bold,Brushes.White,x+24,292);
                    }
            }
        }
    }
}

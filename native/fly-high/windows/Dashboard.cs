using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed partial class FlyPanel {
    const int BarId=103;
    bool barRegistered, wakeOnly, dark;
    int appearance=2;
    float unit;
    Color ink, paper, rail, muted, edge, hover, blue;
    readonly Panel header=new Panel(), sidebar=new Panel(), home=new Panel(), entry=new Panel();
    readonly FlowLayoutPanel[] pages=new FlowLayoutPanel[6];
    readonly Face[] tabs=new Face[6], themes=new Face[3];
    readonly TextBox command=new TextBox(), quick=new TextBox(), search=new TextBox();
    readonly BarWindow bar=new BarWindow();
    readonly Label title=new Label(), subtitle=new Label();
    readonly ToolTip tips=new ToolTip();
    Face provider,hands,export,micState,stop,barToggle,barHint,controller,wake,micButton,barMic,send;
    Face note,controls,video;
    bool barOn;
    static readonly Bitmap brand=new Bitmap(typeof(FlyPanel),"spici.png");
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr handle,int message,IntPtr wParam,string text);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);

    int Px(int n) { return (int)Math.Round(unit*n); }
    Font Typeface(int n,bool strong=false) {
        return new Font(strong ? "Segoe UI Semibold" : "Segoe UI",Px(n),FontStyle.Regular,GraphicsUnit.Pixel);
    }
    static GraphicsPath Round(Rectangle r,int radius) {
        var p=new GraphicsPath();
        int d=Math.Min(radius*2,Math.Min(r.Width,r.Height));
        p.AddArc(r.X,r.Y,d,d,180,90);
        p.AddArc(r.Right-d,r.Y,d,d,270,90);
        p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);
        p.AddArc(r.X,r.Bottom-d,d,d,90,90);
        p.CloseFigure();
        return p;
    }
    static void SpiciMark(Graphics g,int x,int y,int size) {
        var state=g.Save();
        var rect=new Rectangle(x,y,size,size);
        using(var clip=Round(rect,size/4)) g.SetClip(clip,CombineMode.Intersect);
        g.InterpolationMode=InterpolationMode.HighQualityBicubic;
        g.DrawImage(brand,rect);
        g.Restore(state);
    }
    sealed class Face : Button {
        public FlyPanel UI;
        public string Kind, Glyph;
        public bool Selected;
        bool over;
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); over=true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); over=false; Invalidate(); }
        protected override void OnPaint(PaintEventArgs e) {
            var u=UI;
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(Parent.BackColor);
            var fill=Parent.BackColor;
            var text=u.ink;
            bool border=Kind=="pill" || Kind=="stop" || Kind=="hands";
            bool nav=Kind=="nav" || Kind=="toggle";
            if(Kind=="theme") fill=Selected ? u.paper : u.hover;
            if((nav || Kind=="option") && Selected) fill=u.hover;
            if(Kind=="mic" || Kind=="tool") fill=u.rail;
            if(Kind=="pill" || Kind=="hint" || Kind=="theme" && !Selected) text=u.muted;
            if(Kind=="hands" || Kind=="download") text=u.dark ? Color.Turquoise : Color.Teal;
            if(Kind=="link") text=u.blue;
            if(over && Enabled) fill=u.hover;
            if(Kind=="primary" || Kind=="action") { fill=over ? u.blue : u.ink; text=u.paper; }
            if((Kind=="mic" || Kind=="primary" && Glyph=="\uE720") && u.engine!=null) { fill=Color.Crimson; text=Color.White; }
            if(!Enabled) text=u.muted;
            var rect=new Rectangle(0,0,Width-1,Height-1);
            using(var p=Round(rect,nav || Kind=="stop" || Kind=="theme" || Kind=="action" || Kind=="option" ? u.Px(12) : Height))
            using(var b=new SolidBrush(fill))
            using(var pen=new Pen(u.edge)) {
                g.FillPath(b,p);
                if(border) g.DrawPath(pen,p);
            }
            var flags=TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding;
            if(Kind=="option" || Kind=="pin") {
                using(var pen=new Pen(u.edge)) g.DrawLine(pen,u.Px(10),Height-1,Width-u.Px(10),Height-1);
                bool detail=!String.IsNullOrEmpty(AccessibleDescription);
                var line=new Rectangle(u.Px(11),detail ? u.Px(8) : 0,Width-u.Px(47),detail ? u.Px(25) : Height);
                TextRenderer.DrawText(g,Text,Font,line,text,flags);
                if(detail) {
                    line.Y+=u.Px(24);
                    using(var f=u.Typeface(16)) TextRenderer.DrawText(g,AccessibleDescription,f,line,u.muted,flags|TextFormatFlags.EndEllipsis);
                }
                if(Kind=="option")
                    using(var f=u.Typeface(23)) TextRenderer.DrawText(g,Tag is int ? (Selected ? "●" : "○") : "›",f,new Rectangle(Width-u.Px(30),0,u.Px(24),Height),u.muted,flags);
                rect.Width=0;
            }
            if(nav || Glyph!=null) {
                var area=nav ? new Rectangle(u.Px(15),0,u.Px(22),Height) : rect;
                using(var icon=new Font("Segoe MDL2 Assets",u.Px(Kind=="primary" && Width<u.Px(40) ? 16 : 20),GraphicsUnit.Pixel))
                    TextRenderer.DrawText(g,Glyph,icon,area,text,flags|TextFormatFlags.HorizontalCenter);
                if(!nav) rect.Width=0;
                else rect.X=u.Px(51);
            } else flags|=TextFormatFlags.HorizontalCenter;
            if(Kind=="toggle" || Kind=="pin") {
                bool on=Kind=="toggle" ? u.barOn : Selected;
                var track=new Rectangle(Width-u.Px(51),(Height-u.Px(22))/2,u.Px(38),u.Px(22));
                using(var p=Round(track,track.Height))
                using(var b=new SolidBrush(on ? Color.FromArgb(20,103,200) : u.muted)) g.FillPath(b,p);
                g.FillEllipse(Brushes.White,track.X+u.Px(on ? 19 : 3),track.Y+u.Px(3),u.Px(16),u.Px(16));
            }
            if(rect.Width>0) TextRenderer.DrawText(g,Kind=="stop" ? "■ Stop  Esc ×2" : Text,Font,rect,text,flags);
            if(Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-4,-4),text,fill);
        }
    }
    Face ButtonOn(Control parent,string text,string kind,int size,Action click,string glyph=null) {
        var b=new Face { UI=this, Kind=kind, Text=text, AccessibleName=text, Glyph=glyph,
            Font=Typeface(size,kind!="hint"),Cursor=Cursors.Hand,FlatStyle=FlatStyle.Flat };
        if(click!=null) b.Click+=delegate { click(); };
        parent.Controls.Add(b);
        return b;
    }
    void Place(Control c,int x,int y,int w,int h) { c.SetBounds(Px(x),Px(y),Px(w),Px(h)); }
    void BuildDashboard(CheckBox pin,Label caption) {
        var area=Screen.PrimaryScreen.WorkingArea;
        unit=Math.Max(.78f,Math.Min(1.4f,Math.Min(area.Width/1920f,area.Height/990f)));
        MinimumSize=new Size(Px(1020),Px(680));
        ClientSize=new Size(Px(1260),Px(780));
        DoubleBuffered=true;
        Font=Typeface(18);
        using(var bitmap=new Bitmap(64,64))
        using(var graphics=Graphics.FromImage(bitmap)) {
            graphics.SmoothingMode=SmoothingMode.AntiAlias;
            SpiciMark(graphics,0,0,64);
            var handle=bitmap.GetHicon();
            try { Icon=(Icon)Icon.FromHandle(handle).Clone(); }
            finally { DestroyIcon(handle); }
        }
        Controls.AddRange(new Control[]{header,sidebar,home});
        header.Paint+=delegate(object sender,PaintEventArgs e) {
            using(var pen=new Pen(edge)) e.Graphics.DrawLine(pen,0,header.Height-1,header.Width,header.Height-1);
        };
        sidebar.Paint+=delegate(object sender,PaintEventArgs e) {
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            SpiciMark(e.Graphics,Px(26),Px(26),Px(43));
            using(var f=Typeface(24,true)) TextRenderer.DrawText(e.Graphics,"Fly High",f,new Point(Px(76),Px(31)),ink);
            using(var pen=new Pen(edge)) e.Graphics.DrawLine(pen,sidebar.Width-1,0,sidebar.Width-1,sidebar.Height);
        };
        string[] names={"Home","Voice","Connections","Tasks","Activity","Settings"};
        string[] icons={"\uE80F","\uE720","\uE71B","\uE9D5","\uE823","\uE9E9"};
        for(int i=0;i<tabs.Length;i++) {
            int page=i;
            tabs[i]=ButtonOn(sidebar,names[i],"nav",18,delegate { Navigate(page); },icons[i]);
            Place(tabs[i],19,110+i*55,231,51);
            if(i==0) continue;
            var panel=pages[i]=new FlowLayoutPanel { AutoScroll=true, WrapContents=false,
                FlowDirection=FlowDirection.TopDown,Visible=false,Padding=new Padding(Px(12)) };
            Controls.Add(panel);
            panel.Controls.Add(new Label { Text=names[i],Font=Typeface(35,true), AutoSize=true,Margin=new Padding(0,0,0,Px(28)) });
        }
        barToggle=ButtonOn(sidebar,"Floating bar","toggle",18,delegate { ToggleBar(); if(barOn) OpenMenu(menuMain); },"\uE8A7");
        for(int i=0;i<3;i++) {
            int choice=i;
            themes[i]=ButtonOn(sidebar,new[]{"Light","Dark","Auto"}[i],"theme",15,delegate { ApplyTheme(choice); });
        }
        provider=ButtonOn(header,"Local commands   ⌄","plain",18,delegate { Navigate(2); });
        hands=ButtonOn(header,"Hands-free","hands",15,delegate { Navigate(1); });
        export=ButtonOn(header,"Download action history","download",16,ExportHistory,"\uE896");
        tips.SetToolTip(export,"Download action history");
        micState=ButtonOn(header,"Mic off","hint",16,delegate { Navigate(1); });
        stop=ButtonOn(header,"Stop","stop",15,Stop);
        tips.SetToolTip(stop,"Stop and clear session · Esc twice");
        stop.AccessibleDescription="Press Escape twice to stop";
        barHint=ButtonOn(this,"Floating bar   Ctrl + Space","hint",16,ToggleBar);
        controller=ButtonOn(this,"Windows controller ready ›","hint",16,delegate { Navigate(3); });
        status.AutoSize=false;
        status.MaximumSize=Size.Empty;
        status.TextAlign=ContentAlignment.MiddleCenter;
        status.AutoEllipsis=true;
        status.Visible=status.Text!="Microphone off";
        Controls.Add(status);
        status.TextChanged+=delegate {
            controller.Text=paused ? "Paused · Show controls ›" : "Windows controller ready ›";
            status.Visible=status.Text!="Microphone off";
        };
        title.Text="What shall we do today?";
        title.Font=Typeface(39,true);
        subtitle.Text="Speak naturally or type a task.";
        title.TextAlign=subtitle.TextAlign=ContentAlignment.MiddleCenter;
        home.Controls.AddRange(new Control[]{title,subtitle,entry});
        home.Paint+=delegate(object sender,PaintEventArgs e) {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            for(int i=-2;i<=2;i++) {
                int h=Px(61-Math.Abs(i)*20);
                using(var p=Round(new Rectangle(home.Width/2+Px(i*14-4),Px(31)-h/2,Px(8),h),Px(4)))
                using(var b=new SolidBrush(ink)) g.FillPath(b,p);
            }
        };
        entry.Paint+=delegate(object sender,PaintEventArgs e) {
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            using(var p=Round(new Rectangle(0,0,entry.Width-1,entry.Height-1),Px(29)))
            using(var pen=new Pen(command.Focused ? muted : edge)) e.Graphics.DrawPath(pen,p);
        };
        Input(entry,command,"Tell Fly High what to do…",21);
        command.GotFocus+=delegate { entry.Invalidate(); };
        command.LostFocus+=delegate { entry.Invalidate(); };
        micButton=ButtonOn(entry,"Microphone","mic",18,ToggleMic,"\uE720");
        send=ButtonOn(entry,"Run","primary",18,delegate { Submit(command); },"\uE74A");
        note=ButtonOn(home,"Take a note","pill",16,delegate { RunCommand("take a note"); });
        controls=ButtonOn(home,"Show controls","pill",16,delegate { Navigate(3); });
        video=ButtonOn(home,"Find a video","pill",16,delegate { RunCommand("find a video"); });
        wake=ButtonOn(home,"Enable “Hey Fly High”","link",18,Wake);
        BuildPages(pin,caption);
        BuildBar(pin);
        ApplyTheme(2);
        Navigate(0);
        UpdateMic();
        Resize+=delegate { LayoutDashboard(); };
        LayoutDashboard();
        Shown+=delegate {
            barRegistered=RegisterHotKey(Handle,BarId,0x4002,(uint)Keys.Space);
            if(!barRegistered) barHint.Text="Floating bar · In-app shortcut";
        };
        Disposed+=delegate { bar.Dispose(); tips.Dispose(); Icon.Dispose(); };
    }
    void LayoutDashboard() {
        if(WindowState==FormWindowState.Minimized) return;
        int width=(int)Math.Round(ClientSize.Width/unit)-270;
        int height=(int)Math.Round(ClientSize.Height/unit);
        int w=Math.Min(width-70,762);
        Place(sidebar,0,0,270,height);
        Place(header,270,0,width,86);
        Place(provider,24,20,190,46);
        Place(hands,width-399,29,102,29);
        Place(export,width-285,22,40,42);
        Place(micState,width-244,22,82,42);
        Place(stop,width-155,23,120,40);
        Place(barToggle,19,height-197,231,51);
        Place(tabs[5],19,height-142,231,51);
        for(int i=0;i<3;i++) Place(themes[i],19+77*i,height-64,77,43);
        Place(barHint,288,height-62,216,48);
        Place(controller,width+270-274,height-62,254,48);
        Place(status,504,height-75,width-508,74);
        int x=270+(width-w)/2;
        Place(home,x,(height-425)/2+5,w,434);
        Place(title,0,90,w,54);
        Place(subtitle,0,151,w,30);
        Place(entry,0,214,w,83);
        Place(command,30,27,w-167,30);
        Place(micButton,w-133,16,51,51);
        Place(send,w-68,16,51,51);
        Place(note,w/2-208,321,121,46);
        Place(controls,w/2-74,321,142,46);
        Place(video,w/2+81,321,126,46);
        Place(wake,w/2-150,390,300,44);
        int pageWidth=Math.Min(width-30,890);
        for(int i=1;i<pages.Length;i++) {
            Place(pages[i],270+(width-pageWidth)/2,116,pageWidth,height-198);
            foreach(Control child in pages[i].Controls) {
                if(!(child is FlowLayoutPanel)) continue;
                int cardWidth=Px(pageWidth-28)-SystemInformation.VerticalScrollBarWidth;
                child.MinimumSize=child.MaximumSize=new Size(cardWidth,0);
                foreach(Control row in child.Controls) {
                    row.MaximumSize=new Size(cardWidth-Px(45),0);
                    foreach(Control item in row.Controls)
                        if(item is Label || item is TextBox || item is ListBox)
                            item.MaximumSize=new Size(cardWidth-Px(61),0);
                }
            }
        }
        home.Invalidate();
        entry.Invalidate();
    }
    void BuildPages(CheckBox pin,Label caption) {
        Card(1,"Microphone");
        Line(1,"Use an installed Windows speech recognizer. Say stop, mute or guide.");
        language.Width=Px(345);
        AddRow(1,language,voice);
        Card(1,"Hey Fly High");
        Line(1,"Say “Hey Fly High” on its own to switch from hands-free to regular listening. Stop and mute work in both modes.");
        var enableWake=new Button {Text="Enable “Hey Fly High”",AutoSize=true};
        enableWake.Click+=delegate { Wake(); };
        wake.TextChanged+=delegate { enableWake.Text=wake.Text; };
        AddRow(1,enableWake);
        Card(1,"Local phrases");
        Line(1,"With English selected, say “show controls”, “take a note”, “find a video”, “open Notepad” or “open WhatsApp”.");
        Card(1,"Voice playback");
        Line(1,"Read your session note aloud with an installed voice.");
        reader.Width=Px(200);
        AddRow(1,reader,read);
        Card(2,"Local commands");
        Line(2,"Local commands use Windows speech and accessibility controls. The browser version offers Spici AI and Gemini Live when enabled.");
        Card(2,"Windows controller");
        Line(2,"For localhost on port 8080, leave the site blank. For a hosted dashboard, enter the exact HTTPS origin shown in Connections. Only pair a site you trust. Stop disconnects it.");
        AddRow(2,new Label {Text="HTTPS site",AutoSize=true},siteOrigin);
        AddRow(2,bridgeToggle);
        bridgeTokenBox.Width=Px(385);
        AddRow(2,bridgeTokenBox,copyTokenBtn);
        Card(3,"Task controls");
        Line(3,"Guide highlights a control. In Drive, focus, scroll or click once. A click needs confirmation. Dry-run previews a selection.");
        mode.Width=Px(190);
        AddRow(3,mode,inspect,pauseBtn);
        var bind=new Button {Text="Pick window in 3s",AutoSize=true};
        bind.Click+=delegate { PickWindow(); };
        AddRow(3,bind,boundLabel);
        Line(3,"Drive can run up to eight steps. Try “open Notepad then type Hello then maximize window”. Pick a window for “click Next”, “focus Search”, “scroll down” or “snap left”.");
        guide.MaximumSize=new Size(Px(634),0);
        AddRow(3,guide);
        AddRow(3,focus,scroll,click);
        Card(3,"Session note");
        AddRow(3,caption);
        draft.Size=new Size(Px(625),Px(112));
        AddRow(3,draft);
        var playback=new Button {Text="Voice and playback",AutoSize=true};
        playback.Click+=delegate { Navigate(1); };
        var save=new Button {Text="Download note",AutoSize=true};
        save.Click+=delegate { SaveText("Fly High note",draft.Text); };
        AddRow(3,save,playback);
        Card(3,"Find a video");
        search.Width=Px(367);
        search.MaxLength=200;
        search.AccessibleName="Video search";
        search.KeyDown+=delegate(object sender,KeyEventArgs e) {
            if(e.KeyCode==Keys.Enter) { e.SuppressKeyPress=true; SearchVideo(); }
        };
        var find=new Button { Text="Search on YouTube ↗",AutoSize=true };
        find.Click+=delegate { SearchVideo(); };
        AddRow(3,search,find);
        Card(4,"Session history");
        Line(4,"Recent actions from this session. Notes and commands are excluded.");
        history.Size=new Size(Px(624),Px(298));
        history.BorderStyle=BorderStyle.None;
        AddRow(4,history);
        var clearHistory=new Button { Text="Clear activity",AutoSize=true };
        clearHistory.Click+=delegate { history.Items.Clear(); };
        AddRow(4,clearHistory);
        Card(5,"Fly High");
        Line(5,"Press Escape twice to stop. Ctrl + Space toggles the floating bar. Drag the SPICI icon to move it.");
        var setup=new Button { Text="Set up again",AutoSize=true };
        setup.Click+=delegate { ShowSetup(); };
        AddRow(5,setup);
        Card(5,"Window and shortcuts");
        AddRow(5,pin);
        AddRow(5,shortcut);
        Line(5,"Stop clears the session note, commands and activity, releases the microphone and disconnects the local bridge.");
    }
    void Card(int page,string heading) {
        var card=new FlowLayoutPanel { AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,
            FlowDirection=FlowDirection.TopDown,WrapContents=false,Padding=new Padding(Px(21),Px(20),Px(21),Px(9)),
            MaximumSize=new Size(Px(840),0),Margin=new Padding(0,0,0,Px(18)) };
        card.Paint+=delegate(object sender,PaintEventArgs e) {
            e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
            using(var path=Round(new Rectangle(0,0,card.Width-1,card.Height-1),Px(22)))
            using(var pen=new Pen(edge)) e.Graphics.DrawPath(pen,path);
        };
        card.Resize+=delegate { card.Invalidate(); };
        card.Controls.Add(new Label { Text=heading,Font=Typeface(21,true),AutoSize=true });
        pages[page].Controls.Add(card);
    }
    void Line(int page,string text) {
        AddRow(page,new Label { AutoSize=true,MaximumSize=new Size(Px(630),0),Text=text });
    }
    void AddRow(int page,params Control[] items) {
        var row=new FlowLayoutPanel { AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,
            MaximumSize=new Size(Px(655),0),Margin=new Padding(0,0,0,Px(13)) };
        foreach(var item in items) {
            item.Margin=new Padding(Px(4),Px(4),Px(10),Px(4));
            item.Anchor=AnchorStyles.Left;
            var button=item as Button;
            if(button!=null) {
                button.UseVisualStyleBackColor=false;
                button.FlatStyle=FlatStyle.Flat;
                button.Padding=new Padding(Px(10),Px(5),Px(10),Px(5));
            }
            row.Controls.Add(item);
        }
        var cards=pages[page].Controls;
        cards[cards.Count-1].Controls.Add(row);
    }
    void ApplyTheme(int choice) {
        appearance=choice;
        dark=choice==1;
        if(choice==2) {
            try {
                dark=Convert.ToInt32(Microsoft.Win32.Registry.GetValue(
                    @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1))==0;
            } catch(Exception) { dark=false; }
        }
        ink=dark ? Color.WhiteSmoke : Color.FromArgb(25,26,30);
        paper=dark ? Color.FromArgb(25,26,30) : Color.White;
        rail=dark ? Color.FromArgb(32,33,37) : Color.FromArgb(246,246,248);
        hover=dark ? Color.FromArgb(49,50,55) : Color.FromArgb(233,233,236);
        edge=dark ? Color.FromArgb(65,66,73) : Color.FromArgb(226,226,231);
        muted=dark ? Color.FromArgb(189,192,203) : Color.FromArgb(100,103,115);
        blue=dark ? Color.LightSkyBlue : Color.FromArgb(18,102,199);
        for(int i=0;i<3;i++) themes[i].Selected=barThemes[i].Selected=choice==i;
        Recolor(this);
        Recolor(bar);
        sidebar.BackColor=rail;
        subtitle.ForeColor=status.ForeColor=muted;
        Invalidate(true);
        bar.Invalidate(true);
    }
    void Recolor(Control c) {
        c.BackColor=paper;
        c.ForeColor=ink;
        if(c is Button && !(c is Face)) {
            var b=(Button)c;
            b.FlatAppearance.BorderColor=edge;
            b.FlatAppearance.MouseOverBackColor=hover;
        }
        foreach(Control child in c.Controls) Recolor(child);
    }
    protected override void OnSystemColorsChanged(EventArgs e) {
        base.OnSystemColorsChanged(e);
        if(appearance==2 && wake!=null) ApplyTheme(2);
    }
    void Navigate(int index) {
        if(menuOpen) CloseMenu();
        home.Visible=index==0;
        for(int i=0;i<tabs.Length;i++) {
            tabs[i].Selected=i==index;
            tabs[i].Invalidate();
            if(i!=0) pages[i].Visible=i==index;
        }
        if(index==0) command.Focus();
        else pages[index].AutoScrollPosition=Point.Empty;
    }
    void Input(Control parent,TextBox input,string hint,int size) {
        input.BorderStyle=BorderStyle.None;
        input.Font=Typeface(size);
        input.MaxLength=800;
        input.AccessibleName=hint;
        input.HandleCreated+=delegate { SendMessage(input.Handle,0x1501,(IntPtr)1,hint); };
        input.KeyDown+=delegate(object sender,KeyEventArgs e) {
            if(e.KeyCode==Keys.Enter) { e.SuppressKeyPress=true; Submit(input); }
        };
        parent.Controls.Add(input);
    }
    void Submit(TextBox input) {
        var text=input.Text.Trim();
        if(text.Length==0) return;
        input.Clear();
        if(input==quick) {
            if(WindowState==FormWindowState.Minimized) WindowState=FormWindowState.Normal;
            Activate();
        }
        RunCommand(text);
    }
    void RunCommand(string raw) {
        string text=raw.Trim().TrimEnd('.','!','?').ToLowerInvariant();
        string local=Command("te",text);
        if(local=="") local=Command("hi",text);
        if(local!="") text=local;
        if(text=="stop" || text=="cancel") { Stop(); return; }
        if(text=="pause" || text=="resume") {
            if(paused!=(text=="pause")) TogglePause();
            return;
        }
        if(paused) { status.Text="Paused · Type resume to continue"; return; }
        if(mode.SelectedIndex==2 && ParseTask(raw)!=null) { RunDesktop(raw,null); return; }
        switch(text) {
            case "home": Navigate(0); break;
            case "voice": Navigate(1); break;
            case "connections": Navigate(2); break;
            case "tasks": case "show controls": Navigate(3); break;
            case "activity": Navigate(4); break;
            case "settings": Navigate(5); break;
            case "mute": Mute(); break;
            case "take a note": Navigate(3); draft.Focus(); break;
            case "read aloud": ReadDraft(null); break;
            case "find a video": Navigate(3); search.Focus(); break;
            case "open whatsapp": OpenApp("whatsapp"); break;
            case "open notepad": OpenApp("notepad"); break;
            case "guide": case "guide pointer": Schedule(); break;
            case "click":
                if(mode.SelectedIndex==2 && target!=null && click.Visible) Act(false,true);
                else status.Text="Select Drive and guide to a button first.";
                break;
            case "drive": case "dry-run": case "guide mode":
                mode.SelectedIndex=text=="drive" ? 2 : text=="dry-run" ? 1 : 0;
                Navigate(3);
                break;
            case "change theme": ApplyTheme(dark ? 0 : 1); break;
            default:
                status.Text="Try “guide”, “open Notepad” or “take a note”.";
                command.Text=raw;
                Navigate(0);
                command.SelectAll();
                break;
        }
    }
    void OpenApp(string app) {
        if(paused || !AllowedBridgeAction("open_app",app)) return;
        var prompt="Open "+(app=="whatsapp"?"WhatsApp":"Notepad")+"?";
        int ticket=generation;
        if(MessageBox.Show(this,prompt,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes ||
            ticket!=generation || paused) return;
        try {
            Process.Start(app=="whatsapp" ? "whatsapp://" : System.IO.Path.Combine(Environment.SystemDirectory,"notepad.exe"));
            Record("App · open approved");
        } catch(Exception) { status.Text="App unavailable"; }
    }
    void SearchVideo() {
        if(paused || String.IsNullOrWhiteSpace(search.Text)) return;
        try {
            Process.Start("https://www.youtube.com/results?search_query="+Uri.EscapeDataString(search.Text.Trim()));
            Record("Video search · opened");
        } catch(Exception) { status.Text="Browser unavailable"; }
    }
    void SaveText(string name,string text) {
        if(String.IsNullOrWhiteSpace(text)) { status.Text="Nothing to download yet."; return; }
        int ticket=generation;
        using(var save=new SaveFileDialog { FileName=name+".txt",Filter="Text file|*.txt" }) {
            if(save.ShowDialog(this)!=DialogResult.OK || generation!=ticket) return;
            try { System.IO.File.WriteAllText(save.FileName,text,System.Text.Encoding.UTF8); }
            catch(Exception) { status.Text="Could not save the file."; }
        }
    }
    void ExportHistory() {
        var lines=new System.Text.StringBuilder();
        foreach(object line in history.Items) lines.AppendLine(line.ToString());
        SaveText("Fly High activity",lines.ToString());
    }
    void ToggleMic() {
        if(engine!=null) Mute();
        else if(paused || language.SelectedIndex<0) {
            Navigate(1);
            status.Text=paused ? "Resume from Tasks to listen." : "Install an English, Telugu or Hindi Windows recognizer.";
        }
        else Listen();
    }
    void Wake() {
        if(engine!=null) { Mute(); return; }
        var culture=language.SelectedItem as System.Globalization.CultureInfo;
        if(paused || culture==null || culture.TwoLetterISOLanguageName!="en") {
            Navigate(1);
            status.Text="Hands-free needs an active session and an English Windows recognizer.";
            return;
        }
        wakeOnly=true;
        Listen();
    }
    void UpdateMic() {
        bool listening=engine!=null;
        micState.Text=listening ? "Mic on" : "Mic off";
        wake.Text=listening ? "Stop listening" : "Enable “Hey Fly High”";
        micButton.Invalidate();
        barMic.Invalidate();
        tips.SetToolTip(micButton,listening ? "Mute" : "Start local listening");
        tips.SetToolTip(barMic,tips.GetToolTip(micButton));
    }
    void ClearDashboard() {
        if(setupWindow!=null) setupWindow.Close();
        foreach(var input in new[]{command,quick,search}) { input.Clear(); input.ClearUndo(); }
        Navigate(0);
    }
    sealed class BarWindow : Form {
        public BarWindow() {
            DoubleBuffered=true;
            FormBorderStyle=FormBorderStyle.None;
            StartPosition=FormStartPosition.Manual;
            ShowInTaskbar=false;
            TopMost=true;
            KeyPreview=true;
            AutoScaleMode=AutoScaleMode.None;
        }
        protected override bool ShowWithoutActivation { get { return true; } }
    }
    void BuildBar(CheckBox pin) {
        bar.Text="Fly High floating bar";
        bar.ClientSize=new Size(Px(330),Px(53));
        var area=Screen.PrimaryScreen.WorkingArea;
        bar.Location=new Point(area.Left+(area.Width-bar.Width)/2,area.Top+Px(9));
        using(var p=Round(bar.ClientRectangle,Px(16))) bar.Region=new Region(p);
        bar.Paint+=delegate(object sender,PaintEventArgs e) {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            SpiciMark(g,Px(6),Px(6),Px(41));
            using(var pen=new Pen(edge,Px(2)))
            using(var p=Round(new Rectangle(0,0,bar.Width-1,bar.Height-1),Px(16))) g.DrawPath(pen,p);
        };
        Input(bar,quick,"Ask Fly High…",17);
        Place(quick,54,14,132,25);
        barMic=ButtonOn(bar,"Microphone","primary",16,ToggleMic,"\uE720");
        BuildMenu(pin);
        Point offset=Point.Empty;
        bool dragged=false;
        bar.MouseDown+=delegate(object sender,MouseEventArgs e) { offset=e.Location; dragged=false; };
        bar.MouseMove+=delegate(object sender,MouseEventArgs e) {
            if(e.Button!=MouseButtons.Left) return;
            if(!dragged && Math.Abs(e.X-offset.X)+Math.Abs(e.Y-offset.Y)<Px(5)) return;
            dragged=true;
            var pt=Cursor.Position;
            var bounds=Screen.FromPoint(pt).WorkingArea;
            bar.Location=new Point(Math.Max(bounds.Left,Math.Min(bounds.Right-bar.Width,pt.X-offset.X)),
                Math.Max(bounds.Top,Math.Min(bounds.Bottom-bar.Height,pt.Y-offset.Y)));
        };
        bar.MouseUp+=delegate(object sender,MouseEventArgs e) {
            if(!dragged && e.Button==MouseButtons.Left && e.X<Px(50) && e.Y<Px(53)) SwitchMenu();
        };
        bar.Deactivate+=delegate { if(menuOpen && !changingPin) CloseMenu(); };
        bar.KeyDown+=DashboardKeys;
        bar.FormClosing+=delegate(object sender,FormClosingEventArgs e) {
            if(e.CloseReason==CloseReason.UserClosing) { e.Cancel=true; ToggleBar(); }
        };
    }
    void ToggleBar() {
        if(setupWindow!=null) {
            setupWindow.Close();
            if(barOn) { bar.Activate(); quick.Focus(); return; }
        }
        barOn=!barOn;
        if(barOn) { bar.Show(); bar.Activate(); quick.Focus(); }
        else { CloseMenu(); bar.Hide(); }
        barToggle.Invalidate();
    }
    void ReleaseBarShortcut() {
        if(barRegistered && IsHandleCreated) UnregisterHotKey(Handle,BarId);
        barRegistered=false;
    }
    void DashboardKeys(object sender,KeyEventArgs e) {
        if(e.Control && e.KeyCode==Keys.Space && !barRegistered) { e.SuppressKeyPress=true; ToggleBar(); return; }
        if(e.KeyCode!=Keys.Escape) return;
        e.SuppressKeyPress=true;
        if((DateTime.UtcNow-lastEscape).TotalMilliseconds<600) { Stop(); return; }
        lastEscape=DateTime.UtcNow;
        status.Text="Press Esc again to stop";
    }
}

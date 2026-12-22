package io.spici.flyhigh;

import android.Manifest;
import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.animation.ObjectAnimator;
import android.speech.SpeechRecognizer;
import android.view.*;
import android.widget.*;

public final class Panel extends Activity {
    private TextView status, transcript;
    private Button start;
    private Button bubble;
    private ObjectAnimator pulse;
    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }
    private TextView text(LinearLayout box,String label,int size) {
        TextView t=new TextView(this);
        t.setText(label);
        t.setTextSize(size);
        t.setPadding(0,dp(10),0,dp(10));
        t.setSaveEnabled(false);
        box.addView(t);
        return t;
    }
    private Button action(LinearLayout box,String label,Runnable run) {
        Button b=new Button(this);
        b.setText(label);
        b.setMinHeight(dp(52));
        b.setOnClickListener(v->run.run());
        box.addView(b);
        return b;
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout root=new FrameLayout(this);
        ScrollView scroll=new ScrollView(this);
        root.addView(scroll);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(box);
        root.setOnApplyWindowInsetsListener((v,wi)->{
            Insets i=wi.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(dp(20)+i.left,dp(10)+i.top,dp(20)+i.right,dp(10)+i.bottom);
            return wi;
        });
        box.setPadding(0,0,0,dp(86));
        text(box,"Feel the vibes",32);
        status=text(box,"",18);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        action(box,"Stop and clear",()->Voice.cancel(this,"Stopped",true));
        start=action(box,"Start one voice turn",this::listen);
        action(box,"Mute / Pause",()->Voice.cancel(this,"Paused",false));
        text(box,"One tap listens locally for up to 30 seconds, even if you switch apps. Stop from the notification. No transcript is sent to Spici. Requires installed speech support.",16);
        for(String item:new String[]{"English","తెలుగు","हिन्दी"}) {
            action(box,item,()->{
                Voice.cancel(this,"Ready",false);
                Voice.language=item.equals("English")?"en":item.equals("తెలుగు")?"te":"hi";
                refresh();
            });
        }
        transcript=text(box,"",20);
        transcript.setTextIsSelectable(true);
        bubble=new Button(this);
        bubble.setTextColor(Color.WHITE);
        bubble.setPadding(0,0,0,0);
        bubble.setElevation(dp(5));
        bubble.setOnClickListener(v->{
            boolean wasListening=Voice.running;
            String[] choices={wasListening?"Mute / Pause":"Start a new turn","Open agent","Stop and clear"};
            new AlertDialog.Builder(this).setTitle(Voice.message).setItems(choices,(dialog,index)->{
                if (index==0) {
                    if (wasListening) Voice.cancel(this,"Paused",false);
                    else if (!Voice.running) listen();
                } else if (index==1) scroll.smoothScrollTo(0,0);
                else Voice.cancel(this,"Stopped",true);
            }).show();
        });
        bubble.setOnTouchListener(new View.OnTouchListener(){
            float x,y,left,top;
            boolean moved;
            public boolean onTouch(View v,MotionEvent event) {
                switch(event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        x=event.getRawX(); y=event.getRawY();
                        left=v.getX(); top=v.getY(); moved=false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx=event.getRawX()-x, dy=event.getRawY()-y;
                        if (!moved && Math.hypot(dx,dy)<dp(8)) return true;
                        moved=true;
                        v.setX(Math.max(root.getPaddingLeft(),Math.min(left+dx,root.getWidth()-root.getPaddingRight()-v.getWidth())));
                        v.setY(Math.max(root.getPaddingTop(),Math.min(top+dy,root.getHeight()-root.getPaddingBottom()-v.getHeight())));
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) v.performClick();
                        return true;
                    default: return true;
                }
            }
        });
        pulse=ObjectAnimator.ofFloat(bubble,"alpha",1f,0.72f);
        pulse.setDuration(650);
        pulse.setRepeatMode(ObjectAnimator.REVERSE);
        pulse.setRepeatCount(ObjectAnimator.INFINITE);
        root.addView(bubble,new FrameLayout.LayoutParams(dp(68),dp(68),Gravity.BOTTOM|Gravity.END));
        setContentView(root);
    }
    private void listen() {
        if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            status.setText("On-device recognition unavailable. Use Fly High in your browser.");
            return;
        }
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},1);
            return;
        }
        if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            status.setText("Enable notifications for a visible Stop control.");
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},2);
            return;
        }
        if (Voice.running) return;
        Voice.running=true;
        Voice.message="Starting…";
        refresh();
        try {
            startForegroundService(new Intent(this,Voice.class).setAction("listen").putExtra("ticket",++Voice.ticket));
        } catch (RuntimeException ex) { Voice.cancel(this,"Unable to start",false); }
    }
    @Override public void onRequestPermissionsResult(int id,String[] names,int[] results) {
        super.onRequestPermissionsResult(id,names,results);
        Voice.message=results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED ?
            "Permission granted. Tap Start to continue." : "Permission denied. Microphone off.";
        refresh();
    }
    private void refresh() {
        status.setText(Voice.language.toUpperCase(java.util.Locale.ROOT)+" · "+Voice.message);
        transcript.setText(Voice.draft);
        start.setEnabled(!Voice.running);
        GradientDrawable circle=new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(Color.parseColor(Voice.running?"#A61C42":"#3737AF"));
        bubble.setBackground(circle);
        bubble.setText(Voice.running?"Live":"Mic");
        bubble.setContentDescription(Voice.message+". Open voice controls");
        if (Voice.running && !pulse.isStarted()) pulse.start();
        if (!Voice.running) { pulse.cancel(); bubble.setAlpha(1f); }
    }
    @Override protected void onStart() { super.onStart(); Voice.update=this::refresh; refresh(); }
    @Override protected void onStop() { Voice.update=null; pulse.cancel(); super.onStop(); }
    @Override protected void onDestroy() {
        if (isFinishing()) Voice.cancel(this,"Stopped",true);
        super.onDestroy();
    }
}

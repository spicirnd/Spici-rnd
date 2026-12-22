package io.spici.flyhigh;

import android.Manifest;
import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.speech.SpeechRecognizer;
import android.view.*;
import android.widget.*;

public final class Panel extends Activity {
    private TextView status, transcript;
    private Button start;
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
        ScrollView scroll=new ScrollView(this);
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(box);
        scroll.setOnApplyWindowInsetsListener((v,wi)->{
            Insets i=wi.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(dp(20)+i.left,dp(10)+i.top,dp(20)+i.right,dp(10)+i.bottom);
            return wi;
        });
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
        setContentView(scroll);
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
    }
    @Override protected void onStart() { super.onStart(); Voice.update=this::refresh; refresh(); }
    @Override protected void onStop() { Voice.update=null; super.onStop(); }
    @Override protected void onDestroy() {
        if (isFinishing()) Voice.cancel(this,"Stopped",true);
        super.onDestroy();
    }
}

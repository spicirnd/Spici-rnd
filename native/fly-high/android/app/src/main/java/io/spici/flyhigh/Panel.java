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
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.*;
import android.view.inputmethod.EditorInfo;
import java.io.*;
import java.util.Locale;
import android.view.*;
import android.widget.*;

public final class Panel extends Activity {
    private TextView status;
    private EditText transcript;
    private TextToSpeech speaker;
    private int playback;
    private boolean speaking;
    private Button start;
    private CheckBox background;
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
        action(box,"Stop and clear",()->stop(true));
        start=action(box,"Start one voice turn",this::listen);
        action(box,"Mute / Pause",()->stop(false));
        background=new CheckBox(this);
        background.setText("Keep listening if I switch apps this turn");
        background.setSaveEnabled(false);
        box.addView(background);
        text(box,"Listen locally for up to 30 seconds. Leaving the app pauses listening unless you opt in for this turn. Stop from the notification. No transcript is sent to Spici. Requires installed speech support.",16);
        text(box,"A new dictation replaces the draft. Read aloud passes the draft to your device’s speech engine using an installed offline voice.",15);
        transcript=new EditText(this);
        transcript.setHint("Type or edit a draft");
        transcript.setSaveEnabled(false);
        transcript.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        transcript.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        transcript.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        transcript.setFilters(new InputFilter[]{new InputFilter.LengthFilter(800)});
        transcript.setMaxLines(5);
        transcript.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable s) {
                if (speaker!=null) { silence(); status.setText("Playback stopped"); }
                Voice.draft=s.toString();
            }
        });
        box.addView(transcript);
        action(box,"Read aloud",this::readDraft);
        for(String item:new String[]{"English","తెలుగు","हिन्दी"}) {
            action(box,item,()->{
                silence();
                Voice.cancel(this,"Ready",false);
                Voice.language=item.equals("English")?"en":item.equals("తెలుగు")?"te":"hi";
                refresh();
            });
        }
        action(box,"Privacy policy",()->notice("android-privacy.txt"));
        action(box,"Terms of service",()->notice("android-terms.txt"));
        bubble=new Button(this);
        bubble.setTextColor(Color.WHITE);
        bubble.setPadding(0,0,0,0);
        bubble.setElevation(dp(5));
        bubble.setOnClickListener(v->{
            boolean wasActive=Voice.running || speaker!=null;
            String[] choices={wasActive?"Mute / Pause":"Start a new turn","Open agent","Stop and clear"};
            new AlertDialog.Builder(this).setTitle(status.getText()).setItems(choices,(dialog,index)->{
                if (index==0) {
                    if (wasActive) stop(false);
                    else if (!Voice.running && speaker==null) listen();
                } else if (index==1) scroll.smoothScrollTo(0,0);
                else stop(true);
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
    private void notice(String name) {
        try (BufferedReader in=new BufferedReader(new InputStreamReader(getAssets().open(name),"UTF-8"))) {
            StringBuilder body=new StringBuilder();
            String line;
            while ((line=in.readLine())!=null) body.append(line).append('\n');
            new AlertDialog.Builder(this).setMessage(body).setPositiveButton("Close",null).show();
        } catch (IOException e) { status.setText("Contact spicirnd@gmail.com for this notice."); }
    }
    private void silence() {
        playback++;
        speaking=false;
        if (speaker!=null) {
            TextToSpeech old=speaker;
            speaker=null;
            try { old.stop(); } catch (RuntimeException ignored) {}
            try { old.shutdown(); } catch (RuntimeException ignored) {}
            renderBubble();
        }
    }
    private void stop(boolean clear) {
        background.setChecked(false);
        silence();
        Voice.cancel(this,clear?"Stopped":"Paused",clear);
    }
    private void finished(int id,String message) {
        runOnUiThread(()->{
            if (playback!=id) return;
            silence();
            status.setText(message);
        });
    }
    private void readDraft() {
        if (Voice.running || Voice.draft.trim().isEmpty()) {
            status.setText(Voice.running?"Finish listening first":"Type or dictate a draft first");
            return;
        }
        silence();
        final int id=playback;
        status.setText("Preparing offline voice…");
        String unavailable="No offline voice available. Check your speech settings.";
        speaker=new TextToSpeech(this,code->status.post(()->{
            if (id!=playback) return;
            if (code!=TextToSpeech.SUCCESS) { finished(id,unavailable); return; }
            java.util.Set<android.speech.tts.Voice> voices=speaker.getVoices();
            if (voices!=null) for (android.speech.tts.Voice voice:voices) {
                if (voice.isNetworkConnectionRequired() || !Voice.language.equals(voice.getLocale().getLanguage()) ||
                    voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) ||
                    speaker.setVoice(voice)!=TextToSpeech.SUCCESS) continue;
                speaker.setOnUtteranceProgressListener(new UtteranceProgressListener(){
                    public void onStart(String s) {}
                    public void onDone(String s) { finished(id,"Ready"); }
                    public void onError(String s) { finished(id,unavailable); }
                    public void onStop(String s,boolean interrupted) { finished(id,"Playback stopped"); }
                });
                status.setText("Speaking · "+Voice.language.toUpperCase(Locale.ROOT));
                speaking=true;
                renderBubble();
                if (speaker.speak(Voice.draft,TextToSpeech.QUEUE_FLUSH,null,"draft")!=TextToSpeech.SUCCESS)
                    finished(id,unavailable);
                return;
            }
            finished(id,unavailable);
        }));
        renderBubble();
    }
    private void listen() {
        silence();
        if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            status.setText("On-device recognition unavailable. Type your draft instead.");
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
        Voice.allowBackground=background.isChecked();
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
        if (!Voice.draft.contentEquals(transcript.getText())) transcript.setText(Voice.draft);
        transcript.setEnabled(!Voice.running);
        start.setEnabled(!Voice.running);
        if (Voice.running || !background.isEnabled()) background.setChecked(Voice.running && Voice.allowBackground);
        background.setEnabled(!Voice.running);
        renderBubble();
    }
    private void renderBubble() {
        boolean active=Voice.running || speaker!=null;
        GradientDrawable circle=new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(Color.parseColor(Voice.running?"#A61C42":speaker!=null?"#006A60":"#3737AF"));
        bubble.setBackground(circle);
        bubble.setText(Voice.running?"Live":speaking?"Read":speaker!=null?"…":"Mic");
        String description=Voice.running?Voice.message:speaking?"Reading aloud":speaker!=null?"Preparing voice":"Microphone off";
        bubble.setContentDescription(description+". Open voice controls");
        if (active && !pulse.isStarted()) pulse.start();
        if (!active) { pulse.cancel(); bubble.setAlpha(1f); }
    }
    @Override protected void onStart() { super.onStart(); Voice.update=this::refresh; refresh(); }
    @Override protected void onStop() {
        Voice.update=null;
        pulse.cancel();
        silence();
        if (!isChangingConfigurations()) {
            background.setChecked(false);
            if (Voice.running && !Voice.allowBackground) Voice.cancel(this,"Paused",false);
        }
        super.onStop();
    }
    @Override protected void onDestroy() {
        if (isFinishing()) Voice.cancel(this,"Stopped",true);
        super.onDestroy();
    }
}

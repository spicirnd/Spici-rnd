package io.spici.flyhigh;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.speech.*;
import java.util.*;
import java.io.*;
import org.json.JSONObject;

public final class Voice extends Service {
    // Activity and service share one process. All callbacks run on the main looper.
    static String language="en", draft="", message="Ready";
    static boolean running;
    static boolean allowBackground;
    static boolean barVisible;
    static int ticket;
    static Runnable update;
    private static final String CHANNEL="voice-turn";
    private static final String BAR_CHANNEL="fly-high-bar";
    private static final int NOTICE=7;
    private static final int BAR_NOTICE=8;
    private SpeechRecognizer mic;
    private final Handler clock=new Handler(Looper.getMainLooper());
    private int mine;
    private static Voice active;

    static void showBar(Context context) {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if (manager==null || !manager.areNotificationsEnabled()) return;
        manager.createNotificationChannel(new NotificationChannel(BAR_CHANNEL,"Fly High bar",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(context,11,new Intent(context,Panel.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent listen=PendingIntent.getActivity(context,12,new Intent(context,Panel.class).putExtra("startListen",true).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(context,13,new Intent(context,Voice.class).setAction("hide_bar"),PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(context,BAR_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Spici Fly High")
            .setContentText(running ? "Listening on device" : "Ready · Tap Listen or Open")
            .setOngoing(true)
            .setContentIntent(open)
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Listen",listen).build())
            .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Stop",stop).build())
            .build();
        manager.notify(BAR_NOTICE,n);
        barVisible=true;
        if (update!=null) update.run();
    }

    static void hideBar(Context context) {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if (manager!=null) manager.cancel(BAR_NOTICE);
        barVisible=false;
        if (update!=null) update.run();
    }

    static void cancel(Context context,String why,boolean clear) {
        ticket++;
        running=false;
        allowBackground=false;
        if (clear) draft="";
        message=why;
        if (active!=null) active.release();
        context.stopService(new Intent(context,Voice.class));
        if (barVisible) showBar(context);
        if (update!=null) update.run();
    }
    private void release() {
        clock.removeCallbacksAndMessages(null);
        if (mic!=null) {
            SpeechRecognizer old=mic;
            mic=null;
            try { old.cancel(); } catch (RuntimeException ignored) {}
            try { old.destroy(); } catch (RuntimeException ignored) {}
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
    }
    private boolean valid(int turn) { return running && ticket==turn && mine==turn && mic!=null; }
    private boolean permitted(NotificationManager manager) {
        NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
        return checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED
            && manager.areNotificationsEnabled() && channel!=null
            && channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    private boolean noticeActive() {
        try {
            NotificationManager manager=getSystemService(NotificationManager.class);
            if (permitted(manager)) {
                for (android.service.notification.StatusBarNotification n:manager.getActiveNotifications()) {
                    if (n.getId()==NOTICE && CHANNEL.equals(n.getNotification().getChannelId())) return true;
                }
            }
        } catch (RuntimeException ignored) {}
        return false;
    }
    private void monitor(int turn) {
        if (!valid(turn)) return;
        if (!noticeActive()) {
            cancel(this,"Paused · check microphone and notification access",false);
            return;
        }
        clock.postDelayed(()->monitor(turn),1000);
    }
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i,int flags,int startId) {
        if (i!=null && "hide_bar".equals(i.getAction())) {
            hideBar(this);
            cancel(this,"Stopped",false);
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (i!=null && "pause".equals(i.getAction())) {
            cancel(this,"Paused",false);
            return START_NOT_STICKY;
        }
        if (i==null || !"listen".equals(i.getAction())) {
            cancel(this,"Stopped",true);
            return START_NOT_STICKY;
        }
        final int turn=i.getIntExtra("ticket",-1);
        if (!running) { stopSelf(startId); return START_NOT_STICKY; }
        if (turn!=ticket || valid(turn)) return START_NOT_STICKY;
        if (mic!=null) release();
        mine=turn;
        active=this;
        try {
            NotificationManager manager=getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Voice turn",NotificationManager.IMPORTANCE_LOW));
            if (!permitted(manager)) throw new IllegalStateException();
            PendingIntent open=PendingIntent.getActivity(this,1,new Intent(this,Panel.class),PendingIntent.FLAG_IMMUTABLE);
            PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,Voice.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
            PendingIntent pause=PendingIntent.getService(this,3,new Intent(this,Voice.class).setAction("pause"),PendingIntent.FLAG_IMMUTABLE);
            Notification n=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Spici Fly High")
                .setContentText("Listening on device · one turn").setOngoing(true).setContentIntent(open)
                .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
                .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Pause",pause).build())
                .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Stop",stop).build()).build();
            startForeground(NOTICE,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            mic=SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            mic.setRecognitionListener(new TurnListener(turn));
            Intent request=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,language+"-IN")
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);
            clock.postDelayed(()->{ if(valid(turn)) cancel(this,"Time limit reached",false); },30000);
            clock.postDelayed(()->monitor(turn),1000);
            mic.startListening(request);
            message="Listening locally";
            if (barVisible) showBar(this);
            if (update!=null) update.run();
        } catch (RuntimeException ex) { cancel(this,"Voice unavailable",false); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() {
        release();
        if (active==this) active=null;
        if (mine==ticket && running) {
            running=false;
            allowBackground=false;
            message="Stopped";
            if (barVisible) showBar(this);
            if (update!=null) update.run();
        }
        super.onDestroy();
    }
    private void acceptResults(Bundle results) {
        if (!noticeActive()) { cancel(this,"Paused · voice controls unavailable",false); return; }
        List<String> items=results==null?null:results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (items==null || items.isEmpty() || items.get(0)==null || items.get(0).trim().isEmpty()) {
            cancel(this,"No speech detected",false);
            return;
        }
        String value=items.get(0).trim();
        try (BufferedReader in=new BufferedReader(new InputStreamReader(getAssets().open("commands.json"),"UTF-8"))) {
            String cmd=new JSONObject(in.readLine()).optString(value.toLowerCase(Locale.ROOT).replaceAll("[.!?।]+$","").trim());
            switch(cmd) {
                case "stop": case "clear": cancel(this,"Cleared",true); return;
                case "pause": case "mute": cancel(this,"Paused",false); return;
                case "en": case "te": case "hi": language=cmd; break;
                default:
                    if (value.length()>800) { cancel(this,"Dictation too long. Draft unchanged.",false); return; }
                    draft=value;
            }
            cancel(this,"Ready",false);
        } catch(Exception ex) { cancel(this,"Command list unavailable",false); }
    }
    private final class TurnListener implements RecognitionListener {
        private final int turn;
        TurnListener(int turn) { this.turn=turn; }
        public void onResults(Bundle results) { if(valid(turn)) acceptResults(results); }
        public void onError(int code) {
            if(valid(turn)) cancel(Voice.this,"Recognition unavailable. Check the language pack.",false);
        }
        public void onReadyForSpeech(Bundle b) {}
        public void onBeginningOfSpeech() {}
        public void onRmsChanged(float v) {}
        public void onBufferReceived(byte[] b) {}
        public void onEndOfSpeech() {}
        public void onPartialResults(Bundle b) {}
        public void onEvent(int event,Bundle b) {}
    }
}

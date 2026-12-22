package io.spici.flyhigh;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.speech.*;
import java.util.*;
import java.io.*;
import org.json.JSONObject;

public final class Voice extends Service implements RecognitionListener {
    // Activity and service share one process. All callbacks run on the main looper.
    static String language="en", draft="", message="Ready";
    static boolean running;
    static int ticket;
    static Runnable update;
    private static final String CHANNEL="voice-turn";
    private SpeechRecognizer mic;
    private final Handler clock=new Handler(Looper.getMainLooper());
    private int mine;
    private static Voice active;
    static void cancel(Context context,String why,boolean clear) {
        ticket++;
        running=false;
        if (clear) draft="";
        message=why;
        if (active!=null) active.release();
        context.stopService(new Intent(context,Voice.class));
        if (update!=null) update.run();
    }
    private void release() {
        clock.removeCallbacksAndMessages(null);
        if (mic!=null) {
            SpeechRecognizer old=mic;
            mic=null;
            old.cancel();
            old.destroy();
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
    }
    private boolean valid() { return running && ticket==mine && mic!=null; }
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i,int flags,int startId) {
        if (i!=null && "pause".equals(i.getAction())) {
            cancel(this,"Paused",false);
            return START_NOT_STICKY;
        }
        if (i==null || !"listen".equals(i.getAction())) {
            cancel(this,"Stopped",true);
            return START_NOT_STICKY;
        }
        mine=i.getIntExtra("ticket",-1);
        if (mine!=ticket || !running) { stopSelf(startId); return START_NOT_STICKY; }
        active=this;
        try {
            NotificationManager manager=getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Voice turn",NotificationManager.IMPORTANCE_LOW));
            if (!manager.areNotificationsEnabled() || manager.getNotificationChannel(CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)
                throw new IllegalStateException();
            PendingIntent open=PendingIntent.getActivity(this,1,new Intent(this,Panel.class),PendingIntent.FLAG_IMMUTABLE);
            PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,Voice.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
            PendingIntent pause=PendingIntent.getService(this,3,new Intent(this,Voice.class).setAction("pause"),PendingIntent.FLAG_IMMUTABLE);
            Notification n=new Notification.Builder(this,CHANNEL)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Spici Fly High")
                .setContentText("Listening on device · one turn").setOngoing(true).setContentIntent(open)
                .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
                .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Pause",pause).build())
                .addAction(new Notification.Action.Builder((android.graphics.drawable.Icon)null,"Stop",stop).build()).build();
            startForeground(7,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            mic=SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            mic.setRecognitionListener(this);
            Intent request=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE,language+"-IN")
                .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true);
            clock.postDelayed(()->{ if(valid()) cancel(this,"Time limit reached",false); },30000);
            mic.startListening(request);
            message="Listening locally";
            if (update!=null) update.run();
        } catch (RuntimeException ex) { cancel(this,"Voice unavailable",false); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() {
        release();
        if (active==this) active=null;
        if (mine==ticket && running) {
            running=false;
            message="Stopped";
            if (update!=null) update.run();
        }
        super.onDestroy();
    }
    @Override public void onResults(Bundle results) {
        if (!valid()) return;
        List<String> items=results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (items==null || items.isEmpty()) { cancel(this,"No speech detected",false); return; }
        String value=items.get(0).trim();
        try (BufferedReader in=new BufferedReader(new InputStreamReader(getAssets().open("commands.json"),"UTF-8"))) {
            String cmd=new JSONObject(in.readLine()).optString(value.toLowerCase(Locale.ROOT).replaceAll("[.!?।]+$","").trim());
            switch(cmd) {
                case "stop": case "clear": cancel(this,"Cleared",true); return;
                case "pause": case "mute": cancel(this,"Paused",false); return;
                case "en": case "te": case "hi": language=cmd; break;
                default: draft=value.substring(0,Math.min(800,value.length()));
            }
            cancel(this,"Ready",false);
        } catch(Exception ex) { cancel(this,"Command list unavailable",false); }
    }
    @Override public void onError(int code) { if(valid()) cancel(this,"Recognition unavailable. Check the language pack.",false); }
    public void onReadyForSpeech(Bundle b) {}
    public void onBeginningOfSpeech() {}
    public void onRmsChanged(float v) {}
    public void onBufferReceived(byte[] b) {}
    public void onEndOfSpeech() {}
    public void onPartialResults(Bundle b) {}
    public void onEvent(int event,Bundle b) {}
}

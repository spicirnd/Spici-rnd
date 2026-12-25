package io.spici.flyhigh;

import android.Manifest;
import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.speech.SpeechRecognizer;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

public final class Panel extends Activity {
    private static final String PREFS="fly_high_prefs";
    private static final String KEY_ALIAS="spici_fly_high_byok";
    private static final int REQ_NOTIF=1;
    private static final int REQ_MIC=2;
    private static final int REQ_BAR=3;
    private WebView web;

    private SharedPreferences prefs() { return getSharedPreferences(PREFS,MODE_PRIVATE); }

    private SecretKey secretKey() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry)ks.getEntry(KEY_ALIAS,null)).getSecretKey();
        KeyGenerator kg=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return kg.generateKey();
    }

    private String encrypt(String plain) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,secretKey());
        String iv=Base64.encodeToString(c.getIV(),Base64.NO_WRAP);
        String ct=Base64.encodeToString(c.doFinal(plain.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
        return iv+"."+ct;
    }

    private JSONObject buildState() {
        JSONObject s=new JSONObject();
        SharedPreferences p=prefs();
        try {
            String provider=p.getString("provider","local");
            String model=p.getString("model","");
            boolean configured=p.contains("api_key_enc") && !"local".equals(provider);
            NotificationManager nm=getSystemService(NotificationManager.class);
            boolean notifPerm=nm!=null && nm.areNotificationsEnabled();
            boolean micPerm=checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;
            s.put("provider",provider);
            s.put("model",model);
            s.put("configured",configured);
            s.put("notifPermission",notifPerm);
            s.put("micPermission",micPerm);
            s.put("direct","gemini".equals(provider)||"api".equals(provider)||"routerlive".equals(provider));
            s.put("review","matters");
            s.put("theme",p.getString("theme","system"));
            s.put("language",Voice.language);
            s.put("barVisible",Voice.barVisible);
            s.put("active",Voice.running);
            s.put("voice",Voice.running);
            s.put("status",Voice.message);
            s.put("windows",false);
        } catch (Exception ignored) {}
        return s;
    }

    private void pushState() {
        if (web==null) return;
        final String json=buildState().toString();
        runOnUiThread(()->web.evaluateJavascript(
            "window.__flyHighEmit && window.__flyHighEmit('event',"+JSONObject.quote(json)+")",null));
    }

    private void startListen() {
        if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            Voice.message="On-device recognition unavailable.";
            pushState();
            return;
        }
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_NOTIF);
            return;
        }
        if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            Voice.message="Enable notifications for Stop control.";
            pushState();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},REQ_MIC);
            return;
        }
        if (Voice.running) return;
        Voice.allowBackground=Voice.barVisible;
        Voice.running=true;
        Voice.message="Starting…";
        pushState();
        try {
            startForegroundService(new Intent(this,Voice.class).setAction("listen").putExtra("ticket",++Voice.ticket));
        } catch (RuntimeException ex) { Voice.cancel(this,"Unable to start",false); }
    }

    private void toggleBar(boolean enable) {
        if (!enable) {
            Voice.hideBar(this);
            pushState();
            return;
        }
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_BAR);
            return;
        }
        if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            Voice.message="Allow notifications in Android settings.";
            pushState();
            return;
        }
        Voice.showBar(this);
        pushState();
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        web=new WebView(this);
        web.setOnApplyWindowInsetsListener((v,wi)->{
            Insets i=wi.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(i.left,i.top,i.right,i.bottom);
            return wi;
        });
        WebSettings ws=web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r) {
                return !"file".equals(r.getUrl().getScheme());
            }
        });
        web.addJavascriptInterface(new Bridge(),"FlyHighAndroid");
        setContentView(web);
        web.loadUrl("file:///android_asset/fly-high.html");
        handleIntent(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent!=null && intent.getBooleanExtra("startListen",false)) startListen();
    }

    @Override public void onRequestPermissionsResult(int id,String[] names,int[] results) {
        super.onRequestPermissionsResult(id,names,results);
        boolean granted=results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED;
        if (id==REQ_BAR && granted) { Voice.showBar(this); pushState(); return; }
        Voice.message=granted ? "Permission granted. Tap again to continue." : "Permission denied.";
        pushState();
    }

    @Override protected void onStart() { super.onStart(); Voice.update=this::pushState; pushState(); }
    @Override protected void onResume() { super.onResume(); pushState(); }
    @Override protected void onStop() {
        Voice.update=null;
        if (!isChangingConfigurations() && Voice.running && !Voice.allowBackground)
            Voice.cancel(this,"Paused",false);
        super.onStop();
    }
    @Override protected void onDestroy() {
        if (isFinishing()) Voice.cancel(this,"Stopped",true);
        if (web!=null) { web.destroy(); web=null; }
        super.onDestroy();
    }

    private final class Bridge {
        @JavascriptInterface public String getState() { return buildState().toString(); }
        @JavascriptInterface public boolean saveApiKey(String provider,String model,String key) {
            if (provider==null || model==null || key==null || key.trim().isEmpty()) return false;
            try {
                prefs().edit()
                    .putString("provider",provider)
                    .putString("model",model)
                    .putString("api_key_enc",encrypt(key.trim()))
                    .apply();
                pushState();
                return true;
            } catch (Exception ex) { return false; }
        }
        @JavascriptInterface public void clearApiKey() {
            prefs().edit().remove("api_key_enc").putString("provider","local").putString("model","").apply();
            pushState();
        }
        @JavascriptInterface public void setNotificationBar(boolean enabled) {
            runOnUiThread(()->toggleBar(enabled));
        }
        @JavascriptInterface public void requestNotifPermission() {
            runOnUiThread(()->{
                NotificationManager nm=getSystemService(NotificationManager.class);
                if (nm!=null && nm.areNotificationsEnabled()) { pushState(); return; }
                if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},REQ_BAR);
                    return;
                }
                startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));
            });
        }
        @JavascriptInterface public void requestMicPermission() {
            runOnUiThread(()->{
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED) {
                    pushState();
                    return;
                }
                requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},REQ_MIC);
            });
        }
        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(()->startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package",getPackageName(),null))));
        }
        @JavascriptInterface public void listen() { runOnUiThread(Panel.this::startListen); }
        @JavascriptInterface public void stop() { runOnUiThread(()->Voice.cancel(Panel.this,"Stopped",true)); }
        @JavascriptInterface public void setTheme(String theme) {
            prefs().edit().putString("theme",theme==null?"system":theme).apply();
            pushState();
        }
        @JavascriptInterface public void setLanguage(String lang) {
            if ("en".equals(lang)||"te".equals(lang)||"hi".equals(lang)) Voice.language=lang;
            pushState();
        }
        @JavascriptInterface public void submitText(String text) {
            Voice.draft=text==null?"":text;
            Voice.message="Ready";
            pushState();
        }
    }
}

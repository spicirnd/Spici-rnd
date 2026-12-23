package com.spicirnd.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SpiciNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

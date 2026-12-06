package com.majotek.ritmya;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** Vista principal de la app de Android: la de Capacitor con el plugin propio (RitmyaNativePlugin). */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Los plugins locales se registran antes de crear el puente.
        registerPlugin(RitmyaNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

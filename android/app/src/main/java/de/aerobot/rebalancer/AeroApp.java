package de.aerobot.rebalancer;

import android.app.Application;
import android.content.Context;

/** The app process: holds the one {@link EngineHost}, which the activity, the service and the receivers share. */
public final class AeroApp extends Application {
    private EngineHost host;

    static AeroApp of(Context context) {
        return (AeroApp) context.getApplicationContext();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        // (before the first WebView of this process opens them)
        Traces.sweep(getDir("webview", MODE_PRIVATE), getCacheDir(), Prefs.browserUsed(this));
    }

    /** Any thread; created on first use. */
    synchronized EngineHost host() {
        if (host == null) host = new EngineHost(this);
        return host;
    }
}

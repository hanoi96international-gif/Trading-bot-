package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** The visible app: shows the page of the {@link EngineHost}, which keeps running in the service when closed. */
public final class MainActivity extends Activity {
    private EngineHost host;
    /** Android 13+: the back gesture comes here instead of {@link #onBackPressed()} (always from Android 16 on). */
    private OnBackInvokedCallback backCallback;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** While the app is on the screen it looks for updates too, not only when it is opened. */
    private final Runnable updateCheck = new Runnable() {
        @Override
        public void run() {
            Updater.checkIfDue(MainActivity.this, Updater.CHECK_ON_OPEN_MS);
            main.postDelayed(this, 60_000L);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Notifications.createChannels(this);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(0xFF0E1015);
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15 draws apps behind the system bars: keep the page out of them and above the keyboard
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        host = EngineHost.get(this);
        host.attach(this, frame);
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::back;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
    }

    /** An open dialog of the page or the browser closes first, then the tab "Übersicht", then the app. */
    private void back() {
        host.back(handled -> {
            if (!handled && !isFinishing()) finish();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        host.setVisible(true);
        host.onResume();
        Updater.onResume(this);
        main.removeCallbacks(updateCheck);
        updateCheck.run();
    }

    @Override
    protected void onPause() {
        main.removeCallbacks(updateCheck);
        host.setVisible(false);
        host.onPause();
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        host.onResume();
    }

    /** Only Android 8 to 12 call this; from Android 13 on, the callback registered in onCreate gets the back gesture. */
    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        back();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        host.detach(this);
        super.onDestroy();
    }
}

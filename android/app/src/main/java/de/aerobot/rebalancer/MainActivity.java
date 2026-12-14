package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** The visible app: shows the page of the {@link EngineHost}, which keeps running in the service when closed. */
public final class MainActivity extends Activity {
    private EngineHost host;
    private FrameLayout frame;
    /** Lock screen over the page and the browser while the app is locked (see {@link AppLock}). */
    private View cover;
    /** The fingerprint dialog opened by itself for this lock (after "Abbrechen" only the button opens it again). */
    private boolean autoAsked;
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
        this.frame = frame;
        AppLock.reset();
        host = EngineHost.get(this);
        host.attach(this, frame);
        coverIfLocked();
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::back;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
    }

    /** Shows the lock screen if the app is locked; the page under it keeps running. */
    private void coverIfLocked() {
        // the app switcher shows no picture of the app while the lock is on (screenshots stay possible)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!(AppLock.enabled(this) && AppLock.available(this)));
        if (cover != null || !AppLock.needed(this)) return;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(0xFF0E1015);
        box.setClickable(true);
        box.setFocusable(true);
        box.setElevation(1000f);
        TextView icon = new TextView(this);
        icon.setText(R.string.lock_icon);
        icon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 48);
        icon.setGravity(Gravity.CENTER);
        TextView title = new TextView(this);
        title.setText(R.string.lock_title);
        title.setTextColor(0xFFE8EAF0);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, 24, 0, 8);
        TextView note = new TextView(this);
        note.setText(R.string.lock_note);
        note.setTextColor(0xFF9AA3B2);
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        note.setGravity(Gravity.CENTER);
        note.setPadding(0, 0, 0, 32);
        Button unlock = new Button(this);
        unlock.setText(R.string.lock_unlock);
        unlock.setOnClickListener(v -> askToUnlock());
        box.addView(icon);
        box.addView(title);
        box.addView(note);
        box.addView(unlock);
        frame.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        cover = box;
        autoAsked = false;
    }

    private void askToUnlock() {
        if (cover == null || AppLock.authenticating()) return;
        AppLock.unlock(this, ok -> {
            if (!ok || cover == null) return;
            frame.removeView(cover);
            cover = null;
            host.onResume();
        });
    }

    /** An open dialog of the page or the browser closes first, then the tab "Übersicht", then the app. */
    private void back() {
        if (cover != null) {
            finish();
            return;
        }
        host.back(handled -> {
            if (!handled && !isFinishing()) finish();
        });
    }

    @Override
    protected void onStart() {
        super.onStart();
        AppLock.onStart(this);
        coverIfLocked();
        // back in the app while locked: ask again by itself (not when the PIN screen of Android 8/9 just closed)
        if (cover != null && !AppLock.authenticating()) autoAsked = false;
    }

    @Override
    protected void onStop() {
        AppLock.onStop();
        super.onStop();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        AppLock.onActivityResult(requestCode, resultCode);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // locked: ask right away (once; the button asks again)
        if (cover != null && !autoAsked && !AppLock.authenticating()) {
            autoAsked = true;
            main.post(this::askToUnlock);
        }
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

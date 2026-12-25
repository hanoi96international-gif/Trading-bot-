package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.util.HashMap;
import java.util.Map;

/** The visible app: shows the page of the {@link EngineHost}, which keeps running in the service when closed. */
public final class MainActivity extends Activity {
    private EngineHost host;
    private FrameLayout frame;
    /** Lock screen over the page and the browser while the app is locked (see {@link AppLock}). */
    private View cover;
    /** What lies under the lock screen, and how a screen reader treated it before. */
    private final Map<View, Integer> covered = new HashMap<>();
    /** The fingerprint dialog opened by itself for this lock (after "Abbrechen" only the button opens it again). */
    private boolean autoAsked;
    /** Start screen with the photo and the name of the app, over everything while the app starts. */
    private View intro;
    private static final long INTRO_MS = 1600L;
    private final Runnable hideIntro = this::hideIntro;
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
        frame.setBackgroundColor(0xFF080A13);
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
        // older Android: a tap that went through another app's window does not count
        if (Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        else frame.setFilterTouchesWhenObscured(true);
        AppLock.reset();
        host = EngineHost.get(this);
        host.attach(this, frame);
        coverIfLocked();
        // only when the app really starts, not when Android recreates the screen (e.g. after a change of the language)
        if (state == null) {
            showIntro();
            openedWith(getIntent());
            // the list of fraud pages is there before the browser is opened for the first time
            main.postDelayed(() -> FraudList.prepare(getApplicationContext(), null), 10_000L);
        }
        if (Build.VERSION.SDK_INT >= 33) {
            backCallback = this::back;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
        }
    }

    /** A link, a shortcut or shared text: handed to the page, which opens the form for it. */
    private void openedWith(Intent intent) {
        if (intent == null) return;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) host.openedWith(intent.getDataString());
        else if (Intent.ACTION_SEND.equals(intent.getAction())) host.openedWith(intent.getStringExtra(Intent.EXTRA_TEXT));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openedWith(intent);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /**
     * The start screen: the photo over the whole screen and the name at the bottom. It goes after a moment or on a
     * tap. The fingerprint dialog of a locked app may open over it at once; the lock screen is under it.
     */
    private void showIntro() {
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(0xFF080A13);
        box.setClickable(true);
        box.setElevation(2000f);
        ImageView photo = new ImageView(this);
        photo.setImageResource(R.drawable.intro_conan);
        photo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        photo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        box.addView(photo, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        // the bottom of the photo fades into the colour of the app, the name stands on it
        View shade = new View(this);
        shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[] {0x00080A13, 0xB3080A13, 0xFF080A13}));
        box.addView(shade, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, dp(280), Gravity.BOTTOM));
        TextView title = new TextView(this);
        title.setText(R.string.intro_title);
        title.setTextColor(0xFFFFFFFF);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 42);
        title.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        title.setGravity(Gravity.CENTER);
        title.setShadowLayer(16f, 0f, 2f, 0x99000000);
        FrameLayout.LayoutParams titleAt = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        titleAt.bottomMargin = dp(80);
        box.addView(title, titleAt);
        box.setOnClickListener(v -> hideIntro());
        frame.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        intro = box;
        main.postDelayed(hideIntro, INTRO_MS);
    }

    private void hideIntro() {
        View view = intro;
        if (view == null) return;
        intro = null;
        main.removeCallbacks(hideIntro);
        view.setClickable(false);
        view.animate().alpha(0f).setDuration(350L).withEndAction(() -> frame.removeView(view));
    }

    /** Shows the lock screen if the app is locked; the page under it keeps running. */
    private void coverIfLocked() {
        // the app switcher shows no picture of the app while the lock is on (screenshots stay possible)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!(AppLock.enabled(this) && AppLock.available(this)));
        if (cover != null || !AppLock.needed(this)) return;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(0xFF080A13);
        box.setClickable(true);
        box.setFocusable(true);
        box.setFocusableInTouchMode(true);
        box.setElevation(1000f);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo_conan);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logo.setContentDescription(getString(R.string.logo_description));
        GradientDrawable round = new GradientDrawable();
        round.setShape(GradientDrawable.OVAL);
        round.setColor(0xFF1A1D24);
        logo.setBackground(round);
        logo.setClipToOutline(true);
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
        box.addView(logo, new LinearLayout.LayoutParams(dp(112), dp(112)));
        box.addView(title);
        box.addView(note);
        box.addView(unlock);
        frame.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        cover = box;
        autoAsked = false;
        // nothing under it is reached by keys, a keyboard that is still open or a screen reader, nothing lies over it
        for (int i = 0; i < frame.getChildCount(); i++) {
            View below = frame.getChildAt(i);
            if (below == box || below == intro) continue;
            covered.put(below, below.getImportantForAccessibility());
            below.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        }
        box.requestFocus();
        // (at the very start there is no window yet, and no keyboard either)
        if (frame.getWindowToken() != null) getSystemService(InputMethodManager.class).hideSoftInputFromWindow(frame.getWindowToken(), 0);
        host.onLocked();
    }

    private void askToUnlock() {
        if (cover == null || AppLock.authenticating()) return;
        AppLock.unlock(this, ok -> {
            if (!ok || cover == null) return;
            frame.removeView(cover);
            cover = null;
            covered.forEach(View::setImportantForAccessibility);
            covered.clear();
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
        if (!Documents.onActivityResult(host, requestCode, resultCode, data)) AppLock.onActivityResult(requestCode, resultCode);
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
        if (requestCode == EngineHost.CAMERA_REQUEST) host.onCameraAnswer();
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
        main.removeCallbacks(hideIntro);
        if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
        }
        host.detach(this);
        super.onDestroy();
    }
}

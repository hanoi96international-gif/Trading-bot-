package de.aerobot.rebalancer;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.net.URI;
import java.util.concurrent.Executors;

/**
 * What the page may use of the phone (window.AeroNative). Called on the WebView's bridge thread; the page is our
 * own and the WebView loads nothing else (see Assets).
 */
final class NativeBridge {
    /** Threads come when they are needed and go after a minute without work. */
    private static final Lanes HTTP = new Lanes(Executors.newCachedThreadPool());
    private static final int NOTIFICATION_REQUEST = 1;
    private static final long SECRET_CLIP_MS = 60_000L;
    private static final String SECRET_CLIP = "Conan Money (geheim)";

    private final EngineHost host;
    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());

    NativeBridge(EngineHost host) {
        this.host = host;
        this.app = host.app();
    }

    // ---------------------------------------------------------------- storage and key

    @JavascriptInterface
    public String storageGet(String key) {
        return host.storage().get(key);
    }

    @JavascriptInterface
    public boolean storageSet(String key, String value) {
        CycleWatch.beat(app);
        return host.storage().set(key, value);
    }

    @JavascriptInterface
    public void storageRemove(String key) {
        host.storage().remove(key);
    }

    @JavascriptInterface
    public String vaultLoad() {
        return host.vault().load();
    }

    @JavascriptInterface
    public boolean vaultSave(String secret) {
        return host.vault().save(secret);
    }

    @JavascriptInterface
    public void vaultClear() {
        host.vault().clear();
    }

    // ---------------------------------------------------------------- network and notifications

    @JavascriptInterface
    public void httpPost(int id, String url, String body, int timeoutMs) {
        CycleWatch.beat(app);
        HTTP.run(hostOf(url), () -> Http.post(host, id, url, body, timeoutMs));
    }

    /** (Whatever is no address fails in Http, with its reason.) */
    private static String hostOf(String url) {
        try {
            return new URI(url).getHost();
        } catch (Exception e) {
            return null;
        }
    }

    /** GET or POST to an API (bridge, swap routes), answered through window.__aeroHttp like httpPost. */
    @JavascriptInterface
    public void httpRequest(int id, String method, String url, String body, String headersJson, int timeoutMs) {
        CycleWatch.beat(app);
        HTTP.run(hostOf(url), () -> Http.request(host, id, method, url, body, headersJson, timeoutMs));
    }

    /** Pool finder: the filtered yields list of DefiLlama; answers through window.__aeroHttp like httpPost. */
    @JavascriptInterface
    public void yieldPools(int id, int timeoutMs) {
        HTTP.run(hostOf(Yields.URL_POOLS), () -> Yields.load(host, id, timeoutMs));
    }

    /** Saves a text file where the user says (Android's file dialog); answers through window.__aeroHttp, see Documents. */
    @JavascriptInterface
    public void saveFile(int id, String name, String mime, String text) {
        main.post(() -> Documents.save(host, id, name, mime, text));
    }

    /** Reads a text file the user chooses. */
    @JavascriptInterface
    public void openFile(int id) {
        main.post(() -> Documents.open(host, id));
    }

    /**
     * A timer of the page, answered through window.__aeroTimer(id). The WebView throttles the page's own timers
     * while it is not on the screen; this one runs on the phone's clock (the running check keeps it awake).
     */
    @JavascriptInterface
    public void timer(int id, int ms) {
        CycleWatch.beat(app);
        main.postDelayed(() -> host.evaluate("window.__aeroTimer&&window.__aeroTimer(" + id + ")"), Math.max(0, ms));
    }

    @JavascriptInterface
    public void notify(String title, String text) {
        Notifications.alert(app, title, text);
    }

    // ---------------------------------------------------------------- background

    @JavascriptInterface
    public String backgroundStatus() {
        JSONObject json = new JSONObject();
        try {
            PowerManager power = app.getSystemService(PowerManager.class);
            json.put("notifications", app.getSystemService(NotificationManager.class).areNotificationsEnabled());
            json.put("batteryOptimizationOff", power.isIgnoringBatteryOptimizations(app.getPackageName()));
            json.put("exactAlarms", Alarms.exactAllowed(app));
            json.put("serviceRunning", BotService.isForeground());
            json.put("appVisible", host.visible());
            json.put("sdk", Build.VERSION.SDK_INT);
        } catch (JSONException e) {
            return "{}";
        }
        return json.toString();
    }

    @JavascriptInterface
    public void requestNotifications() {
        main.post(() -> {
            Activity activity = host.activity();
            boolean granted = Build.VERSION.SDK_INT < 33
                    || app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            if (!granted && activity != null && !Prefs.notificationsAsked(app)) {
                // the system asks only once or twice; after that the switch is in the settings
                Prefs.setNotificationsAsked(app);
                activity.requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_REQUEST);
                return;
            }
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, app.getPackageName());
            open(intent, appDetails());
        });
    }

    @JavascriptInterface
    public void requestBatteryExemption() {
        main.post(() -> {
            @SuppressWarnings("BatteryLife")
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + app.getPackageName()));
            open(intent, new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        });
    }

    @JavascriptInterface
    public void requestExactAlarms() {
        main.post(() -> {
            if (Build.VERSION.SDK_INT >= 31) {
                open(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + app.getPackageName())),
                        appDetails());
            } else {
                open(appDetails(), null);
            }
        });
    }

    @JavascriptInterface
    public void openAppSettings() {
        main.post(() -> open(appDetails(), null));
    }

    @JavascriptInterface
    public void setBotEnabled(boolean enabled, boolean keepAwake) {
        Prefs.set(app, enabled, keepAwake);
        main.post(() -> {
            if (enabled) {
                BotService.start(app);
            } else {
                Alarms.cancel(app);
                CycleWatch.end();
                BotService.stop(app);
            }
        });
    }

    @JavascriptInterface
    public void cycleBegin() {
        // awake for as long as the check makes progress (a rebalance runs through in one check)
        CycleWatch.begin(app);
        // in case the check hangs: the alarm looks after it and starts the page again
        if (Prefs.enabled(app)) Alarms.schedule(app, CycleWatch.nextLookSeconds());
    }

    @JavascriptInterface
    public void cycleEnd(int seconds, String summary) {
        if (Prefs.enabled(app)) Alarms.schedule(app, seconds);
        BotService.updateText(summary);
        CycleWatch.end();
        Updater.checkIfDue(app, Updater.CHECK_IN_BACKGROUND_MS);
    }

    /** Why the app started the page again (a check that hung), once; null if it did not. */
    @JavascriptInterface
    public String takeRestartNote() {
        return host.takeRestartNote();
    }

    // ---------------------------------------------------------------- updates of the app

    @JavascriptInterface
    public String updateStatus() {
        return Updater.status(app);
    }

    @JavascriptInterface
    public void updateCheck() {
        Updater.checkNow(app);
    }

    @JavascriptInterface
    public void updateInstall() {
        Updater.install(app);
    }

    // ---------------------------------------------------------------- app lock

    @JavascriptInterface
    public String lockStatus() {
        return AppLock.status(app);
    }

    @JavascriptInterface
    public void setLock(boolean enabled, int timeoutSeconds, boolean confirmTransactions) {
        main.post(() -> AppLock.set(app, enabled, timeoutSeconds, confirmTransactions));
    }

    /** Fingerprint, face or PIN before a transfer or removing the wallet; the answer goes to __aeroConfirm. */
    @JavascriptInterface
    public void authenticate(int id, String title) {
        main.post(() -> {
            Activity activity = host.activity();
            if (activity == null || !host.visible()) {
                host.confirmAnswer(id, false);
                return;
            }
            AppLock.authenticate(activity, title == null ? "Bestätigen" : title, ok -> host.confirmAnswer(id, ok));
        });
    }

    // ---------------------------------------------------------------- small things

    @JavascriptInterface
    public void setSecure(boolean secure) {
        host.setSecure(secure);
    }

    @JavascriptInterface
    public void openUrl(String url) {
        if (url == null || !url.startsWith("https://")) return;
        main.post(() -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(url)), null));
    }

    @JavascriptInterface
    public void copyText(String text) {
        main.post(() -> {
            ClipboardManager clipboard = app.getSystemService(ClipboardManager.class);
            clipboard.setPrimaryClip(ClipData.newPlainText("Conan Money", text));
        });
    }

    /** A key or a seed phrase: hidden in the preview of the clipboard, and gone from it after a minute. */
    @JavascriptInterface
    public void copySecret(String text) {
        if (text == null) return;
        main.post(() -> {
            ClipboardManager clipboard = app.getSystemService(ClipboardManager.class);
            ClipData clip = ClipData.newPlainText(SECRET_CLIP, text);
            PersistableBundle extras = new PersistableBundle();
            extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
            clip.getDescription().setExtras(extras);
            clipboard.setPrimaryClip(clip);
            main.postDelayed(() -> {
                // something else was copied meanwhile: that stays (not readable from the background: then it goes)
                ClipDescription now = clipboard.getPrimaryClipDescription();
                if (now != null && !SECRET_CLIP.contentEquals(now.getLabel() == null ? "" : now.getLabel())) return;
                if (Build.VERSION.SDK_INT >= 28) clipboard.clearPrimaryClip();
                else clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
            }, SECRET_CLIP_MS);
        });
    }

    @JavascriptInterface
    public void share(String text) {
        if (text == null) return;
        main.post(() -> open(Intent.createChooser(
                new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text),
                app.getString(R.string.share_title)), null));
    }

    /** The link or shared text the app was opened with, once (null: none). */
    @JavascriptInterface
    public String takeLink() {
        return host.takeLink();
    }

    /** A short feel of the phone: "tick" (a choice), "ok" (done), "error" (refused). */
    @JavascriptInterface
    public void haptic(String kind) {
        main.post(() -> host.haptic(kind));
    }

    // ---------------------------------------------------------------- browser (aero.xyz)

    /** Opens the wallet browser ({@link BrowserPane#open}). */
    @JavascriptInterface
    public void openWalletBrowser(String config) {
        if (config != null) host.openBrowser(config);
    }

    /** What is let in or starred changed while it is open ({@link BrowserPane#update}). */
    @JavascriptInterface
    public void updateWalletBrowser(String config) {
        if (config != null) host.updateBrowser(config);
    }

    /** The browser behind the app: { tabs, host, title, asks }; null when none is open. */
    @JavascriptInterface
    public String walletBrowserState() {
        return host.browserState();
    }

    @JavascriptInterface
    public void closeWalletBrowser() {
        host.closeBrowser();
    }

    /** What the user keeps in the browser (stars, pages let in), encrypted with a key of the Android Keystore. */
    @JavascriptInterface
    public String browserMemory() {
        return host.browserMemory();
    }

    @JavascriptInterface
    public boolean saveBrowserMemory(String text) {
        return host.saveBrowserMemory(text);
    }

    @JavascriptInterface
    public void walletRespond(int id, String answer) {
        if (answer != null) host.walletRespond(id, answer);
    }

    @JavascriptInterface
    public void walletConfirm(int id, String request) {
        if (request != null) host.walletConfirm(id, request);
    }

    @JavascriptInterface
    public void toast(String text) {
        if (text == null) return;
        main.post(() -> android.widget.Toast.makeText(app, text, android.widget.Toast.LENGTH_LONG).show());
    }

    @JavascriptInterface
    public String appVersion() {
        try {
            return app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "?";
        }
    }

    private Intent appDetails() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + app.getPackageName()));
    }

    private void open(Intent intent, Intent fallback) {
        Activity activity = host.activity();
        Context context = activity != null ? activity : app;
        if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            context.startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException e) {
            if (fallback != null) open(fallback, null);
        }
    }
}

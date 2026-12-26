package de.aerobot.rebalancer;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.Objects;

/**
 * Owns the one WebView that runs the bot (engine and screens). The background service keeps it alive while the
 * bot runs; the activity only shows it. Main thread only, except where noted.
 */
final class EngineHost {
    static final String TAG = "AeroBot";
    private static final String START_URL = Assets.ORIGIN + "/index.html";

    interface BackResult {
        void done(boolean handled);
    }

    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Storage storage;
    private final KeyVault vault;
    /** What the user keeps in the wallet browser, under a key of its own. */
    private final KeyVault browserVault;
    private MutableContextWrapper context;
    private WebView webView;
    private volatile Activity activity;
    /** The app is on the screen (between onResume and onPause). */
    private volatile boolean visible;
    private volatile boolean secure;
    /** The frame of the visible activity; the browser is drawn over the page in it. */
    private ViewGroup frame;
    private final BrowserPane browser = new BrowserPane(this);
    /** Why the page was started again (a check that hung): the new page writes it into its log. */
    private volatile String restartNote;
    static final int CAMERA_REQUEST = 7;
    private static final int LINK_MAX = 4096;
    /** The page wants the camera (scanner) and Android asks the user. */
    private PermissionRequest camera;
    /** What the app was opened with (a payment link, WalletConnect, a shortcut, shared text) until the page takes it. */
    private volatile String link;

    /** The host of the app process (any thread), see {@link AeroApp}. */
    static EngineHost get(Context context) {
        return AeroApp.of(context).host();
    }

    EngineHost(Context app) {
        this.app = app;
        storage = new Storage(app);
        vault = new KeyVault(app);
        browserVault = new KeyVault(app, "conan-browser", "browser.bin");
    }

    Context app() {
        return app;
    }

    Storage storage() {
        return storage;
    }

    KeyVault vault() {
        return vault;
    }

    /** The activity of the app, or null (any thread); it may be in the background, see {@link #visible()}. */
    Activity activity() {
        return activity;
    }

    /** True while the app is on the screen (any thread). */
    boolean visible() {
        return visible && activity != null;
    }

    void setVisible(boolean visible) {
        this.visible = visible;
    }

    /** Creates and loads the page if it does not exist. */
    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    WebView ensure() {
        if (webView != null) return webView;
        Activity visible = activity;
        context = new MutableContextWrapper(visible != null ? visible : app);
        WebView view = new PrivateWebView(context);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // the page is our own and loads nothing from the internet
        settings.setSafeBrowsingEnabled(false);
        // keep the page working while it is not visible (screen off, app closed)
        view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        view.setBackgroundColor(0xFF080A13);
        view.setWebViewClient(new Client());
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    Log.w(TAG, message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                main.post(() -> askCamera(request));
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (camera == request) camera = null;
            }
        });
        view.addJavascriptInterface(new NativeBridge(this), "AeroNative");
        view.resumeTimers();
        view.loadUrl(START_URL);
        webView = view;
        return view;
    }

    void attach(Activity activity, ViewGroup parent) {
        this.activity = activity;
        this.frame = parent;
        WebView view = ensure();
        context.setBaseContext(activity);
        ViewParent old = view.getParent();
        if (old instanceof ViewGroup) ((ViewGroup) old).removeView(view);
        // at the bottom: the browser, the lock screen and the start screen lie over the page
        parent.addView(view, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        Layers.mark(view, Layers.PAGE);
        Layers.sort(parent);
        applySecure();
        view.requestFocus();
    }

    void detach(Activity activity) {
        if (this.activity != activity) return;
        browser.close();
        this.activity = null;
        this.frame = null;
        if (webView != null) {
            ViewParent parent = webView.getParent();
            if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(webView);
            context.setBaseContext(app);
        }
        destroyIfIdle();
    }

    /** Without the running bot and without a visible app the page is not needed. */
    void destroyIfIdle() {
        if (activity != null || Prefs.enabled(app) || webView == null) return;
        destroy();
    }

    private void destroy() {
        WebView view = webView;
        webView = null;
        if (view == null) return;
        ViewParent parent = view.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
        view.stopLoading();
        view.destroy();
    }

    /** The alarm of the service: the page checks the positions (a page that is just starting does so itself). */
    void onAlarm() {
        if (webView == null) {
            ensure();
            return;
        }
        evaluate("window.aeroApp&&window.aeroApp.onAlarm()");
    }

    /** The lock screen lies over the app: a question that is still open stands in a window above it. */
    void onLocked() {
        browser.onLocked();
    }

    void onResume() {
        // a check that hung in the background: the opened app starts the page again (it carries on from the saved state)
        String stuck = CycleWatch.stuck();
        if (stuck != null) {
            restartPage(stuck);
            return;
        }
        browser.onResume();
        evaluate("window.aeroApp&&window.aeroApp.onResume()");
    }

    /** The app's page gets the keys and the keyboard again (the browser went behind it). */
    void focusPage() {
        if (webView != null) webView.requestFocus();
    }

    /**
     * Starts the page again (main thread): the check of the old page hangs. The bot saves each step before it
     * sends it, so the new page finds an open rebalance and carries on, like after a restart of the phone.
     */
    void restartPage(String reason) {
        Log.w(TAG, "Seite wird neu gestartet: " + reason);
        restartNote = reason;
        CycleWatch.end();
        WebView view = webView;
        webView = null;
        if (view != null) {
            ViewParent parent = view.getParent();
            if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
            view.stopLoading();
            view.destroy();
        }
        Activity visible = activity;
        if (visible != null && frame != null) attach(visible, frame);
        else if (Prefs.enabled(app)) ensure();
    }

    /** The page's scanner opens the camera: nothing else of the phone, and only for the app's own page. */
    private void askCamera(PermissionRequest request) {
        String[] wanted = request.getResources();
        Uri origin = request.getOrigin();
        boolean own = origin != null && "https".equals(origin.getScheme()) && Assets.HOST.equals(origin.getHost());
        boolean video = wanted.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(wanted[0]);
        Activity visible = activity;
        if (!own || !video || visible == null) {
            request.deny();
            return;
        }
        if (cameraAllowed()) {
            request.grant(wanted);
            return;
        }
        if (camera != null) camera.deny();
        camera = request;
        visible.requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA_REQUEST);
    }

    private boolean cameraAllowed() {
        return app.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    /** The user answered Android's question for the camera. */
    void onCameraAnswer() {
        PermissionRequest request = camera;
        camera = null;
        if (request == null) return;
        if (cameraAllowed()) request.grant(request.getResources());
        else request.deny();
    }

    /** From outside (another app, a shortcut): the form opens in the page, which an open browser would lie over. */
    void openedWith(String text) {
        if (text == null || text.isEmpty() || text.length() > LINK_MAX) return;
        browser.hide();
        openLink(text);
    }

    /** The app was opened with a link or a shared text: the page takes it when it is ready (main thread). */
    void openLink(String text) {
        if (text == null || text.isEmpty() || text.length() > LINK_MAX) return;
        link = text;
        evaluate("window.aeroApp&&window.aeroApp.onLink&&window.aeroApp.onLink()");
    }

    /** Any thread. */
    String takeLink() {
        String text = link;
        link = null;
        return text;
    }

    /** Main thread. */
    void haptic(String kind) {
        WebView view = webView;
        if (view == null || !visible()) return;
        int effect = HapticFeedbackConstants.CLOCK_TICK;
        if ("ok".equals(kind)) effect = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
        else if ("error".equals(kind)) effect = Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
        view.performHapticFeedback(effect);
    }

    /** Any thread. */
    String takeRestartNote() {
        String note = restartNote;
        restartNote = null;
        return note;
    }

    /** The app left the screen: the page stops reading and drawing for the screen (the bot keeps running). */
    void onPause() {
        evaluate("window.aeroApp&&window.aeroApp.onPause&&window.aeroApp.onPause()");
    }

    void back(BackResult result) {
        if (browser.back()) {
            result.done(true);
            return;
        }
        if (webView == null) {
            result.done(false);
            return;
        }
        webView.evaluateJavascript(
                "(window.aeroApp&&window.aeroApp.onBack)?String(window.aeroApp.onBack()):'false'",
                value -> result.done("\"true\"".equals(value)));
    }

    /** Any thread. */
    void evaluate(String script) {
        main.post(() -> {
            if (webView != null) webView.evaluateJavascript(script, null);
        });
    }

    /** Answer of an HTTP request for the page (any thread). */
    void httpAnswer(int id, int status, String body, String error) {
        evaluate("window.__aeroHttp&&window.__aeroHttp(" + id + "," + status + ","
                + (body == null ? "null" : JSONObject.quote(body)) + ","
                + (error == null ? "null" : JSONObject.quote(error)) + ")");
    }

    // ---------------------------------------------------------------- browser (aero.xyz)

    /** Any thread. */
    void openBrowser(String config) {
        main.post(() -> {
            Activity visible = activity;
            if (visible == null || frame == null) return;
            browser.open(visible, frame, config);
        });
    }

    /** Any thread. */
    void updateBrowser(String config) {
        main.post(() -> browser.update(config));
    }

    /** Any thread. */
    void closeBrowser() {
        main.post(browser::close);
    }

    /** What the browser behind the app has open (JSON), null when there is none; the page asks for it when it starts. */
    private volatile String browserState;

    void browserState(String state, boolean behind) {
        boolean news = !Objects.equals(state, browserState);
        browserState = state;
        if (news && behind) browserEvent("state", "", "");
    }

    /** Any thread. */
    String browserState() {
        return browserState;
    }

    /** Something the user did in the browser that the page decides about ("allow", "star", "home", …). */
    void browserEvent(String kind, String url, String detail) {
        evaluate("window.aeroApp&&window.aeroApp.onBrowserEvent&&window.aeroApp.onBrowserEvent("
                + JSONObject.quote(kind) + "," + JSONObject.quote(url) + "," + JSONObject.quote(detail) + ")");
    }

    /** Any thread. Null: nothing kept, or not readable (then it starts empty). */
    String browserMemory() {
        try {
            return browserVault.load();
        } catch (IllegalStateException e) {
            Log.w(TAG, "Gemerkte Seiten nicht lesbar", e);
            return null;
        }
    }

    boolean saveBrowserMemory(String text) {
        if (text == null || text.isEmpty()) {
            browserVault.clear();
            return true;
        }
        return browserVault.save(text);
    }

    /** A wallet request of the browser goes to the app page; `fallback` answers it if the page cannot. */
    void walletRequest(int id, String origin, String request, int tab, String fallback) {
        WebView view = ensure();
        String script = "(window.aeroApp&&window.aeroApp.walletRequest)?(window.aeroApp.walletRequest(" + id + ","
                + JSONObject.quote(origin) + "," + JSONObject.quote(request) + "," + tab + "),'ok'):'no'";
        view.evaluateJavascript(script, value -> {
            if (!"\"ok\"".equals(value)) browser.respond(id, fallback);
        });
    }

    /** Answer of the app page to a wallet request (any thread). */
    void walletRespond(int id, String answer) {
        main.post(() -> browser.respond(id, answer));
    }

    /** The app page asks the user about a transaction or signature (any thread). */
    void walletConfirm(int id, String request) {
        main.post(() -> browser.confirm(activity, id, request));
    }

    void confirmAnswer(int id, boolean approved) {
        evaluate("window.__aeroConfirm&&window.__aeroConfirm(" + id + "," + approved + ")");
    }

    /** Blocks screenshots while the page shows the key input (any thread). */
    void setSecure(boolean secure) {
        this.secure = secure;
        main.post(this::applySecure);
    }

    private void applySecure() {
        Activity visible = activity;
        if (visible == null) return;
        if (secure) visible.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else visible.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return Assets.respond(app, request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // the page never navigates; links open in the browser through the bridge
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.w(TAG, "WebView-Prozess beendet (Absturz: " + detail.didCrash() + "), starte die Seite neu");
            ViewParent parent = view.getParent();
            if (view == webView) {
                webView = null;
                // its check died with it; the new page starts its own
                CycleWatch.end();
                if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
                view.destroy();
                Activity visible = activity;
                if (visible != null && parent instanceof ViewGroup) attach(visible, (ViewGroup) parent);
                else if (Prefs.enabled(app)) ensure();
            } else {
                if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
                view.destroy();
            }
            return true;
        }
    }
}

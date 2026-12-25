package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.text.format.DateFormat;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.Profile;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebStorageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The wallet browser: over the app's page, in a WebView of its own. The app puts an EIP-1193 wallet into the DEX pages
 * and the pages the user let in ({@link #ORIGINS}, {@link #allowed}); every other page can be looked at, but has no
 * wallet. Requests go to the app page (src/app/browser-wallet.ts), which asks the user here before it signs.
 *
 * <p>What makes it safe: https only and no certificate errors; known fraud pages do not open (compared on the phone,
 * {@link FraudList}); trackers, downloads, camera, microphone, location, other apps and pop-ups are closed to pages; a
 * seed phrase or key does not get into a page (src/inpage/guard.ts); and nothing stays: cookies, storage, cache and
 * history go when it closes. Main thread only, except where noted.
 */
final class BrowserPane {
    /** The wallet exists in frames of these origins, the pages of the DEXes. */
    private static final Set<String> ORIGINS = Collections.unmodifiableSet(
            new HashSet<>(java.util.Arrays.asList(
                    "https://aero.xyz", "https://*.aero.xyz", "https://app.uniswap.org", "https://pancakeswap.finance",
                    "https://pancake.xyz", "https://www.pancake.xyz",
                    "https://www.sushi.com", "https://quickswap.exchange", "https://app.camelot.exchange",
                    "https://www.phar.gg", "https://phar.gg", "https://www.ramses.xyz", "https://ramses.xyz", "https://blackhole.xyz", "https://www.blackhole.xyz",
                    "https://thena.fi", "https://www.thena.fi", "https://up33.io", "https://www.up33.io",
                    "https://app.up33.io", "https://up33.xyz", "https://www.up33.xyz", "https://www.fables.fi", "https://app.fluxion.network", "https://www.prjx.com", "https://prjx.com",
                    "https://app.hyperswap.exchange", "https://app.usenest.xyz", "https://app.kittenswap.finance",
                    "https://kittenswap.finance", "https://www.hybra.finance", "https://hybra.finance", "https://supernova.xyz",
                    "https://www.supernova.xyz", "https://app.alandale.xyz", "https://alandale.xyz",
                    "https://www.orca.so", "https://orca.so",
                    "https://raydium.io", "https://jup.ag", "https://www.jup.ag", "https://defillama.com",
                    "https://swap.defillama.com")));
    private static final Set<String> EVERYWHERE = Collections.singleton("*");
    /** The browser's own box for what pages keep (cookies, storage), apart from the app's page. */
    private static final String PROFILE = "wallet-browser";
    private static final int BACKGROUND = 0xFF080A13;
    private static final int BAR = 0xFF10131D;
    private static final int FIELD = 0xFF1D2230;
    private static final int TEXT = 0xFFE8EAF0;
    private static final int MUTED = 0xFF9AA3B2;
    private static final int WARNING = 0xFFFFB648;
    private static final int GOOD = 0xFF35D29A;
    private static final int BAD = 0xFFFF6B6B;
    private static final int ACCENT = 0xFF4F8BFF;
    private static final int DIALOG = android.R.style.Theme_DeviceDefault_Dialog_Alert;
    private static final long WIPE_MS = 2_500L;
    /** A page that sends back to http so soon after it was opened with https has no https. */
    private static final long UPGRADE_MS = 8_000L;
    /** So long "yes" cannot be tapped: a dialog that comes up under the finger is not answered by accident. */
    private static final long CALM_MS = 700L;

    private final EngineHost host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout root;
    private FrameLayout stage;
    private WebView web;
    private View blocked;
    private LinearLayout pill;
    private ImageView shield;
    private TextView address;
    private TextView state;
    private EditText editor;
    private LinearLayout offer;
    private ImageButton star;
    private ImageButton back;
    private ImageButton forward;
    private ProgressBar progress;

    private final Map<Integer, JavaScriptReplyProxy> replies = new HashMap<>();
    private int nextRequest = 1;
    private int opening;
    private AlertDialog dialog;
    /** The menu or the words about the protection of a page, while they are open. */
    private AlertDialog side;
    private int dialogId;
    private boolean warning;
    /** The page did not answer: that is no block, nothing is wrong with it. */
    private boolean silent;
    private String inpage;
    private String guard;

    /** Pages the user let in besides the known ones (host names), pages with a star, what the guard has to know. */
    private Set<String> allowed = new HashSet<>();
    private final Set<String> stars = new HashSet<>();
    private String guardConfig = "{\"salt\":\"\",\"keys\":[],\"word\":\"\"}";
    private String guardWord = "";
    private String account = "";
    /** False (as it comes): everything a page kept goes when the browser closes. */
    private boolean keep;

    /** The page on the screen (read by the threads that load its parts). */
    private volatile String pageHost = "";
    /** The page that was asked for last (also one that is not on the screen yet). */
    private volatile String wanted = "";
    private String pageUrl = "";
    /** The address in the bar was typed or chosen, but its page is not on the screen yet. */
    private boolean pending;
    /** The page waits for the list of fraud pages; the user opened pages without it. */
    private boolean held;
    private boolean unchecked;
    /** The last http address that was opened with https instead, and when. */
    private String upgraded = "";
    private long upgradedAt;
    private String pageTitle = "";
    private final AtomicInteger stopped = new AtomicInteger();

    BrowserPane(EngineHost host) {
        this.host = host;
    }

    boolean isOpen() {
        return root != null;
    }

    static boolean supported() {
        return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
    }

    /** Sites that get the wallet (same list as isWalletOrigin in src/app/browser-wallet.ts). */
    static boolean isWalletSite(Uri url) {
        String host = url.getHost();
        if (!"https".equals(url.getScheme()) || host == null) return false;
        host = host.toLowerCase(java.util.Locale.ROOT);
        return host.equals("aero.xyz") || host.endsWith(".aero.xyz") || host.equals("app.uniswap.org")
                // PancakeSwap moved to pancake.xyz (pancakeswap.finance answers every page with a redirect there)
                || host.equals("pancakeswap.finance") || host.equals("pancake.xyz") || host.equals("www.pancake.xyz")
                || host.equals("www.sushi.com") || host.equals("quickswap.exchange")
                || host.equals("app.camelot.exchange") || host.equals("www.phar.gg") || host.equals("phar.gg")
                || host.equals("www.ramses.xyz") || host.equals("ramses.xyz")
                || host.equals("blackhole.xyz") || host.equals("www.blackhole.xyz") || host.equals("thena.fi")
                || host.equals("www.thena.fi") || host.equals("up33.io") || host.equals("www.up33.io")
                || host.equals("app.up33.io") || host.equals("up33.xyz") || host.equals("www.up33.xyz") || host.equals("www.fables.fi")
                || host.equals("app.fluxion.network") || host.equals("www.prjx.com") || host.equals("prjx.com")
                || host.equals("app.hyperswap.exchange") || host.equals("app.usenest.xyz")
                || host.equals("app.kittenswap.finance") || host.equals("kittenswap.finance")
                || host.equals("www.hybra.finance") || host.equals("hybra.finance")
                || host.equals("supernova.xyz") || host.equals("www.supernova.xyz")
                || host.equals("app.alandale.xyz") || host.equals("alandale.xyz")
                || host.equals("www.orca.so") || host.equals("orca.so")
                || host.equals("raydium.io") || host.equals("jup.ag") || host.equals("www.jup.ag")
                || host.equals("defillama.com") || host.equals("swap.defillama.com");
    }

    /** May this page use the wallet: a known one, or one the user let in. */
    private boolean hasWallet(Uri url) {
        if (isWalletSite(url)) return true;
        String name = url.getHost();
        boolean usual = url.getPort() == -1 || url.getPort() == 443;
        return "https".equals(url.getScheme()) && usual && name != null && allowed.contains(name.toLowerCase(Locale.ROOT));
    }

    /** On a list of fraud pages. The DEX pages the app knows never are: a mistake in a list must not lock them. Any thread. */
    private static boolean isFraud(Uri url) {
        return !isWalletSite(url) && FraudList.has(url.getHost(), url.getPath());
    }

    /** A page of nobody the app knows, and no list yet to compare it with (the app was started without a network). */
    private boolean isUnchecked(Uri url) {
        return !unchecked && !isWalletSite(url) && FraudList.count() == 0;
    }

    /** Stops at a page that is on a list, or that cannot be compared with one yet. False: it may be opened. */
    private boolean stopped(Uri url) {
        if (isFraud(url)) {
            block(url);
            return true;
        }
        if (!isUnchecked(url)) return false;
        // (also when the page is loaded again: the network may be back)
        Activity activity = host.activity();
        if (activity != null) FraudList.prepare(activity, null);
        named(url.toString());
        block("Noch nicht geprüft", "Die Liste der bekannten Betrugsseiten ist noch nicht auf dem Handy. Sobald sie da ist, geht es von selbst weiter. "
                + "Dafür braucht die App kurz Internet.");
        held = true;
        show();
        return true;
    }

    // ---------------------------------------------------------------- opening and closing

    /** `config`: { url, hosts, stars, guard: { salt, keys, word }, account, keep } (src/app/browser-ui.ts). */
    void open(Activity activity, ViewGroup parent, String config) {
        String url;
        boolean changed;
        try {
            JSONObject json = new JSONObject(config);
            changed = settings(json);
            url = Hosts.address(json.optString("url"));
        } catch (JSONException e) {
            Log.w(EngineHost.TAG, "Browser: Auftrag nicht lesbar", e);
            return;
        }
        if (url == null) return;
        if (!supported()) {
            Toast.makeText(activity, "Der Browser braucht eine neuere „Android System WebView“. Bitte im Play Store aktualisieren.",
                    Toast.LENGTH_LONG).show();
            closed();
            return;
        }
        FraudList.prepare(activity, () -> main.post(this::listArrived));
        if (root == null) {
            build(activity);
            parent.addView(root, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
            // what a browser that was killed left behind goes before the first page; after a proper closing nothing is there
            if (keep || !Prefs.browserUsed(activity)) start(activity, url);
            else {
                // (closed and opened again meanwhile: only the last one starts)
                int mine = ++opening;
                wipe(null, () -> {
                    if (root != null && web == null && mine == opening) start(activity, url);
                });
            }
            return;
        }
        if (web == null || changed) start(activity, url);
        else go(url);
    }

    /** The app changed what is let in or starred while the browser is open. */
    void update(String config) {
        boolean changed;
        try {
            changed = settings(new JSONObject(config));
        } catch (JSONException e) {
            return;
        }
        Activity activity = host.activity();
        if (root == null || activity == null) return;
        // the wallet is put into pages when the WebView is made: a page that was let in or put out needs a new one
        if (changed && !pageUrl.isEmpty()) start(activity, pageUrl);
        else show();
    }

    /** True if the pages with the wallet, or what the guard knows, changed. */
    private boolean settings(JSONObject json) {
        Set<String> names = new HashSet<>();
        for (String name : strings(json.optJSONArray("hosts"))) {
            String clean = Hosts.clean(name);
            if (clean != null) names.add(clean);
        }
        boolean changed = !names.equals(allowed);
        allowed = names;
        stars.clear();
        stars.addAll(strings(json.optJSONArray("stars")));
        account = json.optString("account", account);
        keep = json.optBoolean("keep", false);
        JSONObject guard = json.optJSONObject("guard");
        if (guard != null) {
            guardConfig = guard.toString();
            guardWord = guard.optString("word");
        }
        return changed;
    }

    private static Set<String> strings(JSONArray list) {
        Set<String> out = new HashSet<>();
        for (int i = 0; list != null && i < list.length(); i++) out.add(list.optString(i, ""));
        return out;
    }

    /** Closes the browser; open requests of the page are not answered any more, and nothing of the pages stays. */
    void close() {
        if (root == null) return;
        answerDialog(false);
        replies.clear();
        hideKeyboard();
        ViewParent parent = root.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(root);
        WebView view = web;
        root = null;
        stage = null;
        web = null;
        blocked = null;
        editor = null;
        pageHost = "";
        pageUrl = "";
        pageTitle = "";
        pending = false;
        upgraded = "";
        held = false;
        unchecked = false;
        if (view != null) {
            view.stopLoading();
            view.loadUrl("about:blank");
        }
        Runnable gone = () -> {
            if (view != null) view.destroy();
        };
        if (keep) gone.run();
        else wipe(view, gone);
        closed();
    }

    private void closed() {
        host.evaluate("window.aeroApp&&window.aeroApp.onBrowserClosed&&window.aeroApp.onBrowserClosed()");
    }

    /** Cookies, storage, cache and history of every page the browser showed. `done` runs afterwards in any case. */
    private void wipe(WebView view, Runnable done) {
        if (view != null) {
            view.clearCache(true);
            view.clearHistory();
            view.clearSslPreferences();
        }
        WebStorage storage = WebStorage.getInstance();
        CookieManager cookies = CookieManager.getInstance();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            Profile profile = ProfileStore.getInstance().getOrCreateProfile(PROFILE);
            // (older versions of the app kept them in the common box)
            storage.deleteAllData();
            cookies.removeAllCookies(null);
            storage = profile.getWebStorage();
            cookies = profile.getCookieManager();
        }
        storage.deleteAllData();
        final CookieManager jar = cookies;
        final WebStorage box = storage;
        // (a WebView that never answers must not leave the browser empty)
        final AtomicBoolean ended = new AtomicBoolean();
        Runnable once = () -> {
            if (ended.compareAndSet(false, true)) done.run();
        };
        main.postDelayed(once, WIPE_MS);
        Runnable empty = () -> {
            // (a page that was opened meanwhile leaves its own traces)
            if (web == null) Prefs.setBrowserUsed(host.app(), false);
            once.run();
        };
        jar.removeAllCookies(all -> {
            jar.flush();
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) WebStorageCompat.deleteBrowsingData(box, () -> main.post(empty));
            else main.post(empty);
        });
    }

    /** Back button: closes a dialog or the address field, goes back a page or closes the browser. False if it is not open. */
    boolean back() {
        if (root == null) return false;
        if (dialog != null) answerDialog(false);
        else if (editor != null) stopEditing();
        else if (blocked != null) leaveBlocked();
        else if (web != null && web.canGoBack()) web.goBack();
        else close();
        return true;
    }

    // ---------------------------------------------------------------- the WebView

    /** A new WebView with the wallet in the pages that may have it, and the guard in all of them. */
    @SuppressLint({"SetJavaScriptEnabled", "RequiresFeature"})
    private void start(Activity activity, String url) {
        String wallet = asset(activity, "web/inpage.js", inpage);
        String watch = asset(activity, "web/guard.js", guard);
        if (wallet == null || watch == null) {
            close();
            return;
        }
        inpage = wallet;
        guard = watch;
        replies.clear();
        unblock();
        if (web != null) {
            stage.removeView(web);
            web.stopLoading();
            web.destroy();
        }
        Prefs.setBrowserUsed(activity, true);
        web = new WebView(activity);
        ServiceWorkerController workers = ServiceWorkerController.getInstance();
        CookieManager cookies = CookieManager.getInstance();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            Profile profile = ProfileStore.getInstance().getOrCreateProfile(PROFILE);
            WebViewCompat.setProfile(web, PROFILE);
            workers = profile.getServiceWorkerController();
            cookies = profile.getCookieManager();
        }
        workers.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return filter(request.getUrl());
            }
        });
        workers.getServiceWorkerWebSettings().setAllowFileAccess(false);
        workers.getServiceWorkerWebSettings().setAllowContentAccess(false);
        web.setBackgroundColor(BACKGROUND);
        // the phone neither remembers nor fills in what is typed into a page
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // the pages of the DEXes do not start without it
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, false);
        Set<String> origins = new HashSet<>(ORIGINS);
        for (String name : allowed) origins.add("https://" + name);
        WebViewCompat.addWebMessageListener(web, "aeroGuard", EVERYWHERE, this::onGuard);
        WebViewCompat.addDocumentStartJavaScript(web, guard.replace("__GUARD_CONFIG__", guardConfig), EVERYWHERE);
        WebViewCompat.addWebMessageListener(web, "aeroWallet", origins, this::onMessage);
        WebViewCompat.addDocumentStartJavaScript(web, inpage, origins);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((link, agent, disposition, type, size) -> tell("Downloads lässt der Wallet-Browser nicht zu."));
        stage.addView(web, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.requestFocus();
        go(url);
    }

    /** Opens an address (https, checked by {@link Hosts#address}). */
    private void go(String url) {
        if (web == null) return;
        if (stopped(Uri.parse(url))) return;
        unblock();
        wanted = url;
        named(url);
        pending = true;
        show();
        web.loadUrl(url);
    }

    private void named(String url) {
        String name = Uri.parse(url).getHost();
        if (name == null) name = "";
        if (!pageHost.equals(name)) {
            stopped.set(0);
            pageTitle = "";
        }
        pageHost = name;
        pageUrl = url;
    }

    /**
     * This page is on the screen now. Only then its name is in the bar: a page that opens another one could else stand
     * under the other one's name until that one answers.
     */
    private void entered(String url) {
        named(url);
        pending = false;
        upgraded = "";
        show();
    }

    /** What the WebView really shows, when loading ended: a page that was asked for may never have come. */
    private void settle(WebView view) {
        if (view != web || blocked != null) return;
        String now = view.getUrl();
        if (now != null && now.startsWith("https://") && (pending || !now.equals(pageUrl))) entered(now);
    }

    /** What pages may load: nothing unencrypted, nothing from fraud pages, no trackers. Null: goes its way. Any thread. */
    private WebResourceResponse filter(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        if ("data".equals(scheme) || "blob".equals(scheme) || "about".equals(scheme)) return null;
        if ("https".equals(scheme) && !isFraud(url) && !Hosts.tracker(url.getHost(), pageHost)) return null;
        stopped.incrementAndGet();
        return nothing();
    }

    private static WebResourceResponse nothing() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!request.isForMainFrame()) return filter(url);
            wanted = url.toString();
            // (redirects and forms do not ask shouldOverrideUrlLoading first)
            if (isFraud(url) || isUnchecked(url)) {
                view.post(() -> {
                    if (web == view) stopped(url);
                });
                return nothing();
            }
            return "https".equals(url.getScheme()) ? null : nothing();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
            if (!request.isForMainFrame()) return !("https".equals(scheme) || "about".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme));
            if ("https".equals(scheme)) {
                wanted = url.toString();
                return stopped(url);
            }
            if ("http".equals(scheme)) {
                String safe = Hosts.address(url.toString());
                if (safe == null) return true;
                long now = SystemClock.elapsedRealtime();
                if (safe.equals(upgraded) && now - upgradedAt < UPGRADE_MS) {
                    named(safe);
                    block("Keine sichere Verbindung", pageHost + " gibt es nur unverschlüsselt. Jeder im selben Netz könnte mitlesen und die "
                            + "Seite verändern, deshalb öffnet der Wallet-Browser sie nicht.");
                    return true;
                }
                upgraded = safe;
                upgradedAt = now;
                go(safe);
                return true;
            }
            // links for wallets come to this one; pages do not start other apps
            if ("wc".equals(scheme)) {
                tell(hasWallet(Uri.parse(pageUrl)) ? "Hier geht es direkt: Wähle auf der Seite „Conan Money“ statt WalletConnect."
                        : "Hier geht es direkt: Tippe unten auf „Wallet erlauben“ und wähle auf der Seite dann „Conan Money“.");
            } else if ("ethereum".equals(scheme) || "solana".equals(scheme)) {
                close();
                host.openLink(url.toString());
            } else tell("Die Seite wollte eine andere App öffnen. Das lässt der Wallet-Browser nicht zu.");
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (view != web || url == null || url.startsWith("about:")) return;
            wanted = url;
            stopped(Uri.parse(url));
        }

        /** The page is there, or it changed its address without loading (all the DEXes do). */
        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
            if (view != web || blocked != null || url == null || url.startsWith("about:")) return;
            if (!stopped(Uri.parse(url))) entered(url);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            settle(view);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            // of a picture or script: it stays away, the page is not to blame
            if (view != web || !(error.getUrl().equals(pageUrl) || error.getUrl().equals(wanted))) return;
            Uri page = Uri.parse(error.getUrl());
            pageHost = page.getHost() == null ? "" : page.getHost();
            pageUrl = error.getUrl();
            block("Keine sichere Verbindung", "Das Zertifikat von " + pageHost + " stimmt nicht. Jemand könnte mitlesen oder dir "
                    + "eine falsche Seite zeigen, deshalb öffnet der Wallet-Browser sie nicht. In einem offenen WLAN hilft oft mobiles Netz.");
        }

        /** A page that does not answer: said in the browser's own words, with a way on. */
        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (view != web || !request.isForMainFrame() || blocked != null) return;
            Uri page = request.getUrl();
            pageHost = page.getHost() == null ? "" : page.getHost();
            pageUrl = page.toString();
            block("Seite nicht erreichbar", Hosts.whyNot(error.getErrorCode(), pageHost));
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.w(EngineHost.TAG, "Browser: WebView-Prozess beendet");
            if (view == web) {
                web = null;
                ViewParent parent = view.getParent();
                if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
                view.destroy();
                close();
            } else {
                view.destroy();
            }
            return true;
        }
    }

    /** Camera, microphone and the like are refused by the WebView itself when nobody answers for them. */
    private final class Chrome extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int value) {
            if (progress == null) return;
            progress.setProgress(value);
            progress.setVisibility(value >= 100 ? View.INVISIBLE : View.VISIBLE);
            if (value >= 100) settle(view);
        }

        @Override
        public void onReceivedTitle(WebView view, String title) {
            if (view == web && title != null) pageTitle = title;
        }

        /** A question of the page with a field for the answer: the guard cannot see what is typed there. */
        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String value, JsPromptResult result) {
            result.cancel();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> answer, FileChooserParams params) {
            answer.onReceiveValue(null);
            tell("Dateien gibt der Wallet-Browser nicht heraus.");
            return true;
        }
    }

    // ---------------------------------------------------------------- blocked pages

    private void block(Uri url) {
        if (blocked != null && url.toString().equals(pageUrl)) return;
        host.browserEvent("blocked", url.toString(), "");
        pageHost = url.getHost() == null ? "" : url.getHost();
        pageUrl = url.toString();
        pageTitle = "";
        block("Betrugsseite gesperrt", url.getHost() + " steht auf der Liste bekannter Betrugsseiten. Solche Seiten sehen echt aus und "
                + "leeren deine Wallet, sobald du etwas bestätigst. Der Wallet-Browser öffnet sie nicht.");
    }

    private void block(String title, String text) {
        Activity activity = host.activity();
        if (activity == null || stage == null) return;
        unblock();
        pending = false;
        // a page that is blocked while it runs asks for nothing any more
        answerDialog(false);
        replies.clear();
        if (web != null) {
            web.stopLoading();
            web.setVisibility(View.INVISIBLE);
        }
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(0xFF1C0D12);
        box.setClickable(true);
        int pad = dp(activity, 28);
        box.setPadding(pad, pad, pad, pad);
        ImageView sign = new ImageView(activity);
        sign.setImageResource(R.drawable.ic_browser_shield);
        sign.setImageTintList(ColorStateList.valueOf(BAD));
        sign.setContentDescription(null);
        box.addView(sign, new LinearLayout.LayoutParams(dp(activity, 64), dp(activity, 64)));
        box.addView(words(activity, title, 22, TEXT, true));
        box.addView(words(activity, text, 15, 0xFFE3C3C8, false));
        Button leave = textButton(activity, "Zurück", ACCENT);
        leave.setOnClickListener(v -> leaveBlocked());
        boolean waits = title.startsWith("Noch nicht");
        silent = title.startsWith("Seite nicht");
        if (waits || silent) {
            sign.setImageTintList(ColorStateList.valueOf(WARNING));
            box.setBackgroundColor(BACKGROUND);
        }
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        at.topMargin = dp(activity, 20);
        box.addView(leave, at);
        if (waits) {
            Button anyway = textButton(activity, "Ohne Prüfung öffnen", FIELD);
            anyway.setOnClickListener(v -> {
                unchecked = true;
                go(pageUrl);
            });
            LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            below.topMargin = dp(activity, 10);
            box.addView(anyway, below);
        }
        blocked = box;
        stage.addView(box, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        show();
    }

    private void unblock() {
        if (blocked != null && stage != null) stage.removeView(blocked);
        blocked = null;
        held = false;
        silent = false;
        if (web != null) web.setVisibility(View.VISIBLE);
    }

    private void leaveBlocked() {
        unblock();
        // the page before, if there is one that is not the blocked one
        String before = web == null ? null : web.getUrl();
        if (before != null && before.startsWith("https://") && !isFraud(Uri.parse(before)) && !before.equals(pageUrl)) entered(before);
        else if (web != null && web.canGoBack()) web.goBack();
        else home();
    }

    /** The lists are here now, or new: the page on the screen may be on them. */
    private void listArrived() {
        if (root != null && held && FraudList.count() > 0) {
            go(pageUrl);
            return;
        }
        if (root != null && !pageUrl.isEmpty() && blocked == null && isFraud(Uri.parse(pageUrl))) block(Uri.parse(pageUrl));
    }

    // ---------------------------------------------------------------- bars

    private void build(Activity activity) {
        root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);
        root.setClickable(true); // nothing reaches the app page below

        LinearLayout bar = bar(activity);
        bar.addView(iconButton(activity, R.drawable.ic_browser_close, "Browser schließen", v -> close()));
        pill = new LinearLayout(activity);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setBackground(round(activity, FIELD, 20));
        pill.setPadding(dp(activity, 6), 0, dp(activity, 12), 0);
        shield = new ImageView(activity);
        shield.setImageResource(R.drawable.ic_browser_shield);
        shield.setPadding(dp(activity, 6), dp(activity, 6), dp(activity, 6), dp(activity, 6));
        shield.setContentDescription("Schutz dieser Seite");
        shield.setOnClickListener(v -> protection());
        pill.addView(shield, new LinearLayout.LayoutParams(dp(activity, 34), dp(activity, 34)));
        LinearLayout names = new LinearLayout(activity);
        names.setOrientation(LinearLayout.VERTICAL);
        address = words(activity, "", 14, TEXT, true);
        address.setSingleLine(true);
        // the end of a name says whose page it is: "aero.xyz.evil.org" is evil.org
        address.setEllipsize(android.text.TextUtils.TruncateAt.START);
        address.setPadding(0, 0, 0, 0);
        address.setGravity(Gravity.START);
        state = words(activity, "", 11, MUTED, false);
        state.setSingleLine(true);
        state.setPadding(0, 0, 0, 0);
        state.setGravity(Gravity.START);
        names.addView(address);
        names.addView(state);
        names.setOnClickListener(v -> edit());
        names.setContentDescription("Adresse eingeben");
        pill.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams fill = new LinearLayout.LayoutParams(0, dp(activity, 40), 1f);
        bar.addView(pill, fill);
        bar.addView(iconButton(activity, R.drawable.ic_browser_reload, "Neu laden", v -> {
            if (web != null && !pageUrl.isEmpty()) go(pageUrl);
        }));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 56)));

        progress = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(ACCENT));
        root.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 3)));

        stage = new FrameLayout(activity);
        root.addView(stage, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // a page without the wallet says so, and how it gets it
        offer = bar(activity);
        offer.setPadding(dp(activity, 16), 0, dp(activity, 8), 0);
        TextView words = words(activity, "Ohne Wallet: Die Seite sieht dein Konto nicht.", 13, MUTED, false);
        words.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        offer.addView(words, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        Button allow = textButton(activity, "Wallet erlauben", FIELD);
        allow.setOnClickListener(v -> host.browserEvent("allow", pageUrl, pageTitle));
        offer.addView(allow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(activity, 40)));
        offer.setVisibility(View.GONE);
        root.addView(offer, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 50)));

        LinearLayout foot = bar(activity);
        back = iconButton(activity, R.drawable.ic_browser_back, "Zurück", v -> {
            if (web != null && web.canGoBack()) web.goBack();
        });
        forward = iconButton(activity, R.drawable.ic_browser_forward, "Vor", v -> {
            if (web != null && web.canGoForward()) web.goForward();
        });
        star = iconButton(activity, R.drawable.ic_browser_star, "Merken", v -> host.browserEvent("star", pageUrl, pageTitle));
        ImageButton[] buttons = {back, forward, iconButton(activity, R.drawable.ic_browser_home, "Startseite", v -> home()), star,
                iconButton(activity, R.drawable.ic_browser_more, "Mehr", v -> menu())};
        for (ImageButton button : buttons) foot.addView(button, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        root.addView(foot, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 50)));
    }

    /** The bars say what is on the screen. */
    private void show() {
        if (root == null) return;
        boolean good = !pending && !pageUrl.isEmpty() && hasWallet(Uri.parse(pageUrl));
        address.setText(pageHost.startsWith("www.") ? pageHost.substring(4) : pageHost);
        boolean open = !good && FraudList.count() == 0;
        state.setText(held ? "wartet auf die Betrugsliste" : silent ? "nicht erreichbar" : blocked != null ? "gesperrt" : pending ? "lädt …" : good ? "Wallet: " + (account.isEmpty() ? "verbunden" : account) : open ? "ohne Wallet, nicht geprüft" : "ohne Wallet");
        state.setTextColor(held || silent || (open && !pending && blocked == null) ? WARNING : blocked != null ? BAD : good ? GOOD : MUTED);
        shield.setImageTintList(ColorStateList.valueOf(held || silent ? WARNING : blocked != null ? BAD : good ? GOOD : MUTED));
        offer.setVisibility(good || pending || blocked != null || pageUrl.isEmpty() ? View.GONE : View.VISIBLE);
        boolean starred = stars.contains(pageUrl);
        star.setImageResource(starred ? R.drawable.ic_browser_star_on : R.drawable.ic_browser_star);
        star.setImageTintList(ColorStateList.valueOf(starred ? WARNING : MUTED));
        back.setImageTintList(ColorStateList.valueOf(web != null && web.canGoBack() ? TEXT : 0xFF4A5162));
        forward.setImageTintList(ColorStateList.valueOf(web != null && web.canGoForward() ? TEXT : 0xFF4A5162));
    }

    /** The address becomes a field to type in. */
    private void edit() {
        Activity activity = host.activity();
        if (activity == null || editor != null) return;
        EditText field = new EditText(activity);
        field.setText(pageUrl);
        field.setSingleLine(true);
        field.setTextColor(TEXT);
        field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        field.setBackground(round(activity, FIELD, 20));
        field.setPadding(dp(activity, 14), 0, dp(activity, 14), 0);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setHint("Adresse, z. B. aero.xyz");
        field.setHintTextColor(MUTED);
        field.setSelectAllOnFocus(true);
        field.setOnEditorActionListener((view, action, event) -> {
            typed(field.getText().toString());
            return true;
        });
        editor = field;
        ViewGroup bar = (ViewGroup) pill.getParent();
        int at = bar.indexOfChild(pill);
        pill.setVisibility(View.GONE);
        bar.addView(field, at, pill.getLayoutParams());
        field.requestFocus();
        InputMethodManager keyboard = activity.getSystemService(InputMethodManager.class);
        field.post(() -> keyboard.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT));
    }

    private void stopEditing() {
        hideKeyboard();
        if (editor != null && editor.getParent() instanceof ViewGroup) ((ViewGroup) editor.getParent()).removeView(editor);
        editor = null;
        if (pill != null) pill.setVisibility(View.VISIBLE);
    }

    private void hideKeyboard() {
        if (editor == null) return;
        InputMethodManager keyboard = editor.getContext().getSystemService(InputMethodManager.class);
        keyboard.hideSoftInputFromWindow(editor.getWindowToken(), 0);
    }

    private void typed(String text) {
        String url = Hosts.address(text);
        if (url != null) {
            stopEditing();
            go(url);
        } else if (text.trim().matches("(?is)(wc|ethereum|solana):.*")) {
            close();
            host.openLink(text.trim());
        } else {
            tell("Bitte die genaue Adresse eingeben, z. B. aero.xyz. Eine Suche gibt es hier mit Absicht nicht: Gefälschte Seiten kaufen sich dort die ersten Plätze.");
        }
    }

    /** Back to the app's page with the sites and the stars; the browser closes. */
    private void home() {
        close();
        host.browserEvent("home", "", "");
    }

    private void menu() {
        Activity activity = host.activity();
        if (activity == null) return;
        String[] names = {"Schutz dieser Seite", "Adresse kopieren", "Im Browser des Handys öffnen (ohne Schutz)", "Alles löschen und neu laden"};
        side = new AlertDialog.Builder(activity, DIALOG)
                .setItems(names, (chosen, which) -> {
                    if (which == 0) protection();
                    else if (which == 1) copy(activity, pageUrl);
                    else if (which == 2) openOutside(activity, Uri.parse(pageUrl));
                    else wipe(web, () -> {
                        if (web != null) web.reload();
                        tell("Cookies, Speicher und Verlauf sind gelöscht.");
                    });
                })
                .show();
    }

    /** What protects the page on the screen, in words; the wallet can be taken from a page here. */
    private void protection() {
        Activity activity = host.activity();
        if (activity == null || pageUrl.isEmpty()) return;
        Uri page = Uri.parse(pageUrl);
        boolean known = isWalletSite(page);
        boolean good = hasWallet(page);
        StringBuilder text = new StringBuilder();
        SslCertificate paper = web == null || blocked != null ? null : web.getCertificate();
        if (silent) text.append("Nicht erreichbar: Die Seite hat nicht geantwortet.\n\n");
        else if (blocked != null) text.append("Gesperrt: Diese Seite öffnet der Browser nicht.\n\n");
        else if (paper != null) text.append("Verbindung: verschlüsselt. Zertifikat für ").append(paper.getIssuedTo().getCName())
                .append(", geprüft von ").append(paper.getIssuedBy().getOName()).append(".\n\n");
        int count = FraudList.count();
        long at = FraudList.updatedAt();
        if (count == 0) text.append("Betrugsliste: wird geladen, diese Seite ist noch nicht geprüft.\n\n");
        else text.append(isFraud(page) ? "Betrugsliste: Die Seite steht darauf!" : "Betrugsliste: Die Seite steht nicht darauf.").append(" Verglichen auf dem Handy mit ")
                .append(String.format(Locale.GERMANY, "%,d", count)).append(" bekannten Betrugsseiten")
                .append(at > 0 ? " (Stand " + DateFormat.getDateFormat(activity).format(new Date(at)) + ")" : "").append(". Das ist keine Garantie: Neue Fälschungen fehlen noch.\n\n");
        text.append("Gesperrt auf dieser Seite: ").append(stopped.get()).append(" Tracker und unsichere Inhalte. Kamera, Mikrofon, Standort, Downloads und andere Apps sind für Seiten zu.\n\n");
        text.append(good ? "Wallet: Die Seite sieht " + (account.isEmpty() ? "dein Konto" : account) + " und darf dich fragen. Bestätigen musst du alles selbst." : "Wallet: Die Seite sieht dein Konto nicht.").append("\n\n");
        text.append(keep ? "Beim Schließen bleiben Cookies und Speicher der Seiten auf dem Handy (so hast du es eingestellt)." : "Beim Schließen löscht der Browser alles: Cookies, Speicher und Verlauf.");
        AlertDialog.Builder box = new AlertDialog.Builder(activity, DIALOG)
                .setTitle(pageHost)
                .setMessage(text.toString())
                .setPositiveButton("Schließen", null);
        if (blocked == null && !known) box.setNeutralButton(good ? "Wallet entziehen" : "Wallet erlauben", (d, which) -> host.browserEvent(good ? "forbid" : "allow", pageUrl, pageTitle));
        side = box.show();
    }

    // ---------------------------------------------------------------- the guard for phrase and keys

    /** The guard in a page stopped a seed phrase or a key. */
    private void onGuard(WebView view, WebMessageCompat message, Uri origin, boolean mainFrame, JavaScriptReplyProxy reply) {
        Activity activity = host.activity();
        String data = message.getData();
        if (activity == null || data == null || view != web || warning) return;
        boolean key;
        try {
            key = "key".equals(new JSONObject(data).optString("kind"));
        } catch (JSONException e) {
            return;
        }
        warning = true;
        host.browserEvent("secret", pageUrl, key ? "key" : "phrase");
        AlertDialog.Builder box = new AlertDialog.Builder(activity, DIALOG)
                .setTitle(key ? "Stopp: Das war dein privater Schlüssel" : "Stopp: Das sieht nach deiner Seed-Phrase aus")
                .setMessage((key ? "Er" : "Sie") + " ist nicht auf der Seite angekommen, die Eingabe ist gelöscht.\n\nKeine echte Seite braucht "
                        + (key ? "deinen Schlüssel" : "deine Wörter") + ", auch nicht zum „Verbinden“, „Bestätigen“ oder „Wiederherstellen“. Wer danach fragt, will dein Geld.")
                .setPositiveButton("Seite verlassen", (d, which) -> home())
                .setNegativeButton("Hier bleiben", null)
                .setOnDismissListener(d -> warning = false);
        if (!key) box.setNeutralButton("Das war keine Seed-Phrase", (d, which) -> post(reply, "quiet:" + guardWord));
        box.show();
    }

    // ---------------------------------------------------------------- wallet requests

    private void onMessage(WebView view, WebMessageCompat message, Uri origin, boolean mainFrame, JavaScriptReplyProxy reply) {
        String data = message.getData();
        if (data == null || view != web) return;
        if (!mainFrame || blocked != null || !hasWallet(origin)) {
            post(reply, error(data, 4100, "Diese Seite darf die Wallet nicht benutzen."));
            return;
        }
        int id = nextRequest++;
        replies.put(id, reply);
        host.walletRequest(id, origin.toString(), data, error(data, 4900, "Die App ist noch nicht bereit. Versuch es gleich noch mal."));
    }

    /** Answer of the app page to request `id`. */
    void respond(int id, String answer) {
        JavaScriptReplyProxy reply = replies.remove(id);
        if (reply != null && web != null) post(reply, answer);
    }

    /** The reply channel exists only where the browser is offered at all (see {@link #supported()}). */
    private static void post(JavaScriptReplyProxy reply, String message) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) reply.postMessage(message);
    }

    /** Asks the user about a transaction or signature; the page cannot draw over this dialog. */
    void confirm(Activity activity, int id, String json) {
        // (behind the lock screen nobody can answer: the dialog would stand over it)
        if (activity == null || root == null || AppLock.needed(activity)) {
            host.confirmAnswer(id, false);
            return;
        }
        answerDialog(false);
        String title;
        String action;
        String warning;
        JSONArray lines;
        try {
            JSONObject request = new JSONObject(json);
            title = request.optString("title", "Bestätigen?");
            action = request.optString("action", "OK");
            warning = request.optString("warning", "");
            lines = request.optJSONArray("lines");
        } catch (JSONException e) {
            host.confirmAnswer(id, false);
            return;
        }
        LinearLayout content = new LinearLayout(activity);
        content.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(activity, 20);
        content.setPadding(pad, dp(activity, 8), pad, dp(activity, 4));
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                TextView line = new TextView(activity);
                line.setText(lines.optString(i));
                line.setTextColor(i == 0 ? TEXT : MUTED);
                line.setTextSize(TypedValue.COMPLEX_UNIT_SP, i == 0 ? 16 : 14);
                if (i == 0) line.setTypeface(Typeface.DEFAULT_BOLD);
                line.setTextIsSelectable(true);
                line.setPadding(0, dp(activity, 3), 0, dp(activity, 3));
                content.addView(line);
            }
        }
        if (!warning.isEmpty()) {
            TextView line = new TextView(activity);
            line.setText(activity.getString(R.string.browser_warning, warning));
            line.setTextColor(WARNING);
            line.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            line.setPadding(0, dp(activity, 10), 0, 0);
            content.addView(line);
        }
        ScrollView scroll = new ScrollView(activity);
        scroll.addView(content);
        final String heading = title;
        dialogId = id;
        dialog = new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(title)
                .setView(scroll)
                .setPositiveButton(action, (d, which) -> {
                    // the app lock confirms transactions and signatures with fingerprint or PIN as well
                    if (AppLock.confirmTransactions(activity)) {
                        AppLock.authenticate(activity, heading, ok -> finishDialog(id, ok));
                    } else {
                        finishDialog(id, true);
                    }
                })
                .setNegativeButton("Ablehnen", (d, which) -> finishDialog(id, false))
                .setOnCancelListener(d -> finishDialog(id, false))
                .create();
        dialog.show();
        if (Build.VERSION.SDK_INT >= 31 && dialog.getWindow() != null) dialog.getWindow().setHideOverlayWindows(true);
        final Button yes = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        yes.setFilterTouchesWhenObscured(true);
        yes.setEnabled(false);
        main.postDelayed(() -> yes.setEnabled(true), CALM_MS);
    }

    private void finishDialog(int id, boolean approved) {
        if (dialog == null || dialogId != id) return;
        dialog = null;
        host.confirmAnswer(id, approved);
    }

    /** The app is locked now: open questions are answered with no, and the browser's own windows close. */
    void onLocked() {
        answerDialog(false);
        AlertDialog open = side;
        side = null;
        if (open != null) open.dismiss();
        if (editor != null) stopEditing();
    }

    private void answerDialog(boolean approved) {
        AlertDialog open = dialog;
        if (open == null) return;
        int id = dialogId;
        dialog = null;
        open.dismiss();
        host.confirmAnswer(id, approved);
    }

    // ---------------------------------------------------------------- helpers

    private static String asset(Activity activity, String name, String known) {
        if (known != null) return known;
        try (InputStream in = activity.getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            Log.e(EngineHost.TAG, name + " fehlt", e);
            return null;
        }
    }

    private static String error(String request, int code, String message) {
        JSONObject answer = new JSONObject();
        try {
            answer.put("id", new JSONObject(request).opt("id"));
            answer.put("error", new JSONObject().put("code", code).put("message", message));
        } catch (JSONException e) {
            return "{}";
        }
        return answer.toString();
    }

    private void openOutside(Activity activity, Uri url) {
        if (!"https".equals(url.getScheme())) return;
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException e) {
            tell("Kein Browser zum Öffnen des Links gefunden.");
        }
    }

    private void copy(Activity activity, String text) {
        activity.getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("Adresse", text));
        tell("Adresse kopiert.");
    }

    private void tell(String text) {
        Activity activity = host.activity();
        if (activity != null) Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }

    private static LinearLayout bar(Activity activity) {
        LinearLayout bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(BAR);
        bar.setPadding(dp(activity, 4), 0, dp(activity, 4), 0);
        return bar;
    }

    private static ImageButton iconButton(Activity activity, int icon, String description, View.OnClickListener action) {
        ImageButton button = new ImageButton(activity);
        button.setImageResource(icon);
        button.setImageTintList(ColorStateList.valueOf(TEXT));
        button.setContentDescription(description);
        button.setMinimumWidth(dp(activity, 48));
        button.setMinimumHeight(dp(activity, 48));
        TypedValue ripple = new TypedValue();
        activity.getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, ripple, true);
        button.setBackgroundResource(ripple.resourceId);
        button.setOnClickListener(action);
        return button;
    }

    private static Button textButton(Activity activity, String text, int color) {
        Button button = new Button(activity, null, android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(TEXT);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setBackground(round(activity, color, 20));
        button.setPadding(dp(activity, 18), 0, dp(activity, 18), 0);
        return button;
    }

    private static TextView words(Activity activity, String text, int size, int color, boolean bold) {
        TextView view = new TextView(activity);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        view.setPadding(0, dp(activity, 6), 0, dp(activity, 6));
        return view;
    }

    private static GradientDrawable round(Context context, int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(context, radius));
        return shape;
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}

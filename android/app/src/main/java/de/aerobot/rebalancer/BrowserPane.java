package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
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
import android.webkit.WebBackForwardList;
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
import androidx.webkit.UserAgentMetadata;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebSettingsCompat;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The wallet browser: over the app's page, each of its tabs in a WebView of its own ({@link BrowserTab}). The app puts an EIP-1193 wallet into the DEX pages
 * and the pages the user let in ({@link #ORIGINS}, {@link #allowed}); every other page can be looked at, but has no
 * wallet. Requests go to the app page (src/app/browser-wallet.ts), which asks the user here before it signs.
 *
 * <p>What makes it safe: https only and no certificate errors; known fraud pages do not open (compared on the phone,
 * {@link FraudList}); trackers, downloads, camera, microphone, location, other apps and pop-ups are closed to pages; a
 * seed phrase or key does not get into a page (src/inpage/guard.ts); and nothing stays: cookies, storage, cache and
 * history go when it closes. It can stand behind the app meanwhile ({@link #hide}):
 * the pages stay, and what they want to ask waits until they are looked at again. Main thread only, except where noted.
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
                    "https://www.orca.so", "https://orca.so", "https://www.byreal.io", "https://byreal.io",
                    "https://raydium.io", "https://jup.ag", "https://www.jup.ag", "https://defillama.com",
                    "https://swap.defillama.com")));
    private static final Set<String> EVERYWHERE = Collections.singleton("*");
    /** The browser's own box for what pages keep (cookies, storage), apart from the app's page. */
    private static final String PROFILE = "wallet-browser";
    private static final int DIALOG = android.R.style.Theme_DeviceDefault_Dialog_Alert;
    private static final long WIPE_MS = 2_500L;
    /** A page that sends back to http so soon after it was opened with https has no https. */
    private static final long UPGRADE_MS = 8_000L;
    /** So long "yes" cannot be tapped: a dialog that comes up under the finger is not answered by accident. */
    private static final long CALM_MS = 700L;
    /** Pages that run at the same time; older ones sleep (address and history stay) and load again when they are looked at. */
    private static final int AWAKE = 4;
    /** More tabs than this: the one looked at longest ago goes. */
    private static final int TABS = 20;
    /** The browser stands behind the app for this long: its pages sleep, they would only cost battery. */
    private static final long REST_MS = 10 * 60_000L;
    /** A link that opens a new window says where it leads within this time. */
    private static final long WINDOW_MS = 20_000L;
    /** A page that ends again so soon after it was loaded is not loaded a third time by itself. */
    private static final long CRASH_MS = 15_000L;
    private static final int ZOOM_MIN = 70;
    private static final int ZOOM_MAX = 200;
    /** Keeps a page as wide as on a computer: phones are told their own width by nearly every page. */
    private static final String WIDE = "(function(){if(window!==window.top)return;var w='width=1100';function s(){var m=document.querySelector('meta[name=\"viewport\"]');"
            + "if(m&&m.getAttribute('content')!==w)m.setAttribute('content',w)}"
            + "new MutationObserver(s).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['content']});s()})()";

    private final EngineHost host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private LinearLayout root;
    private FrameLayout stage;
    private LinearLayout pill;
    private ImageView shield;
    private TextView address;
    private TextView state;
    private EditText editor;
    private LinearLayout offer;
    private ImageButton star;
    private ImageButton back;
    private ImageButton forward;
    private TextView count;
    private ProgressBar progress;
    /** "Auf der Seite suchen": the bar with the field, while it is open. */
    private LinearLayout finder;
    private EditText wish;
    private TextView hits;
    /** The list of the tabs, while it is open. */
    private View overview;
    /** The arrow that comes down with the finger when a page is pulled. */
    private ImageView pulled;

    /** (Read by the threads that load parts of pages.) */
    private final List<BrowserTab> tabs = new CopyOnWriteArrayList<>();
    /** The tab on the screen, or the one that comes back when the browser does. Null only while the browser is closed or starts. */
    private BrowserTab active;
    private int nextTab = 1;
    /** The browser stands behind the app: its pages are kept, a bar in the app brings it back. */
    private boolean hidden;
    private final Runnable rest = this::rest;

    /** A request of a page to the wallet, until it is answered. */
    private static final class Reply {
        final BrowserTab tab;
        final JavaScriptReplyProxy proxy;

        Reply(BrowserTab tab, JavaScriptReplyProxy proxy) {
            this.tab = tab;
            this.proxy = proxy;
        }
    }

    private final Map<Integer, Reply> replies = new HashMap<>();
    private int nextRequest = 1;
    private int opening;
    private AlertDialog dialog;
    /** The menu or the words about the protection of a page, while they are open. */
    private AlertDialog side;
    private int dialogId;
    /** A question that was ready when the browser stood behind the app already: asked when it is back. */
    private String heldQuestion;
    private int heldId;
    private boolean warning;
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
    /** The user opened pages without the list of fraud pages. */
    private boolean unchecked;

    BrowserPane(EngineHost host) {
        this.host = host;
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
                || host.equals("www.byreal.io") || host.equals("byreal.io")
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
    private boolean stopped(BrowserTab tab, Uri url) {
        if (isFraud(url)) {
            block(tab, url);
            return true;
        }
        if (!isUnchecked(url)) return false;
        // (also when the page is loaded again: the network may be back)
        Activity activity = host.activity();
        if (activity != null) FraudList.prepare(activity, null);
        named(tab, url.toString());
        block(tab, Block.WAITS, "Noch nicht geprüft", "Die Liste der bekannten Betrugsseiten ist noch nicht auf dem Handy. Sobald sie da ist, geht es von selbst weiter. "
                + "Dafür braucht die App kurz Internet.");
        return true;
    }

    // ---------------------------------------------------------------- opening, going behind the app, closing

    /**
     * `config`: { url, here, renew, hosts, stars, guard: { salt, keys, word }, account, keep } (src/app/browser-ui.ts).
     * Without `url` the browser that stands behind the app comes back. A page opens in a tab of its own, with `here` in
     * the one that was on the screen; one that is open already comes to the front.
     */
    void open(Activity activity, ViewGroup parent, String config) {
        String url;
        boolean here;
        boolean changed;
        boolean back;
        try {
            JSONObject json = new JSONObject(config);
            back = json.optString("url").isEmpty();
            url = Hosts.address(json.optString("url"));
            here = json.optBoolean("here");
            changed = settings(json);
        } catch (JSONException e) {
            Log.w(EngineHost.TAG, "Browser: Auftrag nicht lesbar", e);
            return;
        }
        if (back ? root == null : url == null) {
            // (nothing to come back to: the app must not wait for a browser that is not there)
            closed();
            return;
        }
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
            Layers.mark(root, Layers.BROWSER);
            Layers.sort(parent);
            // what a browser that was killed left behind goes before the first page; after a proper closing nothing is there
            if (keep || !Prefs.browserUsed(activity)) openTab(null, url);
            else {
                // (closed and opened again meanwhile: only the last one starts)
                int mine = ++opening;
                wipe(null, () -> {
                    if (root != null && tabs.isEmpty() && mine == opening) openTab(null, url);
                });
            }
            return;
        }
        if (changed) renew();
        hidden = false;
        main.removeCallbacks(rest);
        root.setVisibility(View.VISIBLE);
        if (root.getParent() instanceof ViewGroup) Layers.sort((ViewGroup) root.getParent());
        // (its first page waits for the old traces to go: then that one opens)
        if (active == null) {
            if (url != null) {
                int mine = ++opening;
                wipe(null, () -> {
                    if (root != null && tabs.isEmpty() && mine == opening) openTab(null, url);
                });
            }
            return;
        }
        if (url == null) select(active);
        else if (here) {
            select(active);
            go(active, url);
        } else {
            BrowserTab open = null;
            for (BrowserTab tab : tabs) if (tab.url.equals(url)) open = tab;
            if (open != null) select(open);
            else openTab(null, url);
        }
        askHeld();
    }

    /** The app changed what is let in or starred while the browser is open. */
    void update(String config) {
        boolean changed;
        try {
            changed = settings(new JSONObject(config));
        } catch (JSONException e) {
            return;
        }
        if (root == null) return;
        if (changed) renew();
        show();
    }

    /** True if the pages with the wallet, the account they see or what the guard knows changed. */
    private boolean settings(JSONObject json) {
        Set<String> names = new HashSet<>();
        for (String name : strings(json.optJSONArray("hosts"))) {
            String clean = Hosts.clean(name);
            if (clean != null) names.add(clean);
        }
        boolean changed = !names.equals(allowed) || json.optBoolean("renew");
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

    /**
     * The wallet, its account and the guard are put into pages when their WebView is made: after a change every page needs
     * a new one. It loads again where it stood; those in the background when they are looked at.
     */
    private void renew() {
        for (BrowserTab tab : tabs) if (tab.web != null) sleep(tab);
        if (!hidden && active != null && active.blocked == null) wake(active);
    }

    /** Back to the app; the pages stay as they are. */
    void hide() {
        if (root == null || hidden) return;
        stopEditing();
        stopFinding();
        closeOverview();
        // (an open question belongs to what was on the screen: no)
        answerDialog(false);
        closeSide();
        hidden = true;
        root.setVisibility(View.GONE);
        if (root.getParent() instanceof ViewGroup) Layers.sort((ViewGroup) root.getParent());
        arrange();
        host.focusPage();
        main.removeCallbacks(rest);
        main.postDelayed(rest, REST_MS);
        publish();
        closed();
    }

    /** Closes the browser; open requests of the pages are not answered any more, and nothing of the pages stays. */
    void close() {
        if (root == null) return;
        answerDialog(false);
        dropHeld();
        closeSide();
        replies.clear();
        stopEditing();
        stopFinding();
        main.removeCallbacks(rest);
        ViewParent parent = root.getParent();
        if (parent instanceof ViewGroup) {
            ((ViewGroup) parent).removeView(root);
            Layers.sort((ViewGroup) parent);
        }
        // one of the views empties the common cache, the others can go at once
        WebView last = null;
        for (BrowserTab tab : tabs) {
            WebView view = tab.web;
            tab.web = null;
            if (view == null) continue;
            view.stopLoading();
            if (last == null) {
                last = view;
                view.loadUrl("about:blank");
            } else view.destroy();
        }
        tabs.clear();
        active = null;
        root = null;
        stage = null;
        overview = null;
        pulled = null;
        hidden = false;
        unchecked = false;
        final WebView view = last;
        Runnable gone = () -> {
            if (view != null) view.destroy();
        };
        if (keep) gone.run();
        else wipe(view, gone);
        publish();
        closed();
    }

    /** The app is on the screen again, without the browser over it. */
    private void closed() {
        host.evaluate("window.aeroApp&&window.aeroApp.onBrowserClosed&&window.aeroApp.onBrowserClosed()");
    }

    /** What the app's bar says about the browser behind it; null when there is none. */
    private void publish() {
        String text = null;
        if (root != null && active != null) {
            boolean asks = heldQuestion != null;
            for (BrowserTab tab : tabs) asks |= !tab.waiting.isEmpty();
            try {
                text = new JSONObject().put("tabs", tabs.size()).put("host", active.site()).put("title", active.title).put("asks", asks).toString();
            } catch (JSONException e) {
                Log.w(EngineHost.TAG, "Browser: Stand nicht lesbar", e);
            }
        }
        host.browserState(text, hidden);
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
            if (tabs.isEmpty()) Prefs.setBrowserUsed(host.app(), false);
            once.run();
        };
        jar.removeAllCookies(all -> {
            jar.flush();
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) WebStorageCompat.deleteBrowsingData(box, () -> main.post(empty));
            else main.post(empty);
        });
    }

    /**
     * Back button: closes a dialog, the address field, the search or the list of tabs, goes back a page, to the tab that
     * opened this one, or to the app (the pages stay). False if the browser is not on the screen.
     */
    boolean back() {
        if (root == null || hidden) return false;
        BrowserTab tab = active;
        if (dialog != null) answerDialog(false);
        else if (editor != null) stopEditing();
        else if (finder != null) stopFinding();
        else if (overview != null) closeOverview();
        else if (tab != null && tab.blocked != null) leaveBlocked(tab);
        else if (tab != null && tab.web != null && tab.web.canGoBack()) tab.web.goBack();
        else if (tab != null && tab.opener != null && tabs.contains(tab.opener)) closeTab(tab);
        else hide();
        return true;
    }

    /** The app is on the screen again: a page Android ended meanwhile (memory) loads again. */
    void onResume() {
        if (root != null && !hidden && active != null) wake(active);
    }

    // ---------------------------------------------------------------- tabs

    /** A new tab with this page, on the screen. */
    private void openTab(BrowserTab opener, String url) {
        BrowserTab tab = new BrowserTab(nextTab++);
        tab.opener = opener;
        tab.seen = SystemClock.elapsedRealtime();
        if (tabs.size() >= TABS) {
            BrowserTab oldest = null;
            for (BrowserTab one : tabs) if (one != opener && one != active && (oldest == null || one.seen < oldest.seen)) oldest = one;
            if (oldest != null) drop(oldest);
        }
        tabs.add(tab);
        named(tab, url);
        select(tab);
    }

    /** This tab is the one on the screen (or the one that comes back with the browser). */
    private void select(BrowserTab tab) {
        stopEditing();
        if (tab != active) stopFinding();
        closeOverview();
        active = tab;
        if (hidden) {
            publish();
            return;
        }
        tab.seen = SystemClock.elapsedRealtime();
        wake(tab);
        arrange();
        if (tab.web != null) tab.web.requestFocus();
        show();
        // what it wanted to ask while it was not on the screen
        List<Runnable> asked = new ArrayList<>(tab.waiting);
        tab.waiting.clear();
        for (Runnable question : asked) question.run();
        // only a few pages run at the same time
        for (;;) {
            int awake = 0;
            BrowserTab oldest = null;
            for (BrowserTab one : tabs) {
                if (one.web == null) continue;
                awake++;
                if (one != tab && !busy(one) && (oldest == null || one.seen < oldest.seen)) oldest = one;
            }
            if (awake <= AWAKE || oldest == null) break;
            sleep(oldest);
        }
        publish();
    }

    /** Only the tab on the screen is seen; pages that are not know it (and do less). */
    private void arrange() {
        for (BrowserTab tab : tabs) {
            boolean on = tab == active && !hidden;
            if (tab.web != null) {
                tab.web.setVisibility(!on ? View.GONE : tab.blocked == null ? View.VISIBLE : View.INVISIBLE);
                if (on) tab.web.onResume();
                else tab.web.onPause();
            }
            if (tab.blocked != null) tab.blocked.setVisibility(on ? View.VISIBLE : View.GONE);
        }
    }

    /** The page waits for an answer of the wallet: it must not be loaded again now. */
    private boolean busy(BrowserTab tab) {
        if (!tab.waiting.isEmpty()) return true;
        for (Reply reply : replies.values()) if (reply.tab == tab) return true;
        return false;
    }

    /** The page ends; its address and its history are kept. */
    private void sleep(BrowserTab tab) {
        WebView view = tab.web;
        if (view == null) return;
        Bundle memory = new Bundle();
        tab.memory = !tab.pending && view.saveState(memory) != null ? memory : null;
        end(tab);
    }

    private void end(BrowserTab tab) {
        WebView view = tab.web;
        tab.web = null;
        tab.wide = null;
        forget(tab);
        if (view == null) return;
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        view.stopLoading();
        view.destroy();
    }

    /** What the page asked and has not been answered: nobody waits for it any more. */
    private void forget(BrowserTab tab) {
        tab.waiting.clear();
        replies.values().removeIf(reply -> reply.tab == tab);
    }

    /** A sleeping page loads again, with its history. */
    private void wake(BrowserTab tab) {
        Activity activity = host.activity();
        if (tab.web != null || tab.blocked != null || activity == null || stage == null) return;
        if (!make(activity, tab)) return;
        Bundle memory = tab.memory;
        tab.memory = null;
        if (memory != null) {
            WebBackForwardList list = tab.web.restoreState(memory);
            if (list != null && list.getSize() > 0) {
                tab.pending = true;
                arrange();
                show();
                return;
            }
        }
        go(tab, tab.url);
        arrange();
    }

    /** The browser stood behind the app for a while: its pages stop working (they only cost battery there). */
    private void rest() {
        if (root == null || !hidden) return;
        boolean open = false;
        for (BrowserTab tab : tabs) {
            if (tab.web == null) continue;
            if (busy(tab)) open = true;
            else sleep(tab);
        }
        if (open) main.postDelayed(rest, REST_MS);
    }

    /** Closes a tab; the last one closes the browser. */
    private void closeTab(BrowserTab tab) {
        int at = tabs.indexOf(tab);
        if (at < 0) return;
        if (tabs.size() == 1) {
            close();
            return;
        }
        boolean listed = overview != null;
        BrowserTab next = tab.opener != null && tabs.contains(tab.opener) ? tab.opener : tabs.get(at > 0 ? at - 1 : 1);
        drop(tab);
        if (tab == active) select(next);
        else publish();
        show();
        if (listed) openOverview();
    }

    private void drop(BrowserTab tab) {
        tabs.remove(tab);
        end(tab);
        if (tab.blocked != null && stage != null) stage.removeView(tab.blocked);
        for (BrowserTab one : tabs) if (one.opener == tab) one.opener = tab.opener;
    }

    // ---------------------------------------------------------------- the WebView

    /** A new WebView for this tab with the wallet in the pages that may have it, and the guard in all of them. */
    @SuppressLint({"SetJavaScriptEnabled", "RequiresFeature"})
    private boolean make(Activity activity, BrowserTab tab) {
        String wallet = asset(activity, "web/inpage.js", inpage);
        String watch = asset(activity, "web/guard.js", guard);
        if (wallet == null || watch == null) {
            close();
            return false;
        }
        inpage = wallet;
        guard = watch;
        Prefs.setBrowserUsed(activity, true);
        PullWebView web = new PullWebView(activity, new Pull(tab));
        tab.web = web;
        tab.made = SystemClock.elapsedRealtime();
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
                return filter(null, request.getUrl());
            }
        });
        workers.getServiceWorkerWebSettings().setAllowFileAccess(false);
        workers.getServiceWorkerWebSettings().setAllowContentAccess(false);
        web.setBackgroundColor(Look.BACKGROUND);
        // the phone neither remembers nor fills in what is typed into a page
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // the pages of the DEXes do not start without it
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        // a link that wants a window of its own gets a tab (Chrome.onCreateWindow); a page alone opens none
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(textZoom(activity));
        if (tab.desktop) setDesktop(tab, true);
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, false);
        Set<String> origins = new HashSet<>(ORIGINS);
        for (String name : allowed) origins.add("https://" + name);
        tab.guardWord = guardWord;
        WebViewCompat.addWebMessageListener(web, "aeroGuard", EVERYWHERE, (view, message, origin, mainFrame, reply) -> onGuard(tab, message, reply));
        WebViewCompat.addDocumentStartJavaScript(web, guard.replace("__GUARD_CONFIG__", guardConfig), EVERYWHERE);
        WebViewCompat.addWebMessageListener(web, "aeroWallet", origins, (view, message, origin, mainFrame, reply) -> onMessage(tab, message, origin, mainFrame, reply));
        WebViewCompat.addDocumentStartJavaScript(web, inpage, origins);
        web.setWebViewClient(new Client(tab));
        web.setWebChromeClient(new Chrome(tab));
        web.setDownloadListener((link, agent, disposition, type, size) -> tell("Downloads lässt der Wallet-Browser nicht zu."));
        stage.addView(web, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.requestFocus();
        return true;
    }

    /** Opens an address (https, checked by {@link Hosts#address}). */
    private void go(BrowserTab tab, String url) {
        if (stopped(tab, Uri.parse(url))) return;
        unblock(tab);
        tab.wanted = url;
        named(tab, url);
        tab.memory = null;
        Activity activity = host.activity();
        if (tab.web == null && (activity == null || stage == null || !make(activity, tab))) return;
        tab.pending = true;
        arrange();
        show();
        tab.web.loadUrl(url);
    }

    private void named(BrowserTab tab, String url) {
        String name = Uri.parse(url).getHost();
        if (name == null) name = "";
        if (!tab.host.equals(name)) {
            tab.stopped.set(0);
            tab.title = "";
            tab.picture = null;
        }
        tab.host = name;
        tab.url = url;
    }

    /**
     * This page is on the screen now. Only then its name is in the bar: a page that opens another one could else stand
     * under the other one's name until that one answers.
     */
    private void entered(BrowserTab tab, String url) {
        named(tab, url);
        tab.pending = false;
        tab.upgraded = "";
        show();
        if (hidden && tab == active) publish();
    }

    /** What the WebView really shows, when loading ended: a page that was asked for may never have come. */
    private void settle(BrowserTab tab) {
        if (tab.web == null || tab.blocked != null) return;
        String now = tab.web.getUrl();
        if (now != null && now.startsWith("https://") && (tab.pending || !now.equals(tab.url))) entered(tab, now);
    }

    /**
     * What pages may load: nothing unencrypted, nothing from fraud pages, no trackers. Null: goes its way. Any thread.
     * `tab` is not known for what a service worker loads: then it is a tracker if it is one for every open page.
     */
    private WebResourceResponse filter(BrowserTab tab, Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        if ("data".equals(scheme) || "blob".equals(scheme) || "about".equals(scheme)) return null;
        if ("https".equals(scheme) && !isFraud(url)) {
            if (tab != null) {
                if (!Hosts.tracker(url.getHost(), tab.host)) return null;
            } else if (tabs.isEmpty()) {
                if (!Hosts.tracker(url.getHost(), "")) return null;
            } else {
                for (BrowserTab one : tabs) if (!Hosts.tracker(url.getHost(), one.host)) return null;
            }
        }
        BrowserTab counted = tab == null ? active : tab;
        if (counted != null) counted.stopped.incrementAndGet();
        return nothing();
    }

    private static WebResourceResponse nothing() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Links for wallets come to this one; pages do not start other apps. */
    private void otherLink(BrowserTab tab, String scheme, Uri url) {
        if ("wc".equals(scheme)) {
            tell(hasWallet(Uri.parse(tab.url)) ? "Hier geht es direkt: Wähle auf der Seite „Conan Money“ statt WalletConnect."
                    : "Hier geht es direkt: Tippe unten auf „Wallet erlauben“ und wähle auf der Seite dann „Conan Money“.");
        } else if ("ethereum".equals(scheme) || "solana".equals(scheme)) {
            // (a page that is not on the screen starts nothing in the app)
            if (tab != active || hidden) return;
            hide();
            host.openLink(url.toString());
        } else tell("Die Seite wollte eine andere App öffnen. Das lässt der Wallet-Browser nicht zu.");
    }

    private static String scheme(Uri url) {
        return url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
    }

    private final class Client extends WebViewClient {
        private final BrowserTab tab;

        Client(BrowserTab tab) {
            this.tab = tab;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!request.isForMainFrame()) return filter(tab, url);
            tab.wanted = url.toString();
            // (redirects and forms do not ask shouldOverrideUrlLoading first)
            if (isFraud(url) || isUnchecked(url)) {
                main.post(() -> {
                    if (tab.web == view) stopped(tab, url);
                });
                return nothing();
            }
            return "https".equals(url.getScheme()) ? null : nothing();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = scheme(url);
            if (!request.isForMainFrame()) return !("https".equals(scheme) || "about".equals(scheme) || "data".equals(scheme) || "blob".equals(scheme));
            if ("https".equals(scheme)) {
                tab.wanted = url.toString();
                return stopped(tab, url);
            }
            if ("http".equals(scheme)) {
                String safe = Hosts.address(url.toString());
                if (safe == null) return true;
                long now = SystemClock.elapsedRealtime();
                if (safe.equals(tab.upgraded) && now - tab.upgradedAt < UPGRADE_MS) {
                    named(tab, safe);
                    block(tab, Block.FRAUD, "Keine sichere Verbindung", tab.host + " gibt es nur unverschlüsselt. Jeder im selben Netz könnte mitlesen und die "
                            + "Seite verändern, deshalb öffnet der Wallet-Browser sie nicht.");
                    return true;
                }
                tab.upgraded = safe;
                tab.upgradedAt = now;
                go(tab, safe);
                return true;
            }
            otherLink(tab, scheme, url);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (view != tab.web || url == null || url.startsWith("about:")) return;
            tab.wanted = url;
            // what the page before still wanted to ask goes with it
            tab.waiting.clear();
            stopped(tab, Uri.parse(url));
        }

        /** The page is there, or it changed its address without loading (all the DEXes do). */
        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
            if (view != tab.web || tab.blocked != null || url == null || url.startsWith("about:")) return;
            if (!stopped(tab, Uri.parse(url))) entered(tab, url);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (view == tab.web) settle(tab);
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            handler.cancel();
            // of a picture or script: it stays away, the page is not to blame
            if (view != tab.web || !(error.getUrl().equals(tab.url) || error.getUrl().equals(tab.wanted))) return;
            Uri page = Uri.parse(error.getUrl());
            tab.host = page.getHost() == null ? "" : page.getHost();
            tab.url = error.getUrl();
            block(tab, Block.FRAUD, "Keine sichere Verbindung", "Das Zertifikat von " + tab.host + " stimmt nicht. Jemand könnte mitlesen oder dir "
                    + "eine falsche Seite zeigen, deshalb öffnet der Wallet-Browser sie nicht. In einem offenen WLAN hilft oft mobiles Netz.");
        }

        /** A page that does not answer: said in the browser's own words, with a way on. */
        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (view != tab.web || !request.isForMainFrame() || tab.blocked != null) return;
            Uri page = request.getUrl();
            tab.host = page.getHost() == null ? "" : page.getHost();
            tab.url = page.toString();
            block(tab, Block.SILENT, "Seite nicht erreichbar", Hosts.whyNot(error.getErrorCode(), tab.host));
        }

        /** One process draws all pages: when it ends, each tab gets this. Android ends it for memory while the app is away. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            Log.w(EngineHost.TAG, "Browser: WebView-Prozess beendet");
            if (view != tab.web) {
                view.destroy();
                return true;
            }
            tab.web = null;
            tab.wide = null;
            tab.memory = null;
            forget(tab);
            ViewParent parent = view.getParent();
            if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(view);
            view.destroy();
            // the others load again when they are looked at
            if (tab != active || hidden || !host.visible() || tab.blocked != null) return true;
            if (detail.didCrash() || SystemClock.elapsedRealtime() - tab.made < CRASH_MS) {
                block(tab, Block.SILENT, "Die Seite ist abgestürzt", "Sie brauchte wohl mehr Speicher, als das Handy ihr geben konnte. Die App läuft weiter, und an deinem Geld ändert das nichts.");
            } else wake(tab);
            return true;
        }
    }

    /** Camera, microphone and the like are refused by the WebView itself when nobody answers for them. */
    private final class Chrome extends WebChromeClient {
        private final BrowserTab tab;

        Chrome(BrowserTab tab) {
            this.tab = tab;
        }

        @Override
        public void onProgressChanged(WebView view, int value) {
            if (view != tab.web) return;
            tab.progress = value;
            if (tab == active) drawProgress();
            if (value >= 100) settle(tab);
        }

        @Override
        public void onReceivedTitle(WebView view, String title) {
            if (view != tab.web || title == null) return;
            // (until a page has one of its own, its title is its address)
            String text = title.replaceAll("\\s+", " ").trim();
            tab.title = text.startsWith("http") || text.startsWith(tab.host) ? "" : text;
            if (hidden && tab == active) publish();
        }

        @Override
        public void onReceivedIcon(WebView view, Bitmap icon) {
            if (view == tab.web) tab.picture = icon;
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

        /**
         * A link for a new window opens in a tab. The window the page gets is one that shows nothing: it only says where
         * the link leads. So the two pages have no hold on each other (a page could else change the one that opened it).
         */
        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            Activity activity = host.activity();
            if (!isUserGesture || view != tab.web || tab != active || hidden || activity == null) return false;
            WebView catcher = new WebView(activity);
            if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.setProfile(catcher, PROFILE);
            catcher.setWebViewClient(new Catcher(tab));
            ((WebView.WebViewTransport) resultMsg.obj).setWebView(catcher);
            resultMsg.sendToTarget();
            main.postDelayed(catcher::destroy, WINDOW_MS);
            return true;
        }
    }

    /** The window that shows nothing ({@link Chrome#onCreateWindow}). */
    private final class Catcher extends WebViewClient {
        private final BrowserTab tab;
        private boolean taken;

        Catcher(BrowserTab tab) {
            this.tab = tab;
        }

        private void take(Uri url) {
            if (taken || root == null || !tabs.contains(tab)) return;
            String scheme = scheme(url);
            if ("about".equals(scheme)) return;
            taken = true;
            if (!"https".equals(scheme) && !"http".equals(scheme)) {
                otherLink(tab, scheme, url);
                return;
            }
            String safe = Hosts.address(url.toString());
            if (safe != null && !hidden) openTab(tab, safe);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            take(request.getUrl());
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request.isForMainFrame()) main.post(() -> take(request.getUrl()));
            return nothing();
        }

        /** (It is taken away when its time is over, {@link #WINDOW_MS}.) */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            taken = true;
            return true;
        }
    }

    // ---------------------------------------------------------------- blocked pages

    /** Why a page is not shown: it is dangerous; it waits for the list of fraud pages; it did not answer. */
    private enum Block { FRAUD, WAITS, SILENT }

    private void block(BrowserTab tab, Uri url) {
        if (tab.blocked != null && url.toString().equals(tab.url)) return;
        host.browserEvent("blocked", url.toString(), "");
        tab.host = url.getHost() == null ? "" : url.getHost();
        tab.url = url.toString();
        tab.title = "";
        tab.picture = null;
        block(tab, Block.FRAUD, "Betrugsseite gesperrt", url.getHost() + " steht auf der Liste bekannter Betrugsseiten. Solche Seiten sehen echt aus und "
                + "leeren deine Wallet, sobald du etwas bestätigst. Der Wallet-Browser öffnet sie nicht.");
    }

    private void block(BrowserTab tab, Block why, String title, String text) {
        Activity activity = host.activity();
        if (activity == null || stage == null) return;
        unblock(tab);
        tab.pending = false;
        // a page that is blocked while it runs asks for nothing any more
        if (tab == active) answerDialog(false);
        forget(tab);
        if (tab.web != null) tab.web.stopLoading();
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(why == Block.FRAUD ? 0xFF1C0D12 : Look.BACKGROUND);
        box.setClickable(true);
        int pad = Look.dp(activity, 28);
        box.setPadding(pad, pad, pad, pad);
        ImageView sign = new ImageView(activity);
        sign.setImageResource(R.drawable.ic_browser_shield);
        sign.setImageTintList(ColorStateList.valueOf(why == Block.FRAUD ? Look.BAD : Look.WARNING));
        sign.setContentDescription(null);
        box.addView(sign, new LinearLayout.LayoutParams(Look.dp(activity, 64), Look.dp(activity, 64)));
        box.addView(Look.words(activity, title, 22, Look.TEXT, true));
        box.addView(Look.words(activity, text, 15, why == Block.FRAUD ? 0xFFE3C3C8 : Look.MUTED, false));
        tab.held = why == Block.WAITS;
        tab.silent = why == Block.SILENT;
        if (tab.silent) below(box, Look.textButton(activity, "Noch einmal laden", Look.ACCENT), 20, v -> go(tab, tab.url));
        below(box, Look.textButton(activity, "Zurück", tab.silent ? Look.FIELD : Look.ACCENT), tab.silent ? 10 : 20, v -> leaveBlocked(tab));
        if (tab.held) {
            below(box, Look.textButton(activity, "Ohne Prüfung öffnen", Look.FIELD), 10, v -> {
                unchecked = true;
                go(tab, tab.url);
            });
        }
        tab.blocked = box;
        // (its page is not seen meanwhile; the list of tabs lies over it)
        stage.addView(box, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        arrange();
        show();
    }

    private static void below(LinearLayout box, Button button, int space, View.OnClickListener action) {
        button.setOnClickListener(action);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        at.topMargin = Look.dp(box.getContext(), space);
        box.addView(button, at);
    }

    private void unblock(BrowserTab tab) {
        if (tab.blocked != null && stage != null) stage.removeView(tab.blocked);
        tab.blocked = null;
        tab.held = false;
        tab.silent = false;
        arrange();
    }

    private void leaveBlocked(BrowserTab tab) {
        unblock(tab);
        if (tab.web == null && tab.memory != null) wake(tab);
        // the page before, if there is one that is not the blocked one
        String before = tab.web == null ? null : tab.web.getUrl();
        if (before != null && before.startsWith("https://") && !isFraud(Uri.parse(before)) && !before.equals(tab.url)) entered(tab, before);
        else if (tab.web != null && tab.web.canGoBack()) tab.web.goBack();
        else if (tabs.size() > 1) closeTab(tab);
        else {
            close();
            host.browserEvent("home", "", "");
        }
    }

    /** The lists are here now, or new: the pages that are open may be on them. */
    private void listArrived() {
        if (root == null) return;
        for (BrowserTab tab : tabs) {
            if (tab.held && FraudList.count() > 0) {
                go(tab, tab.url);
            } else if (!tab.url.isEmpty() && tab.blocked == null && isFraud(Uri.parse(tab.url))) block(tab, Uri.parse(tab.url));
        }
    }

    // ---------------------------------------------------------------- bars

    private void build(Activity activity) {
        root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Look.BACKGROUND);
        root.setClickable(true); // nothing reaches the app page below

        LinearLayout bar = Look.bar(activity);
        bar.addView(Look.iconButton(activity, R.drawable.ic_browser_down, "Zur App, Seite bleibt offen", v -> hide()));
        pill = new LinearLayout(activity);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setBackground(Look.round(activity, Look.FIELD, 20));
        pill.setPadding(Look.dp(activity, 6), 0, Look.dp(activity, 12), 0);
        shield = new ImageView(activity);
        shield.setImageResource(R.drawable.ic_browser_shield);
        shield.setPadding(Look.dp(activity, 6), Look.dp(activity, 6), Look.dp(activity, 6), Look.dp(activity, 6));
        shield.setContentDescription("Schutz dieser Seite");
        shield.setOnClickListener(v -> protection());
        pill.addView(shield, new LinearLayout.LayoutParams(Look.dp(activity, 34), Look.dp(activity, 34)));
        LinearLayout names = new LinearLayout(activity);
        names.setOrientation(LinearLayout.VERTICAL);
        address = Look.words(activity, "", 14, Look.TEXT, true);
        address.setSingleLine(true);
        // the end of a name says whose page it is: "aero.xyz.evil.org" is evil.org
        address.setEllipsize(android.text.TextUtils.TruncateAt.START);
        address.setPadding(0, 0, 0, 0);
        address.setGravity(Gravity.START);
        state = Look.words(activity, "", 11, Look.MUTED, false);
        state.setSingleLine(true);
        state.setPadding(0, 0, 0, 0);
        state.setGravity(Gravity.START);
        names.addView(address);
        names.addView(state);
        names.setOnClickListener(v -> edit());
        names.setContentDescription("Adresse eingeben");
        pill.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        LinearLayout.LayoutParams fill = new LinearLayout.LayoutParams(0, Look.dp(activity, 40), 1f);
        bar.addView(pill, fill);
        bar.addView(Look.iconButton(activity, R.drawable.ic_browser_reload, "Neu laden", v -> {
            if (active != null && !active.url.isEmpty()) go(active, active.url);
        }));
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Look.dp(activity, 56)));

        progress = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(Look.ACCENT));
        root.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Look.dp(activity, 3)));

        stage = new FrameLayout(activity);
        root.addView(stage, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        pulled = new ImageView(activity);
        pulled.setImageResource(R.drawable.ic_browser_reload);
        pulled.setImageTintList(ColorStateList.valueOf(Look.TEXT));
        pulled.setBackground(Look.round(activity, Look.FIELD, 22));
        pulled.setElevation(Look.dp(activity, 6));
        int inside = Look.dp(activity, 10);
        pulled.setPadding(inside, inside, inside, inside);
        pulled.setVisibility(View.GONE);
        pulled.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        stage.addView(pulled, new FrameLayout.LayoutParams(Look.dp(activity, 44), Look.dp(activity, 44), Gravity.TOP | Gravity.CENTER_HORIZONTAL));

        // a page without the wallet says so, and how it gets it
        offer = Look.bar(activity);
        offer.setPadding(Look.dp(activity, 16), 0, Look.dp(activity, 8), 0);
        TextView words = Look.words(activity, "Ohne Wallet: Die Seite sieht dein Konto nicht.", 13, Look.MUTED, false);
        words.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        offer.addView(words, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        Button allow = Look.textButton(activity, "Wallet erlauben", Look.FIELD);
        allow.setOnClickListener(v -> tellPage("allow"));
        offer.addView(allow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, Look.dp(activity, 40)));
        offer.setVisibility(View.GONE);
        root.addView(offer, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Look.dp(activity, 50)));

        LinearLayout foot = Look.bar(activity);
        back = Look.iconButton(activity, R.drawable.ic_browser_back, "Zurück", v -> {
            if (goesBack()) back();
        });
        forward = Look.iconButton(activity, R.drawable.ic_browser_forward, "Vor", v -> {
            if (active != null && active.web != null && active.web.canGoForward()) active.web.goForward();
        });
        star = Look.iconButton(activity, R.drawable.ic_browser_star, "Merken", v -> tellPage("star"));
        count = Look.words(activity, "1", 12, Look.TEXT, true);
        GradientDrawable frame = Look.round(activity, 0, 6);
        frame.setStroke(Look.dp(activity, 2), Look.TEXT);
        count.setBackground(frame);
        count.setPadding(0, 0, 0, 0);
        count.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        FrameLayout tabButton = new FrameLayout(activity);
        tabButton.addView(count, new FrameLayout.LayoutParams(Look.dp(activity, 24), Look.dp(activity, 24), Gravity.CENTER));
        tabButton.setBackgroundResource(Look.ripple(activity));
        tabButton.setContentDescription("Tabs");
        tabButton.setOnClickListener(v -> {
            if (overview != null) closeOverview();
            else openOverview();
        });
        View[] buttons = {back, forward, Look.iconButton(activity, R.drawable.ic_browser_home, "Startseite", v -> home()), star, tabButton,
                Look.iconButton(activity, R.drawable.ic_browser_more, "Mehr", v -> menu())};
        for (View button : buttons) foot.addView(button, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        root.addView(foot, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Look.dp(activity, 50)));
    }

    /** The app decides about the page on the screen ("allow", "star", "forbid"). */
    private void tellPage(String what) {
        if (active != null) host.browserEvent(what, active.url, active.title);
    }

    /** Is there something the button "Zurück" of the page leads to? */
    private boolean goesBack() {
        return active != null && (active.blocked != null || active.web != null && active.web.canGoBack() || active.opener != null && tabs.contains(active.opener));
    }

    /** The bars say what is on the screen. */
    private void show() {
        if (root == null || active == null) return;
        BrowserTab tab = active;
        boolean good = !tab.pending && !tab.url.isEmpty() && hasWallet(Uri.parse(tab.url));
        address.setText(tab.site());
        boolean open = !good && FraudList.count() == 0;
        boolean shut = tab.blocked != null;
        state.setText(tab.held ? "wartet auf die Betrugsliste" : tab.silent ? "nicht erreichbar" : shut ? "gesperrt" : tab.pending ? "lädt …" : good ? "Wallet: " + (account.isEmpty() ? "verbunden" : account) : open ? "ohne Wallet, nicht geprüft" : "ohne Wallet");
        state.setTextColor(tab.held || tab.silent || (open && !tab.pending && !shut) ? Look.WARNING : shut ? Look.BAD : good ? Look.GOOD : Look.MUTED);
        shield.setImageTintList(ColorStateList.valueOf(tab.held || tab.silent ? Look.WARNING : shut ? Look.BAD : good ? Look.GOOD : Look.MUTED));
        offer.setVisibility(good || tab.pending || shut || tab.url.isEmpty() ? View.GONE : View.VISIBLE);
        boolean starred = stars.contains(tab.url);
        star.setImageResource(starred ? R.drawable.ic_browser_star_on : R.drawable.ic_browser_star);
        star.setImageTintList(ColorStateList.valueOf(starred ? Look.WARNING : Look.MUTED));
        back.setImageTintList(ColorStateList.valueOf(goesBack() ? Look.TEXT : Look.OFF));
        forward.setImageTintList(ColorStateList.valueOf(tab.web != null && tab.web.canGoForward() ? Look.TEXT : Look.OFF));
        count.setText(String.format(Locale.GERMANY, "%d", tabs.size()));
        ((View) count.getParent()).setContentDescription(tabs.size() == 1 ? "Tabs: einer offen" : "Tabs: " + tabs.size() + " offen");
        drawProgress();
    }

    private void drawProgress() {
        if (progress == null || active == null) return;
        int value = active.web == null || active.blocked != null ? 100 : active.progress;
        progress.setProgress(value);
        progress.setVisibility(value >= 100 ? View.INVISIBLE : View.VISIBLE);
    }

    /** The address becomes a field to type in. */
    private void edit() {
        Activity activity = host.activity();
        if (activity == null || editor != null || active == null) return;
        closeOverview();
        EditText field = field(activity, "Adresse, z. B. aero.xyz", InputType.TYPE_TEXT_VARIATION_URI, EditorInfo.IME_ACTION_GO);
        field.setText(active.url);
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
        openKeyboard(activity, field);
    }

    /** A field for an address or a word: the keyboard learns nothing from it. */
    private static EditText field(Activity activity, String hint, int kind, int action) {
        EditText field = new EditText(activity);
        field.setSingleLine(true);
        field.setTextColor(Look.TEXT);
        field.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        field.setBackground(Look.round(activity, Look.FIELD, 20));
        field.setPadding(Look.dp(activity, 14), 0, Look.dp(activity, 14), 0);
        field.setInputType(InputType.TYPE_CLASS_TEXT | kind);
        field.setImeOptions(action | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setHint(hint);
        field.setHintTextColor(Look.MUTED);
        return field;
    }

    private static void openKeyboard(Activity activity, EditText field) {
        field.requestFocus();
        InputMethodManager keyboard = activity.getSystemService(InputMethodManager.class);
        field.post(() -> keyboard.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT));
    }

    private static void closeKeyboard(EditText field) {
        if (field == null) return;
        InputMethodManager keyboard = field.getContext().getSystemService(InputMethodManager.class);
        keyboard.hideSoftInputFromWindow(field.getWindowToken(), 0);
    }

    private void stopEditing() {
        closeKeyboard(editor);
        if (editor != null && editor.getParent() instanceof ViewGroup) ((ViewGroup) editor.getParent()).removeView(editor);
        editor = null;
        if (pill != null) pill.setVisibility(View.VISIBLE);
    }

    private void typed(String text) {
        String url = Hosts.address(text);
        if (url != null) {
            stopEditing();
            if (active != null) go(active, url);
        } else if (text.trim().matches("(?is)(wc|ethereum|solana):.*")) {
            hide();
            host.openLink(text.trim());
        } else {
            tell("Bitte die genaue Adresse eingeben, z. B. aero.xyz. Eine Suche gibt es hier mit Absicht nicht: Gefälschte Seiten kaufen sich dort die ersten Plätze.");
        }
    }

    /** To the app's page with the sites and the stars; what is chosen there opens in this tab. */
    private void home() {
        hide();
        host.browserEvent("home", "", "here");
    }

    private void menu() {
        Activity activity = host.activity();
        BrowserTab tab = active;
        if (activity == null || tab == null) return;
        boolean page = tab.blocked == null && tab.web != null;
        List<String> names = new ArrayList<>();
        List<Runnable> actions = new ArrayList<>();
        entry(names, actions, "Neuer Tab", this::newTab);
        if (page) {
            entry(names, actions, "Auf der Seite suchen", this::find);
            entry(names, actions, "Schriftgröße", this::textSize);
            entry(names, actions, tab.desktop ? "Handy-Ansicht" : "Desktop-Ansicht", () -> {
                setDesktop(tab, !tab.desktop);
                if (tab.web != null) tab.web.reload();
            });
        }
        entry(names, actions, "Schutz dieser Seite", this::protection);
        entry(names, actions, "Adresse kopieren", () -> copy(activity, tab.url));
        entry(names, actions, "Im Browser des Handys öffnen (ohne Schutz)", () -> openOutside(activity, Uri.parse(tab.url)));
        entry(names, actions, "Alles löschen und neu laden", this::clean);
        entry(names, actions, keep ? "Browser schließen" : "Browser schließen, alles löschen", this::close);
        side = new AlertDialog.Builder(activity, DIALOG)
                .setItems(names.toArray(new String[0]), (chosen, which) -> actions.get(which).run())
                .show();
    }

    private static void entry(List<String> names, List<Runnable> actions, String name, Runnable action) {
        names.add(name);
        actions.add(action);
    }

    /** Cookies, storage and history of all pages go; the page on the screen loads again, the others when they are looked at. */
    private void clean() {
        for (BrowserTab tab : tabs) {
            if (tab == active) continue;
            end(tab);
            tab.memory = null;
        }
        BrowserTab tab = active;
        wipe(tab == null ? null : tab.web, () -> {
            if (tab != null && tab.web != null) {
                tab.memory = null;
                tab.web.reload();
            }
            tell("Cookies, Speicher und Verlauf sind gelöscht.");
        });
    }

    private void closeSide() {
        AlertDialog open = side;
        side = null;
        if (open != null) open.dismiss();
    }

    // ---------------------------------------------------------------- the list of tabs

    private void openOverview() {
        Activity activity = host.activity();
        if (activity == null || stage == null) return;
        closeOverview();
        stopEditing();
        stopFinding();
        LinearLayout list = new LinearLayout(activity);
        list.setOrientation(LinearLayout.VERTICAL);
        int pad = Look.dp(activity, 12);
        list.setPadding(pad, pad, pad, pad);
        for (BrowserTab tab : tabs) list.addView(row(activity, tab), space(activity, 10));
        LinearLayout below = new LinearLayout(activity);
        below.setOrientation(LinearLayout.HORIZONTAL);
        below.setPadding(0, Look.dp(activity, 6), 0, 0);
        Button more = Look.textButton(activity, "Neuer Tab", Look.ACCENT);
        more.setOnClickListener(v -> newTab());
        Button none = Look.textButton(activity, keep ? "Alle schließen" : "Alle schließen und löschen", Look.FIELD);
        none.setOnClickListener(v -> close());
        LinearLayout.LayoutParams first = new LinearLayout.LayoutParams(0, Look.dp(activity, 48), 2f);
        first.rightMargin = Look.dp(activity, 10);
        below.addView(more, first);
        below.addView(none, new LinearLayout.LayoutParams(0, Look.dp(activity, 48), 3f));
        list.addView(below);
        ScrollView scroll = new ScrollView(activity);
        scroll.setBackgroundColor(Look.BACKGROUND);
        scroll.setClickable(true);
        scroll.setElevation(Look.dp(activity, 8));
        scroll.addView(list);
        overview = scroll;
        stage.addView(scroll, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private static LinearLayout.LayoutParams space(Activity activity, int below) {
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        at.bottomMargin = Look.dp(activity, below);
        return at;
    }

    private View row(Activity activity, BrowserTab tab) {
        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable shape = Look.round(activity, Look.FIELD, 14);
        if (tab == active) shape.setStroke(Look.dp(activity, 2), Look.ACCENT);
        row.setBackground(shape);
        row.setPadding(Look.dp(activity, 14), Look.dp(activity, 6), Look.dp(activity, 4), Look.dp(activity, 6));
        ImageView picture = new ImageView(activity);
        if (tab.picture != null) picture.setImageBitmap(tab.picture);
        else {
            picture.setImageResource(R.drawable.ic_browser_shield);
            picture.setImageTintList(ColorStateList.valueOf(tab.blocked != null && !tab.silent && !tab.held ? Look.BAD : hasWallet(Uri.parse(tab.url)) ? Look.GOOD : Look.MUTED));
        }
        row.addView(picture, new LinearLayout.LayoutParams(Look.dp(activity, 24), Look.dp(activity, 24)));
        LinearLayout names = new LinearLayout(activity);
        names.setOrientation(LinearLayout.VERTICAL);
        names.setPadding(Look.dp(activity, 12), 0, 0, 0);
        // the site stands first: a page writes its title itself, and it may say anything
        TextView site = Look.words(activity, tab.site(), 15, Look.TEXT, true);
        site.setSingleLine(true);
        site.setEllipsize(android.text.TextUtils.TruncateAt.START);
        site.setGravity(Gravity.START);
        site.setPadding(0, 0, 0, 0);
        names.addView(site);
        boolean asks = !tab.waiting.isEmpty();
        String text = asks ? "Möchte dich etwas fragen" : tab.title;
        if (!text.isEmpty()) {
            TextView title = Look.words(activity, text, 13, asks ? Look.WARNING : Look.MUTED, false);
            title.setSingleLine(true);
            title.setEllipsize(android.text.TextUtils.TruncateAt.END);
            title.setGravity(Gravity.START);
            title.setPadding(0, 0, 0, 0);
            names.addView(title);
        }
        row.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(Look.iconButton(activity, R.drawable.ic_browser_close, tab.site() + " schließen", v -> closeTab(tab)));
        row.setContentDescription(tab.site() + (tab == active ? ", jetzt zu sehen" : ""));
        row.setOnClickListener(v -> select(tab));
        return row;
    }

    private void closeOverview() {
        if (overview != null && stage != null) stage.removeView(overview);
        overview = null;
    }

    /** The app's page with the sites and the stars; what is chosen there opens in a tab of its own. */
    private void newTab() {
        hide();
        host.browserEvent("home", "", "");
    }

    // ---------------------------------------------------------------- reading a page

    /** "Auf der Seite suchen": a field, how often the word is there, and from one place to the next. */
    private void find() {
        Activity activity = host.activity();
        BrowserTab tab = active;
        if (activity == null || root == null || finder != null || tab == null || tab.web == null) return;
        finder = Look.bar(activity);
        wish = field(activity, "Auf der Seite suchen", InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, EditorInfo.IME_ACTION_SEARCH);
        hits = Look.words(activity, "", 13, Look.MUTED, false);
        hits.setPadding(Look.dp(activity, 10), 0, Look.dp(activity, 2), 0);
        LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(0, Look.dp(activity, 40), 1f);
        wide.leftMargin = Look.dp(activity, 8);
        finder.addView(wish, wide);
        finder.addView(hits);
        finder.addView(Look.iconButton(activity, R.drawable.ic_browser_up, "Vorheriger Treffer", v -> next(false)));
        finder.addView(Look.iconButton(activity, R.drawable.ic_browser_down, "Nächster Treffer", v -> next(true)));
        finder.addView(Look.iconButton(activity, R.drawable.ic_browser_close, "Suche schließen", v -> stopFinding()));
        root.addView(finder, 1, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, Look.dp(activity, 52)));
        tab.web.setFindListener((at, all, done) -> {
            if (hits == null || wish == null) return;
            hits.setText(wish.length() == 0 ? "" : all == 0 ? (done ? "nichts" : "") : String.format(Locale.GERMANY, "%d/%d", at + 1, all));
        });
        wish.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence text, int start, int before, int after) {}

            @Override
            public void onTextChanged(CharSequence text, int start, int before, int now) {}

            @Override
            public void afterTextChanged(Editable text) {
                if (tab.web != null) tab.web.findAllAsync(text.toString());
            }
        });
        wish.setOnEditorActionListener((view, action, event) -> {
            closeKeyboard(wish);
            next(true);
            return true;
        });
        openKeyboard(activity, wish);
    }

    private void next(boolean forth) {
        if (active != null && active.web != null && wish != null && wish.length() > 0) active.web.findNext(forth);
    }

    private void stopFinding() {
        if (finder == null) return;
        closeKeyboard(wish);
        if (finder.getParent() instanceof ViewGroup) ((ViewGroup) finder.getParent()).removeView(finder);
        finder = null;
        wish = null;
        hits = null;
        if (active != null && active.web != null) {
            active.web.setFindListener(null);
            active.web.clearMatches();
        }
    }

    /** The size of the writing on all pages: what the user chose here, on top of the size Android is set to. */
    private static int textZoom(Context context) {
        return Math.round(100 * context.getResources().getConfiguration().fontScale * Prefs.browserZoom(context) / 100f);
    }

    private void textSize() {
        Activity activity = host.activity();
        if (activity == null) return;
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.HORIZONTAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(0, Look.dp(activity, 8), 0, 0);
        TextView now = Look.words(activity, Prefs.browserZoom(activity) + " %", 20, Look.TEXT, true);
        now.setMinWidth(Look.dp(activity, 96));
        Button less = Look.textButton(activity, "A−", Look.FIELD);
        less.setContentDescription("Kleiner");
        less.setOnClickListener(v -> resize(activity, now, -10));
        Button more = Look.textButton(activity, "A+", Look.FIELD);
        more.setContentDescription("Größer");
        more.setOnClickListener(v -> resize(activity, now, 10));
        box.addView(less);
        box.addView(now);
        box.addView(more);
        side = new AlertDialog.Builder(activity, DIALOG)
                .setTitle("Schriftgröße")
                .setView(box)
                .setPositiveButton("Fertig", null)
                .setNeutralButton("Zurücksetzen", (d, which) -> resize(activity, now, 100 - Prefs.browserZoom(activity)))
                .show();
    }

    private void resize(Activity activity, TextView now, int by) {
        int percent = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Prefs.browserZoom(activity) + by));
        Prefs.setBrowserZoom(activity, percent);
        now.setText(String.format(Locale.GERMANY, "%d %%", percent));
        for (BrowserTab tab : tabs) if (tab.web != null) tab.web.getSettings().setTextZoom(textZoom(activity));
    }

    /** The page as a computer gets it: it asks for that by its name, and is laid out as wide as there. */
    @SuppressLint("RequiresFeature")
    private void setDesktop(BrowserTab tab, boolean on) {
        tab.desktop = on;
        WebView web = tab.web;
        if (web == null) return;
        WebSettings settings = web.getSettings();
        String usual = WebSettings.getDefaultUserAgent(web.getContext());
        settings.setUserAgentString(on ? Hosts.desktopAgent(usual) : null);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
            UserAgentMetadata known = WebSettingsCompat.getUserAgentMetadata(settings);
            UserAgentMetadata.Builder data = new UserAgentMetadata.Builder(known).setMobile(!on);
            if (on) data.setPlatform("Linux").setPlatformVersion("").setModel("");
            else data.setPlatform("Android").setPlatformVersion(Build.VERSION.RELEASE).setModel("");
            WebSettingsCompat.setUserAgentMetadata(settings, data.build());
        }
        settings.setUseWideViewPort(on);
        settings.setLoadWithOverviewMode(on);
        settings.setBuiltInZoomControls(on);
        if (tab.wide != null) tab.wide.remove();
        tab.wide = on ? WebViewCompat.addDocumentStartJavaScript(web, WIDE, EVERYWHERE) : null;
    }

    /** Pulling a page down at its top loads it again. */
    private final class Pull implements PullWebView.Pull {
        private final BrowserTab tab;

        Pull(BrowserTab tab) {
            this.tab = tab;
        }

        @Override
        public void pulled(float part) {
            if (pulled == null || tab != active) return;
            float way = Math.min(1.15f, part);
            pulled.setVisibility(way > 0 ? View.VISIBLE : View.GONE);
            pulled.setAlpha(Math.min(1f, 0.3f + way * 0.7f));
            pulled.setTranslationY(way * Look.dp(pulled.getContext(), 64) - Look.dp(pulled.getContext(), 30));
            pulled.setRotation(way * 270);
            pulled.setImageTintList(ColorStateList.valueOf(part >= 1 ? Look.ACCENT : Look.TEXT));
        }

        @Override
        public void ended(boolean reload) {
            if (pulled != null) pulled.setVisibility(View.GONE);
            if (reload && tab == active && tab.web != null && tab.blocked == null) {
                host.haptic("ok");
                tab.web.reload();
            }
        }
    }

    /** What protects the page on the screen, in words; the wallet can be taken from a page here. */
    private void protection() {
        Activity activity = host.activity();
        BrowserTab tab = active;
        if (activity == null || tab == null || tab.url.isEmpty()) return;
        Uri page = Uri.parse(tab.url);
        boolean known = isWalletSite(page);
        boolean good = hasWallet(page);
        StringBuilder text = new StringBuilder();
        SslCertificate paper = tab.web == null || tab.blocked != null ? null : tab.web.getCertificate();
        if (tab.silent) text.append("Nicht erreichbar: Die Seite hat nicht geantwortet.\n\n");
        else if (tab.blocked != null) text.append("Gesperrt: Diese Seite öffnet der Browser nicht.\n\n");
        else if (paper != null) text.append("Verbindung: verschlüsselt. Zertifikat für ").append(paper.getIssuedTo().getCName())
                .append(", geprüft von ").append(paper.getIssuedBy().getOName()).append(".\n\n");
        int count = FraudList.count();
        long at = FraudList.updatedAt();
        if (count == 0) text.append("Betrugsliste: wird geladen, diese Seite ist noch nicht geprüft.\n\n");
        else text.append(isFraud(page) ? "Betrugsliste: Die Seite steht darauf!" : "Betrugsliste: Die Seite steht nicht darauf.").append(" Verglichen auf dem Handy mit ")
                .append(String.format(Locale.GERMANY, "%,d", count)).append(" bekannten Betrugsseiten")
                .append(at > 0 ? " (Stand " + DateFormat.getDateFormat(activity).format(new Date(at)) + ")" : "").append(". Das ist keine Garantie: Neue Fälschungen fehlen noch.\n\n");
        text.append("Gesperrt auf dieser Seite: ").append(tab.stopped.get()).append(" Tracker und unsichere Inhalte. Kamera, Mikrofon, Standort, Downloads und andere Apps sind für Seiten zu.\n\n");
        text.append(good ? "Wallet: Die Seite sieht " + (account.isEmpty() ? "dein Konto" : account) + " und darf dich fragen. Bestätigen musst du alles selbst." : "Wallet: Die Seite sieht dein Konto nicht.").append("\n\n");
        text.append(keep ? "Beim Schließen bleiben Cookies und Speicher der Seiten auf dem Handy (so hast du es eingestellt)."
                : "Schaust du nur kurz in die App, bleiben die Seiten offen. Schließt du den Browser, löscht er alles: Cookies, Speicher und Verlauf.");
        AlertDialog.Builder box = new AlertDialog.Builder(activity, DIALOG)
                .setTitle(tab.host)
                .setMessage(text.toString())
                .setPositiveButton("Schließen", null);
        if (tab.blocked == null && !known) box.setNeutralButton(good ? "Wallet entziehen" : "Wallet erlauben", (d, which) -> tellPage(good ? "forbid" : "allow"));
        side = box.show();
    }

    // ---------------------------------------------------------------- the guard for phrase and keys

    /** The guard in a page stopped a seed phrase or a key. */
    private void onGuard(BrowserTab tab, WebMessageCompat message, JavaScriptReplyProxy reply) {
        Activity activity = host.activity();
        String data = message.getData();
        if (activity == null || data == null || tab != active || hidden || warning) return;
        boolean key;
        try {
            key = "key".equals(new JSONObject(data).optString("kind"));
        } catch (JSONException e) {
            return;
        }
        warning = true;
        host.browserEvent("secret", tab.url, key ? "key" : "phrase");
        AlertDialog.Builder box = new AlertDialog.Builder(activity, DIALOG)
                .setTitle(key ? "Stopp: Das war dein privater Schlüssel" : "Stopp: Das sieht nach deiner Seed-Phrase aus")
                .setMessage((key ? "Er" : "Sie") + " ist nicht auf der Seite angekommen, die Eingabe ist gelöscht.\n\nKeine echte Seite braucht "
                        + (key ? "deinen Schlüssel" : "deine Wörter") + ", auch nicht zum „Verbinden“, „Bestätigen“ oder „Wiederherstellen“. Wer danach fragt, will dein Geld.")
                .setPositiveButton("Seite verlassen", (d, which) -> {
                    // (nothing of this page goes on behind the app)
                    if (tabs.contains(tab)) closeTab(tab);
                    newTab();
                })
                .setNegativeButton("Hier bleiben", null)
                .setOnDismissListener(d -> warning = false);
        if (!key) box.setNeutralButton("Das war keine Seed-Phrase", (d, which) -> post(reply, "quiet:" + tab.guardWord));
        box.show();
    }

    // ---------------------------------------------------------------- wallet requests

    private void onMessage(BrowserTab tab, WebMessageCompat message, Uri origin, boolean mainFrame, JavaScriptReplyProxy reply) {
        String data = message.getData();
        if (data == null || tab.web == null) return;
        if (!mainFrame || tab.blocked != null || !hasWallet(origin)) {
            post(reply, error(data, 4100, "Diese Seite darf die Wallet nicht benutzen."));
            return;
        }
        Runnable pass = () -> {
            int id = nextRequest++;
            replies.put(id, new Reply(tab, reply));
            host.walletRequest(id, origin.toString(), data, tab.id, error(data, 4900, "Die App ist noch nicht bereit. Versuch es gleich noch mal."));
        };
        // a page that is not on the screen may read, but nothing it asks comes up over something else
        if ((tab != active || hidden) && Hosts.asks(method(data))) {
            if (tab.waiting.size() >= 5) {
                post(reply, error(data, 4001, "Zu viele Fragen auf einmal."));
                return;
            }
            tab.waiting.add(pass);
            if (!hidden) tell(tab.site() + " möchte dich etwas fragen. Du findest die Seite unten bei den Tabs.");
            publish();
        } else pass.run();
    }

    private static String method(String request) {
        try {
            return new JSONObject(request).optString("method");
        } catch (JSONException e) {
            return "";
        }
    }

    /** Answer of the app page to request `id`. */
    void respond(int id, String answer) {
        Reply reply = replies.remove(id);
        if (reply != null && reply.tab.web != null) post(reply.proxy, answer);
    }

    /** The reply channel exists only where the browser is offered at all (see {@link #supported()}). */
    private static void post(JavaScriptReplyProxy reply, String message) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) reply.postMessage(message);
    }

    /** The question that waited while the browser stood behind the app. */
    private void askHeld() {
        String question = heldQuestion;
        int id = heldId;
        heldQuestion = null;
        if (question != null) confirm(host.activity(), id, question);
    }

    /** Nobody answers it any more: no. */
    private void dropHeld() {
        if (heldQuestion == null) return;
        heldQuestion = null;
        host.confirmAnswer(heldId, false);
    }

    /** Asks the user about a transaction or signature; the page cannot draw over this dialog. */
    void confirm(Activity activity, int id, String json) {
        // (behind the lock screen nobody can answer: the dialog would stand over it)
        if (activity == null || root == null || AppLock.needed(activity)) {
            host.confirmAnswer(id, false);
            return;
        }
        // the user went back to the app while the wallet looked at the request: it is asked when the page is there again
        if (hidden) {
            dropHeld();
            heldQuestion = json;
            heldId = id;
            publish();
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
        int pad = Look.dp(activity, 20);
        content.setPadding(pad, Look.dp(activity, 8), pad, Look.dp(activity, 4));
        if (lines != null) {
            for (int i = 0; i < lines.length(); i++) {
                TextView line = new TextView(activity);
                line.setText(lines.optString(i));
                line.setTextColor(i == 0 ? Look.TEXT : Look.MUTED);
                line.setTextSize(TypedValue.COMPLEX_UNIT_SP, i == 0 ? 16 : 14);
                if (i == 0) line.setTypeface(Typeface.DEFAULT_BOLD);
                line.setTextIsSelectable(true);
                line.setPadding(0, Look.dp(activity, 3), 0, Look.dp(activity, 3));
                content.addView(line);
            }
        }
        if (!warning.isEmpty()) {
            TextView line = new TextView(activity);
            line.setText(activity.getString(R.string.browser_warning, warning));
            line.setTextColor(Look.WARNING);
            line.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            line.setPadding(0, Look.dp(activity, 10), 0, 0);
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
        dropHeld();
        closeSide();
        stopEditing();
        closeKeyboard(wish);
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
}

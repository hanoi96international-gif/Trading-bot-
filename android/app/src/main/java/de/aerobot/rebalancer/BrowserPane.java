package de.aerobot.rebalancer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewParent;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * The app's browser for aero.xyz, app.uniswap.org, PancakeSwap (pancake.xyz, before pancakeswap.finance),
 * www.sushi.com, quickswap.exchange, app.camelot.exchange, www.phar.gg, www.ramses.xyz, blackhole.xyz, thena.fi, up33.io,
 * app.fluxion.network, www.prjx.com, app.hyperswap.exchange, app.usenest.xyz, app.kittenswap.finance, www.hybra.finance, supernova.xyz, app.alandale.xyz, the Solana DEXes www.orca.so, raydium.io and jup.ag
 * and DefiLlama
 * (defillama.com, swap.defillama.com), drawn over the app. Pages of these sites get a wallet provider (inpage.js) that
 * passes their requests to the app page, which answers them with the app's key after the user agreed in a dialog drawn
 * here, outside of the web page. Other sites open in the phone's browser and get no wallet. Main thread only.
 */
final class BrowserPane {
    static final String HOME = "https://aero.xyz";
    /** The wallet exists only in frames of these origins. */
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
    private static final int BACKGROUND = 0xFF080A13;
    private static final int BAR = 0xFF161A22;
    private static final int TEXT = 0xFFE8EAF0;
    private static final int MUTED = 0xFF9AA3B2;
    private static final int WARNING = 0xFFFFB648;

    private final EngineHost host;
    private LinearLayout root;
    private WebView web;
    private TextView address;
    private ProgressBar progress;
    private final Map<Integer, JavaScriptReplyProxy> replies = new HashMap<>();
    private int nextRequest = 1;
    private AlertDialog dialog;
    private int dialogId;
    private String inpage;
    /** Pages the user let in besides the known ones (host names in lower case), and those the open browser knows. */
    private final Set<String> allowed = new HashSet<>();
    private final Set<String> open = new HashSet<>();

    BrowserPane(EngineHost host) {
        this.host = host;
    }

    boolean isOpen() {
        return root != null;
    }

    /** The pages the user let in (JSON list of host names); one that is not there any more loses the wallet. */
    void allow(String hosts) {
        allowed.clear();
        try {
            JSONArray list = new JSONArray(hosts == null ? "[]" : hosts);
            for (int i = 0; i < list.length(); i++) {
                String name = list.optString(i, "").toLowerCase(java.util.Locale.ROOT);
                if (name.matches("[a-z0-9-]+(\\.[a-z0-9-]+)+")) allowed.add(name);
            }
        } catch (JSONException e) {
            Log.w(EngineHost.TAG, "Erlaubte Seiten nicht lesbar", e);
        }
    }

    /** May this page be shown here and use the wallet: a known one, or one the user let in. */
    private boolean hasWallet(Uri url) {
        if (isWalletSite(url)) return true;
        String name = url.getHost();
        boolean usual = url.getPort() == -1 || url.getPort() == 443;
        return "https".equals(url.getScheme()) && usual && name != null && allowed.contains(name.toLowerCase(java.util.Locale.ROOT));
    }

    static boolean supported() {
        return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
    }

    /** Sites of the bar's list (the same as the app's dialog "Browser"): name and address. */
    private static final String[][] SITES = {
            {"Aero", "https://aero.xyz"},
            {"Uniswap", "https://app.uniswap.org"},
            {"PancakeSwap", "https://pancake.xyz"},
            {"SushiSwap", "https://www.sushi.com"},
            {"QuickSwap", "https://quickswap.exchange"},
            {"Camelot", "https://app.camelot.exchange"},
            {"Pharaoh", "https://www.phar.gg"},
            {"Ramses", "https://www.ramses.xyz"},
            {"Blackhole", "https://blackhole.xyz"},
            {"Thena", "https://thena.fi"},
            {"up.", "https://www.up33.io"},
            {"Fables", "https://www.fables.fi"},
            {"Fluxion", "https://app.fluxion.network"},
            {"Project X (HyperEVM)", "https://www.prjx.com"},
            {"HyperSwap (HyperEVM)", "https://app.hyperswap.exchange"},
            {"Nest (HyperEVM)", "https://app.usenest.xyz"},
            {"KittenSwap (HyperEVM)", "https://app.kittenswap.finance"},
            {"Hybra (HyperEVM)", "https://www.hybra.finance"},
            {"Supernova (Ethereum)", "https://supernova.xyz"},
            {"Alandale (Robinhood Chain)", "https://app.alandale.xyz"},
            {"Orca (Solana)", "https://www.orca.so"},
            {"Raydium (Solana)", "https://raydium.io"},
            {"Jupiter (Solana)", "https://jup.ag"},
            {"DefiLlama Yields", "https://defillama.com/yields"},
            {"LlamaSwap", "https://swap.defillama.com/"},
    };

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

    @SuppressLint({"SetJavaScriptEnabled", "RequiresFeature"})
    void open(Activity activity, ViewGroup parent, String url) {
        Uri target = Uri.parse(url);
        if (!hasWallet(target)) {
            openOutside(activity, target);
            return;
        }
        // the wallet is put into pages when the browser is made: a page let in just now needs a new one
        if (root != null && !open.equals(allowed)) close();
        if (root != null) {
            web.loadUrl(url);
            return;
        }
        if (!supported()) {
            Toast.makeText(activity, "Der Browser braucht eine neuere „Android System WebView“. Bitte im Play Store aktualisieren.",
                    Toast.LENGTH_LONG).show();
            host.evaluate("window.aeroApp&&window.aeroApp.onBrowserClosed&&window.aeroApp.onBrowserClosed()");
            return;
        }
        String script = inpageScript(activity);
        if (script == null) return;

        root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BACKGROUND);
        root.setClickable(true); // nothing reaches the app page below

        LinearLayout bar = new LinearLayout(activity);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(BAR);
        bar.setPadding(dp(activity, 4), 0, dp(activity, 4), 0);
        Button close = barButton(activity, "✕", "Browser schließen");
        close.setOnClickListener(v -> close());
        Button back = barButton(activity, "←", "Zurück");
        back.setOnClickListener(v -> {
            if (web != null && web.canGoBack()) web.goBack();
        });
        Button reload = barButton(activity, "↻", "Neu laden");
        reload.setOnClickListener(v -> {
            if (web != null) web.reload();
        });
        Button sites = barButton(activity, "☰", "Andere Seite öffnen");
        sites.setOnClickListener(v -> chooseSite(activity));
        address = new TextView(activity);
        address.setTextColor(TEXT);
        address.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        address.setSingleLine(true);
        address.setEllipsize(android.text.TextUtils.TruncateAt.END);
        address.setText(activity.getString(R.string.browser_address_secure, target.getHost()));
        LinearLayout.LayoutParams fill = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        fill.leftMargin = dp(activity, 6);
        bar.addView(close);
        bar.addView(address, fill);
        bar.addView(back);
        bar.addView(reload);
        bar.addView(sites);
        root.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 52)));

        progress = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 3)));

        web = new WebView(activity);
        web.setBackgroundColor(BACKGROUND);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // aero.xyz keeps the connection to the wallet in localStorage
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        Set<String> origins = new HashSet<>(ORIGINS);
        for (String name : allowed) origins.add("https://" + name);
        open.clear();
        open.addAll(allowed);
        WebViewCompat.addWebMessageListener(web, "aeroWallet", origins, this::onMessage);
        WebViewCompat.addDocumentStartJavaScript(web, script, origins);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int value) {
                if (progress == null) return;
                progress.setProgress(value);
                progress.setVisibility(value >= 100 ? View.INVISIBLE : View.VISIBLE);
            }
        });
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        parent.addView(root, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.requestFocus();
        web.loadUrl(url);
    }

    /** The list of the bar's button: another site with the wallet, in the same browser. */
    private void chooseSite(Activity activity) {
        String[] names = new String[SITES.length];
        for (int i = 0; i < SITES.length; i++) names[i] = SITES[i][0];
        new AlertDialog.Builder(activity, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Seite öffnen")
                .setItems(names, (chosen, which) -> {
                    if (web != null) web.loadUrl(SITES[which][1]);
                })
                .setNegativeButton("Abbrechen", null)
                .show();
    }

    /** Closes the browser; open requests of the page are not answered any more. */
    void close() {
        if (root == null) return;
        answerDialog(false);
        replies.clear();
        ViewParent parent = root.getParent();
        if (parent instanceof ViewGroup) ((ViewGroup) parent).removeView(root);
        WebView view = web;
        root = null;
        web = null;
        address = null;
        progress = null;
        if (view != null) {
            view.stopLoading();
            view.destroy();
        }
        host.evaluate("window.aeroApp&&window.aeroApp.onBrowserClosed&&window.aeroApp.onBrowserClosed()");
    }

    /** Back button: closes a dialog, goes back a page or closes the browser. False if the browser is not open. */
    boolean back() {
        if (root == null) return false;
        if (dialog != null) {
            answerDialog(false);
        } else if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            close();
        }
        return true;
    }

    // ---------------------------------------------------------------- wallet requests

    private void onMessage(WebView view, WebMessageCompat message, Uri origin, boolean mainFrame, JavaScriptReplyProxy reply) {
        String data = message.getData();
        if (data == null || view != web) return;
        if (!mainFrame || !hasWallet(origin)) {
            post(reply, error(data, 4100, "Die Wallet gibt es nur auf den Seiten von aero.xyz, app.uniswap.org, PancakeSwap, sushi.com, QuickSwap, Camelot, Pharaoh, Ramses, Blackhole, Thena, up., Fables, Fluxion, Project X, HyperSwap, Nest, KittenSwap, Hybra, Supernova, Alandale, Orca, Raydium, Jupiter und DefiLlama selbst."));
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
        if (activity == null || root == null) {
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
    }

    private void finishDialog(int id, boolean approved) {
        if (dialog == null || dialogId != id) return;
        dialog = null;
        host.confirmAnswer(id, approved);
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

    private String inpageScript(Activity activity) {
        if (inpage != null) return inpage;
        try (InputStream in = activity.getAssets().open("web/inpage.js")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            inpage = new String(out.toByteArray(), StandardCharsets.UTF_8);
            return inpage;
        } catch (IOException e) {
            Log.e(EngineHost.TAG, "inpage.js fehlt", e);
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
        if (!"https".equals(url.getScheme()) && !"http".equals(url.getScheme())) return;
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(activity, "Kein Browser zum Öffnen des Links gefunden.", Toast.LENGTH_SHORT).show();
        }
    }

    private static Button barButton(Activity activity, String text, String description) {
        Button button = new Button(activity, null, android.R.attr.borderlessButtonStyle);
        button.setText(text);
        button.setTextColor(TEXT);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        button.setContentDescription(description);
        button.setMinWidth(dp(activity, 44));
        button.setMinimumWidth(dp(activity, 44));
        button.setPadding(0, 0, 0, 0);
        button.setAllCaps(false);
        button.setBackgroundColor(Color.TRANSPARENT);
        return button;
    }

    private static int dp(Activity activity, int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!request.isForMainFrame()) return false;
            if (hasWallet(url)) return false;
            // other sites (docs, explorers, socials) in the phone's browser, without the wallet
            Activity activity = host.activity();
            if (activity != null) openOutside(activity, url);
            // the first page went elsewhere at once (a redirect to another site): the browser has nothing to show, so
            // the app is back on the screen afterwards, not an empty browser that has to be closed by hand
            if (view.copyBackForwardList().getSize() == 0) view.post(() -> {
                if (web == view) close();
            });
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (address != null && url != null) {
                Uri uri = Uri.parse(url);
                String site = uri.getHost() == null ? url : uri.getHost();
                address.setText(view.getContext().getString(
                        hasWallet(uri) ? R.string.browser_address_secure : R.string.browser_address, site));
            }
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
}

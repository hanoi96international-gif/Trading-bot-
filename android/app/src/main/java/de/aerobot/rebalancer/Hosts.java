package de.aerobot.rebalancer;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Names of sites for the wallet browser, plain Java (tested on the build machine, src/test): what the user typed as an
 * address, whether a name is on a list with all its parent names, and the trackers the browser does not load.
 */
final class Hosts {
    private Hosts() {}

    /** Why a page did not open, in words, with what helps. `code`: WebViewClient.ERROR_… (no Android here: tested on the build machine). */
    static String whyNot(int code, String host) {
        switch (code) {
            case -2:
                return host + " gibt es nicht, oder das Handy hat gerade kein Internet. Prüfe die Adresse und deine Verbindung.";
            case -8:
                return host + " hat zu lange nicht geantwortet. Lade die Seite später noch einmal.";
            case -9:
                return host + " leitet endlos im Kreis weiter. Das liegt an der Seite.";
            case -11:
                return "Mit " + host + " kam keine sichere Verbindung zustande. In einem offenen WLAN hilft oft mobiles Netz.";
            case -15:
                return host + " nimmt gerade keine weiteren Anfragen an. Lade die Seite später noch einmal.";
            default:
                return host + " antwortet nicht. Prüfe die Adresse und deine Verbindung.";
        }
    }

    /**
     * Companies that follow people over many sites. A page works without them. (Not blocked as the page itself.) Services
     * a page asks what it may show before it starts (statsig, posthog, consent windows) are left out on purpose.
     */
    private static final Set<String> TRACKERS = new HashSet<>(Arrays.asList(
            "google-analytics.com", "analytics.google.com", "googletagmanager.com", "googletagservices.com",
            "googleadservices.com", "googlesyndication.com", "doubleclick.net", "adservice.google.com",
            "facebook.net", "connect.facebook.net", "pixel.facebook.com", "ads-twitter.com", "analytics.twitter.com",
            "static.ads-twitter.com", "ads.linkedin.com", "snap.licdn.com", "analytics.tiktok.com", "sc-static.net",
            "hotjar.com", "hotjar.io", "clarity.ms", "bat.bing.com", "mouseflow.com", "fullstory.com", "luckyorange.com",
            "crazyegg.com", "smartlook.com", "inspectlet.com", "logrocket.io", "lr-in-prod.com", "mixpanel.com", "mxpnl.com",
            "amplitude.com", "segment.io", "segment.com", "heapanalytics.com", "heap.io", "matomo.cloud", "quantserve.com",
            "scorecardresearch.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "adnxs.com", "rubiconproject.com",
            "pubmatic.com", "openx.net", "casalemedia.com", "adsrvr.org", "demdex.net", "omtrdc.net", "branch.io",
            "app-measurement.com", "appsflyer.com", "adjust.com", "kochava.com", "yandex.ru", "mc.yandex.ru",
            "hs-analytics.net", "hs-scripts.com", "hubspot.com", "intercomcdn.com", "klaviyo.com", "onesignal.com",
            "addthis.com", "sharethis.com", "zoominfo.com", "6sc.co", "spindl.xyz", "cookie3.co", "plausible.io",
            "rudderstack.com", "newrelic.com", "nr-data.net"));

    /** 64 bits of a name (FNV-1a): a list of names as numbers takes a tenth of the space. */
    static long hash(String name) {
        long hash = 0xcbf29ce484222325L;
        for (int i = 0; i < name.length(); i++) {
            hash ^= name.charAt(i);
            hash *= 0x100000001b3L;
        }
        return hash;
    }

    /** Lower case, without the dot at the end; null for what is no public name (an address of numbers, "localhost"). */
    static String clean(String host) {
        if (host == null) return null;
        String name = host.toLowerCase(Locale.ROOT);
        while (name.endsWith(".")) name = name.substring(0, name.length() - 1);
        if (name.length() < 4 || name.length() > 253) return null;
        // (by hand: the lists have half a million names, a pattern for each took a phone many seconds)
        boolean dot = false;
        boolean letter = false;
        char before = '.';
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c == '.') {
                if (before == '.') return null;
                dot = true;
            } else if (c >= 'a' && c <= 'z' || c == '-' || c == '_') letter = true;
            else if (c < '0' || c > '9') return null;
            before = c;
        }
        return dot && letter ? name : null;
    }

    /** Is the name or one of the names above it (a.b.example.org: b.example.org, example.org) in the sorted list? */
    static boolean listed(long[] sorted, String host) {
        String name = clean(host);
        if (name == null) return false;
        while (name.indexOf('.') > 0) {
            if (Arrays.binarySearch(sorted, hash(name)) >= 0) return true;
            name = name.substring(name.indexOf('.') + 1);
        }
        return false;
    }

    /** Places where anybody can put a page: one of them on a list means its pages, not all of them. */
    private static final Set<String> SHARED = new HashSet<>(Arrays.asList(
            "r2.dev", "cf-ipfs.com", "pages.dev", "workers.dev", "vercel.app", "netlify.app", "github.io", "web.app",
            "firebaseapp.com", "webflow.io", "ipfs.io", "dweb.link", "eth.limo", "eth.link", "gitbook.io", "notion.site",
            "herokuapp.com", "blogspot.com", "wixsite.com", "framer.app", "framer.website", "surge.sh", "onrender.com",
            "replit.app", "repl.co", "glitch.me", "weebly.com", "godaddysites.com", "square.site", "typedream.app",
            "amplifyapp.com", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "s3.amazonaws.com", "carrd.co",
            "linktr.ee", "sites.google.com", "docs.google.com", "google.com", "github.com", "medium.com", "t.me",
            "co.uk", "com.br", "co.in", "us.com", "eu.com", "uk.com"));

    /**
     * An entry of a list of fraud pages as it is kept: a name ("evil.org") or a name with a path ("sites.google.com/view/x").
     * Null for one that would block a whole place where anybody can put a page, or that is none.
     */
    static String entry(String line) {
        if (line == null) return null;
        String text = line.trim().toLowerCase(Locale.ROOT);
        int slash = text.indexOf('/');
        String name = clean(slash < 0 ? text : text.substring(0, slash));
        if (name == null) return null;
        String path = slash < 0 ? "" : text.substring(slash);
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        if (path.isEmpty()) return SHARED.contains(name) ? null : name;
        return name + path;
    }

    /** The page or its site in the sorted list: by its name and the names above it, and by the beginning of its path. */
    static boolean listed(long[] sorted, String host, String path) {
        if (listed(sorted, host)) return true;
        String name = clean(host);
        if (name == null || path == null) return false;
        String text = path.toLowerCase(Locale.ROOT);
        int parts = 0;
        for (int i = 1; i <= text.length() && parts < 5; i++) {
            if (i < text.length() && text.charAt(i) != '/') continue;
            parts++;
            if (Arrays.binarySearch(sorted, hash(name + text.substring(0, i))) >= 0) return true;
        }
        return false;
    }

    /** Does this request of a page to the wallet end in a question to the user (a transaction, a signature)? */
    static boolean asks(String method) {
        String name = method == null ? "" : method.toLowerCase(Locale.ROOT);
        return name.contains("sign") || name.contains("send");
    }

    /** What the WebView calls itself, as the same browser on a computer would. */
    static String desktopAgent(String usual) {
        java.util.regex.Matcher version = java.util.regex.Pattern.compile("Chrome/([0-9.]+)").matcher(usual == null ? "" : usual);
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + (version.find() ? version.group(1) : "140.0.0.0") + " Safari/537.36";
    }

    /** A tracker loaded by another site (its own page may be looked at). */
    static boolean tracker(String host, String page) {
        String name = clean(host);
        if (name == null) return false;
        String own = clean(page);
        while (name.indexOf('.') > 0) {
            if (TRACKERS.contains(name)) return own == null || !(own.equals(name) || own.endsWith("." + name));
            name = name.substring(name.indexOf('.') + 1);
        }
        return false;
    }

    /**
     * The https address of what was typed ("aero.xyz", "http://a.org/x", "https://a.org"); null when it is none. Words
     * are not searched for on purpose: copies of known sites buy themselves the first places in searches.
     */
    static String address(String typed) {
        if (typed == null) return null;
        String text = typed.trim();
        if (text.isEmpty() || text.matches(".*\\s.*")) return null;
        if (text.regionMatches(true, 0, "http://", 0, 7)) text = text.substring(7);
        else if (text.regionMatches(true, 0, "https://", 0, 8)) text = text.substring(8);
        else if (text.matches("(?i)[a-z][a-z0-9+.-]*:(?![0-9]).*")) return null;
        int end = text.length();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '/' || c == '?' || c == '#') {
                end = i;
                break;
            }
        }
        String host = text.substring(0, end);
        // "aero.xyz@evil.org" is evil.org: such addresses only serve to deceive
        if (host.indexOf('@') >= 0) return null;
        if (host.endsWith(":443")) host = host.substring(0, host.length() - 4);
        if (host.indexOf(':') >= 0) return null;
        String ascii;
        try {
            ascii = java.net.IDN.toASCII(host, java.net.IDN.ALLOW_UNASSIGNED);
        } catch (IllegalArgumentException e) {
            return null;
        }
        String name = clean(ascii);
        return name == null ? null : "https://" + name + (end == text.length() ? "/" : (text.charAt(end) == '/' ? "" : "/") + text.substring(end));
    }
}

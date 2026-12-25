package de.aerobot.rebalancer;

import java.io.File;

/**
 * What the WebView writes down by itself while pages are open in the wallet browser. Cookies, stored data and the cache
 * go when the browser is closed ({@link BrowserPane}); its log of the tabs' storage names the pages until its files are
 * taken away, and that is possible only while no WebView has them open: at the start of the process.
 */
final class Traces {
    private Traces() {}

    /** @param webview the folder of the WebView, with one folder for each profile */
    static void sweep(File webview) {
        File[] profiles = webview.listFiles(File::isDirectory);
        if (profiles == null) return;
        for (File profile : profiles) delete(new File(profile, "Session Storage"));
    }

    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        // (one that cannot be deleted now is tried again at the next start)
        boolean ignored = file.delete();
    }
}

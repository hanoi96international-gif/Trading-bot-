package de.aerobot.rebalancer;

import java.io.File;

/**
 * What pages of the wallet browser leave in the files of the WebView. Closing the browser deletes it ({@link
 * BrowserPane}), with two exceptions, which go at the start of the process, before a WebView has the files open: the log
 * of the tabs' storage, which names the pages as long as the WebView runs, and everything of a browser that was killed
 * while a page was open. The app itself keeps nothing there.
 */
final class Traces {
    /** What a page can leave in a profile. */
    private static final String[] LEFT = {
        "Cookies", "Cookies-journal", "Network", "Local Storage", "IndexedDB", "WebStorage", "Service Worker", "databases", "File System", "blob_storage", "Web Data", "Web Data-journal",
    };
    private static final String GOING = "weg-";

    private Traces() {}

    /**
     * @param webview the folder of the WebView, with one folder for each profile
     * @param cache the folder for the app's temporary files
     * @param killed pages were open when the process ended
     */
    static void sweep(File webview, File cache, boolean killed) {
        File[] profiles = webview.listFiles(File::isDirectory);
        if (profiles != null) {
            for (File profile : profiles) {
                delete(new File(profile, "Session Storage"));
                if (killed) for (String name : LEFT) delete(new File(profile, name));
            }
        }
        // the cache can be large: put aside at once, deleted beside the start of the app
        if (killed) {
            boolean ignored = new File(cache, "WebView").renameTo(new File(cache, GOING + System.nanoTime()));
        }
        File[] going = cache.listFiles((folder, name) -> name.startsWith(GOING));
        if (going == null || going.length == 0) return;
        Thread cleaner = new Thread(() -> {
            for (File folder : going) delete(folder);
        }, "Spuren");
        cleaner.setPriority(Thread.MIN_PRIORITY);
        cleaner.start();
    }

    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        // (one that cannot be deleted now is tried again at the next start)
        boolean ignored = file.delete();
    }
}

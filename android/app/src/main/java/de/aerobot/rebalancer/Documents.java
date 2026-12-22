package de.aerobot.rebalancer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Text files the user saves or opens (the app's backup, the history as a table): Android's own file dialog chooses the
 * place, the app gets no permission for any other file. One dialog at a time; the page is answered through
 * window.__aeroHttp: 200 done (with the text when opened), 204 when the user went back. Main thread, files in the
 * background.
 */
final class Documents {
    private static final int SAVE_REQUEST = 71;
    private static final int OPEN_REQUEST = 72;
    private static final int MAX_BYTES = 64 * 1024 * 1024;

    /** The request the open dialog belongs to (0: none) and what it saves. */
    private static int pending;
    private static String content;

    private Documents() {}

    static void save(EngineHost host, int id, String name, String mime, String text) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime)
                .putExtra(Intent.EXTRA_TITLE, name);
        start(host, id, intent, SAVE_REQUEST, text);
    }

    static void open(EngineHost host, int id) {
        // any type: file managers and clouds give a file of an own ending all kinds of types
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        start(host, id, intent, OPEN_REQUEST, null);
    }

    @SuppressWarnings("deprecation")
    private static void start(EngineHost host, int id, Intent intent, int request, String text) {
        Activity activity = host.activity();
        if (activity == null) {
            host.httpAnswer(id, 0, null, "Die App ist nicht offen.");
            return;
        }
        // a dialog that never answered (the app was closed under it) does not block the next one
        if (pending != 0) host.httpAnswer(pending, 204, "", null);
        pending = id;
        content = text;
        try {
            activity.startActivityForResult(intent, request);
        } catch (ActivityNotFoundException e) {
            pending = 0;
            content = null;
            host.httpAnswer(id, 0, null, "Auf diesem Handy fehlt die Dateiauswahl.");
        }
    }

    /** The dialog closed; false if it was another one. */
    static boolean onActivityResult(EngineHost host, int request, int result, Intent data) {
        if (request != SAVE_REQUEST && request != OPEN_REQUEST) return false;
        int id = pending;
        String text = content;
        pending = 0;
        content = null;
        if (id == 0) return true;
        Uri uri = result == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) {
            host.httpAnswer(id, 204, "", null);
            return true;
        }
        new Thread(() -> {
            try {
                if (request == SAVE_REQUEST) {
                    write(host, uri, text == null ? "" : text);
                    host.httpAnswer(id, 200, "", null);
                } else {
                    host.httpAnswer(id, 200, read(host, uri), null);
                }
            } catch (IOException | RuntimeException e) {
                Log.w(EngineHost.TAG, "Datei", e);
                host.httpAnswer(id, 0, null, request == SAVE_REQUEST
                        ? "Die Datei ließ sich nicht schreiben." : "Die Datei ließ sich nicht lesen.");
            }
        }, "documents").start();
        return true;
    }

    private static void write(EngineHost host, Uri uri, String text) throws IOException {
        // "wt": a file that is replaced may have been longer
        try (OutputStream out = host.app().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("kein Zugriff");
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static String read(EngineHost host, Uri uri) throws IOException {
        try (InputStream in = host.app().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("kein Zugriff");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            for (int n; (n = in.read(buffer)) > 0; ) {
                if (out.size() + n > MAX_BYTES) throw new IOException("zu groß");
                out.write(buffer, 0, n);
            }
            return out.toString("UTF-8");
        }
    }
}

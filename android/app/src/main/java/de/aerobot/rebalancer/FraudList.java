package de.aerobot.rebalancer;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.util.AtomicFile;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Known fraud pages for the wallet browser: the public lists of MetaMask and ScamSniffer (together about 480,000 on
 * 24.12.2026), fetched from GitHub once a day and compared on the phone. Nobody learns which page is opened. Kept as
 * sorted 64-bit hashes (4 MB). Any thread.
 */
final class FraudList {
    private static final String[] SOURCES = {
            "https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json",
            "https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/domains.json",
    };
    private static final int FORMAT = 1;
    private static final long REFRESH_MS = 24 * 3_600_000L;
    /** Over mobile data less often: one round is 3.6 MB (24.12.2026, compressed). */
    private static final long REFRESH_MOBILE_MS = 4 * REFRESH_MS;
    private static final long RETRY_MS = 15 * 60_000L;
    /** Without any list (the app was started without a network) it is tried again this soon, then after twice the time. */
    private static final long MISSING_MS = 10_000L;
    /** … but never later than this: somebody may be waiting in front of a page for it. */
    private static final long MISSING_MOST_MS = 120_000L;
    /** A list that is much shorter came broken, one that is much longer is no such list. */
    private static final int LEAST = 20_000;
    private static final int MOST = 2_000_000;
    private static final ScheduledExecutorService WORK = Executors.newSingleThreadScheduledExecutor();

    /** One sorted array for each source; empty until it is read. */
    private static final long[][] LISTS = new long[SOURCES.length][0];
    private static final long[] READ_AT = new long[SOURCES.length];
    private static boolean loaded;
    private static long triedAt;
    private static long wait = MISSING_MS;
    /** Another try is planned. Only used on the thread of WORK. */
    private static boolean planned;
    /** Who wants to know of a new list. */
    private static volatile Runnable listener = () -> {};

    private FraudList() {}

    /** Reads the kept lists and fetches them again when they are a day old. `changed` (null: as before) runs when there is something new. */
    static void prepare(Context context, Runnable changed) {
        Context app = context.getApplicationContext();
        if (changed != null) listener = changed;
        WORK.execute(() -> refresh(app));
    }

    private static void refresh(Context app) {
        boolean first = false;
        synchronized (FraudList.class) {
            if (!loaded) {
                loaded = true;
                first = true;
            }
        }
        if (first) {
            for (int i = 0; i < SOURCES.length; i++) load(app, i);
            if (count() > 0) listener.run();
        }
        long now = System.currentTimeMillis();
        if (count() > 0 && now - triedAt < RETRY_MS) return;
        boolean news = false;
        ConnectivityManager network = app.getSystemService(ConnectivityManager.class);
        long age = network != null && network.isActiveNetworkMetered() ? REFRESH_MOBILE_MS : REFRESH_MS;
        for (int i = 0; i < SOURCES.length; i++) {
            if (now - readAt(i) < age) continue;
            triedAt = now;
            news |= fetch(app, i);
        }
        if (news) listener.run();
        if (count() > 0 || planned) return;
        planned = true;
        WORK.schedule(() -> {
            planned = false;
            refresh(app);
        }, wait, TimeUnit.MILLISECONDS);
        wait = Math.min(wait * 2, MISSING_MOST_MS);
    }

    static synchronized boolean has(String host, String path) {
        for (long[] list : LISTS) if (list.length > 0 && Hosts.listed(list, host, path)) return true;
        return false;
    }

    static synchronized int count() {
        int sum = 0;
        for (long[] list : LISTS) sum += list.length;
        return sum;
    }

    /** When the older of the two was fetched (0: one of them never was). */
    static synchronized long updatedAt() {
        long oldest = Long.MAX_VALUE;
        for (long at : READ_AT) oldest = Math.min(oldest, at);
        return oldest;
    }

    private static synchronized long[] list(int source) {
        return LISTS[source];
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("betrugsliste", Context.MODE_PRIVATE);
    }

    private static synchronized long readAt(int source) {
        return READ_AT[source];
    }

    private static synchronized void keep(int source, long[] list, long at) {
        LISTS[source] = list;
        READ_AT[source] = at;
    }

    private static AtomicFile file(Context context, int source) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "betrug-" + source + ".bin"));
    }

    private static void load(Context context, int source) {
        try {
            ByteBuffer data = ByteBuffer.wrap(file(context, source).readFully());
            if (data.getInt() != FORMAT) return;
            long at = data.getLong();
            int count = data.getInt();
            if (count < LEAST || count > MOST || data.remaining() != count * 8) return;
            long[] list = new long[count];
            data.asLongBuffer().get(list);
            keep(source, list, at);
        } catch (FileNotFoundException e) {
            // the first time
        } catch (IOException | RuntimeException e) {
            Log.w(EngineHost.TAG, "Betrugsliste nicht lesbar", e);
        }
    }

    private static boolean fetch(Context context, int source) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(SOURCES[source]).openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(60_000);
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "ConanMoney");
            long[] known = list(source);
            String tag = prefs(context).getString("etag-" + source, null);
            if (tag != null && known.length > 0) connection.setRequestProperty("If-None-Match", tag);
            if (connection.getResponseCode() == HttpURLConnection.HTTP_NOT_MODIFIED) {
                long now = System.currentTimeMillis();
                keep(source, known, now);
                save(context, source, known, now);
                return false;
            }
            if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
            long[] list;
            try (InputStream in = new BufferedInputStream(connection.getInputStream(), 1 << 16)) {
                list = read(in);
            }
            if (list.length < LEAST) throw new IOException("nur " + list.length + " Einträge");
            long now = System.currentTimeMillis();
            keep(source, list, now);
            try {
                save(context, source, list, now);
                prefs(context).edit().putString("etag-" + source, connection.getHeaderField("ETag")).apply();
            } catch (IOException e) {
                // (no space: it protects until the app ends)
                Log.w(EngineHost.TAG, "Betrugsliste nicht gespeichert", e);
            }
            return true;
        } catch (IOException | RuntimeException e) {
            Log.w(EngineHost.TAG, "Betrugsliste " + source + " nicht geladen: " + e.getMessage());
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /** ["evil.org", …] or {"blacklist": ["evil.org", …], …}. */
    private static long[] read(InputStream in) throws IOException {
        long[] hashes = new long[1 << 17];
        int count = 0;
        try (JsonReader reader = new JsonReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            boolean found = reader.peek() == JsonToken.BEGIN_ARRAY;
            if (!found) {
                reader.beginObject();
                while (reader.hasNext()) {
                    if ("blacklist".equals(reader.nextName()) && reader.peek() == JsonToken.BEGIN_ARRAY) {
                        found = true;
                        break;
                    }
                    reader.skipValue();
                }
            }
            if (!found) throw new IOException("keine Liste");
            reader.beginArray();
            while (reader.hasNext()) {
                if (reader.peek() != JsonToken.STRING) {
                    reader.skipValue();
                    continue;
                }
                String entry = Hosts.entry(reader.nextString());
                if (entry == null) continue;
                if (count >= MOST) throw new IOException("zu viele Einträge");
                if (count == hashes.length) hashes = Arrays.copyOf(hashes, count * 2);
                hashes[count++] = Hosts.hash(entry);
            }
        }
        long[] list = Arrays.copyOf(hashes, count);
        Arrays.sort(list);
        return list;
    }

    private static void save(Context context, int source, long[] list, long at) throws IOException {
        ByteBuffer data = ByteBuffer.allocate(16 + list.length * 8);
        data.putInt(FORMAT).putLong(at).putInt(list.length);
        data.asLongBuffer().put(list);
        AtomicFile file = file(context, source);
        FileOutputStream out = file.startWrite();
        try {
            out.write(data.array());
            file.finishWrite(out);
        } catch (IOException e) {
            file.failWrite(out);
            throw e;
        }
    }
}

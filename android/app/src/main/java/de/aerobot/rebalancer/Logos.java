package de.aerobot.rebalancer;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Logos of tokens, chains and DEXes the app does not bundle: the page asks for /logo?src=…&src=… (img-src 'self'),
 * this side fetches the first source that answers with a picture, keeps it in the cache folder and serves it. Only
 * the logo hosts below are asked; the page itself still reaches nothing on the internet.
 */
final class Logos {
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
            "raw.githubusercontent.com",
            "token-icons.llamao.fi",
            "icons.llamao.fi",
            "assets.relay.link",
            "coin-images.coingecko.com",
            "assets.coingecko.com",
            "static.datapi.jup.ag"));
    private static final int MAX_BYTES = 400 * 1024;
    private static final int MAX_SOURCES = 3;
    /** A logo no source has is asked for again after this time. */
    private static final long MISSING_MS = 24L * 60 * 60 * 1000;
    /** A cached logo is fetched again after this time (projects change their logos rarely). */
    private static final long KEEP_MS = 30L * 24 * 60 * 60 * 1000;

    private Logos() {}

    static WebResourceResponse serve(Context context, Uri url) {
        List<String> sources = url.getQueryParameters("src");
        if (sources == null || sources.isEmpty()) return missing();
        File dir = new File(context.getCacheDir(), "logos");
        if (!dir.isDirectory() && !dir.mkdirs()) return missing();
        String key = hash(String.join("\n", sources));
        File file = new File(dir, key);
        File none = new File(dir, key + ".none");
        long now = System.currentTimeMillis();
        if (file.isFile() && now - file.lastModified() < KEEP_MS) return fromFile(file);
        if (none.isFile() && now - none.lastModified() < MISSING_MS) return missing();
        for (int i = 0; i < sources.size() && i < MAX_SOURCES; i++) {
            Fetched fetched = fetch(sources.get(i));
            if (fetched == null) continue;
            keep(file, fetched);
            //noinspection ResultOfMethodCallIgnored
            none.delete();
            return image(fetched.type, fetched.bytes);
        }
        // an old copy is better than nothing when the sources do not answer right now
        if (file.isFile()) return fromFile(file);
        try {
            //noinspection ResultOfMethodCallIgnored
            none.createNewFile();
            //noinspection ResultOfMethodCallIgnored
            none.setLastModified(now);
        } catch (IOException e) {
            // asked again next time
        }
        return missing();
    }

    /** Type in the first line, then the picture; written beside and moved, so that nobody reads half of one. */
    static void keep(File file, Fetched fetched) {
        File part = new File(file.getPath() + "." + System.nanoTime() + ".part");
        try {
            try (FileOutputStream out = new FileOutputStream(part)) {
                out.write(fetched.type.getBytes(StandardCharsets.UTF_8));
                out.write('\n');
                out.write(fetched.bytes);
            }
            if (part.renameTo(file)) return;
        } catch (IOException e) {
            // shown this time, fetched again next time
        }
        //noinspection ResultOfMethodCallIgnored
        part.delete();
    }

    static final class Fetched {
        final String type;
        final byte[] bytes;

        Fetched(String type, byte[] bytes) {
            this.type = type;
            this.bytes = bytes;
        }
    }

    private static Fetched fetch(String source) {
        HttpURLConnection connection = null;
        try {
            URL target = new URL(source);
            if (!"https".equals(target.getProtocol()) || !HOSTS.contains(target.getHost())) return null;
            connection = (HttpURLConnection) target.openConnection();
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(8000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent", "AeroBot");
            connection.setRequestProperty("Accept", "image/webp,image/png,image/svg+xml,image/*");
            if (connection.getResponseCode() != 200) return null;
            String type = connection.getContentType();
            if (type == null) return null;
            type = type.split(";")[0].trim().toLowerCase(Locale.ROOT); // MIME types are ASCII
            if (!type.equals("image/png") && !type.equals("image/webp") && !type.equals("image/jpeg")
                    && !type.equals("image/svg+xml") && !type.equals("image/gif")) return null;
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[16 * 1024];
                int total = 0;
                for (int n; (n = in.read(buffer)) > 0; ) {
                    total += n;
                    if (total > MAX_BYTES) return null;
                    out.write(buffer, 0, n);
                }
                return total > 0 ? new Fetched(type, out.toByteArray()) : null;
            }
        } catch (Exception e) {
            if (connection != null) connection.disconnect();
            return null;
        }
    }

    static WebResourceResponse fromFile(File file) {
        try (FileInputStream in = new FileInputStream(file)) {
            byte[] all = new byte[(int) file.length()];
            int read = 0;
            for (int n; read < all.length && (n = in.read(all, read, all.length - read)) > 0; ) read += n;
            int newline = 0;
            while (newline < read && all[newline] != '\n') newline++;
            if (newline >= read) return missing();
            String type = new String(all, 0, newline, StandardCharsets.UTF_8);
            return image(type, Arrays.copyOfRange(all, newline + 1, read));
        } catch (IOException e) {
            return missing();
        }
    }

    static WebResourceResponse image(String type, byte[] bytes) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "max-age=86400");
        headers.put("X-Content-Type-Options", "nosniff");
        // an SVG shown by <img> runs no script; this keeps it so if it is ever opened on its own
        headers.put("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
        return new WebResourceResponse(type, null, 200, "OK", headers, new ByteArrayInputStream(bytes));
    }

    static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(),
                new ByteArrayInputStream(new byte[0]));
    }

    static String hash(String text) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < 16; i++) out.append(String.format(Locale.ROOT, "%02x", digest[i]));
            return out.toString();
        } catch (NoSuchAlgorithmException e) {
            return Integer.toHexString(text.hashCode());
        }
    }
}

package de.aerobot.rebalancer;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Locale;

/**
 * Pictures of NFTs: the page asks for /bild?src=… (img-src 'self'), this side fetches it from IPFS or Arweave
 * (Gateways), makes it small (many are drawn for a wall) and keeps the small one. Films and anything that is no
 * picture have none; the page says so.
 */
final class Pictures {
    private static final int MAX_BYTES = 24 * 1024 * 1024;
    /** Largest drawing (SVG) that is kept as it is. */
    private static final int MAX_DRAWING = 1024 * 1024;
    /** Points of the short side: a tile and the page of one NFT on a sharp screen. */
    private static final int SIZE = 640;
    private static final long KEEP_BYTES = 60L * 1024 * 1024;

    private Pictures() {}

    static WebResourceResponse serve(Context context, Uri url) {
        String source = url.getQueryParameter("src");
        if (source == null || !Gateways.known(source)) return Logos.missing();
        File dir = new File(context.getCacheDir(), "bilder");
        if (!dir.isDirectory() && !dir.mkdirs()) return Logos.missing();
        File file = new File(dir, Logos.hash(source));
        if (file.isFile()) {
            //noinspection ResultOfMethodCallIgnored
            file.setLastModified(System.currentTimeMillis());
            return Logos.fromFile(file);
        }
        try {
            Logos.Fetched small = fetch(source);
            if (small == null) return Logos.missing();
            Logos.keep(file, small);
            tidy(dir);
            return Logos.image(small.type, small.bytes);
        } catch (Exception | OutOfMemoryError e) {
            // asked again when it is looked at next
            return Logos.missing();
        }
    }

    private static Logos.Fetched fetch(String source) throws IOException {
        HttpURLConnection connection = open(source);
        try {
            String on = Gateways.hop(source, connection.getResponseCode(), connection.getHeaderField("Location"));
            if (on != null) {
                connection.disconnect();
                connection = open(on);
            }
            if (connection.getResponseCode() != 200) return null;
            String type = connection.getContentType();
            type = type == null ? "" : type.split(";")[0].trim().toLowerCase(Locale.ROOT); // MIME types are ASCII
            // (some files come without a type of their own: the decoder knows a picture when it sees one)
            boolean drawing = type.equals("image/svg+xml");
            if (type.startsWith("video/") || type.startsWith("audio/") || type.startsWith("text/")) return null;
            byte[] bytes = read(connection.getInputStream(), drawing ? MAX_DRAWING : MAX_BYTES);
            if (bytes == null) return null;
            return drawing ? new Logos.Fetched(type, bytes) : smaller(bytes);
        } finally {
            connection.disconnect();
        }
    }

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(20_000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("User-Agent", "AeroBot");
        connection.setRequestProperty("Accept", "image/webp,image/png,image/*");
        return connection;
    }

    private static byte[] read(InputStream from, int most) throws IOException {
        try (InputStream in = from) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[32 * 1024];
            int total = 0;
            for (int n; (n = in.read(buffer)) > 0; ) {
                total += n;
                if (total > most) return null;
                out.write(buffer, 0, n);
            }
            return total > 0 ? out.toByteArray() : null;
        }
    }

    /** The picture (of a moving one: how it starts) in the size the page shows. */
    private static Logos.Fetched smaller(byte[] bytes) {
        BitmapFactory.Options look = new BitmapFactory.Options();
        look.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, look);
        if (look.outWidth <= 0 || look.outHeight <= 0) return null;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = Gateways.shrink(look.outWidth, look.outHeight, SIZE);
        Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (bitmap == null) return null;
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        boolean lossy = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
        boolean done = lossy
                ? bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSY, 82, out)
                : bitmap.compress(bitmap.hasAlpha() ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, 85, out);
        String type = lossy ? "image/webp" : bitmap.hasAlpha() ? "image/png" : "image/jpeg";
        bitmap.recycle();
        return done ? new Logos.Fetched(type, out.toByteArray()) : null;
    }

    /** The ones nobody looked at for longest go when there are too many. */
    private static synchronized void tidy(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long total = 0;
        for (File file : files) total += file.length();
        if (total <= KEEP_BYTES) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        for (File file : files) {
            if (total <= KEEP_BYTES * 3 / 4) return;
            long size = file.length();
            if (file.delete()) total -= size;
        }
    }
}

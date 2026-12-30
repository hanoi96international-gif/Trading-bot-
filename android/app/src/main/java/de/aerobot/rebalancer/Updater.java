package de.aerobot.rebalancer;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Updates of the app from its GitHub repository: reads release/version.json, downloads the APK, checks size,
 * checksum, package and signing key, and hands it to the Android installer (the user confirms there). Android
 * itself only installs an update signed with the same key as the installed app.
 */
final class Updater {
    private static final String REPO = "hanoi96international-gif/Trading-bot-";
    private static final String RAW = "https://raw.githubusercontent.com/" + REPO + "/";
    private static final String BASE = RAW + "main/release/";
    /**
     * The newest commit of main as a bare hash (GitHub API, 60 requests per hour without a token). Files under that
     * commit are new paths: raw.githubusercontent.com cannot serve them from a cache of minutes ago, as it does for
     * main right after a release.
     */
    private static final String COMMIT_URL = "https://api.github.com/repos/" + REPO + "/commits/main";
    /** The APK under a fixed name; version.json names the same file with the version in its name ("apk"). */
    private static final String APK_FILE = "aero-bot.apk";
    /** While the bot runs in the background (after its checks). */
    static final long CHECK_IN_BACKGROUND_MS = 60 * 60_000L;
    /** When the app is opened, and as long as it is on the screen. */
    static final long CHECK_ON_OPEN_MS = 5 * 60_000L;
    /** A failed look (no internet, GitHub busy) is repeated this soon, not only after the times above. */
    private static final long RETRY_MS = 60_000L;
    private static final int MAX_INFO = 64 * 1024;
    private static final long MAX_APK = 64L * 1024 * 1024;
    private static final String PREFS = "update";
    static final String ACTION_STATUS = "de.aerobot.rebalancer.UPDATE_STATUS";

    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    /** idle, checking, downloading, installing (the installer has the APK), permission (waits for the setting). */
    private static volatile String state = "idle";
    private static volatile int progress;
    private static volatile String error;
    private static volatile String message;
    /** When the installer got the APK: some installers never answer when closed, then a new try is allowed. */
    private static volatile long installingSince;
    private static final long INSTALLER_TIMEOUT_MS = 2 * 60_000L;

    private Updater() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // ---------------------------------------------------------------- for the page

    /** What the screen shows (JSON, any thread). */
    static String status(Context context) {
        SharedPreferences prefs = prefs(context);
        JSONObject json = new JSONObject();
        try {
            long current = currentCode(context);
            long latest = prefs.getLong("code", 0);
            json.put("currentCode", current);
            json.put("currentName", currentName(context));
            if (latest > 0) {
                json.put("latestCode", latest);
                json.put("latestName", prefs.getString("name", ""));
                json.put("size", prefs.getLong("size", 0));
                json.put("notes", new JSONArray(prefs.getString("notes", "[]")));
            } else {
                json.put("notes", new JSONArray());
            }
            long checked = prefs.getLong("checkedAt", 0);
            if (checked > 0) json.put("checkedAt", checked);
            json.put("available", latest > current && Build.VERSION.SDK_INT >= prefs.getInt("minSdk", 26));
            String shown = state;
            if ("installing".equals(shown) && System.currentTimeMillis() - installingSince > INSTALLER_TIMEOUT_MS) shown = "idle";
            json.put("state", shown);
            json.put("progress", progress);
            if (error != null) json.put("error", error);
            if (message != null) json.put("message", message);
        } catch (JSONException e) {
            return "{}";
        }
        return json.toString();
    }

    /**
     * Looks for a new version if the last successful look is older than `maxAgeMs`; after a failed one again after a
     * minute (any thread).
     */
    static synchronized void checkIfDue(Context context, long maxAgeMs) {
        Context app = context.getApplicationContext();
        SharedPreferences prefs = prefs(app);
        long checked = prefs.getLong("checkedAt", 0);
        long tried = prefs.getLong("triedAt", 0);
        long now = System.currentTimeMillis();
        if (!"idle".equals(state)) return;
        if (now >= checked && now - checked < maxAgeMs) return;
        if (now >= tried && now - tried < RETRY_MS) return;
        prefs.edit().putLong("triedAt", now).apply();
        WORKER.execute(() -> check(app, false));
    }

    /** "Nach Updates suchen" (any thread). */
    static void checkNow(Context context) {
        Context app = context.getApplicationContext();
        if (!"idle".equals(state) && !"permission".equals(state)) return;
        WORKER.execute(() -> check(app, true));
    }

    /** "Jetzt aktualisieren" (any thread). */
    static void install(Context context) {
        Context app = context.getApplicationContext();
        // (a look for something newer is over in a moment: the tap waits for it in the queue)
        if (!mayInstall() && !"checking".equals(state)) return;
        WORKER.execute(() -> installNow(app));
    }

    private static boolean mayInstall() {
        String now = state;
        return "idle".equals(now) || "permission".equals(now)
                || ("installing".equals(now) && System.currentTimeMillis() - installingSince > INSTALLER_TIMEOUT_MS);
    }

    /**
     * Back in the app: after the setting "Apps aus dieser Quelle installieren" the update goes on by itself. Some
     * phones end the app when that setting changes, so the request is remembered for a few minutes.
     */
    static void onResume(Context context) {
        Context app = context.getApplicationContext();
        SharedPreferences prefs = prefs(app);
        long asked = prefs.getLong("permissionAskedAt", 0);
        long now = System.currentTimeMillis();
        boolean waiting = "permission".equals(state) || (asked > 0 && now >= asked && now - asked < 10 * 60_000L);
        if (!waiting) return;
        prefs.edit().remove("permissionAskedAt").apply();
        if (app.getPackageManager().canRequestPackageInstalls()) {
            state = "idle";
            install(app);
        } else if ("permission".equals(state)) {
            state = "idle";
            error = "Ohne die Erlaubnis „Apps aus dieser Quelle installieren“ kann die App das Update nicht installieren.";
            changed(app);
        }
    }

    // ---------------------------------------------------------------- check

    /** The app to try beside the real one: an update from GitHub is the other app. */
    private static boolean trial(Context context) {
        return context.getPackageName().endsWith(".test");
    }

    private static void check(Context context, boolean manual) {
        if (trial(context)) {
            state = "idle";
            message = "Test-App: neue Versionen kommen hier nicht von selbst.";
            changed(context);
            return;
        }
        state = "checking";
        error = null;
        message = null;
        changed(context);
        try {
            String commit = latestCommit();
            String base = commit != null ? RAW + commit + "/release/" : BASE;
            byte[] bytes = download(base + "version.json?t=" + System.currentTimeMillis(), MAX_INFO, null, -1);
            JSONObject json = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            long code = json.getLong("versionCode");
            String name = json.getString("versionName");
            String sha256 = json.getString("sha256").toLowerCase(Locale.ROOT);
            long size = json.getLong("size");
            int minSdk = json.optInt("minSdk", 26);
            String apk = json.optString("apk", APK_FILE);
            if (!apk.matches("aero-bot(-[0-9A-Za-z.-]{1,30})?\\.apk")) apk = APK_FILE;
            JSONArray notes = json.optJSONArray("notes");
            if (code <= 0 || name.isEmpty() || name.length() > 40 || !sha256.matches("[0-9a-f]{64}") || size <= 0 || size > MAX_APK) {
                throw new Trouble.Own("Update-Info unvollständig");
            }
            JSONArray cleanNotes = new JSONArray();
            if (notes != null) {
                for (int i = 0; i < notes.length() && i < 12; i++) {
                    String note = notes.optString(i, "");
                    if (!note.isEmpty()) cleanNotes.put(note.length() > 300 ? note.substring(0, 300) + " …" : note);
                }
            }
            prefs(context).edit()
                    .putLong("code", code)
                    .putString("name", name)
                    .putString("sha256", sha256)
                    .putLong("size", size)
                    .putInt("minSdk", minSdk)
                    .putString("apk", apk)
                    .putString("base", base)
                    .putString("notes", cleanNotes.toString())
                    .putLong("checkedAt", System.currentTimeMillis())
                    .apply();
            long current = currentCode(context);
            if (code > current) {
                if (Build.VERSION.SDK_INT < minSdk) {
                    if (manual) message = "Version " + name + " braucht ein neueres Android als dieses Handy hat.";
                } else {
                    notifyOnce(context, code, name);
                }
            } else {
                deleteDownloads(context);
                if (manual) message = "Du hast die neueste Version (" + currentName(context) + ").";
            }
        } catch (Exception e) {
            Log.w(EngineHost.TAG, "Update-Prüfung fehlgeschlagen: " + e);
            if (manual) error = "Prüfen fehlgeschlagen: " + Trouble.describe(e);
        } finally {
            state = "idle";
            changed(context);
        }
    }

    /** One notification per new version, only while the app is not on the screen (there the page shows it). */
    private static void notifyOnce(Context context, long code, String name) {
        SharedPreferences prefs = prefs(context);
        if (prefs.getLong("notified", 0) >= code || EngineHost.get(context).visible()) return;
        prefs.edit().putLong("notified", code).apply();
        Notifications.update(context, "Update verfügbar: Conan Money " + name,
                "Zum Aktualisieren die App öffnen und oben „Jetzt aktualisieren“ tippen.", null);
    }

    // ---------------------------------------------------------------- download and install

    private static void installNow(Context context) {
        // a second tap waited behind the first one in the queue
        if (!mayInstall()) return;
        SharedPreferences prefs = prefs(context);
        long code = prefs.getLong("code", 0);
        String expected = prefs.getString("sha256", "");
        long size = prefs.getLong("size", 0);
        error = null;
        message = null;
        if (code <= currentCode(context)) {
            state = "idle";
            message = "Du hast die neueste Version (" + currentName(context) + ").";
            changed(context);
            return;
        }
        PackageManager pm = context.getPackageManager();
        if (!pm.canRequestPackageInstalls()) {
            // once: Android asks whether this app may install apps
            state = "permission";
            prefs.edit().putLong("permissionAskedAt", System.currentTimeMillis()).apply();
            changed(context);
            MAIN.post(() -> openSettings(context, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName()))));
            return;
        }
        state = "downloading";
        progress = 0;
        changed(context);
        File apk = null;
        try {
            deleteDownloads(context);
            File dir = new File(context.getCacheDir(), "update");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new Trouble.Own("Kein Platz für den Download");
            apk = new File(dir, "aero-bot-" + code + ".apk");
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (OutputStream out = new FileOutputStream(apk)) {
                String file = prefs.getString("apk", APK_FILE);
                // the APK of the same commit as its version.json (only paths of this repository)
                String base = prefs.getString("base", BASE);
                if (!base.matches(java.util.regex.Pattern.quote(RAW) + "(main|[0-9a-f]{40})/release/")) base = BASE;
                download(base + file + "?v=" + code + "&t=" + System.currentTimeMillis(), size, new Sink(out, digest, size, context), size);
            }
            String actual = hex(digest.digest());
            if (apk.length() != size || !actual.equals(expected)) {
                throw new UpdateError("Die geladene Datei passt nicht zur Prüfsumme. GitHub liefert kurz nach einer neuen "
                        + "Version manchmal noch die alte Datei aus: in ein paar Minuten noch einmal versuchen.");
            }
            checkPackage(context, apk, code);
            installingSince = System.currentTimeMillis();
            state = "installing";
            changed(context);
            commit(context, apk);
        } catch (Exception e) {
            Log.w(EngineHost.TAG, "Update fehlgeschlagen: " + e);
            if (apk != null) apk.delete();
            state = "idle";
            error = e instanceof UpdateError ? e.getMessage() : "Update fehlgeschlagen: " + Trouble.describe(e);
            changed(context);
        }
    }

    /** Same app, the announced version and the same signing key as the installed app. */
    private static void checkPackage(Context context, File apk, long code) throws Exception {
        PackageManager pm = context.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : signaturesFlag();
        PackageInfo archive = pm.getPackageArchiveInfo(apk.getPath(), flags);
        if (archive == null) throw new UpdateError("Die geladene Datei ist keine gültige App.");
        if (!context.getPackageName().equals(archive.packageName)) throw new UpdateError("Die geladene Datei ist eine andere App.");
        if (versionCode(archive) != code) {
            throw new UpdateError("Die geladene Datei hat eine andere Version als angekündigt. In ein paar Minuten noch einmal versuchen.");
        }
        Set<Signature> installed = signers(pm.getPackageInfo(context.getPackageName(), flags));
        Set<Signature> loaded = signers(archive);
        // older Android versions do not read the key of a file; the installer checks it then
        if (!installed.isEmpty() && !loaded.isEmpty()) {
            Set<Signature> common = new HashSet<>(installed);
            common.retainAll(loaded);
            if (common.isEmpty()) throw new UpdateError("Die geladene App ist mit einem anderen Schlüssel signiert. Nicht installiert.");
        }
    }

    private static void commit(Context context, File apk) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        params.setSize(apk.length());
        params.setInstallReason(PackageManager.INSTALL_REASON_USER);
        int sessionId = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(sessionId)) {
            try (OutputStream out = session.openWrite("base.apk", 0, apk.length()); InputStream in = new FileInputStream(apk)) {
                byte[] buffer = new byte[64 * 1024];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                session.fsync(out);
            }
            Intent intent = new Intent(context, UpdateReceiver.class).setAction(ACTION_STATUS);
            // the installer adds its answer to the intent: it must be mutable
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pending = PendingIntent.getBroadcast(context, sessionId, intent, flags);
            session.commit(pending.getIntentSender());
        } catch (IOException | RuntimeException e) {
            installer.abandonSession(sessionId);
            throw e;
        }
    }

    /** Answer of the installer (UpdateReceiver). */
    static void onInstallStatus(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= 33
                    ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : legacyIntent(intent);
            if (confirm != null) showInstaller(app, confirm);
            return;
        }
        state = "idle";
        if (status == PackageInstaller.STATUS_SUCCESS) {
            message = "Update installiert.";
        } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            message = "Update abgebrochen. „Jetzt aktualisieren“ startet es wieder.";
        } else {
            String detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            error = status == PackageInstaller.STATUS_FAILURE_CONFLICT
                    ? "Android hat das Update abgelehnt: Die neue App ist anders signiert als die installierte."
                    : "Android hat das Update nicht installiert" + (detail == null ? "." : ": " + detail);
        }
        deleteDownloads(app);
        changed(app);
    }

    /** The installer's question "Diese App aktualisieren?": over the app, or as a notification if it is closed. */
    private static void showInstaller(Context context, Intent confirm) {
        MAIN.post(() -> {
            EngineHost host = EngineHost.get(context);
            Activity activity = host.activity();
            try {
                // Android lets only an app on the screen open the installer by itself
                if (activity != null && host.visible()) {
                    activity.startActivity(confirm);
                    return;
                }
            } catch (ActivityNotFoundException | SecurityException e) {
                Log.w(EngineHost.TAG, "Installer nicht startbar: " + e);
            }
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            PendingIntent open = PendingIntent.getActivity(context, 1, confirm,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            Notifications.update(context, "Update bereit", "Zum Installieren tippen.", open);
        });
    }

    // ---------------------------------------------------------------- helpers

    private static void openSettings(Context context, Intent intent) {
        Activity activity = EngineHost.get(context).activity();
        try {
            if (activity != null) {
                activity.startActivity(intent);
            } else {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
        } catch (ActivityNotFoundException | SecurityException e) {
            state = "idle";
            error = "Die Einstellung „Apps aus dieser Quelle installieren“ ließ sich nicht öffnen. Bitte in den App-Infos von Conan Money erlauben.";
            changed(context);
        }
    }

    private static void changed(Context context) {
        EngineHost.get(context).evaluate("window.aeroApp&&window.aeroApp.onUpdate&&window.aeroApp.onUpdate()");
    }

    private static void deleteDownloads(Context context) {
        File[] files = new File(context.getCacheDir(), "update").listFiles();
        if (files == null) return;
        for (File file : files) file.delete();
    }

    static long currentCode(Context context) {
        try {
            return versionCode(context.getPackageManager().getPackageInfo(context.getPackageName(), 0));
        } catch (PackageManager.NameNotFoundException e) {
            return Long.MAX_VALUE; // never "newer"
        }
    }

    private static String currentName(Context context) {
        try {
            String name = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
            return name == null ? "?" : name;
        } catch (PackageManager.NameNotFoundException e) {
            return "?";
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static int signaturesFlag() {
        return PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static Set<Signature> signers(PackageInfo info) {
        Signature[] signatures = null;
        if (Build.VERSION.SDK_INT >= 28) {
            SigningInfo signing = info.signingInfo;
            if (signing != null) {
                signatures = signing.hasMultipleSigners() ? signing.getApkContentsSigners() : signing.getSigningCertificateHistory();
            }
        } else {
            signatures = info.signatures;
        }
        Set<Signature> out = new HashSet<>();
        if (signatures != null) out.addAll(Arrays.asList(signatures));
        out.remove(null);
        return out;
    }

    @SuppressWarnings("deprecation")
    private static Intent legacyIntent(Intent intent) {
        return intent.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(String.format(Locale.ROOT, "%02x", b));
        return out.toString();
    }

    /** Hash of the newest commit of main, or null (no answer, limit reached): then main itself is read. */
    private static String latestCommit() {
        try {
            byte[] bytes = download(COMMIT_URL, 200, null, -1, "application/vnd.github.sha");
            String sha = new String(bytes, StandardCharsets.UTF_8).trim();
            return sha.matches("[0-9a-f]{40}") ? sha : null;
        } catch (Exception e) {
            Log.i(EngineHost.TAG, "GitHub-API nicht erreichbar, lese main: " + e);
            return null;
        }
    }

    /** GET over https; the body goes to `sink`, or is returned if there is none. */
    private static byte[] download(String url, long max, Sink sink, long expectedSize) throws IOException {
        return download(url, max, sink, expectedSize, null);
    }

    private static byte[] download(String url, long max, Sink sink, long expectedSize, String accept) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            connection.setUseCaches(false);
            // redirects only to https (HttpURLConnection never follows https -> http)
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "AeroBot");
            connection.setRequestProperty("Cache-Control", "no-cache");
            if (accept != null) connection.setRequestProperty("Accept", accept);
            int status = connection.getResponseCode();
            if (status != 200) throw new UpdateError("GitHub antwortet mit HTTP " + status + ".");
            if (!"https".equals(connection.getURL().getProtocol())) throw new UpdateError("Download nicht verschlüsselt.");
            long length = connection.getContentLengthLong();
            if (length > max) throw new UpdateError("Die Datei ist größer als angekündigt.");
            ByteArrayOutputStream memory = sink == null ? new ByteArrayOutputStream() : null;
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[64 * 1024];
                long total = 0;
                for (int n; (n = in.read(buffer)) > 0; ) {
                    total += n;
                    if (total > max) throw new UpdateError("Die Datei ist größer als angekündigt.");
                    if (sink != null) sink.write(buffer, n, total);
                    else memory.write(buffer, 0, n);
                }
                if (expectedSize > 0 && total != expectedSize) {
                    throw new UpdateError("Download unvollständig (" + total + " von " + expectedSize + " Bytes). Noch einmal versuchen.");
                }
            }
            return memory == null ? null : memory.toByteArray();
        } finally {
            connection.disconnect();
        }
    }

    /** Writes the APK, feeds the checksum and shows the progress. */
    private static final class Sink {
        private final OutputStream out;
        private final MessageDigest digest;
        private final long size;
        private final Context context;
        private int shown = -1;

        Sink(OutputStream out, MessageDigest digest, long size, Context context) {
            this.out = out;
            this.digest = digest;
            this.size = size;
            this.context = context;
        }

        void write(byte[] buffer, int n, long total) throws IOException {
            out.write(buffer, 0, n);
            digest.update(buffer, 0, n);
            int percent = (int) Math.min(100, total * 100 / Math.max(1, size));
            if (percent / 5 != shown / 5) {
                shown = percent;
                progress = percent;
                changed(context);
            }
        }
    }

    /** An error with a message for the user as it is. */
    private static final class UpdateError extends IOException {
        private static final long serialVersionUID = 1L;

        UpdateError(String message) {
            super(message);
        }
    }
}

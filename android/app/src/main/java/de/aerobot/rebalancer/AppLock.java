package de.aerobot.rebalancer;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * App lock like in wallet apps: the app asks for fingerprint, face or the screen lock PIN of the phone when it is
 * opened and after some time in the background, and (if wanted) before every transfer or transaction. It needs a
 * screen lock on the phone; without one Android cannot tell who holds the phone. The bot keeps running while the
 * app is locked. Main thread only.
 */
final class AppLock {
    interface Result {
        void done(boolean ok);
    }

    static final int REQUEST = 41;
    private static final String FILE = "sperre";
    private static final int DEFAULT_TIMEOUT_SECONDS = 60;

    /** Locked until the owner unlocks it once after the start of the process. */
    private static boolean locked = true;
    /** When the app left the screen (elapsed realtime), 0 while it is on the screen. */
    private static long leftAt;
    private static boolean authenticating;
    /** It left while a check was open: the PIN screen of Android covers the app, or the owner went away from it. */
    private static boolean leftInCheck;
    /** As long as this the PIN screen may take without the app being locked behind it. */
    private static final long CHECK_MS = 60_000L;
    /** Answer for the PIN screen of Android 8 and 9 (onActivityResult). */
    private static Result pending;

    private AppLock() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    /** The phone has a screen lock (PIN, pattern, password; fingerprint and face need one too). */
    static boolean available(Context context) {
        KeyguardManager keyguard = context.getSystemService(KeyguardManager.class);
        return keyguard != null && keyguard.isDeviceSecure();
    }

    static boolean enabled(Context context) {
        return prefs(context).getBoolean("an", true);
    }

    static int timeoutSeconds(Context context) {
        return prefs(context).getInt("sekunden", DEFAULT_TIMEOUT_SECONDS);
    }

    /** Transfers and transactions are confirmed with fingerprint or PIN as well. */
    static boolean confirmTransactions(Context context) {
        return prefs(context).getBoolean("transaktionen", true) && available(context);
    }

    static void set(Context context, boolean enabled, int timeoutSeconds, boolean confirmTransactions) {
        prefs(context).edit()
                .putBoolean("an", enabled)
                .putInt("sekunden", Math.max(0, Math.min(timeoutSeconds, 24 * 3600)))
                .putBoolean("transaktionen", confirmTransactions)
                .apply();
    }

    static String status(Context context) {
        try {
            return new JSONObject()
                    .put("available", available(context))
                    .put("enabled", enabled(context))
                    .put("timeoutSeconds", timeoutSeconds(context))
                    .put("confirmTransactions", prefs(context).getBoolean("transaktionen", true))
                    .toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    /** The lock screen of the app must be shown. */
    static boolean needed(Context context) {
        return locked && enabled(context) && available(context);
    }

    static boolean authenticating() {
        return authenticating;
    }

    /** The app comes back to the screen: locked again after the time in the background. */
    static void onStart(Context context) {
        long allowed = timeoutSeconds(context) * 1000L;
        if (leftInCheck) allowed = Math.max(allowed, CHECK_MS);
        if (leftAt != 0 && SystemClock.elapsedRealtime() - leftAt >= allowed) locked = true;
        leftAt = 0;
    }

    /** The app left the screen. */
    static void onStop() {
        leftInCheck = authenticating;
        if (!locked) leftAt = SystemClock.elapsedRealtime();
    }

    /** Opens the lock: the owner confirmed. */
    static void unlock(Activity activity, Result result) {
        authenticate(activity, "Conan Money entsperren", ok -> {
            if (ok) {
                locked = false;
                leftAt = 0;
            }
            result.done(ok);
        });
    }

    /**
     * Asks for fingerprint, face or PIN. True without asking when the phone has no screen lock (nothing to check)
     * or when a check is already open (the first answer counts, this one says no).
     */
    static void authenticate(Activity activity, String title, Result result) {
        if (!available(activity)) {
            result.done(true);
            return;
        }
        if (authenticating) {
            result.done(false);
            return;
        }
        authenticating = true;
        Result once = ok -> {
            authenticating = false;
            result.done(ok);
        };
        if (Build.VERSION.SDK_INT >= 29) {
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                    .setTitle(title)
                    .setSubtitle("Fingerabdruck, Gesicht oder PIN des Handys");
            if (Build.VERSION.SDK_INT >= 30) {
                builder.setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            } else {
                setDeviceCredentialAllowed(builder);
            }
            BiometricPrompt prompt = builder.build();
            prompt.authenticate(new CancellationSignal(), activity.getMainExecutor(),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult answer) {
                            once.done(true);
                        }

                        @Override
                        public void onAuthenticationError(int code, CharSequence message) {
                            once.done(false);
                        }
                    });
            return;
        }
        // Android 8 and 9: the PIN screen of the system (fingerprint where the phone offers it there)
        Intent intent = confirmCredentialIntent(activity, title);
        if (intent == null) {
            once.done(true);
            return;
        }
        pending = once;
        try {
            activity.startActivityForResult(intent, REQUEST);
        } catch (RuntimeException e) {
            pending = null;
            once.done(false);
        }
    }

    /** Android 8 and 9 only: from Android 10 on BiometricPrompt does this (the system call is deprecated there). */
    @SuppressWarnings("deprecation")
    private static Intent confirmCredentialIntent(Activity activity, String title) {
        KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
        return keyguard.createConfirmDeviceCredentialIntent(title, "PIN, Muster oder Passwort des Handys");
    }

    /** Android 10 only: from Android 11 on setAllowedAuthenticators does this. */
    @SuppressWarnings("deprecation")
    private static void setDeviceCredentialAllowed(BiometricPrompt.Builder builder) {
        // the check is the caller's as well; here it lets lint see the requirement without @TargetApi
        if (Build.VERSION.SDK_INT >= 29) builder.setDeviceCredentialAllowed(true);
    }

    /** A new activity has no open check: a prompt of the old one does not block the lock forever. */
    static void reset() {
        authenticating = false;
        pending = null;
    }

    /** Answer of the PIN screen (Android 8 and 9). */
    static void onActivityResult(int requestCode, int resultCode) {
        if (requestCode != REQUEST || pending == null) return;
        Result result = pending;
        pending = null;
        result.done(resultCode == Activity.RESULT_OK);
    }
}

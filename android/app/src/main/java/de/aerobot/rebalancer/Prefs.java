package de.aerobot.rebalancer;

import android.content.Context;
import android.content.SharedPreferences;

/** What the Java side must know without the page: bot on or off (for alarms and the restart after boot). */
final class Prefs {
    private static final String FILE = "steuerung";

    private Prefs() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context) {
        return prefs(context).getBoolean("an", false);
    }

    static boolean keepAwake(Context context) {
        return prefs(context).getBoolean("wach", false);
    }

    static void set(Context context, boolean enabled, boolean keepAwake) {
        prefs(context).edit().putBoolean("an", enabled).putBoolean("wach", keepAwake).apply();
    }

    /** Pages were open in the wallet browser and nothing has been deleted since (unknown counts as that). */
    static boolean browserUsed(Context context) {
        return prefs(context).getBoolean("browser_benutzt", true);
    }

    /** Written at once when pages open: a process killed right after must still delete what they left. */
    static void setBrowserUsed(Context context, boolean used) {
        SharedPreferences.Editor editor = prefs(context).edit().putBoolean("browser_benutzt", used);
        // (storage full: apply keeps it in memory at least)
        if (!used || !editor.commit()) editor.apply();
    }

    /** Size of the writing in the wallet browser, in percent of the usual one. */
    static int browserZoom(Context context) {
        return prefs(context).getInt("browser_schrift", 100);
    }

    static void setBrowserZoom(Context context, int percent) {
        prefs(context).edit().putInt("browser_schrift", percent).apply();
    }

    static boolean notificationsAsked(Context context) {
        return prefs(context).getBoolean("benachrichtigung_gefragt", false);
    }

    static void setNotificationsAsked(Context context) {
        prefs(context).edit().putBoolean("benachrichtigung_gefragt", true).apply();
    }
}

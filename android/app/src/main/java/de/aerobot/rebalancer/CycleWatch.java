package de.aerobot.rebalancer;

import android.content.Context;
import android.os.SystemClock;

/**
 * The check the page is running (from cycleBegin to cycleEnd): keeps the processor awake for as long as the check
 * makes progress, and notices when it hangs.
 *
 * Every request and every timer of the page is a sign of life. Each one keeps the phone awake for HOLD_MS more,
 * so a long rebalance runs through with the screen off. A check that gives no sign of life for STALL_MS (a promise
 * that never settles, a page that froze) or runs longer than MAX_MS (it keeps asking but gets nowhere) hangs: the
 * next alarm or the opened app starts the page again. The bot saves every step, so a new page carries on where the
 * old one stopped.
 *
 * Before 1.11.1 the phone was held for a fixed 12 minutes; a longer check fell asleep half-way, and every alarm that
 * came in between cut the remaining time to one minute. The check then crept on one minute in five, and the page
 * ignored all alarms while it was "busy".
 */
final class CycleWatch {
    /** No request and no timer of the page for this long: the check hangs. */
    static final long STALL_MS = 5 * 60_000L;
    /** The phone stays awake this long after each sign of life of a running check (until a hang shows). */
    static final long HOLD_MS = STALL_MS;
    /** A single check longer than this hangs as well. */
    static final long MAX_MS = 45 * 60_000L;
    /** The alarm that looks after a running check comes this long after the moment it would count as hanging. */
    private static final long LOOK_LATE_MS = 30_000L;
    /** The wake lock is renewed at most this often (signs of life come with every request). */
    private static final long RENEW_MS = 30_000L;

    /** Start of the running check (elapsedRealtime, counts deep sleep too), 0 if none runs. */
    private static long since;
    private static long lastBeat;
    private static long renewedAt;

    private CycleWatch() {}

    /** A check starts (also the next one of a series). */
    static synchronized void begin(Context context) {
        long now = SystemClock.elapsedRealtime();
        since = now;
        lastBeat = now;
        renewedAt = now;
        WakeLocks.acquireCycle(context, HOLD_MS);
    }

    /** A sign of life of the page (any thread): while a check runs, the phone stays awake. */
    static synchronized void beat(Context context) {
        if (since == 0) return;
        long now = SystemClock.elapsedRealtime();
        lastBeat = now;
        if (now - renewedAt >= RENEW_MS) {
            renewedAt = now;
            WakeLocks.acquireCycle(context, HOLD_MS);
        }
    }

    /** The check ended (or the page is started again). */
    static synchronized void end() {
        since = 0;
        WakeLocks.releaseCycle();
    }

    static synchronized boolean running() {
        return since != 0;
    }

    /**
     * Seconds until the alarm should look after the running check again: just after it would count as hanging
     * (no sign of life for STALL_MS, or longer than MAX_MS).
     */
    static synchronized int nextLookSeconds() {
        long now = SystemClock.elapsedRealtime();
        long base = since == 0 ? now : Math.min(lastBeat + STALL_MS, since + MAX_MS);
        return (int) Math.max(30, (base + LOOK_LATE_MS - now) / 1000);
    }

    /** Why the running check hangs, or null if none runs or it is alive. */
    static synchronized String stuck() {
        if (since == 0) return null;
        long now = SystemClock.elapsedRealtime();
        if (now - lastBeat > STALL_MS) {
            return "Der Prüflauf kam seit " + minutes(now - lastBeat) + " min nicht weiter";
        }
        if (now - since > MAX_MS) {
            return "Der Prüflauf lief schon " + minutes(now - since) + " min";
        }
        return null;
    }

    private static long minutes(long ms) {
        return Math.round(ms / 60_000.0);
    }
}

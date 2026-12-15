package de.aerobot.rebalancer;

import android.content.Context;
import android.os.PowerManager;

/**
 * Keeps the processor awake. Two separate locks: a short one from an alarm until the page answers, and the one of a
 * running check (see CycleWatch). They must stay apart: a lock that is not reference counted takes the time of its
 * last acquire, so an alarm in the middle of a check used to cut the check's time down to one minute.
 */
final class WakeLocks {
    private static PowerManager.WakeLock cycle;
    private static PowerManager.WakeLock alarm;

    private WakeLocks() {}

    /** The running check (renewed by CycleWatch while it makes progress). */
    static synchronized void acquireCycle(Context context, long timeoutMs) {
        if (cycle == null) cycle = create(context, "aerobot:pruefung");
        cycle.acquire(timeoutMs);
    }

    static synchronized void releaseCycle() {
        if (cycle != null && cycle.isHeld()) cycle.release();
    }

    /** From an alarm until the page starts its check (which then holds the phone itself); ends by itself. */
    static synchronized void acquireAlarm(Context context, long timeoutMs) {
        if (alarm == null) alarm = create(context, "aerobot:weckruf");
        alarm.acquire(timeoutMs);
    }

    private static PowerManager.WakeLock create(Context context, String tag) {
        PowerManager power = context.getApplicationContext().getSystemService(PowerManager.class);
        PowerManager.WakeLock lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, tag);
        lock.setReferenceCounted(false);
        return lock;
    }
}

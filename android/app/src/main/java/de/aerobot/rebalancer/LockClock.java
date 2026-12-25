package de.aerobot.rebalancer;

/**
 * When the app is locked, plain Java (tested on the build machine, src/test). Times are milliseconds since the phone
 * started. Main thread.
 */
final class LockClock {
    /** So long the PIN screen of Android may cover the app without the app being locked behind it. */
    static final long CHECK_MS = 60_000L;

    /** Locked until the owner unlocks it once after the start of the process. */
    private boolean locked = true;
    /** When the app left the screen, 0 while it is on the screen. */
    private long leftAt;
    /** It left while a check was open: the PIN screen covers the app, or the owner went away from the question. */
    private boolean leftInCheck;

    boolean locked() {
        return locked;
    }

    /** The app left the screen. */
    void left(long now, boolean inCheck) {
        leftInCheck = inCheck;
        if (!locked) leftAt = Math.max(1, now);
    }

    /** The app comes back to the screen: locked again after the time in the background. */
    void back(long now, long timeoutMs) {
        long allowed = leftInCheck ? Math.max(timeoutMs, CHECK_MS) : timeoutMs;
        if (leftAt != 0 && now - leftAt >= allowed) locked = true;
        leftAt = 0;
        leftInCheck = false;
    }

    /** The owner confirmed. */
    void unlock() {
        locked = false;
        leftAt = 0;
    }
}

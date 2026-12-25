package de.aerobot.rebalancer;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LockClockTest {
    private static final long MINUTE = 60_000L;

    private static LockClock open() {
        LockClock clock = new LockClock();
        clock.unlock();
        return clock;
    }

    @Test
    public void lockedAtTheStartAndAfterTheTime() {
        LockClock clock = new LockClock();
        assertTrue(clock.locked());
        clock.unlock();
        assertFalse(clock.locked());
        clock.left(1_000, false);
        clock.back(1_000 + MINUTE - 1, MINUTE);
        assertFalse(clock.locked());
        clock.left(100_000, false);
        clock.back(100_000 + MINUTE, MINUTE);
        assertTrue(clock.locked());
        // leaving and coming back does not open it
        clock.left(300_000, false);
        clock.back(300_001, MINUTE);
        assertTrue(clock.locked());
    }

    @Test
    public void atOnceMeansAtOnce() {
        LockClock clock = open();
        clock.left(5_000, false);
        clock.back(5_000, 0);
        assertTrue(clock.locked());
    }

    @Test
    public void thePinScreenDoesNotLockTheAppBehindIt() {
        LockClock clock = open();
        clock.left(10_000, true);
        clock.back(10_000 + 20_000, 0);
        assertFalse(clock.locked());
    }

    /** Went away while the phone asked for the fingerprint: up to 2.0 such an app stayed open for good. */
    @Test
    public void leftDuringACheckIsLockedAfterwards() {
        LockClock clock = open();
        clock.left(10_000, true);
        clock.back(10_000 + LockClock.CHECK_MS, 0);
        assertTrue(clock.locked());
        LockClock slow = open();
        slow.left(10_000, true);
        slow.back(10_000 + 5 * MINUTE - 1, 5 * MINUTE);
        assertFalse(slow.locked());
        slow.left(10_000, true);
        slow.back(10_000 + 5 * MINUTE, 5 * MINUTE);
        assertTrue(slow.locked());
    }

    @Test
    public void aCheckOfBeforeDoesNotCountForTheNextTime() {
        LockClock clock = open();
        clock.left(1_000, true);
        clock.back(2_000, 0);
        clock.left(3_000, false);
        clock.back(4_000, 500);
        assertTrue(clock.locked());
    }
}

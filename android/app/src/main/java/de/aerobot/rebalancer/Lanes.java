package de.aerobot.rebalancer;

import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.Executor;

/**
 * Whose turn it is among the page's requests: a few at once for each host (the free nodes of a chain answer "too many
 * requests" to more), more in all. Until 2.3.3 there were four lanes for everybody: one node that took its time kept all
 * the others waiting, and the pool finder asks fourteen chains.
 */
final class Lanes {
    static final int EACH_HOST = 4;
    static final int IN_ALL = 24;

    private static final class Job {
        final String host;
        final Runnable work;

        Job(String host, Runnable work) {
            this.host = host;
            this.work = work;
        }
    }

    private final Executor threads;
    private final Queue<Job> waiting = new ArrayDeque<>();
    private final Map<String, Integer> busy = new HashMap<>();
    private int running;

    /** @param threads starts what it is given at once (IN_ALL at a time at most) */
    Lanes(Executor threads) {
        this.threads = threads;
    }

    /** Runs it as soon as its host has a lane free; of one host in the order they came. */
    void run(String host, Runnable work) {
        synchronized (this) {
            waiting.add(new Job(host == null ? "" : host, work));
        }
        next();
    }

    private void next() {
        for (Job job; (job = take()) != null; ) {
            Job mine = job;
            try {
                threads.execute(() -> {
                    try {
                        mine.work.run();
                    } finally {
                        done(mine.host);
                        next();
                    }
                });
            } catch (RuntimeException | Error e) {
                // (no thread to be had: its lane must not stay taken)
                done(mine.host);
                throw e;
            }
        }
    }

    private synchronized Job take() {
        if (running >= IN_ALL) return null;
        for (Iterator<Job> jobs = waiting.iterator(); jobs.hasNext(); ) {
            Job job = jobs.next();
            Integer now = busy.get(job.host);
            if (now != null && now >= EACH_HOST) continue;
            jobs.remove();
            busy.put(job.host, now == null ? 1 : now + 1);
            running++;
            return job;
        }
        return null;
    }

    private synchronized void done(String host) {
        running--;
        Integer now = busy.get(host);
        if (now == null || now <= 1) busy.remove(host);
        else busy.put(host, now - 1);
    }
}

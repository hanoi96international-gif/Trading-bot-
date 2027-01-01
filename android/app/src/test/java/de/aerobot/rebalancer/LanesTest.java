package de.aerobot.rebalancer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class LanesTest {
    private final List<Runnable> threads = new ArrayList<>();
    private final List<String> started = new ArrayList<>();
    private final Lanes lanes = new Lanes(threads::add);

    private void ask(String host, String name) {
        lanes.run(host, () -> started.add(name));
    }

    /** The thread that took the first job open gets its answer. */
    private void answer() {
        threads.remove(0).run();
    }

    @Test
    public void aSlowHostKeepsNobodyElseWaiting() {
        for (int i = 0; i < 9; i++) ask("slow", "slow" + i);
        assertEquals(Lanes.EACH_HOST, threads.size());
        ask("quick", "quick");
        assertEquals(Lanes.EACH_HOST + 1, threads.size());
        threads.remove(Lanes.EACH_HOST).run();
        assertEquals(Arrays.asList("quick"), started);
        // its lane is not for those of the slow one
        assertEquals(Lanes.EACH_HOST, threads.size());
        for (int i = 0; i < 9; i++) answer();
        assertEquals(Arrays.asList("quick", "slow0", "slow1", "slow2", "slow3", "slow4", "slow5", "slow6", "slow7", "slow8"), started);
        assertTrue(threads.isEmpty());
    }

    @Test
    public void notMoreThanItsShareInAll() {
        for (int i = 0; i < Lanes.IN_ALL + 5; i++) ask("host" + i, "job" + i);
        assertEquals(Lanes.IN_ALL, threads.size());
        answer();
        assertEquals(Lanes.IN_ALL, threads.size());
        while (!threads.isEmpty()) answer();
        assertEquals(Lanes.IN_ALL + 5, started.size());
    }

    @Test
    public void whatFailsGivesItsLaneBack() {
        for (int i = 0; i < Lanes.EACH_HOST; i++) {
            lanes.run(null, () -> {
                throw new IllegalStateException("broken");
            });
        }
        ask(null, "after");
        assertEquals(Lanes.EACH_HOST, threads.size());
        try {
            answer();
            fail("the failure is not hidden");
        } catch (IllegalStateException expected) {
            assertEquals("broken", expected.getMessage());
        }
        threads.remove(threads.size() - 1).run();
        assertEquals(Arrays.asList("after"), started);
    }

    @Test
    public void withRealThreads() throws Exception {
        ExecutorService pool = Executors.newCachedThreadPool();
        Lanes real = new Lanes(pool);
        int jobs = 400;
        CountDownLatch left = new CountDownLatch(jobs);
        AtomicInteger[] now = {new AtomicInteger(), new AtomicInteger(), new AtomicInteger()};
        AtomicInteger most = new AtomicInteger();
        for (int i = 0; i < jobs; i++) {
            AtomicInteger host = now[i % now.length];
            real.run("host" + i % now.length, () -> {
                int at = host.incrementAndGet();
                most.accumulateAndGet(at, Math::max);
                Thread.yield();
                host.decrementAndGet();
                left.countDown();
            });
        }
        assertTrue("every job ran", left.await(20, TimeUnit.SECONDS));
        pool.shutdown();
        assertTrue("at most its share of a host: " + most.get(), most.get() <= Lanes.EACH_HOST);
    }
}

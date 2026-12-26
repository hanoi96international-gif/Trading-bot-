package de.aerobot.rebalancer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class GatewaysTest {
    @Test
    public void onlyTheTwoGatewaysOverHttps() {
        assertTrue(Gateways.known("https://ipfs.filebase.io/ipfs/bafy/1.png"));
        assertTrue(Gateways.known("https://arweave.net/abc"));
        assertFalse(Gateways.known("http://arweave.net/abc"));
        assertFalse(Gateways.known("https://arweave.net:8443/abc"));
        assertFalse(Gateways.known("https://name@arweave.net/abc"));
        assertFalse(Gateways.known("https://arweave.net.example.com/abc"));
        assertFalse(Gateways.known("https://example.com/abc"));
        assertFalse(Gateways.known("kein Link"));
        assertFalse(Gateways.known(null));
    }

    @Test
    public void followsArweaveOnlyToItself() {
        String from = "https://arweave.net/abc";
        assertEquals("https://xyz.arweave.net/abc", Gateways.hop(from, 302, "https://xyz.arweave.net/abc"));
        // as arweave.net wrote it on 26.12.2026
        assertEquals("https://xyz.arweave.net/abc", Gateways.hop(from, 302, "//xyz.arweave.net/abc"));
        assertNull(Gateways.hop(from, 302, "//example.com/abc"));
        assertNull(Gateways.hop(from, 302, "/abc"));
        assertNull(Gateways.hop(from, 302, "kein Link"));
        assertNull(Gateways.hop(from, 200, "https://xyz.arweave.net/abc"));
        assertNull(Gateways.hop(from, 302, "https://example.com/abc"));
        assertNull(Gateways.hop(from, 302, "http://xyz.arweave.net/abc"));
        assertNull(Gateways.hop(from, 302, "https://xarweave.net/abc"));
        assertNull(Gateways.hop(from, 302, null));
        assertNull(Gateways.hop("https://ipfs.filebase.io/ipfs/a", 302, "https://xyz.arweave.net/abc"));
    }

    @Test
    public void picturesAreReadSmaller() {
        assertEquals(1, Gateways.shrink(500, 500, 640));
        assertEquals(1, Gateways.shrink(1200, 1200, 640));
        assertEquals(2, Gateways.shrink(1300, 1300, 640));
        assertEquals(8, Gateways.shrink(6000, 6000, 640));
        assertEquals(4, Gateways.shrink(200, 200_000, 640));
    }
}

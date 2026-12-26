package de.aerobot.rebalancer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.Arrays;

public class HostsTest {
    private static long[] list(String... names) {
        long[] hashes = new long[names.length];
        for (int i = 0; i < names.length; i++) hashes[i] = Hosts.hash(names[i]);
        Arrays.sort(hashes);
        return hashes;
    }

    @Test
    public void anUnreachablePageIsSaidInWords() {
        for (int code : new int[] {-1, -2, -5, -6, -7, -8, -9, -11, -15}) {
            String text = Hosts.whyNot(code, "a.example");
            assertTrue(text, text.contains("a.example") && text.endsWith("."));
            assertFalse(text, text.contains("ERR") || text.contains("net::"));
        }
        assertTrue(Hosts.whyNot(-2, "a.example").contains("gibt es nicht"));
    }

    @Test
    public void listedWithAllNamesAbove() {
        long[] bad = list("evil.org", "aero.pages.dev");
        for (String host : new String[] {"evil.org", "EVIL.org.", "app.evil.org", "a.b.evil.org", "aero.pages.dev"}) assertTrue(host, Hosts.listed(bad, host));
        for (String host : new String[] {"notevil.org", "evil.org.com", "pages.dev", "other.pages.dev", "org", null, "1.2.3.4"}) assertFalse(String.valueOf(host), Hosts.listed(bad, host));
        assertFalse(Hosts.listed(new long[0], "evil.org"));
    }

    @Test
    public void entriesOfTheLists() {
        assertEquals("evil.org", Hosts.entry(" Evil.org "));
        assertEquals("evil.org", Hosts.entry("evil.org/"));
        assertEquals("sites.google.com/view/abc", Hosts.entry("sites.google.com/view/ABC/"));
        for (String no : new String[] {"r2.dev", "pages.dev", "sites.google.com", "", "x", "1.2.3.4", null}) assertNull(String.valueOf(no), Hosts.entry(no));
        long[] bad = list("sites.google.com/view/abc", "x.r2.dev");
        assertTrue(Hosts.listed(bad, "sites.google.com", "/view/abc"));
        assertTrue(Hosts.listed(bad, "sites.google.com", "/view/ABC/home"));
        assertFalse(Hosts.listed(bad, "sites.google.com", "/view/abcd"));
        assertFalse(Hosts.listed(bad, "sites.google.com", "/"));
        assertTrue(Hosts.listed(bad, "x.r2.dev", "/a.png"));
        assertFalse(Hosts.listed(bad, "y.r2.dev", null));
    }

    @Test
    public void onlyQuestionsToTheUserWait() {
        for (String method : new String[] {"eth_sendTransaction", "personal_sign", "eth_signTypedData_v4", "solana_signTransaction", "solana_signAndSendTransaction", "solana_signMessage"}) assertTrue(method, Hosts.asks(method));
        for (String method : new String[] {"eth_call", "eth_chainId", "eth_accounts", "eth_requestAccounts", "wallet_switchEthereumChain", "eth_getTransactionReceipt", "solana_connect", "", null}) assertFalse(String.valueOf(method), Hosts.asks(method));
    }

    @Test
    public void aComputersNameHasNoPhoneInIt() {
        String agent = Hosts.desktopAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.7204.63 Mobile Safari/537.36");
        assertTrue(agent, agent.contains("Chrome/143.0.7204.63 Safari/"));
        for (String no : new String[] {"Android", "Mobile", "Pixel", "wv", "Version/"}) assertFalse(agent, agent.contains(no));
        assertTrue(Hosts.desktopAgent(null).contains("Chrome/"));
    }

    @Test
    public void trackersOnlyInOtherPages() {
        assertTrue(Hosts.tracker("www.google-analytics.com", "app.uniswap.org"));
        assertTrue(Hosts.tracker("region1.analytics.google.com", "aero.xyz"));
        assertFalse(Hosts.tracker("hubspot.com", "www.hubspot.com"));
        assertFalse(Hosts.tracker("google.com", "aero.xyz"));
        assertFalse(Hosts.tracker("mainnet.base.org", "aero.xyz"));
        assertFalse(Hosts.tracker("fonts.googleapis.com", "aero.xyz"));
    }

    @Test
    public void addresses() {
        assertEquals("https://aero.xyz/", Hosts.address(" aero.xyz "));
        assertEquals("https://aero.xyz/swap?x=1#y", Hosts.address("http://Aero.xyz/swap?x=1#y"));
        assertEquals("https://aero.xyz/?x=1", Hosts.address("aero.xyz?x=1"));
        assertEquals("https://a.org/", Hosts.address("https://a.org:443"));
        assertEquals("https://xn--ancake-9qf.xyz/", Hosts.address("\u0440ancake.xyz"));
        for (String no : new String[] {"", "aero", "aero swap", "javascript:alert(1)", "file:///etc/passwd", "intent://x#Intent;end", "https://aero.xyz@evil.org/", "https://a.org:8443/", "192.168.0.1", "https://localhost/", "data:text/html,x", null}) assertNull(String.valueOf(no), Hosts.address(no));
    }
}

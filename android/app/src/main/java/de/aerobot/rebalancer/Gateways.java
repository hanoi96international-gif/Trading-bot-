package de.aerobot.rebalancer;

import java.net.URI;
import java.net.URISyntaxException;

/**
 * The two public places the app reads NFTs from: IPFS over Filebase's gateway, and Arweave, which sends every file to a
 * name of its own (<code>of the file</code>.arweave.net). Plain Java, tested on the build machine (src/test).
 */
final class Gateways {
    static final String IPFS = "ipfs.filebase.io";
    static final String ARWEAVE = "arweave.net";

    private Gateways() {}

    /** An address of a file at one of the two; anything else is not fetched. */
    static boolean known(String address) {
        URI uri = parse(address);
        return uri != null && (IPFS.equals(uri.getHost()) || ARWEAVE.equals(uri.getHost()));
    }

    /** Where Arweave sends a file on: only to a name under its own; null: not followed. */
    static String hop(String from, int status, String location) {
        URI uri = parse(from);
        if (uri == null || !ARWEAVE.equals(uri.getHost()) || status < 301 || status > 308 || location == null) return null;
        String address;
        try {
            // (Arweave writes it without the scheme: //name.arweave.net/…)
            address = uri.resolve(location).toString();
        } catch (IllegalArgumentException e) {
            return null;
        }
        URI to = parse(address);
        return to != null && to.getHost().endsWith("." + ARWEAVE) ? address : null;
    }

    private static URI parse(String address) {
        try {
            URI uri = new URI(address);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getPort() != -1 || uri.getUserInfo() != null) return null;
            return uri;
        } catch (URISyntaxException | NullPointerException e) {
            return null;
        }
    }

    /** By how much a picture of this size is made smaller while it is read, so that its short side still fills `wanted` points. */
    static int shrink(int width, int height, int wanted) {
        int by = 1;
        while (Math.min(width, height) / (by * 2) >= wanted) by *= 2;
        // (a very long strip would still take all memory)
        while ((long) (width / by) * (height / by) > 4_000_000L) by *= 2;
        return by;
    }
}

package de.aerobot.rebalancer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.SSLException;

import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

/** JSON-RPC, Telegram and API requests of the page (on a worker thread). */
final class Http {
    /**
     * The APIs request() may reach: Relay (bridge), KyberSwap and Velora (swap routes), DefiLlama (pool and vault
     * details), KyberSwap Earn, Merkl and GeckoTerminal (pool lists), DexScreener (pools of the ETF tokens), GoPlus
     * (token check before a new position), Jupiter and Raydium (Solana: tokens, holdings, swap routes), Raydium and Orca
     * (Solana: pools of a token), Hyperliquid, Fables (proofs on S3, indexer) and the copy of Fables' proofs on GitHub
     * (raw.githubusercontent.com, when S3 does not answer), Nest's server (app.usenest.xyz: the signed claim of a
     * wallet's NEST, reports of liquidity transactions) and Alandale's (app.alandale.xyz: the signed claim of a wallet's
     * LUTE), Routescan (which NFTs came to an address) and the two places their data lie (Gateways).
     */
    private static final Set<String> API_HOSTS = new HashSet<>(Arrays.asList(
            "api.relay.link", "aggregator-api.kyberswap.com", "yields.llama.fi", "earn-service.kyberswap.com",
            "api.merkl.xyz", "api.geckoterminal.com", "api.dexscreener.com", "api.paraswap.io", "api.gopluslabs.io",
            "lite-api.jup.ag", "api.jup.ag", "transaction-v1.raydium.io", "api-v3.raydium.io", "api.orca.so", "api.hyperliquid.xyz",
            "fables-proofs.s3.amazonaws.com", "www.fables.fi", "raw.githubusercontent.com", "app.usenest.xyz",
            "app.alandale.xyz", "api.routescan.io", Gateways.IPFS, Gateways.ARWEAVE));

    private static final int MAX_BODY = 32 * 1024 * 1024;

    private Http() {}

    static void post(EngineHost host, int id, String url, String body, int timeoutMs) {
        HttpURLConnection connection = null;
        try {
            URL target = new URL(url);
            String protocol = target.getProtocol();
            if (!"https".equals(protocol) && !"http".equals(protocol)) throw new IOException("nur http(s)-Adressen");
            connection = (HttpURLConnection) target.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(Math.max(1000, Math.min(timeoutMs, 15_000)));
            connection.setReadTimeout(Math.max(1000, timeoutMs));
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", "application/json");
            // no device model in the user agent
            connection.setRequestProperty("User-Agent", "AeroBot");
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(bytes);
            }
            int status = connection.getResponseCode();
            InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            // read to the end and closed: the connection goes back to the pool (no new TLS handshake each time)
            String text = in == null ? "" : read(in);
            host.httpAnswer(id, status, text, null);
        } catch (Exception e) {
            if (connection != null) connection.disconnect();
            host.httpAnswer(id, 0, null, describe(e));
        }
    }

    /**
     * GET or POST with JSON to an API of the app (bridge quotes, swap routes, pool links): https only, only the hosts in
     * API_HOSTS, the headers the page gives (an API key, a client id), no cookies, no redirects
     * (but the one of Arweave to the file's own name, Gateways).
     */
    static void request(EngineHost host, int id, String method, String url, String body, String headersJson, int timeoutMs) {
        HttpURLConnection connection = null;
        try {
            URL target = new URL(url);
            if (!"https".equals(target.getProtocol())) throw new IOException("nur https-Adressen");
            if (!API_HOSTS.contains(target.getHost())) throw new IOException("Adresse nicht erlaubt: " + target.getHost());
            boolean post = "POST".equals(method);
            if (!post && !"GET".equals(method)) throw new IOException("nur GET und POST");
            connection = (HttpURLConnection) target.openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(Math.max(1000, Math.min(timeoutMs, 15_000)));
            connection.setReadTimeout(Math.max(1000, timeoutMs));
            connection.setUseCaches(false);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "AeroBot");
            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject headers = new JSONObject(headersJson);
                for (Iterator<String> keys = headers.keys(); keys.hasNext(); ) {
                    String key = keys.next();
                    // only plain names: no way to smuggle a second header line
                    if (key.matches("[A-Za-z0-9-]{1,40}")) connection.setRequestProperty(key, headers.optString(key).replaceAll("[\\r\\n]", ""));
                }
            }
            if (post) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(bytes);
                }
            }
            int status = connection.getResponseCode();
            String on = post ? null : Gateways.hop(url, status, connection.getHeaderField("Location"));
            if (on != null) {
                connection.disconnect();
                connection = (HttpURLConnection) new URL(on).openConnection();
                connection.setConnectTimeout(Math.max(1000, Math.min(timeoutMs, 15_000)));
                connection.setReadTimeout(Math.max(1000, timeoutMs));
                connection.setInstanceFollowRedirects(false);
                // (for "application/json" Arweave would wrap the file in an answer of its own)
                connection.setRequestProperty("Accept", "*/*");
                connection.setRequestProperty("User-Agent", "AeroBot");
                status = connection.getResponseCode();
            }
            InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            String text = in == null ? "" : read(in);
            host.httpAnswer(id, status, text, null);
        } catch (Exception e) {
            if (connection != null) connection.disconnect();
            host.httpAnswer(id, 0, null, describe(e));
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream input = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16 * 1024];
            int total = 0;
            for (int n; (n = input.read(buffer)) > 0; ) {
                total += n;
                if (total > MAX_BODY) throw new IOException("Antwort zu groß");
                out.write(buffer, 0, n);
            }
            return out.toString("UTF-8");
        }
    }

    static String describe(Exception e) {
        if (e instanceof UnknownHostException) return "Adresse nicht gefunden (kein Internet?)";
        if (e instanceof SocketTimeoutException) return "Zeitüberschreitung";
        if (e instanceof ConnectException) return "Verbindung abgelehnt";
        if (e instanceof SSLException) return "Verschlüsselte Verbindung fehlgeschlagen";
        String message = e.getMessage();
        return e.getClass().getSimpleName() + (message == null ? "" : ": " + message);
    }
}

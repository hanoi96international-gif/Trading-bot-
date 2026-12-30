package de.aerobot.rebalancer;

import android.util.JsonReader;
import android.util.JsonToken;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * The yields list of DefiLlama for the pool and vault finder (src/pools.ts, src/vaults.ts). The list has many
 * thousands of pools (several megabytes); it is read as a stream and only liquidity pools with some money in them
 * and single-token vaults and lending markets with more money and a yield go to the page, with the fields the finders
 * show.
 */
final class Yields {
    /** Same as YIELDS_URL in src/pools.ts. */
    private static final String URL_POOLS = "https://yields.llama.fi/pools";
    /** Same as MIN_TVL_USD in src/pools.ts. */
    private static final double MIN_TVL_USD = 1_000;
    /** Same as MIN_VAULT_TVL_USD in src/vaults.ts. */
    private static final double MIN_VAULT_TVL_USD = 100_000;
    private static final int MAX_POOLS = 20_000;

    private Yields() {}

    static void load(EngineHost host, int id, int timeoutMs) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(URL_POOLS).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(Math.max(1000, Math.min(timeoutMs, 15_000)));
            connection.setReadTimeout(Math.max(1000, timeoutMs));
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "AeroBot");
            int status = connection.getResponseCode();
            if (status != 200) {
                connection.disconnect();
                host.httpAnswer(id, status, "", null);
                return;
            }
            JSONArray pools;
            try (InputStream in = connection.getInputStream()) {
                pools = read(in);
            }
            host.httpAnswer(id, 200, pools.toString(), null);
        } catch (Exception e) {
            if (connection != null) connection.disconnect();
            host.httpAnswer(id, 0, null, Trouble.describe(e));
        }
    }

    /** {"status": "success", "data": [pool, ...]}: the pools of the data array that the finder may show. */
    private static JSONArray read(InputStream in) throws IOException, JSONException {
        JSONArray result = new JSONArray();
        try (JsonReader reader = new JsonReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            reader.beginObject();
            while (reader.hasNext()) {
                if (!"data".equals(reader.nextName()) || reader.peek() != JsonToken.BEGIN_ARRAY) {
                    reader.skipValue();
                    continue;
                }
                reader.beginArray();
                while (reader.hasNext()) {
                    JSONObject pool = pool(reader);
                    if (pool != null && result.length() < MAX_POOLS) result.put(pool);
                }
                reader.endArray();
            }
            reader.endObject();
        }
        return result;
    }

    /**
     * One pool, or null if it is neither a liquidity pool of two or more tokens with enough TVL nor a single-token
     * vault or market with more TVL and a yield (without one it is collateral of a lending market).
     */
    private static JSONObject pool(JsonReader reader) throws IOException, JSONException {
        if (reader.peek() != JsonToken.BEGIN_OBJECT) {
            reader.skipValue();
            return null;
        }
        JSONObject pool = new JSONObject();
        String exposure = null;
        double tvl = -1;
        double apy = -1;
        reader.beginObject();
        while (reader.hasNext()) {
            String name = reader.nextName();
            switch (name) {
                case "pool":
                case "chain":
                case "project":
                case "symbol":
                case "poolMeta":
                    putString(reader, pool, name);
                    break;
                case "exposure":
                    exposure = putString(reader, pool, name);
                    break;
                case "tvlUsd":
                    tvl = putNumber(reader, pool, name);
                    break;
                case "apy":
                    apy = putNumber(reader, pool, name);
                    break;
                case "apyBase":
                case "apyReward":
                case "apyMean30d":
                case "apyBase7d":
                case "apyPct1D":
                case "apyPct7D":
                case "apyPct30D":
                case "volumeUsd1d":
                case "volumeUsd7d":
                case "sigma":
                case "il7d":
                case "count":
                    putNumber(reader, pool, name);
                    break;
                case "underlyingTokens":
                    putStrings(reader, pool, name);
                    break;
                case "ilRisk":
                    putString(reader, pool, name);
                    break;
                case "stablecoin":
                case "outlier":
                    if (reader.peek() == JsonToken.BOOLEAN) pool.put(name, reader.nextBoolean());
                    else reader.skipValue();
                    break;
                default:
                    reader.skipValue();
            }
        }
        reader.endObject();
        if (!pool.has("pool") || !pool.has("symbol")) return null;
        if ("single".equals(exposure)) return tvl >= MIN_VAULT_TVL_USD && apy > 0.05 ? pool : null;
        if (exposure != null && !"multi".equals(exposure)) return null;
        if (tvl < MIN_TVL_USD) return null;
        return pool;
    }

    private static String putString(JsonReader reader, JSONObject pool, String name) throws IOException, JSONException {
        if (reader.peek() != JsonToken.STRING) {
            reader.skipValue();
            return null;
        }
        String value = reader.nextString();
        pool.put(name, value);
        return value;
    }

    /** An array of strings (token addresses); anything else in it is left out. */
    private static void putStrings(JsonReader reader, JSONObject pool, String name) throws IOException, JSONException {
        if (reader.peek() != JsonToken.BEGIN_ARRAY) {
            reader.skipValue();
            return;
        }
        JSONArray values = new JSONArray();
        reader.beginArray();
        while (reader.hasNext()) {
            if (reader.peek() == JsonToken.STRING && values.length() < 8) values.put(reader.nextString());
            else reader.skipValue();
        }
        reader.endArray();
        pool.put(name, values);
    }

    private static double putNumber(JsonReader reader, JSONObject pool, String name) throws IOException, JSONException {
        if (reader.peek() != JsonToken.NUMBER) {
            reader.skipValue();
            return -1;
        }
        double value = reader.nextDouble();
        if (Double.isNaN(value) || Double.isInfinite(value)) return -1;
        pool.put(name, value);
        return value;
    }
}

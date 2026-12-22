// Candles of the trading bot (src/trading/): parsers for the two sources the app asks, and helpers that keep only
// closed candles on a regular time grid. Hyperliquid (api.hyperliquid.xyz, candleSnapshot) has deep markets for the
// big coins and up to 5000 candles per request; GeckoTerminal gives the candles of any DEX pool (up to 1000).

export interface Candle {
  /** Open time in ms. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type Timeframe = '1h' | '4h' | '1d';

export const TIMEFRAMES: readonly Timeframe[] = ['1h', '4h', '1d'];

export const TIMEFRAME_MS: Record<Timeframe, number> = { '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 };

export const TIMEFRAME_LABELS: Record<Timeframe, string> = { '1h': '1 Stunde', '4h': '4 Stunden', '1d': '1 Tag' };

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && (TIMEFRAMES as readonly string[]).includes(value);
}

/** Candles per year (crypto trades around the clock). */
export function barsPerYear(timeframe: Timeframe): number {
  return (365 * 86_400_000) / TIMEFRAME_MS[timeframe];
}

/** The candles as columns for the indicators (oldest first). */
export interface Columns {
  length: number;
  t: Float64Array;
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  v: Float64Array;
}

export function columns(candles: readonly Candle[]): Columns {
  const n = candles.length;
  const cols: Columns = {
    length: n,
    t: new Float64Array(n),
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    v: new Float64Array(n),
  };
  candles.forEach((candle, i) => {
    cols.t[i] = candle.t;
    cols.o[i] = candle.o;
    cols.h[i] = candle.h;
    cols.l[i] = candle.l;
    cols.c[i] = candle.c;
    cols.v[i] = candle.v;
  });
  return cols;
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
}

/** A candle that can be used: finite prices above zero, high ≥ low; open and close moved into the range. */
function sane(candle: Candle): Candle | undefined {
  const { t, o, h, l, c } = candle;
  if (![t, o, h, l, c].every(Number.isFinite) || !(l > 0) || h < l) return undefined;
  const v = Number.isFinite(candle.v) && candle.v > 0 ? candle.v : 0;
  return { t, o: Math.min(h, Math.max(l, o)), h, l, c: Math.min(h, Math.max(l, c)), v };
}

/**
 * Sorts by time, drops duplicates (the later one wins), candles that are not closed at `now` and broken ones, and
 * fills gaps of the time grid with flat candles (a pool without trades in a period has no candle at GeckoTerminal).
 */
export function cleanCandles(candles: readonly Candle[], timeframeMs: number, now: number): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const raw of candles) {
    const candle = sane(raw);
    if (!candle || candle.t % timeframeMs !== 0 || candle.t + timeframeMs > now) continue;
    byTime.set(candle.t, candle);
  }
  const sorted = [...byTime.values()].sort((a, b) => a.t - b.t);
  const out: Candle[] = [];
  for (const candle of sorted) {
    const prev = out[out.length - 1];
    if (prev) {
      // at most a month of flat candles: a longer gap means the market was dead, start after it
      const missing = (candle.t - prev.t) / timeframeMs - 1;
      if (missing > (30 * 86_400_000) / timeframeMs) out.length = 0;
      else for (let k = 1; k <= missing; k++) out.push({ t: prev.t + k * timeframeMs, o: prev.c, h: prev.c, l: prev.c, c: prev.c, v: 0 });
    }
    out.push(candle);
  }
  return out;
}

/** Adds fresh candles to stored ones (same time: the fresh one wins) and keeps the newest `max`. */
export function mergeCandles(old: readonly Candle[], fresh: readonly Candle[], max: number): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const candle of old) byTime.set(candle.t, candle);
  for (const candle of fresh) byTime.set(candle.t, candle);
  return [...byTime.values()].sort((a, b) => a.t - b.t).slice(-max);
}

// --- Hyperliquid ---------------------------------------------------------------------------------------------------

export const HYPERLIQUID_INFO_URL = 'https://api.hyperliquid.xyz/info';

/** At most this many candles per request (Hyperliquid's limit). */
export const HYPERLIQUID_MAX_CANDLES = 5000;

/**
 * Hyperliquid coin for a token symbol (wrapped and bridged versions count as the coin: WETH → ETH, cbBTC → BTC,
 * WHYPE → HYPE). Hyperliquid's perpetual markets follow the spot price closely and trade around the clock.
 */
const HYPERLIQUID_COINS: Record<string, string> = {
  BTC: 'BTC', WBTC: 'BTC', CBBTC: 'BTC', UBTC: 'BTC', BTCB: 'BTC', TBTC: 'BTC', 'BTC.B': 'BTC',
  ETH: 'ETH', WETH: 'ETH', UETH: 'ETH', 'WETH.E': 'ETH',
  SOL: 'SOL', WSOL: 'SOL', USOL: 'SOL',
  HYPE: 'HYPE', WHYPE: 'HYPE',
  BNB: 'BNB', WBNB: 'BNB',
  AVAX: 'AVAX', WAVAX: 'AVAX',
  POL: 'POL', WPOL: 'POL', MATIC: 'POL', WMATIC: 'POL',
  XRP: 'XRP', CBXRP: 'XRP', UXRP: 'XRP',
  DOGE: 'DOGE', CBDOGE: 'DOGE',
  ADA: 'ADA', CBADA: 'ADA',
  LTC: 'LTC', CBLTC: 'LTC',
  LINK: 'LINK', UNI: 'UNI', AAVE: 'AAVE', ARB: 'ARB', OP: 'OP', AERO: 'AERO', CAKE: 'CAKE', CRV: 'CRV',
  LDO: 'LDO', PENDLE: 'PENDLE', ENA: 'ENA', MORPHO: 'MORPHO', ONDO: 'ONDO', PAXG: 'PAXG', MNT: 'MNT', WMNT: 'MNT',
  SUI: 'SUI', TRX: 'TRX', TON: 'TON', ZRO: 'ZRO', VIRTUAL: 'VIRTUAL', BRETT: 'BRETT', PEPE: 'kPEPE',
};

export function hyperliquidCoin(symbol: string): string | undefined {
  return HYPERLIQUID_COINS[symbol.trim().toUpperCase()];
}

/** The request for the last `count` closed candles of a coin. */
export function hyperliquidCandleRequest(coin: string, timeframe: Timeframe, count: number, now: number): { method: 'POST'; url: string; body: string; headers: Record<string, string> } {
  const ms = TIMEFRAME_MS[timeframe];
  const n = Math.min(HYPERLIQUID_MAX_CANDLES, Math.max(1, Math.floor(count)));
  const body = { type: 'candleSnapshot', req: { coin, interval: timeframe, startTime: now - (n + 1) * ms, endTime: now } };
  return { method: 'POST', url: HYPERLIQUID_INFO_URL, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
}

/** All perpetuals with funding and open interest (one request for every coin). */
export function hyperliquidContextsRequest(): { method: 'POST'; url: string; body: string; headers: Record<string, string> } {
  return { method: 'POST', url: HYPERLIQUID_INFO_URL, body: JSON.stringify({ type: 'metaAndAssetCtxs' }), headers: { 'content-type': 'application/json' } };
}

/** Funding and open interest of a perpetual on Hyperliquid. */
export interface PerpContext {
  /** Funding per year (0.11 = 11 %; Hyperliquid pays it every hour, positive: the longs pay the shorts). */
  funding: number;
  /** Open interest in dollars (contracts × mark price). */
  openInterestUsd: number;
}

/** The perpetuals of a metaAndAssetCtxs answer: [{ universe: [{ name }] }, [{ funding, openInterest, markPx }]]. */
export function parseHyperliquidContexts(body: unknown): Map<string, PerpContext> {
  const out = new Map<string, PerpContext>();
  if (!Array.isArray(body) || body.length < 2) throw new Error('Hyperliquid: unerwartete Antwort (keine Märkte)');
  const universe = (body[0] as { universe?: unknown } | null)?.universe;
  const contexts = body[1];
  if (!Array.isArray(universe) || !Array.isArray(contexts)) throw new Error('Hyperliquid: unerwartete Antwort (keine Märkte)');
  universe.forEach((asset, i) => {
    const name = (asset as { name?: unknown } | null)?.name;
    const ctx = contexts[i] as Record<string, unknown> | undefined;
    if (typeof name !== 'string' || !ctx) return;
    const funding = Number(ctx.funding);
    const openInterest = Number(ctx.openInterest);
    const mark = Number(ctx.markPx);
    if (!Number.isFinite(funding)) return;
    out.set(name, { funding: funding * 24 * 365, openInterestUsd: Number.isFinite(openInterest) && Number.isFinite(mark) ? openInterest * mark : 0 });
  });
  return out;
}

/** Candles of a candleSnapshot answer: [{ t, T, s, i, o, c, h, l, v, n }] with prices as strings. */
export function parseHyperliquidCandles(body: unknown, timeframe: Timeframe, now: number): Candle[] {
  if (!Array.isArray(body)) throw new Error('Hyperliquid: unerwartete Antwort (keine Liste von Kerzen)');
  const candles: Candle[] = [];
  for (const row of body) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    candles.push({ t: num(r.t), o: num(r.o), h: num(r.h), l: num(r.l), c: num(r.c), v: num(r.v) });
  }
  return cleanCandles(candles, TIMEFRAME_MS[timeframe], now);
}

// --- GeckoTerminal -------------------------------------------------------------------------------------------------

export const GECKO_API = 'https://api.geckoterminal.com/api/v2';

/** At most this many candles per request (GeckoTerminal's limit). */
export const GECKO_MAX_CANDLES = 1000;

/** GeckoTerminal's network of an app chain (undefined: GeckoTerminal does not know it). */
const GECKO_NETWORKS: Record<string, string> = {
  '1': 'eth',
  '10': 'optimism',
  '56': 'bsc',
  '130': 'unichain',
  '137': 'polygon_pos',
  '196': 'x-layer',
  '999': 'hyperevm',
  '4663': 'robinhood',
  '5000': 'mantle',
  '5042': 'arc',
  '8453': 'base',
  '42161': 'arbitrum',
  '43114': 'avax',
  '57073': 'ink',
};

export function geckoNetwork(chainId: string): string | undefined {
  return GECKO_NETWORKS[chainId];
}

/** The pools of a token, the largest first. */
export function geckoTokenPoolsUrl(network: string, token: string): string {
  return `${GECKO_API}/networks/${network}/tokens/${token.toLowerCase()}/pools?page=1`;
}

/** EVM addresses in lower case; Solana's (base58) as they are, their case counts. */
const geckoAddress = (address: string) => (address.startsWith('0x') ? address.toLowerCase() : address);

/** Candles of a pool, priced in dollars for `token` (one of the pool's two tokens). */
export function geckoOhlcvUrl(network: string, pool: string, timeframe: Timeframe, token: string, count = GECKO_MAX_CANDLES): string {
  const [period, aggregate] = timeframe === '1d' ? ['day', 1] : ['hour', timeframe === '4h' ? 4 : 1];
  const limit = Math.min(GECKO_MAX_CANDLES, Math.max(1, Math.floor(count)));
  return `${GECKO_API}/networks/${network}/pools/${geckoAddress(pool)}/ohlcv/${period}?aggregate=${aggregate}&limit=${limit}&currency=usd&token=${geckoAddress(token)}`;
}

/** The pool with the most liquidity that holds `token` (address), from a token-pools answer. */
export function parseGeckoTopPool(body: unknown, token: string): { address: string; name: string; reserveUsd: number } | undefined {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return undefined;
  const wanted = token.toLowerCase();
  let best: { address: string; name: string; reserveUsd: number } | undefined;
  for (const item of data) {
    const attributes = (item as { attributes?: Record<string, unknown> })?.attributes;
    const relationships = (item as { relationships?: Record<string, { data?: { id?: unknown } }> })?.relationships;
    if (!attributes || typeof attributes.address !== 'string') continue;
    const ids = [relationships?.base_token?.data?.id, relationships?.quote_token?.data?.id].map((id) => (typeof id === 'string' ? id.slice(id.indexOf('_') + 1).toLowerCase() : ''));
    if (!ids.includes(wanted)) continue;
    const reserveUsd = num(attributes.reserve_in_usd);
    if (!(reserveUsd > 0)) continue;
    if (!best || reserveUsd > best.reserveUsd) best = { address: attributes.address, name: String(attributes.name ?? ''), reserveUsd };
  }
  return best;
}

/** Candles of an OHLCV answer: data.attributes.ohlcv_list = [[time in s, o, h, l, c, volume], …], newest first. */
export function parseGeckoOhlcv(body: unknown, timeframe: Timeframe, now: number): Candle[] {
  const list = (body as { data?: { attributes?: { ohlcv_list?: unknown } } } | null)?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new Error('GeckoTerminal: unerwartete Antwort (keine Kerzen)');
  const candles: Candle[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    candles.push({ t: num(row[0]) * 1000, o: num(row[1]), h: num(row[2]), l: num(row[3]), c: num(row[4]), v: num(row[5]) });
  }
  return cleanCandles(candles, TIMEFRAME_MS[timeframe], now);
}

// Tokenized assets on Solana from Jupiter's list of verified tokens (one answer of a few megabytes): stocks, shares of
// companies before their listing, funds, metals and commodities, with their liquidity there. Jupiter marks them with
// tags ("stocks", "rwa", "prestocks" …); a token without its check never comes into the app's lists. Shared by
// solana-liste.mjs (stocks) and rwa-katalog.mjs (funds and metals).
import { createHash } from 'node:crypto';
import { FUND, PHYSICAL, isCompany, leverageOf } from './rwa-namen.mjs';

const URL = 'https://lite-api.jup.ag/tokens/v2/tag?query=verified';
const TAGS = new Set(['rwa', 'stocks', 'equities', 'commodities', 'prestocks', 'pre-ipo', 'tessera', 'shift']);

function issuerOf(token) {
  const tags = new Set(token.tags);
  if (tags.has('backpack') || /backpack securities/i.test(token.name)) return 'backpack';
  if (tags.has('xstocks') || /xstock/i.test(token.name)) return 'xstocks';
  if (tags.has('ondo') || /ondo/i.test(token.name)) return 'ondo';
  if (tags.has('prestocks') || /prestocks/i.test(token.name)) return 'prestocks';
  if (tags.has('tessera') || /tessera/i.test(token.name)) return 'tessera';
  return 'other';
}

/** "NVIDIA xStock" -> "NVIDIA", "Apple - Backpack Securities" -> "Apple". */
export function assetName(name) {
  return name
    .replace(/&amp;/g, '&')
    .replace(/\s*\([^)]*\b(?:tokeni[sz]ed|ondo|xstocks?|backpack|prestocks?|pre-ipo|tessera)\b[^)]*\)/gi, ' ')
    .replace(/\s*[-–]\s*backpack securities\b/gi, ' ')
    .replace(/\b(?:xstocks?|prestocks?|backpack securities|ondo tokenized|common stock|(?:class [a-c] )?ordinary shares)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,-]+$/, '')
    .trim();
}

/** Funds by their ticker where the name does not say it ("SPY xStock"). */
const FUND_TICKERS = new Set('SPY QQQ VTI VOO IVV IWM DIA GLD SLV IBIT TQQQ SQQQ SOXL SOXS TLT VT'.split(' '));

/** What the token follows: a share, a share before the listing, a metal, a commodity or a fund. */
function kindOf(token, issuer) {
  const tags = new Set(token.tags);
  if (issuer === 'prestocks' || issuer === 'tessera' || tags.has('pre-ipo')) return 'preipo';
  const name = assetName(token.name);
  const ticker = token.symbol.replace(/(x|on)$/, '').toUpperCase();
  if (FUND_TICKERS.has(ticker) || leverageOf(name, ticker) !== undefined) return 'fund';
  if ((FUND.test(name) || PHYSICAL.test(name)) && !isCompany(name)) return 'fund';
  if (tags.has('stocks') || tags.has('equities')) return 'stock';
  if (tags.has('commodities') || /gold|silver/i.test(name)) return /silver|gold|xau|xag|platin/i.test(`${name} ${token.symbol}`) ? 'metal' : 'commodity';
  return 'fund';
}

/**
 * What DexScreener counts in the best pool of these mints. Jupiter's own number misses pools: on 27.12.2026 it had 92 $
 * for Backpack's HOOD, whose pool at Orca held 13,179 $.
 */
async function screenerLiquidity(cached, mints) {
  const best = new Map();
  for (let start = 0; start < mints.length; start += 30) {
    const part = mints.slice(start, start + 30);
    const name = `ds-tokens-solana-${createHash('sha1').update(part.join(',')).digest('hex').slice(0, 12)}.json`;
    const pairs = await cached(name, `https://api.dexscreener.com/tokens/v1/solana/${part.join(',')}`, 250);
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      for (const mint of [pair.baseToken?.address, pair.quoteToken?.address]) {
        if (part.includes(mint)) best.set(mint, Math.max(best.get(mint) ?? 0, Number(pair.liquidity?.usd) || 0));
      }
    }
  }
  return best;
}

/**
 * The assets from `minUsd` liquidity on, the most liquid first; those of `kept` (mints the app has already) with any.
 * `cached(name, url, waitMs)` is the script's cache.
 */
export async function jupiterAssets(cached, minUsd, kept = new Set()) {
  const list = await cached('jup-verified.json', URL, 250);
  if (!Array.isArray(list)) throw new Error('Jupiter: unerwartete Antwort');
  const assets = list.filter((token) => (token.tags ?? []).some((tag) => TAGS.has(tag)) && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(token.id ?? ''));
  const other = await screenerLiquidity(cached, assets.filter((token) => (token.liquidity ?? 0) < minUsd).map((token) => token.id).sort());
  const liquidityOf = (token) => Math.max(token.liquidity ?? 0, other.get(token.id) ?? 0);
  return assets
    .filter((token) => liquidityOf(token) >= minUsd || kept.has(token.id))
    .map((token) => {
      const issuer = issuerOf(token);
      return {
        mint: token.id,
        symbol: String(token.symbol).trim(),
        name: assetName(token.name) || token.symbol,
        fullName: token.name.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(),
        issuer,
        kind: kindOf(token, issuer),
        // only icons on Jupiter's own image server (the app's logo service fetches from there)
        icon: /^https:\/\/static\.datapi\.jup\.ag\/token-icons\/([\w-]+\.\w+)$/.exec(token.icon ?? '')?.[1] ?? '',
        liquidityUsd: Math.round(liquidityOf(token)),
        marketCapUsd: token.mcap ? Math.round(token.mcap) : undefined,
      };
    })
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd || a.mint.localeCompare(b.mint));
}

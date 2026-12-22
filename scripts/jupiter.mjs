// Tokenized assets on Solana from Jupiter's list of verified tokens (one answer of a few megabytes): stocks, shares of
// companies before their listing, funds, metals and commodities, with their liquidity there. Jupiter marks them with
// tags ("stocks", "rwa", "prestocks" …); a token without its check never comes into the app's lists. Shared by
// solana-liste.mjs (stocks) and rwa-katalog.mjs (funds and metals).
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

/** The assets from `minUsd` liquidity on, the most liquid first. `cached(name, url, waitMs)` is the script's cache. */
export async function jupiterAssets(cached, minUsd) {
  const list = await cached('jup-verified.json', URL, 250);
  if (!Array.isArray(list)) throw new Error('Jupiter: unerwartete Antwort');
  return list
    .filter((token) => (token.tags ?? []).some((tag) => TAGS.has(tag)) && (token.liquidity ?? 0) >= minUsd && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(token.id ?? ''))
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
        liquidityUsd: Math.round(token.liquidity),
        marketCapUsd: token.mcap ? Math.round(token.mcap) : undefined,
      };
    })
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd || a.mint.localeCompare(b.mint));
}

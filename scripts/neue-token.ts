// For scripts/pool-verzeichnis.ts: the tokens of the known issuers of tokenized funds and stocks that have a pool by now
// and that the lists of the app do not have (src/learned-tokens.ts): on 27.12.2026 those were 90, a month after the lists
// were made anew. What an issuer's token is says CoinGecko's whole list (its address on every chain), Robinhood's factory
// and Coinbase's contract; a wrapped xStock is one if its asset() is an xStock. Never the name alone: DexScreener has
// dozens of "(Ondo Tokenized)" nobody at Ondo has ever seen.
import { Contract, type AbstractProvider } from 'ethers';
import { fundAddresses, trustedToken } from '../src/fund-tokens.ts';
import type { LearnedToken } from '../src/learned-tokens.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS, GECKO_API } from '../src/pool-sources.ts';
import { RWA_ISSUERS, RWA_SOLANA, RWA_TOKENS, rwaTokenOnSolana, stockTicker } from '../src/rwa.ts';
import { poolSide } from '../src/screener.ts';
import { solanaStock } from '../src/stock-tokens.ts';
import { coinbaseTokens } from './coinbase-tokens.mjs';
import { robinhoodTokens } from './robinhood-tokens.mjs';
import { isFund, issuerOfCoin, leverageOf, shortName } from './rwa-namen.mjs';
import { SOLANA_PARTNERS } from './solana-pools.ts';

const COINS_URL = 'https://api.coingecko.com/api/v3/coins/list?include_platform=true';
/** CoinGecko's platforms of the app's chains. */
const PLATFORMS: Record<string, string> = {
  ethereum: '1', base: '8453', 'arbitrum-one': '42161', 'optimistic-ethereum': '10', 'binance-smart-chain': '56', 'polygon-pos': '137', avalanche: '43114',
  unichain: '130', ink: '57073', robinhood: '4663', arc: '5042', 'x-layer': '196', mantle: '5000', hyperevm: '999', solana: RWA_SOLANA,
};
/** Where wrapped xStocks are traded. */
const WRAPPER_CHAINS = ['196', '57073', '5000', '999', '1', '56', '42161', '8453'];
/** So many tickers of xStocks are searched for a wrapper in one run. */
const SEARCHES = 120;
const ASSET = '0x38d52e0f';

interface Coin {
  name: string;
  symbol: string;
  platforms?: Record<string, string>;
}
export interface Asking {
  screener: (url: string) => Promise<any>;
  gecko: (url: string) => Promise<any>;
  node: (chainId: string) => AbstractProvider;
  each: <T>(list: readonly T[], atOnce: number, run: (entry: T) => Promise<void>) => Promise<void>;
  say: (...text: unknown[]) => void;
}

const chunks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, (at + 1) * size));
const known = (chainId: string, address: string): boolean => (chainId === RWA_SOLANA ? rwaTokenOnSolana(address) !== undefined || solanaStock(address) !== undefined : trustedToken(chainId, address));
const small = (chainId: string, address: string): string => (chainId === RWA_SOLANA ? address : address.toLowerCase());

/** What a token of an issuer is, from its name and symbol. */
export function assetOf(chainId: string, address: string, symbol: string, fullName: string, issuer: string): LearnedToken {
  const name = shortName(fullName) || symbol;
  const ticker = stockTicker(symbol, issuer);
  const leverage = leverageOf(name, ticker);
  const fund = isFund(name) || RWA_TOKENS.some((token) => token.ticker === ticker && token.kind !== 'stock');
  return { chainId, address: small(chainId, address), symbol: symbol.trim(), name: name.slice(0, 90), issuer, fund, ...(fund && leverage !== undefined ? { leverage } : {}), liquidityUsd: 0 };
}

async function coins(): Promise<Coin[]> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const list = await fetch(COINS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(60_000) }).then(async (answer) => (answer.ok ? ((await answer.json()) as Coin[]) : undefined)).catch(() => undefined);
    if (Array.isArray(list) && list.length > 5_000) return list;
    if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, 30_000 * attempt));
  }
  return [];
}

/** The tokens at these addresses whose asset() is an xStock, with the name of that. */
async function wrapped(chainId: string, addresses: readonly string[], xstocks: ReadonlyMap<string, Coin>, node: Asking['node']): Promise<LearnedToken[]> {
  const out: LearnedToken[] = [];
  for (const part of chunks(addresses, 90)) {
    const answer = await node(chainId).call({ to: MULTICALL3, data: aggregate3Data(part.map((to) => ({ to, data: ASSET }))) });
    for (const [at, { success, returnData }] of (decodeAggregate3(answer, part.length) ?? []).entries()) {
      const coin = success && returnData.length === 66 ? xstocks.get(`0x${returnData.slice(26).toLowerCase()}`) : undefined;
      if (!coin) continue;
      const symbol = (await new Contract(part[at]!, ['function symbol() view returns (string)'], node(chainId)).symbol!().catch(() => undefined));
      if (symbol) out.push(assetOf(chainId, part[at]!, symbol, coin.name, 'xstocks'));
    }
  }
  return out;
}

/** `turn` counts the runs: the search for wrappers goes on where the last one ended. */
export async function newTokens({ screener, gecko, node, each, say }: Asking, turn: number): Promise<LearnedToken[]> {
  const candidates = new Map<string, LearnedToken>();
  const add = (token: LearnedToken) => {
    if (!known(token.chainId, token.address)) candidates.set(`${token.chainId}:${token.address}`, token);
  };
  const list = await coins();
  const xstocks = new Map<string, Coin>();
  for (const coin of list) {
    const issuer = issuerOfCoin(coin);
    if (!issuer || !Object.hasOwn(RWA_ISSUERS, issuer)) continue;
    for (const [platform, address] of Object.entries(coin.platforms ?? {})) {
      const chainId = PLATFORMS[platform];
      if (!chainId || !(chainId === RWA_SOLANA ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[0-9a-fA-F]{40}$/).test(address)) continue;
      if (issuer === 'xstocks' && chainId !== RWA_SOLANA) xstocks.set(address.toLowerCase(), coin);
      add(assetOf(chainId, address, coin.symbol.toUpperCase(), coin.name, issuer));
    }
  }
  const [hood, base] = await Promise.all([robinhoodTokens().catch(() => []), coinbaseTokens().catch(() => [])]);
  for (const { address, symbol, name } of hood) add(assetOf('4663', address, symbol, name, 'robinhood'));
  for (const { address, symbol, name, supply } of base) if (supply > 0) add(assetOf('8453', address, symbol, name, 'coinbase'));

  // wrapped xStocks: those of one chain tried on the others, and what DexScreener finds under their names
  const wrappers = new Map<string, Set<string>>(WRAPPER_CHAINS.map((chainId) => [chainId, new Set()]));
  for (const { address, symbol } of fundAddresses().values()) if (/^w[A-Z.]+x$/.test(symbol)) for (const own of wrappers.values()) own.add(address);
  const tickers = [...new Set([...xstocks.values()].map((coin) => stockTicker(coin.symbol, 'xstocks')))].sort();
  const from = tickers.length ? (turn * SEARCHES) % tickers.length : 0;
  await each([...tickers, ...tickers].slice(from, from + Math.min(SEARCHES, tickers.length)), 8, async (ticker) => {
    const raw = await screener(`${DEXSCREENER_API}/latest/dex/search?q=${encodeURIComponent(`w${ticker}x`)}`).catch(() => undefined);
    for (const pair of raw?.pairs ?? []) {
      const chainId = Object.keys(DEXSCREENER_CHAINS).find((id) => DEXSCREENER_CHAINS[id] === pair.chainId);
      for (const side of [pair.baseToken, pair.quoteToken]) if (chainId && /^w[A-Z.]+x$/.test(side?.symbol ?? '')) wrappers.get(chainId)?.add(String(side.address).toLowerCase());
    }
  });
  await Promise.all(
    [...wrappers].map(async ([chainId, addresses]) => {
      const open = [...addresses].filter((address) => !known(chainId, address));
      for (const token of await wrapped(chainId, open, xstocks, node).catch(() => [])) add(token);
    }),
  );

  // which of them are traded at all
  const traded = new Map<string, LearnedToken>();
  const byChain = new Map<string, LearnedToken[]>();
  for (const token of candidates.values()) byChain.set(token.chainId, [...(byChain.get(token.chainId) ?? []), token]);
  // (a pool against a coin nobody knows is none: any price stands there, src/pool-numbers.ts)
  const partners = new Set(SOLANA_PARTNERS);
  const [counting, unsure] = [new Set<string>(), new Map<string, LearnedToken>()];
  const read = (chainId: string, pairs: unknown, wanted: readonly LearnedToken[]) => {
    for (const pair of Array.isArray(pairs) ? pairs : []) {
      const sides = [pair.baseToken, pair.quoteToken].map((side) => small(chainId, String(side?.address ?? '')));
      for (const [at, address] of sides.entries()) {
        const token = wanted.find((entry) => entry.address === address);
        if (!token) continue;
        const side = chainId === RWA_SOLANA ? undefined : poolSide(pair, chainId, address);
        const key = `${chainId}:${address}`;
        if (side ? !side.counts : !partners.has(sides[1 - at]!)) {
          unsure.set(key, token);
          continue;
        }
        counting.add(key);
        keep(token, side ? side.liquidityUsd : Number(pair.liquidity?.usd) || 0, String((at ? pair.quoteToken : pair.baseToken).symbol ?? ''));
      }
    }
  };
  const calls = [...byChain].flatMap(([chainId, tokens]) => chunks(tokens, 30).map((part) => ({ chainId, part })));
  const missed: { what: string; again: () => Promise<string | undefined> }[] = [];
  /** One question; `use` says whether that was an answer. What stays without one is asked again at the end. */
  const question = async (what: string, get: () => Promise<any>, use: (answer: any) => boolean) => {
    const again = async () => {
      try {
        return use(await get()) ? undefined : 'keine brauchbare Antwort';
      } catch (error) {
        return String((error as Error).message ?? error).replace(/: https?:.*$/s, '');
      }
    };
    const why = await again();
    if (why) missed.push({ what, again });
  };
  const keep = (token: LearnedToken, usd: number, symbol?: string) => {
    const key = `${token.chainId}:${token.address}`;
    const before = traded.get(key);
    if (usd > (before?.liquidityUsd ?? 0)) traded.set(key, { ...token, symbol: symbol?.trim() || before?.symbol || token.symbol, liquidityUsd: Math.round(usd) });
  };
  await each(calls.filter(({ chainId }) => chainId === RWA_SOLANA || DEXSCREENER_CHAINS[chainId]), 8, async ({ chainId, part }) => {
    const addresses = part.map((token) => token.address);
    const url = `${DEXSCREENER_API}/tokens/v1/${chainId === RWA_SOLANA ? 'solana' : DEXSCREENER_CHAINS[chainId]}/${addresses.join(',')}`;
    await question(`DexScreener, ${part.length} Token auf ${chainId}`, () => screener(url), (pairs) => {
      read(chainId, pairs, part);
      return Array.isArray(pairs);
    });
  });
  // (that answer names one pool of a token, not always the best)
  const again = [...unsure].filter(([key]) => !counting.has(key)).map(([, token]) => token);
  await each(again, 8, async (token) => {
    const url = `${DEXSCREENER_API}/token-pairs/v1/${token.chainId === RWA_SOLANA ? 'solana' : DEXSCREENER_CHAINS[token.chainId]}/${token.address}`;
    await question(`DexScreener, ${token.symbol} auf ${token.chainId}`, () => screener(url), (pairs) => {
      read(token.chainId, pairs, [token]);
      return Array.isArray(pairs);
    });
  });
  // (DexScreener does not know X Layer)
  for (const { part } of calls.filter((call) => call.chainId === '196')) {
    const url = `${GECKO_API}/networks/x-layer/tokens/multi/${part.map((token) => token.address).join(',')}`;
    await question(`GeckoTerminal, ${part.length} Token auf 196 ab ${part[0]!.symbol}`, () => gecko(url), (raw) => {
      for (const { attributes } of raw?.data ?? []) {
        const token = part.find(({ address }) => address === String(attributes?.address ?? '').toLowerCase());
        if (token) keep(token, Number(attributes.total_reserve_in_usd) || 0, String(attributes.symbol ?? ''));
      }
      return Array.isArray(raw?.data);
    });
  }
  // a limit is over by now
  const silent: string[] = [];
  for (const { what, again: retry } of missed) {
    const why = await retry();
    if (why) silent.push(`${what} (${why})`);
  }
  say(`Neue Token: ${list.length} Coins bei CoinGecko, ${candidates.size} Verträge der Emittenten nicht in den Listen, ${traded.size} davon gehandelt, ${again.filter((token) => !counting.has(`${token.chainId}:${token.address}`)).length} nur gegen fremde Token; ${calls.length + again.length} Abfragen, ${missed.length} noch einmal gefragt, ${silent.length} ohne Antwort${silent.length ? `: ${silent.join('; ')}` : ''}`);
  return [...traded.values()];
}

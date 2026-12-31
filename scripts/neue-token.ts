// For scripts/pool-verzeichnis.ts: the tokens of the known issuers of tokenized funds and stocks that lie in a pool and
// that the lists of the app do not have (src/learned-tokens.ts). Which tokens there are the pools say themselves (from the
// lists the DEXes keep on their chains, pool-scan/lesen.ts), whose they are the issuers' own contracts (herausgeber.ts).
// Never the name alone: there are dozens of "(Ondo Tokenized)" nobody at Ondo has ever seen. CoinGecko is only heard
// where nobody else can say it, and for Solana Jupiter's list of verified tokens is read (jupiter.mjs).
import type { AbstractProvider } from 'ethers';
import { trustedToken } from '../src/fund-tokens.ts';
import type { LearnedToken } from '../src/learned-tokens.ts';
import { everyToken } from '../src/pool-factories.ts';
import { RWA_ISSUERS, RWA_SOLANA, RWA_TOKENS, rwaTokenAt, rwaTokenOnSolana, stockTicker } from '../src/rwa.ts';
import { solanaStock, stockName, stockTokenAt } from '../src/stock-tokens.ts';
import { type Findings, type Node, namesOf, tokensOfIssuers } from './herausgeber.ts';
import { jupiterAssets } from './jupiter.mjs';
import { robinhoodTokens } from './robinhood-tokens.mjs';
import { isFund, issuerOfCoin, leverageOf, shortName } from './rwa-namen.mjs';
import { type NamedToken, XstockMakers } from './xstocks.ts';

const COINS_URL = 'https://api.coingecko.com/api/v3/coins/list?include_platform=true';
/** CoinGecko's platforms of the app's chains. */
const PLATFORMS: Record<string, string> = {
  ethereum: '1', base: '8453', 'arbitrum-one': '42161', 'optimistic-ethereum': '10', 'binance-smart-chain': '56', 'polygon-pos': '137', avalanche: '43114',
  unichain: '130', ink: '57073', robinhood: '4663', arc: '5042', 'x-layer': '196', mantle: '5000', hyperevm: '999',
};
const SAFETY_URL = 'https://api.gopluslabs.io/api/v1/token_security';
/** GoPlus lets nobody ask faster. */
const SAFETY_GAP_MS = 2_300;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What a token of an issuer is, from its name and symbol. */
export function assetOf(chainId: string, address: string, symbol: string, fullName: string, issuer: string): LearnedToken {
  const ticker = stockTicker(symbol, issuer);
  const plain = shortName(fullName) || symbol;
  // ("EQX Tokenized MSFT" names nothing but the ticker)
  const name = plain.toUpperCase() === ticker ? (stockName(ticker) ?? plain) : plain;
  const leverage = leverageOf(name, ticker);
  const fund = isFund(name) || RWA_TOKENS.some((token) => token.ticker === ticker && token.kind !== 'stock');
  return { chainId, address: chainId === RWA_SOLANA ? address : address.toLowerCase(), symbol: symbol.trim(), name: name.slice(0, 90), issuer, fund, ...(fund && leverage !== undefined ? { leverage } : {}), liquidityUsd: 0 };
}

/** What the issuers and others say of their tokens, read once a run. */
export interface Sources {
  xstocks?: XstockMakers;
  /** Every token Robinhood's factory announced. */
  robinhood: ReadonlySet<string>;
  /** The issuer in CoinGecko's name of a contract, by "chain:address". */
  coins: ReadonlyMap<string, string>;
  /** Every contract CoinGecko lists, by "chain:address": a coin of its own, whatever it is called. */
  listed: ReadonlySet<string>;
  /** Who made a contract, by "chain:address", as GoPlus said once: that never changes, so the runs hand it on. */
  makers: Record<string, string>;
}

async function coinNames(): Promise<Pick<Sources, 'coins' | 'listed'>> {
  const [coins, listed] = [new Map<string, string>(), new Set<string>()];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const list = await fetch(COINS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(60_000) }).then(async (answer) => (answer.ok ? ((await answer.json()) as unknown) : undefined)).catch(() => undefined);
    if (Array.isArray(list) && list.length > 5_000) {
      for (const coin of list as { name: string; symbol: string; platforms?: Record<string, string> }[]) {
        const issuer = issuerOfCoin(coin);
        for (const [platform, address] of Object.entries(coin.platforms ?? {})) {
          if (platform === RWA_SOLANA) listed.add(`${RWA_SOLANA}:${address}`);
          if (!PLATFORMS[platform] || !/^0x[0-9a-fA-F]{40}$/.test(address)) continue;
          listed.add(`${PLATFORMS[platform]}:${address.toLowerCase()}`);
          if (issuer) coins.set(`${PLATFORMS[platform]}:${address.toLowerCase()}`, issuer);
        }
      }
      return { coins, listed };
    }
    if (attempt < 3) await pause(20_000 * attempt);
  }
  return { coins, listed };
}

/** One that does not answer is missing for this run: its new tokens come with the next. */
export async function readSources(node: (chainId: string) => AbstractProvider, makers: Record<string, string>, say: (text: string) => void): Promise<Sources> {
  const missing: string[] = [];
  const or = <T>(name: string, read: Promise<T>, instead: T): Promise<T> => read.catch(() => (missing.push(name), instead));
  const [xstocks, hood, { coins, listed }] = await Promise.all([or('Fabriken der xStocks', XstockMakers.read(node('1')), undefined), or('Fabrik von Robinhood', robinhoodTokens() as Promise<{ address: string }[]>, []), coinNames()]);
  if (!coins.size) missing.push('CoinGecko');
  say(`Herausgeber: ${hood.length} Token aus der Fabrik von Robinhood, ${coins.size} Verträge bei CoinGecko mit einem Herausgeber im Namen${missing.length ? `; ohne Antwort: ${missing.join(', ')}` : ''}`);
  return { ...(xstocks ? { xstocks } : {}), robinhood: new Set(hood.map(({ address }) => address)), coins, listed, makers };
}

let nextAsk = 0;
/** The wallet or contract that made a token; undefined where GoPlus does not know it. */
async function makerOf(makers: Record<string, string>, chainId: string, address: string): Promise<string | undefined> {
  const key = `${chainId}:${address}`;
  if (makers[key]) return makers[key];
  // (it does not know HyperEVM)
  if (chainId === '999') return undefined;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const at = Math.max(nextAsk, Date.now());
    nextAsk = at + SAFETY_GAP_MS;
    await pause(at - Date.now());
    const answer = await fetch(`${SAFETY_URL}/${chainId}?contract_addresses=${address}`, { signal: AbortSignal.timeout(20_000) }).then((response) => response.json() as Promise<{ code?: number; result?: Record<string, { creator_address?: string }> }>).catch(() => undefined);
    if (answer?.code === 1) {
      const maker = answer.result?.[address]?.creator_address?.toLowerCase();
      if (maker) makers[key] = maker;
      return maker;
    }
    nextAsk = Math.max(nextAsk, Date.now() + 5_000 * attempt);
  }
  return undefined;
}

const issuerAt = (chainId: string, address: string): string | undefined => (rwaTokenAt(chainId, address) ?? stockTokenAt(chainId, address))?.issuer;

export interface NewTokens extends Pick<Findings, 'open' | 'mute'> {
  tokens: LearnedToken[];
  /** What the contracts of all of them say, whoever made them. */
  named: NamedToken[];
}

/** Which of the tokens in the pools of a chain that the app does not know are those of a known issuer (`seen`: with the money in their pools). */
export async function newTokensOn(chainId: string, node: Node, seen: ReadonlyMap<string, number>, sources: Sources): Promise<NewTokens> {
  const strangers = [...seen.keys()].filter((address) => !/^0x0{40}$/.test(address) && !trustedToken(chainId, address));
  const { named, mute: nameless } = await namesOf(node, strangers);
  const { proven, open, mute } = await tokensOfIssuers(chainId, node, named, {
    known: everyToken(chainId),
    issuerOf: (address) => issuerAt(chainId, address),
    ...(sources.xstocks ? { xstocks: sources.xstocks } : {}),
    ...(chainId === '4663' ? { robinhood: sources.robinhood } : {}),
    makerOf: (chain, address) => makerOf(sources.makers, chain, address),
    coinAt: (chain, address) => sources.coins.get(`${chain}:${address}`),
  });
  const worth = (address: string) => Math.round(seen.get(address) ?? 0);
  return {
    tokens: proven
      .filter(({ issuer, symbol }) => symbol && Object.hasOwn(RWA_ISSUERS, issuer))
      .map(({ address, symbol, name, issuer, plain }) => ({ ...assetOf(chainId, address, symbol, plain?.name ?? name, issuer), liquidityUsd: worth(address) })),
    named,
    open: open.sort((a, b) => worth(b.address) - worth(a.address)),
    mute: mute + nameless,
  };
}

/** The same for Solana: what Jupiter has checked and no list of the app has. */
export async function newOnSolana(ask: (url: string) => Promise<unknown>, leastUsd: number): Promise<LearnedToken[]> {
  const assets = await jupiterAssets((_name, url) => ask(url), leastUsd);
  return assets
    .filter(({ mint, issuer }) => issuer !== 'other' && Object.hasOwn(RWA_ISSUERS, issuer) && !rwaTokenOnSolana(mint) && !solanaStock(mint))
    .map(({ mint, symbol, fullName, issuer, liquidityUsd }) => ({ ...assetOf(RWA_SOLANA, mint, symbol, fullName, issuer), liquidityUsd }));
}

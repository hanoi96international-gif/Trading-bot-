// The tokens the directory of pools has learned (src/learned-tokens.ts), for the scripts that write the app's own lists
// (token-liste.mjs, rwa-katalog.mjs): new funds and stocks of the known issuers that lie in a pool, each proven at the
// issuer's own contracts by the program that makes the directory several times a day (herausgeber.ts). In a list of the
// app the bots may buy them too. Read from the published directory, or from a file made here (VERZEICHNIS=<pools.json>).
import { readFileSync } from 'node:fs';
import type { LearnedToken } from '../src/learned-tokens.ts';
import { type DirectoryPool, type PoolDirectory, type SolanaDirectoryPool, readDirectory } from '../src/pool-directory.ts';
import { stockTicker } from '../src/rwa.ts';

const PUBLISHED = 'https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/pool-daten/pools.json';

let reading: Promise<PoolDirectory> | undefined;
/** Throws where the directory is not to be had: a list made without it would look as if there were nothing new. */
const directory = (file = process.env.VERZEICHNIS): Promise<PoolDirectory> =>
  (reading ??= (async () => {
    if (file) return readDirectory(JSON.parse(readFileSync(file, 'utf8')));
    const answer = await fetch(PUBLISHED, { signal: AbortSignal.timeout(60_000) });
    if (!answer.ok) throw new Error(`Pool-Verzeichnis: HTTP ${answer.status}`);
    return readDirectory(await answer.json());
  })());
export const directoryTokens = async (file?: string): Promise<readonly LearnedToken[]> => (await directory(file)).tokens;

/** Its pools on the EVM chains that the bot can manage. */
export const directoryPools = async (file?: string): Promise<readonly DirectoryPool[]> => (await directory(file)).pools;
/** Its pools on Solana, of all tokens, with what lies in them. */
export const directoryOnSolana = async (file?: string): Promise<readonly SolanaDirectoryPool[]> => (await directory(file)).onSolana;

/** What lies in the pools of each token that the bot can manage, in dollars, by "chain:address". */
export async function directoryMoney(file?: string): Promise<Map<string, number>> {
  const money = new Map<string, number>();
  for (const { chainId, tokens, tvlUsd } of await directoryPools(file)) {
    for (const token of tokens) money.set(`${chainId}:${token.toLowerCase()}`, (money.get(`${chainId}:${token.toLowerCase()}`) ?? 0) + tvlUsd);
  }
  return money;
}

/** One chain of a fund in the catalog. */
interface FundChain {
  chainId: string;
  address: string;
  liquidityUsd: number;
  symbol?: string;
}
interface Fund {
  symbol: string;
  issuer: string;
  ticker?: string;
  chains: readonly FundChain[];
}

/**
 * The learned funds on the EVM chains as the catalog needs them: `joined` are chains more of a fund it has from the same
 * issuer (never a second entry for one fund), `fresh` the funds it does not have.
 */
export function fundsForCatalog<T extends Fund>(tokens: readonly LearnedToken[], catalog: readonly T[]): { joined: { fund: T; chain: FundChain }[]; fresh: LearnedToken[] } {
  const known = new Set(catalog.flatMap(({ chains }) => chains.map(({ chainId, address }) => `${chainId}:${address}`)));
  const [joined, fresh]: [{ fund: T; chain: FundChain }[], LearnedToken[]] = [[], []];
  for (const token of tokens) {
    const { chainId, address, symbol, issuer, liquidityUsd } = token;
    if (!token.fund || !/^\d+$/.test(chainId) || known.has(`${chainId}:${address}`)) continue;
    known.add(`${chainId}:${address}`);
    const fund = catalog.find((entry) => entry.issuer === issuer && entry.ticker === stockTicker(symbol, issuer));
    if (fund) joined.push({ fund, chain: { chainId, address, liquidityUsd, ...(symbol === fund.symbol ? {} : { symbol }) } });
    else fresh.push(token);
  }
  return { joined, fresh };
}

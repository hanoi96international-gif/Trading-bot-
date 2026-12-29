// The tokenized funds, stocks, metals and commodities of the app by the addresses of their tokens: which tokens of a pool
// are one, and which a search in the pool finder means ("S&P 500" finds the pools of SPYx, SPYon, IVVon …).
import { CHAINS } from './chains.ts';
import { onLearned } from './learned-tokens.ts';
import { knownTokens } from './prices.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaToken, rwaSearchText } from './rwa.ts';
import { matchesWords, meaningWords, searchWords } from './search.ts';
import { stockTokens } from './stock-tokens.ts';
import { listedToken, listedTokens } from './token-list.ts';

export interface FundAddress {
  chainId: string;
  address: string;
  symbol: string;
  /** Undefined for a token only the list of tokens has. */
  token?: RwaToken;
}

/** A search that fits more tokens than this means none of them ("aktie", "ondo"). */
const MOST_MEANT = 150;

let funds: ReadonlyMap<string, FundAddress> | undefined;
onLearned(() => {
  funds = undefined;
  texts = undefined;
});
/** Every one of them on the EVM chains, by "chain:address". */
export function fundAddresses(): ReadonlyMap<string, FundAddress> {
  if (funds) return funds;
  const all = new Map<string, FundAddress>();
  for (const token of [...RWA_TOKENS, ...stockTokens()]) {
    for (const { chainId, address } of token.chains) all.set(`${chainId}:${address.toLowerCase()}`, { chainId, address: address.toLowerCase(), symbol: token.symbol, token });
  }
  for (const { id } of CHAINS) {
    for (const { address, symbol, kind } of listedTokens(id)) {
      const key = `${id}:${address.toLowerCase()}`;
      if (['stock', 'fund', 'metal', 'commodity'].includes(kind) && !all.has(key)) all.set(key, { chainId: id, address: address.toLowerCase(), symbol });
    }
  }
  return (funds = all);
}

const builtIn = new Map<string, ReadonlySet<string>>();
/** The main coins of a chain, built into the app (small letters). */
function mainCoins(chainId: string): ReadonlySet<string> {
  let coins = builtIn.get(chainId);
  if (!coins) builtIn.set(chainId, (coins = new Set(knownTokens(chainId).map((token) => token.toLowerCase()))));
  return coins;
}

/** A token the app knows by its address: of its lists, the chain's main coins or a tokenized fund. */
export function trustedToken(chainId: string, token: string): boolean {
  const address = token.toLowerCase();
  return /^0x0{40}$/.test(address) || mainCoins(chainId).has(address) || listedToken(chainId, address) !== undefined || fundAddresses().has(`${chainId}:${address}`);
}

const chainName = (chainId: string): string => CHAINS.find((chain) => chain.id === chainId)?.name ?? '';
let texts: ReadonlyMap<string, string> | undefined;
/** What a search finds these tokens by, beside their symbol: name, ticker, theme, issuer; '' for other tokens. */
export function fundWords(chainId: string | undefined, tokens: readonly string[] | undefined): string {
  if (!texts) {
    const all = new Map<string, string>();
    for (const token of [...RWA_TOKENS, ...stockTokens()]) {
      const text = rwaSearchText({ ...token, chains: [], solana: undefined, basket: undefined });
      for (const chain of token.chains) all.set(`${chain.chainId}:${chain.address.toLowerCase()}`, text);
      if (token.solana) all.set(`${RWA_SOLANA}:${token.solana.address}`, text);
    }
    texts = all;
  }
  const at = chainId ?? RWA_SOLANA;
  return (tokens ?? []).map((token) => texts!.get(`${at}:${at === RWA_SOLANA ? token : token.toLowerCase()}`) ?? '').join(' ').trim();
}

/** The tokens a search means, the most traded first; none where it fits too many. */
export function fundsMeant(query: string | undefined): FundAddress[] {
  const words = meaningWords(searchWords((query ?? '').replace(/[/,]/g, ' '))).filter((word) => word.length >= 2);
  if (!words.some((word) => word.length >= 3)) return [];
  const meant = [...fundAddresses().values()].filter((fund) =>
    matchesWords(fund.token ? rwaSearchText({ ...fund.token, chains: [], solana: undefined, basket: undefined }) + ` ${chainName(fund.chainId).toLowerCase()}` : `${fund.symbol} ${chainName(fund.chainId)}`.toLowerCase(), words),
  );
  const held = ({ token, chainId }: FundAddress): number => token?.chains.find((chain) => chain.chainId === chainId)?.liquidityUsd ?? 0;
  return meant.length <= MOST_MEANT ? meant.sort((a, b) => held(b) - held(a)) : [];
}

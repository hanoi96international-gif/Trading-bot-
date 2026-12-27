// Tokens of the known issuers of tokenized funds and stocks that got their first pool after the app was made: the app's
// directory of pools names them (pool-directory.ts; the program that makes it takes them from CoinGecko's list and from
// the issuers' own contracts). The catalog (rwa.ts), the stocks (stock-tokens.ts) and what is made of them take them in,
// so that the pool finder and the tab "ETF" know a new fund or stock without an update of the app. The bots do not: what
// they buy by themselves comes from the lists the app was made with (buyable.ts), or its address proves whose it is.
import { COINBASE_CHAIN, coinbaseTokenNumber } from './coinbase-tokens.ts';

export interface LearnedToken {
  /** Of an EVM chain, or 'solana'. */
  chainId: string;
  /** Contract address in small letters; on Solana the mint. */
  address: string;
  /** As the contract writes it ("NVDAon"). */
  symbol: string;
  name: string;
  issuer: string;
  fund: boolean;
  /** Factor of a leveraged fund (-3: three times short). */
  leverage?: number;
  /** Its best pool, in dollars. */
  liquidityUsd: number;
}

let learned: readonly LearnedToken[] = [];
let written = '[]';
const listeners: (() => void)[] = [];

/**
 * Whether the app can tell a token for itself: Coinbase's by its address alone, which is computed from Coinbase's
 * contract and a number (coinbase-tokens.ts). The app finds those on Base without the directory too, and its bots buy them.
 */
export const provenToken = (chainId: string, address: string): boolean => chainId === COINBASE_CHAIN && coinbaseTokenNumber(address) !== undefined;

export const learnedTokens = (): readonly LearnedToken[] => learned;

/** Whoever keeps something made of the lists makes it anew. */
export function onLearned(listener: () => void): void {
  listeners.push(listener);
}

/** The tokens learned take the place of those before; false where nothing changes. */
export function learnTokens(tokens: readonly LearnedToken[]): boolean {
  const next = JSON.stringify(tokens);
  if (next === written) return false;
  written = next;
  learned = JSON.parse(next) as LearnedToken[];
  for (const listener of listeners) listener();
  return true;
}

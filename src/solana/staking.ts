// Liquid staking of SOL: tokens that stand for staked SOL and grow against it by the staking rewards (about 5 % a year).
// The app stakes by swapping SOL for one of them (Jupiter, Raydium or Relay, like every swap on Solana) and unstakes by
// swapping back; nothing is locked. The yield comes with DefiLlama's list the pool finder reads anyway.
import type { YieldPool } from '../pools.ts';

export interface SolStakeToken {
  /** DefiLlama's project. */
  project: string;
  mint: string;
  symbol: string;
  name: string;
}

/**
 * The largest ones (over 50 million $ on 22.12.2026), mints as Jupiter lists them (verified, tag "lst"): Jito, Binance,
 * Jupiter, Marinade, Phantom, BlazeStake.
 */
export const SOL_STAKE_TOKENS: readonly SolStakeToken[] = [
  { project: 'jito-liquid-staking', mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn', symbol: 'JitoSOL', name: 'Jito' },
  { project: 'binance-staked-sol', mint: 'BNso1VUJnh4zcfpZa6986Ea66P6TCp59hvtNJ8b1X85', symbol: 'BNSOL', name: 'Binance' },
  { project: 'jupiter-staked-sol', mint: 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', symbol: 'JupSOL', name: 'Jupiter' },
  { project: 'marinade-liquid-staking', mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', symbol: 'mSOL', name: 'Marinade' },
  { project: 'phantom-sol', mint: 'pSo1f9nQXWgXibFtKf7NWYxb5enAM4qfP6UJSiXRQfL', symbol: 'PSOL', name: 'Phantom' },
  { project: 'blazestake', mint: 'bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1', symbol: 'bSOL', name: 'BlazeStake' },
];

export interface SolStaking {
  mint: string;
  symbol: string;
  name: string;
  tvlUsd: number;
  /** Yield a year in percent: the mean of 30 days, else the current one. */
  apy: number;
}

/** What the staking tokens yield by DefiLlama's list, the best first. */
export function solStaking(list: readonly YieldPool[]): SolStaking[] {
  const out: SolStaking[] = [];
  for (const token of SOL_STAKE_TOKENS) {
    const entry = list.find(
      (pool) => pool?.project === token.project && pool.chain === 'Solana' && String(pool.symbol).toUpperCase() === token.symbol.toUpperCase(),
    );
    const mean = Number(entry?.apyMean30d);
    const now = Number(entry?.apy);
    const apy = Number.isFinite(mean) && mean > 0 ? mean : now;
    const tvlUsd = Number(entry?.tvlUsd);
    // more than staking can yield: a mistake of the source
    if (!entry || !Number.isFinite(apy) || !(apy > 0) || apy > 20 || !Number.isFinite(tvlUsd)) continue;
    out.push({ mint: token.mint, symbol: token.symbol, name: token.name, tvlUsd, apy });
  }
  return out.sort((a, b) => b.apy - a.apy);
}

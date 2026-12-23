// The tab "ETF" starts with the pools that earn on a fund, best APR first: that is what the bot is for. The tokens
// themselves follow below.
import { type EarningPool, type FinderPool, earningPools } from './pools.ts';
import { type RwaGroup, type RwaToken, isRwaFund } from './rwa.ts';

export interface FundPool extends EarningPool {
  token: RwaToken;
}

/** Funds on the S&P 500: what comes closest to a world fund with a pool that earns (over 70 % of the MSCI World). */
const SP500 = new Set(['SPY', 'IVV', 'VOO', 'SPYM', 'SPLG']);

/** The funds whose pools are listed: those of the choice; all kinds of funds, but no single stocks or metals, without one. */
export function fundsListed(tokens: readonly RwaToken[], group: RwaGroup, query: string | undefined): readonly RwaToken[] {
  return group === 'all' && !query?.trim() ? tokens.filter(isRwaFund) : tokens;
}

/** The pools of these tokens that earn, each once, the highest APR first; `chain`: only there. */
export function fundPools(
  tokens: readonly RwaToken[],
  poolsOf: (token: RwaToken) => readonly FinderPool[],
  onChain: (pool: FinderPool) => boolean = () => true,
): FundPool[] {
  const seen = new Set<string>();
  const out: FundPool[] = [];
  for (const token of tokens) {
    for (const entry of earningPools(poolsOf(token).filter(onChain))) {
      if (seen.has(entry.pool.id)) continue;
      seen.add(entry.pool.id);
      out.push({ ...entry, token });
    }
  }
  return out.sort((a, b) => b.apr - a.apr || b.pool.tvlUsd - a.pool.tvlUsd);
}

/** Only world funds were asked for (the group, or a search that finds nothing else): the S&P 500 stands in for them. */
export function worldAsked(tokens: readonly RwaToken[], group: RwaGroup): boolean {
  return group === 'world' || (tokens.length > 0 && tokens.every((token) => token.kind === 'world'));
}

export function sp500Funds(tokens: readonly RwaToken[]): readonly RwaToken[] {
  return tokens.filter((token) => token.ticker !== undefined && SP500.has(token.ticker) && token.leverage === undefined);
}

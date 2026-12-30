// A position whose dollar prices nobody told just now (every price source silent, no network): the pool itself names the
// price of its other token in the stablecoin, and that is a dollar. For the page only: records, protections and bots
// wait for real prices.
import { isStranger } from '../fund-tokens.ts';
import { isDollarToken } from '../pegs.ts';
import type { PositionView } from '../rebalancer.ts';
import type { EngineStatus } from './engine.ts';

/** `chainId`: not given on a test chain, whose stablecoin no list knows. */
export function inDollars(view: PositionView, chainId?: string): PositionView {
  if ((view.unit === 'USD' && view.usd0 !== undefined && view.usd1 !== undefined) || !(view.price > 0)) return view;
  // (anybody can call a token USDC)
  const dollar = (symbol: string, index: number) => isDollarToken(symbol) && !isStranger(chainId, view.tokenAddresses?.[index], symbol);
  const [usd0, usd1] = dollar(view.token1, 1) ? [view.price, 1] : dollar(view.token0, 0) ? [1, 1 / view.price] : [undefined, undefined];
  if (usd0 === undefined || usd1 === undefined) return view;
  // (without prices the value counts in the second token)
  const total = view.totalValue !== undefined && view.unit !== 'USD' ? view.totalValue * usd1 : view.totalValue;
  return { ...view, usd0, usd1, unit: 'USD', ...(total !== undefined ? { totalValue: total } : {}) };
}

/** The engine's status as the page shows it. */
export function shownStatus(status: EngineStatus, testChain = false): EngineStatus {
  return { ...status, slots: status.slots.map((slot) => (slot.bot?.position ? { ...slot, bot: { ...slot.bot, position: inDollars(slot.bot.position, testChain ? undefined : slot.chainId) } } : slot)) };
}

// What the swap of a rebalance may cost. The slippage only guards an offer against what happens after it; an offer that is
// bad from the start (a thin pool: the swap itself moves the price) passed, and in a stablecoin pool many of them in a row cost
// a good part of a position (January 2027). So the bot holds every offer against the price of the pool right
// before the swap, looks before it takes the position apart, and waits where it is too dear: every SWAP_WAIT_MS it plans
// the range anew around the price of then and asks again. Nobody can switch that off, "go on now" only looks sooner.
import { currencyAt } from './currencies.ts';
import { isDollarAt } from './fund-tokens.ts';
import type { PriceDoubt } from './price-trust.ts';

/** So long the bot waits before it plans range and swap again. */
export const SWAP_WAIT_MS = 30_000;
/** What the card of a waiting position says beside the reason. */
export const SWAP_WAITS = `Er sieht alle ${SWAP_WAIT_MS / 1000} Sekunden nach, plant die Range neu und stellt sie auf, sobald es günstig geht.`;
/** Beyond the pool's fee a swap between two coins of currencies may cost this much … */
const STEADY_IMPACT = 0.001;
/** … and the fee counts up to this: a dearer pool is no place to swap dollars in, another way may be. */
const STEADY_FEE = 0.0015;
/**
 * Beyond the pool's fee a swap of any other pair may cost this much. (Both measured on 2 January 2027 in 374 living pools
 * with some 375 $ a swap, notes/tausch/grenze-pruefen.ts: what they stop are thin pools, hardly a healthy one.)
 */
const OTHER_IMPACT = 0.005;
/** Others give this much more than the pool's price (and its fee): somebody pushed the price, no place for a position. */
const STEADY_OFF = 0.003;
/** What the price may still move between the offer and the block in a pair that stands still, in percent. */
const STEADY_SLIPPAGE_PERCENT = 0.05;

export interface SwapLimit {
  /** Both tokens stand for a currency (dollars, euros, …): hardly any price moves between them. */
  steady: boolean;
  /** Most a swap may cost, as a share of what goes in. */
  most: number;
  fee: number;
}

interface PairToken {
  address: string;
  symbol: string;
}

/** Do both tokens stand for a currency? `chainId` undefined: Solana. */
export function isSteadyPair(chainId: string | undefined, a: PairToken, b: PairToken): boolean {
  return [a, b].every((token) => isDollarAt(chainId, token.address, token.symbol) || currencyAt(chainId, token.address) !== undefined);
}

/** `feePips`: what a swap in the pool pays, in millionths, with what its hook or its tokens keep. */
export function swapLimit(steady: boolean, feePips: number): SwapLimit {
  // the flag of a dynamic fee (Uniswap V4: 0x800000) is no fee
  const fee = feePips > 0 && feePips < 1_000_000 ? feePips / 1_000_000 : 0;
  return { steady, fee, most: steady ? Math.min(fee, STEADY_FEE) + STEADY_IMPACT : fee + OTHER_IMPACT };
}

/** Share a swap loses against `worth`, what goes in at the pool's price right before it (negative: others give more). */
export function swapCost(worth: number, out: number): number {
  return worth > 0 ? 1 - out / worth : Infinity;
}

const percent = (share: number): string => {
  const value = Math.abs(share) * 100;
  const digits = value < 0.995 ? 2 : 1;
  return value >= 99.95 ? 'fast alles' : `${value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;
};

/** What speaks against a swap that costs so much now; undefined where it is fine. */
export function swapDoubt(cost: number, { steady, most, fee }: SwapLimit): PriceDoubt | undefined {
  // (a hair's breadth is rounding)
  if (!(cost <= most + 1e-9)) return { text: `Der Tausch würde gerade ${percent(cost)} kosten (Price Impact und Gebühr), höchstens ${percent(most)} sind erlaubt` };
  if (steady && -cost > STEADY_OFF + fee) return { text: `Der Preis im Pool liegt ${percent(cost)} neben dem, was andere zahlen` };
  return undefined;
}

/** The slippage for a swap that costs `cost`, in percent: two coins that stand still get no room for somebody to take. */
export function guardedSlippage(cost: number, { steady, most }: SwapLimit, slippagePercent: number): number {
  return steady ? Math.min(slippagePercent, Math.max(0, most - Math.max(0, cost)) * 100 + STEADY_SLIPPAGE_PERCENT) : slippagePercent;
}

// Price and liquidity math of the concentrated-liquidity programs on Solana (Orca Whirlpool, Raydium CLMM). Square
// root prices are Q64.64 and computed exactly like the programs (tick_math.rs of each), so the amounts the app plans
// are the ones the program takes. Amounts are in the smallest unit, growth values wrap at 2^128 like u128.
import type { ClmmDex } from './clmm.ts';

export const Q64 = 1n << 64n;
const U128 = 1n << 128n;
const U128_MAX = U128 - 1n;
export const MIN_TICK = -443636;
export const MAX_TICK = 443636;

/** Which program's tick math: Orca's and Raydium's differ in the last bits, those made from Raydium's count like it. */
export type TickMath = ClmmDex;

// Orca: ticks >= 0 in Q96 (then >> 32), ticks < 0 in Q64
const ORCA_POSITIVE = [
  79236085330515764027303304731n,
  79244008939048815603706035061n,
  79259858533276714757314932305n,
  79291567232598584799939703904n,
  79355022692464371645785046466n,
  79482085999252804386437311141n,
  79736823300114093921829183326n,
  80248749790819932309965073892n,
  81282483887344747381513967011n,
  83390072131320151908154831281n,
  87770609709833776024991924138n,
  97234110755111693312479820773n,
  119332217159966728226237229890n,
  179736315981702064433883588727n,
  407748233172238350107850275304n,
  2098478828474011932436660412517n,
  55581415166113811149459800483533n,
  38992368544603139932233054999993551n,
];
const ORCA_NEGATIVE = [
  18444899583751176498n,
  18443055278223354162n,
  18439367220385604838n,
  18431993317065449817n,
  18417254355718160513n,
  18387811781193591352n,
  18329067761203520168n,
  18212142134806087854n,
  17980523815641551639n,
  17526086738831147013n,
  16651378430235024244n,
  15030750278693429944n,
  12247334978882834399n,
  8131365268884726200n,
  3584323654723342297n,
  696457651847595233n,
  26294789957452057n,
  37481735321082n,
];
// Raydium: 1/1.0001^(2^i / 2) in Q64 for |tick|, inverted for positive ticks
const RAYDIUM = [
  0xfff97272373d4000n,
  0xfff2e50f5f657000n,
  0xffe5caca7e10f000n,
  0xffcb9843d60f7000n,
  0xff973b41fa98e800n,
  0xff2ea16466c9b000n,
  0xfe5dee046a9a3800n,
  0xfcbe86c7900bb000n,
  0xf987a7253ac65800n,
  0xf3392b0822bb6000n,
  0xe7159475a2caf000n,
  0xd097f3bdfd2f2000n,
  0xa9f746462d9f8000n,
  0x70d869a156f31c00n,
  0x31be135f97ed3200n,
  0x9aa508b5b85a500n,
  0x5d6af8dedc582cn,
  0x2216e584f5fan,
];

function checkTick(tick: number): void {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new RangeError(`Tick ${tick} außerhalb des Bereichs`);
}

/** sqrt(1.0001^tick) in Q64.64, bit for bit as the program computes it. */
export function sqrtPriceAtTick(tick: number, math: TickMath): bigint {
  checkTick(tick);
  if (math === 'orca') {
    if (tick >= 0) {
      let ratio = tick & 1 ? 79232123823359799118286999567n : 79228162514264337593543950336n;
      for (let i = 1; i <= 18; i++) if (tick & (1 << i)) ratio = (ratio * ORCA_POSITIVE[i - 1]) >> 96n;
      return ratio >> 32n;
    }
    const abs = -tick;
    let ratio = abs & 1 ? 18445821805675392311n : 18446744073709551616n;
    for (let i = 1; i <= 18; i++) if (abs & (1 << i)) ratio = (ratio * ORCA_NEGATIVE[i - 1]) >> 64n;
    return ratio;
  }
  const abs = Math.abs(tick);
  let ratio = abs & 1 ? 0xfffcb933bd6fb800n : Q64;
  for (let i = 1; i <= 18; i++) if (abs & (1 << i)) ratio = ((ratio * RAYDIUM[i - 1]) & U128_MAX) >> 64n;
  if (tick > 0) ratio = U128_MAX / ratio;
  return ratio;
}

/** The highest tick whose square root price is not above `sqrtPrice` (what both programs call the current tick). */
export function tickAtSqrtPrice(sqrtPrice: bigint, math: TickMath): number {
  let low = MIN_TICK;
  let high = MAX_TICK;
  if (sqrtPrice < sqrtPriceAtTick(low, math)) throw new RangeError('Preis unter dem kleinsten Tick');
  while (low < high) {
    const middle = Math.floor((low + high + 1) / 2);
    if (sqrtPriceAtTick(middle, math) <= sqrtPrice) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Start of the tick array holding `tick` (rounded down, also for negative ticks). */
export function tickArrayStart(tick: number, tickSpacing: number, ticksPerArray: number): number {
  const width = tickSpacing * ticksPerArray;
  return Math.floor(tick / width) * width;
}

/** The nearest usable tick (a multiple of the spacing), inside the program's limits. */
export function alignTick(tick: number, tickSpacing: number, round: 'down' | 'up' | 'nearest' = 'nearest'): number {
  const steps = tick / tickSpacing;
  const aligned = (round === 'down' ? Math.floor(steps) : round === 'up' ? Math.ceil(steps) : Math.round(steps)) * tickSpacing;
  const min = Math.ceil(MIN_TICK / tickSpacing) * tickSpacing;
  const max = Math.floor(MAX_TICK / tickSpacing) * tickSpacing;
  return Math.min(max, Math.max(min, aligned));
}

function divRound(numerator: bigint, denominator: bigint, up: boolean): bigint {
  const quotient = numerator / denominator;
  return up && quotient * denominator !== numerator ? quotient + 1n : quotient;
}

/** Token A (token 0) for `liquidity` between two prices: L·(b−a)·2^64 / (a·b). */
export function amountADelta(sqrtA: bigint, sqrtB: bigint, liquidity: bigint, roundUp: boolean): bigint {
  const [low, high] = sqrtA < sqrtB ? [sqrtA, sqrtB] : [sqrtB, sqrtA];
  if (low === 0n) throw new RangeError('Preis 0');
  return divRound((liquidity << 64n) * (high - low), low * high, roundUp);
}

/** Token B (token 1) for `liquidity` between two prices: L·(b−a) / 2^64. */
export function amountBDelta(sqrtA: bigint, sqrtB: bigint, liquidity: bigint, roundUp: boolean): bigint {
  const [low, high] = sqrtA < sqrtB ? [sqrtA, sqrtB] : [sqrtB, sqrtA];
  return divRound(liquidity * (high - low), Q64, roundUp);
}

/** Both tokens of `liquidity` in a range at the current price; deposits round up, withdrawals down (like the programs). */
export function amountsForLiquidity(
  sqrtPrice: bigint,
  sqrtLower: bigint,
  sqrtUpper: bigint,
  liquidity: bigint,
  roundUp: boolean,
): { a: bigint; b: bigint } {
  if (sqrtPrice <= sqrtLower) return { a: amountADelta(sqrtLower, sqrtUpper, liquidity, roundUp), b: 0n };
  if (sqrtPrice >= sqrtUpper) return { a: 0n, b: amountBDelta(sqrtLower, sqrtUpper, liquidity, roundUp) };
  return { a: amountADelta(sqrtPrice, sqrtUpper, liquidity, roundUp), b: amountBDelta(sqrtLower, sqrtPrice, liquidity, roundUp) };
}

/** The most liquidity both amounts pay for (rounded down). */
export function liquidityForAmounts(sqrtPrice: bigint, sqrtLower: bigint, sqrtUpper: bigint, amountA: bigint, amountB: bigint): bigint {
  const fromA = (low: bigint, high: bigint) => (amountA * low * high) / ((high - low) << 64n);
  const fromB = (low: bigint, high: bigint) => (amountB << 64n) / (high - low);
  if (sqrtLower >= sqrtUpper) throw new RangeError('Untere Grenze über der oberen');
  if (sqrtPrice <= sqrtLower) return fromA(sqrtLower, sqrtUpper);
  if (sqrtPrice >= sqrtUpper) return fromB(sqrtLower, sqrtUpper);
  const a = fromA(sqrtPrice, sqrtUpper);
  const b = fromB(sqrtLower, sqrtPrice);
  return a < b ? a : b;
}

/** Price of token A in token B for people (decimals applied). */
export function priceOfSqrt(sqrtPrice: bigint, decimalsA: number, decimalsB: number): number {
  const ratio = Number(sqrtPrice) / 2 ** 64;
  return ratio * ratio * 10 ** (decimalsA - decimalsB);
}

/** Share of the value that is token B at this price, for a position from lower to upper (0…1). */
export function shareB(sqrtPrice: bigint, sqrtLower: bigint, sqrtUpper: bigint): number {
  const unit = 10n ** 18n;
  const { a, b } = amountsForLiquidity(sqrtPrice, sqrtLower, sqrtUpper, unit << 32n, false);
  const p = Number(sqrtPrice) / 2 ** 64;
  const valueA = Number(a) * p * p;
  const valueB = Number(b);
  return valueA + valueB === 0 ? 0 : valueB / (valueA + valueB);
}

function wrap(value: bigint): bigint {
  return ((value % U128) + U128) % U128;
}

/**
 * Fee (or reward) growth inside a range per unit of liquidity, as the programs keep it: the global growth minus what
 * happened below the lower and above the upper tick (both from the ticks' "outside" values).
 */
export function growthInside(current: number, lower: number, upper: number, global: bigint, outsideLower: bigint, outsideUpper: bigint): bigint {
  const below = current >= lower ? outsideLower : wrap(global - outsideLower);
  const above = current < upper ? outsideUpper : wrap(global - outsideUpper);
  return wrap(global - below - above);
}

/** What a position has earned on top of the owed amount since its checkpoint. */
export function earnedSince(liquidity: bigint, inside: bigint, checkpoint: bigint): bigint {
  return (liquidity * wrap(inside - checkpoint)) >> 64n;
}

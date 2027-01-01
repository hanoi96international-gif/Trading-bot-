// Swaps of a stranger in the tests: they earn the test position fees and move the price out of its range. Only the
// tests trade directly in a pool (the app swaps over Jupiter, Raydium's router and Relay).
import type { ClmmPool } from '../src/solana/clmm.ts';
import { sqrtPriceAtTick, tickArrayStart, tickAtSqrtPrice } from '../src/solana/clmm-math.ts';
import { Writer, anchorDiscriminator } from '../src/solana/layout.ts';
import { MEMO_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, associatedTokenAddress } from '../src/solana/programs.ts';
import { RAYDIUM_TICKS_PER_ARRAY, raydiumBitmapExtension, raydiumProgram, raydiumTickArrayAddress } from '../src/solana/raydium-clmm.ts';
import type { AccountMeta, Instruction } from '../src/solana/tx.ts';
import { ORCA_TICKS_PER_ARRAY, WHIRLPOOL_PROGRAM, orcaTickArrayAddress } from '../src/solana/whirlpool.ts';
import { findProgramAddress, publicKeyBytes } from '../src/solana/base.ts';

const MIN_SQRT_PRICE = 4295048016n;
const MAX_SQRT_PRICE = 79226673515401279992447579055n;

function meta(pubkey: string, isWritable = false, isSigner = false): AccountMeta {
  return { pubkey, isSigner, isWritable };
}

export interface SwapInput {
  owner: string;
  pool: ClmmPool;
  programA: string;
  programB: string;
  /** Sell token A (price goes down) or B. */
  aToB: boolean;
  amount: bigint;
  /** Accounts that exist (for Raydium: initialized tick arrays and the bitmap extension). */
  exists: (address: string) => boolean;
  /** Price the swap stops at (it then takes less than `amount`). */
  sqrtPriceLimit?: bigint;
}

/** Orca swap_v2, exact input, over three tick arrays in the direction of the swap. */
export function orcaSwap(input: SwapInput): Instruction {
  const { pool, aToB } = input;
  const step = ORCA_TICKS_PER_ARRAY * pool.tickSpacing;
  // the SDK's rule: selling B starts at the array of the next tick up
  const first = tickArrayStart(pool.tickCurrent + (aToB ? 0 : pool.tickSpacing), pool.tickSpacing, ORCA_TICKS_PER_ARRAY);
  const arrays = [0, 1, 2].map((i) => orcaTickArrayAddress(pool.address, first + (aToB ? -i : i) * step));
  const oracle = findProgramAddress([new TextEncoder().encode('oracle'), publicKeyBytes(pool.address)], WHIRLPOOL_PROGRAM)[0];
  const keys = [
    meta(input.programA),
    meta(input.programB),
    meta(MEMO_PROGRAM),
    meta(input.owner, false, true),
    meta(pool.address, true),
    meta(pool.mintA),
    meta(pool.mintB),
    meta(associatedTokenAddress(input.owner, pool.mintA, input.programA), true),
    meta(pool.vaultA, true),
    meta(associatedTokenAddress(input.owner, pool.mintB, input.programB), true),
    meta(pool.vaultB, true),
    ...arrays.map((array) => meta(array, true)),
    meta(oracle, true),
  ];
  const data = new Writer()
    .bytes(anchorDiscriminator('global', 'swap_v2'))
    .u64(input.amount)
    .u64(0n)
    .u128(input.sqrtPriceLimit ?? (aToB ? MIN_SQRT_PRICE : MAX_SQRT_PRICE))
    .bool(true)
    .bool(aToB)
    .option(undefined, () => undefined)
    .done();
  return { programId: WHIRLPOOL_PROGRAM, keys, data };
}

/** swap_v2 of Raydium and its kind, exact input, over the existing tick arrays in the direction of the swap. */
export function raydiumSwap(input: SwapInput): Instruction {
  const { pool, aToB, owner } = input;
  if (pool.dex === 'orca') throw new Error('Orca hat einen eigenen Tausch.');
  const dex = pool.dex;
  const step = RAYDIUM_TICKS_PER_ARRAY * pool.tickSpacing;
  const first = tickArrayStart(pool.tickCurrent, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
  // all existing arrays of the snapshot in the direction (it has 8 each side; a thin stretch of the pool can need them all)
  const arrays = Array.from({ length: 20 }, (_, i) => raydiumTickArrayAddress(dex, pool.address, first + (aToB ? -i : i) * step)).filter(input.exists).slice(0, 10);
  const accountA = associatedTokenAddress(owner, pool.mintA, input.programA);
  const accountB = associatedTokenAddress(owner, pool.mintB, input.programB);
  const extension = raydiumBitmapExtension(dex, pool.address);
  const keys = [
    meta(owner, false, true),
    meta(pool.config),
    meta(pool.address, true),
    meta(aToB ? accountA : accountB, true),
    meta(aToB ? accountB : accountA, true),
    meta(aToB ? pool.vaultA : pool.vaultB, true),
    meta(aToB ? pool.vaultB : pool.vaultA, true),
    meta(pool.observation!, true),
    meta(TOKEN_PROGRAM),
    meta(TOKEN_2022_PROGRAM),
    meta(MEMO_PROGRAM),
    meta(aToB ? pool.mintA : pool.mintB),
    meta(aToB ? pool.mintB : pool.mintA),
    ...(input.exists(extension) ? [meta(extension, true)] : []),
    ...arrays.map((array) => meta(array, true)),
  ];
  const data = new Writer()
    .bytes(anchorDiscriminator('global', 'swap_v2'))
    .u64(input.amount)
    .u64(0n)
    .u128(input.sqrtPriceLimit ?? (aToB ? MIN_SQRT_PRICE + 1n : MAX_SQRT_PRICE - 1n))
    .bool(true)
    .done();
  return { programId: raydiumProgram(dex), keys, data };
}

export function poolSwap(input: SwapInput): Instruction {
  return input.pool.dex === 'orca' ? orcaSwap(input) : raydiumSwap(input);
}

/**
 * Where one trade after the other stops on the way to a price: a trade gets through three tick arrays at most (Orca), and
 * a pool full of positions costs it more than the 1.4 million units a transaction may use (Raydium's SOL/USDC, 31.12.2026).
 */
export function swapStops(pool: ClmmPool, target: bigint): bigint[] {
  const step = (pool.dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY) * pool.tickSpacing;
  const end = tickAtSqrtPrice(target, pool.dex);
  const way = Math.sign(end - pool.tickCurrent);
  const stops: bigint[] = [];
  for (let tick = pool.tickCurrent + way * step; way * (end - tick) > 0; tick += way * step) stops.push(sqrtPriceAtTick(tick, pool.dex));
  return [...stops, target];
}

// The concentrated DEXes on Solana behind one set of questions: which program, where its accounts are, how they read.
// Orca has a program of its own (whirlpool.ts), Byreal and PancakeSwap run Raydium's with changes (raydium-clmm.ts).
import type { ClmmDex, ClmmPool, ClmmPosition, TickGrowth } from './clmm.ts';
import { ORCA_TICKS_PER_ARRAY, orcaPositionAddress, orcaTickArrayAddress, orcaTickGrowth, parseOrcaPool, parseOrcaPosition, WHIRLPOOL_PROGRAM } from './whirlpool.ts';
import {
  type NeededAccount,
  parseRaydiumPool,
  parseRaydiumPosition,
  RAYDIUM_DEXES,
  RAYDIUM_TICKS_PER_ARRAY,
  raydiumDexOf,
  raydiumPositionAddress,
  raydiumProgram,
  raydiumRangeAccounts,
  raydiumTickArrayAddress,
  raydiumTickGrowth,
} from './raydium-clmm.ts';
import { tickArrayStart } from './clmm-math.ts';

export const CLMM_DEXES: readonly ClmmDex[] = ['orca', ...RAYDIUM_DEXES];

export const clmmProgram = (dex: ClmmDex): string => (dex === 'orca' ? WHIRLPOOL_PROGRAM : raydiumProgram(dex));

/** The DEX a program belongs to; undefined: none the app knows. */
export const clmmDexOf = (program: string): ClmmDex | undefined => (program === WHIRLPOOL_PROGRAM ? 'orca' : raydiumDexOf(program));

export const parseClmmPool = (dex: ClmmDex, address: string, data: Uint8Array): ClmmPool => (dex === 'orca' ? parseOrcaPool(address, data) : parseRaydiumPool(dex, address, data));

export const parseClmmPosition = (dex: ClmmDex, address: string, data: Uint8Array): ClmmPosition => (dex === 'orca' ? parseOrcaPosition(address, data) : parseRaydiumPosition(dex, address, data));

/** The position account behind an NFT. */
export const clmmPositionAddress = (dex: ClmmDex, mint: string): string => (dex === 'orca' ? orcaPositionAddress(mint) : raydiumPositionAddress(dex, mint));

export const ticksPerArray = (dex: ClmmDex): number => (dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY);

/** The tick array a tick of the pool lies in. */
export function tickArrayOf(pool: ClmmPool, tick: number): string {
  const start = tickArrayStart(tick, pool.tickSpacing, ticksPerArray(pool.dex));
  return pool.dex === 'orca' ? orcaTickArrayAddress(pool.address, start) : raydiumTickArrayAddress(pool.dex, pool.address, start);
}

export const clmmTickGrowth = (pool: ClmmPool, data: Uint8Array, tick: number): TickGrowth | undefined => (pool.dex === 'orca' ? orcaTickGrowth : raydiumTickGrowth)(data, tick, pool.tickSpacing);

/** Every position account the NFTs could have, and what the answers of the chain make of them: at most one per NFT. */
export function positionCandidates(mints: readonly string[]): { addresses: string[]; read: (accounts: readonly ({ owner: string; data: Uint8Array } | undefined)[], at: number) => ClmmPosition | undefined } {
  const addresses = mints.flatMap((mint) => CLMM_DEXES.map((dex) => clmmPositionAddress(dex, mint)));
  return {
    addresses,
    read: (accounts, at) => {
      for (const [i, dex] of CLMM_DEXES.entries()) {
        const index = at * CLMM_DEXES.length + i;
        const account = accounts[index];
        if (account?.owner === clmmProgram(dex)) return parseClmmPosition(dex, addresses[index]!, account.data);
      }
      return undefined;
    },
  };
}

/**
 * Orca creates the dynamic kind of tick array, which starts much smaller than a fixed one (9.988 bytes, the upper bound).
 * The rent per size comes from the chain (it fell in 2026: 10.240 bytes cost 0,0267 SOL in December).
 */
const ORCA_TICK_ARRAY_BYTES = 9_988;

/** The accounts of the pool a range needs beside the position's own; their rent does not come back. */
export const rangeAccounts = (pool: ClmmPool, tickLower: number, tickUpper: number): NeededAccount[] =>
  pool.dex === 'orca'
    ? [...new Set([tickLower, tickUpper].map((tick) => tickArrayOf(pool, tick)))].map((address) => ({ address, bytes: ORCA_TICK_ARRAY_BYTES }))
    : raydiumRangeAccounts(pool, tickLower, tickUpper);

export { growthOfArray } from './raydium-clmm.ts';

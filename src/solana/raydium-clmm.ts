// Raydium CLMM (CAMMCzo5…) and the two programs made from its source, Byreal (REALQqNE…) and PancakeSwap (HpNfyc2S…):
// reading pools, positions and tick arrays, and the instructions the app sends. Layouts and account orders follow
// Raydium's source (raydium-io/raydium-clmm, programs/amm); those of the other two are the same by their IDLs on the chain
// and Byreal's source (byreal-git/byreal-clmm), looked up on 1 January 2027. What differs is in `KINDS` and
// `raydiumTickGrowth`. Raydium calls the tokens 0 and 1; the app's shapes call them A and B.
import { SOLANA_LP_SHARE } from '../pools.ts';
import { findProgramAddress, publicKeyBytes } from './base.ts';
import type { ClmmDex, ClmmPool, ClmmPosition, TickGrowth } from './clmm.ts';
import { MAX_TICK, MIN_TICK, tickArrayStart } from './clmm-math.ts';
import { Layout, Writer, anchorDiscriminator, i32BigEndian } from './layout.ts';
import { ASSOCIATED_TOKEN_PROGRAM, MEMO_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './programs.ts';
import type { AccountMeta, Instruction } from './tx.ts';

export const RAYDIUM_CLMM_PROGRAM = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK';
const RENT_SYSVAR = 'SysvarRent111111111111111111111111111111111';
export const RAYDIUM_TICKS_PER_ARRAY = 60;
/** Tick arrays the pool's own bitmap covers on each side; beyond that the bitmap extension account is needed. */
const BITMAP_ARRAYS = 512;

/** The DEXes that run Raydium's program or one made from it. */
export type RaydiumDex = Exclude<ClmmDex, 'orca'>;
export const RAYDIUM_DEXES: readonly RaydiumDex[] = ['raydium', 'byreal', 'pancake'];
export const isRaydiumKind = (dex: string): dex is RaydiumDex => (RAYDIUM_DEXES as readonly string[]).includes(dex);

interface Kind {
  programId: string;
  /**
   * Made before Raydium gave up the account that sums up all positions of a range (`protocol_position`): the program writes
   * to it, and creates it for the first position of a range. Its rent stays with the pool.
   */
  sumsRanges?: true;
  /** Creates tick arrays that grow with the ticks in use (Byreal's `DynTickArrayState`), not those of full size. */
  growingArrays?: true;
}
const KINDS: Record<RaydiumDex, Kind> = {
  raydium: { programId: RAYDIUM_CLMM_PROGRAM },
  byreal: { programId: 'REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2', growingArrays: true },
  pancake: { programId: 'HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq', sumsRanges: true },
};
export const raydiumProgram = (dex: RaydiumDex): string => KINDS[dex].programId;
/** The DEX whose program owns an account. */
export const raydiumDexOf = (program: string): RaydiumDex | undefined => RAYDIUM_DEXES.find((dex) => KINDS[dex].programId === program);

const ACCOUNT = {
  pool: anchorDiscriminator('account', 'PoolState'),
  position: anchorDiscriminator('account', 'PersonalPositionState'),
  tickArray: anchorDiscriminator('account', 'TickArrayState'),
  growingArray: anchorDiscriminator('account', 'DynTickArrayState'),
  config: anchorDiscriminator('account', 'AmmConfig'),
};

const encoder = new TextEncoder();

export function raydiumPositionAddress(dex: RaydiumDex, mint: string): string {
  return findProgramAddress([encoder.encode('position'), publicKeyBytes(mint)], KINDS[dex].programId)[0];
}

/** The pool's position for a range (only PancakeSwap's program still uses it, the others take it for compatibility). */
export function raydiumProtocolPosition(dex: RaydiumDex, pool: string, tickLower: number, tickUpper: number): string {
  return findProgramAddress([encoder.encode('position'), publicKeyBytes(pool), i32BigEndian(tickLower), i32BigEndian(tickUpper)], KINDS[dex].programId)[0];
}

export function raydiumTickArrayAddress(dex: RaydiumDex, pool: string, start: number): string {
  return findProgramAddress([encoder.encode('tick_array'), publicKeyBytes(pool), i32BigEndian(start)], KINDS[dex].programId)[0];
}

export function raydiumBitmapExtension(dex: RaydiumDex, pool: string): string {
  return findProgramAddress([encoder.encode('pool_tick_array_bitmap_extension'), publicKeyBytes(pool)], KINDS[dex].programId)[0];
}

/** True if a tick array of these ticks lies outside the pool's own bitmap (then the extension account goes along). */
export function needsBitmapExtension(tickSpacing: number, ticks: number[]): boolean {
  const width = tickSpacing * RAYDIUM_TICKS_PER_ARRAY;
  let max = width * BITMAP_ARRAYS;
  let min = -max;
  if (max > MAX_TICK) max = tickArrayStart(MAX_TICK, tickSpacing, RAYDIUM_TICKS_PER_ARRAY) + width;
  if (min < MIN_TICK) min = tickArrayStart(MIN_TICK, tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
  return ticks.some((tick) => {
    const start = tickArrayStart(tick, tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
    return start >= max || start < min;
  });
}

export function parseRaydiumPool(dex: RaydiumDex, address: string, data: Uint8Array): ClmmPool {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.pool)) throw new Error('Kein Pool mit Range (CLMM).');
  // (Byreal: a fee of the pool's own counts instead of its config's, SPYx/USDC on 1 January 2027: 0.008 instead of 0.2 %)
  const movingFee = dex === 'byreal' && (l.u8(1096) & (1 << 4)) !== 0;
  const ownFee = dex === 'byreal' ? ((movingFee && meanFee(l)) || l.u32(393)) : 0;
  const rewards = [0, 1, 2]
    .map((index) => {
      const at = 397 + index * 169;
      return {
        index,
        state: l.u8(at),
        endsAt: l.u64(at + 9),
        updatedAt: l.u64(at + 17),
        emissionsPerSecondX64: l.u128(at + 25),
        mint: l.key(at + 57),
        vault: l.key(at + 89),
        growthGlobal: l.u128(at + 153),
      };
    })
    .filter((reward) => reward.state !== 0 && reward.mint !== SYSTEM_PROGRAM)
    .map(({ state: _state, ...reward }) => reward);
  return {
    dex,
    address,
    config: l.key(9),
    ...(ownFee > 0 ? { feeRate: ownFee } : {}),
    ...(movingFee ? { movingFee } : {}),
    mintA: l.key(73),
    mintB: l.key(105),
    vaultA: l.key(137),
    vaultB: l.key(169),
    observation: l.key(201),
    decimalsA: l.u8(233),
    decimalsB: l.u8(234),
    tickSpacing: l.u16(235),
    liquidity: l.u128(237),
    sqrtPrice: l.u128(253),
    tickCurrent: l.i32(269),
    feeGrowthGlobalA: l.u128(277),
    feeGrowthGlobalB: l.u128(293),
    status: l.u8(389),
    rewards,
  };
}

/**
 * The fee a pool with a moving one took in the mean since it was made, in millionths: the pool counts what came in and what
 * its liquidity got of it. What stays fixed of such a fee says next to nothing (USDC/USDT on 1 January 2027: 0.0001 of the
 * 0.0033 % traders paid). Undefined where nobody has traded yet.
 */
function meanFee(l: Layout): number | undefined {
  const price = (Number(l.u128(253)) / 2 ** 64) ** 2;
  const both = (a: bigint, b: bigint) => Number(a) * price + Number(b);
  const traded = both(l.u128(325), l.u128(357));
  const fees = both(l.u64(1032), l.u64(1048));
  return traded > 0 ? Math.round((fees / traded / SOLANA_LP_SHARE.byreal) * 1_000_000) : undefined;
}

/** Length of a pool's account: what tells it from the other accounts of the program. */
export const RAYDIUM_POOL_BYTES = 1544;

/** Actions the operator can switch off for a pool: the bit of each in the pool's `status` (set = off). */
const POOL_STATUS_BITS = { open: 0, decrease: 1, collectFee: 2, collectReward: 3, swap: 4 } as const;
export type RaydiumPoolAction = keyof typeof POOL_STATUS_BITS;

/** True if the pool allows the action (Orca pools have no such switches). */
export function raydiumAllows(pool: ClmmPool, action: RaydiumPoolAction): boolean {
  return pool.dex === 'orca' || ((pool.status ?? 0) & (1 << POOL_STATUS_BITS[action])) === 0;
}

/** Swap fee of a pool's config in millionths. */
export function parseRaydiumFeeRate(data: Uint8Array): number {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.config)) throw new Error('Keine Konfiguration eines Pools mit Range (CLMM).');
  return l.u32(47);
}

export function parseRaydiumPosition(dex: RaydiumDex, address: string, data: Uint8Array): ClmmPosition {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.position)) throw new Error('Keine Position in einem Pool mit Range (CLMM).');
  return {
    dex,
    address,
    mint: l.key(9),
    pool: l.key(41),
    tickLower: l.i32(73),
    tickUpper: l.i32(77),
    liquidity: l.u128(81),
    feeCheckpointA: l.u128(97),
    feeCheckpointB: l.u128(113),
    feeOwedA: l.u64(129),
    feeOwedB: l.u64(137),
    rewards: [0, 1, 2].map((index) => ({ checkpoint: l.u128(145 + index * 24), owed: l.u64(161 + index * 24) })),
  };
}

const TICK_BYTES = 168;
/** What stands before the ticks of an array that grows: pool, first tick, the place of each of its 60 ticks, counters, room. */
const GROWING_HEAD_BYTES = 216;
const FULL_ARRAY_BYTES = 10_240;
/** The account of a range (`protocol_position`) where the program still keeps one: its data by PancakeSwap's IDL. */
const RANGE_BYTES = 225;

/** What a tick keeps; undefined if the array is another one. A tick nobody uses has kept nothing. */
export function raydiumTickGrowth(data: Uint8Array, tick: number, tickSpacing: number): TickGrowth | undefined {
  const l = new Layout(data);
  const growing = l.is(ACCOUNT.growingArray);
  if (!growing && !l.is(ACCOUNT.tickArray)) return undefined;
  const offset = (tick - l.i32(40)) / tickSpacing;
  if (!Number.isInteger(offset) || offset < 0 || offset >= RAYDIUM_TICKS_PER_ARRAY) return undefined;
  const nothing = { feeOutsideA: 0n, feeOutsideB: 0n, rewardsOutside: [0n, 0n, 0n] };
  // (an array that grows says at which place a tick stands, counted from 1; 0: it has none yet)
  const place = growing ? l.u8(48 + offset) - 1 : offset;
  if (place < 0) return nothing;
  const at = (growing ? GROWING_HEAD_BYTES : 44) + place * TICK_BYTES;
  if (at + TICK_BYTES > data.length) return undefined;
  if (l.u128(at + 20) === 0n) return nothing;
  return { feeOutsideA: l.u128(at + 36), feeOutsideB: l.u128(at + 52), rewardsOutside: [l.u128(at + 68), l.u128(at + 84), l.u128(at + 100)] };
}

function meta(pubkey: string, isWritable = false, isSigner = false): AccountMeta {
  return { pubkey, isSigner, isWritable };
}

function instruction(dex: RaydiumDex, name: string, keys: AccountMeta[], args: (writer: Writer) => void = () => undefined): Instruction {
  const writer = new Writer().bytes(anchorDiscriminator('global', name));
  args(writer);
  return { programId: KINDS[dex].programId, keys, data: writer.done() };
}

export interface RaydiumPositionAccounts {
  owner: string;
  pool: ClmmPool;
  position: string;
  positionMint: string;
  positionTokenAccount: string;
  tickLower: number;
  tickUpper: number;
  ownerAccountA: string;
  ownerAccountB: string;
}

/** The DEX of a pool whose instructions these are (one of Orca's would be a mistake of the app). */
function dexOf(pool: ClmmPool): RaydiumDex {
  if (pool.dex === 'orca') throw new Error('Dieser Pool gehört zu Orca.');
  return pool.dex;
}

function rangeKeys(accounts: RaydiumPositionAccounts): { dex: RaydiumDex; lower: string; upper: string; range: AccountMeta; extension: AccountMeta[] } {
  const { pool, tickLower, tickUpper } = accounts;
  const dex = dexOf(pool);
  const start = (tick: number) => tickArrayStart(tick, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
  return {
    dex,
    lower: raydiumTickArrayAddress(dex, pool.address, start(tickLower)),
    upper: raydiumTickArrayAddress(dex, pool.address, start(tickUpper)),
    range: meta(raydiumProtocolPosition(dex, pool.address, tickLower, tickUpper), KINDS[dex].sumsRanges === true),
    extension: needsBitmapExtension(pool.tickSpacing, [tickLower, tickUpper]) ? [meta(raydiumBitmapExtension(dex, pool.address), true)] : [],
  };
}

/**
 * Opens a position with liquidity in one go; its NFT is a Token-2022 mint (`positionMint` signs: a new keypair).
 * Missing tick arrays are created by the program (the owner pays their rent).
 */
export function raydiumOpenPosition(accounts: RaydiumPositionAccounts, liquidity: bigint, maxA: bigint, maxB: bigint): Instruction {
  const { pool, tickLower, tickUpper } = accounts;
  const range = rangeKeys(accounts);
  const start = (tick: number) => tickArrayStart(tick, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
  return instruction(
    range.dex,
    'open_position_with_token22_nft',
    [
      meta(accounts.owner, true, true),
      meta(accounts.owner),
      meta(accounts.positionMint, true, true),
      meta(accounts.positionTokenAccount, true),
      meta(pool.address, true),
      range.range,
      meta(range.lower, true),
      meta(range.upper, true),
      meta(accounts.position, true),
      meta(accounts.ownerAccountA, true),
      meta(accounts.ownerAccountB, true),
      meta(pool.vaultA, true),
      meta(pool.vaultB, true),
      meta(RENT_SYSVAR),
      meta(SYSTEM_PROGRAM),
      meta(TOKEN_PROGRAM),
      meta(ASSOCIATED_TOKEN_PROGRAM),
      meta(TOKEN_2022_PROGRAM),
      meta(pool.mintA),
      meta(pool.mintB),
      ...range.extension,
    ],
    (w) =>
      w
        .i32(tickLower)
        .i32(tickUpper)
        .i32(start(tickLower))
        .i32(start(tickUpper))
        .u128(liquidity)
        .u64(maxA)
        .u64(maxB)
        .bool(true)
        .option(undefined, () => undefined),
  );
}

export function raydiumIncreaseLiquidity(accounts: RaydiumPositionAccounts, liquidity: bigint, maxA: bigint, maxB: bigint): Instruction {
  const { pool } = accounts;
  const range = rangeKeys(accounts);
  return instruction(
    range.dex,
    'increase_liquidity_v2',
    [
      meta(accounts.owner, false, true),
      meta(accounts.positionTokenAccount),
      meta(pool.address, true),
      range.range,
      meta(accounts.position, true),
      meta(range.lower, true),
      meta(range.upper, true),
      meta(accounts.ownerAccountA, true),
      meta(accounts.ownerAccountB, true),
      meta(pool.vaultA, true),
      meta(pool.vaultB, true),
      meta(TOKEN_PROGRAM),
      meta(TOKEN_2022_PROGRAM),
      meta(pool.mintA),
      meta(pool.mintB),
      ...range.extension,
    ],
    (w) => w.u128(liquidity).u64(maxA).u64(maxB).option(undefined, () => undefined),
  );
}

/**
 * Takes liquidity out and collects the fees and all rewards of the position at the same time (liquidity 0: only
 * collects). `rewardAccounts` are the owner's token accounts for the pool's rewards, in the pool's order.
 */
export function raydiumDecreaseLiquidity(
  accounts: RaydiumPositionAccounts,
  liquidity: bigint,
  minA: bigint,
  minB: bigint,
  rewardAccounts: string[],
): Instruction {
  const { pool } = accounts;
  const range = rangeKeys(accounts);
  if (rewardAccounts.length !== pool.rewards.length) throw new Error('Für jeden Reward des Pools braucht es ein Token-Konto.');
  return instruction(
    range.dex,
    'decrease_liquidity_v2',
    [
      meta(accounts.owner, false, true),
      meta(accounts.positionTokenAccount),
      meta(accounts.position, true),
      meta(pool.address, true),
      range.range,
      meta(pool.vaultA, true),
      meta(pool.vaultB, true),
      meta(range.lower, true),
      meta(range.upper, true),
      meta(accounts.ownerAccountA, true),
      meta(accounts.ownerAccountB, true),
      meta(TOKEN_PROGRAM),
      meta(TOKEN_2022_PROGRAM),
      meta(MEMO_PROGRAM),
      meta(pool.mintA),
      meta(pool.mintB),
      ...range.extension,
      ...pool.rewards.flatMap((reward, i) => [meta(reward.vault, true), meta(rewardAccounts[i], true), meta(reward.mint)]),
    ],
    (w) => w.u128(liquidity).u64(minA).u64(minB),
  );
}

/** Closes an empty position (no liquidity, nothing owed) and burns its NFT. */
export function raydiumClosePosition(accounts: RaydiumPositionAccounts, nftProgram: string): Instruction {
  return instruction(dexOf(accounts.pool), 'close_position', [
    meta(accounts.owner, true, true),
    meta(accounts.positionMint, true),
    meta(accounts.positionTokenAccount, true),
    meta(accounts.position, true),
    meta(SYSTEM_PROGRAM),
    meta(nftProgram === TOKEN_2022_PROGRAM ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM),
    // read only by Raydium, when the NFT is frozen (pools of restricted assets): the pool is its freeze authority and thaws it
    meta(accounts.pool.address),
  ]);
}

// ------------------------------------------------------------------ rent

/** An account a new range may need, and how many bytes it has (its rent stays with the pool). */
export interface NeededAccount {
  address: string;
  bytes: number;
  /** The ticks an account that exists already may have to grow for (`growthOfArray`). */
  ticks?: number[];
}

/**
 * The accounts a range needs beside the position's own: its tick arrays, and with PancakeSwap the account of the range.
 * One of Byreal's arrays has room for the ticks in use only: 168 bytes come for each new one.
 */
export function raydiumRangeAccounts(pool: ClmmPool, tickLower: number, tickUpper: number): NeededAccount[] {
  const dex = dexOf(pool);
  const ticks = new Map<number, number[]>();
  for (const tick of [tickLower, tickUpper]) {
    const start = tickArrayStart(tick, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
    ticks.set(start, [...(ticks.get(start) ?? []), tick]);
  }
  return [
    ...[...ticks].map(([start, used]) => ({
      address: raydiumTickArrayAddress(dex, pool.address, start),
      ...(KINDS[dex].growingArrays ? { bytes: GROWING_HEAD_BYTES + used.length * TICK_BYTES, ticks: used } : { bytes: FULL_ARRAY_BYTES }),
    })),
    ...(KINDS[dex].sumsRanges ? [{ address: raydiumProtocolPosition(dex, pool.address, tickLower, tickUpper), bytes: RANGE_BYTES }] : []),
  ];
}

/** By how many bytes an array on the chain grows when these ticks come into use (none, unless it is one that grows). */
export function growthOfArray(data: Uint8Array, ticks: readonly number[], tickSpacing: number): number {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.growingArray)) return 0;
  const places = ticks.map((tick) => (tick - l.i32(40)) / tickSpacing);
  return places.filter((place) => Number.isInteger(place) && place >= 0 && place < RAYDIUM_TICKS_PER_ARRAY && l.u8(48 + place) === 0).length * TICK_BYTES;
}

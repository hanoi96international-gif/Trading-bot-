// Raydium CLMM (CAMMCzo5…): reading pools, positions and tick arrays, and the instructions the app sends. Layouts and
// account orders follow the program's source (raydium-io/raydium-clmm, programs/amm); there is no IDL on the chain.
// Raydium calls the tokens 0 and 1; the app's shapes call them A and B.
import { findProgramAddress, publicKeyBytes } from './base.ts';
import type { ClmmPool, ClmmPosition, ClmmProgramInfo, TickGrowth } from './clmm.ts';
import { MAX_TICK, MIN_TICK, tickArrayStart } from './clmm-math.ts';
import { Layout, Writer, anchorDiscriminator, i32BigEndian } from './layout.ts';
import { ASSOCIATED_TOKEN_PROGRAM, MEMO_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './programs.ts';
import type { AccountMeta, Instruction } from './tx.ts';

export const RAYDIUM_CLMM_PROGRAM = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK';
const RENT_SYSVAR = 'SysvarRent111111111111111111111111111111111';
export const RAYDIUM_TICKS_PER_ARRAY = 60;
/** Tick arrays the pool's own bitmap covers on each side; beyond that the bitmap extension account is needed. */
const BITMAP_ARRAYS = 512;

export const RAYDIUM: ClmmProgramInfo = { dex: 'raydium', name: 'Raydium', programId: RAYDIUM_CLMM_PROGRAM, math: 'raydium', ticksPerArray: RAYDIUM_TICKS_PER_ARRAY };

const ACCOUNT = {
  pool: anchorDiscriminator('account', 'PoolState'),
  position: anchorDiscriminator('account', 'PersonalPositionState'),
  tickArray: anchorDiscriminator('account', 'TickArrayState'),
  config: anchorDiscriminator('account', 'AmmConfig'),
};

const encoder = new TextEncoder();

export function raydiumPositionAddress(mint: string): string {
  return findProgramAddress([encoder.encode('position'), publicKeyBytes(mint)], RAYDIUM_CLMM_PROGRAM)[0];
}

/** The pool's position for a range (no longer used by the program, still passed for compatibility). */
export function raydiumProtocolPosition(pool: string, tickLower: number, tickUpper: number): string {
  return findProgramAddress([encoder.encode('position'), publicKeyBytes(pool), i32BigEndian(tickLower), i32BigEndian(tickUpper)], RAYDIUM_CLMM_PROGRAM)[0];
}

export function raydiumTickArrayAddress(pool: string, start: number): string {
  return findProgramAddress([encoder.encode('tick_array'), publicKeyBytes(pool), i32BigEndian(start)], RAYDIUM_CLMM_PROGRAM)[0];
}

export function raydiumBitmapExtension(pool: string): string {
  return findProgramAddress([encoder.encode('pool_tick_array_bitmap_extension'), publicKeyBytes(pool)], RAYDIUM_CLMM_PROGRAM)[0];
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

export function parseRaydiumPool(address: string, data: Uint8Array): ClmmPool {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.pool)) throw new Error('Kein Raydium-Pool (CLMM).');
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
    dex: 'raydium',
    address,
    config: l.key(9),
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

/** Actions Raydium can switch off for a pool: the bit of each in the pool's `status` (set = off). */
const POOL_STATUS_BITS = { open: 0, decrease: 1, collectFee: 2, collectReward: 3, swap: 4 } as const;
export type RaydiumPoolAction = keyof typeof POOL_STATUS_BITS;

/** True if the pool allows the action (Orca pools have no such switches). */
export function raydiumAllows(pool: ClmmPool, action: RaydiumPoolAction): boolean {
  return pool.dex !== 'raydium' || ((pool.status ?? 0) & (1 << POOL_STATUS_BITS[action])) === 0;
}

/** Swap fee of a pool's config in millionths. */
export function parseRaydiumFeeRate(data: Uint8Array): number {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.config)) throw new Error('Keine Raydium-Konfiguration.');
  return new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(47, true);
}

export function parseRaydiumPosition(address: string, data: Uint8Array): ClmmPosition {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.position)) throw new Error('Keine Raydium-Position.');
  return {
    dex: 'raydium',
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

export function raydiumTickGrowth(data: Uint8Array, tick: number, tickSpacing: number): TickGrowth | undefined {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.tickArray)) return undefined;
  const start = l.i32(40);
  const offset = (tick - start) / tickSpacing;
  if (!Number.isInteger(offset) || offset < 0 || offset >= RAYDIUM_TICKS_PER_ARRAY) return undefined;
  const at = 44 + offset * TICK_BYTES;
  if (l.u128(at + 20) === 0n) return { feeOutsideA: 0n, feeOutsideB: 0n, rewardsOutside: [0n, 0n, 0n] };
  return { feeOutsideA: l.u128(at + 36), feeOutsideB: l.u128(at + 52), rewardsOutside: [l.u128(at + 68), l.u128(at + 84), l.u128(at + 100)] };
}

function meta(pubkey: string, isWritable = false, isSigner = false): AccountMeta {
  return { pubkey, isSigner, isWritable };
}

function instruction(name: string, keys: AccountMeta[], args: (writer: Writer) => void = () => undefined): Instruction {
  const writer = new Writer().bytes(anchorDiscriminator('global', name));
  args(writer);
  return { programId: RAYDIUM_CLMM_PROGRAM, keys, data: writer.done() };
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

function rangeKeys(accounts: RaydiumPositionAccounts): { lower: string; upper: string; extension: AccountMeta[] } {
  const { pool, tickLower, tickUpper } = accounts;
  const start = (tick: number) => tickArrayStart(tick, pool.tickSpacing, RAYDIUM_TICKS_PER_ARRAY);
  return {
    lower: raydiumTickArrayAddress(pool.address, start(tickLower)),
    upper: raydiumTickArrayAddress(pool.address, start(tickUpper)),
    extension: needsBitmapExtension(pool.tickSpacing, [tickLower, tickUpper]) ? [meta(raydiumBitmapExtension(pool.address), true)] : [],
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
    'open_position_with_token22_nft',
    [
      meta(accounts.owner, true, true),
      meta(accounts.owner),
      meta(accounts.positionMint, true, true),
      meta(accounts.positionTokenAccount, true),
      meta(pool.address, true),
      meta(raydiumProtocolPosition(pool.address, tickLower, tickUpper)),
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
    'increase_liquidity_v2',
    [
      meta(accounts.owner, false, true),
      meta(accounts.positionTokenAccount),
      meta(pool.address, true),
      meta(raydiumProtocolPosition(pool.address, accounts.tickLower, accounts.tickUpper)),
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
    'decrease_liquidity_v2',
    [
      meta(accounts.owner, false, true),
      meta(accounts.positionTokenAccount),
      meta(accounts.position, true),
      meta(pool.address, true),
      meta(raydiumProtocolPosition(pool.address, accounts.tickLower, accounts.tickUpper)),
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
  return instruction('close_position', [
    meta(accounts.owner, true, true),
    meta(accounts.positionMint, true),
    meta(accounts.positionTokenAccount, true),
    meta(accounts.position, true),
    meta(SYSTEM_PROGRAM),
    meta(nftProgram === TOKEN_2022_PROGRAM ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM),
    // read only when the NFT is frozen (pools of restricted assets): the pool is its freeze authority and thaws it
    meta(accounts.pool.address),
  ]);
}

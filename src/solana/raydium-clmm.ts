// Raydium concentrated liquidity (CLMM) on Solana: account layouts, tick and liquidity math and the instructions the
// position bot needs. Ported from github.com/raydium-io/raydium-clmm (programs/amm): the math rounds like the
// program, the layouts are its zero-copy (packed) and Borsh structs behind an 8-byte Anchor discriminator.
import { sha256 } from '@noble/hashes/sha256';
import { SolanaFormatError, bytesEqual, concatBytes, encodeBase58, findProgramAddress, publicKeyBytes, readU64, u64Bytes } from './base.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  MEMO_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  associatedTokenAddress,
} from './programs.ts';
import type { AccountMeta, Instruction } from './tx.ts';

export const RAYDIUM_CLMM_PROGRAM = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK';
export const RENT_SYSVAR = 'SysvarRent111111111111111111111111111111111';
/** Ticks per tick array. */
export const TICK_ARRAY_SIZE = 60;
/** Tick arrays each side of 0 the pool's own bitmap covers; beyond that the bitmap extension account is needed. */
const DEFAULT_BITMAP_ARRAYS = 512;
export const MIN_TICK = -443636;
export const MAX_TICK = 443636;
const Q64 = 1n << 64n;
const U128_MAX = (1n << 128n) - 1n;
export const REWARD_COUNT = 3;
/** Size of a personal position account (rent the wallet pays and gets back on closing). */
export const PERSONAL_POSITION_SIZE = 281;

const utf8 = (text: string) => new TextEncoder().encode(text);
const discriminator = (kind: 'global' | 'account', name: string) => sha256(utf8(`${kind}:${name}`)).slice(0, 8);

export const ACCOUNT_DISCRIMINATORS = {
  pool: discriminator('account', 'PoolState'),
  position: discriminator('account', 'PersonalPositionState'),
  tickArray: discriminator('account', 'TickArrayState'),
  config: discriminator('account', 'AmmConfig'),
};

class Bytes {
  private readonly view: DataView;
  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  key(offset: number): string {
    return encodeBase58(this.data.slice(offset, offset + 32));
  }
  u8(offset: number): number {
    return this.data[offset];
  }
  u16(offset: number): number {
    return this.view.getUint16(offset, true);
  }
  u32(offset: number): number {
    return this.view.getUint32(offset, true);
  }
  i32(offset: number): number {
    return this.view.getInt32(offset, true);
  }
  u64(offset: number): bigint {
    return readU64(this.data, offset);
  }
  u128(offset: number): bigint {
    return this.u64(offset) | (this.u64(offset + 8) << 64n);
  }
  i128(offset: number): bigint {
    const value = this.u128(offset);
    return value >= 1n << 127n ? value - (1n << 128n) : value;
  }
}

function expectAccount(data: Uint8Array, kind: Uint8Array, minLength: number, what: string): Bytes {
  if (data.length < minLength || !bytesEqual(data.subarray(0, 8), kind)) throw new SolanaFormatError(`Das ist kein Raydium-${what}.`);
  return new Bytes(data);
}

export interface ClmmRewardInfo {
  /** 0 not initialized, 1 initialized (not started), 2 opening, 3 ended. */
  state: number;
  openTime: bigint;
  endTime: bigint;
  lastUpdateTime: bigint;
  emissionsPerSecondX64: bigint;
  mint: string;
  vault: string;
  growthGlobalX64: bigint;
}

export interface ClmmPool {
  address: string;
  ammConfig: string;
  mint0: string;
  mint1: string;
  vault0: string;
  vault1: string;
  observation: string;
  decimals0: number;
  decimals1: number;
  tickSpacing: number;
  liquidity: bigint;
  sqrtPriceX64: bigint;
  tickCurrent: number;
  feeGrowthGlobal0X64: bigint;
  feeGrowthGlobal1X64: bigint;
  /** Bits that switch operations off (bit 0 open position/increase, 1 decrease, 2 collect fee, 3 collect reward, 4 swap). */
  status: number;
  rewards: ClmmRewardInfo[];
}

export function parsePool(address: string, data: Uint8Array): ClmmPool {
  const b = expectAccount(data, ACCOUNT_DISCRIMINATORS.pool, 1544, 'Pool');
  const rewards: ClmmRewardInfo[] = [];
  for (let i = 0; i < REWARD_COUNT; i++) {
    const o = 397 + i * 169;
    rewards.push({
      state: b.u8(o),
      openTime: b.u64(o + 1),
      endTime: b.u64(o + 9),
      lastUpdateTime: b.u64(o + 17),
      emissionsPerSecondX64: b.u128(o + 25),
      mint: b.key(o + 57),
      vault: b.key(o + 89),
      growthGlobalX64: b.u128(o + 153),
    });
  }
  return {
    address,
    ammConfig: b.key(9),
    mint0: b.key(73),
    mint1: b.key(105),
    vault0: b.key(137),
    vault1: b.key(169),
    observation: b.key(201),
    decimals0: b.u8(233),
    decimals1: b.u8(234),
    tickSpacing: b.u16(235),
    liquidity: b.u128(237),
    sqrtPriceX64: b.u128(253),
    tickCurrent: b.i32(269),
    feeGrowthGlobal0X64: b.u128(277),
    feeGrowthGlobal1X64: b.u128(293),
    status: b.u8(389),
    rewards,
  };
}

/** True if the pool allows this operation (status bit not set). */
export function poolAllows(pool: ClmmPool, operation: 'open' | 'decrease' | 'collectFee' | 'collectReward' | 'swap'): boolean {
  const bit = { open: 0, decrease: 1, collectFee: 2, collectReward: 3, swap: 4 }[operation];
  return (pool.status & (1 << bit)) === 0;
}

/** Rewards of the pool a position earns (initialized, with a mint). */
export function activeRewards(pool: ClmmPool): { index: number; info: ClmmRewardInfo }[] {
  return pool.rewards.map((info, index) => ({ index, info })).filter(({ info }) => info.state > 0 && info.mint !== SYSTEM_PROGRAM);
}

export interface ClmmAmmConfig {
  /** Fee of a swap in millionths (2500 = 0.25 %). */
  tradeFeeRate: number;
  tickSpacing: number;
}

export function parseAmmConfig(data: Uint8Array): ClmmAmmConfig {
  const b = expectAccount(data, ACCOUNT_DISCRIMINATORS.config, 57, 'Gebühren-Konto');
  return { tradeFeeRate: b.u32(47), tickSpacing: b.u16(51) };
}

export interface ClmmPosition {
  address: string;
  nftMint: string;
  pool: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  feeGrowthInside0LastX64: bigint;
  feeGrowthInside1LastX64: bigint;
  feesOwed0: bigint;
  feesOwed1: bigint;
  rewards: { growthInsideLastX64: bigint; amountOwed: bigint }[];
}

export function parsePosition(address: string, data: Uint8Array): ClmmPosition {
  const b = expectAccount(data, ACCOUNT_DISCRIMINATORS.position, 217, 'Positionskonto');
  return {
    address,
    nftMint: b.key(9),
    pool: b.key(41),
    tickLower: b.i32(73),
    tickUpper: b.i32(77),
    liquidity: b.u128(81),
    feeGrowthInside0LastX64: b.u128(97),
    feeGrowthInside1LastX64: b.u128(113),
    feesOwed0: b.u64(129),
    feesOwed1: b.u64(137),
    rewards: [0, 1, 2].map((i) => ({ growthInsideLastX64: b.u128(145 + i * 24), amountOwed: b.u64(161 + i * 24) })),
  };
}

export interface ClmmTick {
  tick: number;
  liquidityNet: bigint;
  liquidityGross: bigint;
  feeGrowthOutside0X64: bigint;
  feeGrowthOutside1X64: bigint;
  rewardGrowthsOutsideX64: bigint[];
}

const TICK_STATE_SIZE = 168;
const TICK_ARRAY_TICKS_OFFSET = 44;

export interface ClmmTickArray {
  pool: string;
  startTickIndex: number;
  /** The tick at index `i` of the array (tick = start + i × spacing). */
  tick(index: number): ClmmTick;
}

export function parseTickArray(data: Uint8Array): ClmmTickArray {
  const b = expectAccount(data, ACCOUNT_DISCRIMINATORS.tickArray, TICK_ARRAY_TICKS_OFFSET + TICK_STATE_SIZE * TICK_ARRAY_SIZE, 'Tick-Array');
  return {
    pool: b.key(8),
    startTickIndex: b.i32(40),
    tick(index: number): ClmmTick {
      if (index < 0 || index >= TICK_ARRAY_SIZE) throw new RangeError('Tick außerhalb des Arrays');
      const o = TICK_ARRAY_TICKS_OFFSET + index * TICK_STATE_SIZE;
      return {
        tick: b.i32(o),
        liquidityNet: b.i128(o + 4),
        liquidityGross: b.u128(o + 20),
        feeGrowthOutside0X64: b.u128(o + 36),
        feeGrowthOutside1X64: b.u128(o + 52),
        rewardGrowthsOutsideX64: [b.u128(o + 68), b.u128(o + 84), b.u128(o + 100)],
      };
    },
  };
}

/** The tick in `array` (zeros if the tick was never initialized). */
export function tickIn(array: ClmmTickArray, tick: number, tickSpacing: number): ClmmTick {
  const offset = (tick - array.startTickIndex) / tickSpacing;
  if (!Number.isInteger(offset)) throw new RangeError('Tick passt nicht zum Tick-Abstand');
  return array.tick(offset);
}

// ---- addresses ----

function i32BigEndian(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, false);
  return out;
}

export function tickArrayStartIndex(tick: number, tickSpacing: number): number {
  const ticksInArray = TICK_ARRAY_SIZE * tickSpacing;
  let start = Math.trunc(tick / ticksInArray);
  if (tick < 0 && tick % ticksInArray !== 0) start -= 1;
  return start * ticksInArray;
}

export function tickArrayAddress(pool: string, startTickIndex: number): string {
  return findProgramAddress([utf8('tick_array'), publicKeyBytes(pool), i32BigEndian(startTickIndex)], RAYDIUM_CLMM_PROGRAM)[0];
}

/** Personal position account of a position NFT. */
export function positionAddress(nftMint: string): string {
  return findProgramAddress([utf8('position'), publicKeyBytes(nftMint)], RAYDIUM_CLMM_PROGRAM)[0];
}

/** Deprecated protocol position (still an account of the instructions; the program no longer reads it). */
export function protocolPositionAddress(pool: string, tickLower: number, tickUpper: number): string {
  return findProgramAddress(
    [utf8('position'), publicKeyBytes(pool), i32BigEndian(tickLower), i32BigEndian(tickUpper)],
    RAYDIUM_CLMM_PROGRAM,
  )[0];
}

export function bitmapExtensionAddress(pool: string): string {
  return findProgramAddress([utf8('pool_tick_array_bitmap_extension'), publicKeyBytes(pool)], RAYDIUM_CLMM_PROGRAM)[0];
}

/** True if a tick lies in a tick array the pool's own bitmap does not cover (the extension account is needed). */
export function needsBitmapExtension(ticks: number[], tickSpacing: number): boolean {
  let max = tickSpacing * TICK_ARRAY_SIZE * DEFAULT_BITMAP_ARRAYS;
  let min = -max;
  if (max > MAX_TICK) max = tickArrayStartIndex(MAX_TICK, tickSpacing) + TICK_ARRAY_SIZE * tickSpacing;
  if (min < MIN_TICK) min = tickArrayStartIndex(MIN_TICK, tickSpacing);
  return ticks.some((tick) => {
    const start = tickArrayStartIndex(tick, tickSpacing);
    return start >= max || start < min;
  });
}

// ---- math (Q64.64 square root prices) ----

const SQRT_FACTORS = [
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

/** sqrt(1.0001^tick) × 2^64, exactly as the program's `get_sqrt_price_at_tick`. */
export function sqrtPriceAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new RangeError(`Tick außerhalb des Bereichs: ${tick}`);
  const abs = Math.abs(tick);
  let ratio = abs & 1 ? 0xfffcb933bd6fb800n : Q64;
  for (let i = 0; i < SQRT_FACTORS.length; i++) {
    if (abs & (2 << i)) ratio = (ratio * SQRT_FACTORS[i]) >> 64n;
  }
  if (tick > 0) ratio = U128_MAX / ratio;
  return ratio;
}

const mulDivFloor = (a: bigint, b: bigint, d: bigint) => (a * b) / d;
const mulDivCeil = (a: bigint, b: bigint, d: bigint) => (a * b + d - 1n) / d;

export function amount0Delta(sqrtA: bigint, sqrtB: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  const numerator = liquidity << 64n;
  const denominator = sqrtA * sqrtB;
  return roundUp ? mulDivCeil(numerator, sqrtB - sqrtA, denominator) : mulDivFloor(numerator, sqrtB - sqrtA, denominator);
}

export function amount1Delta(sqrtA: bigint, sqrtB: bigint, liquidity: bigint, roundUp: boolean): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  return roundUp ? mulDivCeil(liquidity, sqrtB - sqrtA, Q64) : mulDivFloor(liquidity, sqrtB - sqrtA, Q64);
}

/**
 * Token amounts of `liquidity` between the ticks, decided by the pool's tick like the program (round up when
 * depositing, down when withdrawing).
 */
export function amountsForLiquidity(
  tickCurrent: number,
  sqrtPriceX64: bigint,
  tickLower: number,
  tickUpper: number,
  liquidity: bigint,
  roundUp: boolean,
): [bigint, bigint] {
  const lower = sqrtPriceAtTick(tickLower);
  const upper = sqrtPriceAtTick(tickUpper);
  if (tickCurrent < tickLower) return [amount0Delta(lower, upper, liquidity, roundUp), 0n];
  if (tickCurrent < tickUpper) return [amount0Delta(sqrtPriceX64, upper, liquidity, roundUp), amount1Delta(lower, sqrtPriceX64, liquidity, roundUp)];
  return [0n, amount1Delta(lower, upper, liquidity, roundUp)];
}

export function liquidityFromAmount0(sqrtA: bigint, sqrtB: bigint, amount0: bigint): bigint {
  if (amount0 === 0n) return 0n;
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  return mulDivFloor(amount0, mulDivFloor(sqrtA, sqrtB, Q64), sqrtB - sqrtA);
}

export function liquidityFromAmount1(sqrtA: bigint, sqrtB: bigint, amount1: bigint): bigint {
  if (amount1 === 0n) return 0n;
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  return mulDivFloor(amount1, Q64, sqrtB - sqrtA);
}

/** The most liquidity both amounts pay for at this price (as the program decides inside/outside by the tick). */
export function liquidityForAmounts(
  tickCurrent: number,
  sqrtPriceX64: bigint,
  tickLower: number,
  tickUpper: number,
  amount0: bigint,
  amount1: bigint,
): bigint {
  const lower = sqrtPriceAtTick(tickLower);
  const upper = sqrtPriceAtTick(tickUpper);
  if (tickCurrent < tickLower) return liquidityFromAmount0(lower, upper, amount0);
  if (tickCurrent >= tickUpper) return liquidityFromAmount1(lower, upper, amount1);
  const l0 = liquidityFromAmount0(sqrtPriceX64, upper, amount0);
  const l1 = liquidityFromAmount1(lower, sqrtPriceX64, amount1);
  return l0 < l1 ? l0 : l1;
}

/** Price of token 0 in token 1 (whole tokens) from a Q64 square root price. */
export function priceOf(sqrtPriceX64: bigint, decimals0: number, decimals1: number): number {
  const sqrt = Number(sqrtPriceX64) / 2 ** 64;
  return sqrt * sqrt * 10 ** (decimals0 - decimals1);
}

/** Nearest tick on the spacing to a price of token 0 in token 1 (whole tokens). */
export function tickForPrice(price: number, decimals0: number, decimals1: number, tickSpacing: number): number {
  const raw = Math.log(price / 10 ** (decimals0 - decimals1)) / Math.log(1.0001);
  const tick = Math.round(raw / tickSpacing) * tickSpacing;
  const min = Math.ceil(MIN_TICK / tickSpacing) * tickSpacing;
  const max = Math.floor(MAX_TICK / tickSpacing) * tickSpacing;
  return Math.min(max, Math.max(min, tick));
}

const wrap128 = (value: bigint) => ((value % (1n << 128n)) + (1n << 128n)) % (1n << 128n);

/** Growth inside the range, as the program computes it (wrapping like u128). */
export function growthInside(
  tickCurrent: number,
  tickLower: number,
  tickUpper: number,
  global: bigint,
  outsideLower: bigint,
  outsideUpper: bigint,
): bigint {
  const below = tickCurrent >= tickLower ? outsideLower : wrap128(global - outsideLower);
  const above = tickCurrent < tickUpper ? outsideUpper : wrap128(global - outsideUpper);
  return wrap128(global - below - above);
}

/** Fees and rewards a position could collect now (what the program would pay on a decrease of 0). */
export function pendingEarnings(
  pool: ClmmPool,
  position: ClmmPosition,
  lower: ClmmTick,
  upper: ClmmTick,
  rewardGrowthGlobalsX64: bigint[] = pool.rewards.map((reward) => reward.growthGlobalX64),
): { fees0: bigint; fees1: bigint; rewards: bigint[] } {
  const inside = (global: bigint, outLower: bigint, outUpper: bigint) =>
    growthInside(pool.tickCurrent, position.tickLower, position.tickUpper, global, outLower, outUpper);
  const owed = (insideNow: bigint, last: bigint) => mulDivFloor(wrap128(insideNow - last), position.liquidity, Q64);
  const fees0 = position.feesOwed0 + owed(inside(pool.feeGrowthGlobal0X64, lower.feeGrowthOutside0X64, upper.feeGrowthOutside0X64), position.feeGrowthInside0LastX64);
  const fees1 = position.feesOwed1 + owed(inside(pool.feeGrowthGlobal1X64, lower.feeGrowthOutside1X64, upper.feeGrowthOutside1X64), position.feeGrowthInside1LastX64);
  const rewards = position.rewards.map((reward, i) => {
    if (pool.rewards[i].state === 0) return reward.amountOwed;
    const now = inside(rewardGrowthGlobalsX64[i], lower.rewardGrowthsOutsideX64[i], upper.rewardGrowthsOutsideX64[i]);
    return reward.amountOwed + owed(now, reward.growthInsideLastX64);
  });
  return { fees0, fees1, rewards };
}

/**
 * Reward growth of the pool at `now` (seconds): the program adds the emissions since each reward's last update when
 * it runs (`update_reward_infos`); the account only shows the value of the last update.
 */
export function rewardGrowthNow(pool: ClmmPool, now: bigint): bigint[] {
  return pool.rewards.map((reward) => {
    if (reward.state === 0 || now <= reward.openTime || pool.liquidity === 0n) return reward.growthGlobalX64;
    const latest = now < reward.endTime ? now : reward.endTime;
    if (latest <= reward.lastUpdateTime) return reward.growthGlobalX64;
    return wrap128(reward.growthGlobalX64 + mulDivFloor(latest - reward.lastUpdateTime, reward.emissionsPerSecondX64, pool.liquidity));
  });
}

// ---- instructions ----

const ix = (name: string) => discriminator('global', name);

function u128Bytes(value: bigint): Uint8Array {
  if (value < 0n || value > U128_MAX) throw new RangeError('u128 außerhalb des Bereichs');
  return concatBytes(u64Bytes(value & ((1n << 64n) - 1n)), u64Bytes(value >> 64n));
}

function i32Bytes(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setInt32(0, value, true);
  return out;
}

const optionBool = (value: boolean | undefined) => (value === undefined ? Uint8Array.of(0) : Uint8Array.of(1, value ? 1 : 0));
const meta = (pubkey: string, isWritable: boolean, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable });

export interface PoolTokens {
  pool: ClmmPool;
  /** Token program of each mint (Token or Token-2022). */
  program0: string;
  program1: string;
}

/** Accounts of the wallet for the pool's two tokens (associated token accounts). */
export function walletTokenAccounts(owner: string, tokens: PoolTokens): [string, string] {
  return [
    associatedTokenAddress(owner, tokens.pool.mint0, tokens.program0),
    associatedTokenAddress(owner, tokens.pool.mint1, tokens.program1),
  ];
}

function rangeAccounts(pool: ClmmPool, tickLower: number, tickUpper: number): { lower: string; upper: string; extension?: string } {
  return {
    lower: tickArrayAddress(pool.address, tickArrayStartIndex(tickLower, pool.tickSpacing)),
    upper: tickArrayAddress(pool.address, tickArrayStartIndex(tickUpper, pool.tickSpacing)),
    extension: needsBitmapExtension([tickLower, tickUpper], pool.tickSpacing) ? bitmapExtensionAddress(pool.address) : undefined,
  };
}

export function checkRange(pool: ClmmPool, tickLower: number, tickUpper: number): void {
  if (tickLower >= tickUpper) throw new SolanaFormatError('Die untere Grenze muss unter der oberen liegen.');
  if (tickLower % pool.tickSpacing !== 0 || tickUpper % pool.tickSpacing !== 0) throw new SolanaFormatError('Die Grenzen passen nicht zum Tick-Abstand des Pools.');
  if (tickLower < MIN_TICK || tickUpper > MAX_TICK) throw new SolanaFormatError('Die Grenzen liegen außerhalb des Bereichs.');
}

/**
 * Opens a position whose NFT is a Token-2022 mint (`nftMint` is a new key that signs the transaction too) and puts
 * `liquidity` in. The program creates missing tick arrays itself.
 */
export function openPositionInstruction(params: {
  owner: string;
  nftMint: string;
  tokens: PoolTokens;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
}): Instruction {
  const { owner, nftMint, tokens, tickLower, tickUpper } = params;
  const pool = tokens.pool;
  checkRange(pool, tickLower, tickUpper);
  const range = rangeAccounts(pool, tickLower, tickUpper);
  const [account0, account1] = walletTokenAccounts(owner, tokens);
  const keys: AccountMeta[] = [
    meta(owner, true, true),
    meta(owner, false),
    meta(nftMint, true, true),
    meta(associatedTokenAddress(owner, nftMint, TOKEN_2022_PROGRAM), true),
    meta(pool.address, true),
    meta(protocolPositionAddress(pool.address, tickLower, tickUpper), false),
    meta(range.lower, true),
    meta(range.upper, true),
    meta(positionAddress(nftMint), true),
    meta(account0, true),
    meta(account1, true),
    meta(pool.vault0, true),
    meta(pool.vault1, true),
    meta(RENT_SYSVAR, false),
    meta(SYSTEM_PROGRAM, false),
    meta(TOKEN_PROGRAM, false),
    meta(ASSOCIATED_TOKEN_PROGRAM, false),
    meta(TOKEN_2022_PROGRAM, false),
    meta(pool.mint0, false),
    meta(pool.mint1, false),
  ];
  if (range.extension) keys.push(meta(range.extension, true));
  return {
    programId: RAYDIUM_CLMM_PROGRAM,
    keys,
    data: concatBytes(
      ix('open_position_with_token22_nft'),
      i32Bytes(tickLower),
      i32Bytes(tickUpper),
      i32Bytes(tickArrayStartIndex(tickLower, pool.tickSpacing)),
      i32Bytes(tickArrayStartIndex(tickUpper, pool.tickSpacing)),
      u128Bytes(params.liquidity),
      u64Bytes(params.amount0Max),
      u64Bytes(params.amount1Max),
      Uint8Array.of(0), // no metadata (cheaper; the NFT still names the pool in the position account)
      optionBool(undefined),
    ),
  };
}

export interface PositionRef {
  position: ClmmPosition;
  /** Token program of the NFT (Token-2022 for new positions, Token for old ones). */
  nftProgram: string;
}

export function nftAccount(owner: string, ref: PositionRef): string {
  return associatedTokenAddress(owner, ref.position.nftMint, ref.nftProgram);
}

export function increaseLiquidityInstruction(params: {
  owner: string;
  tokens: PoolTokens;
  ref: PositionRef;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
}): Instruction {
  const { owner, tokens, ref } = params;
  const pool = tokens.pool;
  const position = ref.position;
  const range = rangeAccounts(pool, position.tickLower, position.tickUpper);
  const [account0, account1] = walletTokenAccounts(owner, tokens);
  const keys: AccountMeta[] = [
    meta(owner, false, true),
    meta(nftAccount(owner, ref), false),
    meta(pool.address, true),
    meta(protocolPositionAddress(pool.address, position.tickLower, position.tickUpper), false),
    meta(position.address, true),
    meta(range.lower, true),
    meta(range.upper, true),
    meta(account0, true),
    meta(account1, true),
    meta(pool.vault0, true),
    meta(pool.vault1, true),
    meta(TOKEN_PROGRAM, false),
    meta(TOKEN_2022_PROGRAM, false),
    meta(pool.mint0, false),
    meta(pool.mint1, false),
  ];
  if (range.extension) keys.push(meta(range.extension, true));
  return {
    programId: RAYDIUM_CLMM_PROGRAM,
    keys,
    data: concatBytes(ix('increase_liquidity_v2'), u128Bytes(params.liquidity), u64Bytes(params.amount0Max), u64Bytes(params.amount1Max), optionBool(undefined)),
  };
}

/**
 * Takes `liquidity` out (0: only collects) and always pays the fees owed. Rewards are paid to the given accounts
 * of the wallet (one per active reward, in the pool's order).
 */
export function decreaseLiquidityInstruction(params: {
  owner: string;
  tokens: PoolTokens;
  ref: PositionRef;
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  rewards: { vault: string; account: string; mint: string }[];
}): Instruction {
  const { owner, tokens, ref } = params;
  const pool = tokens.pool;
  const position = ref.position;
  const range = rangeAccounts(pool, position.tickLower, position.tickUpper);
  const [account0, account1] = walletTokenAccounts(owner, tokens);
  const keys: AccountMeta[] = [
    meta(owner, false, true),
    meta(nftAccount(owner, ref), false),
    meta(position.address, true),
    meta(pool.address, true),
    meta(protocolPositionAddress(pool.address, position.tickLower, position.tickUpper), false),
    meta(pool.vault0, true),
    meta(pool.vault1, true),
    meta(range.lower, true),
    meta(range.upper, true),
    meta(account0, true),
    meta(account1, true),
    meta(TOKEN_PROGRAM, false),
    meta(TOKEN_2022_PROGRAM, false),
    meta(MEMO_PROGRAM, false),
    meta(pool.mint0, false),
    meta(pool.mint1, false),
  ];
  if (range.extension) keys.push(meta(range.extension, true));
  for (const reward of params.rewards) keys.push(meta(reward.vault, true), meta(reward.account, true), meta(reward.mint, false));
  return {
    programId: RAYDIUM_CLMM_PROGRAM,
    keys,
    data: concatBytes(ix('decrease_liquidity_v2'), u128Bytes(params.liquidity), u64Bytes(params.amount0Min), u64Bytes(params.amount1Min)),
  };
}

/** Burns the NFT and closes the position account (liquidity, fees and rewards must be 0); the rent comes back. */
export function closePositionInstruction(owner: string, ref: PositionRef): Instruction {
  return {
    programId: RAYDIUM_CLMM_PROGRAM,
    keys: [
      meta(owner, true, true),
      meta(ref.position.nftMint, true),
      meta(nftAccount(owner, ref), true),
      meta(ref.position.address, true),
      meta(SYSTEM_PROGRAM, false),
      meta(ref.nftProgram, false),
      // only read when the NFT is frozen (pools of restricted issuers such as xStocks): the pool thaws it
      meta(ref.position.pool, false),
    ],
    data: ix('close_position'),
  };
}

/** Starts of the tick arrays a swap may cross, from the current one in its direction (`count` of them). */
export function swapTickArrayStarts(pool: ClmmPool, zeroForOne: boolean, count: number): number[] {
  const step = TICK_ARRAY_SIZE * pool.tickSpacing;
  const first = tickArrayStartIndex(pool.tickCurrent, pool.tickSpacing);
  return Array.from({ length: count }, (_, i) => first + (zeroForOne ? -i : i) * step);
}

/**
 * Swaps `amount` of one pool token for the other in this pool (exact input). `tickArrays` are the existing tick
 * arrays in the swap's direction, the current one first (see `swapTickArrayStarts`).
 */
export function swapInstruction(params: {
  owner: string;
  tokens: PoolTokens;
  config: string;
  zeroForOne: boolean;
  amount: bigint;
  minimumOut: bigint;
  tickArrays: string[];
  /** Price the swap may not cross (0: no limit). */
  sqrtPriceLimitX64?: bigint;
  /** The pool's bitmap extension, only if that account exists (the program stops at an account it cannot read). */
  bitmapExtension?: string;
}): Instruction {
  const { owner, tokens, zeroForOne } = params;
  const pool = tokens.pool;
  const [account0, account1] = walletTokenAccounts(owner, tokens);
  const keys: AccountMeta[] = [
    meta(owner, false, true),
    meta(params.config, false),
    meta(pool.address, true),
    meta(zeroForOne ? account0 : account1, true),
    meta(zeroForOne ? account1 : account0, true),
    meta(zeroForOne ? pool.vault0 : pool.vault1, true),
    meta(zeroForOne ? pool.vault1 : pool.vault0, true),
    meta(pool.observation, true),
    meta(TOKEN_PROGRAM, false),
    meta(TOKEN_2022_PROGRAM, false),
    meta(MEMO_PROGRAM, false),
    meta(zeroForOne ? pool.mint0 : pool.mint1, false),
    meta(zeroForOne ? pool.mint1 : pool.mint0, false),
  ];
  if (params.bitmapExtension) keys.push(meta(params.bitmapExtension, true));
  for (const array of params.tickArrays) keys.push(meta(array, true));
  return {
    programId: RAYDIUM_CLMM_PROGRAM,
    keys,
    data: concatBytes(ix('swap_v2'), u64Bytes(params.amount), u64Bytes(params.minimumOut), u128Bytes(params.sqrtPriceLimitX64 ?? 0n), Uint8Array.of(1)),
  };
}

// ---- swap simulation (the program's swap loop over the loaded tick arrays, without sending anything) ----

/** The tick whose square root price is at or below `sqrtPriceX64` (as the program's `get_tick_at_sqrt_price`). */
export function tickAtSqrtPrice(sqrtPriceX64: bigint): number {
  const sqrt = Number(sqrtPriceX64) / 2 ** 64;
  let tick = Math.floor((2 * Math.log(sqrt)) / Math.log(1.0001));
  tick = Math.min(MAX_TICK, Math.max(MIN_TICK, tick));
  while (tick < MAX_TICK && sqrtPriceAtTick(tick + 1) <= sqrtPriceX64) tick++;
  while (tick > MIN_TICK && sqrtPriceAtTick(tick) > sqrtPriceX64) tick--;
  return tick;
}

export interface SwapSimulation {
  amountIn: bigint;
  amountOut: bigint;
  sqrtPriceX64: bigint;
  tickCurrent: number;
  liquidity: bigint;
  /** False if the loaded tick arrays end before the whole amount was swapped (the program would fail). */
  complete: boolean;
}

const FEE_DENOMINATOR = 1_000_000n;

/**
 * Exact input swap of `amount` through the pool as the program computes it, crossing the initialized ticks of the
 * given arrays (the arrays the swap instruction gets, in its direction). `feeRate` in millionths.
 */
export function simulateSwap(pool: ClmmPool, arrays: ClmmTickArray[], zeroForOne: boolean, amount: bigint, feeRate: number): SwapSimulation {
  const spacing = pool.tickSpacing;
  const span = TICK_ARRAY_SIZE * spacing;
  const ticks = new Map<number, bigint>();
  let low = Infinity;
  let high = -Infinity;
  for (const array of arrays) {
    low = Math.min(low, array.startTickIndex);
    high = Math.max(high, array.startTickIndex + span);
    for (let i = 0; i < TICK_ARRAY_SIZE; i++) {
      const tick = array.tick(i);
      if (tick.liquidityGross > 0n) ticks.set(array.startTickIndex + i * spacing, tick.liquidityNet);
    }
  }
  const sorted = [...ticks.keys()].sort((a, b) => a - b);
  const fee = BigInt(feeRate);
  let remaining = amount;
  let out = 0n;
  let sqrt = pool.sqrtPriceX64;
  let tick = pool.tickCurrent;
  let liquidity = pool.liquidity;
  // the program walks only through arrays it got; the edge of the last one is where it would stop
  const edge = zeroForOne ? Math.max(low, MIN_TICK) : Math.min(high - spacing, MAX_TICK);
  let complete = true;
  while (remaining > 0n) {
    let next: number | undefined;
    if (zeroForOne) {
      for (let i = sorted.length - 1; i >= 0; i--) {
        if (sorted[i]! <= tick) {
          next = sorted[i];
          break;
        }
      }
    } else {
      next = sorted.find((t) => t > tick);
    }
    const target = next ?? edge;
    if ((zeroForOne && target > tick) || (!zeroForOne && target <= tick)) {
      complete = false;
      break;
    }
    const sqrtTarget = sqrtPriceAtTick(target);
    const lessFee = (remaining * (FEE_DENOMINATOR - fee)) / FEE_DENOMINATOR;
    let stepIn: bigint;
    let stepOut: bigint;
    let sqrtNext: bigint;
    if (liquidity === 0n) {
      sqrtNext = sqrtTarget;
      stepIn = 0n;
      stepOut = 0n;
    } else {
      const toTarget = zeroForOne ? amount0Delta(sqrtTarget, sqrt, liquidity, true) : amount1Delta(sqrt, sqrtTarget, liquidity, true);
      if (lessFee >= toTarget) sqrtNext = sqrtTarget;
      else if (zeroForOne) {
        const numerator = liquidity << 64n;
        sqrtNext = mulDivCeil(numerator, sqrt, numerator + lessFee * sqrt);
      } else sqrtNext = sqrt + (lessFee << 64n) / liquidity;
      stepIn = zeroForOne ? amount0Delta(sqrtNext, sqrt, liquidity, true) : amount1Delta(sqrt, sqrtNext, liquidity, true);
      stepOut = zeroForOne ? amount1Delta(sqrtNext, sqrt, liquidity, false) : amount0Delta(sqrt, sqrtNext, liquidity, false);
    }
    const reached = sqrtNext === sqrtTarget;
    const stepFee = reached ? mulDivCeil(stepIn, fee, FEE_DENOMINATOR - fee) : remaining - stepIn;
    remaining -= stepIn + stepFee;
    if (remaining < 0n) remaining = 0n;
    out += stepOut;
    sqrt = sqrtNext;
    if (reached) {
      if (next === undefined) {
        // the edge of the loaded arrays
        complete = remaining === 0n;
        tick = zeroForOne ? target - 1 : target;
        break;
      }
      const net = ticks.get(next)!;
      liquidity = zeroForOne ? liquidity - net : liquidity + net;
      tick = zeroForOne ? next - 1 : next;
    } else {
      tick = tickAtSqrtPrice(sqrt);
    }
  }
  return { amountIn: amount - remaining, amountOut: out, sqrtPriceX64: sqrt, tickCurrent: tick, liquidity, complete };
}

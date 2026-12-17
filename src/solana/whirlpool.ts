// Orca Whirlpool (whirLbMi…): reading pools, positions and tick arrays, and the instructions the app sends.
// Layouts and account orders follow the program's source (orca-so/whirlpools, programs/whirlpool) and its IDL on
// the chain; the v2 instructions take Token and Token-2022 alike (xStocks are Token-2022).
import { findProgramAddress, publicKeyBytes } from './base.ts';
import type { ClmmPool, ClmmPosition, ClmmProgramInfo, TickGrowth } from './clmm.ts';
import { Layout, Writer, anchorDiscriminator } from './layout.ts';
import { ASSOCIATED_TOKEN_PROGRAM, MEMO_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './programs.ts';
import type { AccountMeta, Instruction } from './tx.ts';

export const WHIRLPOOL_PROGRAM = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc';
/** Fixed account the program names as update authority of the NFT metadata. */
const METADATA_UPDATE_AUTH = '3axbTs2z5GBy6usVbNVoqEgZMng3vZvMnAoX29BFfwhr';
export const ORCA_TICKS_PER_ARRAY = 88;

export const ORCA: ClmmProgramInfo = { dex: 'orca', name: 'Orca', programId: WHIRLPOOL_PROGRAM, math: 'orca', ticksPerArray: ORCA_TICKS_PER_ARRAY };

const ACCOUNT = {
  whirlpool: Uint8Array.of(63, 149, 209, 12, 225, 128, 99, 9),
  position: Uint8Array.of(170, 188, 143, 228, 122, 64, 247, 208),
  tickArray: Uint8Array.of(69, 97, 189, 190, 110, 7, 66, 187),
  dynamicTickArray: Uint8Array.of(17, 216, 246, 142, 225, 199, 218, 56),
};

const encoder = new TextEncoder();

export function orcaPositionAddress(mint: string): string {
  return findProgramAddress([encoder.encode('position'), publicKeyBytes(mint)], WHIRLPOOL_PROGRAM)[0];
}

export function orcaTickArrayAddress(pool: string, start: number): string {
  return findProgramAddress([encoder.encode('tick_array'), publicKeyBytes(pool), encoder.encode(String(start))], WHIRLPOOL_PROGRAM)[0];
}

export function parseOrcaPool(address: string, data: Uint8Array): ClmmPool {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.whirlpool)) throw new Error('Kein Orca-Pool (Whirlpool).');
  const rewardUpdatedAt = l.u64(261);
  const rewards = [0, 1, 2]
    .map((index) => {
      const at = 269 + index * 128;
      return {
        index,
        mint: l.key(at),
        vault: l.key(at + 32),
        emissionsPerSecondX64: l.u128(at + 96),
        growthGlobal: l.u128(at + 112),
        updatedAt: rewardUpdatedAt,
      };
    })
    .filter((reward) => reward.mint !== SYSTEM_PROGRAM);
  return {
    dex: 'orca',
    address,
    config: l.key(8),
    tickSpacing: l.u16(41),
    feeRate: l.u16(45),
    liquidity: l.u128(49),
    sqrtPrice: l.u128(65),
    tickCurrent: l.i32(81),
    mintA: l.key(101),
    vaultA: l.key(133),
    feeGrowthGlobalA: l.u128(165),
    mintB: l.key(181),
    vaultB: l.key(213),
    feeGrowthGlobalB: l.u128(245),
    rewards,
  };
}

export function parseOrcaPosition(address: string, data: Uint8Array): ClmmPosition {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.position)) throw new Error('Keine Orca-Position.');
  return {
    dex: 'orca',
    address,
    pool: l.key(8),
    mint: l.key(40),
    liquidity: l.u128(72),
    tickLower: l.i32(88),
    tickUpper: l.i32(92),
    feeCheckpointA: l.u128(96),
    feeOwedA: l.u64(112),
    feeCheckpointB: l.u128(120),
    feeOwedB: l.u64(136),
    rewards: [0, 1, 2].map((index) => ({ checkpoint: l.u128(144 + index * 24), owed: l.u64(160 + index * 24) })),
  };
}

const TICK_BYTES = 113;
const DYNAMIC_TICK_BYTES = 112;

function growthAt(l: Layout, at: number): TickGrowth {
  return { feeOutsideA: l.u128(at + 32), feeOutsideB: l.u128(at + 48), rewardsOutside: [l.u128(at + 64), l.u128(at + 80), l.u128(at + 96)] };
}

/**
 * Growth outside `tick` from a tick array (fixed layout, or the newer dynamic one that stores only initialized
 * ticks). Undefined if the array does not hold the tick; zeros for a tick nobody initialized.
 */
export function orcaTickGrowth(data: Uint8Array, tick: number, tickSpacing: number): TickGrowth | undefined {
  const l = new Layout(data);
  const empty: TickGrowth = { feeOutsideA: 0n, feeOutsideB: 0n, rewardsOutside: [0n, 0n, 0n] };
  const start = l.i32(8);
  const offset = (tick - start) / tickSpacing;
  if (!Number.isInteger(offset) || offset < 0 || offset >= ORCA_TICKS_PER_ARRAY) return undefined;
  if (l.is(ACCOUNT.tickArray)) {
    const at = 12 + offset * TICK_BYTES;
    // initialized flag, then liquidity_net and liquidity_gross before the growth values
    return l.u8(at) ? growthAt(l, at + 1) : empty;
  }
  if (l.is(ACCOUNT.dynamicTickArray)) {
    let at = 60;
    for (let i = 0; i < offset; i++) at += l.u8(at) ? 1 + DYNAMIC_TICK_BYTES : 1;
    return l.u8(at) ? growthAt(l, at + 1) : empty;
  }
  return undefined;
}

function meta(pubkey: string, isWritable = false, isSigner = false): AccountMeta {
  return { pubkey, isSigner, isWritable };
}

function instruction(name: string, keys: AccountMeta[], args: (writer: Writer) => void = () => undefined): Instruction {
  const writer = new Writer().bytes(anchorDiscriminator('global', name));
  args(writer);
  return { programId: WHIRLPOOL_PROGRAM, keys, data: writer.done() };
}

/** Accounts of a position the owner works with (the NFT in its token account). */
export interface OrcaPositionAccounts {
  owner: string;
  pool: ClmmPool;
  position: string;
  positionMint: string;
  positionTokenAccount: string;
  tickLower: number;
  tickUpper: number;
  tokenProgramA: string;
  tokenProgramB: string;
  ownerAccountA: string;
  ownerAccountB: string;
}

function modifyKeys(accounts: OrcaPositionAccounts, tickArrayLower: string, tickArrayUpper: string): AccountMeta[] {
  const { pool } = accounts;
  return [
    meta(pool.address, true),
    meta(accounts.tokenProgramA),
    meta(accounts.tokenProgramB),
    meta(MEMO_PROGRAM),
    meta(accounts.owner, false, true),
    meta(accounts.position, true),
    meta(accounts.positionTokenAccount),
    meta(pool.mintA),
    meta(pool.mintB),
    meta(accounts.ownerAccountA, true),
    meta(accounts.ownerAccountB, true),
    meta(pool.vaultA, true),
    meta(pool.vaultB, true),
    meta(tickArrayLower, true),
    meta(tickArrayUpper, true),
  ];
}

/** Opens an empty position whose NFT is a Token-2022 mint (`positionMint` signs: a new keypair). */
export function orcaOpenPosition(input: { owner: string; pool: string; positionMint: string; tickLower: number; tickUpper: number }): Instruction {
  const position = orcaPositionAddress(input.positionMint);
  const tokenAccount = associatedTokenAddressOf(input.owner, input.positionMint, TOKEN_2022_PROGRAM);
  return instruction(
    'open_position_with_token_extensions',
    [
      meta(input.owner, true, true),
      meta(input.owner),
      meta(position, true),
      meta(input.positionMint, true, true),
      meta(tokenAccount, true),
      meta(input.pool),
      meta(TOKEN_2022_PROGRAM),
      meta(SYSTEM_PROGRAM),
      meta(ASSOCIATED_TOKEN_PROGRAM),
      meta(METADATA_UPDATE_AUTH),
    ],
    (w) => w.i32(input.tickLower).i32(input.tickUpper).bool(true),
  );
}

export function orcaIncreaseLiquidity(accounts: OrcaPositionAccounts, tickArrayLower: string, tickArrayUpper: string, liquidity: bigint, maxA: bigint, maxB: bigint): Instruction {
  return instruction('increase_liquidity_v2', modifyKeys(accounts, tickArrayLower, tickArrayUpper), (w) =>
    w.u128(liquidity).u64(maxA).u64(maxB).option(undefined, () => undefined),
  );
}

export function orcaDecreaseLiquidity(accounts: OrcaPositionAccounts, tickArrayLower: string, tickArrayUpper: string, liquidity: bigint, minA: bigint, minB: bigint): Instruction {
  return instruction('decrease_liquidity_v2', modifyKeys(accounts, tickArrayLower, tickArrayUpper), (w) =>
    w.u128(liquidity).u64(minA).u64(minB).option(undefined, () => undefined),
  );
}

/** Brings the owed fees and rewards up to date (needs liquidity in the position). */
export function orcaUpdateFeesAndRewards(accounts: OrcaPositionAccounts, tickArrayLower: string, tickArrayUpper: string): Instruction {
  return instruction('update_fees_and_rewards', [meta(accounts.pool.address, true), meta(accounts.position, true), meta(tickArrayLower), meta(tickArrayUpper)]);
}

export function orcaCollectFees(accounts: OrcaPositionAccounts): Instruction {
  const { pool } = accounts;
  return instruction(
    'collect_fees_v2',
    [
      meta(pool.address),
      meta(accounts.owner, false, true),
      meta(accounts.position, true),
      meta(accounts.positionTokenAccount),
      meta(pool.mintA),
      meta(pool.mintB),
      meta(accounts.ownerAccountA, true),
      meta(pool.vaultA, true),
      meta(accounts.ownerAccountB, true),
      meta(pool.vaultB, true),
      meta(accounts.tokenProgramA),
      meta(accounts.tokenProgramB),
      meta(MEMO_PROGRAM),
    ],
    (w) => w.option(undefined, () => undefined),
  );
}

export function orcaCollectReward(accounts: OrcaPositionAccounts, reward: { index: number; mint: string; vault: string }, ownerAccount: string, tokenProgram: string): Instruction {
  return instruction(
    'collect_reward_v2',
    [
      meta(accounts.pool.address),
      meta(accounts.owner, false, true),
      meta(accounts.position, true),
      meta(accounts.positionTokenAccount),
      meta(ownerAccount, true),
      meta(reward.mint),
      meta(reward.vault, true),
      meta(tokenProgram),
      meta(MEMO_PROGRAM),
    ],
    (w) => w.u8(reward.index).option(undefined, () => undefined),
  );
}

/** Moves an empty position (no liquidity, nothing owed) to a new range: the NFT stays, no new position is opened. */
export function orcaResetPositionRange(accounts: OrcaPositionAccounts, tickLower: number, tickUpper: number): Instruction {
  return instruction(
    'reset_position_range',
    [meta(accounts.owner, true, true), meta(accounts.owner, false, true), meta(accounts.pool.address), meta(accounts.position, true), meta(accounts.positionTokenAccount), meta(SYSTEM_PROGRAM)],
    (w) => w.i32(tickLower).i32(tickUpper),
  );
}

/** Closes an empty position and burns its NFT; the rent goes back to the owner. */
export function orcaClosePosition(accounts: OrcaPositionAccounts, nftProgram: string): Instruction {
  return instruction(nftProgram === TOKEN_2022_PROGRAM ? 'close_position_with_token_extensions' : 'close_position', [
    meta(accounts.owner, false, true),
    meta(accounts.owner, true),
    meta(accounts.position, true),
    meta(accounts.positionMint, true),
    meta(accounts.positionTokenAccount, true),
    meta(nftProgram === TOKEN_2022_PROGRAM ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM),
  ]);
}

/** Creates a tick array if it is missing (dynamic layout: cheaper rent; does nothing if it exists). */
export function orcaInitializeTickArray(owner: string, pool: string, start: number): Instruction {
  return instruction(
    'initialize_dynamic_tick_array',
    [meta(pool), meta(owner, true, true), meta(orcaTickArrayAddress(pool, start), true), meta(SYSTEM_PROGRAM)],
    (w) => w.i32(start).bool(true),
  );
}

function associatedTokenAddressOf(owner: string, mint: string, program: string): string {
  return findProgramAddress([publicKeyBytes(owner), publicKeyBytes(program), publicKeyBytes(mint)], ASSOCIATED_TOKEN_PROGRAM)[0];
}

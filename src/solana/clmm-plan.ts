// What the app does with a position on Orca (Whirlpool) or Raydium (CLMM), as instructions: collect, withdraw (and
// close), open a new range or move an empty Orca position to one, deposit. Wrapped SOL is wrapped before and unwrapped
// after in the same transaction, so the wallet only ever holds SOL. Also the numbers around it: a range around the
// price, how much to swap for it, the liquidity a budget pays for. Nothing here touches the network.
import type { ClmmPool, ClmmPosition } from './clmm.ts';
import { type TickMath, alignTick, amountsForLiquidity, liquidityForAmounts, shareB, sqrtPriceAtTick, tickArrayStart } from './clmm-math.ts';
import {
  associatedTokenAddress,
  closeTokenAccount,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  setComputeUnitPrice,
  syncNative,
  transferSol,
  TOKEN_2022_PROGRAM,
  WSOL_MINT,
} from './programs.ts';
import type { Instruction } from './tx.ts';
import {
  ORCA_TICKS_PER_ARRAY,
  type OrcaPositionAccounts,
  orcaClosePosition,
  orcaCollectFees,
  orcaCollectReward,
  orcaDecreaseLiquidity,
  orcaIncreaseLiquidity,
  orcaInitializeTickArray,
  orcaOpenPosition,
  orcaPositionAddress,
  orcaResetPositionRange,
  orcaTickArrayAddress,
  orcaUpdateFeesAndRewards,
} from './whirlpool.ts';
import {
  type RaydiumPositionAccounts,
  raydiumClosePosition,
  raydiumDecreaseLiquidity,
  raydiumIncreaseLiquidity,
  raydiumOpenPosition,
  raydiumPositionAddress,
} from './raydium-clmm.ts';

/** Compute units and price of the app's own position transactions (about 0.00004 SOL on top of the fee). */
const UNIT_PRICE = 100_000n;
const WITHDRAW_UNITS = 300_000;
const DEPOSIT_UNITS = 400_000;

export function tickMathOf(pool: ClmmPool): TickMath {
  return pool.dex;
}

/** Everything about a position the instructions need. */
export interface PositionKeys {
  owner: string;
  pool: ClmmPool;
  /** Token programs of mint A and B. */
  programA: string;
  programB: string;
  position: ClmmPosition;
  /** The owner's token account that holds the NFT, and the NFT's token program. */
  nftAccount: string;
  nftProgram: string;
  /** Token program of each reward mint of the pool. */
  rewardPrograms: Map<string, string>;
}

function ownerAccount(owner: string, mint: string, program: string): string {
  return associatedTokenAddress(owner, mint, program);
}

function orcaAccounts(keys: PositionKeys, tickLower = keys.position.tickLower, tickUpper = keys.position.tickUpper): OrcaPositionAccounts {
  return {
    owner: keys.owner,
    pool: keys.pool,
    position: keys.position.address,
    positionMint: keys.position.mint,
    positionTokenAccount: keys.nftAccount,
    tickLower,
    tickUpper,
    tokenProgramA: keys.programA,
    tokenProgramB: keys.programB,
    ownerAccountA: ownerAccount(keys.owner, keys.pool.mintA, keys.programA),
    ownerAccountB: ownerAccount(keys.owner, keys.pool.mintB, keys.programB),
  };
}

function raydiumAccounts(keys: PositionKeys): RaydiumPositionAccounts {
  return {
    owner: keys.owner,
    pool: keys.pool,
    position: keys.position.address,
    positionMint: keys.position.mint,
    positionTokenAccount: keys.nftAccount,
    tickLower: keys.position.tickLower,
    tickUpper: keys.position.tickUpper,
    ownerAccountA: ownerAccount(keys.owner, keys.pool.mintA, keys.programA),
    ownerAccountB: ownerAccount(keys.owner, keys.pool.mintB, keys.programB),
  };
}

function orcaArray(pool: ClmmPool, tick: number): string {
  return orcaTickArrayAddress(pool.address, tickArrayStart(tick, pool.tickSpacing, ORCA_TICKS_PER_ARRAY));
}

/** Token accounts the wallet needs for the pool's tokens (created if missing, nothing happens if they exist). */
function poolAccounts(owner: string, pool: ClmmPool, programA: string, programB: string): Instruction[] {
  return [createAssociatedTokenAccountIdempotent(owner, owner, pool.mintA, programA), createAssociatedTokenAccountIdempotent(owner, owner, pool.mintB, programB)];
}

function rewardAccounts(keys: PositionKeys): { mint: string; program: string; account: string }[] {
  return keys.pool.rewards.map((reward) => {
    const program = keys.rewardPrograms.get(reward.mint);
    if (!program) throw new Error(`Token-Programm des Rewards ${reward.mint} unbekannt.`);
    return { mint: reward.mint, program, account: ownerAccount(keys.owner, reward.mint, program) };
  });
}

/** Wrapped SOL that arrived goes back to SOL (closing the account; it is created again when needed). */
function unwrap(owner: string, mints: string[]): Instruction[] {
  return [...new Set(mints)].filter((mint) => mint === WSOL_MINT).map(() => closeTokenAccount(associatedTokenAddress(owner, WSOL_MINT), owner, owner));
}

/** SOL into the wrapped SOL account before a deposit (what the deposit does not take comes back with `unwrap`). */
function wrap(owner: string, pool: ClmmPool, maxA: bigint, maxB: bigint): Instruction[] {
  const lamports = (pool.mintA === WSOL_MINT ? maxA : 0n) + (pool.mintB === WSOL_MINT ? maxB : 0n);
  if (lamports === 0n) return [];
  const account = associatedTokenAddress(owner, WSOL_MINT);
  return [transferSol(owner, account, lamports), syncNative(account)];
}

function budget(units: number): Instruction[] {
  return [setComputeUnitLimit(units), setComputeUnitPrice(UNIT_PRICE)];
}

/** Collects the fees and rewards of a position; its liquidity stays. */
export function collectPlan(keys: PositionKeys): Instruction[] {
  const { owner, pool } = keys;
  const rewards = rewardAccounts(keys);
  const create = [...poolAccounts(owner, pool, keys.programA, keys.programB), ...rewards.map((r) => createAssociatedTokenAccountIdempotent(owner, owner, r.mint, r.program))];
  let body: Instruction[];
  if (pool.dex === 'orca') {
    const accounts = orcaAccounts(keys);
    body = [
      // the program brings owed fees up to date only for a position with liquidity
      ...(keys.position.liquidity > 0n ? [orcaUpdateFeesAndRewards(accounts, orcaArray(pool, keys.position.tickLower), orcaArray(pool, keys.position.tickUpper))] : []),
      orcaCollectFees(accounts),
      ...pool.rewards.map((reward, i) => orcaCollectReward(accounts, reward, rewards[i]!.account, rewards[i]!.program)),
    ];
  } else {
    // Raydium: taking out nothing collects fees and rewards
    body = [raydiumDecreaseLiquidity(raydiumAccounts(keys), 0n, 0n, 0n, rewards.map((r) => r.account))];
  }
  return [...budget(WITHDRAW_UNITS), ...create, ...body, ...unwrap(owner, [pool.mintA, pool.mintB, ...pool.rewards.map((r) => r.mint)])];
}

/**
 * Takes liquidity out (all of it, or `liquidity`) with fees and rewards; `close` also closes the position and burns
 * the NFT (its rent comes back), only after taking all out. Orca keeps an open, empty position for `resetPlan`.
 */
export function withdrawPlan(keys: PositionKeys, minA: bigint, minB: bigint, close: boolean, liquidity = keys.position.liquidity): Instruction[] {
  const { owner, pool, position } = keys;
  if (liquidity < 0n || liquidity > position.liquidity) throw new RangeError('Mehr Liquidität, als die Position hat.');
  if (close && liquidity !== position.liquidity) throw new RangeError('Schließen geht nur, wenn alles abgezogen wird.');
  const rewards = rewardAccounts(keys);
  const create = [...poolAccounts(owner, pool, keys.programA, keys.programB), ...rewards.map((r) => createAssociatedTokenAccountIdempotent(owner, owner, r.mint, r.program))];
  let body: Instruction[];
  if (pool.dex === 'orca') {
    const accounts = orcaAccounts(keys);
    const lower = orcaArray(pool, position.tickLower);
    const upper = orcaArray(pool, position.tickUpper);
    body = [
      ...(liquidity > 0n ? [orcaDecreaseLiquidity(accounts, lower, upper, liquidity, minA, minB)] : []),
      orcaCollectFees(accounts),
      ...pool.rewards.map((reward, i) => orcaCollectReward(accounts, reward, rewards[i]!.account, rewards[i]!.program)),
      ...(close ? [orcaClosePosition(accounts, keys.nftProgram)] : []),
    ];
  } else {
    const accounts = raydiumAccounts(keys);
    body = [
      raydiumDecreaseLiquidity(accounts, liquidity, minA, minB, rewards.map((r) => r.account)),
      ...(close ? [raydiumClosePosition(accounts, keys.nftProgram)] : []),
    ];
  }
  return [...budget(WITHDRAW_UNITS), ...create, ...body, ...unwrap(owner, [pool.mintA, pool.mintB, ...pool.rewards.map((r) => r.mint)])];
}

export interface DepositInput {
  owner: string;
  pool: ClmmPool;
  programA: string;
  programB: string;
  liquidity: bigint;
  maxA: bigint;
  maxB: bigint;
}

/** Tick arrays an Orca range needs (created if missing: the dynamic kind, cheap and idempotent). */
function orcaArrays(owner: string, pool: ClmmPool, tickLower: number, tickUpper: number): Instruction[] {
  const starts = [...new Set([tickLower, tickUpper].map((tick) => tickArrayStart(tick, pool.tickSpacing, ORCA_TICKS_PER_ARRAY)))];
  return starts.map((start) => orcaInitializeTickArray(owner, pool.address, start));
}

/**
 * Opens a new position (its NFT mint `mint` is a new keypair that signs too) with liquidity in one transaction.
 * Returns the instructions and the address of the new position.
 */
export function openPlan(input: DepositInput & { mint: string; tickLower: number; tickUpper: number }): { instructions: Instruction[]; position: string } {
  const { owner, pool, mint, tickLower, tickUpper } = input;
  const position = pool.dex === 'orca' ? orcaPositionAddress(mint) : raydiumPositionAddress(mint);
  const nftAccount = associatedTokenAddress(owner, mint, TOKEN_2022_PROGRAM);
  let body: Instruction[];
  if (pool.dex === 'orca') {
    const accounts: OrcaPositionAccounts = {
      owner,
      pool,
      position,
      positionMint: mint,
      positionTokenAccount: nftAccount,
      tickLower,
      tickUpper,
      tokenProgramA: input.programA,
      tokenProgramB: input.programB,
      ownerAccountA: ownerAccount(owner, pool.mintA, input.programA),
      ownerAccountB: ownerAccount(owner, pool.mintB, input.programB),
    };
    body = [
      orcaOpenPosition({ owner, pool: pool.address, positionMint: mint, tickLower, tickUpper }),
      ...orcaArrays(owner, pool, tickLower, tickUpper),
      orcaIncreaseLiquidity(accounts, orcaArray(pool, tickLower), orcaArray(pool, tickUpper), input.liquidity, input.maxA, input.maxB),
    ];
  } else {
    body = [
      raydiumOpenPosition(
        {
          owner,
          pool,
          position,
          positionMint: mint,
          positionTokenAccount: nftAccount,
          tickLower,
          tickUpper,
          ownerAccountA: ownerAccount(owner, pool.mintA, input.programA),
          ownerAccountB: ownerAccount(owner, pool.mintB, input.programB),
        },
        input.liquidity,
        input.maxA,
        input.maxB,
      ),
    ];
  }
  return {
    instructions: [
      ...budget(DEPOSIT_UNITS),
      ...poolAccounts(owner, pool, input.programA, input.programB),
      ...wrap(owner, pool, input.maxA, input.maxB),
      ...body,
      ...unwrap(owner, [pool.mintA, pool.mintB]),
    ],
    position,
  };
}

/** Orca: moves the empty position to a new range (the NFT stays) and deposits; needs liquidity 0 and nothing owed. */
export function resetPlan(keys: PositionKeys, input: DepositInput & { tickLower: number; tickUpper: number }): Instruction[] {
  if (keys.pool.dex !== 'orca') throw new Error('Nur Orca kann eine Position verschieben.');
  const moved = orcaAccounts(keys, input.tickLower, input.tickUpper);
  return [
    ...budget(DEPOSIT_UNITS),
    ...poolAccounts(keys.owner, keys.pool, keys.programA, keys.programB),
    ...wrap(keys.owner, keys.pool, input.maxA, input.maxB),
    orcaResetPositionRange(moved, input.tickLower, input.tickUpper),
    ...orcaArrays(keys.owner, keys.pool, input.tickLower, input.tickUpper),
    orcaIncreaseLiquidity(moved, orcaArray(keys.pool, input.tickLower), orcaArray(keys.pool, input.tickUpper), input.liquidity, input.maxA, input.maxB),
    ...unwrap(keys.owner, [keys.pool.mintA, keys.pool.mintB]),
  ];
}

/** Adds liquidity to the position as it is (compound). */
export function increasePlan(keys: PositionKeys, input: DepositInput): Instruction[] {
  const { pool, position } = keys;
  const body =
    pool.dex === 'orca'
      ? [orcaIncreaseLiquidity(orcaAccounts(keys), orcaArray(pool, position.tickLower), orcaArray(pool, position.tickUpper), input.liquidity, input.maxA, input.maxB)]
      : [raydiumIncreaseLiquidity(raydiumAccounts(keys), input.liquidity, input.maxA, input.maxB)];
  return [
    ...budget(DEPOSIT_UNITS),
    ...poolAccounts(keys.owner, pool, keys.programA, keys.programB),
    ...wrap(keys.owner, pool, input.maxA, input.maxB),
    ...body,
    ...unwrap(keys.owner, [pool.mintA, pool.mintB]),
  ];
}

// ---------------------------------------------------------------- numbers

/** Ticks of a range from `percentDown` below to `percentUp` above the price, on the pool's tick spacing (at least one). */
export function rangeAround(pool: ClmmPool, percentDown: number, percentUp: number): { tickLower: number; tickUpper: number } {
  const down = Math.log(1 - Math.min(percentDown, 99) / 100) / Math.log(1.0001);
  const up = Math.log(1 + percentUp / 100) / Math.log(1.0001);
  let tickLower = alignTick(pool.tickCurrent + down, pool.tickSpacing, 'down');
  let tickUpper = alignTick(pool.tickCurrent + up, pool.tickSpacing, 'up');
  if (tickUpper <= tickLower) tickUpper = tickLower + pool.tickSpacing;
  // the price must lie inside (a range right at the price would be one-sided)
  if (tickLower > pool.tickCurrent) tickLower -= pool.tickSpacing;
  if (tickUpper <= pool.tickCurrent) tickUpper += pool.tickSpacing;
  return { tickLower, tickUpper };
}

/**
 * The ±percent whose range holds the money as close to the price as one from −`below` to +`above` percent: a position in
 * either earns the same (as long as the price stays in), so numbers by width count for both.
 */
export function equalWidth(below: number, above: number): number {
  if (below === above) return below;
  // money for one unit of liquidity at a price of 1
  const cost = (down: number, up: number) => 2 - Math.sqrt(1 - Math.min(down, 99) / 100) - 1 / Math.sqrt(1 + up / 100);
  const want = cost(below, above);
  let [low, high] = [Math.min(below, above), Math.max(below, above)];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (cost(middle, middle) < want) low = middle;
    else high = middle;
  }
  return Math.round(((low + high) / 2) * 100) / 100;
}

/** ±percent of the range of a position around its middle (for "Range wie beim Start"). */
export function widthPercent(tickLower: number, tickUpper: number): number {
  return ((1.0001 ** ((tickUpper - tickLower) / 2) - 1) * 100);
}

/**
 * The swap that brings a budget into the value split of a range at the price: which side to sell and how much (raw
 * units). Below the range everything must be token A, above it token B. Undefined if the budget already fits
 * (less than `minShare` of its value would move).
 */
export function swapForRange(
  sqrtPrice: bigint,
  sqrtLower: bigint,
  sqrtUpper: bigint,
  a: bigint,
  b: bigint,
  minShare = 0.005,
): { sell: 'A' | 'B'; amount: bigint } | undefined {
  const p = (Number(sqrtPrice) / 2 ** 64) ** 2; // B per A in raw units
  const value = Number(a) * p + Number(b);
  if (!(value > 0)) return undefined;
  const targetB = value * shareB(sqrtPrice, sqrtLower, sqrtUpper);
  const moveB = Number(b) - targetB;
  if (Math.abs(moveB) < value * minShare) return undefined;
  if (moveB > 0) {
    const amount = BigInt(Math.floor(Math.min(moveB, Number(b))));
    return amount > 0n ? { sell: 'B', amount } : undefined;
  }
  const amount = BigInt(Math.floor(Math.min(-moveB / p, Number(a))));
  return amount > 0n ? { sell: 'A', amount } : undefined;
}

/**
 * Liquidity a budget pays for in a range, so that the deposit still goes through if the price moves by up to
 * `bandBps` before it lands (fewer of a token is needed one way, more the other): A is counted at the lower, B at the
 * upper end of the band. The maxima are the budget itself.
 */
export function depositAmounts(
  math: TickMath,
  sqrtPrice: bigint,
  tickLower: number,
  tickUpper: number,
  a: bigint,
  b: bigint,
  bandBps = 10,
): { liquidity: bigint; maxA: bigint; maxB: bigint; needA: bigint; needB: bigint } {
  const sqrtLower = sqrtPriceAtTick(tickLower, math);
  const sqrtUpper = sqrtPriceAtTick(tickUpper, math);
  const band = BigInt(bandBps);
  const low = (sqrtPrice * (20_000n - band)) / 20_000n;
  const high = (sqrtPrice * (20_000n + band)) / 20_000n;
  const huge = 1n << 120n;
  const candidates = [
    liquidityForAmounts(sqrtPrice, sqrtLower, sqrtUpper, a, b),
    liquidityForAmounts(low, sqrtLower, sqrtUpper, a, huge),
    liquidityForAmounts(high, sqrtLower, sqrtUpper, huge, b),
  ];
  let liquidity = candidates.reduce((min, value) => (value < min ? value : min));
  // the programs round the amounts up (Raydium in two steps): one part in a million of room
  liquidity -= liquidity / 1_000_000n + 1n;
  if (liquidity < 0n) liquidity = 0n;
  const need = amountsForLiquidity(sqrtPrice, sqrtLower, sqrtUpper, liquidity, true);
  return { liquidity, maxA: a, maxB: b, needA: need.a, needB: need.b };
}

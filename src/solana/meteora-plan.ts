// The transactions of a Meteora DLMM position, as clmm-plan.ts builds them for Orca and Raydium: collect, withdraw
// (part or all, then close), open (missing bin arrays, the position account, the deposit) and increase. Wrapped SOL
// goes in for a deposit and back to SOL afterwards.
import {
  type DlmmPair,
  type DlmmPosition,
  type DlmmTokens,
  addLiquidity,
  binArraysFor,
  claimFees,
  claimReward,
  closePosition,
  initializeBinArray,
  initializePosition,
  removeLiquidity,
} from './meteora-dlmm.ts';
import {
  WSOL_MINT,
  associatedTokenAddress,
  closeTokenAccount,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  setComputeUnitPrice,
  syncNative,
  transferSol,
} from './programs.ts';
import type { Instruction } from './tx.ts';

const UNIT_PRICE = 100_000n;
// removing and claiming walk every bin of the position (69 bins: well over 400,000 units)
const WITHDRAW_UNITS = 1_000_000;
const DEPOSIT_UNITS = 800_000;
/** What `initialize_bin_array` needs (measured ≈ 261,000 on the real program). */
const BIN_ARRAY_UNITS = 300_000;
/** Bins the active bin may move between planning and the deposit. */
export const METEORA_MAX_SLIPPAGE_BINS = 3;

export interface MeteoraKeys {
  owner: string;
  pair: DlmmPair;
  position: DlmmPosition;
  /** Token programs of X and Y. */
  programA: string;
  programB: string;
  /** Token program of each reward's mint. */
  rewardPrograms: Map<string, string>;
}

function tokens(owner: string, pair: DlmmPair, programA: string, programB: string): DlmmTokens {
  return {
    owner,
    pair,
    accountX: associatedTokenAddress(owner, pair.mintX, programA),
    accountY: associatedTokenAddress(owner, pair.mintY, programB),
  };
}

function budget(units: number): Instruction[] {
  return [setComputeUnitLimit(Math.min(units, 1_400_000)), setComputeUnitPrice(UNIT_PRICE)];
}

function pairAccounts(owner: string, pair: DlmmPair, programA: string, programB: string): Instruction[] {
  return [createAssociatedTokenAccountIdempotent(owner, owner, pair.mintX, programA), createAssociatedTokenAccountIdempotent(owner, owner, pair.mintY, programB)];
}

function unwrap(owner: string, mints: string[]): Instruction[] {
  return mints.includes(WSOL_MINT) ? [closeTokenAccount(associatedTokenAddress(owner, WSOL_MINT), owner, owner)] : [];
}

function wrap(owner: string, pair: DlmmPair, amountX: bigint, amountY: bigint): Instruction[] {
  const lamports = (pair.mintX === WSOL_MINT ? amountX : 0n) + (pair.mintY === WSOL_MINT ? amountY : 0n);
  if (lamports === 0n) return [];
  const account = associatedTokenAddress(owner, WSOL_MINT);
  return [transferSol(owner, account, lamports), syncNative(account)];
}

function rewardClaims(keys: MeteoraKeys): Instruction[] {
  const { owner, pair, position } = keys;
  return pair.rewards.flatMap((reward) => {
    const program = keys.rewardPrograms.get(reward.mint);
    if (!program) throw new Error(`Token-Programm des Rewards ${reward.mint} unbekannt.`);
    const account = associatedTokenAddress(owner, reward.mint, program);
    return [
      createAssociatedTokenAccountIdempotent(owner, owner, reward.mint, program),
      claimReward(owner, pair, position.address, reward, program, account, position.lowerBinId, position.upperBinId),
    ];
  });
}

function allMints(pair: DlmmPair): string[] {
  return [pair.mintX, pair.mintY, ...pair.rewards.map((reward) => reward.mint)];
}

/** Collects fees and rewards; the liquidity stays. */
export function meteoraCollectPlan(keys: MeteoraKeys): Instruction[] {
  const { owner, pair, position } = keys;
  const t = tokens(owner, pair, keys.programA, keys.programB);
  return [
    ...budget(WITHDRAW_UNITS),
    ...pairAccounts(owner, pair, keys.programA, keys.programB),
    claimFees(t, position.address, position.lowerBinId, position.upperBinId),
    ...rewardClaims(keys),
    ...unwrap(owner, allMints(pair)),
  ];
}

/**
 * Takes `bps` (10000 = all) of every bin out, with the fees and rewards; `close` (only with all) also closes the
 * position account (its rent comes back).
 */
export function meteoraWithdrawPlan(keys: MeteoraKeys, bps: number, close: boolean): Instruction[] {
  if (!Number.isInteger(bps) || bps <= 0 || bps > 10_000) throw new RangeError('Anteil außerhalb von 1…10000');
  if (close && bps !== 10_000) throw new RangeError('Schließen geht nur, wenn alles abgezogen wird.');
  const { owner, pair, position } = keys;
  const t = tokens(owner, pair, keys.programA, keys.programB);
  const hasLiquidity = position.bins.some((bin) => bin.share > 0n);
  return [
    ...budget(WITHDRAW_UNITS + 100_000 * pair.rewards.length),
    ...pairAccounts(owner, pair, keys.programA, keys.programB),
    ...(hasLiquidity ? [removeLiquidity(t, position.address, position.lowerBinId, position.upperBinId, bps)] : []),
    claimFees(t, position.address, position.lowerBinId, position.upperBinId),
    ...rewardClaims(keys),
    ...(close ? [closePosition(owner, position.address)] : []),
    ...unwrap(owner, allMints(pair)),
  ];
}

export interface MeteoraDepositInput {
  owner: string;
  pair: DlmmPair;
  programA: string;
  programB: string;
  amountX: bigint;
  amountY: bigint;
  /** Bin arrays of the range that do not exist yet (the deposit creates them; their rent does not come back). */
  missingArrays: number[];
}

/** Opens a position account (`position`, a fresh keypair that signs) over the bins and deposits into it. */
export function meteoraOpenPlan(input: MeteoraDepositInput & { position: string; lowerBinId: number; upperBinId: number }): Instruction[] {
  const { owner, pair } = input;
  const t = tokens(owner, pair, input.programA, input.programB);
  return [
    ...budget(DEPOSIT_UNITS + BIN_ARRAY_UNITS * input.missingArrays.length),
    ...pairAccounts(owner, pair, input.programA, input.programB),
    ...input.missingArrays.map((index) => initializeBinArray(pair.address, index, owner)),
    initializePosition(owner, input.position, pair.address, input.lowerBinId, input.upperBinId - input.lowerBinId + 1),
    ...wrap(owner, pair, input.amountX, input.amountY),
    addLiquidity(t, input.position, input.lowerBinId, input.upperBinId, input.amountX, input.amountY, METEORA_MAX_SLIPPAGE_BINS),
    ...unwrap(owner, [pair.mintX, pair.mintY]),
  ];
}

/** Deposits into the position's own bins. */
export function meteoraIncreasePlan(keys: MeteoraKeys, input: MeteoraDepositInput): Instruction[] {
  const { owner, pair, position } = keys;
  const t = tokens(owner, pair, keys.programA, keys.programB);
  return [
    ...budget(DEPOSIT_UNITS + BIN_ARRAY_UNITS * input.missingArrays.length),
    ...pairAccounts(owner, pair, keys.programA, keys.programB),
    ...input.missingArrays.map((index) => initializeBinArray(pair.address, index, owner)),
    ...wrap(owner, pair, input.amountX, input.amountY),
    addLiquidity(t, position.address, position.lowerBinId, position.upperBinId, input.amountX, input.amountY, METEORA_MAX_SLIPPAGE_BINS),
    ...unwrap(owner, [pair.mintX, pair.mintY]),
  ];
}

/** Bin arrays of a range that the chain does not have (`exists` per address). */
export function missingBinArrays(pair: string, lowerBinId: number, upperBinId: number, exists: (address: string) => boolean): number[] {
  return binArraysFor(pair, lowerBinId, upperBinId)
    .filter((array) => !exists(array.address))
    .map((array) => array.index);
}

/**
 * How much of X to sell (or Y, negative) so that both sides of a range get the same share of value as their bins:
 * the bins above the active one take X, those below take Y, the active one both. `price` is raw Y per raw X.
 */
export function meteoraSwapForRange(
  activeId: number,
  lowerBinId: number,
  upperBinId: number,
  amountX: bigint,
  amountY: bigint,
  price: number,
): { sell: 'A' | 'B'; amount: bigint } | undefined {
  const above = Math.max(0, upperBinId - Math.max(activeId, lowerBinId - 1));
  const below = Math.max(0, Math.min(activeId, upperBinId + 1) - lowerBinId);
  const total = above + below;
  if (total <= 0 || !(price > 0)) return undefined;
  // value in Y; the share X should have (the active bin counts half to each side)
  const value = Number(amountX) * price + Number(amountY);
  const wantX = (value * above) / total;
  const haveX = Number(amountX) * price;
  const diff = haveX - wantX;
  // below 0.5 % of the value it is not worth a swap
  if (Math.abs(diff) < value * 0.005) return undefined;
  if (diff > 0) {
    const sell = BigInt(Math.floor(diff / price));
    return sell > 0n ? { sell: 'A', amount: sell > amountX ? amountX : sell } : undefined;
  }
  const sell = BigInt(Math.floor(-diff));
  return sell > 0n ? { sell: 'B', amount: sell > amountY ? amountY : sell } : undefined;
}

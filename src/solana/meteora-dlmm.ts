// Meteora DLMM (LBUZKhRx…): liquidity in bins of a fixed price step instead of ticks. Reading pairs, bin arrays and
// positions, what a position holds and has earned, and the instructions the app sends. Layouts follow the program's
// IDL 0.13.1 (MeteoraAg/dlmm-sdk, idls/dlmm.json) and were checked against accounts on mainnet (19.12.2026); the
// arithmetic follows the SDK (ts-client/src/dlmm). The v2 instructions take Token and Token-2022 alike.
import { findProgramAddress, publicKeyBytes } from './base.ts';
import { Layout, Writer } from './layout.ts';
import { MEMO_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from './programs.ts';
import type { AccountMeta, Instruction } from './tx.ts';

export const METEORA_DLMM_PROGRAM = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';
export const BINS_PER_ARRAY = 70;
/** Bins a position holds without being made longer (the app keeps to this: one account, at most two bin arrays). */
export const BINS_PER_POSITION = 70;
export const PAIR_BYTES = 904;
export const BIN_ARRAY_BYTES = 10_136;
/** A position of 70 bins; longer ones carry 112 bytes per extra bin. */
export const POSITION_BYTES = 8_120;
const POSITION_BIN_BYTES = 112;
const BIN_BYTES = 144;
/** Bin arrays the pair's own bitmap covers (outside it a bitmap extension is needed). */
const BITMAP_RANGE = 512;
const FEE_PRECISION = 1_000_000_000n;
const MAX_FEE_RATE = 100_000_000n;
const U128 = 1n << 128n;

const ACCOUNT = {
  pair: Uint8Array.of(33, 11, 49, 98, 181, 101, 177, 13),
  binArray: Uint8Array.of(92, 142, 92, 220, 5, 148, 70, 181),
  position: Uint8Array.of(117, 176, 212, 199, 245, 180, 133, 182),
  presetParameter2: Uint8Array.of(171, 236, 148, 115, 162, 113, 222, 174),
};

const IX = {
  initializePosition2: Uint8Array.of(143, 19, 242, 145, 213, 15, 104, 115),
  initializeBinArray: Uint8Array.of(35, 86, 19, 185, 78, 212, 75, 211),
  addLiquidityByStrategy2: Uint8Array.of(3, 221, 149, 218, 111, 141, 118, 213),
  removeLiquidityByRange2: Uint8Array.of(204, 2, 195, 145, 53, 145, 145, 205),
  claimFee2: Uint8Array.of(112, 191, 101, 171, 28, 144, 127, 187),
  claimReward2: Uint8Array.of(190, 3, 127, 119, 178, 87, 157, 183),
  closePosition2: Uint8Array.of(174, 90, 35, 115, 186, 40, 147, 226),
};

/** `StrategyType` of the program; the SDK sends the "ImBalanced" kinds (each side gets all of its token). */
const SPOT_IMBALANCED = 6;

const encoder = new TextEncoder();

export interface DlmmReward {
  index: number;
  mint: string;
  vault: string;
  /** Emitted per second, scaled by 2^64. */
  rate: bigint;
  durationEnd: bigint;
  lastUpdate: bigint;
}

export interface DlmmPair {
  address: string;
  binStep: number;
  activeId: number;
  baseFactor: number;
  baseFeePowerFactor: number;
  variableFeeControl: number;
  volatilityAccumulator: number;
  protocolShare: number;
  /** 0 undetermined, 1 liquidity mining, 2 limit orders (changes what a bin keeps in bytes 48…80). */
  functionType: number;
  /** 0 enabled; anything else: the pair is switched off. */
  status: number;
  mintX: string;
  mintY: string;
  reserveX: string;
  reserveY: string;
  oracle: string;
  programX: string;
  programY: string;
  rewards: DlmmReward[];
  /** Bits of the bin arrays that exist, for indexes −512…511. */
  bitmap: bigint[];
  activationType: number;
  activationPoint: bigint;
}

export interface DlmmBin {
  id: number;
  amountX: bigint;
  amountY: bigint;
  /** Price of the bin, raw Y per raw X, scaled by 2^64. */
  priceX64: bigint;
  /** Liquidity shares issued for the bin. */
  supply: bigint;
  feeXPerToken: bigint;
  feeYPerToken: bigint;
  /** Only in pairs without limit orders. */
  rewardPerToken: [bigint, bigint];
}

export interface DlmmBinArray {
  address: string;
  index: number;
  pair: string;
  bins: DlmmBin[];
}

export interface DlmmPositionBin {
  id: number;
  share: bigint;
  rewardCompletes: [bigint, bigint];
  rewardPendings: [bigint, bigint];
  feeXComplete: bigint;
  feeYComplete: bigint;
  feeXPending: bigint;
  feeYPending: bigint;
}

export interface DlmmPosition {
  address: string;
  pair: string;
  owner: string;
  lowerBinId: number;
  upperBinId: number;
  bins: DlmmPositionBin[];
  feeOwner: string;
  lockReleasePoint: bigint;
}

export function binArrayIndex(binId: number): number {
  return Math.floor(binId / BINS_PER_ARRAY);
}

export function meteoraBinArrayAddress(pair: string, index: number): string {
  const seed = new Uint8Array(8);
  new DataView(seed.buffer).setBigInt64(0, BigInt(index), true);
  return findProgramAddress([encoder.encode('bin_array'), publicKeyBytes(pair), seed], METEORA_DLMM_PROGRAM)[0];
}

export function meteoraBitmapExtension(pair: string): string {
  return findProgramAddress([encoder.encode('bitmap'), publicKeyBytes(pair)], METEORA_DLMM_PROGRAM)[0];
}

export function meteoraEventAuthority(): string {
  return findProgramAddress([encoder.encode('__event_authority')], METEORA_DLMM_PROGRAM)[0];
}

function tokenProgram(flag: number): string {
  return flag === 1 ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM;
}

export function parseDlmmPair(address: string, data: Uint8Array): DlmmPair {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.pair) || data.length < PAIR_BYTES) throw new Error('Kein Meteora-Pool (DLMM).');
  const rewards: DlmmReward[] = [];
  for (let index = 0; index < 2; index++) {
    const at = 264 + index * 144;
    const mint = l.key(at);
    if (mint === SYSTEM_PROGRAM) continue;
    rewards.push({ index, mint, vault: l.key(at + 32), durationEnd: l.u64(at + 104), rate: l.u128(at + 112), lastUpdate: l.u64(at + 128) });
  }
  return {
    address,
    baseFactor: l.u16(8),
    variableFeeControl: Number(new DataView(data.buffer, data.byteOffset).getUint32(16, true)),
    protocolShare: l.u16(32),
    baseFeePowerFactor: l.u8(34),
    functionType: l.u8(35),
    volatilityAccumulator: Number(new DataView(data.buffer, data.byteOffset).getUint32(40, true)),
    activeId: l.i32(76),
    binStep: l.u16(80),
    status: l.u8(82),
    activationType: l.u8(86),
    mintX: l.key(88),
    mintY: l.key(120),
    reserveX: l.key(152),
    reserveY: l.key(184),
    rewards,
    oracle: l.key(552),
    bitmap: Array.from({ length: 16 }, (_, i) => l.u64(584 + i * 8)),
    activationPoint: l.u64(816),
    programX: tokenProgram(l.u8(880)),
    programY: tokenProgram(l.u8(881)),
  };
}

/** A preset parameter (v2): the bin step and base fee a pair made from it starts with. */
export interface DlmmPreset {
  index: number;
  binStep: number;
  baseFactor: number;
  baseFeePowerFactor: number;
}

export const PRESET2_BYTES = 192;

/** Account of preset parameter (v2) number `index` (the program has a few hundred, numbered from 0). */
export function meteoraPresetAddress(index: number): string {
  const seed = new Uint8Array(2);
  new DataView(seed.buffer).setUint16(0, index, true);
  return findProgramAddress([encoder.encode('preset_parameter2'), seed], METEORA_DLMM_PROGRAM)[0];
}

/** Bin step @8, base factor @10, index @28, base fee power factor @30 (checked on mainnet 19.12.2026). */
export function parseDlmmPreset(data: Uint8Array): DlmmPreset | undefined {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.presetParameter2) || data.length < PRESET2_BYTES) return undefined;
  return { binStep: l.u16(8), baseFactor: l.u16(10), index: l.u16(28), baseFeePowerFactor: l.u8(30) };
}

/** Base fee of pairs made from a preset, in billionths (as `baseFeeRate` of a pair). */
export function presetBaseFee(preset: Pick<DlmmPreset, 'binStep' | 'baseFactor' | 'baseFeePowerFactor'>): bigint {
  return BigInt(preset.baseFactor) * BigInt(preset.binStep) * 10n * 10n ** BigInt(preset.baseFeePowerFactor);
}

/** The two mints in the order the program sorts them for its addresses (by their bytes). */
function sortedMints(mintA: string, mintB: string): [Uint8Array, Uint8Array] {
  const a = publicKeyBytes(mintA);
  const b = publicKeyBytes(mintB);
  for (let i = 0; i < 32; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? [a, b] : [b, a];
  return [a, b];
}

/**
 * Addresses a pair of two mints with a bin step can have (Meteora's own API is gone, and the node refuses a search
 * over the program): the old pairs [mints, bin step] (SOL/USDC bin step 1), [mints, bin step, base factor], and the
 * pairs made from a preset (v2) [preset, mints] (SPYx/SOL from preset 71). The pair read there tells whether it is one.
 */
export function meteoraPairCandidates(mintA: string, mintB: string, binStep: number, presets: readonly DlmmPreset[], baseFactors: readonly number[] = []): string[] {
  const [min, max] = sortedMints(mintA, mintB);
  const u16 = (value: number) => {
    const bytes = new Uint8Array(2);
    new DataView(bytes.buffer).setUint16(0, value, true);
    return bytes;
  };
  const out = new Set<string>();
  out.add(findProgramAddress([min, max, u16(binStep)], METEORA_DLMM_PROGRAM)[0]);
  for (const factor of new Set(baseFactors)) {
    if (factor > 0 && factor < 65_536) out.add(findProgramAddress([min, max, u16(binStep), u16(factor)], METEORA_DLMM_PROGRAM)[0]);
  }
  for (const preset of presets) {
    if (preset.binStep === binStep) out.add(findProgramAddress([publicKeyBytes(meteoraPresetAddress(preset.index)), min, max], METEORA_DLMM_PROGRAM)[0]);
  }
  return [...out];
}

/** A bin's liquidity in raw Y at its own price (x · price + y): it stays the same while swaps go through the bin. */
export function binLiquidity(bin: Pick<DlmmBin, 'amountX' | 'amountY' | 'priceX64'>): bigint {
  return ((bin.amountX * bin.priceX64) >> 64n) + bin.amountY;
}

/** Whether a bin's bytes 48…80 are limit-order fields (else the rewards per token), as the SDK decides it. */
export function supportsLimitOrders(pair: DlmmPair): boolean {
  if (pair.functionType === 2) return true;
  if (pair.functionType === 1) return false;
  return pair.rewards.length === 0;
}

export function parseDlmmBinArray(address: string, data: Uint8Array, limitOrders: boolean): DlmmBinArray {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.binArray) || data.length < BIN_ARRAY_BYTES) throw new Error('Kein Bin-Array von Meteora.');
  const index = Number(l.i64(8));
  const bins: DlmmBin[] = [];
  for (let i = 0; i < BINS_PER_ARRAY; i++) {
    const at = 56 + i * BIN_BYTES;
    bins.push({
      id: index * BINS_PER_ARRAY + i,
      amountX: l.u64(at),
      amountY: l.u64(at + 8),
      priceX64: l.u128(at + 16),
      supply: l.u128(at + 32),
      rewardPerToken: limitOrders ? [0n, 0n] : [l.u128(at + 48), l.u128(at + 64)],
      feeXPerToken: l.u128(at + 80),
      feeYPerToken: l.u128(at + 96),
    });
  }
  return { address, index, pair: l.key(24), bins };
}

function positionBin(l: Layout, id: number, share: number, reward: number, fee: number): DlmmPositionBin {
  return {
    id,
    share: l.u128(share),
    rewardCompletes: [l.u128(reward), l.u128(reward + 16)],
    rewardPendings: [l.u64(reward + 32), l.u64(reward + 40)],
    feeXComplete: l.u128(fee),
    feeYComplete: l.u128(fee + 16),
    feeXPending: l.u64(fee + 32),
    feeYPending: l.u64(fee + 40),
  };
}

export function parseDlmmPosition(address: string, data: Uint8Array): DlmmPosition {
  const l = new Layout(data);
  if (!l.is(ACCOUNT.position) || data.length < POSITION_BYTES) throw new Error('Keine Meteora-Position.');
  const lowerBinId = l.i32(7912);
  const upperBinId = l.i32(7916);
  const width = upperBinId - lowerBinId + 1;
  if (width < 1 || width > 1400) throw new Error('Meteora-Position mit unlesbarer Breite.');
  const bins: DlmmPositionBin[] = [];
  for (let i = 0; i < width; i++) {
    if (i < BINS_PER_POSITION) {
      bins.push(positionBin(l, lowerBinId + i, 72 + i * 16, 1192 + i * 48, 4552 + i * 48));
    } else {
      // longer positions keep each further bin after the fixed part: share, reward info, fee info
      const at = POSITION_BYTES + (i - BINS_PER_POSITION) * POSITION_BIN_BYTES;
      bins.push(positionBin(l, lowerBinId + i, at, at + 16, at + 64));
    }
  }
  return { address, pair: l.key(8), owner: l.key(40), lowerBinId, upperBinId, bins, feeOwner: l.key(8001), lockReleasePoint: l.u64(7992) };
}

/** Bytes at the start of a position account that tell it is one and whose it is (discriminator, pair, owner). */
export const POSITION_HEAD_BYTES = 72;

/** From the head of an account (see `POSITION_HEAD_BYTES`): the pair and owner if it is a Meteora position. */
export function positionHead(data: Uint8Array): { pair: string; owner: string } | undefined {
  if (data.length < POSITION_HEAD_BYTES) return undefined;
  const l = new Layout(data);
  return l.is(ACCOUNT.position) ? { pair: l.key(8), owner: l.key(40) } : undefined;
}

/** Price of a bin as raw Y per raw X: (1 + step/10000)^id. */
export function binPrice(binId: number, binStep: number): number {
  return Math.pow(1 + binStep / 10_000, binId);
}

/** The bin whose price is nearest to `price` (raw Y per raw X). */
export function binAtPrice(price: number, binStep: number): number {
  return Math.round(Math.log(price) / Math.log(1 + binStep / 10_000));
}

/** The pair's base fee in billionths (without the part that grows with the volatility). */
export function baseFeeRate(pair: DlmmPair): bigint {
  return BigInt(pair.baseFactor) * BigInt(pair.binStep) * 10n * 10n ** BigInt(pair.baseFeePowerFactor);
}

/** Swap fee of the pair now, in billionths (base fee and the variable part from the volatility). */
export function feeRate(pair: DlmmPair): bigint {
  const base = baseFeeRate(pair);
  let variable = 0n;
  if (pair.variableFeeControl > 0) {
    const square = (BigInt(pair.volatilityAccumulator) * BigInt(pair.binStep)) ** 2n;
    variable = (BigInt(pair.variableFeeControl) * square + 99_999_999_999n) / 100_000_000_000n;
  }
  const total = base + variable;
  return total > MAX_FEE_RATE ? MAX_FEE_RATE : total;
}

/** Fee rate as a fraction (0.001 = 0.1 %). */
export function feeFraction(pair: DlmmPair): number {
  return Number(feeRate(pair)) / Number(FEE_PRECISION);
}

function wrappingSub(a: bigint, b: bigint): bigint {
  return (((a - b) % U128) + U128) % U128;
}

export interface DlmmHoldings {
  x: bigint;
  y: bigint;
  feeX: bigint;
  feeY: bigint;
  /** Per reward of the pair (its index). */
  rewards: { index: number; mint: string; amount: bigint }[];
  /** Bins that are missing from `bins` (the amounts then count too little). */
  missing: number;
}

/** What a position holds and has earned, from the bins of its range (`bins` by id). */
export function positionHoldings(pair: DlmmPair, position: DlmmPosition, bins: Map<number, DlmmBin>, nowSeconds: bigint): DlmmHoldings {
  const limitOrders = supportsLimitOrders(pair);
  const out: DlmmHoldings = { x: 0n, y: 0n, feeX: 0n, feeY: 0n, rewards: pair.rewards.map((r) => ({ index: r.index, mint: r.mint, amount: 0n })), missing: 0 };
  for (const own of position.bins) {
    const bin = bins.get(own.id);
    if (!bin) {
      if (own.share > 0n) out.missing++;
      continue;
    }
    if (bin.supply > 0n) {
      out.x += (own.share * bin.amountX) / bin.supply;
      out.y += (own.share * bin.amountY) / bin.supply;
    }
    const shares = own.share >> 64n;
    out.feeX += own.feeXPending + (shares * wrappingSub(bin.feeXPerToken, own.feeXComplete)) / (1n << 64n);
    out.feeY += own.feeYPending + (shares * wrappingSub(bin.feeYPerToken, own.feeYComplete)) / (1n << 64n);
    if (limitOrders) continue;
    for (const reward of out.rewards) {
      const info = pair.rewards.find((r) => r.index === reward.index)!;
      let stored = bin.rewardPerToken[reward.index] ?? 0n;
      if (bin.id === pair.activeId && bin.supply >> 64n > 0n) {
        // the pair brings the active bin's rewards forward only when it is used
        const until = nowSeconds < info.durationEnd ? nowSeconds : info.durationEnd;
        if (until > info.lastUpdate) stored += (info.rate * (until - info.lastUpdate)) / 15n / (bin.supply >> 64n);
      }
      const earned = (wrappingSub(stored, own.rewardCompletes[reward.index] ?? 0n) * shares) / (1n << 64n);
      reward.amount += own.rewardPendings[reward.index]! + earned;
    }
  }
  return out;
}

/** Bin arrays a range of bins lies in. */
export function binArraysFor(pair: string, lowerBinId: number, upperBinId: number): { index: number; address: string }[] {
  const out: { index: number; address: string }[] = [];
  for (let index = binArrayIndex(lowerBinId); index <= binArrayIndex(upperBinId); index++) out.push({ index, address: meteoraBinArrayAddress(pair, index) });
  return out;
}

/** The bitmap extension account, or the program itself for "none" (Anchor's optional account). */
export function bitmapExtensionFor(pair: string, lowerBinId: number, upperBinId: number): string {
  const lo = binArrayIndex(lowerBinId);
  const hi = binArrayIndex(upperBinId);
  return lo < -BITMAP_RANGE || hi >= BITMAP_RANGE ? meteoraBitmapExtension(pair) : METEORA_DLMM_PROGRAM;
}

/** A range of `width` bins around the active bin (more above if the width is even). */
export function rangeAround(activeId: number, width: number): { lowerBinId: number; upperBinId: number } {
  const below = Math.floor((width - 1) / 2);
  return { lowerBinId: activeId - below, upperBinId: activeId - below + width - 1 };
}

/** Bins each side for ±percent, at most what one position of 70 bins holds. */
export function binsForPercent(percent: number, binStep: number): { side: number; capped: boolean } {
  const want = Math.max(1, Math.round(Math.log(1 + percent / 100) / Math.log(1 + binStep / 10_000)));
  const most = Math.floor((BINS_PER_POSITION - 1) / 2);
  return { side: Math.min(want, most), capped: want > most };
}

/** Bins below and above the price for a range of its own width each side; both together at most what a position holds. */
export function binsAround(below: number, above: number, binStep: number): { down: number; up: number; capped: boolean } {
  if (below === above) {
    const { side, capped } = binsForPercent(below, binStep);
    return { down: side, up: side, capped };
  }
  const bins = (factor: number) => Math.max(1, Math.round(Math.log(factor) / Math.log(1 + binStep / 10_000)));
  const down = bins(1 / (1 - Math.min(below, 99) / 100));
  const up = bins(1 + above / 100);
  const most = 2 * Math.floor((BINS_PER_POSITION - 1) / 2);
  if (down + up <= most) return { down, up, capped: false };
  const short = Math.min(most - 1, Math.max(1, Math.round((down * most) / (down + up))));
  return { down: short, up: most - short, capped: true };
}

/** Percent the range of `side` bins each side covers. */
export function percentOfBins(side: number, binStep: number): number {
  return (Math.pow(1 + binStep / 10_000, side) - 1) * 100;
}

/** A pair whose bins reach less than this share of the wanted range each side does not take the position. */
const MIN_REACH = 0.8;

/** Percent each side that a position of 70 bins reaches of the wanted range, and whether that is enough for it. */
export function reachOfRange(percent: number, binStep: number): { percent: number; enough: boolean } {
  const reach = percentOfBins(binsForPercent(percent, binStep).side, binStep);
  return { percent: reach, enough: reach >= percent * MIN_REACH };
}

// ------------------------------------------------------------------ instructions

const meta = (pubkey: string, isWritable = false, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable });

function eventAccounts(): AccountMeta[] {
  return [meta(meteoraEventAuthority()), meta(METEORA_DLMM_PROGRAM)];
}

/** No transfer hooks: the remaining accounts are only the bin arrays. */
function noHooks(writer: Writer): Writer {
  return writer.u8(0).u8(0).u8(0).u8(0);
}

export interface DlmmTokens {
  owner: string;
  pair: DlmmPair;
  /** The owner's token accounts of X and Y (for SOL a wrapped account). */
  accountX: string;
  accountY: string;
}

export function initializeBinArray(pair: string, index: number, funder: string): Instruction {
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [meta(pair), meta(meteoraBinArrayAddress(pair, index), true), meta(funder, true, true), meta(SYSTEM_PROGRAM)],
    data: new Writer().bytes(IX.initializeBinArray).i64(BigInt(index)).done(),
  };
}

/** A new position account (a fresh keypair, signing) of `width` bins from `lowerBinId`. */
export function initializePosition(owner: string, position: string, pair: string, lowerBinId: number, width: number): Instruction {
  if (width < 1 || width > BINS_PER_POSITION) throw new RangeError('Breite der Meteora-Position außerhalb von 1…70');
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [meta(owner, true, true), meta(position, true, true), meta(pair), meta(owner, false, true), meta(SYSTEM_PROGRAM), ...eventAccounts()],
    data: new Writer().bytes(IX.initializePosition2).i32(lowerBinId).i32(width).done(),
  };
}

/**
 * Adds liquidity spread evenly ("Spot"): X into the bins above the price, Y into those below, each side gets all of
 * its token. `maxSlippage` is how many bins the active bin may have moved.
 */
export function addLiquidity(
  t: DlmmTokens,
  position: string,
  lowerBinId: number,
  upperBinId: number,
  amountX: bigint,
  amountY: bigint,
  maxSlippage: number,
): Instruction {
  const { pair } = t;
  const parameters = new Uint8Array(64);
  // the SDK sets the first byte (favour X in the active bin) only for X alone
  if (amountY === 0n && amountX > 0n) parameters[0] = 1;
  const data = noHooks(
    new Writer()
      .bytes(IX.addLiquidityByStrategy2)
      .u64(amountX)
      .u64(amountY)
      .i32(pair.activeId)
      .i32(maxSlippage)
      .i32(lowerBinId)
      .i32(upperBinId)
      .u8(SPOT_IMBALANCED)
      .bytes(parameters),
  ).done();
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [
      meta(position, true),
      meta(pair.address, true),
      meta(bitmapExtensionFor(pair.address, lowerBinId, upperBinId), true),
      meta(t.accountX, true),
      meta(t.accountY, true),
      meta(pair.reserveX, true),
      meta(pair.reserveY, true),
      meta(pair.mintX),
      meta(pair.mintY),
      meta(t.owner, false, true),
      meta(pair.programX),
      meta(pair.programY),
      ...eventAccounts(),
      ...binArraysFor(pair.address, lowerBinId, upperBinId).map((array) => meta(array.address, true)),
    ],
    data,
  };
}

/** Takes `bps` (10000 = all) of the liquidity of the bins `fromBinId…toBinId` into the owner's accounts. */
export function removeLiquidity(t: DlmmTokens, position: string, fromBinId: number, toBinId: number, bps: number): Instruction {
  const { pair } = t;
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [
      meta(position, true),
      meta(pair.address, true),
      meta(bitmapExtensionFor(pair.address, fromBinId, toBinId), true),
      meta(t.accountX, true),
      meta(t.accountY, true),
      meta(pair.reserveX, true),
      meta(pair.reserveY, true),
      meta(pair.mintX),
      meta(pair.mintY),
      meta(t.owner, false, true),
      meta(pair.programX),
      meta(pair.programY),
      meta(MEMO_PROGRAM),
      ...eventAccounts(),
      ...binArraysFor(pair.address, fromBinId, toBinId).map((array) => meta(array.address, true)),
    ],
    data: noHooks(new Writer().bytes(IX.removeLiquidityByRange2).i32(fromBinId).i32(toBinId).u16(bps)).done(),
  };
}

export function claimFees(t: DlmmTokens, position: string, minBinId: number, maxBinId: number): Instruction {
  const { pair } = t;
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [
      meta(pair.address, true),
      meta(position, true),
      meta(t.owner, false, true),
      meta(pair.reserveX, true),
      meta(pair.reserveY, true),
      meta(t.accountX, true),
      meta(t.accountY, true),
      meta(pair.mintX),
      meta(pair.mintY),
      meta(pair.programX),
      meta(pair.programY),
      meta(MEMO_PROGRAM),
      ...eventAccounts(),
      ...binArraysFor(pair.address, minBinId, maxBinId).map((array) => meta(array.address, true)),
    ],
    data: noHooks(new Writer().bytes(IX.claimFee2).i32(minBinId).i32(maxBinId)).done(),
  };
}

export function claimReward(
  owner: string,
  pair: DlmmPair,
  position: string,
  reward: DlmmReward,
  rewardProgram: string,
  account: string,
  minBinId: number,
  maxBinId: number,
): Instruction {
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [
      meta(pair.address, true),
      meta(position, true),
      meta(owner, false, true),
      meta(reward.vault, true),
      meta(reward.mint),
      meta(account, true),
      meta(rewardProgram),
      meta(MEMO_PROGRAM),
      ...eventAccounts(),
      ...binArraysFor(pair.address, minBinId, maxBinId).map((array) => meta(array.address, true)),
    ],
    data: noHooks(new Writer().bytes(IX.claimReward2).u64(BigInt(reward.index)).i32(minBinId).i32(maxBinId)).done(),
  };
}

/** Closes an empty position; its rent goes back to the owner. */
export function closePosition(owner: string, position: string): Instruction {
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [meta(position, true), meta(owner, false, true), meta(owner, true), ...eventAccounts()],
    data: new Writer().bytes(IX.closePosition2).done(),
  };
}

/**
 * Swaps through the pair (`xForY`: X in, Y out), over the bin arrays from the active one in the direction of the
 * swap (`arrays` of them). The app swaps over Jupiter; this is for tests and the pair's own quotes.
 */
export function swapInPair(t: DlmmTokens, xForY: boolean, amountIn: bigint, minOut: bigint, arrays = 3): Instruction {
  const { pair } = t;
  const active = binArrayIndex(pair.activeId);
  const indexes = Array.from({ length: arrays }, (_, i) => (xForY ? active - i : active + i));
  return {
    programId: METEORA_DLMM_PROGRAM,
    keys: [
      meta(pair.address, true),
      meta(bitmapExtensionFor(pair.address, Math.min(...indexes) * BINS_PER_ARRAY, Math.max(...indexes) * BINS_PER_ARRAY), true),
      meta(pair.reserveX, true),
      meta(pair.reserveY, true),
      meta(xForY ? t.accountX : t.accountY, true),
      meta(xForY ? t.accountY : t.accountX, true),
      meta(pair.mintX),
      meta(pair.mintY),
      meta(pair.oracle, true),
      meta(METEORA_DLMM_PROGRAM, true),
      meta(t.owner, false, true),
      meta(pair.programX),
      meta(pair.programY),
      meta(MEMO_PROGRAM),
      ...eventAccounts(),
      ...indexes.map((index) => meta(meteoraBinArrayAddress(pair.address, index), true)),
    ],
    data: noHooks(new Writer().bytes(Uint8Array.of(65, 75, 63, 76, 235, 91, 91, 136)).u64(amountIn).u64(minOut)).done(),
  };
}

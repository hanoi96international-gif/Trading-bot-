// Positions of the Solana wallet on Orca (Whirlpool) and Raydium (CLMM): read and value them, collect, close, open
// new ones, and the bot that keeps them in range (rebalance) and puts the earnings back in (compound), like the EVM
// bot does for Aero and Uniswap. A job runs in steps (take out, swap into the ratio, put in); each step is saved
// before its transaction goes out, and after a restart the bot looks at the chain to see how far it got.
import { formatUnits } from 'ethers';
import { isSolanaAddress } from '../solana/base.ts';
import type { ClmmDex, ClmmPool, ClmmPosition, TickGrowth } from '../solana/clmm.ts';
import {
  BIN_ARRAY_BYTES,
  type DlmmBin,
  type DlmmPair,
  type DlmmPosition,
  type DlmmPreset,
  METEORA_DLMM_PROGRAM,
  POSITION_BYTES,
  baseFeeRate,
  binArrayIndex,
  binArraysFor,
  binLiquidity,
  binPrice,
  binsForPercent,
  feeRate as dlmmFeeRate,
  meteoraBinArrayAddress,
  meteoraPairCandidates,
  meteoraPresetAddress,
  percentOfBins,
  parseDlmmBinArray,
  parseDlmmPair,
  POSITION_HEAD_BYTES,
  parseDlmmPosition,
  positionHead,
  parseDlmmPreset,
  positionHoldings,
  presetBaseFee,
  supportsLimitOrders,
} from '../solana/meteora-dlmm.ts';
import type { BinDepth, PoolDepth } from '../gauge-pools.ts';
import {
  type MeteoraKeys,
  meteoraCollectPlan,
  meteoraIncreasePlan,
  meteoraOpenPlan,
  meteoraSwapForRange,
  meteoraWithdrawPlan,
  missingBinArrays,
} from '../solana/meteora-plan.ts';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { pendingEarnings } from '../solana/clmm.ts';
import { amountsForLiquidity, priceOfSqrt, sqrtPriceAtTick, tickArrayStart } from '../solana/clmm-math.ts';
import {
  type PositionKeys,
  collectPlan,
  depositAmounts,
  increasePlan,
  openPlan,
  rangeAround,
  resetPlan,
  swapForRange,
  widthPercent,
  withdrawPlan,
} from '../solana/clmm-plan.ts';
import { messageFee } from '../solana/guard.ts';
import { newSolanaKeypair, type SolanaKeypair } from '../solana/keys.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  MEMO_PROGRAM,
  NATIVE_SOL,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  isTokenProgram,
  mintUiMultiplier,
  parseTokenAccount,
} from '../solana/programs.ts';
import { type RawAccount, type SolanaRpc, SolanaRpcError, SolanaSendError, sendAndConfirm } from '../solana/rpc.ts';
import {
  type Instruction,
  MAX_TRANSACTION_BYTES,
  addSignature,
  compileLegacyMessage,
  instructionPrograms,
  parseMessage,
  parseTransaction,
  transactionId,
  unsignedTransaction,
} from '../solana/tx.ts';
import {
  ORCA_TICKS_PER_ARRAY,
  WHIRLPOOL_PROGRAM,
  orcaPositionAddress,
  orcaTickArrayAddress,
  orcaTickGrowth,
  parseOrcaPool,
  parseOrcaPosition,
} from '../solana/whirlpool.ts';
import {
  RAYDIUM_CLMM_PROGRAM,
  RAYDIUM_TICKS_PER_ARRAY,
  parseRaydiumFeeRate,
  parseRaydiumPool,
  type RaydiumPoolAction,
  parseRaydiumPosition,
  raydiumAllows,
  raydiumPositionAddress,
  raydiumTickArrayAddress,
  raydiumTickGrowth,
} from '../solana/raydium-clmm.ts';
import { sleep } from '../timers.ts';
import type { Requester } from './relay.ts';
import type { SolanaTrader } from './solana-swap.ts';
import { type SolanaTokenInfo, type SolanaTokens, type SolanaWallet, formatSol, simulationText } from './solana-wallet.ts';

export const SOLANA_POSITIONS_KEY = 'solanaPositions';
/** Position NFTs (mints) removed from the app by hand: the search for the wallet's positions leaves them out. */
export const SOLANA_REMOVED_KEY = 'solanaRemoved';
const MAX_REMOVED = 300;
/** Where the search for Meteora positions stands: the wallet, its newest transaction seen, those still to read. */
export const METEORA_SEARCH_KEY = 'solanaMeteoraSearch';
/** Transactions of the wallet one search reads (the node gives one per request); the next search goes on. */
export const METEORA_SEARCH_PER_RUN = 150;
/** At most this many of the wallet's transactions wait to be read (the oldest beyond fall out). */
const METEORA_SEARCH_MAX_PENDING = 3000;
/** Signatures of the wallet per request (the most the node gives). */
const METEORA_SIGNATURE_PAGE = 1000;
const METEORA_SEARCH_GAP_MS = 100;
/** Errors after which the search stops for now and goes on next time (a limit of the node, no answer). */
const SEARCH_LATER = /HTTP (?:0|429|5\d\d)|rate limit|too many|personal token|request blocked|access forbidden|timeout|zeit|abgebrochen|erreichbar|unlesbar|ohne Ergebnis|fetch|network|netz/i;

interface MeteoraSearchState {
  address: string;
  newest?: string;
  /** Older transactions still to be listed (a wallet with more than a page): the next page starts before this one. */
  older?: string;
  /** ... and ends at this one (a gap of more than a page between two searches); undefined: back to the first. */
  olderUntil?: string;
  pending: string[];
  /** Positions found that are not in the app yet: looked at again each time (until they are in, closed or gone). */
  found?: string[];
}
export const DEX_NAMES: Record<SolanaDex, string> = { orca: 'Orca', raydium: 'Raydium', meteora: 'Meteora' };

/** Orca and Raydium (concentrated liquidity with an NFT) and Meteora DLMM (bins, the position is an account). */
export type SolanaDex = ClmmDex | 'meteora';

/** A Meteora pair in the shape the app reads the others' pools in (bins as ticks of spacing 1). */
export interface MeteoraPool {
  dex: 'meteora';
  address: string;
  /** Token X and Y of the pair. */
  mintA: string;
  mintB: string;
  vaultA: string;
  vaultB: string;
  tickSpacing: 1;
  /** Swap fee now in millionths (base fee and the variable part). */
  feeRate: number;
  /** Square root of the active bin's price (raw B per raw A), Q64.64. */
  sqrtPrice: bigint;
  /** The active bin. */
  tickCurrent: number;
  rewards: { index: number; mint: string; vault: string }[];
  decimalsA?: number;
  decimalsB?: number;
  pair: DlmmPair;
}

/** A Meteora position: an account of its own (no NFT); its range in bins, the upper end exclusive like a tick. */
export interface MeteoraPosition {
  dex: 'meteora';
  address: string;
  /** The position account (Meteora has no NFT; the slot keeps this address as its `mint`). */
  mint: string;
  pool: string;
  tickLower: number;
  tickUpper: number;
  /** Sum of its shares (0: empty). */
  liquidity: bigint;
  dlmm: DlmmPosition;
}

export type SolanaPool = ClmmPool | MeteoraPool;
export type SolanaPosition = ClmmPosition | MeteoraPosition;
/** Rebalance only after the price stayed outside the range this long (no ping-pong at the edge). */
export const OUT_OF_RANGE_MS = 10 * 60_000;
export const DEFAULT_RANGE_PERCENT = 5;
export const DEFAULT_COMPOUND_HOURS = 24;
/** Earnings below this are not worth a compound (swap costs, rounding). */
const MIN_COMPOUND_USD = 1;
/** A reward in another token than the pair's is swapped into the pair only from this value on (else it stays). */
export const REWARD_SWAP_MIN_USD = 1;
/** SOL the wallet keeps for fees and new accounts when SOL is one of the pool's tokens. */
const SOL_RESERVE = 30_000_000n;
/** SOL the wallet needs for one of the bot's transactions (fee and a new position; missing tick arrays come on top). */
const SOL_NEEDED = 15_000_000n;
/** Most SOL a transaction of the bot may cost beyond SOL it puts into a position (fees and rents). */
const MAX_SOL_COST = 100_000_000n;
/**
 * Size of a tick array a new range may need (its rent stays with the pool, it does not come back): Raydium's have
 * 10.240 bytes; Orca creates the dynamic kind, which starts much smaller than a fixed one (9.988 bytes, the upper
 * bound). The rent per size comes from the chain (it fell in 2026: 10.240 bytes cost 0,0267 SOL in December).
 */
const RAYDIUM_TICK_ARRAY_BYTES = 10_240;
const ORCA_TICK_ARRAY_BYTES = 9_988;
const SLIPPAGE_BPS = 50;
/** A withdrawal must bring at least the amounts at ±0.5 % price, less this share. */
const WITHDRAW_PRICE_BAND = 25n; // in 1/10000 of the square root price: ±0.25 % ≈ ±0.5 % price
const HISTORY_MAX = 30;
const RETRY_MINUTES = [5, 15, 30, 60];
/** A failed step is tried again after these pauses (a node that did not answer, a price that moved) before it pauses. */
const QUICK_RETRY_MS = [3_000, 10_000];
/**
 * A swap moves the price, so the first deposit rarely takes everything: a rest worth at least this share of what went
 * in (in 1/10000) is swapped into the ratio and put in too, at most `MAX_TOP_UPS` times.
 */
const TOP_UP_SHARE_BPS = 50;
const MAX_TOP_UPS = 2;
const VIEW_MAX_AGE_MS = 60_000;
/** Meteora's preset parameters (v2), kept a week: the bin steps and base fees pairs are made from. */
const PRESETS_KEY = 'meteoraPresets';
const PRESETS_MAX_AGE_MS = 7 * 86_400_000;
/** Read again at most once a day when no pair of a bin step was found (a preset added since). */
const PRESETS_RETRY_MS = 86_400_000;
/** The presets are numbered from 0 with few gaps (394 on 19.12.2026): read in pages until a page has none. */
const PRESET_PAGE = 50;
const PRESET_PAGES = 40;
/** An offer of Orca's or Raydium's API counts as the finder's pool only within this factor of DefiLlama's TVL. */
const DEPTH_TVL_FACTOR = 4;
/** Bins each side of the active one whose median liquidity counts as the liquidity at the price. */
const DEPTH_BINS_EACH_SIDE = 2;
/** Dollar stablecoins on Solana: worth a dollar when Jupiter names no price (USDC, USDT, USDG, PYUSD, USD1). */
const SOLANA_DOLLARS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',
]);
/** The prices of the finder's Solana pools are asked for together, at most this often. */
const WARM_PRICES_MS = 30_000;

export type SolanaPositionMode = 'beobachten' | 'automatisch';

export interface SolanaHistoryEntry {
  at: number;
  text: string;
  signature?: string;
  error?: boolean;
}

/**
 * A transaction of a job that went out (saved before it was sent). Its changes to the wallet's tokens A and B come
 * from the simulation before signing (raw, + in, − out; SOL with fees and rents): once it landed they go into the
 * budget, so the job never depends on balances a lagging node shows.
 */
export interface SolanaOutgoing {
  signature: string;
  /** It may still land until the block height passes this. */
  lastValid: number;
  changeA: string;
  changeB: string;
  /** The position before (see `positionMark`): after a restart, a changed position shows that it landed. */
  mark?: string;
  /** A swap: the side it sold (or the reward token, `mint`), how much, and the wallet's balance of it before. */
  sold?: { side: 'A' | 'B'; amount: string; balance: string; mint?: string };
  /** Other tokens the transaction brings into the wallet (rewards not in the pair; raw, as text). */
  gained?: Record<string, string>;
  at: number;
}

export interface SolanaJob {
  kind: 'rebalance' | 'compound' | 'create' | 'increase';
  /**
   * withdraw: take out (rebalance) or collect (compound); reward: rewards in other tokens than the pair's into one of
   * them; swap: into the ratio of the range; deposit: put in.
   */
  step: 'withdraw' | 'reward' | 'swap' | 'deposit';
  startedAt: number;
  /** Raw amounts of token A and B the job may put into the position (bigint as text). */
  budgetA: string;
  budgetB: string;
  /** The transaction that is out. */
  out?: SolanaOutgoing;
  /** A transaction of the job landed (it cannot simply be dropped any more). */
  progressed?: boolean;
  /** The old position is closed (Raydium rebalance, or closed elsewhere): the deposit opens a new one. */
  closed?: boolean;
  /** Range of the deposit (rebalance, create: new; compound, increase: the position's own). */
  tickLower?: number;
  tickUpper?: number;
  /** Mint of a new position (Raydium rebalance, create): only its address; its key signed once and is gone. */
  newMint?: string;
  /** Times the price left the planned range before the deposit (a new range each time, at most 3). */
  rounds?: number;
  /** Deposits that landed: after each, the rest is swapped into the ratio and put in too (at most `MAX_TOP_UPS`). */
  deposits?: number;
  /** Raw amounts of A and B the deposits put in. */
  usedA?: string;
  usedB?: string;
  /** Signature of the last deposit. */
  lastSignature?: string;
  /** Rewards in other tokens than the pair's the withdraw brought, still to be swapped (raw, as text). */
  rewards?: Record<string, string>;
}

export interface SolanaSlot {
  id: string;
  dex: SolanaDex;
  pool: string;
  /** NFT mint of the position ('' while a new one is being opened). */
  mint: string;
  /** Token account holding the NFT, if not the associated one. */
  nftAccount?: string;
  mode: SolanaPositionMode;
  /** ± percent around the price of a new range. */
  rangePercent: number;
  /** Hours between compounds (0: never). */
  compoundHours: number;
  addedAt: number;
  lastCompoundAt?: number;
  /** Since when the price is outside the range. */
  outSince?: number;
  /** Raw amounts the bot kept after its last deposit (they go into the next one). */
  leftoverA?: string;
  leftoverB?: string;
  failures?: number;
  retryAt?: number;
  lastError?: string;
  job?: SolanaJob;
  history: SolanaHistoryEntry[];
}

export interface TokenSide {
  mint: string;
  symbol: string;
  decimals: number;
  program: string;
  /** Shown amount = amount × this (Token-2022 `ScaledUiAmount`); prices are per shown token. */
  uiMultiplier?: number;
  usdPrice?: number;
  logoUrl?: string;
}

export interface SolanaPositionView {
  slot: SolanaSlot;
  pool: SolanaPool;
  /** Undefined: the position no longer exists (closed elsewhere) or is being opened. */
  position?: SolanaPosition;
  tokenA: TokenSide;
  tokenB: TokenSide;
  amountA: bigint;
  amountB: bigint;
  feeA: bigint;
  feeB: bigint;
  rewards: { mint: string; symbol: string; decimals: number; uiMultiplier?: number; amount: bigint; usd?: number }[];
  /** Price of A in B, and the range's ends. */
  price: number;
  lower?: number;
  upper?: number;
  inRange: boolean;
  valueUsd?: number;
  /** Open fees and rewards in dollars (rewards without a known price are left out; undefined: fees not priced). */
  earnedUsd?: number;
  /**
   * What a compound would put back in, in dollars: the fees, the rewards in the pool's own tokens and the other rewards
   * worth swapping (from `REWARD_SWAP_MIN_USD` on).
   */
  compoundUsd?: number;
  /** Fee of the pool in millionths. */
  feeRate?: number;
  /** The wallet does not hold the position's NFT (sent away). */
  notOwned: boolean;
  keys?: PositionKeys;
  /** Meteora: what its transactions need (instead of `keys`). */
  meteora?: MeteoraKeys;
  readAt: number;
}

export interface FoundSolanaPosition {
  dex: SolanaDex;
  mint: string;
  pool: string;
  nftAccount?: string;
}

export interface SolanaPoolOffer {
  dex: SolanaDex;
  address: string;
  mintA: string;
  mintB: string;
  symbolA: string;
  symbolB: string;
  /** In millionths. */
  feeRate: number;
  tvlUsd: number;
  /** Fees of the last day over the TVL, per year (%). */
  apr?: number;
  logoA?: string;
  logoB?: string;
}

export class SolanaPositionError extends Error {}

interface MintInfo {
  program: string;
  decimals: number;
  /** Factor of the amounts wallets show (Token-2022 `ScaledUiAmount`, e.g. xStocks after dividends). */
  uiMultiplier?: number;
  /** Why the app does not put this token into a position (transfer hook, transfer fee). */
  blocked?: string;
}

/** Reads what a Token-2022 mint needs from its extensions: an active transfer hook, a transfer fee, a scaled amount. */
export function mintInfoOf(account: RawAccount, nowMs = Date.now()): MintInfo | undefined {
  if (!isTokenProgram(account.owner) || account.data.length < 82) return undefined;
  const data = account.data;
  const info: MintInfo = { program: account.owner, decimals: data[44]! };
  const uiMultiplier = mintUiMultiplier(account.owner, data, Math.floor(nowMs / 1000));
  if (uiMultiplier !== undefined) info.uiMultiplier = uiMultiplier;
  if (account.owner !== TOKEN_2022_PROGRAM || data.length <= 166) return info;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // after the base mint and its padding: the account type (1 = mint), then type-length-value extensions
  let at = 166;
  while (at + 4 <= data.length) {
    const type = view.getUint16(at, true);
    const length = view.getUint16(at + 2, true);
    const body = at + 4;
    if (body + length > data.length) break;
    if (type === 14 && length >= 64 && data.slice(body + 32, body + 64).some((byte) => byte !== 0)) {
      info.blocked = 'Token mit Transfer-Hook';
    }
    if (type === 1 && length >= 108) {
      const older = view.getUint16(body + 88, true);
      const newer = view.getUint16(body + 106, true);
      if (older > 0 || newer > 0) info.blocked = 'Token mit Transfergebühr';
    }
    if (type === 0 && length === 0) break;
    at = body + length;
  }
  return info;
}

/** Minimum amounts of a withdrawal: the amounts at the price ± a band, the smaller one of each token. */
export function withdrawMinimums(pool: ClmmPool, position: ClmmPosition): { a: bigint; b: bigint } {
  const lower = sqrtPriceAtTick(position.tickLower, pool.dex);
  const upper = sqrtPriceAtTick(position.tickUpper, pool.dex);
  const low = (pool.sqrtPrice * (10_000n - WITHDRAW_PRICE_BAND)) / 10_000n;
  const high = (pool.sqrtPrice * (10_000n + WITHDRAW_PRICE_BAND)) / 10_000n;
  const atLow = amountsForLiquidity(low, lower, upper, position.liquidity, false);
  const atHigh = amountsForLiquidity(high, lower, upper, position.liquidity, false);
  const a = atLow.a < atHigh.a ? atLow.a : atHigh.a;
  const b = atLow.b < atHigh.b ? atLow.b : atHigh.b;
  // one in a thousand less for the rounding of the programs
  return { a: a - a / 1000n, b: b - b / 1000n };
}

function loadMints(text: string | undefined): string[] {
  try {
    const parsed = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string' && isSolanaAddress(entry)) : [];
  } catch {
    return [];
  }
}

/** Parses the stored slots; broken entries are left out. */
export function loadSlots(text: string | undefined): SolanaSlot[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as SolanaSlot[];
    return Array.isArray(list)
      ? list.filter((slot) => slot && typeof slot.id === 'string' && (slot.dex === 'orca' || slot.dex === 'raydium' || slot.dex === 'meteora') && isSolanaAddress(slot.pool))
      : [];
  } catch {
    return [];
  }
}

function big(text: string | undefined): bigint {
  return text && /^-?\d+$/.test(text) ? BigInt(text) : 0n;
}

function positive(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** Pool offers of Raydium's API (concentrated pools of a mint). */
export function parseRaydiumPools(json: unknown): SolanaPoolOffer[] {
  const list = (json as { data?: { data?: unknown[] } })?.data?.data;
  if (!Array.isArray(list)) return [];
  const out: SolanaPoolOffer[] = [];
  for (const entry of list as Record<string, any>[]) {
    if (entry?.programId !== RAYDIUM_CLMM_PROGRAM || !isSolanaAddress(entry.id)) continue;
    const a = entry.mintA ?? {};
    const b = entry.mintB ?? {};
    if (!isSolanaAddress(a.address) || !isSolanaAddress(b.address)) continue;
    out.push({
      dex: 'raydium',
      address: entry.id,
      mintA: a.address,
      mintB: b.address,
      symbolA: String(a.symbol ?? a.address.slice(0, 4)),
      symbolB: String(b.symbol ?? b.address.slice(0, 4)),
      feeRate: Math.round(Number(entry.feeRate ?? 0) * 1_000_000),
      tvlUsd: Number(entry.tvl ?? 0),
      apr: Number.isFinite(Number(entry.day?.apr)) ? Number(entry.day.apr) : undefined,
      logoA: typeof a.logoURI === 'string' ? a.logoURI : undefined,
      logoB: typeof b.logoURI === 'string' ? b.logoURI : undefined,
    });
  }
  return out;
}

/** Pool offers of Orca's API (whirlpools of a mint). */
export function parseOrcaPools(json: unknown): SolanaPoolOffer[] {
  const list = (json as { data?: unknown[] })?.data;
  if (!Array.isArray(list)) return [];
  const out: SolanaPoolOffer[] = [];
  for (const entry of list as Record<string, any>[]) {
    if (!isSolanaAddress(entry?.address) || entry.hasWarning) continue;
    const a = entry.tokenA ?? {};
    const b = entry.tokenB ?? {};
    if (!isSolanaAddress(a.address) || !isSolanaAddress(b.address)) continue;
    const yieldOverTvl = Number(entry.stats?.['24h']?.yieldOverTvl ?? entry.yieldOverTvl);
    out.push({
      dex: 'orca',
      address: entry.address,
      mintA: a.address,
      mintB: b.address,
      symbolA: String(a.symbol ?? a.address.slice(0, 4)),
      symbolB: String(b.symbol ?? b.address.slice(0, 4)),
      feeRate: Number(entry.feeRate ?? 0),
      tvlUsd: Number(entry.tvlUsdc ?? 0),
      apr: Number.isFinite(yieldOverTvl) ? yieldOverTvl * 365 * 100 : undefined,
      logoA: typeof a.imageUrl === 'string' ? a.imageUrl : undefined,
      logoB: typeof b.imageUrl === 'string' ? b.imageUrl : undefined,
    });
  }
  return out;
}

export interface SolanaPositionsHooks {
  storage: { get(key: string): string | undefined; set(key: string, value: string): void; remove(key: string): void };
  requester: Requester | undefined;
  log(level: 'info' | 'warnung' | 'meldung', text: string, label?: string): void;
  /** Something changed (draw the page again). */
  changed(): void;
  now?(): number;
  /** Pauses before the quick retries of a failed step (tests make them short). */
  quickRetryMs?: number[];
  /** Read the chain and Jupiter without a wallet (the finder's APR by range). */
  rpc?: SolanaRpc;
  tokens?: SolanaTokens;
}

/** What the finder knows of a Solana pool to find it again: Raydium's fee, Meteora's fee and bin step, the TVL. */
export interface SolanaPoolHint {
  /** In millionths (Meteora: the base fee). */
  feeRate?: number;
  tvlUsd?: number;
  binStep?: number;
}

export class SolanaPositions {
  /** Goes up with every change, part of the page's signature. */
  version = 0;
  private slots: SolanaSlot[];
  private readonly views = new Map<string, SolanaPositionView>();
  private readonly errors = new Map<string, string>();
  private readonly mints = new Map<string, MintInfo>();
  private wallet?: SolanaWallet;
  private trader?: SolanaTrader;
  private queue: Promise<unknown> = Promise.resolve();
  private reading = false;

  private removedMints: string[];
  private presetsLoading?: Promise<DlmmPreset[]>;
  private warmedAt = 0;
  private warmed = new Set<string>();

  constructor(private readonly hooks: SolanaPositionsHooks) {
    this.slots = loadSlots(hooks.storage.get(SOLANA_POSITIONS_KEY));
    this.removedMints = loadMints(hooks.storage.get(SOLANA_REMOVED_KEY));
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  /** The wallet changed (set up, removed): positions belong to one wallet, the list stays for it. */
  attach(wallet: SolanaWallet | undefined, trader: SolanaTrader | undefined): void {
    if (wallet?.address !== this.wallet?.address) this.views.clear();
    this.wallet = wallet;
    this.trader = trader;
  }

  get list(): SolanaSlot[] {
    return this.slots;
  }

  /** A rebalance, compound or opening is under way (the wallet should not be removed now). */
  busy(): boolean {
    return this.slots.some((slot) => slot.job);
  }

  /** The wallet was removed: the app forgets its positions (they stay on the chain as they are). */
  clear(): void {
    this.slots = [];
    this.removedMints = [];
    this.views.clear();
    this.errors.clear();
    this.hooks.storage.remove(SOLANA_POSITIONS_KEY);
    this.hooks.storage.remove(SOLANA_REMOVED_KEY);
    this.hooks.storage.remove(METEORA_SEARCH_KEY);
    this.bump();
  }

  view(id: string): SolanaPositionView | undefined {
    return this.views.get(id);
  }

  error(id: string): string | undefined {
    return this.errors.get(id);
  }

  /** Dollar value of all positions read so far. */
  totalUsd(): number {
    return this.slots.reduce((sum, slot) => sum + (this.views.get(slot.id)?.valueUsd ?? 0), 0);
  }

  signature(): unknown[] {
    return [this.version, this.slots.length, this.reading];
  }

  private save(): void {
    this.hooks.storage.set(SOLANA_POSITIONS_KEY, JSON.stringify(this.slots));
    this.version++;
  }

  private bump(): void {
    this.version++;
    this.hooks.changed();
  }

  /** One thing at a time: the bot and the buttons never send at once. */
  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private need(): { wallet: SolanaWallet; rpc: SolanaRpc } {
    if (!this.wallet) throw new SolanaPositionError('Erst eine Solana-Wallet einrichten (Übersicht → Solana).');
    return { wallet: this.wallet, rpc: this.wallet.rpc };
  }

  /** The chain and Jupiter, with or without a wallet (reading only). */
  private reader(): { rpc: SolanaRpc; tokens?: SolanaTokens } {
    if (this.wallet) return { rpc: this.wallet.rpc, tokens: this.wallet.tokens };
    if (this.hooks.rpc) return { rpc: this.hooks.rpc, tokens: this.hooks.tokens };
    throw new SolanaPositionError('Erst eine Solana-Wallet einrichten (Übersicht → Solana).');
  }

  private note(slot: SolanaSlot, text: string, signature?: string, error = false): void {
    slot.history.unshift({ at: this.now(), text, signature, error: error || undefined });
    if (slot.history.length > HISTORY_MAX) slot.history.length = HISTORY_MAX;
  }

  label(slot: SolanaSlot): string {
    const view = this.views.get(slot.id);
    const pair = view ? `${view.tokenA.symbol}/${view.tokenB.symbol}` : slot.pool.slice(0, 6);
    return `${pair} (${DEX_NAMES[slot.dex]}, Solana)`;
  }

  // ---------------------------------------------------------------- reading

  private async mintInfos(rpc: SolanaRpc, mints: string[]): Promise<Map<string, MintInfo>> {
    const missing = [...new Set(mints)].filter((mint) => !this.mints.has(mint));
    if (missing.length) {
      const accounts = await rpc.accounts(missing);
      missing.forEach((mint, i) => {
        const info = accounts[i] ? mintInfoOf(accounts[i]!) : undefined;
        if (info) this.mints.set(mint, info);
      });
    }
    const out = new Map<string, MintInfo>();
    for (const mint of mints) {
      const info = this.mints.get(mint);
      if (!info) throw new SolanaPositionError(`Token ${mint.slice(0, 6)}… nicht lesbar.`);
      out.set(mint, info);
    }
    return out;
  }

  private async readPool(rpc: SolanaRpc, dex: SolanaDex, address: string): Promise<SolanaPool> {
    return dex === 'meteora' ? this.readMeteoraPair(rpc, address) : this.readClmmPool(rpc, dex, address);
  }

  private async readClmmPool(rpc: SolanaRpc, dex: ClmmDex, address: string): Promise<ClmmPool> {
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Den Pool gibt es nicht.');
    const program = dex === 'orca' ? WHIRLPOOL_PROGRAM : RAYDIUM_CLMM_PROGRAM;
    if (account.owner !== program) throw new SolanaPositionError(`Das ist kein Pool von ${DEX_NAMES[dex]}.`);
    return dex === 'orca' ? parseOrcaPool(address, account.data) : parseRaydiumPool(address, account.data);
  }

  private async readMeteoraPair(rpc: SolanaRpc, address: string): Promise<MeteoraPool> {
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Den Pool gibt es nicht.');
    if (account.owner !== METEORA_DLMM_PROGRAM) throw new SolanaPositionError('Das ist kein Pool von Meteora (DLMM).');
    return meteoraPoolOf(parseDlmmPair(address, account.data));
  }

  /** Reads a position with its pool, tokens, earnings and value. */
  async read(slot: SolanaSlot): Promise<SolanaPositionView> {
    if (slot.dex === 'meteora') return this.readMeteora(slot);
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const positionAddress = slot.mint ? (slot.dex === 'orca' ? orcaPositionAddress(slot.mint) : raydiumPositionAddress(slot.mint)) : undefined;
    const first = await rpc.accounts([slot.pool, ...(positionAddress ? [positionAddress, slot.mint] : [])]);
    const poolAccount = first[0];
    if (!poolAccount) throw new SolanaPositionError('Den Pool gibt es nicht mehr.');
    const pool = slot.dex === 'orca' ? parseOrcaPool(slot.pool, poolAccount.data) : parseRaydiumPool(slot.pool, poolAccount.data);
    const position = first[1]
      ? slot.dex === 'orca'
        ? parseOrcaPosition(positionAddress!, first[1].data)
        : parseRaydiumPosition(positionAddress!, first[1].data)
      : undefined;
    const nftProgram = first[2]?.owner === TOKEN_PROGRAM ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
    const nftAccount = slot.nftAccount ?? (slot.mint ? associatedTokenAddress(owner, slot.mint, nftProgram) : undefined);
    const per = slot.dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY;
    const arrayOf = (tick: number) => {
      const start = tickArrayStart(tick, pool.tickSpacing, per);
      return slot.dex === 'orca' ? orcaTickArrayAddress(pool.address, start) : raydiumTickArrayAddress(pool.address, start);
    };
    const extra = [
      ...(position ? [arrayOf(position.tickLower), arrayOf(position.tickUpper)] : []),
      ...(nftAccount ? [nftAccount] : []),
      ...(slot.dex === 'raydium' ? [pool.config] : []),
    ];
    const [second, mints, infos] = await Promise.all([
      extra.length ? rpc.accounts(extra) : Promise.resolve([] as (RawAccount | undefined)[]),
      this.mintInfos(rpc, [pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)]),
      wallet.tokens.info([pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)]).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const side = (mint: string): TokenSide => {
      const info = infos.get(mint);
      const known = mints.get(mint)!;
      return {
        mint,
        symbol: mint === WSOL_MINT ? 'SOL' : (info?.symbol ?? mint.slice(0, 4)),
        decimals: known.decimals,
        program: known.program,
        ...(known.uiMultiplier !== undefined ? { uiMultiplier: known.uiMultiplier } : {}),
        usdPrice: info?.usdPrice,
        logoUrl: info?.logoUrl,
      };
    };
    const tokenA = side(pool.mintA);
    const tokenB = side(pool.mintB);
    pool.decimalsA ??= tokenA.decimals;
    pool.decimalsB ??= tokenB.decimals;
    let feeRate = pool.feeRate;
    if (slot.dex === 'raydium') {
      const config = second[second.length - 1];
      if (config) {
        try {
          feeRate = parseRaydiumFeeRate(config.data);
        } catch {
          // without the fee the card shows none
        }
      }
    }
    // prices per shown token: a scaled token (xStocks) shows more than the account holds
    const scale = (tokenB.uiMultiplier ?? 1) / (tokenA.uiMultiplier ?? 1);
    const price = priceOfSqrt(pool.sqrtPrice, tokenA.decimals, tokenB.decimals) * scale;
    // a price of one side from the other (Jupiter may not know a token)
    if (tokenA.usdPrice === undefined && tokenB.usdPrice !== undefined) tokenA.usdPrice = tokenB.usdPrice * price;
    if (tokenB.usdPrice === undefined && tokenA.usdPrice !== undefined && price > 0) tokenB.usdPrice = tokenA.usdPrice / price;
    const usd = (token: TokenSide, amount: bigint) =>
      token.usdPrice === undefined ? undefined : Number(formatUnits(amount, token.decimals)) * (token.uiMultiplier ?? 1) * token.usdPrice;
    let amountA = 0n;
    let amountB = 0n;
    let feeA = 0n;
    let feeB = 0n;
    let rewards: SolanaPositionView['rewards'] = [];
    let notOwned = false;
    let keys: PositionKeys | undefined;
    if (position) {
      const growth = (data: RawAccount | undefined, tick: number): TickGrowth => {
        const parsed = data ? (slot.dex === 'orca' ? orcaTickGrowth(data.data, tick, pool.tickSpacing) : raydiumTickGrowth(data.data, tick, pool.tickSpacing)) : undefined;
        return parsed ?? { feeOutsideA: 0n, feeOutsideB: 0n, rewardsOutside: [0n, 0n, 0n] };
      };
      const amounts = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(position.tickLower, pool.dex), sqrtPriceAtTick(position.tickUpper, pool.dex), position.liquidity, false);
      amountA = amounts.a;
      amountB = amounts.b;
      const earned = pendingEarnings(pool, position, growth(second[0], position.tickLower), growth(second[1], position.tickUpper), BigInt(Math.floor(this.now() / 1000)));
      feeA = earned.feeA;
      feeB = earned.feeB;
      rewards = earned.rewards
        .filter((reward) => reward.amount > 0n)
        .map((reward) => {
          const info = infos.get(reward.mint);
          const decimals = mints.get(reward.mint)?.decimals ?? 0;
          const uiMultiplier = mints.get(reward.mint)?.uiMultiplier;
          const price = info?.usdPrice ?? (reward.mint === pool.mintA ? tokenA.usdPrice : reward.mint === pool.mintB ? tokenB.usdPrice : undefined);
          return {
            mint: reward.mint,
            symbol: info?.symbol ?? reward.mint.slice(0, 4),
            decimals,
            ...(uiMultiplier !== undefined ? { uiMultiplier } : {}),
            amount: reward.amount,
            usd: price === undefined ? undefined : Number(formatUnits(reward.amount, decimals)) * (uiMultiplier ?? 1) * price,
          };
        });
      const nft = nftAccount ? second[2] : undefined;
      const held = nft && isTokenProgram(nft.owner) ? parseTokenAccount(nft.data) : undefined;
      notOwned = !held || held.owner !== owner || held.amount !== 1n || held.mint !== slot.mint;
      keys = {
        owner,
        pool,
        programA: tokenA.program,
        programB: tokenB.program,
        position,
        nftAccount: nftAccount!,
        nftProgram,
        rewardPrograms: new Map(pool.rewards.map((reward) => [reward.mint, mints.get(reward.mint)!.program])),
      };
    }
    const valueA = usd(tokenA, amountA);
    const valueB = usd(tokenB, amountB);
    const feeUsd = usd(tokenA, feeA) !== undefined && usd(tokenB, feeB) !== undefined ? usd(tokenA, feeA)! + usd(tokenB, feeB)! : undefined;
    const rewardUsd = (own: boolean) =>
      rewards.filter((reward) => (reward.mint === pool.mintA || reward.mint === pool.mintB) === own).reduce((sum, reward) => sum + (reward.usd ?? 0), 0);
    // a compound swaps other rewards into the pair when they are worth it (see `rewardStep`)
    const swappedRewardUsd = () =>
      rewards
        .filter((reward) => reward.mint !== pool.mintA && reward.mint !== pool.mintB && (reward.usd ?? 0) >= REWARD_SWAP_MIN_USD)
        .reduce((sum, reward) => sum + (reward.usd ?? 0), 0);
    const view: SolanaPositionView = {
      slot,
      pool,
      position,
      tokenA,
      tokenB,
      amountA,
      amountB,
      feeA,
      feeB,
      rewards,
      price,
      lower: position ? priceOfSqrt(sqrtPriceAtTick(position.tickLower, pool.dex), tokenA.decimals, tokenB.decimals) * scale : undefined,
      upper: position ? priceOfSqrt(sqrtPriceAtTick(position.tickUpper, pool.dex), tokenA.decimals, tokenB.decimals) * scale : undefined,
      inRange: position ? position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper : false,
      valueUsd: valueA === undefined || valueB === undefined ? undefined : valueA + valueB,
      earnedUsd: feeUsd === undefined ? undefined : feeUsd + rewardUsd(true) + rewardUsd(false),
      compoundUsd: feeUsd === undefined ? undefined : feeUsd + rewardUsd(true) + swappedRewardUsd(),
      feeRate,
      notOwned,
      keys,
      readAt: this.now(),
    };
    this.views.set(slot.id, view);
    this.errors.delete(slot.id);
    return view;
  }

  /** A Meteora position: the pair, the position account and the bin arrays of its range. */
  private async readMeteora(slot: SolanaSlot): Promise<SolanaPositionView> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const first = await rpc.accounts([slot.pool, ...(slot.mint ? [slot.mint] : [])]);
    if (!first[0]) throw new SolanaPositionError('Den Pool gibt es nicht mehr.');
    if (first[0].owner !== METEORA_DLMM_PROGRAM) throw new SolanaPositionError('Das ist kein Pool von Meteora (DLMM).');
    const pool = meteoraPoolOf(parseDlmmPair(slot.pool, first[0].data));
    const pair = pool.pair;
    const dlmm = first[1] && first[1].owner === METEORA_DLMM_PROGRAM ? parseDlmmPosition(slot.mint, first[1].data) : undefined;
    const arrays = dlmm ? binArraysFor(pair.address, dlmm.lowerBinId, dlmm.upperBinId) : [];
    const rewardMints = pair.rewards.map((reward) => reward.mint);
    const [arrayAccounts, mints, infos] = await Promise.all([
      arrays.length ? rpc.accounts(arrays.map((array) => array.address)) : Promise.resolve([] as (RawAccount | undefined)[]),
      this.mintInfos(rpc, [pool.mintA, pool.mintB, ...rewardMints]),
      wallet.tokens.info([pool.mintA, pool.mintB, ...rewardMints]).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const side = (mint: string): TokenSide => {
      const info = infos.get(mint);
      const known = mints.get(mint)!;
      return {
        mint,
        symbol: mint === WSOL_MINT ? 'SOL' : (info?.symbol ?? mint.slice(0, 4)),
        decimals: known.decimals,
        program: known.program,
        ...(known.uiMultiplier !== undefined ? { uiMultiplier: known.uiMultiplier } : {}),
        usdPrice: info?.usdPrice,
        logoUrl: info?.logoUrl,
      };
    };
    const tokenA = side(pool.mintA);
    const tokenB = side(pool.mintB);
    pool.decimalsA = tokenA.decimals;
    pool.decimalsB = tokenB.decimals;
    const scale = ((tokenB.uiMultiplier ?? 1) / (tokenA.uiMultiplier ?? 1)) * 10 ** (tokenA.decimals - tokenB.decimals);
    const priceOfBin = (bin: number) => binPrice(bin, pair.binStep) * scale;
    const price = priceOfBin(pair.activeId);
    if (tokenA.usdPrice === undefined && tokenB.usdPrice !== undefined) tokenA.usdPrice = tokenB.usdPrice * price;
    if (tokenB.usdPrice === undefined && tokenA.usdPrice !== undefined && price > 0) tokenB.usdPrice = tokenA.usdPrice / price;
    const usd = (token: TokenSide, amount: bigint) =>
      token.usdPrice === undefined ? undefined : Number(formatUnits(amount, token.decimals)) * (token.uiMultiplier ?? 1) * token.usdPrice;
    let amountA = 0n;
    let amountB = 0n;
    let feeA = 0n;
    let feeB = 0n;
    let rewards: SolanaPositionView['rewards'] = [];
    let position: MeteoraPosition | undefined;
    let meteora: MeteoraKeys | undefined;
    if (dlmm) {
      const bins = new Map<number, DlmmBin>();
      arrayAccounts.forEach((account, i) => {
        if (!account) return;
        for (const bin of parseDlmmBinArray(arrays[i]!.address, account.data, supportsLimitOrders(pair)).bins) bins.set(bin.id, bin);
      });
      const held = positionHoldings(pair, dlmm, bins, BigInt(Math.floor(this.now() / 1000)));
      amountA = held.x;
      amountB = held.y;
      feeA = held.feeX;
      feeB = held.feeY;
      rewards = held.rewards
        .filter((reward) => reward.amount > 0n)
        .map((reward) => {
          const info = infos.get(reward.mint);
          const decimals = mints.get(reward.mint)?.decimals ?? 0;
          const uiMultiplier = mints.get(reward.mint)?.uiMultiplier;
          const rewardPrice = info?.usdPrice ?? (reward.mint === pool.mintA ? tokenA.usdPrice : reward.mint === pool.mintB ? tokenB.usdPrice : undefined);
          return {
            mint: reward.mint,
            symbol: info?.symbol ?? reward.mint.slice(0, 4),
            decimals,
            ...(uiMultiplier !== undefined ? { uiMultiplier } : {}),
            amount: reward.amount,
            usd: rewardPrice === undefined ? undefined : Number(formatUnits(reward.amount, decimals)) * (uiMultiplier ?? 1) * rewardPrice,
          };
        });
      position = meteoraPositionOf(dlmm);
      meteora = {
        owner,
        pair,
        position: dlmm,
        programA: tokenA.program,
        programB: tokenB.program,
        rewardPrograms: new Map(pair.rewards.map((reward) => [reward.mint, mints.get(reward.mint)?.program ?? TOKEN_PROGRAM])),
      };
    }
    const valueA = usd(tokenA, amountA);
    const valueB = usd(tokenB, amountB);
    const feeUsd = usd(tokenA, feeA) !== undefined && usd(tokenB, feeB) !== undefined ? usd(tokenA, feeA)! + usd(tokenB, feeB)! : undefined;
    const rewardUsd = (own: boolean) =>
      rewards.filter((reward) => (reward.mint === pool.mintA || reward.mint === pool.mintB) === own).reduce((sum, reward) => sum + (reward.usd ?? 0), 0);
    // a compound swaps other rewards into the pair when they are worth it (see `rewardStep`)
    const swappedRewardUsd = () =>
      rewards
        .filter((reward) => reward.mint !== pool.mintA && reward.mint !== pool.mintB && (reward.usd ?? 0) >= REWARD_SWAP_MIN_USD)
        .reduce((sum, reward) => sum + (reward.usd ?? 0), 0);
    const view: SolanaPositionView = {
      slot,
      pool,
      position,
      tokenA,
      tokenB,
      amountA,
      amountB,
      feeA,
      feeB,
      rewards,
      price,
      lower: dlmm ? priceOfBin(dlmm.lowerBinId) : undefined,
      upper: dlmm ? priceOfBin(dlmm.upperBinId) : undefined,
      inRange: dlmm ? dlmm.lowerBinId <= pair.activeId && pair.activeId <= dlmm.upperBinId : false,
      valueUsd: valueA === undefined || valueB === undefined ? undefined : valueA + valueB,
      earnedUsd: feeUsd === undefined ? undefined : feeUsd + rewardUsd(true) + rewardUsd(false),
      compoundUsd: feeUsd === undefined ? undefined : feeUsd + rewardUsd(true) + swappedRewardUsd(),
      feeRate: pool.feeRate,
      notOwned: dlmm ? dlmm.owner !== owner : false,
      meteora,
      readAt: this.now(),
    };
    this.views.set(slot.id, view);
    this.errors.delete(slot.id);
    return view;
  }

  /** Reads all positions (for the page); errors are kept per position. */
  async readAll(maxAgeMs = VIEW_MAX_AGE_MS): Promise<void> {
    if (!this.wallet || this.reading) return;
    const due = this.slots.filter((slot) => slot.mint && this.now() - (this.views.get(slot.id)?.readAt ?? 0) >= maxAgeMs);
    if (!due.length) return;
    this.reading = true;
    this.bump();
    try {
      await Promise.all(
        due.map((slot) =>
          this.read(slot).catch((error: unknown) => {
            this.errors.set(slot.id, error instanceof Error ? error.message : String(error));
          }),
        ),
      );
    } finally {
      this.reading = false;
      this.bump();
    }
  }

  // ---------------------------------------------------------------- finding and adding

  /**
   * Positions of the wallet that are not in the app: NFTs in its token accounts whose position account exists on
   * Orca or Raydium (needs a node that lists the token accounts; Jupiter's list leaves NFTs out), and Meteora
   * positions from the wallet's transactions (`discoverMeteora`). Fails only if neither part could be read.
   */
  async discover(): Promise<FoundSolanaPosition[]> {
    // positions in the app and those removed by hand
    const known = new Set([...this.slots.map((slot) => slot.mint), ...this.removedMints]);
    const [nfts, meteora] = await Promise.allSettled([this.discoverNfts(known), this.discoverMeteora(known)]);
    if (nfts.status === 'rejected' && meteora.status === 'rejected') {
      throw new SolanaPositionError(
        'Weder ein Solana-Knoten noch Jupiter liefern gerade die Token-Konten oder Transaktionen der Wallet. Füge die Position über ihre Adresse hinzu (auf orca.so, raydium.io bzw. app.meteora.ag unter der Position) oder such später noch einmal.',
      );
    }
    return [...(nfts.status === 'fulfilled' ? nfts.value : []), ...(meteora.status === 'fulfilled' ? meteora.value : [])];
  }

  private async discoverNfts(known: Set<string>): Promise<FoundSolanaPosition[]> {
    const { wallet, rpc } = this.need();
    // the node, else Jupiter's list of the wallet's token accounts (the web app has no node that lists them)
    const holdings = await wallet.tokenAccounts();
    const nfts = holdings.filter((holding) => holding.amount === 1n && holding.decimals === 0 && !known.has(holding.mint));
    if (!nfts.length) return [];
    const addresses = nfts.flatMap((nft) => [orcaPositionAddress(nft.mint), raydiumPositionAddress(nft.mint)]);
    const accounts = await rpc.accounts(addresses);
    const found: FoundSolanaPosition[] = [];
    nfts.forEach((nft, i) => {
      const orca = accounts[2 * i];
      const raydium = accounts[2 * i + 1];
      if (orca?.owner === WHIRLPOOL_PROGRAM) {
        found.push({ dex: 'orca', mint: nft.mint, pool: parseOrcaPosition(addresses[2 * i]!, orca.data).pool, nftAccount: nft.account });
      } else if (raydium?.owner === RAYDIUM_CLMM_PROGRAM) {
        found.push({ dex: 'raydium', mint: nft.mint, pool: parseRaydiumPosition(addresses[2 * i + 1]!, raydium.data).pool, nftAccount: nft.account });
      }
    });
    return found;
  }

  /**
   * Meteora positions of the wallet. They are plain accounts (no NFT), and the public node does not list a program's
   * accounts: the search reads the wallet's transactions one by one (the node gives one per request), takes the
   * accounts of those that called Meteora and keeps the ones whose head says "position of this wallet". Where it
   * stands is saved: the next search reads only what is new, and goes on with what is left (`METEORA_SEARCH_PER_RUN`
   * at a time).
   */
  private async discoverMeteora(known: Set<string>): Promise<FoundSolanaPosition[]> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    let state: MeteoraSearchState = { address: owner, pending: [] };
    try {
      const saved = JSON.parse(this.hooks.storage.get(METEORA_SEARCH_KEY) ?? 'null') as MeteoraSearchState | null;
      if (saved && saved.address === owner && Array.isArray(saved.pending)) {
        const strings = (list: unknown) => (Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string') : []);
        const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
        state = { address: owner, newest: text(saved.newest), older: text(saved.older), olderUntil: text(saved.olderUntil), pending: strings(saved.pending), found: strings(saved.found) };
      }
    } catch {
      // unreadable: from the start
    }
    const keep = () => this.hooks.storage.set(METEORA_SEARCH_KEY, JSON.stringify(state));
    const landed = (page: { signature: string; failed?: boolean }[]) => page.filter((entry) => !entry.failed).map((entry) => entry.signature);
    const fresh = await rpc.signatures(owner, { until: state.newest, limit: METEORA_SIGNATURE_PAGE });
    if (fresh.length) {
      // a full page: there is more behind it (the wallet's older history at the first search, or a gap of more than a
      // page since the last one); it follows page by page once the newer ones are read (before 1.53.0 only the newest
      // 1.000 transactions were ever read)
      if (fresh.length >= METEORA_SIGNATURE_PAGE && state.older === undefined) {
        state.older = fresh[fresh.length - 1]!.signature;
        state.olderUntil = state.newest;
      }
      state.newest = fresh[0]!.signature;
      const pending = new Set(state.pending);
      state.pending = [...landed(fresh).filter((signature) => !pending.has(signature)), ...state.pending].slice(0, METEORA_SEARCH_MAX_PENDING);
      keep();
    }
    if (state.older !== undefined && state.pending.length < METEORA_SEARCH_PER_RUN) {
      try {
        const page = await rpc.signatures(owner, { before: state.older, until: state.olderUntil, limit: METEORA_SIGNATURE_PAGE });
        if (page.length >= METEORA_SIGNATURE_PAGE) state.older = page[page.length - 1]!.signature;
        else state.older = state.olderUntil = undefined;
        const pending = new Set(state.pending);
        state.pending = [...state.pending, ...landed(page).filter((signature) => !pending.has(signature))].slice(0, METEORA_SEARCH_MAX_PENDING);
        keep();
      } catch {
        // a limit of the node or no answer: the older page waits for the next search
      }
    }
    const skip = new Set([owner, METEORA_DLMM_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, COMPUTE_BUDGET_PROGRAM, MEMO_PROGRAM, ...known]);
    const candidates = new Set<string>((state.found ?? []).filter((address) => !known.has(address)));
    for (let read = 0; state.pending.length && read < METEORA_SEARCH_PER_RUN; read++) {
      let keys: string[] | undefined;
      try {
        keys = await rpc.transactionAccounts(state.pending[0]!);
      } catch (error) {
        // a limit of the node or no answer: the rest waits for the next search
        if (!(error instanceof SolanaRpcError) && SEARCH_LATER.test(String((error as Error)?.message))) {
          if (!read && !candidates.size) throw error;
          break;
        }
        // anything else about this one transaction (a format the node will not give): it is skipped
      }
      state.pending.shift();
      if (keys?.includes(METEORA_DLMM_PROGRAM)) for (const key of keys) if (!skip.has(key) && !key.startsWith('Sysvar')) candidates.add(key);
      if (read % 20 === 19) keep();
      if (state.pending.length) await sleep(METEORA_SEARCH_GAP_MS);
    }
    keep();
    if (!candidates.size) {
      state.found = undefined;
      keep();
      return [];
    }
    const addresses = [...candidates];
    const heads = await rpc.accountHeads(addresses, POSITION_HEAD_BYTES);
    const found: FoundSolanaPosition[] = [];
    heads.forEach((account, i) => {
      if (account?.owner !== METEORA_DLMM_PROGRAM) return;
      const head = positionHead(account.data);
      if (head?.owner === owner) found.push({ dex: 'meteora', mint: addresses[i]!, pool: head.pair });
    });
    state.found = found.length ? found.map((entry) => entry.mint).slice(0, 50) : undefined;
    keep();
    return found;
  }

  /** A position from its address or the address of its NFT. */
  async locate(text: string): Promise<FoundSolanaPosition> {
    const { rpc } = this.need();
    const address = text.trim();
    if (!isSolanaAddress(address)) throw new SolanaPositionError('Das ist keine Solana-Adresse.');
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Unter dieser Adresse gibt es nichts.');
    if (account.owner === WHIRLPOOL_PROGRAM || account.owner === RAYDIUM_CLMM_PROGRAM) {
      const dex: ClmmDex = account.owner === WHIRLPOOL_PROGRAM ? 'orca' : 'raydium';
      try {
        const position = dex === 'orca' ? parseOrcaPosition(address, account.data) : parseRaydiumPosition(address, account.data);
        return { dex, mint: position.mint, pool: position.pool };
      } catch {
        throw new SolanaPositionError(`Das ist ein Konto von ${DEX_NAMES[dex]}, aber keine Position (ein Pool?). Gesucht ist die Adresse der Position oder ihres NFTs.`);
      }
    }
    if (account.owner === METEORA_DLMM_PROGRAM) {
      try {
        const position = parseDlmmPosition(address, account.data);
        return { dex: 'meteora', mint: address, pool: position.pair };
      } catch {
        throw new SolanaPositionError('Das ist ein Konto von Meteora, aber keine Position (ein Pool?). Gesucht ist die Adresse der Position.');
      }
    }
    if (isTokenProgram(account.owner)) {
      const addresses = [orcaPositionAddress(address), raydiumPositionAddress(address)];
      const [orca, raydium] = await rpc.accounts(addresses);
      if (orca?.owner === WHIRLPOOL_PROGRAM) return { dex: 'orca', mint: address, pool: parseOrcaPosition(addresses[0]!, orca.data).pool };
      if (raydium?.owner === RAYDIUM_CLMM_PROGRAM) return { dex: 'raydium', mint: address, pool: parseRaydiumPosition(addresses[1]!, raydium.data).pool };
    }
    throw new SolanaPositionError('Keine Position von Orca, Raydium oder Meteora (die App kennt Whirlpools, Raydium CLMM und Meteora DLMM).');
  }

  /** Adds a found position in "Nur beobachten"; checks that the wallet holds its NFT. */
  async add(found: FoundSolanaPosition): Promise<SolanaSlot> {
    if (this.slots.some((slot) => slot.mint === found.mint)) throw new SolanaPositionError('Die Position ist schon in der App.');
    const slot: SolanaSlot = {
      id: `sol-${found.dex}-${found.mint.slice(0, 10)}`,
      dex: found.dex,
      pool: found.pool,
      mint: found.mint,
      nftAccount: found.nftAccount,
      mode: 'beobachten',
      rangePercent: DEFAULT_RANGE_PERCENT,
      compoundHours: DEFAULT_COMPOUND_HOURS,
      addedAt: this.now(),
      history: [],
    };
    const view = await this.read(slot);
    if (view.notOwned) {
      throw new SolanaPositionError(found.dex === 'meteora' ? 'Diese Position gehört nicht der Solana-Wallet der App.' : 'Das NFT dieser Position liegt nicht in der Solana-Wallet der App.');
    }
    if (view.position?.dex === 'meteora') {
      // half the width in bins, as percent of the price
      const side = Math.floor((view.position.tickUpper - view.position.tickLower - 1) / 2);
      slot.rangePercent = Math.max(0.1, Math.round(percentOfBins(Math.max(side, 1), (view.pool as MeteoraPool).pair.binStep) * 10) / 10);
    } else if (view.position && view.lower !== undefined && view.upper !== undefined) {
      // the range of the position as it is, for the next rebalance
      slot.rangePercent = Math.max(0.1, Math.round(widthPercent(view.position.tickLower, view.position.tickUpper) * 10) / 10);
    }
    this.note(slot, 'In die App übernommen (Nur beobachten).');
    this.slots.push(slot);
    this.save();
    if (this.removedMints.includes(slot.mint)) {
      // added again by hand: the search may find it from now on
      this.removedMints = this.removedMints.filter((mint) => mint !== slot.mint);
      this.hooks.storage.set(SOLANA_REMOVED_KEY, JSON.stringify(this.removedMints));
    }
    this.hooks.log('info', `Solana-Position übernommen: ${this.label(slot)}.`, this.label(slot));
    this.bump();
    return slot;
  }

  /** Takes the position out of the app; `byHand`: the search for the wallet's positions does not bring it back. */
  remove(id: string, byHand = false): void {
    const slot = this.slots.find((entry) => entry.id === id);
    if (byHand && slot) {
      this.removedMints = [slot.mint, ...this.removedMints.filter((mint) => mint !== slot.mint)].slice(0, MAX_REMOVED);
      this.hooks.storage.set(SOLANA_REMOVED_KEY, JSON.stringify(this.removedMints));
    }
    this.slots = this.slots.filter((slot) => slot.id !== id);
    this.views.delete(id);
    this.save();
    this.bump();
  }

  update(id: string, change: Partial<Pick<SolanaSlot, 'mode' | 'rangePercent' | 'compoundHours'>>): void {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot) return;
    Object.assign(slot, change);
    if (change.mode === 'automatisch') {
      slot.failures = 0;
      slot.retryAt = undefined;
    }
    this.save();
    this.bump();
  }

  /** The Meteora pairs Jupiter's quote over Meteora DLMM alone routes through (account addresses). */
  private async jupiterMeteoraKeys(mintA: string, mintB: string, get?: (url: string) => Promise<unknown>): Promise<string[]> {
    const ask = get ?? this.apiGet();
    const quote = (await ask(
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${mintA}&outputMint=${mintB}&amount=1000000&dexes=Meteora+DLMM&onlyDirectRoutes=true&slippageBps=100`,
    )) as { routePlan?: { swapInfo?: { ammKey?: unknown } }[] };
    return [...new Set((quote.routePlan ?? []).map((step) => step.swapInfo?.ammKey).filter((key): key is string => typeof key === 'string' && isSolanaAddress(key)))];
  }

  /** GET of a JSON API through the app (Raydium, Orca, Jupiter). */
  private apiGet(): (url: string) => Promise<unknown> {
    const requester = this.hooks.requester;
    if (!requester) throw new SolanaPositionError('Diese App-Version kann keine Pools abfragen. Bitte die App aktualisieren.');
    return async (url: string) => {
      const response = await requester({ method: 'GET', url }, 20_000);
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(response.body) as unknown;
    };
  }

  /** Pools of a token on Raydium and Orca (both APIs at once), the largest first. */
  async poolsFor(mint: string): Promise<SolanaPoolOffer[]> {
    const requester = this.hooks.requester;
    if (!requester) throw new SolanaPositionError('Diese App-Version kann keine Pools abfragen. Bitte die App aktualisieren.');
    const get = async (url: string) => {
      const response = await requester({ method: 'GET', url }, 20_000);
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(response.body) as unknown;
    };
    const [raydium, orca] = await Promise.allSettled([
      get(`https://api-v3.raydium.io/pools/info/mint?mint1=${mint}&poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=10&page=1`).then(parseRaydiumPools),
      get(`https://api.orca.so/v2/solana/pools?token=${mint}&sortBy=tvl&sortDirection=desc&size=10`).then(parseOrcaPools),
    ]);
    const pools = [...(raydium.status === 'fulfilled' ? raydium.value : []), ...(orca.status === 'fulfilled' ? orca.value : [])];
    if (!pools.length && raydium.status === 'rejected' && orca.status === 'rejected') {
      throw new SolanaPositionError('Weder Raydium noch Orca antworten gerade.');
    }
    return pools.filter((pool) => pool.tvlUsd >= 1_000).sort((a, b) => b.tvlUsd - a.tvlUsd);
  }

  /**
   * Pools of a pair on one DEX (or both), the one most like `like` first: the same fee tier, then the closest TVL
   * (DefiLlama names Raydium's fee but not Orca's, and no pool address).
   */
  async poolsForPair(mintA: string, mintB: string, dex?: SolanaDex, like?: { feeRate?: number; tvlUsd?: number }): Promise<SolanaPoolOffer[]> {
    const requester = this.hooks.requester;
    if (!requester) throw new SolanaPositionError('Diese App-Version kann keine Pools abfragen. Bitte die App aktualisieren.');
    const get = async (url: string) => {
      const response = await requester({ method: 'GET', url }, 20_000);
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      return JSON.parse(response.body) as unknown;
    };
    const asks: Promise<SolanaPoolOffer[]>[] = [];
    if (dex === undefined || dex === 'raydium') {
      asks.push(
        get(`https://api-v3.raydium.io/pools/info/mint?mint1=${mintA}&mint2=${mintB}&poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=20&page=1`).then(parseRaydiumPools),
      );
    }
    if (dex === undefined || dex === 'orca') {
      asks.push(get(`https://api.orca.so/v2/solana/pools?tokensBothOf=${mintA},${mintB}&sortBy=tvl&sortDirection=desc&size=20`).then(parseOrcaPools));
    }
    if (dex === 'meteora') asks.push(this.meteoraOffers(get, mintA, mintB));
    const answers = await Promise.allSettled(asks);
    if (answers.every((answer) => answer.status === 'rejected')) {
      throw new SolanaPositionError(dex ? `${DEX_NAMES[dex]} antwortet gerade nicht.` : 'Weder Raydium noch Orca antworten gerade.');
    }
    const pair = new Set([mintA, mintB]);
    const pools = answers
      .flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []))
      .filter((pool) => pair.has(pool.mintA) && pair.has(pool.mintB) && pool.mintA !== pool.mintB && pool.tvlUsd >= 1_000);
    const distance = (pool: SolanaPoolOffer) =>
      (like?.feeRate !== undefined && pool.feeRate !== like.feeRate ? 1e6 : 0) +
      (like?.tvlUsd ? Math.abs(Math.log((pool.tvlUsd + 1) / (like.tvlUsd + 1))) : 0);
    return pools.sort((a, b) => (like ? distance(a) - distance(b) : 0) || b.tvlUsd - a.tvlUsd);
  }

  /**
   * Meteora's pairs of two tokens. Meteora's own API is gone (dlmm-api.meteora.ag answers 404): Jupiter's quote over
   * Meteora DLMM alone names the pair it routes through, its account on the chain gives fee, reserves and tokens.
   */
  private async meteoraOffers(get: (url: string) => Promise<unknown>, mintA: string, mintB: string): Promise<SolanaPoolOffer[]> {
    const keys = await this.jupiterMeteoraKeys(mintA, mintB, get);
    if (!keys.length) return [];
    const { rpc, tokens } = this.reader();
    const accounts = await rpc.accounts(keys);
    const pairs = keys.flatMap((key, i) => (accounts[i]?.owner === METEORA_DLMM_PROGRAM ? [parseDlmmPair(key, accounts[i]!.data)] : []));
    if (!pairs.length) return [];
    const mintList = [...new Set(pairs.flatMap((pair) => [pair.mintX, pair.mintY]))];
    const [reserves, mints, infos] = await Promise.all([
      rpc.accounts(pairs.flatMap((pair) => [pair.reserveX, pair.reserveY])),
      this.mintInfos(rpc, mintList),
      (tokens?.info(mintList) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    return pairs.map((pair, i) => {
      const amount = (account: RawAccount | undefined) => (account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n);
      const usd = (mint: string, raw: bigint) => {
        const price = infos.get(mint)?.usdPrice;
        const known = mints.get(mint);
        return price === undefined || !known ? 0 : Number(formatUnits(raw, known.decimals)) * (known.uiMultiplier ?? 1) * price;
      };
      const symbol = (mint: string) => (mint === WSOL_MINT ? 'SOL' : (infos.get(mint)?.symbol ?? mint.slice(0, 4)));
      return {
        dex: 'meteora' as const,
        address: pair.address,
        mintA: pair.mintX,
        mintB: pair.mintY,
        symbolA: symbol(pair.mintX),
        symbolB: symbol(pair.mintY),
        // the base fee (the pair adds a part that grows with the volatility)
        feeRate: Number(baseFeeRate(pair)) / 1000,
        tvlUsd: usd(pair.mintX, amount(reserves[2 * i])) + usd(pair.mintY, amount(reserves[2 * i + 1])),
        logoA: infos.get(pair.mintX)?.logoUrl,
        logoB: infos.get(pair.mintY)?.logoUrl,
      };
    });
  }

  /**
   * The finder's pool on Orca, Raydium or Meteora with the liquidity at its price, for the APR by range (no wallet
   * needed). DefiLlama names no pool address: Raydium's pool comes by its fee and Orca's by its TVL from their APIs,
   * Meteora's pair by its bin step and base fee from the addresses the program gives such pairs.
   */
  async poolDepth(dex: SolanaDex, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<PoolDepth | BinDepth> {
    const { rpc, tokens } = this.reader();
    if (dex === 'meteora') return this.meteoraDepth(rpc, tokens, mintA, mintB, hint);
    const offer = (await this.poolsForPair(mintA, mintB, dex, hint))[0];
    if (!offer) throw new SolanaPositionError(`Den Pool gibt es bei ${DEX_NAMES[dex]} nicht (mehr).`);
    if (hint.feeRate !== undefined && offer.feeRate !== hint.feeRate) throw new SolanaPositionError(`Kein Pool dieser Gebühr bei ${DEX_NAMES[dex]}.`);
    if (hint.tvlUsd && offer.tvlUsd > 0 && Math.abs(Math.log(offer.tvlUsd / hint.tvlUsd)) > Math.log(DEPTH_TVL_FACTOR)) {
      throw new SolanaPositionError(`Kein Pool mit ähnlichem TVL bei ${DEX_NAMES[dex]}.`);
    }
    const pool = await this.readClmmPool(rpc, dex, offer.address);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const usd = await this.rawUsd(tokens, mints, [pool.mintA, pool.mintB]);
    if (!usd.size) {
      // no price from Jupiter, no stablecoin: the TVL of the pool's API over what its vaults hold at the pool's price
      const priceAB = priceOfSqrt(pool.sqrtPrice, mints.get(pool.mintA)!.decimals, mints.get(pool.mintB)!.decimals);
      const usdB = await this.usdFromTvl(rpc, offer.tvlUsd, [pool.vaultA, pool.vaultB], mints.get(pool.mintA)!.decimals, mints.get(pool.mintB)!.decimals, priceAB);
      if (usdB !== undefined) usd.set(pool.mintB, usdB);
    }
    return {
      tick: pool.tickCurrent,
      // Q64.64 as Q64.96: the ticks are Uniswap's (1.0001^tick)
      sqrtPriceX96: pool.sqrtPrice << 32n,
      tickSpacing: pool.tickSpacing,
      liquidity: pool.liquidity,
      decimals0: mints.get(pool.mintA)!.decimals,
      decimals1: mints.get(pool.mintB)!.decimals,
      usd0: usd.get(pool.mintA),
      usd1: usd.get(pool.mintB),
    };
  }

  /** Dollars per whole raw token (Jupiter's price is per shown token: scaled ones are worth their factor more). */
  private async rawUsd(tokens: SolanaTokens | undefined, mints: Map<string, MintInfo>, list: string[]): Promise<Map<string, number>> {
    const infos = await (tokens?.info(list) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>());
    const out = new Map<string, number>();
    for (const mint of list) {
      const price = infos.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      if (price !== undefined && price > 0) out.set(mint, price * (mints.get(mint)?.uiMultiplier ?? 1));
    }
    return out;
  }

  /**
   * Dollars per whole token B of a pool from its TVL: what the vaults hold, A at the pool's price (whole B per whole
   * A), makes up the TVL.
   */
  private async usdFromTvl(rpc: SolanaRpc, tvlUsd: number | undefined, vaults: [string, string], decimalsA: number, decimalsB: number, priceAB: number): Promise<number | undefined> {
    if (!tvlUsd || !(tvlUsd > 0) || !(priceAB > 0)) return undefined;
    const accounts = await rpc.accounts(vaults);
    const held = accounts.map((account) => (account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n));
    const inB = (Number(held[0]) / 10 ** decimalsA) * priceAB + Number(held[1]) / 10 ** decimalsB;
    return inB > 0 ? tvlUsd / inB : undefined;
  }

  /**
   * Asks Jupiter once for the prices of the Solana pools the finder shows (it allows only a few calls in a row);
   * the APR by range then finds them kept.
   */
  warmPrices(mints: string[], done?: () => void): void {
    const tokens = this.wallet?.tokens ?? this.hooks.tokens;
    const fresh = mints.filter((mint) => !this.warmed.has(mint));
    if (!tokens || !fresh.length || this.now() - this.warmedAt < WARM_PRICES_MS) return;
    this.warmedAt = this.now();
    for (const mint of mints) this.warmed.add(mint);
    void tokens.info(mints).then(() => done?.(), () => undefined);
  }

  /** Jupiter's logo of a mint, if it is known already (warmPrices asks for the mints of the finder). */
  logoOf(mint: string): string | undefined {
    return (this.wallet?.tokens ?? this.hooks.tokens)?.known(mint)?.logoUrl;
  }

  /** Meteora's preset parameters (v2), from the store if not older than a week. */
  private async meteoraPresets(rpc: SolanaRpc, fresh = false): Promise<{ at: number; list: DlmmPreset[] }> {
    if (!fresh) {
      try {
        const kept = JSON.parse(this.hooks.storage.get(PRESETS_KEY) ?? 'null') as { at?: number; list?: number[][] } | null;
        if (kept && typeof kept.at === 'number' && Array.isArray(kept.list) && this.now() - kept.at < PRESETS_MAX_AGE_MS) {
          const list = kept.list
            .filter((entry) => Array.isArray(entry) && entry.length === 4 && entry.every((value) => Number.isInteger(value)))
            .map(([index, binStep, baseFactor, baseFeePowerFactor]) => ({ index: index!, binStep: binStep!, baseFactor: baseFactor!, baseFeePowerFactor: baseFeePowerFactor! }));
          if (list.length) return { at: kept.at, list };
        }
      } catch {
        // read again
      }
    }
    this.presetsLoading ??= (async () => {
      const list: DlmmPreset[] = [];
      for (let page = 0; page < PRESET_PAGES; page++) {
        const indexes = Array.from({ length: PRESET_PAGE }, (_, i) => page * PRESET_PAGE + i);
        const accounts = await rpc.accounts(indexes.map(meteoraPresetAddress));
        let found = 0;
        accounts.forEach((account, i) => {
          const preset = account?.owner === METEORA_DLMM_PROGRAM ? parseDlmmPreset(account.data) : undefined;
          if (preset && preset.index === indexes[i]) {
            list.push(preset);
            found++;
          }
        });
        if (!found) break;
      }
      if (!list.length) throw new SolanaPositionError('Die Voreinstellungen von Meteora sind gerade nicht lesbar.');
      this.hooks.storage.set(PRESETS_KEY, JSON.stringify({ at: this.now(), list: list.map((p) => [p.index, p.binStep, p.baseFactor, p.baseFeePowerFactor]) }));
      return list;
    })().finally(() => {
      this.presetsLoading = undefined;
    });
    return { at: this.now(), list: await this.presetsLoading };
  }

  /** The Meteora pairs of two mints with a bin step (and base fee in billionths, if known) that are switched on. */
  private async meteoraPairsOf(rpc: SolanaRpc, mintA: string, mintB: string, binStep: number, baseFee: bigint | undefined, presets: DlmmPreset[]): Promise<DlmmPair[]> {
    const ofStep = presets.filter((preset) => preset.binStep === binStep);
    const ofFee = baseFee === undefined ? [] : ofStep.filter((preset) => presetBaseFee(preset) === baseFee);
    const factor = baseFee !== undefined && baseFee % BigInt(binStep * 10) === 0n ? [Number(baseFee / BigInt(binStep * 10))] : [];
    return this.meteoraPairsAt(rpc, meteoraPairCandidates(mintA, mintB, binStep, ofFee.length ? ofFee : ofStep, factor), mintA, mintB, binStep, baseFee);
  }

  /** The switched-on Meteora pairs of two mints and a bin step among `candidates` (the same base fee first). */
  private async meteoraPairsAt(rpc: SolanaRpc, candidates: string[], mintA: string, mintB: string, binStep: number, baseFee: bigint | undefined): Promise<DlmmPair[]> {
    if (!candidates.length) return [];
    const accounts = await rpc.accounts(candidates);
    const mints = new Set([mintA, mintB]);
    const pairs = candidates.flatMap((address, i) => {
      const account = accounts[i];
      if (account?.owner !== METEORA_DLMM_PROGRAM) return [];
      try {
        const pair = parseDlmmPair(address, account.data);
        return pair.binStep === binStep && pair.status === 0 && mints.has(pair.mintX) && mints.has(pair.mintY) && pair.mintX !== pair.mintY ? [pair] : [];
      } catch {
        return [];
      }
    });
    const sameFee = baseFee === undefined ? [] : pairs.filter((pair) => baseFeeRate(pair) === baseFee);
    return sameFee.length ? sameFee : pairs;
  }

  /** A Meteora pair's bin step and the dollars of one bin's liquidity at the price (median around the active bin). */
  private async meteoraDepth(rpc: SolanaRpc, tokens: SolanaTokens | undefined, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<BinDepth> {
    const binStep = hint.binStep;
    if (!binStep) throw new SolanaPositionError('Der Bin-Schritt des Pools ist unbekannt.');
    const baseFee = hint.feeRate !== undefined ? BigInt(hint.feeRate) * 1000n : undefined;
    let presets = await this.meteoraPresets(rpc);
    let pairs = await this.meteoraPairsOf(rpc, mintA, mintB, binStep, baseFee, presets.list);
    if (!pairs.length && this.now() - presets.at > PRESETS_RETRY_MS) {
      presets = await this.meteoraPresets(rpc, true);
      pairs = await this.meteoraPairsOf(rpc, mintA, mintB, binStep, baseFee, presets.list);
    }
    if (!pairs.length) {
      // pairs of a creator's own key (MELANIA/USDC): the one Jupiter routes through, if it has the bin step and fee
      const keys = await this.jupiterMeteoraKeys(mintA, mintB).catch(() => [] as string[]);
      pairs = await this.meteoraPairsAt(rpc, keys, mintA, mintB, binStep, baseFee);
    }
    if (!pairs.length) throw new SolanaPositionError('Das Meteora-Paar ist nicht zu finden.');
    const mints = await this.mintInfos(rpc, [mintA, mintB]);
    const usd = await this.rawUsd(tokens, mints, [mintA, mintB]);
    let pair = pairs[0]!;
    if (pairs.length > 1 && hint.tvlUsd) {
      // more than one pair of the bin step and fee: the one with DefiLlama's TVL
      const reserves = await rpc.accounts(pairs.flatMap((one) => [one.reserveX, one.reserveY]));
      const worth = (mint: string, account: RawAccount | undefined) => {
        const raw = account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
        return (Number(raw) / 10 ** mints.get(mint)!.decimals) * (usd.get(mint) ?? 0);
      };
      const tvl = pairs.map((one, i) => worth(one.mintX, reserves[2 * i]) + worth(one.mintY, reserves[2 * i + 1]));
      const distance = (i: number) => Math.abs(Math.log((tvl[i]! + 1) / (hint.tvlUsd! + 1)));
      pair = pairs[pairs.map((_, i) => i).sort((a, b) => distance(a) - distance(b))[0]!]!;
    }
    const ids = Array.from({ length: 2 * DEPTH_BINS_EACH_SIDE + 1 }, (_, i) => pair.activeId - DEPTH_BINS_EACH_SIDE + i);
    const arrayIndexes = [...new Set(ids.map(binArrayIndex))];
    const arrays = await rpc.accounts(arrayIndexes.map((index) => meteoraBinArrayAddress(pair.address, index)));
    const bins = new Map<number, DlmmBin>();
    const limitOrders = supportsLimitOrders(pair);
    arrays.forEach((account, i) => {
      if (account?.owner !== METEORA_DLMM_PROGRAM) return;
      for (const bin of parseDlmmBinArray(meteoraBinArrayAddress(pair.address, arrayIndexes[i]!), account.data, limitOrders).bins) bins.set(bin.id, bin);
    });
    const liquidity = ids.map((id) => (bins.has(id) ? binLiquidity(bins.get(id)!) : 0n)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = liquidity[Math.floor(liquidity.length / 2)]!;
    const decimalsX = mints.get(pair.mintX)!.decimals;
    const decimalsY = mints.get(pair.mintY)!.decimals;
    // whole Y per whole X at the active bin
    const price = binPrice(pair.activeId, binStep) * 10 ** (decimalsX - decimalsY);
    const usdX = usd.get(pair.mintX);
    const usdY =
      usd.get(pair.mintY) ??
      (usdX !== undefined && price > 0 ? usdX / price : await this.usdFromTvl(rpc, hint.tvlUsd, [pair.reserveX, pair.reserveY], decimalsX, decimalsY, price));
    if (usdY === undefined || !(usdY > 0)) throw new SolanaPositionError('Für die Token des Paars gibt es keinen Dollarkurs.');
    return { binStep, binUsd: (Number(median) / 10 ** decimalsY) * usdY };
  }

  // ---------------------------------------------------------------- transactions

  /** Balances of the pool's tokens in the wallet; SOL counts the wallet's lamports and its wrapped SOL. */
  private async snapshot(pool: SolanaPool, programA: string, programB: string): Promise<{ a: bigint; b: bigint; sol: bigint }> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const wsol = associatedTokenAddress(owner, WSOL_MINT, TOKEN_PROGRAM);
    const [native, accA, accB, wrapped] = await rpc.accounts([owner, associatedTokenAddress(owner, pool.mintA, programA), associatedTokenAddress(owner, pool.mintB, programB), wsol]);
    const sol = (native?.lamports ?? 0n) + (wrapped?.lamports ?? 0n);
    const amount = (mint: string, account: RawAccount | undefined) =>
      mint === WSOL_MINT ? sol : account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
    return { a: amount(pool.mintA, accA), b: amount(pool.mintB, accB), sol };
  }

  /**
   * The wallet's balances for a step. Right after a transaction a node may still show the balances before it: while a
   * token (not SOL) shows less than the budget, the balances are read again after a short pause (up to three times).
   */
  private async held(pool: SolanaPool, programA: string, programB: string, job: SolanaJob): Promise<{ a: bigint; b: bigint; sol: bigint }> {
    let held = await this.snapshot(pool, programA, programB);
    const short = () => (pool.mintA !== WSOL_MINT && held.a < big(job.budgetA)) || (pool.mintB !== WSOL_MINT && held.b < big(job.budgetB));
    for (let look = 0; look < 3 && job.progressed && short(); look++) {
      await sleep((this.hooks.quickRetryMs ?? QUICK_RETRY_MS)[0] ?? 0);
      held = await this.snapshot(pool, programA, programB);
    }
    return held;
  }

  /**
   * What a deposit or swap may use: the budget, but never more than the wallet holds (and SOL keeps its reserve and
   * the rent of tick arrays the range still needs).
   */
  private available(pool: SolanaPool, held: { a: bigint; b: bigint }, budgetA: bigint, budgetB: bigint, rent = 0n): { a: bigint; b: bigint } {
    const room = (mint: string, amount: bigint) => (mint === WSOL_MINT ? positive(amount - SOL_RESERVE - rent) : amount);
    return { a: min(budgetA, room(pool.mintA, held.a)), b: min(budgetB, room(pool.mintB, held.b)) };
  }

  /**
   * Builds, simulates, checks and sends one of the bot's own transactions. `spend` is the most of each token it may
   * take from the wallet (SOL: lamports on top of fees and rents). Returns what the simulation showed it does to the
   * wallet's tokens A and B (raw: + in, − out; SOL with fees and rents). With a job, the transaction and these changes
   * are saved before it goes out: after a restart the job knows what it waits for and what it brought.
   */
  private async send(
    instructions: Instruction[],
    spend: Map<string, bigint>,
    progress: (text: string) => void,
    options: { pool: SolanaPool; watch: string[]; job?: SolanaJob; mark?: string; signer?: SolanaKeypair; rent?: bigint },
  ): Promise<{ signature: string; changeA: bigint; changeB: bigint }> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const { blockhash, lastValidBlockHeight } = await rpc.latestBlockhash();
    const messageBytes = compileLegacyMessage(owner, instructions, blockhash);
    const unsigned = unsignedTransaction(messageBytes);
    if (unsigned.length > MAX_TRANSACTION_BYTES) throw new SolanaPositionError('Die Transaktion wäre zu groß für Solana.');
    const message = parseMessage(messageBytes);
    const signers = new Set([owner, ...(options.signer ? [options.signer.address] : [])]);
    if (message.staticKeys[0] !== owner || message.staticKeys.slice(0, message.numRequiredSignatures).some((key) => !signers.has(key))) {
      throw new SolanaPositionError('Die Transaktion bräuchte eine fremde Unterschrift.');
    }
    const allowed = new Set([WHIRLPOOL_PROGRAM, RAYDIUM_CLMM_PROGRAM, METEORA_DLMM_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, MEMO_PROGRAM]);
    if (instructionPrograms(message).some((program) => !allowed.has(program))) throw new SolanaPositionError('Die Transaktion ruft ein unbekanntes Programm auf.');
    const watched = await wallet.watchList(message, options.watch);
    const before = await rpc.accounts(watched);
    progress('Simuliere die Transaktion …');
    const simulation = await rpc.simulate(unsigned, watched);
    if (simulation.err) throw new SolanaPositionError(`Die Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
    const changes = checkOwnSimulation(owner, watched, before, simulation.accounts, spend, MAX_SOL_COST + (options.rent ?? 0n) + messageFee(message));
    const changeOf = (mint: string) => (mint === WSOL_MINT ? changes.sol : (changes.tokens.get(mint) ?? 0n));
    const changeA = changeOf(options.pool.mintA);
    const changeB = changeOf(options.pool.mintB);
    const gained: Record<string, string> = {};
    for (const [mint, change] of changes.tokens) {
      if (change > 0n && mint !== options.pool.mintA && mint !== options.pool.mintB) gained[mint] = change.toString();
    }
    let transaction = parseTransaction(unsigned);
    if (options.signer) transaction = addSignature(transaction, options.signer);
    const signed = wallet.sign(transaction);
    const signature = transactionId(signed);
    if (options.job) {
      options.job.out = {
        signature,
        lastValid: lastValidBlockHeight,
        changeA: changeA.toString(),
        changeB: changeB.toString(),
        mark: options.mark,
        ...(Object.keys(gained).length ? { gained } : {}),
        at: this.now(),
      };
      this.save();
    }
    progress('Sende …');
    try {
      await sendAndConfirm(rpc, signed, lastValidBlockHeight, progress);
    } catch (error) {
      // refused or failed on the chain: nothing happened, the step starts again. Expired: the chain decides next round
      // (a lagging node may have missed it).
      if (options.job && !(error instanceof SolanaSendError && error.expired)) dropOut(options.job);
      this.save();
      throw error;
    }
    return { signature, changeA, changeB };
  }

  /** Rent of the tick arrays of a range that do not exist yet (the deposit creates them). */
  private async tickArrayRent(pool: ClmmPool, tickLower: number, tickUpper: number): Promise<bigint> {
    const per = pool.dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY;
    const starts = [...new Set([tickLower, tickUpper].map((tick) => tickArrayStart(tick, pool.tickSpacing, per)))];
    const addresses = starts.map((start) => (pool.dex === 'orca' ? orcaTickArrayAddress(pool.address, start) : raydiumTickArrayAddress(pool.address, start)));
    const accounts = await this.need().rpc.accounts(addresses);
    const missing = BigInt(accounts.filter((account) => !account).length);
    if (missing === 0n) return 0n;
    return missing * (await this.need().rpc.rentExempt(pool.dex === 'raydium' ? RAYDIUM_TICK_ARRAY_BYTES : ORCA_TICK_ARRAY_BYTES));
  }

  /** Token accounts the checks of a transaction look at: the pool's tokens, wrapped SOL and the rewards. */
  private watch(keys: { owner: string; pool: SolanaPool; programA: string; programB: string; rewardPrograms?: Map<string, string> }): string[] {
    const { owner, pool } = keys;
    return [
      associatedTokenAddress(owner, pool.mintA, keys.programA),
      associatedTokenAddress(owner, pool.mintB, keys.programB),
      associatedTokenAddress(owner, WSOL_MINT, TOKEN_PROGRAM),
      ...pool.rewards.map((reward) => associatedTokenAddress(owner, reward.mint, keys.rewardPrograms?.get(reward.mint) ?? TOKEN_PROGRAM)),
    ];
  }

  // ---------------------------------------------------------------- actions of the user

  /** Collects fees and rewards of a position into the wallet. */
  collect(id: string, progress: (text: string) => void): Promise<string> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (slot.job) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
      const { signature } = await this.unsent(async () => {
        const view = await this.read(slot);
        const blocked = poolBlocked(view.pool, ['collectFee', 'collectReward']);
        if (blocked) throw new SolanaPositionError(blocked);
        if (view.meteora || slot.dex === 'meteora') {
          const keys = this.meteoraKeysOf(view);
          return this.send(meteoraCollectPlan(keys), new Map(), progress, { pool: view.pool, watch: this.meteoraWatch(view.pool, keys) });
        }
        const keys = this.keysOf(view);
        return this.send(collectPlan(keys), new Map(), progress, { pool: keys.pool, watch: this.watch(keys) });
      });
      this.note(slot, 'Gebühren und Rewards abgeholt.', signature);
      this.save();
      this.hooks.log('info', `Gebühren und Rewards abgeholt: ${this.label(slot)}.`, this.label(slot));
      await this.read(slot).catch(() => undefined);
      this.bump();
      return signature;
    });
  }

  /**
   * Takes `shareBps` (1…10000) of the liquidity out with all fees and rewards; 100 % also closes the position (its
   * rent comes back) and the app forgets it. What comes out stays in the wallet as it is.
   */
  decrease(id: string, shareBps: number, progress: (text: string) => void): Promise<string> {
    return this.exclusive(async () => {
      if (!Number.isInteger(shareBps) || shareBps <= 0 || shareBps > 10_000) throw new SolanaPositionError('Der Anteil muss zwischen 0 und 100 % liegen.');
      const slot = this.slotOf(id);
      if (slot.job) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
      const all = shareBps === 10_000;
      const { signature } = await this.unsent(async () => {
        const view = await this.read(slot);
        const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward']);
        if (blocked) throw new SolanaPositionError(blocked);
        if (slot.dex === 'meteora') {
          // Meteora takes the share of every bin; its instruction has no minimum amounts, the simulation shows them
          const keys = this.meteoraKeysOf(view);
          return this.send(meteoraWithdrawPlan(keys, shareBps, all), new Map(), progress, { pool: view.pool, watch: this.meteoraWatch(view.pool, keys) });
        }
        const keys = this.keysOf(view);
        const liquidity = all ? keys.position.liquidity : (keys.position.liquidity * BigInt(shareBps)) / 10_000n;
        if (!all && liquidity === 0n) throw new SolanaPositionError('Der Anteil ist zu klein für die Position.');
        const minimum = withdrawMinimums(keys.pool, { ...keys.position, liquidity });
        return this.send(withdrawPlan(keys, minimum.a, minimum.b, all, liquidity), new Map(), progress, { pool: keys.pool, watch: this.watch(keys) });
      });
      if (all) {
        this.hooks.log('meldung', `Solana-Position aufgelöst: ${this.label(slot)}. Alles liegt im Wallet.`, this.label(slot));
        this.remove(id);
        return signature;
      }
      const percent = (shareBps / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
      this.note(slot, `${percent} % abgezogen, mit Gebühren und Rewards; liegt im Wallet.`, signature);
      this.save();
      this.hooks.log('info', `${this.label(slot)}: ${percent} % abgezogen.`, this.label(slot));
      await this.read(slot).catch(() => undefined);
      this.bump();
      return signature;
    });
  }

  /** Takes everything out, collects and closes the position (its rent comes back); the app forgets it. */
  exit(id: string, progress: (text: string) => void): Promise<string> {
    return this.decrease(id, 10_000, progress);
  }

  /** Opens a new position with the amounts (the bot swaps into the ratio first); it starts in `mode`. */
  create(
    input: { dex: SolanaDex; pool: string; amountA: bigint; amountB: bigint; rangePercent: number; mode: SolanaPositionMode },
    progress: (text: string) => void,
  ): Promise<SolanaSlot> {
    return this.exclusive(async () => {
      const { rpc } = this.need();
      const pool = await this.readPool(rpc, input.dex, input.pool);
      const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
      for (const info of mints.values()) if (info.blocked) throw new SolanaPositionError(`Diesen Pool kann die App nicht: ${info.blocked}.`);
      const blocked = poolBlocked(pool, ['open']);
      if (blocked) throw new SolanaPositionError(blocked);
      if (input.amountA <= 0n && input.amountB <= 0n) throw new SolanaPositionError('Der Betrag muss größer als 0 sein.');
      const slot: SolanaSlot = {
        id: `sol-${input.dex}-${this.now().toString(36)}`,
        dex: input.dex,
        pool: input.pool,
        mint: '',
        mode: input.mode,
        rangePercent: input.rangePercent,
        compoundHours: DEFAULT_COMPOUND_HOURS,
        addedAt: this.now(),
        history: [],
        job: { kind: 'create', step: 'swap', startedAt: this.now(), budgetA: input.amountA.toString(), budgetB: input.amountB.toString() },
      };
      this.slots.push(slot);
      this.save();
      this.bump();
      try {
        await this.runJob(slot, progress);
      } catch (error) {
        // nothing went out: the app forgets the attempt (the money never left the wallet)
        if (slot.job && !slot.job.progressed && !slot.job.out) {
          this.slots = this.slots.filter((entry) => entry !== slot);
          this.save();
          this.bump();
        }
        throw error;
      }
      if (slot.job) throw new SolanaPositionError(slot.lastError ?? 'Das Anlegen ist noch nicht fertig; der Bot macht weiter.');
      // nothing opened (too little for any liquidity): the slot is gone again, the history says why
      if (!slot.mint) throw new SolanaPositionError(slot.history[0]?.text ?? 'Keine Position angelegt.');
      return slot;
    });
  }

  /** Puts more into the position (in its range; the bot swaps into the ratio first). */
  increase(id: string, amountA: bigint, amountB: bigint, progress: (text: string) => void): Promise<void> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (slot.job) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
      if (amountA <= 0n && amountB <= 0n) throw new SolanaPositionError('Der Betrag muss größer als 0 sein.');
      const view = await this.read(slot);
      if (slot.dex === 'meteora') this.meteoraKeysOf(view);
      else this.keysOf(view);
      const blocked = poolBlocked(view.pool, ['open']);
      if (blocked) throw new SolanaPositionError(blocked);
      slot.job = { kind: 'increase', step: 'swap', startedAt: this.now(), budgetA: amountA.toString(), budgetB: amountB.toString() };
      this.note(slot, 'Erhöhen gestartet.');
      this.save();
      try {
        await this.runJob(slot, progress);
      } catch (error) {
        // nothing went out: the position stays as it was, no pause
        if (slot.job && !slot.job.progressed && !slot.job.out) {
          slot.job = undefined;
          slot.failures = 0;
          slot.retryAt = undefined;
          slot.lastError = undefined;
          this.save();
          this.bump();
        }
        throw error;
      }
      if (slot.job) throw new SolanaPositionError(slot.lastError ?? 'Das Erhöhen ist noch nicht fertig; der Bot macht weiter.');
    });
  }

  /** Rebalances now (also in "Nur beobachten"): new range around the price. */
  rebalanceNow(id: string, progress: (text: string) => void): Promise<void> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (!slot.job) this.startJob(slot, 'rebalance');
      await this.runJob(slot, progress);
    });
  }

  /** Drops the running job (after the step that is out): what it took out stays in the wallet. */
  cancelJob(id: string): Promise<void> {
    return this.exclusive(async () => {
      const slot = this.slots.find((entry) => entry.id === id);
      const job = slot?.job;
      if (!slot || !job) return;
      slot.job = undefined;
      slot.failures = 0;
      slot.retryAt = undefined;
      slot.lastError = undefined;
      this.note(slot, 'Vorgang abgebrochen; was er abgezogen hatte, liegt im Wallet.');
      // a position being opened, or one already closed for its rebalance, is gone
      if (!slot.mint || job.closed) {
        this.slots = this.slots.filter((entry) => entry !== slot);
        this.views.delete(slot.id);
      }
      this.save();
      this.bump();
    });
  }

  /**
   * Runs an action of the user again (after a short pause, twice) when its simulation failed: right after another
   * transaction a node may show the position as it was before (nothing was sent then).
   */
  private async unsent<T>(run: () => Promise<T>): Promise<T> {
    const pauses = this.hooks.quickRetryMs ?? QUICK_RETRY_MS;
    for (let attempt = 0; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        const simulation = error instanceof SolanaPositionError && error.message.startsWith('Die Simulation scheitert');
        if (!simulation || attempt >= pauses.length) throw error;
        await sleep(pauses[attempt]!);
      }
    }
  }

  private slotOf(id: string): SolanaSlot {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot) throw new SolanaPositionError('Die Position ist nicht mehr in der App.');
    return slot;
  }

  private meteoraKeysOf(view: SolanaPositionView): MeteoraKeys {
    if (!view.position || !view.meteora) throw new SolanaPositionError('Die Position gibt es nicht mehr.');
    if (view.notOwned) throw new SolanaPositionError('Die Position gehört nicht der Solana-Wallet der App.');
    return view.meteora;
  }

  private meteoraWatch(pool: SolanaPool, keys: Pick<MeteoraKeys, 'owner' | 'programA' | 'programB'> & { rewardPrograms?: Map<string, string> }): string[] {
    return this.watch({ owner: keys.owner, pool, programA: keys.programA, programB: keys.programB, rewardPrograms: keys.rewardPrograms });
  }

  private keysOf(view: SolanaPositionView): PositionKeys {
    if (!view.position || !view.keys) throw new SolanaPositionError('Die Position gibt es nicht mehr.');
    if (view.notOwned) throw new SolanaPositionError('Das NFT der Position liegt nicht mehr in der Wallet.');
    return view.keys;
  }

  // ---------------------------------------------------------------- the bot

  /** One round of the bot (after each check of the EVM positions): jobs go on, automatic positions are looked after. */
  run(): Promise<void> {
    return this.exclusive(async () => {
      if (!this.wallet) return;
      for (const slot of [...this.slots]) {
        if (slot.retryAt && this.now() < slot.retryAt) continue;
        try {
          if (!slot.job && slot.mode === 'automatisch') this.decide(slot, await this.read(slot));
          if (slot.job) await this.runJob(slot, () => undefined);
        } catch (error) {
          this.errors.set(slot.id, error instanceof Error ? error.message : String(error));
        }
      }
      this.bump();
    });
  }

  /** Starts a rebalance or compound if the position needs one (only in "Automatisch"). */
  private decide(slot: SolanaSlot, view: SolanaPositionView): void {
    if (slot.mode !== 'automatisch' || !view.position || view.notOwned) return;
    // an empty position (everything taken out by hand) has nothing to look after
    if (view.position.liquidity === 0n) return;
    if (!view.inRange) {
      if (slot.outSince === undefined) {
        slot.outSince = this.now();
        this.save();
      }
      if (this.now() - slot.outSince < OUT_OF_RANGE_MS) return;
      const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', 'open']);
      if (blocked) {
        // Raydium switched the pool off: the position stays as it is until it is on again
        this.errors.set(slot.id, `${blocked} Der Bot wartet.`);
        return;
      }
      this.startJob(slot, 'rebalance');
      return;
    }
    if (slot.outSince !== undefined) {
      slot.outSince = undefined;
      this.save();
    }
    const due = slot.compoundHours > 0 && this.now() - (slot.lastCompoundAt ?? slot.addedAt) >= slot.compoundHours * 3_600_000;
    if (due && (view.compoundUsd ?? 0) >= MIN_COMPOUND_USD && !poolBlocked(view.pool, ['collectFee', 'collectReward', 'open'])) this.startJob(slot, 'compound');
  }

  private startJob(slot: SolanaSlot, kind: 'rebalance' | 'compound'): void {
    slot.job = { kind, step: 'withdraw', startedAt: this.now(), budgetA: slot.leftoverA ?? '0', budgetB: slot.leftoverB ?? '0' };
    slot.leftoverA = undefined;
    slot.leftoverB = undefined;
    this.note(slot, kind === 'rebalance' ? 'Rebalance gestartet: der Preis liegt außerhalb der Range.' : 'Compound gestartet.');
    this.save();
    this.hooks.log('info', `${kind === 'rebalance' ? 'Rebalance' : 'Compound'} gestartet: ${this.label(slot)}.`, this.label(slot));
  }

  /**
   * Runs the job of a slot as far as it gets. A failed step is tried again at once (twice, after a few seconds: a
   * node that did not answer, a price that moved); then the job pauses (5, 15, 30, 60 minutes).
   */
  private async runJob(slot: SolanaSlot, progress: (text: string) => void): Promise<void> {
    const quick = this.hooks.quickRetryMs ?? QUICK_RETRY_MS;
    let retried = 0;
    for (let guard = 0; slot.job && guard < 16; guard++) {
      try {
        const waiting = await this.step(slot, slot.job, progress);
        this.save();
        this.bump();
        if (waiting) return;
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        if (retried < quick.length) {
          progress(`${text} Neuer Versuch …`);
          await sleep(quick[retried]!);
          retried++;
          continue;
        }
        slot.failures = (slot.failures ?? 0) + 1;
        const minutes = RETRY_MINUTES[Math.min(slot.failures - 1, RETRY_MINUTES.length - 1)]!;
        slot.retryAt = this.now() + minutes * 60_000;
        slot.lastError = text;
        this.note(slot, `Fehler: ${text} Neuer Versuch in ${minutes} min.`, undefined, true);
        this.save();
        this.hooks.log('warnung', `${this.label(slot)}: ${text} Neuer Versuch in ${minutes} min.`, this.label(slot));
        this.bump();
        throw error;
      }
    }
    if (!slot.job) {
      slot.failures = 0;
      slot.retryAt = undefined;
      slot.lastError = undefined;
      this.save();
    }
  }

  /**
   * The transaction that is out (saved before it went out): `landed`, `again` (it failed or expired without landing)
   * or `wait` (it may still land).
   */
  private async settle(slot: SolanaSlot, job: SolanaJob, out: SolanaOutgoing): Promise<'landed' | 'again' | 'wait'> {
    const { rpc } = this.need();
    const state = await rpc.status(out.signature).catch(() => undefined);
    if (state?.confirmed && !state.err) return 'landed';
    if (state?.err) {
      dropOut(job);
      return 'again';
    }
    const height = await rpc.blockHeight();
    if (height <= out.lastValid) return 'wait';
    // expired: a node keeps the status of a transaction only for a few minutes, so the chain tells
    if (await this.outLanded(slot, job, out)) return 'landed';
    dropOut(job);
    return 'again';
  }

  /** Did an expired transaction land? A new position exists, the position changed, or the sold token left. */
  private async outLanded(slot: SolanaSlot, job: SolanaJob, out: SolanaOutgoing): Promise<boolean> {
    const { rpc } = this.need();
    if (out.sold?.mint) {
      const mint = out.sold.mint;
      const program = (await this.mintInfos(rpc, [mint])).get(mint)?.program ?? TOKEN_PROGRAM;
      const [account] = await rpc.accounts([associatedTokenAddress(this.need().wallet.address, mint, program)]);
      const now = account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
      return big(out.sold.balance) - now >= (big(out.sold.amount) * 99n) / 100n;
    }
    if (out.sold) {
      const pool = await this.readPool(rpc, slot.dex, slot.pool);
      const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
      const held = await this.snapshot(pool, mints.get(pool.mintA)!.program, mints.get(pool.mintB)!.program);
      const now = out.sold.side === 'A' ? held.a : held.b;
      return big(out.sold.balance) - now >= (big(out.sold.amount) * 99n) / 100n;
    }
    if (job.newMint) {
      const [account] = await rpc.accounts([positionAddressOf(slot.dex, job.newMint)]);
      return account !== undefined;
    }
    return positionMark(await this.positionOf(slot)) !== out.mark;
  }

  /** The position account of the slot as it is on the chain (undefined: closed). */
  private async positionOf(slot: SolanaSlot): Promise<SolanaPosition | undefined> {
    if (!slot.mint) return undefined;
    const address = positionAddressOf(slot.dex, slot.mint);
    const [account] = await this.need().rpc.accounts([address]);
    if (!account) return undefined;
    if (slot.dex === 'meteora') return account.owner === METEORA_DLMM_PROGRAM ? meteoraPositionOf(parseDlmmPosition(address, account.data)) : undefined;
    return slot.dex === 'orca' ? parseOrcaPosition(address, account.data) : parseRaydiumPosition(address, account.data);
  }

  /** A transaction of the job landed: its changes (from the simulation) go into the budget, the job moves on. */
  private landed(slot: SolanaSlot, job: SolanaJob, out: SolanaOutgoing): void {
    const changeA = big(out.changeA);
    const changeB = big(out.changeB);
    job.out = undefined;
    job.progressed = true;
    job.budgetA = positive(big(job.budgetA) + changeA).toString();
    job.budgetB = positive(big(job.budgetB) + changeB).toString();
    if (job.step === 'deposit') {
      // in: the position (a new one is the slot's now); the rest may still be topped up (see the swap step)
      job.usedA = (big(job.usedA) + positive(-changeA)).toString();
      job.usedB = (big(job.usedB) + positive(-changeB)).toString();
      if (job.newMint) {
        slot.mint = job.newMint;
        slot.nftAccount = undefined;
        job.newMint = undefined;
        job.closed = false;
      }
      job.deposits = (job.deposits ?? 0) + 1;
      job.lastSignature = out.signature;
      job.step = 'swap';
      return;
    }
    if (job.step === 'withdraw') {
      this.note(slot, job.kind === 'rebalance' ? 'Liquidität, Gebühren und Rewards abgezogen.' : 'Gebühren und Rewards abgeholt.', out.signature);
      // rewards in other tokens go into the pair before the swap into the ratio
      if (out.gained && (job.kind === 'rebalance' || job.kind === 'compound')) {
        const rewards = { ...(job.rewards ?? {}) };
        for (const [mint, amount] of Object.entries(out.gained)) rewards[mint] = (big(rewards[mint]) + big(amount)).toString();
        job.rewards = rewards;
      }
      job.step = job.rewards && Object.keys(job.rewards).length ? 'reward' : 'swap';
    } else if (job.step === 'reward') {
      const mint = out.sold?.mint;
      if (mint && job.rewards) delete job.rewards[mint];
      this.note(slot, 'Reward in einen Token des Paars getauscht.', out.signature);
      if (!job.rewards || !Object.keys(job.rewards).length) {
        job.rewards = undefined;
        job.step = 'swap';
      }
    } else {
      this.note(slot, 'Getauscht ins Verhältnis der Range.', out.signature);
      job.step = 'deposit';
    }
  }

  /** One step of a job; true when it has to wait for a transaction that is out. */
  private async step(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<boolean> {
    if (job.out) {
      const state = await this.settle(slot, job, job.out);
      if (state === 'wait') return true;
      if (state === 'landed') {
        this.landed(slot, job, job.out!);
        return false;
      }
    }
    if (job.step === 'reward') {
      await this.rewardStep(slot, job, progress);
      return false;
    }
    if (slot.dex === 'meteora') return this.meteoraStep(slot, job, progress);
    if (job.step === 'withdraw') {
      await this.withdrawStep(slot, job, progress);
      return false;
    }
    const { rpc } = this.need();
    const pool = await this.readClmmPool(rpc, slot.dex, slot.pool);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const programA = mints.get(pool.mintA)!.program;
    const programB = mints.get(pool.mintB)!.program;
    // compound, increase and a top-up go into the position's own range
    const ownRange = job.kind === 'compound' || job.kind === 'increase' || (job.deposits ?? 0) > 0;
    if (ownRange && (job.tickLower === undefined || job.tickUpper === undefined)) {
      const position = await this.positionOf(slot);
      if (!position) throw new SolanaPositionError('Die Position gibt es nicht mehr.');
      job.tickLower = position.tickLower;
      job.tickUpper = position.tickUpper;
    }
    if (job.tickLower === undefined || job.tickUpper === undefined) {
      const range = rangeAround(pool, slot.rangePercent, slot.rangePercent);
      job.tickLower = range.tickLower;
      job.tickUpper = range.tickUpper;
    }
    const sqrtLower = sqrtPriceAtTick(job.tickLower, pool.dex);
    const sqrtUpper = sqrtPriceAtTick(job.tickUpper, pool.dex);

    if (job.step === 'swap') {
      if (job.deposits && !this.worthTopUp(pool, job)) {
        this.finish(slot, job, undefined, job.lastSignature);
        return false;
      }
      const held = await this.held(pool, programA, programB, job);
      const rent = await this.tickArrayRent(pool, job.tickLower, job.tickUpper);
      const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
      const swap = swapForRange(pool.sqrtPrice, sqrtLower, sqrtUpper, use.a, use.b);
      if (swap) await this.swapStep(slot, job, pool, swap, held, progress);
      else job.step = 'deposit';
      return false;
    }

    // deposit
    if ((pool.tickCurrent < job.tickLower || pool.tickCurrent >= job.tickUpper) && !ownRange && (job.rounds ?? 0) < 3) {
      // the price left the planned range meanwhile: a new range around it
      job.rounds = (job.rounds ?? 0) + 1;
      job.tickLower = undefined;
      job.tickUpper = undefined;
      job.step = 'swap';
      return false;
    }
    const held = await this.held(pool, programA, programB, job);
    const rent = await this.tickArrayRent(pool, job.tickLower, job.tickUpper);
    if (pool.mintA !== WSOL_MINT && pool.mintB !== WSOL_MINT && held.sol < SOL_NEEDED + rent) {
      throw new SolanaPositionError(`Zu wenig SOL in der Wallet für Gebühren und Miete (mindestens ${formatSol(SOL_NEEDED + rent)} SOL).`);
    }
    const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
    const amounts = depositAmounts(pool.dex, pool.sqrtPrice, job.tickLower, job.tickUpper, use.a, use.b);
    if (amounts.liquidity <= 0n) {
      this.finish(slot, job, job.deposits ? undefined : 'Nichts einzuzahlen; die Beträge bleiben im Wallet.', job.lastSignature);
      return false;
    }
    const spend = new Map<string, bigint>();
    if (pool.mintA !== WSOL_MINT) spend.set(pool.mintA, amounts.maxA);
    if (pool.mintB !== WSOL_MINT) spend.set(pool.mintB, amounts.maxB);
    const solIn = (pool.mintA === WSOL_MINT ? amounts.maxA : 0n) + (pool.mintB === WSOL_MINT ? amounts.maxB : 0n);
    if (solIn > 0n) spend.set(NATIVE_SOL, solIn);
    const owner = this.need().wallet.address;
    const input = { owner, pool, programA, programB, liquidity: amounts.liquidity, maxA: amounts.maxA, maxB: amounts.maxB };
    const watch = this.watch({ owner, pool, programA, programB });
    // the position as it is: increase and moving the range keep the NFT (Orca), all else opens a new one
    const keep = ownRange || (job.kind === 'rebalance' && slot.dex === 'orca' && !job.closed);
    if (keep) {
      const view = await this.read(slot);
      const keys = this.keysOf(view);
      const mark = positionMark(keys.position);
      const same = keys.position.tickLower === job.tickLower && keys.position.tickUpper === job.tickUpper;
      if (same) {
        progress('Zahle in die Position ein …');
        await this.send(increasePlan(keys, input), spend, progress, { pool, watch, job, mark });
      } else {
        // Orca: the empty position moves to the new range (the NFT stays)
        progress('Verschiebe die Range und zahle ein …');
        await this.send(resetPlan(keys, { ...input, tickLower: job.tickLower, tickUpper: job.tickUpper }), spend, progress, { pool, watch, job, mark, rent });
      }
    } else {
      const mint = newSolanaKeypair();
      job.newMint = mint.address;
      this.save();
      progress('Lege die Position an …');
      const plan = openPlan({ ...input, mint: mint.address, tickLower: job.tickLower, tickUpper: job.tickUpper });
      await this.send(plan.instructions, spend, progress, { pool, watch, job, signer: mint, rent });
    }
    this.landed(slot, job, job.out!);
    return false;
  }

  /** Rent of the bin arrays of a range that do not exist yet, and their indexes. */
  private async binArrayRent(pair: string, lowerBinId: number, upperBinId: number): Promise<{ rent: bigint; missing: number[] }> {
    const arrays = binArraysFor(pair, lowerBinId, upperBinId);
    const accounts = await this.need().rpc.accounts(arrays.map((array) => array.address));
    const there = new Set(arrays.filter((_, i) => accounts[i]).map((array) => array.address));
    const missing = missingBinArrays(pair, lowerBinId, upperBinId, (address) => there.has(address));
    if (!missing.length) return { rent: 0n, missing };
    return { rent: BigInt(missing.length) * (await this.need().rpc.rentExempt(BIN_ARRAY_BYTES)), missing };
  }

  /**
   * One step of a Meteora job. Bins stand in for ticks: the job's range is `tickLower` … `tickUpper − 1` (bin ids). A
   * rebalance closes the position (its rent comes back) and opens a new account around the price; the deposit spreads
   * each side's token evenly over its bins ("Spot"), so only a little is left that a top-up would take.
   */
  private async meteoraStep(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<boolean> {
    const { rpc, wallet } = this.need();
    if (job.step === 'withdraw') {
      const view = await this.read(slot);
      if (!view.position) {
        if (job.kind !== 'rebalance') throw new SolanaPositionError('Die Position gibt es nicht mehr.');
        job.closed = true;
        job.step = 'swap';
        return false;
      }
      const keys = this.meteoraKeysOf(view);
      const watch = this.meteoraWatch(view.pool, keys);
      const mark = positionMark(view.position);
      if (job.kind === 'rebalance') {
        const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', 'open']);
        if (blocked) throw new SolanaPositionError(blocked);
        progress('Ziehe die Liquidität ab und schließe die Position …');
        await this.send(meteoraWithdrawPlan(keys, 10_000, true), new Map(), progress, { pool: view.pool, watch, job, mark });
        job.closed = true;
      } else {
        const blocked = poolBlocked(view.pool, ['collectFee', 'collectReward']);
        if (blocked) throw new SolanaPositionError(blocked);
        progress('Hole Gebühren und Rewards ab …');
        await this.send(meteoraCollectPlan(keys), new Map(), progress, { pool: view.pool, watch, job, mark });
      }
      this.landed(slot, job, job.out!);
      return false;
    }
    const pool = await this.readMeteoraPair(rpc, slot.pool);
    const pair = pool.pair;
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const programA = mints.get(pool.mintA)!.program;
    const programB = mints.get(pool.mintB)!.program;
    const ownRange = job.kind === 'compound' || job.kind === 'increase' || (job.deposits ?? 0) > 0;
    if (ownRange && (job.tickLower === undefined || job.tickUpper === undefined)) {
      const position = await this.positionOf(slot);
      if (!position) throw new SolanaPositionError('Die Position gibt es nicht mehr.');
      job.tickLower = position.tickLower;
      job.tickUpper = position.tickUpper;
    }
    if (job.tickLower === undefined || job.tickUpper === undefined) {
      const { side } = binsForPercent(slot.rangePercent, pair.binStep);
      job.tickLower = pair.activeId - side;
      job.tickUpper = pair.activeId + side + 1;
    }
    const lowerBin = job.tickLower;
    const upperBin = job.tickUpper - 1;
    const arrays = await this.binArrayRent(pair.address, lowerBin, upperBin);
    const opens = !ownRange;
    const rent = arrays.rent + (opens ? await rpc.rentExempt(POSITION_BYTES) : 0n);

    if (job.step === 'swap') {
      if (job.deposits && !this.worthTopUp(pool, job)) {
        this.finish(slot, job, undefined, job.lastSignature);
        return false;
      }
      const held = await this.held(pool, programA, programB, job);
      const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
      const swap = meteoraSwapForRange(pair.activeId, lowerBin, upperBin, use.a, use.b, binPrice(pair.activeId, pair.binStep));
      if (swap) await this.swapStep(slot, job, pool, swap, held, progress);
      else job.step = 'deposit';
      return false;
    }

    // deposit
    if ((pair.activeId < lowerBin || pair.activeId > upperBin) && !ownRange && (job.rounds ?? 0) < 3) {
      job.rounds = (job.rounds ?? 0) + 1;
      job.tickLower = undefined;
      job.tickUpper = undefined;
      job.step = 'swap';
      return false;
    }
    const held = await this.held(pool, programA, programB, job);
    if (pool.mintA !== WSOL_MINT && pool.mintB !== WSOL_MINT && held.sol < SOL_NEEDED + rent) {
      throw new SolanaPositionError(`Zu wenig SOL in der Wallet für Gebühren und Miete (mindestens ${formatSol(SOL_NEEDED + rent)} SOL).`);
    }
    const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
    // X goes into the bins above the price, Y into those below: outside the range only one side takes anything
    const amountX = pair.activeId > upperBin ? 0n : use.a;
    const amountY = pair.activeId < lowerBin ? 0n : use.b;
    if (amountX <= 0n && amountY <= 0n) {
      this.finish(slot, job, job.deposits ? undefined : 'Nichts einzuzahlen; die Beträge bleiben im Wallet.', job.lastSignature);
      return false;
    }
    const spend = new Map<string, bigint>();
    if (pool.mintA !== WSOL_MINT) spend.set(pool.mintA, amountX);
    if (pool.mintB !== WSOL_MINT) spend.set(pool.mintB, amountY);
    const solIn = (pool.mintA === WSOL_MINT ? amountX : 0n) + (pool.mintB === WSOL_MINT ? amountY : 0n);
    if (solIn > 0n) spend.set(NATIVE_SOL, solIn);
    const owner = wallet.address;
    const input = { owner, pair, programA, programB, amountX, amountY, missingArrays: arrays.missing };
    const watch = this.watch({ owner, pool, programA, programB });
    if (ownRange) {
      const view = await this.read(slot);
      const keys = this.meteoraKeysOf(view);
      progress('Zahle in die Position ein …');
      await this.send(meteoraIncreasePlan(keys, input), spend, progress, { pool, watch, job, mark: positionMark(view.position), rent });
    } else {
      const account = newSolanaKeypair();
      job.newMint = account.address;
      this.save();
      progress('Lege die Position an …');
      await this.send(meteoraOpenPlan({ ...input, position: account.address, lowerBinId: lowerBin, upperBinId: upperBin }), spend, progress, {
        pool,
        watch,
        job,
        signer: account,
        rent,
      });
    }
    this.landed(slot, job, job.out!);
    return false;
  }

  /** Takes the liquidity out (rebalance) or collects the earnings (compound). */
  private async withdrawStep(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<void> {
    const view = await this.read(slot);
    if (!view.position) {
      if (job.kind !== 'rebalance') throw new SolanaPositionError('Die Position gibt es nicht mehr.');
      // closed meanwhile (elsewhere): only the bot's leftovers go into a new one
      job.closed = true;
      job.step = 'swap';
      return;
    }
    const keys = this.keysOf(view);
    const watch = this.watch(keys);
    const mark = positionMark(keys.position);
    if (job.kind === 'rebalance') {
      const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', 'open']);
      if (blocked) throw new SolanaPositionError(blocked);
      progress('Ziehe die Liquidität ab …');
      const minimum = withdrawMinimums(keys.pool, keys.position);
      // Raydium: closed and opened again (new NFT); Orca keeps the empty position and moves its range
      const close = slot.dex === 'raydium';
      await this.send(withdrawPlan(keys, minimum.a, minimum.b, close), new Map(), progress, { pool: keys.pool, watch, job, mark });
      if (close) job.closed = true;
    } else {
      const blocked = poolBlocked(view.pool, ['collectFee', 'collectReward']);
      if (blocked) throw new SolanaPositionError(blocked);
      progress('Hole Gebühren und Rewards ab …');
      await this.send(collectPlan(keys), new Map(), progress, { pool: keys.pool, watch, job, mark });
    }
    this.landed(slot, job, job.out!);
  }

  private async swapStep(
    slot: SolanaSlot,
    job: SolanaJob,
    pool: SolanaPool,
    swap: { sell: 'A' | 'B'; amount: bigint },
    held: { a: bigint; b: bigint },
    progress: (text: string) => void,
  ): Promise<void> {
    const { wallet } = this.need();
    if (!this.trader) throw new SolanaPositionError('Tauschen geht in dieser App-Version nicht.');
    const sellMint = swap.sell === 'A' ? pool.mintA : pool.mintB;
    const buyMint = swap.sell === 'A' ? pool.mintB : pool.mintA;
    const balances = await wallet.balances();
    const holding = balances.holdings.find((entry) => entry.mint === (sellMint === WSOL_MINT ? NATIVE_SOL : sellMint));
    if (!holding) throw new SolanaPositionError('Den Token zum Tauschen hat die Wallet nicht.');
    progress('Hole Angebote zum Tauschen …');
    const plan = await this.trader.prepare(holding, buyMint === WSOL_MINT ? NATIVE_SOL : buyMint, swap.amount, SLIPPAGE_BPS);
    const balance = swap.sell === 'A' ? held.a : held.b;
    try {
      await this.trader.swap(plan, progress, (sent) => {
        const sold = (-swap.amount).toString();
        const got = sent.received.toString();
        job.out = {
          signature: sent.signature,
          lastValid: sent.lastValidBlockHeight,
          changeA: swap.sell === 'A' ? sold : got,
          changeB: swap.sell === 'A' ? got : sold,
          sold: { side: swap.sell, amount: swap.amount.toString(), balance: balance.toString() },
          at: this.now(),
        };
        this.save();
      });
    } catch (error) {
      // no source passed the checks, or its transaction failed: nothing was swapped (expired: the chain decides)
      if (!(error instanceof SolanaSendError && error.expired)) dropOut(job);
      this.save();
      throw error;
    }
    if (!job.out) throw new SolanaPositionError('Der Tausch hat keine Transaktion gemeldet.');
    this.landed(slot, job, job.out);
  }

  /**
   * Swaps one reward in another token than the pair's (from the withdraw) into the token of the pair the budget has
   * less of in dollars, over the best source like the swap tab. A reward worth less than `REWARD_SWAP_MIN_USD`,
   * without a price or without a way stays in the wallet (with a note); the job goes on either way.
   */
  private async rewardStep(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<void> {
    const { rpc, wallet } = this.need();
    const rewards = job.rewards ?? {};
    const mint = Object.keys(rewards).find((entry) => big(rewards[entry]) > 0n);
    if (!mint) {
      job.rewards = undefined;
      job.step = 'swap';
      return;
    }
    const pool = await this.readPool(rpc, slot.dex, slot.pool);
    const [mints, infos] = await Promise.all([
      this.mintInfos(rpc, [mint, pool.mintA, pool.mintB]),
      wallet.tokens.info([mint, pool.mintA, pool.mintB]).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const symbol = infos.get(mint)?.symbol ?? mint.slice(0, 4);
    const stays = (why: string) => {
      delete rewards[mint];
      if (!Object.keys(rewards).length) {
        job.rewards = undefined;
        job.step = 'swap';
      }
      this.note(slot, `${symbol}-Reward: ${why}; er bleibt im Wallet.`);
      this.save();
    };
    const usdOf = (token: string, raw: bigint) => {
      const price = infos.get(token)?.usdPrice;
      const info = mints.get(token);
      return price === undefined || !info ? undefined : Number(formatUnits(raw, info.decimals)) * (info.uiMultiplier ?? 1) * price;
    };
    const worth = usdOf(mint, big(rewards[mint]));
    if (worth === undefined) return stays('ohne Preis, nicht getauscht');
    if (worth < REWARD_SWAP_MIN_USD) return stays(`weniger als ${REWARD_SWAP_MIN_USD} $ wert, nicht getauscht`);
    if (!this.trader) return stays('Tauschen geht in dieser App-Version nicht');
    const holding = (await wallet.balances()).holdings.find((entry) => entry.mint === mint);
    // right after the withdraw a node may not show the reward yet: the job tries again
    if (!holding || holding.amount <= 0n) throw new SolanaPositionError(`Den ${symbol}-Reward zeigt die Wallet noch nicht.`);
    const amount = min(big(rewards[mint]), holding.amount);
    // into the side the budget has less of (in dollars); the swap into the ratio evens out the rest
    const valueA = usdOf(pool.mintA, big(job.budgetA));
    const valueB = usdOf(pool.mintB, big(job.budgetB));
    const side: 'A' | 'B' = valueA !== undefined && valueB !== undefined && valueA < valueB ? 'A' : 'B';
    const target = side === 'A' ? pool.mintA : pool.mintB;
    progress(`Hole Angebote für den ${symbol}-Reward …`);
    let plan: Awaited<ReturnType<SolanaTrader['prepare']>>;
    try {
      plan = await this.trader.prepare(holding, target === WSOL_MINT ? NATIVE_SOL : target, amount, SLIPPAGE_BPS);
    } catch (error) {
      return stays(`kein Weg zum Tauschen (${error instanceof Error ? error.message : String(error)})`);
    }
    try {
      await this.trader.swap(plan, progress, (sent) => {
        const got = sent.received.toString();
        job.out = {
          signature: sent.signature,
          lastValid: sent.lastValidBlockHeight,
          changeA: side === 'A' ? got : '0',
          changeB: side === 'B' ? got : '0',
          sold: { side, amount: amount.toString(), balance: holding.amount.toString(), mint },
          at: this.now(),
        };
        this.save();
      });
    } catch (error) {
      // expired: the chain decides next round; otherwise nothing was swapped and the reward stays
      if (error instanceof SolanaSendError && error.expired) {
        this.save();
        throw error;
      }
      dropOut(job);
      return stays(`Tausch gescheitert (${error instanceof Error ? error.message : String(error)})`);
    }
    if (!job.out) throw new SolanaPositionError('Der Tausch hat keine Transaktion gemeldet.');
    this.landed(slot, job, job.out);
  }

  /** Whether the rest after a deposit is worth another swap and deposit (the price moved with the swap). */
  private worthTopUp(pool: SolanaPool, job: SolanaJob): boolean {
    if ((job.deposits ?? 0) > MAX_TOP_UPS) return false;
    const price = Number(pool.sqrtPrice) / 2 ** 64;
    const inB = (a: bigint, b: bigint) => Number(a) * price * price + Number(b);
    // SOL also paid fees and rents: only the other token counts as rest then
    const restA = pool.mintA === WSOL_MINT ? 0n : big(job.budgetA);
    const restB = pool.mintB === WSOL_MINT ? 0n : big(job.budgetB);
    return inB(restA, restB) * 10_000 >= inB(big(job.usedA), big(job.usedB)) * TOP_UP_SHARE_BPS;
  }

  private finish(slot: SolanaSlot, job: SolanaJob, text: string | undefined, signature: string | undefined): void {
    // a rebalance's and compound's rest is the bot's (it goes into the next one); a create's or increase's is the user's
    if (job.kind === 'rebalance' || job.kind === 'compound') {
      slot.leftoverA = job.budgetA;
      slot.leftoverB = job.budgetB;
    }
    const moved = job.kind === 'rebalance' && (slot.dex === 'raydium' || slot.dex === 'meteora');
    const done =
      text ??
      (job.kind === 'create'
        ? 'Position angelegt.'
        : job.kind === 'increase'
          ? 'Position erhöht.'
          : job.kind === 'compound'
            ? 'Erträge eingezahlt (Compound).'
            : moved || !job.deposits
              ? 'Neue Position um den Preis angelegt, alles wieder eingezahlt.'
              : 'Neue Range um den Preis, alles wieder eingezahlt.');
    if (job.kind === 'compound') slot.lastCompoundAt = this.now();
    const label = this.label(slot);
    slot.outSince = undefined;
    slot.job = undefined;
    this.views.delete(slot.id);
    this.note(slot, done, signature);
    this.save();
    this.hooks.log(job.kind === 'create' || job.kind === 'increase' ? 'info' : 'meldung', `${label}: ${done}`, label);
    if (!slot.mint || job.closed) {
      // nothing was opened (create without a deposit, or the old position is closed and no new one): the slot goes
      this.slots = this.slots.filter((entry) => entry !== slot);
      this.save();
    }
  }
}

function dropOut(job: SolanaJob): void {
  job.out = undefined;
  job.newMint = undefined;
}

function positionAddressOf(dex: SolanaDex, mint: string): string {
  // a Meteora position is its own account (the slot keeps its address as the mint)
  if (dex === 'meteora') return mint;
  return dex === 'orca' ? orcaPositionAddress(mint) : raydiumPositionAddress(mint);
}

/** A Meteora pair in the pools' shape. */
export function meteoraPoolOf(pair: DlmmPair): MeteoraPool {
  return {
    dex: 'meteora',
    address: pair.address,
    mintA: pair.mintX,
    mintB: pair.mintY,
    vaultA: pair.reserveX,
    vaultB: pair.reserveY,
    tickSpacing: 1,
    feeRate: Number(dlmmFeeRate(pair)) / 1000,
    sqrtPrice: BigInt(Math.round(Math.sqrt(binPrice(pair.activeId, pair.binStep)) * 2 ** 64)),
    tickCurrent: pair.activeId,
    rewards: pair.rewards.map((reward) => ({ index: reward.index, mint: reward.mint, vault: reward.vault })),
    pair,
  };
}

export function meteoraPositionOf(position: DlmmPosition): MeteoraPosition {
  return {
    dex: 'meteora',
    address: position.address,
    mint: position.address,
    pool: position.pair,
    tickLower: position.lowerBinId,
    tickUpper: position.upperBinId + 1,
    liquidity: position.bins.reduce((sum, bin) => sum + bin.share, 0n),
    dlmm: position,
  };
}

/** Everything a transaction of the bot changes in a position (to tell later whether it landed). */
export function positionMark(position: SolanaPosition | undefined): string {
  if (!position) return 'geschlossen';
  if (position.dex === 'meteora') {
    const bins = position.dlmm.bins.map((bin) => [bin.share, bin.feeXComplete, bin.feeYComplete, bin.feeXPending, bin.feeYPending, ...bin.rewardPendings].join(','));
    return `m:${position.tickLower}:${position.tickUpper}:${bytesToHex(sha256(new TextEncoder().encode(bins.join(';')))).slice(0, 32)}`;
  }
  return [
    position.liquidity,
    position.tickLower,
    position.tickUpper,
    position.feeCheckpointA,
    position.feeCheckpointB,
    position.feeOwedA,
    position.feeOwedB,
    ...position.rewards.flatMap((reward) => [reward.checkpoint, reward.owed]),
  ].join(':');
}

/** Why the pool does not allow the actions now (Raydium can switch them off), or undefined. */
export function poolBlocked(pool: SolanaPool, actions: RaydiumPoolAction[]): string | undefined {
  if (pool.dex === 'meteora') return pool.pair.status === 0 ? undefined : 'Meteora hat diesen Pool gerade gesperrt.';
  const off = actions.filter((action) => !raydiumAllows(pool, action));
  if (!off.length) return undefined;
  const names: Record<RaydiumPoolAction, string> = { open: 'Einzahlen', decrease: 'Abziehen', collectFee: 'Gebühren abholen', collectReward: 'Rewards abholen', swap: 'Tauschen' };
  return `Raydium hat in diesem Pool gerade gesperrt: ${off.map((action) => names[action]).join(', ')}.`;
}

/**
 * Checks the simulation of one of the bot's own transactions: the wallet's token accounts stay its own, no one gets
 * a right on them, at most `spend` of each token leaves (SOL: `spend` of NATIVE_SOL plus `maxSolCost`). Returns the
 * changes: SOL (lamports of the wallet and its wrapped SOL) and each token (raw).
 */
export function checkOwnSimulation(
  owner: string,
  addresses: string[],
  before: (RawAccount | undefined)[],
  after: (RawAccount | undefined)[],
  spend: Map<string, bigint>,
  maxSolCost: bigint,
): { sol: bigint; tokens: Map<string, bigint> } {
  if (addresses[0] !== owner || after.length !== addresses.length) throw new SolanaPositionError('Die Simulation hat nicht alle Konten der Wallet gezeigt.');
  if (after[0] && after[0].owner !== SYSTEM_PROGRAM) throw new SolanaPositionError('Die Transaktion würde die Wallet einem Programm übergeben.');
  let sol = (after[0]?.lamports ?? 0n) - (before[0]?.lamports ?? 0n);
  const tokens = new Map<string, bigint>();
  for (let i = 1; i < addresses.length; i++) {
    const old = before[i] && isTokenProgram(before[i]!.owner) ? parseTokenAccount(before[i]!.data) : undefined;
    const now = after[i] && isTokenProgram(after[i]!.owner) ? parseTokenAccount(after[i]!.data) : undefined;
    if (now) {
      if (now.owner !== owner) throw new SolanaPositionError('Die Transaktion würde ein Token-Konto der Wallet jemand anderem geben.');
      if (now.delegate && now.delegate !== old?.delegate) throw new SolanaPositionError('Die Transaktion würde jemandem erlauben, Token der Wallet auszugeben.');
      if (now.closeAuthority && now.closeAuthority !== old?.closeAuthority) throw new SolanaPositionError('Die Transaktion würde jemandem erlauben, ein Token-Konto der Wallet zu schließen.');
    }
    const mint = now?.mint ?? old?.mint;
    if (!mint) continue;
    if (mint === WSOL_MINT) {
      sol += (after[i]?.lamports ?? 0n) - (before[i]?.lamports ?? 0n);
      continue;
    }
    tokens.set(mint, (tokens.get(mint) ?? 0n) + (now?.amount ?? 0n) - (old?.amount ?? 0n));
  }
  if (-sol > (spend.get(NATIVE_SOL) ?? 0n) + maxSolCost) throw new SolanaPositionError('Die Transaktion würde mehr SOL kosten als erwartet.');
  for (const [mint, change] of tokens) {
    if (change < 0n && -change > (spend.get(mint) ?? 0n)) throw new SolanaPositionError('Die Transaktion würde mehr Token aus der Wallet nehmen als geplant.');
  }
  return { sol, tokens };
}

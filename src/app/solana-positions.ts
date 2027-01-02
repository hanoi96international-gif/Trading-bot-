// Positions of the Solana wallet on Orca (Whirlpool) and Raydium (CLMM): read and value them, collect, close, open
// new ones, and the bot that keeps them in range (rebalance) and puts the earnings back in (compound), like the EVM
// bot does for Aero and Uniswap. A job runs in steps (take out, swap into the ratio, put in); each step is saved
// before its transaction goes out, and after a restart the bot looks at the chain to see how far it got.
import { formatUnits } from 'ethers';
import { isSolanaAddress } from '../solana/base.ts';
import { MAX_FEE, MAX_TRANSFER_FEE_BPS, SOLANA_DEX_NAMES as DEX_NAMES, SOLANA_LP_SHARE, type SolanaPoolRef, isSolanaDex, solanaDexNames as dexNames } from '../pools.ts';
import type { SolanaDirectoryPool } from '../pool-directory.ts';
import type { Refusal } from '../pool-verify.ts';
import { shownSign } from '../currency.ts';
import { currencyAt } from '../currencies.ts';
import { SWAP_WAITS, SWAP_WAIT_MS, type SwapLimit, swapCost, swapDoubt, swapLimit } from '../swap-guard.ts';
import { type PoolDoubt, dollars, isOffMarket, marketGap, priceDoubt } from '../pool-health.ts';
import { type KeptDoubt, PRICE_LOSS, PRICE_WAIT_MS, type PriceDoubt, type TrustedPrices, afterOwnSwap, farPriceDoubt, nextDoubt, sameDoubt, strayed } from '../price-trust.ts';
import type { MarketPrice } from '../market-price.ts';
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
  binsAround,
  feeRate as dlmmFeeRate,
  meteoraBinArrayAddress,
  meteoraPairCandidates,
  meteoraPresetAddress,
  percentOfBins,
  reachOfRange,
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
import { COMPOUND_AUTO_MIN_HOURS, compoundTarget } from '../compound-timing.ts';
import { type BinDepth, type PoolDepth, heldDollars } from '../gauge-pools.ts';
import { BookMemory } from '../pool-books.ts';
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
import { NO_LOGO, famousName } from '../fund-tokens.ts';
import { pendingEarnings } from '../solana/clmm.ts';
import { amountsForLiquidity, priceOfSqrt, sqrtPriceAtTick } from '../solana/clmm-math.ts';
import {
  type PositionKeys,
  collectPlan,
  depositAmounts,
  equalWidth,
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
  SOLANA_DOLLARS,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  isMintAccount,
  isNftMint,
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
import { RAYDIUM_POOL_BYTES, type RaydiumDex, parseRaydiumFeeRate, type RaydiumPoolAction, raydiumAllows, raydiumDexOf } from '../solana/raydium-clmm.ts';
import {
  CLMM_DEXES,
  clmmDexOf,
  clmmPositionAddress,
  clmmProgram,
  clmmTickGrowth,
  growthOfArray,
  parseClmmPool,
  parseClmmPosition,
  positionCandidates,
  rangeAccounts,
  tickArrayOf,
} from '../solana/clmm-programs.ts';
import { isStableSymbol, movedAway } from '../prices.ts';
import { isDollarToken } from '../pegs.ts';
import { sleep } from '../timers.ts';
import { silence } from './chain-error.ts';
import type { Requester } from './relay.ts';
import { GECKO_TRADING, LIVE_SOLANA, LiveTradingReader } from './live-trading.ts';
import { wholeDay } from '../pool-check.ts';
import { observe, takenOut } from '../earnings.ts';
import {
  type PositionResult,
  type ResultSources,
  addSample,
  bookForeignFlows,
  bookIncrease,
  emptyStats,
  joinStats,
  positionResult,
  recordOpening,
  sampleOf,
  successorScore,
  closeRecord,
  keepValue,
} from '../pnl.ts';
import { AUTO_RANGE_WIDTHS, learnSwapShare } from '../range-economics.ts';
import { type KnownPair, type Stats, knownPair } from '../state.ts';
import { signed } from '../signed.ts';
import { busyCause, isSilentService, silentCause } from '../no-connection.ts';
import { SolanaCandles, type SolanaRange, type SolanaRangeTable, solanaRangeTable } from './solana-market.ts';
import type { SolanaTrader } from './solana-swap.ts';
import { money, shortAddress } from './dom.ts';
import { asShown } from './page-memory.ts';
import { type SolanaHolding, type SolanaTokenInfo, type SolanaTokens, type SolanaWallet, formatSol, simulationText } from './solana-wallet.ts';
import { type ChainMark, marked, searchDue } from './wallet-look.ts';

export const SOLANA_POSITIONS_KEY = 'solanaPositions';
/** Position NFTs (mints) removed from the app by hand: the search for the wallet's positions leaves them out. */
export const SOLANA_REMOVED_KEY = 'solanaRemoved';
const MAX_REMOVED = 300;
/** Readings of the pools' books. */
export const SOLANA_BOOKS_KEY = 'solanaPoolBooks';
/** Positions that left the app, with their record (their result stays in the total). */
export const SOLANA_ENDED_KEY = 'solanaEnded';
const MAX_ENDED = 100;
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
export { SOLANA_DEX_NAMES as DEX_NAMES } from '../pools.ts';

/** Orca, Raydium, Byreal and PancakeSwap (concentrated liquidity with an NFT) and Meteora DLMM (bins, the position is an account). */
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
/** Rebalance only after the price stayed outside the range this long (as on the EVM chains; each position's own setting). */
export const DEFAULT_WAIT_SECONDS = 30;
/** What automatic positions from before the setting (1.57.0) keep: the wait was fixed at ten minutes. */
export const OLD_WAIT_SECONDS = 600;
export const DEFAULT_RANGE_PERCENT = 5;
/** Hours between compounds when "automatisch" has no prices to reckon with. */
export const DEFAULT_COMPOUND_HOURS = 24;
/** The settings of a position nobody has set anything for yet. */
const FRESH_CHOICES: Partial<SlotChoices> = { waitSeconds: DEFAULT_WAIT_SECONDS, compoundHours: DEFAULT_COMPOUND_HOURS, compoundAuto: true };
/** Earnings below this are not worth a compound (swap costs, rounding). */
const MIN_COMPOUND_USD = 1;
/** A reward in another token than the pair's is swapped into the pair only from this value on (else it stays). */
export const REWARD_SWAP_MIN_USD = 1;
/** SOL the wallet keeps for fees and new accounts when SOL is one of the pool's tokens. */
const SOL_RESERVE = 30_000_000n;
/** SOL the wallet needs for one of the bot's transactions (fee and a new position; missing tick arrays come on top). */
const SOL_NEEDED = 15_000_000n;
/** SOL it needs to put into a position that exists already (fees only; missing tick arrays come on top). */
const SOL_FOR_INCREASE = 3_000_000n;
/** SOL a swap into SOL needs itself (fee, the priority fee, an account for wrapped SOL that comes back). */
const SOL_TO_SWAP = 3_500_000n;
/** Short of SOL for the deposit, the bot buys this much beyond what it needs, from the job's budget … */
const SOL_TOP_UP = 35_000_000n;
/** … but never more than this share of the budget (in 1/10000): a small position waits for SOL of the user instead. */
const SOL_TOP_UP_MAX_BPS = 1_000;
/** A job that waits for SOL looks again after this. */
const SOL_RETRY_MS = 5 * 60_000;
/** What a compound costs in SOL (collect, swap, deposit with their priority fees), for its best moment. */
const COMPOUND_LAMPORTS = 500_000;
/** What a move to another pool costs in SOL (withdraw, two swaps, open, a top-up); rent of new arrays comes on top. */
const MOVE_LAMPORTS = 1_000_000n;
/** After this many failed rounds in the new pool the position goes back into the old one. */
const MOVE_MAX_FAILURES = 3;
/** Part of the swap fee that goes to the liquidity when a pool's API does not say (Orca 87 %, Raydium 84 %). */
const LP_FEE_SHARE: Record<ClmmDex, number> = SOLANA_LP_SHARE;
/**
 * The bot only takes an offer that is at most this far below the market price (else below the pool's own one): nobody
 * looks at it before it goes out, and the slippage only counts against the offer itself.
 */
export const SWAP_MAX_LOSS = 0.05;
/** Beyond the pool's fee a swap the user asked for may cost this much, and this much between two coins of currencies. */
const HAND_IMPACT = 0.03;
const HAND_STEADY_IMPACT = 0.01;
/**
 * While pool and market disagree on a price, a rebalance waits this long with its swap. A pool somebody pushed is back
 * by then; if they still disagree, it is the market price of a token hardly anybody trades that is off, and the pool's
 * own one counts (else the money would lie in the wallet for ever).
 */
const MARKET_DOUBT_MS = 60 * 60_000;
/**
 * A reward is asked for this often while the swap services are silent; then it stays in the wallet and the job goes on.
 * That is twice with a pause of minutes in between (three quick tries each): the swap into the ratio needs the same
 * services, so waiting for them once costs the position nothing.
 */
const REWARD_TRIES = 6;
/** A protection's price from Jupiter is at most this old. */
const GUARD_PRICE_MAX_AGE_MS = 8_000;
/** A range table (APR and net APR by width) counts this long. */
const RANGE_TABLE_MS = 10 * 60_000;
/** One that could not be reckoned is tried again after this. */
const RANGE_RETRY_MS = 2 * 60_000;
const DAY_MS = 86_400_000;
const YEAR_SECONDS = 31_536_000;
/** Most SOL a transaction of the bot may cost beyond SOL it puts into a position (fees and rents). */
const MAX_SOL_COST = 100_000_000n;
const RAYDIUM_OWN_BYTES = 281 + 480 + 170 + 2 * 128;
/** The accounts of a new position together (its data, the NFT and its token account), with the rent's 128 bytes for the second and third. */
const OWN_ACCOUNT_BYTES: Record<ClmmDex, number> = { orca: 216 + 450 + 170 + 2 * 128, raydium: RAYDIUM_OWN_BYTES, byreal: RAYDIUM_OWN_BYTES, pancake: RAYDIUM_OWN_BYTES };
/** Orca lays the rent of the position's two ticks into its account (measured 12/2026; it comes back too). */
const ORCA_TICK_RENT = 1_508_440n;
const SLIPPAGE_BPS = 50;
/** A withdrawal must bring at least the amounts at ±0.5 % price, less this share. */
const WITHDRAW_PRICE_BAND = 25n; // in 1/10000 of the square root price: ±0.25 % ≈ ±0.5 % price
const HISTORY_MAX = 30;
const RETRY_MINUTES = [5, 15, 30, 60];
/** … and of an exit: the money should get out soon (a protection fired). */
const EXIT_RETRY_MINUTES = [1, 2, 5, 15];
/** A failed step is tried again after these pauses (a node that did not answer, a price that moved) before it pauses. */
const QUICK_RETRY_MS = [3_000, 10_000];
/** After a transaction of the app a node may still show the position before it: no look for foreign changes that long. */
const OWN_TX_SETTLE_MS = 120_000;
/**
 * A swap moves the price, so the first deposit rarely takes everything: a rest worth at least this share of what went
 * in (in 1/10000) is swapped into the ratio and put in too, at most `MAX_TOP_UPS` times.
 */
const TOP_UP_SHARE_BPS = 50;
const MAX_TOP_UPS = 2;
const VIEW_MAX_AGE_MS = 60_000;
/** A position leaves the app once two readings this far apart do not find it any more: a node may be behind, or overloaded. */
const GONE_APART_MS = 20_000;
/** The search for the wallet's positions that did not get an answer comes again after this, then twice as long, up to the second. */
const SEARCH_RETRY_MS = [60_000, 15 * 60_000] as const;
/** Per wallet: its newest transaction when its positions were last searched for (ChainMark). */
const SOLANA_MARK_KEY = 'solanaStand';
/** A position that could not be read is read again for the page after this time at the earliest. */
const READ_RETRY_MS = 15_000;
/** Meteora's preset parameters (v2), kept a week: the bin steps and base fees pairs are made from. */
const PRESETS_KEY = 'meteoraPresets';
const PRESETS_MAX_AGE_MS = 7 * 86_400_000;
/** Read again at most once a day when no pair of a bin step was found (a preset added since). */
const PRESETS_RETRY_MS = 86_400_000;
/** The presets are numbered from 0 with few gaps (394 on 19.12.2026): read in pages until a page has none. */
const PRESET_PAGE = 50;
const PRESET_PAGES = 40;
/** A pool with more than this many times DefiLlama's TVL is another one than the finder's (with less: emptied since). */
const DEPTH_TVL_FACTOR = 4;
/** Pools with less money in them are not offered (the one asked for is, with what is left in it). */
const MIN_OFFER_USD = 1_000;
/** Pools of a token (or a pair) asked for at each DEX, its largest. */
const POOLS_OF_TOKEN = 50;
/** Which pools Byreal has is asked again after so long. */
const BYREAL_FOR_MS = 5 * 60_000;
/** Bins each side of the active one whose median liquidity counts as the liquidity at the price. */
const DEPTH_BINS_EACH_SIDE = 2;
/** USDC: what a pair without a dollar token is sold into. */
export const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
/** What a job is called in the ledger. */
const JOB_NAMES: Record<SolanaJob['kind'], string> = { rebalance: 'Rebalance', compound: 'Compound', exit: 'Auflösen', create: 'Anlegen', increase: 'Erhöhen' };
/** The prices of the finder's Solana pools are asked for together, at most this often. */
const WARM_PRICES_MS = 30_000;
/** After a failed reading of the tokens on screen the next try waits. */
const MINTS_RETRY_MS = 60_000;

/** As on the EVM chains: "Aus" leaves the position alone, "Nur beobachten" tells when it leaves its range. */
export type SolanaPositionMode = 'aus' | 'beobachten' | 'automatisch';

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
  /** The swap buys SOL for the job's fees and rents (what it brings does not go into the budget). */
  forSol?: boolean;
  /** An exit's swap into a dollar token the pair does not have: what it brings (dollars), beside the budget. */
  dollars?: number;
  /** A swap into the ratio of a new range: the pool's price right before it (raw B per raw A). */
  price?: number;
  /** Other tokens the transaction brings into the wallet (rewards not in the pair; raw, as text). */
  gained?: Record<string, string>;
  /**
   * Pool without SOL: what the transaction changes the wallet's SOL by (fees and rents, or SOL bought; lamports). The rent
   * of the position's own accounts is never in it, nor in `changeA`/`changeB`: it comes back when the position is closed.
   */
  sol?: string;
  /** Pool with SOL: its side. */
  solSide?: 'A' | 'B';
  at: number;
}

/** Where the pool switcher moves a position to: a pool of the same pair on a DEX of the app. */
export interface SolanaMove {
  dex: SolanaDex;
  pool: string;
  /** Token A of the pool (another DEX may have the pair the other way round). */
  mintA: string;
  /** "Raydium 0,04 %". */
  name: string;
  /** Its price when the move was looked at (whole B per whole A, as stored): the one the new position is put around. */
  price?: number;
}

export interface SolanaJob {
  kind: 'rebalance' | 'compound' | 'create' | 'increase' | 'exit';
  /** Increase: what the position was worth before (dollars). */
  valueBefore?: number;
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
  /** Create and increase: what the job took out of the wallet so far (raw A and B, swaps and fees included; − brought). */
  spentA?: string;
  spentB?: string;
  /** Signature of the last deposit. */
  lastSignature?: string;
  /** Rewards in other tokens than the pair's the withdraw brought, still to be swapped (raw, as text). */
  rewards?: Record<string, string>;
  /** How often the reward in hand found the swap services silent. */
  rewardTries?: number;
  /** Since when no offer for the swap into the ratio was good enough (told once). */
  refusedSince?: number;
  refusedTold?: boolean;
  /** The swap into the ratio costs too much now: the job waits for a better moment (src/swap-guard.ts). */
  swapDoubt?: KeptDoubt;
  /** The user goes on with the pool's price although others name another one: an offer that is good against it counts. */
  ownPrice?: true;
  /** "Range automatisch": the width chosen for this job (0: none could be chosen, the slot's own counts). */
  autoPercent?: number;
  /** SOL for the fees was bought from the budget (at most once a job). */
  solBought?: boolean;
  /** Exit: the token (mint: one of the pair, or a dollar token) everything is swapped into; undefined: both stay. */
  to?: string;
  /** Exit into a dollar token the pair does not have: dollars the swaps brought so far, and sides that stay as they are. */
  dollars?: number;
  kept?: ('A' | 'B')[];
  /** Exit: dollars of one raw unit of A and B as last read, for the result when the app was restarted in between. */
  unitUsd?: { a: number; b: number };
  /** Exit: why (a protection fired), for the log. */
  reason?: string;
  /**
   * Exit: what it takes out goes into this pool (the pool switcher): the slot keeps its settings and history and moves
   * on with a `create`, which keeps it here too (it is then no opening of the user).
   */
  move?: SolanaMove;
  /** The pool the position came from: if the new one does not take it, it goes back in there (once). */
  back?: SolanaMove;
  /**
   * What opens a new range: the pool's prices it may put money around, the one it began at or one further off that others
   * confirmed, up to where its own swaps moved it (src/price-trust.ts). Unset: the next one it looks at. `doubt`: they do
   * not confirm it, the job waits.
   */
  prices?: TrustedPrices;
  doubt?: KeptDoubt;
}

/** What an exit is asked for with: into one token, or into another pool (`move`, with the pool it came from). */
export interface SolanaExitAsk {
  to?: string;
  reason?: string;
  move?: SolanaMove;
  back?: SolanaMove;
}

/** A move that was looked at (`lookAtMove`): the pools, and what it costs beside the swap. */
export interface SolanaMoveLook {
  move: SolanaMove;
  back: SolanaMove;
  /** Transactions, and the rent of tick or bin arrays that do not exist yet (it stays there). */
  lamports: bigint;
  /** Swap fee of the new pool (millionths). */
  feePips: number;
}

/** What putting money in took out of the wallet (raw A and B, swaps, fees and lasting rents included), and what arrived. */
export interface SolanaPutIn {
  at: number;
  open?: boolean;
  spentA: string;
  spentB: string;
  usedA: string;
  usedB: string;
}

export interface SolanaSlot {
  id: string;
  dex: SolanaDex;
  pool: string;
  /** NFT mint of the position ('' while a new one is being opened). */
  mint: string;
  /** Token account holding the NFT, if not the associated one. */
  nftAccount?: string;
  /** Its tokens as last read. */
  pair?: KnownPair;
  mode: SolanaPositionMode;
  /** ± percent around the price of a new range. */
  rangePercent: number;
  /** A range of its own width below and above the price ("Manuell"; `rangePercent` is then the ± that earns the same). */
  rangeBelow?: number;
  rangeAbove?: number;
  /** The width with the best net APR at each rebalance (`rangePercent` when it cannot be reckoned). */
  autoRange?: boolean;
  /** Seconds the price must stay outside the range before a rebalance. */
  waitSeconds: number;
  /** Hours between compounds (0: never). */
  compoundHours: number;
  /** Compounds when the earnings reach the best point for the fees instead (`compoundHours` without prices). */
  compoundAuto?: boolean;
  addedAt: number;
  lastCompoundAt?: number;
  /** Since when the price is outside the range. */
  outSince?: number;
  /** "Nur beobachten": told that it is out (once until it is back). */
  outTold?: boolean;
  /** The pool's price is far beyond the range and others do not confirm it: the bot leaves the position as it is. */
  doubt?: KeptDoubt;
  /** The swap of a rebalance would cost too much now: the bot leaves the position as it is (src/swap-guard.ts). */
  swapDoubt?: KeptDoubt;
  /** Raw amounts the bot kept after its last deposit (they go into the next one). */
  leftoverA?: string;
  leftoverB?: string;
  /** When rebalances of the last 24 hours were done (for the daily limit). */
  rebalances?: number[];
  /** When the user was told that the daily limit holds the bot back (once a day). */
  limitToldAt?: number;
  /** The job waits for SOL in the wallet since (told once). */
  solShortSince?: number;
  /** Closing the position was asked for while a job ran: it starts once that is done. */
  exitAsked?: SolanaExitAsk;
  failures?: number;
  retryAt?: number;
  lastError?: string;
  job?: SolanaJob;
  history: SolanaHistoryEntry[];
  /** Value over time, for profit and loss (since 1.63.0); it goes on through rebalances and moves. */
  stats?: Stats;
  /**
   * The user put money in or took some out when the position was worth this much (dollars): the difference to the next
   * value is that money, no profit or loss.
   */
  flowFrom?: number;
  /** That money was the position's earnings (collected): just holding would not have it. */
  flowEarned?: boolean;
  /** Fees and rents paid in SOL beside the pair and not booked yet (lamports, + paid). */
  costs?: string;
  /** Money the user put in with the app, not booked yet: opening the position (`open`) or adding to it. */
  putIn?: SolanaPutIn;
  /** What the swaps of the last rebalances cost, as a share (running average, src/range-economics.ts). */
  swapShare?: number;
  /** A reading did not find it any more, then (ms): closed or sent away outside the app. */
  goneAt?: number;
}

/** What the user has set for a position, apart from whether the bot may act on it. */
const SLOT_CHOICES = ['rangePercent', 'rangeBelow', 'rangeAbove', 'autoRange', 'waitSeconds', 'compoundHours', 'compoundAuto'] as const;
type SlotChoices = Pick<SolanaSlot, (typeof SLOT_CHOICES)[number]>;
const choicesOf = (slot: SlotChoices): SlotChoices => Object.fromEntries(SLOT_CHOICES.map((key) => [key, slot[key]])) as unknown as SlotChoices;

/** What comparing the app with the chain changed (`SolanaPositions.compare`). */
export interface SolanaComparison {
  /** Positions of the wallet the app did not have: in it now, in "Nur beobachten". */
  added: string[];
  /** Positions closed or sent away elsewhere: out of the app. */
  gone: string[];
  problems: string[];
  /** Nobody answered, or not for everything. */
  failed: boolean;
  /** The search ran out of time: the next one goes on there (Meteora). */
  partial: boolean;
}

/** A Solana position that left the app, with its record: its result stays in the total. */
export interface SolanaEnded {
  id: string;
  dex: SolanaDex;
  pool: string;
  mint: string;
  /** "SOL/USDC (Orca, Solana)". */
  label: string;
  endedAt: number;
  reason: string;
  stats: Stats;
  /** For the position that goes on for it (opened anew elsewhere): its history and what the user had set. */
  history?: SolanaHistoryEntry[];
  set?: SlotChoices;
}

/** Percent below and above the price. */
export interface RangeWidth {
  below: number;
  above: number;
}

/** What a new position in a pool gets and costs, looked at before anything is sent. */
export interface SolanaCreateLook {
  /** Price of A in B now and the ends of the range as it will be (whole ticks or bins), and those in percent. */
  price: number;
  lower: number;
  upper: number;
  real: RangeWidth;
  /** Meteora: the bins it gets, and whether the wish was wider than a position reaches. */
  bins?: number;
  capped: boolean;
  /** Rent of the pool's arrays this range still needs (how many): it stays with the pool for good. */
  lost: bigint;
  missing: number;
  /** Rent of the position's own accounts: comes back when it is closed. */
  rent: bigint;
  /** SOL the wallet must keep for all of it, with a reserve for the fees of later steps when SOL is one of the tokens. */
  keep: bigint;
  /** Dollars per SOL and per shown token, where known. */
  solUsd?: number;
  usdA?: number;
  usdB?: number;
}

export interface TokenSide {
  mint: string;
  symbol: string;
  decimals: number;
  program: string;
  /** Shown amount = amount × this (Token-2022 `ScaledUiAmount`); prices are per shown token. */
  uiMultiplier?: number;
  /** The token keeps a part of every transfer. */
  transferFee?: TransferFee;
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
  /** Rent that lies in the position's own accounts (lamports): it comes back when the position is closed. */
  rentLamports?: bigint;
  /** The same in dollars, with a price of SOL. */
  rentUsd?: number;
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
  /** Meteora: width of a bin in hundredths of a percent. */
  binStep?: number;
  tvlUsd: number;
  /** Meteora: no price for either token, so what the pool holds is not known (`tvlUsd` is 0). */
  unpriced?: boolean;
  /** The pool that was asked for (`SolanaPoolHint`): its fee and bin step, and no other pool closer to its TVL. */
  wanted?: boolean;
  /**
   * Orca shows a warning at it because it has not rated one of the tokens: said in the form. It is no word about the pool:
   * on 31.12.2026 it stood at those of the real TAO, LINK, UNI and AAVE, too, and at 443 of 1,352.
   */
  unrated?: boolean;
  /** Orca's "Splash" pools: every position there is for all prices, the program takes no other. Never offered either. */
  splash?: boolean;
  /** What the last day's fees (the LPs' part) and Raydium's rewards bring over the TVL, per year (%). */
  apr?: number;
  /** Fees of the last day for the LPs, in dollars (without what the protocol keeps). */
  feesUsd1d?: number;
  /** What was traded in it on the last day, by the DEX's own count. */
  volumeUsd1d?: number;
  /** The mean of a day over the last 7. */
  weekUsd?: number;
  /** What lies in it, in whole tokens (before the factor of a scaled one), where the DEX says so. */
  held?: [number, number];
  /** Its price: so many of B for one of A, counted the way `held` is. */
  rate?: number;
  /** Meteora counts `held` and `rate` as wallets show them, with that factor (31.12.2026: NVDAx, SPYx, MU, SKHY). */
  heldAsShown?: boolean;
  /** When the pool was made (ms), where the DEX says so. */
  createdAt?: number;
  /** The token programs of A and B: only a Token-2022 token can keep a part of a transfer. */
  programs?: [string, string];
  logoA?: string;
  logoB?: string;
}

/** A pool as the finder lists it, or why the app opens no position in it (then with what is known of it). */
export interface SolanaPoolFound {
  pool: SolanaDirectoryPool;
  refused?: Refusal;
}

/** What lies at an address of Solana (the search of the pool finder). */
export interface SolanaPlace {
  /** `account`: a DEX's, but no pool, or an NFT (positions are either). `other`: a wallet, or a program the app does not know. */
  kind: 'pool' | 'token' | 'account' | 'other' | 'nothing';
  /** The DEX the pool or the account belongs to. */
  dex?: SolanaDex;
  /** The pool, or the token's. */
  pools: SolanaPoolFound[];
  /** The DEXes that do not answer just now: what they know is missing. */
  silent: SolanaDex[];
}

/** What the bot reckons for "Compound automatisch" at a position. */
export interface SolanaCompoundLook {
  targetUsd: number;
  earnedUsd: number;
}

/** Why the bot does not rebalance a position that is out of range right now. */
export type SolanaHold = 'limit' | 'guard' | 'price' | 'swap';

export class SolanaPositionError extends Error {}

/** The app puts no money into this pool, and `why` is the reason in one sentence (shutBecause). */
export class ShutPoolError extends SolanaPositionError {
  constructor(readonly why: string) {
    super(`${why} Die App zahlt dort nicht ein.`);
  }
}

/** Why the app opens no position in a pool, whatever else speaks for it: it knows no range. */
export function shutBecause({ dex, splash }: Pick<SolanaPoolOffer, 'dex' | 'splash'>): string | undefined {
  return splash ? `In einem Splash-Pool von ${DEX_NAMES[dex]} gilt jede Position für alle Preise: Eine Range gibt es dort nicht.` : undefined;
}

/** The wallet has too little SOL for the next transaction: no failure, the job waits until SOL is there. */
export class SolanaShortOfSol extends SolanaPositionError {}

/** No offer for a swap is good enough: the tokens wait in the wallet for a better one. */
class SolanaPoorOffer extends SolanaPositionError {}

interface MintInfo {
  program: string;
  decimals: number;
  /** Factor of the amounts wallets show (Token-2022 `ScaledUiAmount`, e.g. xStocks after dividends). */
  uiMultiplier?: number;
  /** Why the app does not put this token into a position (transfer hook, a high transfer fee). */
  blocked?: string;
  /** Part of every transfer the token keeps (Token-2022 transfer fee), in hundredths of a percent, and its cap in units. */
  transferFee?: TransferFee;
  /** Until when this reading counts, where the token's owner can change the fee. */
  goodUntil?: number;
}

export interface TransferFee {
  bps: number;
  max: bigint;
}

const TRANSFER_FEE_MAX_AGE_MS = 10 * 60_000;

/** What arrives of a transfer (the program rounds its fee up). */
export function afterTransferFee(amount: bigint, fee: TransferFee | undefined): bigint {
  if (!fee || amount <= 0n) return amount;
  const taken = (amount * BigInt(fee.bps) + 9_999n) / 10_000n;
  return amount - (taken < fee.max ? taken : fee.max);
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
      // the fee of now and the one that follows it (two epochs after a change): the higher one counts
      const bps = Math.max(view.getUint16(body + 88, true), view.getUint16(body + 106, true));
      const older = view.getBigUint64(body + 80, true);
      const newer = view.getBigUint64(body + 98, true);
      if (bps > 0) info.transferFee = { bps, max: older > newer ? older : newer };
      if (bps > MAX_TRANSFER_FEE_BPS) info.blocked = `Der Token nimmt ${percentText(bps / 100)} % bei jedem Transfer`;
      info.goodUntil = nowMs + TRANSFER_FEE_MAX_AGE_MS;
    }
    if (type === 0 && length === 0) break;
    at = body + length;
  }
  return info;
}

/** The pool's own price: raw token B per raw token A. */
function poolRatio(pool: SolanaPool): number {
  return pool.dex === 'meteora' ? binPrice(pool.pair.activeId, pool.pair.binStep) : (Number(pool.sqrtPrice) / 2 ** 64) ** 2;
}

/**
 * What a rebalance loses to the tokens' transfer fees, as if the swap of half the position cost it: that half's token
 * is moved out of the pool, swapped and paid in again.
 */
function transferPips(pool: SolanaPool, mints: Map<string, MintInfo>): number {
  return [pool.mintA, pool.mintB].reduce((sum, mint) => sum + 3 * 100 * (mints.get(mint)?.transferFee?.bps ?? 0), 0);
}

/** Minimum amounts of a withdrawal: the amounts at the price ± a band, the smaller one of each token, as they arrive. */
export function withdrawMinimums(pool: ClmmPool, position: ClmmPosition, fees: { a?: TransferFee; b?: TransferFee } = {}): { a: bigint; b: bigint } {
  const lower = sqrtPriceAtTick(position.tickLower, pool.dex);
  const upper = sqrtPriceAtTick(position.tickUpper, pool.dex);
  const low = (pool.sqrtPrice * (10_000n - WITHDRAW_PRICE_BAND)) / 10_000n;
  const high = (pool.sqrtPrice * (10_000n + WITHDRAW_PRICE_BAND)) / 10_000n;
  const atLow = amountsForLiquidity(low, lower, upper, position.liquidity, false);
  const atHigh = amountsForLiquidity(high, lower, upper, position.liquidity, false);
  const a = atLow.a < atHigh.a ? atLow.a : atHigh.a;
  const b = atLow.b < atHigh.b ? atLow.b : atHigh.b;
  // one in a thousand less for the rounding of the programs
  return { a: afterTransferFee(a - a / 1000n, fees.a), b: afterTransferFee(b - b / 1000n, fees.b) };
}

function loadMints(text: string | undefined): string[] {
  try {
    const parsed = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string' && isSolanaAddress(entry)) : [];
  } catch {
    return [];
  }
}

/** The name a token of the position had when it was read before: Jupiter does not always answer. */
function symbolBefore(slot: SolanaSlot, mint: string): string | undefined {
  const pair = knownPair(slot.pair);
  return pair?.symbols[pair.addresses.indexOf(mint)];
}

/**
 * Parses the stored slots; broken entries are left out. Positions from before 1.58.0 have no waiting time: automatic
 * ones keep the ten minutes the user switched them on with, the others get the default. Their compound of every 24
 * hours (the default then) becomes "automatisch", as on the EVM chains; other hours and "aus" stay.
 */
export function loadSlots(text: string | undefined): SolanaSlot[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as SolanaSlot[];
    if (!Array.isArray(list)) return [];
    const slots = list.filter(
      (slot) => slot && typeof slot.id === 'string' && isSolanaDex(slot.dex) && isSolanaAddress(slot.pool),
    );
    for (const slot of slots) {
      if (Number.isFinite(slot.waitSeconds)) continue;
      slot.waitSeconds = slot.mode === 'automatisch' ? OLD_WAIT_SECONDS : DEFAULT_WAIT_SECONDS;
      if (slot.compoundAuto === undefined && slot.compoundHours === DEFAULT_COMPOUND_HOURS) slot.compoundAuto = true;
    }
    return slots;
  } catch {
    return [];
  }
}

function loadEnded(text: string | undefined): SolanaEnded[] {
  try {
    const parsed = JSON.parse(text ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as SolanaEnded[]).filter((entry) => entry && typeof entry.id === 'string' && Array.isArray(entry.stats?.samples) && entry.stats.samples.length > 0);
  } catch {
    return [];
  }
}

function big(text: string | undefined): bigint {
  return text && /^-?\d+$/.test(text) ? BigInt(text) : 0n;
}

/** What a pool's two vaults hold, raw; undefined if one of them could not be read (that is not an empty pool). */
function vaultAmounts(a: RawAccount | undefined, b: RawAccount | undefined): readonly [bigint, bigint] | undefined {
  const [amountA, amountB] = [a, b].map((account) => (account && isTokenProgram(account.owner) ? parseTokenAccount(account.data)?.amount : undefined));
  return amountA !== undefined && amountB !== undefined ? [amountA, amountB] : undefined;
}

/**
 * Dollars per whole token B of a pool from its TVL: what it holds, A at the pool's price (whole B per whole A), makes
 * up the TVL.
 */
function usdFromTvl(tvlUsd: number | undefined, held: readonly [bigint, bigint] | undefined, decimalsA: number, decimalsB: number, priceAB: number): number | undefined {
  if (!held || !tvlUsd || !(tvlUsd > 0) || !(priceAB > 0)) return undefined;
  const inB = (Number(held[0]) / 10 ** decimalsA) * priceAB + Number(held[1]) / 10 ** decimalsB;
  return inB > 0 ? tvlUsd / inB : undefined;
}

function positive(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** Pool offers of Raydium's API (concentrated pools of a mint), and of PancakeSwap's, which writes them as Raydium does but names so many of A for one of B. */
export function parseRaydiumPools(json: unknown): SolanaPoolOffer[] {
  const data = (json as { data?: { data?: unknown } | unknown[] } | undefined)?.data;
  const list = Array.isArray(data) ? data : data?.data;
  if (!Array.isArray(list)) return [];
  const out: SolanaPoolOffer[] = [];
  for (const entry of list as Record<string, any>[]) {
    const dex = raydiumDexOf(String(entry?.programId));
    if (!dex || !isSolanaAddress(entry.id)) continue;
    const a = entry.mintA ?? {};
    const b = entry.mintB ?? {};
    if (!isSolanaAddress(a.address) || !isSolanaAddress(b.address)) continue;
    // Raydium's numbers count the whole swap fee; the protocol and the fund keep a part of it (in millionths)
    const kept = (Number(entry.config?.protocolFeeRate) + Number(entry.config?.fundFeeRate)) / 1_000_000;
    const share = kept >= 0 && kept < 1 ? 1 - kept : LP_FEE_SHARE[dex];
    const feeApr = Number(entry.day?.feeApr ?? entry.day?.apr);
    const more = Math.max(0, Number(entry.day?.apr) - feeApr);
    const rewardApr = Number.isFinite(more) ? more : 0;
    const volumeFee = Number(entry.day?.volumeFee);
    const [feeRate, tvlUsd] = [Math.round(Number(entry.feeRate ?? 0) * 1_000_000), Number(entry.tvl ?? 0)];
    if (!Number.isFinite(feeRate) || !Number.isFinite(tvlUsd)) continue;
    out.push({
      dex,
      address: entry.id,
      mintA: a.address,
      mintB: b.address,
      symbolA: coinName(a),
      symbolB: coinName(b),
      feeRate,
      tvlUsd,
      apr: Number.isFinite(feeApr) ? feeApr * share + rewardApr : undefined,
      feesUsd1d: Number.isFinite(volumeFee) ? volumeFee * share : undefined,
      volumeUsd1d: finiteOf(entry.day?.volume),
      weekUsd: overWeek(entry.week?.volume),
      ...holdings([entry.mintAmountA, entry.mintAmountB], [a, b]),
      ...priceIn(dex === 'pancake' ? 1 / Number(entry.price) : entry.price),
      logoA: typeof a.logoURI === 'string' ? a.logoURI : undefined,
      logoB: typeof b.logoURI === 'string' ? b.logoURI : undefined,
    });
  }
  return out;
}

/** PancakeSwap answers with at most so many pools at once. */
export const PANCAKE_PAGE = 100;
/** A page of the list of Raydium's pools, or of PancakeSwap's; the most money first. */
export const raydiumListUrl = (dex: 'raydium' | 'pancake', size: number, page = 1): string =>
  `${dex === 'pancake' ? PANCAKE_API : 'https://api-v3.raydium.io'}/pools/info/list?poolType=concentrated&poolSortField=${dex === 'pancake' ? 'default&order' : 'liquidity&sortType'}=desc&pageSize=${size}&page=${page}`;
const PANCAKE_API = 'https://sol-explorer.pancakeswap.com/api/cached/v1';

/** Their pools of a token, or of two. */
const raydiumMintUrl = (dex: 'raydium' | 'pancake', mints: readonly string[], size: number): string =>
  dex === 'pancake'
    ? `${PANCAKE_API}/pools/info/mint?${mints.map((mint, at) => `token${at}=${mint}&`).join('')}poolType=concentrated&poolSortField=default&order=desc&pageSize=${size}&page=1`
    : `https://api-v3.raydium.io/pools/info/mint?${mints.map((mint, at) => `mint${at + 1}=${mint}&`).join('')}poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=${size}&page=1`;

type ReadAccounts = (addresses: string[]) => Promise<({ owner: string; data: Uint8Array } | undefined)[]>;
/**
 * Pools as the chain describes them: what lies in them, their price and their fee, but not what was traded and nobody's
 * count of the money (`tvlUsd` is 0). One whose vaults or fee are not readable is left out: nothing is known of it.
 */
export async function chainOffers(pools: readonly ClmmPool[], read: ReadAccounts): Promise<SolanaPoolOffer[]> {
  const wanted = [...new Set(pools.flatMap(({ vaultA, vaultB, config, feeRate }) => [vaultA, vaultB, ...(feeRate === undefined ? [config] : [])]))];
  const accounts = wanted.length ? await read(wanted) : [];
  const at = new Map(wanted.map((address, index) => [address, accounts[index]]));
  const held = (vault: string): number | undefined => {
    const account = at.get(vault);
    const amount = account && isTokenProgram(account.owner) ? parseTokenAccount(account.data)?.amount : undefined;
    return amount === undefined ? undefined : Number(amount);
  };
  return pools.flatMap((pool) => {
    const [a, b, config] = [held(pool.vaultA), held(pool.vaultB), at.get(pool.config)];
    if (a === undefined || b === undefined || pool.decimalsA === undefined || pool.decimalsB === undefined || (pool.feeRate === undefined && !config)) return [];
    return [
      {
        dex: pool.dex,
        address: pool.address,
        mintA: pool.mintA,
        mintB: pool.mintB,
        symbolA: '',
        symbolB: '',
        feeRate: pool.feeRate ?? parseRaydiumFeeRate(config!.data),
        tvlUsd: 0,
        held: [a / 10 ** pool.decimalsA, b / 10 ** pool.decimalsB],
        ...priceIn(priceOfSqrt(pool.sqrtPrice, pool.decimalsA, pool.decimalsB)),
      },
    ];
  });
}

/**
 * Byreal's pools among the accounts of its program. Its own server turns some countries away (the United States, where the
 * directory is made), and DexScreener does not know it: so which pools there are says the chain itself.
 */
export function byrealPoolsIn(accounts: readonly { address: string; data: Uint8Array }[]): ClmmPool[] {
  return poolsIn('byreal', accounts);
}

/** Those of these accounts that are pools of the DEX. */
function poolsIn(dex: RaydiumDex, accounts: readonly { address: string; data: Uint8Array }[]): ClmmPool[] {
  return accounts.flatMap(({ address, data }) => {
    try {
      return [parseClmmPool(dex, address, data)];
    } catch {
      return [];
    }
  });
}

const finiteOf = (value: unknown): number | undefined => (value !== undefined && value !== null && Number.isFinite(Number(value)) ? Number(value) : undefined);
const overWeek = (volume: unknown): number | undefined => (finiteOf(volume) === undefined ? undefined : Number(volume) / 7);
const priceIn = (raw: unknown): Pick<SolanaPoolOffer, 'rate'> => (Number(raw) > 0 && Number.isFinite(Number(raw)) ? { rate: Number(raw) } : {});
/** What the DEX says lies in a pool, and whose programs move it. */
function holdings(amounts: readonly [unknown, unknown], tokens: readonly [{ programId?: unknown }, { programId?: unknown }]): Pick<SolanaPoolOffer, 'held' | 'programs'> {
  const [a, b] = amounts.map(finiteOf);
  const [programA, programB] = tokens.map(({ programId }) => programId);
  return {
    ...(a !== undefined && b !== undefined ? { held: [a, b] } : {}),
    ...(typeof programA === 'string' && typeof programB === 'string' ? { programs: [programA, programB] } : {}),
  };
}

/** The coin as the app names it: SOL is wrapped in every pool, and "WSOL" would look like another coin. */
function coinName(token: { address: string; symbol?: unknown }): string {
  return token.address === WSOL_MINT ? 'SOL' : String(token.symbol ?? token.address.slice(0, 4));
}

/** From this tick spacing on Orca's program takes only positions over all prices (its FULL_RANGE_ONLY_TICK_SPACING_THRESHOLD). */
const ORCA_ALL_PRICES = 32_768;

/** Pool offers of Orca's API (whirlpools of a mint). */
export function parseOrcaPools(json: unknown): SolanaPoolOffer[] {
  const list = (json as { data?: unknown[] })?.data;
  if (!Array.isArray(list)) return [];
  const out: SolanaPoolOffer[] = [];
  for (const entry of list as Record<string, any>[]) {
    if (!isSolanaAddress(entry?.address)) continue;
    const a = entry.tokenA ?? {};
    const b = entry.tokenB ?? {};
    if (!isSolanaAddress(a.address) || !isSolanaAddress(b.address)) continue;
    // Orca's numbers count the whole swap fee; the protocol keeps a part of it (in 1/10000)
    const kept = Number(entry.protocolFeeRate) / 10_000;
    const share = kept >= 0 && kept < 1 ? 1 - kept : LP_FEE_SHARE.orca;
    const yieldOverTvl = Number(entry.stats?.['24h']?.yieldOverTvl ?? entry.yieldOverTvl);
    const [feeRate, tvlUsd] = [Number(entry.feeRate ?? 0), Number(entry.tvlUsdc ?? 0)];
    if (!Number.isFinite(feeRate) || !Number.isFinite(tvlUsd)) continue;
    const whole = (raw: unknown, token: { decimals?: unknown }) => (raw === undefined ? undefined : Number(raw) / 10 ** Number(token.decimals));
    out.push({
      dex: 'orca',
      address: entry.address,
      mintA: a.address,
      mintB: b.address,
      symbolA: coinName(a),
      symbolB: coinName(b),
      feeRate,
      tvlUsd,
      apr: finiteOf(yieldOverTvl * 365 * 100 * share),
      feesUsd1d: finiteOf(yieldOverTvl * tvlUsd * share),
      volumeUsd1d: finiteOf(entry.stats?.['24h']?.volume ?? undefined),
      weekUsd: overWeek(entry.stats?.['7d']?.volume ?? undefined),
      ...holdings([whole(entry.tokenBalanceA, a), whole(entry.tokenBalanceB, b)], [a, b]),
      ...priceIn(entry.price),
      logoA: typeof a.imageUrl === 'string' ? a.imageUrl : undefined,
      logoB: typeof b.imageUrl === 'string' ? b.imageUrl : undefined,
      ...(entry.hasWarning ? { unrated: true } : {}),
      ...(entry.poolType === 'splashpool' || Number(entry.tickSpacing) >= ORCA_ALL_PRICES ? { splash: true } : {}),
    });
  }
  return out;
}

const METEORA_POOLS = 'https://dlmm.datapi.meteora.ag/pools';
/**
 * A page of Meteora's own list of its pools, the most money first; `filter` is what it lets through ("tvl>100",
 * "token_x=… && token_y=…"). It allows 300 calls a minute and any page to ask; the service before, dlmm-api.meteora.ag,
 * answers 404.
 */
export const meteoraListUrl = (filter: string, size: number, page = 1): string => `${METEORA_POOLS}?page=${page}&page_size=${size}&sort_by=${encodeURIComponent('tvl:desc')}&filter_by=${encodeURIComponent(filter)}`;

/** What each DEX says of one pool. */
const POOL_URL: Record<Exclude<SolanaDex, 'byreal'>, (address: string) => string> = {
  orca: (address) => `https://api.orca.so/v2/solana/pools/${address}`,
  raydium: (address) => `https://api-v3.raydium.io/pools/info/ids?ids=${address}`,
  meteora: (address) => `${METEORA_POOLS}/${address}`,
  pancake: (address) => `${PANCAKE_API}/pools/info/ids?ids=${address}`,
};

/** The filters of its list for a pair: the program puts the tokens in either order. */
const ofPair = (mintA: string, mintB: string): string[] => [`token_x=${mintA} && token_y=${mintB}`, `token_x=${mintB} && token_y=${mintA}`];

/** Pool offers of its list, where an answer without one is no answer. */
function meteoraList(json: unknown): SolanaPoolOffer[] {
  if (!Array.isArray((json as { data?: unknown } | undefined)?.data)) throw new Error('Meteora: unerwartete Antwort');
  return parseMeteoraPools(json);
}

/**
 * Pool offers of Meteora's API. Checked on 31.12.2026 with the accounts of its 3,517 pools with money: bin step, base fee
 * and the order of the tokens are the same in all of them, what lies in the 500 largest too, and `fees` is what the LPs
 * got (nine tenths of what was paid).
 */
export function parseMeteoraPools(json: unknown): SolanaPoolOffer[] {
  const list = (json as { data?: unknown[] })?.data;
  if (!Array.isArray(list)) return [];
  const out: SolanaPoolOffer[] = [];
  for (const entry of list as Record<string, any>[]) {
    if (!isSolanaAddress(entry?.address)) continue;
    const a = entry.token_x ?? {};
    const b = entry.token_y ?? {};
    if (!isSolanaAddress(a.address) || !isSolanaAddress(b.address)) continue;
    const [binStep, feeRate, tvlUsd] = [Number(entry.pool_config?.bin_step), Math.round(Number(entry.pool_config?.base_fee_pct) * 10_000), Number(entry.tvl ?? 0)];
    if (!(binStep > 0) || !Number.isFinite(feeRate) || !Number.isFinite(tvlUsd)) continue;
    const feesUsd1d = finiteOf(entry.fees?.['24h'] ?? undefined);
    const createdAt = finiteOf(entry.created_at ?? undefined);
    out.push({
      dex: 'meteora',
      address: entry.address,
      mintA: a.address,
      mintB: b.address,
      symbolA: coinName(a),
      symbolB: coinName(b),
      feeRate,
      binStep,
      tvlUsd,
      apr: feesUsd1d !== undefined && tvlUsd > 0 ? (feesUsd1d / tvlUsd) * 36_500 : undefined,
      feesUsd1d,
      volumeUsd1d: finiteOf(entry.volume?.['24h'] ?? undefined),
      ...holdings([entry.token_x_amount ?? undefined, entry.token_y_amount ?? undefined], [a, b]),
      ...priceIn(entry.current_price),
      heldAsShown: true,
      ...(createdAt ? { createdAt } : {}),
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
  /** DexScreener's prices, per stored token (src/market-price.ts). */
  market?: MarketPrice;
  /** The directory's pools of a DEX with their numbers, while they are of today. */
  listed?(dex: SolanaDex): readonly SolanaDirectoryPool[];
  /** Asked right before an automatic rebalance: a protection of the position is about to close it. */
  guarded?(id: string): boolean;
  /** A position goes on as another one, opened anew on another device or the DEX's page: what belongs to it follows. */
  succeeded?(before: string, now: SolanaSlot): void;
  /** Rebalances a position may have in 24 hours (the app's setting; 0: no limit). */
  dailyLimit?(): number;
  /** A message on the phone (a job waits for SOL, the daily limit is reached). */
  notify?(text: string): void;
  /** Annual volatility of a pair by its symbols (Hyperliquid), for pairs GeckoTerminal has no candles of. */
  volatility?(symbolA: string, symbolB: string): Promise<number | undefined>;
}

/** What the finder knows of a Solana pool to find it again: Raydium's fee, Meteora's fee and bin step, the TVL. */
export interface SolanaPoolHint {
  /** In millionths (Meteora: the base fee). */
  feeRate?: number;
  tvlUsd?: number;
  binStep?: number;
  /** The pool's address where a source names it (DexScreener): then nothing is guessed. */
  address?: string;
}

/** Earnings without their clock, which goes on with every look (Earnings.valueTime, at). */
const withoutClock = (value: unknown): unknown => (value && typeof value === 'object' && 'valueTime' in value ? { ...value, valueTime: undefined, at: undefined } : value);

export class SolanaPositions {
  /** Goes up with every change, part of the page's signature. */
  version = 0;
  private slots: SolanaSlot[];
  private readonly views = new Map<string, SolanaPositionView>();
  private readonly errors = new Map<string, string>();
  private readonly mints = new Map<string, MintInfo>();
  private byreals?: { at: number; pools: Promise<ClmmPool[]> };
  /** Addresses a list called a token and the chain does not (warmMints asks once). */
  private readonly noMints = new Set<string>();
  private readonly mintsReading = new Set<string>();
  private mintsFailedAt = -Infinity;
  private wallet?: SolanaWallet;
  private trader?: SolanaTrader;
  private queue: Promise<unknown> = Promise.resolve();
  private reading = false;
  /** What the pages showed when they were last told to draw (`shown`). */
  private drawn = '';

  private removedMints: string[];
  private presetsLoading?: Promise<DlmmPreset[]>;
  private warmedAt = 0;
  private warmed = new Set<string>();
  private readonly candles: SolanaCandles;
  /** GeckoTerminal's turnover of Raydium's pools. */
  private readonly gecko: LiveTradingReader;
  /** DexScreener's trading of a pool, where GeckoTerminal has none. */
  private readonly screener: LiveTradingReader;
  /** Positions whose APR could not be reckoned at the last try. */
  private readonly aprFailures = new Set<string>();
  private readonly tables = new Map<string, SolanaRangeTable>();
  private readonly fees = new Map<string, { at: number; usd?: number }>();
  private readonly looks = new Map<string, SolanaCompoundLook>();
  private readonly guardHolds = new Map<string, number>();
  private readonly holds = new Map<string, SolanaHold>();
  private readonly failedReads = new Map<string, number>();
  /** The last value booked per position, and the price of SOL (for fees and rents). */
  private readonly values = new Map<string, { t: number; v: number }>();
  private solUsd?: number;
  /** The last reading before a job took the position's view away, and when the app's last transaction on it landed. */
  private readonly lastViews = new Map<string, SolanaPositionView>();
  private readonly ownTxAt = new Map<string, number>();
  private readonly tableAskedAt = new Map<string, number>();
  private ended: SolanaEnded[];
  /** Comparing with the chain (`compare`): what runs, when it was answered, and what is still open. */
  private comparing?: Promise<void>;
  private comparedAtMs?: number;
  private compareFailed = false;
  private searchRuns = false;
  private searchRetry?: { at: number; pause: number; why: 'silent' | 'long' | 'busy' };
  /** The last search for positions did not see everything: no answer to a part of it, or the wallet's transactions are not all read. */
  private searchOpen?: 'silent' | 'long';
  /** Positions that left the app since the last comparison was told. */
  private readonly tookOut: string[] = [];

  /** The books of the pools the finder looked at: Solana keeps no old states (src/pool-books.ts). */
  private readonly books: BookMemory;

  constructor(private readonly hooks: SolanaPositionsHooks) {
    this.candles = new SolanaCandles(hooks.requester, () => this.now());
    this.gecko = new LiveTradingReader(hooks.requester, () => this.now(), GECKO_TRADING);
    this.screener = new LiveTradingReader(hooks.requester, () => this.now());
    this.slots = loadSlots(hooks.storage.get(SOLANA_POSITIONS_KEY));
    this.removedMints = loadMints(hooks.storage.get(SOLANA_REMOVED_KEY));
    this.ended = loadEnded(hooks.storage.get(SOLANA_ENDED_KEY));
    this.books = new BookMemory(hooks.storage, SOLANA_BOOKS_KEY, () => this.now());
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

  /** The bot may send at any moment, or a position's tokens are not read yet: other bots wait. */
  working(): boolean {
    const now = this.now();
    return this.slots.some((slot) => {
      if (slot.job && !(slot.retryAt !== undefined && slot.retryAt > now)) return true;
      const holds = slot.job ?? (big(slot.leftoverA) > 0n || big(slot.leftoverB) > 0n);
      return Boolean(holds) && !this.views.has(slot.id);
    });
  }

  /** What lies in the wallet for the positions (budgets of open jobs, rests for the next deposit), raw, by mint. */
  reserved(mint: string): bigint {
    let sum = 0n;
    for (const slot of this.slots) {
      const view = this.views.get(slot.id);
      if (!view) continue;
      if (view.tokenA.mint === mint) sum += big(slot.job ? slot.job.budgetA : slot.leftoverA);
      if (view.tokenB.mint === mint) sum += big(slot.job ? slot.job.budgetB : slot.leftoverB);
      sum += big(slot.job?.rewards?.[mint]);
    }
    return sum;
  }

  /** The wallet was removed: the app forgets its positions (they stay on the chain as they are). */
  clear(): void {
    this.slots = [];
    this.removedMints = [];
    this.ended = [];
    this.values.clear();
    this.views.clear();
    this.errors.clear();
    this.tables.clear();
    this.looks.clear();
    this.guardHolds.clear();
    this.holds.clear();
    this.hooks.storage.remove(SOLANA_POSITIONS_KEY);
    this.hooks.storage.remove(SOLANA_REMOVED_KEY);
    this.hooks.storage.remove(SOLANA_ENDED_KEY);
    this.hooks.storage.remove(METEORA_SEARCH_KEY);
    if (this.wallet) this.hooks.storage.remove(this.markKey());
    this.bump();
  }

  view(id: string): SolanaPositionView | undefined {
    return this.views.get(id);
  }

  error(id: string): string | undefined {
    return this.errors.get(id);
  }

  /** Dollar value of all positions read so far, with their open fees and rewards and the rent that comes back. */
  totalUsd(): number {
    return this.slots.reduce((sum, slot) => sum + (this.worthUsd(slot.id) ?? 0), 0);
  }

  /** What a position is worth without what lies in the wallet; undefined while it is not read (or cannot be valued). */
  worthUsd(id: string): number | undefined {
    const view = this.views.get(id);
    if (!view || view.notOwned || view.valueUsd === undefined) return undefined;
    return view.valueUsd + (view.earnedUsd ?? 0) + (view.rentUsd ?? 0);
  }

  signature(): unknown[] {
    return [this.version, this.slots.length];
  }

  private save(): void {
    this.hooks.storage.set(SOLANA_POSITIONS_KEY, JSON.stringify(this.slots));
    this.version++;
  }

  private bump(): void {
    this.version++;
    this.drawn = this.shown();
    this.hooks.changed();
  }

  /** After a check: the pages are drawn anew only if it read something else than they show. */
  private bumpIfChanged(): void {
    if (this.shown() !== this.drawn) this.bump();
  }

  /** What the pages show of the positions, as text (without the time of the reading and the clock of the statistics). */
  private shown(): string {
    const views = [...this.views].map(([id, { readAt, keys, meteora, pool, ...view }]) => [id, view, pool.address]);
    return JSON.stringify([this.slots, views, [...this.errors]], (key, value: unknown) => (typeof value === 'bigint' ? value.toString() : asShown(key, withoutClock(value))));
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
    // (between two pools, in a move, nothing is read: the pair is still the same)
    const pair = knownPair(slot.pair)?.symbols.join('/') ?? slot.pool.slice(0, 6);
    return `${pair} (${DEX_NAMES[slot.dex]}, Solana)`;
  }

  private keepView(slot: SolanaSlot, view: SolanaPositionView): SolanaPositionView {
    this.views.set(slot.id, view);
    this.errors.delete(slot.id);
    const { tokenA, tokenB } = view;
    const before = knownPair(slot.pair);
    if (before?.addresses.join() !== `${tokenA.mint},${tokenB.mint}` || before.symbols.join() !== `${tokenA.symbol},${tokenB.symbol}`) {
      slot.pair = { symbols: [tokenA.symbol, tokenB.symbol], addresses: [tokenA.mint, tokenB.mint] };
      this.save();
    }
    return view;
  }

  // ---------------------------------------------------------------- reading

  private async mintInfos(rpc: SolanaRpc, mints: string[]): Promise<Map<string, MintInfo>> {
    const out = await this.mintsThere(rpc, mints);
    const missing = mints.find((mint) => !out.has(mint));
    if (missing) throw new SolanaPositionError(`Token ${missing.slice(0, 6)}… nicht lesbar.`);
    return out;
  }

  /** … without those the chain has no token for. */
  private async mintsThere(rpc: SolanaRpc, mints: string[]): Promise<Map<string, MintInfo>> {
    const own = [...new Set(mints)];
    const missing = own.filter((mint) => !this.mints.has(mint) || (this.mints.get(mint)!.goodUntil ?? Infinity) < this.now());
    if (missing.length) await this.readMints(rpc, missing);
    return new Map(own.flatMap((mint) => (this.mints.has(mint) ? [[mint, this.mints.get(mint)!] as const] : [])));
  }

  private async readMints(rpc: SolanaRpc, mints: string[]): Promise<void> {
    const accounts = await rpc.accounts(mints);
    mints.forEach((mint, i) => {
      const info = accounts[i] ? mintInfoOf(accounts[i]!, this.now()) : undefined;
      if (info) this.mints.set(mint, info);
      else this.noMints.add(mint);
    });
  }

  /**
   * Reads the tokens of the pools on screen in the background, for what they keep of a transfer (transferFeeOf): the
   * lists of pools do not name it. `done` where one of them does.
   */
  warmMints(mints: readonly string[], done: () => void): void {
    const now = this.now();
    if (now - this.mintsFailedAt < MINTS_RETRY_MS) return;
    const fresh = [...new Set(mints)].filter((mint) => {
      const info = this.mints.get(mint);
      return !this.mintsReading.has(mint) && !this.noMints.has(mint) && (!info || (info.goodUntil ?? Infinity) < now);
    });
    const rpc = this.wallet?.rpc ?? this.hooks.rpc;
    if (!rpc || !fresh.length) return;
    for (const mint of fresh) this.mintsReading.add(mint);
    this.readMints(rpc, fresh)
      .then(
        () => {
          if (fresh.some((mint) => this.mints.get(mint)?.transferFee)) done();
        },
        () => {
          this.mintsFailedAt = this.now();
        },
      )
      .finally(() => {
        for (const mint of fresh) this.mintsReading.delete(mint);
      });
  }

  /** The token of a pool that keeps the largest part of a transfer, by its place, as far as the app has read them. */
  transferFeeOf(mints: readonly string[]): { index: number; bps: number } | undefined {
    const parts = mints.map((mint) => this.mints.get(mint)?.transferFee?.bps ?? 0);
    const bps = Math.max(0, ...parts);
    return bps > 0 ? { index: parts.indexOf(bps), bps } : undefined;
  }

  /**
   * The tokens of a pool Jupiter has not checked, by their place, as far as it has answered (warmPrices): many bear the
   * name of a known coin.
   */
  uncheckedOf(mints: readonly string[]): number[] {
    const tokens = this.wallet?.tokens ?? this.hooks.tokens;
    return mints.flatMap((mint, index) => (tokens?.unchecked(mint) ? [index] : []));
  }

  /** A dollar to sell into: one of the known ones, or called like one and checked by Jupiter (anybody can make a "USDC"). */
  isDollar(token: { mint: string; symbol: string }): boolean {
    if (SOLANA_DOLLARS.has(token.mint)) return true;
    return (isStableSymbol(token.symbol) || isDollarToken(token.symbol)) && (this.wallet?.tokens ?? this.hooks.tokens)?.unchecked(token.mint) === false;
  }

  /** The same for a deposit, after asking Jupiter; `silent`: the tokens it does not answer for just now. */
  async askUnchecked(mints: readonly string[]): Promise<{ unchecked: number[]; silent: number[] }> {
    const tokens = this.wallet?.tokens ?? this.hooks.tokens;
    await tokens?.info([...mints]).catch(() => undefined);
    const silent = mints.flatMap((mint, index) => (tokens && tokens.unchecked(mint) === undefined ? [index] : []));
    return { unchecked: this.uncheckedOf(mints), silent };
  }

  /** Throws where a token of the pool keeps the app from putting money in. */
  private refuseTokens(pool: SolanaPool, mints: Map<string, MintInfo>): void {
    for (const info of mints.values()) {
      if (info.blocked) throw new SolanaPositionError(`Diesen Pool kann die App nicht: ${info.blocked}.`);
      if (info.transferFee && pool.dex === 'meteora') throw new SolanaPositionError('Diesen Pool kann die App nicht: Token mit Transfergebühr gehen bei Meteora nicht.');
    }
  }

  /** The part of every transfer a pool's tokens keep, for those that keep one (shown before money goes in). */
  async transferFees(mintA: string, mintB: string): Promise<{ mint: string; bps: number }[]> {
    const mints = await this.mintInfos(this.reader().rpc, [mintA, mintB]);
    return [mintA, mintB].flatMap((mint) => (mints.get(mint)!.transferFee ? [{ mint, bps: mints.get(mint)!.transferFee!.bps }] : []));
  }

  private async readPool(rpc: SolanaRpc, dex: SolanaDex, address: string): Promise<SolanaPool> {
    return dex === 'meteora' ? this.readMeteoraPair(rpc, address) : this.readClmmPool(rpc, dex, address);
  }

  private async readClmmPool(rpc: SolanaRpc, dex: ClmmDex, address: string): Promise<ClmmPool> {
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Den Pool gibt es nicht.');
    if (account.owner !== clmmProgram(dex)) throw new SolanaPositionError(`Das ist kein Pool von ${DEX_NAMES[dex]}.`);
    return parseClmmPool(dex, address, account.data);
  }

  private async readMeteoraPair(rpc: SolanaRpc, address: string): Promise<MeteoraPool> {
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Den Pool gibt es nicht.');
    if (account.owner !== METEORA_DLMM_PROGRAM) throw new SolanaPositionError('Das ist kein Pool von Meteora (DLMM).');
    return meteoraPoolOf(parseDlmmPair(address, account.data));
  }

  /** Reads a position with its pool, tokens, earnings and value. */
  async read(slot: SolanaSlot): Promise<SolanaPositionView> {
    const view = slot.dex === 'meteora' ? await this.readMeteora(slot) : await this.readClmm(slot, slot.dex);
    this.record(slot, view);
    return view;
  }

  /** Books the value of a position for its profit and loss (not in the middle of a job: its tokens are on their way). */
  private record(slot: SolanaSlot, view: SolanaPositionView): void {
    if (slot.job || view.notOwned || !view.position || view.position.liquidity === 0n) return;
    if (view.valueUsd === undefined || view.earnedUsd === undefined) return;
    // the bot's rest in the wallet is the position's
    const rest = (token: TokenSide, raw: string | undefined) => Number(formatUnits(big(raw), token.decimals)) * (token.uiMultiplier ?? 1) * (token.usdPrice ?? 0);
    const value = view.valueUsd + view.earnedUsd + rest(view.tokenA, slot.leftoverA) + rest(view.tokenB, slot.leftoverB);
    const now = this.now();
    const stats = (slot.stats ??= emptyStats('USD', now));
    const count = stats.samples.length;
    const shown = (token: TokenSide, raw: bigint) => Number(formatUnits(raw, token.decimals)) * (token.uiMultiplier ?? 1);
    const prices = { price0: view.tokenA.usdPrice ?? 0, price1: view.tokenB.usdPrice ?? 0 };
    const worthOf = (a: string, b: string) => shown(view.tokenA, big(a)) * prices.price0 + shown(view.tokenB, big(b)) * prices.price1;
    // what the user did on the DEX's page counts as money in or out; what the app did is booked below
    const own = slot.flowFrom !== undefined || slot.costs !== undefined || slot.putIn !== undefined || now - (this.ownTxAt.get(slot.id) ?? -Infinity) < OWN_TX_SETTLE_MS;
    if (own) stats.look = undefined;
    else {
      const moved = bookForeignFlows(stats, {
        id: slot.mint || slot.id,
        liquidity: view.position.liquidity.toString(),
        amount0: shown(view.tokenA, view.amountA),
        amount1: shown(view.tokenB, view.amountB),
        fees0: shown(view.tokenA, view.feeA),
        fees1: shown(view.tokenB, view.feeB),
        // in dollars, like below
        rewards: view.rewards.reduce((sum, reward) => sum + (reward.usd ?? 0), 0),
        priceReward: 1,
        ...prices,
      });
      if (moved) this.note(slot, foreignText(moved));
    }
    let booked = false;
    const putIn = slot.putIn;
    if (putIn && !putIn.open && count) {
      const [amount0, amount1] = [shown(view.tokenA, big(putIn.usedA)), shown(view.tokenB, big(putIn.usedB))];
      bookIncrease(stats, worthOf(putIn.spentA, putIn.spentB), { amount0, amount1, value: worthOf(putIn.usedA, putIn.usedB) });
    }
    if (slot.flowFrom !== undefined) {
      if (count) {
        stats.payout += slot.flowFrom - value;
        if (stats.earn && !slot.flowEarned) takenOut(stats.earn, slot.flowFrom - value, prices);
      }
      slot.flowFrom = undefined;
      slot.flowEarned = undefined;
      booked = true;
    }
    // fees and lasting rents in SOL beside the pair: of the opening too, when the app did it
    let openingSol = 0;
    if (slot.costs !== undefined && (this.solUsd !== undefined || !count)) {
      const sol = Number(slot.costs) / 1e9;
      if (this.solUsd !== undefined && Number.isFinite(sol)) {
        if (count) {
          stats.gas += sol * this.solUsd;
          stats.gasEth += sol;
        } else openingSol = sol * this.solUsd;
      }
      slot.costs = undefined;
      booked = true;
    }
    stats.earn = observe(
      stats.earn,
      {
        open: {
          id: slot.mint ?? slot.id,
          fees0: shown(view.tokenA, view.feeA),
          fees1: shown(view.tokenB, view.feeB),
          // several rewards: in dollars (those without a price are not in the value either)
          rewards: view.rewards.reduce((sum, reward) => sum + (reward.usd ?? 0), 0),
        },
        total0: shown(view.tokenA, view.amountA + view.feeA + big(slot.leftoverA)),
        total1: shown(view.tokenB, view.amountB + view.feeB + big(slot.leftoverB)),
        ...prices,
        priceReward: 1,
        value,
      },
      now,
      stats.gas,
      stats.payout,
    );
    if (putIn) {
      if (putIn.open) recordOpening(stats, { at: putIn.at, usd: worthOf(putIn.spentA, putIn.spentB) + openingSol }, value, true);
      slot.putIn = undefined;
      booked = true;
    }
    const sample = sampleOf(stats, value, now);
    this.values.set(slot.id, sample);
    if (keepValue(stats, sample)) booked = true;
    const newest = stats.samples[stats.samples.length - 1];
    addSample(stats, value, now);
    if (booked || stats.samples[stats.samples.length - 1] !== newest) this.save();
  }

  /** The app itself changed the position: the look from before says nothing about changes made elsewhere any more. */
  private touched(slot: SolanaSlot): void {
    this.ownTxAt.set(slot.id, this.now());
    if (slot.stats) slot.stats.look = undefined;
  }

  /**
   * The last value of a position the app closes: what came out of it (raw A and B, after the swaps, with the bot's rest),
   * at the prices of its last reading. Rewards in other tokens count too; the fees in SOL are costs.
   */
  private recordExit(slot: SolanaSlot, a: bigint, b: bigint, job?: Pick<SolanaJob, 'dollars' | 'unitUsd'>): void {
    const view = this.views.get(slot.id) ?? this.lastViews.get(slot.id);
    const stats = slot.stats;
    const unit = unitUsdOf(view) ?? job?.unitUsd;
    if (!stats?.samples.length || !unit) return;
    const other = (view?.rewards ?? []).filter((reward) => view && reward.mint !== view.tokenA.mint && reward.mint !== view.tokenB.mint).reduce((sum, reward) => sum + (reward.usd ?? 0), 0);
    if (slot.costs !== undefined && this.solUsd !== undefined) {
      stats.gas += (Number(slot.costs) / 1e9) * this.solUsd;
      stats.gasEth += Number(slot.costs) / 1e9;
      slot.costs = undefined;
    }
    const last = sampleOf(stats, Number(a) * unit.a + Number(b) * unit.b + (job?.dollars ?? 0) + other, this.now());
    stats.samples.push(last);
    this.values.set(slot.id, last);
  }

  /** The pool moved away from the kept prices (they live for minutes): asked again, so a fall shows in the value at once. */
  private async priceAgain(tokenA: TokenSide, tokenB: TokenSide, price: number): Promise<void> {
    if (!movedAway(tokenA.usdPrice, tokenB.usdPrice, price)) return;
    const infos = await this.need().wallet.tokens.info([tokenA.mint, tokenB.mint], GUARD_PRICE_MAX_AGE_MS).catch(() => undefined);
    for (const token of [tokenA, tokenB]) token.usdPrice = infos?.get(token.mint)?.usdPrice ?? token.usdPrice;
  }

  /** Profit or loss of a position since its record began, across rebalances and moves. */
  result(slot: SolanaSlot): PositionResult | undefined {
    const known = this.values.get(slot.id);
    const view = this.views.get(slot.id);
    // (a look without prices records nothing: the last value is then an older one, and says so)
    const live = known && !slot.job && view?.position && known.t >= view.readAt - 1_000 ? known.v : undefined;
    return positionResult(slot.stats, this.now(), live, known);
  }

  /** Closed or sent away outside the app: nothing in it is the wallet's any more (in a rebalance it is only on its way). */
  isGone(slot: SolanaSlot): boolean {
    const view = this.views.get(slot.id);
    return !slot.job && slot.mint !== '' && view !== undefined && (view.notOwned || !view.position);
  }

  /** The positions' records for the total of all positions of the app. */
  results(): ResultSources {
    const sum: ResultSources = { list: [], value: 0, positions: 0, ended: 0, skipped: 0, older: 0 };
    for (const slot of this.slots) {
      const result = this.result(slot);
      if (!slot.stats || !result) continue;
      sum.list.push({ stats: slot.stats, current: result.value });
      if (this.isGone(slot)) continue; // only its result still counts
      sum.value += result.value;
      sum.positions++;
      if (result.asOf !== undefined) sum.older++;
    }
    for (const entry of this.ended) {
      sum.list.push({ stats: entry.stats });
      sum.ended++;
    }
    return sum;
  }

  get endedList(): readonly SolanaEnded[] {
    return this.ended;
  }

  /** Takes an ended position out of the list (and out of the total). */
  removeEnded(id: string, endedAt: number): void {
    this.ended = this.ended.filter((entry) => !(entry.id === id && entry.endedAt === endedAt));
    this.saveEnded();
    this.bump();
  }

  private saveEnded(): void {
    this.hooks.storage.set(SOLANA_ENDED_KEY, JSON.stringify(this.ended));
  }

  /** The position leaves the app: its record goes to the ended ones. */
  private archive(slot: SolanaSlot, reason: string): void {
    const stats = slot.stats;
    const last = stats?.samples[stats.samples.length - 1];
    if (!stats || !last) return;
    const known = this.values.get(slot.id);
    const closed = closeRecord(stats, known && sampleOf(stats, known.v, known.t));
    this.ended = [
      { id: slot.id, dex: slot.dex, pool: slot.pool, mint: slot.mint, label: this.label(slot), endedAt: this.now(), reason, stats: closed, history: slot.history, set: choicesOf(slot) },
      ...this.ended,
    ].slice(0, MAX_ENDED);
    this.saveEnded();
  }

  /**
   * A position that took the place of another goes on with its record (as on the EVM chains, see the engine's
   * `continueRecords`): added again after it had left the app, or opened anew elsewhere (a rebalance on another device
   * or the DEX's page closes the old one: Raydium, Meteora). A closed one still in the list leaves it then.
   */
  private continueRecords(): void {
    for (;;) {
      const gone = this.slots.filter((slot) => slot.mint && !slot.job && slot.stats?.samples.length && this.views.has(slot.id) && !this.views.get(slot.id)!.position);
      const before = [
        ...this.ended.map((entry) => ({ ...entry, slot: undefined as SolanaSlot | undefined })),
        ...gone.map((slot) => ({ id: slot.id, dex: slot.dex, pool: slot.pool, mint: slot.mint, reason: '', stats: slot.stats!, history: slot.history, set: choicesOf(slot), slot })),
      ];
      let best: { slot: SolanaSlot; entry: (typeof before)[number]; score: number } | undefined;
      for (const slot of this.slots) {
        const first = slot.stats?.samples[0];
        if (!first || slot.job || gone.includes(slot)) continue;
        for (const entry of before) {
          const last = entry.stats.samples[entry.stats.samples.length - 1];
          if (!last || first.t < last.t) continue;
          const same = entry.dex === slot.dex && entry.mint === slot.mint;
          // opened in the app with money of its own: not the ended one opened anew
          if (slot.stats!.opened && !same) continue;
          const follows = entry.dex === slot.dex && entry.pool === slot.pool && !/aufgelöst|von Hand/.test(entry.reason);
          const score = same ? 0 : follows ? successorScore(last, first) : undefined;
          if (score !== undefined && (!best || score < best.score)) best = { slot, entry, score };
        }
      }
      const joined = best && joinStats(best.entry.stats, best.slot.stats!);
      if (!best || !joined) return;
      const { slot, entry } = best;
      slot.stats = joined;
      // its history goes on too (the one added again brought none), and what was set for it
      slot.history = [...slot.history, ...(entry.history ?? [])].slice(0, HISTORY_MAX);
      const kept = this.keepChoices(slot, entry.set);
      if (entry.slot) {
        // the closed position leaves the list
        this.slots = this.slots.filter((other) => other !== entry.slot);
        this.forget(entry.id);
      } else {
        this.ended = this.ended.filter((other) => !(other.id === entry.id && other.stats === entry.stats));
        this.saveEnded();
      }
      this.note(slot, `Führt die vorherige Position fort: Gewinn/Verlust läuft weiter${kept ? ', deine Einstellungen gelten weiter' : ''}.`);
      this.save();
      this.hooks.succeeded?.(entry.id, slot);
    }
  }

  /** What was set for the position before goes on, unless the user has set something for this one. */
  private keepChoices(slot: SolanaSlot, set: SlotChoices | undefined): boolean {
    const own = choicesOf(slot);
    // (a position that comes in takes its range from the chain: that alone is no choice)
    const fresh = Object.entries(own).every(([key, value]) => key === 'rangePercent' || value === undefined || value === FRESH_CHOICES[key as keyof SlotChoices]);
    if (!set || !fresh || JSON.stringify(set) === JSON.stringify(own) || !(set.rangePercent > 0)) return false;
    Object.assign(slot, set);
    return true;
  }

  /**
   * A position closed or sent away outside the app leaves it on its own, as on the EVM chains: as soon as a second
   * reading says the same. The first one stays known over a restart (iOS starts the web app anew at every opening).
   */
  private takeOutGone(): void {
    let changed = false;
    for (const slot of [...this.slots]) {
      const view = this.views.get(slot.id);
      if (!view || slot.job || view.readAt - (this.ownTxAt.get(slot.id) ?? -Infinity) < OWN_TX_SETTLE_MS) continue;
      if (!this.isGone(slot)) {
        changed ||= slot.goneAt !== undefined;
        slot.goneAt = undefined;
        continue;
      }
      if (slot.goneAt === undefined || slot.goneAt > view.readAt) {
        slot.goneAt = view.readAt;
        changed = true;
        continue;
      }
      if (view.readAt - slot.goneAt < GONE_APART_MS) continue;
      const label = this.label(slot);
      const reason = view.notOwned
        ? `Die Position ${label} liegt nicht mehr in deiner Wallet (an eine andere Adresse geschickt).`
        : `Die Position ${label} gibt es nicht mehr (auf einem anderen Gerät oder bei ${DEX_NAMES[slot.dex]} geschlossen).`;
      this.archive(slot, reason);
      this.slots = this.slots.filter((other) => other !== slot);
      this.forget(slot.id);
      this.tookOut.push(label);
      const text = `🗑️ ${reason} Ich habe sie aus der App genommen. Token in deiner Wallet bleiben, wie sie sind.`;
      this.hooks.log('meldung', text, label);
      this.hooks.notify?.(text);
      changed = true;
    }
    if (changed) this.save();
  }

  private async readClmm(slot: SolanaSlot, dex: ClmmDex): Promise<SolanaPositionView> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const positionAddress = slot.mint ? clmmPositionAddress(dex, slot.mint) : undefined;
    const first = await rpc.accounts([slot.pool, ...(positionAddress ? [positionAddress, slot.mint] : [])]);
    const poolAccount = first[0];
    if (!poolAccount) throw new SolanaPositionError('Den Pool gibt es nicht mehr.');
    const pool = parseClmmPool(dex, slot.pool, poolAccount.data);
    const position = first[1] ? parseClmmPosition(dex, positionAddress!, first[1].data) : undefined;
    const nftProgram = first[2]?.owner === TOKEN_PROGRAM ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
    const nftAccount = slot.nftAccount ?? (slot.mint ? associatedTokenAddress(owner, slot.mint, nftProgram) : undefined);
    const extra = [
      ...(position ? [tickArrayOf(pool, position.tickLower), tickArrayOf(pool, position.tickUpper)] : []),
      ...(nftAccount ? [nftAccount] : []),
      ...(dex !== 'orca' && pool.feeRate === undefined ? [pool.config] : []),
    ];
    const [second, mints, infos] = await Promise.all([
      extra.length ? rpc.accounts(extra) : Promise.resolve([] as (RawAccount | undefined)[]),
      this.mintInfos(rpc, [pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)]),
      wallet.tokens
        .info([pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint), WSOL_MINT])
        .catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    this.solUsd = infos.get(WSOL_MINT)?.usdPrice ?? this.solUsd;
    wallet.tokens.remember?.([pool.mintA, pool.mintB]);
    const side = (mint: string): TokenSide => {
      const info = infos.get(mint);
      const known = mints.get(mint)!;
      return {
        mint,
        symbol: mint === WSOL_MINT ? 'SOL' : (info?.symbol ?? symbolBefore(slot, mint) ?? mint.slice(0, 4)),
        decimals: known.decimals,
        program: known.program,
        ...(known.uiMultiplier !== undefined ? { uiMultiplier: known.uiMultiplier } : {}),
        ...(known.transferFee ? { transferFee: known.transferFee } : {}),
        usdPrice: info?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined),
        logoUrl: info?.logoUrl,
      };
    };
    const tokenA = side(pool.mintA);
    const tokenB = side(pool.mintB);
    pool.decimalsA ??= tokenA.decimals;
    pool.decimalsB ??= tokenB.decimals;
    let feeRate = pool.feeRate;
    if (dex !== 'orca' && feeRate === undefined) {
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
    await this.priceAgain(tokenA, tokenB, price);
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
        const parsed = data ? clmmTickGrowth(pool, data.data, tick) : undefined;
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
      ...(position ? this.rentOf([first[1], second[2], ...(nftProgram === TOKEN_2022_PROGRAM ? [first[2]] : [])]) : {}),
      readAt: this.now(),
    };
    return this.keepView(slot, view);
  }

  /** Rent in a position's own accounts. */
  private rentOf(accounts: (RawAccount | undefined)[]): Pick<SolanaPositionView, 'rentLamports' | 'rentUsd'> {
    const rentLamports = accounts.reduce((sum, account) => sum + (account?.lamports ?? 0n), 0n);
    return { rentLamports, ...(this.solUsd === undefined ? {} : { rentUsd: (Number(rentLamports) / 1e9) * this.solUsd }) };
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
      wallet.tokens.info([pool.mintA, pool.mintB, ...rewardMints, WSOL_MINT]).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    this.solUsd = infos.get(WSOL_MINT)?.usdPrice ?? this.solUsd;
    wallet.tokens.remember?.([pool.mintA, pool.mintB]);
    const side = (mint: string): TokenSide => {
      const info = infos.get(mint);
      const known = mints.get(mint)!;
      return {
        mint,
        symbol: mint === WSOL_MINT ? 'SOL' : (info?.symbol ?? symbolBefore(slot, mint) ?? mint.slice(0, 4)),
        decimals: known.decimals,
        program: known.program,
        ...(known.uiMultiplier !== undefined ? { uiMultiplier: known.uiMultiplier } : {}),
        ...(known.transferFee ? { transferFee: known.transferFee } : {}),
        usdPrice: info?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined),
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
    await this.priceAgain(tokenA, tokenB, price);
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
      ...(dlmm ? this.rentOf([first[1]]) : {}),
      readAt: this.now(),
    };
    return this.keepView(slot, view);
  }

  /** Reads all positions (for the page); errors are kept per position. */
  async readAll(maxAgeMs = VIEW_MAX_AGE_MS): Promise<void> {
    if (!this.wallet || this.reading) return;
    // the page asks at every drawing: one that could not be read waits a little (else a failure draws it again at once)
    const waits = (id: string) => maxAgeMs > 0 && this.now() - (this.failedReads.get(id) ?? -Infinity) < READ_RETRY_MS;
    const due = this.slots.filter((slot) => slot.mint && this.now() - (this.views.get(slot.id)?.readAt ?? 0) >= maxAgeMs && !waits(slot.id));
    if (!due.length) return;
    this.reading = true;
    try {
      await Promise.all(
        due.map((slot) =>
          this.read(slot).then(
            () => void this.failedReads.delete(slot.id),
            (error: unknown) => {
              this.failedReads.set(slot.id, this.now());
              this.errors.set(slot.id, error instanceof Error ? error.message : String(error));
            },
          ),
        ),
      );
      this.continueRecords();
      this.takeOutGone();
    } finally {
      this.reading = false;
      this.bumpIfChanged();
    }
  }

  // ---------------------------------------------------------------- the app and the chain

  /** When the chain last answered a comparison (ms). */
  get comparedAt(): number | undefined {
    return this.comparedAtMs;
  }

  /** The chain did not answer the last comparison, or not for everything: what the app shows may be old. */
  get compareOpen(): boolean {
    return this.compareFailed || this.searchRetry?.why === 'silent';
  }

  /** The wallet's positions are being searched for, or the search goes on in a minute (Meteora). */
  get compareSearching(): boolean {
    return this.searchRuns || this.searchRetry?.why === 'long';
  }

  private markKey(): string {
    return `${SOLANA_MARK_KEY}:${this.need().wallet.address}`;
  }

  /**
   * Makes the app show what the Solana wallet has, as `Engine.compare` does for the EVM chains: positions closed on
   * another device or on the DEX's page leave the app, and where the wallet did something since the last search, its
   * positions are searched for; new ones come in in "Nur beobachten". `byHand`: searches whatever happened.
   */
  async compare(byHand = false): Promise<SolanaComparison> {
    const done: SolanaComparison = { added: [], gone: [], problems: [], failed: false, partial: false };
    if (!this.wallet || (this.comparing && !byHand)) return done;
    // (one asked for by hand while another runs: that one may have begun before the user opened the position)
    const before = this.comparing;
    const run = (async () => {
      await before?.catch(() => undefined);
      await this.compareNow(byHand, done);
    })();
    this.comparing = run;
    try {
      await run;
    } finally {
      if (this.comparing === run) this.comparing = undefined;
      done.gone.push(...this.tookOut.splice(0));
      this.bumpIfChanged();
    }
    return done;
  }

  private async compareNow(byHand: boolean, done: SolanaComparison): Promise<void> {
    const { wallet, rpc } = this.need();
    const { storage } = this.hooks;
    const key = this.markKey();
    let look: Pick<ChainMark, 'mark' | 'used'>;
    try {
      const [newest] = (await Promise.all([rpc.signatures(wallet.address, { limit: 1 }), this.readAll(GONE_APART_MS)]))[0];
      look = { mark: newest?.signature ?? '', used: newest !== undefined };
      this.compareFailed = false;
      this.comparedAtMs = this.now();
    } catch {
      this.compareFailed = done.failed = true;
      if (!byHand) return;
      look = { mark: '', used: true };
    }
    const now = this.now();
    let kept: ChainMark | undefined;
    try {
      const saved = JSON.parse(storage.get(key) ?? 'null') as Partial<ChainMark> | null;
      if (typeof saved?.mark === 'string' && typeof saved.used === 'boolean' && Number.isFinite(saved.since) && (saved.searched === undefined || Number.isFinite(saved.searched))) kept = saved as ChainMark;
    } catch {
      // unreadable: searched for anew
    }
    const mark = marked(kept, look, now);
    if (mark !== kept && !done.failed) storage.set(key, JSON.stringify(mark));
    if (!byHand && (!searchDue(mark, now) || now < (this.searchRetry?.at ?? 0))) return;
    // (the app opens or moves a position itself: it is not in its slot yet)
    if (this.busy()) {
      if (byHand) done.problems.push('Der Bot arbeitet gerade an einer Solana-Position, danach noch einmal suchen');
      return;
    }
    let why: 'silent' | 'long' | 'busy' | undefined;
    this.searchRuns = true;
    this.bump();
    try {
      for (const found of await this.discover()) {
        if (this.wallet?.address !== wallet.address) return; // another key was entered meanwhile
        if (this.busy()) {
          why = 'busy';
          break;
        }
        try {
          done.added.push(this.label(await this.add(found)));
        } catch (error) {
          // (its NFT is no longer in this wallet, or it was added meanwhile)
          done.problems.push(`${DEX_NAMES[found.dex]} ${found.mint.slice(0, 6)}…: ${(error as Error).message}`);
        }
      }
      if (this.searchOpen === 'silent') done.failed = true;
      if (this.searchOpen === 'long') done.partial = true;
      why = this.searchOpen ?? why;
    } catch {
      why = 'silent';
      done.failed = true;
    } finally {
      this.searchRuns = false;
    }
    if (done.added.length) {
      this.continueRecords();
      this.save();
    }
    if (!why) {
      this.searchRetry = undefined;
      if (!this.compareFailed) storage.set(key, JSON.stringify({ ...mark, searched: now }));
      return;
    }
    // (only nodes that do not answer are left alone longer and longer: a long search goes on where it stopped)
    const pause = why === 'silent' && this.searchRetry?.why === 'silent' ? Math.min(SEARCH_RETRY_MS[1], 2 * this.searchRetry.pause) : SEARCH_RETRY_MS[0];
    this.searchRetry = { at: this.now() + pause, pause, why };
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
    this.searchOpen = undefined;
    const [nfts, meteora] = await Promise.allSettled([this.discoverNfts(known), this.discoverMeteora(known)]);
    if (nfts.status === 'rejected' || meteora.status === 'rejected') this.searchOpen = 'silent';
    if (nfts.status === 'rejected' && meteora.status === 'rejected') {
      throw new SolanaPositionError(
        'Weder ein Solana-Knoten noch Jupiter liefern gerade die Token-Konten oder Transaktionen der Wallet. Füge die Position über ihre Adresse hinzu (auf der Seite des DEX unter der Position) oder such später noch einmal.',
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
    const { addresses, read } = positionCandidates(nfts.map((nft) => nft.mint));
    const accounts = await rpc.accounts(addresses);
    return nfts.flatMap((nft, i) => {
      const position = read(accounts, i);
      return position ? [{ dex: position.dex, mint: nft.mint, pool: position.pool, nftAccount: nft.account }] : [];
    });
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
    if (state.pending.length || state.older !== undefined) this.searchOpen = 'long';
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
    const dex = clmmDexOf(account.owner);
    if (dex) {
      try {
        const position = parseClmmPosition(dex, address, account.data);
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
      const { addresses, read } = positionCandidates([address]);
      const position = read(await rpc.accounts(addresses), 0);
      if (position) return { dex: position.dex, mint: address, pool: position.pool };
    }
    throw new SolanaPositionError(`Keine Position von ${dexNames('oder')} (die App kennt dort die Pools mit Range).`);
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
      waitSeconds: DEFAULT_WAIT_SECONDS,
      compoundHours: DEFAULT_COMPOUND_HOURS,
      compoundAuto: true,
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
    if (slot) this.archive(slot, byHand ? 'von Hand aus der App entfernt' : 'Position aufgelöst.');
    this.slots = this.slots.filter((slot) => slot.id !== id);
    this.forget(id);
    this.save();
    this.bump();
  }

  /** Everything kept in memory about a position that left the app. */
  private forget(id: string): void {
    this.views.delete(id);
    this.lastViews.delete(id);
    this.ownTxAt.delete(id);
    this.tableAskedAt.delete(id);
    this.aprFailures.delete(id);
    this.values.delete(id);
    this.errors.delete(id);
    this.tables.delete(id);
    this.looks.delete(id);
    this.guardHolds.delete(id);
    this.holds.delete(id);
  }

  update(id: string, change: Partial<Pick<SolanaSlot, 'mode' | 'autoRange' | 'waitSeconds' | 'compoundHours' | 'compoundAuto'>> & { range?: RangeWidth }): void {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot) return;
    const { range, ...plain } = change;
    Object.assign(slot, plain);
    if (range) setRange(slot, range);
    if (change.mode === 'automatisch') {
      slot.failures = 0;
      slot.retryAt = undefined;
    } else if (change.mode) {
      // (nobody waits for anything now)
      slot.doubt = undefined;
    }
    this.save();
    this.bump();
  }

  /**
   * The Meteora pairs Jupiter's quote over Meteora DLMM alone routes through (account addresses), one direction. "No
   * route" is an answer, too (HTTP 400, NO_ROUTES_FOUND): a pool without liquidity on that side.
   */
  private async jupiterMeteoraKeys(from: string, to: string): Promise<string[]> {
    const requester = this.hooks.requester;
    if (!requester) return [];
    const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${from}&outputMint=${to}&amount=1000000&dexes=Meteora+DLMM&onlyDirectRoutes=true&slippageBps=100`;
    const response = await requester({ method: 'GET', url }, 20_000);
    if (response.status === 400) return [];
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    const quote = JSON.parse(response.body) as { routePlan?: { swapInfo?: { ammKey?: unknown } }[] };
    return [...new Set((quote.routePlan ?? []).map((step) => step.swapInfo?.ammKey).filter((key): key is string => typeof key === 'string' && isSolanaAddress(key)))];
  }

  /** GET of a JSON API of a DEX through the app. */
  private apiGet(): (url: string) => Promise<unknown> {
    const requester = this.hooks.requester;
    if (!requester) throw new SolanaPositionError('Diese App-Version kann keine Pools abfragen. Bitte die App aktualisieren.');
    return async (url: string) => {
      const response = await requester({ method: 'GET', url }, 20_000);
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`, busyCause(response.status));
      return JSON.parse(response.body) as unknown;
    };
  }

  /** Pools of a token on the DEXes (all APIs at once), the largest first; `silent`: the DEXes whose pools are missing. */
  async poolsFor(mint: string): Promise<{ pools: SolanaPoolOffer[]; silent: SolanaDex[] }> {
    const { pools, silent, error } = await this.namedFor(mint);
    if (error !== undefined) throw new SolanaPositionError(`${dexNames('und')} antworten gerade nicht.`, silence(error));
    return { pools: (await this.counted(pools)).filter((pool) => pool.tvlUsd >= MIN_OFFER_USD && !shutBecause(pool)).sort((a, b) => b.tvlUsd - a.tvlUsd), silent };
  }

  /** … as the DEXes name them, also nearly empty ones and those without a range; `error`: none of them answered. */
  private async namedFor(mint: string): Promise<{ pools: SolanaPoolOffer[]; silent: SolanaDex[]; error?: unknown }> {
    const get = this.apiGet();
    const asked: [SolanaDex, Promise<SolanaPoolOffer[]>][] = [
      ['orca', get(`https://api.orca.so/v2/solana/pools?token=${mint}&sortBy=tvl&sortDirection=desc&size=${POOLS_OF_TOKEN}`).then(parseOrcaPools)],
      ['raydium', get(raydiumMintUrl('raydium', [mint], POOLS_OF_TOKEN)).then(parseRaydiumPools)],
      ['meteora', this.meteoraNamed([`token_x=${mint}`, `token_y=${mint}`])],
      ['byreal', this.byrealNamed((pool) => pool.mintA === mint || pool.mintB === mint)],
      // (all it gives at once: half of its largest pools are of coins their makers named after a dollar)
      ['pancake', this.pancakeNamed([mint], PANCAKE_PAGE)],
    ];
    const answers = await Promise.allSettled(asked.map(([, pools]) => pools));
    const silent = asked.flatMap(([dex], at) => (answers[at]!.status === 'rejected' ? [dex] : []));
    return { pools: answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : [])), silent, ...(silent.length === asked.length ? { error: (answers[0] as PromiseRejectedResult).reason } : {}) };
  }

  /** Byreal's pools that fit, as the chain describes them and at the market's prices. */
  private async byrealNamed(fits: (pool: ClmmPool) => boolean): Promise<SolanaPoolOffer[]> {
    const { rpc } = this.reader();
    return this.counted(await chainOffers((await this.byrealPools()).filter(fits), (addresses) => rpc.accounts(addresses)));
  }

  /** All pools of Byreal, read at most every few minutes (one answer, 100 KB). */
  private byrealPools(): Promise<ClmmPool[]> {
    const kept = this.byreals;
    if (kept && this.now() - kept.at < BYREAL_FOR_MS) return kept.pools;
    const read = { at: this.now(), pools: this.readByreal() };
    this.byreals = read;
    read.pools.catch(() => {
      if (this.byreals === read) this.byreals = undefined;
    });
    return read.pools;
  }

  private async readByreal(): Promise<ClmmPool[]> {
    const { rpc } = this.reader();
    try {
      return byrealPoolsIn(await rpc.programAccounts(clmmProgram('byreal'), RAYDIUM_POOL_BYTES));
    } catch (error) {
      // (no node tells a browser all accounts of a program)
      return this.listedPools('byreal', error);
    }
  }

  /** The pools of the directory as they stand on the chain, where their DEX does not say them: in the web app always. */
  private async listedPools(dex: RaydiumDex, reason: unknown, fits: (pool: SolanaDirectoryPool) => boolean = () => true): Promise<ClmmPool[]> {
    const listed = this.hooks.listed?.(dex) ?? [];
    if (!listed.length) throw reason;
    const wanted = listed.filter(fits).map(({ address }) => address);
    const accounts = wanted.length ? await this.reader().rpc.accounts(wanted) : [];
    return poolsIn(dex, wanted.flatMap((address, at) => (accounts[at] ? [{ address, data: accounts[at]!.data }] : [])));
  }

  /** PancakeSwap's pools with all of these tokens: its own server says them (it lets no other website ask, so not in the web app). */
  private async pancakeNamed(mints: readonly string[], size: number): Promise<SolanaPoolOffer[]> {
    try {
      return parseRaydiumPools(await this.apiGet()(raydiumMintUrl('pancake', mints, size)));
    } catch (error) {
      const pools = await this.listedPools('pancake', error, ({ tokens }) => mints.every((mint) => tokens.includes(mint)));
      return this.counted(await chainOffers(pools, (addresses) => this.reader().rpc.accounts(addresses)));
    }
  }

  /** Pools of Meteora's own list: those that fit one of the filters. */
  private async meteoraNamed(filters: readonly string[]): Promise<SolanaPoolOffer[]> {
    const get = this.apiGet();
    return (await Promise.all(filters.map((filter) => get(meteoraListUrl(filter, POOLS_OF_TOKEN)).then(meteoraList)))).flat();
  }

  /** What a DEX itself says of one pool, as a list of one; undefined where it does not know it. */
  private async namedAt(dex: SolanaDex, address: string): Promise<[SolanaPoolOffer] | undefined> {
    const onChain = async (from: RaydiumDex): Promise<[SolanaPoolOffer] | undefined> => {
      const { rpc } = this.reader();
      const [pool] = await chainOffers([await this.readClmmPool(rpc, from, address)], (addresses) => rpc.accounts(addresses));
      return pool && [pool];
    };
    if (dex === 'byreal') return onChain(dex);
    let answer: unknown;
    try {
      answer = await this.apiGet()(POOL_URL[dex](address));
    } catch (error) {
      if (/^HTTP 404$/.test((error as Error).message)) return undefined;
      // (no answer in the web app, where its server lets nobody ask)
      if (dex === 'pancake') return onChain(dex);
      throw error;
    }
    // (each writes one pool as it writes those of its list)
    const one = (answer as { data?: unknown } | undefined)?.data;
    const [pool] = dex === 'orca' ? parseOrcaPools({ data: [one] }) : dex === 'meteora' ? parseMeteoraPools({ data: [answer] }) : parseRaydiumPools({ data: one });
    return pool?.address === address ? [pool] : undefined;
  }

  /**
   * The pools with what lies in them at the market's prices. The DEXes' own count misses the factor of a scaled token at
   * Orca and Raydium (NFLXx: a tenth of its worth), stays at old prices where nobody trades, and takes a coin of
   * somebody's own for whatever its pool says: of one nobody vouches for counts at most as much as lies against it. Their
   * count stays where a price or an amount is missing. What was traded in a pool only the chain said comes along (`tradeOf`).
   */
  private async counted(pools: SolanaPoolOffer[]): Promise<SolanaPoolOffer[]> {
    return Promise.all(
      (await this.atMarket(pools)).map(async (pool) => {
        if ((pool.dex !== 'byreal' && pool.dex !== 'pancake') || pool.volumeUsd1d !== undefined || pool.tvlUsd < MIN_OFFER_USD) return pool;
        const trade = await this.tradeOf(pool);
        return { ...pool, ...trade, ...(trade.feesUsd1d !== undefined ? { apr: (trade.feesUsd1d / pool.tvlUsd) * 36_500 } : {}) };
      }),
    );
  }

  /** What was traded on the last day in a pool read from the chain: the directory says it, or GeckoTerminal. */
  private async tradeOf({ dex, address, feeRate }: SolanaPoolOffer): Promise<Pick<SolanaPoolOffer, 'volumeUsd1d' | 'feesUsd1d' | 'weekUsd'>> {
    const listed = this.hooks.listed?.(dex).find((pool) => pool.address === address);
    const volumeUsd1d = listed?.volumeUsd1d ?? (await this.gecko.of(LIVE_SOLANA, address))?.volumeUsd1d;
    if (volumeUsd1d === undefined) return {};
    return { volumeUsd1d, feesUsd1d: (volumeUsd1d * feeRate * (dex === 'meteora' ? 1 : LP_FEE_SHARE[dex])) / 1_000_000, ...(listed?.weekUsd !== undefined ? { weekUsd: listed.weekUsd } : {}) };
  }

  /**
   * A pool whose money could not be counted at the market's prices: with a token nobody vouches for it counts at most twice
   * what lies on its poorer side, at its own price. On 1 January 2027 PancakeSwap named 5.5 million $ for 3 cents against a
   * coin of somebody's own, and such pools were 16 of its 20 largest.
   */
  private uncounted(pool: SolanaPoolOffer): SolanaPoolOffer {
    const sure = (mint: string) => mint === WSOL_MINT || SOLANA_DOLLARS.has(mint) || this.reader().tokens?.unchecked(mint) === false;
    if (!pool.held || !pool.rate || (sure(pool.mintA) && sure(pool.mintB))) return pool;
    const [a, b] = [pool.held[0] * pool.rate, pool.held[1]];
    return { ...pool, tvlUsd: a + b > 0 ? pool.tvlUsd * Math.min(1, (2 * Math.min(a, b)) / (a + b)) : 0 };
  }

  private async atMarket(pools: SolanaPoolOffer[]): Promise<SolanaPoolOffer[]> {
    const { rpc, tokens } = this.reader();
    const list = [...new Set(pools.flatMap(({ mintA, mintB }) => [mintA, mintB]))];
    if (!tokens || !list.length) return pools;
    let mints: Map<string, MintInfo>;
    let infos: Map<string, SolanaTokenInfo>;
    try {
      [mints, infos] = await Promise.all([this.mintsThere(rpc, list), tokens.info(list)]);
    } catch {
      return pools.map((pool) => this.uncounted(pool));
    }
    return pools.map((pool) => {
      const own = [pool.mintA, pool.mintB] as const;
      const [a, b] = own.map((mint, at) => {
        const usd = infos.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
        return pool.held && usd && mints.has(mint) ? pool.held[at]! * (pool.heldAsShown ? 1 : (mints.get(mint)!.uiMultiplier ?? 1)) * usd : undefined;
      });
      const [strangeA, strangeB] = own.map((mint) => tokens.unchecked(mint) !== false);
      const tvlUsd =
        strangeA === strangeB
          ? a !== undefined && b !== undefined
            ? a + b
            : undefined
          : strangeA
            ? b && b + Math.min(a ?? b, b)
            : a && a + Math.min(b ?? a, a);
      if (tvlUsd === undefined) return this.uncounted(pool);
      const named = (symbol: string, mint: string) => symbol || (mint === WSOL_MINT ? 'SOL' : infos.get(mint)?.symbol.trim()) || `${mint.slice(0, 4)}…`;
      return {
        ...pool,
        symbolA: named(pool.symbolA, pool.mintA),
        symbolB: named(pool.symbolB, pool.mintB),
        tvlUsd,
        ...(pool.apr !== undefined && tvlUsd > 0 ? { apr: (pool.apr * pool.tvlUsd) / tvlUsd } : {}),
      };
    });
  }

  /** What lies at an address: a pool of the DEXes, or a token with its pools there. */
  async placeAt(address: string): Promise<SolanaPlace> {
    const { rpc } = this.reader();
    const [account] = await rpc.accounts([address]);
    if (!account) return { kind: 'nothing', pools: [], silent: [] };
    const dex = account.owner === METEORA_DLMM_PROGRAM ? 'meteora' : clmmDexOf(account.owner);
    if (dex) {
      let pool: SolanaPool;
      try {
        pool = dex === 'meteora' ? meteoraPoolOf(parseDlmmPair(address, account.data)) : parseClmmPool(dex, address, account.data);
      } catch {
        return { kind: 'account', dex, pools: [], silent: [] };
      }
      let named: SolanaPoolOffer[] | undefined;
      try {
        named = await this.namedAt(dex, address);
      } catch {
        return { kind: 'pool', dex, pools: [], silent: [dex] };
      }
      return { kind: 'pool', dex, pools: await this.found(named?.length ? named : [await this.readOffer(rpc, pool)]), silent: [] };
    }
    if (!isMintAccount(account)) return { kind: 'other', pools: [], silent: [] };
    if (isNftMint(account.data)) return { kind: 'account', pools: [], silent: [] };
    const { pools, silent } = await this.namedFor(address);
    return { kind: 'token', pools: await this.found(pools), silent };
  }

  /** A pool its DEX does not name (yet), as the chain describes it: what lies in it, not what was traded. */
  private async readOffer(rpc: SolanaRpc, pool: SolanaPool): Promise<SolanaPoolOffer> {
    const [feeRate, mints, vaults] = await Promise.all([
      pool.dex === 'meteora' ? Number(baseFeeRate(pool.pair)) / 1000 : this.feePips(rpc, pool),
      this.mintInfos(rpc, [pool.mintA, pool.mintB]),
      rpc.accounts([pool.vaultA, pool.vaultB]),
    ]);
    const held = vaultAmounts(vaults[0], vaults[1]);
    if (!held) throw new SolanaPositionError('Was im Pool liegt, ist gerade nicht lesbar.');
    const whole = (at: 0 | 1, mint: string) => Number(held[at]) / 10 ** mints.get(mint)!.decimals;
    return {
      dex: pool.dex,
      address: pool.address,
      mintA: pool.mintA,
      mintB: pool.mintB,
      symbolA: '',
      symbolB: '',
      feeRate,
      ...(pool.dex === 'meteora' ? { binStep: pool.pair.binStep } : { splash: pool.dex === 'orca' && pool.tickSpacing >= ORCA_ALL_PRICES }),
      tvlUsd: 0,
      held: [whole(0, pool.mintA), whole(1, pool.mintB)],
    };
  }

  /** Pools as the finder lists them, with what their tokens keep of a transfer, or why the app puts no money in. */
  private async found(offers: SolanaPoolOffer[]): Promise<SolanaPoolFound[]> {
    const { rpc, tokens } = this.reader();
    const mints = await this.mintsThere(rpc, offers.flatMap(({ mintA, mintB }) => [mintA, mintB]));
    const pools = await this.counted(offers.filter(({ mintA, mintB }) => mints.has(mintA) && mints.has(mintB)));
    return pools.map((pool) => {
      const own: [string, string] = [pool.mintA, pool.mintB];
      const kept = own.map((mint) => mints.get(mint)!.transferFee?.bps ?? 0) as [number, number];
      const named = (symbol: string, mint: string) => symbol.trim() || (mint === WSOL_MINT ? 'SOL' : tokens?.known(mint)?.symbol.trim()) || `${mint.slice(0, 4)}…`;
      // (as refuseTokens and transferFeeRefuses say it before a deposit)
      const refused: Refusal | undefined = shutBecause(pool)
        ? 'keine Range'
        : own.some((mint) => mints.get(mint)!.blocked) || (pool.dex === 'meteora' && kept.some(Boolean))
          ? 'Token mit Abzug'
          : pool.feeRate > MAX_FEE
            ? 'Gebühr zu hoch'
            : undefined;
      return {
        pool: {
          address: pool.address,
          dex: pool.dex,
          fee: pool.feeRate,
          ...(pool.binStep !== undefined ? { binStep: pool.binStep } : {}),
          tokens: own,
          ...(kept.some(Boolean) ? { transferBps: kept } : {}),
          symbols: [named(pool.symbolA, pool.mintA), named(pool.symbolB, pool.mintB)],
          tvlUsd: pool.tvlUsd,
          volumeUsd1d: pool.volumeUsd1d ?? 0,
          ...(pool.feesUsd1d !== undefined ? { feesUsd1d: pool.feesUsd1d } : {}),
          ...(pool.weekUsd !== undefined ? { weekUsd: pool.weekUsd } : {}),
          ...(pool.createdAt !== undefined ? { createdAt: pool.createdAt } : {}),
        },
        ...(refused ? { refused } : {}),
      };
    });
  }

  /**
   * Pools of a pair on one DEX, the one most like `like` first: the same fee tier (and bin step), then the
   * closest TVL (DefiLlama names Raydium's fee but not Orca's, and no pool address). Pools with less than MIN_OFFER_USD
   * are left out, but never the one asked for: the finder shows it, so the app says what is left in it. Pools the app
   * puts no money into are never among them (ShutPoolError where one was asked for).
   */
  async poolsForPair(mintA: string, mintB: string, dex: SolanaDex, like?: SolanaPoolHint): Promise<SolanaPoolOffer[]> {
    const pools = await this.offersOf(mintA, mintB, dex, like);
    const shut = pools[0]?.wanted ? shutBecause(pools[0]) : undefined;
    if (shut) throw new ShutPoolError(shut);
    return (await this.counted(pools)).filter((pool) => !shutBecause(pool) && (pool.wanted || pool.tvlUsd >= MIN_OFFER_USD));
  }

  /** All pools of a pair the DEX names, also nearly empty ones and those without a range, sorted and marked by `like`. */
  private async offersOf(mintA: string, mintB: string, dex: SolanaDex, like?: SolanaPoolHint): Promise<SolanaPoolOffer[]> {
    const pair = new Set([mintA, mintB]);
    let offers: SolanaPoolOffer[];
    if (dex === 'meteora') {
      offers = await this.meteoraOffers(mintA, mintB, like);
    } else {
      const get = this.apiGet();
      try {
        offers = await (dex === 'orca'
          ? get(`https://api.orca.so/v2/solana/pools?tokensBothOf=${mintA},${mintB}&sortBy=tvl&sortDirection=desc&size=20`).then(parseOrcaPools)
          : dex === 'byreal'
            ? this.byrealNamed((pool) => pair.has(pool.mintA) && pair.has(pool.mintB))
            : dex === 'pancake'
              ? this.pancakeNamed([mintA, mintB], 20)
              : get(raydiumMintUrl(dex, [mintA, mintB], 20)).then(parseRaydiumPools));
      } catch (error) {
        throw new SolanaPositionError(`${DEX_NAMES[dex]} antwortet gerade nicht.`, silence(error));
      }
    }
    // (the one asked for by its address, where it is not among the largest)
    if (like?.address && dex !== 'meteora' && !offers.some(({ address }) => address === like.address)) offers = [...offers, ...((await this.namedAt(dex, like.address).catch(() => undefined)) ?? [])];
    const pools = offers.filter((pool) => pair.has(pool.mintA) && pair.has(pool.mintB) && pool.mintA !== pool.mintB);
    if (!like) return pools.sort((a, b) => b.tvlUsd - a.tvlUsd);
    const named = like.address ? pools.find((pool) => pool.address === like.address) : undefined;
    if (named) {
      named.wanted = true;
      return [named, ...pools.filter((pool) => pool !== named).sort((a, b) => b.tvlUsd - a.tvlUsd)];
    }
    const fits = (pool: SolanaPoolOffer) =>
      (like.feeRate === undefined || pool.feeRate === like.feeRate) && (like.binStep === undefined || pool.binStep === undefined || pool.binStep === like.binStep);
    const distance = (pool: SolanaPoolOffer) => (fits(pool) ? 0 : 1e6) + (like.tvlUsd ? Math.abs(Math.log((pool.tvlUsd + 1) / (like.tvlUsd + 1))) : 0);
    pools.sort((a, b) => distance(a) - distance(b) || b.tvlUsd - a.tvlUsd);
    const first = pools[0];
    // the closest one, unless it holds far more (with far less they all lost their money); a Meteora pair that is the
    // only one of its bin step and fee is surely it
    const only = like.binStep !== undefined && pools.filter(fits).length === 1;
    if (first && fits(first) && (!like.tvlUsd || only || first.tvlUsd < like.tvlUsd * DEPTH_TVL_FACTOR)) first.wanted = true;
    return pools;
  }

  /** Meteora's pools of two tokens by its own list; where that is silent or lacks the one asked for, by the chain. */
  private async meteoraOffers(mintA: string, mintB: string, like?: SolanaPoolHint): Promise<SolanaPoolOffer[]> {
    const named = await this.meteoraNamed(ofPair(mintA, mintB)).catch(() => undefined);
    const wanted = (pool: SolanaPoolOffer) =>
      like?.address ? pool.address === like.address : like?.binStep === undefined || (pool.binStep === like.binStep && (like.feeRate === undefined || pool.feeRate === like.feeRate));
    if (named && like?.address && !named.some(wanted)) named.push(...((await this.namedAt('meteora', like.address).catch(() => undefined)) ?? []));
    if (named && (like?.address || like?.binStep !== undefined ? named.some(wanted) : true)) return named;
    try {
      const read = await this.meteoraRead(mintA, mintB, like);
      return [...(named ?? []), ...read.filter((pool) => !named?.some(({ address }) => address === pool.address))];
    } catch (error) {
      if (named?.length) return named;
      throw error;
    }
  }

  /**
   * Meteora's pairs of two tokens without its list: the pair asked for is found on the chain by its address or by its bin
   * step and fee, further ones are those Jupiter's quotes over Meteora DLMM route through. Jupiter only adds: for a pool
   * without liquidity on one side it answers "no route" (HTTP 400, SQQQ/SOL on 22.12.2026), and that is no failure of
   * Meteora's.
   */
  private async meteoraRead(mintA: string, mintB: string, like?: SolanaPoolHint): Promise<SolanaPoolOffer[]> {
    const { rpc, tokens } = this.reader();
    const routed = (from: string, to: string) => this.jupiterMeteoraKeys(from, to).catch(() => undefined);
    let pairs: DlmmPair[];
    try {
      const [own, there, back] = await Promise.all([
        like?.binStep ? this.meteoraPairsLike(rpc, mintA, mintB, like) : Promise.resolve<DlmmPair[]>([]),
        routed(mintA, mintB),
        routed(mintB, mintA),
      ]);
      // where the chain has none like the one asked for (or no bin step was named), Jupiter alone names the pairs
      if (!own.length && !there && !back) throw new SolanaPositionError('Jupiter antwortet gerade nicht: Die Meteora-Pools des Paars sind nicht zu finden.', silentCause('Jupiter'));
      const keys = [...new Set([...(there ?? []), ...(back ?? [])])].filter((key) => !own.some((pair) => pair.address === key));
      const accounts = keys.length ? await rpc.accounts(keys) : [];
      pairs = [...own, ...keys.flatMap((key, i) => (accounts[i]?.owner === METEORA_DLMM_PROGRAM ? [parseDlmmPair(key, accounts[i]!.data)] : []))];
    } catch (error) {
      if (error instanceof SolanaPositionError) throw error;
      throw new SolanaPositionError(`Solana antwortet gerade nicht (${error instanceof Error ? error.message : String(error)}). Bitte gleich noch einmal versuchen.`, silence(error));
    }
    if (!pairs.length) return [];
    const mintList = [...new Set(pairs.flatMap((pair) => [pair.mintX, pair.mintY]))];
    const [mints, infos] = await Promise.all([
      this.mintInfos(rpc, mintList),
      (tokens?.info(mintList) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const held = await this.pairsHold(rpc, pairs, mints, await this.rawUsd(tokens, mints, mintList));
    const symbol = (mint: string) => (mint === WSOL_MINT ? 'SOL' : (infos.get(mint)?.symbol ?? mint.slice(0, 4)));
    return pairs.map((pair, i) => ({
      dex: 'meteora' as const,
      address: pair.address,
      mintA: pair.mintX,
      mintB: pair.mintY,
      symbolA: symbol(pair.mintX),
      symbolB: symbol(pair.mintY),
      // the base fee (the pair adds a part that grows with the volatility)
      feeRate: Number(baseFeeRate(pair)) / 1000,
      binStep: pair.binStep,
      tvlUsd: held[i] ?? 0,
      ...(held[i] === undefined ? { unpriced: true } : {}),
      logoA: infos.get(pair.mintX)?.logoUrl,
      logoB: infos.get(pair.mintY)?.logoUrl,
    }));
  }

  /** What Meteora's pairs hold in dollars (their reserves); undefined without a price for either token or their accounts. */
  private async pairsHold(rpc: SolanaRpc, pairs: readonly DlmmPair[], mints: Map<string, MintInfo>, usd: Map<string, number>): Promise<(number | undefined)[]> {
    const reserves = await rpc.accounts(pairs.flatMap((pair) => [pair.reserveX, pair.reserveY]));
    return pairs.map((pair, i) => {
      const decimalsX = mints.get(pair.mintX)!.decimals;
      const decimalsY = mints.get(pair.mintY)!.decimals;
      const price = binPrice(pair.activeId, pair.binStep) * 10 ** (decimalsX - decimalsY);
      const held = vaultAmounts(reserves[2 * i], reserves[2 * i + 1]);
      return (
        held &&
        heldDollars({ amount: held[0], decimals: decimalsX, usd: usd.get(pair.mintX) }, { amount: held[1], decimals: decimalsY, usd: usd.get(pair.mintY) }, price)
      );
    });
  }

  /**
   * The finder's pool on Solana with the liquidity at its price, for the APR by range (no wallet
   * needed). DefiLlama names no pool address: Raydium's pool comes by its fee and Orca's by its TVL from their APIs,
   * Meteora's pair by its bin step and base fee from the addresses the program gives such pairs.
   */
  async poolDepth(dex: SolanaDex, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<PoolDepth | BinDepth> {
    const { rpc, tokens } = this.reader();
    if (dex === 'meteora') return this.meteoraDepth(rpc, tokens, mintA, mintB, hint);
    const offer = await this.offerLike(dex, mintA, mintB, hint);
    const pool = await this.readClmmPool(rpc, dex, offer.address);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const [usd, vaults, day] = await Promise.all([this.rawUsd(tokens, mints, [pool.mintA, pool.mintB]), rpc.accounts([pool.vaultA, pool.vaultB]), this.dayOf(offer)]);
    const held = vaultAmounts(vaults[0], vaults[1]);
    if (!usd.size) {
      // no price from Jupiter, no stablecoin: the TVL of the pool's API over what its vaults hold at the pool's price
      const priceAB = priceOfSqrt(pool.sqrtPrice, mints.get(pool.mintA)!.decimals, mints.get(pool.mintB)!.decimals);
      const usdB = usdFromTvl(offer.tvlUsd, held, mints.get(pool.mintA)!.decimals, mints.get(pool.mintB)!.decimals, priceAB);
      if (usdB !== undefined) usd.set(pool.mintB, usdB);
    }
    const growth = this.books.note(offer.address, Number(pool.feeGrowthGlobalA) / 2 ** 64, Number(pool.feeGrowthGlobalB) / 2 ** 64);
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
      ...(held ? { held0: held[0], held1: held[1] } : {}),
      address: offer.address,
      ...(growth ? { growth } : {}),
      // the DEX's own fees of the last 24 hours, the liquidity's part
      ...(day.feesUsd1d !== undefined ? { live: { feesUsd1d: day.feesUsd1d } } : {}),
    };
  }

  /**
   * Address of the finder's pool (DefiLlama names none): by its fee and TVL, on Meteora by its bin step. Not for a pool
   * that lost most of its money since: what the finder says of it is out of date.
   */
  async findPool(dex: SolanaDex, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<string> {
    let address: string;
    let heldUsd: number | undefined;
    if (dex === 'meteora') {
      const { rpc, tokens } = this.reader();
      const mints = await this.mintInfos(rpc, [mintA, mintB]);
      const usd = await this.rawUsd(tokens, mints, [mintA, mintB]);
      const pair = await this.meteoraPairLike(rpc, mints, usd, mintA, mintB, hint);
      address = pair.address;
      heldUsd = (await this.pairsHold(rpc, [pair], mints, usd))[0];
    } else {
      const offer = await this.offerLike(dex, mintA, mintB, hint);
      ({ address, tvlUsd: heldUsd } = (await this.counted([offer]))[0]!);
    }
    if (hint.tvlUsd && heldUsd !== undefined && heldUsd * DEPTH_TVL_FACTOR < hint.tvlUsd) {
      throw new SolanaPositionError(`Im Pool liegen nur noch ${dollars(heldUsd)} statt ${dollars(hint.tvlUsd)}.`);
    }
    const doubt = await this.priceDoubt(dex, address, hint.feeRate);
    if (doubt) throw new SolanaPositionError(`${doubt.text}.`);
    return address;
  }

  /** What speaks against a pool's price before money goes in (src/pool-health.ts). */
  async priceDoubt(dex: SolanaDex, address: string, feeRate?: number): Promise<PoolDoubt | undefined> {
    const { rpc } = this.reader();
    const pool = await this.readPool(rpc, dex, address);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const { gap, tokens, own, silent } = await this.elsewhere(pool, mints, feeRate);
    // (no answer is not "nobody else has a price of it")
    return priceDoubt(gap, feeRate, tokens.map(([symbol, usd], index) => [symbol, usd, silent ? undefined : own[index]] as const));
  }

  /** A pool's price, whole token B per whole token A as they are stored: now, or at a tick (Meteora: a bin). */
  private storedPrice(pool: SolanaPool, mints: Map<string, MintInfo>, tick?: number): number {
    const [decimalsA, decimalsB] = [mints.get(pool.mintA)!.decimals, mints.get(pool.mintB)!.decimals];
    if (pool.dex === 'meteora') return binPrice(tick ?? pool.pair.activeId, pool.pair.binStep) * 10 ** (decimalsA - decimalsB);
    return priceOfSqrt(tick === undefined ? pool.sqrtPrice : sqrtPriceAtTick(tick, pool.dex), decimalsA, decimalsB);
  }

  /**
   * What the two tokens of a pool cost by others than the pool itself (dollars per whole stored token), and how far its
   * price is from that. DexScreener names the other pools. Jupiter prices a token wherever it is traded, in this very pool
   * if there is no other: its word counts for SOL and dollars, for any other token only where it speaks against the pool
   * (`own`: what it says of each). `silent`: whoever knows a missing price gave no answer.
   */
  private async elsewhere(
    pool: SolanaPool,
    mints: Map<string, MintInfo>,
    feePips?: number,
  ): Promise<{ gap?: number; tokens: [string, number | undefined][]; own: (number | undefined)[]; silent: boolean }> {
    const { tokens } = this.reader();
    const { market } = this.hooks;
    const both = [pool.mintA, pool.mintB];
    let silent = false;
    // (a price of before Jupiter fell silent says nothing against one of now)
    const infos = await tokens?.info(both, GUARD_PRICE_MAX_AGE_MS).catch(() => ((silent = !market), undefined));
    const own = both.map((mint) => {
      const usd = infos?.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      return usd !== undefined && usd > 0 ? usd * (mints.get(mint)!.uiMultiplier ?? 1) : undefined;
    });
    const usd = await Promise.all(
      both.map(async (mint, index) => {
        if (!market || (own[index] !== undefined && (mint === WSOL_MINT || SOLANA_DOLLARS.has(mint)))) return own[index];
        try {
          return (await market(mint, undefined, pool.address))?.usd;
        } catch {
          silent = true;
          return undefined;
        }
      }),
    );
    const price = this.storedPrice(pool, mints);
    const named = (values: readonly (number | undefined)[]) => both.map((mint, index): [string, number | undefined] => [mint === WSOL_MINT ? 'SOL' : tokens?.known(mint)?.symbol || shortAddress(mint), values[index]]);
    const gap = marketGap(price, usd[0], usd[1]);
    if (gap !== undefined) return { gap, tokens: named(usd), own, silent: false };
    const all = usd.map((value, index) => value ?? own[index]);
    const against = marketGap(price, all[0], all[1]);
    if (against !== undefined && isOffMarket(against, feePips)) return { gap: against, tokens: named(all), own, silent: false };
    return { tokens: named(usd), own, silent };
  }

  /**
   * What speaks against the pool's price of now (src/price-trust.ts): others name another one, or it is far beyond
   * `lower` … `upper` and nobody confirms it. Others are asked once it is far, or `anyway`.
   */
  private async farDoubt(pool: SolanaPool, mints: Map<string, MintInfo>, [lower, upper]: TrustedPrices, anyway = false): Promise<PriceDoubt | undefined> {
    const price = this.storedPrice(pool, mints);
    if (!anyway && strayed(price, lower, upper) === undefined) return undefined;
    const feePips = await this.feePips(this.need().rpc, pool);
    const share = strayed(price, lower, upper, feePips);
    if (share === undefined && !anyway) return undefined;
    const { tokens, silent } = await this.elsewhere(pool, mints, feePips);
    return farPriceDoubt({ price, share, feePips, tokens, silent });
  }

  /** How far the price of a position's pool is off the market now, for a question before money goes in by hand; undefined where it is not. */
  async offMarket(id: string): Promise<number | undefined> {
    const slot = this.slotOf(id);
    const { rpc } = this.need();
    const pool = await this.readPool(rpc, slot.dex, slot.pool);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const feePips = await this.feePips(rpc, pool);
    const { gap } = await this.elsewhere(pool, mints, feePips);
    return gap !== undefined && isOffMarket(gap, feePips) ? gap : undefined;
  }

  /** Orca's or Raydium's pool of the pair with the fee and about the TVL of the finder's (or less: emptied since). */
  private async offerLike(dex: ClmmDex, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<SolanaPoolOffer> {
    const offer = (await this.offersOf(mintA, mintB, dex, hint))[0];
    if (!offer) throw new SolanaPositionError(`Den Pool gibt es bei ${DEX_NAMES[dex]} nicht (mehr).`);
    // (its address says which one it is: the mean of a fee that moves is another one tomorrow)
    if (hint.feeRate !== undefined && offer.feeRate !== hint.feeRate && offer.address !== hint.address) throw new SolanaPositionError(`Kein Pool dieser Gebühr bei ${DEX_NAMES[dex]}.`);
    if (!offer.wanted) throw new SolanaPositionError(`Kein Pool mit ähnlichem TVL bei ${DEX_NAMES[dex]}.`);
    const shut = shutBecause(offer);
    if (shut) throw new ShutPoolError(shut);
    return offer;
  }

  /** Dollars per whole raw token (Jupiter's price is per shown token: scaled ones are worth their factor more). */
  private async rawUsd(tokens: SolanaTokens | undefined, mints: Map<string, MintInfo>, list: string[]): Promise<Map<string, number>> {
    const infos = await (tokens?.info(list) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>());
    const out = new Map<string, number>();
    for (const mint of list) {
      // Jupiter refuses many calls in a row: what it said before still counts (SOL's price alone tells the pool's money)
      const price = (infos.get(mint) ?? tokens?.known(mint))?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      if (price !== undefined && price > 0) out.set(mint, price * (mints.get(mint)?.uiMultiplier ?? 1));
    }
    return out;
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
    void tokens.info(mints).then(
      () => done?.(),
      // no answer is not "no logo": asked again
      () => fresh.forEach((mint) => this.warmed.delete(mint)),
    );
  }

  /**
   * Jupiter's logo of a mint, if it is known already (warmPrices asks for the mints of the finder); NO_LOGO for an
   * unchecked one with a famous name, or that Jupiter does not know at all.
   */
  logoOf(mint: string): string | undefined {
    const tokens = this.wallet?.tokens ?? this.hooks.tokens;
    const info = tokens?.known(mint);
    return tokens?.unchecked(mint) && (!info || famousName(info.symbol)) ? NO_LOGO : info?.logoUrl;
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
    const mints = await this.mintInfos(rpc, [mintA, mintB]);
    const usd = await this.rawUsd(tokens, mints, [mintA, mintB]);
    const pair = await this.meteoraPairLike(rpc, mints, usd, mintA, mintB, hint);
    const decimalsX = mints.get(pair.mintX)!.decimals;
    const decimalsY = mints.get(pair.mintY)!.decimals;
    // whole Y per whole X at the active bin
    const price = binPrice(pair.activeId, pair.binStep) * 10 ** (decimalsX - decimalsY);
    const usdX = usd.get(pair.mintX);
    const known = usd.get(pair.mintY) ?? (usdX !== undefined && price > 0 ? usdX / price : undefined);
    const [{ binStep, liquidityY, held }, day] = await Promise.all([this.binsAtPrice(rpc, pair, decimalsY), this.namedAt('meteora', pair.address).catch(() => undefined)]);
    const usdY = known ?? usdFromTvl(hint.tvlUsd, held, decimalsX, decimalsY, price);
    if (usdY === undefined || !(usdY > 0)) throw new SolanaPositionError('Für die Token des Paars gibt es keinen Dollarkurs.');
    // from DefiLlama's own TVL what the pair holds would only be that TVL again
    const heldUsd = known === undefined || !held ? undefined : heldDollars({ amount: held[0], decimals: decimalsX, usd: usdX }, { amount: held[1], decimals: decimalsY, usd: usdY }, price);
    // (its own fees of the last 24 hours have the part in them that moves with the market)
    const feesUsd1d = day?.[0].feesUsd1d;
    return { binStep, binUsd: liquidityY * usdY, ...(heldUsd !== undefined ? { heldUsd } : {}), address: pair.address, ...(feesUsd1d !== undefined ? { live: { feesUsd1d } } : {}) };
  }

  /** The Meteora pairs with the bin step (and base fee, if known) of the finder's pool, straight from the chain. */
  private async meteoraPairsLike(rpc: SolanaRpc, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<DlmmPair[]> {
    const binStep = hint.binStep;
    if (!binStep) throw new SolanaPositionError('Der Bin-Schritt des Pools ist unbekannt.');
    if (hint.address) {
      const named = await this.meteoraPairsAt(rpc, [hint.address], mintA, mintB, binStep, undefined);
      if (named.length) return named;
    }
    const baseFee = hint.feeRate !== undefined ? BigInt(Math.round(hint.feeRate * 1000)) : undefined;
    let presets = await this.meteoraPresets(rpc);
    let pairs = await this.meteoraPairsOf(rpc, mintA, mintB, binStep, baseFee, presets.list);
    if (!pairs.length && this.now() - presets.at > PRESETS_RETRY_MS) {
      presets = await this.meteoraPresets(rpc, true);
      pairs = await this.meteoraPairsOf(rpc, mintA, mintB, binStep, baseFee, presets.list);
    }
    if (!pairs.length) {
      // pairs of a creator's own key (MELANIA/USDC): Meteora's list names them, without it the one Jupiter routes through
      const keys = await this.meteoraNamed(ofPair(mintA, mintB)).then(
        (named) => named.map(({ address }) => address),
        async () => (await Promise.all([this.jupiterMeteoraKeys(mintA, mintB).catch(() => []), this.jupiterMeteoraKeys(mintB, mintA).catch(() => [])])).flat(),
      );
      pairs = await this.meteoraPairsAt(rpc, [...new Set(keys)], mintA, mintB, binStep, baseFee);
    }
    return pairs;
  }

  /** Meteora's pair with the bin step (and base fee, if known) of the finder's pool; of several the one with its TVL. */
  private async meteoraPairLike(rpc: SolanaRpc, mints: Map<string, MintInfo>, usd: Map<string, number>, mintA: string, mintB: string, hint: SolanaPoolHint): Promise<DlmmPair> {
    const pairs = await this.meteoraPairsLike(rpc, mintA, mintB, hint);
    if (!pairs.length) throw new SolanaPositionError('Das Meteora-Paar ist nicht zu finden.');
    if (pairs.length === 1 || !hint.tvlUsd) return pairs[0]!;
    const held = await this.pairsHold(rpc, pairs, mints, usd);
    const distance = (i: number) => Math.abs(Math.log(((held[i] ?? 0) + 1) / (hint.tvlUsd! + 1)));
    return pairs[pairs.map((_, i) => i).sort((a, b) => distance(a) - distance(b))[0]!]!;
  }

  /**
   * One bin's liquidity at a pair's price, in whole Y (median around the active bin: one bin can be nearly empty or very
   * full), and what the pair holds (raw X and Y).
   */
  private async binsAtPrice(rpc: SolanaRpc, pair: DlmmPair, decimalsY: number): Promise<{ binStep: number; liquidityY: number; held?: readonly [bigint, bigint] }> {
    const ids = Array.from({ length: 2 * DEPTH_BINS_EACH_SIDE + 1 }, (_, i) => pair.activeId - DEPTH_BINS_EACH_SIDE + i);
    const arrayIndexes = [...new Set(ids.map(binArrayIndex))];
    const [reserveX, reserveY, ...arrays] = await rpc.accounts([pair.reserveX, pair.reserveY, ...arrayIndexes.map((index) => meteoraBinArrayAddress(pair.address, index))]);
    const bins = new Map<number, DlmmBin>();
    const limitOrders = supportsLimitOrders(pair);
    arrays.forEach((account, i) => {
      if (account?.owner !== METEORA_DLMM_PROGRAM) return;
      for (const bin of parseDlmmBinArray(meteoraBinArrayAddress(pair.address, arrayIndexes[i]!), account.data, limitOrders).bins) bins.set(bin.id, bin);
    });
    const liquidity = ids.map((id) => (bins.has(id) ? binLiquidity(bins.get(id)!) : 0n)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const median = liquidity[Math.floor(liquidity.length / 2)]!;
    return { binStep: pair.binStep, liquidityY: Number(median) / 10 ** decimalsY, held: vaultAmounts(reserveX, reserveY) };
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
    /** `own`: the position's accounts a transaction opens or closes (their rent comes back, so it is no cost). */
    options: { pool: SolanaPool; watch: string[]; job?: SolanaJob; mark?: string; signer?: SolanaKeypair; rent?: bigint; own?: string[] },
  ): Promise<{ signature: string; changeA: bigint; changeB: bigint; sol: bigint }> {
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
    const allowed = new Set([...CLMM_DEXES.map(clmmProgram), METEORA_DLMM_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, MEMO_PROGRAM]);
    if (instructionPrograms(message).some((program) => !allowed.has(program))) throw new SolanaPositionError('Die Transaktion ruft ein unbekanntes Programm auf.');
    const watched = await wallet.watchList(message, options.watch);
    const own = options.own?.length ? (await wallet.watchList(message, options.own)).slice(1).filter((address) => !watched.includes(address)) : [];
    const before = await rpc.accounts([...watched, ...own]);
    progress('Simuliere die Transaktion …');
    const simulation = await rpc.simulate(unsigned, [...watched, ...own]);
    if (simulation.err) {
      if (shortOfSol(simulation.err, simulation.logs)) throw new SolanaShortOfSol('Zu wenig SOL in der Wallet für die Gebühren der Transaktion.');
      throw new SolanaPositionError(`Die Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
    }
    const seen = watched.length;
    const changes = checkOwnSimulation(owner, watched, before.slice(0, seen), simulation.accounts.slice(0, seen), spend, MAX_SOL_COST + (options.rent ?? 0n) + messageFee(message));
    const lamports = (account: RawAccount | undefined) => account?.lamports ?? 0n;
    const deposit = own.reduce((sum, _, i) => sum + lamports(simulation.accounts[seen + i]) - lamports(before[seen + i]), 0n);
    const solChange = changes.sol + deposit;
    const changeOf = (mint: string) => (mint === WSOL_MINT ? solChange : (changes.tokens.get(mint) ?? 0n));
    const changeA = changeOf(options.pool.mintA);
    const changeB = changeOf(options.pool.mintB);
    // in a pool with SOL fees and rents are part of its side's change already
    const solSide = options.pool.mintA === WSOL_MINT ? ('A' as const) : options.pool.mintB === WSOL_MINT ? ('B' as const) : undefined;
    const sol = solSide ? 0n : solChange;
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
        ...(sol !== 0n ? { sol: sol.toString() } : {}),
        ...(solSide ? { solSide } : {}),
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
    return { signature, changeA, changeB, sol };
  }

  /** Rent a deposit into a range leaves with the pool: its accounts that do not exist yet, and those that grow for it. */
  private async rangeRent(pool: ClmmPool, tickLower: number, tickUpper: number): Promise<{ rent: bigint; missing: number }> {
    const { rpc } = this.need();
    const needed = rangeAccounts(pool, tickLower, tickUpper);
    const accounts = await rpc.accounts(needed.map(({ address }) => address));
    const rents = await Promise.all(
      needed.map(async ({ bytes, ticks }, i): Promise<bigint> => {
        const account = accounts[i];
        if (!account) return rpc.rentExempt(bytes);
        const more = ticks ? growthOfArray(account.data, ticks, pool.tickSpacing) : 0;
        return more ? positive((await rpc.rentExempt(account.data.length + more)) - account.lamports) : 0n;
      }),
    );
    return { rent: rents.reduce((sum, rent) => sum + rent, 0n), missing: accounts.filter((account) => !account).length };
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
      const { signature, sol } = await this.unsent(async () => {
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
      this.touched(slot);
      slot.flowFrom = this.values.get(slot.id)?.v;
      slot.flowEarned = true;
      this.pay(slot, sol);
      this.note(slot, 'Gebühren und Rewards abgeholt.', signature);
      this.need().rpc.report?.(signature, { kind: 'claim', title: this.label(slot) });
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
      const { signature, sol, changeA, changeB } = await this.unsent(async () => {
        const view = await this.read(slot);
        const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward']);
        if (blocked) throw new SolanaPositionError(blocked);
        if (slot.dex === 'meteora') {
          // Meteora takes the share of every bin; its instruction has no minimum amounts, the simulation shows them
          const keys = this.meteoraKeysOf(view);
          return this.send(meteoraWithdrawPlan(keys, shareBps, all), new Map(), progress, { pool: view.pool, watch: this.meteoraWatch(view.pool, keys), own: all ? [keys.position.address] : [] });
        }
        const keys = this.keysOf(view);
        const liquidity = all ? keys.position.liquidity : (keys.position.liquidity * BigInt(shareBps)) / 10_000n;
        if (!all && liquidity === 0n) throw new SolanaPositionError('Der Anteil ist zu klein für die Position.');
        const minimum = withdrawMinimums(keys.pool, { ...keys.position, liquidity }, { a: view.tokenA.transferFee, b: view.tokenB.transferFee });
        return this.send(withdrawPlan(keys, minimum.a, minimum.b, all, liquidity), new Map(), progress, { pool: keys.pool, watch: this.watch(keys), own: all ? ownAccounts(keys) : [] });
      });
      this.touched(slot);
      if (all) {
        this.pay(slot, sol);
        this.recordExit(slot, changeA + big(slot.leftoverA), changeB + big(slot.leftoverB));
        this.need().rpc.report?.(signature, { kind: 'withdraw', title: `Auflösen ${this.label(slot)}` });
        this.hooks.log('meldung', `Solana-Position aufgelöst: ${this.label(slot)}. Alles liegt im Wallet.`, this.label(slot));
        this.remove(id);
        return signature;
      }
      slot.flowFrom = this.values.get(slot.id)?.v;
      this.pay(slot, sol);
      const percent = (shareBps / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
      this.note(slot, `${percent} % abgezogen, mit Gebühren und Rewards; liegt im Wallet.`, signature);
      this.need().rpc.report?.(signature, { kind: 'withdraw', title: this.label(slot) });
      this.save();
      this.hooks.log('info', `${this.label(slot)}: ${percent} % abgezogen.`, this.label(slot));
      await this.read(slot).catch(() => undefined);
      this.bump();
      return signature;
    });
  }

  /**
   * Takes everything out, collects and closes the position (its rent comes back); the app forgets it. With `to` (mint of
   * one of its tokens, or a dollar token) the rest is swapped into it afterwards; rewards in other tokens stay in the wallet.
   */
  exit(id: string, progress: (text: string) => void, to?: string): Promise<string | undefined> {
    if (!to) return this.decrease(id, 10_000, progress);
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (slot.job) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
      const view = await this.read(slot);
      if (slot.dex === 'meteora') this.meteoraKeysOf(view);
      else this.keysOf(view);
      if (to !== view.tokenA.mint && to !== view.tokenB.mint && !SOLANA_DOLLARS.has(to)) throw new SolanaPositionError('Diesen Token hat die Position nicht.');
      this.startExit(slot, { to });
      try {
        await this.runJob(slot, progress);
      } catch (error) {
        this.undoExit(slot);
        throw error;
      }
      if (this.exitPending(id)) throw new SolanaPositionError(slot.lastError ?? 'Das Auflösen ist noch nicht fertig; der Bot macht weiter.');
      return undefined;
    });
  }

  /** An exit of the user that failed before anything went out: the position stays as it was. */
  private undoExit(slot: SolanaSlot): void {
    const job = slot.job;
    if (!job || job.progressed || job.out) return;
    slot.leftoverA = job.budgetA;
    slot.leftoverB = job.budgetB;
    slot.job = undefined;
    slot.failures = 0;
    slot.retryAt = undefined;
    slot.lastError = undefined;
    this.save();
    this.bump();
  }

  /**
   * Asks the bot to close the position (a protection fired): at once, or as soon as a transaction that is out has
   * landed. A rebalance that has the tokens in the wallet already does not open a new position any more. Resolves after
   * the bot's round (the exit may still go on later, see `exitPending`).
   */
  requestExit(id: string, to?: string, reason?: string): Promise<void> {
    const slot = this.slotOf(id);
    slot.exitAsked = { ...(to ? { to } : {}), ...(reason ? { reason } : {}) };
    // a job that pauses after an error tries again now: the exit waits for it
    slot.retryAt = undefined;
    this.save();
    this.bump();
    return this.run();
  }

  /** Closing the position was asked for or runs (a move to another pool does not count, see `moving`). */
  exitPending(id: string): boolean {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot) return false;
    return slot.exitAsked !== undefined ? !slot.exitAsked.move : slot.job?.kind === 'exit' && !slot.job.move;
  }

  /** The position is on its way to another pool (the pool switcher). */
  moving(id: string): SolanaMove | undefined {
    const slot = this.slots.find((entry) => entry.id === id);
    return slot?.exitAsked?.move ?? slot?.job?.move;
  }

  /**
   * Looks at a move of a position before anything is closed: the pool takes the pair and the range, and what the move
   * costs. Throws with the reason if it does not work.
   */
  async lookAtMove(id: string, target: { dex: SolanaDex; pool: string }): Promise<SolanaMoveLook> {
    const slot = this.slotOf(id);
    if (slot.job || slot.exitAsked) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
    if (slot.pool === target.pool) throw new SolanaPositionError('Die Position liegt schon in diesem Pool.');
    const { rpc } = this.need();
    const [from, pool] = await Promise.all([this.readPool(rpc, slot.dex, slot.pool), this.readPool(rpc, target.dex, target.pool)]);
    if ([from.mintA, from.mintB].sort().join() !== [pool.mintA, pool.mintB].sort().join()) throw new SolanaPositionError('Der andere Pool hat nicht dieselben Token.');
    const leave = poolBlocked(from, ['decrease', 'collectFee', 'collectReward']);
    if (leave) throw new SolanaPositionError(leave);
    const open = poolBlocked(pool, ['open']);
    if (open) throw new SolanaPositionError(open);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    this.refuseTokens(pool, mints);
    let rent: bigint;
    if (pool.dex === 'meteora') {
      const step = pool.pair.binStep;
      const { down, up } = this.binsOf(pool, rangeOf(slot));
      const reach = reachOfRange(slot.rangePercent, step);
      // a pair with small bins ends long before a wide range does (at most 69 bins a position)
      if (!slot.autoRange && !reach.enough) {
        throw new SolanaPositionError(`Meteora schafft in diesem Pool höchstens ±${percentText(reach.percent)} %, die Position hat ±${percentText(slot.rangePercent)} %.`);
      }
      rent = (await this.binArrayRent(pool.address, pool.pair.activeId - down, pool.pair.activeId + up)).rent;
    } else {
      const { below, above } = rangeOf(slot);
      const range = rangeAround(pool, below, above);
      ({ rent } = await this.rangeRent(pool, range.tickLower, range.tickUpper));
    }
    const [feeFrom, feePips] = await Promise.all([this.feePips(rpc, from), this.feePips(rpc, pool)]);
    const named = (of: SolanaPool, fee: number): SolanaMove => ({
      dex: of.dex,
      pool: of.address,
      mintA: of.mintA,
      name: `${DEX_NAMES[of.dex]} ${(fee / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 3 })} %`,
      price: this.storedPrice(of, mints),
    });
    return { move: named(pool, feePips), back: named(from, feeFrom), lamports: rent + MOVE_LAMPORTS, feePips: feePips + transferPips(pool, mints) };
  }

  /**
   * Moves the position to another pool of its pair: takes it out (rewards go into the pair), swaps into the ratio of the
   * new range and opens it there, with the settings it has. Kept in the slot like an exit, so a restart goes on.
   */
  requestMove(id: string, look: Pick<SolanaMoveLook, 'move' | 'back'>, reason?: string): Promise<void> {
    const slot = this.slotOf(id);
    if (slot.job || slot.exitAsked) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
    slot.exitAsked = { move: look.move, back: look.back, ...(reason ? { reason } : {}) };
    slot.retryAt = undefined;
    this.save();
    this.bump();
    return this.run();
  }

  /** No automatic rebalance before `until` (a protection is about to close the position); undefined: go on. */
  holdRebalance(id: string, until: number | undefined): void {
    if (until === undefined) this.guardHolds.delete(id);
    else this.guardHolds.set(id, until);
  }

  /** Why the bot leaves a position out of range alone right now (the daily limit, a protection, the price of its pool). */
  holdOf(id: string): SolanaHold | undefined {
    const slot = this.slots.find((entry) => entry.id === id);
    return this.holds.get(id) ?? (slot?.doubt?.text ? 'price' : slot?.swapDoubt?.text ? 'swap' : undefined);
  }

  /** What "Compound automatisch" waits for at a position (as of the last look). */
  compoundLook(id: string): SolanaCompoundLook | undefined {
    return this.looks.get(id);
  }

  /** Rebalances of a position in the last 24 hours. */
  rebalancesToday(slot: SolanaSlot): number {
    return (slot.rebalances ?? []).filter((at) => this.now() - at < DAY_MS).length;
  }

  /** Seconds until the bot wants to look again (a wait at the edge of a range ends, a job goes on), if any. */
  nextLook(): number | undefined {
    const now = this.now();
    let at = Infinity;
    for (const slot of this.slots) {
      if (slot.job || slot.exitAsked) at = Math.min(at, slot.retryAt ?? now + 15_000);
      else if (slot.mode === 'automatisch' && slot.outSince !== undefined && this.holdOf(slot.id) === 'swap') at = Math.min(at, now + SWAP_WAIT_MS);
      else if (slot.mode === 'automatisch' && slot.outSince !== undefined && !this.holdOf(slot.id)) at = Math.min(at, Math.max(slot.outSince + slot.waitSeconds * 1000, slot.retryAt ?? 0));
    }
    return at === Infinity ? undefined : Math.max(5, Math.ceil((at - now) / 1000));
  }

  /** The position as it is on the chain now (the pool switcher). */
  look(id: string): Promise<SolanaPositionView> {
    return this.read(this.slotOf(id));
  }

  /**
   * The position as it is now and the dollar price of one of its tokens, for a protection: the pool's own price when the
   * other token is a dollar stablecoin (it moves with every swap), else Jupiter's of the last seconds.
   */
  async guardLook(id: string, mint: string): Promise<{ view: SolanaPositionView; priceUsd?: number }> {
    const slot = this.slotOf(id);
    const view = await this.read(slot);
    const { tokenA, tokenB, price } = view;
    if (mint === tokenA.mint && SOLANA_DOLLARS.has(tokenB.mint) && price > 0) return { view, priceUsd: price };
    if (mint === tokenB.mint && SOLANA_DOLLARS.has(tokenA.mint) && price > 0) return { view, priceUsd: 1 / price };
    const info = await this.need().wallet.tokens.info([mint], GUARD_PRICE_MAX_AGE_MS);
    return { view, priceUsd: info.get(mint)?.usdPrice };
  }

  /** Opens a new position with the amounts (the bot swaps into the ratio first); it starts in `mode`. */
  create(
    input: { dex: SolanaDex; pool: string; amountA: bigint; amountB: bigint; rangePercent: number; range?: RangeWidth; autoRange?: boolean; mode: SolanaPositionMode },
    progress: (text: string) => void,
  ): Promise<SolanaSlot> {
    return this.exclusive(async () => {
      const { rpc } = this.need();
      const pool = await this.readPool(rpc, input.dex, input.pool);
      const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
      this.refuseTokens(pool, mints);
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
        ...(input.autoRange ? { autoRange: true } : {}),
        waitSeconds: DEFAULT_WAIT_SECONDS,
        compoundHours: DEFAULT_COMPOUND_HOURS,
        compoundAuto: true,
        addedAt: this.now(),
        history: [],
        job: { kind: 'create', step: 'swap', startedAt: this.now(), budgetA: input.amountA.toString(), budgetB: input.amountB.toString(), prices: [this.storedPrice(pool, mints), this.storedPrice(pool, mints)] },
      };
      if (input.range) setRange(slot, input.range);
      this.slots.push(slot);
      this.save();
      this.bump();
      try {
        await this.runJob(slot, progress);
        if (slot.job?.doubt && !slot.job.progressed) throw new SolanaPositionError(slot.lastError!);
      } catch (error) {
        // nothing went out: the app forgets the attempt (the money never left the wallet)
        if (slot.job && !slot.job.progressed && !slot.job.out) {
          this.slots = this.slots.filter((entry) => entry !== slot);
          this.save();
          this.bump();
        }
        throw error;
      }
      if (slot.job) throw new SolanaPositionError(this.waitText(slot, slot.job) ?? slot.lastError ?? 'Das Anlegen ist noch nicht fertig; der Bot macht weiter.');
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
      const valueBefore = this.values.get(slot.id)?.v;
      slot.job = {
        kind: 'increase',
        step: 'swap',
        startedAt: this.now(),
        budgetA: amountA.toString(),
        budgetB: amountB.toString(),
        ...(valueBefore !== undefined ? { valueBefore } : {}),
      };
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

  /** Rebalances now (also in "Nur beobachten"): new range around the price, whatever others say of it (the question before said it). */
  rebalanceNow(id: string, progress: (text: string) => void): Promise<void> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (!slot.job) {
        const view = await this.read(slot);
        const dear = await this.swapDoubtOf(slot, view);
        if (dear) throw new SolanaPositionError(`Nicht neu aufgestellt: ${dear.text}. Die Position bleibt, wie sie ist.`);
        await this.startRebalance(slot, view.pool, true);
      }
      await this.runJob(slot, progress);
      const waits = slot.job && this.waitText(slot, slot.job);
      if (waits) throw new SolanaPositionError(waits);
    });
  }

  /** Puts the open fees and rewards back in now, however much they are. */
  compoundNow(id: string, progress: (text: string) => void): Promise<void> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (!slot.job) {
        const view = await this.read(slot);
        const blocked = poolBlocked(view.pool, ['collectFee', 'collectReward', 'open']);
        if (blocked) throw new SolanaPositionError(blocked);
        if (!view.position || !(view.compoundUsd ?? 0)) throw new SolanaPositionError('Es gibt gerade nichts zum Einzahlen.');
        this.startJob(slot, 'compound');
      }
      await this.runJob(slot, progress);
    });
  }

  /** A job that waits after a failure goes on now. */
  resume(id: string): void {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot?.job) return;
    slot.retryAt = undefined;
    // it waited for another price: the user goes on with the one there is
    if (slot.job.doubt) {
      slot.job.prices = undefined;
      slot.job.ownPrice = true;
    }
    this.save();
    this.bump();
    void this.run();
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
      // whatever went in or out stays so: no profit or loss
      if (job.progressed && slot.stats) slot.flowFrom = job.valueBefore ?? slot.stats.samples[slot.stats.samples.length - 1]?.v;
      this.note(slot, 'Vorgang abgebrochen; was er abgezogen hatte, liegt im Wallet.');
      // a position being opened, or one already closed for its rebalance, is gone
      if (!slot.mint || job.closed) {
        this.archive(slot, 'Vorgang abgebrochen, Position geschlossen.');
        this.slots = this.slots.filter((entry) => entry !== slot);
        this.forget(slot.id);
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
          if (slot.exitAsked) this.exitInstead(slot);
          if (!slot.job && slot.mode === 'automatisch') await this.decide(slot, await this.read(slot));
          else if (!slot.job && slot.mode === 'beobachten' && slot.mint) this.watchOnly(slot, await this.read(slot));
          if (slot.job) await this.runJob(slot, () => undefined);
          // asked for while the job had a transaction out
          if (slot.exitAsked && !slot.job && this.slots.includes(slot)) {
            this.exitInstead(slot);
            if (slot.job) await this.runJob(slot, () => undefined);
          }
        } catch (error) {
          this.errors.set(slot.id, error instanceof Error ? error.message : String(error));
        }
      }
      this.bumpIfChanged();
    });
  }

  /**
   * Starts the exit that was asked for. A rebalance or compound that has nothing out turns into it: what it took out is
   * in its budget, a position that still exists is closed.
   */
  private exitInstead(slot: SolanaSlot): void {
    const asked = slot.exitAsked;
    if (!asked || slot.job?.kind === 'exit') {
      // on its way to another pool: a protection or the user closes it instead, what is out stays out
      if (asked && !asked.move && slot.job?.move) {
        slot.job.move = undefined;
        slot.job.back = undefined;
        slot.job.to = asked.to;
        slot.job.reason = asked.reason;
        this.note(slot, `Umzug abgebrochen${asked.reason ? ` (${asked.reason})` : ''}: Die Position wird aufgelöst.`);
      }
      slot.exitAsked = undefined;
      return;
    }
    const job = slot.job;
    // a transaction that is out must be settled first; an opening or increase of the user ends first
    if (job?.out || (job?.kind === 'create' && !job.move) || job?.kind === 'increase') return;
    if (job) {
      slot.leftoverA = job.budgetA;
      slot.leftoverB = job.budgetB;
      slot.job = undefined;
    }
    this.startExit(slot, asked);
    if (job?.closed && slot.job) Object.assign(slot.job, { closed: true, progressed: true, step: 'swap' });
    this.save();
  }

  private startExit(slot: SolanaSlot, asked: SolanaExitAsk): void {
    const unitUsd = unitUsdOf(this.views.get(slot.id) ?? this.lastViews.get(slot.id));
    slot.job = {
      kind: 'exit',
      step: 'withdraw',
      startedAt: this.now(),
      budgetA: slot.leftoverA ?? '0',
      budgetB: slot.leftoverB ?? '0',
      ...(asked.to ? { to: asked.to } : {}),
      ...(asked.reason ? { reason: asked.reason } : {}),
      ...(asked.move && asked.back ? { move: asked.move, back: asked.back } : {}),
      ...(unitUsd ? { unitUsd } : {}),
    };
    slot.leftoverA = undefined;
    slot.leftoverB = undefined;
    slot.exitAsked = undefined;
    slot.doubt = undefined;
    slot.swapDoubt = undefined;
    slot.failures = 0;
    const what = `${slot.job.move ? `Umzug nach ${slot.job.move.name}` : 'Auflösen'} gestartet`;
    const why = asked.reason ? ` (${asked.reason})` : '';
    this.note(slot, `${what}${why}.`);
    this.save();
    this.hooks.log('info', `${what}: ${this.label(slot)}${why}.`, this.label(slot));
  }

  /** "Nur beobachten": says that the price left the range (once it stayed out for the waiting time), and that it is back. */
  private watchOnly(slot: SolanaSlot, view: SolanaPositionView): void {
    if (!view.position || view.notOwned || view.position.liquidity === 0n) return;
    if (view.inRange) {
      if (slot.outSince === undefined) return;
      slot.outSince = undefined;
      if (slot.outTold) this.hooks.log('info', `${this.label(slot)} ist wieder im Bereich.`, this.label(slot));
      slot.outTold = undefined;
      this.save();
      return;
    }
    if (slot.outSince === undefined) {
      slot.outSince = this.now();
      this.save();
    }
    if (slot.outTold || this.now() - slot.outSince < slot.waitSeconds * 1000) return;
    slot.outTold = true;
    this.save();
    const text = `⚠️ ${this.label(slot)} ist aus dem Bereich und verdient gerade nichts. Modus „Nur beobachten“: Der Bot stellt sie nicht neu auf.`;
    this.hooks.log('meldung', text, this.label(slot));
    this.hooks.notify?.(text);
  }

  /** Starts a rebalance or compound if the position needs one (only in "Automatisch"). */
  private async decide(slot: SolanaSlot, view: SolanaPositionView): Promise<void> {
    if (slot.mode !== 'automatisch' || !view.position || view.notOwned) return;
    // an empty position (everything taken out by hand) has nothing to look after
    if (view.position.liquidity === 0n) return;
    if (!view.inRange) {
      if (slot.outSince === undefined) {
        slot.outSince = this.now();
        this.save();
        // the numbers of the pool are read while the bot waits: the money is out of the position for less time
        if (slot.autoRange) void this.ranges(slot.id).catch(() => undefined);
      }
      if (this.now() - slot.outSince < slot.waitSeconds * 1000) return;
      const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', 'open']);
      if (blocked) {
        // Raydium switched the pool off: the position stays as it is until it is on again
        this.errors.set(slot.id, `${blocked} Der Bot wartet.`);
        return;
      }
      if ((this.guardHolds.get(slot.id) ?? 0) > this.now() || this.hooks.guarded?.(slot.id)) {
        this.holds.set(slot.id, 'guard');
        return;
      }
      if (this.limitReached(slot)) return;
      this.holds.delete(slot.id);
      if (await this.waitsOutside(slot, view.pool, view.position)) return;
      if (await this.waitsForSwap(slot, view)) return;
      await this.startRebalance(slot, view.pool);
      return;
    }
    this.holds.delete(slot.id);
    if (slot.outSince !== undefined || slot.doubt || slot.swapDoubt) {
      slot.outSince = undefined;
      slot.doubt = undefined;
      slot.swapDoubt = undefined;
      this.save();
    }
    if ((await this.compoundDue(slot, view)) && !poolBlocked(view.pool, ['collectFee', 'collectReward', 'open'])) this.startJob(slot, 'compound');
  }

  /** Out of range, but the pool's price is one to wait out: the position stays; a message says so when it goes on. */
  private async waitsOutside(slot: SolanaSlot, pool: SolanaPool, { tickLower, tickUpper }: SolanaPosition): Promise<boolean> {
    const mints = await this.mintInfos(this.need().rpc, [pool.mintA, pool.mintB]);
    const doubt = await this.farDoubt(pool, mints, [this.storedPrice(pool, mints, tickLower), this.storedPrice(pool, mints, tickUpper)], true);
    const before = slot.doubt;
    const { kept, text, tell } = nextDoubt(before, doubt, this.now());
    slot.doubt = kept;
    if (!sameDoubt(before, kept) || before?.text !== text) this.save();
    if (!text) return false;
    if (!before?.text || tell) {
      const message = `${text}. ${PRICE_LOSS}: Der Bot wartet, bis der Preis passt. Soll er es trotzdem tun, tippe an der Position auf „Neu aufstellen“.`;
      this.hooks.log(tell ? 'meldung' : 'info', `${this.label(slot)}: ${message}`, this.label(slot));
      if (tell) this.hooks.notify?.(`⏸ ${this.label(slot)}: ${message}`);
    }
    return true;
  }

  // ---------------------------------------------------------------- what a swap may cost (src/swap-guard.ts)

  private async limitOf(pool: SolanaPool, mints: Map<string, MintInfo>): Promise<SwapLimit> {
    const steady = [pool.mintA, pool.mintB].every((mint) => SOLANA_DOLLARS.has(mint) || currencyAt(undefined, mint) !== undefined);
    return swapLimit(steady, (await this.feePips(this.need().rpc, pool)) + transferPips(pool, mints));
  }

  /** What a swap of the pair's tokens loses against the pool's price of now. */
  private costOf(pool: SolanaPool, sell: 'A' | 'B', amount: bigint, out: bigint): number {
    const ratio = poolRatio(pool);
    return swapCost(sell === 'A' ? Number(amount) * ratio : Number(amount) / ratio, Number(out));
  }

  /**
   * Before a rebalance takes the position apart: would its swap cost too much now? Then the position stays as it is, and
   * the next look (half a minute later) plans the range anew around the price of then.
   */
  private async waitsForSwap(slot: SolanaSlot, view: SolanaPositionView): Promise<boolean> {
    const before = slot.swapDoubt;
    const { kept, text, tell } = nextDoubt(before, await this.swapDoubtOf(slot, view), this.now());
    slot.swapDoubt = kept;
    if (!sameDoubt(before, kept) || before?.text !== text) this.save();
    if (!text) return false;
    if (!before?.text || tell) {
      const message = `${text}. Die Position bleibt so lange, wie sie ist. ${SWAP_WAITS}`;
      this.hooks.log(tell ? 'meldung' : 'info', `${this.label(slot)}: ${message}`, this.label(slot));
      if (tell) this.hooks.notify?.(`⏸ ${this.label(slot)}: ${message}`);
    }
    return true;
  }

  /** What speaks against the swap a rebalance of this position would need now. */
  private async swapDoubtOf(slot: SolanaSlot, view: SolanaPositionView): Promise<PriceDoubt | undefined> {
    const { pool } = view;
    if (!this.trader || !view.position) return undefined;
    const a = view.amountA + view.feeA + big(slot.leftoverA);
    const b = view.amountB + view.feeB + big(slot.leftoverB);
    const width = rangeOf(slot);
    let swap: { sell: 'A' | 'B'; amount: bigint } | undefined;
    if (pool.dex === 'meteora') {
      const { down, up } = this.binsOf(pool, width);
      const { activeId, binStep } = pool.pair;
      swap = meteoraSwapForRange(activeId, activeId - down, activeId + up, a, b, binPrice(activeId, binStep));
    } else {
      const range = rangeAround(pool, width.below, width.above);
      swap = swapForRange(pool.sqrtPrice, sqrtPriceAtTick(range.tickLower, pool.dex), sqrtPriceAtTick(range.tickUpper, pool.dex), a, b);
    }
    if (!swap) return undefined;
    const mints = await this.mintInfos(this.need().rpc, [pool.mintA, pool.mintB]);
    const [from, into] = swap.sell === 'A' ? [view.tokenA, view.tokenB] : [view.tokenB, view.tokenA];
    const native = (mint: string) => (mint === WSOL_MINT ? NATIVE_SOL : mint);
    const decimals = mints.get(from.mint)!.decimals;
    // (the tokens lie in the position still: an offer is asked for as if the wallet held them)
    const holding: SolanaHolding = { mint: native(from.mint), symbol: from.symbol, decimals, amount: swap.amount, uiAmount: Number(swap.amount) / 10 ** decimals, accounts: [], verified: true };
    try {
      const plan = await this.trader.prepare(holding, native(into.mint), swap.amount, SLIPPAGE_BPS);
      return swapDoubt(this.costOf(pool, swap.sell, swap.amount, plan.quotes[0]?.outAmount ?? 0n), await this.limitOf(pool, mints));
    } catch (error) {
      // nobody offers the swap now: taken out, the money would only lie in the wallet
      return { text: `Für den Tausch ins neue Verhältnis gibt es gerade kein Angebot (${(error instanceof Error ? error.message : String(error)).replace(/\.$/, '')})` };
    }
  }

  /** Pauses a job whose swap costs too much now (its tokens lie in the wallet): range and swap are planned anew with each look. */
  private pauseForSwap(slot: SolanaSlot, job: SolanaJob): void {
    const { kept, text, tell } = nextDoubt(job.swapDoubt, { text: job.swapDoubt!.text! }, this.now());
    const first = slot.lastError !== `${text}.`;
    job.swapDoubt = kept;
    job.tickLower = undefined;
    job.tickUpper = undefined;
    slot.retryAt = this.now() + SWAP_WAIT_MS;
    slot.lastError = `${text}.`;
    if (!first && !tell) return;
    const message = this.waitText(slot, job)!;
    this.hooks.log(tell ? 'meldung' : 'info', `${this.label(slot)}: ${message}`, this.label(slot));
    if (tell) {
      this.note(slot, message, undefined, true);
      this.hooks.notify?.(`⏸ ${this.label(slot)}: ${message}`);
    }
  }

  /** Pauses a job that opens a new range while its pool has such a price since it began (its tokens lie in the wallet). */
  private async waitsForPrice(slot: SolanaSlot, job: SolanaJob, pool: SolanaPool, mints: Map<string, MintInfo>): Promise<boolean> {
    const price = this.storedPrice(pool, mints);
    const prices = job.prices ?? [price, price];
    const first = !job.doubt;
    const { kept, text, tell } = nextDoubt(job.doubt, await this.farDoubt(pool, mints, prices), this.now());
    if (!text) {
      // (the one it began at stays the measure while the price is close to it: many small steps are a far one)
      if (!job.prices || strayed(price, ...prices) !== undefined) job.prices = [price, price];
      if (!first) {
        slot.retryAt = undefined;
        slot.lastError = undefined;
      }
      job.doubt = undefined;
      return false;
    }
    job.doubt = kept;
    slot.retryAt = this.now() + PRICE_WAIT_MS;
    slot.lastError = `${text}. ${PRICE_LOSS}.`;
    if (first || tell) {
      const message = this.waitText(slot, job)!;
      if (first) this.note(slot, message, undefined, true);
      this.hooks.log(tell ? 'meldung' : 'info', `${this.label(slot)}: ${message}`, this.label(slot));
      if (tell) this.hooks.notify?.(`⏸ ${this.label(slot)}: ${message}`);
    }
    return true;
  }

  /** What a job says that waits for another price. */
  private waitText(slot: SolanaSlot, job: SolanaJob): string | undefined {
    if (job.swapDoubt) return `${job.move ? 'Umzug' : JOB_NAMES[job.kind]} wartet: ${slot.lastError}${job.progressed ? ' Die Tokens liegen so lange im Wallet.' : ''} ${SWAP_WAITS}`;
    if (!job.doubt) return undefined;
    return `${job.move ? 'Umzug' : JOB_NAMES[job.kind]} wartet: ${slot.lastError}${job.progressed ? ' Die Tokens liegen so lange im Wallet.' : ''} Der Bot sieht alle ${PRICE_WAIT_MS / 60_000} Minuten nach. „Jetzt weiter“ an der Position nimmt den Preis, wie er ist.`;
  }

  /** The position had as many rebalances in 24 hours as the app's setting allows (told once a day). */
  private limitReached(slot: SolanaSlot): boolean {
    const limit = this.hooks.dailyLimit?.() ?? 0;
    if (limit <= 0 || this.rebalancesToday(slot) < limit) return false;
    this.holds.set(slot.id, 'limit');
    if (slot.limitToldAt === undefined || this.now() - slot.limitToldAt >= DAY_MS) {
      slot.limitToldAt = this.now();
      this.save();
      const text = `${this.label(slot)}: Tageslimit erreicht (${limit} Rebalances in 24 h), der Bot wartet. Höher stellen lässt es sich unter Optionen → „Bot und Telegram“.`;
      this.hooks.log('meldung', text, this.label(slot));
      this.hooks.notify?.(text);
    }
    return true;
  }

  /** Whether the earnings should go back into the position now. */
  private async compoundDue(slot: SolanaSlot, view: SolanaPositionView): Promise<boolean> {
    const since = this.now() - (slot.lastCompoundAt ?? slot.addedAt);
    const earned = view.compoundUsd ?? 0;
    const planned = (hours: number) => hours > 0 && since >= hours * 3_600_000 && earned >= MIN_COMPOUND_USD;
    if (!slot.compoundAuto) return planned(slot.compoundHours);
    const cost = await this.compoundCostUsd(view);
    if (cost === undefined || view.compoundUsd === undefined || !view.valueUsd) {
      // without prices the schedule decides
      this.looks.delete(slot.id);
      return planned(slot.compoundHours > 0 ? slot.compoundHours : DEFAULT_COMPOUND_HOURS);
    }
    const targetUsd = Math.max(compoundTarget(view.valueUsd, cost), 2 * cost, MIN_COMPOUND_USD);
    this.looks.set(slot.id, { targetUsd, earnedUsd: earned });
    return earned >= targetUsd && since >= COMPOUND_AUTO_MIN_HOURS * 3_600_000;
  }

  /** What the transactions of a compound cost in dollars (undefined without a price of SOL). */
  private async compoundCostUsd(view: SolanaPositionView): Promise<number | undefined> {
    const own = view.tokenA.mint === WSOL_MINT ? view.tokenA.usdPrice : view.tokenB.mint === WSOL_MINT ? view.tokenB.usdPrice : undefined;
    const usd = own ?? (await this.need().wallet.tokens.info([WSOL_MINT]).catch(() => new Map<string, SolanaTokenInfo>())).get(WSOL_MINT)?.usdPrice;
    return usd === undefined ? undefined : (COMPOUND_LAMPORTS / 1e9) * usd;
  }

  /** A rebalance around the price the pool has now (`byHand`: whatever others say of it). */
  private async startRebalance(slot: SolanaSlot, pool: SolanaPool, byHand = false): Promise<void> {
    this.startJob(slot, 'rebalance', this.storedPrice(pool, await this.mintInfos(this.need().rpc, [pool.mintA, pool.mintB])), byHand);
  }

  private startJob(slot: SolanaSlot, kind: 'rebalance' | 'compound', price?: number, byHand = false): void {
    slot.job = {
      kind,
      step: 'withdraw',
      startedAt: this.now(),
      budgetA: slot.leftoverA ?? '0',
      budgetB: slot.leftoverB ?? '0',
      ...(price !== undefined ? { prices: [price, price] } : {}),
      ...(byHand ? { ownPrice: true as const } : {}),
    };
    slot.doubt = undefined;
    slot.swapDoubt = undefined;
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
      // a protection fired meanwhile: no new position any more
      if (slot.exitAsked) this.exitInstead(slot);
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
        if (error instanceof SolanaShortOfSol) {
          this.waitForSol(slot, text);
          throw error;
        }
        slot.failures = (slot.failures ?? 0) + 1;
        const moving = slot.job;
        if (moving?.kind === 'create' && moving.back && moving.closed && !moving.out && slot.failures >= MOVE_MAX_FAILURES) {
          this.note(slot, `${moving.move?.name} nimmt die Position nicht: ${text} Sie geht zurück in ${moving.back.name}.`, undefined, true);
          this.hooks.log('warnung', `${this.label(slot)}: Umzug gescheitert, zurück in ${moving.back.name}. ${text}`, this.label(slot));
          this.moveOn(slot, moving, moving.back);
          retried = 0;
          continue;
        }
        const pauses = slot.job?.kind === 'exit' ? EXIT_RETRY_MINUTES : RETRY_MINUTES;
        const minutes = pauses[Math.min(slot.failures - 1, pauses.length - 1)]!;
        slot.retryAt = this.now() + minutes * 60_000;
        slot.lastError = text;
        this.note(slot, `Fehler: ${text} Neuer Versuch in ${minutes} min.`, undefined, true);
        if (error instanceof SolanaPoorOffer) this.tellPoorOffer(slot, text);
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
      slot.solShortSince = undefined;
      this.save();
    }
  }

  /** A rebalance or move waits for a better offer, its money out of the pool: the user is told once. */
  private tellPoorOffer(slot: SolanaSlot, text: string): void {
    const { job } = slot;
    if (!job || job.refusedTold || !job.progressed || (job.kind === 'create' && !job.move)) return;
    job.refusedTold = true;
    const told = `${this.label(slot)}: ${job.move ? 'Umzug' : 'Rebalance'} wartet: ${text} Der Bot versucht es von selbst weiter; abbrechen kannst du es auf der Karte der Position.`;
    this.hooks.log('meldung', told, this.label(slot));
    this.hooks.notify?.(told);
  }

  /** The wallet has too little SOL: the job waits (it looks every five minutes), the user is told once. */
  private waitForSol(slot: SolanaSlot, text: string): void {
    slot.retryAt = this.now() + SOL_RETRY_MS;
    slot.lastError = text;
    const kind = slot.job?.kind;
    if (slot.solShortSince === undefined && (slot.job?.move || (kind !== 'create' && kind !== 'increase'))) {
      slot.solShortSince = this.now();
      const what = slot.job?.move ? 'Umzug' : kind === 'exit' ? 'Auflösen' : kind === 'compound' ? 'Compound' : 'Rebalance';
      const told = `${what} wartet: ${text}${slot.job?.progressed ? ' Die Tokens liegen bis dahin im Wallet.' : ''} Sobald SOL da ist, geht es weiter.`;
      this.note(slot, told, undefined, true);
      this.hooks.log('meldung', `${this.label(slot)}: ${told}`, this.label(slot));
      this.hooks.notify?.(`${this.label(slot)}: ${told}`);
    }
    this.save();
    this.bump();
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
    return parseClmmPosition(slot.dex, address, account.data);
  }

  /** SOL a transaction took from the wallet beside the pair (fees, rents) or brought: booked with the next value. */
  private pay(slot: SolanaSlot, change: bigint): void {
    if (change !== 0n) slot.costs = (big(slot.costs) - change).toString();
  }

  /** A transaction of the job landed: its changes (from the simulation) go into the budget, the job moves on. */
  private landed(slot: SolanaSlot, job: SolanaJob, out: SolanaOutgoing): void {
    const changeA = big(out.changeA);
    const changeB = big(out.changeB);
    const what = { deposit: job.kind === 'create' || job.kind === 'rebalance' ? 'mint' : 'increase', withdraw: job.kind === 'compound' ? 'collect' : 'withdraw', reward: 'swapReward', swap: out.forSol ? 'gasSwap' : 'swap' }[job.step];
    this.need().rpc.report?.(out.signature, { kind: what, title: `${JOB_NAMES[job.kind]} ${this.label(slot)}` });
    job.out = undefined;
    job.progressed = true;
    this.pay(slot, big(out.sol));
    this.touched(slot);
    const leftA = big(job.budgetA) + changeA;
    const leftB = big(job.budgetB) + changeB;
    job.budgetA = positive(leftA).toString();
    job.budgetB = positive(leftB).toString();
    if ((job.kind === 'create' || job.kind === 'increase') && !job.move) {
      // all of it is the user's money: put in with the position's first (next) value
      job.spentA = (big(job.spentA) - changeA).toString();
      job.spentB = (big(job.spentB) - changeB).toString();
    } else {
      // a pool with SOL: fees and lasting rents beyond the budget came from the wallet's own SOL
      const short = out.solSide === 'A' ? leftA : out.solSide === 'B' ? leftB : 0n;
      if (short < 0n) this.pay(slot, short);
    }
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
      this.note(slot, job.kind === 'compound' ? 'Gebühren und Rewards abgeholt.' : 'Liquidität, Gebühren und Rewards abgezogen.', out.signature);
      if (job.kind === 'exit') {
        // the position is closed; rewards in other tokens stay in the wallet
        job.closed = true;
        job.lastSignature = out.signature;
        job.step = 'swap';
        if (!job.move) return;
      }
      // rewards in other tokens go into the pair before the swap into the ratio
      if (out.gained && job.kind !== 'create' && job.kind !== 'increase') {
        const rewards = { ...(job.rewards ?? {}) };
        for (const [mint, amount] of Object.entries(out.gained)) rewards[mint] = (big(rewards[mint]) + big(amount)).toString();
        job.rewards = rewards;
      }
      job.step = job.rewards && Object.keys(job.rewards).length ? 'reward' : 'swap';
    } else if (job.step === 'reward') {
      const mint = out.sold?.mint;
      if (mint && job.rewards) delete job.rewards[mint];
      job.rewardTries = undefined;
      this.note(slot, 'Reward in einen Token des Paars getauscht.', out.signature);
      if (!job.rewards || !Object.keys(job.rewards).length) {
        job.rewards = undefined;
        job.step = 'swap';
      }
    } else if (out.forSol) {
      // the swap into the ratio of the range is still to come
      job.solBought = true;
      this.note(slot, 'Etwas SOL für die Gebühren gekauft.', out.signature);
    } else if (job.kind === 'exit') {
      this.note(slot, 'Getauscht.', out.signature);
      job.lastSignature = out.signature;
      // into a dollar token beside the pair: the other side is still to come
      if (out.dollars !== undefined) job.dollars = (job.dollars ?? 0) + out.dollars;
      else job.step = 'deposit';
    } else {
      // (what the job's own swap did to the pool's price is nothing to wait out)
      if (job.prices && out.price && changeA !== 0n && changeB !== 0n) {
        job.prices = afterOwnSwap(job.prices, out.price, Math.abs(Number(changeB) / Number(changeA)), changeA > 0n);
      }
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
    if (job.kind === 'exit' && job.step !== 'withdraw') {
      await this.exitStep(slot, job, progress);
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
    if (!ownRange && (await this.waitsForPrice(slot, job, pool, mints))) return true;
    if (job.tickLower === undefined || job.tickUpper === undefined) {
      const { below, above } = await this.jobRange(slot, job, pool);
      const range = rangeAround(pool, below, above);
      job.tickLower = range.tickLower;
      job.tickUpper = range.tickUpper;
    }
    const sqrtLower = sqrtPriceAtTick(job.tickLower, pool.dex);
    const sqrtUpper = sqrtPriceAtTick(job.tickUpper, pool.dex);
    // the position as it is: increase and moving the range keep the NFT (Orca), all else opens a new one
    const keep = ownRange || (job.kind === 'rebalance' && slot.dex === 'orca' && !job.closed);
    const feesNeeded = keep ? SOL_FOR_INCREASE : SOL_NEEDED;

    if (job.step === 'swap') {
      if (job.deposits && !this.worthTopUp(pool, job)) {
        this.finish(slot, job, undefined, job.lastSignature);
        return false;
      }
      const held = await this.held(pool, programA, programB, job);
      const { rent } = await this.rangeRent(pool, job.tickLower, job.tickUpper);
      if (await this.buySol(slot, job, pool, held, feesNeeded + rent, progress)) return false;
      const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
      const swap = swapForRange(pool.sqrtPrice, sqrtLower, sqrtUpper, use.a, use.b);
      const refused = swap && (await this.swapStep(slot, job, pool, swap, held, progress));
      if (refused) return this.withoutSwap(slot, job, refused);
      if (!swap) {
        job.swapDoubt = undefined;
        job.step = 'deposit';
      }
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
    const { rent } = await this.rangeRent(pool, job.tickLower, job.tickUpper);
    if (await this.buySol(slot, job, pool, held, feesNeeded + rent, progress)) return false;
    if (this.restWithoutSol(slot, job, pool, held, feesNeeded + rent)) return false;
    const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
    // a token with a transfer fee: less arrives in the pool than leaves the wallet; the maxima are what leaves it
    const arrives = { a: afterTransferFee(use.a, mints.get(pool.mintA)!.transferFee), b: afterTransferFee(use.b, mints.get(pool.mintB)!.transferFee) };
    const amounts = { ...depositAmounts(pool.dex, pool.sqrtPrice, job.tickLower, job.tickUpper, arrives.a, arrives.b), maxA: use.a, maxB: use.b };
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
      const own = [plan.position, mint.address, associatedTokenAddress(owner, mint.address, TOKEN_2022_PROGRAM)];
      await this.send(plan.instructions, spend, progress, { pool, watch, job, signer: mint, rent, own });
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
        if (job.kind !== 'rebalance' && job.kind !== 'exit') throw new SolanaPositionError('Die Position gibt es nicht mehr.');
        job.closed = true;
        job.step = 'swap';
        return false;
      }
      const keys = this.meteoraKeysOf(view);
      const watch = this.meteoraWatch(view.pool, keys);
      const mark = positionMark(view.position);
      if (job.kind === 'rebalance' || job.kind === 'exit') {
        const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', ...(job.kind === 'rebalance' ? (['open'] as const) : [])]);
        if (blocked) throw new SolanaPositionError(blocked);
        progress('Ziehe die Liquidität ab und schließe die Position …');
        await this.send(meteoraWithdrawPlan(keys, 10_000, true), new Map(), progress, { pool: view.pool, watch, job, mark, own: [keys.position.address] });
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
    if (!ownRange && (await this.waitsForPrice(slot, job, pool, mints))) return true;
    if (job.tickLower === undefined || job.tickUpper === undefined) {
      const { down, up } = this.binsOf(pool, await this.jobRange(slot, job, pool));
      job.tickLower = pair.activeId - down;
      job.tickUpper = pair.activeId + up + 1;
    }
    const lowerBin = job.tickLower;
    const upperBin = job.tickUpper - 1;
    const arrays = await this.binArrayRent(pair.address, lowerBin, upperBin);
    const opens = !ownRange;
    const rent = arrays.rent + (opens ? await rpc.rentExempt(POSITION_BYTES) : 0n);
    const feesNeeded = opens ? SOL_NEEDED : SOL_FOR_INCREASE;

    if (job.step === 'swap') {
      if (job.deposits && !this.worthTopUp(pool, job)) {
        this.finish(slot, job, undefined, job.lastSignature);
        return false;
      }
      const held = await this.held(pool, programA, programB, job);
      if (await this.buySol(slot, job, pool, held, feesNeeded + rent, progress)) return false;
      const use = this.available(pool, held, big(job.budgetA), big(job.budgetB), rent);
      const swap = meteoraSwapForRange(pair.activeId, lowerBin, upperBin, use.a, use.b, binPrice(pair.activeId, pair.binStep));
      const refused = swap && (await this.swapStep(slot, job, pool, swap, held, progress));
      if (refused) return this.withoutSwap(slot, job, refused);
      if (!swap) {
        job.swapDoubt = undefined;
        job.step = 'deposit';
      }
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
    if (await this.buySol(slot, job, pool, held, feesNeeded + rent, progress)) return false;
    if (this.restWithoutSol(slot, job, pool, held, feesNeeded + rent)) return false;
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
        own: [account.address],
      });
    }
    this.landed(slot, job, job.out!);
    return false;
  }

  /** Takes the liquidity out (rebalance) or collects the earnings (compound). */
  private async withdrawStep(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<void> {
    const view = await this.read(slot);
    if (!view.position) {
      if (job.kind !== 'rebalance' && job.kind !== 'exit') throw new SolanaPositionError('Die Position gibt es nicht mehr.');
      // closed meanwhile (elsewhere): only the bot's leftovers go into a new one (an exit is done with them)
      job.closed = true;
      job.step = 'swap';
      return;
    }
    const keys = this.keysOf(view);
    const watch = this.watch(keys);
    const mark = positionMark(keys.position);
    if (job.kind === 'rebalance' || job.kind === 'exit') {
      const blocked = poolBlocked(view.pool, ['decrease', 'collectFee', 'collectReward', ...(job.kind === 'rebalance' ? (['open'] as const) : [])]);
      if (blocked) throw new SolanaPositionError(blocked);
      progress('Ziehe die Liquidität ab …');
      const minimum = withdrawMinimums(keys.pool, keys.position, { a: view.tokenA.transferFee, b: view.tokenB.transferFee });
      // Raydium: closed and opened again (new NFT); Orca keeps the empty position and moves its range
      const close = slot.dex !== 'orca' || job.kind === 'exit';
      await this.send(withdrawPlan(keys, minimum.a, minimum.b, close), new Map(), progress, { pool: keys.pool, watch, job, mark, own: close ? ownAccounts(keys) : [] });
      if (close) job.closed = true;
    } else {
      const blocked = poolBlocked(view.pool, ['collectFee', 'collectReward']);
      if (blocked) throw new SolanaPositionError(blocked);
      progress('Hole Gebühren und Rewards ab …');
      await this.send(collectPlan(keys), new Map(), progress, { pool: keys.pool, watch, job, mark });
    }
    this.landed(slot, job, job.out!);
  }

  /**
   * What an amount of a token should bring in another one (raw): by the market's prices; for a token of the pair nobody
   * names one for, by the pool's own price (`raw`, `by`). `pool`: by the pool's price alone, for the two tokens of the
   * pair. Undefined: there is no price to compare with.
   */
  private async fairOut(pool: SolanaPool, from: string, into: string, amount: bigint): Promise<{ raw: number; by: 'market' | 'pool'; pool?: number; feeBps: number; symbol: string } | undefined> {
    const { rpc, wallet } = this.need();
    const asked = [...new Set([from, into, pool.mintA, pool.mintB])];
    const [mints, infos] = await Promise.all([
      this.mintInfos(rpc, asked.filter((mint) => mint !== WSOL_MINT)),
      // Jupiter's price of this moment; while it is silent, what the app knows else (DexScreener's)
      wallet.tokens
        .info(asked, GUARD_PRICE_MAX_AGE_MS)
        .catch(() => wallet.tokens.info(asked))
        .catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const market = (mint: string) => {
      const price = infos.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      const info = mints.get(mint);
      return price === undefined || !(price > 0) ? undefined : (price * (info?.uiMultiplier ?? 1)) / 10 ** (mint === WSOL_MINT ? 9 : info!.decimals);
    };
    const ratio = poolRatio(pool);
    const [a, b] = [market(pool.mintA), market(pool.mintB)];
    const unit = (mint: string) =>
      market(mint) ?? (mint === pool.mintA && b !== undefined ? b * ratio : mint === pool.mintB && a !== undefined && ratio > 0 ? a / ratio : undefined);
    const own = !(ratio > 0) ? undefined : from === pool.mintA && into === pool.mintB ? Number(amount) * ratio : from === pool.mintB && into === pool.mintA ? Number(amount) / ratio : undefined;
    const known = {
      ...(own !== undefined ? { pool: own } : {}),
      by: market(from) !== undefined && market(into) !== undefined ? ('market' as const) : ('pool' as const),
      feeBps: [from, into].reduce((sum, mint) => sum + (mints.get(mint)?.transferFee?.bps ?? 0), 0),
      symbol: from === WSOL_MINT ? 'SOL' : (infos.get(from)?.symbol ?? from.slice(0, 4)),
    };
    const [paid, got] = [unit(from), unit(into)];
    if (paid !== undefined && got !== undefined) return { raw: (Number(amount) * paid) / got, ...known };
    // nobody names a price for either token of the pair: the pool does
    return own === undefined ? undefined : { raw: own, ...known };
  }

  /**
   * Why the bot does not take the best offer (more than `SWAP_MAX_LOSS` below what the token is worth), else undefined.
   * With `poolCounts` an offer that is good against the pool's own price is taken as well.
   */
  private async refusal(pool: SolanaPool, from: string, into: string, amount: bigint, plan: Awaited<ReturnType<SolanaTrader['prepare']>>, poolCounts = false): Promise<string | undefined> {
    const fair = await this.fairOut(pool, from, into, amount);
    const brings = Number(plan.quotes[0]?.outAmount ?? 0n);
    if (fair) {
      // what the tokens keep of a transfer themselves is no bad offer
      const most = SWAP_MAX_LOSS + fair.feeBps / 10_000;
      const lost = (of: number) => (of > 0 ? 1 - brings / of : 0);
      const loss = lost(fair.raw);
      if (loss <= most || (poolCounts && fair.pool !== undefined && lost(fair.pool) <= most)) return undefined;
      return `Der Tausch von ${fair.symbol} läge ${Math.round(loss * 100)} % unter dem ${fair.by === 'market' ? 'Marktkurs' : 'Kurs des Pools'} und unterblieb.`;
    }
    // no price anywhere: what the source itself says its offer moves the price
    const impact = plan.quotes.find((quote) => quote.priceImpactPct !== undefined)?.priceImpactPct;
    if (impact !== undefined && Math.abs(impact) <= SWAP_MAX_LOSS * 100) return undefined;
    return impact === undefined
      ? 'Der Tausch unterblieb: Niemand nennt gerade einen Kurs, an dem sich das Angebot prüfen ließe.'
      : `Der Tausch unterblieb: Er würde den Kurs um ${Math.round(Math.abs(impact))} % bewegen.`;
  }

  /** Swaps a part of the budget over the best offer. Returns why not when the offer is too bad (nothing was sent then). */
  private async swapStep(
    slot: SolanaSlot,
    job: SolanaJob,
    pool: SolanaPool,
    swap: { sell: 'A' | 'B'; amount: bigint },
    held: { a: bigint; b: bigint },
    progress: (text: string) => void,
    /** Buys SOL for the fees instead of the pool's other token. */
    forSol = false,
    /** Buys this dollar token instead of the pool's other token. */
    dollars?: { mint: string; usdOf: (raw: bigint) => number },
  ): Promise<string | undefined> {
    const { wallet } = this.need();
    if (!this.trader) throw new SolanaPositionError('Tauschen geht in dieser App-Version nicht.');
    const sellMint = swap.sell === 'A' ? pool.mintA : pool.mintB;
    const buyMint = dollars ? dollars.mint : forSol ? WSOL_MINT : swap.sell === 'A' ? pool.mintB : pool.mintA;
    const balances = await wallet.balances();
    const holding = balances.holdings.find((entry) => entry.mint === (sellMint === WSOL_MINT ? NATIVE_SOL : sellMint));
    if (!holding) throw new SolanaPositionError('Den Token zum Tauschen hat die Wallet nicht.');
    progress('Hole Angebote zum Tauschen …');
    const plan = await this.trader.prepare(holding, buyMint === WSOL_MINT ? NATIVE_SOL : buyMint, swap.amount, SLIPPAGE_BPS);
    // by hand the form has warned already where the pool is off the market: then its own price is what was agreed to
    const byHand = (job.kind === 'create' && !job.move) || job.kind === 'increase';
    const waited = job.refusedSince !== undefined && this.now() - job.refusedSince >= MARKET_DOUBT_MS;
    const refused = await this.refusal(pool, sellMint, buyMint, swap.amount, plan, byHand || waited || job.ownPrice);
    if (refused) return refused;
    const dear = forSol || dollars ? undefined : await this.dearSwap(job, pool, swap, plan.quotes[0]!.outAmount);
    if (dear) return dear;
    const balance = swap.sell === 'A' ? held.a : held.b;
    const price = poolRatio(pool);
    try {
      await this.trader.swap(plan, progress, (sent) => {
        const sold = (-swap.amount).toString();
        // SOL for the fees is not the pool's: it stays in the wallet beside the budget
        const got = forSol || dollars ? '0' : sent.received.toString();
        job.out = {
          signature: sent.signature,
          lastValid: sent.lastValidBlockHeight,
          changeA: swap.sell === 'A' ? sold : got,
          changeB: swap.sell === 'A' ? got : sold,
          sold: { side: swap.sell, amount: swap.amount.toString(), balance: balance.toString() },
          // bought from the budget and still the position's money: what it pays later counts then
          ...(forSol ? { forSol: true, sol: sent.received.toString() } : {}),
          ...(dollars ? { dollars: dollars.usdOf(sent.received) } : {}),
          ...(job.prices && !forSol ? { price } : {}),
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
    if (job.kind === 'rebalance' && !forSol) {
      const worth = swap.sell === 'A' ? Number(swap.amount) * price : Number(swap.amount) / price;
      slot.swapShare = learnSwapShare(slot.swapShare, worth - Number(swap.sell === 'A' ? big(job.out.changeB) : big(job.out.changeA)), worth);
    }
    this.landed(slot, job, job.out);
    return undefined;
  }

  /** The swap costs too much for this job: `job.swapDoubt` says so, for the wait. */
  private async dearSwap(job: SolanaJob, pool: SolanaPool, swap: { sell: 'A' | 'B'; amount: bigint }, out: bigint): Promise<string | undefined> {
    const limit = await this.limitOf(pool, await this.mintInfos(this.need().rpc, [pool.mintA, pool.mintB]));
    const cost = this.costOf(pool, swap.sell, swap.amount, out);
    const byHand = (job.kind === 'create' && !job.move) || job.kind === 'increase' || job.kind === 'exit';
    // a protection gets the money out (refusal() looked at the offer); by hand there is time for a better way
    if (job.kind === 'exit' && job.reason) return undefined;
    const doubt = swapDoubt(cost, byHand ? { ...limit, steady: false, most: limit.fee + (limit.steady ? HAND_STEADY_IMPACT : HAND_IMPACT) } : limit);
    job.swapDoubt = doubt && !byHand ? { since: job.swapDoubt?.since ?? this.now(), ...(job.swapDoubt?.told ? { told: true } : {}), text: doubt.text } : undefined;
    return doubt && `${doubt.text}.`;
  }

  /**
   * The swap into the ratio stays undone, its offer is too bad. A position that is there takes what fits without it (the
   * rest stays in the wallet as the bot's); a new one waits for a better offer.
   */
  private withoutSwap(slot: SolanaSlot, job: SolanaJob, why: string): boolean {
    if (job.deposits) {
      this.finish(slot, job, undefined, job.lastSignature);
      return false;
    }
    if (job.kind !== 'compound' && job.kind !== 'increase') {
      if (job.swapDoubt) {
        this.pauseForSwap(slot, job);
        return true;
      }
      job.refusedSince ??= this.now();
      throw new SolanaPoorOffer(`${why} Die Tokens liegen so lange im Wallet.`);
    }
    job.swapDoubt = undefined;
    this.note(slot, `${why} Eingezahlt wird, was ohne ihn passt; der Rest bleibt im Wallet.`);
    job.step = 'deposit';
    return false;
  }

  /**
   * Enough SOL for fees and rents (a pool with SOL keeps its reserve from the budget instead, see `available`), else
   * the job waits. True: the position is in already and only its small rest was left to add, the job is done.
   */
  private restWithoutSol(slot: SolanaSlot, job: SolanaJob, pool: SolanaPool, held: { sol: bigint }, needed: bigint): boolean {
    if (pool.mintA === WSOL_MINT || pool.mintB === WSOL_MINT || held.sol >= needed) return false;
    if (job.deposits) {
      this.finish(slot, job, undefined, job.lastSignature);
      return true;
    }
    throw new SolanaShortOfSol(`Zu wenig SOL in der Wallet für Gebühren und Miete (mindestens ${formatSol(needed)} SOL, da sind ${formatSol(held.sol)}).`);
  }

  /**
   * Short of SOL for the deposit of a rebalance or compound: a small part of the budget (at most a tenth) is swapped
   * into SOL, enough for this deposit and the next ones. Returns whether it swapped (the step then looks again).
   */
  private async buySol(slot: SolanaSlot, job: SolanaJob, pool: SolanaPool, held: { a: bigint; b: bigint; sol: bigint }, needed: bigint, progress: (text: string) => void): Promise<boolean> {
    if (pool.mintA === WSOL_MINT || pool.mintB === WSOL_MINT || held.sol >= needed || job.solBought) return false;
    if ((job.kind !== 'rebalance' && job.kind !== 'compound' && !job.move) || held.sol < SOL_TO_SWAP || !this.trader) return false;
    const { rpc, wallet } = this.need();
    const [mints, infos] = await Promise.all([
      this.mintInfos(rpc, [pool.mintA, pool.mintB]),
      wallet.tokens.info([WSOL_MINT, pool.mintA, pool.mintB]).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const solUsd = infos.get(WSOL_MINT)?.usdPrice;
    if (solUsd === undefined) return false;
    // dollars per raw unit; the price of one token gives the other's over the pool
    const unit = (mint: string) => {
      const price = infos.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      const info = mints.get(mint)!;
      return price === undefined ? undefined : (price * (info.uiMultiplier ?? 1)) / 10 ** info.decimals;
    };
    const ratio = poolRatio(pool);
    const [unitA, unitB] = [unit(pool.mintA), unit(pool.mintB)];
    const have = [
      { sell: 'A' as const, amount: min(big(job.budgetA), held.a), unit: unitA ?? (unitB === undefined ? undefined : unitB * ratio) },
      { sell: 'B' as const, amount: min(big(job.budgetB), held.b), unit: unitB ?? (unitA === undefined || !(ratio > 0) ? undefined : unitA / ratio) },
    ].flatMap((side) => (side.unit === undefined ? [] : [{ ...side, unit: side.unit, usd: Number(side.amount) * side.unit }]));
    const total = have.reduce((sum, side) => sum + side.usd, 0);
    const usdOf = (lamports: bigint) => (Number(lamports) / 1e9) * solUsd;
    const most = (total * SOL_TOP_UP_MAX_BPS) / 10_000;
    // enough for the next ones too, else just for this one
    const usd = [needed - held.sol + SOL_TOP_UP, needed - held.sol + SOL_FOR_INCREASE].map(usdOf).find((value) => value <= most);
    const side = have.sort((a, b) => b.usd - a.usd)[0];
    if (usd === undefined || !side || side.usd < usd) return false;
    const amount = BigInt(Math.ceil((usd * 1.01) / side.unit));
    progress('Kaufe etwas SOL für die Gebühren …');
    // (also from the deposit) the swap into the ratio looks at what is left afterwards
    const step = job.step;
    job.step = 'swap';
    const refused = await this.swapStep(slot, job, pool, { sell: side.sell, amount: min(amount, side.amount) }, held, progress, true);
    if (refused === undefined) return true;
    job.step = step;
    return false;
  }

  /** An exit after the position is closed: the other token into the one asked for (if any), then the slot goes. */
  private async exitStep(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<void> {
    if (job.move) return this.moveOn(slot, job, job.move);
    const done = (extra = '') => {
      job.closed = true;
      this.finish(slot, job, `Position aufgelöst${job.reason ? ` (${job.reason})` : ''}. Alles liegt im Wallet.${extra}`, job.lastSignature);
    };
    if (job.step === 'deposit' || !job.to) return done();
    const { rpc, wallet } = this.need();
    const pool = await this.readPool(rpc, slot.dex, slot.pool);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const held = await this.held(pool, mints.get(pool.mintA)!.program, mints.get(pool.mintB)!.program, job);
    const use = this.available(pool, held, big(job.budgetA), big(job.budgetB));
    // a dollar token the pair does not have: both sides go into it, one after the other
    const outside = job.to !== pool.mintA && job.to !== pool.mintB;
    const left = (['A', 'B'] as const).filter((side) => (side === 'A' ? use.a : use.b) > 0n && !job.kept?.includes(side));
    const sell: 'A' | 'B' = outside ? (left[0] ?? 'A') : job.to === pool.mintA ? 'B' : 'A';
    const amount = sell === 'A' ? use.a : use.b;
    if (outside ? !left.length : amount <= 0n) return done(job.kept?.length ? ' Ein Token blieb ungetauscht, weil sich für ihn kein guter Preis fand.' : '');
    const from = sell === 'A' ? pool.mintA : pool.mintB;
    const into = job.to;
    if (outside && !mints.has(into)) for (const [mint, info] of await this.mintInfos(rpc, [into])) mints.set(mint, info);
    const infos = await wallet.tokens.info([from, into], GUARD_PRICE_MAX_AGE_MS).catch(() => new Map<string, SolanaTokenInfo>());
    const worth = (mint: string, raw: bigint) => {
      // a dollar token is worth a dollar when nobody names its price: the check of the offer needs one
      const price = infos.get(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
      const info = mints.get(mint)!;
      return price === undefined ? undefined : Number(formatUnits(raw, info.decimals)) * (info.uiMultiplier ?? 1) * price;
    };
    const [unitA, unitB] = [worth(pool.mintA, 1n), worth(pool.mintB, 1n)];
    if (unitA !== undefined && unitB !== undefined) job.unitUsd = { a: unitA, b: unitB };
    const dollars = outside ? { mint: into, usdOf: (raw: bigint) => worth(into, raw) ?? 0 } : undefined;
    // what is not worth a transaction stays (a rest of the pair's other side)
    const small = outside && (worth(from, amount) ?? Infinity) < REWARD_SWAP_MIN_USD;
    const refused = small ? '' : await this.swapStep(slot, job, pool, { sell, amount }, held, progress, false, dollars);
    if (refused === undefined) return;
    if (!outside) return done(` ${refused}`);
    // this side stays as it is, the other one still goes
    if (refused) job.kept = [...(job.kept ?? []), sell];
    else {
      job.dollars = (job.dollars ?? 0) + (worth(from, amount) ?? 0);
      job[sell === 'A' ? 'budgetA' : 'budgetB'] = '0';
    }
    this.save();
  }

  /** Nothing is open any more: the slot goes over to the pool, what came out is what it opens there. */
  private moveOn(slot: SolanaSlot, job: SolanaJob, into: SolanaMove): void {
    // the budget is in tokens A and B of the pool it is in now; the other pool may have them the other way round
    const turned = (job.kind === 'exit' ? job.back : job.move)?.mintA !== into.mintA;
    const known = this.values.get(slot.id);
    this.forget(slot.id);
    // its result shows the last value while nothing is open
    if (known) this.values.set(slot.id, known);
    slot.dex = into.dex;
    slot.pool = into.pool;
    slot.mint = '';
    slot.nftAccount = undefined;
    slot.outSince = undefined;
    slot.failures = 0;
    slot.job = {
      kind: 'create',
      step: 'swap',
      startedAt: this.now(),
      budgetA: turned ? job.budgetB : job.budgetA,
      budgetB: turned ? job.budgetA : job.budgetB,
      // nothing is open right now: an exit asked for from here on has nothing to take out
      closed: true,
      progressed: true,
      move: into,
      // back into the old pool only once: if that fails too, it goes on trying there
      ...(job.kind === 'exit' && job.back ? { back: job.back } : {}),
      ...(into.price !== undefined ? { prices: [into.price, into.price] } : {}),
      lastSignature: job.lastSignature,
    };
    this.save();
  }

  // ---------------------------------------------------------------- the width of a new range

  private binsOf(pool: MeteoraPool, { below, above }: RangeWidth): { down: number; up: number; capped: boolean } {
    return binsAround(below, above, pool.pair.binStep);
  }

  /** A job's new range: with "Range automatisch" the best width by the numbers of now, else the slot's own. */
  private async jobRange(slot: SolanaSlot, job: SolanaJob, pool: SolanaPool): Promise<RangeWidth> {
    if (!slot.autoRange) return rangeOf(slot);
    if (job.autoPercent === undefined) {
      const chosen = await this.bestPercent(slot, job, pool).catch(() => undefined);
      job.autoPercent = chosen?.percent ?? 0;
      const own = percentText(slot.rangePercent);
      this.note(
        slot,
        chosen
          ? `Range automatisch: ±${percentText(chosen.percent)} % (netto ${signedText(chosen.net)} im Jahr nach den Kosten der Rebalances).`
          : `Range automatisch: Gebühren oder Schwankung des Pools sind gerade nicht bekannt, der Bot nimmt ±${own} %.`,
      );
      this.save();
    }
    const percent = job.autoPercent || slot.rangePercent;
    return { below: percent, above: percent };
  }

  /**
   * What a new position with this range gets and costs: read from the pool before anything is sent, so the form can say
   * it (rents, what is gone for good, the SOL that has to stay in the wallet).
   */
  async createLook(dex: SolanaDex, address: string, range: RangeWidth): Promise<SolanaCreateLook> {
    const { rpc, tokens } = this.reader();
    const pool = await this.readPool(rpc, dex, address);
    const [mints, infos] = await Promise.all([
      this.mintInfos(rpc, [pool.mintA, pool.mintB]),
      (tokens?.info([pool.mintA, pool.mintB, WSOL_MINT]) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>()),
    ]);
    const [a, b] = [mints.get(pool.mintA)!, mints.get(pool.mintB)!];
    const scale = (b.uiMultiplier ?? 1) / (a.uiMultiplier ?? 1);
    let look: Pick<SolanaCreateLook, 'price' | 'lower' | 'upper' | 'capped' | 'bins' | 'lost' | 'missing' | 'rent'>;
    let first = 0n;
    if (pool.dex === 'meteora') {
      const { pair } = pool;
      const { down, up, capped } = this.binsOf(pool, range);
      const priceOf = (bin: number) => binPrice(bin, pair.binStep) * scale * 10 ** (a.decimals - b.decimals);
      const arrays = await this.binArrayRent(address, pair.activeId - down, pair.activeId + up);
      const rent = await rpc.rentExempt(POSITION_BYTES);
      first = rent;
      look = { price: priceOf(pair.activeId), lower: priceOf(pair.activeId - down), upper: priceOf(pair.activeId + up), bins: down + up + 1, capped, lost: arrays.rent, missing: arrays.missing.length, rent };
    } else {
      const { tickLower, tickUpper } = rangeAround(pool, range.below, range.above);
      const priceOf = (sqrt: bigint) => priceOfSqrt(sqrt, a.decimals, b.decimals) * scale;
      const [stays, rent] = await Promise.all([this.rangeRent(pool, tickLower, tickUpper), rpc.rentExempt(OWN_ACCOUNT_BYTES[pool.dex])]);
      look = {
        price: priceOf(pool.sqrtPrice),
        lower: priceOf(sqrtPriceAtTick(tickLower, pool.dex)),
        upper: priceOf(sqrtPriceAtTick(tickUpper, pool.dex)),
        capped: false,
        lost: stays.rent,
        missing: stays.missing,
        rent: rent + (pool.dex === 'orca' ? ORCA_TICK_RENT : 0n),
      };
    }
    const usdOf = (mint: string) => infos.get(mint)?.usdPrice ?? tokens?.known(mint)?.usdPrice ?? (SOLANA_DOLLARS.has(mint) ? 1 : undefined);
    const [usdA, usdB, solUsd] = [usdOf(pool.mintA), usdOf(pool.mintB), usdOf(WSOL_MINT)];
    const hasSol = pool.mintA === WSOL_MINT || pool.mintB === WSOL_MINT;
    return {
      ...look,
      real: { below: (1 - look.lower / look.price) * 100, above: (look.upper / look.price - 1) * 100 },
      keep: (hasSol ? SOL_RESERVE : SOL_NEEDED) + look.lost + first,
      ...(solUsd !== undefined ? { solUsd } : {}),
      // one side's price gives the other's over the pool
      ...(usdA !== undefined ? { usdA } : usdB !== undefined ? { usdA: usdB * look.price } : {}),
      ...(usdB !== undefined ? { usdB } : usdA !== undefined && look.price > 0 ? { usdB: usdA / look.price } : {}),
    };
  }

  private async bestPercent(slot: SolanaSlot, job: SolanaJob, pool: SolanaPool): Promise<{ percent: number; net: number } | undefined> {
    const table = await this.reckon(pool, { budget: { a: big(job.budgetA), b: big(job.budgetB) }, swapShare: slot.swapShare });
    if (table) this.tables.set(slot.id, table);
    return table?.best;
  }

  /** The table of a position read last (see `ranges`), if there is one. */
  rangeTable(id: string): SolanaRangeTable | undefined {
    return this.tables.get(id);
  }

  /**
   * What the position earns a year right now: its share of the pool's fees and rewards of the last day, 0 outside its
   * range. Undefined while it is not read (the card asks for it, see `wantRanges`) or the pool's fees are not known.
   */
  liveApr(id: string): { apr: number; perDayUsd?: number; at: number } | undefined {
    const view = this.views.get(id);
    const table = this.tables.get(id);
    const own = view && table && rowOf(table, view);
    if (!view?.position || !table || !own) return undefined;
    const apr = view.inRange && view.position.liquidity > 0n ? own.apr : 0;
    return { apr, ...(view.valueUsd !== undefined ? { perDayUsd: (apr / 100 / 365) * view.valueUsd } : {}), at: table.at };
  }

  /** The numbers of `liveApr` were asked for and could not be had (it is tried again every two minutes). */
  aprFailed(id: string): boolean {
    return this.aprFailures.has(id);
  }

  /** Reads the numbers of `liveApr` in the background when they are missing or old (a failure is tried again later). */
  wantRanges(id: string): void {
    const kept = this.tables.get(id);
    const view = this.views.get(id);
    if (!view?.position || (kept && this.now() - kept.at < RANGE_TABLE_MS && isTableOf(kept, view))) return;
    if (this.now() - (this.tableAskedAt.get(id) ?? -Infinity) < RANGE_RETRY_MS) return;
    this.tableAskedAt.set(id, this.now());
    void this.ranges(id)
      .catch(() => undefined)
      .then((table) => {
        const failed = !table;
        if (failed === this.aprFailures.has(id)) return;
        if (failed) this.aprFailures.add(id);
        else this.aprFailures.delete(id);
        this.bump();
      });
  }

  /** What each width would earn for a position, before and after its rebalances (kept ten minutes). */
  async ranges(id: string, maxAgeMs = RANGE_TABLE_MS): Promise<SolanaRangeTable | undefined> {
    const kept = this.tables.get(id);
    const view = this.views.get(id);
    if (kept && this.now() - kept.at < maxAgeMs && (!view || isTableOf(kept, view))) return kept;
    const table = await this.rangesWith(id);
    if (table) {
      this.tables.set(id, table);
      this.bump();
    }
    return table;
  }

  /** The same with one more width (the form "Range & APR"), read now. */
  async rangesWith(id: string, more?: RangeWidth): Promise<SolanaRangeTable | undefined> {
    const slot = this.slotOf(id);
    const view = this.views.get(id) ?? (await this.read(slot));
    const own = view.inRange && view.position ? { liquidity: view.position.liquidity, bins: view.position.tickUpper - view.position.tickLower } : undefined;
    const width = ownWidth(view);
    const table = await this.reckon(view.pool, { valueUsd: view.valueUsd, own, widths: [slot.rangePercent, ...(width ? [width] : []), ...(more ? [equalWidth(more.below, more.above)] : [])], feeRate: view.feeRate, swapShare: slot.swapShare });
    if (table && width) Object.assign(table, { own: rowOf(table, view), range: rangeKey(view) });
    return table;
  }

  /** What each width would earn in a pool of an offer, for this much money (the dialog "Anlegen"). */
  async rangesOf(dex: SolanaDex, address: string, valueUsd?: number, widths?: number[]): Promise<SolanaRangeTable | undefined> {
    return this.reckon(await this.readPool(this.reader().rpc, dex, address), { valueUsd, ...(widths ? { widths } : {}) });
  }

  /**
   * APR and net APR by width in a pool: its fees of the last day, its rewards, the liquidity at the price without the
   * position's `own`, and the pair's volatility. Undefined without dollar prices, or if the pool's fees and rewards
   * are not known.
   */
  private async reckon(
    pool: SolanaPool,
    of: { valueUsd?: number; budget?: { a: bigint; b: bigint }; own?: { liquidity: bigint; bins: number }; widths?: number[]; feeRate?: number; swapShare?: number },
  ): Promise<SolanaRangeTable | undefined> {
    const { rpc, tokens } = this.reader();
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)]);
    const decimals = (mint: string) => mints.get(mint)!.decimals;
    const usd = await this.rawUsd(tokens, mints, [pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)]);
    const price = poolRatio(pool) * 10 ** (decimals(pool.mintA) - decimals(pool.mintB));
    const usdA = usd.get(pool.mintA) ?? (usd.has(pool.mintB) ? usd.get(pool.mintB)! * price : undefined);
    const usdB = usd.get(pool.mintB) ?? (usdA !== undefined && price > 0 ? usdA / price : undefined);
    if (usdA === undefined || usdB === undefined || !(usdB > 0)) return undefined;
    const valueUsd = of.valueUsd ?? (of.budget ? Number(formatUnits(of.budget.a, decimals(pool.mintA))) * usdA + Number(formatUnits(of.budget.b, decimals(pool.mintB))) * usdB : 0);
    const infos = await (tokens?.info([pool.mintA, pool.mintB]) ?? Promise.resolve(new Map<string, SolanaTokenInfo>())).catch(() => new Map<string, SolanaTokenInfo>());
    const symbol = (mint: string) => (mint === WSOL_MINT ? 'SOL' : (infos.get(mint)?.symbol ?? ''));
    // (the volatility goes by the names: those of tokens Jupiter has not checked say nothing)
    const named = [pool.mintA, pool.mintB].every((mint) => mint === WSOL_MINT || SOLANA_DOLLARS.has(mint) || tokens?.unchecked(mint) === false);
    const feePips = of.feeRate ?? (await this.feePips(rpc, pool));
    const [feesUsdDay, sigma, rewardsUsdYear, depth] = await Promise.all([
      this.feesOf(pool, feePips),
      this.candles
        .volatility(pool.address, pool.mintA, pool.mintB, SOLANA_DOLLARS.has(pool.mintA), SOLANA_DOLLARS.has(pool.mintB))
        .then((value) => value ?? (named ? this.hooks.volatility?.(symbol(pool.mintA), symbol(pool.mintB)) : undefined))
        .catch(() => undefined),
      this.rewardsOf(rpc, pool, (mint) => ({ decimals: decimals(mint), usd: mint === pool.mintA ? usdA : mint === pool.mintB ? usdB : usd.get(mint) })).catch(() => undefined),
      pool.dex === 'meteora'
        ? this.binsAtPrice(rpc, pool.pair, decimals(pool.mintB)).then(({ binStep, liquidityY }): BinDepth => {
            const binUsd = liquidityY * usdB;
            const own = of.own && of.valueUsd ? of.valueUsd / of.own.bins : 0;
            return { binStep, binUsd: Math.max(binUsd - own, 0) || binUsd };
          })
        : Promise.resolve<PoolDepth>({
            tick: pool.tickCurrent,
            sqrtPriceX96: pool.sqrtPrice << 32n,
            tickSpacing: pool.tickSpacing,
            liquidity: of.own && pool.liquidity > of.own.liquidity ? pool.liquidity - of.own.liquidity : pool.liquidity,
            decimals0: decimals(pool.mintA),
            decimals1: decimals(pool.mintB),
            usd0: usdA,
            usd1: usdB,
          }),
    ]);
    const widths = of.widths ? [...new Set([...AUTO_RANGE_WIDTHS, ...of.widths])] : undefined;
    return solanaRangeTable({ depth, feePips, transferPips: transferPips(pool, mints), swapShare: of.swapShare, feesUsdDay, rewardsUsdYear, sigma, valueUsd, widths, now: this.now() });
  }

  /** The pool's swap fee in millionths (Raydium keeps it in the pool's config). */
  private async feePips(rpc: SolanaRpc, pool: SolanaPool): Promise<number> {
    if (pool.feeRate !== undefined || !('config' in pool)) return pool.feeRate ?? 2_500;
    const [config] = await rpc.accounts([pool.config]);
    return config ? parseRaydiumFeeRate(config.data) : 2_500;
  }

  /** What was traded in a pool on the last day and what its liquidity got of it: Raydium's own count misses a part. */
  private async dayOf(offer: SolanaPoolOffer): Promise<Pick<SolanaPoolOffer, 'feesUsd1d' | 'volumeUsd1d'>> {
    return offer.dex === 'raydium' ? wholeDay(offer, await this.gecko.of(LIVE_SOLANA, offer.address)) : offer.dex === 'byreal' ? this.tradeOf(offer) : offer;
  }

  /** Dollars a day the pool's fees bring its liquidity: from the DEX's API, else from GeckoTerminal's volume. */
  private async feesOf(pool: SolanaPool, feePips: number): Promise<number | undefined> {
    const kept = this.fees.get(pool.address);
    // (one that could not be read is asked for again soon)
    if (kept && this.now() - kept.at < (kept.usd === undefined ? RANGE_RETRY_MS / 2 : RANGE_TABLE_MS)) return kept.usd;
    const [own] = (await this.namedAt(pool.dex, pool.address).catch(() => undefined)) ?? [];
    let usd = own && (await this.dayOf(own)).feesUsd1d;
    if (usd === undefined) {
      const share = pool.dex === 'meteora' ? 1 - pool.pair.protocolShare / 10_000 : LP_FEE_SHARE[pool.dex];
      // GeckoTerminal answers only some 30 questions a minute and does not know every pool: DexScreener then
      const volume =
        (await this.candles.volume(pool.address, SOLANA_DOLLARS.has(pool.mintA) ? pool.mintB : pool.mintA)) ?? (await this.screener.of(LIVE_SOLANA, pool.address))?.volumeUsd1d;
      if (volume !== undefined) usd = (volume * feePips * share) / 1_000_000;
    }
    this.fees.set(pool.address, { at: this.now(), usd });
    return usd;
  }

  /** Dollars a year the pool's rewards pay (those that still run and have a price; a vault that ran dry pays nothing). */
  private async rewardsOf(rpc: SolanaRpc, pool: SolanaPool, of: (mint: string) => { decimals: number; usd?: number }): Promise<number | undefined> {
    const now = BigInt(Math.floor(this.now() / 1000));
    const running =
      pool.dex === 'meteora'
        ? pool.pair.rewards.filter((reward) => reward.durationEnd > now && reward.rate > 0n).map((reward) => ({ mint: reward.mint, vault: reward.vault, perSecondX64: reward.rate }))
        : pool.rewards.filter((reward) => (reward.endsAt === undefined || reward.endsAt > now) && reward.emissionsPerSecondX64 > 0n).map((reward) => ({ mint: reward.mint, vault: reward.vault, perSecondX64: reward.emissionsPerSecondX64 }));
    if (!running.length) return undefined;
    const vaults = await rpc.accounts(running.map((reward) => reward.vault));
    let total = 0;
    running.forEach((reward, i) => {
      const { decimals, usd } = of(reward.mint);
      const perSecond = Number(reward.perSecondX64) / 2 ** 64;
      const left = vaults[i] && isTokenProgram(vaults[i]!.owner) ? Number(parseTokenAccount(vaults[i]!.data)?.amount ?? 0n) : 0;
      if (usd === undefined || left < perSecond * 86_400) return;
      total += ((perSecond * YEAR_SECONDS) / 10 ** decimals) * usd;
    });
    return total > 0 ? total : undefined;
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
      job.rewardTries = undefined;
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
      job.rewardTries = (job.rewardTries ?? 0) + 1;
      // a service that does not answer has not said no: asked again, but the position does not wait for it for long
      if (isSilentService(error) && job.rewardTries < REWARD_TRIES) throw error;
      return stays(`kein Weg zum Tauschen (${error instanceof Error ? error.message : String(error)})`);
    }
    const refused = await this.refusal(pool, mint, target, amount, plan);
    if (refused) return stays(refused.replace(/\.$/, ''));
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
    if (job.kind === 'rebalance' || job.kind === 'compound' || job.move) {
      slot.leftoverA = job.budgetA;
      slot.leftoverB = job.budgetB;
    }
    if (job.kind === 'rebalance') {
      const now = this.now();
      slot.rebalances = [...(slot.rebalances ?? []).filter((at) => now - at < DAY_MS), now];
    }
    const moved = job.kind === 'rebalance' && slot.dex !== 'orca';
    const done =
      text ??
      (job.move
        ? job.back
          ? `Umgezogen: Die Position liegt jetzt in ${job.move.name}, mit denselben Einstellungen.`
          : `Die Position liegt wieder in ${job.move.name}, mit denselben Einstellungen.`
        : job.kind === 'create'
        ? 'Position angelegt.'
        : job.kind === 'increase'
          ? 'Position erhöht.'
          : job.kind === 'compound'
            ? 'Erträge eingezahlt (Compound).'
            : moved || !job.deposits
              ? 'Neue Position um den Preis angelegt, alles wieder eingezahlt.'
              : 'Neue Range um den Preis, alles wieder eingezahlt.');
    if (job.kind === 'compound' || job.move) slot.lastCompoundAt = this.now();
    if ((job.kind === 'create' || job.kind === 'increase') && !job.move && job.deposits) {
      slot.putIn = {
        at: job.startedAt,
        ...(job.kind === 'create' ? { open: true } : {}),
        spentA: job.spentA ?? '0',
        spentB: job.spentB ?? '0',
        usedA: job.usedA ?? '0',
        usedB: job.usedB ?? '0',
      };
    }
    const label = this.label(slot);
    slot.outSince = undefined;
    slot.job = undefined;
    slot.solShortSince = undefined;
    const view = this.views.get(slot.id);
    if (view) this.lastViews.set(slot.id, view);
    this.views.delete(slot.id);
    this.note(slot, done, signature);
    this.save();
    this.hooks.log((job.kind === 'create' && !job.move) || job.kind === 'increase' ? 'info' : 'meldung', `${label}: ${done}`, label);
    if (!slot.mint || job.closed) {
      // nothing was opened (create without a deposit, or the old position is closed and no new one): the slot goes
      if (job.kind === 'exit') this.recordExit(slot, big(job.budgetA), big(job.budgetB), job);
      this.archive(slot, done);
      this.slots = this.slots.filter((entry) => entry !== slot);
      this.forget(slot.id);
      this.save();
      if (job.kind === 'exit' || job.move) this.hooks.notify?.(`${label}: ${done}`);
    } else if (job.move) this.hooks.notify?.(`${label}: ${done}`);
  }
}

/** Dollars of one raw unit of both tokens of a position, if both have a price. */
function unitUsdOf(view: SolanaPositionView | undefined): { a: number; b: number } | undefined {
  if (!view || view.tokenA.usdPrice === undefined || view.tokenB.usdPrice === undefined) return undefined;
  const unit = (token: TokenSide) => (Number(formatUnits(1n, token.decimals)) * (token.uiMultiplier ?? 1) * token.usdPrice!);
  return { a: unit(view.tokenA), b: unit(view.tokenB) };
}

function percentText(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

function signedText(value: number): string {
  return signed(value, `${Math.round(Math.abs(value)).toLocaleString('de-DE')} %`);
}

/** The position's pool for the comparison with the pool finder's (the hint, the pool switcher). */
export function solanaPoolRef(slot: Pick<SolanaSlot, 'dex' | 'autoRange' | 'rangePercent'>, view: Pick<SolanaPositionView, 'pool' | 'feeRate'>): SolanaPoolRef {
  const { pool } = view;
  return { dex: slot.dex, mints: [pool.mintA, pool.mintB], address: pool.address, feeRate: view.feeRate, ...('pair' in pool ? { binStep: pool.pair.binStep } : {}), ...(slot.autoRange ? {} : { rangePercent: slot.rangePercent }) };
}

/** The simulation failed because the wallet cannot pay fees or rents (not for lack of a token). */
export function shortOfSol(err: unknown, logs: string[]): boolean {
  const text = typeof err === 'string' ? err : JSON.stringify(err ?? '');
  return /InsufficientFundsFor(?:Rent|Fee)|AccountNotFound/.test(text) || logs.some((line) => /insufficient lamports/.test(line));
}

function dropOut(job: SolanaJob): void {
  job.out = undefined;
  job.newMint = undefined;
}

function positionAddressOf(dex: SolanaDex, mint: string): string {
  // a Meteora position is its own account (the slot keeps its address as the mint)
  if (dex === 'meteora') return mint;
  return clmmPositionAddress(dex, mint);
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

/** The range a slot's next rebalance takes around the price (without "Range automatisch"). */
export function rangeOf(slot: Pick<SolanaSlot, 'rangePercent' | 'rangeBelow' | 'rangeAbove'>): RangeWidth {
  return { below: slot.rangeBelow ?? slot.rangePercent, above: slot.rangeAbove ?? slot.rangePercent };
}

/** "±5 %" or "−3 % / +8 %". */
export function solanaRangeText(slot: Pick<SolanaSlot, 'rangePercent' | 'rangeBelow' | 'rangeAbove'>): string {
  const { below, above } = rangeOf(slot);
  return below === above ? `±${percentText(below)} %` : `−${percentText(below)} % / +${percentText(above)} %`;
}

/** The ±percent that holds the money as close to the price of now as the position's range does (0: outside). */
function ownWidth(view: SolanaPositionView): number {
  if (!view.position || !view.inRange || view.lower === undefined || view.upper === undefined || !(view.price > 0)) return 0;
  // evenly over its bins
  if (view.pool.dex === 'meteora') return percentOfBins(Math.max(1, (view.position.tickUpper - view.position.tickLower - 1) / 2), view.pool.pair.binStep);
  const [below, above] = [(1 - view.lower / view.price) * 100, (view.upper / view.price - 1) * 100];
  return below > 0.001 && above > 0.001 ? equalWidth(below, above) : Math.max(0.01, widthPercent(view.position.tickLower, view.position.tickUpper));
}

/** The row of the range as it is (between the widths the table knows, the nearest); undefined outside the range. */
function rowOf(table: SolanaRangeTable, view: SolanaPositionView): SolanaRange | undefined {
  if (table.own && table.range === rangeKey(view)) return table.own;
  const width = ownWidth(view);
  const off = (percent: number) => Math.abs(Math.log(percent / width));
  return width ? table.rows.reduce((best, row) => (off(row.percent) < off(best.percent) ? row : best), table.rows[0]!) : undefined;
}

const rangeKey = ({ position }: SolanaPositionView) => (position ? `${position.tickLower}:${position.tickUpper}` : '');

/** Reckoned for the range the position has now (a table from outside its range or before a rebalance is not). */
function isTableOf(table: SolanaRangeTable, view: SolanaPositionView): boolean {
  return !ownWidth(view) || table.range === rangeKey(view);
}

/** Sets a slot's range; sides of different width are kept apart, `rangePercent` is the ± that earns the same. */
function setRange(slot: SolanaSlot, { below, above }: RangeWidth): void {
  if (!(below > 0 && below < 100 && above > 0 && above <= 1000)) throw new SolanaPositionError('Die Range braucht unten und oben einen Abstand vom Preis über 0 % (unten unter 100 %).');
  slot.rangePercent = equalWidth(below, above);
  slot.autoRange = undefined;
  if (below === above) {
    slot.rangeBelow = undefined;
    slot.rangeAbove = undefined;
  } else {
    slot.rangeBelow = below;
    slot.rangeAbove = above;
  }
}

/** The accounts of a position that close with it (their rent comes back): its data, and the NFT with its account. */
function ownAccounts(keys: PositionKeys): string[] {
  return [keys.position.address, keys.position.mint, keys.nftAccount];
}

/** For the position's history: what the user changed outside the app. */
function foreignText(moved: { paid: number; taken: number; claimed: number }): string {
  const amount = (value: number) => (value < 0.005 ? `weniger als 0,01 ${shownSign()}` : money(value));
  const parts = [
    moved.paid ? `${amount(moved.paid)} eingezahlt` : '',
    moved.taken ? `${amount(moved.taken)} herausgenommen` : '',
    moved.claimed ? `Erträge von ${amount(moved.claimed)} abgeholt` : '',
  ].filter(Boolean);
  return `Außerhalb der App geändert: ${parts.join(', ')}. Das zählt nicht als Gewinn oder Verlust.`;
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
  return `${DEX_NAMES[pool.dex]} hat in diesem Pool gerade gesperrt: ${off.map((action) => names[action]).join(', ')}.`;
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

import type { Earnings } from './earnings.ts';
import type { KeptStreamLeaf } from './fables.ts';
import type { KeptDoubt, TrustedPrices } from './price-trust.ts';

export type Step = 'unstake' | 'withdraw' | 'collect' | 'swapReward' | 'swap' | 'mint' | 'increase' | 'stake' | 'claim';
/**
 * Besides the steps: approvals, (Fables pools with native ETH) wrapping ETH into WETH and back, and buying gas from the
 * budget (a part of it swapped into the wrapped gas coin, which is unwrapped then; see GasTopUp).
 */
export type TxKind = Step | 'approve' | 'wrap' | 'unwrap' | 'gasSwap' | 'gasUnwrap';

/**
 * Gas bought from the budget of a rebalance, when the wallet has too little of the chain's gas coin for the rest of it:
 * a part of the budget swapped into the wrapped gas coin (WETH) and unwrapped, or WETH of the budget unwrapped.
 */
export interface GasTopUp {
  phase: 'swap' | 'unwrap';
  /** Wrapped gas coin of the chain (WETH, WBNB, ...). */
  weth: string;
  /** Swap: the token of the pool that pays and how much of it (raw units), the pool's key and what it should bring. */
  token?: string;
  amountIn?: string;
  key?: number;
  expected?: string;
  /** Unwrap: how much WETH (raw units); `fromBudget`: index of the pool token it is taken from (WETH of the pair). */
  amount?: string;
  fromBudget?: 0 | 1;
}

/** A signed transaction whose outcome is not processed yet. Stored before it is broadcast. */
export interface PendingTx {
  kind: TxKind;
  hash: string;
  raw: string;
  nonce: number;
  sentAt: number;
  maxFeePerGas: string;
  maxPriorityFeePerGas: string;
  cancelSentAt?: number;
  /** Hash of that replacement, to book its gas. */
  cancelHash?: string;
  /** First time the nonce looked used by another transaction (confirmed only a while later). */
  droppedSince?: number;
  /** Earlier versions of this transaction (same nonce and content, lower fees): one of them may be mined. */
  replaced?: string[];
  /** How often it was sent again with higher fees, and when last. */
  bumps?: number;
  bumpedAt?: number;
  /** First time an earlier transaction of the wallet (this nonce) was seen holding it back. */
  waitsFor?: { nonce: number; since: number; cancelSentAt?: number };
}

/**
 * A rebalance (new position in a new range), a compound (fees and rewards back into the same position), an exit
 * (everything out of the position into the wallet, asked for by the user or a protection bot of the app), a
 * decrease (a share of the liquidity out into the wallet, the position stays) or a claim (fees and rewards into the
 * wallet, nothing reinvested). An increase is a compound that pays tokens of the wallet in as well (added0/1).
 */
export interface RebalanceState {
  /** Absent: rebalance. */
  kind?: 'compound' | 'exit' | 'decrease' | 'claim';
  /** Exit or decrease: the pool's token the other one is swapped into (a stablecoin usually); absent: both stay. */
  exitTo?: string;
  /** Exit: who asked for it, for the messages ("Positions-Schutz: …"). */
  exitReason?: string;
  /** Decrease: share of the liquidity taken out, in percent (1 to 99). */
  share?: number;
  /** Increase: tokens of the wallet the user pays in on top of fees and leftovers (raw units). */
  added0?: string;
  added1?: string;
  /**
   * Exit, decrease or claim: a token outside the pool (or "native" for the gas coin) the app swaps what was paid
   * out into afterwards, over the best way of all DEXes (zap out). The bot itself only reports the payout.
   */
  zapTo?: string;
  /** Reward token (AERO) paid out and kept in the wallet: no pool to swap it, or a claim (paid out as it is). */
  rewardKept?: string;
  /** Claim: the rewards of a farm are collected; the fees of the position come next. */
  claimedFarm?: boolean;
  oldTokenId: string;
  startedAt: number;
  pool: string;
  gauge: string;
  stakeAfter: boolean;
  /** Seconds the old position was in range while staked in a gauge with a minimum stake time (see HistoryEntry). */
  inRange?: number;
  /** Compound or increase: an increase went through (else the budget stayed as leftovers, the message says so). */
  deposited?: boolean;
  step: Step;
  /**
   * Fables pools with native ETH (token0 is booked as WETH): ETH the operation received (withdraw, fees, the refund of a
   * deposit) and still wraps into WETH before its next step. It counts in the budget or the leftovers already.
   */
  wrapNative?: string;
  /** Fables pools with native ETH: WETH of the budget unwrapped into ETH for a deposit (still counted in the budget). */
  unwrapped?: string;
  /** Tokens the bot may use for the new position (raw units, as decimal strings). */
  budget0: string;
  budget1: string;
  tickLower?: number;
  tickUpper?: number;
  /**
   * Rebalance: the pool's prices (token1 per token0, whole tokens) it may put money around: the one it began at, or one
   * further off that somebody else confirmed, up to where its own swaps moved it (src/price-trust.ts). Unset: the next
   * one it looks at.
   */
  prices?: TrustedPrices;
  /** The pool has a price others do not confirm: the rebalance waits. */
  doubt?: KeptDoubt;
  /** The swap into the ratio costs too much now: the rebalance waits for a better moment (src/swap-guard.ts). */
  swapDoubt?: KeptDoubt;
  /** How often the range had to be planned again because the price moved between swap and mint. */
  replans?: number;
  /** Times the planned range was placed again around a price that had moved next to its bound before the mint. */
  recentres?: number;
  /** Range optimizer (Config.autoRange): the ±percent chosen for this rebalance's new position; 0: none (the start's). */
  autoPercent?: number;
  /** No further step before this time (ms): after too many replans or failures in a row. */
  retryAt?: number;
  /** Why the operation waits until retryAt (for the log). */
  retryReason?: string;
  /** Pauses after repeated replans (each one longer). */
  replanPauses?: number;
  /** Pauses after repeated failures in a row (each one longer). */
  failurePauses?: number;
  /** Price of the pool (token1 per token0, whole tokens) right before the swap that is out: what it cost (see Earnings.swaps). */
  swapPrice?: number;
  /** Where that swap leaves the pool's price by its quote (a swap in the own pool). */
  swapTo?: number;
  /** An aggregator was tried for the swap into the ratio (one try per swap): the next try goes through the own pool. */
  routeTried?: boolean;
  /** Offers of aggregators for the reward that did not go through, one after the other. */
  rewardOffers?: number;
  /** The swap did not get in with the minimal priority fee, use the node's suggestion. */
  normalSwapTip?: boolean;
  newTokenId?: string;
  pendingTx?: PendingTx;
  /** Started by hand (button in the app), not because the price left the range. */
  manual?: boolean;
  /** Reward token (AERO) paid out on unstake that is still to be swapped into the pool's tokens. */
  rewardToken?: string;
  rewardAmount?: string;
  /**
   * The reward goes to the pair over this token (no direct pool): set before the first swap; `rewardHubAmount` is what
   * the first swap brought, the second swaps it into the pool's tokens.
   */
  rewardHub?: string;
  rewardHubAmount?: string;
  /** Compound started by the stake switch in the app: stakeAfter is the new choice, not the setting. */
  switchStake?: boolean;
  /** Rounds that swapped what did not fit into the new position and paid it in as well. */
  topUps?: number;
  /** The pool was too thin for the whole swap to the ratio once already (the user has been told). */
  thinPool?: boolean;
  /** The gas for the rest of the operation was checked (once, before the swaps); a top-up from the budget is open. */
  gasChecked?: boolean;
  /** The step at which the check found no token of the budget to pay for gas (looked at again at a later step). */
  gasCheckedStep?: Step;
  gasTopUp?: GasTopUp;
  /** Top-ups planned because a step found too little gas (at most two per operation). */
  gasTopUpTries?: number;
  /** The operation waits for the gas coin (too little in the wallet, no top-up possible); the user has been told. */
  gasShort?: boolean;
  gasShortTold?: boolean;
}

export interface HistoryEntry {
  kind?: 'compound' | 'exit' | 'increase' | 'decrease' | 'claim';
  at: number;
  oldTokenId: string;
  newTokenId: string;
  tickLower: number;
  tickUpper: number;
  manual?: boolean;
  /** Set when the compound also switched between staked (rewards) and unstaked (fees). */
  staking?: 'gestaked' | 'entstaked';
  /**
   * Seconds the old position was in range from its stake until it left the range (gauges with a minimum stake
   * time only): how long positions last, for the decision whether to wait for the end of the minimum stake time.
   */
  inRange?: number;
  /** Ends of the range as prices, where the ticks are not known (an entry taken over from an ended position's record). */
  priceLower?: number;
  priceUpper?: number;
  /** The position was opened anew outside this app (another device, the DEX's page); the record goes on with it. */
  elsewhere?: boolean;
}

/**
 * When the bot put earnings back into the position for the last time: a compound, a rebalance or an increase (both take
 * them along). Undefined where it never did, and where the position was opened anew elsewhere since: nobody knows when.
 */
export function lastReinvested(history: readonly Pick<HistoryEntry, 'kind' | 'at' | 'elsewhere'>[]): number | undefined {
  for (let index = history.length - 1; index >= 0; index--) {
    const { kind, at, elsewhere } = history[index]!;
    if (kind === 'exit' || kind === 'decrease' || kind === 'claim') continue;
    return elsewhere ? undefined : at;
  }
  return undefined;
}

/** The position the bot took over. Rebalances keep its ±percent unless a manual range is set. */
export interface StartRange {
  tokenId: string;
  tickLower: number;
  tickUpper: number;
  at: number;
  /** The range as ±percent around a price: bounds at price × (1 − p/100) and price × (1 + p/100). */
  percent?: number;
}

/** What a position held when it was last looked at, to notice money that went in or out without the bot. */
export interface PositionLook {
  /** The position (a rebalance opens another one). */
  id: string;
  liquidity: string;
  /** Tokens of the pair in it, open fees and rewards that can be claimed, in whole tokens. */
  amount0: number;
  amount1: number;
  fees0: number;
  fees1: number;
  rewards: number;
  /** Prices then, in the unit of the record. */
  price0: number;
  price1: number;
  priceReward?: number;
}

/** Value of the position over time, for profit and loss. */
export interface Stats {
  /** 'USD' or the symbol of token1 when there is no dollar price. */
  unit: string;
  since: number;
  /** Gas paid so far (in unit), only while a price for ETH was known. */
  gas: number;
  gasEth: number;
  /** Part of `gasEth` paid while no price was known: valued as soon as there is one (`gas` lacks it until then). */
  gasOpen?: number;
  /** Value paid out to the wallet and not reinvested (rewards without a swap route). */
  payout: number;
  /**
   * v: value of position, open fees and rewards and leftovers; g, p: gas and payout up to then; e, h (since 1.64.0):
   * fees and rewards earned and the result of just holding up to then, as in `earn`.
   */
  samples: StatsSample[];
  /** The last value read, every few minutes (`keepValue`): a restart goes on from it, not from a sample up to an hour old. */
  last?: StatsSample;
  /** What it earned, cost and would be worth held (since 1.64.0; it begins with the first look of that version). */
  earn?: Earnings;
  /**
   * Opened in the app: the first sample is what it took out of the wallet, with swaps and fees. That is money of its own,
   * so the record never goes on with the one of a position that ended.
   */
  opened?: boolean;
  /** The last look; unset while the bot works on the position and until it was looked at again. */
  look?: PositionLook;
}

export interface StatsSample {
  t: number;
  v: number;
  g: number;
  p: number;
  e?: number;
  h?: number;
}

export interface BotState {
  version: 1;
  /** Chain and wallet the state belongs to: an open rebalance must never continue on another one. */
  chainId?: string;
  account?: string;
  /** POSITION_ID from the .env at the time this state was created. */
  configuredPositionId?: string;
  /** Position currently managed (changes after every rebalance). */
  tokenId?: string;
  pool?: string;
  /** Its tokens as last read. */
  pair?: KnownPair;
  start?: StartRange;
  /** The clock of the next compound. It also starts when the app sees a position for the first time: see `lastReinvested`. */
  lastCompoundAt?: number;
  /** Reward token of the gauge (AERO), known after the first payout. */
  rewardToken?: string;
  /**
   * Rewards kept in the wallet because their swap was not worth its gas yet (or the gas coin ran short): they belong to
   * the position and are swapped with the next rewards (raw amount).
   */
  rewardCarry?: { token: string; amount: string };
  /** What a transaction of the bot cost on this chain lately (wei, a running average of the receipts). */
  txFeeWei?: string;
  /** What the swaps of the last rebalances cost, as a share (running average, src/range-economics.ts). */
  swapShare?: number;
  stats?: Stats;
  /** Opened in the app: what that took out of the wallet, until the first look puts it into the record. */
  opening?: { at: number; usd: number };
  /** Leftovers of earlier rebalances that are still in the wallet and belong to the position. */
  leftover0: string;
  leftover1: string;
  outOfRangeSince?: number;
  /** The pool's price is far beyond the range and others do not confirm it: the bot leaves the position as it is. */
  doubt?: KeptDoubt;
  /** The swap of a rebalance would cost too much now: the bot leaves the position as it is (src/swap-guard.ts). */
  swapDoubt?: KeptDoubt;
  rebalance?: RebalanceState;
  /**
   * The position was closed by the bot (exit): it stays empty, the app takes it out of its list. `paid`: the tokens the
   * exit brought to the wallet (raw amounts), for a bot that goes on with them (the pool switcher).
   */
  exited?: { at: number; reason?: string; paid?: PaidToken[] };
  /** What the last exit, decrease or claim paid out, kept until the app took it (to swap it into zapTo). */
  payout?: Payout;
  /** Fables: the wallet's last checked leaf of the stream (shown as the least it earned when no proofs file comes). */
  fablesProof?: KeptStreamLeaf;
  history: HistoryEntry[];
}

/** The two tokens of a position, kept so that its card knows what it shows while its chain does not answer. */
export interface KnownPair {
  symbols: [string, string];
  addresses: [string, string];
}

/** The pair out of a saved state; undefined when none (or no whole one) was saved. */
export function knownPair(value: unknown): KnownPair | undefined {
  const { symbols, addresses } = (value ?? {}) as Partial<Record<keyof KnownPair, unknown>>;
  const two = (list: unknown): list is [string, string] => Array.isArray(list) && list.length === 2 && list.every((entry) => typeof entry === 'string' && entry !== '');
  return two(symbols) && two(addresses) ? { symbols, addresses } : undefined;
}

/** A token paid out to the wallet: raw amount as a decimal string. */
export interface PaidToken {
  address: string;
  symbol: string;
  decimals: number;
  amount: string;
}

/** Tokens an exit, decrease or claim paid out to the wallet, for the swap into another token (zap out). */
export interface Payout {
  at: number;
  kind: 'exit' | 'decrease' | 'claim';
  /** Token address, or "native" for the gas coin; absent: nothing to swap, the payout is only reported. */
  zapTo?: string;
  /** Raw amounts as decimal strings, only tokens with something paid out. */
  tokens: PaidToken[];
}

export function emptyState(): BotState {
  return { version: 1, leftover0: '0', leftover1: '0', history: [] };
}

/** Where a JSON document is kept: a file (command line) or the storage of the app. */
export interface DocumentStore {
  read(): string | undefined;
  write(text: string): void;
}

export class StateStore {
  /** A read-only store never writes, so a status check cannot overwrite the file of a running bot. */
  constructor(
    private readonly doc: DocumentStore,
    private readonly readOnly = false,
  ) {}

  load(): BotState {
    const text = this.doc.read();
    if (text === undefined) return emptyState();
    const parsed = JSON.parse(text) as Partial<BotState>;
    if (parsed?.version !== 1) throw new Error('Unbekanntes Format der Zustandsdaten.');
    return { ...emptyState(), ...parsed } as BotState;
  }

  save(state: BotState): void {
    if (this.readOnly) return;
    this.doc.write(`${JSON.stringify(state, null, 2)}\n`);
  }
}

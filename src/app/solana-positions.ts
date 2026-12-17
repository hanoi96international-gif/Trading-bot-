// Positions of the Solana wallet on Orca (Whirlpool) and Raydium (CLMM): read and value them, collect, close, open
// new ones, and the bot that keeps them in range (rebalance) and puts the earnings back in (compound), like the EVM
// bot does for Aero and Uniswap. A job runs in steps (take out, swap into the ratio, put in); each step is saved
// before its transaction goes out, and after a restart the bot looks at the chain to see how far it got.
import { formatUnits } from 'ethers';
import { isSolanaAddress } from '../solana/base.ts';
import type { ClmmDex, ClmmPool, ClmmPosition, TickGrowth } from '../solana/clmm.ts';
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
  parseTokenAccount,
} from '../solana/programs.ts';
import { type RawAccount, type SolanaRpc, sendAndConfirm } from '../solana/rpc.ts';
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
  parseRaydiumPosition,
  raydiumPositionAddress,
  raydiumTickArrayAddress,
  raydiumTickGrowth,
} from '../solana/raydium-clmm.ts';
import type { Requester } from './relay.ts';
import type { SolanaTrader } from './solana-swap.ts';
import { type SolanaTokenInfo, type SolanaWallet, simulationText } from './solana-wallet.ts';

export const SOLANA_POSITIONS_KEY = 'solanaPositions';
export const DEX_NAMES: Record<ClmmDex, string> = { orca: 'Orca', raydium: 'Raydium' };
/** Rebalance only after the price stayed outside the range this long (no ping-pong at the edge). */
export const OUT_OF_RANGE_MS = 10 * 60_000;
export const DEFAULT_RANGE_PERCENT = 5;
export const DEFAULT_COMPOUND_HOURS = 24;
/** Earnings below this are not worth a compound (swap costs, rounding). */
const MIN_COMPOUND_USD = 1;
/** SOL the wallet keeps for fees and new accounts when SOL is one of the pool's tokens. */
const SOL_RESERVE = 30_000_000n;
/** SOL the wallet needs for one of the bot's transactions (fee, a new position and tick arrays). */
const SOL_NEEDED = 15_000_000n;
/** Most SOL a transaction of the bot may cost beyond SOL it puts into a position (fees and rents). */
const MAX_SOL_COST = 100_000_000n;
const SLIPPAGE_BPS = 50;
/** A withdrawal must bring at least the amounts at ±0.5 % price, less this share. */
const WITHDRAW_PRICE_BAND = 25n; // in 1/10000 of the square root price: ±0.25 % ≈ ±0.5 % price
const HISTORY_MAX = 30;
const RETRY_MINUTES = [5, 15, 30, 60];
/** A swap whose transaction is not confirmed after this long either landed (balances show it) or never will. */
const SWAP_SETTLE_MS = 3 * 60_000;
const VIEW_MAX_AGE_MS = 60_000;

export type SolanaPositionMode = 'beobachten' | 'automatisch';

export interface SolanaHistoryEntry {
  at: number;
  text: string;
  signature?: string;
  error?: boolean;
}

export interface SolanaJob {
  kind: 'rebalance' | 'compound' | 'create';
  /** withdraw: take out (rebalance) or collect (compound); swap: into the ratio of the range; deposit: put in. */
  step: 'withdraw' | 'swap' | 'deposit';
  startedAt: number;
  /** Raw amounts of token A and B the job may put into the position (bigint as text). */
  budgetA: string;
  budgetB: string;
  /** Balances of A and B before the transaction that is out (to measure what it moved, also after a restart). */
  before?: { a: string; b: string; at: number };
  /** The transaction that is out: it may still land until the block height passes `lastValid`. */
  pending?: { signature: string; lastValid: number };
  /** The swap that is out: which side was sold and how much. */
  swap?: { sell: 'A' | 'B'; amount: string };
  /** Range of the new position (rebalance, create). */
  tickLower?: number;
  tickUpper?: number;
  /** Mint of a new position (Raydium rebalance, create): only its address; its key signed once and is gone. */
  newMint?: string;
  /** Times the price left the planned range before the deposit (a new range each time, at most 3). */
  rounds?: number;
}

export interface SolanaSlot {
  id: string;
  dex: ClmmDex;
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
  usdPrice?: number;
  logoUrl?: string;
}

export interface SolanaPositionView {
  slot: SolanaSlot;
  pool: ClmmPool;
  /** Undefined: the position no longer exists (closed elsewhere) or is being opened. */
  position?: ClmmPosition;
  tokenA: TokenSide;
  tokenB: TokenSide;
  amountA: bigint;
  amountB: bigint;
  feeA: bigint;
  feeB: bigint;
  rewards: { mint: string; symbol: string; decimals: number; amount: bigint; usd?: number }[];
  /** Price of A in B, and the range's ends. */
  price: number;
  lower?: number;
  upper?: number;
  inRange: boolean;
  valueUsd?: number;
  earnedUsd?: number;
  /** Fee of the pool in millionths. */
  feeRate?: number;
  /** The wallet does not hold the position's NFT (sent away). */
  notOwned: boolean;
  keys?: PositionKeys;
  readAt: number;
}

export interface FoundSolanaPosition {
  dex: ClmmDex;
  mint: string;
  pool: string;
  nftAccount?: string;
}

export interface SolanaPoolOffer {
  dex: ClmmDex;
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
  /** Why the app does not put this token into a position (transfer hook, transfer fee). */
  blocked?: string;
}

/** Reads what a Token-2022 mint needs from its extensions: an active transfer hook or a transfer fee. */
export function mintInfoOf(account: RawAccount): MintInfo | undefined {
  if (!isTokenProgram(account.owner) || account.data.length < 82) return undefined;
  const data = account.data;
  const info: MintInfo = { program: account.owner, decimals: data[44]! };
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

/** Parses the stored slots; broken entries are left out. */
export function loadSlots(text: string | undefined): SolanaSlot[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as SolanaSlot[];
    return Array.isArray(list)
      ? list.filter((slot) => slot && typeof slot.id === 'string' && (slot.dex === 'orca' || slot.dex === 'raydium') && isSolanaAddress(slot.pool))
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

  constructor(private readonly hooks: SolanaPositionsHooks) {
    this.slots = loadSlots(hooks.storage.get(SOLANA_POSITIONS_KEY));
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
    this.views.clear();
    this.errors.clear();
    this.hooks.storage.remove(SOLANA_POSITIONS_KEY);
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

  private async readPool(rpc: SolanaRpc, dex: ClmmDex, address: string): Promise<ClmmPool> {
    const [account] = await rpc.accounts([address]);
    if (!account) throw new SolanaPositionError('Den Pool gibt es nicht.');
    const program = dex === 'orca' ? WHIRLPOOL_PROGRAM : RAYDIUM_CLMM_PROGRAM;
    if (account.owner !== program) throw new SolanaPositionError(`Das ist kein Pool von ${DEX_NAMES[dex]}.`);
    return dex === 'orca' ? parseOrcaPool(address, account.data) : parseRaydiumPool(address, account.data);
  }

  /** Reads a position with its pool, tokens, earnings and value. */
  async read(slot: SolanaSlot): Promise<SolanaPositionView> {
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
      return { mint, symbol: mint === WSOL_MINT ? 'SOL' : (info?.symbol ?? mint.slice(0, 4)), decimals: known.decimals, program: known.program, usdPrice: info?.usdPrice, logoUrl: info?.logoUrl };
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
    const price = priceOfSqrt(pool.sqrtPrice, tokenA.decimals, tokenB.decimals);
    // a price of one side from the other (Jupiter may not know a token)
    if (tokenA.usdPrice === undefined && tokenB.usdPrice !== undefined) tokenA.usdPrice = tokenB.usdPrice * price;
    if (tokenB.usdPrice === undefined && tokenA.usdPrice !== undefined && price > 0) tokenB.usdPrice = tokenA.usdPrice / price;
    const usd = (token: TokenSide, amount: bigint) => (token.usdPrice === undefined ? undefined : Number(formatUnits(amount, token.decimals)) * token.usdPrice);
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
          const price = info?.usdPrice ?? (reward.mint === pool.mintA ? tokenA.usdPrice : reward.mint === pool.mintB ? tokenB.usdPrice : undefined);
          return {
            mint: reward.mint,
            symbol: info?.symbol ?? reward.mint.slice(0, 4),
            decimals,
            amount: reward.amount,
            usd: price === undefined ? undefined : Number(formatUnits(reward.amount, decimals)) * price,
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
    const earnedParts = [usd(tokenA, feeA), usd(tokenB, feeB), ...rewards.map((reward) => reward.usd)];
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
      lower: position ? priceOfSqrt(sqrtPriceAtTick(position.tickLower, pool.dex), tokenA.decimals, tokenB.decimals) : undefined,
      upper: position ? priceOfSqrt(sqrtPriceAtTick(position.tickUpper, pool.dex), tokenA.decimals, tokenB.decimals) : undefined,
      inRange: position ? position.tickLower <= pool.tickCurrent && pool.tickCurrent < position.tickUpper : false,
      valueUsd: valueA === undefined || valueB === undefined ? undefined : valueA + valueB,
      earnedUsd: earnedParts.every((part) => part !== undefined) ? earnedParts.reduce((sum, part) => sum! + part!, 0) : undefined,
      feeRate,
      notOwned,
      keys,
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
   * Orca or Raydium. Needs a node that lists the token accounts (Jupiter's list leaves NFTs out).
   */
  async discover(): Promise<FoundSolanaPosition[]> {
    const { wallet, rpc } = this.need();
    let holdings: Awaited<ReturnType<SolanaRpc['tokenHoldings']>>;
    try {
      holdings = await rpc.tokenHoldings(wallet.address);
    } catch {
      throw new SolanaPositionError(
        'Kein Solana-Knoten liefert gerade die Token-Konten der Wallet (in der Web-App nur über einen Knoten mit Schlüssel). Füge die Position über ihre Adresse hinzu (auf orca.so bzw. raydium.io unter der Position).',
      );
    }
    const known = new Set(this.slots.map((slot) => slot.mint));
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
    if (isTokenProgram(account.owner)) {
      const addresses = [orcaPositionAddress(address), raydiumPositionAddress(address)];
      const [orca, raydium] = await rpc.accounts(addresses);
      if (orca?.owner === WHIRLPOOL_PROGRAM) return { dex: 'orca', mint: address, pool: parseOrcaPosition(addresses[0]!, orca.data).pool };
      if (raydium?.owner === RAYDIUM_CLMM_PROGRAM) return { dex: 'raydium', mint: address, pool: parseRaydiumPosition(addresses[1]!, raydium.data).pool };
    }
    throw new SolanaPositionError('Keine Position von Orca oder Raydium (die App kennt Whirlpools und Raydium CLMM).');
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
    if (view.notOwned) throw new SolanaPositionError('Das NFT dieser Position liegt nicht in der Solana-Wallet der App.');
    if (view.position && view.lower !== undefined && view.upper !== undefined) {
      // the range of the position as it is, for the next rebalance
      slot.rangePercent = Math.max(0.1, Math.round(widthPercent(view.position.tickLower, view.position.tickUpper) * 10) / 10);
    }
    this.note(slot, 'In die App übernommen (Nur beobachten).');
    this.slots.push(slot);
    this.save();
    this.hooks.log('info', `Solana-Position übernommen: ${this.label(slot)}.`, this.label(slot));
    this.bump();
    return slot;
  }

  remove(id: string): void {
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

  // ---------------------------------------------------------------- transactions

  /** Balances of the pool's tokens in the wallet; SOL counts the wallet's lamports and its wrapped SOL. */
  private async snapshot(pool: ClmmPool, programA: string, programB: string): Promise<{ a: bigint; b: bigint; sol: bigint }> {
    const { wallet, rpc } = this.need();
    const owner = wallet.address;
    const wsol = associatedTokenAddress(owner, WSOL_MINT, TOKEN_PROGRAM);
    const [native, accA, accB, wrapped] = await rpc.accounts([owner, associatedTokenAddress(owner, pool.mintA, programA), associatedTokenAddress(owner, pool.mintB, programB), wsol]);
    const sol = (native?.lamports ?? 0n) + (wrapped?.lamports ?? 0n);
    const amount = (mint: string, account: RawAccount | undefined) =>
      mint === WSOL_MINT ? sol : account && isTokenProgram(account.owner) ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
    return { a: amount(pool.mintA, accA), b: amount(pool.mintB, accB), sol };
  }

  /** What a deposit may use: the budget, but never more than the wallet holds (and SOL keeps its reserve). */
  private available(pool: ClmmPool, held: { a: bigint; b: bigint }, budgetA: bigint, budgetB: bigint): { a: bigint; b: bigint } {
    const room = (mint: string, amount: bigint) => (mint === WSOL_MINT ? positive(amount - SOL_RESERVE) : amount);
    return { a: min(budgetA, room(pool.mintA, held.a)), b: min(budgetB, room(pool.mintB, held.b)) };
  }

  /**
   * Builds, simulates, checks and sends one of the bot's own transactions. `spend` is the most of each token it may
   * take from the wallet (SOL: lamports on top of fees and rents). The job (if any) keeps the signature before it goes
   * out.
   */
  private async send(
    instructions: Instruction[],
    spend: Map<string, bigint>,
    progress: (text: string) => void,
    options: { job?: SolanaJob; signer?: SolanaKeypair; watch?: string[] } = {},
  ): Promise<string> {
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
    const allowed = new Set([WHIRLPOOL_PROGRAM, RAYDIUM_CLMM_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, MEMO_PROGRAM]);
    if (instructionPrograms(message).some((program) => !allowed.has(program))) throw new SolanaPositionError('Die Transaktion ruft ein unbekanntes Programm auf.');
    try {
      const watched = await wallet.watchList(message, options.watch ?? []);
      const before = await rpc.accounts(watched);
      progress('Simuliere die Transaktion …');
      const simulation = await rpc.simulate(unsigned, watched);
      if (simulation.err) throw new SolanaPositionError(`Die Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
      checkOwnSimulation(owner, watched, before, simulation.accounts, spend, MAX_SOL_COST + messageFee(message));
      let transaction = parseTransaction(unsigned);
      if (options.signer) transaction = addSignature(transaction, options.signer);
      const signed = wallet.sign(transaction);
      if (options.job) {
        options.job.pending = { signature: transactionId(signed), lastValid: lastValidBlockHeight };
        this.save();
      }
      progress('Sende …');
      const signature = await sendAndConfirm(rpc, signed, lastValidBlockHeight, progress);
      if (options.job) options.job.pending = undefined;
      return signature;
    } catch (error) {
      // not sent, refused, failed on the chain or expired: nothing happened, the step starts again
      if (options.job) {
        options.job.pending = undefined;
        options.job.before = undefined;
        options.job.newMint = undefined;
      }
      throw error;
    }
  }

  /** Token accounts the checks of a transaction look at: the pool's tokens, wrapped SOL and the rewards. */
  private watch(keys: { owner: string; pool: ClmmPool; programA: string; programB: string; rewardPrograms?: Map<string, string> }): string[] {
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
      const view = await this.read(slot);
      const keys = this.keysOf(view);
      const signature = await this.send(collectPlan(keys), new Map(), progress, { watch: this.watch(keys) });
      this.note(slot, 'Gebühren und Rewards abgeholt.', signature);
      this.save();
      this.hooks.log('info', `Gebühren und Rewards abgeholt: ${this.label(slot)}.`, this.label(slot));
      await this.read(slot).catch(() => undefined);
      this.bump();
      return signature;
    });
  }

  /** Takes everything out, collects and closes the position (its rent comes back); the app forgets it. */
  exit(id: string, progress: (text: string) => void): Promise<string> {
    return this.exclusive(async () => {
      const slot = this.slotOf(id);
      if (slot.job) throw new SolanaPositionError('Gerade läuft ein Vorgang dieser Position.');
      const view = await this.read(slot);
      const keys = this.keysOf(view);
      const minimum = withdrawMinimums(view.pool, keys.position);
      const signature = await this.send(withdrawPlan(keys, minimum.a, minimum.b, true), new Map(), progress, { watch: this.watch(keys) });
      this.hooks.log('meldung', `Solana-Position aufgelöst: ${this.label(slot)}. Alles liegt im Wallet.`, this.label(slot));
      this.remove(id);
      return signature;
    });
  }

  /** Opens a new position with the amounts (the bot swaps into the ratio first); it starts in `mode`. */
  create(
    input: { dex: ClmmDex; pool: string; amountA: bigint; amountB: bigint; rangePercent: number; mode: SolanaPositionMode },
    progress: (text: string) => void,
  ): Promise<SolanaSlot> {
    return this.exclusive(async () => {
      const { rpc } = this.need();
      const pool = await this.readPool(rpc, input.dex, input.pool);
      const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
      for (const info of mints.values()) if (info.blocked) throw new SolanaPositionError(`Diesen Pool kann die App nicht: ${info.blocked}.`);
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
      await this.runJob(slot, progress);
      if (slot.job) throw new SolanaPositionError(slot.lastError ?? 'Das Anlegen ist noch nicht fertig; der Bot macht weiter.');
      // nothing opened (too little for any liquidity): the slot is gone again, the history says why
      if (!slot.mint) throw new SolanaPositionError(slot.history[0]?.text ?? 'Keine Position angelegt.');
      return slot;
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
      // a position being opened, or a Raydium position already closed for its rebalance, is gone
      if (!slot.mint || (job.kind === 'rebalance' && slot.dex === 'raydium' && job.step !== 'withdraw')) {
        this.slots = this.slots.filter((entry) => entry !== slot);
        this.views.delete(slot.id);
      }
      this.save();
      this.bump();
    });
  }

  private slotOf(id: string): SolanaSlot {
    const slot = this.slots.find((entry) => entry.id === id);
    if (!slot) throw new SolanaPositionError('Die Position ist nicht mehr in der App.');
    return slot;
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
    if (!view.inRange) {
      slot.outSince ??= this.now();
      this.save();
      if (this.now() - slot.outSince >= OUT_OF_RANGE_MS) this.startJob(slot, 'rebalance');
      return;
    }
    if (slot.outSince !== undefined) {
      slot.outSince = undefined;
      this.save();
    }
    const due = slot.compoundHours > 0 && this.now() - (slot.lastCompoundAt ?? slot.addedAt) >= slot.compoundHours * 3_600_000;
    if (due && (view.earnedUsd ?? 0) >= MIN_COMPOUND_USD) this.startJob(slot, 'compound');
  }

  private startJob(slot: SolanaSlot, kind: 'rebalance' | 'compound'): void {
    slot.job = { kind, step: 'withdraw', startedAt: this.now(), budgetA: slot.leftoverA ?? '0', budgetB: slot.leftoverB ?? '0' };
    slot.leftoverA = undefined;
    slot.leftoverB = undefined;
    this.note(slot, kind === 'rebalance' ? 'Rebalance gestartet: der Preis liegt außerhalb der Range.' : 'Compound gestartet.');
    this.save();
    this.hooks.log('info', `${kind === 'rebalance' ? 'Rebalance' : 'Compound'} gestartet: ${this.label(slot)}.`, this.label(slot));
  }

  /** Runs the job of a slot as far as it gets; errors pause it (5, 15, 30, 60 minutes). */
  private async runJob(slot: SolanaSlot, progress: (text: string) => void): Promise<void> {
    try {
      for (let guard = 0; slot.job && guard < 8; guard++) {
        const waiting = await this.step(slot, slot.job, progress);
        this.save();
        this.bump();
        if (waiting) return;
      }
      slot.failures = 0;
      slot.retryAt = undefined;
      slot.lastError = undefined;
      this.save();
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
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

  /** Did the transaction that is out land, fail or may it still come? True: wait (it may still land). */
  private async unresolved(job: SolanaJob): Promise<boolean> {
    if (!job.pending) return false;
    const { rpc } = this.need();
    const state = await rpc.status(job.pending.signature).catch(() => undefined);
    if (state?.confirmed) {
      job.pending = undefined;
      return false;
    }
    if (state?.err) {
      job.pending = undefined;
      job.before = undefined;
      return false;
    }
    const height = await rpc.blockHeight();
    if (height <= job.pending.lastValid) return true;
    // expired: it never landed, unless the node forgot it (the state of the chain decides below)
    job.pending = undefined;
    return false;
  }

  /** One step of a job; true when it has to wait for a transaction that is out. */
  private async step(slot: SolanaSlot, job: SolanaJob, progress: (text: string) => void): Promise<boolean> {
    if (await this.unresolved(job)) return true;
    const { rpc } = this.need();
    if (job.step === 'withdraw') {
      // `before` still set: the transaction went out before a restart and landed or expired (its balances tell)
      if (!job.before) {
        const view = await this.read(slot);
        if (!view.position) {
          if (job.kind !== 'rebalance') throw new SolanaPositionError('Die Position gibt es nicht mehr.');
          // closed meanwhile (elsewhere): only the bot's leftovers go into the new one
        } else {
          const keys = this.keysOf(view);
          const held = await this.snapshot(keys.pool, keys.programA, keys.programB);
          job.before = { a: held.a.toString(), b: held.b.toString(), at: this.now() };
          if (job.kind === 'rebalance') {
            progress('Ziehe die Liquidität ab …');
            const minimum = withdrawMinimums(keys.pool, keys.position);
            // Raydium: closed and opened again (new NFT); Orca keeps the empty position and moves its range
            const signature = await this.send(withdrawPlan(keys, minimum.a, minimum.b, slot.dex === 'raydium'), new Map(), progress, { job, watch: this.watch(keys) });
            this.note(slot, 'Liquidität, Gebühren und Rewards abgezogen.', signature);
          } else {
            progress('Hole Gebühren und Rewards ab …');
            const signature = await this.send(collectPlan(keys), new Map(), progress, { job, watch: this.watch(keys) });
            this.note(slot, 'Gebühren und Rewards abgeholt.', signature);
          }
        }
      }
      if (job.before) {
        const pool = await this.readPool(rpc, slot.dex, slot.pool);
        const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
        const after = await this.snapshot(pool, mints.get(pool.mintA)!.program, mints.get(pool.mintB)!.program);
        job.budgetA = (big(job.budgetA) + positive(after.a - big(job.before.a))).toString();
        job.budgetB = (big(job.budgetB) + positive(after.b - big(job.before.b))).toString();
        job.before = undefined;
      }
      job.step = 'swap';
      return false;
    }

    const pool = await this.readPool(rpc, slot.dex, slot.pool);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const programA = mints.get(pool.mintA)!.program;
    const programB = mints.get(pool.mintB)!.program;
    if (job.kind === 'compound') {
      // the position's own range
      const view = this.views.get(slot.id) ?? (await this.read(slot));
      job.tickLower ??= view.position?.tickLower;
      job.tickUpper ??= view.position?.tickUpper;
    }
    if (job.tickLower === undefined || job.tickUpper === undefined) {
      const range = rangeAround(pool, slot.rangePercent, slot.rangePercent);
      job.tickLower = range.tickLower;
      job.tickUpper = range.tickUpper;
    }
    const sqrtLower = sqrtPriceAtTick(job.tickLower, pool.dex);
    const sqrtUpper = sqrtPriceAtTick(job.tickUpper, pool.dex);

    if (job.step === 'swap') {
      if (job.swap && job.before) {
        // a swap was out: its balances show whether it landed
        const held = await this.snapshot(pool, programA, programB);
        const sold = job.swap.sell === 'A' ? big(job.before.a) - held.a : big(job.before.b) - held.b;
        if (sold * 100n >= big(job.swap.amount) * 99n) {
          this.booked(job, held);
          job.step = 'deposit';
          return false;
        }
        if (this.now() - job.before.at < SWAP_SETTLE_MS) return true;
        job.swap = undefined;
        job.before = undefined;
      }
      const held = await this.snapshot(pool, programA, programB);
      const use = this.available(pool, held, big(job.budgetA), big(job.budgetB));
      const swap = swapForRange(pool.sqrtPrice, sqrtLower, sqrtUpper, use.a, use.b);
      if (swap) await this.swapStep(slot, job, pool, swap, held, progress);
      job.step = 'deposit';
      return false;
    }

    // deposit
    if (pool.tickCurrent < job.tickLower || pool.tickCurrent >= job.tickUpper) {
      if (job.kind !== 'compound' && (job.rounds ?? 0) < 3) {
        // the price left the planned range meanwhile: a new range around it
        job.rounds = (job.rounds ?? 0) + 1;
        job.tickLower = undefined;
        job.tickUpper = undefined;
        job.step = 'swap';
        return false;
      }
    }
    const landed = await this.depositLanded(slot, job);
    if (landed === 'wait') return true;
    if (landed === 'done') return false;
    const held = await this.snapshot(pool, programA, programB);
    if (pool.mintA !== WSOL_MINT && pool.mintB !== WSOL_MINT && held.sol < SOL_NEEDED) {
      throw new SolanaPositionError('Zu wenig SOL in der Wallet für Gebühren und Miete (mindestens 0,015 SOL).');
    }
    const use = this.available(pool, held, big(job.budgetA), big(job.budgetB));
    const amounts = depositAmounts(pool.dex, pool.sqrtPrice, job.tickLower, job.tickUpper, use.a, use.b);
    if (amounts.liquidity <= 0n) {
      this.finish(slot, job, 'Nichts einzuzahlen; die Beträge bleiben im Wallet.', undefined, 0n, 0n);
      return false;
    }
    job.before = { a: held.a.toString(), b: held.b.toString(), at: this.now() };
    const spend = new Map<string, bigint>();
    if (pool.mintA !== WSOL_MINT) spend.set(pool.mintA, amounts.maxA);
    if (pool.mintB !== WSOL_MINT) spend.set(pool.mintB, amounts.maxB);
    const solIn = (pool.mintA === WSOL_MINT ? amounts.maxA : 0n) + (pool.mintB === WSOL_MINT ? amounts.maxB : 0n);
    const owner = this.need().wallet.address;
    const input = { owner, pool, programA, programB, liquidity: amounts.liquidity, maxA: amounts.maxA, maxB: amounts.maxB };
    const watch = this.watch({ owner, pool, programA, programB });
    let signature: string;
    if (job.kind === 'compound') {
      const view = await this.read(slot);
      progress('Zahle in die Position ein …');
      signature = await this.sendWithSol(increasePlan(this.keysOf(view), input), spend, solIn, progress, { job, watch });
    } else if (job.kind === 'rebalance' && slot.dex === 'orca') {
      const view = await this.read(slot);
      const keys = this.keysOf(view);
      progress('Verschiebe die Range und zahle ein …');
      // the price came back into the old range: the position stays where it is
      const same = keys.position.tickLower === job.tickLower && keys.position.tickUpper === job.tickUpper;
      const plan = same ? increasePlan(keys, input) : resetPlan(keys, { ...input, tickLower: job.tickLower, tickUpper: job.tickUpper });
      signature = await this.sendWithSol(plan, spend, solIn, progress, { job, watch });
    } else {
      const mint = newSolanaKeypair();
      job.newMint = mint.address;
      this.save();
      progress('Lege die Position an …');
      const plan = openPlan({ ...input, mint: mint.address, tickLower: job.tickLower, tickUpper: job.tickUpper });
      signature = await this.sendWithSol(plan.instructions, spend, solIn, progress, { job, watch, signer: mint });
    }
    const after = await this.snapshot(pool, programA, programB);
    const usedA = positive(big(job.before.a) - after.a);
    const usedB = positive(big(job.before.b) - after.b);
    this.finish(slot, job, undefined, signature, usedA, usedB);
    return false;
  }

  private sendWithSol(
    instructions: Instruction[],
    spend: Map<string, bigint>,
    solIn: bigint,
    progress: (text: string) => void,
    options: { job: SolanaJob; signer?: SolanaKeypair; watch: string[] },
  ): Promise<string> {
    if (solIn > 0n) spend.set(NATIVE_SOL, solIn);
    return this.send(instructions, spend, progress, options);
  }

  /**
   * A deposit went out before a restart (`before` is still set): `done` if it landed (the job is finished), `wait` if
   * that cannot be told yet, `again` if it did not land.
   */
  private async depositLanded(slot: SolanaSlot, job: SolanaJob): Promise<'done' | 'wait' | 'again'> {
    if (!job.before) return 'again';
    const { rpc } = this.need();
    if (job.newMint) {
      const address = slot.dex === 'orca' ? orcaPositionAddress(job.newMint) : raydiumPositionAddress(job.newMint);
      const [account] = await rpc.accounts([address]);
      if (!account) {
        job.before = undefined;
        job.newMint = undefined;
        return 'again';
      }
    } else if (job.kind === 'rebalance') {
      const view = await this.read(slot);
      const position = view.position;
      if (!position || position.liquidity === 0n || position.tickLower !== job.tickLower || position.tickUpper !== job.tickUpper) {
        job.before = undefined;
        return 'again';
      }
    } else if (this.now() - job.before.at < SWAP_SETTLE_MS) {
      // a compound that is out shows only in the balances, once it landed
      return 'wait';
    }
    const pool = await this.readPool(rpc, slot.dex, slot.pool);
    const mints = await this.mintInfos(rpc, [pool.mintA, pool.mintB]);
    const after = await this.snapshot(pool, mints.get(pool.mintA)!.program, mints.get(pool.mintB)!.program);
    const usedA = positive(big(job.before.a) - after.a);
    const usedB = positive(big(job.before.b) - after.b);
    if (job.kind === 'compound' && usedA === 0n && usedB === 0n) {
      job.before = undefined;
      return 'again';
    }
    this.finish(slot, job, undefined, undefined, usedA, usedB);
    return 'done';
  }

  private async swapStep(
    slot: SolanaSlot,
    job: SolanaJob,
    pool: ClmmPool,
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
    job.before = { a: held.a.toString(), b: held.b.toString(), at: this.now() };
    job.swap = { sell: swap.sell, amount: swap.amount.toString() };
    this.save();
    let result: Awaited<ReturnType<SolanaTrader['swap']>>;
    try {
      result = await this.trader.swap(plan, progress);
    } catch (error) {
      // no source passed the checks, or its transaction failed or expired: nothing was swapped
      job.before = undefined;
      job.swap = undefined;
      throw error;
    }
    const mints = await this.mintInfos(this.need().rpc, [pool.mintA, pool.mintB]);
    const after = await this.snapshot(pool, mints.get(pool.mintA)!.program, mints.get(pool.mintB)!.program);
    this.booked(job, after);
    this.note(slot, `Getauscht ins Verhältnis der Range.`, result.signature);
  }

  /** A swap landed: the budget follows the balances (what it sold and what it got). */
  private booked(job: SolanaJob, after: { a: bigint; b: bigint }): void {
    const before = job.before!;
    const changeA = after.a - big(before.a);
    const changeB = after.b - big(before.b);
    job.budgetA = positive(big(job.budgetA) + changeA).toString();
    job.budgetB = positive(big(job.budgetB) + changeB).toString();
    job.before = undefined;
    job.swap = undefined;
  }

  private finish(slot: SolanaSlot, job: SolanaJob, text: string | undefined, signature: string | undefined, usedA: bigint, usedB: bigint): void {
    slot.leftoverA = positive(big(job.budgetA) - usedA).toString();
    slot.leftoverB = positive(big(job.budgetB) - usedB).toString();
    if (job.newMint) {
      slot.mint = job.newMint;
      slot.nftAccount = undefined;
    }
    const done =
      text ??
      (job.kind === 'create'
        ? 'Position angelegt.'
        : job.kind === 'compound'
          ? 'Erträge eingezahlt (Compound).'
          : slot.dex === 'orca'
            ? 'Neue Range um den Preis, alles wieder eingezahlt.'
            : 'Neue Position um den Preis angelegt, alles wieder eingezahlt.');
    if (job.kind === 'compound') slot.lastCompoundAt = this.now();
    slot.outSince = undefined;
    slot.job = undefined;
    this.views.delete(slot.id);
    this.note(slot, done, signature);
    this.save();
    this.hooks.log(job.kind === 'create' ? 'info' : 'meldung', `${this.label(slot)}: ${done}`, this.label(slot));
    if (!slot.mint || (job.kind === 'rebalance' && slot.dex === 'raydium' && !job.newMint)) {
      // nothing was opened (create without a deposit, or the old Raydium position is closed): the slot goes
      this.slots = this.slots.filter((entry) => entry !== slot);
      this.save();
    }
  }
}

/**
 * Checks the simulation of one of the bot's own transactions: the wallet's token accounts stay its own, no one gets
 * a right on them, at most `spend` of each token leaves (SOL: `spend` of NATIVE_SOL plus `maxSolCost`).
 */
export function checkOwnSimulation(
  owner: string,
  addresses: string[],
  before: (RawAccount | undefined)[],
  after: (RawAccount | undefined)[],
  spend: Map<string, bigint>,
  maxSolCost: bigint,
): void {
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
}

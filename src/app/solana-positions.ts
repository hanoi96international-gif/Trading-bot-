// Positions of the Solana wallet in Raydium CLMM pools, run by the app like the positions on the EVM chains: the
// bot rebalances a position that left its range (take everything out, swap into the new range's ratio in the same
// pool, open a new position), compounds fees and does what the user asks (create, increase, decrease, collect,
// exit). Every step is one transaction the app builds itself; before signing it is simulated and checked (only the
// known programs, at most the position's own tokens leave the wallet, SOL only for fees and rent). Each step is
// stored before it is sent, so a closed app or a crash continues where it stopped.
import { SolanaGuardError, checkMessage, checkSimulation, messageFee } from '../solana/guard.ts';
import { type SolanaKeypair, newSolanaKeypair, signBytes } from '../solana/keys.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  closeTokenAccount,
  createAssociatedTokenAccountIdempotent,
  parseTokenAccount,
  rentExempt,
  setComputeUnitLimit,
  setComputeUnitPrice,
  syncNative,
  transferSol,
} from '../solana/programs.ts';
import * as clmm from '../solana/raydium-clmm.ts';
import { liquidityWithinBand, outOfRange, planSwap, rangeAround, withSlippage } from '../solana/clmm-plan.ts';
import { type RawAccount, type SolanaRpc, SolanaSendError, sendAndConfirm } from '../solana/rpc.ts';
import { type Instruction, compileLegacyMessage, parseMessage, parseTransaction, transactionId, unsignedTransaction } from '../solana/tx.ts';
import { sleep } from '../timers.ts';
import type { KeyValueStorage } from './platform.ts';
import type { SolanaTokenInfo } from './solana-wallet.ts';
import { simulationText } from './solana-wallet.ts';

const STORAGE_KEY = 'solanaPositions';
const PROGRAMS = new Set([clmm.RAYDIUM_CLMM_PROGRAM, COMPUTE_BUDGET_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ASSOCIATED_TOKEN_PROGRAM]);
/** Compute units: open and swaps across several tick arrays need more than the default 200,000. */
const UNITS = 600_000;
/** Tick arrays a swap of the bot may walk through (each one is an account in the transaction). */
const SWAP_ARRAYS = 3;
/** Priority fee per unit (micro-lamports): 0.00006 SOL at the limit, enough to land without a congested market. */
const UNIT_PRICE = 100_000n;
/** Out of range for this long (two checks apart) before the bot rebalances. */
export const OUT_OF_RANGE_MS = 60_000;
/** Pauses after failures in a row (then the run waits for the user). */
const FAILURE_PAUSES_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
const MAX_FAILURES = 5;
/** Steps built again at once after a refusal before anything was sent (the pool moved in between). */
const QUICK_RETRIES = 2;
const QUICK_RETRY_MS = 1_500;
/** Rent of a new tick array (the program creates missing ones at the payer's cost; it does not come back). */
export const TICK_ARRAY_RENT = rentExempt(10_240);
/** Rent of a position: position account, NFT mint and NFT account (comes back when the position is closed). */
export const POSITION_RENT = rentExempt(clmm.PERSONAL_POSITION_SIZE) + rentExempt(300) + rentExempt(170);
const HISTORY_MAX = 30;

export type SolanaRunKind = 'create' | 'rebalance' | 'compound' | 'increase' | 'decrease' | 'collect' | 'exit';
export type SolanaStep = 'exit' | 'collect' | 'decrease' | 'swap' | 'open' | 'increase' | 'unwrap';
const STEPS: Record<SolanaRunKind, SolanaStep[]> = {
  create: ['swap', 'open'],
  rebalance: ['exit', 'swap', 'open'],
  compound: ['collect', 'swap', 'increase'],
  increase: ['swap', 'increase'],
  decrease: ['decrease'],
  collect: ['collect'],
  exit: ['exit'],
};
export const RUN_NAMES: Record<SolanaRunKind, string> = {
  create: 'Anlegen',
  rebalance: 'Rebalance',
  compound: 'Compound',
  increase: 'Erhöhen',
  decrease: 'Verringern',
  collect: 'Gebühren abholen',
  exit: 'Auflösen',
};
const STEP_NAMES: Record<SolanaStep, string> = {
  exit: 'Position auflösen',
  collect: 'Gebühren abholen',
  decrease: 'Liquidität abziehen',
  swap: 'ins Verhältnis tauschen',
  open: 'neue Position anlegen',
  increase: 'einzahlen',
  unwrap: 'Wrapped SOL zurück in SOL',
};

/** Steps of a run; in a pool with SOL, a run that pays out ends by turning wrapped SOL back into SOL. */
function stepsOf(slot: Pick<SolanaSlot, 'mint0' | 'mint1'>, kind: SolanaRunKind): SolanaStep[] {
  const steps = STEPS[kind];
  const sol = slot.mint0 === WSOL_MINT || slot.mint1 === WSOL_MINT;
  return sol && kind !== 'rebalance' && kind !== 'compound' ? [...steps, 'unwrap'] : steps;
}

export class SolanaPositionError extends Error {}

interface PendingTx {
  signature: string;
  lastValidBlockHeight: number;
  step: SolanaStep;
  /** Changes of the wallet's tokens the simulation showed (raw, signed). */
  change0: string;
  change1: string;
  lamports: string;
  newMint?: string;
}

export interface SolanaRun {
  kind: SolanaRunKind;
  step: SolanaStep;
  /** Tokens of this run (raw). */
  budget0: string;
  budget1: string;
  /** Share to take out (decrease), in basis points. */
  shareBps?: number;
  /** Range of the new position (rebalance, create), chosen at the swap. */
  tickLower?: number;
  tickUpper?: number;
  startedAt: number;
  pending?: PendingTx;
  failures: number;
  retryAt?: number;
  error?: string;
  /** What came out of the position in this run (payout of exit, decrease, collect). */
  out0: string;
  out1: string;
}

export interface SolanaEvent {
  at: number;
  kind: SolanaRunKind | 'error' | 'note';
  text: string;
  signature?: string;
}

export interface SolanaSlot {
  id: string;
  dex: 'raydium-clmm';
  pool: string;
  /** NFT of the current position (undefined while a new one is being created, or after an exit). */
  nftMint?: string;
  nftProgram: string;
  mint0: string;
  mint1: string;
  symbol0: string;
  symbol1: string;
  decimals0: number;
  decimals1: number;
  program0: string;
  program1: string;
  mode: 'auto' | 'watch';
  /** Width of a new range: ± percent around the price. */
  rangePercent: number;
  /** Compound the fees every n hours (0: off). */
  compoundHours: number;
  slippageBps: number;
  /** Tokens of the position that stayed in the wallet (raw); the next run takes them along. */
  leftover0: string;
  leftover1: string;
  outSince?: number;
  /** Told the user once that a watched position is out of range. */
  outNoted?: boolean;
  lastCompoundAt?: number;
  createdAt: number;
  run?: SolanaRun;
  history: SolanaEvent[];
  /** Exited: kept for the history, no longer checked. */
  closed?: boolean;
  /** SOL the bot paid for this position (fees, rent of new tick arrays), lamports. */
  spentLamports: string;
}

/** What the screen shows of a position. */
export interface SolanaPositionView {
  slot: SolanaSlot;
  pool?: clmm.ClmmPool;
  position?: clmm.ClmmPosition;
  price?: number;
  priceLower?: number;
  priceUpper?: number;
  inRange?: boolean;
  amount0: bigint;
  amount1: bigint;
  fees0: bigint;
  fees1: bigint;
  valueUsd?: number;
  feesUsd?: number;
  feeRate?: number;
  error?: string;
}

export interface SolanaPositionHooks {
  rpc: SolanaRpc;
  /** The wallet's address and signing (undefined: no Solana wallet). */
  signer(): { address: string; sign(transaction: ReturnType<typeof parseTransaction>): Uint8Array } | undefined;
  storage: KeyValueStorage;
  prices(mints: string[]): Promise<Map<string, SolanaTokenInfo>>;
  log(level: 'info' | 'warnung' | 'fehler', text: string): void;
  notify(title: string, text: string): void;
  now?: () => number;
}

const big = (text: string | undefined) => BigInt(text ?? '0');
const shortSig = (signature: string) => `${signature.slice(0, 6)}…`;

export function formatRaw(amount: bigint, decimals: number): string {
  const value = Number(amount) / 10 ** decimals;
  return value.toLocaleString('de-DE', { maximumFractionDigits: value >= 100 ? 2 : value >= 1 ? 4 : 6 });
}

export class SolanaPositions {
  private slots: SolanaSlot[] = [];
  private running = false;
  private queue: Promise<unknown> = Promise.resolve();
  /** Last views read (for the screen). */
  private views = new Map<string, SolanaPositionView>();

  constructor(private readonly hooks: SolanaPositionHooks) {
    try {
      const stored = JSON.parse(hooks.storage.get(STORAGE_KEY) ?? '[]') as SolanaSlot[];
      if (Array.isArray(stored)) this.slots = stored.filter((slot) => slot && typeof slot.id === 'string' && slot.dex === 'raydium-clmm');
    } catch {
      this.slots = [];
    }
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  private save(): void {
    this.hooks.storage.set(STORAGE_KEY, JSON.stringify(this.slots));
  }

  list(): SolanaSlot[] {
    return this.slots.filter((slot) => !slot.closed);
  }

  closed(): SolanaSlot[] {
    return this.slots.filter((slot) => slot.closed);
  }

  view(id: string): SolanaPositionView | undefined {
    return this.views.get(id);
  }

  get busy(): boolean {
    return this.running;
  }

  slot(id: string): SolanaSlot | undefined {
    return this.slots.find((slot) => slot.id === id);
  }

  /** Forgets all positions (the Solana wallet was removed). */
  clear(): void {
    this.slots = [];
    this.views.clear();
    this.hooks.storage.remove(STORAGE_KEY);
  }

  private event(slot: SolanaSlot, kind: SolanaEvent['kind'], text: string, signature?: string): void {
    slot.history.unshift({ at: this.now(), kind, text, signature });
    if (slot.history.length > HISTORY_MAX) slot.history.length = HISTORY_MAX;
    this.hooks.log(kind === 'error' ? 'warnung' : 'info', `Solana ${slot.symbol0}/${slot.symbol1}: ${text}`);
  }

  private signer() {
    const signer = this.hooks.signer();
    if (!signer) throw new SolanaPositionError('Keine Solana-Wallet eingerichtet.');
    return signer;
  }

  // ---- reading ----

  async readPool(address: string): Promise<{ pool: clmm.ClmmPool; config: clmm.ClmmAmmConfig; programs: [string, string] }> {
    const [account] = await this.hooks.rpc.accounts([address]);
    if (!account || account.owner !== clmm.RAYDIUM_CLMM_PROGRAM) throw new SolanaPositionError('Das ist kein Pool von Raydium CLMM.');
    const pool = clmm.parsePool(address, account.data);
    const [config, mint0, mint1] = await this.hooks.rpc.accounts([pool.ammConfig, pool.mint0, pool.mint1]);
    if (!config || !mint0 || !mint1) throw new SolanaPositionError('Konten des Pools fehlen.');
    return { pool, config: clmm.parseAmmConfig(config.data), programs: [mint0.owner, mint1.owner] };
  }

  /** Reads all open positions (pool, position, fees, value) for the screen. */
  async refresh(): Promise<void> {
    const slots = this.list();
    if (!slots.length) return;
    const pools = [...new Set(slots.map((slot) => slot.pool))];
    const positionAddresses = slots.map((slot) => (slot.nftMint ? clmm.positionAddress(slot.nftMint) : undefined));
    const accounts = await this.hooks.rpc.accounts([...pools, ...positionAddresses.filter((entry): entry is string => !!entry)]);
    const poolMap = new Map<string, clmm.ClmmPool>();
    pools.forEach((address, i) => {
      if (accounts[i]) poolMap.set(address, clmm.parsePool(address, accounts[i]!.data));
    });
    let next = pools.length;
    const positions = new Map<string, clmm.ClmmPosition>();
    slots.forEach((slot, i) => {
      const address = positionAddresses[i];
      if (!address) return;
      const account = accounts[next++];
      if (account) positions.set(slot.id, clmm.parsePosition(address, account.data));
    });
    // tick arrays of each range for the fees
    const arrayAddresses = new Set<string>();
    for (const [id, position] of positions) {
      const pool = poolMap.get(this.slot(id)!.pool);
      if (!pool) continue;
      arrayAddresses.add(clmm.tickArrayAddress(pool.address, clmm.tickArrayStartIndex(position.tickLower, pool.tickSpacing)));
      arrayAddresses.add(clmm.tickArrayAddress(pool.address, clmm.tickArrayStartIndex(position.tickUpper, pool.tickSpacing)));
    }
    const arrayList = [...arrayAddresses];
    const arrays = new Map<string, RawAccount | undefined>();
    const arrayAccounts = await this.hooks.rpc.accounts(arrayList);
    arrayList.forEach((address, i) => arrays.set(address, arrayAccounts[i]));
    let prices = new Map<string, SolanaTokenInfo>();
    try {
      prices = await this.hooks.prices([...new Set(slots.flatMap((slot) => [slot.mint0, slot.mint1]))]);
    } catch {
      // values without prices
    }
    for (const slot of slots) {
      const pool = poolMap.get(slot.pool);
      const position = positions.get(slot.id);
      this.views.set(slot.id, this.makeView(slot, pool, position, arrays, prices));
    }
  }

  private makeView(
    slot: SolanaSlot,
    pool: clmm.ClmmPool | undefined,
    position: clmm.ClmmPosition | undefined,
    arrays: Map<string, RawAccount | undefined>,
    prices: Map<string, SolanaTokenInfo>,
  ): SolanaPositionView {
    const view: SolanaPositionView = { slot, pool, position, amount0: 0n, amount1: 0n, fees0: 0n, fees1: 0n };
    if (!pool) {
      view.error = 'Pool nicht lesbar.';
      return view;
    }
    view.price = clmm.priceOf(pool.sqrtPriceX64, pool.decimals0, pool.decimals1);
    if (position) {
      view.priceLower = clmm.priceOf(clmm.sqrtPriceAtTick(position.tickLower), pool.decimals0, pool.decimals1);
      view.priceUpper = clmm.priceOf(clmm.sqrtPriceAtTick(position.tickUpper), pool.decimals0, pool.decimals1);
      view.inRange = !outOfRange(pool, position.tickLower, position.tickUpper);
      [view.amount0, view.amount1] = clmm.amountsForLiquidity(pool.tickCurrent, pool.sqrtPriceX64, position.tickLower, position.tickUpper, position.liquidity, false);
      const lower = arrays.get(clmm.tickArrayAddress(pool.address, clmm.tickArrayStartIndex(position.tickLower, pool.tickSpacing)));
      const upper = arrays.get(clmm.tickArrayAddress(pool.address, clmm.tickArrayStartIndex(position.tickUpper, pool.tickSpacing)));
      if (lower && upper) {
        const pending = clmm.pendingEarnings(
          pool,
          position,
          clmm.tickIn(clmm.parseTickArray(lower.data), position.tickLower, pool.tickSpacing),
          clmm.tickIn(clmm.parseTickArray(upper.data), position.tickUpper, pool.tickSpacing),
        );
        view.fees0 = pending.fees0;
        view.fees1 = pending.fees1;
      }
    } else if (slot.nftMint && !slot.run) {
      view.error = 'Position nicht gefunden (geschlossen oder verschoben?).';
    }
    const usd = (mint: string, amount: bigint, decimals: number) => {
      const price = prices.get(mint)?.usdPrice;
      return price === undefined ? undefined : (Number(amount) / 10 ** decimals) * price;
    };
    const parts = [usd(slot.mint0, view.amount0, slot.decimals0), usd(slot.mint1, view.amount1, slot.decimals1)];
    if (parts.every((part) => part !== undefined)) view.valueUsd = parts[0]! + parts[1]!;
    const fees = [usd(slot.mint0, view.fees0, slot.decimals0), usd(slot.mint1, view.fees1, slot.decimals1)];
    if (fees.every((part) => part !== undefined)) view.feesUsd = fees[0]! + fees[1]!;
    return view;
  }

  // ---- adding positions and asking for runs ----

  /** A new slot for a pool; `create` then opens the position from the given amounts. */
  async create(request: {
    pool: string;
    amount0: bigint;
    amount1: bigint;
    rangePercent: number;
    mode: 'auto' | 'watch';
    compoundHours?: number;
    slippageBps?: number;
    symbols: [string, string];
  }): Promise<SolanaSlot> {
    const { pool, programs } = await this.readPool(request.pool);
    if (!clmm.poolAllows(pool, 'open')) throw new SolanaPositionError('Der Pool nimmt gerade keine neuen Positionen an.');
    if (request.amount0 <= 0n && request.amount1 <= 0n) throw new SolanaPositionError('Bitte einen Betrag angeben.');
    if (!(request.rangePercent > 0 && request.rangePercent <= 50)) throw new SolanaPositionError('Die Range muss zwischen 0 und 50 % liegen.');
    const slot: SolanaSlot = {
      id: `sol-raydium-${request.pool}-${this.now().toString(36)}`,
      dex: 'raydium-clmm',
      pool: request.pool,
      nftProgram: TOKEN_2022_PROGRAM,
      mint0: pool.mint0,
      mint1: pool.mint1,
      symbol0: request.symbols[0],
      symbol1: request.symbols[1],
      decimals0: pool.decimals0,
      decimals1: pool.decimals1,
      program0: programs[0],
      program1: programs[1],
      mode: request.mode,
      rangePercent: request.rangePercent,
      compoundHours: request.compoundHours ?? 0,
      slippageBps: request.slippageBps ?? 50,
      leftover0: '0',
      leftover1: '0',
      createdAt: this.now(),
      history: [],
      spentLamports: '0',
    };
    slot.run = this.newRun('create', request.amount0, request.amount1);
    this.slots.push(slot);
    this.save();
    return slot;
  }

  /** Adds a position the wallet already holds (opened on raydium.io), found by its NFT mint or position account. */
  async adopt(reference: string, symbols?: [string, string]): Promise<SolanaSlot> {
    const signer = this.signer();
    let positionAddress = reference.trim();
    let [account] = await this.hooks.rpc.accounts([positionAddress]);
    if (!account || account.owner !== clmm.RAYDIUM_CLMM_PROGRAM) {
      positionAddress = clmm.positionAddress(reference.trim());
      [account] = await this.hooks.rpc.accounts([positionAddress]);
    }
    if (!account || account.owner !== clmm.RAYDIUM_CLMM_PROGRAM) throw new SolanaPositionError('Keine Raydium-CLMM-Position zu dieser Adresse gefunden.');
    const position = clmm.parsePosition(positionAddress, account.data);
    if (this.list().some((slot) => slot.nftMint === position.nftMint)) throw new SolanaPositionError('Diese Position ist schon in der App.');
    const [mintAccount] = await this.hooks.rpc.accounts([position.nftMint]);
    const nftProgram = mintAccount?.owner === TOKEN_PROGRAM ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
    const [nft] = await this.hooks.rpc.accounts([associatedTokenAddress(signer.address, position.nftMint, nftProgram)]);
    const held = nft ? parseTokenAccount(nft.data) : undefined;
    if (!held || held.amount !== 1n || held.owner !== signer.address) throw new SolanaPositionError('Die Position gehört nicht dieser Wallet.');
    const { pool, programs } = await this.readPool(position.pool);
    let names = symbols;
    if (!names) {
      const infos = await this.hooks.prices([pool.mint0, pool.mint1]).catch(() => new Map<string, SolanaTokenInfo>());
      names = [infos.get(pool.mint0)?.symbol ?? pool.mint0.slice(0, 4), infos.get(pool.mint1)?.symbol ?? pool.mint1.slice(0, 4)];
    }
    const width = clmm.priceOf(clmm.sqrtPriceAtTick(position.tickUpper), 0, 0) / clmm.priceOf(clmm.sqrtPriceAtTick(position.tickLower), 0, 0);
    const slot: SolanaSlot = {
      id: `sol-raydium-${position.nftMint}`,
      dex: 'raydium-clmm',
      pool: pool.address,
      nftMint: position.nftMint,
      nftProgram,
      mint0: pool.mint0,
      mint1: pool.mint1,
      symbol0: names[0],
      symbol1: names[1],
      decimals0: pool.decimals0,
      decimals1: pool.decimals1,
      program0: programs[0],
      program1: programs[1],
      mode: 'watch',
      rangePercent: Math.max(0.1, Math.round(((Math.sqrt(width) - 1) * 100) * 10) / 10),
      compoundHours: 0,
      slippageBps: 50,
      leftover0: '0',
      leftover1: '0',
      createdAt: this.now(),
      history: [],
      spentLamports: '0',
    };
    this.event(slot, 'note', 'Position hinzugefügt (Modus Beobachten).');
    this.slots.push(slot);
    this.save();
    return slot;
  }

  update(id: string, change: Partial<Pick<SolanaSlot, 'mode' | 'rangePercent' | 'compoundHours' | 'slippageBps'>>): void {
    const slot = this.slot(id);
    if (!slot) return;
    Object.assign(slot, change);
    if (change.mode) slot.outNoted = false;
    this.save();
  }

  /** Removes a position from the app (it stays in the wallet). Not while a run is open. */
  remove(id: string): void {
    const slot = this.slot(id);
    if (slot?.run && !slot.closed) throw new SolanaPositionError('Erst den laufenden Auftrag beenden oder abbrechen.');
    this.slots = this.slots.filter((entry) => entry.id !== id);
    this.views.delete(id);
    this.save();
  }

  private newRun(kind: SolanaRunKind, budget0: bigint, budget1: bigint, shareBps?: number): SolanaRun {
    return { kind, step: STEPS[kind][0], budget0: String(budget0), budget1: String(budget1), shareBps, startedAt: this.now(), failures: 0, out0: '0', out1: '0' };
  }

  /** Asks for a run (by the user); it starts at the next check (`run`). */
  request(id: string, kind: Exclude<SolanaRunKind, 'create'>, options: { amount0?: bigint; amount1?: bigint; shareBps?: number } = {}): void {
    const slot = this.slot(id);
    if (!slot || slot.closed) throw new SolanaPositionError('Position nicht gefunden.');
    if (slot.run) throw new SolanaPositionError(`Es läuft schon: ${RUN_NAMES[slot.run.kind]}.`);
    if (!slot.nftMint) throw new SolanaPositionError('Die Position ist nicht angelegt.');
    if (kind === 'decrease' && !(options.shareBps && options.shareBps > 0 && options.shareBps <= 10_000)) throw new SolanaPositionError('Anteil fehlt.');
    if (kind === 'increase' && !(options.amount0 || options.amount1)) throw new SolanaPositionError('Bitte einen Betrag angeben.');
    const budget0 = kind === 'increase' ? (options.amount0 ?? 0n) : kind === 'rebalance' || kind === 'compound' ? big(slot.leftover0) : 0n;
    const budget1 = kind === 'increase' ? (options.amount1 ?? 0n) : kind === 'rebalance' || kind === 'compound' ? big(slot.leftover1) : 0n;
    if (kind === 'rebalance' || kind === 'compound') {
      slot.leftover0 = '0';
      slot.leftover1 = '0';
    }
    slot.run = this.newRun(kind, budget0, budget1, options.shareBps);
    this.save();
  }

  /** Stops a run that waits (not while a transaction is pending). Tokens of the run stay in the wallet. */
  cancel(id: string): void {
    const slot = this.slot(id);
    const run = slot?.run;
    if (!slot || !run) return;
    if (run.pending) throw new SolanaPositionError('Eine Transaktion ist unterwegs; bitte kurz warten.');
    this.keepLeftovers(slot, run);
    this.event(slot, 'note', `${RUN_NAMES[run.kind]} abgebrochen; die Token liegen im Wallet.`);
    slot.run = undefined;
    if (!slot.nftMint) slot.closed = true;
    this.save();
  }

  private keepLeftovers(slot: SolanaSlot, run: SolanaRun): void {
    // a create's or increase's own money and payouts are the user's; a rebalance's or compound's tokens stay with the position
    if (run.kind === 'rebalance' || run.kind === 'compound') {
      slot.leftover0 = String(big(slot.leftover0) + big(run.budget0));
      slot.leftover1 = String(big(slot.leftover1) + big(run.budget1));
    }
  }

  // ---- the bot ----

  /** Runs one job at a time: the bot's pass and what the user asked for never send at the same moment. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Creates a position and runs it at once (the user waits for it; errors are thrown). */
  open(request: Parameters<SolanaPositions['create']>[0], onStatus: (text: string) => void): Promise<SolanaSlot> {
    return this.exclusive(async () => {
      const slot = await this.create(request);
      await this.continueRun(slot, onStatus);
      return slot;
    });
  }

  /** Asks for a run and runs it at once (the user waits for it; errors are thrown). */
  perform(
    id: string,
    kind: Exclude<SolanaRunKind, 'create'>,
    options: Parameters<SolanaPositions['request']>[2],
    onStatus: (text: string) => void,
  ): Promise<void> {
    return this.exclusive(async () => {
      this.request(id, kind, options);
      await this.continueRun(this.slot(id)!, onStatus);
      await this.refresh().catch(() => undefined);
    });
  }

  /** Goes on with a run that stopped after errors ("Jetzt weiter"). */
  resume(id: string, onStatus: (text: string) => void): Promise<void> {
    return this.exclusive(async () => {
      this.retry(id);
      const slot = this.slot(id);
      if (slot?.run) await this.continueRun(slot, onStatus);
      await this.refresh().catch(() => undefined);
    });
  }

  /** One pass: continues runs and checks every position. Seconds until it wants to look again (undefined: idle). */
  async run(): Promise<number | undefined> {
    if (!this.hooks.signer() || !this.list().length) return undefined;
    if (this.running) return 5;
    return this.exclusive(() => this.pass());
  }

  private async pass(): Promise<number | undefined> {
    this.running = true;
    let soonest: number | undefined;
    const want = (seconds: number) => {
      soonest = soonest === undefined ? seconds : Math.min(soonest, seconds);
    };
    try {
      await this.refresh().catch((error: unknown) => this.hooks.log('warnung', `Solana-Positionen nicht lesbar: ${(error as Error).message}`));
      for (const slot of this.list()) {
        try {
          await this.check(slot, want);
        } catch (error) {
          this.hooks.log('warnung', `Solana ${slot.symbol0}/${slot.symbol1}: ${(error as Error).message}`);
        }
      }
    } finally {
      this.running = false;
      this.save();
    }
    return soonest;
  }

  private async check(slot: SolanaSlot, want: (seconds: number) => void): Promise<void> {
    const now = this.now();
    if (slot.run) {
      const run = slot.run;
      if (run.retryAt && now < run.retryAt) {
        want(Math.ceil((run.retryAt - now) / 1000));
        return;
      }
      if (run.failures >= MAX_FAILURES) return;
      await this.continueRun(slot);
      if (slot.run) want(slot.run.retryAt ? Math.ceil((slot.run.retryAt - this.now()) / 1000) : 5);
      return;
    }
    const view = this.views.get(slot.id);
    if (!view?.pool || !view.position) return;
    if (!view.inRange) {
      if (slot.outSince === undefined) {
        slot.outSince = now;
        want(OUT_OF_RANGE_MS / 1000);
        return;
      }
      if (now - slot.outSince < OUT_OF_RANGE_MS) {
        want(Math.ceil((OUT_OF_RANGE_MS - (now - slot.outSince)) / 1000));
        return;
      }
      if (slot.mode === 'auto') {
        this.event(slot, 'note', 'Preis außerhalb der Range: Rebalance beginnt.');
        this.request(slot.id, 'rebalance');
        await this.continueRun(slot);
        if (slot.run) want(5);
      } else if (!slot.outNoted) {
        slot.outNoted = true;
        this.hooks.notify('Solana-Position außerhalb der Range', `${slot.symbol0}/${slot.symbol1}: Modus Beobachten, die App tut nichts.`);
      }
      return;
    }
    slot.outSince = undefined;
    slot.outNoted = false;
    if (slot.compoundHours > 0 && slot.mode === 'auto') {
      const due = (slot.lastCompoundAt ?? slot.createdAt) + slot.compoundHours * 3_600_000;
      if (now >= due && (view.feesUsd ?? 0) >= 1) {
        slot.lastCompoundAt = now;
        this.request(slot.id, 'compound');
        await this.continueRun(slot);
        if (slot.run) want(5);
      }
    }
  }

  /** Runs the steps of the open run until it is done or one fails (then it waits). */
  async continueRun(slot: SolanaSlot, onStatus?: (text: string) => void): Promise<void> {
    let quick = 0;
    for (let guard = 0; slot.run && guard < 10; guard++) {
      const run = slot.run;
      try {
        if (run.pending) {
          const settled = await this.settlePending(slot, run);
          if (!settled) {
            run.retryAt = this.now() + 10_000;
            this.save();
            return;
          }
          continue;
        }
        onStatus?.(`${RUN_NAMES[run.kind]}: ${STEP_NAMES[run.step]} …`);
        await this.runStep(slot, run, onStatus);
        run.failures = 0;
        run.error = undefined;
        run.retryAt = undefined;
      } catch (error) {
        // nothing open on the chain: most often someone traded between reading the pool and the transaction (the
        // simulation or the program refuses the amounts); the step is built again from the new state right away
        if (!run.pending && quick < QUICK_RETRIES) {
          quick++;
          this.hooks.log('info', `${slot.symbol0}/${slot.symbol1}: ${STEP_NAMES[run.step]} neu berechnet (${(error as Error).message})`);
          await sleep(QUICK_RETRY_MS);
          continue;
        }
        run.failures++;
        run.error = (error as Error).message;
        const pause = FAILURE_PAUSES_MS[Math.min(run.failures - 1, FAILURE_PAUSES_MS.length - 1)];
        run.retryAt = this.now() + pause;
        this.event(slot, 'error', `${STEP_NAMES[run.step]} gescheitert: ${run.error}`);
        if (run.failures >= MAX_FAILURES) {
          this.hooks.notify('Solana-Position braucht dich', `${slot.symbol0}/${slot.symbol1}: ${RUN_NAMES[run.kind]} hält nach ${MAX_FAILURES} Fehlern an.`);
        }
        this.save();
        if (onStatus) throw error;
        return;
      }
      this.save();
    }
  }

  /** Clears the stopped run's failures so the next check tries again ("Jetzt weiter"). */
  retry(id: string): void {
    const run = this.slot(id)?.run;
    if (!run) return;
    run.failures = 0;
    run.retryAt = undefined;
    this.save();
  }

  private async settlePending(slot: SolanaSlot, run: SolanaRun): Promise<boolean> {
    const pending = run.pending!;
    const status = await this.hooks.rpc.status(pending.signature);
    if (status?.err) {
      run.pending = undefined;
      throw new SolanaPositionError(`Transaktion gescheitert (${JSON.stringify(status.err)}).`);
    }
    if (status?.confirmed) {
      this.apply(slot, run, pending);
      return true;
    }
    const height = await this.hooks.rpc.blockHeight();
    if (height > pending.lastValidBlockHeight) {
      const last = await this.hooks.rpc.status(pending.signature);
      if (last?.confirmed && !last.err) {
        this.apply(slot, run, pending);
        return true;
      }
      // expired: it never ran, the step is built again
      run.pending = undefined;
      return true;
    }
    return false;
  }

  /** Books a confirmed transaction: budgets, the position's NFT, the next step. */
  private apply(slot: SolanaSlot, run: SolanaRun, pending: PendingTx): void {
    run.pending = undefined;
    const change0 = big(pending.change0);
    const change1 = big(pending.change1);
    run.budget0 = String(big(run.budget0) + change0);
    run.budget1 = String(big(run.budget1) + change1);
    if (big(run.budget0) < 0n) run.budget0 = '0';
    if (big(run.budget1) < 0n) run.budget1 = '0';
    slot.spentLamports = String(big(slot.spentLamports) + (big(pending.lamports) < 0n ? -big(pending.lamports) : 0n));
    const tokens = (a: bigint, b: bigint) => `${formatRaw(a, slot.decimals0)} ${slot.symbol0} + ${formatRaw(b, slot.decimals1)} ${slot.symbol1}`;
    switch (pending.step) {
      case 'exit':
        run.out0 = String(big(run.out0) + change0);
        run.out1 = String(big(run.out1) + change1);
        slot.nftMint = undefined;
        this.event(slot, run.kind === 'exit' ? 'exit' : run.kind, `Position aufgelöst: ${tokens(change0, change1)}`, pending.signature);
        break;
      case 'collect':
      case 'decrease':
        run.out0 = String(big(run.out0) + change0);
        run.out1 = String(big(run.out1) + change1);
        this.event(slot, run.kind, `${pending.step === 'collect' ? 'Gebühren abgeholt' : 'Abgezogen'}: ${tokens(change0, change1)}`, pending.signature);
        break;
      case 'swap':
        this.event(slot, run.kind, `Getauscht im Pool: ${tokens(change0, change1)}`, pending.signature);
        break;
      case 'open':
        slot.nftMint = pending.newMint;
        slot.nftProgram = TOKEN_2022_PROGRAM;
        slot.outSince = undefined;
        this.event(slot, run.kind, `Neue Position: ${tokens(-change0, -change1)}`, pending.signature);
        break;
      case 'increase':
        this.event(slot, run.kind, `Eingezahlt: ${tokens(-change0, -change1)}`, pending.signature);
        break;
      case 'unwrap':
        break;
    }
    this.advance(slot, run);
  }

  private advance(slot: SolanaSlot, run: SolanaRun): void {
    const steps = stepsOf(slot, run.kind);
    const next = steps[steps.indexOf(run.step) + 1];
    if (next) {
      run.step = next;
      return;
    }
    // done
    if (run.kind === 'exit') {
      slot.closed = true;
    } else {
      slot.leftover0 = String(big(slot.leftover0) + big(run.budget0));
      slot.leftover1 = String(big(slot.leftover1) + big(run.budget1));
    }
    if (run.kind === 'create' || run.kind === 'increase') {
      // the user's own money: what did not fit stays in the wallet as the user's, not the position's
      slot.leftover0 = '0';
      slot.leftover1 = '0';
    }
    slot.run = undefined;
    if (run.kind === 'rebalance') this.hooks.notify('Solana-Position rebalanced', `${slot.symbol0}/${slot.symbol1}: neue Range um den Preis.`);
  }

  // ---- steps ----

  private async runStep(slot: SolanaSlot, run: SolanaRun, onStatus?: (text: string) => void): Promise<void> {
    const signer = this.signer();
    const owner = signer.address;
    const { pool, config } = await this.readPool(slot.pool);
    const tokens: clmm.PoolTokens = { pool, program0: slot.program0, program1: slot.program1 };
    const [account0, account1] = clmm.walletTokenAccounts(owner, tokens);
    const instructions: Instruction[] = [];
    const extra: SolanaKeypair[] = [];
    let spend0 = 0n;
    let spend1 = 0n;
    let extraLamports = 0n;
    let newMint: string | undefined;
    let wrapped0 = 0n;
    let wrapped1 = 0n;

    const ref = async (): Promise<clmm.PositionRef> => {
      if (!slot.nftMint) throw new SolanaPositionError('Die Position fehlt.');
      const address = clmm.positionAddress(slot.nftMint);
      const [account] = await this.hooks.rpc.accounts([address]);
      if (!account) throw new SolanaPositionError('Die Position gibt es nicht mehr.');
      return { position: clmm.parsePosition(address, account.data), nftProgram: slot.nftProgram };
    };
    const rewardAccounts = () =>
      clmm.activeRewards(pool).map(({ info }) => {
        const account = associatedTokenAddress(owner, info.mint, TOKEN_PROGRAM);
        instructions.push(createAssociatedTokenAccountIdempotent(owner, owner, info.mint, TOKEN_PROGRAM));
        return { vault: info.vault, account, mint: info.mint };
      });
    const ensureAccounts = () => {
      instructions.push(
        createAssociatedTokenAccountIdempotent(owner, owner, pool.mint0, slot.program0),
        createAssociatedTokenAccountIdempotent(owner, owner, pool.mint1, slot.program1),
      );
    };
    // native SOL of the budget goes into the wrapped SOL account before the program can take it
    const wrap = async (side: 0 | 1, needed: bigint) => {
      const mint = side === 0 ? pool.mint0 : pool.mint1;
      const account = side === 0 ? account0 : account1;
      if (mint !== WSOL_MINT || needed <= 0n) return;
      const [existing] = await this.hooks.rpc.accounts([account]);
      const held = existing ? (parseTokenAccount(existing.data)?.amount ?? 0n) : 0n;
      if (held >= needed) return;
      instructions.push(transferSol(owner, account, needed - held), syncNative(account));
      if (side === 0) wrapped0 = needed - held;
      else wrapped1 = needed - held;
    };

    switch (run.step) {
      case 'exit':
      case 'decrease':
      case 'collect': {
        const position = await ref();
        if (!clmm.poolAllows(pool, 'decrease') && run.step !== 'collect') throw new SolanaPositionError('Der Pool erlaubt gerade kein Abziehen.');
        ensureAccounts();
        let liquidity = 0n;
        if (run.step === 'exit') liquidity = position.position.liquidity;
        if (run.step === 'decrease') liquidity = (position.position.liquidity * BigInt(run.shareBps ?? 0)) / 10_000n;
        const [out0, out1] = clmm.amountsForLiquidity(pool.tickCurrent, pool.sqrtPriceX64, position.position.tickLower, position.position.tickUpper, liquidity, false);
        const rewards = rewardAccounts();
        instructions.push(
          clmm.decreaseLiquidityInstruction({
            owner,
            tokens,
            ref: position,
            liquidity,
            amount0Min: withSlippage(out0, slot.slippageBps),
            amount1Min: withSlippage(out1, slot.slippageBps),
            rewards,
          }),
        );
        if (run.step === 'exit') instructions.push(clmm.closePositionInstruction(owner, position));
        break;
      }
      case 'swap': {
        const budget0 = big(run.budget0);
        const budget1 = big(run.budget1);
        const fresh = run.kind === 'create' || run.kind === 'rebalance';
        let range: (state: clmm.ClmmPool) => { tickLower: number; tickUpper: number };
        if (fresh) range = (state) => rangeAround(state, slot.rangePercent);
        else {
          const position = (await ref()).position;
          range = () => ({ tickLower: position.tickLower, tickUpper: position.tickUpper });
        }
        // the tick arrays on both sides of the price: the swap goes through those of its direction (as many as the
        // instruction gets), the plan simulates exactly that
        const down = clmm.swapTickArrayStarts(pool, true, SWAP_ARRAYS).map((start) => clmm.tickArrayAddress(pool.address, start));
        const up = clmm.swapTickArrayStarts(pool, false, SWAP_ARRAYS).map((start) => clmm.tickArrayAddress(pool.address, start));
        const addresses = [...new Set([...down, ...up])];
        const extension = clmm.bitmapExtensionAddress(pool.address);
        const found = await this.hooks.rpc.accounts([...addresses, extension]);
        const arrays = new Map<string, clmm.ClmmTickArray>();
        addresses.forEach((address, i) => {
          const account = found[i];
          if (account) arrays.set(address, clmm.parseTickArray(account.data));
        });
        const plan = planSwap({ pool, arrays: [...arrays.values()], feeRate: config.tradeFeeRate, budget0, budget1, range });
        if (fresh) {
          const chosen = plan ?? range(pool);
          run.tickLower = chosen.tickLower;
          run.tickUpper = chosen.tickUpper;
        }
        if (!plan) {
          this.advance(slot, run);
          return;
        }
        if (!clmm.poolAllows(pool, 'swap')) throw new SolanaPositionError('Der Pool erlaubt gerade keine Tausche.');
        const path = (plan.zeroForOne ? down : up).filter((address) => arrays.has(address));
        if (!path.length) throw new SolanaPositionError('Keine Tick-Arrays für den Tausch gefunden.');
        ensureAccounts();
        await wrap(plan.zeroForOne ? 0 : 1, plan.amountIn);
        instructions.push(
          clmm.swapInstruction({
            owner,
            tokens,
            config: pool.ammConfig,
            zeroForOne: plan.zeroForOne,
            amount: plan.amountIn,
            minimumOut: withSlippage(plan.expectedOut, slot.slippageBps),
            tickArrays: path,
            bitmapExtension: found[addresses.length] ? extension : undefined,
          }),
        );
        if (plan.zeroForOne) spend0 = plan.amountIn;
        else spend1 = plan.amountIn;
        break;
      }
      case 'open':
      case 'increase': {
        const budget0 = big(run.budget0);
        const budget1 = big(run.budget1);
        let tickLower: number;
        let tickUpper: number;
        let position: clmm.PositionRef | undefined;
        if (run.step === 'open') {
          if (run.tickLower === undefined || run.tickUpper === undefined || outOfRange(pool, run.tickLower, run.tickUpper)) {
            // the price moved on since the swap: a new range around it (the budget may then need another swap)
            const range = rangeAround(pool, slot.rangePercent);
            run.tickLower = range.tickLower;
            run.tickUpper = range.tickUpper;
          }
          tickLower = run.tickLower;
          tickUpper = run.tickUpper;
        } else {
          position = await ref();
          tickLower = position.position.tickLower;
          tickUpper = position.position.tickUpper;
        }
        // a price move before the transaction runs changes the ratio the program asks for, the more the narrower
        // the range: the band it may move scales with the width (about 0.1 % of the value stays out); a larger move
        // fails the simulation and the step is built again
        const width = (tickUpper - tickLower) / 10_000;
        const bandPpm = Math.max(5, Math.min(1_000, Math.round(width * 500)));
        const liquidity = liquidityWithinBand(pool, tickLower, tickUpper, budget0, budget1, bandPpm);
        if (liquidity <= 0n) throw new SolanaPositionError('Zu wenig Token für eine Einzahlung.');
        ensureAccounts();
        await wrap(0, budget0);
        await wrap(1, budget1);
        if (run.step === 'open') {
          const nft = newSolanaKeypair();
          extra.push(nft);
          newMint = nft.address;
          const arrays = [clmm.tickArrayStartIndex(tickLower, pool.tickSpacing), clmm.tickArrayStartIndex(tickUpper, pool.tickSpacing)];
          const unique = [...new Set(arrays)].map((start) => clmm.tickArrayAddress(pool.address, start));
          const existing = await this.hooks.rpc.accounts(unique);
          extraLamports += POSITION_RENT + BigInt(existing.filter((account) => !account).length) * TICK_ARRAY_RENT;
          instructions.push(
            clmm.openPositionInstruction({ owner, nftMint: nft.address, tokens, tickLower, tickUpper, liquidity, amount0Max: budget0, amount1Max: budget1 }),
          );
        } else {
          instructions.push(clmm.increaseLiquidityInstruction({ owner, tokens, ref: position!, liquidity, amount0Max: budget0, amount1Max: budget1 }));
        }
        spend0 = budget0;
        spend1 = budget1;
        break;
      }
      case 'unwrap': {
        const account = pool.mint0 === WSOL_MINT ? account0 : account1;
        const [existing] = await this.hooks.rpc.accounts([account]);
        if (!existing) {
          this.advance(slot, run);
          return;
        }
        instructions.push(closeTokenAccount(account, owner, owner));
        break;
      }
    }
    await this.sendStep(slot, run, instructions, extra, { account0, account1, spend0, spend1, extraLamports, newMint, wrapped0, wrapped1 }, onStatus);
  }

  private async sendStep(
    slot: SolanaSlot,
    run: SolanaRun,
    body: Instruction[],
    extra: SolanaKeypair[],
    info: {
      account0: string;
      account1: string;
      spend0: bigint;
      spend1: bigint;
      extraLamports: bigint;
      newMint?: string;
      wrapped0: bigint;
      wrapped1: bigint;
    },
    onStatus?: (text: string) => void,
  ): Promise<void> {
    const signer = this.signer();
    const owner = signer.address;
    const instructions = [setComputeUnitLimit(UNITS), setComputeUnitPrice(UNIT_PRICE), ...body];
    const { blockhash, lastValidBlockHeight } = await this.hooks.rpc.latestBlockhash();
    const messageBytes = compileLegacyMessage(owner, instructions, blockhash);
    const message = parseMessage(messageBytes);
    const wsol0 = slot.mint0 === WSOL_MINT;
    const wsol1 = slot.mint1 === WSOL_MINT;
    try {
      checkMessage(message, owner, PROGRAMS, extra.map((pair) => pair.address));
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaPositionError(error.message);
      throw error;
    }
    const watched = [owner, info.account0, info.account1];
    const before = await this.hooks.rpc.accounts(watched);
    const simulation = await this.hooks.rpc.simulate(unsignedTransaction(messageBytes), watched);
    if (simulation.err) throw new SolanaPositionError(`Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
    const fee = messageFee(message);
    const spends = [
      { mint: wsol0 ? undefined : slot.mint0, amount: info.spend0 },
      { mint: wsol1 ? undefined : slot.mint1, amount: info.spend1 },
    ];
    // wrapped SOL counts as SOL; both entries of SOL add up
    const solSpend = (wsol0 ? info.spend0 : 0n) + (wsol1 ? info.spend1 : 0n);
    const spendList = spends.filter((entry) => entry.mint !== undefined);
    if (solSpend > 0n) spendList.push({ mint: undefined, amount: solSpend });
    let result: ReturnType<typeof checkSimulation>;
    try {
      result = checkSimulation(watched, before, simulation.accounts, {
        owner,
        programs: PROGRAMS,
        spend: spendList,
        maxSolCost: fee + info.extraLamports + 2n * rentExempt(170),
        networkFee: fee,
      });
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaPositionError(error.message);
      throw error;
    }
    // what the step did to the position's tokens; wrapped SOL by its token amount, less what this transaction
    // wrapped from the wallet's SOL (that was the position's already); closing it (unwrap) moves nothing
    const wrappedAmount = (i: number) => {
      const account = simulation.accounts[i];
      return account ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
    };
    const beforeAmount = (i: number) => (before[i] ? (parseTokenAccount(before[i]!.data)?.amount ?? 0n) : 0n);
    const solSide = (i: number, wrapped: bigint) => (run.step === 'unwrap' ? 0n : wrappedAmount(i) - beforeAmount(i) - wrapped);
    const change0 = wsol0 ? solSide(1, info.wrapped0) : (result.tokenChanges.get(slot.mint0) ?? 0n);
    const change1 = wsol1 ? solSide(2, info.wrapped1) : (result.tokenChanges.get(slot.mint1) ?? 0n);
    // sign: the app's own extra keys first, then the wallet
    const transaction = parseTransaction(unsignedTransaction(messageBytes));
    const order = message.staticKeys.slice(0, message.numRequiredSignatures);
    for (const pair of extra) transaction.signatures[order.indexOf(pair.address)] = signBytes(pair, messageBytes);
    const signed = signer.sign(transaction);
    run.pending = {
      signature: transactionId(signed),
      lastValidBlockHeight,
      step: run.step,
      change0: String(change0),
      change1: String(change1),
      lamports: String(result.solChange),
      newMint: info.newMint,
    };
    this.save();
    try {
      await sendAndConfirm(this.hooks.rpc, signed, lastValidBlockHeight, onStatus);
    } catch (error) {
      if (error instanceof SolanaSendError) {
        run.pending = undefined;
        this.save();
      }
      throw error;
    }
    this.apply(slot, run, run.pending);
  }
}

export { shortSig };

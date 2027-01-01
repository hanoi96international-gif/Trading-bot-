// Zap out: what an exit, decrease or claim of a position paid out to the wallet, swapped into the token the user
// chose, over the best way of all DEXes and aggregators (the trader). The jobs are kept in the storage until they are
// done, so an app closed in between finishes them at its next start.
import { formatAmount } from './wallet-home.ts';
import { formatUnits, getAddress } from 'ethers';
import { isNoAnswer } from '../chain.ts';
import { isSilentService, silentCause } from '../no-connection.ts';
import { dollarText, percentText } from '../bots.ts';
import type { PositionPayout } from './engine.ts';
import type { KeyValueStorage } from './platform.ts';
import type { Progress, SwapPlan, SwapRequest, SwapStep, SwapWatch, TokenRef } from './trader.ts';
import type { TxWatch } from './tx.ts';

const KEY = 'zapQueue';
/** A token that failed so often stays in the wallet (the user is told). */
export const ZAP_MAX_TRIES = 3;
/** A token worth less than this many times the gas of its swap stays in the wallet. */
const GAS_FACTOR = 2;
/** The best way may bring at most this much less than the value paid in (percent, by the wallet's prices). */
export const ZAP_MAX_LOSS_PERCENT = 3;
/** Slippage of the swaps (percent). */
const ZAP_SLIPPAGE = 1;
/** A swap without a block for this long is left alone: whether it still comes is not known. */
const UNCLEAR_MS = 30 * 60_000;
/** A job older than this is dropped (the wallet changed a lot since). */
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export interface ZapToken {
  address: string;
  symbol: string;
  decimals: number;
  /** Raw amount paid out (decimal string); the swap takes at most what the wallet holds. */
  amount: string;
  /** Swapped, skipped or given up: nothing more to do. */
  done?: boolean;
  tries?: number;
  /** Nobody answered at the last look (said once in the log; no try is counted). */
  silent?: boolean;
  /**
   * Its swap was signed and goes out (every version of it, and the first of two swaps) and nobody has seen its outcome
   * yet: an app closed at that moment looks it up instead of swapping again, which would take other money of the wallet.
   * `nonce`: the transaction's number, of the last of them.
   */
  sent?: { at: number; title: string; way: string; first: string[]; last: string[]; nonce?: number };
}

export interface ZapJob {
  id: string;
  chainId: string;
  /** Token address, or "native" for the gas coin. */
  to: string;
  /** "WETH/USDC #123", for the messages. */
  position: string;
  kind: PositionPayout['kind'];
  at: number;
  tokens: ZapToken[];
}

/** What the queue needs of the app (the trader and the wallet), small enough for tests. */
export interface ZapHost {
  storage: KeyValueStorage;
  prepareSwap(request: SwapRequest): Promise<SwapPlan>;
  swap(plan: SwapPlan, progress: Progress, watch: SwapWatch): Promise<{ swapHash: string; received: bigint; note?: string }>;
  unwrapNative(chainId: string, amount: bigint, progress: Progress, watch: TxWatch): Promise<string>;
  /** The one of these transactions that got into a block (undefined: none yet). */
  outcome(chainId: string, hashes: readonly string[]): Promise<{ hash: string; ok: boolean } | undefined>;
  /** Certain that no transaction of the wallet with this number went out. */
  neverOut(chainId: string, nonce: number): Promise<boolean>;
  wrappedGas(chainId: string): Promise<TokenRef | undefined>;
  balanceOf(chainId: string, token: string): Promise<bigint>;
  /** A rebalance (or another operation) of a position on the chain is open: its tokens lie in the wallet. */
  chainBusy(chainId: string): boolean;
  /** Symbol of the gas coin of the chain ("ETH"). */
  gasSymbol(chainId: string): string;
  log(level: 'info' | 'meldung' | 'warnung', text: string): void;
  notify(title: string, text: string): void;
  /** A swap that went through, for the wallet's history. */
  swapped(job: ZapJob, title: string, way: string, hash: string): void;
}

export class ZapQueue {
  private running?: Promise<void>;

  constructor(private readonly host: ZapHost) {}

  /** Jobs that still have tokens to swap (for the app's cards). */
  list(): ZapJob[] {
    try {
      const data = JSON.parse(this.host.storage.get(KEY) ?? '[]') as unknown;
      return Array.isArray(data) ? data.filter(isJob) : [];
    } catch {
      return [];
    }
  }

  /** Queues what a position paid out (nothing to do without a target or without tokens). */
  add(payout: PositionPayout): ZapJob | undefined {
    if (!payout.zapTo || !payout.tokens.length) return undefined;
    const to = payout.zapTo === 'native' ? 'native' : getAddress(payout.zapTo);
    const job: ZapJob = {
      id: `${payout.chainId}-${payout.at}-${Math.random().toString(36).slice(2, 8)}`,
      chainId: payout.chainId,
      to,
      position: payout.position,
      kind: payout.kind,
      at: payout.at,
      tokens: payout.tokens.map((token) => ({ ...token, address: getAddress(token.address) })),
    };
    this.save([...this.list(), job]);
    return job;
  }

  /** Forgets every job (the wallet was removed from the app). */
  clear(): void {
    this.host.storage.remove(KEY);
  }

  /** Works off the queue; one run at a time (a second call waits for the running one). */
  run(): Promise<void> {
    this.running ??= this.work().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async work(): Promise<void> {
    const now = Date.now();
    for (const job of this.list()) {
      if (now - job.at > MAX_AGE_MS) {
        this.update(job.id, () => undefined);
        const text = `Tausch nach ${job.position} verworfen: älter als 7 Tage, die Token bleiben im Wallet.`;
        this.host.log('warnung', text);
        this.host.notify('Conan Money: Tausch nicht möglich', text);
        continue;
      }
      // between the steps of an operation its tokens lie in the wallet: the swap waits until it is done
      if (this.host.chainBusy(job.chainId)) continue;
      const done: string[] = [];
      for (const token of job.tokens) {
        if (token.done) continue;
        const keep = () => this.update(job.id, (stored) => ({ ...stored, tokens: job.tokens }));
        try {
          const before = token.sent && (await this.sentBefore(job, token, token.sent));
          if (before === 'wait') continue;
          const result = before?.done ? before.title : await this.swapOne(job, token, keep);
          token.done = true;
          delete token.sent;
          if (result) done.push(result);
        } catch (error) {
          const message = (error as Error).message;
          if (isNoAnswer(error) || isSilentService(error)) {
            // no network, or a service that is out: that says nothing about the swap, it is tried again until it is
            // older than MAX_AGE_MS
            if (!token.silent) this.host.log('info', `Tausch von ${token.symbol} aus ${job.position} wartet: ${message} Die App versucht es weiter.`);
            token.silent = true;
            keep();
            continue;
          }
          delete token.silent;
          token.tries = (token.tries ?? 0) + 1;
          if (token.tries >= ZAP_MAX_TRIES) {
            token.done = true;
            this.host.notify(
              'Conan Money: Tausch nicht möglich',
              `${token.symbol} aus ${job.position} ließ sich nicht in ${this.targetSymbol(job)} tauschen (${message}). Er bleibt im Wallet.`,
            );
          } else {
            this.host.log('warnung', `Tausch von ${token.symbol} aus ${job.position} fehlgeschlagen (${token.tries}/${ZAP_MAX_TRIES}): ${message}`);
          }
        }
        // each token is saved at once: a swap that went through is never sent twice
        keep();
      }
      if (job.tokens.every((token) => token.done)) {
        this.update(job.id, () => undefined);
        if (done.length) this.host.notify('Conan Money: getauscht', `${job.position}: ${done.join(', ')}.`);
      }
    }
  }

  /** What became of a swap that went out before the app was closed (or stopped waiting): done, to be tried again, or still open. */
  private async sentBefore(job: ZapJob, token: ZapToken, sent: NonNullable<ZapToken['sent']>): Promise<'wait' | { done: boolean; title?: string }> {
    const last = sent.last.length ? await this.host.outcome(job.chainId, sent.last) : undefined;
    if (last?.ok) {
      this.host.swapped(job, sent.title, sent.way, last.hash);
      this.host.log('meldung', `${job.position}: ${sent.title} (${sent.way}): ${last.hash}`);
      return { done: true, title: sent.title };
    }
    const first = sent.first.length ? await this.host.outcome(job.chainId, sent.first) : undefined;
    if (first?.ok && (last || !sent.last.length)) {
      // the token itself is gone already: a new swap would take what the wallet held of it before
      this.host.notify('Conan Money: Tausch nur zur Hälfte', `${token.symbol} aus ${job.position}: Der erste von zwei Schritten ist durch, der zweite nicht. Der Token dazwischen liegt im Wallet; tausche ihn im Reiter Swap weiter.`);
      return { done: true };
    }
    // refused by the chain: nothing moved
    if (last || (first && !sent.last.length)) {
      delete token.sent;
      return { done: false };
    }
    if (Date.now() - sent.at < UNCLEAR_MS) return 'wait';
    if (sent.nonce !== undefined && (await this.host.neverOut(job.chainId, sent.nonce))) {
      // signed, but the app was closed before it went out (with two swaps: before the first)
      delete token.sent;
      return { done: false };
    }
    this.host.notify('Conan Money: Tausch unklar', `${token.symbol} aus ${job.position}: Der Tausch ging hinaus, steht aber in keinem Block. Damit nichts zweimal getauscht wird, versucht die App ihn nicht noch einmal. Sieh im Wallet nach.`);
    return { done: true };
  }

  /** Swaps one token of a job; returns what it brought for the message (undefined: nothing to swap). */
  private async swapOne(job: ZapJob, token: ZapToken, keep: () => void): Promise<string | undefined> {
    const { chainId } = job;
    const balance = await this.host.balanceOf(chainId, token.address);
    const wanted = BigInt(token.amount);
    const amount = wanted < balance ? wanted : balance;
    if (amount <= 0n) return undefined;
    const progress: Progress = (text) => this.host.log('info', text);
    const human = `${formatAmount(amount, token.decimals)} ${token.symbol}`;
    // (kept before it goes out: the app may be closed while it waits for the answer of the chain)
    const watch = (title: string, way: string) => ({
      signed: (hash: string, step: SwapStep, nonce: number) => {
        token.sent ??= { at: Date.now(), title, way, first: [], last: [] };
        token.sent[step].push(hash);
        token.sent.nonce = nonce;
        keep();
      },
      refused: (hash: string, step: SwapStep) => {
        if (!token.sent) return;
        token.sent[step] = token.sent[step].filter((each) => each !== hash);
        if (!token.sent.first.length && !token.sent.last.length) delete token.sent;
        keep();
      },
    });
    if (job.to !== 'native' && job.to === token.address) return undefined; // already the token wanted
    if (job.to === 'native') {
      const weth = await this.host.wrappedGas(chainId);
      if (weth && weth.address === token.address) {
        // the wrapped gas coin is the gas coin: unwrapped 1:1, no swap
        const title = `${human} → ${this.host.gasSymbol(chainId)}`;
        const { signed, refused } = watch(title, 'umgewandelt');
        const hash = await this.host.unwrapNative(chainId, amount, progress, { signed: (each, nonce) => signed(each, 'last', nonce), refused: (each) => refused(each, 'last') });
        this.host.swapped(job, title, 'umgewandelt', hash);
        this.host.log('meldung', `${job.position}: ${title} umgewandelt: ${hash}`);
        return title;
      }
    }
    const plan = await this.host.prepareSwap({
      chainId,
      tokenIn: token.address,
      tokenOut: job.to === 'native' ? undefined : job.to,
      amount: formatUnits(amount, token.decimals),
      slippagePercent: ZAP_SLIPPAGE,
    });
    if (plan.unmeasured === 'silent') throw new Error('Für einen der Token fehlt der Kurs, und was der Tausch kostet, ließ sich gerade nicht nachrechnen.', silentCause());
    const problem = zapProblem(plan, amount, token.decimals);
    if (problem) {
      this.host.log('warnung', `${human} aus ${job.position} bleibt im Wallet: ${problem}.`);
      return undefined;
    }
    const decimalsOut = plan.nativeOut ? 18 : plan.tokenOut.decimals;
    const result = await this.host.swap(plan, progress, watch(`${human} → ≈ ${formatAmount(plan.quoteOut, decimalsOut)} ${plan.symbolOut}`, plan.wayLabel));
    const title = `${human} → ${formatAmount(result.received, decimalsOut)} ${plan.symbolOut}`;
    this.host.swapped(job, title, plan.wayLabel, result.swapHash);
    this.host.log('meldung', `${job.position}: ${title} (${plan.wayLabel}): ${result.swapHash}`);
    return result.note ? `${title}. ${result.note}` : title;
  }

  private targetSymbol(job: ZapJob): string {
    return job.to === 'native' ? this.host.gasSymbol(job.chainId) : 'den gewählten Token';
  }

  /** Changes or (undefined) removes one job in the stored list. */
  private update(id: string, change: (job: ZapJob) => ZapJob | undefined): void {
    const list: ZapJob[] = [];
    for (const job of this.list()) {
      if (job.id !== id) {
        list.push(job);
        continue;
      }
      const changed = change(job);
      if (changed) list.push(changed);
    }
    this.save(list);
  }

  private save(list: ZapJob[]): void {
    if (list.length) this.host.storage.set(KEY, JSON.stringify(list));
    else this.host.storage.remove(KEY);
  }
}

/**
 * Why a swap of the payout is not worth it (undefined: it is): worth less than twice its gas, or the best way brings
 * more than ZAP_MAX_LOSS_PERCENT less than the value paid in (a thin pool), without prices less than a small amount
 * would.
 */
export function zapProblem(plan: SwapPlan, amount: bigint, decimals: number): string | undefined {
  const taken = plan.quotes.find((quote) => quote.chosen);
  const valueIn = plan.usdIn === undefined ? undefined : Number(formatUnits(amount, decimals)) * plan.usdIn;
  const decimalsOut = plan.nativeOut ? 18 : plan.tokenOut.decimals;
  const valueOut = plan.usdOut === undefined ? undefined : Number(formatUnits(plan.quoteOut, decimalsOut)) * plan.usdOut;
  if (valueIn !== undefined && taken?.gasUsd !== undefined && valueIn < GAS_FACTOR * taken.gasUsd) {
    return `weniger wert (${dollarText(valueIn)}) als das Doppelte des Gases (${dollarText(taken.gasUsd)})`;
  }
  if (valueIn !== undefined && valueOut !== undefined && valueIn > 0 && valueOut < valueIn * (1 - ZAP_MAX_LOSS_PERCENT / 100)) {
    const loss = ((valueIn - valueOut) / valueIn) * 100;
    return `der beste Weg (${plan.wayLabel}) brächte ${percentText(Math.round(loss * 10) / 10)} weniger als den Wert`;
  }
  if ((plan.impact ?? 0) > ZAP_MAX_LOSS_PERCENT / 100) {
    return `der beste Weg (${plan.wayLabel}) brächte ${percentText(Math.round(plan.impact! * 1000) / 10)} weniger, als es für einen kleinen Betrag gäbe`;
  }
  if (plan.unmeasured) return 'für einen der Token fehlt der Kurs, und was der Tausch kostet, lässt sich nicht nachrechnen';
  return undefined;
}

function isJob(value: unknown): value is ZapJob {
  const job = value as ZapJob;
  return (
    typeof job === 'object' &&
    job !== null &&
    typeof job.id === 'string' &&
    typeof job.chainId === 'string' &&
    typeof job.to === 'string' &&
    Array.isArray(job.tokens)
  );
}

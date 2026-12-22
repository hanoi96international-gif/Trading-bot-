// HyperEVM's big blocks for one transaction. A small block holds 3 million gas; a transaction that needs more (pulling
// an older Ramses position) only goes into the big blocks (30 million, about one a minute), and only for a wallet that
// moved there with HyperCore's evmUserModify. The app moves the wallet there for such a transaction and back to the
// small blocks once it is mined, so the wallet's other transactions do not wait a minute each. HyperCore only moves a
// wallet it knows: one without an account there gets 0.1 HYPE sent to HyperCore first (they stay its own).
import { type JsonRpcApiProvider, Transaction, type TransactionReceipt, type TransactionRequest, formatUnits, parseUnits } from 'ethers';
import { type BigBlockSwitch, type SendLock, forgetBigBlocks, nextNonce, usesBigBlocks } from './chain.ts';
import type { HttpResponse } from './http.ts';
import {
  HYPE_SYSTEM_ADDRESS,
  type TypedDataSigner,
  bigBlocksAction,
  exchangeBody,
  exchangeRequest,
  infoRequest,
  parseExchange,
  signL1Action,
} from './hypercore.ts';
import { sleep } from './timers.ts';

/** HYPE sent to HyperCore so it knows the wallet (ramses.xyz names 0.1 HYPE for the switch). */
export const CORE_SEED = parseUnits('0.1', 18);
/** HYPE that must stay on HyperEVM after the seed: gas for the big transaction and the ones after it. */
const SEED_RESERVE = parseUnits('0.05', 18);
const TIMEOUT_MS = 15_000;
/** How long the switch may take to reach HyperEVM's nodes. */
const ROUTE_WAIT_MS = 45_000;
/** How long the seed may take to show on HyperCore. */
const SEED_WAIT_MS = 120_000;

export type CoreRequest = (request: { method: 'POST'; url: string; body: string; headers: Record<string, string> }, timeoutMs: number) => Promise<HttpResponse>;

export interface BigBlocksOptions {
  chainId: string;
  address: string;
  /** The wallet: signs the switch (EIP-712) and the seed transaction. */
  signer: TypedDataSigner & { signTransaction(tx: TransactionRequest): Promise<string> };
  /** The lock every transaction of the wallet on HyperEVM goes through (the seed takes it). */
  lock: SendLock;
  request: CoreRequest;
  /** 'notify': money moved (the seed), worth a notification. */
  log(level: 'info' | 'warn' | 'notify', message: string): void;
  /** Whether the app moved the wallet to the big blocks (kept over a restart, so it moves it back). */
  memory?: { get(): boolean; set(on: boolean): void };
  /** Pause between polls (tests). */
  pollMs?: number;
}

function amount(wei: bigint): string {
  return `${Number(formatUnits(wei, 18)).toLocaleString('de-DE', { maximumFractionDigits: 4 })} HYPE`;
}

function gas(value: bigint): string {
  return Number(value).toLocaleString('de-DE');
}

export class HyperBigBlocks implements BigBlockSwitch {
  private queue: Promise<unknown> = Promise.resolve();
  private lastNonce = 0;
  private provider?: JsonRpcApiProvider;
  private moved = false;

  constructor(private readonly opts: BigBlocksOptions) {}

  /** True while the wallet is on the big blocks because the app moved it there. */
  get movedByApp(): boolean {
    return this.opts.memory ? this.opts.memory.get() : this.moved;
  }

  private remember(on: boolean): void {
    this.moved = on;
    this.opts.memory?.set(on);
  }

  /** One switch at a time (two positions on HyperEVM may need it in one cycle). */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  enable(needed: bigint, provider: JsonRpcApiProvider): Promise<boolean> {
    this.provider = provider;
    return this.serial(() => this.moveToBig(needed, provider));
  }

  release(provider?: JsonRpcApiProvider): Promise<void> {
    const rpc = provider ?? this.provider;
    if (!rpc || !this.movedByApp) return Promise.resolve();
    return this.serial(() => this.moveBack(rpc));
  }

  private async moveToBig(needed: bigint, provider: JsonRpcApiProvider): Promise<boolean> {
    if ((await this.ask(provider)) === true) return true;
    const why = `Die Transaktion braucht ${gas(needed)} Gas, mehr als ein kleiner Block von HyperEVM fasst (3 Mio.)`;
    let seeded = false;
    try {
      if ((await this.role()) === 'missing') {
        if (!(await this.seed(provider, why))) return false;
        seeded = true;
      }
      try {
        await this.modify(true);
      } catch (error) {
        // HyperCore knows the wallet only once something arrived there
        if (seeded || !/must deposit|does not exist/i.test(String(error))) throw error;
        if (!(await this.seed(provider, why))) return false;
        await this.modify(true);
      }
    } catch (error) {
      this.opts.log('warn', `${why}. Große Blöcke ließen sich nicht einschalten: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    this.remember(true);
    if (!(await this.until(() => this.routed(provider), ROUTE_WAIT_MS))) {
      this.opts.log('warn', `${why}. HyperCore hat die großen Blöcke eingeschaltet, HyperEVM zeigt sie aber noch nicht; nächster Versuch gleich.`);
      return false;
    }
    this.opts.log(
      'info',
      `${why}: große Blöcke eingeschaltet (bis 30 Mio. Gas, etwa ein Block je Minute). Danach schaltet die App wieder auf kleine Blöcke.`,
    );
    return true;
  }

  private async moveBack(provider: JsonRpcApiProvider): Promise<void> {
    if (!this.movedByApp) return;
    const { address } = this.opts;
    try {
      const on = await this.ask(provider);
      if (on === undefined) return; // no clear answer: next time
      if (!on) {
        this.remember(false); // switched back by hand meanwhile
        return;
      }
      // a transaction of the wallet still waits for a big block: switching now could leave it hanging
      const [pending, mined] = await Promise.all([provider.getTransactionCount(address, 'pending'), provider.getTransactionCount(address, 'latest')]);
      if (pending > mined) return;
      await this.modify(false);
      this.remember(false);
      this.opts.log('info', 'HyperEVM: wieder kleine Blöcke (ein Block je Sekunde).');
    } catch (error) {
      // stays remembered: the next cycle tries again
      this.opts.log('warn', `HyperEVM: Zurückschalten auf kleine Blöcke klappte nicht (${error instanceof Error ? error.message : String(error)}), nächster Versuch beim nächsten Durchlauf.`);
    }
  }

  private async routed(provider: JsonRpcApiProvider): Promise<boolean> {
    return (await this.ask(provider)) === true;
  }

  /** HyperEVM's answer whether the wallet is on the big blocks; undefined without a clear one. */
  private async ask(provider: JsonRpcApiProvider): Promise<boolean | undefined> {
    const { address, chainId } = this.opts;
    forgetBigBlocks(chainId, address);
    try {
      const answer = await provider.send('eth_usingBigBlocks', [address]);
      if (typeof answer !== 'boolean') return undefined;
      // the answer for the transactions that follow (fitGasLimit)
      await usesBigBlocks({ send: async () => answer }, chainId, address);
      return answer;
    } catch {
      return undefined;
    }
  }

  private async until(check: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      if (await check().catch(() => false)) return true;
      if (Date.now() >= end) return false;
      await sleep(this.opts.pollMs ?? 3_000);
    }
  }

  private async post(request: ReturnType<typeof infoRequest>): Promise<unknown> {
    const response = await this.opts.request(request, TIMEOUT_MS);
    if (response.status !== 200) throw new Error(`HyperCore antwortet nicht (HTTP ${response.status || '–'})`);
    return JSON.parse(response.body);
  }

  /** "missing" if HyperCore does not know the wallet. */
  private async role(): Promise<string | undefined> {
    const body = (await this.post(infoRequest({ type: 'userRole', user: this.opts.address }))) as { role?: unknown };
    return typeof body?.role === 'string' ? body.role : undefined;
  }

  /** evmUserModify, signed by the wallet. */
  private async modify(on: boolean): Promise<void> {
    this.lastNonce = Math.max(Date.now(), this.lastNonce + 1);
    const nonce = this.lastNonce;
    const action = bigBlocksAction(on);
    const signature = await signL1Action(this.opts.signer, action, nonce);
    const answer = parseExchange(await this.post(exchangeRequest(exchangeBody(action, nonce, signature))));
    if (!answer.ok) throw new Error(`HyperCore: ${answer.error}`);
    forgetBigBlocks(this.opts.chainId, this.opts.address);
  }

  /** Sends CORE_SEED HYPE to HyperCore so it knows the wallet; false (with the reason logged) if it cannot. */
  private async seed(provider: JsonRpcApiProvider, why: string): Promise<boolean> {
    const { address, lock, signer } = this.opts;
    const balance = await provider.getBalance(address);
    if (balance < CORE_SEED + SEED_RESERVE) {
      this.opts.log(
        'warn',
        `${why}. Große Blöcke gibt es nur für eine Wallet mit Konto auf HyperCore, dafür sendet die App ${amount(CORE_SEED)} ` +
          `nach HyperCore; auf HyperEVM liegen aber nur ${amount(balance)} (nötig: ${amount(CORE_SEED + SEED_RESERVE)} mit Gas).`,
      );
      return false;
    }
    let nonce = 0;
    const hash = await lock.run(async () => {
      nonce = await nextNonce(provider, address, lock);
      const block = await provider.getBlock('latest');
      const baseFee = block?.baseFeePerGas ?? 0n;
      let tip = 0n;
      try {
        tip = BigInt(await provider.send('eth_maxPriorityFeePerGas', []));
      } catch {
        tip = 1_000_000n;
      }
      const request = { to: HYPE_SYSTEM_ADDRESS, value: CORE_SEED, from: address };
      const estimate = await provider.estimateGas(request);
      const raw = await signer.signTransaction({
        type: 2,
        chainId: BigInt(this.opts.chainId),
        nonce,
        to: HYPE_SYSTEM_ADDRESS,
        value: CORE_SEED,
        data: '0x',
        gasLimit: (estimate * 13n) / 10n + 10_000n,
        maxFeePerGas: baseFee * 2n + tip,
        maxPriorityFeePerGas: tip,
      });
      await provider.broadcastTransaction(raw);
      return Transaction.from(raw).hash!;
    });
    let receipt: TransactionReceipt | null = null;
    await this.until(async () => {
      receipt = await provider.getTransactionReceipt(hash);
      return receipt !== null;
    }, SEED_WAIT_MS);
    if (!receipt || (receipt as TransactionReceipt).status !== 1) throw new Error(`die Überweisung von ${amount(CORE_SEED)} nach HyperCore (${hash}) ist nicht bestätigt`);
    lock.settled((receipt as TransactionReceipt).blockNumber, nonce, hash);
    this.opts.log(
      'notify',
      `${why}. Große Blöcke gibt es nur für eine Wallet mit Konto auf HyperCore: ${amount(CORE_SEED)} nach HyperCore gesendet ` +
        `(${hash}). Sie bleiben dort (Wallet → HyperCore, zurück über Swap → Bridge).`,
    );
    if (!(await this.until(async () => (await this.role()) !== 'missing', SEED_WAIT_MS))) {
      throw new Error('HyperCore zeigt das neue Konto noch nicht');
    }
    return true;
  }
}

// What the app needs from the device: storage, HTTP and notifications. On Android the Java side provides
// them (AeroNative bridge), in tests a small stand-in does.
import {
  JsonRpcApiProvider,
  type JsonRpcError,
  type JsonRpcPayload,
  type JsonRpcResult,
  Network,
  type TransactionRequest,
  hexlify,
  makeError,
} from 'ethers';
import { NODE_OWN_TROUBLE, isNoAnswer } from '../chain.ts';
import { type HttpResponse, type PostFn, hostOf, redact } from '../http.ts';
import { type BatchCall, MULTICALL3, aggregate3Data, decodeAggregate3 } from '../multicall.ts';
import { type PrivateRoute, hideable } from '../private-rpc.ts';
import { isQuote } from '../quoters.ts';
import { sleep } from '../timers.ts';

export { type HttpResponse, type PostFn, fetchPost, hostOf } from '../http.ts';

export interface KeyValueStorage {
  get(key: string): string | undefined;
  /** Written durably before it returns (the bot stores signed transactions before sending them). */
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface Platform {
  storage: KeyValueStorage;
  post: PostFn;
  /** System notification (Android) for important messages. */
  notify(title: string, text: string): void;
}

/** Storage in memory (tests). */
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: (key) => data.get(key),
    set: (key, value) => void data.set(key, value),
    remove: (key) => void data.delete(key),
  };
}

/** How long an RPC that limited the requests (HTTP 429) is left alone, and one that failed otherwise. */
const RATE_LIMIT_PAUSE_MS = 2 * 60_000;
const FAILURE_PAUSE_MS = 30_000;
/** A backup RPC that answered with another chain (or not at all when it was checked) is not asked for so long. */
const WRONG_CHAIN_PAUSE_MS = 30 * 60_000;
/** A node that stands still (its newest block grows old while the others go on) is left alone for so long. */
const STILL_PAUSE_MS = 10 * 60_000;
/** A block this much older than the newest one seen makes the app ask the other nodes for theirs (s). */
const LATE_S = 120;
/** Theirs must be newer by this much: then the node is behind, not the chain or the phone's clock (s). */
const NEWER_S = 60;
/** Nobody has a newer block: the next look at the others comes after this pause; nobody answered: after this one. */
const LOOK_AGAIN_MS = 5 * 60_000;
const LOOK_SOON_MS = 30_000;
/**
 * A block this old (s) is the first one of the chain: what a gateway answers from that has lost its nodes. On 1 January
 * 2027 Ink's read everything at block 0, where no contract of the app exists and every balance is 0, and the bot took
 * "no position manager there" for the truth and halted.
 */
const ANCIENT_S = 30 * 86_400;
/** A node that has just named a block is believed for so long when it says that there is nothing at an address. */
const BLOCKS_PROVEN_MS = 2_000;
/** A chain that seemed to have no Multicall3 is asked again after this: every chain of the app has one. */
const MULTICALL_AGAIN_MS = 10 * 60_000;
/** With no other RPC to ask, one more try after this pause. */
const RETRY_PAUSE_MS = 1000;
/** A switch to the same backup RPC is reported at most this often. */
const SWITCH_NOTE_MS = 30 * 60_000;

export interface RpcOptions {
  timeoutMs?: number;
  /** Backup RPCs of the same chain, in order; their chain id is checked before the first use. */
  fallbacks?: readonly string[];
  /** Told when the requests go to another RPC for a while (for the log of the app). */
  onSwitch?: (message: string) => void;
  /** Pause before the one retry when there is no other RPC (tests). */
  retryPauseMs?: number;
  /** False: the chain id of the first URL is not known yet either (it did not answer when the app connected). */
  firstChecked?: boolean;
  /** False: every eth_call goes out on its own (no Multicall3). */
  batchCalls?: boolean;
  /**
   * A signed transaction goes to the backup RPCs too (only the chain's public RPCs: an own RPC can be a private one
   * that keeps transactions out of the public mempool).
   */
  relayTransactions?: boolean;
  /** Signed transactions go to these RPCs first (see src/private-rpc.ts); asked at each one, undefined: the public way. */
  privateRoute?: () => PrivateRoute | undefined;
  /** A transaction with this nonce went out privately: the public nodes do not count it yet. */
  onPrivate?: (nonce: number) => void;
  /**
   * Block of the wallet's last mined transaction while it is recent (SendLock.readTag), else 'latest'. A simulation
   * or gas estimate for the wallet that fails at the newest block is then checked at that block: public RPCs answer
   * from several nodes, and one a block behind does not know the approval or swap just mined yet (Ink's RPC went
   * back a block within 25 requests). Works there: the node lagged, the call is asked again until a node knows the
   * block. Fails there too: a real revert.
   */
  ownTxBlock?: () => number | 'latest';
}

/** A private RPC that does not answer in this time is skipped. */
const PRIVATE_TIMEOUT_MS = 6_000;
/** Multicall3.getBlockNumber(): the block a batch was answered at. */
const GET_BLOCK_NUMBER = '0x42cbb15c';
/** Multicall3.getCurrentBlockTimestamp(): the time of the block a batch was answered at. */
const GET_BLOCK_TIME = '0x0f28c97d';
/** A node is never this many blocks behind; a block number further back counts other blocks (Arbitrum: Ethereum's). */
const MAX_NODE_LAG_BLOCKS = 1000n;

/** Where the block tag stands in the parameters of the reads the app makes at a fixed block. */
const BLOCK_PARAM: Record<string, number> = {
  eth_call: 1,
  eth_estimateGas: 1,
  eth_getBalance: 1,
  eth_getTransactionCount: 1,
  eth_getCode: 1,
  eth_getStorageAt: 2,
};

/** The node's answer says it does not have the block (yet): a node behind the others. */
function lacksBlock(error: unknown): boolean {
  return BLOCK_MISSING.test(nodeText(error));
}
const BLOCK_MISSING = /header not found|block not found|unknown block|block .{0,40}not (?:found|available)|invalid block (?:height|number)/i;

/** A simulation that failed on a node behind the wallet's last transaction is asked again at most this often. */
const LAG_RETRIES = 6;
/**
 * Pause before the first new try, growing by as much each time (1 + 2 + … + 6 s = 21 s at most: blocks of most chains
 * of the app take 0.2 to 2 s, Ethereum's 12 s).
 */
const LAG_PAUSE_MS = 1000;

/** At most this many calls in one Multicall3 call (the gas of an eth_call is limited by the RPC). */
const MAX_BATCH = 50;
/**
 * The same for quotes, which play a whole swap: many nodes stop at 50 million gas. Measured at the nodes of all chains of the
 * app, 31.12.2026: ten went through everywhere, twenty not at BNB Chain's and Mantle's, fifty at half of them.
 */
const MAX_QUOTES = 10;
/** What nodes say to a call that is too much for them in one go: "out of gas: gas required exceeds: 50000000". */
const TOO_MUCH = /\bgas\b|too (?:large|big)|execution (?:aborted|time)|timeout = /i;
/**
 * Calls started together reach the provider a few microtasks apart (ethers resolves the request first). The batch
 * goes out after this many microtasks: no timer, which pages in the background run late.
 */
const BATCH_MICROTASKS = 12;

interface QueuedCall extends BatchCall {
  /** Quotes only (src/quoters.ts): who starts the transaction. */
  from?: string;
  /** Quotes only: the state override that puts the app's own quoter on the chain. */
  override?: object;
  resolve: (result: string) => void;
  reject: (error: unknown) => void;
}

interface Endpoint {
  url: string;
  /** The chain id is known to be right (the first URL is checked by whoever creates the provider). */
  checked: boolean;
  pausedUntil: number;
  noteAt?: number;
  /** An old block of this node was found to be the newest there is (or nobody could tell): not asked again before this. */
  fineUntil?: number;
  /** Its chain id is being asked for. */
  checking?: Promise<boolean>;
  /** When it last named a block, and the question under way. */
  provenAt?: number;
  proving?: Promise<Unanswered | undefined>;
}

/** The parameters of a queued call that goes out on its own. */
const aloneParams = ({ to, data, from, override }: QueuedCall): unknown[] => [{ ...(from ? { from } : {}), to, data }, 'latest', ...(override ? [override] : [])];

/** What the node said in its refusal of a call ('' if there is no answer of a node in the error). */
function nodeText(error: unknown): string {
  const e = error as { info?: { error?: { message?: unknown } }; error?: { message?: unknown } } | null;
  const message = e?.info?.error?.message ?? e?.error?.message;
  return typeof message === 'string' ? message : '';
}

/** Why the request was not answered: the error, and whether asking again (here or elsewhere) is safe. */
class Unanswered {
  constructor(
    readonly error: Error,
    readonly status?: number,
    /** What the node did instead of answering ("nennt keinen Block"), for the log. */
    readonly did?: string,
  ) {}
}

/** Refusals of a page or gateway in front of the node (blocked, no key, gone), not of the request. */
const GATEWAY_REFUSALS = new Set([401, 402, 403, 404, 405, 410, 451]);
const LIMITED = /rate|too many|request limit|quota|usage limit|capacity|compute units/i;

/** Reads no node is without. */
const EVERY_NODE_HAS = /"method":"eth_(?:blockNumber|call|getCode|getBalance|getTransactionCount|getBlockByNumber|getTransactionReceipt|gasPrice)"/;

/** Reads whose answer is never "null" (a receipt, a transaction or a block by its number may well not be there). */
const NEVER_NULL = /"method":"eth_(?:blockNumber|call|chainId|estimateGas|feeHistory|gasPrice|getBalance|getCode|getLogs|getStorageAt|getTransactionCount|maxPriorityFeePerGas)"/;

/**
 * What a reply says about the node instead of answering: its gateway sent a page of its own, or it says in words, often
 * with HTTP 200, that it is limited or has nothing behind it. Undefined: a real answer, also a revert or a refusal of
 * the request itself ("block range greater than 1000 max"), which other nodes would give as well.
 */
function troubleOf(response: HttpResponse, body: string): string | undefined {
  const ok = response.status >= 200 && response.status < 300;
  const text = response.body.trim();
  // dRPC while it has no node for a chain (Ink, 1 January 2027), with HTTP 400: "the method eth_call does not exist/is not
  // available", the same for eth_blockNumber. Every node has these: it is the one at fault, not the request
  if (text.length < 500 && /"code"\s*:\s*-32601\b/.test(text) && /method \w+ (?:does not exist|is not available)/.test(text) && EVERY_NODE_HAS.test(body)) return 'hat gerade keinen Knoten für diese Chain';
  if (!ok && !GATEWAY_REFUSALS.has(response.status)) return undefined;
  // (a large answer is not read twice: it only has to be whole)
  if (text.length > 4000) return /^[[{][^]*[\]}]$/.test(text) ? undefined : 'antwortet unlesbar';
  let answer: { result?: unknown; error?: { code?: unknown; message?: unknown; data?: unknown } } | null;
  try {
    answer = JSON.parse(text) as typeof answer;
  } catch {
    return ok ? 'antwortet unlesbar' : `antwortet mit HTTP ${response.status}`;
  }
  if (Array.isArray(answer)) return undefined;
  const error = answer?.error;
  if (typeof error?.message === 'string') {
    // (a contract may refuse with the same words: "execution reverted: Unauthorized")
    const contract = error.code === 3 || typeof error.data === 'string' || /revert/i.test(error.message);
    // (HyperEVM's own node does not find its newest block now and then: "invalid block height". A block asked for by its
    // number is another matter: a node may be behind, see untilNodeKnows)
    const lost = BLOCK_MISSING.test(error.message) && body.includes('"latest"');
    return !contract && (lost || NODE_OWN_TROUBLE.test(error.message)) ? `meldet „${error.message.trim().slice(0, 100)}“` : undefined;
  }
  // (also a bare word or number: "Forbidden")
  if (!answer || typeof answer !== 'object' || !('result' in answer || 'error' in answer)) return ok ? 'antwortet ohne Ergebnis' : `antwortet mit HTTP ${response.status}`;
  if (answer.result == null && (NEVER_NULL.test(body) || (body.includes('"method":"eth_getBlockByNumber"') && body.includes('"latest"')))) return 'antwortet ohne Ergebnis';
  // Unichain's own node, 30.12.2026: "no backend is currently healthy" (HTTP 503) to everything, but HTTP 200 and block 0 here
  if (/^0x0*$/.test(String(answer.result)) && body.includes('"method":"eth_blockNumber"')) return 'ist gestört (nennt keinen Block)';
  const number = (answer.result as { number?: unknown } | null | undefined)?.number;
  if (number === '0x0' && body.includes('"method":"eth_getBlockByNumber"') && body.includes('"latest"')) return 'ist gestört (nennt keinen Block)';
  return undefined;
}

/** Reads of the newest state that find nothing: no code, no money, no transaction, a call that reached no contract. */
function foundNothing(body: string, answer: string): boolean {
  return answer.length < 300 && /"result"\s*:\s*"0x0?"/.test(answer) && body.includes('"latest"') && /"method":"eth_(?:getCode|getBalance|getTransactionCount|call)"/.test(body);
}

/** The parameters of eth_call for a request of nothing but addresses, data and a block; undefined: ethers must look at it. */
function plainCall(tx: TransactionRequest): [Record<string, string>, string] | undefined {
  const { to, data, from, blockTag, ...rest } = tx;
  if (Object.values(rest).some((value) => value !== undefined && value !== null && value !== false)) return undefined;
  if (typeof to !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(to) || typeof data !== 'string' || data.length % 2 !== 0 || !/^0x[0-9a-fA-F]*$/.test(data)) return undefined;
  if (from !== undefined && from !== null && (typeof from !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(from))) return undefined;
  const block = blockTag === undefined || blockTag === null ? 'latest' : typeof blockTag === 'number' && Number.isSafeInteger(blockTag) && blockTag >= 0 ? `0x${blockTag.toString(16)}` : blockTag;
  if (block !== 'latest' && !(typeof block === 'string' && /^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(block))) return undefined;
  return [{ to, data, ...(from ? { from } : {}) }, block];
}

/**
 * JSON-RPC over a PostFn. Each request is sent at once: the standard provider collects requests with a timer
 * first, and timers of a page in the background can be slowed down to once a second or less.
 *
 * Public RPCs limit the requests per minute (HTTP 429). Then, and when the RPC fails, the request goes to the next
 * backup RPC of the same chain at once, and the RPC that failed is left alone for a while. A signed transaction is
 * sent again only after a clear 429: after a timeout or a gateway error it may have arrived, and the bot finds out
 * what happened to it in its next round.
 */
export class PostRpcProvider extends JsonRpcApiProvider {
  private nextRequestId = 1;
  private readonly endpoints: Endpoint[];
  private readonly timeoutMs: number;
  /** Multicall3 answers on this chain: unknown until the first batch, false (no contract) until `multicallAgainAt`. */
  private multicall: boolean | undefined;
  private multicallAgainAt = 0;
  /**
   * block.number inside a call is the chain's block number (false: it counts other blocks, as on Arbitrum and the
   * chains built on it, where it is Ethereum's).
   */
  private blockNumberInCalls: boolean | undefined;
  private queue: QueuedCall[] = [];
  /**
   * The newest block time seen on this chain against the phone's clock (s): how far a node is behind can be told from
   * it even if the phone's clock is wrong. Undefined: no block seen yet.
   */
  private lead: number | undefined;
  /** The look at the other nodes under way, for a node that seems to stand still. */
  private readonly looks = new Map<Endpoint, Promise<number | undefined>>();
  private chainNoteAt?: number;
  /** Nonces that went out privately: a second transaction with one of them (higher fees, sent again) goes the public way. */
  private readonly hidden = new Set<number>();

  constructor(
    url: string,
    private readonly post: PostFn,
    private readonly chainIdValue: bigint,
    private readonly options: RpcOptions = {},
  ) {
    const network = Network.from(chainIdValue);
    // cacheTimeout -1: no 250 ms answer cache (nonce and pool price must be fresh)
    super(network, { staticNetwork: network, cacheTimeout: -1, batchMaxCount: 1 });
    this.timeoutMs = options.timeoutMs ?? 30_000;
    // Arbitrum and Robinhood Chain (built on it): block.number inside a call is Ethereum's block
    if (chainIdValue === 42161n || chainIdValue === 4663n) this.blockNumberInCalls = false;
    const urls = [url, ...(options.fallbacks ?? []).filter((other) => !sameRpc(other, url))];
    const firstChecked = options.firstChecked ?? true;
    this.endpoints = urls.map((each, index) => ({ url: each, checked: index === 0 && firstChecked, pausedUntil: 0 }));
    this._start();
  }

  /** The RPC the next request goes to (host only in messages: a URL can hold an API key). */
  get currentUrl(): string {
    return this.pick(Date.now())?.url ?? this.endpoints[0]!.url;
  }

  /**
   * A call as the app makes nearly all of them, an address and its data: to the node as it is. ethers takes the data apart
   * into bytes and puts it together again four times on the way and three times on the way back, which kept a phone busy for
   * seconds when the pool finder read its lists (1 January 2027: a fifth of all it did).
   */
  override async call(tx: TransactionRequest): Promise<string> {
    const plain = plainCall(tx);
    if (!plain) return super.call(tx);
    const result: unknown = await this.send('eth_call', plain);
    return typeof result === 'string' && result.length % 2 === 0 && /^0x[0-9a-fA-F]*$/.test(result) ? result : hexlify(result as string);
  }

  override async send(method: string, params: unknown[] | Record<string, unknown>): Promise<any> {
    if (this.destroyed) {
      throw makeError('provider destroyed; cancelled request', 'UNSUPPORTED_OPERATION', { operation: method });
    }
    const call = method === 'eth_call' ? this.batchable(params) : undefined;
    if (call) return this.enqueue(call);
    if (this.atOwnTxBlock(method, params)) return this.untilNodeKnows(method, params as unknown[]);
    if ((method === 'eth_call' || method === 'eth_estimateGas') && this.forWallet(params)) return this.afterOwnTx(method, params as unknown[]);
    return this.sendNow(method, params);
  }

  /**
   * A read at the block of the wallet's last transaction or a newer one (balances and owners after an own
   * transaction are read there, SendLock.readTag): a node behind it does not have that block yet.
   */
  private atOwnTxBlock(method: string, params: unknown[] | Record<string, unknown>): boolean {
    const index = BLOCK_PARAM[method];
    if (index === undefined || !this.options.ownTxBlock || !Array.isArray(params)) return false;
    const tag = params[index];
    if (typeof tag !== 'string' || !/^0x[0-9a-f]+$/i.test(tag)) return false;
    const pinned = this.options.ownTxBlock();
    return pinned !== 'latest' && Number(tag) >= pinned;
  }

  /** Asks again while a node answers that it does not have the block yet (at most LAG_RETRIES times). */
  private async untilNodeKnows(method: string, params: unknown[]): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.sendNow(method, params);
      } catch (error) {
        if (attempt >= LAG_RETRIES || !lacksBlock(error)) throw error;
      }
      await sleep(LAG_PAUSE_MS * (attempt + 1));
    }
  }

  /**
   * A simulation or estimate on behalf of an account (a sender) at the newest block, without a state override: what
   * the wallet's own transactions just changed (an allowance, a balance) decides whether it goes through.
   */
  private forWallet(params: unknown[] | Record<string, unknown>): boolean {
    if (!this.options.ownTxBlock || !Array.isArray(params) || params.length > 2) return false;
    const [tx, block] = params as [unknown, unknown];
    if (block !== undefined && block !== 'latest') return false;
    return !!tx && typeof tx === 'object' && typeof (tx as { from?: unknown }).from === 'string';
  }

  /**
   * Sends the simulation; if it fails shortly after a transaction of the wallet, the same call at the block of that
   * transaction tells a node that lags behind (works there) from a real revert (fails there too, or the node does
   * not have that block yet: asked again). A lagging node's answer is never used: the call is asked at the newest
   * block again until a node knows the wallet's transaction, at most LAG_RETRIES times.
   */
  private async afterOwnTx(method: string, params: unknown[]): Promise<any> {
    let first: unknown;
    try {
      return await this.sendNow(method, params);
    } catch (error) {
      if (isNoAnswer(error)) throw error;
      first = error;
    }
    for (let attempt = 0; attempt < LAG_RETRIES; attempt++) {
      const pinned = this.options.ownTxBlock!();
      if (pinned === 'latest') throw first;
      try {
        await this.sendNow(method, [params[0], `0x${pinned.toString(16)}`]);
      } catch (atTx) {
        // reverts at the block of the wallet's transaction too: the call itself fails, not the node
        if (!isNoAnswer(atTx)) throw first;
      }
      await sleep(LAG_PAUSE_MS * (attempt + 1));
      try {
        return await this.sendNow(method, params);
      } catch (again) {
        if (isNoAnswer(again)) throw again;
        first = again;
      }
    }
    throw first;
  }

  /** Reads the provider sends now (not batched). */
  private async sendNow(method: string, params: unknown[] | Record<string, unknown>): Promise<any> {
    return (await this.askNow(method, params)).result;
  }

  /** The answer, and the URL of the node that gave it (undefined: a private one took the transaction). */
  private async askNow(method: string, params: unknown[] | Record<string, unknown>): Promise<{ result: any; url?: string }> {
    const payload: JsonRpcPayload = { method, params: params as JsonRpcPayload['params'], id: this.nextRequestId++, jsonrpc: '2.0' };
    const { answers, url } = await this.exchange(payload);
    const [response] = answers;
    if (!response || response.id !== payload.id) {
      throw makeError('missing response for request', 'BAD_DATA', { value: response, info: { payload } });
    }
    if ('error' in response) throw this.getRpcError(payload, response);
    return { result: response.result, url };
  }

  /**
   * A plain read of the latest block (only to and data: no sender, value, gas or state override): such calls are
   * the same through Multicall3, apart from msg.sender, which no view the app uses depends on. And a quote, with its
   * sender as the one who starts the transaction.
   */
  private batchable(params: unknown[] | Record<string, unknown>): Omit<QueuedCall, 'resolve' | 'reject'> | undefined {
    if (this.multicall === false && Date.now() >= this.multicallAgainAt) this.multicall = undefined;
    if (this.options.batchCalls === false || this.multicall === false || !Array.isArray(params) || params.length > 3) return undefined;
    const [tx, block, override] = params as [unknown, unknown, unknown];
    if (block !== undefined && block !== 'latest') return undefined;
    if (!tx || typeof tx !== 'object') return undefined;
    const { to, data, from, ...rest } = tx as Record<string, unknown>;
    if (Object.values(rest).some((value) => value !== undefined && value !== null)) return undefined;
    if (typeof to !== 'string' || typeof data !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(to)) return undefined;
    if ((from !== undefined && from !== null) || override !== undefined) {
      return typeof from === 'string' && isQuote(to, data, override) ? { to, data, from, ...(override ? { override } : {}) } : undefined;
    }
    // (a batch of its own stays one; a question to Multicall3 itself, like the time of the block, goes along)
    if (to.toLowerCase() === MULTICALL3.toLowerCase() && data.length > 10) return undefined;
    return { to, data };
  }

  private enqueue(call: Omit<QueuedCall, 'resolve' | 'reject'>): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.queue.push({ ...call, resolve, reject });
      if (this.queue.length > 1) return;
      // the first call of a batch: the others started with it arrive in the next microtasks
      let wait: Promise<void> = Promise.resolve();
      for (let hop = 0; hop < BATCH_MICROTASKS; hop++) wait = wait.then(() => undefined);
      void wait.then(() => this.flush());
    });
  }

  private flush(): void {
    const calls = this.queue;
    this.queue = [];
    // plain reads together, quotes by who asks and by whose quoter
    const groups = new Map<string, QueuedCall[]>();
    for (const call of calls) {
      const key = `${call.from ?? ''}|${call.override ? 'own' : ''}`;
      const group = groups.get(key);
      if (group) group.push(call);
      else groups.set(key, [call]);
    }
    for (const group of groups.values()) {
      const most = group[0]!.from ? MAX_QUOTES : MAX_BATCH;
      for (let start = 0; start < group.length; start += most) void this.answerAll(group.slice(start, start + most));
    }
  }

  /** Whatever goes wrong, every call gets an answer: a call left open would hold the bot's check for good. */
  private async answerAll(calls: QueuedCall[]): Promise<void> {
    try {
      await this.sendBatch(calls);
    } catch (error) {
      for (const call of calls) call.reject(error);
    }
  }

  private async sendBatch(calls: QueuedCall[]): Promise<void> {
    // shortly after a transaction of the wallet the batch also asks the block it is answered at: a node behind that
    // transaction would show the state before it (the pool's price before the bot's own swap, the balance before
    // it), and the batch is asked again until a node knows the block
    const pinned = this.options.ownTxBlock?.();
    const checkBlock = typeof pinned === 'number' && this.multicall !== false && this.blockNumberInCalls !== false;
    if ((calls.length === 1 && !checkBlock) || this.multicall === false) {
      await Promise.all(calls.map((call) => this.sendAlone(call)));
      return;
    }
    // and the time of that block: a node that stands still would show old prices and balances for hours, and one whose
    // gateway reads at block 0 the chain before there was anything on it
    const { from, override } = calls[0]!;
    const sent: BatchCall[] = [...calls, { to: MULTICALL3, data: GET_BLOCK_TIME }, ...(checkBlock ? [{ to: MULTICALL3, data: GET_BLOCK_NUMBER }] : [])];
    let results: ReturnType<typeof decodeAggregate3>;
    let old = 0;
    let ancient = 0;
    for (let attempt = 0; ; attempt++) {
      let answer: unknown;
      let url: string | undefined;
      try {
        ({ result: answer, url } = await this.askNow('eth_call', [{ ...(from ? { from } : {}), to: MULTICALL3, data: aggregate3Data(sent) }, 'latest', ...(override ? [override] : [])]));
      } catch (error) {
        // too much for this node in one go: in halves, down to the one call that is
        if (calls.length > 1 && TOO_MUCH.test(nodeText(error))) {
          const half = Math.ceil(calls.length / 2);
          await Promise.all([this.answerAll(calls.slice(0, half)), this.answerAll(calls.slice(half))]);
          return;
        }
        // no answer from the network: the calls one by one would fail the same way
        if (isNoAnswer(error)) {
          for (const call of calls) call.reject(error);
          return;
        }
        // the node refused the batch: one by one
        await Promise.all(calls.map((call) => this.sendAlone(call)));
        return;
      }
      results = decodeAggregate3(answer as string, sent.length);
      if (!results) break;
      const time = results[calls.length]!;
      const blockTime = time.success && time.returnData.length === 66 ? Number(BigInt(time.returnData)) : undefined;
      if (blockTime !== undefined && this.isAncient(blockTime)) {
        // from the chain's first block, where nothing is: asked again, whatever the node says about its newest one now
        const nothing = await this.behindNothing(this.endpoints.find((each) => each.url === url));
        if (ancient++ < this.endpoints.length) continue;
        if (nothing) {
          for (const call of calls) call.reject(nothing.error);
          return;
        }
        // it names its blocks and stays with the time: the phone's clock is wrong
        this.lead ??= blockTime - Date.now() / 1000;
      } else if (blockTime !== undefined) {
        const endpoint = this.endpoints.find((each) => each.url === url);
        if (endpoint) endpoint.provenAt = Date.now();
      }
      if (blockTime !== undefined && old < this.endpoints.length && (await this.standsStill(url, blockTime, old > 0))) {
        old++;
        continue;
      }
      if (!checkBlock) break;
      const block = results[results.length - 1]!;
      const answered = block.success && block.returnData.length === 66 ? BigInt(block.returnData) : undefined;
      if (answered !== undefined && BigInt(pinned!) - answered > MAX_NODE_LAG_BLOCKS) {
        // block.number inside a call counts other blocks here (Arbitrum and its chains: Ethereum's): no use
        this.blockNumberInCalls = false;
        break;
      }
      const behind = answered !== undefined && answered < BigInt(pinned!);
      if (!behind || attempt >= LAG_RETRIES) break;
      await sleep(LAG_PAUSE_MS * (attempt + 1));
    }
    if (!results) {
      // no Multicall3 on this chain
      this.multicall = false;
      this.multicallAgainAt = Date.now() + MULTICALL_AGAIN_MS;
      await Promise.all(calls.map((call) => this.sendAlone(call)));
      return;
    }
    this.multicall = true;
    await Promise.all(
      calls.map(async (call, index) => {
        const { success, returnData } = results[index]!;
        if (success) return call.resolve(returnData);
        // a revert without data can also be gas the batch ran out of: asked alone, the answer is the node's own. So is a quote
        // that fails right after a transaction of the wallet: the node may be behind it
        if (returnData === '0x' || (call.from && typeof pinned === 'number')) return this.sendAlone(call);
        const payload: JsonRpcPayload = { method: 'eth_call', params: aloneParams(call), id: 0, jsonrpc: '2.0' };
        call.reject(this.getRpcError(payload, { id: 0, error: { code: 3, message: 'execution reverted', data: returnData } }));
      }),
    );
  }

  /** The time of a block (s) is from long ago: by the phone's clock, or by the newest block seen if that clock is wrong. */
  private isAncient(blockTime: number): boolean {
    return blockTime > 0 && blockTime - Date.now() / 1000 < (this.lead ?? 0) - ANCIENT_S;
  }

  /**
   * Why a node's "there is nothing" is worth nothing: it names no block either (its gateway has lost the nodes behind it and
   * reads at block 0). It is left alone for a while then. Undefined: it has the chain, its answer counts.
   */
  private behindNothing(endpoint: Endpoint | undefined): Promise<Unanswered | undefined> {
    if (!endpoint || Date.now() - (endpoint.provenAt ?? -Infinity) < BLOCKS_PROVEN_MS) return Promise.resolve(undefined);
    endpoint.proving ??= this.postTo(endpoint, JSON.stringify({ jsonrpc: '2.0', id: this.nextRequestId++, method: 'eth_blockNumber', params: [] }))
      .then((result) => {
        if (result instanceof Unanswered) {
          endpoint.pausedUntil = Date.now() + FAILURE_PAUSE_MS;
          return result;
        }
        endpoint.provenAt = Date.now();
        return undefined;
      })
      .finally(() => (endpoint.proving = undefined));
    return endpoint.proving;
  }

  /**
   * True if other nodes of the chain have a much newer block than the one this answer was made at (`blockTime`, s): the
   * answer is old, ask again. The node is left alone then, unless it was only this one answer (one of many machines
   * behind the same address; or the phone slept before it read the answer). A chain that stands still itself, a quiet
   * one and a wrong clock of the phone are told apart by asking: nobody has a newer block.
   */
  private async standsStill(url: string | undefined, blockTime: number, again: boolean): Promise<boolean> {
    const endpoint = this.endpoints.find((each) => each.url === url);
    if (!endpoint || !(blockTime > 0)) return false;
    const lead = blockTime - Date.now() / 1000;
    const seen = this.lead;
    if (lead >= (seen ?? 0) - LATE_S) {
      this.lead = Math.max(lead, seen ?? lead);
      return false;
    }
    if ((endpoint.fineUntil ?? 0) > Date.now()) return false;
    let look = this.looks.get(endpoint);
    if (!look) {
      look = this.newestBlockTime(endpoint, blockTime, again).finally(() => this.looks.delete(endpoint));
      this.looks.set(endpoint, look);
    }
    const newest = await look;
    if (newest !== undefined && newest - blockTime >= NEWER_S) return true;
    // nobody has a newer one: the chain's own time from now on
    endpoint.fineUntil = Date.now() + (newest === undefined ? LOOK_SOON_MS : LOOK_AGAIN_MS);
    if (seen !== undefined && newest !== undefined) this.noteChain(blockTime);
    if (newest !== undefined) this.lead = Math.max(lead, newest - Date.now() / 1000);
    return false;
  }

  /**
   * The time of the newest block any node of the chain has (s; undefined: no other one answered). The suspect is asked as
   * well: is its own block still old, or did it answer with an old one (`blockTime`) twice, it is left alone for a while.
   */
  private async newestBlockTime(suspect: Endpoint, blockTime: number, again: boolean): Promise<number | undefined> {
    const now = Date.now();
    const timeAt = async (endpoint: Endpoint): Promise<number | undefined> => {
      if (endpoint !== suspect && endpoint.pausedUntil > now) return undefined;
      if (!endpoint.checked && !(await this.check(endpoint))) return undefined;
      const result = await this.postTo(endpoint, JSON.stringify({ jsonrpc: '2.0', id: this.nextRequestId++, method: 'eth_getBlockByNumber', params: ['latest', false] }));
      if (result instanceof Unanswered) return undefined;
      try {
        const time = Number((JSON.parse(result.body) as { result?: { timestamp?: string } | null }).result?.timestamp);
        return time > 0 ? time : undefined;
      } catch {
        return undefined;
      }
    };
    const [own, ...others] = await Promise.all([suspect, ...this.endpoints.filter((each) => each !== suspect)].map(timeAt));
    const known = others.filter((time) => time !== undefined);
    if (!known.length) return this.endpoints.length > 1 ? undefined : own;
    const newest = Math.max(own ?? 0, ...known);
    if (newest - (again ? blockTime : own ?? 0) >= NEWER_S) {
      suspect.pausedUntil = Date.now() + STILL_PAUSE_MS;
      const next = this.pick(Date.now());
      if (next && next !== suspect) this.note(suspect, next, new Unanswered(new Error(), undefined, `hinkt ${ageText(newest - blockTime)} hinterher`));
    }
    return newest;
  }

  /** The whole chain stands still (or its only node): said in the log, no price is newer than that. */
  private noteChain(blockTime: number): void {
    const now = Date.now();
    if (this.chainNoteAt !== undefined && now - this.chainNoteAt < SWITCH_NOTE_MS) return;
    this.chainNoteAt = now;
    const age = Math.round(now / 1000 + (this.lead ?? 0) - blockTime);
    this.options.onSwitch?.(`Der neueste Block ist ${ageText(age)} alt${this.endpoints.length > 1 ? ', bei allen Knoten' : ''}: So lange die Chain steht, gelten Kurse und Guthaben von da.`);
  }

  private async sendAlone(call: QueuedCall): Promise<void> {
    const params = aloneParams(call);
    try {
      call.resolve(await (this.forWallet(params) ? this.afterOwnTx('eth_call', params) : this.sendNow('eth_call', params)));
    } catch (error) {
      call.reject(error);
    }
  }

  override async _send(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<(JsonRpcResult | JsonRpcError)[]> {
    return (await this.exchange(payload)).answers;
  }

  private async exchange(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<{ answers: (JsonRpcResult | JsonRpcError)[]; url?: string }> {
    const single = Array.isArray(payload) ? undefined : payload;
    if (single?.method === 'eth_sendRawTransaction' && Array.isArray(single.params)) {
      const hash = await this.sendPrivately(String(single.params[0]), JSON.stringify(payload));
      if (hash) return { answers: [{ id: single.id, result: hash }] };
    }
    const response = await this.postRaw(JSON.stringify(payload), single?.method === 'eth_sendRawTransaction');
    if (response.status < 200 || response.status >= 300) throw httpError(response.url, response.status, rpcErrorMessage(response.body, response.url));
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.body);
    } catch {
      throw makeError(`${hostOf(response.url)} antwortet unlesbar`, 'BAD_DATA', { value: response.body.slice(0, 200) });
    }
    return { answers: (Array.isArray(parsed) ? parsed : [parsed]) as (JsonRpcResult | JsonRpcError)[], url: response.url };
  }

  /**
   * Gives a signed transaction to a private RPC: its hash, or undefined if it goes the public way (no private RPC here,
   * none took it, nothing in it to hide, or it was sent privately before and is still not mined). Without a receipt
   * after the route's time it goes to the public RPCs as well.
   */
  private async sendPrivately(raw: string, body: string): Promise<string | undefined> {
    const route = this.options.privateRoute?.();
    const tx = route && hideable(raw);
    if (!route || !tx || this.hidden.has(tx.nonce)) return undefined;
    for (const url of route.urls) {
      try {
        const response = await this.post(url, body, PRIVATE_TIMEOUT_MS);
        const answer = JSON.parse(response.body) as { result?: unknown };
        if (response.status !== 200 || typeof answer.result !== 'string') continue;
      } catch {
        continue; // no answer: the next one, or the public way
      }
      this.hidden.add(tx.nonce);
      this.options.onPrivate?.(tx.nonce);
      void (async () => {
        await sleep(route.waitMs);
        if (this.destroyed) return;
        const receipt = await this.sendNow('eth_getTransactionReceipt', [tx.hash]).catch(() => null);
        if (!receipt) await this.postRaw(body, true);
      })().catch(() => undefined);
      return tx.hash;
    }
    return undefined;
  }

  /**
   * Posts a JSON-RPC body to this RPC or, if it limits the requests or fails, to a backup. Returns the first answer
   * that is not such a failure (also HTTP 4xx: the request itself is wrong, another RPC would say the same).
   * `sending`: the body holds a signed transaction (sent again only after a clear 429).
   */
  async postRaw(body: string, sending = false): Promise<HttpResponse & { url: string }> {
    let last: Unanswered | undefined;
    let failed: Endpoint | undefined;
    let waited = false;
    for (let attempt = 0; attempt <= this.endpoints.length; attempt++) {
      const now = Date.now();
      let endpoint = this.pick(now);
      if (!endpoint) {
        // every RPC failed a moment ago: the one that is free again first is asked all the same, at once where this
        // request has not been refused yet, and once more after a short pause (Robinhood Chain's only node takes about
        // 25 requests a second and answers again half a second later)
        if (waited) break;
        if (last) {
          waited = true;
          await sleep(this.options.retryPauseMs ?? RETRY_PAUSE_MS);
        }
        endpoint = this.endpoints.filter((each) => each.checked).sort((a, b) => a.pausedUntil - b.pausedUntil)[0];
        if (!endpoint) break;
      }
      if (!endpoint.checked && !(await this.check(endpoint))) continue;
      const answer = await this.postTo(endpoint, body, sending);
      const nothing = !(answer instanceof Unanswered) && !sending && foundNothing(body, answer.body) ? await this.behindNothing(endpoint) : undefined;
      const result = nothing ?? answer;
      if (!(result instanceof Unanswered)) {
        if (failed && last && failed !== endpoint) this.note(failed, endpoint, last);
        if (sending && this.options.relayTransactions) this.relay(body, endpoint);
        return { ...result, url: endpoint.url };
      }
      last = result;
      failed ??= endpoint;
      endpoint.pausedUntil = Date.now() + (result.status === 429 || (result.did && LIMITED.test(result.did)) ? RATE_LIMIT_PAUSE_MS : FAILURE_PAUSE_MS);
      // a transaction that may have reached the node is not sent again (the next round checks it)
      if (sending && result.status !== 429) break;
    }
    throw last?.error ?? makeError(`RPC ${hostOf(this.endpoints[0]!.url)} nicht erreichbar`, 'NETWORK_ERROR', { event: 'request' });
  }

  /**
   * Sends a signed transaction to the other RPCs of the chain as well, without waiting for them: a node can take a
   * transaction and still not pass it on to the others (or the sequencer), and then it never gets into a block. The
   * same signed transaction can be mined only once, whoever passes it on.
   */
  private relay(body: string, done: Endpoint): void {
    const now = Date.now();
    for (const endpoint of this.endpoints) {
      if (endpoint === done || endpoint.pausedUntil > now) continue;
      void (async () => {
        if (!endpoint.checked && !(await this.check(endpoint))) return;
        await this.post(endpoint.url, body, this.timeoutMs);
      })().catch(() => undefined);
    }
  }

  /** The first RPC (in the given order) that is not paused. */
  private pick(now: number): Endpoint | undefined {
    return this.endpoints.find((endpoint) => endpoint.pausedUntil <= now);
  }

  private async postTo(endpoint: Endpoint, body: string, sending = false): Promise<HttpResponse | Unanswered> {
    let response: HttpResponse;
    try {
      response = await this.post(endpoint.url, body, this.timeoutMs);
    } catch (error) {
      return new Unanswered(
        makeError(`RPC ${hostOf(endpoint.url)} nicht erreichbar: ${redact((error as Error).message, endpoint.url)}`, 'NETWORK_ERROR', {
          event: 'request',
        }),
      );
    }
    // rate limit, timeout of a gateway, overloaded or broken node: another RPC may answer
    if (response.status === 429 || response.status === 408 || response.status >= 500) {
      return new Unanswered(httpError(endpoint.url, response.status), response.status);
    }
    // (whatever a node says to a signed transaction goes to the sender: only it knows whether it may have arrived)
    const trouble = sending ? undefined : troubleOf(response, body);
    if (trouble) {
      const error = makeError(`RPC ${hostOf(endpoint.url)} ${redact(trouble, endpoint.url)}`, 'SERVER_ERROR', { request: undefined as never, response: undefined as never, info: { status: response.status } });
      return new Unanswered(error, undefined, redact(trouble, endpoint.url));
    }
    return response;
  }

  /** A backup RPC (or the first one, if it did not answer when the app connected) is used only for the same chain: asked once, however many requests wait for it. */
  private check(endpoint: Endpoint): Promise<boolean> {
    endpoint.checking ??= this.rightChain(endpoint).finally(() => (endpoint.checking = undefined));
    return endpoint.checking;
  }

  private async rightChain(endpoint: Endpoint): Promise<boolean> {
    let actual: bigint;
    try {
      actual = await fetchChainId(endpoint.url, this.post);
    } catch {
      endpoint.pausedUntil = Date.now() + FAILURE_PAUSE_MS;
      return false;
    }
    endpoint.checked = actual === this.chainIdValue;
    if (!endpoint.checked) endpoint.pausedUntil = Date.now() + WRONG_CHAIN_PAUSE_MS;
    return endpoint.checked;
  }

  private note(from: Endpoint, to: Endpoint, why: Unanswered): void {
    const now = Date.now();
    if (to.noteAt !== undefined && now - to.noteAt < SWITCH_NOTE_MS) return;
    to.noteAt = now;
    const reason = why.status === 429 ? 'begrenzt die Anfragen (HTTP 429)' : why.status ? `antwortet mit HTTP ${why.status}` : why.did ?? 'antwortet nicht';
    this.options.onSwitch?.(
      `RPC ${hostOf(from.url)} ${reason}: Ich frage vorübergehend über ${hostOf(to.url)} und später wieder über ${hostOf(from.url)}.`,
    );
  }
}

/** "12 min", "3 h" */
function ageText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
}

function httpError(url: string, status: number, rpcMessage?: string): Error {
  return makeError(`RPC ${hostOf(url)} antwortet mit HTTP ${status}${rpcMessage ? `: ${rpcMessage}` : ''}`, 'SERVER_ERROR', {
    request: undefined as never,
    response: undefined as never,
    info: rpcMessage ? { status, error: { message: rpcMessage } } : { status },
  });
}

/**
 * The JSON-RPC error message some RPCs send with an HTTP error ("block range greater than 1000 max"), shortened and
 * without the URL's path (it may hold a key).
 */
function rpcErrorMessage(body: string, url: string): string | undefined {
  try {
    const message = (JSON.parse(body) as { error?: { message?: unknown } } | null)?.error?.message;
    return typeof message === 'string' && message.trim() ? redact(message.trim().slice(0, 200), url) : undefined;
  } catch {
    return undefined;
  }
}

function sameRpc(a: string, b: string): boolean {
  return a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase();
}


/** Asks the RPC for its chain id with a plain request, so a wrong URL fails fast and quietly. */
export async function fetchChainId(url: string, post: PostFn): Promise<bigint> {
  let response: HttpResponse;
  try {
    response = await post(url, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }), 15_000);
  } catch (error) {
    throw new Error(`RPC ${hostOf(url)} nicht erreichbar (${redact((error as Error).message, url)}).`);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`RPC ${hostOf(url)} antwortet mit HTTP ${response.status}.`);
  }
  let result: unknown;
  try {
    result = (JSON.parse(response.body) as { result?: unknown }).result;
  } catch {
    // handled below
  }
  if (typeof result !== 'string' || !/^0x[0-9a-f]+$/i.test(result)) throw new Error(`RPC ${hostOf(url)} liefert keine Chain-ID.`);
  return BigInt(result);
}

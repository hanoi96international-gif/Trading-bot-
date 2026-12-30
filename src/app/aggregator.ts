// Swaps through aggregators: the best way over all DEXes of a chain (also over several pools). The app asks every
// aggregator it has (KyberSwap here, Velora in velora.ts) and its own direct pools at once and takes the way that
// brings the most after gas. The route comes from the aggregator's API; before the transaction is signed the app
// decodes it and checks that it is a call of the aggregator's known router with this wallet as the receiver, exactly
// the amount, at least the minimum the user agreed to and no fee taken by anybody.
import { getAddress, isAddress } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { sleep } from '../timers.ts';
import type { ApiRequest } from './device.ts';
import { NoConnectionError } from '../no-connection.ts';
import type { HttpResponse } from './platform.ts';
import { Turns } from './turns.ts';

/** KyberSwap's MetaAggregationRouterV2, the same address on every chain. */
export const KYBER_ROUTER = '0x6131B5fae19EA4f9D964eAc0408E4408b66337b5';
/** How KyberSwap names the gas coin. */
export const KYBER_NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const API = 'https://aggregator-api.kyberswap.com';
const CLIENT_ID = 'conan-money';
const TIMEOUT_MS = 20_000;
/**
 * KyberSwap allows 20 requests in each ten seconds (its answers name the count, 30.12.2026) for everybody behind one
 * internet address, as on a mobile network. Who comes when others have used them up is served a few seconds later, when
 * the next ten begin; asking exactly ten seconds later would meet the same crowd again.
 */
const ALLOWED = 20;
const AGAIN_MS = 3_000;
const TURNS = new Turns(ALLOWED, Date.now, sleep, AGAIN_MS);
/** So long a question waits for its turn; before, KyberSwap's way, often the best, was missing after one refusal. */
const LONGEST_WAIT_MS = 12_000;

/** KyberSwap's names of the chains it serves (HyperEVM, Ink and Robinhood Chain since December 2026, Arc as well). */
const CHAINS: Record<string, string> = {
  '1': 'ethereum',
  '10': 'optimism',
  '56': 'bsc',
  '130': 'unichain',
  '137': 'polygon',
  '8453': 'base',
  '42161': 'arbitrum',
  '43114': 'avalanche',
  '999': 'hyperevm',
  '4663': 'robinhood',
  '5042': 'arc',
  '57073': 'ink',
};

const DESC =
  '(address srcToken,address dstToken,address[] srcReceivers,uint256[] srcAmounts,address[] feeReceivers,uint256[] feeAmounts,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags,bytes permit)';
const routerIface = lazyInterface([
  `function swap((address callTarget,address approveTarget,bytes targetData,${DESC} desc,bytes clientData) execution) payable returns (uint256 returnAmount, uint256 gasUsed)`,
  `function swapSimpleMode(address caller,${DESC} desc,bytes executorData,bytes clientData) returns (uint256 returnAmount, uint256 gasUsed)`,
]);

export class AggregatorError extends Error {}

export type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export type AggregatorId = 'kyberswap' | 'velora';

/** Decimals of the two tokens of a swap (Velora needs them, KyberSwap not). */
export interface SwapDecimals {
  in: number;
  out: number;
}

/** What the trader needs of an aggregator. */
export interface SwapAggregator {
  readonly id: AggregatorId;
  readonly name: string;
  supports(chainId: string): boolean;
  /** The best route for a swap (undefined: no route, or the chain is not served). */
  route(chainId: string, tokenIn: string | undefined, tokenOut: string | undefined, amountIn: bigint, decimals: SwapDecimals): Promise<AggregatorRoute | undefined>;
  /** The transaction of a route, checked against what the user agreed to. */
  build(route: AggregatorRoute, expect: SwapExpectation, slippagePercent: number, deadline: bigint): Promise<AggregatorTx>;
}

export interface AggregatorRoute {
  aggregator: AggregatorId;
  chainId: string;
  amountIn: bigint;
  amountOut: bigint;
  /** Gas units KyberSwap expects. */
  gas: bigint;
  /** The DEXes the route goes through ("uniswap-v3", "aerodrome" …). */
  sources: string[];
  /** KyberSwap's description of the route, sent back to build the transaction. */
  summary: unknown;
}

export interface AggregatorTx {
  to: string;
  data: string;
  value: bigint;
  amountOut: bigint;
  minOut: bigint;
}

export interface SwapExpectation {
  /** undefined: the gas coin. */
  tokenIn?: string;
  tokenOut?: string;
  amountIn: bigint;
  recipient: string;
  /** The least the user agreed to. */
  minOut: bigint;
}

export class KyberClient implements SwapAggregator {
  readonly id = 'kyberswap' as const;
  readonly name = 'KyberSwap';

  constructor(
    private readonly requester: Requester | undefined,
    private readonly turns: Turns = TURNS,
  ) {}

  supports(chainId: string): boolean {
    return this.requester !== undefined && chainId in CHAINS;
  }

  /** The best route for a swap (undefined: KyberSwap has none, or does not serve the chain). */
  async route(chainId: string, tokenIn: string | undefined, tokenOut: string | undefined, amountIn: bigint, _decimals?: SwapDecimals): Promise<AggregatorRoute | undefined> {
    if (!this.supports(chainId)) return undefined;
    const query = new URLSearchParams({ tokenIn: tokenIn ?? KYBER_NATIVE, tokenOut: tokenOut ?? KYBER_NATIVE, amountIn: amountIn.toString() });
    const json = (await this.call({ method: 'GET', url: `${API}/${CHAINS[chainId]}/api/v1/routes?${query}` })) as {
      code?: number;
      data?: { routeSummary?: Record<string, unknown>; routerAddress?: string };
    };
    const summary = json?.data?.routeSummary;
    if (json?.code !== 0 || !summary) return undefined;
    if (!sameAddress(json.data?.routerAddress, KYBER_ROUTER)) throw new AggregatorError('KyberSwap nennt einen unbekannten Router. Abgebrochen.');
    if (!sameAddress(summary.tokenIn, tokenIn ?? KYBER_NATIVE) || !sameAddress(summary.tokenOut, tokenOut ?? KYBER_NATIVE)) return undefined;
    const amountOut = toBigInt(summary.amountOut);
    if (toBigInt(summary.amountIn) !== amountIn || amountOut <= 0n) return undefined;
    return { aggregator: this.id, chainId, amountIn, amountOut, gas: toBigInt(summary.gas), sources: routeSources(summary.route), summary };
  }

  /**
   * The transaction of a route, checked against what the user agreed to. KyberSwap works the minimum out of its
   * newest amount; if that is a little lower than the quote, the slippage is narrowed so that the agreed minimum
   * still holds (if the amount itself is below it, nothing is built).
   */
  async build(route: AggregatorRoute, expect: SwapExpectation, slippagePercent: number, deadline: bigint): Promise<AggregatorTx> {
    let bps = Math.round(slippagePercent * 100);
    for (let attempt = 0; ; attempt++) {
      const tx = await this.buildOnce(route, expect, bps, deadline);
      if (tx.minOut >= expect.minOut) return tx;
      const room = tx.amountOut > expect.minOut ? Number(((tx.amountOut - expect.minOut) * 10_000n) / tx.amountOut) : 0;
      if (room < 1 || attempt >= 2) {
        throw new AggregatorError('Der Kurs ist inzwischen schlechter als das Minimum. Nichts gesendet; bitte neu tauschen.');
      }
      bps = Math.min(bps - 1, room);
    }
  }

  private async buildOnce(route: AggregatorRoute, expect: SwapExpectation, bps: number, deadline: bigint): Promise<AggregatorTx> {
    const json = (await this.call({
      method: 'POST',
      url: `${API}/${CHAINS[route.chainId]}/api/v1/route/build`,
      body: JSON.stringify({
        routeSummary: route.summary,
        sender: expect.recipient,
        recipient: expect.recipient,
        slippageTolerance: bps,
        deadline: Number(deadline),
        source: CLIENT_ID,
      }),
    })) as { code?: number; message?: string; data?: Record<string, unknown> };
    const data = json?.data;
    if (json?.code !== 0 || !data) throw new AggregatorError(`KyberSwap: ${json?.message ?? 'kein Weg mehr'} (bitte neu tauschen).`);
    if (!sameAddress(data.routerAddress, KYBER_ROUTER)) throw new AggregatorError('KyberSwap nennt einen unbekannten Router. Abgebrochen.');
    const calldata = typeof data.data === 'string' ? data.data : '';
    const value = toBigInt(data.transactionValue);
    // the minimum is compared by build(); everything else must match here
    const minOut = checkRouterCall(calldata, value, { ...expect, minOut: 0n });
    return { to: KYBER_ROUTER, data: calldata, value, amountOut: toBigInt(data.amountOut), minOut };
  }

  private async call(request: ApiRequest): Promise<unknown> {
    const { requester } = this;
    if (!requester) throw new AggregatorError('Diese Version der App kann KyberSwap nicht erreichen.');
    let response: HttpResponse;
    try {
      response = await this.turns.take(LONGEST_WAIT_MS, () => requester({ ...request, headers: { 'x-client-id': CLIENT_ID, accept: 'application/json' } }, TIMEOUT_MS));
    } catch (error) {
      throw new AggregatorError(`KyberSwap ist gerade nicht erreichbar (${(error as Error).message ?? error}).`, { cause: error });
    }
    if (turnedAway(response.status)) throw new AggregatorError(`KyberSwap antwortet mit HTTP ${response.status}.`, { cause: new NoConnectionError(`HTTP ${response.status}`) });
    try {
      return JSON.parse(response.body);
    } catch {
      throw new AggregatorError(`KyberSwap hat keine lesbare Antwort geschickt (Status ${response.status}).`);
    }
  }
}

/**
 * Decodes a call of KyberSwap's router and checks it: the tokens, this wallet as the receiver, exactly the amount,
 * no fee receivers, the coin sent only for a swap of the gas coin, and a minimum not below the agreed one.
 * Returns the minimum the router enforces.
 */
export function checkRouterCall(data: string, value: bigint, expect: SwapExpectation): bigint {
  let parsed: ReturnType<typeof routerIface.parseTransaction>;
  try {
    parsed = routerIface.parseTransaction({ data, value });
  } catch {
    parsed = null;
  }
  if (!parsed) throw new AggregatorError('KyberSwap hat eine unbekannte Transaktion geschickt. Abgebrochen.');
  const desc = (parsed.name === 'swap' ? parsed.args[0].desc : parsed.args[1]) as {
    srcToken: string;
    dstToken: string;
    feeReceivers: string[];
    feeAmounts: bigint[];
    dstReceiver: string;
    amount: bigint;
    minReturnAmount: bigint;
  };
  if (!sameAddress(desc.srcToken, expect.tokenIn ?? KYBER_NATIVE) || !sameAddress(desc.dstToken, expect.tokenOut ?? KYBER_NATIVE)) {
    throw new AggregatorError('Die Transaktion von KyberSwap tauscht andere Token. Abgebrochen.');
  }
  if (!sameAddress(desc.dstReceiver, expect.recipient)) throw new AggregatorError('KyberSwap würde an eine andere Adresse auszahlen. Abgebrochen.');
  if (desc.amount !== expect.amountIn) throw new AggregatorError('KyberSwap rechnet mit einem anderen Betrag. Abgebrochen.');
  if (desc.feeReceivers.length > 0 || desc.feeAmounts.some((fee) => fee > 0n)) throw new AggregatorError('KyberSwap will eine Gebühr abziehen. Abgebrochen.');
  if (value !== (expect.tokenIn ? 0n : expect.amountIn)) throw new AggregatorError('KyberSwap will einen anderen Coin-Betrag senden lassen. Abgebrochen.');
  if (desc.minReturnAmount < expect.minOut) {
    throw new AggregatorError('Der Kurs ist inzwischen schlechter als das Minimum. Nichts gesendet; bitte neu tauschen.');
  }
  return desc.minReturnAmount;
}

/** The service did not look at the question (too many of them, or out of order): that is not "no way for this swap". */
export function turnedAway(status: number): boolean {
  return status === 0 || status === 403 || status === 429 || status >= 500;
}

/** The DEXes of a route (KyberSwap's names), each once. */
function routeSources(route: unknown): string[] {
  const out = new Set<string>();
  if (Array.isArray(route)) {
    for (const path of route) {
      if (!Array.isArray(path)) continue;
      for (const hop of path as { exchange?: unknown }[]) if (typeof hop?.exchange === 'string') out.add(hop.exchange);
    }
  }
  return [...out];
}

/** "uniswap-v3" → "Uniswap V3", "aerodrome-slipstream" → "Aerodrome Slipstream". */
export function sourceName(source: string): string {
  return source
    .split(/[-_]/)
    .map((part) => (/^v\d/i.test(part) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

export function sameAddress(a: unknown, b: string): boolean {
  return typeof a === 'string' && isAddress(a) && getAddress(a.toLowerCase()) === getAddress(b.toLowerCase());
}

export function toBigInt(value: unknown): bigint {
  try {
    return value === undefined || value === null || value === '' ? 0n : BigInt(value as string);
  } catch {
    return 0n;
  }
}

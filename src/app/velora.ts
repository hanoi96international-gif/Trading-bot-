// Swaps through Velora (formerly ParaSwap): its API finds the best way over the DEXes of a chain, like KyberSwap. The
// app asks for the generic method of its router (Augustus V6.2, the same address on every chain) only, decodes the
// transaction before it is signed and checks it: the tokens, exactly the amount, this wallet as the receiver, at
// least the agreed minimum, no partner and no fee. Augustus keeps what a swap brings above the quoted amount; the
// user gets the quote (or more than the minimum, if the price moved).
import { lazyInterface } from '../lazy-interface.ts';
import {
  AggregatorError,
  type AggregatorRoute,
  type AggregatorTx,
  type Requester,
  type SwapAggregator,
  type SwapDecimals,
  type SwapExpectation,
  sameAddress,
  toBigInt,
  turnedAway,
} from './aggregator.ts';
import type { ApiRequest } from './device.ts';
import { NoConnectionError } from '../no-connection.ts';
import type { HttpResponse } from './platform.ts';

/** Augustus V6.2: router and spender of the approval, the same address on every chain. */
export const VELORA_AUGUSTUS = '0x6A000F20005980200259B80c5102003040001068';
/** How Velora names the gas coin. */
export const VELORA_NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const API = 'https://api.paraswap.io';
const PARTNER = 'conan-money';
const TIMEOUT_MS = 20_000;
/** Chains of the app Velora serves. */
const CHAINS = new Set(['1', '10', '56', '130', '137', '999', '4663', '8453', '42161', '43114']);
/** Partner fee in basis points, the lowest 14 bits of partnerAndFee; the partner is in its top 160 bits. */
const FEE_MASK = 0x3fffn;

const augustus = lazyInterface([
  'function swapExactAmountIn(address executor,(address srcToken,address destToken,uint256 fromAmount,uint256 toAmount,uint256 quotedAmount,bytes32 metadata,address beneficiary) swapData,uint256 partnerAndFee,bytes permit,bytes executorData) payable returns (uint256 receivedAmount,uint256 paraswapShare,uint256 partnerShare)',
]);

export interface VeloraExpectation extends SwapExpectation {
  /** The amount of the route: Augustus pays at most this (it keeps more), so it must not be lower. */
  quoted: bigint;
}

export class VeloraClient implements SwapAggregator {
  readonly id = 'velora' as const;
  readonly name = 'Velora';

  constructor(private readonly requester: Requester | undefined) {}

  supports(chainId: string): boolean {
    return this.requester !== undefined && CHAINS.has(chainId);
  }

  async route(chainId: string, tokenIn: string | undefined, tokenOut: string | undefined, amountIn: bigint, decimals: SwapDecimals): Promise<AggregatorRoute | undefined> {
    if (!this.supports(chainId)) return undefined;
    const query = new URLSearchParams({
      srcToken: tokenIn ?? VELORA_NATIVE,
      destToken: tokenOut ?? VELORA_NATIVE,
      amount: amountIn.toString(),
      srcDecimals: String(decimals.in),
      destDecimals: String(decimals.out),
      side: 'SELL',
      network: chainId,
      version: '6.2',
      includeContractMethods: 'swapExactAmountIn',
      partner: PARTNER,
    });
    const json = (await this.call({ method: 'GET', url: `${API}/prices/?${query}` })) as { priceRoute?: Record<string, unknown> };
    const route = json?.priceRoute;
    if (!route) return undefined;
    if (!sameAddress(route.contractAddress, VELORA_AUGUSTUS) || !sameAddress(route.tokenTransferProxy, VELORA_AUGUSTUS)) {
      throw new AggregatorError('Velora nennt einen unbekannten Router. Abgebrochen.');
    }
    if (route.contractMethod !== 'swapExactAmountIn') return undefined;
    if (!sameAddress(route.srcToken, tokenIn ?? VELORA_NATIVE) || !sameAddress(route.destToken, tokenOut ?? VELORA_NATIVE)) return undefined;
    const amountOut = toBigInt(route.destAmount);
    if (toBigInt(route.srcAmount) !== amountIn || amountOut <= 0n) return undefined;
    return { aggregator: this.id, chainId, amountIn, amountOut, gas: toBigInt(route.gasCost), sources: routeSources(route.bestRoute), summary: route };
  }

  async build(route: AggregatorRoute, expect: SwapExpectation, _slippagePercent: number, _deadline: bigint): Promise<AggregatorTx> {
    const priceRoute = route.summary as Record<string, unknown>;
    const json = (await this.call({
      method: 'POST',
      url: `${API}/transactions/${route.chainId}?ignoreChecks=true&ignoreGasEstimate=true`,
      body: JSON.stringify({
        srcToken: priceRoute.srcToken,
        destToken: priceRoute.destToken,
        srcAmount: route.amountIn.toString(),
        // the least the user agreed to: Augustus enforces it
        destAmount: expect.minOut.toString(),
        priceRoute,
        userAddress: expect.recipient,
        partner: PARTNER,
        srcDecimals: priceRoute.srcDecimals,
        destDecimals: priceRoute.destDecimals,
      }),
    })) as { to?: unknown; data?: unknown; value?: unknown; error?: unknown };
    if (typeof json?.data !== 'string') {
      throw new AggregatorError(`Velora: ${typeof json?.error === 'string' ? json.error : 'kein Weg mehr'} (bitte neu tauschen).`);
    }
    if (!sameAddress(json.to, VELORA_AUGUSTUS)) throw new AggregatorError('Velora nennt einen unbekannten Router. Abgebrochen.');
    const value = toBigInt(json.value);
    const minOut = checkVeloraCall(json.data, value, { ...expect, quoted: route.amountOut });
    return { to: VELORA_AUGUSTUS, data: json.data, value, amountOut: route.amountOut, minOut };
  }

  private async call(request: ApiRequest): Promise<unknown> {
    if (!this.requester) throw new AggregatorError('Diese Version der App kann Velora nicht erreichen.');
    let response: HttpResponse;
    try {
      response = await this.requester({ ...request, headers: { accept: 'application/json' } }, TIMEOUT_MS);
    } catch (error) {
      throw new AggregatorError(`Velora ist gerade nicht erreichbar (${(error as Error).message ?? error}).`, { cause: error });
    }
    if (turnedAway(response.status)) throw new AggregatorError(`Velora antwortet mit HTTP ${response.status}.`, { cause: new NoConnectionError(`HTTP ${response.status}`) });
    let json: unknown;
    try {
      json = JSON.parse(response.body);
    } catch {
      throw new AggregatorError(`Velora hat keine lesbare Antwort geschickt (Status ${response.status}).`);
    }
    // no route for the pair or the amount: 4xx with an error text
    if (response.status >= 400 && request.method === 'GET') return undefined;
    return json;
  }
}

/**
 * Decodes a call of Augustus V6.2 and checks it: the generic swap, the tokens, exactly the amount, this wallet (or
 * the sender, address 0) as the receiver, a minimum not below the agreed one, the quoted amount of the route, no
 * partner and no fee, no permit, the coin sent only for a swap of the gas coin. Returns the minimum it enforces.
 */
export function checkVeloraCall(data: string, value: bigint, expect: VeloraExpectation): bigint {
  let parsed: ReturnType<typeof augustus.parseTransaction>;
  try {
    parsed = augustus.parseTransaction({ data, value });
  } catch {
    parsed = null;
  }
  if (!parsed) throw new AggregatorError('Velora hat eine unbekannte Transaktion geschickt. Abgebrochen.');
  const swap = parsed.args[1] as {
    srcToken: string;
    destToken: string;
    fromAmount: bigint;
    toAmount: bigint;
    quotedAmount: bigint;
    beneficiary: string;
  };
  const partnerAndFee = parsed.args[2] as bigint;
  const permit = parsed.args[3] as string;
  if (!sameAddress(swap.srcToken, expect.tokenIn ?? VELORA_NATIVE) || !sameAddress(swap.destToken, expect.tokenOut ?? VELORA_NATIVE)) {
    throw new AggregatorError('Die Transaktion von Velora tauscht andere Token. Abgebrochen.');
  }
  if (!sameAddress(swap.beneficiary, expect.recipient) && !sameAddress(swap.beneficiary, '0x0000000000000000000000000000000000000000')) {
    throw new AggregatorError('Velora würde an eine andere Adresse auszahlen. Abgebrochen.');
  }
  if (swap.fromAmount !== expect.amountIn) throw new AggregatorError('Velora rechnet mit einem anderen Betrag. Abgebrochen.');
  if (partnerAndFee >> 96n !== 0n || (partnerAndFee & FEE_MASK) !== 0n) throw new AggregatorError('Velora will eine Gebühr abziehen. Abgebrochen.');
  if (permit !== '0x') throw new AggregatorError('Velora will eine Unterschrift (Permit) mitsenden. Abgebrochen.');
  if (value !== (expect.tokenIn ? 0n : expect.amountIn)) throw new AggregatorError('Velora will einen anderen Coin-Betrag senden lassen. Abgebrochen.');
  if (swap.toAmount < expect.minOut) throw new AggregatorError('Der Kurs ist inzwischen schlechter als das Minimum. Nichts gesendet; bitte neu tauschen.');
  if (swap.quotedAmount < expect.quoted) throw new AggregatorError('Velora rechnet mit einem schlechteren Kurs als angezeigt. Nichts gesendet; bitte neu tauschen.');
  return swap.toAmount;
}

/** The DEXes of Velora's route, each once. */
function routeSources(bestRoute: unknown): string[] {
  const out = new Set<string>();
  if (Array.isArray(bestRoute)) {
    for (const route of bestRoute as { swaps?: { swapExchanges?: { exchange?: unknown }[] }[] }[]) {
      for (const swap of route?.swaps ?? []) for (const hop of swap?.swapExchanges ?? []) if (typeof hop?.exchange === 'string') out.add(hop.exchange);
    }
  }
  return [...out];
}

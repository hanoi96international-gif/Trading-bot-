// Swapping on Solana over several sources: Jupiter (aggregator of most DEXes), Raydium's own router and Relay. All
// are asked at once, the most tokens win. Before signing, every transaction is checked (it pays from this wallet,
// needs no other signer, calls only the known programs of its source) and simulated on the chain: the wallet's
// accounts afterwards must show at most the amount spent, at least the minimum received, no new delegate or owner.
import { formatUnits } from 'ethers';
import { decodeBase64, encodeBase58, encodeBase64 } from '../solana/base.ts';
import { SolanaGuardError, checkMessage, checkSimulation, messageFee } from '../solana/guard.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  MEMO_PROGRAM,
  MEMO_PROGRAM_V1,
  NATIVE_SOL,
  RELAY_SOLANA_CHAIN_ID,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  parseTokenAccount,
} from '../solana/programs.ts';
import { SolanaSendError, sendAndConfirm } from '../solana/rpc.ts';
import { type RfqDeal, type RfqOrder, SolanaRfqError, checkRfqMessage, parseRfqOrder, withAmountOut } from '../solana/rfq.ts';
import {
  type Instruction,
  type ParsedTransaction,
  compileV0Message,
  parseLookupTable,
  parseTransaction,
  serializeTransaction,
  transactionId,
  unsignedTransaction,
  MAX_TRANSACTION_BYTES,
} from '../solana/tx.ts';
import { sleep } from '../timers.ts';
import { NoConnectionError, busyCause, isSilentService } from '../no-connection.ts';
import { SOLANA_RELAY_ID } from '../chains.ts';
import { reasonOf } from '../readable.ts';
import { isSilence, silence } from './chain-error.ts';
import type { Requester } from './relay.ts';
import { type RelayClient, type RelaySolanaStep, relaySolanaStep } from './relay.ts';
import { JUPITER_API, type SolanaHolding, type SolanaWallet, simulationText } from './solana-wallet.ts';

export const RAYDIUM_TRADE_API = 'https://transaction-v1.raydium.io';
export const RAYDIUM_API = 'https://api-v3.raydium.io';
const TIMEOUT_MS = 25_000;
export const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
export const RAYDIUM_ROUTER = 'routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS';
/** Relay's deposit program on Solana (bridge and swaps start with a deposit there). */
export const RELAY_DEPOSIT_PROGRAM = '99vQwtBwYtrqqD9YSXbdum3KBdxPAVxYTaQ3cfnJSrN2';
const BASE_PROGRAMS = [SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, MEMO_PROGRAM, MEMO_PROGRAM_V1];
/** Programs each source may call directly (what they call inside is up to these audited routers). */
export const SOURCE_PROGRAMS: Record<Exclude<SolanaSwapSource, 'traders'>, ReadonlySet<string>> = {
  jupiter: new Set([...BASE_PROGRAMS, JUPITER_PROGRAM]),
  raydium: new Set([...BASE_PROGRAMS, RAYDIUM_ROUTER]),
  relay: new Set([...BASE_PROGRAMS, JUPITER_PROGRAM, RELAY_DEPOSIT_PROGRAM]),
};
/** Highest priority fee the app lets Jupiter set (0,001 SOL). */
const JUPITER_MAX_PRIORITY_LAMPORTS = 1_000_000;
/** Cap of what a swap may cost in SOL beyond the amount: fee and up to three new token accounts (Token-2022 ones are bigger). */
const MAX_ACCOUNT_RENT = 9_000_000n;

/** `traders`: a market maker's fixed price over Jupiter (src/solana/rfq.ts). */
export type SolanaSwapSource = 'jupiter' | 'raydium' | 'relay' | 'traders';
export const SOURCE_NAMES: Record<SolanaSwapSource, string> = { jupiter: 'Jupiter', raydium: 'Raydium', relay: 'Relay', traders: 'Händler' };
/** Jupiter's other ways, left out when only the traders are asked. */
const POOL_ROUTERS = 'metis,iris,dflow,okx';
/** A trader's trade is known by the wallet's own signature until it is found on the chain (see `SolanaTrader.find`). */
export const OWN_SIGNATURE = 'rfq:';
/** The answer to a signed offer comes once it is settled. */
const EXECUTE_TIMEOUT_MS = 60_000;
/** An offer is dead this long after its end (the chain's clock runs a little behind). */
const AFTER_EXPIRY_MS = 20_000;

export class SolanaSwapError extends Error {
  /** Nobody else trades the token and the traders are closed right now (the US exchange is). */
  closed?: boolean;
}

/** No way passed its check, the chain refused the swap, or the trader's offer did not come about: nothing was swapped. `sources`: those that were tried. */
export class SolanaRefusedError extends SolanaSwapError {
  constructor(
    message: string,
    readonly sources: readonly SolanaSwapSource[],
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export interface SolanaSwapQuote {
  source: SolanaSwapSource;
  outAmount: bigint;
  minOut: bigint;
  priceImpactPct?: number;
  /** DEXes of the route ("Orca, Raydium CLMM"). */
  route?: string;
  /** Traders: what both sides are worth at the market (dollars). A token without a pool has no other good price. */
  usd?: { in: number; out: number };
  /** What the source needs to build the transaction. */
  data: unknown;
}

export interface SolanaSwapPlan {
  input: { mint: string; symbol: string; decimals: number; amount: bigint; uiMultiplier?: number; usd?: number };
  /** `uiMultiplier`: shown amount = amount × this (scaled Token-2022 mint, xStocks); the price is per shown token. */
  output: { mint: string; symbol: string; decimals: number; program: string; uiMultiplier?: number; usdPrice?: number };
  slippageBps: number;
  /** Successful quotes, the most tokens first. */
  quotes: SolanaSwapQuote[];
  /** The way somebody chose instead of the best one: it alone is taken then. */
  chosen?: SolanaSwapSource;
  /** `silent`: it gave no answer (not a "no"). */
  failed: { source: SolanaSwapSource; reason: string; silent?: true }[];
  at: number;
}

/** The way a plan takes: the one chosen, else the best. */
export const takenQuote = (plan: Pick<SolanaSwapPlan, 'quotes' | 'chosen'>): SolanaSwapQuote => plan.quotes.find((quote) => quote.source === plan.chosen) ?? plan.quotes[0]!;

export interface SolanaSwapResult {
  signature: string;
  source: SolanaSwapSource;
  /** Received (raw), as the simulation showed it. */
  received: bigint;
  /** SOL paid beyond the amount: fee and new accounts (lamports). */
  costLamports: bigint;
}

const apiMint = (mint: string) => (mint === NATIVE_SOL ? WSOL_MINT : mint);
const relayCurrency = (mint: string) => (mint === NATIVE_SOL || mint === WSOL_MINT ? SYSTEM_PROGRAM : mint);

function bigintOf(value: unknown): bigint | undefined {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  return undefined;
}

export function parseJupiterQuote(json: unknown): SolanaSwapQuote {
  const quote = json as { outAmount?: unknown; otherAmountThreshold?: unknown; priceImpactPct?: unknown; routePlan?: { swapInfo?: { label?: string } }[]; error?: string };
  const outAmount = bigintOf(quote.outAmount);
  const minOut = bigintOf(quote.otherAmountThreshold);
  if (outAmount === undefined || minOut === undefined) throw new SolanaSwapError(quote.error ?? 'kein Angebot');
  const labels = [...new Set((quote.routePlan ?? []).map((step) => step.swapInfo?.label).filter((label): label is string => !!label))];
  const impact = Number(quote.priceImpactPct);
  return { source: 'jupiter', outAmount, minOut, priceImpactPct: Number.isFinite(impact) ? impact * 100 : undefined, route: labels.join(', ') || undefined, data: json };
}

export function parseRaydiumQuote(json: unknown): SolanaSwapQuote {
  const answer = json as { success?: boolean; msg?: string; data?: { outputAmount?: unknown; otherAmountThreshold?: unknown; priceImpactPct?: unknown; routePlan?: unknown[] } };
  const outAmount = bigintOf(answer.data?.outputAmount);
  const minOut = bigintOf(answer.data?.otherAmountThreshold);
  if (!answer.success || outAmount === undefined || minOut === undefined) throw new SolanaSwapError(answer.msg ?? 'kein Angebot');
  const impact = Number(answer.data?.priceImpactPct);
  const hops = answer.data?.routePlan?.length ?? 1;
  return { source: 'raydium', outAmount, minOut, priceImpactPct: Number.isFinite(impact) ? impact : undefined, route: hops > 1 ? `${hops} Pools` : '1 Pool', data: json };
}

/** Relay's quote with Solana as origin: one transaction step made of instructions (and lookup tables). */
export function parseRelaySolanaQuote(
  json: unknown,
  wallet: string,
): { outAmount: bigint; minOut: bigint; instructions: Instruction[]; tables: string[]; requestId?: string } {
  const quote = json as { message?: string; requestId?: unknown; steps?: unknown; details?: { currencyOut?: { amount?: unknown; minimumAmount?: unknown } } };
  if (!Array.isArray(quote.steps)) throw new SolanaSwapError(quote.message ?? 'Relay liefert keinen Weg.');
  const step = relaySolanaStep(quote.steps, wallet);
  const outAmount = bigintOf(quote.details?.currencyOut?.amount);
  const minOut = bigintOf(quote.details?.currencyOut?.minimumAmount);
  if (outAmount === undefined || minOut === undefined) throw new SolanaSwapError('Relay nennt keinen Betrag.');
  return { outAmount, minOut, ...step, requestId: step.requestId ?? (typeof quote.requestId === 'string' ? quote.requestId : undefined) };
}

export class SolanaTrader {
  constructor(
    private readonly wallet: SolanaWallet,
    private readonly requester: Requester | undefined,
    private readonly relay: RelayClient,
    /** Pause between two looks for a trader's trade on the chain. */
    private readonly settleEveryMs = 2_500,
  ) {}

  get available(): boolean {
    return this.requester !== undefined;
  }

  private async api(method: 'GET' | 'POST', url: string, body?: unknown): Promise<unknown> {
    if (!this.requester) throw new SolanaSwapError('Diese App-Version kann nicht tauschen. Bitte die App aktualisieren.');
    const response = await this.requester({ method, url, body: body === undefined ? undefined : JSON.stringify(body) }, TIMEOUT_MS);
    // (busy or in trouble: its own words are English and say no more than the code)
    const trouble = busyCause(response.status);
    if (trouble.cause) throw new SolanaSwapError(`HTTP ${response.status}`, trouble);
    let json: unknown;
    try {
      json = JSON.parse(response.body);
    } catch {
      throw new SolanaSwapError(`HTTP ${response.status}`);
    }
    if (response.status !== 200) {
      const message = (json as { message?: string; error?: string; msg?: string }) ?? {};
      throw new SolanaSwapError(message.message ?? message.error ?? message.msg ?? `HTTP ${response.status}`);
    }
    return json;
  }

  /** Asks all sources at once; throws only if none has an offer. */
  async prepare(input: SolanaHolding, outputMint: string, amount: bigint, slippageBps: number, options: { traders?: boolean } = {}): Promise<SolanaSwapPlan> {
    if (outputMint === input.mint || apiMint(outputMint) === apiMint(input.mint)) throw new SolanaSwapError('Von und Zu sind derselbe Token.');
    if (amount <= 0n) throw new SolanaSwapError('Der Betrag muss größer als 0 sein.');
    if (amount > input.amount) throw new SolanaSwapError('So viel hat die Wallet nicht.');
    const infos = await this.wallet.tokens.info([apiMint(outputMint), apiMint(input.mint)]).catch(() => new Map());
    const outInfo = infos.get(apiMint(outputMint));
    let outProgram = outInfo?.program;
    let outDecimals = outInfo?.decimals;
    if (outputMint === NATIVE_SOL) {
      outProgram = TOKEN_PROGRAM;
      outDecimals = 9;
    }
    let uiMultiplier: number | undefined;
    if (outputMint !== NATIVE_SOL && (outProgram === undefined || outDecimals === undefined || outProgram === TOKEN_2022_PROGRAM)) {
      // Token-2022 (xStocks): the mint also says by what factor wallets show its amounts
      const mint = await this.wallet.rpc.mintInfo(outputMint);
      if (!mint) throw new SolanaSwapError('Diesen Token gibt es auf Solana nicht.');
      outProgram = mint.program;
      outDecimals = mint.decimals;
      uiMultiplier = mint.uiMultiplier;
    }
    const inPrice = infos.get(apiMint(input.mint))?.usdPrice;
    const sources: [SolanaSwapSource, () => Promise<SolanaSwapQuote>][] = [
      ['jupiter', () => this.jupiterQuote(input.mint, outputMint, amount, slippageBps)],
      ['raydium', () => this.raydiumQuote(input.mint, outputMint, amount, slippageBps)],
      ['relay', () => this.relayQuote(input.mint, outputMint, amount, slippageBps)],
      // not for the positions' bot: it follows its swaps by their id, which a trader's trade only has afterwards
      ...(options.traders ? ([['traders', () => this.tradersQuote(input.mint, outputMint, amount, slippageBps)]] as [SolanaSwapSource, () => Promise<SolanaSwapQuote>][]) : []),
    ];
    const results = await Promise.allSettled(sources.map(([, ask]) => ask()));
    const quotes: SolanaSwapQuote[] = [];
    const failed: SolanaSwapPlan['failed'] = [];
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') quotes.push(result.value);
      else failed.push({ source: sources[i][0], reason: shortReason(result.reason), ...(isSilentService(result.reason) ? { silent: true as const } : {}) });
    });
    if (!quotes.length) {
      const closed = results.some((result) => result.status === 'rejected' && result.reason instanceof SolanaRfqError && result.reason.closed);
      const error = new SolanaSwapError(
        closed
          ? 'Diesen Token kaufen und verkaufen auf Solana nur Händler, und die handeln gerade nicht (nur zu den Zeiten der US-Börse, Mo–Fr etwa 15:30 bis 22 Uhr).'
          : `Kein Angebot. ${failed.map((f) => reasonOf(SOURCE_NAMES[f.source], f.reason)).join(' · ')}`,
        // (one that is silent may have one: nobody knows whether there is a way)
        !closed && results.some((result) => result.status === 'rejected' && isSilentService(result.reason)) ? { cause: new NoConnectionError('nicht jeder Dienst antwortet') } : {},
      );
      if (closed) error.closed = true;
      throw error;
    }
    quotes.sort((a, b) => (a.outAmount === b.outAmount ? 0 : a.outAmount > b.outAmount ? -1 : 1));
    const uiIn = input.amount > 0n ? (input.uiAmount * Number(amount)) / Number(input.amount) : 0;
    // a scaled token (xStocks) shows more than the account holds: the factor from the holding itself
    const plainIn = input.amount > 0n ? Number(formatUnits(input.amount, input.decimals)) : 0;
    const inMultiplier = plainIn > 0 && input.uiAmount > 0 && Math.abs(input.uiAmount / plainIn - 1) > 1e-9 ? input.uiAmount / plainIn : undefined;
    return {
      input: {
        mint: input.mint,
        symbol: input.symbol,
        decimals: input.decimals,
        amount,
        ...(inMultiplier !== undefined ? { uiMultiplier: inMultiplier } : {}),
        usd: inPrice !== undefined ? uiIn * inPrice : undefined,
      },
      output: {
        mint: outputMint,
        symbol: outputMint === NATIVE_SOL ? 'SOL' : (outInfo?.symbol ?? outputMint.slice(0, 4)),
        decimals: outDecimals!,
        program: outProgram!,
        ...(uiMultiplier !== undefined ? { uiMultiplier } : {}),
        usdPrice: outInfo?.usdPrice,
      },
      slippageBps,
      quotes,
      failed,
      at: Date.now(),
    };
  }

  /** What one whole token brings in another one when 1,000 of it are sold right now (over Jupiter's best way). */
  async rate(input: { mint: string; decimals: number }, output: { mint: string; decimals: number }): Promise<number> {
    const quote = await this.jupiterQuote(input.mint, output.mint, 1_000n * 10n ** BigInt(input.decimals), 50);
    return Number(quote.outAmount) / 10 ** output.decimals / 1_000;
  }

  private async jupiterQuote(inputMint: string, outputMint: string, amount: bigint, slippageBps: number): Promise<SolanaSwapQuote> {
    const query = new URLSearchParams({
      inputMint: apiMint(inputMint),
      outputMint: apiMint(outputMint),
      amount: amount.toString(),
      slippageBps: String(slippageBps),
      restrictIntermediateTokens: 'true',
    });
    return parseJupiterQuote(await this.api('GET', `${JUPITER_API}/swap/v1/quote?${query}`));
  }

  /** An order at the traders; with `taker` (a wallet that has the amount) it comes with the transaction to sign. */
  private async tradersOrder(inputMint: string, outputMint: string, amount: bigint, taker?: string): Promise<RfqOrder> {
    const query = new URLSearchParams({
      inputMint: apiMint(inputMint),
      outputMint: apiMint(outputMint),
      amount: amount.toString(),
      ...(taker ? { taker } : {}),
      excludeRouters: POOL_ROUTERS,
    });
    try {
      return parseRfqOrder(await this.api('GET', `${JUPITER_API}/ultra/v1/order?${query}`));
    } catch (error) {
      // an error status names the same reasons as an answer without an offer (busy or in trouble is no reason)
      if (error instanceof SolanaSwapError && !(error instanceof SolanaRfqError) && !isSilentService(error)) return parseRfqOrder({ error: error.message });
      throw error;
    }
  }

  private async tradersQuote(inputMint: string, outputMint: string, amount: bigint, slippageBps: number): Promise<SolanaSwapQuote> {
    const order = await this.tradersOrder(inputMint, outputMint, amount);
    // a fixed price; the minimum only counts when a new offer is asked for right before signing
    return { source: 'traders', outAmount: order.outAmount, minOut: (order.outAmount * BigInt(10_000 - slippageBps)) / 10_000n, route: 'fester Preis über Jupiter', ...(order.usd ? { usd: order.usd } : {}), data: undefined };
  }

  private async raydiumQuote(inputMint: string, outputMint: string, amount: bigint, slippageBps: number): Promise<SolanaSwapQuote> {
    const query = new URLSearchParams({
      inputMint: apiMint(inputMint),
      outputMint: apiMint(outputMint),
      amount: amount.toString(),
      slippageBps: String(slippageBps),
      txVersion: 'V0',
    });
    return parseRaydiumQuote(await this.api('GET', `${RAYDIUM_TRADE_API}/compute/swap-base-in?${query}`));
  }

  private async relayQuote(inputMint: string, outputMint: string, amount: bigint, slippageBps: number): Promise<SolanaSwapQuote> {
    const body = {
      user: this.wallet.address,
      recipient: this.wallet.address,
      originChainId: RELAY_SOLANA_CHAIN_ID,
      destinationChainId: RELAY_SOLANA_CHAIN_ID,
      originCurrency: relayCurrency(inputMint),
      destinationCurrency: relayCurrency(outputMint),
      tradeType: 'EXACT_INPUT',
      amount: amount.toString(),
      slippageTolerance: String(slippageBps),
    };
    // (the other sources are there: none of the app's swaps on Solana, by hand or by a bot, goes over Relay while it has
    // trouble on other chains. A list that cannot be read says nothing about that)
    const [json, trouble] = await Promise.all([this.relay.rawQuote(body), this.relay.trouble(SOLANA_RELAY_ID, SOLANA_RELAY_ID).catch(() => undefined)]);
    if (trouble) throw trouble;
    const parsed = parseRelaySolanaQuote(json, this.wallet.address);
    return { source: 'relay', outAmount: parsed.outAmount, minOut: parsed.minOut, route: 'Relay', data: parsed };
  }

  /** Builds the transaction of a quote (fresh blockhash where the app builds it). */
  private async build(quote: SolanaSwapQuote, plan: SolanaSwapPlan): Promise<{ transaction: ParsedTransaction; lastValidBlockHeight: number; order?: RfqOrder }> {
    const address = this.wallet.address;
    if (quote.source === 'traders') {
      const order = await this.tradersOrder(plan.input.mint, plan.output.mint, plan.input.amount, address);
      if (!order.transaction || !order.requestId) throw new SolanaSwapError('Der Händler liefert keine Transaktion.');
      const height = await this.wallet.rpc.blockHeight();
      return { transaction: parseTransaction(decodeBase64(order.transaction)), lastValidBlockHeight: height + 150, order };
    }
    if (quote.source === 'jupiter') {
      const answer = (await this.api('POST', `${JUPITER_API}/swap/v1/swap`, {
        quoteResponse: quote.data,
        userPublicKey: address,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: JUPITER_MAX_PRIORITY_LAMPORTS, priorityLevel: 'high' } },
      })) as { swapTransaction?: string; lastValidBlockHeight?: number };
      if (!answer.swapTransaction || !Number.isInteger(answer.lastValidBlockHeight)) throw new SolanaSwapError('Jupiter liefert keine Transaktion.');
      return { transaction: parseTransaction(decodeBase64(answer.swapTransaction)), lastValidBlockHeight: answer.lastValidBlockHeight! };
    }
    if (quote.source === 'raydium') {
      const fee = (await this.api('GET', `${RAYDIUM_API}/main/auto-fee`).catch(() => undefined)) as { data?: { default?: { h?: number } } } | undefined;
      const unitPrice = Math.min(Math.max(Number(fee?.data?.default?.h) || 10_000, 1_000), 1_000_000);
      const inputIsSol = plan.input.mint === NATIVE_SOL;
      const outputIsSol = plan.output.mint === NATIVE_SOL;
      const holding = this.wallet.known?.holdings.find((entry) => entry.mint === plan.input.mint);
      const answer = (await this.api('POST', `${RAYDIUM_TRADE_API}/transaction/swap-base-in`, {
        computeUnitPriceMicroLamports: String(unitPrice),
        swapResponse: quote.data,
        txVersion: 'V0',
        wallet: address,
        wrapSol: inputIsSol,
        unwrapSol: outputIsSol,
        inputAccount: inputIsSol ? undefined : holding?.accounts[0]?.address,
        outputAccount: undefined,
      })) as { success?: boolean; msg?: string; data?: { transaction?: string }[] };
      if (!answer.success || answer.data?.length !== 1 || !answer.data[0].transaction) {
        throw new SolanaSwapError(answer.msg ?? 'Raydium liefert mehr als eine Transaktion.');
      }
      const height = await this.wallet.rpc.blockHeight();
      // the blockhash Raydium chose is at most this old: valid for 150 blocks after it
      return { transaction: parseTransaction(decodeBase64(answer.data[0].transaction)), lastValidBlockHeight: height + 150 };
    }
    return this.compileRelay(quote.data as RelaySolanaStep);
  }

  /** Relay's instructions as a v0 transaction with a fresh blockhash and its lookup tables read from the chain. */
  private async compileRelay(step: RelaySolanaStep): Promise<{ transaction: ParsedTransaction; lastValidBlockHeight: number }> {
    const tableAccounts = step.tables.length ? await this.wallet.rpc.accounts(step.tables) : [];
    const tables = step.tables.flatMap((table, i) => {
      const parsed = tableAccounts[i] ? parseLookupTable(table, tableAccounts[i]!.data) : undefined;
      return parsed ? [parsed] : [];
    });
    const { blockhash, lastValidBlockHeight } = await this.wallet.rpc.latestBlockhash();
    const message = compileV0Message(this.wallet.address, step.instructions, blockhash, tables);
    const bytes = unsignedTransaction(message);
    if (bytes.length > MAX_TRANSACTION_BYTES) throw new SolanaSwapError('Die Transaktion von Relay wäre zu groß.');
    return { transaction: parseTransaction(bytes), lastValidBlockHeight };
  }

  /**
   * Sends the deposit of a bridge from Solana (Relay's instructions), checked like a swap: only Relay's programs,
   * and in the simulation no more than the amount of the token leaves the wallet (plus fees), nothing else changes.
   * Returns the signature.
   */
  async sendRelayStep(step: RelaySolanaStep, spend: { mint: string; amount: bigint }, onStatus?: (text: string) => void, signed?: (sent: { signature: string; lastValidBlockHeight: number }) => void): Promise<string> {
    onStatus?.('Prüfe die Transaktion von Relay …');
    const built = await this.checkRelayStep(step, spend);
    onStatus?.('Sende an Relay …');
    const bytes = this.wallet.sign(built.transaction);
    signed?.({ signature: transactionId(bytes), lastValidBlockHeight: built.lastValidBlockHeight });
    return sendAndConfirm(this.wallet.rpc, bytes, built.lastValidBlockHeight, onStatus);
  }

  /** Builds Relay's transaction and checks it by simulation (see `sendRelayStep`); sends nothing. */
  async checkRelayStep(step: RelaySolanaStep, spend: { mint: string; amount: bigint }): Promise<{ transaction: ParsedTransaction; lastValidBlockHeight: number; solChange: bigint }> {
    const built = await this.compileRelay(step);
    const address = this.wallet.address;
    const candidates = new Set<string>([associatedTokenAddress(address, WSOL_MINT, TOKEN_PROGRAM)]);
    for (const holding of this.wallet.known?.holdings ?? []) {
      if (holding.mint === NATIVE_SOL) continue;
      for (const account of holding.accounts) candidates.add(account.address);
    }
    try {
      checkMessage(built.transaction.message, address, SOURCE_PROGRAMS.relay);
      const list = await this.wallet.watchList(built.transaction.message, candidates);
      const before = await this.wallet.rpc.accounts(list);
      const unsigned = serializeTransaction(
        built.transaction.signatures.map(() => new Uint8Array(64)),
        built.transaction.messageBytes,
      );
      const simulation = await this.wallet.rpc.simulate(unsigned, list);
      if (simulation.err) throw new SolanaSwapError(`Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
      const networkFee = messageFee(built.transaction.message);
      const result = checkSimulation(list, before, simulation.accounts, {
        owner: address,
        programs: SOURCE_PROGRAMS.relay,
        spend: { mint: spend.mint === NATIVE_SOL ? undefined : spend.mint, amount: spend.amount },
        maxSolCost: networkFee + MAX_ACCOUNT_RENT,
        networkFee,
      });
      return { ...built, solChange: result.solChange };
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaSwapError(error.message);
      throw error;
    }
  }

  /**
   * Accounts the check may watch: its accounts of both tokens and all other token accounts it holds (the wallet
   * itself comes first in `watchList`, which keeps only those the transaction can write).
   */
  private candidates(plan: SolanaSwapPlan): Set<string> {
    const address = this.wallet.address;
    const list = new Set<string>([associatedTokenAddress(address, WSOL_MINT, TOKEN_PROGRAM)]);
    if (plan.output.mint !== NATIVE_SOL) list.add(associatedTokenAddress(address, plan.output.mint, plan.output.program));
    for (const holding of this.wallet.known?.holdings ?? []) {
      if (holding.mint === NATIVE_SOL) continue;
      for (const account of holding.accounts) list.add(account.address);
    }
    return list;
  }

  /** Builds, checks and simulates one quote; returns what it would do. */
  async check(
    quote: SolanaSwapQuote,
    plan: SolanaSwapPlan,
  ): Promise<{ transaction: ParsedTransaction; lastValidBlockHeight: number; received: bigint; costLamports: bigint; order?: RfqOrder; expireAt?: number }> {
    const built = await this.build(quote, plan);
    const address = this.wallet.address;
    const traders = quote.source === 'traders';
    let deal: RfqDeal | undefined;
    try {
      if (quote.source === 'traders') deal = await this.checkTraders(built.transaction, quote, plan);
      else checkMessage(built.transaction.message, address, SOURCE_PROGRAMS[quote.source]);
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaSwapError(error.message);
      throw error;
    }
    const watched = await this.wallet.watchList(built.transaction.message, this.candidates(plan));
    const before = await this.wallet.rpc.accounts(watched);
    const simulated = (messageBytes: Uint8Array) =>
      this.wallet.rpc.simulate(
        serializeTransaction(
          built.transaction.signatures.map(() => new Uint8Array(64)),
          messageBytes,
        ),
        watched,
      );
    let simulation = await simulated(built.transaction.messageBytes);
    let minimum = quote.minOut;
    if (simulation.err && deal) {
      // the trader does not have it in stock and gets it after the signature: looked at with what is there (or none).
      // The real one stays all or nothing: without its token the trader's part fails, and with it the payment
      const [account] = await this.wallet.rpc.accounts([deal.stock]);
      const there = account ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
      const smaller = there < deal.out ? withAmountOut(built.transaction.messageBytes, plan.input.amount, deal.out, there) : undefined;
      if (smaller) {
        simulation = await simulated(smaller);
        minimum = there;
      }
    }
    if (simulation.err) throw new SolanaSwapError(`Simulation scheitert: ${simulationText(simulation.err, simulation.logs)}`);
    const inputIsSol = plan.input.mint === NATIVE_SOL;
    // a trader pays the fee itself
    const networkFee = traders ? 0n : messageFee(built.transaction.message);
    let result: ReturnType<typeof checkSimulation>;
    try {
      result = checkSimulation(watched, before, simulation.accounts, {
        owner: address,
        programs: quote.source === 'traders' ? new Set() : SOURCE_PROGRAMS[quote.source],
        spend: { mint: inputIsSol ? undefined : plan.input.mint, amount: plan.input.amount },
        receive: { mint: plan.output.mint === NATIVE_SOL ? undefined : plan.output.mint, minimum },
        maxSolCost: networkFee + MAX_ACCOUNT_RENT,
        networkFee,
      });
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaSwapError(error.message);
      throw error;
    }
    const spentSol = inputIsSol ? plan.input.amount : 0n;
    const received =
      plan.output.mint === NATIVE_SOL ? result.solChange + spentSol + networkFee : (result.tokenChanges.get(plan.output.mint) ?? 0n);
    const costLamports = -(result.solChange + spentSol) + (plan.output.mint === NATIVE_SOL ? received : 0n);
    return {
      transaction: built.transaction,
      lastValidBlockHeight: built.lastValidBlockHeight,
      // a trader's price is fixed: exactly this arrives, or nothing happens
      received: deal?.out ?? received,
      costLamports: costLamports > 0n ? costLamports : 0n,
      ...(built.order ? { order: built.order, expireAt: deal?.expireAt } : {}),
    };
  }

  /** The offer is exactly what it says (src/solana/rfq.ts). */
  private async checkTraders(transaction: ParsedTransaction, quote: SolanaSwapQuote, plan: SolanaSwapPlan): Promise<RfqDeal> {
    const inputNative = plan.input.mint === NATIVE_SOL;
    const program = inputNative ? TOKEN_PROGRAM : (await this.wallet.rpc.mintInfo(plan.input.mint))?.program;
    if (!program) throw new SolanaSwapError('Der Token zum Zahlen ließ sich nicht lesen.');
    return checkRfqMessage(transaction.message, {
      owner: this.wallet.address,
      input: { mint: apiMint(plan.input.mint), program, native: inputNative, amount: plan.input.amount },
      output: { mint: apiMint(plan.output.mint), program: plan.output.program, native: plan.output.mint === NATIVE_SOL, minimum: quote.minOut },
      accounts: this.candidates(plan),
      tables: await this.wallet.lookupTables(transaction.message),
      now: Math.floor(Date.now() / 1000),
    });
  }

  /**
   * Hands the offer, signed by this wallet, back to Jupiter: the trader signs last and it goes out. Its id is known only
   * then. Without a clear answer the chain decides: after the offer's end it cannot be settled any more. Returns the
   * id, or undefined when nothing was traded.
   */
  private async settleTraders(signed: Uint8Array, own: string, order: RfqOrder, expireAt: number, onStatus?: (text: string) => void): Promise<string | undefined> {
    let answer: { status?: string; signature?: string } | undefined;
    try {
      const response = await this.requester!({ method: 'POST', url: `${JUPITER_API}/ultra/v1/execute`, body: JSON.stringify({ signedTransaction: encodeBase64(signed), requestId: order.requestId }) }, EXECUTE_TIMEOUT_MS);
      answer = JSON.parse(response.body) as typeof answer;
    } catch {
      // no answer: it may have gone out all the same
    }
    onStatus?.('Warte auf die Bestätigung der Chain …');
    const { rpc } = this.wallet;
    const until = expireAt * 1000 + AFTER_EXPIRY_MS;
    for (let failures = 0; ; ) {
      try {
        const known = answer?.signature ? await rpc.landed(answer.signature) : undefined;
        const found = known ? { signature: answer!.signature!, err: known.err } : await rpc.signedBy(this.wallet.address, own);
        if (found) return found.err ? undefined : found.signature;
        failures = 0;
        if (Date.now() > until) return undefined;
      } catch {
        // the node does not answer: nobody knows yet (a bot looks again later)
        if (Date.now() > until && ++failures > 5) throw new SolanaSwapError('Keine Bestätigung vom Knoten. Bitte im Wallet nachsehen, bevor du es noch einmal versuchst.');
      }
      await sleep(this.settleEveryMs);
    }
  }

  /** What became of a trade with a trader, found by the wallet's own signature (`OWN_SIGNATURE` …). */
  async find(sent: string): Promise<{ signature: string; err: unknown } | undefined> {
    return this.wallet.rpc.signedBy(this.wallet.address, sent.slice(OWN_SIGNATURE.length), 40);
  }

  /**
   * Swaps with the best quote; if its transaction cannot be built or fails the check, the next source whose
   * offer still reaches the shown minimum takes over. A way somebody chose is never changed behind their back.
   */
  async swap(
    plan: SolanaSwapPlan,
    onStatus?: (text: string) => void,
    /** Called with the signed transaction's id just before it goes out (a bot saves it to find it after a restart). */
    onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void,
  ): Promise<SolanaSwapResult> {
    const taken = takenQuote(plan);
    const shownMinimum = taken.minOut;
    const reasons: string[] = [];
    const tried: SolanaSwapSource[] = [];
    // nobody said no to these: the one that builds the transaction, or the chain, did not answer
    const unasked: unknown[] = [];
    for (const quote of taken.source === plan.chosen ? [taken] : plan.quotes) {
      if (quote.outAmount < shownMinimum) break;
      tried.push(quote.source);
      onStatus?.(`Prüfe die Transaktion von ${SOURCE_NAMES[quote.source]} …`);
      let checked: Awaited<ReturnType<SolanaTrader['check']>>;
      try {
        checked = await this.check(quote, plan);
      } catch (error) {
        reasons.push(reasonOf(SOURCE_NAMES[quote.source], shortReason(error)));
        if (isSilence(error)) unasked.push(error);
        continue;
      }
      onStatus?.(`Sende über ${SOURCE_NAMES[quote.source]} …`);
      if (checked.order) {
        const signed = this.wallet.signOwn(checked.transaction);
        const own = encodeBase58(parseTransaction(signed).signatures[1]!);
        onSigned?.({ signature: OWN_SIGNATURE + own, lastValidBlockHeight: checked.lastValidBlockHeight, received: checked.received });
        const signature = await this.settleTraders(signed, own, checked.order, checked.expireAt!, onStatus);
        if (signature) return { signature, source: quote.source, received: checked.received, costLamports: checked.costLamports };
        reasons.push(`${SOURCE_NAMES[quote.source]}: das Angebot kam nicht zustande, es ist nichts abgegangen`);
        continue;
      }
      const signed = this.wallet.sign(checked.transaction);
      onSigned?.({ signature: transactionId(signed), lastValidBlockHeight: checked.lastValidBlockHeight, received: checked.received });
      const signature = await sendAndConfirm(this.wallet.rpc, signed, checked.lastValidBlockHeight, onStatus).catch((error: unknown) => {
        // (it cost its fee: the next one goes out only when somebody or the bot has looked at it again)
        throw error instanceof SolanaSendError && error.refused ? new SolanaRefusedError(`${error.message} Getauscht ist nichts.`, tried) : error;
      });
      return { signature, source: quote.source, received: checked.received, costLamports: checked.costLamports };
    }
    const open = unasked.length === tried.length;
    const what = tried.length > 1 ? (open ? 'Kein Weg ließ sich prüfen' : 'Kein Weg hat die Prüfung bestanden') : open ? 'Der Weg ließ sich nicht prüfen' : 'Der Weg hat die Prüfung nicht bestanden';
    throw new SolanaRefusedError(`${what}, getauscht ist nichts. ${reasons.join(' · ')}`, tried, silence(unasked[0]));
  }
}

export function shortReason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  // what the services call it, in words
  if (/ROUTE_NOT_FOUND|NO_ROUTES?_FOUND|COULD_NOT_FIND_ANY_ROUTE|no routes? found|not find any route/i.test(text)) return 'kein Weg';
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

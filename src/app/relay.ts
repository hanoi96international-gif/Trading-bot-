// Bridge and cross-chain swaps through Relay (relay.link): chains and tokens, a quote with the transactions to
// send, and the status of the transfer. The quote is checked before anything is shown: only plain transactions
// on the chain the money leaves from, sent from this wallet, an approval of exactly the amount to the contract the
// deposit goes to, no more coin than the amount, and the money arrives at the address the user chose.
import { formatUnits, getAddress, getBytes, isAddress } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { SOLANA_RELAY_ID, chainInfo, chainLabel } from '../chains.ts';
import { isSolanaAddress } from '../solana/base.ts';
import type { Instruction } from '../solana/tx.ts';
import type { ApiRequest } from './device.ts';
import { busyCause, silentCause } from '../no-connection.ts';
import type { HttpResponse } from './platform.ts';

export const RELAY_API = 'https://api.relay.link';
/** Relay names the gas coin of every EVM chain with the zero address. */
export const NATIVE = '0x0000000000000000000000000000000000000000';
/** Relay's id of Solana and its name for SOL (the system program). */
export const SOLANA_CHAIN_ID = SOLANA_RELAY_ID;
export const SOLANA_NATIVE = '11111111111111111111111111111111';

/** The gas coin's address on a chain in Relay's words. */
export function nativeOf(chainId: string): string {
  return chainId === SOLANA_CHAIN_ID ? SOLANA_NATIVE : NATIVE;
}

export function isNativeToken(token: { chainId: string; address: string }): boolean {
  return token.address === nativeOf(token.chainId);
}
const TIMEOUT_MS = 25_000;
const CHAINS_TTL_MS = 30 * 60_000;
/** While Relay has chains of the app switched off it is asked this often whether they are back. */
const OFF_TTL_MS = 5 * 60_000;
/**
 * With so many of the app's own chains off at once something has happened at Relay itself (1 January 2027: all of them, after
 * an attack on its own money, then one after the other back on): the app's bots send nothing over it until they are back.
 */
export const MANY_OFF = 3;
const approveIface = lazyInterface(['function approve(address spender, uint256 amount)']);
const APPROVE_SELECTOR = '0x095ea7b3';

/** Why Relay does not take the saved API key: it does not know it, or the key may not be used from here. */
export type RelayKeyProblem = 'unknown' | 'forbidden';

export class RelayError extends Error {
  /** HTTP status of Relay's answer. */
  readonly status?: number;
  /** Relay refused the API key the request carried. */
  readonly key?: RelayKeyProblem;

  constructor(message: string, answer: { status?: number; key?: RelayKeyProblem; cause?: unknown } = {}) {
    super(message, { cause: answer.cause });
    this.status = answer.status;
    this.key = answer.key;
  }
}

export type Requester = (request: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export interface RelayToken {
  chainId: string;
  /** Contract, or NATIVE for the gas coin. */
  address: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  verified?: boolean;
}

export interface RelayChain {
  id: string;
  name: string;
  /** EVM chains and Solana (Relay's other kinds of chains are left out). */
  vm: 'evm' | 'svm';
  gas: RelayToken;
  iconUrl?: string;
  explorerUrl?: string;
  /** Money can leave from this chain (Relay takes deposits there). */
  depositEnabled: boolean;
  /** Relay has switched the chain off for now, both ways. */
  off: boolean;
  /** Tokens Relay shows first on this chain. */
  featured: RelayToken[];
}

export interface BridgeRequest {
  user: string;
  recipient: string;
  fromChainId: string;
  toChainId: string;
  /** NATIVE for the gas coin. */
  fromToken: string;
  toToken: string;
  /** In the smallest unit of the token. */
  amount: bigint;
  /** Percent; undefined: Relay chooses. */
  slippagePercent?: number;
}

export interface BridgeTx {
  kind: 'approve' | 'deposit' | 'swap' | 'other';
  description: string;
  chainId: string;
  to: string;
  data: string;
  value: bigint;
  /** For approvals: whom and how much. */
  approve?: { token: string; spender: string; amount: bigint };
}

export interface BridgeFee {
  label: string;
  amount: string;
  symbol: string;
  usd?: number;
}

export interface BridgeQuote {
  request: BridgeRequest;
  requestId?: string;
  /** Relay's word for the kind: bridge, swap, wrap … */
  operation: string;
  tokenIn: RelayToken;
  tokenOut: RelayToken;
  amountIn: bigint;
  amountOut: bigint;
  /** Least amount that arrives (Relay refunds otherwise). */
  minOut: bigint;
  usdIn?: number;
  usdOut?: number;
  /** Total effect on the value in percent (negative: you get less). */
  impactPercent?: number;
  seconds?: number;
  fees: BridgeFee[];
  txs: BridgeTx[];
  /** Status endpoint (path on the Relay API). */
  statusPath?: string;
  /** From Solana: the instructions of the one transaction (`txs` is empty then). */
  solana?: RelaySolanaStep;
  /** What Relay gives back if it cannot deliver: on the old chain, but WETH comes back as ETH (22.12.2026). */
  refund?: RelayToken;
}

/** Relay's transaction on Solana: instructions and the lookup tables to compile them with. */
export interface RelaySolanaStep {
  instructions: Instruction[];
  tables: string[];
  requestId?: string;
}

export type BridgeState = 'waiting' | 'depositing' | 'pending' | 'submitted' | 'delayed' | 'success' | 'failure' | 'refund' | 'unknown';

export interface BridgeStatus {
  state: BridgeState;
  inTxHashes: string[];
  txHashes: string[];
  details?: string;
  failReason?: string;
}

/** Talks to the Relay API through the device (the page itself may not connect anywhere). */
export class RelayClient {
  private chainList?: { at: number; chains: Promise<RelayChain[]>; ttlMs: number };
  /** The key Relay refused last, and why (another key saved starts anew). */
  private refused?: { key: string; problem: RelayKeyProblem };

  constructor(
    private readonly requester: Requester | undefined,
    private readonly apiKey: () => string | undefined,
  ) {}

  get available(): boolean {
    return this.requester !== undefined;
  }

  /** Why Relay did not take the saved key when it was used last (undefined: it did, or there is none). */
  get keyProblem(): RelayKeyProblem | undefined {
    const key = this.apiKey();
    return key !== undefined && this.refused?.key === key ? this.refused.problem : undefined;
  }

  /**
   * Whether Relay takes an API key, without a quote: /quote/v3 looks at the key before the request, so an empty request
   * comes back for its key (401; 403 for one that may not be used from here) or, with a good key, for what it lacks
   * (400). Throws when there is no clear answer.
   */
  async checkKey(key: string): Promise<'ok' | RelayKeyProblem> {
    const response = await this.send({ method: 'POST', url: `${RELAY_API}/quote/v3`, body: '{}' }, key);
    const { status } = response;
    const result = status === 401 ? 'unknown' : status === 403 ? 'forbidden' : (status >= 200 && status < 300) || status === 400 || status === 422 ? 'ok' : undefined;
    if (!result) throw new RelayError(relayMessage(status, jsonOf(response.body), true), { status });
    if (key === this.apiKey()) this.refused = result === 'ok' ? undefined : { key, problem: result };
    return result;
  }

  /** EVM chains and Solana as Relay serves them, also those it has switched off (cached for a while). */
  chains(): Promise<RelayChain[]> {
    if (!this.chainsFresh) {
      const chains = this.get('/chains').then((raw) => parseChains(raw));
      const list = { at: Date.now(), chains, ttlMs: CHAINS_TTL_MS };
      chains.then(
        (all) => {
          if (ownOff(all).length) list.ttlMs = OFF_TTL_MS;
        },
        () => {
          if (this.chainList === list) this.chainList = undefined;
        },
      );
      this.chainList = list;
    }
    return this.chainList!.chains;
  }

  /** The list of chains is young enough: `chains()` does not ask Relay again. */
  get chainsFresh(): boolean {
    return this.chainList !== undefined && Date.now() - this.chainList.at <= this.chainList.ttlMs;
  }

  /** The next `chains()` asks Relay again. */
  forgetChains(): void {
    this.chainList = undefined;
  }

  /** Before a bot sends money on its own: throws (as for a service that does not answer) while Relay has trouble. */
  async checkCalm(fromChainId: string, toChainId: string): Promise<void> {
    const trouble = await this.trouble(fromChainId, toChainId);
    if (trouble) throw trouble;
  }

  /** What speaks against sending over Relay now: one of the chains, or many of the app's, switched off. */
  async trouble(fromChainId: string, toChainId: string): Promise<RelayError | undefined> {
    const off = ownOff(await this.chains());
    const names = off.map((chain) => ownLabel(chain.id)).join(', ');
    if (off.length >= MANY_OFF) return new RelayError(`Relay hat gerade ${off.length} Chains abgeschaltet (${names}): Dort ist wohl etwas passiert, deshalb geht so lange nichts von selbst über Relay.`, silentCause('abgeschaltet'));
    const hit = off.find((chain) => chain.id === fromChainId || chain.id === toChainId);
    return hit && new RelayError(`Relay hat ${ownLabel(hit.id)} gerade abgeschaltet.`, silentCause('abgeschaltet'));
  }

  /** Tokens on a chain: Relay's list, or those matching a name, symbol or address. */
  async currencies(chainId: string, term = ''): Promise<RelayToken[]> {
    const text = term.trim();
    const body: Record<string, unknown> = { chainIds: [Number(chainId)], limit: 30 };
    if (isAddress(text)) body.address = text.toLowerCase();
    else if (chainId === SOLANA_CHAIN_ID && isSolanaAddress(text)) body.address = text;
    else if (text) body.term = text;
    else body.defaultList = true;
    const raw = await this.post('/currencies/v2', body, this.apiKey());
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry) => {
      const token = parseToken(entry);
      return token && token.chainId === chainId ? [token] : [];
    });
  }

  /** A checked quote with the transactions to send. */
  async quote(request: BridgeRequest): Promise<BridgeQuote> {
    const body: Record<string, unknown> = {
      user: request.user,
      recipient: request.recipient,
      originChainId: Number(request.fromChainId),
      destinationChainId: Number(request.toChainId),
      originCurrency: request.fromToken,
      destinationCurrency: request.toToken,
      amount: request.amount.toString(),
      tradeType: 'EXACT_INPUT',
      refundTo: request.user,
    };
    if (request.slippagePercent !== undefined) body.slippageTolerance = String(Math.round(request.slippagePercent * 100));
    return parseQuote(await this.rawQuote(body), request);
  }

  /**
   * Relay's answer to a request for a quote: /quote/v3 with the saved key, else /quote/v2 (works without one until Relay
   * switches it off on 23.2.2027). A key Relay does not take leaves the bridge working over the older interface for
   * that long; `keyProblem` tells the page.
   */
  async rawQuote(body: Record<string, unknown>): Promise<unknown> {
    const key = this.apiKey();
    if (!key) return this.post('/quote/v2', body, undefined);
    try {
      const raw = await this.post('/quote/v3', body, key);
      this.refused = undefined;
      return raw;
    } catch (error) {
      if (!(error instanceof RelayError) || !error.key) throw error;
      this.refused = { key, problem: error.key };
      try {
        return await this.post('/quote/v2', body, undefined);
      } catch (old) {
        // refused there as well (throttled, switched off): the key is what helps
        throw old instanceof RelayError && [401, 403, 410, 429].includes(old.status ?? 0) ? error : old;
      }
    }
  }

  async status(quote: Pick<BridgeQuote, 'statusPath' | 'requestId'>): Promise<BridgeStatus> {
    const path = quote.statusPath ?? (quote.requestId ? `/intents/status/v3?requestId=${encodeURIComponent(quote.requestId)}` : undefined);
    if (!path) throw new RelayError('Relay hat keine Kennung für den Auftrag geschickt.');
    return parseStatus(await this.get(path));
  }

  private get(path: string): Promise<unknown> {
    return this.call({ method: 'GET', url: RELAY_API + path }, this.apiKey());
  }

  private post(path: string, body: unknown, key: string | undefined): Promise<unknown> {
    return this.call({ method: 'POST', url: RELAY_API + path, body: JSON.stringify(body) }, key);
  }

  private async send(request: ApiRequest, key: string | undefined): Promise<HttpResponse> {
    if (!this.requester) throw new RelayError('Diese Version der App kann Relay nicht erreichen. Bitte die App aktualisieren.');
    const headers: Record<string, string> = { accept: 'application/json' };
    if (key) headers['x-api-key'] = key;
    try {
      return await this.requester({ ...request, headers }, TIMEOUT_MS);
    } catch (error) {
      throw new RelayError(`Relay ist gerade nicht erreichbar (${(error as Error).message ?? error}).`, { cause: error });
    }
  }

  private async call(request: ApiRequest, key: string | undefined): Promise<unknown> {
    const { status, body } = await this.send(request, key);
    const json = jsonOf(body);
    if (status < 200 || status >= 300) {
      const problem = key && (status === 401 || status === 403) ? (status === 401 ? 'unknown' : 'forbidden') : undefined;
      // (a chain that is off is like a service that does not answer: no failure of a bot, and the list is read again)
      const off = (json as { errorCode?: unknown } | undefined)?.errorCode === 'CHAIN_DISABLED';
      if (off) this.forgetChains();
      throw new RelayError(relayMessage(status, json, Boolean(key)), { status, key: problem, ...(off ? silentCause('abgeschaltet') : busyCause(status)) });
    }
    if (json === undefined) throw new RelayError('Relay hat keine lesbare Antwort geschickt.');
    return json;
  }
}

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** What to do about a key Relay does not take, for the dialog and the bridge. */
export const RELAY_KEY_HELP: Record<RelayKeyProblem, string> = {
  unknown: 'Kopier ihn bei dashboard.relay.link noch einmal: Apps → deine App → „API keys“ → Kopier-Symbol neben dem Schlüssel.',
  forbidden: 'In deiner App bei dashboard.relay.link dürfen keine Einschränkungen (IP-Adressen, Webseiten) eingetragen sein.',
};

/** German text for an error answer of the API; `withKey`: the request carried the user's API key. */
export function relayMessage(status: number, json: unknown, withKey = false): string {
  const body = (json ?? {}) as { message?: unknown; errorCode?: unknown };
  const message = typeof body.message === 'string' ? body.message : '';
  const code = typeof body.errorCode === 'string' ? body.errorCode : '';
  if (withKey && status === 401) return `Relay kennt deinen gespeicherten API-Schlüssel nicht. ${RELAY_KEY_HELP.unknown} Dann unter Optionen → Bridge neu eintragen.`;
  if (withKey && status === 403) return `Relay lässt deinen gespeicherten API-Schlüssel hier nicht zu${message ? ` („${message}“)` : ''}. ${RELAY_KEY_HELP.forbidden}`;
  if (status === 401 || status === 403) {
    return 'Relay verlangt einen API-Schlüssel. Trag ihn unter Optionen → Bridge ein (kostenlos bei relay.link).';
  }
  if (status === 410) {
    return 'Relay hat die Bridge ohne API-Schlüssel abgeschaltet. Trag einen Schlüssel unter Optionen → Bridge ein (kostenlos bei relay.link).';
  }
  if (withKey && status === 429) return 'Relay bekommt gerade zu viele Anfragen. Bitte gleich noch einmal versuchen.';
  if (status === 429) {
    return 'Relay bekommt gerade zu viele Anfragen (ohne API-Schlüssel drosselt Relay seit dem 11. Dezember 2026; ein kostenloser Schlüssel unter Optionen → Bridge hilft). Bitte gleich noch einmal versuchen.';
  }
  if (/CHAIN_DISABLED|chain disabled/i.test(code + message)) return 'Relay hat eine der beiden Chains gerade abgeschaltet. Bis Relay sie wieder einschaltet, geht dieser Weg nicht.';
  if (/AMOUNT_TOO_LOW|too low/i.test(code + message)) return 'Der Betrag ist zu klein für diesen Weg (die Gebühren wären höher).';
  if (/INSUFFICIENT_FUNDS|insufficient/i.test(code + message)) return 'Dafür reicht das Guthaben nicht (mit Gebühren).';
  if (/NO_SWAP_ROUTES|NO_QUOTES|ROUTE|no routes/i.test(code + message)) return 'Für dieses Paar hat Relay gerade keinen Weg.';
  if (/UNSUPPORTED|not supported/i.test(code + message)) return `Das unterstützt Relay nicht: ${message || code}`;
  return `Relay: ${message || code || `Fehler ${status}`}`;
}

/** The app's own chains (its networks and Solana) Relay has switched off. */
export function ownOff(chains: readonly RelayChain[]): RelayChain[] {
  return chains.filter((chain) => chain.off && (chainInfo(chain.id) !== undefined || chain.id === SOLANA_CHAIN_ID));
}

const ownLabel = (chainId: string): string => (chainId === SOLANA_CHAIN_ID ? 'Solana' : chainLabel(chainId));

/** EVM chains and Solana in Relay's list, switched off or not. */
export function parseChains(raw: unknown): RelayChain[] {
  const list = (raw as { chains?: unknown })?.chains;
  if (!Array.isArray(list)) throw new RelayError('Relay hat keine Liste der Chains geschickt.');
  const out: RelayChain[] = [];
  for (const entry of list as Record<string, unknown>[]) {
    if (typeof entry?.id !== 'number') continue;
    const id = String(entry.id);
    // EVM chains and Solana; Relay's other chains (Bitcoin, Tron, Eclipse …) need wallets the app does not have
    const vm = entry.vmType === 'evm' ? 'evm' : entry.vmType === 'svm' && id === SOLANA_CHAIN_ID ? 'svm' : undefined;
    if (!vm) continue;
    const currency = (entry.currency ?? {}) as Record<string, unknown>;
    const gas: RelayToken = {
      chainId: id,
      address: nativeOf(id),
      symbol: typeof currency.symbol === 'string' ? currency.symbol : 'ETH',
      name: typeof currency.name === 'string' ? currency.name : undefined,
      decimals: typeof currency.decimals === 'number' ? currency.decimals : 18,
    };
    const featured = Array.isArray(entry.featuredTokens)
      ? (entry.featuredTokens as unknown[]).flatMap((token) => {
          const parsed = parseToken({ ...(token as object), chainId: entry.id });
          return parsed ? [parsed] : [];
        })
      : [];
    out.push({
      id,
      name: String(entry.displayName ?? entry.name ?? id),
      vm,
      gas: featured.find((token) => token.address === gas.address) ?? gas,
      iconUrl: typeof entry.iconUrl === 'string' ? entry.iconUrl : undefined,
      explorerUrl: typeof entry.explorerUrl === 'string' ? entry.explorerUrl : undefined,
      depositEnabled: entry.depositEnabled !== false && entry.disabled !== true,
      off: entry.disabled === true,
      featured,
    });
  }
  return out;
}

export function parseToken(raw: unknown): RelayToken | undefined {
  const entry = raw as Record<string, unknown> | undefined;
  if (!entry || typeof entry.symbol !== 'string' || typeof entry.decimals !== 'number') return undefined;
  const address = typeof entry.address === 'string' ? entry.address : '';
  const chainId = String(entry.chainId);
  const solana = chainId === SOLANA_CHAIN_ID;
  if (solana ? !isSolanaAddress(address) : !isAddress(address)) return undefined;
  const metadata = (entry.metadata ?? {}) as Record<string, unknown>;
  return {
    chainId,
    // base58 on Solana is case-sensitive
    address: solana ? address : address.toLowerCase() === NATIVE ? NATIVE : getAddress(address.toLowerCase()),
    symbol: entry.symbol,
    name: typeof entry.name === 'string' ? entry.name : undefined,
    decimals: entry.decimals,
    logoUrl: typeof metadata.logoURI === 'string' ? metadata.logoURI : undefined,
    verified: typeof metadata.verified === 'boolean' ? metadata.verified : undefined,
  };
}

/** Same address: 0x addresses in any case, Solana's exactly. */
export function sameAddress(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  return a.startsWith('0x') && b.startsWith('0x') ? a.toLowerCase() === b.toLowerCase() : a === b;
}

interface RelayInstructionJson {
  programId?: unknown;
  keys?: { pubkey?: unknown; isSigner?: unknown; isWritable?: unknown }[];
  data?: unknown;
}

/**
 * The one transaction of a quote with Solana as origin. Only the wallet may sign: Relay's instructions name no other
 * signer, so nobody else can add anything to what the app signs.
 */
export function relaySolanaStep(steps: unknown, wallet: string): RelaySolanaStep {
  const list = steps as Record<string, unknown>[];
  const items = Array.isArray(list) && list.length === 1 && list[0]?.kind === 'transaction' ? stepItems(list[0]) : [];
  if (items.length !== 1) throw new RelayError('Relay schlägt auf Solana einen Ablauf vor, den die App nicht kennt.');
  const data = items[0]!.data as { instructions?: unknown; addressLookupTableAddresses?: unknown } | undefined;
  const raw = Array.isArray(data?.instructions) ? (data.instructions as RelayInstructionJson[]) : [];
  if (!raw.length) throw new RelayError('Relay liefert keine Transaktion.');
  const instructions = raw.map((instruction) => {
    if (typeof instruction.programId !== 'string' || !isSolanaAddress(instruction.programId) || !Array.isArray(instruction.keys) || typeof instruction.data !== 'string') {
      throw new RelayError('Relay liefert eine unlesbare Anweisung.');
    }
    const keys = instruction.keys.map((key) => {
      if (typeof key.pubkey !== 'string' || !isSolanaAddress(key.pubkey)) throw new RelayError('Relay liefert eine unlesbare Anweisung.');
      // only the wallet may be a signer: nobody else signs this transaction
      if (key.isSigner === true && key.pubkey !== wallet) throw new RelayError('Relay verlangt eine fremde Unterschrift.');
      return { pubkey: key.pubkey, isSigner: key.isSigner === true, isWritable: key.isWritable === true };
    });
    if (!/^(0x)?([0-9a-fA-F]{2})*$/.test(instruction.data)) throw new RelayError('Relay liefert eine unlesbare Anweisung.');
    return { programId: instruction.programId, keys, data: getBytes(`0x${instruction.data.replace(/^0x/, '')}`) };
  });
  const tables = Array.isArray(data?.addressLookupTableAddresses) ? (data.addressLookupTableAddresses as unknown[]) : [];
  if (!tables.every((table) => typeof table === 'string' && isSolanaAddress(table))) throw new RelayError('Relay nennt unlesbare Lookup-Tabellen.');
  return { instructions, tables: tables as string[], requestId: typeof list[0]!.requestId === 'string' ? list[0]!.requestId : undefined };
}

/** What a step wants signed: /quote/v2 lists it as items, in /quote/v3 each step is one (its data on the step itself). */
function stepItems(step: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(step.items) ? (step.items as Record<string, unknown>[]) : [{ data: step.data, check: step.check, status: step.status }];
}

function bigintOf(value: unknown, what: string): bigint {
  if (value === undefined || value === null || value === '') return 0n;
  try {
    const parsed = BigInt(value as string);
    if (parsed < 0n) throw new Error('negative');
    return parsed;
  } catch {
    throw new RelayError(`Relay hat einen ungültigen Wert geschickt (${what}).`);
  }
}

function numberOf(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(number) ? number : undefined;
}

const FEE_LABELS: Record<string, string> = {
  gas: 'Gas auf der Start-Chain',
  relayer: 'Relay (gesamt)',
  relayerGas: 'davon Gas am Ziel',
  relayerService: 'davon Relay-Gebühr',
  app: 'App-Gebühr',
};

/**
 * Reads and checks a quote of /quote/v2 (steps with items) or /quote/v3 (data on the step). Throws a RelayError
 * when something does not match the request: then nothing is offered for signing.
 */
export function parseQuote(raw: unknown, request: BridgeRequest): BridgeQuote {
  const quote = raw as Record<string, unknown>;
  const details = (quote?.details ?? {}) as Record<string, unknown>;
  const steps = quote?.steps;
  if (!Array.isArray(steps) || steps.length === 0) throw new RelayError('Relay hat keinen Weg geschickt.');
  const currencyIn = (details.currencyIn ?? {}) as Record<string, unknown>;
  const currencyOut = (details.currencyOut ?? {}) as Record<string, unknown>;
  const tokenIn = parseToken(currencyIn.currency);
  const tokenOut = parseToken(currencyOut.currency);
  if (!tokenIn || !tokenOut) throw new RelayError('Relay hat die Token des Auftrags nicht genannt.');
  if (tokenIn.chainId !== request.fromChainId || !sameAddress(tokenIn.address, request.fromToken)) {
    throw new RelayError('Relay nennt einen anderen Token als den, der gesendet werden soll.');
  }
  if (tokenOut.chainId !== request.toChainId || !sameAddress(tokenOut.address, request.toToken)) {
    throw new RelayError('Relay nennt einen anderen Ziel-Token als den gewählten.');
  }
  const amountIn = bigintOf(currencyIn.amount, 'Betrag');
  if (amountIn !== request.amount) throw new RelayError('Relay hat mit einem anderen Betrag gerechnet.');
  const recipient = details.recipient;
  if (recipient !== undefined && !sameAddress(recipient, request.recipient)) {
    throw new RelayError('Relay würde an eine andere Adresse auszahlen als die gewählte. Abgebrochen.');
  }
  const amountOut = bigintOf(currencyOut.amount, 'Ziel-Betrag');
  const minOut = bigintOf(currencyOut.minimumAmount ?? currencyOut.amount, 'Mindestbetrag');
  const fees = parseFees(quote);
  const impact = (details.totalImpact ?? {}) as Record<string, unknown>;
  // v3 names the transfer on the quote, v2 on its steps
  const quoteId = typeof quote.requestId === 'string' ? quote.requestId : undefined;
  const refund = parseToken((details.refundCurrency as { currency?: unknown } | null | undefined)?.currency);
  const base = {
    request,
    operation: typeof details.operation === 'string' ? details.operation : 'bridge',
    tokenIn,
    tokenOut,
    amountIn,
    amountOut,
    minOut,
    usdIn: numberOf(currencyIn.amountUsd),
    usdOut: numberOf(currencyOut.amountUsd),
    impactPercent: numberOf(impact.percent),
    seconds: numberOf(details.timeEstimate),
    fees,
    ...(refund ? { refund } : {}),
  };
  if (request.fromChainId === SOLANA_CHAIN_ID) {
    // what leaves the wallet is checked by simulating the transaction before it is signed (SolanaTrader)
    const step = relaySolanaStep(steps, request.user);
    const requestId = step.requestId ?? quoteId;
    return { ...base, requestId, txs: [], solana: { ...step, requestId }, statusPath: requestId ? `/intents/status/v3?requestId=${encodeURIComponent(requestId)}` : undefined };
  }

  const txs: BridgeTx[] = [];
  let statusPath: string | undefined;
  let requestId: string | undefined;
  for (const step of steps as Record<string, unknown>[]) {
    if (typeof step?.requestId === 'string') requestId ??= step.requestId;
    if (step?.kind !== 'transaction') {
      throw new RelayError('Für diesen Weg verlangt Relay eine Signatur statt einer Transaktion. Das kann die App noch nicht; nimm einen anderen Token.');
    }
    for (const item of stepItems(step)) {
      if (item?.status === 'complete') continue;
      const data = (item?.data ?? {}) as Record<string, unknown>;
      if (!sameAddress(data.from ?? request.user, request.user)) throw new RelayError('Relay hat eine Transaktion eines anderen Absenders geschickt.');
      if (String(data.chainId ?? request.fromChainId) !== request.fromChainId) {
        throw new RelayError('Relay hat eine Transaktion auf einer anderen Chain geschickt.');
      }
      if (typeof data.to !== 'string' || !isAddress(data.to)) throw new RelayError('Relay hat eine Transaktion ohne Ziel geschickt.');
      const calldata = typeof data.data === 'string' && /^0x([0-9a-fA-F]{2})*$/.test(data.data) ? data.data : undefined;
      if (calldata === undefined) throw new RelayError('Relay hat eine Transaktion ohne lesbare Daten geschickt.');
      const id = typeof step.id === 'string' ? step.id : '';
      const tx: BridgeTx = {
        kind: id === 'approve' ? 'approve' : id === 'deposit' ? 'deposit' : id === 'swap' ? 'swap' : 'other',
        description: typeof step.description === 'string' ? step.description : id,
        chainId: request.fromChainId,
        to: getAddress(data.to.toLowerCase()),
        data: calldata,
        value: bigintOf(data.value, 'Wert'),
      };
      if (calldata.slice(0, 10).toLowerCase() === APPROVE_SELECTOR) {
        const [spender, amount] = approveIface.decodeFunctionData('approve', calldata) as unknown as [string, bigint];
        if (!sameAddress(tx.to, request.fromToken)) throw new RelayError('Relay will einen anderen Token freigeben lassen. Abgebrochen.');
        if (amount > request.amount) throw new RelayError('Relay will mehr freigeben lassen als den Betrag. Abgebrochen.');
        tx.kind = 'approve';
        tx.approve = { token: tx.to, spender: getAddress(spender), amount };
      } else if (tx.kind === 'approve') {
        throw new RelayError('Relay hat eine Freigabe in unbekannter Form geschickt. Abgebrochen.');
      }
      const check = item?.check as { endpoint?: unknown } | undefined;
      if (typeof check?.endpoint === 'string' && /^\/intents\/status(\/v\d)?\?requestId=0x[0-9a-fA-F]+$/.test(check.endpoint)) {
        statusPath = check.endpoint;
      }
      txs.push(tx);
    }
  }
  if (txs.length === 0) throw new RelayError('Relay hat keine Transaktion geschickt.');
  // an approval only for a contract the money then goes to, and no more coin than the amount
  for (const tx of txs) {
    if (tx.approve && !txs.some((other) => other !== tx && other.kind !== 'approve' && sameAddress(other.to, tx.approve!.spender))) {
      throw new RelayError('Relay will für einen Vertrag freigeben lassen, an den dann nichts geht. Abgebrochen.');
    }
  }
  const coin = txs.reduce((sum, tx) => sum + tx.value, 0n);
  if (coin > (request.fromToken === NATIVE ? request.amount : 0n)) {
    throw new RelayError('Relay will mehr Coin senden lassen als den Betrag. Abgebrochen.');
  }
  return { ...base, requestId: requestId ?? quoteId, txs, statusPath };
}

/** The costs of /quote/v3 under the names of v2: the gas apart, the others in one currency (a cost has a negative dollar value). */
function parseFeesV3(quote: Record<string, unknown>, rawFees: Record<string, Record<string, unknown> | undefined>, currency: RelayToken): BridgeFee[] {
  const fees: BridgeFee[] = [];
  const amountOf = (value: unknown) => (typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value.replace('-', '')) : 0n);
  const add = (key: string, token: RelayToken, amount: bigint, usd: number | undefined) => {
    if (amount > 0n) fees.push({ label: FEE_LABELS[key]!, amount: formatUnits(amount, token.decimals), symbol: token.symbol, usd: usd === undefined ? undefined : Math.abs(usd) });
  };
  const gas = quote.originGas as Record<string, unknown> | null | undefined;
  const gasToken = parseToken(gas?.currency);
  if (gas && gasToken) add('gas', gasToken, amountOf(gas.amount), numberOf(gas.amountUsd));
  const parts = (['execution', 'platform', 'app'] as const).map((key) => ({ amount: amountOf(rawFees[key]?.amount), usd: numberOf(rawFees[key]?.usd) }));
  const [execution, platform, app] = parts as [(typeof parts)[0], (typeof parts)[0], (typeof parts)[0]];
  const both = execution.usd !== undefined && platform.usd !== undefined ? execution.usd + platform.usd : undefined;
  add('relayer', currency, execution.amount + platform.amount, both);
  add('relayerGas', currency, execution.amount, execution.usd);
  add('relayerService', currency, platform.amount, platform.usd);
  add('app', currency, app.amount, app.usd);
  return fees;
}

function parseFees(quote: Record<string, unknown>): BridgeFee[] {
  const fees: BridgeFee[] = [];
  const rawFees = (quote.fees ?? {}) as Record<string, Record<string, unknown>>;
  // only v3 names one currency for all of them
  const common = parseToken(rawFees.currency);
  if (common) return parseFeesV3(quote, rawFees, common);
  for (const [key, label] of Object.entries(FEE_LABELS)) {
    const fee = rawFees[key];
    const currency = parseToken(fee?.currency);
    if (!fee || !currency) continue;
    const amount = bigintOf(fee.amount, 'Gebühr');
    if (amount === 0n) continue;
    fees.push({ label, amount: formatUnits(amount, currency.decimals), symbol: currency.symbol, usd: numberOf(fee.amountUsd) });
  }
  return fees;
}

export function parseStatus(raw: unknown): BridgeStatus {
  const status = (raw ?? {}) as Record<string, unknown>;
  const known: BridgeState[] = ['waiting', 'depositing', 'pending', 'submitted', 'delayed', 'success', 'failure', 'refund'];
  const state = known.includes(status.status as BridgeState) ? (status.status as BridgeState) : 'unknown';
  const hashes = (value: unknown) => (Array.isArray(value) ? value.filter((hash): hash is string => typeof hash === 'string') : []);
  return {
    state,
    inTxHashes: hashes(status.inTxHashes),
    txHashes: hashes(status.txHashes),
    details: typeof status.details === 'string' ? status.details : undefined,
    // "N/A" and "UNKNOWN" say nothing
    failReason: typeof status.failReason === 'string' && !/^(?:N\/A|UNKNOWN)?$/i.test(status.failReason) ? status.failReason : undefined,
  };
}

/** The transfer is over (arrived, failed or refunded). */
export function isFinal(state: BridgeState): boolean {
  return state === 'success' || state === 'failure' || state === 'refund';
}

export const STATE_TEXT: Record<BridgeState, string> = {
  waiting: 'Relay wartet auf die Einzahlung',
  depositing: 'Einzahlung wird erkannt',
  pending: 'Relay zahlt am Ziel aus',
  submitted: 'Auszahlung gesendet',
  delayed: 'Verzögert, Relay arbeitet weiter daran',
  success: 'Angekommen',
  failure: 'Fehlgeschlagen',
  refund: 'Zurückerstattet',
  unknown: 'Stand unbekannt',
};

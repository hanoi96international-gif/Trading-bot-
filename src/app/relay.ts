// Bridge and cross-chain swaps through Relay (relay.link): chains and tokens, a quote with the transactions to
// send, and the status of the transfer. The quote is checked before anything is shown: only plain transactions
// on the chain the money leaves from, sent from this wallet, an approval of exactly the amount to the contract the
// deposit goes to, no more coin than the amount, and the money arrives at the address the user chose.
import { formatUnits, getAddress, getBytes, isAddress } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { SOLANA_RELAY_ID } from '../chains.ts';
import { isSolanaAddress } from '../solana/base.ts';
import type { Instruction } from '../solana/tx.ts';
import type { ApiRequest } from './device.ts';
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
const CHAINS_TTL_MS = 6 * 3600_000;
const approveIface = lazyInterface(['function approve(address spender, uint256 amount)']);
const APPROVE_SELECTOR = '0x095ea7b3';

export class RelayError extends Error {}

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
  private chainList?: { at: number; chains: Promise<RelayChain[]> };

  constructor(
    private readonly requester: Requester | undefined,
    private readonly apiKey: () => string | undefined,
  ) {}

  get available(): boolean {
    return this.requester !== undefined;
  }

  /** EVM chains and Solana as Relay serves them (cached for hours). */
  chains(): Promise<RelayChain[]> {
    if (!this.chainList || Date.now() - this.chainList.at > CHAINS_TTL_MS) {
      const chains = this.get('/chains').then((raw) => parseChains(raw));
      chains.catch(() => {
        if (this.chainList?.chains === chains) this.chainList = undefined;
      });
      this.chainList = { at: Date.now(), chains };
    }
    return this.chainList.chains;
  }

  /** Tokens on a chain: Relay's list, or those matching a name, symbol or address. */
  async currencies(chainId: string, term = ''): Promise<RelayToken[]> {
    const text = term.trim();
    const body: Record<string, unknown> = { chainIds: [Number(chainId)], limit: 30 };
    if (isAddress(text)) body.address = text.toLowerCase();
    else if (chainId === SOLANA_CHAIN_ID && isSolanaAddress(text)) body.address = text;
    else if (text) body.term = text;
    else body.defaultList = true;
    const raw = await this.post('/currencies/v2', body);
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry) => {
      const token = parseToken(entry);
      return token && token.chainId === chainId ? [token] : [];
    });
  }

  /** A checked quote with the transactions to send. */
  async quote(request: BridgeRequest): Promise<BridgeQuote> {
    const key = this.apiKey();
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
    // v2 works without a key until Relay switches it off; v3 needs one
    const raw = await this.post(key ? '/quote/v3' : '/quote/v2', body);
    return parseQuote(raw, request);
  }

  async status(quote: Pick<BridgeQuote, 'statusPath' | 'requestId'>): Promise<BridgeStatus> {
    const path = quote.statusPath ?? (quote.requestId ? `/intents/status/v3?requestId=${encodeURIComponent(quote.requestId)}` : undefined);
    if (!path) throw new RelayError('Relay hat keine Kennung für den Auftrag geschickt.');
    return parseStatus(await this.get(path));
  }

  private get(path: string): Promise<unknown> {
    return this.call({ method: 'GET', url: RELAY_API + path });
  }

  private post(path: string, body: unknown): Promise<unknown> {
    return this.call({ method: 'POST', url: RELAY_API + path, body: JSON.stringify(body) });
  }

  private async call(request: ApiRequest): Promise<unknown> {
    if (!this.requester) throw new RelayError('Diese Version der App kann Relay nicht erreichen. Bitte die App aktualisieren.');
    const key = this.apiKey();
    const headers: Record<string, string> = { accept: 'application/json' };
    if (key) headers['x-api-key'] = key;
    let response: HttpResponse;
    try {
      response = await this.requester({ ...request, headers }, TIMEOUT_MS);
    } catch (error) {
      throw new RelayError(`Relay ist gerade nicht erreichbar (${(error as Error).message ?? error}).`);
    }
    let json: unknown;
    try {
      json = JSON.parse(response.body);
    } catch {
      json = undefined;
    }
    if (response.status < 200 || response.status >= 300) throw new RelayError(relayMessage(response.status, json));
    if (json === undefined) throw new RelayError('Relay hat keine lesbare Antwort geschickt.');
    return json;
  }
}

/** German text for an error answer of the API. */
export function relayMessage(status: number, json: unknown): string {
  const body = (json ?? {}) as { message?: unknown; errorCode?: unknown };
  const message = typeof body.message === 'string' ? body.message : '';
  const code = typeof body.errorCode === 'string' ? body.errorCode : '';
  if (status === 401 || status === 403) {
    return 'Relay verlangt einen API-Schlüssel. Trag ihn unter Optionen → Bridge ein (kostenlos bei relay.link).';
  }
  if (status === 410) {
    return 'Relay hat die Bridge ohne API-Schlüssel abgeschaltet. Trag einen Schlüssel unter Optionen → Bridge ein (kostenlos bei relay.link).';
  }
  if (status === 429) {
    return 'Relay bekommt gerade zu viele Anfragen (ohne API-Schlüssel drosselt Relay seit dem 11. Dezember 2026; ein kostenloser Schlüssel unter Optionen → Bridge hilft). Bitte gleich noch einmal versuchen.';
  }
  if (/AMOUNT_TOO_LOW|too low/i.test(code + message)) return 'Der Betrag ist zu klein für diesen Weg (die Gebühren wären höher).';
  if (/INSUFFICIENT_FUNDS|insufficient/i.test(code + message)) return 'Dafür reicht das Guthaben nicht (mit Gebühren).';
  if (/NO_SWAP_ROUTES|NO_QUOTES|ROUTE|no routes/i.test(code + message)) return 'Für dieses Paar hat Relay gerade keinen Weg.';
  if (/UNSUPPORTED|not supported/i.test(code + message)) return `Das unterstützt Relay nicht: ${message || code}`;
  return `Relay: ${message || code || `Fehler ${status}`}`;
}

export function parseChains(raw: unknown): RelayChain[] {
  const list = (raw as { chains?: unknown })?.chains;
  if (!Array.isArray(list)) throw new RelayError('Relay hat keine Liste der Chains geschickt.');
  const out: RelayChain[] = [];
  for (const entry of list as Record<string, unknown>[]) {
    if (entry?.disabled === true || typeof entry.id !== 'number') continue;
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
      depositEnabled: entry.depositEnabled !== false,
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
  const list = steps as { kind?: unknown; requestId?: unknown; items?: { data?: { instructions?: unknown; addressLookupTableAddresses?: unknown } }[] }[];
  if (!Array.isArray(list) || list.length !== 1 || list[0]?.kind !== 'transaction' || list[0].items?.length !== 1) {
    throw new RelayError('Relay schlägt auf Solana einen Ablauf vor, den die App nicht kennt.');
  }
  const data = list[0].items[0]?.data;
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
  return { instructions, tables: tables as string[], requestId: typeof list[0].requestId === 'string' ? list[0].requestId : undefined };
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
    const solana = relaySolanaStep(steps, request.user);
    const requestId = solana.requestId;
    return { ...base, requestId, txs: [], solana, statusPath: requestId ? `/intents/status/v3?requestId=${encodeURIComponent(requestId)}` : undefined };
  }

  const txs: BridgeTx[] = [];
  let statusPath: string | undefined;
  let requestId: string | undefined;
  for (const step of steps as Record<string, unknown>[]) {
    if (typeof step?.requestId === 'string') requestId ??= step.requestId;
    if (step?.kind !== 'transaction') {
      throw new RelayError('Für diesen Weg verlangt Relay eine Signatur statt einer Transaktion. Das kann die App noch nicht; nimm einen anderen Token.');
    }
    const items = Array.isArray(step.items) ? (step.items as Record<string, unknown>[]) : [{ data: step.data, check: step.check, status: 'incomplete' }];
    for (const item of items) {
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
  return { ...base, requestId, txs, statusPath };
}

function parseFees(quote: Record<string, unknown>): BridgeFee[] {
  const fees: BridgeFee[] = [];
  const rawFees = (quote.fees ?? {}) as Record<string, Record<string, unknown>>;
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

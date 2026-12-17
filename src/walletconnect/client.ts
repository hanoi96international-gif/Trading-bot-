// WalletConnect v2 (Sign API), the wallet side: the app pairs with a page through the link the page shows
// ("wc:…", copied or scanned), the user approves the session, and the page's wallet requests (transactions,
// signatures) come over the relay of WalletConnect, encrypted end to end. This is how the web app on the iPhone
// (Safari has no wallet of the app) and pages outside the app's browser reach the app's wallet.
//
// Protocol as @walletconnect/sign-client 2.x speaks it (the tests run the official client against this one):
// pairing topic: wc_sessionPropose (answer: our X25519 key), wc_pairingPing, wc_pairingDelete;
// session topic (SHA-256 of the session key): wc_sessionSettle (sent by the wallet), wc_sessionRequest,
// wc_sessionEvent, wc_sessionPing, wc_sessionDelete. Relay: JSON-RPC over a WebSocket (irn_subscribe,
// irn_batchSubscribe, irn_publish, incoming irn_subscription that is acknowledged).
import {
  WalletConnectError,
  deriveSymKey,
  messageHash,
  newKeyPair,
  newSeed,
  open,
  parsePairingUri,
  payloadId,
  relayJwt,
  seal,
  topicOf,
} from './crypto.ts';

export { WalletConnectError } from './crypto.ts';

export const RELAY_URL = 'wss://relay.walletconnect.org';
const STORAGE_KEY = 'walletconnect';

const FIVE_MINUTES = 300;
const ONE_DAY = 86_400;
const SEVEN_DAYS = 7 * ONE_DAY;
const THIRTY_DAYS = 30 * ONE_DAY;

/** Tags and lifetimes (seconds) of the messages, as the official client sends them. */
const RPC = {
  proposeResponse: { tag: 1101, ttl: FIVE_MINUTES },
  proposeReject: { tag: 1120, ttl: FIVE_MINUTES },
  settle: { tag: 1102, ttl: FIVE_MINUTES },
  requestResponse: { tag: 1109, ttl: 3 * FIVE_MINUTES },
  event: { tag: 1110, ttl: FIVE_MINUTES },
  delete: { tag: 1112, ttl: ONE_DAY },
  deleteResponse: { tag: 1113, ttl: ONE_DAY },
  pingResponse: { tag: 1115, ttl: ONE_DAY },
  pairingDeleteResponse: { tag: 1001, ttl: ONE_DAY },
  pairingPingResponse: { tag: 1003, ttl: 30 },
} as const;

/** Error codes of WalletConnect's SDK errors. */
export const WC_USER_REJECTED = 5000;
export const WC_UNSUPPORTED_CHAINS = 5100;
export const WC_UNSUPPORTED_NAMESPACE = 5104;
export const WC_USER_DISCONNECTED = 6000;

export const SOLANA_MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
/** Solana mainnet as older adapters name it (the genesis hash cut to 32 characters). */
export const SOLANA_MAINNET_LEGACY = 'solana:4sGjMW1sUnHzSxGspuhpqLDx6wiyjNtZ';

export const EVM_METHODS = [
  'eth_sendTransaction',
  'personal_sign',
  'eth_signTypedData',
  'eth_signTypedData_v4',
  'eth_sign',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
];
export const EVM_EVENTS = ['chainChanged', 'accountsChanged'];
export const SOLANA_METHODS = [
  'solana_signTransaction',
  'solana_signMessage',
  'solana_signAndSendTransaction',
  'solana_signAllTransactions',
  'solana_getAccounts',
  'solana_requestAccounts',
];

export interface WcMetadata {
  name: string;
  description?: string;
  url: string;
  icons?: string[];
}

export interface WcNamespaceRequest {
  chains?: string[];
  methods?: string[];
  events?: string[];
}

export interface WcNamespace {
  chains: string[];
  methods: string[];
  events: string[];
  accounts: string[];
}

export interface WcProposal {
  id: number;
  pairingTopic: string;
  proposer: { publicKey: string; metadata: WcMetadata };
  requiredNamespaces: Record<string, WcNamespaceRequest>;
  optionalNamespaces: Record<string, WcNamespaceRequest>;
  /** Seconds. */
  expiry: number;
}

export interface WcSession {
  topic: string;
  symKey: string;
  pairingTopic: string;
  peer: WcMetadata;
  peerPublicKey: string;
  namespaces: Record<string, WcNamespace>;
  /** Seconds. */
  expiry: number;
  /** The page confirmed the session. */
  acknowledged: boolean;
  /** Id of our wc_sessionSettle (its answer acknowledges the session). */
  settleId: number;
  createdAt: number;
}

export interface WcRequest {
  id: number;
  topic: string;
  method: string;
  params: unknown;
  /** CAIP-2, e.g. "eip155:8453". */
  chainId: string;
  receivedAt: number;
  /** Seconds; the page gives up after it. */
  expiry: number;
}

interface WcPairing {
  topic: string;
  symKey: string;
  /** Seconds. */
  expiry: number;
  active: boolean;
  peer?: WcMetadata;
}

interface Stored {
  seed: string;
  pairings: WcPairing[];
  sessions: WcSession[];
  proposals: WcProposal[];
  requests: WcRequest[];
  /** Proposals and requests already answered ("topic:id"): a relay may deliver them again (after a restart). */
  handled: string[];
}

/** The part of a WebSocket the client uses (the browser's and the one of the `ws` package fit). */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: unknown) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface WalletConnectHooks {
  storage: { get(key: string): string | undefined; set(key: string, value: string): void; remove(key: string): void };
  /** The project id of WalletConnect (Reown) the relay wants; undefined: not set up. */
  projectId(): string | undefined;
  /** The wallet as pages see it. */
  metadata: WcMetadata;
  relayUrl?: string;
  socket?(url: string): SocketLike;
  /** A page asks for a session. */
  onProposal(proposal: WcProposal): void;
  /** A connected page asks for a transaction or signature. */
  onRequest(request: WcRequest, session: WcSession): void;
  /** Sessions, proposals or the connection changed. */
  onChange(): void;
  log(text: string, warning?: boolean): void;
  now?(): number;
}

type RpcMessage = { id?: number | string; jsonrpc?: string; method?: string; params?: unknown; result?: unknown; error?: { code?: number; message?: string } };

const SOCKET_OPEN = 1;
const RELAY_TIMEOUT_MS = 15_000;
const RECONNECT_MS = [1000, 2000, 5000, 10_000, 30_000];
const SEEN_MAX = 500;
const HANDLED_MAX = 300;

/**
 * Namespaces for a proposal: what the page asked for that the app can do, with the wallet's accounts. Throws a
 * WalletConnectError (with the SDK code in `code`) if the page requires something the app cannot (another chain
 * family, an EVM chain the app does not know).
 */
export function approvedNamespaces(
  proposal: Pick<WcProposal, 'requiredNamespaces' | 'optionalNamespaces'>,
  wallet: { evm?: string; evmChains: string[]; solana?: string },
): Record<string, WcNamespace> {
  interface Asked {
    required: boolean;
    chains: Set<string>;
    requiredChains: Set<string>;
    methods: Set<string>;
    events: Set<string>;
  }
  const asked = new Map<string, Asked>();
  const take = (all: Record<string, WcNamespaceRequest> | undefined, required: boolean) => {
    for (const [key, entry] of Object.entries(all ?? {})) {
      // the key is a family ("eip155") or a chain ("eip155:1")
      const family = key.split(':')[0]!;
      const item = asked.get(family) ?? { required: false, chains: new Set(), requiredChains: new Set(), methods: new Set(), events: new Set() };
      item.required ||= required;
      const chains = key.includes(':') ? [key] : (entry?.chains ?? []);
      for (const chain of chains) {
        if (typeof chain !== 'string') continue;
        item.chains.add(chain);
        if (required) item.requiredChains.add(chain);
      }
      for (const method of entry?.methods ?? []) if (typeof method === 'string') item.methods.add(method);
      for (const event of entry?.events ?? []) if (typeof event === 'string') item.events.add(event);
      asked.set(family, item);
    }
  };
  take(proposal.requiredNamespaces, true);
  take(proposal.optionalNamespaces, false);
  const out: Record<string, WcNamespace> = {};
  for (const [family, item] of asked) {
    const requiredChains = [...item.requiredChains];
    if (family === 'eip155' && wallet.evm) {
      const supported = new Set(wallet.evmChains);
      const missing = requiredChains.filter((chain) => !supported.has(chain));
      if (missing.length) throw codeError(WC_UNSUPPORTED_CHAINS, `Die Seite verlangt Chains, die die App nicht kennt: ${missing.join(', ')}.`);
      let chains = [...item.chains].filter((chain) => supported.has(chain));
      // asked for none the app knows: offer all of the app's (the page switches among them)
      if (!chains.length) chains = [...wallet.evmChains];
      out.eip155 = {
        chains,
        methods: unique([...item.methods, ...EVM_METHODS]),
        events: unique([...item.events, ...EVM_EVENTS]),
        accounts: chains.map((chain) => `${chain}:${wallet.evm}`),
      };
    } else if (family === 'solana' && wallet.solana) {
      const known = [SOLANA_MAINNET, SOLANA_MAINNET_LEGACY];
      const missing = requiredChains.filter((chain) => !known.includes(chain));
      if (missing.length) throw codeError(WC_UNSUPPORTED_CHAINS, `Die Seite verlangt Solana-Netze, die die App nicht kennt: ${missing.join(', ')} (nur Mainnet).`);
      let chains = [...item.chains].filter((chain) => known.includes(chain));
      if (!chains.length) chains = [SOLANA_MAINNET];
      out.solana = {
        chains,
        methods: unique([...item.methods, ...SOLANA_METHODS]),
        events: [...item.events],
        accounts: chains.map((chain) => `${chain}:${wallet.solana}`),
      };
    } else if (item.required) {
      const why =
        family === 'eip155'
          ? 'Die App hat noch keine EVM-Wallet.'
          : family === 'solana'
            ? 'Die App hat noch keine Solana-Wallet (Übersicht → Solana).'
            : `${family} kann die App nicht.`;
      throw codeError(WC_UNSUPPORTED_NAMESPACE, why);
    }
  }
  if (!Object.keys(out).length) {
    // the page named no namespace at all (older pages): the EVM side
    if (!asked.size && wallet.evm) {
      out.eip155 = {
        chains: [...wallet.evmChains],
        methods: [...EVM_METHODS],
        events: [...EVM_EVENTS],
        accounts: wallet.evmChains.map((chain) => `${chain}:${wallet.evm}`),
      };
    } else {
      throw codeError(WC_UNSUPPORTED_NAMESPACE, 'Die Seite möchte nichts, was die Wallet der App kann.');
    }
  }
  return out;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function codeError(code: number, message: string): WalletConnectError {
  return Object.assign(new WalletConnectError(message), { code });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The page's metadata, checked (name and URL are whatever the page says: the app shows them as that). */
function metadataOf(value: unknown): WcMetadata {
  const raw = isRecord(value) ? value : {};
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'Unbekannte Seite';
  const url = typeof raw.url === 'string' ? raw.url.slice(0, 200) : '';
  const icons = Array.isArray(raw.icons) ? raw.icons.filter((icon): icon is string => typeof icon === 'string' && /^https:\/\//.test(icon)).slice(0, 3) : [];
  const description = typeof raw.description === 'string' ? raw.description.slice(0, 200) : undefined;
  return { name, url, icons, ...(description ? { description } : {}) };
}

function namespacesOf(value: unknown): Record<string, WcNamespaceRequest> {
  if (!isRecord(value)) return {};
  const out: Record<string, WcNamespaceRequest> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue;
    const list = (field: unknown) => (Array.isArray(field) ? field.filter((item): item is string => typeof item === 'string') : undefined);
    out[key] = { chains: list(entry.chains), methods: list(entry.methods), events: list(entry.events) };
  }
  return out;
}

export class WalletConnect {
  private state: Stored;
  private socket?: SocketLike;
  private connecting?: Promise<void>;
  private readonly waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private readonly subscribed = new Map<string, string>();
  private readonly seen: string[] = [];
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  /** Why the last connection failed (shown in the app). */
  lastError = '';

  constructor(private readonly hooks: WalletConnectHooks) {
    this.state = this.load();
    this.prune();
  }

  private now(): number {
    return this.hooks.now?.() ?? Date.now();
  }

  private seconds(): number {
    return Math.floor(this.now() / 1000);
  }

  // ---------------------------------------------------------------- state

  private load(): Stored {
    try {
      const parsed = JSON.parse(this.hooks.storage.get(STORAGE_KEY) ?? 'null') as Partial<Stored> | null;
      if (parsed && typeof parsed.seed === 'string' && /^[0-9a-f]{64}$/.test(parsed.seed)) {
        return {
          seed: parsed.seed,
          pairings: Array.isArray(parsed.pairings) ? parsed.pairings : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
          requests: Array.isArray(parsed.requests) ? parsed.requests : [],
          handled: Array.isArray(parsed.handled) ? parsed.handled.filter((entry): entry is string => typeof entry === 'string') : [],
        };
      }
    } catch {
      // unreadable: start over (pages connect again)
    }
    return { seed: newSeed(), pairings: [], sessions: [], proposals: [], requests: [], handled: [] };
  }

  private save(): void {
    this.hooks.storage.set(STORAGE_KEY, JSON.stringify(this.state));
  }

  /** Remembers an answered proposal or request (saved with the next save()). */
  private markHandled(topic: string, id: number): void {
    this.state.handled.push(`${topic}:${id}`);
    if (this.state.handled.length > HANDLED_MAX) this.state.handled.splice(0, this.state.handled.length - HANDLED_MAX);
  }

  private wasHandled(topic: string, id: number): boolean {
    return this.state.handled.includes(`${topic}:${id}`);
  }

  /** Drops what expired: sessions, links nobody used, proposals and requests the page gave up on. */
  private prune(): void {
    const now = this.seconds();
    const before = JSON.stringify(this.state);
    this.state.sessions = this.state.sessions.filter((session) => session.expiry > now);
    const sessionPairings = new Set(this.state.sessions.map((session) => session.pairingTopic));
    this.state.pairings = this.state.pairings.filter((pairing) => pairing.expiry > now || sessionPairings.has(pairing.topic));
    this.state.proposals = this.state.proposals.filter((proposal) => proposal.expiry > now);
    const sessions = new Set(this.state.sessions.map((session) => session.topic));
    this.state.requests = this.state.requests.filter((request) => request.expiry > now && sessions.has(request.topic));
    if (JSON.stringify(this.state) !== before) this.save();
  }

  get sessions(): WcSession[] {
    this.prune();
    return [...this.state.sessions];
  }

  get proposals(): WcProposal[] {
    this.prune();
    return [...this.state.proposals];
  }

  get requests(): WcRequest[] {
    this.prune();
    return [...this.state.requests];
  }

  get connected(): boolean {
    return this.socket?.readyState === SOCKET_OPEN;
  }

  session(topic: string): WcSession | undefined {
    return this.state.sessions.find((session) => session.topic === topic);
  }

  /** Topics the relay must deliver to the app. */
  private topics(): string[] {
    this.prune();
    return [...this.state.pairings.map((pairing) => pairing.topic), ...this.state.sessions.map((session) => session.topic)];
  }

  private keyOf(topic: string): string | undefined {
    return this.state.sessions.find((session) => session.topic === topic)?.symKey ?? this.state.pairings.find((pairing) => pairing.topic === topic)?.symKey;
  }

  /** Everything gone (the wallet was removed): the sessions end at the pages too. */
  async clear(): Promise<void> {
    for (const session of [...this.state.sessions]) {
      await this.disconnect(session.topic).catch(() => undefined);
    }
    this.close();
    this.state = { seed: newSeed(), pairings: [], sessions: [], proposals: [], requests: [], handled: [] };
    this.hooks.storage.remove(STORAGE_KEY);
    this.hooks.onChange();
  }

  // ---------------------------------------------------------------- pairing and sessions

  /** Pairs with the page of a link; its proposal comes over the relay (onProposal). */
  async pair(uri: string): Promise<void> {
    const link = parsePairingUri(uri);
    if (link.expiryTimestamp !== undefined && link.expiryTimestamp <= this.seconds()) {
      throw new WalletConnectError('Der Link ist abgelaufen. Lass die Seite einen neuen zeigen (WalletConnect noch einmal antippen).');
    }
    const known = this.state.pairings.find((pairing) => pairing.topic === link.topic);
    if (!known) {
      this.state.pairings.push({ topic: link.topic, symKey: link.symKey, expiry: link.expiryTimestamp ?? this.seconds() + FIVE_MINUTES, active: false });
      this.save();
    }
    await this.ensureConnected();
    await this.subscribe([link.topic]);
    this.hooks.onChange();
  }

  /** The user agreed: the session starts (answer on the pairing topic, wc_sessionSettle on the new one). */
  async approve(proposal: WcProposal, namespaces: Record<string, WcNamespace>): Promise<WcSession> {
    const pairing = this.state.pairings.find((entry) => entry.topic === proposal.pairingTopic);
    if (!pairing) throw new WalletConnectError('Die Verbindung zur Seite ist abgelaufen. Bitte neu verbinden.');
    const keys = newKeyPair();
    const symKey = deriveSymKey(keys.privateKey, proposal.proposer.publicKey);
    const topic = topicOf(symKey);
    const settleId = payloadId(this.now());
    const session: WcSession = {
      topic,
      symKey,
      pairingTopic: proposal.pairingTopic,
      peer: proposal.proposer.metadata,
      peerPublicKey: proposal.proposer.publicKey,
      namespaces,
      expiry: this.seconds() + SEVEN_DAYS,
      acknowledged: false,
      settleId,
      createdAt: this.now(),
    };
    await this.ensureConnected();
    this.state.sessions.push(session);
    this.state.proposals = this.state.proposals.filter((entry) => entry.id !== proposal.id);
    this.markHandled(proposal.pairingTopic, proposal.id);
    pairing.active = true;
    pairing.peer = proposal.proposer.metadata;
    pairing.expiry = this.seconds() + THIRTY_DAYS;
    this.save();
    await this.subscribe([topic]);
    await this.publish(proposal.pairingTopic, pairing.symKey, { id: proposal.id, jsonrpc: '2.0', result: { relay: { protocol: 'irn' }, responderPublicKey: keys.publicKey } }, RPC.proposeResponse);
    await this.publish(
      topic,
      symKey,
      {
        id: settleId,
        jsonrpc: '2.0',
        method: 'wc_sessionSettle',
        params: {
          relay: { protocol: 'irn' },
          namespaces,
          controller: { publicKey: keys.publicKey, metadata: this.hooks.metadata },
          expiry: session.expiry,
        },
      },
      RPC.settle,
    );
    this.hooks.log(`WalletConnect: verbunden mit ${session.peer.name} (${session.peer.url || 'ohne Adresse'}).`);
    this.hooks.onChange();
    return session;
  }

  async reject(proposal: WcProposal, message = 'Abgelehnt.'): Promise<void> {
    const pairing = this.state.pairings.find((entry) => entry.topic === proposal.pairingTopic);
    this.state.proposals = this.state.proposals.filter((entry) => entry.id !== proposal.id);
    this.markHandled(proposal.pairingTopic, proposal.id);
    this.save();
    this.hooks.onChange();
    if (!pairing) return;
    await this.ensureConnected();
    await this.publish(proposal.pairingTopic, pairing.symKey, { id: proposal.id, jsonrpc: '2.0', error: { code: WC_USER_REJECTED, message } }, RPC.proposeReject);
  }

  /** Answers a request of a page: its result, or an error (the user said no, it failed). */
  async respond(request: WcRequest, answer: { result: unknown } | { error: { code: number; message: string } }): Promise<void> {
    this.state.requests = this.state.requests.filter((entry) => !(entry.id === request.id && entry.topic === request.topic));
    this.markHandled(request.topic, request.id);
    this.save();
    this.hooks.onChange();
    const session = this.session(request.topic);
    if (!session) return;
    await this.ensureConnected();
    const payload = 'error' in answer ? { id: request.id, jsonrpc: '2.0', error: answer.error } : { id: request.id, jsonrpc: '2.0', result: answer.result ?? null };
    await this.publish(session.topic, session.symKey, payload, RPC.requestResponse);
  }

  /** chainChanged and accountsChanged for the page. */
  async emitEvent(topic: string, name: string, data: unknown, chainId: string): Promise<void> {
    const session = this.session(topic);
    if (!session) return;
    await this.ensureConnected();
    await this.publish(session.topic, session.symKey, { id: payloadId(this.now()), jsonrpc: '2.0', method: 'wc_sessionEvent', params: { event: { name, data }, chainId } }, RPC.event);
  }

  /** Ends the session here and at the page. */
  async disconnect(topic: string): Promise<void> {
    const session = this.session(topic);
    if (!session) return;
    this.drop(topic);
    this.hooks.log(`WalletConnect: Verbindung mit ${session.peer.name} getrennt.`);
    try {
      await this.ensureConnected();
      await this.publish(session.topic, session.symKey, { id: payloadId(this.now()), jsonrpc: '2.0', method: 'wc_sessionDelete', params: { code: WC_USER_DISCONNECTED, message: 'User disconnected.' } }, RPC.delete);
      await this.unsubscribe(topic);
    } catch {
      // offline: the page notices at its next request
    }
    if (!this.topics().length) this.close();
  }

  private drop(topic: string): void {
    this.state.sessions = this.state.sessions.filter((session) => session.topic !== topic);
    this.state.requests = this.state.requests.filter((request) => request.topic !== topic);
    this.save();
    this.hooks.onChange();
  }

  // ---------------------------------------------------------------- relay

  /** Connects if there is something to listen to (after a start, when the app comes back). */
  wake(): void {
    if (!this.topics().length || this.connected || this.connecting || !this.hooks.projectId()) return;
    void this.ensureConnected().catch(() => this.scheduleReconnect());
  }

  /** Closes the connection (the app goes to the background, nothing to listen to). */
  close(): void {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    this.subscribed.clear();
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.onerror = null;
      try {
        socket.close(1000, 'bye');
      } catch {
        // already closed
      }
    }
    for (const [id, entry] of this.waiting) {
      clearTimeout(entry.timer);
      entry.reject(new WalletConnectError('Verbindung zu WalletConnect beendet.'));
      this.waiting.delete(id);
    }
  }

  private ensureConnected(): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.connecting = this.openSocket().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private openSocket(): Promise<void> {
    const projectId = this.hooks.projectId();
    if (!projectId) {
      return Promise.reject(new WalletConnectError('Für WalletConnect fehlt die Projekt-ID (Optionen → WalletConnect).'));
    }
    const relay = this.hooks.relayUrl ?? RELAY_URL;
    const auth = relayJwt(this.state.seed, relay, this.seconds());
    const url = `${relay}/?auth=${encodeURIComponent(auth)}&projectId=${encodeURIComponent(projectId)}&ua=${encodeURIComponent('wc-2/js-conan-money/browser')}&useOnCloseEvent=true`;
    return new Promise<void>((resolve, reject) => {
      let socket: SocketLike;
      try {
        socket = this.hooks.socket ? this.hooks.socket(url) : (new WebSocket(url) as unknown as SocketLike);
      } catch (error) {
        reject(new WalletConnectError(`WalletConnect nicht erreichbar: ${(error as Error).message}`));
        return;
      }
      let opened = false;
      const timer = setTimeout(() => {
        if (opened) return;
        socket.onclose = null;
        try {
          socket.close();
        } catch {
          // never opened
        }
        this.lastError = 'Der Relay von WalletConnect antwortet nicht.';
        reject(new WalletConnectError(this.lastError));
      }, RELAY_TIMEOUT_MS);
      socket.onopen = () => {
        opened = true;
        clearTimeout(timer);
        this.socket = socket;
        this.failures = 0;
        this.lastError = '';
        void this.resubscribe().then(resolve, (error: unknown) => reject(error as Error));
      };
      socket.onmessage = (event) => this.onSocketMessage(event.data);
      socket.onerror = () => undefined;
      socket.onclose = (event) => {
        clearTimeout(timer);
        const why = event?.reason || (event?.code ? `Code ${event.code}` : '');
        if (!opened) {
          // 3000/1008: the project id was refused
          this.lastError = /project|unauthori|3000|1008|401|403/i.test(`${why} ${event?.code ?? ''}`)
            ? `Der Relay lehnt die Projekt-ID ab (${why}). Bitte die Projekt-ID prüfen.`
            : `WalletConnect nicht erreichbar${why ? ` (${why})` : ''}.`;
          reject(new WalletConnectError(this.lastError));
          return;
        }
        if (this.socket === socket) {
          this.socket = undefined;
          this.subscribed.clear();
          for (const [id, entry] of this.waiting) {
            clearTimeout(entry.timer);
            entry.reject(new WalletConnectError('Verbindung zu WalletConnect unterbrochen.'));
            this.waiting.delete(id);
          }
          this.hooks.onChange();
          this.scheduleReconnect();
        }
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.topics().length) return;
    const wait = RECONNECT_MS[Math.min(this.failures, RECONNECT_MS.length - 1)]!;
    this.failures++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.topics().length || this.connected) return;
      void this.ensureConnected().catch(() => this.scheduleReconnect());
    }, wait);
  }

  /** After (re)connecting: the relay delivers what waited for the topics once they are subscribed again. */
  private async resubscribe(): Promise<void> {
    const topics = this.topics();
    if (topics.length) await this.subscribe(topics);
    this.hooks.onChange();
  }

  private relayRequest(method: string, params: unknown): Promise<unknown> {
    const socket = this.socket;
    if (!socket || socket.readyState !== SOCKET_OPEN) return Promise.reject(new WalletConnectError('Keine Verbindung zu WalletConnect.'));
    const id = payloadId(this.now());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new WalletConnectError(`WalletConnect antwortet nicht (${method}).`));
      }, RELAY_TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, jsonrpc: '2.0', method, params }));
    });
  }

  private async subscribe(topics: string[]): Promise<void> {
    const missing = topics.filter((topic) => !this.subscribed.has(topic));
    if (!missing.length) return;
    if (missing.length === 1) {
      const id = await this.relayRequest('irn_subscribe', { topic: missing[0] });
      this.subscribed.set(missing[0]!, String(id));
      return;
    }
    const ids = await this.relayRequest('irn_batchSubscribe', { topics: missing });
    missing.forEach((topic, i) => this.subscribed.set(topic, Array.isArray(ids) ? String(ids[i]) : ''));
  }

  private async unsubscribe(topic: string): Promise<void> {
    const id = this.subscribed.get(topic);
    this.subscribed.delete(topic);
    if (id === undefined || !this.connected) return;
    await this.relayRequest('irn_unsubscribe', { topic, id }).catch(() => undefined);
  }

  private async publish(topic: string, symKey: string, payload: RpcMessage, opts: { tag: number; ttl: number }): Promise<void> {
    const message = seal(symKey, JSON.stringify(payload));
    // a relay may hand our own message back to us: it counts as seen
    this.remember(messageHash(message));
    const result = await this.relayRequest('irn_publish', { topic, message, ttl: opts.ttl, tag: opts.tag, prompt: false });
    if (result !== true && result !== undefined && result !== null) {
      // the relay answers true; anything else is an error object
      throw new WalletConnectError(`WalletConnect hat die Nachricht nicht angenommen (${JSON.stringify(result)}).`);
    }
  }

  private send(message: RpcMessage): void {
    const socket = this.socket;
    if (socket && socket.readyState === SOCKET_OPEN) socket.send(JSON.stringify(message));
  }

  private remember(hash: string): void {
    this.seen.push(hash);
    if (this.seen.length > SEEN_MAX) this.seen.splice(0, this.seen.length - SEEN_MAX);
  }

  private onSocketMessage(data: unknown): void {
    let message: RpcMessage;
    try {
      message = JSON.parse(typeof data === 'string' ? data : String(data)) as RpcMessage;
    } catch {
      return;
    }
    if (message.method === undefined) {
      // the relay's answer to one of our calls
      const entry = this.waiting.get(Number(message.id));
      if (!entry) return;
      clearTimeout(entry.timer);
      this.waiting.delete(Number(message.id));
      if (message.error) entry.reject(new WalletConnectError(`WalletConnect: ${message.error.message ?? 'Fehler'}`));
      else entry.resolve(message.result);
      return;
    }
    if (!message.method.endsWith('_subscription')) return;
    // acknowledged at once: the relay keeps it otherwise and delivers it again
    this.send({ id: message.id as number, jsonrpc: '2.0', result: true });
    const event = (message.params as { data?: { topic?: unknown; message?: unknown } } | undefined)?.data;
    if (typeof event?.topic !== 'string' || typeof event.message !== 'string') return;
    void this.onRelayMessage(event.topic, event.message).catch((error: unknown) => this.hooks.log(`WalletConnect: ${(error as Error).message}`, true));
  }

  private async onRelayMessage(topic: string, envelope: string): Promise<void> {
    const symKey = this.keyOf(topic);
    if (!symKey) return;
    const hash = messageHash(envelope);
    if (this.seen.includes(hash)) return;
    this.remember(hash);
    let payload: RpcMessage;
    try {
      payload = JSON.parse(open(symKey, envelope)) as RpcMessage;
    } catch {
      this.hooks.log('WalletConnect: eine Nachricht ließ sich nicht öffnen.', true);
      return;
    }
    const isPairing = this.state.pairings.some((pairing) => pairing.topic === topic);
    if (payload.method) {
      if (isPairing) await this.onPairingRequest(topic, symKey, payload);
      else await this.onSessionRequest(topic, symKey, payload);
    } else {
      this.onResponse(topic, payload);
    }
  }

  private async onPairingRequest(topic: string, symKey: string, payload: RpcMessage): Promise<void> {
    const id = Number(payload.id);
    switch (payload.method) {
      case 'wc_sessionPropose': {
        const params = isRecord(payload.params) ? payload.params : {};
        const proposer = isRecord(params.proposer) ? params.proposer : {};
        if (typeof proposer.publicKey !== 'string' || !/^[0-9a-f]{64}$/i.test(proposer.publicKey)) return;
        const expiry = typeof params.expiryTimestamp === 'number' ? params.expiryTimestamp : this.seconds() + FIVE_MINUTES;
        const proposal: WcProposal = {
          id,
          pairingTopic: topic,
          proposer: { publicKey: proposer.publicKey.toLowerCase(), metadata: metadataOf(proposer.metadata) },
          requiredNamespaces: namespacesOf(params.requiredNamespaces),
          optionalNamespaces: namespacesOf(params.optionalNamespaces),
          expiry,
        };
        if (this.state.proposals.some((entry) => entry.id === id) || this.wasHandled(topic, id)) return;
        this.state.proposals.push(proposal);
        this.save();
        this.hooks.onProposal(proposal);
        this.hooks.onChange();
        return;
      }
      case 'wc_pairingPing':
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', result: true }, RPC.pairingPingResponse);
        return;
      case 'wc_pairingDelete':
        this.state.pairings = this.state.pairings.filter((pairing) => pairing.topic !== topic);
        this.save();
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', result: true }, RPC.pairingDeleteResponse).catch(() => undefined);
        await this.unsubscribe(topic);
        this.hooks.onChange();
        return;
      default:
        // wc_sessionAuthenticate (sign in with one tap): the page falls back to the proposal it sends along
        return;
    }
  }

  private async onSessionRequest(topic: string, symKey: string, payload: RpcMessage): Promise<void> {
    const id = Number(payload.id);
    const session = this.session(topic);
    if (!session) return;
    switch (payload.method) {
      case 'wc_sessionRequest': {
        const params = isRecord(payload.params) ? payload.params : {};
        const request = isRecord(params.request) ? params.request : {};
        const chainId = typeof params.chainId === 'string' ? params.chainId : '';
        const method = typeof request.method === 'string' ? request.method : '';
        const expiry = typeof request.expiryTimestamp === 'number' ? request.expiryTimestamp : this.seconds() + 3 * FIVE_MINUTES;
        const family = chainId.split(':')[0] ?? '';
        const namespace = session.namespaces[family];
        if (!namespace || !namespace.chains.includes(chainId) || !method) {
          await this.publish(topic, symKey, { id, jsonrpc: '2.0', error: { code: 5100, message: `Chain ${chainId} ist in dieser Verbindung nicht freigegeben.` } }, RPC.requestResponse);
          return;
        }
        if (this.state.requests.some((entry) => entry.id === id && entry.topic === topic) || this.wasHandled(topic, id)) return;
        const entry: WcRequest = { id, topic, method, params: request.params, chainId, receivedAt: this.now(), expiry };
        this.state.requests.push(entry);
        this.save();
        this.hooks.onRequest(entry, session);
        this.hooks.onChange();
        return;
      }
      case 'wc_sessionPing':
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', result: true }, RPC.pingResponse);
        return;
      case 'wc_sessionDelete':
        this.drop(topic);
        this.hooks.log(`WalletConnect: ${session.peer.name} hat die Verbindung getrennt.`);
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', result: true }, RPC.deleteResponse).catch(() => undefined);
        await this.unsubscribe(topic);
        return;
      case 'wc_sessionEvent':
      case 'wc_sessionExtend':
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', result: true }, RPC.pingResponse).catch(() => undefined);
        return;
      default:
        await this.publish(topic, symKey, { id, jsonrpc: '2.0', error: { code: -32601, message: `${payload.method} unterstützt die App nicht.` } }, RPC.requestResponse).catch(
          () => undefined,
        );
    }
  }

  private onResponse(topic: string, payload: RpcMessage): void {
    const session = this.session(topic);
    if (!session || Number(payload.id) !== session.settleId) return;
    if (payload.error) {
      this.hooks.log(`WalletConnect: ${session.peer.name} hat die Verbindung nicht angenommen (${payload.error.message ?? 'Fehler'}).`, true);
      this.drop(topic);
      return;
    }
    session.acknowledged = true;
    this.save();
    this.hooks.onChange();
  }
}

// WalletConnect in the app: pages outside the app's browser (Safari on the iPhone, where the web app cannot put its
// wallet into the page, or any other browser) reach the app's wallet over the relay of WalletConnect. The page shows
// a link ("wc:…", under its QR code), the user copies it and pastes it here, approves the connection, and from then on
// the page's transactions and signatures (EVM and Solana) come into the app and are confirmed in a dialog of the app,
// checked and described like those of the app's browser (browser-wallet.ts, solana-dapp-wallet.ts).
import {
  SOLANA_MAINNET,
  SOLANA_MAINNET_LEGACY,
  WC_UNSUPPORTED_CHAINS,
  WC_USER_REJECTED,
  WalletConnect,
  WalletConnectError,
  approvedNamespaces,
  type WcProposal,
  type WcRequest,
  type WcSession,
} from '../walletconnect/client.ts';
import { parsePairingUri } from '../walletconnect/crypto.ts';
import { chainLabel } from '../chains.ts';
import { decodeBase58, decodeBase64, encodeBase58, encodeBase64 } from '../solana/base.ts';
import { parseTransaction } from '../solana/tx.ts';
import { type BrowserWallet, type ConfirmRequest, type WalletAnswer, isWalletOrigin } from './browser-wallet.ts';
import { type Child, dateTime, h, shortAddress } from './dom.ts';
import { icon } from './icons.ts';
import type { SolanaDappWallet } from './solana-dapp-wallet.ts';

/** Where the app is (what pages show as the wallet's address and icon). */
const APP_PAGE = 'https://hanoi96international-gif.github.io/Trading-bot-/';

/**
 * The app's project at Reown (WalletConnect): the relay wants one with every connection. A project id is no secret,
 * every page that offers WalletConnect ships its own in its code. A project id of the user's own (Optionen) wins.
 */
export const APP_PROJECT_ID = 'a071f5de62f61fe2741f35b21a12965d';

/** Error codes of WalletConnect's SDK errors the pages know. */
const WC_UNSUPPORTED_METHODS = 5101;

export interface WalletConnectViewHooks {
  storage: { get(key: string): string | undefined; set(key: string, value: string): void; remove(key: string): void };
  /** The project id the relay gets: the user's own, else the app's. */
  projectId(): string | undefined;
  /** The user's own project id (Optionen), if any. */
  ownProjectId(): string | undefined;
  /** Saves the user's own project id (validated; throws with a reason). '' deletes it. */
  setProjectId(id: string): void;
  evmAddress(): string | undefined;
  solanaAddress(): string | undefined;
  /** The EVM chains the app knows (decimal ids). */
  evmChainIds(): string[];
  /** The EVM side: the wallet of the app's browser for any page, confirming with `confirm`. */
  evm(confirm: (request: ConfirmRequest) => Promise<boolean>): BrowserWallet;
  /** The Solana side, confirming with `confirm`. */
  solana(confirm: (request: ConfirmRequest) => Promise<boolean>): SolanaDappWallet;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void): void;
  closeDialog(): void;
  authenticate(title: string): Promise<boolean>;
  toast(text: string, error?: boolean): void;
  changed(): void;
  log(text: string, warning?: boolean): void;
  openUrl(url: string): void;
  /** The web app (iPhone): pages open in Safari, without the wallet of the app's browser. */
  isWeb(): boolean;
  /** Tests: another relay. */
  relayUrl?: string;
}

/** The page as the dialogs name it: its name and the host it gives (it says both itself). */
function pageName(session: Pick<WcSession, 'peer'>): string {
  const host = hostOf(session.peer.url);
  return host && host !== session.peer.name.toLowerCase() ? `${session.peer.name} (${host})` : session.peer.name;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/** The address the page gives, as an origin for the wallet (its dialogs show it, sign-in messages are checked against it). */
function originOf(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin;
  } catch {
    // no usable address: the dialogs say "unbekannt"
  }
  return 'https://unbekannt.invalid';
}

/** The page's request in the wallet's error: user said no → 5000 (pages show "rejected"), others as they are. */
function wcError(answer: WalletAnswer['error']): { code: number; message: string } {
  if (!answer) return { code: -32603, message: 'Fehler' };
  if (answer.code === 4001) return { code: WC_USER_REJECTED, message: 'User rejected.' };
  if (answer.code === 4200) return { code: WC_UNSUPPORTED_METHODS, message: answer.message };
  if (answer.code === 4902) return { code: WC_UNSUPPORTED_CHAINS, message: answer.message };
  return { code: answer.code, message: answer.message };
}

/** So long the button of a page's question does nothing (as in the wallet browser). */
const CALM_MS = 700;

export class WalletConnectView {
  readonly client: WalletConnect;
  private readonly evm: BrowserWallet;
  private readonly solana: SolanaDappWallet;
  /** Requests are answered one after the other (each may show a dialog). */
  private queue: Promise<void> = Promise.resolve();
  /** Requests being answered right now (not shown as waiting). */
  private readonly working = new Set<string>();
  /** The proposal whose dialog is open. */
  private shownProposal?: number;
  private visible = true;
  /** Changes with every change of connections, proposals and requests (the page draws anew). */
  version = 0;

  constructor(private readonly hooks: WalletConnectViewHooks) {
    const confirm = (request: ConfirmRequest) => this.confirm(request);
    this.evm = hooks.evm(confirm);
    this.solana = hooks.solana(confirm);
    this.client = new WalletConnect({
      storage: hooks.storage,
      projectId: () => hooks.projectId(),
      metadata: {
        name: 'Conan Money',
        description: 'Wallet und Bot für konzentrierte Liquidität',
        url: APP_PAGE,
        icons: [`${APP_PAGE}icon-192.png`],
      },
      relayUrl: hooks.relayUrl,
      onProposal: (proposal) => this.showProposal(proposal),
      onRequest: (request, session) => this.take(request, session),
      onChange: () => {
        this.version++;
        hooks.changed();
      },
      log: (text, warning) => hooks.log(text, warning),
    });
  }

  // ---------------------------------------------------------------- life cycle

  /** The app is in front: connect to the relay if a page is connected (waiting requests come now). */
  wake(): void {
    this.visible = true;
    this.client.wake();
    // proposals and requests that came while a dialog was open or before the page was drawn
    setTimeout(() => this.showWaiting(), 300);
  }

  /** The app goes to the background: the relay keeps what pages send until the app is back. */
  sleep(): void {
    this.visible = false;
    this.client.close();
  }

  /** The wallet was removed: the connections end at the pages too. */
  async clear(): Promise<void> {
    await this.client.clear();
  }

  get connections(): WcSession[] {
    return this.client.sessions;
  }

  /** Requests of pages that wait for the user (not being shown right now). */
  get waiting(): WcRequest[] {
    return this.client.requests.filter((request) => !this.working.has(`${request.topic}:${request.id}`));
  }

  private showWaiting(): void {
    if (!this.visible) return;
    const proposal = this.client.proposals[0];
    if (proposal && this.shownProposal === undefined) this.showProposal(proposal);
    for (const request of this.waiting) {
      const session = this.client.session(request.topic);
      if (session) this.take(request, session);
    }
  }

  // ---------------------------------------------------------------- connecting

  /** A scanned code or an opened link: connects like the dialog does with a pasted one. */
  async connectLink(uri: string): Promise<void> {
    if (!this.hooks.projectId()) {
      this.projectDialog(true);
      return;
    }
    if (!this.hooks.evmAddress()) {
      this.hooks.toast('Richte zuerst die Wallet der App ein.', true);
      return;
    }
    try {
      parsePairingUri(uri);
      this.hooks.toast('Mit der Seite gekoppelt. Gleich fragt sie nach der Verbindung …');
      await this.client.pair(uri);
    } catch (error) {
      this.hooks.toast(`WalletConnect: ${(error as Error).message}`, true);
    }
  }

  /** "Mit einer Seite verbinden": the link from the page (pasted or typed). */
  connectDialog(): void {
    if (!this.hooks.projectId()) {
      this.projectDialog(true);
      return;
    }
    if (!this.hooks.evmAddress()) {
      this.hooks.toast('Richte zuerst die Wallet der App ein.', true);
      return;
    }
    const field = h('input', {
      type: 'text',
      placeholder: 'wc:…',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
      'aria-label': 'WalletConnect-Link',
    });
    const message = h('p', { class: 'error' });
    const connect = async (): Promise<boolean> => {
      const text = field.value.trim();
      if (!text) {
        message.textContent = 'Bitte den Link der Seite einfügen.';
        return false;
      }
      try {
        parsePairingUri(text);
      } catch (error) {
        message.textContent = (error as Error).message;
        return false;
      }
      message.textContent = '';
      this.hooks.closeDialog();
      this.hooks.toast('Mit der Seite gekoppelt. Gleich fragt sie nach der Verbindung …');
      try {
        await this.client.pair(text);
      } catch (error) {
        this.hooks.toast(`WalletConnect: ${(error as Error).message}`, true);
      }
      return true;
    };
    const paste = h('button', { type: 'button', class: 'secondary' }, icon('copy'), 'Link einfügen');
    paste.addEventListener('click', () => {
      const clipboard = navigator.clipboard;
      if (!clipboard?.readText) {
        message.textContent = 'Einfügen geht hier nicht von selbst: tippe lange ins Feld und wähle „Einfügen“.';
        return;
      }
      clipboard.readText().then(
        (text) => {
          field.value = text.trim();
          if (/^wc:|walletconnect|uri=wc/i.test(field.value)) void connect();
          else message.textContent = 'In der Zwischenablage ist kein WalletConnect-Link. Kopiere ihn auf der Seite (unter dem QR-Code).';
        },
        () => {
          message.textContent = 'Kein Zugriff auf die Zwischenablage: tippe lange ins Feld und wähle „Einfügen“.';
        },
      );
    });
    this.hooks.openDialog(
      'Mit einer Seite verbinden',
      [
        h(
          'ol',
          { class: 'wc-steps small' },
          h('li', {}, this.hooks.isWeb() ? 'Öffne die Seite in Safari (z. B. aero.xyz) und tippe auf „Connect“ bzw. „Wallet verbinden“.' : 'Tippe auf der Seite auf „Connect“ bzw. „Wallet verbinden“.'),
          h('li', {}, 'Wähle „WalletConnect“. Unter dem QR-Code: „Copy link“ bzw. das Kopier-Symbol.'),
          h('li', {}, 'Hier „Link einfügen“ antippen und die Verbindung bestätigen.'),
        ),
        h('label', { class: 'field' }, 'Link der Seite', field),
        h('div', { class: 'actions' }, paste),
        message,
      ],
      'Verbinden',
      () => {
        void connect();
        return false;
      },
    );
  }

  /** The project id of WalletConnect (Reown): needed for the relay, free. */
  projectDialog(thenConnect = false): void {
    const field = h('input', {
      type: 'text',
      value: this.hooks.ownProjectId() ?? '',
      placeholder: '32 Zeichen, z. B. 3f2a…',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
      'aria-label': 'Projekt-ID',
    });
    const message = h('p', { class: 'error' });
    const remove = this.hooks.ownProjectId()
      ? h('button', {
          type: 'button',
          class: 'secondary',
          onclick: () => {
            this.hooks.setProjectId('');
            this.client.close();
            this.hooks.toast('Eigene Projekt-ID gelöscht, die App nimmt wieder ihre.');
            this.hooks.closeDialog();
          },
        }, 'Eigene Projekt-ID löschen')
      : null;
    this.hooks.openDialog(
      'Eigene Projekt-ID (WalletConnect)',
      [
        h(
          'p',
          { class: 'small' },
          'Seiten erreichen die Wallet der App über den Relay von WalletConnect. Die App bringt eine Projekt-ID von Reown (dem Betreiber von WalletConnect) mit. Eine eigene ist nur nötig, wenn deren Kontingent einmal nicht reicht. Anlegen:',
        ),
        h(
          'ol',
          { class: 'wc-steps small' },
          h('li', {}, 'dashboard.reown.com öffnen und kostenlos anmelden (E-Mail genügt).'),
          h('li', {}, '„Create Project“ (bzw. „Projekt anlegen“), Name z. B. „Conan Money“, Art „WalletKit“.'),
          h('li', {}, 'Die „Project ID“ kopieren und hier einfügen (leer lassen: die der App). Unter „Allowed Domains“ nichts eintragen.'),
        ),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openUrl('https://dashboard.reown.com') }, 'dashboard.reown.com öffnen')),
        h('label', { class: 'field' }, 'Projekt-ID', field),
        remove ? h('div', { class: 'actions' }, remove) : null,
        message,
      ],
      'Speichern',
      () => {
        try {
          this.hooks.setProjectId(field.value);
        } catch (error) {
          message.textContent = (error as Error).message;
          return false;
        }
        this.client.close();
        this.hooks.toast('Projekt-ID gespeichert.');
        if (thenConnect && field.value.trim()) setTimeout(() => this.connectDialog(), 0);
        else this.client.wake();
        return true;
      },
    );
  }

  /** A page asks for a session: who it says it is, what it wants, the user decides. */
  private showProposal(proposal: WcProposal): void {
    if (!this.visible || this.shownProposal === proposal.id) return;
    const evm = this.hooks.evmAddress();
    const solana = this.hooks.solanaAddress();
    let namespaces: ReturnType<typeof approvedNamespaces>;
    try {
      namespaces = approvedNamespaces(proposal, { evm, evmChains: this.hooks.evmChainIds().map((id) => `eip155:${id}`), solana });
    } catch (error) {
      const code = (error as { code?: number }).code ?? WC_USER_REJECTED;
      this.hooks.toast(`${proposal.proposer.metadata.name}: ${(error as Error).message}`, true);
      void this.client.reject(proposal, (error as Error).message).catch(() => undefined);
      this.hooks.log(`WalletConnect: Verbindung mit ${proposal.proposer.metadata.name} abgelehnt (${code}): ${(error as Error).message}`, true);
      return;
    }
    this.shownProposal = proposal.id;
    const meta = proposal.proposer.metadata;
    const host = hostOf(meta.url);
    const known = host !== '' && isWalletOrigin(`https://${host}`);
    const lines: Child[] = [
      h('p', {}, `${meta.name} möchte sich mit der Wallet der App verbinden.`),
      h('div', { class: 'kv' }, h('span', { class: 'label' }, 'Adresse (laut Seite)'), h('span', { class: 'break' }, meta.url || 'keine')),
    ];
    if (namespaces.eip155) {
      lines.push(
        h(
          'div',
          { class: 'kv' },
          h('span', { class: 'label' }, `EVM-Wallet ${shortAddress(evm!)}`),
          h('span', {}, namespaces.eip155.chains.map((chain) => chainLabel(chain.split(':')[1]!)).join(', ')),
        ),
      );
    }
    if (namespaces.solana) {
      lines.push(h('div', { class: 'kv' }, h('span', { class: 'label' }, 'Solana-Wallet'), h('span', { class: 'break' }, solana!)));
    }
    lines.push(
      h(
        'p',
        { class: known ? 'small muted' : 'small warning' },
        known
          ? 'Name und Adresse gibt die Seite selbst an. Verbinde nur, wenn du gerade auf dieser Seite „WalletConnect“ gewählt hast.'
          : 'Diese Seite kennt die App nicht, und Name und Adresse gibt sie selbst an. Verbinde nur, wenn du gerade auf genau dieser Seite „WalletConnect“ gewählt hast.',
      ),
      h('p', { class: 'small muted' }, 'Die Seite sieht dann deine Adresse. Jede Transaktion und Unterschrift fragt die App einzeln.'),
    );
    let answered = false;
    this.hooks.openDialog(
      'Verbindung zulassen?',
      lines,
      'Verbinden',
      () => {
        answered = true;
        this.shownProposal = undefined;
        void this.client
          .approve(proposal, namespaces)
          .then((session) => {
            this.hooks.toast(
              this.hooks.isWeb()
                ? `Verbunden mit ${pageName(session)}. Wechsle zurück zu Safari. Nach jedem Schritt auf der Seite, der eine Unterschrift braucht, kommst du hierher zum Bestätigen.`
                : `Verbunden mit ${pageName(session)}.`,
            );
            this.hooks.changed();
          })
          .catch((error: unknown) => this.hooks.toast(`WalletConnect: ${(error as Error).message}`, true));
        return true;
      },
      () => {
        this.shownProposal = undefined;
        if (answered) return;
        void this.client.reject(proposal).catch(() => undefined);
        this.hooks.toast(`Verbindung mit ${meta.name} abgelehnt.`);
      },
    );
  }

  /** Ends a connection here and at the page. */
  async disconnect(topic: string): Promise<void> {
    const session = this.client.session(topic);
    await this.client.disconnect(topic);
    if (session) this.hooks.toast(`Verbindung mit ${pageName(session)} getrennt.`);
    this.hooks.changed();
  }

  // ---------------------------------------------------------------- requests

  /** A page's request: answered in turn (one dialog at a time). */
  private take(request: WcRequest, session: WcSession): void {
    const key = `${request.topic}:${request.id}`;
    if (this.working.has(key) || !this.visible) return;
    this.working.add(key);
    this.queue = this.queue
      .then(() => this.answer(request, session))
      .catch((error: unknown) => this.hooks.log(`WalletConnect: ${(error as Error).message}`, true))
      .finally(() => {
        this.working.delete(key);
        this.version++;
        this.hooks.changed();
      });
  }

  private async answer(request: WcRequest, session: WcSession): Promise<void> {
    // answered meanwhile (twice delivered) or the page gave up
    if (!this.client.requests.some((entry) => entry.id === request.id && entry.topic === request.topic)) return;
    let reply: { result: unknown } | { error: { code: number; message: string } };
    try {
      reply = request.chainId.startsWith('solana:') ? await this.answerSolana(request, session) : await this.answerEvm(request, session);
    } catch (error) {
      reply = { error: { code: -32603, message: (error as Error).message } };
    }
    if ('error' in reply && reply.error.code !== WC_USER_REJECTED) {
      this.hooks.log(`WalletConnect: ${request.method} von ${pageName(session)} nicht ausgeführt: ${reply.error.message}`, true);
    }
    try {
      await this.client.respond(request, reply);
    } catch (error) {
      this.hooks.toast(`Die Antwort an ${session.peer.name} ging nicht raus (${(error as Error).message}). Die Seite fragt nach einer Weile neu.`, true);
    }
  }

  private async answerEvm(request: WcRequest, session: WcSession): Promise<{ result: unknown } | { error: { code: number; message: string } }> {
    const origin = originOf(session.peer.url);
    const chainId = request.chainId.split(':')[1] ?? '';
    const known = this.hooks.evmChainIds();
    if (request.method === 'wallet_switchEthereumChain' || request.method === 'wallet_addEthereumChain') {
      const raw = (Array.isArray(request.params) ? request.params[0] : request.params) as { chainId?: unknown } | undefined;
      const wanted = typeof raw?.chainId === 'string' && /^0x[0-9a-fA-F]+$/.test(raw.chainId) ? BigInt(raw.chainId).toString() : '';
      const allowed = session.namespaces.eip155?.chains ?? [];
      if (!wanted || !known.includes(wanted) || !allowed.includes(`eip155:${wanted}`)) {
        return { error: { code: WC_UNSUPPORTED_CHAINS, message: `Chain ${wanted || '?'} ist in dieser Verbindung nicht freigegeben.` } };
      }
      void this.client.emitEvent(session.topic, 'chainChanged', Number(wanted), `eip155:${wanted}`).catch(() => undefined);
      return { result: null };
    }
    if (!known.includes(chainId)) return { error: { code: WC_UNSUPPORTED_CHAINS, message: `Chain ${chainId} kennt die App nicht.` } };
    // the request names its chain: the wallet works on it
    const switched = await this.evm.handle(origin, 'wallet_switchEthereumChain', [{ chainId: `0x${BigInt(chainId).toString(16)}` }]);
    if (switched.error) return { error: wcError(switched.error) };
    const answer = await this.evm.handle(origin, request.method, request.params);
    if (answer.error) return { error: wcError(answer.error) };
    return { result: answer.result ?? null };
  }

  private async answerSolana(request: WcRequest, session: WcSession): Promise<{ result: unknown } | { error: { code: number; message: string } }> {
    const origin = originOf(session.peer.url);
    if (![SOLANA_MAINNET, SOLANA_MAINNET_LEGACY].includes(request.chainId)) {
      return { error: { code: WC_UNSUPPORTED_CHAINS, message: 'Nur Solana Mainnet.' } };
    }
    const address = this.hooks.solanaAddress();
    if (!address) return { error: { code: WC_USER_REJECTED, message: 'Die App hat keine Solana-Wallet mehr.' } };
    const params = (request.params ?? {}) as Record<string, unknown>;
    // the Solana wallet of the app's browser; it throws SolanaDappError (4001 when the user says no)
    const run = (method: string, param: unknown): Promise<unknown> => this.solana.handle(method, param, origin);
    try {
      switch (request.method) {
        case 'solana_getAccounts':
        case 'solana_requestAccounts':
          return { result: [{ pubkey: address }] };
        case 'solana_signMessage': {
          if (typeof params.message !== 'string') throw new WalletConnectError('message fehlt.');
          const signed = (await run('signMessage', { message: encodeBase64(decodeBase58(params.message)) })) as { signature: string };
          return { result: { signature: encodeBase58(decodeBase64(signed.signature)) } };
        }
        case 'solana_signTransaction': {
          if (typeof params.transaction !== 'string') throw new WalletConnectError('Die Seite schickt die Transaktion in einem alten Format, das die App nicht liest.');
          const signed = (await run('signTransaction', { transaction: params.transaction })) as { transaction: string };
          return { result: { signature: ownSignature(signed.transaction, address), transaction: signed.transaction } };
        }
        case 'solana_signAllTransactions': {
          const list = Array.isArray(params.transactions) ? params.transactions : [];
          if (!list.length || list.some((entry) => typeof entry !== 'string')) throw new WalletConnectError('transactions fehlt.');
          const out: string[] = [];
          for (const transaction of list as string[]) out.push(((await run('signTransaction', { transaction })) as { transaction: string }).transaction);
          return { result: { transactions: out } };
        }
        case 'solana_signAndSendTransaction': {
          if (typeof params.transaction !== 'string') throw new WalletConnectError('transaction fehlt.');
          const sent = (await run('signAndSendTransaction', { transaction: params.transaction })) as { signature: string };
          return { result: { signature: sent.signature } };
        }
        default:
          return { error: { code: WC_UNSUPPORTED_METHODS, message: `${request.method} unterstützt die App nicht.` } };
      }
    } catch (error) {
      const code = (error as { code?: number }).code;
      return { error: wcError({ code: typeof code === 'number' ? code : -32603, message: (error as Error).message }) };
    }
  }

  /** The app's dialog for a page's transaction or signature; true after the user's OK (and the lock's, if set). */
  private confirm(request: ConfirmRequest): Promise<boolean> {
    return new Promise((resolve) => {
      let agreed = false;
      const lines = h('ul', { class: 'wc-lines' }, ...request.lines.map((line) => h('li', { class: 'break' }, line)));
      this.hooks.openDialog(
        request.title,
        [
          h('p', { class: 'small muted' }, 'Anfrage einer Seite über WalletConnect'),
          lines,
          request.warning ? h('p', { class: 'warning' }, request.warning) : null,
        ],
        request.action,
        () => {
          agreed = true;
          void this.hooks.authenticate(request.title).then(resolve, () => resolve(false));
          return true;
        },
        () => {
          if (!agreed) resolve(false);
        },
      );
      // it comes when the page asks, maybe right under a finger that is about to tap something else
      const yes = lines.closest('.dialog')?.querySelector<HTMLButtonElement>('.actions .primary');
      if (!yes) return;
      yes.disabled = true;
      setTimeout(() => (yes.disabled = false), CALM_MS);
    });
  }

  // ---------------------------------------------------------------- card

  /** Card in the options (and the hint of the DEX cards on the iPhone): connections, waiting requests, connect. */
  card(): HTMLElement {
    const sessions = this.connections;
    const waiting = this.waiting;
    const projectId = this.hooks.projectId();
    const state = !projectId
      ? 'Noch nicht eingerichtet'
      : !sessions.length
        ? 'Keine Seite verbunden'
        : `${sessions.length === 1 ? 'Eine Seite' : `${sessions.length} Seiten`} verbunden${this.client.connected ? '' : this.client.lastError ? ` · ${this.client.lastError}` : ''}`;
    return h(
      'section',
      { class: 'card wc-card' },
      h('div', { class: 'card-head' }, h('h2', {}, icon('link'), 'Mit Seiten verbinden'), h('span', { class: 'small muted' }, 'WalletConnect')),
      h(
        'p',
        { class: 'small muted' },
        this.hooks.isWeb()
          ? 'Auf dem iPhone öffnen sich DEX-Seiten in Safari, ohne die Wallet der App. Über WalletConnect meldest du dich dort mit der Wallet der App an (EVM und Solana) und bestätigst jede Transaktion hier.'
          : 'Für Seiten außerhalb des Browsers der App (z. B. in Chrome): Anmelden über WalletConnect mit der Wallet der App, jede Transaktion bestätigst du hier.',
      ),
      h('p', { class: 'small' }, state),
      waiting.length
        ? h(
            'div',
            { class: 'wc-waiting' },
            h('span', {}, `${waiting.length === 1 ? 'Eine Anfrage wartet' : `${waiting.length} Anfragen warten`} auf dich`),
            h('button', { type: 'button', class: 'primary', onclick: () => this.showWaiting() }, 'Ansehen'),
          )
        : null,
      sessions.length
        ? h(
            'ul',
            { class: 'wc-sessions' },
            ...sessions.map((session) =>
              h(
                'li',
                { class: 'wc-session', 'data-key': session.topic },
                h(
                  'div',
                  { class: 'wc-session-text' },
                  h('strong', {}, session.peer.name),
                  h('span', { class: 'small muted break' }, `${hostOf(session.peer.url) || 'ohne Adresse'} · seit ${dateTime(session.createdAt)}`),
                  h('span', { class: 'small muted' }, sessionChains(session)),
                ),
                h(
                  'button',
                  { type: 'button', class: 'secondary', 'aria-label': `Verbindung mit ${session.peer.name} trennen`, onclick: () => void this.disconnect(session.topic) },
                  'Trennen',
                ),
              ),
            ),
          )
        : null,
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: projectId ? 'primary' : 'secondary', onclick: () => this.connectDialog() }, projectId ? 'Mit einer Seite verbinden' : 'Einrichten'),
        h('button', { type: 'button', class: 'link', onclick: () => this.projectDialog() }, 'Eigene Projekt-ID'),
      ),
    );
  }
}

function sessionChains(session: WcSession): string {
  const parts: string[] = [];
  const evm = session.namespaces.eip155?.chains ?? [];
  if (evm.length) parts.push(evm.length > 3 ? `${evm.length} EVM-Chains` : evm.map((chain) => chainLabel(chain.split(':')[1]!)).join(', '));
  if (session.namespaces.solana) parts.push('Solana');
  return parts.join(' · ');
}

/** The wallet's signature in a signed Solana transaction (base58): what solana_signTransaction answers. */
function ownSignature(transaction: string, address: string): string {
  const parsed = parseTransaction(decodeBase64(transaction));
  const index = parsed.message.staticKeys.slice(0, parsed.message.numRequiredSignatures).indexOf(address);
  const signature = parsed.signatures[index];
  if (index < 0 || !signature) throw new WalletConnectError('Die Unterschrift der Wallet fehlt.');
  return encodeBase58(signature);
}

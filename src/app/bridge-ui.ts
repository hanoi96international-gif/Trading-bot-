// The tab "Bridge": money from one chain to another (or into another token) through Relay. A form keeps its
// values across the app's redraws; the quote is shown in full and confirmed (fingerprint or PIN with the app lock)
// before anything is sent, and a transfer under way is followed until it arrived.
import { amountHint, typedAmount } from '../numbers.ts';
import { chainInfo, chainLabel, explorerOf } from '../chains.ts';
import { type BridgePlan, Bridge, BridgeError, QUOTE_MAX_AGE_MS, chainName, destinationNote, feeLine, plainAmount } from './bridge.ts';
import { type Child, append, clock, dotted, h, money, onChoice, relative } from './dom.ts';
import type { LogBuffer } from './engine.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, remoteLogoUrl, tokenAvatar } from './logos.ts';
import {
  type BridgeStatus,
  MANY_OFF,
  NATIVE,
  RELAY_KEY_HELP,
  type RelayChain,
  RelayError,
  type RelayKeyProblem,
  type RelayToken,
  SOLANA_CHAIN_ID,
  STATE_TEXT,
  isFinal,
  isNativeToken,
  nativeOf,
  ownOff,
  sameAddress,
} from './relay.ts';
import { readableAmounts } from './log-text.ts';
import type { WalletHistory, WalletTx } from './wallet-history.ts';
import { type WalletToken, formatAmount } from './wallet-home.ts';

export interface BridgeViewHooks {
  bridge: Bridge;
  history: WalletHistory;
  log: LogBuffer;
  /** Balances the wallet card read (for the token list and the amounts). */
  walletTokens(): readonly WalletToken[];
  toast(text: string, error?: boolean): void;
  authenticate(title: string): Promise<boolean>;
  openUrl(url: string): void;
  /** Something changed: draw the page again. */
  changed(): void;
  /** Read the balances of these chains again (after a transfer). */
  reloadBalances(chainIds: string[]): void;
  /** One trade at a time in the whole app (swap, new position, bridge). */
  busy(): boolean;
  setBusy(busy: boolean): void;
  /** What the app knows about another receiver: a name, sent before, new, or one that only looks like a known one. */
  receiverLines(address: string, solana: boolean): HTMLElement[];
  /** Money went to this receiver. */
  receiverUsed(address: string, solana: boolean): void;
  /** A Relay API key is saved (the app then asks /quote/v3). */
  hasApiKey(): boolean;
  /** Relay did not take the saved key when it was used last. */
  keyProblem(): RelayKeyProblem | undefined;
  /** Opens the dialog for the Relay API key (Optionen → Bridge). */
  openKeySettings(): void;
}

/**
 * Relay throttles requests without an API key from this day and switches them off on the second (UTC). The first was
 * announced for 9.1.2027; Relay's answers say since 11.12.2026 (seen 21.12.2026: "throttles … from December 11, 2026").
 */
export const RELAY_THROTTLE_AT = Date.UTC(2026, 11, 11);
export const RELAY_SHUTDOWN_AT = Date.UTC(2027, 1, 23);

/** The notice about Relay's API key: undefined with a key Relay takes; otherwise the text for the day `now`. */
export function relayKeyNotice(hasKey: boolean, now: number, problem?: RelayKeyProblem): { text: string; urgent: boolean } | undefined {
  if (hasKey && problem) {
    const what = problem === 'unknown' ? 'Relay kennt deinen gespeicherten API-Schlüssel nicht.' : 'Relay lässt deinen gespeicherten API-Schlüssel hier nicht zu.';
    const meanwhile = now >= RELAY_SHUTDOWN_AT ? 'Ohne gültigen Schlüssel geht die Bridge nicht.' : 'Bis dahin fragt die App ohne ihn (von Relay gedrosselt, bis 23. Februar 2027).';
    return { text: `${what} ${RELAY_KEY_HELP[problem]} ${meanwhile}`, urgent: true };
  }
  if (hasKey) return undefined;
  if (now >= RELAY_SHUTDOWN_AT) {
    return {
      text: 'Relay hat die Bridge ohne API-Schlüssel am 23. Februar 2027 abgeschaltet. Mit einem kostenlosen Schlüssel von relay.link geht sie wieder.',
      urgent: true,
    };
  }
  if (now >= RELAY_THROTTLE_AT) {
    return {
      text: 'Relay drosselt die Bridge ohne API-Schlüssel seit dem 11. Dezember 2026 (nach wenigen Angeboten kommt „zu viele Anfragen“) und schaltet sie am 23. Februar 2027 ab. Bitte einen kostenlosen Schlüssel von relay.link eintragen.',
      urgent: true,
    };
  }
  return {
    text: 'Ab 11. Dezember 2026 drosselt Relay die Bridge ohne API-Schlüssel, am 23. Februar 2027 schaltet Relay sie ab. Ein kostenloser Schlüssel von relay.link (für Entwickler) hält sie am Laufen.',
    urgent: false,
  };
}

interface Form {
  fromChain: string;
  fromToken: string;
  toChain: string;
  toToken: string;
  amount: string;
  recipient: string;
  /** 'auto' (Relay chooses) or percent. */
  slippage: string;
}

interface Transfer {
  plan: BridgePlan;
  depositHash: string;
  status: BridgeStatus;
  startedAt: number;
}

/** Where Relay says what is wrong. */
const RELAY_STATUS_URL = 'https://status.relay.link';

const SLIPPAGES = ['auto', '0.5', '1', '2', '3'];

/** Chains and tokens that did not come are asked for again after this long (the app runs for weeks without a new start). */
const RETRY_MS = 60_000;

export class BridgeView {
  /** Goes up with every change, part of the page's signature (redraw only when something changed). */
  version = 0;
  private chains?: RelayChain[];
  private chainsError?: string;
  private chainsFailedAt = -Infinity;
  /** The list of chains on its way, and whether the user waits for it ("Jetzt nachsehen"). */
  private reading?: Promise<void>;
  private looking = false;
  /** Relay's token list per chain. */
  private readonly tokens = new Map<string, RelayToken[]>();
  private readonly tokensLoading = new Set<string>();
  /** Chains whose tokens did not come: when they were asked for. */
  private readonly tokensFailedAt = new Map<string, number>();
  /** Tokens found by a search, kept for the chain. */
  private readonly found = new Map<string, RelayToken[]>();
  private readonly form: Form = { fromChain: '8453', fromToken: NATIVE, toChain: '42161', toToken: NATIVE, amount: '', recipient: '', slippage: 'auto' };
  private balance?: { key: string; amount?: bigint; loading: boolean };
  private plan?: BridgePlan;
  private quoting = false;
  private message = '';
  private search = '';
  private searching = false;
  private readonly transfers: Transfer[] = [];

  constructor(private readonly hooks: BridgeViewHooks) {}

  /** Sets the target of the form (chain and token; the start stays), e.g. HYPE on HyperEVM for HyperCore. */
  presetTarget(chainId: string, token: string): void {
    this.form.toChain = chainId;
    this.form.toToken = token;
    if (this.form.fromChain === chainId) this.form.fromChain = this.fromChains().find((chain) => chain.id !== chainId)?.id ?? this.form.fromChain;
    this.changedForm();
    this.bump();
  }

  /** The cards of the tab. */
  page(): Child[] {
    if (!this.hooks.bridge.relay.available) {
      return [h('section', { class: 'card' }, h('p', {}, 'Diese Version der App kann Relay nicht erreichen. Bitte die App aktualisieren.'))];
    }
    if (!this.chains) {
      void this.loadChains();
      return [
        h(
          'section',
          { class: 'card' },
          h('p', { class: this.chainsError ? 'error' : 'muted' }, this.chainsError ?? 'Lade die Chains von Relay …'),
          this.chainsError ? h('button', { type: 'button', class: 'secondary', onclick: () => void this.loadChains(true) }, 'Noch einmal versuchen') : null,
        ),
      ];
    }
    // (with every chain off there is nothing to choose)
    const form = this.fromChains().length ? [this.formCard(), this.planCard()] : [];
    return [this.offCard(), this.keyNoticeCard(), this.transfersCard(), ...form, this.recentCard(), this.aboutCard()];
  }

  /** Chains Relay has switched off: said here, for the app cannot change it, and they are missing in no list without a word. */
  private offCard(): HTMLElement | null {
    const off = ownOff(this.chains ?? []);
    if (!off.length) return null;
    const all = !this.fromChains().length;
    const names = this.ordered(off).map((chain) => chainName(chain.id, chain.name)).join(', ');
    return h(
      'section',
      { class: 'card relay-off' },
      h('p', { class: 'alert warn small' }, `Relay hat gerade ${all ? 'alle Chains' : off.length === 1 ? 'eine Chain' : `${off.length} Chains`} abgeschaltet: ${names}.`),
      off.length >= MANY_OFF
        ? h('p', { class: 'small' }, 'So viele auf einmal heißt meist: Bei Relay ist etwas passiert. Warte mit der Bridge lieber, bis alles wieder läuft. Auch deine Bots schicken so lange nichts über Relay.')
        : null,
      h('p', { class: 'small muted' }, 'Das entscheidet Relay, nicht die App. Dein Guthaben auf diesen Chains ist da und lässt sich dort wie immer benutzen. Die App fragt alle paar Minuten nach und bietet die Chains wieder an, sobald Relay sie einschaltet.'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'secondary small-button', onclick: () => void this.lookAgain() }, 'Jetzt nachsehen'),
        h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.hooks.openUrl(RELAY_STATUS_URL) }, 'Seite von Relay'),
      ),
    );
  }

  /** Asked for by hand: are the chains back? Says so either way. */
  private async lookAgain(): Promise<void> {
    if (this.looking) return;
    this.looking = true;
    // (a list that is on its way already is as new as one asked for now: wait for it, and still say what it brought)
    if (!this.reading) {
      this.hooks.bridge.relay.forgetChains();
      void this.loadChains(true, true);
    }
    await this.reading;
    this.looking = false;
    const off = ownOff(this.chains ?? []).length;
    this.hooks.toast(this.chainsError ?? (off ? `Bei Relay ${off === 1 ? 'ist noch eine Chain' : `sind noch ${off} Chains`} aus.` : 'Bei Relay sind alle Chains wieder an.'), this.chainsError !== undefined);
  }

  private keyNoticeCard(): HTMLElement | null {
    const notice = relayKeyNotice(this.hooks.hasApiKey(), Date.now(), this.hooks.keyProblem());
    if (!notice) return null;
    return h(
      'section',
      { class: `card relay-key-notice${notice.urgent ? ' urgent' : ''}` },
      h('p', { class: notice.urgent ? 'alert warn small' : 'small muted' }, notice.text),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.hooks.openKeySettings() }, this.hooks.hasApiKey() ? 'Schlüssel neu eintragen' : 'Schlüssel eintragen')),
    );
  }

  private bump(): void {
    this.version++;
    this.hooks.changed();
  }

  /** What did not come the last time is asked for again, with what stands there now left in place meanwhile. */
  keepFresh(): void {
    if (this.chainsError ? Date.now() - this.chainsFailedAt >= RETRY_MS : this.chains && !this.hooks.bridge.relay.chainsFresh) void this.loadChains(true, true);
    if (!this.chains) return;
    for (const chainId of new Set([this.form.fromChain, this.form.toChain])) if (!this.tokens.has(chainId)) this.loadTokens(chainId);
  }

  private async loadChains(force = false, quiet = false): Promise<void> {
    if (this.reading || (this.chainsError && !force)) return;
    if (!quiet) this.chainsError = undefined;
    this.reading = this.hooks.bridge.relay
      .chains()
      .then((chains) => {
        const open = (list: readonly RelayChain[] = []) => list.map((chain) => `${chain.id}${chain.off ? '-' : chain.depositEnabled ? '' : '<'}`).join();
        const same = this.chains !== undefined && !this.chainsError && open(chains) === open(this.chains);
        this.chains = chains;
        this.chainsError = undefined;
        // (a list read again that says the same is not drawn again, and no offer on the page is lost)
        if (!same) this.ensureValidForm();
        return !same;
      })
      .catch((error) => {
        this.chainsFailedAt = Date.now();
        this.chainsError = error instanceof RelayError ? error.message : `Relay ist nicht erreichbar: ${(error as Error).message}`;
        return !this.chains;
      })
      .then((changed) => {
        this.reading = undefined;
        if (changed) this.bump();
      });
    await this.reading;
  }

  /** The app can send from this chain: a network of the app, or Solana with the app's Solana wallet. */
  private canSend(chainId: string): boolean {
    return chainId === SOLANA_CHAIN_ID ? this.hooks.bridge.solanaSide !== undefined : chainInfo(chainId) !== undefined;
  }

  /** Chains money can leave from: those the app has a network (or the Solana wallet) for and Relay takes deposits on. */
  private fromChains(): RelayChain[] {
    return (this.chains ?? []).filter((chain) => chain.depositEnabled && this.canSend(chain.id));
  }

  /** Every EVM chain of Relay that is on, and Solana; the app's own first, then Solana. */
  private toChains(): RelayChain[] {
    return this.ordered((this.chains ?? []).filter((chain) => !chain.off));
  }

  private ordered(all: readonly RelayChain[]): RelayChain[] {
    const own = all.filter((chain) => chainInfo(chain.id));
    const solana = all.filter((chain) => chain.id === SOLANA_CHAIN_ID);
    const other = all.filter((chain) => !chainInfo(chain.id) && chain.id !== SOLANA_CHAIN_ID).sort((a, b) => a.name.localeCompare(b.name));
    return [...own, ...solana, ...other];
  }

  /** The app's own chains that are off, for the end of a list: seen, but not to be chosen. */
  private offChoices(sending: boolean): RelayChain[] {
    return this.ordered(ownOff(this.chains ?? [])).filter((chain) => !sending || this.canSend(chain.id));
  }

  private chain(id: string): RelayChain | undefined {
    return this.chains?.find((chain) => chain.id === id);
  }

  private ensureValidForm(): void {
    const from = this.fromChains();
    const before = `${this.form.fromChain}>${this.form.toChain}`;
    // (an amount belongs to its token: it never stays when another one takes its place)
    if (!from.some((chain) => chain.id === this.form.fromChain) && from[0]) [this.form.fromChain, this.form.amount] = [from[0].id, ''];
    const to = this.chain(this.form.toChain);
    if (!to || to.off) this.form.toChain = this.toChains().find((chain) => chain.id !== this.form.fromChain)?.id ?? this.form.fromChain;
    // (an offer for a chain that went off meanwhile is none any more)
    if (before !== `${this.form.fromChain}>${this.form.toChain}`) this.changedForm();
  }

  /** Tokens to choose on a chain: the gas coin, the wallet's (on the start chain), Relay's list and found ones. */
  private tokenChoices(chainId: string, withWallet: boolean): RelayToken[] {
    const chain = this.chain(chainId);
    const out = new Map<string, RelayToken>();
    const add = (token: RelayToken) => {
      // base58 on Solana is case-sensitive
      const key = chainId === SOLANA_CHAIN_ID ? token.address : token.address.toLowerCase();
      if (!out.has(key)) out.set(key, token);
    };
    if (chain) add(chain.gas);
    else add({ chainId, address: NATIVE, symbol: chainInfo(chainId)?.gasSymbol ?? 'ETH', decimals: 18 });
    if (withWallet && chainId === SOLANA_CHAIN_ID) {
      for (const holding of this.hooks.bridge.solanaSide?.wallet.known?.holdings ?? []) {
        if (holding.amount > 0n) add({ chainId, address: holding.mint, symbol: holding.symbol, name: holding.name, decimals: holding.decimals, logoUrl: holding.logoUrl });
      }
    }
    if (withWallet) {
      for (const token of this.hooks.walletTokens()) {
        if (token.chainId === chainId && token.address && token.amount > 0n) {
          add({ chainId, address: token.address, symbol: token.symbol, decimals: token.decimals });
        }
      }
    }
    for (const token of chain?.featured ?? []) add(token);
    for (const token of this.tokens.get(chainId) ?? []) add(token);
    for (const token of this.found.get(chainId) ?? []) add(token);
    if (!this.tokens.has(chainId)) this.loadTokens(chainId);
    return [...out.values()];
  }

  private loadTokens(chainId: string): void {
    if (this.tokensLoading.has(chainId) || Date.now() - (this.tokensFailedAt.get(chainId) ?? -Infinity) < RETRY_MS) return;
    this.tokensLoading.add(chainId);
    this.hooks.bridge.relay
      .currencies(chainId)
      .then((tokens) => {
        this.tokens.set(chainId, tokens.filter((token) => token.verified !== false));
        this.bump();
      })
      .catch(() => {
        // the list stays at the gas coin and the featured tokens until it is asked for again
        this.tokensFailedAt.set(chainId, Date.now());
      })
      .finally(() => this.tokensLoading.delete(chainId));
  }

  private token(chainId: string, address: string, withWallet: boolean): RelayToken | undefined {
    return this.tokenChoices(chainId, withWallet).find((token) => sameAddress(token.address, address));
  }

  private changedForm(): void {
    this.plan = undefined;
    this.message = '';
  }

  // ------------------------------------------------------------------ form

  private formCard(): HTMLElement {
    const form = this.form;
    const fromChains = this.fromChains();
    const fromTokens = this.tokenChoices(form.fromChain, true);
    if (!fromTokens.some((token) => token.address === form.fromToken)) [form.fromToken, form.amount] = [fromTokens[0]?.address ?? nativeOf(form.fromChain), ''];
    const toTokens = this.tokenChoices(form.toChain, false);
    if (!toTokens.some((token) => token.address === form.toToken)) form.toToken = toTokens[0]?.address ?? nativeOf(form.toChain);
    const fromToken = this.token(form.fromChain, form.fromToken, true)!;
    const toToken = this.token(form.toChain, form.toToken, false)!;

    const fromChainSelect = chainSelect('Von Chain', fromChains, this.offChoices(true), form.fromChain, (id) => {
      form.fromChain = id;
      form.fromToken = nativeOf(id);
      form.amount = '';
      if (form.toChain === id && form.toToken === nativeOf(id)) {
        form.toToken = this.tokenChoices(id, false).find((token) => token.address !== nativeOf(id))?.address ?? nativeOf(id);
      }
      this.changedForm();
      this.bump();
    });
    const toChainSelect = chainSelect('Nach Chain', this.toChains(), this.offChoices(false), form.toChain, (id) => {
      form.toChain = id;
      form.toToken = nativeOf(id);
      // an address of the other kind of chain cannot receive here
      if (form.recipient && (id === SOLANA_CHAIN_ID) !== !form.recipient.trim().startsWith('0x')) form.recipient = '';
      this.search = '';
      this.changedForm();
      this.bump();
    });
    const fromTokenSelect = tokenSelect('Token senden', fromTokens, form.fromToken, (address) => {
      form.fromToken = address;
      form.amount = '';
      this.changedForm();
      this.bump();
    });
    const toTokenSelect = tokenSelect('Token erhalten', toTokens, form.toToken, (address) => {
      form.toToken = address;
      this.changedForm();
      this.bump();
    });

    const amount = h('input', {
      type: 'text',
      inputmode: 'decimal',
      placeholder: '0,0',
      'aria-label': 'Betrag',
      autocomplete: 'off',
      value: form.amount,
      class: 'bridge-amount',
    });
    amount.addEventListener('input', () => {
      form.amount = amount.value;
      if (this.plan) {
        this.changedForm();
        this.bump();
      }
    });
    const max = h('button', { type: 'button', class: 'secondary small-button' }, 'Max');
    max.addEventListener('click', () => {
      const from = { chain: form.fromChain, token: form.fromToken, amount: form.amount };
      void this.hooks.bridge
        .max(fromToken)
        .then((value) => {
          // (the user went on meanwhile: not the amount of the token chosen before)
          if (form.fromChain !== from.chain || form.fromToken !== from.token || form.amount !== from.amount) return;
          form.amount = plainAmount(value, fromToken.decimals);
          this.changedForm();
          this.bump();
        })
        .catch((error) => this.hooks.toast(errorText(error), true));
    });

    const balance = this.balanceLine(fromToken);
    const flip = h(
      'button',
      {
        type: 'button',
        class: 'icon-button bridge-flip',
        'aria-label': 'Richtung tauschen',
        onclick: () => {
          if (!this.canSend(form.toChain)) {
            this.hooks.toast(
              form.toChain === SOLANA_CHAIN_ID
                ? 'Von Solana sendet die App erst mit einer Solana-Wallet (Übersicht → Solana-Wallet einrichten).'
                : `Von ${this.chain(form.toChain)?.name ?? form.toChain} kann die App nicht senden.`,
              true,
            );
            return;
          }
          [form.fromChain, form.toChain] = [form.toChain, form.fromChain];
          [form.fromToken, form.toToken] = [form.toToken, form.fromToken];
          form.amount = '';
          this.changedForm();
          this.bump();
        },
      },
      icon('swap'),
    );

    const recipient = h('input', {
      type: 'text',
      placeholder: form.toChain === SOLANA_CHAIN_ID ? 'Solana-Adresse (leer: deine Solana-Wallet)' : '0x… (leer: diese Wallet)',
      'aria-label': 'Empfänger',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
      value: form.recipient,
    });
    recipient.addEventListener('input', () => {
      form.recipient = recipient.value;
      if (this.plan) {
        this.changedForm();
        this.bump();
      }
    });
    // the line under "Nach" names the receiving wallet: redraw once the field is left
    recipient.addEventListener('change', () => this.bump());
    const slippage = h(
      'select',
      { 'aria-label': 'Slippage' },
      ...SLIPPAGES.map((value) => h('option', { value, selected: value === form.slippage }, value === 'auto' ? 'Automatisch (Relay)' : `${value.replace('.', ',')} %`)),
    );
    onChoice(slippage, (value) => {
      form.slippage = value;
      this.changedForm();
    });

    const searchBox = this.searchBox(form.toChain);
    const destination = destinationNote({
      fromChain: form.fromChain,
      toChain: form.toChain,
      recipient: form.recipient,
      evmAddress: this.hooks.bridge.evmAddress,
      solanaAddress: this.hooks.bridge.solanaSide?.address,
    });
    const quote = h(
      'button',
      { type: 'button', class: 'primary wide', disabled: this.quoting || this.hooks.busy() },
      this.quoting ? 'Frage Relay …' : 'Angebot holen',
    );
    quote.addEventListener('click', () => this.getQuote());

    return h(
      'section',
      { class: 'card bridge-card' },
      h(
        'div',
        { class: 'bridge-side' },
        h('div', { class: 'bridge-side-head' }, h('span', { class: 'muted small' }, 'Von'), balance),
        h('div', { class: 'bridge-pickers' }, chainBadge(this.chain(form.fromChain)), fromChainSelect, tokenAvatar(fromToken.symbol, form.fromChain, tokenAddress(fromToken), fromToken.logoUrl, false), fromTokenSelect),
        h('div', { class: 'row-input' }, amount, max),
      ),
      h('div', { class: 'bridge-flip-row' }, flip),
      h(
        'div',
        { class: 'bridge-side' },
        h(
          'div',
          { class: 'bridge-side-head' },
          h('span', { class: 'muted small' }, 'Nach'),
          // what arrives, and (as Relay values it) in dollars
          this.plan
            ? h(
                'strong',
                {},
                `≈ ${formatAmount(this.plan.quote.amountOut, this.plan.quote.tokenOut.decimals)} ${this.plan.quote.tokenOut.symbol}`,
                this.plan.quote.usdOut !== undefined ? h('span', { class: 'muted' }, ` · ${money(this.plan.quote.usdOut)}`) : null,
              )
            : null,
        ),
        h('div', { class: 'bridge-pickers' }, chainBadge(this.chain(form.toChain)), toChainSelect, tokenAvatar(toToken.symbol, form.toChain, tokenAddress(toToken), toToken.logoUrl, false), toTokenSelect),
        searchBox,
        destination ? h('p', { class: `small bridge-destination ${destination.warn ? 'warning' : 'muted'}` }, destination.text) : null,
        ...(destination?.other ? this.hooks.receiverLines(form.recipient.trim(), form.toChain === SOLANA_CHAIN_ID) : []),
      ),
      h('details', { class: 'bridge-more' }, h('summary', {}, 'Empfänger und Slippage'), h('label', { class: 'field' }, h('span', {}, 'Empfänger'), recipient), h('label', { class: 'field' }, h('span', {}, 'Höchste Slippage'), slippage)),
      this.message ? h('p', { class: 'error small' }, this.message) : null,
      quote,
    );
  }

  private balanceLine(token: RelayToken): HTMLElement {
    const key = `${token.chainId}:${token.address}`;
    if (!this.balance || this.balance.key !== key) {
      const known = this.hooks.walletTokens().find((entry) => entry.chainId === token.chainId && (entry.address ?? NATIVE).toLowerCase() === token.address.toLowerCase());
      this.balance = { key, amount: known?.amount, loading: true };
      void this.hooks.bridge
        .balance(token)
        .then((amount) => {
          if (this.balance?.key === key) this.balance = { key, amount, loading: false };
        })
        .catch(() => {
          if (this.balance?.key === key) this.balance = { key, amount: this.balance.amount, loading: false };
        })
        .finally(() => this.bump());
    }
    const amount = this.balance.amount;
    return h(
      'span',
      { class: 'small muted' },
      amount === undefined ? (this.balance.loading ? 'Guthaben …' : '') : `Guthaben ${formatAmount(amount, token.decimals)} ${token.symbol}`,
    );
  }

  /** Search for another token on the target chain (name, symbol or address). */
  private searchBox(chainId: string): HTMLElement {
    const input = h('input', {
      type: 'search',
      placeholder: 'Name oder 0x…',
      'aria-label': 'Token suchen',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
      value: this.search,
    });
    const run = () => {
      const term = input.value.trim();
      this.search = term;
      if (!term || this.searching) return;
      this.searching = true;
      this.bump();
      this.hooks.bridge.relay
        .currencies(chainId, term)
        .then((tokens) => {
          if (!tokens.length) {
            this.hooks.toast(`Relay kennt auf ${this.chain(chainId)?.name ?? chainId} keinen Token „${term}“.`, true);
            return;
          }
          const list = this.found.get(chainId) ?? [];
          for (const token of tokens) if (!list.some((known) => known.address === token.address)) list.push(token);
          this.found.set(chainId, list);
          this.form.toToken = tokens[0]!.address;
          this.changedForm();
          if (tokens[0]!.verified === false) this.hooks.toast(`${tokens[0]!.symbol} ist bei Relay nicht geprüft: Adresse vergleichen.`, true);
        })
        .catch((error) => this.hooks.toast(errorText(error), true))
        .finally(() => {
          this.searching = false;
          this.bump();
        });
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run();
    });
    return h(
      'div',
      { class: 'row-input bridge-search' },
      input,
      h('button', { type: 'button', class: 'secondary small-button', disabled: this.searching, onclick: run, 'aria-label': 'Token suchen' }, icon('search')),
    );
  }

  private getQuote(): void {
    if (this.quoting) return;
    const form = this.form;
    const from = this.token(form.fromChain, form.fromToken, true);
    const to = this.token(form.toChain, form.toToken, false);
    if (!from || !to) return;
    this.message = amountHint(form.amount);
    if (this.message) return this.bump();
    this.quoting = true;
    this.message = '';
    this.plan = undefined;
    this.bump();
    this.hooks.bridge
      .prepare({ from, to, amount: typedAmount(form.amount), recipient: form.recipient, slippagePercent: form.slippage === 'auto' ? undefined : Number(form.slippage) })
      .then((plan) => {
        this.plan = plan;
      })
      .catch((error) => {
        this.message = errorText(error);
      })
      .finally(() => {
        this.quoting = false;
        this.bump();
      });
  }

  // ------------------------------------------------------------------ quote and sending

  private planCard(): HTMLElement | null {
    const plan = this.plan;
    if (!plan) return null;
    const { quote } = plan;
    const send = h('button', { type: 'button', class: 'primary wide', disabled: this.hooks.busy() }, 'Jetzt senden');
    send.addEventListener('click', () => void this.send());
    return h(
      'section',
      { class: 'card bridge-plan' },
      h('h2', {}, 'Angebot von Relay'),
      h(
        'div',
        { class: 'trade-preview' },
        h('span', { class: 'trade-token' }, tokenAvatar(quote.tokenIn.symbol, quote.tokenIn.chainId, tokenAddress(quote.tokenIn), quote.tokenIn.logoUrl), h('strong', {}, quote.tokenIn.symbol)),
        h('span', { class: 'trade-arrow', 'aria-hidden': 'true' }, icon('chevron')),
        h('span', { class: 'trade-token' }, tokenAvatar(quote.tokenOut.symbol, chainInfo(quote.tokenOut.chainId) ? quote.tokenOut.chainId : undefined, tokenAddress(quote.tokenOut), quote.tokenOut.logoUrl), h('strong', {}, quote.tokenOut.symbol)),
      ),
      ...plan.lines.map((line, index) => h('p', { class: index < 2 ? 'big' : 'small' }, line)),
      ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
      quote.fees.length
        ? h(
            'details',
            {},
            h('summary', {}, 'Gebühren im Einzelnen'),
            h('ul', { class: 'plain small' }, ...quote.fees.map((fee) => h('li', {}, feeLine(fee)))),
          )
        : null,
      h('p', { class: 'small muted' }, `Stand ${clock(plan.at)}. Ist das Angebot älter als ${QUOTE_MAX_AGE_MS / 1000} s, fragt die App vor dem Senden neu.`),
      send,
    );
  }

  private async send(): Promise<void> {
    let plan = this.plan;
    if (!plan || this.hooks.busy()) return;
    if (!(await this.hooks.authenticate('Bridge bestätigen'))) {
      this.hooks.toast('Nicht bestätigt: nichts gesendet.', true);
      return;
    }
    this.hooks.setBusy(true);
    this.bump();
    try {
      if (Date.now() - plan.at > QUOTE_MAX_AGE_MS) {
        this.hooks.toast('Hole ein frisches Angebot …');
        const fresh = await this.hooks.bridge.prepare(plan.input);
        // a worse price is shown again; the same or better is sent at once
        if (fresh.quote.minOut * 1000n < plan.quote.minOut * 995n) {
          this.plan = fresh;
          this.hooks.toast('Der Kurs hat sich geändert. Bitte das neue Angebot prüfen.', true);
          return;
        }
        plan = fresh;
      }
      const { quote } = plan;
      const title = `${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} → ${formatAmount(quote.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol}`;
      const entry = (hash: string): WalletTx => ({
        at: Date.now(),
        chainId: quote.request.fromChainId,
        kind: 'bridge',
        title,
        detail: `Relay nach ${chainName(quote.request.toChainId, this.chain(quote.request.toChainId)?.name)}`,
        hash,
        status: 'pending',
        to: { chainId: quote.request.toChainId, token: quote.tokenOut.address },
        relay: { ...(quote.statusPath ? { statusPath: quote.statusPath } : {}), ...(quote.requestId ? { requestId: quote.requestId } : {}) },
      });
      // in the history from the moment the money leaves: the app may be closed before the block
      let first: string | undefined;
      const result = await this.hooks.bridge
        .execute(plan, (text) => this.hooks.toast(text), ({ hash, ...known }) => {
          this.hooks.history.sent({ ...entry(hash), ...known }, first);
          first ??= hash;
        })
        .catch((error: unknown) => {
          // clear that it did not go out; without a confirmation it stays open and is looked up
          if (first !== undefined && !/Keine Bestätigung/.test(errorText(error))) this.hooks.history.setStatus(quote.request.fromChainId, first, 'failed');
          throw error;
        });
      this.hooks.history.add(entry(result.depositHash));
      if (plan.otherRecipient) this.hooks.receiverUsed(quote.request.recipient, quote.request.toChainId === SOLANA_CHAIN_ID);
      this.hooks.log.push('meldung', undefined, `Bridge über Relay: ${title} von ${chainName(quote.request.fromChainId)} nach ${chainName(quote.request.toChainId, this.chain(quote.request.toChainId)?.name)}: ${result.depositHash}`);
      this.hooks.log.flush();
      this.hooks.toast('Gesendet. Relay zahlt am Ziel aus …');
      const transfer: Transfer = { plan, depositHash: result.depositHash, status: { state: 'waiting', inTxHashes: [], txHashes: [] }, startedAt: Date.now() };
      this.transfers.unshift(transfer);
      this.plan = undefined;
      this.form.amount = '';
      this.balance = undefined;
      void this.follow(transfer);
    } catch (error) {
      const text = errorText(error);
      this.message = text;
      this.hooks.toast(text, true);
      this.hooks.log.push('warnung', undefined, `Bridge: ${text}`);
      this.hooks.log.flush();
    } finally {
      this.hooks.setBusy(false);
      this.hooks.reloadBalances([plan.quote.request.fromChainId]);
      this.bump();
    }
  }

  /** The page follows this transfer itself just now (after a restart of the app nobody does: ui.ts, settlePending). */
  following(hash: string): boolean {
    return this.transfers.some((transfer) => transfer.depositHash === hash && !isFinal(transfer.status.state));
  }

  private async follow(transfer: Transfer): Promise<void> {
    const { quote } = transfer.plan;
    const status = await this.hooks.bridge.follow(quote, (next) => {
      transfer.status = next;
      this.bump();
    });
    transfer.status = status;
    const fromChain = quote.request.fromChainId;
    if (isFinal(status.state)) {
      const ok = status.state === 'success';
      this.hooks.history.setStatus(fromChain, transfer.depositHash, ok ? 'ok' : 'failed');
      const text = ok
        ? `Bridge angekommen: ${formatAmount(quote.amountOut, quote.tokenOut.decimals)} ${quote.tokenOut.symbol} auf ${chainName(quote.request.toChainId, this.chain(quote.request.toChainId)?.name)}.`
        : status.state === 'refund'
          ? `Bridge zurückerstattet${status.failReason ? ` (${status.failReason})` : ''}: ${quote.refund?.symbol ?? quote.tokenIn.symbol} ${quote.refund && quote.refund.chainId !== fromChain ? `kommt auf ${chainName(quote.refund.chainId, this.chain(quote.refund.chainId)?.name)} an` : `ist wieder auf ${chainName(fromChain)}`}.`
          : `Bridge fehlgeschlagen${status.failReason ? ` (${status.failReason})` : ''}.`;
      this.hooks.toast(text, !ok);
      this.hooks.log.push(ok ? 'meldung' : 'warnung', undefined, `${text} ${transfer.depositHash}`);
      this.hooks.log.flush();
    }
    this.hooks.reloadBalances([fromChain, quote.request.toChainId]);
    this.bump();
  }

  private transfersCard(): HTMLElement | null {
    if (!this.transfers.length) return null;
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, this.transfers.slice(0, 5).some((transfer) => !isFinal(transfer.status.state)) ? 'Unterwegs' : 'Gerade überwiesen'),
      h(
        'ul',
        { class: 'wallet-txs' },
        ...this.transfers.slice(0, 5).map((transfer) => {
          const { quote } = transfer.plan;
          const state = transfer.status.state;
          const toChain = this.chain(quote.request.toChainId);
          const outHash = transfer.status.txHashes[0];
          const explorer = toChain?.explorerUrl ?? chainInfo(quote.request.toChainId)?.explorer;
          return h(
            'li',
            { class: `wallet-tx${state === 'failure' ? ' failed' : ''}` },
            h('span', { class: 'tx-icon tx-bridge', 'aria-hidden': 'true' }, icon('bridge')),
            h(
              'span',
              { class: 'tx-main' },
              h('strong', {}, `${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol} → ${quote.tokenOut.symbol}`),
              h('span', { class: 'small muted' }, `${chainName(quote.request.fromChainId)} → ${chainName(quote.request.toChainId, toChain?.name)} · ${relative(transfer.startedAt)}`),
            ),
            h('span', { class: `badge ${state === 'success' ? 'good' : state === 'failure' || state === 'refund' ? 'bad' : 'warn'}` }, STATE_TEXT[state]),
            outHash && explorer
              ? h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Auszahlung im Explorer öffnen', onclick: () => this.hooks.openUrl(`${explorer}/tx/${outHash}`) }, icon('external'))
              : null,
          );
        }),
      ),
    );
  }

  private recentCard(): HTMLElement | null {
    const list = this.hooks.history.list().filter((tx) => tx.kind === 'bridge').slice(0, 5);
    if (!list.length) return null;
    return h(
      'section',
      { class: 'card' },
      h('h2', {}, 'Letzte Bridges'),
      h(
        'ul',
        { class: 'wallet-txs' },
        ...list.map((tx) => {
          const explorer = explorerOf(tx.chainId);
          return h(
            'li',
            { class: `wallet-tx${tx.status === 'failed' ? ' failed' : ''}` },
            h('span', { class: 'tx-icon tx-bridge', 'aria-hidden': 'true' }, icon('bridge')),
            h('span', { class: 'tx-main' }, h('strong', {}, readableAmounts(tx.title)), h('span', { class: 'small muted' }, dotted([tx.detail, chainLabel(tx.chainId), relative(tx.at)]))),
            tx.status === 'pending' ? h('span', { class: 'badge warn' }, 'läuft') : tx.status === 'failed' ? h('span', { class: 'badge bad' }, 'fehlgeschlagen') : null,
            explorer
              ? h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Im Explorer öffnen', onclick: () => this.hooks.openUrl(`${explorer}/tx/${tx.hash}`) }, icon('external'))
              : null,
          );
        }),
      ),
    );
  }

  private aboutCard(): HTMLElement {
    return h(
      'section',
      { class: 'card muted-card' },
      h(
        'p',
        { class: 'small muted' },
        'Über Relay (relay.link): Relay zahlt am Ziel aus, sobald die Einzahlung angekommen ist, meist in Sekunden. Kommt weniger als das Minimum an, erstattet Relay zurück. Die App gibt nur den Betrag frei und prüft vorher, dass das Geld an die gewählte Adresse geht.',
      ),
    );
  }
}

function errorText(error: unknown): string {
  if (error instanceof BridgeError || error instanceof RelayError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

function tokenAddress(token: RelayToken): string | undefined {
  return isNativeToken(token) || token.chainId === SOLANA_CHAIN_ID ? undefined : token.address;
}

function chainBadge(chain: RelayChain | undefined): HTMLElement {
  const box = h('span', { class: 'bridge-chain-logo', 'aria-hidden': 'true' });
  const url = chain ? (chainLogoUrl(chain.id) ?? chainLogoUrl(chain.name) ?? remoteLogoUrl(chain.iconUrl)) : undefined;
  if (url) {
    const image = h('img', { src: url, alt: '' });
    image.addEventListener('error', () => image.remove());
    box.appendChild(image);
  }
  return box;
}

function chainSelect(label: string, chains: readonly RelayChain[], off: readonly RelayChain[], value: string, onChange: (id: string) => void): HTMLSelectElement {
  const select = h('select', { 'aria-label': label });
  // Solana counts as the app's own (it has a Solana wallet, or can get one)
  const isOwn = (chain: RelayChain) => chainInfo(chain.id) !== undefined || chain.id === SOLANA_CHAIN_ID;
  const own = chains.filter(isOwn);
  const other = chains.filter((chain) => !isOwn(chain));
  const option = (chain: RelayChain) => h('option', { value: chain.id, selected: chain.id === value }, chainInfo(chain.id) || chain.id === SOLANA_CHAIN_ID ? chainLabel(chain.id) : chain.name);
  if (own.length && other.length) {
    const group = (name: string, list: RelayChain[]) => {
      const element = document.createElement('optgroup');
      element.label = name;
      append(element, list.map(option));
      return element;
    };
    append(select, [group('In der App', own), group('Weitere Chains', other)]);
  } else {
    append(select, chains.map(option));
  }
  append(select, off.map((chain) => h('option', { value: chain.id, disabled: true, selected: chain.id === value }, `${chainName(chain.id, chain.name)} (bei Relay gerade aus)`)));
  onChoice(select, onChange);
  return select;
}

function tokenSelect(label: string, tokens: readonly RelayToken[], value: string, onChange: (address: string) => void): HTMLSelectElement {
  const select = h('select', { 'aria-label': label });
  for (const token of tokens) {
    select.appendChild(h('option', { value: token.address, selected: token.address === value }, isNativeToken(token) ? token.symbol : `${token.symbol}${token.name && token.name !== token.symbol ? ` · ${token.name}` : ''}`));
  }
  onChoice(select, onChange);
  return select;
}

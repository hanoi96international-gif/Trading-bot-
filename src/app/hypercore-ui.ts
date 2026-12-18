// HyperCore in the app: the wallet's spot account on Hyperliquid's own chain (balances in the wallet card), HYPE
// between HyperEVM and HyperCore (tab Swap → Bridge), swapping on HyperCore's spot market (tab Swap → HyperCore) and
// the switch between HyperEVM's small and big blocks. What is sent is shown in full and confirmed (fingerprint or
// PIN with the app lock) before it is signed; the signatures are made in the app (src/hypercore.ts).
import { formatUnits, parseUnits } from 'ethers';
import { forgetBigBlocks } from '../chain.ts';
import { HYPERCORE_ID } from '../chains.ts';
import type { HttpResponse } from '../http.ts';
import {
  type CoreBalance,
  type CoreMarket,
  type CoreSwapPlan,
  CoreSwapError,
  HYPEREVM_ID,
  HYPE_CORE,
  HYPE_SYSTEM_ADDRESS,
  MIN_ORDER_USD,
  SPOT_SEND_FIELDS,
  SPOT_TAKER_FEE,
  bigBlocksAction,
  exchangeBody,
  exchangeRequest,
  findPair,
  hypeCoreAmount,
  infoRequest,
  orderAction,
  parseBook,
  parseExchange,
  parseOrderResult,
  parseSpotBalances,
  parseSpotMarket,
  planCoreSwap,
  signL1Action,
  signUserAction,
  spotSendAction,
  swapTargets,
  tokenUsd,
} from '../hypercore.ts';
import { sleep } from '../timers.ts';
import type { ApiRequest } from './device.ts';
import { type Child, h, money } from './dom.ts';
import type { LogBuffer } from './engine.ts';
import { tokenAvatar } from './logos.ts';
import { sendAndWait } from './tx.ts';
import type { WalletHistory } from './wallet-history.ts';
import { type WalletHome, formatAmount } from './wallet-home.ts';

const TIMEOUT_MS = 15_000;
/** Tokens, pairs and prices of HyperCore's spot market (370 KB): read again after this time. */
const MARKET_MAX_AGE_MS = 10 * 60_000;
/** The balances with the wallet card's: at most this old. */
const BALANCES_MAX_AGE_MS = 60_000;
/** A failed reading is not tried again before this. */
const RETRY_AFTER_MS = 30_000;
/** HYPE that stays on HyperEVM for gas when "Max" moves HYPE to HyperCore. */
const GAS_RESERVE = parseUnits('0.02', 18);
/** How long the app waits to see a transfer arrive on the other side. */
const ARRIVAL_WAIT_MS = 90_000;
const SLIPPAGES = [0.5, 1, 2, 3];

type Request = (call: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export interface HyperCoreViewHooks {
  /** platform.request: undefined in an old app without it. */
  request: Request | undefined;
  wallet: WalletHome;
  history: WalletHistory;
  log: LogBuffer;
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  /** Fingerprint or PIN, then the trade; one at a time in the whole app. */
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  /** Read the wallet's balances on these chains again. */
  reloadBalances(chainIds: string[]): void;
  /** Relay's form with HYPE on HyperEVM as the target (from another chain). */
  relayToHyperEvm(): void;
  openSwap(): void;
  openBridge(): void;
  /** Something changed: draw the page again. */
  changed(): void;
}

/** A balance on HyperCore as the wallet shows it. */
export interface CoreHolding {
  token: number;
  coin: string;
  /** Whole tokens. */
  amount: number;
  /** Not held by open orders. */
  available: number;
  /** The balance in the token's smallest unit (its weiDecimals on HyperCore). */
  units: bigint;
  decimals: number;
  usd?: number;
}

export class HyperCoreError extends Error {}

/** Hyperliquid's answers in German where the app knows them. */
export function coreErrorText(error: string): string {
  if (/must deposit before performing actions|does not exist/i.test(error)) {
    return 'HyperCore kennt diese Wallet noch nicht: erst HYPE nach HyperCore bringen (Swap → Bridge).';
  }
  if (/insufficient (spot )?balance/i.test(error)) return 'Zu wenig Guthaben auf HyperCore.';
  if (/could not immediately match/i.test(error)) return 'Kein Angebot im Orderbuch innerhalb der Slippage: nichts getauscht.';
  if (/minimum value of \$?10/i.test(error)) return `HyperCore nimmt Orders erst ab ${MIN_ORDER_USD} $.`;
  return `HyperCore: ${error}`;
}

const SPACE = /\s/g;

/** "0,5" or "0.5" as a number; undefined if it is none. */
function typedNumber(text: string): number | undefined {
  const clean = text.trim().replace(SPACE, '').replace(',', '.');
  if (!/^\d*\.?\d+$/.test(clean)) return undefined;
  const value = Number(clean);
  return value > 0 ? value : undefined;
}

function num(value: number, digits = 6): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: digits });
}

export class HyperCoreView {
  /** Goes up with every change: part of the page's signature. */
  version = 0;
  private address?: string;
  private balances?: CoreBalance[];
  private balancesAt?: number;
  private failedAt?: number;
  private error?: string;
  private loading = false;
  private market?: CoreMarket;
  private marketAt?: number;
  private marketLoading?: Promise<CoreMarket>;
  /** HYPE of the wallet on HyperEVM (wei). */
  private evmHype?: bigint;
  /** The wallet's HyperEVM transactions go to the big blocks; undefined: not known. */
  private bigBlocks?: boolean;
  private lastNonce = 0;
  private readonly bridgeForm = { toCore: true, amount: '' };
  private readonly swapForm: { pay: number; receive: number; amount: string; slippage: number } = { pay: HYPE_CORE.index, receive: 0, amount: '', slippage: 1 };
  private plan?: { plan: CoreSwapPlan; payAmount: number; at: number };
  private quoting = false;
  private swapMessage = '';
  private bridgeMessage = '';
  private bridgeElement?: { key: string; element: HTMLElement };
  private swapElement?: { key: string; element: HTMLElement };

  constructor(private readonly hooks: HyperCoreViewHooks) {}

  private bump(): void {
    this.version++;
    this.hooks.changed();
  }

  get supported(): boolean {
    return this.hooks.request !== undefined;
  }

  // ------------------------------------------------------------------ reading

  private async call(body: string, url: 'info' | 'exchange'): Promise<unknown> {
    const request = this.hooks.request;
    if (!request) throw new HyperCoreError('Diese App-Version erreicht HyperCore nicht. Bitte die App aktualisieren.');
    const call = url === 'info' ? { ...infoRequest({}), body } : exchangeRequest(body);
    for (let attempt = 0; ; attempt++) {
      const response = await request(call, TIMEOUT_MS);
      if (response.status === 429 && attempt === 0 && url === 'info') {
        await sleep(2_000);
        continue;
      }
      if (response.status !== 200) {
        throw new HyperCoreError(response.status === 429 ? 'HyperCore: zu viele Anfragen, gleich noch einmal.' : `HyperCore antwortet nicht (HTTP ${response.status || '–'}).`);
      }
      try {
        return JSON.parse(response.body);
      } catch {
        throw new HyperCoreError('HyperCore: unlesbare Antwort.');
      }
    }
  }

  private info(body: Record<string, unknown>): Promise<unknown> {
    return this.call(JSON.stringify(body), 'info');
  }

  private loadMarket(maxAgeMs = MARKET_MAX_AGE_MS): Promise<CoreMarket> {
    if (this.market && this.marketAt !== undefined && Date.now() - this.marketAt < maxAgeMs) return Promise.resolve(this.market);
    if (this.marketLoading) return this.marketLoading;
    this.marketLoading = this.info({ type: 'spotMetaAndAssetCtxs' })
      .then((body) => {
        this.market = parseSpotMarket(body);
        this.marketAt = Date.now();
        return this.market;
      })
      .finally(() => {
        this.marketLoading = undefined;
      });
    return this.marketLoading;
  }

  /** Reads the balances on HyperCore (and HYPE on HyperEVM) unless they are younger than `maxAgeMs`. */
  refresh(maxAgeMs = BALANCES_MAX_AGE_MS): void {
    const address = this.hooks.wallet.engineAddress();
    if (!address || !this.supported || this.loading) return;
    const now = Date.now();
    if (address === this.address && this.balancesAt !== undefined && now - this.balancesAt < maxAgeMs) return;
    if (maxAgeMs > 0 && this.failedAt !== undefined && now - this.failedAt < RETRY_AFTER_MS) return;
    this.loading = true;
    void this.read(address).finally(() => {
      this.loading = false;
      this.bump();
    });
  }

  private async read(address: string): Promise<void> {
    if (address !== this.address) {
      this.balances = undefined;
      this.evmHype = undefined;
      this.bigBlocks = undefined;
    }
    this.address = address;
    try {
      const balances = parseSpotBalances(await this.info({ type: 'spotClearinghouseState', user: address }));
      if (balances.some((balance) => Number(balance.total) > 0)) await this.loadMarket();
      this.balances = balances;
      this.balancesAt = Date.now();
      this.error = undefined;
      this.failedAt = undefined;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.failedAt = Date.now();
    }
    // HyperEVM's side: HYPE for the bridge, and where the wallet's transactions go
    const provider = this.hooks.wallet.provider(HYPEREVM_ID);
    const [hype, big] = await Promise.allSettled([provider.getBalance(address), provider.send('eth_usingBigBlocks', [address])]);
    if (hype.status === 'fulfilled') this.evmHype = hype.value;
    if (big.status === 'fulfilled') this.bigBlocks = big.value === true;
  }

  /** The balances with something in them, the most valuable first. */
  holdings(): CoreHolding[] {
    const out: CoreHolding[] = [];
    for (const balance of this.balances ?? []) {
      const amount = Number(balance.total);
      if (!(amount > 0)) continue;
      const token = this.market?.tokens.get(balance.token);
      const decimals = token?.weiDecimals ?? 8;
      let units = 0n;
      try {
        units = parseUnits(balance.total, decimals);
      } catch {
        // more decimals than the token has: shown as a number only
      }
      const price = this.market ? tokenUsd(this.market, balance.token) : undefined;
      out.push({
        token: balance.token,
        coin: balance.coin,
        amount,
        available: Math.max(0, amount - Number(balance.hold)),
        units,
        decimals,
        usd: price === undefined ? undefined : amount * price,
      });
    }
    return out.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
  }

  /** Dollar value of everything on HyperCore (undefined before the first reading). */
  totalUsd(): number | undefined {
    if (!this.balances) return undefined;
    return this.holdings().reduce((sum, holding) => sum + (holding.usd ?? 0), 0);
  }

  private coreHype(): CoreHolding | undefined {
    return this.holdings().find((holding) => holding.token === HYPE_CORE.index);
  }

  // ------------------------------------------------------------------ wallet card

  /** Rows of the wallet card's token list: the tokens on HyperCore (a tap opens the swap on HyperCore). */
  walletItems(): { usd?: number; element: HTMLElement }[] {
    this.refresh();
    return this.holdings().map((holding) => ({
      usd: holding.usd,
      element: h(
        'li',
        { class: 'wallet-token wallet-core', onclick: () => this.hooks.openSwap() },
        tokenAvatar(holding.coin, HYPERCORE_ID),
        h('span', { class: 'wallet-symbol' }, h('strong', {}, holding.coin), h('span', { class: 'small muted' }, 'HyperCore')),
        h(
          'span',
          { class: 'wallet-values' },
          h('span', { class: 'wallet-usd' }, holding.usd === undefined ? '–' : money(holding.usd)),
          h('span', { class: 'wallet-amount small muted' }, num(holding.amount, 8)),
        ),
      ),
    }));
  }

  /**
   * The line about HyperEVM's blocks with the switch, where it matters: the wallet has a HyperCore account or is
   * already on the big blocks.
   */
  blocksLine(): HTMLElement | null {
    if (this.bigBlocks === undefined || (!this.bigBlocks && !this.holdings().length)) return null;
    const on = this.bigBlocks;
    return h(
      'div',
      { class: 'core-blocks' },
      h(
        'p',
        { class: 'small muted' },
        on
          ? 'HyperEVM: große Blöcke an (bis 30 Mio. Gas je Transaktion, etwa ein Block je Minute: jede Transaktion der Wallet wartet darauf).'
          : 'HyperEVM: kleine Blöcke (bis 3 Mio. Gas je Transaktion, ein Block je Sekunde).',
      ),
      h(
        'button',
        { type: 'button', class: 'secondary small-button core-blocks-switch', onclick: () => this.blocksDialog(!on) },
        on ? 'Große Blöcke ausschalten' : 'Große Blöcke einschalten',
      ),
    );
  }

  private blocksDialog(on: boolean): void {
    const lines = on
      ? [
          'Ein großer Block von HyperEVM fasst 30 Mio. Gas statt 3 Mio. Das braucht eine Position, deren Abziehen mehr Gas kostet, als ein kleiner Block fasst (ältere Ramses-Positionen).',
          'Danach wartet jede Transaktion der Wallet auf HyperEVM auf den nächsten großen Block, etwa eine Minute. Wieder ausschalten geht hier.',
          'Von Hand ist das selten nötig: Braucht eine Transaktion des Bots oder einer Seite im Browser der App mehr als 3 Mio. Gas, schaltet die App selbst für diese eine Transaktion um und danach zurück.',
          'HyperCore schaltet nur für eine Wallet mit Guthaben auf HyperCore um (ramses.xyz nennt mindestens 0,1 HYPE).',
        ]
      : ['Die Transaktionen der Wallet auf HyperEVM gehen wieder in die kleinen Blöcke: ein Block je Sekunde, höchstens 3 Mio. Gas je Transaktion.'];
    this.hooks.openDialog(
      on ? 'Große Blöcke einschalten?' : 'Große Blöcke ausschalten?',
      lines.map((line) => h('p', { class: 'small' }, line)),
      on ? 'Einschalten' : 'Ausschalten',
      () => {
        void this.hooks.runTrade(on ? 'Große Blöcke einschalten' : 'Große Blöcke ausschalten', () => this.setBigBlocks(on));
        return true;
      },
    );
  }

  /** Signs and sends evmUserModify. */
  async setBigBlocks(on: boolean): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    const action = bigBlocksAction(on);
    const nonce = this.nonce();
    const signature = await signL1Action(this.signer(), action, nonce);
    await this.exchange(exchangeBody(action, nonce, signature));
    forgetBigBlocks(HYPEREVM_ID, engine.address);
    engine.bigBlocksSetByHand(HYPEREVM_ID);
    this.bigBlocks = on;
    this.hooks.log.push('info', undefined, on ? 'HyperEVM: große Blöcke eingeschaltet.' : 'HyperEVM: große Blöcke ausgeschaltet.');
    this.hooks.toast(on ? 'Große Blöcke eingeschaltet.' : 'Große Blöcke ausgeschaltet.');
    this.balancesAt = undefined;
    this.bump();
  }

  // ------------------------------------------------------------------ actions

  /** Nonces of HyperCore: the time in ms, never twice. */
  private nonce(): number {
    this.lastNonce = Math.max(Date.now(), this.lastNonce + 1);
    return this.lastNonce;
  }

  private signer() {
    const wallet = this.hooks.wallet;
    return wallet.requireEngine().signerOn(wallet.provider(HYPEREVM_ID));
  }

  private async exchange(body: string): Promise<unknown> {
    const answer = parseExchange(await this.call(body, 'exchange'));
    if (!answer.ok) throw new HyperCoreError(coreErrorText(answer.error));
    return answer.data;
  }

  /** HYPE from HyperEVM to HyperCore: a transfer to 0x2222…2222 on HyperEVM. */
  async toCore(wei: bigint, progress: (text: string) => void = () => undefined): Promise<void> {
    const wallet = this.hooks.wallet;
    const engine = wallet.requireEngine();
    // HyperCore keeps 8 decimals: the rest stays on HyperEVM
    const value = (wei / 10n ** 10n) * 10n ** 10n;
    if (value <= 0n) throw new HyperCoreError('Zu wenig: HyperCore rechnet mit 8 Nachkommastellen.');
    const before = this.coreHype()?.amount ?? 0;
    progress('Sende HYPE nach HyperCore …');
    const receipt = await engine
      .sendLock(HYPEREVM_ID)
      .run(() => sendAndWait(wallet, HYPEREVM_ID, { to: HYPE_SYSTEM_ADDRESS, data: '0x', value }, (message) => new HyperCoreError(message)));
    const shown = `${num(Number(formatUnits(value, 18)), 8)} HYPE`;
    this.hooks.history.add({ at: Date.now(), chainId: HYPEREVM_ID, kind: 'bridge', title: `${shown} nach HyperCore`, detail: 'HyperEVM → HyperCore', hash: receipt.hash, status: 'ok' });
    this.hooks.log.push('info', undefined, `${shown} von HyperEVM nach HyperCore gesendet (${receipt.hash}).`);
    progress('Warte, bis die HYPE auf HyperCore sind …');
    const arrived = await this.waitFor(async () => {
      await this.read(engine.address);
      return (this.coreHype()?.amount ?? 0) > before;
    });
    this.hooks.reloadBalances([HYPEREVM_ID]);
    this.hooks.toast(arrived ? `${shown} sind auf HyperCore.` : `${shown} gesendet; HyperCore zeigt sie noch nicht (gleich noch einmal schauen).`);
    this.bump();
  }

  /** HYPE from HyperCore to HyperEVM: spotSend to 0x2222…2222 on HyperCore, signed by the wallet. */
  async toEvm(amount: string, progress: (text: string) => void = () => undefined): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    const time = this.nonce();
    const action = spotSendAction(HYPE_SYSTEM_ADDRESS, HYPE_CORE, amount, time);
    const signature = await signUserAction(this.signer(), action, 'HyperliquidTransaction:SpotSend', SPOT_SEND_FIELDS);
    const before = this.evmHype ?? 0n;
    progress('Sende HYPE nach HyperEVM …');
    await this.exchange(exchangeBody(action, time, signature));
    const shown = `${num(Number(amount), 8)} HYPE`;
    this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'bridge', title: `${shown} nach HyperEVM`, detail: 'HyperCore → HyperEVM', hash: `core-${time}`, status: 'ok' });
    this.hooks.log.push('info', undefined, `${shown} von HyperCore nach HyperEVM gesendet.`);
    progress('Warte, bis die HYPE auf HyperEVM sind …');
    const arrived = await this.waitFor(async () => {
      await this.read(engine.address);
      return (this.evmHype ?? 0n) > before;
    });
    this.hooks.reloadBalances([HYPEREVM_ID]);
    this.hooks.toast(arrived ? `${shown} sind auf HyperEVM.` : `${shown} gesendet; HyperEVM zeigt sie noch nicht (gleich noch einmal schauen).`);
    this.bump();
  }

  private async waitFor(check: () => Promise<boolean>): Promise<boolean> {
    const end = Date.now() + ARRIVAL_WAIT_MS;
    while (Date.now() < end) {
      await sleep(3_000);
      if (await check().catch(() => false)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ tab Swap → Bridge

  /** The card of the bridge tab: HYPE between HyperEVM and HyperCore. */
  bridgeCard(): HTMLElement {
    this.refresh();
    const key = JSON.stringify([this.version, this.bridgeMessage, this.evmHype?.toString(), this.balancesAt]);
    if (this.bridgeElement?.key !== key) this.bridgeElement = { key, element: this.buildBridgeCard() };
    return this.bridgeElement.element;
  }

  private buildBridgeCard(): HTMLElement {
    const form = this.bridgeForm;
    const coreHype = this.coreHype();
    const evm = this.evmHype;
    const direction = (toCore: boolean, label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: form.toCore === toCore ? 'active' : '',
          onclick: () => {
            form.toCore = toCore;
            form.amount = '';
            this.bridgeMessage = '';
            this.bump();
          },
        },
        label,
      );
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'HYPE-Betrag', autocomplete: 'off', value: form.amount });
    input.addEventListener('input', () => {
      form.amount = input.value;
    });
    const max = h(
      'button',
      {
        type: 'button',
        class: 'link small',
        onclick: () => {
          if (form.toCore) {
            const rest = evm !== undefined && evm > GAS_RESERVE ? evm - GAS_RESERVE : 0n;
            form.amount = hypeCoreAmount(rest).replace('.', ',');
          } else {
            form.amount = coreHype ? String(coreHype.available).replace('.', ',') : '';
          }
          this.bump();
        },
      },
      'Max',
    );
    const side = (label: string, value: string) => h('span', { class: 'split-part' }, h('span', { class: 'muted' }, `${label} `), h('strong', {}, value));
    return h(
      'section',
      { class: 'card hypercore-bridge' },
      h('h3', { class: 'logo-line' }, tokenAvatar('HYPE', HYPERCORE_ID), ' HYPE zwischen HyperEVM und HyperCore'),
      h(
        'p',
        { class: 'wallet-split' },
        side('HyperEVM', evm === undefined ? '…' : `${num(Number(formatUnits(evm, 18)), 6)} HYPE`),
        side('HyperCore', this.balances ? `${num(coreHype?.amount ?? 0, 8)} HYPE` : this.error ? '–' : '…'),
      ),
      h(
        'div',
        { class: 'segmented core-direction', role: 'group', 'aria-label': 'Richtung' },
        direction(true, 'Nach HyperCore'),
        direction(false, 'Nach HyperEVM'),
      ),
      h('label', { class: 'field' }, h('span', {}, 'Betrag in HYPE'), h('div', { class: 'row' }, input, max)),
      h(
        'button',
        { type: 'button', class: 'primary wide core-transfer', onclick: () => this.confirmTransfer() },
        form.toCore ? 'Nach HyperCore übertragen' : 'Nach HyperEVM übertragen',
      ),
      this.bridgeMessage ? h('p', { class: 'small warning', role: 'alert' }, this.bridgeMessage) : null,
      this.error ? h('p', { class: 'small warning' }, this.error) : null,
      h(
        'p',
        { class: 'small muted' },
        form.toCore
          ? `Die App sendet die HYPE auf HyperEVM an ${HYPE_SYSTEM_ADDRESS.slice(0, 6)}…2222, die Adresse für HyperCore; sie kommen nach wenigen Sekunden auf HyperCore an deine Adresse. „Max“ lässt 0,02 HYPE für Gas auf HyperEVM. Beim ersten Mal zieht HyperCore eine kleine einmalige Gebühr für das Konto ab.`
          : 'HyperCore sendet die HYPE an deine Adresse auf HyperEVM (ohne Gas). Die App signiert die Überweisung, du siehst sie vorher.',
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.hooks.relayToHyperEvm() }, 'HYPE von einer anderen Chain holen'),
        this.holdings().length ? h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.hooks.openSwap() }, 'Auf HyperCore tauschen') : null,
      ),
      this.blocksLine(),
    );
  }

  private confirmTransfer(): void {
    const form = this.bridgeForm;
    this.bridgeMessage = '';
    const value = typedNumber(form.amount);
    if (value === undefined) {
      this.bridgeMessage = 'Bitte einen Betrag eingeben.';
      this.bump();
      return;
    }
    if (form.toCore) {
      let wei: bigint;
      try {
        wei = parseUnits(value.toFixed(8), 18);
      } catch {
        this.bridgeMessage = 'Ungültiger Betrag.';
        this.bump();
        return;
      }
      if (this.evmHype !== undefined && wei > this.evmHype) {
        this.bridgeMessage = `So viel HYPE hat die Wallet auf HyperEVM nicht (${num(Number(formatUnits(this.evmHype, 18)))}).`;
        this.bump();
        return;
      }
      const text = `${num(value, 8)} HYPE`;
      this.hooks.openDialog(
        'Nach HyperCore übertragen?',
        [
          h('p', {}, `${text} von HyperEVM nach HyperCore`),
          h('p', { class: 'small muted' }, `An ${HYPE_SYSTEM_ADDRESS} auf HyperEVM (die Adresse für HyperCore). Gas in HYPE auf HyperEVM.`),
        ],
        'Übertragen',
        () => {
          void this.hooks.runTrade('HYPE nach HyperCore', (progress) => this.toCore(wei, progress));
          return true;
        },
      );
      return;
    }
    const holding = this.coreHype();
    if (!holding || value > holding.available + 1e-12) {
      this.bridgeMessage = `So viel HYPE hat die Wallet auf HyperCore nicht (${num(holding?.available ?? 0, 8)}).`;
      this.bump();
      return;
    }
    const amount = hypeCoreAmount(parseUnits(value.toFixed(8), 18));
    this.hooks.openDialog(
      'Nach HyperEVM übertragen?',
      [
        h('p', {}, `${num(Number(amount), 8)} HYPE von HyperCore nach HyperEVM`),
        h('p', { class: 'small muted' }, 'Die App signiert eine Überweisung auf HyperCore (spotSend an 0x2222…2222): sie geht an deine eigene Adresse auf HyperEVM.'),
      ],
      'Übertragen',
      () => {
        void this.hooks.runTrade('HYPE nach HyperEVM', (progress) => this.toEvm(amount, progress));
        return true;
      },
    );
  }

  // ------------------------------------------------------------------ tab Swap → HyperCore

  swapCard(): HTMLElement {
    this.refresh();
    if (this.supported && !this.market && !this.marketLoading && this.balances?.length) void this.loadMarket().then(() => this.bump(), () => undefined);
    const key = JSON.stringify([this.version, this.swapMessage, this.quoting, this.plan?.at, this.balancesAt, this.marketAt]);
    if (this.swapElement?.key !== key) this.swapElement = { key, element: this.buildSwapCard() };
    return this.swapElement.element;
  }

  private buildSwapCard(): HTMLElement {
    if (!this.supported) {
      return h('section', { class: 'card swap-card hypercore-swap' }, h('p', {}, 'Diese App-Version erreicht HyperCore nicht. Bitte die App aktualisieren.'));
    }
    const holdings = this.holdings().filter((holding) => holding.available > 0);
    if (!this.balances || (holdings.length && !this.market)) {
      return h(
        'section',
        { class: 'card swap-card hypercore-swap' },
        h('p', { class: this.error ? 'warning' : 'muted' }, this.error ?? 'Lade HyperCore …'),
        this.error ? h('button', { type: 'button', class: 'secondary', onclick: () => this.refresh(0) }, 'Noch einmal versuchen') : null,
      );
    }
    if (!holdings.length) {
      return h(
        'section',
        { class: 'card swap-card hypercore-swap' },
        h('p', {}, 'Auf HyperCore liegt noch nichts.'),
        h('p', { class: 'small muted' }, 'Bring zuerst HYPE nach HyperCore (Bridge). Dann tauschst du hier auf HyperCores Orderbuch, z. B. HYPE gegen USDC.'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.hooks.openBridge() }, 'Zur Bridge'),
      );
    }
    const market = this.market!;
    const form = this.swapForm;
    if (!holdings.some((holding) => holding.token === form.pay)) form.pay = holdings[0].token;
    const pay = holdings.find((holding) => holding.token === form.pay)!;
    const targets = swapTargets(market, form.pay).sort((a, b) => Number(b.index === 0) - Number(a.index === 0) || a.name.localeCompare(b.name));
    if (!targets.some((token) => token.index === form.receive)) form.receive = targets[0]?.index ?? 0;
    const paySelect = h(
      'select',
      { 'aria-label': 'Von' },
      ...holdings.map((holding) => h('option', { value: String(holding.token), selected: holding.token === form.pay }, `${holding.coin} (${num(holding.available, 8)})`)),
    );
    paySelect.addEventListener('change', () => {
      form.pay = Number(paySelect.value);
      form.amount = '';
      this.plan = undefined;
      this.swapMessage = '';
      this.bump();
    });
    const receiveSelect = h(
      'select',
      { 'aria-label': 'Zu' },
      ...targets.map((token) => h('option', { value: String(token.index), selected: token.index === form.receive }, token.fullName && token.fullName !== token.name ? `${token.name} · ${token.fullName}` : token.name)),
    );
    receiveSelect.addEventListener('change', () => {
      form.receive = Number(receiveSelect.value);
      this.plan = undefined;
      this.swapMessage = '';
      this.bump();
    });
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'Betrag', autocomplete: 'off', value: form.amount });
    const planHolder = h('div', { class: 'core-plan-holder' }, this.planBox());
    input.addEventListener('input', () => {
      form.amount = input.value;
      if (this.plan) {
        this.plan = undefined;
        planHolder.replaceChildren();
      }
    });
    const max = h(
      'button',
      {
        type: 'button',
        class: 'link small',
        onclick: () => {
          form.amount = String(pay.available).replace('.', ',');
          this.plan = undefined;
          this.bump();
        },
      },
      'Max',
    );
    const slippage = h(
      'select',
      { 'aria-label': 'Höchste Slippage' },
      ...SLIPPAGES.map((value) => h('option', { value: String(value), selected: value === form.slippage }, `${value.toLocaleString('de-DE')} %`)),
    );
    slippage.addEventListener('change', () => {
      form.slippage = Number(slippage.value);
      this.plan = undefined;
      this.bump();
    });
    return h(
      'section',
      { class: 'card swap-card hypercore-swap' },
      h('p', { class: 'small muted logo-line' }, tokenAvatar('HYPE', HYPERCORE_ID), ' Orderbuch von HyperCore (Hyperliquid)'),
      h('label', { class: 'field' }, h('span', {}, 'Von'), paySelect),
      h('label', { class: 'field' }, h('span', {}, 'Betrag'), h('div', { class: 'row' }, input, max)),
      h('label', { class: 'field' }, h('span', {}, 'Zu'), receiveSelect),
      h('label', { class: 'field' }, h('span', {}, 'Höchste Slippage'), slippage),
      h('button', { type: 'button', class: 'primary wide', disabled: this.quoting, onclick: () => void this.quote() }, this.quoting ? 'Lese das Orderbuch …' : 'Kurs holen'),
      this.swapMessage ? h('p', { class: 'small warning', role: 'alert' }, this.swapMessage) : null,
      planHolder,
      h(
        'p',
        { class: 'small muted' },
        `Die App legt eine Order „sofort oder gar nicht“ (IOC) mit Preisgrenze: was bis zur Grenze im Orderbuch liegt, wird getauscht, der Rest verfällt. HyperCore nimmt Orders ab ${MIN_ORDER_USD} $; die Gebühr (ca. ${(SPOT_TAKER_FEE * 100).toLocaleString('de-DE')} %) geht vom gekauften Token ab.`,
      ),
      this.blocksLine(),
    );
  }

  private async makePlan(): Promise<{ plan: CoreSwapPlan; payAmount: number }> {
    const form = this.swapForm;
    const amount = typedNumber(form.amount);
    if (amount === undefined) throw new CoreSwapError('Bitte einen Betrag eingeben.');
    const pay = this.holdings().find((holding) => holding.token === form.pay);
    if (!pay || amount > pay.available + 1e-12) throw new CoreSwapError(`So viel ${pay?.coin ?? ''} liegt nicht auf HyperCore (${num(pay?.available ?? 0, 8)}).`);
    const market = await this.loadMarket();
    const pair = findPair(market, form.pay, form.receive);
    if (!pair) throw new CoreSwapError('Auf HyperCore gibt es kein Paar dieser beiden Token.');
    const book = parseBook(await this.info({ type: 'l2Book', coin: pair.coin }));
    return { plan: planCoreSwap(market, book, form.pay, form.receive, amount, form.slippage), payAmount: amount };
  }

  private async quote(): Promise<void> {
    this.quoting = true;
    this.swapMessage = '';
    this.plan = undefined;
    this.bump();
    try {
      const made = await this.makePlan();
      this.plan = { ...made, at: Date.now() };
    } catch (error) {
      this.swapMessage = error instanceof Error ? error.message : String(error);
    } finally {
      this.quoting = false;
      this.bump();
    }
  }

  private names(plan: CoreSwapPlan): { pay: string; receive: string } {
    const tokens = this.market?.tokens;
    const base = tokens?.get(plan.pair.base)?.name ?? '?';
    const quote = tokens?.get(plan.pair.quote)?.name ?? '?';
    return plan.isBuy ? { pay: quote, receive: base } : { pay: base, receive: quote };
  }

  private planLines(plan: CoreSwapPlan): HTMLElement[] {
    const names = this.names(plan);
    const tokens = this.market?.tokens;
    const base = tokens?.get(plan.pair.base)?.name ?? '?';
    const quote = tokens?.get(plan.pair.quote)?.name ?? '?';
    const row = (label: string, value: string) => h('p', { class: 'small' }, h('span', { class: 'muted' }, `${label}: `), value);
    return [
      row('Du zahlst', `${num(plan.pay, 8)} ${names.pay}${plan.usd !== undefined ? ` (≈ ${money(plan.usd)})` : ''}`),
      h('p', { class: 'swap-out' }, `Du bekommst ≈ ${num(plan.receive, 8)} ${names.receive}`),
      row('Mindestens', `${num(plan.minReceive, 8)} ${names.receive} (sonst nichts)`),
      row('Kurs', `Ø ${num(plan.avgPx, 8)} ${quote} je ${base}, Grenze ${num(Number(plan.limitPx), 8)}`),
      row('Abweichung zur Mitte des Orderbuchs', `${plan.impactPercent.toLocaleString('de-DE', { maximumFractionDigits: 3 })} %`),
    ];
  }

  private planBox(): HTMLElement | null {
    const made = this.plan;
    if (!made) return null;
    return h(
      'div',
      { class: 'core-plan' },
      ...this.planLines(made.plan),
      h('button', { type: 'button', class: 'primary wide core-swap-go', onclick: () => this.confirmSwap() }, 'Tauschen'),
    );
  }

  private confirmSwap(): void {
    const made = this.plan;
    if (!made) return;
    const names = this.names(made.plan);
    this.hooks.openDialog(
      'Auf HyperCore tauschen?',
      [...this.planLines(made.plan), h('p', { class: 'small muted' }, 'Die App liest das Orderbuch vor dem Senden noch einmal.')],
      'Tauschen',
      () => {
        void this.hooks.runTrade(`${names.pay} → ${names.receive} auf HyperCore`, (progress) => this.swap(made.plan, progress));
        return true;
      },
    );
  }

  /** Reads the book again and sends the order if it still gives at least the minimum shown. */
  async swap(shown: CoreSwapPlan, progress: (text: string) => void = () => undefined): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    progress('Lese das Orderbuch …');
    const { plan } = await this.makePlan();
    if (plan.receive < shown.minReceive) {
      this.plan = { plan, payAmount: plan.pay, at: Date.now() };
      throw new HyperCoreError('Der Kurs hat sich bewegt: weniger als das gezeigte Minimum. Bitte den neuen Kurs prüfen.');
    }
    const action = orderAction(plan.asset, plan.isBuy, plan.limitPx, plan.size);
    const nonce = this.nonce();
    const signature = await signL1Action(this.signer(), action, nonce);
    progress('Sende die Order …');
    const result = parseOrderResult(await this.exchange(exchangeBody(action, nonce, signature)));
    if (result.error) throw new HyperCoreError(coreErrorText(result.error));
    const names = this.names(plan);
    const filled = result.filled;
    if (!filled || !(filled.size > 0)) throw new HyperCoreError('Die Order wurde nicht ausgeführt: nichts getauscht.');
    const paid = plan.isBuy ? filled.size * filled.avgPx : filled.size;
    const got = (plan.isBuy ? filled.size : filled.size * filled.avgPx) * (1 - SPOT_TAKER_FEE);
    const partly = filled.size < Number(plan.size) - 1e-12 ? ' (teilweise)' : '';
    const title = `${num(paid, 6)} ${names.pay} → ${num(got, 6)} ${names.receive}${partly}`;
    this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'swap', title, detail: `HyperCore, Ø ${num(filled.avgPx, 8)}`, hash: `core-${nonce}`, status: 'ok' });
    this.hooks.log.push('info', undefined, `HyperCore: ${title}, Ø ${num(filled.avgPx, 8)}.`);
    this.hooks.toast(`Getauscht: ${title}`);
    this.plan = undefined;
    this.swapForm.amount = '';
    await this.read(engine.address).catch(() => undefined);
    this.bump();
  }
}

// HyperCore in the app: the wallet's spot and perps accounts on Hyperliquid's own chain (balances in the wallet card),
// HYPE, USDC and the other tokens linked to an ERC-20 between HyperEVM and HyperCore (tab Swap → Bridge), USDC between
// spot and perps, swapping on HyperCore's spot market (tab Swap → HyperCore) and the switch between HyperEVM's small
// and big blocks. What is sent is shown in full and confirmed (fingerprint or
// PIN with the app lock) before it is signed; the signatures are made in the app (src/hypercore.ts).
import { amountHint, typedValue } from '../numbers.ts';
import type { Engine } from './engine.ts';
import type { Proven } from './unproven.ts';
import { Contract, formatUnits, parseUnits } from 'ethers';
import { ERC20_ABI } from '../abis.ts';
import { forgetBigBlocks } from '../chain.ts';
import { HYPERCORE_ID } from '../chains.ts';
import type { HttpResponse } from '../http.ts';
import {
  type BridgeToken,
  type CoreBalance,
  type CoreMarket,
  CORE_DEPOSIT_WALLET,
  EVM_TRANSFER_FEE_HYPE,
  HLP_LOCK_DAYS,
  HLP_VAULT,
  HYPE_BRIDGE,
  type PerpAccount,
  type VaultEquity,
  type VaultRecord,
  USDC_CORE_INDEX,
  USD_CLASS_TRANSFER_FIELDS,
  bridgeToken,
  coreAmountOf,
  coreAmountToEvm,
  crossingWei,
  floorTo,
  parsePerpAccount,
  parseVaultEquities,
  parseVaultRecord,
  systemAddress,
  toCoreTransferData,
  usdClassTransferAction,
  usdcDepositData,
  vaultTransferAction,
  wireNumber,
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
  coreErrorText,
  coreNonce,
  exchangeRequest,
  findPair,
  infoRequest,
  orderAction,
  parseBook,
  ANSWER_LOST,
  HyperCoreError,
  sendAction,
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
import { exactInput, type Child, compactUsd, dateTime, h, money } from './dom.ts';
import type { LogBuffer } from './engine.ts';
import type { HomeToken } from './home-tokens.ts';
import { tokenAvatar } from './logos.ts';
import { swapBoxes } from './swap-boxes.ts';
import { type TxWatch, approveCalls, sendAndWait } from './tx.ts';
import { shareButtons, shareOf } from './position-card.ts';
import { type WalletHistory, onRecord } from './wallet-history.ts';
import type { WalletHome } from './wallet-home.ts';
import type { WorthToken } from './worth-history.ts';

const TIMEOUT_MS = 15_000;
/** Tokens, pairs and prices of HyperCore's spot market (370 KB): read again after this time. */
const MARKET_MAX_AGE_MS = 10 * 60_000;
/** The balances with the wallet card's: at most this old. */
const BALANCES_MAX_AGE_MS = 60_000;
/** A failed reading is not tried again before this. */
const RETRY_AFTER_MS = 30_000;
/** HLP's record (60 KB) is read again after this time. */
const HLP_MAX_AGE_MS = 10 * 60_000;
/** HYPE that stays on HyperEVM for gas when "Max" moves HYPE to HyperCore. */
const GAS_RESERVE = parseUnits('0.02', 18);
/** How long the app waits to see a transfer arrive on the other side. */
const ARRIVAL_WAIT_MS = 90_000;
const SLIPPAGES = [0.5, 1, 2, 3];
/** Linked tokens the bridge card always offers (USDT0, UBTC, UETH, USOL, XAUT0: the most traded on 19.12.2026). */
const COMMON_BRIDGE_TOKENS = [268, 197, 221, 254, 297];

type Request = (call: ApiRequest, timeoutMs: number) => Promise<HttpResponse>;

export interface HyperCoreViewHooks {
  /** What worked with real money already (src/app/unproven.ts). */
  proven?: Proven;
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


/** "0,5" or "0.5" as a number; undefined if it is none. */
function typedNumber(text: string): number | undefined {
  return typedValue(text);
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
  private marketFailedAt?: number;
  private marketLoading?: Promise<CoreMarket>;
  /** HYPE of the wallet on HyperEVM (wei). */
  private evmHype?: bigint;
  /** The wallet's HyperEVM transactions go to the big blocks; undefined: not known. */
  private bigBlocks?: boolean;
  private readonly bridgeForm = { token: HYPE_BRIDGE.index as number, toCore: true, amount: '' };
  /** HyperEVM balances of the linked tokens the bridge card offers (HYPE: evmHype). */
  private readonly evmBalances = new Map<number, bigint>();
  private evmBalancesRead = false;
  /** The bridge card was shown: the market (tokens, links to HyperEVM) is needed even without a balance on HyperCore. */
  private wantMarket = false;
  private perp?: PerpAccount;
  private readonly perpForm = { toPerp: true, amount: '' };
  private perpMessage = '';
  /** Deposits in vaults of Hyperliquid (HLP and others). */
  private vaults: VaultEquity[] = [];
  private hlp?: VaultRecord;
  private hlpAt?: number;
  private hlpLoading = false;
  private readonly hlpForm = { deposit: true, amount: '' };
  private hlpMessage = '';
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
        this.marketFailedAt = undefined;
        return this.market;
      })
      .catch((error) => {
        this.marketFailedAt = Date.now();
        throw error;
      })
      .finally(() => {
        this.marketLoading = undefined;
      });
    return this.marketLoading;
  }

  /** A card shows the market: read it once, after a failure not with every drawing. */
  private askMarket(done: () => void): void {
    if (!this.supported || this.market || this.marketLoading) return;
    if (this.marketFailedAt !== undefined && Date.now() - this.marketFailedAt < RETRY_AFTER_MS) return;
    void this.loadMarket().then(done, () => undefined);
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
      this.perp = undefined;
      this.vaults = [];
      this.hlp = undefined;
      this.hlpAt = undefined;
      this.evmBalances.clear();
      this.evmBalancesRead = false;
    }
    this.address = address;
    try {
      const [spot, perps, vaults] = await Promise.all([
        this.info({ type: 'spotClearinghouseState', user: address }),
        this.info({ type: 'clearinghouseState', user: address }).catch(() => undefined),
        this.info({ type: 'userVaultEquities', user: address }).catch(() => undefined),
      ]);
      const balances = parseSpotBalances(spot);
      if (this.wantMarket || balances.some((balance) => Number(balance.total) > 0)) await this.loadMarket();
      this.balances = balances;
      if (perps !== undefined) {
        try {
          this.perp = parsePerpAccount(perps);
        } catch {
          // an answer the app does not read: the perps account stays as it was
        }
      }
      if (vaults !== undefined) {
        try {
          this.vaults = parseVaultEquities(vaults);
        } catch {
          // the same: the last known deposits stay
        }
      }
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
    if (this.wantMarket && this.market) {
      await this.readEvmBalances(address).catch(() => undefined);
      this.evmBalancesRead = true;
    }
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

  /** USDC on HyperCore not in use: free in the spot account and withdrawable from perps (undefined before a reading). */
  usdcFree(): number | undefined {
    if (!this.balances) return undefined;
    const spot = this.holdings().find((holding) => holding.coin === 'USDC')?.available ?? 0;
    return spot + (this.perp?.withdrawable ?? 0);
  }

  /** Dollar value of everything on HyperCore (undefined before the first reading). */
  totalUsd(): number | undefined {
    if (!this.balances) return undefined;
    return this.holdings().reduce((sum, holding) => sum + (holding.usd ?? 0), 0) + (this.perp?.accountValue ?? 0) + this.vaults.reduce((sum, vault) => sum + vault.equity, 0);
  }

  /** Everything on HyperCore for the record of the wallet's worth; undefined before the first reading. */
  worth(): { tokens: Record<string, WorthToken>; accounts: Record<string, number> } | undefined {
    if (!this.balances) return undefined;
    const tokens: Record<string, WorthToken> = {};
    for (const holding of this.holdings()) tokens[String(holding.token)] = { amount: holding.amount, ...(holding.usd !== undefined ? { usd: holding.usd / holding.amount } : {}) };
    return {
      tokens,
      accounts: { ...(this.perp ? { 'hypercore:perps': this.perp.accountValue } : {}), 'hypercore:vaults': this.vaults.reduce((sum, vault) => sum + vault.equity, 0) },
    };
  }

  // ------------------------------------------------------------------ wallet card

  /** Rows of the wallet card's token list: the tokens on HyperCore (a tap opens the swap on HyperCore). */
  walletItems(): HomeToken[] {
    this.refresh();
    // what lies in the Perps account or a vault is not free: lines of their own, never added to the USDC of the chains
    const bound = (place: string, className: string, amount: number): HomeToken => ({
      symbol: 'USDC',
      place,
      amount,
      usd: amount,
      avatar: (badge) => tokenAvatar('USDC', HYPERCORE_ID, undefined, undefined, badge),
      open: () => this.hooks.openBridge(),
      className: `wallet-core ${className}`,
      key: `hypercore:${place}`,
    });
    return [
      ...this.holdings().map(
        (holding): HomeToken => ({
          symbol: holding.coin,
          place: 'HyperCore',
          amount: holding.amount,
          usd: holding.usd,
          coin: holding.coin === 'USDC' ? 'USDC' : undefined,
          avatar: (badge) => tokenAvatar(holding.coin, HYPERCORE_ID, undefined, undefined, badge),
          open: () => this.hooks.openSwap(),
          className: 'wallet-core',
          key: `hypercore:${holding.coin}`,
        }),
      ),
      ...(this.perp && this.perp.accountValue > 0 ? [bound('HyperCore Perps', 'wallet-perps', this.perp.accountValue)] : []),
      ...this.vaults.map((vault) => bound(vault.vault === HLP_VAULT ? 'Hyperliquid HLP' : 'Hyperliquid Vault', 'wallet-hl-vault', vault.equity)),
    ];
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
    // (HyperCore belongs to the bot's account)
    (engine as Partial<Engine>).bigBlocksSetByHand?.(HYPEREVM_ID);
    this.bigBlocks = on;
    this.hooks.log.push('info', undefined, on ? 'HyperEVM: große Blöcke eingeschaltet.' : 'HyperEVM: große Blöcke ausgeschaltet.');
    this.hooks.toast(on ? 'Große Blöcke eingeschaltet.' : 'Große Blöcke ausgeschaltet.');
    this.balancesAt = undefined;
    this.bump();
  }

  // ------------------------------------------------------------------ actions

  /** Nonces of HyperCore: the time in ms, never twice. */
  private nonce(): number {
    return coreNonce();
  }

  private signer() {
    const wallet = this.hooks.wallet;
    return wallet.requireEngine().signerOn(wallet.provider(HYPEREVM_ID));
  }

  private async exchange(body: string): Promise<unknown> {
    // (too many requests: the exchange did not even look at it)
    return sendAction(() => this.call(body, 'exchange'), (error) => error instanceof HyperCoreError && /zu viele Anfragen/.test(error.message));
  }

  /** Tokens the bridge card offers: HYPE, USDC, the usual linked ones and every linked token the wallet holds. */
  private bridgeTokens(): BridgeToken[] {
    const out = new Map<number, BridgeToken>([[HYPE_BRIDGE.index, HYPE_BRIDGE]]);
    const market = this.market;
    if (market) {
      const wanted = [USDC_CORE_INDEX, ...COMMON_BRIDGE_TOKENS, ...this.holdings().map((holding) => holding.token), ...this.evmBalances.keys()];
      for (const index of wanted) {
        const token = market.tokens.get(index);
        const bridge = token ? bridgeToken(token) : undefined;
        if (bridge) out.set(index, bridge);
      }
    }
    return [...out.values()];
  }

  private selectedBridgeToken(): BridgeToken {
    return this.bridgeTokens().find((token) => token.index === this.bridgeForm.token) ?? HYPE_BRIDGE;
  }

  private coreHolding(index: number): CoreHolding | undefined {
    return this.holdings().find((holding) => holding.token === index);
  }

  /** Balances on HyperEVM of the tokens the bridge card offers (ERC-20 reads go through Multicall3 together). */
  private async readEvmBalances(address: string): Promise<void> {
    const provider = this.hooks.wallet.provider(HYPEREVM_ID);
    const tokens = this.bridgeTokens().filter((token) => token.evm);
    const read = await Promise.allSettled(tokens.map((token) => new Contract(token.evm!, ERC20_ABI, provider).balanceOf(address) as Promise<bigint>));
    read.forEach((result, i) => {
      if (result.status !== 'fulfilled') return;
      if (result.value > 0n) this.evmBalances.set(tokens[i]!.index, result.value);
      else this.evmBalances.delete(tokens[i]!.index);
    });
  }

  private evmBalance(token: BridgeToken): bigint | undefined {
    if (token.index === HYPE_BRIDGE.index) return this.evmHype;
    return this.evmBalancesRead ? (this.evmBalances.get(token.index) ?? 0n) : undefined;
  }

  /**
   * A token from HyperEVM to HyperCore: HYPE to 0x2222…2222, USDC through Circle's CoreDepositWallet (approval of the
   * amount, then deposit into the spot account), any other linked token as an ERC-20 transfer to its system address.
   */
  async toCore(token: BridgeToken, wei: bigint, progress: (text: string) => void = () => undefined): Promise<void> {
    const wallet = this.hooks.wallet;
    const engine = wallet.requireEngine();
    // HyperCore keeps its own decimals: what is finer stays on HyperEVM
    const value = crossingWei(token, wei);
    if (value <= 0n) throw new HyperCoreError(`Zu wenig: HyperCore rechnet ${token.name} mit ${token.coreDecimals} Nachkommastellen.`);
    const before = this.coreHolding(token.index)?.amount ?? 0;
    const send = (request: { to: string; data: string; value?: bigint }, watch?: TxWatch) =>
      engine.sendLock(HYPEREVM_ID).run(() => sendAndWait(wallet, HYPEREVM_ID, { value: 0n, ...request }, (message) => new HyperCoreError(message), undefined, undefined, watch));
    const shown = `${num(Number(formatUnits(value, token.evmDecimals)), 8)} ${token.name}`;
    const title = `${shown} nach HyperCore`;
    // in the history from just before the money leaves
    const cross = async (request: { to: string; data: string; value?: bigint }): Promise<string> =>
      (await onRecord(this.hooks.history, { chainId: HYPEREVM_ID, kind: 'bridge', title, detail: 'HyperEVM → HyperCore' }, (watch) => send(request, watch), ({ hash }) => ({ title, detail: 'HyperEVM → HyperCore', hash }))).hash;
    progress(`Sende ${token.name} nach HyperCore …`);
    let hash: string;
    if (token.index === HYPE_BRIDGE.index) {
      hash = await cross({ to: HYPE_SYSTEM_ADDRESS, data: '0x', value });
    } else if (token.index === USDC_CORE_INDEX) {
      for (const data of await approveCalls(wallet.provider(HYPEREVM_ID), engine.address, token.evm!, CORE_DEPOSIT_WALLET, value)) {
        progress('USDC für die CoreDepositWallet von Circle freigeben …');
        await send({ to: token.evm!, data });
      }
      progress('USDC nach HyperCore einzahlen …');
      hash = await cross({ to: CORE_DEPOSIT_WALLET, data: usdcDepositData(value) });
    } else {
      hash = await cross({ to: token.evm!, data: toCoreTransferData(token, value) });
    }
    this.hooks.log.push('info', undefined, `${shown} von HyperEVM nach HyperCore gesendet (${hash}).`);
    progress(`Warte, bis die ${token.name} auf HyperCore sind …`);
    const arrived = await this.waitFor(async () => {
      await this.read(engine.address);
      return (this.coreHolding(token.index)?.amount ?? 0) > before;
    });
    this.hooks.reloadBalances([HYPEREVM_ID]);
    this.bridgeForm.amount = '';
    this.hooks.toast(arrived ? `${shown} sind auf HyperCore.` : `${shown} gesendet; HyperCore zeigt sie noch nicht (gleich noch einmal schauen).`);
    this.bump();
  }

  /** A token from HyperCore to HyperEVM: spotSend to its system address on HyperCore, signed by the wallet. */
  async toEvm(token: BridgeToken, amount: string, progress: (text: string) => void = () => undefined): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    const time = this.nonce();
    const action = spotSendAction(systemAddress(token.index), token, amount, time);
    const signature = await signUserAction(this.signer(), action, 'HyperliquidTransaction:SpotSend', SPOT_SEND_FIELDS);
    const before = this.evmBalance(token) ?? 0n;
    progress(`Sende ${token.name} nach HyperEVM …`);
    await this.exchange(exchangeBody(action, time, signature));
    const shown = `${num(Number(amount), 8)} ${token.name}`;
    this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'bridge', title: `${shown} nach HyperEVM`, detail: 'HyperCore → HyperEVM', hash: `core-${time}`, status: 'ok', to: { chainId: HYPEREVM_ID, token: token.evm } });
    this.hooks.log.push('info', undefined, `${shown} von HyperCore nach HyperEVM gesendet.`);
    progress(`Warte, bis die ${token.name} auf HyperEVM sind …`);
    const arrived = await this.waitFor(async () => {
      await this.read(engine.address);
      return (this.evmBalance(token) ?? 0n) > before;
    });
    this.hooks.reloadBalances([HYPEREVM_ID]);
    this.bridgeForm.amount = '';
    this.hooks.toast(arrived ? `${shown} sind auf HyperEVM.` : `${shown} gesendet; HyperEVM zeigt sie noch nicht (gleich noch einmal schauen).`);
    this.bump();
  }

  /** USDC between the spot account and the perps account on HyperCore (usdClassTransfer, signed by the wallet). */
  async movePerps(amount: string, toPerp: boolean, progress: (text: string) => void = () => undefined): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    const nonce = this.nonce();
    const action = usdClassTransferAction(amount, toPerp, nonce);
    const signature = await signUserAction(this.signer(), action, 'HyperliquidTransaction:UsdClassTransfer', USD_CLASS_TRANSFER_FIELDS);
    progress(toPerp ? 'USDC ins Perps-Konto …' : 'USDC ins Spot-Konto …');
    await this.exchange(exchangeBody(action, nonce, signature));
    const shown = `${num(Number(amount), 6)} USDC`;
    const where = toPerp ? 'Spot → Perps' : 'Perps → Spot';
    this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'bridge', title: `${shown} ${toPerp ? 'ins Perps-Konto' : 'ins Spot-Konto'}`, detail: `HyperCore ${where}`, hash: `core-${nonce}`, status: 'ok' });
    this.hooks.log.push('info', undefined, `${shown} auf HyperCore ${where} übertragen.`);
    await this.read(engine.address).catch(() => undefined);
    this.perpForm.amount = '';
    this.hooks.toast(`${shown} ${toPerp ? 'im Perps-Konto' : 'im Spot-Konto'}.`);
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

  /** The card of the bridge tab: a token between HyperEVM and HyperCore. */
  bridgeCard(): HTMLElement {
    this.wantMarket = true;
    this.refresh();
    this.askMarket(() => this.refresh(0));
    const evm = [...this.evmBalances.entries()].map(([index, wei]) => `${index}:${wei}`).join(',');
    const key = JSON.stringify([this.version, this.bridgeMessage, this.evmHype?.toString(), evm, this.balancesAt, this.marketAt]);
    if (this.bridgeElement?.key !== key) this.bridgeElement = { key, element: this.buildBridgeCard() };
    return this.bridgeElement.element;
  }

  private buildBridgeCard(): HTMLElement {
    const form = this.bridgeForm;
    const token = this.selectedBridgeToken();
    const isHype = token.index === HYPE_BRIDGE.index;
    const core = this.coreHolding(token.index);
    const evm = this.evmBalance(token);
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
    const tokens = this.bridgeTokens();
    const picker = h(
      'select',
      {
        'aria-label': 'Token',
        onchange: (event: Event) => {
          form.token = Number((event.target as HTMLSelectElement).value);
          form.amount = '';
          this.bridgeMessage = '';
          this.bump();
        },
      },
      ...tokens.map((entry) => h('option', { value: String(entry.index), selected: entry.index === token.index }, entry.name)),
    );
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': `${token.name}-Betrag`, autocomplete: 'off', value: form.amount });
    input.addEventListener('input', () => {
      form.amount = input.value;
    });
    const shares = shareButtons(
      input,
      (share) => {
        if (!form.toCore) return core ? coreAmountToEvm(token, core.available * share).replace('.', ',') : '';
        const held = evm ?? 0n;
        const rest = isHype ? (held > GAS_RESERVE ? held - GAS_RESERVE : 0n) : held;
        return coreAmountOf(token, crossingWei(token, shareOf(rest, share))).replace('.', ',');
      },
      '',
    );
    const side = (label: string, value: string) => h('span', { class: 'split-part' }, h('span', { class: 'muted' }, `${label} `), h('strong', {}, value));
    const explain = form.toCore
      ? isHype
        ? `Die App sendet die HYPE auf HyperEVM an ${HYPE_SYSTEM_ADDRESS.slice(0, 6)}…2222, die Adresse für HyperCore; sie kommen nach wenigen Sekunden auf HyperCore an deine Adresse. „Max“ lässt 0,02 HYPE für Gas auf HyperEVM. Beim ersten Mal zieht HyperCore eine kleine einmalige Gebühr für das Konto ab.`
        : token.index === USDC_CORE_INDEX
          ? 'USDC geht über die CoreDepositWallet von Circle: erst eine Freigabe genau des Betrags, dann die Einzahlung in dein Spot-Konto auf HyperCore. Gas in HYPE auf HyperEVM.'
          : `Die App sendet die ${token.name} auf HyperEVM an ${systemAddress(token.index).slice(0, 6)}…${systemAddress(token.index).slice(-4)}, die Adresse dieses Tokens für HyperCore; sie kommen nach wenigen Sekunden auf HyperCore an deine Adresse. Gas in HYPE auf HyperEVM.`
      : `HyperCore sendet die ${token.name} an deine Adresse auf HyperEVM (ohne Gas; HyperCore nimmt dafür eine kleine Gebühr in HYPE, gesehen ${num(EVM_TRANSFER_FEE_HYPE, 5)} HYPE). Die App signiert die Überweisung, du siehst sie vorher.`;
    return h(
      'section',
      { class: 'card hypercore-bridge' },
      h('h3', { class: 'logo-line' }, tokenAvatar(token.name, HYPERCORE_ID), ` ${token.name} zwischen HyperEVM und HyperCore`),
      h('label', { class: 'field' }, h('span', {}, 'Token'), picker),
      h(
        'p',
        { class: 'wallet-split' },
        side('HyperEVM', evm === undefined ? '…' : `${num(Number(formatUnits(evm, token.evmDecimals)), 6)} ${token.name}`),
        side('HyperCore', this.balances ? `${num(core?.amount ?? 0, 8)} ${token.name}` : this.error ? '–' : '…'),
      ),
      h(
        'div',
        { class: 'segmented core-direction', role: 'group', 'aria-label': 'Richtung' },
        direction(true, 'Nach HyperCore'),
        direction(false, 'Nach HyperEVM'),
      ),
      h('div', { class: 'field' }, h('span', {}, `Betrag in ${token.name}`), input, shares),
      h(
        'button',
        { type: 'button', class: 'primary wide core-transfer', onclick: () => this.confirmTransfer() },
        form.toCore ? 'Nach HyperCore übertragen' : 'Nach HyperEVM übertragen',
      ),
      this.bridgeMessage ? h('p', { class: 'small warning', role: 'alert' }, this.bridgeMessage) : null,
      this.error ? h('p', { class: 'small warning' }, this.error) : null,
      h('p', { class: 'small muted' }, explain),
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
    const token = this.selectedBridgeToken();
    this.bridgeMessage = '';
    const value = typedNumber(form.amount);
    if (value === undefined) {
      this.bridgeMessage = amountHint(form.amount) || 'Bitte einen Betrag eingeben.';
      this.bump();
      return;
    }
    if (form.toCore) {
      let wei: bigint;
      try {
        wei = crossingWei(token, parseUnits(value.toFixed(Math.min(token.evmDecimals, 18)), token.evmDecimals));
      } catch {
        this.bridgeMessage = 'Ungültiger Betrag.';
        this.bump();
        return;
      }
      const held = this.evmBalance(token);
      if (held !== undefined && wei > held) {
        this.bridgeMessage = `So viel ${token.name} hat die Wallet auf HyperEVM nicht (${num(Number(formatUnits(held, token.evmDecimals)))}).`;
        this.bump();
        return;
      }
      if (wei <= 0n) {
        this.bridgeMessage = `Zu wenig: HyperCore rechnet ${token.name} mit ${token.coreDecimals} Nachkommastellen.`;
        this.bump();
        return;
      }
      const text = `${num(Number(formatUnits(wei, token.evmDecimals)), 8)} ${token.name}`;
      const target =
        token.index === USDC_CORE_INDEX
          ? `Über die CoreDepositWallet von Circle (${CORE_DEPOSIT_WALLET.slice(0, 6)}…${CORE_DEPOSIT_WALLET.slice(-4)}) ins Spot-Konto: Freigabe genau des Betrags, dann die Einzahlung. Gas in HYPE auf HyperEVM.`
          : `An ${systemAddress(token.index)} auf HyperEVM (die Adresse für HyperCore). Gas in HYPE auf HyperEVM.`;
      this.hooks.openDialog('Nach HyperCore übertragen?', [h('p', {}, `${text} von HyperEVM nach HyperCore`), h('p', { class: 'small muted' }, target)], 'Übertragen', () => {
        void this.hooks.runTrade(`${token.name} nach HyperCore`, (progress) => this.toCore(token, wei, progress));
        return true;
      });
      return;
    }
    const holding = this.coreHolding(token.index);
    if (!holding || value > holding.available + 1e-12) {
      this.bridgeMessage = `So viel ${token.name} hat die Wallet auf HyperCore nicht (${num(holding?.available ?? 0, 8)}).`;
      this.bump();
      return;
    }
    const amount = coreAmountToEvm(token, value);
    if (!(Number(amount) > 0)) {
      this.bridgeMessage = 'Zu wenig für HyperEVM.';
      this.bump();
      return;
    }
    this.hooks.openDialog(
      'Nach HyperEVM übertragen?',
      [
        h('p', {}, `${num(Number(amount), 8)} ${token.name} von HyperCore nach HyperEVM`),
        h(
          'p',
          { class: 'small muted' },
          `Die App signiert eine Überweisung auf HyperCore (spotSend an ${systemAddress(token.index)}): sie geht an deine eigene Adresse auf HyperEVM. HyperCore nimmt dafür eine kleine Gebühr in HYPE.`,
        ),
      ],
      'Übertragen',
      () => {
        void this.hooks.runTrade(`${token.name} nach HyperEVM`, (progress) => this.toEvm(token, amount, progress));
        return true;
      },
    );
  }

  /** The perps account on HyperCore: USDC between spot and perps (shown while either holds USDC). */
  perpsCard(): HTMLElement | null {
    const spot = this.coreHolding(USDC_CORE_INDEX);
    const perp = this.perp;
    if (!perp || (!(perp.accountValue > 0) && !spot)) return null;
    const form = this.perpForm;
    const direction = (toPerp: boolean, label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: form.toPerp === toPerp ? 'active' : '',
          onclick: () => {
            form.toPerp = toPerp;
            form.amount = '';
            this.perpMessage = '';
            this.bump();
          },
        },
        label,
      );
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'USDC-Betrag (Perps)', autocomplete: 'off', value: form.amount });
    input.addEventListener('input', () => {
      form.amount = input.value;
    });
    const shares = shareButtons(input, (share) => wireNumber(floorTo((form.toPerp ? (spot?.available ?? 0) : perp.withdrawable) * share, 6), 6).replace('.', ','), '');
    const side = (label: string, value: string) => h('span', { class: 'split-part' }, h('span', { class: 'muted' }, `${label} `), h('strong', {}, value));
    return h(
      'section',
      { class: 'card hypercore-perps' },
      h('h3', { class: 'logo-line' }, tokenAvatar('USDC', HYPERCORE_ID), ' USDC zwischen Spot und Perps (HyperCore)'),
      h('p', { class: 'wallet-split' }, side('Spot', `${num(spot?.amount ?? 0, 6)} USDC`), side('Perps', `${num(perp.accountValue, 6)} USDC`)),
      perp.positions > 0
        ? h('p', { class: 'small warning' }, `Im Perps-Konto ${perp.positions === 1 ? 'ist eine Position' : `sind ${perp.positions} Positionen`} offen; abziehbar sind ${num(perp.withdrawable, 2)} USDC. Die App handelt keine Perps.`)
        : null,
      h('div', { class: 'segmented core-perp-direction', role: 'group', 'aria-label': 'Richtung (Perps)' }, direction(true, 'Ins Perps-Konto'), direction(false, 'Ins Spot-Konto')),
      h('div', { class: 'field' }, h('span', {}, 'Betrag in USDC'), input, shares),
      h('button', { type: 'button', class: 'primary wide core-perp-transfer', onclick: () => this.confirmPerps() }, form.toPerp ? 'Ins Perps-Konto übertragen' : 'Ins Spot-Konto übertragen'),
      this.perpMessage ? h('p', { class: 'small warning', role: 'alert' }, this.perpMessage) : null,
      h('p', { class: 'small muted' }, 'Spot und Perps sind zwei Konten deiner Adresse auf HyperCore. Die Überweisung dazwischen kostet nichts; die App signiert sie (usdClassTransfer), du siehst sie vorher.'),
    );
  }

  private confirmPerps(): void {
    const form = this.perpForm;
    this.perpMessage = '';
    const value = typedNumber(form.amount);
    const room = form.toPerp ? (this.coreHolding(USDC_CORE_INDEX)?.available ?? 0) : (this.perp?.withdrawable ?? 0);
    if (value === undefined) this.perpMessage = amountHint(form.amount) || 'Bitte einen Betrag eingeben.';
    else if (value > room + 1e-9) this.perpMessage = `So viel USDC ${form.toPerp ? 'liegt nicht im Spot-Konto' : 'ist im Perps-Konto nicht abziehbar'} (${num(room, 6)}).`;
    if (this.perpMessage || value === undefined) {
      this.bump();
      return;
    }
    const amount = wireNumber(floorTo(value, 6), 6);
    const toPerp = form.toPerp;
    this.hooks.openDialog(
      toPerp ? 'Ins Perps-Konto übertragen?' : 'Ins Spot-Konto übertragen?',
      [h('p', {}, `${num(Number(amount), 6)} USDC ${toPerp ? 'vom Spot- ins Perps-Konto' : 'vom Perps- ins Spot-Konto'} (HyperCore)`)],
      'Übertragen',
      () => {
        void this.hooks.runTrade(toPerp ? 'USDC ins Perps-Konto' : 'USDC ins Spot-Konto', (progress) => this.movePerps(amount, toPerp, progress));
        return true;
      },
    );
  }

  // ------------------------------------------------------------------ HLP: the exchange's own vault

  private loadHlp(): void {
    const address = this.address;
    if (!address || !this.supported || this.hlpLoading) return;
    const now = Date.now();
    // after a failure too: the next try waits, drawing the page must not start it again at once
    if (this.hlpAt !== undefined && now - this.hlpAt < (this.hlp ? HLP_MAX_AGE_MS : RETRY_AFTER_MS)) return;
    this.hlpLoading = true;
    void this.info({ type: 'vaultDetails', vaultAddress: HLP_VAULT, user: address })
      .then((body) => {
        if (address === this.address) this.hlp = parseVaultRecord(body);
      })
      .catch(() => undefined)
      .finally(() => {
        this.hlpAt = Date.now();
        this.hlpLoading = false;
        this.bump();
      });
  }

  /** USDC the deposit form can use: free in perps, the rest comes over from the spot account first. */
  private hlpRoom(): number {
    return (this.perp?.withdrawable ?? 0) + (this.coreHolding(USDC_CORE_INDEX)?.available ?? 0);
  }

  /** USDC into HLP and back (vaultTransfer); shown while there is USDC on HyperCore or a deposit. */
  hlpCard(): HTMLElement | null {
    const mine = this.vaults.find((vault) => vault.vault === HLP_VAULT);
    if (!mine && !(this.hlpRoom() > 0)) return null;
    this.loadHlp();
    const record = this.hlp;
    const form = this.hlpForm;
    const locked = mine?.lockedUntil !== undefined && mine.lockedUntil > Date.now() ? mine.lockedUntil : undefined;
    const direction = (deposit: boolean, label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: form.deposit === deposit ? 'active' : '',
          onclick: () => {
            form.deposit = deposit;
            form.amount = '';
            this.hlpMessage = '';
            this.bump();
          },
        },
        label,
      );
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'USDC-Betrag (HLP)', autocomplete: 'off', value: form.amount });
    input.addEventListener('input', () => {
      form.amount = input.value;
    });
    const shares = shareButtons(input, (share) => wireNumber(floorTo((form.deposit ? this.hlpRoom() : (mine?.equity ?? 0)) * share, 6), 6).replace('.', ','), '');
    const side = (label: string, value: string) => h('span', { class: 'split-part' }, h('span', { class: 'muted' }, `${label} `), h('strong', {}, value));
    const percent = (value: number) => `${num(value * 100, 1)} %`;
    return h(
      'section',
      { class: 'card hypercore-hlp' },
      h('h3', { class: 'logo-line' }, tokenAvatar('USDC', HYPERCORE_ID), ' USDC im HLP-Vault von Hyperliquid'),
      h(
        'p',
        { class: 'wallet-split' },
        side('Angelegt', `${num(mine?.equity ?? 0, 2)} USDC`),
        mine && record?.profit !== undefined ? side('Verdient', `${record.profit < 0 ? '−' : '+'}${num(Math.abs(record.profit), 2)} USDC`) : null,
      ),
      record
        ? h(
            'p',
            { class: 'small hlp-record' },
            [
              record.year === undefined ? '' : `Letzte 12 Monate ${percent(record.year)}`,
              record.month === undefined ? '' : `letzte 30 Tage aufs Jahr ${percent(record.month)}`,
              record.fall === undefined ? '' : `größter Rückgang im Jahr ${percent(record.fall)}`,
              `im Vault ${compactUsd(record.tvl)}`,
            ]
              .filter((part) => part !== '')
              .join(' · '),
          )
        : h('p', { class: 'small muted' }, this.hlpAt === undefined || this.hlpLoading ? 'Lade die Rendite …' : 'Die Rendite ist gerade nicht lesbar.'),
      h('div', { class: 'segmented hlp-direction', role: 'group', 'aria-label': 'Richtung (HLP)' }, direction(true, 'Anlegen'), direction(false, 'Zurückholen')),
      h('div', { class: 'field' }, h('span', {}, 'Betrag in USDC'), input, shares),
      form.deposit ? (this.hooks.proven?.note('hlp') ?? null) : null,
      h('button', { type: 'button', class: 'primary wide hlp-transfer', disabled: !form.deposit && (!mine || locked !== undefined), onclick: () => this.confirmHlp() }, form.deposit ? 'In HLP anlegen' : 'Aus HLP zurückholen'),
      this.hlpMessage ? h('p', { class: 'small warning', role: 'alert' }, this.hlpMessage) : null,
      locked === undefined ? null : h('p', { class: 'small warning' }, `Gesperrt bis ${dateTime(locked)}: Nach jeder Einzahlung lässt Hyperliquid ${HLP_LOCK_DAYS} Tage nichts zurück.`),
      h(
        'p',
        { class: 'small muted' },
        `HLP ist der Market-Maker der Börse selbst: Er stellt Kauf- und Verkaufsorders und übernimmt Liquidationen, Gewinn und Verlust teilen sich die Einleger. Kein fester Zins, er kann auch verlieren. Nach jeder Einzahlung ${HLP_LOCK_DAYS} Tage gesperrt. Das Geld kommt aus dem Perps-Konto (fehlt dort etwas, aus dem Spot-Konto) und geht dorthin zurück; lass genug für Bots, die auf Hyperliquid handeln.`,
      ),
    );
  }

  private confirmHlp(): void {
    const form = this.hlpForm;
    const mine = this.vaults.find((vault) => vault.vault === HLP_VAULT);
    this.hlpMessage = '';
    const value = typedNumber(form.amount);
    const room = form.deposit ? this.hlpRoom() : (mine?.equity ?? 0);
    if (value === undefined) this.hlpMessage = amountHint(form.amount) || 'Bitte einen Betrag eingeben.';
    else if (value > room + 1e-9) this.hlpMessage = `So viel USDC ${form.deposit ? 'ist auf HyperCore nicht frei' : 'liegt nicht im HLP-Vault'} (${num(room, 6)}).`;
    else if (form.deposit && this.hlp && !this.hlp.open) this.hlpMessage = 'HLP nimmt gerade keine Einzahlungen an.';
    if (this.hlpMessage || value === undefined) {
      this.bump();
      return;
    }
    const amount = floorTo(value, 6);
    const deposit = form.deposit;
    this.hooks.openDialog(
      deposit ? 'In HLP anlegen?' : 'Aus HLP zurückholen?',
      [
        h('p', {}, `${num(amount, 6)} USDC ${deposit ? 'in den HLP-Vault von Hyperliquid' : 'aus dem HLP-Vault ins Perps-Konto'}`),
        deposit ? h('p', { class: 'small warning' }, `Danach sind alle deine USDC in HLP ${HLP_LOCK_DAYS} Tage gesperrt. HLP kann auch verlieren.`) : null,
      ],
      deposit ? 'Anlegen' : 'Zurückholen',
      () => {
        void this.hooks.runTrade(deposit ? 'USDC in HLP anlegen' : 'USDC aus HLP zurückholen', (progress) => this.moveHlp(amount, deposit, progress));
        return true;
      },
    );
  }

  /** USDC from the perps account into HLP or back (vaultTransfer, an L1 action signed by the wallet). */
  async moveHlp(amount: number, deposit: boolean, progress: (text: string) => void = () => undefined): Promise<void> {
    const engine = this.hooks.wallet.requireEngine();
    if (deposit) {
      await this.read(engine.address);
      const missing = Math.ceil((amount - (this.perp?.withdrawable ?? 0)) * 1e6 - 1e-6) / 1e6;
      if (missing > 0) await this.movePerps(wireNumber(missing, 6), true, progress);
    }
    progress(deposit ? 'USDC in den HLP-Vault …' : 'USDC aus dem HLP-Vault …');
    const nonce = this.nonce();
    const action = vaultTransferAction(HLP_VAULT, deposit, amount);
    const signature = await signL1Action(this.signer(), action, nonce);
    await this.exchange(exchangeBody(action, nonce, signature));
    const shown = `${num(amount, 6)} USDC`;
    this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'vault', title: `${shown} ${deposit ? 'in HLP angelegt' : 'aus HLP zurück'}`, detail: 'Hyperliquid HLP-Vault', hash: `core-${nonce}`, status: 'ok' });
    this.hooks.log.push('info', undefined, `${shown} ${deposit ? 'in den HLP-Vault von Hyperliquid eingezahlt' : 'aus dem HLP-Vault von Hyperliquid zurückgeholt'}.`);
    this.hlpForm.amount = '';
    this.hlpAt = undefined;
    await this.read(engine.address).catch(() => undefined);
    if (deposit) this.hooks.proven?.mark('hlp');
    this.hooks.toast(deposit ? `${shown} liegen im HLP-Vault.` : `${shown} sind im Perps-Konto.`);
    this.bump();
  }

  // ------------------------------------------------------------------ tab Swap → HyperCore

  swapCard(): HTMLElement {
    this.refresh();
    if (this.balances?.length) this.askMarket(() => this.bump());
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
    // (an amount belongs to its token: it never stays when another one takes its place)
    if (!holdings.some((holding) => holding.token === form.pay)) [form.pay, form.amount] = [holdings[0].token, ''];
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
    const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag', autocomplete: 'off', value: form.amount });
    const planHolder = h('div', { class: 'core-plan-holder' }, this.planBox());
    input.addEventListener('input', () => {
      form.amount = input.value;
      if (this.plan) {
        this.plan = undefined;
        planHolder.replaceChildren();
        boxes.forget();
      }
    });
    const receive = targets.find((token) => token.index === form.receive);
    const boxes = swapBoxes({
      pay: {
        symbol: pay.coin,
        avatar: tokenAvatar(pay.coin, HYPERCORE_ID),
        select: paySelect,
        input,
        balance: `${num(pay.available, 8)} ${pay.coin}`,
        price: pay.usd !== undefined && pay.amount > 0 ? pay.usd / pay.amount : undefined,
        place: 'HyperCore',
        max: () => {
          // (digit for digit, never rounded up; 1e-7 only in words a field understands)
          const all = String(pay.available);
          form.amount = all.includes('e') ? exactInput(pay.available) : all.replace('.', ',');
          this.plan = undefined;
          this.bump();
        },
      },
      get: {
        symbol: receive?.name ?? '',
        avatar: receive ? tokenAvatar(receive.name, HYPERCORE_ID) : null,
        select: receiveSelect,
        side: 'Orderbuch von Hyperliquid',
        ...(this.plan ? { amount: num(this.plan.plan.receive, 8) } : {}),
      },
      turn: holdings.some((holding) => holding.token === form.receive)
        ? () => {
            [form.pay, form.receive, form.amount] = [form.receive, form.pay, ''];
            this.plan = undefined;
            this.swapMessage = '';
            this.bump();
          }
        : undefined,
    });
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
      ...boxes.parts,
      h('label', { class: 'swap-slippage' }, h('span', { class: 'muted' }, 'Höchste Slippage'), slippage),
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
    if (amount === undefined) throw new CoreSwapError(amountHint(form.amount) || 'Bitte einen Betrag eingeben.');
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
      // (what is paid and what comes stands in the boxes above)
      ...this.planLines(made.plan).slice(2),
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
    const names = this.names(plan);
    const received = plan.isBuy ? plan.pair.base : plan.pair.quote;
    const holding = () => this.coreHolding(received)?.amount ?? 0;
    const before = holding();
    const answer = await this.exchange(exchangeBody(action, nonce, signature));
    if (answer === ANSWER_LOST) {
      // it was taken: the balance tells what it brought
      await this.read(engine.address);
      const got = holding() - before;
      this.plan = undefined;
      if (!(got > 0)) throw new HyperCoreError('Die Antwort auf die Order ging verloren, und es ist nichts angekommen: Sie wurde wohl nicht ausgeführt. Sieh in deinem Guthaben nach.');
      const title = `${names.pay} → ${num(got, 6)} ${names.receive}`;
      this.hooks.history.add({ at: Date.now(), chainId: HYPERCORE_ID, kind: 'swap', title, detail: 'HyperCore', hash: `core-${nonce}`, status: 'ok' });
      this.hooks.toast(`Getauscht: ${title}`);
      return this.bump();
    }
    const result = parseOrderResult(answer);
    if (result.error) throw new HyperCoreError(coreErrorText(result.error));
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

export { HyperCoreError, coreErrorText };

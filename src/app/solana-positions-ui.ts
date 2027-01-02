// Solana positions on the page: a section in the tab "Positionen" (cards with value, range, earnings and the
// buttons; adding by address or by searching the wallet) and the dialogs to open a position in a pool of Orca or
// Raydium (from the ETF tab: "Pools auf Solana").
import { type FinderPool, type SolanaPoolRef, solanaDexNames as dexNames } from '../pools.ts';
import { type PoolDoubt, emptiedWarning, offMarketText } from '../pool-health.ts';
import { DEPOSIT_LOSS, PRICE_LOSS } from '../price-trust.ts';
import { SWAP_WAITS } from '../swap-guard.ts';
import { formatUnits } from 'ethers';
import { NATIVE_SOL, SOLANA_DOLLARS, WSOL_MINT } from '../solana/programs.ts';
import { knownPair } from '../state.ts';
import { type Child, amount as amountText, clear, clock, compactUsd, dateTime, dotted, h, money, num, numInput, parseNumber, percent, price as priceText, relative, shortAddress, time } from './dom.ts';
import { typedValue } from '../numbers.ts';
import { type IconName, icon } from './icons.ts';
import { chainLogoUrl, dexLogoUrl, inlineLogo, pairLogos } from './logos.ts';
import {
  afterTitle,
  AUTO_RANGE_LABEL,
  MODE_LABELS,
  RANGE_CHIPS,
  RELOAD_AFTER_TYPING_MS,
  type PositionState,
  type RangeOptions,
  type ValuePart,
  cardApr,
  compoundInfo,
  compoundSelect,
  compoundValue,
  eventLine,
  kv,
  modeSection,
  openHero,
  opsRow,
  moreSection,
  nextRange,
  opButton,
  outText,
  positionHead,
  positionStats,
  rangeBlock,
  stateBadge,
  shareButtons,
  shareOf,
  summaryRow,
  valueParts,
  widthText,
} from './position-card.ts';
import { rangeChoice } from './range-apr-ui.ts';
import {
  DEFAULT_RANGE_PERCENT,
  DEX_NAMES,
  type RangeWidth,
  type SolanaCreateLook,
  type SolanaDex,
  type SolanaPoolOffer,
  type SolanaPositionView,
  type SolanaPositions,
  type SolanaSlot,
  type TokenSide,
  SOLANA_USDC,
  rangeOf,
  solanaPoolRef,
} from './solana-positions.ts';
import { switchRow } from './rows.ts';
import { doubtLine, transferFeeBox, transferFeeStrip, uncheckedText } from './hook-fee-ui.ts';
import { AUTO_RANGE_WIDTHS } from '../range-economics.ts';
import { gainLine, resultBox } from './result-ui.ts';
import type { SolanaRangeTable } from './solana-market.ts';
import { type SolanaHolding, rawAmount } from './solana-wallet.ts';
import { signed } from '../signed.ts';

const SOLSCAN = 'https://solscan.io';
/** The width a new position starts with in the form, as on the EVM chains. */
const FORM_RANGE = 3.5;
/** The form waits this long after the last change before it reads the pool again. */
const FORM_WAIT_MS = 450;
/** The range dialog reads the APRs again this often while it is open. */
const DIALOG_APR_MS = 60_000;
/** What an amount the form cannot say yet is reckoned with, as in the pool finder. */
const DEFAULT_APR_USD = 1_000;
/** SOL "Max" leaves until the pool was read (its rents are not known before). */
const SOL_KEPT_UNREAD = 60_000_000n;
/** SOL that stays in the wallet when more goes into a position that exists (fees of this and later steps). */
const SOL_KEPT_INCREASE = 30_000_000n;
const STEP_TEXT: Record<string, string> = { withdraw: 'Abziehen', reward: 'Rewards tauschen', swap: 'Tauschen ins Verhältnis', deposit: 'Einzahlen' };

const PRICE_CHECK = 'Vergleicht noch den Preis im Pool mit dem Markt, gleich noch einmal tippen.';

/** What the pool finder's card says of a pool: its expected APR by range, and the money its source counted in it. */
interface PoolCard {
  expectedApr?: (percent: number, usd: number) => string | undefined;
  countedUsd?: number;
}

/** What the pool holds, undefined without a price for its tokens (then nothing says it was emptied). */
function heldUsd(pool: SolanaPoolOffer): number | undefined {
  return pool.unpriced ? undefined : pool.tvlUsd;
}

export interface SolanaPositionsUiHooks {
  positions: SolanaPositions;
  /** The wallet's holdings (empty if not read yet). */
  holdings(): SolanaHolding[];
  hasWallet(): boolean;
  setupWallet(): void;
  toast(text: string, error?: boolean): void;
  /** `close`: the words of the second button, '' for none (a window that only shows something). */
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  openUrl(url: string): void;
  /** A DEX page (Orca, Raydium): in the app's browser with the Solana wallet where the app can. */
  openPage(url: string): void;
  /** Balances changed: read them again. */
  reloadBalances(): void;
  /** The bridge (SOL for the fees from another chain). */
  openBridge(): void;
  /** The protection of a position, as its card shows it (undefined: none). */
  guard?(slotId: string): { text: string; watching: boolean } | undefined;
  /** Opens the form of its protection. */
  editGuard?(slotId: string): void;
  errorText(error: unknown): string;
  /** A pool of the same pair that paid clearly more, as a hint for the card. */
  poolHint?(ref: SolanaPoolRef, slotId: string): HTMLElement | null;
  /** The APR by range of a pool of an offer; it fills itself once the pool is read. */
  rangeStrip?(pool: FinderPool): HTMLElement;
  /** The same numbers for the buttons of the form, for this much money; read first if they were not. */
  rangeAprs?(pool: FinderPool, usd: number): Promise<{ percent: number; apr: number | undefined }[] | undefined>;
}

/** An amount as wallets show it: `multiplier` is the factor of a scaled Token-2022 mint (xStocks), else 1. */
/** An offer as the finder knows its pools, for the APR by range. */
function offerPool(offer: SolanaPoolOffer): FinderPool {
  const ofFees = offer.feesUsd1d !== undefined && offer.tvlUsd > 0 ? (offer.feesUsd1d * 36_500) / offer.tvlUsd : undefined;
  const apy = offer.apr ?? ofFees ?? 0;
  return {
    id: `solana|${offer.dex}|${offer.address}`,
    chain: 'Solana',
    project: offer.dex,
    dex: DEX_NAMES[offer.dex],
    pair: `${offer.symbolA}/${offer.symbolB}`,
    tokens: [offer.mintA, offer.mintB],
    categories: [],
    kind: '',
    solana: offer.dex,
    address: offer.address,
    fee: offer.feeRate,
    ...(offer.binStep !== undefined ? { poolMeta: `binStep ${offer.binStep}` } : {}),
    tvlUsd: offer.tvlUsd,
    apy,
    apyBase: ofFees ?? apy,
    ...(ofFees !== undefined ? { apyReward: Math.max(0, apy - ofFees) } : {}),
    ...(offer.feesUsd1d !== undefined ? { feesUsd1d: offer.feesUsd1d } : {}),
    ...(offer.volumeUsd1d !== undefined ? { volumeUsd1d: offer.volumeUsd1d } : {}),
    url: '',
  };
}

function units(value: bigint, decimals: number, multiplier = 1): string {
  return amountText(Number(formatUnits(value, decimals)) * multiplier);
}

function percentLabel(value: number): string {
  return `±${num(value)} %`;
}

/** Whole tokens as shown. */
function shown(value: bigint | string | undefined, token: TokenSide): number {
  return Number(formatUnits(BigInt(value ?? 0), token.decimals)) * (token.uiMultiplier ?? 1);
}

function solText(lamports: bigint): string {
  return `${(Number(lamports) / 1e9).toLocaleString('de-DE', { maximumSignificantDigits: 3 })} SOL`;
}

const JOB_TEXT = { create: 'Anlegen', increase: 'Erhöhen', compound: 'Compound', rebalance: 'Rebalance', exit: 'Auflösen' } as const;

/** What an entry of the history was, by its text (they are kept as text). */
function eventKind(text: string): { kind: string; icon: IconName; title: string } {
  if (/^Neue (Range|Position)|umgezogen|Umzug/.test(text)) return { kind: 'rebalance', icon: 'rebalance', title: 'Rebalance' };
  if (/Compound|Erträge.*eingezahlt/.test(text)) return { kind: 'compound', icon: 'plus', title: 'Compound' };
  if (/abgeholt/.test(text)) return { kind: 'claim', icon: 'gift', title: 'Abgeholt' };
  if (/abgezogen/.test(text)) return { kind: 'decrease', icon: 'down', title: 'Verringert' };
  if (/erhöht/i.test(text)) return { kind: 'increase', icon: 'up', title: 'Erhöht' };
  if (/angelegt/.test(text)) return { kind: 'increase', icon: 'plus', title: 'Angelegt' };
  if (/aufgelöst/i.test(text)) return { kind: 'exit', icon: 'power', title: 'Aufgelöst' };
  return { kind: 'info', icon: 'info', title: 'Hinweis' };
}

function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} Sekunden`;
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
}

function netText(value: number): string {
  const size = Math.abs(value);
  return signed(value, `${num(size, size < 9.95 ? 1 : 0)} %`);
}

/** The Solana DEXes of the app in the tab "DEXe": their site and what positions there do. */
export const SOLANA_DEXES: Record<SolanaDex, { url: string; features: string[]; text: string }> = {
  orca: {
    url: 'https://www.orca.so',
    features: ['Gebühren', 'Whirlpools', 'Rewards des Pools', 'Position behält ihr NFT'],
    text: 'Orca ist der größte DEX für konzentrierte Liquidität auf Solana (Whirlpools); dort handeln auch die xStocks (GLDx, SPYx). Positionen verdienen die Gebühren und die Rewards, die ein Pool vergibt. Beim Rebalance setzt der Bot die Range derselben Position neu, das NFT bleibt. Auf Android öffnet sich die Seite im Browser der App mit ihrer Solana-Wallet (jede Transaktion wird vorher simuliert und angezeigt), auf dem iPhone in Safari ohne sie.',
  },
  raydium: {
    url: 'https://raydium.io/clmm/',
    features: ['Gebühren', 'CLMM', 'Rewards des Pools', 'Neue Position beim Rebalance'],
    text: 'Raydium CLMM sind die konzentrierten Pools von Raydium (die klassischen Pools kann der Bot nicht); dort liegt QQQx/USDC mit der größten Liquidität der xStocks. Positionen verdienen die Gebühren und die Rewards des Pools. Beim Rebalance schließt der Bot die Position und öffnet eine neue. Fehlt für eine Range ein Tick-Array, kostet es einmalig etwa 0,027 SOL. Auf Android öffnet sich die Seite im Browser der App mit ihrer Solana-Wallet, auf dem iPhone in Safari ohne sie.',
  },
  byreal: {
    url: 'https://www.byreal.io',
    features: ['Gebühren', 'CLMM', 'Feste oder dynamische Gebühr', 'Neue Position beim Rebalance'],
    text: 'Byreal ist der DEX von Bybit auf Solana, mit Pools wie bei Raydium CLMM; dort handeln auch xStocks (SPYx, CRCLx) und wXRP. Positionen verdienen die Gebühren. Extra-Rewards vergibt Byreal nur über die eigene Seite: Die App kann sie nicht abholen und zählt sie deshalb nicht mit. Hast du eine Position mit solchen Rewards, hole sie auf byreal.io ab, bevor der Bot sie schließt. Beim Rebalance schließt der Bot die Position und öffnet eine neue.',
  },
  pancake: {
    url: 'https://pancakeswap.finance/liquidity/pools?chain=sol',
    features: ['Gebühren', 'CLMM', 'Rewards des Pools', 'Neue Position beim Rebalance'],
    text: 'PancakeSwap hat auf Solana Pools wie bei Raydium CLMM. Positionen verdienen die Gebühren und die Rewards, die ein Pool vergibt. Beim Rebalance schließt der Bot die Position und öffnet eine neue. Eine Range, die dort noch niemand hat, kostet einmalig Miete für ihr Konto und für fehlende Tick-Arrays.',
  },
  meteora: {
    url: 'https://app.meteora.ag/dlmm',
    features: ['Gebühren', 'DLMM (Bins)', 'Dynamische Gebühr', 'Neues Konto beim Rebalance'],
    text: 'Meteora DLMM verteilt die Liquidität auf Bins mit festem Preisschritt statt auf Ticks; die Gebühr steigt, wenn der Kurs stark schwankt. Der Bot zahlt jeden Token gleichmäßig in seine Seite der Range ein („Spot“): Token X in die Bins über dem Preis, Token Y in die darunter. Eine Position umfasst höchstens 69 Bins (bei einem Bin-Schritt von 1 sind das ±0,34 %, bei 20 etwa ±7 %); breitere Ranges kürzt der Bot darauf. Beim Rebalance schließt er das Konto der Position (die Miete kommt zurück) und öffnet ein neues um den Preis. Fehlt ein Bin-Array, kostet es einmalig etwa 0,026 SOL. Die Suche der Wallet findet Meteora-Positionen über die Transaktionen der Wallet (beim ersten Mal kann das etwas dauern); sonst füge sie über die Adresse der Position hinzu (auf app.meteora.ag unter der Position).',
  },
};

/** So many accounts of a pool, in the words of its DEX (PancakeSwap has one for each range beside the tick arrays). */
export function accountsText(dex: SolanaDex, count: number): string {
  if (dex === 'pancake') return count === 1 ? '1 Konto' : `${count} Konten`;
  return `${count} ${dex === 'meteora' ? 'Bin' : 'Tick'}-Array${count === 1 ? '' : 's'}`;
}

/** The page of a pool at its DEX. */
export function poolUrl(slot: Pick<SolanaSlot, 'dex' | 'pool'>): string {
  switch (slot.dex) {
    case 'meteora':
      return `https://app.meteora.ag/dlmm/${slot.pool}`;
    case 'orca':
      return `https://www.orca.so/pools/${slot.pool}`;
    case 'byreal':
      // (the address of its pages for single pools could not be seen: the site turns some countries away)
      return 'https://www.byreal.io';
    case 'pancake':
      return `https://pancakeswap.finance/liquidity/pool/solana/${slot.pool}`;
    default:
      return `https://raydium.io/clmm/create-position/?pool_id=${slot.pool}`;
  }
}

export class SolanaPositionsView {
  private searching = false;
  private address = '';
  private adding = false;

  constructor(private readonly hooks: SolanaPositionsUiHooks) {}

  /** The Solana positions of the tab "Positionen", as cards like those of the EVM chains, and the way to add one. */
  section(): HTMLElement | null {
    const { positions } = this.hooks;
    if (!this.hooks.hasWallet()) return positions.list.length ? h('p', { class: 'small muted' }, 'Solana-Positionen: erst die Solana-Wallet einrichten.') : null;
    setTimeout(() => void positions.readAll(), 0);
    const add = this.addCard();
    return h(
      'section',
      { class: 'solana-positions' },
      ...positions.list.map((slot) => this.card(slot)),
      positions.list.length ? h('details', { class: 'solana-add-more' }, h('summary', {}, 'Vorhandene Solana-Position hinzufügen'), add) : add,
    );
  }

  /** The card of a position, built from the same parts as those of the EVM chains (position-card.ts). */
  private card(slot: SolanaSlot): HTMLElement {
    const { positions } = this.hooks;
    const view = positions.view(slot.id);
    const error = positions.error(slot.id);
    const live = view?.position && !view.notOwned ? view : undefined;
    const pair = knownPair(slot.pair)?.symbols.join('/') ?? (slot.mint ? 'Position' : 'Neue Position');
    const state = this.stateOf(slot, view);
    const result = positions.result(slot);
    const gone = positions.isGone(slot);
    const out = Boolean(view?.position && !view.inRange && view.position.liquidity > 0n && !slot.job && !view.notOwned);
    const parts: Child[] = [
      positionHead({
        logos: this.headLogos(slot, view, 'normal'),
        title: pair,
        sub: `${DEX_NAMES[slot.dex]} · Solana · ${MODE_LABELS[slot.mode]}`,
        value: view?.position && !gone ? this.worthText(slot, view) : result ? money(result.value, result.unit) : undefined,
        result: gainLine(result, 'position-gain'),
      }),
      // (in its range the bar below says it; everything else is said in words)
      (state.tone === '' && view) || out ? null : stateBadge(state),
      error ? h('p', { class: 'alert warn small' }, `Nicht lesbar: ${error}`) : null,
      view?.notOwned
        ? h('p', { class: 'alert bad' }, 'Die Position liegt nicht mehr in dieser Wallet. Die Zahlen sind der letzte bekannte Stand, das Ergebnis bleibt.')
        : view && !view.position && slot.mint && !slot.job
          ? h('p', { class: 'alert warn' }, 'Die Position gibt es nicht mehr (geschlossen). Die Zahlen sind der letzte bekannte Stand, das Ergebnis bleibt.')
          : null,
      slot.job ? this.progress(slot) : null,
    ];
    if (view?.position) {
      if (!gone) setTimeout(() => positions.wantRanges(slot.id), 0);
      const apr = positions.liveApr(slot.id);
      const wait = this.waitLine(slot);
      parts.push(
        rangeBlock({ ...this.rangeOf(view), symbols: [view.tokenA.symbol, view.tokenB.symbol] }),
        out && !wait ? h('p', { class: 'alert warn small out-of-range' }, icon('info'), h('span', {}, `${this.outOf(view).replace(': verdient nichts', '')}: verdient gerade nichts.`)) : null,
        wait,
        // (what is not here any more earns nothing for this wallet)
        gone ? null : positionStats({
          open: view.earnedUsd !== undefined ? money(view.earnedUsd) : '–',
          ...cardApr({
            // out of range it earns nothing, whatever the pool does
            live: apr?.apr ?? (view.inRange && view.position.liquidity > 0n ? undefined : 0),
            perDayUsd: apr?.perDayUsd,
            reading: !positions.aprFailed(slot.id),
            earns: view.inRange && view.position.liquidity > 0n,
            result,
            why: 'Umsatz des Pools gerade nicht lesbar',
          }),
        }),
        ...[view.tokenA, view.tokenB].map((token) => (token.transferFee ? transferFeeStrip({ symbol: token.symbol, bps: token.transferFee.bps }) : null)),
      );
    } else if (!view && !error && slot.mint) parts.push(h('p', { class: 'muted' }, 'Daten werden gelesen …'));
    const guard = this.hooks.guard?.(slot.id);
    if (guard && live) parts.push(h('p', { class: `small position-guard${guard.watching ? '' : ' off'}` }, icon('shield'), h('span', {}, guard.text)));
    if (slot.mint) {
      const more = moreSection(`position-${slot.id}`, () => this.details(slot));
      parts.push(opsRow(...this.buttons(slot, live), more.button), more.body);
    } else if (result) parts.push(resultBox(result, { running: Boolean(slot.job), gone }));
    return h('section', { class: 'card position solana-position', id: `slot-${slot.id}`, 'data-key': slot.id }, ...parts);
  }

  /** What one mostly does with it now (the rest is behind "Mehr"). */
  private buttons(slot: SolanaSlot, live: SolanaPositionView | undefined): HTMLElement[] {
    if (slot.job && slot.retryAt) return [opButton('resume-position', 'Jetzt weiter', () => this.hooks.positions.resume(slot.id), true)];
    if (!live || slot.job || live.position!.liquidity === 0n) return [];
    if (this.waitsForUser(slot, live)) return [opButton('rebalance-now', 'Neu aufstellen', () => this.rebalanceDialog(slot), true)];
    return [opButton('claim-position', 'Abholen', () => this.claimDialog(live)), opButton('increase-position', 'Erhöhen', () => this.increaseDialog(live))];
  }

  /** Out of range, and the bot does not put it up anew by itself: switched off, only watching, or the pool's price is in doubt. */
  private waitsForUser(slot: SolanaSlot, live: SolanaPositionView): boolean {
    return !live.inRange && (slot.mode !== 'automatisch' || this.hooks.positions.holdOf(slot.id) === 'price');
  }

  /** Behind "Mehr": the result in its parts, the mode, what it earns, all settings and actions. */
  private details(slot: SolanaSlot): Child[] {
    const { positions } = this.hooks;
    const view = positions.view(slot.id);
    const live = view?.position && !view.notOwned ? view : undefined;
    const idle = live && !slot.job;
    const held = idle && live.position!.liquidity > 0n;
    const outside = held && this.waitsForUser(slot, live);
    const gone = positions.isGone(slot);
    return [
      idle
        ? opsRow(
            outside ? opButton('claim-position', 'Abholen', () => this.claimDialog(live)) : null,
            outside ? opButton('increase-position', 'Erhöhen', () => this.increaseDialog(live)) : null,
            held ? opButton('decrease-position', 'Verringern', () => this.decreaseDialog(live)) : null,
            opButton('exit-position', 'Auflösen', () => this.exitDialog(live)),
          )
        : null,
      resultBox(positions.result(slot), { running: Boolean(slot.job), gone }),
      view?.position && !gone ? this.earnings(view) : null,
      view?.position && !gone ? this.rangeBox(slot, view) : null,
      modeSection(slot.mode, (mode) => {
        if (mode !== 'automatisch') {
          positions.update(slot.id, { mode });
          return;
        }
        this.hooks.openDialog(
          'Automatisch handeln?',
          [
            h(
              'p',
              {},
              `Der Bot sendet dann selbst Transaktionen: Liegt der Preis ${waitText(slot.waitSeconds)} außerhalb der Range, zieht er alles ab, tauscht ins Verhältnis einer neuen Range (${this.rangeText(slot)}) und zahlt wieder ein. ${
                slot.compoundAuto ? 'Die Erträge zahlt er wieder ein, sobald es sich lohnt.' : slot.compoundHours > 0 ? `Alle ${slot.compoundHours} Stunden zahlt er die Erträge wieder ein (ab 1 $).` : 'Die Erträge zahlt er erst beim nächsten Rebalance wieder ein.'
              }`,
            ),
            h('p', { class: 'small muted' }, 'Nur auf einem Gerät einschalten. Jede Transaktion kostet ein wenig SOL; fehlt dem Pool für eine neue Range ein Tick- oder Bin-Array, kostet es einmalig etwa 0,027 SOL Miete (bleibt im Pool, kommt nicht zurück).'),
          ],
          'Ja, automatisch',
          () => {
            positions.update(slot.id, { mode: 'automatisch' });
            return true;
          },
        );
      }),
      ...(view?.position
        ? [
            // nothing left to earn or compound
            ...(gone ? [] : [this.earningsSection(slot, view), this.compoundRow(slot)]),
            idle ? (this.hooks.poolHint?.(solanaPoolRef(slot, view), slot.id) ?? null) : null,
            h('div', { class: 'sections' }, this.valueDetails(slot, view), slot.history.length ? this.history(slot) : null),
          ]
        : [slot.history.length ? h('div', { class: 'sections' }, this.history(slot)) : null]),
      this.actions(slot, live),
    ];
  }

  private rangeOf(view: SolanaPositionView): RangeOptions {
    return { price: view.price, lower: view.lower ?? view.price, upper: view.upper ?? view.price, state: view.position!.liquidity === 0n ? 'empty' : view.inRange ? 'in' : 'out' };
  }

  private outOf(view: SolanaPositionView): string {
    const { price, lower, upper } = this.rangeOf(view);
    return outText(price, lower, upper);
  }

  private logos(view: SolanaPositionView, size: 'small' | 'normal' = 'normal', chain = false): HTMLElement {
    const { tokenA, tokenB } = view;
    return pairLogos([tokenA.symbol, tokenB.symbol], size, undefined, undefined, [tokenA, tokenB].map((token) => this.hooks.positions.logoOf(token.mint) ?? token.logoUrl), chain ? 'solana' : undefined);
  }

  /** The logos at the head of a position; before it is read (after a start of the app) as last known. */
  private headLogos(slot: SolanaSlot, view: SolanaPositionView | undefined, size: 'small' | 'normal'): HTMLElement | null {
    if (view) return this.logos(view, size, true);
    const known = knownPair(slot.pair);
    return known ? pairLogos(known.symbols, size, undefined, undefined, known.addresses.map((mint) => this.hooks.positions.logoOf(mint)), 'solana') : null;
  }

  /** The positions in the short list of the overview. */
  summaryRows(onOpen: (id: string) => void): HTMLElement[] {
    const { positions } = this.hooks;
    if (positions.list.length) setTimeout(() => void positions.readAll(), 0);
    return positions.list.map((slot) => {
      const view = positions.view(slot.id);
      const result = positions.result(slot);
      return summaryRow({
        logos: this.headLogos(slot, view, 'small'),
        title: knownPair(slot.pair)?.symbols.join('/') ?? DEX_NAMES[slot.dex],
        state: this.stateOf(slot, view),
        mode: MODE_LABELS[slot.mode],
        range: view?.position ? this.rangeOf(view) : undefined,
        value: view?.position && !positions.isGone(slot) ? this.worthText(slot, view) : result ? money(result.value, result.unit) : '–',
        result: gainLine(result, 'summary-pnl'),
        onOpen: () => onOpen(slot.id),
      });
    });
  }

  /** What was done with the positions, for the history of all positions (notes and errors stay on the card). */
  historyLines(): { at: number; line: () => HTMLElement }[] {
    const { positions } = this.hooks;
    return positions.list.flatMap((slot) => {
      const view = positions.view(slot.id);
      const pair = view ? `${view.tokenA.symbol}/${view.tokenB.symbol}` : undefined;
      return slot.history
        .filter((entry) => !entry.error && eventKind(entry.text).kind !== 'info')
        .map((entry) => ({
          at: entry.at,
          line: () => {
            const { kind, icon: name, title } = eventKind(entry.text);
            return eventLine({
              icon: name,
              kind,
              title: [title],
              sub: [dotted([pair, DEX_NAMES[slot.dex], 'Solana'])],
              when: dateTime(entry.at),
            });
          },
        }));
    });
  }

  private stateOf(slot: SolanaSlot, view: SolanaPositionView | undefined): PositionState {
    if (slot.job) return { text: slot.job.kind === 'exit' && !slot.job.move ? 'Wird aufgelöst' : `${slot.job.move ? 'Umzug' : JOB_TEXT[slot.job.kind]} läuft`, tone: 'busy' };
    if (!view) return this.hooks.positions.error(slot.id) ? { text: 'Nicht lesbar', tone: 'warn' } : { text: '…', tone: '' };
    if (view.notOwned || !view.position) return { text: 'Nicht mehr da', tone: 'warn' };
    if (view.position.liquidity === 0n) return { text: 'Leer', tone: 'bad' };
    return view.inRange ? { text: 'Im Bereich', tone: '' } : { text: this.outOf(view), tone: 'warn' };
  }

  /** What runs, since when, and why it waits. */
  private progress(slot: SolanaSlot): HTMLElement {
    const { positions } = this.hooks;
    const job = slot.job!;
    const kind = job.move ? `Umzug nach ${job.move.name}` : JOB_TEXT[job.kind];
    const step = job.kind === 'exit' && job.step === 'swap' ? 'Tauschen' : (STEP_TEXT[job.step] ?? job.step);
    const cancel = h('button', { type: 'button', class: 'link small', onclick: () => void positions.cancelJob(slot.id) }, 'Abbrechen');
    if (slot.solShortSince !== undefined && slot.lastError) {
      return h(
        'div',
        { class: 'alert warn gas-short solana-job' },
        h('p', {}, `⛽ ${kind} wartet: ${slot.lastError} Bring etwas SOL in dein Solana-Wallet (ein paar Dollar reichen für viele Rebalances), dann geht es von selbst weiter.`),
        h('button', { type: 'button', class: 'small-button gas-short-bridge', onclick: () => this.hooks.openBridge() }, 'Zur Bridge'),
        cancel,
      );
    }
    return h(
      'p',
      { class: 'progress solana-job' },
      `${kind} läuft seit ${time(job.startedAt)}: ${step}`,
      slot.retryAt && slot.lastError ? ` (Pause bis ${time(slot.retryAt)}: ${slot.lastError})` : '',
      ' ',
      cancel,
    );
  }

  /** The value with open earnings and the bot's rest, in dollars or in token B without a price. */
  private worth(slot: SolanaSlot, view: SolanaPositionView): { total: number; unit: string; of: (a: number, b: number) => number } {
    const [usdA, usdB] = [view.tokenA.usdPrice, view.tokenB.usdPrice];
    const usd = usdA !== undefined && usdB !== undefined;
    const of = (a: number, b: number) => (usd ? a * usdA + b * usdB : a * view.price + b);
    const parts =
      of(shown(view.amountA, view.tokenA), shown(view.amountB, view.tokenB)) +
      of(shown(view.feeA, view.tokenA), shown(view.feeB, view.tokenB)) +
      of(shown(slot.leftoverA, view.tokenA), shown(slot.leftoverB, view.tokenB)) +
      (usd ? view.rewards.reduce((sum, reward) => sum + (reward.usd ?? 0), 0) : 0);
    return { total: parts, unit: usd ? 'USD' : view.tokenB.symbol, of };
  }

  private worthText(slot: SolanaSlot, view: SolanaPositionView): string {
    const { total, unit } = this.worth(slot, view);
    // without any price now: the last value in dollars (the result below names its time) says more than an amount of a token
    const last = unit === 'USD' ? undefined : this.hooks.positions.result(slot);
    return last?.unit === 'USD' ? money(last.value) : money(total, unit);
  }

  private earnings(view: SolanaPositionView): HTMLElement {
    const fees = `${units(view.feeA, view.tokenA.decimals, view.tokenA.uiMultiplier)} ${view.tokenA.symbol} + ${units(view.feeB, view.tokenB.decimals, view.tokenB.uiMultiplier)} ${view.tokenB.symbol}`;
    return openHero({
      logo: this.logos(view, 'small'),
      label: view.rewards.length ? 'Offene Gebühren und Rewards' : 'Offene Gebühren',
      detail: [fees, ...view.rewards.map((reward) => `${units(reward.amount, reward.decimals, reward.uiMultiplier)} ${reward.symbol}`)].join(' + '),
      value: view.earnedUsd !== undefined ? money(view.earnedUsd) : '–',
    });
  }

  private rangeBox(slot: SolanaSlot, view: SolanaPositionView): HTMLElement {
    const { below, above } = rangeOf(slot);
    return nextRange({
      next: slot.autoRange ? 'automatisch: die Breite mit der besten Netto-APR' : widthText(below, above),
      ...(slot.autoRange ? {} : { nextLower: view.price * (1 - below / 100), nextUpper: view.price * (1 + above / 100) }),
      onDialog: () => this.rangeDialog(slot, view),
    });
  }

  /** Outside the range: since when, and what the bot waits for. */
  private waitLine(slot: SolanaSlot): HTMLElement | null {
    if (slot.job || slot.mode !== 'automatisch' || slot.outSince === undefined) return null;
    const { positions } = this.hooks;
    const hold = positions.holdOf(slot.id);
    return h(
      'p',
      { class: `small ${hold ? 'warning' : 'muted'} solana-wait` },
      hold === 'limit'
        ? `Außerhalb seit ${time(slot.outSince)}. Tageslimit erreicht (${positions.rebalancesToday(slot)} Rebalances in 24 h): der Bot wartet. Höher stellen: Optionen → „Bot und Telegram“.`
        : hold === 'guard'
          ? `Außerhalb seit ${time(slot.outSince)}. Der Positions-Schutz prüft gerade, ob er die Position auflöst.`
          : hold === 'price'
            ? `Außerhalb seit ${time(slot.outSince)}. Der Bot wartet: ${slot.doubt?.text}. ${PRICE_LOSS}.`
            : hold === 'swap'
              ? `Außerhalb seit ${time(slot.outSince)}. Der Bot wartet: ${slot.swapDoubt?.text}. ${SWAP_WAITS}`
              : `Außerhalb seit ${time(slot.outSince)}; nach ${waitText(slot.waitSeconds)} stellt der Bot sie neu auf.`,
    );
  }

  /** "Erträge": what it earns, and how fresh the APR is. */
  private earningsSection(slot: SolanaSlot, view: SolanaPositionView): HTMLElement {
    const { positions } = this.hooks;
    const table = positions.rangeTable(slot.id);
    const refresh = h('button', { type: 'button', class: 'icon', title: 'APR neu lesen', 'aria-label': 'APR neu lesen' }, icon('refresh'));
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      refresh.classList.add('spin');
      try {
        if (!(await positions.ranges(slot.id, 0))) this.hooks.toast('Die Gebühren dieses Pools sind gerade nicht bekannt.', true);
      } catch (error) {
        this.hooks.toast(this.hooks.errorText(error), true);
      }
      refresh.disabled = false;
      refresh.classList.remove('spin');
    });
    const foot = !view.inRange
      ? 'Verdient gerade nichts (außerhalb der Range).'
      : table
        ? `Gebühren${table.rewardsUsdYear ? ' und Rewards' : ''} des letzten Tages · Stand ${clock(table.at)}`
        : positions.aprFailed(slot.id)
          ? 'Den Umsatz des Pools nennt gerade niemand. Neuer Versuch alle zwei Minuten; nach einer Stunde zählt, was die Position selbst verdient hat.'
          : 'APR wird gelesen …';
    return h(
      'div',
      { class: 'position-section' },
      h('span', { class: 'label' }, `Erträge: Handelsgebühren${view.rewards.length || table?.rewardsUsdYear ? ' und Rewards des Pools' : ''}`),
      h('div', { class: 'apr-foot' }, h('span', { class: 'small muted' }, foot), refresh),
    );
  }

  /** When the earnings go back in: what "automatisch" waits for, or the hours. */
  private compoundRow(slot: SolanaSlot): HTMLElement {
    const { positions } = this.hooks;
    const look = positions.compoundLook(slot.id);
    const last = slot.lastCompoundAt ? ` · letzter ${relative(slot.lastCompoundAt)}` : '';
    const text =
      slot.mode !== 'automatisch'
        ? `aus (nur im Modus „Automatisch“)${last}`
        : slot.compoundAuto
          ? `automatisch ${look ? `bei etwa ${money(look.targetUsd)} Erträgen (gerade ${money(look.earnedUsd)})` : 'sobald sich das Gas lohnt'}${last}`
          : slot.compoundHours > 0
            ? `spätestens alle ${slot.compoundHours} h (ab 1 $)${last}`
            : 'aus';
    return compoundInfo(text, slot.job ? undefined : () => this.trade('Compound', (progress) => positions.compoundNow(slot.id, progress)));
  }

  private valueDetails(slot: SolanaSlot, view: SolanaPositionView): HTMLElement {
    const { total, unit, of } = this.worth(slot, view);
    const { tokenA, tokenB } = view;
    const share = (value: number) => (total > 0 ? ` · ${percent((value / total) * 100)}` : '');
    const one = (value: number, token: TokenSide) => `${amountText(value)} ${token.symbol}${token.usdPrice !== undefined ? ` (${money(value * token.usdPrice)})` : ''}`;
    const part = (label: string, a: number, b: number, note?: string): ValuePart => {
      const value = of(a, b);
      return { label, value: `${money(value, unit)}${share(value)}`, detail: `${one(a, tokenA)} + ${one(b, tokenB)}`, ...(note ? { note } : {}) };
    };
    const [restA, restB] = [shown(slot.leftoverA, tokenA), shown(slot.leftoverB, tokenB)];
    const rewardsUsd = view.rewards.every((reward) => reward.usd !== undefined) ? view.rewards.reduce((sum, reward) => sum + reward.usd!, 0) : undefined;
    const fee = view.feeRate;
    return h(
      'details',
      { class: 'solana-value' },
      h('summary', {}, 'Zusammensetzung des Werts'),
      valueParts([
        part('In der Position', shown(view.amountA, tokenA), shown(view.amountB, tokenB)),
        restA || restB ? part('Rest im Wallet', restA, restB, 'Kleiner Rest, kommt beim nächsten Compound oder Rebalance mit hinein.') : null,
        part('Offene Gebühren', shown(view.feeA, tokenA), shown(view.feeB, tokenB)),
        view.rewards.length
          ? {
              label: 'Offene Rewards',
              value: rewardsUsd !== undefined ? `${money(rewardsUsd)}${share(rewardsUsd)}` : '–',
              detail: view.rewards.map((reward) => `${units(reward.amount, reward.decimals, reward.uiMultiplier)} ${reward.symbol}`).join(' + '),
            }
          : null,
      ]),
      h(
        'div',
        { class: 'grid' },
        kv('Preis', `${priceText(view.price)} ${tokenB.symbol} je ${tokenA.symbol}`),
        kv('Status', view.position!.liquidity === 0n ? 'leer' : view.inRange ? 'im Bereich' : 'außerhalb der Range'),
        fee !== undefined ? kv(slot.dex === 'meteora' ? 'Gebühr (dynamisch)' : 'Gebührenstufe', `${slot.dex === 'meteora' ? 'gerade ' : ''}${num(fee / 10_000, 3)} %`) : null,
        view.rentLamports !== undefined ? kv('Miete (kommt zurück)', `${solText(view.rentLamports)}${view.rentUsd !== undefined ? ` (${money(view.rentUsd)})` : ''}`) : null,
        slot.stats?.gasEth ? kv('Gas bisher', `${amountText(slot.stats.gasEth)} SOL`) : null,
      ),
      h(
        'p',
        { class: 'small solana-links' },
        h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openPage(poolUrl(slot)) }, `Auf ${DEX_NAMES[slot.dex]}`),
        ' · ',
        h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openUrl(`${SOLSCAN}/${slot.dex === 'meteora' ? 'account' : 'token'}/${slot.mint}`) }, 'Solscan'),
      ),
    );
  }

  /** In a question about a position: its pool's price is off the market right now (said as soon as that is read). */
  private offMarketNote(slot: SolanaSlot, loss: string): HTMLElement {
    const note = h('div', { class: 'off-market' });
    const show = (text: string) => note.replaceChildren(h('p', { class: 'warning small' }, `⚠ ${text}. ${loss}`));
    if (this.hooks.positions.holdOf(slot.id) === 'price' && slot.doubt?.text) show(slot.doubt.text);
    void this.hooks.positions.offMarket(slot.id).then((gap) => {
      if (gap !== undefined) show(offMarketText(gap));
    }, () => undefined);
    return note;
  }

  private rebalanceDialog(slot: SolanaSlot): void {
    this.hooks.openDialog(
      'Jetzt neu aufstellen?',
      [
        h('p', {}, `Der Bot zieht alles ab, tauscht ins Verhältnis einer neuen Range (${this.rangeText(slot)}) und zahlt wieder ein, auch wenn die Position gerade im Bereich ist.`),
        h('p', { class: 'small muted' }, slot.dex !== 'orca' ? `Bei ${DEX_NAMES[slot.dex]} entsteht dabei eine neue Position${slot.dex === 'meteora' ? '' : ' (neues NFT)'}.` : 'Bei Orca bleibt die Position (dasselbe NFT), nur ihre Range ändert sich.'),
        this.offMarketNote(slot, `${PRICE_LOSS}.`),
      ],
      'Neu aufstellen',
      () => {
        this.trade('Jetzt neu aufstellen', (progress) => this.hooks.positions.rebalanceNow(slot.id, progress));
        return true;
      },
    );
  }

  private actions(slot: SolanaSlot, view: SolanaPositionView | undefined): HTMLElement {
    const { positions } = this.hooks;
    const can = view !== undefined && !slot.job;
    const row = h('div', { class: 'actions position-actions' });
    if (can) row.appendChild(h('button', { type: 'button', class: 'secondary', onclick: () => this.rebalanceDialog(slot) }, 'Jetzt neu aufstellen'));
    row.appendChild(h('button', { type: 'button', class: 'secondary', onclick: () => this.settingsDialog(slot) }, 'Einstellungen'));
    if (can && view.position!.liquidity > 0n) {
      if (this.hooks.editGuard) {
        row.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: 'secondary guard-position',
              'aria-label': this.hooks.guard?.(slot.id) ? 'Positions-Schutz bearbeiten' : 'Positions-Schutz anlegen',
              onclick: () => this.hooks.editGuard!(slot.id),
            },
            icon('shield'),
            'Schutz',
          ),
        );
      }
    }
    row.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'danger-link',
          onclick: () =>
            this.hooks.openDialog('Position entfernen?', [h('p', {}, 'Der Bot verwaltet sie dann nicht mehr. Die Position selbst bleibt auf der Chain, wie sie ist.')], 'Entfernen', () => {
              positions.remove(slot.id, true);
              return true;
            }),
        },
        'Entfernen',
      ),
    );
    return row;
  }

  /** One of the bot's operations by hand, with its progress; the balances are read again afterwards. */
  private trade(title: string, run: (progress: (text: string) => void) => Promise<unknown>): void {
    void this.hooks.runTrade(title, async (progress) => {
      await run(progress);
      this.hooks.reloadBalances();
    });
  }

  private rangeText(slot: SolanaSlot): string {
    const { below, above } = rangeOf(slot);
    return slot.autoRange ? 'automatisch die Breite mit der besten Netto-APR um den Preis' : widthText(below, above);
  }

  private settingsDialog(slot: SolanaSlot): void {
    const compound = compoundSelect(slot.compoundAuto === true, slot.compoundHours);
    const wait = h('input', { type: 'number', min: '0', max: '86400', value: String(slot.waitSeconds), inputmode: 'numeric', 'aria-label': 'Wartezeit in Sekunden' });
    const message = h('p', { class: 'error' });
    this.hooks.openDialog(
      `Einstellungen · ${this.hooks.positions.label(slot)}`,
      [
        h('label', { class: 'field' }, 'Auto-Compound (Gebühren und Rewards wieder einzahlen)', compound),
        h('p', { class: 'small muted' }, 'Nach der eingestellten Zeit zahlt der Bot die Erträge wieder ein, sobald sie mindestens 1 $ wert sind. „Jetzt compounden“ ignoriert diese Grenze.'),
        h('label', { class: 'field' }, 'Wartezeit außerhalb der Range vor dem Rebalance (Sekunden)', wait),
        h('p', { class: 'small muted' }, 'So lange muss der Preis ohne Unterbrechung außerhalb der Range liegen. Kommt er vorher zurück, beginnt die Zeit neu. Standard: 30 s.'),
        message,
      ],
      'Speichern',
      () => {
        const seconds = Number(wait.value);
        if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86_400) {
          message.textContent = 'Die Wartezeit ist eine Zahl von 0 bis 86400 Sekunden.';
          return false;
        }
        const chosen = compoundValue(compound);
        this.hooks.positions.update(slot.id, { waitSeconds: seconds, ...(chosen === 'auto' ? { compoundAuto: true } : { compoundAuto: false, compoundHours: chosen }) });
        this.hooks.toast('Gespeichert.');
        return true;
      },
    );
  }

  /** "Range & APR", as on the EVM chains: what each width earns, automatic or below and above the price by hand. */
  private rangeDialog(slot: SolanaSlot, view: SolanaPositionView): void {
    const { positions } = this.hooks;
    const now = rangeOf(slot);
    const below = h('input', { type: 'text', inputmode: 'decimal', value: numInput(now.below, 4), 'aria-label': 'Abstand nach unten in Prozent' });
    const above = h('input', { type: 'text', inputmode: 'decimal', value: numInput(now.above, 4), 'aria-label': 'Abstand nach oben in Prozent' });
    const autoRadio = h('input', { type: 'radio', name: 'range', checked: slot.autoRange === true });
    const manualRadio = h('input', { type: 'radio', name: 'range', checked: !slot.autoRange });
    const fields = h('div', { class: 'row' }, h('label', { class: 'field' }, 'unten −%', below), h('label', { class: 'field' }, 'oben +%', above));
    const list = h('div', { class: 'apr-table' }, h('p', { class: 'muted' }, 'APR wird gelesen …'));
    const stamp = h('span', { class: 'small muted' });
    const message = h('p', { class: 'error' });
    const typed = (): RangeWidth | undefined => {
      const [b, a] = [parseNumber(below.value), parseNumber(above.value)];
      return b > 0 && b < 100 && a > 0 && a <= 1000 ? { below: b, above: a } : undefined;
    };
    const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
    let table: SolanaRangeTable | undefined;
    let closed = false;
    const rows: { percent: number; row: HTMLElement }[] = [];
    const highlight = () => {
      const width = typed();
      for (const { percent: value, row } of rows) {
        row.classList.toggle('selected', autoRadio.checked ? table?.best !== undefined && near(value, table.best.percent) : width !== undefined && width.below === width.above && near(value, width.below));
      }
    };
    const sync = () => {
      fields.classList.toggle('disabled', !manualRadio.checked);
      highlight();
    };
    const pick = (value: number) => {
      manualRadio.checked = true;
      below.value = numInput(value, 4);
      above.value = numInput(value, 4);
      sync();
      void load();
    };
    const draw = () => {
      clear(list);
      rows.length = 0;
      if (!table) {
        list.appendChild(h('p', { class: 'muted' }, 'Die Gebühren dieses Pools sind gerade nicht bekannt.'));
        stamp.textContent = '';
        return;
      }
      stamp.textContent = `Stand ${clock(table.at)}`;
      list.appendChild(h('div', { class: 'apr-row head' }, h('span', {}, 'Range'), h('span', {}, 'APR'), h('span', {}, 'Netto')));
      const { best, own, sigma } = table;
      for (const entry of table.rows) {
        const tag = own && entry.percent === own.percent && view.inRange ? 'jetzt' : best && near(entry.percent, best.percent) ? 'am besten' : '';
        const row = h(
          'button',
          { type: 'button', class: `apr-row${best && near(entry.percent, best.percent) ? ' best' : ''}`, onclick: () => pick(Math.round(entry.percent * 100) / 100) },
          h(
            'span',
            {},
            h('strong', {}, percentLabel(entry.percent)),
            tag ? h('em', {}, ` ${tag}`) : null,
            h('small', {}, `${priceText(view.price * (1 - entry.percent / 100))} – ${priceText(view.price * (1 + entry.percent / 100))}${entry.net ? ` · ${num(entry.net.rebalances, 0)} Rebalances/Jahr` : ''}`),
          ),
          h('span', {}, percent(entry.apr)),
          h('span', { class: entry.net && entry.net.net < 0 ? 'bad' : '' }, entry.net ? netText(entry.net.net) : '–'),
        );
        rows.push({ percent: entry.percent, row });
        list.appendChild(row);
      }
      list.append(
        h(
          'p',
          { class: 'small muted' },
          `Schätzung für ${money(table.valueUsd)} Einsatz mit den Gebühren${table.rewardsUsdYear ? ' und Rewards' : ''} des letzten Tages und der Liquidität von jetzt, solange der Preis in der Range bleibt. Je enger die Range, desto höher die APR, aber desto öfter wird rebalanced.`,
        ),
        h(
          'p',
          { class: 'small apr-net' },
          sigma === undefined
            ? 'Die Schwankung des Paars ist gerade nicht bekannt, deshalb ohne Netto-Werte.'
            : `Netto nach den Verlusten durch Rebalances (Schwankung des Paars ${num(sigma * 100, 0)} % im Jahr, Kurse der letzten 7 Tage). ` +
                (best ? (best.net > 0 ? `Am meisten bringt ${percentLabel(best.percent)}.` : `Keine dieser Breiten verdient nach den Rebalances mehr als Halten; am wenigsten verliert ${percentLabel(best.percent)}.`) : '') +
                (autoRadio.checked ? ' Automatisch nimmt der Bot beim nächsten Rebalance die beste Breite mit den Zahlen von dann.' : ''),
        ),
      );
      highlight();
    };
    let asked = 0;
    const load = async () => {
      const ask = ++asked;
      stamp.textContent = 'liest …';
      const width = manualRadio.checked ? typed() : undefined;
      try {
        const read = await positions.rangesWith(slot.id, width);
        if (closed || ask !== asked) return;
        table = read;
        message.textContent = '';
        draw();
      } catch (error) {
        if (closed || ask !== asked) return;
        message.textContent = this.hooks.errorText(error);
        // (what is there stays; the first reading must not go on for ever)
        if (!table) draw();
        stamp.textContent = '';
      }
    };
    for (const radio of [autoRadio, manualRadio]) {
      radio.addEventListener('change', () => {
        sync();
        if (table) draw();
      });
    }
    for (const input of [below, above]) {
      input.addEventListener('change', () => {
        manualRadio.checked = true;
        sync();
        setTimeout(() => void load(), RELOAD_AFTER_TYPING_MS);
      });
    }
    sync();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, DIALOG_APR_MS);
    this.hooks.openDialog(
      `Range & APR · ${positions.label(slot)}`,
      [
        h('label', { class: 'option' }, autoRadio, h('span', {}, AUTO_RANGE_LABEL)),
        h('label', { class: 'option' }, manualRadio, h('span', {}, 'Manuell')),
        fields,
        h('div', { class: 'chips' }, ...RANGE_CHIPS.map((value) => h('button', { type: 'button', class: 'chip', onclick: () => pick(value) }, percentLabel(value)))),
        h('div', { class: 'row space' }, h('h3', {}, 'APR je Range'), h('span', { class: 'row' }, stamp, h('button', { type: 'button', class: 'icon', 'aria-label': 'APR neu lesen', onclick: () => void load() }, '↻'))),
        list,
        slot.dex === 'meteora' ? h('p', { class: 'small muted' }, 'Eine Meteora-Position umfasst höchstens 69 Bins; eine breitere Range kürzt der Bot darauf.') : null,
        h('p', { class: 'small muted' }, 'Die Range gilt ab dem nächsten Rebalance. Die laufende Position bleibt, wie sie ist (außer du stellst sie mit „Jetzt neu aufstellen“ sofort neu auf).'),
        message,
      ],
      'Speichern',
      () => {
        try {
          if (autoRadio.checked) positions.update(slot.id, { autoRange: true });
          else {
            const width = typed();
            if (!width) throw new Error('Trag unten und oben den Abstand vom Preis in % ein, z. B. 0,5 und 0,5.');
            positions.update(slot.id, { range: width });
          }
          this.hooks.toast('Gespeichert. Gilt ab dem nächsten Rebalance.');
          return true;
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
      },
      () => {
        closed = true;
        clearInterval(timer);
      },
    );
    void load();
  }

  /** Collects fees and rewards into the wallet. */
  private claimDialog(view: SolanaPositionView): void {
    const parts = [
      view.feeA > 0n ? `${units(view.feeA, view.tokenA.decimals, view.tokenA.uiMultiplier)} ${view.tokenA.symbol}` : '',
      view.feeB > 0n ? `${units(view.feeB, view.tokenB.decimals, view.tokenB.uiMultiplier)} ${view.tokenB.symbol}` : '',
      ...view.rewards.map((reward) => `${units(reward.amount, reward.decimals, reward.uiMultiplier)} ${reward.symbol}`),
    ].filter(Boolean);
    this.hooks.openDialog(
      'Gebühren und Rewards abholen',
      [
        h('p', { class: 'big' }, view.earnedUsd !== undefined ? money(view.earnedUsd) : '–'),
        h('p', { class: 'small' }, parts.length ? parts.join(' + ') : 'Gerade ist nichts offen.'),
        h('p', { class: 'small muted' }, 'Alles kommt ins Solana-Wallet, die Position bleibt, wie sie ist. „Jetzt compounden“ zahlt es stattdessen wieder ein.'),
      ],
      'Abholen',
      () => {
        this.trade('Gebühren und Rewards abholen', (progress) => this.hooks.positions.collect(view.slot.id, progress));
        return true;
      },
    );
  }

  /** Closes the position: both tokens stay, or one is swapped into the other. */
  private exitDialog(view: SolanaPositionView): void {
    // a token Jupiter has not checked may only bear the name: said at the choice, and once more when it is chosen
    const unchecked = new Set(this.hooks.positions.uncheckedOf([view.tokenA.mint, view.tokenB.mint]).map((index) => [view.tokenA, view.tokenB][index]!));
    const all = (token: SolanaPositionView['tokenA']) => h('option', { value: token.mint }, `Alles in ${token.symbol}${unchecked.has(token) ? ` (nicht geprüft, ${shortAddress(token.mint)})` : ''}`);
    const doubt = h('p', { class: 'small warning payout-doubt' });
    doubt.hidden = true;
    const describe = () => {
      const token = [...unchecked].find(({ mint }) => mint === payout.value);
      doubt.hidden = !token;
      doubt.textContent = token ? `⚠ ${uncheckedText([token.symbol], true)} Vergleiche vorher die Adresse: ${token.mint}` : '';
    };
    const payout = h(
      'select',
      { 'aria-label': 'Auszahlen als', onchange: describe },
      h('option', { value: '' }, `Beide Token (${view.tokenA.symbol} und ${view.tokenB.symbol})`),
      all(view.tokenA),
      all(view.tokenB),
      // a pair without a dollar token: both go into USDC
      SOLANA_DOLLARS.has(view.tokenA.mint) || SOLANA_DOLLARS.has(view.tokenB.mint) ? null : h('option', { value: SOLANA_USDC }, 'Alles in USDC (zwei Tausche)'),
    );
    this.hooks.openDialog(
      'Position auflösen',
      [
        h('p', {}, 'Alles abziehen, Gebühren und Rewards abholen und die Position schließen. Die Token und die Miete der Position kommen ins Wallet.'),
        h('label', { class: 'field' }, h('span', {}, 'Auszahlen als'), payout),
        doubt,
        h('p', { class: 'small muted' }, 'Getauscht wird über das beste Angebot von Jupiter, Raydium und Relay; läge es mehr als 5 % unter dem Marktkurs, bleibt der Token im Wallet.'),
      ],
      'Auflösen',
      () => {
        const to = payout.value || undefined;
        void this.hooks.runTrade('Position auflösen', async (progress) => {
          const label = this.hooks.positions.label(view.slot);
          await this.hooks.positions.exit(view.slot.id, progress, to);
          this.hooks.toast(`Position aufgelöst: ${label}.`);
          this.hooks.reloadBalances();
        });
        return true;
      },
    );
  }

  private history(slot: SolanaSlot): HTMLElement {
    return h(
      'details',
      { class: 'solana-history' },
      h('summary', {}, 'Verlauf'),
      h(
        'ul',
        { class: 'events' },
        ...slot.history.slice(0, 10).map((entry) => {
          const { kind, icon: name, title: what } = eventKind(entry.text);
          const title = entry.error ? 'Fehler' : what;
          return eventLine({
            icon: entry.error ? 'info' : name,
            kind: entry.error ? 'info' : kind,
            title: [title],
            sub: [
              afterTitle(title, entry.text),
              entry.signature ? ' ' : null,
              entry.signature ? h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openUrl(`${SOLSCAN}/tx/${entry.signature}`) }, 'Transaktion ansehen') : null,
            ],
            when: dateTime(entry.at),
          });
        }),
      ),
    );
  }

  /** Adding a position by address and searching the wallet (tab "DEXe" of a Solana DEX); a note without a wallet. */
  addSection(): HTMLElement {
    if (!this.hooks.hasWallet()) {
      return h(
        'section',
        { class: 'card solana-add' },
        h('p', { class: 'small muted' }, 'Für Positionen auf Solana braucht die App eine Solana-Wallet.'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.hooks.setupWallet() }, 'Solana-Wallet einrichten'),
      );
    }
    return this.addCard();
  }

  private addCard(): HTMLElement {
    const { positions } = this.hooks;
    const input = h('input', {
      type: 'text',
      placeholder: 'Adresse (Position, NFT)',
      'aria-label': 'Adresse der Solana-Position',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
      value: this.address,
      oninput: (event: Event) => {
        this.address = (event.target as HTMLInputElement).value;
      },
    });
    const add = async () => {
      if (this.adding) return;
      this.adding = true;
      try {
        const found = await positions.locate(this.address);
        const slot = await positions.add(found);
        this.address = '';
        this.hooks.toast(`${positions.label(slot)} hinzugefügt (Nur beobachten).`);
      } catch (error) {
        this.hooks.toast(this.hooks.errorText(error), true);
      } finally {
        this.adding = false;
      }
    };
    const search = async () => {
      if (this.searching) return;
      this.searching = true;
      this.hooks.toast('Suche Positionen der Solana-Wallet …');
      try {
        const { added, gone, problems, failed, partial } = await positions.compare(true);
        for (const problem of problems) this.hooks.toast(problem, true);
        if (added.length) this.hooks.toast(`Gefunden und hinzugefügt (Nur beobachten): ${added.join(', ')}.`);
        else if (gone.length) this.hooks.toast(`Nicht mehr da, aus der App genommen: ${gone.join(', ')}.`);
        // (what could not be asked is not "none")
        else if (failed) this.hooks.toast('Weder ein Solana-Knoten noch Jupiter liefern gerade alle Token-Konten und Transaktionen der Wallet. Füge die Position über ihre Adresse hinzu (auf orca.so, raydium.io bzw. app.meteora.ag unter der Position) oder such später noch einmal.', true);
        else if (partial) this.hooks.toast('Noch keine weitere Position gefunden. Die Wallet hat viele Transaktionen: Die Suche nach Meteora-Positionen geht in einer Minute von selbst weiter.');
        else if (!problems.length) this.hooks.toast(`Keine weitere Position von ${dexNames('oder')} in der Wallet.`);
      } catch (error) {
        this.hooks.toast(this.hooks.errorText(error), true);
      } finally {
        this.searching = false;
      }
    };
    return h(
      'section',
      { class: 'card solana-add' },
      h('h2', {}, 'Vorhandene Position hinzufügen'),
      h('p', { class: 'small muted' }, 'Von Orca (Whirlpools), Raydium (CLMM) oder Meteora (DLMM), über ihre Adresse. Eine neue legst du unter Finden an, bei Pools oder bei ETFs, Aktien („Pools auf Solana“).'),
      h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'secondary', onclick: () => void add() }, 'Hinzufügen')),
      h('button', { type: 'button', class: 'link search-solana-positions', onclick: () => void search() }, 'Positionen der Solana-Wallet suchen'),
    );
  }

  // ---------------------------------------------------------------- opening a position

  /** The first pools of a list, and a button for the next ones. */
  private poolRows(pools: readonly SolanaPoolOffer[], step: number, row = (pool: SolanaPoolOffer) => this.poolRow(pool)): HTMLElement[] {
    const rest = pools.slice(step);
    if (!rest.length) return pools.map(row);
    const more = h('button', { type: 'button', class: 'secondary more-pools', onclick: () => more.replaceWith(...this.poolRows(rest, step, row)) }, `Mehr anzeigen (${num(rest.length, 0)} weitere)`);
    return [...pools.slice(0, step).map(row), more];
  }

  /** Pools of a token on the DEXes, each with "Anlegen". */
  poolsDialog(mint: string, symbol: string): void {
    if (!this.hooks.hasWallet()) {
      this.hooks.setupWallet();
      return;
    }
    const list = h('div', { class: 'solana-pools' }, h('p', { class: 'small muted' }, `Lese Pools von ${dexNames('und')} …`));
    this.hooks.openDialog(`${symbol}: Pools auf Solana`, [list], 'Schließen', () => true, undefined, '');
    this.hooks.positions
      .poolsFor(mint)
      .then(({ pools, silent }) => {
        const names = (dexes: readonly SolanaDex[]) => dexes.map((dex) => DEX_NAMES[dex]);
        const answered = names((Object.keys(DEX_NAMES) as SolanaDex[]).filter((dex) => !silent.includes(dex)));
        list.replaceChildren(
          ...(silent.length ? [h('p', { class: 'small warning' }, `${names(silent).join(' und ')} ${silent.length > 1 ? 'antworten' : 'antwortet'} gerade nicht: Diese Pools fehlen hier.`)] : []),
          ...(pools.length ? this.poolRows(pools, 12) : [h('p', { class: 'small muted' }, `Kein Pool mit mindestens 1.000 $ Liquidität bei ${answered.join(', ').replace(/, ([^,]*)$/, ' oder $1')}.`)]),
        );
      })
      .catch((error: unknown) => {
        list.replaceChildren(h('p', { class: 'error' }, this.hooks.errorText(error)));
      });
  }

  /**
   * "Im Bot anlegen" at a Solana pool of the pool finder: the pools of the pair on its DEX, the one DefiLlama means
   * (same fee, closest TVL) first and marked.
   */
  pairPoolsDialog(pair: {
    dex: SolanaDex;
    mintA: string;
    mintB: string;
    label: string;
    feeRate?: number;
    /** Meteora: tells its pool from the others of the pair (DefiLlama names no address). */
    binStep?: number;
    /** The pool itself, where a source names it. */
    address?: string;
    tvlUsd?: number;
    /** What the pool should hold by the finder (undefined: it is known to hold less and is alive). */
    countedUsd?: number;
    /** The finder's expected APR of a range of its pool (the first offer), as a line for the form. */
    expectedApr?: (percent: number, usd: number) => string | undefined;
  }): void {
    if (!this.hooks.hasWallet()) {
      this.hooks.setupWallet();
      return;
    }
    const list = h('div', { class: 'solana-pools' }, h('p', { class: 'small muted' }, `Lese die Pools von ${DEX_NAMES[pair.dex]} …`));
    this.hooks.openDialog(`${pair.label} auf ${DEX_NAMES[pair.dex]}`, [list], 'Schließen', () => true, undefined, '');
    this.hooks.positions
      .poolsForPair(pair.mintA, pair.mintB, pair.dex, { feeRate: pair.feeRate, tvlUsd: pair.tvlUsd, binStep: pair.binStep, address: pair.address })
      .then((pools) => {
        list.replaceChildren(
          ...(pools.length
            ? [
                h(
                  'p',
                  { class: 'small muted' },
                  !pools[0]!.wanted
                    ? 'Der Pool aus dem Pool-Finder ist hier nicht eindeutig zu finden. Das sind die Pools des Paars:'
                    : pools.length === 1
                      ? 'Das ist der Pool aus dem Pool-Finder.'
                      : 'Der erste ist der Pool aus dem Pool-Finder; die anderen sind weitere Pools des Paars.',
                ),
                ...this.poolRows(pools, 8, (pool) => this.poolRow(pool, pool.wanted ? { expectedApr: pair.expectedApr, countedUsd: pair.countedUsd } : undefined)),
              ]
            : [h('p', { class: 'small muted' }, `Kein Pool des Paars mit mindestens 1.000 $ Liquidität bei ${DEX_NAMES[pair.dex]}.`)]),
        );
      })
      .catch((error: unknown) => {
        list.replaceChildren(h('p', { class: 'error' }, this.hooks.errorText(error)));
      });
  }

  /** `chosen`: the pool of the finder's card, with what the card says of it. */
  private poolRow(pool: SolanaPoolOffer, chosen?: PoolCard): HTMLElement {
    const emptied = emptiedWarning(heldUsd(pool), chosen?.countedUsd);
    const strip = pool.unpriced ? undefined : this.hooks.rangeStrip?.(offerPool(pool));
    return h(
      'div',
      { class: chosen ? 'solana-pool chosen' : 'solana-pool' },
      h(
        'div',
        { class: 'solana-pool-head' },
        h(
          'div',
          {},
          h('strong', {}, `${pool.symbolA}/${pool.symbolB}`),
          h('p', { class: 'small muted' }, dotted([DEX_NAMES[pool.dex], `${(pool.feeRate / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 3 })}\u00a0%`, pool.apr !== undefined && `Pool-Schnitt ${percent(pool.apr)}`])),
        ),
        h('button', { type: 'button', class: 'primary small-button', 'aria-label': `In ${pool.symbolA}/${pool.symbolB} (${DEX_NAMES[pool.dex]}) anlegen`, onclick: () => this.createDialog(pool, chosen) }, 'Anlegen'),
      ),
      strip ?? h('p', { class: 'small muted' }, pool.unpriced ? 'TVL unbekannt (kein Preis für die Token)' : `TVL ${compactUsd(pool.tvlUsd)}`),
      emptied ? h('p', { class: 'small warning' }, `⚠ ${emptied}`) : null,
    );
  }

  /**
   * The two amount fields of "Anlegen" and "Erhöhen": each token with what the wallet holds of it and buttons for 25, 50,
   * 75 % and everything. `keep`: SOL that has to stay in the wallet (fees, rents); it is never offered.
   */
  private amountFields(tokens: readonly { side: 'A' | 'B'; mint: string; symbol: string }[], keep: () => bigint) {
    const holdingOf = (mint: string) => this.hooks.holdings().find((holding) => holding.mint === (mint === WSOL_MINT ? NATIVE_SOL : mint) && holding.amount > 0n);
    const room = (holding: SolanaHolding) => (holding.mint === NATIVE_SOL ? (holding.amount > keep() ? holding.amount - keep() : 0n) : holding.amount);
    const fields = tokens.map((token) => {
      const holding = holdingOf(token.mint);
      const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': `Betrag ${token.symbol}`, autocomplete: 'off', disabled: !holding });
      const text = (share: number): string => {
        const most = room(holding!);
        const wanted = shareOf(holding!.amount, share);
        const raw = wanted < most ? wanted : most;
        const plain = Number(formatUnits(holding!.amount, holding!.decimals));
        // scaled tokens (xStocks) are typed as the wallet shows them
        const scale = plain > 0 ? holding!.uiAmount / plain : 1;
        if (Math.abs(scale - 1) < 1e-9) return formatUnits(raw, holding!.decimals).replace(/\.0+$/, '').replace('.', ',');
        const digits = Math.min(8, holding!.decimals);
        return String(Math.floor(Number(formatUnits(raw, holding!.decimals)) * scale * 10 ** digits) / 10 ** digits).replace('.', ',');
      };
      return {
        ...token,
        holding,
        input,
        row: h(
          'div',
          { class: 'field' },
          h('span', { class: 'logo-line' }, holding ? `${token.symbol} (im Wallet ${amountText(holding.uiAmount)})` : `${token.symbol} (nichts im Wallet)`),
          input,
          shareButtons(input, text, token.symbol, holding !== undefined),
        ),
      };
    });
    /** Raw amounts, checked against the wallet; throws with the reason. */
    const read = (): { A: bigint; B: bigint } => {
      const amounts = { A: 0n, B: 0n };
      for (const { side, symbol, holding, input } of fields) {
        if (!holding || !input.value.trim()) continue;
        const raw = rawAmount(input.value, holding);
        if (raw > holding.amount) throw new Error(`So viel ${symbol} hat die Wallet nicht.`);
        if (raw > room(holding)) throw new Error(`Von deinen SOL müssen ${solText(keep())} im Wallet bleiben (Gebühren und Miete). Höchstens ${solText(room(holding))} gehen hinein.`);
        amounts[side] = raw;
      }
      if (amounts.A <= 0n && amounts.B <= 0n) throw new Error('Bitte einen Betrag eintragen.');
      return amounts;
    };
    /** Whole tokens typed, for the value of the deposit (0 for nothing or no number). */
    const typed = (side: 'A' | 'B'): number => {
      return typedValue(fields.find((field) => field.side === side)!.input.value) ?? 0;
    };
    return { fields, read, typed };
  }

  /** More into the position, with token A, B or both (the bot swaps into the ratio of its range first). */
  increaseDialog(view: SolanaPositionView): void {
    const { tokenA, tokenB } = view;
    const form = this.amountFields(
      [
        { side: 'A', mint: tokenA.mint, symbol: tokenA.symbol },
        { side: 'B', mint: tokenB.mint, symbol: tokenB.symbol },
      ],
      () => SOL_KEPT_INCREASE,
    );
    if (!form.fields.some((field) => field.holding)) {
      this.hooks.toast(`Die Solana-Wallet hat weder ${tokenA.symbol} noch ${tokenB.symbol}. Erst tauschen (Reiter Swap → Solana).`, true);
      return;
    }
    const worth = h('p', { class: 'small muted create-value' });
    const showWorth = () => {
      const usd = tokenA.usdPrice !== undefined && tokenB.usdPrice !== undefined ? form.typed('A') * tokenA.usdPrice + form.typed('B') * tokenB.usdPrice : 0;
      worth.textContent = usd > 0 ? `Einsatz ≈ ${money(usd)}` : '';
    };
    for (const { input } of form.fields) input.addEventListener('input', showWorth);
    const message = h('p', { class: 'error', role: 'alert' });
    this.hooks.openDialog(
      `${tokenA.symbol}/${tokenB.symbol} erhöhen`,
      [
        ...form.fields.map((field) => field.row),
        worth,
        h('p', { class: 'small muted' }, 'Ein Token reicht: Der Bot tauscht den passenden Teil ins Verhältnis der Range und zahlt in dieselbe Position ein. Was nicht hineinpasst, bleibt im Wallet.'),
        view.inRange ? null : h('p', { class: 'small warning' }, 'Der Preis liegt außerhalb der Range: Die Position nimmt gerade nur einen der beiden Token.'),
        this.offMarketNote(view.slot, DEPOSIT_LOSS),
        message,
      ],
      'Erhöhen',
      () => {
        let amounts: { A: bigint; B: bigint };
        try {
          amounts = form.read();
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
        this.trade('Solana-Position erhöhen', async (progress) => {
          await this.hooks.positions.increase(view.slot.id, amounts.A, amounts.B, progress);
          this.hooks.toast(`Position erhöht: ${this.hooks.positions.label(view.slot)}.`);
        });
        return true;
      },
    );
  }

  /** Takes a share of the liquidity out (with all fees and rewards); 100 % closes the position. */
  decreaseDialog(view: SolanaPositionView): void {
    let share = 25;
    const shares = [10, 25, 50, 75, 100];
    const note = h('p', { class: 'small muted' });
    const describe = () => {
      const part = (amount: bigint) => (amount * BigInt(share)) / 100n;
      note.textContent =
        `Etwa ${units(part(view.amountA), view.tokenA.decimals, view.tokenA.uiMultiplier)} ${view.tokenA.symbol} + ${units(part(view.amountB), view.tokenB.decimals, view.tokenB.uiMultiplier)} ${view.tokenB.symbol} kommen ins Wallet, dazu alle offenen Gebühren und Rewards.` +
        (share === 100 ? ' Die Position wird geschlossen (die Miete kommt zurück), die App vergisst sie.' : '');
    };
    const chips = h(
      'div',
      { class: 'segmented solana-share-chips', role: 'group', 'aria-label': 'Anteil' },
      ...shares.map((percent) =>
        h(
          'button',
          {
            type: 'button',
            class: percent === share ? 'active' : '',
            onclick: (event: Event) => {
              share = percent;
              for (const button of chips.querySelectorAll('button')) button.classList.toggle('active', button === event.currentTarget);
              describe();
            },
          },
          `${percent} %`,
        ),
      ),
    );
    describe();
    this.hooks.openDialog(
      `${view.tokenA.symbol}/${view.tokenB.symbol} verringern`,
      [h('div', { class: 'field' }, h('span', {}, 'Anteil abziehen'), chips), note],
      'Abziehen',
      () => {
        void this.hooks.runTrade('Solana-Position verringern', async (progress) => {
          await this.hooks.positions.decrease(view.slot.id, share * 100, progress);
          this.hooks.toast(share === 100 ? `Position aufgelöst: ${this.hooks.positions.label(view.slot)}.` : `${share} % abgezogen: ${this.hooks.positions.label(view.slot)}.`);
          this.hooks.reloadBalances();
        });
        return true;
      },
    );
  }

  /**
   * A new position in a pool, laid out like the form of the EVM chains: both tokens with their share buttons, the range
   * with its proposals and a free field, what it would earn on this amount, and before all of it what it costs.
   */
  createDialog(pool: SolanaPoolOffer, card?: PoolCard): void {
    const { positions } = this.hooks;
    let look: SolanaCreateLook | undefined;
    const form = this.amountFields(
      [
        { side: 'A', mint: pool.mintA, symbol: pool.symbolA },
        { side: 'B', mint: pool.mintB, symbol: pool.symbolB },
      ],
      () => look?.keep ?? SOL_KEPT_UNREAD,
    );
    if (!form.fields.some((field) => field.holding)) {
      this.hooks.toast(`Die Solana-Wallet hat weder ${pool.symbolA} noch ${pool.symbolB}. Erst tauschen (Reiter Swap → Solana).`, true);
      return;
    }
    const hasSol = pool.mintA === WSOL_MINT || pool.mintB === WSOL_MINT;
    let range = FORM_RANGE;
    let autoRange = false;
    const status = h('p', { class: 'small muted' }, 'Lese Pool …');
    const costs = h('div', { class: 'create-costs' });
    const worth = h('p', { class: 'small muted create-value' });
    const ends = h('p', { class: 'small create-range' });
    const expected = h('p', { class: 'small create-apr' });
    const message = h('p', { class: 'error', role: 'alert' });
    const rangeInput = h('input', { type: 'text', inputmode: 'decimal', value: numInput(range), 'aria-label': 'Range in Prozent' });

    const validRange = () => range > 0 && range < 100;
    const depositUsd = (): number | undefined => (look?.usdA === undefined || look.usdB === undefined ? undefined : form.typed('A') * look.usdA + form.typed('B') * look.usdB);
    const showCosts = () => {
      if (!look) return;
      const solUsd = look.solUsd;
      const dollars = (lamports: bigint) => (solUsd === undefined ? undefined : (Number(lamports) / 1e9) * solUsd);
      const usd = depositUsd();
      const part = (cost: number | undefined) => (cost !== undefined && usd ? `, das sind ${percent((cost / usd) * 100)} deines Einsatzes` : '');
      const lost = dollars(look.lost);
      const fee = pool.feeRate / 1_000_000;
      // at most about half of the deposit is swapped into the other token
      const swap = usd ? (usd / 2) * fee : undefined;
      const sol = this.hooks.holdings().find((holding) => holding.mint === NATIVE_SOL)?.amount ?? 0n;
      costs.replaceChildren(
        ...(look.lost > 0n
          ? [
              h(
                'div',
                { class: 'hook-fee', role: 'note' },
                h('div', { class: 'hook-fee-head' }, h('span', { class: 'hook-fee-number' }, lost !== undefined ? money(lost) : solText(look.lost)), h('strong', {}, 'kostet diese Range einmalig, kommt nicht zurück')),
                h(
                  'p',
                  { class: 'small' },
                  `${solText(look.lost)} Miete: Dem Pool ${look.missing === 1 ? 'fehlt' : 'fehlen'} für diese Range ${accountsText(pool.dex, look.missing)}, du legst ${look.missing === 1 ? 'es' : 'sie'} für alle an${part(lost)}.`,
                ),
                h('p', { class: 'hook-fee-extra' }, pool.dex === 'pancake' ? 'Bei PancakeSwap hat jede Range ihr eigenes Konto, das der Erste bezahlt. Eine etwas andere Range spart oft die Tick-Arrays.' : 'Eine etwas andere Range braucht oft keins: Ändere sie und sieh nach, ob dieser Kasten verschwindet.'),
              ),
            ]
          : []),
        h(
          'div',
          { class: 'hook-fee plain strip', role: 'note' },
          h('strong', {}, dollars(look.rent) !== undefined ? money(dollars(look.rent)) : solText(look.rent)),
          h('span', {}, `Miete der Position (${solText(look.rent)}), kommt beim Auflösen zurück`),
        ),
        h(
          'p',
          { class: 'small muted' },
          `Dazu der Tausch ins Verhältnis${swap !== undefined ? ` (Pool-Gebühr ${percent(fee * 100)}, höchstens etwa ${money(swap)}, plus Kursabstand)` : ` (Pool-Gebühr ${percent(fee * 100)} auf den getauschten Teil, plus Kursabstand)`} und Netzwerkgebühren unter einem Cent.`,
        ),
        ...(!hasSol && sol < look.keep
          ? [h('p', { class: 'warning small' }, `⚠ Dafür braucht das Solana-Wallet mindestens ${solText(look.keep)} für Gebühren und Miete, da sind ${solText(sol)}. Erst etwas SOL holen (Reiter Swap → Solana oder Bridge).`)]
          : []),
      );
    };
    const showWorth = () => {
      const usd = depositUsd();
      worth.textContent = usd ? `Einsatz ≈ ${money(usd)}` : '';
    };
    let aprAsked = 0;
    let aprTimer: ReturnType<typeof setTimeout> | undefined;
    // the APR of each width on its button, as on the card of the pool
    let aprs = new Map<number, number | undefined>();
    let aprsRead = !this.hooks.rangeAprs || Boolean(pool.unpriced);
    const showAprs = (usd: number) => {
      if (!this.hooks.rangeAprs || pool.unpriced) return;
      void this.hooks
        .rangeAprs(offerPool(pool), usd)
        .catch(() => undefined)
        .then((list) => {
          aprsRead = true;
          aprs = new Map(list?.map(({ percent: width, apr }) => [width, apr]));
          drawChips();
        });
    };
    const showExpected = () => {
      const ask = ++aprAsked;
      clearTimeout(aprTimer);
      const usd = depositUsd() || DEFAULT_APR_USD;
      showAprs(usd);
      if (!autoRange && !validRange()) {
        expected.textContent = '';
        return;
      }
      const known = autoRange ? undefined : card?.expectedApr?.(range, usd);
      if (known) {
        expected.textContent = known;
        return;
      }
      expected.textContent = autoRange ? 'Rechnet die Netto-APR je Breite …' : 'Rechnet die erwartete APR …';
      aprTimer = setTimeout(() => {
        void positions
          .rangesOf(pool.dex, pool.address, usd, autoRange ? undefined : [...AUTO_RANGE_WIDTHS, range])
          .catch(() => undefined)
          .then((table) => {
            if (ask !== aprAsked) return;
            if (autoRange) {
              expected.textContent = table?.best
                ? `Jetzt wäre es ${percentLabel(table.best.percent)} (netto ${netText(table.best.net)} im Jahr für ${money(usd)}, nach den Kosten der Rebalances). Der Bot rechnet bei jedem Rebalance neu.`
                : `Gebühren oder Schwankung des Pools sind gerade nicht bekannt; dann nimmt der Bot ${percentLabel(DEFAULT_RANGE_PERCENT)}.`;
              return;
            }
            const row = table?.rows.reduce((best, entry) => (Math.abs(Math.log(entry.percent / range)) < Math.abs(Math.log(best.percent / range)) ? entry : best), table.rows[0]!);
            expected.textContent = row
              ? `Erwartete APR bei ${percentLabel(row.percent)}: ${percent(row.apr)} für ${money(usd)}, solange der Preis in der Range bleibt (Gebühren des letzten Tages und Liquidität am Preis von jetzt)${row.net ? `; nach den Kosten der Rebalances netto ${netText(row.net.net)}` : ''}.`
              : '';
          });
      }, FORM_WAIT_MS);
    };
    let lookAsked = 0;
    let lookTimer: ReturnType<typeof setTimeout> | undefined;
    const readLook = (wait: number) => {
      const ask = ++lookAsked;
      clearTimeout(lookTimer);
      const width = autoRange ? DEFAULT_RANGE_PERCENT : range;
      if (!(width > 0 && width < 100)) return;
      lookTimer = setTimeout(() => {
        void positions
          .createLook(pool.dex, pool.address, { below: width, above: width })
          .then((read) => {
            if (ask !== lookAsked) return;
            look = read;
            status.textContent = `Preis jetzt: ${priceText(read.price)} ${pool.symbolB} je ${pool.symbolA}`;
            ends.textContent = autoRange
              ? ''
              : `Range: ${priceText(read.lower)} bis ${priceText(read.upper)} ${pool.symbolB} je ${pool.symbolA}${
                  read.capped ? `. Mehr als ${read.bins} Bins fasst eine Meteora-Position nicht: Es werden −${num(read.real.below)} % / +${num(read.real.above)} % statt ${percentLabel(range)}.` : ''
                }`;
            ends.classList.toggle('warning', read.capped && !autoRange);
            showCosts();
            showWorth();
            showExpected();
          })
          .catch((error: unknown) => {
            if (ask === lookAsked && !look) status.textContent = `Der Pool ist gerade nicht lesbar: ${this.hooks.errorText(error)}`;
          });
      }, wait);
    };
    const chips = h('div', { class: 'chips range-chips solana-range-chips', role: 'group', 'aria-label': 'Range' });
    const drawChips = () => {
      chips.replaceChildren(
        ...rangeChoice(RANGE_CHIPS, autoRange ? undefined : range, (width) => aprs.get(width), !aprsRead, (width) => {
          range = width;
          autoRange = false;
          rangeInput.value = numInput(width);
          changed(0);
        }),
        h(
          'button',
          {
            type: 'button',
            class: `chip range-auto${autoRange ? ' selected' : ''}`,
            onclick: () => {
              autoRange = true;
              changed(0);
            },
          },
          'Automatisch',
        ),
      );
    };
    const changed = (wait: number) => {
      drawChips();
      showExpected();
      readLook(wait);
    };
    rangeInput.addEventListener('input', () => {
      range = parseNumber(rangeInput.value);
      autoRange = false;
      changed(FORM_WAIT_MS);
    });
    for (const { input } of form.fields) {
      input.addEventListener('input', () => {
        showWorth();
        showCosts();
        showExpected();
      });
    }
    changed(0);

    const auto = h('input', { type: 'checkbox', 'aria-label': 'Automatisch rebalancen' });
    // the money goes in right after "Anlegen" (no second look as on the EVM chains): the pool's price is compared with
    // the market's first, and one that is off, or that nobody can compare, needs a second tap
    const emptied = emptiedWarning(heldUsd(pool), card?.countedUsd);
    const health = h('div', { class: 'pool-health' }, emptied ? h('p', { class: 'small warning' }, `⚠ ${emptied}`) : null);
    const taken = h('div', { class: 'hook-fee-place' });
    let checking = true;
    let doubtful = false;
    let warned = false;
    void positions
      .priceDoubt(pool.dex, pool.address, pool.feeRate)
      .catch((): Pick<PoolDoubt, 'warning' | 'alone'> => ({ warning: 'Der Preis im Pool ließ sich gerade nicht mit dem Markt vergleichen. Vergleich ihn vorher mit dem Kurs auf einer anderen Seite.' }))
      .then((doubt) => {
        checking = false;
        if (message.textContent === PRICE_CHECK) message.textContent = '';
        if (!doubt) return;
        doubtful = !doubt.alone;
        health.appendChild(doubtLine(doubt));
      });
    void positions
      .askUnchecked([pool.mintA, pool.mintB])
      .then(({ unchecked, silent }) => {
        const names = (places: number[]) => places.map((place) => (place ? `${pool.symbolB} (${shortAddress(pool.mintB)})` : `${pool.symbolA} (${shortAddress(pool.mintA)})`));
        const say = (text: string) => health.appendChild(h('p', { class: 'small warning pool-unchecked' }, `⚠ ${text}`));
        if (unchecked.length) say(`${uncheckedText(names(unchecked), true)} Vergleiche vorher die Adresse.`);
        if (silent.length) say(`Jupiter antwortet gerade nicht: Ob ${names(silent).join(' und ')} geprüft ${silent.length > 1 ? 'sind' : 'ist'}, ist offen.`);
        if (!pool.unrated) return;
        const why = 'Orca zeigt bei diesem Pool eine Warnung, weil es einen der beiden Token selbst nicht eingestuft hat.';
        if (unchecked.length || silent.length) say(why);
        else health.appendChild(h('p', { class: 'small muted pool-unrated' }, `${why} Jupiter hat beide geprüft.`));
      });
    void positions
      .transferFees(pool.mintA, pool.mintB)
      .catch(() => [])
      .then((fees) => taken.replaceChildren(...fees.map(({ mint, bps }) => transferFeeBox({ symbol: mint === pool.mintA ? pool.symbolA : pool.symbolB, bps }))));
    this.hooks.openDialog(
      `${pool.symbolA}/${pool.symbolB} auf ${DEX_NAMES[pool.dex]} anlegen`,
      [
        h(
          'div',
          { class: 'trade-preview' },
          pairLogos([pool.symbolA, pool.symbolB], 'normal', undefined, undefined, [positions.logoOf(pool.mintA), positions.logoOf(pool.mintB)]),
          h('span', { class: 'logo-line small muted' }, inlineLogo(dexLogoUrl(pool.dex), 'dex'), inlineLogo(chainLogoUrl('solana')), `${DEX_NAMES[pool.dex]} · Solana · Gebühr ${percent(pool.feeRate / 10_000)}`),
        ),
        taken,
        status,
        health,
        ...form.fields.map((field) => field.row),
        worth,
        h('h3', {}, 'Range um den Preis'),
        chips,
        h('label', { class: 'field' }, h('span', {}, '± Prozent'), rangeInput),
        ends,
        expected,
        h('h3', {}, 'Was es kostet'),
        costs,
        switchRow('Automatisch rebalancen', auto, 'und Erträge wieder einzahlen'),
        h('p', { class: 'small muted' }, 'Ein Token reicht: Der Bot tauscht den passenden Teil in den anderen (über Jupiter, Raydium oder Relay) und legt die Position an. Unten und oben verschieden weit geht danach an der Karte über „Range & APR“.'),
        message,
      ],
      'Anlegen',
      () => {
        let amounts: { A: bigint; B: bigint };
        try {
          amounts = form.read();
          if (!autoRange && !validRange()) throw new Error('Die Range ist ein Abstand vom Preis über 0 und unter 100 %, z. B. 3,5.');
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
        if (checking) {
          message.textContent = PRICE_CHECK;
          return false;
        }
        if (doubtful && !warned) {
          warned = true;
          message.textContent = 'Mit dem Preis dieses Pools stimmt etwas nicht, oder er ließ sich nicht prüfen (siehe oben). Willst du trotzdem anlegen, tippe noch einmal auf „Anlegen“.';
          return false;
        }
        this.trade('Solana-Position anlegen', async (progress) => {
          const slot = await positions.create(
            {
              dex: pool.dex,
              pool: pool.address,
              amountA: amounts.A,
              amountB: amounts.B,
              rangePercent: autoRange ? DEFAULT_RANGE_PERCENT : range,
              ...(autoRange ? { autoRange } : {}),
              mode: auto.checked ? 'automatisch' : 'beobachten',
            },
            progress,
          );
          this.hooks.toast(`Position angelegt: ${positions.label(slot)}.`);
        });
        return true;
      },
      () => {
        aprAsked++;
        lookAsked++;
        clearTimeout(aprTimer);
        clearTimeout(lookTimer);
      },
    );
  }

  /** Short line for the address of a position (tests, logs). */
  static short(address: string): string {
    return shortAddress(address);
  }
}

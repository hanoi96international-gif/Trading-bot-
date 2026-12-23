// Solana positions on the page: a section in the tab "Positionen" (cards with value, range, earnings and the
// buttons; adding by address or by searching the wallet) and the dialogs to open a position in a pool of Orca or
// Raydium (from the ETF tab: "Pools auf Solana").
import type { SolanaPoolRef } from '../pools.ts';
import { emptiedWarning, isOffMarket, offMarketWarning } from '../pool-health.ts';
import { formatUnits } from 'ethers';
import { NATIVE_SOL, WSOL_MINT } from '../solana/programs.ts';
import { type Child, amount as amountText, h, money, num, relative, shortAddress, time } from './dom.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, inlineLogo, pairLogos } from './logos.ts';
import {
  DEFAULT_RANGE_PERCENT,
  DEX_NAMES,
  type SolanaDex,
  type SolanaPoolOffer,
  type SolanaPositionMode,
  type SolanaPositionView,
  type SolanaPositions,
  type SolanaSlot,
  solanaPoolRef,
} from './solana-positions.ts';
import { switchRow } from './rows.ts';
import { transferFeeBox, transferFeeStrip } from './hook-fee-ui.ts';
import { resultBox } from './result-ui.ts';
import type { SolanaRangeTable } from './solana-market.ts';
import { type SolanaHolding, rawAmount } from './solana-wallet.ts';

const SOLSCAN = 'https://solscan.io';
const RANGES = [1, 2, 5, 10, 20];
const COMPOUND_HOURS = [0, 12, 24, 72];
/** Seconds the price must stay outside the range (the default first, as on the EVM chains). */
const WAITS = [30, 60, 300, 600, 1800, 3600];
const STEP_TEXT: Record<string, string> = { withdraw: 'Abziehen', reward: 'Rewards tauschen', swap: 'Tauschen ins Verhältnis', deposit: 'Einzahlen' };

const PRICE_CHECK = 'Vergleicht noch den Preis im Pool mit dem Markt, gleich noch einmal tippen.';

/** What the pool finder's card says of a pool: its expected APR by range, and the money its source counted in it. */
interface PoolCard {
  expectedApr?: (percent: number) => string | undefined;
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
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void): void;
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
}

/** An amount as wallets show it: `multiplier` is the factor of a scaled Token-2022 mint (xStocks), else 1. */
function units(value: bigint, decimals: number, multiplier = 1): string {
  return amountText(Number(formatUnits(value, decimals)) * multiplier);
}

function priceText(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  return value.toLocaleString('de-DE', { maximumSignificantDigits: value >= 1 ? 6 : 4 });
}

function percentLabel(value: number): string {
  return `±${num(value)} %`;
}

function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} Sekunden`;
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}`;
}

function netText(value: number): string {
  const size = Math.abs(value);
  return `${value >= 0 ? '+' : '−'}${num(size, size < 9.95 ? 1 : 0)} %`;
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
  meteora: {
    url: 'https://app.meteora.ag/dlmm',
    features: ['Gebühren', 'DLMM (Bins)', 'Dynamische Gebühr', 'Neues Konto beim Rebalance'],
    text: 'Meteora DLMM verteilt die Liquidität auf Bins mit festem Preisschritt statt auf Ticks; die Gebühr steigt, wenn der Kurs stark schwankt. Der Bot zahlt jeden Token gleichmäßig in seine Seite der Range ein („Spot“): Token X in die Bins über dem Preis, Token Y in die darunter. Eine Position umfasst höchstens 69 Bins (bei einem Bin-Schritt von 1 sind das ±0,34 %, bei 20 etwa ±7 %); breitere Ranges kürzt der Bot darauf. Beim Rebalance schließt er das Konto der Position (die Miete kommt zurück) und öffnet ein neues um den Preis. Fehlt ein Bin-Array, kostet es einmalig etwa 0,026 SOL. Die Suche der Wallet findet Meteora-Positionen über die Transaktionen der Wallet (beim ersten Mal kann das etwas dauern); sonst füge sie über die Adresse der Position hinzu (auf app.meteora.ag unter der Position).',
  },
};

/** The page of a pool at its DEX. */
export function poolUrl(slot: Pick<SolanaSlot, 'dex' | 'pool'>): string {
  if (slot.dex === 'meteora') return `https://app.meteora.ag/dlmm/${slot.pool}`;
  return slot.dex === 'orca' ? `https://www.orca.so/pools/${slot.pool}` : `https://raydium.io/clmm/create-position/?pool_id=${slot.pool}`;
}

export class SolanaPositionsView {
  private searching = false;
  private address = '';
  private adding = false;

  constructor(private readonly hooks: SolanaPositionsUiHooks) {}

  /** The section of the tab "Positionen" (nothing without a Solana wallet and without positions). */
  section(): HTMLElement | null {
    const { positions } = this.hooks;
    if (!this.hooks.hasWallet()) return positions.list.length ? h('p', { class: 'small muted' }, 'Solana-Positionen: erst die Solana-Wallet einrichten.') : null;
    setTimeout(() => void positions.readAll(), 0);
    return h(
      'section',
      { class: 'solana-positions' },
      h('h2', { class: 'section-title logo-line' }, inlineLogo(chainLogoUrl('solana')) ?? '', 'Solana-Positionen'),
      ...positions.list.map((slot) => this.card(slot)),
      this.addCard(),
    );
  }

  private card(slot: SolanaSlot): HTMLElement {
    const { positions } = this.hooks;
    const view = positions.view(slot.id);
    const error = positions.error(slot.id);
    const job = slot.job;
    const pair = view ? `${view.tokenA.symbol}/${view.tokenB.symbol}` : slot.mint ? 'Position' : 'Neue Position';
    const head = h(
      'div',
      { class: 'position-head' },
      view ? pairLogos([view.tokenA.symbol, view.tokenB.symbol]) : null,
      h(
        'div',
        { class: 'position-title' },
        h('strong', {}, pair),
        h('span', { class: 'small muted' }, `${DEX_NAMES[slot.dex]} · Solana · ${slot.mode === 'automatisch' ? 'Automatisch' : 'Nur beobachten'}`),
      ),
      view?.valueUsd !== undefined ? h('strong', { class: 'position-value' }, money(view.valueUsd)) : null,
    );
    const lines: Child[] = [resultBox(positions.result(slot), { running: Boolean(job) })];
    if (view?.position) {
      lines.push(
        h(
          'p',
          { class: `small ${view.inRange ? 'good' : 'warning'} solana-range` },
          view.inRange ? 'Im Bereich' : 'Außerhalb der Range',
          ` · Preis ${priceText(view.price)} ${view.tokenB.symbol} je ${view.tokenA.symbol} · Range ${priceText(view.lower)} bis ${priceText(view.upper)}`,
        ),
        h('p', { class: 'small' }, `${units(view.amountA, view.tokenA.decimals, view.tokenA.uiMultiplier)} ${view.tokenA.symbol} + ${units(view.amountB, view.tokenB.decimals, view.tokenB.uiMultiplier)} ${view.tokenB.symbol}`),
        this.earnings(view),
      );
      for (const token of [view.tokenA, view.tokenB]) if (token.transferFee) lines.push(transferFeeStrip({ symbol: token.symbol, bps: token.transferFee.bps }));
      if (view.notOwned) lines.push(h('p', { class: 'small warning' }, 'Das NFT der Position liegt nicht mehr in dieser Wallet; die App kann sie nur noch anzeigen.'));
    } else if (view && slot.mint && !job) {
      lines.push(h('p', { class: 'small warning' }, 'Die Position gibt es nicht mehr (geschlossen).'));
    } else if (!view && !error && slot.mint) {
      lines.push(h('p', { class: 'small muted' }, 'Wird gelesen …'));
    }
    if (error) lines.push(h('p', { class: 'small warning' }, `Nicht lesbar: ${error}`));
    if (job) {
      const kind = job.move ? `Umzug nach ${job.move.name}` : { create: 'Anlegen', increase: 'Erhöhen', compound: 'Compound', rebalance: 'Rebalance', exit: 'Auflösen' }[job.kind];
      const step = job.kind === 'exit' && job.step === 'swap' ? 'Tauschen' : (STEP_TEXT[job.step] ?? job.step);
      const short = slot.solShortSince !== undefined && slot.lastError;
      lines.push(
        h(
          'p',
          { class: `small solana-job${short ? ' warning' : ''}` },
          short ? `${kind} wartet: ${slot.lastError} ` : `${kind} läuft · Schritt: ${step}`,
          !short && slot.retryAt && slot.lastError ? ` · Fehler: ${slot.lastError} Neuer Versuch um ${time(slot.retryAt)}.` : '',
          ' ',
          short ? h('button', { type: 'button', class: 'small-button', onclick: () => this.hooks.openBridge() }, 'Zur Bridge') : null,
          short ? ' ' : null,
          h('button', { type: 'button', class: 'link small', onclick: () => void positions.cancelJob(slot.id) }, 'Abbrechen'),
        ),
      );
    } else if (slot.mode === 'automatisch' && slot.outSince !== undefined) {
      const hold = positions.holdOf(slot.id);
      lines.push(
        h(
          'p',
          { class: `small ${hold ? 'warning' : 'muted'} solana-wait` },
          hold === 'limit'
            ? `Außerhalb seit ${time(slot.outSince)}. Tageslimit erreicht (${positions.rebalancesToday(slot)} Rebalances in 24 h): der Bot wartet. Höher stellen: Optionen → „Bot und Telegram“.`
            : hold === 'guard'
              ? `Außerhalb seit ${time(slot.outSince)}. Der Positions-Schutz prüft gerade, ob er die Position auflöst.`
              : `Außerhalb seit ${time(slot.outSince)}; nach ${waitText(slot.waitSeconds)} rebalanced der Bot.`,
        ),
      );
    }
    if (slot.mint && !job) lines.push(this.compoundLine(slot));
    const { pool } = view ?? {};
    if (view?.position && pool && !view.notOwned && !job) {
      lines.push(this.hooks.poolHint?.(solanaPoolRef(slot, view), slot.id) ?? null);
    }
    const guard = this.hooks.guard?.(slot.id);
    if (guard) lines.push(h('p', { class: `small position-guard${guard.watching ? '' : ' off'}` }, icon('shield'), h('span', {}, guard.text)));
    return h(
      'section',
      { class: 'card position solana-position', 'data-key': slot.id },
      head,
      ...lines,
      slot.mint ? this.controls(slot, view) : null,
      view?.position && !view.notOwned ? this.rangeDetails(slot) : null,
      slot.history.length ? this.history(slot) : null,
    );
  }

  private earnings(view: SolanaPositionView): HTMLElement {
    const parts = [
      view.feeA > 0n ? `${units(view.feeA, view.tokenA.decimals, view.tokenA.uiMultiplier)} ${view.tokenA.symbol}` : '',
      view.feeB > 0n ? `${units(view.feeB, view.tokenB.decimals, view.tokenB.uiMultiplier)} ${view.tokenB.symbol}` : '',
      ...view.rewards.map((reward) => `${units(reward.amount, reward.decimals, reward.uiMultiplier)} ${reward.symbol}`),
    ].filter(Boolean);
    return h(
      'p',
      { class: 'small rewards-hero solana-earnings' },
      h('span', { class: 'muted' }, 'Offene Gebühren und Rewards: '),
      h('strong', {}, view.earnedUsd !== undefined ? money(view.earnedUsd) : '–'),
      parts.length ? ` (${parts.join(' + ')})` : ' (noch nichts)',
    );
  }

  /** When the earnings go back in: what "automatisch" waits for, or the hours. */
  private compoundLine(slot: SolanaSlot): HTMLElement {
    const look = this.hooks.positions.compoundLook(slot.id);
    const last = slot.lastCompoundAt ? ` · letzter ${relative(slot.lastCompoundAt)}` : '';
    const text =
      slot.mode !== 'automatisch'
        ? 'aus (nur im Modus „Automatisch“)'
        : slot.compoundAuto
          ? `automatisch ${look ? `bei etwa ${money(look.targetUsd)} Erträgen (gerade ${money(look.earnedUsd)})` : 'sobald es sich lohnt'}${last}`
          : slot.compoundHours > 0
            ? `alle ${slot.compoundHours} h (ab 1 $)${last}`
            : 'aus';
    return h('p', { class: 'small solana-compound' }, h('span', { class: 'muted' }, 'Auto-Compound: '), text);
  }

  /** "Range & APR": what each width earns while in range and after its rebalances (read when it is opened). */
  private rangeDetails(slot: SolanaSlot): HTMLElement {
    const { positions } = this.hooks;
    const table = positions.rangeTable(slot.id);
    const body = h('div', { class: 'solana-range-table' }, table ? this.rangeRows(slot, table) : h('p', { class: 'small muted' }, 'Liest Gebühren, Liquidität und Schwankung des Pools …'));
    const load = () => {
      positions
        .ranges(slot.id)
        .then((read) => {
          if (!read) body.replaceChildren(h('p', { class: 'small muted' }, 'Die Gebühren dieses Pools sind gerade nicht bekannt.'));
          else if (!table) body.replaceChildren(this.rangeRows(slot, read));
        })
        .catch((error: unknown) => body.replaceChildren(h('p', { class: 'small warning' }, this.hooks.errorText(error))));
    };
    const details = h('details', { class: 'solana-ranges' }, h('summary', {}, 'Range & APR'), body);
    // also when the page is drawn again with it open
    details.addEventListener('toggle', () => {
      if (details.open) load();
    });
    return details;
  }

  private rangeRows(slot: SolanaSlot, table: SolanaRangeTable): HTMLElement {
    const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.02;
    const best = table.best;
    return h(
      'div',
      {},
      h(
        'table',
        { class: 'range-apr-table solana-apr-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Range'), h('th', {}, 'APR'), h('th', {}, 'Netto'), h('th', {}, 'Rebalances'))),
        h(
          'tbody',
          {},
          ...table.rows.map((row) =>
            h(
              'tr',
              { class: best && near(row.percent, best.percent) ? 'best' : '' },
              h('th', {}, percentLabel(row.percent), !slot.autoRange && near(row.percent, slot.rangePercent) ? ' ●' : ''),
              h('td', {}, `${num(row.apr, 0)} %`),
              h('td', { class: row.net && row.net.net < 0 ? 'bad' : '' }, row.net ? netText(row.net.net) : '–'),
              h('td', { class: 'muted' }, row.net ? `${num(row.net.rebalances, 0)}/Jahr` : '–'),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'small muted' },
        `APR, solange der Preis in der Range bleibt (Gebühren${table.rewardsUsdYear ? ' und Rewards' : ''} des letzten Tages, Liquidität am Preis von jetzt). `,
        table.sigma !== undefined
          ? `Netto nach den Verlusten durch Rebalances (Schwankung des Paars ${num(table.sigma * 100, 0)} % im Jahr, Kurse der letzten 7 Tage). ` +
              (best
                ? best.net > 0
                  ? `Am meisten bringt ${percentLabel(best.percent)}.`
                  : `Keine dieser Breiten verdient nach den Rebalances mehr als Halten; am wenigsten verliert ${percentLabel(best.percent)}.`
                : '')
          : 'Die Schwankung des Paars ist gerade nicht bekannt, deshalb ohne Netto-Werte.',
        slot.autoRange ? ' „Automatisch“ nimmt beim nächsten Rebalance die beste Breite mit den Zahlen von dann.' : '',
      ),
    );
  }

  private controls(slot: SolanaSlot, view: SolanaPositionView | undefined): HTMLElement {
    const { positions } = this.hooks;
    const busy = Boolean(slot.job);
    const mode = (value: SolanaPositionMode, label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: slot.mode === value ? 'active' : '',
          'aria-pressed': slot.mode === value ? 'true' : 'false',
          onclick: () => {
            if (value === 'automatisch' && slot.mode !== 'automatisch') {
              this.hooks.openDialog(
                'Automatisch rebalancen?',
                [
                  h('p', {}, `Liegt der Preis ${waitText(slot.waitSeconds)} außerhalb der Range, zieht der Bot alles ab, tauscht ins Verhältnis einer neuen Range (${this.rangeText(slot)}) und zahlt wieder ein. ${
                    slot.compoundAuto ? 'Die Erträge zahlt er wieder ein, sobald es sich lohnt.' : slot.compoundHours > 0 ? `Alle ${slot.compoundHours} Stunden zahlt er die Erträge wieder ein (ab 1 $).` : 'Die Erträge zahlt er erst beim nächsten Rebalance wieder ein.'
                  }`),
                  h('p', { class: 'small muted' }, 'Nur auf einem Gerät einschalten. Jede Transaktion kostet ein wenig SOL; braucht eine neue Range ein Tick-Array, das es im Pool noch nicht gibt, kostet es einmalig Miete (Raydium etwa 0,027 SOL, Orca weniger; bleibt im Pool, kommt nicht zurück).'),
                ],
                'Einschalten',
                () => {
                  positions.update(slot.id, { mode: 'automatisch' });
                  return true;
                },
              );
              return;
            }
            positions.update(slot.id, { mode: value });
          },
        },
        label,
      );
    const range = h(
      'select',
      {
        'aria-label': 'Range beim Rebalance',
        onchange: (event: Event) => {
          const value = (event.target as HTMLSelectElement).value;
          positions.update(slot.id, value === 'auto' ? { autoRange: true } : { autoRange: false, rangePercent: Number(value) });
        },
      },
      h('option', { value: 'auto', selected: slot.autoRange === true }, 'automatisch'),
      ...[...new Set([...RANGES, slot.rangePercent])].sort((a, b) => a - b).map((value) => h('option', { value: String(value), selected: !slot.autoRange && value === slot.rangePercent }, percentLabel(value))),
    );
    const compound = h(
      'select',
      {
        'aria-label': 'Compound',
        onchange: (event: Event) => {
          const value = (event.target as HTMLSelectElement).value;
          positions.update(slot.id, value === 'auto' ? { compoundAuto: true } : { compoundAuto: false, compoundHours: Number(value) });
        },
      },
      h('option', { value: 'auto', selected: slot.compoundAuto === true }, 'automatisch'),
      ...[...new Set([...COMPOUND_HOURS, slot.compoundHours])].sort((a, b) => a - b).map((value) => h('option', { value: String(value), selected: !slot.compoundAuto && value === slot.compoundHours }, value ? `alle ${value} h` : 'aus')),
    );
    const wait = h(
      'select',
      { 'aria-label': 'Wartezeit vor dem Rebalance', onchange: (event: Event) => positions.update(slot.id, { waitSeconds: Number((event.target as HTMLSelectElement).value) }) },
      ...[...new Set([...WAITS, slot.waitSeconds])].sort((a, b) => a - b).map((value) => h('option', { value: String(value), selected: value === slot.waitSeconds }, value < 60 ? `${value} s` : value % 3600 === 0 ? `${value / 3600} h` : `${num(value / 60, 0)} min`)),
    );
    const action = (label: string, title: string, run: (progress: (text: string) => void) => Promise<unknown>, confirm?: Child[]) =>
      h(
        'button',
        {
          type: 'button',
          class: 'secondary small-button',
          disabled: busy || !view?.position || view.notOwned,
          onclick: () => {
            const go = () => {
              void this.hooks.runTrade(title, async (progress) => {
                await run(progress);
                this.hooks.reloadBalances();
              });
              return true;
            };
            if (confirm) this.hooks.openDialog(title, confirm, label, go);
            else go();
          },
        },
        label,
      );
    return h(
      'div',
      { class: 'solana-controls' },
      h('div', { class: 'segmented solana-modes', role: 'group', 'aria-label': 'Modus' }, mode('beobachten', 'Nur beobachten'), mode('automatisch', 'Automatisch')),
      h('div', { class: 'row small' }, h('label', { class: 'field inline' }, h('span', {}, 'Range'), range), h('label', { class: 'field inline' }, h('span', {}, 'Wartezeit'), wait), h('label', { class: 'field inline' }, h('span', {}, 'Compound'), compound)),
      h(
        'div',
        { class: 'position-ops' },
        h('button', { type: 'button', class: 'secondary small-button', disabled: busy || !view?.position || view.notOwned, onclick: () => view && this.increaseDialog(view) }, 'Erhöhen'),
        h('button', { type: 'button', class: 'secondary small-button', disabled: busy || !view?.position || view.notOwned, onclick: () => view && this.decreaseDialog(view) }, 'Verringern'),
        action('Abholen', 'Gebühren und Rewards abholen', (progress) => positions.collect(slot.id, progress)),
        action('Rebalance', 'Jetzt rebalancen', (progress) => positions.rebalanceNow(slot.id, progress), [
          h('p', {}, `Der Bot zieht alles ab, tauscht ins Verhältnis einer neuen Range (${this.rangeText(slot)}) und zahlt wieder ein.`),
          h('p', { class: 'small muted' }, slot.dex !== 'orca' ? `Bei ${DEX_NAMES[slot.dex]} entsteht dabei eine neue Position${slot.dex === 'raydium' ? ' (neues NFT)' : ''}.` : 'Bei Orca bleibt die Position (dasselbe NFT), nur ihre Range ändert sich.'),
        ]),
        h('button', { type: 'button', class: 'secondary small-button', disabled: busy || !view?.position || view.notOwned, onclick: () => view && this.exitDialog(view) }, 'Auflösen'),
        this.hooks.editGuard && view?.position && !view.notOwned
          ? h(
              'button',
              {
                type: 'button',
                class: 'secondary small-button guard-position',
                'aria-label': this.hooks.guard?.(slot.id) ? 'Positions-Schutz bearbeiten' : 'Positions-Schutz anlegen',
                onclick: () => this.hooks.editGuard!(slot.id),
              },
              'Schutz',
            )
          : null,
      ),
      h(
        'p',
        { class: 'small' },
        h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openPage(poolUrl(slot)) }, `Auf ${DEX_NAMES[slot.dex]}`),
        ' · ',
        h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openUrl(`${SOLSCAN}/token/${slot.mint}`) }, 'Solscan'),
        ' · ',
        h(
          'button',
          {
            type: 'button',
            class: 'link small',
            onclick: () =>
              this.hooks.openDialog('Aus der App entfernen?', [h('p', {}, 'Die Position bleibt auf der Chain, wie sie ist; die App zeigt und verwaltet sie nur nicht mehr.')], 'Entfernen', () => {
                positions.remove(slot.id, true);
                return true;
              }),
          },
          'Entfernen',
        ),
      ),
    );
  }

  private rangeText(slot: SolanaSlot): string {
    return slot.autoRange ? 'automatisch die Breite mit der besten Netto-APR um den Preis' : `${percentLabel(slot.rangePercent)} um den Preis`;
  }

  /** Closes the position: both tokens stay, or one is swapped into the other. */
  private exitDialog(view: SolanaPositionView): void {
    const payout = h(
      'select',
      { 'aria-label': 'Auszahlen als' },
      h('option', { value: '' }, `Beide Token (${view.tokenA.symbol} und ${view.tokenB.symbol})`),
      h('option', { value: view.tokenA.mint }, `Alles in ${view.tokenA.symbol}`),
      h('option', { value: view.tokenB.mint }, `Alles in ${view.tokenB.symbol}`),
    );
    this.hooks.openDialog(
      'Position auflösen',
      [
        h('p', {}, 'Alles abziehen, Gebühren und Rewards abholen und die Position schließen. Die Token und die Miete der Position kommen ins Wallet.'),
        h('label', { class: 'field' }, h('span', {}, 'Auszahlen als'), payout),
        h('p', { class: 'small muted' }, 'Getauscht wird über das beste Angebot von Jupiter, Raydium und Relay; läge es mehr als 5 % unter dem Marktkurs, bleiben beide Token im Wallet.'),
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
        ...slot.history.slice(0, 10).map((entry) =>
          h(
            'li',
            { class: entry.error ? 'warning' : '' },
            h('span', { class: 'muted' }, `${new Date(entry.at).toLocaleDateString('de-DE')} ${time(entry.at)} `),
            entry.text,
            entry.signature ? ' ' : null,
            entry.signature ? h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.openUrl(`${SOLSCAN}/tx/${entry.signature}`) }, 'Tx') : null,
          ),
        ),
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
      placeholder: 'Adresse der Position oder ihres NFTs',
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
        const found = await positions.discover();
        const added: string[] = [];
        for (const entry of found) {
          try {
            added.push(positions.label(await positions.add(entry)));
          } catch (error) {
            this.hooks.toast(this.hooks.errorText(error), true);
          }
        }
        this.hooks.toast(added.length ? `Gefunden und hinzugefügt (Nur beobachten): ${added.join(', ')}.` : 'Keine weitere Position von Orca, Raydium oder Meteora in der Wallet.');
      } catch (error) {
        this.hooks.toast(this.hooks.errorText(error), true);
      } finally {
        this.searching = false;
      }
    };
    return h(
      'section',
      { class: 'card solana-add' },
      h('p', { class: 'small muted' }, 'Positionen auf Orca (Whirlpools), Raydium (CLMM) und Meteora (DLMM). Neue legst du im Reiter Pools → ETF an („Pools auf Solana“) oder hier über die Adresse einer bestehenden.'),
      h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'secondary', onclick: () => void add() }, 'Hinzufügen')),
      h('button', { type: 'button', class: 'link search-solana-positions', onclick: () => void search() }, 'Positionen der Solana-Wallet suchen'),
    );
  }

  // ---------------------------------------------------------------- opening a position

  /** Pools of a token on Raydium and Orca, each with "Anlegen". */
  poolsDialog(mint: string, symbol: string): void {
    if (!this.hooks.hasWallet()) {
      this.hooks.setupWallet();
      return;
    }
    const list = h('div', { class: 'solana-pools' }, h('p', { class: 'small muted' }, 'Lese Pools von Raydium und Orca …'));
    this.hooks.openDialog(`${symbol}: Pools auf Solana`, [list], 'Schließen', () => true);
    this.hooks.positions
      .poolsFor(mint)
      .then((pools) => {
        list.replaceChildren(
          ...(pools.length
            ? pools.slice(0, 12).map((pool) => this.poolRow(pool))
            : [h('p', { class: 'small muted' }, 'Kein Pool mit mindestens 1.000 $ Liquidität bei Raydium oder Orca.')]),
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
    expectedApr?: (percent: number) => string | undefined;
  }): void {
    if (!this.hooks.hasWallet()) {
      this.hooks.setupWallet();
      return;
    }
    const list = h('div', { class: 'solana-pools' }, h('p', { class: 'small muted' }, `Lese die Pools von ${DEX_NAMES[pair.dex]} …`));
    this.hooks.openDialog(`${pair.label} auf ${DEX_NAMES[pair.dex]}`, [list], 'Schließen', () => true);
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
                ...pools.slice(0, 8).map((pool) => this.poolRow(pool, pool.wanted ? { expectedApr: pair.expectedApr, countedUsd: pair.countedUsd } : undefined)),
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
    return h(
      'div',
      { class: chosen ? 'solana-pool chosen' : 'solana-pool' },
      h(
        'div',
        {},
        h('strong', {}, `${pool.symbolA}/${pool.symbolB}`),
        h('span', { class: 'small muted' }, ` · ${DEX_NAMES[pool.dex]} · ${(pool.feeRate / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 3 })} %`),
        h('p', { class: 'small' }, pool.unpriced ? 'TVL unbekannt (kein Preis für die Token)' : `TVL ${money(pool.tvlUsd)}`, pool.apr !== undefined ? ` · APR 24 h ${pool.apr.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` : ''),
        emptied ? h('p', { class: 'small warning' }, `⚠ ${emptied}`) : null,
      ),
      h('button', { type: 'button', class: 'primary small-button', 'aria-label': `In ${pool.symbolA}/${pool.symbolB} (${DEX_NAMES[pool.dex]}) anlegen`, onclick: () => this.createDialog(pool, chosen) }, 'Anlegen'),
    );
  }

  /** More into the position, with token A, B or both (the bot swaps into the ratio of its range first). */
  increaseDialog(view: SolanaPositionView): void {
    const holdingOf = (mint: string) => this.hooks.holdings().find((holding) => holding.mint === (mint === WSOL_MINT ? NATIVE_SOL : mint) && holding.amount > 0n);
    const sides = [
      { side: 'A' as const, token: view.tokenA, holding: holdingOf(view.tokenA.mint) },
      { side: 'B' as const, token: view.tokenB, holding: holdingOf(view.tokenB.mint) },
    ];
    if (!sides.some((entry) => entry.holding)) {
      this.hooks.toast(`Die Solana-Wallet hat weder ${view.tokenA.symbol} noch ${view.tokenB.symbol}. Erst tauschen (Reiter Swap → Solana).`, true);
      return;
    }
    const fields = sides.map((entry) => {
      const input = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': `Betrag ${entry.token.symbol}`, autocomplete: 'off', disabled: !entry.holding });
      const max = entry.holding
        ? h('button', { type: 'button', class: 'link small', onclick: () => void (input.value = String(entry.holding!.uiAmount).replace('.', ',')) }, `Max ${amountText(entry.holding.uiAmount)}`)
        : h('span', { class: 'small muted' }, 'nicht im Wallet');
      return { entry, input, row: h('label', { class: 'field' }, h('span', {}, entry.token.symbol), input, max) };
    });
    const message = h('p', { class: 'error', role: 'alert' });
    this.hooks.openDialog(
      `${view.tokenA.symbol}/${view.tokenB.symbol} erhöhen`,
      [
        ...fields.map((field) => field.row),
        h('p', { class: 'small muted' }, 'Einer der beiden Token genügt: Der Bot tauscht den passenden Teil ins Verhältnis der Range und zahlt in dieselbe Position ein. Was nicht hineinpasst, bleibt im Wallet.'),
        view.inRange ? null : h('p', { class: 'small warning' }, 'Der Preis liegt außerhalb der Range: Die Position nimmt gerade nur einen der beiden Token.'),
        message,
      ],
      'Erhöhen',
      () => {
        const amounts = { A: 0n, B: 0n };
        try {
          for (const { entry, input } of fields) {
            if (!entry.holding || !input.value.trim()) continue;
            const raw = rawAmount(input.value, entry.holding);
            if (raw > entry.holding.amount) throw new Error(`So viel ${entry.token.symbol} hat die Wallet nicht.`);
            amounts[entry.side] = raw;
          }
          if (amounts.A <= 0n && amounts.B <= 0n) throw new Error('Bitte einen Betrag eintragen.');
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
        void this.hooks.runTrade('Solana-Position erhöhen', async (progress) => {
          await this.hooks.positions.increase(view.slot.id, amounts.A, amounts.B, progress);
          this.hooks.toast(`Position erhöht: ${this.hooks.positions.label(view.slot)}.`);
          this.hooks.reloadBalances();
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

  createDialog(pool: SolanaPoolOffer, card?: PoolCard): void {
    const holdingOf = (mint: string) => this.hooks.holdings().find((holding) => holding.mint === (mint === WSOL_MINT ? NATIVE_SOL : mint) && holding.amount > 0n);
    const sides = [
      { side: 'A' as const, mint: pool.mintA, symbol: pool.symbolA, holding: holdingOf(pool.mintA) },
      { side: 'B' as const, mint: pool.mintB, symbol: pool.symbolB, holding: holdingOf(pool.mintB) },
    ].filter((entry) => entry.holding);
    if (!sides.length) {
      this.hooks.toast(`Die Solana-Wallet hat weder ${pool.symbolA} noch ${pool.symbolB}. Erst tauschen (Reiter Swap → Solana).`, true);
      return;
    }
    const token = h('select', { 'aria-label': 'Einzahlen mit' }, ...sides.map((entry, i) => h('option', { value: String(i) }, `${entry.symbol} (${amountText(entry.holding!.uiAmount)})`)));
    const value = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'Betrag', autocomplete: 'off' });
    let rangePercent = DEFAULT_RANGE_PERCENT;
    let autoRange = false;
    // from the pool finder: what the range would earn (its APR by range, src/app/range-reader.ts)
    const expected = h('p', { class: 'small create-apr' });
    const showExpected = () => {
      if (!autoRange) {
        expected.textContent = card?.expectedApr?.(rangePercent) ?? '';
        return;
      }
      expected.textContent = 'Rechnet die Netto-APR je Breite …';
      const unknown = `Gebühren oder Schwankung des Pools sind gerade nicht bekannt; dann nimmt der Bot ${percentLabel(DEFAULT_RANGE_PERCENT)}.`;
      this.hooks.positions
        .rangesOf(pool.dex, pool.address)
        .then((table) => table?.best)
        .catch(() => undefined)
        .then((best) => {
          if (autoRange) expected.textContent = best ? `Jetzt wäre es ${percentLabel(best.percent)} (netto ${netText(best.net)} im Jahr nach den Kosten der Rebalances). Der Bot rechnet bei jedem Rebalance neu.` : unknown;
        });
    };
    showExpected();
    const chips = h(
      'div',
      { class: 'segmented solana-range-chips', role: 'group', 'aria-label': 'Range' },
      ...RANGES.map((percent) =>
        h(
          'button',
          {
            type: 'button',
            class: percent === rangePercent ? 'active' : '',
            onclick: (event: Event) => {
              rangePercent = percent;
              autoRange = false;
              for (const button of chips.querySelectorAll('button')) button.classList.toggle('active', button === event.currentTarget);
              showExpected();
            },
          },
          `±${percent} %`,
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          onclick: (event: Event) => {
            rangePercent = DEFAULT_RANGE_PERCENT;
            autoRange = true;
            for (const button of chips.querySelectorAll('button')) button.classList.toggle('active', button === event.currentTarget);
            showExpected();
          },
        },
        'Auto',
      ),
    );
    const auto = h('input', { type: 'checkbox', 'aria-label': 'Automatisch rebalancen' });
    const message = h('p', { class: 'error', role: 'alert' });
    // the money goes in right after "Anlegen" (no second look as on the EVM chains): the pool's price is compared with
    // the market's first, and one that is off needs a second tap
    const emptied = emptiedWarning(heldUsd(pool), card?.countedUsd);
    const health = h('div', { class: 'pool-health' }, emptied ? h('p', { class: 'small warning' }, `⚠ ${emptied}`) : null);
    const taken = h('div', { class: 'hook-fee-place' });
    let checking = true;
    let offMarket: string | undefined;
    let warned = false;
    this.hooks.positions
      .marketGap(pool.dex, pool.address)
      .catch(() => undefined)
      .then((gap) => {
        checking = false;
        if (message.textContent === PRICE_CHECK) message.textContent = '';
        if (!isOffMarket(gap, pool.feeRate)) return;
        offMarket = offMarketWarning(gap!);
        health.appendChild(h('p', { class: 'small warning' }, `⚠ ${offMarket}`));
      });
    this.hooks.positions
      .transferFees(pool.mintA, pool.mintB)
      .catch(() => [])
      .then((fees) => taken.replaceChildren(...fees.map(({ mint, bps }) => transferFeeBox({ symbol: mint === pool.mintA ? pool.symbolA : pool.symbolB, bps }))));
    this.hooks.openDialog(
      `${pool.symbolA}/${pool.symbolB} auf ${DEX_NAMES[pool.dex]} anlegen`,
      [
        taken,
        health,
        h('label', { class: 'field' }, h('span', {}, 'Einzahlen mit'), token),
        h('label', { class: 'field' }, h('span', {}, 'Betrag'), value),
        h('p', { class: 'small muted' }, 'Der Bot tauscht den passenden Teil in den anderen Token (über Jupiter, Raydium oder Relay) und legt die Position an.'),
        h('div', { class: 'field' }, h('span', {}, 'Range um den Preis'), chips),
        expected,
        switchRow('Automatisch rebalancen', auto, 'und Erträge wieder einzahlen'),
        h('p', { class: 'small muted' }, pool.dex === 'meteora' ? 'Kosten: Gebühren und die Miete des Positionskontos (etwa 0,02 SOL, kommt beim Auflösen zurück); fehlt im Pool ein Bin-Array für die Range, kostet es einmalig etwa 0,026 SOL (kommt nicht zurück). Eine Meteora-Position umfasst höchstens 69 Bins; eine breitere Range kürzt der Bot darauf.' : `Kosten: Gebühren und die Miete der Position (etwa 0,01 SOL, kommt beim Auflösen zurück)${pool.dex === 'raydium' ? '; fehlt im Pool ein Tick-Array für die Range, kostet es einmalig etwa 0,027 SOL (kommt nicht zurück)' : '; fehlt im Pool ein Tick-Array für die Range, kostet es einmalig etwas Miete (kommt nicht zurück)'}.`),
        message,
      ],
      'Anlegen',
      () => {
        const entry = sides[Number(token.value)]!;
        let raw: bigint;
        try {
          raw = rawAmount(value.value, entry.holding!);
          if (raw > entry.holding!.amount) throw new Error('So viel hat die Wallet nicht.');
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
        if (checking) {
          message.textContent = PRICE_CHECK;
          return false;
        }
        if (offMarket && !warned) {
          warned = true;
          message.textContent = 'Der Preis dieses Pools liegt neben dem Markt (siehe oben). Willst du trotzdem anlegen, tippe noch einmal auf „Anlegen“.';
          return false;
        }
        void this.hooks.runTrade('Solana-Position anlegen', async (progress) => {
          const slot = await this.hooks.positions.create(
            {
              dex: pool.dex,
              pool: pool.address,
              amountA: entry.side === 'A' ? raw : 0n,
              amountB: entry.side === 'B' ? raw : 0n,
              rangePercent,
              ...(autoRange ? { autoRange } : {}),
              mode: auto.checked ? 'automatisch' : 'beobachten',
            },
            progress,
          );
          this.hooks.toast(`Position angelegt: ${this.hooks.positions.label(slot)}.`);
          this.hooks.reloadBalances();
        });
        return true;
      },
    );
  }

  /** Short line for the address of a position (tests, logs). */
  static short(address: string): string {
    return shortAddress(address);
  }
}

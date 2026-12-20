// Solana positions on the page: a section in the tab "Positionen" (cards with value, range, earnings and the
// buttons; adding by address or by searching the wallet) and the dialogs to open a position in a pool of Orca or
// Raydium (from the ETF tab: "Pools auf Solana").
import { formatUnits } from 'ethers';
import { NATIVE_SOL, WSOL_MINT } from '../solana/programs.ts';
import { type Child, amount as amountText, h, money, shortAddress, time } from './dom.ts';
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
} from './solana-positions.ts';
import { type SolanaHolding, rawAmount } from './solana-wallet.ts';

const SOLSCAN = 'https://solscan.io';
const RANGES = [1, 2, 5, 10, 20];
const COMPOUND_HOURS = [0, 12, 24, 72];
const STEP_TEXT: Record<string, string> = { withdraw: 'Abziehen', reward: 'Rewards tauschen', swap: 'Tauschen ins Verhältnis', deposit: 'Einzahlen' };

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
  errorText(error: unknown): string;
}

/** An amount as wallets show it: `multiplier` is the factor of a scaled Token-2022 mint (xStocks), else 1. */
function units(value: bigint, decimals: number, multiplier = 1): string {
  return amountText(Number(formatUnits(value, decimals)) * multiplier);
}

function priceText(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  return value.toLocaleString('de-DE', { maximumSignificantDigits: value >= 1 ? 6 : 4 });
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

function poolUrl(slot: Pick<SolanaSlot, 'dex' | 'pool'>): string {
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
    const lines: Child[] = [];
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
      if (view.notOwned) lines.push(h('p', { class: 'small warning' }, 'Das NFT der Position liegt nicht mehr in dieser Wallet; die App kann sie nur noch anzeigen.'));
    } else if (view && slot.mint && !job) {
      lines.push(h('p', { class: 'small warning' }, 'Die Position gibt es nicht mehr (geschlossen).'));
    } else if (!view && !error && slot.mint) {
      lines.push(h('p', { class: 'small muted' }, 'Wird gelesen …'));
    }
    if (error) lines.push(h('p', { class: 'small warning' }, `Nicht lesbar: ${error}`));
    if (job) {
      const kind = job.kind === 'create' ? 'Anlegen' : job.kind === 'increase' ? 'Erhöhen' : job.kind === 'compound' ? 'Compound' : 'Rebalance';
      lines.push(
        h(
          'p',
          { class: 'small solana-job' },
          `${kind} läuft · Schritt: ${STEP_TEXT[job.step] ?? job.step}`,
          slot.retryAt && slot.lastError ? ` · Fehler: ${slot.lastError} Neuer Versuch um ${time(slot.retryAt)}.` : '',
          ' ',
          h('button', { type: 'button', class: 'link small', onclick: () => void positions.cancelJob(slot.id) }, 'Abbrechen'),
        ),
      );
    } else if (slot.mode === 'automatisch' && slot.outSince !== undefined) {
      lines.push(h('p', { class: 'small muted' }, `Außerhalb seit ${time(slot.outSince)}; nach 10 Minuten rebalanced der Bot.`));
    }
    return h(
      'section',
      { class: 'card position solana-position', 'data-key': slot.id },
      head,
      ...lines,
      slot.mint ? this.controls(slot, view) : null,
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
                  h('p', {}, `Liegt der Preis 10 Minuten außerhalb der Range, zieht der Bot alles ab, tauscht ins Verhältnis einer neuen Range (±${slot.rangePercent} % um den Preis) und zahlt wieder ein. Alle ${slot.compoundHours || 24} Stunden zahlt er die Erträge wieder ein (ab 1 $).`),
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
      { 'aria-label': 'Range beim Rebalance', onchange: (event: Event) => positions.update(slot.id, { rangePercent: Number((event.target as HTMLSelectElement).value) }) },
      ...[...new Set([...RANGES, slot.rangePercent])].sort((a, b) => a - b).map((value) => h('option', { value: String(value), selected: value === slot.rangePercent }, `±${String(value).replace('.', ',')} %`)),
    );
    const compound = h(
      'select',
      { 'aria-label': 'Compound', onchange: (event: Event) => positions.update(slot.id, { compoundHours: Number((event.target as HTMLSelectElement).value) }) },
      ...[...new Set([...COMPOUND_HOURS, slot.compoundHours])].sort((a, b) => a - b).map((value) => h('option', { value: String(value), selected: value === slot.compoundHours }, value ? `alle ${value} h` : 'aus')),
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
      h('div', { class: 'row small' }, h('label', { class: 'field inline' }, h('span', {}, 'Range'), range), h('label', { class: 'field inline' }, h('span', {}, 'Compound'), compound)),
      h(
        'div',
        { class: 'position-ops' },
        h('button', { type: 'button', class: 'secondary small-button', disabled: busy || !view?.position || view.notOwned, onclick: () => view && this.increaseDialog(view) }, 'Erhöhen'),
        h('button', { type: 'button', class: 'secondary small-button', disabled: busy || !view?.position || view.notOwned, onclick: () => view && this.decreaseDialog(view) }, 'Verringern'),
        action('Abholen', 'Gebühren und Rewards abholen', (progress) => positions.collect(slot.id, progress)),
        action('Rebalance', 'Jetzt rebalancen', (progress) => positions.rebalanceNow(slot.id, progress), [
          h('p', {}, `Der Bot zieht alles ab, tauscht ins Verhältnis einer neuen Range (±${slot.rangePercent} % um den Preis) und zahlt wieder ein.`),
          h('p', { class: 'small muted' }, slot.dex === 'raydium' ? 'Bei Raydium entsteht dabei eine neue Position (neues NFT).' : 'Bei Orca bleibt die Position (dasselbe NFT), nur ihre Range ändert sich.'),
        ]),
        action('Auflösen', 'Position auflösen', (progress) => positions.exit(slot.id, progress), [
          h('p', {}, 'Alles abziehen, Gebühren und Rewards abholen und die Position schließen. Die Token und die Miete der Position kommen ins Wallet.'),
        ]),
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
    tvlUsd?: number;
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
      .poolsForPair(pair.mintA, pair.mintB, pair.dex, { feeRate: pair.feeRate, tvlUsd: pair.tvlUsd })
      .then((pools) => {
        list.replaceChildren(
          ...(pools.length
            ? [
                h('p', { class: 'small muted' }, 'Der erste ist der Pool aus dem Pool-Finder; die anderen haben eine andere Gebühr.'),
                ...pools.slice(0, 8).map((pool, index) => this.poolRow(pool, index === 0, index === 0 ? pair.expectedApr : undefined)),
              ]
            : [h('p', { class: 'small muted' }, `Kein Pool des Paars mit mindestens 1.000 $ Liquidität bei ${DEX_NAMES[pair.dex]}.`)]),
        );
      })
      .catch((error: unknown) => {
        list.replaceChildren(h('p', { class: 'error' }, this.hooks.errorText(error)));
      });
  }

  private poolRow(pool: SolanaPoolOffer, chosen = false, expectedApr?: (percent: number) => string | undefined): HTMLElement {
    return h(
      'div',
      { class: chosen ? 'solana-pool chosen' : 'solana-pool' },
      h(
        'div',
        {},
        h('strong', {}, `${pool.symbolA}/${pool.symbolB}`),
        h('span', { class: 'small muted' }, ` · ${DEX_NAMES[pool.dex]} · ${(pool.feeRate / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 3 })} %`),
        h('p', { class: 'small' }, `TVL ${money(pool.tvlUsd)}`, pool.apr !== undefined ? ` · APR 24 h ${pool.apr.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` : ''),
      ),
      h('button', { type: 'button', class: 'primary small-button', 'aria-label': `In ${pool.symbolA}/${pool.symbolB} (${DEX_NAMES[pool.dex]}) anlegen`, onclick: () => this.createDialog(pool, expectedApr) }, 'Anlegen'),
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

  createDialog(pool: SolanaPoolOffer, expectedApr?: (percent: number) => string | undefined): void {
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
    // from the pool finder: what the range would earn (its APR by range, src/app/range-reader.ts)
    const expected = h('p', { class: 'small create-apr' });
    const showExpected = () => void (expected.textContent = expectedApr?.(rangePercent) ?? '');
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
              for (const button of chips.querySelectorAll('button')) button.classList.toggle('active', button === event.currentTarget);
              showExpected();
            },
          },
          `±${percent} %`,
        ),
      ),
    );
    const auto = h('input', { type: 'checkbox', 'aria-label': 'Automatisch rebalancen' });
    const message = h('p', { class: 'error', role: 'alert' });
    this.hooks.openDialog(
      `${pool.symbolA}/${pool.symbolB} auf ${DEX_NAMES[pool.dex]} anlegen`,
      [
        h('label', { class: 'field' }, h('span', {}, 'Einzahlen mit'), token),
        h('label', { class: 'field' }, h('span', {}, 'Betrag'), value),
        h('p', { class: 'small muted' }, 'Der Bot tauscht den passenden Teil in den anderen Token (über Jupiter, Raydium oder Relay) und legt die Position an.'),
        h('div', { class: 'field' }, h('span', {}, 'Range um den Preis'), chips),
        expected,
        h('label', { class: 'switch-row' }, auto, h('span', {}, 'Automatisch rebalancen und Erträge einzahlen')),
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
        void this.hooks.runTrade('Solana-Position anlegen', async (progress) => {
          const slot = await this.hooks.positions.create(
            {
              dex: pool.dex,
              pool: pool.address,
              amountA: entry.side === 'A' ? raw : 0n,
              amountB: entry.side === 'B' ? raw : 0n,
              rangePercent,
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

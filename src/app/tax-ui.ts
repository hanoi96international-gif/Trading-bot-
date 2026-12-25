// "Steuer-Übersicht" in the tab Verlauf: the year of the ledger in euros (src/tax.ts), with what the app cannot know
// asked for instead of guessed, and a table for the tax adviser. And the euro's price, kept with every transaction.
import { FREE_INCOME_EUR, FREE_SALES_EUR, type KnownCost, type TaxReport, taxCsv, taxReport, taxYears } from '../tax.ts';
import { type Child, dateTime, exactInput, h, num, parseNumber } from './dom.ts';
import { amountHint } from '../numbers.ts';
import { icon } from './icons.ts';
import type { Ledger } from './ledger.ts';
import type { KeyValueStorage } from './platform.ts';

/** Circle's euro (EURC) on Base: its pools tell what a euro costs. */
export const EURO_CHAIN = '8453';
export const EURC = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';
/** The same on Solana, priced by Jupiter: the second source. */
export const EURC_SOLANA = 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr';
const RATE_KEY = 'euroKurs';
const RATE_MAX_AGE_MS = 6 * 60 * 60_000;
export const TAX_KEY = 'steuer';
/** Without an answer the euro's price is asked for again after this. */
const ASK_AGAIN_MS = 30_000;

/** Dollars per euro, read at most every six hours; the last one known while nobody answers. */
export class EuroRate {
  constructor(
    private readonly storage: KeyValueStorage,
    /** Asked one after the other until one names a price that can be true. */
    private readonly sources: readonly (() => Promise<number | undefined>)[],
    private readonly clock: () => number = Date.now,
  ) {}

  /** The last one read. */
  get last(): { at: number; usd: number } | undefined {
    try {
      const kept = JSON.parse(this.storage.get(RATE_KEY) ?? 'null') as { at?: unknown; usd?: unknown } | null;
      return kept && typeof kept.at === 'number' && plausible(kept.usd) ? { at: kept.at, usd: kept.usd } : undefined;
    } catch {
      return undefined;
    }
  }

  async now(): Promise<number | undefined> {
    const { last } = this;
    if (last && this.clock() - last.at < RATE_MAX_AGE_MS) return last.usd;
    for (const source of this.sources) {
      const usd = await source().catch(() => undefined);
      if (!plausible(usd)) continue;
      this.storage.set(RATE_KEY, JSON.stringify({ at: this.clock(), usd }));
      return usd;
    }
    return last?.usd;
  }
}

/** A euro was never worth less than 0.8 or more than 1.6 dollars. */
const plausible = (usd: unknown): usd is number => typeof usd === 'number' && usd > 0.8 && usd < 1.6;

export interface TaxHooks {
  storage: KeyValueStorage;
  ledger: Pick<Ledger, 'entries' | 'months'>;
  euro: EuroRate;
  saveFile?(name: string, type: string, text: string): Promise<boolean>;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  toast(text: string, error?: boolean): void;
  errorText(error: unknown): string;
  changed(): void;
}

interface TaxSettings {
  /** Dollars per euro of a year, for transactions without a rate of their own. */
  rates: Record<string, number>;
  known: Record<string, KnownCost>;
}

export const euros = (value: number): string => `${value < 0 && Math.round(value * 100) !== 0 ? '−' : ''}${Math.abs(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`;

export class TaxView {
  private year?: number;
  private askedAt = -Infinity;
  private failed = false;

  constructor(private readonly hooks: TaxHooks) {}

  private get settings(): TaxSettings {
    try {
      const kept = JSON.parse(this.hooks.storage.get(TAX_KEY) ?? '{}') as Partial<TaxSettings>;
      return { rates: kept.rates ?? {}, known: kept.known ?? {} };
    } catch {
      return { rates: {}, known: {} };
    }
  }

  private save(settings: TaxSettings): void {
    this.hooks.storage.set(TAX_KEY, JSON.stringify(settings));
    this.hooks.changed();
  }

  /** The rate for old transactions of a year: the user's, else the last one read. */
  private rateOf(year: number): number | undefined {
    return this.settings.rates[year] ?? this.hooks.euro.last?.usd;
  }

  card(): HTMLElement | null {
    if (!this.hooks.ledger.months().length) return null;
    const entries = this.hooks.ledger.entries(0, Date.now());
    const years = taxYears(entries);
    if (!years.length) return null;
    const year = this.year !== undefined && years.includes(this.year) ? this.year : years[0]!;
    const rate = this.rateOf(year);
    if (rate === undefined && Date.now() - this.askedAt > ASK_AGAIN_MS) {
      this.askedAt = Date.now();
      void this.hooks.euro.now().then((usd) => {
        this.failed = usd === undefined;
        this.hooks.changed();
      });
    }
    const select = h('select', { 'aria-label': 'Jahr der Steuer-Übersicht' }, ...years.map((entry) => h('option', { value: String(entry), selected: entry === year }, String(entry))));
    select.addEventListener('change', () => {
      this.year = Number(select.value);
      this.hooks.changed();
    });
    const head = [h('h2', {}, 'Steuer-Übersicht'), h('label', { class: 'field inline' }, h('span', {}, 'Jahr'), select)];
    if (rate === undefined) {
      return h(
        'section',
        { class: 'card tax-card' },
        ...head,
        h('p', { class: 'small muted' }, this.failed ? 'Den Euro-Kurs nennt gerade niemand. Die App versucht es weiter, oder du trägst ihn selbst ein.' : 'Der Euro-Kurs wird gelesen …'),
        h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.rateDialog(year) }, 'Kurs selbst eintragen'),
      );
    }
    const report = taxReport(entries, year, { usdPerEur: rate, known: this.settings.known });
    const stat = (label: string, value: string, note: string, tone = '') =>
      h('div', { class: `tax-stat ${tone}`.trim() }, h('span', { class: 'small muted' }, label), h('strong', {}, value), h('span', { class: 'small muted' }, note));
    const tone = (value: number) => (value > 0.004 ? 'good' : value < -0.004 ? 'bad' : '');
    const incomeOver = report.incomeEur > FREE_INCOME_EUR;
    const salesOver = report.shortGain >= FREE_SALES_EUR;
    return h(
      'section',
      { class: 'card tax-card' },
      ...head,
      h(
        'div',
        { class: 'tax-stats' },
        stat('Gewinn, bis 1 Jahr gehalten', euros(report.shortGain), `davon Positionen ${euros(report.positionGain)}`, tone(report.shortGain)),
        stat('Gewinn, über 1 Jahr gehalten', euros(report.longGain), 'in Deutschland steuerfrei', tone(report.longGain)),
        stat('Erträge', euros(report.incomeEur), 'Gebühren, Rewards, Zinsen', tone(report.incomeEur)),
        stat(
          'Netzwerkgebühren',
          // none of them with a price: not known, instead of nothing
          report.feesUnpriced && !report.feesEur ? '–' : euros(report.feesEur),
          `${num(report.count, 0)} Transaktionen${report.feesUnpriced ? `, ${num(report.feesUnpriced, 0)} ohne Kurs des Gas-Coins` : ''}`,
        ),
      ),
      h(
        'p',
        { class: 'small tax-limits' },
        `Freigrenzen in Deutschland: Gewinne aus Verkäufen unter ${num(FREE_SALES_EUR, 0)} € im Jahr (${salesOver ? 'überschritten' : 'nicht erreicht'}), Erträge bis ${num(FREE_INCOME_EUR, 0)} € (${incomeOver ? 'überschritten' : 'nicht überschritten'}). Sie gelten für alles zusammen, auch außerhalb der App.`,
      ),
      this.openPoints(report, year, rate),
      this.explained(),
      h('p', { class: 'small tax-disclaimer' }, icon('info'), 'Eine Rechenhilfe, keine Steuerberatung. Wie Positionen in Pools besteuert werden, ist nicht abschließend geklärt: Zeig die Tabelle deinem Steuerberater.'),
      this.hooks.saveFile
        ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => this.export(report) }, 'Steuer-Tabelle speichern'))
        : null,
    );
  }

  private export(report: TaxReport): void {
    void this.hooks
      .saveFile!(`Conan-Money-Steuer-${report.year}.csv`, 'text/csv', taxCsv(report))
      .then((saved) => this.hooks.toast(saved ? `Gespeichert: ${report.sales.length} Verkäufe und ${report.income.length} Erträge.` : 'Keine Datei gespeichert.', !saved))
      .catch((error: unknown) => this.hooks.toast(this.hooks.errorText(error), true));
  }

  /** What the numbers leave open: tokens whose buying is not known, unsorted transactions, money in positions. */
  private openPoints(report: TaxReport, year: number, rate: number): HTMLElement | null {
    const { known } = this.settings;
    const lines: Child[] = [];
    for (const line of report.unknown) {
      const position = line.asset.startsWith('Position ');
      lines.push(
        h(
          'div',
          { class: 'tax-unknown' },
          h(
            'span',
            { class: 'small' },
            position
              ? `${line.asset}: ${euros(line.proceeds)} kamen zurück. Zählt nicht als Gewinn.`
              : `${num(line.amount, 6)} ${line.asset} für ${euros(line.proceeds)} verkauft, der Kauf ist nicht bekannt. Zählt noch nicht mit.`,
          ),
          position ? null : h('button', { type: 'button', class: 'secondary small-button', 'aria-label': `Kaufkurs von ${line.asset} eintragen`, onclick: () => this.costDialog(line.asset) }, 'Kaufkurs eintragen'),
        ),
      );
    }
    for (const [asset, cost] of Object.entries(known)) {
      lines.push(
        h(
          'div',
          { class: 'tax-unknown' },
          h('span', { class: 'small muted' }, `${asset}: von dir eingetragen, ${euros(cost.price)} je Stück${cost.long ? ', vor über einem Jahr gekauft' : ''}.`),
          h('button', { type: 'button', class: 'link', 'aria-label': `Kaufkurs von ${asset} ändern`, onclick: () => this.costDialog(asset) }, 'Ändern'),
        ),
      );
    }
    if (report.unclear.length) {
      lines.push(
        h(
          'details',
          { class: 'tax-unclear' },
          h('summary', {}, `${report.unclear.length} ${report.unclear.length === 1 ? 'Vorgang' : 'Vorgänge'} bitte selbst prüfen`),
          ...report.unclear.slice(0, 40).map((entry) => h('p', { class: 'small muted' }, `${dateTime(entry.at)} · ${entry.kind}${entry.title ? `: ${entry.title}` : ''}`)),
        ),
      );
    }
    if (report.inPositionsEur > 0.5) lines.push(h('p', { class: 'small' }, `${euros(report.inPositionsEur)} ${year === new Date().getFullYear() ? 'stecken' : `steckten Ende ${year}`} noch in Positionen (eingezahlt und nicht zurückgekommen). Ein Verlust zählt erst beim Auflösen.`));
    if (report.sentEur > 0.5) lines.push(h('p', { class: 'small muted' }, `${euros(report.sentEur)} weggeschickt: kein Verkauf, wenn es dein eigenes Wallet war.`));
    if (report.bridges) lines.push(h('p', { class: 'small muted' }, `${report.bridges}-mal über eine Bridge: zählt nicht als Verkauf. War es auf der anderen Seite ein anderer Token, prüfe das selbst.`));
    if (report.withoutRate) {
      lines.push(
        h(
          'div',
          { class: 'tax-unknown' },
          h('span', { class: 'small' }, `${num(report.withoutRate, 0)} ${report.withoutRate === 1 ? 'Vorgang' : 'Vorgänge'} ohne eigenen Euro-Kurs: gerechnet mit 1 € = ${num(rate, 4)} $.`),
          h('button', { type: 'button', class: 'link', 'aria-label': `Euro-Kurs für ${year} ändern`, onclick: () => this.rateDialog(year, rate) }, 'Ändern'),
        ),
      );
    }
    return lines.length ? h('div', { class: 'tax-open' }, h('strong', {}, 'Offen und zu beachten'), ...lines) : null;
  }

  private explained(): HTMLElement {
    return h(
      'details',
      { class: 'tax-how' },
      h('summary', {}, 'So wird gerechnet'),
      h('p', { class: 'small muted' }, 'Zuerst gekauft gilt als zuerst verkauft (FIFO), für jeden Token über alle Chains zusammen; ETH und WETH sind derselbe. Jeder Tausch ist ein Verkauf, auch der bei einem Rebalance.'),
      h('p', { class: 'small muted' }, 'Positionen vorsichtig: Einzahlen verkauft beide Token zum Kurs dieses Moments, Entnehmen kauft sie neu. Was über das Eingezahlte hinaus zurückkommt, ist Gewinn.'),
      h('p', { class: 'small muted' }, 'Erträge zählen mit ihrem Wert am Tag, an dem sie kamen, und haben ab dann diesen Kaufpreis. Dollar-Token ohne bekannten Kauf haben einen Dollar gekostet. Netzwerkgebühren stehen für sich und sind nirgends abgezogen.'),
      h('p', { class: 'small muted' }, 'Aufgezeichnet wird seit Version 1.64.0. Nicht dabei: Trades auf Hyperliquid, Käufe an Börsen, Einzahlungen von außen.'),
    );
  }

  private costDialog(asset: string): void {
    const settings = this.settings;
    const known = settings.known[asset];
    const price = h('input', { type: 'text', inputmode: 'decimal', value: known ? exactInput(known.price) : '', 'aria-label': `Kaufkurs in Euro je ${asset}`, autocomplete: 'off' });
    const long = h('input', { type: 'checkbox', checked: known?.long ?? false, 'aria-label': 'Vor über einem Jahr gekauft' });
    this.hooks.openDialog(
      `Kaufkurs von ${asset}`,
      [
        h('p', { class: 'small' }, `Was hast du im Schnitt für 1 ${asset} bezahlt? Gilt für alles, dessen Kauf die App nicht kennt. Leer lassen: wieder ohne.`),
        h('label', { class: 'field' }, h('span', {}, `Euro je ${asset}`), price),
        h('label', { class: 'switch' }, h('span', { class: 'big' }, 'Vor über einem Jahr gekauft', h('span', { class: 'switch-sub' }, 'Dann sind Gewinne daraus in Deutschland steuerfrei.')), long, h('span', { class: 'slider' })),
      ],
      'Speichern',
      () => {
        const unclear = amountHint(price.value);
        const value = parseNumber(price.value);
        if (unclear) {
          this.hooks.toast(unclear, true);
          return false;
        }
        if (price.value.trim() && !(value > 0)) {
          this.hooks.toast('Bitte einen Kurs über 0 eingeben oder das Feld leeren.', true);
          return false;
        }
        const next = { ...settings.known };
        if (price.value.trim()) next[asset] = { price: value, ...(long.checked ? { long: true } : {}) };
        else delete next[asset];
        this.save({ ...settings, known: next });
        return true;
      },
    );
  }

  private rateDialog(year: number, rate?: number): void {
    const settings = this.settings;
    const input = h('input', { type: 'text', inputmode: 'decimal', value: rate === undefined ? '' : exactInput(rate), 'aria-label': 'Dollar je Euro', autocomplete: 'off' });
    this.hooks.openDialog(
      `Euro-Kurs für ${year}`,
      [
        h('p', { class: 'small' }, 'Für Vorgänge aus der Zeit vor Version 1.69.0. Nimm am besten den Durchschnittskurs des Jahres (die Bundesbank veröffentlicht ihn). Neuere Vorgänge haben ihren eigenen Kurs.'),
        h('label', { class: 'field' }, h('span', {}, '1 € in Dollar'), input),
      ],
      'Speichern',
      () => {
        // (a rate is near one: the dot in "1.085" is no thousand)
        const value = Number(input.value.trim().replace(',', '.'));
        if (!plausible(value)) {
          this.hooks.toast('Bitte einen Kurs zwischen 0,8 und 1,6 eingeben.', true);
          return false;
        }
        this.save({ ...settings, rates: { ...settings.rates, [year]: value } });
        return true;
      },
    );
  }
}

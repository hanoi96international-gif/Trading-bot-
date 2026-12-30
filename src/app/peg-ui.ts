// The stablecoin watch on the page: a red card on the overview when a dollar token loses its dollar, and its own card with
// the prices and the settings in the tab Bots.
import { type PegSettings, PEG_EXIT_CHOICES, PEG_WARN_CHOICES, pegBadge } from '../pegs.ts';
import { type Child, h, num, relative } from './dom.ts';
import { icon } from './icons.ts';
import { type PegPosition, type PegView, type PegWatch, pegUsd } from './peg-watch.ts';
import { switchRow } from './rows.ts';

export interface PegUiHooks {
  watch: PegWatch;
  /** The background switch is on and no emergency stop: an exit can start by itself. */
  mayAct(): boolean;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  toast(text: string, error?: boolean): void;
  /** Closes a position now (asked by the user); why it cannot, or undefined. */
  exit(position: PegPosition, reason: string): string | undefined;
}

const percent = (value: number) => `${num(value, 1)} %`;

export class PegUi {
  constructor(private readonly hooks: PegUiHooks) {}

  /** Red on top of the overview: every dollar token below its dollar, with the way out. */
  alarms(): HTMLElement[] {
    return this.hooks.watch
      .views()
      .filter((view) => view.alarm)
      .map((view) =>
        h(
          'section',
          { class: 'card peg-alarm', role: 'alert' },
          h(
            'div',
            { class: 'peg-alarm-head' },
            h('span', { class: 'peg-alarm-price' }, view.usd !== undefined ? pegUsd(view.usd) : '–'),
            h('div', {}, h('strong', {}, `${view.symbol} ist unter 1 $`), h('span', { class: 'small' }, `auf ${view.chainName}${view.at ? `, gelesen ${relative(view.at)}` : ''}`)),
          ),
          h(
            'p',
            { class: 'small' },
            view.confirmed ? 'Zwei unabhängige Quellen sagen es.' : 'Bisher sagt es nur eine Quelle. Sieh selbst nach, bevor du verkaufst.',
            view.places.length ? ` Du hast ${view.symbol} auch hier: ${view.places.join(', ')}.` : '',
          ),
          ...view.positions.map((position) =>
            h(
              'div',
              { class: 'peg-position' },
              h('span', { class: 'small' }, position.label),
              position.other.doubt
                ? h('span', { class: 'small warning' }, `${position.other.doubt} „Auflösen“ auf der Karte der Position geht auch ohne Tausch.`)
                : h('button', { type: 'button', class: 'small-button', onclick: () => this.exitDialog(view, position) }, `Auflösen in ${position.other.symbol}`),
            ),
          ),
          h('button', { type: 'button', class: 'link small', onclick: () => this.hooks.watch.dismiss(view.key) }, 'Verstanden, erst wieder melden, wenn es schlimmer wird'),
        ),
      );
  }

  private exitDialog(view: PegView, position: PegPosition): void {
    this.hooks.openDialog(
      'Position auflösen?',
      [
        h('p', {}, `${position.label}: Der Bot zieht alles ab, holt Gebühren und Rewards und tauscht ${view.symbol} in ${position.other.symbol}.`),
        h('p', { class: 'small' }, `${view.symbol} kostet gerade ${view.usd !== undefined ? pegUsd(view.usd) : 'unbekannt viel'}. Fällt der Kurs beim Tausch weiter als die erlaubte Slippage, bricht die Chain den Tausch ab und der Bot versucht es neu.`),
        h('p', { class: 'small muted' }, 'Danach verwaltet der Bot die Position nicht mehr. Kommt der Kurs zurück, warst du zu früh draußen: Die Entscheidung liegt bei dir.'),
      ],
      'Auflösen',
      () => {
        const refused = this.hooks.exit(position, `von Hand, ${view.symbol} unter 1 $`);
        this.hooks.toast(refused ?? `${position.label} wird aufgelöst. Den Fortschritt zeigt die Karte der Position.`, refused !== undefined);
        return true;
      },
    );
  }

  /** Its line in the list of bots. */
  line(): { text: string; tone: '' | 'warn' | 'bad' } {
    const { settings } = this.hooks.watch;
    const views = this.hooks.watch.views();
    if (!settings.on) return { text: 'Aus: Du erfährst nicht, wenn ein Dollar-Token fällt', tone: 'warn' };
    const low = views.filter((view) => view.low !== undefined);
    if (low.length) return { text: `${low.map((view) => `${view.symbol} ${view.usd !== undefined ? pegUsd(view.usd) : ''}`.trim()).join(', ')}: unter 1 $`, tone: 'bad' };
    const unknown = views.filter((view) => view.usd === undefined || view.stale);
    if (unknown.length) return { text: `Kein Kurs für ${[...new Set(unknown.map((view) => view.symbol))].join(', ')}, gerade ungeschützt`, tone: 'warn' };
    if (!views.length) return { text: 'Wartet auf den ersten Dollar-Token', tone: '' };
    return { text: views.length === 1 ? `${views[0]!.symbol} steht bei 1 $` : `Alle ${views.length} Dollar-Token stehen bei 1 $`, tone: '' };
  }

  /** The card on its page: always there, it needs no setup. */
  card(): HTMLElement {
    const { watch } = this.hooks;
    const { settings } = watch;
    const views = watch.views();
    const low = views.filter((view) => view.low !== undefined);
    const unknown = settings.on ? views.filter((view) => view.usd === undefined || view.stale) : [];
    const single = views.filter((view) => view.single && view.usd !== undefined);
    const badge = pegBadge(settings.on, views);
    return h(
      'section',
      { class: `card peg-card${settings.on && low.length ? ' low' : ''}` },
      h(
        'div',
        { class: 'peg-head' },
        h('span', { class: 'bots-icon', 'aria-hidden': 'true' }, icon('shield')),
        h('div', { class: 'peg-title' }, h('span', { class: 'small muted' }, 'Warnt, wenn ein Dollar-Token vom Dollar abweicht')),
        h('span', { class: `badge ${badge.tone}`.trim() }, badge.text),
      ),
      settings.on && views.length
        ? h(
            'div',
            { class: 'peg-tokens' },
            ...views.map((view) =>
              h(
                'span',
                { class: `peg-token${view.low !== undefined ? ' low' : ''}`, title: `${view.symbol} auf ${view.chainName}` },
                h('strong', {}, view.symbol),
                h('span', { class: 'small muted' }, view.chainName),
                h('span', { class: 'peg-price' }, view.usd !== undefined ? pegUsd(view.usd) : 'kein Kurs'),
                view.stale && view.at !== undefined ? h('span', { class: 'small warning peg-old' }, relative(view.at)) : null,
              ),
            ),
          )
        : null,
      settings.on && !views.length ? h('p', { class: 'small muted' }, 'Sobald eine Position, ein Vault oder die Wallet einen Dollar-Token hat, steht er hier mit seinem Kurs.') : null,
      unknown.length ? h('p', { class: 'small muted' }, `Ohne aktuellen Kurs, also gerade ungeschützt: ${unknown.map((view) => `${view.symbol} (${view.chainName})`).join(', ')}. Der Wächter fragt alle fünf Minuten wieder.`) : null,
      settings.on && single.length
        ? h('p', { class: 'small muted' }, `Nur eine Kursquelle: ${single.map((view) => `${view.symbol} (${view.chainName})`).join(', ')}. Dort warnt er erst nach zehn Minuten und löst nie von selbst auf.`)
        : null,
      h(
        'p',
        { class: 'small' },
        !settings.on
          ? 'Der Wächter ist aus: Du erfährst nicht, wenn ein Dollar-Token fällt.'
          : `Warnt ab ${percent(settings.warnPercent)} unter 1 $. ${
              settings.exitPercent === undefined
                ? 'Verkauft nichts von selbst.'
                : `Löst Positionen ab ${percent(settings.exitPercent)} von selbst auf, wenn zwei Quellen es sagen.${this.hooks.mayAct() ? '' : ' Dafür muss der Bot im Hintergrund an sein.'}`
            }`,
      ),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => this.settingsDialog() }, 'Einstellen'), settings.on ? h('button', { type: 'button', class: 'link', onclick: () => void watch.run(true) }, 'Jetzt prüfen') : null),
    );
  }

  private settingsDialog(): void {
    const { watch } = this.hooks;
    const { settings } = watch;
    const on = h('input', { type: 'checkbox', checked: settings.on, 'aria-label': 'Stablecoin-Wächter' });
    const warn = h('select', { 'aria-label': 'Warnen ab' }, ...PEG_WARN_CHOICES.map((value) => h('option', { value: String(value), selected: value === settings.warnPercent }, `${percent(value)} unter 1 $ (${pegUsd(1 - value / 100)})`)));
    const exit = h(
      'select',
      { 'aria-label': 'Von selbst auflösen ab' },
      h('option', { value: '', selected: settings.exitPercent === undefined }, 'nie, nur warnen'),
      ...PEG_EXIT_CHOICES.map((value) => h('option', { value: String(value), selected: value === settings.exitPercent }, `${percent(value)} unter 1 $ (${pegUsd(1 - value / 100)})`)),
    );
    const message = h('p', { class: 'error' });
    this.hooks.openDialog(
      'Stablecoin-Wächter',
      [
        switchRow('Wächter an', on, 'liest alle 5 Minuten, bei Verdacht jede Minute'),
        h('label', { class: 'field' }, h('span', {}, 'Warnen ab'), warn),
        h('label', { class: 'field' }, h('span', {}, 'Positionen von selbst auflösen ab'), exit),
        h(
          'p',
          { class: 'small' },
          'Beim Auflösen zieht der Bot alles ab und tauscht den fallenden Dollar-Token in den anderen Token der Position. Bei WETH/USDC hast du danach also nur noch WETH, mit dessen Kursrisiko.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Von selbst löst er nur auf, wenn zwei unabhängige Quellen den Kurs zweimal hintereinander bestätigen. Sind beide Token unter 1 $, fragt er dich. Was frei im Wallet oder in Vaults liegt, verkauft er nie, er meldet es nur. Ein Stablecoin kann in Minuten fallen und auch wieder zurückkommen (USDC im März 2023: 0,88 $ und drei Tage später wieder 1 $): Einen sicheren Schutz gibt es nicht.',
        ),
        message,
      ],
      'Speichern',
      () => {
        const next: PegSettings = { on: on.checked, warnPercent: Number(warn.value), ...(exit.value ? { exitPercent: Number(exit.value) } : {}) };
        if (next.exitPercent !== undefined && next.exitPercent < next.warnPercent) {
          message.textContent = 'Auflösen kann er erst ab derselben Grenze wie die Warnung oder später.';
          return false;
        }
        watch.change(next);
        void watch.run(true);
        this.hooks.toast('Gespeichert.');
        return true;
      },
    );
  }
}

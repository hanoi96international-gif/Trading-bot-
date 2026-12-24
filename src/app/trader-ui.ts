// The learning trader's part of its card in the tab "Bots": the road to glory (its level and what the next one
// needs), the budget the user assigns to it (and changes whenever he likes), its book against holding the token,
// the entries that lead and some honest words. The learning is in src/trading/, the trading in bot-runner.ts.
import { type BotState, CYCLE_DRAWDOWN_PERCENT, type TraderBot, candleText, dollarText, priceUsdText, tokenLabel, traderCapital } from '../bots.ts';
import { signed } from '../signed.ts';
import { LEVELS, LIVE_LEVEL, type LearnerState, OWN_TRADES_FOR_LIVE, currentDrawdown, mayTradeLive, progress } from '../trading/learner.ts';
import { summary } from '../trading/stats.ts';
import { variantById, variantName } from '../trading/strategies.ts';
import { type BotRunner, signedPercent } from './bot-runner.ts';
import { type Child, h, num, numInput, parseNumber, relative } from './dom.ts';
import { MISTAKE_NAMES, cycleMeasuredNote, mistakesBox, phaseBox, phaseMap, switchBox, usesCycle } from './cycle-ui.ts';
import { icon } from './icons.ts';
import type { WalletToken } from './wallet-home.ts';

export interface TraderViewHooks {
  runner: BotRunner;
  walletTokens(): WalletToken[];
  folded(key: string, summary: string, ...content: Child[]): HTMLDetailsElement;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean): void;
  closeDialog(): void;
  authenticate(title: string): Promise<boolean>;
  toast(text: string, error?: boolean): void;
  /** Fingerprint or PIN, then the run with its progress shown (an action with real money). */
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
}

const EXIT_NAMES: Record<string, string> = {
  stop: 'Stopp',
  trail: 'Trailing-Stopp',
  target: 'Ziel',
  signal: 'Signal',
  time: 'Zeitlimit',
  reset: 'Neustart',
  market: 'Bitcoin gekippt',
};

/** Everything of the learning trader below the common part of its card. */
export function traderBlock(bot: TraderBot, state: BotState, learner: LearnerState | undefined, hooks: TraderViewHooks): HTMLElement {
  const symbol = tokenLabel(bot, bot.token);
  const cycle = bot.method === 'cycle';
  const parts: Child[] = [
    cycle ? null : switchBox(() => switchToCycle(bot, hooks)),
    roadToGlory(bot, learner),
    cycle ? cycleMeasuredNote() : measuredNote(),
    budgetBox(bot, state, hooks),
  ];
  if (learner?.halted) {
    parts.push(
      h('p', { class: 'alert warn small trader-halted' }, icon('shield'), learner.halted),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => resumeDialog(bot, hooks) }, 'Echtes Geld wieder erlauben'),
      ),
    );
  }
  if (!learner) {
    parts.push(
      h(
        'p',
        { class: 'small muted trader-start' },
        cycle
          ? `Beim ersten Durchlauf lädt der Bot die Tageskerzen von ${symbol}, Bitcoin und zwölf großen Coins und spielt die Vergangenheit durch. Das dauert etwa eine Minute; danach stehen hier Marktphase, Buch und Fehler.`
          : `Beim ersten Durchlauf lädt der Bot die ${candleText(bot.timeframe)} von ${symbol} und spielt die Vergangenheit Kerze für Kerze durch (Rückblick). Danach steht hier, wo er auf dem Weg nach Glory steht.`,
      ),
    );
  } else {
    if (usesCycle(learner)) parts.push(phaseBox(learner.cycle, symbol));
    parts.push(bookBox(bot, state, learner, symbol));
    if (usesCycle(learner)) {
      parts.push(mistakesBox(learner.cycle));
      parts.push(hooks.folded(`trader-map-${bot.id}`, 'Was er über Marktphasen weiß', phaseMap(hooks.runner.cycleKnowledge(), learner.cycle)));
    } else parts.push(championBox(learner));
    const top = learner.summary?.top ?? [];
    if (top.length) parts.push(hooks.folded(`trader-top-${bot.id}`, `Beste Einstiege (${top.length})`, topList(learner)));
    if (learner.trades.length) parts.push(hooks.folded(`trader-trades-${bot.id}`, `Trades im Buch (${learner.bookTrades})`, tradeList(learner)));
  }
  parts.push(hooks.folded(`trader-honest-${bot.id}`, 'Ehrlich gesagt', honestList(cycle)));
  return h('div', { class: 'trader-block' }, ...parts);
}

/** A bot from before learns by the market cycle from now on (its open trade with real money must be sold first). */
function switchToCycle(bot: TraderBot, hooks: TraderViewHooks): void {
  const apply = () => {
    try {
      hooks.runner.update({ ...bot, method: 'cycle', timeframe: '1d', maxDrawdownPercent: Math.max(bot.maxDrawdownPercent, CYCLE_DRAWDOWN_PERCENT) });
      hooks.toast('Umgestellt: Der Bot lernt jetzt nach Marktzyklen und spielt gleich die Vergangenheit durch.');
    } catch (error) {
      hooks.toast((error as Error).message, true);
    }
  };
  if (bot.mode === 'test') return apply();
  void hooks.authenticate('Lern-Trader umstellen').then((ok) => {
    if (ok) apply();
    else hooks.toast('Nicht bestätigt: Der Bot bleibt, wie er ist.', true);
  });
}

/** What the measurement over many coins gave, in plain sight (not only behind "Ehrlich gesagt"). */
function measuredNote(): HTMLElement {
  return h(
    'p',
    { class: 'small muted trader-measured' },
    h('strong', {}, 'Gemessen: '),
    'Im Rückblick über 33 Coins (Tageskerzen, 0,3 % Kosten je Tausch) lag der Lern-Trader im Mittel 17 % im Minus, nur 4 Coins waren im Plus, und keiner erreichte das Level „Trader“ für echtes Geld. Der Portfolio-Trader schnitt klar besser ab.',
  );
}

// ------------------------------------------------------------------ road to glory

function roadToGlory(bot: TraderBot, learner: LearnerState | undefined): HTMLElement {
  const level = learner?.level ?? 0;
  const steps = LEVELS.map((entry, index) =>
    h(
      'li',
      {
        class: `trader-step${index < level ? ' done' : index === level ? ' now' : ''}${index >= LIVE_LEVEL ? ' live' : ''}`,
        'aria-current': index === level ? 'step' : undefined,
        title: entry.text,
      },
      h('span', { class: 'trader-step-dot', 'aria-hidden': 'true' }, index < level ? icon('check') : String(index + 1)),
      h('span', { class: 'trader-step-name' }, entry.name),
    ),
  );
  const current = LEVELS[level]!;
  return h(
    'div',
    { class: 'trader-glory' },
    h('span', { class: 'bots-label' }, 'Road to Glory'),
    h('ol', { class: 'trader-road', 'aria-label': `Road to Glory: Level ${current.name}` }, ...steps),
    h('p', { class: 'small trader-level-text' }, h('strong', {}, current.name), ` · ${bot.method === 'cycle' && level === 0 ? 'Handelt den Marktzyklus nur auf dem Papier.' : current.text}`),
    learner ? nextLevel(bot, learner) : null,
  );
}

/** What the next level needs, as bars (have against need). */
function nextLevel(bot: TraderBot, learner: LearnerState): HTMLElement | null {
  const limit = bot.maxDrawdownPercent / 100;
  const p = progress(learner, limit);
  const rows: HTMLElement[] = [];
  const row = (label: string, value: string, share: number, ok = share >= 1) => {
    const bar = h('span', { class: 'trader-bar' }, h('span', { class: `trader-bar-fill${ok ? ' ok' : ''}` }));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`;
    rows.push(h('li', { class: 'trader-need' }, h('span', { class: 'small' }, label), h('span', { class: 'small trader-need-value' }, value), bar));
  };
  if (p.next) {
    const index = learner.level + 1;
    row('Trades im Buch', `${p.trades[0]} von ${p.trades[1]}`, p.trades[1] > 0 ? p.trades[0] / p.trades[1] : 1);
    if (index === 1) {
      const mean = summary(learner.book).mean;
      row('Gewinn je Trade nach Kosten', `${signedPercent(mean)} (nötig: über 0)`, mean > 0 ? 1 : 0);
    } else {
      row('Sicherheit, dass der Vorteil echt ist', `${percent(p.psr[0])} von ${percent(p.psr[1])}`, p.psr[1] > 0 ? p.psr[0] / p.psr[1] : 1);
      row('Profitfaktor', `${decimal(p.profitFactor[0])} von ${decimal(p.profitFactor[1])}`, p.profitFactor[1] > 0 ? p.profitFactor[0] / p.profitFactor[1] : 1);
      row('Abstand zum Höchststand', `${percent(p.drawdown[0])} (erlaubt ${percent(p.drawdown[1])})`, p.drawdown[0] <= p.drawdown[1] ? 1 : 0);
    }
  }
  if (learner.level >= LIVE_LEVEL && !learner.cycle && learner.ownTrades < OWN_TRADES_FOR_LIVE) {
    row('Eigene Trades seit dem Anlegen (dann echtes Geld)', `${learner.ownTrades} von ${OWN_TRADES_FOR_LIVE}`, learner.ownTrades / OWN_TRADES_FOR_LIVE);
  }
  if (!rows.length) return h('p', { class: 'small muted' }, 'Glory erreicht. Der Bot hält das Level, solange sein Buch es hergibt.');
  return h('div', { class: 'trader-next' }, h('span', { class: 'small muted' }, p.next ? `Bis ${p.next.name}:` : 'Für echtes Geld:'), h('ul', { class: 'trader-needs' }, ...rows));
}

// ------------------------------------------------------------------ budget

function budgetBox(bot: TraderBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const capital = traderCapital(bot, state);
  const quote = tokenLabel(bot, bot.quote);
  const free = walletFree(bot, hooks);
  const warn =
    bot.mode !== 'test' && free !== undefined && free + 0.5 < capital.free
      ? h('p', { class: 'small warning trader-budget-warn' }, `Im Wallet liegen nur ${amountText(free)} ${quote}: weniger als das freie Budget. Der Bot kauft mit dem, was da ist.`)
      : null;
  return h(
    'div',
    { class: 'trader-budget' },
    h(
      'div',
      { class: 'row space' },
      h('span', { class: 'bots-label' }, 'Budget'),
      h(
        'button',
        { type: 'button', class: 'secondary small-button trader-budget-button', 'aria-label': 'Budget ändern', onclick: () => budgetDialog(bot, state, hooks) },
        icon('edit'),
        'Budget ändern',
      ),
    ),
    h(
      'div',
      { class: 'bots-stats trader-stats' },
      stat('Zugewiesen', dollarText(bot.budgetUsd)),
      stat('Kapital jetzt', dollarText(capital.capital)),
      stat('Im Trade', capital.inTrade > 0 ? dollarText(capital.inTrade) : '–'),
      stat('Ergebnis echt', state.profitUsd !== undefined ? signedDollars(state.profitUsd) : '–'),
    ),
    h(
      'p',
      { class: 'small muted' },
      bot.mode === 'test'
        ? 'Im Testmodus bleibt das Budget unberührt: der Bot handelt nur auf dem Papier.'
        : `Gehandelt wird nur mit dem Kapital in ${quote}. Andere Bots fassen das freie Budget nicht an.`,
    ),
    warn,
  );
}

/** After the kill switch: real money again, once the user looked at the book (with fingerprint/PIN). */
function resumeDialog(bot: TraderBot, hooks: TraderViewHooks): void {
  hooks.openDialog(
    'Echtes Geld wieder erlauben?',
    [
      h(
        'p',
        { class: 'small' },
        'Der Bot hat das echte Geld gestoppt, weil sein Buch nach einem Verlust zu weit unter dem Höchststand lag. Erlaubst du es wieder, handelt er mit echtem Geld, sobald sein Level das hergibt (ab Trader), mit dem Kapital von jetzt.',
      ),
      h('p', { class: 'small muted' }, 'Sieh dir vorher die letzten Trades und die Kurve an. Weniger Risiko: ein kleineres Budget zuweisen.'),
    ],
    'Erlauben',
    () => {
      void hooks.authenticate('Echtes Geld erlauben').then((ok) => {
        if (!ok) return;
        try {
          hooks.runner.resumeLive(bot.id);
          hooks.toast('Echtes Geld wieder erlaubt.');
        } catch (error) {
          hooks.toast((error as Error).message, true);
        }
      });
      return true;
    },
  );
}

/** The dialog to assign the bot its budget (any time, also while a trade is open). */
export function budgetDialog(bot: TraderBot, state: BotState, hooks: TraderViewHooks): void {
  const capital = traderCapital(bot, state);
  const quote = tokenLabel(bot, bot.quote);
  const free = walletFree(bot, hooks);
  const input = h('input', { type: 'text', inputmode: 'decimal', value: numInput(Math.round(capital.capital * 100) / 100), 'aria-label': 'Budget in Dollar', autocomplete: 'off' });
  const message = h('p', { class: 'error small', role: 'alert' });
  const max =
    free !== undefined
      ? h(
          'button',
          {
            type: 'button',
            class: 'secondary small-button',
            'aria-label': `Alles freie ${quote} als Budget`,
            onclick: () => {
              // what lies free in the wallet, and what is in the open trade (that counts in the capital)
              input.value = numInput(Math.floor((free + capital.inTrade) * 100) / 100);
            },
          },
          'Max',
        )
      : null;
  hooks.openDialog(
    'Budget zuweisen',
    [
      h('p', { class: 'small' }, `Das Budget ist ab sofort das Kapital des Lern-Traders: Er kauft je Trade einen Teil davon (je nach Level), Gewinne und Verluste rechnet er dazu. Du kannst es jederzeit ändern, auch während eines Trades.`),
      h('label', { class: 'field' }, h('span', {}, `Budget in $ (${quote})`), h('div', { class: 'row trader-budget-input' }, input, max)),
      h(
        'ul',
        { class: 'bots-lines small' },
        h('li', {}, `Kapital jetzt: ${dollarText(capital.capital)} (zugewiesen ${dollarText(bot.budgetUsd)}${state.profitUsd !== undefined ? `, Ergebnis echt ${signedDollars(state.profitUsd)}` : ''}).`),
        capital.inTrade > 0 ? h('li', {}, `Im offenen Trade: ${dollarText(capital.inTrade)}; das zählt zum Kapital.`) : null,
        free !== undefined ? h('li', {}, `Frei im Wallet: ${amountText(free)} ${quote}.`) : null,
      ),
      message,
    ],
    'Zuweisen',
    () => {
      message.textContent = '';
      const value = parseNumber(input.value);
      if (!(value > 0) || !Number.isFinite(value)) {
        message.textContent = 'Bitte ein Budget über 0 $ eingeben.';
        return false;
      }
      const apply = () => {
        try {
          hooks.runner.setBudget(bot.id, value);
        } catch (error) {
          message.textContent = (error as Error).message;
          return false;
        }
        hooks.toast(`Budget ${dollarText(value)} zugewiesen.`);
        return true;
      };
      // more money for a bot that may trade with it is confirmed like a transaction
      if (bot.mode !== 'test' && value > capital.capital + 0.005) {
        void hooks.authenticate('Budget erhöhen').then((ok) => {
          if (!ok) {
            message.textContent = 'Nicht bestätigt: das Budget bleibt.';
            return;
          }
          if (apply()) hooks.closeDialog();
        });
        return false;
      }
      return apply();
    },
  );
}

/** Whole tokens of the bot's stablecoin in the wallet as last read (undefined: not read). */
function walletFree(bot: TraderBot, hooks: TraderViewHooks): number | undefined {
  const token = hooks.walletTokens().find((entry) => entry.chainId === bot.chainId && entry.address?.toLowerCase() === bot.quote.toLowerCase());
  if (!token) return hooks.walletTokens().some((entry) => entry.chainId === bot.chainId) ? 0 : undefined;
  return Number(token.amount) / 10 ** token.decimals;
}

// ------------------------------------------------------------------ book and entries

function bookBox(bot: TraderBot, state: BotState, learner: LearnerState, symbol: string): HTMLElement {
  const book = summary(learner.book);
  const replay = learner.replay;
  const facts: Child[] = [
    stat('Buch', signedPercent(learner.equity - 1)),
    stat('Trades', String(learner.bookTrades)),
    stat('Treffer', book.n > 0 ? percent(book.winRate) : '–'),
    stat('Profitfaktor', book.n > 0 ? (Number.isFinite(book.profitFactor) ? decimal(book.profitFactor) : '∞') : '–'),
  ];
  const lines: Child[] = [];
  if (replay) {
    lines.push(
      h(
        'li',
        {},
        `Rückblick ${dateText(replay.from)} bis ${dateText(replay.to)} (${replay.candles} Kerzen): Bot ${signedPercent(replay.book)}, ${symbol} halten ${signedPercent(replay.hold)}, ${replay.trades} Trades, bestes Level ${LEVELS[replay.bestLevel]?.name ?? '–'}.`,
      ),
    );
  }
  lines.push(h('li', {}, `Eigene Trades seit dem Anlegen: ${learner.ownTrades}; größter Rückgang des Buchs ${percent(learner.maxDrawdown)}, jetzt ${percent(currentDrawdown(learner))}.`));
  const position = learner.position;
  if (position) {
    lines.push(
      h(
        'li',
        { class: 'trader-position' },
        `Offen (${position.live ? 'echtes Geld' : 'Papier'}): ${symbol} gekauft zu ${priceUsdText(position.entry)}, Stopp ${priceUsdText(position.stop)}${position.target > 0 ? `, Ziel ${priceUsdText(position.target)}` : ''}${state.lastPrice ? `, jetzt ${priceUsdText(state.lastPrice)} (${signedPercent(state.lastPrice / position.entry - 1)})` : ''}.`,
      ),
    );
  }
  // a new bot takes over the trade its walk over the past ended in: that one stays on paper
  if (position && !position.live && bot.method === 'cycle' && bot.mode !== 'test' && mayTradeLive(learner)) {
    lines.push(h('li', {}, 'Dieser Trade begann schon im Rückblick und bleibt auf dem Papier. Mit echtem Geld kauft er beim nächsten Einstieg.'));
  }
  return h(
    'div',
    { class: 'trader-book' },
    h('span', { class: 'bots-label' }, 'Buch (Papier und echt)'),
    h('div', { class: 'bots-stats trader-stats' }, ...facts),
    state.curve && state.curve.length > 2 ? curveChart(state.curve) : null,
    h('ul', { class: 'bots-lines small' }, ...lines),
  );
}

function championBox(learner: LearnerState): HTMLElement {
  const s = learner.summary;
  const champion = s?.champion;
  const lines: Child[] = [];
  if (s) {
    lines.push(
      h(
        'li',
        {},
        `${s.variants} Einstiege aus ${s.families} Familien getestet an ${num(s.candles, 0)} Kerzen, ${num(s.forwardTrades, 0)} Trades davon nach dem Start (echter Test). Nach der Auswahl unter allen bereinigt: ${percent(s.dsr)} Sicherheit für den besten Backtest.`,
      ),
    );
    lines.push(h('li', {}, s.filter.useful ? `Der Filter darf mitreden: er rät seit ${num(s.filter.n, 0)} Trades besser als der Zufall.` : `Der Filter lernt noch (${num(s.filter.n, 0)} Vorhersagen): er darf erst mitreden, wenn er nachweislich besser rät.`));
  }
  return h(
    'div',
    { class: 'trader-champion' },
    h('span', { class: 'bots-label' }, 'Führender Einstieg'),
    champion
      ? h(
          'p',
          { class: 'small' },
          h('strong', {}, champion.name),
          ` · ${decimal(champion.n)} Trades (${champion.forward} nach dem Start) · Ø ${signedPercent(champion.mean)} je Trade · ${percent(champion.winRate)} Treffer`,
        )
      : h('p', { class: 'small muted' }, 'Kein Einstieg hat nach Kosten einen belastbaren Vorteil. Der Bot handelt gerade nicht und lernt weiter.'),
    lines.length ? h('ul', { class: 'bots-lines small' }, ...lines) : null,
  );
}

function topList(learner: LearnerState): HTMLElement {
  const top = learner.summary?.top ?? [];
  return h(
    'ol',
    { class: 'trader-top small' },
    ...top.map((entry) =>
      h(
        'li',
        { class: entry.id === learner.champion ? 'lead' : '' },
        h('span', {}, entry.name),
        h('span', { class: 'muted' }, `${decimal(entry.n)} Trades · Ø ${signedPercent(entry.mean)} · ${percent(entry.winRate)} Treffer · PF ${Number.isFinite(entry.profitFactor) ? decimal(entry.profitFactor) : '∞'}`),
      ),
    ),
  );
}

function tradeList(learner: LearnerState): HTMLElement {
  return h(
    'ul',
    { class: 'trader-trades small' },
    ...learner.trades.map((trade) => {
      const variant = variantById(trade.variant);
      return h(
        'li',
        { class: trade.ret >= 0 ? 'win' : 'loss' },
        h('span', { class: 'trader-trade-ret' }, signedPercent(trade.ret)),
        h('span', {}, `${variant ? variantName(variant) : trade.variant}`),
        h('span', { class: 'muted' }, `${relative(trade.exitAt)} · ${EXIT_NAMES[trade.reason] ?? trade.reason}${trade.mistake ? ` · ${MISTAKE_NAMES[trade.mistake].name}` : ''} · ${trade.live ? 'echtes Geld' : 'Papier'}`),
      );
    }),
  );
}

function honestList(cycle: boolean): HTMLElement {
  if (cycle) {
    return h(
      'ul',
      { class: 'bots-lines small' },
      h('li', {}, 'Rund zwei von drei Trades verlieren, bei kleinen Coins drei von vier. Der Gewinn kommt aus wenigen großen Aufwärtstrends; ohne sie verliert auch dieser Bot, nur langsamer als Halten.'),
      h('li', {}, 'Er steigt spät ein und spät aus: Nie am Tief, nie am Hoch. In einem Markt, der hin und her springt, macht er viele kleine Verluste.'),
      h('li', {}, 'Aus Fehlern zu lernen heißt hier: Ursache benennen, Gegenmittel an vielen Coins prüfen, nur Bewährtes übernehmen. Nach jedem Verlust die Regel zu ändern machte die Ergebnisse schlechter; bisher hielt keins der vier Gegenmittel der Prüfung stand.'),
      h('li', {}, 'Die Zahlen stammen aus der Vergangenheit und von Coins, die es noch gibt. Nachrichten und große Verkäufer sieht er nicht. Echtes Geld riskiert er nur mit dem Budget, das du ihm zuweist, ohne Hebel.'),
      h('li', {}, 'Der Portfolio-Trader folgt demselben Trend über mehrere Coins zugleich und schwankt dadurch weniger. Der Lern-Trader ist für einen Coin, den du ausgesucht hast.'),
    );
  }
  return h(
    'ul',
    { class: 'bots-lines small' },
    h('li', {}, 'Kein Bot wird ein perfekter Trader. Bekannte Einstiege haben nach Kosten meist keinen dauerhaften Vorteil; im Test an echten Kursen (BTC, ETH, HYPE, AERO, Dezember 2026) blieb der Bot deshalb meist auf dem Papier. Das ist gewollt: dann verliert er kein Geld.'),
    h('li', {}, 'Er lernt nur aus Kursen. Nachrichten, Liquidationen und große Verkäufer sieht er nicht, und vergangene Ergebnisse sagen wenig über die Zukunft.'),
    h('li', {}, 'Echtes Geld riskiert er nur mit dem Budget, das du ihm zuweist, ohne Hebel und ohne Leerverkauf. Ein Stopp schützt nicht vor Kurslücken: fällt der Kurs zwischen zwei Prüfungen stark, verkauft er tiefer.'),
    h('li', {}, 'Steigt ein Token stark, war Halten im Rückblick oft besser als Handeln: der Bot ist nicht immer investiert.'),
  );
}

// ------------------------------------------------------------------ helpers

/** The book's equity over time (replay first), as a small line; the dots mark where the level changed. */
function curveChart(curve: [number, number, number][]): SVGSVGElement {
  const width = 300;
  const height = 64;
  const values = curve.map(([, equity]) => equity);
  const low = Math.min(1, ...values);
  const high = Math.max(1, ...values);
  const span = high - low || 1;
  const first = curve[0]![0];
  const last = curve[curve.length - 1]![0];
  const x = (t: number) => (last > first ? ((t - first) / (last - first)) * width : 0);
  const y = (v: number) => height - 4 - ((v - low) / span) * (height - 8);
  const points = curve.map(([t, equity]) => `${x(t).toFixed(1)},${y(equity).toFixed(1)}`).join(' ');
  const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'trader-curve', role: 'img', 'aria-label': `Buch von ${signedPercent(values[0]! - 1)} auf ${signedPercent(values[values.length - 1]! - 1)}` });
  svg.append(svgElement('line', { x1: 0, x2: width, y1: y(1).toFixed(1), y2: y(1).toFixed(1), class: 'trader-curve-base' }));
  svg.append(svgElement('polyline', { points, class: `trader-curve-line${values[values.length - 1]! >= 1 ? ' up' : ' down'}` }));
  for (let i = 1; i < curve.length; i++) {
    if (curve[i]![2] !== curve[i - 1]![2]) svg.append(svgElement('circle', { cx: x(curve[i]![0]).toFixed(1), cy: y(curve[i]![1]).toFixed(1), r: 3, class: `trader-curve-level${curve[i]![2] > curve[i - 1]![2] ? ' up' : ' down'}` }));
  }
  return svg;
}

function svgElement<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

function stat(label: string, value: string): HTMLElement {
  return h('span', { class: 'bots-stat' }, h('span', { class: 'small muted' }, label), h('strong', {}, value));
}

function percent(share: number): string {
  return `${(share * 100).toLocaleString('de-DE', { maximumFractionDigits: share < 0.1 ? 1 : 0 })} %`;
}

function decimal(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

function amountText(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

function signedDollars(value: number): string {
  return signed(value, Math.abs(value) < 0.005 ? '0,00 $' : dollarText(Math.abs(value)));
}

function dateText(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// The portfolio trader's part of its card in the tab "Bots": its capital (and the budget the user changes whenever
// he likes), the coins with their trend, their slot and the share the rule wants, what it holds where, each coin's
// chart analysis (Fibonacci, support and resistance, RSI, MACD, ADX, Bollinger), the review of the rule over the past
// with what the chart tools would have changed, and some honest words. The rule is in src/trading/portfolio.ts, the
// analysis in src/trading/analysis.ts, the trading in bot-runner.ts.
import { type BotState, type PortfolioBot, dollarText, portfolioCapital, priceUsdText } from '../bots.ts';
import { chainLabel } from '../chains.ts';
import { type CoinAnalysis, analysisLines } from '../trading/analysis.ts';
import {
  type CoinSignal,
  type MarketRegime,
  PORTFOLIO_COST_PER_SIDE,
  PORTFOLIO_RISK_NAMES,
  PORTFOLIO_TOOLS,
  SLOT_CAP,
  fundingText,
  marketText,
  portfolioCoin,
  trendText,
} from '../trading/portfolio.ts';
import { signedPercent } from './bot-runner.ts';
import { type Child, h, numInput, parseNumber } from './dom.ts';
import { icon } from './icons.ts';
import { chainLogoUrl, inlineLogo } from './logos.ts';
import type { TraderViewHooks } from './trader-ui.ts';

/** Everything of the portfolio trader below the common part of its card. */
export function portfolioBlock(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const parts: Child[] = [];
  if (book?.halted) {
    parts.push(
      h('p', { class: 'alert warn small trader-halted' }, icon('shield'), book.halted),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => resumeDialog(bot, hooks) }, book.paper ? 'Wieder starten' : 'Echtes Geld wieder erlauben')),
    );
  }
  parts.push(capitalBox(bot, state, hooks));
  const cash = cashLine(bot, state);
  if (cash) parts.push(cash);
  if (book?.market) parts.push(marketLine(book.market));
  if (book?.bridge && Date.now() - book.bridge.at < 30 * 60_000) {
    parts.push(
      h(
        'p',
        { class: 'small muted portfolio-bridge' },
        icon('bridge'),
        `Unterwegs über Relay: ${dollarText(book.bridge.usd)} von ${chainLabel(book.bridge.fromChain)} nach ${chainLabel(book.bridge.toChain)} (für ${book.bridge.coin}).`,
      ),
    );
  }
  parts.push(coinTable(bot, state, hooks));
  if (book?.review) parts.push(reviewBox(bot, book.review));
  else {
    parts.push(
      h(
        'p',
        { class: 'small muted trader-start' },
        'Beim ersten Durchlauf lädt der Bot die Tageskerzen der Coins (Hyperliquid) und rechnet die Regel über die letzten Jahre durch (Rückblick). Danach steht hier, was sie gebracht hätte, und was sie heute will.',
      ),
    );
  }
  parts.push(hooks.folded(`portfolio-honest-${bot.id}`, 'Ehrlich gesagt', honestList()));
  return h('div', { class: 'trader-block portfolio-block' }, ...parts);
}

// ------------------------------------------------------------------ capital

function capitalBox(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const capital = portfolioCapital(bot, state);
  const equity = book?.equityUsd ?? capital.capital;
  const invested = book?.investedUsd ?? capital.inCoins;
  const result = equity - bot.budgetUsd;
  const paper = bot.mode === 'test';
  return h(
    'div',
    { class: 'trader-budget' },
    h(
      'div',
      { class: 'row space' },
      h('span', { class: 'bots-label' }, paper ? 'Budget (auf dem Papier)' : 'Budget'),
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
      stat('Wert jetzt', dollarText(equity)),
      stat('In Coins', invested > 0 ? `${dollarText(invested)} (${percentText(equity > 0 ? invested / equity : 0)})` : '–'),
      stat(paper ? 'Ergebnis Papier' : 'Ergebnis', signedDollars(result)),
    ),
    h(
      'p',
      { class: 'small muted' },
      paper
        ? 'Im Testmodus kauft und verkauft der Bot nur auf dem Papier, zu den Tagesschlusskursen und mit den Kosten eines Tauschs.'
        : `Der Bot kauft mit Stablecoins aus dem Wallet auf ${bot.chains.map(chainLabel).join(', ')}; was er gekauft hat, fassen andere Bots nicht an. Fehlt auf der Chain eines Coins ein Stablecoin, bringt er welche über Relay hin.`,
    ),
  );
}

/** Where the free money earns interest (or why not). */
function cashLine(bot: PortfolioBot, state: BotState): HTMLElement | null {
  const book = state.portfolio;
  const cash = book?.cash;
  const earned = (book?.interestUsd ?? 0) + (cash && !cash.paper ? (cash.valueUsd ?? 0) - (cash.inUsd ?? 0) : 0);
  const so = Math.abs(earned) >= 0.005 ? ` · bisher ${signedDollars(earned)}` : '';
  let text: string;
  if (!bot.parkCash) {
    const review = book?.review?.cash;
    text =
      'Freies Geld bleibt ohne Zinsen als Stablecoin im Wallet.' +
      (review ? ` Mit „Freies Geld verzinsen“ (Bearbeiten) hätte die Regel im Rückblick ${signedPercent(review.total)} statt ${signedPercent(book!.review!.total)} gebracht.` : '');
  } else if (cash?.paper) {
    text = `Freies Geld auf dem Papier verzinst mit ${percentText(cash.apy / 100)} im Jahr (${cash.name}, ${cash.protocol}, ${chainLabel(cash.chainId)})${so}.`;
  } else if (cash) {
    text = `Freies Geld: ${dollarText(cash.valueUsd ?? cash.inUsd ?? 0)} in ${cash.name} (${cash.protocol}, ${chainLabel(cash.chainId)}), ${percentText(cash.apy / 100)} Zinsen im Jahr${so}. Vor einem Kauf holt der Bot das Nötige heraus.`;
  } else {
    text = `Freies Geld verzinsen: an. Der Bot parkt es, sobald nichts zu kaufen ist, in einem großen Stablecoin-Vault (ab 5 Mio. $)${so}.`;
  }
  return h('p', { class: `small portfolio-cash${cash ? ' on' : ' muted'}` }, icon('sprout'), h('span', {}, text));
}

/** Bitcoin against its 200-day average: the mood of the market. */
function marketLine(market: MarketRegime): HTMLElement {
  const text = market.below
    ? `${marketText(market)} (seit ${shortDate(market.since)}): die anderen Coins fallen dann meist mit. Der Bot folgt weiter dem Trend jedes Coins; das Werkzeug „Bitcoin-Marktlage“ im Rückblick zeigt, was ein halber Anteil gebracht hätte.`
    : `${marketText(market)} (seit ${shortDate(market.since)}): Aufwärtsphase des Markts.`;
  return h('p', { class: `small portfolio-market ${market.below ? 'down' : 'up'}` }, icon('trend'), h('span', {}, h('strong', {}, 'Marktlage: '), text));
}

/** After the kill switch: real money again (or on paper: start again), with fingerprint/PIN. */
function resumeDialog(bot: PortfolioBot, hooks: TraderViewHooks): void {
  hooks.openDialog(
    bot.mode === 'test' ? 'Wieder starten?' : 'Echtes Geld wieder erlauben?',
    [
      h(
        'p',
        { class: 'small' },
        `Der Bot hat alles verkauft, weil sein Kapital mehr als ${percentText(bot.maxDrawdownPercent / 100)} unter dem Höchststand lag. Erlaubst du es wieder, kauft er nach seiner Regel neu, mit dem Kapital von jetzt; der Not-Stopp misst ab jetzt.`,
      ),
      h('p', { class: 'small muted' }, 'Weniger Risiko: ein kleineres Budget oder „Ruhig“ (weniger in schwankenden Coins).'),
    ],
    'Erlauben',
    () => {
      void hooks.authenticate('Echtes Geld erlauben').then((ok) => {
        if (!ok) return;
        try {
          hooks.runner.resumeLive(bot.id);
          hooks.toast(bot.mode === 'test' ? 'Wieder gestartet.' : 'Echtes Geld wieder erlaubt.');
        } catch (error) {
          hooks.toast((error as Error).message, true);
        }
      });
      return true;
    },
  );
}

/** The dialog to assign the bot its budget (any time; what it holds counts in its capital). */
function budgetDialog(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): void {
  const capital = portfolioCapital(bot, state);
  const input = h('input', { type: 'text', inputmode: 'decimal', value: numInput(Math.round(capital.capital * 100) / 100), 'aria-label': 'Budget in Dollar', autocomplete: 'off' });
  const message = h('p', { class: 'error small', role: 'alert' });
  const stables = hooks
    .walletTokens()
    .filter((token) => bot.chains.includes(token.chainId) && token.address !== undefined && /^(USDC|USDT|USD₮0?|USDG|DAI|USDC\.e|USDbC)$/i.test(token.symbol));
  const inWallet = stables.reduce((sum, token) => sum + Number(token.amount) / 10 ** token.decimals, 0);
  hooks.openDialog(
    'Budget zuweisen',
    [
      h('p', { class: 'small' }, 'Das Budget ist ab sofort das Kapital des Portfolio-Traders: die Regel teilt es auf die Coins auf, Gewinne und Verluste rechnet er dazu. Ändern geht jederzeit.'),
      h('label', { class: 'field' }, h('span', {}, 'Budget in $'), input),
      h(
        'ul',
        { class: 'bots-lines small' },
        h('li', {}, `Kapital jetzt: ${dollarText(capital.capital)} (zugewiesen ${dollarText(bot.budgetUsd)}).`),
        capital.inCoins > 0 ? h('li', {}, `In Coins: ${dollarText(capital.inCoins)} (Einstand); das zählt zum Kapital.`) : null,
        stables.length ? h('li', {}, `Stablecoins im Wallet auf den gewählten Chains: ${dollarText(inWallet)}.`) : null,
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
      // more money for a bot that trades with it is confirmed like a transaction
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

// ------------------------------------------------------------------ coins

function coinTable(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const signals = new Map((book?.signals ?? []).map((signal) => [signal.coin, signal]));
  const equity = book?.equityUsd ?? portfolioCapital(bot, state).capital;
  const rows = bot.coins.map((coin) => {
    const signal = signals.get(coin);
    const holding = book?.holdings[coin];
    const value = holding ? (Number(holding.amount) / 10 ** holding.decimals) * (holding.price ?? 0) : 0;
    const blocked = book?.blocked?.[coin];
    const trend = signal ? `${signal.up}/${signal.of}` : '–';
    const dots = h(
      'span',
      { class: 'portfolio-dots', 'aria-hidden': 'true' },
      ...Array.from({ length: signal?.of || 3 }, (_, index) => h('span', { class: `portfolio-dot${signal && index < signal.up ? ' on' : ''}` })),
    );
    return h(
      'li',
      { class: `portfolio-coin${signal && signal.weight > 0 ? ' wanted' : ''}`, 'data-key': coin },
      h(
        'div',
        { class: 'portfolio-coin-head' },
        h('strong', {}, coin),
        h('span', { class: 'small muted' }, portfolioCoin(coin)?.name ?? ''),
        h('span', { class: 'portfolio-trend', title: signal ? trendText(signal) : 'noch keine Kurse', 'aria-label': signal ? trendText(signal) : 'noch keine Kurse' }, dots, trend),
      ),
      h(
        'div',
        { class: 'portfolio-coin-facts small' },
        h('span', {}, h('span', { class: 'muted' }, 'Kurs '), signal ? priceUsdText(signal.close) : '–'),
        h('span', { class: 'portfolio-slot' }, h('span', { class: 'muted' }, 'Anteil '), signal?.slot !== undefined ? percentText(signal.slot) : '–'),
        h('span', {}, h('span', { class: 'muted' }, 'Ziel '), signal ? (signal.weight > 0 ? `${percentText(signal.weight)} · ${dollarText(signal.weight * equity)}` : '0 (abwarten)') : '–'),
        h(
          'span',
          {},
          h('span', { class: 'muted' }, book?.paper ? 'Papier ' : 'Hält '),
          holding ? `${dollarText(value)}` : '–',
          holding ? h('span', { class: 'portfolio-chain' }, inlineLogo(chainLogoUrl(holding.chainId)), chainLabel(holding.chainId)) : null,
        ),
      ),
      blocked ? h('p', { class: 'small warning portfolio-blocked' }, blocked) : null,
      signal?.analysis ? analysisBox(bot, signal, signal.analysis, hooks) : null,
    );
  });
  const todo = book?.todo && !book.paper ? h('p', { class: 'small muted' }, `${book.todo} ${book.todo === 1 ? 'Änderung' : 'Änderungen'} offen: der Bot macht eine je Durchlauf.`) : null;
  return h(
    'div',
    { class: 'portfolio-coins' },
    h('div', { class: 'row space' }, h('span', { class: 'bots-label' }, 'Coins'), h('span', { class: 'small muted portfolio-slots' }, slotsText(bot, [...signals.values()]))),
    h('ul', { class: 'portfolio-list' }, ...rows),
    bot.coins.length > 1
      ? h(
          'p',
          { class: 'small muted' },
          `Anteil: so viel vom Kapital bekommt ein Coin, wenn er über allen drei Durchschnitten liegt. Ruhige Coins bekommen mehr, stark schwankende weniger (nach der Schwankung der letzten 60 Tage), keiner mehr als das ${SLOT_CAP === 2 ? 'Doppelte' : `${SLOT_CAP}-Fache`} des gleichen Anteils (${percentText(Math.min(1, SLOT_CAP / bot.coins.length))}).`,
        )
      : null,
    todo,
  );
}

/** "Ruhig · Anteile 6 bis 22 %" (equal shares while no signals are there). */
function slotsText(bot: PortfolioBot, signals: CoinSignal[]): string {
  const slots = signals.map((signal) => signal.slot).filter((slot): slot is number => slot !== undefined);
  const risk = PORTFOLIO_RISK_NAMES[bot.risk];
  if (!slots.length || bot.coins.length === 1) return `${risk} · je Coin bis ${percentText(1 / bot.coins.length)}`;
  const low = Math.min(...slots);
  const high = Math.max(...slots);
  return Math.round(low * 100) === Math.round(high * 100) ? `${risk} · je Coin ${percentText(low)}` : `${risk} · Anteile ${percentText(low)} bis ${percentText(high)}`;
}

/** A coin's chart analysis, folded under its row: it informs, the trend decides. */
function analysisBox(bot: PortfolioBot, signal: CoinSignal, analysis: CoinAnalysis, hooks: TraderViewHooks): HTMLElement | null {
  const lines = analysisLines(analysis, priceUsdText, shortDate);
  if (!lines.length) return null;
  const box = hooks.folded(
    `portfolio-analysis-${bot.id}-${signal.coin}`,
    `Analyse ${signal.coin}`,
    h(
      'dl',
      { class: 'portfolio-analysis-list small' },
      ...lines.flatMap((line) => [h('dt', {}, line.tool), h('dd', {}, line.text)]),
      ...(signal.funding !== undefined ? [h('dt', {}, 'Funding'), h('dd', {}, `${fundingText(signal.funding, signal.openInterestUsd)} (Perps auf Hyperliquid)`)] : []),
    ),
    h('p', { class: 'small muted' }, `Tageskerzen bis ${shortDate(signal.t)}. Die Werkzeuge entscheiden nicht mit: über die Käufe entscheidet der Trend (${trendText(signal)}).`),
  );
  box.classList.add('portfolio-analysis');
  return box;
}

// ------------------------------------------------------------------ review

function reviewBox(bot: PortfolioBot, review: NonNullable<NonNullable<BotState['portfolio']>['review']>): HTMLElement {
  const better = review.total > review.hold;
  return h(
    'div',
    { class: 'portfolio-review' },
    h('span', { class: 'bots-label' }, `Rückblick ${dateText(review.from)} bis ${dateText(review.to)}`),
    review.curve.length > 1 ? curveChart(review.curve) : null,
    h(
      'div',
      { class: 'bots-stats trader-stats' },
      stat('Regel', signedPercent(review.total)),
      stat('Nur halten', signedPercent(review.hold)),
      stat('Größter Rückgang', `−${percentText(review.maxDrawdown)}`),
      stat('Beim Halten', `−${percentText(review.holdDrawdown)}`),
    ),
    h(
      'p',
      { class: 'small muted' },
      `${review.coins} ${review.coins === 1 ? 'Coin' : 'Coins'}, ${review.trades} ${review.trades === 1 ? 'Kauf oder Verkauf' : 'Käufe und Verkäufe'}, im Schnitt ${percentText(review.exposure)} in Coins; nach Kosten von ${percentText(PORTFOLIO_COST_PER_SIDE)} je Tausch. ` +
        (better
          ? 'Die Regel lag über dem Halten der Coins.'
          : 'Halten lag diesmal vorn (in starken Anstiegen ist die Regel nicht immer ganz dabei); sie fiel dafür deutlich weniger tief.'),
    ),
    review.years.length
      ? h('p', { class: 'small portfolio-years' }, ...review.years.map(([year, change]) => h('span', { class: change >= 0 ? 'good' : 'bad' }, `${year}: ${signedPercent(change)}`)))
      : null,
    review.tools?.length ? toolsBox(review) : null,
    review.cash
      ? h(
          'p',
          { class: 'small portfolio-cash-review' },
          `Mit ${percentText(review.cash.apy / 100)} Zinsen auf das freie Geld: ${signedPercent(review.cash.total)} statt ${signedPercent(review.total)} (größter Rückgang −${percentText(review.cash.maxDrawdown)}).`,
        )
      : null,
    h('p', { class: 'small muted' }, `Regel „${PORTFOLIO_RISK_NAMES[bot.risk]}“, so wie der Bot sie heute rechnet. Vergangene Kurse sagen wenig über die Zukunft.`),
  );
}

/** What each chart tool would have changed on top of the rule, over the same days and costs. */
function toolsBox(review: NonNullable<NonNullable<BotState['portfolio']>['review']>): HTMLElement {
  const tools = review.tools ?? [];
  const helped = tools.filter((entry) => entry.total > review.total + 0.005).length;
  return h(
    'div',
    { class: 'portfolio-tools' },
    h('span', { class: 'bots-label' }, 'Zusatz-Werkzeuge (entscheiden nicht mit)'),
    h(
      'ul',
      { class: 'portfolio-tools-list small' },
      ...tools.map((entry) => {
        const points = (entry.total - review.total) * 100;
        const rounded = Math.round(Math.abs(points) * 10) / 10;
        const diff = rounded === 0 ? 'wie die Regel allein' : `${points > 0 ? '+' : '−'}${rounded.toLocaleString('de-DE')} Punkte gegenüber der Regel`;
        return h(
          'li',
          { 'data-key': entry.tool },
          h('div', { class: 'portfolio-tool-head' }, h('span', { class: 'portfolio-tool-name' }, PORTFOLIO_TOOLS[entry.tool].name), h('strong', {}, signedPercent(entry.total))),
          h(
            'div',
            {},
            h('span', { class: rounded === 0 ? 'muted' : points > 0 ? 'good' : 'bad' }, diff),
            h('span', { class: 'muted' }, ` · größter Rückgang −${percentText(entry.maxDrawdown)}`),
          ),
          h('div', { class: 'muted portfolio-tool-text' }, PORTFOLIO_TOOLS[entry.tool].text),
        );
      }),
    ),
    h(
      'p',
      { class: 'small muted' },
      `Jedes Werkzeug einzeln zur Regel dazu, über dieselben Tage und Kosten. ${helped ? `Hier hätten ${helped} von ${tools.length} etwas gebracht; ` : 'Hier hätte keins etwas gebracht; '}` +
        'gemessen über 8, 9 und 16 Coins, mehrere Zeiträume und beide Risiken hielt keins: was mit den einen Coins half, kostete mit anderen. Deshalb zeigt der Bot sie als Analyse und rechnet mit dem Trend allein.',
    ),
  );
}

function honestList(): HTMLElement {
  return h(
    'ul',
    { class: 'bots-lines small' },
    h('li', {}, 'Die Regel sagt keine Kurse voraus. Sie hält Coins, die über ihren Durchschnitten von 50, 100 und 200 Tagen liegen, und verkauft, wenn sie darunter fallen. So verpasst sie den Anfang eines Anstiegs und verkauft nach dem ersten Teil eines Absturzes.'),
    h('li', {}, 'Gemessen an echten Tageskursen (Hyperliquid, Juni 2021 bis Dezember 2026, nach Kosten): weniger tiefe Rückgänge als Halten und über die ganze Zeit mehr; in einem starken, ruhigen Anstieg liegt Halten vorn.'),
    h('li', {}, 'Ohne Hebel, ohne Leerverkauf, nur mit dem Budget, das du zuweist. Der Not-Stopp verkauft alles, wenn das Kapital zu weit fällt; ein Kurssturz zwischen zwei Prüfungen trifft ihn trotzdem.'),
    h('li', {}, 'Er handelt höchstens einmal am Tag je Coin nennenswert; zwischen zwei Tagesschlüssen bleibt alles, wie es ist.'),
    h(
      'li',
      {},
      'Fibonacci, RSI, MACD und ADX zeigt er je Coin als Analyse. Als Zusatz zur Regel hat keins davon in der Messung verlässlich geholfen: Fibonacci brachte mit 9 Coins ein paar Punkte und kostete mit 16 Coins 12, Verkaufen bei „überkauft“ kostete überall 15 bis 20 Punkte.',
    ),
  );
}

// ------------------------------------------------------------------ helpers

/** The rule's equity over the review, as a small line. */
function curveChart(curve: [number, number][]): SVGSVGElement {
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
  const end = values[values.length - 1]!;
  const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'trader-curve', role: 'img', 'aria-label': `Regel im Rückblick ${signedPercent(end - 1)}` });
  svg.append(svgElement('line', { x1: 0, x2: width, y1: y(1).toFixed(1), y2: y(1).toFixed(1), class: 'trader-curve-base' }));
  svg.append(svgElement('polyline', { points, class: `trader-curve-line${end >= 1 ? ' up' : ' down'}` }));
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

/** A share (0..1) as "12 %". */
function percentText(share: number): string {
  return `${(share * 100).toLocaleString('de-DE', { maximumFractionDigits: share < 0.1 ? 1 : 0 })} %`;
}

function signedDollars(value: number): string {
  return `${value >= 0 ? '+' : '−'}${dollarText(Math.abs(value))}`;
}

/** "18.12.26". */
function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });
}

function dateText(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

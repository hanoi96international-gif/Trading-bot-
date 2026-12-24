// The portfolio trader's part of its card in the tab "Bots": its capital (and the budget the user changes whenever
// he likes), the switch between its two risks with what each would have brought, the coins with their trend, their slot
// and the share the rule wants, what it holds where, each coin's chart analysis (Fibonacci, support and resistance, RSI, MACD, ADX, Bollinger), the review of the rule over the past
// with what the chart tools would have changed, and some honest words. The rule is in src/trading/portfolio.ts, the
// analysis in src/trading/analysis.ts, the trading in bot-runner.ts.
import { type BotState, type PortfolioBot, MAX_ACTIONS_PER_DAY, dollarText, perpsLeverage, portfolioCapital, priceUsdText, withRisk } from '../bots.ts';
import { readable } from '../readable.ts';
import { signed } from '../signed.ts';
import { PERPS_COST_PER_SIDE, perpsStopDistance } from '../trading/portfolio-perps.ts';
import { chainLabel } from '../chains.ts';
import { type CoinAnalysis, analysisLines } from '../trading/analysis.ts';
import {
  type CoinSignal,
  type MarketRegime,
  PORTFOLIO_COST_PER_SIDE,
  PORTFOLIO_RISK_LONG,
  PORTFOLIO_RISK_NAMES,
  PORTFOLIO_RISK_WORDS,
  type PortfolioRisk,
  portfolioBudgetCheck,
  portfolioBudgetText,
  portfolioBuildDays,
  portfolioBuildText,
  PORTFOLIO_TOOLS,
  MIN_DAYS,
  SLOT_CAP,
  fundingText,
  marketText,
  portfolioCoin,
  trendText,
} from '../trading/portfolio.ts';
import { PORTFOLIO_CASH_MIN_USD, signedPercent, whenText } from './bot-runner.ts';
import { type Child, h, num, numInput, parseNumber } from './dom.ts';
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
  parts.push(riskBox(bot, state, hooks));
  const perps = bot.venue === 'perps';
  const small = perps ? null : budgetWarning(bot, state);
  if (small) parts.push(small);
  if (perps) parts.push(perpsBox(bot, state, hooks));
  else {
    parts.push(walletBox(bot, state, hooks));
    parts.push(cashLine(bot, state, hooks));
  }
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
  if (!perps) parts.push(coinTable(bot, state, hooks));
  if (book?.review) parts.push(reviewBox(bot, book.review));
  else {
    parts.push(
      h(
        'p',
        { class: 'small muted trader-start' },
        book?.risks
          ? `Den ganzen Rückblick mit „${PORTFOLIO_RISK_WORDS[bot.risk]}“ rechnet der Bot beim nächsten Durchlauf.`
          : 'Beim ersten Durchlauf lädt der Bot die Tageskerzen der Coins (Hyperliquid) und rechnet die Regel über die letzten Jahre durch (Rückblick). Danach steht hier, was sie gebracht hätte, und was sie heute will.',
      ),
    );
  }
  parts.push(hooks.folded(`portfolio-honest-${bot.id}`, 'Ehrlich gesagt', honestList(perps)));
  return h('div', { class: 'trader-block portfolio-block' }, ...parts);
}

// ------------------------------------------------------------------ risk

/** What each risk does, in a few words for its button. */
const RISK_HINTS: Record<PortfolioRisk, string> = { calm: 'weniger von wilden Coins', normal: 'voller Anteil nach Trend' };

/** The two risks side by side with what each would have brought: a tap on the other one switches, at any time. */
function riskBox(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const risks = state.portfolio?.risks;
  const choice = (risk: PortfolioRisk): HTMLElement => {
    const active = bot.risk === risk;
    const result = risks?.[risk];
    const word = PORTFOLIO_RISK_WORDS[risk];
    const leverage = bot.venue === 'perps' ? ` · Hebel ${num(perpsLeverage(withRisk(bot, risk)), 1)}×` : '';
    return h(
      'button',
      {
        type: 'button',
        class: `portfolio-risk${active ? ' active' : ''}`,
        'aria-pressed': String(active),
        'aria-label': `Risiko ${word}${result ? `: Rückblick ${signedPercent(result.total)}, größter Rückgang ${percentText(result.maxDrawdown)}` : ''}`,
        onclick: () => {
          if (!active) riskDialog(bot, state, risk, hooks);
        },
      },
      h('strong', {}, active ? icon('check') : null, h('span', {}, `${word}${leverage}`)),
      h('span', { class: 'small muted' }, RISK_HINTS[risk]),
      result
        ? h('span', { class: 'portfolio-risk-numbers' }, h('b', { class: result.total >= 0 ? 'good' : 'bad' }, signedPercent(result.total)), h('span', { class: 'small' }, `Rückgang bis −${percentText(result.maxDrawdown)}`))
        : null,
    );
  };
  return h(
    'div',
    { class: 'portfolio-risks' },
    h('span', { class: 'bots-label' }, 'Risiko'),
    h('div', { class: 'portfolio-risk-choices', role: 'group', 'aria-label': 'Risiko' }, choice('calm'), choice('normal')),
    h(
      'p',
      { class: 'small muted' },
      risks
        ? `Rückblick mit seinen Coins vom ${shortDate(risks.from)} bis ${shortDate(risks.to)}, nach Kosten. Antippen wechselt, jederzeit.`
        : 'Antippen wechselt, jederzeit. Was beide gebracht hätten, steht hier nach dem nächsten Durchlauf.',
    ),
  );
}

/** Before the risk changes: what the bot would hold today, what each brought, and what the emergency stop means then. */
function riskDialog(bot: PortfolioBot, state: BotState, risk: PortfolioRisk, hooks: TraderViewHooks): void {
  const word = PORTFOLIO_RISK_WORDS[risk];
  const oldWord = PORTFOLIO_RISK_WORDS[bot.risk];
  const perps = bot.venue === 'perps';
  const shares = hooks.runner.riskShares(bot.id);
  const risks = state.portfolio?.risks;
  const leverage = perpsLeverage(bot);
  const lowered = perpsLeverage(withRisk(bot, risk)) < leverage;
  const compare = (results: Partial<Record<PortfolioRisk, { total: number; maxDrawdown: number }>>): string | undefined => {
    const [next, now] = [results[risk], results[bot.risk]];
    return next && now
      ? `„${word}“ ${signedPercent(next.total)} bei höchstens ${percentText(next.maxDrawdown)} Rückgang, „${oldWord}“ ${signedPercent(now.total)} bei ${percentText(now.maxDrawdown)}`
      : undefined;
  };
  const own = risks ? compare(risks) : undefined;
  const invested = (share: number) => (perps ? `das ${num(share, 2)}-Fache seines Kapitals` : `${percentText(share)} seines Kapitals`);
  // the deepest fall known of the new risk: on DEXes also over the crash of 2022, which the bot's own review starts after
  const deepest = Math.max(risks?.[risk]?.maxDrawdown ?? 0, perps ? 0 : PORTFOLIO_RISK_LONG[risk].maxDrawdown);
  const real = bot.mode !== 'test';
  const message = h('p', { class: 'error small', role: 'alert' });
  hooks.openDialog(
    `Auf „${word}“ wechseln?`,
    [
      h(
        'p',
        { class: 'small' },
        risk === 'calm'
          ? '„Ruhig“ nimmt weniger von Coins, die mehr als 50 % im Jahr schwanken. Der Rest bleibt in Stablecoins.'
          : '„Normal“ gibt jedem Coin seinen vollen Anteil nach dem Trend, auch wenn er stark schwankt.',
      ),
      h(
        'ul',
        { class: 'bots-lines small' },
        shares ? h('li', { class: 'portfolio-risk-today' }, `Heute will er damit ${invested(shares[risk])} in Coins halten, mit „${oldWord}“ sind es ${percentOrTimes(shares[bot.risk], perps)}.`) : null,
        own ? h('li', {}, `Rückblick mit seinen Coins seit ${shortDate(risks!.from)}: ${own}.`) : null,
        perps ? null : h('li', {}, `Länger zurück, mit dem Absturz von 2022 (9 Coins seit Juli 2021): ${compare(PORTFOLIO_RISK_LONG)}.`),
        lowered
          ? h('li', { class: 'portfolio-risk-warn' }, `Sein Hebel geht von ${num(leverage, 1)}× auf 1×: Mit „Normal“ und Hebel fiel das Kapital im Rückblick um 60 bis 97 %. Wechselst du zurück, bleibt er bei 1×, bis du ihn unter „Bearbeiten“ höher stellst.`)
          : null,
        deepest * 100 > bot.maxDrawdownPercent
          ? h(
              'li',
              { class: 'portfolio-risk-warn' },
              `Sein Not-Stopp steht bei ${percentText(bot.maxDrawdownPercent / 100)} Rückgang. Bei einem Rückgang wie damals (${percentText(deepest)}) verkauft er alles und wartet auf dich. Höher stellen geht unter „Bearbeiten“.`,
            )
          : null,
        h(
          'li',
          {},
          bot.mode === 'auto' ? 'Er tauscht dafür gleich mit echtem Geld; jeder Tausch kostet Gebühren.' : bot.mode === 'ask' ? 'Er schlägt dir die nötigen Tausche vor.' : 'Im Testmodus rechnet er nur auf dem Papier um.',
          ' Zurückwechseln geht jederzeit.',
        ),
      ),
      message,
    ],
    'Wechseln',
    () => {
      message.textContent = '';
      const apply = () => {
        try {
          hooks.runner.setRisk(bot.id, risk);
        } catch (error) {
          message.textContent = readable((error as Error).message);
          return false;
        }
        hooks.toast(`Risiko „${word}“.${bot.enabled && !hooks.runner.halted ? ' Der Bot rechnet neu …' : ''}`);
        // at once instead of at the next pass: the review of the new risk and what it wants to hold
        if (bot.enabled && !hooks.runner.halted) void hooks.runner.checkNow(bot.id).catch((error: unknown) => hooks.toast((error as Error).message, true));
        return true;
      };
      // more of the budget in coins with real money is confirmed like a larger budget
      if (real && risk === 'normal') {
        void hooks.authenticate('Mehr Risiko mit echtem Geld').then((ok) => {
          if (!ok) {
            message.textContent = `Nicht bestätigt: es bleibt bei „${oldWord}“.`;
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

/** A share of the capital as "38 %", with leverage as "das 0,9-Fache". */
function percentOrTimes(share: number, perps: boolean): string {
  return perps ? `das ${num(share, 2)}-Fache` : percentText(share);
}

// ------------------------------------------------------------------ perps

/** The positions on Hyperliquid's perpetuals: side, value, entry, profit, stop and liquidation, funding and fees. */
function perpsBox(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const leverage = perpsLeverage(bot);
  const signals = new Map((book?.signals ?? []).map((signal) => [signal.coin, signal]));
  const rows = bot.coins.map((coin) => {
    const position = book?.perps?.[coin];
    const signal = signals.get(coin);
    const mark = position?.markPx ?? position?.entryPx ?? 0;
    const value = position ? position.size * mark : 0;
    const profit = position ? position.size * (mark - position.entryPx) : 0;
    const blocked = book?.blocked?.[coin];
    return h(
      'li',
      { class: `portfolio-perp${position ? (position.size > 0 ? ' long' : ' short') : ''}` },
      h(
        'div',
        { class: 'row space' },
        h('strong', {}, coin),
        h('span', { class: `small ${position ? (position.size > 0 ? 'good' : 'bad') : 'muted'}` }, position ? `${position.size > 0 ? 'Long' : 'Short'} ${dollarText(Math.abs(value))}` : 'keine Position'),
      ),
      h(
        'p',
        { class: 'small muted' },
        [
          signal ? `Trend ${signal.up}/${signal.of}` : undefined,
          position ? `Einstieg ${priceUsdText(position.entryPx)}, jetzt ${priceUsdText(mark)} · ${signedDollars(profit)}` : undefined,
          position?.stopPx ? `Stop ${priceUsdText(position.stopPx)}` : undefined,
          position?.liquidationPx ? `Liquidation ${priceUsdText(position.liquidationPx)}` : undefined,
          position && Math.abs(position.fundingUsd) >= 0.01 ? `Funding ${signedDollars(-position.fundingUsd)}` : undefined,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      blocked ? h('p', { class: 'small warn' }, blocked) : null,
    );
  });
  const account = book?.account;
  const lines: string[] = [];
  // the account is liquidated when its value falls to the maintenance margin: the room above it is the buffer
  if (account && !book?.paper) {
    lines.push(
      `Perps-Konto: ${dollarText(account.valueUsd)}, frei ${dollarText(account.freeUsd)} · Puffer bis zur Liquidation ${dollarText(Math.max(0, account.valueUsd - account.maintenanceUsd))}` +
        (account.maintenanceUsd > 0 ? ` (Erhaltungsmarge ${dollarText(account.maintenanceUsd)}).` : '.'),
    );
  }
  if (book?.fundingUsd || book?.feesUsd) lines.push(`Bisher Funding ${signedDollars(-(book.fundingUsd ?? 0))}, Gebühren ${signedDollars(-(book.feesUsd ?? 0))}.`);
  const all = book?.blocked?.['*'];
  const open = book && !book.paper ? Object.keys(book.perps ?? {}) : [];
  return h(
    'div',
    { class: 'portfolio-perps' },
    h('span', { class: 'bots-label' }, `Hyperliquid Perps · Hebel ${num(leverage, 1)}×${bot.shorts ? ' · Short im Abwärtstrend' : ''}`),
    all ? h('p', { class: 'small alert warn' }, icon('info'), all) : null,
    h('ul', { class: 'portfolio-perp-list' }, ...rows),
    ...lines.map((line) => h('p', { class: 'small muted' }, line)),
    h(
      'p',
      { class: 'small muted' },
      `Jede Position hat einen Stop an der Börse ${percentText(perpsStopDistance(leverage))} vom Kurs (er wirkt auch, wenn die App schläft); löst er aus, öffnet der Bot den Coin erst nach der nächsten Tageskerze wieder.`,
    ),
    open.length
      ? h(
          'button',
          { type: 'button', class: 'secondary small-button portfolio-perps-close', onclick: () => closePerpsDialog(bot, open, hooks) },
          icon('shield'),
          'Alle Positionen schließen',
        )
      : null,
  );
}

/** Closes all positions of the perps trader with real money (before deleting it, or to get out at once). */
function closePerpsDialog(bot: PortfolioBot, open: string[], hooks: TraderViewHooks): void {
  hooks.openDialog(
    'Alle Positionen schließen?',
    [
      h('p', { class: 'small' }, `Der Bot schließt ${open.join(', ')} auf Hyperliquid zum Kurs von jetzt (Order sofort oder gar nicht, höchstens 1 % vom Kurs) und löscht ihre Stops.`),
      h('p', { class: 'small muted' }, 'Danach nimmt er kein echtes Geld mehr, bis du es auf seiner Karte wieder erlaubst. Das USDC bleibt im Perps-Konto.'),
    ],
    'Alle schließen',
    () => {
      void hooks.runTrade('Alle Positionen schließen', async (progress) => {
        hooks.toast(await hooks.runner.closePerps(bot.id, progress));
      });
      return true;
    },
  );
}

// ------------------------------------------------------------------ capital

function capitalBox(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const capital = portfolioCapital(bot, state);
  const equity = book?.equityUsd ?? capital.capital;
  const invested = book?.investedUsd ?? capital.inCoins;
  // coins taken out of the bot by hand count as what they were worth then (a withdrawal, not a loss)
  const result = equity + (book?.withdrawnUsd ?? 0) - bot.budgetUsd;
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
      bot.venue === 'perps'
        ? stat('In Positionen', invested > 0 ? `${dollarText(invested)} (${num(equity > 0 ? invested / equity : 0, 2)}×)` : '–')
        : stat('In Coins', invested > 0 ? `${dollarText(invested)} (${percentText(equity > 0 ? invested / equity : 0)})` : '–'),
      stat(paper ? 'Ergebnis Papier' : 'Ergebnis', signedDollars(result)),
    ),
    book?.withdrawnUsd
      ? h('p', { class: 'small muted portfolio-withdrawn' }, `Von Hand aus dem Wallet genommen: Coins für ${dollarText(book.withdrawnUsd)} (zum Kurs von da). Sie gehören nicht mehr zum Bot; das Ergebnis zählt sie mit.`)
      : null,
    h(
      'p',
      { class: 'small muted' },
      bot.venue === 'perps'
        ? paper
          ? 'Im Testmodus hält der Bot die Positionen nur auf dem Papier, zu den Kursen von Hyperliquid, mit Gebühren, Funding und seinem Stop.'
          : 'Der Bot handelt mit dem USDC im Perps-Konto auf Hyperliquid (Marge über das ganze Konto). Positionen im Konto, die nicht von ihm sind, fasst er nicht an.'
        : paper
        ? 'Im Testmodus kauft und verkauft der Bot nur auf dem Papier: zum Kurs von jetzt (ohne Kurs zum letzten Tagesschluss) und mit den Kosten eines Tauschs.'
        : bot.source
          ? `Der Bot kauft mit seinem Geld aus ${sourceText(bot)} (und was er selbst woanders hingebracht hat); was er gekauft hat, fassen andere Bots nicht an. Gibt es einen Coin dort nicht, bringt er sein Geld über Relay auf dessen Chain.`
          : `Der Bot kauft mit Stablecoins aus dem Wallet auf ${bot.chains.map(chainLabel).join(', ')}; was er gekauft hat, fassen andere Bots nicht an. Fehlt auf der Chain eines Coins ein Stablecoin, bringt er welche über Relay hin.`,
    ),
  );
}

/** "USDC auf Base". */
function sourceText(bot: PortfolioBot): string {
  return bot.source ? `${bot.source.symbol ?? 'Stablecoin'} auf ${chainLabel(bot.source.chainId)}` : 'den Stablecoins seiner Chains';
}

/** "20,00" (a stablecoin's amount). */
function tokenAmountText(amount: number): string {
  return amount.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** A budget too small for its coins: it would buy nothing (or only whole shares). */
function budgetWarning(bot: PortfolioBot, state: BotState): HTMLElement | null {
  const book = state.portfolio;
  const equity = book?.equityUsd ?? portfolioCapital(bot, state).capital;
  const check = portfolioBudgetCheck(equity, bot.coins.length);
  const text = portfolioBudgetText(check, equity, bot.coins.length, dollarText);
  // while most of the money is still to be bought: whether the limits let it buy within a day
  const building = !book?.paper && (book?.investedUsd ?? 0) < equity / 2;
  const build = building ? portfolioBuildText(portfolioBuildDays(equity, bot.coins.length, bot.maxTradeUsd, bot.maxDayUsd, MAX_ACTIONS_PER_DAY), bot.maxDayUsd, MAX_ACTIONS_PER_DAY, dollarText) : undefined;
  if (!text && !build) return null;
  return h(
    'p',
    { class: `small alert ${check.level === 'never' || check.level === 'some' ? 'warn' : 'info'} portfolio-small` },
    icon('info'),
    [text, build].filter(Boolean).join(' '),
  );
}

/**
 * Which money of the wallet is the bot's: the stablecoins kept for it (for the other bots locked), what lies in its
 * vault and in coins, and what the wallet lacks of its budget.
 */
function walletBox(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const capital = portfolioCapital(bot, state);
  const cash = book?.cash && !book.cash.paper ? book.cash : undefined;
  const parts: Child[] = [
    h(
      'div',
      { class: 'row space portfolio-wallet-head' },
      h('span', { class: 'bots-label' }, 'Im Wallet für den Bot'),
      h('span', { class: 'small muted portfolio-source' }, bot.source ? `Geld aus ${sourceText(bot)}` : 'Geld aus: automatisch'),
    ),
  ];
  const line = (text: string) => h('p', { class: 'small muted portfolio-wallet-note' }, text);
  if (bot.mode === 'test') {
    parts.push(line('Testmodus: Er rechnet nur auf dem Papier, im Wallet legt er nichts für sich zurück.'));
  } else if (!bot.enabled) {
    parts.push(line('Ausgeschaltet: Im Wallet ist nichts für ihn zurückgelegt.'));
  } else {
    const view = book && !book.paper ? hooks.runner.portfolioWallet(bot.id) : undefined;
    if (!view) {
      parts.push(line(book && !book.paper ? 'Wird gerade gelesen …' : `Beim nächsten Durchlauf legt er ${dollarText(capital.free)} aus ${sourceText(bot)} für sich zurück.`));
    } else {
      const rows: Child[] = view.parts.map((part) =>
        h(
          'li',
          { class: 'portfolio-wallet-part' },
          inlineLogo(chainLogoUrl(part.chainId)),
          h('strong', {}, `${tokenAmountText(part.amount)} ${part.symbol}`),
          h('span', { class: 'small muted' }, ` auf ${chainLabel(part.chainId)}`),
        ),
      );
      if (cash) rows.push(h('li', { class: 'portfolio-wallet-part' }, icon('vault'), h('strong', {}, dollarText(cash.valueUsd ?? cash.inUsd ?? 0)), h('span', { class: 'small muted' }, ` in ${cash.name} (${chainLabel(cash.chainId)})`)));
      if (capital.inCoins > 0) rows.push(h('li', { class: 'portfolio-wallet-part' }, icon('trend'), h('strong', {}, dollarText(book?.investedUsd ?? capital.inCoins)), h('span', { class: 'small muted' }, ' in Coins (Liste unten)')));
      parts.push(rows.length ? h('ul', { class: 'portfolio-wallet-list' }, ...rows) : line('Gerade nichts: sein ganzes Budget steckt in Coins.'));
      if (view.missingUsd >= 0.01) {
        parts.push(
          h(
            'p',
            { class: 'small alert warn portfolio-wallet-missing' },
            icon('info'),
            `Im Wallet fehlen ${dollarText(view.missingUsd)} seines Budgets: ` +
              (bot.source ? `Auf ${chainLabel(bot.source.chainId)} liegt nicht genug ${bot.source.symbol ?? 'Stablecoin'} (oder andere Bots halten es). ` : 'Auf seinen Chains liegen nicht genug freie Stablecoins. ') +
              'Er kauft nur mit dem, was da ist. Lege nach oder setze das Budget kleiner („Budget ändern“).',
          ),
        );
      }
      parts.push(line(`Diese Stablecoins sind für die anderen Bots gesperrt; du selbst kannst weiter darüber verfügen. ${view.at ? `Stand ${whenText(view.at).replace(/^um /, '')}.` : 'Wird neu gelesen …'}`));
    }
  }
  return h('div', { class: 'portfolio-wallet' }, ...parts);
}

/** What lies in a vault for a bot, for its card: where, how much went in, what it is worth, at which rate. */
export interface ParkedView {
  name: string;
  protocol: string;
  chainId: string;
  /** Interest only worked out (the test mode). */
  paper?: boolean;
  /** Dollars put in (undefined: not known, a vault of an older app). */
  inUsd?: number;
  /** What it is worth now (dollars). */
  valueUsd: number;
  /** Interest per year (percent, without reward tokens). */
  apy: number;
  /** Interest so far (dollars), with what earlier vaults brought. */
  earnedUsd?: number;
  /** The vault's total value locked (the finder's). */
  tvlUsd?: number;
}

/** Where a bot's money lies in a vault: the vault, then put in, worth now, rate and interest so far. */
export function parkedBox(view: ParkedView, className = ''): HTMLElement {
  const perDay = (view.valueUsd * view.apy) / 100 / 365;
  return h(
    'div',
    { class: `parked-box ${className}`.trim() },
    h(
      'div',
      { class: 'parked-head' },
      icon('vault'),
      h(
        'span',
        {},
        h('strong', {}, view.name),
        h('span', { class: 'small muted' }, ` · ${view.protocol} · ${chainLabel(view.chainId)}${view.tvlUsd ? ` · TVL\u00a0${compactDollars(view.tvlUsd).replace(/ /g, '\u00a0')}` : ''}${view.paper ? ' · auf dem Papier' : ''}`),
      ),
    ),
    h(
      'div',
      { class: 'bots-stats parked-stats' },
      stat(view.paper ? 'Gerechnet mit' : 'Eingezahlt', view.inUsd !== undefined ? dollarText(view.inUsd) : '–'),
      stat('Wert jetzt', dollarText(view.valueUsd)),
      stat('APR', `${rateText(view.apy)}`),
      stat('Zinsen bisher', view.earnedUsd !== undefined ? signedDollars(view.earnedUsd) : '–'),
    ),
    perDay >= 0.005
      ? h('p', { class: 'small muted parked-rate' }, `Bei der APR von jetzt ≈ ${dollarText(perDay)} am Tag, ≈ ${dollarText(perDay * 30)} im Monat (ohne Reward-Token; der Zins eines Vaults schwankt).`)
      : null,
  );
}

/** Where the free money earns interest (or why not), with the switch the user agrees with. */
function cashLine(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const book = state.portfolio;
  const cash = book?.cash;
  const capital = portfolioCapital(bot, state);
  const parkedIn = cash && !cash.paper ? (cash.inUsd ?? 0) : 0;
  const inWallet = Math.max(0, capital.free - parkedIn);
  const interest = (book?.interestUsd ?? 0) + (cash && !cash.paper ? (cash.valueUsd ?? 0) - (cash.inUsd ?? 0) : 0);
  const parts: Child[] = [];
  let text: string;
  if (!bot.parkCash) {
    const review = book?.review?.cash;
    const best = hooks.runner.cashChoices(bot.id)[0];
    text =
      `Freies Geld: ${dollarText(capital.free)} als Stablecoin im Wallet, ohne Zinsen; andere Bots fassen es nicht an.` +
      (best ? ` Möglich wären gerade ${rateText(best.counted)} in ${best.name} (${best.protocol}, ${chainLabel(best.chainId!)}, TVL ${compactDollars(best.tvlUsd)}).` : '') +
      (review ? ` Im Rückblick hätten Zinsen ${signedPercent(review.total)} statt ${signedPercent(book!.review!.total)} gebracht.` : '') +
      (cash && !cash.paper ? ` Noch in ${cash.name}: ${dollarText(cash.valueUsd ?? cash.inUsd ?? 0)}; der Bot holt es beim nächsten Durchlauf zurück.` : '');
  } else if (cash) {
    text = cash.paper
      ? `Freies Geld verzinst auf dem Papier mit der APR des besten passenden Vaults.`
      : `Freies Geld verzinst: Vor einem Kauf holt der Bot das Nötige heraus; er zählt nur seine eigenen Anteile.${inWallet >= 1 ? ` Im Wallet (noch ohne Zinsen): ${dollarText(inWallet)}.` : ''}`;
    parts.push(
      parkedBox(
        {
          name: cash.name,
          protocol: cash.protocol,
          chainId: cash.chainId,
          paper: cash.paper,
          inUsd: cash.paper ? capital.free : cash.inUsd,
          valueUsd: cash.paper ? capital.free : (cash.valueUsd ?? cash.inUsd ?? 0),
          apy: cash.apy,
          earnedUsd: interest,
          tvlUsd: hooks.runner.finderVault(cash.poolId)?.tvlUsd,
        },
        'portfolio-parked',
      ),
    );
  } else {
    const best = hooks.runner.cashChoices(bot.id)[0];
    const now = Date.now();
    const why = book?.parkNote;
    const lookAt = book?.parkLookAt;
    text =
      `Freies Geld verzinsen: erlaubt. ${dollarText(capital.free)} liegen gerade im Wallet` +
      (capital.free < PORTFOLIO_CASH_MIN_USD
        ? `; unter ${dollarText(PORTFOLIO_CASH_MIN_USD)} parkt er nicht.`
        : why
          ? `, noch nicht geparkt: ${why.text}${lookAt !== undefined && lookAt > now ? ` Nächster Versuch ${whenText(lookAt, now)}.` : ''}`
          : `; der Bot parkt sie beim nächsten Durchlauf, wenn nichts zu kaufen ist` +
            (best ? `, wohl in ${best.name} (${best.protocol}, ${chainLabel(best.chainId!)}) mit ${rateText(best.counted)}.` : ', in einem großen Stablecoin-Vault (ab 5 Mio. $).')) +
      (Math.abs(interest) >= 0.005 ? ` Zinsen bisher ${signedDollars(interest)}.` : '');
  }
  const button = bot.parkCash
    ? h('button', { type: 'button', class: 'secondary small-button portfolio-cash-off', onclick: () => parkOffDialog(bot, state, hooks) }, 'Zinsen ausschalten')
    : h('button', { type: 'button', class: 'secondary small-button portfolio-cash-allow', onclick: () => parkDialog(bot, state, hooks) }, icon('sprout'), 'Zinsen erlauben …');
  return h(
    'div',
    { class: `portfolio-cash-box${bot.parkCash ? ' on' : ''}` },
    h('p', { class: `small portfolio-cash${cash || bot.parkCash ? ' on' : ' muted'}` }, icon('sprout'), h('span', {}, text)),
    ...parts,
    h('div', { class: 'actions' }, button),
  );
}

/** The user's consent to interest on the free money: what it does, what it risks, then (with real money) fingerprint/PIN. */
function parkDialog(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): void {
  const review = state.portfolio?.review;
  const paper = bot.mode === 'test';
  hooks.openDialog(
    'Zinsen auf freies Geld erlauben?',
    [
      h(
        'p',
        { class: 'small' },
        'Was von seinem Budget gerade nicht in Coins steckt, legt der Bot in einem großen Stablecoin-Vault des Vault-Finders an und holt es vor einem Kauf zurück.',
      ),
      h(
        'ul',
        { class: 'bots-lines small' },
        h('li', {}, 'Nur Vaults mit mindestens 5 Mio. $, 14 Tagen Verlauf, ohne Sperrfrist, im gleichen Stablecoin und mit einem Monat Zinsen über dem Dreifachen des Gases.'),
        h('li', {}, 'Er nimmt nur sein eigenes Budget und zählt und holt nur seine eigenen Anteile am Vault: Geld anderer Bots oder deine eigene Einzahlung im selben Vault bleiben, wo sie sind.'),
        h('li', {}, 'Sein freies Geld ist für die anderen Bots gesperrt, auch für den Zins-Optimierer.'),
        choiceLine(bot, state, hooks),
        review?.cash ? h('li', {}, `Im Rückblick: ${signedPercent(review.cash.total)} statt ${signedPercent(review.total)} ohne Zinsen.`) : null,
        h('li', {}, 'Risiko: Ein Vault ist ein Vertrag und kann Fehler haben; ist er gerade ausgeliehen, gibt er vielleicht nicht sofort alles frei. Ausschalten geht jederzeit.'),
      ),
      paper ? h('p', { class: 'small muted' }, 'Im Testmodus rechnet er die Zinsen nur auf dem Papier, mit dem Zins des besten passenden Vaults.') : null,
    ],
    'Erlauben',
    () => {
      const apply = () => {
        try {
          hooks.runner.setParkCash(bot.id, true);
          hooks.toast('Zinsen auf freies Geld erlaubt.');
        } catch (error) {
          hooks.toast((error as Error).message, true);
        }
      };
      if (paper) {
        apply();
        return true;
      }
      // real money into a vault is confirmed like a transaction
      void hooks.authenticate('Zinsen auf freies Geld erlauben').then((ok) => {
        if (ok) apply();
      });
      return true;
    },
  );
}

/** The vault the bot would use now, with its rate and what would go in. */
function choiceLine(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): HTMLElement {
  const best = hooks.runner.cashChoices(bot.id)[0];
  const free = portfolioCapital(bot, state).free;
  if (!best) return h('li', {}, 'Gerade passt kein Vault (die Daten des Vault-Finders fehlen oder kein Vault erfüllt die Regeln): dann bleibt das Geld im Wallet.');
  return h(
    'li',
    { class: 'portfolio-cash-choice' },
    `Jetzt wäre es ${best.name} (${best.protocol}, ${chainLabel(best.chainId!)}, TVL ${compactDollars(best.tvlUsd)}) mit ${rateText(best.counted)} im Jahr; frei sind ${dollarText(free)} (≈ ${dollarText((free * best.counted) / 100 / 12)} Zinsen im Monat).`,
  );
}

/** Off again: the bot takes its own money out of the vault at its next look. */
function parkOffDialog(bot: PortfolioBot, state: BotState, hooks: TraderViewHooks): void {
  const cash = state.portfolio?.cash;
  hooks.openDialog(
    'Zinsen ausschalten?',
    [
      h(
        'p',
        { class: 'small' },
        cash && !cash.paper
          ? `Beim nächsten Durchlauf holt der Bot seine Anteile aus ${cash.name} (${dollarText(cash.valueUsd ?? cash.inUsd ?? 0)}); danach bleibt sein freies Geld als Stablecoin im Wallet.`
          : 'Sein freies Geld bleibt dann als Stablecoin im Wallet, ohne Zinsen.',
      ),
    ],
    'Ausschalten',
    () => {
      try {
        hooks.runner.setParkCash(bot.id, false);
        hooks.toast('Zinsen auf freies Geld ausgeschaltet.');
      } catch (error) {
        hooks.toast((error as Error).message, true);
      }
      return true;
    },
  );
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
          message.textContent = readable((error as Error).message);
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
    // why a coin has no signal: no market at Hyperliquid, or too few days for the averages yet
    const days = book?.young?.[coin];
    const why = signal
      ? undefined
      : book?.noData?.includes(coin)
        ? 'Hyperliquid hat für diesen Coin keine Tageskerzen: der Bot kann ihn nicht handeln. Am besten aus der Liste nehmen.'
        : days !== undefined
          ? `Erst ${days} Tage Kursdaten: er zählt ab ${MIN_DAYS} Tagen (für den 50-Tage-Schnitt und etwas Vorlauf).`
          : undefined;
    const blocked = book?.blocked?.[coin] ?? why;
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
        h('span', {}, h('span', { class: 'muted' }, holding?.price !== undefined ? 'Kurs ' : 'Schluss '), holding?.price !== undefined ? priceUsdText(holding.price) : signal ? priceUsdText(signal.close) : '–'),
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
      (review.perps
        ? `${review.coins} ${review.coins === 1 ? 'Coin' : 'Coins'}, ${review.trades} ${review.trades === 1 ? 'Order' : 'Orders'}, im Schnitt Positionen für das ${num(review.exposure, 2)}-Fache des Kapitals; nach Kosten von ${percentText(PERPS_COST_PER_SIDE)} je Order. `
        : `${review.coins} ${review.coins === 1 ? 'Coin' : 'Coins'}, ${review.trades} ${review.trades === 1 ? 'Kauf oder Verkauf' : 'Käufe und Verkäufe'}, im Schnitt ${percentText(review.exposure)} in Coins; nach Kosten von ${percentText(PORTFOLIO_COST_PER_SIDE)} je Tausch. `) +
        (better
          ? 'Die Regel lag über dem Halten der Coins.'
          : 'Halten lag diesmal vorn (in starken Anstiegen ist die Regel nicht immer ganz dabei); sie fiel dafür deutlich weniger tief.'),
    ),
    review.years.length
      ? h('p', { class: 'small portfolio-years' }, ...review.years.map(([year, change]) => h('span', { class: change >= 0 ? 'good' : 'bad' }, `${year}: ${signedPercent(change)}`)))
      : null,
    review.perps
      ? h(
          'p',
          { class: 'small portfolio-perps-review' },
          `Auf Hyperliquid mit Hebel ${num(review.perps.leverage, 1)}×${review.perps.shorts ? ' und Shorts' : ''}: Funding ${signedPercent(-review.perps.fundingPaid)} des Startkapitals (mit Hyperliquids Grundsatz gerechnet), Stop an der Börse ${percentText(perpsStopDistance(review.perps.leverage))} vom Kurs.` +
            (review.perps.spot ? ` Dieselben Coins ohne Hebel auf DEXen: ${signedPercent(review.perps.spot.total)} (größter Rückgang −${percentText(review.perps.spot.maxDrawdown)}).` : '') +
            (review.perps.liquidatedAt ? ` Liquidiert am ${dateText(review.perps.liquidatedAt)}.` : ' Keine Liquidation in diesen Tagen.'),
        )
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

function honestList(perps = false): HTMLElement {
  return h(
    'ul',
    { class: 'bots-lines small' },
    h('li', {}, 'Die Regel sagt keine Kurse voraus. Sie hält Coins, die über ihren Durchschnitten von 40, 80 und 160 Tagen liegen, und verkauft, wenn sie darunter fallen. So verpasst sie den Anfang eines Anstiegs und verkauft nach dem ersten Teil eines Absturzes.'),
    h('li', {}, 'Gemessen an echten Tageskursen (Hyperliquid, Juni 2021 bis Dezember 2026, nach Kosten): weniger tiefe Rückgänge als Halten und über die ganze Zeit mehr; in einem starken, ruhigen Anstieg liegt Halten vorn.'),
    perps
      ? h(
          'li',
          {},
          'Mit Hebel: Gewinne und Verluste wachsen mit ihm, die Rückgänge waren im Rückblick zwei- bis dreimal so tief, und Funding kostet die Longs Geld (seit 2021 gut 30 % des Kapitals). Ein Stop an der Börse kann bei einem Sturz schlechter ausgeführt werden als sein Preis.',
        )
      : null,
    h('li', {}, perps ? 'Nur mit dem Budget, das du zuweist. Der Not-Stopp verkauft alles, wenn das Kapital zu weit fällt; ein Kurssturz zwischen zwei Prüfungen trifft ihn trotzdem.' : 'Ohne Hebel, ohne Leerverkauf, nur mit dem Budget, das du zuweist. Der Not-Stopp verkauft alles, wenn das Kapital zu weit fällt; ein Kurssturz zwischen zwei Prüfungen trifft ihn trotzdem.'),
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

/** A rate in percent (5.123 → "5,12 %"). */
function rateText(percent: number): string {
  return `${percent.toLocaleString('de-DE', { maximumFractionDigits: percent < 10 ? 2 : 1 })} %`;
}

/** "20 Mio. $", "450 Tsd. $". */
function compactDollars(usd: number): string {
  if (usd >= 1e9) return `${(usd / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mrd. $`;
  if (usd >= 1e6) return `${(usd / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio. $`;
  if (usd >= 1e3) return `${Math.round(usd / 1e3).toLocaleString('de-DE')} Tsd. $`;
  return dollarText(usd);
}

function signedDollars(value: number): string {
  return signed(value, Math.abs(value) < 0.005 ? '0,00 $' : dollarText(Math.abs(value)));
}

/** "18.12.26". */
function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' });
}

function dateText(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

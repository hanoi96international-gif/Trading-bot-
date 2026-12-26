// The plan of the two traders, for the box "Plan" at the top of their pages: what they do now, at which daily close they
// buy and sell next, and what the money does meanwhile. Asked for by the user after weeks without a trade: the rule had
// a plan all along (stay out until the trend turns), the card did not say it.
import { type BotState, type PortfolioBot, dollarText, percentText, portfolioCapital, priceUsdText } from '../bots.ts';
import { signed } from '../signed.ts';
import type { LearnerState } from '../trading/learner.ts';
import { type CoinSignal, PORTFOLIO_MIN_TRADE_USD, REBALANCE_BAND, portfolioBudgetCheck, weightOf } from '../trading/portfolio.ts';
import { CYCLE_VARIANT } from '../trading/strategies.ts';

export interface BotPlan {
  /** "Abwarten: …" */
  now: string;
  lines: { label: string; items: string[] }[];
}

/** Coins named in one line of the plan, the nearest first. */
const SHOWN = 3;

const share = (value: number) => signed(value, percentText(Math.abs(Math.round(value * 1000) / 10)));
const day = (at: number) => new Date(at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** "über etwa 1.950 $ (+23 %)": a daily close a bot waits for, and how far away it is from the last one. */
export function closeText(side: 'above' | 'below', at: number, close: number): string {
  const word = side === 'above' ? 'über' : 'unter';
  const price = `${word} etwa ${Number(at.toPrecision(4)).toLocaleString('de-DE', { maximumSignificantDigits: 4 })} $`;
  // old days leave the average: a price that stays may be enough
  const there = side === 'above' ? at <= close : at >= close;
  return there ? `${price} (dort steht der Kurs schon)` : `${price} (${share(at / close - 1)})`;
}

/** "Rechnet einmal am Tag …": how seldom it trades, so that weeks without a trade do not look like a fault. */
function rhythm(perYear: number | undefined, when: string | undefined, fewer = false): { label: string; items: string[] } {
  const often = perYear === undefined ? [] : [`Im Rückblick etwa ${Math.max(1, Math.round(perYear))} Käufe und Verkäufe im Jahr${fewer ? ', mit diesem Budget deutlich weniger' : ''}, meist in Schüben: Wochen ohne Trade gehören dazu.`];
  return { label: 'Rechnet', items: [`Einmal am Tag nach dem Tagesschluss${when ? `, nächstes Mal ${when}` : ''}.`, ...often] };
}

export function portfolioPlan(bot: PortfolioBot, state: BotState, when?: string): BotPlan | undefined {
  const book = state.portfolio;
  const signals = book?.signals ?? [];
  if (!book || book.halted || !signals.length) return undefined;
  const perps = bot.venue === 'perps';
  const shorts = perps && Boolean(bot.shorts);
  const equity = book.equityUsd ?? portfolioCapital(bot, state).capital;
  const held = new Map(
    perps
      ? Object.entries(book.perps ?? {}).map(([coin, position]) => [coin, Math.abs(position.size) * (position.markPx ?? position.entryPx)])
      : Object.entries(book.holdings).map(([coin, holding]) => [coin, (Number(holding.amount) / 10 ** holding.decimals) * (holding.price ?? 0)]),
  );
  const down = signals.filter((signal) => signal.up === 0).length;
  const all = signals.length;
  const now = shorts
    ? `Dem Trend folgen: ${all - down} von ${all} ${all === 1 ? 'Coin' : 'Coins'} über mindestens einem Durchschnitt, der Rest wird short gehalten.`
    : down === all
      ? `Abwarten: ${all === 1 ? 'Der Coin ist' : `Alle ${all} Coins sind`} im Abwärtstrend, das Geld bleibt in Dollar.`
      : down * 2 >= all
        ? `Meist abwarten: ${down} von ${all} Coins sind im Abwärtstrend, das meiste Geld bleibt in Dollar.`
        : `Dabei sein: ${all - down} von ${all} Coins liegen über mindestens einem ihrer Durchschnitte.`;
  // the next step of a coin counts when it leads to a swap (the same limits as portfolioMoves)
  const band = Math.max(PORTFOLIO_MIN_TRADE_USD, (REBALANCE_BAND * equity) / Math.max(1, bot.coins.length));
  const adds = (signal: CoinSignal) => {
    const value = held.get(signal.coin) ?? 0;
    const gap = weightOf(signal.up + 1, signal.of, signal.vol, signal.slot ?? 0, bot.risk) * equity - value;
    return gap >= (value < PORTFOLIO_MIN_TRADE_USD ? PORTFOLIO_MIN_TRADE_USD : band) ? gap : 0;
  };
  const buys = signals.filter((signal) => signal.next !== undefined && (perps || adds(signal) > 0)).sort((a, b) => a.next! / a.close - b.next! / b.close);
  const sells = signals.filter((signal) => signal.lose !== undefined && (shorts || held.has(signal.coin))).sort((a, b) => b.lose! / b.close - a.lose! / a.close);
  const lines: BotPlan['lines'] = [];
  lines.push({
    label: shorts ? 'Geht mehr long, wenn ein Tag so schließt' : buys.length ? 'Kauft, wenn ein Tag so schließt' : 'Kauft',
    items: buys.length
      ? buys.slice(0, SHOWN).map((signal) => `${signal.coin} ${closeText('above', signal.next!, signal.close)}${perps ? '' : `: für ${dollarText(adds(signal))}`}`)
      : signals.every((signal) => signal.next === undefined)
        ? ['Nichts mehr: Alle Coins haben ihren vollen Anteil.']
        : [`Mit der nächsten Stufe noch nichts: Jeder Kauf läge unter ${dollarText(PORTFOLIO_MIN_TRADE_USD)}, so kleine lässt er aus.`],
  });
  if (sells.length) {
    lines.push({
      label: shorts ? 'Geht mehr short, wenn ein Tag so schließt' : 'Verkauft, wenn ein Tag so schließt',
      items: sells.slice(0, SHOWN).map((signal) => `${signal.coin} ${closeText('below', signal.lose!, signal.close)}${shorts ? '' : `: ${signal.up > 1 ? 'einen Teil' : 'alles'}`}`),
    });
  }
  if (!perps) {
    const free = portfolioCapital(bot, state).free;
    if (free >= 1) {
      lines.push({
        label: 'Bis dahin',
        items: [
          book.cash
            ? `${dollarText(free)} freies Geld ${book.paper ? 'verzinst er auf dem Papier mit' : 'bringen'} ${percentText(book.cash.apy ?? 0)} im Jahr.`
            : `${dollarText(free)} liegen in Dollar${bot.parkCash ? ', verzinst, sobald ein Vault passt' : ' ohne Zinsen (weiter unten einschaltbar)'}.`,
        ],
      });
    }
  }
  lines.push(rhythm(book.review && book.review.days >= 90 ? (book.review.trades / book.review.days) * 365 : undefined, when, !perps && portfolioBudgetCheck(equity, bot.coins.length).level !== 'ok'));
  return { now, lines };
}

export function traderPlan(learner: LearnerState | undefined, symbol: string, price: number | undefined, when?: string): BotPlan | undefined {
  if (!learner) return undefined;
  const lines: BotPlan['lines'] = [];
  const position = learner.position;
  const one = (label: string, ...items: string[]) => lines.push({ label, items });
  const result = position && price ? ` (${share(price / position.entry - 1)})` : '';
  if (!learner.cycle) {
    if (position) {
      one('Verkauft', `Unter ${priceUsdText(position.stop)}${position.target > 0 ? `, über ${priceUsdText(position.target)}` : ''} oder wenn der Einstieg nicht mehr gilt.`);
      return { now: `Dabei: ${symbol} seit ${day(position.entryAt)}${result}.`, lines };
    }
    const champion = learner.summary?.champion;
    if (champion) return { now: `Warten auf das nächste Signal: ${champion.name}.`, lines: [{ label: 'Dann', items: ['Kauft er und setzt Stopp und Ziel gleich dazu.'] }] };
    return {
      now: 'Kein Handel: Von den bekannten Einstiegen bringt gerade keiner nach Kosten etwas.',
      lines: [{ label: 'Was hilft', items: ['„Umstellen“ gibt ihm einen festen Plan nach dem Marktzyklus, mit Kursen für Kauf und Verkauf.'] }],
    };
  }
  const { cycle } = learner;
  const plan = position ? cycle.plan?.sell : cycle.plan?.buy;
  // the coin is Bitcoin itself: said once
  const same = plan?.coin !== undefined && plan.market !== undefined && Math.abs(plan.coin[1] / plan.market[1] - 1) < 0.02;
  const perYear = learner.replay && learner.replay.candles >= 180 ? ((learner.replay.trades * 2) / learner.replay.candles) * 365 : undefined;
  if (position) {
    const ends = [
      ...(plan?.coin ? [`${symbol} ${closeText('below', ...plan.coin)}`] : []),
      ...(plan?.market && !same ? [`Bitcoin ${closeText('below', ...plan.market)}`] : []),
    ];
    if (ends.length) one('Verkauft, wenn ein Tag so schließt', ends.join(', oder '));
    else one('Verkauft', 'Sobald der Trend des Coins oder der von Bitcoin bricht.');
    one('Notstopp', `Jederzeit bei ${priceUsdText(position.stop)}.`);
    lines.push(rhythm(perYear, when));
    return { now: `Dabei: ${symbol} seit ${day(position.entryAt)}${result}. Er bleibt, solange der Trend hält.`, lines };
  }
  const starts = [
    ...(plan?.coin ? [`${symbol} ${closeText('above', ...plan.coin)}`] : []),
    ...(plan?.market && !same ? [`Bitcoin ${closeText('above', ...plan.market)}`] : []),
  ];
  const now = plan?.coin && plan.market && !same ? `Abwarten: ${symbol} und Bitcoin sind im Abwärtstrend, das Geld bleibt in Dollar.` : plan?.coin ? `Abwarten: Der Trend von ${symbol} zeigt nicht nach oben, das Geld bleibt in Dollar.` : plan?.market ? 'Abwarten: Der Trend stimmt, aber Bitcoin zieht noch nach unten.' : (cycle.why ?? 'Wartet auf den nächsten Tagesschluss.');
  if (starts.length) one('Kauft, wenn ein Tag so schließt', starts.join(', und '));
  one('Verkauft dann', `Wenn der Trend bricht, im Notfall ${percentText(cycle.rule.stop * 100)} unter dem Kaufkurs.`);
  const last = learner.trades.find((trade) => trade.variant === CYCLE_VARIANT.id);
  if (last) one('Zuletzt', `Verkauft am ${day(last.exitAt)} (${share(last.ret)}).`);
  lines.push(rhythm(perYear, when));
  return { now, lines };
}

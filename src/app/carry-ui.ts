// Card block of the funding carry (Reiter Bots): where the capital is, what it earned, and what each coin paid lately.
import { type BotState, type CarryBot, dollarText, percentText } from '../bots.ts';
import { CARRY_EDGE, carryCoin, spotShare, switchCost } from '../trading/carry.ts';
import { type Child, h, num } from './dom.ts';
import { icon } from './icons.ts';

export function carryBlock(bot: CarryBot, state: BotState): HTMLElement {
  const book = state.carry;
  const parts: Child[] = [];
  if (!book) {
    parts.push(h('p', { class: 'small muted' }, 'Liest beim ersten Durchlauf das Funding der letzten drei Wochen.'));
    return h('div', { class: 'carry-box' }, ...parts);
  }
  const share = spotShare(bot.leverage);
  const info = book.coin ? carryCoin(book.coin) : undefined;
  const value = book.valueUsd ?? bot.budgetUsd;
  parts.push(
    h(
      'div',
      { class: 'carry-stats' },
      h('div', { class: 'pool-stat' }, h('span', { class: 'small muted' }, book.paper ? 'Wert (Papier)' : 'Wert'), h('strong', {}, dollarText(value))),
      h('div', { class: 'pool-stat' }, h('span', { class: 'small muted' }, 'Funding bisher'), h('strong', { class: book.fundingUsd >= 0.005 ? 'good' : book.fundingUsd <= -0.005 ? 'bad' : '' }, dollarText(book.fundingUsd))),
      h('div', { class: 'pool-stat' }, h('span', { class: 'small muted' }, 'Gebühren'), h('strong', {}, dollarText(book.feesUsd))),
    ),
  );
  if (info && book.size) {
    parts.push(
      h(
        'p',
        { class: 'small carry-legs' },
        icon('swap'),
        `${book.closing ? 'Wird geschlossen: ' : ''}${num(book.size, 6)} ${info.spot} im Spot-Konto und ${num(book.size, 6)} ${info.perp} short` +
          (book.refPx ? ` (ausgeglichen bei ${dollarText(book.refPx)})` : '') +
          (book.stopPx ? `, Stop des Shorts bei ${dollarText(book.stopPx)}` : '') +
          '.',
      ),
    );
  } else parts.push(h('p', { class: 'small muted carry-legs' }, book.next ? `Wechselt nach ${book.next}.` : 'Kein Carry offen: das USDC wartet.'));
  if (book.why) parts.push(h('p', { class: 'small muted' }, book.why));
  if (book.yields) {
    const rows = Object.entries(book.yields).sort((a, b) => b[1] - a[1]);
    parts.push(
      h(
        'table',
        { class: 'carry-yields small' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Coin'), h('th', {}, 'Funding 3 Wochen'), h('th', {}, `Aufs Kapital (${bot.leverage}×)`))),
        h(
          'tbody',
          {},
          ...rows.map(([coin, apr]) =>
            h(
              'tr',
              { class: coin === book.coin ? 'chosen' : '' },
              h('td', {}, coin === book.coin ? `${coin} ✓` : coin),
              h('td', {}, `${percentText(apr)} im Jahr`),
              h('td', {}, percentText(apr * share)),
            ),
          ),
        ),
      ),
      h('p', { class: 'small muted' }, `Wechsel erst ab ${CARRY_EDGE} Punkten mehr aufs Kapital (ein Wechsel kostet etwa ${percentText(switchCost(bot.leverage) * 100)} davon).`),
    );
  }
  if (!book.paper && (book.spotUsdc !== undefined || book.perpUsdc !== undefined)) {
    parts.push(h('p', { class: 'small muted carry-usdc' }, `USDC auf HyperCore: Spot ${dollarText(book.spotUsdc ?? 0)}, Perps frei ${dollarText(book.perpUsdc ?? 0)}.`));
  }
  return h('div', { class: 'carry-box' }, ...parts);
}

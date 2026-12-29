// The APR of a new position by the width of its range, on the cards of the finder: in short on the closed card (what a
// position gets, the better way of holding it), and as a table with where it comes from in the opened one.
import { FINDER_RANGES, type FinderPool, RANGE_APR_USD, type GaugeAprs, bestRangeAprs, earnsText, emptyAtPrice, farmKeepsFees, hourApr, rangeApr } from '../pools.ts';
import { append, compactUsd, h, num, percent } from './dom.ts';
import type { RangeReader } from './range-reader.ts';

/** A percent that can be very large (the APR of the narrowest range of a pool): thousands and millions in words, never more than two decimals. */
export function bigPercent(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '–';
  if (value >= 1e6) return `${num(value / 1e6, value >= 1e7 ? 0 : 1)} Mio. %`;
  if (value >= 1e5) return `${num(value / 1e3, 0)} Tsd. %`;
  return value >= 0 && value < 0.1 ? `${num(value, 2)} %` : percent(value);
}

/**
 * What the APR of a pool or a vault is made of: `base` (fees, interest) and the rewards on top, as a bar of two parts.
 * One source alone needs no bar, only its name after `what`; `base.value` undefined: the source does not say.
 * `earns`: what a position earns where that is more than `base` although the APR counts no rewards (a farming token
 * nobody names an APR for).
 */
export function aprSplit(what: string, base: { name: string; value: number | undefined }, reward: number, earns = ''): HTMLElement | null {
  const parts: [string, string, number][] = [];
  if (base.value !== undefined) parts.push(['fees', base.name, base.value]);
  if (reward > 0) parts.push(['rewards', 'Rewards', reward]);
  if (!parts.length) return null;
  const shown = parts.filter(([, , value]) => value > 0);
  if (shown.length < 2) return h('div', { class: 'apr-split small muted' }, reward > 0 ? `${what}: nur Rewards` : earns ? `${what} ohne Rewards · Position verdient: ${earns}` : `${what}: nur ${base.name}, keine Rewards`);
  const sum = shown.reduce((total, [, , value]) => total + value, 0);
  const bar = h('div', { class: 'apr-bar', 'aria-hidden': 'true' });
  for (const [cls, , value] of shown) {
    const part = h('span', { class: cls });
    part.style.width = `${(100 * value) / sum}%`;
    append(bar, [part]);
  }
  return h('div', { class: 'apr-split' }, bar, h('div', { class: 'apr-legend small' }, ...shown.map(([cls, name, value]) => h('span', { class: `legend ${cls}` }, `${name} ${percent(value)}`))));
}

/** What the numbers of the short row are made of: "Gebühren", "AERO, gestakt", "Gebühren + CAKE in der Farm". */
function madeOf(gauge: GaugeAprs, way: 'both' | 'staked' | 'fees'): string {
  const reward = gauge.reward || 'Rewards';
  const farm = farmKeepsFees(gauge) || gauge.plain === 'farm' ? ' in der Farm' : '';
  if (way === 'both') return `Gebühren + ${reward}${farm}`;
  // (an Aero-like gauge: staked the rewards, unstaked the fees, never both)
  if (way === 'staked') return gauge.plain === 'position' ? reward : farm ? `${reward}${farm}` : `${reward}, gestakt`;
  if (gauge.rewardsUsdYear === undefined) return 'nur Gebühren';
  return gauge.plain ? 'Gebühren' : `Gebühren, ohne Staken${gauge.reward ? ` (statt ${gauge.reward})` : ''}`;
}

/** Said instead of the APR of the fees where no liquidity lies at the price (emptyAtPrice). */
export const NOBODY = 'gerade keine Liquidität am Kurs, deshalb keine APR';
export const EMPTY_AT_PRICE =
  'Am Kurs dieses Pools liegt gerade keine Liquidität: Was eine Position hier an Gebühren bekäme, lässt sich nicht sagen. Der Handel des letzten Tages lief über Liquidität, die inzwischen woanders liegt.';

/**
 * The APR by range on a closed card, one box per width. `gauge`: 'reading' while the liquidity at the price is read,
 * 'unread' where that failed, undefined for a pool the app cannot work it out for (then only its size and what it earns
 * are said). `earns`: that in words (earnsText), for as long as the numbers do not name it.
 */
export function rangeStrip(gauge: GaugeAprs | 'reading' | 'unread' | undefined, widths: readonly number[], tvlUsd: number, earns = ''): HTMLElement {
  const best = typeof gauge === 'object' ? bestRangeAprs(gauge, RANGE_APR_USD) : undefined;
  const waiting = gauge === 'reading';
  // (Fables: the same per dollar whatever the width, and no more than the wallet's Fee Credits allow)
  const flat = best && best.way === 'staked' ? (gauge as GaugeAprs).flatApr : undefined;
  const cells = best ? best.aprs : waiting ? widths.map((width) => ({ percent: width, apr: undefined })) : [];
  const state = waiting ? 'liest die Liquidität am Preis …' : gauge === undefined ? '' : typeof gauge === 'object' && emptyAtPrice(gauge) ? NOBODY : 'APR je Range gerade nicht lesbar';
  const made = best ? madeOf(gauge as GaugeAprs, best.way) : [earns, state].filter(Boolean).join(' · ');
  return h(
    'div',
    { class: `range-strip${waiting ? ' reading' : ''}` },
    flat !== undefined
      ? h('dl', { class: 'range-cells flat' }, h('div', { class: 'range-cell' }, h('dt', {}, 'Jede Range'), h('dd', {}, `bis zu ${bigPercent(flat)}`)))
      : cells.length
      ? h(
          'dl',
          { class: 'range-cells', 'aria-label': `APR je Range einer neuen Position über ${num(RANGE_APR_USD, 0)} $` },
          ...cells.map((cell) => h('div', { class: 'range-cell' }, h('dt', {}, `±${num(cell.percent)} %`), h('dd', {}, waiting ? '…' : bigPercent(cell.apr)))),
        )
      : null,
    h('div', { class: 'range-made small muted' }, h('span', {}, made), h('span', {}, `TVL ${compactUsd(tvlUsd)}`)),
  );
}

/** The strip in a dialog, which is not drawn anew with the page: it fills itself once the pool is read. */
export function liveRangeStrip(reader: RangeReader, pool: FinderPool): HTMLElement {
  const draw = () => rangeStrip(reader.gauge(pool) ?? (reader.pending(pool) ? 'reading' : 'unread'), FINDER_RANGES, reader.checked(pool).tvlUsd, earnsText(pool));
  const read = reader.readNow(pool);
  const box = h('div', { class: 'range-strip-box' }, draw());
  void read.then(() => box.replaceChildren(draw()));
  return box;
}

/**
 * The widths to choose from in a form, each with its APR below it ("±1,5 %", "363 %"); `apr` undefined: not known (yet:
 * `reading`), then only the width.
 */
export function rangeChoice(widths: readonly number[], chosen: number | undefined, apr: (width: number) => number | undefined, reading: boolean, onPick: (width: number) => void): HTMLElement[] {
  return widths.map((width) => {
    const known = apr(width);
    return h(
      'button',
      { type: 'button', class: `chip range-chip${width === chosen ? ' selected' : ''}`, onclick: () => onPick(width) },
      h('span', {}, `±${num(width)} %`),
      known !== undefined || reading ? h('strong', { class: 'range-chip-apr' }, known !== undefined ? bigPercent(known) : '…') : null,
    );
  });
}

/**
 * The APR of a new position in a pool with a gauge by the width of its range (read from the chain): staked the
 * rewards, unstaked the fees, for a position of RANGE_APR_USD; and the number aero.xyz shows (the narrowest range).
 */
export function rangeAprBox(gauge: GaugeAprs, hour?: { hourUsd?: number; kept?: number }): HTMLElement {
  const widths = gauge.ranges.map((range) => range.percent);
  // PancakeSwap's MasterChef and Algebra's farms: "in the farm", and a farmed position keeps its fees
  const chef = gauge.farm === 'masterchef';
  const algebra = gauge.farm === 'algebra';
  const keeps = chef || algebra;
  const fables = gauge.farm === 'fables';
  // no gauge read from the chain (Uniswap, Algebra, Pharaoh …): the fees and a source's rewards on the liquidity at the price
  const plain = gauge.plain;
  const empty = emptyAtPrice(gauge);
  const row = (label: string, staked: boolean) =>
    h(
      'tr',
      {},
      h('th', {}, label),
      ...widths.map((width) => h('td', {}, bigPercent(rangeApr(gauge, width, RANGE_APR_USD, staked)))),
    );
  // a farmed PancakeSwap position gets both: the CAKE and its fees; so does a position in a pool without a gauge
  const both =
    (keeps || plain !== undefined) && gauge.rewardsUsdYear !== undefined && gauge.feesUsdYear !== undefined && !empty
      ? h(
          'tr',
          { class: 'range-apr-total' },
          h('th', {}, 'Zusammen'),
          ...widths.map((width) => {
            const cake = rangeApr(gauge, width, RANGE_APR_USD, true);
            const fees = rangeApr(gauge, width, RANGE_APR_USD, false);
            return h('td', {}, h('strong', {}, bigPercent(cake !== undefined && fees !== undefined ? cake + fees : undefined)));
          }),
        )
      : null;
  // the fees of the last hour alone, below those of the day: some pools change their fee, and their trading comes in waves
  const byHour = gauge.feesUsdYear !== undefined && !empty ? widths.map((width) => hourApr(gauge, width, RANGE_APR_USD, hour?.hourUsd, gauge.feeKept ?? hour?.kept)) : [];
  const hourly = byHour.length && byHour.every((apr) => apr !== undefined) ? byHour : undefined;
  const protocol = chef && gauge.lpFeeShare !== undefined && gauge.lpFeeShare < 1 ? Math.round((1 - gauge.lpFeeShare) * 100) : undefined;
  return h(
    'div',
    { class: 'range-aprs' },
    h('div', { class: 'range-aprs-head small' }, h('strong', {}, 'APR je Range'), h('span', { class: 'muted' }, ` · neue Position ${num(RANGE_APR_USD, 0)} $`)),
    h(
      'table',
      { class: 'range-apr-table' },
      h(
        'thead',
        {},
        h('tr', {}, h('th', {}, ''), ...widths.map((width) => h('th', {}, `±${num(width)} %`))),
        // Meteora: the bins the bot opens for each width (one bin is at least the bin step wide)
        gauge.bins
          ? h('tr', { class: 'range-apr-bins' }, h('th', {}, 'Bins'), ...gauge.bins.counts.map((count) => h('td', {}, num(count, 0))))
          : null,
      ),
      h(
        'tbody',
        {},
        gauge.rewardsUsdYear !== undefined || gauge.flatApr !== undefined
          ? row(
              plain === 'position'
                ? gauge.reward
                  ? `Rewards (${gauge.reward})`
                  : 'Rewards'
                : `${keeps || plain === 'farm' ? 'In der Farm' : 'Gestakt'} (${gauge.reward})`,
              true,
            )
          : null,
        gauge.feesUsdYear !== undefined ? row(keeps || plain ? 'Gebühren' : 'Ohne Staken', false) : null,
        hourly
          ? h('tr', { class: 'range-apr-hour' }, h('th', {}, 'Letzte Stunde'), ...hourly.map((apr) => h('td', {}, bigPercent(apr))))
          : null,
        both,
      ),
    ),
    empty
      ? h('p', { class: 'small muted range-aprs-empty' }, EMPTY_AT_PRICE)
      : null,
    h(
      'details',
      { class: 'small muted range-aprs-note' },
      h(
        'summary',
        {},
        `${fables ? 'Die echte APR kann darunter liegen, auch 0' : 'Gilt nur, solange der Preis in der Range bleibt'}. ` +
          (gauge.tick !== undefined && gauge.reward === 'AERO' ? `aero.xyz zeigt ${bigPercent(gauge.tick)} (engste Range, eine Tick-Spanne). ` : ''),
      ),
      hourly
        ? 'Letzte Stunde: der Handel der letzten Stunde (DexScreener) mit der Gebühr und der Liquidität von jetzt, aufs Jahr gerechnet. Sie schwankt stark, ' +
            'vor allem in Pools mit wechselnder Gebühr und nachts; für die Entscheidung zählt eher der ganze Tag. '
        : '',
      plain
        ? (hasBooks(gauge)
            ? 'Gebühren: was eine Position in der Range seit gestern wirklich bekommen hat (aus den Büchern des Pools auf der Chain, auf einen Tag gerechnet; ' +
              'je breiter die Range, desto weniger je Dollar). Wie viel in den nächsten Stunden gehandelt wird, weiß niemand.'
            : 'Die Gebühren der letzten 24 Stunden, geteilt mit der Liquidität, die gerade am Preis liegt ' +
              '(von der Chain gelesen; je breiter die Range, desto mehr Liquidität teilt mit).') +
            (gauge.bins
              ? ` Meteora legt eine Position auf Bins von je ${num(gauge.bins.step / 100, 2)} %: die Zeile „Bins“ zeigt, wie viele der Bot für die Breite anlegt ` +
                `(mindestens 3, höchstens 69), gerechnet ist mit genau diesen; die Liquidität am Preis ist der Median der fünf Bins um den Preis.`
              : '') +
            (gauge.rewardsUsdYear === undefined
              ? ''
              : plain === 'farm'
                ? ` Die ${gauge.reward} laut DefiLlama bekommen Positionen in der Farm; gerechnet, als wäre die ganze Liquidität am Preis in der Farm (ist es weniger, gibt es mehr).`
                : plain === 'gauge'
                ? ` Die ${gauge.reward} laut DefiLlama bekommen gestakte Positionen; gerechnet, als wäre die ganze Liquidität am Preis gestakt (ist es weniger, gibt es mehr)` +
                  (gauge.reward === 'HYBR' ? ', und mit 80 % je rHYBR, wie der Bot sie in HYBR einlöst.' : '.')
                : gauge.rewardsFromChain
                ? ` Die ${gauge.reward} des Gauges (Rate dieser Woche, von der Chain gelesen) bekommt jede Position in der Range, auch ohne Staken.${ramsesFeeNote(gauge.lpFeeShare)}`
                : ` Die Rewards${gauge.reward ? ` (${gauge.reward})` : ''} laut ${gauge.reward === 'Merkl' ? 'Merkl' : 'DefiLlama'} auf die Liquidität am Preis verteilt (geschätzt).`)
        : fables
        ? 'Fables verteilt die FABLES einer Stunde nach dem Wert der gestakten Liquidität in der Range: jede Breite bekommt dieselbe APR, ' +
            'solange der Preis in der Range bleibt (DefiLlama: Durchschnitt der Epoch). Höchstens so viel, wie die Gebühren der eigenen gestakten ' +
            'Liquidität an Fee Credits bringen (Faktor nicht veröffentlicht): Die echte APR kann darunter liegen, auch 0. Gestakt gehen die ' +
            'Gebühren an die Voter; ungestakt behält die Position ihre Gebühren.' +
            (gauge.feesUsdYear !== undefined
              ? ' „Ohne Staken“: Volumen der letzten 24 Stunden (DexScreener) mal der Gebühr der letzten Stunden, geteilt mit der ganzen Liquidität am Preis, ' +
                'abzüglich 10 % Claim-Gebühr (bei neueren Pools oft 0 %).'
              : ' Was sie gerade bringen, misst die App hier nicht.')
        : chef
        ? `${num(gauge.stakedShare * 100, 0)} % der Liquidität am Preis sind in der Farm. ` +
            'In der Farm behält eine Position ihre Gebühren (sie kommen zu den CAKE dazu). Mit veCAKE-Boost gibt es bis zu doppelt so viel CAKE; die Zahlen rechnen ohne Boost.' +
            (gauge.feesUsdYear !== undefined
              ? ` Gebühren aus dem Volumen der letzten 24 Stunden${protocol !== undefined ? `, ohne den Anteil des Protokolls (${protocol} %)` : ''}.`
              : '')
        : algebra
        ? `${num(gauge.stakedShare * 100, 0)} % der Liquidität am Preis sind in der Farm ` +
            `(von der Chain gelesen). ${algebraFeeNote(gauge.lpFeeShare)}`
        : `${num(gauge.stakedShare * 100, 0)} % der Liquidität am Preis sind gerade gestakt.` +
            (gauge.usual
              ? ' „Gestakt“ rechnet mit der Liquidität, die im Lauf der letzten 24 Stunden am Preis lag: Große Anleger verschieben ihre Ranges ständig, ein einzelner Augenblick sagt wenig.'
              : '') +
            (hasBooks(gauge) ? ' „Ohne Staken“: was eine ungestakte Position in der Range seit gestern wirklich bekommen hat (von der Chain gelesen).' : ''),
      gauge.feesUsdYear === undefined && !fables && !plain && gauge.lpFeeShare !== 0
        ? (keeps ? ' Die Gebühren misst die App hier nicht.' : ' Gebühren für ungestakte Positionen misst die App hier nicht.')
        : '',
    ),
  );
}
/** The fees of the table come from the pool's own books of the last day (src/pool-books.ts). */
export const hasBooks = (gauge: GaugeAprs): boolean => gauge.ranges.some((range) => range.bookedApr !== undefined);

/** Pharaoh, Ramses: what the positions get of the pool's swap fees (the rest goes to the voters). */
function ramsesFeeNote(share: number | undefined): string {
  if (share === undefined || share >= 1) return '';
  if (share <= 0) return ' Alle Gebühren dieses Pools gehen an die Voter.';
  return ` Von den Gebühren behält die Position ${num(share * 100, 0)} %, der Rest geht an die Voter; damit ist hier gerechnet.`;
}

/** Where the fees of an Algebra farm pool go: the share the liquidity keeps (the rest to the voters). */
function algebraFeeNote(share: number | undefined): string {
  if (share === undefined) return '';
  if (share <= 0) return 'Alle Gebühren des Pools gehen an die Voter: Positionen verdienen nur die Rewards der Farm.';
  return `In der Farm behält eine Position ihre Gebühren bis auf den Anteil der Voter (${num((1 - share) * 100, 0)} %).`;
}

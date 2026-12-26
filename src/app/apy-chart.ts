// History of a pool or vault from DefiLlama (yields.llama.fi/chart/<id>): APY and TVL per day, drawn as two small
// line charts (one measure each, never two scales on one axis), with a period switch, a summary and a crosshair
// that names the day and value under the finger.
import { type Child, compactUsd, h, num, percent } from './dom.ts';

export interface HistoryPoint {
  /** Day (ms). */
  at: number;
  apy: number;
  apyBase?: number;
  apyReward?: number;
  tvlUsd: number;
}

export type HistoryPeriod = '30d' | '90d' | '1y' | 'all';

export const PERIOD_NAMES: Record<HistoryPeriod, string> = { '30d': '30 T', '90d': '90 T', '1y': '1 J', all: 'Alles' };
const PERIOD_DAYS: Record<HistoryPeriod, number> = { '30d': 30, '90d': 90, '1y': 365, all: Infinity };
const DAY_MS = 86_400_000;
const SVG = 'http://www.w3.org/2000/svg';

/** The answer of the chart endpoint, sorted by day; points without a day or a number are left out. */
export function parseHistory(raw: unknown): HistoryPoint[] {
  const data = (raw as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data)) return [];
  const points: HistoryPoint[] = [];
  for (const entry of data as Record<string, unknown>[]) {
    const at = Date.parse(String(entry?.timestamp ?? ''));
    const apy = finite(entry?.apy);
    const tvlUsd = finite(entry?.tvlUsd);
    if (!Number.isFinite(at) || apy === undefined || tvlUsd === undefined) continue;
    points.push({ at, apy, apyBase: finite(entry.apyBase), apyReward: finite(entry.apyReward), tvlUsd });
  }
  return points.sort((a, b) => a.at - b.at);
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The points of the last `period`, counted back from the newest point. */
export function inPeriod(points: HistoryPoint[], period: HistoryPeriod): HistoryPoint[] {
  const last = points[points.length - 1];
  if (!last) return [];
  const from = last.at - PERIOD_DAYS[period] * DAY_MS;
  return points.filter((point) => point.at > from);
}

export interface HistoryStats {
  now: number;
  mean: number;
  min: number;
  max: number;
  /** Change of the TVL over the period (share, 0.1 = +10 %). */
  tvlChange?: number;
}

export function historyStats(points: HistoryPoint[]): HistoryStats | undefined {
  if (!points.length) return undefined;
  const apys = points.map((point) => point.apy);
  const first = points[0]!.tvlUsd;
  return {
    now: apys[apys.length - 1]!,
    mean: apys.reduce((sum, apy) => sum + apy, 0) / apys.length,
    min: Math.min(...apys),
    max: Math.max(...apys),
    tvlChange: first > 0 ? points[points.length - 1]!.tvlUsd / first - 1 : undefined,
  };
}

/** Upper end of a value axis: a round number at or above the highest value (1, 2, 2.5, 5 times a power of ten). */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}

const WIDTH = 340;
const HEIGHT = 120;
const PAD = { left: 44, right: 8, top: 8, bottom: 20 };
/** Room between the numbers of the axis and the chart, and the width of one of their characters (style.css: 10px). */
const AXIS_GAP = 6;
const AXIS_CHAR = 5.9;

/**
 * Room left of the chart for the longest number of its axis: "2,5 Mio. $" was cut off to "5 Mio. $" by a fixed one, a
 * wrong number that looks like a right one.
 */
export function axisRoom(labels: readonly string[]): number {
  return Math.max(PAD.left, Math.ceil(Math.max(...labels.map((label) => label.length)) * AXIS_CHAR) + AXIS_GAP);
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

function shortDate(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}

function fullDate(at: number): string {
  return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * One line chart: values over the days of the points, a zero-based axis with three grid lines, the first and last
 * day below. Touching or moving over it shows the day and value at that place.
 */
function lineChart(points: HistoryPoint[], value: (point: HistoryPoint) => number, label: (v: number) => string, name: string): HTMLElement {
  const top = niceMax(Math.max(...points.map(value)));
  const levels = [0, 0.5, 1].map((share) => ({ level: top * share, text: label(top * share) }));
  const left = axisRoom(levels.map((entry) => entry.text));
  const first = points[0]!.at;
  const span = Math.max(points[points.length - 1]!.at - first, DAY_MS);
  const x = (at: number) => left + ((at - first) / span) * (WIDTH - left - PAD.right);
  const y = (v: number) => PAD.top + (1 - Math.max(v, 0) / top) * (HEIGHT - PAD.top - PAD.bottom);
  const chart = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'history-svg', role: 'img', 'aria-label': name });
  for (const { level, text: words } of levels) {
    chart.append(svg('line', { x1: left, x2: WIDTH - PAD.right, y1: y(level), y2: y(level), class: 'history-grid' }));
    const text = svg('text', { x: left - AXIS_GAP, y: y(level) + 4, class: 'history-axis', 'text-anchor': 'end' });
    text.textContent = words;
    chart.append(text);
  }
  for (const [at, anchor] of [
    [first, 'start'],
    [points[points.length - 1]!.at, 'end'],
  ] as const) {
    const text = svg('text', { x: x(at), y: HEIGHT - 4, class: 'history-axis', 'text-anchor': anchor });
    text.textContent = shortDate(at);
    chart.append(text);
  }
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.at).toFixed(1)} ${y(value(point)).toFixed(1)}`).join(' ');
  chart.append(svg('path', { d: path, class: 'history-line' }));
  const cross = svg('line', { y1: PAD.top, y2: HEIGHT - PAD.bottom, class: 'history-cross', visibility: 'hidden' });
  const dot = svg('circle', { r: 4, class: 'history-dot', visibility: 'hidden' });
  chart.append(cross, dot);

  const readout = h('div', { class: 'history-readout small muted' }, `${name}: Finger auf das Diagramm für einzelne Tage`);
  const show = (event: PointerEvent) => {
    const box = chart.getBoundingClientRect();
    if (!box.width) return;
    const at = first + ((((event.clientX - box.left) / box.width) * WIDTH - left) / (WIDTH - left - PAD.right)) * span;
    let nearest = points[0]!;
    for (const point of points) if (Math.abs(point.at - at) < Math.abs(nearest.at - at)) nearest = point;
    const px = x(nearest.at);
    cross.setAttribute('x1', String(px));
    cross.setAttribute('x2', String(px));
    dot.setAttribute('cx', String(px));
    dot.setAttribute('cy', String(y(value(nearest))));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', 'visible');
    readout.textContent = `${fullDate(nearest.at)}: ${name} ${label(value(nearest))}`;
  };
  chart.addEventListener('pointerdown', show);
  chart.addEventListener('pointermove', show);
  return h('div', { class: 'history-chart' }, h('div', { class: 'history-title small' }, name), chart, readout);
}

/** The whole view: period switch, summary, APY chart, TVL chart. */
export function historyView(points: HistoryPoint[], initial: HistoryPeriod = '90d'): HTMLElement {
  const box = h('div', { class: 'apy-history' });
  const draw = (period: HistoryPeriod) => {
    const shown = inPeriod(points, period);
    const stats = historyStats(shown);
    const children: Child[] = [
      h(
        'div',
        { class: 'segmented history-periods' },
        ...(Object.keys(PERIOD_NAMES) as HistoryPeriod[]).map((key) =>
          h(
            'button',
            { type: 'button', class: key === period ? 'active' : '', onclick: () => draw(key) },
            PERIOD_NAMES[key],
          ),
        ),
      ),
    ];
    if (!stats || shown.length < 2) {
      children.push(h('p', { class: 'muted' }, 'Für diesen Zeitraum hat DefiLlama zu wenige Daten.'));
    } else {
      children.push(
        h(
          'div',
          { class: 'history-stats' },
          h('span', {}, h('span', { class: 'muted' }, 'Jetzt '), percent(stats.now)),
          h('span', {}, h('span', { class: 'muted' }, 'Ø '), percent(stats.mean)),
          h('span', {}, h('span', { class: 'muted' }, 'Min. '), percent(stats.min)),
          h('span', {}, h('span', { class: 'muted' }, 'Max. '), percent(stats.max)),
        ),
        lineChart(shown, (point) => point.apy, (v) => `${num(v, v < 10 ? 1 : 0)} %`, 'APY'),
        lineChart(shown, (point) => point.tvlUsd, compactUsd, 'TVL'),
        h(
          'p',
          { class: 'small muted' },
          `${shown.length} Tage, TVL ${stats.tvlChange === undefined ? '' : `${percent(stats.tvlChange * 100, true)} im Zeitraum, `}` +
            'Quelle DefiLlama. Die APY der Vergangenheit sagt nichts Sicheres über die Zukunft.',
        ),
      );
    }
    box.replaceChildren(...children.filter((child): child is HTMLElement => child instanceof HTMLElement));
  };
  draw(points.length && inPeriod(points, initial).length < 2 ? 'all' : initial);
  return box;
}

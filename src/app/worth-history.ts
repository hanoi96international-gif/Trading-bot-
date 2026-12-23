// The wallet's total value over time for the overview: a point at most every half hour (the newest value of the half
// hour replaces the one before), 120 days long. Each point carries the money that came in or went out until then, so
// that a deposit is no gain, a transfer to somebody else no loss, and a chain that is read for the first time neither.
// Pure functions, tested in node; the page stores the history under WORTH_KEY.

export const WORTH_KEY = 'gesamtwertVerlauf';
export const WORTH_STEP_MS = 30 * 60_000;
export const WORTH_KEEP_MS = 120 * 24 * 3_600_000;
const MAX_POINTS = 800;
/** A change of an amount worth less than this (dollars) is never looked at as money that came in or went out. */
const MIN_FLOW_USD = 0.01;
/** Without the parts of the value before (a history of an older version): a larger step was money in or out. */
const UNKNOWN_FLOW_SHARE = 0.05;

/** One thing the total is made of. */
export interface WorthPart {
  /** "8453:0x…" (a token on a chain), "pos:<id>", "vault:<id>" … */
  key: string;
  usd: number;
  /** Tokens: how many. A change of the price is a gain or loss then, a change of the amount may be money in or out. */
  amount?: number;
  /** Positions: profit and loss so far (dollars). The rest of a change of the value is money moved. */
  gain?: number;
}

/** Time, dollars, and money that came in less money that went out until then (missing: 0). */
export type WorthPoint = [number, number, number?];

export interface WorthHistory {
  /** Oldest first. */
  points: WorthPoint[];
  /** What the last point was made of, by key: dollars, amount, profit and loss. */
  parts?: Record<string, [usd: number, amount?: number | null, gain?: number | null]>;
}

/** Spans of the change on the overview. */
export const WORTH_SPANS: readonly { label: string; ms?: number }[] = [
  { label: '24 h', ms: 24 * 3_600_000 },
  { label: '7 T', ms: 7 * 24 * 3_600_000 },
  { label: '30 T', ms: 30 * 24 * 3_600_000 },
  { label: 'Alles' },
];

/**
 * Money that came in (or went out, negative) between two looks at the wallet. What prices and the positions' results
 * explain is taken off the change of the total. Every amount that changed, and every part that is new or gone, may then
 * be money from outside: it is, if leaving it out brings the rest nearer to nothing. So a swap, a new position or a
 * rebalance (one part less, another one more) is no such money, a deposit is.
 */
export function moneyMoved(before: NonNullable<WorthHistory['parts']>, now: readonly WorthPart[]): number {
  const current = new Map(now.map((part) => [part.key, part]));
  let rest = 0;
  const steps: number[] = [];
  for (const part of now) {
    const old = before[part.key];
    if (!old) {
      rest += part.usd - (part.gain ?? 0);
      steps.push(part.usd);
      continue;
    }
    const [usd, amount, gain] = old;
    rest += part.usd - usd;
    if (part.gain !== undefined && typeof gain === 'number') rest -= part.gain - gain;
    if (part.amount === undefined || typeof amount !== 'number') continue;
    const [priceBefore, price] = [amount > 0 ? usd / amount : undefined, part.amount > 0 ? part.usd / part.amount : undefined];
    if (priceBefore !== undefined && price !== undefined) rest -= amount * (price - priceBefore);
    steps.push((part.amount - amount) * (price ?? priceBefore ?? 0));
  }
  for (const [key, [usd]] of Object.entries(before)) {
    if (current.has(key)) continue;
    rest -= usd;
    steps.push(-usd);
  }
  let moved = 0;
  for (const step of steps.sort((a, b) => Math.abs(b) - Math.abs(a))) {
    if (Math.abs(step) < MIN_FLOW_USD || Math.abs(rest - step) >= Math.abs(rest)) continue;
    rest -= step;
    moved += step;
  }
  return moved;
}

/** The history with the value of now. */
export function addWorth(history: WorthHistory | undefined, now: readonly WorthPart[], at: number): WorthHistory {
  const usd = now.reduce((sum, part) => sum + part.usd, 0);
  if (!Number.isFinite(usd) || usd < 0) return history ?? { points: [] };
  const parts = Object.fromEntries(
    now.map((part): [string, [number, number | null, number | null]] => [part.key, [part.usd, part.amount ?? null, part.gain ?? null]]),
  );
  if (!history?.points.length) return { points: [[at, round2(usd)]], parts };
  const newest = history.points[history.points.length - 1]!;
  let flow = newest[2] ?? 0;
  if (history.parts) flow += moneyMoved(history.parts, now);
  else if (Math.abs(usd - newest[1]) > UNKNOWN_FLOW_SHARE * newest[1]) flow += usd - newest[1];
  const point: WorthPoint = Math.abs(flow) < 0.005 ? [at, round2(usd)] : [at, round2(usd), Math.round(flow * 1e4) / 1e4];
  const points = history.points.filter(([t]) => t >= at - WORTH_KEEP_MS && t <= at);
  const last = points[points.length - 1];
  const previous = points[points.length - 2];
  // within the half hour after the point before the last one, the last one moves along
  if (last && previous && at - previous[0] < WORTH_STEP_MS) points[points.length - 1] = point;
  else points.push(point);
  // too many points: every other one of the older half goes
  if (points.length > MAX_POINTS) {
    const half = Math.floor(points.length / 2);
    return { points: [...points.slice(0, half).filter((_, i) => i % 2 === 0), ...points.slice(half)], parts };
  }
  return { points, parts };
}

/** Where the parts of the last point came from: chain ids, "solana", "core" … (the text before the colon of their keys). */
export function sourcesOf(history: WorthHistory | undefined): Set<string> {
  return new Set(Object.keys(history?.parts ?? {}).map((key) => key.slice(0, key.indexOf(':'))));
}

/** Reads the stored history (undefined if there is none or it is unreadable). */
export function parseWorth(raw: string | null | undefined): WorthHistory | undefined {
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as Partial<WorthHistory>;
    if (!Array.isArray(data.points)) return undefined;
    const points = data.points.filter((point): point is WorthPoint => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]));
    const { parts } = data;
    const known = parts && typeof parts === 'object' && Object.values(parts).every((part) => Array.isArray(part) && Number.isFinite(part[0]));
    return { points, ...(known ? { parts } : {}) };
  } catch {
    return undefined;
  }
}

export interface WorthChange {
  /** Gain or loss: the change of the value without the money that came in or went out. */
  change: number;
  /** As a share of the money that was in it during the span. */
  share: number;
  /** When the line begins. */
  since: number;
  /** Money that came in less money that went out in that time. */
  moved: number;
  /** For the chart: the values as if that money had been there (or gone) from the beginning, so it ends at the total. */
  points: [number, number][];
}

/**
 * The change over a span up to now, from the point nearest to its start (or the first one, if the line is younger:
 * `since` tells from when). Undefined with fewer than two points.
 */
export function worthChange(history: WorthHistory | undefined, now: number, spanMs?: number): WorthChange | undefined {
  const points = history?.points ?? [];
  if (points.length < 2) return undefined;
  const start = spanMs === undefined ? -Infinity : now - spanMs;
  let first = 0;
  for (let i = 0; i < points.length; i++) if (points[i]![0] <= start) first = i;
  // the app was closed for long: the first point inside the span may be nearer to its start than the one before it
  const next = points[first + 1]!;
  if (first < points.length - 2 && points[first]![0] < start && next[0] - start < start - points[first]![0]) first++;
  const shown = points.slice(first);
  if (shown.length < 2) return undefined;
  const [from, to] = [shown[0]!, shown[shown.length - 1]!];
  const flowOf = (point: WorthPoint) => point[2] ?? 0;
  const moved = flowOf(to) - flowOf(from);
  const change = to[1] - from[1] - moved;
  // money that came in counts for the part of the span it was there
  const length = Math.max(1, to[0] - from[0]);
  let invested = from[1];
  for (let i = 1; i < shown.length; i++) invested += ((flowOf(shown[i]!) - flowOf(shown[i - 1]!)) * (to[0] - shown[i]![0])) / length;
  const base = invested > 0 ? invested : Math.max(from[1], to[1]);
  return {
    change,
    share: base > 0 ? change / base : 0,
    since: from[0],
    moved,
    points: shown.map((point) => [point[0], point[1] + flowOf(to) - flowOf(point)]),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

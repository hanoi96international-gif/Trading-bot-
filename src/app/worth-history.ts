// The wallet's total value over time for the overview: a point at most every half hour (the newest value of the half
// hour replaces the one before), 120 days long. A different set of read chains (or other sources of value) starts a
// new line, so that reading more chains never looks like a gain. Pure functions, tested in node; the page stores the
// history under WORTH_KEY.

export const WORTH_KEY = 'gesamtwertVerlauf';
export const WORTH_STEP_MS = 30 * 60_000;
export const WORTH_KEEP_MS = 120 * 24 * 3_600_000;
const MAX_POINTS = 800;

export interface WorthHistory {
  /** What the values were made of (the read chains and sources): a new key starts a new line. */
  key: string;
  /** [time, dollars], oldest first. */
  points: [number, number][];
}

/** Spans of the change on the overview. */
export const WORTH_SPANS: readonly { label: string; ms?: number }[] = [
  { label: '24 h', ms: 24 * 3_600_000 },
  { label: '7 T', ms: 7 * 24 * 3_600_000 },
  { label: '30 T', ms: 30 * 24 * 3_600_000 },
  { label: 'Alles' },
];

/** The history with the value of now. */
export function addWorth(history: WorthHistory | undefined, key: string, at: number, usd: number): WorthHistory {
  if (!Number.isFinite(usd) || usd < 0) return history ?? { key, points: [] };
  if (!history || history.key !== key || !history.points.length) return { key, points: [[at, round2(usd)]] };
  const points = history.points.filter(([t]) => t >= at - WORTH_KEEP_MS && t <= at);
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  // within the half hour after the point before the last one, the last one moves along
  if (last && before && at - before[0] < WORTH_STEP_MS) points[points.length - 1] = [at, round2(usd)];
  else points.push([at, round2(usd)]);
  // too many points: every other one of the older half goes
  if (points.length > MAX_POINTS) {
    const half = Math.floor(points.length / 2);
    return { key, points: [...points.slice(0, half).filter((_, i) => i % 2 === 0), ...points.slice(half)] };
  }
  return { key, points };
}

/** Reads the stored history (undefined if there is none or it is unreadable). */
export function parseWorth(raw: string | null | undefined): WorthHistory | undefined {
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as Partial<WorthHistory>;
    if (typeof data.key !== 'string' || !Array.isArray(data.points)) return undefined;
    const points = data.points.filter((point): point is [number, number] => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]));
    return { key: data.key, points };
  } catch {
    return undefined;
  }
}

/**
 * The change over a span up to now: from the newest point at or before its start (or the first point, if the line
 * is younger: `since` tells from when). Undefined with fewer than two points.
 */
export function worthChange(history: WorthHistory | undefined, now: number, spanMs?: number): { from: number; to: number; change: number; share: number; since: number; points: [number, number][] } | undefined {
  const points = history?.points ?? [];
  if (points.length < 2) return undefined;
  const start = spanMs === undefined ? -Infinity : now - spanMs;
  let first = 0;
  for (let i = 0; i < points.length; i++) if (points[i]![0] <= start) first = i;
  const shown = points.slice(first);
  if (shown.length < 2) return undefined;
  const from = shown[0]![1];
  const to = shown[shown.length - 1]![1];
  return { from, to, change: to - from, share: from > 0 ? to / from - 1 : 0, since: shown[0]![0], points: shown };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

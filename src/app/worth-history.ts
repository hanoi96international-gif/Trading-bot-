// Profit and loss of everything the wallet owns, over time, for the overview. What the total changed by is taken apart
// at every look: what the prices did to the tokens held, what the positions made (their own records), what swaps and
// gas cost, and money that came in or went out. The last is neither profit nor loss. What could not be read (a chain
// that does not answer, a position that was not looked at yet) keeps its last value instead of looking like a loss.
// Pure functions, tested in node; the page stores the history under WORTH_KEY.

export const WORTH_KEY = 'gesamtwertVerlauf';
export const WORTH_STEP_MS = 30 * 60_000;
export const WORTH_KEEP_MS = 120 * 24 * 3_600_000;
const MAX_POINTS = 800;
const VERSION = 2;
/** Money that left and came back in about the same amount within this time was on its way (a bridge, a late reading). */
const TRAVEL_MS = 6 * 3_600_000;
const TRAVEL_SHARE = 0.05;
/** Tokens for tokens: up to this share of the smaller side, the difference is what the swap cost (or brought). */
const SWAP_LOSS_SHARE = 0.03;
const SWAP_GAIN_SHARE = 0.01;
/** The same when the app itself swapped since the last look (the prices may have moved a lot by now). */
const KNOWN_SWAP_SHARE = 0.2;
/** Below this (dollars, or this share of everything up to a limit) a one-sided change is gas or interest, no payment. */
const SMALL_USD = 0.5;
const SMALL_SHARE = 0.0005;
const SMALL_MOST_USD = 10;

/** One token of a source: amount undefined = not readable now, price undefined = not known now. */
export interface WorthToken {
  amount?: number;
  usd?: number;
}

export interface WorthPosition {
  id: string;
  /** Tokens, open fees and rewards in dollars, without what lies in the wallet; undefined: not readable now. */
  value?: number;
  /** Profit or loss since its record began (dollars), and since when. */
  result?: number;
  since?: number;
}

export interface WorthEnded {
  /** The position's id (as in `WorthPosition`) and when it ended. */
  id: string;
  endedAt: number;
  result: number;
  since: number;
}

/** Everything the wallet owns now. */
export interface WorthNow {
  /** Token balances per source (a chain, the Solana wallet, vault shares …): only sources that were read. */
  tokens: Record<string, Record<string, WorthToken>>;
  /** Accounts only their value is known of (HyperCore perps and vaults), in dollars. */
  accounts: Record<string, number>;
  positions: WorthPosition[];
  ended: WorthEnded[];
  /** What the app did since the last look: swaps (positions, bridges and vaults too), rewards claimed. */
  swapped?: boolean;
  claimed?: boolean;
}

/** The last look as stored. */
interface WorthLook {
  at: number;
  /** [amount, price] */
  tokens: Record<string, Record<string, [number, number?]>>;
  accounts: Record<string, number>;
  /** [value, result, since] */
  positions: Record<string, [number, number, number]>;
  /** By "id@endedAt": [result, since]. */
  ended: Record<string, [number, number]>;
}

/** [time, value, profit or loss since the line began] */
export type WorthPoint = [number, number, number];

export interface WorthHistory {
  version: number;
  points: WorthPoint[];
  look: WorthLook;
  /** Money that went out (−) or came in (+) lately: the other half may still come. */
  travelling: [number, number][];
}

/** Spans of the change on the overview. */
export const WORTH_SPANS: readonly { label: string; ms?: number }[] = [
  { label: '24 h', ms: 24 * 3_600_000 },
  { label: '7 T', ms: 7 * 24 * 3_600_000 },
  { label: '30 T', ms: 30 * 24 * 3_600_000 },
  { label: 'Alles' },
];

/**
 * A source was read, but not every token of it was asked for (right after a start the app does not know the positions'
 * tokens yet) or answered. Those the last look had stay in the look as "not readable": taken for gone, they would leave
 * as a payment and come back as another one, and the wrong halves could be matched.
 */
export function withUnread(tokens: Record<string, WorthToken>, last: Record<string, unknown> | undefined, answered: (token: string) => boolean): Record<string, WorthToken> {
  const missing = Object.keys(last ?? {}).filter((token) => !(token in tokens) && !answered(token));
  return missing.length ? { ...tokens, ...Object.fromEntries(missing.map((token) => [token, {}])) } : tokens;
}

/** The history with the look of now. */
export function addWorth(history: WorthHistory | undefined, at: number, now: WorthNow): WorthHistory {
  const step = compare(history?.look, at, now);
  if (!Number.isFinite(step.value) || step.value < 0 || !Number.isFinite(step.result)) return history ?? { version: VERSION, points: [], look: step.look, travelling: [] };
  if (!history?.points.length) return { version: VERSION, points: [[at, round2(step.value), 0]], look: step.look, travelling: [] };
  let gain = step.result;
  // it was there before, only not known: no payment, the line was that much higher all along
  const seen = Math.min(Math.max(step.flow, 0), step.found);
  let travelling = history.travelling.filter(([t]) => at - t <= TRAVEL_MS);
  let shift = 0;
  if (step.flow) {
    const back = travelling.findIndex(([, usd]) => usd * step.flow < 0 && Math.abs(usd + step.flow) <= Math.max(SMALL_USD, TRAVEL_SHARE * Math.max(Math.abs(usd), Math.abs(step.flow))));
    if (back >= 0) {
      // the other half: together they are no payment, only what the way cost
      gain += travelling[back]![1] + step.flow;
      travelling = travelling.filter((_, i) => i !== back);
    } else {
      shift = seen;
      const paid = step.flow - seen;
      if (paid) travelling = [...travelling, [at, paid] as [number, number]].slice(-20);
    }
  }
  const points = history.points.filter(([t]) => t >= at - WORTH_KEEP_MS && t <= at).map((point): WorthPoint => (shift ? [point[0], round2(point[1] + shift), point[2]] : point));
  const last = history.points[history.points.length - 1]!;
  const point: WorthPoint = [at, round2(step.value), round4(last[2] + gain)];
  const before = points[points.length - 2];
  // within the half hour after the point before the last one, the last one moves along
  if (points.length > 1 && before && at - before[0] < WORTH_STEP_MS) points[points.length - 1] = point;
  else points.push(point);
  // too many points: every other one of the older half goes
  const half = Math.floor(points.length / 2);
  const kept = points.length > MAX_POINTS ? [...points.slice(0, half).filter((_, i) => i % 2 === 0), ...points.slice(half)] : points;
  return { version: VERSION, points: kept, look: step.look, travelling };
}

/**
 * What happened between two looks: `value` of everything now, `result` = profit or loss, `flow` = money in (+) or out
 * (−). The value changed by exactly the two together. `found`: how much of it was not known before though it may have
 * been there (a chain read for the first time, a token without a price until now, a position added to the app).
 */
function compare(old: WorthLook | undefined, at: number, now: WorthNow): { value: number; result: number; flow: number; found: number; look: WorthLook } {
  const look: WorthLook = { at, tokens: {}, accounts: { ...now.accounts }, positions: {}, ended: {} };
  let value = 0;
  let result = 0;
  let before = 0;
  // what came in and what went out, each at the prices of now; the difference also at those of before
  let into = 0;
  let out = 0;
  let thenNet = 0;
  let found = 0;
  const moved = (usd: number, then = usd) => {
    if (usd > 0) into += usd;
    else out -= usd;
    thenNet += then;
  };
  for (const source of new Set([...Object.keys(old?.tokens ?? {}), ...Object.keys(now.tokens)])) {
    const had = old?.tokens[source] ?? {};
    const has = now.tokens[source];
    const kept: Record<string, [number, number?]> = (look.tokens[source] = {});
    for (const token of new Set([...Object.keys(had), ...Object.keys(has ?? {})])) {
      const [amount0, price0] = had[token] ?? [0, undefined];
      const entry = has?.[token];
      // a source that was not read keeps what it had; a token missing in one that was read is gone
      const amount = has ? (entry ? (entry.amount ?? amount0) : 0) : amount0;
      const price = entry?.usd ?? price0;
      if (amount > 0) kept[token] = price === undefined ? [amount] : [amount, price];
      if (price === undefined) continue;
      value += amount * price;
      before += amount0 * (price0 ?? 0);
      // without a price before, the tokens held show up now: no gain
      if (price0 !== undefined) result += amount0 * (price - price0);
      else if (amount0 > 0) {
        moved(amount0 * price);
        found += amount0 * price;
      }
      if (old && !(source in old.tokens)) found += amount * price;
      if (amount !== amount0) moved((amount - amount0) * price, (amount - amount0) * (price0 ?? price));
    }
  }
  const { add } = positions(old, at, now, look);
  for (const part of add) {
    value += part.value;
    before += part.before;
    result += part.result;
    if (part.flow) moved(part.flow);
    if (part.found) found += part.value;
  }
  // an account's change is its own result, unless it answers what the wallet paid in or took out
  const small = Math.max(SMALL_USD, Math.min(SMALL_MOST_USD, SMALL_SHARE * before));
  for (const [name, usd] of Object.entries(old?.accounts ?? {})) if (!(name in look.accounts)) look.accounts[name] = usd;
  for (const [name, usd] of Object.entries(look.accounts)) {
    const was = old?.accounts[name] ?? 0;
    const change = usd - was;
    value += usd;
    before += was;
    const open = into - out;
    if (!was || (Math.abs(change) > small && change * open < 0 && Math.abs(change + open) <= Math.max(small, TRAVEL_SHARE * Math.abs(change)))) moved(change);
    else result += change;
  }
  const net = into - out;
  const smaller = Math.min(into, out);
  const swap = (difference: number) => Math.abs(difference) <= smaller * (now.swapped ? KNOWN_SWAP_SHARE : difference < 0 ? SWAP_LOSS_SHARE : SWAP_GAIN_SHARE);
  // tokens for tokens (or into a position): the prices may have moved since, so the one of before counts as well
  const inside = smaller > 0 && (swap(net) || swap(thenNet) || (net * thenNet < 0 && Math.abs(net) < smaller));
  const own = Math.abs(net) <= small || inside || (now.claimed === true && net > 0 && out <= small);
  return { value, result: own ? result + net : result, flow: own ? 0 : net, found, look };
}

interface PositionPart {
  value: number;
  before: number;
  result: number;
  flow: number;
  found?: boolean;
}

/** The positions' part: value, result and what went into them, against the last look. */
function positions(old: WorthLook | undefined, at: number, now: WorthNow, look: WorthLook): { add: PositionPart[] } {
  const add: PositionPart[] = [];
  const key = (entry: { id: string; endedAt: number }) => `${entry.id}@${entry.endedAt}`;
  for (const entry of now.ended) look.ended[key(entry)] = [entry.result, entry.since];
  const present = new Set(now.positions.map((entry) => entry.id));
  // records that went on in another position: they left the lists, and their beginning is that position's now
  const taken = new Map<number, number>();
  for (const [id, [, result, since]] of Object.entries(old?.positions ?? {})) if (!present.has(id) && !now.ended.some((entry) => entry.id === id)) taken.set(since, result);
  for (const [name, [result, since]] of Object.entries(old?.ended ?? {})) if (!(name in look.ended)) taken.set(since, result);
  for (const entry of now.positions) {
    const was = old?.positions[entry.id];
    if (entry.value === undefined && !was) continue; // never seen: it joins with its first value
    const [value0, result0, since0] = was ?? [0, 0, undefined];
    const value = entry.value ?? value0;
    const { result = result0, since = since0 ?? at } = entry.value === undefined ? { result: result0, since: since0 } : entry;
    let gain: number;
    if (entry.result === undefined) gain = was ? value - value0 : 0;
    else if (since === since0) gain = result - result0;
    // another beginning: the record of an ended one came in front of it
    else if (taken.has(since)) gain = result - result0 - taken.get(since)!;
    // begun since the last look (opened in the app), else it was only not known here before
    else gain = !was && old && since > old.at ? result : 0;
    look.positions[entry.id] = [value, result, since];
    // one that has been there for longer than the last look was only added to the app now
    add.push({ value, before: value0, result: gain, flow: value - value0 - gain, found: !was && old !== undefined && since <= old.at && !taken.has(since) });
  }
  for (const [id, [value0, result0, since0]] of Object.entries(old?.positions ?? {})) {
    if (present.has(id)) continue;
    const ended = now.ended.find((entry) => entry.id === id && !(key(entry) in (old?.ended ?? {})));
    const gain = ended && ended.since === since0 ? ended.result - result0 : 0;
    add.push({ value: 0, before: value0, result: gain, flow: -value0 - gain });
  }
  // opened and closed between two looks
  for (const entry of now.ended) {
    if (!old || key(entry) in old.ended || old.positions[entry.id] || entry.since <= old.at) continue;
    add.push({ value: 0, before: 0, result: entry.result, flow: -entry.result });
  }
  return { add };
}

/** Reads the stored history (undefined if there is none, it is unreadable or from before 1.68.0, which mixed up payments and profit). */
export function parseWorth(raw: string | null | undefined): WorthHistory | undefined {
  if (!raw) return undefined;
  try {
    const data = JSON.parse(raw) as Partial<WorthHistory>;
    const { look } = data;
    if (data.version !== VERSION || !Array.isArray(data.points) || !look || !isRecord(look.tokens) || !isRecord(look.accounts) || !isRecord(look.positions) || !isRecord(look.ended) || !Number.isFinite(look.at)) return undefined;
    const points = data.points.filter((point): point is WorthPoint => Array.isArray(point) && point.length === 3 && point.every((part) => Number.isFinite(part)));
    const travelling = (Array.isArray(data.travelling) ? data.travelling : []).filter((entry) => Array.isArray(entry) && Number.isFinite(entry[0]) && Number.isFinite(entry[1]));
    return { version: VERSION, points, look, travelling };
  } catch {
    return undefined;
  }
}

export interface WorthChange {
  /** Profit or loss in the span, and its share of the money that was in (on average, but at least what is in now). */
  change: number;
  share: number;
  /** Money that came in (+) or went out (−) on balance. */
  flow: number;
  /** When the span begins really: there may be no look at the wanted time. */
  since: number;
  /** For the chart: the value without the payments. */
  points: [number, number][];
}

/**
 * Profit or loss over a span up to now: from the newest point at or before its start. If that one is much older, from
 * the first one after it; if the line is younger, from its first point. Undefined with fewer than two points.
 */
export function worthChange(history: WorthHistory | undefined, now: number, spanMs?: number): WorthChange | undefined {
  const points = history?.points ?? [];
  if (points.length < 2) return undefined;
  let first = 0;
  if (spanMs !== undefined) {
    const start = now - spanMs;
    for (let i = 0; i < points.length; i++) if (points[i]![0] <= start) first = i;
    const next = points[first + 1];
    if (start - points[first]![0] > spanMs && next && first + 2 < points.length && now - next[0] >= spanMs / 2) first++;
  }
  const shown = points.slice(first);
  if (shown.length < 2) return undefined;
  const from = shown[0]!;
  const to = shown[shown.length - 1]!;
  const change = to[2] - from[2];
  const length = to[0] - from[0];
  // the money in it on average: the value at the start and each payment for the time it was in
  let base = from[1];
  for (let i = 1; i < shown.length; i++) {
    const [t, value, gain] = shown[i]!;
    const [, value0, gain0] = shown[i - 1]!;
    base += (value - value0 - (gain - gain0)) * (length > 0 ? (to[0] - t) / length : 0);
  }
  // … but at least the money in now: 10,000 $ paid in an hour ago made 100 $, that is 1 %, not 19 % of a day's average
  base = Math.max(base, to[1] - change);
  return {
    change,
    share: base > 0 ? change / base : 0,
    flow: to[1] - from[1] - change,
    since: from[0],
    points: shown.map(([t, , gain]) => [t, to[1] - (to[2] - gain)]),
  };
}

function isRecord(value: unknown): value is Record<string, never> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

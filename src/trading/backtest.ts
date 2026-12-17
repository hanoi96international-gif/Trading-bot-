// Backtest of one variant (src/trading/): a signal at the close of a candle is filled at the open of the next one;
// stops and targets act inside a candle (a gap through the stop fills at the open; stop and target in the same candle
// count as the stop). Every buy and every sell costs `perSide` (pool fee and slippage).
import type { Columns } from './candles.ts';
import type { ExitRules, Signals } from './strategies.ts';

export interface Costs {
  /** Cost of one swap as a fraction of its amount (0,003 = 0,3 %). */
  perSide: number;
}

export type ExitReason = 'signal' | 'stop' | 'target' | 'trail' | 'time';

export interface Trade {
  /** Candle whose close gave the signal. */
  signalIndex: number;
  entryIndex: number;
  exitIndex: number;
  entryTime: number;
  exitTime: number;
  entry: number;
  exit: number;
  /** Net return after costs (0,02 = +2 %). */
  ret: number;
  reason: ExitReason;
}

export interface OpenTrade {
  signalIndex: number;
  entryIndex: number;
  entryTime: number;
  entry: number;
  stop: number;
  /** Infinity without a target. */
  target: number;
  /** ATR at the signal (for the trailing stop). */
  atr: number;
  /** Highest price since the entry. */
  high: number;
  /** Return if sold at the last close (after costs). */
  markRet: number;
}

export interface BacktestResult {
  trades: Trade[];
  open?: OpenTrade;
  /** Largest fall of the equity (closed trades and open ones at each close), 0,2 = −20 %. */
  maxDrawdown: number;
  /** Candles with a position. */
  barsInMarket: number;
}

/** Return of a round trip after costs. */
export function netReturn(entry: number, exit: number, costs: Costs): number {
  return (exit * (1 - costs.perSide)) / (entry * (1 + costs.perSide)) - 1;
}

/** Stop and target of an entry at `price` after a signal with this ATR. Undefined if the stop would be at or above. */
export function entryLevels(price: number, atr: number, rules: ExitRules, chartStop?: number, chartTarget?: number): { stop: number; target: number } | undefined {
  if (!(price > 0) || !(atr > 0)) return undefined;
  let stop = price - rules.stopAtr * atr;
  if (rules.structure && chartStop !== undefined && chartStop > 0 && chartStop < price) stop = chartStop;
  let target = rules.targetAtr > 0 ? price + rules.targetAtr * atr : Infinity;
  if (rules.structure && rules.targetAtr === 0 && chartTarget !== undefined && chartTarget > price) target = chartTarget;
  if (!(stop > 0) || stop >= price) return undefined;
  return { stop, target };
}

interface Position {
  signalIndex: number;
  entryIndex: number;
  entry: number;
  stop: number;
  target: number;
  atr: number;
  high: number;
  exitNext?: ExitReason;
  trailed: boolean;
}

export function backtest(
  cols: Columns,
  signals: Signals,
  atr: ArrayLike<number>,
  rules: ExitRules,
  costs: Costs,
  from = 1,
  to = cols.length,
): BacktestResult {
  const { t, o, h, l, c } = cols;
  const trades: Trade[] = [];
  let pos: Position | undefined;
  let equity = 1;
  let peak = 1;
  let maxDrawdown = 0;
  let barsInMarket = 0;
  const close = (i: number, price: number, reason: ExitReason) => {
    const p = pos!;
    const ret = netReturn(p.entry, price, costs);
    trades.push({ signalIndex: p.signalIndex, entryIndex: p.entryIndex, exitIndex: i, entryTime: t[p.entryIndex]!, exitTime: t[i]!, entry: p.entry, exit: price, ret, reason });
    equity *= 1 + ret;
    pos = undefined;
  };
  for (let i = Math.max(1, from); i < to; i++) {
    let fresh = false;
    if (pos?.exitNext) close(i, o[i]!, pos.exitNext);
    else if (!pos && signals.entry[i - 1]) {
      const levels = entryLevels(o[i]!, atr[i - 1]!, rules, signals.stop?.[i - 1], signals.target?.[i - 1]);
      if (levels) {
        pos = { signalIndex: i - 1, entryIndex: i, entry: o[i]!, stop: levels.stop, target: levels.target, atr: atr[i - 1]!, high: o[i]!, trailed: false };
        fresh = true;
      }
    }
    if (pos) {
      const stopReason: ExitReason = pos.trailed ? 'trail' : 'stop';
      if (!fresh && o[i]! <= pos.stop) close(i, o[i]!, stopReason);
      else if (!fresh && o[i]! >= pos.target) close(i, o[i]!, 'target');
      else if (l[i]! <= pos.stop) close(i, pos.stop, stopReason);
      else if (h[i]! >= pos.target) close(i, pos.target, 'target');
    }
    if (pos) {
      barsInMarket++;
      if (h[i]! > pos.high) pos.high = h[i]!;
      if (rules.trailAtr > 0) {
        const trail = pos.high - rules.trailAtr * pos.atr;
        if (trail > pos.stop) {
          pos.stop = trail;
          pos.trailed = true;
        }
      }
      if (signals.exit[i]) pos.exitNext = 'signal';
      else if (rules.maxBars > 0 && i - pos.entryIndex + 1 >= rules.maxBars) pos.exitNext = 'time';
      const mark = equity * (1 + netReturn(pos.entry, c[i]!, costs));
      if (mark > peak) peak = mark;
      maxDrawdown = Math.max(maxDrawdown, 1 - mark / peak);
    } else {
      if (equity > peak) peak = equity;
      maxDrawdown = Math.max(maxDrawdown, 1 - equity / peak);
    }
  }
  const last = to - 1;
  const open: OpenTrade | undefined = pos
    ? {
        signalIndex: pos.signalIndex,
        entryIndex: pos.entryIndex,
        entryTime: t[pos.entryIndex]!,
        entry: pos.entry,
        stop: pos.stop,
        target: pos.target,
        atr: pos.atr,
        high: pos.high,
        markRet: netReturn(pos.entry, c[last]!, costs),
      }
    : undefined;
  return { trades, open, maxDrawdown, barsInMarket };
}

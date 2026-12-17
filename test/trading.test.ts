import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { backtest, entryLevels, netReturn } from '../src/trading/backtest.ts';
import {
  type Candle,
  cleanCandles,
  columns,
  geckoOhlcvUrl,
  hyperliquidCandleRequest,
  hyperliquidCoin,
  mergeCandles,
  parseGeckoOhlcv,
  parseGeckoTopPool,
  parseHyperliquidCandles,
} from '../src/trading/candles.ts';
import { atr, bollinger, donchian, ema, rsi, sma, supertrend } from '../src/trading/indicators.ts';
import {
  LEVELS,
  LIVE_LEVEL,
  OWN_TRADES_FOR_LIVE,
  checkPrice,
  closePosition,
  currentDrawdown,
  learn,
  mayTradeLive,
  newLearner,
  openPosition,
  parseLearner,
  replay,
  serializeLearner,
  stakeFraction,
  type EnterDecision,
} from '../src/trading/learner.ts';
import { accAdd, accOf, deflatedSharpe, emptyAcc, expectedMaxSharpe, kelly, normCdf, normInv, psr, summary } from '../src/trading/stats.ts';
import { FAMILIES, Indicators, allVariants, exitRules, variantById, variantName, type ExitRules, type Signals } from '../src/trading/strategies.ts';

const H4 = 14_400_000;
const T0 = Date.UTC(2024, 0, 1);

/** Deterministic random numbers (mulberry32). */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A market of 4-hour candles: trends with `drift` per candle that turn with probability `turn`, plus noise. */
function market(n: number, seed: number, drift: number, turn = 0.01, sigma = 0.015): Candle[] {
  const r = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const out: Candle[] = [];
  let price = 100;
  let up = true;
  for (let i = 0; i < n; i++) {
    if (r() < turn) up = !up;
    const o = price;
    const c = o * Math.exp((up ? drift : -drift) + sigma * normal());
    const h = Math.max(o, c) * Math.exp(Math.abs(normal()) * sigma * 0.5);
    const l = Math.min(o, c) * Math.exp(-Math.abs(normal()) * sigma * 0.5);
    out.push({ t: T0 + i * H4, o, h, l, c, v: 1000 * Math.exp(0.6 * normal()) });
    price = c;
  }
  return out;
}

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test('indicators: averages, RSI, ATR, bands and channels', () => {
  const x = [1, 2, 3, 4, 5];
  assert.deepEqual([...sma(x, 3)].map((v) => (Number.isNaN(v) ? null : v)), [null, null, 2, 3, 4]);
  // EMA starts with the average of the first n values, then k = 2/(n+1) = 0,5
  assert.deepEqual([...ema(x, 3)].map((v) => (Number.isNaN(v) ? null : v)), [null, null, 2, 3, 4]);
  const up = Array.from({ length: 30 }, (_, i) => 10 + i);
  near(rsi(up, 14)[29]!, 100);
  near(rsi(up.map((v) => 100 - v), 14)[29]!, 0);
  near(rsi(new Array(30).fill(5), 14)[29]!, 50);
  // every candle spans 2 around a flat close: the ATR is 2
  const flat = new Array(40).fill(10);
  const range = atr(flat.map((v) => v + 1), flat.map((v) => v - 1), flat, 14);
  assert.ok(Number.isNaN(range[12]!));
  near(range[13]!, 2);
  near(range[39]!, 2);
  const bb = bollinger(flat, 20, 2);
  near(bb.upper[25]!, 10);
  near(bb.width[25]!, 0);
  // Donchian looks at the candles before (a breakout crosses the line)
  const highs = [1, 5, 3, 2, 4];
  const dc = donchian(highs, highs, 3);
  assert.equal(dc.upper[3], 5);
  assert.equal(dc.upper[4], 5);
  assert.ok(Number.isNaN(dc.upper[2]!));
  // Supertrend flips to up when a falling market turns
  const fall = Array.from({ length: 60 }, (_, i) => (i < 30 ? 100 - i : 70 + (i - 30) * 2));
  const st = supertrend(fall.map((v) => v + 1), fall.map((v) => v - 1), fall, 10, 3);
  assert.equal(st.up[29], 0);
  assert.equal(st.up[59], 1);
});

test('candles: Hyperliquid and GeckoTerminal answers, closed candles only, gaps filled', () => {
  const now = Date.parse('2026-12-17T19:40:00Z');
  const hl = parseHyperliquidCandles(JSON.parse(readFileSync('test/fixtures/hyperliquid-candles-btc-4h.json', 'utf8')), '4h', now);
  // the fixture has 120 candles; the last one (16:00–20:00 UTC) is still open
  assert.equal(hl.length, 119);
  assert.equal(hl[hl.length - 1]!.t, Date.parse('2026-12-17T12:00:00Z'));
  assert.ok(hl.every((c, i) => i === 0 || c.t - hl[i - 1]!.t === H4));
  assert.ok(hl.every((c) => c.l <= c.o && c.o <= c.h && c.l <= c.c && c.c <= c.h && c.v > 0));

  const gecko = parseGeckoOhlcv(JSON.parse(readFileSync('test/fixtures/gecko-ohlcv-aero-4h.json', 'utf8')), '4h', now);
  assert.equal(gecko.length, 59);
  assert.ok(gecko[0]!.t < gecko[58]!.t, 'oldest first');
  near(gecko[58]!.c, 0.33728967068068394);

  const pool = parseGeckoTopPool(JSON.parse(readFileSync('test/fixtures/gecko-token-pools-aero.json', 'utf8')), '0x940181a94A35A4569E4529A3CDfB74e38FD98631');
  assert.equal(pool?.address, '0x6cdcb1c4a4d1c3c6d054b27ac5b77e89eafb971d');
  assert.equal(pool?.name, 'AERO / USDC');
  assert.equal(parseGeckoTopPool(JSON.parse(readFileSync('test/fixtures/gecko-token-pools-aero.json', 'utf8')), '0x0000000000000000000000000000000000000001'), undefined);

  assert.equal(
    geckoOhlcvUrl('base', '0xABC', '4h', '0xDEF'),
    'https://api.geckoterminal.com/api/v2/networks/base/pools/0xabc/ohlcv/hour?aggregate=4&limit=1000&currency=usd&token=0xdef',
  );
  assert.match(geckoOhlcvUrl('base', '0xabc', '1d', '0xdef', 50), /ohlcv\/day\?aggregate=1&limit=50&/);
  const request = hyperliquidCandleRequest('ETH', '1h', 10, now);
  const body = JSON.parse(request.body) as { type: string; req: { coin: string; interval: string; startTime: number } };
  assert.equal(body.type, 'candleSnapshot');
  assert.equal(body.req.interval, '1h');
  assert.equal(body.req.startTime, now - 11 * 3_600_000);
  assert.equal(hyperliquidCoin('WETH'), 'ETH');
  assert.equal(hyperliquidCoin('cbBTC'), 'BTC');
  assert.equal(hyperliquidCoin('WHYPE'), 'HYPE');
  assert.equal(hyperliquidCoin('UNKNOWNTOKEN'), undefined);

  // a missing candle becomes a flat one, broken and duplicate ones go
  const raw: Candle[] = [
    { t: T0, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 },
    { t: T0 + 2 * H4, o: 1.5, h: 1.6, l: 1.4, c: 1.55, v: 3 },
    { t: T0 + 2 * H4, o: 1.5, h: 1.7, l: 1.4, c: 1.6, v: 4 },
    { t: T0 + 3 * H4, o: 1, h: 0.5, l: 2, c: 1, v: 1 },
  ];
  const clean = cleanCandles(raw, H4, T0 + 10 * H4);
  assert.deepEqual(clean.map((c) => c.t), [T0, T0 + H4, T0 + 2 * H4]);
  assert.deepEqual(clean[1], { t: T0 + H4, o: 1.5, h: 1.5, l: 1.5, c: 1.5, v: 0 });
  assert.equal(clean[2]!.c, 1.6);
  assert.deepEqual(mergeCandles(clean, [{ t: T0 + 3 * H4, o: 1, h: 1, l: 1, c: 1, v: 1 }], 3).map((c) => c.t), [T0 + H4, T0 + 2 * H4, T0 + 3 * H4]);
});

/** Candles from close prices (open = previous close, high/low ±0,5 % unless given). */
function fromCloses(closes: number[], extra: Partial<Record<number, Partial<Candle>>> = {}): Candle[] {
  return closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1]!;
    return { t: T0 + i * H4, o, h: Math.max(o, c) * 1.005, l: Math.min(o, c) * 0.995, c, v: 1, ...extra[i] };
  });
}

function sig(n: number, entries: number[], exits: number[] = []): Signals {
  const s: Signals = { entry: new Uint8Array(n), exit: new Uint8Array(n) };
  for (const i of entries) s.entry[i] = 1;
  for (const i of exits) s.exit[i] = 1;
  return s;
}

test('backtest: next open, costs, stops inside the candle, gaps, targets, trailing and time', () => {
  const rules: ExitRules = { stopAtr: 2, targetAtr: 0, trailAtr: 0, maxBars: 0 };
  const flatAtr = new Float64Array(20).fill(1);
  const costs = { perSide: 0.003 };
  // signal at 2 → buy at the open of 3 (= close of 2); exit signal at 5 → sell at the open of 6
  let cols = columns(fromCloses([100, 100, 100, 101, 102, 103, 104, 104, 104, 104]));
  let r = backtest(cols, sig(10, [2], [5]), flatAtr, rules, costs);
  assert.equal(r.trades.length, 1);
  const trade = r.trades[0]!;
  assert.equal(trade.entryIndex, 3);
  assert.equal(trade.entry, 100);
  assert.equal(trade.exitIndex, 6);
  assert.equal(trade.exit, 103);
  assert.equal(trade.reason, 'signal');
  near(trade.ret, netReturn(100, 103, costs));
  near(netReturn(100, 103, costs), (103 * 0.997) / (100 * 1.003) - 1);

  // the stop (2 ATR = 98) inside a candle; a gap below it fills at the open
  cols = columns(fromCloses([100, 100, 100, 100, 99.5, 99, 99, 99, 99, 99], { 5: { l: 97 } }));
  r = backtest(cols, sig(10, [2]), flatAtr, rules, costs);
  assert.equal(r.trades[0]!.reason, 'stop');
  assert.equal(r.trades[0]!.exit, 98);
  cols = columns(fromCloses([100, 100, 100, 100, 100, 95, 95, 95, 95, 95], { 5: { o: 96, h: 96, l: 95 } }));
  r = backtest(cols, sig(10, [2]), flatAtr, rules, costs);
  assert.equal(r.trades[0]!.exit, 96, 'gap through the stop');

  // target 3 ATR; stop and target in the same candle count as the stop
  const withTarget: ExitRules = { ...rules, targetAtr: 3 };
  cols = columns(fromCloses([100, 100, 100, 101, 102, 104, 104, 104, 104, 104]));
  r = backtest(cols, sig(10, [2]), flatAtr, withTarget, costs);
  assert.equal(r.trades[0]!.reason, 'target');
  assert.equal(r.trades[0]!.exit, 103);
  cols = columns(fromCloses([100, 100, 100, 100, 100, 100, 100, 100, 100, 100], { 4: { h: 104, l: 97 } }));
  r = backtest(cols, sig(10, [2]), flatAtr, withTarget, costs);
  assert.equal(r.trades[0]!.reason, 'stop');

  // trailing stop 2 ATR under the highest high; time limit 3 candles; an open trade at the end
  cols = columns(fromCloses([100, 100, 100, 103, 106, 110, 107, 107, 107, 107], { 6: { l: 107.5 } }));
  r = backtest(cols, sig(10, [2]), flatAtr, { stopAtr: 2, targetAtr: 0, trailAtr: 2, maxBars: 0 }, costs);
  assert.equal(r.trades[0]!.reason, 'trail');
  near(r.trades[0]!.exit, 110 * 1.005 - 2);
  cols = columns(fromCloses([100, 100, 100, 100.2, 100.4, 100.6, 100.8, 101, 101, 101]));
  r = backtest(cols, sig(10, [2]), flatAtr, { ...rules, maxBars: 3 }, costs);
  assert.equal(r.trades[0]!.reason, 'time');
  assert.equal(r.trades[0]!.exitIndex, 6);
  r = backtest(cols, sig(10, [6]), flatAtr, rules, costs);
  assert.equal(r.trades.length, 0);
  assert.equal(r.open?.entryIndex, 7);

  assert.equal(entryLevels(100, 1, rules)?.stop, 98);
  assert.equal(entryLevels(100, 1, { ...rules, structure: true }, 95, 120)?.stop, 95);
  assert.equal(entryLevels(100, 1, { ...rules, structure: true }, 95, 120)?.target, 120);
  assert.equal(entryLevels(100, 1, { ...rules, structure: true }, 101)?.stop, 98, 'a chart stop above the price is not used');
  assert.equal(entryLevels(100, Number.NaN, rules), undefined);
});

test('stats: normal distribution, moments, PSR, deflated Sharpe, Kelly', () => {
  near(normCdf(0), 0.5, 1e-7);
  near(normCdf(1.959964), 0.975, 1e-6);
  near(normInv(0.975), 1.959964, 1e-5);
  near(normInv(0.01), -2.326348, 1e-5);
  for (const p of [0.001, 0.2, 0.5, 0.9, 0.999]) near(normCdf(normInv(p)), p, 1e-6);

  const s = summary(accOf([0.1, -0.05, 0.02, -0.01]));
  near(s.mean, 0.015);
  near(s.winRate, 0.5);
  near(s.profitFactor, 0.12 / 0.06);
  near(s.avgWin, 0.06);
  near(s.avgLoss, -0.03);
  near(s.sd, Math.sqrt((0.085 ** 2 + 0.065 ** 2 + 0.005 ** 2 + 0.025 ** 2) / 4));
  // forgetting: the old trade counts half after it
  const decayed = accAdd(accAdd(emptyAcc(), 1), 0, 0.5);
  near(decayed.n, 1.5);
  near(decayed.s1, 0.5);

  // more trades with the same edge: surer
  const one = { n: 20, sharpe: 0.3, skew: 0, kurt: 3 };
  assert.ok(psr({ ...one, n: 80 }) > psr(one));
  near(psr({ n: 20, sharpe: 0, skew: 0, kurt: 3 }), 0.5, 1e-7);
  // the best of many variants needs more to count
  assert.ok(expectedMaxSharpe(300, 0.04) > expectedMaxSharpe(10, 0.04));
  assert.ok(deflatedSharpe(one, 300, 0.04) < psr(one));
  assert.equal(expectedMaxSharpe(1, 0.04), 0);
  near(kelly(0.02, 0.1), 0.02 / 0.0104);
});

test('library: known entries, unique ids, no look into the future', () => {
  const variants = allVariants();
  const expected = FAMILIES.reduce((a, f) => a + f.grid.length * 4, 0);
  assert.equal(variants.length, expected);
  assert.ok(variants.length >= 300, `${variants.length} variants`);
  assert.equal(new Set(variants.map((v) => v.id)).size, variants.length);
  assert.ok(FAMILIES.some((f) => f.id === 'fibonacci'));
  const fib = variantById('fibonacci:40-0.886:A')!;
  assert.match(variantName(fib), /^Fibonacci-Rücksetzer 0,886 über 40 Kerzen · Stopp unter dem Schwung, Ziel Hoch des Schwungs/);
  assert.equal(variantById('ema-cross:9-21:B')?.exits.trailAtr, 3);
  assert.equal(exitRules('reversion', 'C')?.targetAtr, 2);

  // signals up to a candle are the same whether or not later candles exist; every family fires somewhere
  const candles = market(1500, 7, 0.002);
  const full = new Indicators(columns(candles));
  const cut = new Indicators(columns(candles.slice(0, 1000)));
  for (const family of FAMILIES) {
    let fired = false;
    for (const params of family.grid) {
      const a = family.signals(full, params);
      const b = family.signals(cut, params);
      for (let i = 0; i < 1000; i++) {
        assert.equal(a.entry[i], b.entry[i], `${family.id} ${params.join('-')} entry at ${i}`);
        assert.equal(a.exit[i], b.exit[i], `${family.id} ${params.join('-')} exit at ${i}`);
      }
      fired ||= a.entry.some((x) => x === 1);
    }
    assert.ok(fired, `${family.id} never fires`);
  }
});

const OPTS = { timeframe: '4h' as const, costs: { perSide: 0.003 }, maxDrawdown: 0.3, now: T0 + 7000 * H4 };

test('learner: finds a real trend edge in the replay, but stays on paper in a random market', () => {
  const trend = replay(market(6000, 1, 0.004), OPTS, 1000);
  assert.ok(trend.state.level >= LIVE_LEVEL, `trend: ${LEVELS[trend.state.level]!.name}`);
  assert.ok(trend.state.replay!.book > 1, `trend book ${trend.state.replay!.book}`);
  assert.ok(trend.state.replay!.trades >= 20);
  const champion = variantById(trend.state.champion!)!;
  assert.ok(['trend', 'breakout'].includes(champion.family.style), champion.id);
  assert.equal(trend.curve.length, 5000);
  // the replay is the past: real money only after own trades since the bot was created
  assert.equal(trend.state.ownTrades, 0);
  assert.equal(mayTradeLive(trend.state), false);
  assert.ok(OWN_TRADES_FOR_LIVE > 0);

  // random walks (even one that the book happened to trade well, seed 2) do not earn real money
  for (const seed of [2, 3]) {
    const noise = replay(market(4000, seed, 0), OPTS, 1000);
    assert.ok(noise.state.level < LIVE_LEVEL, `random ${seed}: ${LEVELS[noise.state.level]!.name}`);
    assert.ok(noise.state.summary!.filter.n > 100, 'the filter guessed forward trades');
    assert.equal(noise.state.summary!.filter.useful, false, 'no skill on noise');
  }
});

test('learner: live steps after the replay, stored and read back, exits on a stop the candles reached', () => {
  const candles = market(1300, 3, 0.004);
  const { state } = replay(candles.slice(0, 1200), OPTS, 600);
  const stored = parseLearner(serializeLearner(state), OPTS.now);
  assert.deepEqual(Object.keys(stored.arms).sort(), Object.keys(state.arms).sort());
  assert.equal(stored.level, state.level);
  assert.equal(stored.evaluated, state.evaluated);
  assert.equal(stored.filter.trained, true);
  assert.equal(learn(stored, candles.slice(0, 1200), OPTS).decision.why, 'Keine neue Kerze.');
  assert.equal(parseLearner('{kaputt', 5).bornAt, 5);
  assert.equal(parseLearner(JSON.stringify({ v: 2 }), 5).evaluated, 0);

  // walk on candle by candle as the app would
  let entered = 0;
  for (let k = 1201; k <= 1300; k++) {
    const { decision } = learn(stored, candles.slice(0, k), OPTS);
    if (decision.action === 'enter') {
      assert.equal(decision.live, false);
      assert.ok(openPosition(stored, decision, candles[k - 1]!.c, candles[k - 1]!.t + H4, false));
      entered++;
    } else if (decision.action === 'exit') {
      closePosition(stored, candles[k - 1]!.c, decision.reason, candles[k - 1]!.t + H4, OPTS);
    }
    assert.equal(stored.evaluated, candles[k - 1]!.t);
  }
  assert.ok(stored.summary!.forwardTrades > state.summary!.forwardTrades, 'more forward trades seen');

  // a stop that a candle reached while the app slept
  const fresh = newLearner(T0);
  const decision: EnterDecision = { action: 'enter', variant: 'ema-cross:9-21:A', atr: 1, signalTime: candles[1199]!.t, live: false, fraction: 0, why: '' };
  fresh.evaluated = candles[1199]!.t;
  openPosition(fresh, decision, candles[1199]!.c, candles[1199]!.t + 1, false);
  fresh.position!.stop = candles[1200]!.l + 0.0001;
  const { decision: out } = learn(fresh, candles.slice(0, 1201), OPTS);
  assert.equal(out.action, 'exit');
  assert.equal(out.action === 'exit' && out.reason, 'stop');
});

test('learner: price checks, the book and its levels', () => {
  const state = newLearner(T0);
  const decision: EnterDecision = { action: 'enter', variant: 'ema-cross:9-21:B', atr: 2, signalTime: T0, live: false, fraction: 0, why: '' };
  const pos = openPosition(state, decision, 100, T0 + 1, false)!;
  assert.equal(pos.stop, 94);
  assert.equal(pos.target, 0);
  assert.equal(checkPrice(state, 99), undefined);
  // the trailing stop (3 ATR) follows the highest price
  assert.equal(checkPrice(state, 110), undefined);
  assert.equal(state.position!.stop, 104);
  assert.equal(checkPrice(state, 104), 'trail');
  closePosition(state, 104, 'trail', T0 + 2, OPTS);
  assert.equal(state.bookTrades, 1);
  assert.equal(state.ownTrades, 1);
  near(state.equity, 1 + netReturn(100, 104, OPTS.costs));
  assert.equal(state.trades[0]!.reason, 'trail');
  assert.equal(state.level, 0);

  // 25 winning trades of +3 % with a few losers: Trader; then losses take the level away
  for (let i = 0; i < 25; i++) {
    openPosition(state, decision, 100, T0 + 10 + i, false);
    closePosition(state, i % 5 === 4 ? 99 : 103.7, 'signal', T0 + 10 + i, OPTS);
  }
  assert.ok(state.level >= LIVE_LEVEL, LEVELS[state.level]!.name);
  assert.ok(state.ownTrades >= OWN_TRADES_FOR_LIVE);
  assert.equal(mayTradeLive(state), true);
  state.halted = 'Verlust';
  assert.equal(mayTradeLive(state), false);
  state.halted = undefined;
  for (let i = 0; i < 12; i++) {
    openPosition(state, decision, 100, T0 + 100 + i, false);
    closePosition(state, 95, 'stop', T0 + 100 + i, OPTS);
  }
  assert.ok(state.level < LIVE_LEVEL, `after the losses: ${LEVELS[state.level]!.name}`);

  assert.equal(stakeFraction(0, summary(accOf([0.05, 0.05]))), 0);
  const good = summary(accOf([0.04, -0.02, 0.05, 0.03, -0.01]));
  const share = stakeFraction(LIVE_LEVEL, good);
  assert.ok(share >= 0.1 && share <= LEVELS[LIVE_LEVEL]!.stake);
});

test('learner: the kill switch stops real money after a fall of the book, paper losses only count for the level', () => {
  const opts = { ...OPTS, maxDrawdown: 0.1 };
  const decision: EnterDecision = { action: 'enter', variant: 'ema-cross:9-21:B', atr: 2, signalTime: T0, live: true, fraction: 0.25, why: '' };
  const state = newLearner(T0);
  // paper trades: the book falls 15 %, but nothing is halted (no real money was lost)
  for (let i = 0; i < 4; i++) {
    openPosition(state, decision, 100, T0 + 1 + i, false);
    closePosition(state, 96, 'stop', T0 + 1 + i, opts);
  }
  assert.ok(currentDrawdown(state) > 0.1, String(currentDrawdown(state)));
  assert.equal(state.halted, undefined);
  // a trade with real money that ends below the limit stops the real money
  openPosition(state, decision, 100, T0 + 10, true);
  closePosition(state, 99, 'stop', T0 + 10, opts, -0.012);
  assert.match(state.halted ?? '', /unter seinem Höchststand.*auf der Karte des Bots wieder erlaubst/);
  assert.equal(state.trades[0]!.live, true);
  near(state.trades[0]!.ret, -0.012);
  assert.equal(mayTradeLive(state), false);
  // a new high ends the drawdown of now (the level looks at it, not at the deepest hole of the past)
  state.equity = state.peak * 1.01;
  state.peak = state.equity;
  assert.equal(currentDrawdown(state), 0);
  assert.ok(state.maxDrawdown > 0.1);
});

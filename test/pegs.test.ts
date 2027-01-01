// The stablecoin watch: when a dollar token is really below its dollar, what the user hears, and when positions close.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PEG_SETTINGS, isDollarToken, judgePeg, parsePegSettings, pegBadge, pegShown, type PegState } from '../src/pegs.ts';
import { type PegHolding, PegWatch } from '../src/app/peg-watch.ts';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const fresh = (): PegState => ({ symbol: 'USDC', lows: 0, deep: 0 });
const settings = (exitPercent?: number) => ({ on: true, warnPercent: 1, ...(exitPercent ? { exitPercent } : {}) });

test('Dollar-Token am Symbol erkannt, Token mit Zinsen und Euro nicht', () => {
  for (const symbol of ['USDC', 'usdc', 'USD₮0', 'BSC-USD', 'DAI', 'USDbC', 'crvUSD', 'USDG', 'USDe', 'GHO']) assert.ok(isDollarToken(symbol), symbol);
  for (const symbol of ['WETH', 'EURC', 'sUSDe', 'sDAI', 'apyUSD', 'sfrxUSD', 'BtcUSD', 'jlUSDC', 'USDY']) assert.ok(!isDollarToken(symbol), symbol);
});

test('Gewarnt wird erst beim zweiten Blick, wenn zwei Quellen es sagen, und nur einmal je Stufe', () => {
  const state = fresh();
  const at = (minute: number, usd: number, second?: number, liquidityUsd = 5e6) => judgePeg(state, { at: T0 + minute * MIN, usd, liquidityUsd, second }, settings());
  assert.equal(at(0, 0.9995).suspicious, false);
  const first = at(5, 0.985, 0.986);
  assert.deepEqual([first.tell, first.suspicious], [undefined, true]);
  const second = at(6, 0.984, 0.983);
  assert.equal(second.tell, 'low');
  assert.ok(Math.abs(second.below - 1.6) < 1e-9, 'die vorsichtigere der beiden Quellen zählt');
  assert.equal(at(7, 0.984, 0.984).tell, undefined, 'dieselbe Stufe nicht noch einmal');
  assert.equal(at(8, 0.96, 0.965).tell, 'lower', 'unter 3 %');
  assert.equal(at(9, 0.96, 0.965).tell, undefined);
  assert.ok(pegShown(state));
  // back: near the dollar twice in a row
  assert.equal(at(10, 0.998).tell, undefined);
  assert.equal(at(11, 0.999).tell, 'back');
  assert.ok(!pegShown(state));
});

test('Ein einzelner Ausreißer und eine Quelle allein lösen keinen schnellen Alarm aus', () => {
  const state = fresh();
  const alone = (minute: number, usd: number, liquidityUsd = 5e6) => judgePeg(state, { at: T0 + minute * MIN, usd, liquidityUsd }, settings());
  assert.equal(alone(0, 0.9).tell, undefined);
  assert.equal(alone(1, 1).suspicious, false, 'ein Ausreißer ist vergessen');
  assert.equal(alone(2, 0.98).tell, undefined);
  assert.equal(alone(3, 0.98).tell, undefined);
  assert.equal(alone(4, 0.98).tell, undefined, 'erst nach zehn Minuten');
  const told = alone(13, 0.98);
  assert.deepEqual([told.tell, told.confirmed], ['low', false]);
  // the two sources disagree: nothing is wrong with the token
  const split = fresh();
  for (let minute = 0; minute < 30; minute++) assert.equal(judgePeg(split, { at: T0 + minute * MIN, usd: 0.95, liquidityUsd: 5e6, second: 0.9999 }, settings()).tell, undefined);
  // a pool with next to nothing in it needs more
  const thin = fresh();
  for (let minute = 0; minute < 30; minute++) assert.equal(judgePeg(thin, { at: T0 + minute * MIN, usd: 0.98, liquidityUsd: 3_000 }, settings()).tell, undefined);
});

test('Auflösen nur mit zwei Quellen, tief genug und zweimal hintereinander', () => {
  const state = fresh();
  const at = (minute: number, usd: number, second?: number) => judgePeg(state, { at: T0 + minute * MIN, usd, liquidityUsd: 5e6, second }, settings(3)).exit;
  assert.equal(at(0, 0.96, 0.96), false);
  assert.equal(at(1, 0.98, 0.98), false, 'nicht tief genug');
  assert.equal(at(2, 0.96, 0.96), false, 'wieder das erste Mal tief');
  assert.equal(at(3, 0.955, 0.96), true);
  assert.equal(at(4, 0.9), false, 'eine Quelle allein löst nie auf');
  assert.equal(judgePeg(fresh(), { at: T0, usd: 0.5, liquidityUsd: 5e6, second: 0.5 }, settings()).exit, false, 'ohne Einstellung nie');
});

test('Einstellungen: alles Unlesbare wird der Standard, Auflösen nie vor dem Warnen', () => {
  assert.deepEqual(parsePegSettings(undefined), DEFAULT_PEG_SETTINGS);
  assert.deepEqual(parsePegSettings('{kaputt'), DEFAULT_PEG_SETTINGS);
  assert.deepEqual(parsePegSettings('{"on":false,"warnPercent":3,"exitPercent":2}'), { on: false, warnPercent: 3 });
  assert.deepEqual(parsePegSettings('{"warnPercent":1,"exitPercent":5}'), { on: true, warnPercent: 1, exitPercent: 5 });
});

/** A watch over WETH/USDC and USDC/USDT positions with prices the test sets. */
function setup() {
  const map = new Map<string, string>();
  const clock = { now: T0 };
  const prices: Record<string, number | undefined> = { '0xusdc': 1, '0xusdt': 1 };
  const seen = { notes: [] as string[], exits: [] as string[], pegs: {} as Record<string, number | undefined>, log: [] as string[] };
  const options = { may: true, refuse: undefined as string | undefined, held: true, doubt: undefined as string | undefined, more: [] as PegHolding[] };
  const position = (id: string, label: string, other: [string, string]) => ({ id, solana: false, label, other: { address: other[0], symbol: other[1], ...(options.doubt ? { doubt: options.doubt } : {}) } });
  const make = () =>
    new PegWatch({
      storage: { get: (key) => map.get(key), set: (key, value) => void map.set(key, value), remove: (key) => void map.delete(key) },
      held: (): PegHolding[] =>
        options.held
          ? [
              { chainId: '8453', chainName: 'Base', address: '0xusdc', symbol: 'USDC', places: ['Wallet'], positions: [position('a', 'WETH/USDC #1', ['0xweth', 'WETH']), position('b', 'USDC/USDT #2', ['0xusdt', 'USDT'])] },
              { chainId: '8453', chainName: 'Base', address: '0xusdt', symbol: 'USDT', places: [], positions: [position('b', 'USDC/USDT #2', ['0xusdc', 'USDC'])] },
              ...options.more,
            ]
          : [],
      market: async (_chain, address) => (prices[address] === undefined ? undefined : { usd: prices[address], liquidityUsd: 5e6 }),
      rate: async (_chain, address) => (address === '0xusdc' ? { other: '0xusdt', rate: prices['0xusdc']! / prices['0xusdt']! } : { other: '0xusdc', rate: prices[address]! / prices['0xusdc']! }),
      exit: (entry, reason) => {
        if (options.refuse) return options.refuse;
        seen.exits.push(`${entry.id} → ${entry.other.symbol} (${reason})`);
        return undefined;
      },
      mayAct: () => options.may,
      setPrice: (_chain, address, usd) => void (seen.pegs[address] = usd),
      notify: (title, text) => void seen.notes.push(`${title}: ${text}`),
      log: (_level, text) => void seen.log.push(text),
      changed: () => undefined,
      now: () => clock.now,
    });
  const look = async (watch: PegWatch, minutes = 1) => {
    clock.now += minutes * MIN;
    await watch.run();
  };
  return { make, prices, seen, options, look, clock };
}

test('Wächter: warnt mit den betroffenen Positionen, liest bei Verdacht jede Minute, meldet die Rückkehr', async () => {
  const { make, prices, seen, look, options } = setup();
  const watch = make();
  await watch.run();
  assert.equal(watch.nextLook(), 300, 'alle fünf Minuten');
  await look(watch, 1);
  assert.equal(watch.views()[0]!.at, T0, 'vorher liest er nicht');
  prices['0xusdc'] = 0.97;
  await look(watch, 5);
  assert.deepEqual([watch.nextLook(), seen.notes.length], [60, 0]);
  await look(watch);
  assert.equal(seen.notes.length, 1);
  assert.match(seen.notes[0]!, /^Stablecoin unter 1 \$: ⚠️ USDC auf Base kostet nur noch 0,97 \$ \(3 % unter 1 \$\)\. Betroffen: WETH\/USDC #1, USDC\/USDT #2, Wallet\. In der App kannst du/);
  assert.ok(Math.abs(seen.pegs['0xusdc']! - 0.97) < 1e-9, 'die App rechnet mit dem wirklichen Kurs');
  assert.equal(seen.pegs['0xusdt'], undefined);
  assert.deepEqual(seen.exits, [], 'ohne Auftrag verkauft er nichts');
  const [usdc, usdt] = watch.views();
  assert.deepEqual([usdc!.symbol, usdc!.alarm, usdc!.confirmed, usdt!.alarm], ['USDC', true, true, false]);
  // dismissed: gone until it gets worse; a restart remembers that the user was told
  watch.dismiss(usdc!.key);
  assert.equal(watch.views()[0]!.alarm, false);
  const again = make();
  await look(again);
  await look(again);
  assert.equal(seen.notes.length, 1, 'nach einem Neustart nicht noch einmal');
  prices['0xusdc'] = 0.93;
  await look(again);
  assert.match(seen.notes[1]!, /^Stablecoin fällt weiter/);
  assert.equal(again.views()[0]!.alarm, true);
  // right after a start nothing is read yet: what was told stays
  options.held = false;
  const third = make();
  await look(third);
  // … and the first look comes with the first position, not five minutes later
  options.held = true;
  prices['0xusdc'] = 1;
  await look(third, 0.1);
  await look(third);
  assert.match(seen.notes.at(-1)!, /USDC auf Base ist wieder bei 1,00 \$/);
  assert.equal(seen.pegs['0xusdc'], undefined);
});

test('Wächter: löst auf Wunsch auf, in den anderen Token; nicht ohne Erlaubnis, nicht wenn beide fallen', async () => {
  const { make, prices, seen, look, options } = setup();
  const watch = make();
  watch.change({ on: true, warnPercent: 1, exitPercent: 5 });
  await watch.run(true);
  prices['0xusdc'] = 0.94;
  options.may = false;
  await look(watch, 5);
  await look(watch);
  await look(watch);
  assert.deepEqual(seen.exits, [], 'Hintergrund aus oder Not-Aus');
  options.may = true;
  options.refuse = 'Die Position ist ausgeschaltet.';
  await look(watch);
  await look(watch);
  assert.equal(seen.notes.filter((note) => /das geht gerade nicht/.test(note)).length, 2, 'je Position einmal gesagt');
  options.refuse = undefined;
  await look(watch);
  await look(watch);
  assert.deepEqual(seen.exits, ['a → WETH (Stablecoin-Wächter: USDC bei 0,94 $)', 'b → USDT (Stablecoin-Wächter: USDC bei 0,94 $)'], 'jede genau einmal');

  const both = setup();
  const second = both.make();
  second.change({ on: true, warnPercent: 1, exitPercent: 5 });
  both.prices['0xusdt'] = 0.9;
  both.prices['0xusdc'] = 0.9;
  for (let i = 0; i < 4; i++) await both.look(second);
  assert.deepEqual(both.seen.exits, ['a → WETH (Stablecoin-Wächter: USDC bei 0,90 $)']);
  assert.ok(both.seen.notes.some((note) => /USDC\/USDT #2: Beide Token sind unter 1 \$/.test(note)));
});

test('Wächter: tauscht nichts in einen Token, der nur so heißt wie ein bekannter; einmal gesagt, der Nutzer entscheidet', async () => {
  const { make, prices, seen, look, options } = setup();
  options.doubt = 'WETH steht in keiner Token-Liste der App: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie.';
  const watch = make();
  watch.change({ on: true, warnPercent: 1, exitPercent: 5 });
  await watch.run(true);
  prices['0xusdc'] = 0.9;
  for (let i = 0; i < 6; i++) await look(watch);
  assert.deepEqual(seen.exits, []);
  const said = seen.notes.filter((note) => /WETH\/USDC #1: USDC bei 0,90 \$\. Die App löst sie nicht von selbst auf: WETH steht in keiner Token-Liste/.test(note));
  assert.equal(said.length, 1);
});

test('Wächter: Was nur dem Namen nach ein Dollar ist, beobachtet er erst, wenn es einmal bei einem stand', async () => {
  const { make, prices, seen, look, options } = setup();
  const cash = (address: string): PegHolding => ({ chainId: '4663', chainName: 'Robinhood Chain', address, symbol: 'CASH', named: true, places: [], positions: [{ id: address, solana: false, label: `WETH/CASH ${address}`, other: { address: '0xweth', symbol: 'WETH' } }] });
  options.more = [cash('0xcoin'), cash('0xdollar')];
  prices['0xcoin'] = 0.0001;
  prices['0xdollar'] = 0.995;
  const watch = make();
  watch.change({ on: true, warnPercent: 1, exitPercent: 5 });
  await watch.run(true);
  for (let i = 0; i < 6; i++) await look(watch, 5);
  assert.deepEqual([seen.exits, seen.notes], [[], []], 'ein Coin, der nie ein Dollar war, hat keinen zu verlieren');
  assert.deepEqual(watch.views().filter(({ symbol }) => symbol === 'CASH').map(({ address }) => address), ['0xdollar'], 'und steht nicht unter den Dollar-Token');
  // the other one falls, and from then on it counts like any dollar, after a start of the app as well
  const later = make();
  prices['0xdollar'] = 0.6;
  await later.run(true);
  for (let i = 0; i < 6; i++) await look(later);
  assert.deepEqual(seen.exits, ['0xdollar → WETH (Stablecoin-Wächter: CASH bei 0,60 $)']);
  assert.equal(seen.notes.filter((note) => /CASH auf Robinhood Chain kostet nur noch 0,60 \$/.test(note)).length, 1);
});

test('Wächter: aus heißt aus, und eine Quelle ohne Antwort ändert nichts', async () => {
  const { make, prices, seen, look } = setup();
  const watch = make();
  watch.change({ on: false, warnPercent: 1 });
  prices['0xusdc'] = 0.5;
  for (let i = 0; i < 5; i++) await look(watch, 5);
  assert.deepEqual([seen.notes, watch.nextLook()], [[], undefined]);
  watch.change({ on: true, warnPercent: 1 });
  prices['0xusdc'] = undefined;
  for (let i = 0; i < 5; i++) await look(watch, 5);
  assert.equal(seen.notes.length, 0);
  assert.equal(watch.views().find((view) => view.symbol === 'USDC')!.usd, undefined, 'steht ohne Kurs auf der Karte');
});

test('Das Schild sagt nur „Alle bei 1 $“, wenn jeder Token einen Kurs von jetzt hat', () => {
  const token = (symbol: string, more: object = {}) => ({ symbol, usd: 1, stale: false, unsure: false, ...more });
  const text = (...tokens: ReturnType<typeof token>[]) => pegBadge(true, tokens);
  assert.deepEqual(text(token('USDC'), token('USDT')), { text: 'Alle bei 1 $', tone: 'ok' });
  assert.deepEqual(text(token('USDC'), token('USDT0', { usd: undefined })), { text: '1 von 2 ohne Kurs', tone: 'warn' });
  assert.deepEqual(text(token('USDC', { stale: true })), { text: 'Kein Kurs', tone: 'warn' });
  assert.deepEqual(text(token('USDC', { usd: 0.98, unsure: true }), token('USDT0', { usd: undefined })), { text: 'USDC auffällig, prüft nach', tone: 'warn' });
  assert.deepEqual(text(token('USDC', { usd: 0.98, low: 2 }), token('USDC', { low: 2 }), token('DAI', { unsure: true })), { text: 'USDC unter 1 $', tone: 'bad' });
  assert.deepEqual(pegBadge(true, []), { text: 'Wartet auf Dollar-Token', tone: '' });
  assert.deepEqual(pegBadge(false, [token('USDC', { low: 5 })]), { text: 'Aus', tone: '' });
});

test('Wächter: antwortet die Kursquelle länger nicht, gilt der letzte Kurs als alt; ein erster tiefer Kurs steht als auffällig da', async () => {
  const { make, prices, look } = setup();
  const watch = make();
  const badge = () => pegBadge(true, watch.views()).text;
  await watch.run();
  assert.equal(badge(), 'Alle bei 1 $');
  prices['0xusdc'] = undefined;
  for (let i = 0; i < 4; i++) await look(watch, 5);
  assert.equal(badge(), 'Alle bei 1 $', 'zwanzig Minuten sind noch kein alter Kurs');
  await look(watch, 5);
  assert.equal(badge(), '1 von 2 ohne Kurs');
  assert.equal(watch.views().find((view) => view.symbol === 'USDC')!.usd, 1, 'der letzte bleibt zu sehen, mit seinem Alter');
  prices['0xusdc'] = 0.97;
  await look(watch, 5);
  assert.equal(badge(), 'USDC auffällig, prüft nach');
  await look(watch);
  assert.equal(badge(), 'USDC unter 1 $');
});

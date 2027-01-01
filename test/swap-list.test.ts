// The ways of a swap as people see them: the lines of the list, the list itself and the sheet that holds it
// (swap-ways-ui.ts). What the trader makes of a choice is in swap-choice.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { type ChoiceHooks, NO_WAY_CHOSEN, SwapChoice, type WayLine, planLines, planWarnings, wayLines, waysList } from '../src/app/swap-ways-ui.ts';
import type { SwapPlan, SwapQuote } from '../src/app/trader.ts';
import { TinyElement, tiny, useTinyDom } from './helpers/tiny-dom.ts';

useTinyDom();

const plain = (text: string) => text.replace(/\s/g, ' ');
/** A way that brings so many USDC (6 decimals), and what is left of it after its gas. */
const way = (id: string, brings: number | undefined, more: Partial<SwapQuote> = {}): SwapQuote => ({
  id,
  via: 'pool',
  label: id,
  amountOut: brings === undefined ? undefined : BigInt(Math.round(brings * 1e6)),
  net: brings === undefined ? undefined : BigInt(Math.round((brings - (more.gasUsd ?? 0)) * 1e6)),
  best: false,
  chosen: false,
  ...more,
});
const USDC = { address: '0x2', symbol: 'USDC', decimals: 6 };
const planOf = (quotes: SwapQuote[], more: Partial<SwapPlan> = {}): SwapPlan =>
  ({ quotes, nativeOut: false, tokenOut: USDC, usdOut: 1, symbolOut: 'USDC', lines: ['1 WETH tauschen', 'Du bekommst …', 'Verglichen: …', 'Gas: …'], compared: 'Verglichen: …', warnings: ['dünner Pool'], ...more }) as SwapPlan;

test('a line of the list: what the way brings, how far it is behind the best one after gas, and what speaks against it', () => {
  const lines = wayLines(
    planOf([
      way('best', 2000, { best: true, chosen: true, gasUsd: 1, tried: true }),
      way('second', 1990.5, { gasUsd: 0.5 }),
      way('hook', 1990, { gasUsd: 1, hookPips: 9_000, tried: true }),
      way('dear hook', 1900, { gasUsd: 1, hookPips: 52_000, tried: true }),
      way('doubt', 1800, { gasUsd: 1, doubt: true }),
      way('trap', 1700, { gasUsd: 1, tried: true, sale: { kind: 'fails', reason: 'x', sure: true } }),
      way('lock', 1700, { gasUsd: 1, tried: true, sale: { kind: 'fails', reason: 'x', sure: false } }),
      way('crumbs', 1700, { gasUsd: 1, tried: true, sale: { kind: 'sells', back: 0.0047 } }),
      way('taxed', 1700, { gasUsd: 1, tried: true, sale: { kind: 'sells', back: 0.8 } }),
      way('refused', undefined, { error: 'würde scheitern: abgelehnt (paused)' }),
      way('silent', undefined),
    ]),
  );
  assert.deepEqual(
    lines.map(({ id, out, facts, warnings, best, chosen }) => [id, out, plain(facts.join(' · ')), plain(warnings.join(' · ')), ...(best ? ['best'] : []), ...(chosen ? ['chosen'] : [])]),
    [
      ['best', '2.000', 'Gas 1,00 $ · geprobt', '', 'best', 'chosen'],
      ['second', '1.990,5', '9,00 $ weniger (0,45 %) · Gas 0,50 $', ''],
      ['hook', '1.990', '10,00 $ weniger (0,5 %) · Gas 1,00 $ · Hook: ein Tausch kostet 0,9 % · geprobt', ''],
      ['dear hook', '1.900', '100,00 $ weniger (5 %) · Gas 1,00 $ · geprobt', 'Hook: ein Tausch kostet 5,2 %'],
      ['doubt', '1.800', '200,00 $ weniger (10 %) · Gas 1,00 $', 'in der Probe gescheitert'],
      ['trap', '1.700', '300,00 $ weniger (15 %) · Gas 1,00 $ · geprobt', 'danach nicht wieder verkäuflich'],
      ['lock', '1.700', '300,00 $ weniger (15 %) · Gas 1,00 $ · geprobt', 'gleich danach nicht wieder verkäuflich'],
      ['crumbs', '1.700', '300,00 $ weniger (15 %) · Gas 1,00 $ · geprobt', 'beim Verkauf wären 99 % weg'],
      ['taxed', '1.700', '300,00 $ weniger (15 %) · Gas 1,00 $ · geprobt', ''],
      ['refused', undefined, 'würde scheitern: abgelehnt (paused)', ''],
      ['silent', undefined, 'kein Angebot', ''],
    ],
  );
});

test('without a price the gap is a share, without the gas of every way the amounts are compared, and the coin has 18 decimals', () => {
  const quotes = [way('best', 2000, { best: true }), way('other', 1980), way('same', 2000)];
  assert.deepEqual(wayLines(planOf(quotes, { usdOut: undefined })).map(({ facts }) => plain(facts.join())), ['', '1 % weniger', 'gleich viel']);
  // one whose gas nobody knows: by the amounts alone, or it would look dearer or cheaper than it is
  const mixed = [way('best', 2000, { best: true, gasUsd: 5 }), way('other', 1990, { net: undefined })];
  assert.equal(plain(wayLines(planOf(mixed))[1]!.facts[0]!), '10,00 $ weniger (0,5 %)');
  const coin = { quotes: [{ ...way('best', undefined), amountOut: 5n * 10n ** 17n, net: 5n * 10n ** 17n, best: true }], nativeOut: true, tokenOut: USDC, usdOut: 2000 };
  assert.equal(wayLines(coin)[0]!.out, '0,5');
});

test('after a swap that failed its way says so and is not called the best one any more', () => {
  const quotes = [way('best', 2000, { best: true, gasUsd: 1 }), way('second', 1990, { chosen: true, gasUsd: 1 })];
  const [failed, next] = wayLines(planOf(quotes), 'best');
  assert.deepEqual([failed!.best, failed!.warnings, next!.chosen, plain(next!.facts[0]!)], [false, ['eben gescheitert'], true, '10,00 $ weniger (0,5 %)']);
});

const line = (id: string, more: Partial<WayLine> = {}): WayLine => ({ id, label: `Weg ${id}`, out: '1', facts: [], warnings: [], best: false, chosen: false, ...more });
const drawn = (lines: WayLine[], picked: string[] = []) => {
  const folds: Record<string, [string, string[]]> = {};
  const list = tiny(
    waysList(lines, {
      symbol: 'USDC',
      pick: (id) => void picked.push(id),
      fold: (key, summary, ...rows) => {
        folds[key] = [summary, rows.map((row) => tiny(row).attributes['data-id']!)];
        const details = new TinyElement('details');
        for (const row of rows) details.appendChild(tiny(row));
        return details as unknown as HTMLElement;
      },
    }),
  );
  const folded = new Set(list.all('details').flatMap((each) => each.all('.swap-way')));
  return { list, folds, open: list.all('.swap-way').filter((row) => !folded.has(row)).map((row) => row.attributes['data-id']) };
};

test('the list: three ways at once and always the one chosen, the others and those that do not go behind a tap', () => {
  const lines = ['1', '2', '3', '4', '5', '6'].map((id) => line(id, { chosen: id === '5', best: id === '1' }));
  const { list, folds, open } = drawn([...lines, line('x', { out: undefined, facts: ['kein Weg'] }), line('y', { out: undefined, facts: ['kein Weg'] })]);
  assert.deepEqual(open, ['1', '2', '3', '5']);
  assert.deepEqual(folds['swap-ways-more'], ['2 weitere Wege', ['4', '6']]);
  assert.deepEqual(folds['swap-ways-refused'], ['2 Wege gehen gerade nicht', ['x', 'y']]);
  assert.equal(plain(list.all('.swap-ways-head')[0]!.textContent), 'Weg wählenUSDC');
  assert.equal(list.all('.badge').length, 1);
  // a fourth one stands there itself: a fold with one row in it saves nothing
  assert.deepEqual(drawn(lines.slice(0, 4)).open, ['1', '2', '3', '4']);
  // what does not go cannot be tapped
  assert.equal(list.all('input').length, 6);
  assert.deepEqual(list.all('input').filter((each) => each.checked).map((each) => each.value), ['5']);
});

test('a tap takes the way; where only one goes there is nothing to choose, and each list is a group of its own', () => {
  const picked: string[] = [];
  const { list } = drawn([line('a', { chosen: true }), line('b')], picked);
  list.all('input')[1]!.fire('change');
  assert.deepEqual(picked, ['b']);
  const only = drawn([line('a', { chosen: true, best: true }), line('b', { out: undefined, facts: ['kein Weg'] })]);
  assert.equal(only.list.all('input').length, 0);
  assert.equal(plain(only.list.all('.swap-ways-head')[0]!.textContent), 'WegUSDC');
  // … unless the app did not take it by itself (a hook that is too dear): then it wants a tap, and there is one to give
  const dear = drawn([line('a'), line('b', { out: undefined, facts: ['kein Weg'] })], picked);
  assert.equal(plain(dear.list.all('.swap-ways-head')[0]!.textContent), 'Weg wählenUSDC');
  assert.equal(dear.list.all('.swap-way.only').length, 0);
  dear.list.all('input')[0]!.fire('change');
  assert.deepEqual(picked, ['b', 'a']);
  assert.equal(only.folds['swap-ways-refused']![0], 'Ein Weg geht gerade nicht');
  assert.notEqual(list.all('input')[0]!.attributes.name, drawn([line('a'), line('b')]).list.all('input')[0]!.attributes.name);
});

test('the sheet leaves out the line that names the other ways; before one is chosen it shows no numbers of any', () => {
  const plan = planOf([way('best', 2000, { best: true, chosen: true })]);
  assert.deepEqual(planLines(plan), ['1 WETH tauschen', 'Du bekommst …', 'Gas: …']);
  assert.deepEqual(planWarnings(plan), ['dünner Pool']);
  assert.deepEqual(planLines({ ...plan, mustChoose: true }), ['1 WETH tauschen']);
  assert.deepEqual(planWarnings({ ...plan, mustChoose: true }), [NO_WAY_CHOSEN]);
  // a token nobody can sell again is said before anything is chosen; where one way of several says so, its line does
  const trap = { sale: { kind: 'fails', reason: 'x', sure: true } } as const;
  const [first, second] = planWarnings(planOf([way('a', 2000, trap), way('b', undefined)], { mustChoose: true }));
  assert.match(first!, /^USDC ließ sich .* sehr wahrscheinlich eine Falle/);
  assert.equal(second, NO_WAY_CHOSEN);
  const crumbs = { sale: { kind: 'sells', back: 0.001 } } as const;
  assert.match(planWarnings(planOf([way('a', 2000, trap), way('b', 1990, crumbs)], { mustChoose: true }))[0]!, /eine Falle/);
  assert.match(planWarnings(planOf([way('b', 1990, crumbs)], { mustChoose: true }))[0]!, /99 % deines Geldes weg/);
  assert.deepEqual(planWarnings(planOf([way('a', 2000, trap), way('b', 1990, { hookPips: 90_000 })], { mustChoose: true })), [NO_WAY_CHOSEN]);
});

/** A sheet whose answers come when the test says so. */
function sheet(first: SwapPlan | Promise<SwapPlan>, options = { list: true }) {
  const waiting: { what: string; answer: (plan: SwapPlan) => void; fail: (error: Error) => void }[] = [];
  const later = (what: string) => new Promise<SwapPlan>((answer, fail) => waiting.push({ what, answer, fail }));
  const hooks: ChoiceHooks = {
    choose: (_plan, id) => later(`choose ${id}`),
    renew: () => later('renew'),
    errorText: (error) => (error as Error).message,
    fold: (_key, summary, ...rows) => {
      const details = new TinyElement('details', summary);
      for (const row of rows) details.appendChild(tiny(row));
      return details as unknown as HTMLElement;
    },
    notes: () => [],
  };
  const choice = new SwapChoice(first, hooks, options);
  const element = tiny(choice.element);
  return { choice, waiting, element, message: () => element.all('.swap-choice-message')[0]?.textContent ?? '', settle: () => new Promise((done) => setTimeout(done, 0)) };
}
const two = (chosen: string, title = 'x', more: Partial<SwapPlan> = {}) =>
  planOf([way('a', 2000, { best: true, chosen: chosen === 'a' }), way('b', 1990, { chosen: chosen === 'b' })], { lines: [title], compared: undefined, warnings: [], ...more });

test('the sheet: what is taken is what stands there; between a tap and its numbers there is nothing to take', async () => {
  const first = two('a', 'über a');
  const world = sheet(first);
  assert.equal(world.choice.taken(), first);
  world.element.all('input')[1]!.fire('change');
  assert.equal(world.waiting[0]!.what, 'choose b');
  assert.equal(world.message(), '');
  assert.equal(world.choice.taken(), undefined);
  assert.equal(world.message(), 'Einen Moment, die App rechnet noch.', 'ein Tipp bleibt nie ohne Antwort');
  // another tap before the answer: the older answer comes last and changes nothing
  world.element.all('input')[0]!.fire('change');
  const [toB, toA] = [two('b', 'über b'), two('a', 'wieder a')];
  world.waiting[1]!.answer(toA);
  await world.settle();
  world.waiting[0]!.answer(toB);
  await world.settle();
  assert.equal(world.message(), '', 'mit den Zahlen ist der Hinweis weg');
  assert.equal(world.choice.taken(), toA);
  assert.equal(world.element.all('.big')[0]!.textContent, 'wieder a');
  // a way that is gone meanwhile: what was chosen stays, with the reason
  world.element.all('input')[1]!.fire('change');
  world.waiting[2]!.fail(new Error('Diesen Weg gibt es nicht mehr.'));
  await world.settle();
  assert.equal(world.message(), 'Diesen Weg gibt es nicht mehr.');
  assert.equal(world.choice.taken(), toA);
});

test('the sheet: nothing is taken without a choice where the app makes none, nor from numbers older than a minute', async () => {
  const open = sheet(two('', 'x', { mustChoose: true }));
  assert.equal(open.choice.taken(), undefined);
  assert.equal(open.message(), 'Tippe erst einen Weg an.');
  const old = sheet(two('a'));
  const now = Date.now;
  Date.now = () => now() + 61_000;
  try {
    assert.equal(old.choice.taken(), undefined);
    assert.equal(old.waiting[0]!.what, 'renew');
    assert.match(old.message(), /älter als eine Minute, die App rechnet neu/);
    assert.equal(old.choice.taken(), undefined, 'erst die neuen Zahlen, dann ein Tipp');
    const fresh = two('a', 'neu');
    old.waiting[0]!.answer(fresh);
    await old.settle();
    assert.match(old.message(), /Neu gerechnet/);
    assert.equal(old.choice.taken(), fresh);
    assert.equal(old.waiting.length, 1);
  } finally {
    Date.now = now;
  }
});

test('the sheet after a failure: the offer is still being asked for, then it stands there, or why there is none', async () => {
  let answer!: (plan: SwapPlan) => void;
  const world = sheet(new Promise<SwapPlan>((done) => (answer = done)));
  assert.match(world.element.textContent, /Rechne die Wege neu/);
  assert.equal(world.choice.taken(), undefined);
  const plan = two('b');
  answer(plan);
  await world.settle();
  assert.equal(world.choice.taken(), plan);
  assert.ok(!/Rechne die Wege neu/.test(world.element.textContent));
  const none = sheet(Promise.reject(new Error('Kein Weg mehr.')));
  await none.settle();
  assert.equal(none.element.textContent, 'Kein Weg mehr.');
  assert.equal(none.choice.taken(), undefined);
  // the form has the list itself: the sheet over it does not repeat it
  assert.equal(sheet(two('a'), { list: false }).element.all('.swap-ways').length, 0);
});

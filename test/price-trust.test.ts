// Whether a rebalance may put money around the price its pool has now (src/price-trust.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAR_ALONE, type KeptDoubt, PRICE_TELL_MS, SILENT_MS, UNCONFIRMED_MS, farPriceDoubt, nextDoubt, sameDoubt, strayed } from '../src/price-trust.ts';

const MINUTE = 60_000;

test('a price close to the range is simply taken: 2 % and the fee of the pool beyond it, either way', () => {
  assert.deepEqual([strayed(100, 95, 105), strayed(107, 95, 105), strayed(93.2, 95, 105)], [undefined, undefined, undefined]);
  assert.ok(Math.abs(strayed(107.2, 95, 105)! - 0.020952) < 1e-5);
  assert.ok(Math.abs(strayed(93, 95, 105)! - 0.021505) < 1e-5, 'nach unten so weit wie nach oben');
  // a 1 % pool stands 3 % off for nobody's gain; the flag of a dynamic fee (Uniswap V4) is no fee
  assert.equal(strayed(108, 95, 105, 10_000), undefined);
  assert.ok(strayed(108.2, 95, 105, 10_000));
  assert.ok(strayed(108, 95, 105, 0x800000));
  // away from a price instead of a range
  assert.equal(strayed(101, 100, 100), undefined);
  assert.equal(strayed(150, 100, 100), 0.5);
  assert.equal(strayed(50, 100, 100), 1, 'der halbe Preis ist so weit weg wie der doppelte');
});

test('a far price: refused as long as others name another one, taken where nobody could know better', () => {
  const at = (price: number, share: number, usd: [number | undefined, number | undefined], more: object = {}) => farPriceDoubt({ price, share, feePips: 3_000, tokens: [['TKN', usd[0]], ['USDC', usd[1]]], ...more });
  assert.equal(at(1.05, 0.05, [1.04, 1]), undefined, 'die anderen nennen ihn auch');
  assert.equal(at(3, 2, [2.95, 1]), undefined, 'auch einen, der sich verdreifacht hat');
  assert.deepEqual(at(1.05, 0.05, [1, 1]), { text: 'Der Preis im Pool liegt etwa 5 % über dem Marktpreis' });
  assert.deepEqual(at(0.5, 0.9, [1, 1]), { text: 'Der Preis im Pool liegt etwa 50 % unter dem Marktpreis' });
  // the pool is the only market there is: a small jump is taken, a large one has to stand for an hour
  assert.equal(at(1.2, 0.2, [undefined, 1]), undefined);
  assert.equal(at(1.25, FAR_ALONE, [undefined, 1]), undefined);
  assert.deepEqual(at(1.3, 0.3, [undefined, 1]), { text: 'Der Preis im Pool ist um etwa 30 % weggesprungen, und sonst nennt niemand einen Kurs von TKN', forMs: UNCONFIRMED_MS });
  assert.equal(at(40, 39, [undefined, undefined])!.text, 'Der Preis im Pool ist um etwa mehr als 1.000 % weggesprungen, und sonst nennt niemand einen Kurs von TKN und USDC');
  // a missing number switches no check off: who may know better did not answer
  assert.deepEqual(at(1.05, 0.05, [undefined, 1], { silent: true }), { text: 'Der Preis im Pool ist um etwa 5 % weggesprungen, und wer den Kurs von TKN kennt, antwortet gerade nicht', forMs: SILENT_MS });
  assert.equal(at(1.3, 0.3, [undefined, 1], { silent: true })!.forMs, UNCONFIRMED_MS);
  assert.equal(at(1.05, 0.05, [1.05, 1], { silent: true }), undefined, 'die Kurse sind da: wer sonst noch schweigt, ist gleich');
});

test('the wait: said at once, told after five minutes and only once, over with its time or with the doubt', () => {
  const T = 1_000_000;
  const [wrong, jumped] = [{ text: 'falsch' }, { text: 'weggesprungen', forMs: SILENT_MS }];
  assert.deepEqual(nextDoubt(undefined, undefined, T), { tell: false });
  const first = nextDoubt(undefined, wrong, T);
  assert.deepEqual(first, { kept: { since: T, text: 'falsch' }, text: 'falsch', tell: false });
  // an app that was closed meanwhile goes on where it was
  const kept = JSON.parse(JSON.stringify(first.kept)) as KeptDoubt;
  assert.equal(nextDoubt(kept, wrong, T + PRICE_TELL_MS - 1).tell, false);
  const told = nextDoubt(kept, wrong, T + PRICE_TELL_MS);
  assert.deepEqual(told, { kept: { since: T, text: 'falsch', told: true }, text: 'falsch', tell: true });
  const later = nextDoubt(told.kept, wrong, T + 90 * 24 * 60 * MINUTE);
  assert.deepEqual([later.text, later.tell], ['falsch', false], 'solange andere widersprechen, wartet er, und sagt es nicht noch einmal');
  // one nobody can confirm is taken once it stood for its time, and that stays so at the next look
  const waits = nextDoubt(undefined, jumped, T).kept;
  assert.equal(nextDoubt(waits, jumped, T + SILENT_MS - 1).text, 'weggesprungen');
  const over = nextDoubt(waits, jumped, T + SILENT_MS);
  assert.deepEqual(over, { kept: { since: T }, tell: false });
  assert.equal(nextDoubt(over.kept, jumped, T + SILENT_MS + MINUTE).text, undefined);
  // … but not one others speak against now
  assert.equal(nextDoubt(over.kept, wrong, T + SILENT_MS + MINUTE).text, 'falsch');
  // gone: nothing is left of it, the next one begins anew
  assert.deepEqual(nextDoubt(told.kept, undefined, T + MINUTE), { tell: false });
});

test('two looks with the same answer save nothing', () => {
  const doubt = { since: 1, text: 'etwa 30 %' };
  assert.equal(sameDoubt(doubt, { since: 1, text: 'etwa 31 %' }), true, 'nur die Zahl im Text ist anders');
  assert.equal(sameDoubt(undefined, undefined), true);
  for (const other of [undefined, { since: 2, text: 'etwa 30 %' }, { since: 1 }, { ...doubt, told: true }]) assert.equal(sameDoubt(doubt, other), false);
});

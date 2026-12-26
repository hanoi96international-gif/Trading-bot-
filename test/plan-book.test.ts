import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BotState, DcaBot } from '../src/bots.ts';
import { bookPlanSale, movePlanBook, planHoldings, saleProblem, saleText } from '../src/plan-book.ts';

const [A, B, C, PAY] = ['0x00000000000000000000000000000000000000Aa', '0x00000000000000000000000000000000000000Bb', '0x00000000000000000000000000000000000000Cc', '0x00000000000000000000000000000000000000Dd'];
const plan = (patch: Partial<DcaBot> = {}): DcaBot => ({ id: 'p', kind: 'dca', enabled: true, mode: 'auto', chainId: '8453', maxTradeUsd: 100, maxDayUsd: 200, slippagePercent: 0.5, createdAt: 0, tokenIn: PAY, tokenOut: A, amount: '50', everyHours: 24, maxPriceUsd: 0, dipBoost: false, ...patch });
const state = (patch: Partial<BotState> = {}): BotState => ({ failures: 0, day: '', dayActions: 0, dayUsd: 0, history: [], ...patch }) as BotState;
const held = (bought: number, spentUsd: number, token?: string) => ({ bought, spent: spentUsd, spentUsd, ...(token ? { token } : {}) });

test('Buch des Sparplans: was er kaufte, zuerst der Korb von jetzt, dann frühere Token', () => {
  const basket = plan({ basket: [{ token: B, weight: 50 }, { token: A, weight: 50 }] });
  const list = planHoldings(basket, { parts: { [A.toLowerCase()]: held(1, 10), [C.toLowerCase()]: held(3, 30, C), [B.toLowerCase()]: held(2, 20) } });
  assert.deepEqual(list.map(({ token, old, bought }) => [token, old, bought]), [[B, false, 2], [A, false, 1], [C, true, 3]]);
  assert.deepEqual(planHoldings(plan(), { bought: 4, spent: 40, spentUsd: 40 }).map(({ token, bought }) => [token, bought]), [[A, 4]]);
  assert.deepEqual(planHoldings(plan(), {}), []);
  // an old basket on Solana kept the mint in small letters only: that is no address, so it is not offered
  assert.deepEqual(planHoldings(plan({ chainId: '792703809' }), { parts: { epjfw: held(1, 1) } }), []);
  assert.equal(planHoldings(plan({ chainId: '792703809' }), { parts: { epjfw: held(1, 1, 'EPjFW') } })[0]!.token, 'EPjFW');
});

test('Buch des Sparplans: ein Teilverkauf nimmt seinen Anteil am Einkauf mit, der Gewinn zählt dagegen', () => {
  const basket = plan({ basket: [{ token: A, weight: 50 }, { token: B, weight: 50 }] });
  const s = state({ spent: 30, spentUsd: 30, parts: { [A.toLowerCase()]: held(1, 10), [B.toLowerCase()]: held(2, 20) } });
  bookPlanSale(basket, s, A, 0.25, 4, false, 7);
  assert.deepEqual(s.parts![A.toLowerCase()], { bought: 0.75, spent: 7.5, spentUsd: 7.5 });
  assert.equal(s.spentUsd, 27.5);
  assert.deepEqual(s.sold, { at: 7, usd: 4, gainUsd: 1.5 });
  // everything: nothing is left, also where the wallet held less than was bought
  bookPlanSale(basket, s, B, 1.5, 12, true, 8);
  assert.equal(s.parts![B.toLowerCase()], undefined);
  assert.equal(s.spentUsd, 7.5);
  assert.deepEqual(s.sold, { at: 8, usd: 16, gainUsd: -1.5 });
  // a price nobody names: sold, but no money is made up
  bookPlanSale(basket, s, A, 0.75, undefined, false, 9);
  assert.equal(s.parts![A.toLowerCase()], undefined);
  assert.equal(s.spentUsd, 0);
  assert.equal(s.sold!.usd, 16);
});

test('Buch des Sparplans: ein einzelner Token, ganz und zum Teil', () => {
  const s = state({ bought: 2, spent: 100, spentUsd: 100 });
  bookPlanSale(plan(), s, A.toLowerCase(), 1, 60, false, 1);
  assert.deepEqual([s.bought, s.spent, s.spentUsd, s.sold], [1, 50, 50, { at: 1, usd: 60, gainUsd: 10 }]);
  bookPlanSale(plan(), s, A, 1, 40, true, 2);
  assert.deepEqual([s.bought, s.spentUsd, s.sold!.gainUsd], [undefined, undefined, 0]);
  // sold what he never bought: nothing happens
  bookPlanSale(plan(), s, B, 5, 40, true, 3);
  assert.equal(s.sold!.usd, 100);
});

test('Buch des Sparplans: ein anderes Ziel zählt nicht, was vorher gekauft wurde', () => {
  const s = state({ bought: 2, spent: 100, spentUsd: 100 });
  movePlanBook(plan({ tokenOut: B }), plan(), s);
  assert.equal(s.bought, undefined);
  assert.deepEqual(planHoldings(plan({ tokenOut: B }), s).map(({ token, old, bought, spentUsd }) => [token, old, bought, spentUsd]), [[A, true, 2, 100]]);
  // and back again: he goes on with what he had
  movePlanBook(plan(), plan({ tokenOut: B }), s);
  assert.deepEqual([s.bought, s.spentUsd, s.parts], [2, 100, undefined]);
  // into a basket: the token's book moves over
  const basket = plan({ basket: [{ token: A, weight: 50 }, { token: B, weight: 50 }] });
  movePlanBook(basket, plan(), s);
  assert.deepEqual([s.bought, s.spentUsd, s.parts![A.toLowerCase()]!.bought], [undefined, 100, 2]);
  // another token to pay with: only the dollars go on
  movePlanBook({ ...basket, tokenIn: C }, basket, s);
  assert.deepEqual([s.spent, s.spentUsd, s.parts![A.toLowerCase()]!.spent, s.parts![A.toLowerCase()]!.spentUsd], [undefined, 100, 0, 100]);
  // another chain: the book starts anew
  movePlanBook(plan({ chainId: '56' }), plan(), s);
  assert.deepEqual([s.parts, s.spentUsd], [undefined, undefined]);
  const same = state({ bought: 1, spent: 5, spentUsd: 5 });
  movePlanBook(plan({ amount: '70' }), plan(), same);
  assert.deepEqual([same.bought, same.spent], [1, 5]);
});

test('Verkauf: Grenzen und Text', () => {
  assert.match(saleProblem(0, 1)!, /zwischen/);
  assert.match(saleProblem(101, 1)!, /zwischen/);
  assert.match(saleProblem(NaN, 1)!, /zwischen/);
  assert.match(saleProblem(50, 0)!, /mindestens/);
  assert.equal(saleProblem(100, 1), undefined);
  const sale = { at: 0, percent: 100, into: PAY, symbol: 'USDC', parts: [
    { token: A, amount: '1', state: 'done' as const, got: 12.5 },
    { token: B, amount: '1', state: 'out' as const, why: 'kein Weg' },
    { token: C, amount: '1', state: 'unknown' as const },
  ] };
  const label = (token: string) => ({ [A!]: 'A', [B!]: 'B', [C!]: 'C' })[token]!;
  assert.equal(saleText(sale, label, String, true), 'Verkauft: A für zusammen 12.5 USDC. Nicht verkauft: B (kein Weg). Das bleibt im Wallet. Unklar: C. Bitte im Verlauf der Wallet nachsehen.');
});

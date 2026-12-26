// Profit and loss of the positions on Solana (src/app/solana-positions.ts): recorded with every reading, kept through a
// restart of the app, rebalances and moves; money put in or taken out is no result.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WSOL_MINT } from '../src/solana/programs.ts';
import type { SolanaSlot } from '../src/app/solana-positions.ts';
import { OTHER_POOL, botOn, fakeOrca, memoryStorage } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
const HOUR = 3_600_000;

type Bot = ReturnType<typeof botOn>;
const nothing = () => undefined;
const amount = (bot: Bot, slot: SolanaSlot) => bot.positions.result(slot)!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
const near = (value: number, wanted: number, share: number, text: string) => assert.ok(Math.abs(value - wanted) <= share, `${text}: ${value} statt ${wanted}`);

/** The fake pool pays no fees out and has the growth of one range only: the values here are without open fees. */
function withoutFees(bot: Bot): Bot {
  const inner = bot.positions as unknown as { readClmm: (...args: unknown[]) => Promise<object> };
  const read = inner.readClmm.bind(bot.positions);
  inner.readClmm = async (...args) => Object.assign(await read(...args), { earnedUsd: 0 });
  return bot;
}

async function added(options: { inRange?: boolean } = {}) {
  const fake = fakeOrca(options);
  const clock = { now: START };
  const storage = memoryStorage();
  const bot = withoutFees(botOn(fake, storage, clock));
  // the price of A in dollars is the pool's
  fake.prices.set(fake.pool.mintA, fake.priceUsd());
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  return { fake, clock, storage, bot, slot };
}

test('Solana: das Ergebnis läuft über Rebalance und Neustart (Update) der App weiter', async () => {
  const { fake, clock, storage, bot, slot } = await added();
  const worth = bot.positions.result(slot)!.value;
  assert.ok(worth > 0);
  assert.equal(amount(bot, slot), 0);
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  assert.equal(fake.state.sent[0], 'decrease');
  assert.equal(slot.job, undefined);
  clock.now += 2 * HOUR;
  await bot.positions.readAll(0);
  const after = bot.positions.result(slot)!;
  assert.equal(after.since, START, 'seit dem ersten Wert, nicht seit dem Rebalance');
  assert.equal(after.asOf, undefined);
  // the swap into the ratio costs 0,3 % of about half the position: a small loss, nothing else
  assert.ok(amount(bot, slot) < 0 && amount(bot, slot) > -0.01 * worth, String(amount(bot, slot)));
  // the app starts again (an update): the result is there at once, before anything is read
  const next = botOn(fake, storage, clock);
  const again = next.positions.list[0]!;
  const kept = next.positions.result(again)!;
  assert.equal(kept.since, START);
  assert.equal(kept.asOf, clock.now);
  near(amount(next, again), amount(bot, slot), 0.01, 'derselbe Stand');
  assert.deepEqual([next.positions.results().positions, next.positions.results().older], [1, 1]);
});

test('Solana: Verringern, Abholen und Erhöhen sind Geld hinein oder heraus, kein Gewinn oder Verlust; Gebühren in SOL zählen', async () => {
  const { fake, clock, bot, slot } = await added({ inRange: true });
  const worth = bot.positions.result(slot)!.value;
  clock.now += HOUR;
  await bot.positions.decrease(slot.id, 4_000, nothing);
  near(bot.positions.result(slot)!.value, worth * 0.6, worth * 0.01, '40 % weniger');
  near(amount(bot, slot), 0, 0.001 * worth, 'nach dem Verringern');
  clock.now += HOUR;
  await bot.positions.collect(slot.id, nothing);
  near(amount(bot, slot), 0, 0.001 * worth, 'nach dem Abholen');
  clock.now += HOUR;
  await bot.positions.increase(slot.id, fake.state.a / 2n, fake.state.b / 2n, nothing);
  await bot.positions.readAll(0);
  assert.ok(bot.positions.result(slot)!.value > worth * 0.7);
  near(amount(bot, slot), 0, 0.001 * worth, 'nach dem Erhöhen');
  // 0,01 SOL of fees at 100 $
  fake.state.fee = 10_000_000n;
  fake.prices.set(WSOL_MINT, 100);
  clock.now += HOUR;
  await bot.positions.collect(slot.id, nothing);
  near(amount(bot, slot), -1, 0.001 * worth, 'Gebühren der Transaktion');
});

test('Solana: ein Umzug in einen anderen Pool führt das Ergebnis fort; aufgelöst zählt es unter den beendeten weiter', async () => {
  const { clock, storage, bot, fake, slot } = await added({ inRange: true });
  const worth = bot.positions.result(slot)!.value;
  bot.positions.update(slot.id, { mode: 'automatisch' });
  const look = await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL });
  clock.now += HOUR;
  await bot.positions.requestMove(slot.id, look, 'Pool-Wechsler');
  await bot.positions.readAll(0);
  assert.equal(slot.pool, OTHER_POOL);
  assert.equal(bot.positions.result(slot)!.since, START);
  assert.ok(Math.abs(amount(bot, slot)) < 0.02 * worth);
  const result = amount(bot, slot);
  clock.now += 60_000;
  await bot.positions.decrease(slot.id, 10_000, nothing);
  assert.equal(bot.positions.list.length, 0);
  const sum = bot.positions.results();
  assert.deepEqual([sum.positions, sum.ended], [0, 1]);
  const [entry] = bot.positions.endedList;
  assert.match(entry!.reason, /aufgelöst/);
  const { samples } = entry!.stats;
  near(samples[samples.length - 1]!.v - samples[0]!.v, result, 0.001 * worth, 'mit dem letzten Wert');
  assert.equal(botOn(fake, storage, clock).positions.endedList.length, 1, 'auch nach einem Neustart');
  bot.positions.removeEnded(entry!.id, entry!.endedAt);
  assert.equal(bot.positions.results().ended, 0);
});

test('Solana: aus der App genommen und wieder hinzugefügt: das Ergebnis geht weiter', async () => {
  const { clock, bot, fake, slot } = await added({ inRange: true });
  clock.now += HOUR;
  await bot.positions.readAll(0);
  bot.positions.remove(slot.id, true);
  assert.equal(bot.positions.endedList.length, 1);
  clock.now += 48 * HOUR;
  const again = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  clock.now += 61_000;
  await bot.positions.readAll(0);
  assert.equal(bot.positions.endedList.length, 0, 'nicht doppelt gezählt');
  assert.equal(bot.positions.result(again)!.since, START);
});

test('Solana: geschlossen oder weggeschickt zählt eine Position nicht mehr als Geld, ihr Ergebnis bleibt', async () => {
  for (const leave of ['geschlossen', 'weggeschickt']) {
    const { fake, clock, bot, slot } = await added({ inRange: true });
    const worth = bot.positions.result(slot)!.value;
    const before = bot.positions.results();
    assert.deepEqual([before.positions, before.value, bot.positions.isGone(slot)], [1, worth, false], leave);
    if (leave === 'geschlossen') fake.positions.clear();
    else fake.sentAway.add(slot.mint);
    clock.now += HOUR;
    await bot.positions.readAll(0);
    assert.equal(bot.positions.isGone(slot), true, leave);
    const after = bot.positions.results();
    assert.deepEqual([after.positions, after.value, after.list.length], [0, 0, 1], leave);
    assert.equal(bot.positions.result(slot)!.value, worth, `${leave}: der letzte bekannte Wert steht auf der Karte`);
  }
});

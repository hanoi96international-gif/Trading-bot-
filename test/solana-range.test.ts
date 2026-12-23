// A range with different room below and above the price ("Manuell", as on the EVM chains), in ticks and in bins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { equalWidth } from '../src/solana/clmm-plan.ts';
import { binsAround, binsForPercent } from '../src/solana/meteora-dlmm.ts';
import { loadSlots, rangeOf, solanaRangeText } from '../src/app/solana-positions.ts';
import { botOn, fakeOrca, memoryStorage } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
async function start(options: { inRange?: boolean } = {}) {
  const fake = fakeOrca(options);
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  return { fake, clock, bot, slot };
}

test('gleich viel Ertrag: die ±Breite, in der dasselbe Geld gleich dicht am Preis liegt', () => {
  assert.equal(equalWidth(5, 5), 5);
  const width = equalWidth(3, 8);
  assert.ok(width > 5 && width < 6, String(width));
  // the money for one unit of liquidity is the same in both
  const cost = (below: number, above: number) => 2 - Math.sqrt(1 - below / 100) - 1 / Math.sqrt(1 + above / 100);
  assert.ok(Math.abs(cost(3, 8) / cost(width, width) - 1) < 0.002);
  assert.ok(Math.abs(equalWidth(8, 3) - width) < 0.3);
  const wide = equalWidth(20, 300);
  assert.ok(wide > 20 && wide < 99, String(wide));
});

test('Meteora: Bins unten und oben, zusammen höchstens 69', () => {
  // the same on both sides as before
  assert.deepEqual(binsAround(5, 5, 20), { down: binsForPercent(5, 20).side, up: 24, capped: false });
  const { down, up, capped } = binsAround(2, 4, 20);
  assert.deepEqual([down, up, capped], [10, 20, false]);
  const cut = binsAround(1, 3, 1);
  assert.equal(cut.down + cut.up + 1, 69);
  assert.ok(cut.capped && Math.abs(cut.up / cut.down - 3) < 0.2);
  const oneSided = binsAround(0.01, 50, 1);
  assert.ok(oneSided.down >= 1 && oneSided.down + oneSided.up === 68);
});

test('Range einer Position: von Hand unten und oben, gleich breit als ±, unmögliche abgelehnt', async () => {
  const { bot, slot } = await start();
  const { positions } = bot;
  positions.update(slot.id, { range: { below: 3, above: 8 } });
  assert.deepEqual(rangeOf(slot), { below: 3, above: 8 });
  assert.equal(solanaRangeText(slot), '−3 % / +8 %');
  assert.ok(slot.rangePercent > 5 && slot.rangePercent < 6, 'für Vergleiche nach Breite');
  // it survives a restart
  assert.deepEqual(rangeOf(loadSlots(JSON.stringify([slot]))[0]!), { below: 3, above: 8 });
  positions.update(slot.id, { autoRange: true });
  positions.update(slot.id, { range: { below: 4, above: 4 } });
  assert.deepEqual([slot.autoRange, slot.rangeBelow, slot.rangePercent, solanaRangeText(slot)], [undefined, undefined, 4, '±4 %']);
  for (const range of [{ below: 0, above: 5 }, { below: 100, above: 5 }, { below: 5, above: Number.NaN }]) assert.throws(() => positions.update(slot.id, { range }), /unten und oben/);
  assert.equal(slot.rangePercent, 4);
});

test('Rebalance mit eigener Range: unten und oben wie eingestellt', async () => {
  const { bot, slot, clock } = await start();
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 2, above: 6 } });
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  assert.equal(slot.job, undefined, slot.lastError);
  const view = await bot.positions.look(slot.id);
  assert.ok(view.inRange);
  assert.ok(Math.abs((1 - view.lower! / view.price) * 100 - 2) < 0.2 && Math.abs((view.upper! / view.price - 1) * 100 - 6) < 0.3, `${view.lower} ${view.price} ${view.upper}`);
});

test('„Nur beobachten“ sagt einmal, dass die Position außerhalb ist, „Aus“ sagt und tut nichts', async () => {
  const { fake, bot, slot, clock } = await start();
  assert.equal(slot.mode, 'beobachten');
  await bot.positions.run();
  assert.equal(bot.notes.length, 0, 'erst nach der Wartezeit');
  clock.now += 31_000;
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  assert.equal(bot.notes.length, 1);
  assert.match(bot.notes[0]!, /GLDx?\/USDC|aus dem Bereich/);
  const off = await start();
  off.bot.positions.update(off.slot.id, { mode: 'aus' });
  for (let i = 0; i < 3; i++) {
    await off.bot.positions.run();
    off.clock.now += 31_000;
  }
  assert.equal(off.bot.notes.length, 0);
  assert.deepEqual([...fake.state.sent, ...off.fake.state.sent], []);
});

test('„Jetzt compounden“ auch in „Nur beobachten“; ohne Erträge mit Grund', async () => {
  const { fake, bot, slot } = await start({ inRange: true });
  const { compoundUsd } = await bot.positions.look(slot.id);
  if (compoundUsd) {
    await bot.positions.compoundNow(slot.id, () => undefined);
    assert.ok(slot.lastCompoundAt && !slot.job, slot.lastError);
    assert.ok(slot.history.some((entry) => /Compound/.test(entry.text)));
    assert.ok(fake.state.sent.every((kind) => kind === 'swap' || kind === 'increase'), 'die Position bleibt offen');
  } else await assert.rejects(bot.positions.compoundNow(slot.id, () => undefined), /nichts zum Einzahlen/);
});

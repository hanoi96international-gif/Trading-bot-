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

test('APR: ohne GeckoTerminal der Umsatz von DexScreener; nennt ihn niemand, steht das da, nach einer Stunde zählt das Verdiente', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  let screener = true;
  const asked: string[] = [];
  const bot = botOn(fake, memoryStorage(), clock, {
    requester: async ({ url }) => {
      asked.push(new URL(url).hostname);
      if (!url.includes('api.dexscreener.com') || !screener) return { status: 429, body: '' };
      return { status: 200, body: JSON.stringify({ pairs: [{ pairAddress: fake.pool.address, priceUsd: '150', volume: { h24: 400_000, h6: 100_000 }, liquidity: { usd: 500_000 } }] }) };
    },
  });
  const { positions } = bot;
  const slot = await positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  await positions.readAll(0);
  const settled = async () => {
    positions.wantRanges(slot.id);
    await new Promise((resolve) => setTimeout(resolve, 260));
  };
  assert.deepEqual([positions.liveApr(slot.id), positions.aprFailed(slot.id)], [undefined, false], 'wird noch gelesen');
  await settled();
  const live = positions.liveApr(slot.id)!;
  assert.ok(live.apr > 0, JSON.stringify(live));
  assert.ok(asked.includes('api.geckoterminal.com') && asked.includes('api.dexscreener.com'));

  // nobody names the trading: said so, not "…" for ever
  const other = botOn(fake, memoryStorage(), clock, { requester: async () => ({ status: 503, body: '' }) });
  screener = false;
  const second = await other.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  await other.positions.readAll(0);
  other.positions.wantRanges(second.id);
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.deepEqual([other.positions.liveApr(second.id), other.positions.aprFailed(second.id)], [undefined, true]);
  // the record of the position: 10 $ earned with 1,000 $ in a day is 365 % a year
  second.stats!.earn = { ...second.stats!.earn!, since: START - 86_400_000, at: START, fees: 10, rewards: 0, valueTime: 1_000 * 86_400_000 };
  assert.ok(Math.abs(other.positions.result(second)!.earnings!.early! - 365) < 1.5);
});

test('APR gleich nach dem Rebalance: eine Zahl aus der Rechnung davor, nie „nicht lesbar“; außerhalb der Range 0', async () => {
  for (const change of [{ autoRange: true }, { range: { below: 5, above: 5 } }]) {
    const fake = fakeOrca();
    const clock = { now: START };
    const bot = botOn(fake, memoryStorage(), clock, {
      requester: async ({ url }) =>
        url.includes('api.dexscreener.com')
          ? { status: 200, body: JSON.stringify({ pairs: [{ pairAddress: fake.pool.address, priceUsd: '150', volume: { h24: 400_000, h6: 100_000 }, liquidity: { usd: 500_000 } }] }) }
          : { status: 429, body: '' },
    });
    const { positions } = bot;
    const slot = await positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
    positions.update(slot.id, { mode: 'automatisch', ...change });
    await positions.readAll(0);
    const asked = async () => {
      positions.wantRanges(slot.id);
      await new Promise((resolve) => setTimeout(resolve, 260));
    };
    await asked();
    assert.equal(positions.view(slot.id)!.inRange, false);
    assert.ok(positions.rangeTable(slot.id), 'gelesen');
    assert.equal(positions.aprFailed(slot.id), false, 'gelesen ist es auch außerhalb der Range');
    await positions.run();
    clock.now += 31_000;
    await positions.run();
    assert.equal(slot.job, undefined, slot.lastError);
    await positions.look(slot.id);
    assert.ok(positions.view(slot.id)!.inRange);
    const first = positions.liveApr(slot.id)!;
    assert.ok(first?.apr > 0, `sofort eine Zahl: ${JSON.stringify(first)}`);
    // and it is reckoned anew for the range of now, long before the ten minutes are over
    clock.now += 121_000;
    await asked();
    const { range, own } = positions.rangeTable(slot.id)!;
    assert.deepEqual([range, own?.apr], [`${positions.view(slot.id)!.position!.tickLower}:${positions.view(slot.id)!.position!.tickUpper}`, positions.liveApr(slot.id)!.apr]);
  }
});

test('Der Kurs springt im Pool: der Wert rechnet sofort mit neuen Kursen, nicht erst nach Minuten', async () => {
  const { fake, bot, slot } = await start({ inRange: true });
  const ages: (number | undefined)[] = [];
  const { info } = fake.wallet.tokens;
  // Jupiter's price of A as kept: 20 % too high; asked for a fresh one, the pool's
  fake.wallet.tokens.info = (async (_mints?: string[], maxAgeMs?: number) => {
    ages.push(maxAgeMs);
    fake.prices.set(fake.pool.mintA, fake.priceUsd() * (maxAgeMs === undefined ? 1.2 : 1));
    return info();
  }) as never;
  const view = await bot.positions.look(slot.id);
  assert.ok(ages.some((age) => age !== undefined && age <= 10_000), JSON.stringify(ages));
  assert.ok(Math.abs(view.tokenA.usdPrice! / fake.priceUsd() - 1) < 1e-9, `${view.tokenA.usdPrice} statt ${fake.priceUsd()}`);
});

// Swaps a Solana position makes on its own: an offer far below what the tokens are worth is never taken, also where
// nobody names a market price (then the pool's own price counts), and the job goes on in the way that keeps the money.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SWAP_MAX_LOSS, SolanaPositionError } from '../src/app/solana-positions.ts';
import { NATIVE_SOL, USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import { botOn, fakeOrca, memoryStorage } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
type Fake = ReturnType<typeof fakeOrca>;

/** The best offer brings this share of the price from now on (for one token, or for all). */
function offers(fake: Fake, share: number, only?: (out: string) => boolean): { share: number } {
  const played = { share };
  const { prepare } = fake.trader;
  fake.trader.prepare = (async (holding: { mint: string }, out: string, amount: bigint) => {
    const plan = await prepare(holding, out, amount);
    if (only && !only(out)) return plan;
    return { ...plan, quotes: plan.quotes.map((quote: { outAmount: bigint }) => ({ outAmount: (quote.outAmount * BigInt(Math.round(played.share * 1000))) / 1000n })) };
  }) as typeof prepare;
  return played;
}

/** Jupiter's price of token A runs away to half as much again as the pool's once the position is out of the pool. */
function marketRunsAway(fake: Fake): void {
  const honest = fake.priceUsd();
  fake.prices.set(fake.pool.mintA, honest);
  const { prepare } = fake.trader;
  fake.trader.prepare = (async (...asked: Parameters<typeof prepare>) => {
    fake.prices.set(fake.pool.mintA, honest * 1.5);
    return prepare(...asked);
  }) as typeof prepare;
}

async function start(options: { inRange?: boolean } = {}) {
  const fake = fakeOrca(options);
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  return { fake, clock, bot, slot };
}

test('Rebalance: ein Angebot weit unter dem Kurs nimmt der Bot nicht; er wartet und macht weiter, sobald es passt', async () => {
  for (const market of [true, false]) {
    const { fake, clock, bot, slot } = await start();
    if (market) fake.prices.set(fake.pool.mintA, fake.priceUsd());
    const offer = offers(fake, 0.6);
    bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
    await bot.positions.run();
    clock.now += 31_000;
    await bot.positions.run();
    assert.deepEqual(fake.state.sent, ['decrease'], 'nichts getauscht');
    assert.equal(slot.job?.step, 'swap');
    assert.match(slot.lastError!, market ? /läge 40 % unter dem Marktkurs und unterblieb\. Die Tokens liegen so lange im Wallet\./ : /läge 40 % unter dem Kurs des Pools und unterblieb/);
    // the offers are fine again
    offer.share = 1;
    clock.now += 60 * 60_000;
    await bot.positions.run();
    assert.equal(slot.job, undefined, slot.lastError);
    assert.ok(fake.state.sent.includes('swap') && fake.state.sent.at(-1) === 'increase', fake.state.sent.join(', '));
  }
});

test('Rebalance: Sind Pool und Markt sich nicht einig, wartet er eine Stunde (einmal gemeldet), dann zählt der Kurs des Pools', async () => {
  const { fake, clock, bot, slot } = await start();
  // no offer can reach it then (a pool that is off before the rebalance begins: solana-price-doubt.test.ts)
  marketRunsAway(fake);
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  await bot.positions.run();
  clock.now += 31_000;
  const begin = clock.now;
  await bot.positions.run();
  assert.deepEqual(fake.state.sent, ['decrease']);
  while (slot.job && clock.now < begin + 6 * 3_600_000) {
    clock.now += 5 * 60_000;
    if (clock.now - begin < 3_600_000) assert.deepEqual(fake.state.sent, ['decrease'], `${(clock.now - begin) / 60_000} min`);
    await bot.positions.run();
  }
  assert.equal(slot.job, undefined, slot.lastError);
  assert.ok(clock.now - begin <= 2 * 3_600_000, `${(clock.now - begin) / 60_000} min`);
  assert.equal(fake.state.sent.at(-1), 'increase');
  const told = bot.notes.filter((text) => /Rebalance wartet: Der Tausch von .* unter dem Marktkurs und unterblieb\. Die Tokens liegen so lange im Wallet\. Der Bot versucht es von selbst weiter/.test(text));
  assert.equal(told.length, 1, bot.notes.join('\n'));
  // an offer that is bad against the pool as well is never taken
  const bad = await start();
  marketRunsAway(bad.fake);
  offers(bad.fake, 0.5);
  bad.bot.positions.update(bad.slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  for (let i = 0; i < 60; i++) {
    await bad.bot.positions.run();
    bad.clock.now += 10 * 60_000;
  }
  assert.deepEqual([bad.fake.state.sent, bad.slot.job?.step], [['decrease'], 'swap']);
});

test('Rebalance: Wer von Hand neu aufstellt, hat den Preis des Pools gewählt: Er zählt sofort; ein schlechtes Angebot geht trotzdem nicht hinaus', async () => {
  for (const [share, goesOn] of [[1, true], [0.9, false]] as const) {
    const { fake, bot, slot } = await start();
    fake.prices.set(fake.pool.mintA, fake.priceUsd() * 1.5);
    offers(fake, share);
    const done = bot.positions.rebalanceNow(slot.id, () => undefined);
    if (goesOn) await done;
    else await assert.rejects(done, /unter dem Marktkurs und unterblieb/);
    assert.deepEqual([slot.job?.step, fake.state.sent.includes('swap')], goesOn ? [undefined, true] : ['swap', false]);
  }
});

test('Die Grenze: 4 % gehen noch, 6 % nicht mehr', async () => {
  assert.equal(SWAP_MAX_LOSS, 0.05);
  for (const [share, swapped] of [[0.965, true], [0.94, false]] as const) {
    const { fake, clock, bot, slot } = await start();
    offers(fake, share);
    bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
    await bot.positions.run();
    clock.now += 31_000;
    await bot.positions.run();
    assert.equal(fake.state.sent.includes('swap'), swapped, String(share));
  }
});

test('Anlegen von Hand: kein guter Preis, keine Position, das Geld bleibt im Wallet', async () => {
  const fake = fakeOrca();
  fake.state.b = 500_000_000n;
  offers(fake, 0.5);
  const { positions } = botOn(fake, memoryStorage(), { now: START });
  await assert.rejects(positions.create({ dex: 'orca', pool: fake.pool.address, amountA: 0n, amountB: 500_000_000n, rangePercent: 5, mode: 'beobachten' }, () => undefined), (error) => error instanceof SolanaPositionError && /unterblieb/.test(error.message));
  assert.deepEqual([fake.state.sent, fake.state.b], [[], 500_000_000n]);
  // the pool is off the market: the form warns of that, and by hand its own price counts
  const off = fakeOrca();
  off.state.b = 500_000_000n;
  off.prices.set(off.pool.mintA, off.priceUsd() * 0.7);
  await botOn(off, memoryStorage(), { now: START }).positions.create({ dex: 'orca', pool: off.pool.address, amountA: 0n, amountB: 500_000_000n, rangePercent: 5, mode: 'beobachten' }, () => undefined);
  assert.deepEqual([off.state.sent[0], off.state.sent.at(-1)], ['swap', 'increase']);
});

test('Erhöhen: Ohne guten Preis kommt hinein, was ohne Tausch passt; der Rest bleibt im Wallet', async () => {
  const { fake, bot, slot } = await start({ inRange: true });
  fake.state.a = 100_000_000n;
  fake.state.b = 5_000_000n;
  offers(fake, 0.5);
  await bot.positions.increase(slot.id, 100_000_000n, 5_000_000n, () => undefined);
  assert.deepEqual(fake.state.sent, ['increase']);
  assert.equal(slot.job, undefined, slot.lastError);
  assert.ok(slot.history.some((entry) => /unterblieb\. Eingezahlt wird, was ohne ihn passt; der Rest bleibt im Wallet\./.test(entry.text)));
  assert.ok(fake.state.a > 0n, 'der Rest');
});

test('Auflösen in einen Token: auch ohne Marktkurs kein Tausch weit unter dem Kurs des Pools', async () => {
  for (const [share, sent] of [[1, ['decrease', 'close', 'swap']], [0.5, ['decrease', 'close']]] as const) {
    const { fake, bot, slot } = await start();
    offers(fake, share);
    assert.ok(!fake.prices.has(fake.pool.mintA), 'kein Marktkurs');
    await bot.positions.exit(slot.id, () => undefined, USDC_MINT);
    assert.deepEqual(fake.state.sent, sent);
    assert.equal(bot.positions.list.length, 0, 'die Position ist in jedem Fall aufgelöst');
    if (share < 1) assert.ok(bot.logs.some((text) => /50 % unter dem Kurs des Pools und unterblieb/.test(text)), bot.logs.join('\n'));
  }
});

test('Wenig SOL: Auch das SOL für die Gebühren kauft der Bot nicht um jeden Preis', async () => {
  const { fake, clock, bot, slot } = await start();
  fake.prices.set(WSOL_MINT, 100);
  fake.prices.set(fake.pool.mintA, fake.priceUsd());
  fake.state.sol = 3_600_000n;
  offers(fake, 0.5, (out) => out === NATIVE_SOL);
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  assert.ok(!fake.state.sent.includes('sol'), fake.state.sent.join(', '));
  assert.ok(slot.job && slot.solShortSince, 'wartet auf SOL');
});

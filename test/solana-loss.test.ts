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
  // (the bot asks for an offer before it begins as well)
  const honest = fake.priceUsd();
  fake.prices.set(fake.pool.mintA, honest);
  const { prepare } = fake.trader;
  fake.trader.prepare = (async (...asked: Parameters<typeof prepare>) => {
    if (fake.state.sent.length) fake.prices.set(fake.pool.mintA, honest * 1.5);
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

/** Runs the bot until the position was out of its range for long enough. */
async function rebalance({ clock, bot, slot }: Pick<Awaited<ReturnType<typeof start>>, 'clock' | 'bot' | 'slot'>): Promise<void> {
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
}

test('Rebalance: Kostet der Tausch zu viel, bleibt die Position liegen; alle 30 Sekunden sieht der Bot nach, und sobald er günstig ist, stellt er sie auf', async () => {
  for (const market of [true, false]) {
    const world = await start();
    const { fake, clock, bot, slot } = world;
    if (market) fake.prices.set(fake.pool.mintA, fake.priceUsd());
    const offer = offers(fake, 0.99);
    await rebalance(world);
    assert.deepEqual([fake.state.sent, slot.job, bot.positions.holdOf(slot.id)], [[], undefined, 'swap'], 'nichts gesendet, das Geld bleibt im Pool');
    assert.match(slot.swapDoubt!.text!, /^Der Tausch würde gerade 1,\d % kosten \(Price Impact und Gebühr\), höchstens 0,\d\d % sind erlaubt$/);
    assert.equal(bot.positions.nextLook(), 30);
    // said at once in the log, and as a message when it goes on
    assert.equal(bot.notes.length, 0);
    for (let i = 0; i < 20; i++) {
      clock.now += 30_000;
      await bot.positions.run();
    }
    assert.deepEqual([fake.state.sent, bot.notes.filter((text) => /Die Position bleibt so lange, wie sie ist\. Er sieht alle 30 Sekunden nach/.test(text)).length], [[], 1]);
    offer.share = 1;
    clock.now += 30_000;
    await bot.positions.run();
    assert.deepEqual([slot.job, slot.swapDoubt, slot.lastError], [undefined, undefined, undefined]);
    assert.ok(fake.state.sent.includes('swap') && fake.state.sent.at(-1) === 'increase', fake.state.sent.join(', '));
  }
});

test('Rebalance: Wird der Tausch erst nach dem Abziehen teuer, tauscht er nicht; er plant alle 30 Sekunden die Range neu und macht weiter, sobald es geht', async () => {
  const world = await start();
  const { fake, clock, bot, slot } = world;
  const offer = offers(fake, 1);
  let later = 0.98;
  Object.defineProperty(offer, 'share', { get: () => (fake.state.sent.length ? later : 1) });
  await rebalance(world);
  for (let i = 0; i < 12; i++) {
    assert.deepEqual([fake.state.sent, slot.job?.step, slot.job?.tickLower], [['decrease'], 'swap', undefined], `nach ${i} Blicken: nichts getauscht, die Range wird neu gerechnet`);
    assert.equal(slot.retryAt, clock.now + 30_000);
    assert.match(slot.lastError!, /^Der Tausch würde gerade 2,\d % kosten/);
    clock.now += 30_000;
    await bot.positions.run();
  }
  assert.equal(bot.notes.filter((text) => /Rebalance wartet: Der Tausch würde .* Die Tokens liegen so lange im Wallet\./.test(text)).length, 1, bot.notes.join('\n'));
  // "go on now" looks sooner, and takes no bad offer either
  bot.positions.resume(slot.id);
  await bot.positions.run();
  assert.deepEqual(fake.state.sent, ['decrease']);
  later = 1;
  clock.now += 31_000;
  await bot.positions.run();
  assert.equal(slot.job, undefined, slot.lastError);
  assert.ok(fake.state.sent.includes('swap') && fake.state.sent.at(-1) === 'increase', fake.state.sent.join(', '));
});

test('Rebalance: Bietet niemand den Tausch an, bleibt das Geld im Pool', async () => {
  const world = await start();
  const { prepare } = world.fake.trader;
  world.fake.trader.prepare = (async () => {
    throw new Error('Kein Angebot.');
  }) as typeof prepare;
  await rebalance(world);
  assert.deepEqual([world.fake.state.sent, world.slot.swapDoubt?.text], [[], 'Für den Tausch ins neue Verhältnis gibt es gerade kein Angebot (Kein Angebot)']);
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
  assert.deepEqual([bad.fake.state.sent, bad.slot.job], [[], undefined]);
});

test('Rebalance: Wer von Hand neu aufstellt, hat den Preis des Pools gewählt: Er zählt sofort; ein schlechtes Angebot geht trotzdem nicht hinaus', async () => {
  for (const [share, goesOn] of [[1, true], [0.9, false]] as const) {
    const { fake, bot, slot } = await start();
    fake.prices.set(fake.pool.mintA, fake.priceUsd() * 1.5);
    offers(fake, share);
    const done = bot.positions.rebalanceNow(slot.id, () => undefined);
    if (goesOn) await done;
    else await assert.rejects(done, /Nicht neu aufgestellt: Der Tausch würde gerade 10,\d % kosten .* Die Position bleibt, wie sie ist\./);
    assert.deepEqual([slot.job, fake.state.sent.length > 0, fake.state.sent.includes('swap')], [undefined, goesOn, goesOn]);
  }
});

test('Die Grenze: die Gebühr des Pools und 0,5 %, mehr nicht', async () => {
  assert.equal(SWAP_MAX_LOSS, 0.05);
  for (const [share, swapped] of [[1, true], [0.996, false]] as const) {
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

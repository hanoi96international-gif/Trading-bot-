// The Solana bot and a price of its pool that others do not confirm (src/app/solana-positions.ts with src/price-trust.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MarketPrice } from '../src/market-price.ts';
import { PRICE_WAIT_MS } from '../src/price-trust.ts';
import { USDC_MINT } from '../src/solana/programs.ts';
import { parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { SolanaPositionError } from '../src/app/solana-positions.ts';
import { OTHER_POOL, assertSent, botOn, fakeOrca, memoryStorage, orcaPosition } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
const MINUTE = 60_000;

/** The bot with a position out of its range below, while the others name `usd` for token A (unset: nobody else does). */
function bench(options: { inRange?: boolean } = {}) {
  const fake = fakeOrca(options);
  const [storage, clock, asked] = [memoryStorage(), { now: START }, [] as unknown[][]];
  const world: { usd?: number; silent?: boolean } = {};
  const market: MarketPrice = async (mint, _age, doubted) => {
    asked.push([mint, doubted]);
    if (world.silent) throw new Error('api.dexscreener.com antwortet mit HTTP 429');
    return world.usd === undefined ? undefined : { usd: world.usd, liquidityUsd: 100_000 };
  };
  const bot = botOn(fake, storage, clock, { market });
  return { fake, storage, clock, asked, world, bot, again: () => botOn(fake, storage, clock, { market }) };
}

/** Its position, managed by the bot, out of range for longer than the wait. */
async function outOfRange({ fake, clock, bot }: ReturnType<typeof bench>, below: number) {
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  fake.moveTo(fake.position.tickLower - below);
  await bot.positions.run();
  assert.equal(slot.job, undefined);
  clock.now += slot.waitSeconds * 1000 + 1_000;
  return slot;
}

test('Solana: out of its range at a price others do not name, the bot leaves the position as it is, and says so once', async () => {
  const all = bench();
  const { fake, clock, asked, world, bot, again } = all;
  world.usd = fake.priceUsd();
  // about 26 % below the range, while the others still say what it cost before
  const slot = await outOfRange(all, 3_000);
  await bot.positions.run();
  assert.deepEqual([slot.job, fake.state.sent, bot.positions.holdOf(slot.id)], [undefined, [], 'price']);
  assert.deepEqual(asked, [[fake.pool.mintA, fake.pool.address]], 'der Pool selbst zählt nicht mit, und USDC kostet einen Dollar');
  assert.match(bot.logs.at(-1)!, /: Der Preis im Pool liegt etwa 25 % unter dem Marktpreis\. Eine neue Position dort verlöre die Differenz an andere: Der Bot wartet, bis der Preis passt\. Soll er es trotzdem tun, tippe an der Position auf „Neu aufstellen“\.$/);
  assert.equal(bot.positions.nextLook(), undefined, 'kein Blick alle paar Sekunden');
  // the next look says the same: nothing new in the log. After five minutes the user hears of it, once, also over a restart
  const lines = bot.logs.length;
  clock.now += MINUTE;
  await bot.positions.run();
  assert.deepEqual([bot.logs.length, bot.notes.length], [lines, 0]);
  const later = again();
  clock.now += 4 * MINUTE;
  await later.positions.run();
  assert.match(later.notes[0]!, /^⏸ .*\/USDC .*Der Preis im Pool liegt etwa 25 % unter dem Marktpreis\. Eine neue Position dort /);
  clock.now += 24 * 60 * MINUTE;
  await later.positions.run();
  assert.deepEqual([later.notes.length, later.positions.list[0]!.job], [1, undefined]);
  // the others name it now, too: on with it, and nothing of the doubt stays
  world.usd = fake.priceUsd() * 1.01;
  await later.positions.run();
  assertSent(fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  assert.deepEqual([later.positions.list[0]!.doubt, later.positions.holdOf(slot.id)], [undefined, undefined]);
});

test('Solana: just out of the range only a contradiction counts; back in it, or left to itself, the bot forgets what it waited for', async () => {
  for (const [says, goesOn] of [[1.01, true], [undefined, true], ['nothing', true], [1.06, false]] as const) {
    const near = bench();
    const slot = await outOfRange(near, 150);
    if (says === 'nothing') near.world.silent = true;
    else if (says) near.world.usd = near.fake.priceUsd() * says;
    await near.bot.positions.run();
    assert.deepEqual([near.asked.length > 0, near.fake.state.sent[0], slot.doubt?.text], [true, ...(goesOn ? ['decrease', undefined] : [undefined, 'Der Preis im Pool liegt etwa 5,7 % unter dem Marktpreis'])], `${says}`);
  }
  const far = bench();
  far.world.usd = far.fake.priceUsd();
  const held = await outOfRange(far, 3_000);
  await far.bot.positions.run();
  assert.ok(held.doubt?.text);
  far.fake.moveTo(far.fake.position.tickLower + 10);
  await far.bot.positions.run();
  assert.deepEqual([held.doubt, held.outSince, far.bot.positions.holdOf(held.id)], [undefined, undefined, undefined]);
  far.fake.moveTo(far.fake.position.tickLower - 3_000);
  await far.bot.positions.run();
  far.clock.now += held.waitSeconds * 1000 + 1_000;
  await far.bot.positions.run();
  assert.equal(far.bot.positions.holdOf(held.id), 'price');
  far.bot.positions.update(held.id, { mode: 'beobachten' });
  assert.equal(far.bot.positions.holdOf(held.id), undefined);
});

test('Solana: the pool is the only market of a token: a price that jumped is taken after an hour; a silent service is waited for', async () => {
  const all = bench();
  const { fake, clock, bot, again } = all;
  // Jupiter knows a price, but it may come from this very pool: no witness for it
  const slot = await outOfRange(all, 3_000);
  fake.prices.set(fake.pool.mintA, fake.priceUsd());
  await bot.positions.run();
  assert.match(slot.doubt!.text!, /^Der Preis im Pool ist um etwa 35 % weggesprungen, und sonst nennt niemand einen Kurs von \S+$/);
  clock.now += 59 * MINUTE;
  const later = again();
  await later.positions.run();
  assert.deepEqual(fake.state.sent, []);
  clock.now += MINUTE;
  await later.positions.run();
  assertSent(fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);

  // … but where it names another one, the pool's is wrong
  const other = bench();
  const stays = await outOfRange(other, 3_000);
  other.fake.prices.set(other.fake.pool.mintA, other.fake.priceUsd() * 1.3);
  await other.bot.positions.run();
  assert.match(stays.doubt!.text!, /^Der Preis im Pool liegt etwa 23 % unter dem Marktpreis$/);

  // a jump of 11 % is taken where nobody else names a price; if whoever may know it is silent, after ten minutes
  const alone = bench();
  await outOfRange(alone, 1_000);
  await alone.bot.positions.run();
  assert.equal(alone.fake.state.sent[0], 'decrease');
  const silent = bench();
  silent.world.silent = true;
  const waits = await outOfRange(silent, 1_000);
  await silent.bot.positions.run();
  assert.match(waits.doubt!.text!, /, und wer den Kurs von \S+ kennt, antwortet gerade nicht$/);
  silent.clock.now += 9 * MINUTE;
  await silent.bot.positions.run();
  assert.deepEqual(silent.fake.state.sent, []);
  silent.clock.now += MINUTE;
  await silent.bot.positions.run();
  assert.equal(silent.fake.state.sent[0], 'decrease');
});

test('Solana: „Neu aufstellen“ by hand takes the price as it is, and before that the app says how far it is off', async () => {
  const all = bench();
  const { fake, world, bot } = all;
  world.usd = fake.priceUsd();
  const slot = await outOfRange(all, 3_000);
  await bot.positions.run();
  assert.ok(slot.doubt?.text);
  assert.ok(Math.abs((await bot.positions.offMarket(slot.id))! + 0.2480) < 0.001);
  await bot.positions.rebalanceNow(slot.id, () => undefined);
  assertSent(fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  assert.deepEqual([slot.job, slot.doubt], [undefined, undefined]);
  const after = parseOrcaPosition(orcaPosition.address, fake.positionData);
  const tick = fake.position.tickLower - 3_000;
  assert.ok(after.tickLower < tick && tick < after.tickUpper);
  // close to the market's, or nobody else names one: nothing to say
  world.usd = fake.priceUsd() * 1.015;
  assert.equal(await bot.positions.offMarket(slot.id), undefined);
  world.usd = undefined;
  assert.equal(await bot.positions.offMarket(slot.id), undefined);
});

test('Solana: the price jumps in the middle of a rebalance: the tokens wait in the wallet, over a restart too, until it fits or the user goes on', async () => {
  const play = async () => {
    const all = bench();
    const { fake, clock, world, bot } = all;
    const slot = await outOfRange(all, 150);
    const honest = fake.position.tickLower - 150;
    world.usd = fake.priceUsd();
    const effects = fake.effects;
    fake.effects = (instructions) => {
      effects(instructions);
      // somebody pushes it as soon as the position is out of the pool
      if (fake.state.sent.at(-1) === 'decrease') fake.moveTo(honest + 7_000);
    };
    await bot.positions.run();
    assert.deepEqual(fake.state.sent, ['decrease']);
    assert.deepEqual([slot.job!.step, slot.retryAt, slot.lastError], ['swap', clock.now + PRICE_WAIT_MS, 'Der Preis im Pool liegt etwa 101 % über dem Marktpreis. Eine neue Position dort verlöre die Differenz an andere.']);
    assert.equal(
      slot.history[0]!.text,
      'Rebalance wartet: Der Preis im Pool liegt etwa 101 % über dem Marktpreis. Eine neue Position dort verlöre die Differenz an andere. Die Tokens liegen so lange im Wallet. Der Bot sieht alle 2 Minuten nach. „Jetzt weiter“ an der Position nimmt den Preis, wie er ist.',
    );
    assert.equal(slot.failures ?? 0, 0, 'kein Fehlschlag');
    return { ...all, slot, honest };
  };
  // it fits again: the rebalance goes on where it was
  const first = await play();
  const later = first.again();
  first.clock.now += 6 * MINUTE;
  await later.positions.run();
  assert.equal(later.notes.length, 1, 'nach fünf Minuten eine Meldung, über den Neustart hinweg gezählt');
  first.fake.moveTo(first.honest + 20);
  first.clock.now += PRICE_WAIT_MS;
  await later.positions.run();
  assertSent(first.fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  const [done] = later.positions.list;
  assert.deepEqual([done!.job, done!.lastError, done!.retryAt], [undefined, undefined, undefined]);

  // by hand: a tap on „Neu aufstellen“ says why it waits, „Jetzt weiter“ takes the price as it is
  const second = await play();
  await assert.rejects(second.bot.positions.rebalanceNow(second.slot.id, () => undefined), (error: Error) => error instanceof SolanaPositionError && error.message === second.slot.history[0]!.text);
  // (also where Jupiter's price contradicts it: then the offer is held against the pool's own price)
  second.fake.prices.set(second.fake.pool.mintA, second.fake.priceUsd() * 1.5);
  second.bot.positions.resume(second.slot.id);
  await second.bot.positions.run();
  assertSent(second.fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  const after = parseOrcaPosition(orcaPosition.address, second.fake.positionData);
  assert.ok(after.tickLower < second.honest + 7_000 && second.honest + 7_000 < after.tickUpper);
});

test('Solana: what the own swap of a rebalance does to the price of a thin pool is nothing to wait out', async () => {
  // it leaves the pool 3.4 % lower, while others still name the price from before
  const play = async (paid: bigint) => {
    const all = bench();
    const { fake, world, bot } = all;
    const slot = await outOfRange(all, 150);
    world.usd = fake.priceUsd();
    const { swap } = fake.trader;
    fake.trader.swap = (async (plan: Parameters<typeof swap>[0], status: unknown, onSigned: Parameters<typeof swap>[2]) => {
      const done = await swap(plan, status, (sent) => onSigned?.({ ...sent, received: (sent.received * paid) / 1_000n }));
      if (plan.sellA) fake.state.b -= done.received - (done.received * paid) / 1_000n;
      fake.moveTo(fake.position.tickLower - 150 - 350);
      return done;
    }) as typeof swap;
    await bot.positions.run();
    return { slot, sent: fake.state.sent };
  };
  // 2 % less than the pool's price on average: its own doing
  const thin = await play(980n);
  assertSent(thin.sent, ['decrease', 'swap', 'reset', 'increase']);
  assert.equal(thin.slot.job, undefined);
  // it got a good price: then somebody else pushed the pool
  const pushed = await play(1_000n);
  assert.deepEqual(pushed.sent, ['decrease', 'swap']);
  assert.match(pushed.slot.job!.doubt!.text!, /^Der Preis im Pool liegt etwa 3,4 % unter dem Marktpreis$/);
});

test('Solana: a move and a new position wait too when the price of their pool jumps meanwhile', async () => {
  const move = bench({ inRange: true });
  const { fake, world, bot } = move;
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  await bot.positions.run();
  world.usd = fake.priceUsd();
  const look = await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL });
  assert.ok(Math.abs(look.move.price! / fake.priceUsd() - 1) < 1e-9 && look.back.price !== undefined);
  assert.equal(await bot.positions.priceDoubt('orca', OTHER_POOL, look.feePips), undefined);
  const middle = Math.floor((fake.position.tickLower + fake.position.tickUpper) / 2);
  fake.moveTo(middle + 1_000);
  await bot.positions.requestMove(slot.id, look, 'Pool-Wechsler');
  assert.deepEqual([fake.state.sent, slot.job?.kind, slot.job?.move?.pool], [['decrease', 'close'], 'create', OTHER_POOL]);
  assert.match(slot.history[0]!.text, /^Umzug wartet: Der Preis im Pool liegt etwa 11 % über dem Marktpreis\. .* Die Tokens liegen so lange im Wallet\. /);
  fake.moveTo(middle);
  move.clock.now += PRICE_WAIT_MS;
  await bot.positions.run();
  assert.deepEqual([slot.job, slot.pool, slot.lastError], [undefined, OTHER_POOL, undefined]);

  const open = (which: typeof made) => which.bot.positions.create({ dex: 'orca', pool: which.fake.pool.address, amountA: 0n, amountB: 1_000_000_000n, rangePercent: 5, mode: 'beobachten' }, () => undefined);
  const made = bench({ inRange: true });
  made.fake.state.b = 1_000_000_000n;
  made.world.usd = made.fake.priceUsd();
  const swap = made.fake.trader.swap;
  made.fake.trader.swap = (async (...args: Parameters<typeof swap>) => {
    const done = await swap(...args);
    made.fake.moveTo(middle + 1_000);
    return done;
  }) as typeof swap;
  await assert.rejects(open(made), /^Error: Anlegen wartet: Der Preis im Pool liegt etwa 11 % über dem Marktpreis\. .* Die Tokens liegen so lange im Wallet\. Der Bot sieht alle 2 Minuten nach\. /);
  const [opening] = made.bot.positions.list;
  assert.deepEqual([made.fake.state.sent, opening!.job?.kind], [['swap'], 'create']);

  // it jumps before anything went out: said in the form, and nothing stays that would open a position later by itself
  const early = bench({ inRange: true });
  early.fake.state.b = 1_000_000_000n;
  early.world.usd = early.fake.priceUsd();
  const accounts = early.fake.wallet.rpc.accounts;
  let reads = 0;
  early.fake.wallet.rpc.accounts = async (addresses: string[]) => {
    const found = await accounts(addresses);
    if (addresses.includes(early.fake.pool.address) && ++reads === 1) early.fake.moveTo(middle + 1_000);
    return found;
  };
  await assert.rejects(open(early), /^Error: Der Preis im Pool liegt etwa 11 % über dem Marktpreis\. Eine neue Position dort verlöre die Differenz an andere\.$/);
  assert.deepEqual([early.fake.state.sent, early.bot.positions.list], [[], []]);
});

test('Solana: what speaks against the price of a pool before money goes in', async () => {
  const { fake, world, bot, clock, storage } = bench();
  const doubt = () => bot.positions.priceDoubt('orca', fake.pool.address, 400);
  world.usd = fake.priceUsd();
  assert.equal(await doubt(), undefined);
  world.usd = fake.priceUsd() / 1.2;
  assert.match((await doubt())!.text, /^Der Preis im Pool liegt etwa 20 % über dem Marktpreis$/);
  // nobody names one, not even the pool by Jupiter; only Jupiter does, and it may have it from here; nobody answers
  world.usd = undefined;
  assert.match((await doubt())!.text, /^Den Marktkurs von \S+ kennt die App gerade nicht: /);
  fake.prices.set(fake.pool.mintA, fake.priceUsd());
  const alone = (await doubt())!;
  assert.deepEqual([alone.alone, alone.text.startsWith('Außer diesem Pool nennt niemand einen brauchbaren Kurs von ')], [true, true]);
  world.silent = true;
  const mute = (await doubt())!;
  assert.deepEqual([mute.alone, /^Den Marktkurs von \S+ kennt die App gerade nicht: /.test(mute.text)], [undefined, true]);
  // … but Jupiter contradicts: that is enough
  fake.prices.set(fake.pool.mintA, fake.priceUsd() * 2);
  assert.match((await doubt())!.text, /^Der Preis im Pool liegt etwa 50 % unter dem Marktpreis$/);
  // an app without DexScreener's prices (an old version of the shell): Jupiter's word is all there is
  const plain = botOn(fake, storage, clock);
  assert.match((await plain.positions.priceDoubt('orca', fake.pool.address, 400))!.text, /etwa 50 % unter dem Marktpreis$/);
  assert.equal(USDC_MINT, fake.pool.mintB);
});

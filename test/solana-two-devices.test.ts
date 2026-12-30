// The Solana wallet in the app on two devices, or used in Phantom: what the app shows of its positions is compared with
// the chain (SolanaPositions.compare), as Engine.compare does for the other chains (test/two-devices.test.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOLANA_POSITIONS_KEY } from '../src/app/solana-positions.ts';
import { useDelay } from '../src/timers.ts';
import { botOn, fakeOrca, memoryStorage } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
const [SECOND, MINUTE, HOUR] = [1000, 60_000, 3_600_000];

/** The app with the pool's position in it, read an hour ago. */
async function phone() {
  const fake = fakeOrca({ inRange: true });
  fake.prices.set(fake.pool.mintA, fake.priceUsd());
  const [storage, clock] = [memoryStorage(), { now: START }];
  const followed: [string, string][] = [];
  const open = () => botOn(fake, storage, clock, { succeeded: (before, now) => void followed.push([before, now.id]) });
  const bot = open();
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  await bot.positions.compare(true);
  clock.now += HOUR;
  await bot.positions.readAll(0);
  return { fake, storage, clock, followed, open, bot, slot };
}
const mints = (bot: ReturnType<typeof botOn>) => bot.positions.list.map((slot) => slot.mint);

test('Solana: auf dem anderen Gerät neu aufgestellt: Die alte Position geht, die neue kommt und führt sie fort', async () => {
  const { fake, clock, open, followed, bot, slot } = await phone();
  bot.positions.update(slot.id, { waitSeconds: 900, range: { below: 3, above: 4 } });
  const since = bot.positions.result(slot)!.since;
  const next = fake.openedElsewhere();
  clock.now += 10 * MINUTE;
  // the app was closed: iOS starts it anew
  const again = open();
  const done = await again.positions.compare();
  assert.deepEqual([done.added.length, done.failed, done.problems], [1, false, []]);
  assert.deepEqual(mints(again), [next], 'nur die neue, sofort');
  const [now] = again.positions.list;
  assert.equal(now!.mode, 'beobachten');
  assert.deepEqual([now!.waitSeconds, now!.rangeBelow, now!.rangeAbove], [900, 3, 4], 'was eingestellt war, gilt weiter');
  assert.equal(again.positions.result(now!)!.since, since, 'das Ergebnis läuft weiter');
  assert.deepEqual(followed, [[slot.id, now!.id]], 'Schutz und Pool-Wechsler folgen');
  assert.ok(now!.history.some((entry) => /In die App übernommen/.test(entry.text)) && now!.history.length > 2, 'auch der Verlauf');
  assert.equal(again.positions.endedList.length, 0);
  assert.equal(again.positions.comparedAt, clock.now);
  assert.deepEqual([again.positions.compareOpen, again.positions.compareSearching], [false, false]);
});

test('Solana: geschlossen: nach dem zweiten Blick heraus, auch wenn die App dazwischen neu startet; gesucht wird nur nach Neuem', async () => {
  const { fake, storage, clock, open } = await phone();
  fake.positions.clear();
  fake.nfts.clear();
  fake.state.signatures.unshift('tx-2');
  clock.now += 10 * MINUTE;
  const first = open();
  assert.deepEqual((await first.positions.compare()).gone, []);
  assert.equal(first.positions.list.length, 1, 'ein Knoten kann sich irren');
  assert.equal(first.positions.isGone(first.positions.list[0]!), true, 'als Geld zählt sie nicht mehr');
  clock.now += 10 * SECOND;
  await first.positions.readAll(0); // a page was opened
  assert.equal(first.positions.list.length, 1, 'zwei Blicke kurz nacheinander: es kann noch derselbe Knoten hinterher sein');
  clock.now += 20 * SECOND;
  const second = open();
  const { gone } = await second.positions.compare();
  assert.equal(gone.length, 1);
  assert.deepEqual([mints(second), second.positions.endedList.length], [[], 1]);
  assert.match(second.positions.endedList[0]!.reason, /gibt es nicht mehr \(auf einem anderen Gerät oder bei Orca geschlossen\)/);
  assert.match(second.notes.join('\n'), /^🗑️ Die Position .* Ich habe sie aus der App genommen\./);
  assert.equal(storage.map.get(SOLANA_POSITIONS_KEY), '[]');
  // once more after a minute, then only if the wallet did something
  clock.now += 2 * MINUTE;
  await second.positions.compare();
  const searches = fake.state.searches;
  for (let i = 0; i < 4; i++) {
    clock.now += MINUTE;
    await second.positions.compare();
  }
  assert.equal(fake.state.searches, searches);
  fake.state.signatures.unshift('tx-3');
  await second.positions.compare();
  assert.equal(fake.state.searches, searches + 1);
});

test('Solana: weggeschickt sagt sie es so; leer bleibt sie (ihre Miete holt nur das Schließen zurück); wieder da bleibt sie', async () => {
  const sent = await phone();
  sent.fake.sentAway.add(sent.slot.mint);
  for (let i = 0; i < 2; i++) {
    sent.clock.now += MINUTE;
    await sent.bot.positions.compare();
  }
  assert.match(sent.bot.positions.endedList[0]!.reason, /liegt nicht mehr in deiner Wallet \(an eine andere Adresse geschickt\)/);

  const back = await phone();
  back.fake.sentAway.add(back.slot.mint);
  back.clock.now += MINUTE;
  await back.bot.positions.compare();
  assert.ok(back.slot.goneAt);
  back.fake.sentAway.clear();
  back.clock.now += MINUTE;
  await back.bot.positions.compare();
  assert.equal(back.slot.goneAt, undefined);
  assert.equal(back.bot.positions.list.length, 1);

  const empty = await phone();
  for (const data of empty.fake.positions.values()) data.fill(0, 72, 88);
  for (let i = 0; i < 3; i++) {
    empty.clock.now += MINUTE;
    await empty.bot.positions.compare();
  }
  assert.equal(empty.bot.positions.list.length, 1);
});

test('Solana: Schweigen die Knoten, bleibt alles stehen, die App sagt es und fragt immer seltener', async () => {
  const { fake, clock, open } = await phone();
  const next = fake.openedElsewhere();
  fake.state.silent = true;
  const bot = open();
  const done = await bot.positions.compare();
  assert.deepEqual([done.failed, done.added, bot.positions.compareOpen], [true, [], true]);
  // by hand it is tried all the same, and says so
  assert.equal((await bot.positions.compare(true)).failed, true);
  // the wallet's transactions come, its token accounts do not: said as well
  fake.state.silent = 'accounts';
  clock.now += 2 * MINUTE;
  assert.deepEqual([(await bot.positions.compare()).failed, bot.positions.compareOpen], [true, true]);
  fake.state.silent = false;
  clock.now += 5 * MINUTE;
  assert.equal((await bot.positions.compare()).added.length, 1);
  assert.deepEqual([mints(bot), bot.positions.compareOpen], [[next], false]);
});

test('Solana: Arbeitet der Bot gerade an einer Position, nimmt die Suche nichts herein', async () => {
  useDelay(async () => undefined);
  try {
    const { fake, clock, bot, slot } = await phone();
    fake.state.crashAfter = 'decrease';
    bot.positions.update(slot.id, { mode: 'automatisch' });
    void bot.positions.rebalanceNow(slot.id, () => undefined).catch(() => undefined);
    for (let i = 0; i < 50 && !slot.job; i++) await new Promise(setImmediate);
    assert.ok(slot.job, 'ein Rebalance läuft');
    fake.state.signatures.unshift('tx-9');
    clock.now += MINUTE;
    const before = fake.state.searches;
    assert.deepEqual((await bot.positions.compare()).added, []);
    assert.equal(fake.state.searches, before);
    assert.match((await bot.positions.compare(true)).problems[0]!, /arbeitet gerade an einer Solana-Position/);
  } finally {
    useDelay(undefined);
  }
});

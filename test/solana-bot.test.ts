// The Solana bot's settings (src/app/solana-positions.ts): waiting time, daily limit, "Compound automatisch", "Range
// automatisch", SOL bought from the budget, closing a position into one token and for a protection. Played on the fake
// Orca pool of test/helpers/fake-orca.ts (real accounts of mainnet, the program's effects).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { netRange } from '../src/range-economics.ts';
import { USDC_MINT, WSOL_MINT } from '../src/solana/programs.ts';
import { DEFAULT_WAIT_SECONDS, OLD_WAIT_SECONDS, SolanaPositionError, SolanaShortOfSol, loadSlots, shortOfSol } from '../src/app/solana-positions.ts';
import { SolanaCandles, solanaRangeTable } from '../src/app/solana-market.ts';
import { parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { OTHER_POOL, botOn, fakeOrca, memoryStorage, USDT_MINT } from './helpers/fake-orca.ts';

const START = 1_800_000_000_000;
const HOUR = 3_600_000;

async function autoSlot(fake: ReturnType<typeof fakeOrca>, bot: ReturnType<typeof botOn>) {
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  bot.positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  return slot;
}

test('Gespeicherte Positionen von vor 1.58.0: „Automatisch“ behält zehn Minuten Wartezeit, 24 h Compound wird automatisch', () => {
  const base = { dex: 'orca', pool: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', mint: '', rangePercent: 5, addedAt: 1, history: [] };
  const slots = loadSlots(
    JSON.stringify([
      { ...base, id: 'a', mode: 'automatisch', compoundHours: 24 },
      { ...base, id: 'b', mode: 'beobachten', compoundHours: 72 },
      { ...base, id: 'c', mode: 'automatisch', compoundHours: 0 },
      { ...base, id: 'd', mode: 'automatisch', compoundHours: 24, waitSeconds: 60 },
    ]),
  );
  assert.deepEqual(
    slots.map((slot) => [slot.waitSeconds, slot.compoundAuto ?? false]),
    [
      [OLD_WAIT_SECONDS, true],
      [DEFAULT_WAIT_SECONDS, false],
      [OLD_WAIT_SECONDS, false],
      [60, false],
    ],
  );
});

test('Wartezeit je Position: erst danach wird rebalanced; der nächste Blick kommt genau dann', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  assert.equal(slot.waitSeconds, 30, 'neue Positionen warten wie auf den EVM-Chains 30 s');
  bot.positions.update(slot.id, { waitSeconds: 300 });
  await bot.positions.run();
  assert.equal(bot.positions.nextLook(), 300);
  clock.now += 299_000;
  await bot.positions.run();
  assert.deepEqual(fake.state.sent, []);
  assert.equal(bot.positions.nextLook(), 5);
  clock.now += 2_000;
  await bot.positions.run();
  assert.equal(fake.state.sent[0], 'decrease');
  assert.equal(slot.job, undefined);
  assert.equal(slot.rebalances?.length, 1);
});

test('Tageslimit: mehr Rebalances in 24 h gibt es nicht (einmal gemeldet), nach 24 h geht es weiter', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock, { dailyLimit: () => 2 });
  const slot = await autoSlot(fake, bot);
  slot.rebalances = [START - 25 * HOUR, START - 23 * HOUR, START - HOUR];
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  clock.now += 31_000;
  await bot.positions.run();
  assert.deepEqual(fake.state.sent, []);
  assert.equal(bot.positions.holdOf(slot.id), 'limit');
  assert.equal(bot.notes.length, 1);
  assert.match(bot.notes[0]!, /Tageslimit erreicht \(2 Rebalances in 24 h\)/);
  assert.equal(bot.positions.nextLook(), undefined, 'kein eiliger Blick, solange das Limit gilt');
  clock.now = START + HOUR + 60_000;
  await bot.positions.run();
  assert.equal(fake.state.sent[0], 'decrease', 'der älteste Rebalance ist über 24 h her');
  assert.equal(bot.positions.holdOf(slot.id), undefined);
});

test('Positions-Schutz hält den Rebalance an, solange er prüft', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  bot.positions.holdRebalance(slot.id, START + 60_000);
  clock.now += 40_000;
  await bot.positions.run();
  assert.deepEqual(fake.state.sent, []);
  assert.equal(bot.positions.holdOf(slot.id), 'guard');
  clock.now += 30_000;
  await bot.positions.run();
  assert.equal(fake.state.sent[0], 'decrease');
});

test('Compound automatisch: fällig ab √(2 · Kosten · Wert), frühestens nach vier Stunden; ohne Preis von SOL nach Plan', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  assert.equal(slot.compoundAuto, true);
  const started: string[] = [];
  const inner = bot.positions as unknown as { read: (slot: unknown) => Promise<{ compoundUsd?: number; valueUsd?: number }>; startJob: (slot: unknown, kind: string) => void };
  const read = inner.read.bind(bot.positions);
  let earned = 5;
  inner.read = async (entry) => Object.assign(await read(entry), { compoundUsd: earned, valueUsd: 1_000 });
  inner.startJob = (_slot, kind) => void started.push(kind);
  fake.prices.set(WSOL_MINT, 200);
  // 0,0005 SOL = 0,10 $: √(2 · 0,1 · 1000) = 14,14 $
  clock.now += 5 * HOUR;
  await bot.positions.run();
  assert.deepEqual(started, []);
  const look = bot.positions.compoundLook(slot.id)!;
  assert.ok(Math.abs(look.targetUsd - Math.sqrt(200)) < 0.01 && look.earnedUsd === 5);
  earned = 14.2;
  await bot.positions.run();
  assert.deepEqual(started, ['compound']);
  slot.lastCompoundAt = clock.now - 2 * HOUR;
  await bot.positions.run();
  assert.deepEqual(started, ['compound'], 'nicht öfter als alle vier Stunden');
  // without SOL's price: every 24 hours from 1 $
  fake.prices.delete(WSOL_MINT);
  earned = 2;
  clock.now = slot.lastCompoundAt + 23 * HOUR;
  await bot.positions.run();
  assert.deepEqual(started, ['compound']);
  assert.equal(bot.positions.compoundLook(slot.id), undefined);
  clock.now += 2 * HOUR;
  await bot.positions.run();
  assert.deepEqual(started, ['compound', 'compound']);
});

/** GeckoTerminal's candles for a pool that moves `step` (0.01 = 1 %) up and down each hour, `volume` $ an hour. */
function geckoAnswer(now: number, step: number, volume: number): string {
  const hour = Math.floor(now / HOUR) * HOUR;
  const list = Array.from({ length: 168 }, (_, i) => {
    const t = hour - (168 - i) * HOUR;
    const close = 100 * (i % 2 ? 1 + step : 1);
    return [t / 1000, close, close * 1.001, close * 0.999, close, volume];
  }).reverse();
  return JSON.stringify({ data: { attributes: { ohlcv_list: list } } });
}

test('Kerzen von GeckoTerminal: Adresse unverändert (base58), Schwankung und Volumen von 24 h, Fehler nur kurz gemerkt', async () => {
  const urls: string[] = [];
  const clock = { now: START };
  let status = 429;
  const candles = new SolanaCandles(
    async ({ url }) => {
      urls.push(url);
      return { status, body: status === 200 ? geckoAnswer(clock.now, 0.01, 1_000) : '' };
    },
    () => clock.now,
  );
  const pool = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
  assert.equal(await candles.volatility(pool, WSOL_MINT, USDC_MINT, false, true), undefined);
  assert.equal(await candles.volatility(pool, WSOL_MINT, USDC_MINT, false, true), undefined);
  assert.equal(urls.length, 1, 'nicht gleich noch einmal');
  assert.ok(urls[0]!.includes(`/networks/solana/pools/${pool}/ohlcv/hour`) && urls[0]!.includes(`token=${WSOL_MINT}`), urls[0]);
  status = 200;
  clock.now += 6 * 60_000;
  const sigma = await candles.volatility(pool, WSOL_MINT, USDC_MINT, false, true);
  // returns of ±ln(1.01) an hour: ln(1.01) · √8760 = 0.931
  assert.ok(Math.abs(sigma! - Math.log(1.01) * Math.sqrt(8760)) < 0.01, `${sigma}`);
  assert.equal(await candles.volume(pool, WSOL_MINT), 24_000);
  assert.equal(urls.length, 2);
});

test('Tabelle je Breite: engere Ranges verdienen mehr APR, netto zählt die Schwankung; Meteora nur ganze Bins', () => {
  const depth = { tick: 0, sqrtPriceX96: 1n << 96n, tickSpacing: 1, liquidity: 10n ** 13n, decimals0: 6, decimals1: 6, usd0: 1, usd1: 1 };
  const table = solanaRangeTable({ depth, feePips: 400, feesUsdDay: 3_000, sigma: 0.6, valueUsd: 1_000, now: 1 })!;
  assert.equal(table.rows.length, 8);
  for (let i = 1; i < table.rows.length; i++) assert.ok(table.rows[i]!.apr < table.rows[i - 1]!.apr, 'fällt mit der Breite');
  for (const row of table.rows) assert.ok(Math.abs(row.net!.net - netRange(row.percent, row.apr, 0.6, { swapCost: 0.0006, gasShare: 0.0001 }).net) < 1e-6);
  assert.equal(table.best!.net, Math.max(...table.rows.map((row) => row.net!.net)));
  assert.equal(solanaRangeTable({ depth, feePips: 400, sigma: 0.6, valueUsd: 1_000, now: 1 }), undefined, 'ohne Gebühren und Rewards nichts');
  assert.equal(solanaRangeTable({ depth, feePips: 400, feesUsdDay: 3_000, valueUsd: 1_000, now: 1 })!.best, undefined, 'ohne Schwankung keine Wahl');
  const bins = solanaRangeTable({ depth: { binStep: 20, binUsd: 5_000 }, feePips: 2_000, feesUsdDay: 3_000, sigma: 0.6, valueUsd: 1_000, now: 1 })!;
  assert.ok(bins.rows.every((row) => row.percent < 7.1), 'höchstens 34 Bins je Seite: ±7,03 %');
  assert.equal(new Set(bins.rows.map((row) => row.percent)).size, bins.rows.length);
});

test('Range automatisch: der Rebalance nimmt die Breite mit der besten Netto-APR; ohne Daten die eingestellte', async () => {
  for (const known of [true, false]) {
    const fake = fakeOrca();
    const clock = { now: START };
    const bot = botOn(fake, memoryStorage(), clock, {
      requester: async ({ url }) => {
        if (!known) return { status: 503, body: '' };
        if (url.includes('geckoterminal')) return { status: 200, body: geckoAnswer(clock.now, 0.0005, 400_000) };
        return { status: 404, body: '' };
      },
    });
    const slot = await autoSlot(fake, bot);
    bot.positions.update(slot.id, { autoRange: true });
    await bot.positions.run();
    clock.now += 31_000;
    await bot.positions.run();
    assert.equal(slot.job, undefined, slot.lastError);
    // what its swap cost is kept for the next reckoning (the played offers are fair but for a small fee)
    assert.ok(slot.swapShare !== undefined && slot.swapShare >= 0 && slot.swapShare < 0.01, `Tauschkosten ${slot.swapShare}`);
    const width = bot.widthPercent();
    const text = slot.history.map((entry) => entry.text).join('\n');
    if (known) {
      const table = bot.positions.rangeTable(slot.id)!;
      assert.ok(table.sigma !== undefined && table.feesUsdDay! > 0 && table.best);
      assert.match(text, /Range automatisch: ±[\d,]+ % \(netto [+−]/);
      assert.ok(Math.abs(width / table.best!.percent - 1) < 0.35, `±${width.toFixed(2)} % statt ±${table.best!.percent} %`);
    } else {
      assert.match(text, /nicht bekannt, der Bot nimmt ±5 %/);
      assert.ok(Math.abs(width - 5) < 0.3, `±${width.toFixed(2)} %`);
    }
  }
});

test('Range automatisch ohne Kerzen des Pools: die Schwankung nach dem Namen, aber nur bei Token, die Jupiter geprüft hat', async () => {
  for (const checked of [true, false]) {
    const fake = fakeOrca();
    const clock = { now: START };
    const asked: string[][] = [];
    fake.prices.set(fake.pool.mintA, fake.priceUsd());
    if (!checked) fake.state.unchecked.add(fake.pool.mintA);
    const bot = botOn(fake, memoryStorage(), clock, {
      // DexScreener knows the pool's volume, GeckoTerminal has no candles of it
      requester: async ({ url }) =>
        url.includes('api.dexscreener.com')
          ? { status: 200, body: JSON.stringify({ pairs: [{ pairAddress: fake.pool.address, priceUsd: '150', volume: { h24: 9_600_000, h6: 2_400_000 }, liquidity: { usd: 500_000 } }] }) }
          : { status: 503, body: '' },
      volatility: async (a, b) => (asked.push([a, b]), 0.5),
    });
    const slot = await autoSlot(fake, bot);
    bot.positions.update(slot.id, { autoRange: true });
    await bot.positions.run();
    clock.now += 31_000;
    await bot.positions.run();
    assert.equal(slot.job, undefined, slot.lastError);
    const text = slot.history.map((entry) => entry.text).join('\n');
    if (checked) {
      assert.deepEqual(asked[0], [fake.pool.mintA.slice(0, 4), 'USDC']);
      assert.match(text, /Range automatisch: ±[\d,]+ % \(netto [+−]/);
    } else {
      assert.deepEqual(asked, [], 'ein ungeprüfter „SOL“ schwankt nicht wie SOL');
      assert.match(text, /nicht bekannt, der Bot nimmt ±5 %/);
    }
  }
});

test('Auflösen in einen Token: schließen, den anderen tauschen, die Position verlässt die App; zu schlechter Tausch unterbleibt', async () => {
  for (const fair of [true, false]) {
    const fake = fakeOrca();
    const clock = { now: START };
    const bot = botOn(fake, memoryStorage(), clock);
    const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
    // Jupiter's price of A is the pool's, or twice of it (then the swap would bring half of the market price)
    fake.prices.set(fake.pool.mintA, fake.priceUsd() * (fair ? 1 : 2));
    await bot.positions.exit(slot.id, () => undefined, USDC_MINT);
    assert.deepEqual(fake.state.sent, fair ? ['decrease', 'close', 'swap'] : ['decrease', 'close']);
    assert.equal(bot.positions.list.length, 0);
    if (fair) assert.ok(fake.state.a === 0n && fake.state.b > 0n, 'alles in USDC');
    else assert.ok(fake.state.a > 0n && bot.logs.some((text) => /50 % unter dem Marktkurs und unterblieb/.test(text)), bot.logs.join('\n'));
    assert.ok(bot.logs.some((text) => /Position aufgelöst/.test(text)));
  }
  const fake = fakeOrca();
  const bot = botOn(fake, memoryStorage(), { now: START });
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  await assert.rejects(bot.positions.exit(slot.id, () => undefined, WSOL_MINT), SolanaPositionError);
  assert.equal(slot.job, undefined);
});

test('Auflösen in einen Dollar-Token, den das Paar nicht hat: beide Seiten, eine nach der anderen; das Ergebnis zählt sie', async () => {
  for (const way of ['ganz', 'eine Seite zu schlecht', 'Neustart dazwischen'] as const) {
    const fake = fakeOrca();
    const clock = { now: START };
    const storage = memoryStorage();
    let bot = botOn(fake, storage, clock);
    const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
    await bot.positions.readAll(0);
    // (the played program pays no fees out)
    const before = bot.positions.view(slot.id)!.valueUsd!;
    if (way === 'eine Seite zu schlecht') fake.prices.set(fake.pool.mintA, fake.priceUsd() * 2);
    // (the position holds one side only when the price left its range: some of the other one lies in the wallet for it)
    fake.state.b += 50_000_000n;
    slot.leftoverB = '50000000';
    if (way === 'Neustart dazwischen') {
      const swap = fake.trader.swap;
      let calls = 0;
      fake.trader.swap = (async (...args: Parameters<typeof swap>) => {
        if (++calls >= 2) throw new Error('App beendet');
        return swap(...args);
      }) as typeof swap;
      await bot.positions.requestExit(slot.id, USDT_MINT, 'Test');
      assert.deepEqual(fake.state.sent, ['decrease', 'close', 'dollar'], 'die zweite Seite fehlt noch');
      fake.trader.swap = swap;
      clock.now += 120_000;
      bot = botOn(fake, storage, clock);
      await bot.positions.run();
    } else await bot.positions.exit(slot.id, () => undefined, USDT_MINT);
    assert.equal(bot.positions.list.length, 0, way);
    if (way === 'eine Seite zu schlecht') {
      assert.ok(fake.state.a > 0n && fake.state.b === 0n, 'nur USDC wurde getauscht');
      assert.ok(bot.logs.some((text) => /Ein Token blieb ungetauscht/.test(text)), bot.logs.join('\n'));
      continue;
    }
    assert.deepEqual(fake.state.sent, ['decrease', 'close', 'dollar', 'dollar'], way);
    assert.deepEqual([fake.state.a, fake.state.b], [0n, 0n]);
    const brought = Number(fake.state.dollars) / 1e6;
    assert.ok(Math.abs(brought / (before + 50) - 1) < 0.02, `${way}: ${brought} $ statt ${before} + 50 $`);
    // its last value in the record is what it brought
    const ended = bot.positions.endedList.at(-1);
    const last = ended?.stats?.samples.at(-1);
    assert.ok(last && Math.abs(last.v / brought - 1) < 0.01, `${way}: ${last?.v} statt ${brought}`);
  }
});

test('Schutz löst mitten im Rebalance aus: keine neue Position mehr, alles wird getauscht', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  clock.now += 31_000;
  const swap = fake.trader.swap;
  let broken = true;
  fake.trader.swap = (async (...args: Parameters<typeof swap>) => {
    if (broken) throw new Error('kein Angebot');
    return swap(...args);
  }) as typeof swap;
  await bot.positions.run();
  assert.equal(slot.job?.step, 'swap', 'die Tokens liegen im Wallet, der Tausch ging nicht');
  assert.ok(slot.retryAt);
  broken = false;
  await bot.positions.requestExit(slot.id, USDC_MINT, 'Positions-Schutz: Kurs-Grenze');
  assert.deepEqual(fake.state.sent, ['decrease', 'close', 'swap']);
  assert.equal(bot.positions.list.length, 0);
  assert.equal(fake.state.a, 0n);
  assert.ok(bot.logs.some((text) => /Position aufgelöst \(Positions-Schutz: Kurs-Grenze\)/.test(text)));
  assert.equal(bot.notes.length, 1, 'die Meldung kommt aufs Handy');
});

test('Schutz löst aus, während der Rebalance läuft: er hört nach der offenen Transaktion auf und löst auf', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  clock.now += 31_000;
  const swap = fake.trader.swap;
  let asked: Promise<void> | undefined;
  fake.trader.swap = (async (...args: Parameters<typeof swap>) => {
    asked ??= bot.positions.requestExit(slot.id, USDC_MINT, 'Positions-Schutz: Test');
    return swap(...args);
  }) as typeof swap;
  await bot.positions.run();
  await asked;
  assert.ok(!fake.state.sent.includes('increase'), fake.state.sent.join(', '));
  assert.deepEqual(fake.state.sent.slice(0, 3), ['decrease', 'swap', 'close']);
  assert.equal(bot.positions.list.length, 0);
  assert.equal(fake.state.a, 0n);
});

test('Auflösen scheitert: neuer Versuch schon nach einer, dann zwei Minuten', async () => {
  const fake = fakeOrca();
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await bot.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  fake.trader.swap = (async () => {
    throw new Error('kein Angebot');
  }) as unknown as typeof fake.trader.swap;
  await bot.positions.requestExit(slot.id, USDC_MINT, 'Positions-Schutz: Test');
  assert.equal(slot.retryAt, clock.now + 60_000);
  assert.ok(bot.positions.exitPending(slot.id));
  clock.now += 61_000;
  await bot.positions.run();
  assert.equal(slot.retryAt, clock.now + 120_000);
});

test('Wenig SOL: der Bot kauft es aus dem Budget; reicht es dafür nicht, wartet er (einmal gemeldet) und macht danach weiter', async () => {
  const rich = fakeOrca();
  rich.prices.set(WSOL_MINT, 100);
  rich.prices.set(rich.pool.mintA, rich.priceUsd());
  rich.state.sol = 3_600_000n;
  // the range moves: the tick arrays of the new one are missing and cost rent
  const clock = { now: START };
  const bot = botOn(rich, memoryStorage(), clock);
  const slot = await autoSlot(rich, bot);
  await bot.positions.run();
  clock.now += 31_000;
  const before = bot.positions.view(slot.id)!.valueUsd ?? 0;
  await bot.positions.run();
  assert.equal(slot.job, undefined, slot.lastError);
  assert.equal(rich.state.sent[1], 'sol', rich.state.sent.join(', '));
  assert.equal(rich.state.sent.filter((entry) => entry === 'sol').length, 1);
  assert.ok(rich.state.sol > 30_000_000n, `${rich.state.sol}`);
  assert.ok(before > 0 && slot.history.some((entry) => /SOL für die Gebühren gekauft/.test(entry.text)));

  const poor = fakeOrca();
  poor.state.sol = 1_000_000n;
  const waiting = botOn(poor, memoryStorage(), clock);
  const other = await autoSlot(poor, waiting);
  await waiting.positions.run();
  clock.now += 31_000;
  await waiting.positions.run();
  assert.ok(other.job && other.solShortSince, 'wartet auf SOL');
  assert.equal(other.failures ?? 0, 0, 'kein Fehler');
  assert.match(waiting.notes[0]!, /Rebalance wartet: Zu wenig SOL .* Die Tokens liegen bis dahin im Wallet/);
  clock.now += 6 * 60_000;
  await waiting.positions.run();
  assert.equal(waiting.notes.length, 1, 'nur einmal gemeldet');
  poor.state.sol = 100_000_000n;
  clock.now += 6 * 60_000;
  await waiting.positions.run();
  assert.equal(other.job, undefined, other.lastError);
  assert.equal(other.solShortSince, undefined);
});

test('Simulation: zu wenig SOL ist kein Fehler des Programms', () => {
  assert.ok(shortOfSol({ InsufficientFundsForRent: { account_index: 0 } }, []));
  assert.ok(shortOfSol('InsufficientFundsForFee', []));
  assert.ok(shortOfSol({ InstructionError: [2, { Custom: 1 }] }, ['Transfer: insufficient lamports 100, need 2039280']));
  assert.ok(!shortOfSol({ InstructionError: [2, { Custom: 1 }] }, ['Program log: Error: insufficient funds']), 'Token, nicht SOL');
  assert.ok(new SolanaShortOfSol('x') instanceof SolanaPositionError);
});

// ---------------------------------------------------------------- moving to another pool (the pool switcher)

test('Umzug in einen anderen Pool: auflösen, tauschen, dort neu anlegen; Einstellungen, Id und Verlauf bleiben', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  bot.positions.update(slot.id, { waitSeconds: 300, compoundHours: 48, compoundAuto: false });
  await bot.positions.run();
  const before = { ...slot };
  await assert.rejects(bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: fake.pool.address }), /liegt schon in diesem Pool/);
  const look = await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL });
  assert.match(look.move.name, /^Orca \d+(,\d+)? %$/);
  assert.equal(look.back.pool, fake.pool.address);
  assert.ok(look.lamports > 1_000_000n, 'die Miete neuer Tick-Arrays zählt mit');
  clock.now += 60_000;
  await bot.positions.requestMove(slot.id, look, 'Pool-Wechsler');
  assert.deepEqual(fake.state.sent.slice(0, 5), ['decrease', 'close', 'swap', 'open', 'increase']);
  assert.ok(fake.state.sent.slice(5).every((entry) => entry === 'swap' || entry === 'increase'), 'danach nur Nachlegen');
  assert.equal(bot.positions.list.length, 1);
  assert.equal(bot.positions.list[0], slot, 'derselbe Eintrag: Schutz und Pool-Wechsler gelten weiter');
  assert.equal(slot.pool, OTHER_POOL);
  assert.notEqual(slot.mint, before.mint);
  assert.deepEqual([slot.mode, slot.rangePercent, slot.waitSeconds, slot.compoundHours, slot.compoundAuto], ['automatisch', 5, 300, 48, false]);
  assert.equal(slot.lastCompoundAt, clock.now);
  assert.equal(slot.job, undefined);
  assert.equal(bot.positions.moving(slot.id), undefined);
  const [opened] = [...fake.positions].map(([address, data]) => parseOrcaPosition(address, data));
  assert.ok(opened!.pool === OTHER_POOL && opened!.liquidity > 0n && opened!.mint === slot.mint);
  assert.match(slot.history[0]!.text, /^Umgezogen: Die Position liegt jetzt in Orca .* %, mit denselben Einstellungen\.$/);
  assert.ok(slot.history.some((entry) => /^Umzug nach Orca .* gestartet \(Pool-Wechsler\)\.$/.test(entry.text)));
  assert.equal(bot.notes.length, 1, 'eine Meldung am Ende');
  assert.match(bot.notes[0]!, /USDC \(Orca, Solana\): Umgezogen/, 'mit dem Paar, nicht der Adresse des Pools');
});

test('Umzug: die App endet mitten drin; die nächste macht mit dem weiter, was herauskam', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  const storage = memoryStorage();
  const bot = botOn(fake, storage, clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  const look = await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL });
  fake.state.crashAfter = 'close';
  void bot.positions.requestMove(slot.id, look);
  for (let i = 0; i < 200 && !fake.state.crashed; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(fake.state.crashed);
  const second = botOn(fake, storage, clock);
  assert.ok(second.positions.moving(slot.id));
  assert.ok(!second.positions.exitPending(slot.id), 'ein Umzug ist kein Auflösen');
  await second.positions.run();
  assert.deepEqual(fake.state.sent.slice(0, 5), ['decrease', 'close', 'swap', 'open', 'increase']);
  assert.ok(fake.state.sent.slice(5).every((entry) => entry === 'swap' || entry === 'increase'), 'danach nur Nachlegen');
  assert.equal(second.positions.list[0]!.pool, OTHER_POOL);
  assert.equal(second.positions.list[0]!.job, undefined);
});

test('Umzug: nimmt der neue Pool sie dreimal nicht, geht sie zurück in den alten', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  const effects = fake.effects;
  fake.effects = (instructions) => {
    if (instructions.some((entry) => entry.keys.some((key) => key.pubkey === OTHER_POOL))) throw new SolanaPositionError('Die Simulation scheitert: Pool gesperrt.');
    effects(instructions);
  };
  await bot.positions.requestMove(slot.id, await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL }));
  assert.equal(slot.pool, OTHER_POOL);
  assert.equal(slot.failures, 1);
  assert.equal(slot.retryAt, clock.now + 5 * 60_000);
  for (const minutes of [6, 16]) {
    clock.now += minutes * 60_000;
    await bot.positions.run();
  }
  assert.equal(slot.pool, fake.pool.address);
  assert.equal(slot.job, undefined);
  assert.equal(slot.lastError, undefined);
  assert.equal(slot.mode, 'automatisch');
  assert.match(slot.history[0]!.text, /^Die Position liegt wieder in Orca /);
  assert.ok(slot.history.some((entry) => /nimmt die Position nicht: .*gesperrt\. Sie geht zurück in Orca/.test(entry.text)));
  const [opened] = [...fake.positions].map(([address, data]) => parseOrcaPosition(address, data));
  assert.ok(opened!.pool === fake.pool.address && opened!.liquidity > 0n);
});

test('Umzug: löst der Schutz mitten drin aus, wird nichts mehr angelegt und alles getauscht', async () => {
  const fake = fakeOrca({ inRange: true });
  const clock = { now: START };
  const bot = botOn(fake, memoryStorage(), clock);
  const slot = await autoSlot(fake, bot);
  await bot.positions.run();
  const effects = fake.effects;
  fake.effects = (instructions) => {
    if (instructions.some((entry) => entry.keys.some((key) => key.pubkey === OTHER_POOL))) throw new SolanaPositionError('Die Simulation scheitert: Pool gesperrt.');
    effects(instructions);
  };
  await bot.positions.requestMove(slot.id, await bot.positions.lookAtMove(slot.id, { dex: 'orca', pool: OTHER_POOL }));
  assert.ok(slot.job && fake.state.a > 0n);
  await bot.positions.requestExit(slot.id, USDC_MINT, 'Positions-Schutz: Kurs-Grenze');
  assert.equal(bot.positions.list.length, 0);
  assert.equal(fake.state.a, 0n);
  assert.ok(!fake.state.sent.includes('open'));
  assert.ok(bot.logs.some((text) => /Position aufgelöst \(Positions-Schutz: Kurs-Grenze\)/.test(text)));
});

test('Umzug zu einem DEX, der das Paar andersherum führt: die Beträge tauschen die Seiten', async () => {
  const fake = fakeOrca({ inRange: true });
  const bot = botOn(fake, memoryStorage(), { now: START });
  const slot = await autoSlot(fake, bot);
  const into = { dex: 'raydium' as const, pool: OTHER_POOL, mintA: USDC_MINT, name: 'Raydium 0,04 %' };
  const back = { dex: 'orca' as const, pool: fake.pool.address, mintA: fake.pool.mintA, name: 'Orca 0,3 %' };
  type MoveOn = (slot: unknown, job: unknown, into: unknown) => void;
  const { moveOn } = bot.positions as unknown as { moveOn: MoveOn };
  moveOn.call(bot.positions, slot, { kind: 'exit', move: into, back, budgetA: '11', budgetB: '22' }, into);
  assert.deepEqual([slot.dex, slot.pool, slot.job!.budgetA, slot.job!.budgetB, slot.job!.back], ['raydium', OTHER_POOL, '22', '11', back]);
  // and back again
  moveOn.call(bot.positions, slot, slot.job, back);
  assert.deepEqual([slot.dex, slot.pool, slot.job!.budgetA, slot.job!.budgetB, slot.job!.back], ['orca', fake.pool.address, '11', '22', undefined]);
});

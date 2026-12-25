import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IncomingWatch, LookClock, arrivalsOf } from '../src/app/incoming.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { WalletHistory } from '../src/app/wallet-history.ts';
import type { WalletBalances, WalletToken } from '../src/app/wallet-home.ts';

const ME = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const usdc = (amount: number, usd: number | undefined = amount): WalletToken => ({ chainId: '8453', address: USDC, symbol: 'USDC', decimals: 6, amount: BigInt(Math.round(amount * 1e6)), usd });
const eth = (amount: number): WalletToken => ({ chainId: '8453', symbol: 'ETH', decimals: 18, amount: BigInt(Math.round(amount * 1e9)) * 10n ** 9n, usd: amount * 3000 });
const read = (tokens: WalletToken[], chains = ['8453']): WalletBalances => ({ tokens, totalUsd: 0, failed: [], read: chains, updatedAt: 0 });
const sent = (count: number) => new Map([['8453', count]]);

test('incoming: what came while the wallet sent nothing, over a restart', () => {
  const storage = memoryStorage();
  const watch = new IncomingWatch(storage, () => 'always');
  assert.deepEqual(watch.compare(ME, read([usdc(100), eth(1)]), sent(5), 1000), [], 'der erste Blick meldet nichts');
  const [first, ...rest] = new IncomingWatch(storage, () => 'always').compare(ME, read([usdc(150), eth(1)]), sent(5), 2000);
  assert.equal(rest.length, 0);
  assert.deepEqual([first!.token.symbol, first!.amount, Math.round(first!.usd)], ['USDC', 50_000_000n, 50]);
});

test('incoming: own transactions, dust, interest, tokens without a price and unknown counts say nothing', () => {
  const watch = new IncomingWatch(memoryStorage(), () => 'always');
  watch.compare(ME, read([usdc(100)]), sent(5), 1000);
  assert.deepEqual(watch.compare(ME, read([usdc(400)]), sent(6), 2000), [], 'eigene Transaktion (Tausch, Abholen)');
  assert.deepEqual(watch.compare(ME, read([usdc(400.05)]), sent(6), 3000), [], 'Staub');
  watch.compare(ME, read([usdc(1_000_000)]), sent(7), 4000);
  // 40 % a year for ten minutes on a million: interest
  assert.deepEqual(watch.compare(ME, read([usdc(1_000_007.6)]), sent(7), 604_000), [], 'Zinsen');
  assert.deepEqual(watch.compare(ME, read([{ ...usdc(2_000_000), usd: undefined }]), sent(7), 606_000), [], 'ohne Kurs');
  assert.deepEqual(watch.compare(ME, read([usdc(9_000_000)]), new Map(), 607_000), [], 'Anzahl unbekannt');
  // a chain that did not answer keeps its last look
  assert.deepEqual(watch.compare(ME, read([], []), sent(7), 608_000), []);
  assert.equal(watch.compare(ME, read([usdc(9_000_000)]), sent(7), 609_000).length, 1);
});

test('incoming: a little money next to a lot is told, a token watched for the first time is not', () => {
  const rich = new IncomingWatch(memoryStorage(), () => 'always');
  rich.compare(ME, read([usdc(100_000)]), sent(5), 1000);
  const [found] = rich.compare(ME, read([usdc(100_033)]), sent(5), 121_000);
  assert.equal(Math.round(found!.usd), 33);
  // a token of a new position, or one the user added by its address: it was there all the time
  const watch = new IncomingWatch(memoryStorage(), (token) => (token.address === undefined ? 'always' : undefined));
  watch.compare(ME, read([eth(1)]), sent(5), 1000);
  assert.deepEqual(watch.compare(ME, read([eth(1), usdc(952)]), sent(5), 121_000), []);
  assert.equal(watch.compare(ME, read([eth(1), usdc(960)]), sent(5), 241_000).length, 1, 'ab dann zählt jeder Zuwachs');
  assert.equal(new IncomingWatch(memoryStorage(), () => 'always').compare(ME, read([eth(1)]), sent(5), 1).length, 0);
});

test('incoming: a look without a network is made again soon, one after an own transaction too', () => {
  const usual = 120_000;
  const clock = new LookClock();
  assert.ok(clock.isDue(usual, 1000), 'gleich beim Start');
  clock.started(1000);
  clock.ended(false);
  assert.ok(!clock.isDue(usual, 20_000));
  assert.ok(clock.isDue(usual, 21_000));
  // a chain that stays silent is not asked every few seconds for good
  for (const [at, next] of [[21_000, 40_000], [61_000, 80_000], [141_000, usual], [261_000, usual]] as const) {
    clock.started(at);
    clock.ended(false);
    assert.ok(!clock.isDue(usual, at + next - 1) && clock.isDue(usual, at + next), String(at));
  }
  clock.started(400_000);
  clock.ended(true);
  assert.ok(!clock.isDue(usual, 519_999));
  clock.own(410_000);
  assert.ok(!clock.isDue(usual, 429_999) && clock.isDue(usual, 430_000));
  clock.started(430_000);
  clock.ended(true);
  assert.ok(!clock.isDue(usual, 549_999) && clock.isDue(usual, 550_000), 'danach wie sonst');
});

test('incoming: which chains to look at', () => {
  const watch = new IncomingWatch(memoryStorage(), () => 'always');
  watch.compare(ME, { ...read([{ ...usdc(5), chainId: '10' }], ['10']) }, new Map([['10', 0]]), 1);
  assert.deepEqual(watch.chainsOf(ME.toLowerCase(), ['8453', '1']), ['8453', '1', '10']);
  assert.deepEqual(watch.chainsOf('0x000000000000000000000000000000000000dEaD', ['8453']), ['8453']);
});

test('history: an arrival stands in the list without a transaction, a replaced transfer keeps its place', () => {
  const seen: string[] = [];
  const history = new WalletHistory(memoryStorage(), (tx) => seen.push(tx.hash));
  history.arrived({ at: 5, chainId: '8453', title: '50 USDC erhalten' });
  history.arrived({ at: 6, chainId: '8453', title: '1 USDC erhalten' });
  assert.equal(history.list().length, 2);
  assert.deepEqual(seen, [], 'nicht ins Kassenbuch: ohne Transaktion');
  const [a, b] = [`0x${'a'.repeat(64)}`, `0x${'b'.repeat(64)}`];
  history.add({ at: 7, chainId: '1', kind: 'send', title: '1 ETH gesendet', hash: a, status: 'pending' });
  history.replace('1', a, b, 'cancel');
  const entry = history.list().find((tx) => tx.hash === b)!;
  assert.equal(entry.title, '1 ETH gesendet');
  assert.match(entry.detail!, /Abbruch läuft/);
  assert.equal(history.list().some((tx) => tx.hash === a), false);
});

test('incoming: own money out of a bridge is expected once, for the right token and chain', () => {
  const history = new WalletHistory(memoryStorage());
  const hash = (n: number) => `0x${String(n).padStart(64, '0')}`;
  const bridge = { at: 1000, chainId: '1', kind: 'bridge' as const, title: '50 USDC → 49,9 USDC', status: 'ok' as const };
  history.add({ ...bridge, hash: hash(1), to: { chainId: '8453', token: USDC.toLowerCase() } });
  assert.equal(history.landed('999', USDC, 2000), false, 'andere Chain');
  assert.equal(history.landed('8453', undefined, 2000), false, 'ETH statt USDC');
  assert.equal(history.landed('8453', USDC, 2000), true);
  assert.equal(history.landed('8453', USDC, 3000), false, 'das nächste Geld ist wirklich neu');
  history.add({ ...bridge, hash: hash(2), status: 'failed', to: { chainId: '8453', token: USDC } });
  history.add({ ...bridge, hash: hash(3) });
  assert.equal(history.landed('8453', USDC, 4000), false);
  history.add({ ...bridge, hash: hash(4), to: { chainId: '8453', token: `0x${'0'.repeat(40)}` } });
  assert.equal(history.landed('8453', USDC, 4000), false, 'USDC statt ETH');
  assert.equal(history.landed('8453', undefined, 4000), true, 'ETH');
  history.add({ ...bridge, hash: hash(5), to: { chainId: '8453' } });
  assert.equal(history.landed('8453', USDC, 1000 + 4 * 60 * 60_000), false, 'nach Stunden erwartet es niemand mehr');
});

test('incoming: a token of the list the wallet bought between two looks at the whole list does not "arrive"', () => {
  const ETF: WalletToken = { chainId: '8453', address: '0x00000000000000000000000000000000000000e7', symbol: 'ETF', decimals: 18, amount: 10n ** 18n, usd: 600 };
  const start = () => new IncomingWatch(memoryStorage(), ({ address }) => (address === ETF.address ? 'listed' : 'always'));
  const look = (tokens: WalletToken[], allAt: number): WalletBalances => ({
    ...read(tokens),
    looked: { answered: new Set(tokens.map((token) => `8453:${token.address?.toLowerCase() ?? ''}`)), silent: new Set(), allAt: new Map([['8453', allAt]]) },
  });
  const own = start();
  own.compare(ME, look([eth(1)], 1000), sent(5), 1000);
  own.compare(ME, look([eth(1)], 1000), sent(6), 121_000); // bought meanwhile, not among the tokens asked for
  assert.deepEqual(own.compare(ME, look([eth(1), ETF], 900_000), sent(6), 900_000), []);
  assert.equal(own.compare(ME, look([eth(1), { ...ETF, amount: 2n * ETF.amount, usd: 1200 }], 900_000), sent(6), 1_020_000).length, 1, 'was danach dazukommt, zählt');
  // the same token as a gift: the whole list was looked at since the wallet's last transaction
  const gift = start();
  // (the list is read a moment before the comparison, and after the transactions were counted)
  gift.compare(ME, look([eth(1)], 1000), sent(5), 1300, 900);
  gift.compare(ME, look([eth(1)], 1000), sent(5), 121_000);
  assert.deepEqual(gift.compare(ME, look([eth(1), ETF], 900_000), sent(5), 900_000).map(({ token }) => token.symbol), ['ETF']);
});

test('incoming: beside an own transaction the transfers of the blocks between tell what others sent', () => {
  const watch = new IncomingWatch(memoryStorage(), () => 'always');
  assert.deepEqual(watch.gaps(ME, sent(5), 1000), [], 'noch kein Blick');
  watch.compare(ME, read([usdc(100)]), sent(5), 1000, 1000, new Map([['8453', 700]]));
  assert.deepEqual(watch.gaps(ME, sent(5), 121_000), [], 'nichts selbst gesendet: das Guthaben sagt alles');
  assert.deepEqual(watch.gaps(ME, sent(6), 121_000), [{ chainId: '8453', after: 700 }]);
  assert.deepEqual(watch.gaps(ME, sent(6), 60 * 60_000), [], 'zu lange her');
  assert.deepEqual(watch.compare(ME, read([usdc(83)]), sent(6), 121_000, 121_000, new Map([['8453', 1300]])), []);
  assert.deepEqual(watch.gaps(ME, sent(7), 241_000), [{ chainId: '8453', after: 1300 }], 'jeder Block nur einmal');
  // 50 swapped away and 33 received in the same two minutes: the balance alone shows 17 less
  const [found] = arrivalsOf('8453', [{ token: USDC.toLowerCase(), amount: 33_000_000n }, { token: ME, amount: 10n ** 30n }], read([usdc(83)]));
  assert.deepEqual([found!.token.symbol, found!.amount, Math.round(found!.usd)], ['USDC', 33_000_000n, 33]);
  assert.deepEqual(arrivalsOf('8453', [{ token: USDC, amount: 20_000n }], read([usdc(83)])), [], 'Staub');
  assert.deepEqual(arrivalsOf('8453', [{ token: USDC, amount: 5_000_000n }], read([{ ...usdc(83), usd: undefined }])), [], 'ohne Kurs');
});

test('incoming: a broken look counts as none: the next one begins anew and later money is seen', () => {
  for (const broken of ['null', '[]', '"x"', '{"a":null}', `{"${ME.toLowerCase()}:8453":{"at":1,"sent":5}}`, `{"${ME.toLowerCase()}:8453":{"at":1,"sent":5,"held":{"":"viel"}}}`, `{"${ME.toLowerCase()}:8453":{"at":1,"sent":5,"held":null}}`]) {
    const storage = memoryStorage();
    storage.set('geldeingang', broken);
    const watch = new IncomingWatch(storage, () => 'always');
    assert.deepEqual(watch.chainsOf(ME, ['1']), ['1'], broken);
    assert.deepEqual(watch.compare(ME, read([usdc(100)]), sent(5), 2000), [], broken);
    assert.equal(watch.compare(ME, read([usdc(150)]), sent(5), 121_000).length, 1, broken);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryStorage } from '../src/app/platform.ts';
import { HYPERCORE_ID, SOLANA_RELAY_ID } from '../src/chains.ts';
import { keyLabel } from '../src/app/trader.ts';
import { type WalletTx, WalletHistory, onRecord } from '../src/app/wallet-history.ts';

const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
const tx = (n: number, patch: Partial<WalletTx> = {}): WalletTx => ({
  at: 1_700_000_000_000 + n,
  chainId: '8453',
  kind: 'send',
  title: `Überweisung ${n}`,
  hash: hash(n),
  status: 'pending',
  ...patch,
});

test('wallet history: newest first, status updated in place, at most 50 entries', () => {
  const storage = memoryStorage();
  const history = new WalletHistory(storage);
  assert.deepEqual(history.list(), []);
  history.add(tx(1));
  history.add(tx(2, { kind: 'swap' }));
  assert.deepEqual(history.list().map((entry) => entry.title), ['Überweisung 2', 'Überweisung 1']);
  history.setStatus('8453', hash(1), 'ok');
  history.setStatus('1', hash(2), 'failed'); // other chain: not this entry
  assert.deepEqual(history.list().map((entry) => entry.status), ['pending', 'ok']);
  // the same transaction again replaces the entry
  history.add(tx(1, { status: 'failed' }));
  assert.equal(history.list().length, 2);
  assert.equal(history.list()[0]!.status, 'failed');
  for (let n = 3; n < 60; n++) history.add(tx(n));
  assert.equal(history.list().length, 50);
  assert.equal(history.list()[0]!.title, 'Überweisung 59');
});

test('wallet history: a swap is there from the moment it goes out, and one entry whatever version is mined', () => {
  const storage = memoryStorage();
  const named: WalletTx[] = [];
  const history = new WalletHistory(storage, (entry) => named.push(entry));
  const swap = (n: number, title: string) => tx(n, { kind: 'swap', title, status: 'ok' });
  history.sent(swap(1, '100 USDC → ≈ 0,05 WETH'));
  assert.equal(history.list()[0]!.status, 'pending');
  assert.equal(named.length, 0, 'the ledger books it once it is in a block');
  // again with higher fees: noted at the entry, no second one
  history.sent(swap(2, '100 USDC → ≈ 0,05 WETH'), hash(1));
  history.add(tx(3));
  assert.deepEqual(history.list().map((entry) => [entry.hash, entry.also]), [[hash(3), undefined], [hash(1), [hash(2)]]]);
  // the trade waited for it: one entry with what it brought, whichever version it was
  history.add(swap(2, '100 USDC → 0,0499 WETH'));
  assert.deepEqual(history.list().map((entry) => [entry.hash, entry.title, entry.status, entry.also]), [
    [hash(2), '100 USDC → 0,0499 WETH', 'ok', undefined],
    [hash(3), 'Überweisung 3', 'pending', undefined],
  ]);
  assert.equal(named.length, 2);
});

test('wallet history: a swap whose block nobody waited for is settled where it stands', () => {
  const storage = memoryStorage();
  const named: string[] = [];
  const history = new WalletHistory(storage, (entry) => named.push(entry.hash));
  history.sent(tx(1, { kind: 'swap' }));
  history.sent(tx(2, { kind: 'swap' }), hash(1));
  history.add(tx(3));
  // the app was started again
  const later = new WalletHistory(storage, (entry) => named.push(entry.hash));
  const open = later.list().find((entry) => entry.kind === 'swap')!;
  later.settled(open, hash(2), 'failed');
  assert.deepEqual(later.list().map((entry) => [entry.hash, entry.status, entry.also]), [[hash(3), 'pending', undefined], [hash(2), 'failed', undefined]]);
  // too late: the trade itself has written it already
  later.settled(open, hash(1), 'ok');
  assert.deepEqual(named, [hash(3), hash(2)]);
  assert.equal(later.list()[1]!.status, 'failed');
});

test('wallet history: a transfer sent again or taken back ends as what really happened, also after a restart', () => {
  const run = (steps: ('faster' | 'cancel')[], mined: number, status: 'ok' | 'failed' = 'ok') => {
    const storage = memoryStorage();
    new WalletHistory(storage).add(tx(1, { detail: 'an Anna' }));
    steps.forEach((how, index) => new WalletHistory(storage).replace('8453', hash(index + 1), hash(index + 2), how));
    const booked: string[] = [];
    const history = new WalletHistory(storage, (entry) => booked.push(entry.hash));
    const outcome = history.settled(history.list()[0]!, hash(mined), status);
    const [entry] = history.list();
    assert.deepEqual([entry!.hash, entry!.also, entry!.stops], [hash(mined), undefined, undefined]);
    return { outcome, detail: entry!.detail, status: entry!.status, booked: booked.length };
  };
  assert.deepEqual(run([], 1), { outcome: 'arrived', detail: 'an Anna', status: 'ok', booked: 0 });
  assert.deepEqual(run(['faster'], 2), { outcome: 'arrived', detail: 'an Anna', status: 'ok', booked: 1 });
  assert.deepEqual(run(['faster'], 1, 'failed'), { outcome: 'failed', detail: 'an Anna', status: 'failed', booked: 1 });
  // taken back: the empty one won, the transfer won after all
  assert.deepEqual(run(['cancel'], 2), { outcome: 'cancelled', detail: 'abgebrochen, nichts gesendet', status: 'ok', booked: 0 });
  assert.deepEqual(run(['cancel'], 1), { outcome: 'arrived', detail: 'an Anna', status: 'ok', booked: 1 });
  // the empty one sent again faster is still empty, whichever of the two was mined
  assert.equal(run(['cancel', 'faster'], 2).outcome, 'cancelled');
  assert.equal(run(['cancel', 'faster'], 3).outcome, 'cancelled');
  assert.equal(run(['faster', 'cancel'], 2).outcome, 'arrived');
});

test('wallet history: broken or foreign data is ignored', () => {
  const storage = memoryStorage({ walletHistory: '{kaputt' });
  assert.deepEqual(new WalletHistory(storage).list(), []);
  storage.set('walletHistory', JSON.stringify([tx(1), { ...tx(2), hash: 'javascript:alert(1)' }, { ...tx(3), kind: 'other' }, null]));
  assert.deepEqual(new WalletHistory(storage).list().map((entry) => entry.title), ['Überweisung 1']);
});

test('trader: pool key for people', () => {
  assert.equal(keyLabel('aero', 100), 'CL100');
  assert.equal(keyLabel('uniswap-v3', 500), '0,05 %');
  assert.equal(keyLabel('pancake-v3', 2500), '0,25 %');
  assert.equal(keyLabel('uniswap-v3', 10_000), '1 %');
});

test('a transfer that certainly never went out says so and waits no longer', () => {
  const history = new WalletHistory(memoryStorage());
  history.add(tx(1, { nonce: 4 }));
  assert.equal(history.never(history.list()[0]!), 'failed');
  const [entry] = history.list();
  assert.equal(entry!.status, 'failed');
  assert.match(entry!.detail!, /ging nie hinaus/);
  assert.equal(history.never(entry!), undefined, 'settled');
});

test('on Solana: in the list from when it goes out, a trade with a trader changes its id, one that came to nothing goes', () => {
  const history = new WalletHistory(memoryStorage());
  const own = `rfq:${'2'.repeat(87)}`;
  const real = '3'.repeat(87);
  const swap = (patch: Partial<WalletTx>): WalletTx => tx(1, { chainId: SOLANA_RELAY_ID, kind: 'swap', title: '1 SOL → ≈ 90 USDC', hash: own, validUntil: 100, ...patch });
  history.sent(swap({}));
  assert.deepEqual(history.list().map((entry) => [entry.hash, entry.status, entry.validUntil]), [[own, 'pending', 100]]);
  history.done(own, swap({ hash: real, title: '1 SOL → 91 USDC', status: 'ok', validUntil: undefined }));
  assert.deepEqual(history.list().map((entry) => [entry.hash, entry.status, entry.title]), [[real, 'ok', '1 SOL → 91 USDC']]);
  history.sent(swap({}));
  history.drop(SOLANA_RELAY_ID, own);
  assert.equal(history.list().length, 1);
});

test('a bridge whose money arrived is done, whether Relay said so or not', () => {
  const history = new WalletHistory(memoryStorage());
  history.add(tx(1, { kind: 'bridge', to: { chainId: '10' }, relay: { requestId: '0x1' } }));
  assert.deepEqual(history.list()[0]!.relay, { requestId: '0x1' });
  assert.equal(history.landed('10', undefined, tx(1).at + 1000), true);
  assert.equal(history.list()[0]!.status, 'ok');
});

test('onRecord: in the list before it goes out, nobody else looks it up meanwhile, then with its end', async () => {
  const entry = { chainId: '8453', kind: 'position' as const, title: 'Position WETH/USDC anlegen', detail: 'Uniswap V3 0,05 %', dex: 'uniswap-v3' };
  const run = async (end: 'ok' | string) => {
    const history = new WalletHistory(memoryStorage());
    const seen: unknown[] = [];
    const result = await onRecord(
      history,
      entry,
      async (watch) => {
        seen.push(history.list().length);
        watch.signed?.(hash(1), 7);
        seen.push(history.list().map((item) => [item.status, item.nonce, item.dex]), history.waiting.has(hash(1)));
        // sent again with higher fees: the same entry
        watch.signed?.(hash(2), 7);
        seen.push(history.list().length, history.list()[0]!.also);
        if (end !== 'ok') throw new Error(end);
        return hash(2);
      },
      (mined) => ({ title: 'Position #5 WETH/USDC angelegt', detail: entry.detail, hash: mined }),
    ).catch((error: Error) => error.message);
    assert.deepEqual(seen, [0, [['pending', 7, 'uniswap-v3']], true, 1, [hash(2)]]);
    assert.equal(history.waiting.size, 0);
    return { result, list: history.list().map((item) => [item.title, item.status, item.hash]) };
  };
  assert.deepEqual(await run('ok'), { result: hash(2), list: [['Position #5 WETH/USDC angelegt', 'ok', hash(2)]] });
  assert.deepEqual((await run('Transaktion fehlgeschlagen: 0x1')).list, [[entry.title, 'failed', hash(1)]]);
  // nobody knows: it stays open and is looked up later
  assert.deepEqual((await run('Keine Bestätigung nach 10 Minuten: 0x1')).list, [[entry.title, 'pending', hash(1)]]);
});

test('what happened on HyperCore stays in the history (up to 2.0.0 it was thrown away when read)', () => {
  const history = new WalletHistory(memoryStorage());
  history.add(tx(1, { chainId: HYPERCORE_ID, kind: 'swap', title: '10 USDC → 0,2 HYPE', hash: 'core-1766600000000', status: 'ok' }));
  history.add(tx(2, { chainId: HYPERCORE_ID, kind: 'vault', title: '10 USDC in HLP angelegt', hash: 'core-1766600000001', status: 'ok' }));
  assert.deepEqual(history.list().map((entry) => entry.title), ['10 USDC in HLP angelegt', '10 USDC → 0,2 HYPE']);
  // elsewhere such a hash is none
  history.add(tx(3, { hash: 'core-5' }));
  assert.equal(history.list().length, 2);
});

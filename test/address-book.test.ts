import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, type Provider, ZeroAddress, namehash } from 'ethers';
import { AddressBook } from '../src/app/address-book.ts';
import { BASENAMES_RESOLVER, ENS_RESOLVER, resolveName } from '../src/app/names.ts';

const A = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const TWIN = '0xd8da000000000000000000000000000000006045';
const store = () => {
  const map = new Map<string, string>();
  return { get: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
};

test('address book: contacts, last receivers, kept over a restart', () => {
  const storage = store();
  const book = new AddressBook(storage as never);
  book.save({ name: '  Oma   Erna ', address: A.toLowerCase(), family: 'evm' });
  assert.deepEqual(book.contacts(), [{ name: 'Oma Erna', address: A, family: 'evm' }]);
  assert.throws(() => book.save({ name: '', address: A, family: 'evm' }), /Namen/);
  assert.throws(() => book.save({ name: 'oma erna', address: ZeroAddress, family: 'evm' }), /schon für eine andere/);
  assert.throws(() => book.save({ name: 'x', address: '0x12', family: 'evm' }), /stimmt nicht/);
  book.used(A, 'evm', 1000);
  book.used(ZeroAddress, 'evm', 2000);
  book.used(A.toLowerCase(), 'evm', 3000);
  const again = new AddressBook(storage as never);
  assert.deepEqual(again.receivers().map((entry) => [entry.address, entry.count]), [[A, 2], [ZeroAddress, 1]]);
  again.save({ name: 'Erna', address: A, family: 'evm' });
  assert.equal(again.contacts().length, 1, 'dieselbe Adresse bekommt nur den neuen Namen');
  again.remove(A);
  assert.equal(new AddressBook(storage as never).contacts().length, 0);
});

test('address book: known, new and an address that only looks like a known one', () => {
  const book = new AddressBook(store() as never);
  assert.deepEqual(book.check(A, 'evm'), {});
  book.save({ name: 'Erna', address: A, family: 'evm' });
  assert.deepEqual(book.check(A.toLowerCase(), 'evm'), { name: 'Erna' });
  const twin = '0xd8da' + '0'.repeat(32) + '6045';
  assert.deepEqual(book.check(twin, 'evm'), { lookalike: { address: A, name: 'Erna' } });
  // sent there on purpose once: no warning any more
  book.used(twin, 'evm', 5);
  assert.equal(book.check(twin, 'evm').lookalike, undefined);
  assert.deepEqual(new AddressBook(store() as never).check(TWIN, 'evm', [{ address: A, name: 'Konto 2' }]), { lookalike: { address: A, name: 'Konto 2' } });
});

test('names: ENS and Basenames, unknown names, no answer, answers from outside the chain', async () => {
  const calls: string[] = [];
  const provider = (answer: (to: string) => string | Error) => (chainId: string) =>
    ({
      call: async (tx: { to: string }) => {
        calls.push(`${chainId}:${tx.to}`);
        const result = answer(tx.to);
        if (result instanceof Error) throw result;
        return result;
      },
      resolveName: async (name: string) => name,
      getNetwork: async () => ({ chainId: BigInt(chainId) }),
    }) as unknown as Provider;
  const coder = AbiCoder.defaultAbiCoder();
  const ens = (address: string) => coder.encode(['bytes', 'address'], [coder.encode(['address'], [address]), A]);
  assert.equal(await resolveName(' Vitalik.ETH ', provider(() => ens(A))), A);
  assert.equal(calls.pop(), `1:${ENS_RESOLVER}`);
  assert.equal(await resolveName('jesse.base.eth', provider(() => coder.encode(['address'], [A]))), A);
  assert.equal(calls.pop(), `8453:${BASENAMES_RESOLVER}`);
  await assert.rejects(resolveName('leer.eth', provider(() => ens(ZeroAddress))), /gibt es nicht/);
  await assert.rejects(resolveName('weg.eth', provider(() => Object.assign(new Error('reverted'), { code: 'CALL_EXCEPTION', data: '0x77209fe8' }))), /gibt es nicht/);
  await assert.rejects(resolveName('fern.xyz', provider(() => Object.assign(new Error('reverted'), { code: 'CALL_EXCEPTION', data: '0x556f1830' + '0'.repeat(64) }))), /außerhalb der Chain/);
  await assert.rejects(resolveName('netz.eth', provider(() => Object.assign(new Error('timeout'), { code: 'TIMEOUT' }))), /antwortet nicht/);
  await assert.rejects(resolveName('a b.eth', provider(() => ens(A))), /nicht erlaubt/);
  assert.equal(namehash('jesse.base.eth').length, 66);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HDNodeWallet, Mnemonic } from 'ethers';
import { Accounts, newPhrase, quizPlaces } from '../src/app/accounts.ts';
import { packKeys, unpackKeys } from '../src/app/vault-secret.ts';
import { exportPrivateKey, solanaFromMnemonic } from '../src/solana/keys.ts';

const PHRASE = 'test test test test test test test test test test test junk';
const at = (index: number) => HDNodeWallet.fromPhrase(PHRASE, undefined, `m/44'/60'/0'/0/${index}`);
const solanaAt = (index: number) => exportPrivateKey(solanaFromMnemonic(Mnemonic.fromPhrase(PHRASE), index));

function setup(secret: string) {
  const store = new Map<string, string>();
  const box = { secret, saves: 0 };
  const make = () => {
    const accounts = new Accounts({
      vault: { load: () => box.secret, save: (next: string) => ((box.secret = next), void box.saves++) },
      storage: { get: (key: string) => store.get(key), set: (key: string, value: string) => void store.set(key, value), remove: (key: string) => void store.delete(key) },
    } as never);
    accounts.read();
    return accounts;
  };
  return { box, store, make, accounts: make() };
}

test('vault: the old formats read as before, the new one keeps phrase and accounts', () => {
  const evm = at(0).privateKey;
  assert.deepEqual(unpackKeys(evm), { evm });
  assert.equal(packKeys({ evm }), evm);
  const old = `${evm}\nsolana:${solanaAt(0)}`;
  assert.equal(packKeys(unpackKeys(old)), old);
  const full = { evm, solana: solanaAt(0), phrase: PHRASE, phraseIndex: 0, accounts: [{ evm: at(1).privateKey, solana: solanaAt(1), index: 1 }, { evm: at(9).privateKey }] };
  assert.deepEqual(unpackKeys(packKeys(full)), full);
  // a damaged last line never costs the bot's key
  assert.deepEqual(unpackKeys(`${old}\nweitere:{kaputt`), { evm, solana: solanaAt(0) });
  assert.deepEqual(unpackKeys(`${old}\nweitere:{"accounts":[{"evm":"abc"},5]}`), { evm, solana: solanaAt(0) });
  assert.throws(() => packKeys({ evm, accounts: [{ evm: 'abc' }] }));
});

test('accounts: the bot account stays first, further ones come from the phrase like in MetaMask', () => {
  const { accounts, box, make } = setup(packKeys({ evm: at(0).privateKey, solana: solanaAt(0), phrase: PHRASE, phraseIndex: 0 }));
  assert.deepEqual(accounts.list().map((a) => [a.address, a.name, a.bot]), [[at(0).address, 'Bot-Konto', true]]);
  const second = accounts.addFromPhrase();
  assert.equal(second.address, at(1).address);
  assert.equal(second.name, 'Konto 2');
  assert.equal(second.solana, solanaFromMnemonic(Mnemonic.fromPhrase(PHRASE), 1).address);
  accounts.addFromPhrase();
  accounts.remove(at(1).address);
  // the number of a removed account below the highest is not used again by itself
  assert.equal(accounts.addFromPhrase().address, at(3).address);
  assert.equal(unpackKeys(box.secret).evm, at(0).privateKey, 'der Schlüssel des Bots bleibt');
  accounts.choose(at(3).address);
  accounts.rename(at(3).address, '  Mein   Sparkonto mit einem sehr langen Namen ');
  const again = make();
  assert.equal(again.active()!.address, at(3).address, 'die Wahl übersteht einen Neustart');
  assert.equal(again.active()!.name, 'Mein Sparkonto mit einem');
  again.remove(at(3).address);
  assert.equal(again.active()!.address, at(0).address, 'nach dem Entfernen wieder das Bot-Konto');
  assert.throws(() => again.remove(at(0).address), /Nur weitere Konten/);
});

test('accounts: by private key, no account twice, signing with an own sending order', async () => {
  const { accounts, box } = setup(at(0).privateKey);
  assert.equal(accounts.hasPhrase(), false);
  assert.throws(() => accounts.addFromPhrase(), /keine Seed-Phrase/);
  const added = accounts.addFromKey(at(5).privateKey.slice(2));
  assert.equal(added.address, at(5).address);
  assert.throws(() => accounts.addFromKey(at(5).privateKey), /schon in der App/);
  assert.throws(() => accounts.addFromKey(at(0).privateKey), /schon in der App/);
  assert.equal(accounts.signer(at(0).address), undefined, 'für das Bot-Konto unterschreibt die Engine');
  const signer = accounts.signer(at(5).address)!;
  assert.equal(signer.address, at(5).address);
  assert.equal(signer.sendLock('8453'), signer.sendLock('8453'));
  assert.notEqual(signer.sendLock('8453'), signer.sendLock('1'));
  assert.deepEqual(accounts.secretsOf(at(5).address), { evm: at(5).privateKey });
  assert.equal(box.saves, 1);
});

test('accounts: an account keeps its sending order when others come and go, and a changed vault is not written over', () => {
  const { accounts, box } = setup(at(0).privateKey);
  accounts.addFromKey(at(5).privateKey);
  const lock = accounts.signer(at(5).address)!.sendLock('1');
  // the Solana key was added elsewhere meanwhile: it must still be there after the next change
  box.secret = packKeys({ ...unpackKeys(box.secret), solana: solanaAt(0) });
  accounts.addFromKey(at(6).privateKey);
  assert.equal(unpackKeys(box.secret).solana, solanaAt(0));
  assert.equal(accounts.signer(at(5).address)!.sendLock('1'), lock);
  assert.deepEqual(accounts.list().map((account) => account.name), ['Bot-Konto', 'Konto 2', 'Konto 3']);
});

test('accounts: the phrase can be shown and forgotten, the accounts stay', () => {
  const { accounts, box } = setup(packKeys({ evm: at(0).privateKey, phrase: PHRASE, phraseIndex: 0 }));
  accounts.addFromPhrase();
  assert.equal(accounts.phrase(), PHRASE);
  accounts.forgetPhrase();
  assert.equal(accounts.phrase(), undefined);
  assert.equal(accounts.list().length, 2);
  assert.ok(!box.secret.includes('junk'));
});

test('a new phrase: twelve valid words, never the same, and three different places to ask for', () => {
  const phrases = new Set(Array.from({ length: 20 }, () => newPhrase()));
  assert.equal(phrases.size, 20);
  for (const phrase of phrases) {
    assert.equal(phrase.split(' ').length, 12);
    assert.ok(Mnemonic.isValidMnemonic(phrase));
  }
  for (let i = 0; i < 50; i++) {
    const places = quizPlaces(12);
    assert.equal(new Set(places).size, 3);
    assert.ok(places.every((place, k) => place >= 0 && place < 12 && (k === 0 || place > places[k - 1]!)));
  }
});

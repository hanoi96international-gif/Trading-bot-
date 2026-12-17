import assert from 'node:assert/strict';
import { test } from 'node:test';
import { x25519 } from '@noble/curves/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { deriveSymKey, open, parsePairingUri, payloadId, relayJwt, seal, topicOf } from '../src/walletconnect/crypto.ts';

// values made with @walletconnect/utils 2.26.2 and @walletconnect/relay-auth (deriveSymKey, hashKey, encrypt, signJWT)
const PRIV_A = '7111111111111111111111111111111111111111111111111111111111111111';
const PUB_B = '0faa684ed28867b97f4a6a2dee5df8ce974e76b7018e3f22a1c4cf2678570f20';
const SYM_KEY = '52fa802f4931ccabc06a2c14fa28e956cbf90736d287a59f45ccdc9592f6dc22';
const TOPIC = 'ac78d59153155a0b90fc23f2c9f9cd4952d0fa14403405263fb33e999b076087';
const SEALED = 'AKq7zN3u/wARIjNEVYvoH632RMEVxC7eXUp3EqX680puoHAiLF43pexc3/PevV3dpzmxYrsNkSGSpuaYugiAsP6Gwg==';
const MESSAGE = '{"id":1,"jsonrpc":"2.0","result":true}';
const JWT =
  'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJkaWQ6a2V5Ono2TWtnNDlOdFFSMkx5WVJEQ1FGSzR3MVZWSHFoeXBaU1NSbzdIc3l1TjdTVjd2NSIsInN1YiI6ImFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWJhYmFiYWIiLCJhdWQiOiJ3c3M6Ly9yZWxheS53YWxsZXRjb25uZWN0Lm9yZyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxNzAwMDg2NDAwfQ.vPxfNtGPpeKqt3OCG7lcZVvr5hXQbgYa2GslLiDEixzcwqRYRZFdQHRKgSbcM-3ltAnRpouRbl8TzmyPG0KUBA';

test('WalletConnect: session key, topic and envelope as the official libraries make them', () => {
  assert.equal(deriveSymKey(PRIV_A, PUB_B), SYM_KEY);
  // the other side gets the same key
  const pubA = bytesToHex(x25519.getPublicKey(hexToBytes(PRIV_A)));
  assert.equal(deriveSymKey('2'.repeat(64), pubA), SYM_KEY);
  assert.equal(topicOf(SYM_KEY), TOPIC);
  assert.equal(seal(SYM_KEY, MESSAGE, hexToBytes('aabbccddeeff001122334455')), SEALED);
  assert.equal(open(SYM_KEY, SEALED), MESSAGE);
  // a random nonce opens as well, a wrong key does not
  assert.equal(open(SYM_KEY, seal(SYM_KEY, 'hallo')), 'hallo');
  assert.throws(() => open(TOPIC, SEALED));
});

test('WalletConnect: JWT for the relay as relay-auth signs it', () => {
  assert.equal(relayJwt('3'.repeat(64), 'wss://relay.walletconnect.org', 1_700_000_000, 'ab'.repeat(32)), JWT);
});

test('WalletConnect: pairing links as pages show them', () => {
  const topic = 'a'.repeat(64);
  const key = 'b'.repeat(64);
  const plain = `wc:${topic}@2?relay-protocol=irn&symKey=${key}&expiryTimestamp=1800000000&methods=wc_sessionAuthenticate`;
  assert.deepEqual(parsePairingUri(plain), {
    topic,
    symKey: key,
    relayProtocol: 'irn',
    expiryTimestamp: 1_800_000_000,
    methods: ['wc_sessionAuthenticate'],
  });
  // the deep link of a wallet app with the link inside, and the "wc://" form
  assert.equal(parsePairingUri(`https://example.org/wc?uri=${encodeURIComponent(plain)}`).symKey, key);
  assert.equal(parsePairingUri(` wc://${topic}@2?symKey=${key.toUpperCase()}&relay-protocol=irn `).topic, topic);
  assert.throws(() => parsePairingUri('https://aero.xyz'), /kein WalletConnect-Link/);
  assert.throws(() => parsePairingUri(`wc:${topic}@1?bridge=x&key=y`), /Version 2/);
  assert.throws(() => parsePairingUri(`wc:${topic}@2?relay-protocol=irn`), /symKey/);
  // ids rise also within one millisecond
  const a = payloadId(1000);
  const b = payloadId(1000);
  assert.ok(b > a);
});

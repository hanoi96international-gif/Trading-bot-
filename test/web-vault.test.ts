import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { API_HOSTS, filterYields } from '../src/app/web-platform.ts';
import {
  VaultError,
  checkPassword,
  createVault,
  isVaultRecord,
  newDeviceKey,
  openWithDeviceKey,
  openWithPassword,
  openWithPrf,
  withDeviceKey,
  withPasskey,
  withoutPasskey,
  withPassword,
  withSecret,
} from '../src/app/web-vault.ts';

// few rounds: the tests check the sealing, not the cost of PBKDF2
const ROUNDS = 1000;
const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

test('vault: a new vault opens with its password only, the secret is sealed', async () => {
  const open = await createVault('richtig-richtig', ROUNDS);
  assert.ok(isVaultRecord(open.record));
  assert.equal(open.secret, undefined);
  const withKey = await withSecret(open, KEY);
  assert.ok(!JSON.stringify(withKey.record).includes(KEY.slice(2)), 'nicht lesbar gespeichert');
  assert.equal((await openWithPassword(withKey.record, 'richtig-richtig')).secret, KEY);
  await assert.rejects(openWithPassword(withKey.record, 'falsch-falsch'), (error) => error instanceof VaultError && /stimmt nicht/.test(error.message));
  // cleared again
  const cleared = await withSecret(withKey, undefined);
  assert.equal((await openWithPassword(cleared.record, 'richtig-richtig')).secret, undefined);
});

test('vault: a passkey (PRF output) opens it too, a wrong one does not; a new password keeps the secret', async () => {
  const open = await withSecret(await createVault('erstes-passwort', ROUNDS), KEY);
  const prf = crypto.getRandomValues(new Uint8Array(32));
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const both = await withPasskey(open, 'cred-id', salt, prf);
  assert.equal((await openWithPrf(both.record, prf)).secret, KEY);
  await assert.rejects(openWithPrf(both.record, crypto.getRandomValues(new Uint8Array(32))), /passt nicht/);
  await assert.rejects(openWithPrf(open.record, prf), /kein Passkey/);
  const moved = await withPassword(both, 'zweites-passwort', ROUNDS);
  assert.equal((await openWithPassword(moved.record, 'zweites-passwort')).secret, KEY);
  await assert.rejects(openWithPassword(moved.record, 'erstes-passwort'), /stimmt nicht/);
  assert.equal((await openWithPrf(moved.record, prf)).secret, KEY, 'der Passkey bleibt gültig');
});

test('vault: sealed parts cannot be swapped (the purpose is bound to each)', async () => {
  const open = await withSecret(await createVault('passwort-123', ROUNDS), KEY);
  const swapped = { ...open.record, password: open.record.secret };
  await assert.rejects(openWithPassword(swapped, 'passwort-123'), /stimmt nicht/);
});

test('vault: password rules', () => {
  assert.throws(() => checkPassword('kurz', 'kurz'), /mindestens 8/);
  assert.throws(() => checkPassword('lang-genug', 'lang-genuG'), /nicht gleich/);
  checkPassword('lang-genug', 'lang-genug');
  assert.equal(isVaultRecord({ v: 2 }), false);
  assert.equal(isVaultRecord(null), false);
});

test('filterYields keeps what Yields.java keeps, with the fields the finders read', () => {
  const body = JSON.stringify({
    status: 'success',
    data: [
      { pool: 'lp', chain: 'Base', project: 'aero-slipstream', symbol: 'WETH-USDC', tvlUsd: 5000, apy: 12, exposure: 'multi', underlyingTokens: ['0x1', 2], other: 1, stablecoin: false },
      { pool: 'small', symbol: 'A-B', tvlUsd: 999, apy: 50, exposure: 'multi' },
      { pool: 'vault', symbol: 'USDC', tvlUsd: 100_000, apy: 4, exposure: 'single' },
      { pool: 'collateral', symbol: 'WETH', tvlUsd: 1e9, apy: 0, exposure: 'single' },
      { pool: 'small-vault', symbol: 'DAI', tvlUsd: 99_999, apy: 9, exposure: 'single' },
      { pool: 'odd', symbol: 'X-Y', tvlUsd: 1e6, apy: 1, exposure: 'something' },
      { pool: 'no-exposure', symbol: 'X-Y', tvlUsd: 1e6, apy: 1, apyMean30d: Number.NaN },
      { symbol: 'NO-ID', tvlUsd: 1e6 },
      'junk',
    ],
  });
  const pools = filterYields(body) as Record<string, unknown>[];
  assert.deepEqual(
    pools.map((pool) => pool.pool),
    ['lp', 'vault', 'no-exposure'],
  );
  assert.deepEqual(pools[0], {
    pool: 'lp',
    chain: 'Base',
    project: 'aero-slipstream',
    symbol: 'WETH-USDC',
    exposure: 'multi',
    tvlUsd: 5000,
    apy: 12,
    underlyingTokens: ['0x1'],
    stablecoin: false,
  });
  assert.equal(filterYields('{"status":"error"}').length, 0);
});

test('devices without PRF: the device key opens the vault, it cannot be read out, the password still opens it', async () => {
  const open = await withSecret(await createVault('richtig-lang', 1_000), '0xabc');
  const key = await newDeviceKey();
  assert.equal(key.extractable, false, 'der Geräte-Schlüssel ist nicht auslesbar');
  await assert.rejects(crypto.subtle.exportKey('raw', key));
  const withDevice = await withDeviceKey(open, 'cred-1', key);
  assert.equal(withDevice.record.device?.id, 'cred-1');
  assert.equal(withDevice.record.passkey, undefined);
  assert.ok(isVaultRecord(withDevice.record));
  assert.equal((await openWithDeviceKey(withDevice.record, key)).secret, '0xabc');
  assert.equal((await openWithPassword(withDevice.record, 'richtig-lang')).secret, '0xabc');
  // another device's key (or a new one after "Passwort vergessen") does not open it
  await assert.rejects(openWithDeviceKey(withDevice.record, await newDeviceKey()), VaultError);
  // a PRF passkey later replaces the device key, removing Face ID / Touch ID removes both
  const prf = await withPasskey(withDevice, 'cred-2', new Uint8Array(32), new Uint8Array(32).fill(7));
  assert.equal(prf.record.device, undefined);
  assert.equal(withoutPasskey(withDevice).record.device, undefined);
});

test('the web app asks the same services as the Android app, but those that allow no other page', () => {
  const java = (name: string) => readFileSync(new URL(`../android/app/src/main/java/de/aerobot/rebalancer/${name}.java`, import.meta.url), 'utf8');
  const http = java('Http');
  const list = http.slice(http.indexOf('API_HOSTS = '), http.indexOf('MAX_BODY'));
  const gateways = [...java('Gateways').matchAll(/static final String (IPFS|ARWEAVE) = "([^"]+)"/g)].map((match) => match[2]!);
  assert.equal(gateways.length, 2);
  const android = new Set([...[...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]!), ...gateways]);
  assert.ok(android.size > 20 && android.has('dlmm.datapi.meteora.ag'), [...android].join(' '));
  assert.deepEqual([...API_HOSTS].filter((host) => !android.has(host)), []);
  assert.deepEqual([...android].filter((host) => !API_HOSTS.has(host)).sort(), ['app.alandale.xyz', 'fables-proofs.s3.amazonaws.com', 'sol-explorer.pancakeswap.com', 'www.fables.fi']);
});

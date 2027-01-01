import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserStorage, typedAddress } from '../src/app/browser-ui.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { AllowedSites, siteDoubts, siteHost } from '../src/app/sites.ts';

test('sites: only the exact https host the user allowed, kept over a restart', () => {
  const storage = memoryStorage();
  const sites = new AllowedSites(storage);
  sites.allow('https://App.Example.org/swap?x=1', 5);
  sites.allow('https://app.example.org/other', 6);
  const again = new AllowedSites(storage);
  assert.deepEqual(again.all(), [{ host: 'app.example.org', at: 5 }]);
  assert.equal(again.has('https://app.example.org'), true);
  for (const other of ['https://example.org', 'https://evil.app.example.org', 'http://app.example.org', 'https://app.example.org:8443', 'https://app.example.org.evil.com', 'kein Link']) assert.equal(again.has(other), false, other);
  again.remove('app.example.org');
  assert.deepEqual(new AllowedSites(storage).all(), []);
});

test('sites: what is no public https page is refused', () => {
  for (const url of ['http://a.org', 'https://localhost', 'https://192.168.0.1', 'javascript:alert(1)', 'https://user@evil.org:444/']) assert.equal(siteHost(url), undefined, url);
  assert.equal(siteHost('https://рancake.xyz'), 'xn--ancake-9qf.xyz', 'kyrillisches р');
});

test('sites: names that only look like a known page', () => {
  const known = ['aero.xyz', 'app.uniswap.org', 'pancake.xyz', 'jup.ag'];
  assert.match(siteDoubts('app.unlswap.org', known)[0]!, /fast aus wie uniswap\.org/);
  assert.match(siteDoubts('uniswap.com', known)[0]!, /uniswap\.org/);
  assert.match(siteDoubts('uniswap-airdrop.net', known)[0]!, /uniswap\.org/);
  assert.match(siteDoubts('pancakee.xyz', known)[0]!, /pancake\.xyz/);
  // letters that look alike, and two that changed places
  for (const twin of ['uni5wap.org', 'un1swap.org', 'uniswvap.org', 'uniwsap.org', 'unisvvap.org', 'app.unisvvap.com']) assert.match(siteDoubts(twin, known)[0] ?? '', /uniswap\.org/, twin);
  for (const [twin, name] of [['a1anda1e.xyz', 'alandale.xyz'], ['aer0dr0me.com', 'aerodrome.finance']] as const) assert.match(siteDoubts(twin, ['app.alandale.xyz', 'aerodrome.finance'])[0] ?? '', new RegExp(name), twin);
  for (const other of ['uniwaps.org', 'unitrap.org', 'unisale.org', 'universwap.io']) assert.deepEqual(siteDoubts(other, known), [], other);
  assert.match(siteDoubts('xn--ancake-9qf.xyz', known)[0]!, /anderen Alphabet/);
  assert.deepEqual(siteDoubts('app.uniswap.org', known), []);
  assert.deepEqual(siteDoubts('info.uniswap.org', known), []);
  assert.deepEqual(siteDoubts('app.aave.com', known), []);
});

test('sites: the real pages of the first Aerodrome and Velodrome come with what happened there, one that copies them too', () => {
  const known = ['aero.xyz', 'aerodrome.finance', 'velodrome.finance'];
  for (const [host, name] of [['aerodrome.finance', 'aerodrome.finance'], ['app.velodrome.finance', 'velodrome.finance']] as const) {
    assert.deepEqual(siteDoubts(host, known), [`${name} war schon zweimal in den Händen von Betrügern (November 2023 und November 2025). Sieh dir jede Transaktion von dort genau an.`], host);
  }
  const copy = siteDoubts('aerodrorne.finance', known);
  assert.equal(copy.length, 1);
  assert.match(copy[0]!, /fast aus wie aerodrome\.finance/);
  assert.deepEqual(siteDoubts('notaerodrome.finance.example.org', []), []);
});

test('browser: typed addresses by the same rules as on Android (HostsTest.java)', () => {
  assert.equal(typedAddress(' aero.xyz '), 'https://aero.xyz/');
  assert.equal(typedAddress('http://Aero.xyz/swap?x=1#y'), 'https://aero.xyz/swap?x=1#y');
  assert.equal(typedAddress('https://a.org:443'), 'https://a.org/');
  assert.equal(typedAddress('рancake.xyz'), 'https://xn--ancake-9qf.xyz/');
  for (const no of ['', 'aero', 'aero swap', 'javascript:alert(1)', 'file:///etc/passwd', 'https://aero.xyz@evil.org/', 'https://a.org:8443/', '192.168.0.1', 'https://localhost/', 'data:text/html,x']) assert.equal(typedAddress(no), undefined, no);
});

test('browser: what is kept goes sealed to the phone, not into the usual storage', () => {
  const usual = memoryStorage();
  let sealed: string | undefined;
  const platform = { storage: usual, browserMemory: () => sealed, saveBrowserMemory: (text: string) => ((sealed = text), true) };
  new AllowedSites(browserStorage(platform as never)).allow('https://app.example.org/x', 5);
  assert.equal(usual.data.size, 0);
  assert.match(sealed!, /app\.example\.org/);
  assert.equal(new AllowedSites(browserStorage(platform as never)).has('https://app.example.org'), true);
  assert.throws(() => new AllowedSites(browserStorage({ ...platform, saveBrowserMemory: () => false } as never)).allow('https://b.org'), /nicht merken/);
});

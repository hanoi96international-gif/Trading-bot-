import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryStorage } from '../src/app/platform.ts';
import { AllowedSites, knownFraud, siteDoubts, siteHost } from '../src/app/sites.ts';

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
  assert.match(siteDoubts('xn--ancake-9qf.xyz', known)[0]!, /anderen Alphabet/);
  assert.deepEqual(siteDoubts('app.uniswap.org', known), []);
  assert.deepEqual(siteDoubts('info.uniswap.org', known), []);
  assert.deepEqual(siteDoubts('app.aave.com', known), []);
});

test('sites: the list of fraud pages', async () => {
  const answer = (body: object, status = 200) => async () => ({ status, body: JSON.stringify(body) });
  assert.equal(await knownFraud(answer({ code: 1, result: { phishing_site: 1 } }), 'https://a.org'), true);
  assert.equal(await knownFraud(answer({ code: 1, result: { phishing_site: 0 } }), 'https://a.org'), false);
  assert.equal(await knownFraud(answer({}, 503), 'https://a.org'), undefined);
  assert.equal(await knownFraud(undefined, 'https://a.org'), undefined);
});

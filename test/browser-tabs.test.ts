import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrowserView, openText } from '../src/app/browser-ui.ts';
import type { AppPlatform, BrowserState } from '../src/app/device.ts';
import { Questions } from '../src/app/questions.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('questions of two pages come one after the other, a no does not hold up the next', async () => {
  const questions = new Questions();
  const seen: string[] = [];
  const ask = (name: string, ms: number, yes: boolean) =>
    questions.ask(async () => {
      seen.push(`${name}?`);
      await wait(ms);
      seen.push(name);
      if (!yes) throw new Error('nein');
    });
  const results = await Promise.allSettled([ask('a', 20, false), ask('b', 1, true)]);
  assert.deepEqual(seen, ['a?', 'a', 'b?', 'b']);
  assert.deepEqual(results.map((result) => result.status), ['rejected', 'fulfilled']);
});

function browser() {
  const configs: Record<string, unknown>[] = [];
  const phone = { state: undefined as BrowserState | undefined, wallet: 'a', closed: 0 };
  const kept = new Map<string, string>();
  const platform = {
    storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) },
    openWalletBrowser: (config: string) => void configs.push(JSON.parse(config) as Record<string, unknown>),
    walletBrowser: () => phone.state,
    closeWalletBrowser: () => void phone.closed++,
  } as unknown as AppPlatform;
  const view = new BrowserView({
    platform,
    sites: () => [],
    names: () => [],
    known: () => true,
    account: () => 'Konto 1',
    wallet: () => phone.wallet,
    keys: () => undefined,
    confirm: async () => true,
    openDialog: () => undefined,
    closeDialog: () => undefined,
    toast: () => undefined,
    log: () => undefined,
    opened: () => undefined,
  });
  return { view, configs, phone };
}

test('a page opens in a tab of its own, one from the start page of a page in its place, and back needs no address', () => {
  const { view, configs, phone } = browser();
  view.open('https://aero.xyz/');
  assert.deepEqual([configs[0]!.url, configs[0]!.here, configs[0]!.renew], ['https://aero.xyz/', false, false]);
  phone.state = { tabs: 1, host: 'aero.xyz', title: '', asks: false };
  view.open('https://app.uniswap.org/', true);
  assert.deepEqual([configs[1]!.url, configs[1]!.here], ['https://app.uniswap.org/', true]);
  view.resume();
  assert.equal(configs[2]!.url, undefined);
  view.close();
  assert.equal(phone.closed, 1);
});

test('pages that are open load again only when the account or the keys changed meanwhile', () => {
  const { view, configs, phone } = browser();
  view.open('https://aero.xyz/');
  phone.state = { tabs: 2, host: 'aero.xyz', title: '', asks: false };
  view.resume();
  phone.wallet = 'b';
  view.resume();
  view.resume();
  // (closed and opened again: there is nothing that saw the old account)
  phone.state = undefined;
  phone.wallet = 'c';
  view.open('https://aero.xyz/');
  assert.deepEqual(configs.map((config) => config.renew), [false, false, true, false, false]);
});

test('what stands on the bar of the browser behind the app', () => {
  assert.equal(openText({ tabs: 1, host: 'aero.xyz', title: 'Aerodrome', asks: false }), 'Aerodrome');
  assert.equal(openText({ tabs: 1, host: 'aero.xyz', title: '', asks: false }), 'Die Seite ist noch offen');
  assert.equal(openText({ tabs: 3, host: 'aero.xyz', title: 'Aerodrome', asks: false }), '3 Tabs offen');
  assert.equal(openText({ tabs: 3, host: 'aero.xyz', title: 'Aerodrome', asks: true }), 'Möchte dich etwas fragen');
});

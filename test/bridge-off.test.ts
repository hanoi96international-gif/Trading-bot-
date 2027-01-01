// Relay switches chains off (1 January 2027: all of them, after an attack on its own money, then one after the other back on).
// The list is its real answer of 17:08 UTC that day, with 7 of the app's 15 chains off.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Bridge, BridgeError, type BridgeInput } from '../src/app/bridge.ts';
import { BridgeView } from '../src/app/bridge-ui.ts';
import { NATIVE, RelayClient, ownOff, parseChains } from '../src/app/relay.ts';
import { SolanaTrader } from '../src/app/solana-swap.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { isSilentService } from '../src/no-connection.ts';
import { NATIVE_SOL, TOKEN_PROGRAM, USDC_MINT } from '../src/solana/programs.ts';
import { type TinyElement, tiny, useTinyDom } from './helpers/tiny-dom.ts';

useTinyDom();

interface ChainJson {
  id: number;
  disabled: boolean;
  depositEnabled: boolean;
}
const REAL = JSON.parse(readFileSync(new URL('./fixtures/relay-chains-2027-01-01.json', import.meta.url), 'utf8')) as { chains: ChainJson[] };
/** The same answer with only these chains off. */
const withOff = (...off: number[]) => ({ chains: REAL.chains.map((chain) => ({ ...chain, disabled: off.includes(chain.id), depositEnabled: !off.includes(chain.id) })) });
const plain = (text: string) => text.replace(/\s/g, ' ');
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Relay as it answers: the list, and a refusal for a chain that is off. */
function relay(chains: () => unknown) {
  const asked: string[] = [];
  const client = new RelayClient(
    async ({ url }) => {
      const path = new URL(url).pathname;
      asked.push(path);
      if (path === '/chains') return { status: 200, body: JSON.stringify(chains()) };
      if (path === '/currencies/v2') return { status: 200, body: '[]' };
      return { status: 400, body: '{"message":"Chain Disabled","errorCode":"CHAIN_DISABLED","requestId":"0x1"}' };
    },
    () => undefined,
  );
  return { client, asked: (path: string) => asked.filter((each) => each === path).length };
}

test('the chains Relay has off are known as off; those of the app are named, the others are no matter', () => {
  const chains = parseChains(REAL);
  assert.deepEqual(ownOff(chains).map((chain) => chain.name).sort(), ['Arbitrum', 'BNB', 'Base', 'Ethereum', 'Polygon', 'Robinhood Chain', 'Solana']);
  assert.ok(chains.every((chain) => !chain.off || !chain.depositEnabled));
  const ink = chains.find((chain) => chain.id === '57073')!;
  assert.deepEqual([ink.off, ink.depositEnabled], [false, true]);
});

test('a bot sends nothing while many chains are off, and never to or from one that is; that is no failure of it', async () => {
  const silent = (text: RegExp) => (error: unknown) => isSilentService(error) && text.test((error as Error).message);
  const many = relay(() => REAL).client;
  await assert.rejects(many.checkCalm('10', '57073'), silent(/^Relay hat gerade 7 Chains abgeschaltet \(.*Base.*\): .* so lange nichts von selbst über Relay\.$/));
  const one = relay(() => withOff(8453, 33003)).client;
  await one.checkCalm('10', '57073');
  for (const [from, to] of [['8453', '10'], ['10', '8453']] as const) await assert.rejects(one.checkCalm(from, to), silent(/^Relay hat Base gerade abgeschaltet\.$/));
  await relay(() => withOff()).client.checkCalm('8453', '42161');
});

test('a quote for a chain that is off says so, counts as no answer, and the list is read again', async () => {
  const { client, asked } = relay(() => withOff());
  await client.chains();
  await client.chains();
  assert.equal(asked('/chains'), 1);
  const wallet = { requireEngine: () => ({ address: `0x${'11'.repeat(20)}` }), provider: () => ({ getBalance: async () => 10n ** 18n }), fees: async () => ({ tip: 0n, maxFee: 10n ** 7n }) } as unknown as WalletHome;
  const coin = (chainId: string) => ({ chainId, address: NATIVE, symbol: 'ETH', decimals: 18 });
  await assert.rejects(
    new Bridge(wallet, client).prepare({ from: coin('8453'), to: coin('57073'), amount: '0.1' } as BridgeInput),
    (error) => error instanceof BridgeError && isSilentService(error) && /^Relay hat eine der beiden Chains gerade abgeschaltet\./.test(error.message),
  );
  await client.chains();
  assert.equal(asked('/chains'), 2);
});

test('while chains are off the list is asked for every five minutes, else every half hour', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 0, 1, 17) });
  let off = true;
  const { client, asked } = relay(() => (off ? REAL : withOff()));
  await client.chains();
  await settleNow();
  t.mock.timers.tick(4 * 60_000);
  assert.equal(client.chainsFresh, true);
  t.mock.timers.tick(2 * 60_000);
  assert.equal(client.chainsFresh, false);
  off = false;
  await client.chains();
  await settleNow();
  t.mock.timers.tick(20 * 60_000);
  assert.equal(client.chainsFresh, true);
  t.mock.timers.tick(11 * 60_000);
  assert.equal(client.chainsFresh, false);
  assert.equal(asked('/chains'), 2);
});
const settleNow = () => new Promise((resolve) => setImmediate(resolve));

test('a swap on Solana, by hand or by a bot, does not go over Relay either while it has many chains off; the other sources stay', async () => {
  const quote = readFileSync(new URL('./fixtures/relay-quote-solana.json', import.meta.url), 'utf8');
  const user = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'; // (the one Relay made this quote for)
  const trader = (chains: () => { status: number; body: string }) => {
    const client = new RelayClient(async ({ url }) => (new URL(url).pathname === '/chains' ? chains() : { status: 200, body: quote }), () => undefined);
    const wallet = { address: user, tokens: { info: async () => new Map() }, rpc: { mintInfo: async () => ({ program: TOKEN_PROGRAM, decimals: 6 }) } };
    return new SolanaTrader(wallet as never, (async () => ({ status: 400, body: '{"error":"No routes found"}' })) as never, client as never, 1);
  };
  const sol = { mint: NATIVE_SOL, symbol: 'SOL', decimals: 9, amount: 10n ** 12n, uiAmount: 1000, accounts: [], verified: true };
  const plan = (chains: () => { status: number; body: string }) => trader(chains).prepare(sol as never, USDC_MINT, 10n ** 9n, 50);
  const list = (chains: unknown) => () => ({ status: 200, body: JSON.stringify(chains) });
  assert.deepEqual((await plan(list(withOff()))).quotes.map((each) => each.source), ['relay']);
  // (one chain off far from Solana is no reason, nor a list that does not come)
  assert.deepEqual((await plan(list(withOff(8453)))).quotes.map((each) => each.source), ['relay']);
  assert.deepEqual((await plan(() => ({ status: 503, body: '' }))).quotes.map((each) => each.source), ['relay']);
  await assert.rejects(plan(list(withOff(1, 8453, 42161))), (error) => isSilentService(error) && /Relay hat gerade 3 Chains abgeschaltet/.test((error as Error).message));
});

// ------------------------------------------------------------------ the page

function page(chains: () => unknown) {
  const { client, asked } = relay(chains);
  const toasts: string[] = [];
  const opened: string[] = [];
  let drawn = 0;
  const view = new BridgeView({
    bridge: { relay: client, solanaSide: undefined, evmAddress: undefined, balance: async () => undefined },
    history: { list: () => [], entries: [], all: () => [] },
    walletTokens: () => [],
    toast: (text: string) => toasts.push(text),
    openUrl: (url: string) => opened.push(url),
    changed: () => drawn++,
    receiverLines: () => [],
    busy: () => false,
    hasApiKey: () => true,
    keyProblem: () => undefined,
  } as never);
  const cards = (): TinyElement[] => view.page().filter(Boolean).map(tiny);
  return { view, client, asked, toasts, opened, cards, drawn: () => drawn };
}
const options = (select: TinyElement) => select.all('option').map((option) => `${plain(option.textContent)}${option.disabled || 'disabled' in option.attributes ? ' -' : ''}`);

test('the page says which chains are off and why, and shows them at the end of both lists, not to be chosen', async () => {
  let list: unknown = REAL;
  const { view, cards, toasts, drawn, asked, client } = page(() => list);
  cards();
  await settle();
  const note = cards().find((card) => card.classList.contains('relay-off'))!;
  const text = plain(note.textContent);
  assert.match(text, /^Relay hat gerade 7 Chains abgeschaltet: /);
  for (const name of ['Base', 'Ethereum', 'Arbitrum', 'BNB Chain', 'Polygon', 'Robinhood Chain', 'Solana']) assert.ok(text.includes(name), name);
  assert.match(text, /Warte mit der Bridge lieber/);
  const form = cards().find((card) => card.classList.contains('bridge-card'))!;
  const [from, to] = ['Von Chain', 'Nach Chain'].map((label) => options(form.all(`[aria-label=${label}]`)[0]!));
  assert.ok(from!.includes('Ink') && from!.includes('OP Mainnet'));
  assert.ok(from!.includes('Base (bei Relay gerade aus) -') && to!.includes('Base (bei Relay gerade aus) -') && to!.includes('Solana (bei Relay gerade aus) -'), to!.join());
  assert.ok(!from!.some((name) => name.startsWith('Solana')), 'von Solana sendet die App ohne Wallet dort nicht');
  assert.ok(!to!.some((name) => /Mythos|Elysium/.test(name)), 'tote Chains, die die App nicht hat, bleiben weg');

  // asked again by hand: still off, and nothing is drawn for it; then they are back
  await settle(); // (the tokens of both chains have come)
  const before = drawn();
  tiny(note.all('button').find((button) => button.textContent === 'Jetzt nachsehen')!).fire('click');
  await settle();
  assert.deepEqual([toasts.pop(), drawn()], ['Bei Relay sind noch 7 Chains aus.', before]);
  // tapped while the page reads the list on its own: one question, and one answer, however often
  const before2 = asked('/chains');
  client.forgetChains();
  void (view as unknown as { loadChains(force: boolean, quiet: boolean): Promise<void> }).loadChains(true, true);
  for (let i = 0; i < 3; i++) note.all('button')[0]!.fire('click');
  await settle();
  assert.deepEqual([toasts.splice(0), asked('/chains') - before2], [['Bei Relay sind noch 7 Chains aus.'], 1]);
  list = withOff();
  note.all('button')[0]!.fire('click');
  await settle();
  assert.equal(toasts.pop(), 'Bei Relay sind alle Chains wieder an.');
  assert.ok(drawn() > before);
  assert.ok(!cards().some((card) => card.classList.contains('relay-off')));
  const back = options(cards().find((card) => card.classList.contains('bridge-card'))!.all('[aria-label=Von Chain]')[0]!);
  assert.ok(back.includes('Base') && !back.some((name) => name.endsWith('-')));
});

test('one chain off is told without an alarm; with all of them off there is no form, only the reason', async () => {
  const one = page(() => withOff(8453));
  one.cards();
  await settle();
  const note = one.cards().find((card) => card.classList.contains('relay-off'))!;
  assert.match(plain(note.textContent), /^Relay hat gerade eine Chain abgeschaltet: Base\./);
  assert.doesNotMatch(note.textContent, /Warte mit der Bridge/);

  const all = page(() => withOff(...REAL.chains.map((chain) => chain.id)));
  all.cards();
  await settle();
  const cards = all.cards();
  assert.match(plain(cards.find((card) => card.classList.contains('relay-off'))!.textContent), /^Relay hat gerade alle Chains abgeschaltet: /);
  assert.ok(!cards.some((card) => card.classList.contains('bridge-card')));
});

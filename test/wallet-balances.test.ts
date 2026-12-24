// A token whose balance does not come is not an empty one: neither in the wallet's total nor for the arrivals.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Interface, getAddress } from 'ethers';
import { ERC20_ABI } from '../src/abis.ts';
import { IncomingWatch } from '../src/app/incoming.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { knownStables, knownTokens } from '../src/prices.ts';

const ME = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const USDC = getAddress(knownStables('8453')[0]!);
/** A token of a position, on no list. */
const OTHER = getAddress('0x00000000000000000000000000000000000000aa');
const iface = new Interface(ERC20_ABI);

/** A wallet on Base whose node answers with `held`; tokens in `mute` get no answer. */
function setup() {
  const held = new Map<string, bigint>([[USDC, 500_000_000n]]);
  const mute = new Set<string>();
  /** Tokens the node takes for empty addresses. */
  const none = new Set<string>();
  let asked = 0;
  const provider = {
    getBalance: async () => 10n ** 18n,
    call: async (tx: { to: string; data: string }) => {
      const to = getAddress(tx.to);
      const parsed = iface.parseTransaction({ data: tx.data })!;
      if (none.has(to)) return '0x';
      if (mute.has(to) || mute.has('all')) {
        if (parsed.name === 'balanceOf') asked += 1;
        throw new Error('HTTP 503');
      }
      const value = parsed.name === 'balanceOf' ? (held.get(to) ?? 0n) : parsed.name === 'decimals' ? 6n : 'TKN';
      return iface.encodeFunctionResult(parsed.fragment, [value]);
    },
  };
  const wallet = new WalletHome({ engine: () => ({ address: ME }) as never, settings: {} as never, contracts: {} as never, post: (async () => ({ status: 503, body: '' })) as never });
  Object.assign(wallet, { provider: () => provider, oracle: async () => ({ usd: async () => 1, learn: () => undefined }) });
  return { wallet, held, mute, none, asked: () => asked, read: (extra: string[] = []) => wallet.balances(['8453'], new Map([['8453', extra]])) };
}

const usdc = (balances: Awaited<ReturnType<WalletHome['balances']>>) => balances.tokens.find((token) => token.address === USDC)?.amount;

test('balances: a token that does not answer once keeps what it held, asked twice; one that is empty goes', async () => {
  const { read, held, mute, asked } = setup();
  assert.equal(usdc(await read()), 500_000_000n);
  mute.add(USDC);
  const silent = await read();
  assert.equal(usdc(silent), 500_000_000n);
  assert.equal(asked(), 2, 'einmal nachgefragt');
  assert.ok(silent.looked!.silent.has(`8453:${USDC.toLowerCase()}`) && !silent.looked!.answered.has(`8453:${USDC.toLowerCase()}`));
  mute.clear();
  held.set(USDC, 0n);
  const empty = await read();
  assert.equal(usdc(empty), undefined);
  assert.ok(empty.looked!.answered.has(`8453:${USDC.toLowerCase()}`));
  mute.add(USDC);
  assert.equal(usdc(await read()), undefined, 'ausgegebenes kommt nicht wieder');
});

test('balances: a node that only knows the gas coin did not read the wallet', async () => {
  const { read, mute } = setup();
  mute.add('all');
  const balances = await read();
  assert.deepEqual([balances.read, balances.failed.length, balances.tokens.length], [[], 1, 0]);
});

test('arrivals: a token that was silent, or whose position the app did not know yet, does not "arrive"', async () => {
  const { read, held, mute } = setup();
  const known = new Set(knownTokens('8453').map((token) => token.toLowerCase()));
  const watch = new IncomingWatch(memoryStorage(), ({ address }) => (address === undefined || known.has(address.toLowerCase()) ? 'always' : undefined));
  const sent = new Map([['8453', 7]]);
  let now = 1000;
  const look = async (extra?: string[]) => watch.compare(ME, await read(extra), sent, (now += 120_000)).map(({ token, amount }) => `${token.address === USDC ? 'USDC' : token.address === OTHER ? 'ANDERER' : 'ETH'} ${amount}`);
  // the very first look: the dollars do not answer, then they do
  mute.add(USDC);
  assert.deepEqual(await look(), []);
  mute.clear();
  assert.deepEqual(await look(), [], 'kein Eingang: Er war nur stumm');
  held.set(USDC, 533_000_000n);
  mute.add(USDC);
  assert.deepEqual(await look(), []);
  mute.clear();
  assert.deepEqual(await look(), ['USDC 33000000'], 'was wirklich kam, zählt danach');
  // a position's token: known, not known after a start of the app, known again
  held.set(OTHER, 900_000_000n);
  assert.deepEqual(await look([OTHER]), [], 'erster Blick');
  assert.deepEqual(await look(), []);
  assert.deepEqual(await look([OTHER]), []);
  assert.deepEqual(await look(), []);
  held.set(OTHER, 905_000_000n);
  assert.deepEqual(await look([OTHER]), ['ANDERER 5000000']);
  // all of it spent, then some comes
  held.set(OTHER, 0n);
  assert.deepEqual(await look([OTHER]), []);
  held.set(OTHER, 2_000_000n);
  assert.deepEqual(await look([OTHER]), ['ANDERER 2000000']);
});

test('balances: a node that once says "no such token" hides it for a while at most, and its return is no arrival', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { read, none } = setup();
  const watch = new IncomingWatch(memoryStorage(), () => 'always');
  const sent = new Map([['8453', 7]]);
  none.add(USDC);
  const first = await read();
  assert.equal(usdc(first), undefined);
  assert.deepEqual(watch.compare(ME, first, sent), []);
  none.clear();
  context.mock.timers.tick(31 * 60_000);
  const second = await read();
  assert.equal(usdc(second), 500_000_000n);
  assert.deepEqual(watch.compare(ME, second, sent), []);
});

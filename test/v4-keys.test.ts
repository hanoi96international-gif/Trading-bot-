// The keys of Uniswap V4 pools their position manager does not know (src/app/v4-keys.ts), with answers copied from KyberSwap,
// GeckoTerminal and X Layer on 31.12.2026.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ZeroAddress } from 'ethers';
import { V4Keys } from '../src/app/v4-keys.ts';
import { UniswapV4, pairKey, poolIdOf } from '../src/uniswap-v4.ts';

const REAL = JSON.parse(readFileSync(new URL('./fixtures/v4-schluessel.json', import.meta.url), 'utf8')) as {
  gecko: { data: { attributes: { address: string } }[] };
  kyber: { data: { address: string; tokens: { address: string }[] } };
  log: { address: string; topics: string[]; data: string };
  block: number;
  time: number;
};
const XENO = '0x69d144e18322b8e128c881f0947c76d4001fc9e9';
const ID = REAL.log.topics[1]!;
const KEY = pairKey(ZeroAddress, XENO, 0, 10, '0xe6962a9523ae386c231b195892f0c6cd478ae8ec');
const ROBINHOOD = REAL.kyber.data;

function world({ kyber, gecko, price = 1n, logs = true, born = REAL.time }: { kyber?: unknown; gecko?: unknown; price?: bigint; logs?: boolean; born?: number } = {}) {
  const asked: string[] = [];
  const answer = (body: unknown) => ({ status: body === undefined ? 503 : 200, body: JSON.stringify(body ?? {}) });
  const provider = {
    getBlock: async (tag: number | 'latest') => ({ number: tag === 'latest' ? REAL.block + 1_000 : tag, timestamp: born + (tag === 'latest' ? 1_000 : tag - REAL.block) }),
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
      asked.push('Chain');
      if (!logs) throw new Error('HTTP 503');
      return fromBlock <= REAL.block && REAL.block <= toBlock ? [REAL.log] : [];
    },
  };
  const v4 = { provider, slot0: async () => ({ sqrtPriceX96: price }), poolManager: async () => REAL.log.address } as unknown as UniswapV4;
  let now = 1_000_000;
  const keys = new V4Keys(
    async ({ url }) => {
      asked.push(url.includes('kyberswap') ? 'KyberSwap' : 'GeckoTerminal');
      return answer(url.includes('kyberswap') ? kyber : gecko);
    },
    (chainId) => (chainId === '999' ? undefined : v4),
    () => now,
  );
  return { keys, asked, later: (ms: number) => void (now += ms) };
}

test('KyberSwap names the parts of a key where it has Uniswap V4 pools; a list writes the wrapped coin for the native one', async () => {
  const { keys, asked } = world({ kyber: REAL.kyber });
  const tokens = ROBINHOOD.tokens.map(({ address }) => address) as [string, string];
  const key = (await keys.of('4663', ROBINHOOD.address, tokens))!;
  assert.deepEqual([poolIdOf(key), key.currency0, key.fee, key.tickSpacing, key.hooks.toLowerCase()], [ROBINHOOD.address, ZeroAddress, 8_388_608, 1, '0x987e330f00b79864a07fe81dfac344d0078abcc0']);
  assert.deepEqual(asked, ['KyberSwap']);
  // from now on the whole app knows it, without asking anybody
  const v4 = new UniswapV4({ positionManager: XENO, stateView: XENO, quoter: XENO, swapRouter: XENO }, {} as never);
  assert.deepEqual(await v4.poolKey(ROBINHOOD.address), key);
});

test('elsewhere the chain does, by the log of the creation; asked once, whoever asks', async () => {
  const { keys, asked } = world();
  const [first, second] = await Promise.all([keys.of('196', ID, [ZeroAddress, XENO], REAL.time * 1000), keys.of('196', ID)]);
  assert.deepEqual([first, second], [KEY, KEY]);
  assert.deepEqual(await keys.of('196', ID), KEY);
  assert.deepEqual(asked, ['Chain']);
});

test('where the source does not say when the pool began GeckoTerminal does', async () => {
  const { keys, asked } = world({ gecko: REAL.gecko });
  assert.deepEqual(await keys.of('196', ID), KEY);
  assert.deepEqual(asked, ['GeckoTerminal', 'Chain']);
});

test('a pool Uniswap has no price of is another DEX\'s: nobody is asked for its key', async () => {
  // (Calamari on Ink is built like Uniswap V4)
  const { keys, asked } = world({ price: 0n, kyber: REAL.kyber });
  assert.equal(await keys.of('4663', ROBINHOOD.address, [XENO, ZeroAddress], REAL.time * 1000), undefined);
  assert.equal(await keys.of('999', ID, undefined, REAL.time * 1000), undefined, 'kein Uniswap V4 auf der Chain');
  assert.deepEqual(asked, []);
});

test('no answer is asked for again after a minute, "there is none" after ten', async () => {
  const silent = world({ logs: false });
  const none = world({ born: REAL.time + 500_000 });
  for (const [at, look, again] of [[silent, 59_000, 60_000], [none, 599_000, 600_000]] as const) {
    assert.equal(await at.keys.of('196', ID, undefined, REAL.time * 1000 + (at === none ? 9e8 : 0)), undefined);
    const before = at.asked.length;
    at.later(look);
    await at.keys.of('196', ID, undefined, REAL.time * 1000);
    assert.equal(at.asked.length, before, 'zu früh wieder gefragt');
    at.later(again - look);
    await at.keys.of('196', ID, undefined, REAL.time * 1000);
    assert.ok(at.asked.length > before, 'nie wieder gefragt');
  }
});

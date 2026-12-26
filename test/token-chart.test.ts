import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApiRequest } from '../src/app/device.ts';
import { TokenCharts, chartChange, coinOf } from '../src/app/token-chart.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { WalletHome } from '../src/app/wallet-home.ts';

const WETH = '0x4200000000000000000000000000000000000006';
const FAKE = '0x1111111111111111111111111111111111111111';
const POOL = '0x2222222222222222222222222222222222222222';
const HOUR = 3_600_000;

test('token chart: the gas coin and listed coins by Hyperliquid, a token that only calls itself so by its own pool', async () => {
  assert.equal(coinOf({ chainId: '8453', symbol: 'ETH' }), 'ETH');
  assert.equal(coinOf({ chainId: '8453', address: WETH, symbol: 'WETH' }), 'ETH');
  assert.equal(coinOf({ chainId: '8453', address: FAKE, symbol: 'ETH' }), undefined);
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  const asked: ApiRequest[] = [];
  const charts = new TokenCharts(
    async (request) => {
      asked.push(request);
      if (request.url.includes('hyperliquid')) return { status: 200, body: JSON.stringify([3, 2, 1].map((ago) => ({ t: now - ago * HOUR, o: '100', h: '120', l: '90', c: String(100 + 10 * (3 - ago)), v: '1' }))) };
      if (request.url.includes('/tokens/')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: [{ attributes: { address: POOL, name: 'ETH / USDC', reserve_in_usd: '90000' }, relationships: { base_token: { data: { id: `base_${FAKE}` } }, quote_token: { data: { id: 'base_0x9' } } } }],
          }),
        };
      }
      return { status: 200, body: JSON.stringify({ data: { attributes: { ohlcv_list: [1, 2, 3].map((ago) => [(now - ago * HOUR) / 1000, 0.002 * ago, 0.002 * ago, 0.002 * ago, 0.002 * ago, 5]) } } }) };
    },
    () => WETH,
  );
  const eth = (await charts.of({ chainId: '8453', symbol: 'ETH' }, '24 h'))!;
  assert.equal(eth.source, 'Hyperliquid');
  assert.deepEqual(eth.points.map((point) => point[1]), [100, 110, 120]);
  assert.deepEqual(chartChange(eth), { from: 100, to: 120, share: 0.19999999999999996, low: 100, high: 120 });
  await charts.of({ chainId: '8453', symbol: 'ETH' }, '24 h');
  assert.equal(asked.length, 1, 'fünf Minuten gemerkt');
  const fake = (await charts.of({ chainId: '8453', address: FAKE, symbol: 'ETH' }, '24 h'))!;
  assert.match(fake.source, /GeckoTerminal, Pool ETH \/ USDC/);
  assert.deepEqual(fake.points.map((point) => point[1]), [0.006, 0.004, 0.002]);
});

test('token chart: no source, no line, and asked again later', async () => {
  const charts = new TokenCharts(async () => ({ status: 503, body: '' }), () => WETH);
  assert.equal(await charts.of({ chainId: '8453', symbol: 'ETH' }, '7 T'), undefined);
  assert.equal(await new TokenCharts(undefined, () => undefined).of({ chainId: '8453', symbol: 'ETH' }, '7 T'), undefined);
});

test('wallet: tokens the user got or added are remembered over a restart, for every account', () => {
  const storage = memoryStorage();
  const make = () => new WalletHome({ engine: () => undefined, settings: {} as never, contracts: {} as never, post: (async () => ({ status: 0, body: '' })) as never, storage });
  const first = make();
  first.remember('8453', FAKE);
  first.remember('8453', FAKE.toLowerCase());
  assert.deepEqual(make().ownTokens('8453'), [FAKE]);
  first.forget('8453', FAKE);
  assert.deepEqual(make().ownTokens('8453'), []);
});

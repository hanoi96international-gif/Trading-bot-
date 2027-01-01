import assert from 'node:assert/strict';
import test from 'node:test';
import type { SwapAggregator } from '../src/app/aggregator.ts';
import { DEFAULT_CONTRACTS } from '../src/app/settings.ts';
import { type SwapQuote, Trader, leadText, lostBySize } from '../src/app/trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { zapProblem } from '../src/app/zap.ts';
import { SendLock } from '../src/chain.ts';
import { isSilentService, silentCause } from '../src/no-connection.ts';

const TOKEN = '0x0dc6b79f3c3854e4d74514fd4d29be6c96beee39';
const TEN = 10n ** 18n;

/** Arc: gas is paid in USDC (18 decimals), there is no wrapped coin and no own pool; `price` of the token in dollars. */
function arc(price: number | undefined, amountOut: (amountIn: bigint) => bigint | undefined, aggregators?: SwapAggregator[]) {
  const asked: bigint[] = [];
  const kyber: SwapAggregator = {
    id: 'kyberswap',
    name: 'KyberSwap',
    supports: () => true,
    route: async (chainId, _in, _out, amountIn) => {
      asked.push(amountIn);
      const out = amountOut(amountIn);
      return out === undefined ? undefined : { aggregator: 'kyberswap', chainId, amountIn, amountOut: out, gas: 200_000n, sources: ['uniswapv3'], summary: {} };
    },
    build: async () => assert.fail('nichts wird gebaut'),
  };
  const provider = { getBalance: async () => 500n * TEN, getCode: async () => '0x' };
  const wallet = {
    requireEngine: () => ({ address: '0x000000000000000000000000000000000000dEaD', sendLock: () => new SendLock() }),
    provider: () => provider,
    oracle: async () => ({ gasWethAddress: undefined, stableAddresses: () => [], usd: async () => price }),
    token: async () => ({ symbol: 'syrupUSDC', decimals: 6 }),
    fees: async () => ({ tip: 0n, maxFee: 2n * 10n ** 10n }),
  } as unknown as WalletHome;
  return { asked, trader: new Trader(wallet, DEFAULT_CONTRACTS, aggregators ?? [kyber]) };
}

/** 100 whole coins for the token (6 decimals), as found on Arc on 30.12.2026: next to nothing in the pools. */
const thin = (amountIn: bigint) => (amountIn >= 100n * TEN ? 7_679_000n : (amountIn * 90n) / 100n / 10n ** 12n);
const request = { chainId: '5042', tokenIn: undefined, tokenOut: TOKEN, amount: '100', probe: true };

test('Tausch ohne Dollarkurs: Die App misst an einem kleinen Teil, was der Betrag kostet, und warnt', async () => {
  const world = arc(undefined, thin);
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual(world.asked, [100n * TEN, TEN]);
  assert.ok(plan.impact! > 0.91 && plan.impact! < 0.92, String(plan.impact));
  assert.match(plan.warnings[0]!, /^Du bekommst etwa 91 % weniger, als es für einen kleinen Betrag gäbe/);
  assert.match(plan.warnings[1]!, /^Den Dollarkurs von syrupUSDC kennt die App nicht/);
  assert.match(zapProblem(plan, plan.amountIn, 18)!, /brächte 91,5\s?% weniger, als es für einen kleinen Betrag gäbe/);
  // enough money there: only that the price is unknown
  const deep = await arc(undefined, (amountIn) => amountIn / 10n ** 12n).trader.prepareSwap(request);
  assert.equal(deep.impact, 0);
  assert.equal(deep.warnings.length, 1);
  assert.equal(zapProblem(deep, deep.amountIn, 18), undefined);
  // the small part has no answer: said is what is known
  const none = await arc(undefined, (amountIn) => (amountIn < 100n * TEN ? undefined : thin(amountIn))).trader.prepareSwap(request);
  assert.deepEqual([none.impact, none.unmeasured], [undefined, 'small']);
  assert.equal(none.warnings.length, 1);
  assert.match(zapProblem(none, none.amountIn, 18)!, /fehlt der Kurs, und was der Tausch kostet, lässt sich nicht nachrechnen/);
  assert.equal(deep.unmeasured, undefined);
});

test('Tausch ohne Dollarkurs: Ist ein Hundertstel zu wenig zum Vergleichen, misst ein Zehntel; schweigt der Dienst, steht das dabei', async () => {
  // a hundredth would bring less than 100 units: too coarse
  const coarse = arc(undefined, (amountIn) => (amountIn >= 100n * TEN ? 900n : amountIn / (10n ** 17n)));
  const plan = await coarse.trader.prepareSwap(request);
  assert.deepEqual(coarse.asked, [100n * TEN, TEN, 10n * TEN]);
  assert.ok(Math.abs(plan.impact! - 0.1) < 1e-9, String(plan.impact));
  assert.equal(plan.unmeasured, undefined);
  // the service answers the amount itself and then nothing more
  const world = arc(undefined, (amountIn) => {
    if (amountIn < 100n * TEN) throw new Error('KyberSwap antwortet nicht', silentCause());
    return thin(amountIn);
  });
  const quiet = await world.trader.prepareSwap(request);
  assert.deepEqual([quiet.impact, quiet.unmeasured], [undefined, 'silent']);
  // nobody answers at all: no "there is no way", but "no answer"
  const dead = arc(undefined, () => {
    throw new Error('KyberSwap antwortet nicht', silentCause());
  });
  await assert.rejects(dead.trader.prepareSwap(request), (error) => isSilentService(error));
  await assert.rejects(arc(1, () => undefined).trader.prepareSwap(request), (error) => !isSilentService(error));
});

test('Arc: Das Gas ist USDC und ein Dollar, damit warnt die App in Dollar, ohne zweite Frage', async () => {
  const world = arc(1.12, thin);
  const plan = await world.trader.prepareSwap(request);
  assert.deepEqual([plan.usdIn, plan.usdOut, plan.impact], [1, 1.12, undefined]);
  assert.equal(world.asked.length, 1);
  assert.match(plan.warnings.join(), /^Du bekommst etwa 91 % weniger Wert, als du gibst/);
  // nobody has a way: says so, not that there is a "WUSDC"
  await assert.rejects(arc(1, () => undefined).trader.prepareSwap(request), /Kein Weg für USDC → syrupUSDC auf Arc gefunden \(weder ein direkter Pool noch über KyberSwap\)/);
});

test('leadText: what the way taken brings more, without a number that says nothing', () => {
  const way = (label: string, amountOut: bigint) => ({ label, amountOut }) as SwapQuote;
  const best = way('KyberSwap', 1_100_000n);
  assert.equal(leadText(best, way('Uniswap V4', 1_000_000n), false, 6, undefined).replace(/\s%/, ' %'), ' (10 % mehr als Uniswap V4)');
  assert.match(leadText(best, way('Uniswap V4', 1_000_000n), false, 6, 100), /^ \(10,00\s\$ mehr als Uniswap V4\)$/);
  // a nearly empty pool in between: it read "14.735.451 % mehr"
  assert.equal(leadText(best, way('Über WETH', 7n), false, 6, undefined), ' (über Über WETH käme nicht einmal ein Zehntel davon an)');
  assert.equal(leadText(best, way('Über WETH', 1_100_000n), false, 6, undefined), ' (gleich viel wie Über WETH)');
});

test('lostBySize: what an amount brings less than its small part promises', () => {
  assert.equal(lostBySize(1000n, 900n, 10n, 10n), 0.1);
  assert.equal(lostBySize(1000n, 1000n, 10n, 10n), 0);
  assert.equal(lostBySize(1000n, 1100n, 10n, 10n), 0, 'mehr ist kein Verlust');
});

test('an offer asks for the ways while it looks at the wallet, and still says first what the wallet lacks', async () => {
  const world = arc(1, (amountIn) => amountIn / 10n ** 12n);
  const wallet = (world.trader as unknown as { wallet: { provider: () => { getBalance: () => Promise<bigint> } } }).wallet;
  const provider = wallet.provider();
  // the node answers only once the way was asked for: one after the other would wait for ever
  let held = 500n * TEN;
  provider.getBalance = async () => {
    for (let turns = 0; !world.asked.length; turns++) {
      assert.ok(turns < 50, 'der Weg wurde nicht gefragt, solange das Guthaben fehlt');
      await new Promise((resolve) => setImmediate(resolve));
    }
    return held;
  };
  assert.equal((await world.trader.prepareSwap({ ...request, probe: true })).quoteOut, 100_000_000n);
  held = TEN;
  await assert.rejects(world.trader.prepareSwap({ ...request, probe: false }), /So viel USDC hat die Wallet nicht/);
  // not even where nobody has a way
  const none = arc(1, () => undefined, undefined);
  (none.trader as unknown as { wallet: { provider: () => { getBalance: () => Promise<bigint> } } }).wallet.provider().getBalance = async () => TEN;
  await assert.rejects(none.trader.prepareSwap({ ...request, probe: false }), /So viel USDC hat die Wallet nicht/);
});

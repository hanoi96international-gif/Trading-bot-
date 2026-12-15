import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, id } from 'ethers';
import { PANCAKE_ROUTER_ABI, UNISWAP_POSITION_MANAGER_ABI, UNISWAP_ROUTER_ABI } from '../src/abis.ts';
import { FeeGrowthReader } from '../src/apr.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { AERO_ADAPTER, PANCAKE_V3_ADAPTER, UNISWAP_V3_ADAPTER, dexAdapter } from '../src/dex-adapter.ts';
import { dexChainIds, dexContracts } from '../src/dexes.ts';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const ME = '0x00000000000000000000000000000000000000c3';

test('DEX list: Aero on every app chain, Uniswap V3 with its own contracts per chain', () => {
  assert.equal(dexAdapter('aero'), AERO_ADAPTER);
  assert.equal(dexAdapter('uniswap-v3'), UNISWAP_V3_ADAPTER);
  assert.deepEqual(dexChainIds('uniswap-v3').sort(), ['1', '10', '130', '137', '42161', '43114', '4663', '56', '8453']);
  // Robinhood Chain: Uniswap's own deployment (not the address of the other chains)
  assert.equal(dexContracts('uniswap-v3', '4663')?.positionManager, '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3');
  assert.ok(dexChainIds('aero').includes('8453'));
  assert.equal(dexContracts('uniswap-v3', '8453')?.swapRouter, '0x2626664c2603336E57B271c5C0b26F421741e481');
  assert.equal(dexContracts('uniswap-v3', '42161')?.positionManager, '0xC36442b4a4522E871399CD717aBDD847Ab11FE88');
  assert.equal(dexContracts('uniswap-v3', '57073'), undefined);
});

test('Uniswap V3: mint by fee tier without start price, swap inside a multicall with deadline', () => {
  const npm = new Interface(UNISWAP_POSITION_MANAGER_ABI);
  const mint = npm.decodeFunctionData(
    'mint',
    UNISWAP_V3_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 500,
      tickLower: -100,
      tickUpper: 100,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  )[0];
  assert.equal(mint.fee, 500n);
  assert.equal(mint.tickLower, -100n);
  assert.equal(mint.deadline, 1234n);

  const router = new Interface(UNISWAP_ROUTER_ABI);
  const data = UNISWAP_V3_ADAPTER.swapData({
    tokenIn: A,
    tokenOut: B,
    key: 3000,
    recipient: ME,
    deadline: 999n,
    amountIn: 10n,
    amountOutMinimum: 9n,
  });
  const outer = router.parseTransaction({ data })!;
  assert.equal(outer.signature, 'multicall(uint256,bytes[])');
  assert.equal(outer.args[0], 999n, 'the deadline protects the swap');
  const inner = router.parseTransaction({ data: outer.args[1][0] })!;
  assert.equal(inner.name, 'exactInputSingle');
  assert.equal(inner.args[0].fee, 3000n);
  assert.equal(inner.args[0].amountOutMinimum, 9n);
  assert.equal(UNISWAP_V3_ADAPTER.gauges, false);
});

test('PancakeSwap V3: same contracts on Base, Ethereum, Arbitrum and BNB Chain, swap with the deadline in its parameters', async () => {
  assert.equal(dexAdapter('pancake-v3'), PANCAKE_V3_ADAPTER);
  assert.deepEqual(dexChainIds('pancake-v3').sort(), ['1', '42161', '56', '8453']);
  for (const chain of ['1', '8453', '42161', '56']) {
    assert.deepEqual(dexContracts('pancake-v3', chain), {
      positionManager: '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364',
      swapRouter: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
      quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
    });
  }
  assert.equal(dexContracts('pancake-v3', '10'), undefined);
  assert.equal(PANCAKE_V3_ADAPTER.gauges, false);

  const router = new Interface(PANCAKE_ROUTER_ABI);
  const data = PANCAKE_V3_ADAPTER.swapData({
    tokenIn: A,
    tokenOut: B,
    key: 2500,
    recipient: ME,
    deadline: 777n,
    amountIn: 10n,
    amountOutMinimum: 9n,
  });
  const call = router.parseTransaction({ data })!;
  assert.equal(call.name, 'exactInputSingle', 'no multicall: the V3 SwapRouter checks the deadline itself');
  assert.equal(call.args[0].fee, 2500n);
  assert.equal(call.args[0].deadline, 777n);
  assert.equal(call.args[0].amountOutMinimum, 9n);
  // mint as at Uniswap (same position manager)
  const npm = new Interface(UNISWAP_POSITION_MANAGER_ABI);
  const mintInput = {
    token0: A,
    token1: B,
    key: 2500,
    tickLower: -50,
    tickUpper: 50,
    amount0Desired: 5n,
    amount1Desired: 6n,
    amount0Min: 1n,
    amount1Min: 2n,
    recipient: ME,
    deadline: 1n,
  };
  assert.equal(npm.decodeFunctionData('mint', PANCAKE_V3_ADAPTER.mintData(mintInput))[0].fee, 2500n);
  // the four fee tiers of PancakeSwap (0.25 % instead of Uniswap's 0.3 %)
  const asked: number[] = [];
  const factory = { feeAmountTickSpacing: async (fee: number) => (asked.push(fee), fee === 100 ? 0n : 10n) };
  assert.deepEqual(await PANCAKE_V3_ADAPTER.keys(factory as never), [500, 2500, 10_000]);
  assert.deepEqual(asked, [100, 500, 2500, 10_000]);
});

test('fee APR of pools without tapes: from the growth of feeGrowthGlobal, only after 10 minutes', async () => {
  const coder = AbiCoder.defaultAbiCoder();
  const Q128 = 2n ** 128n;
  let growth0 = 0n;
  let growth1 = 2n ** 256n - Q128; // wraps around at the next step
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { data: string }[] };
      const data = params[0]!.data.slice(0, 10);
      const value =
        data === id('liquidity()').slice(0, 10)
          ? coder.encode(['uint128'], [1000n])
          : data === id('feeGrowthGlobal0X128()').slice(0, 10)
            ? coder.encode(['uint256'], [growth0])
            : coder.encode(['uint256'], [growth1]);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    1n,
  );
  let now = 1_000_000_000;
  const reader = new FeeGrowthReader(provider, () => now);
  try {
    const first = await reader.rates(A);
    assert.equal(first.liquidity, 1000);
    assert.equal(first.fees0PerSecond, undefined, 'no rate from a single sample');
    now += 5 * 60_000;
    growth0 += 300n * Q128;
    assert.equal((await reader.rates(A)).fees0PerSecond, undefined, 'not yet after 5 minutes');
    now += 5 * 60_000;
    growth0 += 300n * Q128;
    growth1 = 599n * Q128; // 600 per liquidity unit since the first sample, across the wrap
    const rates = await reader.rates(A);
    // 600 per unit of liquidity in 600 s, times 1000 active liquidity
    assert.ok(Math.abs(rates.fees0PerSecond! - 1000) < 1e-9, `fees0 ${rates.fees0PerSecond}`);
    assert.ok(Math.abs(rates.fees1PerSecond! - 1000) < 1e-9, `fees1 ${rates.fees1PerSecond}`);
    assert.equal(rates.feeWindow, 600);
    assert.equal(rates.stakedLiquidity, 0);
  } finally {
    provider.destroy();
  }
});

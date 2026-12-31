import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Contract, Interface, ZeroAddress, getAddress, id } from 'ethers';
import {
  ALGEBRA_POSITION_MANAGER_ABI,
  ALGEBRA_QUOTER_ABI,
  ALGEBRA_ROUTER_ABI,
  INTEGRAL_POSITION_MANAGER_ABI,
  INTEGRAL_QUOTER_ABI,
  INTEGRAL_ROUTER_ABI,
  NEST_QUOTER_ABI,
  PHARAOH_POSITION_MANAGER_ABI,
  PHARAOH_ROUTER_ABI,
  PANCAKE_ROUTER_ABI,
  SLIPSTREAM_QUOTER_ABI,
  UNISWAP_POSITION_MANAGER_ABI,
  UNISWAP_ROUTER_ABI,
} from '../src/abis.ts';
import { ClassicGaugeReader, FeeGrowthReader } from '../src/apr.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import {
  AERO_ADAPTER,
  BLACKHOLE_ADAPTER,
  COMMUNITY_V3_ADAPTER,
  HYPERSWAP_V3_ADAPTER,
  KITTENSWAP_ADAPTER,
  NEST_CL_ADAPTER,
  PROJECT_X_ADAPTER,
  CAMELOT_V3_ADAPTER,
  PANCAKE_V3_ADAPTER,
  PHARAOH_V3_ADAPTER,
  RAMSES_V3_ADAPTER,
  SUSHI_V3_ADAPTER,
  QUICKSWAP_V3_ADAPTER,
  THENA_ADAPTER,
  UNISWAP_V3_ADAPTER,
  UNKNOWN_KEY,
  UP_ADAPTER,
  dexAdapter,
  isV3Style,
} from '../src/dex-adapter.ts';
import {
  BOT_DEX_IDS,
  DEX_IDS,
  FEE_POOL_KEY,
  dexChainIds,
  dexContracts,
  dexInfo,
  farmingDex,
  hasFeePools,
  keyedByTickSpacing,
  onePoolPerPair,
} from '../src/dexes.ts';
import { keyLabel } from '../src/app/trader.ts';
import { botDex, findPool, finderPools, poolKeyOf } from '../src/pools.ts';
import { DEX_PROJECTS, lpShare } from '../src/pool-sources.ts';
import { SWAP_QUOTER_ADDRESS, SWAP_QUOTER_CODE } from '../src/swap-quoter.ts';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const ME = '0x00000000000000000000000000000000000000c3';

test('DEX list: Aero on every app chain, Uniswap V3 with its own contracts per chain', () => {
  assert.equal(dexAdapter('aero'), AERO_ADAPTER);
  assert.equal(dexAdapter('uniswap-v3'), UNISWAP_V3_ADAPTER);
  // (everywhere but on Mantle, where Uniswap has none)
  assert.deepEqual(dexChainIds('uniswap-v3').sort(), ['1', '10', '130', '137', '196', '42161', '43114', '4663', '5042', '56', '57073', '8453', '999']);
  assert.deepEqual(dexChainIds('uniswap-v4').sort(), dexChainIds('uniswap-v3').sort());
  // Robinhood Chain: Uniswap's own deployment (not the address of the other chains)
  assert.equal(dexContracts('uniswap-v3', '4663')?.positionManager, '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3');
  assert.ok(dexChainIds('aero').includes('8453'));
  assert.equal(dexContracts('uniswap-v3', '8453')?.swapRouter, '0x2626664c2603336E57B271c5C0b26F421741e481');
  assert.equal(dexContracts('uniswap-v3', '42161')?.positionManager, '0xC36442b4a4522E871399CD717aBDD847Ab11FE88');
  assert.equal(dexContracts('uniswap-v3', '5000'), undefined);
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

test('PancakeSwap V3: same contracts on Base, Ethereum, Arbitrum, BNB Chain and Robinhood Chain, swap with the deadline in its parameters', async () => {
  assert.equal(dexAdapter('pancake-v3'), PANCAKE_V3_ADAPTER);
  assert.deepEqual(dexChainIds('pancake-v3').sort(), ['1', '42161', '4663', '56', '8453']);
  // Robinhood Chain: the same contracts without a QuoterV2 (the app's own quoter) and without a MasterChef
  assert.deepEqual(dexContracts('pancake-v3', '4663'), {
    positionManager: '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364',
    swapRouter: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
    quoter: SWAP_QUOTER_ADDRESS,
  });
  // the MasterChef V3 and CAKE of each chain (checked on-chain 18.12.2026)
  const chefs: Record<string, [string, string]> = {
    '56': ['0x556B9306565093C855AEA9AE92A594704c2Cd59e', '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82'],
    '1': ['0x556B9306565093C855AEA9AE92A594704c2Cd59e', '0x152649eA73beAb28c5b49B26eb48f7EAD6d4c898'],
    '8453': ['0xC6A2Db661D5a5690172d8eB0a7DEA2d3008665A3', '0x3055913c90Fcc1A6CE9a358911721eEb942013A1'],
    '42161': ['0x5e09ACf80C0296740eC5d6F643005a4ef8DaA694', '0x1b896893dfc86bb67Cf57767298b9073D2c1bA2c'],
  };
  for (const chain of ['1', '8453', '42161', '56']) {
    assert.deepEqual(dexContracts('pancake-v3', chain), {
      positionManager: '0x46A15B0b27311cedF172AB29E4f4766fbE7F4364',
      swapRouter: '0x1b81D678ffb9C0263b24A97847620C99d213eB14',
      quoter: '0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997',
      masterChef: chefs[chain]![0],
      rewardToken: chefs[chain]![1],
    });
  }
  assert.equal(dexContracts('pancake-v3', '10'), undefined);
  // the farms are the MasterChef's (gaugeOf names it), not Aero's gauges
  assert.equal(PANCAKE_V3_ADAPTER.gauges, false);
  assert.equal(PANCAKE_V3_ADAPTER.masterChef, true);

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
      const { id: requestId, method, params } = JSON.parse(body) as { id: number; method: string; params: { data: string }[] };
      // a node without old blocks (the reader looks back first): it measures from now on
      if (method !== 'eth_call') return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, error: { code: -32000, message: 'header not found' } }) };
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

test('fee APR of pools without tapes: a sample of the past, so the rate comes with the second reading', async () => {
  const coder = AbiCoder.defaultAbiCoder();
  const Q128 = 2n ** 128n;
  // a chain of one block every 2 s; the node keeps the state of the last 30 minutes (900 blocks)
  const LATEST = 100_000;
  const timeOf = (number: number) => 1_700_000_000 + number * 2;
  const growthAt = (number: number) => BigInt(number) * Q128; // 1 per liquidity unit and block
  const asked: string[] = [];
  const block = (number: number) => ({
    number: `0x${number.toString(16)}`,
    hash: `0x${number.toString(16).padStart(64, '0')}`,
    parentHash: `0x${(number - 1).toString(16).padStart(64, '0')}`,
    timestamp: `0x${timeOf(number).toString(16)}`,
    nonce: '0x0000000000000000',
    difficulty: '0x0',
    gasLimit: '0x1c9c380',
    gasUsed: '0x0',
    miner: ZeroAddress,
    extraData: '0x',
    baseFeePerGas: '0x1',
    transactions: [],
  });
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] };
      const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result }) });
      if (method === 'eth_getBlockByNumber') {
        const tag = params[0] as string;
        return reply(block(tag === 'latest' ? LATEST : Number(tag)));
      }
      const tag = params[1] as string;
      const number = tag === 'latest' ? LATEST : Number(tag);
      asked.push(tag === 'latest' ? 'latest' : `${(LATEST - number) * 2} s`);
      if (LATEST - number > 900) return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, error: { code: -32000, message: 'missing trie node' } }) };
      const data = (params[0] as { data: string }).data.slice(0, 10);
      // Multicall3's getBlockNumber(): the block the call ran at
      if (data === id('getBlockNumber()').slice(0, 10)) return reply(coder.encode(['uint256'], [number]));
      const value = data === id('liquidity()').slice(0, 10) ? coder.encode(['uint128'], [1000n]) : coder.encode(['uint256'], [growthAt(number)]);
      return reply(value);
    },
    1n,
    { batchCalls: false },
  );
  let now = timeOf(LATEST) * 1000;
  const reader = new FeeGrowthReader(provider, () => now);
  try {
    const first = await reader.rates(A);
    assert.equal(first.fees0PerSecond, undefined, 'the first reading does not wait for the past');
    await reader.settled();
    // an hour back the node had no state any more, 20 minutes back it had
    assert.ok(asked.includes('3600 s') && asked.includes('1200 s'), asked.join(', '));
    now += 15_000;
    const rates = await reader.rates(A);
    // 1 per unit and block = 0.5 per second, times 1000 active liquidity (the reading is at the same block)
    assert.equal(rates.feeWindow, 1215);
    assert.ok(Math.abs(rates.fees0PerSecond! - (600 * 1000) / 1215) < 1e-6, `fees0 ${rates.fees0PerSecond}`);
    // the past is asked for once a run
    const before = asked.length;
    now += 60_000;
    await reader.rates(A);
    await reader.settled();
    assert.equal(asked.length - before, 3, 'liquidity and the fee growth of now');
  } finally {
    provider.destroy();
  }

  // a node that answers every block with its newest state (HyperEVM's RPCs): no past, the measuring starts now
  const newest = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, method, params } = JSON.parse(body) as { id: number; method: string; params: unknown[] };
      const reply = (result: unknown) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result }) });
      if (method === 'eth_getBlockByNumber') {
        const tag = params[0] as string;
        return reply(block(tag === 'latest' ? LATEST : Number(tag)));
      }
      const data = (params[0] as { data: string }).data.slice(0, 10);
      if (data === id('getBlockNumber()').slice(0, 10)) return reply(coder.encode(['uint256'], [LATEST]));
      return reply(data === id('liquidity()').slice(0, 10) ? coder.encode(['uint128'], [1000n]) : coder.encode(['uint256'], [growthAt(LATEST)]));
    },
    1n,
    { batchCalls: false },
  );
  now = timeOf(LATEST) * 1000;
  const fooled = new FeeGrowthReader(newest, () => now);
  try {
    await fooled.rates(A);
    await fooled.settled();
    now += 15_000;
    const rates = await fooled.rates(A);
    assert.equal(rates.fees0PerSecond, undefined, 'the newest state as the past would give a fee APR of almost 0');
    assert.equal(rates.feeWindow, undefined);
  } finally {
    newest.destroy();
  }
});

test('Algebra (QuickSwap V3, Camelot V3): one pool per pair, mint and swap without fee, globalState as slot0', async () => {
  assert.equal(dexAdapter('quickswap-v3'), QUICKSWAP_V3_ADAPTER);
  assert.equal(dexAdapter('camelot-v3'), CAMELOT_V3_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('quickswap-v3') && BOT_DEX_IDS.includes('camelot-v3'));
  assert.deepEqual(dexChainIds('quickswap-v3'), ['137']);
  assert.deepEqual(dexChainIds('camelot-v3'), ['42161']);
  assert.ok(onePoolPerPair('camelot-v3') && !onePoolPerPair('uniswap-v3'));
  assert.equal(keyLabel('quickswap-v3', 0), 'dyn. Gebühr');
  assert.deepEqual(await QUICKSWAP_V3_ADAPTER.keys({} as never), [0]);
  assert.equal(QUICKSWAP_V3_ADAPTER.positionKey({ fee: 500n } as never), 0);
  // the pool finder matches a managed Algebra position whatever fee it shows
  const finder = [{ bot: 'camelot-v3', chainId: '42161', tokens: [A, B], fee: 3000 }];
  assert.ok(findPool(finder as never, { dex: 'camelot-v3', chainId: '42161', tokens: [A, B], fee: 0 }));

  const mint = new Interface(ALGEBRA_POSITION_MANAGER_ABI).parseTransaction({
    data: QUICKSWAP_V3_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 0,
      tickLower: -120,
      tickUpper: 60,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  })!;
  assert.equal(mint.signature, 'mint((address,address,int24,int24,uint256,uint256,uint256,uint256,address,uint256))');
  assert.equal(mint.args[0].tickLower, -120n);
  assert.equal(mint.args[0].deadline, 1234n);

  const swap = new Interface(ALGEBRA_ROUTER_ABI).parseTransaction({
    data: CAMELOT_V3_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 0, recipient: ME, deadline: 999n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.signature, 'exactInputSingle((address,address,address,uint256,uint256,uint256,uint160))');
  assert.equal(swap.args[0].deadline, 999n, 'the deadline protects the swap');
  assert.equal(swap.args[0].amountOutMinimum, 9n);
  assert.equal(swap.args[0].limitSqrtPrice, 0n);

  // a fake Algebra pool and quoter behind a provider: price 1 (sqrtPriceX96 = 2^96), tick 0, fee 0.05 %
  const coder = AbiCoder.defaultAbiCoder();
  const Q96 = 2n ** 96n;
  const quoter = new Interface(ALGEBRA_QUOTER_ABI);
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { data: string }[] };
      const data = params[0]!.data;
      const selector = data.slice(0, 10);
      let value: string;
      if (selector === id('globalState()').slice(0, 10)) value = coder.encode(['uint160', 'int24', 'uint16', 'uint16', 'uint16', 'uint8', 'bool'], [Q96, 0, 500, 0, 0, 0, true]);
      else if (selector === id('liquidity()').slice(0, 10)) value = coder.encode(['uint128'], [10n ** 24n]);
      else if (selector === id('totalFeeGrowth0Token()').slice(0, 10)) value = coder.encode(['uint256'], [7n]);
      else if (selector === quoter.getFunction('quoteExactInputSingle')!.selector) {
        // the output of an amount in a pool of constant price 0.98 after the fee (a marginal rate of 0.98)
        const amountIn = quoter.decodeFunctionData('quoteExactInputSingle', data)[2] as bigint;
        value = coder.encode(['uint256', 'uint16'], [(amountIn * 98n) / 100n, 500]);
      } else throw new Error(`unexpected call ${selector}`);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    1n,
    { batchCalls: false },
  );
  try {
    const pool = QUICKSWAP_V3_ADAPTER.pool(A, provider);
    const slot0 = await pool.slot0();
    assert.equal(slot0.sqrtPriceX96, Q96);
    assert.equal(slot0.tick, 0n);
    assert.equal(await pool.fee(), 500n);
    assert.equal(await pool.feeGrowthGlobal0X128(), 7n);
    const quote = await QUICKSWAP_V3_ADAPTER.quote(
      new Contract(B, ALGEBRA_QUOTER_ABI, provider),
      { pool: A, tokenIn: A, tokenOut: B, key: 0, amountIn: 10n ** 18n },
      ME,
    );
    assert.equal(quote.amountOut, 98n * 10n ** 16n);
    // marginal price before the fee: 0.98 / (1 - 0.0005) ≈ 0.98049 token1 per token0, so sqrtPrice ≈ 0.99020
    const sqrt = Number(quote.sqrtPriceX96After) / 2 ** 96;
    assert.ok(Math.abs(sqrt * sqrt - 0.98 / 0.9995) < 1e-4, `price after ${sqrt * sqrt}`);
  } finally {
    provider.destroy();
  }
});

test('Pharaoh V3: tick spacing as key, mint without start price, Aero-style swap, PHAR claimed at the position manager', async () => {
  assert.equal(dexAdapter('pharaoh-v3'), PHARAOH_V3_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('pharaoh-v3'));
  assert.deepEqual(dexChainIds('pharaoh-v3'), ['43114']);
  assert.ok(!onePoolPerPair('pharaoh-v3') && PHARAOH_V3_ADAPTER.dynamicFee && !PHARAOH_V3_ADAPTER.gauges);
  assert.equal(dexContracts('pharaoh-v3', '43114')!.rewardToken, '0x13A466998Ce03Db73aBc2d4DF3bBD845Ed1f28E7');
  assert.equal(keyLabel('pharaoh-v3', 10), 'CL10');
  assert.equal(PHARAOH_V3_ADAPTER.positionKey({ tickSpacing: 50n } as never), 50);
  // only the tick spacings the factory has a fee for
  const factory = { tickSpacingInitialFee: async (spacing: number) => (spacing === 10 || spacing === 100 ? 500n : 0n) };
  assert.deepEqual(await PHARAOH_V3_ADAPTER.keys(factory as never), [10, 100]);

  const mint = new Interface(PHARAOH_POSITION_MANAGER_ABI).parseTransaction({
    data: PHARAOH_V3_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 10,
      tickLower: -120,
      tickUpper: 60,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  })!;
  // the selector seen in the deployed position manager (0x6d70c415)
  assert.equal(mint.selector, '0x6d70c415');
  assert.equal(mint.args[0].tickSpacing, 10n);
  assert.equal(mint.args[0].deadline, 1234n);

  const swap = new Interface(PHARAOH_ROUTER_ABI).parseTransaction({
    data: PHARAOH_V3_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 10, recipient: ME, deadline: 999n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.selector, '0xa026383e', 'the SwapRouter of Pharaoh (and Aero) takes the tick spacing and a deadline');
  assert.equal(swap.args[0].tickSpacing, 10n);
  assert.equal(swap.args[0].deadline, 999n);

  const claim = new Interface(PHARAOH_POSITION_MANAGER_ABI).parseTransaction({ data: PHARAOH_V3_ADAPTER.positionRewards!.claimData(7n, [A]) })!;
  assert.equal(claim.selector, '0xf5f8d365');
  assert.equal(claim.args[0], 7n);
  assert.deepEqual([...claim.args[1]].map((token: string) => token.toLowerCase()), [A]);

  // DefiLlama's "CL 0.08%" names the fee of a Pharaoh pool, not a tick spacing
  assert.deepEqual(poolKeyOf('CL 0.08%'), { fee: 800 });
  // the finder knows the position's own pool only if the pair has one Pharaoh pool there
  const one = [{ bot: 'pharaoh-v3', chainId: '43114', tokens: [A, B], fee: 800 }];
  assert.ok(findPool(one as never, { dex: 'pharaoh-v3', chainId: '43114', tokens: [B, A], tickSpacing: 10 }));
  const two = [...one, { bot: 'pharaoh-v3', chainId: '43114', tokens: [A, B], fee: 100 }];
  assert.equal(findPool(two as never, { dex: 'pharaoh-v3', chainId: '43114', tokens: [A, B], tickSpacing: 10 }), undefined);
});

test('Ramses V3 (Robinhood Chain): Pharaoh without rewards, quotes by the own quoter placed in eth_call', async () => {
  assert.equal(dexAdapter('ramses-v3'), RAMSES_V3_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('ramses-v3'));
  assert.deepEqual(dexChainIds('ramses-v3'), ['999', '4663']);
  assert.ok(keyedByTickSpacing('ramses-v3') && !onePoolPerPair('ramses-v3') && RAMSES_V3_ADAPTER.dynamicFee && !RAMSES_V3_ADAPTER.gauges);
  // RAM rewards on HyperEVM; on Robinhood Chain no reward token (the rebalancer drops the rewards there) and a voter 0
  assert.equal(RAMSES_V3_ADAPTER.positionRewards?.symbol, 'RAM');
  assert.equal(dexInfo('ramses-v3').positionRewards, 'RAM');
  assert.equal(dexContracts('ramses-v3', '4663')!.rewardToken, undefined);
  assert.equal(dexContracts('ramses-v3', '999')!.rewardToken, '0x555570a286F15EbDFE42B66eDE2f724Aa1AB5555');
  const voterZero = {
    call: async (tx: { to: string; data: string }) => {
      const selector = tx.data.slice(0, 10);
      if (selector === new Interface(['function factory()']).getFunction('factory')!.selector) return AbiCoder.defaultAbiCoder().encode(['address'], [A]);
      if (selector === new Interface(['function voter()']).getFunction('voter')!.selector) return AbiCoder.defaultAbiCoder().encode(['address'], [ZeroAddress]);
      throw new Error(`unexpected call ${selector}`);
    },
  };
  assert.equal(await RAMSES_V3_ADAPTER.positionRewards!.gaugeOf(B, voterZero as never), ZeroAddress, 'no voter: no gauge');
  assert.equal(keyLabel('ramses-v3', 1), 'CL1');
  const contracts = dexContracts('ramses-v3', '4663')!;
  assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS);
  // mint and swap as at Pharaoh (selectors seen in the deployed position manager and router)
  assert.equal(RAMSES_V3_ADAPTER.mintData, PHARAOH_V3_ADAPTER.mintData);
  assert.equal(RAMSES_V3_ADAPTER.swapData, PHARAOH_V3_ADAPTER.swapData);
  // the code has the quote and the callback of a Uniswap V3 pool
  assert.ok(SWAP_QUOTER_CODE.includes(new Interface(['function quote(address,bool,uint256)']).getFunction('quote')!.selector.slice(2)));
  assert.ok(SWAP_QUOTER_CODE.includes('fa461e33'), 'uniswapV3SwapCallback');
  assert.ok(SWAP_QUOTER_CODE.includes('fa85398b'), 'hyperswapV3SwapCallback');

  // the quote: one eth_call with the code at the quoter's address, direction from the token order
  const POOL = '0x9896AF2F6fED9939aCc87637b973b6484E6619D8';
  const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
  const GLD = '0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e';
  const iface = new Interface(['function quote(address pool, bool zeroForOne, uint256 amountIn) returns (uint256 amountOut, uint160 sqrtPriceX96After)']);
  const calls: unknown[][] = [];
  const runner = {
    send: async (method: string, params: unknown[]) => {
      assert.equal(method, 'eth_call');
      calls.push(params);
      return iface.encodeFunctionResult('quote', [296434617886994100n, 4314292578080784263107485215637844n]);
    },
  };
  const quoter = new Contract(contracts.quoter, [], runner as never);
  const result = await RAMSES_V3_ADAPTER.quote(quoter, { pool: POOL, tokenIn: USDG, tokenOut: GLD, key: 1, amountIn: 100_000_000n }, ME);
  assert.deepEqual(result, { amountOut: 296434617886994100n, sqrtPriceX96After: 4314292578080784263107485215637844n });
  const [tx, block, override] = calls[0] as [{ to: string; from: string; data: string }, string, Record<string, { code: string }>];
  assert.equal(tx.to, SWAP_QUOTER_ADDRESS);
  assert.equal(tx.from, ME);
  assert.equal(block, 'latest');
  assert.equal(override[SWAP_QUOTER_ADDRESS]!.code, SWAP_QUOTER_CODE);
  const args = iface.decodeFunctionData('quote', tx.data);
  assert.equal(args[0], POOL);
  assert.equal(args[1], true, 'USDG is token0: zero for one');
  assert.equal(args[2], 100_000_000n);
  // a signer's provider answers too
  await RAMSES_V3_ADAPTER.quote(new Contract(contracts.quoter, [], { provider: runner } as never), { pool: POOL, tokenIn: GLD, tokenOut: USDG, key: 1, amountIn: 1n }, ME);
  assert.equal(iface.decodeFunctionData('quote', (calls[1]![0] as { data: string }).data)[1], false);

  // HyperEVM: the QuoterV2 of Ramses there (Pharaoh's quoteExactInputSingle with the tick spacing)
  const hyper = dexContracts('ramses-v3', '999')!;
  assert.notEqual(hyper.quoter, SWAP_QUOTER_ADDRESS);
  const pharaohQuoter = new Interface(PHARAOH_V3_ADAPTER.quoterAbi);
  const seen: string[] = [];
  const quoterRunner = {
    call: async (tx: { to: string; data: string }) => {
      seen.push(tx.to);
      const parsed = pharaohQuoter.parseTransaction({ data: tx.data })!;
      assert.equal(parsed.name, 'quoteExactInputSingle');
      assert.equal(parsed.args[0].tickSpacing, 5n);
      return pharaohQuoter.encodeFunctionResult('quoteExactInputSingle', [65_279_354n, 123n, 1, 100_000n]);
    },
  };
  const WHYPE = '0x5555555555555555555555555555555555555555';
  const USDC = '0xb88339CB7199b77E23DB6E890353E22632Ba630f';
  const quoted = await RAMSES_V3_ADAPTER.quote(new Contract(hyper.quoter, PHARAOH_V3_ADAPTER.quoterAbi, quoterRunner as never), { pool: POOL, tokenIn: WHYPE, tokenOut: USDC, key: 5, amountIn: 10n ** 18n }, ME);
  assert.deepEqual(quoted, { amountOut: 65_279_354n, sqrtPriceX96After: 123n });
  assert.equal(getAddress(seen[0]!), getAddress(hyper.quoter));
});

test('Project X and HyperSwap V3 (HyperEVM): Uniswap V3 copies with the first SwapRouter and the own quoter', async () => {
  for (const [dex, adapter, tiers] of [
    ['project-x', PROJECT_X_ADAPTER, [100, 500, 3000, 10000, 20000]],
    ['hyperswap-v3', HYPERSWAP_V3_ADAPTER, [100, 500, 3000, 10000]],
  ] as const) {
    assert.equal(dexAdapter(dex), adapter);
    assert.ok(BOT_DEX_IDS.includes(dex));
    assert.deepEqual(dexChainIds(dex), ['999']);
    assert.ok(!keyedByTickSpacing(dex) && !onePoolPerPair(dex) && !adapter.gauges && !adapter.dynamicFee && !adapter.positionRewards);
    const contracts = dexContracts(dex, '999')!;
    assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS, 'no quoter on the chain');
    // the first SwapRouter: exactInputSingle with the deadline in the parameters (selector 0x414bf389)
    const data = adapter.swapData({ tokenIn: A, tokenOut: B, key: 500, recipient: ME, deadline: 99n, amountIn: 5n, amountOutMinimum: 4n });
    assert.equal(data.slice(0, 10), '0x414bf389');
    // only the enabled tiers of the factory
    const factory = { feeAmountTickSpacing: async (fee: bigint | number) => (tiers.includes(Number(fee) as never) ? 10n : 0n) };
    assert.deepEqual(await adapter.keys(factory as never), [...tiers]);
    // the quote runs the app's code at the empty address
    const iface = new Interface(['function quote(address pool, bool zeroForOne, uint256 amountIn) returns (uint256 amountOut, uint160 sqrtPriceX96After)']);
    const calls: unknown[][] = [];
    const runner = { send: async (_method: string, params: unknown[]) => (calls.push(params), iface.encodeFunctionResult('quote', [7n, 8n])) };
    const result = await adapter.quote(new Contract(contracts.quoter, [], runner as never), { pool: A, tokenIn: B, tokenOut: A, key: 500, amountIn: 3n }, ME);
    assert.deepEqual(result, { amountOut: 7n, sqrtPriceX96After: 8n });
    assert.equal((calls[0]![2] as Record<string, { code: string }>)[SWAP_QUOTER_ADDRESS]!.code, SWAP_QUOTER_CODE);
  }
  assert.equal(dexInfo('project-x').url, 'https://www.prjx.com');
  assert.equal(dexInfo('hyperswap-v3').url, 'https://app.hyperswap.exchange');
  // DefiLlama's slugs of the pools on HyperEVM ("Hyperliquid L1"), Ramses there named "ramses-cl-v2"
  assert.equal(botDex({ project: 'project-x', chain: 'Hyperliquid L1', poolMeta: '0.05%' }), 'project-x');
  assert.equal(botDex({ project: 'hyperswap-v3', chain: 'Hyperliquid L1', poolMeta: '0.3%' }), 'hyperswap-v3');
  assert.equal(botDex({ project: 'ramses-cl-v2', chain: 'Hyperliquid L1', poolMeta: 'CL 0.15%' }), 'ramses-v3');
  assert.equal(botDex({ project: 'ramses-cl-v2', chain: 'Arbitrum', poolMeta: 'CL 0.15%' }), undefined, 'no contracts there');
});

test('SushiSwap V3 on Robinhood Chain has no quoter: the app\'s own answers there, the chain\'s everywhere else', async () => {
  const there = dexContracts('sushi-v3', '4663')!;
  assert.deepEqual(there, { positionManager: '0x51d0e5188afe12d502e29D982d20C190e7816107', swapRouter: '0x1e406484F1F204b23cE84B9901C0171a738fd406', quoter: SWAP_QUOTER_ADDRESS });
  for (const chain of dexChainIds('sushi-v3')) if (chain !== '4663') assert.notEqual(dexContracts('sushi-v3', chain)!.quoter, SWAP_QUOTER_ADDRESS, chain);
  const own = new Interface(['function quote(address pool, bool zeroForOne, uint256 amountIn) returns (uint256 amountOut, uint160 sqrtPriceX96After)']);
  const chains = new Interface(['function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)']);
  const asked: string[] = [];
  const runner = {
    send: async (method: string, [tx, , override]: [{ to: string; data: string }, string, Record<string, { code: string }>]) => {
      asked.push(`${method} ${tx.to} ${override[SWAP_QUOTER_ADDRESS]!.code === SWAP_QUOTER_CODE ? 'mit Code' : 'ohne Code'} ${own.parseTransaction(tx)!.args.join()}`);
      return own.encodeFunctionResult('quote', [7n, 8n]);
    },
    call: async (tx: { to: string; data: string }) => {
      asked.push(`call ${tx.to}`);
      return chains.encodeFunctionResult('quoteExactInputSingle', [5n, 6n, 1, 1n]);
    },
    resolveName: async (name: string) => name,
  };
  const input = { pool: A, tokenIn: B, tokenOut: A, key: 3000, amountIn: 3n };
  const quote = (quoter: string) => SUSHI_V3_ADAPTER.quote(new Contract(quoter, SUSHI_V3_ADAPTER.quoterAbi, runner as never), input, ME);
  assert.deepEqual(await quote(there.quoter), { amountOut: 7n, sqrtPriceX96After: 8n });
  assert.deepEqual(await quote(dexContracts('sushi-v3', '8453')!.quoter), { amountOut: 5n, sqrtPriceX96After: 6n });
  assert.deepEqual(asked, [`eth_call ${SWAP_QUOTER_ADDRESS} mit Code ${getAddress(A)},${BigInt(B) < BigInt(A)},3`, `call ${dexContracts('sushi-v3', '8453')!.quoter}`]);
  // only the tiers its factory has there
  const tiers = { feeAmountTickSpacing: async (fee: bigint | number) => ([500, 3000, 10000].includes(Number(fee)) ? 10n : 0n) };
  assert.deepEqual(await SUSHI_V3_ADAPTER.keys(tiers as never), [500, 3000, 10000]);
});

test('CommunityV3 (Ethereum): Uniswap V3 as it is with the first SwapRouter, 25 fee tiers nobody can change, all fees to the liquidity', async () => {
  const contracts = dexContracts('community-v3', '1')!;
  assert.equal(dexAdapter('community-v3'), COMMUNITY_V3_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('community-v3') && isV3Style('community-v3'));
  assert.deepEqual(dexChainIds('community-v3'), ['1']);
  assert.ok(!keyedByTickSpacing('community-v3') && !onePoolPerPair('community-v3') && !COMMUNITY_V3_ADAPTER.gauges && !COMMUNITY_V3_ADAPTER.dynamicFee);
  // the tiers as the factory named them on 31.12.2026; it has no owner, so they are not asked for (a factory that throws)
  const tiers = await COMMUNITY_V3_ADAPTER.keys(new Proxy({}, { get: () => () => Promise.reject(new Error('gefragt')) }) as never);
  assert.equal(tiers.length, 25);
  assert.deepEqual([tiers[0], tiers[1], tiers[2], tiers[21], tiers.at(-1)], [100, 500, 1000, 20_000, 50_000]);
  assert.deepEqual([...tiers].sort((a, b) => a - b), tiers);
  // the first SwapRouter (exactInputSingle with the deadline in the parameters), the chain's own QuoterV2
  const data = COMMUNITY_V3_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 30_000, recipient: ME, deadline: 99n, amountIn: 5n, amountOutMinimum: 4n });
  assert.equal(data.slice(0, 10), '0x414bf389');
  assert.notEqual(contracts.quoter, SWAP_QUOTER_ADDRESS);
  // the names of DefiLlama and GeckoTerminal
  assert.equal(botDex({ project: 'communityv3', chain: 'Ethereum', poolMeta: '3%' }), 'community-v3');
  assert.equal(botDex({ project: 'communityv3', chain: 'Base', poolMeta: '3%' }), undefined, 'no contracts there');
  assert.equal(DEX_PROJECTS['community-v3'], 'communityv3');
  // no part of the fees for a protocol, unlike at Uniswap itself
  assert.equal(lpShare('community-v3', 3000, '1'), 1);
  assert.ok(lpShare('uniswap-v3', 3000, '1') < 1);
});

test('Algebra Integral (Blackhole, Thena): pools by deployer, mint, swap and quote with the deployer', async () => {
  const BLACKHOLE_CL200 = '0x5D433A94A4a2aA8f9AA34D8D15692Dc2E9960584';
  assert.equal(dexAdapter('blackhole-clmm'), BLACKHOLE_ADAPTER);
  assert.equal(dexAdapter('thena-integral'), THENA_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('blackhole-clmm') && BOT_DEX_IDS.includes('thena-integral'));
  assert.deepEqual(dexChainIds('blackhole-clmm'), ['43114']);
  assert.deepEqual(dexChainIds('thena-integral'), ['56']);
  assert.ok(farmingDex('blackhole-clmm') && farmingDex('thena-integral') && !farmingDex('aero') && !farmingDex('pharaoh-v3'));
  assert.equal(dexInfo('blackhole-clmm').farming, 'BLACK');
  assert.equal(dexInfo('thena-integral').farming, 'THE');
  // Blackhole: pools of custom deployers, one per tick spacing; Thena: the default pools, one per pair
  assert.ok(keyedByTickSpacing('blackhole-clmm') && !onePoolPerPair('blackhole-clmm'));
  assert.ok(onePoolPerPair('thena-integral') && !keyedByTickSpacing('thena-integral'));
  assert.deepEqual(await BLACKHOLE_ADAPTER.keys({} as never), [1, 50, 200]);
  // … and the fee pools of its own deployer (no farm, the fees go to the liquidity)
  const THENA_FEE = '0xF807462b5ce54A89e2F5B847D8281030eAfE241B';
  assert.deepEqual(await THENA_ADAPTER.keys({} as never), [0, FEE_POOL_KEY]);
  assert.ok(hasFeePools('thena-integral') && hasFeePools('kittenswap') && !hasFeePools('blackhole-clmm') && !hasFeePools('quickswap-v3'));
  assert.equal(THENA_ADAPTER.positionKey({ deployer: THENA_FEE.toLowerCase() } as never), FEE_POOL_KEY);
  assert.equal(keyLabel('thena-integral', FEE_POOL_KEY), 'ohne Farm, dyn. Gebühr');
  assert.equal(keyLabel('blackhole-clmm', 200), 'CL200');
  assert.equal(keyLabel('thena-integral', 0), 'dyn. Gebühr');
  assert.ok(!BLACKHOLE_ADAPTER.gauges && BLACKHOLE_ADAPTER.dynamicFee && THENA_ADAPTER.feePools && !THENA_ADAPTER.onePoolPerPair);
  assert.equal(BLACKHOLE_ADAPTER.positionKey({ deployer: BLACKHOLE_CL200.toLowerCase() } as never), 200);
  // a deployer the bot does not know (a new one): no pool for the bot
  assert.equal(BLACKHOLE_ADAPTER.positionKey({ deployer: A } as never), UNKNOWN_KEY);
  assert.equal(THENA_ADAPTER.positionKey({ deployer: A } as never), UNKNOWN_KEY);
  assert.equal(THENA_ADAPTER.positionKey({ deployer: ZeroAddress } as never), 0);
  assert.equal(BLACKHOLE_ADAPTER.positionKey({ deployer: ZeroAddress } as never), UNKNOWN_KEY);
  // the factory names a custom pool by deployer and pair, a default pool by pair
  const factory = {
    customPoolByPair: async (deployer: string, a: string, b: string) => (deployer === BLACKHOLE_CL200 && a === A && b === B ? ME : ZeroAddress),
    poolByPair: async (a: string, b: string) => (a === A && b === B ? ME : ZeroAddress),
  };
  assert.equal(await BLACKHOLE_ADAPTER.poolOf(factory as never, A, B, 200), getAddress(ME));
  assert.equal(await BLACKHOLE_ADAPTER.poolOf(factory as never, A, B, 50), ZeroAddress);
  assert.equal(await BLACKHOLE_ADAPTER.poolOf(factory as never, A, B, UNKNOWN_KEY), ZeroAddress);
  assert.equal(await THENA_ADAPTER.poolOf(factory as never, A, B, 0), getAddress(ME));
  assert.equal(await THENA_ADAPTER.poolOf(factory as never, A, B, FEE_POOL_KEY), ZeroAddress);

  const npm = new Interface(INTEGRAL_POSITION_MANAGER_ABI);
  const mint = npm.parseTransaction({
    data: BLACKHOLE_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 200,
      tickLower: -400,
      tickUpper: 200,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  })!;
  // the selector of the deployed position managers (mint with deployer, 0xfe3f3be7)
  assert.equal(mint.selector, '0xfe3f3be7');
  assert.equal(mint.args[0].deployer, BLACKHOLE_CL200);
  assert.equal(mint.args[0].tickLower, -400n);
  const thenaMint = npm.parseTransaction({
    data: THENA_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 0,
      tickLower: -60,
      tickUpper: 60,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  })!;
  assert.equal(thenaMint.args[0].deployer, ZeroAddress, 'default pools: deployer 0');
  assert.throws(() => THENA_ADAPTER.mintData({ ...thenaMint.args[0].toObject(), key: 200 } as never));

  const swap = new Interface(INTEGRAL_ROUTER_ABI).parseTransaction({
    data: BLACKHOLE_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 200, recipient: ME, deadline: 999n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.selector, '0x1679c792', 'exactInputSingle with deployer');
  assert.equal(swap.args[0].deployer, BLACKHOLE_CL200);
  assert.equal(swap.args[0].deadline, 999n);
  assert.equal(swap.args[0].amountOutMinimum, 9n);

  // a fake Integral pool and QuoterV2 behind a provider: globalState as slot0, the quote gives the price after
  const coder = AbiCoder.defaultAbiCoder();
  const Q96 = 2n ** 96n;
  const quoter = new Interface(INTEGRAL_QUOTER_ABI);
  assert.equal(quoter.getFunction('quoteExactInputSingle')!.selector, '0xe94764c4');
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { data: string }[] };
      const data = params[0]!.data;
      const selector = data.slice(0, 10);
      let value: string;
      if (selector === id('globalState()').slice(0, 10)) value = coder.encode(['uint160', 'int24', 'uint16', 'uint8', 'uint16', 'bool'], [Q96, 0, 450, 0, 1000, true]);
      else if (selector === id('fee()').slice(0, 10)) value = coder.encode(['uint16'], [500]);
      else if (selector === id('totalFeeGrowth1Token()').slice(0, 10)) value = coder.encode(['uint256'], [9n]);
      else if (selector === quoter.getFunction('quoteExactInputSingle')!.selector) {
        const params = quoter.decodeFunctionData('quoteExactInputSingle', data)[0];
        assert.equal(params.deployer, BLACKHOLE_CL200);
        value = coder.encode(
          ['uint256', 'uint256', 'uint160', 'uint32', 'uint256', 'uint16'],
          [(params.amountIn * 98n) / 100n, params.amountIn, (Q96 * 99n) / 100n, 1, 100_000, 500],
        );
      } else throw new Error(`unexpected call ${selector}`);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    1n,
    { batchCalls: false },
  );
  try {
    const pool = BLACKHOLE_ADAPTER.pool(A, provider);
    const slot0 = await pool.slot0();
    assert.equal(slot0.sqrtPriceX96, Q96);
    assert.equal(await pool.fee(), 500n, 'the fee of the next swap (dynamic)');
    assert.equal(await pool.feeGrowthGlobal1X128(), 9n);
    const quote = await BLACKHOLE_ADAPTER.quote(
      new Contract(B, INTEGRAL_QUOTER_ABI, provider),
      { pool: A, tokenIn: A, tokenOut: B, key: 200, amountIn: 10n ** 18n },
      ME,
    );
    assert.equal(quote.amountOut, 98n * 10n ** 16n);
    assert.equal(quote.sqrtPriceX96After, (Q96 * 99n) / 100n, 'the QuoterV2 tells the price after the swap');
  } finally {
    provider.destroy();
  }

  // the pool finder: Blackhole's "CL - 200" is the tick spacing, the position's pool is the one with it
  assert.deepEqual(poolKeyOf('CL - 200'), { tickSpacing: 200 });
  const finder = [
    { bot: 'blackhole-clmm', chainId: '43114', tokens: [A, B], tickSpacing: 1 },
    { bot: 'blackhole-clmm', chainId: '43114', tokens: [A, B], tickSpacing: 200 },
  ];
  assert.equal(findPool(finder as never, { dex: 'blackhole-clmm', chainId: '43114', tokens: [B, A], tickSpacing: 200 }), finder[1]);
  // Thena: the entries with rewards are the farm pools, those without the fee pools; the position's own is found
  // among them (or by its address)
  assert.equal(botDex({ project: 'thena-integral', chain: 'BSC', apyReward: 22.7 }), 'thena-integral');
  assert.equal(botDex({ project: 'thena-integral', chain: 'BSC', apyReward: null }), 'thena-integral');
  const thena = [
    { bot: 'thena-integral', chainId: '56', tokens: [A, B] },
    { bot: 'thena-integral', chainId: '56', tokens: [A, B], feePool: true, address: '0x00000000000000000000000000000000000000aa' },
  ];
  assert.equal(findPool(thena as never, { dex: 'thena-integral', chainId: '56', tokens: [A, B] }), thena[0]);
  assert.equal(findPool(thena as never, { dex: 'thena-integral', chainId: '56', tokens: [A, B], feePool: true }), thena[1]);
  assert.equal(findPool(thena as never, { dex: 'thena-integral', chainId: '56', tokens: [A, B], address: '0x00000000000000000000000000000000000000AA' }), thena[1]);
  assert.equal(botDex({ project: 'blackhole-clmm', chain: 'Avalanche', poolMeta: 'CL - 200' }), 'blackhole-clmm');
  assert.equal(botDex({ project: 'blackhole-clmm', chain: 'Base' }), undefined, 'only on Avalanche');
});

test('Nest CL (HyperEVM): mint and swap of Algebra 1.x, pools of Algebra Integral, a quote with the price after', async () => {
  assert.equal(dexAdapter('nest-cl'), NEST_CL_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('nest-cl'));
  assert.deepEqual(dexChainIds('nest-cl'), ['999']);
  assert.ok(onePoolPerPair('nest-cl') && !keyedByTickSpacing('nest-cl') && !farmingDex('nest-cl'));
  assert.equal(dexInfo('nest-cl').positionRewards, 'NEST');
  assert.equal(dexInfo('nest-cl').walletRewards, true);
  assert.equal(dexContracts('nest-cl', '999')?.rewardToken, '0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035');
  assert.ok(!NEST_CL_ADAPTER.gauges && NEST_CL_ADAPTER.dynamicFee && NEST_CL_ADAPTER.onePoolPerPair && !NEST_CL_ADAPTER.positionRewards);
  assert.deepEqual(await NEST_CL_ADAPTER.keys({} as never), [0]);
  assert.equal(NEST_CL_ADAPTER.positionKey({} as never), 0);
  assert.equal(keyLabel('nest-cl', 0), 'dyn. Gebühr');
  assert.equal(await NEST_CL_ADAPTER.poolOf({ poolByPair: async (a: string, b: string) => (a === A && b === B ? ME : ZeroAddress) } as never, A, B, 0), getAddress(ME));
  // the position manager and router of Algebra 1.x: no deployer (selectors of the deployed contracts)
  const mint = new Interface(ALGEBRA_POSITION_MANAGER_ABI).parseTransaction({
    data: NEST_CL_ADAPTER.mintData({
      token0: A,
      token1: B,
      key: 0,
      tickLower: -50,
      tickUpper: 50,
      amount0Desired: 5n,
      amount1Desired: 6n,
      amount0Min: 1n,
      amount1Min: 2n,
      recipient: ME,
      deadline: 1234n,
    }),
  })!;
  assert.equal(mint.selector, '0x9cc1a283');
  const swap = new Interface(ALGEBRA_ROUTER_ABI).parseTransaction({
    data: NEST_CL_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 0, recipient: ME, deadline: 999n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.selector, '0xbc651188');
  assert.equal(swap.args[0].amountOutMinimum, 9n);
  // a fake Integral pool and Nest's QuoterV2 (a struct without deployer) behind a provider
  const coder = AbiCoder.defaultAbiCoder();
  const Q96 = 2n ** 96n;
  const quoter = new Interface(NEST_QUOTER_ABI);
  assert.equal(quoter.getFunction('quoteExactInputSingle')!.selector, '0x5e5e6e0f');
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { data: string }[] };
      const data = params[0]!.data;
      const selector = data.slice(0, 10);
      let value: string;
      if (selector === id('globalState()').slice(0, 10)) value = coder.encode(['uint160', 'int24', 'uint16', 'uint8', 'uint16', 'bool'], [Q96, 0, 1120, 213, 1000, true]);
      else if (selector === id('fee()').slice(0, 10)) value = coder.encode(['uint16'], [1000]);
      else if (selector === quoter.getFunction('quoteExactInputSingle')!.selector) {
        const params = quoter.decodeFunctionData('quoteExactInputSingle', data)[0];
        assert.equal(params.tokenIn, getAddress(A));
        value = coder.encode(
          ['uint256', 'uint256', 'uint160', 'uint32', 'uint256', 'uint16'],
          [(params.amountIn * 97n) / 100n, params.amountIn, (Q96 * 98n) / 100n, 2, 90_000, 1000],
        );
      } else throw new Error(`unexpected call ${selector}`);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    999n,
    { batchCalls: false },
  );
  try {
    const pool = NEST_CL_ADAPTER.pool(A, provider);
    assert.equal((await pool.slot0()).sqrtPriceX96, Q96);
    assert.equal(await pool.fee(), 1000n, 'the plugin fee of the next swap, not the last one');
    const quote = await NEST_CL_ADAPTER.quote(new Contract(B, NEST_QUOTER_ABI, provider), { pool: A, tokenIn: A, tokenOut: B, key: 0, amountIn: 10n ** 18n }, ME);
    assert.equal(quote.amountOut, 97n * 10n ** 16n);
    assert.equal(quote.sqrtPriceX96After, (Q96 * 98n) / 100n);
  } finally {
    provider.destroy();
  }
  // the finder: DefiLlama's project nest-cl on HyperEVM
  assert.equal(botDex({ project: 'nest-cl', chain: 'Hyperliquid L1', poolMeta: '0.3%' }), 'nest-cl');
});

test('KittenSwap (HyperEVM): Algebra Integral with farms on the default pools, quotes through the own quoter', async () => {
  assert.equal(dexAdapter('kittenswap'), KITTENSWAP_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('kittenswap'));
  assert.deepEqual(dexChainIds('kittenswap'), ['999']);
  assert.ok(farmingDex('kittenswap') && onePoolPerPair('kittenswap') && !keyedByTickSpacing('kittenswap'));
  assert.equal(dexInfo('kittenswap').farming, 'KITTEN');
  const contracts = dexContracts('kittenswap', '999')!;
  assert.equal(contracts.rewardToken, '0x618275F8EFE54c2afa87bfB9F210A52F0fF89364');
  assert.equal(contracts.bonusRewardToken, '0x5555555555555555555555555555555555555555', 'WHYPE');
  assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS, 'no quoter on the chain');
  assert.ok(!KITTENSWAP_ADAPTER.gauges && KITTENSWAP_ADAPTER.dynamicFee && KITTENSWAP_ADAPTER.feePools);
  assert.deepEqual(await KITTENSWAP_ADAPTER.keys({} as never), [0, FEE_POOL_KEY]);
  assert.equal(KITTENSWAP_ADAPTER.positionKey({ deployer: '0xBA7E994915Fa95A534905DC9E2067d08Bb2b19e1' } as never), FEE_POOL_KEY);
  assert.equal(KITTENSWAP_ADAPTER.positionKey({ deployer: ZeroAddress } as never), 0);
  assert.equal(KITTENSWAP_ADAPTER.positionKey({ deployer: A } as never), UNKNOWN_KEY, "KittenSwap's pools of other deployers");
  assert.equal(keyLabel('kittenswap', 0), 'dyn. Gebühr');
  // mint and swap of Algebra Integral 1.2 with deployer 0 (selectors seen in the deployed position manager and router)
  const mintInput = { token0: A, token1: B, key: 0, tickLower: -60, tickUpper: 60, amount0Desired: 5n, amount1Desired: 6n, amount0Min: 1n, amount1Min: 2n, recipient: ME, deadline: 7n };
  const mint = new Interface(INTEGRAL_POSITION_MANAGER_ABI).parseTransaction({ data: KITTENSWAP_ADAPTER.mintData(mintInput) })!;
  assert.equal(mint.selector, '0xfe3f3be7');
  assert.equal(mint.args[0].deployer, ZeroAddress);
  assert.equal(KITTENSWAP_ADAPTER.mintData(mintInput), THENA_ADAPTER.mintData(mintInput));
  const swap = new Interface(INTEGRAL_ROUTER_ABI).parseTransaction({
    data: KITTENSWAP_ADAPTER.swapData({ tokenIn: A, tokenOut: B, key: 0, recipient: ME, deadline: 9n, amountIn: 10n, amountOutMinimum: 9n }),
  })!;
  assert.equal(swap.selector, '0x1679c792');
  assert.equal(swap.args[0].deployer, ZeroAddress);
  // the own quoter answers Algebra's callback and reads the price from globalState()
  assert.ok(SWAP_QUOTER_CODE.includes('2c8958f6'), 'algebraSwapCallback');
  assert.ok(SWAP_QUOTER_CODE.includes('676c6f62616c53746174652829'), 'globalState()');
  const iface = new Interface(['function quote(address pool, bool zeroForOne, uint256 amountIn) returns (uint256 amountOut, uint160 sqrtPriceX96After)']);
  const calls: unknown[][] = [];
  const runner = {
    send: async (method: string, params: unknown[]) => {
      assert.equal(method, 'eth_call');
      calls.push(params);
      return iface.encodeFunctionResult('quote', [66_064_027n, 644061096335511901987527n]);
    },
  };
  const POOL = '0x12Df9913E9E08453440e3C4B1aE73819160b513E';
  const WHYPE = '0x5555555555555555555555555555555555555555';
  const USDC = '0xb88339CB7199b77E23DB6E890353E22632Ba630f';
  const result = await KITTENSWAP_ADAPTER.quote(new Contract(contracts.quoter, [], runner as never), { pool: POOL, tokenIn: WHYPE, tokenOut: USDC, key: 0, amountIn: 10n ** 18n }, ME);
  assert.deepEqual(result, { amountOut: 66_064_027n, sqrtPriceX96After: 644061096335511901987527n });
  const [tx, , override] = calls[0] as [{ to: string; data: string }, string, Record<string, { code: string }>];
  assert.equal(tx.to, SWAP_QUOTER_ADDRESS);
  assert.equal(override[SWAP_QUOTER_ADDRESS]!.code, SWAP_QUOTER_CODE);
  assert.deepEqual([...iface.decodeFunctionData('quote', tx.data)], [POOL, true, 10n ** 18n]);
  // the finder: KittenSwap's farms, and its fee pools (no farm)
  assert.equal(botDex({ project: 'kittenswap-algebra', chain: 'Hyperliquid L1', poolMeta: 'Dynamic Fees, gauged', apyReward: 245 }), 'kittenswap');
  assert.equal(botDex({ project: 'kittenswap-algebra', chain: 'Hyperliquid L1', poolMeta: 'Dynamic Fees', apyReward: null }), 'kittenswap');
  const listed = finderPools([
    { pool: 'farm', chain: 'Hyperliquid L1', project: 'kittenswap-algebra', symbol: 'WHYPE-USDC', tvlUsd: 80_000, apy: 200, apyReward: 200, underlyingTokens: [WHYPE, USDC], poolMeta: 'Dynamic Fees, gauged' },
    { pool: 'fees', chain: 'Hyperliquid L1', project: 'kittenswap-algebra', symbol: 'WHYPE-USDC', tvlUsd: 1_059_084, apy: 57.3, apyBase: 57.3, apyReward: null, underlyingTokens: [WHYPE, USDC], poolMeta: 'Dynamic Fees' },
  ] as never);
  assert.deepEqual(listed.map((pool) => [pool.id, pool.bot, pool.feePool]), [['farm', 'kittenswap', undefined], ['fees', 'kittenswap', true]]);
});

test('up. (Robinhood Chain): the first Slipstream of Aero, tick spacing as key, quoter with the tick spacing, UP from the gauge', async () => {
  assert.equal(dexAdapter('up'), UP_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('up'));
  assert.deepEqual(dexChainIds('up'), ['4663']);
  assert.ok(keyedByTickSpacing('up') && UP_ADAPTER.gauges && UP_ADAPTER.classicGauges);
  assert.ok(!AERO_ADAPTER.classicGauges);
  assert.equal(dexInfo('up').gaugeReward, 'UP');
  assert.equal(dexContracts('up', '4663')!.rewardToken, '0x57C0E45cB534413D1C20A4240955d6bB250BB4F1');
  assert.equal(keyLabel('up', 100), 'CL100');
  assert.equal(botDex({ project: 'up', chain: 'Robinhood Chain' }), 'up');
  // the quoter of the first Slipstream: tickSpacing in the struct, the price after the swap in the answer
  const quoter = new Interface(SLIPSTREAM_QUOTER_ABI);
  let asked: { tickSpacing: bigint; amountIn: bigint } | undefined;
  const contract = {
    quoteExactInputSingle: {
      staticCall: async (params: { tickSpacing: number; amountIn: bigint }) => {
        const data = quoter.encodeFunctionData('quoteExactInputSingle', [{ ...params, tokenIn: A, tokenOut: B, sqrtPriceLimitX96: 0n }]);
        const parsed = quoter.parseTransaction({ data })!;
        asked = { tickSpacing: parsed.args[0].tickSpacing, amountIn: parsed.args[0].amountIn };
        return { amountOut: 99n, sqrtPriceX96After: 2n ** 96n, initializedTicksCrossed: 1, gasEstimate: 1n };
      },
    },
  };
  const quote = await UP_ADAPTER.quote(contract as never, { pool: A, tokenIn: A, tokenOut: B, key: 100, amountIn: 1000n }, ME);
  assert.deepEqual(asked, { tickSpacing: 100n, amountIn: 1000n });
  assert.deepEqual(quote, { amountOut: 99n, sqrtPriceX96After: 2n ** 96n });
});

test('classic gauges (up.): the reward rate counts only until the end of its period, the fees from feeGrowthGlobal', async () => {
  const coder = AbiCoder.defaultAbiCoder();
  let finish = 2_000_000_000n;
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { data: string }[] };
      const selector = params[0]!.data.slice(0, 10);
      const value =
        selector === id('stakedLiquidity()').slice(0, 10)
          ? coder.encode(['uint128'], [700n])
          : selector === id('liquidity()').slice(0, 10)
            ? coder.encode(['uint128'], [1000n])
            : selector === id('rewardRate()').slice(0, 10)
              ? coder.encode(['uint256'], [5n * 10n ** 17n])
              : selector === id('periodFinish()').slice(0, 10)
                ? coder.encode(['uint256'], [finish])
                : coder.encode(['uint256'], [0n]);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    1n,
    { batchCalls: false },
  );
  const now = 1_999_000_000_000;
  const reader = new ClassicGaugeReader(provider, () => now);
  try {
    const rates = await reader.rates(A, B);
    assert.equal(rates.stakedLiquidity, 700);
    assert.equal(rates.emissionsPerSecond, 5e17);
    assert.equal(rates.unstakedFee, 0);
    finish = 1_998_000_000n;
    assert.equal((await reader.rates(A, B)).emissionsPerSecond, 0, 'the period is over: nothing until the next one');
    assert.equal((await reader.rates(A, ZeroAddress)).emissionsPerSecond, undefined, 'no gauge');
  } finally {
    provider.destroy();
  }
});

test('every address of dexes.ts is a valid address (mixed case with the right checksum)', () => {
  for (const id of DEX_IDS) {
    for (const [chainId, contracts] of Object.entries(dexInfo(id).chains)) {
      for (const [name, value] of Object.entries(contracts ?? {})) {
        if (typeof value !== 'string' || !value.startsWith('0x') || value.length !== 42) continue;
        assert.doesNotThrow(() => getAddress(value), `${id} ${chainId} ${name}: ${value}`);
      }
    }
  }
});

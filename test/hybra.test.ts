import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, id } from 'ethers';
import { ClassicGaugeReader } from '../src/apr.ts';
import { PostRpcProvider } from '../src/app/platform.ts';
import { keyLabel } from '../src/app/trader.ts';
import { AERO_ADAPTER, HYBRA_ADAPTER, dexAdapter } from '../src/dex-adapter.ts';
import { BOT_DEX_IDS, dexChainIds, dexContracts, dexInfo, farmingDex, keyedByTickSpacing } from '../src/dexes.ts';
import {
  HybraGauges,
  REDEEM_TO_HYBR,
  asOwnerCall,
  callsAsOwner,
  claimData,
  depositData,
  hybraStakedPositions,
  redeemed,
  stakedInGauge,
  withdrawData,
} from '../src/hybra.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { MULTICALL3_CODE } from '../src/multicall3-code.ts';
import { HYBRA_REDEEM_SHARE, botDex, finderPools } from '../src/pools.ts';
import { SWAP_QUOTER_ADDRESS } from '../src/swap-quoter.ts';

const GAUGE = '0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C';
const POOL = '0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314';
const NPM = '0xcc9E3991360229Fd13694022b9456D371f1a2568';
const FACTORY = '0x32b9dA73215255d50D84FeB51540B75acC1324c2';
const OWNER = '0x950d1fEEcA9F43B0A62Ef9D8E6F01213F78cea39';
const coder = AbiCoder.defaultAbiCoder();
const aggregate3 = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const selector = (signature: string) => id(signature).slice(0, 10);

test('Hybra (HyperEVM): the first Slipstream of Aero with Blackhole gauges, the own quoter, HYBR as reward', () => {
  assert.equal(dexAdapter('hybra'), HYBRA_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('hybra'));
  assert.deepEqual(dexChainIds('hybra'), ['999']);
  assert.ok(keyedByTickSpacing('hybra') && !farmingDex('hybra'));
  assert.ok(HYBRA_ADAPTER.gauges && HYBRA_ADAPTER.classicGauges && HYBRA_ADAPTER.hybraGauges);
  assert.equal(dexInfo('hybra').gaugeReward, 'HYBR');
  const contracts = dexContracts('hybra', '999')!;
  assert.equal(contracts.positionManager, NPM);
  assert.equal(contracts.rewardToken, '0x067b0C72aa4C6Bd3BFEFfF443c536DCd6a25a9C8');
  assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS, 'no quoter on the chain');
  assert.equal(keyLabel('hybra', 50), 'CL50');
  // mint and swap as Aero's (12 mint fields with the start price; the router's struct with the tick spacing)
  const mintInput = {
    token0: '0x00000000000000000000000000000000000000a1',
    token1: '0x00000000000000000000000000000000000000b2',
    key: 50,
    tickLower: -100,
    tickUpper: 100,
    amount0Desired: 5n,
    amount1Desired: 6n,
    amount0Min: 1n,
    amount1Min: 2n,
    recipient: OWNER,
    deadline: 7n,
  };
  assert.equal(HYBRA_ADAPTER.mintData(mintInput), AERO_ADAPTER.mintData(mintInput));
  // the finder: DefiLlama's project, the rewards at what redeeming gives
  assert.equal(botDex({ project: 'hybra-v4', chain: 'Hyperliquid L1', poolMeta: 'Dynamic-fee CL', apyReward: 49 }), 'hybra');
  const [pool] = finderPools([
    {
      pool: 'ee0779c6-2f12-5f90-8cd9-b8b99ed116c3',
      chain: 'Hyperliquid L1',
      project: 'hybra-v4',
      symbol: 'WHYPE-USDC',
      tvlUsd: 31_304,
      apyBase: 0,
      apyReward: 50,
      apy: 50,
      apyMean30d: 60,
      poolMeta: 'Dynamic-fee CL',
      underlyingTokens: ['0x5555555555555555555555555555555555555555', '0xb88339CB7199b77E23DB6E890353E22632Ba630f'],
      exposure: 'multi',
    } as never,
  ]);
  assert.equal(HYBRA_REDEEM_SHARE, 0.8);
  assert.equal(pool?.bot, 'hybra');
  assert.equal(pool?.apyReward, 40);
  assert.equal(pool?.apy, 40);
  assert.equal(pool?.apyMean30d, 48);
});

test('Hybra: gauge calls redeem the rHYBR for HYBR, the GaugeManager claims, deposit like Aero', () => {
  const gauge = new Interface(['function withdraw(uint256 tokenId, uint8 redeemType)', 'function deposit(uint256 tokenId)']);
  assert.equal(REDEEM_TO_HYBR, 0);
  const withdraw = gauge.parseTransaction({ data: withdrawData(7n) })!;
  assert.equal(withdraw.selector, '0x903d4296', 'withdraw(uint256,uint8), seen in the deployed gauge');
  assert.deepEqual([...withdraw.args], [7n, 0n]);
  assert.equal(depositData(7n).slice(0, 10), '0xb6b55f25');
  const manager = new Interface(['function claimRewards(address _gauge, uint256[] _nftIds, uint8 _redeemType)']);
  const claim = manager.parseTransaction({ data: claimData(GAUGE, [7n, 8n]) })!;
  assert.deepEqual([claim.args[0], [...claim.args[1]], claim.args[2]], [GAUGE, [7n, 8n], 0n]);
  // 80 %, rounded down like RewardHYBR
  assert.equal(redeemed(10n ** 18n, 0.8), 8n * 10n ** 17n);
  assert.equal(redeemed(9n, 0.8), 7n);
});

test('Hybra: reads as the owner place Multicall3 at the owner for one eth_call', async () => {
  const [tx, tag, override] = asOwnerCall(OWNER, [{ to: GAUGE, data: '0x4d6ed8c4' }]) as [
    { from: string; to: string; data: string },
    string,
    Record<string, { code: string }>,
  ];
  assert.deepEqual([tx.from, tx.to, tag], [OWNER, OWNER, 'latest']);
  assert.equal(override[OWNER]!.code, MULTICALL3_CODE);
  const calls = aggregate3.decodeFunctionData('aggregate3', tx.data)[0] as { target: string; allowFailure: boolean; callData: string }[];
  assert.deepEqual(calls.map((call) => [call.target, call.allowFailure, call.callData]), [[GAUGE, true, '0x4d6ed8c4']]);
  const raw = {
    send: async () => aggregate3.encodeFunctionResult('aggregate3', [[[true, coder.encode(['uint256'], [5n])], [false, '0x']]]),
  };
  assert.deepEqual(await callsAsOwner(raw, OWNER, [{ to: GAUGE, data: '0x01' }, { to: GAUGE, data: '0x02' }]), [coder.encode(['uint256'], [5n]), undefined]);
});

/** Multicall3 batches (aggregate3 without the owner) answered by the function given. */
function multicall(answer: (to: string, data: string) => string | undefined) {
  return async (data: string) => {
    const calls = aggregate3.decodeFunctionData('aggregate3', data)[0] as { target: string; callData: string }[];
    return aggregate3.encodeFunctionResult('aggregate3', [
      calls.map((call) => {
        const value = answer(call.target, call.callData);
        return value === undefined ? [false, '0x'] : [true, value];
      }),
    ]);
  };
}

test('Hybra: staked positions of a wallet from the NFTs the gauges hold, asked as the wallet', async () => {
  const otherPool = '0x00000000000000000000000000000000000000f1';
  const held: Record<string, bigint[]> = { [GAUGE.toLowerCase()]: [174175n, 235691n, 235692n] };
  const call = multicall((to, data) => {
    const sel = data.slice(0, 10);
    if (to === FACTORY && sel === selector('allPoolsLength()')) return coder.encode(['uint256'], [2n]);
    if (to === FACTORY && sel === selector('allPools(uint256)')) return coder.encode(['address'], [BigInt(data.slice(10)) === 0n ? POOL : otherPool]);
    if (sel === selector('gauge()')) return coder.encode(['address'], [to === POOL ? GAUGE : ZeroAddress]);
    if (to === NPM && sel === selector('balanceOf(address)')) return coder.encode(['uint256'], [BigInt(held[`0x${data.slice(34).toLowerCase()}`]?.length ?? 0)]);
    if (to === NPM && sel === selector('tokenOfOwnerByIndex(address,uint256)')) {
      const [owner, index] = coder.decode(['address', 'uint256'], `0x${data.slice(10)}`) as unknown as [string, bigint];
      return coder.encode(['uint256'], [held[owner.toLowerCase()]![Number(index)]!]);
    }
    return undefined;
  });
  const asked: unknown[][] = [];
  const raw = {
    send: async (method: string, params: unknown[]) => {
      assert.equal(method, 'eth_call');
      asked.push(params);
      const [tx] = params as [{ data: string }];
      const calls = aggregate3.decodeFunctionData('aggregate3', tx.data)[0] as { callData: string }[];
      // only the wallet's own: 235691 and 235692 (174175 belongs to someone else: "Not Staked")
      return aggregate3.encodeFunctionResult('aggregate3', [
        calls.map((each) => {
          const tokenId = BigInt(`0x${each.callData.slice(10)}`);
          return tokenId === 174175n ? [false, '0x'] : [true, coder.encode(['uint256'], [tokenId])];
        }),
      ]);
    },
  };
  const memory = new Map<string, string[]>();
  const found = await hybraStakedPositions(call, raw, FACTORY, NPM, OWNER, memory);
  assert.deepEqual(found, [
    { pool: POOL, gauge: GAUGE, tokenId: 235691n },
    { pool: POOL, gauge: GAUGE, tokenId: 235692n },
  ]);
  assert.equal(asked.length, 1, 'one eth_call as the owner');
  assert.deepEqual(memory.get(FACTORY.toLowerCase()), [POOL, otherPool], 'the pool list is kept');
  assert.deepEqual(await stakedInGauge(call, raw, GAUGE, NPM, OWNER), [235691n, 235692n]);
});

test('Hybra: earned() from the wallet, "Not Staked" means another wallet, at the conversion rate of rHYBR', async () => {
  const RHYBR = '0x6879Db7E84c38E5f580B464d2F19e91e09f4Bc98';
  const MANAGER = '0x742CAA5bA7C92ca6CFeBfD0e73c21739b3b65d5e';
  const requests: { to: string; from?: string; data: string }[] = [];
  let busy = false;
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { to: string; from?: string; data: string }[] };
      const tx = params[0]!;
      requests.push(tx);
      const sel = tx.data.slice(0, 10);
      const reply = (result: string) => ({ status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result }) });
      if (sel === selector('earned(uint256)')) {
        if (busy) return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, error: { code: -32005, message: 'rate limited' } }) };
        if (tx.from?.toLowerCase() !== OWNER.toLowerCase()) {
          const data = new Interface(['function Error(string)']).encodeFunctionData('Error', ['Not Staked']);
          return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, error: { code: 3, message: 'execution reverted: Not Staked', data } }) };
        }
        return reply(coder.encode(['uint256'], [10n ** 18n]));
      }
      if (sel === selector('rHYBR()')) return reply(coder.encode(['address'], [RHYBR]));
      if (sel === selector('fixedConversionRate()')) return reply(coder.encode(['uint256'], [8000n]));
      if (sel === selector('DISTRIBUTION()')) return reply(coder.encode(['address'], [MANAGER]));
      return reply(coder.encode(['uint256'], [0n]));
    },
    999n,
    { batchCalls: false },
  );
  try {
    const gauges = new HybraGauges(provider);
    assert.equal(await gauges.earnedRaw(GAUGE, 235691n, OWNER), 10n ** 18n);
    assert.equal(await gauges.earned(GAUGE, 235691n, OWNER), 8n * 10n ** 17n);
    assert.equal(await gauges.stakedFor(GAUGE, 235691n, '0x00000000000000000000000000000000000000c3'), false);
    assert.equal(await gauges.redeemShare(GAUGE), 0.8);
    assert.equal(await gauges.manager(GAUGE), MANAGER);
    const before = requests.length;
    await gauges.redeemShare(GAUGE);
    await gauges.manager(GAUGE);
    assert.equal(requests.length, before, 'conversion rate and GaugeManager are kept');
    busy = true;
    await assert.rejects(gauges.stakedFor(GAUGE, 235691n, OWNER), 'a busy node does not say that the position is not staked');
  } finally {
    provider.destroy();
  }
});

test('Hybra: the reward rate and its period come from the pool, the emissions at the conversion rate, no fees unstaked', async () => {
  let finish = 2_000_000_000n;
  let unstakedFee = 0n;
  const asked: string[] = [];
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { to: string; data: string }[] };
      const { to, data } = params[0]!;
      const sel = data.slice(0, 10);
      if (sel === selector('rewardRate()') || sel === selector('periodFinish()')) asked.push(to);
      const value =
        sel === selector('stakedLiquidity()')
          ? coder.encode(['uint128'], [700n])
          : sel === selector('unstakedFee()')
            ? coder.encode(['uint24'], [unstakedFee])
            : sel === selector('rewardRate()')
              ? coder.encode(['uint256'], [5n * 10n ** 17n])
              : sel === selector('periodFinish()')
                ? coder.encode(['uint256'], [finish])
                : coder.encode(['uint256'], [0n]);
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: value }) };
    },
    999n,
    { batchCalls: false },
  );
  try {
    const reader = new ClassicGaugeReader(provider, () => 1_999_000_000_000, { redeemShare: async () => 0.8 });
    const rates = await reader.rates(POOL, GAUGE);
    assert.equal(rates.emissionsPerSecond, 4e17);
    assert.ok(asked.length && asked.every((to) => to.toLowerCase() === POOL.toLowerCase()), 'read at the pool (the gauge has no periodFinish())');
    assert.equal(rates.fees0PerSecond, undefined, 'fees measured like any pool while unstaked liquidity keeps some');
    finish = 1_998_000_000n;
    assert.equal((await reader.rates(POOL, GAUGE)).emissionsPerSecond, 0);
    // unstakedFee 100 % (all of Hybra's pools): unstaked positions earn no fees, known at once
    unstakedFee = 1_000_000n;
    const none = await new ClassicGaugeReader(provider, () => 1_999_000_000_000, { redeemShare: async () => 0.8 }).rates(POOL, GAUGE);
    assert.equal(none.fees0PerSecond, 0);
    assert.equal(none.fees1PerSecond, 0);
  } finally {
    provider.destroy();
  }
});

test('Hybra: Multicall3 is the code of its usual address', () => {
  assert.equal(MULTICALL3, '0xcA11bde05977b3631167028862bE2a173976CA11');
  assert.ok(MULTICALL3_CODE.startsWith('0x6080604052600436106100f3'));
  assert.ok(MULTICALL3_CODE.includes(selector('aggregate3((address,bool,bytes)[])').slice(2)));
});

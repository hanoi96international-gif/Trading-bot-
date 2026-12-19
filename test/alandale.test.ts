import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, getAddress, id } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { ALANDALE_ADAPTER, dexAdapter } from '../src/dex-adapter.ts';
import { BOT_DEX_IDS, dexChainIds, dexContracts, dexInfo, farmingDex, keyedByTickSpacing, onePoolPerPair } from '../src/dexes.ts';
import {
  ALANDALE_REWARDER,
  ALANDALE_SERVER,
  NEST_SERVER,
  NestRewards,
  claimCall,
  parseAlandaleClaim,
  rewardServer,
} from '../src/nest.ts';
import { type FinderPool, botDex, finderPools, nestPoolApr } from '../src/pools.ts';
import { SWAP_QUOTER_ADDRESS } from '../src/swap-quoter.ts';

const WALLET = '0x00000000000000000000000000000000000000aa';
const WETH = '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73';
const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const LUTE = '0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA';
// the shape of the server's answer (app.alandale.xyz/api/claim, 19.12.2026): strings, no wallet; values made up here
const SIGNATURE = `0x${'ab'.repeat(65)}`;
const ANSWER = { totalAmount: '884216570550188445039867', deadline: '1800090611', signature: SIGNATURE };

test('Alandale (Robinhood Chain): built like Nest, LUTE for the wallet, the app quotes itself', () => {
  assert.equal(dexAdapter('alandale'), ALANDALE_ADAPTER);
  assert.ok(BOT_DEX_IDS.includes('alandale'));
  assert.deepEqual(dexChainIds('alandale'), ['4663']);
  assert.ok(onePoolPerPair('alandale') && !keyedByTickSpacing('alandale') && !farmingDex('alandale'));
  const info = dexInfo('alandale');
  assert.equal(info.walletRewards, true);
  assert.equal(info.positionRewards, 'LUTE');
  assert.equal(info.url, 'https://app.alandale.xyz');
  const contracts = dexContracts('alandale', '4663')!;
  assert.equal(contracts.positionManager, '0xe62a5F67516dBDBA2Aa28b1512C8Ff44E42cB5c3');
  assert.equal(contracts.swapRouter, '0x8971d5A8F950F021e97583855925B021bfaE2b35');
  assert.equal(contracts.quoter, SWAP_QUOTER_ADDRESS);
  assert.equal(getAddress(contracts.rewardToken!), LUTE);
  // mint and router of Algebra 1.x (no deployer), like Nest: selectors found in the bytecode of both contracts
  const mint = ALANDALE_ADAPTER.mintData({
    token0: WETH,
    token1: USDG,
    key: 0,
    tickLower: -60,
    tickUpper: 60,
    amount0Desired: 1n,
    amount1Desired: 2n,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: WALLET,
    deadline: 9n,
  });
  assert.equal(mint.slice(0, 10), id('mint((address,address,int24,int24,uint256,uint256,uint256,uint256,address,uint256))').slice(0, 10));
  const swap = ALANDALE_ADAPTER.swapData({ tokenIn: LUTE, tokenOut: WETH, key: 0, recipient: WALLET, deadline: 9n, amountIn: 5n, amountOutMinimum: 1n });
  assert.equal(swap.slice(0, 10), id('exactInputSingle((address,address,address,uint256,uint256,uint256,uint160))').slice(0, 10));
  assert.equal(ALANDALE_ADAPTER.positionKey({} as never), 0);
});

test('Alandale: the server signs the wallet total; null is nothing to claim, the rest is refused', () => {
  assert.equal(rewardServer('alandale'), ALANDALE_SERVER);
  assert.equal(rewardServer('nest-cl'), NEST_SERVER);
  assert.equal(rewardServer('aero'), undefined);
  assert.equal(ALANDALE_SERVER.claimUrl(getAddress(WALLET)), `https://app.alandale.xyz/api/claim?address=${WALLET}`);
  assert.equal(ALANDALE_SERVER.rewarder, ALANDALE_REWARDER);
  assert.ok(!ALANDALE_SERVER.notices && !ALANDALE_SERVER.cors, 'no reports, no CORS (not in the web app)');
  assert.ok(NEST_SERVER.notices && NEST_SERVER.cors);
  const claim = parseAlandaleClaim(200, JSON.stringify(ANSWER))!;
  assert.equal(claim.total, 884216570550188445039867n);
  assert.equal(claim.deadline, 1800090611);
  assert.equal(claim.identifier, undefined);
  // the same GaugeRewarder as Nest's: claim(uint256,uint256,bytes) (an eth_call of a real wallet's claim went through)
  const data = claimCall(claim);
  assert.equal(data.slice(0, 10), '0x5eddd157');
  const args = new Interface(['function claim(uint256,uint256,bytes)']).decodeFunctionData('claim', data);
  assert.deepEqual([args[0], args[1], args[2]], [claim.total, 1800090611n, SIGNATURE]);
  assert.equal(parseAlandaleClaim(200, 'null'), undefined, 'a wallet without LUTE');
  assert.throws(() => parseAlandaleClaim(404, ''), /HTTP 404/, 'a moved API is no "nothing"');
  assert.throws(() => parseAlandaleClaim(200, '<html>'), /lesbare/);
  assert.throws(() => parseAlandaleClaim(200, JSON.stringify({ ...ANSWER, signature: '0x12' })), /unvollständig/);
  assert.throws(() => parseAlandaleClaim(200, JSON.stringify({ ...ANSWER, totalAmount: '-1' })), /unvollständig/);
});

test('Alandale: open LUTE = server total − claimed at its rewarder; its answers apart from Nest’s', async () => {
  const coder = AbiCoder.defaultAbiCoder();
  const claimed = 883978565108010488998970n;
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId, params } = JSON.parse(body) as { id: number; params: { to: string; data: string }[] };
      assert.equal(getAddress(params[0]!.to), ALANDALE_REWARDER);
      assert.equal(params[0]!.data.slice(0, 10), id('claimed(address)').slice(0, 10));
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: coder.encode(['uint256'], [claimed]) }) };
    },
    4663n,
    { batchCalls: false },
  );
  try {
    const urls: string[] = [];
    const get = async (url: string) => (urls.push(url), { status: 200, body: JSON.stringify(ANSWER) });
    const alandale = new NestRewards(provider, get, () => 1800000000_000, ALANDALE_SERVER);
    assert.equal(alandale.rewarder, ALANDALE_REWARDER);
    const owed = await alandale.owed(WALLET, true);
    assert.equal(owed.amount, 884216570550188445039867n - claimed);
    assert.ok(owed.claim, 'signature valid for days');
    assert.deepEqual(urls, [`https://app.alandale.xyz/api/claim?address=${WALLET}`]);
    // nothing is reported to Alandale's server
    assert.equal(await alandale.notify('add', `0x${'1'.repeat(64)}`, '4663'), false);
    assert.equal(urls.length, 1);
    // the answer is kept per server: forgetting Nest's leaves Alandale's
    new NestRewards(provider, get, () => 1800000000_000, NEST_SERVER).forget(WALLET);
    await alandale.owed(WALLET);
    assert.equal(urls.length, 1);
  } finally {
    provider.destroy();
  }
});

test('Alandale in the finder: DefiLlama "alandale-v3" is the bot’s DEX, its LUTE APR for the position card', () => {
  const row = {
    pool: 'aa262208-c77c-5877-9f46-a2ec7a3a4aea',
    project: 'alandale-v3',
    chain: 'Robinhood Chain',
    symbol: 'WETH-USDG',
    poolMeta: '0.006%',
    tvlUsd: 10_965,
    apyBase: 0,
    apyReward: 8.2999,
    rewardTokens: [LUTE],
    underlyingTokens: [WETH.toLowerCase(), USDG.toLowerCase()],
  };
  assert.equal(botDex(row), 'alandale');
  const pools = finderPools([row] as never) as FinderPool[];
  assert.equal(pools.length, 1);
  assert.equal(pools[0]!.bot, 'alandale');
  assert.equal(nestPoolApr(pools, '4663', [USDG, WETH], 'alandale'), 8.2999);
  assert.equal(nestPoolApr(pools, '4663', [USDG, WETH]), undefined, 'not a Nest pool');
});

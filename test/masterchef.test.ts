import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, getAddress } from 'ethers';
import { PostRpcProvider } from '../src/app/platform.ts';
import { UNISWAP_POSITION_MANAGER_ABI } from '../src/abis.ts';
import {
  CAKE_RATE_PRECISION,
  KNOWN_MASTERCHEFS,
  LM_POOL_ABI,
  MASTERCHEF_V3_ABI,
  MasterChef,
  PANCAKE_POOL_LM_ABI,
  chefGaugeOf,
  collectData,
  farmedPositions,
  harvestAndCollectData,
  harvestData,
  masterChefOfPool,
  stakeData,
  withdrawData,
} from '../src/masterchef.ts';
import { PANCAKE_MASTERCHEFS, dexContracts } from '../src/dexes.ts';

const CHEF = getAddress(PANCAKE_MASTERCHEFS['56']!.masterChef);
const NPM = getAddress(dexContracts('pancake-v3', '56')!.positionManager);
const POOL = getAddress('0x36696169C63e42cd08ce11f5deeBbCeBae652050');
const OTHER_POOL = getAddress('0x00000000000000000000000000000000000000b2');
const LM_POOL = getAddress('0x00000000000000000000000000000000000000b1');
const STRANGE_CHEF = getAddress('0x00000000000000000000000000000000000000b3');
const ME = getAddress('0x00000000000000000000000000000000000000c3');

const coder = AbiCoder.defaultAbiCoder();
const chef = new Interface(MASTERCHEF_V3_ABI);
const lm = new Interface(LM_POOL_ABI);
const poolLm = new Interface(PANCAKE_POOL_LM_ABI);
const npm = new Interface(UNISWAP_POSITION_MANAGER_ABI);

test('MasterChef calldata: stake is a safeTransferFrom to the MasterChef, withdraw, harvest and collect go to the wallet', () => {
  const stake = new Interface(['function safeTransferFrom(address from, address to, uint256 tokenId)']).parseTransaction({
    data: stakeData(ME, CHEF, 7n),
  })!;
  assert.equal(stake.signature, 'safeTransferFrom(address,address,uint256)');
  assert.deepEqual([...stake.args], [ME, CHEF, 7n]);
  // withdraw(uint256,address) starts with a zero byte: 0x00f714ce
  assert.equal(withdrawData(7n, ME).slice(0, 10), '0x00f714ce');
  assert.deepEqual([...chef.decodeFunctionData('withdraw', withdrawData(7n, ME))], [7n, ME]);
  assert.deepEqual([...chef.decodeFunctionData('harvest', harvestData(7n, ME))], [7n, ME]);
  const collect = chef.decodeFunctionData('collect', collectData(7n, ME))[0];
  assert.deepEqual([collect.tokenId, collect.recipient, collect.amount0Max, collect.amount1Max], [7n, ME, 2n ** 128n - 1n, 2n ** 128n - 1n]);
  // the MasterChef's collect has the position manager's selector (the same function, called on the MasterChef)
  assert.equal(chef.getFunction('collect')!.selector, npm.getFunction('collect')!.selector);
  const both = chef.decodeFunctionData('multicall', harvestAndCollectData(7n, ME))[0] as string[];
  assert.deepEqual([...both], [harvestData(7n, ME), collectData(7n, ME)]);
});

test('MasterChef addresses: one per chain, all known to the app, CAKE as the reward token of PancakeSwap', () => {
  for (const [chainId, { masterChef, cake }] of Object.entries(PANCAKE_MASTERCHEFS)) {
    assert.ok(KNOWN_MASTERCHEFS.has(getAddress(masterChef)), chainId);
    const contracts = dexContracts('pancake-v3', chainId)!;
    assert.equal(contracts.masterChef, masterChef);
    assert.equal(contracts.rewardToken, cake);
  }
});

interface Farm {
  pid: bigint;
  allocPoint: bigint;
  v3Pool?: string;
}

/** A chain with PancakeSwap's MasterChef: the pool names its LM pool, the LM pool its MasterChef. */
function chefChain(options: {
  farm: Farm;
  lmChef?: string;
  lmPool?: string;
  period?: [bigint, bigint];
  lmLiquidity?: bigint;
  npm?: string;
  owned?: bigint[];
  chefCode?: string;
}) {
  const calls: string[] = [];
  const answer = (to: string, data: string): string | { revert: true } => {
    const selector = data.slice(0, 10);
    const name = (iface: Interface) => iface.getFunction(selector)?.name;
    if ((to === POOL || to === OTHER_POOL) && name(poolLm) === 'lmPool') return coder.encode(['address'], [options.lmPool ?? LM_POOL]);
    if (to === LM_POOL && name(lm) === 'masterChef') return coder.encode(['address'], [options.lmChef ?? CHEF]);
    if (to === LM_POOL && name(lm) === 'lmLiquidity') return coder.encode(['uint128'], [options.lmLiquidity ?? 0n]);
    if (to !== CHEF) throw new Error(`unexpected call ${to} ${selector}`);
    switch (name(chef)) {
      case 'nonfungiblePositionManager':
        return coder.encode(['address'], [options.npm ?? NPM]);
      case 'v3PoolAddressPid':
        return coder.encode(['uint256'], [options.farm.pid]);
      case 'poolInfo':
        return chef.encodeFunctionResult('poolInfo', [options.farm.allocPoint, options.farm.v3Pool ?? POOL, ZeroAddress, ZeroAddress, 500, 0n, 0n]);
      case 'getLatestPeriodInfo':
        return chef.encodeFunctionResult('getLatestPeriodInfo', options.period ?? [0n, 0n]);
      case 'balanceOf':
        return coder.encode(['uint256'], [options.owned?.length ?? 0]);
      case 'tokenOfOwnerByIndex': {
        const index = Number(chef.decodeFunctionData('tokenOfOwnerByIndex', data)[1]);
        return coder.encode(['uint256'], [options.owned![index]!]);
      }
      default:
        throw new Error(`unexpected MasterChef call ${selector}`);
    }
  };
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      type Request = { id: number; method: string; params: [{ to: string; data: string } | string, ...unknown[]] };
      const parsed = JSON.parse(body) as Request | Request[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const answers = list.map(({ id, method, params }) => {
        if (method === 'eth_getCode') return { jsonrpc: '2.0', id, result: options.chefCode ?? '0x6000' };
        if (method === 'eth_blockNumber') return { jsonrpc: '2.0', id, result: '0x10' };
        if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
        const call = params[0] as { to: string; data: string };
        const to = getAddress(call.to);
        calls.push(`${to}:${call.data.slice(0, 10)}`);
        const result = answer(to, call.data);
        return typeof result === 'string'
          ? { jsonrpc: '2.0', id, result }
          : { jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: '0x' } };
      });
      return { status: 200, body: JSON.stringify(Array.isArray(parsed) ? answers : answers[0]) };
    },
    56n,
    { batchCalls: false },
  );
  return { provider, calls };
}

test('farm of a pool: the MasterChef while its farm has allocation points; none without, for another pool or a strange MasterChef', async () => {
  const active = chefChain({ farm: { pid: 5n, allocPoint: 1205n } });
  assert.equal(await masterChefOfPool(POOL, active.provider), CHEF);
  assert.equal(await chefGaugeOf(POOL, active.provider), CHEF);
  // a farm without allocation points pays nothing: no gauge
  assert.equal(await chefGaugeOf(POOL, chefChain({ farm: { pid: 5n, allocPoint: 0n } }).provider), ZeroAddress);
  // never farmed
  assert.equal(await chefGaugeOf(POOL, chefChain({ farm: { pid: 0n, allocPoint: 0n } }).provider), ZeroAddress);
  // the pid names another pool: a broken MasterChef, not trusted
  assert.equal(await chefGaugeOf(POOL, chefChain({ farm: { pid: 5n, allocPoint: 9n, v3Pool: OTHER_POOL } }).provider), ZeroAddress);
  // an LM pool that names a MasterChef the app does not know
  const strange = chefChain({ farm: { pid: 5n, allocPoint: 9n }, lmChef: STRANGE_CHEF });
  assert.equal(await masterChefOfPool(POOL, strange.provider), ZeroAddress);
  assert.equal(strange.calls.filter((call) => call.startsWith(STRANGE_CHEF)).length, 0, 'nothing asked of a strange MasterChef');
  // a pool that was never farmed has no LM pool
  assert.equal(await chefGaugeOf(POOL, chefChain({ farm: { pid: 5n, allocPoint: 9n }, lmPool: ZeroAddress }).provider), ZeroAddress);
});

test('MasterChef: connects only for its position manager; the farm of a pool kept 10 minutes', async () => {
  const chain = chefChain({ farm: { pid: 5n, allocPoint: 1205n } });
  assert.ok(await MasterChef.connect('56', NPM, chain.provider));
  assert.equal(await MasterChef.connect('56', getAddress('0x00000000000000000000000000000000000000d1'), chain.provider), undefined);
  assert.equal(await MasterChef.connect('130', NPM, chain.provider), undefined, 'no MasterChef on Unichain');
  let now = 1_000_000;
  const master = new MasterChef(CHEF, chain.provider, () => now);
  const pidCalls = () => chain.calls.filter((call) => call.endsWith(chef.getFunction('v3PoolAddressPid')!.selector)).length;
  assert.equal(await master.active(POOL), true);
  assert.equal(await master.active(POOL), true);
  assert.equal(pidCalls(), 1, 'kept');
  now += 10 * 60_000;
  await master.active(POOL);
  assert.equal(pidCalls(), 2, 'read again after 10 minutes');
});

test('MasterChef rates: CAKE per second without the 12 extra decimals while the period runs, 0 after its end', async () => {
  const now = 1_700_000_000_000;
  const perSecond = 35985095853278952075679012345n; // BNB Chain, 18.12.2026: about 3,109 CAKE a day for all farms
  const running = chefChain({ farm: { pid: 5n, allocPoint: 1n }, period: [perSecond, BigInt(now / 1000 + 3600)], lmLiquidity: 777n });
  const rates = await new MasterChef(CHEF, running.provider, () => now).rates(POOL);
  assert.equal(rates.lmLiquidity, 777n);
  assert.ok(Math.abs(rates.cakePerSecond - Number(perSecond) / Number(CAKE_RATE_PRECISION)) < 1);
  assert.ok(Math.abs((rates.cakePerSecond * 86400) / 1e18 - 3109) < 1);
  const ended = chefChain({ farm: { pid: 5n, allocPoint: 1n }, period: [perSecond, BigInt(now / 1000 - 1)], lmLiquidity: 777n });
  assert.equal((await new MasterChef(CHEF, ended.provider, () => now).rates(POOL)).cakePerSecond, 0);
});

test('positions farmed for a wallet; none where the MasterChef has no code (a test chain)', async () => {
  const chain = chefChain({ farm: { pid: 5n, allocPoint: 1n }, owned: [11n, 42n] });
  assert.deepEqual(await farmedPositions(CHEF, chain.provider, ME), [11n, 42n]);
  const empty = chefChain({ farm: { pid: 5n, allocPoint: 1n }, owned: [11n], chefCode: '0x' });
  assert.deepEqual(await farmedPositions(CHEF, empty.provider, ME), []);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, getAddress } from 'ethers';
import {
  ETERNAL_FARMING_ABI,
  FARMING_CENTER_ABI,
  FARMING_PLUGIN_ABI,
  INTEGRAL_POOL_ABI,
  INTEGRAL_POSITION_MANAGER_ABI,
  POOL_INCENTIVE_KEY_ABI,
  VIRTUAL_POOL_ABI,
} from '../src/abis.ts';
import {
  AlgebraFarming,
  type IncentiveKey,
  approveForFarmingData,
  claimTokens,
  enterFarmingData,
  incentiveId,
} from '../src/algebra-farming.ts';
import { PostRpcProvider } from '../src/app/platform.ts';

const BLACK = getAddress('0xcd94a87696FAC69Edae3a70fE5725307Ae1c43f6');
const THE = getAddress('0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11');
const WBNB = getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c');
const NPM = getAddress('0x00000000000000000000000000000000000000a1');
const CENTER = getAddress('0x00000000000000000000000000000000000000a2');
const ETERNAL = getAddress('0x00000000000000000000000000000000000000a3');
const POOL = getAddress('0x00000000000000000000000000000000000000a4');
const PLUGIN = getAddress('0x00000000000000000000000000000000000000a5');
const VPOOL = getAddress('0x00000000000000000000000000000000000000a6');
const ME = getAddress('0x00000000000000000000000000000000000000c3');

const coder = AbiCoder.defaultAbiCoder();
const npm = new Interface(INTEGRAL_POSITION_MANAGER_ABI);
const center = new Interface(FARMING_CENTER_ABI);
const eternal = new Interface(ETERNAL_FARMING_ABI);

test('incentive id: keccak256 of the key (the farm of Blackhole WAVAX/USDC CL200, checked on-chain)', () => {
  const key: IncentiveKey = { rewardToken: BLACK, bonusRewardToken: BLACK, pool: getAddress('0x41100C6D2c6920B10d12Cd8D59c8A9AA2eF56fC7'), nonce: 3n };
  // AlgebraEternalFarming.incentives(this id) names the pool's active virtual pool 0x4520…08B2 on Avalanche
  assert.equal(incentiveId(key), '0xb8d357fb69145957ca158e9f5c813097a086f9b431583483504929ec48911c44');
});

test('farming calldata: approve, enter, leave or collect with all rewards paid out in the same multicall', () => {
  const key: IncentiveKey = { rewardToken: THE, bonusRewardToken: WBNB, pool: POOL, nonce: 4n };
  // the bonus only where wanted, never twice the same token or the zero address
  assert.deepEqual(claimTokens(key, true), [THE, WBNB]);
  assert.deepEqual(claimTokens(key, false), [THE]);
  assert.deepEqual(claimTokens({ ...key, bonusRewardToken: THE }, true), [THE]);
  assert.deepEqual(claimTokens({ ...key, bonusRewardToken: ZeroAddress }, true), [THE]);

  const approve = npm.parseTransaction({ data: approveForFarmingData(7n, CENTER) })!;
  assert.equal(approve.name, 'approveForFarming');
  assert.deepEqual([...approve.args], [7n, true, CENTER]);
  const enter = center.parseTransaction({ data: enterFarmingData(key, 7n) })!;
  assert.equal(enter.name, 'enterFarming');
  assert.deepEqual([...enter.args[0]], [THE, WBNB, POOL, 4n]);
  assert.equal(enter.args[1], 7n);
});

/**
 * A chain with the farming of one pool: position manager → farming center → eternal farming, the pool's plugin
 * names the virtual pool of its farm. `keyGetter`: Blackhole's eternal farming tells the key of a pool, Thena's
 * does not (the call reverts); `nonce` is the farm's.
 */
function farmChain(options: { keyGetter: boolean; reward: string; bonus: string; nonce: bigint; incentives: number }) {
  const key: IncentiveKey = { rewardToken: options.reward, bonusRewardToken: options.bonus, pool: POOL, nonce: options.nonce };
  const id = incentiveId(key);
  const calls: string[] = [];
  const plugin = new Interface(FARMING_PLUGIN_ABI);
  const pool = new Interface(INTEGRAL_POOL_ABI);
  const byPool = new Interface(POOL_INCENTIVE_KEY_ABI);
  const vpool = new Interface(VIRTUAL_POOL_ABI);
  const answer = (to: string, data: string): string | { revert: true } => {
    const selector = data.slice(0, 10);
    const name = (iface: Interface) => iface.getFunction(selector)?.name;
    if (to === NPM && name(npm) === 'farmingCenter') return coder.encode(['address'], [CENTER]);
    if (to === NPM && name(npm) === 'tokenFarmedIn') return coder.encode(['address'], [CENTER]);
    if (to === NPM && name(npm) === 'farmingApprovals') return coder.encode(['address'], [ZeroAddress]);
    if (to === CENTER && name(center) === 'eternalFarming') return coder.encode(['address'], [ETERNAL]);
    if (to === CENTER && name(center) === 'deposits') return coder.encode(['bytes32'], [id]);
    if (to === CENTER && name(center) === 'incentiveKeys') return center.encodeFunctionResult('incentiveKeys', [key.rewardToken, key.bonusRewardToken, key.pool, key.nonce]);
    if (to === POOL && name(pool) === 'plugin') return coder.encode(['address'], [PLUGIN]);
    if (to === PLUGIN && name(plugin) === 'incentive') return coder.encode(['address'], [VPOOL]);
    if (to === ETERNAL && name(byPool) === 'incentiveKeys') {
      if (!options.keyGetter) return { revert: true };
      return byPool.encodeFunctionResult('incentiveKeys', [key.rewardToken, key.bonusRewardToken, key.pool, key.nonce]);
    }
    if (to === ETERNAL && name(eternal) === 'numOfIncentives') return coder.encode(['uint256'], [options.incentives]);
    if (to === ETERNAL && name(eternal) === 'incentives') {
      const asked = eternal.decodeFunctionData('incentives', data)[0] as string;
      const found = asked === id;
      return eternal.encodeFunctionResult('incentives', [found ? 10n ** 24n : 0n, 0n, found ? VPOOL : ZeroAddress, found ? 200 : 0, false, found ? PLUGIN : ZeroAddress]);
    }
    if (to === ETERNAL && name(eternal) === 'getRewardInfo') return eternal.encodeFunctionResult('getRewardInfo', [5n * 10n ** 18n, 2n]);
    if (to === ETERNAL && name(eternal) === 'rewards') {
      const token = getAddress(eternal.decodeFunctionData('rewards', data)[1] as string);
      return coder.encode(['uint256'], [token === options.reward ? 10n ** 18n : 3n]);
    }
    if (to === VPOOL && name(vpool) === 'rewardRates') return vpool.encodeFunctionResult('rewardRates', [7n, options.bonus === options.reward ? 1n : 9n]);
    if (to === VPOOL && name(vpool) === 'rewardReserves') return vpool.encodeFunctionResult('rewardReserves', [100n, 0n]);
    if (to === VPOOL && name(vpool) === 'currentLiquidity') return coder.encode(['uint128'], [12345n]);
    throw new Error(`unexpected call ${to} ${selector}`);
  };
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const requests = JSON.parse(body) as { id: number; params: { to: string; data: string }[] } | { id: number; params: { to: string; data: string }[] }[];
      const list = Array.isArray(requests) ? requests : [requests];
      const answers = list.map(({ id: requestId, params }) => {
        const to = getAddress(params[0]!.to);
        calls.push(`${to}:${params[0]!.data.slice(0, 10)}`);
        const result = answer(to, params[0]!.data);
        return typeof result === 'string'
          ? { jsonrpc: '2.0', id: requestId, result }
          : { jsonrpc: '2.0', id: requestId, error: { code: 3, message: 'execution reverted', data: '0x' } };
      });
      return { status: 200, body: JSON.stringify(Array.isArray(requests) ? answers : answers[0]) };
    },
    1n,
    { batchCalls: false },
  );
  return { provider, key, id, calls };
}

test('Blackhole: the active farm of a pool from its eternal farming, kept 10 minutes, rewards and rates', async () => {
  const chain = farmChain({ keyGetter: true, reward: BLACK, bonus: BLACK, nonce: 3n, incentives: 50 });
  let now = 1_000_000;
  try {
    const farming = (await AlgebraFarming.connect(NPM, chain.provider, { reward: BLACK, bonus: BLACK }, () => now))!;
    assert.equal(farming.center, CENTER);
    assert.equal(farming.eternalFarming, ETERNAL);
    const farm = (await farming.activeFarm(POOL))!;
    assert.deepEqual(farm.key, chain.key);
    assert.equal(farm.id, chain.id);
    assert.equal(farm.virtualPool, VPOOL);
    assert.equal(farm.minimalPositionWidth, 200);
    // the key came from the eternal farming: no nonce was tried
    assert.equal(chain.calls.filter((call) => call.endsWith(eternal.getFunction('numOfIncentives')!.selector)).length, 0);

    const asked = chain.calls.length;
    await farming.activeFarm(POOL);
    assert.equal(chain.calls.length, asked, 'kept for 10 minutes');
    now += 10 * 60_000;
    await farming.activeFarm(POOL);
    assert.ok(chain.calls.length > asked, 'asked again after 10 minutes');

    assert.equal(await farming.isFarmed(7n), true);
    assert.deepEqual(await farming.farmedKey(7n), chain.key);
    assert.equal(await farming.approvedForFarming(7n), false);
    // BLACK twice in the key: reward and bonus are the same token, both count, plus what is booked to the owner
    assert.deepEqual(await farming.earned(chain.key, 7n, ME), { reward: 5n * 10n ** 18n + 2n + 10n ** 18n, bonus: 0n });
    assert.deepEqual(await farming.rates(farm), { rewardPerSecond: 8n, bonusPerSecond: 0n, empty: false, liquidity: 12345n });

    const exit = center.parseTransaction({ data: farming.exitData(chain.key, 7n, ME, claimTokens(chain.key, true)) })!;
    assert.equal(exit.name, 'multicall');
    const inner = (exit.args[0] as string[]).map((data) => center.parseTransaction({ data })!);
    assert.deepEqual(inner.map((call) => call.name), ['exitFarming', 'claimReward']);
    assert.equal(inner[0]!.args[1], 7n);
    assert.deepEqual([...inner[1]!.args], [BLACK, ME, 0n], 'amount 0 pays out all of it');
    const collect = center.parseTransaction({ data: farming.collectData(chain.key, 7n, ME, [BLACK]) })!;
    assert.deepEqual(
      (collect.args[0] as string[]).map((data) => center.parseTransaction({ data })!.name),
      ['collectRewards', 'claimReward'],
      'a compound collects without leaving the farm',
    );
  } finally {
    chain.provider.destroy();
  }
});

test('Thena: without a key per pool the nonces are tried (bonus WBNB first, newest first) until the farm turns up', async () => {
  const chain = farmChain({ keyGetter: false, reward: THE, bonus: WBNB, nonce: 4n, incentives: 7 });
  try {
    const farming = (await AlgebraFarming.connect(NPM, chain.provider, { reward: THE, bonus: WBNB }))!;
    const farm = (await farming.activeFarm(POOL))!;
    assert.deepEqual(farm.key, chain.key);
    // another bonus token: the farm's own rate, apart from the reward
    assert.deepEqual(await farming.rates(farm), { rewardPerSecond: 7n, bonusPerSecond: 9n, empty: false, liquidity: 12345n });
    assert.deepEqual(await farming.earned(chain.key, 7n, ME), { reward: 5n * 10n ** 18n + 10n ** 18n, bonus: 2n + 3n });
    // the key of a virtual pool is kept: a new read of the farm tries no nonce again
    farming.forget(POOL);
    const tried = chain.calls.length;
    await farming.activeFarm(POOL);
    const incentivesSelector = eternal.getFunction('incentives')!.selector;
    assert.equal(chain.calls.slice(tried).filter((call) => call.endsWith(incentivesSelector)).length, 1, 'only the found key is checked');
  } finally {
    chain.provider.destroy();
  }
});

test('a position manager without farming center has no farming', async () => {
  const provider = new PostRpcProvider(
    'https://rpc.example',
    async (_url, body) => {
      const { id: requestId } = JSON.parse(body) as { id: number };
      return { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: requestId, result: coder.encode(['address'], [ZeroAddress]) }) };
    },
    1n,
    { batchCalls: false },
  );
  try {
    assert.equal(await AlgebraFarming.connect(NPM, provider), undefined);
  } finally {
    provider.destroy();
  }
});

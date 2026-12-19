// Supernova CL (Ethereum): what a pool, its gauge and the farming contracts are. Read-only.
// NODE_USE_ENV_PROXY=1 node s1.cjs [pool]
const { q, impl, sels } = require('./lib.cjs');
const C = 1;
const GM = '0x19a410046Afc4203AEcE5fbFc7A6Ac1a4F517AE2';
const POOL = process.argv[2] || '0xde758db54c1b4a87b06b34b30ef0a710dc35388f';
(async () => {
  const out = [];
  for (const [s, o] of [['factory()', 'address'], ['token0()', 'address'], ['token1()', 'address'], ['tickSpacing()', 'int24'], ['fee()', 'uint16'],
    ['globalState()', 'uint160,int24,uint16,uint16,uint16,bool'], ['liquidity()', 'uint128'], ['plugin()', 'address'], ['communityVault()', 'address'],
    ['totalFeeGrowth0Token()', 'uint256']]) out.push(`pool ${s} ${await q(C, POOL, s, o)}`);
  const plugin = (await q(C, POOL, 'plugin()', 'address'));
  out.push(`plugin incentive() ${await q(C, plugin, 'incentive()', 'address')}`);
  out.push(`plugin farmingAddress? ${await q(C, plugin, 'getFarmingAddress()', 'address')}`);
  const gauge = await q(C, GM, 'gauges(address)', 'address', [POOL]);
  out.push(`gaugeManager.gauges(pool) ${gauge}`);
  out.push('gaugeManager impl ' + await impl(C, GM));
  for (const [s, o] of [['rewardRate()', 'uint256'], ['rewardToken()', 'address'], ['periodFinish()', 'uint256'], ['DISTRIBUTION()', 'address'],
    ['farmingCenter()', 'address'], ['algebraEternalFarming()', 'address'], ['nonfungiblePositionManager()', 'address'], ['poolAddress()', 'address'],
    ['incentiveKey()', 'address,address,address,uint256'], ['bonusRewardToken()', 'address'], ['internal_bribe()', 'address'], ['external_bribe()', 'address'],
    ['feeVault()', 'address'], ['totalSupply()', 'uint256'], ['DURATION()', 'uint256']]) out.push(`gauge ${s} ${await q(C, gauge, s, o)}`);
  out.push('gauge impl ' + await impl(C, gauge));
  const gs = await sels(C, gauge, ['deposit(uint256)', 'withdraw(uint256)', 'getReward(uint256,bool)', 'getReward(address,uint256[])', 'earned(uint256)', 'earned(address,uint256)',
    'balanceOf(uint256)', 'stakedValues(address)', 'stakedContains(address,uint256)', 'collectReward(uint256)', 'notifyRewardAmount(address,uint256)', 'claimFees()',
    'getReward(uint256,uint8)', 'withdraw(uint256,uint8)', 'claimRewards(address,uint256[])']);
  out.push('gauge sels ' + JSON.stringify(gs));
  console.log(out.join('\n'));
})();

// Hybra (HyperEVM): what a pool and its gauge are. Read-only.
const { q, impl, sels } = require('./lib.cjs');
const POOL = process.argv[2] || '0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314';
(async () => {
  const out = [];
  for (const [s, o] of [['factory()', 'address'], ['token0()', 'address'], ['token1()', 'address'], ['tickSpacing()', 'int24'], ['fee()', 'uint24'],
    ['slot0()', 'uint160,int24,uint16,uint16,uint16,bool'], ['liquidity()', 'uint128'], ['stakedLiquidity()', 'uint128'], ['gauge()', 'address'],
    ['nft()', 'address'], ['unstakedFee()', 'uint24'], ['rewardGrowthGlobalX128()', 'uint256'], ['rewardRate()', 'uint256'], ['rewardReserve()', 'uint256'],
    ['periodFinish()', 'uint256'], ['feeGrowthGlobal0X128()', 'uint256'], ['gaugeFees()', 'uint128,uint128']]) out.push(`pool ${s} ${await q(999, POOL, s, o)}`);
  out.push('pool impl ' + await impl(999, POOL));
  const ps = await sels(999, POOL, ['swap(address,bool,int256,uint160,bytes)', 'mint(address,int24,int24,uint128,bytes)', 'observe(uint32[])',
    'getRewardGrowthInside(int24,int24,uint256)', 'updateRewardsGrowthGlobal()', 'syncReward(uint256,uint256,uint256)', 'stake(int128,int24,int24,bool)',
    'collectFees()', 'feeGrowthGlobal0X128()', 'slot0()', 'globalState()']);
  out.push('pool sels ' + JSON.stringify(ps));
  console.log(out.join('\n'));
})();

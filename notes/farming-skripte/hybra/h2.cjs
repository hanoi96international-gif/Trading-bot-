// Hybra (HyperEVM): gauge, position manager, factory and voter. Read-only.
const { q, impl, sels } = require('./lib.cjs');
const G = process.argv[2] || '0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C';
const NPM = '0xcc9E3991360229Fd13694022b9456D371f1a2568';
const F = '0x32b9dA73215255d50D84FeB51540B75acC1324c2';
(async () => {
  const out = [];
  for (const [s, o] of [['nft()', 'address'], ['rewardToken()', 'address'], ['rewardRate()', 'uint256'], ['periodFinish()', 'uint256'], ['pool()', 'address'],
    ['voter()', 'address'], ['gaugeFactory()', 'address'], ['feesVotingReward()', 'address'], ['isPool()', 'bool'], ['left()', 'uint256'],
    ['token0()', 'address'], ['token1()', 'address'], ['tickSpacing()', 'int24'], ['minter()', 'address'], ['DURATION()', 'uint256'], ['WETH9()', 'address'],
    ['internal_bribe()', 'address'], ['external_bribe()', 'address'], ['feeVault()', 'address']]) out.push(`gauge ${s} ${await q(999, G, s, o)}`);
  out.push('gauge impl ' + await impl(999, G));
  out.push('gauge sels ' + JSON.stringify(await sels(999, G, ['deposit(uint256)', 'withdraw(uint256)', 'getReward(uint256)', 'getReward(address)',
    'earned(address,uint256)', 'earned(uint256)', 'stakedContains(address,uint256)', 'stakedValues(address)', 'stakedLength(address)', 'rewardGrowthInside(uint256)',
    'rewardRateByEpoch(uint256)', 'increaseStakedLiquidity(uint256,uint256,uint256,uint256,uint256,uint256)',
    'decreaseStakedLiquidity(uint256,uint128,uint256,uint256,uint256)', 'onERC721Received(address,address,uint256,bytes)',
    'notifyRewardAmount(uint256)', 'collectFees()', 'claimFees()', 'getReward(address,uint256)', 'deposit(uint256,address)', 'withdraw(uint256,address)',
    'emergencyWithdraw(uint256)', 'lastUpdateTime(uint256)', 'rewards(uint256)', 'minStakeBlocks()', 'penaltyRate()'])));
  for (const [s, o] of [['name()', 'string'], ['symbol()', 'string'], ['factory()', 'address'], ['WETH9()', 'address'], ['tokenDescriptor()', 'address'], ['owner()', 'address']])
    out.push(`npm ${s} ${await q(999, NPM, s, o)}`);
  out.push('npm sels ' + JSON.stringify((await sels(999, NPM, ['mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256,uint160))',
    'mint((address,address,int24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))', 'mint((address,address,uint24,int24,int24,uint256,uint256,uint256,uint256,address,uint256))',
    'increaseLiquidity((uint256,uint256,uint256,uint256,uint256,uint256))', 'decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))',
    'collect((uint256,address,uint128,uint128))', 'positions(uint256)', 'multicall(bytes[])', 'burn(uint256)'])).found));
  for (const [s, o] of [['voter()', 'address'], ['poolImplementation()', 'address'], ['owner()', 'address'], ['swapFeeModule()', 'address'], ['unstakedFeeModule()', 'address'],
    ['defaultUnstakedFee()', 'uint24'], ['allPoolsLength()', 'uint256'], ['tickSpacings()', 'int24[]'], ['gaugeFactory()', 'address'], ['nft()', 'address'], ['gaugeImplementation()', 'address']])
    out.push(`factory ${s} ${await q(999, F, s, o)}`);
  console.log(out.join('\n'));
})();

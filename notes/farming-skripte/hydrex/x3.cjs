// Hydrex (Base): what do the gauges stake? Selectors of both gauge implementations and the old "pools" (read only).
const { q, sels, impl, code, call } = require('./lib.cjs');
const C = 8453;
const G_OLD = '0x4328CE8ADC23F1c4E5A3049F63Ffbdd8e73F99Ce'; // gauge of pool 0 (impl 0x6D54…)
const G_NEW = '0xBF00E2C5fe675026c84A0AcC76Bf696D62353e8d'; // gauge of pool 439 (impl 0x22D2…)
const P0 = '0x07e72E46C319a6d5aCA28Ad52f5C41a7821989Ad';
const LIST = ['TOKEN()', 'stakeToken()', 'stakingToken()', 'rewardToken()', 'rewardTokens(uint256)', 'rewardRate()', 'rewardRate(address)', 'periodFinish()', 'totalSupply()', 'balanceOf(address)', 'earned(address)', 'earned(address,address)', 'earned(uint256)', 'deposit(uint256)', 'depositFor(uint256,address)', 'deposit(uint256,address)', 'withdraw(uint256)', 'getReward()', 'getReward(address)', 'getReward(address,address[])', 'getReward(uint256)', 'onERC721Received(address,address,uint256,bytes)', 'nonfungiblePositionManager()', 'pool()', 'farmingCenter()', 'eternalFarming()', 'incentiveKey()', 'notifyRewardAmount(address,uint256)', 'notifyRewardAmount(uint256)', 'left(address)', 'stakedFees()', 'claimFees()', 'internal_bribe()', 'external_bribe()', 'feeVault()', 'isForPair()', 've()', 'voter()', 'emergency()', 'DISTRIBUTION()', 'rewardsList()', 'derivedBalance(address)', 'boost()', 'lastTimeRewardApplicable()'];
(async () => {
  for (const g of [G_OLD, G_NEW]) {
    const s = await sels(C, g, LIST);
    console.log('gauge', g, 'impl', s.impl, 'size', s.size, '\n found', s.found.join(' '), '\n missing', s.missing.join(' '));
    for (const [sig, o] of [['TOKEN()', 'address'], ['stakeToken()', 'address'], ['stakingToken()', 'address'], ['rewardToken()', 'address'], ['rewardTokens(uint256)', 'address'], ['totalSupply()', 'uint256'], ['rewardRate()', 'uint256'], ['periodFinish()', 'uint256'], ['pool()', 'address'], ['isForPair()', 'bool'], ['voter()', 'address'], ['internal_bribe()', 'address'], ['feeVault()', 'address']]) console.log('  ', sig, await q(C, g, sig, o, sig.includes('uint256)') ? [0] : []));
  }
  console.log('pool0 impl', await impl(C, P0), 'code', await code(C, P0));
  for (const [sig, o] of [['name()', 'string'], ['symbol()', 'string'], ['pool()', 'address'], ['totalSupply()', 'uint256'], ['getTotalAmounts()', 'uint256,uint256'], ['ichiVaultFactory()', 'address'], ['allowToken0()', 'bool'], ['owner()', 'address'], ['decimals()', 'uint8']]) console.log('pool0', sig, await q(C, P0, sig, o));
})();

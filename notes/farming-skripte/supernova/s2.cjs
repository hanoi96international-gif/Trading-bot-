// Supernova CL (Ethereum): factory, position manager, farming center, eternal farming, virtual pool. Read-only.
const { q, impl, sels } = require('./lib.cjs');
const C = 1;
const POOL = process.argv[2] || '0xde758db54c1b4a87b06b34b30ef0a710dc35388f';
const FACTORY = '0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55';
const NPM = '0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa';
const FC = '0x428EA5b4ac84aB687851E6A2688411BDbd6C91AF';
const EF = '0x1e862624EdA92B8Fe532c16253356d17dd70A337';
const NOVA = '0x00Da8466B296E382E5Da2Bf20962D0cB87200c78';
(async () => {
  const out = [];
  const t0 = await q(C, POOL, 'token0()', 'address'), t1 = await q(C, POOL, 'token1()', 'address');
  for (const [s, o, a] of [['poolDeployer()', 'address'], ['owner()', 'address'], ['defaultCommunityFee()', 'uint16'], ['poolByPair(address,address)', 'address', [t0, t1]],
    ['customPoolByPair(address,address,address)', 'address', ['0x0000000000000000000000000000000000000000', t0, t1]], ['defaultTickspacing()', 'int24'],
    ['POOL_INIT_CODE_HASH()', 'bytes32'], ['defaultPluginFactory()', 'address']]) out.push(`factory ${s} ${await q(C, FACTORY, s, o, a)}`);
  out.push(`pool deployer? (customPool from pool) ${await q(C, POOL, 'deployer()', 'address')}`);
  for (const [s, o] of [['factory()', 'address'], ['poolDeployer()', 'address'], ['WNativeToken()', 'address'], ['farmingCenter()', 'address'], ['name()', 'string'], ['symbol()', 'string'], ['totalSupply()', 'uint256']])
    out.push(`npm ${s} ${await q(C, NPM, s, o)}`);
  out.push('npm impl ' + await impl(C, NPM));
  out.push('npm sels ' + JSON.stringify(await sels(C, NPM, ['mint((address,address,address,int24,int24,uint256,uint256,uint256,uint256,address,uint256))',
    'mint((address,address,int24,int24,uint256,uint256,uint256,uint256,address,uint256))', 'approveForFarming(uint256,bool,address)', 'farmingApprovals(uint256)', 'tokenFarmedIn(uint256)',
    'positions(uint256)', 'increaseLiquidity((uint256,uint256,uint256,uint256,uint256,uint256))', 'decreaseLiquidity((uint256,uint128,uint256,uint256,uint256))',
    'collect((uint256,address,uint128,uint128))', 'multicall(bytes[])', 'burn(uint256)'])));
  for (const [s, o] of [['eternalFarming()', 'address'], ['nonfungiblePositionManager()', 'address']]) out.push(`fc ${s} ${await q(C, FC, s, o)}`);
  out.push('fc sels ' + JSON.stringify(await sels(C, FC, ['enterFarming((address,address,address,uint256),uint256)', 'exitFarming((address,address,address,uint256),uint256)',
    'collectRewards((address,address,address,uint256),uint256)', 'claimReward(address,address,uint256)', 'deposits(uint256)', 'incentiveKeys(address)', 'multicall(bytes[])'])));
  for (const [s, o, a] of [['numOfIncentives()', 'uint256'], ['incentiveKeys(address)', 'address,address,address,uint256', [POOL]], ['farmingCenter()', 'address'], ['isEmergencyWithdrawActivated()', 'bool']])
    out.push(`ef ${s} ${await q(C, EF, s, o, a)}`);
  out.push('ef sels ' + JSON.stringify(await sels(C, EF, ['getRewardInfo((address,address,address,uint256),uint256)', 'rewards(address,address)', 'incentives(bytes32)',
    'incentiveKeys(address)', 'claimReward(address,address,uint256)'])));
  const vp = await q(C, POOL, 'plugin()', 'address').then((p) => q(C, p, 'incentive()', 'address'));
  for (const [s, o] of [['rewardRates()', 'uint128,uint128'], ['currentLiquidity()', 'uint128'], ['rewardReserves()', 'uint128,uint128'], ['deactivated()', 'bool'], ['globalTick()', 'int24'], ['prevTimestamp()', 'uint32']])
    out.push(`vp ${s} ${await q(C, vp, s, o)}`);
  for (const [s, o] of [['symbol()', 'string'], ['decimals()', 'uint8'], ['totalSupply()', 'uint256']]) out.push(`nova ${s} ${await q(C, NOVA, s, o)}`);
  console.log(out.join('\n'));
})();

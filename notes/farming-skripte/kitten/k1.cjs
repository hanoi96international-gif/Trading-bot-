// KittenSwap (HyperEVM): pools from DefiLlama, their plugin, farm and position manager (read only).
const { q, impl, sels, code, call, S, sleep } = require('./lib.cjs');
(async () => {
  const ids = process.argv.slice(2);
  for (const p of ids) {
    const out = [];
    out.push(`pool ${p} code ${await code(999, p)}`);
    for (const [s, o] of [['factory()', 'address'], ['plugin()', 'address'], ['token0()', 'address'], ['token1()', 'address'],
      ['globalState()', 'uint160,int24,uint16,uint8,uint16,bool'], ['fee()', 'uint16'], ['tickSpacing()', 'int24'],
      ['liquidity()', 'uint128'], ['communityVault()', 'address']]) out.push(`  ${s} ${await q(999, p, s, o)}`);
    const pl = await q(999, p, 'plugin()', 'address');
    if (pl !== 'ERR' && !/^0x0+$/.test(pl)) {
      for (const [s, o] of [['incentive()', 'address'], ['pluginFactory()', 'address'], ['farmingAddress()', 'address']]) out.push(`  plugin ${s} ${await q(999, pl, s, o)}`);
      const inc = await q(999, pl, 'incentive()', 'address');
      if (inc !== 'ERR' && !/^0x0+$/.test(inc)) {
        for (const [s, o] of [['farmingAddress()', 'address'], ['rewardRates()', 'uint128,uint128'], ['currentLiquidity()', 'uint128'], ['rewardReserves()', 'uint128,uint128']]) out.push(`  vpool ${s} ${await q(999, inc, s, o)}`);
        const f = await q(999, inc, 'farmingAddress()', 'address');
        if (f !== 'ERR') {
          for (const [s, o] of [['nonfungiblePositionManager()', 'address'], ['farmingCenter()', 'address'], ['numOfIncentives()', 'uint256']]) out.push(`  farming ${s} ${await q(999, f, s, o)}`);
          out.push('  farming sels ' + JSON.stringify(await sels(999, f, ['incentiveKeys(address)', 'incentiveKeys(bytes32)', 'getRewardInfo((address,address,address,uint256),uint256)', 'rewards(address,address)', 'incentives(bytes32)', 'claimReward(address,address,uint256)'])));
          const npm = await q(999, f, 'nonfungiblePositionManager()', 'address');
          if (npm !== 'ERR') {
            for (const [s, o] of [['name()', 'string'], ['symbol()', 'string'], ['factory()', 'address'], ['poolDeployer()', 'address'], ['farmingCenter()', 'address'], ['WNativeToken()', 'address'], ['totalSupply()', 'uint256']]) out.push(`  npm ${npm} ${s} ${await q(999, npm, s, o)}`);
          }
        }
      }
    }
    console.log(out.join('\n'));
  }
})();

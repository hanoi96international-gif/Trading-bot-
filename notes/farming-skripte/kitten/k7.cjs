// KittenSwap farm: key of a pool's farm, its incentive, selectors of the farming center (read only).
const { q, sels } = require('./lib.cjs');
const { call } = require('./rpc.cjs');
const { AbiCoder, keccak256 } = require('ethers');
const EF = '0xf3b57fE4d5D0927C3A5e549CB6aF1866687e2D62', FC = '0x211BD8917d433B7cC1F4497AbA906554Ab6ee479';
(async () => {
  for (const pool of ['0x12Df9913E9E08453440e3C4B1aE73819160b513E', '0x71d1FDE797e1810711E4C9abcFcA6Ef04C266196']) {
    const k = await call(999, EF, 'incentiveKeys(address)', [pool], 'address,address,address,uint256');
    console.log('incentiveKeys', pool, k.value ? k.value.map(String) : k.error);
    if (k.value) {
      const id = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'address', 'address', 'uint256'], k.value));
      const inc = await call(999, EF, 'incentives(bytes32)', [id], 'uint128,uint128,address,uint24,bool,address');
      console.log('  incentive', id, inc.value ? inc.value.map(String) : inc.error);
    }
  }
  console.log('fc', JSON.stringify(await sels(999, FC, ['multicall(bytes[])', 'enterFarming((address,address,address,uint256),uint256)', 'exitFarming((address,address,address,uint256),uint256)', 'collectRewards((address,address,address,uint256),uint256)', 'claimReward(address,address,uint256)', 'deposits(uint256)', 'incentiveKeys(bytes32)', 'eternalFarming()', 'virtualPoolAddresses(address)'])));
  console.log('fc eternalFarming', await q(999, FC, 'eternalFarming()', 'address'));
  console.log('ef sels', JSON.stringify(await sels(999, EF, ['farmingCenter()', 'isIncentiveDeactivated(bytes32)', 'deactivateIncentive((address,address,address,uint256))'])));
})();

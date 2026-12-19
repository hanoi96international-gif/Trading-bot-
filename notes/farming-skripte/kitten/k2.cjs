// KittenSwap factory: deployer, pools for the main pairs (standard and custom), read only.
const { q, sels } = require('./lib.cjs');
const F = '0x5f95E92c338e6453111Fc55ee66D4AafccE661A7';
const WHYPE = '0x5555555555555555555555555555555555555555', USDC = '0xb88339CB7199b77E23DB6E890353E22632Ba630f', USDT0 = '0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb', KITTEN = '0x618275F8EFE54c2afa87bfB9F210A52F0fF89364';
(async () => {
  for (const [s, o] of [['poolDeployer()', 'address'], ['owner()', 'address'], ['defaultCommunityFee()', 'uint16'], ['defaultPluginFactory()', 'address'], ['vaultFactory()', 'address'], ['defaultTickspacing()', 'int24'], ['defaultFee()', 'uint16'], ['POOL_INIT_CODE_HASH()', 'bytes32']]) console.log(s, await q(999, F, s, o));
  console.log(JSON.stringify(await sels(999, F, ['poolByPair(address,address)', 'customPoolByPair(address,address,address)', 'createCustomPool(address,address,address,address,bytes)', 'computePoolAddress(address,address)', 'computeCustomPoolAddress(address,address,address)'])));
  for (const [n, a, b] of [['WHYPE/USDC', WHYPE, USDC], ['WHYPE/USDT0', WHYPE, USDT0], ['WHYPE/KITTEN', WHYPE, KITTEN]]) console.log(n, 'poolByPair', await q(999, F, 'poolByPair(address,address)', 'address', [a, b]));
  console.log('KITTEN symbol', await q(999, KITTEN, 'symbol()', 'string'), await q(999, KITTEN, 'decimals()', 'uint8'));
})();

// Hydrex (Base): position manager, farming center, voter (read only).
const { q, sels, impl, code, call } = require('./lib.cjs');
const C = 8453;
const NPM = '0xC63E9672f8e93234C73cE954a1d1292e4103Ab86';
const VOTER = '0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b';
const FC = '0xB781A7afCf46dEC1Fa16a722eFD25433D1B9F261';
(async () => {
  for (const a of [NPM, VOTER, FC]) console.log('code', a, await code(C, a), 'impl', await impl(C, a));
  for (const [s, o] of [['name()', 'string'], ['symbol()', 'string'], ['factory()', 'address'], ['poolDeployer()', 'address'], ['farmingCenter()', 'address'], ['WNativeToken()', 'address'], ['WETH9()', 'address'], ['totalSupply()', 'uint256']]) console.log('npm', s, await q(C, NPM, s, o));
  for (const [s, o] of [['eternalFarming()', 'address'], ['nonfungiblePositionManager()', 'address']]) console.log('fc', s, await q(C, FC, s, o));
  for (const [s, o] of [['length()', 'uint256'], ['_ve()', 'address'], ['ve()', 'address'], ['minter()', 'address'], ['emissionToken()', 'address'], ['base()', 'address'], ['gaugeFactory()', 'address'], ['factory()', 'address'], ['factories(uint256)', 'address'], ['gaugefactories(uint256)', 'address'], ['permissionRegistry()', 'address']]) console.log('voter', s, await q(C, VOTER, s, o, s.includes('uint256)') ? [0] : []));
})();

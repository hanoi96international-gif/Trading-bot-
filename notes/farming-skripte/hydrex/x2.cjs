// Hydrex (Base): base token, eternal farming, first and last pools of the voter with their gauges (read only).
const { q, sels, impl, code, call } = require('./lib.cjs');
const C = 8453;
const NPM = '0xC63E9672f8e93234C73cE954a1d1292e4103Ab86';
const VOTER = '0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b';
const EF = '0xdFEB2C88C32311792665b8626093193b959138D3';
const BASE = '0x00000e7efa313F4E11Bfff432471eD9423AC6B30';
const FACTORY = '0x36077D39cdC65E1e3FB65810430E5b2c4D5fA29E';
(async () => {
  for (const [s, o] of [['symbol()', 'string'], ['name()', 'string'], ['decimals()', 'uint8'], ['totalSupply()', 'uint256']]) console.log('base', s, await q(C, BASE, s, o));
  for (const [s, o] of [['numOfIncentives()', 'uint256'], ['nonfungiblePositionManager()', 'address'], ['farmingCenter()', 'address']]) console.log('ef', s, await q(C, EF, s, o));
  for (const [s, o] of [['poolDeployer()', 'address'], ['defaultCommunityFee()', 'uint16'], ['owner()', 'address'], ['defaultPluginFactory()', 'address']]) console.log('factory', s, await q(C, FACTORY, s, o));
  console.log('voter sels', JSON.stringify(await sels(C, VOTER, ['pools(uint256)', 'gauges(address)', 'poolForGauge(address)', 'poolToGauge(address)', 'isAlive(address)', 'isGauge(address)', 'claimRewards(address[])', 'claimRewards(address[],address[][])', 'distribute(address)', 'gaugeFactories(uint256)', 'factories()', 'gaugeFactories()', 'internal_bribes(address)', 'external_bribes(address)', 'weights(address)', 'totalWeight()', 'createGauge(address,uint256)', 'createGauge(address)', 'gaugeType(address)'])));
  for (const i of [0, 1, 2, 3, 100, 200, 300, 400, 437, 438, 439]) {
    const p = await q(C, VOTER, 'pools(uint256)', 'address', [i]);
    const g = await q(C, VOTER, 'gauges(address)', 'address', [p]);
    const t0 = await q(C, p, 'token0()', 'address'); const t1 = await q(C, p, 'token1()', 'address');
    const s0 = t0 !== 'ERR' ? await q(C, t0, 'symbol()', 'string') : '?'; const s1 = t1 !== 'ERR' ? await q(C, t1, 'symbol()', 'string') : '?';
    const gs = await q(C, p, 'globalState()', 'uint160,int24,uint16,uint8,uint16,bool');
    const plugin = await q(C, p, 'plugin()', 'address');
    const factory = await q(C, p, 'factory()', 'address');
    const ts = await q(C, p, 'tickSpacing()', 'int24');
    const gimpl = g !== 'ERR' ? await impl(C, g) : null;
    console.log(i, p, `${s0}/${s1}`, 'gs', gs, 'ts', ts, 'plugin', plugin, 'factory', factory, 'gauge', g, 'gimpl', gimpl);
  }
})();

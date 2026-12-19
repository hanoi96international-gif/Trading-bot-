// Hydrex (Base): reward token, plugin incentives and community fees of all Algebra pools of the voter (read only).
const { multi } = require('./mc.cjs');
const { q } = require('./lib.cjs');
const C = 8453;
const VOTER = '0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b';
const RT = '0xA1136031150E50B015b41f1ca6B2e99e49D8cB78';
(async () => {
  for (const [s, o] of [['symbol()', 'string'], ['name()', 'string'], ['decimals()', 'uint8'], ['underlying()', 'address'], ['paymentToken()', 'address'], ['discount()', 'uint256']]) console.log('reward', s, await q(C, RT, s, o));
  const pools = await multi(C, [...Array(440).keys()].map((i) => ({ to: VOTER, sig: 'pools(uint256)', args: [i], out: 'address' })));
  const gsv = await multi(C, pools.map((p) => ({ to: p, sig: 'globalState()', out: 'uint160,int24,uint16,uint8,uint16,bool' })));
  const alg = pools.filter((p, i) => gsv[i]);
  const plugins = await multi(C, alg.map((p) => ({ to: p, sig: 'plugin()', out: 'address' })));
  const inc = await multi(C, plugins.map((p) => ({ to: p, sig: 'incentive()', out: 'address' })));
  const liq = await multi(C, alg.map((p) => ({ to: p, sig: 'liquidity()', out: 'uint128' })));
  const comm = {}; alg.forEach((p, i) => { const c = gsv[pools.indexOf(p)][4]; comm[c] = (comm[c] || 0) + 1; });
  console.log('algebra pools', alg.length, 'communityFee counts', comm, 'with plugin incentive', inc.filter((x) => x && !/^0x0+$/.test(x)).length, 'with liquidity', liq.filter((l) => l && l > 0n).length);
})();

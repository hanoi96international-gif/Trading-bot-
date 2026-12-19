// Alandale: what a gauge takes (TOKEN), its rewards and who holds the staking token (read only).
const { call, code } = require('./rpc.cjs');
const C = 4663;
const GAUGES = process.argv.slice(2);
(async () => {
  for (const g of GAUGES) {
    const token = (await call(C, g, 'TOKEN()', [], 'address')).value;
    const out = { gauge: g, token };
    for (const [sig, t] of [['rewardToken()', 'address'], ['rewardRate()', 'uint256'], ['periodFinish()', 'uint256'], ['totalSupply()', 'uint256'], ['DISTRIBUTION()', 'address'], ['gaugeFactory()', 'address'], ['emergency()', 'bool']]) {
      const r = await call(C, g, sig, [], t);
      out[sig] = r.value === undefined ? r.error : String(r.value);
    }
    out.tokenCode = await code(C, token);
    for (const [sig, t] of [['symbol()', 'string'], ['name()', 'string'], ['decimals()', 'uint8'], ['totalSupply()', 'uint256'], ['pool()', 'address'], ['token0()', 'address'], ['getTotalAmounts()', 'uint256,uint256'], ['owner()', 'address'], ['factory()', 'address']]) {
      const r = await call(C, token, sig, [], t);
      out['token.' + sig] = r.value === undefined ? r.error : String(r.value);
    }
    console.log(JSON.stringify(out, null, 1));
  }
})();

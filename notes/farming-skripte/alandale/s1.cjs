// Alandale (Robinhood Chain): voter, minter, LUTE, the pools of the voter and their gauges (read only).
const { call, code } = require('./rpc.cjs');
const C = 4663;
const VOTER = '0x4cF1c47B95031cD2bb1d102021D8Ede60392971C';
const MINTER = '0x782355E7771A9Aa0834de4Ae981DCF3b7aeC11e6';
const LUTE = '0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA';
(async () => {
  console.log('code voter', await code(C, VOTER), 'minter', await code(C, MINTER), 'lute', await code(C, LUTE));
  for (const [sig, out] of [['symbol()', 'string'], ['decimals()', 'uint8'], ['totalSupply()', 'uint256']]) console.log('LUTE', sig, (await call(C, LUTE, sig, [], out)).value);
  for (const [sig, out] of [['length()', 'uint256'], ['poolsLength()', 'uint256'], ['factory()', 'address'], ['factories(uint256)', 'address'], ['gaugeFactory()', 'address'], ['ve()', 'address'], ['_ve()', 'address'], ['minter()', 'address'], ['permissionRegistry()', 'address'], ['clFactory()', 'address'], ['algebraFactory()', 'address']]) {
    const r = await call(C, VOTER, sig, sig.includes('uint256)') ? [0] : [], out);
    console.log('voter', sig, r.value ?? r.error);
  }
  for (const [sig, out] of [['active_period()', 'uint256'], ['weekly()', 'uint256'], ['teamRate()', 'uint256'], ['PRECISION()', 'uint256']]) console.log('minter', sig, String((await call(C, MINTER, sig, [], out)).value));
  let n = 0;
  while (n < 500 && (await call(C, VOTER, "pools(uint256)", [n], "address")).value) n++;
  console.log('pools', n);
  for (let i = 0; i < n; i++) {
    const pool = (await call(C, VOTER, 'pools(uint256)', [i], 'address')).value;
    const gauge = (await call(C, VOTER, 'poolToGauge(address)', [pool], 'address')).value;
    const t0 = (await call(C, pool, 'token0()', [], 'address')).value;
    const t1 = (await call(C, pool, 'token1()', [], 'address')).value;
    const s0 = (await call(C, t0, 'symbol()', [], 'string')).value;
    const s1 = (await call(C, t1, 'symbol()', [], 'string')).value;
    const gs = await call(C, pool, 'globalState()', [], 'uint160,int24,uint16,uint8,uint16,bool');
    const ts = (await call(C, pool, 'tickSpacing()', [], 'int24')).value;
    const liq = (await call(C, pool, 'liquidity()', [], 'uint128')).value;
    const factory = (await call(C, pool, 'factory()', [], 'address')).value;
    const plugin = (await call(C, pool, 'plugin()', [], 'address')).value;
    console.log(i, pool, `${s0}/${s1}`, 'ts', String(ts), 'fee', gs.value ? `${gs.value[2]} comm ${gs.value[4]}` : gs.error, 'L', String(liq), 'gauge', gauge, 'factory', factory, 'plugin', plugin);
  }
})();

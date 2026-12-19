// Alandale: Algebra plugin of a pool (farming incentive, virtual pool) and the factory (read only).
const { call, code } = require('./rpc.cjs');
const C = 4663;
const FACTORY = '0x16494A80E08Bcb9285D87b67149d7b01774D82F8';
const POOLS = process.argv.slice(2);
(async () => {
  for (const [sig, t] of [['poolDeployer()', 'address'], ['owner()', 'address'], ['defaultCommunityFee()', 'uint16'], ['defaultTickspacing()', 'int24'], ['defaultPluginFactory()', 'address'], ['vaultFactory()', 'address'], ['communityVault()', 'address'], ['defaultFee()', 'uint16']]) {
    const r = await call(C, FACTORY, sig, [], t);
    console.log('factory', sig, r.value === undefined ? r.error : String(r.value));
  }
  const pf = (await call(C, FACTORY, 'defaultPluginFactory()', [], 'address')).value;
  if (pf) for (const [sig, t] of [['farmingAddress()', 'address'], ['algebraFactory()', 'address'], ['defaultBaseFee()', 'uint16']]) {
    const r = await call(C, pf, sig, [], t);
    console.log('pluginFactory', sig, r.value === undefined ? r.error : String(r.value));
  }
  for (const pool of POOLS) {
    const plugin = (await call(C, pool, 'plugin()', [], 'address')).value;
    const out = { pool, plugin };
    for (const [sig, t] of [['incentive()', 'address'], ['getCurrentFee()', 'uint16'], ['pool()', 'address'], ['_getPluginInLegacyMode()', 'bool']]) {
      const r = await call(C, plugin, sig, [], t);
      out[sig] = r.value === undefined ? r.error : String(r.value);
    }
    const vp = out['incentive()'];
    if (vp && vp.startsWith('0x') && !/^0x0+$/.test(vp)) {
      for (const [sig, t] of [['rewardRates()', 'uint128,uint128'], ['currentLiquidity()', 'uint128'], ['rewardReserves()', 'uint128,uint128'], ['farmingAddress()', 'address'], ['plugin()', 'address']]) {
        const r = await call(C, vp, sig, [], t);
        out['vp.' + sig] = r.value === undefined ? r.error : String(r.value);
      }
    }
    console.log(JSON.stringify(out));
  }
})();

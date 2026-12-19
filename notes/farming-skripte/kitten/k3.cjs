// KittenSwap: find periphery contracts among the CREATE addresses of the factory owner (read only).
const { getCreateAddress } = require('ethers');
const { q, code } = require('./lib.cjs');
const { rpc } = require('./rpc.cjs');
const F = '0x5f95E92c338e6453111Fc55ee66D4AafccE661A7';
(async () => {
  const who = process.argv[2] || '0x907438e82802C48d754EA87910feaCCbe7ecd063';
  const n = parseInt((await rpc(999, 'eth_getTransactionCount', [who, 'latest'])).result, 16);
  console.log('nonce of', who, n);
  for (let i = 0; i < Math.min(n, Number(process.argv[3] || 80)); i++) {
    const a = getCreateAddress({ from: who, nonce: i });
    const c = await code(999, a);
    if (!c) continue;
    const fac = await q(999, a, 'factory()', 'address');
    const nm = await q(999, a, 'name()', 'string');
    const dep = await q(999, a, 'poolDeployer()', 'address');
    console.log(i, a, 'code', c, 'factory', fac, 'name', nm, 'deployer', dep);
  }
})();

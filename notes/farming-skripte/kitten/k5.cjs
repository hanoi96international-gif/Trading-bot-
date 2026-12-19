// KittenSwap: deployer of the pools without farm, from positions of the position manager (read only).
const { rpc, call } = require('./rpc.cjs');
const { q } = require('./lib.cjs');
const { id, AbiCoder, getAddress } = require('ethers');
const NPM = '0x9ea4459c8DefBF561495d95414b9CF1E2242a3E2', F = '0x5f95E92c338e6453111Fc55ee66D4AafccE661A7';
const WANT = (process.argv[2] || '0x65818645F86F5019680Ad79Ba7606943D672A5e9').toLowerCase();
(async () => {
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const ev = id('IncreaseLiquidity(uint256,uint128,uint128,uint256,uint256,address)');
  const seen = new Map();
  for (let k = 0; k < 30 && seen.size < 40; k++) {
    const to = head - k * 1000, from = to - 999;
    const r = await rpc(999, 'eth_getLogs', [{ address: NPM, topics: [ev], fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    for (const l of r.result || []) {
      const [, , , , pool] = AbiCoder.defaultAbiCoder().decode(['uint128', 'uint128', 'uint256', 'uint256', 'address'], l.data);
      const tokenId = BigInt(l.topics[1]);
      if (!seen.has(pool.toLowerCase())) seen.set(pool.toLowerCase(), tokenId);
    }
  }
  console.log('pools with recent liquidity', seen.size);
  const deployers = new Map();
  for (const [pool, tokenId] of seen) {
    const p = await call(999, NPM, 'positions(uint256)', [tokenId], 'uint88,address,address,address,address,int24,int24,uint128,uint256,uint256,uint128,uint128');
    if (!p.value) { console.log(pool, tokenId, 'positions err', p.error); continue; }
    const dep = p.value[4];
    const comm = await q(999, pool, 'globalState()', 'uint160,int24,uint16,uint8,uint16,bool');
    const ts = await q(999, pool, 'tickSpacing()', 'int24');
    const sym0 = await q(999, p.value[2], 'symbol()', 'string'), sym1 = await q(999, p.value[3], 'symbol()', 'string');
    console.log(pool, sym0 + '/' + sym1, 'deployer', dep, 'ts', ts, 'communityFee', comm.split(',')[4], pool === WANT ? '<== wanted' : '');
    deployers.set(dep, (deployers.get(dep) || 0) + 1);
  }
  console.log([...deployers]);
})();

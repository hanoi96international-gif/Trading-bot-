// Hybra: staked token ids (NFTs held by the gauge) and the gauge's unknown getters called with such an id. Read-only.
const { q, rpc, sleep } = require('./lib.cjs');
const G = process.argv[2] || '0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C';
const NPM = '0xcc9E3991360229Fd13694022b9456D371f1a2568';
(async () => {
  const n = Number(await q(999, NPM, 'balanceOf(address)', 'uint256', [G]));
  console.log('NFTs in gauge', n, 'npm totalSupply', await q(999, NPM, 'totalSupply()', 'uint256'));
  const ids = [];
  for (let i = 0; i < Math.min(n, 4); i++) ids.push(await q(999, NPM, 'tokenOfOwnerByIndex(address,uint256)', 'uint256', [G, i]));
  console.log('ids', ids.join(','));
  for (const tid of ids.slice(0, 2)) {
    console.log('id', tid, 'positions', await q(999, NPM, 'positions(uint256)', 'uint96,address,address,address,int24,int24,int24,uint128,uint256,uint256,uint128,uint128', [tid]));
    console.log('  earned', await q(999, G, 'earned(uint256)', 'uint256', [tid]), 'balanceOf(uint256)', await q(999, G, 'balanceOf(uint256)', 'uint256', [tid]));
    for (const sel of ['1755ff21', '833d3212', 'e6a1040e']) {
      await sleep(450);
      const data = '0x' + sel + BigInt(tid).toString(16).padStart(64, '0');
      const r = await rpc(999, 'eth_call', [{ to: G, data }, 'latest']);
      const r0 = await rpc(999, 'eth_call', [{ to: G, data: '0x' + sel }, 'latest']);
      console.log('  ', sel, 'with id', (r.result || JSON.stringify(r.error)).slice(0, 200), '| no args', (r0.result || JSON.stringify(r0.error)).slice(0, 200));
    }
  }
})();

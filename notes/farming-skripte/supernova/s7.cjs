// Supernova CL (Ethereum): all positions of the position manager over Multicall3 → each deployer and the tick spacings of all its pools,
// how many are farmed. Read-only.
const { Interface } = require('ethers');
const { rpc } = require('./rpc.cjs');
const { q } = require('./lib.cjs');
const C = 1;
const NPM = '0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa';
const FC = '0x428EA5b4ac84aB687851E6A2688411BDbd6C91AF';
const FACTORY = '0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55';
const MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
const mc = new Interface(['function aggregate3((address,bool,bytes)[]) view returns ((bool,bytes)[])']);
const npm = new Interface(['function positions(uint256) view returns (uint88,address,address,address,address,int24,int24,uint128,uint256,uint256,uint128,uint128)',
  'function tokenFarmedIn(uint256) view returns (address)']);
async function batch(calls) {
  const r = await rpc(C, 'eth_call', [{ to: MC, data: mc.encodeFunctionData('aggregate3', [calls.map((c) => [c.to, true, c.data])]) }, 'latest']);
  if (r.error) throw new Error(JSON.stringify(r.error));
  return mc.decodeFunctionResult('aggregate3', r.result)[0];
}
(async () => {
  const total = 12500;
  const deps = new Map();
  let live = 0, farmed = 0;
  for (let start = 1; start <= total; start += 400) {
    const ids = Array.from({ length: 400 }, (_, i) => start + i);
    const res = await batch(ids.flatMap((i) => [{ to: NPM, data: npm.encodeFunctionData('positions', [i]) }, { to: NPM, data: npm.encodeFunctionData('tokenFarmedIn', [i]) }]));
    for (let k = 0; k < ids.length; k++) {
      const [ok, data] = res[2 * k];
      if (!ok) continue;
      const p = npm.decodeFunctionResult('positions', data);
      const key = p[4].toLowerCase() + ' ' + p[2] + '/' + p[3];
      const e = deps.get(p[4].toLowerCase()) || { n: 0, liveN: 0, farmedN: 0, pairs: new Map() };
      e.n++;
      if (p[7] > 0n) { e.liveN++; live++; }
      const [ok2, d2] = res[2 * k + 1];
      if (ok2 && npm.decodeFunctionResult('tokenFarmedIn', d2)[0].toLowerCase() === FC.toLowerCase()) { e.farmedN++; farmed++; }
      e.pairs.set(p[2] + '/' + p[3], (e.pairs.get(p[2] + '/' + p[3]) || 0) + 1);
      deps.set(p[4].toLowerCase(), e);
    }
  }
  console.log('positions with liquidity', live, 'farmed', farmed);
  for (const [d, e] of deps) {
    const [t0, t1] = [...e.pairs.keys()][0].split('/');
    const pool = d === '0x0000000000000000000000000000000000000000' ? await q(C, FACTORY, 'poolByPair(address,address)', 'address', [t0, t1]) : await q(C, FACTORY, 'customPoolByPair(address,address,address)', 'address', [d, t0, t1]);
    const tss = new Set(); for (const pr of e.pairs.keys()) { const [a, b] = pr.split("/"); const pl = d === "0x0000000000000000000000000000000000000000" ? await q(C, FACTORY, "poolByPair(address,address)", "address", [a, b]) : await q(C, FACTORY, "customPoolByPair(address,address,address)", "address", [d, a, b]); tss.add(await q(C, pl, "tickSpacing()", "int24")); } console.log("deployer", d, "positions", e.n, "live", e.liveN, "farmed", e.farmedN, "pairs", e.pairs.size, "tickSpacings", [...tss].join(","));
  }
})();

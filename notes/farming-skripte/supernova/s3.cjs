// Supernova CL (Ethereum): deployers of the positions (sample of the position manager) and senders of swaps. Read-only.
const { q, rpc } = require('./lib.cjs');
const { block } = require('./rpc.cjs');
const C = 1;
const NPM = '0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa';
const FACTORY = '0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55';
const POOLS = ['0xde758db54c1b4a87b06b34b30ef0a710dc35388f', '0x2beb35e78c9427899353c41c96bcc96c5647ec63', '0xa65637601a767e247b6e24613ab40f78ad559e71',
  '0xed1050e2fe96f7327dc659613c79e41458e9cf05', '0x55347b4ab701ab54ee394f20020175bb385ca725'];
(async () => {
  const total = Number(await q(C, NPM, 'totalSupply()', 'uint256'));
  const deployers = new Map();
  for (let i = 0; i < 40; i++) {
    const idx = Math.floor((total - 1) * i / 39);
    const id = await q(C, NPM, 'tokenByIndex(uint256)', 'uint256', [idx]);
    const pos = await q(C, NPM, 'positions(uint256)', 'uint88,address,address,address,address,int24,int24,uint128,uint256,uint256,uint128,uint128', [id]);
    const f = pos.split(',');
    const dep = f[4];
    if (!deployers.has(dep)) deployers.set(dep, { n: 0, pairs: new Set() });
    deployers.get(dep).n++; deployers.get(dep).pairs.add(f[2] + '/' + f[3]);
  }
  for (const [dep, v] of deployers) {
    const pair = [...v.pairs][0].split('/');
    const pool = await q(C, FACTORY, 'customPoolByPair(address,address,address)', 'address', [dep, pair[0], pair[1]]);
    const ts = await q(C, pool, 'tickSpacing()', 'int24');
    const depFactory = await q(C, dep, 'factory()', 'address');
    console.log('deployer', dep, 'positions', v.n, 'pool', pool, 'tickSpacing', ts, 'deployer.factory', depFactory);
  }
  // pools of DefiLlama: tick spacing, and which deployer has them
  for (const p of POOLS) {
    const [t0, t1, ts] = [await q(C, p, 'token0()', 'address'), await q(C, p, 'token1()', 'address'), await q(C, p, 'tickSpacing()', 'int24')];
    const hits = [];
    for (const dep of deployers.keys()) if ((await q(C, FACTORY, 'customPoolByPair(address,address,address)', 'address', [dep, t0, t1])).toLowerCase() === p) hits.push(dep);
    console.log('pool', p, 'ts', ts, 'deployer', hits.join(','));
  }
  // swap senders of the WETH/USDT pool
  const head = await block(C);
  const topic = '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67'; // Uniswap-style Swap
  for (const t of [topic, null]) {
    const r = await rpc(C, 'eth_getLogs', [{ address: POOLS[0], fromBlock: '0x' + (head - 5000).toString(16), toBlock: 'latest', ...(t ? { topics: [t] } : {}) }]);
    const logs = r.result || [];
    const by = new Map();
    for (const l of logs) { const k = l.topics[0] + ' ' + (l.topics[1] || ''); by.set(k, (by.get(k) || 0) + 1); }
    console.log('logs', t ? 'swap' : 'all', logs.length, r.error ? JSON.stringify(r.error) : '', [...by].slice(0, 12));
    if (!t) break;
  }
})();

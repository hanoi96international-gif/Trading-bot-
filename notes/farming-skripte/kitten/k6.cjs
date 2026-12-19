// KittenSwap: who adds liquidity to a pool (owner topic of the pool's Mint/Burn events), read only.
const { rpc } = require('./rpc.cjs');
const { q, code } = require('./lib.cjs');
const pool = process.argv[2] || '0x65818645F86F5019680Ad79Ba7606943D672A5e9';
(async () => {
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const owners = new Map();
  for (let k = 0; k < 15; k++) {
    const to = head - k * 1000, from = to - 999;
    const r = await rpc(999, 'eth_getLogs', [{ address: pool, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    for (const l of r.result || []) if (l.topics.length === 4) { const o = '0x' + l.topics[1].slice(26); owners.set(o + ' ' + l.topics[0].slice(0, 10), (owners.get(o + ' ' + l.topics[0].slice(0, 10)) || 0) + 1); }
  }
  for (const [k, n] of owners) { const a = k.split(' ')[0]; console.log(k, n, 'code', await code(999, a), 'name', await q(999, a, 'name()', 'string'), 'symbol', await q(999, a, 'symbol()', 'string')); }
})();

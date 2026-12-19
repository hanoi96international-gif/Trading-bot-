// KittenSwap: who calls swap() on the pools (topic 1 of the Swap event) in recent blocks (read only).
const { rpc } = require('./rpc.cjs');
const { q, code } = require('./lib.cjs');
const pools = ['0x12Df9913E9E08453440e3C4B1aE73819160b513E', '0x65818645F86F5019680Ad79Ba7606943D672A5e9', '0x71d1FDE797e1810711E4C9abcFcA6Ef04C266196'];
(async () => {
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const count = new Map(); const topics = new Map();
  for (let k = 0; k < 6; k++) {
    const to = head - k * 1000, from = to - 999;
    const r = await rpc(999, 'eth_getLogs', [{ address: pools, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    if (!r.result) { console.log('err', JSON.stringify(r.error).slice(0, 120)); continue; }
    for (const l of r.result) { topics.set(l.topics[0], (topics.get(l.topics[0]) || 0) + 1); if (l.topics.length >= 3) { const s = '0x' + l.topics[1].slice(26); count.set(s, (count.get(s) || 0) + 1); } }
  }
  console.log('event topics', [...topics]);
  for (const [a, n] of [...count].sort((x, y) => y[1] - x[1]).slice(0, 12)) {
    console.log(a, n, 'code', await code(999, a), 'factory', await q(999, a, 'factory()', 'address'), 'poolDeployer', await q(999, a, 'poolDeployer()', 'address'), 'WNativeToken', await q(999, a, 'WNativeToken()', 'address'));
  }
})();

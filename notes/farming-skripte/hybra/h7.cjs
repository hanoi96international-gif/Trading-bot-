// Hybra: senders of recent Swap events of the pools (routers and aggregators). Read-only.
const { rpc, sleep, id } = require('./rpc.cjs');
const POOLS = process.argv.slice(2).length ? process.argv.slice(2) : ['0x4C3078122fE4F946A6Dd3bFF487C19661DeA9314'];
const SWAP = id('Swap(address,address,int256,int256,uint160,uint128,int24)');
(async () => {
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const senders = {};
  for (let i = 0; i < 12; i++) {
    const to = head - i * 1000, from = to - 999;
    const r = await rpc(999, 'eth_getLogs', [{ address: POOLS, topics: [SWAP], fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    if (r.error) { console.log('err', r.error.message); await sleep(2000); continue; }
    for (const l of r.result) { const s = '0x' + l.topics[1].slice(26); senders[s] = (senders[s] || 0) + 1; }
    await sleep(400);
  }
  console.log('head', head, senders);
})();

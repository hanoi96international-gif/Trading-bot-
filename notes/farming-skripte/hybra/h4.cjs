// Hybra: recent logs of a gauge (event topics and the transactions behind them). Read-only.
const { rpc, sleep } = require('./rpc.cjs');
const G = (process.argv[2] || '0xa26921d56981fA43BA598428ea0C4Dd6De89CB8C').toLowerCase();
const SPANS = Number(process.argv[3] || 40);
(async () => {
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const topics = {}; const txs = new Set();
  for (let i = 0; i < SPANS; i++) {
    const to = head - i * 1000, from = to - 999;
    const r = await rpc(999, 'eth_getLogs', [{ address: G, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    if (r.error) { console.log('err', r.error.message); await sleep(1500); continue; }
    for (const l of r.result) { topics[l.topics[0]] = (topics[l.topics[0]] || 0) + 1; txs.add(l.transactionHash + ' ' + parseInt(l.blockNumber, 16) + ' ' + l.topics[0].slice(0, 10)); }
    await sleep(300);
  }
  console.log('head', head, 'topics', topics);
  console.log([...txs].slice(0, 40).join('\n'));
})();

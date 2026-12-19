// Alandale: wallets that claimed LUTE at the GaugeRewarder (its events), their claimed() and the server's answer
// (GET app.alandale.xyz/api/claim?address=), read only.
const { rpc, block, call } = require('./rpc.cjs');
const { getAddress } = require('ethers');
const C = 4663;
const REWARDER = '0x8A76f49e091F21C896122B4879541930322b799D';
(async () => {
  const latest = await block(C);
  const topics = {}; const wallets = new Set();
  for (let to = latest; to > latest - 3_000_000 && wallets.size < 3; to -= 100_000) {
    const r = await rpc(C, 'eth_getLogs', [{ address: REWARDER, fromBlock: '0x' + Math.max(0, to - 99_999).toString(16), toBlock: '0x' + to.toString(16) }]);
    if (r.error) { console.log('err', r.error.message); continue; }
    for (const log of r.result) {
      topics[log.topics[0]] = (topics[log.topics[0]] ?? 0) + 1;
      // 0x34fc…: the claim of a wallet (not indexed: wallet, amount, claimed so far); 0x5297…: a gauge hands over LUTE
      if (log.topics[0].startsWith('0x34fcbac0')) wallets.add(getAddress('0x' + log.data.slice(26, 66)));
    }
  }
  console.log('events', topics);
  for (const w of [...wallets].slice(0, 3)) {
    const claimed = (await call(C, REWARDER, 'claimed(address)', [w], 'uint256')).value;
    const res = await fetch(`https://app.alandale.xyz/api/claim?address=${w.toLowerCase()}`);
    const body = await res.text();
    console.log(w, 'claimed', String(claimed), 'HTTP', res.status, body.slice(0, 400));
  }
})();

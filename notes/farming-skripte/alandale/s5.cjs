// Alandale: where the LUTE of a gauge go (LUTE balance, Transfer logs from and to the gauge since the last epoch).
const { call, rpc, block } = require('./rpc.cjs');
const { id, zeroPadValue, getAddress } = require('ethers');
const C = 4663;
const LUTE = '0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA';
const TRANSFER = id('Transfer(address,address,uint256)');
const gauge = process.argv[2];
const span = Number(process.argv[3] ?? 2_000_000);
(async () => {
  console.log('LUTE in gauge', String((await call(C, LUTE, 'balanceOf(address)', [gauge], 'uint256')).value));
  const latest = await block(C);
  const topic = zeroPadValue(gauge, 32);
  const seen = {};
  for (let to = latest; to > latest - span; to -= 100_000) {
    const from = Math.max(0, to - 99_999);
    for (const topics of [[TRANSFER, topic], [TRANSFER, null, topic]]) {
      const r = await rpc(C, 'eth_getLogs', [{ address: LUTE, fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics }]);
      if (r.error) { console.log('err', r.error.message); continue; }
      for (const log of r.result) {
        const a = getAddress('0x' + log.topics[1].slice(26)), b = getAddress('0x' + log.topics[2].slice(26));
        const key = `${a} -> ${b}`;
        seen[key] = (seen[key] ?? 0n) + BigInt(log.data);
        console.log(parseInt(log.blockNumber, 16), key, Number(BigInt(log.data)) / 1e18, log.transactionHash);
      }
    }
  }
  console.log(seen);
})();

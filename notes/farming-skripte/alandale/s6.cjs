// Alandale: who mints in a pool (the position manager) and who swaps (routers), from the pool's events (read only).
const { rpc, block, call, code } = require('./rpc.cjs');
const { id, getAddress } = require('ethers');
const C = 4663;
const pool = process.argv[2];
const span = Number(process.argv[3] ?? 3_000_000);
const MINT = id('Mint(address,address,int24,int24,uint128,uint256,uint256)');
const SWAP = id('Swap(address,address,int256,int256,uint160,uint128,int24)');
(async () => {
  const latest = await block(C);
  const owners = {}, senders = {};
  for (let to = latest; to > latest - span; to -= 100_000) {
    const r = await rpc(C, 'eth_getLogs', [{ address: pool, fromBlock: '0x' + Math.max(0, to - 99_999).toString(16), toBlock: '0x' + to.toString(16) }]);
    if (r.error) { console.log('err', r.error.message); continue; }
    for (const log of r.result) {
      if (log.topics[0] === MINT) { const o = getAddress('0x' + log.topics[1].slice(26)); owners[o] = (owners[o] ?? 0) + 1; }
      else if (log.topics[0] === SWAP) { const s = getAddress('0x' + log.topics[1].slice(26)); senders[s] = (senders[s] ?? 0) + 1; }
    }
    if (Object.keys(owners).length && Object.keys(senders).length > 2) break;
  }
  console.log('mint owners', owners);
  console.log('swap senders', senders);
  for (const a of [...Object.keys(owners), ...Object.keys(senders)]) {
    const out = [a, 'code', await code(C, a)];
    for (const [s, t] of [['name()', 'string'], ['factory()', 'address'], ['poolDeployer()', 'address'], ['farmingCenter()', 'address'], ['WNativeToken()', 'address']]) {
      const r = await call(C, a, s, [], t); if (r.value !== undefined) out.push(`${s}=${r.value}`);
    }
    console.log(out.join(' '));
  }
})();

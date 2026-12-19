// Hybra: all pools of the factory with a gauge (via Multicall3), NFTs per gauge, recent Deposit events (stakers). Read-only.
const { Interface, AbiCoder } = require('ethers');
const { rpc, sleep, id } = require('./rpc.cjs');
const F = '0x32b9dA73215255d50D84FeB51540B75acC1324c2', NPM = '0xcc9E3991360229Fd13694022b9456D371f1a2568', MC = '0xcA11bde05977b3631167028862bE2a173976CA11';
const mc = new Interface(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])']);
const fi = new Interface(['function allPoolsLength() view returns (uint256)', 'function allPools(uint256) view returns (address)', 'function gauge() view returns (address)', 'function balanceOf(address) view returns (uint256)']);
async function many(calls) { const out = []; for (let i = 0; i < calls.length; i += 300) { await sleep(500); const r = await rpc(999, 'eth_call', [{ to: MC, data: mc.encodeFunctionData('aggregate3', [calls.slice(i, i + 300).map(([t, d]) => ({ target: t, allowFailure: true, callData: d }))]) }, 'latest']); out.push(...mc.decodeFunctionResult('aggregate3', r.result)[0]); } return out; }
(async () => {
  const [[, n]] = await many([[F, fi.encodeFunctionData('allPoolsLength')]]);
  const len = Number(fi.decodeFunctionResult('allPoolsLength', n)[0]);
  const pools = (await many([...Array(len).keys()].map((i) => [F, fi.encodeFunctionData('allPools', [i])]))).map((r) => fi.decodeFunctionResult('allPools', r.returnData)[0]);
  const gauges = (await many(pools.map((p) => [p, fi.encodeFunctionData('gauge')]))).map((r) => r.success && r.returnData.length >= 66 ? fi.decodeFunctionResult('gauge', r.returnData)[0] : null);
  const withG = pools.map((p, i) => [p, gauges[i]]).filter(([, g]) => g && !/^0x0+$/.test(g));
  const counts = (await many(withG.map(([, g]) => [NPM, fi.encodeFunctionData('balanceOf', [g])]))).map((r) => Number(fi.decodeFunctionResult('balanceOf', r.returnData)[0]));
  console.log('pools', len, 'with gauge', withG.length, 'NFTs in gauges', counts.reduce((a, b) => a + b, 0), 'max', Math.max(...counts));
  const head = parseInt((await rpc(999, 'eth_blockNumber', [])).result, 16);
  const DEP = id('Deposit(address,uint256)');
  const found = [];
  for (let i = 0; i < Number(process.argv[2] || 20) && found.length < 3; i++) {
    const to = head - i * 1000, from = to - 999; await sleep(400);
    const r = await rpc(999, 'eth_getLogs', [{ address: withG.map(([, g]) => g), topics: [DEP], fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16) }]);
    if (r.error) { console.log('err', r.error.message); continue; }
    for (const l of r.result) found.push({ gauge: l.address, user: '0x' + l.topics[1].slice(26), tokenId: BigInt(l.data).toString(), block: parseInt(l.blockNumber, 16) });
  }
  console.log(JSON.stringify(found.slice(0, 5)));
  require('fs').writeFileSync(process.env.OUT || '/dev/null', JSON.stringify({ withG, counts, found }));
})();

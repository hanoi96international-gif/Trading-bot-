// Supernova CL (Ethereum): which swap sender is the SwapRouter of the factory; custom pool deployers from the factory's logs. Read-only.
const { q, sels, id } = require('./lib.cjs');
const { rpc, block } = require('./rpc.cjs');
const C = 1;
const FACTORY = '0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55';
const SENDERS = ['0x6747bcaf9bd5a5f0758cbe08903490e45ddfacb5', '0x72d63a5b080e1b89cc93f9b9f50cbfa5e291c8ac', '0x8f10b468b06c6fd214b65f87778827f7d113f996',
  '0xbd7695989d5f0c15f3567f97e7269045c9c147f9', '0x9fc77f4251840037858a78fc29cd0a79d062d438', '0x47d4319e954d0899a49216ecdd17989be31eaa05'];
(async () => {
  for (const s of SENDERS) {
    const f = await q(C, s, 'factory()', 'address'), d = await q(C, s, 'poolDeployer()', 'address'), w = await q(C, s, 'WNativeToken()', 'address');
    const qv = await q(C, s, 'quoterV2()', 'address');
    const ss = await sels(C, s, ['exactInputSingle((address,address,address,address,uint256,uint256,uint256,uint160))', 'algebraSwapCallback(int256,int256,bytes)',
      'quoteExactInputSingle((address,address,address,uint256,uint160))']);
    console.log(s, 'factory', f, 'deployer', d, 'wnative', w, 'quoterV2', qv, 'size', ss.size, 'found', ss.found.join(' '));
  }
  const topic = id('CustomPool(address,address,address,address)');
  const head = await block(C);
  const r = await rpc(C, 'eth_getLogs', [{ address: FACTORY, fromBlock: '0x0', toBlock: 'latest', topics: [topic] }]);
  console.log('CustomPool logs', r.error ? JSON.stringify(r.error).slice(0, 300) : r.result.length, 'head', head);
  if (r.result) {
    const deps = new Map();
    for (const l of r.result) { const d = '0x' + l.topics[1].slice(26); deps.set(d, (deps.get(d) || 0) + 1); }
    for (const [d, n] of deps) {
      const l = r.result.find((x) => '0x' + x.topics[1].slice(26) === d);
      const pool = '0x' + l.data.slice(26, 66);
      console.log('deployer', d, 'pools', n, 'first pool', pool, 'tickSpacing', await q(C, pool, 'tickSpacing()', 'int24'), 'first block', parseInt(l.blockNumber, 16));
    }
  }
})();

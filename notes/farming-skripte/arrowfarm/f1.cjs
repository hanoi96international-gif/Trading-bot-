// Arrowfarm (Robinhood Chain): vault factory, vaults it created, what they hold and who earns ARROWFARM (read only).
const { rpc } = require('./rpc.cjs');
const { q, impl, code, id } = require('./lib.cjs');
const { multi } = require('./mc.cjs');
const C = 4663;
const VF = '0x086d837E84A59aB0E91861A773c8130ce4265440';
const SF = '0xd626504db63FBe10Ea98a99f52717c5315e9eD46';
const ARROW = '0x416D0C4B431Cfa33b4A4974e3DfC9f5089137148';
(async () => {
  console.log('code factory', await code(C, VF), 'strategy factory', await code(C, SF), 'ARROWFARM', await code(C, ARROW));
  for (const [s, o] of [['symbol()', 'string'], ['decimals()', 'uint8'], ['totalSupply()', 'uint256'], ['owner()', 'address'], ['minter()', 'address']]) console.log('ARROWFARM', s, await q(C, ARROW, s, o));
  const latest = parseInt((await rpc(C, 'eth_blockNumber', [])).result, 16);
  const topic = id('ProxyCreated(address)');
  const vaults = [];
  for (let from = 67633904; from <= latest; from += 100000) {
    const r = await rpc(C, 'eth_getLogs', [{ address: VF, topics: [topic], fromBlock: '0x' + from.toString(16), toBlock: '0x' + Math.min(latest, from + 99999).toString(16) }]);
    if (r.error) { console.log('logs error', from, r.error.message); continue; }
    for (const l of r.result) vaults.push('0x' + l.data.slice(26, 66));
  }
  console.log('blocks', 67633904, '..', latest, 'vaults', vaults.length);
  const names = await multi(C, vaults.map((v) => ({ to: v, sig: 'name()', out: 'string' })));
  const strat = await multi(C, vaults.map((v) => ({ to: v, sig: 'strategy()', out: 'address' })));
  const ts = await multi(C, vaults.map((v) => ({ to: v, sig: 'totalSupply()', out: 'uint256' })));
  const nft = await multi(C, vaults.map((v) => ({ to: v, sig: 'supportsInterface(bytes4)', args: ['0x80ac58cd'], out: 'bool' })));
  vaults.forEach((v, i) => console.log(v, JSON.stringify(names[i]), 'strategy', strat[i], 'supply', String(ts[i]), 'erc721', nft[i] ?? false));
  // biggest holders of ARROWFARM emissions: Transfer events from 0x0 (mints) give the minter/chef target
  const tTopic = id('Transfer(address,address,uint256)');
  const r = await rpc(C, 'eth_getLogs', [{ address: ARROW, topics: [tTopic, '0x' + '0'.repeat(64)], fromBlock: '0x' + (latest - 99999).toString(16), toBlock: '0x' + latest.toString(16) }]);
  const to = {}; (r.result || []).forEach((l) => { const a = '0x' + l.topics[2].slice(26); to[a] = (to[a] || 0) + 1; });
  console.log('ARROWFARM mints in the last 100k blocks to', to, r.error ? r.error.message : '');
})();

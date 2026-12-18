// Read-only JSON-RPC helper (no keys, no transactions).
const { Interface, AbiCoder, getAddress, id } = require('/home/user/Trading-bot-/node_modules/ethers');
const RPC = {
  999: 'https://rpc.hyperliquid.xyz/evm', 4663: 'https://rpc.mainnet.chain.robinhood.com', 8453: 'https://mainnet.base.org',
  56: 'https://bsc-rpc.publicnode.com', 43114: 'https://avalanche-c-chain-rpc.publicnode.com', 1: 'https://ethereum-rpc.publicnode.com',
  42161: 'https://arb1.arbitrum.io/rpc', 137: 'https://polygon-bor-rpc.publicnode.com', 10: 'https://mainnet.optimism.io',
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function rpc(chain, method, params, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(RPC[chain], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      const t = await r.text();
      let j; try { j = JSON.parse(t); } catch { throw new Error('bad json ' + t.slice(0, 80)); }
      if (j.error) { if (/rate|limit|exceed|busy|timeout/i.test(j.error.message)) throw new Error('rl ' + j.error.message); return { error: j.error }; }
      return { result: j.result };
    } catch (e) { if (i === tries - 1) return { error: { message: e.message } }; await sleep(800 * (i + 1) + (chain == 999 ? 1500 : 0)); }
  }
}
async function call(chain, to, sig, args = [], outTypes) {
  const iface = new Interface([`function ${sig}${outTypes ? ` view returns (${outTypes})` : ''}`]);
  const fn = iface.fragments[0];
  const data = iface.encodeFunctionData(fn, args);
  const r = await rpc(chain, 'eth_call', [{ to, data }, 'latest']);
  if (r.error) return { error: r.error.message || JSON.stringify(r.error) };
  if (!outTypes) return { raw: r.result };
  try { const dec = iface.decodeFunctionResult(fn, r.result); return { value: dec.length === 1 ? dec[0] : dec }; } catch (e) { return { error: 'decode: ' + r.result.slice(0, 80) }; }
}
async function code(chain, addr) { const r = await rpc(chain, 'eth_getCode', [addr, 'latest']); return r.result ? (r.result.length - 2) / 2 : r.error; }
async function block(chain) { const r = await rpc(chain, 'eth_blockNumber', []); return parseInt(r.result, 16); }
async function logs(chain, filter) { const r = await rpc(chain, 'eth_getLogs', [filter]); return r.result ?? r; }
function hasSelector(hex, sig) { const sel = id(sig).slice(2, 10); return hex.includes(sel); }
async function selectors(chain, addr, sigs) { const r = await rpc(chain, 'eth_getCode', [addr, 'latest']); const hex = r.result || ''; return Object.fromEntries(sigs.map((s) => [s, hasSelector(hex, s)])); }
module.exports = { rpc, call, code, block, logs, selectors, sleep, getAddress, id };

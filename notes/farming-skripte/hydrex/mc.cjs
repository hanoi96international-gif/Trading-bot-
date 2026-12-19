// Multicall3 helper (read only): many eth_calls in one request.
const { Interface } = require('ethers');
const { rpc } = require('./rpc.cjs');
const MC3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const mci = new Interface(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) view returns ((bool success,bytes returnData)[])']);
async function multi(chain, calls, size = 150) {
  // calls: [{to, sig, args, out}]
  const out = [];
  for (let i = 0; i < calls.length; i += size) {
    const part = calls.slice(i, i + size);
    const ifs = part.map((c) => new Interface([`function ${c.sig} view returns (${c.out})`]));
    const data = mci.encodeFunctionData('aggregate3', [part.map((c, k) => ({ target: c.to, allowFailure: true, callData: ifs[k].encodeFunctionData(ifs[k].fragments[0], c.args || []) }))]);
    const r = await rpc(chain, 'eth_call', [{ to: MC3, data }, 'latest']);
    if (r.error) throw new Error(JSON.stringify(r.error));
    const res = mci.decodeFunctionResult('aggregate3', r.result)[0];
    res.forEach((x, k) => { if (!x.success || x.returnData === '0x') { out.push(undefined); return; } try { const d = ifs[k].decodeFunctionResult(ifs[k].fragments[0], x.returnData); out.push(d.length === 1 ? d[0] : d); } catch { out.push(undefined); } });
  }
  return out;
}
module.exports = { multi };

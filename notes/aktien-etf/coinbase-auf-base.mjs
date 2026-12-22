// Coinbase's tokenized stocks on Base (addresses 0xb2000000000000000000…, Base's own token standard) in DefiLlama's
// pools, with name, symbol and contractURI, and whether the app's lists know them. The address and the contractURI are
// no proof of the issuer: anyone can make such a token (QUADRA, Basecat) and write any URI into it.
//   NODE_USE_ENV_PROXY=1 node notes/aktien-etf/coinbase-auf-base.mjs <parent of the folder cg-cache>
import { ethers } from 'ethers';
import { readFileSync } from 'node:fs';
const S = process.argv[2];
const list = JSON.parse(readFileSync(`${S}/cg-cache/llama-pools.json`, 'utf8')).data;
const M = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MI = new ethers.Interface(['function aggregate3(tuple(address target, bool allowFailure, bytes callData)[] calls) payable returns (tuple(bool success, bytes returnData)[])']);
const F = ['name() view returns (string)', 'symbol() view returns (string)', 'owner() view returns (address)', 'admin() view returns (address)', 'issuer() view returns (address)', 'totalSupply() view returns (uint256)', 'contractURI() view returns (string)', 'decimals() view returns (uint8)'];
const I = new ethers.Interface(F.map((f) => 'function ' + f)); const names = F.map((f) => f.split('(')[0]);
async function read(rpc, addrs) { const p = new ethers.JsonRpcProvider(rpc, undefined, { batchMaxCount: 1 }); const out = []; for (let s = 0; s < addrs.length; s += 12) { const part = addrs.slice(s, s + 12); const r = MI.decodeFunctionResult('aggregate3', await p.call({ to: M, data: MI.encodeFunctionData('aggregate3', [part.flatMap((t) => names.map((n) => [t, true, I.encodeFunctionData(n)]))]) }))[0]; part.forEach((t, i) => { const o = { t }; names.forEach((n, j) => { const [ok, d] = r[i * names.length + j]; try { if (ok) o[n] = String(I.decodeFunctionResult(n, d)[0]); } catch {} }); out.push(o); }); } p.destroy(); return out; }
const base = new Map(); for (const p of list) if (p.chain === 'Base') for (const t of p.underlyingTokens ?? []) if (/^0xb200000000000000000000/i.test(t ?? '')) base.set(t.toLowerCase(), (base.get(t.toLowerCase()) ?? 0) + p.tvlUsd);
const known = readFileSync('src/token-list-data.ts', 'utf8').toLowerCase() + readFileSync('src/rwa-data.ts', 'utf8').toLowerCase();
for (const o of await read('https://mainnet.base.org', [...base.keys()])) console.log(known.includes(o.t) ? 'bekannt' : 'NEU    ', Math.round(base.get(o.t) / 1000) + 'k', JSON.stringify(o).slice(0, 420));

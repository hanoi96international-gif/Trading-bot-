// is a token made (CREATE) by a contract that this wallet made (CREATE)? args: issuer chain wallet [most children] [most grandchildren]
import { keccak_256 } from '@noble/hashes/sha3';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { TOKEN_LIST } from '../../src/token-list-data.ts';
import { rpcUrls } from './knoten-liste.ts';
import { rpc } from './werk.ts';
const [issuer, chain, wallet, mostChildren = '3000', most = '700'] = process.argv.slice(2) as [string, string, string, string?, string?];
const own = new Map<string, string>();
for (const t of RWA_TOKENS) if (t.issuer === issuer) for (const c of t.chains) if (c.chainId === chain) own.set(c.address.toLowerCase().slice(2), t.symbol);
for (const r of TOKEN_LIST[chain] ?? []) if (r[5] === issuer) own.set(r[0].slice(2), r[1]);
const known = new Set([...own.keys()]);
function made(from: Uint8Array, nonce: number): Uint8Array {
  const n = nonce === 0 ? [0x80] : nonce < 0x80 ? [nonce] : nonce < 0x100 ? [0x81, nonce] : nonce < 0x10000 ? [0x82, nonce >> 8, nonce & 255] : [0x83, nonce >> 16, (nonce >> 8) & 255, nonce & 255];
  const out = new Uint8Array(22 + n.length);
  out[0] = 0xc0 + 21 + n.length; out[1] = 0x94; out.set(from, 2); out.set(n, 22);
  return keccak_256(out).subarray(12);
}
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const count = Math.min(Number(mostChildren), Number(await rpc(rpcUrls(chain)[0]!, 'eth_getTransactionCount', [wallet, 'latest'])));
const from = Uint8Array.from(Buffer.from(wallet.slice(2), 'hex'));
const until = Date.now() + 45_000;
const prefix = new Set([...known].map((a) => parseInt(a.slice(0, 8), 16)));
for (let n = 0; n < count && Date.now() < until; n++) {
  const child = made(from, n);
  const hits: string[] = [];
  for (let m = 1; m < Number(most); m++) { const g = made(child, m); if (prefix.has(((g[0]! << 24) | (g[1]! << 16) | (g[2]! << 8) | g[3]!) >>> 0) && known.has(hex(g))) hits.push(`${m} ${own.get(hex(g))}`); }
  if (hits.length) console.log(`${issuer} ${chain}: Fabrik 0x${hex(child)} (Nr. ${n} von ${wallet}): ${hits.length} von ${known.size}: ${hits.slice(0, 12).join(', ')}`);
}
console.log(`${issuer} ${chain} ${wallet}: ${count} Kinder geprüft${Date.now() >= until ? ' (Zeit um)' : ''}`);

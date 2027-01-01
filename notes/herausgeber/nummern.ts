// which known tokens are made with CREATE by one of these contracts (by its count), and how many it made. args: issuer chain factory…
import { getCreateAddress } from 'ethers';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { TOKEN_LIST } from '../../src/token-list-data.ts';
import { rpcUrls } from './knoten-liste.ts';
import { rpc } from './werk.ts';
const [issuer, chain, ...makers] = process.argv.slice(2) as [string, string, ...string[]];
const own = new Map<string, string>();
for (const t of RWA_TOKENS) if (t.issuer === issuer) for (const c of t.chains) if (c.chainId === chain) own.set(c.address.toLowerCase(), t.symbol);
for (const r of TOKEN_LIST[chain] ?? []) if (r[5] === issuer) own.set(r[0], r[1]);
for (const maker of makers) {
  const count = Number(await rpc(rpcUrls(chain)[0]!, 'eth_getTransactionCount', [maker, 'latest']));
  const code = await rpc(rpcUrls(chain)[0]!, 'eth_getCode', [maker, 'latest']);
  const hits: string[] = [];
  for (let n = 0; n < Math.min(count, 30_000); n++) { const a = getCreateAddress({ from: maker, nonce: n }).toLowerCase(); if (own.has(a)) hits.push(`${n} ${own.get(a)}`); }
  console.log(`${issuer} ${chain} ${maker}: Zähler ${count}, Code ${code.length / 2 - 1} B, ${hits.length} von ${own.size} bekannten: ${hits.slice(0, 12).join(', ')}`);
}

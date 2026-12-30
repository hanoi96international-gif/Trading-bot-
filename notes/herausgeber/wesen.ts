// what the contracts of each issuer have in common: code hash, implementation, beacon, admin, owner. args: chain ids (default all)
import { keccak256 } from 'ethers';
import { fundAddresses } from '../../src/fund-tokens.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { TOKEN_LIST } from '../../src/token-list-data.ts';
import { rpcUrls } from './knoten-liste.ts';
export const SLOTS = { impl: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc', admin: '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103', beacon: '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50' };
async function batch(url: string, calls: { method: string; params: unknown[] }[]): Promise<any[]> {
  for (let i = 0; ; i++) {
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calls.map((c, id) => ({ jsonrpc: '2.0', id, ...c }))), signal: AbortSignal.timeout(30_000) });
      const answer = await response.json();
      if (!Array.isArray(answer)) throw new Error(JSON.stringify(answer).slice(0, 200));
      const out: any[] = [];
      let limited = false;
      for (const a of answer) { if (a.error && /rate|limit|too many|429/i.test(a.error.message ?? '')) limited = true; out[a.id] = a.result; }
      if (limited && i < 6) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); continue; }
      return out;
    } catch (error) { if (i >= 5) throw error; await new Promise((r) => setTimeout(r, 1200 * (i + 1))); }
  }
}
export async function essence(chainId: string, addresses: readonly string[]) {
  const out = new Map<string, { code: string; size: number; impl: string; admin: string; beacon: string; owner: string }>();
  const url = rpcUrls(chainId)[0]!;
  const part = 10;
  const jobs = Array.from({ length: Math.ceil(addresses.length / part) }, (_, i) => addresses.slice(i * part, (i + 1) * part));
  let next = 0;
  await Promise.all(Array.from({ length: chainId === '4663' ? 2 : 4 }, async () => {
    while (next < jobs.length) {
      const list = jobs[next++]!;
      const answers = await batch(url, list.flatMap((a) => [
        { method: 'eth_getCode', params: [a, 'latest'] }, ...Object.values(SLOTS).map((slot) => ({ method: 'eth_getStorageAt', params: [a, slot, 'latest'] })), { method: 'eth_call', params: [{ to: a, data: '0x8da5cb5b' }, 'latest'] },
      ]));
      const address = (v: string | undefined) => (v && v.length === 66 && !/^0x0*$/.test(v) ? `0x${v.slice(26)}` : '');
      list.forEach((a, i) => { const [code, impl, admin, beacon, owner] = answers.slice(i * 5, i * 5 + 5); out.set(a, { code: code && code !== '0x' ? keccak256(code).slice(0, 10) : '-', size: ((code?.length ?? 2) - 2) / 2, impl: address(impl), admin: address(admin), beacon: address(beacon), owner: address(owner) }); });
    }
  }));
  return out;
}
if (process.argv[1]?.endsWith('wesen.ts')) {
  const chains = process.argv.slice(2);
  const issuerOf = new Map<string, string>();
  for (const t of RWA_TOKENS) for (const c of t.chains) issuerOf.set(`${c.chainId}:${c.address.toLowerCase()}`, t.issuer);
  for (const [chain, rows] of Object.entries(TOKEN_LIST)) for (const r of rows) if (['stock', 'fund', 'metal', 'commodity'].includes(r[4])) issuerOf.set(`${chain}:${r[0]}`, r[5] || 'ohne');
  void fundAddresses;
  const byChain = new Map<string, string[]>();
  for (const key of issuerOf.keys()) { const [c, a] = key.split(':') as [string, string]; if (!chains.length || chains.includes(c)) byChain.set(c, [...(byChain.get(c) ?? []), a]); }
  await Promise.all([...byChain].map(async ([chainId, addresses]) => {
    const all = await essence(chainId, addresses).catch((e) => { console.log(chainId, e.message.slice(0, 200)); return undefined; });
    if (!all) return;
    const groups = new Map<string, string[]>();
    for (const [a, e] of all) { const k = `${issuerOf.get(`${chainId}:${a}`)} | code ${e.code} ${e.size} B | impl ${e.impl} | admin ${e.admin} | beacon ${e.beacon} | owner ${e.owner}`; groups.set(k, [...(groups.get(k) ?? []), a]); }
    console.log([...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${chainId} ${String(v.length).padStart(3)}x ${k}  z. B. ${v[0]}`).join('\n'));
  }));
}

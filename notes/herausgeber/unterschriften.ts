// which wallets signed the making of the known tokens of issuers without a register (GoPlus: creator_address), 2.2 s apart
import { stockTokens } from '../../src/stock-tokens.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { writeFileSync } from 'node:fs';
const all = [...RWA_TOKENS, ...stockTokens()];
const wanted: [string, string, number][] = [['bstocks', '56', 9], ['ondo', '4663', 8], ['st0x', '8453', 12], ['stove', '56', 3], ['stove', '42161', 3], ['dinari', '8453', 6], ['dinari', '43114', 6], ['eqx', '999', 2], ['ondo', '999', 2]];
const out: Record<string, string[]> = {};
for (const [issuer, chainId, most] of wanted) {
  const list = [...new Set(all.filter((t) => t.issuer === issuer).flatMap((t) => t.chains.filter((c) => c.chainId === chainId).map((c) => c.address)))];
  const step = Math.max(1, Math.floor(list.length / most));
  for (const address of list.filter((_, i) => i % step === 0).slice(0, most)) {
    let answer: any;
    for (let i = 0; i < 4; i++) { answer = await fetch(`https://api.gopluslabs.io/api/v1/token_security/${chainId}?contract_addresses=${address}`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch((e) => ({ message: String(e) })); await new Promise((r) => setTimeout(r, 2200)); if (answer.code !== 4029) break; await new Promise((r) => setTimeout(r, 8000)); }
    const t = answer.result?.[address];
    const who = String(t?.creator_address ?? answer.message ?? '-').toLowerCase();
    (out[`${issuer} ${chainId} ${who}`] ??= []).push(`${t?.token_symbol ?? '?'} ${address.slice(0, 10)}`);
  }
  console.log(issuer, chainId, 'bekannt', list.length, Object.entries(out).filter(([k]) => k.startsWith(`${issuer} ${chainId} `)).map(([k, v]) => `\n   ${k.split(' ')[2]}: ${v.join(', ')}`).join(''));
}
writeFileSync(`${process.env.S}/unterschriften.json`, JSON.stringify(out, null, 1));

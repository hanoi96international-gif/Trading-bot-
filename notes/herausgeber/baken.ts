// the blueprint (beacon, logic) of every unknown token in pools, by overriding its code with one that shows the two slots
import { readFileSync, writeFileSync } from 'node:fs';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../../src/multicall.ts';
import { CHAINS } from '../../src/chains.ts';
import { providerOf } from '../../scripts/finder-list.ts';
const S = process.env.S!;
const BEACON = 'a3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50', LOGIC = '360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const READER = `0x7f${BEACON}546000527f${LOGIC}5460205260406000f3`;
const chains = process.argv.slice(2).length ? process.argv.slice(2) : CHAINS.map(({ id }) => id);
await Promise.all(chains.map(async (chainId) => {
  const rows = JSON.parse(readFileSync(`${S}/ketten2/token-${chainId}.json`, 'utf8')) as { token: string; symbol: string; name: string; usd: number; pools: number }[];
  const provider = providerOf(chainId);
  const out = new Map<string, { beacon?: string; logic?: string }>();
  const parts = Array.from({ length: Math.ceil(rows.length / 250) }, (_, i) => rows.slice(i * 250, (i + 1) * 250).map((r) => r.token));
  let next = 0, mute = 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: chainId === '4663' ? 2 : 4 }, async () => {
    while (next < parts.length) {
      const part = parts[next++]!;
      for (let round = 0; ; round++) {
        try {
          const raw = await provider.send('eth_call', [{ to: MULTICALL3, data: aggregate3Data(part.map((to) => ({ to, data: '0x' }))) }, 'latest', Object.fromEntries(part.map((t) => [t, { code: READER }]))]);
          decodeAggregate3(raw, part.length)!.forEach((a, i) => { const [b, l] = [a.returnData.slice(26, 66), a.returnData.slice(90, 130)]; out.set(part[i]!, { ...(b && !/^0*$/.test(b) ? { beacon: `0x${b}` } : {}), ...(l && !/^0*$/.test(l) ? { logic: `0x${l}` } : {}) }); });
          break;
        } catch (e) { if (round >= 5) { mute += part.length; console.log(chainId, (e as Error).message.slice(0, 140)); break; } await new Promise((r) => setTimeout(r, 1500 * (round + 1))); }
      }
    }
  }));
  writeFileSync(`${S}/ketten2/baken-${chainId}.json`, JSON.stringify(Object.fromEntries(out)));
  const beacons = new Map<string, typeof rows>();
  for (const r of rows) { const b = out.get(r.token)?.beacon; if (b) beacons.set(b, [...(beacons.get(b) ?? []), r]); }
  console.log(`${chainId}: ${rows.length} Token, ${mute} stumm, ${[...out.values()].filter((o) => o.beacon).length} mit Bake, ${[...out.values()].filter((o) => o.logic).length} mit Logik, ${Math.round((Date.now() - started) / 1000)} s\n${[...beacons].map(([b, list]) => [b, list.sort((x, y) => y.usd - x.usd)] as const).sort((x, y) => y[1].length - x[1].length || y[1][0]!.usd - x[1][0]!.usd).slice(0, 22).map(([b, list]) => `    ${b} ${list.length}x: ${list.slice(0, 7).map((r) => `${r.symbol} ${Math.round(r.usd / 1000)}k`).join(', ')}`).join('\n')}`);
}));
process.exit(0);

// groups of unknown tokens by logic contract (EIP-1967), with the known tokens of the app that share it
import { readFileSync } from 'node:fs';
const S = process.env.S!;
for (const chainId of process.argv.slice(2)) {
  const rows = JSON.parse(readFileSync(`${S}/ketten2/token-${chainId}.json`, 'utf8')) as any[];
  const slots = JSON.parse(readFileSync(`${S}/ketten2/baken-${chainId}.json`, 'utf8'));
  const groups = new Map<string, any[]>();
  for (const r of rows) { const l = slots[r.token]?.logic; if (l) groups.set(l, [...(groups.get(l) ?? []), r]); }
  console.log(chainId, [...groups].map(([l, list]) => [l, list.sort((a, b) => b.usd - a.usd)] as const).filter(([, list]) => list.length > 1 || list[0].usd > 60_000).sort((a, b) => b[1].length - a[1].length || b[1][0].usd - a[1][0].usd).slice(0, 26).map(([l, list]) => `\n   ${l} ${list.length}x: ${list.slice(0, 6).map((r: any) => `${r.symbol} „${r.name.slice(0, 26)}“ ${Math.round(r.usd / 1000)}k`).join(', ')}`).join(''));
}

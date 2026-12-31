import { readFileSync } from 'node:fs';
const S = process.env.S;
const rows = JSON.parse(readFileSync(`${S}/ketten/orca-voll.json`, 'utf8'));
const ver = new Set(JSON.parse(readFileSync(`${S}/solana/jup-verified.json`, 'utf8')).map((t) => t.id));
const by = new Map();
for (const p of rows) for (const t of [p.tokenA, p.tokenB]) { const e = by.get(t.address) ?? by.set(t.address, { symbol: t.symbol, no: 0, yes: 0 }).get(t.address); e[p.hasWarning ? 'yes' : 'no']++; }
const pick = (test, n) => [...by].filter(([m, e]) => test(m, e)).slice(0, n);
const groups = { 'nur gewarnt, geprüft': pick((m, e) => e.yes && !e.no && ver.has(m), 55), 'nur gewarnt, ungeprüft': pick((m, e) => e.yes && !e.no && !ver.has(m), 40), 'nie gewarnt, geprüft': pick((m, e) => !e.yes && ver.has(m), 40), 'nie gewarnt, ungeprüft': pick((m, e) => !e.yes && !ver.has(m), 60), gemischt: pick((m, e) => e.yes && e.no, 30) };
for (const [name, list] of Object.entries(groups)) {
  const count = {}; const odd = [];
  let at = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (at < list.length) { const [m, e] = list[at++]; const r = await fetch(`https://api.orca.so/v2/solana/tokens/${m}`).then((x) => x.json()).catch(() => undefined); const risk = r?.data?.metadata?.risk; count[risk] = (count[risk] ?? 0) + 1; odd.push(`${e.symbol}:${risk}`); } }));
  console.log(name, JSON.stringify(count), odd.slice(0, 14).join(' '));
}

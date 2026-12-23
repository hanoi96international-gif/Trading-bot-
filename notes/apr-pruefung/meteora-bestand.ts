// How much of the money DefiLlama counted in Meteora's pools is still there: the 260 pools with the highest fee APR,
// their pairs found on the chain (bin step and base fee), the reserves in dollars at Jupiter's prices. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/meteora-bestand.ts [out.json]     (20 s, or minutes when the public node slows down)
import { writeFileSync } from 'node:fs';
import { SOLANA_RPCS, SolanaRpc } from '../../src/solana/rpc.ts';
import { METEORA_DLMM_PROGRAM, baseFeeRate, meteoraPairCandidates, meteoraPresetAddress, parseDlmmPair, parseDlmmPreset, presetBaseFee, type DlmmPreset, type DlmmPair } from '../../src/solana/meteora-dlmm.ts';
import { parseTokenAccount } from '../../src/solana/programs.ts';
const t0 = Date.now();
let calls = 0;
const rpc = new SolanaRpc((async (url: string, body: string) => {
  for (let attempt = 0; ; attempt++) {
    calls++;
    const response = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json' } });
    if (response.status === 429 && attempt < 12) { await new Promise((r) => setTimeout(r, 700 + 500 * attempt)); continue; }
    return { status: response.status, body: await response.text() };
  }
}) as never, SOLANA_RPCS.slice(0, 1));
type Llama = { project: string; chain: string; symbol: string; tvlUsd: number; apyBase: number | null; poolMeta: string | null; underlyingTokens: string[] | null; volumeUsd1d: number | null; count: number };
const all = ((await (await fetch('https://yields.llama.fi/pools')).json()) as { data: Llama[] }).data;
const pools = all.filter((p) => p.chain === 'Solana' && p.project === 'meteora-dlmm' && p.underlyingTokens?.length === 2 && p.tvlUsd >= 10_000).sort((a, b) => (b.apyBase ?? 0) - (a.apyBase ?? 0)).slice(0, 260);
console.log('Pools', pools.length, 'APR', pools[0]!.apyBase, '…', pools.at(-1)!.apyBase);
const presets: DlmmPreset[] = [];
for (let page = 0; page < 6; page++) {
  const accounts = await rpc.accounts(Array.from({ length: 100 }, (_, i) => meteoraPresetAddress(page * 100 + i)));
  let found = 0;
  for (const account of accounts) { const p = account?.owner === METEORA_DLMM_PROGRAM ? parseDlmmPreset(account.data) : undefined; if (p) { presets.push(p); found++; } }
  if (!found) break;
}
console.log('Presets', presets.length, 'nach', Date.now() - t0, 'ms');
const wants = pools.map((p) => {
  const m = /([\d.]+)%.*binStep (\d+)/.exec(p.poolMeta ?? '');
  const step = m ? Number(m[2]) : 0;
  const fee = m ? BigInt(Math.round(Number(m[1]) * 10_000)) * 1000n : undefined;
  const of = presets.filter((x) => x.binStep === step);
  const same = of.filter((x) => presetBaseFee(x) === fee);
  const factor = fee !== undefined && step && fee % BigInt(step * 10) === 0n ? [Number(fee / BigInt(step * 10))] : [];
  return { p, step, fee, list: step ? meteoraPairCandidates(p.underlyingTokens![0]!, p.underlyingTokens![1]!, step, same.length ? same : of, factor) : [] };
});
const flat = [...new Set(wants.flatMap((w) => w.list))];
const got = new Map<string, DlmmPair>();
const accounts = await rpc.accounts(flat);
accounts.forEach((account, i) => { if (account?.owner === METEORA_DLMM_PROGRAM) { try { got.set(flat[i]!, parseDlmmPair(flat[i]!, account.data)); } catch { /* */ } } });
console.log('Adressen', flat.length, 'Paare', got.size, 'nach', Date.now() - t0, 'ms, Aufrufe', calls);
const pairs = [...got.values()];
const reserves = await rpc.accounts(pairs.flatMap((x) => [x.reserveX, x.reserveY]));
const held = new Map(pairs.map((x, i) => [x.address, [0, 1].map((k) => { const a = reserves[2 * i + k]; return a ? Number(parseTokenAccount(a.data)?.amount ?? 0n) : 0; })]));
const mints = [...new Set(pairs.flatMap((x) => [x.mintX, x.mintY]))];
const price = new Map<string, { usd: number; dec: number; mult: number }>();
await Promise.all(Array.from({ length: Math.ceil(mints.length / 100) }, async (_, i) => {
  await new Promise((r) => setTimeout(r, i * 1200));
  const response = await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${mints.slice(i * 100, i * 100 + 100).join(',')}`);
  if (response.status !== 200) { console.log('Jupiter', response.status); return; }
  for (const t of (await response.json()) as { id: string; usdPrice?: number; decimals: number; uiAmountMultiplier?: number }[]) if (t.usdPrice) price.set(t.id, { usd: t.usdPrice, dec: t.decimals, mult: 1 });
}));
console.log('Kurse', price.size, 'von', mints.length, 'nach', Date.now() - t0, 'ms');
let missing = 0, unpriced = 0;
const rows: { s: string; llama: number; now: number; apr: number; count: number; address: string; vol: number }[] = [];
for (const w of wants) {
  let hits = w.list.flatMap((a) => (got.has(a) ? [got.get(a)!] : [])).filter((x) => x.binStep === w.step && x.status === 0);
  const same = hits.filter((x) => baseFeeRate(x) === w.fee);
  if (same.length) hits = same;
  if (!hits.length) { missing++; continue; }
  const worth = hits.map((x) => { const [a, b] = held.get(x.address)!; const px = price.get(x.mintX), py = price.get(x.mintY); return px && py ? (a! / 10 ** px.dec) * px.usd + (b! / 10 ** py.dec) * py.usd : NaN; });
  const best = worth.filter(Number.isFinite).sort((a, b) => Math.abs(Math.log((a + 1) / w.p.tvlUsd)) - Math.abs(Math.log((b + 1) / w.p.tvlUsd)))[0];
  const address = hits[worth.indexOf(best!)]?.address ?? '';
  if (best === undefined) { unpriced++; continue; }
  rows.push({ s: `${w.p.symbol} ${w.p.poolMeta}`, llama: w.p.tvlUsd, now: best, apr: w.p.apyBase ?? 0, count: w.p.count, address, vol: w.p.volumeUsd1d ?? 0 });
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows));
const share = (f: number) => rows.filter((r) => r.now < r.llama * f).length;
console.log(`gelesen ${rows.length}, nicht gefunden ${missing}, ohne Kurs ${unpriced}; unter 50 %: ${share(0.5)}, unter 25 %: ${share(0.25)}, unter 10 %: ${share(0.1)}; unter 1000 $: ${rows.filter((r) => r.now < 1000).length}`);
for (const n of [20, 50, 100]) { const top = rows.slice(0, n); console.log(`oberste ${n} nach APR: unter 50 % ${top.filter((r) => r.now < r.llama * 0.5).length}, unter 10 % ${top.filter((r) => r.now < r.llama * 0.1).length}`); }
for (const r of rows.filter((r) => r.now < r.llama * 0.5).slice(0, 25)) console.log(`${r.s.padEnd(38)} ${r.apr.toFixed(0).padStart(6)} %  ${r.llama.toFixed(0).padStart(8)} $ → ${r.now.toFixed(0).padStart(8)} $  Tage ${r.count}`);
console.log('mehr als doppelt:', rows.filter((r) => r.now > r.llama * 2).length, 'Dauer', Date.now() - t0, 'ms');

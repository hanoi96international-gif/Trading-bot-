// every pool of Orca and Raydium (concentrated) with money, from the DEXes' own services: which tokens lie in them
import { writeFileSync } from 'node:fs';
const S = process.env.S;
const get = async (url) => { for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.json(); if (i === 3) console.log('HTTP', r.status, url.slice(0, 120)); } catch (e) { if (i === 3) console.log('Fehler', e.message, url.slice(0, 100)); } await new Promise((k) => setTimeout(k, 1500 * (i + 1))); } };
const pools = [];
const t0 = Date.now();
// Orca: cursor
{
  let next = ''; let pages = 0;
  for (;;) {
    const data = await get(`https://api.orca.so/v2/solana/pools?size=1000&sortBy=tvl&sortDirection=desc&minTvl=300${next ? `&next=${encodeURIComponent(next)}` : ''}`);
    if (!data?.data?.length) break;
    pages++;
    for (const p of data.data) pools.push({ dex: 'orca', id: p.address, tvl: Number(p.tvlUsdc), vol: Number(p.stats?.['24h']?.volume ?? 0), a: { m: p.tokenA?.address, s: p.tokenA?.symbol, n: p.tokenA?.name }, b: { m: p.tokenB?.address, s: p.tokenB?.symbol, n: p.tokenB?.name }, warn: p.hasWarning });
    next = data.meta?.cursor?.next ?? data.meta?.next;
    if (!next || pages > 40) break;
  }
  console.log('Orca', pools.length, 'Pools', pages, 'Seiten', Math.round((Date.now() - t0) / 1000), 's');
}
{
  const before = pools.length;
  let page = 1; let low = Infinity;
  while (page <= 60 && low >= 300) {
    const part = await Promise.all([0, 1, 2, 3].map((k) => get(`https://api-v3.raydium.io/pools/info/list?poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=1000&page=${page + k}`)));
    let got = 0;
    for (const data of part) for (const p of data?.data?.data ?? []) { got++; low = Math.min(low, Number(p.tvl)); pools.push({ dex: 'raydium', id: p.id, tvl: Number(p.tvl), vol: Number(p.day?.volume ?? 0), a: { m: p.mintA?.address, s: p.mintA?.symbol, n: p.mintA?.name }, b: { m: p.mintB?.address, s: p.mintB?.symbol, n: p.mintB?.name } }); }
    if (!got) break;
    page += 4;
  }
  console.log('Raydium', pools.length - before, 'Pools', 'bis', low, '$', Math.round((Date.now() - t0) / 1000), 's');
}
writeFileSync(`${S}/ketten/solana.json`, JSON.stringify(pools));

// How many pools with an unknown token have one that CoinGecko lists (a coin of its own)
import { readFileSync } from 'node:fs';
import { demandsOf, AGAINST_FUND } from '../../scripts/pool-scan/auswahl.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { pricedAs } from '../../src/pool-numbers.ts';
const S = process.env.S!;
const PLATFORMS: Record<string, string> = { ethereum: '1', base: '8453', 'binance-smart-chain': '56', 'arbitrum-one': '42161', 'polygon-pos': '137', avalanche: '43114', 'optimistic-ethereum': '10', unichain: '130', ink: '57073', 'x-layer': '196', mantle: '5000', hyperevm: '999', robinhood: '4663', 'robinhood-chain': '4663', arc: '5042' };
const cg = JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8')) as { platforms: Record<string, string> }[];
const listed = new Set<string>(); const plats = new Map<string, number>();
for (const coin of cg) for (const [p, a] of Object.entries(coin.platforms ?? {})) { plats.set(p, (plats.get(p) ?? 0) + 1); if (PLATFORMS[p] && /^0x/i.test(a)) listed.add(`${PLATFORMS[p]}:${a.toLowerCase()}`); }
console.log([...plats].filter(([p]) => /robin|hyper|arc|x-layer|ink|mantle|uni/.test(p)).map(([p, n]) => `${p} ${n}`).join(', '));
const total: Record<string, number> = {};
for (const chain of ['1', '8453', '56', '42161', '137', '43114', '10', '130', '57073', '196', '5000', '999', '4663', '5042']) {
  const d = JSON.parse(readFileSync(`${S}/ketten2/${chain}.json`, 'utf8'));
  const c: Record<string, number> = {};
  const [usd, digits] = [new Map<string, number>(d.usd), new Map<string, number>(d.decimals)];
  const zero = `0x${'0'.repeat(40)}`; const weth = pricedAs(chain, zero); if (!usd.has(zero) && usd.has(weth)) usd.set(zero, usd.get(weth)!);
  for (const row of d.rows) {
    if (!row.held) continue;
    const wanted = demandsOf(chain, row.tokens);
    if (!wanted) continue;
    let known = 0;
    row.tokens.forEach((t: string, i: number) => { if (trustedToken(chain, t)) known += (Number(row.held[i]) / 10 ** (t === zero ? 18 : digits.get(t) ?? 18)) * (usd.get(t) ?? 0); });
    const w = row.tokens.every((t: string) => trustedToken(chain, t) || listed.has(`${chain}:${t}`)) ? 'bezeugt' : 'niemand';
    for (const least of [500, 1000, 2500, 10000]) if (known >= least) { const k = `${wanted === AGAINST_FUND ? 'Fonds' : 'Coin'} ${w} ≥${least}`; c[k] = (c[k] ?? 0) + 1; total[k] = (total[k] ?? 0) + 1; }
  }
  console.log(chain, JSON.stringify(c));
}
console.log('zusammen', JSON.stringify(total, null, 1));

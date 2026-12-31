// V4 pools DexScreener names for a sample of the known tokens that the list of the position manager lacks. S: a
// folder with the counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program
// ($S/verzeichnis/<run>/) and CoinGecko's coin list with platforms ($S/arten/cg-liste.json). Usage: …
// v4-ausserhalb.ts <chainId> <tokens to ask>
import { readFileSync } from 'node:fs';
import { everyToken } from '../../src/pool-factories.ts';
import { fundAddresses, trustedToken } from '../../src/fund-tokens.ts';
import { screenedPool } from '../../src/pool-numbers.ts';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const [chainId, many] = [process.argv[2]!, Number(process.argv[3] ?? 250)];
const own = new Set((JSON.parse(readFileSync(`${S}/ketten2/${chainId}.json`, 'utf8')).rows as { id: string }[]).map(({ id }) => id));
const dir = new Set((JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8')).chains[chainId].p as any[]).map((row) => row[1]));
const funds = fundAddresses();
const all = everyToken(chainId).filter((token) => !funds.has(`${chainId}:${token}`));
const step = Math.max(1, Math.floor(all.length / many));
const tokens = all.filter((_, at) => at % step === 0).slice(0, many);
const hits = new Map<string, unknown[]>();
let [asked, v4, next] = [0, 0, 0];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < tokens.length) {
    const token = tokens[next++]!;
    await new Promise((r) => setTimeout(r, 1300));
    const raw = await fetch(`https://api.dexscreener.com/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${token}`).then((r) => r.json()).catch(() => undefined);
    asked++;
    for (const pair of Array.isArray(raw) ? raw : []) {
      const pool = screenedPool(chainId, pair);
      if (!pool || pool.address.length !== 66) continue;
      v4++;
      if (own.has(pool.address) || pool.numbers.tvlUsd < 1000 || hits.has(pool.address)) continue;
      hits.set(pool.address, [pool.address, [...pool.numbers.symbols.values()].join('/'), Math.round(pool.numbers.tvlUsd), 'known', Math.round(pool.numbers.knownUsd), 'vol', Math.round(pool.numbers.volumeUsd1d), pool.tokens.every((t) => trustedToken(chainId, t)) ? 'BEIDE BEKANNT' : '', dir.has(pool.address) ? 'im Verzeichnis' : '']);
    }
  }
}));
console.log(chainId, all.length, 'Token ohne Fonds, gefragt', asked, 'V4-Paare', v4, 'nicht in der Liste der Chain', hits.size);
for (const hit of [...hits.values()].sort((a, b) => (b[2] as number) - (a[2] as number)).slice(0, 25)) console.log(hit.join(' '));

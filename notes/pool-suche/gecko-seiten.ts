// The pools GeckoTerminal names of the DEXes DexScreener is blind for: which of them does the directory lack?
// Usage: … gecko-seiten.ts <chainId …>; one chain at a time takes about a minute (30 requests a minute). S: a folder
// with the counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program
// ($S/verzeichnis/<run>/) and CoinGecko's coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { trustedToken } from '../../src/fund-tokens.ts';
const S = process.env.S!;
const api = 'https://api.geckoterminal.com/api/v2';
const get = async (path: string) => { for (let t = 0; t < 4; t++) { const r = await fetch(api + path).catch(() => undefined); if (r?.status === 200) return r.json(); await new Promise((f) => setTimeout(f, r?.status === 429 ? 9000 : 2000)); } return undefined; };
const NET: Record<string, string> = { '42161': 'arbitrum', '137': 'polygon_pos', '10': 'optimism', '196': 'x-layer' };
const dirs = JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8')).chains;
const own = new Map((JSON.parse(readFileSync(`${S}/verzeichnis/neu1/herkunft.json`, 'utf8')) as any[]).map((row) => [row.key, row]));
for (const chainId of process.argv.slice(2)) {
  const inIt = new Set((dirs[chainId].p as any[]).map((row) => row[1]));
  const dexes = ((await get(`/networks/${NET[chainId]}/dexes`))?.data ?? []).map((d: any) => d.id) as string[];
  const mine = dexes.filter((id) => (chainId === '196' ? /uniswap/ : /uniswap.*v4|v4.*uniswap/).test(id) && (!process.env.DEX || id === process.env.DEX));
  console.log(chainId, dexes.length, 'DEXe dort:', dexes.join(' ').slice(0, 300), '| gefragt', mine.join(' '));
  for (const dex of mine) {
    let [named, big, missing] = [0, 0, 0];
    for (let page = 1; page <= 5; page++) {
      await new Promise((f) => setTimeout(f, 2100));
      const data = (await get(`/networks/${NET[chainId]}/dexes/${dex}/pools?page=${page}`))?.data ?? [];
      for (const pool of data) {
        named++;
        const usd = Number(pool.attributes.reserve_in_usd);
        const [address, tokens] = [pool.attributes.address.toLowerCase(), ['base_token', 'quote_token'].map((side) => pool.relationships[side].data.id.split('_').pop().toLowerCase())];
        if (usd < 1000) continue;
        big++;
        if (inIt.has(address)) continue;
        missing++;
        const known = own.get(`${chainId}:${address}`);
        console.log(address, pool.attributes.name, Math.round(usd), 'vol', Math.round(Number(pool.attributes.volume_usd?.h24)), tokens.every((t) => trustedToken(chainId, t)) ? 'BEIDE BEKANNT' : '', known ? `${known.by} ${known.why}` : 'von niemandem genannt');
      }
      if (data.length < 20) break;
    }
    console.log(chainId, dex, 'genannt', named, 'ab 1.000 $', big, 'fehlen', missing);
  }
}

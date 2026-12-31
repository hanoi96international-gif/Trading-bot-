// Which DEXes of the app's kinds does GeckoTerminal know on a chain where the app does not have them, and what lies there?
// Usage: LAUT=1 … dexe-je-chain.ts [chainId …]; about three minutes for each chain (30 requests a minute).
import { CHAINS } from '../../src/chains.ts';
import { DEX_IDS, dexContracts } from '../../src/dexes.ts';
import { GECKO_NETWORKS } from '../../src/pool-sources.ts';
const api = 'https://api.geckoterminal.com/api/v2';
let next = 0;
const get = async (path: string): Promise<any> => { for (let t = 0; t < 6; t++) { const wait = next - Date.now(); next = Math.max(next, Date.now()) + 2300; if (wait > 0) await new Promise((r) => setTimeout(r, wait)); const r = await fetch(api + path).catch(() => undefined); if (r?.status === 200) return r.json(); if (r?.status === 404) return undefined; next = Date.now() + 12_000; } return undefined; };
const netOf = new Map(Object.entries(GECKO_NETWORKS).map(([net, id]) => [id, net]));
const only = process.argv.slice(2);
for (const { id, name } of CHAINS) {
  if (only.length && !only.includes(id)) continue;
  const net = netOf.get(id);
  if (!net) { console.log(name, 'kein Netz'); continue; }
  const dexes = [...((await get(`/networks/${net}/dexes`))?.data ?? []), ...((await get(`/networks/${net}/dexes?page=2`))?.data ?? [])].map((d: any) => String(d.id));
  const mine = DEX_IDS.filter((dex) => dexContracts(dex, id));
  const kinds = dexes.filter((dex) => /v3|v4|clmm|infinity|slipstream|algebra|integral|concentrated|ramses|pharaoh|camelot|blackhole|thena|quickswap|supernova/.test(dex));
  const rows: [string, number, number, string][] = [];
  for (const dex of kinds) {
    const data = ((await get(`/networks/${net}/dexes/${dex}/pools?page=1&sort=h24_volume_usd_desc`))?.data ?? []) as any[];
    if (process.env.LAUT) console.log('  ..', dex, data.length);
    const usd = data.reduce((sum, x) => sum + Math.min(Number(x.attributes.reserve_in_usd) || 0, 5e8), 0);
    const vol = data.reduce((sum, x) => sum + (Number(x.attributes.volume_usd?.h24) || 0), 0);
    if (usd > 20_000 && vol > 500) rows.push([dex, usd, vol, data.slice(0, 3).map((x) => `${x.attributes.name} ${Math.round(x.attributes.reserve_in_usd)}`).join('; ')]);
  }
  console.log(`${name} (${id}) App: ${mine.join(' ')}`);
  for (const [dex, usd, vol, top] of rows.sort((a, b) => b[2] - a[2])) console.log(`   ${dex.padEnd(42)} ${Math.round(usd).toString().padStart(11)} $ ${Math.round(vol).toString().padStart(11)} $/T  ${top.slice(0, 120)}`);
}
console.log('fertig');

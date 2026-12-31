// GeckoTerminal's pools by volume of every DEX on the chains of the app (up to 10 pages of 20), and every pool of the
// tokens DexScreener cuts off at 30. About 28 calls a minute; answers are kept in the folder, so it can be run again.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/gecko-alle.ts <folder> <paare.json>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { GECKO_API } from '../../src/gecko-networks.ts';

const [folder = 'gecko', pairFile] = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
const NETWORKS: Record<string, string> = { eth: '1', optimism: '10', bsc: '56', polygon_pos: '137', base: '8453', arbitrum: '42161', avax: '43114', robinhood: '4663', hyperevm: '999', unichain: '130', ink: '57073', 'x-layer': '196', mantle: '5000', arc: '5042' };
let last = 0;
async function get(path: string): Promise<any> {
  const file = `${folder}/${path.replace(/[^\w.-]+/g, '_')}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = last + 2_150 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const response = await fetch(`${GECKO_API}/${path}`, { signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
    if (response?.status === 200) { const data = await response.json(); writeFileSync(file, JSON.stringify(data)); return data; }
    if (response?.status === 404) { writeFileSync(file, '{"data":[]}'); return { data: [] }; }
    await new Promise((r) => setTimeout(r, response?.status === 429 ? 20_000 : 3_000));
  }
  console.log('keine Antwort', path);
  return { data: [] };
}
const tvl = (pool: any) => Number(pool.attributes?.reserve_in_usd) || 0;
if (pairFile) {
  const { pairs, tokens } = JSON.parse(readFileSync(pairFile, 'utf8')) as any;
  const count = new Map<string, number>();
  for (const pair of pairs) for (const side of [pair.base[0], pair.quote[0]]) count.set(`${pair.chainId}:${side}`, (count.get(`${pair.chainId}:${side}`) ?? 0) + 1);
  const network = Object.fromEntries(Object.entries(NETWORKS).map(([a, b]) => [b, a]));
  // X Layer is unknown to DexScreener
  const asked = tokens.filter((token: any) => network[token.chainId] && (token.chainId === '196' || (count.get(`${token.chainId}:${token.address}`) ?? 0) >= 30));
  console.log('Token', asked.length);
  for (const token of asked) for (let page = 1; page <= 10; page++) {
    const list = (await get(`networks/${network[token.chainId]}/tokens/${token.address}/pools?page=${page}`)).data ?? [];
    if (list.length < 20 || !list.some((pool: any) => tvl(pool) >= 1000)) break;
  }
  console.log('Token fertig');
}
const WANTED = /v3|v4|slipstream|-cl\b|_cl\b|clmm|algebra|integral|camelot|pharaoh|ramses|blackhole|thena|kitten|nest|hybra|supernova|alandale|project-?x|hyperswap|fluxion|quickswap|^up|up-robinhood|fables/i;
const rows: [string, string, string][] = [];
for (const network of Object.keys(NETWORKS)) for (let page = 1; page <= 3; page++) {
  const list = (await get(`networks/${network}/dexes?page=${page}`)).data ?? [];
  for (const dex of list) if (WANTED.test(dex.id) || WANTED.test(dex.attributes?.name ?? '')) rows.push([network, dex.id, dex.attributes?.name]);
  if (list.length < 100) break;
}
writeFileSync(`${folder}/_dexes.json`, JSON.stringify(rows));
console.log('DEXe', rows.length, rows.map((row) => `${row[0]}:${row[1]}`).join(' '));
// first pages of all first
const over = new Set<string>();
for (let page = 1; page <= 10; page++) for (const [network, dex] of rows) {
  if (over.has(`${network}:${dex}`)) continue;
  const list = (await get(`networks/${network}/dexes/${dex}/pools?page=${page}&sort=h24_volume_usd_desc`)).data ?? [];
  if (list.length < 20 || Number(list.at(-1)?.attributes?.volume_usd?.h24) < 100) over.add(`${network}:${dex}`);
}
console.log('fertig');

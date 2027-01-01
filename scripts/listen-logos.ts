// Pictures for the tokens of src/token-list-data.ts that came in from the open lists (scripts/offene-listen.ts) and have
// none: CoinGecko's, found by the token's contract. Only the picture: what a token is, and that it is genuine, was told
// by its issuer's list and its contract before. Rows are never removed and only the empty picture of a row is filled.
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/listen-logos.ts [list.json] [--pruefen]      (about 1 min)
// With --pruefen each picture is fetched too (where coin-images.coingecko.com can be reached); one that does not load in the
// app leaves the token its sign or first letter.
import { readFileSync, writeFileSync } from 'node:fs';
import { tokenLogoUrl } from '../src/app/logos.ts';
import type { ListedTokenRow } from '../src/token-list.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';

/** CoinGecko's names of the chains of the app. */
const PLATFORMS: Record<string, string> = {
  ethereum: '1', 'optimistic-ethereum': '10', 'binance-smart-chain': '56', 'polygon-pos': '137', base: '8453', 'arbitrum-one': '42161', avalanche: '43114',
  'robinhood-chain': '4663', robinhood: '4663', hyperevm: '999', unichain: '130', ink: '57073', 'x-layer': '196', mantle: '5000', arc: '5042',
};
const PREFIX = 'https://coin-images.coingecko.com/coins/images/';
const MAX_BYTES = 400 * 1024;
const CHECK = process.argv.includes('--pruefen');
const saved = process.argv.slice(2).find((arg) => arg.endsWith('.json'));

const ask = async (path: string): Promise<unknown> => {
  for (let round = 0; ; round++) {
    const response = await fetch(`https://api.coingecko.com/api/v3/${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
    if (response?.ok) return response.json();
    if (round >= 5) throw new Error(`${path.slice(0, 60)}: ${response?.status ?? 'keine Antwort'}`);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
};
async function isPicture(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    const bytes = (await response.arrayBuffer()).byteLength;
    return response.ok && /^image\/(png|webp|jpeg|svg\+xml|gif)/.test(response.headers.get('content-type') ?? '') && bytes > 0 && bytes <= MAX_BYTES;
  } catch {
    return false;
  }
}

const bare = Object.entries(TOKEN_LIST).flatMap(([chainId, rows]) => rows.filter(([address, symbol, , , , , logo]) => !logo && !tokenLogoUrl(symbol, chainId, address)).map(([address, symbol]) => ({ key: `${chainId}:${address}`, symbol })));
const list = (saved ? JSON.parse(readFileSync(saved, 'utf8')) : await ask('coins/list?include_platform=true')) as { id: string; platforms?: Record<string, string> }[];
const idOf = new Map<string, string>();
for (const { id, platforms } of list) for (const [platform, address] of Object.entries(platforms ?? {})) if (PLATFORMS[platform] && address) idOf.set(`${PLATFORMS[platform]}:${address.toLowerCase()}`, id);
const wanted = new Map(bare.flatMap(({ key }) => (idOf.has(key) ? [[key, idOf.get(key)!] as const] : [])));
console.log(`${bare.length} Token der Liste ohne Bild, ${wanted.size} davon kennt CoinGecko`);
const ids = [...new Set(wanted.values())];
const images = new Map<string, string>();
for (let from = 0; from < ids.length; from += 200) {
  const part = (await ask(`coins/markets?vs_currency=usd&per_page=250&ids=${ids.slice(from, from + 200).map(encodeURIComponent).join(',')}`)) as { id: string; image?: string }[];
  for (const { id, image } of part) if (image?.startsWith(PREFIX)) images.set(id, image.slice(PREFIX.length).replace('/large/', '/small/').replace(/\?.*$/, ''));
}
const good = new Set<string>();
const queue = [...new Set(images.values())];
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let path = queue.pop(); path !== undefined; path = queue.pop()) if (!CHECK || (await isPicture(PREFIX + path))) good.add(path);
  }),
);
const file = new URL('../src/token-list-data.ts', import.meta.url);
let text = readFileSync(file, 'utf8');
let filled = 0;
for (const [chainId, rows] of Object.entries(TOKEN_LIST)) {
  for (const row of rows) {
    const path = images.get(wanted.get(`${chainId}:${row[0]}`) ?? '');
    if (!path || !good.has(path)) continue;
    const next: ListedTokenRow = [row[0], row[1], row[2], row[3], row[4], row[5], path, row[7]];
    const start = text.indexOf(`  '${chainId}': [`);
    const at = text.indexOf(JSON.stringify(row), start);
    if (at < 0) throw new Error(`${chainId}:${row[0]} steht nicht in der Datei`);
    text = text.slice(0, at) + JSON.stringify(next) + text.slice(at + JSON.stringify(row).length);
    filled++;
  }
}
writeFileSync(file, text);
console.log(`${filled} Bilder eingetragen, ${bare.length - filled} Token bleiben ohne (die App fragt für sie SmolDapp, DefiLlama und Trust Wallet)`);
process.exit(0);

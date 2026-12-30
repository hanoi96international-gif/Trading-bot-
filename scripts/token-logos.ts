// Writes src/app/token-logo-data.ts: pictures of the tokens in pools and vaults that no other source of the app has
// (bundled by symbol, DefiLlama, SmolDapp, Trust Wallet by address; src/app/logos.ts). The addresses of the pictures
// come from GeckoTerminal; only those on hosts the app's logo service asks are kept, and only what really is a picture
// of a size it takes. On 26.12.2026 every fourth token without a bundled logo had none, among them the biggest of
// HyperEVM and X Layer.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/app-liste.ts <liste.json>
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/token-logos.ts <liste.json>      (about 4 min: GeckoTerminal allows few calls)
import { readFileSync, writeFileSync } from 'node:fs';
import { remoteTokenLogoUrl, tokenLogoUrl } from '../src/app/logos.ts';
import { listedToken } from '../src/token-list.ts';
import { TOKEN_LOGO_PATHS, TOKEN_LOGO_PREFIX } from '../src/app/token-logo-data.ts';

const MIN_TVL = 20_000;
const HOSTS = ['coin-images.coingecko.com', 'assets.coingecko.com'];
const MAX_BYTES = 400 * 1024;
const NETWORKS: Record<string, string> = {
  '1': 'eth', '10': 'optimism', '56': 'bsc', '137': 'polygon_pos', '8453': 'base', '42161': 'arbitrum', '43114': 'avax', '4663': 'robinhood',
  '999': 'hyperevm', '130': 'unichain', '57073': 'ink', '196': 'x-layer', '5000': 'mantle', '5042': 'arc',
};
const LLAMA: Record<string, string> = {
  Ethereum: '1', 'OP Mainnet': '10', BSC: '56', Polygon: '137', Base: '8453', Arbitrum: '42161', Avalanche: '43114', 'Hyperliquid L1': '999', Unichain: '130',
  Ink: '57073', 'X Layer': '196', XLayer: '196', Mantle: '5000', 'Robinhood Chain': '4663',
};
interface Token {
  chainId: string;
  address: string;
  symbol: string;
  tvl: number;
}
const tokens = new Map<string, Token>();
const add = (chainId: string | undefined, address: string | undefined, symbol: string, tvl: number) => {
  if (!chainId || !address || !/^0x[0-9a-fA-F]{40}$/.test(address) || /^0x(0{40}|e{40})$/i.test(address)) return;
  if (tokenLogoUrl(symbol, chainId, address) || listedToken(chainId, address)?.logoUrl) return;
  const key = `${chainId}:${address.toLowerCase()}`;
  const known = tokens.get(key);
  if (known) known.tvl += tvl;
  else tokens.set(key, { chainId, address: address.toLowerCase(), symbol, tvl });
};
const pools = (JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { pools: { networkId?: string; chainId?: string; pair: string; tokens?: string[]; tvlUsd: number; solana?: string }[] }).pools;
for (const pool of pools) {
  if (pool.solana) continue;
  const names = pool.pair.split(/[/-]/);
  pool.tokens?.forEach((address, index) => add(pool.networkId ?? pool.chainId, address, names[index] ?? '?', pool.tvlUsd));
}
// what the vaults take in
const vaults = ((await (await fetch('https://yields.llama.fi/pools')).json()) as { data: { chain: string; symbol: string; tvlUsd: number; exposure?: string; underlyingTokens?: string[] | null }[] }).data;
for (const vault of vaults) if (vault.exposure === 'single' && vault.underlyingTokens?.length === 1) add(LLAMA[vault.chain], vault.underlyingTokens[0], vault.symbol, vault.tvlUsd);

async function picture(url: string): Promise<boolean> {
  for (let round = 0; round < 2; round++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
      const bytes = (await response.arrayBuffer()).byteLength;
      return response.ok && /^image\/(png|webp|jpeg|svg\+xml|gif)/.test(response.headers.get('content-type') ?? '') && bytes > 0 && bytes <= MAX_BYTES;
    } catch {
      // once more
    }
  }
  return false;
}
async function each<T>(list: readonly T[], workers: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < list.length) await work(list[next++]!);
  }));
}

// a source this machine cannot reach has none of the pictures, it seems: 974 tokens "without a logo" on 30.12.2026
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
for (const source of new URLSearchParams(remoteTokenLogoUrl('1', WETH)!.split('?')[1]).getAll('src')) {
  if (!(await picture(source))) throw new Error(`${new URL(source).host} zeigt nicht einmal das Logo von WETH: nicht erreichbar, nichts geschrieben`);
}

const wanted = [...tokens.values()].filter(({ tvl }) => tvl >= MIN_TVL);
const missing: Token[] = [];
await each(wanted, 24, async (token) => {
  const sources = new URLSearchParams(remoteTokenLogoUrl(token.chainId, token.address)!.split('?')[1]).getAll('src');
  for (const source of sources) if (await picture(source)) return;
  missing.push(token);
});
console.log(`${wanted.length} Token ab ${MIN_TVL} $ ohne eingebautes Logo, ${missing.length} davon nirgends`);

const found = new Map<string, string>();
const calls: { network: string; chainId: string; part: Token[] }[] = [];
for (const [chainId, network] of Object.entries(NETWORKS)) {
  const here = missing.filter((token) => token.chainId === chainId).sort((a, b) => b.tvl - a.tvl);
  for (let i = 0; i < here.length; i += 30) calls.push({ network, chainId, part: here.slice(i, i + 30) });
}
for (const { network, chainId, part } of calls) {
  for (let round = 0; round < 6; round++) {
    const response = await fetch(`https://api.geckoterminal.com/api/v2/networks/${network}/tokens/multi/${part.map(({ address }) => address).join(',')}`);
    if (response.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 20_000));
      continue;
    }
    if (response.ok) {
      const { data } = (await response.json()) as { data: { attributes: { address: string; image_url?: string | null } }[] };
      for (const { attributes } of data) if (attributes.image_url && HOSTS.some((host) => attributes.image_url!.startsWith(`https://${host}/`))) found.set(`${chainId}:${attributes.address.toLowerCase()}`, attributes.image_url.split('?')[0]!);
    } else console.log(`${network}: HTTP ${response.status}`);
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 2_200));
}
// CoinGecko's own directory: every contract with its coin, then the pictures of 250 coins a call
const PLATFORMS: Record<string, string> = {
  '1': 'ethereum', '10': 'optimistic-ethereum', '56': 'binance-smart-chain', '137': 'polygon-pos', '8453': 'base', '42161': 'arbitrum-one', '43114': 'avalanche',
  '4663': 'robinhood', '999': 'hyperevm', '130': 'unichain', '57073': 'ink', '196': 'x-layer', '5000': 'mantle', '5042': 'arc',
};
async function patient(url: string): Promise<unknown> {
  for (let round = 0; ; round++) {
    const response = await fetch(url);
    if (response.ok) return response.json();
    if (round >= 6) throw new Error(`${url.slice(0, 80)}: HTTP ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 20_000));
  }
}
const coins = (await patient('https://api.coingecko.com/api/v3/coins/list?include_platform=true')) as { id: string; platforms?: Record<string, string | null> }[];
const coinAt = new Map<string, string>();
for (const { id, platforms } of coins) for (const [platform, address] of Object.entries(platforms ?? {})) if (address) coinAt.set(`${platform}:${address.toLowerCase()}`, id);
const open = missing.flatMap(({ chainId, address }) => {
  const coin = found.has(`${chainId}:${address}`) ? undefined : coinAt.get(`${PLATFORMS[chainId]}:${address}`);
  return coin ? [{ key: `${chainId}:${address}`, coin }] : [];
});
console.log(`${found.size} bei GeckoTerminal, ${open.length} weitere im Verzeichnis von CoinGecko`);
const ids = [...new Set(open.map(({ coin }) => coin))];
for (let i = 0; i < ids.length; i += 100) {
  const rows = (await patient(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=250&ids=${ids.slice(i, i + 100).join(',')}`)) as { id: string; image?: string }[];
  const images = new Map(rows.map(({ id, image }) => [id, image]));
  for (const { key, coin } of open) if (images.get(coin)) found.set(key, images.get(coin)!.split('?')[0]!);
}
// the pictures of the last run stay (the app knows them already, so the search above leaves them out); all from the one
// host the app asks
const candidates = new Map([...Object.entries(TOKEN_LOGO_PATHS).map(([key, path]) => [key, `${TOKEN_LOGO_PREFIX}${path}`] as const), ...found]);
for (const [key, url] of candidates) candidates.set(key, url.replace('https://assets.coingecko.com/', 'https://coin-images.coingecko.com/'));
const good: [string, string][] = [];
await each([...candidates], 12, async ([key, url]) => {
  if (await picture(url)) good.push([key, url]);
});
const PREFIX = TOKEN_LOGO_PREFIX;
const rows = good
  .map(([key, url]) => [key, url.replace(PREFIX, '')] as const)
  .filter(([, path]) => !path.startsWith('https:'))
  .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
// a source that did not answer must not empty the list
if (rows.length < Object.keys(TOKEN_LOGO_PATHS).length * 0.9) throw new Error(`Nur ${rows.length} Bilder statt ${Object.keys(TOKEN_LOGO_PATHS).length}: nichts geschrieben`);
writeFileSync(
  new URL('../src/app/token-logo-data.ts', import.meta.url),
  `// Written by scripts/token-logos.ts (${new Date().toISOString().slice(0, 10)}): pictures of tokens the other sources of the app lack, by chain and\n// address, from CoinGecko. The logos are the trademarks of their projects; the app shows them only to name the token.\nexport const TOKEN_LOGO_PREFIX = '${PREFIX}';\nexport const TOKEN_LOGO_PATHS: Readonly<Record<string, string>> = {\n${rows.map(([key, path]) => `  '${key}': ${JSON.stringify(path).replace(/^"|"$/g, "'")},`).join('\n')}\n};\n`,
);
const left = missing.filter(({ chainId, address }) => !rows.some(([key]) => key === `${chainId}:${address}`)).sort((a, b) => b.tvl - a.tvl);
console.log(`${rows.length} Bilder gefunden, ${left.length} Token bleiben beim Buchstaben: ${left.slice(0, 60).map(({ symbol, chainId, address, tvl }) => `${symbol}@${chainId} ${address} ${Math.round(tvl / 1000)}k`).join(', ')}`);

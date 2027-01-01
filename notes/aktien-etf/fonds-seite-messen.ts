// The tab "ETFs & Aktien" on real data: how many requests it needs, how long until the first screen has all its prices,
// which tokens have money in the directory but no price, and which ones DexScreener knows with a pool the directory misses.
//   VERZEICHNIS=<folder with pools.json> [GECKO=1] NODE_USE_ENV_PROXY=1 npx tsx notes/aktien-etf/fonds-seite-messen.ts
// Uses the app's own classes (StockMarket, PoolListing); nothing is sent. GECKO=1 compares the prices with those of
// GeckoTerminal (30 calls a minute for the whole address: nothing else may ask it meanwhile).
import { readFileSync } from 'node:fs';
import { JsonRpcProvider } from 'ethers';
import { PoolListing } from '../../src/app/pool-listing.ts';
import { StockMarket } from '../../src/app/stock-market.ts';
import { GECKO_API, geckoNetwork } from '../../src/gecko-networks.ts';
import { DIRECTORY_URL } from '../../src/pool-directory.ts';
import { RWA_SOLANA, RWA_TOKENS, rwaKey } from '../../src/rwa.ts';
import { stockTokens } from '../../src/stock-tokens.ts';

const folder = process.env.VERZEICHNIS;
if (!folder) throw new Error('VERZEICHNIS=<Ordner mit pools.json> fehlt');
/** Cards on the first screen of a phone. */
const FIRST_SCREEN = 8;
const memory = new Map<string, string>();
const storage = { get: (key: string) => memory.get(key) ?? null, set: (key: string, value: string) => void memory.set(key, value), remove: (key: string) => void memory.delete(key) };
const calls = new Map<string, number>();
const failed: string[] = [];
const count = (name: string): void => void calls.set(name, (calls.get(name) ?? 0) + 1);

async function request({ url, method = 'GET' }: { url: string; method?: string }, timeoutMs = 30_000): Promise<{ status: number; body: string }> {
  if (url.startsWith(DIRECTORY_URL.replace(/[^/]*$/, ''))) return { status: 200, body: readFileSync(`${folder}/pools.json`, 'utf8') };
  const alone = url.includes('/token-pairs/');
  count(`${new URL(url).hostname}${alone ? ' (einzeln)' : ''}`);
  const response = await fetch(url, { method, signal: AbortSignal.timeout(timeoutMs) });
  if (response.status !== 200) failed.push(`${response.status} ${url.slice(0, 90)}`);
  return { status: response.status, body: await response.text() };
}

const platform = { storage, request } as never;
const listing = new PoolListing(platform);
const problem = await listing.refresh();
if (problem) throw new Error(problem);
const counted = listing.counted();
console.log(`Verzeichnis: ${listing.pools().length} Pools, ${counted.size} Fonds-Token mit Geld, frisch: ${listing.fresh()}`);

const base = new JsonRpcProvider('https://mainnet.base.org', 8453, { staticNetwork: true });
const names = new Map<string, string>();
for (const { symbol, chains, solana } of [...stockTokens(), ...RWA_TOKENS]) {
  for (const { chainId, address } of chains) names.set(rwaKey(chainId, address), symbol);
  if (solana) names.set(rwaKey(RWA_SOLANA, solana.address), symbol);
}
const nameOf = (key: string): string => `${names.get(key) ?? '?'} ${key}`;
const dollars = (usd = 0): string => (usd >= 1e6 ? `${(usd / 1e6).toFixed(1)} Mio. $` : `${Math.round(usd).toLocaleString('de-DE')} $`);

const started = Date.now();
let screenAt: number | undefined;
let drawn = 0;
/** What the top of the page shows once the directory is there. */
const top = [...counted].sort(([, a], [, b]) => b.liquidityUsd - a.liquidityUsd).slice(0, FIRST_SCREEN).map(([key]) => key);
const market = new StockMarket(platform, () => {
  drawn++;
  const { live } = market.state();
  if (screenAt === undefined && top.every((key) => live.get(key)?.priceUsd !== undefined)) screenAt = Date.now();
}, undefined, async (to, data) => (count('Base (Knoten)'), base.call({ to, data })), () => listing.counted());
await market.refresh();
const firstAt = Date.now();
// it asks for the rest a minute later, by itself: here right away
let rounds = 1;
while (market.state().missing && rounds < 4) {
  await new Promise((resolve) => setTimeout(resolve, 60_500));
  await market.refresh();
  rounds++;
}
await market.search();
const { live, missing, found, error } = market.state();
console.log(`Erster Bildschirm (${FIRST_SCREEN} Karten) mit allen Kursen: ${screenAt ? `${((screenAt - started) / 1000).toFixed(1)} s` : 'nie'}; erste Runde ${((firstAt - started) / 1000).toFixed(1)} s, ${rounds} Runden, ${drawn} Meldungen an die Seite`);
console.log(`Anfragen: ${[...calls].map(([name, number]) => `${name} ${number}`).join(', ')}; noch offen ${missing}; selbst gefundene Coinbase-Token ${found.length}${error ? `; ${error}` : ''}`);
for (const line of failed.slice(0, 10)) console.log(`  Antwort ${line}`);

const blind = [...live].filter(([, now]) => now.liquidityUsd >= 1_000 && now.priceUsd === undefined).sort(([, a], [, b]) => b.liquidityUsd - a.liquidityUsd);
console.log(`\nGeld, aber kein Kurs: ${blind.length}`);
for (const [key, now] of blind.slice(0, 25)) console.log(`  ${nameOf(key)}: ${dollars(now.liquidityUsd)}`);

// what DexScreener says itself, without the directory's sums
const alone = new StockMarket({ storage: { get: () => memory.get('stockMarket') ?? null, set: () => undefined } } as never, () => undefined);
const unknown = [...alone.state().live].filter(([key, now]) => !key.startsWith(`${RWA_SOLANA}:`) && now.liquidityUsd >= 1_000 && !counted.has(key)).sort(([, a], [, b]) => b.liquidityUsd - a.liquidityUsd);
console.log(`\nPool ab 1.000 $ bei DexScreener, aber nicht im Verzeichnis: ${unknown.length}`);
for (const [key, now] of unknown.slice(0, 25)) console.log(`  ${nameOf(key)}: ${dollars(now.liquidityUsd)}`);

if (process.env.GECKO) {
  const evm = [...counted].filter(([key]) => live.get(key)?.priceUsd !== undefined).sort(([, a], [, b]) => b.liquidityUsd - a.liquidityUsd).slice(0, 300);
  const byChain = new Map<string, string[]>();
  for (const [key] of evm) {
    const [chainId, address] = key.split(':') as [string, string];
    byChain.set(chainId, [...(byChain.get(chainId) ?? []), address]);
  }
  const off: [number, string][] = [];
  let compared = 0;
  for (const [chainId, addresses] of byChain) {
    for (let from = 0; from < addresses.length; from += 30) {
      const { status, body } = await request({ url: `${GECKO_API}/networks/${geckoNetwork(chainId)}/tokens/multi/${addresses.slice(from, from + 30).join(',')}` });
      await new Promise((resolve) => setTimeout(resolve, 2_200));
      if (status !== 200) continue;
      for (const { attributes } of (JSON.parse(body) as { data: { attributes: { address: string; price_usd?: string } }[] }).data) {
        const key = rwaKey(chainId, attributes.address);
        const [ours, theirs] = [live.get(key)?.priceUsd, Number(attributes.price_usd)];
        if (!ours || !(theirs > 0)) continue;
        compared++;
        off.push([ours / theirs - 1, `${nameOf(key)}: ${ours} gegen ${theirs}, ${dollars(counted.get(key)?.liquidityUsd)}`]);
      }
    }
  }
  off.sort(([a], [b]) => Math.abs(b) - Math.abs(a));
  const within = (limit: number): number => off.filter(([share]) => Math.abs(share) <= limit).length;
  console.log(`\nKurse gegen GeckoTerminal: ${compared} verglichen, ${within(0.005)} bis 0,5 % gleich, ${within(0.02)} bis 2 %, ${within(0.05)} bis 5 %`);
  for (const [share, line] of off.slice(0, 20)) console.log(`  ${(share * 100).toFixed(1)} %  ${line}`);
}
base.destroy();

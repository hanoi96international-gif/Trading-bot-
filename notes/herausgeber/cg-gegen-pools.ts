// Tokens of issuers (as CoinGecko names them) that have a pool with money in the exact count, and that the app does not know
import { existsSync, readFileSync } from 'node:fs';
import { fundAddresses } from '../../src/fund-tokens.ts';
import { TOKEN_LIST } from '../../src/token-list-data.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
const S = process.env.S!;
const list = JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8')) as { id: string; symbol: string; name: string; platforms: Record<string, string> }[];
const CHAINS: Record<string, string> = { base: '8453', ethereum: '1', robinhood: '4663', 'arbitrum-one': '42161', 'optimistic-ethereum': '10', ink: '57073', 'binance-smart-chain': '56', 'polygon-pos': '137', avalanche: '43114', unichain: '130', 'x-layer': '196', mantle: '5000', hyperevm: '999', solana: 'solana', arc: '5042' };
const known = new Set<string>();
for (const key of fundAddresses().keys()) known.add(key.toLowerCase());
for (const [chain, rows] of Object.entries(TOKEN_LIST as Record<string, any[]>)) for (const row of rows) known.add(`${chain}:${row[0].toLowerCase()}`);
for (const t of RWA_TOKENS as any[]) { for (const c of t.chains) known.add(`${c.chainId}:${c.address.toLowerCase()}`); }
const dir = JSON.parse(readFileSync(`${S}/verzeichnis/pools.json`, 'utf8'));
console.log('gelernt:', JSON.stringify(dir.n)?.length, Array.isArray(dir.n) ? dir.n.length : Object.keys(dir.n ?? {}).length, JSON.stringify((dir.n ?? [])[0] ?? Object.entries(dir.n ?? {})[0])?.slice(0, 300));
const LOOKS = /tokeni[sz]ed|xstock|rstock|astock|bstock|dshare|robinhood token|pre-?ipo|\betf\b|\betp\b|\bstock\b|\bshares?\b|\bequity\b|\bfund\b|\bgold\b|\bsilver\b|platinum|palladium|uranium|copper|\boil\b|wheat|\bindex\b|\bbasket\b|treasur|t-bill|\bbond\b|\bnote\b|securit|stablecoin|\beur|\bfranc|\bpound|\byen\b|peso|\breal\b|rupiah|\bwon\b|dollar|\blira\b|\brand\b|naira/i;
const inPools = new Map<string, any>();
for (const id of Object.values(CHAINS)) {
  const file = `${S}/ketten2/token-${id}.json`;
  if (!existsSync(file)) continue;
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  for (const t of Array.isArray(raw) ? raw : raw.tokens ?? []) inPools.set(`${id}:${(t.address ?? t.token).toLowerCase()}`, t);
}
console.log('unbekannte Token in Pools mit Geld:', inPools.size);
let hit = 0;
const rows: string[] = [];
for (const c of list) for (const [p, a] of Object.entries(c.platforms)) {
  const chain = CHAINS[p];
  if (!chain || !a) continue;
  const key = `${chain}:${a.toLowerCase()}`;
  const t = inPools.get(key);
  if (!t || known.has(key)) continue;
  hit++;
  if (LOOKS.test(c.name)) rows.push(`${String(Math.round(t.usd)).padStart(9)} $ ${chain.padStart(6)} ${c.symbol} | ${c.name} | ${a} | ${t.pools} Pools`);
}
console.log('davon bei CoinGecko gelistet:', hit, '; dem Namen nach in den gewünschten Gruppen:', rows.length);
console.log(rows.sort((a, b) => parseInt(b) - parseInt(a)).join('\n'));

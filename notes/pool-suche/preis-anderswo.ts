// How often would the check of a far price (src/price-trust.ts) hold a rebalance back for nothing? Takes the traded pools
// of a run of the directory and holds the price of each against what the app's own reader (src/market-price.ts) says the
// two tokens cost by everybody else: next to every gap of a pool people trade in is a false alarm. DexScreener's answers
// are kept in $S/anderswo, so that a second call only compares again, in seconds (give another $S, or empty the folder,
// for new ones; about ten minutes for all pools). The other pools the app reads on the chain itself are not asked here.
//   S=<scratchpad> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/preis-anderswo.ts <run> [least $ traded a day] [least $ held] [share of the pools, 1 = all]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isDollarAt } from '../../src/fund-tokens.ts';
import { MarketPrices } from '../../src/market-price.ts';
import { isOffMarket, marketGap } from '../../src/pool-health.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { SOLANA, poolSide } from '../../src/screener.ts';
import { SOLANA_DOLLARS } from '../../src/solana/programs.ts';

const S = process.env.S!;
const [run, leastTraded = '300', leastHeld = '5000', share = '1'] = process.argv.slice(2);
interface Row { key: string; in: boolean; tokens: string[]; tvl: number; vol?: number }
const chainOf = (key: string) => key.slice(0, key.indexOf(':'));
const written = (chainId: string, token: string) => (chainId === SOLANA ? token : token.toLowerCase());
const rows = (JSON.parse(readFileSync(`${S}/verzeichnis/${run}/herkunft.json`, 'utf8')) as Row[]).filter(
  (row, index) => row.in && (row.vol ?? 0) >= Number(leastTraded) && row.tvl >= Number(leastHeld) && (index * 0.618034) % 1 < Number(share) && (chainOf(row.key) === SOLANA || DEXSCREENER_CHAINS[chainOf(row.key)]),
);
const directory = JSON.parse(readFileSync(`${S}/verzeichnis/${run}/pools.json`, 'utf8')) as { chains: Record<string, { p: [string, string, number, number, number][] }> };
const fees = new Map(Object.entries(directory.chains).flatMap(([chainId, { p }]) => p.map(([, address, , , fee]) => [`${chainId}:${address}`.toLowerCase(), fee] as const)));

// every token's pools, as DexScreener lists them
const folder = `${S}/anderswo`;
mkdirSync(folder, { recursive: true });
const tokens = [...new Set(rows.flatMap(({ key, tokens }) => tokens.map((token) => `${chainOf(key)}:${written(chainOf(key), token)}`)))];
const answers = new Map<string, any[]>();
let [next, at] = [0, 0];
const file = (token: string) => `${folder}/${token.replace(':', '_')}.json`;
const ask = async (chainId: string, address: string): Promise<any[] | undefined> => {
  const token = `${chainId}:${address}`;
  const kept = answers.get(token);
  if (kept) return kept;
  if (existsSync(file(token))) answers.set(token, JSON.parse(readFileSync(file(token), 'utf8')));
  for (let tries = 0; !answers.has(token) && tries < 7; tries++) {
    next = Math.max(next, Date.now()) + 210;
    await new Promise((resolve) => setTimeout(resolve, next - Date.now()));
    const answer = await fetch(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId] ?? chainId}/${address}`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    const raw = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
    if (Array.isArray(raw)) {
      // (what the app reads, and no more)
      const pairs = raw.map(({ dexId, labels, pairAddress, baseToken, quoteToken, priceNative, priceUsd, liquidity, volume, txns }) => ({ dexId, labels, pairAddress, baseToken, quoteToken, priceNative, priceUsd, liquidity, volume, txns }));
      answers.set(token, pairs);
      writeFileSync(file(token), JSON.stringify(pairs));
    } else next = Date.now() + 10_000;
  }
  return answers.get(token);
};
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (at < tokens.length) {
      const token = tokens[at++]!;
      await ask(chainOf(token), token.slice(chainOf(token).length + 1));
    }
  }),
);

const byName = new Map(Object.entries(DEXSCREENER_CHAINS).map(([id, name]) => [name, id]));
let questions = 0;
const market = new MarketPrices(
  async (url) => {
    questions++;
    const [, name, token] = /token-pairs\/v1\/([^/]+)\/(.+)$/.exec(url)!;
    const pairs = await ask(byName.get(name!) ?? name!, token!);
    return pairs ? { status: 200, body: JSON.stringify(pairs) } : { status: 429, body: '' };
  },
  () => 1,
);
/** (A dollar costs one: the app asks nobody for it.) */
const elsewhere = async (chainId: string, token: string, pool: string): Promise<{ usd: number; liquidityUsd: number } | undefined> =>
  (chainId === SOLANA ? SOLANA_DOLLARS.has(token) : isDollarAt(chainId, token, '')) ? { usd: 1, liquidityUsd: Infinity } : market.on(chainId)!(token, undefined, pool);
interface Compared { key: string; pair: string; vol: number; fee: number; own: number; gap: number; behind: number }
const known: Compared[] = [];
let [compared, unlisted, silent] = [0, 0, 0];
for (const { key, tokens: both, vol = 0 } of rows) {
  const chainId = chainOf(key);
  const address = key.slice(chainId.length + 1);
  const pair = both.flatMap((token) => answers.get(`${chainId}:${written(chainId, token)}`) ?? []).find((entry) => String(entry.pairAddress).toLowerCase() === address.toLowerCase());
  if (!pair) {
    if (both.some((token) => !answers.has(`${chainId}:${written(chainId, token)}`))) silent++;
    else unlisted++;
    continue;
  }
  let sides: Awaited<ReturnType<typeof elsewhere>>[];
  try {
    sides = [await elsewhere(chainId, pair.baseToken.address, address), await elsewhere(chainId, pair.quoteToken.address, address)];
  } catch {
    silent++;
    continue;
  }
  compared++;
  const [base, quote] = sides;
  if (!base || !quote) continue;
  known.push({
    key, pair: `${pair.baseToken.symbol}/${pair.quoteToken.symbol}`, vol, fee: fees.get(key.toLowerCase()) ?? 0,
    own: poolSide(pair, chainId, String(pair.baseToken.address).toLowerCase())?.provenUsd ?? 0,
    gap: marketGap(Number(pair.priceNative), base.usd, quote.usd)!,
    behind: Math.min(base.liquidityUsd, quote.liquidityUsd),
  });
}
const percent = (count: number, digits = 1) => `${count} (${((count / compared) * 100).toFixed(digits)} %)`;
const off = known.filter(({ gap, fee }) => isOffMarket(gap, fee)).sort((a, b) => b.vol - a.vol);
console.log(`${rows.length} Pools mit ${tokens.length} Token, ${compared} verglichen (${questions} Fragen der App), ${silent} ohne Antwort, ${unlisted} kennt DexScreener nicht`);
console.log(`Andere nennen einen Kurs: ${percent(known.length)}; der Pool ist für sie weiter als 2 % und seine Gebühr daneben: ${percent(off.length, 2)}`);
for (const row of off) {
  console.log(`${row.key.slice(0, 24).padEnd(24)} ${row.pair.slice(0, 22).padEnd(22)} ${(row.gap * 100).toFixed(1).padStart(8)} %  Gebühr ${(row.fee / 10_000).toFixed(2)}  Handel ${Math.round(row.vol)}  eigenes Geld ${Math.round(row.own)}  dahinter ${Math.round(row.behind)}`);
}
process.exit(0);

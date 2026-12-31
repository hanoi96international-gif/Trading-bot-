// How many pools DexScreener names without a price: then it knows neither the money in them nor the day's trading (it adds
// up only the trades it had a price for), and "0 $" is no answer. S: a folder with a run of the directory program with
// DETAILS=1 ($S/verzeichnis/<run>/herkunft.json, zustand.json). About a minute for 8,000 pools (300 calls a minute are free).
// Usage: S=<folder> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/ohne-preis.ts <run> [chain,chain …]
import { readFileSync, writeFileSync } from 'node:fs';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const [run = 'neu', only] = process.argv.slice(2);
const keys = new Set<string>([
  ...(JSON.parse(readFileSync(`${S}/verzeichnis/${run}/herkunft.json`, 'utf8')) as { key: string }[]).map(({ key }) => key),
  ...Object.keys((JSON.parse(readFileSync(`${S}/verzeichnis/${run}/zustand.json`, 'utf8')) as { checked: Record<string, unknown> }).checked),
]);
const by = new Map<string, string[]>();
for (const key of keys) {
  const [chainId, address] = key.split(':') as [string, string];
  if (DEXSCREENER_CHAINS[chainId] && (!only || only.split(',').includes(chainId))) (by.get(chainId) ?? by.set(chainId, []).get(chainId)!).push(address);
}
const calls = [...by].flatMap(([chainId, list]) => Array.from({ length: Math.ceil(list.length / 30) }, (_, i) => ({ chainId, part: list.slice(i * 30, i * 30 + 30) })));
const none: { chainId: string; address: string; pair: string; dex: string; usd?: number; day?: number; native?: string }[] = [];
const count = new Map<string, { asked: number; named: number; none: number; silent: number }>();
let next = 0;
await Promise.all(
  Array.from({ length: 4 }, async (_, lane) => {
    await new Promise((resolve) => setTimeout(resolve, lane * 250));
    while (next < calls.length) {
      const { chainId, part } = calls[next++]!;
      const at = count.get(chainId) ?? count.set(chainId, { asked: 0, named: 0, none: 0, silent: 0 }).get(chainId)!;
      const started = Date.now();
      let raw: unknown;
      // (it lets a machine that asks too fast wait for up to a minute)
      for (const wait of [0, 5_000, 20_000]) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        raw = await fetch(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${part.join(',')}`, { signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : undefined), () => undefined);
        if (raw) break;
      }
      if (!raw) at.silent += part.length;
      else {
        at.asked += part.length;
        for (const pair of (raw as { pairs?: any[] }).pairs ?? []) {
          at.named++;
          if (Number(pair.priceUsd) > 0) continue;
          at.none++;
          none.push({ chainId, address: String(pair.pairAddress).toLowerCase(), pair: `${pair.baseToken?.symbol}/${pair.quoteToken?.symbol}`, dex: pair.dexId, usd: pair.liquidity?.usd, day: pair.volume?.h24, native: pair.priceNative });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1_000 - (Date.now() - started))));
    }
  }),
);
for (const [chainId, { asked, named, none, silent }] of count) console.log(chainId.padEnd(6), `${asked} gefragt, ${named} dort bekannt, ${none} ohne Preis${silent ? `, ${silent} ohne Antwort` : ''}`);
console.log(`${none.length} ohne Preis, davon ${none.filter(({ usd }) => usd).length} mit Geld, ${none.filter(({ day }) => day).length} mit Umsatz`);
writeFileSync(`${S}/ohne-preis.json`, JSON.stringify(none));
for (const entry of none.sort((a, b) => (b.day ?? 0) - (a.day ?? 0)).slice(0, 25)) console.log(entry.chainId, entry.address, entry.pair, entry.dex.slice(0, 12), 'Geld', entry.usd, 'Umsatz', entry.day);
process.exit(0);

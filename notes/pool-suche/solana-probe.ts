// The Solana part of the directory alone (scripts/solana-verzeichnis.ts), about 25 seconds. S: a folder with the
// counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and
// CoinGecko's coin list with platforms ($S/arten/cg-liste.json).
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { SOLANA_STOCKS } from '../../src/solana-list-data.ts';
import { solanaDirectory } from '../../scripts/solana-verzeichnis.ts';
import { learnTokens } from '../../src/learned-tokens.ts';
import { readDirectory } from '../../src/pool-directory.ts';
const S = process.env.S!;
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/alt2/pools.json`, 'utf8')));
learnTokens(dir.tokens);
const pace = (gap: number) => {
  let next = 0;
  return async (url: string): Promise<any> => {
    for (let attempt = 1; ; attempt++) {
      const at = Math.max(next, Date.now());
      next = at + gap;
      await new Promise((r) => setTimeout(r, at - Date.now()));
      const res = await fetch(url, { signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
      if (res?.status === 200) return res.json();
      if (res?.status === 404) return undefined;
      if (attempt >= 5) throw new Error(`HTTP ${res?.status}: ${url.slice(0, 120)}`);
      console.log('  noch einmal', res?.status, url.slice(0, 90));
      next = Math.max(next, Date.now() + (res?.status === 429 ? 10_000 : 1500 * attempt));
    }
  };
};
const mints = [...new Set([...RWA_TOKENS.map((t) => t.solana?.address), ...SOLANA_STOCKS.map((r) => r[0]), ...dir.tokens.flatMap((t) => (t.chainId === 'solana' ? [t.address] : []))].filter((m): m is string => !!m))];
const keptFile = `${S}/solana/kept.json`;
const kept = existsSync(keptFile) ? JSON.parse(readFileSync(keptFile, 'utf8')) : {};
const t = Date.now();
const listed = new Set<string>((JSON.parse(readFileSync(`${S}/arten/cg-liste.json`, 'utf8')) as { platforms?: Record<string, string> }[]).flatMap((c) => (c.platforms?.solana ? [c.platforms.solana] : [])));
const cacheFile = `${S}/solana/ds.json`;
const cache: Record<string, unknown> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
const ds = pace(Number(process.env.DS_MS ?? 420));
const screener = async (url: string) => (cache[url] ??= (await ds(url)) ?? null);
try {
  const r = await solanaDirectory({ get: pace(100), screener, jupiter: pace(2_300), mints, listed, kept, now: Date.now(), say: (x) => console.log(Math.round((Date.now() - t) / 1000), 's', x) });
  writeFileSync(`${S}/solana/neu2.json`, JSON.stringify({ ...r, funds: [...r.funds] }));
  console.log(r.pools.length, 'Pools', r.funds.size, 'mit Fonds/Währung', r.others.length, 'andere', r.out.length, 'draußen');
} finally {
  writeFileSync(keptFile, JSON.stringify(kept));
  writeFileSync(cacheFile, JSON.stringify(cache));
}
console.log(Math.round((Date.now() - t) / 1000), 's');
process.exit(0);

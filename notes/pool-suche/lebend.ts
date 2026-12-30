// what DexScreener says of the pools the directory does not have
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { ZeroAddress } from 'ethers';
import { readDirectory } from '../../src/pool-directory.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { learnTokens } from '../../src/learned-tokens.ts';
import { knownWeth } from '../../src/prices.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const directory = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/pools.json`, 'utf8')));
learnTokens(directory.tokens);
const listed = new Set([...directory.pools, ...directory.others].map((p) => `${p.chainId}:${p.address}`));
const chains = process.argv[2]!.split(',');
const out = process.argv[3]!;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let next = 0;
async function json(url: string): Promise<any> {
  for (let attempt = 1; attempt < 6; attempt++) {
    const at = Math.max(next, Date.now()); next = at + 230; await pause(at - Date.now());
    const r = await fetch(url, { signal: AbortSignal.timeout(25000) }).catch(() => undefined);
    if (r?.status === 200) return r.json().catch(() => undefined);
    if (r?.status === 429) next = Date.now() + 15000; else await pause(1500 * attempt);
  }
  return undefined;
}
const result: any[] = [];
for (const chainId of chains) {
  const asked: any[] = [];
  for (const kind of ['v3', 'v4']) {
    const file = `${S}/ketten/${kind}-${chainId}.json`;
    if (!existsSync(file)) continue;
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const usd = new Map<string, number>(data.usd.map(([t, p]: [string, number]) => [t.toLowerCase(), p]));
    const dec = new Map<string, number>(data.decimals.map(([t, p]: [string, number]) => [t.toLowerCase(), p]));
    const w = knownWeth(chainId)?.toLowerCase();
    if (w) { usd.set(ZeroAddress, usd.get(w) ?? 0); dec.set(ZeroAddress, 18); }
    const seen = new Set<string>();
    for (const row of data.rows) {
      const id = row.id.toLowerCase();
      if (seen.has(id) || listed.has(`${chainId}:${id}`)) continue;
      seen.add(id);
      const tokens = row.tokens.map((t: string) => t.toLowerCase());
      let money = 0;
      tokens.forEach((t: string, i: number) => {
        const [p, d] = [usd.get(t), dec.get(t)];
        if (!p || d === undefined) return;
        if (row.held) money += (Number(row.held[i]) / 10 ** d) * p;
        else {
          const root = Number(BigInt(row.slot0) & ((1n << 160n) - 1n)) / 2 ** 96;
          const m = (((i === 0 ? Number(row.liquidity) / root : Number(row.liquidity) * root) * 0.005) / 10 ** d) * p;
          money = money ? Math.min(money, m) : m;
        }
      });
      if (!(money >= (row.held ? 1000 : 10))) continue;
      asked.push({ c: chainId, x: row.dex, id, t: tokens, k: tokens.filter((t: string) => trustedToken(chainId, t)).length, m: Math.round(money), h: row.hook && row.hook !== ZeroAddress ? row.hook : undefined });
    }
  }
  const at = Date.now();
  if (DEXSCREENER_CHAINS[chainId]) {
    const by = new Map(asked.map((a) => [a.id, a]));
    const parts = Array.from({ length: Math.ceil(asked.length / 30) }, (_, i) => asked.slice(i * 30, i * 30 + 30));
    let i = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (i < parts.length) {
        const part = parts[i++]!;
        const raw = await json(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${part.map((p) => p.id).join(',')}`);
        for (const pair of raw?.pairs ?? []) {
          const a = by.get(String(pair.pairAddress).toLowerCase());
          if (a) Object.assign(a, { s: `${pair.baseToken.symbol}/${pair.quoteToken.symbol}`, l: Math.round(pair.liquidity?.usd ?? 0), v: Math.round(pair.volume?.h24 ?? 0), n: (pair.txns?.h24?.buys ?? 0) + (pair.txns?.h24?.sells ?? 0), a: pair.pairCreatedAt ? Math.round((Date.now() - pair.pairCreatedAt) / 86400000) : undefined });
        }
      }
    }));
  }
  result.push(...asked);
  const named = asked.filter((a) => a.s);
  console.log(chainId, asked.length, 'gefragt', named.length, 'benannt', Math.round((Date.now() - at) / 1000), 's');
  writeFileSync(out, JSON.stringify(result));
}

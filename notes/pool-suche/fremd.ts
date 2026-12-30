// how many pools with one unknown token would DexScreener be asked for, by the least money of the known one
import { existsSync, readFileSync } from 'node:fs';
import { trustedToken } from '../../src/fund-tokens.ts';
import { knownWeth } from '../../src/prices.ts';
import { type Coin, knownWorth } from '../../scripts/pool-scan/lesen.ts';
const S = process.env.S!;
const chains = process.argv.slice(2);
const steps = [2500, 5000, 10000, 25000, 50000];
for (const chainId of chains) {
  const line: string[] = [];
  for (const kind of ['v3', 'v4']) {
    const file = `${S}/ketten/${kind}-${chainId}.json`;
    if (!existsSync(file)) continue;
    const data = JSON.parse(readFileSync(file, 'utf8'));
    const coins = new Map<string, Coin>(data.decimals.map(([t, d]: [string, number]) => [t.toLowerCase(), { decimals: d }]));
    for (const [t, p] of data.usd) coins.get(t.toLowerCase())!.usd = p;
    const w = coins.get(knownWeth(chainId)?.toLowerCase() ?? '');
    if (w) coins.set('0x0000000000000000000000000000000000000000', w);
    const count = steps.map(() => 0);
    let both = 0;
    for (const row of data.rows) {
      const pool = { ...row, address: row.id, tokens: row.tokens.map((t: string) => t.toLowerCase()), held: row.held?.map(BigInt), slot0: row.slot0 && BigInt(row.slot0), liquidity: row.liquidity && BigInt(row.liquidity) };
      const usd = knownWorth(pool, coins) / (kind === 'v4' ? 2 : 1);
      const known = pool.tokens.filter((t: string) => trustedToken(chainId, t)).length;
      if (known === 2) { if (usd >= 1000) both++; continue; }
      steps.forEach((least, at) => { if (usd >= least) count[at]!++; });
    }
    line.push(`${kind}: bekannt ${both}, fremd ab ${steps.map((s, i) => `${s / 1000}k ${count[i]}`).join(', ')}`);
  }
  console.log(chainId.padStart(6), line.join(' | '));
}

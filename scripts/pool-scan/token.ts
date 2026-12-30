// The tokens of the counted pools (zaehlen.ts) no list of the app knows: name, symbol, decimals and how much money lies
// against them. What is missing in the app can be read off it. A name proves nothing: see notes/pool-suche/README.md.
// Usage: POOLS=<folder of zaehlen.ts> NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-scan/token.ts <chainId> [least dollars]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { AbiCoder, Interface, ZeroAddress, toUtf8String } from 'ethers';
import { everyToken } from '../../src/pool-factories.ts';
import { knownWeth } from '../../src/prices.ts';
import { providerOf } from '../finder-list.ts';

const [chainId, leastText = '500'] = process.argv.slice(2) as [string, string?];
const LEAST = Number(leastText);
const S = process.env.POOLS ?? 'dist/pool-scan';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
/** Of a V4 pool only the depth at the price is known: so much within a percent of it, for each dollar asked. */
const V4_SHARE = 0.05;
const started = Date.now();
const say = (...text: unknown[]) => console.log(`${chainId} ${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`, ...text);
type Row = { dex: string; id: string; tokens: [string, string]; key: number; held?: [string, string]; slot0?: string; liquidity?: string; hook?: string };
type File = { usd: [string, number][]; decimals: [string, number][]; rows: Row[] };
const known = new Set(everyToken(chainId));
known.add(ZeroAddress);
interface Seen { token: string; usd: number; pools: number; with: Map<string, number>; best: { id: string; dex: string; usd: number } }
const seen = new Map<string, Seen>();
let [pools, both] = [0, 0];
for (const kind of ['v3', 'v4']) {
  const file = `${S}/${kind}-${chainId}.json`;
  if (!existsSync(file)) continue;
  const data = JSON.parse(readFileSync(file, 'utf8')) as File;
  const usd = new Map(data.usd.map(([token, price]) => [token.toLowerCase(), price]));
  const decimals = new Map(data.decimals.map(([token, count]) => [token.toLowerCase(), count]));
  const wrapped = knownWeth(chainId)?.toLowerCase();
  if (wrapped) { usd.set(ZeroAddress, usd.get(wrapped) ?? 0); decimals.set(ZeroAddress, 18); }
  for (const row of data.rows) {
    let money = 0;
    row.tokens.forEach((token, i) => {
      const [price, dec] = [usd.get(token.toLowerCase()), decimals.get(token.toLowerCase())];
      if (!price || dec === undefined) return;
      if (row.held) money += (Number(row.held[i]) / 10 ** dec) * price;
      else {
        const root = Number(BigInt(row.slot0!) & ((1n << 160n) - 1n)) / 2 ** 96;
        const liquidity = Number(row.liquidity);
        if (root > 0) money = Math.max(money, ((i === 0 ? liquidity / root : liquidity * root) * 0.005 / 10 ** dec) * price);
      }
    });
    if (money < (row.held ? LEAST : LEAST * V4_SHARE)) continue;
    pools++;
    const strange = row.tokens.map((token) => token.toLowerCase()).filter((token) => !known.has(token));
    if (!strange.length) both++;
    for (const token of strange) {
      const other = row.tokens.find((each) => each.toLowerCase() !== token)!.toLowerCase();
      const entry = seen.get(token) ?? { token, usd: 0, pools: 0, with: new Map<string, number>(), best: { id: row.id, dex: row.dex, usd: 0 } };
      entry.usd += money;
      entry.pools++;
      entry.with.set(other, (entry.with.get(other) ?? 0) + money);
      if (money > entry.best.usd) entry.best = { id: row.id, dex: row.dex, usd: Math.round(money) };
      seen.set(token, entry);
    }
  }
}
say(`${pools} Pools ab ${LEAST} $, ${both} nur aus bekannten Token, ${seen.size} unbekannte Token`);
const provider = providerOf(chainId);
const multicall = new Interface(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])']);
const coder = AbiCoder.defaultAbiCoder();
const text = (hex: string): string => {
  try { return String(coder.decode(['string'], hex)[0]); } catch {}
  try { return hex.length === 66 ? toUtf8String(hex.replace(/(00)+$/, '')) : ''; } catch { return ''; }
};
const named: { token: string; symbol: string; name: string; decimals: number; supply: string; usd: number; pools: number; with: [string, number][]; best: Seen['best'] }[] = [];
const list = [...seen.values()].sort((a, b) => b.usd - a.usd);
let silent = 0;
async function look(part: Seen[], tries = 0): Promise<void> {
  const calls = part.flatMap(({ token }) => ['0x95d89b41', '0x06fdde03', '0x313ce567', '0x18160ddd'].map((data) => [token, true, data]));
  try {
    const raw = (await provider.send('eth_call', [{ to: MULTICALL3, data: multicall.encodeFunctionData('aggregate3', [calls]), from: '0x1111222233334444555566667777888899990000' }, 'latest'])) as string;
    const [answers] = multicall.decodeFunctionResult('aggregate3', raw) as unknown as [{ success: boolean; returnData: string }[]];
    part.forEach((entry, i) => {
      const [symbol, name, decimals, supply] = answers.slice(i * 4, i * 4 + 4) as { success: boolean; returnData: string }[];
      const count = (answer?: { success: boolean; returnData: string }) => (answer?.success && answer.returnData.length >= 66 ? BigInt(answer.returnData.slice(0, 66)) : undefined);
      named.push({
        token: entry.token, symbol: text(symbol!.returnData).slice(0, 40), name: text(name!.returnData).slice(0, 90), decimals: Number(count(decimals) ?? -1n), supply: String(count(supply) ?? ''),
        usd: Math.round(entry.usd), pools: entry.pools, with: [...entry.with].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([token, money]) => [token, Math.round(money)]), best: entry.best,
      });
    });
  } catch (error) {
    const message = (error as Error).message;
    if (/rate|too many|limit/i.test(message) && tries < 8) { await new Promise((done) => setTimeout(done, 1_500 * (tries + 1))); return look(part, tries + 1); }
    if (part.length > 1) { const middle = part.length >> 1; await look(part.slice(0, middle), tries); await look(part.slice(middle), tries); return; }
    if (tries < 3) { await new Promise((done) => setTimeout(done, 1_000)); return look(part, tries + 1); }
    silent++;
  }
}
const parts = Array.from({ length: Math.ceil(list.length / 120) }, (_, i) => list.slice(i * 120, i * 120 + 120));
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < parts.length) await look(parts[next++]!); }));
named.sort((a, b) => b.usd - a.usd);
writeFileSync(`${S}/token-${chainId}.json`, JSON.stringify(named));
say(`${named.length} Namen gelesen, ${silent} ohne Antwort; die größten: ${named.slice(0, 25).map((each) => `${each.symbol} ${Math.round(each.usd / 1000)}k`).join(', ')}`);
process.exit(0);

// Counts all pools with money of one chain from the DEXes' own lists (state override, nothing is sent): no index and no
// price service says which pools there are. Results and what they mean: notes/pool-suche/README.md.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/pool-scan/zaehlen.ts <chainId> <out.json> [v3|v4]
// Base and Robinhood give files of 50 to 160 MB: node --max-old-space-size=4500 --import tsx …
import { readFileSync, writeFileSync } from 'node:fs';
import { AbiCoder, Contract, id as hashOf, keccak256, toBeHex } from 'ethers';
import { DEX_IDS, type DexId, dexContracts } from '../../src/dexes.ts';
import { dexAdapter, factoryOf, isV3Style } from '../../src/dex-adapter.ts';
import { everyToken } from '../../src/pool-factories.ts';
import { fundAddresses } from '../../src/fund-tokens.ts';
import { listedToken } from '../../src/token-list.ts';
import { knownWeth } from '../../src/prices.ts';
import { providerOf, usdOf } from '../finder-list.ts';
const codes = JSON.parse(readFileSync('scripts/pool-scan/codes.json', 'utf8')) as Record<string, string>;
const [chainId, out, only] = process.argv.slice(2) as [string, string, string | undefined];
const started = Date.now();
const say = (...t: unknown[]) => console.log(`${chainId} ${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s`, ...t);
const provider = providerOf(chainId);
const word = (v: bigint | number | string) => BigInt(v).toString(16).padStart(64, '0');
async function each<T>(list: readonly T[], atOnce: number, run: (entry: T, at: number) => Promise<void>) { let next = 0; await Promise.all(Array.from({ length: atOnce }, async () => { while (next < list.length) { const at = next++; await run(list[at]!, at); } })); }
// 1. the known tokens and how much of each is 500 dollars
const LEAST_USD = 500;
const tokens = everyToken(chainId);
const funds = fundAddresses();
const least = new Map<string, bigint>();
const usd = new Map<string, number>();
const decimalsOf = new Map<string, number>();
await each(tokens, 40, async (token) => {
  const listed = listedToken(chainId, token);
  let decimals = listed && listed.decimals >= 0 ? listed.decimals : undefined;
  decimals ??= Number(await new Contract(token, ['function decimals() view returns (uint8)'], provider).decimals!().catch(() => 18));
  decimalsOf.set(token, decimals);
  const price = await usdOf(chainId, token).catch(() => undefined);
  if (price) usd.set(token, price);
  const amount = price ? (LEAST_USD / price) * 10 ** decimals : 1;
  least.set(token, BigInt(Math.max(1, Math.floor(Math.min(amount, 7e28)))));
});
const wrapped = knownWeth(chainId)?.toLowerCase();
say(`${tokens.length} bekannte Token, ${usd.size} mit Kurs`);
const table = (native: boolean) => {
  const list = [...least].map(([token, amount]) => (BigInt(token) << 96n) | amount);
  if (native && wrapped && least.has(wrapped)) list.push(least.get(wrapped)!);
  let size = 256; while (size < list.length * 2 + 2) size *= 2;
  return word(size) + word(list.length) + list.map(word).join('');
};
// 2. the calls
const url = (provider as any);
let calls = 0;
async function scan(target: string, code: string, head: string, tail: string, from: number, to: number, chunk: number, atOnce: number, take: (words: string[]) => void): Promise<number> {
  let size = chunk;
  let failed = 0;
  const read = async (low: number, high: number, tries = 0): Promise<void> => {
    calls++;
    try {
      const data = `0x${head}${word(low)}${word(high)}${tail}`;
      const result = (await url.send('eth_call', [{ to: target, data }, 'latest', { [target]: { code } }])) as string;
      const words = result.slice(2).match(/.{64}/g) ?? [];
      for (let i = 0; i + 5 <= words.length; i += 5) take(words.slice(i, i + 5));
    } catch (error) {
      const text = (error as Error).message;
      const crowded = /rate|too many requests|request limit/i.test(text);
      if (!crowded && /missing revert data|out of gas|gas|timeout|timed out|aborted|exceed|limit/i.test(text) && high - low > 20) {
        size = Math.min(size, Math.ceil((high - low) / 2));
        const middle = Math.floor((low + high) / 2);
        await read(low, middle); await read(middle, high);
        return;
      }
      if (tries < 12) { await new Promise((r) => setTimeout(r, Math.min(20_000, 1500 * (tries + 1)))); return read(low, high, tries + 1); }
      failed += high - low;
      if (failed === high - low) say(`  ohne Antwort: ${text.slice(0, 140)}`);
    }
  };
  let next = from;
  await Promise.all(Array.from({ length: atOnce }, async () => {
    while (next < to) { const low = next; next = Math.min(to, low + size); await read(low, next); }
  }));
  if (size < chunk) say(`  (Stuecke bis ${size} verkleinert)`);
  return failed;
}
const coder = AbiCoder.defaultAbiCoder();
const slotAt = (key: bigint, slot: number) => keccak256(coder.encode(['uint256', 'uint256'], [key, slot]));
interface Row { dex: DexId; id: string; tokens: [string, string]; key: number; spacing?: number; hook?: string; held?: [string, string]; slot0?: string; liquidity?: string }
const rows: Row[] = [];
const addr = (w: string) => `0x${w.slice(24)}`;
const summary: Record<string, unknown> = {};
for (const dex of DEX_IDS) {
  const contracts = dexContracts(dex, chainId);
  if (!contracts || !isV3Style(dex) || only === 'v4') continue;
  const npm = contracts.positionManager;
  const adapter = dexAdapter(dex);
  try {
    const factory = await factoryOf(adapter, npm, provider);
    let found: { slot: number; next: number; three: boolean } | undefined;
    for (let slot = 10; slot <= 20 && !found; slot++) {
      const counter = BigInt(await provider.getStorage(npm, slot + 2));
      const next = Number(counter >> 176n);
      if (!(next > 0 && next < 1e9 && (counter & ((1n << 176n) - 1n)) > 0n)) continue;
      const at = BigInt(slotAt(1n, slot));
      const [a, b, c] = await Promise.all([0n, 1n, 2n].map((o) => provider.getStorage(npm, toBeHex(at + o, 32))));
      if (BigInt(b!) > 1n << 100n) found = { slot, next, three: BigInt(c!) > 1n << 100n && BigInt(b!) >> 160n === 0n && (BigInt(a!) === 0n || BigInt(a!) > 1n << 100n) };
    }
    if (!found) { say(`${dex}: keine Liste gefunden`); continue; }
    if (found.three) { summary[dex] = { pools: found.next - 1, art: 'Integral mit Deployer' }; say(`${dex}: ${found.next - 1} Pools, eigene Bauart (Deployer)`); continue; }
    const selector = adapter.factoryAbi.some((line) => /poolByPair/.test(line)) ? hashOf('poolByPair(address,address)') : adapter.factoryAbi.some((line) => /getPool\(address[^)]*int24/.test(line.replace(/ \w+(?=[,)])/g, '')) ) && !adapter.factoryAbi.some((line) => /getPool\(address[^)]*uint24/.test(line.replace(/ \w+(?=[,)])/g, ''))) ? hashOf('getPool(address,address,int24)') : hashOf('getPool(address,address,uint24)');
    const before = rows.length;
    const t = Date.now();
    const failed = await scan(npm, codes.PoolScan!, word(found.slot), word(factory) + selector.slice(2, 10).padEnd(64, '0') + table(false), 1, found.next, 3000, 4, (w) => {
      rows.push({ dex, id: addr(w[2]!), tokens: [addr(w[0]!), addr(w[1]!)], key: parseInt(w[0]!.slice(18, 24), 16), held: [BigInt(`0x${w[3]}`).toString(), BigInt(`0x${w[4]}`).toString()] });
    });
    summary[dex] = { pools: found.next - 1, mitGeld: rows.length - before, ohneAntwort: failed };
    say(`${dex}: ${found.next - 1} Pools, ${rows.length - before} mit Geld${failed ? `, ${failed} ohne Antwort` : ''} (${Math.round((Date.now() - t) / 1000)} s)`);
  } catch (error) { say(`${dex}: ${(error as Error).message.slice(0, 160)}`); }
}
const v4 = dexContracts('uniswap-v4', chainId);
if (v4 && only !== 'v3') {
  const npm = new Contract(v4.positionManager, ['function nextTokenId() view returns (uint256)', 'function poolManager() view returns (address)'], provider);
  const [next, manager] = await Promise.all([npm.nextTokenId!().then(Number), npm.poolManager!()]);
  const seen = new Map<string, Row>();
  const t = Date.now();
  const failed = await scan(v4.positionManager, codes.PoolScanV4!, word(9), word(10) + word(manager) + table(true), 1, next, 8000, 3, (w) => {
    const [a, b, hook] = [addr(w[0]!), addr(w[1]!), addr(w[2]!)];
    const fee = parseInt(w[1]!.slice(18, 24), 16);
    const raw = parseInt(w[1]!.slice(12, 18), 16);
    const spacing = raw >= 0x800000 ? raw - 0x1000000 : raw;
    const id = keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [a, b, fee, spacing, hook]));
    seen.set(id, { dex: 'uniswap-v4', id, tokens: [a, b], key: fee, spacing, hook, slot0: `0x${w[3]}`, liquidity: BigInt(`0x${w[4]}`).toString() });
  });
  for (const row of seen.values()) rows.push(row);
  summary['uniswap-v4'] = { positionen: next - 1, mitGeld: seen.size, ohneAntwort: failed };
  say(`uniswap-v4: ${next - 1} Positionen, ${seen.size} Pools mit Geld${failed ? `, ${failed} ohne Antwort` : ''} (${Math.round((Date.now() - t) / 1000)} s)`);
}
writeFileSync(out, JSON.stringify({ chainId, at: Date.now(), summary, usd: [...usd], decimals: [...decimalsOf], rows }));
say(`fertig: ${rows.length} Pools, ${calls} Abfragen`);
process.exit(0);

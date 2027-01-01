// V4 pools that the position manager's list lacks: can the app manage them, and what hook do they have?
// Usage: … v4-fremd.ts <chainId> <output of v4-ausserhalb.ts>
import { readFileSync } from 'node:fs';
import { PoolVerifier, guessV4Key } from '../../src/pool-verify.ts';
import { providerOf } from '../../scripts/finder-list.ts';
import { keyFromPast, pastNodesOf } from '../../scripts/pool-keys.ts';
import { screenedPool } from '../../src/pool-numbers.ts';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const [chainId, file] = [process.argv[2]!, process.argv[3]!];
const nodes = new Map<string, any>();
const node = (id: string) => nodes.get(id) ?? nodes.set(id, providerOf(id)).get(id)!;
const state = JSON.parse(readFileSync(`${S}/verzeichnis/neu1/zustand.json`, 'utf8'));
const hooks = new Set<string>();
for (const { pool } of Object.values(state.checked) as any[]) if (pool?.hook && pool.chainId === chainId) hooks.add(pool.hook.hook);
let past: any;
const verifier: PoolVerifier = new PoolVerifier(node, async (id, poolId, tokens) => {
  const guessed = tokens ? guessV4Key(poolId, tokens, [...hooks]) : undefined;
  if (guessed) return guessed;
  const manager = (await verifier.v4On(id)!.npm.poolManager!()) as string;
  past ??= pastNodesOf(id, manager);
  return keyFromPast({ poolId, manager, nodes: await past, since: created.get(poolId) });
});
const created = new Map<string, number>();
const ids = [...readFileSync(file, 'utf8').matchAll(/^(0x[0-9a-f]{64}) (\S+)/gm)].map((m) => [m[1]!, m[2]!] as const).slice(0, 25);
await Promise.all(ids.map(async ([id, name]) => {
  const raw = await fetch(`https://api.dexscreener.com/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${id}`).then((r) => r.json()).catch(() => undefined);
  const pool = screenedPool(chainId, raw?.pairs?.[0]);
  if (!pool) return console.log(id, name, 'DexScreener kennt ihn nicht');
  if (pool.numbers.createdAt) created.set(id, pool.numbers.createdAt / 1000);
  try {
    const verdict = await verifier.verify(chainId, id, pool.tokens);
    console.log(id.slice(0, 12), name, Math.round(pool.numbers.tvlUsd), 'vol', Math.round(pool.numbers.volumeUsd1d), verdict.pool ? `GEHT fee ${verdict.pool.fee} hook ${JSON.stringify(verdict.pool.hook ?? null)}` : `${verdict.refused} ${verdict.detail ?? ''}`);
  } catch (error) { console.log(id.slice(0, 12), name, 'Fehler', (error as Error).message.slice(0, 120)); }
}));
process.exit(0);

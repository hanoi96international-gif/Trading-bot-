// V4 pools the old directory has and the scan does not: liquidity at the price, what the position manager's list says, what the ticks hold
import { readFileSync } from 'node:fs';
import { Contract } from 'ethers';
import { readDirectory } from '../../src/pool-directory.ts';
import { trustedToken } from '../../src/fund-tokens.ts';
import { PoolVerifier } from '../../src/pool-verify.ts';
import { providerOf } from '../../scripts/finder-list.ts';
import { depthsV4 } from '../../scripts/pool-scan/lesen.ts';
const S = process.env.S!;
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/pools.json`, 'utf8')));
const zustand = JSON.parse(readFileSync(`${S}/verzeichnis/zustand.json`, 'utf8'));
const verifier = new PoolVerifier(providerOf, async () => undefined);
await Promise.all(process.argv.slice(2).map(async (id) => {
  const d = JSON.parse(readFileSync(`${S}/ketten2/${id}.json`, 'utf8'));
  const usd = new Map<string, number>(d.usd.map(([t, p]: any) => [t.toLowerCase(), p])), dec = new Map<string, number>(d.decimals.map(([t, p]: any) => [t.toLowerCase(), p]));
  const seen = new Set(d.rows.map((r: any) => r.id));
  const v4 = verifier.v4On(id)!;
  const manager = await v4.npm.poolManager!() as string;
  const npm = new Contract(await v4.npm.getAddress(), ['function poolKeys(bytes25) view returns (address,address,uint24,int24,address)'], providerOf(id));
  const list = dir.pools.filter((p) => p.chainId === id && p.dex === 'uniswap-v4' && !seen.has(p.address) && p.tokens.every((t) => trustedToken(id, t))).slice(0, Number(process.env.WIE ?? 25));
  for (const p of list) {
    try {
      const [l, slot, key] = await Promise.all([v4.stateView.getLiquidity!(p.address), v4.stateView.getSlot0!(p.address), npm.poolKeys!(p.address.slice(0, 52))]);
      const spacing = Number(key[3]) || zustand.checked[`${id}:${p.address}`]?.pool?.tickSpacing || p.tickSpacing;
      const held = spacing ? (await depthsV4(providerOf(id), manager, [{ address: p.address, spacing, sides: [true, true] }])).get(p.address) : undefined;
      const sorted = [...p.tokens].map((t) => t.toLowerCase()).sort();
      const money = held ? sorted.map((t, i) => { const n = Number(held[i]) / 10 ** (dec.get(t) ?? 18); return `${n.toPrecision(4)}${usd.get(t) ? `=${Math.round(n * usd.get(t)!)}$` : ''}`; }).join(' + ') : '?';
      console.log(id, p.symbols.join('/').padEnd(16), `${Math.round(p.tvlUsd)}$`.padStart(9), 'Liquidität', String(l), 'Tick', String(slot[1]), 'im Verzeichnis des Managers', Number(key[3]) ? 'ja' : 'NEIN', 'Hook', String(key[4]).slice(0, 8), '| Inhalt nach Ticks', money, p.address.slice(0, 12));
      await new Promise((r) => setTimeout(r, id === '4663' ? 1500 : 0));
    } catch (e) { console.log(id, p.symbols.join('/'), (e as Error).message.slice(0, 100)); }
  }
}));
process.exit(0);

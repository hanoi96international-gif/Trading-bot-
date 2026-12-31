// What DexScreener calls the coin of a chain in V4 pools (address zero). S: a folder with the counts of
// scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and CoinGecko's
// coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
const S = process.env.S!;
const dir = JSON.parse(readFileSync(`${S}/verzeichnis/neu1/pools.json`, 'utf8'));
await Promise.all(Object.entries(dir.chains as Record<string, any>).map(async ([chain, { t, p }]) => {
  if (chain === 'solana' || !DEXSCREENER_CHAINS[chain]) return;
  const v4 = p.filter((r: any) => r[0] === 'uniswap-v4' && [t[r[2]][0], t[r[3]][0]].some((x: string) => /^0x0{40}$/.test(x))).slice(0, 30);
  if (!v4.length) return console.log(chain, 'keine');
  const a = await (await fetch(`https://api.dexscreener.com/latest/dex/pairs/${DEXSCREENER_CHAINS[chain]}/${v4.map((r: any) => r[1]).join(',')}`)).json() as any;
  const c = new Map<string, number>();
  for (const q of a.pairs ?? []) for (const side of [q.baseToken, q.quoteToken]) if (/^(W?(ETH|BNB|POL|MATIC|AVAX|MNT|OKB|HYPE))$/i.test(side.symbol)) { const k = `${side.symbol} ${side.address}`; c.set(k, (c.get(k) ?? 0) + 1); }
  console.log(chain, v4.length, 'gefragt', (a.pairs ?? []).length, 'Antworten', [...c].map(([k, n]) => `${k} ×${n}`).join(' | '));
}));

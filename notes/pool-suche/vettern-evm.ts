// Tokens in a pool directory that are called like a fund, a stock or a large coin of the app and are not it. S: a
// folder with the counts of scripts/pool-scan ($S/ketten2/<chain>.json), runs of the directory program
// ($S/verzeichnis/<run>/) and CoinGecko's coin list with platforms ($S/arten/cg-liste.json).
import { readFileSync, existsSync } from 'node:fs';
import { fundAddresses, trustedToken, famousName } from '../../src/fund-tokens.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { SOLANA_STOCKS } from '../../src/solana-list-data.ts';
import { learnTokens } from '../../src/learned-tokens.ts';
import { readDirectory } from '../../src/pool-directory.ts';
const S = process.env.S!;
for (const folder of ['alt2', 'neu1']) {
  const file = `${S}/verzeichnis/${folder}/pools.json`;
  if (!existsSync(file)) continue;
  const dir = readDirectory(JSON.parse(readFileSync(file, 'utf8')));
  learnTokens(dir.tokens);
  const plain = (s: string) => s.trim().replaceAll('₮', 'T').toUpperCase();
  const names = new Set<string>([...fundAddresses().values()].map((t) => plain(t.symbol)).concat(RWA_TOKENS.map((t) => plain(t.symbol)), SOLANA_STOCKS.map((r) => plain(String(r[1])))));
  let unknown = 0;
  const hits: any[] = [];
  for (const p of dir.pools) p.tokens.forEach((t, i) => {
    if (trustedToken(p.chainId, t)) return;
    unknown++;
    const s = p.symbols[i]!;
    if (names.has(plain(s)) || famousName(s)) hits.push([p.chainId, s, t, p.symbols.join('/'), Math.round(p.tvlUsd), Math.round(p.volumeUsd1d), famousName(s) ? 'berühmt' : '']);
  });
  console.log(folder, dir.pools.length, 'Pools', unknown, 'mit unbekanntem Token', hits.length, 'davon mit einem Namen wie ein Fonds oder großer Coin');
  for (const h of hits.sort((a, b) => b[4] - a[4]).slice(0, 80)) console.log(h.join(' | '));
}
process.exit(0);

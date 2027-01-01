// The same for the Solana pools of a directory. S: a folder with the counts of scripts/pool-scan
// ($S/ketten2/<chain>.json), runs of the directory program ($S/verzeichnis/<run>/) and CoinGecko's coin list with
// platforms ($S/arten/cg-liste.json).
import { readFileSync } from 'node:fs';
import { fundAddresses } from '../../src/fund-tokens.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { SOLANA_STOCKS } from '../../src/solana-list-data.ts';
import { learnTokens } from '../../src/learned-tokens.ts';
import { readDirectory } from '../../src/pool-directory.ts';
const S = process.env.S!;
const dir = readDirectory(JSON.parse(readFileSync(`${S}/verzeichnis/alt2/pools.json`, 'utf8')));
learnTokens(dir.tokens);
const names = new Set<string>();
const plain = (s: string) => s.trim().replaceAll('₮', 'T').toUpperCase();
for (const t of fundAddresses().values()) names.add(plain((t as any).symbol ?? ''));
console.log('Beispiel', [...fundAddresses().values()][0]);
for (const t of RWA_TOKENS) names.add(plain(t.symbol));
for (const row of SOLANA_STOCKS) names.add(plain(String(row[1])));
console.log(names.size, [...names].filter((n) => n.length <= 3).join(' '));
console.log([...names].sort().join(' ').slice(0, 6000));
process.exit(0);

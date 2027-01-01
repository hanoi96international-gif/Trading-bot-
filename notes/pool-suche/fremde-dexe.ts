// Which DEXes the app does not have, by the pools it had to leave out: not by a name (that way Agni on Mantle was missed
// until 31.12.2026: "v3" is not in it), but by the factory each pool names on its chain, and by what the pool answers.
// Of the kind the app can manage are those with slot0() or globalState() and a tick spacing. S: a folder with a run of the
// directory program with DETAILS=1. About a minute.
// Usage: S=<folder> NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/fremde-dexe.ts <run> [least $ of a DEX, 50000]
// LISTE=<file> writes every pool with its factory and kind there too.
import { readFileSync, writeFileSync } from 'node:fs';
import { AbiCoder } from 'ethers';
import { CHAINS } from '../../src/chains.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../../src/multicall.ts';
import { providerOf } from '../../scripts/finder-list.ts';

const [run = 'neu', least = '50000'] = process.argv.slice(2);
type Row = { key: string; tokens: string[]; tvl: number; known: number; vol: number; why?: string };
const rows = (JSON.parse(readFileSync(`${process.env.S}/verzeichnis/${run}/herkunft.json`, 'utf8')) as Row[]).filter(({ why, key }) => (why === 'anderer DEX' || why === 'andere Bauart') && key.split(':')[1]!.length === 42);
const ASK = { factory: '0xc45a0155', slot0: '0x3850c7bd', globalState: '0xe76c01e4', tickSpacing: '0xd0c93a7c', fee: '0xddca3f43', getReserves: '0x0902f1ac', activeId: '0xdbe65edc' } as const;
const names = Object.keys(ASK) as (keyof typeof ASK)[];
const groups = new Map<string, { chainId: string; factory: string; kind: string; pools: number; tvl: number; known: number; vol: number; best: Row }>();
let [asked, silent] = [0, 0];
const all: (Row & { factory: string; kind: string })[] = [];
await Promise.all(
  CHAINS.map(async ({ id: chainId }) => {
    const mine = rows.filter(({ key }) => key.startsWith(`${chainId}:`));
    for (let at = 0; at < mine.length; at += 40) {
      const part = mine.slice(at, at + 40);
      const calls = part.flatMap(({ key }) => names.map((name) => ({ to: key.split(':')[1]!, data: ASK[name] })));
      let answers: ReturnType<typeof decodeAggregate3>;
      for (const wait of [0, 2_000, 8_000]) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        answers = await providerOf(chainId).call({ to: MULTICALL3, data: aggregate3Data(calls) }).then((data) => decodeAggregate3(data, calls.length), () => undefined);
        if (answers) break;
      }
      asked += part.length;
      if (!answers) {
        silent += part.length;
        continue;
      }
      part.forEach((row, index) => {
        const said = (name: keyof typeof ASK) => { const { success, returnData } = answers![index * names.length + names.indexOf(name)]!; return success && returnData.length >= 66 ? returnData : undefined; };
        const factory = said('factory') ? String(AbiCoder.defaultAbiCoder().decode(['address'], said('factory')!)[0]).toLowerCase() : 'keine';
        const range = (said('slot0') ? 'slot0' : said('globalState') ? 'globalState' : '') && said('tickSpacing') ? 'V3-Art' : '';
        const kind = said('getReserves') ? 'V2' : range ? `${range} (${said('slot0') ? `slot0 ${(said('slot0')!.length - 2) / 64}` : `globalState ${(said('globalState')!.length - 2) / 64}`}${said('fee') ? ', fee' : ''})` : said('activeId') ? 'Bins' : 'sonst';
        all.push({ ...row, factory, kind });
        const key = `${chainId}:${factory}:${kind}`;
        const group = groups.get(key) ?? groups.set(key, { chainId, factory, kind, pools: 0, tvl: 0, known: 0, vol: 0, best: row }).get(key)!;
        group.pools++;
        group.tvl += row.tvl;
        group.known += row.known;
        group.vol += row.vol;
        if (row.known > group.best.known) group.best = row;
      });
    }
  }),
);
if (process.env.LISTE) writeFileSync(process.env.LISTE, JSON.stringify(all.sort((a, b) => b.known - a.known)));
console.log(`${asked} Pools nachgesehen, ${silent} ohne Antwort`);
for (const { chainId, factory, kind, pools, tvl, known, vol, best } of [...groups.values()].sort((a, b) => Number(b.kind.startsWith('V3')) - Number(a.kind.startsWith('V3')) || b.known - a.known)) {
  if (known < Number(least)) continue;
  console.log(chainId.padEnd(6), factory.padEnd(43), kind.padEnd(28), String(pools).padStart(4), 'Pools', String(Math.round(known)).padStart(11), '$ bekannt', String(Math.round(tvl)).padStart(11), '$', String(Math.round(vol)).padStart(11), '$/Tag  größter', best.key.split(':')[1], best.known);
}
process.exit(0);

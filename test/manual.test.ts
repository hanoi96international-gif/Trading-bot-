// What the manual says against what the app does: the table of the chains and their DEXes was a year behind once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHAINS } from '../src/chains.ts';
import { type DexId, DEXES, DEX_IDS, dexContracts } from '../src/dexes.ts';

const manual = readFileSync(new URL('../anleitung/dexe.md', import.meta.url), 'utf8');
/** The rows of the table "Was der Bot wo verwalten kann", by the chain's name. */
const rows = new Map(
  manual
    .split('\n')
    .filter((line) => /^\| [A-Z].* \| .* \|$/.test(line) && !line.startsWith('| Chain '))
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .map(([, chain, dexes]) => [chain!.replace(/ \(.*$/, ''), dexes!] as const),
);
/** How the manual writes a DEX, where that is not its name in the app. */
const written: Partial<Record<DexId, RegExp>> = {
  'uniswap-v3': /Uniswap V3/,
  'uniswap-v4': /Uniswap V3 und V4|Uniswap V3 \([^)]*\) und V4/,
  up: /up\. /,
  'blackhole-clmm': /Blackhole CLMM/,
  'thena-integral': /Thena Integral/,
};
const named = (dex: DexId, cell: string) => (written[dex] ?? new RegExp(`\\b${DEXES[dex].name.replace(/[()]/g, '\\$&')}(?![a-z])`)).test(cell);

test('Anleitung: Die Tabelle der Chains nennt je Chain genau die DEXe der App', () => {
  assert.deepEqual([...rows.keys()].sort(), CHAINS.map(({ name }) => name).sort(), 'jede Chain eine Zeile');
  for (const { id, name } of CHAINS) {
    const cell = rows.get(name)!;
    assert.deepEqual(DEX_IDS.filter((dex) => named(dex, cell)), DEX_IDS.filter((dex) => dexContracts(dex, id)), name);
  }
});

test('Anleitung: Der Rechner-Bot nennt jede Kennung, die er unter DEX versteht', () => {
  const line = readFileSync(new URL('../anleitung/rechner-bot.md', import.meta.url), 'utf8').split('\n').find((row) => row.startsWith('| `DEX` |'))!;
  assert.deepEqual(DEX_IDS.filter((dex) => !line.includes(`\`${dex}\``)), []);
});

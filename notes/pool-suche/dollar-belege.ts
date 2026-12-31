// Which coins the app counts as a dollar, and what proves it: DefiLlama's list of pegged coins (by address) and the real
// money in the pools behind their price. A coin only CoinGecko's category "stablecoins" calls one has neither.
//   git clone --depth 1 https://github.com/DefiLlama/peggedassets-server <folder>
//   npx tsx notes/pool-suche/dollar-belege.ts <folder>            (about 60 s, only DexScreener is asked)
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { CHAINS } from '../../src/chains.ts';
import { currencyAt } from '../../src/currencies.ts';
import { isDollarAt } from '../../src/fund-tokens.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { poolSide } from '../../src/screener.ts';
import { listedTokens } from '../../src/token-list.ts';

/** DexScreener allows 300 calls a minute. */
const PAUSE_MS = 230;
/** Less real money than this behind a price proves nothing, and further from 1 $ than this a coin is no dollar. */
const [ENOUGH_USD, NEAR] = [25_000, 0.03];

// DefiLlama's list is a program: its literals are read, nothing of it runs
const value = (node: ts.Node): any => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(value);
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map((property) => [(property.name as ts.Identifier).text ?? property.name.getText(), value(property.initializer)]));
  return ts.isAsExpression(node) || ts.isParenthesizedExpression(node) ? value(node.expression) : undefined;
};
let coins: any[] | undefined;
const visit = (node: ts.Node): void => {
  if (!coins && ts.isArrayLiteralExpression(node) && node.elements.length > 100) coins = value(node);
  else ts.forEachChild(node, visit);
};
visit(ts.createSourceFile('list.ts', readFileSync(`${process.argv[2]}/src/peggedData/peggedData.ts`, 'utf8'), ts.ScriptTarget.Latest, true));
if (!coins) throw new Error('keine Liste gefunden');
const llama = new Map<string, any>();
for (const coin of coins) for (const address of JSON.stringify(coin ?? null).match(/0x[0-9a-fA-F]{40}/g) ?? []) llama.set(address.toLowerCase(), coin);

const dollars = CHAINS.flatMap(({ id, name }) =>
  listedTokens(id)
    .filter(({ address, symbol, kind }) => kind === 'stable' && !currencyAt(id, address) && isDollarAt(id, address, symbol))
    .map((token) => ({ id, chain: name, address: token.address.toLowerCase(), symbol: token.symbol, name: token.name })),
);
let [next, asked, silent] = [0, 0, 0];
const poolsOf = async (chain: string, address: string): Promise<any[]> => {
  for (let tries = 0; tries < 4; tries++) {
    const at = Math.max(next, Date.now());
    next = at + PAUSE_MS;
    await new Promise((resolve) => setTimeout(resolve, at - Date.now()));
    const answer = await fetch(`${DEXSCREENER_API}/token-pairs/v1/${chain}/${address}`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    if (answer?.ok) return (asked++, answer.json());
    next = Math.max(next, Date.now() + 5_000);
  }
  silent++;
  return [];
};
const rows = await Promise.all(
  dollars.map(async (token) => {
    const chain = DEXSCREENER_CHAINS[token.id];
    const sides = (chain ? await poolsOf(chain, token.address) : []).map((pool) => poolSide(pool, token.id, token.address)).filter((side) => side?.counts);
    sides.sort((a, b) => b!.provenUsd - a!.provenUsd);
    const known = llama.get(token.address);
    const gone = known && (known.delisted || known.deadFrom || known.deadUrl);
    return { ...token, blind: !chain, usd: Math.round(sides.reduce((sum, side) => sum + side!.provenUsd, 0)), price: sides[0]?.priceUsd as number | undefined, llama: gone ? 'aufgegeben' : known ? 'ja' : 'nein' };
  }),
);
console.log(`${dollars.length} Coins zählen in der App als Dollar; ${rows.filter((row) => row.llama === 'ja').length} stehen mit ihrer Adresse bei DefiLlama. ${asked} bei DexScreener gefragt, ${silent} ohne Antwort, ${rows.filter((row) => row.blind).length} auf Chains, die es nicht kennt.`);
const doubt = rows.filter((row) => (row.llama !== 'ja' && row.usd < ENOUGH_USD) || (row.price !== undefined && row.usd >= 100 && Math.abs(row.price - 1) > NEAR));
console.log(`Ohne Beleg (nicht bei DefiLlama und unter ${ENOUGH_USD} $ hinter dem Kurs) oder weiter als ${NEAR * 100} % von 1 $: ${doubt.length}`);
for (const row of doubt.sort((a, b) => a.usd - b.usd)) console.log(`  ${row.chain.padEnd(15)} ${row.symbol.padEnd(9)} „${row.name}“ ${row.address}  belegt ${row.blind ? '?' : row.usd} $  Kurs ${row.price ?? '-'}  DefiLlama: ${row.llama}`);
process.exit(0);

// Tokens from open lists that do not come from CoinGecko: DefiLlama's list of all coins pegged to a currency, the token
// list of the Superchain (Optimism), PancakeSwap's own lists and Ondo's. Each is kept in public by people who answer for
// it, with the coin's own page or its issuer behind every entry. And a token of the app's list at the same address on
// another chain: nobody but its maker can put it there. Written are
//  - src/currency-data.ts: which coin stands for which currency (all of them, so that a wallet knows its francs),
//  - rows added to src/token-list-data.ts for those with money in a pool. A row once there stays (scripts/token-liste.mjs
//    keeps it too).
// Each contract is read on its chain: it has to be there, to have issued something and to bear the name the list says.
// A name alone is no proof: on Base alone 40 contracts call themselves EURC. And a coin that is worth something else than
// its currency (Chainlink's rate on the chain) is none.
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/offene-listen.ts <folder with the lists> <folder with token-<chain>.json> [--schreiben]
//
// The lists are clones of github.com/defillama/peggedassets-server, …/ethereum-optimism/ethereum-optimism.github.io
// (its optimism.tokenlist.json), …/pancakeswap/token-list and …/ondoprotocol/ondo-global-markets-token-list; the second
// folder is what scripts/pool-scan/token.ts wrote. Without --schreiben it only says what it would write. About a minute.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Interface } from 'ethers';
import ts from 'typescript';
import { CHAINS } from '../src/chains.ts';
import { RATE_FEEDS, readRates } from '../src/exchange-rates.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';
import { isDollarToken } from '../src/pegs.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../src/pool-sources.ts';
import { poolSide } from '../src/screener.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';
import type { ListedKind, ListedTokenRow } from '../src/token-list.ts';
import { ethCall } from './rpc.mjs';
import { isFund, leverageOf, shortName } from './rwa-namen.mjs';
import { HAND_CURRENCIES, NOT_LISTED } from './waehrungen-hand.ts';

const [lists, scans, ...flags] = process.argv.slice(2) as [string, string, ...string[]];
const WRITE = flags.includes('--schreiben');
const SOLANA = 'solana';
/** DefiLlama's names of the chains of the app. */
const LLAMA_CHAINS: Record<string, string> = { ethereum: '1', optimism: '10', bsc: '56', unichain: '130', polygon: '137', xlayer: '196', hyperliquid: '999', robinhood: '4663', mantle: '5000', arc: '5042', base: '8453', arbitrum: '42161', avax: '43114', ink: '57073', solana: SOLANA };
/** A coin of a currency counts from this much in a pool on, another one from more: there are thousands of those. */
const LEAST_USD = { currency: 500, dollar: 5_000, fund: 1_000, other: 10_000 };
/** A coin this far from its currency lost it (a share of the rate; small pools stray by a few percent). */
const FAR = 0.08;
/** Currencies left out: coins of the ruble may not be traded in the EU (sanctions). */
const LEFT_OUT = new Set(['RUB']);

export interface Named {
  chainId: string;
  address: string;
  symbol: string;
  name: string;
  /** Code of the currency ("CHF"); undefined for a coin of its own price. */
  currency?: string;
  /** What the list of the app calls it where it says more than "a coin". */
  kind?: ListedKind;
  issuer?: string;
  list: string;
}

// ------------------------------------------------------------------ the lists

/** DefiLlama's list is a program: its literals are read, nothing of it runs. */
function llamaCoins(file: string): Record<string, any>[] {
  const value = (node: ts.Node): any => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(value);
    if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map((property) => [(property.name as ts.Identifier).text ?? property.name.getText(), value(property.initializer)]));
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return value(node.expression);
    return undefined;
  };
  let list: Record<string, any>[] | undefined;
  const visit = (node: ts.Node): void => {
    if (!list && ts.isArrayLiteralExpression(node) && node.elements.length > 100) list = value(node);
    else ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('list.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  if (!list) throw new Error(`${file}: keine Liste gefunden`);
  return list;
}

/** DefiLlama's word for a peg, where it is not the currency's code. */
const PEGS: Record<string, string | undefined> = { REAL: 'BRL', CNY: 'CNY', VAR: undefined, XAU: undefined };
const named: Named[] = [];
for (const coin of llamaCoins(`${lists}/defillama/peggedassets-server/src/peggedData/peggedData.ts`)) {
  const peg = String(coin?.pegType ?? '').replace(/^pegged/, '');
  const currency = peg in PEGS ? PEGS[peg] : peg;
  // (a coin its makers gave up, or whose page is gone, is none to put money into)
  if (!coin || !currency || LEFT_OUT.has(currency) || coin.delisted || coin.deadFrom || coin.deadUrl) continue;
  for (const [chain, ways] of Object.entries((coin.chainConfig?.chains ?? {}) as Record<string, Record<string, unknown>>)) {
    const chainId = LLAMA_CHAINS[chain];
    if (!chainId) continue;
    for (const [way, addresses] of Object.entries(ways)) {
      // (wallets that hold what is not given out yet, no contracts of a coin)
      if (!Array.isArray(addresses) || /unreleased|reserve/i.test(way)) continue;
      for (const address of addresses) if (typeof address === 'string') named.push({ chainId, address, symbol: coin.symbol, name: coin.name, currency, list: 'DefiLlama' });
    }
  }
}
for (const { currency, symbol, name, chains } of HAND_CURRENCIES) for (const [chainId, address] of Object.entries(chains)) named.push({ chainId, address, symbol, name, currency, list: 'von Hand' });
const tokenList = (file: string, list: string) => {
  if (!existsSync(file)) return console.warn(`fehlt: ${file}`);
  for (const token of JSON.parse(readFileSync(file, 'utf8')).tokens ?? []) named.push({ chainId: String(token.chainId), address: token.address, symbol: token.symbol, name: token.name, list });
};
tokenList(`${lists}/ethereum-optimism/ethereum-optimism.github.io/optimism.tokenlist.json`, 'Superchain');
for (const part of ['default', 'extended', 'eth-default', 'eth-mm', 'bnb-mm', 'arbitrum-default', 'base-default', 'arb-mm']) tokenList(`${lists}/pancakeswap/token-list/lists/pancakeswap-${part}.json`, 'PancakeSwap');
const ondo = `${lists}/ondoprotocol/ondo-global-markets-token-list/tokenlist.json`;
if (existsSync(ondo)) {
  for (const { chainId, address, symbol, name } of JSON.parse(readFileSync(ondo, 'utf8')).tokens as { chainId: number; address: string; symbol: string; name: string }[]) {
    named.push({ chainId: String(chainId), address, symbol, name: shortName(name) || name, kind: isFund(name) || leverageOf(name, symbol.replace(/on$/, '')) !== undefined ? 'fund' : 'stock', issuer: 'ondo', list: 'Ondo' });
  }
} else console.warn(`fehlt: ${ondo}`);

const appChains = new Set(CHAINS.map(({ id }) => id));
const keyOf = (chainId: string, address: string) => `${chainId}:${chainId === SOLANA ? address : address.toLowerCase()}`;
const plain = (text: string) => text.toLowerCase().replaceAll('₮', 't').replace(/[^a-z0-9]/g, '').replace(/^w(?=...)/, '');
/** What the count of the pools found on each chain (scripts/pool-scan/token.ts). */
interface Scanned { token: string; symbol: string; usd: number; best: { usd: number } }
const scanned = new Map<string, Scanned[]>([...appChains].map((chainId) => [chainId, existsSync(`${scans}/token-${chainId}.json`) ? (JSON.parse(readFileSync(`${scans}/token-${chainId}.json`, 'utf8')) as Scanned[]) : []]));
{
  const elsewhere = new Map<string, Named>();
  for (const entry of [...named].reverse()) if (/^0x[0-9a-fA-F]{40}$/.test(entry.address)) elsewhere.set(entry.address.toLowerCase(), entry);
  for (const [chainId, list] of Object.entries(TOKEN_LIST)) for (const [address, symbol, name, , kind, issuer] of list) elsewhere.set(address, { ...elsewhere.get(address), chainId, address, symbol, name, kind, issuer, list: 'App' });
  for (const [chainId, tokens] of scanned) {
    for (const { token, symbol } of tokens) {
      const same = elsewhere.get(token.toLowerCase());
      if (same && same.chainId !== chainId && plain(same.symbol) === plain(symbol)) named.push({ ...same, chainId, list: `dieselbe Adresse auf ${CHAINS.find(({ id }) => id === same.chainId)?.name ?? same.chainId}` });
    }
  }
}
/** By token: what the lists say of it; a currency from any of them counts. */
const byToken = new Map<string, Named & { lists: string[] }>();
for (const entry of named) {
  if (entry.chainId !== SOLANA && (!appChains.has(entry.chainId) || !/^0x[0-9a-fA-F]{40}$/.test(entry.address))) continue;
  const key = keyOf(entry.chainId, entry.address);
  if (NOT_LISTED[key]) continue;
  const known = byToken.get(key);
  if (!known) byToken.set(key, { ...entry, address: key.split(':')[1]!, lists: [entry.list] });
  else {
    if (!known.lists.includes(entry.list)) known.lists.push(entry.list);
    known.currency ??= entry.currency;
    known.kind ??= entry.kind;
    known.issuer ??= entry.issuer;
  }
}
const rows = new Map<string, ListedTokenRow>(Object.entries(TOKEN_LIST).flatMap(([chainId, list]) => list.map((row) => [`${chainId}:${row[0]}`, row] as const)));

// ------------------------------------------------------------------ the chains

const ERC20 = new Interface(['function decimals() view returns (uint8)', 'function symbol() view returns (string)', 'function name() view returns (string)', 'function totalSupply() view returns (uint256)']);
const OLD = new Interface(['function symbol() view returns (bytes32)', 'function name() view returns (bytes32)']);
interface OnChain { symbol: string; name: string; decimals: number; supply: number }
const textOf = (part: 'symbol' | 'name', data: string): string => {
  try {
    return String(ERC20.decodeFunctionResult(part, data)[0]).replace(/\s+/g, ' ').trim();
  } catch {
    try {
      return Buffer.from(String(OLD.decodeFunctionResult(part, data)[0]).slice(2), 'hex').toString('utf8').replace(/\0+$/, '').trim();
    } catch {
      return '';
    }
  }
};
const onChain = new Map<string, OnChain>();
await Promise.all(
  [...appChains].map(async (chainId) => {
    const tokens = [...byToken.values()].filter((token) => token.chainId === chainId).map(({ address }) => address);
    for (let from = 0; from < tokens.length; from += 60) {
      const part = tokens.slice(from, from + 60);
      const calls = part.flatMap((to) => (['symbol', 'name', 'decimals', 'totalSupply'] as const).map((read) => ({ to, data: ERC20.encodeFunctionData(read) })));
      const answers = await ethCall(chainId, MULTICALL3, aggregate3Data(calls)).then((data: string) => decodeAggregate3(data, calls.length)).catch((error: Error) => void console.warn(`${chainId}: ${error.message.slice(0, 120)}`));
      part.forEach((address, at) => {
        const [symbol, name, decimals, supply] = [0, 1, 2, 3].map((offset) => answers?.[at * 4 + offset]);
        if (!decimals?.success || !supply?.success || decimals.returnData.length < 66 || supply.returnData.length < 66) return;
        const count = Number(BigInt(decimals.returnData.slice(0, 66)));
        if (count > 36) return;
        onChain.set(`${chainId}:${address}`, { symbol: symbol?.success ? textOf('symbol', symbol.returnData) : '', name: name?.success ? textOf('name', name.returnData) : '', decimals: count, supply: Number(BigInt(supply.returnData.slice(0, 66))) / 10 ** count });
      });
    }
  }),
);

// ------------------------------------------------------------------ the money

const money = new Map<string, number>();
const most = (key: string, usd: number) => money.set(key, Math.max(money.get(key) ?? 0, usd));
/** What the pool with the most money says a token costs. */
const prices = new Map<string, { usd: number; from: number }>();
for (const [chainId, tokens] of scanned) for (const token of tokens) most(`${chainId}:${token.token.toLowerCase()}`, Math.min(token.usd, token.best.usd));
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
for (const [chainId, chain] of [...Object.entries(DEXSCREENER_CHAINS), [SOLANA, SOLANA] as const]) {
  const tokens = [...byToken.values()].filter((token) => token.chainId === chainId && (chainId === SOLANA || onChain.has(`${chainId}:${token.address}`))).map(({ address }) => address);
  for (let from = 0; from < tokens.length; from += 30) {
    const part = tokens.slice(from, from + 30);
    for (let attempt = 1; attempt < 6; attempt++) {
      await pause(attempt === 1 ? 400 : 8_000 * attempt);
      const response = await fetch(`${DEXSCREENER_API}/tokens/v1/${chain}/${part.join(',')}`, { signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
      const pairs = response?.status === 200 ? ((await response.json().catch(() => undefined)) as any[] | undefined) : undefined;
      if (!Array.isArray(pairs)) continue;
      for (const pair of pairs) {
        for (const side of [pair.baseToken, pair.quoteToken]) {
          const key = keyOf(chainId, String(side?.address ?? ''));
          if (!byToken.has(key)) continue;
          const pool = chainId === SOLANA ? { counts: true, liquidityUsd: Number(pair.liquidity?.usd) || 0, priceUsd: undefined } : poolSide(pair, chainId, key.split(':')[1]!);
          if (!pool.counts) continue;
          most(key, pool.liquidityUsd);
          if (pool.priceUsd && pool.liquidityUsd > (prices.get(key)?.from ?? 0)) prices.set(key, { usd: pool.priceUsd, from: pool.liquidityUsd });
        }
      }
      break;
    }
  }
}

// ------------------------------------------------------------------ what comes in

/** The contract bears the name of the list, or that of its symbol. */
const sameName = (token: Named, chain: OnChain) => [chain.symbol, chain.name].some((text) => text && [token.symbol, token.name].some((own) => plain(own) && (plain(text).includes(plain(own)) || plain(own).includes(plain(text)))));
const dollars = (token: Named) => token.currency === 'USD' || (!token.currency && isDollarToken(token.symbol));
const rates = await readRates((feed, data) => ethCall(feed.chainId, feed.address, data));
console.log(`Wechselkurse: ${Object.keys(RATE_FEEDS).map((code) => `${code} ${rates.get(code)?.usd.toPrecision(4) ?? 'fehlt'}`).join(', ')}`);
/** What the market pays for a coin, as a share of what its currency is worth; undefined where one of them is unknown. */
const worth = (key: string, currency: string): number | undefined => {
  const [price, rate] = [prices.get(key)?.usd, currency === 'USD' ? 1 : rates.get(currency)?.usd];
  return price && rate ? price / rate : undefined;
};
const out = { odd: [] as string[], gone: [] as string[], far: [] as string[], poor: 0, known: 0 };
const fresh: { chainId: string; row: ListedTokenRow; token: Named & { lists: string[] }; share?: number }[] = [];
const currencies = new Map<string, Map<string, Set<string>>>();
const stands = (code: string, chainId: string, address: string) => {
  const chains = currencies.get(code) ?? currencies.set(code, new Map()).get(code)!;
  (chains.get(chainId) ?? chains.set(chainId, new Set()).get(chainId)!).add(address);
};
for (const [key, token] of byToken) {
  const { chainId, address, currency } = token;
  const chain = onChain.get(key);
  if (chainId !== SOLANA) {
    if (!chain || !(chain.supply > 0)) {
      if (currency && currency !== 'USD') out.gone.push(`${currency} ${token.symbol} ${chainId} ${address}${chain ? ' (nichts ausgegeben)' : ''}`);
      continue;
    }
    if (!sameName(token, chain)) {
      out.odd.push(`${key} ${token.symbol} „${token.name}“ (${token.lists.join(', ')}) heißt im Vertrag ${chain.symbol} „${chain.name}“`);
      continue;
    }
  }
  const pegged = currency ?? (dollars(token) ? 'USD' : undefined);
  const share = pegged ? worth(key, pegged) : undefined;
  if (pegged && share !== undefined && Math.abs(share - 1) > FAR) {
    out.far.push(`${pegged} ${token.symbol} ${chainId} ${address}: ${(share * 100).toFixed(1)} % ihres Kurses, ${Math.round(prices.get(key)!.from)} $ im Pool${rows.has(key) ? ' (steht schon in der Liste der App)' : ''}`);
    continue;
  }
  if (currency && currency !== 'USD') stands(currency, chainId, address);
  if (chainId === SOLANA) continue;
  if (rows.has(key)) {
    out.known++;
    continue;
  }
  const usd = Math.round(money.get(key) ?? 0);
  const fund = token.kind !== undefined && ['stock', 'fund', 'metal', 'commodity'].includes(token.kind);
  if (usd < (currency && currency !== 'USD' ? LEAST_USD.currency : dollars(token) ? LEAST_USD.dollar : fund ? LEAST_USD.fund : LEAST_USD.other)) {
    out.poor++;
    continue;
  }
  const kind: ListedKind = pegged ? 'stable' : (token.kind ?? 'crypto');
  fresh.push({ chainId, token, share, row: [address, chain!.symbol || token.symbol, token.name || chain!.name, chain!.decimals, kind, token.issuer ?? '', '', usd] });
}

const nameOf = (chainId: string) => CHAINS.find(({ id }) => id === chainId)?.name ?? chainId;
console.log(`${byToken.size} Verträge in den Listen, ${out.known} davon kennt die App, ${out.poor} ohne nennenswertes Geld in einem Pool, ${fresh.length} neu`);
for (const what of ['Währungen', 'Dollar', 'Aktien und Fonds', 'andere']) {
  const part = fresh.filter(({ token, row }) => (token.currency && token.currency !== 'USD' ? 'Währungen' : row[4] === 'stable' ? 'Dollar' : row[4] === 'crypto' ? 'andere' : 'Aktien und Fonds') === what).sort((a, b) => b.row[7] - a.row[7]);
  console.log(`\n== ${what}: ${part.length} neu`);
  for (const { chainId, row, token, share } of part) console.log(`${String(row[7]).padStart(10)} $ ${(token.currency ?? '').padEnd(4)} ${row[1].slice(0, 14).padEnd(14)} ${row[2].slice(0, 34).padEnd(34)} ${nameOf(chainId).padEnd(12)} ${row[0]} ${share ? `${(share * 100).toFixed(1)} % ` : ''}${token.lists.join(', ')}`);
}
if (out.far.length) console.log(`\n== weit weg von ihrer Währung (bleiben draußen):\n${out.far.join('\n')}`);
if (out.odd.length) console.log(`\n== im Vertrag steht ein anderer Name (bleiben draußen):\n${out.odd.join('\n')}`);
if (out.gone.length) console.log(`\n== Währungs-Coins ohne Antwort oder ohne ausgegebene Menge:\n${out.gone.join('\n')}`);

// ------------------------------------------------------------------ write

if (WRITE) {
  const codes = [...currencies].sort(([a], [b]) => a.localeCompare(b));
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(
    new URL('../src/currency-data.ts', import.meta.url),
    `// Generated by scripts/offene-listen.ts on ${today} from DefiLlama's open list of pegged coins and scripts/waehrungen-hand.ts;\n` +
      `// each contract was read on its chain. Do not edit by hand: run the script again.\n\n` +
      `/** The coins that stand for a currency other than the dollar: by its code and the chain (small letters; Solana: mints). */\n` +
      `export const CURRENCY_TOKENS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {\n` +
      codes.map(([code, chains]) => `  ${code}: {\n${[...chains].sort(([a], [b]) => Number(a) - Number(b) || a.localeCompare(b)).map(([chainId, tokens]) => `    ${/^\d+$/.test(chainId) ? `'${chainId}'` : chainId}: ${JSON.stringify([...tokens].sort()).replaceAll('"', "'").replaceAll("','", "', '")},`).join('\n')}\n  },`).join('\n') +
      `\n};\n`,
  );
  const file = new URL('../src/token-list-data.ts', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const all: Record<string, ListedTokenRow[]> = Object.fromEntries(Object.entries(TOKEN_LIST).map(([chainId, list]) => [chainId, [...list]]));
  // a coin of a currency is a stablecoin, whatever its first list called it (JPYC and ZCHF stood among the crypto coins)
  for (const [, chains] of codes) for (const [chainId, tokens] of chains) for (const [at, row] of (all[chainId] ?? []).entries()) if (row[4] === 'crypto' && tokens.has(row[0])) all[chainId]![at] = [row[0], row[1], row[2], row[3], 'stable', row[5], row[6], row[7]];
  for (const { chainId, row } of fresh) (all[chainId] ??= []).push(row);
  for (const list of Object.values(all)) list.sort((a, b) => b[7] - a[7] || a[1].localeCompare(b[1]));
  const head = text.slice(0, text.indexOf('export const TOKEN_LIST:'));
  const type = /export const TOKEN_LIST:[^=]+= \{\n/.exec(text)![0];
  writeFileSync(file, head + type + Object.keys(all).sort((a, b) => Number(a) - Number(b)).map((chainId) => `  '${chainId}': [\n${all[chainId]!.map((row) => `    ${JSON.stringify(row)},`).join('\n')}\n  ],`).join('\n') + '\n};\n');
  console.log(`\ngeschrieben: ${fresh.length} Token, ${codes.length} Währungen mit ${codes.reduce((sum, [, chains]) => sum + [...chains.values()].reduce((n, tokens) => n + tokens.size, 0), 0)} Verträgen`);
}
process.exit(0);

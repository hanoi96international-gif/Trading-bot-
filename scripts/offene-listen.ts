// Tokens from open lists that do not come from CoinGecko: DefiLlama's list of all coins pegged to a currency, the token
// list of the Superchain (Optimism), PancakeSwap's own lists and Ondo's. Each is kept in public by people who answer for
// it, with the coin's own page or its issuer behind every entry. And a token of the app's list at the same address on
// another chain: nobody but its maker can put it there. Written are
//  - src/currency-data.ts: which coin stands for which currency (all of them, so that a wallet knows its francs); what is
//    in there stays unless a run finds otherwise (scripts/waehrungen-stand.ts),
//  - rows added to src/token-list-data.ts for those with money in a pool. A row once there stays (scripts/token-liste.mjs
//    keeps it too).
//  - scripts/dollar-belege.ts: what proves each dollar of that list (scripts/dollar-nachweis.ts). A coin that calls itself
//    a dollar is crypto in the list and stands in BROKEN_DOLLARS if it costs less, in UNPROVEN_DOLLARS if nobody names it.
// Each contract is read on its chain: it has to be there, to have issued something and to bear the name the list says.
// A name alone is no proof: on Base alone 40 contracts call themselves EURC. And a coin that is worth something else than
// its currency (Chainlink's rate on the chain) is none.
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/offene-listen.ts <folder with the lists> <folder with token-<chain>.json> [--schreiben]
//
// The lists are clones of github.com/defillama/peggedassets-server, …/ethereum-optimism/ethereum-optimism.github.io
// (its optimism.tokenlist.json), …/pancakeswap/token-list and …/ondoprotocol/ondo-global-markets-token-list; the second
// folder is what scripts/pool-scan/token.ts wrote (an empty one does, too). Without --schreiben it only says what it would
// write. About three minutes.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { Interface } from 'ethers';
import { CHAINS } from '../src/chains.ts';
import { currencyAt, isDoubtfulDollar } from '../src/currencies.ts';
import { BROKEN_DOLLARS, CURRENCY_TOKENS, UNPROVEN_DOLLARS } from '../src/currency-data.ts';
import { RATE_FEEDS, readRates } from '../src/exchange-rates.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';
import { isDollarToken } from '../src/pegs.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../src/pool-sources.ts';
import { knownStables } from '../src/prices.ts';
import { poolSide } from '../src/screener.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';
import type { ListedKind, ListedTokenRow } from '../src/token-list.ts';
import { type BackedPrice, LLAMA_CHAINS, type NamedContract, alike, dollarProofs, isGivenUp, judgeDollar, listContracts, llamaCoins, losesTooMany, middlePrice, plain, programContracts, robbedBridges, wasRobbed } from './dollar-nachweis.ts';
import { ethCall } from './rpc.mjs';
import { isFund, leverageOf, shortName } from './rwa-namen.mjs';
import { HAND_CURRENCIES, HAND_DOLLARS, HAND_GROWS, NOT_DOLLARS, NOT_LISTED } from './waehrungen-hand.ts';
import { type ByChain, keepEarlier } from './waehrungen-stand.ts';

const [lists, scans, ...flags] = process.argv.slice(2) as [string, string, ...string[]];
const WRITE = flags.includes('--schreiben');
const SOLANA = 'solana';
/** A coin of a currency counts from this much in a pool on, another one from more: there are thousands of those. */
const LEAST_USD = { currency: 500, dollar: 1_000, fund: 1_000, other: 2_500 };
/** A coin this far from its currency lost it (a share of the rate; small pools stray by a few percent). Dollars: offDollar. */
const FAR = 0.08;
/** All pools of a dollar are looked at where the one DexScreener names first is this far from 1 $ or has less behind it than this. */
const LOOK_AGAIN = { off: 0.015, usd: 25_000 };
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
  /** It earns interest: worth more than its currency, and every day a little more. */
  grows?: boolean;
  list: string;
}

// ------------------------------------------------------------------ the lists

const llama = `${lists}/defillama/peggedassets-server/src`;
const source = (file: string): string => readFileSync(`${llama}/${file}`, 'utf8');
const coins = llamaCoins(source('peggedData/peggedData.ts'));
const robbed = robbedBridges(source('peggedData/hackedBridges.ts'), source('peggedData/bridgeData.ts'));
const programs = new Map<string, readonly NamedContract[]>();
/** What DefiLlama's program of a coin counts; its folder is called as the coin's `module`, else its `gecko_id`. */
const programsOf = (coin: Record<string, any>): readonly NamedContract[] => {
  const folder = `adapters/peggedAssets/${coin.module || coin.gecko_id || '-'}`;
  if (!programs.has(folder)) {
    const files = existsSync(`${llama}/${folder}`) ? readdirSync(`${llama}/${folder}`).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts')) : [];
    programs.set(folder, files.flatMap((file) => programContracts(source(`${folder}/${file}`))));
  }
  return programs.get(folder)!;
};

/** DefiLlama's word for a peg, where it is not the currency's code. */
const PEGS: Record<string, string | undefined> = { REAL: 'BRL', CNY: 'CNY', VAR: undefined, XAU: undefined };
const named: Named[] = [];
for (const coin of coins) {
  const peg = String(coin.pegType ?? '').replace(/^pegged/, '');
  const currency = peg in PEGS ? PEGS[peg] : peg;
  if (!currency || LEFT_OUT.has(currency)) continue;
  for (const contract of [...listContracts(coin), ...programsOf(coin)]) {
    const chainId = LLAMA_CHAINS[contract.chain];
    // (a franc its makers gave up, or a copy of one from a bridge that was robbed, is none to put money into; a dollar like
    // that is judged below: it has no proof, and others still call it stable)
    if (!chainId || (currency !== 'USD' && (isGivenUp(coin) || wasRobbed(contract, robbed)))) continue;
    named.push({ chainId, address: contract.address, symbol: coin.symbol, name: coin.name, currency, ...(coin.yieldBearing ? { grows: true } : {}), list: 'DefiLlama' });
  }
}
for (const { currency, symbol, name, chains, grows } of HAND_CURRENCIES) for (const [chainId, address] of Object.entries(chains)) named.push({ chainId, address, symbol, name, currency, ...(grows ? { grows } : {}), list: 'von Hand' });
interface ListToken { chainId: number; address: string; symbol: string; name: string; extensions?: { opTokenId?: string } }
const addList = (tokens: readonly ListToken[], list: string) => {
  for (const token of tokens) named.push({ chainId: String(token.chainId), address: token.address, symbol: token.symbol, name: token.name, list });
};
const tokenList = (file: string, list: string) => {
  if (!existsSync(file)) return console.warn(`fehlt: ${file}`);
  addList(JSON.parse(readFileSync(file, 'utf8')).tokens ?? [], list);
};
// (without the Superchain's list dollars would lose their proof, USDT on Base among them: the run ends here then)
const superchain = JSON.parse(readFileSync(`${lists}/ethereum-optimism/ethereum-optimism.github.io/optimism.tokenlist.json`, 'utf8')).tokens as ListToken[];
if (!(superchain?.length > 100)) throw new Error('Die Liste der Superchain sieht anders aus als gedacht');
addList(superchain, 'Superchain');
for (const part of ['default', 'extended', 'eth-default', 'eth-mm', 'bnb-mm', 'arbitrum-default', 'base-default', 'arb-mm']) tokenList(`${lists}/pancakeswap/token-list/lists/pancakeswap-${part}.json`, 'PancakeSwap');
const ondo = `${lists}/ondoprotocol/ondo-global-markets-token-list/tokenlist.json`;
if (existsSync(ondo)) {
  for (const { chainId, address, symbol, name } of JSON.parse(readFileSync(ondo, 'utf8')).tokens as { chainId: number; address: string; symbol: string; name: string }[]) {
    named.push({ chainId: String(chainId), address, symbol, name: shortName(name) || name, kind: isFund(name) || leverageOf(name, symbol.replace(/on$/, '')) !== undefined ? 'fund' : 'stock', issuer: 'ondo', list: 'Ondo' });
  }
} else console.warn(`fehlt: ${ondo}`);

// What the app's own list calls a stablecoin, what bears the name of a dollar in it, and what an earlier run found to be a
// doubtful one: is it one? (With the currency the app knows it by: a franc somebody's list drops must not be taken for a dollar.)
for (const [chainId, list] of Object.entries(TOKEN_LIST)) {
  for (const [address, symbol, name, , kind, issuer] of list) {
    const doubtful = isDoubtfulDollar(chainId, address);
    if (kind !== 'stable' && !doubtful && !(kind === 'crypto' && isDollarToken(symbol) && !NOT_DOLLARS[`${chainId}:${address}`])) continue;
    named.push({ chainId, address, symbol, name, kind, issuer, currency: doubtful ? 'USD' : currencyAt(chainId, address), list: 'App' });
  }
}

const appChains = new Set(CHAINS.map(({ id }) => id));
const nameOf = (chainId: string) => CHAINS.find(({ id }) => id === chainId)?.name ?? chainId;
const keyOf = (chainId: string, address: string) => `${chainId}:${chainId === SOLANA ? address : address.toLowerCase()}`;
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
      if (same && same.chainId !== chainId && plain(same.symbol) === plain(symbol)) named.push({ ...same, chainId, list: `dieselbe Adresse auf ${nameOf(same.chainId)}` });
    }
  }
}
/** What the lists say of a token: a currency from any of them counts, and `called` is every name one gives it. */
interface Listed extends Named {
  lists: string[];
  called: string[];
}
const byToken = new Map<string, Listed>();
for (const entry of named) {
  if (entry.chainId === SOLANA ? !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(entry.address) : !appChains.has(entry.chainId) || !/^0x[0-9a-fA-F]{40}$/.test(entry.address)) continue;
  const key = keyOf(entry.chainId, entry.address);
  if (NOT_LISTED[key]) continue;
  const known = byToken.get(key);
  if (!known) byToken.set(key, { ...entry, address: key.split(':')[1]!, lists: [entry.list], called: [entry.symbol, entry.name] });
  else {
    known.called.push(entry.symbol, entry.name);
    if (!known.lists.includes(entry.list)) known.lists.push(entry.list);
    known.currency ??= entry.currency;
    known.kind ??= entry.kind;
    known.issuer ??= entry.issuer;
    known.grows ??= entry.grows;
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
/** What a token costs in the pool with the most money behind its price; a dollar that looks odd there, in the middle of all its pools. */
const prices = new Map<string, BackedPrice>();
for (const [chainId, tokens] of scanned) for (const token of tokens) most(`${chainId}:${token.token.toLowerCase()}`, Math.min(token.usd, token.best.usd));
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** What DexScreener was asked and did not answer. */
const silent: string[] = [];
const pairsOf = async (path: string): Promise<any[]> => {
  for (let attempt = 1; attempt < 6; attempt++) {
    await pause(attempt === 1 ? 400 : 8_000 * attempt);
    const response = await fetch(`${DEXSCREENER_API}/${path}`, { signal: AbortSignal.timeout(25_000) }).catch(() => undefined);
    const pairs = response?.status === 200 ? ((await response.json().catch(() => undefined)) as any[] | undefined) : undefined;
    if (Array.isArray(pairs)) return pairs;
  }
  silent.push(path);
  return [];
};
for (const [chainId, chain] of [...Object.entries(DEXSCREENER_CHAINS), [SOLANA, SOLANA] as const]) {
  const tokens = [...byToken.values()].filter((token) => token.chainId === chainId && (chainId === SOLANA || onChain.has(`${chainId}:${token.address}`))).map(({ address }) => address);
  for (let from = 0; from < tokens.length; from += 30) {
    for (const pair of await pairsOf(`tokens/v1/${chain}/${tokens.slice(from, from + 30).join(',')}`)) {
      for (const side of [pair.baseToken, pair.quoteToken]) {
        const key = keyOf(chainId, String(side?.address ?? ''));
        if (!byToken.has(key)) continue;
        const pool = chainId === SOLANA ? { counts: true, liquidityUsd: Number(pair.liquidity?.usd) || 0, provenUsd: 0, priceUsd: undefined } : poolSide(pair, chainId, key.split(':')[1]!);
        if (!pool?.counts) continue;
        most(key, pool.liquidityUsd);
        if (pool.priceUsd && pool.provenUsd > (prices.get(key)?.from ?? 0)) prices.set(key, { usd: pool.priceUsd, from: pool.provenUsd });
      }
    }
  }
}

const claimsDollar = (token: Named): boolean => token.currency === 'USD' || (!token.currency && (token.kind === 'stable' || isDollarToken(token.symbol)) && !NOT_DOLLARS[keyOf(token.chainId, token.address)]);
/** The currency a coin is meant to be worth. */
const peggedTo = (token: Named): string | undefined => token.currency ?? (claimsDollar(token) ? 'USD' : undefined);
let looked = 0;
for (const [key, token] of byToken) {
  const own = prices.get(key);
  const chain = DEXSCREENER_CHAINS[token.chainId];
  if (!chain || peggedTo(token) !== 'USD' || (!rows.has(key) && (money.get(key) ?? 0) < LEAST_USD.dollar) || (own && own.from >= LOOK_AGAIN.usd && Math.abs(own.usd - 1) <= LOOK_AGAIN.off)) continue;
  looked++;
  const sides = (await pairsOf(`token-pairs/v1/${chain}/${token.address}`)).map((pair) => poolSide(pair, token.chainId, token.address)).filter((side) => side?.counts);
  for (const side of sides) most(key, side!.liquidityUsd);
  const middle = middlePrice(sides.map((side) => ({ usd: side!.priceUsd ?? 0, from: side!.provenUsd })));
  if (middle) prices.set(key, middle);
}
console.log(`${looked} Dollar in allen ihren Pools angesehen (weit weg von 1 $ oder wenig Geld hinter dem Kurs)${silent.length ? `; DexScreener schwieg ${silent.length}-mal:\n  ${silent.map((path) => path.slice(0, 120)).join('\n  ')}` : ''}`);

// ------------------------------------------------------------------ what comes in

/** The contract bears a name one of the lists gives it (Circle's euro on Polygon: "EURC" at DefiLlama, "Euro Coin (PoS)" on the chain). */
const sameName = (token: Listed, chain: OnChain) => [chain.symbol, chain.name].some((text) => token.called.some((own) => alike(text, own)));
const rates = await readRates((feed, data) => ethCall(feed.chainId, feed.address, data));
console.log(`Wechselkurse: ${Object.keys(RATE_FEEDS).map((code) => `${code} ${rates.get(code)?.usd.toPrecision(4) ?? 'fehlt'}`).join(', ')}`);
/** Pools with less in them say nothing of a coin's price: the last who traded there may have paid any (EURe on Polygon). */
const PRICED_USD = 2_500;
/** A price as a share of what the currency is worth, and the money behind it. */
interface Worth { share: number; from: number }
const ownWorth = (key: string, currency: string): Worth | undefined => {
  const own = prices.get(key);
  const rate = currency === 'USD' ? 1 : rates.get(currency)?.usd;
  return own && own.from >= PRICED_USD && rate ? { share: own.usd / rate, from: own.from } : undefined;
};
/** What the coin of that name is worth on the chain where most money stands behind it, for the chains without a price. */
const elsewhere = new Map<string, Worth>();
for (const [key, token] of byToken) {
  const pegged = peggedTo(token);
  const own = pegged ? ownWorth(key, pegged) : undefined;
  const name = `${pegged}:${token.name.toLowerCase()}`;
  if (own && own.from > (elsewhere.get(name)?.from ?? 0)) elsewhere.set(name, own);
}
const proofOf = dollarProofs({ coins, programsOf, robbed, superchain, hand: HAND_DOLLARS, isMain: (chainId, address) => knownStables(chainId).some((stable) => stable.toLowerCase() === address.toLowerCase()) });

const out = { odd: [] as string[], gone: [] as string[], far: [] as string[], turned: [] as string[], doubtful: [] as string[], unsure: [] as string[], poor: 0, known: 0 };
/** Rows of the app's list that are no stablecoin any more (they stay: somebody may hold them), and those that are one, though it called them crypto. */
const lost = new Set<string>();
const found = new Set<string>();
/** All that call themselves a dollar and cost less, or that nobody answers for; and who is neither, by a price or proof of today. */
const broken: ByChain = new Map();
const unproven: ByChain = new Map();
const recovered = new Set<string>();
const settled = new Set<string>();
const proofs = new Map<string, string>();
/** Contracts this run looked at that are no coin of the currency somebody gives them. */
const refused = new Set(Object.keys(NOT_LISTED));
const fresh: { chainId: string; row: ListedTokenRow; token: Listed; share?: number }[] = [];
const currencies = new Map<string, ByChain>();
const stands = (table: ByChain, chainId: string, address: string) => void (table.get(chainId) ?? table.set(chainId, new Set()).get(chainId)!).add(address);
const tableOf = (code: string): ByChain => currencies.get(code) ?? currencies.set(code, new Map()).get(code)!;
const percent = ({ share, from }: Worth) => `${(share * 100).toFixed(1)} % (${Math.round(from)} $ dahinter)`;
for (const [key, token] of byToken) {
  const { chainId, address, currency } = token;
  const chain = onChain.get(key);
  const row = rows.get(key);
  const pegged = peggedTo(token);
  if (chainId !== SOLANA && (!chain || !(chain.supply > 0) || !sameName(token, chain))) {
    if (chain) refused.add(key);
    if (chain && chain.supply > 0) out.odd.push(`${key} ${token.symbol} „${token.name}“ (${token.lists.join(', ')}) heißt im Vertrag ${chain.symbol} „${chain.name}“`);
    else if (currency && currency !== 'USD') out.gone.push(`${currency} ${token.symbol} ${chainId} ${address}${chain ? ' (nichts ausgegeben)' : ''}`);
    // (a dollar of the app's list is judged all the same: what proves it stands in the lists)
    if (!row || pegged !== 'USD') continue;
  }
  const own = pegged ? ownWorth(key, pegged) : undefined;
  const worth = own ?? (pegged ? elsewhere.get(`${pegged}:${token.name.toLowerCase()}`) : undefined);
  const usd = Math.round(money.get(key) ?? 0);
  let kind: ListedKind = pegged ? 'stable' : (token.kind ?? 'crypto');
  let least = currency && currency !== 'USD' ? LEAST_USD.currency : ['stock', 'fund', 'metal', 'commodity'].includes(token.kind ?? '') ? LEAST_USD.fund : LEAST_USD.other;
  if (pegged === 'USD') {
    // (which dollars there are on Solana stands in the app itself)
    if (chainId === SOLANA) continue;
    const proof = proofOf(chainId, address, ...(chain ? [chain.symbol, chain.name] : []), ...(row ? [row[1], row[2]] : []));
    const grows = token.grows || key in HAND_GROWS;
    const verdict = judgeDollar({ proof, grows, price: worth && { usd: worth.share, from: worth.from } });
    if (proof) proofs.set(key, proof);
    // (a coin that lost its dollar and that nobody trades any more has not got it back)
    if (own && verdict !== 'broken') recovered.add(key);
    if (verdict !== 'unproven') settled.add(key);
    const said = `${nameOf(chainId)} ${address} ${row?.[1] ?? token.symbol} „${row?.[2] ?? token.name}“: ${proof ?? 'ohne Beleg'}, ${worth ? `${percent(worth)}${own ? '' : ' auf einer anderen Chain'}` : 'ohne Kurs'}`;
    if (verdict === 'broken' || verdict === 'unproven') {
      stands(verdict === 'broken' ? broken : unproven, chainId, address);
      out.doubtful.push(`${verdict === 'broken' ? 'kaputt    ' : 'ohne Beleg'} ${said}`);
      if (!row) continue;
    }
    if (row && row[4] === 'stable' && verdict !== 'dollar') {
      lost.add(key);
      out.turned.push(`Stablecoin → Krypto (${{ grows: 'verzinst', broken: 'kostet weniger', unproven: 'ohne Beleg' }[verdict]}): ${said}`);
    }
    if (row && row[4] === 'crypto' && verdict === 'dollar' && own) {
      found.add(key);
      out.turned.push(`Krypto → Stablecoin: ${said}`);
    }
    // (a new one needs a price besides: WEUSD, named by DefiLlama, stood at 0.60 $ on 31.12.2026 with 885 USDC against it;
    // and one that costs more a list that says it earns interest: an old copy of DAI on Avalanche stood at 1.10 $)
    if (!row && (!worth || (verdict === 'grows' && !grows))) {
      if (usd >= LEAST_USD.dollar) out.unsure.push(said);
      continue;
    }
    kind = verdict === 'dollar' ? 'stable' : 'crypto';
    least = verdict === 'dollar' ? LEAST_USD.dollar : LEAST_USD.other;
  } else if (pegged) {
    if (wasRobbed({ address }, robbed) || (worth && (worth.share < 1 - FAR || (worth.share > 1 + FAR && !token.grows)))) {
      out.far.push(`${pegged} ${token.symbol} ${nameOf(chainId)} ${address}: ${worth ? percent(worth) : 'aus einer ausgeraubten Brücke'}${row ? ', steht schon in der Liste der App' : ''}`);
      if (row?.[4] === 'stable') lost.add(key);
      refused.add(key);
      continue;
    }
    stands(tableOf(pegged), chainId, address);
    if (row?.[4] === 'crypto') found.add(key);
  }
  if (chainId === SOLANA) continue;
  if (row) {
    out.known++;
    continue;
  }
  if (usd < least) {
    out.poor++;
    continue;
  }
  fresh.push({ chainId, token, share: worth?.share, row: [address, chain!.symbol || token.symbol, token.name || chain!.name, chain!.decimals, kind, token.issuer ?? '', '', usd] });
}
const kept = Object.entries(CURRENCY_TOKENS).flatMap(([code, chains]) => keepEarlier(tableOf(code), chains, refused).map((key) => `${code} ${key}`));
kept.push(...keepEarlier(broken, BROKEN_DOLLARS, recovered).map((key) => `kaputter Dollar ${key}`));
// (broken once and without a price today it stands in the first table alone: nobody says that it came back)
for (const [chainId, tokens] of broken) for (const token of tokens) unproven.get(chainId)?.delete(token);
kept.push(...keepEarlier(unproven, UNPROVEN_DOLLARS, settled).map((key) => `Dollar ohne Beleg ${key}`));

// the list as it would be, and what proves each of its dollars
const all: Record<string, ListedTokenRow[]> = Object.fromEntries(Object.entries(TOKEN_LIST).map(([chainId, list]) => [chainId, [...list]]));
const isCurrencyCoin = (chainId: string, address: string) => [...currencies.values()].some((chains) => chains.get(chainId)?.has(address));
const dollarRows = () => Object.entries(all).flatMap(([chainId, list]) => list.filter((row) => row[4] === 'stable' && !isCurrencyCoin(chainId, row[0])).map((row) => ({ key: `${chainId}:${row[0]}`, chainId, row })));
const before = dollarRows().length;
for (const [chainId, list] of Object.entries(all)) {
  for (const [at, row] of list.entries()) {
    const key = `${chainId}:${row[0]}`;
    // (a coin of a currency is a stablecoin, whatever its first list called it: JPYC and ZCHF stood among the crypto coins)
    const kind = lost.has(key) ? 'crypto' : found.has(key) || (row[4] === 'crypto' && isCurrencyCoin(chainId, row[0])) ? 'stable' : row[4];
    if (kind !== row[4]) list[at] = [row[0], row[1], row[2], row[3], kind, row[5], row[6], row[7]];
  }
}
for (const { chainId, row } of fresh) (all[chainId] ??= []).push(row);
for (const list of Object.values(all)) list.sort((a, b) => b[7] - a[7] || a[1].localeCompare(b[1]));
const proven = dollarRows().map(({ key, chainId, row }) => ({ key, chainId, row, proof: proofs.get(key) ?? proofOf(chainId, row[0], row[1], row[2]) }));
const stray = proven.filter(({ chainId, row, proof }) => !proof || broken.get(chainId)?.has(row[0]) || unproven.get(chainId)?.has(row[0]));

console.log(`${byToken.size} Verträge in den Listen, ${out.known} davon kennt die App, ${out.poor} ohne nennenswertes Geld in einem Pool, ${fresh.length} neu`);
for (const what of ['Währungen', 'Dollar', 'Aktien und Fonds', 'andere']) {
  const part = fresh.filter(({ token, row }) => (token.currency && token.currency !== 'USD' ? 'Währungen' : row[4] === 'stable' ? 'Dollar' : row[4] === 'crypto' ? 'andere' : 'Aktien und Fonds') === what).sort((a, b) => b.row[7] - a.row[7]);
  console.log(`\n== ${what}: ${part.length} neu`);
  for (const { chainId, row, token, share } of part) console.log(`${String(row[7]).padStart(10)} $ ${(token.currency ?? '').padEnd(4)} ${row[1].slice(0, 14).padEnd(14)} ${row[2].slice(0, 34).padEnd(34)} ${nameOf(chainId).padEnd(12)} ${row[0]} ${share ? `${(share * 100).toFixed(1)} % ` : ''}${token.lists.join(', ')}`);
}
const sources = new Map<string, number>();
for (const { proof } of proven) {
  const from = !proof ? 'ohne' : Object.values(HAND_DOLLARS).includes(proof) ? 'von Hand' : / \(dieselbe Adresse /.test(proof) ? 'dieselbe Adresse' : proof.split(':')[0]!;
  sources.set(from, (sources.get(from) ?? 0) + 1);
}
console.log(`\n== Dollar in der Liste der App: vorher ${before}, jetzt ${proven.length} (belegt durch ${[...sources].map(([from, count]) => `${from} ${count}`).join(', ')})`);
if (out.turned.length) console.log(out.turned.sort().join('\n'));
if (out.doubtful.length) console.log(`\n== nennt sich Dollar, zählt aber nicht als einer (${out.doubtful.length}):\n${out.doubtful.sort().join('\n')}`);
if (out.unsure.length) console.log(`\n== belegte Dollar, die draußen bleiben: ohne Kurs, oder sie kosten mehr als 1 $ und keine Liste sagt, warum:\n${out.unsure.join('\n')}`);
if (out.far.length) console.log(`\n== weit weg von ihrer Währung (zählen nicht als Stablecoin):\n${out.far.join('\n')}`);
// (a coin whose name speaks of a currency, but which no list gives one: the table would take it for a dollar)
const CURRENCY_NAMES = /eur|chf|franc|gbp|pound|sterling|jpy|yen|aud|cad|nzd|sgd|hkd|cnh|cny|yuan|krw|\bwon\b|brl|real|mxn|peso|cop|clp|ars|\btry|lira|zar|rand|ngn|naira|php|idr|rupiah|myr|ringgit|vnd|uah|inr|rupee|pln|zlot|thb|baht/i;
const nameless = proven.filter(({ row }) => CURRENCY_NAMES.test(`${row[1]} ${row[2]}`));
if (nameless.length) console.log(`\n== Dollar, deren Name nach einer anderen Währung klingt:\n${nameless.map(({ key, row }) => `${key} ${row[1]} „${row[2]}“`).join('\n')}`);
if (kept.length) console.log(`\n== aus dem letzten Lauf behalten, heute nennt oder bewertet sie niemand:\n${kept.join('\n')}`);
if (out.odd.length) console.log(`\n== im Vertrag steht ein anderer Name (neue bleiben draußen):\n${out.odd.join('\n')}`);
if (out.gone.length) console.log(`\n== Währungs-Coins ohne Antwort oder ohne ausgegebene Menge:\n${out.gone.join('\n')}`);

// ------------------------------------------------------------------ write

if (stray.length) {
  console.error(`\nFEHLER, nichts geschrieben: ${stray.length} Dollar ohne Beleg oder zugleich zweifelhaft:\n${stray.map(({ key, row }) => `${key} ${row[1]}`).join('\n')}`);
  process.exit(1);
}
if (losesTooMany(lost.size, before)) {
  console.error(`\nFEHLER, nichts geschrieben: ${lost.size} von ${before} Dollar wären auf einmal keine mehr. Da stimmt etwas mit den Listen oder den Kursen nicht.`);
  process.exit(1);
}
if (WRITE) {
  const codes = [...currencies].sort(([a], [b]) => a.localeCompare(b));
  const today = new Date().toISOString().slice(0, 10);
  const byChain = (chains: ReadonlyMap<string, ReadonlySet<string>>, indent: string) =>
    [...chains]
      .sort(([a], [b]) => Number(a) - Number(b) || a.localeCompare(b))
      .map(([chainId, tokens]) => `${indent}${/^\d+$/.test(chainId) ? `'${chainId}'` : chainId}: ${JSON.stringify([...tokens].sort()).replaceAll('"', "'").replaceAll("','", "', '")},`)
      .join('\n');
  writeFileSync(
    new URL('../src/currency-data.ts', import.meta.url),
    `// Generated by scripts/offene-listen.ts on ${today} from DefiLlama's open list of pegged coins and scripts/waehrungen-hand.ts;\n` +
      `// each contract was read on its chain. Do not edit by hand: run the script again.\n\n` +
      `/** The coins that stand for a currency other than the dollar: by its code and the chain (small letters; Solana: mints). */\n` +
      `export const CURRENCY_TOKENS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {\n` +
      codes.map(([code, chains]) => `  ${code}: {\n${byChain(chains, '    ')}\n  },`).join('\n') +
      `\n};\n\n/** Coins that were meant to be a dollar and cost less on that day (offDollar in scripts/dollar-nachweis.ts), by chain (small letters). */\n` +
      `export const BROKEN_DOLLARS: Readonly<Record<string, readonly string[]>> = {\n${byChain(broken, '  ')}\n};\n\n` +
      `/** Coins that call themselves a dollar and that nobody answers for: no open list names their contract, or it says they were given up. */\n` +
      `export const UNPROVEN_DOLLARS: Readonly<Record<string, readonly string[]>> = {\n${byChain(unproven, '  ')}\n};\n`,
  );
  writeFileSync(
    new URL('dollar-belege.ts', import.meta.url),
    `// Generated by scripts/offene-listen.ts on ${today}: what proves each dollar of the app's list (src/token-list-data.ts), by\n` +
      `// "chain:address". Do not edit by hand: a proof found by hand belongs into HAND_DOLLARS (scripts/waehrungen-hand.ts).\n` +
      `export const DOLLAR_PROOFS: Readonly<Record<string, string>> = {\n${proven
        .sort((a, b) => Number(a.chainId) - Number(b.chainId) || a.key.localeCompare(b.key))
        .map(({ key, proof }) => `  '${key}': ${JSON.stringify(proof)},`)
        .join('\n')}\n};\n`,
  );
  const file = new URL('../src/token-list-data.ts', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const head = text.slice(0, text.indexOf('export const TOKEN_LIST:'));
  const type = /export const TOKEN_LIST:[^=]+= \{\n/.exec(text)![0];
  writeFileSync(file, head + type + Object.keys(all).sort((a, b) => Number(a) - Number(b)).map((chainId) => `  '${chainId}': [\n${all[chainId]!.map((row) => `    ${JSON.stringify(row)},`).join('\n')}\n  ],`).join('\n') + '\n};\n');
  console.log(`\ngeschrieben: ${fresh.length} Token, ${codes.length} Währungen mit ${codes.reduce((sum, [, chains]) => sum + [...chains.values()].reduce((n, tokens) => n + tokens.size, 0), 0)} Verträgen, ${proven.length} Belege für Dollar`);
}
process.exit(0);

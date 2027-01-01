// What proves that a coin is a dollar, for scripts/offene-listen.ts. Not its name, and not CoinGecko's category
// "stablecoins", which the app believed until 31.12.2026: "Lydia USAD" stood there with 5,800 $ of real money behind it,
// BtcUSD on Base two weeks after most of its backing was gone, USD3 at 1.15 $ (it earns interest). A list kept in public
// has to name the contract, or a proof entered by hand (scripts/waehrungen-hand.ts). The market proves nothing: behind the
// price of one real dollar lay 20,600 $ of other coins that day and 16,300 $ behind one nobody answers for. It only speaks
// against a coin. Pure rules, tested in test/dollar-nachweis.test.ts.
import ts from 'typescript';

/** DefiLlama's names of the chains of the app. */
export const LLAMA_CHAINS: Readonly<Record<string, string>> = { ethereum: '1', optimism: '10', bsc: '56', unichain: '130', polygon: '137', xlayer: '196', hyperliquid: '999', robinhood: '4663', mantle: '5000', arc: '5042', base: '8453', arbitrum: '42161', avax: '43114', ink: '57073', solana: 'solana' };

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
/** A name as two lists may write it: "USD₮0" and "USDT0", "WETH" and "ETH". */
export const plain = (text: string): string => text.toLowerCase().replaceAll('₮', 't').replace(/[^a-z0-9]/g, '').replace(/^w(?=...)/, '');
/** Is one of these names in the other ("axlUSDC" is a USDC)? */
export const alike = (a: string, b: string): boolean => Boolean(plain(a) && plain(b)) && (plain(a).includes(plain(b)) || plain(b).includes(plain(a)));

// ------------------------------------------------------------------ DefiLlama's list and its programs

/** The literal values of an expression; nothing of it runs. `names`: constants of the file it stands in. */
function literal(node: ts.Node, names: ReadonlyMap<string, string> = new Map()): any {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isIdentifier(node)) return names.get(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((element) => literal(element, names));
  if (ts.isObjectLiteralExpression(node)) return Object.fromEntries(node.properties.filter(ts.isPropertyAssignment).map((property) => [nameOf(property.name), literal(property.initializer, names)]));
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression, names);
  return undefined;
}
const nameOf = (name: ts.PropertyName): string => (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : name.getText());
const parse = (source: string): ts.SourceFile => ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);

/** DefiLlama's list of pegged coins (src/peggedData/peggedData.ts) is a program: the first long array in it. */
export function llamaCoins(source: string): Record<string, any>[] {
  let list: Record<string, any>[] | undefined;
  const visit = (node: ts.Node): void => {
    if (!list && ts.isArrayLiteralExpression(node) && node.elements.length > 100) list = literal(node).filter(Boolean);
    else ts.forEachChild(node, visit);
  };
  visit(parse(source));
  if (!list) throw new Error('DefiLlamas Datei sieht anders aus als gedacht: keine Liste gefunden');
  return list;
}

/** A contract DefiLlama names as (a copy of) a coin. */
export interface NamedContract {
  /** Its name of the chain ("avax"). */
  chain: string;
  address: string;
  /** The bridge that made the copy, where it says so. */
  bridge?: string;
}

/** What is given out as the coin itself or came over a bridge; not "bridgeOnETH", "unreleased" and the like (wallets). */
const WAYS = /^(issued|bridgedFrom\w*)$/;

/** The contracts a coin's entry in the list names: its own address and those of its `chainConfig`. */
export function listContracts(coin: Record<string, any>): NamedContract[] {
  const [first, second] = String(coin.address ?? '').split(':') as [string, string?];
  const own = second ? { chain: first, address: second } : { chain: 'ethereum', address: first };
  return [
    ...(own.address ? [own] : []),
    ...Object.entries((coin.chainConfig?.chains ?? {}) as Record<string, Record<string, unknown>>).flatMap(([chain, ways]) =>
      Object.entries(ways ?? {}).flatMap(([way, addresses]) =>
        WAYS.test(way) ? [addresses].flat().flatMap((address) => (typeof address === 'string' ? [{ chain, address, ...(typeof ways.bridge === 'string' ? { bridge: ways.bridge } : {}) }] : [])) : [],
      ),
    ),
  ];
}

/**
 * The contracts one of DefiLlama's programs counts (src/adapters/peggedAssets/<coin>/*.ts): `{ base: { issued: […],
 * bridgedFromETH: […] } }` and the lists of LayerZero (`{ chain, address }`). Only what the program itself says: its
 * comments name contracts, too, and why they do NOT count (BtcUSD on Base: "most of it lost its backing").
 */
export function programContracts(source: string): NamedContract[] {
  const file = parse(source);
  const names = new Map<string, string>();
  const constants = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const value = literal(node.initializer);
      if (typeof value === 'string') names.set(node.name.text, value);
    }
    ts.forEachChild(node, constants);
  };
  constants(file);
  const found: NamedContract[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const values = literal(node, names) as Record<string, any>;
      if (typeof values.chain === 'string' && typeof values.address === 'string') found.push({ chain: values.chain, address: values.address });
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isObjectLiteralExpression(property.initializer)) continue;
        const ways = values[nameOf(property.name)] as Record<string, any>;
        for (const way of property.initializer.properties) {
          if (!ts.isPropertyAssignment(way) || !WAYS.test(nameOf(way.name))) continue;
          // (`issued: solanaMintedOrBridged(['9ck…'])`: what the call is given)
          const given = ts.isCallExpression(way.initializer) ? way.initializer.arguments.map((argument) => literal(argument, names)) : [ways[nameOf(way.name)]];
          for (const address of given.flat(2)) if (typeof address === 'string') found.push({ chain: nameOf(property.name), address, ...(typeof ways.bridge === 'string' ? { bridge: ways.bridge } : {}) });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Bridges that were robbed, and the contracts of the copies they made. */
export interface Robbed {
  bridges: ReadonlySet<string>;
  contracts: ReadonlySet<string>;
}

/**
 * Copies of coins from a bridge that was robbed (DefiLlama's src/peggedData/hackedBridges.ts and bridgeData.ts): nothing
 * stands behind them any more, whatever they are called.
 */
export function robbedBridges(hacked: string, data: string): Robbed {
  const bridges = new Set<string>();
  const contracts = new Set<string>();
  const visit = (node: ts.Node, each: (values: Record<string, any>) => void): void => {
    if (ts.isObjectLiteralExpression(node)) each(literal(node));
    ts.forEachChild(node, (child) => visit(child, each));
  };
  visit(parse(hacked), ({ bridge, cutoff }) => void (typeof bridge === 'string' && cutoff && bridges.add(bridge)));
  visit(parse(data), (values) => {
    for (const [address, entry] of Object.entries(values)) if (entry && typeof entry === 'object' && bridges.has(entry.bridge)) contracts.add(address.toLowerCase());
  });
  if (!bridges.size || !contracts.size) throw new Error('DefiLlamas Dateien sehen anders aus als gedacht: keine ausgeraubten Brücken gefunden');
  return { bridges, contracts };
}
export const wasRobbed = ({ address, bridge }: Pick<NamedContract, 'address' | 'bridge'>, robbed: Robbed): boolean => robbed.contracts.has(address.toLowerCase()) || robbed.bridges.has(bridge ?? '');

/** Its makers gave it up, or its page is gone: nobody answers for it any more. */
export const isGivenUp = (coin: Record<string, any>): boolean => Boolean(coin.delisted || coin.deadFrom || coin.deadUrl);

// ------------------------------------------------------------------ the proof

export interface DollarSources {
  /** DefiLlama's coins (llamaCoins), and what the programs of one of them count. */
  coins: readonly Record<string, any>[];
  programsOf: (coin: Record<string, any>) => readonly NamedContract[];
  robbed: Robbed;
  /** The token list of the Superchain: the copies of one coin share its `opTokenId`, and it checks the bridge of each. */
  superchain: readonly { chainId: number | string; address: string; symbol: string; extensions?: { opTokenId?: string } }[];
  /** By hand, by "chain:address", with the place it stands. */
  hand: Readonly<Record<string, string>>;
  /** Is it one of the main dollars built into the app (read on the chain when the chain came in)? */
  isMain: (chainId: string, address: string) => boolean;
}

/**
 * What proves that a contract is a dollar, or undefined: DefiLlama names it, the Superchain's list calls it the copy of a
 * coin DefiLlama names, it was proven by hand or is built into the app; and it stands at the address such a coin has on
 * another chain and is called like it (nobody but its maker can put a contract there). A coin that earns interest is none:
 * it is worth more every day.
 */
export function dollarProofs({ coins, programsOf, robbed, superchain, hand, isMain }: DollarSources): (chainId: string, address: string, ...names: string[]) => string | undefined {
  const named = new Map<string, string>();
  const anywhere = new Map<string, { symbol: string; chain: string }>();
  for (const coin of coins) {
    if (coin.pegType !== 'peggedUSD' || coin.yieldBearing || isGivenUp(coin)) continue;
    for (const contract of [...listContracts(coin), ...programsOf(coin)]) {
      if (!EVM_ADDRESS.test(contract.address) || wasRobbed(contract, robbed)) continue;
      const address = contract.address.toLowerCase();
      const key = `${LLAMA_CHAINS[contract.chain]}:${address}`;
      if (!named.has(key)) named.set(key, `DefiLlama: ${coin.symbol}`);
      if (!anywhere.has(address)) anywhere.set(address, { symbol: String(coin.symbol), chain: contract.chain });
    }
  }
  const copies = new Map<string, string[]>();
  for (const { chainId, address, extensions } of superchain) {
    const coin = extensions?.opTokenId;
    if (coin && !wasRobbed({ address }, robbed)) copies.set(coin, [...(copies.get(coin) ?? []), `${chainId}:${address.toLowerCase()}`]);
  }
  for (const [coin, keys] of copies) {
    if (keys.some((key) => named.has(key))) for (const key of keys) if (!named.has(key)) named.set(key, `Superchain-Liste: ${coin}`);
  }
  return (chainId, address, ...names) => {
    const key = `${chainId}:${address.toLowerCase()}`;
    if (wasRobbed({ address }, robbed)) return undefined;
    const same = anywhere.get(address.toLowerCase());
    return named.get(key) ?? hand[key] ?? (isMain(chainId, address) ? 'fest in der App' : undefined) ?? (same && names.some((name) => alike(name, same.symbol)) ? `DefiLlama: ${same.symbol} (dieselbe Adresse auf ${same.chain})` : undefined);
  };
}

// ------------------------------------------------------------------ the market

/**
 * How far below 1 $ a dollar may stand with so much money behind its price (provenUsd), the most first. Measured on
 * 31.12.2026 over 194 dollars: with 100,000 $ and more the furthest was alUSD (0.962 $), the next stood at 0.984; with
 * 2,500 $ to 25,000 $ FUSD (0.938 $), the next at 0.986. With less money a price says nothing.
 */
const BELOW: readonly (readonly [number, number])[] = [
  [25_000, 0.03],
  [2_500, 0.05],
];
/** Above 1 $: LUSD stands at 1.027 $ (12.9 million $ behind it), one that earns interest further away (hyUSD 1.13 $). */
const ABOVE = 0.05;
/**
 * From here on a price tells of the pool, not of the coin: the highest of those that earn interest stood at 1.19 $ on
 * 1 January 2027, and FDUSD on Ethereum, a dollar by every list, at 97 $ in the one pool left to it.
 */
const NO_INTEREST = 2;

/** Does the market say a coin is no dollar, whatever its proof? "above": it earns interest, and there is nothing wrong with it. */
export function offDollar(usd: number, from: number): 'below' | 'above' | undefined {
  const [, most] = BELOW.find(([least]) => from >= least) ?? [];
  if (most === undefined) return undefined;
  return usd < 1 - most ? 'below' : usd > 1 + ABOVE && usd < NO_INTEREST ? 'above' : undefined;
}

/** A price, and the money behind it (provenUsd). */
export interface BackedPrice {
  usd: number;
  from: number;
}

/**
 * What a coin costs in all of its pools: the price in the middle of the money behind them, and all of that money. (One
 * pool with an odd price must not speak for the others, though more lies in it than in any of them.)
 */
export function middlePrice(pools: readonly BackedPrice[]): BackedPrice | undefined {
  const list = pools.filter(({ usd, from }) => usd > 0 && from > 0).sort((a, b) => a.usd - b.usd);
  const all = list.reduce((sum, { from }) => sum + from, 0);
  let sum = 0;
  const middle = list.find(({ from }) => (sum += from) >= all / 2);
  return middle && { usd: middle.usd, from: all };
}

/**
 * What a coin is that calls itself a dollar: one ("dollar"); one that costs more, because it earns interest, and is none,
 * though there is nothing wrong with it ("grows"); one that costs less ("broken"), proven or not; or one nobody answers
 * for ("unproven").
 */
export type DollarVerdict = 'dollar' | 'grows' | 'broken' | 'unproven';
export function judgeDollar({ proof, grows, price }: { proof?: string; grows?: boolean; price?: BackedPrice }): DollarVerdict {
  const off = price && offDollar(price.usd, price.from);
  if (off === 'below') return 'broken';
  if (grows || off === 'above') return 'grows';
  return proof ? 'dollar' : 'unproven';
}

/**
 * Whether so many of the app's dollars would lose their place at once that something is wrong with the lists or the
 * prices, not with the coins (on 31.12.2026 it were 9 of 218).
 */
export const losesTooMany = (lost: number, dollars: number): boolean => lost > dollars / 10;

// Whose token is it? Of the tokens that lie in pools and that no list of the app has, those of the known issuers of
// tokenized stocks and funds. Anyone can call a token "Tesla xStock", so the name is never asked: what counts is what
// only the issuer can do. His own contract keeps a register, his factory made the token under one of its numbers, its
// address comes out of an arithmetic only his contract can fill in (xStocks, Coinbase). Where there is none of that
// (bStocks, ST0x, Stove, OpenStocks), the blueprint all his tokens on a chain share says whom to ask, and the wallet that
// made the token has to be his. What CoinGecko calls the contract comes last. For scripts/pool-verzeichnis.ts (by way of
// neue-token.ts); how all of it was found and measured: notes/herausgeber/README.md.
import { keccak_256 } from '@noble/hashes/sha3';
import { AbiCoder, type AbstractProvider, getBytes, hexlify, toUtf8String } from 'ethers';
import { COINBASE_CHAIN, coinbaseTokenNumber } from '../src/coinbase-tokens.ts';
import { MULTICALL3, aggregate3Data, decodeAggregate3 } from '../src/multicall.ts';
import { type NamedToken, type XstockMakers, genuineXstocks } from './xstocks.ts';

/** What is asked here of a chain's node. */
export type Node = Pick<AbstractProvider, 'call' | 'getTransactionCount'> & { send(method: string, params: unknown[]): Promise<unknown> };

const chunks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, (at + 1) * size));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `ask` for each part, so many at once; how many of the list got no answer. A node that turns a part away is asked
 * again, slower each time, and from the third time on for half of it: Polygon's says no to 600 calls in one, not to 450.
 */
async function inParts<T>(list: readonly T[], size: number, atOnce: number, waitMs: number, ask: (part: T[]) => Promise<void>): Promise<number> {
  const parts = chunks(list, size).map((part) => ({ part, attempt: 1 }));
  let mute = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, parts.length) }, async () => {
      for (let next = parts.shift(); next; next = parts.shift()) {
        const { part, attempt } = next;
        try {
          await ask(part);
        } catch {
          if (attempt >= 6) {
            mute += part.length;
            continue;
          }
          await pause(waitMs * attempt);
          const pieces = attempt >= 2 && part.length > 1 ? chunks(part, Math.ceil(part.length / 2)) : [part];
          parts.unshift(...pieces.map((piece) => ({ part: piece, attempt: attempt + 1 })));
        }
      }
    }),
  );
  return mute;
}

// ------------------------------------------------------------------ names

const coder = AbiCoder.defaultAbiCoder();
const text = (hex: string): string => {
  try { return String(coder.decode(['string'], hex)[0]); } catch {}
  try { return hex.length === 66 ? toUtf8String(hex.replace(/(00)+$/, '')) : ''; } catch { return ''; }
};

/** name(), symbol(), decimals() */
const SAYS = ['0x06fdde03', '0x95d89b41', '0x313ce567'];

/** Name, symbol and decimals of each token as its contract says them; how many got no answer. */
export async function namesOf(node: Node, tokens: readonly string[], waitMs = 1_500): Promise<{ named: NamedToken[]; mute: number }> {
  const named: NamedToken[] = [];
  const mute = await inParts(tokens, 200, 4, waitMs, async (part) => {
    const raw = await node.call({ to: MULTICALL3, data: aggregate3Data(part.flatMap((to) => SAYS.map((data) => ({ to, data })))) });
    const answers = decodeAggregate3(raw, part.length * SAYS.length);
    if (!answers) throw new Error('unerwartete Antwort');
    part.forEach((address, at) => {
      const [name, symbol, digits] = SAYS.map((_, turn) => answers[at * SAYS.length + turn]!);
      const decimals = digits!.success && digits!.returnData.length === 66 ? Number(BigInt(digits!.returnData)) : undefined;
      named.push({ address, name: text(name!.returnData), symbol: text(symbol!.returnData), ...(decimals !== undefined && decimals <= 77 ? { decimals } : {}) });
    });
  });
  return { named, mute };
}

// ------------------------------------------------------------------ blueprints

/** What a token is made after: a beacon that names the code for all of them, or the code itself (EIP-1967). */
export interface Blueprint {
  beacon?: string;
  logic?: string;
}
const BEACON_SLOT = 'a3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
const LOGIC_SLOT = '360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
/** Code that answers every call with these two slots: a token has it for a single eth_call (a state override). */
const SHOW = `0x7f${BEACON_SLOT}546000527f${LOGIC_SLOT}5460205260406000f3`;

/** Base's own tokens (B20, src/coinbase-tokens.ts) are part of the chain: no code at their address, none to put there. */
const BUILT_IN = /^0xb20000/;

/** The blueprints of the tokens; a token without one has an empty entry, one without an answer has none. */
export async function blueprintsOf(node: Node, tokens: readonly string[], waitMs = 1_500): Promise<Map<string, Blueprint>> {
  const found = new Map<string, Blueprint>(tokens.filter((token) => BUILT_IN.test(token)).map((token) => [token, {}]));
  await inParts(tokens.filter((token) => !found.has(token)), 250, 3, waitMs, async (part) => {
    const raw = (await node.send('eth_call', [
      { to: MULTICALL3, data: aggregate3Data(part.map((to) => ({ to, data: '0x' }))) },
      'latest',
      Object.fromEntries(part.map((token) => [token, { code: SHOW }])),
    ])) as string;
    const answers = decodeAggregate3(raw, part.length);
    if (!answers?.every(({ success, returnData }) => success && returnData.length === 130)) throw new Error('unerwartete Antwort');
    part.forEach((token, at) => {
      const { returnData } = answers[at]!;
      const [beacon, logic] = [returnData.slice(26, 66), returnData.slice(90, 130)].map((hex) => (/^0*$/.test(hex) ? undefined : `0x${hex.toLowerCase()}`));
      found.set(token, { ...(beacon ? { beacon } : {}), ...(logic ? { logic } : {}) });
    });
  });
  return found;
}

/** Bridges make the tokens of thousands of people after one blueprint: it says nothing of whose one is. */
const BRIDGES = new Set([
  '0x8d2de8d2f73f1f4cab472ac9a881c9b123c79627', // Base
  '0x3ff72741fd67d6ad0668d93b41a09248f4700560', // Unichain, Ink
  '0xe72ba9418b5f2ce0a6a40501fe77c6839aa37333', // Arbitrum
  '0x883d9f54f50c9d096b6b3823532fdc8fd8dfa293', // Robinhood Chain
]);
/** Issuers of whom no list of the app has many tokens yet, by chain and blueprint. */
const NEW_ISSUERS: Readonly<Record<string, string>> = { '56:0xf00c955954d1f59c671c24d8b3f840c6c65a788c': 'openstocks' };
/** So many tokens of one issuer have to share a blueprint, and none of anybody else. */
const LEAST_KNOWN = 3;

/** Whose blueprint it is on this chain, told by the tokens the app knows (`issuerOf`: undefined for a coin of nobody's). */
export function blueprintOwners(chainId: string, known: ReadonlyMap<string, Blueprint>, issuerOf: (address: string) => string | undefined): Map<string, string> {
  const seen = new Map<string, Map<string, number>>();
  for (const [address, { beacon, logic }] of known) {
    const at = beacon ?? logic;
    if (!at || BRIDGES.has(at)) continue;
    const owners = seen.get(at) ?? seen.set(at, new Map()).get(at)!;
    const issuer = issuerOf(address) ?? '';
    owners.set(issuer, (owners.get(issuer) ?? 0) + 1);
  }
  const owners = new Map<string, string>();
  for (const [at, issuers] of seen) {
    const [[issuer, count]] = [...issuers] as [[string, number]];
    if (issuers.size === 1 && issuer && count >= LEAST_KNOWN) owners.set(at, issuer);
  }
  for (const [key, issuer] of Object.entries(NEW_ISSUERS)) {
    const [chain, at] = key.split(':') as [string, string];
    if (chain === chainId && !owners.has(at)) owners.set(at, issuer);
  }
  return owners;
}

// ------------------------------------------------------------------ who can say so

/** Contracts of an issuer that say of an address whether it is one of his tokens. */
const REGISTERS: readonly { chainId: string; issuer: string; at: string; asks: readonly string[] }[] = [
  // gmTokenAccepted(address)
  { chainId: '1', issuer: 'ondo', at: '0x2c158bc456e027b2affccadf1bdbd9f5fc4c5c8c', asks: ['0x5c0478d1'] },
  { chainId: '56', issuer: 'ondo', at: '0x91f8aff3738825e8eb16fc6f6b1a7a4647bdb299', asks: ['0x5c0478d1'] },
  // isTokenDShare(address), isTokenWrappedDShare(address)
  { chainId: '42161', issuer: 'dinari', at: '0xb4ca72ea4d072c779254269fd56093d3adf603b8', asks: ['0x25f28f16', '0x858ef0a6'] },
  { chainId: '1', issuer: 'dinari', at: '0x60b5e7eecb2aee0382db86491b8cffa39347c747', asks: ['0x25f28f16', '0x858ef0a6'] },
];

/** Contracts that make an issuer's tokens and nothing else: the address of each follows from the maker's and its number. */
const FACTORIES: readonly { issuer: string; chains: readonly string[]; at: string }[] = [
  { issuer: 'anchored', chains: ['1', '56', '8453', '42161', '4663'], at: '0x500769f4544c5cc75436a615101f27ff4350469a' },
  { issuer: 'reality', chains: ['42161'], at: '0x3e3d9bab75179713792be8a39c3ec28d135a4130' },
  { issuer: 'dinari', chains: ['42161'], at: '0xb4ca72ea4d072c779254269fd56093d3adf603b8' },
  { issuer: 'dinari', chains: ['1'], at: '0x60b5e7eecb2aee0382db86491b8cffa39347c747' },
  { issuer: 'ondo', chains: ['4663'], at: '0x834932218bc3ccc9fca0c774635f8d093875b3e7' },
];
/** A maker with more than that is none of these. */
const MOST_MADE = 20_000;

/** The wallets that made the tokens of issuers without a factory, by chain (as GoPlus names them). */
const WALLETS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  '1': { '0x8ddda3d1b193862cc6345d7c91c507ce2de86de2': 'ondo', '0xc96fbe547f9cc728dc0a476378fb7bab58069af6': 'dinari', '0x269e944ad9140fc6e21794e8ea71ce1afbfe38c8': 'dinari' },
  '56': {
    '0x8ddda3d1b193862cc6345d7c91c507ce2de86de2': 'ondo',
    '0x64fdaf82d69d5a8ab409331e3042042e8a178d53': 'bstocks',
    '0x026b37994721d877f2882b31fa7cb8728c372e70': 'stove',
    '0x0b35796712976e0457d2f6050bb4466737b9cf60': 'openstocks',
  },
  '8453': {
    '0x21cc8a5fe957a167cb92f12f4e658d755b00be53': 'st0x',
    '0xe2d4a7ff2b7bb9f92ad5d1edd438224c1646733c': 'st0x',
    '0x691accd4c6dc147e3cf983bcbf3198896e794451': 'st0x',
    '0xc4e7263dd870a29f1cfe438d1a7db48547b16888': 'st0x',
    '0x8de14e014402c0677b075a69122f94c0425cc179': 'st0x',
    '0xe044f49a4e341f635622dc88e86919227a1362d5': 'dinari',
  },
  '42161': { '0xe044f49a4e341f635622dc88e86919227a1362d5': 'dinari', '0x269e944ad9140fc6e21794e8ea71ce1afbfe38c8': 'dinari' },
  '43114': { '0x1a39a74b9081747971fafc5ada8a7da3302e3853': 'dinari' },
};

/** The address of the contract an account made as its n-th (CREATE). */
export function createdAddress(maker: string, number: number): string {
  const n = number === 0 ? [0x80] : number < 0x80 ? [number] : number < 0x100 ? [0x81, number] : number < 0x10000 ? [0x82, number >> 8, number & 255] : [0x83, number >> 16, (number >> 8) & 255, number & 255];
  const bytes = new Uint8Array(22 + n.length);
  bytes[0] = 0xc0 + 21 + n.length;
  bytes[1] = 0x94;
  bytes.set(getBytes(maker), 2);
  bytes.set(n, 22);
  return hexlify(keccak_256(bytes).subarray(12));
}

/** Everything the factories of a chain made so far, by address, with the issuer. */
export async function factoryTokens(chainId: string, node: Node): Promise<Map<string, string>> {
  const made = new Map<string, string>();
  for (const { issuer, chains, at } of FACTORIES) {
    if (!chains.includes(chainId)) continue;
    const count = await node.getTransactionCount(at);
    if (count > MOST_MADE) throw new Error(`Die Fabrik von ${issuer} hat ${count} Verträge gemacht, das passt nicht`);
    for (let number = 0; number < count; number++) made.set(createdAddress(at, number), issuer);
  }
  return made;
}

/** The tokens an issuer's own register has, with the issuer; how many got no answer. */
export async function inRegisters(chainId: string, node: Node, tokens: readonly string[], waitMs = 1_500): Promise<{ found: Map<string, string>; mute: number }> {
  const found = new Map<string, string>();
  let mute = 0;
  for (const { issuer, at, asks } of REGISTERS.filter((register) => register.chainId === chainId)) {
    const asked = tokens.flatMap((token) => asks.map((ask) => ({ token, data: `${ask}${token.slice(2).toLowerCase().padStart(64, '0')}` })));
    mute += await inParts(asked, 400, 3, waitMs, async (part) => {
      const answers = decodeAggregate3(await node.call({ to: MULTICALL3, data: aggregate3Data(part.map(({ data }) => ({ to: at, data }))) }), part.length);
      // (a register that has nothing to say is another contract by now)
      if (!answers?.some(({ success }) => success)) throw new Error('unerwartete Antwort');
      part.forEach(({ token }, index) => {
        const { success, returnData } = answers[index]!;
        if (success && /^0x0{63}1$/.test(returnData)) found.set(token, issuer);
      });
    });
  }
  return { found, mute };
}

// ------------------------------------------------------------------ all together

export interface ProvenToken extends NamedToken {
  issuer: string;
  /** What says so. */
  by: 'Rechnung' | 'Fabrik' | 'Register' | 'Ersteller' | 'CoinGecko';
  /** The name to read what it follows from, where the token's own is that of its wrapped form. */
  plain?: { name: string; symbol: string };
}

export interface Witnesses {
  /** Issuer of a token the app knows on this chain (undefined: a coin). */
  issuerOf: (address: string) => string | undefined;
  /** The tokens the app knows on this chain. */
  known: readonly string[];
  /** Backed's arithmetic (scripts/xstocks.ts). */
  xstocks?: XstockMakers;
  /** What Robinhood's factory announced, by address (Robinhood Chain only). */
  robinhood?: ReadonlySet<string>;
  /** Who made a contract, as GoPlus says; undefined where it does not know or does not answer. */
  makerOf?: (chainId: string, address: string) => Promise<string | undefined>;
  /** The issuer in the name CoinGecko gives the contract at this address. */
  coinAt?: (chainId: string, address: string) => string | undefined;
  /** Between two tries of a node that turned one away. */
  waitMs?: number;
}

export interface Findings {
  proven: ProvenToken[];
  /** Made after the blueprint of an issuer, but nobody vouches for them: said in the report, not listed. */
  open: (NamedToken & { issuer: string })[];
  /** So many questions got no answer. */
  mute: number;
}

/** Which of the tokens are those of a known issuer. */
export async function tokensOfIssuers(chainId: string, node: Node, seen: readonly NamedToken[], witnesses: Witnesses): Promise<Findings> {
  const { issuerOf, known, xstocks, robinhood, makerOf, coinAt, waitMs = 1_500 } = witnesses;
  const proven = new Map<string, ProvenToken>();
  const add = (token: NamedToken, issuer: string, by: ProvenToken['by'], plain?: NamedToken) => {
    if (!proven.has(token.address)) proven.set(token.address, { ...token, issuer, by, ...(plain ? { plain: { name: plain.name, symbol: plain.symbol } } : {}) });
  };
  const byAddress = new Map(seen.map((token) => [token.address, token]));
  let mute = 0;
  const lost = (count: number) => () => void (mute += count);
  const [plans, own] = await Promise.all([blueprintsOf(node, seen.map(({ address }) => address), waitMs), blueprintsOf(node, known, waitMs)]);
  mute += seen.length - plans.size + (known.length - own.size);

  for (const token of seen) {
    if (chainId === COINBASE_CHAIN && coinbaseTokenNumber(token.address) !== undefined) add(token, 'coinbase', 'Rechnung');
    if (robinhood?.has(token.address)) add(token, 'robinhood', 'Fabrik');
  }
  // (hundreds only bear the name; Backed's own all have a blueprint, and the arithmetic takes a third of a second each)
  const drawn = seen.filter(({ address }) => Object.keys(plans.get(address) ?? {}).length > 0);
  if (xstocks) await genuineXstocks(node, xstocks, drawn).then((list) => list.forEach((token) => add(byAddress.get(token.address)!, 'xstocks', 'Rechnung', token.inside)), lost(1));
  await factoryTokens(chainId, node).then((made) => seen.forEach((token) => made.has(token.address) && add(token, made.get(token.address)!, 'Fabrik')), lost(1));
  const register = await inRegisters(chainId, node, seen.filter(({ address }) => !proven.has(address)).map(({ address }) => address), waitMs);
  mute += register.mute;
  for (const [address, issuer] of register.found) add(byAddress.get(address)!, issuer, 'Register');

  // the others: whom to ask, says the blueprint
  const rest = seen.filter(({ address }) => !proven.has(address));
  const owners = blueprintOwners(chainId, own, issuerOf);
  const open: Findings['open'] = [];
  for (const token of rest) {
    const plan = plans.get(token.address);
    const issuer = plan && owners.get(plan.beacon ?? plan.logic ?? '');
    if (issuer) {
      const maker = (await makerOf?.(chainId, token.address))?.toLowerCase();
      if (maker && WALLETS[chainId]?.[maker] === issuer) {
        add(token, issuer, 'Ersteller');
        continue;
      }
    }
    const named = coinAt?.(chainId, token.address);
    if (named && (!issuer || named === issuer)) add(token, named, 'CoinGecko');
    else if (issuer) open.push({ ...token, issuer });
  }
  return { proven: [...proven.values()], open, mute };
}

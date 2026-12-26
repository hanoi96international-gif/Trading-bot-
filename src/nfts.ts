// NFTs of the wallet, without network and page: what an explorer's list of transfers names, where the data and the
// picture of one lie, and which ones are money in disguise (positions, locked tokens) or bait. An explorer only hints
// at what may be there; whether the wallet really holds it is asked on the chain (src/app/nft-book.ts).
import { getAddress, isAddress } from 'ethers';
import { DEX_IDS, dexChainIds, dexContracts } from './dexes.ts';
import { plainLine } from './readable.ts';

/** How it is held: '721' one of a kind, '1155' in any number; on Solana as a token, a Core asset, or in a tree. */
export type NftKind = '721' | '1155' | 'spl' | 'programmable' | 'core' | 'compressed';

export interface Nft {
  chainId: string;
  /** EVM: the contract; Solana: the mint or the asset's address. */
  contract: string;
  /** EVM: its number; Solana: ''. */
  id: string;
  kind: NftKind;
  /** The collection's name and symbol, cleaned (cleanName). */
  collection?: string;
  symbol?: string;
  /** Its own name, where the list already has it (Solana). */
  name?: string;
  /** How many (ERC-1155). */
  amount?: string;
  /** Data of it as the chain keeps it: where they lie (Solana's list names them, on the EVM chains asked on opening). */
  uri?: string;
  description?: string;
  image?: string;
  /** It cannot be moved now (Solana: frozen). */
  frozen?: boolean;
}

export const nftKey = (nft: Pick<Nft, 'chainId' | 'contract' | 'id'>): string => `${nft.chainId}:${/^0x/.test(nft.contract) ? nft.contract.toLowerCase() : nft.contract}:${nft.id}`;

// ------------------------------------------------------------------ the explorer's list

/** Routescan speaks Etherscan's language for many chains, without a key: 2 questions per second, 10,000 a day. */
export const ROUTESCAN = 'https://api.routescan.io';
export const TRANSFERS_PER_PAGE = 500;

export function transfersUrl(chainId: string, kind: '721' | '1155', address: string, page: number): string {
  const action = kind === '721' ? 'tokennfttx' : 'token1155tx';
  return `${ROUTESCAN}/v2/network/mainnet/evm/${chainId}/etherscan/api?module=account&action=${action}&address=${address}&page=${page}&offset=${TRANSFERS_PER_PAGE}&sort=desc`;
}

/** The explorer does not know this chain. */
export class UnknownChainError extends Error {}

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** NFTs that came to the wallet, the newest first, each once. Throws what the explorer says when it has no list. */
export function parseTransfers(body: string, chainId: string, kind: '721' | '1155', me: string): { nfts: Nft[]; count: number } {
  let json: { status?: unknown; message?: unknown; result?: unknown; error?: unknown };
  try {
    json = JSON.parse(body) as typeof json;
  } catch {
    throw new Error('unlesbare Antwort');
  }
  if (!Array.isArray(json?.result)) {
    const said = [text(json?.message), text(json?.result), text(json?.error)].filter(Boolean).join(': ');
    if (/no (?:transactions|records|token transfers|transfers) found/i.test(said)) return { nfts: [], count: 0 };
    if (/chain|network/i.test(said) && /not (?:found|supported|available)|unsupported|unknown|invalid/i.test(said)) throw new UnknownChainError(said);
    throw new Error(said.slice(0, 120) || 'unerwartete Antwort');
  }
  const found = new Map<string, Nft>();
  const mine = me.toLowerCase();
  for (const entry of json.result as Record<string, unknown>[]) {
    const contract = text(entry?.contractAddress);
    const id = text(entry?.tokenID);
    if (text(entry?.to).toLowerCase() !== mine || !isAddress(contract) || !/^\d{1,78}$/.test(id)) continue;
    const nft: Nft = { chainId, contract: getAddress(contract), id, kind, ...named(text(entry.tokenName), text(entry.tokenSymbol)) };
    if (!found.has(nftKey(nft))) found.set(nftKey(nft), nft);
  }
  return { nfts: [...found.values()], count: json.result.length };
}

/** Name and symbol of a collection for the page (whoever made the contract wrote them). */
export function named(name: string, symbol: string): Pick<Nft, 'collection' | 'symbol'> {
  const [collection, short] = [cleanName(name), cleanName(symbol, 24)];
  return { ...(collection ? { collection } : {}), ...(short ? { symbol: short } : {}) };
}

/** A name on one line, without signs that hide or turn text. */
export function cleanName(name: string, max = 60): string | undefined {
  const clean = plainLine(name).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean || undefined;
}

// ------------------------------------------------------------------ what it is

let managers: Set<string> | undefined;

/** The contracts of the DEXes whose NFTs are positions. */
function positionManagers(): Set<string> {
  if (!managers) {
    managers = new Set(DEX_IDS.flatMap((dex) => dexChainIds(dex).map((chainId) => `${chainId}:${dexContracts(dex, chainId)!.positionManager.toLowerCase()}`)));
  }
  return managers;
}

/** (sold on a market, called so by its DEX: "Uniswap V3 Positions NFT-V1", "AERO-CL-POS", "UNI-V4-POSM") */
const POSITION_NAME = /\bpositions? nft\b|\bnft[- ]positions?\b|(?:^|-)posm?(?:$|-)|\b(?:v3|v4|cl|clmm|dlmm|damm|whirlpool|slipstream|liquidity)\b.*\bpositions?\b|\bconcentrated liquidity\b/i;

/** A liquidity position: money lies in it, so the app does not give it away as a picture. */
export function isPosition(nft: Pick<Nft, 'chainId' | 'contract' | 'collection' | 'symbol' | 'name'>): boolean {
  return positionManagers().has(`${nft.chainId}:${nft.contract.toLowerCase()}`) || [nft.collection, nft.symbol, nft.name].some((name) => name !== undefined && POSITION_NAME.test(name));
}

/** Locked tokens as an NFT (veAERO and the like): whoever gets it gets them. */
export function isLock(nft: Pick<Nft, 'collection' | 'symbol'>): boolean {
  return [nft.collection, nft.symbol].some((name) => name !== undefined && (/^ve[A-Z]/.test(name) || /\bvote[- ]?escrow/i.test(name)));
}

const BAIT = /\b(?:claim|airdrop|giveaway|gift ?card|voucher|reward|redeem|whitelist|visit|eligible|winner|bonus|free mint)\b|\d\s?\$|\$\s?\d/i;
const WEB = /(?:https?:|www\.|\b[a-z0-9-]{2,}\.(?:com|net|org|io|xyz|app|pro|site|online|live|gift|fi|finance|claims?|cc|top|info|me|ru|dev|vip|club|shop|fun|network|events?|link|website|space|lol)\b)/i;

/** Sent unasked to lure the owner to a page: names an address, a reward, or hides letters of another alphabet. */
export function looksLikeBait(nft: Pick<Nft, 'collection' | 'symbol' | 'name'>, description = ''): boolean {
  const names = [nft.collection, nft.symbol, nft.name].filter((name) => name !== undefined).join(' \n ');
  const mixed = /[a-z]/i.test(names) && /[Ѐ-ӿͰ-Ͽ]/.test(names);
  return mixed || BAIT.test(names) || WEB.test(names) || (/\b(?:claim|airdrop|reward|redeem|eligible)\b/i.test(description) && WEB.test(description));
}

// ------------------------------------------------------------------ where its data lie

/** The public gateways the app reads: ipfs.io serves no apps any more since 21.09.2026. */
export const IPFS_GATEWAY = 'https://ipfs.filebase.io/ipfs/';
export const ARWEAVE_GATEWAY = 'https://arweave.net/';

export type NftSource =
  /** Lies on the chain itself. */
  | { kind: 'data'; type: string; body: string; url: string }
  /** On IPFS or Arweave: read over a gateway that learns only which picture, not whose. */
  | { kind: 'gateway'; url: string }
  /** On a server of the collection: it would learn that this wallet looks at it, so the app leaves it to the browser. */
  | { kind: 'foreign'; url: string; host: string };

const CID = '(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,})';
const PATH = '(?:\\/[^?#\\s]*)?';

/** Where the data of an NFT or its picture lie; undefined for anything the app does not open. */
export function nftSource(uri: string | undefined): NftSource | undefined {
  const address = uri?.trim();
  if (!address) return undefined;
  if (/^data:/i.test(address)) return dataSource(address);
  if (address.length > 2000) return undefined;
  // (written by hand into many contracts: file names with spaces and "#5")
  const bare = new RegExp(`^(?:ipfs:\\/\\/(?:ipfs\\/)?)?(${CID}(?:\\/[^?]*)?)$`).exec(address);
  if (bare) return { kind: 'gateway', url: IPFS_GATEWAY + safePath(bare[1]!) };
  const arweave = /^ar:\/\/([\w-]{43}(?:\/[^?#\s]*)?)$/.exec(address);
  if (arweave) return { kind: 'gateway', url: ARWEAVE_GATEWAY + safePath(arweave[1]!) };
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  // a gateway of someone else: the same file over the one of the app
  const inPath = new RegExp(`^\\/ipfs\\/(${CID}${PATH})$`).exec(url.pathname);
  if (inPath) return { kind: 'gateway', url: IPFS_GATEWAY + safePath(inPath[1]!) };
  const inHost = new RegExp(`^(${CID})\\.ipfs\\.`).exec(url.hostname);
  if (inHost) return { kind: 'gateway', url: IPFS_GATEWAY + safePath(`${inHost[1]}${url.pathname === '/' ? '' : url.pathname}`) };
  if (/^(?:[a-z0-9-]+\.)?arweave\.net$/.test(url.hostname) && /^\/[\w-]{43}(?:\/|$)/.test(url.pathname)) return { kind: 'gateway', url: ARWEAVE_GATEWAY + safePath(url.pathname.slice(1)) };
  // (a name on this phone or in the home network is no place of a picture)
  if (!/\.[a-z]{2,}$/i.test(url.hostname) || url.username || url.port) return undefined;
  url.protocol = 'https:';
  return { kind: 'foreign', url: url.href, host: url.hostname };
}

/** The path of a file, encoded once ("1.png", "Ape #5.png"). */
function safePath(path: string): string {
  return path
    .split('/')
    .map((part) => {
      let plain = part;
      try {
        plain = decodeURIComponent(part);
      } catch {
        // a lone percent sign
      }
      return encodeURIComponent(plain);
    })
    .filter((part) => part !== '..' && part !== '.')
    .join('/');
}

/** Largest picture or text the app takes from the chain itself. */
const MAX_DATA = 2_000_000;

function dataSource(address: string): NftSource | undefined {
  if (address.length > MAX_DATA) return undefined;
  const parts = /^data:([\w.+/-]*)((?:;[\w=.+-]+)*),([\s\S]*)$/i.exec(address);
  if (!parts) return undefined;
  const type = (parts[1] || 'text/plain').toLowerCase();
  let body = parts[3]!;
  try {
    if (/;base64$/i.test(parts[2]!)) body = new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
    else body = percentText(body);
  } catch {
    return undefined;
  }
  return { kind: 'data', type, body, url: address };
}

/** (many contracts write their JSON or SVG as it is: a "%" in it is then a percent sign) */
function percentText(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** ERC-1155 names one address for all: {id} stands for the number in 64 hex digits. */
export function uriOf(template: string, id: string): string {
  return /\{id\}/i.test(template) ? template.replace(/\{id\}/gi, BigInt(id).toString(16).padStart(64, '0')) : template;
}

export interface NftData {
  name?: string;
  description?: string;
  image?: string;
  traits: { type: string; value: string }[];
  /** Its data lie on a server of the collection (its name): the app did not ask there. */
  elsewhere?: string;
}

const MAX_TEXT = 600;
const MAX_TRAITS = 24;

/** The JSON of an NFT. Its links to pages are left out on purpose: that is where bait leads. */
export function parseNftData(body: string): NftData | undefined {
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
  const line = (value: unknown, max: number) => cleanName(text(value), max);
  const drawn = text(json.image_data).trim();
  const image = [json.image, json.image_url, json.imageUrl].map(text).find((value) => value.trim()) ?? (/^<svg/i.test(drawn) ? `data:image/svg+xml;utf8,${encodeURIComponent(drawn)}` : drawn || undefined);
  const traits = (Array.isArray(json.attributes) ? json.attributes : [])
    .flatMap((entry: unknown) => {
      const trait = entry as { trait_type?: unknown; value?: unknown } | null;
      const value = line(trait?.value, 80);
      return value ? [{ type: line(trait?.trait_type, 40) ?? '', value }] : [];
    })
    .slice(0, MAX_TRAITS);
  const [name, description] = [line(json.name, 80), line(json.description, MAX_TEXT)];
  return { ...(name ? { name } : {}), ...(description ? { description } : {}), ...(image ? { image } : {}), traits };
}

/** What stands under a picture: its name, else its collection with the number. */
export function nftTitle(nft: Nft, data?: NftData): string {
  const own = data?.name ?? nft.name;
  if (own) return own;
  const number = nft.id ? ` #${nft.id.length > 10 ? `${nft.id.slice(0, 5)}…${nft.id.slice(-3)}` : nft.id}` : '';
  return `${nft.collection ?? nft.symbol ?? 'NFT'}${number}`;
}

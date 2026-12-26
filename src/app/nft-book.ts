// The NFTs of the EVM accounts. An explorer (Routescan, no key) names what ever came to an address; what of it is still
// there the chain says. Kept on the phone, so the list opens at once and stays while the explorer is silent. Data and
// pictures are read when the user looks at one, only from the chain, IPFS and Arweave (src/nfts.ts).
import { Contract, getAddress, isAddress } from 'ethers';
import { isDefinite } from '../apr.ts';
import { isNoAnswer } from '../chain.ts';
import { SOLANA_RELAY_ID, chainLabel } from '../chains.ts';
import { TRANSFERS_PER_PAGE, type Nft, type NftData, UnknownChainError, named, nftKey, nftSource, parseNftData, parseTransfers, transfersUrl, uriOf } from '../nfts.ts';
import { isPlain, savedEntries } from '../saved.ts';
import { isSolanaAddress } from '../solana/base.ts';
import { sleep } from '../timers.ts';
import type { Requester } from './aggregator.ts';
import type { KeyValueStorage } from './platform.ts';
import type { SolanaWallet } from './solana-wallet.ts';
import type { WalletHome } from './wallet-home.ts';

const LIST_KEY = 'nfts';
const OWN_KEY = 'nftsVonHand';
const DATA_KEY = 'nftDaten';
/** Kept per account, of data in all, and looked at per chain (a much used address gets hundreds of gifts). */
const KEEP = 400;
const KEEP_DATA = 300;
const PER_CHAIN = 1000;
const MAX_PAGES = 4;
/** Two questions per second are free. */
const PACE_MS = 600;
const BUSY_MS = 3000;
const TIMEOUT_MS = 20_000;
/** So long a list is taken as it is. */
const FRESH_MS = 10 * 60_000;
const CHUNK = 60;
/** Largest text of a picture on the chain that is kept over a restart. */
const KEEP_IMAGE = 4000;

const NFT_READS = [
  'function ownerOf(uint256 id) view returns (address)',
  'function balanceOf(address owner, uint256 id) view returns (uint256)',
  'function tokenURI(uint256 id) view returns (string)',
  'function uri(uint256 id) view returns (string)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function supportsInterface(bytes4 id) view returns (bool)',
];

export class NftError extends Error {}

export interface NftList {
  items: Nft[];
  /** When it was read last as a whole. */
  at?: number;
  /** Chains whose explorer or node did not answer: there may be more. */
  silent: string[];
  /** Chains the explorer does not know. */
  unknown: string[];
  /** The explorer has too much to do for this connection. */
  busy?: boolean;
  /** The account has more than were read (Solana). */
  more?: boolean;
}

export interface NftBookHooks {
  request?: Requester;
  storage: KeyValueStorage;
  /** Chains to look at, the ones with money of the account first. */
  chains(address: string): string[];
  changed(): void;
}

const EMPTY: NftList = Object.freeze({ items: [], silent: [], unknown: [] });

export class NftBook {
  private readonly lists = new Map<string, NftList>();
  private readonly data = new Map<string, NftData>();
  private readonly asking = new Map<string, Promise<NftData>>();
  private reading?: { address: string; chain: string; done: Promise<void> };
  private readonly solana = new Map<string, Promise<void>>();
  private askedAt = 0;

  constructor(private readonly hooks: NftBookHooks) {
    const saved = this.saved(LIST_KEY);
    if (isPlain(saved)) {
      for (const [address, list] of Object.entries(saved)) {
        if (isPlain(list) && Array.isArray(list.items)) this.lists.set(address, { ...EMPTY, items: savedNfts(list.items), ...(typeof list.at === 'number' ? { at: list.at } : {}) });
      }
    }
    const data = this.saved(DATA_KEY);
    if (isPlain(data)) for (const [key, entry] of Object.entries(data)) if (isPlain(entry) && Array.isArray(entry.traits)) this.data.set(key, entry as unknown as NftData);
  }

  /** What is known now. */
  of(address: string): NftList {
    return this.lists.get(address) ?? EMPTY;
  }

  /** The chain that is looked at now (undefined: nothing is read for this account). */
  readingOf(address: string): string | undefined {
    if (this.solana.has(address)) return chainLabel(SOLANA_RELAY_ID);
    return this.reading?.address === address ? this.reading.chain : undefined;
  }

  /** The NFTs of the Solana wallet, all from one node. */
  readSolana(wallet: SolanaWallet, force = false): Promise<void> {
    const { address } = wallet;
    const known = this.of(address);
    if (!force && known.at !== undefined && Date.now() - known.at < FRESH_MS && !known.silent.length) return Promise.resolve();
    let job = this.solana.get(address);
    if (!job) {
      job = wallet
        .nfts()
        .then(
          ({ nfts, more }) => void this.lists.set(address, { ...EMPTY, items: nfts, at: Date.now(), ...(more ? { more } : {}) }),
          () => void this.lists.set(address, { ...known, silent: [SOLANA_RELAY_ID] }),
        )
        .finally(() => {
          this.solana.delete(address);
          this.save();
          this.hooks.changed();
        });
      this.solana.set(address, job);
    }
    return job;
  }

  /** Reads the list anew unless it is fresh; one account at a time. */
  async read(wallet: WalletHome, address: string, force = false): Promise<void> {
    while (this.reading) {
      if (this.reading.address === address) return this.reading.done;
      await this.reading.done;
    }
    const known = this.of(address);
    if (!force && known.at !== undefined && Date.now() - known.at < FRESH_MS && !known.busy) return;
    const reading = { address, chain: '', done: Promise.resolve() };
    this.reading = reading;
    reading.done = this.readAll(wallet, address, (chain) => {
      reading.chain = chain;
      this.hooks.changed();
    }).finally(() => {
      this.reading = undefined;
      this.save();
      this.hooks.changed();
    });
    return reading.done;
  }

  private async readAll(wallet: WalletHome, address: string, step: (chain: string) => void): Promise<void> {
    const list: NftList = { items: [...this.of(address).items], silent: [], unknown: [] };
    this.lists.set(address, list);
    const own = this.byHand();
    const chains = [...new Set([...this.hooks.chains(address), ...own.map((nft) => nft.chainId), ...list.items.map((nft) => nft.chainId)])];
    // what is known stands there at once, checked again while the explorer is asked
    for (const chainId of chains) {
      step(chainLabel(chainId));
      const candidates = new Map<string, Nft>();
      let silent = false;
      for (const kind of ['721', '1155'] as const) {
        if (list.busy) {
          silent = true;
          break;
        }
        try {
          for (const nft of await this.transfers(chainId, kind, address)) candidates.set(nftKey(nft), nft);
        } catch (error) {
          if (error instanceof UnknownChainError) {
            list.unknown.push(chainId);
            break;
          }
          if (error instanceof BusyError) list.busy = true;
          silent = true;
        }
      }
      const known = list.items.filter((nft) => nft.chainId === chainId);
      for (const nft of [...known, ...own.filter((entry) => entry.chainId === chainId)]) if (!candidates.has(nftKey(nft))) candidates.set(nftKey(nft), nft);
      const before = new Set(known.map(nftKey));
      const { held, unsure } = await this.held(wallet, address, [...candidates.values()].slice(0, PER_CHAIN), before);
      list.items = [...list.items.filter((nft) => nft.chainId !== chainId), ...held];
      if (silent || unsure) list.silent.push(chainId);
    }
    list.at = Date.now();
  }

  /** What came to the address on a chain, from the explorer. */
  private async transfers(chainId: string, kind: '721' | '1155', address: string): Promise<Nft[]> {
    const out = new Map<string, Nft>();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { nfts, count } = parseTransfers(await this.explorer(transfersUrl(chainId, kind, address, page)), chainId, kind, address);
      for (const nft of nfts) if (!out.has(nftKey(nft))) out.set(nftKey(nft), nft);
      if (count < TRANSFERS_PER_PAGE) break;
    }
    return [...out.values()];
  }

  private async explorer(url: string): Promise<string> {
    if (!this.hooks.request) throw new NftError('Diese App-Version kann den Explorer nicht fragen. Bitte die App aktualisieren.');
    for (let attempt = 0; ; attempt++) {
      const wait = this.askedAt + PACE_MS - Date.now();
      if (wait > 0) await sleep(wait);
      this.askedAt = Date.now();
      const response = await this.hooks.request({ method: 'GET', url }, TIMEOUT_MS);
      if (response.status === 429) {
        if (attempt >= 1) throw new BusyError('zu viele Anfragen');
        await sleep(BUSY_MS);
        continue;
      }
      if (response.status === 404) throw new UnknownChainError(response.body.slice(0, 80));
      if (response.status !== 200) throw new NftError(`HTTP ${response.status}`);
      return response.body;
    }
  }

  /** Which of them the account holds now. `before`: known ones stay when the node is silent, new ones wait. */
  private async held(wallet: WalletHome, address: string, nfts: Nft[], before: ReadonlySet<string>): Promise<{ held: Nft[]; unsure: boolean }> {
    const held: Nft[] = [];
    let unsure = false;
    for (let from = 0; from < nfts.length; from += CHUNK) {
      const part = nfts.slice(from, from + CHUNK);
      const answers = await Promise.all(part.map((nft) => amountOf(wallet, nft, address).catch((error: unknown) => (isDefinite(error) ? 0n : undefined))));
      part.forEach((nft, i) => {
        const amount = answers[i];
        if (amount === undefined) {
          unsure = true;
          if (before.has(nftKey(nft))) held.push(nft);
        } else if (amount > 0n) held.push(nft.kind === '1155' ? { ...nft, amount: amount.toString() } : nft);
      });
    }
    return { held, unsure };
  }

  /** One the explorer does not name: looked up by its contract and number, and kept. */
  async add(wallet: WalletHome, address: string, chainId: string, contract: string, id: string): Promise<Nft> {
    if (!isAddress(contract.trim())) throw new NftError('Das ist keine Adresse (0x und 40 Zeichen).');
    const number = id.trim().replace(/^#/, '');
    if (!/^\d{1,78}$/.test(number)) throw new NftError('Die Nummer des NFTs besteht nur aus Ziffern.');
    const nft: Nft = { chainId, contract: getAddress(contract.trim()), id: BigInt(number).toString(), kind: '721' };
    const read = new Contract(nft.contract, NFT_READS, wallet.provider(chainId));
    const unlessSilent = <T>(fallback: T) => (error: unknown): T => {
      if (!isNoAnswer(error)) return fallback;
      throw new NftError(`${chainLabel(chainId)} antwortet gerade nicht. Bitte gleich noch einmal.`);
    };
    if (await (read.supportsInterface('0xd9b67a26') as Promise<boolean>).catch(unlessSilent(false))) nft.kind = '1155';
    const amount = await amountOf(wallet, nft, address).catch(unlessSilent(0n));
    if (amount <= 0n) throw new NftError(`Dieses NFT liegt auf ${chainLabel(chainId)} nicht in diesem Konto.`);
    const [name, symbol] = await Promise.all([(read.name() as Promise<string>).catch(() => ''), (read.symbol() as Promise<string>).catch(() => '')]);
    Object.assign(nft, named(name, symbol), nft.kind === '1155' ? { amount: amount.toString() } : {});
    const list = this.lists.get(address) ?? { ...EMPTY };
    this.lists.set(address, { ...list, items: [nft, ...list.items.filter((entry) => nftKey(entry) !== nftKey(nft))] });
    this.hooks.storage.set(OWN_KEY, JSON.stringify([nft, ...this.byHand().filter((entry) => nftKey(entry) !== nftKey(nft))].slice(0, KEEP)));
    this.save();
    this.hooks.changed();
    return nft;
  }

  /** It was sent: out of the list, before the next reading. */
  sent(address: string, nft: Nft, amount: bigint): void {
    const list = this.lists.get(address);
    if (!list) return;
    const left = nft.amount === undefined ? 0n : BigInt(nft.amount) - amount;
    list.items = list.items.flatMap((entry) => (nftKey(entry) !== nftKey(nft) ? [entry] : left > 0n ? [{ ...entry, amount: left.toString() }] : []));
    this.save();
    this.hooks.changed();
  }

  /** Name, text and picture as far as they are known. */
  known(nft: Nft): NftData | undefined {
    return this.data.get(nftKey(nft));
  }

  /** Name, text and picture; throws while neither the chain nor the gateway answers. */
  look(nft: Nft, wallet?: WalletHome): Promise<NftData> {
    const key = nftKey(nft);
    const known = this.data.get(key);
    if (known) return Promise.resolve(known);
    let job = this.asking.get(key);
    if (!job) {
      job = this.lookUp(nft, wallet)
        .then((data) => {
          this.data.set(key, data);
          this.saveData();
          return data;
        })
        .finally(() => this.asking.delete(key));
      this.asking.set(key, job);
    }
    return job;
  }

  private async lookUp(nft: Nft, wallet?: WalletHome): Promise<NftData> {
    const listed: NftData = { traits: [], ...(nft.name ? { name: nft.name } : {}), ...(nft.description ? { description: nft.description } : {}), ...(nft.image ? { image: nft.image } : {}) };
    // (Solana's list brings the picture along)
    if (nft.image) return listed;
    let uri = nft.uri;
    if (uri === undefined && wallet && /^0x/.test(nft.contract)) {
      const read = new Contract(nft.contract, NFT_READS, wallet.provider(nft.chainId));
      try {
        uri = uriOf(String(await (nft.kind === '1155' ? read.uri(nft.id) : read.tokenURI(nft.id))), nft.id);
      } catch (error) {
        if (!isDefinite(error)) throw error;
      }
    }
    const source = nftSource(uri);
    if (!source) return listed;
    if (source.kind === 'foreign') return { ...listed, elsewhere: source.host };
    if (source.kind === 'data') return /^image\//.test(source.type) ? { ...listed, image: source.url } : { ...listed, ...parseNftData(source.body) };
    if (!this.hooks.request) return listed;
    // (asked for JSON, Arweave writes where the file lies into its answer instead of sending on: 26.12.2026)
    const ask = { method: 'GET' as const, url: source.url, headers: { accept: '*/*' } };
    let response = await this.hooks.request(ask, TIMEOUT_MS);
    if (response.status === 429) {
      await sleep(BUSY_MS);
      response = await this.hooks.request(ask, TIMEOUT_MS);
    }
    if (response.status !== 200) throw new NftError(`HTTP ${response.status}`);
    // some contracts name the picture itself
    return { ...listed, ...(parseNftData(response.body) ?? { image: uri! }) };
  }

  private byHand(): Nft[] {
    return savedNfts(this.saved(OWN_KEY));
  }

  private saved(key: string): unknown {
    try {
      return JSON.parse(this.hooks.storage.get(key) ?? 'null');
    } catch {
      return undefined;
    }
  }

  private save(): void {
    // (texts and large pictures come again with the next reading)
    const slim = ({ description: _, image, ...nft }: Nft): Nft => (image && image.length <= KEEP_IMAGE ? { ...nft, image } : nft);
    this.hooks.storage.set(LIST_KEY, JSON.stringify(Object.fromEntries([...this.lists].map(([address, { items, at }]) => [address, { items: items.slice(0, KEEP).map(slim), at }]))));
  }

  private saveData(): void {
    const entries = [...this.data].slice(-KEEP_DATA).filter(([, data]) => (data.image?.length ?? 0) <= KEEP_IMAGE);
    this.hooks.storage.set(DATA_KEY, JSON.stringify(Object.fromEntries(entries)));
  }
}

class BusyError extends NftError {}

const savedNfts = (value: unknown): Nft[] => savedEntries<Nft>(value, { chainId: 'string', contract: 'string', id: 'string', kind: 'string' }).filter((nft) => (nft.chainId === SOLANA_RELAY_ID ? isSolanaAddress(nft.contract) : isAddress(nft.contract) && /^\d+$/.test(nft.id)));

async function amountOf(wallet: WalletHome, nft: Nft, address: string): Promise<bigint> {
  const read = new Contract(nft.contract, NFT_READS, wallet.provider(nft.chainId));
  if (nft.kind === '1155') return (await read.balanceOf(address, nft.id)) as bigint;
  return getAddress((await read.ownerOf(nft.id)) as string) === getAddress(address) ? 1n : 0n;
}

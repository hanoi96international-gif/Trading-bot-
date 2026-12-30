// The wallet part of the app: balances on all chains, and sending coins or tokens to another address. Every
// transfer is shown in full and confirmed by the user (and, with the app lock, by fingerprint or PIN) before it
// is signed.
import { AmountError, tokenText, typedAmount } from '../numbers.ts';
import { tokenName } from '../readable.ts';
import { Contract, Signature, Transaction, ZeroAddress, formatUnits, getAddress, isAddress, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { ERC20_ABI } from '../abis.ts';
import { contractSaysNo, isDefinite } from '../apr.ts';
import { TRANSFER_TOPIC, broadcast, fasterFees, nextNonce, revertMeaning } from '../chain.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { dexAdapter, factoryOf } from '../dex-adapter.ts';
import { type DexId, dexContracts } from '../dexes.ts';
import type { MarketPrice } from '../market-price.ts';
import { isPosition } from '../nfts.ts';
import { PriceOracle, type PriceSource, factoryContract, knownStables, knownTokens } from '../prices.ts';
import { sleep } from '../timers.ts';
import { listedTokens } from '../token-list.ts';
import { trustedToken } from '../fund-tokens.ts';
import type { WalletSigner } from './accounts.ts';
import { type PostFn, PostRpcProvider } from './platform.ts';
import { type AppSettings, type ContractSettings, pastRpcOf, privateRouteFor, publicRpcsOnly, rpcFallbacksOf, rpcUrlOf } from './settings.ts';

/**
 * Chains where Aero's pools are deep enough for prices; elsewhere the wallet also asks Uniswap, PancakeSwap, Pharaoh,
 * Blackhole, Thena, KittenSwap, Hybra and up. (their reward tokens BLACK, THE, KITTEN, HYBR and UP trade mostly there).
 */
const AERO_MARKETS = new Set(['8453', '10']);
const PRICE_DEX_IDS: readonly DexId[] = [
  'uniswap-v3',
  'pancake-v3',
  'pharaoh-v3',
  'blackhole-clmm',
  'thena-integral',
  'up',
  'fluxion',
  'project-x',
  'hyperswap-v3',
  'ramses-v3',
  'nest-cl',
  'kittenswap',
  'hybra',
  'supernova-cl',
  'alandale',
];
const aeroKeys = async (factory: Contract): Promise<number[]> => ((await factory.tickSpacings()) as bigint[]).map(Number);
/**
 * How long the wallet looks only at the tokens of the token list it held, before it looks at all of them again (a
 * few hundred balances a chain, read in bundles of 50).
 */
const LIST_LOOK_MS = 15 * 60_000;

export interface WalletToken {
  chainId: string;
  /** Contract of the token; undefined for the coin the chain pays gas in. */
  address?: string;
  symbol: string;
  decimals: number;
  amount: bigint;
  /** Dollar value, if a price is known. */
  usd?: number;
  /** `usd` is by an old price, of this time (nobody names one now). */
  pricedAt?: number;
}

export interface WalletBalances {
  /** Tokens with a balance, the most valuable first. */
  tokens: WalletToken[];
  totalUsd: number;
  /** Oldest price in the total, when some are from before. */
  pricedAt?: number;
  /** Chains that could not be read (names). */
  failed: string[];
  /** Ids of those that were read. */
  read: string[];
  /**
   * Which tokens were asked for ("chain:address", lower case): `answered` also those with nothing in the wallet, `silent`
   * those whose balance did not come (they are in `tokens` with what they held before, if that is known). `allAt`: when
   * the whole token list was last asked for, by chain; between those looks only the tokens held then are.
   */
  looked?: { answered: Set<string>; silent: Set<string>; allAt: Map<string, number> };
  updatedAt: number;
}

/**
 * The sum as it may be shown. Without a price for anything that is held there is none: "0,00 $" over a full wallet is a
 * wrong number. `without` names what the sum leaves out, for lack of a price ("ETH (Base)").
 */
export function shownTotal(balances: WalletBalances, isHidden: (token: WalletToken) => boolean = () => false): { usd?: number; without: string[] } {
  const held = balances.tokens.filter((token) => token.amount > 0n);
  const priced = held.some((token) => token.usd !== undefined);
  return {
    ...(priced || !held.length ? { usd: balances.totalUsd } : {}),
    without: held.filter((token) => token.usd === undefined && !isHidden(token)).map((token) => `${token.symbol} (${chainLabel(token.chainId)})`),
  };
}

/** The line under a sum about what it leaves out; empty when it is whole. */
export function withoutText(without: readonly string[]): string {
  if (!without.length) return '';
  const more = without.length - 3;
  return `Nicht in der Summe, weil gerade kein Kurs da ist: ${without.slice(0, 3).join(', ')}${more > 0 ? ` und ${more} weitere` : ''}.`;
}

export interface SendRequest {
  chainId: string;
  /** Token contract, or undefined for the gas coin. */
  token?: string;
  to: string;
  /** Amount in whole tokens, as typed ("0,5" or "0.5"). */
  amount: string;
}

export interface SendPlan {
  chainId: string;
  token?: string;
  symbol: string;
  decimals: number;
  to: string;
  amount: bigint;
  gasLimit: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  /** Lines for the confirmation: what is sent where, and the highest gas cost. */
  lines: string[];
  warnings: string[];
  /** What is sent, in words, and the call that does it (an NFT; `token` is its contract then). */
  what?: string;
  data?: string;
}

/** An NFT to be sent: how many of it only where there can be more than one (ERC-1155). */
export interface NftSendRequest {
  chainId: string;
  contract: string;
  id: string;
  kind: '721' | '1155';
  title: string;
  collection?: string;
  symbol?: string;
  to: string;
  amount?: string;
}

export class SendError extends Error {}

interface Hooks {
  /** Who signs: the bot's engine, or a further account of the wallet (src/app/accounts.ts). */
  engine(): WalletSigner | undefined;
  settings: AppSettings;
  contracts: ContractSettings;
  post: PostFn;
  /** The market's prices for tokens the pools of the chain do not price (DexScreener); without it only pools do. */
  market?(chainId: string): MarketPrice | undefined;
  /** Keeps the last prices over a restart. */
  storage?: { get(key: string): string | undefined; set(key: string, value: string): void };
}

const LAST_PRICES_KEY = 'letzteKurse';
const LAST_PRICES_MAX = 200;
const PLAIN_GAS = 21_000n;
/** Stands for a receiver that is not typed yet. */
const NOBODY = '0x000000000000000000000000000000000000dEaD';
export const OWN_TOKENS_KEY = 'eigeneToken';
/** Per chain: each costs a read at every look. */
const OWN_TOKENS_MAX = 60;
/** "No token at this address" is believed for this long. */
const NO_TOKEN_MS = 30 * 60_000;
/** Transactions looked up for one search of transfers. */
const RECEIVED_MAX = 25;
/** A balance that did not come is asked for again after this. */
const ASK_AGAIN_MS = 700;
/** An old price is still shown for this long (with its time). */
const LAST_PRICE_MS = 24 * 60 * 60_000;

const erc20 = lazyInterface(ERC20_ABI);
const TRANSFER_ABI = ['function transfer(address to, uint256 amount) returns (bool)'];
const transferIface = lazyInterface(TRANSFER_ABI);
const NFT_ABI = [
  'function ownerOf(uint256 id) view returns (address)',
  'function balanceOf(address owner, uint256 id) view returns (uint256)',
  'function safeTransferFrom(address from, address to, uint256 id)',
  'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
];
const nftIface = lazyInterface(NFT_ABI);
/** Sending an NFT takes 50,000 to 200,000: a contract that wants far more may be built to burn it. */
const ODD_NFT_GAS = 600_000n;
const NPM_FACTORY_ABI = ['function factory() view returns (address)'];

/** Looks up one DEX's factory for the prices; fails when the chain is silent. */
type SourceAsk = () => Promise<PriceSource>;
/** A DEX that was silent is asked again this long after the last time. */
const SILENT_SOURCE_MS = 30_000;

export class WalletHome {
  private readonly providers = new Map<string, { url: string; provider: PostRpcProvider }>();
  private readonly oracles = new Map<string, Promise<PriceOracle | undefined>>();
  /** DEXes that were silent as a chain's prices were set up. */
  private readonly silentSources = new Map<string, { oracle: PriceOracle; asks: SourceAsk[]; at: number }>();
  private readonly tokenInfo = new Map<string, { symbol: string; decimals: number } | null>();
  /** When "no token" was the answer: asked again after a while, a node that stumbled must not hide a token until the next start. */
  private readonly noToken = new Map<string, number>();
  /** Tokens of the token list (src/token-list.ts) the wallet held at the last look at all of them, per chain. */
  private readonly listedHeld = new Map<string, { at: number; addresses: Set<string> }>();
  /** Tokens as they were read last ("account:chain:address"): one that does not answer once is not gone. */
  private readonly seen = new Map<string, WalletToken>();
  /** The same list while there is no storage (tests). */
  private readonly remembered = new Map<string, Set<string>>();
  /** What tokens of the wallet cost when somebody last said so ("chain:address"). */
  private readonly lastPrices = new Map<string, { usd: number; at: number }>();

  constructor(private readonly hooks: Hooks) {
    try {
      for (const [key, price] of JSON.parse(hooks.storage?.get(LAST_PRICES_KEY) ?? '[]') as [string, { usd: number; at: number }][]) {
        if (typeof key === 'string' && price?.usd > 0 && price.at > 0) this.lastPrices.set(key, price);
      }
    } catch {
      // they come with the next answers
    }
  }

  /** A token the wallet got (a swap) or the user added: its balance shows from the next look on, even if it is on no list. */
  remember(chainId: string, address: string): void {
    this.keepOwn(chainId, [...new Set([...this.ownTokens(chainId), getAddress(address)])].slice(-OWN_TOKENS_MAX));
  }

  forget(chainId: string, address: string): void {
    this.keepOwn(chainId, this.ownTokens(chainId).filter((token) => token !== getAddress(address)));
  }

  /** Tokens looked at because the wallet got them or the user added them. Kept over a restart, the same for every account. */
  ownTokens(chainId: string): string[] {
    const all = this.ownList();
    return (Array.isArray(all[chainId]) ? all[chainId]! : []).filter((token) => typeof token === 'string' && isAddress(token)).map((token) => getAddress(token));
  }

  private ownList(): Record<string, string[]> {
    if (!this.hooks.storage) return Object.fromEntries([...this.remembered].map(([chainId, tokens]) => [chainId, [...tokens]]));
    try {
      const all = JSON.parse(this.hooks.storage.get(OWN_TOKENS_KEY) ?? '{}') as unknown;
      return all && typeof all === 'object' ? (all as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  }

  private keepOwn(chainId: string, tokens: string[]): void {
    this.remembered.set(chainId, new Set(tokens));
    this.hooks.storage?.set(OWN_TOKENS_KEY, JSON.stringify({ ...this.ownList(), [chainId]: tokens }));
  }

  /**
   * Balances of the wallet: the gas coin, wrapped ETH and the stablecoins the app knows, the tokens of the positions
   * (`extra`, per chain), tokens got in a swap, and the tokens of the token list (stocks, funds, coins). Tokens with
   * nothing in the wallet are left out.
   */
  async balances(chainIds: string[], extra: Map<string, string[]> = new Map()): Promise<WalletBalances> {
    const engine = this.requireEngine();
    const failed: string[] = [];
    const read: string[] = [];
    const looked = { answered: new Set<string>(), silent: new Set<string>(), allAt: new Map<string, number>() };
    const lists = await Promise.all(
      chainIds.map(async (chainId) => {
        try {
          const { tokens: list, answered, silent } = await this.chainBalances(engine.address, chainId, extra.get(chainId) ?? []);
          read.push(chainId);
          looked.allAt.set(chainId, this.listedHeld.get(chainId)?.at ?? 0);
          for (const address of answered) looked.answered.add(`${chainId}:${address.toLowerCase()}`);
          for (const address of silent) looked.silent.add(`${chainId}:${address.toLowerCase()}`);
          return list;
        } catch {
          failed.push(chainLabel(chainId));
          return [];
        }
      }),
    );
    const tokens = lists.flat().sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
    const old = tokens.flatMap((token) => (token.pricedAt !== undefined ? [token.pricedAt] : []));
    this.hooks.storage?.set(LAST_PRICES_KEY, JSON.stringify([...this.lastPrices].slice(-LAST_PRICES_MAX)));
    return { tokens, totalUsd: tokens.reduce((sum, token) => sum + (token.usd ?? 0), 0), ...(old.length ? { pricedAt: Math.min(...old) } : {}), failed, read, looked, updatedAt: Date.now() };
  }

  /**
   * Dollars per token, to show what the wallet holds: from the pools and the market, a dollar for the chain's dollar
   * tokens, else the last price known, with its time. A total never shrinks because a source does not answer.
   */
  async shownPrice(chainId: string, address: string, dollar = false): Promise<{ usd: number; at?: number } | undefined> {
    const token = getAddress(address);
    const key = `${chainId}:${token}`;
    const oracle = await this.oracle(chainId).catch(() => undefined);
    let usd = await oracle?.usd(token).catch(() => undefined);
    usd ??= (await this.hooks.market?.(chainId)?.(token).catch(() => undefined))?.usd;
    if (usd === undefined && (dollar || knownStables(chainId).some((stable) => getAddress(stable) === token))) usd = 1;
    if (usd !== undefined) {
      this.lastPrices.delete(key);
      this.lastPrices.set(key, { usd, at: Date.now() });
      return { usd };
    }
    const last = this.lastPrices.get(key);
    return last && Date.now() - last.at < LAST_PRICE_MS ? last : undefined;
  }

  private async chainBalances(account: string, chainId: string, extra: string[]): Promise<{ tokens: WalletToken[]; answered: Set<string>; silent: Set<string> }> {
    const provider = this.provider(chainId);
    const info = chainInfo(chainId);
    const out: WalletToken[] = [];
    const addresses = [
      ...new Set([...knownTokens(chainId), ...extra.map((address) => getAddress(address)), ...this.ownTokens(chainId)]),
    ];
    // the token list: all of its tokens now and then, else only those the wallet held at that look
    const held = this.listedHeld.get(chainId);
    const lookAtAll = !held || Date.now() - held.at > LIST_LOOK_MS;
    const own = new Set(addresses);
    const listed = listedTokens(chainId).filter((token) => !own.has(token.address) && (lookAtAll || held!.addresses.has(token.address)));
    // a token whose balance does not come is silent, which is not the same as empty
    const answered = new Set<string>();
    const silent = new Set<string>();
    const amounts = new Map<string, bigint>();
    const readAmount = async (address: string): Promise<void> => {
      try {
        amounts.set(address, (await new Contract(address, ERC20_ABI, provider).balanceOf(account)) as bigint);
      } catch (error) {
        if (!isDefinite(error)) {
          silent.add(address);
          return;
        }
        // no contract there (a test chain), or one that answers strangely, counts as nothing
        amounts.set(address, 0n);
      }
      silent.delete(address);
      answered.add(address);
    };
    const seenKey = (address: string) => `${account}:${chainId}:${address}`;
    // all at once: the provider batches the reads of a chain into few requests
    const [native, oracle, metas] = await Promise.all([
      provider.getBalance(account),
      this.oracle(chainId),
      // a token that does not exist on this chain (or answers strangely) is skipped (null); undefined: no answer
      Promise.all(addresses.map((address) => this.token(chainId, address).catch(() => undefined))),
      Promise.all(listed.map((token) => readAmount(token.address))),
    ]);
    const known = addresses.flatMap((address, index) => (metas[index] ? [{ address, ...metas[index]! }] : []));
    await Promise.all(known.map(({ address }) => readAmount(address)));
    // the node answers, only some balances did not come: asked for once more (without a network that would only be noise)
    if (silent.size && answered.size) {
      await sleep(ASK_AGAIN_MS);
      await Promise.all([...silent].map(readAmount));
    }
    addresses.forEach((address, index) => metas[index] !== undefined || silent.add(address));
    // a node that gave only the gas coin's balance did not read the wallet
    if (addresses.length && addresses.every((address) => silent.has(address))) throw new Error('Guthaben nicht lesbar');
    // "no such token" says nothing about what the wallet holds either
    addresses.forEach((address, index) => metas[index] !== null || silent.add(address));
    // an unknown balance stays held: the token does not vanish for a bad answer
    const holding = listed.filter((token) => amounts.get(token.address) !== 0n);
    this.listedHeld.set(chainId, { at: lookAtAll ? Date.now() : held!.at, addresses: new Set(holding.map((token) => token.address)) });
    // stablecoins and WETH among them are price anchors (test chains have their own tokens)
    oracle?.learn(known);
    const weth = oracle?.gasWethAddress;
    const nativePrice = native > 0n && weth ? this.shownPrice(chainId, weth) : undefined;
    const found = await Promise.all(
      known.map(async ({ address, symbol, decimals }) => {
        const amount = amounts.get(address);
        if (!amount) return undefined;
        const price = await this.shownPrice(chainId, address).catch(() => undefined);
        const token: WalletToken = { chainId, address, symbol, decimals, amount };
        if (price) Object.assign(token, { usd: Number(formatUnits(amount, decimals)) * price.usd, ...(price.at !== undefined ? { pricedAt: price.at } : {}) });
        return token;
      }),
    );
    // tokens of the list the wallet holds: their name and decimals as the contract tells them (the list's if it does not answer)
    const listedFound = await Promise.all(
      listed.map(async (entry) => {
        const amount = amounts.get(entry.address);
        if (!amount) return undefined;
        const meta = await this.token(chainId, entry.address).catch(() => undefined);
        if (meta === undefined && entry.decimals === undefined) {
          answered.delete(entry.address);
          silent.add(entry.address);
        }
        if (meta === null || (meta === undefined && entry.decimals === undefined)) return undefined;
        const { symbol, decimals } = meta ?? { symbol: entry.symbol, decimals: entry.decimals! };
        const price = await this.shownPrice(chainId, entry.address);
        const token: WalletToken = { chainId, address: entry.address, symbol, decimals, amount };
        if (price) Object.assign(token, { usd: Number(formatUnits(amount, decimals)) * price.usd, ...(price.at !== undefined ? { pricedAt: price.at } : {}) });
        return token;
      }),
    );
    if (native > 0n) {
      const price = await nativePrice;
      out.push({
        chainId,
        symbol: info?.gasSymbol ?? 'ETH',
        decimals: 18,
        amount: native,
        usd: price === undefined ? undefined : Number(formatUnits(native, 18)) * price.usd,
        ...(price?.at !== undefined ? { pricedAt: price.at } : {}),
      });
    }
    const now = [...found, ...listedFound].filter((token): token is WalletToken => token !== undefined);
    for (const address of answered) this.seen.delete(seenKey(address));
    for (const token of now) this.seen.set(seenKey(token.address!), token);
    // one that is silent is shown with what it held before: the total does not shrink because a node stumbled
    out.push(...now, ...[...silent].flatMap((address) => this.seen.get(seenKey(address)) ?? []));
    // the gas token is worth what wrapped ETH is worth (the chain's own, not one that is called so), where the oracle could not price it directly
    const gas = out[0];
    if (gas && gas.address === undefined && gas.usd === undefined) {
      const wrapped = out.find((token) => token.address && token.usd !== undefined && token.symbol === `W${gas.symbol}` && (this.hooks.contracts.wrappedGas !== undefined || !listedTokens(chainId).length || trustedToken(chainId, token.address)));
      if (wrapped?.usd !== undefined && wrapped.amount > 0n) {
        const unit = wrapped.usd / Number(formatUnits(wrapped.amount, wrapped.decimals));
        gas.usd = Number(formatUnits(gas.amount, 18)) * unit;
      }
    }
    return { tokens: out, answered, silent };
  }

  /**
   * Checks a transfer and works out its gas: nothing is signed yet. Refuses what would lose the tokens (to the
   * zero address or to the token contract itself) and what the wallet cannot pay.
   */
  async prepareSend(request: SendRequest): Promise<SendPlan> {
    const engine = this.requireEngine();
    const { chainId } = request;
    const provider = this.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const token = request.token ? getAddress(request.token) : undefined;
    const to = this.checkedReceiver(request.to, token);
    const meta = token ? await this.token(chainId, token) : { symbol: gasSymbol, decimals: 18 };
    if (!meta) throw new SendError('Den Token kennt die Chain nicht.');
    let amount: bigint;
    try {
      amount = parseUnits(typedAmount(request.amount), meta.decimals);
    } catch (error) {
      if (error instanceof AmountError) throw new SendError(error.message);
      throw new SendError(`Der Betrag ist keine Zahl mit höchstens ${meta.decimals} Nachkommastellen.`);
    }
    if (amount <= 0n) throw new SendError('Der Betrag muss größer als 0 sein.');

    const [native, { tip, maxFee }, code] = await Promise.all([
      provider.getBalance(engine.address),
      this.fees(provider),
      provider.getCode(to),
    ]);
    let gasLimit: bigint;
    if (token) {
      const balance = (await new Contract(token, ERC20_ABI, provider).balanceOf(engine.address)) as bigint;
      if (amount > balance) {
        throw new SendError(`So viel ${meta.symbol} hat die Wallet nicht (${formatAmount(balance, meta.decimals)} ${meta.symbol}).`);
      }
      const data = transferIface.encodeFunctionData('transfer', [to, amount]);
      try {
        gasLimit = (BigInt(await provider.send('eth_estimateGas', [{ from: engine.address, to: token, data }])) * 13n) / 10n;
      } catch (error) {
        throw new SendError(`Die Überweisung würde fehlschlagen: ${shortError(error)}`);
      }
      if (gasLimit * maxFee > native) {
        throw new SendError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
      }
    } else {
      gasLimit = await this.nativeGas(provider, engine.address, to, code, amount);
      if (amount + gasLimit * maxFee > native) {
        throw new SendError(
          `So viel ${gasSymbol} hat die Wallet nicht, mit Gas (${formatAmount(native, 18)} ${gasSymbol}; „Max“ zieht das Gas ab).`,
        );
      }
    }
    const warnings: string[] = [];
    if (code !== '0x') {
      warnings.push(
        `Der Empfänger ist ein Vertrag (zum Beispiel eine Börse oder ein Smart-Wallet). Prüfe, ob er ${meta.symbol} auf ${chainLabel(chainId)} annimmt.`,
      );
    }
    return {
      chainId,
      token,
      symbol: meta.symbol,
      decimals: meta.decimals,
      to,
      amount,
      gasLimit,
      maxFeePerGas: maxFee,
      maxPriorityFeePerGas: tip,
      lines: [
        `${formatAmount(amount, meta.decimals)} ${meta.symbol} senden`,
        `An: ${to}`,
        `Netzwerk: ${chainLabel(chainId)}`,
        `Gas: ${mostText(gasLimit * maxFee, gasSymbol)}`,
      ],
      warnings,
    };
  }

  /** The address somebody typed, if tokens can be sent there. */
  private checkedReceiver(typed: string, token?: string): string {
    const text = typed.trim();
    if (!isAddress(text)) throw new SendError('Die Empfängeradresse ist ungültig (0x und 40 Zeichen).');
    let to: string;
    try {
      to = getAddress(text);
    } catch {
      throw new SendError('Die Prüfsumme der Empfängeradresse stimmt nicht (Groß-/Kleinschreibung). Bitte die Adresse neu kopieren.');
    }
    if (to === ZeroAddress) throw new SendError('An die Null-Adresse gesendete Token sind verloren.');
    if (to === this.requireEngine().address) throw new SendError('Das ist die eigene Adresse der Wallet.');
    if (token && to === token) throw new SendError('Das ist die Adresse des Tokens selbst: dorthin gesendete Token sind verloren.');
    return to;
  }

  /** Checks an NFT before it is sent, like prepareSend. Positions are never sent: their money would go with them. */
  async prepareNftSend(request: NftSendRequest): Promise<SendPlan> {
    const engine = this.requireEngine();
    const { chainId, kind, title } = request;
    const provider = this.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const contract = getAddress(request.contract);
    if (isPosition({ ...request, contract })) throw new SendError('Das ist eine Liquiditätsposition: Mit ihr ginge das Geld darin weg. Auflösen oder umziehen kannst du sie im Reiter Positionen.');
    const to = this.checkedReceiver(request.to, contract);
    const id = BigInt(request.id);
    const nft = new Contract(contract, NFT_ABI, provider);
    let amount = 1n;
    if (kind === '1155') {
      const typed = (request.amount ?? '1').trim();
      if (!/^\d{1,30}$/.test(typed) || BigInt(typed) <= 0n) throw new SendError('Wie viele? Bitte eine ganze Zahl ab 1.');
      amount = BigInt(typed);
    }
    let held: bigint;
    try {
      held = kind === '721' ? (getAddress((await nft.ownerOf(id)) as string) === engine.address ? 1n : 0n) : ((await nft.balanceOf(engine.address, id)) as bigint);
    } catch (error) {
      if (!isDefinite(error)) throw error;
      held = 0n;
    }
    if (held <= 0n) throw new SendError('Dieses NFT liegt nicht (mehr) in diesem Konto.');
    if (amount > held) throw new SendError(`So viele hat das Konto nicht (${held}).`);
    const data =
      kind === '721'
        ? nftIface.encodeFunctionData('safeTransferFrom(address,address,uint256)', [engine.address, to, id])
        : nftIface.encodeFunctionData('safeTransferFrom(address,address,uint256,uint256,bytes)', [engine.address, to, id, amount, '0x']);
    const [native, { tip, maxFee }, code] = await Promise.all([provider.getBalance(engine.address), this.fees(provider), provider.getCode(to)]);
    let gasLimit: bigint;
    try {
      gasLimit = (BigInt(await provider.send('eth_estimateGas', [{ from: engine.address, to: contract, data }])) * 13n) / 10n;
    } catch (error) {
      if (code !== '0x' && isDefinite(error)) throw new SendError('Der Empfänger ist ein Vertrag und nimmt dieses NFT nicht an.');
      throw new SendError(`Das NFT lässt sich nicht senden: ${shortError(error)}`);
    }
    if (gasLimit * maxFee > native) throw new SendError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
    const what = amount > 1n ? `${amount}-mal ${title}` : title;
    return {
      chainId,
      token: contract,
      symbol: title,
      decimals: 0,
      to,
      amount,
      gasLimit,
      maxFeePerGas: maxFee,
      maxPriorityFeePerGas: tip,
      what,
      data,
      lines: [`${what} senden`, `An: ${to}`, `Netzwerk: ${chainLabel(chainId)}`, `Gas: ${mostText(gasLimit * maxFee, gasSymbol)}`],
      warnings: [
        ...(code !== '0x' ? [`Der Empfänger ist ein Vertrag (zum Beispiel ein Smart-Wallet). Prüfe, ob er NFTs auf ${chainLabel(chainId)} wieder herausgeben kann.`] : []),
        ...(gasLimit > ODD_NFT_GAS ? ['Dieser Vertrag verbraucht viel mehr Gas als üblich. Bei geschenkten NFTs ist das oft Absicht: im Zweifel liegen lassen.'] : []),
      ],
    };
  }

  /**
   * Largest amount of the gas coin that can be sent to `to` (an address typed so far, or empty): the balance minus
   * the highest gas of the transfer as prepareSend works it out, plus a quarter for a rising base fee.
   */
  async maxNative(chainId: string, to = ''): Promise<string> {
    const engine = this.requireEngine();
    const provider = this.provider(chainId);
    const target = isAddress(to.trim()) ? getAddress(to.trim().toLowerCase()) : undefined;
    const [native, { maxFee }, code] = await Promise.all([
      provider.getBalance(engine.address),
      this.fees(provider),
      target ? provider.getCode(target) : Promise.resolve('0x'),
    ]);
    const gas = await this.nativeGas(provider, engine.address, target ?? NOBODY, code, 1n).catch(() => PLAIN_GAS);
    const reserve = (gas * maxFee * 5n) / 4n;
    return formatUnits(native > reserve ? native - reserve : 0n, 18);
  }

  /** Tip and highest fee per gas: twice the base fee of the last block plus the tip the node suggests. */
  async fees(provider: PostRpcProvider): Promise<{ tip: bigint; maxFee: bigint }> {
    const block = await provider.getBlock('latest');
    let tip: bigint;
    try {
      tip = BigInt(await provider.send('eth_maxPriorityFeePerGas', []));
    } catch {
      tip = 1_000_000n; // 0.001 gwei
    }
    return { tip, maxFee: (block?.baseFeePerGas ?? 0n) * 2n + tip };
  }

  /**
   * Gas of sending the coin: 21,000 to a wallet where the chain counts like Ethereum. Arbitrum and chains built like it
   * (Robinhood Chain: 22,703 on 24.12.2026) and Mantle count more: there, and to a contract (smart wallet, exchange),
   * the estimate with room.
   */
  private async nativeGas(provider: PostRpcProvider, from: string, to: string, code: string, amount: bigint): Promise<bigint> {
    try {
      if (code === '0x') {
        const plain = BigInt(await provider.send('eth_estimateGas', [{ from, to, value: '0x0' }]));
        return plain <= PLAIN_GAS ? PLAIN_GAS : (plain * 13n) / 10n;
      }
      const estimate = BigInt(await provider.send('eth_estimateGas', [{ from, to, value: `0x${amount.toString(16)}` }]));
      return (estimate * 13n) / 10n;
    } catch (error) {
      // (a wallet takes every transfer: the node did not answer, the usual gas will do)
      if (code === '0x') return PLAIN_GAS;
      throw new SendError(`Der Vertrag nimmt die Überweisung nicht an: ${shortError(error)}`);
    }
  }

  /**
   * Signs and sends a prepared transfer (after the user confirmed it). Returns the hash. `unclear` gets it as soon as
   * the chain does not answer: the transfer may be on its way, so nobody should send it a second time; `refused` if it
   * turns out after that the chain does not take it. `signed` hears of it before it goes out.
   */
  async send(plan: SendPlan, watch: { signed?(hash: string, nonce: number): void; unclear?(hash: string): void; refused?(hash: string): void } = {}): Promise<string> {
    const engine = this.requireEngine();
    const provider = this.provider(plan.chainId);
    const signer = engine.signerOn(provider);
    const lock = engine.sendLock(plan.chainId);
    return lock.run(async () => {
      const nonce = await nextNonce(provider, engine.address, lock);
      const raw = await signer.signTransaction({
        type: 2,
        chainId: BigInt(plan.chainId),
        nonce,
        to: plan.token ?? plan.to,
        value: plan.token ? 0n : plan.amount,
        data: plan.data ?? (plan.token ? transferIface.encodeFunctionData('transfer', [plan.to, plan.amount]) : '0x'),
        gasLimit: plan.gasLimit,
        maxFeePerGas: plan.maxFeePerGas,
        maxPriorityFeePerGas: plan.maxPriorityFeePerGas,
      });
      const hash = Transaction.from(raw).hash!;
      watch.signed?.(hash, nonce);
      try {
        await broadcast(provider, raw, () => watch.unclear?.(hash));
      } catch (error) {
        watch.refused?.(hash);
        throw new SendError(`Senden fehlgeschlagen: ${shortError(error)}`);
      }
      lock.report?.(hash);
      return hash;
    });
  }

  /**
   * A transfer that waits for its block goes out again with higher fees ("faster"), or its place in the order is taken
   * by an empty transaction to the wallet itself ("cancel": then nothing leaves, only gas is paid). Returns the new
   * hash. Whichever of the two gets into a block first counts; the other one is void.
   */
  async replace(chainId: string, hash: string, how: 'faster' | 'cancel'): Promise<string> {
    const engine = this.requireEngine();
    const provider = this.provider(chainId);
    const old = (await provider.send('eth_getTransactionByHash', [hash])) as { from?: string; to?: string; nonce?: string; value?: string; input?: string; gas?: string; blockNumber?: string | null; maxFeePerGas?: string; maxPriorityFeePerGas?: string; gasPrice?: string } | null;
    if (!old?.nonce || !old.to) throw new SendError('Die Chain kennt diese Transaktion nicht mehr. Sie wurde vermutlich schon ersetzt oder verworfen.');
    if (old.blockNumber) throw new SendError('Zu spät: Die Überweisung ist schon in einem Block.');
    // the node tells what the old one was: believed only if it really is the one with this hash, signed by this wallet
    // (another receiver or amount would give another hash)
    if (!isSameTx(old, hash, chainId, engine.address)) throw new SendError('Der Knoten der Chain hat eine andere Transaktion genannt. Zur Sicherheit wird nichts gesendet.');
    const block = await provider.getBlock('latest');
    const now = await this.fees(provider);
    const fees = fasterFees(
      { tip: BigInt(old.maxPriorityFeePerGas ?? old.gasPrice ?? '0'), maxFee: BigInt(old.maxFeePerGas ?? old.gasPrice ?? '0') },
      { baseFee: block?.baseFeePerGas ?? 0n, tip: now.tip },
    );
    const same = how === 'faster';
    const raw = await engine.signerOn(provider).signTransaction({
      type: 2,
      chainId: BigInt(chainId),
      nonce: Number(old.nonce),
      to: same ? getAddress(old.to) : engine.address,
      value: same ? BigInt(old.value ?? '0') : 0n,
      data: same ? (old.input ?? '0x') : '0x',
      gasLimit: same ? BigInt(old.gas ?? '0') : await this.nativeGas(provider, engine.address, engine.address, '0x', 0n),
      maxFeePerGas: fees.maxFee,
      maxPriorityFeePerGas: fees.tip,
    });
    const next = Transaction.from(raw).hash!;
    try {
      // (without an answer both versions are watched: whichever gets into a block)
      await broadcast(provider, raw);
    } catch (error) {
      if (/nonce too low|nonce has already been used/i.test(shortError(error))) throw new SendError('Zu spät: Die Überweisung ist schon in einem Block.');
      throw new SendError(`Das nimmt die Chain nicht an: ${shortError(error)}`);
    }
    return next;
  }

  /** Transactions the account has sent on a chain (undefined: not readable). */
  async sentCount(chainId: string): Promise<number | undefined> {
    try {
      return await this.provider(chainId).getTransactionCount(this.requireEngine().address);
    } catch {
      return undefined;
    }
  }

  /** The chain's block now (undefined: not readable). */
  async blockNow(chainId: string): Promise<number | undefined> {
    return this.provider(chainId).getBlockNumber().catch(() => undefined);
  }

  /**
   * Tokens that others sent to the account in these blocks, summed up: transfers in transactions of the account itself
   * (a swap, a claim) are left out, and those whose transaction the node does not name. An error if the node refuses.
   */
  async received(chainId: string, from: number, to: number): Promise<{ token: string; amount: bigint }[]> {
    if (to < from) return [];
    const provider = this.provider(chainId);
    const me = getAddress(this.requireEngine().address);
    const logs = await provider.getLogs({ topics: [TRANSFER_TOPIC, null, zeroPadValue(me, 32)], fromBlock: from, toBlock: to });
    // (an NFT names its number as a fourth topic)
    const transfers = logs.filter((log) => log.topics.length === 3 && /^0x[0-9a-f]{64}$/i.test(log.data) && BigInt(log.data) > 0n);
    const hashes = [...new Set(transfers.map((log) => log.transactionHash))].slice(0, RECEIVED_MAX);
    const senders = new Map(await Promise.all(hashes.map(async (hash) => [hash, (await provider.getTransaction(hash).catch(() => null))?.from] as const)));
    const sums = new Map<string, bigint>();
    for (const log of transfers) {
      const sender = senders.get(log.transactionHash);
      if (!sender || getAddress(sender) === me) continue;
      sums.set(log.address, (sums.get(log.address) ?? 0n) + BigInt(log.data));
    }
    return [...sums].map(([token, amount]) => ({ token: getAddress(token), amount }));
  }

  /** Waits for the transfer to be mined: true if it went through. */
  async confirmed(chainId: string, hash: string, timeoutMs = 10 * 60_000): Promise<boolean | undefined> {
    const provider = this.provider(chainId);
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const receipt = await provider.getTransactionReceipt(hash).catch(() => null);
      if (receipt) return receipt.status === 1;
      await sleep(3000);
    }
    return undefined;
  }

  async token(chainId: string, address: string): Promise<{ symbol: string; decimals: number } | null> {
    const key = `${chainId}:${address}`;
    const kept = this.tokenInfo.get(key);
    if (kept || (kept === null && Date.now() - (this.noToken.get(key) ?? 0) < NO_TOKEN_MS)) return kept;
    const contract = new Contract(address, erc20.fragments, this.provider(chainId));
    try {
      const [named, decimals] = await Promise.all([contract.symbol(), contract.decimals()]);
      const symbol = tokenName(String(named));
      const meta = { symbol, decimals: Number(decimals) };
      this.tokenInfo.set(key, meta);
      return meta;
    } catch (error) {
      // no contract at the address (an empty answer) or no token: remembered; no answer from the network: asked again
      if (!isDefinite(error)) throw error;
      this.tokenInfo.set(key, null);
      this.noToken.set(key, Date.now());
      return null;
    }
  }

  /**
   * Dollar prices from the pools of the chain: Aero's where Aero runs, and Uniswap V3 and PancakeSwap V3 where Aero
   * is not the main market (chains without Aero, Ethereum, Arbitrum …). The first source must answer, the others
   * are left out when they do not, and asked again (the app runs for weeks, and often starts without a network).
   */
  oracle(chainId: string): Promise<PriceOracle | undefined> {
    let oracle = this.oracles.get(chainId);
    if (!oracle) {
      const provider = this.provider(chainId);
      const asks = this.priceSources(chainId, provider);
      oracle = (async () => {
        // the factories of the DEXes, asked together
        const silent: SourceAsk[] = [];
        const found = await Promise.all(
          asks.map((ask) =>
            ask().catch((error: unknown) => {
              if (!contractSaysNo(error)) silent.push(ask);
              return undefined;
            }),
          ),
        );
        const sources = found.filter((source) => source !== undefined);
        // Uniswap V4 last: the only DEX of some chains (Unichain), elsewhere often the deepest ETH pools
        const v4 = AERO_MARKETS.has(chainId) ? undefined : dexContracts('uniswap-v4', chainId);
        if (v4?.stateView) sources.push({ v4: { stateView: v4.stateView } });
        if (!sources.length) {
          this.oracles.delete(chainId);
          return undefined;
        }
        const made = new PriceOracle(provider, undefined, BigInt(chainId), undefined, sources, this.hooks.market?.(chainId));
        const { wrappedGas } = this.hooks.contracts;
        if (wrappedGas && chainInfo(chainId)?.gasSymbol === 'ETH') made.useWrappedGas(wrappedGas);
        if (silent.length) this.silentSources.set(chainId, { oracle: made, asks: silent, at: Date.now() });
        return made;
      })();
      this.oracles.set(chainId, oracle);
    } else {
      void this.askSilentSources(chainId);
    }
    return oracle;
  }

  /** The DEXes whose pools price the tokens of a chain; each looks up its factory, and fails when the chain is silent. */
  private priceSources(chainId: string, provider: PostRpcProvider): SourceAsk[] {
    const asks: SourceAsk[] = [];
    if (chainInfo(chainId)?.aero !== false) {
      asks.push(async () => {
        const npm = new Contract(this.hooks.contracts.positionManager, NPM_FACTORY_ABI, provider);
        return { factory: factoryContract(getAddress(await npm.factory()), provider), keys: aeroKeys };
      });
    }
    if (AERO_MARKETS.has(chainId)) return asks;
    for (const dex of PRICE_DEX_IDS) {
      const contracts = dexContracts(dex, chainId);
      if (!contracts) continue;
      asks.push(async () => {
        const adapter = dexAdapter(dex);
        const factory = new Contract(await factoryOf(adapter, contracts.positionManager, provider), adapter.factoryAbi, provider);
        return { factory, keys: (f) => adapter.keys(f), dex: adapter };
      });
    }
    return asks;
  }

  /** The DEXes that were silent as the chain's prices were set up: without them a token has no price, or a worse one. */
  private async askSilentSources(chainId: string): Promise<void> {
    const entry = this.silentSources.get(chainId);
    if (!entry || Date.now() - entry.at < SILENT_SOURCE_MS) return;
    entry.at = Date.now();
    const still: SourceAsk[] = [];
    await Promise.all(entry.asks.map(async (ask) => {
      try {
        entry.oracle.addSource(await ask());
      } catch (error) {
        if (!contractSaysNo(error)) still.push(ask);
      }
    }));
    entry.asks = still;
    if (!still.length && this.silentSources.get(chainId) === entry) this.silentSources.delete(chainId);
  }

  provider(chainId: string): PostRpcProvider {
    const url = rpcUrlOf(this.hooks.settings, chainId);
    const known = this.providers.get(chainId);
    if (known && known.url === url) return known.provider;
    known?.provider.destroy();
    this.oracles.delete(chainId);
    this.silentSources.delete(chainId);
    const provider = new PostRpcProvider(url, this.hooks.post, BigInt(chainId), {
      fallbacks: rpcFallbacksOf(this.hooks.settings, chainId),
      relayTransactions: publicRpcsOnly(this.hooks.settings, chainId),
      privateRoute: () => privateRouteFor(this.hooks.settings, chainId),
      onPrivate: (nonce) => this.hooks.engine()?.sendLock(chainId).sentPrivately(nonce),
      ownTxBlock: () => this.hooks.engine()?.sendLock(chainId).readTag ?? 'latest',
    });
    this.providers.set(chainId, { url, provider });
    return provider;
  }

  /** The wallet's address, or undefined before a wallet is set up. */
  engineAddress(): string | undefined {
    return this.hooks.engine()?.address;
  }

  requireEngine(): WalletSigner {
    const engine = this.hooks.engine();
    if (!engine) throw new SendError('Richte zuerst die Wallet in der App ein.');
    return engine;
  }
}

/** Do the fields a node names for a transaction belong to `hash`, and did `account` sign it? */
export function isSameTx(tx: Record<string, unknown>, hash: string, chainId: string, account: string): boolean {
  try {
    const text = (key: string) => String(tx[key]);
    const type = Number(tx.type ?? 2);
    const built = Transaction.from({
      type,
      chainId: BigInt(chainId),
      nonce: Number(tx.nonce),
      to: getAddress(text('to')),
      value: BigInt(text('value')),
      data: String(tx.input ?? tx.data ?? '0x'),
      gasLimit: BigInt(text('gas')),
      ...(type === 2 ? { maxFeePerGas: BigInt(text('maxFeePerGas')), maxPriorityFeePerGas: BigInt(text('maxPriorityFeePerGas')), accessList: (tx.accessList ?? []) as [] } : { gasPrice: BigInt(text('gasPrice')) }),
      signature: Signature.from({ r: toBeHex(BigInt(text('r')), 32), s: toBeHex(BigInt(text('s')), 32), v: type === 2 ? 27 + Number(tx.yParity ?? tx.v) : Number(tx.v) }),
    });
    return built.hash?.toLowerCase() === hash.toLowerCase() && built.from === getAddress(account);
  } catch {
    return false;
  }
}

/** The most something can cost in a coin of 18 decimals ("höchstens < 0,000001" would be two bounds at once). */
export function mostText(most: bigint, symbol: string, about = false): string {
  const text = formatAmount(most, 18);
  return text.startsWith('<') ? `weniger als ${text.slice(2)} ${symbol}` : `höchstens ${about ? 'etwa ' : ''}${text} ${symbol}`;
}

export function formatAmount(value: bigint, decimals: number): string {
  const number = Number(formatUnits(value, decimals));
  if (number !== 0 && Math.abs(number) < 0.000001) return '< 0,000001';
  return tokenText(number);
}

export function shortError(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string; info?: { error?: { message?: string } }; error?: { message?: string } };
  const text = e?.info?.error?.message ?? e?.error?.message ?? e?.shortMessage ?? e?.message ?? String(error);
  const meaning = revertMeaning(error);
  return meaning ? `${text} (${meaning})` : text;
}

/** Providers of the nodes to ask for states of yesterday, kept; undefined: the chain's usual node does it well. */
export function pastNodes(settings: AppSettings, post: PostFn): (chainId: string) => PostRpcProvider | undefined {
  const known = new Map<string, PostRpcProvider>();
  return (chainId) => {
    const url = pastRpcOf(settings, chainId);
    if (!url) return undefined;
    if (!known.has(url)) known.set(url, new PostRpcProvider(url, post, BigInt(chainId)));
    return known.get(url);
  };
}

// The Solana wallet of the app: balances (SOL and all tokens, also Token-2022 such as xStocks), names, logos and
// prices from Jupiter, sending SOL and tokens. The key stays in this object; nothing leaves the phone but the signed
// transaction.
import { AmountError, typedAmount } from '../numbers.ts';
import { formatUnits, parseUnits } from 'ethers';
import { isOnCurve, isSolanaAddress, publicKeyBytes } from '../solana/base.ts';
import { SolanaGuardError, checkMessage, checkSimulation, messageFee } from '../solana/guard.ts';
import { type SolanaKeypair, signBytes } from '../solana/keys.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  NATIVE_SOL,
  SOL_DECIMALS,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_ACCOUNT_RENT,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  setComputeUnitPrice,
  transferChecked,
  transferSol,
  USDC_MINT,
  USDT_MINT,
} from '../solana/programs.ts';
import { type SolLend, parseLend } from '../solana/lending.ts';
import { isPosition } from '../nfts.ts';
import { NFT_PROGRAMS, type SolanaNft, parseAssets } from '../solana/nft.ts';
import { NftTransferError, POSITION_STAYS, nftTransfer } from '../solana/nft-transfer.ts';
import { type SolanaRpc, type TokenHolding, sendAndConfirm } from '../solana/rpc.ts';
import {
  type Instruction,
  type LookupTable,
  type ParsedMessage,
  addSignature,
  compileLegacyMessage,
  parseLookupTable,
  parseMessage,
  parseTransaction,
  serializeTransaction,
  signTransaction,
  transactionId,
  unsignedTransaction,
  writableAccounts,
} from '../solana/tx.ts';
import { RWA_SOLANA, rwaTokenOnSolana } from '../rwa.ts';
import { currencyAt } from '../currencies.ts';
import { solanaStock } from '../stock-tokens.ts';
import { busyCause } from '../no-connection.ts';
import { provenUsd } from '../screener.ts';
import type { Requester } from './relay.ts';

export const JUPITER_API = 'https://lite-api.jup.ag';
const TIMEOUT_MS = 20_000;
const INFO_TTL_MS = 5 * 60_000;
/** Priority of the app's own transfers: 100.000 micro-lamports × 60.000 units = 0,000006 SOL. */
const TRANSFER_UNIT_PRICE = 100_000n;
const TRANSFER_UNITS = 60_000;
/** NFTs listed at most: whoever has more finds the rest on Solscan. */
const NFTS_PER_PAGE = 250;
const NFT_PAGES = 4;

export class SolanaWalletError extends Error {}

export interface SolanaTokenInfo {
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  program: string;
  logoUrl?: string;
  usdPrice?: number;
  /** Jupiter checked the token (fakes with real names are common). */
  verified: boolean;
  liquidityUsd?: number;
  /** Jupiter does not answer: `usdPrice` is DexScreener's (good to show, never to trade by) … */
  rescued?: boolean;
  /** … or, without that either, the last price known and when it was read (then `usdPrice` is missing). */
  lastUsd?: number;
  lastAt?: number;
  /** One of the wallet's own (or of its positions): kept over a restart before all others. */
  own?: boolean;
}

export interface SolanaHolding {
  /** Mint, or NATIVE_SOL for SOL itself. */
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  /** Raw amount over all token accounts of this mint. */
  amount: bigint;
  /** Amount for people (Token-2022 with a scaled amount already applied). */
  uiAmount: number;
  usd?: number;
  /** `usd` is by an old price, of this time (no source answers). */
  pricedAt?: number;
  logoUrl?: string;
  program?: string;
  /** Token accounts, the fullest first. */
  accounts: { address: string; amount: bigint }[];
  /** Checked by Jupiter or in the app's catalog of funds; undefined: Jupiter has not answered yet. */
  verified?: boolean;
}

export interface SolanaBalances {
  address: string;
  /** SOL first, then the most valuable. */
  holdings: SolanaHolding[];
  totalUsd: number;
  updatedAt: number;
  /** Oldest price in the total, when some are from before (no source answers). */
  pricedAt?: number;
  /** Tokens lie there, but none has a price: the total says nothing. */
  unpriced?: boolean;
}

export interface SolanaSendPlan {
  mint: string;
  symbol: string;
  to: string;
  amount: bigint;
  decimals: number;
  /** Amount as shown (scaled tokens included). */
  uiAmount: number;
  usd?: number;
  /** Fee and, for a token, the account the receiver gets (rent), in lamports. */
  costLamports: bigint;
  createsAccount: boolean;
  /** The address is not a normal wallet (a program address, e.g. a multisig vault). */
  offCurve: boolean;
  instructions: Instruction[];
  /** An NFT in words; the amount is then how many. */
  what?: string;
}

/** Jupiter's token list entries (tokens/v2): name, logo, price, checked or not. */
export function parseJupiterTokens(json: unknown): SolanaTokenInfo[] {
  if (!Array.isArray(json)) return [];
  const out: SolanaTokenInfo[] = [];
  for (const entry of json as Record<string, unknown>[]) {
    const mint = typeof entry.id === 'string' ? entry.id : undefined;
    const decimals = Number(entry.decimals);
    if (!mint || !Number.isInteger(decimals) || decimals < 0 || decimals > 30) continue;
    const price = Number(entry.usdPrice);
    const liquidity = Number(entry.liquidity);
    out.push({
      mint,
      symbol: typeof entry.symbol === 'string' && entry.symbol ? entry.symbol.slice(0, 20) : mint.slice(0, 4),
      name: typeof entry.name === 'string' ? entry.name.slice(0, 60) : undefined,
      decimals,
      program: entry.tokenProgram === TOKEN_2022_PROGRAM ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM,
      logoUrl: typeof entry.icon === 'string' && entry.icon.startsWith('https://') ? entry.icon : undefined,
      usdPrice: Number.isFinite(price) && price > 0 ? price : undefined,
      verified: entry.isVerified === true,
      liquidityUsd: Number.isFinite(liquidity) ? liquidity : undefined,
    });
  }
  return out;
}

/** Token accounts in Jupiter's answer of /ultra/v1/holdings (only those of the two token programs). */
export function parseJupiterHoldings(json: unknown): TokenHolding[] {
  const tokens = (json as { tokens?: unknown } | null)?.tokens;
  if (!tokens || typeof tokens !== 'object') throw new SolanaWalletError('Unerwartete Antwort von Jupiter (Guthaben).');
  const out: TokenHolding[] = [];
  for (const [mint, list] of Object.entries(tokens as Record<string, unknown>)) {
    if (!isSolanaAddress(mint) || !Array.isArray(list)) continue;
    for (const entry of list as Record<string, unknown>[]) {
      const program = entry.programId;
      if (program !== TOKEN_PROGRAM && program !== TOKEN_2022_PROGRAM) continue;
      if (typeof entry.account !== 'string' || !isSolanaAddress(entry.account)) continue;
      if (typeof entry.amount !== 'string' || !/^\d+$/.test(entry.amount)) continue;
      const decimals = Number(entry.decimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) continue;
      const ui = typeof entry.uiAmountString === 'string' ? entry.uiAmountString : String(entry.uiAmount ?? '0');
      out.push({ account: entry.account, mint, program, amount: BigInt(entry.amount), decimals, uiAmount: ui });
    }
  }
  return out;
}

/** The dollar tokens and SOL, known without anybody's answer. */
const WELL_KNOWN: readonly SolanaTokenInfo[] = [
  { mint: WSOL_MINT, symbol: 'SOL', name: 'Wrapped SOL', decimals: 9, program: TOKEN_PROGRAM, verified: true },
  { mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin', decimals: 6, program: TOKEN_PROGRAM, verified: true },
  { mint: USDT_MINT, symbol: 'USDT', name: 'USDT', decimals: 6, program: TOKEN_PROGRAM, verified: true },
];
/** What was known of the tokens at the last answers, over a restart: names and logos, and a price with its age. */
const KEPT_KEY = 'solanaTokenInfos';
const KEPT_MAX = 200;
/** An old price is still shown for this long (with its time). */
const LAST_PRICE_MS = 24 * 60 * 60_000;
/** Without an answer it is asked again after this. */
const FAILED_AGAIN_MS = 20_000;
const DEXSCREENER_SOLANA = 'https://api.dexscreener.com/tokens/v1/solana/';
/** A price with less behind it in its pool is none. */
const RESCUE_MIN_USD = 5_000;

/** DexScreener's dollar prices by mint: from the pool with the most money behind its price, per stored token (see `uiMultiplier`). */
export function parseScreenerPrices(raw: unknown): Map<string, number> {
  const best = new Map<string, { usd: number; liquidity: number }>();
  for (const pair of Array.isArray(raw) ? (raw as { baseToken?: { address?: unknown }; priceUsd?: unknown }[]) : []) {
    const mint = pair?.baseToken?.address;
    const [usd, liquidity] = [Number(pair?.priceUsd), provenUsd(pair)];
    if (typeof mint !== 'string' || !(usd > 0) || !(liquidity >= RESCUE_MIN_USD)) continue;
    if (liquidity > (best.get(mint)?.liquidity ?? 0)) best.set(mint, { usd, liquidity });
  }
  return new Map([...best].map(([mint, { usd }]) => [mint, usd]));
}

export interface SolanaTokensOptions {
  /** Keeps names and last prices over a restart. */
  storage?: { get(key: string): string | undefined; set(key: string, value: string): void };
  /** Factor of a scaled token (xStocks), from its mint. */
  multiplier?(mint: string): Promise<number | undefined>;
}

/** Names, logos and prices of Solana tokens from Jupiter (keyless), cached a few minutes; DexScreener's while it is out. */
export class SolanaTokens {
  private readonly cache = new Map<string, { at: number; info: SolanaTokenInfo | null }>();
  private readonly pending = new Map<string, Promise<void>>();
  /** The last answer of Jupiter for each token (its price with the time). */
  private readonly kept = new Map<string, SolanaTokenInfo>(WELL_KNOWN.map((info) => [info.mint, info]));
  private readonly own = new Set<string>();

  constructor(
    private readonly requester: Requester | undefined,
    private readonly options: SolanaTokensOptions = {},
  ) {
    try {
      const list = JSON.parse(options.storage?.get(KEPT_KEY) ?? '[]') as unknown;
      for (const info of Array.isArray(list) ? (list as SolanaTokenInfo[]) : []) {
        if (typeof info?.mint === 'string' && typeof info.symbol === 'string' && Number.isInteger(info.decimals)) this.kept.set(info.mint, info);
      }
    } catch {
      // names come with the next answer
    }
  }

  /** The tokens of the wallet and its positions: long lists of others must not push them out of the memory. */
  remember(mints: Iterable<string>): void {
    for (const mint of mints) this.own.add(mint);
  }

  private keep(infos: Iterable<SolanaTokenInfo>): void {
    const now = Date.now();
    for (const { usdPrice, ...info } of infos) {
      const before = this.kept.get(info.mint);
      this.kept.delete(info.mint);
      if (before?.own) this.own.add(info.mint);
      this.kept.set(info.mint, { ...info, ...(usdPrice !== undefined ? { lastUsd: usdPrice, lastAt: now } : { lastUsd: before?.lastUsd, lastAt: before?.lastAt }) });
    }
    const known = new Set(WELL_KNOWN.map((info) => info.mint));
    const mine = (info: SolanaTokenInfo) => info.own === true || this.own.has(info.mint) || known.has(info.mint);
    const list = [...this.kept.values()];
    this.options.storage?.set(KEPT_KEY, JSON.stringify([...list.filter((info) => !mine(info)).slice(-KEPT_MAX), ...list.filter(mine).map((info) => ({ ...info, own: true }))]));
  }

  /**
   * Jupiter does not answer: what is known of the tokens, with DexScreener's price, else the last one. Those nobody knows
   * are missing. Asked again soon.
   */
  private async rescue(mints: string[]): Promise<Map<string, SolanaTokenInfo>> {
    const prices = new Map<string, number>();
    for (let i = 0; i < mints.length; i += 30) {
      try {
        const response = await this.requester!({ method: 'GET', url: `${DEXSCREENER_SOLANA}${mints.slice(i, i + 30).join(',')}` }, TIMEOUT_MS);
        if (response.status === 200) for (const [mint, usd] of parseScreenerPrices(JSON.parse(response.body))) prices.set(mint, usd);
      } catch {
        // the last prices then
      }
    }
    const out = new Map<string, SolanaTokenInfo>();
    for (const mint of mints) {
      const info = this.kept.get(mint);
      if (!info) continue;
      let usd = prices.get(mint);
      if (usd !== undefined && info.program === TOKEN_2022_PROGRAM) {
        // a scaled token: its price here is per shown token
        const factor = await this.options.multiplier?.(mint).catch(() => undefined);
        usd = factor === undefined ? undefined : usd / factor;
      }
      out.set(mint, usd === undefined ? { ...info, usdPrice: undefined } : { ...info, usdPrice: usd, rescued: true });
    }
    return out;
  }

  /** What is already known of a mint (no request): for logos while a list is drawn. */
  known(mint: string): SolanaTokenInfo | undefined {
    return this.cache.get(mint)?.info ?? undefined;
  }

  /**
   * Jupiter has answered for this mint and not checked it, or does not know it (fakes); undefined while nothing is known.
   * Funds, stocks and coins of a currency in the app's own lists are none of them.
   */
  unchecked(mint: string): boolean | undefined {
    if (rwaTokenOnSolana(mint) || solanaStock(mint) || currencyAt(RWA_SOLANA, mint)) return false;
    const entry = this.cache.get(mint);
    return entry && !entry.info?.verified;
  }

  get available(): boolean {
    return this.requester !== undefined;
  }

  /**
   * The token accounts of a wallet from Jupiter: the way when no RPC node serves getTokenAccountsByOwner (publicnode
   * wants a token for it, the official node refuses requests from a browser).
   */
  async holdings(owner: string): Promise<TokenHolding[]> {
    const json = (await this.get(`/ultra/v1/holdings/${owner}`)) as { tokens?: Record<string, unknown> };
    return parseJupiterHoldings(json);
  }

  /** Interest on dollars at Jupiter Lend, the best first (src/solana/lending.ts). */
  async lend(assets: ReadonlySet<string>): Promise<SolLend[]> {
    return parseLend(await this.get('/lend/v1/earn/tokens'), assets);
  }

  private async get(path: string): Promise<unknown> {
    if (!this.requester) throw new SolanaWalletError('Diese App-Version kann Jupiter nicht fragen. Bitte die App aktualisieren.');
    const response = await this.requester({ method: 'GET', url: `${JUPITER_API}${path}` }, TIMEOUT_MS);
    if (response.status !== 200) throw new SolanaWalletError(`Jupiter antwortet mit HTTP ${response.status}.`, busyCause(response.status));
    return JSON.parse(response.body) as unknown;
  }

  /**
   * Info of the mints (those Jupiter does not know are missing in the map). A mint already asked for waits for that
   * answer (Jupiter allows only a few calls in a row without a key). While Jupiter is out, names stay and prices are
   * DexScreener's (`rescued`) or missing (`lastUsd`); who asks for a fresh price (`maxAgeMs`) gets the error instead.
   */
  async info(mints: string[], maxAgeMs = INFO_TTL_MS): Promise<Map<string, SolanaTokenInfo>> {
    const now = Date.now();
    const unique = [...new Set(mints)];
    const others = new Map<string, Promise<void>>();
    const ask: string[] = [];
    for (const mint of unique) {
      const known = this.cache.get(mint);
      if (known && now - known.at <= maxAgeMs) continue;
      const pending = this.pending.get(mint);
      if (pending) others.set(mint, pending);
      else ask.push(mint);
    }
    const failed = new Set<Promise<void>>();
    const problems: unknown[] = [];
    const noted = (error: unknown) => void problems.push(error);
    await Promise.all([this.ask(ask, maxAgeMs).catch(noted), ...[...new Set(others.values())].map((job) => job.catch(() => void failed.add(job)))]);
    // the question of somebody else failed (who wants a fresh price gets the error, not the last price) or its answer is
    // too old for this one (the last price, while Jupiter is out): asked for ourselves
    const open = [...others].filter(([mint, job]) => {
      const known = this.cache.get(mint);
      return failed.has(job) || (known !== undefined && Date.now() - known.at > maxAgeMs);
    });
    if (open.length) await this.ask(open.map(([mint]) => mint), maxAgeMs).catch(noted);
    const out = new Map<string, SolanaTokenInfo>();
    for (const mint of unique) {
      const info = this.cache.get(mint)?.info;
      if (info) out.set(mint, info);
    }
    // one nobody can name now (an NFT) does not take the names and prices of the others with it
    if (problems.length && (maxAgeMs < INFO_TTL_MS || !out.size)) throw problems[0];
    return out;
  }

  /** Asks for these mints and keeps the answer; others that need them meanwhile wait for it. */
  private async ask(mints: string[], maxAgeMs: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < mints.length; i += 100) {
      const part = mints.slice(i, i + 100);
      const job = (async () => {
        let found: Map<string, SolanaTokenInfo>;
        let at: number;
        try {
          found = new Map(parseJupiterTokens(await this.get(`/tokens/v2/search?query=${part.join(',')}`)).map((info) => [info.mint, info]));
          at = Date.now();
          this.keep(found.values());
        } catch (error) {
          if (maxAgeMs < INFO_TTL_MS) throw error;
          found = await this.rescue(part);
          if (!found.size) throw error;
          at = Date.now() - INFO_TTL_MS + FAILED_AGAIN_MS;
        }
        for (const mint of part) if (found.has(mint) || at > Date.now() - FAILED_AGAIN_MS) this.cache.set(mint, { at, info: found.get(mint) ?? null });
      })();
      const done = job.finally(() => {
        for (const mint of part) if (this.pending.get(mint) === done) this.pending.delete(mint);
      });
      for (const mint of part) this.pending.set(mint, done);
      jobs.push(done);
    }
    await Promise.all(jobs);
  }

  /** Tokens matching a name, symbol or mint (checked ones first). */
  async search(term: string): Promise<SolanaTokenInfo[]> {
    const found = parseJupiterTokens(await this.get(`/tokens/v2/search?query=${encodeURIComponent(term.trim())}`));
    for (const info of found) this.cache.set(info.mint, { at: Date.now(), info });
    return found.sort((a, b) => Number(b.verified) - Number(a.verified) || (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  }
}

/** Amount typed by the user in raw units; scaled tokens (xStocks) by the ratio of raw to shown amount. */
export function rawAmount(text: string, holding: Pick<SolanaHolding, 'decimals' | 'amount' | 'uiAmount'>): bigint {
  let typed: bigint;
  try {
    typed = parseUnits(typedAmount(text), holding.decimals);
  } catch (error) {
    if (error instanceof AmountError) throw new SolanaWalletError(error.message);
    throw new SolanaWalletError(`Der Betrag ist keine Zahl mit höchstens ${holding.decimals} Nachkommastellen.`);
  }
  if (typed <= 0n) throw new SolanaWalletError('Der Betrag muss größer als 0 sein.');
  if (holding.amount <= 0n || !(holding.uiAmount > 0)) return typed;
  const shown = parseUnits(holding.uiAmount.toFixed(holding.decimals), holding.decimals);
  const plain = holding.amount;
  // within the rounding of a float: no scaling
  if (shown === 0n || Math.abs(Number(shown) / Number(plain) - 1) < 1e-9) return typed;
  return (typed * plain) / shown;
}

export function formatSol(lamports: bigint): string {
  return Number(formatUnits(lamports, SOL_DECIMALS)).toLocaleString('de-DE', { maximumFractionDigits: 6 });
}

export class SolanaWallet {
  private last?: SolanaBalances;

  constructor(
    readonly rpc: SolanaRpc,
    readonly tokens: SolanaTokens,
    private readonly pair: SolanaKeypair,
  ) {}

  get address(): string {
    return this.pair.address;
  }

  /** Last balances read (for the send dialog). */
  get known(): SolanaBalances | undefined {
    return this.last;
  }

  /**
   * All token accounts of the wallet: from the node, else from Jupiter's list (publicnode wants a token for
   * getTokenAccountsByOwner, the official node refuses browsers; the amounts are checked again by every simulation).
   */
  tokenAccounts(): Promise<TokenHolding[]> {
    return this.rpc
      .tokenHoldings(this.address)
      .catch((error: unknown) => (this.tokens.available ? this.tokens.holdings(this.address) : Promise.reject(error)));
  }

  async balances(): Promise<SolanaBalances> {
    const [lamports, accounts] = await Promise.all([this.rpc.balance(this.address), this.tokenAccounts()]);
    const byMint = new Map<string, SolanaHolding>();
    for (const account of accounts) {
      const held = byMint.get(account.mint);
      const ui = Number(account.uiAmount);
      if (held) {
        held.amount += account.amount;
        held.uiAmount += ui;
        held.accounts.push({ address: account.account, amount: account.amount });
      } else {
        byMint.set(account.mint, {
          mint: account.mint,
          symbol: account.mint.slice(0, 4),
          decimals: account.decimals,
          amount: account.amount,
          uiAmount: ui,
          program: account.program,
          accounts: [{ address: account.account, amount: account.amount }],
        });
      }
    }
    let infos = new Map<string, SolanaTokenInfo>();
    this.tokens.remember([...byMint.values()].filter((holding) => holding.amount > 0n).map((holding) => holding.mint));
    try {
      infos = await this.tokens.info([WSOL_MINT, ...byMint.keys()]);
    } catch {
      // without Jupiter: amounts without names and prices
    }
    const sol: SolanaHolding = {
      mint: NATIVE_SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: SOL_DECIMALS,
      amount: lamports,
      uiAmount: Number(formatUnits(lamports, SOL_DECIMALS)),
      logoUrl: infos.get(WSOL_MINT)?.logoUrl,
      accounts: [{ address: this.address, amount: lamports }],
      verified: true,
    };
    const price = (holding: SolanaHolding, info: SolanaTokenInfo | undefined) => {
      if (info?.usdPrice !== undefined) holding.usd = holding.uiAmount * info.usdPrice;
      else if (info?.lastUsd !== undefined && info.lastAt !== undefined && Date.now() - info.lastAt < LAST_PRICE_MS) {
        holding.usd = holding.uiAmount * info.lastUsd;
        holding.pricedAt = info.lastAt;
      }
    };
    price(sol, infos.get(WSOL_MINT));
    const tokens = [...byMint.values()].filter((holding) => holding.amount > 0n);
    for (const holding of tokens) {
      holding.accounts.sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
      const info = infos.get(holding.mint);
      const unchecked = this.tokens.unchecked(holding.mint);
      // (no answer is no verdict)
      if (unchecked !== undefined) holding.verified = !unchecked;
      if (!info) continue;
      holding.symbol = info.symbol;
      holding.name = info.name;
      holding.logoUrl = info.logoUrl;
      price(holding, info);
    }
    tokens.sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || a.symbol.localeCompare(b.symbol));
    const holdings = [sol, ...tokens];
    const oldest = holdings.flatMap((holding) => (holding.pricedAt !== undefined ? [holding.pricedAt] : []));
    this.last = {
      address: this.address,
      holdings,
      totalUsd: holdings.reduce((sum, holding) => sum + (holding.usd ?? 0), 0),
      updatedAt: Date.now(),
      ...(oldest.length ? { pricedAt: Math.min(...oldest) } : {}),
      ...(holdings.some((holding) => holding.amount > 0n) && holdings.every((holding) => holding.amount === 0n || holding.usd === undefined) ? { unpriced: true } : {}),
    };
    return this.last;
  }

  /** Checks a transfer and simulates it; nothing is signed yet. */
  async prepareSend(request: { mint: string; to: string; amount: string }): Promise<SolanaSendPlan> {
    const to = this.checkedReceiver(request.to);
    const balances = this.last ?? (await this.balances());
    const holding = balances.holdings.find((entry) => entry.mint === request.mint);
    if (!holding || holding.amount <= 0n) throw new SolanaWalletError('Davon hat die Wallet nichts.');
    const amount = rawAmount(request.amount, holding);
    if (amount > holding.amount) throw new SolanaWalletError('So viel hat die Wallet nicht.');
    const offCurve = !isOnCurve(publicKeyBytes(to));
    const instructions: Instruction[] = [setComputeUnitLimit(TRANSFER_UNITS), setComputeUnitPrice(TRANSFER_UNIT_PRICE)];
    let createsAccount = false;
    if (holding.mint === NATIVE_SOL) {
      instructions.push(transferSol(this.address, to, amount));
    } else {
      const program = holding.program ?? TOKEN_PROGRAM;
      const destination = associatedTokenAddress(to, holding.mint, program);
      const [existing] = await this.rpc.accounts([destination]);
      createsAccount = !existing;
      if (createsAccount) instructions.push(createAssociatedTokenAccountIdempotent(this.address, to, holding.mint, program));
      // from the fullest account (normally the associated one), as much as it holds
      const source = holding.accounts[0];
      if (source.amount < amount) throw new SolanaWalletError('Der Betrag liegt auf mehreren Token-Konten; sende höchstens den Betrag des größten.');
      instructions.push(transferChecked(source.address, holding.mint, destination, this.address, amount, holding.decimals, program));
    }
    const { blockhash } = await this.rpc.latestBlockhash();
    const message = parseMessage(compileLegacyMessage(this.address, instructions, blockhash));
    const fee = messageFee(message);
    const costLamports = fee + (createsAccount ? TOKEN_ACCOUNT_RENT : 0n);
    const spentSol = holding.mint === NATIVE_SOL ? amount : 0n;
    const solHolding = balances.holdings[0];
    if (solHolding.amount < spentSol + costLamports) {
      throw new SolanaWalletError(`Zu wenig SOL für die Gebühr: nötig sind ${formatSol(spentSol + costLamports)} SOL.`);
    }
    await this.simulate(message, instructions, holding.mint === NATIVE_SOL ? undefined : holding, amount, costLamports);
    const ui = holding.amount > 0n ? (holding.uiAmount * Number(amount)) / Number(holding.amount) : 0;
    return {
      mint: holding.mint,
      symbol: holding.symbol,
      to,
      amount,
      decimals: holding.decimals,
      uiAmount: ui,
      usd: holding.usd !== undefined && holding.amount > 0n ? (holding.usd * Number(amount)) / Number(holding.amount) : undefined,
      costLamports,
      createsAccount,
      offCurve,
      instructions,
    };
  }

  private checkedReceiver(typed: string): string {
    let to: string;
    try {
      publicKeyBytes(typed);
      to = typed.trim();
    } catch {
      throw new SolanaWalletError('Das ist keine Solana-Adresse (Base58, 32 bis 44 Zeichen).');
    }
    if (to === this.address) throw new SolanaWalletError('Das ist die eigene Adresse.');
    return to;
  }

  /** The NFTs of the wallet, positions too; `more`: it has more than the app lists. */
  async nfts(): Promise<{ nfts: SolanaNft[]; more: boolean }> {
    const nfts: SolanaNft[] = [];
    for (let page = 1; page <= NFT_PAGES; page++) {
      const found = parseAssets(await this.rpc.ask('getAssetsByOwner', { ownerAddress: this.address, page, limit: NFTS_PER_PAGE, options: { showCollectionMetadata: true } }));
      nfts.push(...found.nfts);
      if (found.count < NFTS_PER_PAGE) return { nfts, more: false };
    }
    return { nfts, more: true };
  }

  /** Checks the transfer of an NFT and simulates it; nothing is signed yet. */
  async prepareNftSend(nft: SolanaNft, title: string, typed: string, count = '1'): Promise<SolanaSendPlan> {
    const to = this.checkedReceiver(typed);
    if (isPosition(nft)) throw new SolanaWalletError(POSITION_STAYS);
    if (nft.frozen) throw new SolanaWalletError('Dieses NFT ist gesperrt (von seiner Sammlung oder weil es gestakt ist) und lässt sich gerade nicht senden.');
    if (to === nft.contract) throw new SolanaWalletError('Das ist die Adresse des NFTs selbst: Dorthin gesendet wäre es verloren.');
    const held = BigInt(nft.amount ?? '1');
    if (!/^\d{1,18}$/.test(count.trim()) || BigInt(count) <= 0n) throw new SolanaWalletError('Wie viele? Bitte eine ganze Zahl ab 1.');
    const amount = BigInt(count);
    if (amount > held) throw new SolanaWalletError(`So viele hat die Wallet nicht (${held}).`);
    let transfer;
    try {
      transfer = await nftTransfer(this.rpc, this.address, to, nft, amount);
    } catch (error) {
      if (error instanceof NftTransferError) throw new SolanaWalletError(error.message);
      throw error;
    }
    const { instructions, cost, sources } = transfer;
    const { blockhash } = await this.rpc.latestBlockhash();
    const message = parseMessage(compileLegacyMessage(this.address, instructions, blockhash));
    const costLamports = messageFee(message) + cost;
    const sol = await this.rpc.balance(this.address);
    if (sol < costLamports) throw new SolanaWalletError(`Zu wenig SOL für die Gebühr: nötig sind ${formatSol(costLamports)} SOL.`);
    await this.simulate(message, instructions, sources.length ? { mint: nft.contract, accounts: sources.map((address) => ({ address })) } : undefined, sources.length ? amount : 0n, costLamports);
    return {
      mint: nft.contract,
      symbol: title,
      to,
      amount,
      decimals: 0,
      uiAmount: Number(amount),
      costLamports,
      createsAccount: cost >= TOKEN_ACCOUNT_RENT,
      offCurve: !isOnCurve(publicKeyBytes(to)),
      instructions,
      what: amount > 1n ? `${amount}-mal ${title}` : title,
    };
  }

  private async simulate(
    message: ReturnType<typeof parseMessage>,
    instructions: Instruction[],
    token: { mint: string; accounts: { address: string }[] } | undefined,
    amount: bigint,
    costLamports: bigint,
  ): Promise<void> {
    checkMessage(message, this.address, new Set([SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM, ...NFT_PROGRAMS]));
    const watched = await this.watchList(message, token ? token.accounts.map((account) => account.address) : []);
    const before = await this.rpc.accounts(watched);
    const result = await this.rpc.simulate(unsignedTransaction(compileLegacyMessage(this.address, instructions, message.recentBlockhash)), watched);
    if (result.err) throw new SolanaWalletError(`Die Simulation scheitert: ${simulationText(result.err, result.logs)}`);
    try {
      checkSimulation(watched, before, result.accounts, {
        owner: this.address,
        programs: new Set(),
        spend: { mint: token?.mint, amount },
        maxSolCost: costLamports,
        networkFee: messageFee(message),
      });
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaWalletError(error.message);
      throw error;
    }
  }

  /** Signs with a fresh blockhash and sends; resolves with the signature once confirmed. */
  /** `signed` hears of the transaction before it goes out. */
  async send(plan: SolanaSendPlan, onStatus?: (text: string) => void, signed?: (sent: { signature: string; lastValidBlockHeight: number }) => void): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.rpc.latestBlockhash();
    const transaction = parseTransaction(unsignedTransaction(compileLegacyMessage(this.address, plan.instructions, blockhash)));
    const bytes = this.sign(transaction);
    signed?.({ signature: transactionId(bytes), lastValidBlockHeight });
    return sendAndConfirm(this.rpc, bytes, lastValidBlockHeight, onStatus);
  }

  /**
   * The accounts a check compares before and after a simulation: the wallet and those of `candidates` (its token
   * accounts, also ones that do not exist yet) that the transaction may write. An account it cannot write cannot
   * change, and the node returns at most as many accounts as the transaction has.
   */
  async watchList(message: ParsedMessage, candidates: Iterable<string>): Promise<string[]> {
    const writable = new Set(await this.writableAccounts(message));
    const list = [this.address];
    for (const address of candidates) if (address !== this.address && writable.has(address) && !list.includes(address)) list.push(address);
    return list;
  }

  /** Every account the transaction can write: its writable static keys and those of its lookup tables. */
  async writableAccounts(message: ParsedMessage): Promise<string[]> {
    return [...writableAccounts(message, await this.lookupTables(message))];
  }

  /** The address lookup tables a transaction uses, read from the chain (one that cannot be read is missing). */
  async lookupTables(message: ParsedMessage): Promise<LookupTable[]> {
    if (!message.lookups.length) return [];
    const addresses = message.lookups.map((lookup) => lookup.table);
    const accounts = await this.rpc.accounts(addresses);
    return addresses.flatMap((address, i) => {
      const table = accounts[i] ? parseLookupTable(address, accounts[i]!.data) : undefined;
      return table ? [table] : [];
    });
  }

  /** Signs a transaction that was checked before (only the wallet's own code calls this). */
  sign(transaction: ReturnType<typeof parseTransaction>): Uint8Array {
    return signTransaction(transaction, this.pair);
  }

  /**
   * The wallet's own signature in its slot of a transaction a page built and the user agreed to; the other
   * signatures stay as they are, also empty ones (the page adds them later).
   */
  signOwn(transaction: ReturnType<typeof parseTransaction>): Uint8Array {
    return serializeTransaction(addSignature(transaction, this.pair).signatures, transaction.messageBytes);
  }

  /** Signature of a message a page asked for (the user agreed; it is no transaction, checked before). */
  signMessage(message: Uint8Array): Uint8Array {
    return signBytes(this.pair, message);
  }
}

/** Short reason of a failed simulation: the program's own message if its log has one. */
export function simulationText(err: unknown, logs: string[]): string {
  const lines = [...logs].reverse();
  const anchor = lines.find((line) => line.includes('Error Message:'));
  const message = anchor ? anchor.slice(anchor.indexOf('Error Message:') + 15) : lines.find((line) => /Error: |insufficient|failed:/.test(line));
  const text = message?.replace(/^Program log: /, '').replace(/^Program \w+ /, '') ?? JSON.stringify(err);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

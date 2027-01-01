// Solana in the app: the card on the overview (set up with a seed phrase, a key from Phantom or a new one; balances,
// receive, send) and the mode "Solana" of the tab Swap (best of Jupiter, Raydium and Relay). The key is kept in the
// app's vault next to the EVM key (see vault-secret.ts); only signed transactions leave the phone.
import { amountHint } from '../numbers.ts';
import { formatUnits } from 'ethers';
import type { PostFn } from '../http.ts';
import type { MarketPrice } from '../market-price.ts';
import type { FinderPool, SolanaPoolRef } from '../pools.ts';
import { RWA_TOKENS } from '../rwa.ts';
import { isSolanaAddress } from '../solana/base.ts';
import { exportPrivateKey, newSolanaKeypair, solanaFromMnemonic, solanaFromPrivateKey, type SolanaKeypair } from '../solana/keys.ts';
import { NATIVE } from '../bots.ts';
import { NATIVE_SOL, SOLANA_DOLLARS, SOL_DECIMALS, USDC_MINT, USDT_MINT, WSOL_MINT } from '../solana/programs.ts';
import { SolanaRpc } from '../solana/rpc.ts';
import type { SolLend } from '../solana/lending.ts';
import { SOL_STAKE_TOKENS, type SolStaking } from '../solana/staking.ts';
import { parseSeedPhrase } from '../wallet.ts';
import { type Child, amount as amountText, compactUsd, h, money, onChoice, percent, shortAddress, time } from './dom.ts';
import { shownSign } from '../currency.ts';
import type { LogBuffer } from './engine.ts';
import type { HomeToken } from './home-tokens.ts';
import { icon } from './icons.ts';
import { swapBoxes } from './swap-boxes.ts';
import { type Scanned, readLink } from './payment-link.ts';
import { plainLine } from '../readable.ts';
import { NO_LOGO, famousName } from '../fund-tokens.ts';
import { chainLogoUrl, inlineLogo, tokenAvatar } from './logos.ts';
import type { SolanaSide } from './bridge.ts';
import { type RelayClient, type Requester, SOLANA_CHAIN_ID } from './relay.ts';
import type { TaxToken } from './tax-ui.ts';
import type { KeyValueStorage } from './platform.ts';
import { SolanaBotWallet } from './solana-bot.ts';
import { SolanaPositions, type SolanaPositionsHooks } from './solana-positions.ts';
import type { Proven } from './unproven.ts';
import { SolanaPositionsView } from './solana-positions-ui.ts';
import { SOURCE_NAMES, SolanaRefusedError, type SolanaSwapPlan, type SolanaSwapSource, SolanaTrader, takenQuote } from './solana-swap.ts';
import { type WayLine, behindBest, waysList } from './swap-ways-ui.ts';
import {
  type SolanaBalances,
  type SolanaHolding,
  type SolanaTokenInfo,
  SolanaTokens,
  SolanaWallet,
  formatSol,
  rawAmount,
} from './solana-wallet.ts';
import type { SolanaNft } from '../solana/nft.ts';
import { NFT_ADVICE } from './send-ui.ts';
import type { WorthToken } from './worth-history.ts';

export const SOLSCAN = 'https://solscan.io';
/** Issued by the same company on every chain: one line in the list of tokens, by their mint (never by their name). */
const SAME_COINS = new Map([
  [USDC_MINT, 'USDC'],
  [USDT_MINT, 'USDT'],
]);

/** An NFT (a position of Orca or Raydium and the like: one unit, no decimals, no price): not a token to send or swap. */
export function isNft(holding: SolanaHolding): boolean {
  return holding.mint !== NATIVE_SOL && holding.decimals === 0 && holding.amount === 1n && holding.usd === undefined;
}

const BALANCES_MAX_AGE_MS = 60_000;
/** When the positions were last searched for, per wallet (up to 2.3.2). */
const OLD_SEARCH_KEY = 'solanaPositionSearch';
/** A plan older than this is asked for again before it is sent. */
const PLAN_MAX_AGE_MS = 30_000;
/** SOL that "Max" leaves for fees and new token accounts. */
const SOL_RESERVE = 10_000_000n;
const SLIPPAGES = [10, 50, 100, 300];

export interface SolanaEntry {
  kind: 'send' | 'swap';
  title: string;
  detail?: string;
}

/** The wallet's history, for what goes out on Solana. */
export interface SolanaRecord {
  /** It goes out now. */
  sent(entry: SolanaEntry & { signature: string; validUntil: number }): void;
  /** It is through; `first`: the id it had when it went out. */
  done(first: string | undefined, entry: SolanaEntry & { signature: string }): void;
  failed(signature: string): void;
  drop(signature: string): void;
}

export interface SolanaViewHooks {
  /** What worked with real money already (src/app/unproven.ts). */
  proven?: Proven;
  requester: Requester | undefined;
  /** DexScreener's prices of Solana's tokens (src/market-price.ts). */
  market?: MarketPrice;
  /** The directory's pools of a DEX on Solana, with today's numbers. */
  listed?: SolanaPositionsHooks['listed'];
  /** Relay's client of the app (one of the sources of a swap), with the user's API key. */
  relay: RelayClient;
  post: PostFn;
  /** The app's storage (the Solana positions live here). */
  storage: KeyValueStorage;
  /** Opens the form for a payment as soon as the balance is read (`sendDialog`). */
  send(): void;
  /** What a sale means for the tax (src/app/tax-ui.ts). */
  taxNote?(sale: TaxToken): HTMLElement | null;
  /** A transaction of the Solana wallet landed (for the ledger). */
  landed?(signature: string, name?: { kind?: string; title?: string }): void;
  /** The Solana key from the vault (Phantom's format) or undefined. */
  loadSecret(): string | undefined;
  /** Stores (undefined: removes) the Solana key in the vault next to the EVM key; throws if that fails. */
  saveSecret(secret: string | undefined): void;
  toast(text: string, error?: boolean): void;
  openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close?: string): void;
  /** Goes on with an answer only while the sheet that asked for it is still there. */
  whileOpen<T>(go: (answer: T) => void): (answer: T) => void;
  /** Fingerprint or PIN, one trade at a time, each step as a message. */
  runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>): Promise<void>;
  authenticate(title: string): Promise<boolean>;
  /** Blocks screenshots while a key is on the screen. */
  setSecure(secure: boolean): void;
  copyText(text: string): void;
  /** Who the wallet knows on Solana: as on the EVM chains (address-book.ts), with the warning of an address that only looks like a known one. */
  receivers: {
    /** The address of a typed contact, else the text itself. */
    addressOf(text: string): string;
    lines(address: string, advice?: string): HTMLElement[];
    choices(pick: (address: string) => void): HTMLElement | null;
    used(address: string): void;
  };
  /** Opens the scanner; unset where there is no camera. */
  scan?(onText: (text: string) => void): void;
  /** A code or link that is not meant for Solana. */
  route(scanned: Scanned): void;
  /** The clipboard for secrets, with what happens to it said to the user. */
  copySecret(text: string): void;
  openUrl(url: string): void;
  /** A DEX page: in the app's browser with the wallet where the app can (Android), else in the phone's browser. */
  openPage(url: string): void;
  qr(text: string): Element;
  secretField(rows: number, placeholder: string, label: string): HTMLTextAreaElement;
  /** Opens the tab Swap at "Solana", with a token to buy. */
  /** The hint for a better pool of a position's pair (undefined pools or none better: null). */
  poolHint(ref: SolanaPoolRef, slotId: string): HTMLElement | null;
  rangeStrip(pool: FinderPool): HTMLElement;
  rangeAprs(pool: FinderPool, usd: number): Promise<{ percent: number; apr: number | undefined }[] | undefined>;
  openSwap(preset?: { mint: string; symbol: string; pay?: string }): void;
  openBridge(): void;
  /** The page of all NFTs of the bot's account. */
  openNfts(): void;
  /** What staked SOL yields (the pool finder's list; empty until it is read). */
  staking(): readonly SolStaking[];
  /** The app's limit of rebalances in 24 hours (0: none). */
  dailyLimit(): number;
  /** A protection of the position is about to close it. */
  guarded(id: string): boolean;
  /** A position goes on as another one (`name`), opened anew elsewhere. */
  succeeded(before: string, now: string, name: string): void;
  /** A message on the phone (a Solana position needs SOL, was closed …). */
  notify(text: string): void;
  /** Annual volatility of a pair by its symbols, where GeckoTerminal has no candles of the pool. */
  volatility(symbolA: string, symbolB: string): Promise<number | undefined>;
  /** The protection of a Solana position (tab "Bots") and its form. */
  guard(slotId: string): { text: string; watching: boolean } | undefined;
  editGuard(slotId: string): void;
  /** Draw the page again. */
  changed(): void;
  /** Keeps a sent transaction in the wallet's history (with a link to Solscan). */
  record: SolanaRecord;
  log: LogBuffer;
  errorText(error: unknown): string;
}

interface Choice {
  mint: string;
  symbol: string;
  name?: string;
  logoUrl?: string;
  /** Undefined: Jupiter has not said yet. */
  verified?: boolean;
}

/** Large coins on Solana (mint, symbol, name), checked at Jupiter on 2026-12-22: verified, more than 100,000 $ liquidity. */
const SOLANA_COINS: readonly [string, string, string][] = [
  ['cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'cbBTC', 'Coinbase Wrapped BTC'],
  ['3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', 'WBTC', 'Wrapped BTC (Portal)'],
  ['7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', 'ETH', 'Ether (Portal)'],
  ['JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', 'JUP', 'Jupiter'],
  ['4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', 'RAY', 'Raydium'],
  ['orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', 'ORCA', 'Orca'],
  ['jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', 'JTO', 'Jito'],
  ['HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', 'PYTH', 'Pyth Network'],
  ['rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', 'RENDER', 'Render'],
  // (looked up on 2026-12-24; every other checked coin comes from Jupiter's search)
  ['98sMhvDwXj1RQi5c5Mndm3vPe9cBqPrbLaufMXFNMh5g', 'HYPE', 'Hyperliquid'],
  ['A7bdiYdS5GjqGFtxf17ppRHtDKPkkRqbKtR27dxvQXaS', 'ZEC', 'Zcash'],
  ['6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN', 'TRUMP', 'Official Trump'],
  ['2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv', 'PENGU', 'Pudgy Penguins'],
  ['DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', 'Bonk', 'Bonk'],
  ['EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', '$WIF', 'dogwifhat'],
  ['pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', 'PUMP', 'Pump.fun'],
  ['9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump', 'Fartcoin', 'Fartcoin'],
  ['LinkhB3afbBKb2EQQu7s7umdZceV3wcvAUJhQAfQ23L', 'LINK', 'Chainlink'],
  ['DoGEV7LASBkQbibMc5k5vKnTZoMg423GpJ5QtJEGfm7R', 'DOGE', 'Dogecoin'],
  ['9gP2kCy3wA1ctvYWQk75guqXuHfrEomqydHLtcTCqiLa', 'BNB', 'BNB'],
  ['avaxGHCq3T7hoxd73oY2KY9hJSTaeMibXvHy5KNzh5D', 'AVAX', 'Avalanche'],
  ['CrAr4RRJMBVwRsZtT62pEhfA9H5utymC2mVx8e7FreP2', 'MON', 'Monad'],
  ['GbbesPbaYh5uiAZSYNXTc7w9jty1rpg3P9L4JeN4LkKc', 'TRX', 'TRON'],
  ['85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', 'W', 'Wormhole'],
  ['KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS', 'KMNO', 'Kamino'],
  ['MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5', 'MEW', 'cat in a dogs world'],
  ['7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'POPCAT', 'Popcat'],
  ['FUAfBo2jgks6gB4Z4LfZkqSZgzNucisEHqnNebaRxM1P', 'MELANIA', 'Melania Meme'],
  ['Grass7B4RdKfBCjTKgSqnXkqjwiGvQyFbuSCUJr3XXjs', 'GRASS', 'Grass'],
  ['hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux', 'HNT', 'Helium'],
  ['METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL', 'MET', 'Meteora'],
  ['3iQL8BFS2vE7mww4ehAqQHAsbmRNCrPxizWAT2Zfyr9y', 'VIRTUAL', 'Virtuals'],
  ['uniHfuPhEQSrtpzXpJZDCSq53yaejKKpNhFUiKoHKHV', 'UNI', 'Uniswap'],
];

/** Tokens to buy without a search: SOL, the dollar stablecoins, large coins, staked SOL and the ETF tokens with a pool. */
function baseChoices(): Choice[] {
  const out: Choice[] = [
    { mint: NATIVE_SOL, symbol: 'SOL', name: 'Solana', verified: true },
    { mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin', verified: true },
    { mint: USDT_MINT, symbol: 'USDT', name: 'Tether', verified: true },
  ];
  const etfs = RWA_TOKENS.filter((token) => token.solana && token.solana.liquidityUsd >= 1_000).sort(
    (a, b) => b.solana!.liquidityUsd - a.solana!.liquidityUsd,
  );
  for (const [mint, symbol, name] of SOLANA_COINS) out.push({ mint, symbol, name, verified: true });
  for (const token of SOL_STAKE_TOKENS) out.push({ mint: token.mint, symbol: token.symbol, name: `Gestaktes SOL (${token.name})`, verified: true });
  for (const token of etfs) out.push({ mint: token.solana!.address, symbol: token.symbol, name: token.name, verified: true });
  return out;
}

function solanaAvatar({ symbol, logoUrl, verified }: { symbol: string; logoUrl?: string; verified?: boolean }, withChain = true): HTMLElement {
  const avatar = tokenAvatar(symbol, undefined, undefined, verified === false && famousName(symbol) ? NO_LOGO : logoUrl, false);
  const badge = withChain ? chainLogoUrl('solana') : undefined;
  if (badge) {
    const img = document.createElement('img');
    img.className = 'chain-badge';
    img.alt = '';
    img.src = badge;
    avatar.appendChild(img);
  }
  return avatar;
}

/** An amount as wallets show it: `multiplier` is the factor of a scaled Token-2022 mint (xStocks), else 1. */
function units(raw: bigint, decimals: number, multiplier = 1): string {
  return amountText(Number(formatUnits(raw, decimals)) * multiplier);
}

/** Interest on dollars is asked for again after this long, and offered from this many dollars in the wallet on. */
const LEND_MAX_AGE_MS = 30 * 60_000;
const LEND_MIN_USD = 20;
/** Balances that could not be read are asked for again by the page after this time at the earliest. */
const LOAD_RETRY_MS = 15_000;

/** A token a bot can pay with or buy on Solana. */
export interface SolanaBotChoice {
  /** Its name in words ("Hyperliquid"), for a search. */
  name?: string;
  /** `native` or the mint. */
  token: string;
  symbol: string;
  /** What the wallet holds, as wallets show it. */
  amount: number;
  usd?: number;
  stable: boolean;
  /** Not checked by Jupiter: it may only bear a coin's name. */
  unchecked?: true;
}

/** Dollars both sides of a swap are worth: the market's by the trader's offer, else by Jupiter's prices. */
function planWorth(plan: SolanaSwapPlan): { usdIn?: number; usdOut?: number } {
  const taken = takenQuote(plan);
  if (taken.usd) return { usdIn: taken.usd.in, usdOut: taken.usd.out };
  const { output: out } = plan;
  return {
    ...(plan.input.usd !== undefined ? { usdIn: plan.input.usd } : {}),
    ...(out.usdPrice !== undefined ? { usdOut: Number(formatUnits(taken.outAmount, out.decimals)) * (out.uiMultiplier ?? 1) * out.usdPrice } : {}),
  };
}

/** All of a balance for an amount field, digit for digit (scaled tokens as the wallet shows them, never a digit more). */
export function allOf(holding: Pick<SolanaHolding, 'amount' | 'decimals' | 'uiAmount'>): string {
  const exact = formatUnits(holding.amount, holding.decimals);
  const digits = Math.min(8, holding.decimals);
  const scaled = Math.abs(holding.uiAmount / Number(exact) - 1) > 1e-9;
  const text = scaled ? (Math.floor(holding.uiAmount * 10 ** digits) / 10 ** digits).toFixed(digits) : exact;
  return (text.includes('.') ? text.replace(/\.?0+$/, '') : text).replace('.', ',');
}

/** What a scanned address or a Solana Pay link asks for (payment-link.ts). */
export type SolanaPayRequest = Extract<Scanned, { kind: 'pay' }>;

/** What a swap costs against the market, to see before it runs (nothing where a price is missing or seems wrong). */
function costBox(usdIn: number | undefined, usdOut: number | undefined): HTMLElement | null {
  if (usdIn === undefined || usdOut === undefined || !(usdIn > 0)) return null;
  const cost = usdIn - usdOut;
  const share = (cost / usdIn) * 100;
  if (share < 0) return null;
  const percent = share.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  // (less than can be written is not nothing)
  const text = cost < 0.005 ? `Kostet weniger als 0,01 ${shownSign()}` : `Kostet etwa ${money(cost)} (${/[1-9]/.test(percent) ? percent : 'unter 0,01'}\u00a0%)`;
  return h('p', { class: `solana-cost${share >= 1 ? ' high' : ''}` }, text);
}

/** What a swap costs, how thin its pool is for the amount, and that nobody can tell where a price is missing. */
function worthNotes(plan: SolanaSwapPlan): (HTMLElement | null)[] {
  const { usdIn, usdOut } = planWorth(plan);
  const impact = takenQuote(plan).priceImpactPct;
  return [
    costBox(usdIn, usdOut),
    impact !== undefined && impact > 1
      ? h('p', { class: 'small warning' }, `Preiswirkung ${impact.toLocaleString('de-DE', { maximumFractionDigits: 2 })} %: der Pool ist für diesen Betrag dünn.`)
      : null,
    usdIn === undefined || usdOut === undefined
      ? h('p', { class: 'small warning' }, `Den Dollarkurs von ${usdOut === undefined ? plan.output.symbol : plan.input.symbol} kennt die App nicht: Ob das Angebot gut ist, kann sie nicht prüfen. Vergleich es vorher mit dem Kurs auf einer anderen Seite.`)
      : null,
  ];
}

export class SolanaView {
  /** Goes up with every change, part of the page's signature. */
  version = 0;
  private readonly rpc: SolanaRpc;
  private readonly tokens: SolanaTokens;
  wallet?: SolanaWallet;
  private trader?: SolanaTrader;
  private keyError = '';
  private balances?: SolanaBalances;
  private loading = false;
  private loadError = '';
  /** When the balances could not be read last (0: they could). */
  private failedAt = 0;
  private readonly form = { from: NATIVE_SOL, to: USDC_MINT, amount: '', slippageBps: 50 };
  private plan?: SolanaSwapPlan;
  /** The way somebody chose for these two tokens (undefined: the best one), and those that were just tried in vain. */
  private way?: SolanaSwapSource;
  private readonly refused = new Set<SolanaSwapSource>();
  private quoting = false;
  private swapMessage = '';
  private search = '';
  private searching = false;
  private found: Choice[] = [];
  /** Interest on dollars (Jupiter Lend), read again after half an hour. */
  private lend: SolLend[] = [];
  private lendAskedAt = 0;
  /** A token chosen in a search or from the ETF tab (kept in the list of targets). */
  private extra?: Choice;
  private swapElement?: { key: string; element: HTMLElement };
  /** Positions on Orca and Raydium, with the bot that rebalances them. */
  readonly positions: SolanaPositions;
  /** The wallet for savings plans and price orders (bot-runner.ts). */
  readonly botWallet: SolanaBotWallet;
  private readonly positionsView: SolanaPositionsView;

  constructor(private readonly hooks: SolanaViewHooks) {
    this.rpc = new SolanaRpc(hooks.post);
    this.rpc.report = (signature, name) => hooks.landed?.(signature, name);
    this.tokens = new SolanaTokens(hooks.requester, { storage: hooks.storage, multiplier: async (mint) => (await this.rpc.mintInfo(mint))?.uiMultiplier ?? 1 });
    this.positions = new SolanaPositions({
      storage: hooks.storage,
      requester: hooks.requester,
      rpc: this.rpc,
      tokens: this.tokens,
      log: (level, text, label) => {
        hooks.log.push(level, undefined, text, label);
        hooks.log.flush();
      },
      changed: () => hooks.changed(),
      dailyLimit: () => hooks.dailyLimit(),
      guarded: (id) => hooks.guarded(id),
      succeeded: (before, slot) => hooks.succeeded(before, slot.id, this.positions.label(slot)),
      notify: (text) => hooks.notify(text),
      volatility: (a, b) => hooks.volatility(a, b),
      ...(hooks.market ? { market: hooks.market } : {}),
      ...(hooks.listed ? { listed: hooks.listed } : {}),
    });
    this.botWallet = new SolanaBotWallet(() => (this.wallet && this.trader ? { wallet: this.wallet, trader: this.trader } : undefined), this.positions);
    this.positionsView = new SolanaPositionsView({
      positions: this.positions,
      holdings: () => this.balances?.holdings ?? [],
      hasWallet: () => this.wallet !== undefined,
      setupWallet: () => this.setupDialog(),
      toast: (text, error) => hooks.toast(text, error),
      openDialog: (title, content, action, onAction, onClose, close) => hooks.openDialog(title, content, action, onAction, onClose, close),
      runTrade: (title, run) => hooks.runTrade(title, run),
      openUrl: (url) => hooks.openUrl(url),
      openPage: (url) => hooks.openPage(url),
      reloadBalances: () => this.reload(),
      openBridge: () => hooks.openBridge(),
      guard: (slotId) => hooks.guard(slotId),
      editGuard: (slotId) => hooks.editGuard(slotId),
      errorText: (error) => hooks.errorText(error),
      poolHint: (ref, slotId) => hooks.poolHint(ref, slotId),
      rangeStrip: (pool) => hooks.rangeStrip(pool),
      rangeAprs: (pool, usd) => hooks.rangeAprs(pool, usd),
    });
    this.reloadKey();
  }

  /** The Solana positions in the short list of the overview, like those of the EVM chains. */
  summaryRows(onOpen: (id: string) => void): HTMLElement[] {
    return this.wallet ? this.positionsView.summaryRows(onOpen) : [];
  }

  /** Open fees and rewards of all positions read so far. */
  openEarnings(): { usd: number; count: number } {
    const known = this.positions.list.map((slot) => this.positions.view(slot.id)?.earnedUsd).filter((usd) => usd !== undefined);
    return { usd: known.reduce((sum, usd) => sum + usd, 0), count: known.length };
  }

  /** Rebalances, compounds and changes of the Solana positions for the history of all positions. */
  historyLines(): { at: number; line: () => HTMLElement }[] {
    return this.positionsView.historyLines();
  }

  /** The section "Solana-Positionen" of the tab Positionen. */
  positionsSection(): HTMLElement | null {
    return this.positionsView.section();
  }

  /** Pools of a token on Orca and Raydium to open a position in (ETF tab). */
  /** Adding a Solana position (tab "DEXe" of Orca or Raydium). */
  addSection(): HTMLElement {
    return this.positionsView.addSection();
  }

  /** "Im Bot anlegen" at a Solana pool of the pool finder. */
  pairPoolsDialog(pair: Parameters<SolanaPositionsView['pairPoolsDialog']>[0]): void {
    if (this.wallet && !this.balances) this.refresh(0);
    this.positionsView.pairPoolsDialog(pair);
  }

  poolsDialog(mint: string, symbol: string): void {
    if (this.wallet && !this.balances) this.refresh(0);
    this.positionsView.poolsDialog(mint, symbol);
  }

  /** The bot's round for the Solana positions (after each check of the EVM positions). */
  async runPositions(): Promise<void> {
    if (this.wallet) await this.positions.run();
  }

  /** What a transaction of the wallet moved, for the ledger; undefined while the node does not know it. */
  async readTransaction(signature: string): Promise<{ flows: Map<string, bigint>; gas: bigint } | undefined> {
    if (!this.wallet) throw new Error('Keine Solana-Wallet');
    const read = await this.rpc.transactionFlows(signature, this.wallet.address);
    return read && { flows: read.flows, gas: read.fee };
  }

  async tokenMeta(mint: string): Promise<{ symbol: string; decimals: number } | undefined> {
    const info = (await this.tokens.info([mint], 24 * 3_600_000)).get(mint);
    return info && { symbol: info.symbol, decimals: info.decimals };
  }

  /** Dollar price of a token from Jupiter (the bots' forms; `native` is SOL). */
  async priceOf(token: string): Promise<number | undefined> {
    const mint = token === NATIVE || token === NATIVE_SOL ? WSOL_MINT : token;
    return (await this.tokens.info([mint], 10_000)).get(mint)?.usdPrice;
  }

  /** Jupiter's price of a token with the money behind it (the stablecoin watch). */
  async marketOf(mint: string): Promise<{ usd: number; liquidityUsd: number } | undefined> {
    const info = (await this.tokens.info([mint], 50_000)).get(mint);
    return info?.usdPrice === undefined ? undefined : { usd: info.usdPrice, liquidityUsd: info.liquidityUsd ?? 0 };
  }

  /** What a dollar token brings in another dollar when it is really sold: the watch's second source. */
  async dollarRate(mint: string): Promise<{ other: string; rate: number } | undefined> {
    if (!this.trader) return undefined;
    const other = mint === USDC_MINT ? USDT_MINT : USDC_MINT;
    const infos = await this.tokens.info([mint, other], 24 * 3_600_000);
    const [from, to] = [infos.get(mint), infos.get(other)];
    if (!from || !to) return undefined;
    return { other, rate: await this.trader.rate({ mint, decimals: from.decimals }, { mint: other, decimals: to.decimals }) };
  }

  /** Tokens for the bots' forms: what the wallet holds, and the coins of the swap's list; undefined without a wallet. */
  botTokens(): SolanaBotChoice[] | undefined {
    if (!this.wallet) return undefined;
    setTimeout(() => this.refresh(), 0);
    const holdings = this.balances?.holdings ?? [];
    const held = new Map(holdings.map((holding) => [holding.mint, holding]));
    const nfts = new Set(holdings.filter(isNft).map((holding) => holding.mint));
    const own = this.choices().filter((choice) => !nfts.has(choice.mint)).sort((a, b) => Number(b.mint === NATIVE_SOL) - Number(a.mint === NATIVE_SOL) || (held.get(b.mint)?.usd ?? 0) - (held.get(a.mint)?.usd ?? 0));
    return own.map((choice) => ({
      token: choice.mint === NATIVE_SOL ? NATIVE : choice.mint,
      symbol: choice.symbol,
      ...(choice.name ? { name: choice.name } : {}),
      amount: held.get(choice.mint)?.uiAmount ?? 0,
      usd: held.get(choice.mint)?.usd,
      stable: SOLANA_DOLLARS.has(choice.mint),
      ...(held.get(choice.mint)?.verified === false ? { unchecked: true as const } : {}),
    }));
  }

  /** Coins by name, symbol or mint, as Jupiter knows them (a savings plan's search). */
  async findTokens(term: string): Promise<SolanaTokenInfo[]> {
    return isSolanaAddress(term) ? [...(await this.tokens.info([term])).values()] : this.tokens.search(term);
  }

  private bump(): void {
    this.version++;
    this.hooks.changed();
  }

  /** The vault was empty or not readable when the app started and has a key by now: the Solana wallet comes with it. */
  loadKeyIfMissing(): void {
    if (!this.wallet) this.reloadKey();
  }

  /** Reads the key from the vault again (after setting up or removing it). */
  reloadKey(): void {
    this.keyError = '';
    let secret: string | undefined;
    try {
      secret = this.hooks.loadSecret();
    } catch (error) {
      this.keyError = `Der gespeicherte Solana-Schlüssel ist gerade nicht lesbar (${this.hooks.errorText(error)}).`;
    }
    const old = this.wallet?.address;
    if (!secret) {
      this.wallet = undefined;
      this.trader = undefined;
    } else {
      try {
        const pair = solanaFromPrivateKey(secret);
        if (pair.address !== old) {
          this.wallet = new SolanaWallet(this.rpc, this.tokens, pair);
          this.trader = new SolanaTrader(this.wallet, this.hooks.requester, this.hooks.relay);
        }
      } catch (error) {
        this.wallet = undefined;
        this.trader = undefined;
        this.keyError = `Der gespeicherte Solana-Schlüssel ist ungültig (${this.hooks.errorText(error)}).`;
      }
    }
    if (this.wallet?.address !== old) {
      this.balances = undefined;
      this.plan = undefined;
    }
    this.positions.attach(this.wallet, this.trader);
    if (this.wallet && this.wallet.address !== old) setTimeout(() => this.comparePositions(), 0);
  }

  /**
   * At every start, when the app comes back to the front and every minute while it is open: what the app shows is
   * compared with the chain (`SolanaPositions.compare`). Positions opened in Phantom or on another device come in as
   * "Nur beobachten", those closed there leave. Ones removed here by hand stay out.
   */
  comparePositions(): void {
    const wallet = this.wallet;
    if (!wallet) return;
    // (up to 2.3.2: when the positions were last searched for)
    this.hooks.storage.remove(`${OLD_SEARCH_KEY}:${wallet.address}`);
    void this.positions
      .compare()
      .then(({ added, gone }) => {
        if (this.wallet?.address !== wallet.address) return;
        if (added.length) this.hooks.toast(`${added.length === 1 ? '1 Solana-Position' : `${added.length} Solana-Positionen`} gefunden und hinzugefügt (Modus „Nur beobachten“): ${added.join(', ')}.`);
        else if (gone.length) this.hooks.toast(`Nicht mehr da, aus der App genommen: ${gone.join(', ')}.`);
      })
      .catch(() => undefined); // no wallet any more
  }

  /** When the positions were last compared with the chain (ms), and what is still open; undefined without a wallet. */
  get compared(): { at?: number; open: boolean; searching: boolean } | undefined {
    return this.wallet && { at: this.positions.comparedAt, open: this.positions.compareOpen, searching: this.positions.compareSearching };
  }

  get address(): string | undefined {
    return this.wallet?.address;
  }

  /** The Solana wallet for the pages of the app's browser (undefined until it is set up). */
  get current(): SolanaWallet | undefined {
    return this.wallet;
  }

  /** Wallet and trader for the bridge (undefined without a Solana wallet). */
  side(): SolanaSide | undefined {
    return this.wallet && this.trader ? { address: this.wallet.address, wallet: this.wallet, trader: this.trader } : undefined;
  }

  /** Reads the balances again soon (after a bridge). */
  reload(): void {
    this.balances = undefined;
    this.refresh(0);
  }

  /** Dollar value of the Solana wallet with its positions (undefined: no wallet or not read yet). */
  totalUsd(): number | undefined {
    if (!this.wallet || !this.balances) return undefined;
    return this.balances.totalUsd + this.positions.totalUsd();
  }

  /** Tokens lie in the wallet, but no source names a price: they are missing in every total. */
  get unpriced(): boolean {
    return this.balances?.unpriced === true;
  }

  /** Something is known about what the wallet holds, or there is none to ask. */
  get read(): boolean {
    return !this.wallet || this.balances !== undefined;
  }

  holdings(): SolanaHolding[] {
    return this.balances?.holdings ?? [];
  }

  /** The wallet's tokens for the record of everything; undefined while they are not read. */
  worthTokens(): { at: number; tokens: Record<string, WorthToken> } | undefined {
    if (!this.wallet || !this.balances) return undefined;
    const tokens: Record<string, WorthToken> = {};
    for (const holding of this.balances.holdings) {
      if (isNft(holding)) continue;
      tokens[holding.mint] = { amount: holding.uiAmount, ...(holding.usd !== undefined && holding.uiAmount > 0 ? { usd: holding.usd / holding.uiAmount } : {}) };
    }
    return { at: this.balances.updatedAt, tokens };
  }

  /** Reads the balances if they are older than `maxAgeMs`. */
  refresh(maxAgeMs = BALANCES_MAX_AGE_MS): void {
    const wallet = this.wallet;
    if (!wallet || this.loading) return;
    if (this.balances && Date.now() - this.balances.updatedAt < maxAgeMs) return;
    // drawing the card asks for them: a failure must not draw it again at once (without a network: endlessly)
    if (maxAgeMs > 0 && Date.now() - this.failedAt < LOAD_RETRY_MS) return;
    this.loading = true;
    wallet
      .balances()
      .then((balances) => {
        if (this.wallet === wallet) {
          this.balances = balances;
          this.loadError = '';
          this.failedAt = 0;
          this.loadLend();
        }
      })
      .catch((error: unknown) => {
        this.loadError = this.hooks.errorText(error);
        this.failedAt = Date.now();
      })
      .finally(() => {
        this.loading = false;
        this.bump();
      });
  }

  /** Balances and positions as when they are drawn, for a page that stays open without a change. */
  keepFresh(): void {
    if (!this.wallet) return;
    this.refresh();
    if (!this.positions.list.length) return;
    void this.positions.readAll();
    for (const slot of this.positions.list) this.positions.wantRanges(slot.id);
  }

  signature(): unknown[] {
    return [this.version, this.wallet?.address, this.balances?.updatedAt, this.loading, ...this.positions.signature()];
  }

  // ------------------------------------------------------------------ overview card

  card(): HTMLElement {
    if (!this.wallet) {
      return h(
        'section',
        { class: 'card solana-card solana-empty' },
        h('div', { class: 'wallet-head' }, h('span', { class: 'label logo-line' }, inlineLogo(chainLogoUrl('solana')) ?? '', 'Solana')),
        this.keyError ? h('p', { class: 'small warning' }, this.keyError) : null,
        h(
          'p',
          { class: 'small muted' },
          'Eine Solana-Wallet in der App: SOL und Token wie die xStocks (QQQx, SPYx, GLDx) halten, senden und über Jupiter, Raydium oder Relay tauschen, per Bridge zwischen Solana und den EVM-Chains wechseln.',
        ),
        h('button', { type: 'button', class: 'primary', onclick: () => this.setupDialog() }, 'Solana-Wallet einrichten'),
      );
    }
    setTimeout(() => this.refresh(), 0);
    const address = this.wallet.address;
    const balances = this.balances;
    const nfts = (balances?.holdings ?? []).filter(isNft).length;
    const state = this.loading ? 'liest …' : balances ? `Stand ${time(balances.updatedAt)}${balances.pricedAt !== undefined ? `, Kurse von ${time(balances.pricedAt)}` : ''}` : '';
    // its tokens stand in the list of all tokens (homeTokens), its positions with the others: here is what only Solana has
    return h(
      'section',
      { class: 'card solana-card' },
      h(
        'div',
        { class: 'card-head' },
        h('h2', { class: 'logo-line' }, inlineLogo(chainLogoUrl('solana')) ?? '', 'Solana'),
        h('span', { class: 'solana-total' }, balances ? (balances.unpriced ? '–' : money(balances.totalUsd)) : this.loadError ? '–' : '…'),
      ),
      h(
        'div',
        { class: 'row space solana-line' },
        h(
          'button',
          {
            type: 'button',
            class: 'address-pill solana-address',
            'aria-label': 'Solana-Adresse kopieren',
            onclick: () => {
              this.hooks.copyText(address);
              this.hooks.toast('Solana-Adresse kopiert.');
            },
          },
          shortAddress(address),
          icon('copy'),
        ),
        h('span', { class: 'small muted' }, state),
      ),
      balances?.unpriced ? h('p', { class: 'small warning' }, 'Kurse gerade nicht lesbar: Deine Token sind da, nur ihr Wert in Dollar fehlt.') : null,
      this.loadError ? h('p', { class: 'small warning' }, `Solana nicht erreichbar: ${this.loadError}`) : null,
      this.stakingRow(),
      this.lendingRow(),
      nfts ? h('button', { type: 'button', class: 'link small solana-nfts', onclick: () => this.hooks.openNfts() }, `${nfts} ${nfts === 1 ? 'NFT' : 'NFTs'} ansehen`) : null,
      h(
        'details',
        { class: 'solana-more' },
        h('summary', {}, 'Mehr'),
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'button', class: 'secondary', onclick: () => this.hooks.openUrl(`${SOLSCAN}/account/${address}`) }, 'Auf Solscan'),
          h('button', { type: 'button', class: 'secondary', onclick: () => void this.exportDialog() }, 'Schlüssel anzeigen'),
          h('button', { type: 'button', class: 'secondary danger', onclick: () => void this.removeDialog() }, 'Solana-Wallet entfernen'),
        ),
      ),
    );
  }

  /** What it holds, for the tax overview. */
  held(): TaxToken[] {
    if (!this.wallet) return [];
    return (this.balances?.holdings ?? []).filter((holding) => !isNft(holding)).map((holding) => ({ chainId: SOLANA_CHAIN_ID, token: holding.mint === NATIVE_SOL ? undefined : holding.mint, symbol: holding.symbol, amount: holding.uiAmount, usd: holding.usd }));
  }

  /** Its tokens for the list of all tokens on the overview. */
  homeTokens(): HomeToken[] {
    if (!this.wallet) return [];
    return (this.balances?.holdings ?? [])
      .filter((holding) => (holding.mint === NATIVE_SOL || holding.amount > 0n) && !isNft(holding))
      .map((holding) => ({
        symbol: holding.symbol,
        place: 'Solana',
        amount: holding.uiAmount,
        usd: holding.usd,
        coin: SAME_COINS.get(holding.mint),
        note: holding.verified === false ? 'nicht geprüft' : undefined,
        avatar: (badge) => solanaAvatar(holding, badge),
        open: () => this.tokenDialog(holding),
        className: 'solana-token',
        key: holding.mint,
      }));
  }

  /** One token of the Solana wallet: what is held and what one can do with it. */
  private tokenDialog(holding: SolanaHolding): void {
    // what one gets for it unless another is chosen in the form
    const into = SOLANA_DOLLARS.has(holding.mint) ? { mint: NATIVE_SOL, symbol: 'SOL' } : { mint: USDC_MINT, symbol: 'USDC' };
    const page = holding.mint === NATIVE_SOL ? `account/${this.wallet!.address}` : `token/${holding.mint}`;
    const quick = (name: Parameters<typeof icon>[0], label: string, onclick: () => void) =>
      h('button', { type: 'button', class: `quick quick-${name}`, onclick }, h('span', { class: 'quick-icon' }, icon(name)), h('span', { class: 'quick-label' }, label));
    this.hooks.openDialog(
      `${holding.symbol} auf Solana`,
      [
        h(
          'div',
          { class: 'token-head' },
          solanaAvatar(holding),
          h('div', { class: 'token-holding' }, h('strong', {}, `${amountText(holding.uiAmount)} ${holding.symbol}`), h('span', { class: 'muted' }, holding.usd === undefined ? 'Wert unbekannt' : `≈ ${money(holding.usd)}`)),
        ),
        holding.verified === undefined ? h('p', { class: 'small muted' }, 'Jupiter antwortet gerade nicht: Ob dieser Token geprüft ist, ist offen.') : null,
        holding.verified === false ? h('p', { class: 'small warning' }, 'Jupiter hat diesen Token nicht geprüft. Geschenkte Token sind oft Betrug: Öffne keine Webseite, die im Namen steht.') : null,
        h(
          'div',
          { class: 'quick-actions token-actions' },
          quick('up', 'Senden', () => this.sendDialog(undefined, holding.mint)),
          quick('swap', 'Tauschen', () => this.hooks.openSwap({ ...into, pay: holding.mint })),
        ),
      ],
      'Auf Solscan',
      () => {
        this.hooks.openUrl(`${SOLSCAN}/${page}`);
        return false;
      },
      undefined,
      'Schließen',
    );
  }

  /** Idle SOL can earn the staking rewards: the best yield, and the way to it. */
  private stakingRow(): HTMLElement | null {
    const best = this.hooks.staking()[0];
    if (!best) return null;
    const held = (this.balances?.holdings ?? []).filter((holding) => holding.amount > 0n && SOL_STAKE_TOKENS.some((token) => token.mint === holding.mint));
    return h(
      'div',
      { class: 'solana-staking' },
      icon('sprout'),
      h(
        'span',
        { class: 'small' },
        held.length
          ? `Gestakt: ${held.map((holding) => `${amountText(holding.uiAmount)} ${holding.symbol}`).join(', ')} (wächst um die Staking-Rewards)`
          : `SOL staken: etwa ${percent(best.apy)} im Jahr, jederzeit zurücktauschbar`,
      ),
      h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.stakingDialog() }, held.length ? 'Übersicht' : 'SOL staken'),
    );
  }

  /** Asks Jupiter for the interest on dollars, once the wallet holds some (quietly: without an answer the row stays away). */
  private loadLend(): void {
    if (Date.now() - this.lendAskedAt < LEND_MAX_AGE_MS || !(this.balances?.holdings ?? []).some((holding) => SOLANA_DOLLARS.has(holding.mint))) return;
    this.lendAskedAt = Date.now();
    this.tokens
      .lend(SOLANA_DOLLARS)
      .then((lend) => {
        this.lend = lend;
        this.bump();
      })
      .catch(() => undefined);
  }

  /** Dollars that lie idle in the wallet can earn interest at Jupiter Lend, over the app's swap. */
  private lendingRow(): HTMLElement | null {
    const holdings = this.balances?.holdings ?? [];
    const of = (mint: string) => holdings.find((holding) => holding.mint === mint && holding.amount > 0n);
    const earning = this.lend.filter((entry) => of(entry.mint));
    const idle = this.lend.filter((entry) => (of(entry.asset)?.uiAmount ?? 0) >= LEND_MIN_USD);
    if (!earning.length && !idle.length) return null;
    const best = idle[0];
    return h(
      'div',
      { class: 'solana-lending' },
      icon('vault'),
      h(
        'span',
        { class: 'small' },
        earning.length
          ? `Verzinst: ${earning.map((entry) => `${amountText(of(entry.mint)!.uiAmount * entry.sharePrice)} ${entry.assetSymbol} zu ${percent(entry.apy)}`).join(', ')}`
          : `${best!.assetSymbol} verzinsen: etwa ${percent(best!.apy)} im Jahr, zurück mit einem Tausch`,
      ),
      h('button', { type: 'button', class: 'secondary small-button', onclick: () => this.lendingDialog() }, earning.length ? 'Übersicht' : 'Verzinsen'),
    );
  }

  private lendingDialog(): void {
    const holdings = this.balances?.holdings ?? [];
    const amountOf = (mint: string) => holdings.find((holding) => holding.mint === mint)?.uiAmount ?? 0;
    this.hooks.openDialog(
      'Dollar verzinsen',
      [
        h(
          'p',
          { class: 'small' },
          'Jupiter Lend verleiht deine Dollar gegen Sicherheiten. Du tauschst sie gegen einen Anteil (z. B. jlUSDC), der jeden Tag etwas mehr wert wird. Hinein und zurück geht es über den Tausch der App genau zum Wert des Anteils, ohne Verlust und ohne Wartezeit.',
        ),
        h(
          'ul',
          { class: 'staking-list' },
          ...this.lend.map((entry) => {
            const [idle, shares] = [amountOf(entry.asset), amountOf(entry.mint)];
            return h(
              'li',
              { class: 'staking-option', 'data-key': entry.mint },
              solanaAvatar({ symbol: entry.assetSymbol, logoUrl: holdings.find((holding) => holding.mint === entry.asset)?.logoUrl }),
              h(
                'span',
                { class: 'staking-name' },
                h('strong', {}, entry.assetSymbol),
                h(
                  'span',
                  { class: 'small muted' },
                  `${compactUsd(entry.total)} verliehen, ${compactUsd(entry.withdrawable)} sofort abhebbar` +
                    (shares > 0 ? ` · du hast ${amountText(shares * entry.sharePrice)}` : idle > 0 ? ` · frei ${amountText(idle)}` : ''),
                ),
              ),
              h('span', { class: 'staking-apy' }, percent(entry.apy)),
              h(
                'span',
                { class: 'staking-buttons' },
                shares > 0
                  ? h(
                      'button',
                      { type: 'button', class: 'secondary small-button', 'aria-label': `${entry.symbol} zurück in ${entry.assetSymbol} tauschen`, onclick: () => this.hooks.openSwap({ mint: entry.asset, symbol: entry.assetSymbol, pay: entry.mint }) },
                      'Zurück',
                    )
                  : null,
                idle > 0 || shares === 0
                  ? h(
                      'button',
                      { type: 'button', class: 'primary small-button', disabled: !(idle > 0), 'aria-label': `${entry.assetSymbol} gegen ${entry.symbol} tauschen`, onclick: () => this.hooks.openSwap({ mint: entry.mint, symbol: entry.symbol, pay: entry.asset }) },
                      'Verzinsen',
                    )
                  : null,
              ),
            );
          }),
        ),
        h(
          'p',
          { class: 'small muted' },
          'Zinssatz von Jupiter, er ändert sich laufend; ein Teil kann eine befristete Zugabe von Jupiter sein. Risiken: Ein Fehler im Vertrag oder ein Ausfall von Schuldnern kann Geld kosten, und ist viel verliehen, geht das Zurücktauschen großer Beträge erst nach und nach. Sparplan und Kurs-Order nutzen nur Dollar, die frei im Wallet liegen.',
        ),
      ],
      'Schließen',
      () => true,
      undefined,
      '',
    );
  }

  private stakingDialog(): void {
    const options = this.hooks.staking();
    const sol = this.balances?.holdings.find((holding) => holding.mint === NATIVE_SOL);
    this.hooks.openDialog(
      'SOL staken',
      [
        h(
          'p',
          { class: 'small' },
          'Du tauschst SOL gegen einen Token, der für gestaktes SOL steht. Er wird gegenüber SOL jeden Tag etwas mehr wert (die Staking-Rewards stecken im Kurs), die Menge im Wallet bleibt gleich. Zurück geht es jederzeit mit einem Tausch, ohne Wartezeit.',
        ),
        h(
          'ul',
          { class: 'staking-list' },
          ...options.map((option) => {
            const holding = this.balances?.holdings.find((entry) => entry.mint === option.mint && entry.amount > 0n);
            return h(
              'li',
              { class: 'staking-option', 'data-key': option.mint },
              solanaAvatar(option),
              h(
                'span',
                { class: 'staking-name' },
                h('strong', {}, option.symbol),
                h('span', { class: 'small muted' }, `${option.name} · ${compactUsd(option.tvlUsd)} gestakt${holding ? ` · du hast ${amountText(holding.uiAmount)}` : ''}`),
              ),
              h('span', { class: 'staking-apy' }, percent(option.apy)),
              h(
                'button',
                {
                  type: 'button',
                  class: 'primary small-button',
                  'aria-label': `SOL gegen ${option.symbol} tauschen`,
                  onclick: () => this.hooks.openSwap({ mint: option.mint, symbol: option.symbol }),
                },
                'Tauschen',
              ),
            );
          }),
        ),
        h(
          'p',
          { class: 'small muted' },
          `Ertrag im Jahr laut DefiLlama (Schnitt der letzten 30 Tage), in SOL gerechnet. ${sol ? `Im Wallet: ${amountText(sol.uiAmount)} SOL; lass etwa 0,02 SOL für Gebühren übrig. ` : ''}` +
            'Risiken: Der Kurs von SOL bleibt dein Risiko, ein Fehler im Vertrag des Anbieters kann Geld kosten, und bei großem Andrang kann der Token kurz etwas unter seinem Wert handeln. In einem Pool mit SOL verdienst du oft mehr, trägst aber den Verlust durch Kursbewegungen.',
        ),
      ],
      'Schließen',
      () => true,
      undefined,
      '',
    );
  }

  // ------------------------------------------------------------------ dialogs

  private setupDialog(): void {
    type Mode = 'seed' | 'key' | 'new';
    let mode: Mode = 'seed';
    let fresh: SolanaKeypair | undefined;
    const message = h('p', { class: 'error', role: 'alert' });
    const seedInput = this.hooks.secretField(4, '12 oder 24 Wörter, durch Leerzeichen getrennt', 'Seed-Phrase');
    const index = h('input', { type: 'number', min: '1', max: '100', value: '1', 'aria-label': 'Konto Nr.', inputmode: 'numeric' });
    const preview = h('p', { class: 'small mono solana-preview' });
    const keyInput = this.hooks.secretField(3, 'Privater Schlüssel aus Phantom oder Solflare (Base58)', 'Solana-Schlüssel');
    const freshLine = h('p', { class: 'small mono solana-preview' });
    const panes: Record<Mode, HTMLElement> = {
      seed: h(
        'div',
        {},
        seedInput,
        h('label', { class: 'field' }, h('span', {}, 'Konto Nr. (wie in Phantom: Konto 1, 2, …)'), index),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              message.textContent = '';
              try {
                preview.textContent = solanaFromMnemonic(parseSeedPhrase(seedInput.value), Number(index.value) - 1).address;
              } catch (error) {
                message.textContent = this.hooks.errorText(error);
              }
            },
          },
          'Adresse anzeigen',
        ),
        preview,
        h('p', { class: 'small muted' }, 'Dieselben Wörter wie bei MetaMask oder Phantom: Die App leitet das Solana-Konto so ab wie Phantom (m/44′/501′/n′/0′). Die Wörter werden nicht gespeichert, nur der Schlüssel des Kontos.'),
      ),
      key: h('div', { class: 'hidden' }, keyInput, h('p', { class: 'small muted' }, 'Phantom: Einstellungen → Konto → Privaten Schlüssel anzeigen. Auch das Format von solana-keygen (Liste aus 64 Zahlen) geht.')),
      new: h('div', { class: 'hidden' }, freshLine, h('p', { class: 'small muted' }, 'Eine neue, leere Wallet. Sichere danach den Schlüssel (Solana-Karte → Mehr → Schlüssel anzeigen), sonst ist das Geld weg, wenn das Handy verloren geht.')),
    };
    const tabs = (['seed', 'key', 'new'] as Mode[]).map((id) =>
      h(
        'button',
        {
          type: 'button',
          class: id === mode ? 'tab active' : 'tab',
          onclick: () => {
            mode = id;
            message.textContent = '';
            if (id === 'new' && !fresh) {
              fresh = newSolanaKeypair();
              freshLine.textContent = fresh.address;
            }
            tabs.forEach((tab, i) => tab.classList.toggle('active', (['seed', 'key', 'new'] as Mode[])[i] === id));
            for (const [name, pane] of Object.entries(panes)) pane.classList.toggle('hidden', name !== id);
          },
        },
        id === 'seed' ? 'Seed-Phrase' : id === 'key' ? 'Schlüssel' : 'Neu',
      ),
    );
    this.hooks.setSecure(true);
    this.hooks.openDialog(
      'Solana-Wallet einrichten',
      [h('div', { class: 'tabs' }, ...tabs), panes.seed, panes.key, panes.new, message],
      'Speichern',
      () => {
        message.textContent = '';
        let pair: SolanaKeypair;
        try {
          if (mode === 'seed') pair = solanaFromMnemonic(parseSeedPhrase(seedInput.value), Number(index.value) - 1);
          else if (mode === 'key') pair = solanaFromPrivateKey(keyInput.value);
          else pair = fresh ?? newSolanaKeypair();
          this.hooks.saveSecret(exportPrivateKey(pair));
        } catch (error) {
          message.textContent = this.hooks.errorText(error);
          return false;
        }
        seedInput.value = '';
        keyInput.value = '';
        this.reloadKey();
        this.hooks.log.push('info', undefined, `Solana-Wallet ${pair.address} eingerichtet.`);
        this.hooks.toast(`Solana-Wallet ${shortAddress(pair.address)} gespeichert.`);
        this.bump();
        return true;
      },
      () => this.hooks.setSecure(false),
    );
  }

  receiveDialog(): void {
    const address = this.wallet?.address;
    if (!address) return;
    this.hooks.openDialog(
      'Empfangen auf Solana',
      [
        this.hooks.qr(address),
        h('p', { class: 'mono center address-groups' }, address),
        h(
          'p',
          { class: 'small muted' },
          'Nur für Solana: SOL und Solana-Token (SPL). Von Base, Ethereum oder einer anderen EVM-Chain kommt Geld nur über eine Bridge hierher (Swap → Bridge, Ziel Solana).',
        ),
      ],
      'Adresse kopieren',
      () => {
        this.hooks.copyText(address);
        this.hooks.toast('Solana-Adresse kopiert.');
        return true;
      },
    );
  }

  /** `request`: a scanned address or payment link (Solana Pay). It only fills in the form. */
  sendDialog(request?: SolanaPayRequest, mint?: string): void {
    const wallet = this.wallet;
    if (!wallet) {
      if (request) this.hooks.toast('Das ist eine Solana-Adresse. Richte zuerst die Solana-Wallet ein (Übersicht, Karte „Solana“).', true);
      return;
    }
    const holdings = (this.balances?.holdings ?? []).filter((holding) => holding.amount > 0n && !isNft(holding));
    if (!holdings.length) {
      this.hooks.toast(this.balances ? 'Kein Guthaben auf Solana.' : 'Guthaben wird noch gelesen …', true);
      this.refresh(0);
      return;
    }
    // (a payment request without a token wants SOL, a plain address leaves the choice)
    const wanted = mint !== undefined ? holdings.findIndex((holding) => holding.mint === mint) : request && !request.plain ? holdings.findIndex((holding) => holding.mint === (request.token ?? NATIVE_SOL)) : 0;
    const select = h('select', { 'aria-label': 'Token' }, ...holdings.map((holding, i) => h('option', { value: String(i), selected: i === wanted }, `${holding.symbol} (${amountText(holding.uiAmount)})`)));
    const to = h('input', { type: 'text', value: request?.to ?? '', placeholder: 'Solana-Adresse des Empfängers', 'aria-label': 'Empfänger', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const value = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,0', 'aria-label': 'Betrag', autocomplete: 'off' });
    const message = h('p', { class: 'error', role: 'alert' });
    const { receivers } = this.hooks;
    const known = h('div', { class: 'send-known', role: 'status' });
    const showKnown = () => known.replaceChildren(...receivers.lines(receivers.addressOf(to.value)));
    const fill = (scanned: Scanned) => {
      if (scanned.kind === 'pay' && scanned.family === 'solana') this.sendDialog(scanned);
      else this.hooks.route(scanned);
    };
    // a pasted payment link fills the form like a scanned one
    to.addEventListener('input', () => {
      message.textContent = '';
      if (/^(ethereum|solana|wc):/i.test(to.value.trim())) fill(readLink(to.value));
      else showKnown();
    });
    if (request?.to) showKnown();
    if (request?.amount !== undefined && wanted >= 0) value.value = (request.amount.includes('.') ? request.amount.replace(/\.?0+$/, '') : request.amount).replace('.', ',');
    value.addEventListener('input', () => {
      message.textContent = amountHint(value.value);
    });
    select.addEventListener('change', () => {
      // an amount never stays with another token
      value.value = '';
      message.textContent = '';
    });
    const max = h('button', {
      type: 'button',
      class: 'link small',
      onclick: () => {
        const holding = holdings[Number(select.value)];
        if (holding.mint === NATIVE_SOL) {
          const rest = holding.amount > SOL_RESERVE ? holding.amount - SOL_RESERVE : 0n;
          value.value = formatUnits(rest, SOL_DECIMALS).replace('.', ',');
        } else {
          value.value = allOf(holding);
        }
        value.dispatchEvent(new Event('input'));
      },
    }, 'Max');
    this.hooks.openDialog(
      'Senden auf Solana',
      [
        request && wanted < 0
          ? h('p', { class: 'alert warn small' }, `Der Link verlangt ${request.token ? `einen Token, den diese Wallet nicht hat (${shortAddress(request.token)})` : 'SOL, davon hat diese Wallet nichts'}.`)
          : null,
        // (whoever made the code wrote it: a hint, no more)
        request?.label ? h('p', { class: 'small muted break' }, `Angabe im Link: ${plainLine(request.label)}`) : null,
        h('label', { class: 'field' }, h('span', {}, 'Token'), select),
        h(
          'div',
          { class: 'field' },
          h('span', {}, 'An'),
          h('div', { class: 'row-input' }, to, this.hooks.scan ? h('button', { type: 'button', class: 'secondary small-button', 'aria-label': 'QR-Code scannen', onclick: () => this.hooks.scan!((text) => fill(readLink(text))) }, icon('scan')) : null),
        ),
        known,
        receivers.choices((address) => {
          to.value = address;
          message.textContent = '';
          showKnown();
        }),
        h('div', { class: 'field' }, h('span', {}, 'Betrag'), h('div', { class: 'row' }, value, max)),
        message,
        h('p', { class: 'small muted' }, 'Eine Überweisung lässt sich nicht zurückholen. Im nächsten Schritt siehst du alles noch einmal.'),
      ],
      'Weiter',
      () => {
        const holding = holdings[Number(select.value)];
        message.textContent = 'Prüfe …';
        wallet
          .prepareSend({ mint: holding.mint, to: receivers.addressOf(to.value), amount: value.value })
          .then(this.hooks.whileOpen((plan) => {
            const lines: Child[] = [
              h('p', {}, h('strong', {}, `${amountText(plan.uiAmount)} ${plan.symbol}`), plan.usd !== undefined ? ` (≈ ${money(plan.usd)})` : ''),
              h('p', { class: 'small mono break' }, `an ${plan.to}`),
              ...receivers.lines(plan.to),
              h('p', { class: 'small muted' }, `Gebühr ${formatSol(plan.costLamports)} SOL${plan.createsAccount ? ' (davon ≈ 0,002 SOL für das Token-Konto des Empfängers)' : ''}`),
              plan.offCurve ? h('p', { class: 'small warning' }, 'Diese Adresse ist keine normale Wallet, sondern eine Programmadresse (z. B. ein Multisig-Tresor). Sende nur, wenn du sicher bist.') : null,
            ];
            this.hooks.openDialog('Senden bestätigen', lines, 'Senden', () => {
              void this.hooks.runTrade('Senden auf Solana', async (progress) => {
                const entry = { kind: 'send' as const, title: `${amountText(plan.uiAmount)} ${plan.symbol} gesendet`, detail: `an ${shortAddress(plan.to)}` };
                const signature = await this.onRecord(entry, (signed) => wallet.send(plan, progress, signed).then((id) => ({ ...entry, signature: id })));
                receivers.used(plan.to);
                this.hooks.log.push('meldung', undefined, `Solana: ${amountText(plan.uiAmount)} ${plan.symbol} an ${plan.to} gesendet: ${SOLSCAN}/tx/${signature}`);
                this.hooks.toast(`Gesendet: ${amountText(plan.uiAmount)} ${plan.symbol}.`);
                this.balances = undefined;
                this.refresh(0);
              });
              return true;
            });
          }))
          .catch((error: unknown) => {
            message.textContent = this.hooks.errorText(error);
          });
        return false;
      },
    );
  }

  /** One NFT to an address; `gone` hears when it is out of the wallet. */
  sendNft(nft: SolanaNft, title: string, gone: (amount: bigint) => void): void {
    const { wallet } = this;
    if (!wallet) return;
    const { receivers } = this.hooks;
    const to = h('input', { type: 'text', placeholder: 'Solana-Adresse des Empfängers', 'aria-label': 'Empfänger', autocomplete: 'off', spellcheck: false, autocapitalize: 'off' });
    const count = h('input', { type: 'text', inputmode: 'numeric', value: '1', 'aria-label': 'Wie viele', autocomplete: 'off' });
    const message = h('p', { class: 'error', role: 'alert' });
    const known = h('div', { class: 'send-known', role: 'status' });
    const showKnown = () => known.replaceChildren(...receivers.lines(receivers.addressOf(to.value), NFT_ADVICE));
    const fill = (text: string) => {
      const scanned = readLink(text);
      if (scanned.kind === 'pay' && scanned.family === 'solana') {
        to.value = scanned.to;
        showKnown();
      } else this.hooks.route(scanned);
    };
    to.addEventListener('input', () => {
      message.textContent = '';
      if (/^(ethereum|solana|wc):/i.test(to.value.trim())) fill(to.value);
      else showKnown();
    });
    this.hooks.openDialog(
      'NFT senden',
      [
        h('p', { class: 'big' }, title),
        h('p', { class: 'small muted send-from' }, `Von der Solana-Wallet (${shortAddress(wallet.address)})`),
        h(
          'div',
          { class: 'field' },
          h('span', {}, 'An'),
          h('div', { class: 'row-input' }, to, this.hooks.scan ? h('button', { type: 'button', class: 'secondary small-button', 'aria-label': 'QR-Code scannen', onclick: () => this.hooks.scan!(fill) }, icon('scan')) : null),
        ),
        known,
        receivers.choices((address) => {
          to.value = address;
          message.textContent = '';
          showKnown();
        }),
        nft.amount ? h('label', { class: 'field' }, h('span', {}, `Wie viele (du hast ${nft.amount})`), count) : null,
        message,
        h('p', { class: 'small muted' }, 'Ein gesendetes NFT lässt sich nicht zurückholen. Der Empfänger braucht eine Solana-Wallet, keine Einzahladresse einer Börse. Im nächsten Schritt siehst du alles noch einmal.'),
      ],
      'Weiter',
      () => {
        message.textContent = 'Prüfe …';
        wallet
          .prepareNftSend(nft, title, receivers.addressOf(to.value), nft.amount ? count.value : '1')
          .then(this.hooks.whileOpen((plan) => {
            const lines: Child[] = [
              h('p', { class: 'big' }, `${plan.what} senden`),
              h('p', { class: 'small mono break' }, `an ${plan.to}`),
              ...receivers.lines(plan.to, NFT_ADVICE),
              h('p', { class: 'small muted' }, `Gebühr höchstens ${formatSol(plan.costLamports)} SOL${plan.createsAccount ? ' (davon ≈ 0,002 bis 0,0035 SOL für das Konto, in dem das NFT beim Empfänger liegt)' : ''}`),
              plan.offCurve ? h('p', { class: 'small warning' }, 'Diese Adresse ist keine normale Wallet, sondern eine Programmadresse (z. B. ein Multisig-Tresor). Sende nur, wenn du sicher bist.') : null,
            ];
            this.hooks.openDialog('Senden bestätigen', lines, 'Senden', () => {
              void this.hooks.runTrade('NFT senden', async (progress) => {
                const entry = { kind: 'send' as const, title: `${plan.what} gesendet`, detail: `an ${shortAddress(plan.to)}` };
                const signature = await this.onRecord(entry, (signed) => wallet.send(plan, progress, signed).then((id) => ({ ...entry, signature: id })));
                receivers.used(plan.to);
                gone(plan.amount);
                this.hooks.log.push('meldung', undefined, `Solana: ${plan.what} an ${plan.to} gesendet: ${SOLSCAN}/tx/${signature}`);
                this.hooks.toast(`Gesendet: ${plan.what}.`);
                this.balances = undefined;
                this.refresh(0);
              });
              return true;
            });
          }))
          .catch((error: unknown) => {
            message.textContent = this.hooks.errorText(error);
          });
        return false;
      },
    );
  }

  /**
   * Does something that sends one transaction, in the history from the moment it goes out: first with what it should
   * be, then with what it was. Closed in between, the app looks up its end at the next start. Returns the signature.
   */
  private async onRecord(entry: SolanaEntry, work: (signed: (sent: { signature: string; lastValidBlockHeight: number }) => void) => Promise<SolanaEntry & { signature: string }>): Promise<string> {
    const { record } = this.hooks;
    let first: string | undefined;
    try {
      const done = await work(({ signature, lastValidBlockHeight }) => {
        // (a source whose transaction came to nothing before)
        if (first !== undefined) record.drop(first);
        first = signature;
        record.sent({ ...entry, signature, validUntil: lastValidBlockHeight });
      });
      record.done(first, done);
      return done.signature;
    } catch (error) {
      // clear that nothing happened; without a confirmation it stays open
      if (first !== undefined && !/Keine Bestätigung/.test((error as Error).message)) record.failed(first);
      throw error;
    }
  }

  private async exportDialog(): Promise<void> {
    if (!(await this.hooks.authenticate('Solana-Schlüssel anzeigen'))) return;
    let secret: string | undefined;
    try {
      secret = this.hooks.loadSecret();
    } catch (error) {
      this.hooks.toast(this.hooks.errorText(error), true);
      return;
    }
    if (!secret) return;
    const field = h('textarea', { rows: 3, class: 'secret mono', 'aria-label': 'Solana-Schlüssel' });
    field.readOnly = true;
    field.value = secret;
    this.hooks.setSecure(true);
    this.hooks.openDialog(
      'Solana-Schlüssel',
      [
        h('p', { class: 'small warning' }, 'Wer diesen Schlüssel hat, hat das Geld. Nie weitergeben, nicht als Foto speichern.'),
        field,
        h('p', { class: 'small muted' }, 'In Phantom oder Solflare: Konto hinzufügen → Privaten Schlüssel importieren.'),
      ],
      'Kopieren',
      () => {
        this.hooks.copySecret(secret!);
        return true;
      },
      () => {
        field.value = '';
        this.hooks.setSecure(false);
      },
    );
  }

  private async removeDialog(): Promise<void> {
    const address = this.wallet?.address;
    if (!address) return;
    this.hooks.openDialog(
      'Solana-Wallet entfernen?',
      [
        h('p', {}, `Die App vergisst den Schlüssel von ${shortAddress(address)}${this.positions.list.length ? ' und ihre Solana-Positionen (auf der Chain bleiben sie, wie sie sind)' : ''}.`),
        h('p', { class: 'small warning' }, 'Das Geld bleibt auf der Adresse. Ohne gesicherten Schlüssel oder Seed-Phrase kommst du danach nicht mehr heran.'),
        this.positions.busy()
          ? h('p', { class: 'small warning' }, 'Achtung: Gerade läuft ein Rebalance oder Compound auf Solana. Was schon abgezogen ist, bleibt dann in der Wallet.')
          : null,
      ],
      'Entfernen',
      () => {
        void this.hooks.authenticate('Solana-Wallet entfernen').then((ok) => {
          if (!ok) return;
          try {
            this.hooks.saveSecret(undefined);
          } catch (error) {
            this.hooks.toast(this.hooks.errorText(error), true);
            return;
          }
          this.positions.clear();
          this.reloadKey();
          this.hooks.log.push('info', undefined, `Solana-Wallet ${address} entfernt.`);
          this.hooks.toast('Solana-Wallet entfernt.');
          this.bump();
        });
        return true;
      },
    );
  }

  // ------------------------------------------------------------------ swap

  /** Opens the swap form with a token to buy (ETF tab, "Auf Solana kaufen"), paid with `pay`. */
  preset(target: { mint: string; symbol: string; pay?: string }): void {
    this.extra = { mint: target.mint, symbol: target.symbol, verified: true };
    const paid = this.form.from;
    this.form.to = target.mint;
    if (target.pay) this.form.from = target.pay;
    if (this.form.from === target.mint) this.form.from = NATIVE_SOL;
    if (this.form.from !== paid) this.form.amount = '';
    this.changed(true);
    // the kept form still names the token of before: it is built anew (see swapCard)
    this.version++;
  }

  private choices(): Choice[] {
    const out = new Map<string, Choice>();
    for (const choice of baseChoices()) out.set(choice.mint, choice);
    for (const holding of this.balances?.holdings ?? []) {
      if (!out.has(holding.mint)) out.set(holding.mint, { mint: holding.mint, symbol: holding.symbol, name: holding.name, logoUrl: holding.logoUrl, verified: holding.verified });
    }
    if (this.extra && !out.has(this.extra.mint)) out.set(this.extra.mint, this.extra);
    return [...out.values()];
  }

  /** The offer on the screen is for something else now; `tokens`: also the way chosen was for others. */
  private changed(tokens = false): void {
    this.plan = undefined;
    this.swapMessage = '';
    this.refused.clear();
    if (tokens) this.way = undefined;
  }

  /** The swap form, kept while nothing in it changed (a redraw of the page would else take the focus while typing). */
  swapCard(): HTMLElement {
    this.refresh();
    const key = this.signature().join('|');
    if (this.swapElement?.key !== key) this.swapElement = { key, element: this.buildSwapCard() };
    return this.swapElement.element;
  }

  private buildSwapCard(): HTMLElement {
    if (!this.wallet || !this.trader) {
      return h(
        'section',
        { class: 'card swap-card solana-swap' },
        h('p', {}, 'Tauschen auf Solana braucht eine Solana-Wallet in der App.'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.setupDialog() }, 'Solana-Wallet einrichten'),
      );
    }
    const holdings = (this.balances?.holdings ?? []).filter((holding) => (holding.amount > 0n || holding.mint === NATIVE_SOL) && !isNft(holding));
    const from = holdings.find((holding) => holding.mint === this.form.from) ?? holdings[0];
    // (an amount belongs to its token: it never stays when another one takes its place)
    if (from && from.mint !== this.form.from) [this.form.from, this.form.amount] = [from.mint, ''];
    const fromSelect = h(
      'select',
      { 'aria-label': 'Von' },
      ...holdings.map((holding) => h('option', { value: holding.mint, selected: holding.mint === this.form.from }, `${holding.symbol} (${amountText(holding.uiAmount)})`)),
    );
    onChoice(fromSelect, (value) => {
      this.form.from = value;
      this.form.amount = '';
      this.changed(true);
      this.bump();
    });
    const choices = this.choices().filter((choice) => choice.mint !== this.form.from);
    if (!choices.some((choice) => choice.mint === this.form.to)) this.form.to = choices[0]?.mint ?? USDC_MINT;
    const toSelect = h(
      'select',
      { 'aria-label': 'Zu' },
      ...choices.map((choice) =>
        h('option', { value: choice.mint, selected: choice.mint === this.form.to }, `${choice.symbol}${choice.name && choice.name !== choice.symbol ? ` · ${choice.name}` : ''}${choice.verified === false ? ' (nicht geprüft)' : ''}`),
      ),
    );
    onChoice(toSelect, (value) => {
      this.form.to = value;
      this.changed(true);
      this.bump();
    });
    const amountInput = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag', autocomplete: 'off', value: this.form.amount });
    const planHolder = h('div', { class: 'solana-plan-holder' }, this.planBox());
    amountInput.addEventListener('input', () => {
      this.form.amount = amountInput.value;
      // an offer for another amount must not stay on the screen
      if (this.plan) {
        this.plan = undefined;
        planHolder.replaceChildren();
        boxes.forget();
      }
    });
    const target = choices.find((choice) => choice.mint === this.form.to);
    const taken = this.plan && takenQuote(this.plan);
    const back = holdings.find((holding) => holding.mint === this.form.to);
    const boxes = swapBoxes({
      pay: {
        symbol: from?.symbol ?? 'SOL',
        avatar: solanaAvatar(from ?? { symbol: 'SOL' }, false),
        select: fromSelect,
        input: amountInput,
        balance: from ? `${amountText(from.uiAmount)} ${from.symbol}` : undefined,
        price: from?.usd !== undefined && from.uiAmount > 0 ? from.usd / from.uiAmount : undefined,
        place: h('span', { class: 'logo-line' }, inlineLogo(chainLogoUrl('solana')), `Solana · ${shortAddress(this.wallet.address)}`),
        max: () => {
          if (!from) return;
          if (from.mint === NATIVE_SOL) {
            const rest = from.amount > SOL_RESERVE ? from.amount - SOL_RESERVE : 0n;
            this.form.amount = formatUnits(rest, SOL_DECIMALS).replace('.', ',');
          } else {
            this.form.amount = allOf(from);
          }
          this.changed();
          this.bump();
        },
      },
      get: {
        symbol: target?.symbol ?? '',
        avatar: target ? solanaAvatar(target, false) : null,
        select: toSelect,
        side: this.way ? 'Weg selbst gewählt' : this.plan?.chosen ? 'nächster Weg' : 'bester Weg, automatisch',
        ...(this.plan && taken ? { amount: units(taken.outAmount, this.plan.output.decimals, this.plan.output.uiMultiplier), usd: planWorth(this.plan).usdOut } : {}),
      },
      turn: back
        ? () => {
            [this.form.from, this.form.to, this.form.amount] = [this.form.to, this.form.from, ''];
            this.changed(true);
            this.bump();
          }
        : undefined,
    });
    const slippage = h(
      'select',
      { 'aria-label': 'Höchste Slippage' },
      ...SLIPPAGES.map((bps) => h('option', { value: String(bps), selected: bps === this.form.slippageBps }, `${(bps / 100).toLocaleString('de-DE')} %`)),
    );
    onChoice(slippage, (value) => {
      this.form.slippageBps = Number(value);
      this.changed();
      this.bump();
    });
    const searchInput = h('input', { type: 'search', placeholder: 'Token suchen (Name, Symbol, Adresse)', 'aria-label': 'Solana-Token suchen', value: this.search });
    searchInput.addEventListener('input', () => {
      this.search = searchInput.value;
    });
    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.runSearch();
    });
    return h(
      'section',
      { class: 'card swap-card solana-swap' },
      ...boxes.parts,
      h(
        'details',
        { class: 'solana-search' },
        h('summary', {}, 'Anderen Token suchen'),
        h('div', { class: 'row' }, searchInput, h('button', { type: 'button', class: 'secondary', disabled: this.searching, onclick: () => this.runSearch() }, this.searching ? 'sucht …' : 'Suchen')),
        this.found.length
          ? h(
              'ul',
              { class: 'solana-found' },
              ...this.found.slice(0, 12).map((choice) =>
                h(
                  'li',
                  {},
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'link',
                      onclick: () => {
                        this.extra = choice;
                        this.form.to = choice.mint;
                        this.changed(true);
                        this.bump();
                      },
                    },
                    solanaAvatar(choice),
                    ` ${choice.symbol}`,
                    h('span', { class: 'small muted' }, ` ${choice.name ?? ''} · ${shortAddress(choice.mint)}${choice.verified === false ? ' · nicht geprüft' : ''}`),
                  ),
                ),
              ),
            )
          : null,
      ),
      h('label', { class: 'swap-slippage' }, h('span', { class: 'muted' }, 'Höchste Slippage'), slippage),
      h(
        'button',
        { type: 'button', class: 'primary wide', disabled: this.quoting, onclick: () => this.getQuote() },
        this.quoting ? 'Frage Jupiter, Raydium und Relay …' : 'Angebote holen',
      ),
      this.swapMessage ? h('p', { class: 'small warning', role: 'alert' }, this.swapMessage) : null,
      planHolder,
    );
  }

  private runSearch(): void {
    const term = this.search.trim();
    if (!term || this.searching) return;
    this.searching = true;
    this.bump();
    const known = isSolanaAddress(term) ? [term] : undefined;
    const ask = known ? this.tokens.info(known).then((map) => [...map.values()]) : this.tokens.search(term);
    ask
      .then((infos: SolanaTokenInfo[]) => {
        this.found = infos.map((info) => ({ mint: info.mint, symbol: info.symbol, name: info.name, logoUrl: info.logoUrl, verified: info.verified }));
        if (!this.found.length) this.swapMessage = 'Nichts gefunden.';
      })
      .catch((error: unknown) => {
        this.swapMessage = this.hooks.errorText(error);
      })
      .finally(() => {
        this.searching = false;
        this.bump();
      });
  }

  /** `said`: what stands over the new offer (why the last one came to nothing). */
  private getQuote(said = ''): void {
    const trader = this.trader;
    const holding = this.balances?.holdings.find((entry) => entry.mint === this.form.from);
    if (!trader || this.quoting) return;
    if (!holding) {
      this.swapMessage = 'Guthaben wird noch gelesen …';
      this.refresh(0);
      this.bump();
      return;
    }
    let raw: bigint;
    try {
      raw = rawAmount(this.form.amount, holding);
    } catch (error) {
      this.swapMessage = this.hooks.errorText(error);
      this.bump();
      return;
    }
    this.quoting = true;
    this.swapMessage = said;
    if (!said) this.refused.clear();
    this.plan = undefined;
    this.bump();
    const inputs = () => Object.values(this.form).join('|');
    const asked = inputs();
    trader
      .prepare(holding, this.form.to, raw, this.form.slippageBps, { traders: true })
      .then((plan) => {
        // (typed on meanwhile: these offers are for something else)
        if (asked !== inputs()) return;
        // the way chosen before, else the best one that was not just tried in vain
        const wanted = plan.quotes.find((quote) => (this.way ? quote.source === this.way : !this.refused.has(quote.source)));
        if (wanted && wanted !== plan.quotes[0]) plan.chosen = wanted.source;
        if (this.way && !wanted) {
          this.way = undefined;
          this.swapMessage = 'Den Weg, den du gewählt hattest, gibt es dafür gerade nicht. Jetzt steht hier der beste.';
        }
        this.plan = plan;
      })
      .catch((error: unknown) => {
        if (asked === inputs()) this.swapMessage = this.hooks.errorText(error);
      })
      .finally(() => {
        this.quoting = false;
        this.bump();
      });
  }

  private planBox(): HTMLElement | null {
    const plan = this.plan;
    if (!plan) return null;
    const taken = takenQuote(plan);
    const out = plan.output;
    const choice = this.choices().find((entry) => entry.mint === out.mint);
    return h(
      'div',
      { class: 'solana-plan' },
      h('p', { class: 'small muted' }, `Mindestens ${units(taken.minOut, out.decimals, out.uiMultiplier)} ${out.symbol} · über ${SOURCE_NAMES[taken.source]}${taken.route ? ` (${taken.route})` : ''}`),
      ...worthNotes(plan),
      this.taxNote(plan),
      taken.source === 'traders'
        ? h('div', {}, this.hooks.proven?.note('traders') ?? null, h('p', { class: 'small muted' }, 'Fester Preis eines Händlers, gilt etwa eine Minute; beim Tauschen holt die App ihn frisch und prüft ihn. Der Händler zahlt die Gebühr des Netzes.'))
        : null,
      choice?.verified === false ? h('p', { class: 'small warning' }, 'Jupiter hat diesen Token nicht geprüft. Es gibt viele Fälschungen mit echten Namen: Adresse prüfen.') : null,
      waysList(this.ways(plan), {
        symbol: out.symbol,
        pick: (source) => {
          const best = plan.quotes[0]!.source;
          this.way = source === best ? undefined : (source as SolanaSwapSource);
          plan.chosen = this.way;
          this.bump();
        },
        fold: (_key, summary, ...rows) => h('details', { class: 'solana-ways-refused' }, h('summary', {}, summary), ...rows),
      }),
      h('button', { type: 'button', class: 'primary wide', onclick: () => this.confirmSwap() }, `Tauschen über ${SOURCE_NAMES[taken.source]}`),
    );
  }

  /** The ways of an offer for the list. */
  private ways(plan: SolanaSwapPlan): WayLine[] {
    const { quotes, failed, output: out } = plan;
    const taken = takenQuote(plan);
    const [best] = quotes;
    const usdOut = out.usdPrice === undefined ? undefined : out.usdPrice * (out.uiMultiplier ?? 1);
    return [
      ...quotes.map((quote): WayLine => {
        const refused = this.refused.has(quote.source);
        return {
          id: quote.source,
          label: SOURCE_NAMES[quote.source],
          out: units(quote.outAmount, out.decimals, out.uiMultiplier),
          facts: [quote === best ? '' : behindBest({ amountOut: quote.outAmount }, { amountOut: best.outAmount }, false, out.decimals, usdOut), quote.source === 'traders' ? 'fester Preis' : ''].filter(Boolean),
          warnings: refused ? ['eben gescheitert'] : [],
          best: quote === best && !refused,
          chosen: quote === taken,
        };
      }),
      ...failed.map(({ source, reason }): WayLine => ({ id: source, label: SOURCE_NAMES[source], facts: [reason], warnings: [], best: false, chosen: false })),
    ];
  }

  private taxNote(plan: SolanaSwapPlan): HTMLElement | null {
    const { mint, symbol, amount, decimals, uiMultiplier } = plan.input;
    const whole = Number(formatUnits(amount, decimals)) * (uiMultiplier ?? 1);
    return this.hooks.taxNote?.({ chainId: SOLANA_CHAIN_ID, token: mint === NATIVE_SOL ? undefined : mint, symbol, amount: whole, usd: planWorth(plan).usdIn }) ?? null;
  }

  private confirmSwap(): void {
    const plan = this.plan;
    const trader = this.trader;
    if (!plan || !trader) return;
    if (Date.now() - plan.at > PLAN_MAX_AGE_MS) {
      this.hooks.toast('Das Angebot ist älter als 30 s: neu berechnet.');
      this.getQuote();
      return;
    }
    const taken = takenQuote(plan);
    const out = plan.output;
    this.hooks.openDialog(
      'Tauschen auf Solana',
      [
        h('p', {}, `${units(plan.input.amount, plan.input.decimals, plan.input.uiMultiplier)} ${plan.input.symbol}${plan.input.usd !== undefined ? ` (≈ ${money(plan.input.usd)})` : ''}`),
        h('p', {}, '→ ', h('strong', {}, `${units(taken.outAmount, out.decimals, out.uiMultiplier)} ${out.symbol}`), ` (mindestens ${units(taken.minOut, out.decimals, out.uiMultiplier)})`),
        ...worthNotes(plan),
        this.taxNote(plan),
        h(
          'p',
          { class: 'small muted' },
          `Über ${SOURCE_NAMES[taken.source]}${this.way ? ', selbst gewählt' : ''}. Vor dem Senden simuliert die App die Transaktion auf der Chain und prüft, dass nicht mehr abgeht und mindestens das Minimum ankommt. ` +
            (taken.source === 'traders' ? 'Die Gebühr zahlt der Händler; ein neues Token-Konto kostet einmalig ≈ 0,002 SOL.' : 'Gebühr meist unter 0,001 SOL; ein neues Token-Konto kostet einmalig ≈ 0,002 SOL.'),
        ),
      ],
      'Tauschen',
      () => {
        void this.hooks.runTrade('Tauschen auf Solana', async (progress) => {
          const given = `${units(plan.input.amount, plan.input.decimals, plan.input.uiMultiplier)} ${plan.input.symbol}`;
          const expected = { kind: 'swap' as const, title: `${given} → ≈ ${units(taken.outAmount, out.decimals, out.uiMultiplier)} ${out.symbol}`, detail: `über ${SOURCE_NAMES[taken.source]}` };
          let result!: Awaited<ReturnType<typeof trader.swap>>;
          await this.onRecord(expected, async (signed) => {
            result = await trader.swap(plan, progress, signed).catch((error: unknown) => {
              // nothing was swapped: the others with the numbers of now
              if (error instanceof SolanaRefusedError && this.plan === plan) {
                for (const source of error.sources) this.refused.add(source);
                this.way = undefined;
                this.getQuote(error.message);
              }
              throw error;
            });
            return { kind: 'swap', title: `${given} → ${units(result.received, out.decimals, out.uiMultiplier)} ${out.symbol}`, detail: `über ${SOURCE_NAMES[result.source]}`, signature: result.signature };
          });
          const got = `${units(result.received, out.decimals, out.uiMultiplier)} ${out.symbol}`;
          this.hooks.log.push(
            'meldung',
            undefined,
            `Solana: ${units(plan.input.amount, plan.input.decimals, plan.input.uiMultiplier)} ${plan.input.symbol} → ${got} über ${SOURCE_NAMES[result.source]}: ${SOLSCAN}/tx/${result.signature}`,
          );
          if (result.source === 'traders') this.hooks.proven?.mark('traders');
          this.hooks.toast(`Getauscht über ${SOURCE_NAMES[result.source]}: ${got}.`);
          this.changed(true);
          this.form.amount = '';
          this.balances = undefined;
          this.refresh(0);
        });
        return true;
      },
    );
  }
}

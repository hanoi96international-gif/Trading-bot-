// The app's screens: wallet setup, overview of the positions with APR, range, compound and profit/loss,
// dialogs for range and settings, log.
import { positionLabel } from '../fables.ts';
import { type TransactionReceipt, getAddress, isAddress, parseUnits } from 'ethers';
import qrcode from 'qrcode-generator';
import LOGO from '../assets/logo.webp';
import { CHAINS, SOLANA_RELAY_ID, chainInfo, chainLabel, explorerOf } from '../chains.ts';
import { MarketPrices, mergedPools } from '../market-price.ts';
import { knownStables, knownTokens, knownWeth, poolStableIndex, setStablePrice } from '../prices.ts';
import { isDollarToken } from '../pegs.ts';
import { PegUi } from './peg-ui.ts';
import { type PegHolding, type PegPosition, PegWatch } from './peg-watch.ts';
import {
  LISTED_GROUPS,
  LISTED_GROUP_NAMES,
  type ListedGroup,
  type ListedToken,
  TOKEN_LIST_DATE,
  issuerName,
  listedGroup,
  listedToken,
  listedTokens,
  searchListed,
} from '../token-list.ts';
import { type PositionResult, type ResultSources, earnedWithin, finalResult, resultTotal } from '../pnl.ts';
import { earningsBox, gainLine, resultBox, signClass } from './result-ui.ts';
import { type Holding,
  type ApyWindow,
  type FinderPool,
  GROUP_NAMES,
  type PoolFilter,
  type PoolGroup,
  type PoolSort,
  type PoolTag,
  FINDER_RANGES,
  type GaugeAprs,
  RANGE_APR_USD,
  SOURCE_NAMES,
  TAG_NAMES,
  WINDOW_NAMES,
  betterPool,
  betterPoolElsewhere,
  betterSolanaPool,
  solanaPoolName,
  type SolanaPoolRef,
  bestRangeAprs,
  emptyAtPrice,
  farmKeepsFees,
  fablesPoolApr,
  nestPoolApr,
  comparableApy,
  currencyCounts,
  earnsText,
  earnsThat,
  dailyPer1000,
  feesPerDay,
  fromLlama,
  isGamble,
  isSpike,
  meanDistorted,
  meteoraBinStep,
  poolMetaText,
  poolTags,
  poolVenue,
  rangeApr,
  rankPools,
  shownWindow,
  steadyApy,
  windowApy,
  staysOut,
  SOLANA_DEX_IDS,
  isSolanaDex,
  solanaDexNames,
} from '../pools.ts';
import { SOLANA } from '../screener.ts';
import { SOLANA_DOLLARS } from '../solana/programs.ts';
import { DEX_NAMES as SOLANA_DEX_NAMES, SOLANA_USDC, type SolanaDex, type SolanaPlace, solanaPoolRef } from './solana-positions.ts';
import { pipsText } from '../uniswap-v4.ts';
import { doubtLine, falseDollarText, falseDollars, feeStrips, hookFeeBox, hookFeeOfPlan, uncheckedText } from './hook-fee-ui.ts';
import { EMPTY_AT_PRICE, aprSplit, bigPercent, hasBooks, liveRangeStrip, rangeAprBox, rangeChoice, rangeStrip } from './range-apr-ui.ts';
import { SOLANA_DEXES, poolUrl as solanaPoolUrl } from './solana-positions-ui.ts';
import { DEXES, type DexId, type DexInfo, SHOWN_DEX_IDS, dexInfo, firstSlipstream, isDexId, keyedByTickSpacing, onePoolPerPair, setsOf, shownDex } from '../dexes.ts';
import { AUTO_RANGE_WIDTHS, type AprRange, type AprView, type BotStatus, type OperationKind, type PositionView } from '../rebalancer.ts';
import { bestNetRange, earningApr as rangeEarningApr, netRange, rebalanceCosts } from '../range-economics.ts';
import { PairVolatility } from './pair-volatility.ts';
import { WalletInputError, accountFromPrivateKey, accountFromSeed, parseSeedPhrase, previewAccounts } from '../wallet.ts';
import { exportPrivateKey, solanaFromMnemonic } from '../solana/keys.ts';
import type { AppPlatform, BackgroundStatus, LockStatus, UpdateStatus } from './device.ts';
import { KyberClient } from './aggregator.ts';
import { VeloraClient } from './velora.ts';
import { type TokenSafety, tokenSafety } from './token-safety.ts';
import { BookMemory } from '../pool-books.ts';
import { dexPoolUrl } from '../pool-sources.ts';
import { isWalletOrigin } from './browser-wallet.ts';
import { PoolDetailsClient } from './pool-details.ts';
import { VaultBook } from './my-vaults.ts';
import { VaultTrader } from './vault-trader.ts';
import { VaultView } from './vault-ui.ts';
import { EtfView } from './rwa-ui.ts';
import { BotRunner, exactWhenText } from './bot-runner.ts';
import { type BotPosition, BotsView } from './bots-ui.ts';
import { type GuardBot, type SwitchBot, botSummary } from '../bots.ts';
import { signed } from '../signed.ts';
import { readable, reasonOf } from '../readable.ts';
import { currencyAt, currencyLabel } from '../currencies.ts';
import { euroShown, showEuros, shownSign } from '../currency.ts';
import { amountHint, typedAmount, typedValue } from '../numbers.ts';
import { isSolanaAddress } from '../solana/base.ts';
import { sendTelegram } from '../notify.ts';
import {
  type Child,
  amount,
  append,
  clear,
  clock,
  compactDollars,
  compactUsd,
  dailyText,
  dateTime,
  glue,
  dotted,
  h,
  money,
  num,
  exactInput,
  numInput,
  pageScroller,
  parseNumber,
  percent,
  price,
  relative,
  scrollPage,
  shortAddress,
  time,
} from './dom.ts';
import { shownStatus } from './dollar-view.ts';
import { later, stages } from './stages.ts';
import { showOut } from './swap-boxes.ts';
import { type Engine, type EngineStatus, type FoundPosition, type LogBuffer, type LogEntry, type PositionPayout, type SlotStatus, isGone } from './engine.ts';
import { ZAP_MAX_LOSS_PERCENT, ZapQueue } from './zap.ts';
import { countedBefore, dollars, emptiedWarning, offMarketText, poolLook } from '../pool-health.ts';
import { DEPOSIT_LOSS, PRICE_LOSS } from '../price-trust.ts';
import { SWAP_WAITS } from '../swap-guard.ts';
import { MerklRewardsBook } from './merkl-rewards.ts';
import { MerklView } from './merkl-ui.ts';
import { MERKL_DISTRIBUTOR } from '../merkl.ts';
import { sleep } from '../timers.ts';
import { minedOf, neverOut, sendAndWait } from './tx.ts';
import { WORTH_KEY, WORTH_SPANS, type WorthHistory, type WorthNow, addWorth, parseWorth, withUnread, worthChange } from './worth-history.ts';
import { historyView } from './apy-chart.ts';
import { type ActiveFilter, FilterPanel, currencyChips, earnsPick, finderField, finderPick, listHead, refreshButton, showReading, sortBar, tagChip } from './finder-controls.ts';
import { foundBox } from './found-ui.ts';
import { type IconName, icon } from './icons.ts';
import { logParts, readableAmounts } from './log-text.ts';
import { type HomeRow, type HomeToken, homeRow, homeRows, rowsUsd } from './home-tokens.ts';
import { backHeader, navRow, quickButton, switchRow } from './rows.ts';
import {
  AUTO_RANGE_LABEL,
  cardApr,
  compoundInfo,
  compoundSelect,
  compoundValue,
  eventLine,
  kv,
  MODE_LABELS,
  modeSection,
  headButton,
  moreSection,
  nextRange,
  opButton,
  openHero,
  opsRow,
  outText,
  positionHead,
  type PositionState,
  positionStats,
  RANGE_CHIPS,
  rangeBlock,
  type RangeOptions,
  RELOAD_AFTER_TYPING_MS,
  shareButtons,
  shareOf,
  stateBadge,
  summaryRow,
  valueParts,
} from './position-card.ts';
import { ApprovalNotes } from './approvals.ts';
import { BACKUP_AT_KEY } from './backup.ts';
import { REPORT_HOUR, REPORT_KEY, type ReportInput, dayOf, firstDay, reportDue, reportText } from './daily-report.ts';
import { Heartbeat } from './heartbeat.ts';
import { LEDGER_KINDS, Ledger, NATIVE_TOKEN, readEvmTransaction } from './ledger.ts';
import { EURC, EURC_SOLANA, EURO_CHAIN, EuroRate, TAX_KEY, TaxView } from './tax-ui.ts';
import { RESTART_NOTE_KEY, ToolsView } from './tools-ui.ts';
import { Breather } from './breather.ts';
import { DrawPace } from './draw-pace.ts';
import { PageMemory, SETTLE_MS, asShown } from './page-memory.ts';
import { chainLogoUrl, dexLogoUrl, inlineLogo, pairLogos, pairSymbols, protocolLogoUrl, tokenAvatar, tokenLogoUrl } from './logos.ts';
import type { PoolFinder, PoolFinderState } from './pool-finder.ts';
import type { PoolLookup } from './pool-lookup.ts';
import type { PoolListing } from './pool-listing.ts';
import type { V4Keys } from './v4-keys.ts';
import type { UnmanagedPool } from '../pool-directory.ts';
import { unmanagedBox } from './unmanaged-ui.ts';
import { famousName, isDollarAt, isStranger, movesAsNamed, poolWords, strangers, trustedToken, watchedDollar } from '../fund-tokens.ts';
import { RangeReader, depthReadable } from './range-reader.ts';
import { LIVE_FRESH_MS, LIVE_SOLANA, LiveTradingReader } from './live-trading.ts';
import type { CatalogPools } from './catalog-pools.ts';
import type { StockMarket } from './stock-market.ts';
import { RWA_SOLANA, RWA_TOKENS, type RwaLive, type RwaToken } from '../rwa.ts';
import { assetsOf, placesOf, planPlace, symbolOn } from '../buyable.ts';
import type { HlFunds } from './hl-funds.ts';
import { Bridge } from './bridge.ts';
import { BridgeView } from './bridge-ui.ts';
import { HyperCoreView } from './hypercore-ui.ts';
import { SolanaView } from './solana-ui.ts';
import type { SolanaWallet } from './solana-wallet.ts';
import { packKeys, unpackKeys } from './vault-secret.ts';
import { type Account, Accounts, type WalletSigner } from './accounts.ts';
import { AccountsView, type Purse } from './accounts-ui.ts';
import { AddressBook } from './address-book.ts';
import { NftBook } from './nft-book.ts';
import { NftView } from './nft-ui.ts';
import { SendView } from './send-ui.ts';
import { TokenCharts } from './token-chart.ts';
import { HiddenTokens, TokenView } from './token-ui.ts';
import { type AppAction, type Scanned, readLink } from './payment-link.ts';
import { Scanner, canScan } from './scanner.ts';
import { IncomingWatch, LookClock, arrivalsOf } from './incoming.ts';
import { pullToRefresh, sheetGesture } from './gestures.ts';
import { type BrowserSite, BrowserView, openText } from './browser-ui.ts';
import { siteHost } from './sites.ts';
import { APP_PROJECT_ID, WalletConnectView, type WalletConnectViewHooks } from './walletconnect-ui.ts';
import type { JupiterAccess } from './jupiter.ts';
import { Proven } from './unproven.ts';
import { NATIVE, RELAY_KEY_HELP, RelayClient, SOLANA_CHAIN_ID, isFinal } from './relay.ts';
import { SwapChoice, planWarnings, wayLines, waysList } from './swap-ways-ui.ts';
import {
  DEFAULT_SLIPPAGE,
  type CreatePlan,
  type CreateRequest,
  type CreateResult,
  NotSentError,
  type PoolInfo,
  type SwapPlan,
  type TokenRef,
  TradeError,
  Trader,
  WayRefusedError,
  keyLabel,
  parseAmount,
  poolDoubt,
} from './trader.ts';
import { SendError, type WalletBalances, type WalletToken, WalletHome, formatAmount, pastNodes, shownTotal, withoutText } from './wallet-home.ts';
import { type WalletTx, WalletHistory, onRecord } from './wallet-history.ts';
import { type AppSettings, type ContractSettings, type RangeSetting, ValidationError, cleanJupiterKey, cleanRelayKey, dexChainIds, knownChainIds, maxGasOf, slotDex } from './settings.ts';

/** The groups of the pool finder whose pools hold a fund, a stock or a metal. */
const FUND_GROUPS: ReadonlySet<PoolGroup> = new Set<PoolGroup>(['stock', 'metal', 'commodity', 'index', 'etf']);
/** The pools of a fund on all of its chains, for the pool finder. */
const holdingOf = (token: RwaToken): Holding => ({
  name: token.symbol,
  at: new Set([...token.chains.map((chain) => `${chain.chainId}:${chain.address.toLowerCase()}`), ...(token.solana ? [`${RWA_SOLANA}:${token.solana.address.toLowerCase()}`] : [])]),
});
/** So long the choice of both tokens in the swap form rests before their pools are read ahead (ms). */
const AHEAD_REST_MS = 400;
const STATUS_MS = 2000;
/** The euro's price is asked for again after this (what was read counts for hours, see EuroRate). */
const EURO_ASK_MS = 60_000;
/** Storage key (with the wallet address): when the wallet's positions were last searched for (up to 2.3.2). */
const OLD_SEARCH_KEY = 'positionSearch';
/** While the app is on the screen, what it shows is compared with the chains this often (`Engine.compare`). */
const COMPARE_MS = 60_000;
/** A transaction of the app still counts as on its way for so long when the app compares itself with the chains. */
const SENDING_MS = 10 * 60_000;
/** A transaction without a block for this long is looked up by its number: did it ever go out? */
const NEVER_OUT_MS = 30 * 60_000;
/** After this long nobody says "läuft" any more of one whose end is not known. */
const STILL_RUNNING_MS = 6 * 60 * 60_000;
const APR_MS = 30_000;
/** APR younger than this is not read again by the timer (each check reads it anyway). */
const APR_FRESH_MS = 25_000;
const DIALOG_APR_MS = 20_000;
/** While the app is on the screen, the positions are read again this often (also when the bot runs). */
const LIVE_MS = 15_000;

/** What the check of a card's pool put right (src/pool-check.ts), with what its source says. */
function checkText(pool: FinderPool, source: string): string {
  const check = pool.check!;
  const parts = [
    check.countedUsd !== pool.tvlUsd ? `Im Pool liegen jetzt ${dollars(pool.tvlUsd)} statt ${dollars(check.countedUsd)}` : '',
    check.countedVolumeUsd !== undefined ? `in 24 Stunden wurden ${dollars(pool.volumeUsd1d ?? 0)} gehandelt statt ${dollars(check.countedVolumeUsd)}` : '',
  ].filter(Boolean);
  return `Nachgeprüft: ${parts.join(', ') || (pool.fee === 0 ? 'Die Einzahler bekommen in diesem Pool nichts von der Gebühr' : 'Der Pool nimmt jetzt eine andere Gebühr')}. ${source} nennt ${percent(check.countedApy)}.`;
}

const AERO_URL = 'https://aero.xyz';

type Tab = 'start' | 'positionen' | 'dexe' | 'pools' | 'swap' | 'bots' | 'verlauf' | 'einstellungen';
/** Tab "Swap": swapping on an EVM chain, on Solana or bridging between chains. */
type SwapMode = 'swap' | 'solana' | 'hypercore' | 'bridge';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'start', label: 'Übersicht', icon: 'home' },
  { id: 'positionen', label: 'Positionen', icon: 'drop' },
  { id: 'pools', label: 'Finden', icon: 'search' },
  { id: 'swap', label: 'Swap', icon: 'swap' },
  { id: 'bots', label: 'Bots', icon: 'bot' },
];
/** Pages without a button at the bottom: their name and the tab they belong to (the way back). */
const PAGES: Partial<Record<Tab, { label: string; of: Tab }>> = {
  dexe: { label: 'DEXe', of: 'pools' },
  verlauf: { label: 'Verlauf', of: 'start' },
  einstellungen: { label: 'Optionen', of: 'start' },
};
const labelOf = (tab: Tab): string => PAGES[tab]?.label ?? TABS.find((entry) => entry.id === tab)?.label ?? 'Seite';
/** Periods of the profit/loss, short for the switch (the engine names them "1 Tag" … "Gesamt"). */
/** The stablecoin watch leaves out what lies free in the wallet below this. */
const PEG_MIN_USD = 5;
/** The record of the wallet's worth waits this long for a first look that misses nothing. */
const WORTH_WAIT_MS = 10 * 60_000;
/** Chains the wallet holds something on, for the next start of the app. */
const WALLET_CHAINS_KEY = 'walletChains';
/** How often the app looks for money that came by itself: on the screen, and in the background. */
const MONEY_MS = 2 * 60_000;
const MONEY_HIDDEN_MS = 10 * 60_000;
/** What drawing the page loads is tried again this long after a failure at the earliest. */
const LOAD_RETRY_MS = 15_000;
/** The page drew itself in a circle (see breather.ts): the next drawing comes this much later. */
const CIRCLE_MS = 1_000;
/** Entries of "Zuletzt" on the overview. */
const RECENT_SHOWN = 4;
const PNL_SHORT: Record<string, string> = { '1 Tag': '24 h', '1 Woche': '7 T', '1 Monat': '30 T', '1 Jahr': '1 J', Gesamt: 'Alles' };
/** Start of the warning before something stops an open rebalance or compound; the caller says until when. */
const OPEN_OPERATION_WARNING =
  'Gerade läuft ein Rebalance oder Compound. Er bleibt dann an dieser Stelle stehen: schon abgezogene Token liegen im Wallet,';

export interface UiHooks {
  platform: AppPlatform;
  settings: AppSettings;
  log: LogBuffer;
  saveSettings(): void;
  /** Creates the engine for a key (after the setup or at the start). */
  startEngine(privateKey: string): Engine;
  setRunning(running: boolean): void;
  /** Read all positions now: a check of the bot if it runs, otherwise reading only (skipped while one runs). */
  checkNow(): void;
  /** Applies changes of the app settings (throws ValidationError) and tells the background service. */
  updateAppSettings(patch: Record<string, unknown>): void;
  removeWallet(): Promise<void>;
  /** Stops the bot for good: a backup is brought back and the app starts anew. */
  halt(): Promise<void>;
  /** Pool finder: best pools for BTC, ETH, XRP and stables (reads at every start of the app). */
  poolFinder: PoolFinder;
  /** Looks for more pools of what the user searches for. */
  poolLookup: PoolLookup;
  poolListing: PoolListing;
  /** The keys of Uniswap V4 pools their position manager does not know. */
  v4Keys: V4Keys;
  /** The pools the app was made with, for the time without the directory. */
  catalogPools: CatalogPools;
  /** Prices of the tokenized funds, metals and stocks, and the money in their pools (the ETF finder). */
  stockMarket: StockMarket;
  /** Jupiter's right door for every request of the app (undefined: an app too old for requests). */
  jupiter?: JupiterAccess;
  /** Hyperliquid's stock, index, ETF, commodity and interest-rate markets (the ETF finder's card "Auf Hyperliquid"). */
  hlFunds: HlFunds;
  /** Contracts of the DEXes (Aero's by default, a test chain's own). */
  contracts: ContractSettings;
}

export class AppUi {
  private engine?: Engine;
  private readonly main = h('main', { class: 'screen' });
  /** Keeps swiped rows and opened sections over the drawings of the page; holds a drawing while a finger is on it. */
  private readonly memory = new PageMemory(this.main);
  /** (the message is for the tests: they fail on it; the app goes on, only slower) */
  /** When the background may draw the page. */
  private readonly pace = new DrawPace();
  private readonly breather = new Breather(() => console.error('Die Seite zeichnet sich ohne Pause immer wieder neu.'));
  /** A drawing waits for the end of a touch or a scroll. */
  private laterTimer?: ReturnType<typeof setTimeout>;
  private laterForce = false;
  private readonly toastBox = h('div', { class: 'toasts', role: 'status' });
  private dialog?: HTMLElement;
  /** Lies over everything while the app ends something and starts anew (`leaving`). */
  private veil?: HTMLElement;
  private dialogClosed?: () => void;
  /** The open dialog is a picker: closing it leaves the page as it is (a form keeps what was typed). */
  private dialogKeepsPage = false;
  private statusTimer?: ReturnType<typeof setInterval>;
  private aprTimer?: ReturnType<typeof setInterval>;
  private liveTimer?: ReturnType<typeof setInterval>;
  /** The app went to the background (Android onPause): no reading and no rendering until it is back. */
  private paused = false;
  private signature = '';
  private logShown = 40;
  private readonly openDetails = new Set<string>();
  private readonly poolPanel = new FilterPanel();
  /** What the list shows that was redrawn under the search field (refreshResults). */
  private resultsSeen = '';
  private addValue = '';
  private addChain = CHAINS[0]!.id;
  private found?: FoundPosition[];
  private adding = false;
  /** The user has the wallet's positions searched for on all DEXes and chains (button "Positionen suchen"). */
  private searchingAll = false;
  /** The app compares itself with the chains; when it last began to, and which chains did not answer then (said once). */
  private comparing = false;
  private comparedFrom = 0;
  private silentTold = '';
  /** The app's browser covers the page: dialogs wait until it is closed. */
  private browserOpen = false;
  /** "Nach Updates suchen" was tapped: its answer comes as a message. */
  private checkingUpdate = false;
  private lastUpdateMessage?: string;
  /** The new version a message was shown for while the app was open (once per version). */
  private announcedUpdate?: number;
  /** Positions opened in the browser whose settings the user has not chosen yet. */
  private readonly newPositions: string[] = [];
  private tab: Tab = 'start';
  /** What "Finden" opens with: the finders or the DEXes, as last seen. */
  private finderPage: 'pools' | 'dexe' = 'pools';
  /** The tab from which the history or the options were opened. */
  private returnTo: Tab = 'start';
  /** DEX shown in the tab "DEXe" (its browser card and the form to add a position). */
  /** The DEX shown in the tab "DEXe": one of the bot's EVM DEXes or a Solana DEX. */
  private otherDex: DexId | SolanaDex = 'aero';
  /** Tab "Swap": swapping on a chain or bridging to another. */
  private swapMode: SwapMode = 'swap';
  /** The swap card of the tab, kept across redraws while the balances stay the same (else the inputs were lost). */
  private swapCard?: { element: HTMLElement; balances: string };
  /** Filters of the pool finder (for this run of the app). */
  private poolFilter: PoolFilter = { group: 'all', minTvlUsd: 0, sort: 'score', window: '24h', query: '' };
  private poolsShown = 25;
  /** Element to scroll to after the next render (a position card). */
  private scrollTarget?: string;
  /** The app asked for the notification permission once in this run. */
  private notificationsAsked = false;
  /** Wallet part: balances, receiving and sending. */
  private readonly wallet: WalletHome;
  private readonly accounts: Accounts;
  private readonly accountsView: AccountsView;
  private readonly addressBook: AddressBook;
  private readonly sendView: SendView;
  private readonly nftView: NftView;
  private readonly scanner: Scanner;
  private readonly hiddenTokens: HiddenTokens;
  private readonly incoming: IncomingWatch;
  private settledAt = 0;
  /** Transfers whose outcome somebody waits for (hashes). */
  private readonly watched = new Set<string>();
  private lookingForMoney = false;
  private entering?: ReturnType<typeof setTimeout>;
  private readonly moneyClock = new LookClock();
  /** What could not be drawn was told once. */
  private brokenTold = '';
  private readonly tokenView: TokenView;
  /** The wallet browser, and the pages the user let in there. */
  readonly browserView: BrowserView;
  /** "Verkaufen" on a token's page: the token the swap form starts with. */
  private swapSell?: { chainId: string; address?: string };
  /** Swaps and new positions from the wallet. */
  private readonly trader: Trader;
  /** APR by range of the shown pools without a gauge (their liquidity read in the background). */
  private readonly rangeReader: RangeReader;
  private readonly live: LiveTradingReader;
  /** Trading of the last hour in the pools on screen whose APR comes from a gauge (the others: `rangeReader.hour`). */
  private readonly hours = new Map<string, { at: number; hourUsd?: number }>();
  /** Counts the answers that changed them (they redraw the list). */
  private hoursRead = 0;
  /** Counts Jupiter's answers with the logos of the Solana pools in the finder (they redraw the list). */
  private solanaLogos = 0;
  /** The mints of the pools shown so far: whose logo Jupiter still owes is asked for again (keepFresh). */
  private readonly solanaShown = new Set<string>();
  /** The funds whose pools the page drawn looked up: those without an answer are asked for again (keepFresh). */
  private readonly fundsLookedUp = new Map<string, RwaToken>();
  /** The wallet's own transactions (transfers, swaps, bridges, new positions). */
  private readonly history: WalletHistory;
  /** Every transaction of the app with its amounts and prices (the history as a table). */
  private readonly ledger: Ledger;
  /** Contracts allowed in the app's browser, for the list of approvals. */
  readonly approvalNotes: ApprovalNotes;
  private readonly heartbeat: Heartbeat;
  /** Backup, approvals, daily summary, watchdog, private sending, table. */
  private readonly tools: ToolsView;
  private readonly taxView: TaxView;
  /** The euro's price, for amounts in euros and the tax table. */
  private readonly euro: EuroRate;
  private euroAskedAt = 0;
  /** The tab "Bridge" (Relay). */
  private readonly bridgeView: BridgeView;
  private readonly hyperCore: HyperCoreView;
  /** Solana: the wallet card on the overview and the mode "Solana" of the tab Swap. */
  private readonly solanaView: SolanaView;
  /** Dollar tokens that lose their dollar, and what to do then. */
  private readonly pegWatch: PegWatch;
  private readonly pegUi: PegUi;
  /** Pages outside the app's browser (Safari on the iPhone) over WalletConnect; set by main.ts. */
  private walletConnect?: WalletConnectView;
  /** Links to the pages of pools and vaults (DefiLlama's details). */
  private readonly poolDetails: PoolDetailsClient;
  /** Relay with the user's API key: bridge, pool switcher and Solana's swaps. */
  private readonly relay: RelayClient;
  private readonly jupiter?: JupiterAccess;
  /** The vault finder and "Meine Vaults" (tab "Pools", switch "Vaults"). */
  private readonly vaultView: VaultView;
  /** What the tab "Pools" shows: liquidity pools, vaults or tokenized ETFs and metals. */
  private finderMode: 'pools' | 'vaults' | 'etfs' = 'pools';
  /** The ETF finder (tab "Pools", switch "ETF"). */
  private readonly etfView: EtfView;
  /** The token "Kaufen" in the ETF finder chose: the swap form takes it as the target. */
  private swapPreset?: { chainId: string; address: string; symbol: string };
  /** What is chosen and typed in the swap form: it outlives the form, which is built anew when the balances change. */
  private swapDraft?: { account: string; chainId: string; from?: string; to: string; toLabel: string; custom: string; amount: string; slippage: string; way?: string };
  /** The app's bots (savings plan, price orders, gas guard, yield optimizer, harvest), run after each pass. */
  private readonly bots: BotRunner;
  /** Zap out: what a position paid out, swapped into the token the user chose (kept until done). */
  private readonly zaps: ZapQueue;
  /** Rewards of Merkl's campaigns the wallet can claim, and their card on the overview. */
  private readonly merkl: MerklRewardsBook;
  private readonly merklView: MerklView;
  /** The tab "Bots". */
  /** What the tab "ETF" lists, made once per list of found tokens. */
  private assetList?: { found: readonly RwaToken[]; catalog: readonly RwaToken[]; tokens: readonly RwaToken[] };
  private readonly botsView: BotsView;
  /** A swap or a new position is being sent (one at a time). */
  private trading = false;
  private balances?: WalletBalances;
  private balancesLoading = false;
  /** Chains and position tokens the balances were read for: a new position's tokens are read at once. */
  private balancesKey = '';
  /** Chains whose balances the overview reads (those with positions, Base, and every chain a balance was found on). */
  private readonly walletChains = new Set<string>(['8453']);
  /** Volatility of a pool's pair (Hyperliquid's hourly candles), for the net APR of the ranges. */
  private pairVolatility?: PairVolatility;
  /** Width (±%) asked for when the app made a position, until the dialog "Neue Position" took it as the bot's range. */
  private readonly wantedRange = new Map<string, number>();
  /** Period of the profit/loss of all positions on the overview. */
  private pnlPeriod = 'Gesamt';
  /** When the balances could not be read last (0: they could). */
  private balancesFailedAt = 0;
  private balancesAgain = false;
  /** The wallet's total over time (overview), the span shown, and when it was last written to the storage. */
  private worth?: WorthHistory;
  private worthSpan = '24 h';
  /** Balances up to this reading are in the record; readings from before `worthHeldAt` fell into something under way. */
  private worthReadAt = 0;
  private worthHeldAt = 0;
  private worthWaitsSince?: number;
  /** Protocol: everything, or only messages and warnings. */
  private logImportant = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: UiHooks,
  ) {
    append(this.root, [this.main, this.toastBox]);
    document.addEventListener('visibilitychange', () => this.onVisible());
    this.memory.listen(document);
    this.listenForTouches();
    const platform = hooks.platform;
    // (Jupiter by the right one of its two addresses, whoever asks)
    const jupiter = hooks.jupiter;
    this.jupiter = jupiter;
    const requester = jupiter?.request;
    const market = requester ? new MarketPrices((url) => requester({ method: 'GET', url }, 15_000)) : undefined;
    // each account has its own: the bot's here, the further ones when they are chosen (accounts-ui.ts)
    const makeWallet = (signer: () => WalletSigner | undefined): { wallet: WalletHome; trader: Trader } => {
      const wallet = new WalletHome({
        engine: signer,
        settings: hooks.settings,
        contracts: hooks.contracts,
        post: hooks.platform.post,
        market: (chainId) => market?.on(chainId),
        storage: hooks.platform.storage,
      });
      // every swap compares the app's direct pools with these aggregators and takes the best way after gas
      const trader = new Trader(wallet, hooks.contracts, [new KyberClient(requester), new VeloraClient(requester)], {
        pastNode: pastNodes(hooks.settings, hooks.platform.post),
        bookMemory: new BookMemory(hooks.platform.storage, 'poolBooks'),
        v4KeyLookup: (chainId, poolId, tokens, createdAt) => hooks.v4Keys.of(chainId, poolId, tokens, createdAt),
        // (the app's own directory has the pools DexScreener leaves out because nobody traded there lately)
        marketPools: async (chainId, token) => mergedPools(...(await Promise.all([market?.poolsOf(chainId, token) ?? [], hooks.poolListing.poolsOf(chainId, token)]))),
        marketSilent: (chainId, token) => market?.silentAbout(chainId, token) ?? false,
        apiGet: requester
          ? async (url) => {
              const response = await requester({ method: 'GET', url }, 30_000);
              return { status: response.status, body: response.body };
            }
          : undefined,
      });
      return { wallet, trader };
    };
    ({ wallet: this.wallet, trader: this.trader } = makeWallet(() => this.engine));
    this.live = new LiveTradingReader(requester);
    this.rangeReader = new RangeReader(
      async (pool) => {
        const depth = await (pool.solana
          ? this.solanaView.positions.poolDepth(pool.solana, pool.tokens![0]!, pool.tokens![1]!, {
              feeRate: pool.fee,
              tvlUsd: pool.tvlUsd,
              binStep: meteoraBinStep(pool),
              address: pool.address,
            })
          : this.trader.poolDepth({ chainId: pool.chainId!, dex: pool.bot!, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address }));
        // and what was traded in it up to now: the list's numbers are up to a day old
        const chain = pool.solana ? LIVE_SOLANA : pool.chainId!;
        const live = await this.live.of(chain, depth.address);
        if (live) return { ...depth, live: { ...live, ...depth.live } };
        return this.live.answered(chain, depth.address) ? depth : { ...depth, liveMissing: true };
      },
      () => this.update(),
      Date.now,
      // (the trading of up to 30 pools of a chain is one question)
      (pools) => {
        for (const pool of pools) void this.live.of(pool.solana ? LIVE_SOLANA : pool.chainId!, pool.address);
      },
      this.pace,
    );
    const usdOf = (chainId: string, token: string): Promise<number | undefined> => {
      if (chainId === SOLANA_CHAIN_ID) return this.solanaView.priceOf(token);
      if (token !== NATIVE_TOKEN) return this.tokenUsd(chainId, token);
      // (a test chain has a wrapped coin of its own)
      const wrapped = (chainInfo(chainId)?.gasSymbol === 'ETH' ? hooks.contracts.wrappedGas : undefined) ?? knownWeth(chainId);
      // Arc pays gas in USDC
      return wrapped ? this.tokenUsd(chainId, wrapped) : Promise.resolve(chainInfo(chainId)?.gasSymbol === 'USDC' ? 1 : undefined);
    };
    const euro = (this.euro = new EuroRate(platform.storage, [
      async () => (await market?.on(EURO_CHAIN)?.(EURC))?.usd,
      async () => (await this.solanaView.marketOf(EURC_SOLANA))?.usd,
    ]));
    showEuros(hooks.settings.euro ? euro.last?.usd : undefined);
    this.ledger = new Ledger({
      storage: platform.storage,
      read: async (chainId, hash, tries) => {
        if (chainId === SOLANA_CHAIN_ID) return this.solanaView.readTransaction(hash);
        if (!this.engine) throw new Error('Keine Wallet in der App');
        return readEvmTransaction(this.wallet.provider(chainId), this.engine.address, hash, tries);
      },
      token: (chainId, token) => (chainId === SOLANA_CHAIN_ID ? this.solanaView.tokenMeta(token) : this.wallet.token(chainId, token)),
      usd: usdOf,
      eur: () => euro.now(),
      resting: () => this.hidden() && !this.hooks.settings.running,
      changed: () => {
        this.taxView.forget();
        if (this.tab === 'verlauf') this.update();
      },
    });
    this.taxView = new TaxView({
      storage: platform.storage,
      ledger: this.ledger,
      euro,
      held: () => [
        ...(this.balances?.tokens ?? []).map((token) => ({ chainId: token.chainId, token: token.address, symbol: token.symbol, amount: Number(token.amount) / 10 ** token.decimals, usd: token.usd })),
        ...this.solanaView.held(),
      ],
      isDollar: (chainId, token, symbol) =>
        token === undefined ? isDollarToken(symbol) : chainId === SOLANA_CHAIN_ID ? this.solanaView.positions.isDollar({ mint: token, symbol }) : this.isDollar(chainId, token, symbol),
      saveFile: platform.saveFile ? (name, type, text) => platform.saveFile!(name, type, text) : undefined,
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      toast: (text, error) => this.toast(text, error),
      errorText,
      // (after the dialog it was typed in is closed: under one nothing is drawn)
      changed: () => setTimeout(() => this.update(true), 0),
    });
    this.approvalNotes = new ApprovalNotes(platform.storage);
    this.heartbeat = new Heartbeat(platform.post);
    this.history = new WalletHistory(platform.storage, (tx) => {
      this.moneyClock.own();
      this.ledger.track({ at: tx.at, chainId: tx.chainId, hash: tx.hash, kind: tx.kind, title: tx.detail ? `${tx.title} (${tx.detail})` : tx.title });
    });
    this.zaps = new ZapQueue({
      storage: platform.storage,
      prepareSwap: (request) => this.trader.prepareSwap(request),
      swap: (plan, progress, watch) => this.trader.swap(plan, progress, watch),
      unwrapNative: (chainId, amount, progress, watch) => this.trader.unwrapNative(chainId, amount, progress, watch),
      outcome: async (chainId, hashes) => {
        const receipt = await minedOf(this.wallet.provider(chainId), hashes);
        return receipt && { hash: receipt.hash, ok: receipt.status === 1 };
      },
      neverOut: (chainId, nonce) => neverOut(this.wallet.provider(chainId), this.wallet.requireEngine().address, nonce),
      wrappedGas: (chainId) => this.trader.wrappedGasToken(chainId),
      balanceOf: (chainId, token) => this.trader.walletBalance(chainId, token),
      // without the engine nothing is sent (no wallet yet, or it was just removed)
      chainBusy: (chainId) => !this.engine || this.engine.chainBusy(chainId),
      gasSymbol: (chainId) => chainInfo(chainId)?.gasSymbol ?? 'ETH',
      log: (level, text) => hooks.log.push(level, undefined, text),
      notify: (title, text) => this.botMessage(title, text),
      swapped: (job, title, way, hash) =>
        this.history.add({ at: Date.now(), chainId: job.chainId, kind: 'swap', title, detail: `${way} · aus ${job.position}`, hash, status: 'ok' }),
    });
    this.accounts = new Accounts({ vault: platform.vault, storage: platform.storage });
    this.addressBook = new AddressBook(platform.storage);
    this.scanner = new Scanner(this.root);
    this.hiddenTokens = new HiddenTokens(platform.storage);
    this.browserView = new BrowserView({
      platform,
      sites: () => this.browserSites(),
      names: () => [...this.browserSites().map((site) => site.url), ...Object.values(DEXES).map((dex) => dex.url)].flatMap((url) => siteHost(url) ?? []),
      known: (origin) => isWalletOrigin(origin),
      account: () => this.accounts.active()?.name ?? 'deinem Konto',
      wallet: () => [this.accounts.active()?.address, ...this.accounts.list().map((account) => account.address), this.solanaView.address].join(' '),
      keys: () => {
        try {
          const secret = platform.vault.load();
          return secret ? unpackKeys(secret) : undefined;
        } catch {
          return undefined;
        }
      },
      confirm: (request) => platform.walletConfirm(request),
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      closeDialog: () => this.closeDialog(true),
      toast: (text, error) => this.toast(text, error),
      log: (level, text) => {
        hooks.log.push(level, undefined, text);
        hooks.log.flush();
      },
      opened: () => {
        this.browserOpen = true;
      },
    });
    this.incoming = new IncomingWatch(platform.storage, ({ chainId, address }) =>
      address === undefined || knownTokens(chainId).some((known) => known.toLowerCase() === address.toLowerCase()) ? 'always' : listedToken(chainId, address) ? 'listed' : undefined,
    );
    this.tokenView = new TokenView({
      charts: new TokenCharts(requester, (chainId) => knownWeth(chainId)),
      hidden: this.hiddenTokens,
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      closeDialog: () => this.closeDialog(false),
      toast: (text, error) => this.toast(text, error),
      send: (purse, token) => this.sendView.open(purse, undefined, token),
      sell: (token) => {
        this.closeDialog(false);
        this.openSwapTab('swap');
        this.swapSell = { chainId: token.chainId, address: token.address };
        this.swapDraft = undefined;
        this.swapCard = undefined;
        this.render(true);
      },
      buy: (token) => {
        this.closeDialog(false);
        this.openSwapTab('swap', { chainId: token.chainId, address: token.address?.toLowerCase() ?? 'native', symbol: token.symbol });
      },
      copyText: (text) => platform.copyText(text),
      openUrl: (url) => this.openPage(url),
      safety: (token) => (requester && token.address ? tokenSafety(requester, token.chainId, token.address, token.symbol) : Promise.resolve(undefined)),
      chains: () => knownChainIds(hooks.settings),
      sparkline: (points) => sparkline(points),
      changed: () => this.update(true),
      errorText,
    });
    const nftBook = new NftBook({
      request: requester,
      storage: platform.storage,
      chains: (address) => {
        const all = knownChainIds(hooks.settings);
        const purse = this.purse();
        const tokens = purse.account.address === address ? (purse.balances?.tokens ?? []) : [];
        const used = new Set(tokens.filter((token) => token.amount > 0n).map((token) => token.chainId));
        return [...all.filter((id) => used.has(id)), ...all.filter((id) => !used.has(id))];
      },
      changed: () => {
        this.nftView.refresh();
        this.update();
      },
    });
    this.nftView = new NftView({
      book: nftBook,
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      toast: (text, error) => this.toast(text, error),
      copyText: (text) => platform.copyText(text),
      openPage: (url) => this.openPage(url),
      openPositions: () => this.showTab('positionen'),
      send: (purse, nft, title) => this.sendView.openNft(purse, nft, title, (amount) => nftBook.sent(purse.account.address, nft, amount)),
      sendSolana: (nft, title) => {
        const { wallet } = this.solanaView;
        if (wallet) this.solanaView.sendNft(nft, title, (amount) => nftBook.sent(wallet.address, nft, amount));
      },
      solana: () => {
        const { wallet } = this.solanaView;
        return wallet && { wallet, readable: !this.isWeb() };
      },
      chains: () => knownChainIds(hooks.settings),
      errorText,
    });
    this.sendView = new SendView({
      book: this.addressBook,
      accounts: () => this.accounts.list(),
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      toast: (text, error) => this.toast(text, error),
      authenticate: (title) => this.authenticate(title),
      route: (scanned) => this.openScanned(scanned),
      scan: canScan() ? (onText) => this.scan(onText) : undefined,
      log: (level, text) => {
        hooks.log.push(level, undefined, text);
        hooks.log.flush();
      },
      changed: () => this.update(true),
      errorText,
    });
    this.accountsView = new AccountsView({
      accounts: this.accounts,
      storage: platform.storage,
      make: makeWallet,
      sent: () => this.moneyClock.own(),
      chains: () => knownChainIds(hooks.settings),
      knownTokens: () => this.knownTokens(),
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      closeDialog: () => this.closeDialog(false),
      toast: (text, error) => this.toast(text, error),
      // showing or removing a key always asks for the fingerprint or PIN if the phone has one
      confirmOwner: (title) => (platform.lockStatus()?.available ? platform.authenticate(title) : Promise.resolve(true)),
      setSecure: (secure) => platform.setSecure(secure || !this.engine),
      copyText: (text) => platform.copyText(text),
      copySecret: (text) => this.copySecret(text),
      secretField: (rows, placeholder, label) => secretField(rows, placeholder, label),
      receive: (address, account) => this.receiveDialog(address, account),
      openToken: (purse, token) => this.tokenView.open(purse, token),
      isHidden: (token) => this.hiddenTokens.has(token),
      tokenLinks: (purse) => this.tokenLinks(purse),
      send: () => void this.sendWhenRead(),
      swap: () => this.openSwapTab('swap'),
      scan: canScan() ? () => this.scan((text) => this.openScanned(readLink(text))) : undefined,
      browser: () => this.browserView.home(),
      switched: () => {
        this.swapCard = undefined;
        this.swapDraft = undefined;
        this.swapPreset = undefined;
        // (money may have moved between the accounts since it was read)
        this.purse().reload();
        this.render(true);
        scrollPage();
      },
      changed: () => this.update(this.tab !== 'pools'),
      hidden: () => this.hidden(),
      errorText,
    });
    const relay = new RelayClient(requester, () => hooks.settings.relayApiKey);
    this.relay = relay;
    this.poolDetails = new PoolDetailsClient(requester);
    // one vault trader and one list of "Meine Vaults" for the vault finder and the yield bot
    const vaultTrader = new VaultTrader(this.wallet);
    const vaultBook = new VaultBook(hooks.platform.storage);
    this.tools = new ToolsView({
      platform,
      openPage: (url) => this.openPage(url),
      settings: hooks.settings,
      ledger: this.ledger,
      notes: this.approvalNotes,
      heartbeat: this.heartbeat,
      wallet: this.wallet,
      engine: () => this.engine,
      solanaAddress: () => this.solanaView.address,
      web: () => this.isWeb(),
      updateSettings: (patch) => hooks.updateAppSettings(patch),
      busy: () => this.trading || Boolean(this.engine?.rebalanceOpen()) || this.solanaView.positions.busy(),
      halt: () => hooks.halt(),
      leaving: (title, text) => this.leaving(title, text),
      walletTokens: () => this.balances?.tokens ?? [],
      balancesRead: async () => {
        this.loadBalances();
        for (const end = Date.now() + 30_000; this.balancesLoading && Date.now() < end; ) await sleep(250);
      },
      walletChains: () => {
        const tokens = this.positionTokens();
        return new Map([...new Set([...this.walletChains, ...tokens.keys()])].map((chainId) => [chainId, tokens.get(chainId) ?? []]));
      },
      vaults: (chainId) => vaultBook.list().filter((vault) => vault.chainId === chainId).map((vault) => vault.address),
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      closeDialog: () => this.closeDialog(true),
      runTrade: (title, run) => this.runTrade(title, run),
      authenticate: (title) => this.authenticate(title),
      errorText: (error) => tradeErrorText(error),
      fail: (message) => new TradeError(message),
      changed: () => this.update(true),
    });
    this.vaultView = new VaultView({
      finder: () => hooks.poolFinder.state(),
      refresh: () => void hooks.poolFinder.refresh(),
      trader: vaultTrader,
      book: vaultBook,
      poolDetails: this.poolDetails,
      history: this.history,
      log: hooks.log,
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      whileOpen: (go) => this.whileOpen(go),
      runTrade: (title, run) => this.runTrade(title, run),
      openPage: (url) => this.openPage(url),
      openUrl: (url) => this.openPage(url),
      showHistory: (id, title, url) => this.historyDialog(id, title, url),
      folded: (key, summary, ...content) => this.details(key, summary, ...content),
      chainReady: (chainId) => knownChainIds(hooks.settings).includes(chainId),
      // at once after a tap; a list or holdings that arrive in the background wait until no finger is on the page
      changed: () => this.update(true),
      errorText: (error) => tradeErrorText(error),
    });
    this.etfView = new EtfView({
      market: () => hooks.stockMarket.state(),
      countedAt: () => (hooks.poolListing.counted().size ? hooks.poolListing.at : undefined),
      refresh: () => {
        void hooks.stockMarket.refresh(0);
        void hooks.poolListing.refresh(0).then(() => hooks.catalogPools.refresh(0));
        void hooks.hlFunds.refresh(0);
      },
      hl: () => hooks.hlFunds.state(),
      // after the drawing that asks (a reading tells its start at once, which would draw the page within the drawing)
      loadMarket: () => void Promise.resolve().then(() => hooks.stockMarket.refresh()),
      loadHl: () => void Promise.resolve().then(() => hooks.hlFunds.refresh()),
      buy: (token, market) => this.buyToken(symbolOn(token, market.chainId, market.address), market.chainId, market.address),
      solanaPools: (token, mint) => this.solanaView.poolsDialog(mint, token.symbol),
      buySolana: (token, mint) => {
        this.solanaView.preset({ mint, symbol: token.symbol });
        this.openSwapTab('solana');
      },
      savingsPlan: (token) => this.savingsPlan(token),
      showPools: (token) => {
        this.poolFilter.query = '';
        this.poolFilter.holding = holdingOf(token);
        this.poolFilter.group = 'all';
        this.poolFilter.currency = undefined;
        this.poolFilter.chain = undefined;
        this.poolFilter.dex = undefined;
        this.poolFilter.tag = undefined;
        this.poolFilter.earns = undefined;
        this.poolsShown = 25;
        this.finderMode = 'pools';
        this.poolFilter.minTvlUsd = 0;
        this.render(true);
        scrollPage();
      },
      openUrl: (url) => this.openPage(url),
      // after the drawing that asks
      lookUpPools: (token) => {
        this.fundsLookedUp.set(token.id, token);
        void Promise.resolve().then(() => hooks.poolLookup.ofTokens(token.chains));
      },
      chainReady: (chainId) => knownChainIds(hooks.settings).includes(chainId),
      pools: (token) => {
        const seen = new Set<string>();
        const pools: FinderPool[] = [];
        const places = token.chains.map((chain): [string, string] => [chain.chainId, chain.address]);
        if (token.solana) places.push([RWA_SOLANA, token.solana.address]);
        for (const [chainId, address] of places) {
          for (const pool of hooks.poolFinder.poolsWith(chainId, address)) {
            if (seen.has(pool.id)) continue;
            seen.add(pool.id);
            // (put right by the readings, without pools whose hook rules them out, as in the pool finder)
            pools.push(...this.rangeReader.checkedAll([pool]).map((read) => this.withTokenNotes(read)));
          }
        }
        return pools;
      },
      poolsShown: (pools) => {
        this.warmSolana(pools);
        this.warmTransferFees(pools);
        this.wantRanges(pools);
      },
      rangeAprs: (pool) => this.rangeAprsOf(pool),
      logoOf: (mint) => this.solanaView.positions.logoOf(mint),
      unmanaged: (token) => rankPools(hooks.poolListing.others(), { group: 'all', holding: holdingOf(token), sort: 'tvl' }) as UnmanagedPool[],
      poolsLoading: () => hooks.poolFinder.state().loading,
      loadPools: () => hooks.poolFinder.refreshIfOlder(30 * 60_000),
      createPosition: (pool) => this.createFromFinder(pool),
      openPool: (pool) => void this.openPoolPage(pool),
      // at once after a tap; a list or holdings that arrive in the background wait until no finger is on the page
      changed: () => this.update(true),
    });
    const bridge = new Bridge(this.wallet, relay, () => this.solanaView.side());
    this.bridgeView = new BridgeView({
      bridge,
      history: this.history,
      log: hooks.log,
      walletTokens: () => this.balances?.tokens ?? [],
      toast: (text, error) => this.toast(text, error),
      authenticate: (title) => this.authenticate(title),
      openUrl: (url) => this.openPage(url),
      changed: () => {
        // the state of a bridge moved on in the background: drawn when no finger is on the page
        if (this.tab === 'swap' && this.swapMode === 'bridge') this.update();
      },
      reloadBalances: (chainIds) => {
        for (const chainId of chainIds) if (chainInfo(chainId)) this.walletChains.add(chainId);
        if (chainIds.includes(SOLANA_CHAIN_ID)) this.solanaView.reload();
        this.loadBalances(0);
      },
      receiverLines: (address, solana) =>
        solana
          ? this.sendView.knownLines(this.addressBook.check(address, 'solana', this.ownOnSolana()), isSolanaAddress(address))
          : this.sendView.knownLines(this.addressBook.check(address, 'evm', this.accounts.list()), isAddress(address)),
      receiverUsed: (address, solana) => this.addressBook.used(address, solana ? 'solana' : 'evm'),
      hasApiKey: () => Boolean(hooks.settings.relayApiKey),
      keyProblem: () => relay.keyProblem,
      openKeySettings: () => this.relayDialog(),
      busy: () => this.trading,
      setBusy: (busy) => {
        this.trading = busy;
      },
    });
    const proven = new Proven(hooks.platform.storage);
    this.hyperCore = new HyperCoreView({
      proven,
      request: requester,
      wallet: this.wallet,
      history: this.history,
      log: hooks.log,
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      runTrade: (title, run) => this.runTrade(title, run),
      reloadBalances: (chainIds) => {
        for (const chainId of chainIds) if (chainInfo(chainId)) this.walletChains.add(chainId);
        this.loadBalances(0);
      },
      relayToHyperEvm: () => {
        this.bridgeView.presetTarget('999', NATIVE);
        this.openSwapTab('bridge');
      },
      openSwap: () => this.openSwapTab('hypercore'),
      openBridge: () => this.openSwapTab('bridge'),
      // a reading that arrives in the background waits until no finger is on the page
      changed: () => this.update(),
    });
    this.solanaView = new SolanaView({
      proven,
      requester,
      market: market?.on(SOLANA),
      listed: (dex) => hooks.poolListing.onSolanaDex(dex),
      relay,
      post: platform.post,
      storage: platform.storage,
      taxNote: (sale) => this.taxView.saleNote(sale),
      landed: (signature, name) => this.tracked(SOLANA_CHAIN_ID, signature, name),
      send: () => void this.sendWhenRead(undefined, true),
      loadSecret: () => {
        const secret = platform.vault.load();
        return secret ? unpackKeys(secret).solana : undefined;
      },
      saveSecret: (solana) => {
        const secret = platform.vault.load();
        if (!secret) throw new WalletInputError('Erst die Wallet der App einrichten, dann Solana.');
        platform.vault.save(packKeys({ ...unpackKeys(secret), solana }));
        this.readAccounts();
      },
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction, onClose, close) => this.openDialog(title, content, action, onAction, onClose, close),
      runTrade: (title, run) => this.runTrade(title, run),
      // showing or removing a key always asks for the fingerprint or PIN if the phone has one
      authenticate: (title) => (platform.lockStatus()?.available ? platform.authenticate(title) : Promise.resolve(true)),
      setSecure: (secure) => platform.setSecure(secure),
      copyText: (text) => platform.copyText(text),
      copySecret: (text) => this.copySecret(text),
      whileOpen: (go) => this.whileOpen(go),
      receivers: {
        addressOf: (text) => this.addressBook.contacts('solana').find((contact) => contact.name.toLowerCase() === text.trim().toLowerCase())?.address ?? text.trim(),
        lines: (address, advice) => this.sendView.knownLines(this.addressBook.check(address, 'solana', this.ownOnSolana()), isSolanaAddress(address), advice),
        choices: (pick) => this.sendView.choices(this.ownOnSolana(), pick, this.solanaView.address ?? '', 'solana'),
        used: (address) => this.addressBook.used(address, 'solana'),
      },
      scan: canScan() ? (onText) => this.scan(onText) : undefined,
      route: (scanned) => this.openScanned(scanned),
      openUrl: (url) => this.openPage(url),
      openPage: (url) => this.openPage(url),
      qr: (text) => qrBox(text),
      secretField: (rows, placeholder, label) => secretField(rows, placeholder, label),
      staking: () => this.hooks.poolFinder.state().solStaking,
      poolHint: (ref, slotId) => this.solanaPoolHint(ref, slotId),
      rangeStrip: (pool) => liveRangeStrip(this.rangeReader, pool),
      rangeAprs: async (pool, usd) => {
        await this.rangeReader.readNow(pool);
        const gauge = this.rangeReader.gauge(pool);
        return gauge && bestRangeAprs(gauge, usd)?.aprs;
      },
      openSwap: (preset) => {
        // also from a dialog (the staking tokens)
        this.closeDialog(false);
        if (preset) this.solanaView.preset(preset);
        this.openSwapTab('solana');
      },
      openBridge: () => this.openSwapTab('bridge'),
      openNfts: () => this.nftView.open(this.botPurse()),
      dailyLimit: () => hooks.settings.maxRebalancesPerDay,
      guarded: (id) => this.guarded(id),
      succeeded: (before, now, name) => this.succeeded(before, now, name),
      notify: (text) => this.botMessage('Solana-Position', text),
      volatility: async (a, b) => this.volatilities()?.of(a, b),
      guard: (slotId) => {
        const guard = this.guardOf(slotId);
        return guard && { ...this.guardLine(guard) };
      },
      editGuard: (slotId) => this.botsView.editDialog('guard', this.guardOf(slotId), { slotId }),
      // the pool finder shows nothing of the Solana wallet: a reading of it must not build its many cards anew (what the
      // finder does take from there, logos and transfer fees, counts in `solanaLogos`)
      changed: () => this.update(this.tab !== 'pools'),
      record: {
        sent: ({ kind, title, detail, signature, validUntil }) => {
          this.history.sent({ at: Date.now(), chainId: SOLANA_CHAIN_ID, kind, title, detail, hash: signature, status: 'pending', validUntil });
          this.update();
        },
        done: (first, { kind, title, detail, signature }) => this.history.done(first, { at: Date.now(), chainId: SOLANA_CHAIN_ID, kind, title, detail, hash: signature, status: 'ok' }),
        failed: (signature) => this.history.setStatus(SOLANA_CHAIN_ID, signature, 'failed'),
        drop: (signature) => this.history.drop(SOLANA_CHAIN_ID, signature),
      },
      log: hooks.log,
      errorText: (error) => tradeErrorText(error),
    });
    this.pegWatch = new PegWatch({
      storage: platform.storage,
      held: () => this.dollarHoldings(),
      market: async (chainId, address) => (chainId === SOLANA_CHAIN_ID ? this.solanaView.marketOf(address) : market?.on(chainId)?.(address, 50_000)),
      rate: async (chainId, address) => (chainId === SOLANA_CHAIN_ID ? this.solanaView.dollarRate(address) : (await this.wallet.oracle(chainId))?.stableRate(address)),
      exit: (position, reason) => this.exitInto(position, reason),
      mayAct: () => this.pegMayAct(),
      setPrice: (chainId, address, usd) => {
        if (chainId !== SOLANA_CHAIN_ID) setStablePrice(chainId, address, usd);
      },
      notify: (title, text) => this.botMessage(title, text),
      log: (level, text) => hooks.log.push(level, undefined, text),
      changed: () => {
        if (this.tab === 'bots' || this.tab === 'start') this.update();
      },
    });
    this.pegUi = new PegUi({
      watch: this.pegWatch,
      mayAct: () => this.pegMayAct(),
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      toast: (text, error) => this.toast(text, error),
      exit: (position, reason) => (hooks.settings.running ? this.exitInto(position, reason) : `Schalte zuerst auf der Übersicht ${this.botSwitchName()} ein.`),
    });
    this.bots = new BotRunner({
      proven,
      settings: hooks.settings,
      contracts: hooks.contracts,
      storage: platform.storage,
      log: hooks.log,
      wallet: this.wallet,
      trader: this.trader,
      liveTrading: (chainId, address) => this.live.of(chainId, address),
      vaults: vaultTrader,
      vaultBook,
      poolDetails: this.poolDetails,
      history: this.history,
      requester,
      bridge,
      solana: this.solanaView.positions,
      solanaWallet: this.solanaView.botWallet,
      finder: () => hooks.poolFinder.state(),
      refreshFinder: (maxAgeMs) => hooks.poolFinder.refreshIfOlder(maxAgeMs),
      notify: (title, text) => this.botMessage(title, text),
      saveSettings: () => hooks.saveSettings(),
      changed: () => {
        // a bot ran in the background: drawn when no finger is on the page
        if (this.tab === 'bots' || this.tab === 'start' || this.tab === 'positionen') this.update();
      },
      // the wallet's list (and what the forms say about it) shows the balances after a bot's purchase
      walletMoved: () => this.loadBalances(0),
    });
    this.merkl = new MerklRewardsBook({
      storage: platform.storage,
      address: () => this.engine?.address,
      chains: () => knownChainIds(hooks.settings),
      requester,
      node: (chainId) => this.wallet.provider(chainId),
      distributor: hooks.contracts.merklDistributor ?? MERKL_DISTRIBUTOR,
      priceOf: (chainId, token) => this.tokenUsd(chainId, token),
      gasUsd: (chainId, units) => this.bots.gasUsd(chainId, units),
      chainBusy: (chainId) => !this.engine || this.engine.chainBusy(chainId),
      tokenMeta: async (chainId, token) => {
        const meta = await this.wallet.token(chainId, token);
        if (!meta) throw new TradeError(`${token} ist auf ${chainLabel(chainId)} kein Token.`);
        return meta;
      },
      send: (chainId, tx) => {
        if (!this.engine) throw new TradeError('Keine Wallet in der App.');
        return this.engine.sendLock(chainId).run(() => sendAndWait(this.wallet, chainId, tx, (message) => new TradeError(message)));
      },
      changed: () => {
        this.merklView.bump();
        if (this.tab === 'start' || this.tab === 'bots') this.update();
      },
    });
    this.merklView = new MerklView({
      book: this.merkl,
      harvest: (chainId) => {
        const bot = this.bots.list().find((entry) => entry.kind === 'harvest' && entry.enabled && entry.mode !== 'test' && entry.chains.includes(chainId));
        return bot?.kind === 'harvest' && hooks.settings.running && !this.bots.halted ? { minUsd: bot.minUsd } : undefined;
      },
      newHarvest: (chains) => this.botsView.editDialog('harvest', undefined, { chains }),
      targets: (chainId) => this.payoutTokens(chainId),
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      runTrade: (title, run) => this.runTrade(title, run),
      claimed: (chainId, title, hash) => this.history.add({ at: Date.now(), chainId, kind: 'claim', title, detail: 'Merkl', hash, status: 'ok' }),
      payout: (payout) => this.takePayout(payout),
      errorText: (error) => tradeErrorText(error),
      changed: () => this.update(this.tab !== 'pools'),
    });
    this.botsView = new BotsView({
      taxNote: (sale) => this.taxView.saleNote(sale),
      peg: { line: () => this.pegUi.line(), card: () => this.pegUi.card() },
      opened: (at) => {
        scrollPage();
        this.render(true);
        if (at) scrollPage(at);
      },
      broken: (what, error) => this.reportBroken(what, error),
      proven,
      runner: this.bots,
      settings: hooks.settings,
      wallet: this.wallet,
      finder: () => hooks.poolFinder.state(),
      walletTokens: () => this.balances?.tokens ?? [],
      isDollar: (chainId, address, symbol) => this.isDollar(chainId, address, symbol),
      positionChains: () => [...new Set(hooks.settings.slots.map((slot) => slot.chainId))],
      coreUsdc: () => this.hyperCore?.usdcFree(),
      merklRewards: () => this.merkl.state().chains,
      positions: () => this.guardPositions(),
      solanaPrice: (token) => this.solanaView.priceOf(token),
      solanaTokens: () => this.solanaView.botTokens(),
      solanaSearch: (term) => this.solanaView.findTokens(term),
      assets: () => this.assets(),
      toast: (text, error) => this.toast(text, error),
      openDialog: (title, content, action, onAction) => this.openDialog(title, content, action, onAction),
      closeDialog: () => this.closeDialog(true),
      runTrade: (title, run) => this.runTrade(title, run),
      confirm: (title, text, action, onConfirm) => this.confirm(title, text, action, onConfirm),
      authenticate: (title) => this.authenticate(title),
      backgroundOn: () => hooks.settings.running,
      setBackground: (on) =>
        this.act(() => {
          hooks.setRunning(on);
          if (on) this.askNotifications();
          return on ? 'Der Bot läuft jetzt im Hintergrund, die Bots mit ihm.' : undefined;
        }),
      folded: (key, summary, ...content) => this.details(key, summary, ...content),
      openUrl: (url) => this.openPage(url),
      // at once after a tap; a list or holdings that arrive in the background wait until no finger is on the page
      changed: () => this.update(true),
    });
  }

  /** Everything the tab "ETF" lists, with its live data. */
  private assets(): { tokens: readonly RwaToken[]; live: ReadonlyMap<string, RwaLive> } {
    const { found, live } = this.hooks.stockMarket.state();
    if (this.assetList?.found !== found || this.assetList.catalog !== RWA_TOKENS) this.assetList = { found, catalog: RWA_TOKENS, tokens: assetsOf(found) };
    return { tokens: this.assetList.tokens, live };
  }

  /** The savings plan's form with this fund, share or metal, on the chain where the wallet can pay for it. */
  private savingsPlan(token: RwaToken): void {
    const places = placesOf(token, this.assets().live);
    const chains = knownChainIds(this.hooks.settings);
    const solana = this.solanaView.botTokens();
    const usable = places.filter((place) => (place.chainId === SOLANA_RELAY_ID ? solana !== undefined : chains.includes(place.chainId)));
    const dollars = (chainId: string) =>
      chainId === SOLANA_RELAY_ID
        ? (solana ?? []).reduce((sum, choice) => sum + (choice.stable ? (choice.usd ?? 0) : 0), 0)
        : (this.balances?.tokens ?? []).reduce((sum, held) => sum + (held.chainId === chainId && held.address && this.isDollar(chainId, held.address, held.symbol) ? (held.usd ?? 0) : 0), 0);
    const place = planPlace(usable, dollars);
    if (!place) {
      this.toast(places.length ? `${token.symbol} handelt nur auf Solana: Dafür braucht die App eine Solana-Wallet (Übersicht → Solana).` : `${token.symbol} hat keinen Pool, in dem ein Sparplan kaufen könnte.`, true);
      return;
    }
    this.botsView.editDialog('dca', undefined, {
      buy: { chainId: place.chainId, token: place.address, symbol: symbolOn(token, place.chainId, place.address) },
      saved: () => this.showTab('bots'),
    });
  }

  /**
   * One pass of the app's bots (after each pass over the positions); seconds until a bot wants to look again. Swaps of
   * payouts that are still open (zap out) go first: a closed app finishes them at its next pass.
   */
  async runBots(): Promise<number | undefined> {
    await this.runZaps();
    void this.lookForMoney();
    // the Solana positions: jobs go on, automatic ones are kept in range (errors stay at their cards)
    await this.solanaView.runPositions().catch(() => undefined);
    const wanted = await this.bots.run();
    this.dailyReport();
    // a Solana position waits at the edge of its range (or a job goes on): the next pass comes in time for it
    const solana = this.solanaView.positions.nextLook();
    await this.pegWatch.run().catch(() => undefined);
    const next = Math.min(wanted ?? Infinity, solana ?? Infinity, this.pegWatch.nextLook() ?? Infinity);
    return Number.isFinite(next) ? next : undefined;
  }

  /** A protection of the position has reached its limit: no rebalance any more, it closes the position. */
  guarded(slotId: string): boolean {
    return this.bots.blocksRebalance(slotId);
  }

  /** A position goes on as another one (opened anew on another device or on the DEX's page): its bots follow it. */
  succeeded(before: string, now: string, name: string): void {
    this.bots.follow(before, now, name);
  }

  /** A transaction of the wallet is in its chain (or a name for one): into the ledger. */
  tracked(chainId: string, hash: string, name?: { kind?: string; title?: string }): void {
    this.moneyClock.own();
    this.ledger.track({ chainId, hash, ...name });
  }

  /** After a check of the bot: a sign of life for the watchdog, unless no chain answered. */
  beat(): void {
    const chains = this.engine?.status().chains ?? [];
    void this.heartbeat.beat(this.hooks.settings.heartbeatUrl, !chains.length || chains.some((chain) => chain.connected));
  }

  /** The daily summary, at the first pass of the bot after its hour. */
  private dailyReport(): void {
    const { settings, platform, log } = this.hooks;
    const hour = settings.reportHour ?? REPORT_HOUR;
    if (!this.engine || !settings.running || hour < 0) return;
    const now = Date.now();
    const last = platform.storage.get(REPORT_KEY);
    if (last === undefined) platform.storage.set(REPORT_KEY, firstDay(hour, now));
    if (!reportDue(hour, last, now)) return;
    platform.storage.set(REPORT_KEY, dayOf(now));
    const text = reportText(this.reportInput(now));
    if (!text) return;
    this.botMessage('Tagesbericht', text);
    log.push('info', undefined, `Tagesbericht: ${text}`);
    log.flush();
  }

  private reportInput(now: number): ReportInput {
    const status = this.engine!.status();
    const { positions } = this.solanaView;
    const sources = this.allSources(status);
    const since = now - 24 * 3_600_000;
    const done = new Map<string, number>();
    const count = (name: string, times = 1) => {
      if (times) done.set(name, (done.get(name) ?? 0) + times);
    };
    const names: Record<OperationKind, string> = { rebalance: 'Rebalance', compound: 'Compound', exit: 'Auflösen', increase: 'Erhöhen', decrease: 'Verringern', claim: 'Abholen' };
    const problems: string[] = [];
    let [inRange, outOfRange] = [0, 0];
    for (const slot of status.slots) {
      for (const entry of slot.history) if (entry.at > since) count(names[entry.kind] ?? entry.kind);
      const view = slot.bot?.position;
      if (view) view.inRange ? inRange++ : outOfRange++;
      const label = `${pairName(slot)} (${slot.chainName})`;
      const doubt = slot.settings.mode === 'automatisch' ? (slot.bot?.priceDoubt ?? slot.bot?.swapDoubt) : undefined;
      const reason = slot.bot?.rebalance?.retryReason ?? slot.bot?.paused ?? slot.lastError ?? (doubt && `wartet mit dem Rebalance. ${doubt}`);
      if (reason) problems.push(`${label}: ${reason}`);
    }
    for (const slot of positions.list) {
      count('Rebalance', (slot.rebalances ?? []).filter((at) => at > since).length);
      const view = positions.view(slot.id);
      if (view?.position) view.inRange ? inRange++ : outOfRange++;
      if (slot.lastError) problems.push(`${positions.label(slot)}: ${slot.lastError}`);
    }
    const earned = sources.list.map(({ stats }) => earnedWithin(stats, 24 * 3_600_000, now)).filter((part) => part !== undefined);
    return {
      pnl: resultTotal(sources, now)?.pnl ?? [],
      ...(earned.length ? { earned: earned.reduce((sum, part) => sum + part, 0) } : {}),
      value: sources.value,
      inRange,
      outOfRange,
      done,
      problems: problems.slice(0, 5),
    };
  }

  /** The records of all positions, with those on Solana (another part of the app reads them). */
  private allSources(status: EngineStatus): ResultSources {
    const [evm, solana] = [this.engine!.resultSources(status.slots), this.solanaView.positions.results()];
    return {
      list: [...evm.list, ...solana.list],
      value: evm.value + solana.value,
      positions: evm.positions + solana.positions,
      ended: evm.ended + solana.ended,
      skipped: evm.skipped + solana.skipped,
      older: evm.older + solana.older,
    };
  }

  /** What an exit, decrease or claim paid out, swapped into the token the user chose (zap out), right away. */
  takePayout(payout: PositionPayout): void {
    try {
      if (!this.zaps.add(payout)) return;
    } catch (error) {
      this.hooks.log.push('warnung', undefined, `Tausch nach ${payout.position} nicht vorgemerkt: ${errorText(error)}`);
      return;
    }
    void this.runZaps();
  }

  private async runZaps(): Promise<void> {
    if (!this.zaps.list().length) return;
    try {
      await this.zaps.run();
    } catch (error) {
      this.hooks.log.push('warnung', undefined, `Tausch der Auszahlung: ${errorText(error)}`);
    } finally {
      this.hooks.log.flush();
      this.loadBalances(0);
      this.update();
    }
  }

  /** A message of a bot: on the phone and, if set up, on Telegram. */
  private botMessage(title: string, text: string): void {
    const { platform, settings, log } = this.hooks;
    platform.notify(title, text);
    if (settings.telegramToken && settings.telegramChatId) {
      void sendTelegram(settings.telegramToken, settings.telegramChatId, `${title}: ${text}`, (warning) => log.push('warnung', undefined, warning), platform.post).finally(() =>
        log.flush(),
      );
    }
  }

  // ---------------------------------------------------------------- setup

  showSetup(): void {
    this.stopTimers();
    this.tab = 'start';
    this.main.classList.remove('with-tabs');
    this.closeDialog(false);
    this.engine = undefined;
    this.hooks.platform.setSecure(true);
    clear(this.main);
    const keyInput = secretField(3, 'Privater Schlüssel (64 Zeichen, mit oder ohne 0x)', 'Privater Schlüssel');
    const seedInput = secretField(4, '12 oder 24 Wörter, durch Leerzeichen getrennt', 'Seed-Phrase');
    const accounts = h('div', { class: 'accounts' });
    const message = h('p', { class: 'error', role: 'alert' });
    let chosen: { address: string; privateKey: string } | undefined;
    let chosenIndex: number | undefined;
    let mode: 'key' | 'seed' = 'key';

    const keyPane = h('div', {}, keyInput);
    const seedPane = h('div', { class: 'hidden' }, seedInput, accounts);
    const tabKey = h('button', { class: 'tab active', type: 'button' }, 'Privater Schlüssel');
    const tabSeed = h('button', { class: 'tab', type: 'button' }, 'Seed-Phrase');
    const selectTab = (next: 'key' | 'seed') => {
      mode = next;
      chosen = undefined;
      message.textContent = '';
      tabKey.classList.toggle('active', next === 'key');
      tabSeed.classList.toggle('active', next === 'seed');
      keyPane.classList.toggle('hidden', next !== 'key');
      seedPane.classList.toggle('hidden', next !== 'seed');
    };
    tabKey.addEventListener('click', () => selectTab('key'));
    tabSeed.addEventListener('click', () => selectTab('seed'));

    let shown = 0;
    let mnemonic: ReturnType<typeof parseSeedPhrase> | undefined;
    const moreButton = h('button', { type: 'button', class: 'link hidden' }, 'Weitere Konten');
    const showAccounts = (more: boolean) => {
      message.textContent = '';
      let phrase: ReturnType<typeof parseSeedPhrase>;
      try {
        phrase = mnemonic ?? parseSeedPhrase(seedInput.value);
      } catch (error) {
        message.textContent = errorText(error);
        return;
      }
      mnemonic = phrase;
      if (!more) {
        clear(accounts);
        shown = 0;
        chosen = undefined;
      }
      for (const account of previewAccounts(phrase, 5, shown)) {
        const radio = h('input', { type: 'radio', name: 'konto', value: String(account.index) });
        radio.addEventListener('change', () => {
          chosen = accountFromSeed(phrase, account.index);
          chosenIndex = account.index;
        });
        accounts.appendChild(
          h('label', { class: 'account' }, radio, h('span', {}, `Konto ${account.index + 1}`), h('code', {}, shortAddress(account.address))),
        );
      }
      shown += 5;
      moreButton.classList.remove('hidden');
    };
    moreButton.addEventListener('click', () => showAccounts(true));
    seedInput.addEventListener('input', () => {
      mnemonic = undefined;
      chosen = undefined;
      clear(accounts);
      moreButton.classList.add('hidden');
    });
    append(seedPane, [
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'secondary', onclick: () => showAccounts(false) }, 'Konten anzeigen'),
        moreButton,
      ),
    ]);

    const save = h('button', { type: 'button', class: 'primary wide' }, 'Speichern und weiter');
    save.addEventListener('click', () => {
      message.textContent = '';
      try {
        const account = mode === 'key' ? accountFromPrivateKey(keyInput.value) : chosen;
        if (!account) throw new WalletInputError('Lass dir die Konten anzeigen und wähle eins aus.');
        // from a seed phrase the app keeps the Solana account with the same number too (derived like Phantom)
        const solana = mode === 'seed' && mnemonic && chosenIndex !== undefined ? exportPrivateKey(solanaFromMnemonic(mnemonic, chosenIndex)) : undefined;
        this.hooks.platform.vault.save(packKeys({ evm: account.privateKey, solana }));
        keyInput.value = '';
        seedInput.value = '';
        mnemonic = undefined;
        chosen = undefined;
        this.showDashboard(this.hooks.startEngine(account.privateKey));
        this.toast(`Wallet ${shortAddress(account.address)} gespeichert.`);
      } catch (error) {
        message.textContent = errorText(error);
      }
    });

    append(this.main, [
      h('header', { class: 'top' }, brand('Conan Money einrichten')),
      h(
        'section',
        { class: 'card note' },
        h('p', {}, `Deine Schlüssel bleiben verschlüsselt auf diesem ${this.isWeb() ? 'Gerät (mit dem Passwort des Tresors)' : 'Handy (Android-Keystore)'}. Kein Konto, keine Anmeldung, niemand sonst kommt daran.`),
        h(
          'details',
          { class: 'setup-more' },
          h('summary', {}, 'Was du vorher wissen solltest'),
          h('p', { class: 'small muted' }, 'Nimm für den Bot am besten ein eigenes Konto: mit den Positionen, die er verwalten soll, und etwas ETH (auf Arc USDC) für Gas auf jeder Chain, auf der du Positionen hast. Weitere Konten kannst du später anlegen, die fasst er nie an.'),
          h('p', { class: 'small muted' }, 'Gibst du eine vorhandene Seed-Phrase ein, speichert die App nur die Schlüssel des gewählten Kontos (dazu das Solana-Konto mit derselben Nummer wie in Phantom), nicht die Wörter. Nur bei einer neuen Wallet behält sie die Wörter, damit du sie noch einmal ansehen kannst. Anzeigen lässt sich beides nur mit Fingerabdruck, PIN oder Passwort.'),
          h('p', { class: 'small muted' }, 'Von sich aus sendet die App nur, was du einem Bot oder einer Position erlaubt hast. Alles andere, auch jede Anfrage einer Seite im Browser, bestätigst du selbst.'),
        ),
      ),
      h(
        'section',
        { class: 'card setup-new' },
        h('h2', {}, 'Neue Wallet'),
        h('p', { class: 'small muted' }, 'Die App würfelt zwölf Wörter aus, du schreibst sie auf. Daraus entstehen deine Konten auf allen EVM-Chains und auf Solana.'),
        h('button', { type: 'button', class: 'primary wide create-wallet', onclick: () => this.createWallet() }, 'Neue Wallet anlegen'),
      ),
      h('section', { class: 'card' }, h('h2', {}, 'Vorhandene Wallet'), h('div', { class: 'tabs' }, tabKey, tabSeed), keyPane, seedPane, message, save),
    ]);
  }

  /** A wallet of new words: kept only after the user showed that they are written down. */
  private createWallet(): void {
    this.accountsView.newWallet((words) => {
      try {
        const phrase = parseSeedPhrase(words);
        const account = accountFromSeed(phrase, 0);
        this.hooks.platform.vault.save(packKeys({ evm: account.privateKey, solana: exportPrivateKey(solanaFromMnemonic(phrase, 0)), phrase: words, phraseIndex: 0 }));
        this.showDashboard(this.hooks.startEngine(account.privateKey));
        this.toast(`Deine neue Wallet ${shortAddress(account.address)} ist bereit.`);
      } catch (error) {
        this.toast(errorText(error), true);
      }
    });
  }

  // ---------------------------------------------------------------- overview

  showDashboard(engine: Engine): void {
    this.engine = engine;
    this.readAccounts();
    // a vault just filled (setup with a seed phrase) or readable again holds the Solana key too
    this.solanaView.loadKeyIfMissing();
    this.hooks.platform.setSecure(false);
    this.render(true);
    this.startTimers();
    void this.refreshAprAll();
    this.refreshLive(0);
    this.walletConnect?.wake();
    setTimeout(() => this.openedLink(), 0);
    this.settleAll();
  }

  /**
   * The same wallet may be in the app on another device, or be used on the page of a DEX: at every start, when the app
   * comes back to the front and every minute while it is open, what it shows is compared with the chains
   * (`Engine.compare`). Positions of the wallet it does not have come in in "Nur beobachten" (on a second device the bot
   * must not rebalance the same position as on the first), closed ones leave. Positions removed here by hand stay out.
   * `byHand`: searches every DEX on every chain, whatever changed, and says what came of it.
   */
  private async compareWithWallet(byHand = false): Promise<void> {
    const engine = this.engine;
    if (!engine || (byHand ? this.searchingAll : this.comparing)) return;
    this.comparedFrom = Date.now();
    if (byHand) {
      this.searchingAll = true;
      this.drawWhenDone();
      this.toast('Suche Positionen der Wallet auf allen DEXen und Chains …');
    } else {
      this.comparing = true;
      this.hooks.platform.storage.remove(`${OLD_SEARCH_KEY}:${engine.status().address.toLowerCase()}`);
    }
    try {
      const { added, gone, problems, failed, partial } = await engine.compare({ all: byHand });
      if (this.engine !== engine) return;
      const log = this.hooks.log;
      if (added.length) {
        void this.refreshAprAll();
        this.found = undefined;
        log.push(
          'meldung',
          undefined,
          `${added.length === 1 ? 'Position der Wallet gefunden und hinzugefügt' : `${added.length} Positionen der Wallet gefunden und hinzugefügt`}: ${added.map((entry) => `${entry.pair} (${dexInfo(entry.dex).name}, ${entry.chainName})`).join(', ')}. Der Bot beobachtet sie nur; „Automatisch“ bitte nur auf einem Gerät einschalten.`,
        );
      }
      const count = (list: readonly unknown[], one: string, many: string) => `${list.length} ${list.length === 1 ? one : many}`;
      if (added.length && gone.length) {
        this.toast(`Mit der Wallet abgeglichen: ${count(added, 'neue Position', 'neue Positionen')} (Modus „Nur beobachten“), ${count(gone, 'geschlossene', 'geschlossene')} herausgenommen. Automatisch rebalancen nur auf einem Gerät.`);
      } else if (added.length) {
        this.toast(`${count(added, 'Position', 'Positionen')} gefunden und hinzugefügt (Modus „Nur beobachten“). Automatisch rebalancen nur auf einem Gerät.`);
      } else if (gone.length) {
        this.toast(`Mit der Wallet abgeglichen: ${gone.join(', ')} gibt es nicht mehr.`);
      } else if (byHand) {
        this.toast(failed.length ? `Keine Position gefunden. Nicht erreichbar: ${failed.join(', ')}.` : 'Keine weitere Position der Wallet gefunden.', failed.length > 0);
      }
      if (problems.length) log.push('warnung', undefined, `Nicht hinzugefügt: ${problems.join('; ')}.`);
      // (every minute the same chains: said once)
      const silent = failed.join(', ');
      if (silent && silent !== this.silentTold) log.push('info', undefined, `Abgleich mit der Wallet: ${silent} nicht erreichbar. Was die App dort zeigt, kann alt sein; sie versucht es von selbst wieder.`);
      this.silentTold = silent;
      log.flush();
      if (partial.length && byHand) this.toast(`Uniswap V4 auf ${partial.join(', ')}: noch nicht alle Positionen gefunden, die Suche macht dort von selbst weiter.`, true);
    } catch (error) {
      if (byHand) this.toast(errorText(error), true);
    } finally {
      if (byHand) this.searchingAll = false;
      else this.comparing = false;
      if (byHand) this.drawWhenDone();
      else this.update();
    }
  }

  /** The app has a transaction of its wallet out on this chain: what that opens or closes it enters itself. */
  sendingOn(chainId: string): boolean {
    return this.history.list().some((tx) => tx.status === 'pending' && tx.chainId === chainId && Date.now() - tx.at < SENDING_MS) || this.bots.sendingOn(chainId);
  }

  /** Whether what the app shows of the positions is what the chains say, and since when: a line under them. */
  private compareLine(status: EngineStatus): HTMLElement {
    const { at, open, searching } = status.compared;
    const solana = this.solanaView.compared;
    const silent = [...open, ...(solana?.open ? ['Solana'] : [])];
    const search = [...searching, ...(solana?.searching ? ['Solana'] : [])];
    const times = [at, solana?.at].filter((each) => each !== undefined);
    const names = (chains: readonly string[]) => (chains.length > 3 ? `${chains.length} Chains` : chains.join(' und '));
    const since = times.length ? `Mit der Wallet abgeglichen: ${time(Math.min(...times))} Uhr` : '';
    if (silent.length) {
      const text = `${since || 'Noch nicht mit der Wallet abgeglichen'}. ${names(silent)} ${silent.length > 1 ? 'antworten' : 'antwortet'} gerade nicht: Was dort steht, kann alt sein.`;
      return h('p', { class: 'small compare-line warning' }, text);
    }
    return h('p', { class: 'small compare-line muted' }, search.length ? `${since ? `${since}. ` : ''}Suche neue Positionen auf ${names(search)} …` : since || 'Gleiche mit der Wallet ab …');
  }

  /** Button "Positionen suchen" where no position is shown yet. */
  private searchAllButton(): HTMLElement {
    return h(
      'button',
      { type: 'button', class: 'link search-all-positions', disabled: this.searchingAll, onclick: () => void this.compareWithWallet(true) },
      this.searchText(),
    );
  }

  private searchText(): string {
    return this.searchingAll ? 'Suche Positionen der Wallet …' : 'Positionen der Wallet suchen (alle DEXe, auch gestakte)';
  }

  /** Shows the current state (after each check, every few seconds and when the app comes to the front). */
  update(force = false): void {
    if (!this.engine || this.hidden() || this.dialog) return;
    // not under a finger and not while the page still scrolls: a new drawing would end the swipe and lose the tap
    if (this.memory.busy()) {
      this.updateLater(force);
      return;
    }
    if (this.breather.exhausted) {
      this.updateLater(force, CIRCLE_MS);
      return;
    }
    this.render(force);
  }

  private readonly updateNow = (): void => this.update();

  /** Something came in from the background: drawn with whatever else comes, with a pause after each drawing. */
  updateInTurn(): void {
    this.pace.ask(this.updateNow);
  }

  /** Something that took its time is done (a search, a swap, a reading): drawn at once, but never under a finger. */
  private drawWhenDone(): void {
    if (this.memory.busy()) this.updateLater(true);
    else this.render(true);
  }

  /** Draws when the touch or the scroll is over (one timer for all the drawings that came meanwhile). */
  private updateLater(force: boolean, ms = SETTLE_MS): void {
    this.laterForce = this.laterForce || force;
    if (this.laterTimer !== undefined) return;
    this.laterTimer = setTimeout(() => {
      this.laterTimer = undefined;
      const again = this.laterForce;
      this.laterForce = false;
      this.update(again);
    }, ms);
  }

  /** The app came to the front again (Android onResume, also after a permission dialog): show and read now. */
  resumed(): void {
    this.paused = false;
    this.onVisible();
  }

  /** WalletConnect: main.ts gives the wallets of the app's browser, made for any page with the app's dialog. */
  attachWalletConnect(make: Pick<WalletConnectViewHooks, 'evm' | 'solana'>): void {
    const { platform, settings } = this.hooks;
    this.walletConnect = new WalletConnectView({
      storage: platform.storage,
      projectId: () => settings.walletConnectProjectId || APP_PROJECT_ID,
      ownProjectId: () => settings.walletConnectProjectId,
      setProjectId: (id) => this.hooks.updateAppSettings({ walletConnectProjectId: id }),
      evmAddress: () => this.engine?.address,
      solanaAddress: () => this.solanaView.address,
      evmChainIds: () => knownChainIds(settings),
      evm: make.evm,
      solana: make.solana,
      openDialog: (title, content, action, onAction, onClose) => this.openDialog(title, content, action, onAction, onClose),
      closeDialog: () => this.closeDialog(true),
      authenticate: (title) => this.authenticate(title),
      toast: (text, error) => this.toast(text, error),
      changed: () => this.update(true),
      log: (text, warning) => {
        this.hooks.log.push(warning ? 'warnung' : 'info', undefined, text);
        this.hooks.log.flush();
      },
      openUrl: (url) => this.openPage(url),
      isWeb: () => this.isWeb(),
      relayUrl: (window as { __wcRelay?: string }).__wcRelay,
    });
    if (this.engine && !this.hidden()) this.walletConnect.wake();
  }

  /** The app went to the background. */
  pausedByHost(): void {
    this.paused = true;
    this.memory.reset();
    this.walletConnect?.sleep();
  }

  hidden(): boolean {
    return this.paused || document.visibilityState === 'hidden' || this.hooks.platform.backgroundStatus()?.appVisible === false;
  }

  /**
   * Reads the positions again if the last reading is older than `maxAgeMs`: every few seconds while the app is on
   * the screen, at once when it comes to the front. Not while the browser covers the app (aero.xyz reads over the same
   * connection), it reads again when the browser is closed.
   */
  private refreshLive(maxAgeMs = LIVE_MS - 2000): void {
    const engine = this.engine;
    if (!engine || this.hidden() || this.browserOpen) return;
    // (after a start, a return or a pull at once)
    if (Date.now() - this.comparedFrom >= (maxAgeMs < LIVE_MS - 2000 ? maxAgeMs : COMPARE_MS)) {
      void this.compareWithWallet();
      this.solanaView.comparePositions();
    }
    // (on every page of the app; it holds itself back to every few minutes)
    void this.lookForMoney();
    this.settleAll();
    this.keepFresh();
    // the bot's rounds do it in the background; without them while the app is open
    if (!this.hooks.settings.running) void this.pegWatch.run().catch(() => undefined);
    const last = engine.lastRead;
    if (last !== undefined && Date.now() - last < maxAgeMs) return;
    this.hooks.checkNow();
  }

  /** Euros at the rate of now where the user wants them; the last one known while nobody answers, else dollars. */
  private readEuro(): void {
    if (!this.hooks.settings.euro || Date.now() - this.euroAskedAt < EURO_ASK_MS) return;
    this.euroAskedAt = Date.now();
    void this.euro.now().then((rate) => {
      if (!this.hooks.settings.euro || rate === euroShown()) return;
      showEuros(rate);
      this.update();
    });
  }

  /** Optionen → "Beträge in": dollars or euros. */
  private currencyRow(): HTMLElement {
    const euros = this.hooks.settings.euro === true;
    const rate = euroShown();
    const last = this.euro.last;
    const choose = (euro: boolean) =>
      this.act(() => {
        this.hooks.updateAppSettings({ euro });
        this.euroAskedAt = 0;
        showEuros(euro ? this.euro.last?.usd : undefined);
        this.readEuro();
        return euro ? 'Beträge stehen jetzt in Euro.' : 'Beträge stehen jetzt in Dollar.';
      });
    return h(
      'div',
      { class: 'currency-row' },
      h(
        'div',
        { class: 'row space' },
        h('span', { class: 'big' }, 'Beträge in'),
        h(
          'div',
          { class: 'segmented compact', role: 'group', 'aria-label': 'Beträge in' },
          ...([[false, 'Dollar'], [true, 'Euro']] as const).map(([euro, label]) =>
            h('button', { type: 'button', class: euros === euro ? 'active' : '', 'aria-pressed': String(euros === euro), onclick: () => choose(euro) }, label),
          ),
        ),
      ),
      euros
        ? h(
            'p',
            { class: 'small muted' },
            rate === undefined || !last
              ? 'Der Euro-Kurs ist gerade nicht lesbar: Bis er da ist, stehen die Beträge in Dollar.'
              : `1 € = ${num(rate, 4)} $ (${dateTime(last.at)}, Kurs des Euro-Tokens EURC). Auch frühere Beträge rechnet die App mit diesem Kurs um. In Dollar bleiben die Bots mit ihren Grenzen und die Filter; die Steuer-Übersicht nimmt den Kurs vom Tag des Vorgangs.`,
          )
        : null,
    );
  }

  /**
   * What a page asks for while it is drawn is asked for in between too: a page on which nothing changes is not drawn
   * again, and an answer that failed once would stay away for good (each reading holds back until it is due).
   */
  private keepFresh(): void {
    this.readEuro();
    if (this.tab === 'start' || this.tab === 'swap') this.loadBalances();
    if (this.tab === 'start' || this.tab === 'positionen' || this.tab === 'swap') this.solanaView.keepFresh();
    if (this.tab === 'start' || (this.tab === 'swap' && this.swapMode === 'hypercore')) this.hyperCore.refresh();
    if (this.tab === 'start' || (this.tab === 'pools' && this.finderMode === 'vaults')) this.vaultView.holdings();
    if (this.tab === 'pools' && this.finderMode !== 'vaults') this.askSolana([...this.solanaShown].filter((mint) => !this.solanaView.positions.logoOf(mint)));
    if (this.tab === 'pools' && this.finderMode !== 'vaults') this.rangeReader.retry();
    if (this.tab === 'pools') this.hooks.poolListing.keepFresh();
    if (this.tab === 'pools' && this.finderMode === 'etfs') {
      void this.hooks.stockMarket.refresh();
      void this.hooks.hlFunds.refresh();
      for (const { chains } of this.fundsLookedUp.values()) void this.hooks.poolLookup.ofTokens(chains);
    }
    if (this.tab === 'swap' && this.swapMode === 'bridge') this.bridgeView.keepFresh();
  }

  /**
   * While the user types in the search of the tab "Pools" the page stays as it is (the field would lose its focus), but
   * what is read meanwhile joins the list below it, and the card says where the reading stands.
   */
  private refreshResults(): void {
    if (this.tab !== 'pools' || !document.activeElement?.classList.contains('pool-search')) return;
    const seen = JSON.stringify(this.poolSignature());
    if (seen === this.resultsSeen) return;
    this.resultsSeen = seen;
    if (this.finderMode === 'pools') {
      const state = this.hooks.poolFinder.state();
      this.main.querySelector('.pool-results')?.replaceWith(this.poolResults(state.pools));
      showReading(this.main, state, finderLines(state));
    } else if (this.finderMode === 'vaults') {
      this.vaultView.refreshResults();
      this.vaultView.refreshReading();
    } else {
      this.etfView.refreshResults();
      this.etfView.refreshReading();
    }
  }

  /** The view drawn last (a tab and its switch). */
  private drawnView?: string;

  private render(force = false): void {
    const engine = this.engine;
    if (!engine) return;
    if (isEditing(document.activeElement, this.main)) {
      this.breather.drawn();
      this.refreshResults();
      return;
    }
    const status = shownStatus(engine.status(), this.hooks.contracts.wrappedGas !== undefined);
    const background = this.hooks.platform.backgroundStatus();
    const update = this.hooks.platform.updateStatus();
    const signature = JSON.stringify(this.pageSignature(status, background, update), asShown);
    if (!force && signature === this.signature) return;
    this.breather.drawn();
    const from = performance.now();
    this.signature = signature;
    const scroll = pageScroller().scrollTop;
    const view = `${this.tab}:${this.tab === 'pools' ? this.finderMode : this.tab === 'swap' ? this.swapMode : this.tab === 'bots' ? this.botsView.view : ''}`;
    // (half a page would forget what is open further down)
    if (!stages.pending) this.memory.save();
    clear(this.main);
    this.main.classList.add('with-tabs');
    this.main.removeAttribute('aria-busy');
    // a view just opened, seen from its top: what is below the screen follows after the first picture
    stages.begin(view !== this.drawnView && scroll === 0 && !this.scrollTarget);
    this.drawnView = view;
    this.fundsLookedUp.clear();
    let content: Child[];
    try {
      content = this.pageContent(status, update);
    } catch (error) {
      content = this.brokenPage(error);
    }
    append(this.main, [...content, this.tabBar(status, update)]);
    this.drawBrowserBar();
    // rows swiped sideways and opened sections stay as the user left them (each view of the page keeps its own)
    this.memory.restore(view);
    if (stages.pending) this.main.setAttribute('aria-busy', 'true');
    stages.finish(
      () => {
        this.main.removeAttribute('aria-busy');
        this.memory.restore(view);
      },
      (error) => this.reportBroken(labelOf(this.tab), error),
    );
    const target = this.scrollTarget ? document.getElementById(this.scrollTarget) : null;
    this.scrollTarget = undefined;
    if (target) target.scrollIntoView();
    // (at the top it is there already: asking for it would only have the whole page measured)
    else if (scroll) scrollPage(scroll);
    this.pace.drew(from);
  }

  /** The chosen tab. */
  private pageContent(status: EngineStatus, update: UpdateStatus | undefined): Child[] {
    let content: Child[];
    switch (this.tab) {
      case 'positionen': {
        // all positions of all DEXes
        const any = status.slots.length > 0 || this.solanaView.positions.list.length > 0;
        content = [
          pageHeader('Positionen', h('button', { type: 'button', class: 'primary head-button new-position', onclick: () => this.newPositionMenu() }, icon('plus'), 'Anlegen')),
          this.compareLine(status),
          any ? this.totalCard(status) : null,
          ...status.slots.map((slot, index) => {
            const card = () => this.safely(`Position ${slot.label}`, () => this.slotCard(slot));
            return index ? later(card) : card();
          }),
          any ? null : this.noPositionsCard(),
          status.slots.length ? later(() => this.solanaView.positionsSection()) : this.solanaView.positionsSection(),
          this.closeAllRow(status),
        ];
        break;
      }
      case 'dexe': {
        const shown = this.otherDex;
        const head = [pageHeader('Finden'), this.finderModes()];
        if (isSolanaDex(shown)) {
          content = [...head, this.dexPicker(status.slots), this.solanaDexCard(shown), this.isWeb() ? this.walletConnect?.card() : null, h('div', { id: 'position-hinzufuegen' }, this.solanaView.addSection())];
          break;
        }
        const mine = this.positionsAt(shown, status.slots);
        content = [
          ...head,
          this.dexPicker(status.slots),
          this.dexCard(shown, mine),
          later(() => this.farmsCard(shown)),
          this.isWeb() ? this.walletConnect?.card() : null,
          later(() => this.addCard(shown)),
        ];
        break;
      }
      case 'pools':
        content = [
          pageHeader('Finden', this.finderMode === 'pools' ? this.favoritesButton() : undefined),
          this.finderModes(),
          ...(this.finderMode === 'vaults'
            ? [this.vaultView.myVaultsCard(), this.vaultView.finderCard(), this.llamaCard()]
            : this.finderMode === 'etfs'
              ? [this.etfView.finderCard(), this.etfView.hlCard()]
              : [this.poolFinderCard(), this.llamaCard()]),
        ];
        break;
      case 'swap':
        content = [
          pageHeader(
            this.swapMode === 'bridge'
              ? 'Bridge'
              : this.swapMode === 'solana'
                ? 'Tauschen auf Solana'
                : this.swapMode === 'hypercore'
                  ? 'Tauschen auf HyperCore'
                  : 'Tauschen',
          ),
          this.swapModes(),
          this.swapMode !== 'swap' && this.accountsView.acting() ? this.botAccountNote() : null,
          ...(this.swapMode === 'bridge'
            ? [this.hyperCore.bridgeCard(), this.hyperCore.perpsCard(), this.hyperCore.hlpCard(), ...this.bridgeView.page()]
            : this.swapMode === 'solana'
              ? [this.solanaView.swapCard()]
              : this.swapMode === 'hypercore'
                ? [this.hyperCore.swapCard(), this.recentSwapsCard()]
                : [this.swapTabCard(), this.recentSwapsCard()]),
        ];
        break;
      case 'bots':
        content = [...this.pegUi.alarms(), ...this.botsView.page()];
        break;
      case 'verlauf':
        content = [this.subHeader('Verlauf'), this.transactionsCard(), later(() => this.historyCard(status)), later(() => this.endedCard(status)), later(() => this.taxView.card()), later(() => this.tools.tableCard()), later(() => this.logCard(status))];
        break;
      case 'einstellungen':
        content = [
          this.subHeader('Optionen'),
          this.securityCard(),
          this.walletConnect?.card(),
          this.backgroundCard(status, false),
          ...this.settingsCards(status, update),
        ];
        break;
      default: {
        const side = this.accountsView.acting();
        content = [
          this.header(status),
          ...this.pegUi.alarms(),
          side ? this.accountsView.card(side) : this.walletCard(status),
          this.sendView.offer(),
          update ? this.updateCard(update, status) : null,
          this.notificationCard(),
          this.operationNotice(status),
          this.botProposalsNotice(),
          this.botShortNotice(),
          side ? null : this.zapNotice(),
          this.backgroundNotice(status),
          ...(side
            ? [side.history.list().length ? h('section', { class: 'card recent-card' }, h('h2', {}, 'Zuletzt'), this.walletHistoryList(side.history)) : null]
            : [
                this.positionsSummary(status),
                later(() => this.tokensCard()),
                later(() => this.vaultsCard()),
                later(() => this.merklView.card()),
                later(() => this.solanaView.card()),
                later(() => this.recentCard(status)),
              ]),
        ];
      }
    }
    return content;
  }

  /** One entry that cannot be shown must not take the page with it. */
  private safely(what: string, build: () => HTMLElement): HTMLElement {
    try {
      return build();
    } catch (error) {
      this.reportBroken(what, error);
      return h('section', { class: 'card broken' }, h('h2', {}, what), h('p', { class: 'error small' }, 'Lässt sich gerade nicht anzeigen. Der Rest der App läuft weiter, der Grund steht im Protokoll (Verlauf, die Uhr oben auf der Übersicht).'));
    }
  }

  /** A tab that cannot be shown: the other tabs stay within reach. */
  private brokenPage(error: unknown): Child[] {
    const label = labelOf(this.tab);
    this.reportBroken(label, error);
    return [
      pageHeader(label),
      h(
        'section',
        { class: 'card broken' },
        h('h2', {}, 'Diese Seite lässt sich gerade nicht anzeigen'),
        h('p', {}, 'Dein Geld und deine Schlüssel sind davon nicht betroffen. Die anderen Reiter gehen weiter.'),
        h('p', { class: 'small muted' }, 'Der Grund steht im Protokoll (Verlauf, die Uhr oben auf der Übersicht).'),
        h('button', { type: 'button', class: 'primary', onclick: () => this.hooks.platform.restart() }, 'App neu laden'),
      ),
    ];
  }

  private reportBroken(what: string, error: unknown): void {
    const text = `${what} lässt sich nicht anzeigen. Es ist nichts verloren, nur die Anzeige scheitert. Technischer Grund: ${errorText(error)}`;
    if (this.brokenTold === text) return;
    this.brokenTold = text;
    this.hooks.log.push('warnung', undefined, text);
    this.hooks.log.flush();
  }

  /** Pulling the page down reads again, and the phone lets choices be felt. */
  private listenForTouches(): void {
    const mark = h('div', { class: 'pull-mark', 'aria-hidden': 'true' }, icon('refresh'));
    this.root.appendChild(mark);
    pullToRefresh(this.main, {
      mark,
      atTop: () => pageScroller().scrollTop <= 0,
      allowed: () => !this.dialog && !this.scanner.isOpen && (this.tab === 'start' || this.tab === 'positionen'),
      ready: () => this.hooks.platform.haptic?.('tick'),
      refresh: () => {
        this.refreshLive(0);
        this.purse().reload();
        this.solanaView.reload();
      },
    });
    document.addEventListener(
      'click',
      (event) => {
        if ((event.target as Element).closest?.('nav.tabbar button, .segmented button, .chip, label.switch, .account-choose')) this.hooks.platform.haptic?.('tick');
      },
      { capture: true, passive: true },
    );
  }

  /** A button at the bottom: its tab, and tapped again there the way back to its first page and to the top. */
  private openTab(tab: Tab): void {
    const here = (PAGES[this.tab]?.of ?? this.tab) === tab;
    if (!here) {
      this.showTab(tab === 'pools' ? this.finderPage : tab);
      return;
    }
    const inside = tab === 'bots' ? this.botsView.leave() : PAGES[this.tab] !== undefined && tab !== 'pools';
    if (inside) this.showTab(tab);
    scrollPage();
  }

  /** Switches to a tab (from its button, the overview or after a new position). */
  private showTab(tab: Tab, scrollTo?: string): void {
    const changed = tab !== this.tab;
    // the pages behind the clock and the gear lead back to where they were opened
    if (changed && PAGES[tab]?.of === 'start' && PAGES[this.tab]?.of !== 'start') this.returnTo = this.tab;
    this.tab = tab;
    if (tab === 'pools' || tab === 'dexe') this.finderPage = tab;
    this.scrollTarget = scrollTo;
    if (changed && !scrollTo) scrollPage();
    this.render(true);
    if (changed) {
      // the new page comes in (style.css; not with "reduced motion")
      clearTimeout(this.entering);
      this.main.classList.remove('entering');
      void this.main.offsetWidth;
      this.main.classList.add('entering');
      this.entering = setTimeout(() => this.main.classList.remove('entering'), 260);
    }
  }

  /** The web app (iPhone, iPad, src/app/web-platform.ts) rather than the Android app. */
  private isWeb(): boolean {
    return this.hooks.platform.backgroundStatus()?.web === true;
  }

  /** A dot at a tab where something needs a look: a position with a problem, an update or a missing permission. */
  private attention(status: EngineStatus, update: UpdateStatus | undefined): Record<Tab, boolean> {
    const background = this.hooks.platform.backgroundStatus();
    return {
      start: Boolean(update?.available), // the update card is at the top there
      positionen: status.slots.some((slot) => slot.error || slot.ending || slot.bot?.paused),
      dexe: false,
      pools: false,
      swap: false,
      bots: this.botsView.attention(),
      verlauf: false,
      einstellungen: Boolean(
        background &&
          (background.web
            ? background.notificationsPossible && !background.notifications
            : !background.notifications || !background.batteryOptimizationOff || !background.exactAlarms),
      ),
    };
  }

  private tabBar(status: EngineStatus, update: UpdateStatus | undefined): HTMLElement {
    const attention = this.attention(status, update);
    const current = PAGES[this.tab]?.of ?? this.tab;
    return h(
      'nav',
      { class: 'tabbar', role: 'tablist', 'aria-label': 'Bereiche' },
      ...TABS.map((tab) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: `tab-${tab.id}${tab.id === current ? ' active' : ''}`,
            'aria-selected': String(tab.id === current),
            'aria-label': tab.label,
            onclick: () => this.openTab(tab.id),
          },
          h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, icon(tab.icon)),
          h('span', { class: 'tab-label', 'aria-hidden': 'true' }, tab.label),
          attention[tab.id] ? h('span', { class: 'tab-dot' }) : null,
        ),
      ),
    );
  }

  /** The pages that are open behind the app: a bar over the tabs leads back to them. */
  private drawBrowserBar(): void {
    const open = this.engine ? this.browserView.background() : undefined;
    this.main.classList.toggle('with-browser', open !== undefined);
    document.body.classList.toggle('browser-behind', open !== undefined);
    this.main.querySelector('.browser-bar')?.remove();
    if (!open) return;
    this.main.querySelector('.tabbar')?.prepend(
      h(
        'div',
        { class: `browser-bar${open.asks ? ' asks' : ''}`, role: 'group', 'aria-label': 'Browser' },
        h(
          'button',
          { type: 'button', class: 'browser-back', 'aria-label': `Zurück zu ${open.host}`, onclick: () => this.browserView.resume() },
          icon(open.asks ? 'bell' : 'globe'),
          h('span', { class: 'browser-back-main' }, h('strong', {}, open.host), h('span', { class: 'small muted' }, openText(open))),
          h('span', { class: 'browser-back-go' }, 'Öffnen'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'browser-end',
            'aria-label': 'Browser schließen',
            onclick: () => {
              this.browserView.close();
              this.toast(open.tabs > 1 ? `Browser mit ${open.tabs} Tabs geschlossen.` : 'Browser geschlossen.');
            },
          },
          icon('close'),
        ),
      ),
    );
  }

  /**
   * What the page of the tab shows: it is drawn anew only when that changed. The tab "Pools" leaves out the positions,
   * the log and the clock: its many cards with logos were built anew after every reading of the positions (every few
   * seconds), which made scrolling the lists stutter.
   */
  private pageSignature(status: EngineStatus, background: BackgroundStatus | undefined, update: UpdateStatus | undefined): unknown[] {
    if (this.tab === 'pools') {
      return [
        this.tab,
        euroShown(),
        this.poolSignature(),
        this.attention(status, update),
        knownChainIds(this.hooks.settings),
        // (nothing here shows what the wallet holds: its balances and what comes in do not draw these many cards again)
        this.hooks.platform.lockStatus(),
        Math.floor(Date.now() / 3_600_000), // the age of young pools
      ];
    }
    const settings = this.hooks.settings;
    if (this.tab === 'dexe') {
      const finder = this.hooks.poolFinder.state();
      return [
        this.tab,
        euroShown(),
        this.statusShown(status),
        this.attention(status, update),
        this.otherDex,
        // the farms of the DEX, its name in the finder
        [finder.updatedAt, finder.loading, finder.pools.length],
        knownChainIds(settings),
        this.found,
        this.searchingAll,
        this.solanaView.signature(),
        this.solanaLogos,
        this.walletConnect?.version,
        settings.walletConnectProjectId,
        this.hooks.platform.lockStatus(),
      ];
    }
    /** Options and the history show no pools and nothing of HyperCore. */
    const plain = this.tab === 'einstellungen' || this.tab === 'verlauf';
    return [
      this.tab,
      euroShown(),
      settings.euro,
      this.statusShown(status),
      background,
      update,
      settings.running,
      settings.keepAwake,
      settings.intervalSeconds,
      this.found,
      this.searchingAll,
      this.logShown,
      this.logImportant,
      this.pnlPeriod,
      this.worthSpan,
      this.otherDex,
      this.bridgeView.version,
      this.tab === 'start' || this.tab === 'swap' ? this.accountsView.signature() : null,
      plain ? null : this.hyperCore.version,
      this.solanaView.signature(),
      this.walletConnect?.version,
      settings.walletConnectProjectId,
      // a pass of the bots changes something every time one of them trades or looks: the pages that show nothing of them
      // only have the dot at their tab
      ...(this.tab === 'swap' || this.tab === 'einstellungen' ? [this.botsView.attention()] : [this.bots.version, this.botsView.version, this.pegWatch.version, this.merklView.version]),
      this.zaps.list().map((job) => job.tokens.filter((token) => !token.done).length),
      plain ? [this.vaultView.version, this.solanaLogos] : this.poolSignature(),
      this.balancesSignature(),
      // the last transactions: in the wallet card, under the swap form, in the list; also what became of them
      this.tab === 'start' || this.tab === 'swap' || this.tab === 'verlauf' ? this.history.list().slice(0, 8).map((tx) => [tx.hash, tx.status, tx.title]) : null,
      // the first transaction enables the table
      this.tab === 'verlauf' ? this.ledger.months() : null,
      this.hooks.platform.lockStatus(),
      this.tab === 'verlauf' ? this.hooks.log.lastId() : null, // its protocol
      Math.floor(Date.now() / 30_000), // relative times
    ];
  }

  /**
   * What this page shows of the positions' state: only that draws it anew. The pages without positions do not follow
   * their values, and a pass that changed nothing draws nothing (its time is shown to the minute).
   */
  private statusShown(status: EngineStatus): unknown {
    const checked = status.lastCycleAt && Math.floor(status.lastCycleAt / 60_000);
    const outline = [status.address, status.connected, status.networkError, checked, status.slots.map((slot) => [slot.id, slot.label, slot.error, slot.ending, slot.bot?.paused]), status.chains.map((chain) => chain.id)];
    if (this.tab === 'swap' || this.tab === 'dexe' || this.tab === 'einstellungen') return outline;
    if (this.tab === 'verlauf') return [outline, status.slots.map((slot) => [slot.pair, slot.history]), status.ended];
    // (the line below the positions says it to the minute)
    const minute = <T extends { at?: number }>(side: T | undefined) => side && { ...side, at: side.at && Math.floor(side.at / 60_000) };
    const compared = [minute(status.compared), minute(this.solanaView.compared)];
    // (the overview and the bots say nowhere to the second when a position was read)
    if (this.tab === 'positionen') return { ...status, lastCycleAt: checked, compared };
    const slots = status.slots.map((slot) => {
      const { position, stats } = slot.bot ?? {};
      if (!slot.bot || !position) return slot;
      const earn = stats?.earn && { ...stats.earn, at: undefined, valueTime: undefined };
      return { ...slot, bot: { ...slot.bot, stats: { ...stats, earn }, position: { ...position, updatedAt: undefined, apr: position.apr && { ...position.apr, updatedAt: undefined } } } };
    });
    return { ...status, slots, lastCycleAt: checked, lastReadAt: undefined, compared: this.tab === 'start' ? compared : undefined };
  }

  private poolSignature(): unknown {
    const state = this.hooks.poolFinder.state();
    return [
      state.updatedAt,
      state.loading,
      state.error,
      state.sources,
      state.pools.length,
      this.hooks.poolListing.at,
      state.vaults.length,
      this.poolFilter,
      this.hooks.poolLookup.of(this.poolFilter.query),
      this.poolsShown,
      [...this.hooks.poolFinder.favorites()].join(),
      this.finderMode,
      this.vaultView.version,
      this.etfView.version,
      this.rangeReader.version,
      this.hoursRead,
      this.solanaLogos,
      ...(this.finderMode === 'etfs' ? [this.hooks.stockMarket.version, this.hooks.hlFunds.version] : []),
    ];
  }

  /** Switch of the tab "Swap": swapping on a chain or bridging to another. */
  private swapModes(): HTMLElement {
    const mode = (id: SwapMode, label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: this.swapMode === id ? 'active' : '',
          onclick: () => {
            this.swapMode = id;
            this.render(true);
          },
        },
        label,
      );
    return h(
      'div',
      { class: 'segmented swap-modes', role: 'group', 'aria-label': 'Tauschen, Solana, HyperCore oder Bridge' },
      mode('swap', 'Tauschen'),
      mode('solana', 'Solana'),
      mode('hypercore', 'HyperCore'),
      mode('bridge', 'Bridge'),
    );
  }

  /** Opens the tab "Swap" at swapping or bridging. */
  private openSwapTab(mode: SwapMode, preset?: { chainId: string; address: string; symbol: string }): void {
    this.swapMode = mode;
    // a preset target stays until the swap is opened another way (the bridge on the way keeps it)
    if (preset || mode === 'swap') {
      this.swapPreset = preset;
      this.swapSell = undefined;
      this.swapDraft = undefined;
      this.swapCard = undefined;
    }
    this.showTab('swap');
  }

  /** The swap form of "Kaufen" without a balance on the token's chain: what to do first. */
  private presetMissingCard(preset: { chainId: string; symbol: string }): HTMLElement {
    return h(
      'section',
      { class: 'card swap-card swap-preset-missing' },
      h('p', {}, `${preset.symbol} kaufen auf ${chainLabel(preset.chainId)}`),
      h(
        'p',
        { class: 'small muted' },
        (!this.balancesLoading && !this.balances && this.balancesFailedAt > 0) || this.purse().balances?.failed.includes(chainLabel(preset.chainId))
          ? 'Das Guthaben ist gerade nicht lesbar. Die App versucht es gleich wieder.'
          : this.balancesLoading || !this.balances
          ? 'Guthaben wird gelesen …'
          : `Kein Guthaben auf ${chainLabel(preset.chainId)}. Bring zuerst Geld dorthin (Bridge), z. B. einen Stablecoin, und tausche ihn dann hier.`,
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'primary', onclick: () => this.openSwapTab('bridge') }, 'Zur Bridge'),
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              this.swapPreset = undefined;
              this.swapCard = undefined;
              this.render(true);
            },
          },
          'Anderen Token tauschen',
        ),
      ),
    );
  }

  /** Bridge, Solana and HyperCore work with the bot's account only: said when another one is chosen. */
  private botAccountNote(): HTMLElement {
    return h('p', { class: 'alert warn small bot-account-note' }, `Hier handelt immer das Bot-Konto, nicht ${this.accountsView.acting()?.account.name ?? 'das gewählte Konto'}. Mit weiteren Konten geht „Tauschen“ und „Senden“.`);
  }

  /** Swapping in the tab "Swap": the best way is found for every swap. */
  private swapTabCard(): HTMLElement {
    const purse = this.purse();
    const preset = this.swapPreset;
    const held = (purse.balances?.tokens ?? []).filter((token) => token.amount > 0n);
    const missing = !held.length || (preset !== undefined && !held.some((token) => token.chainId === preset.chainId));
    // built anew when there is something else to swap, not after every reading (the quote on the screen would go)
    const balances = JSON.stringify([
      purse.account.address,
      preset,
      held.map((token) => [token.chainId, token.address, token.symbol, String(token.amount), token.usd !== undefined]),
      [...this.positionTokens()].map(([chainId, tokens]) => [chainId, ...tokens]),
      missing ? [this.balancesLoading, this.balancesFailedAt, purse.balances?.failed, purse.balances?.updatedAt] : 0,
    ]);
    if (this.swapCard && this.swapCard.balances === balances) return this.swapCard.element;
    if (preset && missing) {
      const element = this.presetMissingCard(preset);
      this.swapCard = { element, balances };
      return element;
    }
    const form = this.swapForm();
    if (!form) {
      if (!purse.balances) purse.reload();
      return h(
        'section',
        { class: 'card swap-card' },
        h('p', { class: 'muted' }, purse.balances ? (purse.account.bot ? 'Kein Guthaben zum Tauschen auf den Chains der App.' : `Kein Guthaben zum Tauschen auf ${purse.account.name}.`) : this.balancesFailedAt > 0 && !this.balancesLoading ? 'Das Guthaben ist gerade nicht lesbar. Die App versucht es gleich wieder.' : 'Guthaben wird gelesen …'),
        purse.balances
          ? h(
              'div',
              { class: 'row' },
              h('button', { type: 'button', class: 'primary', onclick: () => this.receiveDialog(purse.account.address, purse.account) }, 'Empfangen'),
              purse.account.bot ? h('button', { type: 'button', class: 'secondary', onclick: () => this.openSwapTab('bridge') }, 'Zur Bridge') : null,
            )
          : null,
      );
    }
    const element = h('section', { class: 'card swap-card' }, purse.account.bot ? null : h('p', { class: 'small swap-from-account' }, `Von ${purse.account.name}`), ...form.content);
    this.swapCard = { element, balances };
    return element;
  }

  /** The last swaps of the wallet under the swap form, with their way and a link to the explorer. */
  private recentSwapsCard(): HTMLElement | null {
    const swaps = this.purse().history.list().filter((tx) => tx.kind === 'swap').slice(0, 5);
    if (!swaps.length) return null;
    return h(
      'section',
      { class: 'card recent-swaps' },
      h('h2', {}, 'Letzte Tausche'),
      h(
        'ul',
        { class: 'events' },
        ...swaps.map((tx) =>
          h(
            'li',
            { class: 'event recent-swap' },
            h('span', { class: 'event-icon' }, icon('swap')),
            h(
              'div',
              { class: 'event-main' },
              h('strong', {}, readableAmounts(tx.title)),
              h('span', { class: 'small muted' }, dotted([tx.detail, chainLabel(tx.chainId), dateTime(tx.at)])),
            ),
          ),
        ),
      ),
    );
  }

  /** The tab "Positionen" without a position: where one comes from. */
  private noPositionsCard(): HTMLElement {
    return h(
      'section',
      { class: 'card' },
      h('p', {}, 'Noch keine Position.'),
      h(
        'p',
        { class: 'small muted' },
        'Leg eine im Pool-Finder an („Im Bot anlegen“) oder auf der Seite eines DEX unter „Finden“ → „DEXe“; dort lässt sich auch eine bestehende Position mit ihrer Nummer hinzufügen. Positionen der Wallet von einem anderen Gerät findet die Suche.',
      ),
      this.searchAllButton(),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'primary', onclick: () => this.showTab('pools') }, 'Zum Pool-Finder'),
        h('button', { type: 'button', class: 'secondary', onclick: () => this.showTab('dexe') }, 'Zu den DEXen'),
      ),
    );
  }

  /** The star beside the heading: only the pools the user marked, and back to all. */
  private favoritesButton(): HTMLElement {
    const on = this.poolFilter.tag === 'favorites';
    return h(
      'button',
      {
        type: 'button',
        class: `top-icon favorites${on ? ' on' : ''}`,
        'aria-label': on ? 'Alle Pools zeigen' : `Nur Favoriten zeigen (${this.hooks.poolFinder.favorites().size})`,
        'aria-pressed': String(on),
        onclick: () => {
          this.poolFilter.tag = on ? undefined : 'favorites';
          this.poolsShown = 25;
          this.render(true);
        },
      },
      icon('star'),
    );
  }

  /** The parts of "Finden": liquidity pools (bot, fees), vaults (one token, interest), tokenized funds and shares, the DEXes. */
  private finderModes(): HTMLElement {
    const shown = this.tab === 'dexe' ? 'dexe' : this.finderMode;
    const mode = (id: 'pools' | 'vaults' | 'etfs' | 'dexe', label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: shown === id ? 'active' : '',
          'aria-pressed': String(shown === id),
          onclick: () => {
            if (id === 'dexe') {
              this.showTab('dexe');
              return;
            }
            this.finderMode = id;
            this.showTab('pools');
            scrollPage();
          },
        },
        label,
      );
    return h(
      'div',
      { class: 'segmented finder-modes', role: 'group', 'aria-label': 'Was du suchst' },
      mode('pools', 'Pools'),
      mode('vaults', 'Vaults'),
      mode('etfs', 'ETFs, Aktien'),
      mode('dexe', 'DEXe'),
    );
  }

  /**
   * "Kaufen" of a token (the ETF finder): the swap with the token as the target and the largest balance on its chain
   * to pay with; without a balance there the bridge (the swap form says so).
   */
  private buyToken(symbol: string, chainId: string, address: string): void {
    if (chainInfo(chainId) && !this.walletChains.has(chainId)) {
      this.walletChains.add(chainId);
      this.loadBalances(0);
    }
    this.openSwapTab('swap', { chainId, address: address.toLowerCase(), symbol });
  }

  /** DefiLlama itself, in the app's browser with the wallet: its yields pages and LlamaSwap. */
  private llamaCard(): HTMLElement {
    const link = (label: string, sub: string, url: string, cls: string, slug: string) =>
      h(
        'button',
        { type: 'button', class: `nav-row ${cls}`, 'aria-label': `${label} öffnen`, onclick: () => this.openPage(url) },
        h('span', { class: 'nav-icon' }, inlineLogo(protocolLogoUrl(slug), 'dex')),
        h('span', { class: 'nav-main' }, h('strong', {}, label), h('span', { class: 'small muted' }, sub)),
        h('span', { class: 'nav-chevron' }, icon('chevron')),
      );
    return h(
      'section',
      { class: 'card llama-card' },
      h('h2', {}, 'DefiLlama'),
      link('Yields auf DefiLlama', 'Alle Pools und Vaults, Diagramme, mit deiner Wallet', 'https://defillama.com/yields', 'llama-yields', 'defillama'),
      link('LlamaSwap', 'Tauschen über alle Aggregatoren, bester Kurs', 'https://swap.defillama.com/', 'llama-swap', 'llamaswap'),
      h(
        'p',
        { class: 'small muted' },
        'Öffnet im Browser der App, die Wallet ist verbunden. Jede Transaktion zeigt die App vorher zur Bestätigung. ' +
          '„Verlauf“ an jedem Pool und Vault zeigt APY und TVL der letzten Tage, Wochen und Jahre direkt von DefiLlama.',
      ),
    );
  }

  /** Pool finder: the best pools across the EVM chains, with search, filters and the refresh button. */
  private poolFinderCard(): HTMLElement {
    const finder = this.hooks.poolFinder;
    const state = finder.state();
    const filter = this.poolFilter;
    const set = (patch: Partial<PoolFilter>) => this.setPoolFilter(patch);
    const refresh = refreshButton('Aktualisieren', state, () => void finder.refresh());
    // quick selections like on KyberSwap Earn: one at a time, a second tap shows all again
    const tagIcons: Record<PoolTag, IconName> = {
      highlight: 'flame',
      high: 'trend',
      gamble: 'dice',
      solid: 'medal',
      steady: 'wave',
      farming: 'sprout',
    };
    const tags = h('div', { class: 'tag-chips', role: 'group', 'aria-label': 'Auswahl' });
    const tagButton = (tag: PoolTag | 'favorites', label: string, name: string, symbol: IconName) =>
      tagChip(
        label,
        symbol,
        filter.tag === tag,
        () =>
          // gambles: the highest APR first, small pools included (they are small by nature)
          tag === 'gamble' && filter.tag !== tag
            ? set({ tag, sort: 'apy', ascending: false, minTvlUsd: Math.min(filter.minTvlUsd ?? 0, 1_000) })
            : set({ tag: filter.tag === tag ? undefined : tag }),
        name,
        `tag-chip-${tag}`,
      );
    for (const tag of Object.keys(TAG_NAMES) as PoolTag[]) tags.appendChild(tagButton(tag, TAG_NAMES[tag], TAG_NAMES[tag], tagIcons[tag]));
    tags.appendChild(tagButton('favorites', `Favoriten (${finder.favorites().size})`, 'Favoriten', 'star'));
    const groups = h('div', { class: 'segmented groups wide', role: 'group', 'aria-label': 'Kategorie' });
    for (const group of Object.keys(GROUP_NAMES) as PoolGroup[]) {
      groups.appendChild(
        h(
          'button',
          { type: 'button', class: filter.group === group ? 'active' : '', onclick: () => set({ group, currency: undefined }) },
          GROUP_NAMES[group],
        ),
      );
    }
    const windows = h('div', { class: 'segmented compact windows', role: 'group', 'aria-label': 'Zeitraum der APR' });
    for (const window of Object.keys(WINDOW_NAMES) as ApyWindow[]) {
      windows.appendChild(
        h(
          'button',
          { type: 'button', class: (filter.window ?? '24h') === window ? 'active' : '', onclick: () => set({ window }) },
          WINDOW_NAMES[window],
        ),
      );
    }
    const search = h('input', {
      type: 'search',
      class: 'pool-search',
      placeholder: 'Token, DEX oder Adresse',
      value: filter.query ?? '',
      autocomplete: 'off',
      autocapitalize: 'characters',
      enterkeyhint: 'search',
      spellcheck: false,
      'aria-label': 'Pools suchen',
    }) as HTMLInputElement;
    // the list follows the typing; render() skips while the field has the focus, so it is redrawn here
    const drawList = () => this.main.querySelector('.pool-results')?.replaceWith(this.poolResults(finder.state().pools));
    const applySearch = () => {
      filter.query = search.value;
      this.poolsShown = 25;
      drawList();
    };
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(applySearch, 250);
    });
    // leaving the field fires change, between the press and the release of the button the user taps: only the list is
    // drawn anew, never the page, else that button would be replaced under the finger and the tap lost
    search.addEventListener('change', () => {
      // the timer of the last key would fold a list again that was opened ("Mehr") right after Enter
      clearTimeout(typing);
      if (search.value !== (filter.query ?? '')) applySearch();
    });
    // each choice names what the other one leaves: no DEX without a pool on the chosen chain, and the other way round
    const names = (of: (pool: FinderPool) => string, kept: (pool: FinderPool) => boolean, chosen: string | undefined) =>
      [...new Set([...(chosen ? [chosen] : []), ...state.pools.filter(kept).map(of)])].sort((a, b) => a.localeCompare(b));
    const chains = names((pool) => pool.chain, (pool) => !filter.dex || pool.dex === filter.dex, filter.chain);
    const dexes = names((pool) => pool.dex, (pool) => !filter.chain || pool.chain === filter.chain, filter.dex);
    const pickLogo = (logo: string | undefined, kind: 'dex' | undefined, fallback: IconName) => (logo ? inlineLogo(logo, kind) : icon(fallback));
    const sortNames = this.poolSortNames();
    // the sorts at hand, and the direction (a second tap on the active one turns it round, as does the button)
    const quickSorts: [PoolSort, string][] = [
      ['score', 'Empfohlen'],
      ['apy', 'APR'],
      ['tvl', 'TVL'],
      ['volume', 'Volumen'],
      ['earn', `${shownSign()}/Tag`],
    ];
    const current = filter.sort ?? 'apy';
    // the sorts of the panel only (Ø 30 Tage, nur Gebühren) show in the bar while they are chosen
    if (!quickSorts.some(([sort]) => sort === current)) quickSorts.push([current, current === 'apy30' ? 'Ø 30 T' : 'Gebühren-APR']);
    const sorts = sortBar<PoolSort>({
      sorts: quickSorts.map(([sort, label]): [PoolSort, string, string] => [sort, label, sortNames[sort]]),
      current,
      ascending: Boolean(filter.ascending),
      plain: 'score',
      onSort: (sort) => set({ sort, ascending: false }),
      onTurn: () => set({ ascending: !filter.ascending }),
    });
    const active: ActiveFilter[] = [];
    if (filter.holding) active.push({ label: `mit ${filter.holding.name}`, clear: () => set({ holding: undefined }) });
    if (filter.window && filter.window !== '24h') active.push({ label: `APR über ${WINDOW_NAMES[filter.window]}`, clear: () => set({ window: '24h' }) });
    if (filter.minTvlUsd) active.push({ label: `TVL ab ${compactDollars(filter.minTvlUsd)}`, clear: () => set({ minTvlUsd: 0 }) });
    if (filter.tag) active.push({ label: filter.tag === 'favorites' ? 'Favoriten' : TAG_NAMES[filter.tag], clear: () => set({ tag: undefined }) });
    if (filter.ascending) active.push({ label: 'Niedrig zuerst', clear: () => set({ ascending: false }) });
    const more = this.poolPanel.parts(
      active,
      tags,
      sorts,
      h('div', { class: 'window-pick' }, h('span', { class: 'small muted' }, 'APR über'), windows),
      h(
        'div',
        { class: 'pool-filters' },
        finderField(
          'TVL ab',
          String(filter.minTvlUsd ?? 0),
          [0, 1_000, 10_000, 50_000, 250_000, 1_000_000, 10_000_000].map((value): [string, string] => [String(value), value ? compactDollars(value) : 'egal']),
          (value) => set({ minTvlUsd: Number(value) }),
        ),
      ),
    );
    // the currencies of the stablecoins, where there are pools of others than dollars
    const inPicks = (pool: FinderPool) => (!filter.chain || pool.chain === filter.chain) && (!filter.dex || pool.dex === filter.dex) && pool.tvlUsd >= (filter.minTvlUsd ?? 0) && earnsThat(pool, filter.earns);
    const currencies = filter.group === 'stable' ? currencyCounts(state.pools.filter(inPicks)) : undefined;
    const reading = finderLines(state);
    return h(
      'section',
      { class: 'card pool-finder' },
      h('div', { class: 'finder-top' }, h('div', { class: 'search-box' }, icon('search'), search), more.button, refresh),
      state.error ? h('p', { class: 'alert warn small' }, state.error) : null,
      more.panel,
      groups,
      currencies && ([...currencies.keys()].some((code) => code !== 'USD') || filter.currency) ? currencyChips(currencies, filter.currency, (currency) => set({ currency })) : null,
      h(
        'div',
        { class: 'finder-picks' },
        finderPick(
          'Chain',
          pickLogo(filter.chain ? chainLogoUrl(filter.chain) : undefined, undefined, 'globe'),
          filter.chain ?? '',
          [['', 'Alle Chains'], ...chains.map((chain): [string, string] => [chain, chain])],
          (chain) => set({ chain: chain || undefined }),
        ),
        finderPick(
          'DEX',
          pickLogo(filter.dex ? dexLogoUrl(filter.dex) : undefined, 'dex', 'layers'),
          filter.dex ?? '',
          [['', 'Alle DEXe'], ...dexes.map((dex): [string, string] => [dex, dex])],
          (dex) => set({ dex: dex || undefined }),
        ),
      ),
      earnsPick(filter.earns, (earns) => set({ earns })),
      more.chips,
      this.poolResults(state.pools),
      h('p', { class: 'small muted finder-state' }, reading['finder-state']),
      reading['finder-sources'] ? h('p', { class: 'small muted finder-sources' }, reading['finder-sources']) : null,
      foundBox(this.hooks.poolListing.counts(), this.hooks.poolListing.at),
      h(
        'details',
        { class: 'finder-help' },
        h('summary', { class: 'small muted' }, 'Wie die APR zu lesen ist'),
        h(
          'p',
          { class: 'small muted' },
          'Quellen: DefiLlama, KyberSwap Earn, Merkl (Reward-Kampagnen), GeckoTerminal und das Pool-Verzeichnis der App: Ein ' +
            'Programm liest dafür mehrmals am Tag die Verträge der DEXe und auf Solana die Listen von ' + solanaDexNames('und') + ', ' +
            'dazu den Umsatz der letzten 24 Stunden bei DexScreener und GeckoTerminal. ' +
            (this.hooks.poolListing.counts().length ? 'Was es gefunden und was es ausgelassen hat, steht oben unter „Was auf jeder Chain gefunden wurde“. ' : '') +
            'Fehlt dir ein Pool, füge oben seine Adresse ' +
            'oder die des Tokens ein: Die App prüft ihn auf seiner Chain. Gezeigt werden nur Pools, die der Bot verwalten kann (er kann in jeden davon einzahlen), ' +
            'ohne Mindest-TVL (im Filter neben der Suche einstellbar). Die APR ist ein ' +
            'Durchschnitt über alle Positionen im Pool: Gebühren für die ganze Liquidität, Rewards (z. B. AERO) für die ' +
            'gestakte. Eine enge Range verdient ein Vielfaches davon, solange der Preis drin bleibt; die Live-APR deiner ' +
            `eigenen Range siehst du in der Positionskarte. „Tag je 1.000 ${shownSign()}“: was 1.000 ${shownSign()} im Pool bei dieser APR am Tag verdienen. ` +
            'Durchgestrichener Ø 30 Tage: mehr als doppelt so hoch wie die APR der letzten Tage (DefiLlama zählt auch Tage ' +
            'mit fast leerem Pool und beendete Rewards voll mit); dann zählt die APR der letzten 7 Tage oder von heute, und ' +
            'die Karte nennt den Zeitraum. Bei KyberSwap zählt, was die Gebühren eines Tages bezahlen (Gebühren × 365 / TVL): ' +
            'KyberSwaps eigene APR ist bei jungen Pools oft ein Vielfaches davon.',
        ),
        h(
          'p',
          { class: 'small muted' },
          'Hervorgehoben: ab 1 Mio. $ TVL, Ø-APR ab 15 % und echter Handel. Gambles: APR ab 300 %, meist kleine, junge ' +
            'Pools mit neuen Token: sehr hohes Risiko (der Kurs kann abstürzen, der Token kann wertlos oder nicht verkäuflich ' +
            'sein). Solide Erträge: mindestens 30 Tage Daten und Ø-APR ab 8 % ohne Ausreißer. Geringe Schwankung: die APR ' +
            'ändert sich von Tag zu Tag kaum. Farming: zahlt Rewards zusätzlich zu den Gebühren (Merkl: abholen auf ' +
            'der Übersicht oder mit dem Ernte-Bot). „gerade hoch“: die APR liegt weit über dem 30-Tage-Schnitt, oft nur kurz.',
        ),
        h(
          'p',
          { class: 'small muted' },
          `Der Bot verwaltet ${SHOWN_DEX_IDS.map((id) => DEXES[id].name).join(', ')}, auf Solana ${Object.values(SOLANA_DEX_NAMES).join(', ')}; auf welcher Chain welchen, steht unter „DEXe“. ` +
            'Bei Uniswap V4 geht ein Hook nur, wenn er bei Ein- und Auszahlungen nichts zu sagen hat. Gebühren ' +
            'über 3 % und APR über 100.000 % werden nicht gezeigt. Merkl-Rewards bekommt eine Position in der Wallet, ' +
            'solange der Preis in ihrer Range ist.',
        ),
      ),
    );
  }

  private setPoolFilter(patch: Partial<PoolFilter>): void {
    Object.assign(this.poolFilter, patch);
    this.poolsShown = 25;
    this.render(true);
  }

  private poolSortNames(): Record<PoolSort, string> {
    return {
      score: 'Empfohlen (APR × TVL)',
      apy: `APR (${WINDOW_NAMES[this.poolFilter.window ?? '24h']})`,
      apy30: 'APR Ø 30 Tage',
      fees: 'nur Gebühren-APR',
      tvl: 'TVL',
      volume: 'Volumen 24 h',
      earn: `Gebühren in ${shownSign()} je Tag`,
    };
  }

  /** Has the liquidity at the price of these pools read, in the background (Solana's needs no EVM wallet). */
  private wantRanges(pools: readonly FinderPool[]): void {
    this.rangeReader.want(this.engine ? pools : pools.filter((pool) => pool.solana));
    this.hooks.poolFinder.first(pools);
  }

  /** The APR by range of a pool as a card shows it: known, being read, not to be had just now, or never (undefined). */
  private rangeAprsOf(pool: FinderPool): GaugeAprs | 'reading' | 'unread' | undefined {
    const gauge = pool.gauge ?? this.rangeReader.gauge(pool);
    if (gauge) return gauge;
    if (this.rangeReader.pending(pool)) return 'reading';
    // Aero's and up.'s numbers come from the chain with the list itself
    if (pool.bot === 'aero' || pool.bot === 'up') return this.hooks.poolFinder.state().loading ? 'reading' : undefined;
    return depthReadable(pool) && !pool.shut && (this.engine || pool.solana) ? 'unread' : undefined;
  }

  /** The ranked list of the pool finder (replaced on its own while the user types a search). */
  private poolResults(pools: readonly FinderPool[]): HTMLElement {
    const filter = this.poolFilter;
    // with what the readings of the cards on screen put right (src/pool-check.ts)
    const ranked = rankPools(this.rangeReader.checkedAll(pools), { ...filter, favorites: this.hooks.poolFinder.favorites(), wordsOf: (pool) => poolWords(pool.solana ? undefined : pool.chainId, pool.tokens) });
    const box = h('div', { class: 'pool-results' });
    const looked = this.lookupLine(ranked.length);
    // who looks for a fund finds what the bot cannot manage too, with the reason
    const others = filter.tag || filter.earns || !(filter.query?.trim() || filter.holding || FUND_GROUPS.has(filter.group)) ? [] : rankPools(this.hooks.poolListing.others(), { ...filter, botOnly: false, sort: 'tvl', ascending: false, wordsOf: (pool) => poolWords(pool.chainId, pool.tokens) });
    const unmanaged = unmanagedBox(others as UnmanagedPool[], (url) => this.openPage(url));
    if (!ranked.length) {
      if (looked) box.appendChild(looked);
      else box.appendChild(
        h(
          'p',
          { class: 'muted empty-list' },
          pools.length
            ? filter.tag === 'favorites' && !this.hooks.poolFinder.favorites().size
              ? 'Noch keine Favoriten: tippe bei einem Pool auf den Stern.'
              : filter.query
                ? `Kein Pool passt zu „${filter.query.trim()}“ mit diesen Filtern.`
                : 'Keine Pools für diese Auswahl.'
            : this.hooks.poolFinder.state().loading
              ? 'Lädt …'
              : 'Noch keine Pools geladen.',
        ),
      );
      if (unmanaged) box.appendChild(unmanaged);
      return box;
    }
    const list = h('ol', { class: 'pool-list' });
    const shownPools = ranked.slice(0, this.poolsShown);
    // the APR by range of the cards on screen that have no gauge: their liquidity at the price, read in the background
    // (Solana's pools need no EVM wallet: the chain and Jupiter answer without one; their prices asked for together)
    this.warmSolana(shownPools);
    this.wantRanges(shownPools);
    this.wantHours(shownPools);
    this.warmTransferFees(shownPools);
    append(list, shownPools.map((pool, index) => (index < 2 ? this.poolRow(pool) : later(() => this.poolRow(pool)))));
    const names = this.poolSortNames();
    const sort = filter.sort ?? 'apy';
    // (the choice "score" is the default of the list: the pick shows it as not chosen)
    const sorts = (Object.entries(names) as [PoolSort, string][]).map(([key, name]): [string, string] => [key === 'score' ? '' : key, name.replace(' (APR × TVL)', '')]);
    box.appendChild(listHead(`${num(ranked.length, 0)} ${ranked.length === 1 ? 'Pool' : 'Pools'}`, sort === 'score' ? '' : sort, sorts, (key) => this.setPoolFilter({ sort: (key || 'score') as PoolSort, ascending: false })));
    box.appendChild(
      h('p', { class: 'small muted list-legend' }, `±: APR je Range für neue ${num(RANGE_APR_USD, 0)} $, solange der Preis darin bleibt. Pool-Schnitt: APR ${WINDOW_NAMES[filter.window ?? '24h']} über alle Positionen.`),
    );
    if (looked) box.appendChild(looked);
    box.appendChild(list);
    if (ranked.length > this.poolsShown) {
      box.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary more-pools',
            onclick: () => {
              this.poolsShown += 25;
              this.render(true);
            },
          },
          `Mehr anzeigen (${num(ranked.length - this.poolsShown, 0)} weitere)`,
        ),
      );
    }
    if (unmanaged) box.appendChild(unmanaged);
    return box;
  }

  private lookupTimer?: ReturnType<typeof setTimeout>;
  private lookupQuery?: string;

  /**
   * What the app's own search for more pools brings (src/app/pool-lookup.ts): it starts once the user stops typing.
   * Nothing to say where the list has what was found.
   */
  private lookupLine(listed: number): HTMLElement | null {
    const query = this.poolFilter.query;
    if (query !== this.lookupQuery) {
      this.lookupQuery = query;
      clearTimeout(this.lookupTimer);
      this.lookupTimer = setTimeout(() => void this.hooks.poolLookup.search(query), 700);
    }
    const { running, added, note } = this.hooks.poolLookup.of(query);
    const [asks, found] = isSolanaAddress((query ?? '').trim()) ? ['Sucht auf Solana, was unter dieser Adresse liegt …', `bei ${solanaDexNames('und')} gefunden`] : ['Sucht bei DexScreener nach weiteren Pools …', 'bei DexScreener gefunden und auf der Chain geprüft'];
    const text = running ? asks : (note ?? (added && listed ? `${num(added, 0)} ${added === 1 ? 'weiterer Pool' : 'weitere Pools'} ${found}.` : ''));
    return text ? h('p', { class: `small pool-lookup${note ? ' warning' : ' muted'}` }, text) : null;
  }

  /** Asks for the last hour of the gauge pools shown; the cards are drawn again when it is there. */
  private wantHours(pools: readonly FinderPool[]): void {
    const now = Date.now();
    const chains = new Map<string, FinderPool[]>();
    for (const pool of pools) {
      if (!pool.gauge?.feeKept || !pool.chainId || !pool.address || now - (this.hours.get(pool.id)?.at ?? -Infinity) < LIVE_FRESH_MS) continue;
      this.hours.set(pool.id, { ...this.hours.get(pool.id), at: now });
      chains.set(pool.chainId, [...(chains.get(pool.chainId) ?? []), pool]);
    }
    // (the pools of a chain are one question, and its answer one drawing)
    for (const [chainId, asked] of chains) {
      const read = asked.map(async (pool) => {
        const before = this.hours.get(pool.id)?.hourUsd;
        const hourUsd = (await this.live.of(chainId, pool.address))?.hourUsd;
        this.hours.set(pool.id, { at: now, hourUsd });
        return hourUsd !== before;
      });
      void Promise.all(read).then((news) => {
        if (!news.includes(true)) return;
        this.hoursRead++;
        this.updateInTurn();
      });
    }
  }

  /** Asks for the prices and logos of the Solana pools shown (Jupiter's: a mint has no logo by its address). */
  private warmSolana(pools: readonly FinderPool[]): void {
    const mints = pools.flatMap((pool) => (pool.chain === 'Solana' ? (pool.tokens ?? []) : []));
    for (const mint of mints) this.solanaShown.add(mint);
    this.askSolana(mints);
  }

  private askSolana(mints: string[]): void {
    if (!mints.length) return;
    this.solanaView.positions.warmPrices(mints, () => {
      this.solanaLogos++;
      this.updateInTurn();
    });
  }

  /** Reads what the tokens of the Solana pools on screen keep of a transfer; the page is drawn anew where one does. */
  private warmTransferFees(pools: readonly FinderPool[]): void {
    const mints = pools.flatMap((pool) => (pool.chain === 'Solana' ? (pool.tokens ?? []) : []));
    if (!mints.length) return;
    this.solanaView.positions.warmMints(mints, () => {
      this.solanaLogos++;
      this.updateInTurn();
    });
  }

  /**
   * The pool with what the app knows of its tokens and the lists of pools do not tell: on Solana the transfer fee one of
   * them takes and those Jupiter has not checked, on the EVM chains those that only carry a famous name or call themselves
   * a dollar.
   */
  private withTokenNotes(pool: FinderPool): FinderPool {
    if (!pool.tokens) return pool;
    const names = pairSymbols(pool.pair);
    if (pool.chain !== 'Solana') {
      const { chainId, tokens } = pool;
      const unknown = chainId ? strangers(chainId, tokens, names).map((index) => names[index]!) : [];
      const none = chainId ? falseDollars(chainId, tokens, names) : [];
      return unknown.length || none.length ? { ...pool, ...(unknown.length ? { unchecked: unknown } : {}), ...(none.length ? { falseDollars: none } : {}) } : pool;
    }
    const fee = this.solanaView.positions.transferFeeOf(pool.tokens);
    const unchecked = this.solanaView.positions.uncheckedOf(pool.tokens).map((index) => names[index] ?? shortAddress(pool.tokens![index]!));
    return {
      ...pool,
      ...(fee ? { transferFee: { symbol: names[fee.index] ?? 'diesem Token', bps: fee.bps } } : {}),
      ...(unchecked.length ? { unchecked } : {}),
    };
  }

  /** One pool of the finder, laid out like KyberSwap Earn: pair, DEX and chain, the APR big, then the numbers. */
  private poolRow(pool: FinderPool): HTMLElement {
    const window = this.poolFilter.window ?? '24h';
    const steady = steadyApy(pool);
    const dex = pool.bot ? dexInfo(pool.bot) : undefined;
    const favorite = this.hooks.poolFinder.isFavorite(pool.id);
    const tags = poolTags(pool);
    const { transferFee, unchecked, falseDollars: noDollars } = this.withTokenNotes(pool);
    // the APR by the width of a new position: read from the chain with the pool (gauges), else from the liquidity at
    // the price the app reads for the cards on screen
    const gauge = pool.gauge ?? this.rangeReader.gauge(pool);
    // Supernova: the rewards count once the liquidity is read (pool.narrowReward)
    const narrow =
      pool.narrowReward !== undefined && gauge?.rewardsUsdYear !== undefined && pool.tvlUsd > 0 ? (gauge.rewardsUsdYear / pool.tvlUsd) * 100 : 0;
    // the card names the window of the number it shows: without a 30-day mean that counts, the 7 days or the day
    const shown = shownWindow(pool, window);
    // put right against the chain and the trading of now; an emptied pool shows its source's APR struck through
    const check = pool.check;
    const emptied = check?.emptied ?? false;
    const apr = (emptied && shown === '24h' ? check!.countedApy : windowApy(pool, window)) + narrow;
    // Aero, Pharaoh …: the tick spacing tells the pools apart; the others by their fee tier
    const feeLabel = pool.tickSpacing && (pool.fee === undefined || (pool.bot !== undefined && keyedByTickSpacing(pool.bot)))
      ? `CL${pool.tickSpacing}`
      : pool.fee !== undefined
        ? pipsText(pool.fee)
        : pool.bot && onePoolPerPair(pool.bot)
          ? pool.feePool ? 'Gebühren-Pool' : 'dyn. Gebühr'
          : undefined;
    const star = h(
      'button',
      {
        type: 'button',
        class: `secondary small-button icon-only icon-button star${favorite ? ' on' : ''}`,
        'aria-label': favorite ? 'Aus den Favoriten nehmen' : 'Zu den Favoriten',
        onclick: () => {
          const on = this.hooks.poolFinder.toggleFavorite(pool);
          this.toast(on ? `${pool.pair} ist jetzt ein Favorit.` : `${pool.pair} ist kein Favorit mehr.`);
        },
      },
      icon('star'),
    );
    // the APR in its parts: fees for all liquidity, rewards (AERO, Merkl …) on top
    const base = pool.apyBase ?? 0;
    const reward = (pool.apyReward ?? 0) + narrow;
    const split = emptied ? null : aprSplit('Pool-Schnitt', { name: 'Gebühren', value: pool.apyBase === undefined ? undefined : base }, reward, earnsThat(pool, 'rewards') ? earnsText(pool) : '');
    const stat = (label: string, value: string, className = '') =>
      h('div', { class: `pool-stat ${className}`.trim() }, h('span', { class: 'pool-stat-label' }, label), h('strong', {}, value));
    const rangeBox = () => gauge
      ? rangeAprBox(gauge, pool.gauge ? this.hours.get(pool.id) : this.rangeReader.hour(pool))
      : this.rangeReader.pending(pool)
        ? h(
            'div',
            { class: 'range-aprs pending' },
            h('div', { class: 'range-aprs-head small' }, h('strong', {}, 'APR je Range'), h('span', { class: 'muted' }, ' · liest die Liquidität am Preis …')),
          )
        : this.rangeAprsOf(pool) === 'unread'
          ? h('p', { class: 'small muted' }, 'APR je Range gerade nicht lesbar')
          : null;
    // a hook in the pool: what a swap costs there, right under the APR (the reading of now, else the catalog's)
    const hook = this.rangeReader.hook(pool) ?? pool.hook;
    const chainLogo = chainLogoUrl(pool.chain);
    const sources = pool.sources ?? ['defillama'];
    const youngDays = pool.createdAt ? (Date.now() - pool.createdAt) / 86_400_000 : undefined;
    const badges = [
      emptied ? h('span', { class: 'badge warn tag-emptied' }, 'Fast leer') : null,
      // (what the two tokens are, where the app knows either of them)
      pool.kind === 'Andere/Andere' ? null : h('span', { class: 'badge' }, pool.kind),
      // DefiLlama's own words about the pool, where the fee pill does not say it already
      poolMetaText(pool) && fromLlama(pool) && !feeLabel ? h('span', { class: 'badge' }, poolMetaText(pool)) : null,
      ...tags.filter((tag) => tag !== 'gamble').map((tag) => h('span', { class: `badge tag-${tag}` }, TAG_NAMES[tag])),
      isGamble(pool) ? h('span', { class: 'badge warn tag-gamble' }, 'Gamble') : null,
      pool.merkl
        ? h(
            'span',
            { class: 'badge tag-merkl' },
            `Merkl +${percent(pool.merkl.apr)}${pool.merkl.symbols?.length ? ` in ${pool.merkl.symbols.slice(0, 2).join(', ')}` : ''}${pool.merkl.endsAt ? ` bis ${new Date(pool.merkl.endsAt).toLocaleDateString('de-DE')}` : ''}`,
          )
        : null,
      pool.trending ? h('span', { class: 'badge tag-trend' }, 'Trend') : null,
      youngDays !== undefined && youngDays < 7 ? h('span', { class: 'badge warn' }, 'Neu') : null,
      pool.fee !== undefined && pool.fee > 10_000 ? h('span', { class: 'badge warn' }, `Gebühr ${pipsText(pool.fee)}`) : null,
      isSpike(pool) ? h('span', { class: 'badge warn' }, 'gerade hoch') : null,
    ];
    const actions = h(
      'div',
      { class: 'pool-actions' },
      ((pool.bot && pool.chainId) || pool.solana) && !staysOut({ ...pool, transferFee })
        ? pool.tokens?.length === 2
          ? h('button', { type: 'button', class: 'primary small-button create-position', onclick: () => this.createFromFinder(pool) }, icon('plus'), 'Im Bot anlegen')
          : null
        : null,
      h(
        'button',
        {
          type: 'button',
          class: 'secondary small-button open-pool',
          'aria-label': `Pool bei ${dexPoolUrl(pool)?.startsWith('https://dexscreener.com/') ? 'DexScreener' : (dex?.name ?? pool.dex).replace(/ V\d+$/, '')} öffnen`,
          onclick: (event: Event) => void this.openPoolPage(pool, event.currentTarget as HTMLButtonElement),
        },
        'Zum Pool',
      ),
      // the history is DefiLlama's: only for its pools
      fromLlama(pool)
        ? h(
            'button',
            {
              type: 'button',
              class: 'secondary small-button icon-only pool-history',
              'aria-label': 'Verlauf',
              title: 'Verlauf',
              onclick: () => this.historyDialog(pool.id, `Verlauf ${pool.pair}`, pool.url),
            },
            icon('clock'),
          )
        : null,
      star,
    );
    const distorted = meanDistorted(pool);
    const more = moreSection(`pool-${pool.id}`, () => [
      rangeBox(),
      split,
      check && !emptied ? h('p', { class: 'small pool-check muted' }, glue(checkText(pool, SOURCE_NAMES[sources[0]!]))) : null,
      h(
        'div',
        { class: 'pool-stats' },
        stat(check && check.countedUsd !== pool.tvlUsd ? 'TVL jetzt' : 'TVL', compactUsd(pool.tvlUsd)),
        stat('Vol. 24 h', pool.volumeUsd1d ? compactUsd(pool.volumeUsd1d) : '–'),
        stat(`Tag je 1.000 ${shownSign()}`, dailyText(dailyPer1000(pool, window)), 'earn'),
        distorted
          ? h(
              'div',
              { class: 'pool-stat mean-off' },
              h('span', { class: 'pool-stat-label' }, 'Ø 30 Tage'),
              // DefiLlama's mean far above the last days: shown, but it does not count (see meanDistorted)
              h('strong', { 'aria-label': `${percent(pool.apyMean30d!)}, verzerrt, zählt nicht` }, h('s', {}, percent(pool.apyMean30d!))),
            )
          : stat('Ø 30 Tage', steady !== undefined ? percent(steady) : pool.days !== undefined ? `erst ${num(pool.days, 0)} T` : '–'),
        stat('Gebühren/Tag', compactUsd(feesPerDay(pool))),
        stat('Volumen/TVL', pool.volumeUsd1d && pool.tvlUsd ? `${num(pool.volumeUsd1d / pool.tvlUsd, 2)}×` : '–'),
      ),
      h('div', { class: 'pool-tags' }, ...badges),
      actions,
      h(
        'div',
        { class: 'pool-foot small muted' },
        'Quelle: ',
        h('button', { type: 'button', class: 'link', onclick: () => this.openPage(pool.url) }, SOURCE_NAMES[sources[0]!]),
        sources.length > 1 ? `, ${sources.slice(1).map((source) => SOURCE_NAMES[source]).join(', ')}` : '',
      ),
    ]);
    return h(
      'li',
      { class: `pool${isGamble(pool) ? ' gamble' : ''}`, 'data-key': pool.id },
      headButton(
        more.button,
        { class: 'pool-head' },
        h(
          'span',
          { class: 'pool-logos' },
          pairLogos(
            pairSymbols(pool.pair),
            'normal',
            pool.networkId,
            pool.tokens,
            // Solana's mints have no logo by address: Jupiter's, once warmPrices has asked for them
            pool.solana ? pool.tokens?.map((mint) => this.solanaView.positions.logoOf(mint)) : undefined,
          ),
          chainLogo ? inlineLogo(chainLogo, 'pool-chain') : null,
        ),
        h(
          'div',
          { class: 'pool-name' },
          h('div', { class: 'pool-pair' }, h('strong', {}, pool.pair), feeLabel ? h('span', { class: 'fee-pill' }, feeLabel) : null),
          h(
            'div',
            { class: 'pool-venue small muted' },
            inlineLogo(dexLogoUrl(pool.dex, pool.project), 'dex', pool.dex),
            // (both names whole: on a narrow phone the chain goes to a second line instead of ending in dots)
            h('span', { class: 'pool-venue-text in-parts' }, h('span', {}, `${pool.bot ? dexInfo(pool.bot).name : pool.dex} · `), h('span', {}, pool.chain)),
          ),
        ),
        h(
          'div',
          { class: 'pool-apr' },
          h('span', { class: 'small muted' }, 'Pool-Schnitt'),
          h('strong', { class: emptied ? 'gone' : 'good' }, emptied ? h('s', { 'aria-label': `${percent(apr)}, gilt nicht mehr` }, percent(apr)) : percent(apr)),
          // (the head of the list names the window; said here where this pool's number is another)
          emptied
            ? h('span', { class: 'small muted' }, shown === window ? 'gilt nicht mehr' : `APR ${WINDOW_NAMES[shown]}, gilt nicht mehr`)
            : pool.narrowReward !== undefined && !gauge
              ? h('span', { class: 'small muted' }, `ohne ${dex?.farming ?? 'Rewards'}`)
              : shown !== window
                ? h('span', { class: 'small muted' }, `APR ${WINDOW_NAMES[shown]}`)
                : null,
          // (no mean yet: how long there is data, or nothing)
          shown === '30d' || (!distorted && steady === undefined && !pool.days)
            ? null
            : h('span', { class: 'small muted pool-mean' }, distorted ? h('s', {}, `Ø 30 T ${percent(pool.apyMean30d!)}`) : steady !== undefined ? `Ø 30 T ${percent(steady)}` : `erst ${num(pool.days!, 0)} T Daten`),
        ),
      ),
      // what costs money or is no longer true stays in sight, whether the pool is opened or not
      ...feeStrips({ hook, transferFee, solana: pool.solana, unchecked, falseDollars: noDollars }),
      pool.shut ? h('p', { class: 'small warning pool-note pool-warned' }, `${pool.shut} Die App zahlt dort nicht ein.`) : null,
      check && emptied
        ? h('p', { class: 'small pool-check warning' }, glue(`Fast leer: Im Pool liegen nur noch ${dollars(pool.tvlUsd)} statt ${dollars(check.countedUsd)}. Das Geld, das die ${percent(check.countedApy)} verdient hat, ist abgezogen.`))
        : null,
      isGamble(pool) || distorted
        ? h('p', { class: 'small warning pool-note' }, isGamble(pool) ? 'Gamble: sehr hohes Risiko, die APR kann morgen weg sein' : 'Ø 30 Tage verzerrt, zählt nicht')
        : null,
      more.body,
      // the closed card: what a position gets by its range (the opened one has the table instead, see the CSS)
      rangeStrip(this.rangeAprsOf(pool), FINDER_RANGES, pool.tvlUsd, earnsText(pool)),
    );
  }

  /** APY and TVL of a pool or vault over time, from DefiLlama; the action opens its page there (with the wallet). */
  private historyDialog(id: string, title: string, url: string): void {
    const body = h('div', { class: 'history-body' }, h('p', { class: 'muted' }, 'Lade den Verlauf von DefiLlama …'));
    this.openDialog(title, [body], 'Auf DefiLlama', () => {
      this.openPage(url);
      return true;
    });
    this.poolDetails.history(id).then(
      (points) => body.replaceChildren(points.length ? historyView(points) : h('p', { class: 'muted' }, 'DefiLlama hat für diesen Pool keinen Verlauf.')),
      (error: unknown) => body.replaceChildren(h('p', { class: 'error' }, `Verlauf nicht geladen: ${error instanceof Error ? error.message : String(error)}`)),
    );
  }

  /** All positions in short: tap one to see it in the tab "Positionen". */
  private positionsSummary(status: EngineStatus): HTMLElement {
    const onSolana = this.solanaView.summaryRows((id) => this.showTab('positionen', `slot-${id}`));
    const any = status.slots.length > 0 || onSolana.length > 0;
    const total = walletHoldings(status).usd + this.solanaView.positions.totalUsd();
    const card = h(
      'section',
      { class: 'card positions-card' },
      cardHead('Positionen', any ? (total > 0 ? money(total) : '') : '', any ? () => this.showTab('positionen') : undefined, 'Alle Positionen ansehen'),
    );
    if (!any) {
      card.appendChild(
        h(
          'p',
          { class: 'small muted' },
          this.isWeb()
            ? 'Noch keine Position. Was du mit dieser Wallet woanders angelegt hast (z. B. in der Android-App), kommt von selbst dazu; sonst lege eine unter „Finden“ an („Im Bot anlegen“).'
            : 'Noch keine Position. Lege eine unter „Finden“ an („Im Bot anlegen“) oder auf der Seite eines DEX (oben „Browser“). Was du mit dieser Wallet auf einem anderen Gerät angelegt hast, kommt von selbst dazu.',
        ),
      );
      card.append(this.searchAllButton(), this.compareLine(status));
      return card;
    }
    for (const slot of status.slots) {
      const view = slot.bot?.position;
      // before the position is read again (after a start of the app): its last value known
      const value =
        view?.totalValue !== undefined && view.unit ? money(view.totalValue, view.unit) : slot.result && !view ? money(slot.result.value, slot.result.unit) : '–';
      card.appendChild(
        summaryRow({
          ...pairHead(slot, 'small'),
          state: stateOf(slot),
          mode: MODE_LABELS[slot.settings.mode],
          range: view ? rangeOfView(view) : undefined,
          value,
          result: gainLine(slot.result, 'summary-pnl'),
          onOpen: () => this.showTab('positionen', `slot-${slot.id}`),
        }),
      );
    }
    for (const row of onSolana) card.appendChild(row);
    const open = openTotal(status, this.solanaView.openEarnings());
    if (open !== undefined) {
      card.appendChild(h('div', { class: 'open-total' }, icon('gift'), h('span', {}, 'Offene Erträge, noch nicht ausgezahlt'), h('strong', {}, money(open))));
    }
    card.appendChild(this.compareLine(status));
    return card;
  }

  /** "Anlegen" on the tab Positionen: the ways to a position. */
  private newPositionMenu(): void {
    const go = (run: () => void) => () => {
      this.closeDialog(false);
      run();
    };
    this.openPicker('Position anlegen', [
      navRow('search', 'Neue Position', 'Pool suchen und dort einzahlen', 'Pool für eine neue Position suchen', go(() => {
        this.finderMode = 'pools';
        this.showTab('pools');
      })),
      navRow('plus', 'Vorhandene hinzufügen', 'mit ihrer Nummer, auf der Seite ihres DEX', 'Vorhandene Position hinzufügen', go(() => this.showTab('dexe', 'position-hinzufuegen'))),
      navRow('refresh', 'In der Wallet suchen', 'alle Chains, auch gestakte Positionen', 'Positionen der Wallet suchen', go(() => void this.compareWithWallet(true))),
    ]);
  }

  /** Rebalances and compounds of all positions, also of ended ones, newest first. */
  private historyEntries(status: EngineStatus): { at: number; line: () => HTMLElement }[] {
    const all: HistoryItem[] = [];
    for (const slot of status.slots) {
      const pair = slot.pair?.symbols.join('/');
      for (const entry of slot.history) all.push({ pair, chainName: slot.chainName, entry });
    }
    for (const ended of status.ended) {
      for (const entry of ended.history) all.push({ pair: ended.pair, chainName: ended.chainName, entry, ended: true });
    }
    return [...all.map((item) => ({ at: item.entry.at, line: () => this.historyLine(item) })), ...this.solanaView.historyLines()].sort((a, b) => b.at - a.at);
  }

  private historyLine({ pair: pairName, chainName, entry, ended }: HistoryItem): HTMLElement {
    const kind = entry.staking ? 'stake' : entry.kind;
    const sign: IconName = entry.staking ? (entry.staking === 'gestaked' ? 'lock' : 'unlock') : HISTORY_ICONS[entry.kind];
    const ids = entry.kind === 'rebalance' ? `#${positionLabel(entry.oldTokenId)} → #${positionLabel(entry.newTokenId)}` : `#${positionLabel(entry.newTokenId)}`;
    const range = entry.kind === 'rebalance' && entry.priceLower !== undefined ? `${price(entry.priceLower)}\u00a0–\u00a0${price(entry.priceUpper)}` : '';
    return eventLine({
      icon: sign,
      kind,
      title: [`${operationLabel(entry)}${entry.manual && !entry.staking ? ' (von Hand)' : ''}`],
      sub: [dotted([pairName, ids, chainName, range, entry.elsewhere ? 'außerhalb dieser App' : '', ended ? 'beendet' : ''])],
      when: dateTime(entry.at),
    });
  }

  /** The last things that happened, on the overview: transactions of the wallet and what the bot did, by time. */
  private recentCard(status: EngineStatus): HTMLElement | null {
    const list = this.history.list();
    // (what still waits stays in sight, with its buttons)
    const waiting = list.filter((tx) => tx.status === 'pending');
    const entries = [...list.map((tx) => ({ at: tx.at, line: () => this.txRow(tx, this.history) })), ...this.historyEntries(status)].sort((a, b) => b.at - a.at).slice(0, RECENT_SHOWN);
    const older = waiting.filter((tx) => !entries.some((entry) => entry.at === tx.at)).slice(0, RECENT_SHOWN);
    if (!entries.length) return null;
    return h(
      'section',
      { class: 'card recent-card' },
      cardHead('Zuletzt', 'Ganzer Verlauf', () => this.showTab('verlauf'), 'Ganzer Verlauf'),
      h('ul', { class: 'events' }, ...entries.map((entry) => entry.line()), ...older.map((tx) => this.txRow(tx, this.history))),
    );
  }

  /** The transactions of the wallet, on the page "Verlauf". */
  private transactionsCard(): HTMLElement | null {
    if (!this.history.list().length) return null;
    return h('section', { class: 'card transactions-card' }, h('h2', {}, 'Transaktionen'), this.walletHistoryList());
  }

  private historyCard(status: EngineStatus): HTMLElement {
    const entries = this.historyEntries(status);
    return h(
      'section',
      { class: 'card history-card' },
      h('h2', {}, 'Rebalances und Compounds'),
      entries.length
        ? h('ul', { class: 'events' }, ...entries.slice(0, 100).map((item) => item.line()))
        : h(
            'p',
            { class: 'small muted' },
            'Noch keine. Sobald der Bot eine Position rebalanced oder compoundet, steht es hier, und du bekommst eine Benachrichtigung aufs Handy.',
          ),
    );
  }

  /** Overview: payouts of positions that wait for their swap into the chosen token (zap out). */
  private zapNotice(): HTMLElement | null {
    const jobs = this.zaps.list();
    if (!jobs.length) return null;
    const lines = jobs.map((job) => {
      const open = job.tokens.filter((token) => !token.done).map((token) => token.symbol);
      const target = job.to === 'native' ? (chainInfo(job.chainId)?.gasSymbol ?? 'ETH') : this.symbolOn(job.chainId, job.to);
      return `${job.position}: ${open.join(', ') || 'fertig'} → ${target}`;
    });
    return h(
      'section',
      { class: 'card notice-card zap-notice' },
      h('span', { class: 'tx-icon', 'aria-hidden': 'true' }, icon('swap')),
      h(
        'span',
        {},
        h('strong', {}, 'Tausch der Auszahlung läuft'),
        h('span', { class: 'small muted' }, ` ${lines.join(' · ')}. Die App tauscht über den besten Weg, sobald die Position fertig ist.`),
      ),
    );
  }

  /**
   * Web app, overview: an operation runs. iOS stops the app as soon as it leaves the front, and the operation waits
   * (its tokens out of the position) until the app is opened again.
   */
  private operationNotice(status: EngineStatus): HTMLElement | null {
    if (!this.isWeb()) return null;
    const open = status.slots.filter((slot) => slot.bot?.rebalance);
    if (!open.length) return null;
    const what = open.map((slot) => `${runningLabel(slot.bot!.rebalance!)} ${pairName(slot)}`).join(', ');
    return h(
      'section',
      { class: 'card notice-card operation-notice', role: 'status' },
      h('span', { class: 'tx-icon', 'aria-hidden': 'true' }, icon('rebalance')),
      h(
        'span',
        {},
        h('strong', {}, `${what} läuft: App bitte offen lassen`),
        h(
          'span',
          { class: 'small muted' },
          ' Auf dem iPhone hält iOS die App an, sobald eine andere App vorne ist oder der Bildschirm gesperrt wird. Dann geht es erst ' +
            'weiter, wenn du sie wieder öffnest. Der Bildschirm bleibt an, bis alles fertig ist (meist 1–2 Minuten).',
        ),
      ),
    );
  }

  /** Overview: savings plans whose free money does not reach their next buy. */
  private botShortNotice(): HTMLElement | null {
    const short = this.botsView.shortPlans();
    if (!short.length) return null;
    const first = short[0]!;
    const symbol = first.state.funds!.symbol;
    return h(
      'section',
      { class: 'card notice-card bots-short-notice' },
      h('span', { class: 'tx-icon', 'aria-hidden': 'true' }, icon('sprout')),
      h(
        'span',
        {},
        short.length === 1
          ? `Sparplan: zu wenig ${symbol} für den nächsten Kauf${first.state.nextAt ? ` am ${exactWhenText(first.state.nextAt)}` : ''}. Fülle nach, sonst lässt er ihn aus.`
          : `${short.length} Sparpläne haben zu wenig Guthaben für ihren nächsten Kauf.`,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'small-button',
          onclick: () => {
            this.showTab('bots');
            if (short.length === 1) this.botsView.show(first.bot.id);
          },
        },
        'Ansehen',
      ),
    );
  }

  /** Overview: proposals of bots that wait for the user (mode "Vorher fragen"). */
  private botProposalsNotice(): HTMLElement | null {
    const count = this.botsView.proposalCount();
    if (!count) return null;
    return h(
      'section',
      { class: 'card notice-card bots-notice' },
      h('span', { class: 'tx-icon', 'aria-hidden': 'true' }, icon('bot')),
      h('span', {}, count === 1 ? 'Ein Bot wartet auf deine Bestätigung.' : `${count} Bots warten auf deine Bestätigung.`),
      h(
        'button',
        {
          type: 'button',
          class: 'small-button',
          onclick: () => {
            // (the proposals stand on top of the list, not on the page of a bot that was open)
            this.botsView.leave();
            this.showTab('bots');
          },
        },
        'Ansehen',
      ),
    );
  }

  /** Without notifications the user does not learn that a position was rebalanced. */
  private notificationCard(): HTMLElement | null {
    const background = this.hooks.platform.backgroundStatus();
    if (!background || background.notifications) return null;
    if (background.web && !background.notificationsPossible) {
      // iPhone in Safari: notifications (and lasting storage) only for the app on the home screen
      return h(
        'section',
        { class: 'card warn-card web-install' },
        h('h2', {}, 'Zum Home-Bildschirm hinzufügen'),
        h(
          'p',
          { class: 'small' },
          'Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“, und öffne Conan Money über das neue Symbol. Nur dort gibt es Benachrichtigungen, und die Daten bleiben dauerhaft gespeichert.',
        ),
      );
    }
    return h(
      'section',
      { class: 'card warn-card' },
      h('h2', {}, 'Benachrichtigungen sind aus'),
      h(
        'p',
        { class: 'small' },
        'Ohne sie erfährst du nicht, wenn der Bot rebalanced, compoundet oder ein Problem hat.',
      ),
      h('button', { type: 'button', class: 'primary', onclick: () => this.hooks.platform.requestNotifications() }, 'Benachrichtigungen erlauben'),
    );
  }

  /** Once per run, when the bot starts to act: the system question for notifications (or their settings). */
  private askNotifications(): void {
    const background = this.hooks.platform.backgroundStatus();
    if (!background || background.notifications || this.notificationsAsked) return;
    this.notificationsAsked = true;
    this.hooks.platform.requestNotifications();
  }

  /** Tab "Einstellungen": bot and Telegram, networks, app version and updates, wallet. */
  private settingsCards(status: EngineStatus, update: UpdateStatus | undefined): HTMLElement[] {
    const settings = this.hooks.settings;
    const removeWallet = h('button', { type: 'button', class: 'danger' }, 'Wallet entfernen');
    removeWallet.addEventListener('click', () => {
      const open = this.engine?.rebalanceOpen() || this.solanaView.positions.busy();
      const others = this.accounts.list().length - 1;
      this.confirm(
        'Wallet aus der App entfernen?',
        `Der Schlüssel wird von diesem ${this.isWeb() ? 'Gerät' : 'Handy'} gelöscht${this.solanaView.address ? ' (auch der Solana-Schlüssel)' : ''} und alle Positionen werden aus der App entfernt. Positionen und Guthaben auf der Chain bleiben, wie sie sind.` +
          (others > 0 ? ` Auch ${others === 1 ? 'das weitere Konto verschwindet' : `die ${others} weiteren Konten verschwinden`} aus der App.` : '') +
          (this.accounts.hasPhrase() ? ' Ohne deine zwölf Wörter auf Papier kommt danach niemand mehr an das Geld.' : '') +
          (open ? ' Achtung: Gerade läuft ein Rebalance oder Compound. Was schon abgezogen ist, bleibt dann in der Wallet, bis du es selbst wieder einzahlst.' : ''),
        'Entfernen',
        async () => {
          if (!(await this.authenticate('Wallet entfernen'))) return;
          const done = this.leaving('Wallet wird entfernt …', 'Lass die App offen, bis sie neu startet: Erst dann ist der Schlüssel gelöscht.');
          try {
            // (the other sides are told if they can be reached; the wallet does not wait for them)
            await Promise.race([this.walletConnect?.clear().catch(() => undefined), sleep(3000)]);
            await this.hooks.removeWallet();
            this.accountsView.forgetAll();
            this.browserView.clear();
            this.incoming.clear();
            this.history.clear();
            this.ledger.clear();
            this.approvalNotes.clear();
            this.hooks.platform.storage.remove(REPORT_KEY);
            this.hooks.platform.storage.remove(BACKUP_AT_KEY);
            this.worth = undefined;
            this.hooks.platform.storage.remove(WORTH_KEY);
            this.hooks.platform.storage.remove(WALLET_CHAINS_KEY);
            this.vaultView.clear();
            this.bots.clearAll();
            this.zaps.clear();
            this.merkl.clear();
            this.solanaView.positions.clear();
            this.pegWatch.clear();
            this.hooks.platform.storage.remove(TAX_KEY);
            // Whatever still runs for this wallet (a search, a reading) must reach neither the storage nor the next wallet:
            // the page starts anew, as after the installation.
            const { storage } = this.hooks.platform;
            storage.set(RESTART_NOTE_KEY, 'Wallet entfernt.');
            storage.set = () => undefined;
            storage.remove = () => undefined;
            this.hooks.platform.restart();
          } catch (error) {
            done();
            this.toast(errorText(error), true);
          }
        },
      );
    });
    const checked = update?.checkedAt ? ` · geprüft ${dateTime(update.checkedAt)}` : '';
    return [
      h(
        'section',
        { class: 'card list-card' },
        navRow(
          'bot',
          'Bot und Telegram',
          `Prüft alle ${num(settings.intervalSeconds, 0)} s · ${settings.maxRebalancesPerDay ? `höchstens ${settings.maxRebalancesPerDay}` : 'beliebig viele'} Rebalances in 24 h · Telegram ${
            settings.telegramToken && settings.telegramChatId ? 'an' : 'aus'
          }`,
          'Bot und Telegram einstellen',
          () => this.settingsDialog(),
        ),
        navRow(
          'network',
          'Netzwerke',
          'RPC-URL und höchste Gasgebühr je Chain. Eine eigene RPC-URL ist zuverlässiger.',
          'Netzwerke einstellen',
          () => this.networksDialog(),
        ),
        navRow(
          'bridge',
          'Bridge (Relay)',
          !settings.relayApiKey
            ? 'Ohne API-Schlüssel (gedrosselt, ab Februar 2027 nötig)'
            : this.relay.keyProblem
              ? 'Relay nimmt den gespeicherten API-Schlüssel nicht an'
              : 'API-Schlüssel gespeichert',
          'Bridge einstellen',
          () => this.relayDialog(),
        ),
        this.jupiter
          ? navRow(
              'swap',
              'Jupiter (Solana)',
              settings.jupiterApiKey
                ? this.jupiter.keyProblem
                  ? 'Jupiter nimmt den gespeicherten API-Schlüssel nicht an'
                  : 'API-Schlüssel gespeichert'
                : this.jupiter.liteClosed
                  ? 'Ohne API-Schlüssel (gedrosselt, bitte einen eintragen)'
                  : 'Ohne API-Schlüssel (geht noch, der freie Zugang wird abgeschaltet)',
              'Jupiter einstellen',
              () => this.jupiterDialog(),
            )
          : null,
        this.browserView.exists
          ? navRow('globe', 'Wallet-Browser', `Beim Schließen alles löschen, Seiten mit Wallet${this.browserView.sites.all().length ? ` (${this.browserView.sites.all().length} selbst erlaubt)` : ''}`, 'Wallet-Browser einstellen', () => this.browserView.settingsDialog())
          : null,
        navRow('book', 'Adressbuch', this.contactsText(), 'Adressbuch öffnen', () => this.sendView.contactsDialog()),
        ...this.tools.rows(),
      ),
      h(
        'section',
        { class: 'card' },
        h(
          'div',
          { class: 'card-head' },
          h('h2', {}, 'App'),
          h('span', { class: 'small muted' }, `Version ${this.hooks.platform.appVersion()}`),
        ),
        this.currencyRow(),
        h(
          'p',
          { class: 'small muted' },
          `${update?.available ? `Version ${update.latestName ?? ''} ist da` : 'Updates kommen von GitHub'}${checked}`,
        ),
        update
          ? h(
              'div',
              { class: 'actions' },
              update.available
                ? h('button', { type: 'button', class: 'primary', onclick: () => this.showTab('start') }, 'Zum Update')
                : null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'secondary',
                  disabled: update.state !== 'idle' && update.state !== 'permission',
                  onclick: () => {
                    this.checkingUpdate = true;
                    this.hooks.platform.updateCheck();
                    this.toast('Suche nach Updates …');
                  },
                },
                update.state === 'checking' ? 'Suche …' : 'Nach Updates suchen',
              ),
            )
          : null,
      ),
      h(
        'section',
        { class: 'card' },
        h('h2', {}, 'Wallet'),
        h(
          'button',
          {
            type: 'button',
            class: 'address-row',
            title: 'Adresse kopieren',
            onclick: () => {
              this.hooks.platform.copyText(status.address);
              this.toast('Adresse kopiert.');
            },
          },
          h('span', { class: 'mono' }, status.address),
          icon('copy'),
        ),
        h(
          'p',
          { class: 'small muted' },
          `Tippen kopiert die Adresse. Der Schlüssel liegt verschlüsselt ${this.isWeb() ? 'im Tresor (Passwort oder Face ID / Touch ID)' : 'im Android-Keystore'}; anzeigen lässt er sich nur mit Fingerabdruck, PIN oder Passwort.`,
        ),
        navRow('users', 'Konten', this.accountsText(), 'Konten öffnen', () => this.accountsView.listDialog()),
        h('div', { class: 'actions' }, removeWallet),
      ),
    ];
  }

  // ---------------------------------------------------------------- wallet: balances, receive, send

  private balancesSignature(): unknown {
    const b = this.balances;
    return [this.balancesLoading, this.balancesFailedAt > 0, b?.updatedAt, b?.tokens.length];
  }

  /** Chains the wallet held something on when they were last read. */
  private savedWalletChains(): string[] {
    try {
      const list = JSON.parse(this.hooks.platform.storage.get(WALLET_CHAINS_KEY) ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  /** Reads the balances again if they are older than `maxAgeMs` (only while the overview is on the screen). */
  private loadBalances(maxAgeMs = 120_000, chains?: string[]): void {
    const engine = this.engine;
    // (asked for right after a transfer or swap: the reading on its way may still show what was there before)
    if (this.balancesLoading && maxAgeMs === 0) this.balancesAgain = true;
    if (!engine || this.balancesLoading || this.hidden()) return;
    const status = engine.status();
    for (const id of [...status.chains.map((chain) => chain.id), ...this.savedWalletChains()]) this.walletChains.add(id);
    const extra = this.positionTokens();
    const ids = (chains ?? [...this.walletChains]).filter((id) => knownChainIds(this.hooks.settings).includes(id));
    const key = JSON.stringify([ids, [...extra.entries()].map(([id, list]) => [id, [...new Set(list)].sort()]).sort()]);
    if (!chains && this.balances && key === this.balancesKey && Date.now() - this.balances.updatedAt < maxAgeMs) return;
    // drawing the page asks for them: without a network every failure would draw it again at once, many times a second
    if (!chains && maxAgeMs > 0 && Date.now() - this.balancesFailedAt < LOAD_RETRY_MS) return;
    this.balancesKey = key;
    this.balancesLoading = true;
    this.update();
    void this.wallet
      .balances(ids, extra)
      .then((balances) => {
        for (const token of balances.tokens) this.walletChains.add(token.chainId);
        // a chain with money on it is read after the next start too: its money would be missing in the total
        const filled = new Set(balances.tokens.filter((token) => token.amount > 0n).map((token) => token.chainId));
        const kept = this.savedWalletChains();
        const next = [...new Set([...kept.filter((id) => !balances.read.includes(id)), ...filled])].sort();
        if (next.join() !== kept.join()) this.hooks.platform.storage.set(WALLET_CHAINS_KEY, JSON.stringify(next));
        this.balances = balances;
        this.balancesFailedAt = 0;
        this.engine?.priceEndedGas((chainId) => {
          const coin = balances.tokens.find((token) => token.chainId === chainId && !token.address);
          // (a price of now, no old one)
          return coin?.usd !== undefined && coin.pricedAt === undefined && coin.amount > 0n ? coin.usd / (Number(coin.amount) / 10 ** coin.decimals) : undefined;
        });
      })
      .catch((error) => {
        // told once, not at every try while the network is away
        if (!this.balancesFailedAt) this.toast(`Guthaben: ${errorText(error)}`, true);
        this.balancesFailedAt = Date.now();
      })
      .finally(() => {
        this.balancesLoading = false;
        // (drawn where a page shows them, balancesSignature)
        this.update();
        void this.lookForMoney();
        if (this.balancesAgain) {
          this.balancesAgain = false;
          this.loadBalances(0);
        }
      });
  }

  private walletCard(status: EngineStatus): HTMLElement {
    setTimeout(() => this.loadBalances(), 0);
    const balances = this.balances;
    const failed = !balances && this.balancesFailedAt > 0;
    // "…" only for the first reading; one that failed says so
    const unread = failed ? '–' : '…';
    const state = this.balancesLoading ? 'liest …' : balances ? `Stand ${time(balances.updatedAt)}${balances.pricedAt !== undefined ? `, Kurse von ${time(balances.pricedAt)}` : ''}` : failed ? 'nicht lesbar, neuer Versuch läuft' : '';
    // the positions belong to the wallet too: their tokens, open fees and rewards, staked or not
    const holdings = walletHoldings(status);
    const solanaUsd = this.solanaView.totalUsd();
    const inWallet = balances && shownTotal(balances, (token) => this.hiddenTokens.has(token));
    const besides = holdings.usd + this.vaultView.holdingsUsd() + (solanaUsd ?? 0) + (this.hyperCore.totalUsd() ?? 0);
    const total = balances ? balances.totalUsd + besides : undefined;
    // (tokens without any price and nothing else: "0,00 $" would be wrong)
    const nothingPriced = inWallet !== undefined && inWallet.usd === undefined && !(besides > 0);
    this.recordWorth(status, holdings.rows);
    const [value, unit] = splitMoney(nothingPriced ? '–' : total !== undefined ? money(total) : unread);
    return h(
      'section',
      { class: 'wallet-card' },
      h('div', { class: 'wallet-head' }, h('span', { class: 'label' }, 'Gesamtguthaben'), h('span', { class: 'small muted' }, state)),
      h('button', { type: 'button', class: `wallet-total${value.length > 10 ? ' long' : ''}`, 'aria-label': 'Gesamtguthaben aufteilen', onclick: () => this.splitDialog(status) }, value, unit ? h('span', { class: 'wallet-unit' }, unit) : null, icon('chevron')),
      inWallet?.without.length ? h('p', { class: 'small muted wallet-without' }, withoutText(inWallet.without)) : null,
      balances && this.solanaView.unpriced ? h('p', { class: 'small warning' }, 'Ohne das Solana-Wallet: Dessen Kurse sind gerade nicht lesbar.') : null,
      this.worthBox(),
      h(
        'div',
        { class: 'quick-actions' },
        quickButton('down', 'Empfangen', () => this.chooseWallet('Empfangen', () => this.receiveDialog(status.address), () => this.solanaView.receiveDialog())),
        quickButton('up', 'Senden', () => this.chooseWallet('Senden', () => void this.sendWhenRead(), () => void this.sendWhenRead(undefined, true))),
        canScan() ? quickButton('scan', 'Scannen', () => this.scan((text) => this.openScanned(readLink(text)))) : quickButton('swap', 'Tauschen', () => this.openSwapTab('swap')),
        quickButton('globe', 'Browser', () => this.browserView.home()),
      ),
    );
  }

  /** Receiving and sending are not the same on Solana: with a wallet there, which one is meant comes first. */
  private chooseWallet(title: string, evm: () => void, solana: () => void): void {
    if (!this.solanaView.address) {
      evm();
      return;
    }
    const go = (run: () => void) => () => {
      this.closeDialog(false);
      run();
    };
    const [verb, where] = title === 'Senden' ? ['Von', 'Guthaben'] : ['Auf', 'Adresse'];
    this.openPicker(title, [
      navRow('wallet', 'EVM-Chains', `${verb} Base, Ethereum, Arbitrum und den anderen: eine ${where === 'Adresse' ? 'Adresse' : 'Wallet'} für alle`, `${title} auf den EVM-Chains`, go(evm)),
      navRow('network', 'Solana', `${verb} Solana: eigene ${where === 'Adresse' ? 'Adresse' : 'Wallet'}, SOL und Solana-Token`, `${title} auf Solana`, go(solana)),
    ]);
  }

  /** What the total is made of. */
  private splitDialog(status: EngineStatus): void {
    const balances = this.balances;
    const holdings = walletHoldings(status);
    const inWallet = balances && shownTotal(balances, (token) => this.hiddenTokens.has(token));
    const solana = this.solanaView.totalUsd();
    const inPositions = this.solanaView.positions.totalUsd();
    const core = this.hyperCore.totalUsd();
    const vaults = this.vaultView.holdings().length;
    const part = (label: string, value: number | undefined, sub?: string) =>
      h('div', { class: 'split-part' }, h('span', {}, label, sub ? h('span', { class: 'small muted' }, sub) : null), h('strong', {}, value === undefined ? '–' : money(value)));
    this.openPicker('Gesamtguthaben', [
      h(
        'div',
        { class: 'wallet-split' },
        part('Wallet', inWallet?.usd, 'Token auf den EVM-Chains'),
        solana !== undefined ? part('Solana', solana - inPositions, 'Token im Solana-Wallet') : null,
        core !== undefined && core > 0 ? part('HyperCore', core, 'Spot, Perps und Vaults auf Hyperliquid') : null,
        holdings.rows.length || inPositions > 0 ? part('Positionen', holdings.usd + inPositions, holdings.stakedUsd > 0 ? `davon gestakt ${money(holdings.stakedUsd)}` : undefined) : null,
        vaults ? part('Vaults', this.vaultView.holdingsUsd(), vaults === 1 ? '1 Vault' : `${vaults} Vaults`) : null,
      ),
      inWallet?.without.length ? h('p', { class: 'small muted' }, withoutText(inWallet.without)) : null,
      h('p', { class: 'small muted' }, 'Offene Gebühren und Rewards der Positionen zählen mit. Der Rest, den der Bot für eine Position im Wallet hält, steht bei den Token.'),
    ]);
  }

  /** The tokens of all chains in one list, the most valuable first. */
  private tokensCard(): HTMLElement {
    const balances = this.balances;
    const tokens: HomeToken[] = [];
    for (const token of balances?.tokens ?? []) {
      if (this.hiddenTokens.has(token)) continue;
      // what of it the bots keep for themselves (locked for the other bots, not for the user)
      const kept = token.address ? this.bots.walletReserved(token.chainId, token.address, token.decimals) : undefined;
      const keptAmount = kept && kept.amount > 0n ? (kept.amount < token.amount ? kept.amount : token.amount) : 0n;
      tokens.push({
        symbol: token.symbol,
        place: chainLabel(token.chainId),
        amount: Number(token.amount) / 10 ** token.decimals,
        usd: token.usd,
        coin: sameCoin(token),
        kept: keptAmount > 0n ? `${formatAmount(keptAmount, token.decimals)} für ${kept!.bots.join(', ')}` : undefined,
        avatar: (badge) => tokenAvatar(token.symbol, token.chainId, token.address, undefined, badge),
        open: () => this.tokenView.open(this.purse(), token),
        key: `${token.chainId}:${token.address?.toLowerCase() ?? 'gas'}`,
      });
    }
    tokens.push(...this.hyperCore.walletItems(), ...this.solanaView.homeTokens());
    const rows = homeRows(tokens);
    const usd = rowsUsd(rows);
    return h(
      'section',
      { class: 'card tokens-card' },
      cardHead('Token', usd !== undefined ? money(usd) : ''),
      balances && !rows.length && !this.balancesLoading
        ? h('p', { class: 'small muted' }, 'Kein Guthaben auf den gelesenen Chains.')
        : h('ul', { class: 'wallet-tokens' }, ...rows.map((row) => homeRow(row, (chosen) => this.coinDialog(chosen)))),
      this.hyperCore.blocksLine(),
      balances?.failed.length ? h('p', { class: 'small warning' }, `Nicht erreichbar: ${balances.failed.join(', ')}`) : null,
      h(
        'div',
        { class: 'token-foot' },
        h(
          'button',
          {
            type: 'button',
            class: 'link small wallet-more',
            disabled: this.balancesLoading,
            onclick: () => this.loadBalances(0, knownChainIds(this.hooks.settings)),
          },
          'Alle Chains lesen',
        ),
        this.tokenLinks(this.purse()),
      ),
    );
  }

  /** A coin on several chains: how much of it is where. */
  private coinDialog(row: HomeRow): void {
    this.openPicker(row.tokens[0]!.symbol, [
      h('ul', { class: 'wallet-tokens coin-places' }, ...row.tokens.map((token) => homeRow({ tokens: [token], amount: token.amount, usd: token.usd }, () => undefined))),
      h('p', { class: 'small muted' }, 'Jede Chain hat ihr eigenes Guthaben. Von einer zur anderen geht es mit der Bridge im Reiter Swap.'),
    ]);
  }

  /** What lies in vaults, with its worth. */
  private vaultsCard(): HTMLElement | null {
    const vaults = this.vaultView.holdings();
    if (!vaults.length) return null;
    const open = () => {
      this.finderMode = 'vaults';
      this.showTab('pools');
    };
    return h(
      'section',
      { class: 'card vaults-card' },
      cardHead('Vaults', this.vaultView.holdingsText(), open, 'Meine Vaults ansehen'),
      h(
        'ul',
        { class: 'wallet-tokens' },
        ...vaults.map(({ vault, assets, usd, error }) =>
          h(
            'li',
            { class: 'wallet-token wallet-vault opens', role: 'button', 'aria-label': `Vault ${vault.name}`, onclick: open },
            tokenAvatar(vault.assetSymbol, vault.chainId, vault.asset),
            h('span', { class: 'wallet-symbol' }, h('strong', {}, vault.name), h('span', { class: 'small muted' }, `${vault.protocol} · ${chainLabel(vault.chainId)}`)),
            h(
              'span',
              { class: 'wallet-values' },
              h('span', { class: 'wallet-usd' }, error || usd === undefined ? '–' : money(usd)),
              h('span', { class: 'wallet-amount small muted' }, error ? 'nicht lesbar' : `${formatAmount(assets, vault.assetDecimals)} ${vault.assetSymbol}`),
            ),
          ),
        ),
      ),
    );
  }

  /** Adds what the wallet owns now to its history, once for every new reading of the balances. */
  private recordWorth(status: EngineStatus, rows: ReturnType<typeof walletHoldings>['rows']): void {
    const balances = this.balances;
    const solana = this.solanaView.worthTokens();
    // while something is under way its tokens are in the wallet or nowhere: the next reading after it counts
    if (this.trading || this.engine?.rebalanceOpen() || this.solanaView.positions.busy()) {
      this.worthHeldAt = Date.now();
      return;
    }
    if (!balances || this.balancesLoading) return;
    const readAt = Math.max(balances.updatedAt, solana?.at ?? 0);
    if (balances.updatedAt <= this.worthHeldAt || (solana && solana.at <= this.worthHeldAt) || readAt <= this.worthReadAt) return;
    const before = (this.worth ??= parseWorth(this.hooks.platform.storage.get(WORTH_KEY)));
    const now = this.worthNow(status, rows, before?.look.at);
    const gaps =
      balances.failed.length > 0 ||
      now.positions.some((entry) => entry.value === undefined) ||
      (this.solanaView.address !== undefined && !solana) ||
      (this.hyperCore.supported && !this.hyperCore.worth()) ||
      !this.vaultView.worthTokens();
    // the line begins with a complete look (what shows up later would look like money paid in), but it does not wait
    // for ever for something that never answers
    this.worthWaitsSince ??= Date.now();
    if (gaps && !before && Date.now() - this.worthWaitsSince < WORTH_WAIT_MS) return;
    this.worthReadAt = readAt;
    this.worth = addWorth(before, Date.now(), now);
    this.hooks.platform.storage.set(WORTH_KEY, JSON.stringify(this.worth));
  }

  /** Everything the wallet owns, from what was read last; what is missing here was not read. */
  private worthNow(status: EngineStatus, rows: ReturnType<typeof walletHoldings>['rows'], since: number | undefined): WorthNow {
    const tokens: WorthNow['tokens'] = {};
    for (const chainId of this.balances?.read ?? []) tokens[`evm:${chainId}`] = {};
    for (const token of this.balances?.tokens ?? []) {
      const amount = Number(token.amount) / 10 ** token.decimals;
      const list = tokens[`evm:${token.chainId}`];
      if (list) list[token.address?.toLowerCase() ?? 'gas'] = { amount, ...(token.usd !== undefined && amount > 0 ? { usd: token.usd / amount } : {}) };
    }
    const looked = this.balances?.looked;
    if (looked) {
      for (const [source, list] of Object.entries(tokens)) {
        const chainId = source.slice('evm:'.length);
        tokens[source] = withUnread(list, this.worth?.look.tokens[source], (token) => token === 'gas' || looked.answered.has(`${chainId}:${token}`));
      }
    }
    const solana = this.solanaView.worthTokens();
    if (solana) tokens.solana = solana.tokens;
    const vaults = this.vaultView.worthTokens();
    if (vaults) tokens.vaults = vaults;
    const core = this.hyperCore.worth();
    if (core) tokens.hypercore = core.tokens;
    const { positions: onSolana } = this.solanaView;
    const total = (result: PositionResult | undefined) => {
      const all = result?.unit === 'USD' ? result.pnl.find((entry) => entry.key === 'gesamt') : undefined;
      return all ? { result: all.amount, since: result!.since } : {};
    };
    const values = new Map(rows.map((row) => [row.slot.id, row.usd]));
    const positions = status.slots.map((slot) => {
      // read, but nothing of it is the wallet's any more: nothing left in it
      const gone = Boolean(slot.bot?.position) && !values.has(slot.id);
      return { id: slot.id, value: gone ? 0 : values.get(slot.id), ...total(slot.result) };
    });
    for (const slot of onSolana.list) positions.push({ id: slot.id, value: onSolana.worthUsd(slot.id), ...total(onSolana.result(slot)) });
    const ended = [
      ...status.ended.flatMap((entry) => (entry.result && entry.unit === 'USD' ? [{ id: entry.id, endedAt: entry.endedAt, result: entry.result.amount, since: entry.result.from }] : [])),
      ...onSolana.endedList.flatMap((entry) => {
        const result = entry.stats.unit === 'USD' ? finalResult(entry.stats) : undefined;
        return result ? [{ id: entry.id, endedAt: entry.endedAt, result: result.amount, since: result.from }] : [];
      }),
    ];
    // what the app itself did since the last look explains tokens that came for tokens that went
    const own = since === undefined ? [] : this.ledger.entries(since - 60_000, Date.now());
    const did = (...kinds: string[]) => own.some((entry) => kinds.some((kind) => entry.kind === kind || entry.kind === LEDGER_KINDS[kind]));
    return {
      tokens,
      accounts: core?.accounts ?? {},
      positions,
      ended,
      swapped: did('swap', 'swapReward', 'gasSwap', 'bridge', 'position', 'mint', 'increase', 'vault', 'withdraw'),
      claimed: did('claim'),
    };
  }

  /** The change of the total over a span with a small chart, under the total of the wallet card. */
  private worthBox(): HTMLElement | null {
    const history = (this.worth ??= parseWorth(this.hooks.platform.storage.get(WORTH_KEY)));
    const now = Date.now();
    const span = WORTH_SPANS.find((entry) => entry.label === this.worthSpan) ?? WORTH_SPANS[0]!;
    const change = worthChange(history, now, span.ms);
    if (!change) return h('p', { class: 'small muted worth-start' }, 'Gewinn und Verlust des Gesamtguthabens zählen ab jetzt; hier stehen sie nach dem nächsten Lesen. Ein- und Auszahlungen zählen nicht mit.');
    const cls = change.change > 0.005 ? 'good' : change.change < -0.005 ? 'bad' : '';
    // from when it really counts: the line may be younger than the span, or nothing was read right at its start
    const off = span.ms === undefined ? Infinity : Math.abs(now - span.ms - change.since) / span.ms;
    const since = off > 0.1 ? `seit ${relativeStart(change.since, now)}` : span.label;
    const paid = Math.abs(change.flow) >= 1;
    const spans = h('div', { class: 'segmented worth-spans', role: 'group', 'aria-label': 'Zeitraum des Verlaufs' });
    for (const entry of WORTH_SPANS) {
      spans.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: entry === span ? 'active' : '',
            'aria-label': `Verlauf ${entry.label}`,
            onclick: () => {
              this.worthSpan = entry.label;
              this.render(true);
            },
          },
          entry.label,
        ),
      );
    }
    return h(
      'div',
      { class: `worth ${cls}` },
      h(
        'div',
        { class: 'worth-line-top' },
        h('div', { class: 'worth-change' }, h('strong', {}, money(change.change, 'USD', true)), h('span', {}, `(${percent(change.share * 100, true)})`)),
        spans,
      ),
      // (the span chosen stands beside it; said again only where the record is younger)
      since === span.label ? null : h('p', { class: 'small muted worth-since' }, `Gewinn/Verlust ${since}`),
      paid
        ? h(
            'p',
            { class: 'small muted worth-flow' },
            `${change.flow > 0 ? 'Eingezahlt' : 'Ausgezahlt'} in dieser Zeit: ${money(Math.abs(change.flow))}. Das zählt nicht als ${change.flow > 0 ? 'Gewinn' : 'Verlust'}.`,
          )
        : null,
      sparkline(change.points),
    );
  }

  /** Tokens of the bot's account by chain, also such that are on no list: looked for on the further accounts too. */
  private knownTokens(): Map<string, string[]> {
    const tokens = new Map([...this.positionTokens()].map(([chainId, list]) => [chainId, [...list]]));
    for (const token of this.balances?.tokens ?? []) if (token.address) tokens.set(token.chainId, [...(tokens.get(token.chainId) ?? []), token.address]);
    return tokens;
  }

  /** Token addresses of the positions per chain (the wallet lists them, the swap offers them). */
  private positionTokens(): Map<string, string[]> {
    const extra = new Map<string, string[]>();
    for (const slot of this.engine?.status().slots ?? []) {
      const addresses = slot.bot?.position?.tokenAddresses;
      if (!addresses || !slot.chainId) continue;
      extra.set(slot.chainId, [...(extra.get(slot.chainId) ?? []), ...addresses]);
    }
    return extra;
  }

  private replaceDialog(tx: WalletTx, how: 'faster' | 'cancel', history: WalletHistory): void {
    const purse = this.purse();
    const faster = how === 'faster';
    this.confirm(
      faster ? 'Überweisung beschleunigen?' : 'Überweisung stoppen?',
      faster
        ? `„${tx.title}“ geht noch einmal mit höheren Gebühren hinaus. Bezahlt wird nur eine der beiden.`
        : `Ein leerer Auftrag nimmt den Platz von „${tx.title}“ ein. Kommt er zuerst in einen Block, bleibt dein Geld in der Wallet und du zahlst nur das Gas. Ist die Überweisung schneller, lässt sie sich nicht mehr aufhalten.`,
      faster ? 'Beschleunigen' : 'Überweisung stoppen',
      async () => {
        if (!(await this.authenticate(faster ? 'Überweisung beschleunigen' : 'Überweisung stoppen'))) return this.toast('Nicht bestätigt: nichts gesendet.', true);
        try {
          const next = await purse.wallet.replace(tx.chainId, tx.hash, how);
          history.replace(tx.chainId, tx.hash, next, how);
          this.hooks.log.push('info', undefined, `${faster ? 'Beschleunigt' : 'Abbruch gesendet'}: ${tx.title} auf ${chainLabel(tx.chainId)}: ${next}`);
          this.toast(faster ? 'Noch einmal mit höheren Gebühren gesendet.' : 'Abbruch gesendet. Warte, wer zuerst in einen Block kommt …');
          this.update(true);
          await this.settle(purse, history, tx.chainId, next);
        } catch (error) {
          this.toast(errorText(error), true);
          void this.settlePending(purse);
        }
      },
      // ("Abbrechen" could mean the transfer as well as the question)
      'Zurück',
    );
  }

  /** Waits for the outcome of a transfer sent again or taken back, and says it. */
  private async settle(purse: Purse, history: WalletHistory, chainId: string, hash: string): Promise<void> {
    const end = Date.now() + 20 * 60_000;
    this.watched.add(hash);
    try {
      while (Date.now() < end) {
        const tx = history.list().find((entry) => entry.hash === hash && entry.chainId === chainId && entry.status === 'pending');
        // (sent again once more: that one is waited for by itself)
        if (!tx) return;
        const outcome = await this.settleOne(purse, history, tx);
        if (outcome) {
          this.toast(outcome === 'cancelled' ? 'Abgebrochen: Das Geld ist in der Wallet geblieben.' : outcome === 'arrived' ? `Angekommen: ${tx.title}.` : `Fehlgeschlagen: ${tx.title}.`, outcome === 'failed');
          purse.reload();
          this.update(true);
          return;
        }
        await sleep(4000);
      }
    } finally {
      this.watched.delete(hash);
    }
  }

  /** Looks once whether any version of it got into a block. */
  private async settleOne(purse: Purse, history: WalletHistory, tx: WalletTx): Promise<ReturnType<WalletHistory['settled']>> {
    const provider = purse.wallet.provider(tx.chainId);
    const receipts = await Promise.all([tx.hash, ...(tx.also ?? [])].map((hash) => provider.getTransactionReceipt(hash).catch(() => null)));
    const receipt = receipts.find((each) => each !== null);
    if (receipt) {
      const outcome = history.settled(tx, receipt.hash, receipt.status === 1 ? 'ok' : 'failed');
      if (outcome === 'arrived') await this.takeOpened(tx, receipt);
      return outcome;
    }
    // for half an hour it may still come up; then its number tells for certain if it never went out
    if (tx.nonce === undefined || Date.now() - tx.at < NEVER_OUT_MS) return undefined;
    return (await neverOut(provider, purse.account.address, tx.nonce).catch(() => false)) ? history.never(tx) : undefined;
  }

  /** Once a minute: is anything still marked as on its way? Asks the chain only if so. */
  private settleAll(): void {
    if (!this.engine || Date.now() - this.settledAt < 60_000) return;
    this.settledAt = Date.now();
    for (const purse of [this.botPurse(), ...this.accountsView.all()]) void this.settlePending(purse);
  }

  /** What was on its way when the app was closed or stopped waiting: its outcome is looked up. */
  private async settlePending(purse: Purse): Promise<void> {
    for (const tx of purse.history.list()) {
      if (tx.status !== 'pending' || this.watched.has(tx.hash) || purse.history.waiting.has(tx.hash)) continue;
      try {
        if (tx.kind === 'bridge' ? await this.settleBridge(purse, tx) : tx.chainId === SOLANA_CHAIN_ID ? await this.settleSolana(tx) : /^0x/.test(tx.hash) && (await this.settleOne(purse, purse.history, tx))) this.update();
      } catch {
        // no answer: asked again in a minute
      }
    }
  }

  /** A transfer or swap of the Solana wallet: its signature tells, and after its last block it cannot come any more. */
  private async settleSolana(tx: WalletTx): Promise<boolean> {
    if (tx.validUntil === undefined || !this.solanaView.botWallet.ready) return false;
    // (a trader's trade gets the id of its transaction here)
    const sent = { signature: tx.hash, lastValidBlockHeight: tx.validUntil };
    const outcome = await this.solanaView.botWallet.outcome(sent);
    if (outcome === 'open') return false;
    if (outcome === 'done') this.history.settled(tx, sent.signature, 'ok');
    else this.history.never(tx, 'nicht ausgeführt, es ist nichts abgegangen');
    return true;
  }

  /** A bridge nobody follows any more: Relay tells how far it is. */
  private async settleBridge(purse: Purse, tx: WalletTx): Promise<boolean> {
    // (to HyperCore, or from before 2.0.1: only the transaction itself can be looked up)
    if (!tx.relay) return /^0x/.test(tx.hash) && (await this.settleOne(purse, purse.history, tx)) !== undefined;
    if (this.bridgeView.following(tx.hash)) return false;
    const { state } = await this.relay.status(tx.relay).catch(() => ({ state: 'unknown' as const }));
    if (isFinal(state)) {
      // (names it for the ledger too: a bridge is no transfer to somebody)
      purse.history.settled(tx, tx.hash, state === 'success' ? 'ok' : 'failed');
      const text = `Bridge ${state === 'success' ? 'angekommen' : state === 'refund' ? 'zurückerstattet' : 'fehlgeschlagen'}: ${tx.title}.`;
      this.hooks.log.push(state === 'success' ? 'meldung' : 'warnung', undefined, `${text} ${tx.hash}`);
      this.toast(text, state !== 'success');
      return true;
    }
    // did the deposit ever go out?
    if (Date.now() - tx.at < NEVER_OUT_MS) return false;
    if (tx.chainId === SOLANA_CHAIN_ID) return tx.validUntil !== undefined && this.solanaView.botWallet.ready && (await this.solanaView.botWallet.outcome({ signature: tx.hash, lastValidBlockHeight: tx.validUntil })) === 'nothing' && purse.history.never(tx) !== undefined;
    return tx.nonce !== undefined && (await neverOut(purse.wallet.provider(tx.chainId), purse.account.address, tx.nonce)) && purse.history.never(tx) !== undefined;
  }

  /**
   * Looks for money that came by itself, on the bot's account and the further ones: at most every few minutes, in the
   * background too. One message for each account.
   */
  private async lookForMoney(): Promise<void> {
    if (this.hooks.settings.arrivals === false || this.lookingForMoney || !this.engine || !this.moneyClock.isDue(this.hidden() ? MONEY_HIDDEN_MS : MONEY_MS)) return;
    this.lookingForMoney = true;
    this.moneyClock.started();
    let complete = false;
    try {
      let missed = 0;
      for (const purse of [this.botPurse(), ...this.accountsView.all()]) {
        const { address } = purse.account;
        const chains = this.incoming.chainsOf(address, purse.account.bot ? ['8453', '1', ...this.savedWalletChains()] : ['8453', '1']).filter((id) => knownChainIds(this.hooks.settings).includes(id));
        const counted = async (): Promise<Map<string, number>> => {
          const found = new Map<string, number>();
          await Promise.all(
            chains.map(async (chainId) => {
              const count = await purse.wallet.sentCount(chainId);
              if (count !== undefined) found.set(chainId, count);
            }),
          );
          return found;
        };
        const countedAt = Date.now();
        const counts = await counted();
        const balances = await purse.wallet.balances(chains, purse.account.bot ? this.positionTokens() : this.knownTokens());
        // an own transaction that got into a block while the balances were read
        const [after, ...blockList] = await Promise.all([counted(), ...chains.map(async (chainId) => [chainId, await purse.wallet.blockNow(chainId)] as const)]);
        const blocks = new Map(blockList.flatMap(([chainId, block]) => (block === undefined ? [] : [[chainId, block] as const])));
        for (const [chainId, count] of [...counts]) if (after.get(chainId) !== count) counts.delete(chainId);
        // something of the bot is under way: what comes in now is its own
        if (purse.account.bot && this.engine?.rebalanceOpen()) for (const chainId of [...counts.keys()]) if (this.engine.chainBusy(chainId)) counts.delete(chainId);
        missed += chains.filter((id) => !counts.has(id) || !balances.read.includes(id)).length;
        // what the wallet brought over itself is no news (the bridge says when it is there)
        const gaps = this.incoming.gaps(address, counts).filter(({ chainId }) => balances.read.includes(chainId) && blocks.has(chainId));
        const between = await Promise.all(
          gaps.map(async ({ chainId, after: block }) => arrivalsOf(chainId, await purse.wallet.received(chainId, block + 1, blocks.get(chainId)!).catch(() => []), balances)),
        );
        const arrivals = [...this.incoming.compare(address, balances, counts, Date.now(), countedAt, blocks), ...between.flat()].filter(({ chainId, token }) => !purse.history.landed(chainId, token.address));
        for (const { chainId, token, amount, usd } of arrivals) {
          const text = `${formatAmount(amount, token.decimals)} ${token.symbol}`;
          purse.history.arrived({ at: Date.now(), chainId, title: `${text} erhalten`, detail: `≈ ${money(usd)}` });
          this.hooks.log.push('meldung', undefined, `Geldeingang auf ${purse.account.name}: ${text} auf ${chainLabel(chainId)} (≈ ${money(usd)}).`);
        }
        if (arrivals.length) {
          const text = arrivals.map(({ chainId, token, amount, usd }) => `${formatAmount(amount, token.decimals)} ${token.symbol} auf ${chainLabel(chainId)} (≈ ${money(usd)})`).join(', ');
          this.botMessage(`Geldeingang${purse.account.bot && this.accounts.list().length < 2 ? '' : ` auf ${purse.account.name}`}`, text);
          purse.reload();
          this.hooks.log.flush();
        }
      }
      complete = missed === 0;
    } catch {
      // no network: the next look
    } finally {
      this.moneyClock.ended(complete);
      this.lookingForMoney = false;
    }
  }

  /** Transfers, swaps and new positions of this wallet from the app, the newest first; a tap opens the explorer. */
  /** One transaction of the wallet: what, where, when, and what can still be done about it. */
  private txRow(tx: WalletTx, history: WalletHistory): HTMLElement {
    const explorer = explorerOf(tx.chainId);
    const state =
      tx.status === 'pending'
        ? h('span', { class: 'badge warn' }, Date.now() - tx.at < STILL_RUNNING_MS ? 'läuft' : 'unklar')
        : tx.status === 'failed'
          ? h('span', { class: 'badge bad' }, 'fehlgeschlagen')
          : null;
    return h(
      'li',
      { class: `wallet-tx${tx.status === 'failed' ? ' failed' : ''}` },
      h('span', { class: `tx-icon tx-${tx.kind}`, 'aria-hidden': 'true' }, icon(TX_ICONS[tx.kind])),
      h(
        'span',
        { class: 'tx-main' },
        h('strong', {}, readableAmounts(tx.title)),
        h('span', { class: 'small muted' }, dotted([tx.detail, chainLabel(tx.chainId), relative(tx.at)])),
      ),
      state,
      // one that waits: again with higher fees, or taken back
      tx.status === 'pending' && tx.kind === 'send' && tx.chainId !== SOLANA_CHAIN_ID
        ? h(
            'span',
            { class: 'tx-replace' },
            h('button', { type: 'button', class: 'link small', onclick: () => this.replaceDialog(tx, 'faster', history) }, 'Beschleunigen'),
            h('button', { type: 'button', class: 'link small', onclick: () => this.replaceDialog(tx, 'cancel', history) }, 'Stoppen'),
          )
        : null,
      explorer && tx.kind !== 'receive' && !tx.hash.startsWith('rfq:')
        ? h(
            'button',
            {
              type: 'button',
              class: 'icon-button',
              'aria-label': 'Im Explorer öffnen',
              onclick: () => this.openPage(`${explorer}/tx/${tx.hash}`),
            },
            icon('external'),
          )
        : null,
    );
  }

  private walletHistoryList(history = this.history): HTMLElement | null {
    const list = history.list();
    if (!list.length) return null;
    const row = (tx: WalletTx) => this.txRow(tx, history);
    const shown = list.slice(0, 4);
    const rest = list.slice(4);
    return h(
      'div',
      { class: 'wallet-history' },
      h('ul', { class: 'wallet-txs' }, ...shown.map(row)),
      rest.length ? this.details('wallet-history', `${rest.length} ältere`, h('ul', { class: 'wallet-txs' }, ...rest.map(row))) : null,
    );
  }

  private receiveDialog(address: string, account?: Account): void {
    const groups = address.slice(2).match(/.{1,4}/g)!.join(' ');
    this.openDialog(
      account && !account.bot ? `Empfangen auf ${account.name}` : 'Empfangen',
      [
        qrBox(address),
        h('p', { class: 'mono center address-groups' }, `0x ${groups}`),
        h(
          'p',
          { class: 'small muted' },
          'Dieselbe Adresse gilt auf Base, Ethereum, Arbitrum, OP Mainnet und allen anderen EVM-Chains. Achte beim Senden darauf, die richtige Chain zu wählen: Token auf einer Chain, die die App nicht liest, siehst du hier nicht.',
        ),
        this.hooks.platform.share ? h('button', { type: 'button', class: 'secondary wide', onclick: () => this.hooks.platform.share!(address) }, 'Adresse teilen') : null,
      ],
      'Adresse kopieren',
      () => {
        this.hooks.platform.copyText(address);
        this.toast('Adresse kopiert.');
        return true;
      },
    );
  }

  private accountsText(): string {
    const all = this.accounts.list();
    return `${all.length > 1 ? `${all.length} Konten` : 'Ein Konto'} · Schlüssel${this.accounts.hasPhrase() ? ' und Seed-Phrase' : ''} anzeigen, Konto hinzufügen`;
  }

  /** Under the tokens of an account: adding one, and the hidden ones. */
  private tokenLinks(purse: Purse): HTMLElement {
    const hidden = (purse.balances?.tokens ?? []).filter((token) => this.hiddenTokens.has(token));
    // (they are in the total above but not in the sum of this list: said here, or money seems to be missing)
    const usd = hidden.reduce((sum, token) => sum + (token.usd ?? 0), 0);
    const nfts = this.nftView.count(purse);
    return h(
      'div',
      { class: 'token-links' },
      h('button', { type: 'button', class: 'link small', onclick: () => this.tokenView.addDialog(purse) }, 'Token hinzufügen'),
      h('button', { type: 'button', class: 'link small', onclick: () => this.nftView.open(purse) }, nfts ? `NFTs (${nfts})` : 'NFTs'),
      hidden.length ? h('button', { type: 'button', class: 'link small', onclick: () => this.tokenView.hiddenDialog(purse) }, `${hidden.length} ausgeblendet${usd >= 0.005 ? ` (${money(usd)})` : ''}`) : null,
    );
  }

  private contactsText(): string {
    const count = this.addressBook.contacts().length;
    return count ? `${count} ${count === 1 ? 'Kontakt' : 'Kontakte'}, bekannte Adressen beim Senden erkennen` : 'Namen für Adressen, an die du sendest';
  }

  /** What "Senden" and "Tauschen" act with: the further account that is chosen, else the bot's. */
  private purse(): Purse {
    return this.accountsView.acting() ?? this.botPurse();
  }

  private botPurse(): Purse {
    const address = this.engine?.address ?? '';
    return {
      account: this.accounts.list()[0] ?? { address, name: 'Bot-Konto', bot: true },
      wallet: this.wallet,
      trader: this.trader,
      history: this.history,
      balances: this.balances,
      reload: () => this.loadBalances(0),
    };
  }

  /** Reads the accounts of the vault; one that cannot be read leaves the page with the bot's account alone. */
  private readAccounts(): void {
    try {
      this.accounts.read();
    } catch {
      // the page says elsewhere that the vault cannot be read
    }
  }

  /** What a scanned code or an opened link means for the app. Nothing is sent by it: it only opens a form. */
  private openScanned(scanned: Scanned): void {
    if (scanned.kind === 'pay') void this.sendWhenRead(scanned);
    else if (scanned.kind === 'secret') this.toast('Das sieht nach einem privaten Schlüssel oder einer Seed-Phrase aus. Zeig so etwas niemandem.', true);
    else if (scanned.kind === 'walletconnect') {
      this.closeDialog(false);
      void this.walletConnect?.connectLink(scanned.uri);
    } else if (scanned.kind === 'page') {
      this.closeDialog(true);
      this.openPage(scanned.url);
    }
    else if (scanned.kind === 'action') this.startAction(scanned.action);
    else if (scanned.kind === 'unknown') this.toast(scanned.reason, true);
  }

  private sendAsked = 0;

  /**
   * The form for a payment, by a button, a link or a shortcut. An app that was only just opened has not read the
   * balances yet: it waits for them, else the tap or the link would be lost.
   */
  private async sendWhenRead(request?: Extract<Scanned, { kind: 'pay' }>, solana = request?.family === 'solana'): Promise<void> {
    const { address } = this.purse().account;
    const asked = ++this.sendAsked;
    // (the bot's purse is made anew each time, with what is known then)
    const read = () => (solana ? this.solanaView.read : this.purse().balances !== undefined);
    if (!read()) {
      this.closeDialog(false);
      this.toast('Dein Guthaben wird noch gelesen, dann geht das Formular auf …');
      if (solana) this.solanaView.reload();
      else this.purse().reload();
      const end = Date.now() + 60_000;
      while (!read() && Date.now() < end) await sleep(300);
      // (the user went on with something else, chose another account or tapped again)
      if (this.dialog || asked !== this.sendAsked || (!solana && this.purse().account.address !== address)) return;
    }
    if (solana) this.solanaView.sendDialog(request?.family === 'solana' ? request : undefined);
    else this.sendView.open(this.purse(), request);
  }

  /** The account pages in the app's browser work with: the further one that is chosen; undefined: the bot's. */
  pageSigner(): WalletSigner | undefined {
    const active = this.accounts.active();
    return active && !active.bot ? this.accounts.signer(active.address) : undefined;
  }

  /** Dollars per token (undefined: the gas coin), for the preview of a page's transaction. */
  async dollarsOf(chainId: string, token: string | undefined): Promise<number | undefined> {
    const address = token ?? knownWeth(chainId);
    return address ? (await this.wallet.shownPrice(chainId, address))?.usd : undefined;
  }

  /** A shortcut of the app's icon. */
  private startAction(action: AppAction): void {
    if (action === 'tauschen') {
      this.openSwapTab('swap');
      return;
    }
    this.showTab('start');
    if (action === 'senden') void this.sendWhenRead();
    else if (action === 'empfangen') this.receiveDialog(this.purse().account.address, this.purse().account);
    else this.scan((text) => this.openScanned(readLink(text)));
  }

  /** The app was opened with a link, a shortcut or a shared text (now, or before the page was ready). */
  openedLink(): void {
    // without a wallet there is nothing it could be used with yet
    if (!this.engine) return;
    const text = this.hooks.platform.takeLink?.();
    if (text) this.openScanned(readLink(text));
  }

  private scan(onText: (text: string) => void): void {
    this.scanner.open(
      (text) => {
        this.hooks.platform.haptic?.('ok');
        onText(text);
      },
      (problem) => this.toast(problem, true),
    );
  }

  // ---------------------------------------------------------------- swap and new position

  /**
   * The swap form of the tab "Swap", laid out like KyberSwap's: what you pay, what you get, the way. The quote follows
   * the typing (the direct pools of all DEXes of the chain and the aggregators, the best after gas); "Tauschen" shows
   * the swap for confirmation. Undefined without a balance to swap.
   */
  private swapForm(): { content: Child[]; submit: () => boolean } | undefined {
    const purse = this.purse();
    const tokens = (purse.balances?.tokens ?? []).filter((token) => token.amount > 0n);
    if (!tokens.length) return undefined;
    // "Kaufen" in the ETF finder: pay with the largest balance on the token's chain (not the token itself)
    const preset = this.swapPreset;
    const from = h('select', { 'aria-label': 'Von' });
    tokens.forEach((token, index) => {
      from.appendChild(h('option', { value: String(index) }, `${token.symbol} · ${chainLabel(token.chainId)} (${formatAmount(token.amount, token.decimals)})`));
    });
    const sell = this.swapSell && tokens.findIndex((token) => token.chainId === this.swapSell!.chainId && token.address?.toLowerCase() === this.swapSell!.address?.toLowerCase());
    if (sell !== undefined && sell >= 0) from.value = String(sell);
    else if (preset) {
      let payWith = -1;
      tokens.forEach((token, index) => {
        if (token.chainId !== preset.chainId || token.address?.toLowerCase() === preset.address) return;
        if (payWith < 0 || (token.usd ?? 0) > (tokens[payWith]!.usd ?? 0)) payWith = index;
      });
      if (payWith >= 0) from.value = String(payWith);
    }
    const to = h('select', { 'aria-label': 'Zu' });
    const custom = h('input', {
      type: 'text',
      placeholder: '0x… Adresse des Tokens',
      'aria-label': 'Token-Adresse',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
    });
    const customField = h('label', { class: 'field swap-custom' }, h('span', {}, 'Token-Adresse'), custom);
    const amountInput = h('input', {
      type: 'text',
      class: 'swap-amount',
      inputmode: 'decimal',
      placeholder: '0',
      'aria-label': 'Betrag',
      autocomplete: 'off',
    });
    const slippage = h(
      'select',
      { 'aria-label': 'Slippage' },
      ...[0.1, 0.5, 1, 3].map((value) => h('option', { value: String(value), selected: value === DEFAULT_SLIPPAGE }, `${num(value)} %`)),
    );
    const message = h('p', { class: 'error small swap-message' });
    const chosen = () => tokens[Number(from.value)]!;
    const payLogo = h('span', { class: 'swap-token-logo' });
    const getLogo = h('span', { class: 'swap-token-logo' });
    const paySymbol = h('span', { class: 'swap-token-symbol' });
    const getSymbol = h('span', { class: 'swap-token-symbol' });
    const balanceText = h('span', { class: 'swap-balance' });
    const payUsd = h('span', { class: 'swap-usd' });
    const payChain = h('span', { class: 'swap-chain' });
    const out = h('div', { class: 'swap-out', 'aria-label': 'Du bekommst', role: 'status' }, '0');
    const outUsd = h('span', { class: 'swap-usd swap-out-usd' });
    const route = h('div', { class: 'swap-route' });
    // the way somebody chose for these two tokens (SwapQuote.id); undefined: the app takes the best one
    let way: string | undefined;
    const whoChooses = h('span', { class: 'swap-box-side muted' });
    const showWho = (found?: SwapPlan) => {
      whoChooses.textContent = found?.mustChoose ? 'Weg wählen' : way !== undefined && !found?.quotes.some((quote) => quote.chosen && quote.best) ? 'Weg selbst gewählt' : 'bester Weg, automatisch';
    };
    const button = h('button', { type: 'button', class: 'primary swap-next' }, 'Tauschen');
    const targetSymbol = () => (to.value === 'custom' ? '?' : (to.selectedOptions[0]?.textContent ?? ''));
    const targetAddress = () => (to.value === 'native' ? undefined : to.value === 'custom' ? custom.value.trim() : to.value);
    const showTokens = () => {
      const token = chosen();
      clear(payLogo);
      payLogo.appendChild(tokenAvatar(token.symbol, token.chainId, token.address));
      clear(getLogo);
      getLogo.appendChild(tokenAvatar(targetSymbol(), token.chainId, /^0x[0-9a-fA-F]{40}$/.test(to.value) ? to.value : undefined));
      paySymbol.textContent = token.symbol;
      getSymbol.textContent = targetSymbol();
      balanceText.textContent = `Guthaben ${formatAmount(token.amount, token.decimals)} ${token.symbol}`;
      payChain.replaceChildren(inlineLogo(chainLogoUrl(token.chainId)) ?? '', chainLabel(token.chainId));
      readAhead();
    };
    // both tokens stand there: what every offer of the pair needs is read while the amount is typed (once the choice rests)
    let aheadTimer: ReturnType<typeof setTimeout> | undefined;
    const readAhead = () => {
      clearTimeout(aheadTimer);
      aheadTimer = setTimeout(() => {
        const target = targetAddress();
        if (this.tab !== 'swap' || (target !== undefined && !/^0x[0-9a-fA-F]{40}$/.test(target))) return;
        const token = chosen();
        void purse.trader.readAhead(token.chainId, token.address, target);
      }, AHEAD_REST_MS);
    };
    // the value of the amount typed, from the wallet's price of the token
    const showUsd = () => {
      const token = chosen();
      let value: bigint | undefined;
      try {
        value = amountInput.value.trim() ? parseAmount(typedAmount(amountInput.value), token.decimals) : undefined;
      } catch {
        value = undefined;
      }
      payUsd.textContent =
        value !== undefined && token.usd !== undefined && token.amount > 0n
          ? `≈ ${money((Number(value) / Number(token.amount)) * token.usd)}`
          : '';
    };
    // the live quote: asked again a moment after each change; an older answer never overwrites a newer one
    let plan: { plan: SwapPlan; at: number; key: string } | undefined;
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const requestKey = () => JSON.stringify([from.value, targetAddress() ?? 'native', amountInput.value.trim(), slippage.value]);
    const resetQuote = (text = '0') => {
      plan = undefined;
      showOut(out, text, false);
      outUsd.textContent = '';
      clear(route);
    };
    const routeRow = (label: string, ...value: Child[]) =>
      h('div', { class: 'swap-route-row' }, h('span', { class: 'muted' }, label), h('span', {}, ...value));
    const showPlan = (found: SwapPlan) => {
      const decimalsOut = found.tokenOut.decimals;
      showWho(found);
      clear(route);
      const ways = waysList(wayLines(found), { symbol: found.symbolOut, pick: choose, fold: (key, summary, ...rows) => this.details(key, summary, ...rows) });
      if (found.mustChoose) {
        // (no way taken yet: no numbers of one)
        showOut(out, '–', false);
        outUsd.textContent = '';
        append(route, [ways, ...planWarnings(found).map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)), this.tokenCaution(found)]);
        return;
      }
      showOut(out, formatAmount(found.quoteOut, decimalsOut), true);
      // both sides in dollars from the same prices, and what the swap costs in value (fees, price impact)
      const valueIn = swapDollars(found.amountIn, found.tokenIn.decimals, found.usdIn);
      const valueOut = swapDollars(found.quoteOut, decimalsOut, found.usdOut);
      if (valueIn !== undefined) payUsd.textContent = `≈ ${money(valueIn)}`;
      outUsd.replaceChildren(
        ...(valueOut === undefined
          ? ['Dollarwert unbekannt']
          : [`≈ ${money(valueOut)}`, ...(valueIn ? [' ', valueChange(valueOut / valueIn - 1)] : [])]),
      );
      const minUsd = swapDollars(found.minOut, decimalsOut, found.usdOut);
      const rate = Number(found.quoteOut) / 10 ** decimalsOut / (Number(found.amountIn) / 10 ** found.tokenIn.decimals);
      const taken = found.quotes.find((quote) => quote.chosen);
      append(route, [
        routeRow('Kurs', `1 ${found.symbolIn} = ${amount(rate)} ${found.symbolOut}`),
        routeRow(
          'Mindestens',
          `${formatAmount(found.minOut, decimalsOut)} ${found.symbolOut}`,
          minUsd !== undefined ? h('span', { class: 'muted' }, ` ≈ ${money(minUsd)}`) : null,
        ),
        taken?.gasUsd !== undefined ? routeRow('Gas (geschätzt)', `≈ ${money(taken.gasUsd)}`) : null,
        ways,
        found.wayNote ? h('p', { class: 'small muted swap-way-note' }, found.wayNote) : null,
        ...found.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
        this.tokenCaution(found),
        this.swapTax(purse, found),
      ]);
    };
    // a tap on another way: worked out from the answers already there, nothing is asked again
    const choose = (id: string) => {
      const before = plan;
      if (!before) return;
      way = before.plan.quotes.find((quote) => quote.id === id)?.best ? undefined : id;
      keep();
      message.textContent = '';
      // (nothing to confirm until its numbers stand there)
      plan = undefined;
      const mine = ++asked;
      const done = (found: SwapPlan, text = '') => {
        if (mine !== asked || before.key !== requestKey()) return;
        plan = { ...before, plan: found };
        const focused = route.contains(document.activeElement);
        showPlan(found);
        // (chosen with the arrow keys: the next one goes on from here)
        if (focused) route.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
        message.textContent = text;
      };
      void purse.trader.chooseWay(before.plan, id).then(done, (error: unknown) => {
        way = before.plan.quotes.find((quote) => quote.chosen && !quote.best)?.id;
        keep();
        done(before.plan, tradeErrorText(error));
      });
    };
    const keep = () => {
      const token = chosen();
      this.swapDraft = {
        account: purse.account.address,
        chainId: token.chainId,
        from: token.address,
        to: to.value,
        toLabel: targetSymbol(),
        custom: custom.value,
        amount: amountInput.value,
        slippage: slippage.value,
        way,
      };
    };
    const quote = () => {
      keep();
      clearTimeout(timer);
      message.textContent = '';
      const typed = amountInput.value.trim();
      message.textContent = amountHint(typed);
      showWho();
      if (!typed || message.textContent || (to.value === 'custom' && !/^0x[0-9a-fA-F]{40}$/.test(custom.value.trim()))) {
        // (an answer still on its way is for what stood there before)
        asked++;
        resetQuote();
        return;
      }
      resetQuote('…');
      const key = requestKey();
      timer = setTimeout(() => {
        const mine = ++asked;
        const token = chosen();
        void purse.trader
          .prepareSwap({
            chainId: token.chainId,
            tokenIn: token.address,
            tokenOut: targetAddress(),
            amount: typedAmount(typed),
            slippagePercent: Number(slippage.value),
            byHand: true,
            way,
          })
          .then((found) => {
            if (mine !== asked || key !== requestKey()) return;
            plan = { plan: found, at: Date.now(), key };
            showPlan(found);
          })
          .catch((error) => {
            if (mine !== asked || key !== requestKey()) return;
            resetQuote();
            message.textContent = tradeErrorText(error);
          });
      }, 600);
    };
    // the choice of the token to buy: a sheet with the token list of the chain and a search
    const pickTarget = () => {
      const token = chosen();
      this.tokenPicker(token.chainId, {
        exclude: token.address ?? 'native',
        options: [...to.options].map((option) => ({ value: option.value, label: option.textContent ?? '' })),
        onPick: (value, symbol) => {
          if (![...to.options].some((option) => option.value === value)) {
            const option = h('option', { value }, symbol);
            to.insertBefore(option, [...to.options].find((entry) => entry.value === 'custom') ?? null);
            // a token by its address alone: its symbol as the contract tells it
            if (!listedToken(token.chainId, value)) {
              void purse.wallet
                .token(token.chainId, value)
                .then((meta) => {
                  if (meta) option.textContent = meta.symbol;
                  showTokens();
                })
                .catch(() => undefined);
            }
          }
          to.value = value;
          to.dispatchEvent(new Event('change'));
        },
      });
    };
    const pickButton = h('button', { type: 'button', class: 'swap-pick', 'aria-label': 'Ziel-Token wählen', onclick: pickTarget });
    const fillTargets = () => {
      const token = chosen();
      const chainId = token.chainId;
      const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
      const seen = new Set<string>();
      clear(to);
      const add = (value: string, label: string) => {
        if (seen.has(value) || value === (token.address ?? 'native')) return;
        seen.add(value);
        to.appendChild(h('option', { value }, label));
      };
      add('native', gasSymbol);
      for (const other of purse.balances?.tokens ?? []) if (other.chainId === chainId && other.address) add(other.address, other.symbol);
      for (const address of [...(this.positionTokens().get(chainId) ?? []), ...knownTokens(chainId)]) {
        if (seen.has(address) || address === token.address) continue;
        add(address, shortAddress(address));
        void purse.wallet
          .token(chainId, address)
          .then((meta) => {
            const option = [...to.options].find((entry) => entry.value === address);
            if (option && meta) option.textContent = meta.symbol;
            else option?.remove();
            showTokens();
          })
          .catch(() => undefined);
      }
      if (preset && preset.chainId === chainId) add(preset.address, preset.symbol);
      add('custom', 'Anderer Token (Adresse) …');
      // the token of "Kaufen"; else a stablecoin is the usual counterpart of ETH and the other way round
      const preferred =
        (preset && preset.chainId === chainId ? [...to.options].find((option) => option.value === preset.address) : undefined) ??
        [...to.options].find((option) => option.value !== 'native' && option.value !== 'custom') ??
        to.options[0];
      if (preferred) to.value = preferred.value;
      syncCustom();
      showTokens();
    };
    const syncCustom = () => customField.classList.toggle('hidden', to.value !== 'custom');
    // Android's WebView sends input, some pickers only change: rebuild the targets once per choice
    let shownFrom = from.value;
    const fromChanged = () => {
      if (from.value === shownFrom) return;
      shownFrom = from.value;
      amountInput.value = '';
      way = undefined;
      fillTargets();
      showUsd();
      quote();
    };
    from.addEventListener('change', fromChanged);
    from.addEventListener('input', fromChanged);
    let shownTo = to.value;
    for (const event of ['change', 'input']) {
      to.addEventListener(event, () => {
        if (to.value === shownTo) return;
        shownTo = to.value;
        way = undefined;
        syncCustom();
        showTokens();
        quote();
      });
    }
    amountInput.addEventListener('input', () => {
      showUsd();
      quote();
    });
    custom.addEventListener('input', () => {
      way = undefined;
      quote();
    });
    slippage.addEventListener('change', quote);
    const max = h('button', { type: 'button', class: 'swap-max' }, 'Max');
    max.addEventListener('click', async () => {
      const token = chosen();
      const before = amountInput.value;
      try {
        const most = token.address ? formatUnitsPlain(token.amount, token.decimals) : formatUnitsPlain(await purse.trader.maxNative(token.chainId), 18);
        // the user went on meanwhile: not the amount of the token chosen before
        if (chosen() !== token || amountInput.value !== before) return;
        amountInput.value = fieldAmount(most);
        showUsd();
        quote();
      } catch (error) {
        message.textContent = errorText(error);
      }
    });
    // turn the swap round: the token bought becomes the one paid, if the wallet holds it on that chain
    const flip = h('button', { type: 'button', class: 'swap-flip', 'aria-label': 'Richtung umdrehen', title: 'Richtung umdrehen' }, icon('sort'));
    flip.addEventListener('click', () => {
      const token = chosen();
      const target = targetAddress();
      const index = tokens.findIndex((entry) => entry.chainId === token.chainId && (entry.address ?? undefined) === (to.value === 'native' ? undefined : target));
      if (index < 0) {
        message.textContent = `Kein ${targetSymbol()} im Wallet auf ${chainLabel(token.chainId)}: in diese Richtung lässt sich nicht tauschen.`;
        return;
      }
      const back = token.address ?? 'native';
      from.value = String(index);
      shownFrom = from.value;
      amountInput.value = '';
      way = undefined;
      fillTargets();
      if ([...to.options].some((option) => option.value === back)) to.value = back;
      shownTo = to.value;
      syncCustom();
      showTokens();
      showUsd();
      quote();
    });
    fillTargets();
    shownTo = to.value;
    showUsd();
    // the form was built anew: what was chosen and typed is still there
    const draft = this.swapDraft?.account === purse.account.address ? this.swapDraft : undefined;
    const again = draft ? tokens.findIndex((token) => token.chainId === draft.chainId && token.address?.toLowerCase() === draft.from?.toLowerCase()) : -1;
    if (draft && again >= 0) {
      from.value = String(again);
      shownFrom = from.value;
      fillTargets();
      if (![...to.options].some((option) => option.value === draft.to)) {
        to.insertBefore(h('option', { value: draft.to }, draft.toLabel), [...to.options].find((entry) => entry.value === 'custom') ?? null);
      }
      to.value = draft.to;
      shownTo = to.value;
      custom.value = draft.custom;
      slippage.value = draft.slippage;
      amountInput.value = draft.amount;
      way = draft.way;
      syncCustom();
      showTokens();
      showUsd();
      if (draft.amount) quote();
    }
    showWho();
    let busy = false;
    const submit = (): boolean => {
      if (busy) return false;
      message.textContent = amountHint(amountInput.value);
      if (message.textContent) return false;
      const confirm = (found: SwapPlan) => {
        if (found.mustChoose) message.textContent = 'Tippe erst einen Weg an.';
        else this.confirmSwap(purse, found);
      };
      // the quote on the screen if it is fresh and for these inputs, else a new one
      if (plan && plan.key === requestKey() && Date.now() - plan.at < 30_000) {
        confirm(plan.plan);
        return false;
      }
      busy = true;
      button.disabled = true;
      clearTimeout(timer);
      const mine = ++asked;
      const key = requestKey();
      const token = chosen();
      void purse.trader
        .prepareSwap({
          chainId: token.chainId,
          tokenIn: token.address,
          tokenOut: targetAddress(),
          amount: typedAmount(amountInput.value),
          slippagePercent: Number(slippage.value),
          byHand: true,
          way,
        })
        .then((found) => {
          // (typed on meanwhile, or another way chosen: this answer is for something else)
          if (mine !== asked || key !== requestKey()) return;
          plan = { plan: found, at: Date.now(), key };
          showPlan(found);
          // (another tab meanwhile: no question pops up there)
          if (this.tab === 'swap') confirm(found);
        })
        .catch((error) => {
          if (mine !== asked || key !== requestKey()) return;
          resetQuote();
          message.textContent = tradeErrorText(error);
        })
        .finally(() => {
          busy = false;
          button.disabled = false;
        });
      return false;
    };
    button.addEventListener('click', () => void submit());
    return {
      content: [
        h(
          'div',
          { class: 'swap-box pay' },
          h('div', { class: 'swap-box-head' }, h('span', {}, 'Du zahlst'), h('span', { class: 'swap-box-side' }, balanceText, max)),
          h('div', { class: 'swap-box-main' }, amountInput, h('span', { class: 'swap-token' }, payLogo, paySymbol, icon('unfold'), from)),
          h('div', { class: 'swap-box-foot' }, payUsd, payChain),
        ),
        h('div', { class: 'swap-flip-row' }, flip),
        h(
          'div',
          { class: 'swap-box get' },
          h('div', { class: 'swap-box-head' }, h('span', {}, 'Du bekommst'), whoChooses),
          h('div', { class: 'swap-box-main' }, out, h('span', { class: 'swap-token picks' }, getLogo, getSymbol, icon('unfold'), to, pickButton)),
          h('div', { class: 'swap-box-foot' }, outUsd),
        ),
        customField,
        route,
        h('label', { class: 'swap-slippage' }, h('span', { class: 'muted' }, 'Höchste Slippage'), slippage),
        message,
        button,
        h(
          'p',
          { class: 'small muted' },
          'Bei jedem Tausch fragt die App die direkten Pools aller ihrer DEXe und die Aggregatoren KyberSwap und Velora. Von selbst nimmt sie den Weg, der nach Abzug des Gases am meisten bringt; tippst du einen anderen an, nimmt sie den. „Geprobt“ heißt: Die App hat den Tausch mit deiner Wallet an der Chain durchgespielt, ohne etwas zu senden, der Betrag ist also der, der wirklich ankommt. Kurz vor dem Senden probt sie jeden Weg noch einmal; ginge er schief, sendet sie nichts und zeigt dir die anderen. Auf den jüngeren Chains (z. B. Robinhood Chain) und wo sonst nichts geht, rechnet sie auch zwei Schritte über WETH oder einen Stablecoin mit, z. B. ETH → USDG → NVDA. Die Dollarwerte kommen aus den Kursen der Wallet. Vor dem Senden siehst du alles noch einmal und bestätigst mit Fingerabdruck oder PIN.',
        ),
      ],
      submit,
    };
  }

  /** What a swap means for the tax (the ledger only knows the bot's account). */
  private swapTax(purse: Purse, plan: SwapPlan): HTMLElement | null {
    if (!purse.account.bot) return null;
    const usd = swapDollars(plan.amountIn, plan.tokenIn.decimals, plan.usdIn);
    return this.taxView.saleNote({ chainId: plan.chainId, token: plan.nativeIn ? undefined : plan.tokenIn.address, symbol: plan.symbolIn, amount: Number(plan.amountIn) / 10 ** plan.tokenIn.decimals, usd });
  }

  /**
   * GoPlus's verdicts on tokens no list of the app has, by "chain:address", kept while the app is open: the price is asked
   * for with every digit typed. Not kept: no answer, and "cannot be sold" (one wrong reading must not bar a token for weeks).
   */
  private readonly verdicts = new Map<string, Promise<TokenSafety | undefined>>();

  /**
   * Said before a token is bought that no list of the app has (chosen by its address): that, with the address, and the
   * traps GoPlus finds; and of a coin that calls itself a dollar that it is none. Null for any other the app knows.
   * `trapped`: a fake, or it could not be sold again.
   */
  private tokenCaution(plan: SwapPlan, trapped?: () => void): HTMLElement | null {
    const { chainId, symbolOut } = plan;
    const { address } = plan.tokenOut;
    const known = trustedToken(chainId, address);
    const none = falseDollars(chainId, [address], [symbolOut]);
    if (plan.nativeOut || (known && !none.length)) return null;
    const box = h('div', { class: 'token-safety' }, ...none.map((coin) => h('p', { class: 'warning small token-false-dollar' }, `⚠ ${falseDollarText(coin)}`)));
    if (!known) box.appendChild(h('p', { class: 'warning small token-unlisted' }, `⚠ ${uncheckedText([`${symbolOut} (${shortAddress(address)})`], false)} Vergleiche vorher die Adresse.`));
    const request = this.hooks.platform.request;
    if (!request || known) return box;
    const key = `${chainId}:${address.toLowerCase()}`;
    const verdict = this.verdicts.get(key) ?? tokenSafety((req, ms) => request(req, ms), chainId, address, symbolOut);
    this.verdicts.set(key, verdict);
    void verdict.then((found) => {
      if (!found || found.block) this.verdicts.delete(key);
      if (!found) {
        box.appendChild(h('p', { class: 'small muted' }, 'Der Prüfdienst GoPlus sagt zu diesem Token gerade nichts: Ob er sich wieder verkaufen lässt, ist offen.'));
        return;
      }
      if (found.block) trapped?.();
      for (const line of [found.block, ...found.warnings].filter(Boolean)) box.appendChild(h('p', { class: found.block === line ? 'error small' : 'warning small' }, `⚠ ${line}`));
    });
    return box;
  }

  private confirmSwap(purse: Purse, plan: SwapPlan): void {
    this.swapSheet(
      {
        purse,
        title: 'Tausch bestätigen',
        action: 'Jetzt tauschen',
        label: 'Tausch bestätigen',
        // (the form behind it has the list)
        list: false,
        notes: (now, trapped) => [this.tokenCaution(now, trapped), this.swapTax(purse, now)],
        foot: [h('p', { class: 'small muted' }, 'Bekommt der Tausch weniger als das Minimum, bricht die Chain ihn ab: dann kostet er nur das Gas.')],
        go: async (now, swap) => {
          const typed = this.swapDraft?.amount;
          const { swapHash, title, note } = await swap(now.wayLabel);
          // done with this amount (unless the next one is typed already); the tokens stay chosen
          if (this.swapDraft && this.swapDraft.amount === typed) {
            this.swapDraft.amount = '';
            this.swapDraft.way = undefined;
            this.swapCard = undefined;
          }
          // the wallet shows the token bought from now on, also one that is on no list
          if (!now.nativeOut) purse.wallet.remember(now.chainId, now.tokenOut.address);
          this.hooks.log.push('meldung', undefined, `Getauscht auf ${chainLabel(now.chainId)}: ${title} (${now.wayLabel}): ${swapHash}`);
          this.toast(`Getauscht: ${title}.${note ? ` ${note}` : ''}`);
          if (!purse.account.bot) purse.reload();
        },
      },
      plan,
    );
  }

  /**
   * The question before a swap, alone or as the first step of something. If the way chosen does not go (its last trial
   * says so, or the chain stops it), nothing was swapped: the same question comes again, with the reason and the other
   * ways, asked for anew (`refused`).
   */
  private swapSheet(sheet: SwapSheet, plan: SwapPlan | Promise<SwapPlan>, refused?: { text: string; way?: string }): void {
    const { purse } = sheet;
    let trap = false;
    const choice = new SwapChoice(
      plan,
      {
        choose: (from, id) => purse.trader.chooseWay(from, id),
        renew: (from) => purse.trader.renew(from),
        errorText: tradeErrorText,
        fold: (key, summary, ...rows) => this.details(key, summary, ...rows),
        notes: (now) => sheet.notes?.(now, () => (trap = true)) ?? [],
      },
      { list: sheet.list || refused !== undefined, failed: refused?.way },
    );
    const { tab } = this;
    this.openDialog(
      refused ? 'Der Tausch ging nicht' : sheet.title,
      [refused ? h('p', { class: 'error small break swap-refused', role: 'alert' }, refused.text) : null, ...(sheet.head ?? []), choice.element, ...sheet.foot],
      sheet.action,
      () => {
        // as when a position is opened: no money into a token that cannot be sold
        if (trap) {
          choice.say('Die App kauft diesen Token nicht.');
          return false;
        }
        const now = choice.taken();
        if (!now) return false;
        let no: WayRefusedError | undefined;
        void this.runTrade(
          sheet.label,
          (progress) =>
            sheet.go(
              now,
              async (detail) => {
                try {
                  return await this.swapOnRecord(purse, now, detail, progress);
                } catch (error) {
                  if (error instanceof WayRefusedError) no = error;
                  throw error;
                }
              },
              progress,
            ),
          () => {
            // (somebody who went on to something else gets the message at the edge of the screen only)
            if (!no || this.tab !== tab || this.dialog) return undefined;
            const way = now.quotes.find((quote) => quote.chosen)?.id;
            const text = refusedText(no);
            return () => this.swapSheet(sheet, purse.trader.besides(now, way), { text, way });
          },
        );
        return true;
      },
    );
  }

  /**
   * A swap that stands in the history from the moment it goes out: first with what it should bring, then with what it
   * brought. If it fails or the app is closed before the block, `settlePending` finds out what became of it.
   */
  private async swapOnRecord(purse: Purse, plan: SwapPlan, detail: string, progress: (text: string) => void): Promise<Swapped> {
    const titled = (out: string) => `${formatAmount(plan.amountIn, plan.nativeIn ? 18 : plan.tokenIn.decimals)} ${plan.symbolIn} → ${out} ${plan.symbolOut}`;
    const amountOut = (amount: bigint) => formatAmount(amount, plan.nativeOut ? 18 : plan.tokenOut.decimals);
    let number: number | undefined;
    const entry = (hash: string, title: string): WalletTx => ({ at: Date.now(), chainId: plan.chainId, kind: 'swap', title, detail, hash, status: 'ok', ...(number !== undefined ? { nonce: number } : {}) });
    let first: string | undefined;
    try {
      const { received, swapHash, note } = await purse.trader.swap(plan, progress, {
        signed: (hash, step, nonce) => {
          if (step === 'first') return;
          number = nonce;
          if (first === undefined) purse.history.waiting.add(hash);
          purse.history.sent(entry(hash, titled(`≈ ${amountOut(plan.quoteOut)}`)), first);
          first ??= hash;
          this.update();
        },
      });
      const title = titled(amountOut(received));
      purse.history.add(entry(swapHash, title));
      if (note) this.hooks.log.push('warnung', undefined, note);
      return { received, swapHash, title, ...(note ? { note } : {}) };
    } catch (error) {
      // clear that nothing was swapped; without a confirmation its end is looked up
      if (first && !/Keine Bestätigung/.test((error as Error).message)) purse.history.setStatus(plan.chainId, first, 'failed');
      throw error;
    } finally {
      // (its end is looked up from now on if it is still open)
      if (first) purse.history.waiting.delete(first);
    }
  }

  /** Opens a position in a pool of the pool finder: amounts, range and staking, then the bot manages it. */
  private createDialog(pool: FinderPool): void {
    if (!this.engine) return;
    const dex = pool.bot;
    const chainId = pool.chainId;
    if (!dex || !chainId || pool.tokens?.length !== 2) {
      this.toast('Für diesen Pool fehlen Angaben (DEX, Chain oder Token-Adressen). Leg die Position auf der Seite des DEX an.', true);
      return;
    }
    if (!dexChainIds(this.hooks.settings, dex, this.hooks.contracts).includes(chainId)) {
      this.toast(`${chainLabel(chainId)} ist in der App nicht eingerichtet (Optionen → Netzwerke).`, true);
      return;
    }
    const status = h('p', { class: 'small muted' }, 'Lese Pool und Guthaben …');
    const body = h('div', { class: 'create-body' });
    const message = h('p', { class: 'error small' });
    let info: PoolInfo | undefined;
    let range = 3.5;
    const amount0 = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag Token 0', autocomplete: 'off' });
    const amount1 = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag Token 1', autocomplete: 'off' });
    const value = h('p', { class: 'small muted create-value' });
    // pools with a gauge read from the chain: what this position would earn in its range (src/pools.ts rangeApr)
    const expected = h('p', { class: 'small create-apr' });
    const rangeInput = h('input', { type: 'text', inputmode: 'decimal', value: numInput(range), 'aria-label': 'Range in Prozent' });
    const stake = h('input', { type: 'checkbox', checked: true });
    // pay with another token of the wallet: swapped first (best way, KyberSwap or a direct pool), then the position
    const payToken = h('select', { 'aria-label': 'Mit Token bezahlen' });
    const payAmount = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag des anderen Tokens', autocomplete: 'off' });
    // an amount never stays with another token
    payToken.addEventListener('change', () => {
      payAmount.value = '';
      payAmount.dispatchEvent(new Event('input', { bubbles: true }));
    });
    let payChoices: WalletToken[] = [];
    // a pool without a gauge: the table the finder read from the liquidity at the price
    const gaugeNow = () => pool.gauge ?? this.rangeReader.gauge(pool);
    const sizeNow = () => {
      const v0 = typedValue(amount0.value) ?? 0;
      const v1 = typedValue(amount1.value) ?? 0;
      const usd = info?.usd0 !== undefined && info.usd1 !== undefined ? v0 * info.usd0 + v1 * info.usd1 : 0;
      return usd > 0 ? usd : RANGE_APR_USD;
    };
    /** What a position of this size gets at a width, the way it is held: fees, rewards or both. */
    const aprAt = (width: number): number | undefined => {
      const gauge = gaugeNow();
      if (!gauge) return undefined;
      const fees = rangeApr(gauge, width, sizeNow(), false);
      const rewards = rangeApr(gauge, width, sizeNow(), true);
      if (gauge.plain || (stake.checked && farmKeepsFees(gauge))) return fees === undefined && rewards === undefined ? undefined : (fees ?? 0) + (rewards ?? 0);
      return stake.checked ? rewards : fees;
    };
    const showExpected = () => {
      expected.textContent = '';
      const gauge = gaugeNow();
      if (!gauge || !info) return;
      const size = sizeNow();
      if (gauge.plain) {
        const fees = rangeApr(gauge, range, size, false);
        const rewards = rangeApr(gauge, range, size, true);
        if (fees === undefined && rewards === undefined) {
          if (emptyAtPrice(gauge)) expected.textContent = EMPTY_AT_PRICE;
          return;
        }
        const parts = [
          fees !== undefined ? `Gebühren ${bigPercent(fees)}` : '',
          rewards !== undefined ? `${gauge.reward ? `${gauge.reward}-` : ''}Rewards ${bigPercent(rewards)}` : '',
        ].filter(Boolean);
        expected.textContent =
          `Erwartete APR bei ±${num(range)} %: ${bigPercent((fees ?? 0) + (rewards ?? 0))}${parts.length > 1 ? ` (${parts.join(' + ')})` : ''} ` +
          `für ${money(size)}, solange der Preis in der Range bleibt (${hasBooks(gauge) ? 'nach den Büchern des Pools seit gestern' : 'Gebühren des letzten Tages und Liquidität am Preis von jetzt'}).`;
        return;
      }
      const apr = aprAt(range);
      if (apr === undefined) return;
      // (a farm leaves the position its fees: both together, as on the card of the pool)
      const farmed = stake.checked && farmKeepsFees(gauge);
      const fees = farmed ? rangeApr(gauge, range, size, false) : undefined;
      expected.textContent =
        `Erwartete APR bei ±${num(range)} % ${stake.checked ? `${farmed ? 'in der Farm' : 'gestakt'} (${gauge.reward}${fees ? ' + Gebühren' : ''})` : 'ohne Staken (Gebühren)'}: ${bigPercent(apr)} ` +
        `für ${money(size)}, solange der Preis in der Range bleibt (${gauge.usual || (!stake.checked && hasBooks(gauge)) ? 'nach den letzten 24 Stunden gerechnet' : 'Ertrag und Liquidität von jetzt'})` +
        (farmed && gauge.lpFeeShare !== 0
          ? fees === undefined ? '; dazu kommen die Gebühren.' : '.'
          : stake.checked && gauge.farm === 'fables'
            ? '; Durchschnitt der Epoch laut DefiLlama, gedeckelt durch die Fee Credits der eigenen Gebühren (kann weniger sein, auch 0).'
            : '.');
    };
    const showValue = () => {
      drawChips();
      message.textContent = amountHint(amount0.value) || amountHint(amount1.value);
      if (!info || info.usd0 === undefined || info.usd1 === undefined) return;
      const v0 = typedValue(amount0.value) ?? 0;
      const v1 = typedValue(amount1.value) ?? 0;
      value.textContent = message.textContent ? '' : `Einsatz ≈ ${money(v0 * info.usd0 + v1 * info.usd1)}`;
    };
    for (const input of [amount0, amount1]) input.addEventListener('input', showValue);
    stake.addEventListener('change', () => drawChips());
    const chips = h('div', { class: 'chips range-chips', role: 'group', 'aria-label': 'Range' });
    const drawChips = () => {
      showExpected();
      chips.replaceChildren(
        ...rangeChoice(RANGE_CHIPS, range, aprAt, !gaugeNow() && this.rangeReader.pending(pool), (width) => {
          range = width;
          rangeInput.value = numInput(width);
          drawChips();
        }),
      );
    };
    rangeInput.addEventListener('input', () => {
      range = parseNumber(rangeInput.value);
      drawChips();
    });
    drawChips();
    // (opened before the liquidity at the price was read, or long after: the numbers follow)
    if (!pool.gauge && depthReadable(pool)) void this.rangeReader.readNow(pool).then(() => drawChips());
    const tokenField = (input: HTMLInputElement, token: TokenRef, balance: bigint) => {
      const { symbol, decimals } = token;
      return h(
        'div',
        { class: 'field' },
        h('span', { class: 'logo-line' }, tokenAvatar(symbol, pool.networkId, token.address), `${symbol} (im Wallet ${formatAmount(balance, decimals)})`),
        input,
        shareButtons(input, (share) => fieldAmount(formatUnitsPlain(shareOf(balance, share), decimals)), symbol, balance > 0n),
      );
    };
    const steady = steadyApy(pool);
    // tokens the app does not know (gambles, new tokens): GoPlus is asked for traps; a honeypot is refused
    const safety = h('div', { class: 'token-safety' });
    let unsafe: string | undefined;
    // what the pool holds now against what its source counted, and its price against the market's
    const health = h('div', { class: 'pool-health' });
    const hookBox = h('div', { class: 'hook-fee-place' }, pool.hook ? hookFeeBox(pool.hook) : null);
    this.openDialog(
      `Position anlegen · ${pool.pair}`,
      [
        h('div', { class: 'trade-preview' }, pairLogos(pairSymbols(pool.pair), 'normal', pool.networkId, pool.tokens), h('span', { class: 'logo-line small muted' }, inlineLogo(dexLogoUrl(pool.dex), 'dex', pool.dex), inlineLogo(chainLogoUrl(pool.chain)), `${pool.dex} · ${pool.chain}`)),
        h(
          'p',
          { class: 'small muted' },
          `${poolVenue(pool)} auf ${pool.chain}. APR ${percent(pool.apy)}${steady !== undefined ? `, Ø 30 Tage ${percent(steady)}` : ''} (Durchschnitt aller Positionen im Pool).`,
        ),
        hookBox,
        status,
        health,
        safety,
        body,
        message,
      ],
      'Weiter',
      () => {
        if (!info) return false;
        message.textContent = '';
        if (unsafe) {
          message.textContent = unsafe;
          return false;
        }
        const chosen = info;
        const pay = payToken.value === '' ? undefined : payChoices[Number(payToken.value)];
        message.textContent = [amount0, amount1, ...(pay ? [payAmount] : [])].map((input) => amountHint(input.value)).find(Boolean) ?? '';
        if (message.textContent) return false;
        const amounts = { amount0: typedAmount(amount0.value), amount1: typedAmount(amount1.value) };
        if (pay && typedValue(payAmount.value) !== undefined) {
          const target = zapTarget(chosen);
          void this.trader
            .prepareSwap({ chainId: chosen.chainId, tokenIn: pay.address, tokenOut: target.address, amount: typedAmount(payAmount.value), byHand: true })
            .then(this.whileOpen((swap) => this.confirmZap(swap, { info: chosen, ...amounts, rangePercent: range, stake: stake.checked })))
            .catch((error) => {
              message.textContent = tradeErrorText(error);
            });
          return false;
        }
        void this.trader
          .planCreate({ info: chosen, ...amounts, rangePercent: range, stake: stake.checked })
          .then(this.whileOpen((plan) => this.confirmCreate(plan)))
          .catch((error) => {
            message.textContent = tradeErrorText(error);
          });
        return false;
      },
    );
    void this.trader
      .poolInfo({ chainId, dex, tokens: pool.tokens, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address })
      .then((read) => {
        info = read;
        status.textContent = `Preis jetzt: ${price(read.price)} ${read.token1.symbol} je ${read.token0.symbol} · Pool ${keyLabel(read.dex, read.key)}`;
        // first of all what a swap costs there, where a hook has a say in it
        if (read.hook) {
          hookBox.replaceChildren(
            hookFeeBox(read.hook, 'Beim Anlegen tauscht die App meist etwa die Hälfte deines Einsatzes in diesem Pool. Bringst du beide Token im passenden Verhältnis mit, fällt der Tausch weg.'),
          );
        }
        const doubt = poolDoubt(read);
        if (doubt) health.appendChild(doubtLine(doubt));
        void this.trader
          .poolDepth({ chainId, dex, tokens: pool.tokens!, fee: pool.fee, tickSpacing: pool.tickSpacing, feePool: pool.feePool, address: pool.address })
          .then((depth) => {
            const gone = emptiedWarning(poolLook(depth).heldUsd, countedBefore(pool));
            if (gone) health.prepend(h('p', { class: 'warning small' }, `⚠ ${gone}`));
          })
          .catch(() => undefined);
        const both = [read.token0, read.token1];
        const unknown = strangers(read.chainId, both.map(({ address }) => address), both.map(({ symbol }) => symbol));
        if (unknown.length) {
          const names = unknown.map((index) => `${both[index]!.symbol} (${shortAddress(both[index]!.address)})`);
          health.appendChild(h('p', { class: 'warning small pool-unchecked' }, `⚠ ${uncheckedText(names, false)} Vergleiche vorher die Adresse.`));
        }
        for (const coin of falseDollars(read.chainId, both.map(({ address }) => address), both.map(({ symbol }) => symbol))) {
          health.appendChild(h('p', { class: 'warning small pool-false-dollar' }, `⚠ ${falseDollarText(coin)}`));
        }
        const known = new Set(knownTokens(read.chainId));
        const request = this.hooks.platform.request;
        for (const token of [read.token0, read.token1]) {
          if (known.has(token.address) || !request) continue;
          void tokenSafety((req, ms) => request(req, ms), read.chainId, token.address, token.symbol).then((verdict) => {
            if (!verdict) return;
            if (verdict.block) unsafe ??= `${verdict.block} Die App legt hier keine Position an.`;
            for (const line of [verdict.block, ...verdict.warnings].filter(Boolean)) {
              safety.appendChild(h('p', { class: verdict.block === line ? 'error small' : 'warning small' }, `⚠ ${line}`));
            }
          });
        }
        payChoices = (this.balances?.tokens ?? []).filter(
          (token) =>
            token.chainId === read.chainId &&
            token.amount > 0n &&
            token.address !== read.token0.address &&
            token.address !== read.token1.address &&
            // ETH already counts for wrapped ETH of the pool
            !(token.address === undefined && read.ethFor !== undefined),
        );
        payToken.appendChild(h('option', { value: '' }, 'Keinen'));
        payChoices.forEach((token, index) =>
          payToken.appendChild(h('option', { value: String(index) }, `${token.symbol} (im Wallet ${formatAmount(token.amount, token.decimals)})`)),
        );
        const payShares = shareButtons(
          payAmount,
          async (share) => {
            const token = payToken.value === '' ? undefined : payChoices[Number(payToken.value)];
            if (!token) return payAmount.value;
            return fieldAmount(formatUnitsPlain(shareOf(token.address ? token.amount : await this.trader.maxNative(token.chainId), share), token.address ? token.decimals : 18));
          },
          'des anderen Tokens',
        );
        const zap = payChoices.length
          ? this.details(
              'zap',
              'Mit einem anderen Token bezahlen',
              h(
                'p',
                { class: 'small muted' },
                `Die App tauscht ihn zuerst in ${zapTarget(read).symbol} (bester Weg über alle DEXe), dann legt sie die Position mit allem an.`,
              ),
              h('label', { class: 'field' }, h('span', {}, 'Token'), payToken),
              h('div', { class: 'field' }, h('span', {}, 'Betrag'), payAmount, payShares),
            )
          : null;
        append(body, [
          tokenField(amount0, read.token0, read.balance0),
          tokenField(amount1, read.token1, read.balance1),
          value,
          zap,
          read.ethFor !== undefined && read.ethAvailable > 0n
            ? h('p', { class: 'small muted' }, `Im Wallet-Betrag von ${read.ethFor === 0 ? read.token0.symbol : read.token1.symbol} ist ETH enthalten: die App wandelt es vorher um (etwas bleibt fürs Gas).`)
            : null,
          h('h3', {}, 'Range um den Preis'),
          chips,
          h('label', { class: 'field' }, h('span', {}, '± Prozent'), rangeInput),
          read.farm
            ? switchRow(
                `In die Farm (${read.farm.reward}-Rewards)`,
                stake,
                `${dexInfo(read.dex).name} zahlt ${read.farm.reward} nur für Positionen in der Farm${read.feesToVoters ? '; die Handelsgebühren des Pools gehen an die Voter' : ''}. Die Position bleibt dabei in deinem Wallet.`,
              )
            : read.gauge && dexInfo(read.dex).masterChef
              ? switchRow(
                  `In die Farm (${dexInfo(read.dex).farming}-Rewards)`,
                  stake,
                  `${dexInfo(read.dex).name} zahlt ${dexInfo(read.dex).farming} nur für Positionen im MasterChef (der Farm); dort verdient die Position weiter ihre Handelsgebühren. Ohne veCAKE-Boost gerechnet.`,
                )
              : read.gauge
              ? switchRow(
                  'Staken (Rewards statt Handelsgebühren)',
                  stake,
                  `${dexInfo(read.dex).name} zahlt die ${dexInfo(read.dex).gaugeReward ?? 'AERO'}-Rewards nur für gestakte Positionen.`,
                )
              : dexInfo(read.dex).farming
                ? h(
                    'p',
                    { class: 'small muted' },
                    `Der Pool hat gerade keine Farm: die Position verdient keine ${dexInfo(read.dex).farming}-Rewards${read.feesToVoters ? ' und keine Handelsgebühren (die gehen an die Voter)' : ', nur Handelsgebühren'}.`,
                  )
                : h('p', { class: 'small muted' }, `${dexInfo(read.dex).name}: die Position verdient Handelsgebühren, solange der Preis in der Range ist.`),
          expected,
          h(
            'p',
            { class: 'small muted' },
            'Ein Token reicht: die App tauscht den passenden Teil im selben Pool. Danach wählst du, wie der Bot die Position verwaltet.',
          ),
        ]);
        showExpected();
      })
      .catch((error) => {
        status.textContent = '';
        message.textContent = tradeErrorText(error);
      });
  }

  private confirmCreate(plan: CreatePlan): void {
    this.openDialog(
      'Position anlegen?',
      [
        h('p', { class: 'big' }, plan.lines[0]!),
        plan.info.hook ? hookFeeBox(plan.info.hook, hookFeeOfPlan(plan)) : null,
        ...plan.lines.slice(1).map((line) => h('p', { class: 'small break' }, line)),
        ...plan.warnings.map((warning) => h('p', { class: 'warning small' }, `⚠ ${warning}`)),
        h(
          'p',
          { class: 'small muted' },
          'Es folgen mehrere Transaktionen (Freigaben, Tausch, Anlegen, Staken). Bricht eine ab, bleiben die Token im Wallet.',
        ),
      ],
      'Jetzt anlegen',
      () => {
        void this.runTrade('Position anlegen', async (progress) => {
          const at = Date.now();
          const spent = await this.trader.watchSpending(plan.info.chainId, [plan.info.token0.address, plan.info.token1.address]).catch(() => undefined);
          const result = await this.createOnRecord(plan, progress);
          await this.afterCreate(plan, result, { at, usd: await spent?.() });
        });
        return true;
      },
    );
  }

  /** A swap into one of the pool's tokens, then the new position with everything (asked once for both). */
  private confirmZap(first: SwapPlan, request: CreateRequest): void {
    const { info } = request;
    const target = first.tokenOut;
    this.swapSheet({
      purse: this.botPurse(),
      title: 'Tauschen und Position anlegen?',
      action: 'Jetzt anlegen',
      label: 'Position anlegen',
      list: true,
      head: [h('h3', {}, `1. Tauschen in ${target.symbol}`)],
      foot: [
        h('h3', {}, '2. Position anlegen'),
        info.hook ? hookFeeBox(info.hook) : null,
        h(
          'p',
          { class: 'small' },
          `${info.token0.symbol}/${info.token1.symbol} ${dexInfo(info.dex).name} ${keyLabel(info.dex, info.key)}, Range ±${num(request.rangePercent)} %${request.stake && info.farm ? ', in der Farm' : request.stake && info.gauge ? ', gestakt' : ''}. Eingesetzt wird das Getauschte${request.amount0.trim() || request.amount1.trim() ? ' und die eingegebenen Beträge' : ''}; die App tauscht im Pool ins Verhältnis.`,
        ),
        h('p', { class: 'small muted' }, 'Bekommt ein Schritt weniger als sein Minimum, bricht die Chain ihn ab. Bricht etwas ab, bleiben die Token im Wallet.'),
      ],
      go: async (now, swap, progress) => {
        const at = Date.now();
        const spent = await this.trader
          .watchSpending(info.chainId, [info.token0.address, info.token1.address, ...(now.nativeIn ? [] : [now.tokenIn.address])])
          .catch(() => undefined);
        const swapped = await swap(now.wayLabel);
        this.hooks.log.push('meldung', undefined, `Getauscht für eine neue Position auf ${chainLabel(info.chainId)}: ${swapped.title} (${now.wayLabel}): ${swapped.swapHash}`);
        // the amounts typed plus what the swap brought, with the pool and the wallet read again
        const add = (typed: string, token: TokenRef) =>
          token.address === target.address ? addAmounts(typed, swapped.received, token.decimals) : typed;
        const fresh = await this.trader.poolInfo({
          chainId: info.chainId,
          dex: info.dex,
          tokens: [info.token0.address, info.token1.address],
          fee: info.key,
          tickSpacing: info.key,
          v4Key: info.v4Key,
        });
        progress('Plane die Position …');
        const plan = await this.trader.planCreate({ ...request, info: fresh, amount0: add(request.amount0, info.token0), amount1: add(request.amount1, info.token1) });
        const result = await this.createOnRecord(plan, progress);
        await this.afterCreate(plan, result, { at, usd: await spent?.() });
      },
    }, first);
  }

  /** Opens the position, in the history from just before it goes out (its end is looked up if the app is closed meanwhile). */
  private createOnRecord(plan: CreatePlan, progress: (text: string) => void): Promise<CreateResult> {
    const { info } = plan;
    const pair = `${info.token0.symbol}/${info.token1.symbol}`;
    const where = `${dexInfo(info.dex).name} ${keyLabel(info.dex, info.key)}`;
    return onRecord(
      this.history,
      { chainId: info.chainId, kind: 'position', title: `Position ${pair} anlegen`, detail: where, dex: info.dex },
      (watch) => this.trader.create(plan, progress, watch),
      ({ tokenId, hash, staked }) => ({ title: `Position #${positionLabel(tokenId)} ${pair} angelegt`, detail: `${where}${staked ? (info.farm ? ', in der Farm' : ', gestakt') : ''}`, hash }),
    );
  }

  /** A position opened while nobody looked (the app was closed before its block): into the bot, as it would have been. */
  private async takeOpened(tx: WalletTx, receipt: TransactionReceipt): Promise<void> {
    if (tx.kind !== 'position' || !isDexId(tx.dex) || receipt.status !== 1 || !this.engine) return;
    const tokenId = this.trader.openedIn(tx.chainId, tx.dex, receipt);
    if (tokenId === undefined) return;
    try {
      await this.engine.addPosition(tx.chainId, tokenId, tx.dex);
      this.botMessage('Conan Money: Position angelegt', `Position #${positionLabel(tokenId)} auf ${chainLabel(tx.chainId)} ist angelegt und in der App. Sieh dir ihre Einstellungen an (Reiter Positionen).`);
    } catch (error) {
      this.hooks.log.push('info', undefined, `Position #${positionLabel(tokenId)} auf ${chainLabel(tx.chainId)}: ${errorText(error)}`);
    }
  }

  /** After the mint: protocol, the position into the bot and the dialog of its settings. `spent`: what it took out of the wallet, for its profit or loss. */
  private async afterCreate(plan: CreatePlan, result: CreateResult, spent: { at: number; usd?: number }): Promise<void> {
    const { info } = plan;
    const pair = `${info.token0.symbol}/${info.token1.symbol}`;
    const stakedText = info.farm ? 'in die Farm gebracht' : 'gestakt';
    this.hooks.log.push(
      'meldung',
      undefined,
      `Neue Position #${positionLabel(result.tokenId)} ${pair} (${dexInfo(info.dex).name}, ${chainLabel(info.chainId)}) aus dem Pool-Finder angelegt${result.staked ? ` und ${stakedText}` : ''}: ${result.hash}`,
    );
    const rest = [
      result.rest0 > 0n ? `${formatAmount(result.rest0, info.token0.decimals)} ${info.token0.symbol}` : '',
      result.rest1 > 0n ? `${formatAmount(result.rest1, info.token1.decimals)} ${info.token1.symbol}` : '',
    ].filter(Boolean);
    this.toast(`Position #${positionLabel(result.tokenId)} angelegt${result.staked ? ` und ${stakedText}` : ''}.${rest.length ? ` Rest im Wallet: ${rest.join(' + ')}.` : ''}`);
    if (spent.usd === undefined) this.hooks.log.push('info', undefined, `Position #${positionLabel(result.tokenId)}: Der Einsatz ließ sich nicht messen (kein Kurs), Gewinn/Verlust zählt ab dem ersten Wert.`);
    const slot = await this.engine!.addPosition(info.chainId, result.tokenId, info.dex, spent.usd === undefined ? undefined : { at: spent.at, usd: spent.usd });
    // the dialog "Neue Position" offers the width asked for (the grid may have made this position wider)
    this.wantedRange.set(slot.id, plan.rangePercent);
    void this.refreshAprAll();
    this.walletChains.add(info.chainId);
    this.newPosition(slot.id);
  }

  /**
   * Runs a swap or a new position after fingerprint/PIN: one at a time, each step as a message. `instead`: asked after a
   * failure, what to show when all is put away, in place of the message.
   */
  private async runTrade(title: string, run: (progress: (text: string) => void) => Promise<void>, instead?: () => (() => void) | undefined): Promise<void> {
    if (this.trading) {
      this.toast('Es läuft schon ein Tausch oder eine neue Position.', true);
      return;
    }
    if (!(await this.authenticate(title))) {
      this.toast('Nicht bestätigt: nichts gesendet.', true);
      return;
    }
    this.trading = true;
    let next: (() => void) | undefined;
    try {
      await run((text) => this.toast(text));
    } catch (error) {
      const text = tradeErrorText(error);
      next = instead?.();
      if (next) this.nothingGoing();
      else this.toast(text, true);
      this.hooks.log.push('warnung', undefined, `${title}: ${text}`);
    } finally {
      this.trading = false;
      this.hooks.log.flush();
      this.loadBalances(0);
      this.drawWhenDone();
    }
    next?.();
  }

  /**
   * Fingerprint, face or PIN before a transfer or removing the wallet, if the app lock asks for it (Einstellungen →
   * Sicherheit). True if confirmed or not needed.
   */
  private async authenticate(title: string): Promise<boolean> {
    const lock = this.hooks.platform.lockStatus();
    if (!lock || !lock.available || !lock.confirmTransactions) return true;
    return this.hooks.platform.authenticate(title);
  }

  // ---------------------------------------------------------------- security

  private securityCard(): HTMLElement | null {
    const lock = this.hooks.platform.lockStatus();
    if (!lock) return null;
    const apply = async (next: Omit<LockStatus, 'available'>, weaker: boolean) => {
      // switching protection off needs the owner too
      if (weaker && lock.available && !(await this.hooks.platform.authenticate('Sicherheit ändern'))) {
        this.render(true);
        return;
      }
      this.hooks.platform.setLock(next);
      this.toast('Gespeichert.');
      setTimeout(() => this.drawWhenDone(), 100);
    };
    const current = { enabled: lock.enabled, timeoutSeconds: lock.timeoutSeconds, confirmTransactions: lock.confirmTransactions };
    const enabled = h('input', { type: 'checkbox', checked: lock.enabled, disabled: !lock.available, 'aria-label': 'App-Sperre' });
    enabled.addEventListener('change', () => void apply({ ...current, enabled: enabled.checked }, !enabled.checked));
    const confirmTx = h('input', {
      type: 'checkbox',
      checked: lock.confirmTransactions,
      disabled: !lock.available,
      'aria-label': 'Überweisungen bestätigen',
    });
    confirmTx.addEventListener('change', () => void apply({ ...current, confirmTransactions: confirmTx.checked }, !confirmTx.checked));
    const timeout = h('select', { 'aria-label': 'Sperren nach', disabled: !lock.available || !lock.enabled });
    for (const [seconds, label] of [
      [0, 'sofort'],
      [60, '1 Minute'],
      [300, '5 Minuten'],
      [900, '15 Minuten'],
      [3600, '1 Stunde'],
    ] as const) {
      const option = h('option', { value: String(seconds) }, label);
      if (seconds === lock.timeoutSeconds) option.selected = true;
      timeout.appendChild(option);
    }
    timeout.addEventListener('change', () => {
      const seconds = Number(timeout.value);
      void apply({ ...current, timeoutSeconds: seconds }, seconds > lock.timeoutSeconds);
    });
    return h(
      'section',
      { class: 'card security' },
      h('h2', {}, 'Sicherheit'),
      lock.available
        ? null
        : h(
            'p',
            { class: 'warning small' },
            '⚠ Auf dem Handy ist keine Displaysperre eingerichtet. Richte in den Android-Einstellungen eine PIN, ein Muster oder einen Fingerabdruck ein: erst dann kann die App sich sperren und Überweisungen absichern.',
          ),
      switchRow(
        'App-Sperre',
        enabled,
        this.isWeb() ? 'Face ID / Touch ID oder Passwort, wenn du nach der Zeit unten zurückkommst. Der Bot läuft gesperrt weiter.' : 'Fingerabdruck, Gesicht oder PIN beim Öffnen. Der Bot läuft gesperrt weiter.',
      ),
      h('label', { class: 'field inline' }, h('span', {}, 'Sperren nach'), timeout),
      switchRow(
        'Transaktionen bestätigen',
        confirmTx,
        this.isWeb() ? 'Überweisungen, Tausche und „Wallet entfernen“ nur mit Face ID / Touch ID oder dem Passwort.' : 'Überweisungen, Transaktionen im Browser und „Wallet entfernen“ nur mit Fingerabdruck oder PIN.',
      ),
    );
  }

  private header(status: EngineStatus): HTMLElement {
    const active = this.accounts.active() ?? this.accounts.list()[0];
    const top = (tab: 'verlauf' | 'einstellungen', name: IconName, dot = false) =>
      h('button', { type: 'button', class: `top-icon open-${tab}`, 'aria-label': labelOf(tab), onclick: () => this.showTab(tab) }, icon(name), dot ? h('span', { class: 'tab-dot' }) : null);
    const state = this.botState(status);
    return h(
      'header',
      { class: 'top home' },
      h(
        'button',
        { type: 'button', class: 'home-account', 'aria-label': `Konto ${active?.name ?? 'Bot-Konto'}, ${state.text}`, onclick: () => this.accountMenu() },
        h('img', { class: 'brand-logo', src: LOGO, alt: '', 'aria-hidden': 'true' }),
        h(
          'span',
          { class: 'home-account-text' },
          h('span', { class: 'home-account-name' }, h('span', {}, active?.name ?? 'Bot-Konto'), icon('chevron')),
          h('span', { class: `small home-bot ${state.tone}` }, h('span', { class: `dot ${state.tone}` }), state.text),
        ),
      ),
      top('verlauf', 'clock'),
      top('einstellungen', 'gear', this.attention(status, undefined).einstellungen),
    );
  }

  /** One line about the bot in the header: whether it runs, when it last looked, what it cannot reach. */
  private botState(status: EngineStatus): { text: string; tone: 'ok' | 'warn' | 'bad' } {
    if (status.networkError) return { text: 'Keine Verbindung', tone: 'bad' };
    const silent = status.chains.filter((chain) => !chain.connected && chain.error).map((chain) => chain.name);
    if (silent.length) return { text: `${silent.length === 1 ? silent[0] : `${silent.length} Chains`} nicht erreichbar`, tone: 'warn' };
    if (!this.hooks.settings.running) return { text: 'Bot ist aus', tone: 'warn' };
    return { text: status.lastCycleAt ? `Bot läuft · geprüft ${time(status.lastCycleAt)}` : 'Bot läuft', tone: 'ok' };
  }

  /** Behind the account in the header: the bot's switch with the chains it reads, and the accounts of the wallet. */
  private accountMenu(): void {
    const status = this.engine ? shownStatus(this.engine.status(), this.hooks.contracts.wrappedGas !== undefined) : undefined;
    if (!status) return;
    const chains = status.chains.map((chain) => {
      const state = chain.connected ? 'ok' : chain.error ? 'bad' : 'idle';
      const gas = chain.balance === undefined ? '' : `${amount(Number(chain.balance))} ${chain.gasSymbol} für Gas`;
      return h(
        'li',
        { class: `menu-chain ${state}` },
        inlineLogo(chainLogoUrl(chain.id)),
        h('span', {}, chain.name),
        h('span', { class: `small ${state === 'bad' ? 'warning' : 'muted'}` }, chain.error ? 'nicht erreichbar' : chain.connected ? gas : 'verbindet …'),
      );
    });
    this.accountsView.listDialog([
      this.backgroundCard(status, true, true),
      status.networkError ? h('p', { class: 'error small' }, `Netzwerk: ${status.networkError}`) : null,
      chains.length ? h('ul', { class: 'menu-chains' }, ...chains) : null,
    ]);
  }

  /** A page behind a button of the overview, with the way back. */
  private subHeader(title: string): HTMLElement {
    return backHeader(title, () => this.showTab(this.returnTo));
  }

  /** A new version of the app: what is new and one button; download, checks and installer come from Updater.java. */
  private updateCard(update: UpdateStatus, status: EngineStatus): HTMLElement | null {
    if (!update.available) return null;
    // (a look for something newer, as at every opening of the app, holds nothing up: the install waits for its end)
    const busy = update.state === 'downloading' || update.state === 'installing';
    const notes = update.notes.length ? h('ul', { class: 'notes small' }, ...update.notes.map((note) => h('li', {}, note))) : null;
    let progress: HTMLElement | null = null;
    if (update.state === 'downloading') {
      const fill = h('div', { class: 'fill' });
      // CSSOM, not a style attribute: the page's CSP allows no inline styles
      fill.style.width = `${Math.max(2, Math.min(100, update.progress))}%`;
      progress = h(
        'div',
        { class: 'progress small' },
        `Lädt … ${update.progress} %${update.size ? ` von ${(update.size / 1_048_576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : ''}`,
        h('div', { class: 'bar' }, fill),
      );
    } else if (update.state === 'installing') {
      progress = h(
        'div',
        { class: 'progress small' },
        this.isWeb()
          ? 'Die neue Version wird geladen, die Seite startet gleich neu.'
          : 'Geprüft. Android fragt jetzt, ob die App aktualisiert werden soll: „Aktualisieren“ bzw. „Installieren“ tippen.',
      );
    } else if (update.state === 'permission') {
      progress = h(
        'div',
        { class: 'progress small' },
        'Einmalig: In den Einstellungen „Apps aus dieser Quelle installieren“ für Conan Money erlauben und zurück in die App. Dann geht das Update von selbst weiter.',
      );
    }
    return h(
      'section',
      { class: 'card update' },
      h(
        'div',
        { class: 'row space' },
        h('h2', {}, 'Update verfügbar'),
        h(
          'button',
          { type: 'button', class: 'primary', disabled: busy, onclick: () => this.installUpdate(status) },
          'Jetzt aktualisieren',
        ),
      ),
      h('p', {}, `Version ${update.latestName ?? '?'} ist da, du hast ${update.currentName}.`),
      notes,
      progress,
      update.error ? h('p', { class: 'error small' }, update.error) : null,
      h(
        'p',
        { class: 'small muted' },
        this.isWeb()
          ? 'Die Web-App lädt die neue Version von GitHub Pages und startet neu. Einstellungen, Tresor und Positionen bleiben; der Bot läuft danach weiter, solange die App offen ist.'
          : 'Die App lädt die neue Version von GitHub, prüft Prüfsumme und Signatur und übergibt sie an Android. Einstellungen, Schlüssel und Positionen bleiben; die App startet neu und der Bot läuft danach von selbst weiter.',
      ),
    );
  }

  private installUpdate(status: EngineStatus): void {
    const open = status.slots.filter((slot) => this.engine?.positionRebalanceOpen(slot.id)).map((slot) => slot.label);
    const go = () => {
      this.hooks.platform.updateInstall();
      this.update(true);
    };
    if (!open.length) {
      go();
      return;
    }
    this.confirm(
      'Gerade läuft ein Rebalance',
      `Bei ${open.join(', ')} ist ein Rebalance oder Compound noch nicht fertig. Das Update startet die App neu; der Bot macht danach an derselben Stelle weiter. Sicherer ist es, ihn erst fertig laufen zu lassen.`,
      'Trotzdem aktualisieren',
      go,
    );
  }

  /** Updater.java changed something: show it; the answer to "Nach Updates suchen" as a message. */
  updateChanged(): void {
    const update = this.hooks.platform.updateStatus();
    if (update && update.state === 'idle') {
      if (this.checkingUpdate) {
        this.checkingUpdate = false;
        if (update.error) this.toast(update.error, true);
        else if (update.available) this.toast(`Version ${update.latestName ?? ''} ist da.`);
        else if (update.message) this.toast(update.message);
      } else if (update.available && update.latestCode !== this.announcedUpdate) {
        // found by the automatic look while the app is open
        this.toast(`Update verfügbar: Version ${update.latestName ?? ''}. In der Übersicht oben „Jetzt aktualisieren“.`);
      } else if (update.message && update.message !== this.lastUpdateMessage) {
        this.toast(update.message);
      }
      if (update.available) this.announcedUpdate = update.latestCode;
      this.lastUpdateMessage = update.message;
    }
    this.update(true);
  }

  /** Choice of the DEX in the tab "DEXe": a grid of tiles with logo, name, chains and the own positions there. */
  private pickDex(dex: DexId | SolanaDex): void {
    this.otherDex = dex;
    this.render(true);
    // its card lies below all the tiles: without this, a tap seemed to do nothing (at once: a redraw stops a glide)
    this.main.querySelector('.dex-detail')?.scrollIntoView({ block: 'start' });
  }

  /** The positions of the app at a DEX, whichever of its sets of contracts they are of. */
  private positionsAt(dex: DexId, slots: readonly SlotStatus[]): number {
    return slots.filter((slot) => shownDex(slotDex(slot.settings)) === dex).length;
  }

  /** The chains of a DEX, whichever of its sets of contracts is there. */
  private chainsOf(dex: DexId): string[] {
    return [...new Set(setsOf(dex).flatMap((set) => dexChainIds(this.hooks.settings, set, this.hooks.contracts)))];
  }

  private dexPicker(slots: readonly SlotStatus[]): HTMLElement {
    const grid = h('div', { class: 'dex-grid dex-picker', role: 'group', 'aria-label': 'DEX' });
    for (const dex of SHOWN_DEX_IDS) {
      const info = dexInfo(dex);
      const count = this.positionsAt(dex, slots);
      const chains = this.chainsOf(dex);
      const logo = dexLogoUrl(dex);
      grid.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `dex-tile${dex === this.otherDex ? ' active' : ''}`,
            'aria-label': info.name,
            'aria-pressed': String(dex === this.otherDex),
            onclick: () => this.pickDex(dex),
          },
          h('span', { class: 'dex-tile-logo' }, inlineLogo(logo, 'dex', info.name)),
          h('span', { class: 'dex-tile-name' }, info.name),
          h('span', { class: 'dex-tile-sub' }, chains.length === 1 ? chainLabel(chains[0]!) : `${chains.length} Chains`),
          count ? h('span', { class: 'dex-tile-count', title: `${count} ${count === 1 ? 'Position' : 'Positionen'}` }, String(count)) : null,
        ),
      );
    }
    // the Solana DEXes (their own bot, src/app/solana-positions.ts)
    for (const dex of SOLANA_DEX_IDS) {
      const count = this.solanaView.positions.list.filter((slot) => slot.dex === dex).length;
      const logo = dexLogoUrl(dex);
      grid.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `dex-tile solana-dex-tile${dex === this.otherDex ? ' active' : ''}`,
            'aria-label': SOLANA_DEX_NAMES[dex],
            'aria-pressed': String(dex === this.otherDex),
            onclick: () => this.pickDex(dex),
          },
          h('span', { class: 'dex-tile-logo' }, inlineLogo(logo, 'dex', SOLANA_DEX_NAMES[dex])),
          h('span', { class: 'dex-tile-name' }, SOLANA_DEX_NAMES[dex]),
          h('span', { class: 'dex-tile-sub' }, 'Solana'),
          count ? h('span', { class: 'dex-tile-count', title: `${count} ${count === 1 ? 'Position' : 'Positionen'}` }, String(count)) : null,
        ),
      );
    }
    return grid;
  }

  /** The card of a Solana DEX in the tab "DEXe": its site, what positions there do, its pools and the own ones. */
  private solanaDexCard(dex: SolanaDex): HTMLElement {
    const info = SOLANA_DEXES[dex];
    const name = SOLANA_DEX_NAMES[dex];
    const logo = dexLogoUrl(dex);
    const positions = this.solanaView.positions.list.filter((slot) => slot.dex === dex).length;
    const finderName = this.hooks.poolFinder.state().pools.find((pool) => pool.solana === dex)?.dex;
    return h(
      'section',
      { class: 'card dex-detail solana-dex' },
      h(
        'div',
        { class: 'dex-detail-head' },
        h('span', { class: 'dex-detail-logo' }, inlineLogo(logo, 'dex', name)),
        h('div', { class: 'dex-detail-name' }, h('h2', {}, name), h('span', { class: 'small muted' }, new URL(info.url).hostname)),
        h('button', { type: 'button', class: 'primary', onclick: () => this.openPage(info.url) }, 'Öffnen', icon('external')),
      ),
      h('div', { class: 'dex-chains' }, h('span', { class: 'chain-chip' }, inlineLogo(chainLogoUrl('solana')), 'Solana')),
      h('div', { class: 'dex-features' }, ...info.features.map((feature) => h('span', { class: 'badge' }, feature))),
      h(
        'p',
        { class: 'small muted' },
        positions
          ? `Deine ${name}-Positionen stehen im Reiter „Positionen“.`
          : `Lege eine ${name}-Position aus dem Pool-Finder an (Chain „Solana“, „Im Bot anlegen“) oder füge unten eine bestehende über ihre Adresse hinzu. Sie erscheint im Reiter „Positionen“; der Bot beobachtet sie oder rebalanced und compoundet sie automatisch.`,
      ),
      h(
        'div',
        { class: 'dex-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              this.poolFilter = { ...this.poolFilter, dex: finderName, chain: 'Solana', currency: undefined, tag: undefined, earns: undefined, holding: undefined, query: finderName ? '' : name };
              this.finderMode = 'pools';
              this.showTab('pools');
            },
          },
          icon('search'),
          'Pools im Finder',
        ),
        positions ? h('button', { type: 'button', class: 'secondary', onclick: () => this.showTab('positionen') }, icon('drop'), `Deine Positionen (${positions})`) : null,
      ),
      h('details', { class: 'dex-about' }, h('summary', {}, `So arbeitet eine Position auf ${name}`), h('p', { class: 'small muted' }, info.text)),
    );
  }

  /** What the bot earns with positions of a DEX, as short chips. */
  private dexFeatures(dex: DexId): string[] {
    const info = dexInfo(dex);
    switch (dex) {
      case 'aero':
        return ['Gebühren', 'AERO-Rewards beim Staken', 'Gauge', 'Pools nach Tick-Spacing'];
      case 'up':
        return ['UP-Rewards beim Staken', 'Gauge', 'Keine Mindest-Stakezeit', 'Pools nach Tick-Spacing'];
      case 'uniswap-v4':
        return ['Gebühren', 'Natives ETH', 'Hooks ohne Delta-Rechte', 'Permit2'];
      case 'quickswap-v3':
      case 'camelot-v3':
        return ['Gebühren', 'Dynamische Gebühr', 'Algebra'];
      case 'pharaoh-v3':
        return ['PHAR-Rewards ohne Staken', 'Gebühren', 'Dynamische Gebühr', 'Pools nach Tick-Spacing'];
      case 'ramses-v3':
        return ['RAM-Rewards ohne Staken (HyperEVM)', 'Gebühren', 'Dynamische Gebühr', 'Pools nach Tick-Spacing'];
      case 'project-x':
      case 'hyperswap-v3':
        return ['Gebühren', 'Kein Gauge', 'HyperEVM', 'Gas in HYPE'];
      case 'blackhole-clmm':
        return [`${info.farming ?? 'Reward'}-Rewards in der Farm`, 'Gebühren an die Voter', 'Dynamische Gebühr', 'Algebra Integral'];
      case 'thena-integral':
        return ['THE-Rewards in der Farm', 'Gebühren-Pools ohne Farm', 'Dynamische Gebühr', 'Algebra Integral'];
      case 'kittenswap':
        return ['KITTEN-Rewards in der Farm', 'Gebühren-Pools ohne Farm', 'Dynamische Gebühr', 'HyperEVM'];
      case 'hybra':
        return ['HYBR-Rewards beim Staken', 'Gebühren an die Voter', 'Pools nach Tick-Spacing', 'Keine Mindest-Stakezeit'];
      case 'supernova-cl':
        return ['NOVA-Rewards in der Farm', 'Gebühren an die Voter', 'Pools nach Tick-Spacing', 'Ethereum'];
      case 'pancake-v3':
        return ['CAKE-Rewards in der Farm', 'Gebühren auch in der Farm', 'Farmen auf BNB Chain', 'Keine Mindest-Stakezeit'];
      case 'fables':
        return ['FABLES-Rewards beim Staken', 'Keine NFTs (Anteile)', 'Dynamische Gebühr', 'Keine Mindest-Stakezeit'];
      case 'nest-cl':
        return ['NEST-Rewards ohne Staken', 'Gebühren an die Voter', 'Dynamische Gebühr', 'HyperEVM'];
      case 'alandale':
        return ['LUTE-Rewards ohne Staken', 'Gebühren an die Voter', 'Dynamische Gebühr', 'Robinhood Chain'];
      case 'community-v3':
        return ['Alle Gebühren an die Liquidität', 'Kein Gauge', 'Aktien-Token von Ondo', 'Ethereum'];
      case 'agni':
        return ['Gebühren', 'Kein Gauge', 'Mantle', 'Gas in MNT'];
      case 'aerodrome':
      case 'velodrome':
        return ['Alle Gebühren an die Liquidität', 'Keine AERO-Rewards mehr', 'Dynamische Gebühr', 'Pools nach Tick-Spacing'];
      default:
        return ['Gebühren', 'Kein Gauge'];
    }
  }

  /** What the bot does with a DEX, longer than the chips. */
  private dexText(dex: DexId): string {
    const info = dexInfo(dex);
    switch (dex) {
      case 'aero':
        return 'Gestakte Positionen verdienen AERO statt der Gebühren. Der Bot rebalanced, compoundet und staked sie wieder; in der Mindest-Stakezeit wartet er, wenn es sich lohnt.';
      case 'up':
        return 'up. (up33.io) ist der eigene DEX der Robinhood Chain, ein Ableger von Aerodrome Slipstream: Pools nach Tick-Spacing, gestakte Positionen verdienen UP statt der Gebühren (die gehen an die Voter, ungestakt bekommt eine Position 90 % ihrer Gebühren). Der Bot rebalanced, compoundet und staked sie wieder; eine Mindest-Stakezeit gibt es dort nicht. Den UP-APR rechnet die App aus der Reward-Rate des Gauges, wie up. und aero.xyz.';
      case 'pancake-v3':
        return 'PancakeSwap-Positionen verdienen Handelsgebühren, in der Farm (MasterChef V3) dazu CAKE. Der Bot bringt neue Positionen in die Farm, holt sie für einen Rebalance heraus (die CAKE kommen mit und werden in die Pool-Tokens getauscht) und bringt die neue wieder hinein; Compound, Erhöhen, Verringern und Abholen gehen, ohne die Farm zu verlassen. In der Farm liegt das NFT im MasterChef, die Position bleibt deine. CAKE-Farmen laufen gerade nur auf der BNB Chain (auf Base, Ethereum und Arbitrum endeten sie im November 2026). Der APR rechnet ohne veCAKE-Boost. Von jeder Gebühr behält PancakeSwap einen Teil (32 bis 34 %, je Pool gelesen); die App rechnet mit dem, was der Liquidität bleibt.';
      case 'sushi-v3':
        return 'Kein Gauge: SushiSwap-V3-Positionen verdienen Handelsgebühren.';
      case 'fluxion':
        return 'Fluxion ist der DEX auf Mantle für tokenisierte Aktien und ETFs (gewrappte xStocks wie wSPYx und wQQQx), eine Kopie von Uniswap V3. Kein Gauge: Positionen verdienen Handelsgebühren (Stufen 0,05 %, 0,3 % und 1 %). Gas bezahlst du in MNT.';
      case 'community-v3':
        return 'CommunityV3 ist Uniswap V3 noch einmal auf Ethereum: Die Verträge sind Byte für Byte dieselben (von der App-Entwicklung an der Chain verglichen), nur die Fabrik hat keinen Besitzer mehr. Deshalb kann niemand einen Teil der Gebühren für das Protokoll abzweigen, sie gehen ganz an die Liquidität. Kein Gauge: Positionen verdienen Handelsgebühren (25 Stufen von 0,01 % bis 5 %). Die meisten Pools halten Aktien-Token von Ondo. Der DEX ist jung (seit September 2026), und wer die Seite communityv3.org betreibt, steht nirgends: Dort fragt dich der Browser der App deshalb erst, ob sie die Wallet benutzen darf. Anlegen, Tauschen und Auflösen gehen ganz in der App, ohne die Seite. Gas bezahlst du in ETH.';
      case 'agni':
        return 'Agni (agni.finance) ist der DEX mit den größten Pools auf Mantle, eine Kopie von PancakeSwap V3 ohne dessen CAKE-Farm: Positionen verdienen Handelsgebühren (Stufen 0,01 %, 0,05 %, 0,25 % und 1 %). Von jeder Gebühr behält Agni einen Teil (32 bis 34 %, je Pool gelesen); die App rechnet mit dem, was der Liquidität bleibt. Anlegen, Tauschen und Auflösen gehen ganz in der App; auf agni.finance fragt dich der Browser der App erst, ob die Seite die Wallet benutzen darf. Gas bezahlst du in MNT.';
      case 'aerodrome':
        return (
          'Das erste Aerodrome auf Base, aus dem im Herbst 2026 Aero wurde. Seine Pools laufen weiter, und in vielen wird noch gehandelt. AERO gibt es dort keine mehr: ' +
          'Die Gauges zahlen seit dem 22.10.2026 nichts, dafür gehen die Handelsgebühren ganz an die Positionen im Wallet. Der Bot rebalanced und compoundet sie, gestaked wird nicht. ' +
          'Aerodrome hat seine Verträge zweimal erneuert; die App kennt alle drei Ausgaben und findet deine Positionen in jeder. Die Pools sind kleiner als die von Aero: ' +
          'Vergleiche im Pool-Finder die APR je Range. Hast du noch eine alte Position im Gauge, verdient sie dort nichts: Hole sie auf aerodrome.finance heraus, dann kannst du ' +
          `sie hier hinzufügen. ${TAKEN_PAGE}`
        );
      case 'velodrome':
        return (
          'Das erste Velodrome auf OP Mainnet, Ink und Unichain, aus dem im Herbst 2026 Aero wurde. Seine Pools laufen weiter. Rewards gibt es dort keine mehr: ' +
          'Die Gauges zahlen seit dem 22.10.2026 nichts, dafür gehen die Handelsgebühren ganz an die Positionen im Wallet. Der Bot rebalanced und compoundet sie, gestaked wird nicht. ' +
          'Die Pools sind klein, bei vielen fehlt der Handel: Vergleiche im Pool-Finder die APR je Range. Hast du noch eine alte Position im Gauge, verdient sie dort nichts: ' +
          `Hole sie auf velodrome.finance heraus, dann kannst du sie hier hinzufügen. ${TAKEN_PAGE}`
        );
      case 'uniswap-v4':
        return 'Kein Gauge: V4-Positionen verdienen Handelsgebühren. Der Bot verwaltet Pools ohne Hook und Pools, deren Hook beim Ein- und Auszahlen keine Beträge verändern darf. Behält ein Hook einen Teil der Tausche, misst die App das und zeigt es groß vor dem Anlegen; nimmt er mehr als 3 %, tauscht sie dort nicht. Natives ETH eines Pools zahlt er aus WETH ein und bekommt es als WETH zurück, dein ETH für Gas bleibt unberührt. Freigaben laufen über Permit2, nur für den Betrag eines Schritts; ab 1.42.0 die an Router und Position-Manager als Signatur in derselben Transaktion (eine Transaktion weniger je Token).';
      case 'quickswap-v3':
      case 'camelot-v3':
        return `Kein Gauge: ${info.name}-Positionen verdienen Handelsgebühren. ${info.name} läuft auf Algebra: ein Pool je Paar mit wechselnder Gebühr, die sich nach der Schwankung richtet. Farming-Belohnungen (Incentives) holt der Bot nicht ab.`;
      case 'pharaoh-v3':
        return 'Pharaoh läuft auf Ramses V3: Pools nach Tick-Spacing wie bei Aero, Gebühr wechselt. Den Großteil des Ertrags zahlt das Gauge als PHAR direkt an die Position, ohne Staken. Der Bot holt die PHAR bei jedem Rebalance und Compound ab und zahlt sie getauscht wieder ein. Andere Rewards des Gauges (z. B. xPHAR) holst du auf phar.gg.';
      case 'ramses-v3':
        return 'Ramses V3 (ramses.xyz) ist derselbe Code wie Pharaoh: Pools nach Tick-Spacing, Gebühr wechselt. Auf HyperEVM zahlt das Gauge RAM direkt an die Position, ohne Staken (oft der größte Teil des Ertrags); der Bot holt die RAM bei jedem Rebalance und Compound ab und zahlt sie getauscht wieder ein. Auf der Robinhood Chain gibt es noch keine Rewards, dort verdienen Ramses-Positionen Handelsgebühren; Ramses hat dort keinen Quoter, die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor (eigener kleiner Quoter, nur in der Simulation, nie auf der Chain).';
      case 'project-x':
        return 'Project X ist der größte DEX auf HyperEVM (der EVM von Hyperliquid), eine Kopie von Uniswap V3: Kein Gauge, Positionen verdienen Handelsgebühren (Stufen 0,01 % bis 2 %). Einen Quoter hat Project X nicht auf der Chain; die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor. Gas bezahlst du in HYPE.';
      case 'hyperswap-v3':
        return 'HyperSwap V3 auf HyperEVM (der EVM von Hyperliquid) ist eine Kopie von Uniswap V3: Kein Gauge, Positionen verdienen Handelsgebühren (Stufen 0,01 % bis 1 %). Einen Quoter hat HyperSwap nicht auf der Chain; die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor. Gas bezahlst du in HYPE.';
      case 'blackhole-clmm':
        return 'Blackhole läuft auf Algebra Integral: Pools nach Tick-Spacing (CL1, CL50, CL200), Gebühr wechselt. Die Handelsgebühren gehen ganz an die Voter, die Position verdient nur in der Farm: BLACK-Rewards. „Staken“ heißt hier Farmen, die Position bleibt dabei in deinem Wallet. Der Bot nimmt sie beim Rebalance aus der Farm, holt die BLACK ab, tauscht sie, legt neu an und bringt die neue Position wieder in die Farm.';
      case 'thena-integral':
        return 'Thena (Integral) läuft auf Algebra Integral: ein Pool je Paar, Gebühr wechselt. In den Farm-Pools gehen die Handelsgebühren ganz an die Voter, die Position verdient nur in der Farm: THE-Rewards. „Staken“ heißt hier Farmen, die Position bleibt dabei in deinem Wallet. Für einige Paare gibt es daneben einen Gebühren-Pool ohne Farm (z. B. BTCB/WBNB): Dort bekommt die Position die Handelsgebühren (Thena behält 12 %); der Bot verwaltet beide.';
      case 'kittenswap':
        return 'KittenSwap ist ein ve(3,3)-DEX auf HyperEVM (der EVM von Hyperliquid) auf Algebra Integral, wie Thena: ein Pool je Paar, Gebühr wechselt. In den Farm-Pools gehen die Handelsgebühren ganz an die Voter, die Position verdient nur in der Farm: KITTEN-Rewards. „Staken“ heißt hier Farmen, die Position bleibt dabei in deinem Wallet. Der Bot nimmt sie beim Rebalance aus der Farm, holt die KITTEN ab, tauscht sie, legt neu an und bringt die neue Position wieder in die Farm. Für WHYPE/USDC und WHYPE/USD₮0 gibt es daneben Gebühren-Pools ohne Farm: Dort bekommt die Position die Handelsgebühren (KittenSwap behält 7,5 %); der Bot verwaltet beide. Einen Quoter hat KittenSwap nicht auf der Chain; die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor. Gas bezahlst du in HYPE.';
      case 'supernova-cl':
        return (
          'Supernova (supernova.xyz) ist ein ve(3,3)-DEX auf Ethereum auf Algebra Integral, gebaut wie Blackhole: Pools nach Tick-Spacing (CL1, CL10, ' +
          'CL50, CL200), Gebühr wechselt. In den Farm-Pools gehen die Handelsgebühren ganz an die Voter, die Position verdient nur in der Farm: ' +
          'NOVA-Rewards. „Staken“ heißt hier Farmen, die Position bleibt dabei in deinem Wallet. Der Bot nimmt sie beim Rebalance aus der Farm, ' +
          'holt die NOVA ab, tauscht sie (über einen Pool von Supernova oder, wenn das mehr bringt, über KyberSwap bzw. Velora), legt neu an und ' +
          'bringt die neue Position wieder in die Farm. Die Farmen sind klein und NOVA hat wenig Liquidität: Schon eine Einzahlung von einigen ' +
          'tausend Dollar senkt die APR deutlich, und der Kurs von NOVA kann schnell fallen. Einen Quoter hat Supernova nicht auf der Chain; die ' +
          'App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor. Gas bezahlst du in ETH.'
        );
      case 'hybra':
        return (
          'Hybra (hybra.finance) ist ein ve(3,3)-DEX auf HyperEVM (der EVM von Hyperliquid), ein Ableger von Blackhole mit Pools wie das erste ' +
          'Aerodrome Slipstream: Pools nach Tick-Spacing, Gebühr wechselt. Die Handelsgebühren gehen ganz an die Voter (auch ungestakt bekommt eine ' +
          'Position keine), gestakt verdient sie HYBR. Das Gauge zahlt sie als rHYBR aus; der Bot löst sie beim Abholen gleich in HYBR ein (gerade zu ' +
          '80 %, der Rest geht an die gHYBR-Halter; 1:1 gäbe es nur als gesperrtes veHYBR oder gHYBR) und zahlt sie getauscht wieder ein. Eine ' +
          'Mindest-Stakezeit gibt es nicht. Einen Quoter hat Hybra nicht auf der Chain; die App rechnet jeden Tausch in einem simulierten Aufruf direkt ' +
          'am Pool vor. Gas bezahlst du in HYPE.'
        );
      case 'fables':
        return (
          'Fables (fables.fi) ist ein DEX auf der Robinhood Chain aus Uniswap-V4-Pools mit eigenem Hook: Gebühr wechselt (bei Aktien nach Handelszeiten), ' +
          'eine Position ist kein NFT, sondern Anteile an einer Range im Hook (die App zeigt die Nummer der Range gekürzt). Gestakt verdient sie FABLES ' +
          'statt der Gebühren (die gehen an die Voter); verteilt wird stündlich nach dem Wert der gestakten Liquidität in der Range, höchstens so viel, ' +
          'wie die eigenen Gebühren an Fee Credits bringen. Die FABLES holt der Bot mit dem Beweis von fables.fi bei jedem Rebalance und Compound ab ' +
          '(eine Abholung gilt für alle Fables-Positionen der Wallet) und zahlt sie getauscht wieder ein. Pools mit ETH (z. B. ETH/USDG) gehen ab 1.41.0: Der Bot rechnet mit WETH, wandelt es für die Einzahlung um und das ausgezahlte ETH gleich zurück. ' +
          (this.isWeb()
            ? 'In der Web-App erreicht die App fables.fi nicht: Die FABLES liest sie aus einer Kopie der Beweise auf GitHub (alle 15 min neu, jeder Beweis an der Chain geprüft); Positionen findet sie über die Logs der Chain.'
            : '')
        );
      case 'nest-cl':
        return (
          'Nest (usenest.xyz) ist ein ve(3,3)-DEX auf HyperEVM aus Algebra-Integral-Pools: ein Pool je Paar, Gebühr wechselt. In den Pools mit ' +
          'Emissionen gehen die Handelsgebühren ganz an die Voter; die Position verdient NEST, solange der Preis in ihrer Range liegt, ohne Staken ' +
          '(sie bleibt in deinem Wallet). Die NEST zählt der Server von Nest für die ganze Wallet und zahlt sie mit seiner Unterschrift aus; der Bot ' +
          'holt sie bei jedem Rebalance und Compound ab (eine Abholung gilt für alle Nest-Positionen der Wallet) und zahlt sie getauscht wieder ein. ' +
          'Antwortet der Server nicht, bleiben die NEST auf app.usenest.xyz abholbar. Gas bezahlst du in HYPE.'
        );
      case 'alandale':
        return (
          'Alandale (app.alandale.xyz) ist ein ve(3,3)-DEX auf der Robinhood Chain, gebaut wie Nest: Algebra-Integral-Pools (ein Pool je Paar, ' +
          'Gebühr wechselt), viele Aktien-Token gegen WETH oder USDG. In den Pools mit Gauge gehen die Handelsgebühren ganz an die Voter; die ' +
          'Position verdient LUTE, solange der Preis in ihrer Range liegt, ohne Staken (sie bleibt in deinem Wallet). Die LUTE zählt der Server von ' +
          'Alandale für die ganze Wallet und zahlt sie mit seiner Unterschrift aus; der Bot holt sie bei jedem Rebalance und Compound ab (eine ' +
          'Abholung gilt für alle Alandale-Positionen der Wallet) und zahlt sie getauscht wieder ein. Die Pools sind klein, LUTE kann schnell ' +
          'fallen. Einen Quoter hat Alandale nicht auf der Chain; die App rechnet jeden Tausch in einem simulierten Aufruf direkt am Pool vor. ' +
          'Gas bezahlst du in ETH. ' +
          (this.isWeb()
            ? 'In der Web-App erreicht die App den Server von Alandale nicht (er erlaubt keine Abfragen aus dem Browser): Die LUTE bleiben auf app.alandale.xyz abholbar.'
            : 'Antwortet der Server nicht, bleiben die LUTE auf app.alandale.xyz abholbar.')
        );
      default:
        return 'Kein Gauge: Uniswap-Positionen verdienen Handelsgebühren.';
    }
  }

  /**
   * The chosen DEX: logo, its site in the browser of the app (the wallet of the app works there), its chains, what
   * the bot earns there, and the ways to its pools and the own positions.
   */
  private dexCard(dex: DexId, positions: number): HTMLElement {
    const info = dexInfo(dex);
    const url = dex === 'aero' ? AERO_URL : info.url;
    const host = new URL(url).hostname;
    const chainIds = this.chainsOf(dex);
    const logo = dexLogoUrl(dex);
    const finderName = this.hooks.poolFinder
      .state()
      .pools.find((pool) => pool.bot !== undefined && shownDex(pool.bot) === dex)?.dex;
    return h(
      'section',
      { class: `card dex-detail${dex === 'aero' ? ' aero' : ''}` },
      h(
        'div',
        { class: 'dex-detail-head' },
        h('span', { class: 'dex-detail-logo' }, inlineLogo(logo, 'dex', info.name)),
        h('div', { class: 'dex-detail-name' }, h('h2', {}, info.name), h('span', { class: 'small muted' }, host)),
        h('button', { type: 'button', class: 'primary', onclick: () => this.openBrowser(url) }, 'Öffnen', icon('external')),
      ),
      h(
        'div',
        { class: 'dex-chains' },
        ...chainIds.map((id) => h('span', { class: 'chain-chip' }, inlineLogo(chainLogoUrl(id)), chainLabel(id))),
      ),
      h('div', { class: 'dex-features' }, ...this.dexFeatures(dex).map((feature) => h('span', { class: 'badge' }, feature))),
      h(
        'p',
        { class: 'small muted' },
        positions
          ? `Neue ${info.name}-Positionen, die du dort mit dieser Wallet anlegst, erscheinen im Reiter „Positionen“ von selbst.`
          : dex === 'aero'
            ? 'Lege deine Position im Browser der App auf aero.xyz an (Base und alle anderen Aero-Chains) oder direkt aus dem Pool-Finder. Sie erscheint danach im Reiter „Positionen“, und du stellst ein, wie der Bot sie verwaltet.'
            : firstSlipstream(dex)
              ? 'Lege eine Position direkt aus dem Pool-Finder an, oder füge unten eine hinzu, die du noch von früher hast. Sie erscheint danach im Reiter „Positionen“, und der Bot rebalanced und compoundet sie wie bei Aero.'
              : `Lege im Browser der App auf ${host} eine ${info.name}-Position an oder direkt aus dem Pool-Finder. Sie erscheint danach im Reiter „Positionen“, und der Bot rebalanced und compoundet sie wie bei Aero.`,
      ),
      h(
        'div',
        { class: 'dex-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'secondary',
            onclick: () => {
              // the finder filtered to this DEX (its name there, if it has pools of it)
              this.poolFilter = { ...this.poolFilter, dex: finderName, chain: undefined, currency: undefined, tag: undefined, earns: undefined, holding: undefined, query: finderName ? '' : info.name };
              this.finderMode = 'pools';
              this.showTab('pools');
            },
          },
          icon('search'),
          'Pools im Finder',
        ),
        positions
          ? h('button', { type: 'button', class: 'secondary', onclick: () => this.showTab('positionen') }, icon('drop'), `Deine Positionen (${positions})`)
          : null,
      ),
      h('details', { class: 'dex-about' }, h('summary', {}, `So verdient eine Position auf ${info.name}`), h('p', { class: 'small muted' }, this.dexText(dex))),
    );
  }

  /**
   * The farms or gauges of a DEX as the pool finder read them from the chain (PancakeSwap's CAKE farms, Aero's and
   * up.'s gauges): how many, the rewards of a day, the best APR of a new position ±1.5 % (in the farm with its fees,
   * in Aero's gauge the rewards), with "Im Bot anlegen". Null for DEXes without such pools.
   */
  private farmsCard(dex: DexId): HTMLElement | null {
    // Algebra's eternal farms (Supernova, Blackhole, Thena, KittenSwap) are read like PancakeSwap's
    const algebra = dex === 'supernova-cl' || dex === 'blackhole-clmm' || dex === 'thena-integral' || dex === 'kittenswap';
    if (dex !== 'aero' && dex !== 'up' && dex !== 'pancake-v3' && !algebra) return null;
    const state = this.hooks.poolFinder.state();
    const pools = state.pools.filter((pool) => pool.bot === dex && pool.gauge && pool.sources?.includes('chain'));
    const chef = dex === 'pancake-v3' || algebra;
    const reward = pools[0]?.gauge?.reward ?? (dexInfo(dex).farming ?? (dex === 'pancake-v3' ? 'CAKE' : dex === 'up' ? 'UP' : 'AERO'));
    const title = chef ? `${reward}-Farmen` : `Pools mit Gauge (${reward})`;
    if (!pools.length) {
      return h(
        'section',
        { class: 'card dex-farms' },
        h('h2', {}, title),
        h(
          'p',
          { class: 'small muted' },
          state.loading
            ? 'Der Pool-Finder liest sie gerade von der Chain …'
            : 'Noch keine Zahlen: Der Pool-Finder liest sie unter „Finden“ → „Pools“ von der Chain.',
        ),
      );
    }
    const WIDTH = 1.5;
    // (as the strip of the row says it)
    const aprOf = (pool: FinderPool): number | undefined => bestRangeAprs(pool.gauge!, RANGE_APR_USD)?.aprs.find(({ percent }) => percent === WIDTH)?.apr;
    const perDay = pools.reduce((sum, pool) => sum + (pool.gauge!.rewardsUsdYear ?? 0) / 365, 0);
    const chains = [...new Set(pools.map((pool) => pool.chainId!).filter(Boolean))];
    // the farms of the Algebra DEXes are small: from 10,000 $ on
    const MIN_TVL = algebra ? 10_000 : 100_000;
    const best = pools
      .filter((pool) => pool.tvlUsd >= MIN_TVL && (pool.gauge!.rewardsUsdYear ?? 0) > 0)
      .map((pool) => ({ pool, apr: aprOf(pool) }))
      .filter((each): each is { pool: FinderPool; apr: number } => each.apr !== undefined && Number.isFinite(each.apr))
      .sort((a, b) => b.apr - a.apr)
      .slice(0, 3);
    const feePill = (pool: FinderPool) =>
      pool.fee !== undefined && !keyedByTickSpacing(dex) ? pipsText(pool.fee) : pool.tickSpacing ? `CL${pool.tickSpacing}` : '';
    const withFees = pools.filter((pool) => pool.gauge!.feesUsdYear !== undefined).length;
    return h(
      'section',
      { class: 'card dex-farms' },
      h('h2', {}, title),
      h(
        'div',
        { class: 'dex-farm-stats' },
        h('div', { class: 'stat' }, h('span', { class: 'label' }, chef ? 'Farmen' : 'Pools'), h('strong', {}, num(pools.length, 0))),
        h('div', { class: 'stat' }, h('span', { class: 'label' }, `${reward} am Tag`), h('strong', {}, `≈ ${compactUsd(perDay)}`)),
        h('div', { class: 'stat' }, h('span', { class: 'label' }, chains.length === 1 ? 'Chain' : 'Chains'), h('strong', {}, chains.length === 1 ? chainLabel(chains[0]!) : num(chains.length, 0))),
      ),
      best.length
        ? h(
            'div',
            { class: 'dex-farm-best' },
            h(
              'p',
              { class: 'small muted' },
              `Beste APR je Range einer neuen Position über ${num(RANGE_APR_USD, 0)} $, sortiert nach ±${num(WIDTH)} % (Pools ab ${compactDollars(MIN_TVL)})`,
            ),
            h(
              'ol',
              { class: 'dex-farm-list' },
              ...best.map(({ pool }) =>
                h(
                  'li',
                  { class: 'dex-farm' },
                  pairLogos(pairSymbols(pool.pair), 'small', pool.networkId, pool.tokens),
                  h(
                    'span',
                    { class: 'dex-farm-name' },
                    h('strong', {}, pool.pair),
                    h('span', { class: 'small muted' }, [feePill(pool), chainLabel(pool.chainId!)].filter(Boolean).join(' · ')),
                  ),
                  h(
                    'button',
                    { type: 'button', class: 'primary small-button create-position', onclick: () => this.createFromFinder(pool) },
                    icon('plus'),
                    'Anlegen',
                  ),
                  rangeStrip(pool.gauge, FINDER_RANGES, pool.tvlUsd),
                ),
              ),
            ),
          )
        : null,
      h(
        'p',
        { class: 'small muted' },
        'Gilt nur, solange der Preis in der Range bleibt. ',
        algebra
          ? `Alle Farmen des DEX von der Chain gelesen (Liste des Gauge-Managers bzw. Voters). ${
              pools.every((pool) => pool.gauge!.lpFeeShare === 0) ? 'Die Gebühren dieser Pools gehen an die Voter. ' : `Gebühren aus dem Volumen der letzten 24 Stunden (${withFees} von ${pools.length} Farmen), ohne den Anteil der Voter. `
            }`
          : chef
          ? `Gebühren aus dem Volumen der letzten 24 Stunden (${withFees} von ${pools.length} Farmen), ohne den Anteil des Protokolls; CAKE ohne veCAKE-Boost. `
          : '',
        state.updatedAt ? `Stand ${clock(state.updatedAt)}.` : '',
      ),
    );
  }

  /** What the start page of the browser shows: the sites that always have the wallet. */
  private browserSites(): BrowserSite[] {
    const seen = new Set<string>();
    const dexSites = (Object.values(DEXES) as DexInfo[])
      .filter((dex) => {
        // (the wallet asks first on a DEX's page the app does not trust by itself: opened from the DEX's own card)
        if (seen.has(dex.url) || !isWalletOrigin(new URL(dex.url).origin)) return false;
        seen.add(dex.url);
        return true;
      })
      .map((dex) => ({ label: dex.name.replace(/ V\d$/, ''), url: dex.url, logo: dexLogoUrl(dex.id), sub: browserHost(dex.url) }));
    return [
      ...dexSites,
      { label: 'DefiLlama Yields', url: 'https://defillama.com/yields', logo: protocolLogoUrl('defillama'), sub: 'Pools und Vaults aller Chains' },
      { label: 'LlamaSwap', url: 'https://swap.defillama.com/', logo: protocolLogoUrl('llamaswap'), sub: 'Tauschen über alle Aggregatoren' },
    ];
  }

  private openBrowser(url = AERO_URL): void {
    this.browserView.open(url);
  }

  /** Every page opens in the app's own browser (on the iPhone, where there is none, in the browser of the device). */
  private openPage(url: string): void {
    this.browserView.open(url);
  }

  /** Dollar price of a token from the wallet's price oracle of its chain (undefined if it has none). */
  async tokenUsd(chainId: string, token: string): Promise<number | undefined> {
    return (await this.wallet.oracle(chainId))?.usd(token);
  }

  /** What lies at an address of Solana, for the search of the pool finder. */
  solanaPlace(address: string): Promise<SolanaPlace> {
    return this.solanaView.positions.placeAt(address);
  }

  /** Solana positions the bot has a transaction or tokens of under way ("Rebalance SOL/USDC (Orca, Solana)"). */
  solanaOperations(): string[] {
    const names = { rebalance: 'Rebalance', compound: 'Compound', exit: 'Auflösen', create: 'Anlegen', increase: 'Erhöhen' };
    const { positions } = this.solanaView;
    // a job that pauses after errors or waits for SOL does not keep the screen on
    return positions.list.flatMap((slot) => (slot.job && !slot.retryAt ? [`${slot.job.move ? 'Umzug' : names[slot.job.kind]} ${positions.label(slot)}`] : []));
  }

  /** The Solana wallet of the app (the Solana pages of the browser sign with it). */
  solanaWallet(): SolanaWallet | undefined {
    return this.solanaView.current;
  }

  /** "Im Bot anlegen" of the pool finder: the EVM dialog, or the pools of the pair on Orca or Raydium. */
  private createFromFinder(pool: FinderPool): void {
    if (!pool.solana) {
      this.createDialog(pool);
      return;
    }
    this.solanaView.pairPoolsDialog({
      dex: pool.solana,
      mintA: pool.tokens![0]!,
      mintB: pool.tokens![1]!,
      label: pool.pair,
      ...(pool.fee !== undefined ? { feeRate: pool.fee } : {}),
      ...(meteoraBinStep(pool) !== undefined ? { binStep: meteoraBinStep(pool) } : {}),
      ...(pool.address ? { address: pool.address } : {}),
      // its source's number tells the pool from the others of the pair, as in the reading for the card
      tvlUsd: pool.check?.countedUsd ?? pool.tvlUsd,
      countedUsd: countedBefore(pool),
      expectedApr: (range, usd) => {
        // the finder's table for exactly this width (Meteora: the bins the bot opens for it)
        const gauge = this.rangeReader.gauge(pool, [range]);
        if (!gauge) return undefined;
        const fees = rangeApr(gauge, range, usd, false);
        const rewards = rangeApr(gauge, range, usd, true);
        if (fees === undefined && rewards === undefined) return emptyAtPrice(gauge) ? EMPTY_AT_PRICE : undefined;
        const bins = gauge.bins ? ` (${num(gauge.bins.counts[0]!, 0)} Bins)` : '';
        return (
          `Erwartete APR bei ±${num(range)} %${bins}: ${bigPercent((fees ?? 0) + (rewards ?? 0))}` +
          `${fees !== undefined && rewards !== undefined ? ` (Gebühren ${bigPercent(fees)} + Rewards ${bigPercent(rewards)})` : ''} für ${money(usd)}, ` +
          `solange der Preis in der Range bleibt (${hasBooks(gauge) ? 'nach den Büchern des Pools seit gestern' : 'Gebühren des letzten Tages und Liquidität am Preis von jetzt'}, wie im Pool-Finder).`
        );
      },
    });
  }

  /**
   * The page of the pool itself at its DEX (not the start page): DefiLlama's link to it, for an Aero pool without
   * one the pool page built from the pool's address on chain, at last the DEX's start page.
   */
  private async openPoolPage(pool: FinderPool, button?: HTMLButtonElement): Promise<void> {
    const label = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Öffnet …';
    }
    try {
      // the DEX's own page of the pool where its address is known, else DefiLlama's link
      let url: string | undefined = pool.address && pool.solana ? solanaPoolUrl({ dex: pool.solana, pool: pool.address }) : pool.address ? dexPoolUrl({ bot: pool.bot, chainId: pool.chainId, address: pool.address }) : undefined;
      if (!url && fromLlama(pool)) {
        try {
          url = (await this.poolDetails.details(pool.id)).url;
        } catch {
          url = undefined;
        }
      }
      // a bare start page is no better than the one built below
      if (url && new URL(url).pathname.replace(/\/+$/, '') === '' && pool.bot === 'aero') url = undefined;
      if (!url) url = await this.aeroPoolUrl(pool);
      if (url) {
        this.openPage(url);
        return;
      }
      const start = pool.bot ? dexInfo(pool.bot).url : undefined;
      if (start) {
        this.toast('Kein direkter Link zum Pool gefunden, die Startseite des DEX ist offen.');
        this.openPage(start);
      } else {
        this.openPage(pool.url);
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = label;
      }
    }
  }

  /** app.aero.xyz/pools/<chain>-<pool> of an Aero pool, the pool's address read on chain. */
  private async aeroPoolUrl(pool: FinderPool): Promise<string | undefined> {
    if (pool.bot !== 'aero' || !pool.chainId || pool.tokens?.length !== 2) return undefined;
    try {
      const address = await this.trader.poolAddress({ chainId: pool.chainId, dex: 'aero', tokens: pool.tokens, tickSpacing: pool.tickSpacing });
      return `https://app.aero.xyz/pools/${pool.chainId}-${address}`;
    } catch {
      return undefined;
    }
  }

  /** Overview (`compact`): the switch and what is missing. Settings: permissions, keep awake, manufacturer hint. */
  /** What the phone has to allow so that the bot can work and report, and whether it does. */
  private permissions(): { label: string; ok: boolean; action: string; run: () => void }[] {
    const background = this.hooks.platform.backgroundStatus();
    if (!background) return [];
    if (background.web) {
      return background.notificationsPossible
        ? [{ label: 'Benachrichtigungen', ok: background.notifications, action: 'Erlauben', run: () => this.hooks.platform.requestNotifications() }]
        : [];
    }
    return [
      { label: 'Benachrichtigungen', ok: background.notifications, action: 'Erlauben', run: () => this.hooks.platform.requestNotifications() },
      {
        // the label tells the state: "aus" is what the bot needs, "an" with its button is what is missing
        label: background.batteryOptimizationOff ? 'Akku-Optimierung aus: läuft auch im Standby' : 'Akku-Optimierung an: im Standby kann der Bot aussetzen',
        ok: background.batteryOptimizationOff,
        action: 'Ausschalten',
        run: () => this.hooks.platform.requestBatteryExemption(),
      },
      {
        label: background.exactAlarms ? 'Genaue Weckzeiten' : 'Genaue Weckzeiten fehlen: der Bot kann verspätet prüfen',
        ok: background.exactAlarms,
        action: 'Erlauben',
        run: () => this.hooks.platform.requestExactAlarms(),
      },
    ];
  }

  /** On the overview, only when there is something to do: the bot is off, or the phone may stop it. */
  private backgroundNotice(status: EngineStatus): HTMLElement | null {
    if (!this.hooks.settings.running) return this.backgroundCard(status, true);
    // (the notifications have their own card above)
    const missing = this.permissions().filter((entry) => !entry.ok && entry.label !== 'Benachrichtigungen');
    if (!missing.length) return null;
    return h(
      'div',
      { class: 'notice-rows' },
      ...missing.map((entry) => h('div', { class: 'notice-row', role: 'status' }, icon('info'), h('span', {}, entry.label), h('button', { type: 'button', class: 'link', onclick: entry.run }, entry.action))),
    );
  }

  private backgroundCard(status: EngineStatus, compact: boolean, inMenu = false): HTMLElement {
    const settings = this.hooks.settings;
    const background = this.hooks.platform.backgroundStatus();
    // the web app (iPhone): no background; the bot checks while the app is open
    const web = background?.web === true;
    const running = h('input', { type: 'checkbox', checked: settings.running, 'aria-label': 'Bot im Hintergrund' });
    const setRunning = (on: boolean) => {
      this.act(() => {
        this.hooks.setRunning(on);
        if (on) this.askNotifications();
        return on
          ? web
            ? 'Der Bot prüft jetzt, solange die App offen ist.'
            : 'Der Bot läuft jetzt im Hintergrund, auch wenn die App geschlossen ist.'
          : 'Bot ist aus: es wird nichts mehr geprüft oder gesendet.';
      });
      // (the menu behind the account says what is now)
      if (inMenu) this.accountMenu();
    };
    running.addEventListener('change', () => {
      if (!running.checked && this.engine?.rebalanceOpen()) {
        running.checked = true; // stays on unless confirmed
        this.confirm('Bot ausschalten?', `${OPEN_OPERATION_WARNING} bis du den Bot wieder einschaltest.`, 'Trotzdem ausschalten', () =>
          setRunning(false),
        );
        return;
      }
      setRunning(running.checked);
    });
    const awake = h('input', { type: 'checkbox', checked: settings.keepAwake, 'aria-label': 'Handy wach halten' });
    awake.addEventListener('change', () => {
      this.act(() => {
        this.hooks.updateAppSettings({ keepAwake: awake.checked });
        if (web) return awake.checked ? 'Der Bildschirm bleibt an, solange die App offen ist und der Bot läuft.' : 'Der Bildschirm darf wieder ausgehen.';
        return awake.checked ? 'Das Handy bleibt wach, solange der Bot läuft.' : 'Das Handy darf wieder schlafen.';
      });
    });
    const permissions = this.permissions();
    if (compact) {
      // the notifications have their own card above
      const missing = permissions.filter((entry) => !entry.ok && entry.label !== 'Benachrichtigungen');
      return h(
        'section',
        { class: `card bot-card${settings.running ? ' on' : ''}` },
        switchRow(
          web ? 'Bot' : 'Bot im Hintergrund',
          running,
          settings.running
            ? `${web ? 'Aktiv, solange die App offen ist' : 'Aktiv, auch bei geschlossener App'} · prüft alle ${num(settings.intervalSeconds, 0)} s · zuletzt ${time(status.lastCycleAt)}`
            : 'Aus: es wird nichts geprüft und nichts gesendet.',
        ),
        ...missing.map((entry) => permissionRow(entry.label, entry.ok, entry.action, entry.run)),
      );
    }
    const card = h('section', { class: 'card' }, h('h2', {}, web ? 'Bot und Benachrichtigungen' : 'Hintergrund und Berechtigungen'));
    if (web) {
      append(card, [
        ...permissions.map((entry) => permissionRow(entry.label, entry.ok, entry.action, entry.run)),
        switchRow(
          'Bildschirm anlassen',
          awake,
          'Hält den Bildschirm an, solange die App offen ist und der Bot läuft: Er prüft dann durchgehend. Am besten am Ladekabel.',
        ),
        this.details(
          'iphone-hintergrund',
          'Warum läuft der Bot auf dem iPhone nicht im Hintergrund?',
          h(
            'p',
            { class: 'small' },
            'iOS hält Web-Apps an, sobald sie nicht mehr auf dem Bildschirm sind; auch eine eigene App dürfte nicht dauernd im Hintergrund laufen. Rund um die Uhr geht es so: ein altes iPhone oder iPad am Ladekabel mit offener App und „Bildschirm anlassen“, ein Android-Handy mit der Android-App, oder der Rechner-Bot auf einem PC oder Server (siehe README). Kommst du zurück in die App, holt der Bot eine fällige Prüfung sofort nach.',
          ),
        ),
      ]);
      return card;
    }
    if (background) {
      append(card, permissions.map((entry) => permissionRow(entry.label, entry.ok, entry.action, entry.run)));
      card.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'small-button',
            onclick: () => {
              this.hooks.platform.notify(
                '✅ Rebalanced · Test',
                'So meldet sich die App nach einem Rebalance. Kommt diese Nachricht an, klappen die Benachrichtigungen.',
              );
              this.toast(
                this.hooks.platform.backgroundStatus()?.notifications
                  ? 'Test-Benachrichtigung gesendet. Schau in die Benachrichtigungsleiste.'
                  : 'Benachrichtigungen sind aus: zuerst „Erlauben“ tippen.',
                !this.hooks.platform.backgroundStatus()?.notifications,
              );
            },
          },
          'Test-Benachrichtigung senden',
        ),
      );
    }
    append(card, [
      switchRow('Handy wach halten', awake, 'Reagiert auch im Tiefschlaf sofort, braucht aber mehr Akku. Ohne: im Tiefschlaf prüft Android eventuell nur alle 10–15 Minuten.'),
      this.details(
        'hersteller',
        'Hinweis für Xiaomi, Samsung, Huawei, Oppo …',
        h(
          'p',
          { class: 'small' },
          'Manche Hersteller beenden Apps im Hintergrund trotzdem. Stell dann in den App-Einstellungen unter Akku „Keine Einschränkungen“ ein und erlaube „Autostart“, falls es das gibt.',
        ),
        h('button', { type: 'button', class: 'small-button', onclick: () => this.hooks.platform.openAppSettings() }, 'App-Einstellungen öffnen'),
      ),
    ]);
    return card;
  }

  private totalCard(status: EngineStatus): HTMLElement | null {
    const total = resultTotal(this.allSources(status), Date.now());
    if (!total) return null;
    const list = total.pnl ?? [];
    const chosen = list.find((entry) => entry.label === this.pnlPeriod) ?? list[list.length - 1];
    const cls = signClass(chosen?.amount);
    const parts = [
      `Wert jetzt ${money(total.value)}`,
      `${total.positions} ${total.positions === 1 ? 'Position' : 'Positionen'}`,
      total.ended ? `dazu ${total.ended} beendete` : '',
    ].filter(Boolean);
    const periods = h('div', { class: 'segmented pnl-periods', role: 'group', 'aria-label': 'Zeitraum' });
    for (const entry of list) {
      periods.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: entry === chosen ? 'active' : '',
            'aria-label': entry.label,
            onclick: () => {
              this.pnlPeriod = entry.label;
              this.render(true);
            },
          },
          PNL_SHORT[entry.label] ?? entry.label,
        ),
      );
    }
    const { inRange, count, perDay } = this.positionsNow(status);
    const open = openTotal(status, this.solanaView.openEarnings());
    const stat = (label: string, value: string, cls = '') => h('div', { class: `stat ${cls}`.trim() }, h('span', { class: 'label' }, label), h('strong', {}, value));
    const older = total.older
      ? `${total.older === 1 ? '1 Position zählt' : `${total.older} Positionen zählen`} mit dem letzten bekannten Wert (noch nicht neu gelesen oder gerade im Rebalance).`
      : '';
    return h(
      'section',
      { class: 'pnl-card' },
      h('div', { class: 'pnl-total' }, money(total.value)),
      h(
        'div',
        { class: 'worth-line-top' },
        chosen
          ? h('div', { class: `pnl-hero ${cls}` }, h('strong', { class: 'pnl-big' }, money(chosen.amount, total.unit ?? 'USD', true)), h('span', { class: 'pnl-pct' }, `(${percent(chosen.percent, true)})`))
          : h('p', { class: 'muted' }, 'Noch keine Werte aufgezeichnet.'),
        list.length > 1 ? periods : null,
      ),
      chosen?.partial ? h('p', { class: 'small muted' }, `${chosen.label}: die Aufzeichnung ist jünger, also seit ihrem Beginn.`) : null,
      h(
        'div',
        { class: 'card pnl-stats' },
        h('div', { class: 'position-stats' }, open !== undefined ? stat('Offene Erträge', money(open), 'stat-open') : null, perDay > 0 ? stat('Pro Tag', `≈ ${money(perDay)}`) : null, count ? stat('Im Bereich', `${inRange} von ${count}`) : null),
        older ? h('p', { class: 'small muted pnl-older' }, older) : null,
        this.details(
          'gewinn',
          'Gewinn/Verlust genauer',
          h('p', { class: 'small muted' }, `${parts.join(' · ')}. Mit Kursänderung, Gebühren und Rewards, abzüglich Gas.${status.lastReadAt ? ` Stand ${clock(status.lastReadAt)}.` : ''}`),
          earningsBox(total.earnings, 'USD', { gasOpen: total.gasOpen }),
          total.ended ? h('button', { type: 'button', class: 'link small', onclick: () => this.showTab('verlauf', 'beendet') }, 'Beendete Positionen ansehen') : null,
          total.skipped ? h('p', { class: 'small muted' }, `${total.skipped} Position(en) ohne Dollarkurs sind nicht enthalten.`) : null,
        ),
      ),
    );
  }

  /** All positions at a glance: how many are in their range, and what they earn a day at the APR of now. */
  private positionsNow(status: EngineStatus): { inRange: number; count: number; perDay: number } {
    const { positions } = this.solanaView;
    let [inRange, count, perDay] = [0, 0, 0];
    for (const slot of status.slots) {
      const view = slot.bot?.position;
      if (!view || view.empty || isGone(slot)) continue;
      count++;
      // (outside its range it earns nothing, whatever the pool does)
      if (!view.inRange) continue;
      inRange++;
      perDay += this.earningNow(slot, view).perDayUsd ?? 0;
    }
    for (const slot of positions.list) {
      const view = positions.view(slot.id);
      if (!view?.position || view.notOwned || view.position.liquidity === 0n) continue;
      count++;
      if (!view.inRange) continue;
      inRange++;
      perDay += positions.liveApr(slot.id)?.perDayUsd ?? 0;
    }
    return { inRange, count, perDay };
  }

  /** Positions that left the app, with their result: it stays in the total. */
  private endedCard(status: EngineStatus): HTMLElement | null {
    const { positions } = this.solanaView;
    const entries = [
      ...status.ended.map((entry) => ({
        ...entry,
        title: `${entry.pair ? `${entry.pair} ` : ''}${entry.label}`,
        remove: () => this.engine?.removeEnded(entry.id, entry.endedAt),
      })),
      ...positions.endedList.map((entry) => ({
        title: entry.label.replace(', Solana)', ')'),
        chainName: 'Solana',
        endedAt: entry.endedAt,
        reason: entry.reason,
        unit: entry.stats.unit,
        result: finalResult(entry.stats),
        remove: () => positions.removeEnded(entry.id, entry.endedAt),
      })),
    ].sort((a, b) => b.endedAt - a.endedAt);
    if (!entries.length) return null;
    return h(
      'section',
      { class: 'card', id: 'beendet' },
      h('h2', {}, 'Beendete Positionen'),
      h(
        'p',
        { class: 'small muted' },
        'Ihr Ergebnis zählt weiter in „Gewinn/Verlust aller Positionen“: vom ersten bis zum letzten gelesenen Wert, inkl. Gebühren und Rewards, abzüglich Gas.',
      ),
      h(
        'ul',
        { class: 'history' },
        ...entries.map((entry) => {
          const result = entry.result;
          const cls = signClass(result?.amount);
          return h(
            'li',
            {},
            h('strong', {}, entry.title),
            ` · ${entry.chainName}`,
            h('br'),
            result
              ? h('span', { class: cls }, `${money(result.amount, entry.unit ?? 'USD', true)} (${percent(result.percent, true)})`)
              : h('span', { class: 'muted' }, 'kein Wert aufgezeichnet'),
            result ? ` · ${dateTime(result.from)} bis ${dateTime(result.to)}` : '',
            result?.earnings
              ? h(
                  'span',
                  { class: 'small muted ended-earnings' },
                  h('br'),
                  `Verdient ${money(result.earnings.earned, entry.unit ?? 'USD', true)}, gegen nur halten ${money(result.earnings.versusHold, entry.unit ?? 'USD', true)}`,
                )
              : null,
            h('br'),
            h('span', { class: 'small muted' }, `Beendet ${dateTime(entry.endedAt)}: ${entry.reason}`),
            ' ',
            h(
              'button',
              {
                type: 'button',
                class: 'link small',
                onclick: () =>
                  this.confirm(
                    'Aus der Liste löschen?',
                    `${entry.title} verschwindet aus dieser Liste und zählt nicht mehr im Gewinn/Verlust aller Positionen.`,
                    'Löschen',
                    () => {
                      entry.remove();
                      this.update(true);
                    },
                  ),
              },
              'Löschen',
            ),
          );
        }),
      ),
    );
  }

  private slotCard(slot: SlotStatus): HTMLElement {
    const bot = slot.bot;
    const view = bot?.position;
    const state = stateOf(slot);
    const worth = view ? valueOf(view) : undefined;
    const last = !view && slot.result ? money(slot.result.value, slot.result.unit) : undefined;
    const card = h(
      'section',
      { class: 'card position', id: `slot-${slot.id}`, 'data-key': slot.id },
      positionHead({
        ...pairHead(slot, 'normal'),
        sub: `${dexInfo(slotDex(slot.settings)).name} · ${slot.chainName} · ${MODE_LABELS[slot.settings.mode]}`,
        value: worth ? money(worth.total, worth.unit) : last,
        result: gainLine(slot.result, 'position-gain'),
      }),
      // (in its range the bar below says it; everything else is said in words)
      (state.tone === '' && view) || (view && !view.inRange && state.tone === 'warn' && !slot.ending) || (!view && slot.lastError) ? null : stateBadge(state),
    );

    if (slot.ending) {
      card.appendChild(
        h(
          'p',
          { class: 'alert warn' },
          `${slot.ending.reason} Bestätigt sich das, nimmt die App sie von selbst heraus, meist in ein paar Minuten. ` +
            `Auf der Chain ändert das nichts.${!view ? '' : view.empty ? ` Sie ist leer, deshalb ist ihr Wert 0 ${shownSign()}. Ihr Ergebnis steht danach im Verlauf bei den beendeten Positionen.` : ' Die Zahlen unten sind der letzte bekannte Stand.'}`,
        ),
      );
    }
    if (slot.error) card.appendChild(h('p', { class: 'alert bad' }, slot.error));
    if (bot?.paused) card.appendChild(h('p', { class: 'alert bad' }, `Angehalten: ${bot.paused}`));
    if (slot.lastError) card.appendChild(h('p', { class: 'alert warn small' }, slot.lastError));
    if (bot?.rebalance) {
      const rb = bot.rebalance;
      card.appendChild(
        h(
          'p',
          { class: 'progress' },
          `${runningLabel(rb)} läuft seit ${time(rb.startedAt)}: ${rb.stepName}`,
          rb.retryAt ? ` (Pause bis ${time(rb.retryAt)}${rb.retryReason ? `: ${rb.retryReason}` : ''})` : '',
          rb.pendingTx?.startsWith('https://') ? this.linkButton(rb.pendingTx, 'Transaktion ansehen') : null,
        ),
      );
      if (rb.gasShort) {
        const { symbol, chain } = rb.gasShort;
        card.appendChild(
          h(
            'div',
            { class: 'alert warn gas-short' },
            h(
              'p',
              {},
              `⛽ Im Wallet ist zu wenig ${symbol} für Gas auf ${chain}. Bring etwas ${symbol} auf ${chain} in dein Wallet (ein paar Dollar ` +
                'reichen auf einer L2 für viele Rebalances), dann geht es von selbst weiter. Ein Gas-Wächter im Reiter Bots kauft es künftig nach.',
            ),
            h('button', { type: 'button', class: 'small-button gas-short-bridge', onclick: () => this.openSwapTab('bridge') }, 'Zur Bridge'),
          ),
        );
      }
      if (this.isWeb()) {
        card.appendChild(h('p', { class: 'small muted operation-hint' }, 'Lass die App offen, bis alles fertig ist: Im Hintergrund hält das iPhone sie an.'));
      }
    }

    if (view && bot) {
      const apr = view.apr;
      const current = apr?.current;
      const now = this.earningNow(slot, view);
      const open = openEarnings(view);
      append(card, [
        rangeBlock({ ...rangeOfView(view), symbols: [view.token0, view.token1] }),
        !view.inRange && !view.empty && state.tone === 'warn' && !slot.ending
          ? h(
              'p',
              { class: 'alert warn small out-of-range' },
              icon('info'),
              h('span', {}, `${state.text.replace(': verdient nichts', '')}: verdient gerade nichts${this.whatNow(slot)}`),
            )
          : null,
        // (what is not here any more earns nothing for this wallet)
        isGone(slot) ? null : positionStats({
          open: open ? (open.value !== undefined ? money(open.value, open.unit) : /^(mindestens )?\d/.test(open.detail) ? open.detail : '–') : undefined,
          ...cardApr({
            live: current?.earning === 'nichts' ? 0 : now.apr,
            perDayUsd: now.perDayUsd,
            reading: !apr && view.aprError === undefined,
            earns: view.inRange && !view.empty,
            result: slot.result,
            why: view.apr?.noPrice ? 'ein Token hat keinen Dollarpreis' : view.aprError !== undefined ? 'gerade nicht lesbar, neuer Versuch läuft' : 'wird gemessen, meist nach 10 Minuten da',
            note: now.finder,
          }),
        }),
      ]);
    } else if (!slot.error && !slot.ending) {
      // not read yet (right after a start of the app, a chain that does not answer): the result as last recorded
      card.appendChild(h('p', { class: 'muted' }, slot.lastError ? `Keine Verbindung zu ${slot.chainName}. Die App versucht es weiter.` : 'Daten werden gelesen …'));
    }

    const guard = this.guardOf(slot.id);
    if (guard && view && !view.empty) {
      const { text, watching } = this.guardLine(guard);
      card.appendChild(h('p', { class: `small position-guard${watching ? '' : ' off'}` }, icon('shield'), h('span', {}, text)));
    }
    const waiting = view && bot ? this.waitingRequest(slot, bot) : null;
    if (waiting) card.appendChild(waiting);
    const more = moreSection(`position-${slot.id}`, () => this.slotDetails(slot));
    append(card, [opsRow(...this.slotButtons(slot), more.button), more.body]);
    return card;
  }

  /** What one mostly does with a position now, one or two buttons (the others are behind "Mehr"). */
  private slotButtons(slot: SlotStatus): HTMLElement[] {
    const bot = slot.bot;
    const view = bot?.position;
    if (slot.error || bot?.paused) return [opButton('resume-position', 'Fortsetzen', () => this.act(() => this.engine!.resume(slot.id), 'Fortgesetzt.'), true)];
    if (bot?.rebalance?.retryAt) return [opButton('resume-position', 'Jetzt weiter', () => this.act(() => this.engine!.resume(slot.id), 'Geht weiter.'), true)];
    if (!view || !bot || !this.changeable(slot)) return [];
    if (this.waitsForUser(slot, view)) return [opButton('rebalance-now', 'Neu aufstellen', () => this.rebalanceNow(slot), true)];
    return [opButton('claim-position', 'Abholen', () => this.claimDialog(slot, view)), opButton('increase-position', 'Erhöhen', () => this.increaseDialog(slot, view))];
  }

  /** Outside its range, and the bot does not put it up anew by itself: switched off, only watching, or the pool's price is in doubt. */
  private waitsForUser(slot: SlotStatus, view: PositionView): boolean {
    return !view.inRange && (slot.settings.mode !== 'automatisch' || slot.bot?.priceDoubt !== undefined);
  }

  /** What happens next with a position outside its range, after "verdient gerade nichts". */
  private whatNow(slot: SlotStatus): string {
    const doubt = slot.bot?.priceDoubt;
    if (slot.settings.mode !== 'automatisch') return doubt ? `. ${doubt}.` : '.';
    if (doubt) return `. Der Bot wartet: ${doubt}. ${PRICE_LOSS}.`;
    return slot.bot?.swapDoubt ? `. Der Bot wartet: ${slot.bot.swapDoubt}. ${SWAP_WAITS}` : ', der Bot stellt sie neu auf.';
  }

  /** In a question about a position: its pool's price is off the market right now (said as soon as that is read). */
  private offMarketNote(slot: SlotStatus, loss: string): HTMLElement {
    const note = h('div', { class: 'off-market' });
    const show = (text: string) => note.replaceChildren(h('p', { class: 'warning small' }, `⚠ ${text}. ${loss}`));
    if (slot.bot?.priceDoubt) show(slot.bot.priceDoubt);
    void this.engine!.offMarket(slot.id).then((gap) => {
      if (gap !== undefined) show(offMarketText(gap));
    }, () => undefined);
    return note;
  }

  /** Its liquidity can be changed now: in the wallet, nothing under way. */
  private changeable(slot: SlotStatus): boolean {
    const bot = slot.bot;
    const view = bot?.position;
    return Boolean(view && bot && !bot.request && !view.empty && view.inWallet && !bot.rebalance && !bot.exitRequested && !slot.ending && !slot.error);
  }

  private rebalanceNow(slot: SlotStatus): void {
    if (!this.botRunning()) return;
    const acts = slot.settings.mode === 'automatisch';
    this.openDialog(
      'Jetzt neu aufstellen?',
      [
        h(
          'p',
          {},
          acts
            ? 'Der Bot zieht die Liquidität ab und legt die Position mit der eingestellten Range um den aktuellen Preis neu an, auch wenn sie gerade im Bereich ist.'
            : 'Im Modus „Nur beobachten“ zeigt der Bot im Protokoll nur, was er tun würde.',
        ),
        acts ? this.offMarketNote(slot, `${PRICE_LOSS}.`) : null,
      ],
      'Neu aufstellen',
      () => {
        this.act(() => this.engine!.requestRebalance(slot.id));
        return true;
      },
    );
  }

  /** Behind "Mehr": the result in its parts, the mode, what it earns, all settings and actions. */
  private slotDetails(slot: SlotStatus): Child[] {
    const bot = slot.bot;
    const view = bot?.position;
    const parts: Child[] = [];
    const add = (...children: Child[]) => parts.push(...children);
    if (view && bot) {
      const change = this.changeable(slot);
      const gone = isGone(slot);
      add(
        change
          ? opsRow(
              this.waitsForUser(slot, view) ? opButton('claim-position', 'Abholen', () => this.claimDialog(slot, view)) : null,
              this.waitsForUser(slot, view) ? opButton('increase-position', 'Erhöhen', () => this.increaseDialog(slot, view)) : null,
              opButton('decrease-position', 'Verringern', () => this.decreaseDialog(slot, view)),
              opButton('exit-position', 'Auflösen', () => this.exitDialog(slot, view)),
            )
          : null,
        resultBox(slot.result, { running: Boolean(bot.rebalance), gone, coin: chainInfo(slot.chainId)?.gasSymbol }),
        // (an emptied one in the wallet may still hold fees)
        gone && !(view.inWallet && (openEarnings(view)?.value ?? 0) > 0) ? null : rewardsHero(view, slot.chainId),
        gone ? null : this.merklLine(slot, view),
        gone ? null : this.rangeBox(slot, view),
      );
    } else {
      add(resultBox(slot.result, { running: Boolean(bot?.rebalance), gone: isGone(slot), coin: chainInfo(slot.chainId)?.gasSymbol }));
    }
    add(
      modeSection(slot.settings.mode, (mode) => {
        if (slot.settings.mode === 'automatisch' && this.engine!.positionRebalanceOpen(slot.id)) {
          // only "Automatisch" finishes an open rebalance
          this.confirm(`Auf „${MODE_LABELS[mode]}“ stellen?`, `${OPEN_OPERATION_WARNING} bis du wieder auf „Automatisch“ stellst.`, 'Trotzdem umstellen', () => this.setMode(slot.id, mode));
        } else if (mode === 'automatisch') {
          this.confirm(
            'Automatisch handeln?',
            'Der Bot sendet dann selbst Transaktionen: Rebalance, wenn die Position außerhalb der Range ist, und Auto-Compound. Lass ihn vorher am besten eine Weile „Nur beobachten“.',
            'Ja, automatisch',
            () => this.setMode(slot.id, mode),
          );
        } else {
          this.setMode(slot.id, mode);
        }
      }),
    );

    if (view && bot) {
      add(
        // nothing left to stake, compound or move
        ...(isGone(slot) ? [] : [this.earningsBox(slot, view, bot), this.compoundRow(slot, bot), this.betterPoolHint(slot, view)]),
        h(
          'div',
          { class: 'sections' },
          this.details(
            `wert-${slot.id}`,
            'Zusammensetzung des Werts',
            valueBlock(view),
            h(
              'div',
              { class: 'grid' },
              kv('Nummer', slot.label),
              kv('Preis', `${price(view.price)} ${view.token1} je ${view.token0}`),
              kv('Status', view.empty ? 'leer' : view.inRange ? 'im Bereich' : 'außerhalb der Range'),
              view.farming
                ? kv('In der Farm', view.staked ? `ja (verdient ${view.rewardSymbol ?? 'Rewards'})` : view.hasGauge ? 'nein' : view.feePool ? 'Gebühren-Pool (keine Farm)' : 'der Pool hat gerade keine Farm')
                : null,
              view.hookFee
                ? kv(
                    'Tausch im Pool',
                    view.hookFee.hookPips > 0
                      ? `kostet ${pipsText(view.hookFee.totalPips)}, davon ${pipsText(view.hookFee.hookPips)} für den Hook`
                      : `kostet ${pipsText(view.hookFee.totalPips)} (setzt der Hook)`,
                  )
                : null,
              view.farming
                ? null
                : dexInfo(slotDex(slot.settings)).gauges
                ? kv('Gestakt', view.staked ? `ja (verdient ${view.rewardSymbol ?? 'AERO'})` : view.hasGauge ? 'nein (verdient Gebühren)' : 'kein Gauge')
                : view.dynamicFee
                  ? kv('Gebühr (dynamisch)', view.feeTier !== undefined ? `gerade ${pipsText(view.feeTier)}` : '–')
                  : kv('Gebührenstufe', view.feeTier !== undefined ? pipsText(view.feeTier) : '–'),
              // farms and Fables: staked or not above, the fee of the moment here
              slotDex(slot.settings) === 'fables'
                ? kv('Gebühr (dynamisch)', 'setzt der Hook bei jedem Tausch')
                : view.farming && view.dynamicFee
                ? kv('Gebühr (dynamisch)', view.feeTier !== undefined ? `gerade ${pipsText(view.feeTier)}` : '–')
                : null,
              view.penaltyEndBlock
                ? kv('Mindest-Stakezeit', stakeEnd(view))
                : null,
              bot.gasEth ? kv('Gas bisher', `${amount(bot.gasEth)} ${chainInfo(slot.chainId)?.gasSymbol ?? 'ETH'}`) : null,
            ),
          ),
          bot.history.length
            ? this.details(
                `verlauf-${slot.id}`,
                'Verlauf',
                h('ul', { class: 'events' }, ...bot.history.slice(0, 10).map((entry) => this.historyLine({ chainName: slot.chainName, entry }))),
              )
            : null,
        ),
      );
    }

    const actions = h('div', { class: 'actions position-actions' });
    if (view && !bot?.rebalance && !isGone(slot)) {
      actions.appendChild(h('button', { type: 'button', class: 'secondary', onclick: () => this.rebalanceNow(slot) }, 'Jetzt neu aufstellen'));
    }
    actions.appendChild(h('button', { type: 'button', class: 'secondary', onclick: () => this.slotSettingsDialog(slot) }, 'Einstellungen'));
    const guard = this.guardOf(slot.id);
    if (view && !view.empty && view.inWallet && !bot?.rebalance && !bot?.exitRequested && !slot.ending && !slot.error) {
      actions.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: 'secondary guard-position',
            'aria-label': guard ? 'Positions-Schutz bearbeiten' : 'Positions-Schutz anlegen',
            onclick: () => this.botsView.editDialog('guard', guard, { slotId: slot.id }),
          },
          icon('shield'),
          'Schutz',
        ),
      );
    }
    actions.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: 'danger-link',
          onclick: () => {
            const open = this.engine!.positionRebalanceOpen(slot.id);
            this.confirm(
              'Position entfernen?',
              open
                ? 'Bei dieser Position ist ein Rebalance oder Compound noch nicht fertig. Entfernst du sie jetzt, bleiben die schon abgezogenen Token im Wallet liegen und der Bot kümmert sich nicht mehr darum. Lass ihn besser erst fertig laufen.'
                : 'Der Bot verwaltet sie dann nicht mehr. Die Position selbst bleibt, wie sie ist.',
              open ? 'Trotzdem entfernen' : 'Entfernen',
              () => this.act(() => this.engine!.removePosition(slot.id, open), 'Entfernt.'),
            );
          },
        },
        'Entfernen',
      ),
    );
    add(actions);
    return parts;
  }

  /** What the card of a position says about its protection. */
  private guardLine(guard: GuardBot): { text: string; watching: boolean } {
    const state = this.bots.state(guard.id);
    const watching = guard.enabled && !state.done;
    // a protection that went off is done until "Bearbeiten" starts it again: in the test mode the position stays
    const text = watching
      ? `Geschützt: ${botSummary(guard)}${guard.mode !== 'auto' ? ` (${guard.mode === 'test' ? 'Testmodus' : 'fragt vorher'})` : ''}`
      : !guard.enabled
        ? `Schutz aus: ${botSummary(guard)}`
        : guard.mode === 'test'
          ? `Schutz im Testmodus ausgelöst: ${botSummary(guard)}. Die Position bleibt; „Bearbeiten“ im Reiter Bots startet ihn neu.`
          : `Schutz ausgelöst: ${botSummary(guard)}. Die Position wird aufgelöst.`;
    return { text, watching };
  }

  /** The background runs and nobody pulled the emergency stop: the stablecoin watch may close positions. */
  private pegMayAct(): boolean {
    return this.hooks.settings.running && !this.bots.halted;
  }

  /** A token that only bears the name of a known coin; on a test chain nothing does (its tokens are in no list). */
  private imitates(chainId: string, address: string, symbol: string): boolean {
    return this.hooks.contracts.wrappedGas === undefined && isStranger(chainId, address, symbol);
  }

  /** Does a token count as a dollar? On a test chain by its name, as its tokens are in no list. */
  private isDollar(chainId: string, address: string, symbol: string): boolean {
    return isDollarAt(this.hooks.contracts.wrappedGas === undefined ? chainId : undefined, address, symbol);
  }

  /** The one dollar token of a pair (its index); on a test chain by its name, too. */
  private dollarSide(chainId: string, tokens: readonly { address: string; symbol: string }[]): number | undefined {
    return poolStableIndex(this.hooks.contracts.wrappedGas === undefined ? chainId : '', tokens);
  }

  /** The token with the sentence that says so, if it only bears the name of a known coin. */
  private doubted(chainId: string, token: { address: string; symbol: string }): { address: string; symbol: string; doubt?: string } {
    const { address, symbol } = token;
    const solana = chainId === SOLANA_CHAIN_ID;
    const fake = solana ? famousName(symbol) && this.solanaView.positions.uncheckedOf([address]).length > 0 : this.imitates(chainId, address, symbol);
    return { address, symbol, ...(fake ? { doubt: uncheckedText([symbol], solana) } : {}) };
  }

  /** Closes a position into its other token for the stablecoin watch; why it cannot, or undefined. */
  private exitInto(position: PegPosition, reason: string): string | undefined {
    try {
      if (position.solana) {
        if (this.solanaView.positions.exitPending(position.id)) return undefined;
        void this.solanaView.positions.requestExit(position.id, position.other.address, reason).catch(() => undefined);
      } else if (!this.engine) return 'Keine Wallet in der App.';
      else if (!this.engine.exitPending(position.id)) this.engine.requestExit(position.id, position.other.address, reason);
      return undefined;
    } catch (error) {
      return errorText(error);
    }
  }

  /** Every dollar token of the wallet with where it lies: positions on all chains, vaults and free balances. */
  private dollarHoldings(): PegHolding[] {
    const found = new Map<string, PegHolding>();
    // (on Solana the app's lists are short: the name of a coin has to do there, and the watch waits until it was seen at a dollar)
    const watched = (chainId: string, address: string, symbol: string) =>
      chainId !== SOLANA_CHAIN_ID ? watchedDollar(this.hooks.contracts.wrappedGas === undefined ? chainId : undefined, address, symbol)
      : SOLANA_DOLLARS.has(address) ? 'sure'
      : isDollarToken(symbol) && !currencyAt(chainId, address) ? 'named'
      : undefined;
    const at = (chainId: string, address: string, symbol: string): PegHolding => {
      const key = `${chainId}:${chainId === SOLANA_CHAIN_ID ? address : address.toLowerCase()}`;
      let holding = found.get(key);
      if (!holding) found.set(key, (holding = { chainId, chainName: chainId === SOLANA_CHAIN_ID ? 'Solana' : chainLabel(chainId), address, symbol, ...(watched(chainId, address, symbol) === 'sure' ? {} : { named: true as const }), places: [], positions: [] }));
      return holding;
    };
    const add = (chainId: string, tokens: readonly { address: string; symbol: string }[], position: Omit<PegPosition, 'other'>) => {
      const sides = tokens.map((token) => this.doubted(chainId, token));
      sides.forEach((token, i) => {
        if (watched(chainId, token.address, token.symbol) && !token.doubt) at(chainId, token.address, token.symbol).positions.push({ ...position, other: sides[1 - i]! });
      });
    };
    for (const slot of this.engine?.status().slots ?? []) {
      const view = slot.bot?.position;
      const [address0, address1] = view?.tokenAddresses ?? [];
      if (!view || view.empty || !view.inWallet || slot.bot?.exited || !address0 || !address1) continue;
      add(slot.chainId, [{ address: address0, symbol: view.token0 }, { address: address1, symbol: view.token1 }], { id: slot.id, solana: false, label: `${view.token0}/${view.token1} ${slot.label}` });
    }
    const { positions } = this.solanaView;
    for (const slot of positions.list) {
      const view = positions.view(slot.id);
      if (!view?.position || view.position.liquidity === 0n || view.notOwned) continue;
      add(SOLANA_CHAIN_ID, [view.tokenA, view.tokenB].map((token) => ({ address: token.mint, symbol: token.symbol })), { id: slot.id, solana: true, label: positions.label(slot) });
    }
    for (const token of this.balances?.tokens ?? []) {
      if (token.address && (token.usd ?? 0) >= PEG_MIN_USD && watched(token.chainId, token.address, token.symbol)) at(token.chainId, token.address, token.symbol).places.push('Wallet');
    }
    for (const holding of this.solanaView.holdings()) {
      if ((holding.usd ?? 0) >= PEG_MIN_USD && isDollarToken(holding.symbol) && holding.verified) at(SOLANA_CHAIN_ID, holding.mint, holding.symbol).places.push('Solana-Wallet');
    }
    for (const { vault, usd } of this.vaultView.holdings()) {
      if ((usd ?? 0) >= PEG_MIN_USD && watched(vault.chainId, vault.asset, vault.assetSymbol)) at(vault.chainId, vault.asset, vault.assetSymbol).places.push(`Vault ${vault.name}`);
    }
    return [...found.values()];
  }

  /** Volatilities of pairs (Hyperliquid's candles), shared with the engine where it runs. */
  private volatilities(): PairVolatility | undefined {
    const request = this.hooks.platform.request;
    return this.engine?.pairVolatility() ?? (request ? (this.pairVolatility ??= new PairVolatility((req, ms) => request(req, ms))) : undefined);
  }

  /**
   * Positions a protection can watch: read, in the wallet, not empty, with both token contracts; those on Solana after
   * the EVM ones.
   */
  private guardPositions(): BotPosition[] {
    const engine = this.engine;
    if (!engine) return [];
    const out: BotPosition[] = [];
    const { positions } = this.solanaView;
    const resultOf = (result: PositionResult | undefined): { result?: BotPosition['result'] } => {
      const total = result?.asOf === undefined ? result?.pnl.find((entry) => entry.key === 'gesamt') : undefined;
      return result && total?.percent !== undefined && result.unit === 'USD' ? { result: { percent: total.percent, amount: total.amount, value: result.value, since: result.since } } : {};
    };
    const solana: BotPosition[] = positions.list.flatMap((slot) => {
      const view = this.solanaView.positions.view(slot.id);
      if (!view?.position || view.position.liquidity === 0n || view.notOwned) return [];
      const tokens = [view.tokenA, view.tokenB].map((token) => this.doubted(SOLANA_CHAIN_ID, { address: token.mint, symbol: token.symbol }));
      const stable = [view.tokenA, view.tokenB].findIndex((token) => this.solanaView.positions.isDollar(token));
      return [
        {
          slotId: slot.id,
          chainId: SOLANA_CHAIN_ID,
          pair: tokens.map((token) => token.symbol).join('/'),
          label: SOLANA_DEX_NAMES[slot.dex],
          tokens,
          ...(stable >= 0 ? { stable } : { dollar: { address: SOLANA_USDC, symbol: 'USDC' } }),
          ...resultOf(positions.result(slot)),
          ...(view.feeRate !== undefined ? { feePercent: view.feeRate / 10_000 } : {}),
          solana: true,
          solanaRef: solanaPoolRef(slot, view),
        },
      ];
    });
    for (const slot of engine.status().slots) {
      const view = slot.bot?.position;
      const addresses = view?.tokenAddresses ?? [];
      if (!view || view.empty || !view.inWallet || slot.bot?.exited || addresses.length < 2 || !slot.chainId) continue;
      const tokens = [
        this.doubted(slot.chainId, { address: addresses[0]!, symbol: view.token0 }),
        this.doubted(slot.chainId, { address: addresses[1]!, symbol: view.token1 }),
      ];
      // the pair's dollar token: one of the chain's main ones, else a known smaller one (USDe, GHO, crvUSD …)
      // (never one that only bears the name: the protection would sell the other token for it)
      const smaller = tokens.findIndex((token) => this.isDollar(slot.chainId, token.address, token.symbol) && !token.doubt);
      const stable = this.dollarSide(slot.chainId, tokens) ?? (smaller >= 0 ? smaller : undefined);
      const dollar = knownStables(slot.chainId)[0];
      out.push({
        slotId: slot.id,
        chainId: slot.chainId,
        pair: `${view.token0}/${view.token1}`,
        label: slot.label,
        tokens,
        stable,
        ...(stable === undefined && dollar ? { dollar: { address: dollar, symbol: this.symbolOn(slot.chainId, dollar) } } : {}),
        ...resultOf(slot.result),
        ...(view.hookFee || view.feeTier !== undefined ? { feePercent: (view.hookFee?.totalPips ?? view.feeTier!) / 10_000 } : {}),
        ref: { dex: slotDex(slot.settings), fee: view.feeTier, tickSpacing: view.tickSpacing, feePool: view.feePool, address: view.pool },
      });
    }
    out.push(...solana);
    return out;
  }

  /** The pool switcher of a position, if it has one (the newest). */
  private switcherOf(slotId: string): SwitchBot | undefined {
    const switchers = this.bots.list().filter((bot): bot is SwitchBot => bot.kind === 'switch' && bot.slotId === slotId);
    return switchers[switchers.length - 1];
  }

  /** The protection bot of a position, if it has one (the newest). */
  private guardOf(slotId: string): GuardBot | undefined {
    const guards = this.bots.list().filter((bot): bot is GuardBot => bot.kind === 'guard' && bot.slotId === slotId);
    return guards[guards.length - 1];
  }

  /** Where the price is in the range, and the range the bot uses at the next rebalance. */
  private rangeBox(slot: SlotStatus, view: PositionView): HTMLElement {
    const range = slot.settings.range;
    return nextRange({
      next:
        range.art === 'manuell'
          ? `manuell: −${num(range.unten)} % / +${num(range.oben)} % um den Preis`
          : range.art === 'auto'
            ? 'automatisch: die Breite mit der besten Netto-APR'
            : `wie beim Start: ±${num(view.start?.percent ?? view.next.below)} % um den Preis`,
      nextLower: view.next.priceLower,
      nextUpper: view.next.priceUpper,
      onDialog: () => this.rangeDialog(slot),
    });
  }

  /** What the position earns: AERO rewards when staked or trading fees, both APRs on the switch between them. */
  private earningsBox(slot: SlotStatus, view: PositionView, bot: BotStatus): HTMLElement | null {
    const apr = view.apr;
    const refresh = h('button', { type: 'button', class: 'icon', title: 'APR neu lesen', 'aria-label': 'APR neu lesen' }, icon('refresh'));
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      refresh.classList.add('spin');
      try {
        await this.engine!.refreshApr(slot.id);
      } catch (error) {
        this.toast(errorText(error), true);
      }
      this.drawWhenDone();
    });
    const current = apr?.current;
    const foot = h(
      'div',
      { class: 'apr-foot' },
      h(
        'span',
        { class: 'small muted' },
        !apr
          ? view.aprError !== undefined
            ? 'APR gerade nicht lesbar. Der Bot versucht es bei jeder Prüfung wieder.'
            : 'APR wird gelesen …'
          : current?.earning === 'nichts'
            ? 'Verdient gerade nichts (außerhalb der Range oder leer).'
            : `${apr.windowHours ? `Gemessen über ${num(apr.windowHours, 1)} h · ` : ''}Stand ${clock(apr.updatedAt)}`,
      ),
      refresh,
    );
    const notes = (apr?.notes ?? []).map((note) => h('p', { class: 'small muted' }, note));
    const gauges = dexInfo(slotDex(slot.settings)).gauges;
    if (!gauges || apr?.feesOnly) {
      const extra = dexInfo(slotDex(slot.settings)).positionRewards;
      return h('div', { class: 'position-section' }, h('span', { class: 'label' }, extra ? `Erträge: Handelsgebühren und ${view.rewardSymbol ?? extra}` : 'Erträge: Handelsgebühren'), foot, ...notes);
    }
    const farming = view.farming === true;
    const reward = view.rewardSymbol ?? dexInfo(slotDex(slot.settings)).farming ?? dexInfo(slotDex(slot.settings)).gaugeReward ?? 'AERO';
    if (!view.hasGauge) {
      return h(
        'div',
        { class: 'position-section' },
        h('span', { class: 'label' }, 'Erträge'),
        h(
          'p',
          { class: 'small muted' },
          farming
            ? `Der Pool hat gerade keine Farm: die Position verdient keine ${reward}-Rewards.`
            : 'Für diesen Pool gibt es kein Gauge: die Position verdient nur Handelsgebühren.',
        ),
        foot,
        ...notes,
      );
    }
    const switching = bot.rebalance?.staking;
    const wanted = switching ? switching === 'staken' : bot.stakeRequested;
    const target = wanted ?? view.staked;
    const live = slot.settings.mode === 'automatisch';
    // PancakeSwap's MasterChef: a farmed position earns CAKE and keeps its fees
    const chef = dexInfo(slotDex(slot.settings)).masterChef === true;
    const farmApr = current ? (stakedApr(current, slotDex(slot.settings)) ?? this.fablesApr(slot, view)) : undefined;
    const group = h('div', { class: 'segmented stake-switch', role: 'group', 'aria-label': 'Erträge' });
    for (const stake of [true, false]) {
      const value = stake ? farmApr : current?.fees;
      group.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: `apr-cell${target === stake ? ' active' : ''}`,
            onclick: () => {
              if (target === stake || bot.rebalance || wanted !== undefined) return;
              if (slot.settings.mode === 'aus') {
                this.toast('Die Position ist ausgeschaltet. Wähle erst einen Modus.', true);
                return;
              }
              if (!this.botRunning()) return;
              this.confirm(
                farming
                  ? stake
                    ? `Jetzt in die Farm (${reward}-Rewards)?`
                    : 'Jetzt aus der Farm nehmen?'
                  : stake
                    ? `Jetzt staken (${reward}-Rewards)?`
                    : 'Jetzt entstaken (Gebühren)?',
                [
                  chef
                    ? stake
                      ? `Der Bot zahlt offene Gebühren und den Rest im Wallet wieder ein und bringt die Position in die Farm (das NFT liegt dann im MasterChef, die Position bleibt deine). Danach verdient sie ${reward}-Rewards und weiter Handelsgebühren.`
                      : `Der Bot nimmt die Position aus der Farm. Die ${reward}-Rewards gehen an dein Wallet, werden getauscht und mit dem Rest im Wallet wieder eingezahlt. Danach verdient die Position nur noch Handelsgebühren.`
                    : farming
                    ? stake
                      ? `Der Bot zahlt offene Gebühren und den Rest im Wallet wieder ein und bringt die Position in die Farm (sie bleibt in deinem Wallet). Danach verdient sie ${reward}-Rewards.`
                      : `Der Bot nimmt die Position aus der Farm. Die ${reward}-Rewards gehen an dein Wallet, werden getauscht und mit dem Rest im Wallet wieder eingezahlt. Danach verdient die Position keine ${reward}-Rewards mehr; die Handelsgebühren der Farm-Pools gehen meist ganz an die Voter.`
                    : stake
                      ? `Der Bot sammelt die offenen Gebühren ein, zahlt sie mit dem Rest im Wallet wieder ein und stakt die Position im Gauge. Danach verdient sie ${reward}-Rewards statt Handelsgebühren.`
                      : `Der Bot holt die Position aus dem Gauge. Die ${reward}-Rewards gehen an dein Wallet, werden getauscht und mit dem Rest im Wallet wieder eingezahlt. Danach verdient die Position Handelsgebühren statt ${reward}-Rewards.`,
                  !stake && view.penaltyEndBlock
                    ? ` Achtung: die Mindest-Stakezeit läuft ${stakeEnd(view)}. Vorher verfallen die ${reward}-Rewards seit dem Staken.`
                    : '',
                  stake && !farming ? ' Nach dem Staken gilt die Mindest-Stakezeit des Gauges: wer vorher entstakt, verliert die Rewards seitdem.' : '',
                  ' Dafür sind ein paar Transaktionen nötig (Gas).',
                  slot.settings.stake !== 'auto' ? ' Die Einstellung „Erträge“ für den nächsten Rebalance wird angepasst.' : '',
                  live ? '' : ' Im Modus „Nur beobachten“ zeigt der Bot im Protokoll nur, was er tun würde.',
                ].join(''),
                farming ? (stake ? 'In die Farm' : 'Aus der Farm') : stake ? 'Staken' : 'Entstaken',
                () => this.act(() => this.engine!.requestStake(slot.id, stake)),
              );
            },
          },
          h(
            'span',
            { class: 'apr-name' },
            farming
              ? stake
                ? chef
                  ? `${reward} + Gebühren (Farm)`
                  : `${reward}-Rewards (Farm)`
                : 'Gebühren (ohne Farm)'
              : stake
                ? `${reward}-Rewards (staken)`
                : 'Gebühren (entstaken)',
          ),
          h('strong', {}, apr ? percent(value) : view.aprError !== undefined ? '–' : '…'),
        ),
      );
    }
    let state = farming
      ? view.staked
        ? `In der Farm · verdient ${reward}`
        : chef
          ? `Nicht in der Farm · verdient nur Gebühren`
          : `Nicht in der Farm · verdient keine ${reward}-Rewards`
      : view.staked
        ? `Gestakt · verdient ${reward}`
        : 'Nicht gestakt · verdient Gebühren';
    if (switching || wanted !== undefined) {
      const action = farming ? (target ? 'In die Farm bringen' : 'Aus der Farm nehmen') : target ? 'Staken' : 'Entstaken';
      state = `${action} ${switching ? 'läuft' : 'ist angefordert'} (Fortschritt im Protokoll).`;
    } else if (farmApr !== undefined && current?.fees !== undefined) {
      const better = farmApr >= current.fees;
      if (better !== view.staked) state += ` · ${better ? `${reward}-Rewards` : 'Gebühren'} bringen gerade mehr`;
    }
    return h(
      'div',
      { class: 'position-section' },
      h('span', { class: 'label' }, 'Erträge'),
      group,
      h('p', { class: 'small stake-state' }, state),
      foot,
      ...notes,
    );
  }

  /**
   * The APR a position earns now and what that makes a day. Fables: what staked shares earn is settled off-chain (the
   * bot cannot measure it); the pool finder has it from DefiLlama (`finder`).
   */
  private earningNow(slot: SlotStatus, view: PositionView): { apr?: number; perDayUsd?: number; finder?: string } {
    const current = view.apr?.current;
    if (!current || view.apr?.noPrice) return {};
    const perDay = (apr: number) => (current.valueUsd !== undefined ? (apr / 100 / 365) * current.valueUsd : undefined);
    const walletDex = slotDex(slot.settings);
    if (dexInfo(walletDex).walletRewards && current.earning === 'gebuehren') {
      // Nest and Alandale: the NEST or LUTE are counted off-chain for the wallet; the finder has the pool's APR from DefiLlama
      const tokens = view.tokenAddresses?.slice(0, 2);
      const nest = tokens && tokens.length === 2 ? nestPoolApr(this.hooks.poolFinder.state().pools, slot.chainId, tokens, walletDex) : undefined;
      if (nest !== undefined) {
        const apr = (current.fees ?? 0) + nest;
        return { apr, perDayUsd: perDay(apr), finder: `${view.rewardSymbol ?? 'NEST'} laut DefiLlama (Ø des Pools)` };
      }
    }
    const apr = earningApr(current, slotDex(slot.settings));
    if (apr !== undefined || current.earning !== 'aero') return { apr, perDayUsd: current.perDayUsd };
    // what the stream paid staked liquidity of the pool last week (fables.fi), else DefiLlama's average
    const settled = slotDex(slot.settings) === 'fables' && view.pool ? this.engine?.fablesStakedApr(view.pool) : undefined;
    if (settled !== undefined) return { apr: settled, perDayUsd: perDay(settled), finder: 'FABLES laut fables.fi (letzte abgerechnete Woche)' };
    const finder = this.fablesApr(slot, view);
    if (finder === undefined) return {};
    return { apr: finder, perDayUsd: perDay(finder), finder: 'FABLES laut DefiLlama (Ø der Range)' };
  }

  /**
   * Fables: the APR of staked liquidity in range of the position's pool: what fables.fi settled last week, else the
   * pool finder's (DefiLlama).
   */
  private fablesApr(slot: SlotStatus, view: PositionView): number | undefined {
    const tokens = view.tokenAddresses?.slice(0, 2);
    if (slotDex(slot.settings) !== 'fables' || !tokens || tokens.length < 2) return undefined;
    const settled = view.pool ? this.engine?.fablesStakedApr(view.pool) : undefined;
    return settled ?? fablesPoolApr(this.hooks.poolFinder.state().pools, slot.chainId, tokens);
  }

  /**
   * A campaign of Merkl pays positions in exactly this pool on top of the fees: what, how much and until when. Its
   * rewards are the wallet's, claimed on the overview (staked positions are the gauge's or farm's, not told here).
   */
  private merklLine(slot: SlotStatus, view: PositionView): HTMLElement | null {
    if (view.staked || !view.inWallet || !view.pool) return null;
    const address = view.pool.toLowerCase();
    const campaign = this.hooks.poolFinder.state().pools.find((pool) => pool.merkl && pool.chainId === slot.chainId && pool.address === address)?.merkl;
    if (!campaign || (campaign.endsAt !== undefined && campaign.endsAt < Date.now())) return null;
    const open = this.merkl.state().chains.find((chain) => chain.chainId === slot.chainId);
    return h(
      'p',
      { class: 'small merkl-line' },
      icon('gift'),
      h(
        'span',
        {},
        `Merkl zahlt hier zusätzlich etwa ${percent(campaign.apr)} APR${campaign.symbols?.length ? ` in ${campaign.symbols.join(', ')}` : ''}` +
          `${campaign.endsAt ? ` (bis ${new Date(campaign.endsAt).toLocaleDateString('de-DE')})` : ''}, meist nur, solange der Preis in der Range liegt. ` +
          (open && open.usd > 0 ? `Abholbar auf ${chainLabel(slot.chainId)}: ${money(open.usd)}.` : 'Abholen auf der Übersicht, sobald Merkl sie freigibt.'),
      ),
    );
  }

  /** The same hint at a Solana position: another pool of its pair on Orca, Raydium or Meteora. */
  private solanaPoolHint(ref: SolanaPoolRef, slotId: string): HTMLElement | null {
    let pools = this.hooks.poolFinder.state().pools;
    let found = betterSolanaPool(pools, ref);
    // (one the app puts no money into is none to move to: known once the pool is read, the hint then names the next best)
    while (found && this.rangeReader.checked(found.better).shut) {
      const warned = found.better;
      pools = pools.filter((pool) => pool !== warned);
      found = betterSolanaPool(pools, ref);
    }
    if (!found) return null;
    const { current, better } = found;
    void this.rangeReader.readNow(better);
    return h(
      'div',
      { class: 'pool-hint' },
      h('span', { class: 'pool-hint-icon', 'aria-hidden': 'true' }, icon('info')),
      h(
        'div',
        { class: 'pool-hint-main' },
        h('strong', {}, `Besserer Pool für ${better.pair}`),
        h(
          'span',
          { class: 'small' },
          glue(
            `${solanaPoolName(better)}: Ø 30 Tage ${percent(comparableApy(better))} statt ${percent(comparableApy(current))} in diesem Pool (TVL ${compactUsd(better.tvlUsd)}). ` +
              'Durchschnitt aller Positionen im Pool, nicht deine Range.',
          ),
        ),
        h(
          'div',
          { class: 'pool-hint-actions' },
          h('button', { type: 'button', class: 'small-button', onclick: () => this.createFromFinder(better) }, 'Dort anlegen'),
          // the pool switcher moves the position on its own, now or when a later pool is better
          h(
            'button',
            { type: 'button', class: 'secondary small-button pool-hint-switch', onclick: () => this.botsView.editDialog('switch', this.switcherOf(slotId), { slotId }) },
            this.switcherOf(slotId) ? 'Pool-Wechsler' : 'Von selbst umziehen',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'link small',
              onclick: () => {
                this.poolFilter = { ...this.poolFilter, group: 'all', chain: better.chain, dex: undefined, currency: undefined, tag: undefined, earns: undefined, holding: undefined, query: better.pair.replace('/', ' '), sort: 'apy30', ascending: false };
                this.showTab('pools');
              },
            },
            'Im Pool-Finder vergleichen',
          ),
        ),
      ),
    );
  }

  /**
   * A pool of the same two tokens on the same chain that paid clearly more over 30 days (pool finder), with the way
   * to it: the finder, or a new position there straight from the app.
   */
  private betterPoolHint(slot: SlotStatus, view: PositionView): HTMLElement | null {
    const tokens = view.tokenAddresses?.slice(0, 2);
    if (!tokens || tokens.length < 2) return null;
    const dex = slotDex(slot.settings);
    const hint = betterPool(this.hooks.poolFinder.state().pools, {
      chainId: slot.chainId,
      tokens,
      dex,
      fee: view.feeTier,
      tickSpacing: view.tickSpacing,
      feePool: view.feePool,
      address: view.pool,
    });
    const elsewhere = hint
      ? undefined
      : betterPoolElsewhere(this.hooks.poolFinder.state().pools, {
          chainId: slot.chainId,
          tokens,
          dex,
          fee: view.feeTier,
          tickSpacing: view.tickSpacing,
          feePool: view.feePool,
          address: view.pool,
        });
    const found = hint ?? elsewhere;
    if (!found) return null;
    const { current, better } = found;
    const name = poolVenue(better);
    return h(
      'div',
      { class: 'pool-hint' },
      h('span', { class: 'pool-hint-icon', 'aria-hidden': 'true' }, icon('info')),
      h(
        'div',
        { class: 'pool-hint-main' },
        h('strong', {}, `Besserer Pool für ${better.pair}`),
        h(
          'span',
          { class: 'small' },
          glue(
            `${name} auf ${better.chain}: Ø 30 Tage ${percent(comparableApy(better))} statt ${percent(comparableApy(current))} ` +
              `in diesem Pool (TVL ${compactUsd(better.tvlUsd)}). Durchschnitt aller Positionen im Pool, nicht deine Range.` +
              (elsewhere ? ' Auf einer anderen Chain: mit der Bridge hinbringen (kostet Gebühren und etwas Zeit), selbst oder mit dem Pool-Wechsler.' : ''),
          ),
        ),
        h(
          'div',
          { class: 'pool-hint-actions' },
          elsewhere
            ? h('button', { type: 'button', class: 'small-button pool-hint-bridge', onclick: () => this.openSwapTab('bridge') }, 'Zur Bridge')
            : null,
          h('button', { type: 'button', class: `${elsewhere ? 'secondary ' : ''}small-button`, onclick: () => this.createDialog(better) }, 'Dort anlegen'),
          // the pool switcher can move the position on its own (exit, the bridge for another chain, a new one there)
          h(
            'button',
            {
              type: 'button',
              class: 'secondary small-button pool-hint-switch',
              onclick: () => this.botsView.editDialog('switch', this.switcherOf(slot.id), { slotId: slot.id, ...(elsewhere ? { crossChain: true } : {}) }),
            },
            this.switcherOf(slot.id) ? 'Pool-Wechsler' : 'Von selbst umziehen',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'link small',
              onclick: () => {
                this.poolFilter = { ...this.poolFilter, group: 'all', chain: better.chain, dex: undefined, currency: undefined, tag: undefined, earns: undefined, holding: undefined, query: better.pair.replace('/', ' '), sort: 'apy30', ascending: false };
                this.showTab('pools');
              },
            },
            'Im Pool-Finder vergleichen',
          ),
        ),
      ),
    );
  }

  private compoundRow(slot: SlotStatus, bot: BotStatus): HTMLElement {
    const compound = bot.compound;
    const last = compound.last ? ` · letzter ${relative(compound.last)}` : '';
    let text: string;
    if (compound.auto) {
      // by the gas: the earnings it waits for, those open now and roughly when they get there
      const point =
        compound.targetUsd !== undefined
          ? `bei etwa ${money(compound.targetUsd)} Erträgen (gerade ${money(compound.earnedUsd ?? 0)})`
          : 'sobald sich das Gas lohnt';
      const next = compound.next && compound.next > Date.now() ? ` · nächster ca. ${relative(compound.next)}` : '';
      text = `automatisch ${point}${last}${next}`;
    } else {
      const next = compound.next && compound.next > Date.now() ? relative(compound.next) : 'fällig';
      text = compound.hours > 0 ? `spätestens alle ${compound.hours} h${last} · nächster ${next}` : 'aus';
    }
    return compoundInfo(
      text,
      bot.rebalance
        ? undefined
        : () => {
            if (this.botRunning()) this.act(() => this.engine!.requestCompound(slot.id));
          },
    );
  }

  private addCard(dex: DexId): HTMLElement {
    const chainIds = this.chainsOf(dex);
    const selected = chainIds.includes(this.addChain) ? this.addChain : chainIds[0];
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      placeholder: 'Nummer, z. B. 12345',
      autocomplete: 'off',
      value: this.addValue,
      'aria-label': 'Positionsnummer',
    });
    input.addEventListener('input', () => {
      this.addValue = input.value;
    });
    const chain = h(
      'select',
      { 'aria-label': 'Netzwerk der Position' },
      ...chainIds.map((id) => h('option', { value: id, selected: id === selected }, chainLabel(id))),
    );
    chain.addEventListener('change', () => {
      this.addChain = chain.value;
    });
    const card = h(
      'section',
      { class: 'card', id: 'position-hinzufuegen' },
      h('h2', {}, dex === 'aero' ? 'Vorhandene Position hinzufügen' : `Vorhandene ${dexInfo(dex).name}-Position hinzufügen`),
      h(
        'p',
        { class: 'small muted' },
        dex === 'aero'
          ? 'Für Positionen, die du nicht im Browser der App angelegt hast. Die Nummer steht auf aero.xyz bei der Position. Die Suche findet auch gestakte Positionen.'
          : dex === 'fables'
            ? 'Fables-Positionen haben keine Nummer auf fables.fi: Die Suche liest die Ranges dieser Wallet aus den Logs der Chain (beim ersten Mal gut eine Minute, danach Sekunden; in der Android-App fragt sie auch fables.fi) und prüft jede an der Chain. Die Nummer einer Range (Zahl oder 0x…) kannst du auch eintragen.'
            : dex === 'uniswap-v4'
            ? `Für V4-Positionen dieser Wallet, die du nicht in der App angelegt hast. Die Nummer steht auf ${new URL(dexInfo(dex).url).hostname} bei der Position (und in deren Adresse). Die Suche findet alle Positionen dieser Wallet, auch ältere (beim ersten Mal dauert sie etwas).`
            : firstSlipstream(dex)
              ? `Für Positionen, die du noch von früher hast. Die Nummer steht auf ${new URL(dexInfo(dex).url).hostname} bei der Position. Die Suche findet alle, die in deinem Wallet liegen; eine, die noch im alten Gauge liegt, holst du erst dort heraus (sie verdient da nichts mehr).`
            : `Für V3-Positionen dieser Wallet, die du nicht im Browser der App angelegt hast. Die Nummer steht auf ${new URL(dexInfo(dex).url).hostname} bei der Position (und in deren Adresse).`,
      ),
      h('label', { class: 'field' }, 'Netzwerk', chain),
      h('div', { class: 'row' }, input, h('button', { type: 'button', class: 'primary', onclick: () => void this.addTyped(chain.value, input.value, dex) }, 'Hinzufügen')),
      h(
        'button',
        { type: 'button', class: 'link', onclick: () => void this.search(dex) },
        dex === 'aero' ? 'Positionen der Wallet auf allen Chains suchen (auch gestakte)' : `${dexInfo(dex).name}-Positionen der Wallet auf allen Chains suchen`,
      ),
    );
    const found = this.found?.filter((entry) => shownDex(entry.dex) === dex);
    if (found?.length) {
      const list = h('div', { class: 'found' });
      for (const entry of found) {
        list.appendChild(
          h(
            'button',
            { type: 'button', class: 'secondary', onclick: () => void this.add(entry.chainId, entry.id, entry.dex) },
            `${entry.chainName} #${positionLabel(entry.id)} ${entry.pair} ${entry.inRange ? '(im Bereich' : '(außerhalb'}${entry.staked ? ', gestakt)' : ')'}`,
          ),
        );
      }
      card.appendChild(list);
    }
    return card;
  }

  /** A number typed in: at a DEX with several sets of contracts it says nothing of the set its position is of. */
  private addTyped(chainId: string, id: string, dex: DexId): Promise<void> {
    return this.add(chainId, id, () => this.engine!.setOf(chainId, id, dex));
  }

  private async add(chainId: string, id: string, at: DexId | (() => Promise<DexId>) = 'aero'): Promise<void> {
    if (this.adding || !this.engine) return;
    this.adding = true;
    this.toast('Position wird geladen …');
    try {
      const dex = typeof at === 'string' ? at : await at();
      const slot = await this.engine.addPosition(chainId, id, dex);
      this.addValue = '';
      this.found = this.found?.filter((entry) => entry.id !== id || entry.chainId !== chainId || entry.dex !== dex);
      this.toast('Position hinzugefügt.');
      void this.refreshAprAll();
      this.newPosition(slot.id);
    } catch (error) {
      this.toast(errorText(error), true);
    } finally {
      this.adding = false;
      this.drawWhenDone();
    }
  }

  private async search(dex: DexId = 'aero'): Promise<void> {
    if (!this.engine) return;
    this.toast('Suche Positionen der Wallet auf allen Chains …');
    try {
      const { found, failed, partial } = await this.engine.findPositions(dex);
      this.found = [...(this.found ?? []).filter((entry) => shownDex(entry.dex) !== dex), ...found];
      if (failed.length) this.toast(`Nicht erreichbar: ${failed.join(', ')}.`, true);
      else if (partial.length) {
        this.toast(
          `Auf ${partial.join(', ')} noch nicht alle Positionen gefunden. Tippe noch einmal, die Suche macht dort weiter (oder füge sie mit ihrer Nummer hinzu).`,
          true,
        );
      } else if (!found.length) this.toast('Keine weiteren Positionen gefunden.');
    } catch (error) {
      this.toast(errorText(error), true);
    }
    this.drawWhenDone();
  }

  // ---------------------------------------------------------------- new positions

  /** A position came into the app: ask how the bot should manage it (once the browser is closed). */
  newPosition(slotId: string): void {
    if (!this.newPositions.includes(slotId)) this.newPositions.push(slotId);
    this.showNextNewPosition();
  }

  /** Something the user did in the wallet browser. */
  browserEvent(kind: string, url: string, detail: string): void {
    if (kind === 'state') {
      this.drawBrowserBar();
      return;
    }
    // (what cannot be kept is told where the user looks: over the browser)
    this.browserView.event(kind, url, detail).catch((error) => this.hooks.platform.toast(errorText(error)));
  }

  /** Back from the browser to the app: its pages are gone, or stay open behind it. */
  browserClosed(): void {
    this.browserOpen = false;
    this.drawBrowserBar();
    this.update(true);
    this.refreshLive(5000);
    this.showNextNewPosition();
  }

  private showNextNewPosition(): void {
    if (this.browserOpen || this.dialog || !this.engine) return;
    for (;;) {
      const id = this.newPositions.shift();
      if (!id) return;
      const slot = this.engine.status().slots.find((entry) => entry.id === id);
      if (slot) {
        this.newPositionDialog(slot);
        return;
      }
    }
  }

  /** An increase, decrease or claim that waits for its turn, with "Abbrechen". */
  private waitingRequest(slot: SlotStatus, bot: BotStatus): HTMLElement | null {
    if (!bot.request) return null;
    const what = REQUEST_NAMES[bot.request.kind];
    return h(
      'div',
      { class: 'position-request' },
      h('span', { class: 'tx-icon', 'aria-hidden': 'true' }, icon('clock')),
      h(
        'span',
        { class: 'small' },
        h('strong', {}, `${what} wartet`),
        ` ${bot.request.note?.replace(/^wartet /, '') ?? 'auf die nächste Prüfung (gleich)'}.`,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'secondary small-button cancel-request',
          onclick: () => this.act(() => this.engine!.cancelRequest(slot.id)),
        },
        'Abbrechen',
      ),
    );
  }

  /** The symbol of a token on a chain: from the wallet, the token list, else the short address. */
  private symbolOn(chainId: string, address: string): string {
    const lower = address.toLowerCase();
    const held = (this.balances?.tokens ?? []).find((token) => token.chainId === chainId && token.address?.toLowerCase() === lower);
    return held?.symbol ?? listedToken(chainId, address)?.symbol ?? shortAddress(address);
  }

  /** Tokens a payout can be swapped into without a search: the stablecoins of the chain and what the wallet holds. */
  private payoutTokens(chainId: string): { address: string; symbol: string }[] {
    const tokens = new Map(knownStables(chainId).map((address) => [address, this.symbolOn(chainId, address)]));
    for (const token of this.balances?.tokens ?? []) {
      if (token.chainId !== chainId || !token.address || token.amount <= 0n) continue;
      const address = getAddress(token.address);
      // (a "USDC" somebody sent to the wallet is nothing to be paid out in)
      if (!tokens.has(address) && !this.imitates(chainId, address, token.symbol)) tokens.set(address, token.symbol);
    }
    return [...tokens].map(([address, symbol]) => ({ address, symbol }));
  }

  /** The two tokens of a position (checksummed), or undefined while they are not read. */
  private pairOf(slot: SlotStatus, view: PositionView): [TokenChoice, TokenChoice] | undefined {
    const addresses = view.tokenAddresses ?? [];
    if (!slot.chainId || addresses.length < 2) return undefined;
    return [
      { value: getAddress(addresses[0]!), symbol: view.token0 },
      { value: getAddress(addresses[1]!), symbol: view.token1 },
    ];
  }

  /**
   * Where an exit, decrease or claim pays out: both tokens as they come; all in one token of the pool (the bot swaps
   * the other one in the pool of the position); or any other token, the gas coin, a stablecoin, a token of the wallet
   * or one from the list (the app swaps the payout over the best way of all DEXes and aggregators afterwards).
   */
  private payoutField(
    slot: SlotStatus,
    view: PositionView,
    pair: [TokenChoice, TokenChoice],
    options: { kind: 'exit' | 'decrease' | 'claim'; preset?: TokenChoice; reopen: (target: TokenChoice) => void },
  ): { element: HTMLElement; target: () => { to?: string; zapTo?: string; symbol?: string } } {
    const chainId = slot.chainId;
    const gas = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const choices: TokenChoice[] = [];
    const add = (value: string, symbol: string) => {
      if (!choices.some((choice) => choice.value.toLowerCase() === value.toLowerCase())) choices.push({ value, symbol });
    };
    const fake = ({ value, symbol }: TokenChoice) => value !== 'native' && this.imitates(chainId, value, symbol);
    for (const token of pair) add(token.value, token.symbol);
    add('native', gas);
    for (const token of this.payoutTokens(chainId)) add(token.address, token.symbol);
    if (options.preset) add(options.preset.value, options.preset.symbol);
    const select = h('select', { 'aria-label': 'Auszahlen als' }) as HTMLSelectElement;
    select.appendChild(
      h('option', { value: 'keep' }, options.kind === 'claim' ? 'Wie sie kommen (kein Tausch)' : `Beide Token behalten (${view.token0} und ${view.token1})`),
    );
    for (const choice of choices) {
      const name = fake(choice) ? `${choice.symbol} (unbekannt, ${shortAddress(choice.value)})` : choice.symbol;
      select.appendChild(h('option', { value: choice.value }, choice.value === 'native' ? `Alles in ${gas} (Gas-Coin)` : `Alles in ${name}`));
    }
    select.appendChild(h('option', { value: 'custom' }, 'Anderen Token wählen …'));
    const stable = this.dollarSide(chainId, pair.map((token) => ({ address: token.value, symbol: token.symbol })));
    select.value = options.preset?.value ?? (options.kind === 'exit' && stable !== undefined ? pair[stable].value : 'keep');
    let last = select.value;
    const reward = view.rewardSymbol ?? (view.staked ? 'AERO' : undefined);
    const rewardText = reward && (view.staked || view.positionRewards) ? ` und die ${reward}` : '';
    const note = h('p', { class: 'small muted payout-note' });
    const doubt = h('p', { class: 'small warning payout-doubt' });
    const describe = () => {
      const value = select.value;
      const index = pair.findIndex((token) => token.value === value);
      const chosen = choices.find((choice) => choice.value === value);
      const symbol = chosen?.symbol ?? '';
      doubt.hidden = !(chosen && fake(chosen));
      doubt.textContent = doubt.hidden ? '' : `⚠ ${uncheckedText([symbol], false)} Vergleiche vorher die Adresse: ${value}`;
      if (value === 'keep') {
        note.textContent =
          options.kind === 'claim'
            ? 'Gebühren und Rewards kommen ins Wallet, wie Pool und Gauge sie zahlen.'
            : `${view.token0} und ${view.token1} kommen ins Wallet${rewardText ? `; die ${reward} tauscht der Bot in die Token des Paars` : ''}.`;
      } else if (index >= 0 && options.kind !== 'claim') {
        note.textContent = `Der Bot tauscht ${pair[1 - index]!.symbol}${rewardText} im Pool der Position in ${symbol}. Wäre der Pool dafür zu dünn, bleibt der Token im Wallet.`;
      } else {
        note.textContent =
          `Danach tauscht die App alles Ausgezahlte über den besten Weg (alle DEXe und Aggregatoren) in ${value === 'native' ? gas : symbol}. ` +
          `Ein Token, der weniger als das Doppelte seines Gases wert ist oder beim Tausch mehr als ${ZAP_LOSS_TEXT} verlöre, bleibt im Wallet.`;
      }
    };
    select.addEventListener('change', () => {
      if (select.value !== 'custom') {
        last = select.value;
        describe();
        return;
      }
      select.value = last;
      this.tokenPicker(chainId, {
        exclude: '',
        options: choices.map((choice) => ({ value: choice.value, label: choice.value === 'native' ? gas : choice.symbol })),
        onPick: (value, symbol) => {
          let checked: string;
          try {
            checked = value === 'native' ? 'native' : getAddress(value.toLowerCase());
          } catch {
            this.toast('Das ist keine gültige Token-Adresse.', true);
            return;
          }
          options.reopen({ value: checked, symbol });
        },
      });
    });
    describe();
    return {
      element: h('div', { class: 'payout-target' }, h('label', { class: 'field' }, h('span', {}, 'Auszahlen als'), select), note, doubt),
      target: () => {
        const value = select.value;
        if (value === 'keep' || value === 'custom') return {};
        const symbol = value === 'native' ? gas : choices.find((choice) => choice.value === value)?.symbol;
        if (pair.some((token) => token.value === value) && options.kind !== 'claim') return { to: value, symbol };
        return { zapTo: value, symbol };
      },
    };
  }

  /**
   * Inside the minimum stake time of an Aero gauge: leaving it forfeits the rewards since the stake. The increase or
   * decrease waits for its end (default) or, ticked, goes on at once.
   */
  private penaltyChoice(view: PositionView, what: string): { element: HTMLElement | null; now: () => boolean } {
    if (!(view.staked && !view.farming && view.penaltyEndBlock !== undefined)) return { element: null, now: () => false };
    const box = h('input', { type: 'checkbox', 'aria-label': 'Nicht warten' }) as HTMLInputElement;
    const lost = view.rewardsLocked && view.rewardsLocked > 0 ? `ca. ${amount(view.rewardsLocked)} ${view.rewardSymbol ?? 'AERO'}` : 'die Rewards seit dem Staken';
    return {
      element: h(
        'div',
        { class: 'penalty-choice' },
        h(
          'p',
          { class: 'small warning' },
          `Die Mindest-Stakezeit des Gauges läuft ${stakeEnd(view)}: Dafür muss die Position aus dem Gauge, vorher verfielen ${lost}. Das ${what} wartet deshalb bis zum Ende dieser Zeit.`,
        ),
        switchRow('Nicht warten', box, `Sofort; ${lost} verfallen.`),
      ),
      now: () => box.checked,
    };
  }

  /** What leaves the gauge or farm for an increase or decrease, in one sentence (empty without one). */
  private stakeNote(view: PositionView, what: string): string {
    if (!view.staked) return '';
    if (view.farming) return `Die Position bleibt dabei in der Farm.`;
    return `Die Position verlässt dafür kurz den Gauge und geht danach wieder hinein (der Gauge kann eine gestakte Position nicht ${what}).`;
  }

  /**
   * Pays tokens of the wallet into the position: both tokens of the pair, or any one token of the wallet. A token of
   * the pair goes in as it is (the bot swaps the right part in the pool, like a compound); the gas coin is wrapped
   * when the pool holds its wrapped form; any other token is swapped first over the best way into the token of the
   * pair that brings more (zap in), then paid in.
   */
  private increaseDialog(slot: SlotStatus, view: PositionView): void {
    const pair = this.pairOf(slot, view);
    if (!pair) {
      this.toast('Die Position ist noch nicht ganz gelesen. Gleich noch einmal versuchen.', true);
      return;
    }
    const chainId = slot.chainId;
    const gas = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const held = (this.balances?.tokens ?? []).filter((token) => token.chainId === chainId && token.amount > 0n);
    const isPair = (token: WalletToken) => token.address !== undefined && pair.some((side) => side.value.toLowerCase() === token.address!.toLowerCase());
    // the wallet's tokens: the pool's first, then by value (the list is sorted by value)
    const payable = [...held.filter(isPair), ...held.filter((token) => !isPair(token))];
    const select = h('select', { 'aria-label': 'Einzahlen mit' }) as HTMLSelectElement;
    select.appendChild(h('option', { value: 'pair' }, `${view.token0} und ${view.token1}`));
    payable.forEach((token, index) =>
      select.appendChild(h('option', { value: String(index) }, `${token.address ? token.symbol : `${token.symbol} (Gas-Coin)`} · im Wallet ${formatAmount(token.amount, token.decimals)}`)),
    );
    select.value = held.some(isPair) || !payable.length ? 'pair' : '0';
    const fields = h('div', { class: 'increase-fields' });
    const value = h('p', { class: 'small muted create-value' });
    const message = h('p', { class: 'error small' });
    const amount0 = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': `Betrag ${view.token0}`, autocomplete: 'off' }) as HTMLInputElement;
    const amount1 = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': `Betrag ${view.token1}`, autocomplete: 'off' }) as HTMLInputElement;
    const single = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Betrag', autocomplete: 'off' }) as HTMLInputElement;
    const balanceOf = (address: string) => held.find((token) => token.address?.toLowerCase() === address.toLowerCase());
    const priceOf = (token: WalletToken | undefined, side?: number): number | undefined => {
      if (side === 0 && view.usd0 !== undefined) return view.usd0;
      if (side === 1 && view.usd1 !== undefined) return view.usd1;
      if (!token || token.usd === undefined || token.amount === 0n) return undefined;
      return token.usd / Number(formatUnitsPlain(token.amount, token.decimals));
    };
    const chosen = () => (select.value === 'pair' ? undefined : payable[Number(select.value)]);
    const showValue = () => {
      const token = chosen();
      const typed = (input: HTMLInputElement) => typedValue(input.value) ?? 0;
      let usd: number | undefined;
      if (token) {
        const side = pair.findIndex((p) => p.value.toLowerCase() === token.address?.toLowerCase());
        const price = priceOf(token, side >= 0 ? side : undefined);
        usd = price === undefined ? undefined : typed(single) * price;
      } else if (view.usd0 !== undefined && view.usd1 !== undefined) {
        usd = typed(amount0) * view.usd0 + typed(amount1) * view.usd1;
      }
      value.textContent = usd !== undefined && Number.isFinite(usd) && usd > 0 ? `Einsatz ≈ ${money(usd)}` : '';
    };
    for (const input of [amount0, amount1, single]) input.addEventListener('input', showValue);
    const field = (input: HTMLInputElement, symbol: string, address: string | undefined, balance: bigint | undefined, decimals: number | undefined) => {
      const shares = shareButtons(
        input,
        async (share) => {
          if (!address) return fieldAmount(formatUnitsPlain(shareOf(await this.trader.maxNative(chainId), share), 18));
          return balance !== undefined && decimals !== undefined ? fieldAmount(formatUnitsPlain(shareOf(balance, share), decimals)) : input.value;
        },
        symbol,
        balance !== undefined && balance > 0n,
      );
      return h(
        'div',
        { class: 'field' },
        h(
          'span',
          { class: 'logo-line' },
          tokenAvatar(symbol, chainId, address),
          balance !== undefined && decimals !== undefined ? `${symbol} (im Wallet ${formatAmount(balance, decimals)})` : `${symbol} (nichts im Wallet)`,
        ),
        input,
        shares,
      );
    };
    const drawFields = () => {
      clear(fields);
      message.textContent = '';
      const token = chosen();
      if (!token) {
        const side = (index: 0 | 1) => {
          const held = balanceOf(pair[index].value);
          return field(index === 0 ? amount0 : amount1, pair[index].symbol, pair[index].value, held?.amount, held?.decimals);
        };
        append(fields, [side(0), side(1)]);
      } else {
        single.value = '';
        const side = pair.findIndex((p) => p.value.toLowerCase() === token.address?.toLowerCase());
        append(fields, [
          field(single, token.symbol, token.address, token.amount, token.decimals),
          h(
            'p',
            { class: 'small muted' },
            side >= 0
              ? `Der Bot tauscht den passenden Teil im Pool ins Verhältnis der Range.`
              : token.address === undefined && pair.some((p) => /^W(ETH|BNB|POL|AVAX)$/i.test(p.symbol))
                ? `Die App wandelt ${gas} zuerst 1:1 um (ohne Tausch), dann zahlt der Bot ein. Etwas ${gas} bleibt fürs Gas.`
                : `Die App tauscht ${token.symbol} zuerst über den besten Weg in ${view.token0} oder ${view.token1} (was mehr bringt), dann zahlt der Bot ein.`,
          ),
        ]);
      }
      showValue();
    };
    select.addEventListener('change', drawFields);
    drawFields();
    const penalty = this.penaltyChoice(view, 'Erhöhen');
    const only = view.price < view.range.priceLower ? view.token0 : view.token1;
    this.openDialog(
      `${view.token0}/${view.token1} erhöhen`,
      [
        h('div', { class: 'trade-preview' }, pairLogos([view.token0, view.token1], 'normal', chainId, pair.map((p) => p.value)), h('span', { class: 'small muted' }, `${slot.label} · ${slot.chainName}`)),
        held.length
          ? h('label', { class: 'field' }, h('span', {}, 'Einzahlen mit'), select)
          : h('p', { class: 'small muted' }, 'Auf dieser Chain liegt nichts im Wallet. Zahl zuerst etwas ein oder hol es über die Bridge.'),
        fields,
        value,
        view.inRange
          ? null
          : h('p', { class: 'small warning' }, `Die Position ist gerade außerhalb der Range und nimmt nur ${only}: der Bot tauscht alles dorthin. Besser erst neu aufstellen.`),
        this.offMarketNote(slot, DEPOSIT_LOSS),
        penalty.element,
        h(
          'p',
          { class: 'small muted' },
          `Die Range bleibt. Offene ${view.staked ? `${view.rewardSymbol ?? 'Rewards'}` : 'Gebühren'} und der Rest im Wallet kommen mit hinein. ${this.stakeNote(view, 'erhöhen')}`,
        ),
        message,
      ],
      'Erhöhen',
      () => {
        message.textContent = '';
        const token = chosen();
        const now = penalty.now();
        try {
          if (!token) {
            const raw = (input: HTMLInputElement, index: 0 | 1) => {
              if (!input.value.trim()) return 0n;
              const decimals = balanceOf(pair[index].value)?.decimals;
              if (decimals === undefined) throw new TradeError(`Kein ${pair[index].symbol} im Wallet.`);
              return parseAmount(typedAmount(input.value), decimals);
            };
            const a0 = raw(amount0, 0);
            const a1 = raw(amount1, 1);
            if (a0 === 0n && a1 === 0n) throw new TradeError('Gib einen Betrag ein.');
            this.checkHeld([
              [a0, pair[0].value],
              [a1, pair[1].value],
            ]);
            void this.startIncrease(slot.id, a0, a1, now);
            return true;
          }
          const typed = typedAmount(single.value);
          const raw = parseAmount(typed, token.address ? token.decimals : 18);
          if (token.address && raw > token.amount) throw new TradeError(`Nur ${formatAmount(token.amount, token.decimals)} ${token.symbol} im Wallet.`);
          const side = pair.findIndex((p) => p.value.toLowerCase() === token.address?.toLowerCase());
          if (side >= 0) {
            void this.startIncrease(slot.id, side === 0 ? raw : 0n, side === 1 ? raw : 0n, now);
            return true;
          }
          message.textContent = 'Suche den besten Weg …';
          void this.zapInPlan(slot, view, pair, token, typed, raw, now).catch((error) => {
            message.textContent = tradeErrorText(error);
          });
          return false;
        } catch (error) {
          message.textContent = tradeErrorText(error);
          return false;
        }
      },
    );
  }

  /** The amounts are in the wallet (the bot pays in at most what is free; a typo should not get that far). */
  private checkHeld(amounts: [bigint, string][]): void {
    for (const [raw, address] of amounts) {
      if (raw === 0n) continue;
      const token = (this.balances?.tokens ?? []).find((item) => item.address?.toLowerCase() === address.toLowerCase());
      if (token && raw > token.amount) throw new TradeError(`Nur ${formatAmount(token.amount, token.decimals)} ${token.symbol} im Wallet.`);
    }
  }

  private async startIncrease(slotId: string, amount0: bigint, amount1: bigint, now: boolean): Promise<void> {
    if (!(await this.authenticate('Position erhöhen'))) {
      this.toast('Nicht bestätigt, nichts passiert.', true);
      return;
    }
    this.act(() => this.engine!.requestIncrease(slotId, amount0, amount1, now));
  }

  /**
   * Zap in: the gas coin wrapped 1:1 when the pool holds its wrapped form; any other token swapped over the best way
   * into the token of the pair that brings more dollars, then paid in. Asks once for both steps.
   */
  private async zapInPlan(
    slot: SlotStatus,
    view: PositionView,
    pair: [TokenChoice, TokenChoice],
    token: WalletToken,
    typed: string,
    raw: bigint,
    now: boolean,
  ): Promise<void> {
    const chainId = slot.chainId;
    // (the sheet that asked may be gone by the time the way is found: then nothing pops up)
    const sheet = this.dialog;
    const weth = token.address ? undefined : await this.trader.wrappedGasToken(chainId);
    if (this.dialog !== sheet) return;
    const wrapped = weth ? pair.findIndex((side) => side.value.toLowerCase() === weth.address.toLowerCase()) : -1;
    if (wrapped >= 0) {
      const gas = chainInfo(chainId)?.gasSymbol ?? 'ETH';
      this.openDialog(
        'Umwandeln und Position erhöhen?',
        [
          h('p', { class: 'big' }, `${formatAmount(raw, 18)} ${gas} → ${pair[wrapped]!.symbol} (1:1, kein Tausch)`),
          h('p', { class: 'small' }, `Danach zahlt der Bot sie in ${view.token0}/${view.token1} ein und tauscht dabei im Pool den passenden Teil.`),
        ],
        'Jetzt erhöhen',
        () => {
          void this.runTrade('Position erhöhen', async (progress) => {
            const hash = await this.trader.wrapNative(chainId, raw, progress);
            this.history.add({ at: Date.now(), chainId, kind: 'swap', title: `${formatAmount(raw, 18)} ${gas} → ${pair[wrapped]!.symbol}`, detail: 'umgewandelt', hash, status: 'ok' });
            this.requestAfterSwap(slot.id, wrapped === 0 ? raw : 0n, wrapped === 1 ? raw : 0n, now, pair[wrapped]!.symbol);
          });
          return true;
        },
      );
      return;
    }
    const request = (side: TokenChoice) => this.trader.prepareSwap({ chainId, tokenIn: token.address, tokenOut: side.value, amount: typed, byHand: true });
    const results = await Promise.allSettled(pair.map(request));
    const plans = results.map((result) => (result.status === 'fulfilled' ? result.value : undefined));
    const worth = (plan: SwapPlan | undefined) =>
      plan?.usdOut === undefined ? undefined : Number(formatUnitsPlain(plan.quoteOut, plan.tokenOut.decimals)) * plan.usdOut;
    const [w0, w1] = plans.map(worth);
    let best: number;
    if (plans[0] && plans[1]) best = w0 !== undefined && w1 !== undefined ? (w1 > w0 ? 1 : 0) : zapSideOf(pair);
    else if (plans[0] || plans[1]) best = plans[0] ? 0 : 1;
    else throw (results[0] as PromiseRejectedResult).reason;
    const plan = plans[best]!;
    if (this.dialog !== sheet) return;
    this.swapSheet(
      {
        purse: this.botPurse(),
        title: 'Tauschen und Position erhöhen?',
        action: 'Jetzt erhöhen',
        label: 'Position erhöhen',
        list: true,
        head: [h('h3', {}, `1. Tauschen in ${plan.symbolOut}`)],
        foot: [
          h('h3', {}, '2. Position erhöhen'),
          h(
            'p',
            { class: 'small' },
            `Der Bot zahlt das Getauschte in ${view.token0}/${view.token1} ein und tauscht dabei im Pool den passenden Teil ins Verhältnis der Range. ${this.stakeNote(view, 'erhöhen')}`,
          ),
          h('p', { class: 'small muted' }, 'Bekommt der Tausch weniger als sein Minimum, bricht die Chain ihn ab; dann bleibt alles im Wallet.'),
        ],
        go: async (taken, swap) => {
          const swapped = await swap(`${taken.wayLabel} · zum Erhöhen`);
          this.hooks.log.push('meldung', undefined, `Getauscht, um ${view.token0}/${view.token1} #${positionLabel(view.tokenId)} zu erhöhen: ${swapped.title} (${taken.wayLabel}): ${swapped.swapHash}`);
          this.requestAfterSwap(slot.id, best === 0 ? swapped.received : 0n, best === 1 ? swapped.received : 0n, now, taken.symbolOut);
        },
      },
      plan,
    );
  }

  /** The increase after a swap or wrap: if it is refused now, the tokens wait in the wallet (the user is told). */
  private requestAfterSwap(slotId: string, amount0: bigint, amount1: bigint, now: boolean, symbol: string): void {
    try {
      this.toast(this.engine!.requestIncrease(slotId, amount0, amount1, now));
    } catch (error) {
      throw new TradeError(`Getauscht, aber das Erhöhen geht gerade nicht: ${errorText(error)} Die ${symbol} liegen im Wallet; erhöhe danach noch einmal.`);
    }
  }

  /** Takes a share of the liquidity out (the rest stays), with all open fees; pays out as the user chose. */
  private decreaseDialog(slot: SlotStatus, view: PositionView, preset: { share?: number; target?: TokenChoice } = {}): void {
    const pair = this.pairOf(slot, view);
    if (!pair) {
      this.toast('Die Position ist noch nicht ganz gelesen. Gleich noch einmal versuchen.', true);
      return;
    }
    let share = preset.share ?? 50;
    const shareInput = h('input', { type: 'text', inputmode: 'decimal', value: numInput(share), 'aria-label': 'Anteil in Prozent' }) as HTMLInputElement;
    const chips = h('div', { class: 'chips decrease-chips' });
    const estimate = h('p', { class: 'small decrease-estimate' });
    const message = h('p', { class: 'error small' });
    const usd = view.usd0 !== undefined && view.usd1 !== undefined;
    const showEstimate = () => {
      if (!(share > 0 && share <= 100)) {
        estimate.textContent = '';
        return;
      }
      const part = share / 100;
      const a0 = view.amount0 * part;
      const a1 = view.amount1 * part;
      const worth = usd ? a0 * view.usd0! + a1 * view.usd1! : undefined;
      const extra = view.staked && !view.farming ? ` Die offenen ${view.rewardSymbol ?? 'Rewards'} kommen mit.` : view.fees0 > 0 || view.fees1 > 0 ? ' Dazu alle offenen Gebühren.' : '';
      estimate.textContent = `Du bekommst ca. ${amount(a0)} ${view.token0} + ${amount(a1)} ${view.token1}${worth !== undefined ? ` (≈ ${money(worth)})` : ''}.${extra}`;
    };
    const target = this.payoutField(slot, view, pair, {
      kind: 'decrease',
      preset: preset.target,
      reopen: (picked) => this.decreaseDialog(slot, view, { share, target: picked }),
    });
    const drawChips = () => {
      clear(chips);
      for (const p of DECREASE_CHIPS) {
        chips.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: `chip${p === share ? ' selected' : ''}`,
              onclick: () => {
                if (p === 100) {
                  this.exitDialog(slot, view);
                  return;
                }
                share = p;
                shareInput.value = numInput(p);
                drawChips();
              },
            },
            p === 100 ? 'Alles (Auflösen)' : `${p} %`,
          ),
        );
      }
      showEstimate();
    };
    shareInput.addEventListener('input', () => {
      share = parseNumber(shareInput.value);
      drawChips();
    });
    drawChips();
    const penalty = this.penaltyChoice(view, 'Verringern');
    this.openDialog(
      `${view.token0}/${view.token1} verringern`,
      [
        h('p', { class: 'small muted' }, `${slot.label} · ${slot.chainName}. Ein Teil der Liquidität kommt ins Wallet, die Position bleibt mit dem Rest in derselben Range.`),
        chips,
        h('label', { class: 'field' }, h('span', {}, 'Anteil in %'), shareInput),
        estimate,
        target.element,
        penalty.element,
        view.staked ? h('p', { class: 'small muted' }, this.stakeNote(view, 'verringern')) : null,
        message,
      ],
      'Verringern',
      () => {
        message.textContent = '';
        if (!(share >= 1 && share <= 100)) {
          message.textContent = 'Der Anteil muss zwischen 1 und 100 % liegen.';
          return false;
        }
        if (share > 99) {
          this.exitDialog(slot, view);
          return false;
        }
        const { to, zapTo } = target.target();
        const now = penalty.now();
        void (async () => {
          if (!(await this.authenticate('Position verringern'))) {
            this.toast('Nicht bestätigt, nichts passiert.', true);
            return;
          }
          this.act(() => this.engine!.requestDecrease(slot.id, share, { to, zapTo, now }));
        })();
        return true;
      },
    );
  }

  /** Pays the open fees and rewards out to the wallet without paying them in again; the position stays as it is. */
  private claimDialog(slot: SlotStatus, view: PositionView, preset?: TokenChoice): void {
    const pair = this.pairOf(slot, view);
    if (!pair) {
      this.toast('Die Position ist noch nicht ganz gelesen. Gleich noch einmal versuchen.', true);
      return;
    }
    const open = openEarnings(view);
    const reward = view.rewardSymbol ?? 'Rewards';
    const how = view.farming
      ? view.staked
        ? `Die Farm zahlt die ${reward} aus; die Position bleibt in der Farm.`
        : 'Die Gebühren kommen ins Wallet; die Position bleibt, wie sie ist.'
      : view.staked
        ? `Der Gauge zahlt die ${reward} direkt ins Wallet; die Position bleibt gestakt.`
        : view.positionRewards
          ? `Gebühren und ${reward} kommen ins Wallet; die Position bleibt, wie sie ist.`
          : 'Die Gebühren kommen ins Wallet; die Position bleibt, wie sie ist.';
    const waits =
      view.staked && !view.farming && view.penaltyEndBlock !== undefined
        ? `Die Mindest-Stakezeit des Gauges läuft ${stakeEnd(view)}: Das Abholen wartet bis zu ihrem Ende, vorher verfielen die ${reward}.`
        : undefined;
    const target = this.payoutField(slot, view, pair, { kind: 'claim', preset, reopen: (picked) => this.claimDialog(slot, view, picked) });
    this.openDialog(
      'Erträge abholen',
      [
        open
          ? h(
              'div',
              { class: 'rewards-hero' },
              h('span', { class: 'rewards-icon', 'aria-hidden': 'true' }, icon('gift')),
              h('div', { class: 'rewards-main' }, h('span', { class: 'label' }, `Offene ${open.label}`), h('span', { class: 'small' }, open.detail)),
              h('strong', { class: 'rewards-value' }, open.value !== undefined ? money(open.value, open.unit) : '–'),
            )
          : null,
        h('p', { class: 'small' }, `${how} Nichts davon wird wieder eingezahlt (das macht „Compound“).`),
        waits ? h('p', { class: 'small warning' }, waits) : null,
        target.element,
      ],
      'Abholen',
      () => {
        const { zapTo } = target.target();
        void (async () => {
          if (!(await this.authenticate('Erträge abholen'))) {
            this.toast('Nicht bestätigt, nichts passiert.', true);
            return;
          }
          this.act(() => this.engine!.requestClaim(slot.id, zapTo));
        })();
        return true;
      },
    );
  }

  private exitDialog(slot: SlotStatus, view: PositionView, preset?: TokenChoice): void {
    const pair = this.pairOf(slot, view);
    const reward = view.rewardSymbol ?? 'Reward';
    const locked = view.rewardsLocked && view.rewardsLocked > 0 ? view.rewardsLocked : 0;
    const value = view.totalValue !== undefined && view.unit ? money(view.totalValue, view.unit) : undefined;
    const target = pair ? this.payoutField(slot, view, pair, { kind: 'exit', preset, reopen: (picked) => this.exitDialog(slot, view, picked) }) : undefined;
    this.openDialog(
      `Position ${view.token0}/${view.token1} auflösen?`,
      [
        h(
          'p',
          {},
          `Der Bot ${view.staked ? (view.farming ? 'nimmt die Position aus der Farm, ' : 'holt die Position aus dem Gauge, ') : ''}zieht die ganze Liquidität ab, sammelt Gebühren und Rewards ein und legt keine neue Position an.` +
            (value ? ` Wert gerade ${value}.` : ''),
        ),
        target?.element ?? null,
        locked > 0
          ? h('p', { class: 'small warning' }, `Mindest-Stakezeit: ca. ${amount(locked)} ${reward} verfallen beim Auflösen${view.penaltyEndAt ? ` (frei ab ca. ${time(view.penaltyEndAt)})` : ''}.`)
          : null,
        h('p', { class: 'small muted' }, 'Die Position verschwindet danach aus der App und steht unter „Beendete Positionen“ im Verlauf.'),
      ],
      'Auflösen',
      () => {
        const { to, zapTo } = target?.target() ?? {};
        void (async () => {
          if (!(await this.authenticate('Position auflösen'))) {
            this.toast('Nicht bestätigt, nichts passiert.', true);
            return;
          }
          this.act(() => this.engine!.requestExit(slot.id, to, undefined, zapTo));
        })();
        return true;
      },
    );
  }

  /** Under the positions: a button that closes them all (two or more). */
  private closeAllRow(status: EngineStatus): HTMLElement | null {
    if (status.slots.length + this.solanaView.positions.list.length < 2) return null;
    return h(
      'div',
      { class: 'actions close-all-row' },
      h('button', { type: 'button', class: 'danger close-all', onclick: () => this.closeAllDialog() }, icon('power'), 'Alle Positionen auflösen'),
    );
  }

  /** Closes every position: each like its own button "Auflösen", all at once. */
  private closeAllDialog(): void {
    const { positions } = this.solanaView;
    const { slots } = shownStatus(this.engine!.status(), this.hooks.contracts.wrappedGas !== undefined);
    const open = slots.filter((slot) => slot.bot?.position && !slot.bot.exitRequested);
    const unread = slots.filter((slot) => !slot.bot?.position && !slot.bot?.exitRequested);
    const solana = positions.list.filter((slot) => slot.mint && !positions.exitPending(slot.id) && positions.view(slot.id)?.position && !positions.view(slot.id)?.notOwned);
    if (!open.length && !solana.length) {
      this.toast('Gerade ist keine Position gelesen, die sich auflösen lässt.', true);
      return;
    }
    if (!this.botRunning()) return;
    const value = open.reduce((sum, slot) => sum + (slot.bot!.position!.unit === 'USD' ? (slot.bot!.position!.totalValue ?? 0) : 0), 0) + solana.reduce((sum, slot) => sum + (positions.result(slot)?.value ?? 0), 0);
    const locked = open.filter((slot) => (slot.bot!.position!.rewardsLocked ?? 0) > 0);
    const payout = h('select', { 'aria-label': 'Auszahlen als' }, h('option', { value: 'dollar' }, 'Alles in Dollar (USDC, USDT … der Chain)'), h('option', { value: 'keep' }, 'Token behalten, wie sie kommen'));
    const names = [...open.map((slot) => `${pairName(slot)} (${dexInfo(slotDex(slot.settings)).name}, ${slot.chainName})`), ...solana.map((slot) => positions.label(slot))];
    this.openDialog(
      names.length === 1 ? 'Eine Position auflösen?' : `Alle ${names.length} Positionen auflösen?`,
      [
        h('p', {}, `${value ? `Zusammen gerade etwa ${money(value)}. ` : ''}Der Bot zieht jede Position ganz ab, holt Gebühren und Rewards ab und legt keine neue an.`),
        h('ul', { class: 'small close-all-list' }, ...names.map((name) => h('li', {}, name))),
        h('label', { class: 'field' }, h('span', {}, 'Auszahlen als'), payout),
        h('p', { class: 'small muted' }, 'In Dollar: Der Bot tauscht im Pool der Position oder danach über den besten Weg. Was beim Tausch zu viel verlöre oder das Gas nicht wert ist, bleibt im Wallet.'),
        locked.length ? h('p', { class: 'small warning' }, `Mindest-Stakezeit: Bei ${locked.length === 1 ? 'einer Position' : `${locked.length} Positionen`} verfallen dabei Rewards.`) : null,
        unread.length ? h('p', { class: 'small warning' }, `Nicht dabei, weil gerade nicht gelesen: ${unread.map((slot) => `${pairName(slot)} (${slot.chainName})`).join(', ')}.`) : null,
      ],
      'Alle auflösen',
      () => {
        const dollar = payout.value === 'dollar';
        void this.closeAll(open, solana.map((slot) => slot.id), dollar);
        return true;
      },
    );
  }

  private async closeAll(slots: SlotStatus[], solana: string[], dollar: boolean): Promise<void> {
    if (!(await this.authenticate('Alle Positionen auflösen'))) {
      this.toast('Nicht bestätigt, nichts passiert.', true);
      return;
    }
    const failed: string[] = [];
    let asked = 0;
    for (const slot of slots) {
      const view = slot.bot!.position!;
      const pair = this.pairOf(slot, view);
      const stable = pair && this.dollarSide(slot.chainId, pair.map((token) => ({ address: token.value, symbol: token.symbol })));
      const zap = stable === undefined ? knownStables(slot.chainId)[0] : undefined;
      try {
        this.engine!.requestExit(slot.id, dollar && stable !== undefined ? pair![stable].value : undefined, 'Alle auflösen', dollar ? zap : undefined);
        asked++;
      } catch (error) {
        failed.push(`${pairName(slot)}: ${errorText(error)}`);
      }
    }
    const { positions } = this.solanaView;
    for (const id of solana) {
      const view = positions.view(id);
      const to = dollar ? [view?.tokenA, view?.tokenB].find((token) => token && SOLANA_DOLLARS.has(token.mint))?.mint ?? SOLANA_USDC : undefined;
      asked++;
      // one after the other; a step that fails stays at its card and goes on by itself
      void positions.requestExit(id, to, 'Alle auflösen').catch(() => undefined);
    }
    this.toast(failed.length ? `Nicht alle: ${failed.join('; ')}` : `${asked === 1 ? 'Eine Position wird' : `${asked} Positionen werden`} aufgelöst. Den Fortschritt zeigen die Karten und das Protokoll.`, failed.length > 0);
    this.render(true);
  }

  /**
   * The net APR of the table's ranges: their APR less what the rebalances cost (locked-in impermanent loss, swaps,
   * gas), for the volatility of the pair over the last week. Undefined if it is not known.
   */
  private async netRangeText(slot: SlotStatus, apr: AprView): Promise<{ text: string; best: number } | undefined> {
    const view = slot.bot?.position;
    if (!view) return undefined;
    const volatility = this.volatilities();
    if (!volatility) return undefined;
    // (a "BTC" that only bears the name does not move like Bitcoin)
    if (this.hooks.contracts.wrappedGas === undefined && view.tokenAddresses?.some((address, index) => !movesAsNamed(slot.chainId, address, index ? view.token1 : view.token0))) return undefined;
    const sigma = await volatility.of(view.token0, view.token1).catch(() => undefined);
    if (sigma === undefined) return undefined;
    // as the bot reckons at a rebalance (Rebalancer.chooseAutoPercent)
    const stake = slot.settings.stake;
    const way = {
      staked: view.hasGauge && (stake === 'ja' || (stake === 'auto' && view.staked)),
      farms: view.farming === true,
      positionRewards: view.positionRewards === true,
    };
    const costs = rebalanceCosts(view.hookFee?.totalPips ?? view.feeTier ?? 500, slot.settings.chainId, apr.referenceUsd ?? 1000, view.swapShare);
    const seen = new Set<string>();
    const rows = apr.ranges
      .filter((range) => near(range.below, range.above))
      .filter((range) => {
        const key = range.below.toFixed(4);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => a.below - b.below)
      .map((range) => netRange(range.below, rangeEarningApr(range.aero, range.fees, way), sigma, costs));
    const best = bestNetRange(rows);
    if (!best) return undefined;
    const sign = (value: number) => signed(value, `${num(Math.abs(value), 0)} %`);
    const text =
      `Netto nach den Verlusten durch Rebalances (Schwankung des Paars ${num(sigma * 100, 0)} % im Jahr, Kurse der letzten 7 Tage): ` +
      rows.map((row) => `±${num(row.percent)} % ${sign(row.net)} (${num(row.rebalances, 0)} Rebalances im Jahr)`).join(', ') +
      (best.net > 0
        ? `. Am meisten bringt ±${num(best.percent)} %.`
        : `. Keine dieser Breiten verdient nach den Rebalances mehr als Halten; am wenigsten verliert ±${num(best.percent)} %.`);
    return { text, best: best.percent };
  }

  private newPositionDialog(slot: SlotStatus): void {
    const engine = this.engine!;
    const view = slot.bot?.position;
    const auto = h('input', { type: 'radio', name: 'modus', checked: true });
    const watch = h('input', { type: 'radio', name: 'modus' });
    // a position the app just made: the width asked for, as the bot's range (the grid may have made it wider)
    const wanted = this.wantedRange.get(slot.id);
    const startRadio = h('input', { type: 'radio', name: 'range', checked: wanted === undefined });
    const autoRangeRadio = h('input', { type: 'radio', name: 'range' });
    const manualRadio = h('input', { type: 'radio', name: 'range', checked: wanted !== undefined });
    const below = h('input', { type: 'text', inputmode: 'decimal', value: wanted === undefined ? '' : numInput(wanted), 'aria-label': 'Abstand nach unten in Prozent' });
    const above = h('input', { type: 'text', inputmode: 'decimal', value: wanted === undefined ? '' : numInput(wanted), 'aria-label': 'Abstand nach oben in Prozent' });
    const manualFields = h('div', { class: 'row' }, h('label', { class: 'field' }, 'unten −%', below), h('label', { class: 'field' }, 'oben +%', above));
    const syncFields = () => manualFields.classList.toggle('disabled', !manualRadio.checked);
    for (const input of [startRadio, autoRangeRadio, manualRadio]) input.addEventListener('change', syncFields);
    for (const input of [below, above]) {
      input.addEventListener('input', () => {
        manualRadio.checked = true;
        syncFields();
      });
    }
    syncFields();
    const chips = h(
      'div',
      { class: 'chips' },
      ...RANGE_CHIPS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            onclick: () => {
              manualRadio.checked = true;
              below.value = numInput(p);
              above.value = numInput(p);
              syncFields();
            },
          },
          `±${num(p)} %`,
        ),
      ),
    );
    // unfarmed positions of Algebra's farm pools earn nothing: farming is the default there
    const stake = stakeSelect(slotDex(slot.settings), dexInfo(slotDex(slot.settings)).farming ? 'ja' : 'auto', view?.rewardSymbol, 'jetzt');
    const compound = compoundSelect(true, 24);
    const message = h('p', { class: 'error' });
    const start = view?.start;
    const pair = view ? ` · ${view.token0}/${view.token1}` : '';
    this.openDialog(
      `Neue Position ${slot.label}${pair}`,
      [
        h('p', { class: 'small muted' }, `${slot.chainName}. Wie soll der Bot sie verwalten?`),
        h('h3', {}, 'Modus'),
        h('label', { class: 'option' }, auto, h('span', {}, 'Automatisch: der Bot rebalanced und compoundet selbst')),
        h('label', { class: 'option' }, watch, h('span', {}, 'Nur beobachten: zeigt im Protokoll, was er tun würde')),
        h('h3', {}, 'Range beim Rebalance'),
        h('label', { class: 'option' }, startRadio, h('span', {}, `Wie jetzt: ${start ? `±${num(start.percent)} %` : 'gleiche Breite wie die Position'}`)),
        h('label', { class: 'option' }, autoRangeRadio, h('span', {}, AUTO_RANGE_LABEL)),
        h('label', { class: 'option' }, manualRadio, h('span', {}, 'Andere Breite um den Preis')),
        manualFields,
        chips,
        dexInfo(slotDex(slot.settings)).gauges ? h('label', { class: 'field' }, 'Erträge', stake) : null,
        h('label', { class: 'field' }, 'Auto-Compound (Erträge wieder einzahlen)', compound),
        h(
          'p',
          { class: 'small muted' },
          'Läuft die Position aus der Range, zieht der Bot die Liquidität ab, tauscht passend und legt sie mit dieser Breite um den aktuellen Preis neu an. Alles lässt sich später unter „Range & APR“ und „Einstellungen“ ändern.',
        ),
        message,
      ],
      'Übernehmen',
      () => {
        try {
          let range: RangeSetting = autoRangeRadio.checked ? { art: 'auto' } : { art: 'start' };
          if (manualRadio.checked) {
            const b = parseNumber(below.value);
            const a = parseNumber(above.value);
            if (!(b > 0 && b < 90 && a > 0 && a <= 1000)) throw new ValidationError('Trag unten und oben den Abstand vom Preis in % ein, z. B. 1,5 und 1,5.');
            range = { art: 'manuell', unten: b, oben: a };
          }
          const mode = auto.checked ? 'automatisch' : 'beobachten';
          engine.updatePosition(slot.id, { range, stake: stake.value, compoundHours: compoundValue(compound), mode });
          this.tab = 'positionen';
          this.scrollTarget = `slot-${slot.id}`;
          if (mode === 'automatisch') this.askNotifications();
          if (mode === 'automatisch' && !this.hooks.settings.running) {
            this.hooks.setRunning(true);
            this.toast('Gespeichert. Der Bot läuft jetzt im Hintergrund und kümmert sich um die Position.');
          } else {
            this.toast(mode === 'automatisch' ? 'Gespeichert. Der Bot kümmert sich jetzt um die Position.' : 'Gespeichert. Der Bot beobachtet die Position.');
          }
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
      () => setTimeout(() => this.showNextNewPosition(), 0),
    );
  }

  private logCard(status: EngineStatus): HTMLElement {
    const several = status.chains.length > 1;
    const labels = new Map(status.slots.map((slot) => [slot.id, several ? `${slot.label} (${slot.chainName})` : slot.label]));
    // entries of positions that are no longer in the app keep the name they had when written
    const all = this.hooks.log.since(0);
    const picked = this.logImportant ? all.filter((entry) => entry.level !== 'info') : all;
    const entries = picked.slice(-this.logShown).reverse();
    const filter = h('div', { class: 'segmented compact', role: 'group', 'aria-label': 'Protokoll filtern' });
    for (const [important, label] of [
      [false, 'Alles'],
      [true, 'Wichtiges'],
    ] as const) {
      filter.appendChild(
        h(
          'button',
          {
            type: 'button',
            class: this.logImportant === important ? 'active' : '',
            onclick: () => {
              this.logImportant = important;
              this.render(true);
            },
          },
          label,
        ),
      );
    }
    const list = h('ul', { class: 'log' });
    let day = '';
    for (const entry of entries) {
      const label = dayLabel(entry.at);
      if (label !== day) {
        day = label;
        list.appendChild(h('li', { class: 'log-day' }, label));
      }
      list.appendChild(this.logLine(entry, labels));
    }
    return h(
      'section',
      { class: 'card log-card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'Protokoll'), filter),
      h('p', { class: 'small muted' }, 'Jeder Schritt des Bots und des Browsers, das Neueste oben. Links öffnen die Transaktion im Block-Explorer.'),
      entries.length ? list : h('p', { class: 'small muted' }, 'Noch keine Einträge.'),
      picked.length > entries.length
        ? h(
            'button',
            {
              type: 'button',
              class: 'link',
              onclick: () => {
                this.logShown += 100;
                this.render(true);
              },
            },
            'Ältere Einträge',
          )
        : null,
    );
  }

  private logLine(entry: LogEntry, labels: Map<string, string>): HTMLElement {
    const who = entry.slot ? labels.get(entry.slot) ?? entry.label ?? entry.slot : undefined;
    const parts = logParts(entry.text).map((part) =>
      part.kind === 'text'
        ? part.text
        : part.kind === 'link'
          ? h('button', { type: 'button', class: 'link inline', title: part.url, onclick: () => this.openPage(part.url) }, part.text, icon('external'))
          : h('span', { class: 'mono hash', title: part.full }, part.text),
    );
    return h(
      'li',
      { class: entry.level },
      h('time', {}, time(entry.at)),
      h('span', { class: 'log-text' }, who ? h('strong', {}, `${who} `) : null, ...parts),
    );
  }

  // ---------------------------------------------------------------- dialogs

  private rangeDialog(slot: SlotStatus): void {
    const engine = this.engine!;
    const current = slot.settings.range;
    const below = h('input', {
      type: 'text',
      inputmode: 'decimal',
      value: current.art === 'manuell' ? exactInput(current.unten) : '',
      'aria-label': 'Abstand nach unten in Prozent',
    });
    const above = h('input', {
      type: 'text',
      inputmode: 'decimal',
      value: current.art === 'manuell' ? exactInput(current.oben) : '',
      'aria-label': 'Abstand nach oben in Prozent',
    });
    const startRadio = h('input', { type: 'radio', name: 'range', checked: current.art === 'start' });
    const autoRangeRadio = h('input', { type: 'radio', name: 'range', checked: current.art === 'auto' });
    const manualRadio = h('input', { type: 'radio', name: 'range', checked: current.art === 'manuell' });
    const manualFields = h('div', { class: 'row' }, h('label', { class: 'field' }, 'unten −%', below), h('label', { class: 'field' }, 'oben +%', above));
    const stake = stakeSelect(slotDex(slot.settings), slot.settings.stake, slot.bot?.position?.rewardSymbol, 'bisher');
    const table = h('div', { class: 'apr-table' }, h('p', { class: 'muted' }, 'APR wird gelesen …'));
    const stamp = h('span', { class: 'small muted' });
    const message = h('p', { class: 'error' });

    const readManual = (): { below: number; above: number } | undefined => {
      const b = parseNumber(below.value);
      const a = parseNumber(above.value);
      return b > 0 && b < 100 && a > 0 && a <= 1000 ? { below: b, above: a } : undefined;
    };
    const choice = (): RangeSetting => {
      if (startRadio.checked) return { art: 'start' };
      if (autoRangeRadio.checked) return { art: 'auto' };
      const manual = readManual();
      if (!manual) throw new ValidationError('Trag unten und oben den Abstand vom Preis in % ein, z. B. 0,5 und 0,5.');
      return { art: 'manuell', unten: manual.below, oben: manual.above };
    };
    const syncFields = () => manualFields.classList.toggle('disabled', !manualRadio.checked);

    const rows: { range: AprRange; row: HTMLElement }[] = [];
    // the width the range optimizer would take now (from the net line)
    let autoBest: number | undefined;
    const highlight = () => {
      const manual = readManual();
      for (const { range, row } of rows) {
        const selected = autoRangeRadio.checked
          ? autoBest !== undefined && near(range.below, autoBest) && near(range.above, autoBest)
          : range.source === 'start'
            ? startRadio.checked
            : manualRadio.checked && manual !== undefined && near(range.below, manual.below) && near(range.above, manual.above);
        row.classList.toggle('selected', selected);
      }
    };
    const pick = (range: AprRange) => {
      if (range.source === 'start') {
        startRadio.checked = true;
      } else {
        manualRadio.checked = true;
        below.value = numInput(range.below, 4);
        above.value = numInput(range.above, 4);
      }
      syncFields();
      highlight();
    };
    const renderTable = (apr: AprView | undefined) => {
      clear(table);
      rows.length = 0;
      if (!apr) {
        table.appendChild(h('p', { class: 'muted' }, 'Keine Daten (Netzwerk?).'));
        stamp.textContent = '';
        return;
      }
      stamp.textContent = `Stand ${clock(apr.updatedAt)}`;
      table.appendChild(
        h('div', { class: 'apr-row head' }, h('span', {}, 'Range'), h('span', {}, `${apr.rewardSymbol}-APR`), h('span', {}, 'Gebühren-APR')),
      );
      for (const range of apr.ranges) {
        const label = near(range.below, range.above) ? `±${num(range.below)} %` : `−${num(range.below)} / +${num(range.above)} %`;
        const tag = { start: 'Start', manuell: 'eingestellt', eingabe: autoRangeRadio.checked ? '' : 'Eingabe', vorschlag: '' }[range.source];
        const row = h(
          'button',
          { type: 'button', class: 'apr-row', onclick: () => pick(range) },
          h('span', {}, h('strong', {}, label), tag ? h('em', {}, ` ${tag}`) : null, h('small', {}, `${price(range.priceLower)} – ${price(range.priceUpper)}`)),
          h('span', {}, percent(range.aero)),
          h('span', {}, percent(range.fees)),
        );
        rows.push({ range, row });
        table.appendChild(row);
      }
      highlight();
      table.appendChild(
        h(
          'p',
          { class: 'small muted' },
          `Schätzung für ${money(apr.referenceUsd)} Einsatz mit der Liquidität und den Kursen von jetzt, solange der Preis in der Range bleibt. ${dexInfo(slotDex(slot.settings)).farming ? `${apr.rewardSymbol}-Rewards gibt es nur in der Farm; Gebühren bekommt die Position (in oder außerhalb der Farm) nur, wo der Pool sie nicht den Votern gibt.` : dexInfo(slotDex(slot.settings)).positionRewards ? `${apr.rewardSymbol}-Rewards und Gebühren bekommt jede Position in der Range, ohne Staken.` : `${apr.rewardSymbol}-Rewards gibt es nur gestakt, Gebühren nur ungestakt.`} Je enger die Range, desto höher die APR, aber desto öfter wird rebalanced.`,
        ),
      );
      for (const note of apr.notes) table.appendChild(h('p', { class: 'small muted' }, note));
      // what each width keeps after the losses its rebalances lock in (read in the background)
      const net = h('p', { class: 'small apr-net' });
      table.appendChild(net);
      void this.netRangeText(slot, apr).then((result) => {
        autoBest = result?.best;
        net.textContent = !result
          ? autoRangeRadio.checked
            ? 'Range automatisch: die Schwankung des Paars ist gerade nicht bekannt; dann nimmt der Bot die Breite vom Start.'
            : ''
          : autoRangeRadio.checked
            ? `${result.text} Automatisch nimmt der Bot beim nächsten Rebalance die beste Breite mit den Zahlen von dann (jetzt wäre es ±${num(result.best)} %).`
            : result.text;
        highlight();
      });
    };

    let loading = false;
    let again = false;
    let closed = false;
    const loadApr = async () => {
      if (closed) return;
      if (loading) {
        // the input changed during a read: read again with it afterwards
        again = true;
        return;
      }
      loading = true;
      stamp.textContent = 'liest …';
      try {
        const manual = readManual();
        const extra = autoRangeRadio.checked
          ? AUTO_RANGE_WIDTHS.map((p) => ({ below: p, above: p }))
          : manualRadio.checked && manual
            ? [manual]
            : [];
        renderTable(await engine.refreshApr(slot.id, extra));
        message.textContent = '';
      } catch (error) {
        message.textContent = errorText(error);
        stamp.textContent = '';
      } finally {
        loading = false;
      }
      if (again) {
        again = false;
        void loadApr();
      }
    };
    for (const input of [startRadio, autoRangeRadio, manualRadio]) {
      input.addEventListener('change', () => {
        syncFields();
        highlight();
        if ((manualRadio.checked && readManual()) || autoRangeRadio.checked) void loadApr();
      });
    }
    for (const input of [below, above]) {
      input.addEventListener('change', () => {
        manualRadio.checked = true;
        syncFields();
        setTimeout(() => void loadApr(), RELOAD_AFTER_TYPING_MS);
      });
    }
    syncFields();
    const chips = h(
      'div',
      { class: 'chips' },
      ...RANGE_CHIPS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip',
            onclick: () => {
              manualRadio.checked = true;
              below.value = numInput(p);
              above.value = numInput(p);
              syncFields();
              void loadApr();
            },
          },
          `±${num(p)} %`,
        ),
      ),
    );
    const timer = setInterval(() => {
      if (!loading && !this.hidden()) void loadApr();
    }, DIALOG_APR_MS);
    const start = slot.bot?.position?.start;
    this.openDialog(
      `Range & APR · ${slot.label}`,
      [
        h('label', { class: 'option' }, startRadio, h('span', {}, `Wie beim Start: ${start ? `±${num(start.percent)} %` : 'Breite der ersten Position'}`)),
        h('label', { class: 'option' }, autoRangeRadio, h('span', {}, AUTO_RANGE_LABEL)),
        h('label', { class: 'option' }, manualRadio, h('span', {}, 'Manuell')),
        manualFields,
        chips,
        h(
          'div',
          { class: 'row space' },
          h('h3', {}, 'APR je Range'),
          h('span', { class: 'row' }, stamp, h('button', { type: 'button', class: 'icon', 'aria-label': 'APR neu lesen', onclick: () => void loadApr() }, '↻')),
        ),
        table,
        dexInfo(slotDex(slot.settings)).gauges
          ? h('label', { class: 'field' }, 'Erträge (gilt ab dem nächsten Rebalance oder Compound)', stake)
          : null,
        h(
          'p',
          { class: 'small muted' },
          'Die Range gilt ab dem nächsten Rebalance. Die laufende Position bleibt, wie sie ist (außer du stellst sie mit „Jetzt neu aufstellen“ sofort neu auf).',
        ),
        message,
      ],
      'Speichern',
      () => {
        try {
          engine.updatePosition(slot.id, { range: choice(), stake: stake.value });
          this.toast('Gespeichert. Gilt ab dem nächsten Rebalance.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
      () => {
        closed = true;
        clearInterval(timer);
      },
    );
    void loadApr();
  }

  private slotSettingsDialog(slot: SlotStatus): void {
    const s = slot.settings;
    const compound = compoundSelect(s.compoundAuto === true, s.compoundHours);
    const wait = h('input', { type: 'number', min: '0', max: '86400', value: String(s.waitSeconds), inputmode: 'numeric' });
    const slippage = h('input', { type: 'text', inputmode: 'decimal', value: exactInput(s.slippagePercent) });
    const message = h('p', { class: 'error' });
    this.openDialog(
      `Einstellungen · ${slot.label}`,
      [
        h(
          'label',
          { class: 'field' },
          dexInfo(slotDex(slot.settings)).farming
            ? `Auto-Compound (${dexInfo(slotDex(slot.settings)).farming}-Rewards wieder einzahlen)`
            : dexInfo(slotDex(slot.settings)).gauges
            ? 'Auto-Compound (Gebühren bzw. AERO wieder einzahlen)'
            : dexInfo(slotDex(slot.settings)).positionRewards
              ? `Auto-Compound (Gebühren und ${dexInfo(slotDex(slot.settings)).positionRewards} wieder einzahlen)`
              : 'Auto-Compound (Gebühren wieder einzahlen)',
          compound,
        ),
        h(
          'p',
          { class: 'small muted' },
          'Nach der eingestellten Zeit zahlt der Bot die Erträge wieder ein, sobald sie mindestens doppelt so viel wert sind wie das Gas. „Jetzt compounden“ ignoriert diese Grenze.',
        ),
        h('label', { class: 'field' }, 'Wartezeit außerhalb der Range vor dem Rebalance (Sekunden)', wait),
        h(
          'p',
          { class: 'small muted' },
          'So lange muss der Preis ohne Unterbrechung außerhalb der Range liegen. Kommt er vorher zurück, beginnt die Zeit neu. Standard: 30 s.',
        ),
        h('label', { class: 'field' }, 'Slippage (%)', slippage),
        message,
      ],
      'Speichern',
      () => {
        try {
          this.engine!.updatePosition(slot.id, {
            compoundHours: compoundValue(compound),
            waitSeconds: wait.value,
            slippagePercent: slippage.value,
          });
          this.toast('Gespeichert.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
    );
  }

  private settingsDialog(): void {
    const settings = this.hooks.settings;
    const interval = h('input', { type: 'number', min: '30', max: '3600', value: String(settings.intervalSeconds), inputmode: 'numeric' });
    const perDay = h('input', { type: 'number', min: '0', max: '1000', value: String(settings.maxRebalancesPerDay), inputmode: 'numeric' });
    const token = h('input', {
      type: 'password',
      placeholder: settings.telegramToken ? 'gespeichert (leer lassen = behalten)' : 'optional',
      autocomplete: 'off',
    });
    const chat = h('input', { type: 'text', value: settings.telegramChatId ?? '', placeholder: 'optional', autocomplete: 'off' });
    const message = h('p', { class: 'error' });
    const apply = () => {
      const values: Record<string, unknown> = {
        intervalSeconds: interval.value,
        maxRebalancesPerDay: perDay.value,
        telegramChatId: chat.value,
      };
      if (token.value.trim()) values.telegramToken = token.value;
      this.hooks.updateAppSettings(values);
    };
    const test = h('button', { type: 'button', class: 'secondary' }, 'Speichern und Telegram testen');
    test.addEventListener('click', async () => {
      message.textContent = '';
      try {
        apply();
        const sent = await this.engine!.testTelegram();
        this.toast(sent ? 'Telegram-Testnachricht gesendet.' : 'Telegram hat nicht geklappt, siehe Protokoll.', !sent);
      } catch (error) {
        message.textContent = errorText(error);
      }
    });
    this.openDialog(
      'Bot und Telegram',
      [
        h('label', { class: 'field' }, 'Prüfintervall in Sekunden (30 bis 3600)', interval),
        h('label', { class: 'field' }, 'Höchstens Rebalances in 24 h (0 = kein Limit)', perDay),
        h('label', { class: 'field' }, 'Telegram-Bot-Token (optional)', token),
        h('label', { class: 'field' }, 'Telegram-Chat-ID (optional)', chat),
        h('div', { class: 'actions' }, test),
        message,
      ],
      'Speichern',
      () => {
        try {
          apply();
          this.toast('Gespeichert.');
          return true;
        } catch (error) {
          message.textContent = errorText(error);
          return false;
        }
      },
    );
  }

  /** The Relay API key: asked of Relay before it is saved, so that a wrong text shows here and not in the bridge. */
  private relayDialog(): void {
    this.keyDialog({
      title: 'Bridge (Relay)',
      name: 'Relay',
      setting: 'relayApiKey',
      saved: this.hooks.settings.relayApiKey,
      help: RELAY_KEY_HELP,
      check: (key) => this.relay.checkKey(key),
      later: 'Ob er stimmt, zeigt das nächste Angebot der Bridge.',
      intro:
        'Die Bridge fragt Relay (relay.link) nach dem besten Weg. Ohne Schlüssel nimmt die App die ältere Schnittstelle: Relay drosselt sie seit dem 11. Dezember 2026 und schaltet sie am 23. Februar 2027 ab. Einen kostenlosen Schlüssel gibt es bei dashboard.relay.link (Apps → deine App → „API keys“).',
    });
  }

  /** The Jupiter API key (Solana): the free access without one is to be closed. */
  private jupiterDialog(): void {
    const jupiter = this.jupiter;
    if (!jupiter) return;
    this.keyDialog({
      title: 'Jupiter (Solana)',
      name: 'Jupiter',
      setting: 'jupiterApiKey',
      saved: this.hooks.settings.jupiterApiKey,
      help: {
        unknown: 'Kopier ihn auf developers.jup.ag/portal noch einmal: „API Keys“ → Kopier-Symbol neben dem Schlüssel.',
        forbidden: 'Prüf auf developers.jup.ag/portal, ob der Schlüssel noch aktiv ist, oder leg einen neuen an.',
      },
      check: (key) => jupiter.checkKey(key),
      later: 'Ob er stimmt, zeigt diese Zeile beim nächsten Blick auf Solana.',
      intro:
        'Kurse, Guthaben und Tausche auf Solana kommen vor allem von Jupiter. Ohne Schlüssel nutzt die App den freien Zugang: Er erlaubt nur wenige Anfragen je Minute, und Jupiter will ihn abschalten (ein Datum steht nicht fest). ' +
        'Einen kostenlosen Schlüssel gibt es auf developers.jup.ag/portal (anmelden → „API Keys“ → neuen Schlüssel anlegen). Mit deiner Wallet hat er nichts zu tun: Er darf nur Jupiter fragen, nie über dein Geld verfügen.',
    });
  }

  /** The key of a service: asked of the service before it is saved, so that a wrong text shows at once. */
  private keyDialog(options: {
    title: string;
    name: string;
    setting: 'relayApiKey' | 'jupiterApiKey';
    saved: string | undefined;
    help: Record<'unknown' | 'forbidden', string>;
    check(key: string): Promise<'ok' | 'unknown' | 'forbidden'>;
    /** Where it shows whether the key is right when the service could not be asked. */
    later: string;
    intro: string;
  }): void {
    const { saved, name } = options;
    const store = (value: string) => this.hooks.updateAppSettings(options.setting === 'relayApiKey' ? { relayApiKey: value } : { jupiterApiKey: value });
    // readable while it is pasted: a name or an id copied instead of the key is seen at once
    const key = h('input', {
      type: 'text',
      placeholder: saved ? 'gespeichert (leer lassen = behalten)' : 'hier einfügen',
      autocomplete: 'off',
      spellcheck: false,
      autocapitalize: 'off',
    });
    const remove = h('button', { type: 'button', class: 'secondary' }, 'Schlüssel löschen');
    remove.addEventListener('click', () => {
      store('');
      this.toast(`${name}-Schlüssel gelöscht.`);
      this.closeDialog(true);
    });
    const state = h('p', { class: 'small relay-key-state', role: 'status' });
    const show = (text: string, kind: '' | 'muted' | 'good' | 'error') => {
      state.className = `small relay-key-state ${kind}`;
      state.textContent = text;
    };
    const refusal = (problem: 'unknown' | 'forbidden', which: string) =>
      problem === 'unknown' ? `${name} kennt ${which} nicht. ${options.help.unknown}` : `${name} lässt ${which} hier nicht zu. ${options.help.forbidden}`;
    let checking = false;
    const save = async (value: string) => {
      checking = true;
      show(`Frage ${name}, ob der Schlüssel stimmt …`, 'muted');
      let answer: 'ok' | 'unknown' | 'forbidden' | undefined;
      try {
        answer = await options.check(value);
      } catch {
        answer = undefined; // it cannot be asked right now: the key is kept
      }
      checking = false;
      // closed meanwhile: nothing is saved behind the user's back
      if (!state.isConnected) return;
      if (answer === 'unknown' || answer === 'forbidden') {
        show(`Nicht gespeichert: ${refusal(answer, 'diesen Schlüssel')}`, 'error');
        return;
      }
      try {
        store(value);
      } catch (error) {
        show(errorText(error), 'error');
        return;
      }
      this.toast(answer ? `Gespeichert: ${name} nimmt den Schlüssel an.` : `Gespeichert. ${name} konnte den Schlüssel gerade nicht prüfen: ${options.later}`);
      this.closeDialog(true);
    };
    this.openDialog(
      options.title,
      [
        h(
          'p',
          { class: 'small muted' },
          options.intro,
        ),
        h('label', { class: 'field' }, `${name}-API-Schlüssel`, key),
        state,
        saved ? h('div', { class: 'actions' }, remove) : null,
      ],
      'Speichern',
      () => {
        if (checking) return false;
        let value: string;
        try {
          value = options.setting === 'relayApiKey' ? cleanRelayKey(key.value) : cleanJupiterKey(key.value);
        } catch (error) {
          show(errorText(error), 'error');
          return false;
        }
        if (!value) {
          if (saved) return true;
          show('Bitte erst den Schlüssel einfügen.', 'error');
          return false;
        }
        void save(value);
        return false;
      },
    );
    // the saved key, named by its end: is it still the right one?
    if (saved) {
      const which = `Gespeichert: ein Schlüssel mit ${saved.length} Zeichen, Ende „${saved.slice(-4)}“.`;
      show(`${which} Frage ${name} …`, 'muted');
      void options
        .check(saved)
        .then((answer) => {
          if (checking || !key.isConnected || key.value) return;
          if (answer === 'ok') show(`${which} ${name} nimmt ihn an.`, 'good');
          else show(`${which} ${refusal(answer, 'ihn')}`, 'error');
        })
        .catch(() => {
          if (!checking && !key.value) show(`${which} ${name} konnte ihn gerade nicht prüfen.`, 'muted');
        });
    }
  }

  private networksDialog(): void {
    const settings = this.hooks.settings;
    const rows: { id: string; rpc: HTMLInputElement; gas: HTMLInputElement }[] = [];
    const content: HTMLElement[] = [
      h('p', { class: 'small muted' }, 'Leer lassen für die Voreinstellung. Höchste Base-Fee: 0 = keine Grenze.'),
    ];
    for (const id of knownChainIds(settings)) {
      const info = chainInfo(id);
      const own = settings.chains[id];
      const rpc = h('input', { type: 'url', value: own?.rpcUrl ?? '', placeholder: info?.rpcUrl ?? 'https://…', autocomplete: 'off', 'aria-label': `RPC-URL ${chainLabel(id)}` });
      const gas = h('input', {
        type: 'text',
        inputmode: 'decimal',
        value: own?.maxGasGwei === undefined ? '' : exactInput(own.maxGasGwei),
        placeholder: exactInput(maxGasOf({ ...settings, chains: {} }, id)),
        'aria-label': `Höchste Base-Fee ${chainLabel(id)} in gwei`,
      });
      rows.push({ id, rpc, gas });
      content.push(
        h(
          'div',
          { class: 'network' },
          h('h3', {}, chainLabel(id)),
          h('label', { class: 'field' }, 'RPC-URL', rpc),
          h('label', { class: 'field' }, 'Höchste Base-Fee (gwei)', gas),
        ),
      );
    }
    const message = h('p', { class: 'error' });
    content.push(message);
    this.openDialog('Netzwerke', content, 'Speichern', () => {
      try {
        for (const row of rows) {
          const own = settings.chains[row.id];
          const rpcChanged = row.rpc.value.trim() !== (own?.rpcUrl ?? '');
          const gasChanged = row.gas.value.trim() !== (own?.maxGasGwei === undefined ? '' : exactInput(own.maxGasGwei));
          if (!rpcChanged && !gasChanged) continue;
          const patch: Record<string, unknown> = {};
          if (rpcChanged) patch.rpcUrl = row.rpc.value;
          if (gasChanged) patch.maxGasGwei = row.gas.value;
          try {
            this.engine!.updateChainSettings(row.id, patch);
          } catch (error) {
            throw new ValidationError(`${chainLabel(row.id)}: ${errorText(error)}`);
          }
        }
        this.toast('Gespeichert.');
        return true;
      } catch (error) {
        message.textContent = errorText(error);
        return false;
      }
    });
  }

  private confirm(title: string, text: string, action: string, onConfirm: () => void | Promise<void>, close?: string): void {
    const act = () => {
      void onConfirm();
      return true;
    };
    this.openDialog(title, [h('p', {}, text)], action, act, undefined, close);
  }

  /**
   * The choice of a token to buy on a chain: the wallet's tokens there first, then the token list (stablecoins, coins,
   * stocks, funds, metals) by kind with its logo and liquidity, and a search over symbol, name, issuer and address. A
   * contract address that is on no list can be taken as well (the swap checks it like any other token).
   */
  private tokenPicker(
    chainId: string,
    choice: {
      /** The token paid (its address, or "native"): not offered. */
      exclude: string;
      /** The choices of the form (gas coin, wallet, positions, known tokens), by value and label. */
      options: { value: string; label: string }[];
      onPick: (value: string, symbol: string) => void;
    },
  ): void {
    const exclude = choice.exclude.toLowerCase();
    const listed = listedTokens(chainId).filter((token) => token.address.toLowerCase() !== exclude);
    const held = new Map(
      (this.balances?.tokens ?? [])
        .filter((token) => token.chainId === chainId && token.amount > 0n)
        .map((token) => [(token.address ?? 'native').toLowerCase(), token] as const),
    );
    const own = choice.options.filter((option) => option.value !== 'custom' && option.value.toLowerCase() !== exclude);
    const isAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value);
    const pick = (value: string, symbol: string) => {
      this.closeDialog(false);
      choice.onPick(value, symbol);
    };
    const row = (value: string, symbol: string, name: string | undefined, side: string | undefined) =>
      h(
        'button',
        { type: 'button', class: 'nav-row token-pick', 'aria-label': `${symbol} wählen`, onclick: () => pick(value, symbol) },
        h('span', { class: 'nav-icon' }, tokenAvatar(symbol, chainId, isAddress(value) ? value : undefined, undefined, false)),
        h('span', { class: 'nav-main' }, h('strong', {}, symbol), name ? h('span', { class: 'small muted' }, name) : null),
        side ? h('span', { class: 'token-pick-side small' }, side) : null,
      );
    const heldText = (value: string) => {
      const token = held.get(value.toLowerCase());
      return token ? formatAmount(token.amount, token.decimals) : undefined;
    };
    const listedRow = (token: ListedToken) => {
      const more = token.currency ? currencyLabel(token.currency) : issuerName(token.issuer);
      return row(
        token.address,
        token.symbol,
        more ? `${token.name} · ${more}` : token.name,
        heldText(token.address) ?? `Liq. ${compactUsd(token.liquidityUsd)}`,
      );
    };
    const ownRow = (option: { value: string; label: string }) => {
      const entry = listedToken(chainId, option.value);
      if (entry) return listedRow(entry);
      const name = option.value === 'native' ? `Gas-Coin von ${chainLabel(chainId)}` : isAddress(option.value) ? shortAddress(option.value) : undefined;
      return row(option.value, option.label, name, heldText(option.value));
    };
    const kinds = LISTED_GROUPS.filter((kind) => listed.some((token) => listedGroup(token) === kind));
    let kind: ListedGroup | 'all' = 'all';
    const search = h('input', {
      type: 'search',
      placeholder: 'Name, Symbol oder Adresse (0x…)',
      'aria-label': 'Token suchen',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: false,
      enterkeyhint: 'search',
    });
    const chips = h('div', { class: 'segmented groups wide token-pick-kinds' });
    const list = h('div', { class: 'token-pick-list' });
    const SHOWN = 12;
    const drawChips = () => {
      clear(chips);
      for (const value of ['all', ...kinds] as const) {
        chips.appendChild(
          h(
            'button',
            {
              type: 'button',
              class: kind === value ? 'active' : '',
              'aria-pressed': String(kind === value),
              onclick: () => {
                kind = value;
                drawChips();
                draw();
              },
            },
            value === 'all' ? 'Alle' : LISTED_GROUP_NAMES[value],
          ),
        );
      }
    };
    const head = (title: string) => h('h3', { class: 'token-pick-head' }, title);
    const draw = () => {
      const query = search.value.trim();
      const content: Child[] = [];
      const ofKind = kind === 'all' ? listed : listed.filter((token) => listedGroup(token) === kind);
      if (query) {
        const lower = query.toLowerCase();
        const listedAt = new Set(listed.map((token) => token.address.toLowerCase()));
        const ownHits = kind === 'all' ? own.filter((option) => !listedAt.has(option.value.toLowerCase()) && (option.label.toLowerCase().includes(lower) || option.value.toLowerCase() === lower)) : [];
        const hits = searchListed(ofKind, query).slice(0, 100);
        content.push(...ownHits.map(ownRow), ...hits.map(listedRow));
        if (!content.length && isAddress(query)) {
          content.push(row(query, shortAddress(query), 'Token an dieser Adresse: die App prüft ihn beim Tausch', undefined));
        }
        if (!content.length) content.push(h('p', { class: 'small muted' }, 'Nichts gefunden. Mit der Adresse des Tokens (0x…) geht es immer.'));
      } else if (kind === 'all') {
        // the wallet's tokens and the form's other choices first, then the list by kind (the most liquid first)
        const shown = new Set<string>();
        const first = own.filter((option) => held.has(option.value.toLowerCase()) || option.value === 'native' || !listedToken(chainId, option.value));
        for (const option of first) shown.add(option.value.toLowerCase());
        if (first.length) content.push(head('Im Wallet und bekannt'), ...first.map(ownRow));
        for (const value of kinds) {
          const all = listed.filter((token) => listedGroup(token) === value && !shown.has(token.address.toLowerCase()));
          if (!all.length) continue;
          content.push(head(LISTED_GROUP_NAMES[value]), ...all.slice(0, SHOWN).map(listedRow));
          if (all.length > SHOWN) {
            content.push(
              h(
                'button',
                {
                  type: 'button',
                  class: 'link token-pick-more',
                  onclick: () => {
                    kind = value;
                    drawChips();
                    draw();
                  },
                },
                `Alle ${all.length} zeigen`,
              ),
            );
          }
        }
      } else {
        content.push(...ofKind.map(listedRow));
      }
      clear(list);
      append(list, content);
    };
    let typing: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(draw, 150);
    });
    drawChips();
    draw();
    this.openPicker(`Token auf ${chainLabel(chainId)}`, [
      h('div', { class: 'search-box' }, icon('search'), search),
      kinds.length ? chips : null,
      list,
      h(
        'p',
        { class: 'small muted' },
        `Hier stehen nur Verträge, die ein Herausgeber oder CoinGecko nennt, mit der Liquidität von DexScreener (Stand ${TOKEN_LIST_DATE.split('-').reverse().join('.')}). Ein Token mit gleichem Namen an einer anderen Adresse ist meist eine Fälschung. Aktien- und Fonds-Token handeln rund um die Uhr, die Börse nicht: Nach Wochenenden springt der Kurs oft.`,
      ),
    ]);
  }

  /** A sheet to choose from: "Schließen" only, and closing it does not draw the page again. */
  private openPicker(title: string, content: Child[]): void {
    this.closeDialog(false);
    const box = h(
      'div',
      { class: 'overlay' },
      h(
        'div',
        { class: 'dialog picker', role: 'dialog', 'aria-label': title },
        h('h2', {}, title),
        ...content,
        h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'secondary', onclick: () => this.closeDialog(false) }, 'Schließen')),
      ),
    );
    sheetGesture(box.querySelector<HTMLElement>('.dialog')!, () => {
      if (this.dialog === box) this.closeDialog(false);
    });
    this.dialog = box;
    this.dialogKeepsPage = true;
    this.root.appendChild(box);
    document.body.classList.add('modal');
  }

  private openDialog(title: string, content: Child[], action: string, onAction: () => boolean, onClose?: () => void, close = 'Abbrechen'): void {
    this.closeDialog(false);
    /** What the last try found wrong with the input and said at the edge of the screen. */
    let complaints: Element[] = [];
    const box: HTMLElement = h(
      'div',
      { class: 'overlay' },
      h(
        'div',
        { class: 'dialog', role: 'dialog', 'aria-label': title },
        h('h2', {}, title),
        ...content,
        h(
          'div',
          { class: 'actions end' },
          close ? h('button', { type: 'button', class: 'secondary', onclick: () => this.closeDialog(true) }, close) : null,
          h(
            'button',
            {
              type: 'button',
              class: 'primary',
              onclick: () => {
                for (const toast of complaints.splice(0)) toast.remove();
                const shown = new Set(this.toastBox.children);
                const done = onAction();
                if (!done) complaints = [...this.toastBox.children].filter((toast) => !shown.has(toast) && toast.classList.contains('bad'));
                // the action may have opened the next dialog already
                else if (this.dialog === box) this.closeDialog(true);
              },
            },
            action,
          ),
        ),
      ),
    );
    // the next sheet of the same step stands still, the first one comes up from below
    if (document.body.classList.contains('sheet-open')) box.classList.add('still');
    document.body.classList.add('sheet-open');
    sheetGesture(box.querySelector<HTMLElement>('.dialog')!, () => {
      if (this.dialog === box) this.closeDialog(!this.dialogKeepsPage);
    });
    // what was wrong is being put right: the complaint goes (first, so that the field's own check may write the next one)
    const settle = () => {
      for (const message of box.querySelectorAll('p.error[role="alert"]')) message.textContent = '';
      for (const toast of complaints.splice(0)) toast.remove();
    };
    box.addEventListener('input', settle, true);
    this.dialog = box;
    this.dialogClosed = onClose;
    this.root.appendChild(box);
    document.body.classList.add('modal');
  }

  /** The wallet's further accounts with an address on Solana, by that address. */
  private ownOnSolana(): Account[] {
    return this.accounts.list().flatMap((account) => (account.solana && account.solana !== this.solanaView.address ? [{ ...account, address: account.solana }] : []));
  }

  /** Copies a key or phrase. Android hides and empties it after a minute; nobody else does. */
  private copySecret(text: string): void {
    const { platform } = this.hooks;
    if (platform.copySecret) platform.copySecret(text);
    else platform.copyText(text);
    this.toast(platform.copySecret ? 'Kopiert. Nach einer Minute leert Android die Zwischenablage, sonst lösch es selbst.' : 'Kopiert. Kopiere danach etwas anderes: Sonst können andere Apps es lesen.');
  }

  /** Goes on with an answer only while the sheet that asked for it is still there: who went back gets no question any more. */
  private whileOpen<T>(go: (answer: T) => void): (answer: T) => void {
    const sheet = this.dialog;
    return (answer) => {
      if (this.dialog === sheet) go(answer);
    };
  }

  /**
   * Covers the app while something ends that nobody can stop any more (the wallet goes, a backup comes back): without it
   * the app looked as if nothing happened, and whoever closed it then believed the key was gone. Returns the way out.
   */
  private leaving(title: string, text: string): () => void {
    this.closeDialog(false);
    this.veil?.remove();
    const veil = h(
      'div',
      { class: 'overlay leaving' },
      h('div', { class: 'dialog', role: 'alertdialog', 'aria-label': title }, h('h2', {}, title), h('p', { role: 'status' }, text)),
    );
    this.veil = veil;
    this.root.appendChild(veil);
    document.body.classList.add('modal');
    return () => {
      veil.remove();
      if (this.veil !== veil) return;
      this.veil = undefined;
      if (!this.dialog) document.body.classList.remove('modal');
    };
  }

  private closeDialog(render: boolean): void {
    const closed = this.dialogClosed;
    this.dialogClosed = undefined;
    closed?.();
    this.dialog?.remove();
    this.dialog = undefined;
    this.dialogKeepsPage = false;
    document.body.classList.remove('modal');
    // (another sheet may follow at once)
    setTimeout(() => {
      if (!this.dialog) document.body.classList.remove('sheet-open');
    }, 0);
    if (render) this.render(true);
  }

  /** Back button of the phone: closes an open dialog. True if there was one. */
  back(): boolean {
    if (this.veil) return true;
    if (this.scanner.isOpen) {
      this.scanner.close();
      return true;
    }
    if (this.dialog) {
      this.closeDialog(!this.dialogKeepsPage);
      return true;
    }
    if (this.engine && this.tab === 'bots' && this.botsView.leave()) {
      scrollPage();
      return true;
    }
    if (this.engine && this.tab !== 'start') {
      this.showTab(PAGES[this.tab]?.of === 'start' ? this.returnTo : 'start');
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- helpers

  private setMode(id: string, mode: string): void {
    this.act(() => {
      this.engine!.updatePosition(id, { mode });
      if (mode === 'automatisch') this.askNotifications();
      if (mode === 'automatisch' && !this.hooks.settings.running) return `Modus gespeichert. Schalte unter „Übersicht“ noch ${this.botSwitchName()} ein.`;
      return 'Modus gespeichert.';
    });
  }

  /** Actions that send transactions need the running bot. */
  private botRunning(): boolean {
    if (this.hooks.settings.running) return true;
    this.toast(`Schalte zuerst unter „Übersicht“ ${this.botSwitchName()} ein.`, true);
    return false;
  }

  /** The bot's switch on the overview: the web app has no background, so it is just „Bot“ there. */
  private botSwitchName(): string {
    return this.isWeb() ? '„Bot“' : '„Bot im Hintergrund“';
  }

  private act(action: () => unknown, success?: string): void {
    try {
      const result = action();
      const text = typeof result === 'string' ? result : success;
      if (text) this.toast(text);
    } catch (error) {
      this.toast(errorText(error), true);
    }
    this.render(true);
  }

  private details(key: string, summary: string, ...content: Child[]): HTMLDetailsElement {
    const element = h('details', {}, h('summary', {}, summary), ...content);
    element.open = this.openDetails.has(key);
    element.addEventListener('toggle', () => {
      if (element.open) this.openDetails.add(key);
      else this.openDetails.delete(key);
    });
    return element;
  }

  private linkButton(url: string, text: string): HTMLElement {
    return h('button', { type: 'button', class: 'link', onclick: () => this.hooks.platform.openUrl(url) }, ` ${text}`);
  }

  /** What a trade was doing last ("Probiere … aus …") goes: it is over, and a sheet says how. */
  private nothingGoing(): void {
    for (const shown of [...this.toastBox.children]) if (shown.classList.contains('going')) shown.remove();
    this.hooks.platform.haptic?.('error');
  }

  toast(text: string, error = false): void {
    // the same words again: the one on screen goes, the new one starts its time
    const words = glue(readable(text));
    // (and what was still under way goes with the next word on it)
    for (const shown of [...this.toastBox.children]) if (shown.textContent === words || shown.classList.contains('going')) shown.remove();
    // ("Wartet auf Bestätigung …" is not done yet: no check mark, and nothing to feel)
    const going = !error && text.trimEnd().endsWith('…');
    const item: HTMLElement = h('div', { class: `toast${error ? ' bad' : ''}${going ? ' going' : ''}`, title: 'Antippen zum Schließen', onclick: () => item.remove() }, icon(error ? 'info' : going ? 'clock' : 'check'), h('span', {}, text));
    this.toastBox.appendChild(item);
    if (!going) this.hooks.platform.haptic?.(error ? 'error' : 'ok');
    // at most two at a time, so they never pile up over a dialog
    while (this.toastBox.children.length > 2) this.toastBox.firstElementChild!.remove();
    setTimeout(() => {
      item.classList.add('leaving');
      setTimeout(() => item.remove(), 200);
    }, error ? 7000 : 3500);
  }

  private async refreshAprAll(): Promise<void> {
    const engine = this.engine;
    if (!engine || this.hidden()) return;
    for (const slot of engine.status().slots) {
      const apr = slot.bot?.position?.apr;
      if (slot.error || (apr && Date.now() - apr.updatedAt < APR_FRESH_MS)) continue;
      try {
        await engine.refreshApr(slot.id);
      } catch {
        // the next check shows the problem
      }
    }
    this.update();
  }

  private startTimers(): void {
    this.stopTimers();
    this.statusTimer = setInterval(() => this.update(), STATUS_MS);
    this.aprTimer = setInterval(() => void this.refreshAprAll(), APR_MS);
    this.liveTimer = setInterval(() => this.refreshLive(), LIVE_MS);
  }

  private stopTimers(): void {
    clearInterval(this.statusTimer);
    clearInterval(this.aprTimer);
    clearInterval(this.liveTimer);
  }

  private onVisible(): void {
    if (this.hidden()) {
      // the relay keeps what pages send until the app is in front again
      this.walletConnect?.sleep();
      return;
    }
    if (!this.engine) return;
    this.walletConnect?.wake();
    this.update(true);
    this.refreshLive(5000);
    this.merkl.refreshIfOlder(5 * 60_000);
    void this.refreshAprAll();
  }
}

function secretField(rows: number, placeholder: string, label: string): HTMLTextAreaElement {
  const field = h('textarea', { rows, placeholder, autocomplete: 'off', spellcheck: false, 'aria-label': label, class: 'secret' });
  // no capital letters, corrections or learned words from the keyboard
  field.setAttribute('autocapitalize', 'off');
  field.setAttribute('autocorrect', 'off');
  return field;
}

/** The QR code of an address; if it cannot be drawn, the window with the address opens all the same. */
function qrBox(text: string): HTMLElement {
  try {
    return h('div', { class: 'qr' }, qrSvg(text));
  } catch {
    return h('p', { class: 'small muted qr-missing' }, 'Der QR-Code lässt sich auf diesem Gerät nicht zeichnen. Nimm die Adresse darunter.');
  }
}

/** QR code of `text` as SVG (dark modules on white, with the quiet zone). */
function qrSvg(text: string): SVGSVGElement {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const size = count + 8;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `QR-Code: ${text}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const background = document.createElementNS(ns, 'rect');
  background.setAttribute('width', String(size));
  background.setAttribute('height', String(size));
  background.setAttribute('fill', '#ffffff');
  svg.appendChild(background);
  let d = '';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) if (code.isDark(row, col)) d += `M${col + 4} ${row + 4}h1v1h-1z`;
  }
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000000');
  svg.appendChild(path);
  return svg;
}

/** What a swap brought. */
interface Swapped {
  received: bigint;
  swapHash: string;
  title: string;
  /** The swap is through, but a step after it is not. */
  note?: string;
}

/** The question before a swap: the words around it, and what follows when it is confirmed (`swapSheet`). */
interface SwapSheet {
  /** Whose swap it is. */
  purse: Purse;
  title: string;
  /** Its button. */
  action: string;
  /** What the fingerprint and the protocol call it. */
  label: string;
  /** Its ways can be chosen on the sheet. */
  list: boolean;
  /** Under the numbers of the way chosen; `trapped`: the token bought is a trap, the app stays out. */
  notes?(plan: SwapPlan, trapped: () => void): Child[];
  /** Above and below the swap. */
  head?: Child[];
  foot: Child[];
  /** Does it: `swap` sends the swap (with these words in the history), the rest is what it was for. */
  go(plan: SwapPlan, swap: (detail: string) => Promise<Swapped>, progress: (text: string) => void): Promise<void>;
}

/** A token to pay out in or in with: its address (checksummed) or "native" for the gas coin, and its symbol. */
interface TokenChoice {
  value: string;
  symbol: string;
}

/** The pages of the first Aerodrome and Velodrome led to thieves twice (src/app/sites.ts): why the browser asks there. */
const TAKEN_PAGE =
  'Die Seite war schon zweimal in den Händen von Betrügern (November 2023 und November 2025): Dort fragt dich der Browser der App deshalb erst, ' +
  'ob sie die Wallet benutzen darf. Anlegen, Tauschen und Auflösen gehen ganz in der App.';

const REQUEST_NAMES = { increase: 'Erhöhen', decrease: 'Verringern', claim: 'Abholen' } as const;
/** Shares offered by the decrease dialog; 100 % opens the exit. */
const DECREASE_CHIPS = [10, 25, 50, 75, 100];
const ZAP_LOSS_TEXT = `${ZAP_MAX_LOSS_PERCENT} %`;

/** Of the two tokens of a pair, the one a zap in swaps into when no prices tell: the wrapped gas coin, else a stablecoin. */
function zapSideOf(pair: readonly TokenChoice[]): number {
  for (const test of [/^W(ETH|BNB|POL|AVAX)$/i, /^(USDC|USDBC|USDT|USDT0|USD₮0|DAI|USDS|USDG|EURC)$/i]) {
    const index = pair.findIndex((token) => test.test(token.symbol));
    if (index >= 0) return index;
  }
  return 1;
}

/** The pool token a zap swaps into: wrapped ETH or a stablecoin where the pool has one (the deepest routes). */
function zapTarget(info: PoolInfo): TokenRef {
  const stable = /^(USDC|USDBC|USDT|USDT0|USD₮0|DAI|USDS|EURC)$/i;
  const weth = /^W(ETH|BNB|POL|AVAX)$/i;
  for (const test of [weth, stable]) {
    if (test.test(info.token0.symbol)) return info.token0;
    if (test.test(info.token1.symbol)) return info.token1;
  }
  return info.token1;
}

/** A typed amount plus raw units, as text for the amount field. */
function addAmounts(typed: string, add: bigint, decimals: number): string {
  let base = 0n;
  try {
    base = typed.trim() ? parseUnits(typed.trim().replace(/\s/g, '').replace(',', '.'), decimals) : 0n;
  } catch {
    base = 0n; // an amount that is no number was refused when it was typed; only the swapped part is used then
  }
  return formatUnitsPlain((base > 0n ? base : 0n) + add, decimals);
}

/** Whole units without grouping, for an input field ("0.5", not "0,5"). */
function formatUnitsPlain(value: bigint, decimals: number): string {
  const text = value.toString().padStart(decimals + 1, '0');
  const whole = text.slice(0, text.length - decimals);
  const fraction = text.slice(text.length - decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

/** A plain amount ("1.5", "1.0") as the amount fields show it: decimal comma, no ",0" ("1,5", "1"). */
function fieldAmount(plain: string): string {
  return plain.replace(/\.0+$/, '').replace('.', ',');
}

/** Dollars of an amount of a token with a price (undefined without one). */
function swapDollars(amount: bigint, decimals: number, usd: number | undefined): number | undefined {
  return usd === undefined ? undefined : (Number(amount) / 10 ** decimals) * usd;
}

/** "(−0,03 %)": what a swap gains or loses in value, red from a loss of 3 %, yellow from 1 %. */
function valueChange(share: number): HTMLElement {
  const change = share * 100;
  return h('span', { class: `swap-change${change <= -3 ? ' bad' : change <= -1 ? ' warning' : ''}` }, `(${percent(change, true)})`);
}

/** A row of a settings list that opens a dialog: sign, name, a line about the current setting, arrow. */
function permissionRow(label: string, ok: boolean, action: string, onClick: () => void): HTMLElement {
  return h(
    'div',
    { class: 'perm' },
    h('span', { class: ok ? 'good' : 'bad' }, ok ? '✓' : '!'),
    h('span', {}, label),
    ok ? null : h('button', { type: 'button', class: 'small-button', onclick: onClick }, action),
  );
}

/** Logos, pair and number at the head of a position; before it is read (after a start of the app) as last known. */
function pairHead(slot: SlotStatus, size: 'small' | 'normal'): { logos: Node | null; title: string; id?: string } {
  const view = slot.bot?.position;
  const known = slot.pair;
  const symbols = view ? [view.token0, view.token1] : known?.symbols;
  if (!symbols) return { logos: null, title: slot.label };
  return {
    logos: pairLogos(symbols, size, slot.chainId, view ? view.tokenAddresses?.slice(0, 2) : known?.addresses, undefined, slot.chainId),
    title: symbols.join('/'),
    id: shortLabel(slot),
  };
}

/** "WETH/USDC", also before the position is read; its number when it never was. */
function pairName(slot: SlotStatus): string {
  return slot.pair?.symbols.join('/') ?? slot.label;
}

/** "#6" of "#6 (vorher #5)": the number of before stands behind "Mehr". */
function shortLabel(slot: SlotStatus): string {
  return slot.label.replace(/ \([^()]*\)$/, '');
}

/** "8.469,72" and "$": the sign a little smaller beside a big number. */
function splitMoney(text: string): [string, string?] {
  const parts = /^(.*\d)[\u00a0\u202f ]?([$€])$/.exec(text);
  return parts ? [parts[1]!, parts[2]!] : [text];
}

/**
 * The coin a token is on every chain: the coin gas is paid in, and tokens on the app's own list of the chain (by their
 * address, never by their name).
 */
export function sameCoin(token: { chainId: string; address?: string; symbol: string }): string | undefined {
  if (!token.address) return token.symbol.toUpperCase();
  const address = token.address.toLowerCase();
  return knownTokens(token.chainId).some((known) => known.toLowerCase() === address) ? token.symbol.toUpperCase() : undefined;
}

/** The head of a card on the overview: its name, on the right what it comes to, and the way to all of it. */
function cardHead(title: string, right: string, onOpen?: () => void, label?: string): HTMLElement {
  return h(
    'div',
    { class: 'card-head' },
    h('h2', {}, title),
    onOpen ? h('button', { type: 'button', class: 'link card-more', 'aria-label': label ?? title, onclick: onOpen }, right, icon('chevron')) : right ? h('span', { class: 'card-sum' }, right) : null,
  );
}

function pageHeader(title: string, action?: HTMLElement): HTMLElement {
  return h('header', { class: 'top' }, h('h1', {}, title), action ?? null);
}

/** "Rebalance", "Compound" or, for a compound of the stake switch, "Gestakt"/"Entstakt". */
const HISTORY_ICONS: Record<OperationKind, IconName> = {
  rebalance: 'rebalance',
  compound: 'plus',
  exit: 'power',
  increase: 'up',
  decrease: 'down',
  claim: 'gift',
};

const DONE_LABELS: Record<OperationKind, string> = {
  rebalance: 'Rebalance',
  compound: 'Compound',
  exit: 'Aufgelöst',
  increase: 'Erhöht',
  decrease: 'Verringert',
  claim: 'Erträge abgeholt',
};

const RUNNING_LABELS: Record<OperationKind, string> = {
  rebalance: 'Rebalance',
  compound: 'Compound',
  exit: 'Auflösen',
  increase: 'Erhöhen',
  decrease: 'Verringern',
  claim: 'Abholen',
};

function operationLabel(entry: { kind: OperationKind; staking?: 'gestaked' | 'entstaked' }): string {
  if (entry.staking) return entry.staking === 'gestaked' ? 'Gestakt' : 'Entstakt';
  return DONE_LABELS[entry.kind];
}

const TX_ICONS: Record<WalletTx['kind'], IconName> = { send: 'up', receive: 'down', swap: 'swap', position: 'plus', bridge: 'bridge', vault: 'vault', claim: 'gift' };

/** Name of an open operation ("Erhöhen läuft"). */
export function runningLabel(rb: { kind: OperationKind; staking?: 'staken' | 'entstaken' }): string {
  if (rb.staking) return rb.staking === 'staken' ? 'Staken' : 'Entstaken';
  return RUNNING_LABELS[rb.kind];
}

function stateOf(slot: SlotStatus): PositionState {
  const bot = slot.bot;
  const view = bot?.position;
  if (slot.ending) return { text: 'Nicht mehr da', tone: 'warn' };
  if (slot.error || bot?.paused) return { text: 'Angehalten', tone: 'bad' };
  if (bot?.rebalance) return { text: `${runningLabel(bot.rebalance)} läuft`, tone: 'busy' };
  if (bot?.exitRequested) return { text: 'Wird aufgelöst', tone: 'busy' };
  if (!view) return slot.lastError ? { text: 'Keine Verbindung', tone: 'warn' } : { text: '…', tone: '' };
  if (view.empty) return { text: bot?.exited ? 'Aufgelöst' : 'Leer', tone: 'bad' };
  return view.inRange ? { text: 'Im Bereich', tone: '' } : { text: outText(view.price, view.range.priceLower, view.range.priceUpper), tone: 'warn' };
}

/** The range of a position for its bar. */
function rangeOfView(view: PositionView): RangeOptions {
  return { price: view.price, lower: view.range.priceLower, upper: view.range.priceUpper, state: view.empty ? 'empty' : view.inRange ? 'in' : 'out' };
}

/** A rebalance or compound in the history, of a managed or an ended position. */
interface HistoryItem {
  pair?: string;
  chainName: string;
  entry: BotStatus['history'][number];
  ended?: boolean;
}

/**
 * Value of the position and what it is made of: tokens in the position, the bot's rest in the wallet (what did
 * not fit yet) and open fees or rewards, each in dollars when prices are known.
 */
/**
 * Rewards of a staked position: what the gauge pays now and what it holds back until the end of its minimum stake
 * time (earned() says 0 for those, the bot reads them without the penalty). Undefined when they could not be read.
 */
/**
 * The setting "Erträge" of a position: stay as it is, stake (Aero's gauge) or farm (Algebra farming: Blackhole,
 * Thena; PancakeSwap's MasterChef), or not.
 */
function stakeSelect(dex: DexId, selected: string, rewardSymbol: string | undefined, now: 'jetzt' | 'bisher'): HTMLSelectElement {
  const farm = dexInfo(dex).farming;
  const reward = rewardSymbol ?? farm ?? dexInfo(dex).gaugeReward ?? 'AERO';
  return h(
    'select',
    { 'aria-label': 'Erträge' },
    h('option', { value: 'auto', selected: selected === 'auto' }, farm ? `wie ${now} (in der Farm bleibt in der Farm)` : `wie ${now} (gestakt bleibt gestakt)`),
    h('option', { value: 'ja', selected: selected === 'ja' }, farm ? `${reward}-Rewards (in die Farm)` : `${reward}-Rewards (staken)`),
    h(
      'option',
      { value: 'nein', selected: selected === 'nein' },
      farm
        ? dexInfo(dex).masterChef
          ? 'nicht farmen (verdient nur Handelsgebühren)'
          : 'nicht farmen (verdient dann meist nichts)'
        : 'Handelsgebühren (nicht staken)',
    ),
  ) as HTMLSelectElement;
}

function stakedRewards(view: PositionView): number | undefined {
  return view.rewards === undefined ? undefined : view.rewards + (view.rewardsLocked ?? 0);
}

/** The position earns the reward token: staked in a gauge, or paid by the gauge without staking (Pharaoh). */
function earnsRewards(view: PositionView): boolean {
  return view.staked || view.positionRewards === true;
}

/** When the minimum stake time ends. Just after staking it is not measured yet; a block's number would say nothing. */
function stakeEnd(view: { penaltyEndAt?: number }): string {
  return view.penaltyEndAt ? `bis ca. ${time(view.penaltyEndAt)}` : 'noch (das Ende ist gleich bekannt)';
}

/** "frei ab ca. 14:35": when the gauge pays out the rewards held back in its minimum stake time. */
function lockedNote(view: PositionView): string | undefined {
  if (!(view.rewardsLocked && view.rewardsLocked > 0)) return undefined;
  if (view.penaltyEndAt) return `frei ab ca. ${time(view.penaltyEndAt)}`;
  return 'noch in der Mindest-Stakezeit';
}

/** Value of the position with the rest in the wallet and the open fees or rewards, in dollars when prices are known. */
/**
 * The APR of a staked position: the rewards, and in a farm (PancakeSwap's MasterChef, Algebra's farms) the fees on
 * top, which a farmed position keeps (a position in Aero's gauge gives them to the voters). Like the bot's earnings
 * of a day.
 */
function stakedApr(current: NonNullable<NonNullable<PositionView['apr']>['current']>, dex: DexId): number | undefined {
  const info = dexInfo(dex);
  const farm = info.masterChef === true || info.farming !== undefined;
  return farm && current.aero !== undefined ? current.aero + (current.fees ?? 0) : current.aero;
}

/** The APR a position earns now: staked (in the gauge or farm) or the fees; 0 out of its range. */
function earningApr(current: NonNullable<NonNullable<PositionView['apr']>['current']>, dex: DexId): number | undefined {
  if (current.earning === 'aero') return stakedApr(current, dex);
  if (current.earning !== 'gebuehren') return 0;
  // Pharaoh, Ramses: the gauge's rewards come to every position in range, besides its fees
  return dexInfo(dex).positionRewards && current.fees !== undefined ? current.fees + (current.aero ?? 0) : current.fees;
}

function valueOf(view: PositionView): { total: number; unit: string } {
  const usd = view.unit === 'USD' && view.usd0 !== undefined && view.usd1 !== undefined;
  const unit = usd ? 'USD' : view.token1;
  if (view.totalValue !== undefined && view.unit === unit) return { total: view.totalValue, unit };
  const worth = (amount0: number, amount1: number) => (usd ? amount0 * view.usd0! + amount1 * view.usd1! : amount0 * view.price + amount1);
  const all = stakedRewards(view);
  const rewards = earnsRewards(view) && usd && all !== undefined && view.rewardUsd !== undefined ? all * view.rewardUsd : 0;
  const fees = view.staked && !view.farming ? 0 : worth(view.fees0, view.fees1);
  return { total: worth(view.amount0, view.amount1) + worth(view.leftover0, view.leftover1) + fees + rewards, unit };
}

function valueBlock(view: PositionView): HTMLElement {
  const usd = view.unit === 'USD' && view.usd0 !== undefined && view.usd1 !== undefined;
  const unit = usd ? 'USD' : view.token1;
  const worth = (amount0: number, amount1: number) =>
    usd ? amount0 * view.usd0! + amount1 * view.usd1! : amount0 * view.price + amount1;
  const tokens = (amount0: number, amount1: number) => {
    const one = (value: number, symbol: string, price: number | undefined) =>
      `${amount(value)} ${symbol}${usd && price !== undefined ? ` (${money(value * price)})` : ''}`;
    return `${one(amount0, view.token0, view.usd0)} + ${one(amount1, view.token1, view.usd1)}`;
  };
  const inPosition = worth(view.amount0, view.amount1);
  const rest = worth(view.leftover0, view.leftover1);
  const fees = view.staked && !view.farming ? 0 : worth(view.fees0, view.fees1);
  const allRewards = stakedRewards(view);
  const rewards = earnsRewards(view) && usd && allRewards !== undefined && view.rewardUsd !== undefined ? allRewards * view.rewardUsd : undefined;
  const total = valueOf(view).total;
  const share = (value: number) => (total > 0 ? ` · ${percent((value / total) * 100)}` : '');
  const row = (label: string, value: string, detail: string, note?: string) => ({ label, value, detail, ...(note ? { note } : {}) });
  const restShare = total > 0 ? rest / total : 0;
  return valueParts([
      row('In der Position', `${money(inPosition, unit)}${share(inPosition)}`, tokens(view.amount0, view.amount1)),
      rest > 0
        ? row(
            'Rest im Wallet',
            `${money(rest, unit)}${share(rest)}`,
            tokens(view.leftover0, view.leftover1),
            restShare >= 0.03
              ? 'Hat beim Anlegen nicht ins Verhältnis gepasst. Der Bot zahlt ihn von selbst nach.'
              : 'Kleiner Rest, kommt beim nächsten Compound oder Rebalance mit hinein.',
          )
        : null,
      view.staked
        ? row(
            'Offene Rewards',
            rewards !== undefined ? `${money(rewards)}${share(rewards)}` : '–',
            allRewards === undefined ? 'nicht lesbar' : `${amount(allRewards)} ${view.rewardSymbol ?? 'AERO'}`,
            lockedNote(view) && `${lockedNote(view)}: in der Mindest-Stakezeit des Gauges, vorher entstaken ließe sie verfallen`,
          )
        : row('Offene Gebühren', `${money(fees, unit)}${share(fees)}`, tokens(view.fees0, view.fees1)),
      // a farmed position keeps the fees the pool leaves to the LPs (most farm pools leave none)
      view.staked && view.farming && fees > 0 ? row('Offene Gebühren', `${money(fees, unit)}${share(fees)}`, tokens(view.fees0, view.fees1)) : null,
      view.positionRewards
        ? row(
            'Offene Rewards',
            rewards !== undefined ? `${money(rewards)}${share(rewards)}` : '–',
            allRewards === undefined ? 'nicht lesbar' : `${amount(allRewards)} ${view.rewardSymbol ?? 'Rewards'}`,
            'zahlt das Gauge direkt an die Position; der Bot holt sie beim Rebalance und Compound ab',
          )
        : null,
  ]);
}

/**
 * Rewards (staked) or trading fees (unstaked) the position earned and has not paid out yet: their value in the
 * unit of the position, and the token amounts.
 */
function openEarnings(view: PositionView, withRewards = true): { label: string; value?: number; unit: string; detail: string } | undefined {
  if (view.empty && !view.staked && view.fees0 === 0 && view.fees1 === 0) return undefined;
  const usd = view.unit === 'USD' && view.usd0 !== undefined && view.usd1 !== undefined;
  const unit = usd ? 'USD' : view.token1;
  if (view.staked) {
    const symbol = view.rewardSymbol ?? 'AERO';
    const all = stakedRewards(view);
    if (all === undefined || view.earningsUnknown) return { label: `${symbol}-Rewards`, unit, detail: view.rewardsNote ?? 'gerade nicht lesbar' };
    const fees = view.farming && (view.fees0 > 0 || view.fees1 > 0) && usd ? view.fees0 * view.usd0! + view.fees1 * view.usd1! : 0;
    // (nothing open is worth nothing, whatever the reward costs)
    const value = usd && (view.rewardUsd !== undefined || all === 0) ? (withRewards ? all * (view.rewardUsd ?? 0) : 0) + fees : undefined;
    const locked = lockedNote(view);
    const feeText = fees > 0 ? ` + ${amount(view.fees0)} ${view.token0} + ${amount(view.fees1)} ${view.token1}` : '';
    // Fables: the FABLES of the whole wallet, settled hourly (an earlier settlement: the least it earned)
    const settled =
      view.rewardsAsOf === undefined
        ? ''
        : view.rewardsAtLeast
          ? ` (ganze Wallet) · Stand ${time(view.rewardsAsOf)}, die neueste Abrechnung ist gerade nicht lesbar`
          : ` (ganze Wallet) · Stand ${time(view.rewardsAsOf)}`;
    return {
      label: `${symbol}-Rewards`,
      value,
      unit: 'USD',
      detail: `${view.rewardsAtLeast ? 'mindestens ' : ''}${amount(all)} ${symbol}${feeText}${settled}${locked ? ` · ${locked}` : ''}`,
    };
  }
  if (view.positionRewards) {
    // Pharaoh: fees and the rewards the gauge pays the position, together (in dollars only); Nest: the NEST of the
    // whole wallet as Nest's server counts them
    const symbol = view.rewardSymbol ?? 'Rewards';
    const label = `Gebühren und ${symbol}-Rewards`;
    if (view.earningsUnknown || view.rewards === undefined) return { label, unit, detail: view.rewardsNote ?? 'gerade nicht lesbar' };
    const value =
      usd && view.rewardUsd !== undefined
        ? view.fees0 * view.usd0! + view.fees1 * view.usd1! + (withRewards ? view.rewards * view.rewardUsd : 0)
        : undefined;
    const wallet = view.rewardsAsOf !== undefined ? ` (ganze Wallet) · Stand ${time(view.rewardsAsOf)}` : '';
    return {
      label,
      value,
      unit: 'USD',
      detail: `${amount(view.rewards)} ${symbol}${wallet} + ${amount(view.fees0)} ${view.token0} + ${amount(view.fees1)} ${view.token1}`,
    };
  }
  if (view.earningsUnknown) return { label: 'Gebühren', unit, detail: 'gerade nicht lesbar' };
  const value = usd ? view.fees0 * view.usd0! + view.fees1 * view.usd1! : view.fees0 * view.price + view.fees1;
  return { label: 'Gebühren', value, unit, detail: `${amount(view.fees0)} ${view.token0} + ${amount(view.fees1)} ${view.token1}` };
}

/** The open rewards or fees, big and always open at the top of the position card. */
function rewardsHero(view: PositionView, chainId?: string): HTMLElement | null {
  const open = openEarnings(view);
  if (!open) return null;
  return openHero({
    logo:
      earnsRewards(view) && (tokenLogoUrl(view.rewardSymbol ?? 'AERO') || view.tokenAddresses?.[2])
        ? tokenAvatar(view.rewardSymbol ?? 'AERO', chainId, view.tokenAddresses?.[2], undefined, false)
        : !view.staked
          ? pairLogos([view.token0, view.token1], 'small', chainId, view.tokenAddresses?.slice(0, 2))
          : h('span', { class: 'rewards-icon', 'aria-hidden': 'true' }, icon('gift')),
    label: view.staked || view.positionRewards ? `Offene ${open.label}` : 'Offene Gebühren',
    detail: open.detail,
    value: open.value !== undefined ? money(open.value, open.unit) : '–',
  });
}

/** Sum of the open rewards and fees of all positions (in dollars, where a price is known). */
function openTotal(status: EngineStatus, solana: { usd: number; count: number }): number | undefined {
  let { usd: sum, count } = solana;
  let walletCounted = false;
  for (const slot of status.slots) {
    const view = slot.bot?.position;
    // Fables and Nest: every position shows the FABLES or NEST of the whole wallet; counted once (the fees of each)
    const wallet = view?.rewardsAsOf !== undefined;
    const open = view ? openEarnings(view, !wallet || !walletCounted) : undefined;
    if (wallet) walletCounted = true;
    if (open?.value !== undefined && open.unit === 'USD') {
      sum += open.value;
      count++;
    }
  }
  return count ? sum : undefined;
}

/**
 * Value of a position for the wallet's total, in dollars: its tokens and the open fees (unstaked) or rewards
 * (staked). The bot's leftovers are left out, they are in the wallet's balances already.
 */
export function positionWorthUsd(view: PositionView, withRewards = true): number | undefined {
  if (view.usd0 === undefined || view.usd1 === undefined) return undefined;
  const worth = (amount0: number, amount1: number) => amount0 * view.usd0! + amount1 * view.usd1!;
  const fees = view.staked && !view.farming ? 0 : worth(view.fees0, view.fees1);
  const all = stakedRewards(view);
  const rewards = withRewards && earnsRewards(view) && all !== undefined && view.rewardUsd !== undefined ? all * view.rewardUsd : 0;
  return worth(view.amount0, view.amount1) + fees + rewards;
}

/** The positions of the wallet (staked ones included), the most valuable first, with their sum in dollars. */
function walletHoldings(status: EngineStatus): {
  rows: { slot: SlotStatus; view: PositionView; usd?: number }[];
  usd: number;
  stakedUsd: number;
} {
  const rows: { slot: SlotStatus; view: PositionView; usd?: number }[] = [];
  let fablesCounted = false;
  for (const slot of status.slots) {
    const view = slot.bot?.position;
    if (!view || !view.inWallet || (view.empty && !view.staked && view.fees0 === 0 && view.fees1 === 0)) continue;
    // Fables and Nest: the FABLES or NEST of the whole wallet stand at every position; in the total once
    const wallet = view.rewardsAsOf !== undefined;
    rows.push({ slot, view, usd: positionWorthUsd(view, !wallet || !fablesCounted) });
    if (wallet) fablesCounted = true;
  }
  rows.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
  const usd = rows.reduce((sum, row) => sum + (row.usd ?? 0), 0);
  const stakedUsd = rows.reduce((sum, row) => sum + (row.view.staked ? (row.usd ?? 0) : 0), 0);
  return { rows, usd, stakedUsd };
}

/** "Heute", "Gestern" or the date, above the entries of a day in the protocol. */
function dayLabel(at: number): string {
  const day = new Date(at);
  const today = new Date();
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = Math.round((start(today) - start(day)) / 86_400_000);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  return day.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** True while the user types in a field of the page (a new rendering would throw the input away). */
function isEditing(element: Element | null, container: HTMLElement): boolean {
  if (!element || !container.contains(element)) return false;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  return element instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(element.type);
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

/** Why a swap did not happen, for the sheet with the other ways: with what became of the money. */
function refusedText(error: WayRefusedError): string {
  if (error instanceof NotSentError) return error.message;
  const stopped = /^Transaktion fehlgeschlagen: (0x[0-9a-f]+)/i.exec(error.message);
  const why = stopped ? `Die Chain hat den Tausch abgebrochen (Transaktion ${shortAddress(stopped[1]!)}).${error.message.slice(stopped[0].length)}` : error.message;
  return `${/[.!?]$/.test(why) ? why : `${why}.`} Getauscht ist nichts, bezahlt höchstens das Gas.`;
}

function tradeErrorText(error: unknown): string {
  return error instanceof TradeError || error instanceof SendError ? error.message : errorText(error);
}

export function errorText(error: unknown): string {
  if (error instanceof ValidationError || error instanceof WalletInputError) return error.message;
  return readable(error instanceof Error ? error.message : String(error));
}

/** The name of the app with its logo (the photo of Conan) as the heading of a screen. */
/** "app.uniswap.org" of a site's address. */
function browserHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function brand(text: string): HTMLElement {
  return h('h1', { class: 'brand' }, h('img', { class: 'brand-logo', src: LOGO, alt: '', 'aria-hidden': 'true' }), text);
}

/** "14:20" today, else "12.12." (the start of a younger line of the total). */
function relativeStart(at: number, now: number): string {
  const date = new Date(at);
  return now - at < 20 * 3_600_000 ? time(at) : `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.`;
}

/** A small line of the total over time, with the area under it (no axes: the change stands above it). */
function sparkline(points: readonly [number, number][]): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const width = 300;
  const height = 46;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'worth-line');
  svg.setAttribute('aria-hidden', 'true');
  const t0 = points[0]![0];
  const t1 = points[points.length - 1]![0];
  const values = points.map((point) => point[1]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const range = high - low || Math.max(1, high * 0.01);
  const x = (t: number) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * width : width);
  const y = (v: number) => 4 + (1 - (v - low) / range) * (height - 8);
  const line = points.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = document.createElementNS(ns, 'path');
  area.setAttribute('d', `${line} L${width} ${height} L0 ${height} Z`);
  area.setAttribute('class', 'worth-area');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', line);
  path.setAttribute('class', 'worth-stroke');
  svg.append(area, path);
  return svg;
}

/** Where the reading of the pool finder's list stands: its lines by their class. */
function finderLines(state: PoolFinderState): Record<'finder-state' | 'finder-sources', string> {
  const sources = state.sources.map(({ source, loading, error, count, note }) => {
    const name = SOURCE_NAMES[source];
    return loading ? `${name} lädt …` : error ? reasonOf(name, error) : `${name} ${num(count ?? 0, 0)}${note ? ` (${note})` : ''}`;
  });
  return {
    'finder-state': state.updatedAt
      ? `Stand ${dateTime(state.updatedAt)}${state.checked ? ` · ${num(state.checked, 0)} Einträge von DefiLlama geprüft` : ''}`
      : state.loading
        ? 'Die Pool-Liste wird geladen …'
        : 'Noch keine Daten.',
    'finder-sources': sources.length ? `Quellen: ${sources.join(' · ')}` : '',
  };
}

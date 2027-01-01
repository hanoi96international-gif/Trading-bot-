// The runner of the app's bots with fakes for the wallet, the prices and the swaps: what each mode does, the limits,
// the emergency stop, failures, waiting for a rebalance and the price orders.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { AbiCoder, Wallet, formatUnits, parseUnits, verifyTypedData } from 'ethers';
import { AGENT_TYPES, L1_DOMAIN, actionHash } from '../src/hypercore.ts';
import { type BotSettings, type BotState, type CarryBot, type DcaBot, type GuardBot, type OrderBot, type PortfolioBot, type SwitchBot, type TraderBot, NATIVE, checkBot, emptyState, isFailing, traderCapital } from '../src/bots.ts';
import { NoConnectionError, silentCause } from '../src/no-connection.ts';
import type { LiveTrading } from '../src/pool-check.ts';
import { type YieldPool, finderPools } from '../src/pools.ts';
import { BotRunner, type BotRunnerHooks, botStateKey, candlesKey, learnerKey } from '../src/app/bot-runner.ts';
import { BridgeError, type BridgeInput, type BridgePlan } from '../src/app/bridge.ts';
import type { BridgeRequest, BridgeStatus } from '../src/app/relay.ts';
import type { ApiRequest } from '../src/app/device.ts';
import type { Engine } from '../src/app/engine.ts';
import { LogBuffer } from '../src/app/engine.ts';
import { memoryStorage } from '../src/app/platform.ts';
import type { AppSettings } from '../src/app/settings.ts';
import { SolanaPositionError } from '../src/app/solana-positions.ts';
import { TRANSFER_TOPIC } from '../src/chain.ts';
import type { SavedVault } from '../src/app/my-vaults.ts';
import type { TxWatch } from '../src/app/tx.ts';
import { HalfwayError, type SwapPlan, type SwapWatch, TradeError, type Trader } from '../src/app/trader.ts';
import type { VaultInfo } from '../src/app/vault-trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { portfolioPlan, traderPlan } from '../src/app/bot-plan.ts';
import type { WalletHistory, WalletTx } from '../src/app/wallet-history.ts';
import type { Candle } from '../src/trading/candles.ts';
import { type EnterDecision, type LearnerState, LIVE_LEVEL, closePosition, newLearner, openPosition, serializeLearner } from '../src/trading/learner.ts';
import { PORTFOLIO_RULE, PORTFOLIO_TOOLS } from '../src/trading/portfolio.ts';

const WALLET = '0x00000000000000000000000000000000000000aa';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const ARB = '0x912CE59144191C1204E64559FE8253a0e49E6548';
/** USDC on Arbitrum: known to the app, none of it in the wallet. */
const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
/** WETH on Arbitrum: the new pool's of a move to another chain. */
const ARB_WETH = '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1';
/** AERO on Base: a second coin of the portfolio trader on the same chain. */
const AERO = '0x940181a94A35A4569E4529A3CDfB74e38FD98631';
const TOKENS: Record<string, { symbol: string; decimals: number }> = {
  [AERO.toLowerCase()]: { symbol: 'AERO', decimals: 18 },
  [USDC.toLowerCase()]: { symbol: 'USDC', decimals: 6 },
  [WETH.toLowerCase()]: { symbol: 'WETH', decimals: 18 },
  [ARB.toLowerCase()]: { symbol: 'ARB', decimals: 18 },
  [ARB_USDC.toLowerCase()]: { symbol: 'USDC', decimals: 6 },
  [ARB_WETH.toLowerCase()]: { symbol: 'WETH', decimals: 18 },
};
// a morning of a user in Germany, wherever the tests run: the plans go by the local clock, the daily candles by UTC
process.env.TZ = 'Europe/Berlin';
const START = new Date(2026, 11, 16, 9, 0, 0).getTime();

let now = START;
const realNow = Date.now;
beforeEach(() => {
  now = START;
  Date.now = () => now;
});
afterEach(() => {
  Date.now = realNow;
});

interface World {
  /** The page: drawn when something changed. */
  changed?: () => void;
  /** The token balances get no answer. */
  balancesFail?: boolean;
  /** The price oracle ends with this; who kept silent about the prices that are missing in it. */
  pricesFail?: Error;
  pricesOpen?: Error;
  /** The trader played by the test. */
  hooksTrader: Trader;
  hooksBridge: NonNullable<BotRunnerHooks['bridge']>;
  followed: [string, string][];
  runner: BotRunner;
  settings: AppSettings;
  storage: ReturnType<typeof memoryStorage>;
  log: LogBuffer;
  prices: Map<string, number>;
  balances: Map<string, bigint>;
  busy: Set<string>;
  /** Chains whose open rebalances all wait for the gas coin (Engine.chainWaitsForGas). */
  waitsForGas: Set<string>;
  reserved: Map<string, bigint>;
  /** Swaps asked for (prepareSwap) and sent (swap). */
  asked: { tokenIn?: string; tokenOut?: string; amount: string }[];
  sent: SwapPlan[];
  messages: string[];
  history: WalletTx[];
  /** Makes the next swaps lose this share of their value (1 = none). */
  quoteFactor: number;
  /** Tokens whose price is beyond doubt (small letters). */
  mainTokens: Set<string>;
  /** Error of the next prepareSwap calls. */
  failWith?: Error;
  /** The chain gives no answer (a phone without network). */
  offline?: boolean;
  /** The services give none, as the phone says it: the request fails (never a status 0), while the chain answers. */
  silent?: boolean;
  /** Positions of the engine (status().slots), exits asked for and rebalance holds by slot. */
  slots: unknown[];
  exits: { id: string; to?: string; reason?: string }[];
  holds: Map<string, number | undefined>;
  /** Candles of Hyperliquid's ETH market (the learning trader's data) and the requests for them. */
  candles: Candle[];
  api: ApiRequest[];
  /** Daily candles by coin (the portfolio trader's data). */
  daily: Map<string, Candle[]>;
  /** Bridges asked for (portfolio trader, pool switcher), Relay's quotes without a balance, and Relay's answers. */
  bridged: BridgeInput[];
  /** ETH turned into WETH; what Relay's quote names as the currency of a refund. */
  wrapped: bigint[];
  relayRefund?: { chainId: string; address: string; symbol: string; decimals: number };
  quotes: BridgeRequest[];
  /** Relay refuses the next bridges with this; `relayHolds`: deposits are taken but nothing arrives; the state Relay tells. */
  relayRefuse?: string | Error;
  /** Relay's quote for a plan ends with this. */
  quoteFails?: Error;
  /** The ways ("8453>42161") asked about before money goes over Relay, and what speaks against it now. */
  calmAsked: string[];
  relayTrouble?: Error;
  /** A swap that was planned ends with this, before anything goes out. */
  swapFails?: Error;
  relayHolds?: boolean;
  /** Share of the value Relay's offer loses beside its fee (0.2: a fifth). */
  relayLoses?: number;
  relayState?: BridgeStatus['state'];
  /** Deposits move the balances (the portfolio trader's tests move them themselves). */
  relayMoves?: boolean;
  /** Vaults of the finder, and the one vault of the world (USDC, shares 1:1 when put in). */
  finderVaults: object[];
  vault: { shares: bigint; assets: bigint };
  /** What the vaults keep of a deposit and a withdrawal. */
  vaultCost?: { deposit: number; withdraw: number };
  /** Withdrawals asked for: everything or a part, and the caller's own shares. */
  withdrawals: { all: boolean; own?: bigint }[];
  /** Hyperliquid's perps account of the world: value, positions, open stops, and the actions signed by the wallet. */
  perps: { value: number; positions: Map<string, { size: number; entry: number }>; orders: { coin: string; oid: number; size: number; triggerPx: number; isBuy: boolean }[]; actions: Record<string, unknown>[]; nextOid: number; marks: Map<string, number>; dropAnswer?: boolean | string; refuse?: boolean; liquidation?: Map<string, number>; fills: Record<string, unknown>[] };
  /** HyperCore's spot account (USDC, UBTC, UETH), funding per hour of the perps, and the transfers spot ↔ perps. */
  core: { dropAnswer?: boolean | string; spot: Map<string, number>; funding: Map<string, number>; transfers: { amount: number; toPerp: boolean }[]; refuseSpot?: boolean; paid: Map<string, number> };
  nonce: number;
  openTx: number;
  /** The next swap gets no confirmation: its transaction was mined (the nonce moves on) or is still open. */
  /**
   * The next swap ends without a confirmation: "mined" it is in a block, "reverted" it failed there, "open" it waits,
   * "lost" its number is used but nobody has a receipt, "never" the app ended before it went out, "half" the first of
   * two swaps is through and the second is not sent.
   */
  noConfirm?: 'mined' | 'reverted' | 'open' | 'lost' | 'never' | 'half';
  receipts: Map<string, { hash: string; status: number; logs: { address: string; topics: string[]; data: string }[] }>;
  /** Chains whose node fails every read (a node down; the others answer). */
  brokenChains: Set<string>;
  /** Merkl's answers by chain (else 404). */
  merkl: Map<string, { status: number; body: string }>;
  /** Positions that left the engine (status().ended), the pools of the finder, positions added and their settings. */
  ended: unknown[];
  finderPools: unknown[];
  added: { chainId: string; id: string; dex: string }[];
  updated: { id: string; patch: Record<string, unknown> }[];
  /** New positions planned and opened by the trader (the pool switcher); `createFails`: the next open fails. */
  planned: { amount0: string; amount1: string; rangePercent: number; stake: boolean }[];
  created: number;
  createFails?: Error;
  /** The next open gets into a block, but the app ends before it hears of it. */
  createLost?: boolean;
  /** The next deposit into the vault gets into a block, but the app ends before it hears of it. */
  depositLost?: boolean;
  /** The same for the next withdrawal; and a vault that pays nothing out (its sentence). */
  withdrawLost?: boolean;
  vaultShut?: string | Error;
  /** Looking at a vault ends with this error. */
  vaultFails?: Error;
  /** "Meine Vaults". */
  saved: SavedVault[];
  /** What the pool a switcher wants to move to holds and what its first token costs; an error: no answer. */
  targetPool?: { heldUsd?: number; usd0?: number | undefined; elsewhere?: [number | undefined, number | undefined] } | Error;
  /** What the plan of a new position has against its pool's price. */
  priceDoubt?: string;
  /** What DexScreener says was traded in it. */
  live?: LiveTrading;
}

function makeWorld(bots: BotSettings[], options: { maxGasGwei?: number } = {}): World {
  const storage = memoryStorage();
  const log = new LogBuffer();
  const settings = { bots, chains: options.maxGasGwei ? { '8453': { maxGasGwei: options.maxGasGwei } } : {}, slots: [], running: true } as unknown as AppSettings;
  const world = {
    settings,
    storage,
    log,
    prices: new Map([
      [USDC.toLowerCase(), 1],
      [WETH.toLowerCase(), 3000],
    ]),
    balances: new Map<string, bigint>([
      ['native', parseUnits('1', 18)],
      [USDC.toLowerCase(), parseUnits('1000', 6)],
      [WETH.toLowerCase(), parseUnits('2', 18)],
    ]),
    busy: new Set<string>(),
    waitsForGas: new Set<string>(),
    reserved: new Map<string, bigint>(),
    asked: [],
    sent: [],
    messages: [],
    history: [],
    quoteFactor: 1,
    mainTokens: new Set(),
    slots: [],
    exits: [],
    holds: new Map(),
    candles: [],
    api: [],
    daily: new Map(),
    bridged: [],
    calmAsked: [],
    wrapped: [],
    quotes: [],
    finderVaults: [],
    vault: { shares: 0n, assets: 0n },
    withdrawals: [],
    perps: { value: 0, positions: new Map(), orders: [], actions: [], nextOid: 100, marks: new Map(), fills: [] },
    core: { spot: new Map([['USDC', 0]]), funding: new Map([['BTC', 0.0000125], ['ETH', 0.00005]]), transfers: [], paid: new Map() },
    nonce: 0,
    openTx: 0,
    receipts: new Map(),
    saved: [],
    brokenChains: new Set<string>(),
    merkl: new Map(),
    ended: [],
    finderPools: [],
    added: [],
    updated: [],
    planned: [],
    created: 0,
    followed: [],
  } as unknown as World;
  const engine = {
    address: WALLET,
    signerOn: () => PERPS_SIGNER,
    sendLock: () => ({ readTag: 'latest', readNow: <T>(_: unknown, at: (tag: 'latest') => Promise<T>) => at('latest'), run: <T>(work: () => Promise<T>) => work() }),
    chainBusy: (chainId: string) => world.busy.has(chainId),
    chainWaitsForGas: (chainId: string) => world.waitsForGas.has(chainId),
    positionTokensOn: () => world.reserved,
    status: () => ({ slots: world.slots, ended: world.ended }),
    follow: (id: string, before: string) => {
      world.followed.push([id, before]);
    },
    addPosition: async (chainId: string, id: string, dex: string) => {
      world.added.push({ chainId, id, dex });
      return { id: `pos-${dex}-${chainId}-${id}` };
    },
    updatePosition: (id: string, patch: Record<string, unknown>) => world.updated.push({ id, patch }),
    exitPending: (id: string) => world.exits.some((exit) => exit.id === id),
    holdRebalance: (id: string, until: number | undefined) => world.holds.set(id, until),
    requestExit: (id: string, to?: string, reason?: string, zap?: string) => {
      world.exits.push({ id, to, reason, ...(zap ? { zap } : {}) });
      return 'Auflösen angefordert.';
    },
  } as unknown as Engine;
  const coder = AbiCoder.defaultAbiCoder();
  const provider = {
    // balanceOf of the tokens
    call: async (tx: { to: string }) => {
      if (world.balancesFail) throw new Error('keine Antwort');
      return coder.encode(['uint256'], [world.balances.get(tx.to.toLowerCase()) ?? 0n]);
    },
    getBalance: async () => world.balances.get('native') ?? 0n,
    getBlock: async () => ({ baseFeePerGas: parseUnits('0.01', 'gwei') }),
    // the wallet's nonce: mined, and with the transactions still open
    getTransactionReceipt: async (hash: string) => world.receipts.get(hash) ?? null,
    getTransactionCount: async (_address: string, tag: string) => world.nonce + (tag === 'pending' ? world.openTx : 0),
    send: async (method: string) => {
      if (world.offline) throw Object.assign(new Error('RPC base nicht erreichbar'), { code: 'NETWORK_ERROR' });
      return method === 'eth_blockNumber' ? '0x10' : null;
    },
  };
  const oracle = {
    gasWethAddress: WETH,
    usd: async (address: string) => {
      if (world.pricesFail) throw world.pricesFail;
      return world.prices.get(address.toLowerCase());
    },
    unanswered: (address: string) => (world.prices.has(address.toLowerCase()) ? undefined : world.pricesOpen),
    isStable: (address: string) => address.toLowerCase() === USDC.toLowerCase() || address.toLowerCase() === ARB_USDC.toLowerCase(),
    isMain: (address: string) => world.mainTokens.has(address.toLowerCase()),
    learn: () => undefined,
  };
  // a chain whose node is down fails every read with an error of the node (it answers, but wrongly)
  const brokenProvider = (chainId: string) => {
    const fail = async () => {
      throw new Error(`Knoten von ${chainId} meldet einen Fehler`);
    };
    return { ...provider, call: fail, getBalance: fail, getBlock: fail };
  };
  const wallet = {
    requireEngine: () => engine,
    provider: (chainId: string) => (world.brokenChains.has(chainId) ? brokenProvider(chainId) : provider),
    token: async (_chainId: string, address: string) => TOKENS[address.toLowerCase()] ?? null,
    oracle: async () => oracle,
    fees: async () => ({ tip: parseUnits('0.001', 'gwei'), maxFee: parseUnits('0.02', 'gwei') }),
  } as unknown as WalletHome;
  const refOf = (token: string | undefined) => {
    const address = token ?? WETH;
    return { address, ...TOKENS[address.toLowerCase()]! };
  };
  const trader = {
    wrapNative: async (_chainId: string, amount: bigint) => {
      world.wrapped.push(amount);
      world.balances.set('native', world.balances.get('native')! - amount);
      world.balances.set(WETH.toLowerCase(), (world.balances.get(WETH.toLowerCase()) ?? 0n) + amount);
      return `0x${'7'.repeat(64)}`;
    },
    // a WETH/USDC pool of Uniswap V3 at 3.000 $ (the pool switcher's new position), on Arbitrum with its tokens
    poolInfo: async (target: { chainId: string; dex: string }) => {
      const [weth, usdc] = target.chainId === '42161' ? [ARB_WETH, ARB_USDC] : [WETH, USDC];
      return {
      chainId: target.chainId,
      dex: target.dex,
      pool: '0x00000000000000000000000000000000000000b0',
      key: 500,
      tickSpacing: 10,
      fee: 500,
      token0: { address: weth, symbol: 'WETH', decimals: 18 },
      token1: { address: usdc, symbol: 'USDC', decimals: 6 },
      balance0: world.balances.get(weth.toLowerCase()) ?? 0n,
      balance1: world.balances.get(usdc.toLowerCase()) ?? 0n,
      ethAvailable: 0n,
      price: 3000,
      tick: 0,
      sqrtPriceX96: BigInt(Math.round(Math.sqrt(3000 * 1e6 / 1e18) * 2 ** 96)),
      usd0: 3000,
      usd1: 1,
      };
    },
    // the look at the pool before a move: 2 million $ at 3.000 $, what the finder says (a test may change it)
    poolDepth: async (_target: unknown, doubted?: boolean) => {
      assert.equal(doubted, true, 'was kosten die Token bei allen anderen als diesem Pool');
      if (world.targetPool instanceof Error) throw world.targetPool;
      const { heldUsd, usd0, elsewhere } = { heldUsd: 2_000_000, usd0: 3000, elsewhere: undefined, ...world.targetPool };
      return {
        ...(elsewhere ? { elsewhere } : {}),
        tick: 0,
        tickSpacing: 10,
        liquidity: 1n,
        sqrtPriceX96: BigInt(Math.round(Math.sqrt((3000 * 1e6) / 1e18) * 2 ** 96)),
        decimals0: 18,
        decimals1: 6,
        usd0,
        usd1: 1,
        held0: 0n,
        held1: parseUnits(String(heldUsd), 6),
      };
    },
    openedIn: () => '99',
    planCreate: async (request: { info: unknown; amount0: string; amount1: string; rangePercent: number; stake: boolean }) => {
      world.planned.push({ amount0: request.amount0, amount1: request.amount1, rangePercent: request.rangePercent, stake: request.stake });
      return { ...request, budget0: request.amount0 ? parseUnits(request.amount0, 18) : 0n, budget1: request.amount1 ? parseUnits(request.amount1, 6) : 0n, ...(world.priceDoubt ? { priceDoubt: world.priceDoubt } : {}) };
    },
    create: async (plan: { budget0: bigint; budget1: bigint; stake: boolean; info: { token0: { address: string }; token1: { address: string } } }, _progress?: unknown, watch?: TxWatch) => {
      if (world.createFails) {
        const error = world.createFails;
        world.createFails = undefined;
        throw error;
      }
      world.created++;
      const lost = world.createLost ? `0x${'7'.repeat(64)}` : undefined;
      if (lost) {
        world.createLost = undefined;
        watch?.signed?.(lost, world.nonce++);
        world.receipts.set(lost, { hash: lost, status: 1, logs: [] });
      }
      const [key0, key1] = [plan.info.token0.address.toLowerCase(), plan.info.token1.address.toLowerCase()];
      world.balances.set(key0, (world.balances.get(key0) ?? 0n) - plan.budget0);
      world.balances.set(key1, (world.balances.get(key1) ?? 0n) - plan.budget1);
      if (lost) throw new TradeError(`Keine Bestätigung nach 10 Minuten: ${lost}`);
      return { tokenId: '99', hash: `0x${'6'.repeat(64)}`, staked: plan.stake, rest0: 0n, rest1: 12n * 10n ** 6n };
    },
    prepareSwap: async (request: { tokenIn?: string; tokenOut?: string; amount: string; slippagePercent: number }): Promise<SwapPlan> => {
      world.asked.push(request);
      if (world.failWith) throw world.failWith;
      const tokenIn = refOf(request.tokenIn);
      const tokenOut = refOf(request.tokenOut);
      const amountIn = parseUnits(request.amount, tokenIn.decimals);
      const valueIn = Number(request.amount) * world.prices.get(tokenIn.address.toLowerCase())!;
      const out = (valueIn / world.prices.get(tokenOut.address.toLowerCase())!) * world.quoteFactor;
      const quoteOut = parseUnits(out.toFixed(tokenOut.decimals), tokenOut.decimals);
      return {
        chainId: '8453',
        via: 'pool',
        tokenIn,
        tokenOut,
        nativeIn: !request.tokenIn,
        nativeOut: !request.tokenOut,
        wrapIn: false,
        unwrapOut: false,
        amountIn,
        quoteOut,
        minOut: (quoteOut * 995n) / 1000n,
        slippagePercent: request.slippagePercent,
        symbolIn: request.tokenIn ? tokenIn.symbol : 'ETH',
        symbolOut: request.tokenOut ? tokenOut.symbol : 'ETH',
        wayLabel: 'Aero CL100',
        quotes: [],
        lines: ['Weg: Aero CL100'],
        warnings: [],
      };
    },
    swap: async (plan: SwapPlan, _progress: unknown, watch?: SwapWatch) => {
      if (world.swapFails) throw world.swapFails;
      world.sent.push(plan);
      const how = world.noConfirm;
      const hash = `0x${String(world.sent.length).padStart(64, '4')}`;
      if (how) {
        world.noConfirm = undefined;
        if (how !== 'never') watch?.signed?.(hash, how === 'half' ? 'first' : 'last', world.nonce);
        if (how === 'open') world.openTx++;
        else if (how !== 'never') world.nonce++;
        if (how === 'mined' || how === 'reverted' || how === 'half') world.receipts.set(hash, { hash, status: how === 'reverted' ? 0 : 1, logs: [] });
        throw new Error(`Keine Bestätigung nach 10 Minuten: ${hash}`);
      }
      // the wallet changes like after the swap
      const inKey = plan.nativeIn ? 'native' : plan.tokenIn.address.toLowerCase();
      const outKey = plan.nativeOut ? 'native' : plan.tokenOut.address.toLowerCase();
      world.balances.set(inKey, (world.balances.get(inKey) ?? 0n) - plan.amountIn);
      world.balances.set(outKey, (world.balances.get(outKey) ?? 0n) + plan.quoteOut);
      return { hashes: [`0x${'1'.repeat(64)}`], swapHash: `0x${'2'.repeat(64)}`, received: plan.quoteOut };
    },
  } as unknown as Trader;
  const history = { add: (entry: WalletTx) => world.history.push(entry) } as unknown as WalletHistory;
  const hooks: BotRunnerHooks = {
    settings,
    contracts: {} as BotRunnerHooks['contracts'],
    storage,
    log,
    wallet,
    trader,
    liveTrading: async () => world.live,
    vaults: {
      inspect: async (chainId: string, address: string) => {
        if (world.vaultFails) throw world.vaultFails;
        return {
          chainId,
          address,
          name: 'Steak USDC',
          symbol: 'sUSDC',
          decimals: 6,
          asset: { address: USDC, symbol: 'USDC', decimals: 6 },
          totalAssets: parseUnits('20000000', 6),
          shares: world.vault.shares,
          assets: world.vault.assets,
          balance: world.balances.get(USDC.toLowerCase()) ?? 0n,
          cost: world.vaultCost,
        };
      },
      planDeposit: async (info: VaultInfo, amountText: string) => {
        const amount = parseUnits(amountText, 6);
        return { info, amount, wrap: 0n, shares: amount, lines: ['In den Vault'], warnings: [] };
      },
      deposit: async (plan: { amount: bigint }, _progress?: unknown, watch?: TxWatch) => {
        const lost = world.depositLost ? `0x${'8'.repeat(64)}` : undefined;
        world.depositLost = undefined;
        if (lost) {
          watch?.signed?.(lost, world.nonce++);
          world.receipts.set(lost, { hash: lost, status: 1, logs: [] });
        }
        world.balances.set(USDC.toLowerCase(), world.balances.get(USDC.toLowerCase())! - plan.amount);
        // shares at the vault's price now (1:1 while it is empty)
        const shares = world.vault.shares > 0n ? (plan.amount * world.vault.shares) / world.vault.assets : plan.amount;
        world.vault.shares += shares;
        world.vault.assets += plan.amount;
        if (lost) throw new TradeError(`Keine Bestätigung nach 10 Minuten: ${lost}`);
        return { hashes: [`0x${'4'.repeat(64)}`], hash: `0x${'4'.repeat(64)}`, shares };
      },
      // like the vault trader: "all" is all of the caller's own shares (ownShares), never more than the wallet holds
      planWithdraw: async (info: VaultInfo, all: boolean, amountText: string, _unwrap: boolean, ownShares?: bigint) => {
        const mine = ownShares !== undefined && ownShares < world.vault.shares ? ownShares : world.vault.shares;
        if (world.vaultShut) throw world.vaultShut instanceof Error ? world.vaultShut : new TradeError(world.vaultShut);
        world.withdrawals.push({ all, own: ownShares });
        return {
          info,
          shares: all ? mine : undefined,
          assets: all ? (world.vault.shares > 0n ? (world.vault.assets * mine) / world.vault.shares : 0n) : parseUnits(amountText, 6),
          unwrap: false,
          lines: ['Aus dem Vault'],
          warnings: [],
        };
      },
      withdraw: async (plan: { shares?: bigint; assets: bigint }, _progress?: unknown, watch?: TxWatch) => {
        const burned = plan.shares ?? (world.vault.shares * plan.assets) / world.vault.assets;
        const received = plan.shares !== undefined ? (world.vault.assets * burned) / world.vault.shares : plan.assets;
        world.vault.shares -= burned;
        world.vault.assets -= received;
        world.balances.set(USDC.toLowerCase(), world.balances.get(USDC.toLowerCase())! + received);
        if (world.withdrawLost) {
          world.withdrawLost = undefined;
          const lost = `0x${'9'.repeat(64)}`;
          watch?.signed?.(lost, world.nonce++);
          world.receipts.set(lost, { hash: lost, status: 1, logs: [transferLog(VAULT, WALLET, ZERO, burned), transferLog(USDC, VAULT, WALLET, received)] });
          throw new TradeError(`Keine Bestätigung nach 10 Minuten: ${lost}`);
        }
        return { hashes: [`0x${'5'.repeat(64)}`], hash: `0x${'5'.repeat(64)}`, received, burned };
      },
    } as unknown as BotRunnerHooks['vaults'],
    vaultBook: { add: (vault: SavedVault) => void world.saved.push(vault) } as unknown as BotRunnerHooks['vaultBook'],
    poolDetails: { details: async () => ({ address: '0x00000000000000000000000000000000000057ea' }) } as unknown as BotRunnerHooks['poolDetails'],
    history,
    candlePauseMs: 0,
    finder: () => ({ pools: world.finderPools, vaults: world.finderVaults, updatedAt: Date.now() }) as unknown as ReturnType<BotRunnerHooks['finder']>,
    refreshFinder: () => undefined,
    notify: (title, text) => world.messages.push(`${title}: ${text}`),
    saveSettings: () => undefined,
    changed: () => world.changed?.(),
    // Hyperliquid's candleSnapshot: the candles of the world in the asked time span
    requester: async (request) => {
      world.api.push(request);
      if (world.silent) throw new NoConnectionError('Zeitüberschreitung');
      if (request.url === 'https://api.hyperliquid.xyz/exchange') return coreExchange(world, request.body ?? '') ?? perpsExchange(world, request.body ?? '');
      if (request.url.startsWith('https://api.merkl.xyz/')) return world.merkl.get(new URL(request.url).searchParams.get('chainId') ?? '') ?? { status: 404, body: '' };
      if (request.url !== 'https://api.hyperliquid.xyz/info') return { status: 404, body: '' };
      const { req, type, user } = JSON.parse(request.body ?? '{}') as { type: string; user?: string; req: { coin: string; interval: string; startTime: number; endTime: number } };
      // the perpetuals with funding (an hour's rate) and open interest
      if (type === 'metaAndAssetCtxs') {
        const universe = [{ name: 'BTC', szDecimals: 5, maxLeverage: 40 }, { name: 'ETH', szDecimals: 4, maxLeverage: 25 }];
        const contexts = [
          { funding: String(world.core.funding.get('BTC') ?? 0.0000125), openInterest: '100', markPx: String(world.perps.marks.get('BTC') ?? 45000) },
          { funding: String(world.core.funding.get('ETH') ?? 0.00005), openInterest: '1000', markPx: String(world.perps.marks.get('ETH') ?? 3000) },
        ];
        return { status: 200, body: JSON.stringify([{ universe }, contexts]) };
      }
      if (type === 'clearinghouseState') {
        assert.equal(user, WALLET);
        const assetPositions = [...world.perps.positions].map(([coin, p]) => ({
          type: 'oneWay',
          position: { coin, szi: String(p.size), entryPx: String(p.entry), positionValue: String(Math.abs(p.size) * (world.perps.marks.get(coin) ?? p.entry)), unrealizedPnl: '0', liquidationPx: world.perps.liquidation?.has(coin) ? String(world.perps.liquidation.get(coin)) : null, marginUsed: '1', leverage: { type: 'cross', value: 2 }, cumFunding: { sinceOpen: String(world.core.paid.get(coin) ?? 0) } },
        }));
        return { status: 200, body: JSON.stringify({ marginSummary: { accountValue: String(world.perps.value), totalMarginUsed: '0' }, crossMaintenanceMarginUsed: '0', withdrawable: String(world.perps.value), assetPositions }) };
      }
      // hourly funding of a perp since a time (the carry's choice)
      if (type === 'fundingHistory') {
        const { coin, startTime } = JSON.parse(request.body ?? '{}') as { coin: string; startTime: number };
        const rate = world.core.funding.get(coin);
        const rows: { coin: string; fundingRate: string; premium: string; time: number }[] = [];
        for (let t = Math.ceil(startTime / 3_600_000) * 3_600_000; rate !== undefined && t <= now && rows.length < 500; t += 3_600_000) rows.push({ coin, fundingRate: String(rate), premium: '0', time: t });
        return { status: 200, body: JSON.stringify(rows) };
      }
      // HyperCore's spot pairs: UBTC/USDC (@142) and UETH/USDC (@151) at the perps' marks
      if (type === 'spotMetaAndAssetCtxs') {
        const tokens = [
          { name: 'USDC', index: 0, tokenId: `0x${'0'.repeat(32)}`, szDecimals: 8, weiDecimals: 8 },
          { name: 'UBTC', index: 197, tokenId: `0x${'1'.repeat(32)}`, szDecimals: 5, weiDecimals: 10 },
          { name: 'UETH', index: 221, tokenId: `0x${'2'.repeat(32)}`, szDecimals: 4, weiDecimals: 9 },
        ];
        const universe = [{ name: '@142', index: 142, tokens: [197, 0] }, { name: '@151', index: 151, tokens: [221, 0] }];
        const contexts = [
          { coin: '@142', markPx: String(world.perps.marks.get('BTC') ?? 45000), dayNtlVlm: '10000000' },
          { coin: '@151', markPx: String(world.perps.marks.get('ETH') ?? 3000), dayNtlVlm: '10000000' },
        ];
        return { status: 200, body: JSON.stringify([{ tokens, universe }, contexts]) };
      }
      if (type === 'spotClearinghouseState') {
        assert.equal(user, WALLET);
        const index: Record<string, number> = { USDC: 0, UBTC: 197, UETH: 221 };
        const balances = [...world.core.spot].map(([coin, total]) => ({ coin, token: index[coin] ?? 999, total: String(total), hold: '0' }));
        return { status: 200, body: JSON.stringify({ balances }) };
      }
      // the account's fills since a time (the stop that fired)
      if (type === 'userFillsByTime') {
        assert.equal(user, WALLET);
        const { startTime } = JSON.parse(request.body ?? '{}') as { startTime: number };
        return { status: 200, body: JSON.stringify(world.perps.fills.filter((fill) => (fill.time as number) >= startTime)) };
      }
      if (type === 'frontendOpenOrders') {
        const orders = world.perps.orders.map((o) => ({ coin: o.coin, side: o.isBuy ? 'B' : 'A', sz: String(o.size), oid: o.oid, isTrigger: true, triggerPx: String(o.triggerPx), reduceOnly: true, orderType: 'Stop Market', isPositionTpsl: false }));
        return { status: 200, body: JSON.stringify(orders) };
      }
      if (req.interval === '1d') {
        const rows = (world.daily.get(req.coin) ?? [])
          .filter((c) => c.t >= req.startTime && c.t <= req.endTime)
          .map((c) => ({ t: c.t, T: c.t + DAY - 1, s: req.coin, i: '1d', o: String(c.o), c: String(c.c), h: String(c.h), l: String(c.l), v: String(c.v), n: 10 }));
        return { status: 200, body: JSON.stringify(rows) };
      }
      if (req.coin !== 'ETH') return { status: 200, body: '[]' };
      const rows = world.candles
        .filter((c) => c.t >= req.startTime && c.t <= req.endTime)
        .map((c) => ({ t: c.t, T: c.t + H4 - 1, s: 'ETH', i: '4h', o: String(c.o), c: String(c.c), h: String(c.h), l: String(c.l), v: String(c.v), n: 10 }));
      return { status: 200, body: JSON.stringify(rows) };
    },
  };
  // Relay: 0,1 % comes off; a deposit leaves the wallet and (unless held) arrives on the other chain at once
  const relayOut = (amount: bigint, fromDecimals: number, toDecimals: number) => (amount * 999n * 10n ** BigInt(toDecimals)) / (1000n * 10n ** BigInt(fromDecimals));
  hooks.bridge = {
    checkCalm: async (from, to) => {
      world.calmAsked.push(`${from}>${to}`);
      if (world.relayTrouble) throw world.relayTrouble;
    },
    prepare: async (input) => {
      world.bridged.push(input);
      if (world.relayRefuse) throw typeof world.relayRefuse === 'string' ? new Error(world.relayRefuse) : world.relayRefuse;
      const amount = parseUnits(input.amount, input.from.decimals);
      const n = world.bridged.length;
      // (the portfolio trader's tests count what arrives without Relay's fee)
      const all = (amount * 10n ** BigInt(input.to.decimals)) / 10n ** BigInt(input.from.decimals);
      const share = BigInt(Math.round((1 - (world.relayLoses ?? 0)) * 1_000));
      const quote = !world.relayMoves ? { amountIn: amount, amountOut: (all * share) / 1_000n } : { amountIn: amount, amountOut: (relayOut(amount, input.from.decimals, input.to.decimals) * share) / 1_000n, requestId: `req-${n}`, statusPath: `/intents/status/v3?requestId=req-${n}`, ...(world.relayRefund ? { refund: world.relayRefund } : {}) };
      return { quote: quote as unknown as BridgePlan['quote'], input, at: Date.now(), lines: ['Über Relay'], warnings: [], otherRecipient: false };
    },
    execute: async (plan) => {
      const { from, to } = plan.input;
      const amount = parseUnits(plan.input.amount, from.decimals);
      const key = from.address.toLowerCase();
      if (world.relayMoves && world.balances.has(key)) {
        world.balances.set(key, world.balances.get(key)! - amount);
        if (!world.relayHolds) world.balances.set(to.address.toLowerCase(), (world.balances.get(to.address.toLowerCase()) ?? 0n) + relayOut(amount, from.decimals, to.decimals));
      }
      return { depositHash: `0x${'3'.repeat(64)}` };
    },
    relay: {
      quote: async (request) => {
        world.quotes.push(request);
        if (world.quoteFails) throw world.quoteFails;
        const fromToken = TOKENS[request.fromToken.toLowerCase()]!;
        const usdIn = Number(formatUnits(request.amount, fromToken.decimals)) * (world.prices.get(request.fromToken.toLowerCase()) ?? 1);
        return { request, amountIn: request.amount, amountOut: relayOut(request.amount, fromToken.decimals, TOKENS[request.toToken.toLowerCase()]!.decimals), usdIn, usdOut: usdIn * 0.999, seconds: 2 } as unknown as BridgePlan['quote'];
      },
      status: async () => ({ state: world.relayState ?? 'pending', inTxHashes: [], txHashes: [] }),
    },
  };
  world.hooksTrader = trader;
  world.hooksBridge = hooks.bridge!;
  world.runner = new BotRunner(hooks);
  return world;
}

const PERPS_SIGNER = new Wallet(`0x${'ab'.repeat(32)}`);

/**
 * HyperCore's side of the exchange for the carry: USDC between spot and perps (signed as a user action) and IOC spot
 * orders (asset 10000 + pair) filled at the mark. Undefined: an action of the perps (perpsExchange).
 */
function coreExchange(world: World, body: string): { status: number; body: string } | undefined {
  const { action, nonce, signature } = JSON.parse(body) as { action: Record<string, unknown>; nonce: number; signature: { r: string; s: string; v: number } };
  if (action.type === 'usdClassTransfer') {
    const domain = { name: 'HyperliquidSignTransaction', version: '1', chainId: Number(BigInt(action.signatureChainId as string)), verifyingContract: '0x0000000000000000000000000000000000000000' };
    const types = { 'HyperliquidTransaction:UsdClassTransfer': [{ name: 'hyperliquidChain', type: 'string' }, { name: 'amount', type: 'string' }, { name: 'toPerp', type: 'bool' }, { name: 'nonce', type: 'uint64' }] };
    assert.equal(verifyTypedData(domain, types, action, signature), PERPS_SIGNER.address, 'transfer signed by the wallet');
    assert.equal(action.nonce, nonce);
    const amount = Number(action.amount);
    const toPerp = action.toPerp === true;
    const from = toPerp ? (world.core.spot.get('USDC') ?? 0) : world.perps.value;
    if (amount > from + 1e-9) return { status: 200, body: JSON.stringify({ status: 'err', response: 'Insufficient balance for transfer.' }) };
    world.core.spot.set('USDC', (world.core.spot.get('USDC') ?? 0) + (toPerp ? -amount : amount));
    world.perps.value += toPerp ? amount : -amount;
    world.core.transfers.push({ amount, toPerp });
    world.perps.actions.push(action);
    return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'default' } }) };
  }
  const orders = action.orders as { a: number; b: boolean; p: string; s: string }[] | undefined;
  if (action.type !== 'order' || !orders?.length || orders[0]!.a < 10_000) return undefined;
  const signer = verifyTypedData(L1_DOMAIN, AGENT_TYPES, { source: 'a', connectionId: actionHash(action, nonce) }, signature);
  assert.equal(signer, PERPS_SIGNER.address, 'signed by the wallet');
  world.perps.actions.push(action);
  if (world.core.refuseSpot) return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'order', data: { statuses: [{ error: 'Order could not immediately match against any resting orders.' }] } } }) };
  const order = orders[0]!;
  const [coin, perp] = order.a === 10_142 ? ['UBTC', 'BTC'] : ['UETH', 'ETH'];
  const mark = world.perps.marks.get(perp) ?? 3000;
  const size = Number(order.s);
  const usdcLeft = (world.core.spot.get('USDC') ?? 0) + (order.b ? -size * mark * 1.0007 : size * mark * 0.9993);
  const coinLeft = (world.core.spot.get(coin) ?? 0) + (order.b ? size : -size);
  if (usdcLeft < -1e-9 || coinLeft < -1e-9) return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'order', data: { statuses: [{ error: 'Insufficient spot balance asset=10151' }] } } }) };
  world.core.spot.set('USDC', usdcLeft);
  world.core.spot.set(coin, coinLeft);
  if (typeof world.core.dropAnswer === 'string') {
    const answer = world.core.dropAnswer;
    world.core.dropAnswer = false;
    return { status: 200, body: answer };
  }
  return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'order', data: { statuses: [{ filled: { totalSz: order.s, avgPx: String(mark), oid: world.perps.nextOid++ } }] } } }) };
}

/** Hyperliquid's /exchange of the world: checks the wallet's signature, fills IOC orders at the mark, keeps stops. */
function perpsExchange(world: World, body: string): { status: number; body: string } {
  const { action, nonce, signature } = JSON.parse(body) as { action: Record<string, unknown>; nonce: number; signature: { r: string; s: string; v: number } };
  const signer = verifyTypedData(L1_DOMAIN, AGENT_TYPES, { source: 'a', connectionId: actionHash(action, nonce) }, signature);
  assert.equal(signer, PERPS_SIGNER.address, 'signed by the wallet');
  world.perps.actions.push(action);
  const names = ['BTC', 'ETH'];
  if (world.perps.refuse && action.type === 'order') return { status: 200, body: JSON.stringify({ status: 'err', response: 'Insufficient margin to place order.' }) };
  if (action.type === 'updateLeverage') return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'default' } }) };
  if (action.type === 'cancel') {
    for (const cancel of action.cancels as { o: number }[]) world.perps.orders = world.perps.orders.filter((o) => o.oid !== cancel.o);
    return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'cancel', data: { statuses: ['success'] } } }) };
  }
  const statuses = (action.orders as { a: number; b: boolean; p: string; s: string; r: boolean; t: Record<string, { triggerPx?: string }> }[]).map((order) => {
    const coin = names[order.a]!;
    const size = Number(order.s) * (order.b ? 1 : -1);
    if (order.t.trigger) {
      const oid = world.perps.nextOid++;
      world.perps.orders.push({ coin, oid, size: Number(order.s), triggerPx: Number(order.t.trigger.triggerPx), isBuy: order.b });
      return { resting: { oid } };
    }
    const mark = world.perps.marks.get(coin) ?? 3000;
    const position = world.perps.positions.get(coin) ?? { size: 0, entry: mark };
    const next = position.size + size;
    if (Math.abs(next) < 1e-9) world.perps.positions.delete(coin);
    else world.perps.positions.set(coin, { size: next, entry: Math.sign(next) === Math.sign(position.size) && Math.abs(next) > Math.abs(position.size) ? (position.size * position.entry + size * mark) / next : Math.abs(next) > Math.abs(position.size) ? mark : position.entry });
    return { filled: { totalSz: order.s, avgPx: String(mark), oid: world.perps.nextOid++ } };
  });
  // the network dropped after the exchange filled the order: the app gets no answer
  // (or one that does not say what became of the order)
  if (world.perps.dropAnswer && statuses.some((status) => 'filled' in status)) {
    const answer = world.perps.dropAnswer;
    world.perps.dropAnswer = false;
    return typeof answer === 'string' ? { status: 200, body: answer } : { status: 0, body: '' };
  }
  return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'order', data: { statuses } } }) };
}

/** The world's vault, and a transfer as a receipt tells it. */
const VAULT = '0x00000000000000000000000000000000000057ea';
const ZERO = '0x0000000000000000000000000000000000000000';
const topicOf = (address: string) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
const transferLog = (address: string, from: string, to: string, amount: bigint) => ({
  address,
  topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', topicOf(from), topicOf(to)],
  data: `0x${amount.toString(16).padStart(64, '0')}`,
});

function dca(patch: Partial<DcaBot> = {}): DcaBot {
  return {
    id: 'bot-dca-1',
    kind: 'dca',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 100,
    maxDayUsd: 200,
    slippagePercent: 0.5,
    createdAt: START,
    tokenIn: USDC,
    tokenOut: WETH,
    amount: '50',
    everyHours: 24,
    maxPriceUsd: 0,
    dipBoost: false,
    ...patch,
  };
}

function order(patch: Partial<OrderBot> = {}): OrderBot {
  return {
    id: 'bot-order-1',
    kind: 'order',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 5000,
    maxDayUsd: 10_000,
    slippagePercent: 0.5,
    createdAt: START,
    type: 'take-profit',
    token: WETH,
    quote: USDC,
    priceUsd: 3500,
    trailPercent: 5,
    sellPercent: 50,
    buyAmount: '',
    ...patch,
  };
}

const usdc = (units: bigint) => Number(formatUnits(units, 6));

/** WETH, AERO and a third token for baskets, with their prices in the world. */
function basketWorld(patch: Partial<DcaBot> = {}): World {
  const world = makeWorld([
    dca({
      amount: '90',
      tokenOut: WETH,
      basket: [
        { token: WETH, weight: 50 },
        { token: AERO, weight: 30 },
        { token: ARB, weight: 20 },
      ],
      labels: { [WETH.toLowerCase()]: 'WETH', [AERO.toLowerCase()]: 'AERO', [ARB.toLowerCase()]: 'ARB', [USDC.toLowerCase()]: 'USDC' },
      ...patch,
    }),
  ]);
  world.prices.set(AERO.toLowerCase(), 1.5);
  world.prices.set(ARB.toLowerCase(), 0.5);
  return world;
}
const boughtWith = (world: World) => world.sent.map((plan) => [plan.tokenOut.symbol, formatUnits(plan.amountIn, 6)]);

test('Korb: ein Kauf wird nach den Anteilen auf Tausche verteilt, eine Meldung am Ende, danach der nächste Termin', async () => {
  const world = basketWorld();
  await world.runner.run();
  assert.deepEqual(boughtWith(world), [['WETH', '45.0'], ['AERO', '27.0'], ['ARB', '18.0']]);
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.run, undefined);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.equal(world.messages.length, 1, world.messages.join('|'));
  assert.match(world.messages[0]!, /Korb gekauft: .*WETH, .*AERO, .*ARB\./);
  assert.deepEqual(Object.keys(state.parts!).sort(), [WETH, AERO, ARB].map((token) => token.toLowerCase()).sort());
  assert.ok(Math.abs(state.parts![AERO.toLowerCase()]!.bought - 18) < 0.01 && Math.abs(state.spentUsd! - 90) < 0.01);
  assert.equal(state.dayActions, 3);
  await world.runner.run();
  assert.equal(world.sent.length, 3, 'vor dem Termin kein weiterer Kauf');
});

test('Korb: ein Token ohne Kurs hält die anderen nicht auf, wird dreimal versucht und dann ausgelassen', async () => {
  const world = basketWorld();
  world.prices.delete(AERO.toLowerCase());
  await world.runner.run();
  assert.deepEqual(boughtWith(world).map(([symbol]) => symbol), ['WETH', 'ARB']);
  let state = world.runner.state('bot-dca-1');
  assert.match(state.note!, /Noch offen: AERO \(Kein Kurs für AERO/);
  assert.equal(state.nextAt, START + 24 * 3_600_000, 'der Termin läuft weiter');
  for (let k = 0; k < 2; k++) {
    now += 11 * 60_000;
    await world.runner.run();
  }
  state = world.runner.state('bot-dca-1');
  assert.equal(state.run, undefined);
  assert.match(world.messages.at(-1)!, /Ausgelassen: AERO .*Das Geld dafür bleibt im Wallet/);
  assert.equal(world.sent.length, 2, 'nichts doppelt gekauft');
});

test('Korb: kommt der Token später, wird nur er nachgekauft', async () => {
  const world = basketWorld();
  world.prices.delete(AERO.toLowerCase());
  await world.runner.run();
  world.prices.set(AERO.toLowerCase(), 1.5);
  now += 11 * 60_000;
  await world.runner.run();
  assert.deepEqual(boughtWith(world).map(([symbol]) => symbol), ['WETH', 'ARB', 'AERO']);
  assert.equal(world.runner.state('bot-dca-1').run, undefined);
});

/** A basket plan that bought its three tokens once (90 USDC). */
async function boughtBasket(patch: Partial<DcaBot> = {}): Promise<World> {
  const world = basketWorld(patch);
  await world.runner.run();
  assert.equal(world.sent.length, 3);
  world.sent.length = 0;
  world.messages.length = 0;
  return world;
}
const soldWith = (world: World) => world.sent.map((plan) => [plan.tokenIn.symbol, plan.tokenOut.symbol]);

test('Korb verkaufen: alles geht zurück in das Geld des Sparplans, eine Meldung, das Buch ist leer', async () => {
  const world = await boughtBasket();
  const before = world.balances.get(USDC.toLowerCase())!;
  world.prices.set(WETH.toLowerCase(), 6000);
  const text = await world.runner.sellPlan('bot-dca-1', 100, [WETH, AERO, ARB], () => undefined);
  assert.deepEqual(soldWith(world), [['WETH', 'USDC'], ['AERO', 'USDC'], ['ARB', 'USDC']]);
  assert.match(text, /Verkauft: WETH, AERO, ARB für zusammen 135(,\d+)? USDC\./);
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.sale, undefined);
  assert.deepEqual(state.parts, {});
  assert.ok(Math.abs(state.sold!.usd - 135) < 0.1 && Math.abs(state.sold!.gainUsd - 45) < 0.1, JSON.stringify(state.sold));
  assert.ok(Math.abs(usdc(world.balances.get(USDC.toLowerCase())! - before) - 135) < 0.1);
  assert.equal(world.messages.length, 1, world.messages.join('|'));
  // the next buy comes when it is due, not at once
  await world.runner.run();
  assert.equal(world.sent.length, 3);
});

test('Korb verkaufen: was schon vorher im Wallet lag, bleibt bis auf die letzte Stelle', async () => {
  for (const price of [3177.77, 2999.13, 1234.567, 4021.9]) {
    const world = basketWorld();
    const own = 123_456_789_012_345_678n;
    world.prices.set(WETH.toLowerCase(), price);
    world.balances.set(WETH.toLowerCase(), own);
    await world.runner.run();
    const bought = world.balances.get(WETH.toLowerCase())! - own;
    assert.ok(bought > 0n);
    for (const percent of [33, 50, 100]) await world.runner.sellPlan('bot-dca-1', percent, [WETH], () => undefined);
    const left = world.balances.get(WETH.toLowerCase())! - own;
    assert.ok(left >= 0n && left * 10n ** 12n <= bought, `${price}: gekauft ${bought}, übrig ${left}`);
  }
  // nothing of one's own: no crumb stays behind
  const world = basketWorld();
  world.prices.set(WETH.toLowerCase(), 3177.77);
  world.balances.set(WETH.toLowerCase(), 0n);
  await world.runner.run();
  await world.runner.sellPlan('bot-dca-1', 100, [WETH], () => undefined);
  assert.equal(world.balances.get(WETH.toLowerCase()), 0n);
});

test('Korb verkaufen: ein Teil, nur gewählte Token, ohne Rücksicht auf Limits und Testmodus', async () => {
  const world = await boughtBasket({ maxTradeUsd: 90, maxDayUsd: 90 });
  const bot = world.runner.list()[0] as DcaBot;
  world.runner.update({ ...bot, mode: 'test' });
  await world.runner.sellPlan('bot-dca-1', 50, [AERO], () => undefined);
  assert.deepEqual(soldWith(world), [['AERO', 'USDC']]);
  assert.ok(Math.abs(Number(formatUnits(world.sent[0]!.amountIn, 18)) - 9) < 1e-6);
  const state = world.runner.state('bot-dca-1');
  assert.ok(Math.abs(state.parts![AERO.toLowerCase()]!.bought - 9) < 1e-6 && Math.abs(state.spentUsd! - 76.5) < 0.01);
  assert.ok(state.parts![WETH.toLowerCase()]!.bought > 0);
  assert.equal(state.dayUsd, 90, 'der Verkauf zählt nicht zum Tageslimit');
});

test('Korb verkaufen: was gerade nicht geht, wird nachgeholt, auch bei ausgeschaltetem Sparplan', async () => {
  const world = await boughtBasket();
  const usd = world.prices.get(AERO.toLowerCase())!;
  world.prices.delete(AERO.toLowerCase());
  world.runner.setEnabled('bot-dca-1', false);
  const text = await world.runner.sellPlan('bot-dca-1', 100, [WETH, AERO, ARB], () => undefined);
  assert.match(text, /Verkauft: WETH, ARB .*Noch offen: AERO \(.*Er versucht es weiter/);
  assert.ok(world.runner.state('bot-dca-1').sale);
  world.prices.set(AERO.toLowerCase(), usd);
  now += 5 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2, 'noch nicht dran');
  now += 6 * 60_000;
  await world.runner.run();
  assert.deepEqual(soldWith(world).at(-1), ['AERO', 'USDC']);
  assert.equal(world.runner.state('bot-dca-1').sale, undefined);
  assert.match(world.messages.at(-1)!, /Verkauft: WETH, AERO, ARB/);
  now += 48 * 3_600_000;
  await world.runner.run();
  assert.equal(world.sent.length, 3, 'er ist aus: kein Kauf');
});

test('Korb verkaufen: dreimal ohne Kurs, dann bleibt der Token im Wallet und im Buch', async () => {
  const world = await boughtBasket();
  world.runner.setEnabled('bot-dca-1', false);
  world.prices.delete(AERO.toLowerCase());
  await world.runner.sellPlan('bot-dca-1', 100, [AERO], () => undefined);
  for (let k = 0; k < 3; k++) {
    now += 11 * 60_000;
    await world.runner.run();
  }
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.sale, undefined);
  assert.match(state.note!, /Verkauft wurde nichts\. Nicht verkauft: AERO/);
  assert.ok(state.parts![AERO.toLowerCase()]!.bought > 17);
});

test('Korb verkaufen: ohne Bestätigung wird nicht ein zweites Mal verkauft, der Beleg bucht den Verkauf', async () => {
  const world = await boughtBasket();
  world.noConfirm = 'mined';
  await world.runner.sellPlan('bot-dca-1', 100, [WETH, AERO], () => undefined).catch(() => undefined);
  assert.ok(world.runner.state('bot-dca-1').inFlight?.sale);
  world.balances.set(WETH.toLowerCase(), 0n);
  now += 40 * 60_000;
  await world.runner.run();
  now += 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.deepEqual(soldWith(world), [['WETH', 'USDC'], ['AERO', 'USDC']]);
  assert.equal(state.sale, undefined);
  assert.equal(state.parts![WETH.toLowerCase()], undefined);
  assert.ok(state.parts![ARB.toLowerCase()]!.bought > 0, 'ARB war nicht gewählt');
  assert.match(world.messages.at(-1)!, /Verkauft: WETH, AERO/);
});

test('Korb verkaufen: weiß niemand, was aus dem Verkauf wurde, gilt er als unklar', async () => {
  const world = await boughtBasket();
  world.noConfirm = 'lost';
  await world.runner.sellPlan('bot-dca-1', 100, [WETH], () => undefined).catch(() => undefined);
  now += 40 * 60_000;
  await world.runner.run();
  assert.deepEqual(soldWith(world), [['WETH', 'USDC']]);
  assert.match(world.messages.at(-1)!, /Unklar: WETH/);
  assert.equal(world.runner.state('bot-dca-1').sale, undefined);
});

test('Korb verkaufen: nur was frei im Wallet liegt; die Vorschau zeigt Betrag, Kosten und Gewinn', async () => {
  const world = await boughtBasket();
  world.balances.set(AERO.toLowerCase(), parseUnits('5', 18));
  world.balances.set(ARB.toLowerCase(), 0n);
  world.quoteFactor = 0.99;
  const seen: Record<string, { amount: number; short?: boolean; got?: number; gain?: number }> = {};
  await world.runner.saleOffer('bot-dca-1', 100, (offer) => (seen[offer.token.toLowerCase()] = { amount: offer.amount, short: offer.short, got: offer.probe?.gotUsd, gain: offer.gainUsd }), () => false);
  assert.deepEqual(Object.keys(seen), [WETH, AERO, ARB].map((token) => token.toLowerCase()));
  const weth = seen[WETH.toLowerCase()]!;
  assert.ok(weth.short === false && Math.abs(weth.got! - 44.55) < 0.05 && Math.abs(weth.gain! + 0.45) < 0.05, JSON.stringify(weth));
  assert.deepEqual([seen[AERO.toLowerCase()]!.amount, seen[AERO.toLowerCase()]!.short], [5, true]);
  assert.deepEqual([seen[ARB.toLowerCase()]!.amount, seen[ARB.toLowerCase()]!.got], [0, undefined]);
  assert.equal(world.sent.length, 0, 'die Vorschau sendet nichts');
  world.quoteFactor = 1;
  const text = await world.runner.sellPlan('bot-dca-1', 100, [AERO, ARB], () => undefined);
  assert.match(text, /Verkauft: AERO .*Nicht verkauft: ARB \(liegt nicht mehr frei im Wallet\)/);
  assert.equal(world.runner.state('bot-dca-1').parts![AERO.toLowerCase()], undefined);
});

test('Korb verkaufen: Not-Aus, doppelter Start und Beenden', async () => {
  const world = await boughtBasket();
  world.runner.setHalted(true);
  await assert.rejects(world.runner.sellPlan('bot-dca-1', 100, [WETH], () => undefined), /Not-Aus/);
  world.runner.setHalted(false);
  world.prices.delete(WETH.toLowerCase());
  await world.runner.sellPlan('bot-dca-1', 100, [WETH], () => undefined);
  await assert.rejects(world.runner.sellPlan('bot-dca-1', 100, [AERO], () => undefined), /läuft schon ein Verkauf/);
  assert.equal(world.runner.endSale('bot-dca-1'), true);
  assert.equal(world.runner.state('bot-dca-1').sale, undefined);
  assert.equal(world.runner.endSale('bot-dca-1'), false);
  assert.equal(world.sent.length, 0);
});

test('Sparplan mit einem Token verkaufen: Menge, Gewinn und neues Ziel', async () => {
  const world = makeWorld([dca()]);
  await world.runner.run();
  world.prices.set(WETH.toLowerCase(), 3300);
  await world.runner.sellPlan('bot-dca-1', 50, [WETH], () => undefined);
  const state = world.runner.state('bot-dca-1');
  assert.ok(Math.abs(state.spentUsd! - 25) < 0.01 && Math.abs(state.sold!.gainUsd - 2.5) < 0.01, JSON.stringify(state.sold));
  world.runner.update({ ...(world.runner.list()[0] as DcaBot), tokenOut: AERO, labels: { [AERO.toLowerCase()]: 'AERO' } });
  assert.equal(world.runner.state('bot-dca-1').bought, undefined);
  assert.ok(world.runner.state('bot-dca-1').parts![WETH.toLowerCase()]!.bought > 0);
});

test('Korb: „Vorher fragen“ macht einen Vorschlag für alles, eine Bestätigung kauft alle', async () => {
  const world = basketWorld({ mode: 'ask' });
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.equal(state.pending?.title, '90 USDC → Korb (WETH, AERO, ARB)');
  assert.equal(state.pending?.lines.length, 3);
  assert.match(state.pending!.lines[1]!, /^27 USDC → etwa 18 AERO$/);
  const text = await world.runner.confirm('bot-dca-1', () => undefined);
  assert.match(text, /ARB/);
  assert.deepEqual(boughtWith(world).map(([symbol]) => symbol), ['WETH', 'AERO', 'ARB']);
  assert.equal(world.runner.state('bot-dca-1').nextAt, START + 24 * 3_600_000);
});

test('Korb: im Testmodus wird nur gerechnet; zu wenig Geld lässt den ganzen Kauf aus', async () => {
  const world = basketWorld({ mode: 'test' });
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.equal(world.runner.state('bot-dca-1').history[0]!.text, 'Test: 90 USDC → Korb (WETH, AERO, ARB)');
  const poor = basketWorld();
  poor.balances.set(USDC.toLowerCase(), parseUnits('50', 6));
  await poor.runner.run();
  assert.equal(poor.sent.length, 0);
  assert.match(poor.runner.state('bot-dca-1').note!, /Zu wenig USDC für den Kauf \(50 von 90\)/);
});

test('Korb: „Aufteilung halten“ kauft mehr von dem, was zurückliegt', async () => {
  const world = basketWorld({ basketHold: true });
  await world.runner.run();
  // WETH doubles: the next buy goes to the two others first
  world.prices.set(WETH.toLowerCase(), 6000);
  now += 24 * 3_600_000 + 1000;
  await world.runner.run();
  const second = boughtWith(world).slice(3);
  // worth 90 + 27 + 18 = 135 and 90 more: wanted 112.5 / 67.5 / 45, missing 22.5 / 40.5 / 27
  assert.deepEqual(second.map(([symbol, amount]) => [symbol, Math.round(Number(amount) * 10) / 10]), [['WETH', 22.5], ['AERO', 40.5], ['ARB', 27]]);
});

test('Korb: endet die App mitten im Kauf, geht es mit den offenen Teilen weiter, nichts doppelt', async () => {
  const world = basketWorld();
  world.noConfirm = 'mined';
  await world.runner.run();
  // the first swap went out without a confirmation
  assert.ok(world.runner.state('bot-dca-1').inFlight, 'offen');
  now += 40 * 60_000;
  // first that swap is booked, then the others go on
  await world.runner.run();
  now += 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.run, undefined);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  const symbols = boughtWith(world).map(([symbol]) => symbol);
  assert.ok(symbols.filter((symbol) => symbol === 'WETH').length <= 1, 'WETH nicht noch einmal');
  assert.deepEqual(symbols.slice(-2), ['AERO', 'ARB']);
  // its receipt tells that it is through: booked like the others
  assert.match(world.messages.at(-1)!, /Korb gekauft: .*WETH/);
  assert.doesNotMatch(world.messages.at(-1)!, /Unklar/);
  assert.ok(state.parts![WETH.toLowerCase()] ?? state.parts![WETH], 'WETH steht im Buch');
});

test('Korb: weiß niemand, was aus einem Kauf wurde, wird er nicht wiederholt und als unklar genannt', async () => {
  const world = basketWorld();
  world.noConfirm = 'lost';
  await world.runner.run();
  now += 40 * 60_000;
  await world.runner.run();
  assert.equal(boughtWith(world).map(([symbol]) => symbol).filter((symbol) => symbol === 'WETH').length <= 1, true);
  assert.match(world.messages.at(-1)!, /Unklar: WETH/);
});

test('Korb: ein Token, dessen Vertrag nicht mehr antwortet, hält nur sich selbst auf', async () => {
  const DEAD = '0x00000000000000000000000000000000000dEaD1';
  const broken = { tokenOut: DEAD, basket: [{ token: DEAD, weight: 50 }, { token: WETH, weight: 50 }], labels: { [DEAD.toLowerCase()]: 'TOT', [WETH.toLowerCase()]: 'WETH' } };
  const world = basketWorld(broken);
  for (let k = 0; k < 3; k++) {
    await world.runner.run();
    now += 11 * 60_000;
  }
  assert.deepEqual(boughtWith(world).map(([symbol]) => symbol), ['WETH']);
  const state = world.runner.state('bot-dca-1');
  assert.match(world.messages.at(-1)!, /Korb gekauft: .*WETH\. Ausgelassen: TOT \(/);
  assert.equal(state.failures, 0);
  assert.equal((world.runner.list()[0] as DcaBot).enabled, true);
  // the proposal names it too, instead of failing as a whole
  const asked = basketWorld({ ...broken, mode: 'ask' });
  await asked.runner.run();
  assert.match(asked.runner.state('bot-dca-1').pending!.lines[0]!, /TOT: geht gerade nicht/);
});

test('Korb: fehlt beim Nachkauf der Kurs des Zahltokens, wird automatisch nichts ohne Prüfung gekauft', async () => {
  const world = basketWorld();
  world.prices.delete(AERO.toLowerCase());
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  world.prices.set(AERO.toLowerCase(), 1.5);
  world.prices.delete(USDC.toLowerCase());
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  world.prices.set(USDC.toLowerCase(), 1);
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 3);
});

test('Korb: umgestellt auf „Vorher fragen“ wird nichts ohne Bestätigung nachgekauft', async () => {
  const world = basketWorld();
  world.prices.delete(AERO.toLowerCase());
  await world.runner.run();
  const bot = world.runner.list()[0] as DcaBot;
  world.runner.update({ ...bot, mode: 'ask' });
  world.prices.set(AERO.toLowerCase(), 1.5);
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.throws(() => checkBot({ ...bot, basket: [{ token: WETH, weight: 100 }] }), /mindestens 2/);
});

test('bot runner: the test mode works everything out and sends nothing', async () => {
  const world = makeWorld([dca({ mode: 'test' })]);
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.equal(world.asked.length, 1); // the swap was worked out with real quotes
  assert.equal(state.history[0]!.test, true);
  assert.match(state.history[0]!.text, /^Test: 50 USDC → WETH/);
  assert.equal(state.dayUsd, 0);
  // the schedule moves on as if it had bought
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  // the state is saved
  assert.ok(world.storage.get(botStateKey('bot-dca-1')));
  // the next pass waits for the next turn
  await world.runner.run();
  assert.equal(world.asked.length, 1);
});

test('bot runner: without a price of the token a savings plan does not buy on its own, asks in the mode "ask" and keeps its turn', async () => {
  const world = makeWorld([dca()]);
  world.prices.delete(WETH.toLowerCase());
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.asked.length, 0);
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /^Kein Kurs für WETH: Automatisch kauft der Sparplan nur/);
  assert.equal(state.failures ?? 0, 0, 'kein Fehler des Bots');
  // the price is back ten minutes later: the turn was not lost
  world.prices.set(WETH.toLowerCase(), 3000);
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, state.note);
});

test('bot runner: a price that does not fit the pool is no gift: a savings plan does not buy on its own', async () => {
  const world = makeWorld([dca()]);
  world.quoteFactor = 1.4;
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.match(world.runner.state('bot-dca-1').note!, /^Der Kurs von WETH passt nicht zum Pool/);
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '300', 0.5)).doubtful, true);
  // a main token of the chain: its price is beyond doubt, a pool is just better
  world.mainTokens.add(WETH.toLowerCase());
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '300', 0.5)).doubtful, false);
  world.mainTokens.clear();
  // a few percent are the difference of two sources
  world.quoteFactor = 1.03;
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, world.runner.state('bot-dca-1').note);
});

test('bot runner: the form asks what a buy costs, whatever the wallet holds, and sends nothing', async () => {
  const world = makeWorld([]);
  world.balances.set(USDC.toLowerCase(), 0n);
  world.quoteFactor = 0.99;
  const probe = await world.runner.probeBuy('8453', USDC, WETH, '300', 0.5);
  assert.equal((world.asked[0] as { probe?: boolean }).probe, true);
  assert.ok(Math.abs(probe.paidUsd! - 300) < 1e-6 && Math.abs(probe.gotUsd! - 297) < 1e-3, JSON.stringify(probe));
  assert.deepEqual([probe.symbolOut, probe.maxLossPercent, probe.gasTooHigh, probe.way], ['WETH', 2, false, 'Aero CL100']);
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '300', 3)).maxLossPercent, 4, 'mit der Slippage des Bots');
  assert.deepEqual([probe.paid, probe.symbolIn, probe.capped], [300, 'USDC', false]);
  // more than the bot may move at once: what it would really buy counts
  const capped = await world.runner.probeBuy('8453', USDC, WETH, '45000', 0.5, 250);
  assert.ok(capped.capped && Math.abs(capped.paid - 250) < 1e-3 && capped.paidUsd === 250 && Math.abs(capped.gotUsd! - 247.5) < 1e-3, JSON.stringify(capped));
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '250', 0.5, 250)).capped, false);
  const { prepareSwap } = world.hooksTrader;
  world.hooksTrader.prepareSwap = async (request) => ({ ...(await prepareSwap(request)), hook: { hook: WETH, lpPips: 3000, hookPips: 7000, totalPips: 10_000 } });
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '300', 0.5)).hook!.hookPips, 7000);
  // a thousandth of a dollar: the gas alone is more than the bot accepts
  assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '0.001', 0.5)).gasTooHigh, true);
  world.hooksTrader.prepareSwap = async (request) => ({ ...(await prepareSwap(request)) });
  assert.equal(world.sent.length, 0);
});

test('bot runner: a bot stopped, changed or deleted while its prices come in sends nothing', async () => {
  const changes: [string, (runner: BotRunner) => void][] = [
    ['switched off', (runner) => runner.setEnabled('bot-dca-1', false)],
    ['kill switch', (runner) => runner.setHalted(true)],
    ['deleted', (runner) => runner.remove('bot-dca-1')],
    ['smaller amount', (runner) => runner.update(dca({ amount: '20' }))],
  ];
  for (const [name, change] of changes) {
    const world = makeWorld([dca()]);
    const push = world.asked.push.bind(world.asked);
    world.asked.push = (...items) => {
      world.asked.push = push;
      change(world.runner);
      return push(...items);
    };
    await world.runner.run();
    assert.equal(world.asked.length, 1, `${name}: the swap was being worked out`);
    assert.equal(world.sent.length, 0, `${name}: nothing sent`);
    if (name === 'deleted') {
      assert.equal(world.storage.get(botStateKey('bot-dca-1')), undefined, 'nothing of it is saved again');
      continue;
    }
    const state = world.runner.state('bot-dca-1');
    assert.match(state.note!, /Während der Prüfung geändert oder angehalten/, name);
    assert.equal(state.dayUsd ?? 0, 0, name);
    // allowed again (or with the new settings): the turn is not lost
    if (name === 'switched off') world.runner.setEnabled('bot-dca-1', true);
    if (name === 'kill switch') world.runner.setHalted(false);
    now += 5 * 60_000;
    await world.runner.run();
    assert.equal(world.sent.length, 1, `${name}: bought at the next look`);
    assert.equal(Number(world.asked.at(-1)!.amount), name === 'smaller amount' ? 20 : 50, name);
  }
});

test('bot runner: "Vorher fragen" proposes, waits, and sends only when confirmed', async () => {
  const world = makeWorld([dca({ mode: 'ask' })]);
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.pending!.title, /50 USDC → WETH/);
  assert.equal(world.runner.proposals().length, 1);
  assert.match(world.messages.at(-1)!, /Vorschlag: 50 USDC → WETH/);
  // the next pass does not ask again
  now += 60_000;
  await world.runner.run();
  assert.equal(world.asked.length, 1);
  // confirmed: worked out again with the prices of now and sent
  const steps: string[] = [];
  const text = await world.runner.confirm('bot-dca-1', (step) => steps.push(step));
  state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 1);
  assert.match(text, /50 USDC → 0,01666/);
  assert.equal(state.pending, undefined);
  assert.equal(state.dayActions, 1);
  assert.equal(state.dayUsd, 50);
  assert.equal(state.bought?.toFixed(6), '0.016667');
  assert.equal(world.history[0]!.kind, 'swap');
  await assert.rejects(world.runner.confirm('bot-dca-1', () => undefined), /nicht mehr offen/);
});

test('bot runner: an unanswered proposal lapses after an hour, a dropped one waits for the next turn', async () => {
  const world = makeWorld([dca({ mode: 'ask' })]);
  await world.runner.run();
  now += 61 * 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.pending, undefined);
  assert.match(state.history[0]!.text, /ohne Antwort verfallen/);
  assert.equal(state.nextAt, START + 24 * 3_600_000);
  assert.equal(world.sent.length, 0);
});

test('bot runner: "Jetzt prüfen" before the planned turn is an extra run and keeps the turn', async () => {
  const world = makeWorld([dca()]);
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  const planned = START + 24 * 3_600_000;
  assert.equal(world.runner.state('bot-dca-1').nextAt, planned);
  // an hour later the user buys once more by hand: the next turn stays tomorrow at 9:00
  now += 3_600_000;
  await world.runner.checkNow('bot-dca-1');
  assert.equal(world.sent.length, 2);
  assert.equal(world.runner.state('bot-dca-1').nextAt, planned);
  // in the mode "ask" such a proposal may lapse: the turn stays as well
  const bot = world.runner.find('bot-dca-1')!;
  world.runner.update({ ...bot, mode: 'ask' });
  await world.runner.run(); // a new mode keeps the turn (since 1.52.0): nothing before it
  assert.equal(world.runner.state('bot-dca-1').pending, undefined);
  assert.equal(world.runner.state('bot-dca-1').nextAt, planned);
  now = planned;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.ok(state.pending);
  const turn = state.nextAt!;
  world.runner.dismiss('bot-dca-1');
  assert.equal(state.nextAt, turn + 24 * 3_600_000, 'a proposal of the turn: the next turn');
  now += 2 * 3_600_000;
  await world.runner.checkNow('bot-dca-1');
  assert.ok(world.runner.state('bot-dca-1').pending);
  world.runner.dismiss('bot-dca-1');
  assert.equal(world.runner.state('bot-dca-1').nextAt, turn + 24 * 3_600_000, 'an early proposal leaves the turn');
});

test('bot runner: a savings plan reminds before its buy and says how far the money reaches', async () => {
  const world = makeWorld([dca({ amount: '50', remindHours: 12, labels: { [WETH.toLowerCase()]: 'WETH', [USDC.toLowerCase()]: 'USDC' } })]);
  world.balances.set(USDC.toLowerCase(), parseUnits('120', 6));
  await world.runner.run(); // the first buy at once
  assert.equal(world.sent.length, 1);
  let state = world.runner.state('bot-dca-1');
  const turn = START + 24 * 3_600_000;
  assert.equal(state.nextAt, turn);
  // after the buy: 70 USDC left, enough for one more buy
  assert.equal(state.funds?.covers, 1);
  assert.ok(Math.abs(state.funds!.have - 70) < 1e-9);
  // inside the day before the buy it reads the money every three hours while it reaches
  const messages = world.messages.length;
  assert.equal(world.runner.wanted(now), 3 * 3600);
  now = turn - 12 * 3_600_000 + 60_000;
  await world.runner.run();
  state = world.runner.state('bot-dca-1');
  assert.equal(state.remindedFor, turn);
  assert.equal(world.messages.length, messages + 1);
  assert.equal(world.messages.at(-1)!, 'Sparplan · Base: Am Do., 17.12.2026, 09:00 Uhr (in 11 Std. 59 Min.) kauft der Sparplan WETH für 50 USDC (≈ 50,00 $). Frei im Wallet: 70 USDC, reicht nur noch für den nächsten Kauf.');
  // only once for the same buy
  now += 60_000;
  await world.runner.run();
  assert.equal(world.messages.length, messages + 1);
  assert.equal(world.sent.length, 1);
});

test('bot runner: a savings plan tells a day ahead that money is missing, and once in 12 hours when it skips', async () => {
  const world = makeWorld([dca({ amount: '50', remindHours: 0 })]);
  world.balances.set(USDC.toLowerCase(), parseUnits('80', 6));
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  const turn = START + 24 * 3_600_000;
  let state = world.runner.state('bot-dca-1');
  assert.equal(state.funds?.covers, 0, '30 USDC left for a buy of 50');
  // without a reminder the plan still warns a day before the buy (here: right after the buy)
  assert.equal(state.shortToldFor, turn);
  const before = world.messages.length;
  assert.match(world.messages.at(-1)!, /Zu wenig USDC für den nächsten Kauf \(Do\., 17\.12\.2026, 09:00 Uhr\): frei sind 30 USDC, ein Kauf braucht 50 USDC\. Es fehlen 20 USDC; ohne Nachschub lässt er den Kauf aus\. Fülle USDC auf Base nach\./);
  // the overview and the tab see it (shortPlans reads the same state)
  assert.equal(state.funds!.covers < 1, true);
  // while money is missing it reads every half hour, but tells no more
  assert.equal(world.runner.wanted(now), 1800);
  now += 31 * 60_000;
  await world.runner.run();
  assert.equal(world.messages.length, before);
  // the buy is skipped: told within 12 hours already, so only the card and the protocol say it
  now = turn + 1000;
  await world.runner.run();
  state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 1);
  assert.match(state.note!, /Zu wenig USDC für den Kauf \(30 von 50\): ausgelassen/);
  assert.equal(world.messages.length, before + 1, 'more than 12 hours after the warning: the skip is told');
  // topped up: the next look sees it and the plan buys at its turn
  world.balances.set(USDC.toLowerCase(), parseUnits('500', 6));
  now = turn + 24 * 3_600_000 + 1000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(world.runner.state('bot-dca-1').funds?.covers, 9);
});

test('bot runner: a savings plan keeps its turn when changed, and buys at a time to the minute the user chose', async () => {
  const world = makeWorld([dca()]);
  await world.runner.run();
  const turn = START + 24 * 3_600_000;
  const bot = world.runner.find('bot-dca-1') as DcaBot;
  world.runner.update({ ...bot, amount: '60', remindHours: 3, everyHours: 168 });
  assert.equal(world.runner.state('bot-dca-1').nextAt, turn, 'the new interval counts from the planned turn');
  // a time chosen in the form: the buy waits for it, then the interval counts from there
  const chosen = START + 3 * 24 * 3_600_000 + 7 * 60_000; // 19.12. 09:07
  world.runner.update({ ...(world.runner.find('bot-dca-1') as DcaBot), startAt: chosen });
  assert.equal(world.runner.state('bot-dca-1').nextAt, chosen);
  now = chosen - 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  now = chosen + 5000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(world.runner.state('bot-dca-1').nextAt, chosen + 168 * 3_600_000);
  // a new plan with a first buy in the future: nothing at once
  const later = makeWorld([]);
  later.runner.add(dca({ id: 'bot-dca-2', startAt: now + 2 * 3_600_000 }));
  await later.runner.run();
  assert.equal(later.sent.length, 0);
  assert.equal(later.runner.state('bot-dca-2').nextAt, now + 2 * 3_600_000);
});

test('bot runner: a savings plan of 12,345 USDC buys for 12.345, not for as much as its limits allow', async () => {
  const world = makeWorld([dca({ amount: '12.345', maxTradeUsd: 100, maxDayUsd: 150 })]);
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 12.345);
});

test('bot runner: "Automatisch" sends within the limits of an action and of the day', async () => {
  const world = makeWorld([dca({ amount: '150', maxTradeUsd: 100, maxDayUsd: 150, everyHours: 1 })]);
  await world.runner.run();
  // cut to the limit of an action (a little below, for rounding)
  assert.equal(world.sent.length, 1);
  assert.ok(usdc(world.sent[0]!.amountIn) > 99.8 && usdc(world.sent[0]!.amountIn) <= 100, String(usdc(world.sent[0]!.amountIn)));
  // an hour later: only what is left of the day (≈ 50 $)
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.ok(usdc(world.sent[1]!.amountIn) > 49.8 && usdc(world.sent[1]!.amountIn) <= 50.1, String(usdc(world.sent[1]!.amountIn)));
  // then the day is used up: the bot says so once and waits
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  const state = world.runner.state('bot-dca-1');
  assert.match(state.note!, /Limit des Sparplans erreicht/);
  const told = world.messages.filter((message) => /Limit/.test(message)).length;
  now += 3_600_000;
  await world.runner.run();
  assert.equal(world.messages.filter((message) => /Limit/.test(message)).length, told);
});

test('bot runner: a buy that got no confirmation but is in a block is booked by its receipt', async () => {
  const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 100 })]);
  world.noConfirm = 'mined';
  await world.runner.run();
  const [hash, receipt] = [...world.receipts][0]!;
  // the receipt says what came in: a little less than expected
  const got = (world.sent[0]!.quoteOut * 99n) / 100n;
  const word = (value: string) => `0x${value.toLowerCase().replace('0x', '').padStart(64, '0')}`;
  receipt.logs.push({ address: WETH, topics: [TRANSFER_TOPIC, word(`0x${'9'.repeat(40)}`), word(WALLET)], data: word(got.toString(16)) });
  assert.deepEqual(world.runner.state('bot-dca-1').inFlight!.swap!.last, [hash], 'kept before it went out');
  now += 6 * 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 1, 'not bought again');
  assert.equal(state.inFlight, undefined);
  assert.ok(Math.abs(state.bought! - Number(got) / 1e18) < 1e-9, `${state.bought}`);
  assert.ok(state.history[0]!.ok && /ging durch/.test(state.history[0]!.text));
  assert.ok(state.nextAt! > now + 20 * 3_600_000, 'the next turn of the plan');
  assert.ok(world.history.some((entry) => entry.hash === hash), 'in the history of the wallet');
});

test('bot runner: a buy that failed on the chain, or never went out, is simply tried again', async () => {
  for (const how of ['reverted', 'never'] as const) {
    const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 200 })]);
    world.noConfirm = how;
    // (an approval of the plan went through before)
    if (how === 'never') world.nonce++;
    await world.runner.run();
    now += 6 * 60_000;
    await world.runner.run();
    assert.equal(world.sent.length, 2, how);
    const state = world.runner.state('bot-dca-1');
    assert.equal(state.inFlight, undefined, how);
    assert.ok(!state.history.some((entry) => /Unklar/.test(entry.text)), how);
  }
});

test('bot runner: a price order whose app ended right after sending does not buy a second time', async () => {
  const world = makeWorld([order({ type: 'limit-buy', priceUsd: 5000, buyAmount: '100' })]);
  world.noConfirm = 'mined';
  for (let i = 0; i < 12; i++) {
    now += 10 * 60_000;
    await world.runner.run();
  }
  assert.equal(world.sent.length, 1);
  assert.equal(world.runner.state('bot-order-1').done, true);
});

test('bot runner: the first of two swaps through and the second not: not repeated, counted and told', async () => {
  // the app ended between the two
  const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 200 })]);
  world.noConfirm = 'half';
  await world.runner.run();
  now += 6 * 60_000;
  await world.runner.run();
  // the trader itself said so
  const other = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 200 })]);
  other.hooksTrader.swap = async (plan) => {
    other.sent.push(plan);
    throw new HalfwayError('Der erste Schritt ist durch, der zweite brächte jetzt weniger als das Minimum. 50 USDG liegen im Wallet; tausche sie neu, wenn du willst.');
  };
  await other.runner.run();
  now += 6 * 60_000;
  await other.runner.run();
  for (const each of [world, other]) {
    const state = each.runner.state('bot-dca-1');
    assert.equal(each.sent.length, 1);
    assert.equal(state.inFlight, undefined);
    assert.ok(state.dayUsd >= 49, 'counted for the day');
    assert.ok(state.nextAt! > now + 20 * 3_600_000, 'the next turn of the plan');
    assert.ok(each.messages.some((message) => /erste (von zwei Schritten|Schritt)/.test(message)), each.messages.join('\n'));
  }
  assert.equal(other.runner.state('bot-dca-1').failures, 0);
});

test('bot runner: a buy nobody knows the end of is not bought again, and counts for the day', async () => {
  const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 100 })]);
  world.noConfirm = 'lost';
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(world.runner.state('bot-dca-1').inFlight?.nonce, 0, 'kept open with the nonce before');
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, 'not bought again');
  const state = world.runner.state('bot-dca-1');
  assert.equal(state.inFlight, undefined);
  assert.ok(state.history.some((entry) => /Unklar, ob/.test(entry.text)));
  assert.ok(state.dayUsd >= 49, `counted for the day: ${state.dayUsd}`);
  assert.ok(state.nextAt! > now + 20 * 3_600_000, 'the next turn of the plan');
  assert.ok(world.messages.some((message) => /Unklar, ob/.test(message)), 'the user is told');
});

test('bot runner: a transaction still open makes the bot wait; a dropped one lets it buy again', async () => {
  const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 200 })]);
  world.noConfirm = 'open';
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, 'waits for the open transaction');
  assert.match(world.runner.state('bot-dca-1').note ?? '', /Wartet auf eine offene Transaktion/);
  // the node dropped it: nothing was bought, the plan buys now
  world.openTx = 0;
  now += 2 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(world.runner.state('bot-dca-1').inFlight, undefined);
});

test('bot runner: emergency stop, a rebalance on the chain and the gas limit hold the bots back', async () => {
  const world = makeWorld([dca()]);
  world.runner.setHalted(true);
  assert.equal(await world.runner.run(), undefined);
  assert.equal(world.asked.length, 0);
  await assert.rejects(world.runner.checkNow('bot-dca-1'), /Not-Aus/);
  world.runner.setHalted(false);
  // a rebalance is open on Base: its tokens lie in the wallet, the bot waits a minute
  world.busy.add('8453');
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /Rebalance/);
  assert.equal(state.retryAt, now + 60_000);
  world.busy.clear();
  now += 61_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  // gas above the chain's limit (0,005 gwei, the block has 0,01): a savings plan waits
  const dear = makeWorld([dca()], { maxGasGwei: 0.005 });
  await dear.runner.run();
  state = dear.runner.state('bot-dca-1');
  assert.equal(dear.sent.length, 0);
  assert.match(state.note!, /Gas gerade zu teuer/);
});

test('bot runner: never the rest a position keeps in the wallet, and never a swap that loses value', async () => {
  const world = makeWorld([dca({ amount: '50' })]);
  // 980 of the 1000 USDC belong to a position bot's rest
  world.reserved.set(USDC.toLowerCase(), parseUnits('980', 6));
  await world.runner.run();
  let state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /Zu wenig USDC für den Kauf \(20 von 50\)/);
  assert.equal(state.failures, 0); // not a failure
  assert.equal(world.messages.filter((message) => /Zu wenig/.test(message)).length, 1);
  // a swap that would lose 5 %: refused (2 % allowed with a slippage of 0,5 %)
  const lossy = makeWorld([dca()]);
  lossy.quoteFactor = 0.95;
  await lossy.runner.run();
  state = lossy.runner.state('bot-dca-1');
  assert.equal(lossy.sent.length, 0);
  assert.equal(state.failures, 1);
  assert.match(state.lastError!, /weniger Wert.*Der Bot tauscht nicht/);
  // no price of the token, but the amount is too large for its pools: refused after a tap as well
  const thin = makeWorld([dca()]);
  const { prepareSwap } = thin.hooksTrader;
  thin.hooksTrader.prepareSwap = async (request) => ({ ...(await prepareSwap(request)), usdOut: undefined, impact: 0.915 });
  await thin.runner.run();
  assert.equal(thin.sent.length, 0);
  assert.match(thin.runner.state('bot-dca-1').lastError!, /brächte 91,5\s% weniger, als es für einen kleinen Betrag gäbe \(erlaubt sind 2\s%\)\. Der Bot tauscht nicht/);
  thin.hooksTrader.prepareSwap = async (request) => ({ ...(await prepareSwap(request)), usdOut: undefined, impact: 0.01 });
  assert.equal((await thin.runner.probeBuy('8453', USDC, WETH, '50', 0.5)).impact, 0.01);
});

test('bot runner: without a price, a swap nobody could measure is not made; a silent service is no failure of the bot', async () => {
  for (const unmeasured of ['silent', 'small'] as const) {
    const world = makeWorld([dca()]);
    const { prepareSwap } = world.hooksTrader;
    world.hooksTrader.prepareSwap = async (request) => ({ ...(await prepareSwap(request)), usdOut: undefined, unmeasured });
    for (let look = 0; look < 6; look++) {
      await world.runner.run();
      now += 5 * 3_600_000;
    }
    const state = world.runner.state('bot-dca-1');
    assert.equal(world.sent.length, 0, unmeasured);
    assert.match(state.lastError ?? '', unmeasured === 'silent' ? /ließ sich gerade nicht nachrechnen/ : /lässt sich nicht nachrechnen\. Der Bot tauscht so nicht/);
    // five failures switch a bot off: silence never does
    assert.equal(world.runner.find('bot-dca-1')!.enabled, unmeasured === 'silent', unmeasured);
    assert.equal(state.failures, unmeasured === 'silent' ? 0 : 5);
    // the form says before that the bot would not buy like this
    assert.equal((await world.runner.probeBuy('8453', USDC, WETH, '50', 0.5)).unmeasured, unmeasured);
  }
});

test('bot runner: an error of the app around a silent service stays "no answer"', async () => {
  for (const error of [new TradeError('Kein Weg für USDC → WETH auf Base gefunden.', silentCause()), Object.assign(new Error('RPC base nicht erreichbar'), { code: 'NETWORK_ERROR' })]) {
    const world = makeWorld([dca()]);
    world.failWith = error;
    for (let look = 0; look < 7; look++) {
      await world.runner.run();
      now += 5 * 3_600_000;
    }
    assert.equal(world.runner.find('bot-dca-1')!.enabled, true, error.message);
    assert.equal(world.runner.state('bot-dca-1').failures, 0);
  }
  const refused = makeWorld([dca()]);
  refused.failWith = new TradeError('Kein Weg für USDC → WETH auf Base gefunden.');
  for (let look = 0; look < 7; look++) {
    await refused.runner.run();
    now += 5 * 3_600_000;
  }
  assert.equal(refused.runner.find('bot-dca-1')!.enabled, false, 'ein echtes Nein zählt weiter');
});

test('bot runner: five failures in a row switch a bot off and say so', async () => {
  const world = makeWorld([dca()]);
  world.failWith = new Error('RPC antwortet nicht');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await world.runner.checkNow('bot-dca-1');
    assert.equal(world.runner.state('bot-dca-1').failures, attempt);
  }
  const bot = world.runner.find('bot-dca-1')!;
  assert.equal(bot.enabled, false);
  assert.match(world.messages.at(-1)!, /Nach 5 Fehlern in Folge ausgeschaltet: RPC antwortet nicht/);
  // waiting after a failure: 5 min, then longer
  const other = makeWorld([dca()]);
  other.failWith = new TradeError('Kein Pool für USDC → WETH.');
  await other.runner.run();
  assert.equal(other.runner.state('bot-dca-1').retryAt, now + 5 * 60_000);
  other.failWith = undefined;
  now += 60_000;
  await other.runner.run();
  assert.equal(other.sent.length, 0); // still waiting
  // switched on again by the user: the count starts anew
  world.runner.setEnabled('bot-dca-1', true);
  assert.equal(world.runner.state('bot-dca-1').failures, 0);
});

test('bot runner: looks without an answer of the network never switch a bot off, and it says when it lasts', async () => {
  const world = makeWorld([dca()]);
  world.failWith = new Error('Kein Kurs für WETH auf Base.');
  world.offline = true;
  for (let attempt = 1; attempt <= 12; attempt++) {
    await world.runner.checkNow('bot-dca-1');
    now += 10 * 60_000;
  }
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.runner.find('bot-dca-1')!.enabled, true);
  assert.equal(state.failures, 0);
  assert.match(state.note!, /^Keine Verbindung \(seit /);
  assert.ok(state.retryAt! - now <= 10 * 60_000);
  assert.equal(world.messages.filter((message) => /keine Verbindung/.test(message)).length, 1);
  // the network is back: it works again and says so
  world.offline = false;
  world.failWith = undefined;
  await world.runner.checkNow('bot-dca-1');
  assert.equal(world.runner.state('bot-dca-1').offlineSince, undefined);
  assert.match(world.messages.at(-1)!, /Verbindung wieder da/);
  // an error while the chain answers is a failure as before
  const other = makeWorld([dca()]);
  other.failWith = new Error('Kein Kurs für WETH auf Base.');
  await other.runner.checkNow('bot-dca-1');
  assert.equal(other.runner.state('bot-dca-1').failures, 1);
});

test('bot runner: a take-profit order arms, fires at the second check and sells its share of the wallet', async () => {
  const world = makeWorld([order()]);
  await world.runner.run();
  assert.match(world.runner.state('bot-order-1').note!, /^WETH 3\.000,00 \$ · verkauft ab 3\.500,00 \$$/);
  // the price is wanted again soon only once it held
  world.prices.set(WETH.toLowerCase(), 3600);
  now += 60_000;
  const wanted = await world.runner.run();
  assert.equal(wanted, 20);
  assert.equal(world.sent.length, 0);
  now += 20_000;
  await world.runner.run();
  // 50 % of 2 WETH, into USDC
  assert.equal(world.sent.length, 1);
  assert.equal(formatUnits(world.sent[0]!.amountIn, 18), '1.0');
  assert.equal(world.sent[0]!.tokenOut.symbol, 'USDC');
  const state = world.runner.state('bot-order-1');
  assert.equal(state.done, true);
  assert.match(state.note!, /Ausgeführt bei 3\.600,00 \$/);
  // done: nothing more
  now += 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
});

test('bot runner: a stop-loss sells even when gas is above the limit; an alarm only reports', async () => {
  const world = makeWorld([order({ type: 'stop-loss', priceUsd: 2900, sellPercent: 100 }), order({ id: 'bot-order-2', type: 'alarm-below', priceUsd: 2950 })], {
    maxGasGwei: 0.005,
  });
  world.prices.set(WETH.toLowerCase(), 2800);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  // 2 WETH ≈ 5.600 $: the first sale stops at the limit of an action (5.000 $), the rest follows at the next pass
  assert.equal(world.sent.length, 1);
  assert.ok(Math.abs(Number(formatUnits(world.sent[0]!.amountIn, 18)) - 4995 / 2800) < 0.001);
  assert.equal(world.runner.state('bot-order-1').done, undefined);
  now += 20_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(world.sent[0]!.amountIn + world.sent[1]!.amountIn, parseUnits('2', 18));
  assert.equal(world.runner.state('bot-order-1').done, true);
  const alarm = world.runner.state('bot-order-2');
  assert.equal(alarm.done, true);
  assert.ok(world.messages.some((message) => /Preisalarm unter: WETH kostet 2\.800,00 \$/.test(message)));
});

test('bot runner: a stop-loss sells in steps of an action but never waits for the limit of the day; a take-profit does', async () => {
  // 2 WETH ≈ 5.600 $, 1.000 $ an action and 1.000 $ a day
  const world = makeWorld([order({ type: 'stop-loss', priceUsd: 2900, sellPercent: 100, maxTradeUsd: 1000, maxDayUsd: 1000 })]);
  world.prices.set(WETH.toLowerCase(), 2800);
  await world.runner.run();
  for (let pass = 0; pass < 10 && !world.runner.state('bot-order-1').done; pass++) {
    now += 20_000;
    await world.runner.run();
  }
  assert.equal(world.runner.state('bot-order-1').done, true);
  assert.equal(world.sent.reduce((sum, plan) => sum + plan.amountIn, 0n), parseUnits('2', 18));
  assert.ok(world.sent.every((plan) => Number(formatUnits(plan.amountIn, 18)) * 2800 <= 1000));
  // a take-profit with the same limits stops at the limit of the day
  const profit = makeWorld([order({ type: 'take-profit', priceUsd: 2700, sellPercent: 100, maxTradeUsd: 1000, maxDayUsd: 1000 })]);
  profit.prices.set(WETH.toLowerCase(), 2800);
  await profit.runner.run();
  for (let pass = 0; pass < 5; pass++) {
    now += 20_000;
    await profit.runner.run();
  }
  // before 1.53.0 the stub of 1 $ left below the limit ended the order as if the wallet were empty
  assert.equal(profit.sent.length, 1);
  assert.match(profit.runner.state('bot-order-1').note!, /wartet auf das Limit von morgen/);
  assert.equal(profit.runner.state('bot-order-1').done, undefined);
  // the next day it goes on
  now += DAY;
  await profit.runner.run();
  now += 20_000;
  await profit.runner.run();
  assert.equal(profit.sent.length, 2);
});

test('bot runner: a savings plan buys the usual amount in a dip when the wallet holds no more', async () => {
  const world = makeWorld([dca({ dipBoost: true, amount: '100', maxTradeUsd: 500, maxDayUsd: 1000 })]);
  // a month of prices at 3.000 $, now 2.500 $ (more than 10 % below the mean): 150 USDC wanted, 120 in the wallet
  const state = world.runner.state('bot-dca-1');
  state.prices = Array.from({ length: 29 }, (_, day): [number, number] => [now - (29 - day) * DAY, 3000]);
  world.prices.set(WETH.toLowerCase(), 2500);
  world.balances.set(USDC.toLowerCase(), parseUnits('120', 6));
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 100);
  // with enough in the wallet, 1,5 times
  const more = makeWorld([dca({ dipBoost: true, amount: '100', maxTradeUsd: 500, maxDayUsd: 1000 })]);
  more.runner.state('bot-dca-1').prices = Array.from({ length: 29 }, (_, day): [number, number] => [now - (29 - day) * DAY, 3000]);
  more.prices.set(WETH.toLowerCase(), 2500);
  await more.runner.run();
  assert.equal(usdc(more.sent[0]!.amountIn), 150);
});

test('bot runner: a gas guard buys the gas coin with the stablecoin when it runs low', async () => {
  const world = makeWorld([
    { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 5, targetUsd: 20, maxTradeUsd: 25, maxDayUsd: 60 } as BotSettings,
  ]);
  // 0,001 ETH = 3 $ (below 5 $): buy 17 $ of ETH
  world.balances.set('native', parseUnits('0.001', 18));
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.symbolIn, 'USDC');
  assert.equal(world.sent[0]!.nativeOut, true);
  assert.equal(usdc(world.sent[0]!.amountIn), 17);
  assert.equal(world.asked[0]!.tokenOut, undefined);
  assert.notEqual(world.asked[0]!.tokenIn, NATIVE);
});

test('bot runner: a gas guard waits for a rebalance on the chain, unless that rebalance waits for gas itself', async () => {
  const world = makeWorld([
    { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 5, targetUsd: 20, maxTradeUsd: 25, maxDayUsd: 60 } as BotSettings,
  ]);
  world.balances.set('native', parseUnits('0.001', 18));
  world.busy.add('8453');
  await world.runner.run();
  assert.equal(world.sent.length, 0, 'wartet auf den Rebalance');
  assert.match(world.runner.state('bot-gas-1').note!, /wartet auf einen Rebalance/);
  // the rebalance cannot go on without gas: the guard is what it waits for
  world.waitsForGas.add('8453');
  now += 2 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.nativeOut, true);
});

test('bot runner: a gas guard checks each chain on its own: a chain whose node fails leaves the others to their top-up', async () => {
  const gasBot = { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['42161', '8453'], minUsd: 5, targetUsd: 20, maxTradeUsd: 25, maxDayUsd: 60 } as BotSettings;
  const world = makeWorld([gasBot]);
  world.brokenChains.add('42161');
  world.balances.set('native', parseUnits('0.001', 18));
  await world.runner.run();
  // Arbitrum fails first, Base still gets its gas
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.nativeOut, true);
  const state = world.runner.state('bot-gas-1');
  assert.equal(state.failures, 0);
  assert.ok(world.log.since(0).some((entry) => /Arbitrum.*Knoten von 42161 meldet einen Fehler/.test(entry.text)));
  // enough gas on Base now: the note names both chains, Arbitrum with its error, and it looks again within 15 minutes
  now += 11 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  const later = world.runner.state('bot-gas-1');
  assert.equal(later.failures, 0);
  assert.match(later.note!, /Arbitrum.*Knoten von 42161 meldet einen Fehler/);
  assert.match(later.note!, /Base: 20,00 \$ ETH/);
  assert.ok(later.nextAt! <= now + 15 * 60_000);
  // every chain fails: a failure of the bot as before
  const broken = makeWorld([gasBot]);
  broken.brokenChains.add('42161');
  broken.brokenChains.add('8453');
  await broken.runner.run();
  assert.equal(broken.runner.state('bot-gas-1').failures, 1);
  assert.equal(broken.sent.length, 0);
});

test('bot runner: a service that does not answer while the chain does never switches a bot off', async () => {
  const harvest = { ...dca(), id: 'bot-harvest-1', kind: 'harvest', chains: ['42161', '8453'], minUsd: 5, target: 'stable', everyHours: 24 } as BotSettings;
  const learning = { ...dca(), id: 'bot-trader-1', kind: 'trader', method: 'cycle', mode: 'test', token: WETH, quote: USDC, budgetUsd: 500, timeframe: '1d', maxDrawdownPercent: 40 } as unknown as BotSettings;
  const bots = [harvest, learning, portfolioBot({ mode: 'test' }), portfolioBot({ id: 'bot-perps-1', mode: 'test', venue: 'perps' }), carryBot()];
  const world = makeWorld(bots);
  world.silent = true;
  for (let attempt = 1; attempt <= 7; attempt++) {
    for (const { id } of bots) await world.runner.checkNow(id);
    now += 10 * 60_000;
  }
  for (const { id } of bots) {
    const state = world.runner.state(id);
    assert.equal(world.runner.find(id)!.enabled, true, id);
    assert.equal(state.failures, 0, `${id}: ${state.lastError}`);
    const service = id === 'bot-harvest-1' ? 'Merkl' : 'Hyperliquid';
    assert.match(state.note!, new RegExp(`^Keine Verbindung \\(seit \\d\\d:\\d\\d\\): ${service} antwortet nicht \\(Zeitüberschreitung\\)`), id);
  }
});

test('bot runner: a silent service after a real failure keeps the text of that failure, and the card does not count it', async () => {
  const world = makeWorld([{ ...dca(), id: 'bot-harvest-1', kind: 'harvest', chains: ['42161'], minUsd: 5, target: 'stable', everyHours: 24 } as BotSettings]);
  const state = () => world.runner.state('bot-harvest-1');
  world.merkl.set('42161', { status: 400, body: '' });
  await world.runner.checkNow('bot-harvest-1');
  assert.equal(state().failures, 1);
  assert.equal(isFailing(state()), true);
  world.silent = true;
  now += 10 * 60_000;
  await world.runner.checkNow('bot-harvest-1');
  assert.equal(state().failures, 1);
  assert.equal(isFailing(state()), false);
  assert.match(state().note!, /^Keine Verbindung/);
  assert.match(state().lastError!, /HTTP 400/);
  // off for weeks and on again: the old "seit …" is gone
  world.runner.setEnabled('bot-harvest-1', false);
  now += 21 * 86_400_000;
  world.runner.setEnabled('bot-harvest-1', true);
  assert.equal(state().offlineSince, undefined);
  assert.equal(state().note, undefined);
  await world.runner.checkNow('bot-harvest-1'); // (silent)
  assert.match(state().note!, /^Keine Verbindung/);
  assert.equal(state().failures, 0);
  // it answers again, with a refusal: a failure like before, and the connection is back
  world.silent = false;
  now += 10 * 60_000;
  await world.runner.checkNow('bot-harvest-1');
  assert.equal(state().failures, 1);
  assert.equal(state().offlineSince, undefined);
  assert.equal(isFailing(state()), true);
});

/** An error of the trader or of a vault behind which nobody answered (chain-error.ts hangs the cause on it). */
const unanswered = (message: string) => new TradeError(message, { cause: new NoConnectionError('HTTP 503') });

test('bot runner: a swap nobody answered to is no failure, one that was refused is, also when the user confirmed it', async () => {
  const text = 'Kein Weg für USDC → WETH auf Base gefunden. KyberSwap antwortet mit HTTP 503.';
  const looks = async (error: Error) => {
    now = START;
    const world = makeWorld([dca()]);
    world.failWith = error;
    for (let look = 1; look <= 7; look++) {
      await world.runner.run();
      now += 5 * 3_600_000;
    }
    return { enabled: world.runner.find('bot-dca-1')!.enabled, state: world.runner.state('bot-dca-1') };
  };
  const silent = await looks(unanswered(text));
  assert.deepEqual([silent.enabled, silent.state.failures], [true, 0]);
  assert.match(silent.state.note!, /^Keine Verbindung \(seit [^)]*\): Kein Weg für USDC → WETH/);
  const refused = await looks(new TradeError(text));
  assert.deepEqual([refused.enabled, refused.state.failures], [false, 5]);
  // confirmed by hand while nobody answers: the user reads why, and the bot proposes it again
  now = START;
  const world = makeWorld([dca({ mode: 'ask' })]);
  await world.runner.run();
  world.failWith = unanswered(text);
  await assert.rejects(world.runner.confirm('bot-dca-1', () => undefined), /KyberSwap antwortet mit HTTP 503/);
  const state = () => world.runner.state('bot-dca-1');
  assert.deepEqual([state().failures, state().pending], [0, undefined]);
  assert.match(state().note!, /^Keine Verbindung/);
  world.failWith = undefined;
  now = state().retryAt! + 1;
  await world.runner.run();
  assert.match(state().pending!.title, /50 USDC → WETH/);
  world.failWith = new TradeError(text);
  await assert.rejects(world.runner.confirm('bot-dca-1', () => undefined), /KyberSwap antwortet mit HTTP 503/);
  assert.equal(state().failures, 1);
});

test('bot runner: a reward whose swap nobody answered to keeps its tries, one that is refused stays in the wallet after three', async () => {
  const bot = { id: 'bot-harvest-1', kind: 'harvest', enabled: true, mode: 'auto', chainId: '8453', chains: ['8453'], target: 'stable', minUsd: 1, everyHours: 24, maxTradeUsd: 5000, maxDayUsd: 10_000, slippagePercent: 0.5, createdAt: START } as unknown as BotSettings;
  const world = makeWorld([bot]);
  world.balances.set(AERO.toLowerCase(), parseUnits('20', 18));
  world.prices.set(AERO.toLowerCase(), 1.5);
  const state = world.runner.state(bot.id);
  state.toSwap = [{ chainId: '8453', token: AERO, symbol: 'AERO', decimals: 18, amount: parseUnits('20', 18).toString(), price: 1.5, tries: 0 }];
  const look = async () => {
    now += 5 * 3_600_000;
    state.nextAt = now - 1;
    await world.runner.run();
  };
  world.failWith = unanswered('Base antwortet gerade nicht auf alle Fragen.');
  for (let i = 0; i < 5; i++) await look();
  assert.deepEqual([state.toSwap!.length, state.toSwap![0]!.tries, state.failures, world.asked.length], [1, 0, 0, 5]);
  // the way was found, and then nobody answered as it was to be sent
  world.failWith = undefined;
  world.swapFails = unanswered('Base antwortet gerade nicht.');
  for (let i = 0; i < 5; i++) await look();
  assert.deepEqual([state.toSwap!.length, state.toSwap![0]!.tries, state.failures, world.asked.length], [1, 0, 0, 10]);
  world.failWith = new TradeError('Kein Weg für AERO → USDC auf Base gefunden.');
  for (let i = 0; i < 3; i++) await look();
  assert.equal(state.toSwap?.length ?? 0, 0);
  assert.equal(world.asked.length, 13);
  assert.ok(world.messages.some((text) => /AERO lässt sich nicht tauschen .*bleibt im Wallet/.test(text)) || JSON.stringify(world.log).includes('AERO lässt sich nicht tauschen'));
});

test('bot runner: a vault nobody answered for is not left out for a day; one that says no is', async () => {
  const yieldBot = { id: 'bot-yield-1', kind: 'yield', enabled: true, mode: 'auto', chainId: '8453', token: USDC, keep: '0', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false, maxTradeUsd: 5000, maxDayUsd: 10000, slippagePercent: 0.5, createdAt: START } as BotSettings;
  const silent = unanswered('Der Vault ist gerade nicht lesbar: HTTP 503');
  for (const bot of [yieldBot, portfolioBot({ parkCash: true }), dca({ park: true, everyHours: 168 })]) {
    now = START;
    const start = () => {
      const world = makeWorld([bot]);
      world.finderVaults = [STEAK];
      world.daily.set('ETH', dailyTo(500, 3000, -0.003));
      return world;
    };
    const world = start();
    const state = world.runner.state(bot.id);
    world.vaultFails = silent;
    for (let look = 0; look < 2; look++) await world.runner.run();
    assert.equal(state.skip?.['vault-steak'], undefined, bot.kind);
    assert.deepEqual([state.failures, inVault(world)], [0, 0], bot.kind);
    const said = { yield: state.note, portfolio: state.portfolio?.parkNote?.text, dca: state.parkNote }[bot.kind as 'yield'];
    assert.match(said ?? '', { yield: /^Keine Verbindung/, portfolio: /^Gerade nicht prüfbar, ob Steak USDC \(Morpho\) das freie Geld nimmt/, dca: /^Gerade nicht geparkt: Der Vault ist gerade nicht lesbar/ }[bot.kind as 'yield'], bot.kind);
    // an hour later it answers, and takes the money
    world.vaultFails = undefined;
    now += 3_660_000;
    if (bot.kind === 'portfolio') state.nextAt = now - 1;
    for (let look = 0; look < 2; look++) await world.runner.run();
    assert.ok(inVault(world) > 0, `${bot.kind}: ${state.note} / ${state.parkNote ?? state.portfolio?.parkNote?.text}`);
    // a no: a day's rest
    const no = start();
    no.vaultFails = new TradeError('Der Vault verwaltet einen anderen Token.');
    for (let look = 0; look < 2; look++) await no.runner.run();
    assert.ok(no.runner.state(bot.id).skip?.['vault-steak'], bot.kind);
  }
});

test('bot runner: a price nobody told is no failure, one that does not exist is', async () => {
  const yieldBot = { id: 'bot-yield-1', kind: 'yield', enabled: true, mode: 'auto', chainId: '8453', token: USDC, keep: '0', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false, maxTradeUsd: 5000, maxDayUsd: 10000, slippagePercent: 0.5, createdAt: START } as BotSettings;
  const bots: BotSettings[] = [order(), guardBot(), yieldBot, dca({ maxPriceUsd: 5000 })];
  const looks = async (bot: BotSettings, how: Partial<World>) => {
    now = START;
    const world = makeWorld([{ ...bot }]);
    world.slots = [positionSlot()];
    world.finderVaults = [STEAK];
    Object.assign(world, how);
    for (let look = 1; look <= 6 && world.runner.find(bot.id)!.enabled; look++) {
      await world.runner.run();
      now = (world.runner.state(bot.id).retryAt ?? now + 6 * 3_600_000) + 1;
    }
    return { on: world.runner.find(bot.id)!.enabled, state: world.runner.state(bot.id), world };
  };
  const timeout = Object.assign(new Error('request timeout'), { code: 'TIMEOUT' });
  const silent = new NoConnectionError('DexScreener antwortet nicht');
  for (const bot of bots) {
    // the node was silent, and the market where only it has a price
    for (const how of [{ pricesFail: timeout }, { prices: new Map(), pricesOpen: silent }]) {
      const { on, state } = await looks(bot, how);
      assert.deepEqual([on, state.failures], [true, 0], `${bot.kind}: ${state.lastError}`);
      assert.match(state.note!, /^Keine Verbindung \(seit [^)]*\): Kein Kurs für /, bot.kind);
    }
    // everybody answered: there is none
    const none = await looks(bot, { prices: new Map() });
    assert.deepEqual([none.on, none.state.failures], [false, 5], bot.kind);
  }
  // one token of a basket: the whole buy waits for its price; one without any is left out after its tries
  const basket = dca({ basket: [{ token: WETH, weight: 50 }, { token: AERO, weight: 50 }], labels: { [AERO.toLowerCase()]: 'AERO' } });
  const prices = () => new Map([[USDC.toLowerCase(), 1], [WETH.toLowerCase(), 3000]]);
  const waits = await looks(basket, { prices: prices(), pricesOpen: silent });
  assert.match(waits.state.note!, /^Keine Verbindung .*Kein Kurs für AERO/);
  assert.deepEqual([waits.world.sent.length, waits.state.failures, waits.state.run!.parts.map((part) => [part.state, part.tries])], [1, 0, [['done', undefined], ['open', undefined]]]);
  const without = await looks(basket, { prices: prices() });
  assert.deepEqual([without.world.sent.length, without.state.run], [1, undefined]);
  assert.match(JSON.stringify(without.world.log), /AERO im Korb noch nicht gekauft: Kein Kurs für AERO/);
});

test('bot runner: a buy waits while nobody tells what the gas costs, and goes on where the coin has no price', async () => {
  const world = makeWorld([dca({ tokenOut: AERO })]);
  // both prices of the buy are there, only the gas coin's is not
  world.prices = new Map([[USDC.toLowerCase(), 1], [AERO.toLowerCase(), 1.5]]);
  world.pricesOpen = new NoConnectionError('DexScreener antwortet nicht');
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.note!, /^Keine Verbindung \(seit [^)]*\): Kein Kurs für ETH: Was das Gas auf Base kostet, lässt sich gerade nicht prüfen\./);
  assert.deepEqual([state.failures, state.nextAt], [0, START], 'der Kauf behält seinen Termin');
  world.pricesOpen = undefined;
  now = state.retryAt! + 1;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
});

test('bot runner: after a look that went wrong the next one comes when the card says, and five of them switch off', async () => {
  const yieldBot = { id: 'bot-yield-1', kind: 'yield', enabled: true, mode: 'auto', chainId: '8453', token: USDC, keep: '0', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false, maxTradeUsd: 5000, maxDayUsd: 10000, slippagePercent: 0.5, createdAt: START } as BotSettings;
  const gasBot = { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 5, targetUsd: 20 } as unknown as BotSettings;
  const start = (bot: BotSettings) => {
    now = START;
    const world = makeWorld([{ ...bot }]);
    world.finderVaults = [STEAK];
    world.slots = [switchSlot()];
    world.balances.set('native', parseUnits('0.001', 18));
    return world;
  };
  const broken = new Error('execution reverted: kaputt');
  for (const bot of [yieldBot, gasBot, switchBot()]) {
    const breaks = (world: World, error: Error | undefined) => {
      if (bot.kind === 'yield') world.vault = error ? (Object.defineProperty({ assets: 0n }, 'shares', { get: () => { throw error; } }) as World['vault']) : { shares: 0n, assets: 0n };
      else if (bot.kind === 'gas') world.failWith = error;
      else world.slots = error ? [Object.defineProperty({ ...switchSlot() }, 'bot', { get: () => { throw error; } })] : [switchSlot()];
    };
    const vault = { id: 'vault-steak', address: `0x${'5'.repeat(40)}`, name: 'Steak USDC', shares: '1' };
    // silent: said, and looked at again two minutes later, not six hours
    const world = start(bot);
    const state = world.runner.state(bot.id);
    if (bot.kind === 'yield') state.vault = vault as never;
    breaks(world, Object.assign(new Error('keine Antwort'), { code: 'TIMEOUT' }));
    await world.runner.run();
    assert.match(state.note!, /^Keine Verbindung .*Nächster Versuch um 09:02\.$/, bot.kind);
    const looked = state.offlineTries;
    now = START + 2 * 60_000;
    await world.runner.run();
    assert.equal(state.offlineTries, looked! + 1, `${bot.kind}: er hat wirklich wieder nachgesehen`);
    breaks(world, undefined);
    now = state.retryAt!;
    await world.runner.run();
    assert.equal(state.offlineSince, undefined);
    assert.doesNotMatch(state.note ?? '', /^Keine Verbindung/, bot.kind);
    // refused: five looks in a row, each at the time the log names
    const off = start(bot);
    if (bot.kind === 'yield') off.runner.state(bot.id).vault = vault as never;
    breaks(off, broken);
    for (let look = 1; look <= 5; look++) {
      await off.runner.run();
      assert.equal(off.runner.state(bot.id).failures, look, bot.kind);
      now = off.runner.state(bot.id).retryAt ?? now;
    }
    assert.equal(off.runner.find(bot.id)!.enabled, false, bot.kind);
  }
});

test('bot runner: a harvest bot goes on with the other chains when Merkl fails for one; all of them without an answer is no failure', async () => {
  const harvestBot = { ...dca(), id: 'bot-harvest-1', kind: 'harvest', chains: ['42161', '8453'], minUsd: 5, target: 'stable', everyHours: 24 } as BotSettings;
  const world = makeWorld([harvestBot]);
  world.merkl.set('42161', { status: 503, body: 'Service Unavailable' });
  world.merkl.set('8453', { status: 200, body: '[]' });
  await world.runner.run();
  const state = world.runner.state('bot-harvest-1');
  assert.equal(state.failures, 0);
  assert.equal(state.offlineSince, undefined);
  assert.match(state.note!, /Arbitrum.*Merkl antwortet nicht \(HTTP 503\)/);
  assert.match(state.note!, /Base: keine Rewards/);
  // a chain that failed is asked again soon, not only at the next turn a day later
  assert.ok(state.nextAt! <= now + 5 * 60_000);
  // Merkl gives no answer for any chain: no connection, never a failure that switches it off
  const offline = makeWorld([harvestBot]);
  offline.merkl.set('42161', { status: 0, body: '' });
  offline.merkl.set('8453', { status: 429, body: '' });
  await offline.runner.run();
  const waiting = offline.runner.state('bot-harvest-1');
  assert.equal(waiting.failures, 0);
  assert.ok(waiting.offlineSince !== undefined);
  assert.match(waiting.note!, /^Keine Verbindung/);
  // a refusal of Merkl on every chain (not a missing answer) is a failure
  const refused = makeWorld([harvestBot]);
  refused.merkl.set('42161', { status: 400, body: '' });
  refused.merkl.set('8453', { status: 400, body: '' });
  await refused.runner.run();
  assert.equal(refused.runner.state('bot-harvest-1').failures, 1);
});

test('bot runner: a dropped order proposal starts over; a confirmation that no longer holds is no failure', async () => {
  const world = makeWorld([order({ mode: 'ask' })]);
  world.prices.set(WETH.toLowerCase(), 3600);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  let state = world.runner.state('bot-order-1');
  assert.match(state.pending!.title, /1 WETH → USDC verkaufen/);
  world.runner.dismiss('bot-order-1');
  state = world.runner.state('bot-order-1');
  assert.deepEqual([state.pending, state.orderLeft, state.armedAt], [undefined, undefined, undefined]);
  assert.equal(state.retryAt, now + 3_600_000);
  assert.match(state.history[0]!.text, /Vorschlag verworfen/);
  // an hour later the condition must hold at two checks again
  now += 3_600_000 + 1000;
  await world.runner.run();
  assert.equal(world.runner.state('bot-order-1').pending, undefined);
  now += 20_000;
  await world.runner.run();
  assert.ok(world.runner.state('bot-order-1').pending);
  // the price fell back before the user confirmed: nothing sent, no failure counted
  world.prices.set(WETH.toLowerCase(), 3400);
  now += 5000;
  await assert.rejects(world.runner.confirm('bot-order-1', () => undefined), /Die Bedingung gilt nicht mehr/);
  state = world.runner.state('bot-order-1');
  assert.equal(world.sent.length, 0);
  assert.equal(state.failures, 0);
});

function guardBot(patch: Partial<GuardBot> = {}): GuardBot {
  return {
    id: 'bot-guard-1',
    kind: 'guard',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 1e9,
    maxDayUsd: 1e9,
    slippagePercent: 0.5,
    createdAt: START,
    slotId: 'pos-8453-7',
    pair: 'WETH/USDC',
    trigger: 'price',
    token: WETH,
    other: USDC,
    priceUsd: 2900,
    trailPercent: 10,
    sell: true,
    ...patch,
  };
}

/** A WETH/USDC position of the engine, as status() shows it: 0.5 WETH and 1,500 USDC. */
function positionSlot(patch: Record<string, unknown> = {}) {
  return {
    id: 'pos-8453-7',
    chainId: '8453',
    label: '#7',
    busy: false,
    bot: {
      position: {
        tokenAddresses: [WETH, USDC],
        token0: 'WETH',
        token1: 'USDC',
        amount0: 0.5,
        amount1: 1500,
        fees0: 0,
        fees1: 0,
        usd0: 3000,
        usd1: 1,
        empty: false,
        inWallet: true,
        updatedAt: START,
        ...patch,
      },
    },
  };
}

test('bot runner: the protection holds a rebalance back once its limit is reached and closes the position at the next check', async () => {
  const world = makeWorld([guardBot()], { maxGasGwei: 0.005 });
  world.slots = [positionSlot()];
  await world.runner.run();
  assert.equal(world.runner.state('bot-guard-1').note, 'WETH 3.000,00 $ · löst bei 2.900,00 $ oder darunter aus');
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  // below the limit: armed, the position's automatic rebalance waits, nothing closed yet
  world.prices.set(WETH.toLowerCase(), 2800);
  now += 60_000;
  const wanted = await world.runner.run();
  assert.equal(wanted, 20);
  assert.equal(world.holds.get('pos-8453-7'), now + 3 * 60_000);
  assert.equal(world.exits.length, 0);
  // confirmed at the next check, also with gas above the chain's limit: closed into USDC, no limits counted
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.exits, [{ id: 'pos-8453-7', to: USDC, reason: 'Positions-Schutz: Kurs-Grenze, WETH 2.800,00 $' }]);
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  const state = world.runner.state('bot-guard-1');
  assert.equal(state.done, true);
  assert.match(state.history[0]!.text, /^WETH\/USDC wird aufgelöst \(Kurs-Grenze, WETH 2\.800,00 \$\), WETH wird in USDC getauscht\.$/);
  assert.equal(state.history[0]!.usd, 2900);
  assert.ok(world.messages.some((message) => message.startsWith('Positions-Schutz · Base: WETH/USDC wird aufgelöst')));
  assert.equal(world.sent.length, 0, 'der Bot tauscht nicht selbst: das Auflösen macht der Rebalancer');
  // done: nothing more
  now += 60_000;
  await world.runner.run();
  assert.equal(world.exits.length, 1);
});

test('bot runner: the protection in the test mode only says when it would close; trailing; gone positions end it', async () => {
  const world = makeWorld([guardBot({ mode: 'test', trigger: 'trailing', priceUsd: 0 }), guardBot({ id: 'bot-guard-2', slotId: 'pos-8453-9' })]);
  world.slots = [positionSlot()];
  await world.runner.run();
  world.prices.set(WETH.toLowerCase(), 3500);
  now += 60_000;
  await world.runner.run();
  // 10 % below the highest price (3.500 $): 3.150 $
  world.prices.set(WETH.toLowerCase(), 3100);
  now += 60_000;
  await world.runner.run();
  assert.equal(world.holds.get('pos-8453-7'), undefined, 'im Testmodus wartet kein Rebalance');
  now += 20_000;
  await world.runner.run();
  const state = world.runner.state('bot-guard-1');
  assert.equal(world.exits.length, 0);
  assert.equal(state.done, true);
  assert.match(state.history[0]!.text, /^Test: WETH\/USDC auflösen \(Nachlaufender Schutz, WETH 3\.100,00 \$\)$/);
  assert.match(state.note!, /Im Testmodus ausgelöst \(Nachlaufender Schutz, WETH 3\.100,00 \$\): die Position bleibt/);
  // „Bearbeiten“ starts it again (here: automatic)
  world.runner.update(guardBot({ mode: 'auto', trigger: 'trailing', priceUsd: 0 }));
  const again = world.runner.state('bot-guard-1');
  assert.equal(again.done, undefined);
  assert.equal(again.peakUsd, undefined);
  // the second protection watches a position that is not in the app (any more): rebalanced on another device it may come
  // back as a new one, so it waits a while, then it ends and tells the user
  const gone = world.runner.state('bot-guard-2');
  assert.equal(gone.done, undefined);
  assert.match(gone.note!, /^Die Position ist nicht mehr in der App\. Der Schutz wartet bis \d\d:\d\d, ob sie als neue wiederkommt/);
  const told = () => world.messages.filter((message) => /nicht mehr in der App/.test(message)).length;
  assert.equal(told(), 0);
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(gone.done, true);
  assert.equal(gone.note, 'Die Position ist nicht mehr in der App. Der Schutz ist beendet.');
  assert.equal(told(), 1);
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(told(), 1, 'einmal');
});

test('bot runner: a position rebalanced on another device: its protection and its switcher go on with the new one', async () => {
  const world = makeWorld([guardBot(), switchBot({ slotId: 'pos-8453-7' }), guardBot({ id: 'bot-guard-2', slotId: 'pos-8453-8' })]);
  world.slots = [positionSlot(), { ...positionSlot(), id: 'pos-8453-8' }];
  await world.runner.run();
  // closed there; the new one is not in the app yet
  world.slots = [{ ...positionSlot(), id: 'pos-8453-8' }];
  now += 60 * 60_000;
  await world.runner.run();
  const [guard, mover] = [world.runner.state('bot-guard-1'), world.runner.state('bot-switch-1')];
  assert.match(guard.note!, /Der Schutz wartet bis/);
  assert.match(mover.note!, /Der Pool-Wechsler wartet bis/);
  world.slots = [{ ...positionSlot(), id: 'pos-8453-9' }, { ...positionSlot(), id: 'pos-8453-8' }];
  world.runner.follow('pos-8453-7', 'pos-8453-9', 'WETH/USDC #9');
  assert.deepEqual(world.runner.list().map((bot) => (bot as { slotId?: string }).slotId), ['pos-8453-9', 'pos-8453-9', 'pos-8453-8']);
  assert.match(guard.note!, /^Die Position geht als WETH\/USDC #9 weiter .*, der Schutz mit ihr\.$/);
  // it protects the new one
  world.prices.set(WETH.toLowerCase(), 2800);
  now += 60_000;
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.exits.map((exit) => exit.id).sort(), ['pos-8453-8', 'pos-8453-9']);
  assert.deepEqual([guard.done, guard.lostAt], [true, undefined], 'ausgelöst, nicht verloren');
  // the new one only came after it had given up (the phone was off for a day): it starts again
  const late = makeWorld([guardBot()]);
  await late.runner.run();
  now += 11 * 60_000;
  await late.runner.run();
  assert.equal(late.runner.state('bot-guard-1').done, true);
  late.slots = [{ ...positionSlot(), id: 'pos-8453-9' }];
  late.runner.follow('pos-8453-7', 'pos-8453-9', 'WETH/USDC #9');
  now += 60_000;
  await late.runner.run();
  assert.equal(late.runner.state('bot-guard-1').done, undefined);
  assert.match(late.runner.state('bot-guard-1').note!, /löst bei 2\.900,00 \$ oder darunter aus/);
  // one that had fired stays done
  const fired = world.runner.state('bot-guard-1');
  world.runner.follow('pos-8453-9', 'pos-8453-10', 'WETH/USDC #10');
  assert.equal(fired.done, true);
});

test('bot runner: closed by the app or taken out by hand, nothing is waited for', async () => {
  for (const reason of ['Position #7 ist aufgelöst (von dir).', 'von Hand aus der App entfernt']) {
    const world = makeWorld([guardBot(), switchBot({ slotId: 'pos-8453-7' })]);
    world.ended = [{ id: 'pos-8453-7', reason }] as never;
    await world.runner.run();
    assert.deepEqual([world.runner.state('bot-guard-1').done, world.runner.state('bot-switch-1').done], [true, true], reason);
    assert.equal(world.messages.length, 0, 'der Nutzer weiß es');
  }
  // still in the app, but empty
  const world = makeWorld([guardBot()]);
  world.slots = [positionSlot({ empty: true })];
  await world.runner.run();
  assert.match(world.runner.state('bot-guard-1').note!, /^Die Position ist leer\. Der Schutz wartet bis/);
});

test('bot runner: the app knows on which chains a transaction of a bot is out', () => {
  const world = makeWorld([guardBot(), switchBot({ slotId: 'pos-8453-7' })]);
  assert.equal(world.runner.sendingOn('8453'), false);
  world.runner.state('bot-switch-1').inFlight = { chainId: '8453' } as never;
  assert.deepEqual([world.runner.sendingOn('8453'), world.runner.sendingOn('42161')], [true, false]);
});

test('bot runner: a proposal of the protection keeps the rebalance waiting; a dropped one lets it go on', async () => {
  const world = makeWorld([guardBot({ mode: 'ask' })]);
  world.slots = [positionSlot()];
  world.prices.set(WETH.toLowerCase(), 2800);
  await world.runner.run();
  now += 20_000;
  await world.runner.run();
  const state = world.runner.state('bot-guard-1');
  assert.match(state.pending!.title, /^WETH\/USDC auflösen \(Kurs-Grenze, WETH 2\.800,00 \$\)$/);
  assert.ok(state.pending!.lines.some((line) => line.includes('tauscht WETH in USDC')));
  assert.equal(world.holds.get('pos-8453-7'), state.pending!.expiresAt);
  world.runner.dismiss('bot-guard-1');
  assert.equal(world.holds.get('pos-8453-7'), undefined);
  assert.equal(world.runner.state('bot-guard-1').retryAt, now + 3_600_000);
  assert.equal(world.exits.length, 0);
});

test('bot runner: the loss stop closes a position by its own result; not while a rebalance runs or the value is old', async () => {
  const total = (percent: number, extra: Record<string, unknown> = {}) => ({ unit: 'USD', value: 3000 * (1 + percent / 100), since: START - 86_400_000, pnl: [{ key: 'gesamt', label: 'Gesamt', amount: 30 * percent, percent, base: 3000, partial: false }], ...extra });
  const slotWith = (result: unknown, bot: Record<string, unknown> = {}) => {
    const slot = positionSlot() as Record<string, any>;
    return { ...slot, result, bot: { ...slot.bot, ...bot } };
  };
  const world = makeWorld([guardBot({ trigger: 'loss', priceUsd: 0, lossPercent: 5, lossFrom: 'start' })]);
  const state = () => world.runner.state('bot-guard-1');
  world.slots = [slotWith(total(-3))];
  await world.runner.run();
  assert.equal(state().note, 'Verlust 3 % (−90,00 $) seit Beginn · löst bei 5 % Verlust aus');
  // a token that falls alone closes nothing: only the result counts
  world.prices.set(WETH.toLowerCase(), 100);
  now += 120_000;
  await world.runner.run();
  assert.equal(world.exits.length, 0);
  // the tokens are on their way: the value would be wrong
  world.slots = [slotWith(total(-60), { rebalance: { kind: 'rebalance' } })];
  now += 120_000;
  await world.runner.run();
  assert.match(state().note!, /Ein Vorgang läuft/);
  world.slots = [slotWith(total(-60, { asOf: START }))];
  now += 120_000;
  await world.runner.run();
  now += 120_000;
  await world.runner.run();
  assert.equal(world.exits.length, 0, 'mit einem alten Wert nie');
  world.slots = [slotWith(total(-60, { unit: 'WETH' }))];
  now += 120_000;
  await world.runner.run();
  assert.match(state().note!, /fehlt ein Dollarkurs/);
  assert.equal(world.runner.blocksRebalance('pos-8453-7'), false);
  // the limit: armed, the rebalance waits, closed at a look with another price
  world.slots = [slotWith(total(-5.4))];
  assert.equal(world.runner.blocksRebalance('pos-8453-7'), true, 'schon vor dem ersten Blick des Schutzes');
  assert.equal(world.runner.blocksRebalance('pos-8453-8'), false);
  now += 120_000;
  await world.runner.run();
  assert.equal(world.holds.get('pos-8453-7'), now + 3 * 60_000, 'kein Rebalance mehr');
  now += 20_000;
  await world.runner.run();
  assert.equal(world.exits.length, 0);
  now += 40_000;
  await world.runner.run();
  assert.deepEqual(world.exits, [{ id: 'pos-8453-7', to: USDC, reason: 'Positions-Schutz: Verlust-Stop, 5,4 % Verlust' }]);
  assert.equal(world.runner.blocksRebalance('pos-8453-7'), false, 'erledigt');
  // the gain is taken the same way, and what is written says so; until the second look no rebalance
  const winner = makeWorld([guardBot({ trigger: 'loss', priceUsd: 0, gainPercent: 20, lossFrom: 'start' })]);
  winner.slots = [slotWith(total(-60))];
  await winner.runner.run();
  assert.equal(winner.runner.blocksRebalance('pos-8453-7'), false, 'ohne Verlust-Grenze löst kein Verlust aus');
  winner.slots = [slotWith(total(20.4))];
  assert.equal(winner.runner.blocksRebalance('pos-8453-7'), true);
  now += 120_000;
  await winner.runner.run();
  assert.equal(winner.exits.length, 0);
  now += 60_000;
  await winner.runner.run();
  assert.deepEqual(winner.exits, [{ id: 'pos-8453-7', to: USDC, reason: 'Positions-Schutz: Gewinnmitnahme, 20,4 % Gewinn' }]);
  // the kinds that go by the price; only looked at (test mode) or dismissed, the position is managed as before
  const byPrice = makeWorld([guardBot({ mode: 'ask' })]);
  byPrice.slots = [positionSlot({ usd0: 2890 })];
  assert.equal(byPrice.runner.blocksRebalance('pos-8453-7'), true);
  byPrice.slots = [positionSlot({ usd0: 2910 })];
  assert.equal(byPrice.runner.blocksRebalance('pos-8453-7'), false);
  const watching = makeWorld([guardBot({ mode: 'test' })]);
  watching.slots = [positionSlot({ usd0: 2000 })];
  assert.equal(watching.runner.blocksRebalance('pos-8453-7'), false);
  assert.equal(state().done, true);
  assert.match(state().history[0]!.text, /WETH\/USDC wird aufgelöst \(Verlust-Stop, 5,4 % Verlust\), WETH wird in USDC getauscht/);

  // the stablecoin itself falls: the position loses by that alone, and nothing may be swapped into it
  const weak = makeWorld([guardBot({ trigger: 'loss', priceUsd: 0, lossPercent: 5, lossFrom: 'start' })]);
  weak.prices.set(USDC.toLowerCase(), 0.9);
  weak.slots = [slotWith(total(-6))];
  await weak.runner.run();
  now += 80_000;
  await weak.runner.run();
  assert.equal(weak.exits[0]!.to, undefined);
  assert.match(weak.runner.state('bot-guard-1').history[0]!.text, /USDC kostet selbst nur 0,90 \$: Beide Token bleiben im Wallet/);

  // the other token only calls itself USDC: the position is closed, the real coin is not sold for it
  const FAKE = '0x5555555555555555555555555555555555555555';
  const fake = makeWorld([guardBot({ trigger: 'loss', priceUsd: 0, lossPercent: 5, lossFrom: 'start', other: FAKE })]);
  fake.slots = [{ ...positionSlot({ tokenAddresses: [WETH, FAKE] }), result: total(-6) }];
  await fake.runner.run();
  now += 80_000;
  await fake.runner.run();
  assert.equal(fake.exits.length, 1);
  assert.equal(fake.exits[0]!.to, undefined);
  assert.match(fake.runner.state('bot-guard-1').history[0]!.text, /USDC steht in keiner Token-Liste der App und kann eine Fälschung sein: Beide Token bleiben im Wallet/);

  // a pair without a dollar token: everything into the chain's stablecoin; the limit changed on the way keeps its start
  const other = makeWorld([guardBot({ trigger: 'loss', priceUsd: 0, lossPercent: 20, lossFrom: 'now', sell: false, zap: USDC })]);
  other.slots = [slotWith(total(-10))];
  await other.runner.run();
  now += 60_000;
  other.slots = [slotWith(total(-16))];
  await other.runner.run();
  assert.match(other.runner.state('bot-guard-1').note!, /^Verlust 6,67 % \(−180 \$\) seit/);
  other.runner.update(guardBot({ trigger: 'loss', priceUsd: 0, lossPercent: 5, lossFrom: 'now', sell: false, zap: USDC }));
  await other.runner.run();
  now += 80_000;
  await other.runner.run();
  assert.deepEqual(other.exits, [{ id: 'pos-8453-7', to: undefined, reason: 'Positions-Schutz: Verlust-Stop, 6,7 % Verlust', zap: USDC }]);
});

test('bot runner: the loss stop on Solana reads the result of its own bot and closes into the dollar token', async () => {
  const MINT = 'So11111111111111111111111111111111111111112';
  const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
  const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const world = makeWorld([guardBot({ chainId: '792703809', slotId: 'sol-orca-1', pair: 'SOL/JUP', token: JUP, other: MINT, trigger: 'loss', priceUsd: 0, lossPercent: 10, lossFrom: 'start', sell: false, zap: SOLANA_USDC })]);
  const exits: unknown[] = [];
  let percent = -4;
  let list: { id: string }[] = [{ id: 'sol-orca-1' }];
  (world.runner as unknown as { hooks: { solana: unknown } }).hooks.solana = {
    get list() {
      return list;
    },
    // no price for JUP: the loss stop does not need it
    guardLook: async () => ({ view: { position: {}, tokenA: { mint: MINT, symbol: 'SOL' }, tokenB: { mint: JUP, symbol: 'JUP' }, valueUsd: 900 }, priceUsd: undefined }),
    result: () => ({ unit: 'USD', value: 900, since: START, pnl: [{ key: 'gesamt', label: 'Gesamt', amount: percent * 10, percent, base: 1000, partial: false }] }),
    exitPending: () => false,
    holdRebalance: () => undefined,
    requestExit: async (id: string, to: string | undefined, reason: string) => {
      exits.push({ id, to, reason });
      list = [];
    },
  };
  await world.runner.run();
  assert.equal(world.runner.state('bot-guard-1').note, 'Verlust 4 % (−40,00 $) seit Beginn · löst bei 10 % Verlust aus');
  percent = -12;
  now += 60_000;
  await world.runner.run();
  now += 80_000;
  await world.runner.run();
  assert.deepEqual(exits, [{ id: 'sol-orca-1', to: SOLANA_USDC, reason: 'Positions-Schutz: Verlust-Stop, 12 % Verlust' }]);
});

test('bot runner: on Solana the protection sells into no token Jupiter has not checked, whatever its name', async () => {
  const [MINT, FAKE] = ['So11111111111111111111111111111111111111112', 'FakeUSDC1111111111111111111111111111111111'];
  for (const [unchecked, to] of [[[0], undefined], [[], FAKE]] as const) {
    const world = makeWorld([guardBot({ chainId: '792703809', slotId: 'sol-orca-1', pair: 'SOL/USDC', token: MINT, other: FAKE, priceUsd: 150 })]);
    const exits: unknown[] = [];
    let list = [{ id: 'sol-orca-1' }];
    (world.runner as unknown as { hooks: { solana: unknown } }).hooks.solana = {
      get list() {
        return list;
      },
      guardLook: async () => ({ view: { position: {}, tokenA: { mint: MINT, symbol: 'SOL' }, tokenB: { mint: FAKE, symbol: 'USDC' }, valueUsd: 900 }, priceUsd: 149 }),
      askUnchecked: async (mints: string[]) => (assert.deepEqual(mints, [FAKE]), { unchecked, silent: [] }),
      exitPending: () => false,
      holdRebalance: () => undefined,
      requestExit: async (_id: string, into: string | undefined) => {
        exits.push(into);
        list = [];
      },
    };
    await world.runner.run();
    now += 80_000;
    await world.runner.run();
    assert.deepEqual(exits, [to]);
    if (!to) assert.match(world.runner.state('bot-guard-1').history[0]!.text, /USDC ist bei Jupiter nicht geprüft und kann eine Fälschung sein/);
  }
});

test('bot runner: the protection of a Solana position closes it over the Solana bot; no answer of the node is no failure', async () => {
  const MINT = 'So11111111111111111111111111111111111111112';
  const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const world = makeWorld([guardBot({ chainId: '792703809', slotId: 'sol-orca-1', pair: 'SOL/USDC', token: MINT, other: SOLANA_USDC, priceUsd: 150 })]);
  const view = { position: {}, tokenA: { mint: MINT, symbol: 'SOL' }, tokenB: { mint: SOLANA_USDC, symbol: 'USDC' }, valueUsd: 990, earnedUsd: 10 };
  const solana = {
    list: [{ id: 'sol-orca-1' }] as { id: string }[],
    endedList: [] as { id: string; reason: string }[],
    price: 200 as number | undefined,
    broken: '' as string,
    exits: [] as unknown[],
    holds: new Map<string, number | undefined>(),
  };
  (world.runner as unknown as { hooks: { solana: unknown } }).hooks.solana = {
    get list() {
      return solana.list;
    },
    get endedList() {
      return solana.endedList;
    },
    guardLook: async (_id: string, mint: string) => {
      assert.equal(mint, MINT);
      if (solana.broken) throw new Error(solana.broken);
      return { view, priceUsd: solana.price };
    },
    exitPending: () => false,
    holdRebalance: (id: string, until: number | undefined) => void solana.holds.set(id, until),
    requestExit: async (id: string, to: string | undefined, reason: string) => {
      solana.exits.push({ id, to, reason });
      solana.list = [];
      solana.endedList = [{ id, reason: 'Position aufgelöst.' }];
    },
  };
  await world.runner.run();
  const state = world.runner.state('bot-guard-1');
  assert.equal(state.note, 'SOL 200,00 $ · löst bei 150,00 $ oder darunter aus');
  // the node does not answer: tried again soon, never counted as a failure (five would switch the protection off)
  solana.broken = 'HTTP 429';
  now += 60_000;
  await world.runner.run();
  assert.equal(state.failures ?? 0, 0);
  assert.match(state.note!, /^Keine Verbindung/);
  solana.broken = '';
  solana.price = 149;
  now += 3 * 60_000;
  await world.runner.run();
  assert.equal(solana.exits.length, 0, 'erst beim zweiten Blick');
  assert.equal(solana.holds.get('sol-orca-1'), now + 3 * 60_000);
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(solana.exits, [{ id: 'sol-orca-1', to: SOLANA_USDC, reason: 'Positions-Schutz: Kurs-Grenze, SOL 149,00 $' }]);
  assert.equal(solana.holds.get('sol-orca-1'), undefined);
  assert.equal(state.done, true);
  assert.equal(state.history[0]!.usd, 1000);
  assert.ok(world.messages.some((message) => message.startsWith('Positions-Schutz · Solana: SOL/USDC wird aufgelöst')), world.messages.join('\n'));
  // started again without its position: done at once
  world.runner.update(guardBot({ chainId: '792703809', slotId: 'sol-orca-1', pair: 'SOL/USDC', token: MINT, other: SOLANA_USDC, priceUsd: 140 }));
  now += 60_000;
  await world.runner.run();
  assert.match(world.runner.state('bot-guard-1').note!, /nicht mehr in der App/);
  assert.throws(() => checkBot(guardBot({ token: 'kein-mint' })), /Token wählen/);
});

// ---------------------------------------------------------------- the learning trader

const H4 = 14_400_000;
const DAY = 86_400_000;
/** Open time of the newest closed 4-hour candle at START. */
const LAST_T = Math.floor(START / H4) * H4 - H4;

function switchBot(patch: Partial<SwitchBot> = {}): SwitchBot {
  return {
    id: 'bot-switch-1',
    kind: 'switch',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 1e9,
    maxDayUsd: 1e9,
    slippagePercent: 0.5,
    createdAt: START,
    slotId: 'pos-uniswap-v3-8453-7',
    pair: 'WETH/USDC',
    minAdvantage: 5,
    ...patch,
  };
}

/** A WETH/USDC position in Uniswap V3 0,3 % (0,5 WETH + 1.500 USDC = 3.000 $), its next range ±3,5 %. */
function switchSlot(patch: Record<string, unknown> = {}) {
  const slot = positionSlot({ feeTier: 3000, tickSpacing: 60, staked: false, next: { below: 3.5, above: 3.5 }, ...patch });
  return {
    ...slot,
    id: 'pos-uniswap-v3-8453-7',
    settings: { id: 'pos-uniswap-v3-8453-7', dex: 'uniswap-v3', chainId: '8453', positionId: '7', mode: 'automatisch', range: { art: 'start' }, stake: 'nein', compoundHours: 24, waitSeconds: 30, slippagePercent: 0.5, addedAt: START },
  };
}

/** The finder knows the position's pool (Ø 30 days 20 %) and one of 0,05 % that paid 32 %. */
function switchPools(better = 32): unknown[] {
  const entry = (overrides: Partial<YieldPool>): YieldPool => ({
    pool: 'id',
    chain: 'Base',
    project: 'uniswap-v3',
    symbol: 'WETH-USDC',
    tvlUsd: 2_000_000,
    apy: 20,
    apyBase: 20,
    exposure: 'multi',
    count: 100,
    underlyingTokens: [WETH, USDC],
    ...overrides,
  });
  return finderPools([entry({ pool: 'uni30', poolMeta: '0.3%', apy: 19, apyMean30d: 20 }), entry({ pool: 'uni05', poolMeta: '0.05%', apy: better, apyMean30d: better })]);
}

test('bot runner: the pool switcher moves a position into a pool that stayed clearly better for a day', async () => {
  const world = makeWorld([switchBot(), guardBot({ slotId: 'pos-uniswap-v3-8453-7', priceUsd: 1000 })]);
  world.slots = [switchSlot()];
  world.finderPools = switchPools();
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  assert.match(state.note ?? '', /^Uniswap V3 0,05 % bringt Ø 30 Tage 32 % statt 20 % in Uniswap V3 0,3 %\. Besser seit /);
  assert.equal(world.exits.length, 0, 'erst nach 24 Stunden');
  // a day later, still better: a month brings 30 $ more, the move costs about 1,55 $ → closed, both tokens kept
  now += 24 * 3_600_000;
  await world.runner.run();
  assert.deepEqual(world.exits, [{ id: 'pos-uniswap-v3-8453-7', to: undefined, reason: 'Pool-Wechsler: Umzug nach Uniswap V3 0,05 %' }]);
  assert.equal(state.move?.phase, 'exit');
  assert.equal(state.move?.rangePercent, 3.5);
  assert.match(state.history[0]!.text, /^WETH\/USDC zieht um \(Uniswap V3 0,3 % → Uniswap V3 0,05 %\)/);
  // while the exit runs: the switcher waits, the protection does not end (it follows the position)
  now += 20_000;
  await world.runner.run();
  assert.match(state.note ?? '', /die Position wird aufgelöst/);
  assert.equal(world.runner.state('bot-guard-1').done, undefined);
  assert.match(world.runner.state('bot-guard-1').note ?? '', /zieht gerade in einen anderen Pool um/);
  // the exit is done: the position left the app with 0,5 WETH and 1.500 USDC; other money of the wallet stays out
  world.exits = [];
  world.slots = [];
  world.ended = [{ id: 'pos-uniswap-v3-8453-7', endedAt: now, paid: [{ address: WETH, symbol: 'WETH', decimals: 18, amount: String(5n * 10n ** 17n) }, { address: USDC, symbol: 'USDC', decimals: 6, amount: String(1500n * 10n ** 6n) }] }];
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.planned, [{ amount0: '0.5', amount1: '1500.0', rangePercent: 3.5, stake: false }]);
  assert.equal(world.created, 1);
  assert.deepEqual(world.added, [{ chainId: '8453', id: '99', dex: 'uniswap-v3' }]);
  // the old settings, with the width of the old position (not the new start's)
  assert.deepEqual(world.updated, [{ id: 'pos-uniswap-v3-8453-99', patch: { mode: 'automatisch', range: { art: 'manuell', unten: 3.5, oben: 3.5 }, stake: 'nein', compoundHours: 24, waitSeconds: 30, slippagePercent: 0.5 } }]);
  assert.equal(state.move, undefined);
  assert.equal(state.history[0]!.text, 'WETH/USDC ist umgezogen: neue Position #99 in Uniswap V3 0,05 %; Rest im Wallet 12 USDC.');
  // its profit or loss goes on with the old position's record
  assert.deepEqual(world.followed, [['pos-uniswap-v3-8453-99', 'pos-uniswap-v3-8453-7']]);
  assert.equal(world.history[0]!.kind, 'position');
  // the switcher and the protection follow the new position
  assert.equal((world.runner.find('bot-switch-1') as SwitchBot).slotId, 'pos-uniswap-v3-8453-99');
  assert.equal((world.runner.find('bot-guard-1') as GuardBot).slotId, 'pos-uniswap-v3-8453-99');
  assert.ok(world.messages.some((message) => message.startsWith('Pool-Wechsler · Base: WETH/USDC ist umgezogen')));
});

test('bot runner: the pool switcher stays where it is when the better pool was emptied or its price is off the market', async () => {
  const world = makeWorld([switchBot()]);
  world.slots = [switchSlot()];
  world.finderPools = switchPools();
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  now += 24 * 3_600_000;
  world.targetPool = { heldUsd: 40_000 };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Im Pool liegen nur noch 40\.000 \$ statt 2\.000\.000 \$\.$/);
  // its source counted far too little: with the money that is there the same fees are a small APR
  now += 31 * 60_000;
  world.targetPool = { heldUsd: 20_000_000 };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Nachgeprüft bringt er nur etwa \d+(,\d+)?\s%\.$/);
  // or nothing is traded there any more: without the fees only the rest of its APR is left
  now += 31 * 60_000;
  world.targetPool = undefined;
  world.live = { volumeUsd1d: 10, recent: 0.5, tvlUsd: 2_000_000 };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Nachgeprüft bringt er nur etwa 12\s%\.$/);
  world.live = undefined;
  now += 31 * 60_000;
  world.targetPool = { usd0: 2_500 };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Der Preis im Pool liegt etwa 20 % über dem Marktpreis\.$/);
  assert.equal(world.exits.length, 0);
  assert.equal(state.failures ?? 0, 0);
  // without a price of the market, or while nobody can read the pool, no money goes there either
  now += 31 * 60_000;
  world.targetPool = { usd0: undefined };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Den Marktkurs von WETH\/USDC kennt die App gerade nicht: Ob der Preis im Pool stimmt, kann sie nicht prüfen\.$/);
  // … nor where only that pool itself says what a token costs, or where all the others say something else
  now += 31 * 60_000;
  world.targetPool = { elsewhere: [undefined, 1] };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Den Marktkurs von WETH\/USDC kennt die App gerade nicht: /);
  now += 31 * 60_000;
  world.targetPool = { elsewhere: [4_000, 1] };
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Der Preis im Pool liegt etwa 25 % unter dem Marktpreis\.$/);
  now += 31 * 60_000;
  world.targetPool = new Error('HTTP 429');
  await world.runner.run();
  assert.match(state.note ?? '', /Dorthin zieht er nicht um: Der Pool antwortet gerade nicht\.$/);
  assert.deepEqual([world.exits.length, state.failures ?? 0], [0, 0]);
  // read again and at the market: the move goes on
  now += 31 * 60_000;
  world.targetPool = undefined;
  await world.runner.run();
  assert.equal(world.exits.length, 1);
});

test('bot runner: the new position of a move waits while its pool stands beside the market', async () => {
  const world = makeWorld([switchBot()]);
  world.slots = [switchSlot()];
  world.finderPools = switchPools();
  await world.runner.run();
  now += 24 * 3_600_000;
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  assert.equal(state.move?.phase, 'exit');
  world.exits = [];
  world.slots = [];
  world.ended = [{ id: 'pos-uniswap-v3-8453-7', endedAt: now, paid: [{ address: WETH, symbol: 'WETH', decimals: 18, amount: String(5n * 10n ** 17n) }, { address: USDC, symbol: 'USDC', decimals: 6, amount: String(1500n * 10n ** 6n) }], reason: 'Umzug' } as never];
  world.balances.set(WETH.toLowerCase(), 5n * 10n ** 17n);
  world.balances.set(USDC.toLowerCase(), parseUnits('1500', 6));
  // the price moved while the old position was closed
  world.priceDoubt = 'Der Preis im Pool liegt etwa 20 % über dem Marktpreis';
  now += 20_000;
  await world.runner.run();
  assert.equal(world.created, 0);
  assert.match(state.note ?? '', /^Umzug .*: Die neue Position wartet, ihre Token liegen im Wallet\. Der Preis im Pool liegt etwa 20 % über dem Marktpreis\.$/);
  assert.deepEqual([state.move?.phase, state.failures ?? 0, state.inFlight], ['create', 0, undefined], 'kein Fehler, der Umzug bleibt offen');
  const told = () => world.messages.filter((message) => message.includes('Die neue Position wartet')).length;
  assert.equal(told(), 1);
  // looked at again after two minutes, not every few seconds, and told once
  world.planned.length = 0;
  now += 60_000;
  await world.runner.run();
  assert.equal(world.planned.length, 0);
  now += 61_000;
  await world.runner.run();
  assert.deepEqual([world.planned.length, world.created, told()], [1, 0, 1]);
  // back at the market
  world.priceDoubt = undefined;
  now += 121_000;
  await world.runner.run();
  assert.equal(world.created, 1);
  assert.equal(state.move, undefined);
});

test('bot runner: the pool switcher moves a Solana position over its own bot, with the same rules and the rents counted', async () => {
  const SOL = 'So11111111111111111111111111111111111111112';
  const DOLLAR = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const slotId = 'sol-raydium-1';
  const world = makeWorld([switchBot({ chainId: '792703809', slotId, pair: 'SOL/USDC' })]);
  const entry = (overrides: Partial<YieldPool>): YieldPool => ({
    pool: 'id',
    chain: 'Solana',
    project: 'raydium-amm',
    symbol: 'SOL-USDC',
    tvlUsd: 3_000_000,
    apy: 40,
    apyBase: 40,
    exposure: 'multi',
    count: 100,
    underlyingTokens: [SOL, DOLLAR],
    ...overrides,
  });
  // Raydium's liquidity gets 84 % of what DefiLlama counts: 40 % in the finder
  const pools = (better: number) => finderPools([entry({ pool: 'ray', poolMeta: 'Concentrated - 0.04%', apy: 40 / 0.84, apyBase: 40 / 0.84, apyMean30d: 40 / 0.84 }), entry({ pool: 'met', project: 'meteora-dlmm', poolMeta: '0.1% - binStep 10', apy: better, apyMean30d: better })]);
  const slot = { id: slotId, dex: 'raydium', pool: 'old', rangePercent: 3.5, job: undefined as unknown };
  const solana = {
    list: [slot],
    under: undefined as { name: string } | undefined,
    lamports: 30_000_000n,
    refused: '',
    refusedCause: undefined as Error | undefined,
    broken: '',
    doubt: undefined as { text: string } | undefined,
    asked: [] as unknown[],
    moves: [] as unknown[],
  };
  const view = { position: { liquidity: 5n }, pool: { mintA: SOL, mintB: DOLLAR }, feeRate: 400, valueUsd: 2_990, earnedUsd: 10 };
  Object.assign((world.runner as unknown as { hooks: Record<string, unknown> }).hooks, {
    solanaWallet: { usd: async () => 150, reachable: async () => true, ready: true, busy: false },
    solana: {
      get list() {
        return solana.list;
      },
      endedList: [],
      exitPending: () => false,
      holdRebalance: () => undefined,
      moving: () => solana.under,
      look: async () => {
        if (solana.broken) throw new Error(solana.broken);
        return view;
      },
      findPool: async (...args: unknown[]) => {
        solana.asked.push(args);
        return 'new';
      },
      lookAtMove: async (id: string, target: { dex: string; pool: string }) => {
        assert.deepEqual([id, target], [slotId, { dex: 'meteora', pool: 'new' }]);
        if (solana.refused) throw new SolanaPositionError(solana.refused, { cause: solana.refusedCause });
        return { move: { ...target, mintA: SOL, name: 'Meteora 0,1 %' }, back: { dex: 'raydium', pool: 'old', mintA: SOL, name: 'Raydium 0,04 %' }, lamports: solana.lamports, feePips: 1000 };
      },
      priceDoubt: async (...args: unknown[]) => {
        assert.deepEqual(args, ['meteora', 'new', 1000]);
        return solana.doubt;
      },
      requestMove: async (id: string, look: { move: { dex: string; pool: string } }, reason: string) => {
        solana.moves.push([id, look.move.pool, reason]);
        Object.assign(slot, { dex: look.move.dex, pool: look.move.pool });
      },
    },
  });
  // not clearly better: the note names the own pool
  world.finderPools = pools(43);
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  assert.match(state.note!, /^Kein klar besserer Pool für SOL\/USDC: .*0,04 % bringt Ø 30 Tage 40/);
  // one that pays more, but whose bins end long before the range: named, not taken
  const range = slot.rangePercent;
  slot.rangePercent = 20;
  world.finderPools = pools(90);
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /^Kein klar besserer Pool für SOL\/USDC: .*Bin-Schritt 10 brächte 90.*, ist aber zu eng für die Range ±20 %\.$/);
  assert.equal(state.betterSince, undefined);
  slot.rangePercent = range;
  // clearly better: it must stay so for a day
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /Bin-Schritt 10 bringt Ø 30 Tage 90.* statt 40.*bleibt es 24 Stunden so/);
  assert.equal(solana.asked.length, 0, 'der Pool wird erst gesucht, wenn es so bleibt');
  // the node does not answer: no failure
  solana.broken = 'HTTP 429';
  now += 24 * 3_600_000;
  await world.runner.run();
  assert.equal(state.failures ?? 0, 0);
  assert.match(state.note!, /^Keine Verbindung/);
  solana.broken = '';
  // the pool does not take the position: said, nothing closed
  solana.refused = 'Meteora schafft in diesem Pool höchstens ±3,3 %, die Position hat ±10 %.';
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /Umziehen geht dort nicht: Meteora schafft/);
  // the same class of error, but only because nobody answered: not told as a no of the pool
  solana.refused = 'Orca antwortet gerade nicht.';
  solana.refusedCause = new NoConnectionError('HTTP 503');
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /^Keine Verbindung \(seit [^)]*\): Orca antwortet gerade nicht\./);
  assert.equal(state.failures ?? 0, 0);
  solana.refused = '';
  // the price of the new pool is off the market, or only that pool names one: no money goes there by itself
  solana.doubt = { text: 'Der Preis im Pool liegt etwa 20 % über dem Marktpreis' };
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /\. Dorthin zieht er nicht um: Der Preis im Pool liegt etwa 20 % über dem Marktpreis\.$/);
  assert.deepEqual([solana.moves.length, state.failures ?? 0], [0, 0]);
  solana.doubt = undefined;
  // the rents of new arrays count: a month brings 125 $, it must cover the costs three times
  solana.lamports = 400_000_000n;
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /125 \$ mehr, der Umzug kostet etwa 62,25 \$ \(Gebühren, Miete und Tausch\): lohnt sich erst ab dem Dreifachen/);
  assert.equal(solana.moves.length, 0);
  solana.lamports = 30_000_000n;
  now += 31 * 60_000;
  await world.runner.run();
  assert.deepEqual(solana.asked.at(-1), ['meteora', SOL, DOLLAR, { feeRate: 1000, tvlUsd: 3_000_000, binStep: 10 }]);
  assert.deepEqual(solana.moves, [[slotId, 'new', 'Pool-Wechsler']]);
  assert.equal(state.history[0]!.usd, 3000);
  assert.match(state.history[0]!.text, /^SOL\/USDC ist umgezogen: Raydium 0,04 % → Meteora 0,1 %\.$/);
  assert.equal(state.betterSince, undefined, 'der neue Pool beginnt seinen eigenen Vergleich');
  assert.equal(state.done ?? false, false);
  // while a move is under way (the app died in it) nothing else is asked
  solana.under = { name: 'Meteora 0,1 %' };
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /^Umzug nach Meteora 0,1 % läuft/);
  solana.under = undefined;
  // gone: it may come back as a new one (rebalanced on another device), then the switcher ends
  solana.list = [];
  now += 2 * 60_000;
  await world.runner.run();
  assert.match(state.note!, /^Die Position ist nicht mehr in der App\. Der Pool-Wechsler wartet bis/);
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(state.done, true);
});

test('bot runner: the pool switcher only moves when it pays, waits for the minimum stake time and tests without sending', async () => {
  // 3 points more are below the advantage: nothing to do
  const world = makeWorld([switchBot({ mode: 'test' })]);
  world.slots = [switchSlot()];
  world.finderPools = switchPools(23);
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  assert.equal(state.note, 'Kein klar besserer Pool für WETH/USDC: Uniswap V3 0,3 % bringt Ø 30 Tage 20 %.');
  // better, but 5 $ bring 5 cents a month: the gas of the move alone costs about as much
  world.finderPools = switchPools();
  world.slots = [switchSlot({ amount0: 0.001, amount1: 2 })];
  now += 31 * 60_000;
  await world.runner.run();
  now += 24 * 3_600_000;
  await world.runner.run();
  assert.match(state.note ?? '', /Ein Monat brächte dort etwa 0,05 \$ mehr, der Umzug kostet etwa 0,05 \$ \(Gas und Tausch\): lohnt sich erst ab dem Dreifachen\.$/);
  // a big position inside the minimum stake time: it waits (closing would forfeit the rewards)
  world.slots = [switchSlot({ rewardsLocked: 12, penaltyEndAt: now + 40 * 60_000, rewardSymbol: 'AERO' })];
  now += 31 * 60_000;
  await world.runner.run();
  assert.match(state.note ?? '', /Wartet auf das Ende der Mindest-Stakezeit .* sonst verfielen 12 AERO\.$/);
  // after it, the test mode only tells it: nothing closed, told again after a day
  world.slots = [switchSlot()];
  now += 41 * 60_000;
  await world.runner.run();
  assert.equal(world.exits.length, 0);
  assert.match(state.history[0]!.text, /^Test: WETH\/USDC umziehen: Uniswap V3 0,3 % → Uniswap V3 0,05 %$/);
  assert.equal(state.betterSince, now);
  assert.equal(state.move, undefined);
});

test('bot runner: the app ends right after the new position of a move went out: found by its receipt, not opened twice', async () => {
  const world = makeWorld([switchBot()]);
  // the wallet holds plenty of both tokens besides: the balance alone would allow a second position
  world.balances.set(USDC.toLowerCase(), parseUnits('90000', 6));
  world.balances.set(WETH.toLowerCase(), parseUnits('50', 18));
  const state = world.runner.state('bot-switch-1');
  state.move = {
    phase: 'create',
    at: now - 60_000,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 %',
    target: { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDC], fee: 500, poolId: 'uni05', name: 'Uniswap V3 0,05 %', apr: 32 },
    rangePercent: 3.5,
    stake: false,
    settings: { mode: 'automatisch' },
    usd: 3000,
    paid: [{ address: WETH, symbol: 'WETH', decimals: 18, amount: String(5n * 10n ** 17n) }, { address: USDC, symbol: 'USDC', decimals: 6, amount: String(1500n * 10n ** 6n) }],
  };
  world.createLost = true;
  await world.runner.run();
  assert.equal(world.created, 1);
  assert.match(state.lastError ?? '', /noch ohne Ergebnis/);
  assert.equal(state.inFlight!.tx!.last.length, 1, 'kept before it went out');
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(world.created, 1, 'no second position');
  assert.equal(state.move, undefined);
  assert.deepEqual(world.added, [{ chainId: '8453', id: '99', dex: 'uniswap-v3' }], 'in the app');
  assert.deepEqual(world.updated.at(-1)!.patch, { mode: 'automatisch' }, 'with the old settings');
  assert.equal(world.followed.length, 1);
  assert.match(world.messages.at(-1)!, /ist umgezogen: neue Position #99/);
});

test('bot runner: a move whose new position fails tries again with the same tokens, and never opens a second one', async () => {
  const world = makeWorld([switchBot()]);
  const paid = [{ address: WETH, symbol: 'WETH', decimals: 18, amount: String(5n * 10n ** 17n) }, { address: USDC, symbol: 'USDC', decimals: 6, amount: String(1500n * 10n ** 6n) }];
  const state = world.runner.state('bot-switch-1');
  state.move = {
    phase: 'exit',
    at: now - 60_000,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 %',
    target: { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDC], fee: 500, poolId: 'uni05', name: 'Uniswap V3 0,05 %', apr: 32 },
    rangePercent: 3.5,
    stake: false,
    settings: { mode: 'automatisch' },
    usd: 3000,
  };
  world.ended = [{ id: 'pos-uniswap-v3-8453-7', endedAt: now - 30_000, paid }];
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  world.createFails = new TradeError('Der Preis lief weg.');
  await world.runner.run();
  assert.equal(world.created, 0);
  assert.equal(state.move?.phase, 'create');
  assert.equal(state.failures, 1);
  assert.match(state.lastError ?? '', /^Anlegen in Uniswap V3 0,05 % hat nicht geklappt \(Der Preis lief weg\.\)\. Die Token liegen im Wallet; der Bot versucht es wieder\.$/);
  // the next try: the same amounts
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(world.created, 1);
  assert.deepEqual(world.planned.map((entry) => [entry.amount0, entry.amount1]), [['0.5', '1500.0'], ['0.5', '1500.0']]);
  assert.equal(state.move, undefined);
  // a move whose tokens are gone (an earlier try opened the position, its answer got lost): no second position
  state.move = {
    phase: 'create',
    at: now,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 %',
    target: { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDC], fee: 500, poolId: 'uni05', name: 'Uniswap V3 0,05 %', apr: 32 },
    rangePercent: 3.5,
    stake: false,
    settings: {},
    paid,
  };
  world.balances.set(WETH.toLowerCase(), parseUnits('0.1', 18));
  world.balances.set(USDC.toLowerCase(), parseUnits('100', 6));
  now += 60_000;
  await world.runner.run();
  assert.equal(world.created, 1);
  assert.equal(state.move, undefined);
  assert.match(state.note ?? '', /Die neue Position wurde wohl schon angelegt; „Anlegen“ → „In der Wallet suchen“ im Reiter Positionen findet sie\.$/);
});

/** The position's pair pays 20 % on Base (22 % in the other fee tier) and 60 % on Arbitrum (5 Mio. $ TVL). */
function crossPools(arbitrum = 60): unknown[] {
  const entry = (overrides: Partial<YieldPool>): YieldPool => ({
    pool: 'id',
    chain: 'Base',
    project: 'uniswap-v3',
    symbol: 'WETH-USDC',
    tvlUsd: 2_000_000,
    apy: 20,
    apyBase: 20,
    exposure: 'multi',
    count: 100,
    underlyingTokens: [WETH, USDC],
    ...overrides,
  });
  return finderPools([
    entry({ pool: 'uni30', poolMeta: '0.3%', apy: 20, apyMean30d: 20 }),
    entry({ pool: 'uni05', poolMeta: '0.05%', apy: 22, apyMean30d: 22 }),
    entry({ pool: 'arb05', chain: 'Arbitrum', poolMeta: '0.05%', apy: arbitrum, apyMean30d: arbitrum, tvlUsd: 5_000_000, underlyingTokens: [ARB_WETH, ARB_USDC] }),
  ]);
}

const PAID = [
  { address: WETH, symbol: 'WETH', decimals: 18, amount: String(5n * 10n ** 17n) },
  { address: USDC, symbol: 'USDC', decimals: 6, amount: String(1500n * 10n ** 6n) },
];

test('bot runner: the pool switcher moves a position to another chain with Relay, after asking the way before it closes', async () => {
  const world = makeWorld([switchBot({ crossChain: true }), guardBot({ slotId: 'pos-uniswap-v3-8453-7', priceUsd: 1000 })]);
  world.relayMoves = true;
  world.slots = [switchSlot()];
  world.finderPools = crossPools();
  await world.runner.run();
  const state = world.runner.state('bot-switch-1');
  assert.match(state.note ?? '', /^Uniswap V3 0,05 % auf Arbitrum bringt Ø 30 Tage 60 % statt 20 % in Uniswap V3 0,3 %\. Besser seit /);
  // a day later: Relay is asked before anything is closed. A no is a no, and without an answer nobody knows
  now += 24 * 3_600_000;
  for (const [error, said, trouble] of [
    // (Relay has chains switched off: the position stays open, and nobody is asked for a price)
    [undefined, /Ob Relay WETH nach Arbitrum bringt, ist gerade offen \(Relay hat Arbitrum gerade abgeschaltet\.\)/, unanswered('Relay hat Arbitrum gerade abgeschaltet.')],
    [unanswered('Relay antwortet mit HTTP 503'), /Ob Relay WETH nach Arbitrum bringt, ist gerade offen \(Relay antwortet mit HTTP 503\)/],
    [new Error('Der Betrag ist zu klein'), /Relay findet gerade keinen Weg für WETH nach Arbitrum \(Der Betrag ist zu klein\)/],
  ] as const) {
    world.quoteFails = error;
    world.relayTrouble = trouble;
    world.quotes.length = 0;
    await world.runner.run();
    assert.match(state.note ?? '', said);
    assert.equal(world.quotes.length, trouble ? 0 : 1);
    assert.deepEqual([world.exits, state.failures ?? 0], [[], 0]);
    now += 31 * 60_000;
  }
  world.quoteFails = undefined;
  world.quotes.length = 0;
  // it is asked for both tokens (what the position holds now)
  await world.runner.run();
  assert.deepEqual(
    world.quotes.map((quote) => [quote.fromChainId, quote.toChainId, quote.fromToken, quote.toToken, quote.amount]),
    [
      ['8453', '42161', WETH, ARB_WETH, 5n * 10n ** 17n],
      ['8453', '42161', USDC, ARB_USDC, 1500n * 10n ** 6n],
    ],
  );
  assert.deepEqual(world.exits, [{ id: 'pos-uniswap-v3-8453-7', to: undefined, reason: 'Pool-Wechsler: Umzug nach Uniswap V3 0,05 % auf Arbitrum' }]);
  assert.equal(state.move?.fromChainId, '8453');
  assert.equal(state.move?.back?.name, 'Uniswap V3 0,3 %');
  assert.match(state.history[0]!.text, /dann mit Relay nach Arbitrum gebracht und dort neu angelegt/);
  // the exit is done: one deposit per look, kept before it is sent; the wallet's other money stays out
  world.exits = [];
  world.slots = [];
  world.ended = [{ id: 'pos-uniswap-v3-8453-7', endedAt: now, paid: PAID }];
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  now += 20_000;
  // (Relay has switched a chain off in between: nothing goes out, the money waits in the wallet)
  world.relayTrouble = unanswered('Relay hat Arbitrum gerade abgeschaltet.');
  await world.runner.run();
  assert.equal(world.bridged.length, 0);
  assert.match(state.note ?? '', /nach Arbitrum ging nicht .*Relay hat Arbitrum gerade abgeschaltet/);
  world.relayTrouble = undefined;
  now = state.nextAt!;
  await world.runner.run();
  assert.equal(state.move?.phase, 'bridge');
  assert.deepEqual(world.bridged.map((input) => [input.from.address, input.to.address, input.amount]), [[WETH, ARB_WETH, '0.5']]);
  assert.equal(state.move?.bridges?.[0]?.state, 'sent');
  // while WETH is on its way, the other bots keep their hands off the USDC still to be sent
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.bridged.map((input) => [input.from.symbol, input.amount]), [['WETH', '0.5'], ['USDC', '1500.0']]);
  assert.equal(state.move?.bridges?.[0]?.state, 'arrived');
  // both arrived: the new position on Arbitrum with what arrived (0,1 % less), then the old settings
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.planned, [{ amount0: '0.4995', amount1: '1498.5', rangePercent: 3.5, stake: false }]);
  assert.deepEqual(world.added, [{ chainId: '42161', id: '99', dex: 'uniswap-v3' }]);
  assert.equal(world.updated[0]?.id, 'pos-uniswap-v3-42161-99');
  assert.equal(state.move, undefined);
  assert.match(state.history[0]!.text, /^WETH\/USDC ist umgezogen: neue Position #99 in Uniswap V3 0,05 % auf Arbitrum/);
  assert.deepEqual(world.history.map((entry) => entry.kind), ['bridge', 'bridge', 'position']);
  assert.equal((world.runner.find('bot-guard-1') as GuardBot).slotId, 'pos-uniswap-v3-42161-99');
  // Base keeps its own: 2 WETH and 1.000 USDC of the wallet
  assert.equal(world.balances.get(WETH.toLowerCase()), parseUnits('1.5', 18));
  assert.equal(world.balances.get(USDC.toLowerCase()), parseUnits('1000', 6));
});

test('bot runner: a move to another chain stays off without the switch, and goes back into the old pool if Relay takes nothing', async () => {
  // without "also other chains": the better pool on Arbitrum does not count
  const plain = makeWorld([switchBot()]);
  plain.slots = [switchSlot()];
  plain.finderPools = crossPools();
  await plain.runner.run();
  assert.equal(plain.runner.state('bot-switch-1').note, 'Kein klar besserer Pool für WETH/USDC: Uniswap V3 0,3 % bringt Ø 30 Tage 20 %.');
  // with it, but Relay refuses every deposit: after five tries per token both stay on Base, the position goes back
  const world = makeWorld([switchBot({ crossChain: true })]);
  world.relayMoves = true;
  const state = world.runner.state('bot-switch-1');
  state.move = {
    phase: 'exit',
    at: now - 60_000,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 % auf Arbitrum',
    target: { chainId: '42161', dex: 'uniswap-v3', tokens: [ARB_WETH, ARB_USDC], fee: 500, poolId: 'arb05', name: 'Uniswap V3 0,05 % auf Arbitrum', apr: 60 },
    rangePercent: 3.5,
    stake: false,
    settings: { mode: 'automatisch' },
    usd: 3000,
    fromChainId: '8453',
    fromTokens: [WETH, USDC],
    bridges: [
      { from: { address: WETH, symbol: 'WETH', decimals: 18, amount: '0' }, to: { address: ARB_WETH, symbol: 'WETH', decimals: 18 } },
      { from: { address: USDC, symbol: 'USDC', decimals: 6, amount: '0' }, to: { address: ARB_USDC, symbol: 'USDC', decimals: 6 } },
    ],
    back: { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDC], fee: 3000, tickSpacing: 60, poolId: 'uni30', name: 'Uniswap V3 0,3 %', apr: 20 },
  };
  world.ended = [{ id: 'pos-uniswap-v3-8453-7', endedAt: now - 30_000, paid: PAID }];
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  world.relayRefuse = 'Für dieses Paar hat Relay gerade keinen Weg.';
  for (let look = 0; look < 12 && state.move?.phase !== 'create' && world.created === 0; look++) {
    await world.runner.run();
    now += 3 * 3_600_000;
  }
  assert.equal(world.bridged.length, 10, 'five tries per token');
  assert.equal(state.failures, 0, 'the bot is not switched off for it');
  assert.deepEqual(world.added, [{ chainId: '8453', id: '99', dex: 'uniswap-v3' }]);
  assert.deepEqual(world.planned, [{ amount0: '0.5', amount1: '1500.0', rangePercent: 3.5, stake: false }]);
  assert.equal(state.move, undefined);
  assert.ok(world.messages.some((message) => /Die Bridge nach Arbitrum ging nicht: WETH\/USDC kommt zurück in Uniswap V3 0,3 % auf Base\./.test(message)));
});

test('bot runner: money goes over Relay only if about as much of it arrives', async () => {
  // the portfolio trader: Relay's offer loses a fifth
  const world = makeWorld([portfolioBot({ coins: ['ARB'], chains: ['8453', '42161'] })]);
  world.prices.set(ARB.toLowerCase(), 0.5);
  world.daily.set('ARB', dailyTo(500, 0.5, 0.003));
  world.relayLoses = 0.2;
  let deposits = 0;
  const { execute } = world.hooksBridge;
  world.hooksBridge.execute = async (...args: Parameters<typeof execute>) => {
    deposits++;
    return execute(...args);
  };
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  assert.deepEqual([world.bridged.length, deposits], [1, 0], 'gefragt, nichts geschickt');
  assert.match(state.lastError ?? '', /Die Bridge brächte 20\s% weniger Wert \(.*; erlaubt sind 2\s% und 1,00\s\$\)\. Der Bot schickt so nichts\./);
  world.relayLoses = 0;
  state.retryAt = undefined;
  now += 21 * 60_000;
  await world.runner.run();
  assert.equal(deposits, 1);

  // Relay does not answer: no failure of the bot
  const quiet = makeWorld([portfolioBot({ coins: ['ARB'], chains: ['8453', '42161'] })]);
  quiet.prices.set(ARB.toLowerCase(), 0.5);
  quiet.daily.set('ARB', dailyTo(500, 0.5, 0.003));
  quiet.relayRefuse = new BridgeError('Relay ist gerade nicht erreichbar.', silentCause());
  await quiet.runner.run();
  assert.equal(quiet.bridged.length, 1);
  assert.equal(quiet.runner.state('bot-portfolio-1').failures, 0);

  // the pool switcher: the tokens stay on the old chain
  for (const priced of [true, false]) {
    const move = makeWorld([switchBot({ crossChain: true })]);
    move.relayMoves = true;
    move.relayLoses = 0.2;
    if (priced) move.prices.set(ARB_WETH.toLowerCase(), 3000);
    else move.prices.delete(WETH.toLowerCase());
    const moving = move.runner.state('bot-switch-1');
    moving.move = {
      phase: 'bridge',
      at: now - 60_000,
      slotId: 'pos-uniswap-v3-8453-7',
      title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 % auf Arbitrum',
      target: { chainId: '42161', dex: 'uniswap-v3', tokens: [ARB_WETH, ARB_USDC], fee: 500, poolId: 'arb05', name: 'Uniswap V3 0,05 % auf Arbitrum', apr: 60 },
      rangePercent: 3.5,
      stake: false,
      settings: {},
      usd: 3000,
      fromChainId: '8453',
      fromTokens: [WETH, USDC],
      paid: PAID,
      bridges: [{ from: { ...PAID[0]! }, to: { address: ARB_WETH, symbol: 'WETH', decimals: 18 } }],
    };
    const before = move.balances.get(WETH.toLowerCase());
    await move.runner.run();
    assert.equal(move.balances.get(WETH.toLowerCase()), before, 'nichts geschickt');
    assert.equal(moving.move.bridges![0]!.state, undefined);
    assert.match(moving.note ?? '', priced ? /20,1\s?% weniger Wert \(1\.500\s\$ → 1\.199\s\$; / : /20,1\s?% weniger Wert \(0,5 → 0,3996 WETH; erlaubt sind 2\s?%\)/, moving.note);
  }
});

test('bot runner: a deposit whose answer got lost is not sent again, and a refund stays on the old chain', async () => {
  const world = makeWorld([switchBot({ crossChain: true })]);
  world.relayMoves = true;
  const state = world.runner.state('bot-switch-1');
  // the app ended right after the WETH deposit (0,5 WETH left the wallet, nothing saved after it)
  world.balances.set(WETH.toLowerCase(), parseUnits('1.5', 18));
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  state.move = {
    phase: 'bridge',
    at: now - 60_000,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 % auf Arbitrum',
    target: { chainId: '42161', dex: 'uniswap-v3', tokens: [ARB_WETH, ARB_USDC], fee: 500, poolId: 'arb05', name: 'Uniswap V3 0,05 % auf Arbitrum', apr: 60 },
    rangePercent: 3.5,
    stake: false,
    settings: {},
    usd: 3000,
    fromChainId: '8453',
    fromTokens: [WETH, USDC],
    paid: PAID,
    bridges: [
      {
        from: { ...PAID[0]! },
        to: { address: ARB_WETH, symbol: 'WETH', decimals: 18 },
        state: 'sending',
        sentBefore: String(parseUnits('2', 18)),
        before: '0',
        sent: PAID[0]!.amount,
        expectedOut: String(parseUnits('0.4995', 18)),
        requestId: 'req-lost',
        at: now - 30_000,
      },
      { from: { ...PAID[1]! }, to: { address: ARB_USDC, symbol: 'USDC', decimals: 6 } },
    ],
  };
  // Relay has not delivered yet: the bot sees the deposit went out and does not send WETH again
  world.relayHolds = true;
  await world.runner.run();
  assert.equal(state.move?.bridges?.[0]?.state, 'sent');
  assert.deepEqual(world.bridged.map((input) => input.from.symbol), ['USDC'], 'only USDC is sent');
  assert.equal(state.move?.bridges?.[1]?.state, 'sent');
  // WETH arrives; Relay gives the USDC back on Base
  world.relayState = 'refund';
  world.balances.set(USDC.toLowerCase(), parseUnits('2500', 6));
  world.balances.set(ARB_WETH.toLowerCase(), parseUnits('0.4995', 18));
  now += 20_000;
  await world.runner.run();
  assert.equal(state.lastError, undefined, String(state.note));
  assert.equal(state.move, undefined, String(state.note));
  assert.deepEqual(world.planned, [{ amount0: '0.4995', amount1: '', rangePercent: 3.5, stake: false }]);
  assert.ok(world.messages.some((message) => /1\.500 USDC blieb auf Base im Wallet/.test(message)));
});

test('bot runner: WETH that Relay gives back as ETH is wrapped again, then the position goes back into its old pool', async () => {
  const world = makeWorld([switchBot({ crossChain: true })]);
  world.relayMoves = true;
  world.relayHolds = true;
  world.relayRefund = { chainId: '8453', address: '0x0000000000000000000000000000000000000000', symbol: 'ETH', decimals: 18 };
  const state = world.runner.state('bot-switch-1');
  world.balances.set(WETH.toLowerCase(), parseUnits('0.5', 18));
  world.balances.set(USDC.toLowerCase(), 0n);
  world.balances.set('native', parseUnits('0.1', 18));
  state.move = {
    phase: 'bridge',
    at: now - 60_000,
    slotId: 'pos-uniswap-v3-8453-7',
    title: 'Uniswap V3 0,3 % → Uniswap V3 0,05 % auf Arbitrum',
    target: { chainId: '42161', dex: 'uniswap-v3', tokens: [ARB_WETH, ARB_USDC], fee: 500, poolId: 'arb05', name: 'Uniswap V3 0,05 % auf Arbitrum', apr: 60 },
    rangePercent: 3.5,
    stake: false,
    settings: {},
    usd: 1500,
    fromChainId: '8453',
    fromTokens: [WETH, USDC],
    paid: [PAID[0]!],
    bridges: [{ from: { ...PAID[0]! }, to: { address: ARB_WETH, symbol: 'WETH', decimals: 18 } }],
    back: { chainId: '8453', dex: 'uniswap-v3', tokens: [WETH, USDC], fee: 3000, tickSpacing: 60, poolId: 'uni30', name: 'Uniswap V3 0,3 %', apr: 20 },
  };
  await world.runner.run();
  assert.equal(state.move?.bridges?.[0]?.state, 'sent');
  assert.equal(world.balances.get(WETH.toLowerCase()), 0n);
  // Relay calls it refunded, but the ETH is not in the wallet yet: the move waits for it
  world.relayState = 'refund';
  now += 20_000;
  await world.runner.run();
  assert.equal(state.move?.bridges?.[0]?.state, 'sent');
  assert.equal(world.wrapped.length, 0);
  // it came back as ETH, a little less for Relay's gas (the wallet's own 0.1 ETH stays ETH)
  world.balances.set('native', parseUnits('0.5999', 18));
  now += 20_000;
  await world.runner.run();
  assert.deepEqual(world.wrapped, [parseUnits('0.4999', 18)]);
  assert.deepEqual(world.planned, [{ amount0: '0.4999', amount1: '', rangePercent: 3.5, stake: false }]);
  assert.deepEqual(world.added, [{ chainId: '8453', id: '99', dex: 'uniswap-v3' }]);
  assert.equal(world.balances.get('native'), parseUnits('0.1', 18));
  assert.equal(state.move, undefined, String(state.note));
});

function traderBot(patch: Partial<TraderBot> = {}): TraderBot {
  return {
    id: 'bot-trader-1',
    kind: 'trader',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    maxTradeUsd: 1000,
    maxDayUsd: 3000,
    slippagePercent: 0.5,
    createdAt: START,
    token: WETH,
    quote: USDC,
    budgetUsd: 500,
    timeframe: '4h',
    maxDrawdownPercent: 25,
    ...patch,
  };
}

/** 4-hour candles of a random walk up to the newest closed candle at START, the last close at `last`. */
function walk(count: number, last: number, seed = 7): Candle[] {
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const closes: number[] = [];
  let price = 1;
  for (let i = 0; i < count; i++) {
    price *= Math.exp(0.02 * (rnd() * 2 - 1));
    closes.push(price);
  }
  const scale = last / closes[count - 1]!;
  return closes.map((close, i) => {
    const c = close * scale;
    const o = (i ? closes[i - 1]! : close) * scale;
    return { t: LAST_T - (count - 1 - i) * H4, o, h: Math.max(o, c) * 1.004, l: Math.min(o, c) * 0.996, c, v: 100 + 50 * rnd() };
  });
}

const ENTER: EnterDecision = { action: 'enter', variant: 'ema-cross:9-21:B', atr: 60, signalTime: LAST_T, live: true, fraction: 0.25, why: 'Einstieg: EMA 9/21.' };

/** A learner after weeks on paper: its book earns the level Trader and it has its own trades. */
function liveLearner(): LearnerState {
  const learner = newLearner(START - 60 * DAY);
  const paper: EnterDecision = { ...ENTER, live: false, fraction: 0 };
  for (let i = 0; i < 25; i++) {
    const at = START - 50 * DAY + i * DAY;
    openPosition(learner, paper, 3000, at, false);
    closePosition(learner, i % 5 === 4 ? 2970 : 3111, 'signal', at + H4, { costs: { perSide: 0.003 }, maxDrawdown: 0.25 });
  }
  learner.evaluated = LAST_T;
  return learner;
}

/** Stores what a trader learnt and its state (the next candle far away: no candles are asked for). */
function preset(world: World, learner: LearnerState, state: Partial<BotState>): void {
  world.storage.set(learnerKey('bot-trader-1'), serializeLearner(learner));
  world.storage.set(botStateKey('bot-trader-1'), JSON.stringify({ ...emptyState(), nextAt: START + 10 * DAY, ...state }));
}

const traderOf = (world: World) => world.runner.find('bot-trader-1') as TraderBot;

/** Daily candles of a coin up to the newest closed day at START: down for a long time, then up for `up` days. */
function dailyTurn(count: number, up: number, seed: number, last: number): Candle[] {
  const day = 86_400_000;
  const end = Math.floor(START / day) * day - day;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  const closes = [100];
  for (let i = 1; i < count; i++) closes.push(closes[i - 1]! * (1 + (i >= count - up ? 0.012 : i > 200 && i < 420 ? 0.008 : -0.004) + rnd()));
  const scale = last / closes[count - 1]!;
  return closes.map((close, i) => ({ t: end - (count - 1 - i) * day, o: (closes[i - 1] ?? close) * scale, h: Math.max(close, closes[i - 1] ?? close) * scale * 1.004, l: Math.min(close, closes[i - 1] ?? close) * scale * 0.996, c: close * scale, v: 1 }));
}
const cycleBot = (patch: Partial<TraderBot> = {}) => traderBot({ method: 'cycle', timeframe: '1d', maxDrawdownPercent: 40, ...patch });
function cycleWorld(bots: BotSettings[]): World {
  const world = makeWorld(bots);
  for (const [index, coin] of ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK', 'AVAX', 'AAVE', 'LTC', 'DOGE', 'UNI', 'ADA'].entries()) world.daily.set(coin, dailyTurn(900, 160, 11 + index, coin === 'ETH' ? 3000 : 40 + index));
  return world;
}
const candleAsks = (world: World) => world.api.filter((request) => /candleSnapshot/.test(request.body ?? '')).map((request) => (JSON.parse(request.body!) as { req: { coin: string; interval: string } }).req);

test('Lern-Trader nach Marktzyklen: Rückblick, Lernrunde über zwölf Coins, danach nur noch die neuen Tage', async () => {
  const world = cycleWorld([cycleBot({ mode: 'test' })]);
  await world.runner.run();
  const state = world.runner.state('bot-trader-1');
  assert.equal(state.lastError, undefined, state.lastError);
  const asked = candleAsks(world);
  assert.ok(asked.every((request) => request.interval === '1d'));
  assert.deepEqual(asked.map((request) => request.coin), ['ETH', 'BTC', 'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'LINK', 'AVAX', 'AAVE', 'LTC', 'DOGE', 'UNI', 'ADA']);
  const learner = world.runner.learner('bot-trader-1')!;
  assert.ok(learner.cycle && learner.replay!.trades >= 1);
  assert.equal(learner.cycle!.phase!.up, 3);
  assert.ok(learner.position && !learner.position.live, 'der Rückblick endet im Aufwärtstrend mit einer Position auf dem Papier');
  assert.equal(world.runner.cycleKnowledge().coins, 63);
  assert.match(state.history.at(-1)!.text, /^Rückblick über \d+ Tages-Kerzen/);
  // the next day: one candle of ETH and one of Bitcoin, no new round
  const before = world.api.length;
  now = state.nextAt!;
  for (const [coin, rows] of world.daily) {
    const last = rows.at(-1)!;
    rows.push({ t: last.t + 86_400_000, o: last.c, h: last.c * 1.01, l: last.c * 0.99, c: last.c * 1.005, v: 1 });
    void coin;
  }
  await world.runner.run();
  assert.deepEqual(candleAsks({ ...world, api: world.api.slice(before) } as World).map((request) => request.coin), ['ETH', 'BTC']);
  assert.equal(world.runner.learner('bot-trader-1')!.evaluated, world.daily.get('ETH')!.at(-1)!.t);
  // a week later it learns on, and the weeks since count
  const known = world.runner.cycleKnowledge().learnt;
  for (const rows of world.daily.values()) for (let k = 0; k < 30; k++) { const last = rows.at(-1)!; rows.push({ t: last.t + 86_400_000, o: last.c, h: last.c * 1.02, l: last.c * 0.99, c: last.c * 1.006, v: 1 }); }
  world.prices.set(WETH.toLowerCase(), world.daily.get('ETH')!.at(-1)!.c);
  now += 30 * 86_400_000;
  await world.runner.run();
  assert.ok(world.runner.cycleKnowledge().learnt > known, `${world.runner.cycleKnowledge().learnt}`);
  // kept over a restart
  assert.ok(world.storage.get('zyklus-wissen')!.includes('"learnt"'));
});

test('Lern-Trader nach Marktzyklen: fehlt Bitcoins Kerze, entscheidet er nicht, sondern fragt wieder', async () => {
  const world = cycleWorld([cycleBot({ mode: 'test' })]);
  await world.runner.run();
  const seen = world.runner.learner('bot-trader-1')!.evaluated;
  now = world.runner.state('bot-trader-1').nextAt!;
  const last = world.daily.get('ETH')!.at(-1)!;
  world.daily.get('ETH')!.push({ t: last.t + 86_400_000, o: last.c, h: last.c, l: last.c * 0.5, c: last.c * 0.5, v: 1 });
  world.prices.set(WETH.toLowerCase(), last.c * 0.5);
  await world.runner.run();
  assert.equal(world.runner.learner('bot-trader-1')!.evaluated, seen);
  assert.match(world.runner.state('bot-trader-1').note!, /Tageskerze von Bitcoin fehlt noch/);
});

test('Lern-Trader nach Marktzyklen: fehlt nur kurz Geld, wartet der Kauf einen Tag und läuft nicht monatelang auf dem Papier', async () => {
  const world = cycleWorld([cycleBot({ mode: 'auto' })]);
  await world.runner.run();
  const day = 86_400_000;
  const next = (factor = 1.004) => {
    for (const rows of world.daily.values()) {
      const last = rows.at(-1)!;
      rows.push({ t: last.t + day, o: last.c, h: last.c * 1.005, l: last.c * 0.995, c: last.c * factor, v: 1 });
    }
    world.prices.set(WETH.toLowerCase(), world.daily.get('ETH')!.at(-1)!.c);
    now = world.runner.state('bot-trader-1').nextAt!;
  };
  // the bot stands at "Trader", without the paper trade its walk over the past ended in
  const learner = world.runner.learner('bot-trader-1')!;
  learner.position = undefined;
  learner.level = LIVE_LEVEL;
  world.balances.set(USDC.toLowerCase(), 0n);
  next();
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.equal(world.runner.learner('bot-trader-1')!.position, undefined, 'kein Papier-Trade');
  assert.match(world.runner.state('bot-trader-1').note!, /^Trader · Zu wenig USDC im Wallet .*Nach dem nächsten Tagesschluss versucht er es wieder/);
  // between the closes the card keeps the reason
  now += 10 * 60_000;
  await world.runner.run();
  assert.match(world.runner.state('bot-trader-1').note!, /Nach dem nächsten Tagesschluss/);
  // the money is there: bought with real money at the next close
  world.balances.set(USDC.toLowerCase(), parseUnits('1000', 6));
  next();
  await world.runner.run();
  assert.equal(world.sent.length, 1, world.runner.state('bot-trader-1').lastError ?? world.runner.state('bot-trader-1').note);
  assert.equal(world.runner.learner('bot-trader-1')!.position!.live, true);
});

test('Lern-Trader nach Marktzyklen: im Abwärtstrend sagt die Karte, worauf er wartet, auch zwischen zwei Tagesschlüssen', async () => {
  const world = cycleWorld([cycleBot({ mode: 'test' })]);
  for (const [coin, rows] of world.daily) world.daily.set(coin, dailyTurn(900, 0, 11, coin === 'ETH' ? 3000 : rows.at(-1)!.c));
  await world.runner.run();
  const waits = /^\w+ · Wartet: Der Coin liegt über 0 von 3 Schnitten, gekauft wird ab 2\.$/;
  assert.match(world.runner.state('bot-trader-1').note!, waits);
  // the plan: the closes of the coin and of Bitcoin that let it buy, both above the last ones
  const learner = world.runner.learner('bot-trader-1')!;
  const { buy } = learner.cycle!.plan!;
  assert.ok(buy.coin![0] > buy.coin![1] && buy.market![0] > buy.market![1], JSON.stringify(buy));
  const plan = traderPlan(learner, 'WETH', 3000, 'morgen 01:01')!;
  assert.equal(plan.now, 'Abwarten: WETH und Bitcoin sind im Abwärtstrend, das Geld bleibt in Dollar.');
  assert.match(plan.lines.find((line) => line.label === 'Kauft, wenn ein Tag so schließt')!.items[0]!, /^WETH über etwa [\d.]+ \$ \(\+[\d,]+ %\), und Bitcoin über etwa /);
  assert.match(plan.lines.find((line) => line.label === 'Rechnet')!.items.join(' '), /nächstes Mal morgen 01:01\. Im Rückblick etwa \d+ Käufe und Verkäufe im Jahr/);
  now += 5 * 60_000;
  await world.runner.checkNow('bot-trader-1');
  assert.match(world.runner.state('bot-trader-1').note!, waits);
});

test('Lern-Trader: ein Bot von früher bleibt, wie er ist, und beginnt nach dem Umstellen ein neues Buch', async () => {
  const world = cycleWorld([traderBot({ mode: 'test' })]);
  world.candles = walk(700, 3000);
  await world.runner.run();
  assert.equal(world.runner.learner('bot-trader-1')!.cycle, undefined);
  const bot = world.runner.list()[0] as TraderBot;
  assert.throws(() => world.runner.update({ ...bot, method: 'cycle' }), /Tageskerzen/);
  world.runner.update({ ...bot, method: 'cycle', timeframe: '1d', maxDrawdownPercent: 40 });
  assert.equal(world.runner.learner('bot-trader-1'), undefined);
  await world.runner.run();
  assert.ok(world.runner.learner('bot-trader-1')!.cycle);
  // tokens of a trade with real money are sold first
  world.runner.state('bot-trader-1').holding = { amount: '1', decimals: 18, usd: 10, at: now };
  assert.throws(() => world.runner.update({ ...bot, method: 'patterns' }), /Der Bot hält noch Token/);
});

test('bot runner: a learning trader first lives through the past, then learns at each candle, on paper below Trader', async () => {
  const world = makeWorld([traderBot()]);
  world.candles = walk(700, 3000);
  await world.runner.run();
  const state = world.runner.state('bot-trader-1');
  assert.equal(state.lastError, undefined, state.lastError);
  // one request: the 4-hour candles of ETH at Hyperliquid (WETH is ETH there)
  assert.equal(world.api.length, 1);
  const body = JSON.parse(world.api[0]!.body!) as { type: string; req: { coin: string; interval: string } };
  assert.deepEqual([body.type, body.req.coin, body.req.interval], ['candleSnapshot', 'ETH', '4h']);
  assert.equal(state.market?.source, 'hyperliquid');
  const learner = world.runner.learner('bot-trader-1')!;
  assert.equal(learner.evaluated, LAST_T);
  assert.ok(learner.level < LIVE_LEVEL, 'a random walk earns no real money');
  const first = state.history[state.history.length - 1]!;
  // it lives through the second half; the first half is the backtest it starts with
  assert.match(first.text, /^Rückblick über 350 4-Stunden-Kerzen .*Start als /);
  assert.equal(first.paper, true);
  assert.ok((state.curve?.length ?? 0) > 1);
  assert.equal(world.sent.length, 0);
  // the next look comes once the next candle closed (and a minute and a half more)
  assert.equal(state.nextAt, LAST_T + 2 * H4 + 90_000);
  assert.ok(world.storage.get(learnerKey('bot-trader-1')));
  assert.equal((JSON.parse(world.storage.get(candlesKey('bot-trader-1'))!) as { candles: unknown[] }).candles.length, 700);
  // before that: no request
  now += 60_000;
  await world.runner.run();
  assert.equal(world.api.length, 1);
  // a new candle: only the newest candles are asked for
  now = state.nextAt!;
  const last = world.candles[world.candles.length - 1]!;
  world.candles.push({ t: last.t + H4, o: last.c, h: last.c * 1.01, l: last.c * 0.99, c: last.c * 1.002, v: 120 });
  await world.runner.run();
  assert.equal(world.api.length, 2);
  const again = JSON.parse(world.api[1]!.body!) as { req: { startTime: number } };
  assert.ok(again.req.startTime > LAST_T - 10 * H4, 'only a few candles');
  assert.equal(world.runner.learner('bot-trader-1')!.evaluated, LAST_T + H4);
  assert.equal(world.runner.state('bot-trader-1').lastError, undefined);
  // whatever it decided: below the level Trader nothing is sent
  assert.equal(world.sent.length, 0);
  assert.equal(world.runner.state('bot-trader-1').holding, undefined);
});

test('bot runner: a learning trader at the level Trader buys with its budget, a new budget counts at once, the sale books the result', async () => {
  const world = makeWorld([traderBot()]);
  const learner = liveLearner();
  assert.ok(learner.level >= LIVE_LEVEL, `level ${learner.level}`);
  preset(world, learner, { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  await world.runner.run();
  let state = world.runner.state('bot-trader-1');
  assert.equal(state.lastError, undefined, state.lastError);
  // a quarter of the budget of 500 $: 125 USDC → WETH
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 125);
  assert.equal(world.sent[0]!.symbolOut, 'WETH');
  assert.equal(state.trade, undefined);
  assert.equal(state.holding!.amount, world.sent[0]!.quoteOut.toString());
  assert.ok(state.holding!.usd >= 125 && state.holding!.usd < 125.1, String(state.holding!.usd));
  assert.match(state.history[0]!.text, /^Kauf: 125 USDC → 0,04166/);
  assert.equal(state.dayUsd, 125);
  assert.equal(world.history[0]!.kind, 'swap');
  let position = world.runner.learner('bot-trader-1')!.position!;
  assert.equal(position.live, true);
  assert.ok(Math.abs(position.entry - 3000) < 0.01);
  assert.ok(Math.abs(position.stop - 2820) < 0.01, String(position.stop)); // 3 ATR below the fill
  // a new budget while the trade is open: the capital is the new budget, the trade's cost counts in it
  world.runner.setBudget('bot-trader-1', 800);
  state = world.runner.state('bot-trader-1');
  assert.equal(traderOf(world).budgetUsd, 800);
  const capital = traderCapital(traderOf(world), state);
  assert.equal(capital.capital, 800);
  assert.ok(Math.abs(capital.free - 675) < 0.1, String(capital.free));
  assert.match(state.history[0]!.text, /^Budget zugewiesen: 800 \$ \(Kapital vorher 500 \$\)/);
  assert.throws(() => world.runner.setBudget('bot-trader-1', 0), /Budget über 0/);
  // while it holds tokens of a trade its market stays
  assert.throws(() => world.runner.update({ ...traderOf(world), timeframe: '1d' }), /hält noch Token/);
  // the price rises: the trailing stop (3 ATR) follows
  world.prices.set(WETH.toLowerCase(), 3300);
  now += 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  position = world.runner.learner('bot-trader-1')!.position!;
  assert.ok(Math.abs(position.stop - 3120) < 0.01, String(position.stop));
  assert.equal(position.trailed, true);
  assert.match(world.runner.state('bot-trader-1').note!, /hält WETH \(echtes Geld\)/);
  // it falls back to the trailing stop: everything it bought is sold
  world.prices.set(WETH.toLowerCase(), 3100);
  now += 60_000;
  await world.runner.run();
  state = world.runner.state('bot-trader-1');
  assert.equal(state.lastError, undefined, state.lastError);
  assert.equal(world.sent.length, 2);
  assert.equal(world.sent[1]!.symbolIn, 'WETH');
  assert.equal(world.sent[1]!.amountIn, world.sent[0]!.quoteOut);
  assert.equal(state.holding, undefined);
  // 125 $ became ≈ 129,17 $: the result (after gas) goes into the capital
  const profit = state.profitUsd!;
  assert.ok(profit > 4.1 && profit < 4.2, String(profit));
  assert.ok(Math.abs(state.capitalUsd! - (800 + profit)) < 1e-6);
  assert.match(state.history[0]!.text, /^Verkauf: 0,04166\d* WETH → 129,1\d* USDC .*· \+3,3\d* % \(\+4,1\d \$\)/);
  const after = world.runner.learner('bot-trader-1')!;
  assert.equal(after.position, undefined);
  assert.equal(after.trades[0]!.live, true);
  assert.equal(after.trades[0]!.reason, 'trail');
  assert.ok(Math.abs(after.trades[0]!.ret - profit / 125.01) < 0.001, String(after.trades[0]!.ret));
  assert.equal(state.watchPrice, false);
});

test('bot runner: a buy and a sale of the learning trader found in a block later are booked as real trades', async () => {
  const world = makeWorld([traderBot()]);
  preset(world, liveLearner(), { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  world.noConfirm = 'mined';
  await world.runner.run();
  const bought = world.sent[0]!.quoteOut;
  world.balances.set(WETH.toLowerCase(), (world.balances.get(WETH.toLowerCase()) ?? 0n) + bought);
  now += 6 * 60_000;
  await world.runner.run();
  let state = world.runner.state('bot-trader-1');
  assert.equal(world.sent.length, 1);
  assert.equal(state.trade, undefined);
  assert.equal(state.holding!.amount, bought.toString());
  assert.equal(world.runner.learner('bot-trader-1')!.position!.live, true, 'the bot manages it, with its stop');
  // and the sale
  state.trade = { action: 'exit', at: now, why: 'Stopp', reason: 'stop' };
  world.noConfirm = 'mined';
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  now += 6 * 60_000;
  await world.runner.run();
  state = world.runner.state('bot-trader-1');
  assert.equal(world.sent.length, 2, 'not sold twice');
  assert.equal(state.holding, undefined);
  assert.equal(world.runner.learner('bot-trader-1')!.position, undefined);
  assert.ok(state.profitUsd !== undefined, 'the result counts');
});

test('bot runner: a buy of the learning trader nobody knows the end of is not bought again within its candle', async () => {
  const world = makeWorld([traderBot()]);
  preset(world, liveLearner(), { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  world.noConfirm = 'lost';
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.ok(world.runner.state('bot-trader-1').inFlight, 'kept open');
  // 31 minutes later, still within the hour of its signal
  now += 31 * 60_000;
  await world.runner.run();
  now += 31 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, 'not bought again');
  const state = world.runner.state('bot-trader-1');
  assert.equal(state.trade, undefined);
  assert.equal(state.holding, undefined);
  assert.ok(world.messages.some((message) => /kauft nicht noch einmal/.test(message)), 'the user is told');
});

test('bot runner: a learning trader asks first in the mode "ask", trades on paper in the test mode and below 10 $', async () => {
  const world = makeWorld([traderBot({ mode: 'ask' })]);
  preset(world, liveLearner(), { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  await world.runner.run();
  let state = world.runner.state('bot-trader-1');
  assert.equal(world.sent.length, 0);
  assert.match(state.pending!.title, /^WETH kaufen für 125 USDC/);
  const text = await world.runner.confirm('bot-trader-1', () => undefined);
  assert.match(text, /^Kauf: 125 USDC → /);
  assert.equal(world.sent.length, 1);
  assert.equal(world.runner.learner('bot-trader-1')!.position!.live, true);
  // the test mode sends nothing: the same buy runs on paper
  const test = makeWorld([traderBot({ mode: 'test' })]);
  preset(test, liveLearner(), { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  await test.runner.run();
  state = test.runner.state('bot-trader-1');
  assert.equal(test.sent.length, 0);
  assert.equal(state.holding, undefined);
  assert.equal(test.runner.learner('bot-trader-1')!.position!.live, false);
  assert.ok(state.history.some((entry) => entry.paper && /^Papier-Kauf: WETH zu 3\.000,00 \$.*Testmodus/.test(entry.text)));
  // a budget whose share is below 10 $ trades on paper too
  const small = makeWorld([traderBot({ budgetUsd: 30 })]);
  preset(small, liveLearner(), { trade: { action: 'enter', at: now, why: ENTER.why, decision: ENTER } });
  await small.runner.run();
  assert.equal(small.sent.length, 0);
  assert.equal(small.runner.learner('bot-trader-1')!.position!.live, false);
  // a buy whose signal is older than a candle is dropped
  const late = makeWorld([traderBot()]);
  preset(late, liveLearner(), { trade: { action: 'enter', at: now - H4 - 60_000, why: ENTER.why, decision: ENTER } });
  await late.runner.run();
  assert.equal(late.sent.length, 0);
  assert.equal(late.runner.state('bot-trader-1').trade, undefined);
  assert.equal(late.runner.learner('bot-trader-1')!.position, undefined);
});

test('bot runner: the budget and the open trade of a learning trader are kept from the other bots; saving restarts real money', async () => {
  const world = makeWorld([traderBot(), dca({ amount: '600', maxTradeUsd: 1000, maxDayUsd: 2000 })]);
  const learner = liveLearner();
  learner.halted = 'Das Buch liegt 30 % unter seinem Höchststand.';
  preset(world, learner, {});
  await world.runner.run();
  // 1000 USDC in the wallet, 500 of them the trader's budget
  assert.equal(world.sent.length, 0);
  assert.match(world.runner.state('bot-dca-1').note!, /Zu wenig USDC für den Kauf \(500 von 600\)/);
  assert.match(world.runner.state('bot-trader-1').note!, /echtes Geld gestoppt/);
  // allowed again from the card (resumeLive), or by saving the trader again
  world.runner.resumeLive('bot-trader-1');
  assert.equal(world.runner.learner('bot-trader-1')!.halted, undefined);
  assert.ok(world.runner.state('bot-trader-1').history.some((entry) => /^Echtes Geld wieder erlaubt/.test(entry.text)), 'im Verlauf');
  world.runner.learner('bot-trader-1')!.halted = 'Das Buch liegt 30 % unter seinem Höchststand.';
  // saving the trader again ends the stop of the kill switch; in the test mode it keeps nothing for itself
  world.runner.update({ ...traderOf(world), mode: 'test' });
  assert.equal(world.runner.learner('bot-trader-1')!.halted, undefined);
  await world.runner.checkNow('bot-dca-1');
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 600);
  // the tokens of its open trade stay too: a take-profit order sells only the other WETH
  const other = makeWorld([traderBot(), order({ sellPercent: 100, maxTradeUsd: 10_000, maxDayUsd: 20_000 })]);
  const holding = liveLearner();
  holding.position = { variant: ENTER.variant, entryAt: now, signalTime: LAST_T, entry: 3000, stop: 2000, target: 0, trail: 0, atr: 60, high: 3000, bars: 0, maxBars: 0, live: true };
  preset(other, holding, { holding: { amount: parseUnits('0.5', 18).toString(), decimals: 18, usd: 1500, at: now }, watchPrice: true });
  other.prices.set(WETH.toLowerCase(), 3600);
  await other.runner.run();
  now += 20_000;
  await other.runner.run();
  assert.equal(other.sent.length, 1);
  assert.equal(formatUnits(other.sent[0]!.amountIn, 18), '1.5');
  assert.ok(other.runner.state('bot-trader-1').holding, 'the trader still holds its tokens');
});

// ------------------------------------------------------------------ portfolio trader

/** Daily candles of a coin up to yesterday: `days` of them ending at `last`, rising (step > 0) or falling. */
function dailyTo(days: number, last: number, step: number): Candle[] {
  const end = Math.floor(START / DAY) * DAY - DAY;
  return Array.from({ length: days }, (_, i) => {
    const c = last / (1 + step) ** (days - 1 - i);
    return { t: end - (days - 1 - i) * DAY, o: c, h: c * 1.01, l: c * 0.99, c, v: 1000 };
  });
}

function portfolioBot(patch: Partial<PortfolioBot> = {}): PortfolioBot {
  return {
    id: 'bot-portfolio-1',
    kind: 'portfolio',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    coins: ['ETH'],
    chains: ['8453'],
    budgetUsd: 500,
    risk: 'normal',
    maxDrawdownPercent: 35,
    maxTradeUsd: 1000,
    maxDayUsd: 5000,
    slippagePercent: 0.5,
    createdAt: START,
    ...patch,
  };
}

test('bot runner: the portfolio trader reviews the rule, then buys on paper in the test mode and sells when the trend breaks', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.ok(book.review, 'review of the past');
  assert.ok(state.history.some((entry) => /^Rückblick über \d+ Tage/.test(entry.text)));
  assert.equal(book.signals?.[0]?.up, 3);
  assert.ok(book.holdings.ETH, 'bought on paper');
  assert.equal(world.asked.length + world.sent.length, 0, 'nothing sent in the test mode');
  assert.match(state.history[0]!.text, /^Papier-Kauf: ETH für 1\.000 \$ zu 3\.000,00 \$/);
  // the card shows the book after the buy at once: all in ETH, less the cost of the swap
  assert.equal(book.investedUsd, 997);
  assert.equal(book.equityUsd, 997);
  // a day later ETH fell far below its averages: the paper sells (at the price of now), with the loss in the capital
  now = START + DAY;
  world.daily.set('ETH', [...dailyTo(500, 3000, 0.003), ...dailyTo(1, 1500, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  world.prices.set(WETH.toLowerCase(), 1500);
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  assert.equal(after.portfolio!.signals?.[0]?.up, 0);
  assert.equal(after.portfolio!.holdings.ETH, undefined);
  assert.match(after.history[0]!.text, /^Papier-Verkauf: ETH/);
  assert.ok(after.capitalUsd! < 520 && after.capitalUsd! > 480, `capital ${after.capitalUsd}`);
  assert.equal(world.sent.length, 0);
});

test('bot runner: the portfolio trader keeps highs and lows, reviews the chart tools and works anew after a rule change', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, risk: 'calm' })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  // Bitcoin falls: below its 200-day average (the market on the card, the market tool in the review)
  world.daily.set('BTC', dailyTo(500, 45000, -0.002));
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.equal(book.rule, PORTFOLIO_RULE);
  assert.equal(book.market?.below, true);
  assert.ok(book.market!.close < book.market!.average200);
  assert.ok(book.signals!.every((signal) => signal.coin !== 'BTC'), 'Bitcoin informs, the bot does not trade it');
  // funding of ETH's perpetual: 0,005 % an hour is 43,8 % a year
  assert.ok(Math.abs(book.signals![0]!.funding! - 0.438) < 1e-9);
  assert.equal(book.signals![0]!.openInterestUsd, 3_000_000);
  // the review counts interest on the free money (4 % assumed without a vault)
  assert.equal(book.review!.cash?.apy, 4);
  assert.ok(book.review!.cash!.total >= book.review!.total);
  assert.ok(!state.history.some((entry) => /Neue Regel/.test(entry.text)), 'a new bot needs no word about the rule');
  // the review with each chart tool, and the analysis of the coin
  assert.deepEqual(
    book.review!.tools!.map((entry) => entry.tool),
    Object.keys(PORTFOLIO_TOOLS),
  );
  assert.ok(world.log.since(0).some((entry) => /Zusatz-Werkzeuge im Rückblick \(entscheiden nicht mit\): Fibonacci/.test(entry.text)));
  const analysis = book.signals![0]!.analysis!;
  assert.ok(analysis.fib?.upswing && analysis.rsi !== undefined && analysis.adx !== undefined);
  assert.ok(Math.abs(analysis.fib.high - 3000 * 1.01) < 1e-6, `high of the swing ${analysis.fib.high}`);
  assert.equal(book.signals![0]!.slot, 1);
  // the stored candles carry the high and the low
  const stored = JSON.parse(world.storage.get(candlesKey('bot-portfolio-1'))!) as { closes: Record<string, number[][]> };
  assert.deepEqual(stored.closes.ETH!.at(-1), [dailyTo(1, 3000, 0)[0]!.t, 3000, 3030, 2970]);
  // a bot of an older app: closes only, no rule; it reads the candles again and reviews anew, its holdings stay
  stored.closes.ETH = stored.closes.ETH!.map((row) => row.slice(0, 2));
  world.storage.set(candlesKey('bot-portfolio-1'), JSON.stringify(stored));
  book.rule = undefined;
  book.review!.tools = undefined;
  const asked = world.api.length;
  const held = book.holdings.ETH!.amount;
  state.retryAt = undefined;
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  assert.equal(after.portfolio!.rule, PORTFOLIO_RULE);
  assert.ok(after.history.some((entry) => /^Neue Regel: Durchschnitte von 40, 80 und 160 Tagen statt 50, 100 und 200/.test(entry.text)));
  assert.ok(after.portfolio!.review!.tools?.length, 'reviewed anew');
  assert.equal(world.api.length, asked + 3, 'the candles of ETH and BTC once more, and the funding');
  assert.equal(after.portfolio!.holdings.ETH!.amount, held);
  const again = JSON.parse(world.storage.get(candlesKey('bot-portfolio-1'))!) as { closes: Record<string, number[][]> };
  assert.equal(again.closes.ETH!.at(-1)!.length, 4);
});

/** Daily candles that swing by a few percent a day around a rising price: about 95 % a year, too wild for the calm risk. */
function wildTo(days: number, last: number, step = 0.003): Candle[] {
  return dailyTo(days, last, step).map((candle, i) => {
    if (i === days - 1) return candle;
    const c = candle.c * (i % 2 ? 1.025 : 0.975);
    return { ...candle, c, h: c * 1.01, l: c * 0.99 };
  });
}

test('bot runner: the risk of the portfolio trader switches at any time, on its card', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, risk: 'calm' })]);
  world.daily.set('ETH', wildTo(1301, 3000));
  await world.runner.run();
  const id = 'bot-portfolio-1';
  const bot = () => world.settings.bots!.find((entry) => entry.id === id) as PortfolioBot;
  const book = () => world.runner.state(id).portfolio!;
  // the review names both risks over the same days; the bot's own is the calm one
  const { risks, review } = book();
  assert.deepEqual([risks!.from, risks!.to], [review!.from, review!.to]);
  assert.deepEqual(risks!.calm, { total: review!.total, maxDrawdown: review!.maxDrawdown });
  assert.ok(risks!.normal!.total > risks!.calm!.total, 'a rising coin: the whole slot brings more');
  const calmWeight = book().signals![0]!.weight;
  assert.ok(calmWeight > 0.3 && calmWeight < 0.7, `calm holds a part: ${calmWeight}`);
  const calmHeld = BigInt(book().holdings.ETH!.amount);
  // what each risk would hold today, for the question before the switch
  const shares = world.runner.riskShares(id)!;
  assert.ok(Math.abs(shares.calm - calmWeight) < 1e-4, `${shares.calm} ${calmWeight}`);
  assert.equal(shares.normal, 1);

  // the switch: new targets at once from the candles it has, both results stay on the card, the review follows
  const asked = world.api.length;
  world.runner.setRisk(id, 'normal');
  assert.equal(bot().risk, 'normal');
  assert.equal(book().signals![0]!.weight, 1);
  assert.ok(Math.abs(book().signals![0]!.funding! - 0.438) < 1e-9, 'the funding stays');
  assert.deepEqual(book().risks, risks);
  assert.equal(book().review, undefined);
  assert.equal(world.api.length, asked, 'no request needed');
  assert.match(world.runner.state(id).history[0]!.text, /^Risiko „Normal“ statt „Ruhig“: der Bot passt beim nächsten Durchlauf an, was er hält\.$/);
  await world.runner.run();
  assert.ok(BigInt(book().holdings.ETH!.amount) > calmHeld * 3n / 2n, 'buys the rest of its slot');
  assert.deepEqual(book().risks!.normal, { total: book().review!.total, maxDrawdown: book().review!.maxDrawdown });
  assert.deepEqual(book().risks!.calm, risks!.calm, 'the calm one brought the same');
  // and back
  world.runner.setRisk(id, 'calm');
  await world.runner.run();
  assert.ok(BigInt(book().holdings.ETH!.amount) < calmHeld * 6n / 5n, 'sells down to its part');
  assert.match(world.runner.state(id).history[0]!.text, /^Papier-Verkauf: ETH/);
  // the same risk again changes nothing
  const entries = world.runner.state(id).history.length;
  world.runner.setRisk(id, 'calm');
  assert.equal(world.runner.state(id).history.length, entries);
  assert.throws(() => world.runner.setRisk('gone', 'calm'), /gibt es nicht mehr/);
});

test('bot runner: a switched risk wins over a look that is still loading, and the emergency stop stays on', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, risk: 'calm' })]);
  world.daily.set('ETH', wildTo(1301, 3000));
  const id = 'bot-portfolio-1';
  // the user taps "Normal" while the candles come in: what was asked for with "Ruhig" is not used
  const calls = world.api as unknown as { push(...items: unknown[]): number };
  const push = calls.push.bind(calls);
  let tapped = false;
  calls.push = (...items) => {
    if (!tapped && /metaAndAssetCtxs/.test(JSON.stringify(items))) {
      tapped = true;
      world.runner.setRisk(id, 'normal');
    }
    return push(...items);
  };
  await world.runner.run();
  const state = world.runner.state(id);
  assert.ok(tapped);
  assert.equal(state.portfolio!.signals, undefined, 'nothing worked out with the old risk');
  assert.deepEqual(state.portfolio!.holdings, {});
  assert.equal(state.nextAt, undefined);
  assert.equal(world.messages.length, 0, 'no message about it');
  await world.runner.run();
  assert.equal(world.runner.state(id).portfolio!.signals![0]!.weight, 1);
  assert.ok(world.runner.state(id).portfolio!.holdings.ETH, 'the next look buys with the new one');
  // stopped by the emergency stop: the risk changes, the stop stays until the user allows it again
  world.runner.state(id).portfolio!.halted = 'Das Kapital liegt 36 % unter seinem Höchststand.';
  world.runner.setRisk(id, 'calm');
  assert.equal((world.settings.bots![0] as PortfolioBot).risk, 'calm');
  assert.match(world.runner.state(id).portfolio!.halted!, /36 %/);
  // saving in the form allows it again, as before
  world.runner.update({ ...(world.settings.bots![0] as PortfolioBot) });
  assert.equal(world.runner.state(id).portfolio!.halted, undefined);
});

test('bot runner: with leverage the normal risk goes back to 1×, and an older review gets both risks', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 2, shorts: true, chains: [], maxDrawdownPercent: 60 })]);
  world.daily.set('ETH', wildTo(1301, 3000));
  const id = 'bot-portfolio-1';
  await world.runner.run();
  const book = () => world.runner.state(id).portfolio!;
  assert.ok(book().risks!.normal && book().risks!.calm);
  assert.equal(book().review!.perps!.leverage, 2);
  const shares = world.runner.riskShares(id)!;
  assert.ok(Math.abs(shares.normal - 1) < 1e-9, `normal with 1×: ${shares.normal}`);
  assert.ok(Math.abs(shares.calm - 2 * book().signals![0]!.weight) < 1e-4);
  world.runner.setRisk(id, 'normal');
  const bot = world.settings.bots![0] as PortfolioBot;
  assert.deepEqual([bot.risk, bot.leverage], ['normal', 1]);
  // calm was worked out with 2×: both are worked out again with 1×
  assert.equal(book().risks, undefined);
  assert.match(world.runner.state(id).history[0]!.text, /^Risiko „Normal“ statt „Ruhig“, Hebel 1× statt 2×: /);
  await world.runner.run();
  assert.equal(book().review!.perps!.leverage, 1);
  assert.ok(book().risks!.calm);
  world.runner.setRisk(id, 'calm');
  assert.equal((world.settings.bots![0] as PortfolioBot).leverage, 1, 'more leverage only by hand');
  await world.runner.run();
  // a review of an older app: without both risks it is worked out once more, then not again
  book().risks = undefined;
  world.runner.state(id).retryAt = undefined;
  const asked = world.api.length;
  await world.runner.run();
  assert.ok(book().risks?.normal);
  const once = world.api.length;
  assert.ok(once > asked);
  world.runner.state(id).retryAt = undefined;
  await world.runner.run();
  assert.ok(world.api.slice(once).every((request) => !/candleSnapshot/.test(request.body ?? '')), 'no candles again');
});

test('bot runner: the portfolio trader parks its free money in a vault, takes it out for a buy and books the interest', async () => {
  const world = makeWorld([portfolioBot({ parkCash: true })]);
  world.finderVaults = [
    { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true },
    // too small for the free money
    { id: 'vault-small', name: 'Small USDC', protocol: 'Euler', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 400_000, apy: 9, apyBase: 9, apyMean30d: 9, days: 300, deposit: true },
  ];
  // ETH falls: nothing to buy, the budget is parked
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.equal(world.sent.length, 0);
  assert.equal(world.vault.assets, parseUnits('500', 6));
  assert.equal(book.cash?.name, 'Steak USDC');
  assert.equal(book.cash?.inUsd, 500);
  assert.ok(world.history.some((entry) => /freies Geld in Steak USDC geparkt/.test(entry.title)));
  // the vault earns 5 USDC; the capital counts it at once
  world.vault.assets += parseUnits('5', 6);
  state.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.equityUsd, 505);
  // a day later ETH jumped above its averages: first the money comes out of the vault (with the interest as profit),
  // then the buy
  now = START + DAY;
  world.daily.set('ETH', [...dailyTo(500, 3000, -0.003), ...dailyTo(1, 30000, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  await world.runner.run();
  const out = world.runner.state('bot-portfolio-1');
  assert.equal(world.sent.length, 0, 'out of the vault first');
  assert.equal(world.vault.assets, 0n);
  assert.equal(out.portfolio!.cash, undefined);
  assert.ok(Math.abs(out.portfolio!.interestUsd! - 5) < 1e-9);
  assert.ok(Math.abs(out.capitalUsd! - 505) < 1e-9);
  assert.ok(out.history.some((entry) => /aus Steak USDC geholt \(für den Kauf von ETH\) · Zinsen \+5/.test(entry.text)));
  out.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 505);
});

test('bot runner: the yield optimizer leaves the free money of a portfolio trader with real money', async () => {
  const yieldBot = {
    id: 'bot-yield-1',
    kind: 'yield',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    token: USDC,
    keep: '0',
    minAdvantage: 1,
    minTvlUsd: 1_000_000,
    withRewards: false,
    maxTradeUsd: 5000,
    maxDayUsd: 10000,
    slippagePercent: 0.5,
    createdAt: START,
  } as BotSettings;
  // the portfolio trader first (its book exists when the optimizer looks), parking switched off
  const world = makeWorld([portfolioBot({ parkCash: false }), yieldBot]);
  world.finderVaults = [
    { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true },
  ];
  // ETH falls: the portfolio trader buys nothing, its 500 $ stay free in the wallet
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio?.paper, false);
  // "0" in „Bleibt im Wallet“ keeps nothing (it failed at each run before 1.30.0)
  assert.equal(world.vault.assets, parseUnits('500', 6), 'only what is not the portfolio trader\'s');
  assert.equal(world.balances.get(USDC.toLowerCase()), parseUnits('500', 6));
});

test('Portfolio-Trader: Der Plan nennt die nächsten Käufe und Verkäufe mit Kurs, und was zu klein ist, steht dabei', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, coins: ['BTC', 'ETH'] })]);
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  world.daily.set('BTC', dailyTo(500, 60_000, 0.003));
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const bot = world.runner.find('bot-portfolio-1') as PortfolioBot;
  const plan = portfolioPlan(bot, state, 'morgen 01:01')!;
  const line = (label: string) => plan.lines.find((entry) => entry.label.startsWith(label))?.items.join('|') ?? '';
  assert.match(plan.now, /^Meist abwarten: 1 von 2 Coins sind im Abwärtstrend/);
  // ETH below all three averages: a third of its share from the first one on
  assert.match(line('Kauft'), /^ETH über etwa 3\.\d+ \$ \(\+[\d,]+ %\): für \d+ \$$/);
  assert.match(line('Verkauft'), /^BTC unter etwa 5\d\.\d+ \$ \(−[\d,]+ %\): einen Teil$/);
  assert.match(line('Bis dahin'), /\$ liegen in Dollar ohne Zinsen/);
  // from there on it buys: the day after closes a little above the level of the plan
  const eth = state.portfolio!.signals!.find((signal) => signal.coin === 'ETH')!;
  assert.equal(eth.up, 0);
  for (const [factor, up] of [[0.999, 0], [1.001, 1]] as const) {
    const again = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, coins: ['BTC', 'ETH'] })]);
    again.daily.set('BTC', world.daily.get('BTC')!);
    const rows = world.daily.get('ETH')!;
    const c = eth.next! * factor;
    again.daily.set('ETH', [...rows, { t: rows.at(-1)!.t + DAY, o: c, h: c, l: c, c, v: 1 }]);
    now = START + DAY;
    await again.runner.run();
    const signal = again.runner.state('bot-portfolio-1').portfolio!.signals!.find((entry) => entry.coin === 'ETH')!;
    assert.equal(signal.up, up, `${factor}`);
    now = START;
  }

  // a budget too small for the coin's part: the note says why nothing is bought
  const small = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 9, coins: ['BTC'] })]);
  small.daily.set('BTC', dailyTo(500, 60_000, 0.003));
  await small.runner.run();
  assert.match(small.runner.state('bot-portfolio-1').note!, /noch nichts gekauft · Regel will 1 von 1 Coin · BTC ausgelassen: Anteil unter 10,00 \$/);

  // signals from before 2.1.1 without a plan: worked out at the next look, not only after the next close
  for (const signal of state.portfolio!.signals!) {
    delete signal.next;
    delete signal.lose;
  }
  state.retryAt = undefined;
  now += 60_000;
  await world.runner.run();
  assert.ok(world.runner.state('bot-portfolio-1').portfolio!.signals!.every((signal) => signal.next !== undefined || signal.lose !== undefined));
});

test('bot runner: no bot puts money into a vault that keeps a part of it, and more never follows into one it lies in', async () => {
  const yieldBot = { id: 'bot-yield-1', kind: 'yield', enabled: true, mode: 'auto', chainId: '8453', token: USDC, keep: '0', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false, maxTradeUsd: 5000, maxDayUsd: 10000, slippagePercent: 0.5, createdAt: START } as BotSettings;
  const vault = { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true };
  const dear = { deposit: 0.003, withdraw: 0.012 };
  for (const bot of [yieldBot, portfolioBot({ parkCash: true })]) {
    const world = makeWorld([bot]);
    world.finderVaults = [vault];
    world.vaultCost = dear;
    world.daily.set('ETH', dailyTo(500, 3000, -0.003));
    await world.runner.run();
    const state = world.runner.state(bot.id);
    assert.equal(world.vault.assets, 0n, bot.kind);
    assert.ok(state.skip?.['vault-steak'], bot.kind);
    assert.match(JSON.stringify(world.log), /übersprungen: Der Vault behält 0,3\s% beim Einzahlen und 1,2\s% beim Abheben, das ist erst nach etwa 4 Monaten verdient/, bot.kind);
  }

  // on paper it does not earn the rate of a vault it would leave alone; after the day the vault is looked at again
  const paper = makeWorld([portfolioBot({ mode: 'test', parkCash: true })]);
  paper.finderVaults = [vault];
  paper.vaultCost = dear;
  paper.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await paper.runner.run();
  assert.equal(paper.runner.state('bot-portfolio-1').portfolio!.cash, undefined);
  paper.vaultCost = undefined;
  now += DAY + 60_000;
  await paper.runner.run();
  assert.equal(paper.runner.state('bot-portfolio-1').portfolio!.cash?.apy, 5, 'die Frist ist vorbei');
  now = START;

  // the money lies there already (the app did not know the fee before): it stays, nothing more goes in
  const world = makeWorld([yieldBot]);
  world.finderVaults = [vault];
  await world.runner.run();
  const parked = world.vault.assets;
  assert.ok(parked > 0n);
  world.vaultCost = dear;
  world.balances.set(USDC.toLowerCase(), parseUnits('700', 6));
  const state = world.runner.state('bot-yield-1');
  state.nextAt = undefined;
  state.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.vault.assets, parked);
  assert.equal(world.withdrawals.length, 0);
  assert.match(state.note ?? '', /Freies Geld bleibt im Wallet\. Der Vault behält/);
  assert.equal(state.skip?.['vault-steak'], undefined);
});

test('bot runner: the portfolio trader takes its money out of the vault when parking is switched off, and earns on paper in the test mode', async () => {
  const vault = { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true };
  const world = makeWorld([portfolioBot({ parkCash: true })]);
  world.finderVaults = [vault];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  assert.equal(world.vault.assets, parseUnits('500', 6));
  (world.settings.bots![0] as PortfolioBot).parkCash = false;
  world.vault.assets += parseUnits('2', 6);
  const state = world.runner.state('bot-portfolio-1');
  state.retryAt = undefined;
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  assert.equal(world.vault.assets, 0n);
  assert.equal(after.portfolio!.cash, undefined);
  assert.ok(after.history.some((entry) => /Zinsen auf freies Geld ausgeschaltet/.test(entry.text)));
  assert.equal(world.balances.get(USDC.toLowerCase()), parseUnits('1002', 6));

  // on paper: the free money earns the best vault's rate, nothing is sent
  const paper = makeWorld([portfolioBot({ mode: 'test', parkCash: true, budgetUsd: 1000 })]);
  paper.finderVaults = [vault];
  paper.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await paper.runner.run();
  const book = paper.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(book.cash?.paper, true);
  assert.equal(book.cash?.apy, 5);
  book.cash!.at -= 365 * DAY;
  paper.runner.state('bot-portfolio-1').retryAt = undefined;
  await paper.runner.run();
  const earned = paper.runner.state('bot-portfolio-1');
  assert.ok(Math.abs(earned.portfolio!.interestUsd! - 50) < 0.01, `${earned.portfolio!.interestUsd}`);
  assert.ok(Math.abs(earned.capitalUsd! - 1050) < 0.01);
  assert.equal(paper.vault.assets, 0n);
});

const STEAK_VAULT = {
  id: 'vault-steak',
  name: 'Steak USDC',
  protocol: 'Morpho',
  project: 'morpho-blue',
  chainId: '8453',
  asset: USDC,
  assetSymbol: 'USDC',
  group: 'stable',
  tvlUsd: 20_000_000,
  apy: 5,
  apyBase: 5,
  apyMean30d: 5,
  days: 300,
  deposit: true,
};

function yieldOptimizer(patch: Record<string, unknown> = {}): BotSettings {
  return {
    id: 'bot-yield-1',
    kind: 'yield',
    enabled: true,
    mode: 'auto',
    chainId: '8453',
    token: USDC,
    keep: '0',
    minAdvantage: 1,
    minTvlUsd: 1_000_000,
    withRewards: false,
    maxTradeUsd: 5000,
    maxDayUsd: 10000,
    slippagePercent: 0.5,
    createdAt: START,
    ...patch,
  } as BotSettings;
}

test('bot runner: the portfolio trader and the yield optimizer share a vault, each counts and takes out only its own shares', async () => {
  const world = makeWorld([portfolioBot({ parkCash: true }), yieldOptimizer()]);
  world.finderVaults = [STEAK_VAULT];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  // the user's own deposit of 200 USDC lies in the same vault already
  world.vault = { shares: parseUnits('200', 6), assets: parseUnits('200', 6) };
  await world.runner.run();
  // the portfolio trader parks its 500, the optimizer the other 500 of the wallet
  assert.equal(world.vault.assets, parseUnits('1200', 6));
  const cash = world.runner.state('bot-portfolio-1').portfolio!.cash!;
  assert.equal(cash.shares, parseUnits('500', 6).toString());
  assert.equal(world.runner.state('bot-yield-1').vault?.shares, parseUnits('500', 6).toString());
  // the vault earns 1 % on everything: each bot counts the interest of its own shares only
  world.vault.assets = parseUnits('1212', 6);
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.cash!.valueUsd, 505);
  // switched off: the portfolio trader takes out its 500 shares (505 USDC), the others stay in the vault
  world.runner.setParkCash('bot-portfolio-1', false);
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.cash, undefined);
  assert.equal(world.withdrawals.at(-1)?.own, parseUnits('500', 6));
  assert.equal(world.vault.shares, parseUnits('700', 6));
  assert.equal(world.vault.assets, parseUnits('707', 6));
  assert.ok(Math.abs(world.runner.state('bot-portfolio-1').portfolio!.interestUsd! - 5) < 1e-9);
  // the optimizer still has its own 500 shares, and does not park the portfolio trader's 505 USDC now in the wallet
  assert.equal(world.runner.state('bot-yield-1').vault?.shares, parseUnits('500', 6).toString());
  assert.equal(world.balances.get(USDC.toLowerCase()), parseUnits('505', 6));
});

test('bot runner: a vault book of 1.30.0 without shares counts what it put in; the user\'s deposit stays in the vault', async () => {
  const world = makeWorld([portfolioBot({ parkCash: true })]);
  world.finderVaults = [STEAK_VAULT];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(book.cash?.inUsd, 500);
  // a book of 1.30.0: no shares; the user put 300 USDC into the same vault by hand, the vault price is 1.02 now
  book.cash!.shares = undefined;
  world.vault = { shares: parseUnits('800', 6), assets: parseUnits('816', 6) };
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  await world.runner.run();
  const known = world.runner.state('bot-portfolio-1').portfolio!.cash!;
  // 500 $ put in at the price now: 490.19… shares, worth 500 $ (the interest before is not known)
  assert.equal(known.shares, ((parseUnits('500', 6) * parseUnits('800', 6)) / parseUnits('816', 6)).toString());
  assert.equal(known.valueUsd, 500);
  world.runner.setParkCash('bot-portfolio-1', false);
  await world.runner.run();
  assert.ok(world.vault.assets >= parseUnits('315.99', 6), `the user's deposit stays (${formatUnits(world.vault.assets, 6)})`);
});

test('bot runner: the free money of a portfolio trader is kept from a savings plan and the gas guard too', async () => {
  // the portfolio trader buys nothing (ETH falls): 500 of the 1000 USDC are its free money
  const plan = dca({ amount: '600', maxTradeUsd: 1000, maxDayUsd: 2000 });
  const world = makeWorld([portfolioBot({ parkCash: false }), plan]);
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.match(world.runner.state('bot-dca-1').note ?? '', /Zu wenig USDC für den Kauf \(500 von 600\)/);
  // without the portfolio trader the same plan buys
  const alone = makeWorld([dca({ amount: '600', maxTradeUsd: 1000, maxDayUsd: 2000 })]);
  await alone.runner.run();
  assert.equal(alone.sent.length, 1);
  // the gas guard: only 100 USDC beside the portfolio trader's 500, the top-up of 15 $ still works, 600 would not
  const gas = makeWorld([portfolioBot({ parkCash: false }), { ...dca(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 5, targetUsd: 20, maxTradeUsd: 25, maxDayUsd: 60 } as BotSettings]);
  gas.daily.set('ETH', dailyTo(500, 3000, -0.003));
  gas.balances.set(USDC.toLowerCase(), parseUnits('510', 6));
  gas.balances.set('native', parseUnits('0.001', 18));
  await gas.runner.run();
  assert.equal(gas.sent.length, 0, 'the 10 USDC beside the free money are not enough for 17 $ of gas');
  assert.match(gas.runner.state('bot-gas-1').note ?? '', /kein Stablecoin/);
});

test('bot runner: the yield optimizer books what it put in, the value and the rate; a switch carries the interest', async () => {
  const world = makeWorld([yieldOptimizer()]);
  world.finderVaults = [STEAK_VAULT];
  await world.runner.run();
  const parked = world.runner.state('bot-yield-1').vault!;
  assert.equal(parked.inUsd, 1000);
  assert.equal(parked.valueUsd, 1000);
  assert.equal(parked.apy, 5);
  // the vault earns 10 USDC: the next look sees the value
  world.vault.assets += parseUnits('10', 6);
  world.runner.state('bot-yield-1').nextAt = undefined;
  await world.runner.run();
  assert.equal(world.runner.state('bot-yield-1').vault!.valueUsd, 1010);
  assert.equal(world.runner.state('bot-yield-1').vault!.inUsd, 1000);
  // a better vault for a day: the bot moves, the 10 $ of interest stay in its sum
  world.finderVaults = [STEAK_VAULT, { ...STEAK_VAULT, id: 'vault-better', name: 'Better USDC', protocol: 'Euler', apy: 9, apyBase: 9, apyMean30d: 9 }];
  world.runner.state('bot-yield-1').nextAt = undefined;
  await world.runner.run();
  assert.equal(world.runner.state('bot-yield-1').vault!.id, 'vault-steak', 'waits a day first');
  now += DAY + 60_000;
  world.runner.state('bot-yield-1').nextAt = undefined;
  await world.runner.run();
  const moved = world.runner.state('bot-yield-1').vault!;
  assert.equal(moved.id, 'vault-better');
  assert.equal(moved.inUsd, 1010);
  assert.equal(moved.valueUsd, 1010);
  assert.equal(moved.apy, 9);
  assert.equal(moved.earnedUsd, 10);

  // a vault of an older app: no dollars put in known; the value counts as put in when more comes
  const old = makeWorld([yieldOptimizer()]);
  old.finderVaults = [STEAK_VAULT];
  old.vault = { shares: parseUnits('400', 6), assets: parseUnits('404', 6) };
  old.balances.set(USDC.toLowerCase(), parseUnits('100', 6));
  old.runner.state('bot-yield-1').vault = { id: 'vault-steak', address: '0x00000000000000000000000000000000000057ea', name: 'Steak USDC', protocol: 'Morpho' };
  await old.runner.run();
  const known = old.runner.state('bot-yield-1').vault!;
  // its 400 shares (the whole wallet's before 1.30.1) and those of the 100 USDC it put in now
  assert.equal(known.shares, (parseUnits('400', 6) + (parseUnits('100', 6) * parseUnits('400', 6)) / parseUnits('404', 6)).toString());
  assert.equal(known.inUsd, 504);
  assert.equal(known.valueUsd, 504);
  assert.equal(known.earnedUsd, undefined);
});

test('bot runner: the yield optimizer moves a parked sum above the limit of an action whole; idle money comes along only within the limits', async () => {
  const world = makeWorld([yieldOptimizer({ maxTradeUsd: 300, maxDayUsd: 600 })]);
  world.finderVaults = [STEAK_VAULT];
  // 2.000 USDC parked over the days before, 1.000 USDC new in the wallet
  world.vault = { shares: parseUnits('2000', 6), assets: parseUnits('2000', 6) };
  world.balances.set(USDC.toLowerCase(), parseUnits('1000', 6));
  world.runner.state('bot-yield-1').vault = { id: 'vault-steak', address: '0x00000000000000000000000000000000000057ea', name: 'Steak USDC', protocol: 'Morpho', shares: parseUnits('2000', 6).toString(), inUsd: 2000 };
  world.runner.state('bot-yield-1').dayUsd = 0;
  world.finderVaults = [STEAK_VAULT, { ...STEAK_VAULT, id: 'vault-better', name: 'Better USDC', protocol: 'Euler', apy: 9, apyBase: 9, apyMean30d: 9 }];
  await world.runner.run();
  // the idle money goes into the vault of now meanwhile, and the day of waiting for the better one goes on
  assert.equal(world.runner.state('bot-yield-1').betterId, 'vault-better');
  now += DAY + 60_000;
  world.runner.state('bot-yield-1').nextAt = undefined;
  await world.runner.run();
  const moved = world.runner.state('bot-yield-1');
  assert.equal(moved.vault!.id, 'vault-better', moved.note);
  // all of the 2.299,7 parked by then moves whole; of the idle 700 only the 300 of an action (cut a little below it)
  const inVault = usdc(world.vault.assets);
  assert.ok(inVault > 2599 && inVault <= 2600, String(inVault));
  assert.ok(usdc(world.balances.get(USDC.toLowerCase())!) >= 400);
});

test('bot runner: interest on free money is switched on and off by the user; the note says so', async () => {
  const world = makeWorld([portfolioBot()]);
  world.finderVaults = [STEAK_VAULT];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  // off by default: nothing goes into the vault
  assert.equal(world.vault.assets, 0n);
  world.runner.setParkCash('bot-portfolio-1', true);
  assert.equal((world.settings.bots![0] as PortfolioBot).parkCash, true);
  assert.ok(world.runner.state('bot-portfolio-1').history.some((entry) => /Zinsen auf freies Geld erlaubt/.test(entry.text)));
  await world.runner.run();
  assert.equal(world.vault.assets, parseUnits('500', 6));
  assert.throws(() => world.runner.setParkCash('bot-missing', true), /gibt es nicht mehr/);
});

test('bot runner: the portfolio trader buys with real money, keeps it from other bots and stops everything at the kill switch', async () => {
  const world = makeWorld([portfolioBot()]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.symbolIn, 'USDC');
  assert.equal(world.sent[0]!.symbolOut, 'WETH');
  assert.equal(usdc(world.sent[0]!.amountIn), 500);
  const state = world.runner.state('bot-portfolio-1');
  const holding = state.portfolio!.holdings.ETH!;
  assert.equal(holding.chainId, '8453');
  assert.equal(holding.token, WETH);
  assert.ok(holding.usd >= 500);
  // the rule is content: a pass later nothing is sent
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  // ETH halves: the kill switch sells all of it, even above the gas limit
  world.prices.set(WETH.toLowerCase(), 1500);
  state.retryAt = undefined;
  await world.runner.run();
  const halted = world.runner.state('bot-portfolio-1');
  assert.match(halted.portfolio!.halted ?? '', /unter seinem Höchststand/);
  assert.equal(world.sent.length, 2);
  assert.equal(world.sent[1]!.symbolIn, 'WETH');
  assert.equal(halted.portfolio!.holdings.ETH, undefined);
  assert.ok(halted.profitUsd! < -200, `profit ${halted.profitUsd}`);
  assert.ok(world.messages.some((text) => /Not-Stopp/.test(text)));
  // no buying after the stop until the user allows it again
  world.prices.set(WETH.toLowerCase(), 3000);
  halted.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  world.runner.resumeLive('bot-portfolio-1');
  await world.runner.run();
  assert.equal(world.sent.length, 3);
  assert.equal(world.sent[2]!.symbolOut, 'WETH');
});

test('bot runner: the portfolio trader brings stablecoins over Relay to a coin\'s chain that has none', async () => {
  const world = makeWorld([portfolioBot({ coins: ['ARB'], chains: ['8453', '42161'] })]);
  world.prices.set(ARB.toLowerCase(), 0.5);
  world.daily.set('ARB', dailyTo(500, 0.5, 0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.equal(world.bridged.length, 1);
  const input = world.bridged[0]!;
  assert.equal(input.from.chainId, '8453');
  assert.equal(input.from.symbol, 'USDC');
  assert.equal(input.to.chainId, '42161');
  assert.ok(Number(input.amount) > 500 && Number(input.amount) < 510, input.amount);
  const state = world.runner.state('bot-portfolio-1');
  assert.equal(state.portfolio!.bridge?.toChain, '42161');
  assert.ok(world.history.some((entry) => entry.kind === 'bridge'));
  assert.deepEqual(world.calmAsked, ['8453>42161']);
  // while the money is on its way it does not bridge again
  state.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.bridged.length, 1);
  assert.match(world.runner.state('bot-portfolio-1').portfolio!.blocked?.ARB ?? '', /unterwegs/);
});

test('bot runner: while Relay has many chains switched off the portfolio trader sends nothing over it, waits and stays on', async () => {
  const world = makeWorld([portfolioBot({ coins: ['ARB'], chains: ['8453', '42161'] })]);
  world.prices.set(ARB.toLowerCase(), 0.5);
  world.daily.set('ARB', dailyTo(500, 0.5, 0.003));
  world.relayTrouble = unanswered('Relay hat gerade 7 Chains abgeschaltet (Base, Ethereum …).');
  const state = world.runner.state('bot-portfolio-1');
  for (let look = 0; look < 7; look++) {
    state.retryAt = undefined;
    await world.runner.run();
    now += 3_600_000;
  }
  assert.equal(world.bridged.length, 0, 'not even asked for a price');
  assert.equal(state.failures ?? 0, 0);
  assert.equal(world.settings.bots![0]!.enabled, true, 'not switched off for it');
  world.relayTrouble = undefined;
  state.retryAt = undefined;
  state.nextAt = undefined;
  await world.runner.run();
  assert.equal(world.bridged.length, 1, 'goes on by itself');
});

test('bot runner: the portfolio trader\'s kill switch sells even after the actions of the day', async () => {
  const world = makeWorld([portfolioBot()]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 1, 'bought ETH');
  const state = world.runner.state('bot-portfolio-1');
  // a busy day: all its actions are used up; then ETH halves
  state.dayActions = 24;
  world.prices.set(WETH.toLowerCase(), 1500);
  state.retryAt = undefined;
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  assert.ok(after.portfolio!.halted, 'kill switch');
  assert.equal(world.sent.length, 2, 'sold despite the 24 actions of the day');
  assert.equal(world.sent[1]!.symbolIn, 'WETH');
  assert.equal(after.portfolio!.holdings.ETH, undefined);
});

test('bot runner: a coin the portfolio trader cannot buy leaves the others, and the card says why', async () => {
  // cbBTC is no token of this world: the bot cannot even look at it; ETH is bought all the same
  const world = makeWorld([portfolioBot({ coins: ['BTC', 'ETH'], budgetUsd: 600 })]);
  world.daily.set('BTC', dailyTo(500, 90000, 0.003));
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.symbolOut, 'WETH');
  assert.match(book.blocked?.BTC ?? '', /kein Token/);
  assert.ok(book.holdings.ETH);
  assert.equal(world.runner.state('bot-portfolio-1').failures ?? 0, 0, 'no failure while another coin could be bought');
});

test('bot runner: the portfolio trader takes the money for all buys out of its vault at once', async () => {
  const world = makeWorld([portfolioBot({ parkCash: true, coins: ['ETH', 'AERO'] })]);
  world.prices.set(AERO.toLowerCase(), 1);
  world.balances.set(AERO.toLowerCase(), 0n);
  world.finderVaults = [
    { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true },
  ];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  world.daily.set('AERO', dailyTo(500, 1, -0.003));
  await world.runner.run();
  assert.equal(world.vault.assets, parseUnits('500', 6), 'parked');
  // both jump above their averages: one withdrawal for both buys, then the two buys
  now = START + DAY;
  world.daily.set('ETH', [...dailyTo(500, 3000, -0.003), ...dailyTo(1, 30000, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  world.daily.set('AERO', [...dailyTo(500, 1, -0.003), ...dailyTo(1, 10, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  for (let pass = 0; pass < 4; pass++) {
    world.runner.state('bot-portfolio-1').retryAt = undefined;
    await world.runner.run();
  }
  assert.equal(world.withdrawals.length, 1, 'out of the vault once');
  assert.ok(world.runner.state('bot-portfolio-1').history.some((entry) => /\(für den Kauf von (ETH, AERO|AERO, ETH)\)/.test(entry.text)));
  assert.equal(world.sent.length, 2);
  assert.deepEqual(world.sent.map((plan) => plan.symbolOut).sort(), ['AERO', 'WETH']);
});

test('bot runner: coins sold by hand leave the portfolio trader\'s book as a withdrawal, not as a loss', async () => {
  const world = makeWorld([portfolioBot()]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  // only the bot's WETH in the wallet
  world.balances.set(WETH.toLowerCase(), 0n);
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const held = BigInt(state.portfolio!.holdings.ETH!.amount);
  assert.ok(held > 0n);
  const capital = state.capitalUsd ?? 500;
  // the user sells half of it by hand; a node that lags would show the same once: the book waits a minute
  world.balances.set(WETH.toLowerCase(), held / 2n);
  state.retryAt = undefined;
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.holdings.ETH!.amount, held.toString(), 'not at the first look');
  now += 61_000;
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  const book = after.portfolio!;
  assert.equal(book.holdings.ETH!.amount, (held / 2n).toString(), 'what the wallet still holds');
  assert.ok(Math.abs(book.withdrawnUsd! - 250) < 2, `withdrawn ${book.withdrawnUsd}`);
  assert.equal(book.halted, undefined, 'no kill switch for coins taken out');
  // the capital is lower by the cost of the half, the free money is as it was
  assert.ok(Math.abs(after.capitalUsd! - (capital - 250)) < 2, `capital ${after.capitalUsd}`);
  assert.ok(after.history.some((entry) => /liegen nur noch .* im Wallet/.test(entry.text)));
  assert.equal(world.sent.length, 1, 'no buy for the half that went');
});

test('bot runner: the portfolio trader names coins Hyperliquid has no candles of and reviews again after a month', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', coins: ['ETH', 'WLFI'], budgetUsd: 1000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.deepEqual(book.noData, ['WLFI']);
  assert.ok(state.history.some((entry) => /Hyperliquid liefert für WLFI keine Tageskerzen/.test(entry.text)));
  // it does not ask again every few minutes: the next look is after the next daily close
  assert.ok(state.nextAt! > START + 12 * 3_600_000, 'next daily close');
  const firstReview = book.review!.to;
  // a month later the review is worked out again over the newer days
  now = START + 31 * DAY;
  world.daily.set('ETH', dailyTo(531, 3000 * 1.003 ** 31, 0.003).map((c) => ({ ...c, t: c.t + 31 * DAY })));
  state.retryAt = undefined;
  await world.runner.run();
  assert.ok(world.runner.state('bot-portfolio-1').portfolio!.review!.to > firstReview);
});

/** The card's view of a portfolio trader's money in the wallet, once worked out anew. */
async function walletView(runner: BotRunner, id: string): Promise<NonNullable<ReturnType<BotRunner['portfolioWallet']>>> {
  for (let i = 0; i < 200; i++) {
    const view = runner.portfolioWallet(id);
    if (view && view.at > 0) return view;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('no view of the wallet');
}

test('bot runner: the portfolio trader keeps its free money in the stablecoin chosen as its source and shows it', async () => {
  const world = makeWorld([portfolioBot({ parkCash: false, source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  const view = world.runner.portfolioWallet('bot-portfolio-1')!;
  assert.deepEqual(view.parts, [{ chainId: '8453', address: USDC, symbol: 'USDC', amount: 500 }]);
  assert.equal(view.wantedUsd, 500);
  assert.equal(view.missingUsd, 0);
  // the wallet's list names it
  const kept = world.runner.walletReserved('8453', USDC, 6);
  assert.equal(kept.amount, parseUnits('500', 6));
  assert.deepEqual(kept.bots, ['Portfolio-Trader']);
  assert.equal(world.runner.walletReserved('8453', WETH, 18).amount, 0n);
  // a budget larger than the wallet: what is missing shows
  const short = makeWorld([portfolioBot({ parkCash: false, budgetUsd: 1500, source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  short.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await short.runner.run();
  const lacking = short.runner.portfolioWallet('bot-portfolio-1')!;
  assert.equal(lacking.parts[0]!.amount, 1000);
  assert.equal(lacking.missingUsd, 500);
  // in the test mode nothing is kept
  const paper = makeWorld([portfolioBot({ mode: 'test', source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  paper.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await paper.runner.run();
  assert.equal(paper.runner.walletReserved('8453', USDC, 6).amount, 0n);
});

test('bot runner: the free money of a portfolio trader is worked out once a minute for the page, never in a circle', async () => {
  const world = makeWorld([portfolioBot({ parkCash: false, source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  // the page asks at every drawing, and is drawn whenever something changed
  let drawn = 0;
  const draw = () => {
    if (++drawn < 100) world.runner.walletReserved('8453', USDC, 6);
  };
  world.changed = draw;
  const settled = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    const count = drawn;
    drawn = 0;
    return count;
  };
  draw();
  assert.equal(await settled(), 1, 'just worked out');
  // the bot rests for minutes: its last pass counts no longer (up to 2.1.1 this went round without end)
  for (let i = 0; i < 3; i++) {
    now += 61_000;
    draw();
    assert.equal(await settled(), 2, 'asked once, drawn once more');
    assert.equal(world.runner.portfolioWallet('bot-portfolio-1')!.at, now);
  }
  // the wallet does not answer: asked again after a while, not with every drawing
  now += 61_000;
  world.balancesFail = true;
  draw();
  assert.equal(await settled(), 2);
  draw();
  assert.equal(await settled(), 1, 'not yet');
  assert.equal(world.runner.walletReserved('8453', USDC, 6).amount, parseUnits('500', 6), 'the last amount stays');
  world.balancesFail = false;
  now += 16_000;
  draw();
  assert.equal(await settled(), 2);
  assert.equal(world.runner.portfolioWallet('bot-portfolio-1')!.at, now);
});

test('bot runner: with a source the portfolio trader pays only with its own money, never with other stablecoins of the wallet', async () => {
  // its money is to come from USDC on Arbitrum, where the wallet holds none: the 1000 USDC on Base are not its
  const world = makeWorld([portfolioBot({ chains: ['8453', '42161'], source: { chainId: '42161', token: ARB_USDC, symbol: 'USDC' } })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await world.runner.run();
  assert.equal(world.sent.length, 0);
  assert.equal(world.bridged.length, 0);
  assert.match(world.runner.state('bot-portfolio-1').portfolio!.blocked?.ETH ?? '', /für den Bot liegen im Wallet keine 10,00 \$ USDC auf Arbitrum/);
  assert.equal(world.runner.portfolioWallet('bot-portfolio-1')!.missingUsd, 500);
  // the same bot with USDC on Base as its source buys there
  const base = makeWorld([portfolioBot({ chains: ['8453', '42161'], source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  base.daily.set('ETH', dailyTo(500, 3000, 0.003));
  await base.runner.run();
  assert.equal(base.sent.length, 1);
  assert.equal(usdc(base.sent[0]!.amountIn), 500);
});

test('bot runner: money the portfolio trader bridged stays its own on the other chain, and buys take it from there first', async () => {
  const world = makeWorld([portfolioBot({ coins: ['ARB'], chains: ['8453', '42161'], source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  world.prices.set(ARB.toLowerCase(), 0.5);
  world.prices.set(ARB_USDC.toLowerCase(), 1);
  world.daily.set('ARB', dailyTo(500, 0.5, 0.003));
  await world.runner.run();
  assert.equal(world.bridged.length, 1);
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  const sent = Number(world.bridged[0]!.amount);
  assert.ok(Math.abs(book.spots![`42161:${ARB_USDC.toLowerCase()}`]! - sent) < 0.01, JSON.stringify(book.spots));
  // the money arrives (the test wallet keeps balances by token): kept on Arbitrum first, the rest on Base
  world.balances.set(USDC.toLowerCase(), world.balances.get(USDC.toLowerCase())! - parseUnits(world.bridged[0]!.amount, 6));
  world.balances.set(ARB_USDC.toLowerCase(), parseUnits(world.bridged[0]!.amount, 6));
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  now += 21 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1, 'bought ARB with the bridged USDC');
  assert.equal(world.sent[0]!.symbolIn, 'USDC');
  const after = world.runner.state('bot-portfolio-1').portfolio!;
  assert.ok(after.holdings.ARB);
  // what it bought there is booked off the money it had there
  const left = after.spots?.[`42161:${ARB_USDC.toLowerCase()}`] ?? 0;
  assert.ok(left < sent - 400, `left ${left}`);
});

test('bot runner: the portfolio trader parks from 10 $ of free money, and says why not below', async () => {
  // 40 $ (the old minimum was 50 $): a month of interest pays three times the gas
  const world = makeWorld([portfolioBot({ parkCash: true, budgetUsd: 40, source: { chainId: '8453', token: USDC, symbol: 'USDC' } })]);
  world.finderVaults = [STEAK_VAULT];
  world.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await world.runner.run();
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(world.vault.assets, parseUnits('40', 6));
  assert.equal(book.cash?.inUsd, 40);
  assert.equal(book.parkNote, undefined);
  // the money in the vault is not kept in the wallet any more
  assert.equal((await walletView(world.runner, 'bot-portfolio-1')).parts.length, 0);
  // 20 $: the interest does not pay the gas, the card says so
  const twenty = makeWorld([portfolioBot({ parkCash: true, budgetUsd: 20 })]);
  twenty.finderVaults = [STEAK_VAULT];
  twenty.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await twenty.runner.run();
  assert.equal(twenty.vault.assets, 0n);
  assert.match(twenty.runner.state('bot-portfolio-1').portfolio!.parkNote?.text ?? '', /^0,08 \$ Zinsen im Monat lohnen das Gas \(0,03 \$ rein und raus\) nicht\.$/);
  const tiny = makeWorld([portfolioBot({ parkCash: true, budgetUsd: 8 })]);
  tiny.finderVaults = [STEAK_VAULT];
  tiny.daily.set('ETH', dailyTo(500, 3000, -0.003));
  await tiny.runner.run();
  assert.equal(tiny.vault.assets, 0n);
  assert.match(tiny.runner.state('bot-portfolio-1').portfolio!.parkNote?.text ?? '', /^Unter 10,00 \$ freiem Geld parkt er nicht/);
});

// ------------------------------------------------------------------ portfolio trader on Hyperliquid's perpetuals

test('bot runner: the perps trader holds ETH long with leverage on paper, then short in the downtrend, with funding', async () => {
  const world = makeWorld([portfolioBot({ mode: 'test', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 2, shorts: true, chains: [], maxDrawdownPercent: 60 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.ok(book.review?.perps, 'reviewed on perps');
  assert.equal(book.review!.perps!.leverage, 2);
  assert.ok(book.review!.perps!.spot, 'with spot to compare');
  assert.ok(state.history.some((entry) => /auf Hyperliquid mit Hebel 2×/.test(entry.text)));
  const eth = book.perps!.ETH!;
  // a calm trend at full slot, times two (the 30-day volatility is tiny here)
  assert.ok(eth.size > 0, 'long');
  assert.ok(Math.abs(eth.size * 3000 - 2000) < 30, `about 2.000 $ long: ${eth.size * 3000}`);
  assert.ok(eth.stopPx! < 3000 * 0.65 && eth.stopPx! > 3000 * 0.55, `stop 40 % below: ${eth.stopPx}`);
  assert.equal(world.perps.actions.length, 0, 'nothing signed in the test mode');
  // eight hours later: funding at the exchange's rate for the long
  now = START + 8 * 3_600_000;
  now += 10_000;
  await world.runner.run();
  const funded = world.runner.state('bot-portfolio-1').portfolio!;
  assert.ok((funded.fundingUsd ?? 0) > 0, `funding paid ${funded.fundingUsd}`);
  // a day later ETH fell 20 % (below its averages of 50 and 100 days): the long closes and a third short opens
  now = START + DAY;
  world.daily.set('ETH', [...dailyTo(500, 3000, 0.003), ...dailyTo(1, 2400, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  world.perps.marks.set('ETH', 2400);
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  const short = after.portfolio!.perps!.ETH!;
  assert.ok(short.size < 0, 'short now');
  assert.ok(after.history.some((entry) => /^Papier: ETH-Perp verkaufen/.test(entry.text)));
  // the long lost twice the fall (and the fees, the funding)
  assert.ok(after.capitalUsd! > 580 && after.capitalUsd! < 600, `capital ${after.capitalUsd}`);
  // a third of its slot short, times two, less for the swing of the fall ("Ruhig" caps a coin above 50 % a year)
  const shortUsd = Math.abs(short.size) * 2400;
  assert.ok(shortUsd > 150 && shortUsd < (after.capitalUsd! * 2) / 3, `short ${shortUsd}`);
});

test('bot runner: the perps trader with real money sets the leverage, buys at once, places its stop and books a stop that fired', async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 1.5, chains: [], maxTradeUsd: 2000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 1200;
  await world.runner.run();
  const types = world.perps.actions.map((action) => action.type);
  assert.deepEqual(types.slice(0, 2), ['updateLeverage', 'order']);
  assert.equal(world.perps.actions[0]!.leverage, 2, 'whole-number leverage at the exchange');
  const position = world.perps.positions.get('ETH')!;
  assert.ok(Math.abs(position.size * 3000 - 1500) < 30, `1.500 $ long: ${position.size * 3000}`);
  // in the same look: the stop at the exchange, as large as the position, 53 % … capped at 50 % below
  assert.equal(world.perps.orders.length, 1, 'stop placed right after the order');
  // the next look keeps it
  now += 10_000;
  await world.runner.run();
  assert.equal(world.perps.orders.length, 1);
  const stop = world.perps.orders[0]!;
  assert.ok(stop, 'a stop at the exchange');
  assert.equal(stop.isBuy, false);
  assert.ok(Math.abs(stop.size - position.size) < 1e-4);
  assert.ok(Math.abs(stop.triggerPx - 1500) < 2, `stop at ${stop.triggerPx}`);
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(book.perps!.ETH!.stopOid, stop.oid);
  assert.equal(book.account?.valueUsd, 1200);
  // the stop fired while the app slept: the position is gone at the exchange, the bot books it at the stop's fill
  // (Hyperliquid's price, profit and fee) and its stop goes
  const entry = position.entry;
  world.perps.positions.delete('ETH');
  world.perps.orders = [];
  world.perps.marks.set('ETH', 1480);
  world.perps.fills.push(
    // an old fill of the bot's own order before the last look: not counted again
    { coin: 'ETH', px: '3000', sz: String(position.size), side: 'B', time: now - 60_000, closedPnl: '0', fee: '0.6', oid: 101 },
    { coin: 'ETH', px: '1495.5', sz: String(position.size), side: 'A', time: now + 60_000, closedPnl: String(position.size * (1495.5 - entry)), fee: '0.34', oid: stop.oid },
  );
  now += 6 * 60_000;
  await world.runner.run();
  const after = world.runner.state('bot-portfolio-1');
  const text = after.history.find((line) => /ETH-Position ist nicht mehr im Perps-Konto/.test(line.text))!.text;
  assert.match(text, /gebucht zum Ausführungspreis 1\.495,50 \$ laut Hyperliquid \(nach Gebühren\)/);
  const expected = position.size * (1495.5 - entry) - 0.34;
  assert.ok(text.endsWith(`· −${Math.round(Math.abs(expected))} $.`), `${text} (${expected})`);
  assert.ok(after.capitalUsd! < 300, `the loss of the stop: ${after.capitalUsd}`);
  assert.ok(world.api.some((request) => /userFillsByTime/.test(request.body ?? '')), 'the fills were read');
});

/** Answers to an order that was filled, which do not say so: with a hole in them, or nothing at all (true). */
const LOST_ANSWERS: (true | string)[] = [
  true,
  '{"status":null,"response":{"type":"order","data":{"statuses":[{"filled":{"totalSz":"0.1394","avgPx":"3000","oid":1003}}]}}}',
  '{"status":"ok","response":null}',
  '{"status":"ok","response":{"type":"order","data":{"statuses":null}}}',
  '{"status":"ok","response":{"type":"order","data":{"statuses":[null]}}}',
  '{"status":"ok","response":{"type":"order","data":{"statuses":[{"filled":null}]}}}',
  '{"status":"ok","response":{"type":"order","data":{"statuses":[{"filled":{"totalSz":null,"avgPx":"3000","oid":1003}}]}}}',
  'null',
];

for (const lost of LOST_ANSWERS) test(`bot runner: the perps trader takes over a position whose order answer got lost, and protects it with a stop (${lost})`, async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 1, chains: [], maxTradeUsd: 2000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 1200;
  world.perps.dropAnswer = lost;
  await world.runner.run();
  assert.ok(world.perps.positions.get('ETH'), 'filled at the exchange');
  const first = world.runner.state('bot-portfolio-1').portfolio!;
  assert.equal(first.perpsOrder?.coin, 'ETH', 'the order is kept until its answer is booked');
  assert.equal(first.perps!.ETH, undefined, 'not booked without an answer');
  assert.equal(world.runner.state('bot-portfolio-1').failures, 0, 'no answer is no failure of the bot');
  now += 6 * 60_000;
  await world.runner.run();
  const state = world.runner.state('bot-portfolio-1');
  const book = state.portfolio!;
  assert.equal(book.perpsOrder, undefined);
  const eth = book.perps!.ETH!;
  assert.ok(eth, 'taken over');
  assert.ok(Math.abs(eth.size - world.perps.positions.get('ETH')!.size) < 1e-9);
  assert.equal(eth.entryPx, 3000);
  assert.equal(book.blocked?.ETH, undefined, 'not left out as not its own');
  assert.ok(state.history.some((entry) => /Antwort auf die Order kam nicht an/.test(entry.text)));
  assert.equal(world.perps.orders.length, 1, 'its stop');
  const buys = world.perps.actions.filter((action) => action.type === 'order' && (action.orders as { t: Record<string, unknown> }[]).some((order) => 'limit' in order.t));
  assert.equal(buys.length, 1, 'no second buy');
});

test('bot runner: "Alle Positionen schließen" closes the perps positions, removes their stops and stops real money', async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 1, chains: [], maxTradeUsd: 2000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 1200;
  await world.runner.run();
  assert.ok(world.perps.positions.get('ETH'), 'a position');
  assert.equal(world.perps.orders.length, 1, 'with its stop');
  world.perps.marks.set('ETH', 3100);
  now += 60_000;
  // the actions of the day are used up: closing protects, it goes all the same
  world.runner.state('bot-portfolio-1').dayActions = 24;
  // Hyperliquid does not answer: said, no failure of the bot, and it closes them at its next look
  world.silent = true;
  await assert.rejects(world.runner.closePerps('bot-portfolio-1', () => undefined), /Hyperliquid antwortet nicht/);
  assert.equal(world.runner.state('bot-portfolio-1').failures, 0);
  assert.match(world.runner.state('bot-portfolio-1').note!, /^Keine Verbindung/);
  world.silent = false;
  const text = await world.runner.closePerps('bot-portfolio-1', () => undefined);
  assert.match(text, /Alle Positionen geschlossen/);
  assert.equal(world.perps.positions.size, 0, 'closed at the exchange');
  assert.equal(world.perps.orders.length, 0, 'its stop cancelled');
  const close = world.perps.actions.filter((action) => action.type === 'order').at(-1) as { orders: { r: boolean }[] };
  assert.equal(close.orders[0]!.r, true, 'reduce-only');
  const state = world.runner.state('bot-portfolio-1');
  assert.ok(state.portfolio!.halted, 'no real money until allowed again');
  assert.ok(state.capitalUsd! > 1000, `the profit booked: ${state.capitalUsd}`);
  // later looks open nothing
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(world.perps.positions.size, 0);
  await assert.rejects(world.runner.closePerps('bot-portfolio-1', () => undefined), /keine Position/);
});

test('bot runner: the stop at the exchange moves ahead of a liquidation price that came closer', async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 2, chains: [], maxTradeUsd: 5000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 1200;
  await world.runner.run();
  assert.ok(Math.abs(world.perps.orders[0]!.triggerPx - 1800) < 1, `40 % below: ${world.perps.orders[0]!.triggerPx}`);
  // other positions in the account (cross margin): the liquidation of ETH is at 2.000 $ now
  world.perps.liquidation = new Map([['ETH', 2000]]);
  // the exchange refuses the new stop first: the old one keeps guarding the position (it is cancelled only after)
  world.perps.refuse = true;
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(world.perps.orders.length, 1, 'the old stop stays');
  assert.ok(Math.abs(world.perps.orders[0]!.triggerPx - 1800) < 1);
  world.perps.refuse = false;
  now += 6 * 60_000;
  await world.runner.run();
  assert.equal(world.perps.orders.length, 1, 'one stop');
  assert.ok(Math.abs(world.perps.orders[0]!.triggerPx - 2060) < 1, `3 % above the liquidation: ${world.perps.orders[0]!.triggerPx}`);
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.perps!.ETH!.stopPx, world.perps.orders[0]!.triggerPx);
});

test('bot runner: a refused perps order is not taken over later', async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 1000, risk: 'calm', venue: 'perps', leverage: 1, chains: [], maxTradeUsd: 2000 })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 1200;
  // the user opens the same coin by hand after a refusal: that stays the user's
  world.perps.refuse = true;
  await world.runner.run();
  assert.equal(world.runner.state('bot-portfolio-1').portfolio!.perpsOrder, undefined, 'a refusal leaves nothing open');
  world.perps.refuse = false;
  world.perps.positions.set('ETH', { size: 0.1, entry: 3000 });
  now += 6 * 60_000;
  await world.runner.run();
  assert.match(world.runner.state('bot-portfolio-1').portfolio!.blocked?.ETH ?? '', /nicht vom Bot/);
});

test('bot runner: the perps trader leaves a coin alone that the account holds without it, and refuses leverage with risk normal', async () => {
  const world = makeWorld([portfolioBot({ mode: 'auto', budgetUsd: 500, risk: 'calm', venue: 'perps', leverage: 1, chains: [] })]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.perps.marks.set('ETH', 3000);
  world.perps.value = 600;
  world.perps.positions.set('ETH', { size: 0.5, entry: 2800 });
  await world.runner.run();
  const book = world.runner.state('bot-portfolio-1').portfolio!;
  assert.match(book.blocked?.ETH ?? '', /nicht vom Bot/);
  assert.equal(world.perps.actions.filter((action) => action.type === 'order').length, 0, 'no order');
  assert.throws(() => world.runner.add({ ...portfolioBot({ venue: 'perps', leverage: 2, risk: 'normal', chains: [] }), id: 'bot-portfolio-2' } as PortfolioBot), /nur mit dem Risiko „Ruhig“/);
});


// ---------------------------------------------------------------- funding carry

function carryBot(patch: Partial<CarryBot> = {}): CarryBot {
  return {
    id: 'bot-carry-1',
    kind: 'carry',
    enabled: true,
    mode: 'test',
    chainId: '1337',
    maxTradeUsd: 5000,
    maxDayUsd: 10_000,
    slippagePercent: 0.5,
    createdAt: START,
    budgetUsd: 1000,
    leverage: 2,
    coins: ['BTC', 'ETH'],
    ...patch,
  };
}

test('bot runner: the funding carry on paper takes the coin that paid most, books its funding, evens out after a move and switches for more', async () => {
  const world = makeWorld([carryBot()]);
  world.core.funding.set('ETH', 0.00003); // 26 % a year, BTC 11 %
  await world.runner.run();
  let book = world.runner.state('bot-carry-1').carry!;
  assert.equal(book.paper, true);
  assert.equal(book.coin, 'ETH');
  assert.ok(Math.abs(book.yields!.ETH! - 26.28) < 0.01, String(book.yields!.ETH));
  // two thirds of 1.000 $ in ETH at 3.000 $, the same short; a third as margin less the fees
  assert.ok(Math.abs(book.size! - 1000 * (2 / 3) / 3000) < 1e-9, String(book.size));
  assert.ok(book.feesUsd > 1.2 && book.feesUsd < 1.4, String(book.feesUsd));
  assert.equal(world.perps.actions.length, 0, 'nothing sent');
  // a day later: the funding of 24 hours on the short
  now += DAY;
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  const day = book.size! * 3000 * 0.00003 * 24;
  assert.ok(Math.abs(book.fundingUsd - day) < 0.01, `${book.fundingUsd} vs ${day}`);
  // ETH rises 30 %: the margin is brought back (the size falls), the value stays
  const before = book.valueUsd!;
  world.perps.marks.set('ETH', 3900);
  now += 15 * 60_000;
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  assert.equal(book.refPx, 3900);
  assert.ok(book.size! < 1000 * (2 / 3) / 3000, 'smaller after the rise');
  assert.ok(Math.abs(book.valueUsd! - before) < 1, `${book.valueUsd} vs ${before}`);
  assert.ok(world.runner.state('bot-carry-1').history.some((entry) => /ausgeglichen/.test(entry.text)));
  // BTC pays far more now: the next day it switches (closes ETH, opens BTC)
  world.core.funding.set('BTC', 0.0001);
  now += DAY;
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  assert.equal(book.coin, 'BTC');
  assert.match(book.why ?? '', /BTC bringt aufs Kapital/);
  assert.equal(world.perps.actions.length, 0, 'still nothing sent');
});

test('bot runner: the funding carry with real money moves the margin, shorts, buys the spot leg, sets a stop, books funding and evens out', async () => {
  const world = makeWorld([carryBot({ mode: 'auto' })]);
  world.core.funding.set('ETH', 0.00003);
  world.core.spot.set('USDC', 1000);
  world.core.spot.set('UETH', 0.5); // the user's own, not the carry's
  await world.runner.run();
  let state = world.runner.state('bot-carry-1');
  assert.equal(state.lastError, undefined, state.lastError);
  let book = state.carry!;
  assert.equal(book.paper, false);
  assert.equal(book.coin, 'ETH');
  // a third to the perps account, then the short and the same size bought
  assert.equal(world.core.transfers[0]!.toPerp, true);
  assert.ok(world.core.transfers[0]!.amount > 320 && world.core.transfers[0]!.amount < 340, String(world.core.transfers[0]!.amount));
  const short = -(world.perps.positions.get('ETH')?.size ?? 0);
  assert.ok(short > 0.2 && short < 0.23, String(short));
  assert.ok(Math.abs((world.core.spot.get('UETH') ?? 0) - 0.5 - short) < 1e-9, 'spot leg as large as the short');
  assert.ok(world.perps.actions.some((action) => action.type === 'updateLeverage' && action.leverage === 2));
  // the next look: the stop above the price (35 % at 2×)
  now += 60_000;
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  const stop = world.perps.orders.find((order) => order.coin === 'ETH');
  assert.ok(stop && stop.isBuy, 'a buy stop on the short');
  assert.ok(Math.abs(stop!.triggerPx - 4050) < 1, String(stop!.triggerPx));
  assert.equal(book.stopOid, stop!.oid);
  // Hyperliquid booked 1,50 $ funding for the short (negative: received)
  world.core.paid.set('ETH', -1.5);
  now += 60 * 60_000;
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  assert.ok(Math.abs(book.fundingUsd - 1.5) < 1e-9, String(book.fundingUsd));
  // ETH rises 30 %: spot sold into the margin, the short smaller by as much
  world.perps.marks.set('ETH', 3900);
  now += 5 * 60_000;
  await world.runner.run();
  state = world.runner.state('bot-carry-1');
  assert.equal(state.lastError, undefined, state.lastError);
  const after = -(world.perps.positions.get('ETH')?.size ?? 0);
  assert.ok(after < short, `${after} < ${short}`);
  assert.ok(Math.abs((world.core.spot.get('UETH') ?? 0) - 0.5 - after) < 1e-9, 'still as large as the short');
  // what was sold paid the short's loss: the value of the spot leg is the same as at the start
  assert.ok(Math.abs(after * 3900 - short * 3000) < 0.5, `${after * 3900} vs ${short * 3000}`);
  assert.ok(world.core.transfers.at(-1)!.toPerp, 'the proceeds into the margin');
  assert.equal(state.carry!.refPx, 3900);
  // the stop fired while the app slept: the short is gone, the coin is sold too
  world.perps.positions.delete('ETH');
  now += 5 * 60_000;
  await world.runner.run();
  await world.runner.run();
  book = world.runner.state('bot-carry-1').carry!;
  assert.ok(Math.abs((world.core.spot.get('UETH') ?? 0) - 0.5) < 1e-9, 'the coins of the carry sold, those of the user stay');
  assert.ok(world.runner.state('bot-carry-1').history.some((entry) => /Carry beendet/.test(entry.text)));
});

test('bot runner: a spot leg the exchange does not fill takes the short back at once', async () => {
  const world = makeWorld([carryBot({ mode: 'auto' })]);
  world.core.spot.set('USDC', 1000);
  world.core.refuseSpot = true;
  await world.runner.run();
  const state = world.runner.state('bot-carry-1');
  assert.match(state.lastError ?? '', /Kein Angebot im Orderbuch/);
  assert.equal(world.perps.positions.get('BTC'), undefined, 'no short left alone');
  assert.equal(world.perps.positions.get('ETH'), undefined, 'no short left alone');
  assert.equal(state.carry!.coin, undefined);
});

test('bot runner: the funding carry leaves out a coin with a perps position of the user or another bot', async () => {
  const world = makeWorld([carryBot({ mode: 'auto' })]);
  world.core.funding.set('BTC', 0.0001);
  world.core.funding.set('ETH', 0.00002);
  world.core.spot.set('USDC', 1000);
  world.perps.positions.set('BTC', { size: 0.01, entry: 45000 });
  await world.runner.run();
  const book = world.runner.state('bot-carry-1').carry!;
  assert.equal(book.coin, 'ETH');
  assert.match(book.why ?? '', /Ohne BTC: dort ist schon eine Perps-Position offen/);
  assert.deepEqual(world.perps.positions.get('BTC'), { size: 0.01, entry: 45000 });
});

test('bot runner: the funding carry takes over its short when the answer to the opening got lost, then buys the spot leg', async () => {
  const world = makeWorld([carryBot({ mode: 'auto' })]);
  world.core.spot.set('USDC', 1000);
  world.core.spot.set('UETH', 0.5); // the user's own
  world.perps.dropAnswer = true;
  await world.runner.run();
  const short = -(world.perps.positions.get('ETH')?.size ?? 0);
  assert.ok(short > 0, 'the exchange made the short');
  assert.equal(world.core.spot.get('UETH'), 0.5, 'no spot leg yet');
  let book = world.runner.state('bot-carry-1').carry!;
  assert.equal(book.coin, undefined);
  assert.equal(book.opening?.coin, 'ETH');
  // the next looks: the short is the carry's (not a stranger's), the spot leg is bought, the stop placed
  for (let i = 0; i < 3; i++) {
    now += 3 * 60_000;
    await world.runner.run();
  }
  book = world.runner.state('bot-carry-1').carry!;
  assert.equal(world.runner.state('bot-carry-1').lastError, undefined, world.runner.state('bot-carry-1').lastError);
  assert.equal(book.coin, 'ETH');
  assert.equal(book.opening, undefined);
  assert.ok(Math.abs((world.core.spot.get('UETH') ?? 0) - 0.5 - short) < 1e-9, `spot ${world.core.spot.get('UETH')}, short ${short}`);
  assert.ok(Math.abs((book.size ?? 0) - short) < 1e-9);
  assert.ok(world.perps.orders.some((order) => order.coin === 'ETH' && order.isBuy), 'a stop on the short');
  assert.ok(world.messages.some((text) => /Antwort auf das Öffnen des Carrys in ETH kam nicht an/.test(text)), world.messages.join('\n'));
  assert.equal(world.perps.positions.get('BTC'), undefined);
});

for (const lost of LOST_ANSWERS.slice(1)) test(`bot runner: the funding carry whose spot leg was bought without the answer saying so keeps both legs (${lost})`, async () => {
  const world = makeWorld([carryBot({ mode: 'auto' })]);
  world.core.spot.set('USDC', 1000);
  world.core.spot.set('UETH', 0.5); // the user's own
  world.core.dropAnswer = lost as string;
  await world.runner.run();
  // the short stays: to close it would leave coins the bot knows nothing of
  const short = -(world.perps.positions.get('ETH')?.size ?? 0);
  assert.ok(short > 0 && Math.abs((world.core.spot.get('UETH') ?? 0) - 0.5 - short) < 1e-9, `spot ${world.core.spot.get('UETH')}, short ${short}`);
  assert.equal(world.runner.state('bot-carry-1').failures, 0, 'no answer is no failure of the bot');
  const orders = () => world.perps.actions.filter((action) => action.type === 'order' && !JSON.stringify(action).includes('trigger')).length;
  assert.equal(orders(), 2);
  for (let i = 0; i < 2; i++) {
    now += 3 * 60_000;
    await world.runner.run();
  }
  const book = world.runner.state('bot-carry-1').carry!;
  assert.deepEqual([book.coin, book.opening, orders()], ['ETH', undefined, 2], 'taken over as it is');
  assert.ok(Math.abs((book.size ?? 0) - short) < 1e-9);
  assert.ok(world.perps.orders.some((order) => order.coin === 'ETH' && order.isBuy), 'a stop on the short');
});

test('bot runner: a buy and a sale of the portfolio trader found in a block later are booked', async () => {
  const world = makeWorld([portfolioBot()]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.noConfirm = 'mined';
  await world.runner.run();
  const plan = world.sent[0]!;
  world.balances.set(WETH.toLowerCase(), (world.balances.get(WETH.toLowerCase()) ?? 0n) + plan.quoteOut);
  world.balances.set(USDC.toLowerCase(), (world.balances.get(USDC.toLowerCase()) ?? 0n) - plan.amountIn);
  const look = async () => {
    now += 5 * 60_000;
    world.runner.state('bot-portfolio-1').retryAt = undefined;
    await world.runner.run();
    return world.runner.state('bot-portfolio-1');
  };
  let state = await look();
  assert.equal(state.inFlight, undefined);
  assert.equal(state.portfolio!.holdings.ETH!.amount, plan.quoteOut.toString());
  assert.equal(world.sent.length, 1);
  // the trend turns: sold, and again the answer is lost
  world.daily.set('ETH', [...dailyTo(500, 3000, 0.003), ...dailyTo(1, 1500, 0).map((c) => ({ ...c, t: c.t + DAY }))]);
  world.noConfirm = 'mined';
  now += DAY;
  state.nextAt = undefined;
  state = await look();
  assert.equal(world.sent.length, 2, state.note);
  assert.equal(state.inFlight!.sell!.coin, 'ETH');
  world.balances.set(WETH.toLowerCase(), 0n);
  state = await look();
  assert.equal(state.portfolio!.holdings.ETH, undefined);
  assert.ok(state.profitUsd !== undefined);
  assert.ok(!world.messages.some((text) => /nicht mehr im Wallet/.test(text)), 'sold by the bot, not gone');
});

test('bot runner: a buy of the portfolio trader that went through without a confirmation is taken into its book, not bought again', async () => {
  const world = makeWorld([portfolioBot()]);
  world.daily.set('ETH', dailyTo(500, 3000, 0.003));
  world.noConfirm = 'lost';
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  const plan = world.sent[0]!;
  assert.equal(world.runner.state('bot-portfolio-1').inFlight?.buy?.coin, 'ETH', 'the balance before is kept with the action');
  // the swap went through: the WETH came in, the USDC went out
  world.balances.set(WETH.toLowerCase(), (world.balances.get(WETH.toLowerCase()) ?? 0n) + plan.quoteOut);
  world.balances.set(USDC.toLowerCase(), (world.balances.get(USDC.toLowerCase()) ?? 0n) - plan.amountIn);
  now += 5 * 60_000;
  world.runner.state('bot-portfolio-1').retryAt = undefined;
  await world.runner.run();
  let state = world.runner.state('bot-portfolio-1');
  assert.equal(state.inFlight, undefined);
  assert.equal(state.portfolio!.holdings.ETH!.amount, plan.quoteOut.toString(), 'in the book');
  assert.ok(world.messages.some((text) => /ging durch, die Bestätigung kam nicht an/.test(text)), world.messages.join('\n'));
  // later looks: the rule is content, nothing bought a second time
  for (let i = 0; i < 2; i++) {
    now += 31 * 60_000;
    state.retryAt = undefined;
    await world.runner.run();
    state = world.runner.state('bot-portfolio-1');
  }
  assert.equal(world.sent.length, 1, 'not bought again');
});

test('bot runner: a bot whose saved state cannot be read goes off and says why, instead of buying again', async () => {
  for (const broken of ['{"done":tr', 'null', '']) {
    const world = makeWorld([order({ type: 'limit-buy', priceUsd: 5000, buyAmount: '100' })]);
    world.storage.set(botStateKey('bot-order-1'), broken);
    for (let i = 0; i < 4; i++) {
      now += 60_000;
      await world.runner.run();
    }
    assert.equal(world.sent.length, 0, `nothing bought with the state ${broken}`);
    const bot = world.runner.find('bot-order-1')!;
    assert.equal(bot.enabled, false);
    assert.match(world.runner.state(bot.id).note!, /nicht lesbar/);
    assert.equal(world.messages.filter((text) => /nicht lesbar/.test(text)).length > 0, true, 'the user hears of it');
    assert.equal(world.storage.get(`${botStateKey(bot.id)}-defekt`), broken, 'kept for a look later');
    // the user looked and switches it on: it begins anew
    world.runner.setEnabled(bot.id, true);
    for (let i = 0; i < 4; i++) {
      now += 60_000;
      await world.runner.run();
    }
    assert.equal(world.sent.length, 1);
    world.runner.remove(bot.id);
    assert.equal(world.storage.get(`${botStateKey(bot.id)}-defekt`), undefined);
  }
});

test('bot runner: the app ends while money goes into a vault: found by its receipt, in the book and under "Meine Vaults"', async () => {
  const vaults = [
    { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true, url: '' },
  ] as unknown as World['finderVaults'];
  const yieldBot = { id: 'bot-yield-1', kind: 'yield', enabled: true, mode: 'auto', chainId: '8453', token: USDC, keep: '0', minAdvantage: 1, minTvlUsd: 1_000_000, withRewards: false, maxTradeUsd: 5000, maxDayUsd: 10000, slippagePercent: 0.5, createdAt: START } as BotSettings;
  for (const bot of [yieldBot, portfolioBot({ parkCash: true })]) {
    const world = makeWorld([bot]);
    world.finderVaults = vaults;
    world.daily.set('ETH', dailyTo(500, 3000, -0.003));
    world.depositLost = true;
    const state = world.runner.state(bot.id);
    for (let i = 0; i < 3 && world.vault.shares === 0n; i++) {
      now += 6 * 60_000;
      state.retryAt = undefined;
      await world.runner.run();
    }
    const inside = world.vault.shares;
    assert.ok(inside > 0n, `${bot.kind}: ${state.note}`);
    assert.equal(world.saved.length, 1, 'under "Meine Vaults" although nobody heard of the end');
    assert.ok(state.inFlight!.parked, bot.kind);
    now += 6 * 60_000;
    state.retryAt = undefined;
    await world.runner.run();
    assert.equal(world.vault.shares, inside, 'nothing put in a second time');
    assert.equal(state.inFlight, undefined);
    assert.equal(bot.kind === 'yield' ? state.vault!.shares : state.portfolio!.cash!.shares, inside.toString(), 'its own shares');
    assert.ok(world.messages.some((text) => /ging durch/.test(text)));
    assert.equal(world.history.at(-1)!.kind, 'vault');
  }
});

test('bot runner: the app ends after the approval, before the money goes into a vault: certain that nothing went in', async () => {
  const world = makeWorld([dca({ amount: '50', everyHours: 24, maxTradeUsd: 100, maxDayUsd: 200 })]);
  const state = world.runner.state('bot-dca-1');
  // one transaction (the approval) is in a block, no hash of the deposit was ever kept
  world.nonce = 1;
  state.inFlight = { at: now, chainId: '8453', title: '500 USDC in Steak USDC parken', usd: 500, limited: true, nonce: 0, tx: { last: [] } };
  await world.runner.run();
  assert.equal(state.inFlight, undefined);
  assert.ok(!world.messages.some((text) => /Unklar/.test(text)));
  assert.equal(world.sent.length, 1, 'the bot goes on at once');
});

test('bot runner: the swap of a reward whose app ended is found by its receipt and never done twice', async () => {
  const bot = { id: 'bot-harvest-1', kind: 'harvest', enabled: true, mode: 'auto', chainId: '8453', chains: ['8453'], target: 'stable', minUsd: 1, everyHours: 24, maxTradeUsd: 5000, maxDayUsd: 10_000, slippagePercent: 0.5, createdAt: START } as unknown as BotSettings;
  for (const how of ['mined', 'half', 'reverted', 'never'] as const) {
    const world = makeWorld([bot]);
    // the wallet holds much more AERO of its own: only the reward may be swapped, and only once
    world.balances.set(AERO.toLowerCase(), parseUnits('1000', 18));
    world.prices.set(AERO.toLowerCase(), 1.5);
    const state = world.runner.state(bot.id);
    state.nextAt = now + 100 * DAY;
    state.toSwap = [{ chainId: '8453', token: AERO, symbol: 'AERO', decimals: 18, amount: parseUnits('20', 18).toString(), price: 1.5, tries: 0 }];
    world.noConfirm = how;
    const look = async () => {
      now += 6 * 60_000;
      state.retryAt = undefined;
      state.nextAt = now - 1;
      await world.runner.run();
    };
    await look();
    assert.equal(world.sent.length, 1, `${how}: ${state.note} / ${state.lastError}`);
    assert.ok(state.toSwap![0]!.sent, `${how}: kept`);
    await look();
    await look();
    assert.equal(world.sent.length, how === 'mined' || how === 'half' ? 1 : 2, how);
    assert.equal(state.toSwap?.length ?? 0, 0, how);
    if (how === 'mined') assert.ok(state.history.some((entry) => entry.ok && /ging durch/.test(entry.text)));
    if (how === 'half') assert.ok(world.messages.some((text) => /erste von zwei Schritten/.test(text)));
  }
});

test('bot runner: a reward is not given up because nobody answers, only after a no', async () => {
  const bot = { id: 'bot-harvest-1', kind: 'harvest', enabled: true, mode: 'auto', chainId: '8453', chains: ['8453'], target: 'stable', minUsd: 1, everyHours: 24, maxTradeUsd: 5000, maxDayUsd: 10_000, slippagePercent: 0.5, createdAt: START } as unknown as BotSettings;
  for (const silent of [true, false]) {
    const world = makeWorld([bot]);
    world.balances.set(AERO.toLowerCase(), parseUnits('1000', 18));
    world.prices.set(AERO.toLowerCase(), 1.5);
    const state = world.runner.state(bot.id);
    state.toSwap = [{ chainId: '8453', token: AERO, symbol: 'AERO', decimals: 18, amount: parseUnits('20', 18).toString(), price: 1.5, tries: 0 }];
    world.failWith = new TradeError('Kein Weg für AERO → USDC auf Base gefunden.', silent ? silentCause() : {});
    const look = async () => {
      now += 5 * 3_600_000;
      state.retryAt = undefined;
      state.nextAt = now - 1;
      await world.runner.run();
    };
    for (let i = 0; i < 4; i++) await look();
    assert.equal(state.toSwap?.length ?? 0, silent ? 1 : 0, String(silent));
    if (!silent) continue;
    assert.equal(state.toSwap![0]!.tries, 0);
    world.failWith = undefined;
    await look();
    assert.deepEqual([world.sent.length, state.toSwap?.length ?? 0], [1, 0], 'getauscht, sobald wieder jemand antwortet');
  }
});

test('bot runner: the app ended while rewards were fetched: its receipt says what came, and only that is swapped', async () => {
  const bot = { id: 'bot-harvest-1', kind: 'harvest', enabled: true, mode: 'auto', chainId: '8453', chains: ['8453'], target: 'stable', minUsd: 1, everyHours: 24, maxTradeUsd: 5000, maxDayUsd: 10_000, slippagePercent: 0.5, createdAt: START } as unknown as BotSettings;
  const world = makeWorld([bot]);
  world.balances.set(AERO.toLowerCase(), parseUnits('1000', 18));
  world.prices.set(AERO.toLowerCase(), 1.5);
  const word = (value: string) => `0x${value.toLowerCase().replace('0x', '').padStart(64, '0')}`;
  const hash = `0x${'c'.repeat(64)}`;
  const came = parseUnits('15', 18);
  world.receipts.set(hash, { hash, status: 1, logs: [{ address: AERO, topics: [TRANSFER_TOPIC, word(`0x${'9'.repeat(40)}`), word(WALLET)], data: word(came.toString(16)) }] });
  world.nonce = 1;
  const state = world.runner.state(bot.id);
  state.nextAt = now - 1;
  state.inFlight = { at: now - 60_000, chainId: '8453', title: 'Merkl-Rewards auf Base abholen', usd: 30, limited: false, nonce: 0, tx: { last: [hash], nonce: 0 }, claimed: [{ token: AERO, symbol: 'AERO', decimals: 18, amount: parseUnits('20', 18).toString(), price: 1.5 }] };
  for (let i = 0; i < 3; i++) {
    now += 6 * 60_000;
    state.retryAt = undefined;
    state.nextAt = now - 1;
    await world.runner.run();
  }
  assert.equal(state.inFlight, undefined);
  assert.ok(state.history.some((entry) => entry.ok && entry.hash === hash));
  assert.equal(world.sent.length, 1);
  assert.equal(world.sent[0]!.amountIn, came, 'what came, not what was promised, and nothing of the wallet\'s own');
  assert.equal(state.toSwap?.length ?? 0, 0);
});

const STEAK = { id: 'vault-steak', name: 'Steak USDC', protocol: 'Morpho', project: 'morpho-blue', chainId: '8453', asset: USDC, assetSymbol: 'USDC', group: 'stable', tvlUsd: 20_000_000, apy: 5, apyBase: 5, apyMean30d: 5, days: 300, deposit: true };
const inWallet = (world: World) => Number(formatUnits(world.balances.get(USDC.toLowerCase())!, 6));
const inVault = (world: World) => Number(formatUnits(world.vault.assets, 6));

test('Geld arbeitet bis zum Kauf: Der Sparplan legt weg, was wartet, holt den Betrag zum Kauf und bucht die Zinsen', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168 })]);
  world.finderVaults = [STEAK, { ...STEAK, id: 'small', name: 'Small', tvlUsd: 400_000, apy: 9, apyBase: 9, apyMean30d: 9 }];
  // the first buy comes at once, from the wallet; then the rest goes to work
  await world.runner.run();
  const state = world.runner.state('bot-dca-1');
  assert.equal(world.sent.length, 1);
  assert.equal(inWallet(world), 950);
  await world.runner.run();
  assert.equal(inVault(world), 950);
  assert.equal(inWallet(world), 0);
  assert.equal(state.vault?.name, 'Steak USDC');
  assert.match(state.history[0]!.text, /950(?:,00)? USDC bis zu den nächsten Käufen in Steak USDC geparkt \(Morpho, 5 %\)/);
  // what goes into the vault is no buy: the limits do not count it
  assert.equal(state.dayUsd, 50);
  assert.equal(state.dayActions, 1);
  // the card goes on telling what the plan waits for, and counts the vault's money for its buys
  assert.match(state.note!, /Wartet auf den nächsten Kauf/);
  now += 60_000;
  await world.runner.run();
  state.funds = undefined;
  await world.runner.run();
  assert.equal(state.funds!.have, 950);
  assert.equal(state.funds!.parked, 950);
  assert.equal(state.funds!.covers, 19);
  // a week later: 1.9 USDC of interest, the buy fetches its 50 in the same pass
  world.vault.assets += parseUnits('1.9', 6);
  now = START + 7 * DAY;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(usdc(world.sent[1]!.amountIn), 50);
  assert.ok(Math.abs(inVault(world) - 901.9) < 0.001, String(inVault(world)));
  assert.equal(inWallet(world), 0);
  assert.ok(Math.abs(state.parkEarnedUsd! - 0.0998) < 0.001, String(state.parkEarnedUsd));
  assert.ok(Math.abs(state.vault!.inUsd! - 900.1) < 0.02, String(state.vault!.inUsd));
  assert.equal(state.dayActions, 1, 'nur der Kauf zählt');
  assert.equal(state.nextAt, START + 14 * DAY);
  // the buy tells, not the way of its money
  assert.ok(world.messages.some((text) => /50(?:,00)? USDC → /.test(text)));
  assert.ok(!world.messages.some((text) => /aus Steak USDC geholt/.test(text)));
  assert.ok(world.history.some((entry) => /50(?:,00)? USDC aus Steak USDC geholt \(für den Kauf\) · Zinsen \+0,10 \$/.test(entry.title)));
});

test('Geld arbeitet bis zum Kauf: Frisches Geld erst nach einem Tag, höchstens der gewählte Betrag, ein Verkaufserlös bleibt im Wallet', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168, parkMost: '1500' })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  await world.runner.run();
  await world.runner.run();
  assert.equal(inVault(world), 950);
  // 2,000 come in: they may be meant for something else, so not at the next look
  world.balances.set(USDC.toLowerCase(), parseUnits('2000', 6));
  now += DAY;
  await world.runner.run();
  assert.equal(inVault(world), 950);
  now += DAY;
  await world.runner.run();
  assert.equal(inVault(world), 1500);
  assert.equal(inWallet(world), 1450);
  // what a sale of the savings brought stays outside
  world.runner.update(dca({ park: true, everyHours: 168, parkMost: '5000' }));
  state.parkKeep = 1000;
  await world.runner.run();
  assert.equal(inVault(world), 1950);
  assert.equal(inWallet(world), 1000);
  // the user spends it: the plan forgets it
  world.balances.set(USDC.toLowerCase(), parseUnits('300', 6));
  now += DAY;
  await world.runner.run();
  assert.equal(state.parkKeep, 300);
  assert.equal(inVault(world), 1950);
});

test('Geld arbeitet bis zum Kauf: Ausschalten holt alles zurück, von Hand sofort; mit Geld im Vault bleiben Chain und Token', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168 })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  await world.runner.run();
  await world.runner.run();
  assert.throws(() => world.runner.update(dca({ park: true, everyHours: 168, tokenIn: NATIVE })), /In Steak USDC liegt noch Geld dieses Bots/);
  // in the form
  world.vault.assets += parseUnits('3', 6);
  world.runner.update(dca({ park: false, everyHours: 168 }));
  await world.runner.run();
  assert.equal(inVault(world), 0);
  assert.equal(inWallet(world), 953);
  assert.equal(state.vault, undefined);
  assert.ok(Math.abs(state.parkEarnedUsd! - 3) < 0.001);
  // on its page: on, then off
  assert.match(await world.runner.setPark('bot-dca-1', true), /Eingeschaltet/);
  await world.runner.run();
  assert.equal(inVault(world), 953);
  assert.match(await world.runner.setPark('bot-dca-1', false), /aus Steak USDC geholt/);
  assert.equal(inWallet(world), 953);
  assert.equal((world.settings.bots![0] as DcaBot).park, false);
  // taken out by hand: the money counts as the wallet's again
  await world.runner.setPark('bot-dca-1', true);
  await world.runner.run();
  world.balances.set(USDC.toLowerCase(), world.vault.assets);
  world.vault = { shares: 0n, assets: 0n };
  state.parkLoose = '0';
  now += DAY;
  await world.runner.run();
  assert.equal(state.vault, undefined);
  assert.ok(state.history.some((entry) => /hält nichts mehr für den Bot \(von Hand abgehoben\?\)/.test(entry.text)));
});

test('Geld arbeitet bis zum Kauf: Mit Vorschlägen fragt er vor dem Einzahlen, und das Bestätigen kauft nichts', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168, mode: 'ask', startAt: START + DAY })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  state.nextAt = START + DAY;
  await world.runner.run();
  assert.equal(inVault(world), 0);
  assert.match(state.pending!.title, /1\.000(?:,00)? USDC bis zu den nächsten Käufen in Steak USDC parken/);
  assert.equal(state.pending!.park, true);
  const done = await world.runner.confirm('bot-dca-1', () => undefined);
  assert.match(done, /geparkt/);
  assert.equal(inVault(world), 1000);
  assert.equal(world.sent.length, 0, 'kein Kauf');
  assert.equal(state.nextAt, START + DAY);
  // its turn: the proposal says where the money comes from, nothing moves before the yes
  now = START + DAY;
  await world.runner.run();
  assert.equal(inVault(world), 1000);
  assert.match(state.pending!.lines.join(' '), /Vorher holt er 50(?:,00)? USDC aus Steak USDC/);
  await world.runner.confirm('bot-dca-1', () => undefined);
  assert.equal(world.sent.length, 1);
  assert.equal(inVault(world), 950);
  assert.equal(state.nextAt, START + 8 * DAY);
  // a proposal to park that is left open holds up no buy, and dropping it costs none its turn
  world.balances.set(USDC.toLowerCase(), parseUnits('400', 6));
  state.parkLoose = parseUnits('400', 6).toString();
  now = START + 8 * DAY - 600_000;
  await world.runner.run();
  assert.equal(state.pending!.park, true);
  now = START + 8 * DAY;
  await world.runner.run();
  assert.match(state.pending!.title, /50(?:,00)? USDC → WETH/);
  world.runner.dismiss('bot-dca-1');
  assert.equal(state.nextAt, START + 15 * DAY);
});

test('Geld arbeitet bis zum Kauf: Endet die App beim Abheben, bucht der nächste Blick es und der Kauf behält seinen Termin', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168 })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  await world.runner.run();
  await world.runner.run();
  now = START + 7 * DAY;
  world.withdrawLost = true;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(state.inFlight?.park, 'out');
  for (let round = 0; round < 4 && world.sent.length < 2; round++) {
    now += 10 * 60_000;
    await world.runner.run();
  }
  assert.equal(world.sent.length, 2);
  assert.equal(inVault(world), 900, 'nur einmal abgehoben');
  assert.equal(state.vault!.shares, parseUnits('900', 6).toString());
  assert.equal(state.nextAt, START + 14 * DAY);
  // the same on the way in: counted once
  const other = makeWorld([dca({ park: true, everyHours: 168 })]);
  other.finderVaults = [STEAK];
  await other.runner.run();
  other.depositLost = true;
  await other.runner.run();
  now += 10 * 60_000;
  await other.runner.run();
  now += 10 * 60_000;
  await other.runner.run();
  assert.equal(inVault(other), 950);
  assert.equal(other.saved.length, 1, 'steht unter „Meine Vaults“');
  assert.equal(other.runner.state('bot-dca-1').vault!.inUsd, 950);
  assert.equal(other.runner.state('bot-dca-1').nextAt, now - 20 * 60_000 + 168 * 3_600_000);
});

test('Geld arbeitet bis zum Kauf: Zahlt der Vault gerade nicht aus, wartet der Kauf und fällt nicht aus', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168 })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  await world.runner.run();
  await world.runner.run();
  now = START + 7 * DAY;
  world.vaultShut = 'Gerade höchstens 10 USDC abhebbar.';
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(state.nextAt, START + 7 * DAY);
  assert.match(state.note!, /gibt das Geld gerade nicht heraus .*der Kauf behält seinen Termin/);
  assert.equal(state.failures, 0);
  // nobody answers: that is no vault that keeps the money
  world.vaultShut = unanswered('Die Chain antwortet gerade nicht, was der Vault dazu sagt, weiß die App nicht: HTTP 503');
  now += 16 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 1);
  assert.equal(state.nextAt, START + 7 * DAY);
  assert.match(state.note!, /^Keine Verbindung \(seit [^)]*\): Die Chain antwortet gerade nicht/);
  assert.equal(state.failures, 0);
  world.vaultShut = undefined;
  now += 16 * 60_000;
  await world.runner.run();
  assert.equal(world.sent.length, 2);
});

test('Geld arbeitet bis zum Kauf: Der letzte Kauf geht durch, auch wenn der Vault ein Millionstel wegrundet', async () => {
  for (const basket of [undefined, [{ token: WETH, weight: 50 }, { token: NATIVE, weight: 50 }]]) {
    const world = makeWorld([dca({ park: true, everyHours: 168, ...(basket ? { basket } : {}) })]);
    world.prices.set('native', 3000);
    world.finderVaults = [STEAK];
    const state = world.runner.state('bot-dca-1');
    await world.runner.run();
    await world.runner.run();
    assert.equal(inVault(world), 950);
    // all but one buy was spent meanwhile; the vault gives back a hair less than went in
    world.vault = { shares: parseUnits('50', 6), assets: parseUnits('50', 6) - 1n };
    state.vault!.shares = world.vault.shares.toString();
    const before = world.sent.length;
    now = START + 7 * DAY;
    for (let round = 0; round < 3; round++) await world.runner.run();
    assert.equal(world.sent.length, before + (basket ? 2 : 1), state.note);
    assert.equal(inVault(world), 0);
    assert.ok(!state.history.some((entry) => /Zu wenig/.test(entry.text)) && !/Zu wenig/.test(state.note ?? ''), state.note);
    now = START;
  }
});

test('Geld arbeitet bis zum Kauf: Die Kauf-Order legt ihr Geld weg und holt alles, wenn der Kurs da ist', async () => {
  const world = makeWorld([order({ type: 'limit-buy', priceUsd: 2500, buyAmount: '600', park: true })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-order-1');
  await world.runner.run();
  assert.equal(inVault(world), 600);
  assert.equal(inWallet(world), 400);
  assert.match(state.note!, /2\.500/);
  world.prices.set(WETH.toLowerCase(), 2400);
  now += 5 * 60_000;
  await world.runner.run();
  assert.equal(inVault(world), 600, 'erst bestätigt der nächste Blick den Kurs');
  now += 60_000;
  await world.runner.run();
  assert.equal(inVault(world), 0);
  assert.equal(world.sent.length, 1);
  assert.equal(usdc(world.sent[0]!.amountIn), 600);
  assert.equal(state.done, true);
  // an order that sells has nothing to park
  const sells = makeWorld([order({ park: true })]);
  sells.finderVaults = [STEAK];
  await sells.runner.run();
  assert.equal(inVault(sells), 0);
});

test('Geld arbeitet bis zum Kauf: Auch der Korb zahlt aus dem Vault', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168, amount: '100', maxTradeUsd: 200, maxDayUsd: 400, basket: [{ token: WETH, weight: 50 }, { token: NATIVE, weight: 50 }] })]);
  world.prices.set('native', 3000);
  world.finderVaults = [STEAK];
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  await world.runner.run();
  assert.equal(inVault(world), 900);
  now = START + 7 * DAY;
  await world.runner.run();
  assert.equal(world.sent.length, 4);
  assert.equal(inVault(world), 800);
});

test('Geld arbeitet bis zum Kauf: Test-Modus, zu kleine Beträge, kein Vault und teures Gas lassen es im Wallet', async () => {
  const cases: [string, Partial<DcaBot>, (world: World) => void, RegExp][] = [
    ['Test', { mode: 'test' }, () => undefined, /Im Testmodus bleibt das Geld im Wallet/],
    ['wenig', {}, (world) => world.balances.set(USDC.toLowerCase(), parseUnits('55', 6)), /Unter 10,00 \$ legt er nichts/],
    ['kein Vault', {}, (world) => void (world.finderVaults = [{ ...STEAK, tvlUsd: 1_000_000 }]), /Kein passender Vault für USDC auf Base/],
    ['Gebühr', {}, (world) => void (world.vaultCost = { deposit: 0.5, withdraw: 0.5 }), /Kein passender Vault für USDC auf Base/],
  ];
  for (const [name, patch, prepare, why] of cases) {
    now = START;
    const world = makeWorld([dca({ park: true, everyHours: 168, ...patch })]);
    world.finderVaults = [STEAK];
    prepare(world);
    const state = world.runner.state('bot-dca-1');
    await world.runner.run();
    await world.runner.run();
    assert.equal(inVault(world), 0, name);
    assert.match(state.parkNote ?? '', why, name);
  }
});

test('Geld arbeitet bis zum Kauf: Zahlt ein anderer Vault klar mehr, zieht das Geld um', async () => {
  const world = makeWorld([dca({ park: true, everyHours: 168 })]);
  world.finderVaults = [STEAK];
  const state = world.runner.state('bot-dca-1');
  await world.runner.run();
  await world.runner.run();
  // a little more is no reason, 2 points are
  world.finderVaults = [STEAK, { ...STEAK, id: 'better', name: 'Better USDC', apy: 6, apyBase: 6, apyMean30d: 6 }];
  now += DAY;
  await world.runner.run();
  assert.equal(state.vault!.name, 'Steak USDC');
  world.finderVaults = [STEAK, { ...STEAK, id: 'better', name: 'Better USDC', apy: 7.2, apyBase: 7.2, apyMean30d: 7.2 }];
  now += DAY;
  await world.runner.run();
  assert.equal(state.vault, undefined);
  assert.equal(inWallet(world), 950);
  now += 10 * 60_000;
  await world.runner.run();
  assert.equal(state.vault!.name, 'Better USDC');
  assert.equal(inVault(world), 950);
});

test('Geld arbeitet bis zum Kauf: Die Vorschau nennt Vault, Zinsen und Gas', async () => {
  const world = makeWorld([]);
  world.finderVaults = [STEAK];
  const preview = await world.runner.parkPreview({ id: 'new', chainId: '8453', token: USDC, amount: '1000', buyAmount: '50', everyHours: 168 });
  assert.equal(preview.name, 'Steak USDC');
  assert.equal(preview.amount, 1000);
  assert.equal(preview.loose, 1000);
  assert.ok(Math.abs(preview.forecast.interestUsd - 500 * 0.05 * (140 / 365)) < 0.01);
  await assert.rejects(world.runner.parkPreview({ id: 'new', chainId: '8453', token: WETH }), /Kein passender Vault für WETH auf Base/);
});

test('Geld arbeitet bis zum Kauf: Was andere Bots zum Zahlen brauchen, bleibt im Wallet', async () => {
  // an order without a vault, a second plan twice as fast and the gas guard pay with the same 1,000 USDC
  const other = dca({ id: 'bot-dca-2', everyHours: 84 });
  const guard = { ...order(), id: 'bot-gas-1', kind: 'gas', chains: ['8453'], minUsd: 3, targetUsd: 10 } as unknown as BotSettings;
  const paused = order({ id: 'bot-order-2', type: 'limit-buy', priceUsd: 2000, buyAmount: '500', enabled: false });
  const world = makeWorld([dca({ park: true, everyHours: 168 }), other, order({ type: 'limit-buy', priceUsd: 2500, buyAmount: '300', maxTradeUsd: 500, maxDayUsd: 500 }), guard, paused]);
  world.finderVaults = [STEAK];
  await world.runner.run();
  assert.equal(world.sent.length, 2);
  assert.equal(inWallet(world), 900);
  await world.runner.run();
  // (900 - 300 - 10) / 3
  assert.ok(Math.abs(inVault(world) - 590 / 3) < 0.001, String(inVault(world)));
  // once the second plan has its own share in a vault, nothing moves any more
  world.runner.state('bot-dca-1').parkLookAt = undefined;
  await world.runner.run();
  assert.ok(Math.abs(inVault(world) - 590 / 3) < 0.001, String(inVault(world)));
  // an order leaves the plan its next buy
  const scarce = makeWorld([order({ type: 'limit-buy', priceUsd: 2500, buyAmount: '980', maxTradeUsd: 1000, maxDayUsd: 1000, park: true }), dca({ startAt: START + DAY })]);
  scarce.runner.state('bot-dca-1').nextAt = START + DAY;
  scarce.finderVaults = [STEAK];
  await scarce.runner.run();
  assert.equal(inVault(scarce), 950);
  // everything is spoken for: it says so
  const spoken = makeWorld([dca({ park: true, startAt: START + DAY }), order({ type: 'limit-buy', priceUsd: 2500, buyAmount: '1000', maxTradeUsd: 1000, maxDayUsd: 1000 })]);
  spoken.runner.state('bot-dca-1').nextAt = START + DAY;
  spoken.finderVaults = [STEAK];
  await spoken.runner.run();
  assert.equal(inVault(spoken), 0);
  assert.match(spoken.runner.state('bot-dca-1').parkNote!, /brauchen deine anderen Bots/);
});

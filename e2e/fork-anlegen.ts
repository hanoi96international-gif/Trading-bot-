// Check against a fork of a chain (real pools and contracts, no real money): the app's swap and „Position anlegen“
// (src/app/trader.ts) for each DEX of the bot there, wrapped gas coin/stablecoin pools with only the stablecoin in
// (the app swaps the right part), Aero staked in its gauge. A fresh random wallet gets the gas coin from anvil.
// FORK_SWAPS=NBIS,gAIX (or 1 for all) only swaps and opens no position: the way comes from the real chain (reads only; a
// fork loads every storage slot of all the pools one by one, 11 min on the Robinhood Chain), the swap is sent on the fork.
// FORK_DEAL=1 puts 2000 USDC into the wallet instead of swapping (fewer requests to the public RPC).
// FORK_CHAIN=8453 (Base, default), 1 (Ethereum), 10 (OP Mainnet), 56 (BNB Chain), 137 (Polygon), 42161 (Arbitrum), 43114 (Avalanche), 196 (X Layer), 5000 (Mantle), 999 (HyperEVM), 57073 (Ink), 4663
// (Robinhood Chain) or 130 (Unichain); FORK_URL overrides the RPC, FORK_DEXES=aero,uniswap-v3 picks DEXes. npm run fork:anlegen
// FORK_REBALANCE=1 then also rebalances with the computer bot (src/index.ts): a position of 300 of the stablecoin just
// outside the price in the pool of the first plain V3 DEX (no gauge, farm or wallet rewards) is out of range at once;
// the bot withdraws it, swaps about half and mints a new position around the price (X Layer and Ink, December 2026).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, NonceManager, Wallet, formatUnits, getAddress, keccak256, parseEther, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { dexAdapter, isV3Style } from '../src/dex-adapter.ts';
import { FEE_POOL_KEY, hasFeePools, type DexId, dexContracts, dexInfo, farmingDex, keyedByTickSpacing, masterChefDex } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { MasterChef } from '../src/masterchef.ts';
import { HybraGauges } from '../src/hybra.ts';
import { rewardServer } from '../src/nest.ts';
import type { Engine } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { type CreatePlan, type PoolInfo, Trader } from '../src/app/trader.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { MarketPrices, mergedPools } from '../src/market-price.ts';
import { PoolListing } from '../src/app/pool-listing.ts';
import type { AppPlatform } from '../src/app/device.ts';
import { SendLock } from '../src/chain.ts';
import { chainLabel } from '../src/chains.ts';

interface ForkChain {
  rpc: string;
  /** Wrapped gas coin and the stablecoin of the pools. */
  wrapped: string;
  stable: string;
  stableSymbol: string;
  /** Gas coins swapped to the stablecoin at the start (worth well over 300 $ per DEX). */
  swapIn: string;
  /**
   * Pools of each DEX to try in turn; `other` is the second token (default: the wrapped gas coin). `nextIdSlot`: storage
   * slot of the position manager's next token id (uint176 _nextId, as in integral-fork.ts). HyperEVM's RPCs answer every
   * block with the newest state, so positions minted on the chain meanwhile get the fork's next ids and may be farmed
   * there already; the fork's counter moves far ahead. `address`: exactly this pool (a Uniswap V4 pool id), as the
   * finder's "Im Bot anlegen" names it. `feePool`: the pair's fee pool (Thena, KittenSwap: no farm, src/dexes.ts).
   */
  targets: { dex: DexId; keys: number[]; other?: string; nextIdSlot?: number; amount?: string; address?: string; feePool?: boolean }[];
  /**
   * Swaps from the stablecoin the app must make on this chain (best way, then sent): `dex` is the DEX the best way
   * must take, if given (Robinhood Chain: Uniswap V4, whose newer UniversalRouter decodes swaps differently).
   */
  swaps?: { token: string; symbol: string; amount: string; dex?: DexId; hook?: boolean }[];
}

const FORK_CHAINS: Record<string, ForkChain> = {
  // Ethereum: Supernova (Algebra Integral, a deployer per tick spacing) with WETH/USDT CL10, its largest farm
  // (December 2026); the app farms the new position for NOVA. Swaps take the app's own quoter (state override).
  '1': {
    rpc: 'https://ethereum-rpc.publicnode.com',
    wrapped: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    stable: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    stableSymbol: 'USDT',
    swapIn: '0.5',
    targets: process.env.FORK_STABLE
      ? // CommunityV3 (since 2.3.3), its largest pool: USDC/TSLAon 2 %, 4.7 million $ on 1 January 2027. With
        // FORK_STABLE=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 FORK_STABLE_SYMBOL=USDC
        [{ dex: 'community-v3', keys: [20000], other: '0xf6b1117ec07684d3958cad8beb1b302bfd21103f' }]
      : [{ dex: 'supernova-cl', keys: [10] }],
  },
  // OP Mainnet: the old Velodrome (since 2.3.3; key = tick spacing), USDC/WETH, 35,000 $ on 1 January 2027
  '10': {
    rpc: 'https://optimism-rpc.publicnode.com',
    wrapped: '0x4200000000000000000000000000000000000006',
    stable: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    stableSymbol: 'USDC',
    swapIn: '1',
    targets: [
      { dex: 'velodrome', keys: [100], amount: '30' },
      { dex: 'aero', keys: [100] },
      { dex: 'uniswap-v3', keys: [500, 3000] },
    ],
  },
  '8453': {
    rpc: 'https://base-rpc.publicnode.com',
    wrapped: '0x4200000000000000000000000000000000000006',
    stable: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    stableSymbol: 'USDC',
    swapIn: '1',
    targets: [
      { dex: 'aero', keys: [100] },
      { dex: 'uniswap-v3', keys: [500, 3000, 100] },
      { dex: 'pancake-v3', keys: [100, 500, 2500] },
      { dex: 'sushi-v3', keys: [500, 3000, 100] },
      // the old Aerodrome (three factories, no gauges any more; since 2.3.3): keys are tick spacings
      { dex: 'aerodrome', keys: [100] },
      { dex: 'aerodrome-2', keys: [1], other: '0x8210c0634ab8f273806e4b7866e9db353773c44b' },
      { dex: 'aerodrome-3', keys: [50] },
    ],
  },
  '56': {
    rpc: 'https://bsc-rpc.publicnode.com',
    wrapped: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    stable: '0x55d398326f99059fF775485246999027B3197955',
    stableSymbol: 'USDT',
    swapIn: '5',
    targets: [
      { dex: 'uniswap-v3', keys: [500, 3000, 100] },
      { dex: 'pancake-v3', keys: [100, 500, 2500] },
      { dex: 'sushi-v3', keys: [500, 3000, 100] },
      // Thena Integral: one pool per pair (key 0), the farm pools give all fees to the voters; the app farms them
      { dex: 'thena-integral', keys: [0] },
      // and its fee pool BTCB/WBNB (about 320,000 $ in December 2026): with FORK_STABLE, see below
      { dex: 'thena-integral', keys: [1], feePool: true },
    ],
  },
  '137': {
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    wrapped: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
    stable: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    stableSymbol: 'USDC',
    swapIn: '25000',
    targets: [
      { dex: 'uniswap-v3', keys: [500, 3000, 100] },
      // SushiSwap's pools with the native USDC are thin; with the bridged one there is money (WETH 0.3 %, January 2027):
      // FORK_STABLE=0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174 FORK_STABLE_SYMBOL=USDC.e FORK_DEXES=sushi-v3
      process.env.FORK_STABLE ? { dex: 'sushi-v3', keys: [3000], other: '0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619' } : { dex: 'sushi-v3', keys: [500, 3000, 100] },
      // Algebra: one pool per pair, the key is always 0
      { dex: 'quickswap-v3', keys: [0] },
    ],
  },
  '42161': {
    rpc: 'https://arb1.arbitrum.io/rpc',
    wrapped: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    stable: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    stableSymbol: 'USDC',
    swapIn: '1',
    targets: [
      { dex: 'camelot-v3', keys: [0] },
      { dex: 'uniswap-v3', keys: [500, 3000, 100] },
    ],
  },
  '43114': {
    rpc: 'https://avalanche-c-chain-rpc.publicnode.com',
    wrapped: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
    stable: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
    stableSymbol: 'USDC',
    swapIn: '160',
    targets: [
      { dex: 'uniswap-v3', keys: [500, 3000, 100] },
      // Pharaoh: pools keyed by tick spacing like Aero
      { dex: 'pharaoh-v3', keys: [10, 5, 50] },
      // Blackhole CLMM: one deployer per tick spacing, the app farms the position (BLACK)
      { dex: 'blackhole-clmm', keys: [200, 50, 1] },
    ],
  },
  // Robinhood Chain: tokenized stocks against USDG (Global Dollar); Uniswap V3 has no WETH/USDG pool of size there
  '4663': {
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
    wrapped: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
    stable: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    stableSymbol: 'USDG',
    swapIn: '0.8',
    targets: [
      { dex: 'aero', keys: [50, 100] },
      { dex: 'uniswap-v3', keys: [500, 3000], other: '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec' },
      // Ramses V3: no quoter on the chain (the app's own in eth_call); USDG/SPY CL1, its largest pool (December 2026)
      { dex: 'ramses-v3', keys: [1], other: '0x117cc2133c37b721f49de2a7a74833232b3b4c0c' },
      // Alandale: built like Nest (one pool per pair, LUTE for the wallet), WETH/USDG; no quoter on the chain either
      { dex: 'alandale', keys: [0] },
      // SushiSwap V3 (since 2.3.3): USDG/META 1 %. (Its largest pool, WETH/USDG 0.05 % with 1.9 million $, has nothing at
      // the price: all its WETH waits at 2,000 to 3,000 $. The app refuses it, as it should.)
      { dex: 'sushi-v3', keys: [10000], other: '0xc0d6457c16cc70d6790dd43521c899c87ce02f35', amount: '30' },
      // PancakeSwap V3: no QuoterV2 on the chain (the app's own, pancakeV3SwapCallback); WETH/USDG 0.05 %, a thin pool
      // (December 2026): 10 USDG
      { dex: 'pancake-v3', keys: [500, 100], amount: '10' },
      // Uniswap V4 without a hook: SPY/USDG 0.01 % by its id (until January 2027 USDG/DKNG, which has run dry)
      {
        dex: 'uniswap-v4',
        keys: [100],
        other: '0x117cc2133c37b721f49de2a7a74833232b3b4c0c',
        address: '0xe1ae6a4c6ccc9f037389a8d50a4f577bde1a9fe01d85d88ecbbd39955ce53288',
      },
      // Uniswap V4 with a hook that takes a part of every swap (0.3 % to the positions, 0.7 % to the hook) and has no say
      // in deposits and withdrawals: Goldstein's gAIX/USDG (December 2026)
      {
        dex: 'uniswap-v4',
        keys: [0],
        other: '0x0a4Be7073bc336e451082502D768E8D644CA780c',
        address: '0xca9668280f36d33e1f2d4718d7d90a3cbcb84dec9a5959af16a98a9616a2fdeb',
      },
      // Uniswap V4 with a hook that only sets the fee of every swap: the pool cbBTC/USDG of Fables, without Fables' own
      // positions (December 2026)
      {
        dex: 'uniswap-v4',
        keys: [0],
        other: '0xcec185eb182c47d1ba1efc84e6959e18cd620be4',
        address: '0xf50a897ae1b4dfdac5a8d573f0d0f59c75832b7832b7e631e1192d1e64019039',
      },
    ],
    swaps: [
      // SPY (Robinhood): Uniswap V4 0.01 % or Alandale, whichever is better at the moment (25.12.2026: Alandale)
      { token: '0x117cc2133c37b721f49de2a7a74833232b3b4c0c', symbol: 'SPY', amount: '100' },
      // V4 pools only the market knows: with a fee that is not usual, and with a hook that takes a part of every swap
      { token: '0x9D9c6684F596F66a64C030B93A886D51Fd4D7931', symbol: 'NBIS', amount: '100', dex: 'uniswap-v4', hook: false },
      { token: '0x4CB1967BF60DEeb4BE4D3274dC319958EFF2f0AA', symbol: 'HAS', amount: '100' },
      { token: '0x0a4Be7073bc336e451082502D768E8D644CA780c', symbol: 'gAIX', amount: '100', dex: 'uniswap-v4', hook: true },
    ],
  },
  '130': {
    rpc: 'https://mainnet.unichain.org',
    wrapped: '0x4200000000000000000000000000000000000006',
    stable: '0x078D782b760474a361dDA0AF3839290b0EF57AD6',
    stableSymbol: 'USDC',
    swapIn: '0.5',
    targets: [{ dex: 'uniswap-v3', keys: [500, 3000, 100] }],
  },
  // X Layer: the wrapped xStocks in Uniswap V3; WQQQX/USDC 0.05 % is the largest (December 2026)
  '196': {
    rpc: 'https://rpc.xlayer.tech',
    wrapped: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
    stable: '0xb6ceceab302e2e4948951ee7843fc24e92933061',
    stableSymbol: 'USDC',
    swapIn: '12',
    targets: [{ dex: 'uniswap-v3', keys: [500], other: '0x4c1ae29c159838fc1b224636e28e086eb69101f7' }],
    swaps: [{ token: '0xe7e553cd128f0011777323a0b44a7b96ea1cb540', symbol: 'wSPYx', amount: '50' }],
  },
  // Mantle: Fluxion (a Uniswap V3 copy) with the wrapped xStocks against USDC; gas in MNT (December 2026)
  '5000': {
    rpc: 'https://rpc.mantle.xyz',
    wrapped: '0x78c1b0C915c4FAA5FffA6CAbf0219DA63d7f4cb8',
    stable: '0x09Bc4E0D864854c6aFB6eB9A9cdF58aC190D0dF9',
    stableSymbol: 'USDC',
    // the WMNT/USDC pool of Fluxion is thin (December 2026): run with FORK_DEAL=1
    swapIn: '600',
    targets: [
      { dex: 'fluxion', keys: [3000], other: '0xc88FcD8B874fDb3256E8B55b3decB8c24EAb4c02' },
      // Agni (since 2.3.3): USDC/USDe 0.01 %, 1.4 million $ on 1 January 2027
      { dex: 'agni', keys: [100], other: '0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34' },
    ],
    swaps: [{ token: '0xdbD9232fee15351068Fe02F0683146e16D9f2cEa', symbol: 'wQQQx', amount: '30', dex: 'fluxion' }],
  },
  // HyperEVM: Project X, HyperSwap V3, Ramses V3 (RAM rewards to the position) and Nest CL (NEST for the wallet, the
  // app tells Nest's server about the new position) with WHYPE/USDC; gas in HYPE (December 2026). Swaps take the app's
  // own quoter (state override at the fork) or Ramses' QuoterV2.
  '999': {
    rpc: 'https://rpc.hypurrscan.io',
    wrapped: '0x5555555555555555555555555555555555555555',
    stable: '0xb88339CB7199b77E23DB6E890353E22632Ba630f',
    stableSymbol: 'USDC',
    swapIn: '20',
    targets: [
      { dex: 'project-x', keys: [500, 3000] },
      { dex: 'hyperswap-v3', keys: [3000, 500] },
      { dex: 'ramses-v3', keys: [5, 100] },
      { dex: 'nest-cl', keys: [0] },
      // KittenSwap: the farm pools (default deployer, one per pair); the app farms the new position for KITTEN
      { dex: 'kittenswap', keys: [0], nextIdSlot: 16 },
      // and its fee pool WHYPE/USDC (about 1 million $ in December 2026)
      { dex: 'kittenswap', keys: [1], feePool: true },
      // Hybra: the first Slipstream with a gauge per pool (WHYPE/USDC CL50); the app stakes the new position for HYBR
      { dex: 'hybra', keys: [50] },
    ],
    swaps: [{ token: '0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463', symbol: 'UBTC', amount: '50' }],
  },
  // Ink: Uniswap V3 with the wrapped SP500 xStock against USDG (December 2026). Aero's WETH pools there hold USDC
  // (CL100), USD₮0 (CL100) or USDC.e (CL50): FORK_STABLE=0x2D270e6886d130D724215A266106e6832161EAEd FORK_STABLE_SYMBOL=USDC
  // for Aero and Uniswap V4 (ETH/USDC)
  '57073': {
    rpc: 'https://rpc-gel.inkonchain.com',
    wrapped: '0x4200000000000000000000000000000000000006',
    stable: '0xe343167631d89B6Ffc58B88d6b7fB0228795491D',
    stableSymbol: 'USDG',
    swapIn: '0.25',
    targets: [
      { dex: 'uniswap-v3', keys: [500], other: '0xe7e553cd128f0011777323a0b44a7b96ea1cb540' },
      { dex: 'aero', keys: [100, 50] },
      { dex: 'uniswap-v4', keys: [500, 3000, 100] },
      { dex: 'uniswap-v3', keys: [500, 3000] },
      // the old Velodrome (since 2.3.3; key = tick spacing): USD₮0/USDG, a thin pool (29,000 $ on 1 January 2027)
      { dex: 'velodrome', keys: [1], other: '0x0200c29006150606b650577bbe7b6248f58470c1', amount: '30' },
    ],
  },
};

const CHAIN_ID = process.env.FORK_CHAIN ?? '8453';
const chain = FORK_CHAINS[CHAIN_ID];
if (!chain) throw new Error(`FORK_CHAIN ${CHAIN_ID}: nur ${Object.keys(FORK_CHAINS).join(', ')}`);
const FORK_URL = process.env.FORK_URL ?? chain.rpc;
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8601);
const ANVIL_RPC = `http://127.0.0.1:${PORT}`;
// FORK_LAG=1: the app talks to a proxy that answers like a public RPC whose nodes lag a block now and then (Ink's
// went back a block within 25 requests, December 2026): a third of the reads, simulations and estimates at the
// newest block see the block before, one at a newer block gets "header not found", eth_blockNumber says one less
const LAG = !!process.env.FORK_LAG;
const RPC = LAG ? `http://127.0.0.1:${PORT + 1}` : ANVIL_RPC;
let lagged = 0;
if (LAG) {
  const { createServer } = await import('node:http');
  const forward = async (body: string) => (await fetch(ANVIL_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).text();
  const head = async () => Number(JSON.parse(await forward('{"jsonrpc":"2.0","id":0,"method":"eth_blockNumber","params":[]}')).result);
  createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', async () => {
      const send = (text: string) => response.writeHead(200, { 'content-type': 'application/json' }).end(text);
      const payload = JSON.parse(body) as { id: number; method: string; params: unknown[] };
      const lagging = Math.random() < 1 / 3;
      const reads = ['eth_call', 'eth_estimateGas', 'eth_getBalance', 'eth_getTransactionCount'];
      if (!lagging || (!reads.includes(payload.method) && payload.method !== 'eth_blockNumber')) return send(await forward(body));
      const behind = (await head()) - 1;
      if (payload.method === 'eth_blockNumber') return send(JSON.stringify({ jsonrpc: '2.0', id: payload.id, result: `0x${behind.toString(16)}` }));
      const index = 1; // the block tag of all four reads
      const tag = payload.params[index];
      if (typeof tag === 'string' && tag.startsWith('0x') && Number(tag) > behind) {
        return send(JSON.stringify({ jsonrpc: '2.0', id: payload.id, error: { code: -32000, message: 'header not found' } }));
      }
      if (tag !== undefined && tag !== 'latest' && tag !== 'pending') return send(await forward(body));
      // the pending nonce stays (a node behind still counts the mempool of the sequencer)
      if (tag === 'pending') return send(await forward(body));
      const params = [...payload.params];
      params[index] = `0x${behind.toString(16)}`;
      lagged++;
      send(await forward(JSON.stringify({ ...payload, params })));
    });
  }).listen(PORT + 1, '127.0.0.1');
}
const WRAPPED = chain.wrapped;
// FORK_STABLE (with FORK_STABLE_SYMBOL) takes another stablecoin of the chain for the deal and the pools; FORK_AMOUNT is
// then what each position gets of it (300; Thena's fee pool BTCB/WBNB: FORK_STABLE=0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c
// FORK_STABLE_SYMBOL=BTCB FORK_AMOUNT=0.001)
const AMOUNT = process.env.FORK_AMOUNT ?? '300';
if (process.env.FORK_STABLE) {
  chain.stable = getAddress(process.env.FORK_STABLE);
  chain.stableSymbol = process.env.FORK_STABLE_SYMBOL ?? 'STABLE';
}
const STABLE = chain.stable;
const NAME = chainLabel(CHAIN_ID);

// public RPCs limit the requests (publicnode: 1200 a minute, and older blocks only with a token): anvil retries a
// refused request after a pause instead of failing
const throttle = ['--retries', '20', '--fork-retry-backoff', '2000'];
const anvil = spawn(ANVIL, ['--fork-url', FORK_URL, '--port', String(PORT), '--silent', ...throttle], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(ANVIL_RPC, Number(CHAIN_ID), { staticNetwork: true });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const key = Wallet.createRandom();
const me = key.address;
await provider.send('anvil_setBalance', [me, `0x${(parseEther(chain.swapIn) + parseEther('5')).toString(16)}`]);

// the app's wallet part, with an engine that only signs; every request goes to the fork, never to the real chain
const settings = defaultSettings();
settings.chains[CHAIN_ID] = { rpcUrl: RPC };
// the app's lock (one transaction at a time, nonce and block of the last one)
const sendLock = new SendLock();
const engine = {
  address: me,
  signerOn: (p: JsonRpcProvider) => key.connect(p),
  sendLock: () => sendLock,
} as unknown as Engine;
const wallet = new WalletHome({
  engine: () => engine,
  settings,
  contracts: DEFAULT_CONTRACTS,
  post: async (url, body) => {
    if (url !== RPC) throw new Error(`nur der Fork: ${url}`);
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    return { status: response.status, body: await response.text() };
  },
});
// Nest's server: the app reports a new position (GET, best effort); here only recorded, never sent
const notices: string[] = [];
// the pools the market knows of a token (DexScreener, read only): V4 pools with another fee or a hook
const market = new MarketPrices(async (url) => {
  const response = await fetch(url);
  return { status: response.status, body: await response.text() };
});
// … and the app's own directory, with those nobody traded in lately
const kept = new Map<string, string>();
const listing = new PoolListing({
  storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) },
  request: async ({ url }: { url: string }) => {
    const response = await fetch(url);
    return { status: response.status, body: await response.text() };
  },
} as unknown as AppPlatform);
const poolsOf = async (chainId: string, token: string) => mergedPools(...(await Promise.all([market.poolsOf(chainId, token), listing.poolsOf(chainId, token)])));
const trader = new Trader(wallet, DEFAULT_CONTRACTS, [], {
  marketPools: poolsOf,
  apiGet: async (url) => {
    notices.push(url);
    return { status: 200, body: '{}' };
  },
});
/** Works out swaps on the real chain with reads only: it has no key that signs, and a plan of `probe` sends nothing. */
const planner = new Trader(
  new WalletHome({
    engine: () => ({ address: me, sendLock: () => new SendLock() }) as unknown as Engine,
    settings: { ...defaultSettings(), chains: { [CHAIN_ID]: { rpcUrl: FORK_URL } } },
    contracts: DEFAULT_CONTRACTS,
    post: async (url, body) => {
      assert.ok(!/eth_send/.test(body), 'an der echten Chain wird nur gelesen');
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      return { status: response.status, body: await response.text() };
    },
  }),
  DEFAULT_CONTRACTS,
  [],
  { marketPools: poolsOf },
);
const erc20 = (address: string) => new Contract(address, ['function balanceOf(address) view returns (uint256)'], provider);
const results: string[] = [];
/** DEXes one of whose pools of the table took no position. Asked for by name (FORK_DEXES), that is no pass. */
const untried = new Set<string>();
/** Pools the app refused as too thin for the amount (shown at the end). */
const refused: string[] = [];
const log = (text: string) => console.log(`  … ${text}`);

// ------------------------------------------------------------------ swap: gas coin to the stablecoin (the best way)
const stableDecimals = Number(await new Contract(STABLE, ['function decimals() view returns (uint8)'], provider).decimals());
const stableUnits = (value: string) => parseUnits(value, stableDecimals);
if (process.env.FORK_DEAL) {
  // fewer requests to the public RPC (or no pool deep enough for the gas coin): the stablecoin straight into the
  // wallet, no swap first. The balances' mapping slot: 9 for Circle's USDC (the top bit is its blacklist flag), else
  // the first of 0…30 whose entry for the wallet becomes its balance
  let found: number | undefined;
  for (const index of [9, ...Array.from({ length: 31 }, (_, i) => i).filter((i) => i !== 9)]) {
    const slot = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [me, index]));
    const before = (await provider.send('eth_getStorageAt', [STABLE, slot, 'latest'])) as string;
    await provider.send('anvil_setStorageAt', [STABLE, slot, zeroPadValue(toBeHex(stableUnits('2000')), 32)]);
    if (((await erc20(STABLE).balanceOf(me)) as bigint) === stableUnits('2000')) {
      found = index;
      break;
    }
    await provider.send('anvil_setStorageAt', [STABLE, slot, zeroPadValue(before, 32)]);
  }
  assert.ok(found !== undefined, `${chain.stableSymbol} per Speicher gesetzt`);
  results.push(`${NAME}: 2.000 ${chain.stableSymbol} per Speicher ins Wallet (Slot ${found}, ohne Tausch)`);
} else {
  const plan = await trader.prepareSwap({ chainId: CHAIN_ID, tokenOut: STABLE, amount: chain.swapIn, slippagePercent: 0.5 });
  console.log(`=== ${NAME} ===\n${plan.lines.join('\n')}`);
  const { received } = await trader.swap(plan, log);
  assert.ok(received >= plan.minOut, 'mindestens der Mindestbetrag');
  results.push(`${NAME}: Tausch ${chain.swapIn} Gas-Coin → ${formatUnits(received, stableDecimals)} ${chain.stableSymbol} (${plan.wayLabel})`);
}

// the gas coin and the deal came without a block (anvil_set…): a node "a block behind" would not show them yet,
// unlike the real chain, where the wallet got them long before
if (LAG) await provider.send('anvil_mine', ['0x3']);

// ------------------------------------------------------------------ swaps from the stablecoin (the best way)
const SWAPS = process.env.FORK_SWAPS;
for (const swap of process.env.FORK_DEXES ? [] : (chain.swaps ?? []).filter((one) => !SWAPS || SWAPS === '1' || SWAPS.split(',').includes(one.symbol))) {
  const plan = await (SWAPS ? planner : trader).prepareSwap({ chainId: CHAIN_ID, tokenIn: STABLE, tokenOut: swap.token, amount: swap.amount, slippagePercent: 0.5, probe: !!SWAPS });
  console.log(`=== ${swap.amount} ${chain.stableSymbol} → ${swap.symbol} ===\n${plan.lines.join('\n')}`);
  if (swap.dex) assert.equal(plan.dex, swap.dex, `bester Weg über ${swap.dex} (ist ${plan.wayLabel})`);
  if (swap.hook !== undefined) assert.equal(plan.hook !== undefined, swap.hook, `Hook auf dem Weg (${plan.wayLabel})`);
  if (plan.hook?.hookPips) assert.ok(plan.warnings.some((line) => line.includes('Hook')), 'die Bestätigung nennt, was der Hook behält');
  const before = (await erc20(swap.token).balanceOf(me)) as bigint;
  const { received } = await trader.swap(plan, log);
  assert.ok(received >= plan.minOut, `${swap.symbol}: mindestens der Mindestbetrag`);
  assert.equal(((await erc20(swap.token).balanceOf(me)) as bigint) - before, received, `${swap.symbol}: im Wallet`);
  results.push(`${NAME}: Tausch ${swap.amount} ${chain.stableSymbol} → ${swap.symbol} über ${plan.wayLabel} (${received} von mindestens ${plan.minOut})`);
}

// ------------------------------------------------------------------ positions: 300 of the stablecoin each, ±5 %
const targets = process.env.FORK_SWAPS ? [] : (process.env.FORK_DEXES ? chain.targets.filter((t) => process.env.FORK_DEXES!.split(',').includes(t.dex)) : chain.targets);
// a DEX without a pool in the table above would pass without anything checked
for (const dex of process.env.FORK_SWAPS ? [] : (process.env.FORK_DEXES?.split(',') ?? [])) assert.ok(targets.some((target) => target.dex === dex), `${dex} auf ${NAME}: kein Pool in der Liste dieser Probe`);
/** Pools the app put a position into (for FORK_REBALANCE). */
const created: PoolInfo[] = [];
for (const { dex, keys, other, nextIdSlot, amount: put = AMOUNT, address, feePool } of targets) {
  if (nextIdSlot !== undefined) {
    const manager = dexContracts(dex, CHAIN_ID)!.positionManager;
    const slot = `0x${nextIdSlot.toString(16)}`;
    const word = BigInt(await provider.send('eth_getStorageAt', [manager, slot, 'latest']));
    const low = (1n << 176n) - 1n;
    const nextId = word & low;
    assert.ok(nextId > 100_000n && nextId < 100_000_000n, `${dex}: nächste Positionsnummer im Speicherplatz ${slot} (${nextId})`);
    await provider.send('anvil_setStorageAt', [manager, slot, `0x${((word & ~low) | (nextId + 50_000_000n)).toString(16).padStart(64, '0')}`]);
  }
  // the first pool of the list that exists and takes 300 of the stablecoin (the app refuses a pool too thin for it)
  let info: PoolInfo | undefined;
  let plan: CreatePlan | undefined;
  for (const key of keys) {
    try {
      const tokens: [string, string] = [getAddress(other ?? WRAPPED), STABLE];
      const found = await trader.poolInfo(
        keyedByTickSpacing(dex) ? { chainId: CHAIN_ID, dex, tokens, tickSpacing: key } : { chainId: CHAIN_ID, dex, tokens, fee: key, address, feePool },
      );
      const stableIs0 = getAddress(found.token0.address) === getAddress(STABLE);
      plan = await trader.planCreate({
        info: found,
        amount0: stableIs0 ? put : '',
        amount1: stableIs0 ? '' : put,
        rangePercent: 5,
        stake: dex === 'aero' || dex === 'hybra' || farmingDex(dex) || masterChefDex(dex),
      });
      info = found;
      break;
    } catch (error) {
      log(`${dex} ${key}: ${(error as Error).message}`);
      // the money of the test is spent: not "no pool"
      if (/hat die Wallet nicht/.test((error as Error).message)) throw error;
      if (/zu wenig Liquidität/.test((error as Error).message)) refused.push(`${NAME} ${dex} ${key}: ${(error as Error).message}`);
    }
  }
  if (!info || !plan) {
    results.push(`– ${dex}: kein passender Pool Gas-Coin/${chain.stableSymbol} auf ${NAME}`);
    untried.add(dex);
    continue;
  }
  console.log(`\n=== ${dex} (Schlüssel ${info.key}) ===\n${plan.lines.join('\n')}`);
  const stableBefore = (await erc20(STABLE).balanceOf(me)) as bigint;
  const result = await trader.create(plan, log);
  const used = stableBefore - ((await erc20(STABLE).balanceOf(me)) as bigint);
  // Uniswap V4 fits the liquidity within a small price band (liquidityWithinBand): up to 1 % stays
  const share = dex === 'uniswap-v4' ? 990n : 997n;
  assert.ok(used > (stableUnits(put) * share) / 1000n && used <= stableUnits(put), `${dex}: ${chain.stableSymbol} eingesetzt ${used}`);
  const npm = new Contract(
    info.dex === 'aero' ? DEFAULT_CONTRACTS.positionManager : dexContracts(info.dex, CHAIN_ID)!.positionManager,
    ['function ownerOf(uint256) view returns (address)', 'function tokenFarmedIn(uint256) view returns (address)'],
    provider,
  );
  const owner = getAddress(await npm.ownerOf(BigInt(result.tokenId)));
  if (dex === 'aero') assert.equal(owner, getAddress(info.gauge!), 'Aero: im Gauge gestakt');
  else if (dex === 'hybra') {
    // Hybra: the NFT lies in the gauge, staked for the wallet (earned() answers only the depositor)
    assert.ok(result.staked, 'Hybra: gestakt');
    assert.equal(owner, getAddress(info.gauge!), 'Hybra: im Gauge');
    assert.ok(await new HybraGauges(provider).stakedFor(info.gauge!, BigInt(result.tokenId), me), 'Hybra: für die Wallet gestakt');
  }
  else if (masterChefDex(dex) && info.gauge) {
    // PancakeSwap with a CAKE farm (BNB Chain): the NFT lies in the MasterChef, booked for the wallet
    assert.ok(result.staked, `${dex}: in die Farm gebracht`);
    assert.equal(owner, getAddress(info.gauge), `${dex}: im MasterChef`);
    assert.equal(await new MasterChef(info.gauge, provider).userOf(BigInt(result.tokenId)), me, `${dex}: für die Wallet gebucht`);
  } else assert.equal(owner, me, `${dex}: Position in der Wallet`);
  if (dexInfo(dex).walletRewards) {
    // Nest counts NEST from its own index: the app tells the server about the mint; Alandale's site reports nothing
    await new Promise((resolve) => setTimeout(resolve, 100));
    const told = notices.some((url) => url.includes('/v3-liquidity?') && url.includes(result.hash));
    if (rewardServer(dex)?.notices) assert.ok(told, `${dex}: Meldung an den Server`);
    else assert.ok(!told, `${dex}: keine Meldung an den Server`);
  }
  if (feePool) {
    assert.equal(info.key, FEE_POOL_KEY, `${dex}: Gebühren-Pool`);
    assert.ok(!info.farm && !result.staked, `${dex}: ohne Farm`);
  } else if (farmingDex(dex)) {
    // farmed: the NFT stays in the wallet, the position manager names the farming center
    assert.ok(info.farm && result.staked, `${dex}: in die Farm gebracht`);
    assert.equal(getAddress(await npm.tokenFarmedIn(BigInt(result.tokenId))), getAddress(info.farm.center), `${dex}: in der Farm`);
  }
  // what the position did not take, in the stablecoin (price = token1 per token0): a few cents to dollars
  const t0 = plan.info.token0;
  const t1 = plan.info.token1;
  const rest0 = Number(formatUnits(result.rest0, t0.decimals));
  const rest1 = Number(formatUnits(result.rest1, t1.decimals));
  const restValue = getAddress(t0.address) === getAddress(STABLE) ? rest0 + rest1 / plan.info.price : rest1 + rest0 * plan.info.price;
  assert.ok(restValue < 9, `${dex}: Rest ${restValue.toFixed(2)} ${chain.stableSymbol} (über 3 %)`);
  created.push(info);
  results.push(
    `${NAME} ${dex}: Position #${result.tokenId} (Pool ${info.key}) mit ${put} ${chain.stableSymbol}, ±5 %${result.staked ? (info.farm || masterChefDex(dex) ? ', in der Farm' : ', gestakt') : ''}, Rest ≈ ${restValue.toFixed(2)} ${chain.stableSymbol}`,
  );
}

// ------------------------------------------------------------------ rebalance with the computer bot (FORK_REBALANCE=1)
const plainV3 = (dex: DexId) =>
  isV3Style(dex) && !dexInfo(dex).gauges && !farmingDex(dex) && !masterChefDex(dex) && !dexInfo(dex).positionRewards && !dexInfo(dex).walletRewards;
if (process.env.FORK_REBALANCE) {
  const info = created.find((c) => plainV3(c.dex) || (hasFeePools(c.dex) && c.key === FEE_POOL_KEY));
  assert.ok(info, 'FORK_REBALANCE: ein Pool eines einfachen V3-DEX');
  const adapter = dexAdapter(info.dex);
  const npmAddress = dexContracts(info.dex, CHAIN_ID)!.positionManager;
  // ethers answers nonce queries from a short cache: two transactions in a row would get the same nonce
  const signer = new NonceManager(key.connect(provider));
  const npm = new Contract(npmAddress, adapter.positionManagerAbi, signer);
  const pool = adapter.pool(info.pool, provider);
  const token = (address: string) =>
    new Contract(address, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], signer);
  const t0 = getAddress(info.token0.address);
  const t1 = getAddress(info.token1.address);
  const stableIs0 = t0 === getAddress(STABLE);
  // only the stablecoin: above the price if it is token0, below it if it is token1
  const [{ tick }, spacingRead] = await Promise.all([pool.slot0(), pool.tickSpacing()]);
  const spacing = Number(spacingRead);
  const current = Number(tick);
  const lower = stableIs0 ? Math.ceil((current + spacing) / spacing) * spacing : Math.floor((current - spacing) / spacing) * spacing - 10 * spacing;
  const upper = lower + 10 * spacing;
  // what is left of the stablecoin after the creates, at most 300
  const left = (await token(STABLE).balanceOf(me)) as bigint;
  const amount = left < stableUnits(AMOUNT) ? (left * 9n) / 10n : stableUnits(AMOUNT);
  assert.ok(amount >= stableUnits(AMOUNT) / 15n, `FORK_REBALANCE: nur ${formatUnits(left, stableDecimals)} ${chain.stableSymbol} übrig`);
  const send = async (tx: Promise<{ hash: string; wait: () => Promise<{ status: number | null; logs: readonly { address: string; topics: readonly string[] }[] } | null> }>) => {
    const receipt = await (await tx).wait();
    assert.equal(receipt?.status, 1, 'Transaktion gescheitert');
    return receipt!;
  };
  await send(token(STABLE).approve(npmAddress, amount));
  const mintTx = {
    to: npmAddress,
    from: me,
    data: adapter.mintData({
      token0: t0,
      token1: t1,
      key: info.key,
      tickLower: lower,
      tickUpper: upper,
      amount0Desired: stableIs0 ? amount : 0n,
      amount1Desired: stableIs0 ? 0n : amount,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: me,
      deadline: 2n ** 40n,
    }),
  };
  // the reason, should it fail (a receipt does not carry it), and room above the estimate (cold slots of the fork)
  await provider.call(mintTx);
  const gasLimit = ((await provider.estimateGas(mintTx)) * 3n) / 2n;
  const receipt = await send(signer.sendTransaction({ ...mintTx, gasLimit }));
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const minted = receipt.logs.find((l) => getAddress(l.address) === getAddress(npmAddress) && l.topics[0] === TRANSFER);
  const id = BigInt(minted!.topics[3]!);
  console.log(`\n=== Rebalance ${info.dex}: Position #${id}, Tick ${current}, Bereich ${lower}..${upper} (nur ${chain.stableSymbol}) ===`);
  const before = [await token(t0).balanceOf(me), await token(t1).balanceOf(me)] as bigint[];

  const work = mkdtempSync(join(tmpdir(), 'fork-rebalance-'));
  const stateFile = join(work, 'fork.json');
  const bot = fileURLToPath(new URL('..', import.meta.url));
  const child = spawn(join(bot, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
    cwd: bot,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      RPC_URL: RPC,
      DEX: info.dex,
      TESTMODUS: 'nein',
      WARTEZEIT_SEKUNDEN: '0',
      PRUEF_INTERVALL_SEKUNDEN: '5',
      RANGE_BREITE_PROZENT: '3',
      PRIVATE_KEY: key.privateKey,
      POSITION_ID: id.toString(),
      ZUSTAND_DATEI: stateFile,
      ENV_DATEI: join(work, 'keine.env'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const onData = (chunk: Buffer) => {
    output += chunk.toString();
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`  [Bot] ${line}`);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  const started = Date.now();
  const readState = () => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as BotState) : undefined);
  while (!(readState()?.history.length === 1 && !readState()?.rebalance) && child.exitCode === null) {
    if (Date.now() - started > 600_000) {
      child.kill('SIGKILL');
      throw new Error('Rebalance: Zeitüberschreitung');
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill('SIGINT');
  assert.equal(await exited, 0, 'Bot beendet sauber');
  const state = readState()!;
  const next = BigInt(state.tokenId!);
  assert.notEqual(next, id, 'neue Position');
  const position = await npm.positions(next);
  const now = Number((await pool.slot0()).tick);
  assert.ok(Number(position.tickLower) <= now && now < Number(position.tickUpper), 'neuer Bereich enthält den Preis');
  assert.equal(getAddress(await npm.ownerOf(next)), me, 'neue Position in der Wallet');
  assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
  const after = [await token(t0).balanceOf(me), await token(t1).balanceOf(me)] as bigint[];
  assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest token0 = Wallet-Änderung');
  assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest token1 = Wallet-Änderung');
  // what stayed outside the position, in the stablecoin at the pool price: under 1 % of what went in
  const sqrt = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
  const raw1Per0 = sqrt * sqrt;
  const rest0 = Number(BigInt(state.leftover0));
  const rest1 = Number(BigInt(state.leftover1));
  const restRaw = stableIs0 ? rest0 + rest1 / raw1Per0 : rest1 + rest0 * raw1Per0;
  const rest = restRaw / 10 ** stableDecimals;
  const put = Number(formatUnits(amount, stableDecimals));
  assert.ok(rest < put / 100, `Rest ${rest.toFixed(2)} ${chain.stableSymbol} von ${put.toFixed(2)}`);
  assert.ok(!output.includes('Quoter nicht verfügbar'), 'Quotes mit dem Quoter');
  assert.ok(/Getauscht: /.test(output), 'getauscht');
  results.push(
    `${NAME} ${info.dex}: Rebalance mit dem Rechner-Bot, Position #${id} (${put.toFixed(2)} ${chain.stableSymbol}) → #${next} um den Preis (±3 %), Rest ≈ ${rest.toFixed(2)} ${chain.stableSymbol}`,
  );
}

if (LAG) results.push(`${lagged} Antworten vom Stand des Blocks davor (Node hinterher), trotzdem durchgelaufen`);
console.log(`\nFork-Prüfung bestanden:\n${results.map((line) => (line.startsWith('–') ? line : `✔ ${line}`)).join('\n')}`);
if (refused.length) console.log(`Abgelehnt (zu dünn):\n${refused.map((line) => `• ${line}`).join('\n')}`);
if (process.env.FORK_DEXES) assert.equal([...untried].join(', '), '', 'auf diesen DEXen wurde nichts angelegt: anderen Pool in die Liste dieser Probe');
process.exit(0);

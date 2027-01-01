// Test of the app in Chromium: the real page (dist/web) with a stand-in for the Android side (storage, key vault,
// HTTP, alarms), against a local anvil chain with the real Aero contracts. No real money.
// Preparation: e2e/vorbereiten.sh, then: npm run build:web && npm run test:app
import { DIRECTORY_URL, packDirectory, readDirectory } from '../src/pool-directory.ts';
import { serveJobs, spoilAnswers } from './suche/haken.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HDNodeWallet,
  AbiCoder,
  Contract,
  ContractFactory,
  Interface,
  JsonRpcProvider,
  MaxUint256,
  Mnemonic,
  type Signer,
  Transaction,
  NonceManager,
  Wallet,
  formatUnits,
  getAddress,
  keccak256,
  ZeroAddress,
  parseUnits,
  toBeHex,
  verifyMessage,
  verifyTypedData,
} from 'ethers';
import { KEYS, TestWallet, createPool, deploy, deployAero } from './deploy.ts';
import qrcode from 'qrcode-generator';
import { tmpdir } from 'node:os';
import { unpackKeys } from '../src/app/vault-secret.ts';
import { chainInfo } from '../src/chains.ts';
import { fundAddresses } from '../src/fund-tokens.ts';
import { decodeBase58, decodeBase64, encodeBase58, encodeBase64, publicKeyBytes, u64Bytes } from '../src/solana/base.ts';
import { parseClmmPool } from '../src/solana/clmm-programs.ts';
import { exportPrivateKey, newSolanaKeypair, solanaFromMnemonic } from '../src/solana/keys.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
  USDC_MINT,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  setComputeUnitPrice,
} from '../src/solana/programs.ts';
import { SOLANA_RPCS } from '../src/solana/rpc.ts';
import { V2_PAIRS, emptyChainPost } from './leere-chains.ts';
import { MULTICALL3_CODE } from '../src/multicall3-code.ts';
import { AGENT_TYPES, HLP_VAULT, HYPE_SYSTEM_ADDRESS, L1_DOMAIN, SPOT_SEND_FIELDS, USD_CLASS_TRANSFER_FIELDS, actionHash, systemAddress } from '../src/hypercore.ts';
import { RFQ_PROGRAM } from '../src/solana/rfq.ts';
import { addSignature, compileLegacyMessage, parseTransaction, serializeTransaction, unsignedTransaction } from '../src/solana/tx.ts';
import { parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { CORE_PROGRAM } from '../src/solana/nft.ts';
import { MOCK_JUPITER_PROGRAM, SolanaMock, mockSwapData } from './solana-mock.ts';
import { startMockRelay } from './walletconnect-relay.ts';
import { SignClient } from '@walletconnect/sign-client';
import { ed25519 } from '@noble/curves/ed25519';
import WebSocket from 'ws';
import { type EnterDecision, LIVE_LEVEL, OWN_TRADES_FOR_LIVE, parseLearner, serializeLearner } from '../src/trading/learner.ts';
import { unlistedCoinbase } from '../src/app/stock-market.ts';
import { stockTokenAt } from '../src/stock-tokens.ts';
import { DEXSCREENER_CHAINS } from '../scripts/dexscreener.mjs';
import { usMarketOpen } from '../src/buyable.ts';
import { COINBASE_LAST_NUMBER } from '../src/coinbase-tokens.ts';
import { parseWorth } from '../src/app/worth-history.ts';
import { positionResult } from '../src/pnl.ts';
import { rwaTokenAt } from '../src/rwa.ts';
import { RWA_POOLS } from '../src/rwa-data.ts';
import type { Stats } from '../src/state.ts';
import { asQuoteV3 } from '../test/helpers/relay-v3.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WEB = join(ROOT, 'dist', 'web');
const SHOTS = process.env.SCREENSHOTS ?? join(ROOT, 'dist', 'screenshots');
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8547);
const RPC = `http://127.0.0.1:${PORT}`;
const ORIGIN = 'https://appassets.androidplatform.net';
const AERO = 'https://aero.xyz';
/** The clock of the page. The test reads the same one: around midnight the two had different days, months and years. */
const ZONE = 'Europe/Berlin';
process.env.TZ = ZONE;
/** Page of the BTC pool of the finder, as DefiLlama's details give it (see __apiRequest). */
const BTC_POOL_PAGE = `https://app.aero.xyz/pools/8453-0x${'11'.repeat(20)}`;
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SEED = 'test test test test test test test test test test test junk';

// (a build that broke off leaves app.js alone, and the page stays empty)
if (!['app.js', 'index.html', 'style.css'].every((file) => existsSync(join(WEB, file)))) {
  console.error('dist/web fehlt oder ist unvollständig: zuerst npm run build:web (und auf seinen Rückgabewert achten)');
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

// ------------------------------------------------------------------ chain with the real contracts
const anvil = spawn(ANVIL, ['--chain-id', '8453', '--disable-code-size-limit', '--port', String(PORT), '--silent'], {
  stdio: 'ignore',
});
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
// (with the port taken it ends at once, and the test would play on the chain of another run)
const chainEnded = (port: number) => (code: number | null) => {
  console.error(`anvil auf Port ${port} hat sich beendet (${code}). Ist der Port belegt?`);
  process.exit(1);
};
anvil.on('exit', chainEnded(PORT));
process.on('exit', () => anvil.kill());
for (let i = 0; ; i++) {
  try {
    await new JsonRpcProvider(RPC, 8453, { staticNetwork: true }).getBlockNumber();
    break;
  } catch {
    if (i > 100) throw new Error('anvil startet nicht');
    await sleep(100);
  }
}

// Multicall3 at its address on every real chain (the app batches its reads through it)
await new JsonRpcProvider(RPC, 8453, { staticNetwork: true }).send('anvil_setCode', [
  '0xcA11bde05977b3631167028862bE2a173976CA11',
  MULTICALL3_CODE,
]);

// a second chain stands in for HyperEVM (chain 999): the app reaches it under HyperEVM's real RPC addresses (see
// __nodePost), HyperCore above it is played by the test (see __apiRequest)
const HYPER_PORT = Number(process.env.E2E_HYPER_PORT ?? PORT + 40);
const HYPER_RPC = `http://127.0.0.1:${HYPER_PORT}`;
const hyperAnvil = spawn(ANVIL, ['--chain-id', '999', '--port', String(HYPER_PORT), '--silent'], { stdio: 'ignore' });
hyperAnvil.on('exit', chainEnded(HYPER_PORT));
process.on('exit', () => hyperAnvil.kill());
const hyperProvider = new JsonRpcProvider(HYPER_RPC, 999, { staticNetwork: true });
for (let i = 0; ; i++) {
  try {
    await hyperProvider.getBlockNumber();
    break;
  } catch {
    if (i > 100) throw new Error('anvil für HyperEVM startet nicht');
    await sleep(100);
  }
}
await hyperProvider.send('anvil_setCode', [
  '0xcA11bde05977b3631167028862bE2a173976CA11',
  MULTICALL3_CODE,
]);
// (no real chain is at block 0: the app takes a node that says so for one that has lost its chain)
await hyperProvider.send('anvil_mine', ['0x1']);
const HYPEREVM_RPCS = ['https://rpc.hyperliquid.xyz/evm', 'https://rpc.hypurrscan.io'];
const BASE_RPCS = [chainInfo('8453')!.rpcUrl, ...(chainInfo('8453')!.fallbackRpcUrls ?? [])];

const d = await deployAero(RPC);
const provider = d.provider;
const { pool, gauge, token0, token1 } = await createPool(d, d.weth, d.usdc, 100, 3000);
// AERO/USDC pool, so the bot can swap rewards when it compounds
const aeroPool = await createPool(d, d.aero, d.usdc, 200, 1);
// a second WETH/USDC pool (CL50): the pool finder shows it as the better pool, the app opens a position there
const pool50 = await createPool(d, d.weth, d.usdc, 50, 3000);
const npmAddress = await d.npm.getAddress();
const routerAddress = await d.router.getAddress();
const gaugeAddress = await gauge.getAddress();
const isWethToken0 = (await token0.symbol()) === 'WETH';

const lp = new TestWallet(KEYS[1]!, provider);
const bot = new TestWallet(KEYS[2]!, provider);
const trader = new TestWallet(KEYS[3]!, provider);
const weth = (value: string) => parseUnits(value, 18);
const usdc = (value: string) => parseUnits(value, 6);
const amounts = (wethAmount: string, usdcAmount: string): [bigint, bigint] =>
  isWethToken0 ? [weth(wethAmount), usdc(usdcAmount)] : [usdc(usdcAmount), weth(wethAmount)];
for (const wallet of [lp, bot, trader]) {
  const big = wallet !== bot;
  await (await d.weth.mint(wallet.address, weth(big ? '100000' : '10'))).wait();
  await (await d.usdc.mint(wallet.address, usdc(big ? '300000000' : '50000'))).wait();
}
await (await d.aero.mint(lp.address, weth('10000000'))).wait();

async function tick(): Promise<number> {
  return Number((await pool.slot0()).tick);
}

async function approveMax(token: Contract, signer: Signer, spender: string): Promise<void> {
  await (await (token.connect(signer) as Contract).approve(spender, MaxUint256)).wait();
}

async function mint(
  signer: Wallet,
  tokens: [Contract, Contract],
  tickSpacing: number,
  tickLower: number,
  tickUpper: number,
  [amount0, amount1]: [bigint, bigint],
): Promise<bigint> {
  await approveMax(tokens[0], signer, npmAddress);
  await approveMax(tokens[1], signer, npmAddress);
  const receipt = await (
    await (d.npm.connect(signer) as Contract).mint({
      token0: await tokens[0].getAddress(),
      token1: await tokens[1].getAddress(),
      tickSpacing,
      tickLower,
      tickUpper,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: signer.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  for (const log of receipt.logs) {
    if (log.address === npmAddress && log.topics[0] === TRANSFER && log.topics.length === 4 && BigInt(log.topics[1]) === 0n) {
      return BigInt(log.topics[3]);
    }
  }
  throw new Error('keine Positions-ID');
}

function sqrtAtTick(t: number): bigint {
  return BigInt(Math.floor(Math.sqrt(1.0001 ** t) * 2 ** 48)) * 2n ** 48n;
}

/** Moves the pool price to `target` with one big trade (the price limit stops it there); the CL100 pool by default. */
async function moveTo(target: number, tickSpacing = 100): Promise<void> {
  const now = tickSpacing === 100 ? await tick() : Number((await pool50.pool.slot0()).tick);
  if (now === target) return;
  const zeroForOne = target < now;
  const [tokenIn, tokenOut] = zeroForOne ? [token0, token1] : [token1, token0];
  await approveMax(tokenIn, trader, routerAddress);
  await (
    await (d.router.connect(trader) as Contract).exactInputSingle({
      tokenIn: await tokenIn.getAddress(),
      tokenOut: await tokenOut.getAddress(),
      tickSpacing,
      recipient: trader.address,
      deadline: 2n ** 40n,
      amountIn: (await tokenIn.symbol()) === 'WETH' ? weth('50000') : usdc('150000000'),
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: sqrtAtTick(target),
    })
  ).wait();
}

async function mine(blocks: number, seconds = 2): Promise<void> {
  for (let i = 0; i < blocks; i++) {
    await provider.send('evm_increaseTime', [seconds]);
    await provider.send('evm_mine', []);
  }
}

async function positionOf(id: bigint): Promise<{ tickLower: number; tickUpper: number; liquidity: bigint }> {
  const p = await d.npm.positions(id);
  return { tickLower: Number(p.tickLower), tickUpper: Number(p.tickUpper), liquidity: p.liquidity as bigint };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Number of a German percentage like „1.234,5 %“; NaN for „–“. */
function percentOf(text: string): number {
  const digits = text.replace(/[^\d,−-]/g, '').replace(',', '.').replace('−', '-');
  return digits ? Number(digits) : NaN;
}

const results: string[] = [];
function ok(message: string): void {
  results.push(`✔ ${message}`);
  console.log(`✔ ${message}`);
}

// market liquidity in both pools (partly staked), and the bot's position (±3 %, not staked)
{
  const start = await tick();
  await mint(lp, [token0, token1], 100, Math.floor((start - 30_000) / 100) * 100, Math.floor((start + 30_000) / 100) * 100, amounts('2000', '6000000'));
  // part of the market liquidity is staked, like in the real pools (the AERO-APR depends on the staked share)
  const stakedId = await mint(lp, [token0, token1], 100, Math.floor((start - 2_000) / 100) * 100, Math.floor((start + 2_000) / 100) * 100, amounts('50', '150000'));
  await (await (d.npm.connect(lp) as Contract).approve(gaugeAddress, stakedId)).wait();
  await (await (gauge.connect(lp) as Contract).deposit(stakedId)).wait();
  const aeroIsToken0 = (await aeroPool.token0.symbol()) === 'AERO';
  const aeroTick = Number((await aeroPool.pool.slot0()).tick);
  await mint(
    lp,
    [aeroPool.token0, aeroPool.token1],
    200,
    Math.floor((aeroTick - 40_000) / 200) * 200,
    Math.floor((aeroTick + 40_000) / 200) * 200,
    aeroIsToken0 ? [weth('1000000'), usdc('1000000')] : [usdc('1000000'), weth('1000000')],
  );
  const tick50 = Number((await pool50.pool.slot0()).tick);
  await mint(lp, [token0, token1], 50, Math.floor((tick50 - 20_000) / 50) * 50, Math.floor((tick50 + 20_000) / 50) * 50, amounts('500', '1500000'));
}
const base = Math.floor((await tick()) / 100) * 100;
const firstId = await mint(bot, [token0, token1], 100, base - 300, base + 300, amounts('1', '3000'));
// trading fees for the position
for (let i = 0; i < 2; i++) {
  await moveTo(base + 200);
  await moveTo(base - 200);
}
await moveTo(base);
// history for the APR: the pool tape reports fees of about 0.06 $ per second; the gauge tape has recorded the
// settles of the trades above, and 15 minutes pass
{
  const [fee0, fee1] = amounts('0.00001', '0.03');
  await (await d.poolTape.setFeeRate(await pool.getAddress(), fee0, fee1)).wait();
}
await mine(5, 180);

// Merkl's Distributor for the harvest bot (a mock with the real proof check; the test sets the root of its tree)
const merkl = await deploy(d.deployer, 'Mocks', [], {}, 'MockMerklDistributor');
const merklAddress = await merkl.getAddress();

// Uniswap V3 next to Aero (factory, position manager and a WETH/USDC pool 0.3 % at the price of the CL100 pool): the
// finder's APR by range of a pool without a gauge reads its liquidity at the price. Router and quoter stay at Base's
// addresses without code here, so swaps keep the ways they had
const UNI = fileURLToPath(new URL('./.soldeps/node_modules/@uniswap', import.meta.url));
async function deployUniswap(path: string, args: unknown[]): Promise<Contract> {
  const artifact = JSON.parse(readFileSync(`${UNI}/${path}`, 'utf8')) as { abi: unknown[]; bytecode: string };
  const contract = await new ContractFactory(artifact.abi as never, artifact.bytecode, d.deployer).deploy(...args);
  await contract.waitForDeployment();
  return contract as unknown as Contract;
}
const uniFactory = await deployUniswap('v3-core/artifacts/contracts/UniswapV3Factory.sol/UniswapV3Factory.json', []);
const uniNpm = await deployUniswap('v3-periphery/artifacts/contracts/NonfungiblePositionManager.sol/NonfungiblePositionManager.json', [
  await uniFactory.getAddress(),
  await d.weth.getAddress(),
  await d.deployer.getAddress(),
]);
const uniNpmAddress = await uniNpm.getAddress();
{
  const [address0, address1] = [await token0.getAddress(), await token1.getAddress()];
  await (await uniNpm.createAndInitializePoolIfNecessary(address0, address1, 3000, (await pool.slot0()).sqrtPriceX96)).wait();
  const uniTick = Math.floor(Number((await pool.slot0()).tick) / 60) * 60;
  await approveMax(token0, lp, uniNpmAddress);
  await approveMax(token1, lp, uniNpmAddress);
  await (
    await (uniNpm.connect(lp) as Contract).mint({
      token0: address0,
      token1: address1,
      fee: 3000,
      tickLower: uniTick - 6_000,
      tickUpper: uniTick + 6_000,
      amount0Desired: amounts('100', '300000')[0],
      amount1Desired: amounts('100', '300000')[1],
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: lp.address,
      deadline: 2n ** 40n,
    })
  ).wait();
}

// ------------------------------------------------------------------ the app in Chromium
const contracts = JSON.stringify({
  uniswap: {
    positionManager: uniNpmAddress,
    swapRouter: '0x2626664c2603336E57B271c5C0b26F421741e481',
    quoter: '0x3d4e44Eb1374240CE5F1B871ab261CD16335B76a',
  },
  positionManager: npmAddress,
  swapRouter: routerAddress,
  quoter: await d.quoter.getAddress(),
  swapPriorityFeeGwei: 0,
  rewardToken: await d.aero.getAddress(),
  merklDistributor: merklAddress,
  // the local WETH stands in for Base's (the portfolio trader buys it for ETH)
  wrappedGas: await d.weth.getAddress(),
  // a position that looks gone leaves the app after a few seconds here (3 minutes in the app)
  endingConfirmSeconds: 4,
  // the test adds the wallet's positions one by one (the scenario "Neues Gerät" at the end lets the app find them)
  findPositions: false,
  // the pool switcher moves once another pool stayed better this long (a day in the app)
  switchHoldSeconds: 5,
  pagePauseMs: 20,
});

/** Stand-in for the Java side (NativeBridge.java); runs in the page before the app. */
function fakeNative({ contractsJson, finderTokensJson }: { contractsJson: string; finderTokensJson: string }): void {
  const w = window as any;
  const store: Record<string, string> = JSON.parse(localStorage.getItem('__fake') ?? '{}');
  const save = () => localStorage.setItem('__fake', JSON.stringify(store));
  if (!store.vertraege) {
    store.vertraege = contractsJson;
    save();
    // CycleWatch.java started the page again because a check hung: the new page writes it into its log
    w.__restartNote = 'Der Prüflauf kam seit 7 min nicht weiter';
  }
  w.__timers = 0;
  w.__notifications = [];
  w.__cycles = { begin: 0, end: 0, summary: '' };
  w.__operations = [];
  w.__lock = { available: true, enabled: true, timeoutSeconds: 60, confirmTransactions: true };
  w.__auths = [];
  w.__bot = { enabled: false, keepAwake: false };
  // Updater.java: no update until the test looks for one
  w.__update = { currentCode: 7, currentName: '1.0.0-test', notes: [], available: false, state: 'idle', progress: 0 };
  w.AeroNative = {
    storageGet: (key: string) => (key in store ? store[key] : null),
    storageSet: (key: string, value: string) => {
      store[key] = String(value);
      save();
      return true;
    },
    storageRemove: (key: string) => {
      delete store[key];
      save();
    },
    vaultLoad: () => {
      // like the Keystore right after a restart of the phone or after a broken update
      if (localStorage.getItem('__tresorKaputt')) throw new Error('Java exception was raised during method invocation');
      return store.__tresor ?? null;
    },
    vaultSave: (secret: string) => {
      store.__tresor = secret;
      save();
      return true;
    },
    vaultClear: () => {
      delete store.__tresor;
      save();
    },
    httpPost: (id: number, url: string, body: string) => {
      w.__posts = (w.__posts ?? 0) + 1;
      w.__nodePost(url, body).then(
        (response: { status: number; body: string }) => w.__aeroHttp(id, response.status, response.body, null),
        (error: Error) => w.__aeroHttp(id, 0, null, String(error?.message ?? error)),
      );
    },
    // Http.request (NativeBridge.httpRequest): Relay and KyberSwap, played by the test (see __apiRequest)
    httpRequest: (id: number, method: string, url: string, body: string, headersJson: string) => {
      w.__apiRequest(method, url, body, headersJson).then(
        (response: { status: number; body: string }) => w.__aeroHttp(id, response.status, response.body, null),
        (error: Error) => w.__aeroHttp(id, 0, null, String(error?.message ?? error)),
      );
    },
    // Yields.java: a few pools of DefiLlama's list; every reading counts (the app reads it at each start)
    yieldPools: (id: number) => {
      const calls = Number(localStorage.getItem('__yieldCalls') ?? '0') + 1;
      localStorage.setItem('__yieldCalls', String(calls));
      if (localStorage.getItem('__offline')) {
        setTimeout(() => w.__aeroHttp(id, 0, '', 'Netzwerkfehler'), 50);
        return;
      }
      const pool = (id: string, chain: string, project: string, symbol: string, apy: number, apy30: number, tvl: number) => ({
        pool: id,
        chain,
        project,
        symbol,
        count: 90,
        underlyingTokens: ['0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002'],
        tvlUsd: tvl,
        apy,
        apyBase: apy / 4,
        apyReward: (apy * 3) / 4,
        apyMean30d: apy30,
        volumeUsd1d: tvl / 3,
        exposure: 'multi',
      });
      // the WETH/USDC pools of the local chain (standing in for Base): their real token addresses and keys
      const local = JSON.parse(finderTokensJson) as string[];
      // (TVL and rewards as the local chain has them: where they differ by more than a fifth, the chain's count)
      const list = [
        pool('btc-aero', 'Base', 'aero-slipstream', 'cbBTC-USDC', 40 + calls, 35, 12_000_000),
        pool('btc-uni', 'Arbitrum', 'uniswap-v3', 'WBTC-WETH', 22, 18, 40_000_000),
        { ...pool('eth-aero', 'Base', 'aero-slipstream', 'WETH-USDC', 55, 48, 12_600_000), apyBase: 52.5, apyReward: 2.5, underlyingTokens: local, poolMeta: 'CL100 - dynamic fee' },
        { ...pool('eth-aero-50', 'Base', 'aero-slipstream', 'WETH-USDC', 84, 75, 3_100_000), apyBase: 73.8, apyReward: 10.2, underlyingTokens: local, poolMeta: 'CL50 - dynamic fee' },
        // its 30-day mean (80 %) is far above the last days (12 %): distorted, it does not count
        pool('xrp', 'BSC', 'pancakeswap-amm-v3', 'XRP-USDT', 12, 80, 900_000),
        // (the real addresses: a "EURC" at any other one is no euro)
        {
          ...pool('eur', 'Base', 'aero-slipstream', 'EURC-USDC', 9, 8, 3_000_000),
          underlyingTokens: ['0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'],
        },
        pool('usd', 'Ethereum', 'curve-dex', 'USDC-USDT', 3, 4, 200_000_000),
        // an old Aerodrome pool (other contracts): the bot cannot deposit there, so the finder does not show it
        pool('old', 'Base', 'aerodrome-slipstream', 'WETH-USDC', 20, 19, 8_000_000),
        pool('sol', 'Solana', 'raydium-amm', 'cbBTC-USDC', 300, 200, 5_000_000),
        // Uniswap V3's WETH/USDC pool of the local chain (only where the test asks for it: the finder's APR by range
        // of a pool without a gauge)
        ...(localStorage.getItem('__uniPool')
          ? [{ ...pool('uni-base', 'Base', 'uniswap-v3', 'WETH-USDC', 24, 20, 4_000_000), underlyingTokens: local, poolMeta: '0.3%', apyBase: 24, apyReward: 0 }]
          : []),
        // a pool of a coin that only calls itself a dollar (its tokens; only where the test asks for it)
        ...(localStorage.getItem('__falseDollar')
          ? [{ ...pool('usad', 'Base', 'aero-slipstream', 'USAD-USDC', 9, 8, 100_000), underlyingTokens: JSON.parse(localStorage.getItem('__falseDollar')!) as string[], poolMeta: 'CL50 - dynamic fee' }]
          : []),
        // a pool of the Solana position's pair that pays more (the hint at its card)
        ...(localStorage.getItem('__gldxMeteora')
          ? [
              {
                ...pool('meteora-gldx', 'Solana', 'meteora-dlmm', 'GLDx-USDC', 95, 90, 600_000),
                underlyingTokens: ['Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
                poolMeta: '0.1% - binStep 10',
              },
            ]
          : []),
        // Orca's GLDx/USDC and Meteora's SPYx/SOL with their real accounts (only where the test asks for them: the
        // finder's APR by range of Solana's pools)
        ...(localStorage.getItem('__solanaPools')
          ? [
              {
                ...pool('orca-gldx', 'Solana', 'orca-dex', 'GLDx-USDC', 40, 35, 162_863),
                underlyingTokens: ['Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
                apyBase: 40,
                apyReward: 0,
              },
              {
                // (__spyxTvl: what DefiLlama counted before the pool was emptied)
                ...pool('meteora-spyx', 'Solana', 'meteora-dlmm', 'SPYx-SOL', 30, 25, Number(localStorage.getItem('__spyxTvl') ?? 200_000)),
                underlyingTokens: ['XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', 'So11111111111111111111111111111111111111112'],
                poolMeta: '0.2% - binStep 20',
                apyBase: 30,
                apyReward: 0,
              },
              // tokens that keep 1 % and 4 % of every transfer (feeMint in e2e/app-test.ts): DefiLlama does not say so
              ...([['ONEPCT', '8nTzRn2pbSD6dBZoAKqGcvQ3dJ5BNnuLYU7yRZMmDJJi'], ['FOURPCT', '3Kz9Wq5hoyvJQn6aHC9SxSPyGbFTyMuxAoYPL1cs8YB7']] as const).map(([symbol, mint]) => ({
                ...pool(`raydium-${symbol}`, 'Solana', 'raydium-amm', `${symbol}-USDC`, 22, 20, 300_000),
                underlyingTokens: [mint, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
                poolMeta: 'Concentrated - 0.25%',
                apyBase: 22,
                apyReward: 0,
              })),
            ]
          : []),
        // (DefiLlama says itself what is a stablecoin; the local USDC is none by its address)
        { ...pool('lend', 'Base', 'aave-v3', 'USDC', 5, 5, 1e9), exposure: 'single', stablecoin: true },
        // staked SOL (the Solana card's "SOL staken")
        { ...pool('lst-jito', 'Solana', 'jito-liquid-staking', 'JITOSOL', 4.9, 4.97, 566_000_000), exposure: 'single' },
        { ...pool('lst-jup', 'Solana', 'jupiter-staked-sol', 'JUPSOL', 5.2, 5.22, 278_000_000), exposure: 'single' },
        // a vault of the local USDC, depositable in the app (Morpho is ERC-4626)
        {
          ...pool('vault-usdc', 'Base', 'morpho-blue', 'STEAKUSDC', 7.5, 6.8, 50_000_000),
          exposure: 'single',
          stablecoin: true,
          underlyingTokens: [local[1]],
          poolMeta: 'Steakhouse USDC',
          apyBase: 7.5,
          apyReward: 0,
        },
      ];
      // (__yieldHold: a slow answer, until it is taken away)
      const answer = () => (localStorage.getItem('__yieldHold') ? setTimeout(answer, 50) : w.__aeroHttp(id, 200, JSON.stringify(list), null));
      setTimeout(answer, 50);
    },
    notify: (title: string, text: string) => {
      w.__notifications.push(`${title}: ${text}`);
      localStorage.setItem('__notes', JSON.stringify([...JSON.parse(localStorage.getItem('__notes') ?? '[]'), `${title}: ${text}`].slice(-200)));
    },
    backgroundStatus: () =>
      JSON.stringify({ notifications: w.__notificationsOn !== false, batteryOptimizationOff: false, exactAlarms: true, serviceRunning: w.__bot.enabled, sdk: 35 }),
    requestNotifications: () => {
      w.__asked = 'benachrichtigungen';
    },
    requestBatteryExemption: () => {
      w.__asked = 'akku';
    },
    requestExactAlarms: () => undefined,
    openAppSettings: () => undefined,
    setBotEnabled: (enabled: boolean, keepAwake: boolean) => {
      w.__bot = { enabled, keepAwake };
      localStorage.setItem('__botNow', String(enabled));
      if (!enabled) clearTimeout(w.__alarm);
    },
    cycleBegin: () => {
      w.__cycles.begin++;
    },
    // the phone's timer (NativeBridge.timer): here the page's own, so the waits stay as long as asked
    timer: (id: number, ms: number) => {
      w.__timers++;
      setTimeout(() => w.__aeroTimer?.(id), ms);
    },
    // the web app keeps the screen on while an operation runs (web-operation.ts); the test notes what the page says
    setOperation: (open: boolean, text: string) => {
      w.__operations.push({ open, text });
      // in the middle of the first operation the page stands still, as iOS does with a web app in the background
      if (open && !w.__frozenSent) {
        w.__frozenSent = true;
        setTimeout(() => w.aeroApp?.onFrozen?.(Date.now() - 27 * 60_000, Date.now()), 0);
      }
    },
    takeRestartNote: () => {
      const note = w.__restartNote ?? null;
      w.__restartNote = null;
      return note;
    },
    cycleEnd: (seconds: number, summary: string) => {
      w.__cycles.end++;
      w.__cycles.summary = summary;
      clearTimeout(w.__alarm);
      // the test does not wait the real interval
      if (w.__bot.enabled) w.__alarm = setTimeout(() => w.aeroApp?.onAlarm(), Math.min(seconds, 2) * 1000);
    },
    takeLink: () => {
      // (__startLink: the app is started by it)
      const link = (window as any).__link ?? sessionStorage.getItem('__startLink');
      (window as any).__link = undefined;
      sessionStorage.removeItem('__startLink');
      return link;
    },
    haptic: (kind: string) => {
      ((window as any).__haptics ??= []).push(kind);
    },
    copySecret: (text: string) => {
      (window as any).__secretCopied = text;
    },
    setSecure: (secure: boolean) => {
      w.__secure = secure;
    },
    openUrl: (url: string) => {
      w.__opened = url;
    },
    copyText: (text: string) => {
      w.__copied = text;
    },
    // Documents.java: the phone's file dialogs (saved files stay over a restart of the page)
    saveFile: (id: number, name: string, mime: string, text: string) => {
      localStorage.setItem('__saved', JSON.stringify({ name, mime, text }));
      setTimeout(() => w.__aeroHttp(id, 200, '', null), 20);
    },
    openFile: (id: number) => {
      const saved = localStorage.getItem('__saved');
      setTimeout(() => w.__aeroHttp(id, saved ? 200 : 204, saved ? JSON.parse(saved).text : '', null), 20);
    },
    appVersion: () => '1.0.0-test',
    // the browser (BrowserPane.java): the test drives a second page as aero.xyz
    openBrowser: (url: string) => {
      w.__browser = url;
    },
    // the wallet browser (BrowserPane.java): what it is told, and what it keeps sealed
    openWalletBrowser: (config: string) => {
      w.__browserConfig = JSON.parse(config);
      // (without an address the page that is open comes back)
      if (w.__browserConfig.url) w.__browser = w.__browserConfig.url;
      w.__browserHidden = false;
    },
    // pages that stay open behind the app: the test sets what BrowserPane.publish would tell
    walletBrowserState: () => (w.__browserHidden && w.__browserBehind ? JSON.stringify(w.__browserBehind) : null),
    closeWalletBrowser: () => {
      w.__browserBehind = undefined;
      setTimeout(() => w.aeroApp.onBrowserClosed(), 0);
    },
    updateWalletBrowser: (config: string) => {
      w.__browserConfig = { ...w.__browserConfig, ...JSON.parse(config) };
    },
    browserMemory: () => store.__gemerkt ?? null,
    saveBrowserMemory: (text: string) => {
      store.__gemerkt = text;
      save();
      return true;
    },
    walletRespond: (id: number, answer: string) => {
      if (w.__walletIntercept) w.__walletIntercept(id, answer);
      else w.__walletRespond(id, answer);
    },
    walletConfirm: (id: number, request: string) => {
      w.__confirms = [...(w.__confirms ?? []), JSON.parse(request)];
      const approved = w.__confirmAnswer !== false;
      setTimeout(() => w.__aeroConfirm(id, approved), 20);
    },
    toast: (text: string) => {
      w.__toasts = [...(w.__toasts ?? []), text];
    },
    lockStatus: () => JSON.stringify(w.__lock),
    setLock: (enabled: boolean, timeoutSeconds: number, confirmTransactions: boolean) => {
      w.__lock = { ...w.__lock, enabled, timeoutSeconds, confirmTransactions };
    },
    // fingerprint or PIN: says yes unless the test says no
    authenticate: (id: number, title: string) => {
      w.__auths.push(title);
      const ok = w.__authAnswer !== false;
      setTimeout(() => w.__aeroConfirm(id, ok), 20);
    },
    updateStatus: () => JSON.stringify(w.__update),
    updateCheck: () => {
      w.__update = { ...w.__update, state: 'checking' };
      setTimeout(() => {
        w.__update = {
          ...w.__update,
          state: 'idle',
          available: true,
          latestCode: 99,
          latestName: '9.9.0',
          size: 1_200_000,
          notes: ['Neu: Update-Anzeige in der App', 'Fehler behoben'],
          checkedAt: Date.now(),
        };
        w.aeroApp?.onUpdate?.();
      }, 100);
    },
    updateInstall: () => {
      w.__updateInstalls = (w.__updateInstalls ?? 0) + 1;
      w.__update = { ...w.__update, state: 'downloading', progress: 40 };
      setTimeout(() => w.aeroApp?.onUpdate?.(), 20);
    },
  };
}

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
// the camera of the scanner: a film of one still picture with a QR code (Chromium plays it as the device's camera)
const QR_RECEIVER = new Wallet(KEYS[6]!).address;
const CAMERA_FILM = join(tmpdir(), `conan-kamera-${process.pid}.y4m`);
writeFileSync(CAMERA_FILM, qrFilm(`ethereum:${QR_RECEIVER}@8453?value=0.25e18`));
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${CAMERA_FILM}`],
});
const context = await browser.newContext({
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2,
  locale: 'de-DE',
  timezoneId: ZONE,
  // the sheets and pages stand at once: nothing to wait for before a tap
  reducedMotion: 'reduce',
  hasTouch: true,
});
// like the Android app: only the page's own files, nothing from the internet
await context.route('**/*', (route: any) => route.abort());
// a grey round picture: stands in for the logo Logos.java fetches for /logo?src=… (protocols, tokens from the net)
/** A y4m film (640 × 480, grey) that shows `text` as a QR code. */
function qrFilm(text: string): Buffer {
  const [width, height, size] = [640, 480, 8];
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const luma = Buffer.alloc(width * height, 225);
  const [left, top] = [Math.floor((width - count * size) / 2), Math.floor((height - count * size) / 2)];
  for (let y = 0; y < count * size; y++) {
    for (let x = 0; x < count * size; x++) if (code.isDark(Math.floor(y / size), Math.floor(x / size))) luma[(top + y) * width + left + x] = 25;
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), luma, Buffer.alloc((width * height) / 2, 128)]);
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420\n`), frame, frame, frame]);
}
const LOGO_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAA5klEQVR42u2aQQ6EIAxF6T+uC08wS0/gYq47riaZTBQLFvnFdqvS9+ATE1SSYc2v90dz37pMYtVT7oJuJSM9oC1lwAJfO7YwgF9ZDTDCl/QEI3xJb7DCaxnADK9hATv8GRM8wOfYkJwXvMz+ESM8we+xjhUhtwKe4vMfo4hQ7xKP8Rn3RRYCIRACIRACzxOwPGi9u9ZlkogQhYDHGH2ZI0I0Ap5i9MuKowse4MfcA8yrsMcG7Y2M8NkIMUnkWFD7IAO8ahP3lND0htVAPeBTqvhS3/ogrHSy0LpB67Gf+bPHVRnLVdwA5cVx2qDMFasAAAAASUVORK5CYII=', 'base64');
/** An address of the app without the app in it: opening it closes the app, and its storage stays. */
const CLOSED = '/zu';
const logoRequests: string[] = [];
const pictureRequests: string[] = [];
await context.route(`${ORIGIN}/**`, (route: any) => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/bild') {
    // Pictures.java: only the two gateways, a picture for the cat, none for anything else
    const source = new URL(route.request().url()).searchParams.get('src') ?? '';
    pictureRequests.push(source);
    return source === `https://ipfs.filebase.io/ipfs/${CAT_FOLDER}/7.png` ? route.fulfill({ status: 200, body: LOGO_PNG, contentType: 'image/png' }) : route.fulfill({ status: 404, body: '' });
  }
  if (path === '/logo') {
    logoRequests.push(route.request().url());
    return route.fulfill({ status: 200, body: LOGO_PNG, contentType: 'image/png' });
  }
  const file = join(WEB, path === '/' ? 'index.html' : path.slice(1));
  // (the app is closed: a page of its address without the app in it)
  if (path === CLOSED) return route.fulfill({ status: 200, body: '<!doctype html><title>zu</title>', contentType: 'text/html' });
  if (!existsSync(file) || path.includes('..')) return route.fulfill({ status: 404, body: '' });
  const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : 'text/css';
  return route.fulfill({ status: 200, body: readFileSync(file), contentType: type });
});
// the relay of WalletConnect in memory: the page's WebSocket to wss://relay.walletconnect.org goes there (routed from
// the start: Playwright routes the WebSockets of pages loaded after this)
const wcRelay = await startMockRelay();
await context.routeWebSocket(/^wss:\/\/relay\.walletconnect\.(org|com)\//, (route: any) => {
  const upstream = new WebSocket(`${wcRelay.url}/${new URL(route.url()).search}`);
  const queued: string[] = [];
  upstream.on('open', () => queued.splice(0).forEach((message) => upstream.send(message)));
  upstream.on('message', (data) => route.send(String(data)));
  upstream.on('close', () => route.close().catch(() => undefined));
  upstream.on('error', () => undefined);
  route.onMessage((message: string) => (upstream.readyState === WebSocket.OPEN ? upstream.send(String(message)) : queued.push(String(message))));
  route.onClose(() => upstream.close());
});
// aero.xyz in the app's browser: an empty page; the test sends the requests a real dApp would send
await context.route(`${AERO}/**`, (route: any) =>
  route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><h1>aero.xyz (Test)</h1></body></html>' }),
);
// reads of the app: batched through Multicall3 (aggregate3) or alone
const rpcCalls = { batched: 0, inBatches: 0, alone: 0 };
// Solana: a small chain in memory (see solana-mock.ts); the seed phrase's account 3 (Phantom's path) has 2 SOL
const SOL_PAIR = solanaFromMnemonic(Mnemonic.fromPhrase(SEED), 2);
const SOL_PRICE = 150;
/** Raydium's router offers a way for SOL → USDC, a little worse than Jupiter's, and then builds no transaction for it. */
let raydiumOffers = false;
/** PAX Gold on Solana (the ETF tab buys it there). */
const PAXG_SOL = '5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW';
/** Gold xStock on Solana: its pool with USDC on Orca and a position in it are real accounts of mainnet (fixtures). */
const GLDX_SOL = 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re';
/** A world fund without a pool on Solana, and the trader that sells it over Jupiter. */
const VTX_SOL = 'XsEdDDTcVGJU6nvdRdVnj53eKTrsCkvtrVfXGmUK68V';
const TRADER_PAIR = newSolanaKeypair();
const solana = new SolanaMock();
/** A Token-2022 mint that keeps `bps` of every transfer (the finder's pools ONEPCT and FOURPCT). */
const feeMint = (address: string, bps: number) => {
  const data = new Uint8Array(166 + 4 + 108);
  data[44] = 6;
  data[45] = 1;
  data[165] = 1;
  const view = new DataView(data.buffer);
  view.setUint16(166, 1, true);
  view.setUint16(168, 108, true);
  view.setBigUint64(170 + 98, 2n ** 63n, true);
  view.setUint16(170 + 106, bps, true);
  solana.setAccount(address, { lamports: 5_000_000n, owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', data });
};
feeMint('8nTzRn2pbSD6dBZoAKqGcvQ3dJ5BNnuLYU7yRZMmDJJi', 100);
feeMint('3Kz9Wq5hoyvJQn6aHC9SxSPyGbFTyMuxAoYPL1cs8YB7', 400);
solana.addMint(USDC_MINT, 6);
solana.addMint(WSOL_MINT, 9);
solana.addMint(PAXG_SOL, 8);
solana.setLamports(SOL_PAIR.address, 2_000_000_000n);
/** The pool the mock swap of "Jupiter" pays the SOL into. */
const SOL_POOL = newSolanaKeypair().address;
solana.setLamports(SOL_POOL, 1_000_000_000_000n);
/** HyperCore as the test plays it: the wallet's spot account, the big blocks, the signed actions it got. */
const core = {
  usdc: 0,
  perp: 0,
  /** The deposit in HLP and until when it is locked. */
  hlp: 0,
  hlpLockedUntil: 0,
  hypeSent: 0,
  usdt0Sent: 0,
  bigBlocks: false,
  actions: [] as { type: string; signer: string; action: Record<string, unknown> }[],
  // perps of the portfolio trader with leverage: positions by coin, stops at the exchange, asset numbers of BTC and ETH
  positions: new Map<string, { size: number; entry: number }>(),
  stops: [] as { coin: string; oid: number; size: number; triggerPx: number; isBuy: boolean }[],
  perpAssets: new Map<number, string>(),
  nextOid: 1000,
};
/** USDT0 on HyperEVM (a test token is put at its real address) and its system address for HyperCore (token 268). */
const USDT0_EVM = '0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb';
const USDT0_SYSTEM = systemAddress(268);
const USDT0_ID = 'USDT0:0x25faedc3f054130dbb4e4203aca63567';
/** Deploys and mints on the HyperEVM chain (one nonce counter: ethers answers nonces asked within 250 ms from its cache). */
const hyperDeployer = new NonceManager(new Wallet(KEYS[0]!, hyperProvider));
/** USDT0 of the wallet on HyperCore: what it sent to the system address on HyperEVM, less what went back. */
async function coreUsdt0(): Promise<number> {
  if ((await hyperProvider.getCode(USDT0_EVM)) === '0x') return 0;
  const token = new Contract(USDT0_EVM, ['function balanceOf(address) view returns (uint256)'], hyperProvider);
  return Number(formatUnits((await token.balanceOf(USDT0_SYSTEM)) as bigint, 6)) - core.usdt0Sent;
}
/** HYPE of the wallet on HyperCore: what it sent to 0x2222…2222 on HyperEVM, less what went back and was sold. */
async function coreHype(): Promise<number> {
  return Number(formatUnits(await hyperProvider.getBalance(HYPE_SYSTEM_ADDRESS), 18)) - core.hypeSent;
}
/** HyperEVM's RPC: the local chain; eth_usingBigBlocks (only HyperEVM has it) answers HyperCore's switch. */
async function hyperEvmPost(body: string): Promise<{ status: number; body: string }> {
  const one = async (request: { id?: unknown; method?: string; params?: unknown[] }) => {
    if (request.method === 'eth_usingBigBlocks') return { jsonrpc: '2.0', id: request.id, result: core.bigBlocks };
    // like HyperEVM's nodes: more gas than a small block holds only from a wallet on the big blocks
    if (request.method === 'eth_sendRawTransaction') {
      const tx = Transaction.from(String(request.params?.[0]));
      if (tx.gasLimit > 3_000_000n && !core.bigBlocks) {
        return { jsonrpc: '2.0', id: request.id, error: { code: -32000, message: 'exceeds block gas limit' } };
      }
    }
    const response = await fetch(HYPER_RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
    return response.json();
  };
  const request = JSON.parse(body) as unknown;
  const answer = Array.isArray(request) ? await Promise.all(request.map(one)) : await one(request as { method?: string });
  return { status: 200, body: JSON.stringify(answer) };
}

/** HyperCore's /exchange: checks every signature (it must be the wallet's) and plays transfer, order and block switch. */
async function hyperCoreExchange(body: string): Promise<{ status: number; body: string }> {
  const { action, nonce, signature } = JSON.parse(body) as { action: Record<string, unknown> & { type: string }; nonce: number; signature: { r: string; s: string; v: number } };
  const userDomain = { name: 'HyperliquidSignTransaction', version: '1', chainId: Number(action.signatureChainId), verifyingContract: ZeroAddress };
  const signer =
    action.type === 'spotSend'
      ? verifyTypedData(userDomain, { 'HyperliquidTransaction:SpotSend': SPOT_SEND_FIELDS }, action, signature)
      : action.type === 'usdClassTransfer'
        ? verifyTypedData(userDomain, { 'HyperliquidTransaction:UsdClassTransfer': USD_CLASS_TRANSFER_FIELDS }, action, signature)
        : verifyTypedData(L1_DOMAIN, AGENT_TYPES, { source: 'a', connectionId: actionHash(action, nonce) }, signature);
  core.actions.push({ type: action.type, signer, action });
  const err = (response: string) => ({ status: 200, body: JSON.stringify({ status: 'err', response }) });
  const done = (data?: unknown) => ({ status: 200, body: JSON.stringify({ status: 'ok', response: data === undefined ? { type: 'default' } : { type: 'order', data } }) });
  if (signer !== bot.address) return err(`User or API Wallet ${signer.toLowerCase()} does not exist.`);
  const hype = await coreHype();
  if (hype <= 0 && core.usdc <= 0) return err(`Must deposit before performing actions. User: ${signer.toLowerCase()}`);
  if (action.type === 'spotSend' && action.token === USDT0_ID) {
    // USDT0 back to HyperEVM: to its system address, HyperCore then sends the ERC-20 to the wallet
    assert.equal(action.destination, USDT0_SYSTEM.toLowerCase(), 'USDT0 an seine Systemadresse');
    const amount = Number(action.amount);
    if (amount > (await coreUsdt0()) + 1e-9) return err('Insufficient balance for token transfer');
    core.usdt0Sent += amount;
    const token = new Contract(USDT0_EVM, ['function mint(address,uint256)'], hyperDeployer);
    await (await token.mint(bot.address, parseUnits(String(action.amount), 6))).wait();
    return done();
  }
  // perps (the portfolio trader with leverage): the coin's leverage, IOC orders filled at the mark, stops kept, cancels
  if (action.type === 'updateLeverage') return done();
  if (action.type === 'cancel') {
    for (const cancel of action.cancels as { o: number }[]) core.stops = core.stops.filter((stop) => stop.oid !== cancel.o);
    return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'cancel', data: { statuses: ['success'] } } }) };
  }
  if (action.type === 'order' && core.perpAssets.has((action.orders as { a: number }[])[0]!.a)) {
    const marks: Record<string, number> = { BTC: 45000, ETH: 3000 };
    const statuses = (action.orders as { a: number; b: boolean; p: string; s: string; r: boolean; t: { trigger?: { triggerPx: string } } }[]).map((order) => {
      const coin = core.perpAssets.get(order.a)!;
      if (order.t.trigger) {
        assert.equal(order.r, true, 'Stop nur reduzierend');
        const oid = core.nextOid++;
        core.stops.push({ coin, oid, size: Number(order.s), triggerPx: Number(order.t.trigger.triggerPx), isBuy: order.b });
        return { resting: { oid } };
      }
      const mark = marks[coin]!;
      assert.ok(order.b ? Number(order.p) >= mark : Number(order.p) <= mark, 'IOC-Grenze auf der richtigen Seite');
      const size = Number(order.s) * (order.b ? 1 : -1);
      if (!order.r && Math.abs(size) * mark > core.perp * 3 + 1) return { error: 'Insufficient margin to place order.' };
      const before = core.positions.get(coin) ?? { size: 0, entry: mark };
      const next = before.size + size;
      if (Math.abs(next) < 1e-9) core.positions.delete(coin);
      else core.positions.set(coin, { size: next, entry: Math.abs(next) > Math.abs(before.size) && Math.sign(next) === Math.sign(before.size || next) ? (before.size * before.entry + size * mark) / next : before.entry });
      core.perp -= Math.abs(size) * mark * 0.00045;
      return { filled: { totalSz: order.s, avgPx: String(mark), oid: core.nextOid++ } };
    });
    return { status: 200, body: JSON.stringify({ status: 'ok', response: { type: 'order', data: { statuses } } }) };
  }
  if (action.type === 'vaultTransfer') {
    assert.equal(action.vaultAddress, HLP_VAULT);
    const amount = Number(action.usd) / 1e6;
    if (action.isDeposit) {
      if (amount > core.perp + 1e-9) return err('Insufficient balance for vault deposit');
      core.hlpLockedUntil = Date.now() + 4 * 86_400_000;
    } else if (Date.now() < core.hlpLockedUntil || amount > core.hlp + 1e-9) return err('Cannot withdraw during lockup period after depositing.');
    core.perp += action.isDeposit ? -amount : amount;
    core.hlp += action.isDeposit ? amount : -amount;
    return done();
  }
  if (action.type === 'usdClassTransfer') {
    const amount = Number(action.amount);
    const room = action.toPerp ? core.usdc : core.perp;
    if (amount > room + 1e-9) return err('Insufficient balance for transfer');
    core.usdc += action.toPerp ? -amount : amount;
    core.perp += action.toPerp ? amount : -amount;
    return done();
  }
  if (action.type === 'spotSend') {
    assert.equal(action.destination, HYPE_SYSTEM_ADDRESS, 'HYPE an die Systemadresse');
    assert.equal(action.token, 'HYPE:0x0d01dc56dcaaca66ad901c959b4011ec');
    const amount = Number(action.amount);
    if (amount > hype + 1e-9) return err('Insufficient balance for token transfer');
    core.hypeSent += amount;
    const balance = await hyperProvider.getBalance(bot.address);
    await hyperProvider.send('anvil_setBalance', [bot.address, toBeHex(balance + parseUnits(String(action.amount), 18))]);
    return done();
  }
  if (action.type === 'order') {
    const order = (action.orders as { a: number; b: boolean; p: string; s: string; r: boolean; t: { limit: { tif: string } } }[])[0];
    assert.equal(order.a, 10_107, 'HYPE/USDC ist Paar 107');
    assert.equal(order.t.limit.tif, 'Ioc');
    const size = Number(order.s);
    // the book of the fixture: bids from 63.778
    if (order.b || Number(order.p) > 63.778) return err('Order could not immediately match against any resting orders.');
    if (size > hype + 1e-9) return err('Insufficient spot balance');
    core.hypeSent += size;
    core.usdc += size * 63.775 * (1 - 0.0007);
    return done({ statuses: [{ filled: { totalSz: order.s, avgPx: '63.775', oid: 77 } }] });
  }
  if (action.type === 'evmUserModify') {
    core.bigBlocks = action.usingBigBlocks === true;
    return done();
  }
  return err(`unbekannte Aktion ${action.type}`);
}

/**
 * Tips of Base (0.001 gwei) from the portfolio trader's real money on: with anvil's 1 gwei, moving its free 140 $ into
 * a vault and out again would cost more than a month of interest, and the bot rightly leaves it.
 */
let cheapTips = false;
/** Calls of the watchdog service. */
const pings: string[] = [];
/** No answer of any RPC and API (the phone without a network). */
let rpcDown = false;
/** The next transactions reach the chain, but nobody hears an answer, and for this long (ms) nothing else either. */
let lostAnswers = 0;
let lostFor = 0;
let deafUntil = 0;
/** How often the page is drawn anew and how many RPC requests go out within `ms`; `lines`: what of its text changed, '' for a drawing that changed none. */
const drawsWithin = (ms: number): Promise<{ draws: number; posts: number; lines: string[] }> =>
  page.evaluate(async (time) => {
    const posts = (window as any).__posts as number;
    let draws = 0;
    const main = document.querySelector('main')!;
    let before = main.textContent!;
    const lines: string[] = [];
    const observer = new MutationObserver(() => {
      draws++;
      const now = main.textContent!;
      let at = 0;
      while (at < now.length && now[at] === before[at]) at++;
      lines.push(now === before ? '' : now.slice(Math.max(0, at - 25), at + 25));
      before = now;
    });
    observer.observe(main, { childList: true });
    await new Promise((resolve) => setTimeout(resolve, time));
    observer.disconnect();
    return { draws, posts: ((window as any).__posts as number) - posts, lines };
  }, ms);
// JOBS=<folder>: a search for faults instead of the end of the test (e2e/suche/README.md)
if (process.env.JOBS) spoilAnswers(context);
/** Requests of the page to an RPC without an answer yet: `until` names them when it gives up. */
const openPosts = new Map<number, { at: number; url: string; body: string }>();
let postId = 0;
/** Estimates the chain answered with an error. */
const refused: string[] = [];
// (as text: tsx would put a helper into a function that the page does not have; the document itself is watched, its root
// element is made anew after this script)
await context.addInitScript(`
  new MutationObserver(() => {
    if (window.__closed) return;
    document
      .querySelectorAll('.position .more-button[aria-expanded="false"], .head-toggle[aria-expanded="false"], .vault-finder .finder-filter[aria-expanded="false"], .etf-finder .finder-filter[aria-expanded="false"]')
      .forEach((button) => button.click());
    document.querySelectorAll('.dex-about:not([open])').forEach((more) => (more.open = true));
  }).observe(document, { childList: true, subtree: true });
`);
await context.exposeFunction('__nodePost', async (url: string, body: string) => {
  const id = ++postId;
  openPosts.set(id, { at: Date.now(), url, body: `${body.slice(0, 160)} … ${body.slice(-60)}` });
  try {
    return await nodePost(url, body);
  } finally {
    openPosts.delete(id);
  }
});
const nodePost = async (url: string, body: string) => {
  if (rpcDown || Date.now() < deafUntil) return { status: 0, body: '', error: 'Netzwerkfehler' };
  if (lostAnswers > 0 && body.includes('eth_sendRawTransaction')) {
    lostAnswers--;
    await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    deafUntil = Date.now() + lostFor;
    return { status: 0, body: '', error: 'Netzwerkfehler' };
  }
  if (url.startsWith('https://hc-ping.com/')) {
    pings.push(`${url}|${body}`);
    return { status: 200, body: 'OK' };
  }
  if (SOLANA_RPCS.includes(url)) return { status: 200, body: solana.handle(body) };
  if (HYPEREVM_RPCS.includes(url)) return hyperEvmPost(body);
  // the backup nodes of Base know another chain than the test's: with its own node disturbed (e2e/suche, `stoerung`) the app
  // read there that the wallet holds nothing
  if (BASE_RPCS.includes(url)) return { status: 0, body: '', error: 'Netzwerkfehler' };
  // the chains the test does not play: never the real nodes, or what it sees hangs on the network of this machine
  const empty = emptyChainPost(url, body);
  if (empty) return empty;
  while (nodesHang) await sleep(100);
  // (what of the gas coin can be spent: the only direct question for a balance, the others go through Multicall3)
  if (gasBalance !== 'now' && body.includes('"eth_getBalance"')) {
    if (gasBalance === 'silent') return { status: 200, body: '' };
    while (gasBalance === 'held') await sleep(50);
  }
  try {
    const request = JSON.parse(body) as { method?: string; params?: [{ to?: string; data?: string }] };
    if (request.method === 'eth_call') {
      const call = request.params?.[0];
      if (call?.to?.toLowerCase() === '0xca11bde05977b3631167028862be2a173976ca11' && call.data?.startsWith('0x82ad56cb')) {
        rpcCalls.batched++;
        rpcCalls.inBatches += (new Interface(['function aggregate3((address,bool,bytes)[])']).decodeFunctionData('aggregate3', call.data)[0] as unknown[]).length;
      } else rpcCalls.alone++;
    }
  } catch {
    // not JSON-RPC
  }
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  const text = await response.text();
  // (what the chain refused, for the state printed when the test gives up: the app shows the reason only)
  if (body.includes('eth_estimateGas') && text.includes('"error"')) refused.push(`${body.slice(0, 1500)} → ${text.slice(0, 400)}`);
  // tips as on Base (0.001 gwei) instead of anvil's 1 gwei: a single (and batched) answer
  if (cheapTips && body.includes('eth_maxPriorityFeePerGas')) {
    try {
      const requests = [JSON.parse(body)].flat() as { id?: unknown; method?: string }[];
      const ids = new Set(requests.filter((entry) => entry.method === 'eth_maxPriorityFeePerGas').map((entry) => entry.id));
      const answers = JSON.parse(text) as unknown;
      for (const answer of [answers].flat() as { id?: unknown; result?: unknown }[]) if (ids.has(answer.id) && answer.result !== undefined) answer.result = '0xf4240';
      return { status: response.status, body: JSON.stringify(answers) };
    } catch {
      // not JSON-RPC
    }
  }
  return { status: response.status, body: text };
};
// the APIs the app reaches through Java (Http.request): KyberSwap does not answer (the app then swaps in a pool
// directly), Relay answers with a recorded quote (USDC on Base to ETH on Arbitrum) made for the local chain: the
// approval and the deposit really go out on anvil (the deposit contract has no code there), the status says arrived
const apiCalls: { method: string; url: string; body: string; headers: Record<string, string> }[] = [];
const usdcAddress = await d.usdc.getAddress();
const wethAddress = await d.weth.getAddress();
/**
 * Merkl's reward of the wallet on Base (WETH), with the root of the Distributor's tree: 0.02 WETH from the start (claimed
 * by hand on the overview), more of it later (the harvest bot). Merkl's amounts add up over time.
 */
const merklTree = async (amount: bigint) => {
  const coder = AbiCoder.defaultAbiCoder();
  const leaf = (user: string, value: bigint) => keccak256(coder.encode(['address', 'address', 'uint256'], [user, wethAddress, value]));
  const own = leaf(bot.address, amount);
  const other = leaf(trader.address, weth('1'));
  const root = keccak256(coder.encode(['bytes32', 'bytes32'], BigInt(own) < BigInt(other) ? [own, other] : [other, own]));
  await (await merkl.setRoot(root)).wait();
  return { amount, proofs: [other], root };
};
const HAND_CLAIM = weth('0.02');
await (await d.weth.mint(merklAddress, weth('2'))).wait();
let merklReward: { amount: bigint; proofs: string[]; root: string } = await merklTree(HAND_CLAIM);
const RELAY_USER = '03508bb71268bba25ecacc8f620e01866650532c';
const RELAY_USDC = '833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const RELAY_DEPOSIT = '0x4cD00E387622C35bDDB9b4c962C136462338BC31';
let relayStatusCalls = 0;
/** The API key the played Relay knows (/quote/v3 answers only with it). */
/** No node answers any more, none refuses either. */
let nodesHang = false;
/** How the node answers the question for the balance of the gas coin: at once, unreadably, or not before it is let go. */
let gasBalance: 'now' | 'silent' | 'held' = 'now';
/** Paths of Relay that do not answer, and how often it gave a chain's tokens. */
const relayDown = new Set<string>();
/** Chains Relay has switched off until the bridge scene asks it again; so long it names two more that are on. */
const relayOff = new Set<number>([1, 8453, 42161]);
let relayLists = 0;
let relayKey = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
/** Price of ETH the test's Hyperliquid candles end at (the learning trader compares them with the wallet's price). */
let ethCandlePrice = 3000;

/** The learning trader by the market cycle asks for twelve coins: long waves up and down, all rising in the end. */
let cycleCandles = false;
function cycleDays(req: { coin: string; startTime: number; endTime: number }): unknown[] {
  const ms = 86_400_000;
  const last = Math.floor(req.endTime / ms) - 1;
  const seed = [...req.coin].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const price = (day: number) => Math.exp(0.7 * Math.sin((day - last) / 105 - 0.35 + (seed % 5) / 20) + 0.035 * Math.sin(day * 12.9898 + seed));
  const scale = (req.coin === 'ETH' ? ethCandlePrice : 50) / price(last);
  const rows: unknown[] = [];
  for (let day = Math.max(last - 1500, Math.ceil(req.startTime / ms)); day <= last; day++) {
    const [o, c] = [price(day - 1) * scale, price(day) * scale];
    rows.push({ t: day * ms, T: day * ms + ms - 1, s: req.coin, i: '1d', o: String(o), c: String(c), h: String(Math.max(o, c) * 1.004), l: String(Math.min(o, c) * 0.996), v: '100', n: 5 });
  }
  return rows;
}

/** Hyperliquid's candleSnapshot, played by the test: a walk of ETH that ends at `ethCandlePrice` (each candle by its time). */
function hyperliquidCandles(body: string): unknown[] {
  const { req } = JSON.parse(body) as { req: { coin: string; interval: string; startTime: number; endTime: number } };
  const ms = ({ '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000 } as Record<string, number>)[req.interval];
  // Bitcoin: daily candles that fall (the portfolio trader's market: below the 200-day average)
  const btc = req.coin === 'BTC' && req.interval === '1d';
  if (cycleCandles && req.interval === '1d') return cycleDays(req);
  if ((req.coin !== 'ETH' && !btc) || !ms) return [];
  const rows: unknown[] = [];
  let close = btc ? 45000 : ethCandlePrice;
  // from the newest closed candle back
  for (let t = Math.floor(req.endTime / ms) * ms - ms; t >= req.startTime; t -= ms) {
    const k = t / ms;
    // daily candles rise (the portfolio trader's rule sees ETH above its averages), the others only wobble
    const drift = btc ? 0.997 : req.interval === '1d' ? 1.004 : 1;
    // ETH's daily candles swing hard (±5 % every other day): the calm risk buys only part of the budget, and the
    // portfolio trader parks the rest in a vault
    const wobble = req.interval === '1d' && !btc ? 0.05 * (k % 2 === 0 ? 1 : -1) : 0.03 * Math.sin(k * 12.9898) * Math.cos(k * 78.233);
    const open = close / drift / Math.exp(wobble);
    const [h, l] = [Math.max(open, close) * 1.003, Math.min(open, close) * 0.997];
    rows.push({ t, T: t + ms - 1, s: req.coin, i: req.interval, o: String(open), c: String(close), h: String(h), l: String(l), v: '100', n: 5 });
    close = open;
  }
  return rows.reverse();
}
// an ERC-4626 vault of USDC (stands in for a Morpho vault on Base), with money of the market in it
const vault = await deploy(d.deployer, 'Mocks', [usdcAddress, 'Steakhouse USDC', 'steakUSDC', 6], {}, 'MockVault');
const vaultAddress = await vault.getAddress();
await approveMax(d.usdc, lp, vaultAddress);
await (await (vault.connect(lp) as Contract).deposit(usdc('2000000'), lp.address)).wait();
const VAULT_PAGE = `https://app.morpho.org/base/vault/${vaultAddress}`;
/** PAX Gold on Ethereum (the catalog of tokenized assets). */
const PAXG_ETH = '0x45804880de22913dafe09f4980848ece6ecbaf78';
/** DexScreener has data of the funds, metals and stocks only from the ETF test on (the pool finder's tests before count without it). */
let rwaLive = false;
/** GeckoTerminal answers the pages of the DEXes DefiLlama does not list (Ramses V3 on Robinhood Chain, a real answer). */
let pagesLive = false;
/** The app's own directory of pools is on GitHub (before: 404, as until its program ran for the first time), and DexScreener answers a search. */
let directoryLive = false;
const NEW_STOCK = `0x${'7e'.repeat(20)}`;
/** What the program that makes it counted on some of the chains on 31.12.2026, with a reason no app knows yet. */
const DIRECTORY_COUNTS = [
  { chainId: '8453', listed: 1_391, out: [{ reason: 'unbekannter Token', count: 1_450, tvlUsd: 2_917_152_800 }, { reason: 'Hook redet mit', count: 163, tvlUsd: 9_758_319 }, { reason: 'Gebühr zu hoch', count: 66, tvlUsd: 275_794 }, { reason: 'Geld nur in unbekannten Token', count: 21, tvlUsd: 5_365_396_435 }] },
  { chainId: '4663', listed: 1_086, out: [{ reason: 'unbekannter Token', count: 7_200, tvlUsd: 36_866_373 }, { reason: 'Hook zu teuer', count: 528, tvlUsd: 11_190_773 }] },
  { chainId: 'solana', listed: 1_752, out: [{ reason: 'unbekannter Token', count: 879, tvlUsd: 7_126_994 }, { reason: 'Nachahmer', count: 60, tvlUsd: 560_334 }, { reason: 'keine Range', count: 31, tvlUsd: 220_667 }, { reason: 'Token mit Abzug', count: 31, tvlUsd: 2_853_980 }, { reason: 'Gebühr zu hoch', count: 30, tvlUsd: 713_108 }, { reason: 'ohne Namen', count: 3, tvlUsd: 2_006_952 }, { reason: 'etwas ganz Neues', count: 2, tvlUsd: 9_000 }] },
  { chainId: '5000', listed: 12, out: [] },
];
/** A wallet other than the test's own was made in the app. */
let walletMade = false;
/** Byreal's pool of SPYx against USDC as it stands on the chain. */
const byrealSpyx = (JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'solana-byreal-pancake.json'), 'utf8')) as Record<'spyxPool' | 'spyxConfig', { address: string; owner: string; lamports: string; data: string }>);
/** Orca, Raydium and Meteora name the pools of SPYx, and one of each by its address (before: only Orca's of GLDx). */
let placesLive = false;
/** DexScreener's pools on Solana (src/app/live-trading.ts). */
let solanaPairs: { pairAddress: string; priceUsd: string; volume: { h24: number; h6: number; h1?: number }; liquidity: { usd: number } }[] = [];
/** Uniswap V3's GLD/USDG pool on Robinhood Chain (in the catalog's RWA_POOLS). */
const GLD_POOL = '0x7a6a053eccf1446a2633e05aa6d40d09381997ec';
/** A Uniswap V4 pool there whose hook keeps a part of every swap: the AI basket gAIX against USDG (its numbers of 23.12.2026). */
const HOOK_POOL = RWA_POOLS.find((pool) => pool.address === '0xca9668280f36d33e1f2d4718d7d90a3cbcb84dec9a5959af16a98a9616a2fdeb')!;
const hookPair = {
  chainId: 'robinhood',
  dexId: 'uniswap',
  labels: ['v4'],
  pairAddress: HOOK_POOL.address,
  baseToken: { address: HOOK_POOL.tokens[0], symbol: 'gAIX', name: 'Goldstein AI Index' },
  quoteToken: { address: HOOK_POOL.tokens[1], symbol: 'USDG', name: 'Global Dollar' },
  priceUsd: '1.02',
  volume: { h24: 14_648 },
  liquidity: { usd: 232_832 },
};
/** NVIDIA's token of Coinbase on Base, and one of Coinbase's that no list of the app holds (the app finds it itself). */
const NVDAC_BASE = '0xb20000000000000000000078ee7ce2fe4908108c';
const FOUND_BASE = unlistedCoinbase(COINBASE_LAST_NUMBER)[0]!;
/** A pool of a token on Base against USDC, as DexScreener writes it. */
const screenerPair = (address: string, symbol: string, name: string, price: number, usd: number) => ({
  chainId: 'base',
  dexId: 'aero',
  baseToken: { address, symbol, name },
  quoteToken: { address: `0x${RELAY_USDC}`, symbol: 'USDC', name: 'USD Coin' },
  priceNative: String(price),
  priceUsd: String(price),
  volume: { h24: 441.3 },
  liquidity: { usd, base: usd / 2 / price, quote: usd / 2 },
});
/** PAXG against XAUt on Ethereum (Uniswap V3, among the catalog's pools), as DexScreener writes it. */
const GOLD_PAIR = {
  chainId: 'ethereum',
  dexId: 'uniswap',
  labels: ['v3'],
  pairAddress: '0xc756bba710d45647715079ce50aa16aab36ded42',
  baseToken: { address: PAXG_ETH, symbol: 'PAXG', name: 'PAX Gold' },
  quoteToken: { address: '0x68749665ff8d2d112fa859aa293f07a622782f38', symbol: 'XAUt', name: 'Tether Gold' },
  priceNative: '0.9997',
  priceUsd: '3628.56',
  volume: { h24: 4_011_680.28 },
  liquidity: { usd: 5_920_142.21, base: 815.77, quote: 815.52 },
};
/** TSMC's token of xStocks, on X Layer alone (a chain DexScreener does not know). */
const TSMX = '0x27d62249488fc66ecbb92c8da3f56f700b8e8501';
/** Every service with data (prices, trading, lists) answers with an error; the chains still do. */
let servicesDown = false;
/** GoPlus calls every token it is asked for a fake (otherwise it does not answer). */
let fakeTokens = false;
/** Dollar price of the test chain's USDC at DexScreener (undefined: it does not answer). */
let usdcMarket: number | undefined;
/** The pools DexScreener names for the other stocks and funds of the app's lists: with the liquidity the list has, at 100 $ each. */
const listedPairs = (url: string): ReturnType<typeof screenerPair>[] => {
  const [, chain, asked] = /\/tokens\/v1\/([a-z]+)\/([0-9a-fx,]+)$/.exec(url) ?? [];
  const chainId = Object.entries(DEXSCREENER_CHAINS).find(([, name]) => name === chain)?.[0];
  return (asked ?? '').split(',').flatMap((address) => {
    const token = stockTokenAt(chainId, address) ?? rwaTokenAt(chainId, address);
    const usd = token?.chains.find((place) => place.chainId === chainId)?.liquidityUsd;
    return token && usd ? [{ ...screenerPair(address, token.symbol, token.name, 100, usd), dexId: 'uniswap', labels: ['v3'], quoteToken: { address: `0x${'0'.repeat(40)}`, symbol: 'ETH', name: 'Ether' } }] : [];
  });
};
/** A folder of pictures on IPFS, and what Routescan knows of the test chain's NFTs (every other chain: none, or not known). */
const CAT_FOLDER = 'QmeSjSinHpPnmXmspMjwiXyN6zS4E9zccariGR3jxcaWtq';
const nftTransfers: { contractAddress: string; tokenID: string; tokenName: string; tokenSymbol: string; to: string; kind: '721' | '1155' }[] = [];
const explorerAnswer = (url: string): { status: number; body: string } => {
  const chainId = /\/evm\/(\d+)\//.exec(url)![1]!;
  const params = new URL(url).searchParams;
  if (chainId === '4663') return { status: 404, body: '{"error":"chain not found"}' };
  const kind = params.get('action') === 'tokennfttx' ? '721' : '1155';
  const result = chainId === '8453' ? nftTransfers.filter((entry) => entry.kind === kind && entry.to.toLowerCase() === params.get('address')!.toLowerCase()) : [];
  return { status: 200, body: JSON.stringify(result.length ? { status: '1', message: 'OK', result } : { status: '0', message: 'No transactions found', result: [] }) };
};
await context.exposeFunction('__apiRequest', async (method: string, url: string, body: string, headersJson: string) => {
  if (rpcDown) return { status: 0, body: '', error: 'Netzwerkfehler' };
  const headers = JSON.parse(headersJson || '{}') as Record<string, string>;
  apiCalls.push({ method, url, body, headers });
  if (servicesDown) return { status: 503, body: '' };
  const fixture = (name: string) => readFileSync(join(ROOT, 'test', 'fixtures', name), 'utf8');
  const local = (text: string) =>
    text
      .replaceAll(RELAY_USER, bot.address.slice(2).toLowerCase())
      .replaceAll(RELAY_USDC, usdcAddress.slice(2).toLowerCase());
  const { pathname } = new URL(url);
  if (url.startsWith('https://api.routescan.io/')) return explorerAnswer(url);
  if (fakeTokens && url.startsWith('https://api.gopluslabs.io/')) {
    const token = new URL(url).searchParams.get('contract_addresses')!;
    return { status: 200, body: JSON.stringify({ code: 1, result: { [token]: { fake_token: { value: 1, true_token_address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913' }, is_open_source: '1' } } }) };
  }
  if (url === `https://ipfs.filebase.io/ipfs/${CAT_FOLDER}/7.json`) {
    return { status: 200, body: JSON.stringify({ name: 'Minka', description: 'Schläft am liebsten.', image: `ipfs://${CAT_FOLDER}/7.png`, attributes: [{ trait_type: 'Fell', value: 'getigert' }] }) };
  }
  if (url === 'https://api.hyperliquid.xyz/exchange') return hyperCoreExchange(body);
  if (url === 'https://api.hyperliquid.xyz/info') {
    // the ETF tab's markets of Hyperliquid: real answers, cut to a few markets (test/fixtures/hl-*.json); the other
    // perp DEXes of the list answer without markets
    const info = JSON.parse(body) as { type?: string; dex?: string; user?: string; coin?: string };
    // a wallet made in the app (the last section): HyperCore knows nothing of it
    if (walletMade && info.user && info.user.toLowerCase() !== bot.address.toLowerCase()) {
      const none = { accountValue: '0.0', totalNtlPos: '0.0', totalRawUsd: '0.0', totalMarginUsed: '0.0' };
      const nothing: Record<string, unknown> = {
        spotClearinghouseState: { balances: [] },
        clearinghouseState: { marginSummary: none, crossMarginSummary: none, crossMaintenanceMarginUsed: '0.0', withdrawable: '0.0', assetPositions: [], time: Date.now() },
        frontendOpenOrders: [],
        userVaultEquities: [],
        userRole: { role: 'missing' },
      };
      if (info.type && info.type in nothing) return { status: 200, body: JSON.stringify(nothing[info.type]) };
    }
    // HyperCore's spot account of the wallet (empty until HYPE came over from HyperEVM) and the HYPE/USDC book
    if (info.type === 'spotClearinghouseState') {
      assert.equal(info.user?.toLowerCase(), bot.address.toLowerCase(), 'HyperCore: das eigene Konto');
      const hype = await coreHype();
      const usdt0 = await coreUsdt0();
      const balances = [
        ...(core.usdc > 0 ? [{ coin: 'USDC', token: 0, total: core.usdc.toFixed(8), hold: '0.0', entryNtl: '0.0' }] : []),
        ...(hype > 0 ? [{ coin: 'HYPE', token: 150, total: hype.toFixed(8), hold: '0.0', entryNtl: '0.0' }] : []),
        ...(usdt0 > 0 ? [{ coin: 'USDT0', token: 268, total: usdt0.toFixed(8), hold: '0.0', entryNtl: '0.0' }] : []),
      ];
      return { status: 200, body: JSON.stringify({ balances }) };
    }
    // the perps account (USDC moved there from spot), without positions
    if (info.type === 'clearinghouseState') {
      assert.equal(info.user?.toLowerCase(), bot.address.toLowerCase(), 'HyperCore: das eigene Perps-Konto');
      const value = core.perp.toFixed(6);
      const summary = { accountValue: value, totalNtlPos: '0.0', totalRawUsd: value, totalMarginUsed: '0.0' };
      const marks: Record<string, number> = { BTC: 45000, ETH: 3000 };
      const assetPositions = [...core.positions].map(([coin, position]) => ({
        type: 'oneWay',
        position: {
          coin,
          szi: String(position.size),
          entryPx: String(position.entry),
          positionValue: String(Math.abs(position.size) * marks[coin]!),
          unrealizedPnl: String(position.size * (marks[coin]! - position.entry)),
          liquidationPx: String(position.size > 0 ? position.entry * 0.4 : position.entry * 1.6),
          marginUsed: String((Math.abs(position.size) * marks[coin]!) / 2),
          leverage: { type: 'cross', value: 2 },
          maxLeverage: 25,
          cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
        },
      }));
      return { status: 200, body: JSON.stringify({ marginSummary: summary, crossMarginSummary: summary, crossMaintenanceMarginUsed: '0.0', withdrawable: value, assetPositions, time: Date.now() }) };
    }
    if (info.type === 'frontendOpenOrders') {
      const orders = core.stops.map((stop) => ({ coin: stop.coin, side: stop.isBuy ? 'B' : 'A', sz: String(stop.size), oid: stop.oid, isTrigger: true, triggerPx: String(stop.triggerPx), reduceOnly: true, orderType: 'Stop Market', isPositionTpsl: false }));
      return { status: 200, body: JSON.stringify(orders) };
    }
    if (info.type === 'userVaultEquities') {
      assert.equal(info.user?.toLowerCase(), bot.address.toLowerCase(), 'HyperCore: die eigenen Vaults');
      return { status: 200, body: JSON.stringify(core.hlp > 0 ? [{ vaultAddress: HLP_VAULT, equity: core.hlp.toFixed(6), lockedUntilTimestamp: core.hlpLockedUntil }] : []) };
    }
    if (info.type === 'vaultDetails') {
      const vault = JSON.parse(fixture('hl-hlp.json')) as Record<string, unknown>;
      return { status: 200, body: JSON.stringify({ ...vault, followerState: core.hlp > 0 ? { allTimePnl: '0.42' } : null }) };
    }
    if (info.type === 'userRole') {
      assert.equal(info.user?.toLowerCase(), bot.address.toLowerCase(), 'HyperCore: die eigene Rolle');
      return { status: 200, body: JSON.stringify({ role: (await coreHype()) > 0 || core.usdc > 0 ? 'user' : 'missing' }) };
    }
    if (info.type === 'l2Book' && info.coin === '@107') return { status: 200, body: fixture('hypercore-book.json') };
    if (info.type === 'spotMetaAndAssetCtxs') return { status: 200, body: fixture('hl-spot.json') };
    if (info.type === 'perpDexs') return { status: 200, body: fixture('hl-perp-dexs.json') };
    if (info.type === 'perpConciseAnnotations') return { status: 200, body: fixture('hl-annotations.json') };
    if (info.type === 'metaAndAssetCtxs') {
      const metas: Record<string, string> = { '': 'hl-meta-main.json', xyz: 'hl-meta-xyz.json', para: 'hl-meta-para.json', vntl: 'hl-meta-vntl.json', io: 'hl-meta-io.json' };
      const name = metas[info.dex ?? ''];
      if (!info.dex) {
        // Hyperliquid's own perps with ETH and BTC (the portfolio trader reads their funding; the ETF tab skips them)
        const [meta, contexts] = JSON.parse(fixture(name!)) as [{ universe: unknown[] }, unknown[]];
        meta.universe.push({ name: 'BTC', szDecimals: 5, maxLeverage: 40 }, { name: 'ETH', szDecimals: 4, maxLeverage: 25 });
        core.perpAssets.set(meta.universe.length - 2, 'BTC').set(meta.universe.length - 1, 'ETH');
        contexts.push(
          { funding: '0.0000125', openInterest: '48000', markPx: '45000', oraclePx: '45000', prevDayPx: '45500', dayNtlVlm: '3000000000', premium: '0.0' },
          { funding: '0.0000412', openInterest: '700000', markPx: '3000', oraclePx: '3000', prevDayPx: '2990', dayNtlVlm: '1000000000', premium: '0.0' },
        );
        return { status: 200, body: JSON.stringify([meta, contexts]) };
      }
      return { status: 200, body: name ? fixture(name) : JSON.stringify([{ universe: [], marginTables: [], collateralToken: 0 }, []]) };
    }
    if (info.type === 'fundingHistory') {
      // hourly funding (the funding carry's choice): ETH paid more than BTC; at most 500 hours a page like Hyperliquid
      const startTime = Number((info as { startTime?: number }).startTime ?? 0);
      const rate = info.coin === 'ETH' ? '0.0000412' : '0.0000125';
      const rows: { coin: string; fundingRate: string; premium: string; time: number }[] = [];
      for (let time = Math.ceil(startTime / 3_600_000) * 3_600_000; time <= Date.now() && rows.length < 500; time += 3_600_000) rows.push({ coin: info.coin!, fundingRate: rate, premium: '0', time });
      return { status: 200, body: JSON.stringify(rows) };
    }
    return { status: 200, body: JSON.stringify(hyperliquidCandles(body)) };
  }
  if (url.startsWith('https://lite-api.jup.ag/')) {
    // Jupiter: token list, quotes and the swap transaction (paid into the mock pool, see solana-mock.ts)
    const params = new URL(url).searchParams;
    if (pathname === '/tokens/v2/search') {
      const terms = (params.get('query') ?? '').toLowerCase().split(',');
      const list = [
        { id: WSOL_MINT, symbol: 'SOL', name: 'Wrapped SOL', decimals: 9, tokenProgram: TOKEN_PROGRAM, usdPrice: SOL_PRICE, isVerified: true },
        { id: USDC_MINT, symbol: 'USDC', name: 'USD Coin', decimals: 6, tokenProgram: TOKEN_PROGRAM, usdPrice: 1, isVerified: true },
        { id: PAXG_SOL, symbol: 'PAXG', name: 'Paxos Gold', decimals: 8, tokenProgram: TOKEN_PROGRAM, usdPrice: 3600, liquidity: 120_000, isVerified: true },
        { id: GLDX_SOL, symbol: 'GLDx', name: 'Gold xStock', decimals: 8, tokenProgram: TOKEN_2022_PROGRAM, usdPrice: 336, liquidity: 450_000, isVerified: true },
        // (the euro's second source: DexScreener refuses most of this test's tokens, then the app leaves it alone for a while)
        { id: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr', symbol: 'EURC', name: 'EURC', decimals: 6, tokenProgram: TOKEN_PROGRAM, usdPrice: 1.08, isVerified: true },
        { id: VTX_SOL, symbol: 'VTx', name: 'Vanguard Total World xStock', decimals: 8, tokenProgram: TOKEN_2022_PROGRAM, usdPrice: 140, isVerified: true },
        // a coin the app does not list: the savings plan's search finds it, the fake with its name not
        { id: 'ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY', symbol: 'MOODENG', name: 'Moo Deng', decimals: 6, tokenProgram: TOKEN_PROGRAM, usdPrice: 0.05, liquidity: 5_000_000, isVerified: true },
        { id: 'Fa1seMoodeng11111111111111111111111111111111', symbol: 'MOODENG', name: 'Moo Deng 2', decimals: 6, tokenProgram: TOKEN_PROGRAM, usdPrice: 0.05, liquidity: 9_000_000, isVerified: false },
        // the finder's two tokens that keep a part of a transfer: Jupiter has checked one of them
        { id: '8nTzRn2pbSD6dBZoAKqGcvQ3dJ5BNnuLYU7yRZMmDJJi', symbol: 'ONEPCT', name: 'One Percent', decimals: 6, tokenProgram: TOKEN_2022_PROGRAM, usdPrice: 0.5, isVerified: true },
        { id: '3Kz9Wq5hoyvJQn6aHC9SxSPyGbFTyMuxAoYPL1cs8YB7', symbol: 'FOURPCT', name: 'Four Percent', decimals: 6, tokenProgram: TOKEN_2022_PROGRAM, usdPrice: 0.5, isVerified: false },
        // NVDAx and SPYx (a real answer) for the tab "ETFs & Aktien"
        ...(rwaLive ? (JSON.parse(fixture('jupiter-tokens.json')) as { id: string; symbol: string }[]) : []),
      ].filter((token) => terms.some((term) => term === token.id.toLowerCase() || term === token.symbol.toLowerCase()));
      return { status: 200, body: JSON.stringify(list) };
    }
    // the traders: only VTx against USDC, 150,20 $ a share (its price in the token list is an old one)
    if (pathname === '/ultra/v1/order') {
      const amount = BigInt(params.get('amount')!);
      if (params.get('inputMint') !== USDC_MINT || params.get('outputMint') !== VTX_SOL) return { status: 400, body: '{"error":"Failed to get quotes"}' };
      const out = (amount * 10_000n) / 15_020n;
      const expireAt = Math.floor(Date.now() / 1000) + 50;
      const user = params.get('taker');
      const answer = { swapType: 'rfq', outAmount: out.toString(), inUsdValue: Number(amount) / 1e6, outUsdValue: (Number(out) / 1e8) * 149.9, feeBps: 10, expireAt: String(expireAt) };
      if (!user) return { status: 200, body: JSON.stringify(answer) };
      const blockhash = JSON.parse(solana.handle(JSON.stringify({ id: 0, method: 'getLatestBlockhash', params: [] }))).result.value;
      const [paid, bought] = [associatedTokenAddress(user, USDC_MINT, TOKEN_PROGRAM), associatedTokenAddress(user, VTX_SOL, TOKEN_2022_PROGRAM)];
      const readOnly = (pubkey: string) => ({ pubkey, isSigner: false, isWritable: false });
      const written = (pubkey: string, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
      const message = compileLegacyMessage(
        TRADER_PAIR.address,
        [
          { programId: ASSOCIATED_TOKEN_PROGRAM, keys: [written(user, true), written(bought), written(user, true), readOnly(VTX_SOL), readOnly(SYSTEM_PROGRAM), readOnly(TOKEN_2022_PROGRAM)], data: Uint8Array.from([1]) },
          {
            programId: RFQ_PROGRAM,
            keys: [
              written(user, true),
              written(TRADER_PAIR.address, true),
              written(paid),
              written(associatedTokenAddress(TRADER_PAIR.address, USDC_MINT, TOKEN_PROGRAM)),
              written(bought),
              written(associatedTokenAddress(TRADER_PAIR.address, VTX_SOL, TOKEN_2022_PROGRAM)),
              ...[USDC_MINT, TOKEN_PROGRAM, VTX_SOL, TOKEN_2022_PROGRAM, SYSTEM_PROGRAM].map(readOnly),
            ],
            data: Uint8Array.from([0xa8, 0x60, 0xb7, 0xa3, 0x5c, 0x0a, 0x28, 0xa0, ...u64Bytes(amount), ...u64Bytes(out), ...u64Bytes(BigInt(expireAt)), 10, 0, 0, 0, 0]),
          },
        ],
        blockhash.blockhash,
      );
      return { status: 200, body: JSON.stringify({ ...answer, requestId: 'order-1', transaction: encodeBase64(unsignedTransaction(message)) }) };
    }
    if (pathname === '/ultra/v1/execute') {
      // the trader signs last and gets its stock only now
      const { signedTransaction } = JSON.parse(body) as { signedTransaction: string };
      const signed = addSignature(parseTransaction(decodeBase64(signedTransaction)), TRADER_PAIR);
      solana.setTokens(TRADER_PAIR.address, VTX_SOL, 10n ** 10n, TOKEN_2022_PROGRAM);
      const sent = JSON.parse(solana.handle(JSON.stringify({ id: 0, method: 'sendTransaction', params: [encodeBase64(serializeTransaction(signed.signatures, signed.messageBytes))] })));
      return { status: 200, body: JSON.stringify(sent.error ? { status: 'Failed', error: sent.error.message } : { status: 'Success', signature: sent.result }) };
    }
    // Jupiter Lend: a real answer (December 2026)
    if (pathname === '/lend/v1/earn/tokens') return { status: 200, body: readFileSync(join(ROOT, 'test', 'fixtures', 'jupiter-lend.json'), 'utf8') };
    if (pathname === '/swap/v1/quote') {
      if (params.get('inputMint') !== WSOL_MINT || params.get('outputMint') !== USDC_MINT) return { status: 400, body: '{"error":"Could not find any route"}' };
      const amount = BigInt(params.get('amount')!);
      const out = (amount * BigInt(SOL_PRICE)) / 1000n;
      const minimum = (out * (10_000n - BigInt(params.get('slippageBps')!))) / 10_000n;
      return {
        status: 200,
        body: JSON.stringify({
          inputMint: WSOL_MINT,
          inAmount: amount.toString(),
          outputMint: USDC_MINT,
          outAmount: out.toString(),
          otherAmountThreshold: minimum.toString(),
          swapMode: 'ExactIn',
          slippageBps: Number(params.get('slippageBps')),
          priceImpactPct: '0.0001',
          routePlan: [{ swapInfo: { ammKey: SOL_POOL, label: 'Orca Whirlpool', inputMint: WSOL_MINT, outputMint: USDC_MINT, inAmount: amount.toString(), outAmount: out.toString() }, percent: 100 }],
        }),
      };
    }
    if (pathname === '/swap/v1/swap') {
      const request = JSON.parse(body) as { quoteResponse: { inAmount: string; outAmount: string }; userPublicKey: string };
      const user = request.userPublicKey;
      const blockhash = JSON.parse(solana.handle(JSON.stringify({ id: 0, method: 'getLatestBlockhash', params: [] }))).result.value;
      const message = compileLegacyMessage(
        user,
        [
          setComputeUnitLimit(150_000),
          setComputeUnitPrice(10_000n),
          createAssociatedTokenAccountIdempotent(user, user, USDC_MINT, TOKEN_PROGRAM),
          {
            programId: MOCK_JUPITER_PROGRAM,
            keys: [
              { pubkey: user, isSigner: true, isWritable: true },
              { pubkey: SOL_POOL, isSigner: false, isWritable: true },
              { pubkey: associatedTokenAddress(user, USDC_MINT, TOKEN_PROGRAM), isSigner: false, isWritable: true },
              { pubkey: USDC_MINT, isSigner: false, isWritable: false },
            ],
            data: mockSwapData(BigInt(request.quoteResponse.inAmount), BigInt(request.quoteResponse.outAmount)),
          },
        ],
        blockhash.blockhash,
      );
      return { status: 200, body: JSON.stringify({ swapTransaction: encodeBase64(unsignedTransaction(message)), lastValidBlockHeight: blockhash.lastValidBlockHeight }) };
    }
    return { status: 404, body: '{"error":"not found"}' };
  }
  if (/^https:\/\/(api\.orca\.so|api-v3\.raydium\.io|dlmm\.datapi\.meteora\.ag|sol-explorer\.pancakeswap\.com)\//.test(url)) {
    // the DEXes of Solana name their pools themselves. Real answers: Orca's two largest of GLDx (17.12.2026; Raydium and
    // Meteora have none), and from placesLive on the largest of SPYx at all three (31.12.2026)
    const { host, searchParams } = new URL(url);
    const place = JSON.parse(fixture('solana-place.json')) as { of: { orca: any; raydium: any; meteoraX: any; meteoraY: any } };
    const last = pathname.split('/').at(-1)!;
    const found = (one: unknown) => (one ? { status: 200, body: JSON.stringify(one) } : { status: 404, body: '{"message":"not found"}' });
    const both = (searchParams.get('tokensBothOf') ?? searchParams.get('token') ?? '').split(',');
    if (host === 'api.orca.so') {
      const gldx = (JSON.parse(fixture('orca-pools-gldx.json')) as { data: { address: string }[] }).data;
      const spyx = (placesLive ? place.of.orca.data : []) as { address: string; tokenA: { address: string }; tokenB: { address: string } }[];
      if (last !== 'pools') {
        const one = [...gldx, ...spyx].find(({ address }) => address === last);
        return found(one && { data: one });
      }
      // (asked for a pair, the same list of GLDx)
      const list = both.includes(GLDX_SOL) ? gldx : spyx.filter(({ tokenA, tokenB }) => both.every((mint) => mint === tokenA.address || mint === tokenB.address));
      return found({ data: list, meta: { cursor: { previous: null, next: null } } });
    }
    // (PancakeSwap's as they came: its pools of SPYx. Byreal's are read from the chain)
    if (host === 'sol-explorer.pancakeswap.com') {
      const answers = JSON.parse(fixture('solana-pancake-antworten.json')) as Record<'mint' | 'one' | 'none', { data: { id: string }[] }>;
      const spyx = searchParams.get('token0') === 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W' || searchParams.get('token1') === 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
      return found(last === 'ids' ? (placesLive && searchParams.get('ids') === answers.one.data[0]!.id ? answers.one : answers.none) : placesLive && spyx ? answers.mint : { success: true, data: [], count: 0, pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
    }
    if (host === 'api-v3.raydium.io') {
      const list = (placesLive ? place.of.raydium.data.data : []) as { id: string; mintA: { address: string }; mintB: { address: string } }[];
      if (last === 'ids') return found({ id: 'test', success: true, data: [list.find(({ id }) => id === searchParams.get('ids')) ?? null] });
      const pools = list.filter(({ mintA, mintB }) => [searchParams.get('mint1'), searchParams.get('mint2')].every((mint) => !mint || mint === mintA.address || mint === mintB.address));
      return found({ id: 'test', success: true, data: { count: pools.length, data: pools, hasNextPage: false } });
    }
    const list = (placesLive ? [...place.of.meteoraX.data, ...place.of.meteoraY.data] : []) as { address: string; token_x: { address: string }; token_y: { address: string } }[];
    if (last !== 'pools') return found(list.find(({ address }) => address === last));
    const wanted = searchParams.get('filter_by')!.split(' && ').map((part) => part.split('=') as ['token_x' | 'token_y', string]);
    const pools = list.filter((pool) => wanted.every(([side, mint]) => pool[side].address === mint));
    return found({ total: pools.length, pages: 1, current_page: 1, page_size: 50, data: pools });
  }
  if (url.startsWith('https://transaction-v1.raydium.io/')) {
    if (raydiumOffers && pathname === '/compute/swap-base-in') {
      const params = new URL(url).searchParams;
      const out = (BigInt(params.get('amount')!) * BigInt(SOL_PRICE) * 995n) / 1_000_000n;
      return {
        status: 200,
        body: JSON.stringify({ id: 'test', success: true, version: 'V1', data: { outputAmount: out.toString(), otherAmountThreshold: ((out * 995n) / 1000n).toString(), priceImpactPct: 0.02, routePlan: [{}] } }),
      };
    }
    // Raydium's router has no way for this pair (the app shows it among the failed sources)
    return { status: 200, body: JSON.stringify({ id: 'test', success: false, version: 'V1', msg: 'ROUTE_NOT_FOUND' }) };
  }
  if (url === 'https://api.relay.link/quote/v3' && headers['x-api-key'] !== relayKey) {
    // looked at before the request itself (measured 22.12.2026)
    return { status: 401, body: '{"message":"Unauthorized: Check API Key or API session","errorCode":"UNAUTHORIZED_QUOTE"}' };
  }
  if (url === 'https://api.relay.link/quote/v3' && body === '{}') {
    return { status: 400, body: '{"message":"body must have required property \'user\'","errorCode":"INVALID_REQUEST_PARAMS"}' };
  }
  if (url.startsWith('https://api.relay.link/quote/') && body.includes('"originChainId":792703809')) {
    return { status: 400, body: '{"message":"No routes found","errorCode":"NO_SWAP_ROUTES_FOUND"}' };
  }
  if (url.startsWith('https://api.relay.link/')) {
    if (relayDown.has(pathname)) return { status: 503, body: '' };
    if (pathname === '/chains') {
      const list = JSON.parse(fixture('relay-chains.json')) as { chains: { id: number; name: string; displayName: string; disabled?: boolean; depositEnabled?: boolean }[] };
      const like = list.chains.find((chain) => chain.id === 42161)!;
      const more = relayOff.size ? [{ ...like, id: 10, name: 'optimism', displayName: 'Optimism' }, { ...like, id: 57073, name: 'ink', displayName: 'Ink' }] : [];
      return { status: 200, body: JSON.stringify({ chains: [...more, ...list.chains].map((chain) => (relayOff.has(chain.id) ? { ...chain, disabled: true, depositEnabled: false } : chain)) }) };
    }
    if (pathname === '/currencies/v2') {
      relayLists++;
      return { status: 200, body: '[]' };
    }
    if (pathname === '/quote/v2') return { status: 200, body: local(fixture('relay-quote-v2.json')) };
    if (pathname === '/quote/v3') return { status: 200, body: local(JSON.stringify(asQuoteV3(JSON.parse(fixture('relay-quote-v2.json'))))) };
    if (pathname.startsWith('/intents/status')) {
      relayStatusCalls++;
      const done = relayStatusCalls > 1;
      return { status: 200, body: JSON.stringify({ status: done ? 'success' : 'pending', inTxHashes: [], txHashes: done ? [`0x${'ab'.repeat(32)}`] : [] }) };
    }
    return { status: 404, body: '{"message":"not found"}' };
  }
  if (url.startsWith('https://yields.llama.fi/poolsEnriched?pool=')) {
    // DefiLlama's details: a link for the BTC pool, none for the others
    const id = new URL(url).searchParams.get('pool');
    const data =
      id === 'btc-aero'
        ? [{ pool: id, url: BTC_POOL_PAGE, pool_old: `${'0x'}${'11'.repeat(20)}-base` }]
        : id === 'vault-usdc'
          ? [{ pool: id, url: VAULT_PAGE, pool_old: `${vaultAddress.toLowerCase()}-base` }]
          : [];
    return { status: 200, body: JSON.stringify({ status: 'success', data }) };
  }
  if (url.startsWith('https://yields.llama.fi/chart/')) {
    // DefiLlama's history: 120 days, APY between 30 and 50 %, TVL growing
    const start = Date.UTC(2026, 7, 1);
    const data = Array.from({ length: 120 }, (_, n) => ({
      timestamp: new Date(start + n * 86_400_000).toISOString(),
      tvlUsd: 2_000_000 + n * 20_000,
      apy: 40 + 10 * Math.sin(n / 9),
      apyBase: 30,
      apyReward: 10 + 10 * Math.sin(n / 9),
    }));
    return { status: 200, body: JSON.stringify({ status: 'success', data }) };
  }
  // (what was traded in Byreal's pools)
  if (placesLive && url.startsWith('https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/') && url.includes(byrealSpyx.spyxPool.address)) {
    return { status: 200, body: JSON.stringify((JSON.parse(fixture('solana-pancake-antworten.json')) as { gecko: object }).gecko) };
  }
  if (url.startsWith('https://api.geckoterminal.com/api/v2/networks/solana/pools/') && url.includes('/ohlcv/hour')) {
    // hourly candles of a Solana pool: the price goes 0.2 % up and down each hour (some 19 % a year), 20,000 $ an hour
    const hour = Math.floor(Date.now() / 3_600_000) * 3_600;
    const list = Array.from({ length: 168 }, (_, i) => {
      const close = i % 2 ? 336.7 : 336;
      return [hour - i * 3_600, close, close * 1.001, close * 0.999, close, 20_000];
    });
    return { status: 200, body: JSON.stringify({ data: { attributes: { ohlcv_list: list } } }) };
  }
  if (pagesLive && url.startsWith('https://api.geckoterminal.com/api/v2/networks/') && url.includes('/dexes/')) {
    const pages = JSON.parse(fixture('gecko-pages.json')) as Record<string, unknown>;
    return { status: 200, body: JSON.stringify(url.includes('/ramses-v3-robinhood/') && url.includes('page=1&') ? pages.robinhood : { data: [] }) };
  }
  if (url.startsWith('https://api.geckoterminal.com/api/v2/networks/') && url.includes('/tokens/multi/')) {
    // GeckoTerminal is asked for the tokens on X Layer alone: one of them (the others without data)
    const attributes = { address: TSMX, symbol: 'TSMx', price_usd: '245.5', total_reserve_in_usd: '256645.1', volume_usd: { h24: '91000.5' } };
    return { status: 200, body: JSON.stringify({ data: rwaLive && url.includes(TSMX) ? [{ type: 'token', attributes }] : [] }) };
  }
  if (url === `${DIRECTORY_URL}/pools.json`) {
    // a part of the real file, with the time of now
    if (!directoryLive) return { status: 404, body: '404: Not Found' };
    const listed = readDirectory(JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'pool-verzeichnis.json'), 'utf8')));
    // and a stock that got its first pool after the app was made
    const model = listed.pools.find((pool) => pool.chainId === '57073' && pool.dex !== 'uniswap-v4')!;
    const pool = { ...model, address: `0x${'ed'.repeat(20)}`, tokens: [model.tokens[0], NEW_STOCK] as [string, string], symbols: [model.symbols[0], 'ZZZTx'] as [string, string], tvlUsd: 90_000 };
    const token = { chainId: '57073', address: NEW_STOCK, symbol: 'ZZZTx', name: 'Neue Testfirma', issuer: 'xstocks', fund: false, liquidityUsd: 90_000 };
    return { status: 200, body: JSON.stringify(packDirectory({ ...listed, pools: [...listed.pools, pool], tokens: [token], counts: DIRECTORY_COUNTS, at: Date.now() - 3_600_000 })) };
  }
  if (directoryLive && url.startsWith('https://api.dexscreener.com/')) {
    // real answers of 27.12.2026: a pasted Uniswap V4 pool, a V2 pool, an address nobody knows; the pools of wSPYx on Ink
    const known = JSON.parse(fixture('dexscreener-lookup.json')) as { wspyxOnInk: unknown[]; v4Pool: { pairs: { pairAddress: string }[] }; v2Pool: { pairs: { pairAddress: string }[] }; nothing: unknown };
    if (url.includes('/latest/dex/search?q=')) {
      const asked = decodeURIComponent(url.split('?q=')[1]!).toLowerCase();
      return { status: 200, body: JSON.stringify([known.v4Pool, known.v2Pool].find((answer) => answer.pairs[0]!.pairAddress.toLowerCase() === asked) ?? known.nothing) };
    }
    if (url.toLowerCase().endsWith('/token-pairs/v1/ink/0xe7e553cd128f0011777323a0b44a7b96ea1cb540')) return { status: 200, body: JSON.stringify(known.wspyxOnInk) };
  }
  if (url.startsWith('https://api.dexscreener.com/latest/dex/pairs/solana/')) {
    // what was traded up to now in Solana's pools of the finder (the check of a card's numbers)
    const { screener } = JSON.parse(fixture('solana-place.json')) as { screener: { cpmm: { pairs: { pairAddress: string }[] } } };
    if (placesLive && url.endsWith(`/${screener.cpmm.pairs[0]!.pairAddress}`)) return { status: 200, body: JSON.stringify(screener.cpmm) };
    return { status: 200, body: JSON.stringify({ schemaVersion: '1.0.0', pairs: solanaPairs.filter((pair) => url.includes(pair.pairAddress)) }) };
  }
  if (url.startsWith('https://api.dexscreener.com/latest/dex/pairs/')) {
    // DexScreener's numbers of the catalog's pools: GLD/USDG (Uniswap V3) and SPY/USDG (Uniswap V4) on Robinhood
    // Chain (a real answer), PAXG/XAUt on Ethereum, the others without data
    const robinhood = rwaLive && url.includes('/pairs/robinhood/') ? url.toLowerCase() : '';
    const pairs = [
      ...(robinhood.includes(GLD_POOL) ? (JSON.parse(fixture('dexscreener-pairs.json')) as { pairs: unknown[] }).pairs : []),
      ...(robinhood.includes(HOOK_POOL.address) ? [hookPair] : []),
      ...(rwaLive && url.includes('/pairs/ethereum/') && url.toLowerCase().includes(GOLD_PAIR.pairAddress) ? [GOLD_PAIR] : []),
    ];
    return { status: 200, body: JSON.stringify({ schemaVersion: '1.0.0', pairs: pairs.length ? pairs : null }) };
  }
  // the market of the test chain's USDC, once the stablecoin watch is tried (1 $ or less)
  // the euro's price (EURC on Base), for the tax overview
  if (url === 'https://api.dexscreener.com/token-pairs/v1/base/0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42') {
    return { status: 200, body: JSON.stringify([screenerPair('0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', 'EURC', 'EURC', 1.08, 650_000)]) };
  }
  if (usdcMarket !== undefined && url.startsWith('https://api.dexscreener.com/token-pairs/v1/')) {
    // (the other tokens it does not know: an error would make the app ask nothing for a while)
    const asked = url.toLowerCase().endsWith(`/base/${usdcAddress.toLowerCase()}`);
    return { status: 200, body: JSON.stringify(asked ? [screenerPair(usdcAddress, 'USDC', 'USD Coin', usdcMarket, 5_000_000)] : []) };
  }
  if (rwaLive && url.startsWith('https://api.dexscreener.com/token')) {
    // DexScreener's pools of the tokenized funds and stocks ("tokens/v1": one pool for each asked token, "token-pairs/v1":
    // all of one): NVDA, AMC and RGTI on Robinhood Chain (real answers), on Base NVDAc and the token the app finds itself,
    // on Ethereum the gold tokens
    const stocks = JSON.parse(fixture('dexscreener-stocks.json')) as { tokens: any[]; amc: any[] };
    const all = url.endsWith('/token-pairs/v1/robinhood/0x05a3d1cd21d0c88145e82600e62e7e496e0f222b')
      ? stocks.amc
      : url.includes('/robinhood/')
        ? stocks.tokens
        : url.includes('/base/')
          ? [screenerPair(NVDAC_BASE, 'NVDAc', 'NVIDIA Corporation', 135.3, 4_300_000), screenerPair(FOUND_BASE, 'ZZTc', 'Zett Test, Inc.', 206.15, 211_116)]
          : url.includes('/ethereum/')
            ? [GOLD_PAIR]
            : [];
    const sides = (pair: any): string[] => [pair.baseToken.address.toLowerCase(), pair.quoteToken.address.toLowerCase()];
    const real = all.filter((pair) => sides(pair).some((address) => url.includes(address)));
    return { status: 200, body: JSON.stringify([...real, ...listedPairs(url).filter((pair) => !real.some((other) => sides(other).includes(pair.baseToken.address)))]) };
  }
  // not there at first: the app looks for Coinbase's new tokens again at the next reading, not a day later
  if (url.startsWith('https://api.dexscreener.com/token')) return { status: 503, body: '' };
  if (url.startsWith('https://api.merkl.xyz/v4/users/')) {
    // Merkl's rewards of the wallet, in the format of Merkl's API (claimed stays 0: the API lags behind a claim)
    const reward = merklReward;
    const data = [
      {
        chain: { id: 8453, name: 'Base' },
        rewards: [
          {
            root: reward.root,
            recipient: bot.address,
            amount: reward.amount.toString(),
            claimed: '0',
            // 3 $ earned, not in Merkl's tree yet
            pending: weth('0.001').toString(),
            proofs: reward.proofs,
            distributionChainId: 8453,
            token: { chainId: 8453, address: wethAddress, decimals: 18, symbol: 'WETH', price: 3000 },
          },
        ],
      },
    ];
    return { status: 200, body: JSON.stringify(data) };
  }
  return { status: 503, body: '{"message":"Test: kein Netz"}' };
});
// tsx keeps function names with a helper (__name) that the page does not have
await context.addInitScript('window.__name = (target) => target;');
await context.addInitScript(fakeNative, {
  contractsJson: contracts,
  finderTokensJson: JSON.stringify([await d.weth.getAddress(), await d.usdc.getAddress()]),
});

const page = await context.newPage();
// Playwright fetches the elements first and reads them after. Where the app draws anew in between, the old ones are read, and
// the text of an element that is no longer in the page has no line breaks ("±0,5 %182 %", 30.12.2026): then once more.
Object.getPrototypeOf(page.locator('html')).allInnerTexts = async function (this: any): Promise<string[]> {
  for (;;) {
    const texts = await this.evaluateAll((all: HTMLElement[]) => (all.every((element) => element.isConnected) ? all.map((element) => element.innerText) : undefined));
    if (texts) return texts;
  }
};
// A finger that picks from a select leaves the focus on it, and the page is not drawn while a field has the focus: a new order
// of the pool list showed only after another tap (until 2.3.3), and no test saw it because Playwright picks without the focus.
const choose = Object.getPrototypeOf(page.locator('html')).selectOption as (...args: unknown[]) => Promise<string[]>;
Object.getPrototypeOf(page.locator('html')).selectOption = async function (this: any, ...args: unknown[]): Promise<string[]> {
  await this.focus();
  return choose.apply(this, args);
};
// The app keeps a number and its unit together with a protected space (glue in dom.ts). For the checks it is a space.
const locators = Object.getPrototypeOf(page.locator('body')) as Record<string, (...args: unknown[]) => Promise<unknown>>;
const spaced = (value: unknown): unknown => (typeof value === 'string' ? value.replace(/\u00a0/g, ' ') : Array.isArray(value) ? value.map(spaced) : value);
for (const name of ['innerText', 'textContent', 'allInnerTexts', 'allTextContents', 'evaluate', 'evaluateAll']) {
  const read = locators[name]!;
  locators[name] = async function (this: unknown, ...args: unknown[]) {
    return spaced(await read.apply(this, args));
  };
}
const pageErrors: string[] = [];
page.on('pageerror', (error: Error) => pageErrors.push(error.message));
page.on('console', (message: any) => {
  if (message.type() !== 'error') return;
  // (a request that failed: which one, the text alone does not say)
  const { url } = message.location() as { url?: string };
  pageErrors.push(`${message.text()}${url && !message.text().includes(url) ? ` (${url})` : ''}`);
});
/**
 * What no page may show, whatever it is about: values that are no values, an icon above its words instead of before them,
 * text that runs out of the screen. Every picture is looked at for it (found by eye on 24.12.2026, no test had seen them).
 */
const pageFaults = async (): Promise<string[]> =>
  page.evaluate(() => {
    const faults: string[] = [];
    const seen = (node: Element) => (node as HTMLElement).offsetParent !== null || getComputedStyle(node).position === 'fixed';
    for (const node of document.querySelectorAll('body *')) {
      if (node.children.length || !seen(node) || node.closest('script, style, svg')) continue;
      const text = (node.textContent ?? '').trim();
      if (/\b(NaN|undefined|Infinity)\b|\[object |\bnull\b(?!;)/.test(text) && !/über null|Technischer Grund: /.test(text)) faults.push(`kein Wert: ${text.slice(0, 80)}`);
      // (readable() puts the engine's words for a mistake of the app this way: here every answer is whole)
      if (/die Antwort war unvollständig/.test(text)) faults.push(`Fehler der App: ${text.slice(0, 80)}`);
      if (/\b(\p{L}{4,}):? \1\b/u.test(text)) faults.push(`doppeltes Wort: ${text.slice(0, 80)}`);
      if (/\bbis Block \d/.test(text) && !node.closest('.log')) faults.push(`Block statt Uhrzeit: ${text.slice(0, 80)}`);
      if (/(?<![\d.,#/v])0\.\d+ ?(ETH|WETH|USDC|SOL|\$|%)/.test(text)) faults.push(`Punkt statt Komma: ${text.slice(0, 80)}`);
    }
    // (a word that ends one element and starts the next: "Abholen wartet" + "wartet auf …")
    for (const node of document.querySelectorAll('main strong')) {
      const next = node.nextSibling?.textContent ?? '';
      const last = /(\p{L}{4,})\W*$/u.exec(node.textContent ?? '')?.[1];
      if (last && seen(node) && new RegExp(`^\\s*${last}(?!\\p{L})`, 'u').test(next)) faults.push(`doppeltes Wort: ${node.textContent}${next.slice(0, 40)}`);
    }
    for (const node of document.querySelectorAll('.icon-words, h3.logo-line')) {
      const icon = node.querySelector(':scope > svg, :scope > .token-avatar');
      if (!icon || !seen(node)) continue;
      const range = document.createRange();
      const words = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim());
      if (!words) continue;
      range.selectNodeContents(words);
      const [a, b] = [icon.getBoundingClientRect(), range.getBoundingClientRect()];
      // (parts that are folded away or off the screen have no size)
      if (a.height && b.height && a.bottom <= b.top + 1) faults.push(`Symbol über dem Text: ${(node.textContent ?? '').trim()}`);
    }
    const width = document.documentElement.clientWidth;
    for (const node of document.querySelectorAll('main p, main strong, .dialog p, .dialog strong, .dialog span')) {
      if (node.children.length || !seen(node) || !(node.textContent ?? '').trim()) continue;
      const box = node.getBoundingClientRect();
      // (bars that scroll sideways hold more than the screen on purpose)
      if (box.width && box.right > width + 1 && !node.closest('.segmented, .chips, .tag-chips, [class*="scroll"], [class*="chips"]')) faults.push(`läuft aus dem Bild: ${(node.textContent ?? '').trim().slice(0, 80)}`);
    }
    // a number of a chart that is cut off reads as another one ("2,5 Mio. $" was "5 Mio. $" until 2.1.0)
    for (const node of document.querySelectorAll('svg text')) {
      const [box, chart] = [node.getBoundingClientRect(), node.closest('svg')!.getBoundingClientRect()];
      if (box.width && (box.left < chart.left - 0.5 || box.right > chart.right + 0.5 || box.top < chart.top - 2 || box.bottom > chart.bottom + 2)) faults.push(`im Diagramm abgeschnitten: ${node.textContent}`);
    }
    // a word torn in two: its box is squeezed ("gesend|et"); hashes and addresses may break
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = words.nextNode(); node; node = words.nextNode()) {
      const parent = node.parentElement;
      if (!parent || !seen(parent) || parent.closest('script, style, svg, textarea, code, .log, .mono')) continue;
      for (const match of (node.textContent ?? '').matchAll(/(?<![\p{L}\d./:_-])\p{L}{4,24}(?![\p{L}\d./:_-])/gu)) {
        const range = document.createRange();
        range.setStart(node, match.index!);
        range.setEnd(node, match.index! + match[0].length);
        if (new Set([...range.getClientRects()].filter((box) => box.width).map((box) => Math.round(box.top))).size > 1) faults.push(`Wort zerrissen: ${match[0]} in „${(node.textContent ?? '').trim().slice(0, 50)}“`);
      }
    }
    return [...new Set(faults)];
  });
/** Collected over the whole run, so that one does not hide the others; none may be left at its end. */
const faultsSeen: string[] = [];
const shot = async (name: string) => {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
  // the page as HTML too: the look can be checked again with a changed style.css (scripts/preview-css.mjs)
  writeFileSync(join(SHOTS, `${name}.html`), await page.content());
  for (const fault of await pageFaults()) {
    if (faultsSeen.some((entry) => entry.endsWith(fault))) continue;
    faultsSeen.push(`${name}: ${fault}`);
    console.log(`  ⚠ Bild ${name}: ${fault}`);
  }
};
/** The tabs at the bottom of the app. */
const TAB_OF: Record<string, string> = { DEXe: 'Finden', Pools: 'Finden', Vaults: 'Finden', Verlauf: 'Übersicht', Einstellungen: 'Übersicht' };
/** Opens a tab or one of the pages behind them, the way the user gets there. */
const gotoTab = async (label: string) => {
  const tab = TAB_OF[label] ?? label;
  const button = page.locator('nav.tabbar').getByRole('tab', { name: tab, exact: true });
  await button.click();
  await page.locator(`nav.tabbar [aria-selected="true"][aria-label="${tab}"]`).waitFor();
  if (tab === 'Finden' && label !== tab) {
    const part = page.locator('.finder-modes').getByRole('button', { name: label, exact: true });
    if ((await part.getAttribute('aria-pressed')) !== 'true') await part.click();
  }
  // (the tab keeps the page of a bot that was open)
  if (label === 'Bots' && (await page.locator('.back-button').count())) await page.locator('.back-button').click();
  if (label === 'Verlauf' || label === 'Einstellungen') {
    // (tapped on one of its pages, the tab goes back to the overview itself)
    await page.locator(label === 'Verlauf' ? '.open-verlauf' : '.open-einstellungen').click();
    await page.locator('header.top.back').waitFor();
  }
  // (what is below the screen comes a moment later, src/app/stages.ts)
  await page.locator('main:not([aria-busy])').waitFor();
};
/**
 * Most steps need what a card keeps behind "Mehr": the test opens every section as soon as it is there, like a user who
 * looks at everything. `showClosed(true)`: from now on the page as it is without a tap.
 */
/** The page of a bot, once it is open. */
const botPage = (id: string) => page.locator(`section.bots-card[data-id="${id}"]`);
/** Its line in the list of the tab. */
const botLine = (id: string) => page.locator(`li.bots-row[data-id="${id}"]`);
/** Opens the page of a bot from the list, as the user does. */
const openBot = async (id: string) => {
  if (await botPage(id).count()) return botPage(id);
  await gotoTab('Bots');
  const finished = page.locator('.bots-finished:not([open]) > summary');
  if (!(await botLine(id).isVisible()) && (await finished.count())) await finished.click();
  await botLine(id).locator('.bots-open').click();
  await botPage(id).waitFor();
  await page.locator('main:not([aria-busy])').waitFor();
  return botPage(id);
};
/** The templates: at once while there is no bot, else behind "Neuer Bot". */
const openTemplates = async () => {
  if (await page.locator('.bots-templates').count()) return;
  await gotoTab('Bots');
  if (!(await page.locator('.bots-templates').count())) await page.locator('.new-bot').click();
  await page.locator('.bots-templates').waitFor();
};
/** What the total is made of: behind the total itself. */
const totalParts = async (): Promise<string> => {
  await page.locator('button.wallet-total').click();
  const parts = (await page.locator('.dialog .wallet-split').innerText()).replace(/[\u00a0\u202f]/g, ' ');
  await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
  return parts;
};
/** "Senden" and "Empfangen" of the overview, on Solana. */
const onSolana = async (what: 'Senden' | 'Empfangen') => {
  await page.locator('.wallet-card .quick-actions').getByRole('button', { name: what }).click();
  await page.locator('.dialog').getByRole('button', { name: `${what} auf Solana` }).click();
};
const showClosed = (closed: boolean) => page.evaluate((value) => void ((window as any).__closed = value), closed);
const text = () => page.locator('main').innerText();
/** Numbers and texts still "being read" on the page: with a source out none may stay (see "Alle Datendienste aus"). */
const openEnds = async (): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll('main *')]
      .filter((node) => !node.children.length && (node as HTMLElement).offsetParent !== null)
      .map((node) => (node.textContent ?? '').trim())
      .filter((text) => text === '…' || /(gelesen|geladen|lädt|liest|Lade .*) …$/.test(text)),
  );
/** Waits until nothing on the page is open any more; names what stayed. */
async function nothingOpen(where: string, seconds = 100): Promise<void> {
  let left: string[] = [];
  await until(`${where}: nichts bleibt offen stehen`, async () => (left = await openEnds()).length === 0, seconds).catch((error: Error) => {
    throw new Error(`${error.message}: ${left.join(' | ')}`);
  });
}
/** A check that ran into a reload of the page (its context went away): it counts as "not yet". */
async function settled(check: () => Promise<boolean>): Promise<boolean> {
  try {
    return await check();
  } catch (error) {
    if (/Execution context was destroyed|navigation|Target closed|frame was detached/i.test(String(error))) return false;
    throw error;
  }
}

/** Scrolls an element into view; the page draws cards anew now and then, so a replaced element is looked up again. */
async function scrollTo(locator: { scrollIntoViewIfNeeded: (options?: { timeout?: number }) => Promise<void> }, what = 'Element im Bild'): Promise<void> {
  await until(what, () => locator.scrollIntoViewIfNeeded({ timeout: 5_000 }).then(() => true, () => false), 30);
}

/** The pool finder's "Aktualisieren": it may still read the chains (slow RPCs answer late), so first until it is free again. */
async function refreshFinder(finder: import('playwright').Locator): Promise<void> {
  const button = finder.getByRole('button', { name: 'Aktualisieren' });
  await until('Pool-Finder fertig geladen', async () => button.isEnabled(), 180);
  await button.click();
}

/** What the app shows, the end of its log and the requests it still waits for: says why a step failed. */
async function stateOfApp(): Promise<string> {
  await shot('fehler');
  // (the log is stored in the fake storage of the page)
  const log = (JSON.parse((await storage()).protokoll ?? '[]') as Array<{ text?: string } | string>)
    .slice(-25)
    .map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry)))
    .join('\n');
  const open = [...openPosts.values()].map((post) => `${Date.now() - post.at} ms ${post.url} ${post.body}`).join('\n');
  return `${await text()}\n--- Protokoll (jetzt ${Date.now()}) ---\n${log}\n--- Offene Anfragen ---\n${open || 'keine'}\n--- Von der Chain abgelehnt ---\n${refused.slice(-3).join('\n') || 'nichts'}`;
}
let stateShown = false;
async function until(what: string, check: () => Promise<boolean>, seconds = 120): Promise<void> {
  const started = Date.now();
  while (!(await settled(check))) {
    if (Date.now() - started > seconds * 1000) {
      const state = await stateOfApp();
      stateShown = true;
      throw new Error(`Zeitüberschreitung: ${what}\n${state}`);
    }
    await sleep(500);
  }
}
// every other failure (an assertion, a wait of Playwright) with the same
process.once('uncaughtException', (error) => {
  console.error(error);
  const state = stateShown ? Promise.resolve('') : Promise.race([stateOfApp(), sleep(20_000).then(() => 'Die Seite antwortet nicht.')]);
  void state.then(console.error, () => undefined).finally(() => process.exit(1));
});
const storage = async (): Promise<Record<string, string>> => page.evaluate(() => JSON.parse(localStorage.getItem('__fake') ?? '{}'));

// ================================================================== setup
console.log('\n=== Einrichtung ===');
await page.goto(`${ORIGIN}/index.html`);
await page.getByText('Conan Money einrichten').waitFor();
assert.equal(await page.evaluate(() => (window as any).__secure), true, 'Einrichtung muss Screenshots sperren');
assert.equal(await page.locator('select').count(), 0, 'keine Netzwerkwahl mehr bei der Einrichtung');
await page.locator('textarea').first().fill('0x1234');
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.getByText('falsche Format').waitFor();
ok('Einrichtung: falscher Schlüssel wird mit Erklärung abgelehnt');

await page.getByRole('button', { name: 'Seed-Phrase' }).click();
await page.locator('textarea').nth(1).fill(SEED);
await page.getByRole('button', { name: 'Konten anzeigen' }).click();
await page.getByText('Konto 5').waitFor();
await shot('1-einrichtung-seed');
const botShort = `${bot.address.slice(0, 6)}…${bot.address.slice(-4)}`;
const accountRow = page.locator('label.account', { hasText: 'Konto 3' });
assert.ok((await accountRow.innerText()).includes(botShort), 'Konto 3 = Adresse wie in MetaMask');
await accountRow.locator('input').check();
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.getByText('Bot im Hintergrund').waitFor();
let saved = await storage();
assert.deepEqual(unpackKeys(saved.__tresor!), { evm: KEYS[2], solana: exportPrivateKey(SOL_PAIR) }, 'nur die Schlüssel des gewählten Kontos im Tresor (EVM und Solana)');
assert.ok(!JSON.stringify(saved).includes('junk'), 'Seed-Phrase darf nirgends gespeichert sein');
assert.equal(await page.evaluate(() => (window as any).__secure), false);
assert.match(await page.locator('.positions-card').innerText(), /Noch keine Position/);
assert.match(await page.locator('.home-account').innerText(), /Bot-Konto[\s\S]*Bot ist aus/);
// the Solana wallet of the seed phrase is there at once, not only after the next start
await page.locator('section.solana-card').getByRole('button', { name: 'Solana-Adresse kopieren' }).waitFor();
assert.equal(await page.getByRole('button', { name: 'Solana-Wallet einrichten' }).count(), 0);
ok('Einrichtung über Seed-Phrase: Konto 3 gewählt, nur dessen Schlüssel gespeichert (EVM und Solana wie Phantom), Seed-Phrase nicht');

// the local chain stands in for Base: its RPC URL goes into the network settings
await gotoTab('Einstellungen');
await page.getByRole('button', { name: 'Netzwerke einstellen' }).click();
const networks = page.locator('.dialog');
for (const name of ['Base', 'Ethereum', 'Robinhood Chain', 'Arbitrum', 'OP Mainnet', 'Ink', 'Arc']) {
  assert.ok(((await networks.textContent()) ?? '').includes(name), `Netzwerk ${name}`);
}
await networks.getByLabel('RPC-URL Base').fill('http://8.8.8.8:8545');
await networks.getByRole('button', { name: 'Speichern' }).click();
await networks.getByText(/Base: .*Heimnetz/).waitFor();
await networks.getByLabel('RPC-URL Base').fill(RPC);
await networks.getByRole('button', { name: 'Speichern' }).click();
await page.getByText('Gespeichert.', { exact: true }).waitFor();
assert.deepEqual(JSON.parse((await storage()).einstellungen!).chains, { '8453': { rpcUrl: RPC } });
ok('Netzwerke: alle Aero-Chains (auch Robinhood Chain und Arc), eigene RPC-URL je Chain, unverschlüsseltes http nur im Heimnetz');

// ================================================================== position, APR, range
console.log('\n=== Position hinzufügen, APR, Range ===');
await gotoTab('DEXe');
await page.getByPlaceholder('Nummer, z. B. 12345').fill(firstId.toString());
await page.getByRole('button', { name: 'Hinzufügen' }).click();
await page.getByText('Position hinzugefügt').waitFor({ timeout: 60_000 });
// asked right away how the bot should manage it; here: only watch for now
await page.getByText(`Neue Position #${firstId}`).waitFor();
// compound by the gas is the default of new positions (1.57.0)
assert.equal(await page.locator('.dialog select[aria-label="Auto-Compound"]').inputValue(), 'auto', 'Auto-Compound automatisch (nach Gas)');
await page.locator('.dialog label.option', { hasText: 'Nur beobachten' }).click();
await page.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
const card = page.locator('section.position').first();
await until('Positionskarte', async () => (await card.locator('.range-track.in').count()) === 1);
// what one sees without a tap: the pair with its worth, the bar with its three numbers, what is open, two buttons and "Mehr"
{
  await showClosed(true);
  if ((await card.locator('.more-button').getAttribute('aria-expanded')) === 'true') await card.locator('.more-button').click();
  assert.equal(await card.locator('.more-body').isVisible(), false, '„Mehr“ ist zu');
  assert.deepEqual(await card.locator('.position-ops:visible .op').allInnerTexts(), ['Abholen', 'Erhöhen', 'Mehr']);
  assert.equal((await card.locator('.range-ends > span').allInnerTexts()).length, 3, 'unteres Ende, Preis, oberes Ende');
  assert.match((await card.locator('.position-worth').innerText()).replace(/[\u00a0\u202f]/g, ' '), /^[\d.]+,\d\d \$/);
  await shot('2a-position-kompakt');
  await showClosed(false);
  await card.locator('.more-button').click();
}
await until('Auto-Compound nach Gas', async () => /Auto-Compound\s+automatisch/.test(await card.innerText()));
assert.equal(JSON.parse((await storage()).einstellungen!).slots[0].compoundAuto, true, 'gespeichert: automatisch');
await until('APR', async () => /APR live/i.test(await card.innerText()));
assert.ok((await card.innerText()).includes('wie beim Start: ±'), 'Range wie beim Start');
const cells = await card.locator('.apr-cell strong').allInnerTexts();
assert.equal(cells.length, 2);
for (const cell of cells) assert.ok(percentOf(cell) > 0, `APR-Wert statt „${cell}“`);
assert.ok(!(await card.innerText()).includes('liefert'), 'keine Hinweise auf fehlende Tape-Daten');
await shot('2-position');
ok(`Position #${firstId} hinzugefügt: im Bereich, Modus „Nur beobachten“, APR live (${cells.join(' / ')}), Range wie beim Start`);

// adding is in the tab DEXe (Aero there), the cards are in "Positionen"
await gotoTab('DEXe');
await page.getByPlaceholder('Nummer, z. B. 12345').fill('999999');
await page.getByRole('button', { name: 'Hinzufügen' }).click();
await page.getByText(/Position #999999 gibt es im Aero-Position-Manager auf Base nicht/).waitFor({ timeout: 60_000 });
await gotoTab('Positionen');
assert.equal(await page.locator('section.position').count(), 1, 'keine Karte für eine falsche Nummer');
assert.equal(JSON.parse((await storage()).einstellungen!).slots.length, 1, 'nichts gespeichert');
ok('Falsche Positionsnummer: klare Meldung, nichts hinzugefügt');

await card.getByRole('button', { name: 'Range & APR' }).click();
const dialog = page.locator('.dialog');
await dialog.getByText('Gebühren-APR').waitFor({ timeout: 60_000 });
for (const label of ['±0,5 %', '±1,5 %', '±3,5 %']) assert.ok((await dialog.innerText()).includes(label), `Vorschlag ${label}`);
const aprRow = async (label: string) =>
  (await dialog.locator('.apr-row', { hasText: label }).first().locator(':scope > span').allInnerTexts()).slice(1).map(percentOf);
const [narrowAero, narrowFees] = await aprRow('±0,5 %');
const [wideAero, wideFees] = await aprRow('±3,5 %');
assert.ok(
  narrowAero! > wideAero! && narrowFees! > wideFees!,
  `enge Range: höhere APR (±0,5 %: ${narrowAero} / ${narrowFees}, ±3,5 %: ${wideAero} / ${wideFees})`,
);
// the range optimizer: the table shows its candidates, the net line the width it would take now
await dialog.getByLabel(/^Automatisch: die Breite mit der besten Netto-APR/).check();
await until('Netto-Zeile mit der Wahl', async () => /jetzt wäre es ±[\d,]+ %/.test(await dialog.locator('.apr-net').innerText()), 60);
const netLine = await dialog.locator('.apr-net').innerText();
const autoPick = /jetzt wäre es (±[\d,]+ %)/.exec(netLine)![1]!;
assert.ok(netLine.includes('±20 %') && netLine.includes('±5 %'), `alle Breiten der Wahl (${netLine})`);
await until('Wahl markiert', async () => (await dialog.locator('.apr-row.selected').count()) === 1, 10);
assert.ok((await dialog.locator('.apr-row.selected').innerText()).includes(autoPick), `markiert: ${autoPick}`);
await shot('3a-range-automatisch');
ok(`Range automatisch im Dialog: ${autoPick} (${netLine.slice(0, 120)}…)`);
await dialog.locator('.chips').getByRole('button', { name: '±10 %', exact: true }).click();
await until('Eingabe-Zeile', async () => (await dialog.innerText()).includes('Eingabe'), 60);
await dialog.locator('.apr-row', { hasText: '±1,5 %' }).first().click();
await dialog.locator('select').selectOption('ja');
await shot('3-range-apr');
await dialog.getByRole('button', { name: 'Speichern' }).click();
await until('manuelle Range', async () => (await card.innerText()).includes('manuell: −1,5 % / +1,5 %'), 10);
ok(`Range-Dialog: APR je Vorschlag (±0,5 %: ${narrowAero} / ${narrowFees} %, ±3,5 %: ${wideAero} / ${wideFees} %), eigene Eingabe (±10 %) gelesen, ±1,5 % gewählt, Staken an`);

await card.getByRole('button', { name: 'Einstellungen' }).click();
await dialog.locator('input[type=number]').fill('0');
await dialog.getByRole('button', { name: 'Speichern' }).click();
await card.getByRole('button', { name: 'Automatisch' }).click();
await page.getByText('Automatisch handeln?').waitFor();
await page.getByRole('button', { name: 'Ja, automatisch' }).click();
await page.getByText('Schalte unter „Übersicht“ noch').waitFor();
ok('Einstellungen der Position gespeichert, Modus Automatisch erst nach Bestätigung');

// ================================================================== bot on, out of range, rebalance
console.log('\n=== Bot an, Preis verlässt die Range, Rebalance ===');
await gotoTab('Übersicht');
await page.locator('label.switch', { hasText: 'Bot im Hintergrund' }).click();
await until('erster Durchlauf', async () => (await page.evaluate(() => (window as any).__cycles.end)) > 0, 60);
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true);
assert.match(await page.evaluate(() => (window as any).__cycles.summary), /^1 Position · alle im Bereich · APR \d/, 'APR in der Benachrichtigung');
// on: the overview needs no switch any more, the header says it; the switch is behind the account
await until('Kopfzeile: Bot läuft', async () => /Bot läuft · geprüft \d\d:\d\d/.test(await page.locator('.home-account').innerText()), 20);
assert.equal(await page.locator('.bot-card').count(), 0, 'kein Schalter auf der Übersicht, solange der Bot läuft');
await page.locator('.home-account').click();
assert.ok((await page.locator('.dialog .menu-chains').innerText()).includes('Base'), 'Chain mit Guthaben im Menü');
await shot('3b-bot-und-konten');
await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
await gotoTab('Positionen');
const old = await positionOf(firstId);
await moveTo(old.tickUpper + 300);
// (as arbitrage would: the pair's other pool goes there too, else the bot waits for the two to agree)
await moveTo(await tick(), 50);
// the first position's saved state (after the pool switcher's move further down: the new position's)
let stateKey = `position/pos-8453-${firstId}`;
await until(
  'Rebalance fertig',
  async () => {
    const state = JSON.parse((await storage())[stateKey] ?? '{}');
    return state.history?.length === 1 && !state.rebalance;
  },
  180,
);
const cyclesAtDone: number = await page.evaluate(() => (window as any).__cycles.end);
assert.ok(
  (JSON.parse((await storage()).protokoll ?? '[]') as Array<{ text?: string }>).some((entry) =>
    /kam seit 7 min nicht weiter\. Die App hat die Seite des Bots neu gestartet/.test(entry.text ?? ''),
  ),
  'Neustart nach einem hängenden Prüflauf im Protokoll',
);
saved = await storage();
const state = JSON.parse(saved[stateKey]!);
const newId = BigInt(state.tokenId);
assert.equal((await positionOf(firstId)).liquidity, 0n, 'alte Position leer');
assert.equal(getAddress(await d.npm.ownerOf(newId)), gaugeAddress, 'neue Position gestakt (Erträge: AERO)');
const fresh = await positionOf(newId);
const now = await tick();
assert.ok(fresh.tickLower <= now && now < fresh.tickUpper, 'neue Range enthält den Preis');
assert.ok(fresh.tickUpper - fresh.tickLower >= 200 && fresh.tickUpper - fresh.tickLower <= 400, 'Breite ±1,5 % (≈ 300 Ticks)');
await until('Karte nach Rebalance', async () => ((await card.textContent()) ?? '').includes(`vorher #${firstId}`), 30);
assert.ok((await card.locator('.position-id').innerText()).trim() === `#${newId}`, 'neue Nummer am Paar');
// the new position shows at once, not the old (out of range) one until the next check
await until(
  'neue Position sofort angezeigt',
  async () => {
    return (await card.locator('.range-track.in').count()) === 1 && !/dem Bereich/.test(await card.innerText());
  },
  10,
);
assert.ok(
  (await page.evaluate(() => (window as any).__cycles.end)) <= cyclesAtDone + 1,
  'ohne eine weitere Prüfung abzuwarten',
);
await card.locator('summary', { hasText: 'Verlauf' }).click();
// profit or loss: open on the card, and it goes on across the rebalance
const resultText = async (of = card) => (await of.locator('.position-pnl').first().innerText()).replace(/[\u00a0\u202f]/g, ' ');
await until('Gewinn/Verlust über den Rebalance hinweg', async () => /über 1 Rebalance hinweg/.test(await resultText()), 30);
assert.match(await resultText(), /gewinn\/verlust gesamt/i);
assert.match(await resultText(), /[+−]?\d+,\d+ \$/);
// what it earned, apart from the price, and its parts folded away
assert.match(await resultText(), /Verdient/);
assert.match(await resultText(), /Gegen nur halten/);
await card.locator('.earnings-details summary').click();
{
  const parts = (await card.locator('.earnings-parts').innerText()).replace(/[\u00a0\u202f]/g, ' ');
  for (const part of ['Gebühren', 'Gas', 'Range', 'Kursänderung der Token', 'Gewinn/Verlust in dieser Zeit']) assert.ok(parts.includes(part), `${part}: ${parts}`);
  const value = (label: string) => Number(new RegExp(`${label}\\s+([+−-]?)([\\d.]+,\\d+)`).exec(parts)!.slice(1).join('').replace(/\./g, '').replace(',', '.').replace('−', '-'));
  // the lines add up to the result (each is rounded to a cent)
  assert.ok(Math.abs(value('Gegen nur halten') + value('Kursänderung der Token') - value('Gewinn/Verlust in dieser Zeit')) < 0.03, parts);
  assert.match(parts, /Gas\s+−\d+,\d+ \$/, `der Rebalance hat Gas gekostet: ${parts}`);
}
await shot('4-nach-rebalance');
const notes: string[] = await page.evaluate(() => (window as any).__notifications);
const done = notes.find((note) => note.startsWith('✅ Rebalanced · '));
assert.ok(done, `Benachrichtigung „Rebalanced“ (${notes.join(' | ')})`);
assert.ok(done!.includes(`#${newId}`) && done!.includes('· Base: ✅ Rebalance fertig.'), done);
assert.ok(notes.some((note) => note.startsWith('🔄 Rebalance startet · ')), 'Benachrichtigung beim Start');
ok(`Automatischer Rebalance aus der App: #${firstId} -> #${newId}, ±1,5 %, gestakt, Benachrichtigung „${done!.split(':')[0]}“`);
// the page told the platform about the operation (web app: screen on, reminder), and a stop of the page in its middle
// is in the log with its times
const operations = (await page.evaluate(() => (window as any).__operations)) as { open: boolean; text: string }[];
assert.ok(operations.length >= 2 && operations[0].open && /^Rebalance (WETH\/USDC|USDC\/WETH)/.test(operations[0].text), JSON.stringify(operations));
assert.equal(operations[operations.length - 1].open, false, 'danach nichts mehr offen');
assert.ok(
  (JSON.parse((await storage()).protokoll ?? '[]') as Array<{ text?: string }>).some((entry) =>
    /^Die App lief von \d\d:\d\d bis \d\d:\d\d nicht \(27 min\).*In dieser Zeit ging nichts weiter: Rebalance, Schritt „/.test(entry.text ?? ''),
  ),
  'Pause der Seite im Protokoll',
);
ok(`Web-App-Hinweise: ${operations.length} Meldungen an die Plattform („${operations[0].text}“), Pause der Seite im Protokoll`);

// inside the minimum stake time (5 blocks here) earned() says 0: the card shows the rewards held back instead
await mine(1, 120);
await until(
  'gesperrte Rewards auf der Karte',
  async () => /AERO · (frei ab|noch in der Mindest-Stakezeit)/.test(await card.locator('.rewards-hero').innerText().catch(() => '')),
  60,
);
assert.equal(await gauge['earned(address,uint256[])']!(bot.address, [newId]), 0n, 'earned() in der Mindest-Stakezeit 0');
// the card may be drawn anew while the screenshot waits for it to stand still: try again then
for (let attempt = 1; ; attempt++) {
  try {
    // (in the middle of the screen: the tabs at the bottom would lie over it)
    await card.locator('.rewards-hero').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await card.locator('.rewards-hero').screenshot({ path: join(SHOTS, '4b-gesperrte-rewards.png'), timeout: 10_000 });
    break;
  } catch (error) {
    if (attempt === 3) throw error;
  }
}
ok(`Mindest-Stakezeit: Karte zeigt die gesperrten AERO-Rewards („${(await card.locator('.rewards-hero').innerText()).replace(/\s+/g, ' ')}“)`);

// ================================================================== compound
console.log('\n=== Compound (gestakt: AERO -> Pool-Token) ===');
await mine(20, 180); // AERO rewards accrue, minimum stake time passes
const liquidityBefore = fresh.liquidity;
// the chain holds the transactions back for a moment: the compound stays open while the app is tried
await provider.send('evm_setAutomine', [false]);
await card.getByRole('button', { name: 'Jetzt compounden' }).click();
await until('Compound offen', async () => Boolean(JSON.parse((await storage())[stateKey] ?? '{}').rebalance?.pendingTx), 60);
await until('Compound in der Karte', async () => (await card.innerText()).includes('Compound läuft'), 30);
await gotoTab('Übersicht');
await page.locator('.home-account').click();
await page.locator('.dialog label.switch', { hasText: 'Bot im Hintergrund' }).click();
await page.getByText('Bot ausschalten?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Abbrechen' }).click();
assert.match(await page.locator('.home-account').innerText(), /Bot läuft/, 'ohne Bestätigung bleibt der Bot an');
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true, 'Hintergrunddienst bleibt an');
await gotoTab('Positionen');
await card.getByRole('button', { name: 'Nur beobachten' }).click();
await page.getByText('Auf „Nur beobachten“ stellen?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Abbrechen' }).click();
assert.equal(JSON.parse((await storage()).einstellungen!).slots[0].mode, 'automatisch', 'ohne Bestätigung bleibt der Modus');
await provider.send('evm_setAutomine', [true]);
await provider.send('evm_mine', []);
ok('Während eines offenen Compound: Ausschalten und Wechsel des Modus nur nach Rückfrage');
await until(
  'Compound fertig',
  async () => {
    const s = JSON.parse((await storage())[stateKey] ?? '{}');
    return s.history?.length === 2 && !s.rebalance;
  },
  180,
);
const afterCompound = JSON.parse((await storage())[stateKey]!);
const compoundId = BigInt(afterCompound.tokenId);
assert.equal(afterCompound.history[1].kind, 'compound');
assert.equal(getAddress(await d.npm.ownerOf(compoundId)), gaugeAddress, 'nach dem Compound wieder gestakt');
assert.ok((await positionOf(compoundId)).liquidity > liquidityBefore, 'Liquidität gestiegen');
await until('Compound in der Karte', async () => (await card.innerText()).includes('letzter vor'), 30);
ok(`Compound: Rewards entstakt, in Pool-Token getauscht, eingezahlt, wieder gestakt (#${compoundId})`);

// ================================================================== stake switch, value breakdown
console.log('\n=== Wert-Aufteilung und Schalter Staken / Entstaken ===');
{
  // the breakdown of the value opens below the card's key figures
  await card.locator('summary', { hasText: 'Zusammensetzung des Werts' }).click();
  const cardText = await card.innerText();
  assert.ok(cardText.includes('In der Position'), 'Aufteilung des Werts');
  assert.ok(/In der Position\s*[\d.,]+ (\$|USDC) · [\d,]+ %/.test(cardText), cardText);
  assert.ok(!cardText.includes('Bestand'), 'kein unklarer „Bestand“ mehr');
  await mine(10, 60); // past the minimum stake time
  await card.getByRole('button', { name: 'Gebühren (entstaken)' }).click();
  await page.getByText('Jetzt entstaken (Gebühren)?').waitFor();
  await page.locator('.dialog').getByRole('button', { name: 'Entstaken' }).click();
  await until(
    'entstakt',
    async () => {
      const s = JSON.parse((await storage())[stateKey] ?? '{}');
      return s.history?.length === 3 && !s.rebalance;
    },
    180,
  );
  let s = JSON.parse((await storage())[stateKey]!);
  assert.equal(s.history[2].staking, 'entstaked');
  assert.equal(getAddress(await d.npm.ownerOf(BigInt(s.tokenId))), bot.address, 'Position wieder im Wallet');
  // saved, also after the switch "Bot im Hintergrund" was used (until 1.2.5 such changes were lost at a restart)
  assert.equal(JSON.parse((await storage()).einstellungen!).slots[0].stake, 'nein', 'Einstellung folgt dem Schalter');
  await until('Karte zeigt entstakt', async () => (await card.innerText()).includes('Nicht gestakt · verdient Gebühren'), 30);
  await shot('12-entstakt');
  await card.getByRole('button', { name: 'AERO-Rewards (staken)' }).click();
  await page.getByText('Jetzt staken (AERO-Rewards)?').waitFor();
  await page.locator('.dialog').getByRole('button', { name: 'Staken' }).click();
  await until(
    'gestakt',
    async () => {
      const state = JSON.parse((await storage())[stateKey] ?? '{}');
      return state.history?.length === 4 && !state.rebalance;
    },
    180,
  );
  s = JSON.parse((await storage())[stateKey]!);
  assert.equal(s.history[3].staking, 'gestaked');
  assert.equal(getAddress(await d.npm.ownerOf(BigInt(s.tokenId))), gaugeAddress, 'wieder im Gauge');
  assert.equal(JSON.parse((await storage()).einstellungen!).slots[0].stake, 'ja');
  await until('Karte zeigt gestakt', async () => (await card.innerText()).includes('Gestakt · verdient AERO'), 30);
  ok('Schalter Erträge: per Tippen entstakt (Gebühren) und wieder gestakt (AERO), Einstellung folgt; Wert mit Aufteilung');
}

// ================================================================== increase, decrease, claim (zap in and out)
console.log('\n=== Erhöhen, Verringern, Abholen (Zap) ===');
{
  const now = async () => JSON.parse((await storage())[stateKey] ?? '{}');
  const done = async (length: number) => {
    const s = await now();
    return s.history?.length === length && !s.rebalance;
  };
  const auths = async (title: string) => ((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === title).length;
  let length = (await now()).history.length as number;
  const id = BigInt((await now()).tokenId);
  await until('Knöpfe an der Positionskarte', async () => (await card.locator('.claim-position, .increase-position, .decrease-position').count()) === 3, 30);
  await shot('12b-position-aendern');

  // claim: the position was staked a moment ago, so the claim waits for the end of the minimum stake time
  await card.locator('.claim-position').click();
  let dialog = page.locator('.dialog', { hasText: 'Erträge abholen' });
  await dialog.waitFor();
  assert.ok(/Mindest-Stakezeit/.test(await dialog.innerText()), await dialog.innerText());
  await dialog.getByRole('button', { name: 'Abholen' }).click();
  await until('Abholen wartet', async () => /Abholen wartet/.test(await card.locator('.position-request').innerText().catch(() => '')), 30);
  await shot('12c-abholen-wartet');
  await card.locator('.cancel-request').click();
  await until('Abholen abgebrochen', async () => (await card.locator('.claim-position, .increase-position, .decrease-position').count()) === 3, 30);
  assert.equal((await now()).history.length, length, 'abgebrochen: nichts passiert');
  await mine(10, 60); // past the minimum stake time
  const aeroBefore = (await d.aero.balanceOf(bot.address)) as bigint;
  const liquidityBefore = (await positionOf(id)).liquidity;
  await card.locator('.claim-position').click();
  dialog = page.locator('.dialog', { hasText: 'Erträge abholen' });
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Abholen' }).click();
  await until('abgeholt', () => done(length + 1), 120);
  length++;
  let s = await now();
  assert.equal(s.history.at(-1).kind, 'claim');
  assert.equal(BigInt(s.tokenId), id, 'dieselbe Position');
  assert.equal((await positionOf(id)).liquidity, liquidityBefore, 'Liquidität unverändert');
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'bleibt gestakt');
  const claimed = ((await d.aero.balanceOf(bot.address)) as bigint) - aeroBefore;
  assert.ok(claimed > 0n, 'AERO im Wallet');
  assert.equal(await auths('Erträge abholen'), 2, 'Abholen mit Fingerabdruck/PIN');
  ok(`Abholen: wartet in der Mindest-Stakezeit (abbrechbar), dann ${formatUnits(claimed, 18)} AERO ins Wallet, Position bleibt gestakt`);

  // decrease by 25 %, all in USDC: the bot swaps the WETH part in the pool of the position
  const usdcBefore = (await d.usdc.balanceOf(bot.address)) as bigint;
  const wethBefore = (await d.weth.balanceOf(bot.address)) as bigint;
  await card.locator('.decrease-position').click();
  dialog = page.locator('.dialog', { hasText: /(WETH|USDC)\/(WETH|USDC) verringern/ });
  await dialog.waitFor();
  await dialog.getByRole('button', { name: '25 %' }).click();
  const usdcAddress = getAddress(await d.usdc.getAddress());
  await dialog.getByLabel('Auszahlen als').selectOption(usdcAddress);
  assert.ok(/im Pool der Position in USDC/.test(await dialog.locator('.payout-note').innerText()), await dialog.locator('.payout-note').innerText());
  await shot('12d-verringern');
  await dialog.getByRole('button', { name: 'Verringern' }).click();
  await until('verringert', () => done(length + 1), 180);
  length++;
  s = await now();
  assert.equal(s.history.at(-1).kind, 'decrease');
  const left = (await positionOf(id)).liquidity;
  const share = Number((left * 10_000n) / liquidityBefore) / 100;
  assert.ok(share > 74.5 && share < 75.5, `75 % bleiben: ${share} %`);
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'wieder gestakt');
  assert.ok(((await d.usdc.balanceOf(bot.address)) as bigint) > usdcBefore, 'USDC ins Wallet');
  // staking again collects the fees the position earned on the bot's own swap: a little WETH comes back (dust)
  assert.ok(((await d.weth.balanceOf(bot.address)) as bigint) <= wethBefore + weth('0.0005'), 'WETH getauscht');
  ok(`Verringern: 25 % abgezogen, WETH im Pool in USDC getauscht, ${share} % bleiben gestakt in #${id}`);

  // zap in: increase with AERO, a token outside the pool; the app swaps it first (here directly in the AERO/USDC pool)
  await (await d.aero.mint(bot.address, weth('400'))).wait();
  await gotoTab('Übersicht');
  await page.locator('.wallet-more').click();
  await until('AERO im Wallet', async () => (await page.locator('section.tokens-card .wallet-token').allInnerTexts()).some((t) => t.startsWith('AERO')), 60);
  await gotoTab('Positionen');
  await mine(10, 60);
  const liquidityMiddle = (await positionOf(id)).liquidity;
  const aeroHeld = (await d.aero.balanceOf(bot.address)) as bigint;
  await card.locator('.increase-position').click();
  dialog = page.locator('.dialog', { hasText: /(WETH|USDC)\/(WETH|USDC) erhöhen/ });
  await dialog.waitFor();
  const pick = dialog.getByLabel('Einzahlen mit');
  // what of the gas coin can be spent is asked of the chain: an unreadable answer is told, a late one never lands in the
  // field of another token
  const gasOption = (await pick.locator('option').allInnerTexts()).find((t) => t.includes('(Gas-Coin)'));
  assert.ok(gasOption, 'ETH wählbar');
  const payIn = dialog.getByLabel('Betrag', { exact: true });
  await pick.selectOption({ label: gasOption });
  gasBalance = 'silent';
  await dialog.getByRole('button', { name: /^50 % / }).click();
  await dialog.getByText('Guthaben gerade nicht lesbar.').waitFor({ timeout: 60_000 });
  assert.equal(await payIn.inputValue(), '');
  await shot('12e-erhoehen-stumm');
  gasBalance = 'now';
  await dialog.getByRole('button', { name: /^50 % / }).click();
  await until('Hälfte des Gas-Coins', async () => (await payIn.inputValue()) !== '', 30);
  assert.equal(await dialog.locator('.share-silent').count(), 0, 'Hinweis wieder weg');
  gasBalance = 'held';
  await dialog.getByRole('button', { name: /^Max / }).click();
  const aeroFirst = (await pick.locator('option').allInnerTexts()).find((t) => t.startsWith('AERO'))!;
  await pick.selectOption({ label: aeroFirst });
  gasBalance = 'now';
  await sleep(1_500);
  assert.equal(await payIn.inputValue(), '', 'der Betrag in ETH steht nicht bei AERO');
  const aeroOption = (await pick.locator('option').allInnerTexts()).find((t) => t.startsWith('AERO'));
  assert.ok(aeroOption, `AERO wählbar: ${(await pick.locator('option').allInnerTexts()).join(' | ')}`);
  await pick.selectOption({ label: aeroOption });
  await dialog.getByLabel('Betrag', { exact: true }).fill('300');
  await until('Einsatz', async () => /Einsatz ≈/.test(await dialog.innerText()), 10);
  await shot('12e-erhoehen-zap');
  await dialog.getByRole('button', { name: 'Erhöhen' }).click();
  const first = dialog;
  dialog = page.locator('.dialog', { hasText: 'Tauschen und Position erhöhen?' });
  await dialog.waitFor({ timeout: 30_000 }).catch(async (error) => {
    throw new Error(`${error}\nDialog „erhöhen“: ${await first.locator('.error').innerText().catch(() => '(weg)')}`);
  });
  // headings are upper case by CSS (innerText follows text-transform)
  assert.ok(/Tauschen in (USDC|WETH)/i.test(await dialog.innerText()), await dialog.innerText());
  await dialog.getByRole('button', { name: 'Jetzt erhöhen' }).click();
  await until('erhöht', () => done(length + 1), 180);
  length++;
  s = await now();
  assert.equal(s.history.at(-1).kind, 'increase');
  assert.equal(BigInt(s.tokenId), id, 'dieselbe Position');
  assert.ok((await positionOf(id)).liquidity > liquidityMiddle, 'Liquidität gestiegen');
  assert.equal(aeroHeld - ((await d.aero.balanceOf(bot.address)) as bigint), weth('300'), '300 AERO getauscht');
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'wieder gestakt');
  assert.equal(await auths('Position erhöhen'), 1, 'Erhöhen mit Fingerabdruck/PIN');
  ok(`Zap in: 300 AERO über den besten Weg getauscht, dann #${id} erhöht und wieder gestakt`);

  // zap out: decrease by 20 % into AERO; the app swaps WETH and USDC after the bot paid them out
  await mine(10, 60);
  const aeroBeforeZap = (await d.aero.balanceOf(bot.address)) as bigint;
  await card.locator('.decrease-position').click();
  dialog = page.locator('.dialog', { hasText: /(WETH|USDC)\/(WETH|USDC) verringern/ });
  await dialog.waitFor();
  await dialog.getByLabel('Anteil in Prozent').fill('20');
  await dialog.getByLabel('Auszahlen als').selectOption(getAddress(await d.aero.getAddress()));
  assert.ok(/über den besten Weg/.test(await dialog.locator('.payout-note').innerText()));
  await dialog.getByRole('button', { name: 'Verringern' }).click();
  await until('verringert (Zap)', () => done(length + 1), 180);
  length++;
  // (more than the AERO rewards of the gauge, which come before the swaps are queued)
  await until('Auszahlung getauscht', async () => JSON.parse((await storage()).zapQueue ?? '[]').length === 0 && ((await d.aero.balanceOf(bot.address)) as bigint) > aeroBeforeZap + parseUnits('100', 18), 120);
  ok(`Zap out: 20 % von #${id} ausgezahlt und von der App in ${formatUnits(((await d.aero.balanceOf(bot.address)) as bigint) - aeroBeforeZap, 18)} AERO getauscht`);
}

// ================================================================== Merkl: rewards of campaigns, claimed by hand
console.log('\n=== Rewards bei Merkl ===');
{
  // read at the start of the app for all its chains in one question; valued with Merkl's price
  await gotoTab('Übersicht');
  const merklCard = page.locator('.merkl-card');
  await merklCard.waitFor();
  const cardText = (await merklCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(cardText, /Jetzt abholbar[\s\S]*60,00 \$/, cardText);
  assert.match(cardText, /0,02 WETH[\s\S]*Base/);
  assert.match(cardText, /Weitere 3,00 \$ sind verdient, aber von Merkl noch nicht freigegeben/);
  assert.equal(await merklCard.locator('.merkl-bot').count(), 1, 'Ernte-Bot vorgeschlagen');
  const asked = apiCalls.filter((call) => call.url.startsWith('https://api.merkl.xyz/v4/users/')).map((call) => decodeURIComponent(call.url));
  assert.ok(asked.some((url) => /chainId=8453,1,4663/.test(url)), `alle Chains in einer Anfrage: ${asked.join(' ')}`);
  await merklCard.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot('5m-merkl-rewards');
  const wethBefore = (await d.weth.balanceOf(bot.address)) as bigint;
  const usdcBefore = (await d.usdc.balanceOf(bot.address)) as bigint;
  await merklCard.getByRole('button', { name: 'Merkl-Rewards auf Base abholen' }).click();
  const dialog = page.locator('.dialog', { hasText: 'Merkl-Rewards abholen' });
  await dialog.waitFor();
  assert.match((await dialog.innerText()).replace(/[\u00a0\u202f]/g, ' '), /0,02 WETH[\s\S]*60,00 \$[\s\S]*Gas/);
  await dialog.getByLabel('Auszahlen als').selectOption(usdcAddress);
  await shot('5n-merkl-abholen');
  await dialog.getByRole('button', { name: 'Abholen', exact: true }).click();
  await until('Merkl-Rewards abgeholt', async () => ((await merkl.claimed(bot.address, wethAddress)) as { amount: bigint }).amount === HAND_CLAIM, 60);
  await until('Rewards in USDC getauscht', async () => JSON.parse((await storage()).zapQueue ?? '[]').length === 0 && ((await d.usdc.balanceOf(bot.address)) as bigint) > usdcBefore, 120);
  assert.equal((await d.weth.balanceOf(bot.address)) as bigint, wethBefore, 'nur die abgeholten WETH getauscht');
  assert.match((await storage()).walletHistory ?? '', /Merkl-Rewards abgeholt \(0,02 WETH\)/);
  assert.match((await storage()).walletHistory ?? '', /"0,02 WETH → 6\d,\d+ USDC"/, 'Beträge mit Komma');
  // Merkl's API still names the 0.02 WETH: the Distributor's count empties the list, the pending ones stay
  await until('nichts mehr abholbar', async () => (await merklCard.locator('.merkl-claim').count()) === 0, 30);
  assert.match((await merklCard.innerText()).replace(/[\u00a0\u202f]/g, ' '), /^[\s\S]*3,00 \$ sind verdient/);
  ok(`Rewards bei Merkl: 0,02 WETH (60 $) auf der Übersicht, beim Distributor geprüft, abgeholt und in ${formatUnits(((await d.usdc.balanceOf(bot.address)) as bigint) - usdcBefore, 6)} USDC getauscht; danach nicht noch einmal angeboten`);
}

// ================================================================== browser: open a position on aero.xyz
console.log('\n=== Browser: Position auf aero.xyz anlegen ===');
// "Browser" on the wallet card (was "aero.xyz"): the sites with the wallet and a field for any address
await gotoTab('Übersicht');
await page.locator('.wallet-card .quick-actions').getByRole('button', { name: 'Browser' }).click();
{
  const sites = page.locator('.dialog', { has: page.locator('button.browser-site') });
  await sites.waitFor();
  assert.equal(await sites.locator('button.browser-site').count(), 22, 'zwanzig DEX-Seiten (mit Fluxion, Project X, HyperSwap, Fables, Nest, KittenSwap, Hybra, Supernova und Alandale), DefiLlama und LlamaSwap');
  for (const name of ['Aero', 'Uniswap', 'PancakeSwap', 'Pharaoh', 'Blackhole', 'Thena', 'Up', 'Fluxion', 'Project X', 'HyperSwap', 'Fables', 'Nest', 'KittenSwap', 'Hybra', 'Supernova', 'Alandale', 'LlamaSwap']) {
    assert.equal(await sites.getByRole('button', { name: `${name} öffnen`, exact: true }).count(), 1, name);
  }
  // the list says „Auf diesen Seiten ist die Wallet verbunden“: not the pages that have to ask for it first
  for (const name of ['CommunityV3', 'Agni', 'Aerodrome', 'Velodrome']) assert.equal(await sites.getByRole('button', { name }).count(), 0, name);
  await shot('5a-browser');
  await sites.getByLabel('Adresse').fill('app.uniswap.org/positions');
  await sites.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await until('Uniswap im Browser der App', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://app.uniswap.org/positions', 10);
  // any other address opens there too (without the wallet, until the user allows it)
  await page.locator('.wallet-card .quick-actions').getByRole('button', { name: 'Browser' }).click();
  await sites.getByLabel('Adresse').fill('example.org');
  await sites.getByLabel('Adresse').press('Enter');
  await until('fremde Seite im eigenen Browser', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://example.org/', 10);
  assert.deepEqual(await page.evaluate(() => (window as any).__browserConfig.hosts), [], 'ohne Wallet');
  // … so do the pages of the first Aerodrome, which thieves had twice
  await page.locator('.wallet-card .quick-actions').getByRole('button', { name: 'Browser' }).click();
  await sites.getByLabel('Adresse').fill('aerodrome.finance');
  await sites.getByLabel('Adresse').press('Enter');
  await until('aerodrome.finance im eigenen Browser', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://aerodrome.finance/', 10);
  assert.deepEqual(await page.evaluate(() => (window as any).__browserConfig.hosts), [], 'auch dort ohne Wallet');
}
ok('Übersicht: Knopf „Browser“ statt „aero.xyz“ mit allen Seiten mit Wallet (DEXe, DefiLlama, LlamaSwap) und Adressfeld; andere Seiten im selben Browser, ohne Wallet');
// the Aero card is in the tab DEXe (Aero picked)
await gotoTab('DEXe');
// the DEXes as tiles with their logos, Aero picked; positions of a DEX counted on its tile
assert.equal(await page.locator('.dex-grid .dex-tile').count(), 30, 'alle DEXe als Kacheln (mit Ramses V3, Fluxion, Project X, HyperSwap, Fables, Nest, KittenSwap, Hybra, Supernova, Alandale, CommunityV3, Agni, Aerodrome (alt), Velodrome (alt), Orca, Raydium, Meteora, Byreal und PancakeSwap auf Solana), das alte Aerodrome einmal');
assert.equal(await page.locator('.dex-tile.active').getAttribute('aria-label'), 'Aero');
assert.ok(Number(await page.locator('.dex-tile.active .dex-tile-count').innerText()) >= 1, 'Zahl der Aero-Positionen');
// every tile's logo is built in (before, up., Ramses, Fluxion, Project X, HyperSwap, Fables, Orca and Raydium came
// over the network and stayed grey when that failed)
{
  const logos = await page.locator('.dex-grid .dex-tile img').evaluateAll((images) => images.map((image) => [image.closest('.dex-tile')?.getAttribute('aria-label'), (image as HTMLImageElement).src.slice(0, 5)]));
  assert.equal(logos.length, 30, `ein Logo je Kachel (${JSON.stringify(logos)})`);
  assert.deepEqual(logos.filter(([, src]) => src !== 'data:'), [], 'alle DEX-Logos eingebaut');
}
await shot('22-dexe');
// the Solana DEXes: a card with Solana as its chain and the pools of the finder; without a Solana wallet the way to one
await page.locator('.dex-tile.solana-dex-tile', { hasText: 'Orca' }).click();
{
  const card = page.locator('section.solana-dex');
  await card.waitFor();
  const text = await card.innerText();
  assert.ok(text.includes('Orca') && text.includes('Solana') && text.includes('www.orca.so'), text);
  assert.equal(await card.getByRole('button', { name: 'Pools im Finder' }).count(), 1);
  assert.equal(await page.locator('section.solana-add').count(), 1, 'Hinzufügen bzw. Solana-Wallet einrichten');
  await shot('22b-dexe-orca');
  // Meteora: bins instead of ticks, a position at most 69 bins, added by its address (the search does not find them)
  await page.locator('.dex-tile.solana-dex-tile', { hasText: 'Meteora' }).click();
  await page.locator('section.solana-dex', { hasText: 'app.meteora.ag' }).waitFor();
  const meteora = await page.locator('section.solana-dex').innerText();
  assert.ok(meteora.includes('DLMM') && meteora.includes('69 Bins') && /Adresse der Position/i.test(meteora), meteora);
  await shot('22c-dexe-meteora');
  // Byreal and PancakeSwap on Solana (the latter beside the one of the EVM chains)
  for (const [name, site, word] of [['Byreal', 'www.byreal.io', 'Extra-Rewards'], ['PancakeSwap', 'pancakeswap.finance', 'Solana']] as const) {
    await page.locator('.dex-tile.solana-dex-tile', { hasText: name }).click();
    const own = page.locator('section.solana-dex', { hasText: site });
    await own.waitFor();
    assert.ok((await own.innerText()).includes(word), await own.innerText());
    await shot(`22d-dexe-${name.toLowerCase()}-solana`);
  }
  // (not clicked here: it would leave the finder's filter on Solana for the checks of the finder below)
  await page.locator('.dex-tile', { hasText: 'Aero' }).first().click();
  await page.locator('section.aero').waitFor();
}
ok('DEXe: Orca, Raydium, Meteora, Byreal und PancakeSwap als Kacheln (Solana), Karte mit Seite, Merkmalen und „Pools im Finder“');
await page.locator('section.aero').getByRole('button', { name: 'Öffnen' }).click();
assert.equal(await page.evaluate(() => (window as any).__browser), AERO);
const aero = await context.newPage();
aero.on('pageerror', (error: Error) => pageErrors.push(`aero.xyz: ${error.message}`));
let nextRequest = 1;
// the message channel of BrowserPane.java: requests to the app page, its answers back to aero.xyz
await aero.exposeFunction('__toApp', async (message: string) => {
  const id = nextRequest++;
  await page.evaluate(([i, m]: readonly [number, string]) => (window as any).aeroApp.walletRequest(i, 'https://aero.xyz', m), [id, message] as const);
});
await page.exposeFunction('__walletRespond', async (_id: number, answer: string) => {
  await aero.evaluate((a: string) => (window as any).aeroWallet.onmessage({ data: a }), answer);
});
await aero.addInitScript(
  `window.aeroWallet = { postMessage: (m) => window.__toApp(m), onmessage: null };\n${readFileSync(join(WEB, 'inpage.js'), 'utf8')}`,
);
await aero.goto(`${AERO}/`);
const wallets: string[] = await aero.evaluate(() => {
  const names: string[] = [];
  window.addEventListener('eip6963:announceProvider', (event: any) => names.push(event.detail.info.name));
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  return names;
});
assert.deepEqual(wallets, ['Conan Money'], 'Wallet wird nach EIP-6963 angemeldet');
const eth = <T>(method: string, params: unknown[] = []): Promise<T> =>
  aero.evaluate(([m, p]: readonly [string, unknown[]]) => (window as any).ethereum.request({ method: m, params: p }), [method, params] as const) as Promise<T>;
const ethError = (method: string, params: unknown[] = []): Promise<{ code: number; message: string }> =>
  aero.evaluate(
    ([m, p]: readonly [string, unknown[]]) =>
      (window as any).ethereum
        .request({ method: m, params: p })
        .then(() => ({ code: 0, message: 'kein Fehler' }), (e: any) => ({ code: e.code, message: e.message })),
    [method, params] as const,
  );
assert.deepEqual(await eth('eth_requestAccounts'), [bot.address], 'angemeldet mit der Wallet der App');
assert.equal(await eth('eth_chainId'), '0x2105');
assert.ok(/^0x[0-9a-f]+$/.test(await eth<string>('eth_blockNumber')), 'Lesen über die RPC der App');
await aero.evaluate(() => {
  (window as any).__chainChanges = [];
  (window as any).ethereum.on('chainChanged', (id: string) => (window as any).__chainChanges.push(id));
});
await eth('wallet_switchEthereumChain', [{ chainId: '0x1237' }]); // Robinhood Chain (4663)
assert.equal(await eth('eth_chainId'), '0x1237');
assert.equal((await ethError('wallet_switchEthereumChain', [{ chainId: '0x539' }])).code, 4902, 'unbekannte Chain abgelehnt');
await eth('wallet_switchEthereumChain', [{ chainId: '0x2105' }]);
assert.deepEqual(await aero.evaluate(() => (window as any).__chainChanges), ['0x1237', '0x2105'], 'chainChanged an die Seite');
assert.equal((await ethError('eth_sign', [bot.address, '0x1234'])).code, 4200, 'eth_sign gesperrt');
// only aero.xyz gets the wallet
const foreign = await page.evaluate(
  () =>
    new Promise<string>((resolve) => {
      const w = window as any;
      w.__walletIntercept = (_id: number, answer: string) => {
        w.__walletIntercept = undefined;
        resolve(answer);
      };
      w.aeroApp.walletRequest(999, 'https://evil.example', JSON.stringify({ id: 1, method: 'eth_requestAccounts', params: [] }));
    }),
);
assert.equal(JSON.parse(foreign).error.code, 4100, 'andere Seiten bekommen die Wallet nicht');
ok('Browser: aero.xyz sieht die Wallet „Conan Money“ (EIP-6963), Konto der App, Chainwechsel auch auf Robinhood Chain, fremde Seiten und eth_sign abgelehnt');

// approvals and the new position, as aero.xyz would send them
const tokens = [token0, token1];
for (const token of tokens) {
  await eth('eth_sendTransaction', [
    { from: bot.address, to: await token.getAddress(), data: token.interface.encodeFunctionData('approve', [npmAddress, MaxUint256]) },
  ]);
}
let confirms: any[] = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms.length, 2);
assert.match(confirms[0].lines[0], /^Freigabe: unbegrenzt (WETH|USDC) für den Positionsmanager von Aero$/);
assert.ok(confirms[0].lines.some((line: string) => line === 'Netzwerk: Base'));
const spot = await tick();
const lowerTick = Math.floor((spot - 1000) / 100) * 100;
const upperTick = Math.floor((spot + 1000) / 100) * 100;
const [want0, want1] = amounts('0.5', '1500');
const mintData = d.npm.interface.encodeFunctionData('mint', [
  {
    token0: await token0.getAddress(),
    token1: await token1.getAddress(),
    tickSpacing: 100,
    tickLower: lowerTick,
    tickUpper: upperTick,
    amount0Desired: want0,
    amount1Desired: want1,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
    sqrtPriceX96: 0n,
  },
]);
// first the user says no
await page.evaluate(() => ((window as any).__confirmAnswer = false));
assert.equal((await ethError('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: mintData }])).code, 4001, 'abgelehnt');
await page.evaluate(() => ((window as any).__confirmAnswer = true));
const managedBefore = JSON.parse((await storage()).einstellungen!).slots.length;
const mintHash = await eth<string>('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: mintData }]);
confirms = await page.evaluate(() => (window as any).__confirms);
const mintConfirm = confirms[confirms.length - 1];
assert.equal(mintConfirm.title, 'Transaktion senden?');
assert.match(mintConfirm.lines[0], /^Neue Position (WETH\/USDC|USDC\/WETH)$/);
assert.ok(mintConfirm.lines.some((line: string) => line.startsWith('Range: ')), 'Range im Dialog');
assert.equal(mintConfirm.warning, undefined, 'keine Warnung beim Positionsmanager');
const mintReceipt = await provider.waitForTransaction(mintHash);
assert.equal(mintReceipt?.status, 1);
let mintedId = 0n;
for (const log of mintReceipt!.logs) {
  if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) mintedId = BigInt(log.topics[3]!);
}
await until(
  'neue Position in der App',
  async () => JSON.parse((await storage()).einstellungen!).slots.length === managedBefore + 1,
  60,
);
const toasts: string[] = await page.evaluate(() => (window as any).__toasts ?? []);
assert.ok(toasts.some((toast) => toast.includes(`Position #${mintedId} (Base) ist jetzt in der App`)), 'Hinweis über dem Browser');
assert.equal(await page.locator('.dialog').count(), 0, 'kein Dialog, solange der Browser offen ist');
ok(`Browser: Freigaben und neue Position #${mintedId} nur nach Bestätigung (Ablehnen → 4001), Position automatisch in der App`);

// back in the app: how should the bot manage it?
await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
await page.getByText(`Neue Position #${mintedId}`).waitFor();
const setup = page.locator('.dialog');
assert.ok((await setup.innerText()).includes('Base. Wie soll der Bot sie verwalten?'));
await shot('6-neue-position-aus-browser');
await setup.getByRole('button', { name: '±0,5 %' }).click();
await setup.getByRole('button', { name: 'Übernehmen' }).click();
const added = JSON.parse((await storage()).einstellungen!).slots.find((slot: any) => slot.positionId === mintedId.toString());
assert.equal(added.chainId, '8453');
assert.equal(added.mode, 'automatisch');
assert.deepEqual(added.range, { art: 'manuell', unten: 0.5, oben: 0.5 });
await until('zweite Karte', async () => (await page.locator('section.position').count()) === 2, 30);
ok(`Zurück in der App: Dialog für #${mintedId}, ±0,5 %, Automatisch – der Bot verwaltet sie`);

// on aero.xyz the new position is usually staked right away: approve for the gauge, then deposit
const approveData = d.npm.interface.encodeFunctionData('approve', [gaugeAddress, mintedId]);
await provider.waitForTransaction(await eth<string>('eth_sendTransaction', [{ from: bot.address, to: npmAddress, data: approveData }]));
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].lines[0], `Position #${mintedId} freigeben für ${gaugeAddress} (zum Staken)`);
const depositData = gauge.interface.encodeFunctionData('deposit', [mintedId]);
const depositReceipt = await provider.waitForTransaction(
  await eth<string>('eth_sendTransaction', [{ from: bot.address, to: gaugeAddress, data: depositData }]),
);
assert.equal(depositReceipt?.status, 1, 'im Browser gestakt');
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].lines[0], `Position #${mintedId} staken`);
assert.equal(getAddress(await d.npm.ownerOf(mintedId)), gaugeAddress);
const mintedCard = page.locator('section.position', { hasText: `#${mintedId}` });
await until('gestakt in der App', async () => (await mintedCard.innerText()).includes('Gestakt · verdient AERO'), 90);
assert.ok(!(await mintedCard.innerText()).includes('Angehalten'), 'der Bot verwaltet sie gestakt weiter');
ok(`Browser: Position #${mintedId} auf aero.xyz gestakt (Freigabe und Staken im Dialog), die App zeigt sie gestakt und verwaltet sie weiter`);

// aero.xyz "deposit and stake" in one step through a helper contract: the position never reaches the wallet,
// only the gauge's Deposit event names it as owner
const zap = await deploy(d.deployer, 'Mocks', [npmAddress], {}, 'MockZap');
const zapAddress = await zap.getAddress();
for (const token of [token0, token1]) {
  const approveZap = token.interface.encodeFunctionData('approve', [zapAddress, MaxUint256]);
  await provider.waitForTransaction(await eth<string>('eth_sendTransaction', [{ from: bot.address, to: await token.getAddress(), data: approveZap }]));
}
const zapSpot = await tick();
const [zap0, zap1] = amounts('0.2', '600');
const zapData = zap.interface.encodeFunctionData('mintAndStake', [
  {
    token0: await token0.getAddress(),
    token1: await token1.getAddress(),
    tickSpacing: 100,
    tickLower: Math.floor((zapSpot - 2000) / 100) * 100,
    tickUpper: Math.floor((zapSpot + 2000) / 100) * 100,
    amount0Desired: zap0,
    amount1Desired: zap1,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
    sqrtPriceX96: 0n,
  },
  gaugeAddress,
]);
const slotsBeforeZap = JSON.parse((await storage()).einstellungen!).slots.length;
const zapReceipt = await provider.waitForTransaction(
  await eth<string>('eth_sendTransaction', [{ from: bot.address, to: zapAddress, data: zapData }]),
);
assert.equal(zapReceipt?.status, 1, 'angelegt und gestakt in einer Transaktion');
let zapId = 0n;
for (const log of zapReceipt!.logs) {
  if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) zapId = BigInt(log.topics[3]!);
}
assert.equal(getAddress(await d.npm.ownerOf(zapId)), gaugeAddress, 'die Position liegt im Gauge');
assert.equal(await gauge.stakedContains(bot.address, zapId), true, 'gestakt für die Wallet');
await until(
  'gestakte neue Position in der App',
  async () => JSON.parse((await storage()).einstellungen!).slots.length === slotsBeforeZap + 1,
  60,
);
const zapToasts: string[] = await page.evaluate(() => (window as any).__toasts ?? []);
assert.ok(zapToasts.some((toast) => toast.includes(`Position #${zapId} (Base) ist jetzt in der App`)), 'Hinweis über dem Browser');
await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
await page.getByText(`Neue Position #${zapId}`).waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
const zapCard = page.locator('section.position', { hasText: `#${zapId}` });
await until('gestakt in der App', async () => (await zapCard.count()) === 1 && (await zapCard.innerText()).includes('Gestakt · verdient AERO'), 90);
const zapSlot = JSON.parse((await storage()).einstellungen!).slots.find((slot: any) => slot.positionId === zapId.toString());
assert.equal(zapSlot.mode, 'automatisch');
ok(`Browser: Position #${zapId} auf aero.xyz in einem Schritt angelegt und gestakt (über einen Hilfsvertrag): die App erkennt sie und verwaltet sie`);

// ================================================================== tabs
console.log('\n=== Reiter ===');
await gotoTab('Übersicht');
const summary = page.locator('.summary-row');
await until('Kurzliste', async () => (await summary.count()) === 3, 10);
const overview = await page.locator('main').innerText();
// what happened last, transactions of the wallet and what the bot did by their time; all of it behind the clock
assert.ok(overview.includes('Zuletzt') && (await page.locator('.recent-card li').count()) === 4, 'die letzten Vorgänge auf der Übersicht');
assert.equal(await page.locator('section.position').count(), 0, 'Positionskarten nur im Reiter „Positionen“');
// the total over time under the total of the wallet card (a line once two readings are there)
await until('Verlauf des Gesamtguthabens', async () => (await page.locator('.wallet-card .worth, .wallet-card .worth-start').count()) === 1, 30);
// each position with its bar, all of them on the first screen of a usual phone
assert.equal(await page.locator('.summary-row .range-track').count(), 3, 'ein Balken je Position');
assert.ok((await page.evaluate(() => document.querySelector('.positions-card')!.getBoundingClientRect().top)) < 640, 'die Positionen beginnen auf dem ersten Bildschirm');
assert.match((await page.locator('.open-total').innerText()).replace(/[\u00a0\u202f]/g, ' '), /Offene Erträge, noch nicht ausgezahlt\s+[\d.]+,\d{2,4} \$/);
{
  // the bot looks every two seconds here (each look is one drawing); digits nobody sees draw nothing
  const { draws } = await drawsWithin(10_000);
  assert.ok(draws <= 10, `im Leerlauf ${draws}-mal in 10 s gezeichnet`);
}
await shot('8-uebersicht');
await summary.nth(1).click();
await page.locator('nav.tabbar [aria-selected="true"][aria-label="Positionen"]').waitFor();
assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), true, 'Zurück-Taste führt zur Übersicht');
await summary.first().waitFor();
assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), false, 'auf der Übersicht schließt Zurück die App');
{
  // all positions together stand on their own tab
  await gotoTab('Positionen');
  assert.match((await page.locator('section.pnl-card .earnings-details').textContent())!.replace(/[\u00a0\u202f]/g, ' '), /Gas−\d+,\d+ \$/, 'das Gas aller Positionen, keine 0,00 $');
  assert.match(await page.locator('.pnl-stats .position-stats').innerText(), /3 von 3|2 von 3/);
}
await gotoTab('Verlauf');
assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), true, 'Zurück-Taste führt vom Verlauf zur Übersicht');
await summary.first().waitFor();
await gotoTab('Verlauf');
const history = page.locator('section', { hasText: 'Rebalances und Compounds' });
const historyText = await history.innerText();
assert.ok(historyText.includes(`#${firstId} → #${newId}`) && historyText.includes('Compound'), historyText);
assert.ok((await page.locator('main').innerText()).includes('Protokoll'), 'Protokoll im Reiter Verlauf');
await shot('9-verlauf');
await gotoTab('Einstellungen');
for (const label of ['Hintergrund und Berechtigungen', 'Bot und Telegram', 'Netzwerke', 'App', 'Wallet']) {
  assert.ok((await page.locator('main').innerText()).includes(label), `Einstellungen: ${label}`);
}
await shot('10-einstellungen');
await page.getByRole('button', { name: 'Test-Benachrichtigung senden' }).click();
assert.ok(
  ((await page.evaluate(() => (window as any).__notifications)) as string[]).some((note) => note.startsWith('✅ Rebalanced · Test: ')),
  'Test-Benachrichtigung',
);
// notifications off: the overview says so and asks
await page.evaluate(() => {
  (window as any).__notificationsOn = false;
  (window as any).aeroApp.onResume();
});
await gotoTab('Übersicht');
await page.getByText('Benachrichtigungen sind aus').waitFor();
await page.getByRole('button', { name: 'Benachrichtigungen erlauben' }).click();
assert.equal(await page.evaluate(() => (window as any).__asked), 'benachrichtigungen');
await page.evaluate(() => {
  (window as any).__notificationsOn = true;
  (window as any).aeroApp.onResume();
});
await until('Hinweis weg', async () => (await page.getByText('Benachrichtigungen sind aus').count()) === 0, 10);
ok('Reiter: Übersicht mit Kurzliste und „Zuletzt“, Positionen, Verlauf mit allen Rebalances und Protokoll, Einstellungen mit Test-Benachrichtigung; Zurück-Taste; Hinweis, wenn Benachrichtigungen aus sind');

// pool finder: read at the start of the app, again on the button
{
  const yieldCalls = async () => Number(await page.evaluate(() => localStorage.getItem('__yieldCalls') ?? '0'));
  assert.ok((await yieldCalls()) >= 1, 'Pool-Liste beim Start gelesen');
  await gotoTab('Übersicht');
  // the overview has no list of the best pools any more (the finder is one tap away)
  assert.equal(await page.locator('section', { hasText: 'Beste Pools' }).count(), 0, 'keine „Beste Pools“ auf der Übersicht');
  await gotoTab('Pools');
  const finder = page.locator('section.pool-finder');
  await until('Pools geladen', async () => (await finder.locator('li.pool').count()) > 0, 30);
  const rows = finder.locator('li.pool');
  const ALL_POOLS = 7;
  // the first reading came before the local chain had its RPC (set up after the start): read again, now with the
  // pools of the chain
  {
    const before = await yieldCalls();
    await refreshFinder(finder);
    await until('neu gelesen, mit der Chain', async () => (await yieldCalls()) === before + 1 && (await rows.count()) === ALL_POOLS, 30);
  }
  const callsAtStart = await yieldCalls();
  // all groups: only pools the bot can deposit into, the recommended first; not Solana, not lending, not Curve. The
  // pools with a gauge of the local chain (standing in for Base) are read from the chain: the two WETH/USDC pools are
  // DefiLlama's entries (with the APR by range on top), AERO/USDC is not on DefiLlama's list and comes on its own
  assert.equal(await rows.count(), ALL_POOLS, await finder.innerText());
  {
    const own = rows.filter({ hasText: 'AERO/USDC' });
    assert.equal(await own.count(), 1, 'AERO/USDC aus der Chain');
    assert.ok((await own.innerText()).includes('Quelle: Chain'), await own.innerText());
    const weth = rows.filter({ hasText: 'WETH/USDC' }).filter({ hasText: 'CL100' });
    const box = weth.locator('.range-aprs');
    await until('APR je Range am WETH/USDC-Pool', async () => (await box.count()) === 1, 30);
    const boxText = await box.innerText();
    assert.ok(boxText.includes('Gestakt (AERO)') && boxText.includes('±1,5 %') && boxText.includes('aero.xyz zeigt'), boxText);
    const cells = (await box.locator('tbody tr').first().locator('td').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));
    assert.equal(cells.length, 4, boxText);
    assert.ok(cells.every((value, index) => value > 0 && (index === 0 || value <= cells[index - 1]!)), `enger = mehr: ${cells.join(', ')}`);
    assert.ok((await weth.innerText()).includes('Quelle: DefiLlama, Chain'), await weth.innerText());
  }
  let finderText = await finder.innerText();
  assert.ok(!finderText.includes('Solana') && !finderText.includes('Raydium') && !finderText.includes('Aave'), 'nur EVM-DEX-Pools');
  assert.ok(!finderText.includes('USDC/USDT'), 'Curve: der Bot kann dort nicht einzahlen');
  assert.ok((await rows.first().innerText()).includes('WETH/USDC'), await rows.first().innerText());
  // laid out like KyberSwap Earn: logos, DEX and chain, APR, the numbers in a grid, a button to open a position
  assert.equal(await rows.first().locator('.pool-stat').count(), 6, 'TVL, Volumen, Ertrag je 1.000 $, Ø 30 T, Gebühren/Tag, Volumen/TVL');
  assert.ok((await rows.first().locator('.pool-venue').innerText()).includes('Base'), 'Chain an der Zeile');
  const botRow = async (pair: string, dex: string) => rows.filter({ hasText: pair }).filter({ hasText: dex }).first().innerText();
  assert.ok((await botRow('WBTC/WETH', 'Uniswap')).includes('Quelle: DefiLlama'), 'Uniswap V3 auf Arbitrum, Quelle genannt');
  // (by the DEX's name: the APR by range of the other WETH/USDC pools has all kinds of percentages)
  const old = rows.filter({ hasText: 'WETH/USDC' }).filter({ hasText: 'Aerodrome' });
  assert.equal(await old.count(), 0, 'altes Aerodrome-Slipstream: nicht gezeigt (der Bot kann dort nicht einzahlen)');
  // groups
  const groups = finder.locator('.segmented.groups button');
  assert.deepEqual(await groups.allInnerTexts(), ['Alle', 'Krypto', 'Stables', 'Aktien', 'Edelmetalle', 'Rohstoffe', 'Krypto-Körbe', 'ETFs']);
  // the app draws the page anew every few seconds: a row swiped sideways and an opened section stay as they were, and
  // while a finger is on the screen no drawing comes (it would end the swipe); before, the row jumped back at once
  {
    const groupRow = finder.locator('.segmented.groups');
    type Marked = Element & { drawnBefore?: boolean };
    const mark = () => groupRow.evaluate((row) => ((row as Marked).drawnBefore = true));
    const drawnAnew = async () => groupRow.evaluate((row) => !(row as Marked).drawnBefore);
    const redraw = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    const swiped = await groupRow.evaluate((row) => {
      row.scrollLeft = 120;
      return row.scrollLeft;
    });
    assert.ok(swiped > 0, `die Gruppen lassen sich seitlich schieben (${swiped} px)`);
    await finder.locator('details.finder-help summary').click();
    const help = (await finder.locator('details.finder-help').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(['Up', 'Fluxion', 'Project X', 'CommunityV3', 'Agni', 'Aerodrome (alt)', 'Velodrome (alt)', 'Alandale', 'auf Solana Orca, Raydium, Meteora, Byreal, PancakeSwap'].every((dex) => help.split(dex).length === 2), 'die Hilfe nennt jeden DEX des Bots');
    await mark();
    await page.waitForTimeout(800);
    await redraw();
    await until('Pool-Finder neu gezeichnet', drawnAnew, 10);
    assert.equal(await groupRow.evaluate((row) => row.scrollLeft), swiped, 'die Gruppen bleiben nach dem Neuzeichnen, wo sie waren');
    assert.equal(await finder.locator('details.finder-help').evaluate((details) => (details as HTMLDetailsElement).open), true, '„Wie die APR zu lesen ist“ bleibt offen');
    const touch = (type: string, fingers: number) =>
      page.evaluate(
        ([name, count]) => {
          const event = new Event(name as string);
          Object.defineProperty(event, 'touches', { value: { length: count } });
          document.dispatchEvent(event);
        },
        [type, fingers] as const,
      );
    await touch('touchstart', 1);
    await mark();
    await redraw();
    await page.waitForTimeout(1500);
    assert.equal(await drawnAnew(), false, 'kein Neuzeichnen, solange ein Finger auf dem Bildschirm liegt');
    await touch('touchend', 0);
    await until('nach dem Loslassen neu gezeichnet', drawnAnew, 10);
    assert.equal(await groupRow.evaluate((row) => row.scrollLeft), swiped, 'die Gruppen stehen auch danach noch dort');
    // a reading of the positions changes nothing on this page: it is not built anew (its many cards with logos made
    // scrolling stutter when they were built again after every reading). First the numbers still on their way (the APR
    // for each range of the cards shown): they may draw it, so the page has to be quiet before it is measured.
    let quiet = false;
    for (let round = 0; round < 12 && !quiet; round++) {
      await mark();
      await page.waitForTimeout(3000);
      quiet = !(await drawnAnew());
    }
    assert.ok(quiet, 'der Pool-Finder kommt zur Ruhe');
    await mark();
    const cyclesBefore: number = await page.evaluate(() => (window as any).__cycles.end);
    await page.evaluate(() => (window as any).aeroApp.onAlarm());
    await until('Positionen gelesen', async () => (await page.evaluate(() => (window as any).__cycles.end)) > cyclesBefore, 30);
    await page.waitForTimeout(2500);
    assert.equal(await drawnAnew(), false, 'eine Abfrage der Positionen baut den Pool-Finder nicht neu auf');
    await finder.locator('details.finder-help summary').click();
  }
  // quick selections like on KyberSwap: a second tap shows all again
  const chip = (name: string) => finder.locator('.tag-chips').getByRole('button', { name, exact: true });
  // (behind the filter button since 2.1.0; over the list stand search, category, order and chain)
  await finder.locator('.finder-filter').click();
  await chip('Hervorgehoben').click();
  await until('Hervorgehoben', async () => (await rows.count()) > 0 && (await rows.count()) < ALL_POOLS, 10);
  for (const text of await rows.allInnerTexts()) assert.ok(text.includes('Hervorgehoben'), text);
  await chip('Hervorgehoben').click();
  await until('alle wieder', async () => (await rows.count()) === ALL_POOLS, 10);
  // favourites: the star keeps a pool, the chip shows only those
  await rows.first().getByRole('button', { name: 'Zu den Favoriten' }).click();
  await chip('Favoriten').click();
  await until('Favoriten', async () => (await rows.count()) === 1, 10);
  assert.ok((await rows.first().innerText()).includes('WETH/USDC'));
  assert.ok((await storage()).poolFavorites?.includes('eth-aero-50'), 'Favorit gespeichert');
  await rows.first().getByRole('button', { name: 'Aus den Favoriten nehmen' }).click();
  await until('kein Favorit', async () => (await rows.count()) === 0, 10);
  await chip('Favoriten').click();
  await until('alle wieder', async () => (await rows.count()) === ALL_POOLS, 10);
  // APR over 30 days: the average instead of the last day
  // what is needed less often sits behind the filter button: the panel stays open over a redraw, what is set shows as a
  // chip that a tap removes
  await finder.locator('.segmented.windows').getByRole('button', { name: '30 T' }).click();
  await until('Chip des gesetzten Filters', async () => (await finder.locator('.finder-active-chip').allInnerTexts()).join() === 'APR über 30 T', 10);
  assert.equal(await finder.locator('.finder-filter').getAttribute('aria-label'), 'Filter (1 gesetzt)');
  assert.equal(await finder.locator('.finder-panel').isVisible(), true, 'das Filter-Feld bleibt offen');
  await until('Ø 30 Tage', async () => (await finder.locator('.list-legend').innerText()).replace(/\s+/g, ' ').includes('APR 30 T'), 10);
  // a distorted mean: struck through, the card shows the APR of the day and says so
  const xrpCard = rows.filter({ hasText: 'XRP/USDT' });
  assert.equal(await xrpCard.locator('.pool-apr').innerText().then((text) => text.replace(/\s+/g, ' ')), 'Pool-Schnitt 12 % APR 24 h Ø 30 T 80 %');
  assert.match(await xrpCard.locator('.pool-note:not(.pool-unchecked)').innerText(), /Ø 30 Tage verzerrt, zählt nicht/);
  // (the invented addresses of the list's tokens: a famous name no list has, said on the card)
  assert.match(await xrpCard.locator('.pool-unchecked').innerText(), /^XRP und USDT stehen in keiner Token-Liste der App: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie\.$/);
  assert.equal(await xrpCard.locator('.pool-stat.mean-off s').innerText(), '80 %');
  assert.equal(await xrpCard.locator('.pool-stat.mean-off strong').getAttribute('aria-label'), '80 %, verzerrt, zählt nicht');
  await scrollTo(xrpCard);
  await shot('13b-pool-mittel-verzerrt');
  await finder.getByRole('button', { name: 'Filter „APR über 30 T“ entfernen' }).click();
  await until('Filter entfernt', async () => (await finder.locator('.finder-active-chip').count()) === 0, 10);
  assert.equal(await finder.locator('.segmented.windows button.active').innerText(), '24 h');
  await finder.locator('.finder-filter').click();
  assert.equal(await finder.locator('.finder-panel').isVisible(), false, 'ein zweiter Tipp schließt das Feld');
  await finder.getByRole('button', { name: 'Stables' }).click();
  await until('Stables', async () => (await finder.innerText()).includes('EURC/USDC') && (await rows.count()) === 1, 10);
  // the currencies of these coins, each with its number of pools: one tap shows one alone, the next all again
  const euro = finder.locator('.currency-chip', { hasText: 'Euro' });
  assert.deepEqual(await finder.locator('.currency-chip').evaluateAll((chips) => chips.map((chip) => chip.getAttribute('aria-label'))), ['Euro (EUR): 1 Pool']);
  await euro.click();
  await until('nur Euro', async () => (await euro.getAttribute('aria-pressed')) === 'true' && (await rows.count()) === 1, 10);
  await shot('13b2-pools-euro');
  await euro.click();
  await until('wieder alle Währungen', async () => (await euro.getAttribute('aria-pressed')) === 'false', 10);
  // one group for all crypto (BTC, ETH, XRP and the rest): every pool but the stable one
  await finder.getByRole('button', { name: 'Krypto', exact: true }).click();
  await until('Krypto', async () => (await rows.count()) === ALL_POOLS - 1 && !(await finder.innerText()).includes('EURC/USDC'), 10);
  await finder.getByLabel('Pools suchen').fill('btc');
  await until('BTC', async () => (await rows.count()) === 2, 10);
  assert.ok((await rows.first().innerText()).includes('cbBTC/USDC'));
  assert.equal(await rows.first().locator('.pool-apr strong').innerText(), `${40 + callsAtStart} %`);
  // search across groups
  await finder.getByLabel('Pools suchen').fill('');
  await finder.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Alle', exact: true }).click();
  await finder.getByLabel('Pools suchen').fill('eurc');
  await until('Suche', async () => (await rows.count()) === 1 && (await rows.first().innerText()).includes('EURC/USDC'), 10);
  await finder.getByLabel('Pools suchen').fill('');
  await until('Suche leer', async () => (await rows.count()) === ALL_POOLS, 10);
  // the order over the list, and in the filter the same with its direction
  await finder.getByLabel('Reihenfolge', { exact: true }).selectOption('tvl');
  await until('nach TVL über die Auswahl', async () => (await rows.first().innerText()).includes('WBTC/WETH'), 10);
  await finder.getByLabel('Reihenfolge', { exact: true }).selectOption('');
  await until('wieder empfohlen', async () => (await rows.first().innerText()).includes('WETH/USDC'), 10);
  await finder.locator('.finder-filter').click();
  // sorting by TVL, a second tap turns the order round
  const sorts = finder.locator('.segmented.sorts');
  await sorts.getByRole('button', { name: /Sortieren nach TVL/ }).click();
  await until('nach TVL', async () => (await rows.first().innerText()).includes('WBTC/WETH'), 10);
  await sorts.getByRole('button', { name: /Sortieren nach TVL/ }).click();
  await until('TVL aufsteigend', async () => (await rows.first().innerText()).includes('XRP/USDT'), 10);
  // APR: high to low, then with the button low to high
  await sorts.getByRole('button', { name: /Sortieren nach APR/ }).click();
  await until('APR hoch → niedrig', async () => (await rows.first().innerText()).includes('84 %'), 10);
  await finder.getByRole('button', { name: /Reihenfolge hoch → niedrig/ }).click();
  await until('APR niedrig → hoch', async () => (await rows.first().innerText()).includes('EURC/USDC'), 10);
  const aprs = (await rows.locator('.pool-apr strong').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));
  assert.deepEqual(aprs, [...aprs].sort((a, b) => a - b), `aufsteigend: ${aprs.join(', ')}`);
  await finder.getByRole('button', { name: /Reihenfolge niedrig → hoch/ }).click();
  await until('APR wieder absteigend', async () => (await rows.first().innerText()).includes('84 %'), 10);
  // gambles (APR from 300 %): none in this list; the chip sorts by APR
  await chip('Gambles').click();
  await until('keine Gambles', async () => (await rows.count()) === 0, 10);
  await chip('Gambles').click();
  await sorts.getByRole('button', { name: /Sortieren nach Empfohlen/ }).click();
  await until('alle wieder, empfohlen', async () => (await rows.count()) === ALL_POOLS && (await rows.first().innerText()).includes('WETH/USDC'), 10);
  await finder.locator('.finder-filter').click();
  // the star beside the heading: the favourites, and back to all
  await page.getByRole('button', { name: 'Nur Favoriten zeigen (0)' }).click();
  await until('noch keine Favoriten', async () => /Noch keine Favoriten/.test(await finder.innerText()), 10);
  await page.getByRole('button', { name: 'Alle Pools zeigen' }).click();
  await until('alle nach dem Stern', async () => (await rows.count()) === ALL_POOLS, 10);
  assert.match(await finder.locator('.finder-sources').innerText(), /Quellen: DefiLlama 6/);
  assert.match(await finder.locator('.finder-sources').innerText(), /Chain 3/);
  await shot('13-pool-finder');
  await finder.getByLabel('Pools suchen').fill('cbbtc');
  await until('nur cbBTC/USDC', async () => (await rows.count()) === 1 && (await rows.first().innerText()).includes('cbBTC/USDC'), 10);
  // a tap right after the last key, before the typing is applied: leaving the field must not replace the button under it.
  // A real touch, not the mouse of Playwright: the browser makes press, change of the field, release and click of it in
  // one go, as on the phone (with the mouse any drawing of the background between press and release lost the tap)
  const touch = await context.newCDPSession(page);
  const tapAfterTyping = async (field: import('playwright').Locator, text: string, button: import('playwright').Locator) => {
    // typed and tapped within one step of the page, as fast as the 250 ms of the search allow
    const box = (await button.boundingBox())!;
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await field.fill(text);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  };
  const reload = finder.getByRole('button', { name: 'Aktualisieren' });
  await until('Pool-Finder fertig geladen', async () => reload.isEnabled(), 180);
  await scrollTo(reload);
  await page.evaluate(() => localStorage.setItem('__yieldHold', '1'));
  await tapAfterTyping(finder.getByLabel('Pools suchen'), 'cbbtc/usdc', reload);
  // the tap counts
  await until('neu gelesen', async () => (await yieldCalls()) === callsAtStart + 1, 10);
  // into the search while the lists are read: the page is not drawn anew then, yet the button is free again and the
  // sources are there as soon as they are read
  await until('Aktualisieren gesperrt, solange gelesen wird', async () => !(await reload.isEnabled()), 10);
  await until('DefiLlama lädt', async () => /DefiLlama lädt …/.test(await finder.locator('.finder-sources').innerText()), 10);
  await finder.getByLabel('Pools suchen').focus();
  await page.evaluate(() => localStorage.removeItem('__yieldHold'));
  await until('fertig gelesen bei aktivem Suchfeld', async () => (await reload.isEnabled()) && /^Quellen: DefiLlama 6 /.test(await finder.locator('.finder-sources').innerText()), 20);
  assert.ok(!(await finder.locator('.finder-sources').innerText()).includes('lädt'));
  assert.ok(await finder.getByLabel('Pools suchen').evaluate((node) => node === document.activeElement), 'das Suchfeld ist noch aktiv');
  await finder.getByLabel('Pools suchen').blur();
  await until('neue Werte', async () => (await rows.first().locator('.pool-apr strong').innerText()) === `${41 + callsAtStart} %`, 10);
  finderText = await finder.innerText();
  assert.ok(finderText.includes('Stand '), finderText);
  // DefiLlama's page in the app's browser (with the wallet)
  await rows.first().getByRole('button', { name: 'DefiLlama' }).click();
  await until('DefiLlama im Browser der App', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://defillama.com/yields/pool/btc-aero', 10);
  await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
  // history of the pool: APY and TVL from DefiLlama's chart
  await rows.first().getByRole('button', { name: 'Verlauf' }).click();
  const historyDialog = page.locator('.dialog', { hasText: 'Verlauf' });
  await until('Verlauf geladen', async () => (await historyDialog.locator('.history-svg').count()) === 2, 10);
  let historyText = await historyDialog.innerText();
  assert.ok(/Jetzt\s/.test(historyText) && historyText.includes('APY') && historyText.includes('TVL'), historyText);
  assert.ok(historyText.includes('90 Tage'), 'Standard: 90 Tage');
  await historyDialog.getByRole('button', { name: 'Alles' }).click();
  historyText = await historyDialog.innerText();
  assert.ok(historyText.includes('120 Tage'), historyText);
  const svgBox = (await historyDialog.locator('.history-svg').first().boundingBox())!;
  await page.mouse.click(svgBox.x + svgBox.width * 0.6, svgBox.y + svgBox.height / 2);
  assert.ok(/2026: APY \d/.test(await historyDialog.locator('.history-readout').first().innerText()), 'Tag unter dem Finger');
  await shot('13b-verlauf');
  assert.ok(apiCalls.some((call) => call.url === 'https://yields.llama.fi/chart/btc-aero'), 'DefiLlama-Verlauf gefragt');
  await historyDialog.getByRole('button', { name: 'Auf DefiLlama' }).click();
  await until('Seite bei DefiLlama', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://defillama.com/yields/pool/btc-aero', 10);
  await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
  await page.getByRole('button', { name: 'LlamaSwap öffnen' }).click();
  await until('LlamaSwap', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://swap.defillama.com/', 10);
  await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
  // "Zum Pool": the pool's own page (DefiLlama's link), not the start page of aero.xyz
  await rows.first().getByRole('button', { name: 'Pool bei Aero öffnen' }).click();
  await until('Seite des Pools', async () => (await page.evaluate(() => (window as any).__browser)) === BTC_POOL_PAGE, 10);
  await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
  // the pool's address comes from the chain source: the Aero pool page at once, without asking DefiLlama for a link
  await finder.getByLabel('Pools suchen').fill('weth');
  await until('WETH-Pools', async () => (await rows.filter({ hasText: 'CL50' }).count()) >= 1, 10);
  await rows.filter({ hasText: 'CL50' }).first().getByRole('button', { name: 'Pool bei Aero öffnen' }).click();
  const pool50Page = `https://app.aero.xyz/pools/8453-${await pool50.pool.getAddress()}`;
  await until('Aero-Seite aus der Adresse', async () => (await page.evaluate(() => (window as any).__browser)) === pool50Page, 10);
  await page.evaluate(() => (window as any).aeroApp.onBrowserClosed());
  assert.ok(!apiCalls.some((call) => call.url === 'https://yields.llama.fi/poolsEnriched?pool=eth-aero-50'), 'Adresse aus der Chain, DefiLlama nicht gefragt');
  // a pool without a gauge (Uniswap V3): the APR by range from its fees of the day and the liquidity at the price,
  // read for the cards on screen like Aero's table (1.35.0)
  {
    await page.evaluate(() => localStorage.setItem('__uniPool', '1'));
    const before = await yieldCalls();
    await refreshFinder(finder);
    await until('mit dem Uniswap-Pool neu gelesen', async () => (await yieldCalls()) === before + 1, 10);
    const uni = rows.filter({ hasText: 'WETH/USDC' }).filter({ hasText: 'Uniswap' });
    await until('Uniswap-Pool im Finder', async () => (await uni.count()) === 1, 20);
    const box = uni.locator('.range-aprs:not(.pending)');
    await until('APR je Range am Uniswap-Pool', async () => (await box.count()) === 1, 30);
    const boxText = ((await box.textContent()) ?? '').replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(boxText.includes('Gebühren') && boxText.includes('±10 %') && boxText.includes('Liquidität, die gerade am Preis liegt'), boxText);
    assert.ok(!boxText.includes('Gestakt') && !boxText.includes('aero.xyz zeigt'), boxText);
    const cells = (await box.locator('tbody tr').first().locator('td').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));
    assert.equal(cells.length, 4, boxText);
    assert.ok(cells.every((value, index) => value > 0 && (index === 0 || value <= cells[index - 1]!)), `enger = mehr: ${cells.join(', ')}`);
    assert.equal(await uni.locator('.pool-stat').count(), 6, 'die sechs Zahlen wie bei Aero');
    // the same numbers on the closed card, without a tap: a box for each width, what they are made of and the pool's size
    await showClosed(true);
    const toggle = uni.locator('.head-toggle');
    if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
    assert.equal(await box.isVisible(), false, 'Karte zugeklappt');
    const strip = uni.locator('.range-strip');
    assert.equal(await strip.isVisible(), true, 'APR je Range auch zugeklappt');
    assert.deepEqual(await strip.locator('dt').allInnerTexts().then((texts) => texts.map((text) => text.replace(/\s/g, ' '))), ['±0,5 %', '±1,5 %', '±3,5 %', '±10 %']);
    const closedCells = (await strip.locator('dd').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));
    assert.deepEqual(closedCells, cells, 'dieselben Zahlen wie in der Tabelle');
    assert.match((await strip.locator('.range-made').innerText()).replace(/\s+/g, ' '), /^nur Gebühren TVL [\d.,]+ (Tsd\. |Mio\. )?\$$/);
    await scrollTo(uni);
    await shot('13j1-pool-zugeklappt');
    await toggle.click();
    await showClosed(false);
    // the DEX by itself, beside the chain: each choice lists only what the other one leaves
    const dexPick = finder.getByLabel('DEX', { exact: true });
    const chainPick = finder.getByLabel('Chain', { exact: true });
    const optionsOf = async (pick: import('playwright').Locator) => (await pick.locator('option').allInnerTexts()).map((text) => text.replace(/\s/g, ' '));
    await finder.getByLabel('Pools suchen').fill('');
    await until('alle Pools mit Uniswap', async () => (await rows.count()) === ALL_POOLS + 1, 10);
    const allDexes = await optionsOf(dexPick);
    assert.equal(allDexes[0], 'Alle DEXe');
    assert.ok(allDexes.includes('Aero') && allDexes.includes('Uniswap V3') && new Set(allDexes).size === allDexes.length, allDexes.join(', '));
    const allChains = await optionsOf(chainPick);
    assert.equal(new Set(allChains).size, allChains.length, `jede Chain einmal: ${allChains.join(', ')}`);
    await dexPick.selectOption('Uniswap V3');
    await until('nur Uniswap V3', async () => (await rows.count()) >= 1 && (await rows.locator('.pool-venue').allInnerTexts()).every((text) => text.startsWith('Uniswap V3')), 10);
    assert.ok((await optionsOf(chainPick)).length <= allChains.length);
    const uniChain = (await rows.first().locator('.pool-venue').innerText()).split('·')[1]!.trim();
    assert.ok((await optionsOf(chainPick)).includes(uniChain), 'die Chain des Pools steht zur Wahl');
    await shot('13j2-pool-dex-auswahl');
    // with the chain on top of it, and the DEX alone again
    await chainPick.selectOption({ label: uniChain });
    await until('Uniswap V3 auf der Chain', async () => (await rows.count()) >= 1, 10);
    assert.ok((await optionsOf(dexPick)).includes('Uniswap V3'));
    await chainPick.selectOption('');
    await dexPick.selectOption('');
    await until('wieder alle DEXe', async () => (await rows.count()) === ALL_POOLS + 1, 10);
    await finder.getByLabel('Pools suchen').fill('weth');
    await until('wieder WETH', async () => (await uni.count()) === 1 && (await rows.count()) < ALL_POOLS + 1, 10);
    await scrollTo(uni);
    await shot('13j-pool-uniswap-range');
    // "Im Bot anlegen" names the APR it expects for the range
    await uni.getByRole('button', { name: 'Im Bot anlegen' }).click();
    const create = page.locator('.dialog', { hasText: 'Position anlegen' });
    await create.getByText('Preis jetzt').waitFor({ timeout: 60_000 });
    await until('erwartete APR', async () => /Erwartete APR bei ±\d/.test(await create.locator('.create-apr').innerText()), 10);
    // and every width to choose from has its own below it: the numbers of the card
    const choice = (await create.locator('.range-chips button').allInnerTexts()).map((text) => text.replace(/\s+/g, ''));
    const listed = (await strip.locator('.range-cell').allInnerTexts()).map((text) => text.replace(/\s+/g, ''));
    assert.deepEqual(choice, listed);
    const chosenApr = /±[\d,]+ % ([\d.,]+ %)/.exec((await create.locator('.range-chips .selected').innerText()).replace(/\s+/g, ' '))?.[1];
    assert.ok(chosenApr && (await create.locator('.create-apr').innerText()).replace(/\s+/g, ' ').includes(`: ${chosenApr} für`), `${chosenApr} im Satz darunter`);
    await shot('13j3-anlegen-apr-je-range');
    await create.getByRole('button', { name: 'Abbrechen' }).click();
    await page.evaluate(() => localStorage.removeItem('__uniPool'));
    await refreshFinder(finder);
    await until('ohne den Uniswap-Pool', async () => (await yieldCalls()) === before + 2 && (await uni.count()) === 0, 20);
  }
  ok(`Pool-Finder: beim Start geladen, „APR je Range“ auch für einen Pool ohne Gauge (Uniswap V3: Gebühren auf die Liquidität am Preis) und als erwartete APR beim Anlegen, „Aktualisieren“ liest neu, Gruppen Alle/Krypto/Stables/Aktien/…, Auswahl „Hervorgehoben“, Favoriten, APR über 24 h/30 T, Suche, nur EVM-DEX-Pools, nur Pools, in die der Bot einzahlen kann (altes Aerodrome und Curve nicht), Sortierung nach TVL und APR auf/ab (auch über den Knopf „Hoch zuerst“/„Niedrig zuerst“), Gambles, Quellen; die seitlich geschobene Leiste und ein aufgeklappter Abschnitt bleiben beim Neuzeichnen, unter dem Finger wird nicht neu gezeichnet, eine Abfrage der Positionen baut die Seite nicht neu auf`);
}

// sign-in message (SIWE)
const message = `aero.xyz wants you to sign in with your Ethereum account:\n${bot.address}\n\nNonce: 12345678`;
const signature = await eth<string>('personal_sign', [`0x${Buffer.from(message).toString('hex')}`, bot.address]);
assert.equal(verifyMessage(message, signature), bot.address, 'Signatur der App-Wallet');
confirms = await page.evaluate(() => (window as any).__confirms);
assert.equal(confirms[confirms.length - 1].title, 'Nachricht signieren?');
assert.ok(confirms[confirms.length - 1].lines[0].startsWith('aero.xyz wants you to sign in'));
await aero.close();
ok('Anmelde-Nachricht: lesbar im Dialog, mit dem Schlüssel der App signiert');

// ================================================================== update of the app
// ================================================================== wallet
console.log('\n=== Wallet: Guthaben, Empfangen, Senden, Sicherheit ===');
{
  await gotoTab('Übersicht');
  const card = page.locator('section.wallet-card');
  await card.waitFor();
  /** The tokens of all chains, in one list. */
  const tokens$ = page.locator('.tokens-card .wallet-token');
  // the local chain stands in for Base: its ETH and the tokens of the positions, valued with the pool price
  await until('Guthaben', async () => {
    const tokens = await tokens$.allInnerTexts();
    return tokens.some((t) => t.startsWith('USDC')) && tokens.some((t) => t.startsWith('WETH')) && tokens.some((t) => t.startsWith('ETH'));
  }, 120);
  const usdcRow = await page.locator('.tokens-card .wallet-token', { hasText: /^USDC/ }).first().innerText();
  assert.match(usdcRow, /\$/, `USDC mit Dollarwert: ${usdcRow}`);
  assert.match(await card.locator('.wallet-total').innerText(), /\d\s*\$/);
  await shot('14-wallet');

  // receive: QR code and the address in groups of four
  await card.getByRole('button', { name: /Empfangen/ }).click();
  // (a Solana wallet is there too: first where to)
  await page.locator('.dialog').getByRole('button', { name: 'Empfangen auf den EVM-Chains' }).click();
  const receive = page.locator('.dialog');
  assert.equal(await receive.locator('.qr svg path').count(), 1, 'QR-Code');
  assert.ok((await receive.innerText()).includes(bot.address.slice(2, 6)), 'Adresse in Vierergruppen');
  await shot('15-empfangen');
  await receive.getByRole('button', { name: 'Adresse kopieren' }).click();
  assert.equal(await page.evaluate(() => (window as any).__copied), bot.address);
  // a device that cannot draw the code (the virtual phone could not): the window opens all the same, with the address
  await page.evaluate(() => {
    const real = document.createElementNS;
    document.createElementNS = ((ns: string, name: string) => {
      const element = real.call(document, ns, name);
      const set = element.setAttribute.bind(element);
      element.setAttribute = (key: string, value: string) => {
        if (value.startsWith('QR-Code: ')) throw new Error('glog(-2)');
        set(key, value);
      };
      return element;
    }) as typeof document.createElementNS;
    (window as any).__drawAgain = () => (document.createElementNS = real);
  });
  await card.getByRole('button', { name: /Empfangen/ }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Empfangen auf den EVM-Chains' }).click();
  await receive.locator('.qr-missing').waitFor();
  assert.ok((await receive.innerText()).includes(bot.address.slice(2, 6)), 'Adresse ohne QR-Code');
  await page.evaluate(() => (window as any).__drawAgain());
  await receive.getByRole('button', { name: 'Adresse kopieren' }).click();

  // send: checks first, then the summary, then fingerprint or PIN
  const receiver = Wallet.createRandom().address;
  const usdcToken = d.usdc;
  const openSend = async (token: string, to: string, value: string) => {
    await card.getByRole('button', { name: /Senden/ }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Senden auf den EVM-Chains' }).click();
    const dialog = page.locator('.dialog', { hasText: 'Token und Chain' });
    const options = await dialog.locator('option').allInnerTexts();
    const index = options.findIndex((option) => option.startsWith(`${token} · `));
    assert.ok(index >= 0, `${token} in der Liste: ${options.join(' | ')}`);
    await dialog.locator('select').selectOption({ index });
    await dialog.getByLabel('Empfänger').fill(to);
    await dialog.getByLabel('Betrag').fill(value);
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    return dialog;
  };
  let dialog = await openSend('USDC', await usdcToken.getAddress(), '1');
  await dialog.getByText('Adresse des Tokens selbst').waitFor();
  await dialog.getByLabel('Empfänger').fill(receiver.toLowerCase());
  await dialog.getByLabel('Betrag').fill('100000000');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText('So viel USDC hat die Wallet nicht').waitFor();
  // "1.000" is a thousand here and one in English: asked back, and nothing is worked out with it; "0.5" is a half
  await dialog.getByLabel('Betrag').fill('1.000');
  await dialog.getByText('„1.000“ kann zweierlei heißen. Meinst du 1000 oder 1,000?').waitFor();
  assert.equal(await dialog.locator('.send-usd').innerText(), '');
  await dialog.getByLabel('Betrag').fill('0.5');
  assert.match(await dialog.locator('.send-usd').innerText(), /^≈ 0,[45]\d\s\$$/, 'ein halber Dollar, nicht fünf');
  await dialog.getByLabel('Betrag').fill('12,5');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const confirmBox = page.locator('.dialog', { hasText: 'Überweisung bestätigen' });
  await confirmBox.waitFor();
  const summary = await confirmBox.innerText();
  assert.ok(summary.includes('12,5 USDC senden') && summary.includes(receiver) && summary.includes('Gas: höchstens'), summary);
  await shot('16-senden');
  // fingerprint refused: nothing is sent
  await page.evaluate(() => {
    (window as any).__authAnswer = false;
  });
  await confirmBox.getByRole('button', { name: 'Jetzt senden' }).click();
  await page.getByText('Nicht bestätigt: nichts gesendet.').waitFor();
  assert.equal(await usdcToken.balanceOf(receiver), 0n);
  await page.evaluate(() => {
    (window as any).__authAnswer = true;
  });
  dialog = await openSend('USDC', receiver, '12,5');
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  await until('USDC angekommen', async () => (await usdcToken.balanceOf(receiver)) === usdc('12.5'), 30);
  // the gas coin: everything up to the gas
  await openSend('ETH', receiver, '0.25');
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  await until('ETH angekommen', async () => (await provider.getBalance(receiver)) === weth('0.25'), 30);
  const auths = (await page.evaluate(() => (window as any).__auths)) as string[];
  assert.deepEqual(auths.filter((title) => title === 'Überweisung bestätigen').length, 3, 'jede Überweisung mit Fingerabdruck/PIN');
  await gotoTab('Verlauf');
  await until('im Protokoll', async () => (await text()).includes('Gesendet: 12,5 USDC'), 10);
  ok('Wallet: Guthaben mit Dollarwert, Empfangen mit QR-Code, Senden von USDC und ETH mit Prüfung (Token-Adresse, zu viel), Zusammenfassung und Fingerabdruck/PIN; abgelehnt: nichts gesendet');

  // security: switching protection off needs fingerprint or PIN, switching it on does not
  await gotoTab('Einstellungen');
  const security = page.locator('section.security');
  await security.waitFor();
  const before = ((await page.evaluate(() => (window as any).__auths)) as string[]).length;
  await security.locator('label.switch', { hasText: 'App-Sperre' }).click();
  await until('Sperre aus', async () => (await page.evaluate(() => (window as any).__lock.enabled)) === false, 10);
  assert.equal(((await page.evaluate(() => (window as any).__auths)) as string[]).at(-1), 'Sicherheit ändern');
  await security.locator('label.switch', { hasText: 'App-Sperre' }).click();
  await until('Sperre an', async () => (await page.evaluate(() => (window as any).__lock.enabled)) === true, 10);
  await security.getByLabel('Sperren nach').selectOption('300');
  await until('5 Minuten', async () => (await page.evaluate(() => (window as any).__lock.timeoutSeconds)) === 300, 10);
  assert.equal(((await page.evaluate(() => (window as any).__auths)) as string[]).length, before + 2, 'nur Abschwächen fragt');
  // refused: stays on
  await page.evaluate(() => {
    (window as any).__authAnswer = false;
  });
  await security.locator('label.switch', { hasText: 'Überweisungen' }).click();
  await sleep(500);
  assert.equal(await page.evaluate(() => (window as any).__lock.confirmTransactions), true, 'ohne Bestätigung bleibt es an');
  await page.evaluate(() => {
    (window as any).__authAnswer = true;
  });
  await shot('17-sicherheit');
  ok('Sicherheit: App-Sperre und Bestätigen nur mit Fingerabdruck/PIN abschaltbar, „Sperren nach“ einstellbar');
}

console.log('\n=== Konten: weiteres Konto, Senden an Kontakt, Name und Doppelgänger, Tauschen, Schlüssel ===');
{
  await gotoTab('Übersicht');
  const dialog = page.locator('.dialog');
  const usdcToken = d.usdc;
  const usdcAddress = await d.usdc.getAddress();
  const second = new Wallet(KEYS[5]!, provider);
  const friendless = '0x00000000000000000000000000000000000000A1';
  // an account by its key: no phrase is known to the app for this wallet
  await page.locator('.home-account').click();
  await dialog.getByText('Bot-Konto', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Konto hinzufügen' }).click();
  await dialog.getByText('Zu dieser Wallet kennt die App keine Seed-Phrase').waitFor();
  await dialog.getByLabel('Privater Schlüssel des Kontos').fill(KEYS[2]!);
  await dialog.getByRole('button', { name: 'Mit Schlüssel hinzufügen' }).click();
  await dialog.getByText('Dieses Konto ist schon in der App.').waitFor();
  await dialog.getByLabel('Privater Schlüssel des Kontos').fill(second.privateKey);
  await dialog.getByRole('button', { name: 'Mit Schlüssel hinzufügen' }).click();
  const sideCard = page.locator('.side-account');
  await sideCard.waitFor();
  assert.ok((await page.locator('.home-account').innerText()).includes('Konto 2'));
  await until('Guthaben des zweiten Kontos', async () => /ETH/.test(await sideCard.innerText()) && !/liest …/.test(await sideCard.innerText()), 60);
  assert.equal(await page.locator('section.wallet-card').count(), 1, 'nur die Karte des gewählten Kontos');
  assert.ok(unpackKeys((await storage()).__tresor!).accounts?.[0]?.evm === second.privateKey, 'Schlüssel nur im Tresor');
  // the price of ETH is known from the first look on; HYPE has none here, and the total says so
  assert.match(await sideCard.locator('.wallet-token', { hasText: /^ETH/ }).innerText(), /[1-9][\d.]*,\d\d\s\$/, 'ETH mit Dollarwert');
  assert.ok(!/^0,00/.test(await sideCard.locator('.wallet-total').innerText()), 'keine 0,00 $ über einem vollen Konto');
  assert.match(await sideCard.locator('.wallet-without').innerText(), /kein Kurs da ist: HYPE \(HyperEVM\)/);
  await shot('60-konto-2');
  // the bot's account sends to it: offered as an own account, no warning
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Bot-Konto wählen' }).click();
  await until('wieder das Bot-Konto', async () => (await page.locator('.side-account').count()) === 0, 10);
  await page.locator('.wallet-card').getByRole('button', { name: 'Senden', exact: true }).click();
  await dialog.getByRole('button', { name: 'Senden auf den EVM-Chains' }).click();
  await dialog.getByLabel('Empfänger').waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('7');
  await dialog.getByLabel('Token', { exact: true }).selectOption({ index: await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  assert.equal(await dialog.getByLabel('Betrag', { exact: true }).inputValue(), '', 'der Betrag bleibt nicht beim nächsten Token stehen');
  await dialog.locator('.send-choice', { hasText: 'Konto 2' }).click();
  assert.equal(await dialog.getByLabel('Empfänger').inputValue(), second.address);
  assert.match(await dialog.locator('.send-known').innerText(), /Konto 2/);
  await dialog.getByLabel('Betrag', { exact: true }).fill('250');
  await until('Dollarwert des Betrags', async () => /≈ 250/.test(await dialog.locator('.send-usd').innerText()), 5);
  await shot('61-senden-eigenes-konto');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  await until('auf Konto 2 angekommen', async () => (await usdcToken.balanceOf(second.address)) >= usdc('250'), 30);

  // the further account acts itself: swaps with its own key, its history is its own
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Konto 2 wählen' }).click();
  await until('USDC auf Konto 2', async () => /USDC/.test(await sideCard.innerText()), 60);
  await gotoTab('Swap');
  const swapCard = page.locator('.swap-card');
  await swapCard.getByText('Von Konto 2').waitFor();
  const wethBefore = (await d.weth.balanceOf(second.address)) as bigint;
  const nativeBefore = await provider.getBalance(second.address);
  await swapCard.getByLabel('Von', { exact: true }).selectOption({ index: await swapCard.getByLabel('Von', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await swapCard.getByLabel('Betrag', { exact: true }).fill('100');
  await until('Angebot für Konto 2', async () => (await swapCard.locator('.swap-out.quoted').count()) === 1, 60);
  await swapCard.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await page.locator('.dialog', { hasText: 'Tausch bestätigen' }).getByRole('button', { name: 'Jetzt tauschen' }).click();
  await until(
    'getauscht',
    async () => ((await d.weth.balanceOf(second.address)) as bigint) > wethBefore || (await provider.getBalance(second.address)) > nativeBefore,
    60,
  );
  await until('100 USDC weniger auf Konto 2', async () => (await usdcToken.balanceOf(second.address)) === usdc('150'), 10);
  assert.ok(!((await storage()).walletHistory ?? '').includes('100 USDC →'), 'nicht im Verlauf des Bot-Kontos');
  const ownHistory = async () => JSON.parse((await storage())[`konto/${second.address}/walletHistory`] ?? '[]') as { title: string; hash: string; status: string; also?: string[] }[];
  // (the chain shows it a moment before the app has read the receipt)
  await until('im eigenen Verlauf', async () => (await ownHistory()).some(({ title, status }) => title.startsWith('100 USDC →') && !title.includes('≈') && status === 'ok'), 10);
  assert.equal((await ownHistory()).filter(({ title }) => title.startsWith('100 USDC →')).length, 1, 'ein Eintrag, nicht zwei');
  // the connection breaks at the moment a swap goes out: no failure, not a second swap
  const swapsBefore = await provider.getTransactionCount(second.address);
  lostAnswers = 1;
  await until('wieder bereit zum Tauschen', async () => (await swapCard.getByLabel('Betrag', { exact: true }).inputValue()) !== '100', 30);
  await swapCard.getByLabel('Von', { exact: true }).selectOption({ index: await swapCard.getByLabel('Von', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await swapCard.getByLabel('Betrag', { exact: true }).fill('30');
  await until('Angebot für den zweiten Tausch', async () => (await swapCard.locator('.swap-out.quoted').count()) === 1, 60);
  await swapCard.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await page.locator('.dialog', { hasText: 'Tausch bestätigen' }).getByRole('button', { name: 'Jetzt tauschen' }).click();
  await until('30 USDC getauscht', async () => (await ownHistory()).some(({ title, status }) => title.startsWith('30 USDC →') && !title.includes('≈') && status === 'ok'), 60);
  assert.equal(await usdcToken.balanceOf(second.address), usdc('120'), 'nur einmal getauscht');
  assert.equal(lostAnswers, 0, 'eine Antwort ging verloren');
  assert.ok((await provider.getTransactionCount(second.address)) - swapsBefore <= 3, 'Freigabe, Tausch, höchstens das Umwandeln');
  // the same with a transfer, and the chain silent for a while after it: said, kept in the history, never sent twice
  await gotoTab('Übersicht');
  await sideCard.getByRole('button', { name: 'Senden', exact: true }).click();
  await dialog.getByLabel('Empfänger').fill(friendless);
  await dialog.getByLabel('Token', { exact: true }).selectOption({ index: await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await dialog.getByLabel('Betrag', { exact: true }).fill('20');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const sure = page.locator('.dialog', { hasText: 'Überweisung bestätigen' });
  await sure.waitFor();
  const [numberBefore, heldBefore] = [await provider.getTransactionCount(second.address), (await usdcToken.balanceOf(friendless)) as bigint];
  [lostAnswers, lostFor] = [1, 9000];
  await sure.getByRole('button', { name: 'Jetzt senden' }).click();
  await until('Hinweis: nicht noch einmal senden', async () => /Bitte nicht noch einmal senden/.test((await page.locator('.toasts').allInnerTexts()).join(' ')), 20);
  const transfer = async () => (await ownHistory()).filter(({ title }) => title.startsWith('20 USDC gesendet'));
  assert.deepEqual((await transfer()).map(({ status }) => status), ['pending'], 'im Verlauf, bevor jemand geantwortet hat');
  await shot('61b-verbindung-beim-senden-weg');
  await until('Überweisung bestätigt', async () => (await transfer())[0]?.status === 'ok', 60);
  assert.equal((await transfer()).length, 1);
  assert.equal(((await usdcToken.balanceOf(friendless)) as bigint) - heldBefore, usdc('20'), 'einmal angekommen');
  assert.equal(await provider.getTransactionCount(second.address), numberBefore + 1, 'eine einzige Transaktion');
  lostFor = 0;
  ok('Verbindung bricht beim Tauschen und Senden ab: kein Fehlschlag, nichts doppelt, der Verlauf zeigt den Ausgang');
  await gotoTab('Swap');
  // the other parts of the tab work with the bot's account and say so
  // (Relay is away the first time somebody opens the bridge: its section further down comes back by itself)
  relayDown.add('/chains').add('/currencies/v2');
  await page.locator('.swap-modes, .segmented').getByRole('button', { name: 'Bridge' }).first().click();
  await page.locator('.bot-account-note').waitFor();
  await page.getByRole('button', { name: 'Noch einmal versuchen' }).waitFor();
  await gotoTab('Übersicht');
  await shot('62-konto-2-nach-tausch');

  // like an app: a sheet pulled down goes away, a short pull lets it spring back; the page pulled down reads again
  const swipe = (selector: string, by: number, redrawn = false) =>
    page.evaluate(
      async ([target, distance, anew]: readonly [string, number, boolean]) => {
        const element = document.querySelector(target)!;
        const fire = (type: string, y: number) => {
          const touch = new Touch({ identifier: 1, target: element, clientX: 200, clientY: y });
          element.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }));
        };
        fire('touchstart', 200);
        for (let step = 1; step <= 10; step++) {
          await new Promise((done) => setTimeout(done, 40));
          // (a drawing in the middle of it takes the element under the finger out of the page)
          if (anew && step === 5) element.replaceWith(element.cloneNode(true));
          fire('touchmove', 200 + (distance * step) / 10);
        }
        fire('touchend', 200 + distance);
      },
      [selector, by, redrawn] as const,
    );
  await sideCard.getByRole('button', { name: 'Empfangen' }).click();
  await dialog.waitFor();
  await swipe('.dialog h2', 60);
  await sleep(400);
  assert.equal(await dialog.count(), 1, 'kurz gezogen: das Blatt bleibt');
  // (also when what lies under the finger is drawn anew on the way)
  await swipe('.dialog h2', 260, true);
  await until('Blatt weggezogen', async () => (await dialog.count()) === 0, 5);
  await until('Guthaben gelesen', async () => !/liest …/.test(await sideCard.innerText()), 60);
  await swipe('.side-account .wallet-total', 200);
  assert.equal(await page.locator('.pull-mark.spinning').count(), 1, 'nach unten gezogen: es wird neu gelesen');
  const markGone = () => page.evaluate(() => Number(document.querySelector<HTMLElement>('.pull-mark')!.style.opacity) === 0 && !document.querySelector('.pull-mark.spinning'));
  await until('Zeichen wieder weg', markGone, 10);
  await swipe('.side-account .wallet-total', 200, true);
  assert.equal(await page.locator('.pull-mark.spinning').count(), 1, 'auch wenn die Seite dabei neu gezeichnet wird');
  await until('Zeichen bleibt nicht hängen', markGone, 10);
  assert.ok(((await page.evaluate(() => (window as any).__haptics)) as string[]).includes('tick'), 'Reiter und Ziehen spürbar');

  // the page of a token: its price line, hiding it and showing it again, selling it
  await sideCard.getByRole('button', { name: 'ETH auf Base', exact: true }).click();
  await dialog.locator('.token-chart svg').waitFor({ timeout: 30_000 });
  await until('Veränderung über einen Tag', async () => /% in 24 Stunden/.test(await dialog.locator('.token-change').innerText()), 10);
  assert.equal(await dialog.locator('.token-spans button.active').innerText(), '24 h', 'der gewählte Zeitraum ist hervorgehoben');
  await shot('62b-token-seite');
  await dialog.getByRole('button', { name: 'Kurs 1 J' }).click();
  await until('Veränderung über ein Jahr', async () => /% in einem Jahr/.test(await dialog.locator('.token-change').innerText()), 10);
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await sideCard.getByRole('button', { name: 'USDC auf Base' }).click();
  await dialog.getByText('Steht auf keiner Liste der App').waitFor();
  await dialog.getByRole('button', { name: 'Ausblenden' }).click();
  await until('USDC ausgeblendet', async () => (await sideCard.getByRole('button', { name: 'USDC auf Base' }).count()) === 0, 10);
  await sideCard.getByRole('button', { name: '1 ausgeblendet' }).click();
  await dialog.getByRole('button', { name: 'Einblenden' }).click();
  await dialog.getByText('Kein Token ist ausgeblendet.').waitFor();
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await sideCard.getByRole('button', { name: 'USDC auf Base' }).click();
  await dialog.getByRole('button', { name: 'Verkaufen' }).click();
  await until('Tauschen mit USDC', async () => /^USDC/.test(await swapCard.getByLabel('Von', { exact: true }).locator('option:checked').innerText()), 10);
  await gotoTab('Übersicht');
  await sideCard.getByRole('button', { name: 'Token hinzufügen' }).click();
  await dialog.getByLabel('Chain des Tokens').selectOption('8453');
  await dialog.getByLabel('Adresse des neuen Tokens').fill(friendless);
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await dialog.getByText('Auf Base gibt es unter dieser Adresse keinen Token.').waitFor();
  await dialog.getByLabel('Adresse des neuen Tokens').fill(usdcAddress);
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await until('Token gemerkt', async () => (JSON.parse((await storage()).eigeneToken ?? '{}')['8453'] ?? []).includes(usdcAddress), 10);

  // the browser for a page the app does not know: only after the user let it in, with the chosen account
  const DAPP = 'https://dapp.example.org';
  let asked = 5000;
  const fromPage = (method: string, params: unknown[] = [], origin = DAPP): Promise<{ result?: any; error?: { code: number; message: string } }> =>
    page
      .evaluate(
        ([id, o, m, p]: readonly [number, string, string, unknown[]]) =>
          new Promise<string>((resolve) => {
            const w = window as any;
            w.__walletIntercept = (_id: number, answer: string) => {
              w.__walletIntercept = undefined;
              resolve(answer);
            };
            w.aeroApp.walletRequest(id, o, JSON.stringify({ id, method: m, params: p }));
          }),
        [asked++, origin, method, params] as const,
      )
      .then((answer: string) => JSON.parse(answer));
  assert.equal((await fromPage('eth_requestAccounts')).error?.code, 4100, 'vorher keine Wallet');
  await sideCard.getByRole('button', { name: 'Browser' }).click();
  await dialog.getByLabel('Adresse', { exact: true }).fill('gefälschte seite suchen');
  await dialog.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await dialog.getByText('Eine Suche gibt es mit Absicht nicht').waitFor();
  await dialog.getByLabel('Adresse', { exact: true }).fill('dapp.example.org/swap');
  await dialog.getByRole('button', { name: 'Öffnen', exact: true }).click();
  const told = () => page.evaluate(() => (window as any).__browserConfig) as Promise<{ url?: string; here?: boolean; renew?: boolean; hosts: string[]; stars: string[]; account: string; keep: boolean; guard: { salt: string; keys: string[] } }>;
  await until('Seite im Wallet-Browser', async () => (await told()).url === `${DAPP}/swap`, 10);
  {
    const config = await told();
    assert.deepEqual([config.hosts, config.account, config.keep], [[], 'Konto 2', false], 'ohne Wallet, beim Schließen alles löschen');
    // the guard gets hashes of the keys of all accounts, never a key
    assert.equal(config.guard.keys.length, 3, 'Bot-Konto (EVM und Solana) und Konto 2');
    assert.ok(!JSON.stringify(config).includes(second.privateKey.slice(2)) && !JSON.stringify(config).includes(KEYS[2]!.slice(2)));
  }
  const inBrowser = (kind: string, url: string, detail = '') => page.evaluate(([k, u, d]: readonly [string, string, string]) => (window as any).aeroApp.onBrowserEvent(k, u, d), [kind, url, detail] as const);
  await inBrowser('allow', `${DAPP}/swap`);
  await until('erlaubt', async () => (await told()).hosts.join() === 'dapp.example.org', 10);
  assert.equal(((await page.evaluate(() => (window as any).__confirms)) as { title: string; lines: string[] }[]).slice(-1)[0]!.title, 'Wallet für diese Seite?');
  // a name that only looks like a known one is said so; „nein“ lets nothing in
  await page.evaluate(() => ((window as any).__confirmAnswer = false));
  const warned = async () => ((await page.evaluate(() => (window as any).__confirms)) as { warning?: string }[]).slice(-1)[0]!.warning ?? '';
  await inBrowser('allow', 'https://app.unlswap.org/');
  await until('Warnung vor ähnlichem Namen', async () => /fast aus wie uniswap\.org/.test(await warned()), 10);
  await inBrowser('allow', 'https://aerodrome.finance/');
  await until('Warnung: Die Seite war in fremden Händen', async () => /aerodrome\.finance war schon zweimal in den Händen von Betrügern/.test(await warned()), 10);
  await page.evaluate(() => ((window as any).__confirmAnswer = true));
  assert.deepEqual((await told()).hosts, ['dapp.example.org']);
  await inBrowser('star', `${DAPP}/swap`, 'Meine DApp');
  assert.deepEqual((await told()).stars, [`${DAPP}/swap`]);
  await inBrowser('home', '');
  await dialog.locator('.browser-stars').getByText('Meine DApp').waitFor();
  await shot('62c-wallet-browser');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  // put behind the app the pages stay open: a bar over the tabs leads back to them, also from the start page
  const behind = (state: { tabs: number; host: string; title: string; asks: boolean }) =>
    page.evaluate((s) => {
      (window as any).__browserBehind = s;
      (window as any).__browserHidden = true;
      (window as any).aeroApp.onBrowserClosed();
    }, state);
  const bar = page.locator('.browser-bar');
  assert.equal(await bar.count(), 0, 'ohne offene Seiten keine Leiste');
  await behind({ tabs: 2, host: 'dapp.example.org', title: 'Meine DApp', asks: false });
  await bar.waitFor();
  assert.match(await bar.innerText(), /dapp\.example\.org\s+2\s+Tabs offen\s+Öffnen/);
  await shot('62c2-browser-minimiert');
  await gotoTab('Positionen');
  await bar.waitFor();
  {
    // nothing of the page lies under it at the end of the page, and it does not cover the tabs
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    // (the page may be drawn anew in this very moment: then an element has no place yet)
    let [box, tabs] = [await bar.boundingBox(), await page.locator('.tabbar .tab-start').boundingBox()];
    await until('Leiste und Reiter haben ihren Platz', async () => {
      [box, tabs] = [await bar.boundingBox(), await page.locator('.tabbar .tab-start').boundingBox()];
      return box !== null && tabs !== null;
    });
    if (!box || !tabs) throw new Error('Leiste oder Reiter fehlen');
    assert.ok(box.y + box.height <= tabs.y + 1, 'über den Reitern');
    const last = (await page.locator('main > :not(nav)').last().boundingBox())!;
    assert.ok(last.y + last.height <= box.y, `das Ende der Seite steht über der Leiste (${last.y + last.height} / ${box.y})`);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await gotoTab('Übersicht');
  await bar.getByRole('button', { name: 'Zurück zu dapp.example.org' }).click();
  {
    const config = await told();
    assert.deepEqual([config.url, config.renew], [undefined, false], 'zurück ohne neue Adresse, ohne neu zu laden');
  }
  await behind({ tabs: 1, host: 'dapp.example.org', title: 'Meine DApp', asks: false });
  await sideCard.getByRole('button', { name: 'Browser' }).click();
  await dialog.getByRole('button', { name: /Zurück zu dapp\.example\.org/ }).waitFor();
  await shot('62c3-browser-startseite-offen');
  await dialog.getByRole('button', { name: /Zurück zu dapp\.example\.org/ }).click();
  assert.equal((await told()).url, undefined);
  assert.equal(await dialog.count(), 0);
  // a page behind the app wants something: the bar says so, without anything of the app being drawn anew for it
  await behind({ tabs: 1, host: 'dapp.example.org', title: 'Meine DApp', asks: false });
  await page.evaluate(() => ((window as any).__browserBehind.asks = true));
  await inBrowser('state', '');
  await until('Leiste meldet die Frage', async () => /Möchte dich etwas fragen/.test(await bar.innerText()), 10);
  await shot('62c4-browser-fragt');
  // from the page itself: the start page opens the next one in its place, "Neuer Tab" beside it
  for (const [detail, here] of [['here', true], ['', false]] as const) {
    await behind({ tabs: 1, host: 'dapp.example.org', title: 'Meine DApp', asks: false });
    await inBrowser('home', '', detail);
    await dialog.getByLabel('Adresse', { exact: true }).fill('dapp.example.org/swap');
    await dialog.getByRole('button', { name: 'Öffnen', exact: true }).click();
    await until('Seite offen', async () => (await told()).url === `${DAPP}/swap` && (await told()).here === here, 10);
  }
  await behind({ tabs: 3, host: 'dapp.example.org', title: 'Meine DApp', asks: false });
  await bar.getByRole('button', { name: 'Browser schließen' }).click();
  await until('Leiste weg', async () => (await bar.count()) === 0, 10);
  ok('Wallet-Browser minimiert: Leiste über den Reitern führt zurück, meldet Fragen der Seiten, schließt alle Tabs');
  // each tab has its own chain: a page that changes it does not move the page beside it
  const inTab = (tab: number, method: string, params: unknown[] = []) =>
    page.evaluate(
      ([id, o, m, p, n]: readonly [number, string, string, unknown[], number]) =>
        new Promise<string>((resolve) => {
          const w = window as any;
          w.__walletIntercept = (_id: number, answer: string) => {
            w.__walletIntercept = undefined;
            resolve(answer);
          };
          w.aeroApp.walletRequest(id, o, JSON.stringify({ id, method: m, params: p }), n);
        }),
      [asked++, DAPP, method, params, tab] as const,
    ).then((answer: string) => JSON.parse(answer) as { result?: any; error?: { message: string } });
  assert.equal((await inTab(1, 'eth_chainId')).result, '0x2105');
  assert.equal((await inTab(2, 'wallet_switchEthereumChain', [{ chainId: '0xa4b1' }])).error, undefined);
  assert.deepEqual([(await inTab(1, 'eth_chainId')).result, (await inTab(2, 'eth_chainId')).result], ['0x2105', '0xa4b1'], 'jeder Tab mit seiner Chain');
  ok('Wallet-Browser: Jeder Tab behält seine eigene Chain');
  const kept = await storage();
  assert.match(kept.__gemerkt ?? '', /dapp\.example\.org/);
  assert.ok(!Object.entries(kept).some(([key, value]) => key !== '__gemerkt' && key !== 'protokoll' && value.includes('dapp.example.org')), 'Gemerktes nur im versiegelten Speicher');
  assert.deepEqual((await fromPage('eth_requestAccounts')).result, [second.address], 'die Seite sieht das gewählte Konto');
  assert.equal((await fromPage('eth_accounts', [], 'https://dapp.example.org.evil.com')).error?.code, 4100, 'eine ähnliche Seite nicht');
  const confirmsBefore = ((await page.evaluate(() => (window as any).__confirms ?? [])) as unknown[]).length;
  const nobody = new Wallet(KEYS[7]!).address;
  const sent = await fromPage('eth_sendTransaction', [{ from: second.address, to: usdcAddress, data: usdcToken.interface.encodeFunctionData('transfer', [nobody, usdc('5')]) }]);
  assert.match(sent.result ?? JSON.stringify(sent.error), /^0x[0-9a-f]{64}$/);
  const shownLines = ((await page.evaluate(() => (window as any).__confirms)) as { lines: string[] }[])[confirmsBefore]!.lines;
  assert.ok(shownLines.some((line) => /^Du gibst: 5 USDC \(≈ 5,00 \$\)$/.test(line)), shownLines.join(' | '));
  await until('5 USDC von Konto 2', async () => (await usdcToken.balanceOf(nobody)) === usdc('5'), 20);
  assert.match((await fromPage('eth_sendTransaction', [{ from: second.address, to: usdcAddress, data: usdcToken.interface.encodeFunctionData('transfer', [nobody, usdc('999999')]) }])).error?.message ?? '', /würde fehlschlagen/);
  await gotoTab('Einstellungen');
  await page.getByRole('button', { name: 'Wallet-Browser einstellen' }).click();
  await shot('62d-browser-einstellungen');
  await dialog.getByRole('button', { name: 'dapp.example.org entfernen' }).click();
  await dialog.getByText('Noch keine.').waitFor();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  assert.equal((await fromPage('eth_accounts')).error?.code, 4100, 'wieder ohne Wallet');
  await gotoTab('Übersicht');

  // a contact, and an address that only looks like it
  await sideCard.getByRole('button', { name: 'Senden', exact: true }).click();
  const friend = new Wallet(KEYS[6]!).address;
  await dialog.getByLabel('Empfänger').fill(friend);
  await dialog.getByText('Neue Adresse: Von hier ging noch nie etwas dorthin').waitFor();
  await dialog.getByLabel('Token', { exact: true }).selectOption({ index: await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await dialog.getByLabel('Betrag', { exact: true }).fill('10');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  const offer = page.locator('.send-offer');
  await until('Angebot für den neuen Empfänger', async () => (await offer.innerText().catch(() => '')).includes(friend.slice(0, 6)), 30);
  await offer.getByRole('button', { name: 'Speichern', exact: true }).click();
  await dialog.getByLabel('Name des Kontakts').fill('Oma Erna');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('Kontakt gespeichert', async () => /Oma Erna/.test((await storage()).adressbuch ?? ''), 10);
  await sideCard.getByRole('button', { name: 'Senden', exact: true }).click();
  await dialog.getByLabel('Empfänger').fill('oma erna');
  assert.match(await dialog.locator('.send-known').innerText(), /Oma Erna · schon 1-mal gesendet/);
  const twin = `${friend.slice(0, 6).toLowerCase()}${'0'.repeat(32)}${friend.slice(-4).toLowerCase()}`;
  await dialog.getByLabel('Empfänger').fill(twin);
  assert.match(await dialog.locator('.send-known').innerText(), /Vorsicht: Diese Adresse sieht fast aus wie „Oma Erna“/);
  await shot('63-senden-doppelgaenger');
  // a payment link pasted into the field fills the form; other calls than a transfer are refused
  await dialog.getByLabel('Empfänger').fill(`ethereum:${usdcAddress}@8453/transfer?address=${friend}&uint256=7.5e6`);
  await until('Zahlungslink übernommen', async () => (await dialog.getByLabel('Betrag', { exact: true }).inputValue()) === '7,5', 10);
  assert.equal(await dialog.getByLabel('Empfänger').inputValue(), friend);
  await dialog.getByLabel('Empfänger').fill(KEYS[6]!);
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText('Das sieht nach einem privaten Schlüssel').waitFor();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  // a transfer that waits for its block is taken back: the money stays, only the empty transaction is mined
  await provider.send('evm_setAutomine', [false]);
  const friendBefore = (await usdcToken.balanceOf(friend)) as bigint;
  await sideCard.getByRole('button', { name: 'Senden', exact: true }).click();
  await dialog.getByLabel('Empfänger').fill(friend);
  await dialog.getByLabel('Token', { exact: true }).selectOption({ index: await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await dialog.getByLabel('Betrag', { exact: true }).fill('3');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  const waiting = page.locator('.wallet-tx', { hasText: '3 USDC gesendet' });
  await waiting.getByRole('button', { name: 'Beschleunigen' }).click();
  await dialog.getByRole('button', { name: 'Beschleunigen' }).click();
  await page.getByText('Noch einmal mit höheren Gebühren gesendet.').waitFor();
  await waiting.getByRole('button', { name: 'Stoppen' }).click();
  await dialog.getByText('Ein leerer Auftrag nimmt den Platz').waitFor();
  await shot('63b-abbrechen');
  assert.equal(await dialog.getByRole('button', { name: 'Abbrechen' }).count(), 0, 'nichts Zweideutiges');
  await dialog.getByRole('button', { name: 'Überweisung stoppen' }).click();
  await page.getByText('Abbruch gesendet.').waitFor();
  await provider.send('evm_mine', []);
  await provider.send('evm_setAutomine', [true]);
  await until('abgebrochen', async () => /abgebrochen, nichts gesendet/.test(await waiting.innerText()), 30);
  assert.equal(await usdcToken.balanceOf(friend), friendBefore, 'nichts angekommen');

  // the camera: the scanned payment request fills the form; nothing is sent by it
  await page.getByRole('button', { name: 'Scannen' }).click();
  await page.locator('.scanner').waitFor();
  await until('Code gelesen', async () => (await dialog.getByLabel('Empfänger').count()) === 1, 30);
  assert.equal(await page.locator('.scanner').count(), 0, 'Kamera wieder zu');
  assert.equal(await dialog.getByLabel('Empfänger').inputValue(), friend);
  assert.equal(await dialog.getByLabel('Betrag', { exact: true }).inputValue(), '0,25');
  assert.match(await dialog.locator('.send-known').innerText(), /Oma Erna/);
  assert.ok(((await page.evaluate(() => (window as any).__haptics)) as string[]).includes('ok'));
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  // opened from outside: a shortcut of the icon, a payment link, a link that wants more than a transfer
  const openLink = (link: string) =>
    page.evaluate((text) => {
      (window as any).__link = text;
      (window as any).aeroApp.onLink();
    }, link);
  await openLink('conanmoney://aktion/empfangen');
  await dialog.getByText('Empfangen auf Konto 2').waitFor();
  await openLink(`ethereum:${friend}@8453?value=1e16`);
  await until('Link übernommen', async () => (await dialog.getByLabel('Betrag', { exact: true }).inputValue().catch(() => '')) === '0,01', 10);
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await openLink(`ethereum:${usdcAddress}@8453/approve?address=${friend}&uint256=1e30`);
  await page.getByText('Der Link verlangt den Aufruf „approve“').waitFor();
  assert.equal(await dialog.count(), 0, 'ein fremder Aufruf öffnet nichts');

  // the app is closed while a swap waits for its block, then while a transfer is being taken back: both end in the
  // history as what really happened
  const closedMeanwhile = async () => {
    // (a page without the app, of the same origin: its scripts of this test read the storage)
    await page.goto(`${ORIGIN}/check.js`);
    await provider.send('evm_mine', []);
    await provider.send('evm_setAutomine', [true]);
    await page.goto(`${ORIGIN}/index.html`);
    await page.locator('nav.tabbar').waitFor();
    await gotoTab('Übersicht');
  };
  const waitingTxs = async () => Number(((await provider.send('txpool_status', [])) as { pending: string }).pending);
  await gotoTab('Swap');
  await swapCard.getByLabel('Von', { exact: true }).selectOption({ index: await swapCard.getByLabel('Von', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await swapCard.getByLabel('Betrag', { exact: true }).fill('20');
  await until('Angebot über 20 USDC', async () => (await swapCard.locator('.swap-out.quoted').count()) === 1, 60);
  await provider.send('evm_setAutomine', [false]);
  await swapCard.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await page.locator('.dialog', { hasText: 'Tausch bestätigen' }).getByRole('button', { name: 'Jetzt tauschen' }).click();
  await until('Freigabe unterwegs', async () => (await waitingTxs()) === 1, 60);
  await provider.send('evm_mine', []);
  const swap20 = async () => (await ownHistory()).filter(({ title }) => title.startsWith('20 USDC →'));
  await until('Tausch steht als „läuft“ im Verlauf', async () => (await swap20())[0]?.status === 'pending', 60);
  assert.match((await swap20())[0]!.title, /→ ≈ 0,00\d+ /, 'mit dem, was er bringen soll');
  await gotoTab('Übersicht');
  await until('auf der Karte', async () => /läuft/.test(await page.locator('.wallet-tx', { hasText: '20 USDC →' }).innerText()), 10);
  await shot('63c-tausch-unterwegs');
  await closedMeanwhile();
  await until('nach dem Neustart fertig gemeldet', async () => (await swap20())[0]?.status === 'ok', 30);
  assert.equal((await swap20()).length, 1, 'ein Eintrag');
  assert.equal((await provider.getTransactionReceipt((await swap20())[0]!.hash))?.status, 1, 'die Transaktion, die im Block steht');

  await provider.send('evm_setAutomine', [false]);
  await sideCard.getByRole('button', { name: 'Senden', exact: true }).click();
  await dialog.getByLabel('Empfänger').fill(friend);
  await dialog.getByLabel('Token', { exact: true }).selectOption({ index: await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts().then((all) => all.findIndex((entry) => entry.startsWith('USDC'))) });
  await dialog.getByLabel('Betrag', { exact: true }).fill('4');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await page.locator('.dialog', { hasText: 'Überweisung bestätigen' }).getByRole('button', { name: 'Jetzt senden' }).click();
  const taken = page.locator('.wallet-tx', { hasText: '4 USDC gesendet' });
  await taken.getByRole('button', { name: 'Stoppen' }).click();
  await dialog.getByRole('button', { name: 'Überweisung stoppen' }).click();
  await page.getByText('Abbruch gesendet.').waitFor();
  await closedMeanwhile();
  await until('Abbruch auch nach dem Neustart erkannt', async () => /abgebrochen, nichts gesendet/.test(await taken.innerText().catch(() => '')), 30);
  assert.equal(await usdcToken.balanceOf(friend), friendBefore, 'wieder nichts angekommen');
  await until('Guthaben nach dem Neustart gelesen', async () => /Stand \d/.test(await sideCard.innerText()), 60);
  ok('App zu, während ein Tausch oder ein Abbruch auf seinen Block wartet: Der Verlauf zeigt ihn als „läuft“ und nach dem Neustart, was wirklich geschah');

  // its key only after fingerprint or PIN; renamed and taken out of the app again
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Konto 2 bearbeiten' }).click();
  await dialog.getByLabel('Name des Kontos').fill('Sparkonto');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('umbenannt', async () => (await page.locator('.home-account').innerText()).includes('Sparkonto'), 10);
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Sparkonto bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Schlüssel anzeigen' }).click();
  await dialog.getByText(second.privateKey).waitFor();
  await dialog.getByRole('button', { name: 'Kopieren' }).click();
  assert.equal(await page.evaluate(() => (window as any).__secretCopied), second.privateKey, 'als Geheimnis kopiert');
  assert.equal(((await page.evaluate(() => (window as any).__auths)) as string[]).at(-1), 'Schlüssel anzeigen');
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Sparkonto bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Aus der App entfernen' }).click();
  await dialog.getByText('Ohne seinen privaten Schlüssel kommt niemand mehr daran').waitFor();
  assert.match(await dialog.locator('.alert.bad').innerText(), /^Darauf liegen .*(\$|ohne Kurs)/, 'gewarnt, dass Geld darauf liegt');
  await dialog.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await until('Konto entfernt', async () => (await page.locator('.side-account').count()) === 0, 10);
  assert.equal(unpackKeys((await storage()).__tresor!).accounts, undefined);
  assert.equal(unpackKeys((await storage()).__tresor!).evm, KEYS[2], 'der Schlüssel des Bots ist unberührt');
  assert.equal((await storage())[`konto/${second.address}/walletHistory`], undefined, 'sein Verlauf ist gelöscht');
  await gotoTab('Einstellungen');
  await page.getByRole('button', { name: 'Adressbuch öffnen' }).click();
  await dialog.getByText('Oma Erna').waitFor();
  await shot('64-adressbuch');
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  ok('Konten: weiteres Konto mit eigenem Schlüssel (Guthaben, Senden, Tauschen, eigener Verlauf), eigene Konten und Kontakte zur Auswahl, Warnung vor Doppelgänger-Adressen, Zahlungslink, Schlüssel nur mit Fingerabdruck/PIN, umbenannt und entfernt');
}

console.log('\n=== Update der App ===');
await gotoTab('Einstellungen');
await page.getByRole('button', { name: 'Nach Updates suchen' }).click();
await page.getByText('Version 9.9.0 ist da.', { exact: true }).waitFor({ timeout: 10_000 });
assert.equal(
  await page.locator('nav.tabbar button', { hasText: 'Übersicht' }).locator('.tab-dot').count(),
  1,
  'Punkt am Reiter Übersicht, wo die Update-Karte ist',
);
await page.getByRole('button', { name: 'Zum Update' }).click();
const updateCard = page.locator('section.update');
await updateCard.waitFor();
const updateText = await updateCard.innerText();
assert.ok(updateText.includes('Version 9.9.0 ist da, du hast 1.0.0-test.'), updateText);
assert.ok(updateText.includes('Neu: Update-Anzeige in der App'), 'Neuerungen in der Karte');
await updateCard.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
const rebalanceOpen = page.getByRole('button', { name: 'Trotzdem aktualisieren' });
if (await rebalanceOpen.isVisible()) await rebalanceOpen.click();
await until('Download in der Karte', async () => (await updateCard.innerText()).includes('Lädt … 40 %'), 10);
assert.equal(await page.evaluate(() => (window as any).__updateInstalls), 1, 'ein Download gestartet');
assert.equal(await updateCard.getByRole('button', { name: 'Jetzt aktualisieren' }).isDisabled(), true, 'kein zweiter Download');
await shot('7-update');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: false, state: 'idle', progress: 0 };
  w.aeroApp.onUpdate();
});
await until('Karte weg', async () => (await updateCard.count()) === 0, 10);

// the automatic look finds a version while the app is open (another tab): one message, dot at Übersicht
await gotoTab('Verlauf');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: true, latestCode: 100, latestName: '9.9.1', state: 'idle' };
  w.aeroApp.onUpdate();
  w.aeroApp.onUpdate();
});
const found = 'Update verfügbar: Version 9.9.1. In der Übersicht oben „Jetzt aktualisieren“.';
await page.getByText(found, { exact: true }).first().waitFor({ timeout: 10_000 });
assert.equal(await page.getByText(found, { exact: true }).count(), 1, 'nur eine Meldung je Version');
assert.equal(
  await page.locator('nav.tabbar button', { hasText: 'Übersicht' }).locator('.tab-dot').count(),
  1,
  'Punkt am Reiter Übersicht',
);
await gotoTab('Übersicht');
assert.ok((await updateCard.innerText()).includes('Version 9.9.1 ist da'), 'Karte oben in der Übersicht');
await page.evaluate(() => {
  const w = window as any;
  w.__update = { ...w.__update, available: false, state: 'idle', progress: 0 };
  w.aeroApp.onUpdate();
});
await until('Karte weg', async () => (await updateCard.count()) === 0, 10);
ok('Update: „Nach Updates suchen“ findet Version 9.9.0, Karte mit Neuerungen, „Jetzt aktualisieren“ startet den Download; von selbst gefunden: Meldung und Punkt an der Übersicht');

// ================================================================== restart of the app
console.log('\n=== Neustart der App (Prozess beendet, Alarm startet sie neu) ===');
// meanwhile aero.xyz minted and staked a position in one step, and the app missed it (an older version, or the
// app was closed before the transaction was mined): only its log knows the transaction
const missedSpot = await tick();
const missedParams = {
  token0: await token0.getAddress(),
  token1: await token1.getAddress(),
  tickSpacing: 100,
  tickLower: Math.floor((missedSpot - 3000) / 100) * 100,
  tickUpper: Math.floor((missedSpot + 3000) / 100) * 100,
  amount0Desired: amounts('0.1', '300')[0],
  amount1Desired: amounts('0.1', '300')[1],
  amount0Min: 0n,
  amount1Min: 0n,
  recipient: bot.address,
  deadline: 2n ** 40n,
  sqrtPriceX96: 0n,
};
const missedReceipt = await (await (zap.connect(bot) as Contract).mintAndStake(missedParams, gaugeAddress)).wait();
let missedId = 0n;
for (const log of missedReceipt!.logs) {
  if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) missedId = BigInt(log.topics[3]!);
}
assert.equal(await gauge.stakedContains(bot.address, missedId), true);
const slotsBeforeRestart = JSON.parse((await storage()).einstellungen!).slots.length;
assert.ok((await storage()).protokoll, 'Protokoll im Speicher');
await gotoTab('Positionen');
const resultBefore = await resultText(page.locator('section.position').first());
const numberBefore = await page.locator('section.position').first().locator('.position-id').innerText();
// the log line as the browser writes it, then the app process ends; the new one has no network at first
rpcDown = true;
await page
  .evaluate((hash) => {
    const fake = JSON.parse(localStorage.getItem('__fake') ?? '{}');
    const entries = JSON.parse(fake.protokoll ?? '[]');
    entries.push({
      id: (entries[entries.length - 1]?.id ?? 0) + 1,
      at: Date.now(),
      level: 'info',
      text: `Browser: Transaktion auf Base gesendet (Aufruf an einen Vertrag): ${hash}`,
    });
    fake.protokoll = JSON.stringify(entries);
    localStorage.setItem('__fake', JSON.stringify(fake));
    localStorage.setItem('__offline', '1');
    location.reload();
  }, missedReceipt!.hash)
  .catch(() => undefined);
await page.waitForLoadState();
{
  // an update starts the app the same way: the results are there at once, with the last values known
  await gotoTab('Positionen');
  const older = page.locator('section.pnl-card .pnl-older');
  await older.waitFor({ timeout: 20_000 });
  // without a network the page must not draw itself over and over (each failed load once started the next one)
  for (const tab of ['Übersicht', 'Positionen']) {
    await gotoTab(tab);
    const { draws, posts } = await drawsWithin(5_000);
    assert.ok(draws <= 15 && posts <= 150, `${tab} ohne Netz: ${draws}-mal gezeichnet, ${posts} Anfragen in 5 s`);
  }
  await gotoTab('Übersicht');
  assert.ok((await page.locator('.summary-pnl').count()) >= 1, 'auch in der Kurzliste');
  await gotoTab('Positionen');
  const sum = (await page.locator('section.pnl-card').innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(sum, /[+−]?\d+,\d+ \$/, sum);
  assert.match(sum, /mit dem letzten bekannten Wert/);
  const kept = await resultText(page.locator('section.position').first());
  assert.match(kept, /Mit dem Wert von \d\d:\d\d Uhr/);
  const since = (text: string) => /seit [^\n,]+/.exec(text)?.[0];
  assert.equal(since(kept), since(resultBefore), 'seit demselben Tag');
  // the value is an older one, from before money was taken out: that must not count as a profit
  const amountOf = (text: string) => Number(/([+−]?[\d.]+,\d+) \$/.exec(text)![1]!.replace('−', '-').replace(/\./g, '').replace(',', '.'));
  assert.ok(Math.abs(amountOf(kept) - amountOf(resultBefore)) < 20, `vorher ${amountOf(resultBefore)} $, ohne Netz ${amountOf(kept)} $`);
  assert.match(kept, /über \d+ Rebalances? hinweg/);
  assert.match(await page.locator('section.position').first().innerText(), /WETH\/USDC/, 'das Paar ist auch ohne Netz bekannt');
  assert.equal(await page.locator('section.position').first().locator('.position-id').innerText(), numberBefore, 'die Nummer nach dem Rebalance, nicht die vom Anfang');
  await shot('5a-ergebnis-nach-neustart');
  // without any network at all nothing waits for ever either
  for (const tab of ['Positionen', 'Übersicht', 'Pools', 'Swap', 'Bots', 'Verlauf']) {
    await gotoTab(tab);
    await nothingOpen(`${tab} ohne Netz`);
  }
  assert.match(await page.locator('section.history-card').innerText(), /Rebalance\s+WETH\/USDC/, 'der Verlauf ist auch ohne Netz da');
  await shot('5a-ohne-netz-verlauf');
  await gotoTab('Positionen');
  rpcDown = false;
  await page.evaluate(() => localStorage.removeItem('__offline'));
  await gotoTab('Übersicht');
  ok('Gewinn/Verlust: offen auf der Positionskarte, läuft über den Rebalance weiter und ist nach einem Neustart (Update) auch ohne Netz sofort da, in Karte, Kurzliste und Summe; ohne Netz zeichnet sich die Seite nicht ständig neu');
}
await page.getByText(`Neue Position #${missedId}`).waitFor({ timeout: 60_000 });
assert.equal(JSON.parse((await storage()).einstellungen!).slots.length, slotsBeforeRestart + 1, 'verpasste Position übernommen');
await page.locator('.dialog').getByRole('button', { name: 'Übernehmen' }).click();
assert.ok(JSON.parse((await storage())['browser-geprueft']!).includes(missedReceipt!.hash.toLowerCase()), 'nur einmal ausgewertet');
ok(`Nach dem Neustart: die verpasste, in einem Schritt angelegte und gestakte Position #${missedId} aus dem Protokoll erkannt und übernommen`);
await gotoTab('Übersicht');
await until('Bot läuft nach dem Neustart weiter', async () => /Bot läuft/.test(await page.locator('.home-account').innerText()), 30);
await gotoTab('Positionen');
await until('Position nach Neustart', async () => /APR live/i.test(await page.locator('section.position').first().innerText()), 60);
await shot('5-nach-neustart');
ok('Nach dem Neustart: Schlüssel aus dem Tresor, Position und Einstellungen da, Bot läuft weiter');
{
  const calls = Number(await page.evaluate(() => localStorage.getItem('__yieldCalls') ?? '0'));
  assert.ok(calls >= 3, `Pool-Liste beim Neustart wieder gelesen (${calls})`);
  // the start had no network: the lists come by themselves once there is one, without a tap
  await gotoTab('Pools');
  await until('Pool-Listen nach dem Start ohne Netz', async () => !/nicht geladen/.test(await page.locator('section.pool-finder').innerText()), 90);
  assert.ok(Number(await page.evaluate(() => localStorage.getItem('__yieldCalls') ?? '0')) > 3, 'noch einmal gelesen');
  await gotoTab('Positionen');
  ok('Pool-Finder: nach dem Neustart der App wieder gelesen, nach einem Start ohne Netz von selbst noch einmal');
}

// ================================================================== stablecoin watch
console.log('\n=== Stablecoin-Wächter ===');
{
  // USDC falls to 0,94 $; the watch saw it low for twelve minutes before this start (one source alone needs ten)
  usdcMarket = 0.94;
  await page
    .evaluate((address) => {
      const fake = JSON.parse(localStorage.getItem('__fake') ?? '{}');
      fake.stablecoinStand = JSON.stringify([[`8453:${address.toLowerCase()}`, { symbol: 'USDC', lows: 4, deep: 0, lowSince: Date.now() - 12 * 60_000, last: { at: Date.now() - 60_000, usd: 0.94, liquidityUsd: 5_000_000 } }]]);
      localStorage.setItem('__fake', JSON.stringify(fake));
      location.reload();
    }, usdcAddress)
    .catch(() => undefined);
  await page.waitForLoadState();
  await gotoTab('Übersicht');
  const alarm = page.locator('section.peg-alarm');
  await until('Warnung auf der Übersicht', async () => (await alarm.count()) === 1, 90);
  const plain = async (part: Locator) => (await part.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  const alarmText = await plain(alarm);
  assert.match(alarmText, /0,94 \$[\s\S]*USDC ist unter 1 \$[\s\S]*auf Base[\s\S]*nur eine Quelle/);
  assert.ok((await alarm.locator('.peg-position').count()) >= 1, alarmText);
  assert.match(alarmText, /WETH\/USDC #\d+[\s\S]*Auflösen in WETH/);
  await until('Wächter im Protokoll', async () => /USDC auf Base kostet nur noch 0,94/.test((await storage()).protokoll ?? ''), 20);
  await shot('5b-stablecoin-warnung');
  // the way out asks first
  await alarm.locator('.peg-position').first().getByRole('button', { name: 'Auflösen in WETH' }).click();
  const exitBox = page.locator('.dialog', { hasText: 'Position auflösen?' });
  assert.match(await plain(exitBox), /tauscht USDC in WETH[\s\S]*USDC kostet gerade 0,94 \$/);
  await exitBox.getByRole('button', { name: 'Abbrechen' }).click();
  // the line in the tab Bots says it, its page has the price, that there is one source only, and the settings
  await gotoTab('Bots');
  assert.match(await plain(page.locator('.peg-row.bad')), /Stablecoin-Wächter\s+USDC 0,94 \$: unter 1 \$/);
  await page.locator('.peg-row').click();
  const pegCard = page.locator('section.peg-card');
  assert.match(await plain(pegCard), /USDC unter 1 \$[\s\S]*Nur eine Kursquelle: USDC \(Base\)[\s\S]*Warnt ab 1 % unter 1 \$\. Verkauft nichts von selbst\./);
  await pegCard.getByRole('button', { name: 'Einstellen' }).click();
  const pegForm = page.locator('.dialog', { hasText: 'Positionen von selbst auflösen ab' });
  await pegForm.getByLabel('Warnen ab').selectOption('3');
  await pegForm.getByLabel('Von selbst auflösen ab').selectOption('2');
  await pegForm.getByRole('button', { name: 'Speichern' }).click();
  await pegForm.getByText('Auflösen kann er erst ab derselben Grenze').waitFor();
  await pegForm.getByLabel('Warnen ab').selectOption('2');
  await pegForm.getByLabel('Von selbst auflösen ab').selectOption('5');
  await shot('5c-stablecoin-einstellungen');
  await pegForm.getByRole('button', { name: 'Speichern' }).click();
  assert.deepEqual(JSON.parse((await storage()).stablecoinWaechter!), { on: true, warnPercent: 2, exitPercent: 5 });
  await until('Einstellung auf der Karte', async () => /Löst Positionen ab 5 % von selbst auf/.test(await plain(pegCard)), 10);
  // one source alone never closes anything, however low it says
  const slotsThen = JSON.parse((await storage()).einstellungen!).slots.length;
  await pegCard.getByRole('button', { name: 'Jetzt prüfen' }).click();
  await sleep(1_500);
  assert.equal(JSON.parse((await storage()).einstellungen!).slots.length, slotsThen);
  assert.ok(!/Stablecoin-Wächter: .* wird aufgelöst/.test((await storage()).protokoll ?? ''), 'nichts verkauft');
  // back at a dollar (the reader keeps a price for a minute)
  usdcMarket = 1;
  await until(
    'USDC wieder bei 1 $',
    async () => {
      await pegCard.getByRole('button', { name: 'Jetzt prüfen' }).click();
      await sleep(3_000);
      return /Alle bei 1 \$/.test(await plain(pegCard));
    },
    150,
  );
  assert.match((await storage()).protokoll ?? '', /USDC auf Base ist wieder bei 1,00/);
  await pegCard.getByRole('button', { name: 'Einstellen' }).click();
  await pegForm.getByLabel('Warnen ab').selectOption('1');
  await pegForm.getByLabel('Von selbst auflösen ab').selectOption('');
  await pegForm.getByRole('button', { name: 'Speichern' }).click();
  await gotoTab('Übersicht');
  assert.equal(await alarm.count(), 0, 'die Warnung ist weg');
  usdcMarket = undefined;
  await gotoTab('Positionen');
  ok('Stablecoin-Wächter: USDC bei 0,94 $ steht rot auf der Übersicht mit den betroffenen Positionen und dem Weg hinaus, eine Quelle allein löst nichts auf, Grenzen einstellbar, Entwarnung bei 1 $');
}

// ================================================================== positions closed, emptied or sent away on aero.xyz
console.log('\n=== Positionen auf aero.xyz geschlossen, geleert, weggeschickt ===');
{
  const settingsNow = async () => JSON.parse((await storage()).einstellungen!) as { slots: { id: string; positionId: string; mode: string }[] };
  const slotOf = async (id: bigint) => (await settingsNow()).slots.find((slot) => slot.positionId === id.toString())!;
  const stateOf = async (slotId: string) => JSON.parse((await storage())[`position/${slotId}`] ?? '{}');
  const [closed, sent, emptied] = await Promise.all([slotOf(missedId), slotOf(zapId), slotOf(mintedId)]);
  for (const slot of [closed, sent, emptied]) {
    assert.ok(slot, 'Position in der App');
    await until(`kein offener Vorgang bei ${slot.id}`, async () => !(await stateOf(slot.id)).rebalance, 180);
  }
  // the narrow one could start a rebalance of its own meanwhile: switched off ("Aus" only reads, also that path)
  const emptiedCard = page.locator('section.position', { hasText: `#${mintedId}` });
  await emptiedCard.getByRole('button', { name: 'Aus', exact: true }).click();
  await until('Modus Aus', async () => (await slotOf(mintedId)).mode === 'aus', 10);
  const current = async (slot: { id: string }) => BigInt((await stateOf(slot.id)).tokenId);
  const closedId = await current(closed);
  const sentId = await current(sent);
  const emptiedId = await current(emptied);
  const slotsBefore = (await settingsNow()).slots.length;
  const cardsBefore = await page.locator('section.position').count();
  const gaugeBot = gauge.connect(bot) as Contract;
  const npmBot = d.npm.connect(bot) as Contract;
  const unstake = async (id: bigint) => {
    if (getAddress(await d.npm.ownerOf(id)) === gaugeAddress) await (await gaugeBot.withdraw(id)).wait();
  };
  const withdrawAll = async (id: bigint, burn: boolean) => {
    const calls = [
      npmBot.interface.encodeFunctionData('decreaseLiquidity', [
        { tokenId: id, liquidity: (await positionOf(id)).liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n },
      ]),
      npmBot.interface.encodeFunctionData('collect', [
        { tokenId: id, recipient: bot.address, amount0Max: 2n ** 128n - 1n, amount1Max: 2n ** 128n - 1n },
      ]),
    ];
    if (burn) calls.push(npmBot.interface.encodeFunctionData('burn', [id]));
    await (await npmBot.multicall(calls)).wait();
  };
  // closed on aero.xyz: unstaked, emptied and burned
  await unstake(closedId);
  await withdrawAll(closedId, true);
  await assert.rejects(d.npm.ownerOf(closedId), 'verbrannt');
  // sent to another wallet
  await unstake(sentId);
  await (await npmBot.transferFrom(bot.address, trader.address, sentId)).wait();
  // emptied, the empty position stays in the wallet
  await unstake(emptiedId);
  await withdrawAll(emptiedId, false);
  assert.equal((await positionOf(emptiedId)).liquidity, 0n);

  const closedCard = page.locator('section.position', { hasText: `#${closedId}` });
  await until('Hinweis „Nicht mehr da“', async () => (await closedCard.count()) === 1 && (await closedCard.innerText()).includes('Nicht mehr da'), 60);
  assert.ok((await closedCard.innerText()).includes('nimmt die App sie von selbst heraus'), await closedCard.innerText());
  // emptied is not "not readable": the card says why its value is zero
  const emptyCard = page.locator('section.position', { hasText: `#${emptiedId}` });
  await until('geleerte Position erklärt', async () => /Sie ist leer, deshalb ist ihr Wert 0 \$/.test((await emptyCard.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 60);
  // what is in none of them any more does not count as money in positions either
  await until('Summe ohne die drei', async () => {
    const total = Number(/([\d.]+,\d\d)/.exec(await page.locator('.pnl-total').innerText())![1]!.replace(/\./g, '').replace(',', '.'));
    const left = page.locator('section.position').filter({ hasNotText: 'Nicht mehr da' });
    const values = await left.locator('.position-worth > strong').allInnerTexts();
    const sum = values.reduce((all, text) => all + Number(/([\d.]+,\d\d)/.exec(text)![1]!.replace(/\./g, '').replace(',', '.')), 0);
    return values.length > 0 && Math.abs(total - sum) < 1;
  }, 60);
  // and none of the three earns, compounds or moves any more
  for (const id of [closedId, sentId, emptiedId]) {
    const card = page.locator('section.position', { hasText: `#${id}` });
    assert.equal(await card.locator('.position-stats, .pool-hint').count(), 0, `#${id}: nichts, was sie noch verdient`);
    assert.ok(!/Jetzt compounden|Jetzt neu aufstellen|Von selbst umziehen|gerade neu gelesen/.test(await card.innerText()), await card.innerText());
  }
  await shot('10-position-verschwunden');
  await until('alle drei entfernt', async () => (await settingsNow()).slots.length === slotsBefore - 3, 90);
  saved = await storage();
  for (const slot of [closed, sent, emptied]) assert.equal(saved[`position/${slot.id}`], undefined, `Daten von ${slot.id} gelöscht`);
  await until('Karten entfernt', async () => (await page.locator('section.position').count()) === cardsBefore - 3, 10);
  const removedNotes: string[] = (await page.evaluate(() => (window as any).__notifications)).filter((note: string) =>
    note.startsWith('🗑️ Entfernt · '),
  );
  const noteFor = (id: bigint) => removedNotes.find((note) => note.includes(`#${id}`)) ?? '';
  assert.ok(noteFor(closedId).includes(`Position #${closedId} gibt es auf Base nicht mehr`), removedNotes.join(' | '));
  assert.ok(noteFor(sentId).includes(`Position #${sentId} liegt nicht mehr in deiner Wallet`), removedNotes.join(' | '));
  assert.ok(noteFor(emptiedId).includes(`Position #${emptiedId} ist leer`), removedNotes.join(' | '));
  assert.ok(removedNotes.every((note) => note.includes('· Base: ') && note.includes('aus der App genommen')), removedNotes.join(' | '));
  // the first position is untouched and still managed
  assert.ok((await settingsNow()).slots.some((slot) => slot.positionId === firstId.toString()), 'erste Position bleibt');
  await gotoTab('Verlauf');
  const logText = await page.locator('section', { hasText: 'Protokoll' }).last().innerText();
  assert.ok(logText.includes(`#${closedId}`) && logText.includes('aus der App genommen'), 'Protokoll nennt die entfernte Position');
  assert.ok(!/pos-8453-/.test(logText), 'keine internen Kennungen im Protokoll');
  // their value history stays: listed as ended, counted in the total
  const ended = JSON.parse((await storage()).beendet ?? '[]') as { id: string; reason: string; stats?: { unit: string; samples: unknown[] } }[];
  for (const slot of [closed, sent, emptied]) {
    const entry = ended.find((each) => each.id === slot.id);
    assert.ok(entry, `${slot.id} unter den beendeten Positionen`);
    assert.ok(entry.stats?.samples.length, `${slot.id}: Werte aufbewahrt`);
    assert.equal(entry.stats?.unit, 'USD');
  }
  assert.match(ended.find((each) => each.id === closed.id)!.reason, /gibt es auf Base nicht mehr/);
  const endedCard = page.locator('section#beendet');
  const endedText = await endedCard.innerText();
  for (const id of [closedId, sentId, emptiedId]) assert.ok(endedText.includes(`#${id}`), `#${id} in „Beendete Positionen“: ${endedText}`);
  assert.match(endedText, /[+−]?\d+,\d+ \$ \([+−]?[\d,.]+ %\)/, endedText);
  if ((ended as { history?: unknown[] }[]).some((entry) => entry.history?.length)) {
    const historyText = await page.locator('section', { hasText: 'Rebalances und Compounds' }).first().innerText();
    assert.ok(historyText.includes('beendet'), 'Rebalances beendeter Positionen bleiben im Verlauf');
  }
  await shot('11-beendete-positionen');
  await gotoTab('Übersicht');
  await gotoTab('Positionen');
  const totalText = (await page.locator('section.pnl-card').textContent()) ?? '';
  assert.match(totalText, /dazu \d+ beendete/, totalText);
  assert.ok(!/(^|\s)[+−]0,00 \$/.test(totalText), `keine „+0,00 $“ bei kleinen Beträgen: ${totalText}`);
  await gotoTab('Positionen');
  ok(
    `Auf aero.xyz geschlossen (#${closedId}), an eine andere Wallet geschickt (#${sentId}) und geleert (#${emptiedId}): ` +
      'Hinweis an der Position, nach der Bestätigung von selbst aus der App entfernt, mit Benachrichtigung; ' +
      'ihr Ergebnis bleibt unter „Beendete Positionen“ und im Gewinn/Verlust aller Positionen',
  );
}

// ================================================================== a rebalance outside this app
console.log('\n=== Position außerhalb der App neu aufgestellt ===');
{
  // as a rebalance on another device does it: everything out, a new position of the same pool from it
  const endedBefore = JSON.parse((await storage()).beendet ?? '[]') as { id: string; tokenId?: string; reason: string; stats?: { samples: { t: number }[] } }[];
  const before = endedBefore.find((entry) => /ist leer/.test(entry.reason))!;
  const old = await d.npm.positions(BigInt(before.tokenId!));
  const at = Math.floor((await tick()) / 100) * 100;
  // about the same value as before (the last one recorded of the old position), half in each token
  const samples = before.stats!.samples as unknown as { t: number; v: number }[];
  const worth = samples[samples.length - 1]!.v;
  const half = amounts((worth / 2 / 3000).toFixed(6), (worth / 2).toFixed(2));
  const receipt = await (
    await (d.npm.connect(bot) as Contract).mint({
      token0: old.token0,
      token1: old.token1,
      tickSpacing: old.tickSpacing,
      tickLower: at - 1000,
      tickUpper: at + 1000,
      amount0Desired: half[0],
      amount1Desired: half[1],
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: bot.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  let anew = 0n;
  for (const log of receipt!.logs) {
    if (log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n) anew = BigInt(log.topics[3]!);
  }
  console.log(`  alte Position #${before.tokenId}: ${worth.toFixed(2)} $, neue #${anew}`);
  await gotoTab('DEXe');
  await page.getByPlaceholder('Nummer, z. B. 12345').fill(anew.toString());
  await page.getByRole('button', { name: 'Hinzufügen' }).click();
  await page.locator('.dialog', { hasText: `#${anew}` }).getByRole('button', { name: 'Übernehmen' }).click();
  await gotoTab('Positionen');
  const anewCard = page.locator('section.position', { hasText: `#${anew}` });
  await until(
    'Aufzeichnung fortgeführt',
    async () => !(JSON.parse((await storage()).beendet ?? '[]') as { tokenId?: string }[]).some((entry) => entry.tokenId === before.tokenId),
    60,
  );
  const state = JSON.parse((await storage())[`position/pos-8453-${anew}`]!) as { stats: { samples: { t: number }[] }; history: { elsewhere?: boolean; newTokenId: string }[] };
  assert.equal(state.stats.samples[0]!.t, before.stats!.samples[0]!.t, 'seit dem ersten Wert der alten Position');
  assert.ok(state.history.some((entry) => entry.elsewhere && entry.newTokenId === anew.toString()));
  await until('Ergebnis auf der Karte', async () => /über \d+ Rebalances? hinweg/.test(await resultText(anewCard)), 30);
  await shot('11a-ergebnis-fortgefuehrt');
  // taken out of the app again, it counts among the ended ones
  await anewCard.getByRole('button', { name: 'Entfernen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Entfernen' }).click();
  await until('entfernt', async () => (await anewCard.count()) === 0, 10);
  ok(`Außerhalb der App neu aufgestellt (#${before.tokenId} geleert, #${anew} angelegt): die neue Position führt Gewinn/Verlust und Verlauf der alten fort, nichts doppelt`);
}

// ================================================================== the open app reads again by itself
console.log('\n=== Live-Aktualisierung ===');
{
  await gotoTab('Übersicht');
  await page.locator('.home-account').click();
  await page.locator('.dialog label.switch', { hasText: 'Bot im Hintergrund' }).click();
  await until('Bot aus', async () => !(await page.evaluate(() => (window as any).__bot.enabled)), 10);
  // the menu says it at once, and the overview shows the switch while the bot is off
  await until('Menü sagt: aus', async () => /Aus: es wird nichts geprüft/.test(await page.locator('.dialog .bot-card').innerText()), 5);
  await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
  assert.match(await page.locator('.home-account').innerText(), /Bot ist aus/);
  assert.equal(await page.locator('main .bot-card').count(), 1, 'der Schalter steht auf der Übersicht');
  await gotoTab('Positionen');
  const stand = async () => /Stand (\d\d:\d\d:\d\d)/.exec((await page.locator('section.pnl-card').textContent()) ?? '')?.[1];
  const first = await stand();
  assert.ok(first, 'Stand der Daten im Reiter Positionen');
  // without the bot the app reads every 15 s while it is open
  await until('neu gelesen ohne Bot', async () => (await stand()) !== first, 25);
  // in the background it does not read (the bot is off); back on the screen it reads at once
  // (the reading just ended: the time shown is that of its end)
  await page.evaluate(() => (window as any).aeroApp.onPause());
  // (a search for positions that was under way comes to its end, a question every half second: that is no new reading)
  const posts = () => page.evaluate(() => (window as any).__posts as number);
  let postsPaused = await posts();
  const giveUp = Date.now() + 45_000;
  for (let quiet = 0; quiet < 3 && Date.now() < giveUp; ) {
    await sleep(1000);
    const now = await posts();
    quiet = now === postsPaused ? quiet + 1 : 0;
    postsPaused = now;
  }
  await sleep(17_000);
  assert.equal(await posts(), postsPaused, 'im Hintergrund keine Abfragen');
  const before = await stand();
  await page.evaluate(() => (window as any).aeroApp.onResume());
  await until('gleich nach dem Öffnen gelesen', async () => (await stand()) !== before, 8);
  await gotoTab('Übersicht');
  await page.locator('main label.switch', { hasText: 'Bot im Hintergrund' }).click();
  await until('Bot wieder an', async () => Boolean(await page.evaluate(() => (window as any).__bot.enabled)), 10);
  ok('Offene App liest die Positionen alle 15 s neu, auch ohne Bot; im Hintergrund nicht, beim Öffnen sofort');
}

// ================================================================== swap, better pool, new position from the finder
console.log('\n=== Tauschen, besserer Pool, Position aus dem Pool-Finder ===');
{
  const settingsNow = async () => JSON.parse((await storage()).einstellungen!) as { slots: { id: string; positionId: string; mode: string }[] };
  const authCount = async (title: string) => ((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === title).length;
  // rewards and fees are never folded away: on every position card and in the overview list
  await gotoTab('Positionen');
  const firstCard = page.locator('section.position', { hasText: `#${firstId}` }).first();
  await firstCard.waitFor();
  await until('Rewards sichtbar', async () => /Offene (AERO-Rewards|Gebühren)/.test(await firstCard.locator('.rewards-hero').innerText().catch(() => '')), 60);
  await gotoTab('Übersicht');
  assert.match(await page.locator('.open-total').innerText(), /Offene Erträge, noch nicht ausgezahlt/);
  ok('Rewards und Gebühren immer sichtbar: auf jeder Positionskarte, in der Kurzliste und als Summe auf der Übersicht');

  // swap in the wallet: USDC -> WETH in the pool with the best quote
  const card = page.locator('section.wallet-card');
  const wethBefore = (await d.weth.balanceOf(bot.address)) as bigint;
  const usdcBefore = (await d.usdc.balanceOf(bot.address)) as bigint;
  await gotoTab('Swap');
  // the wallet's button opens the tab "Swap" with the form in a card
  let dialog = page.locator('section.swap-card');
  await dialog.waitFor();
  assert.equal(await page.locator('nav.tabbar [aria-selected="true"]').getAttribute('aria-label'), 'Swap');
  const from = dialog.getByLabel('Von');
  const fromOptions = await from.locator('option').allInnerTexts();
  // the gas coin by itself: the way through WETH, its price and the least that comes out (swapped for real in lokaler-test.ts)
  await from.selectOption({ index: fromOptions.findIndex((option) => option.startsWith('ETH · ')) });
  await dialog.getByLabel('Betrag', { exact: true }).fill('0,1');
  const toOptions = async () => dialog.getByLabel('Zu').locator('option').allInnerTexts();
  await until('Ziel-Token für ETH', async () => (await toOptions()).includes('USDC'), 10);
  await dialog.getByLabel('Zu').selectOption({ label: 'USDC' });
  // the test chain's USDC is on no list of the app; GoPlus calls it a fake: said in the form, and it is not bought
  fakeTokens = true;
  await dialog.getByRole('button', { name: 'Tauschen', exact: true }).click();
  {
    const ask = page.locator('.dialog', { hasText: 'Tausch bestätigen' });
    await ask.waitFor();
    assert.match(await ask.locator('.token-unlisted').innerText(), /^⚠ USDC \(0x\S+\) steht in keiner Token-Liste der App: .+ Vergleiche vorher die Adresse\.$/);
    await until('Fälschung laut GoPlus', async () => /USDC ist laut GoPlus eine Fälschung\. Der echte Token: 0x833589fc/.test(await ask.locator('.token-safety').innerText()), 20);
    const asked = await authCount('Tausch bestätigen');
    await ask.getByRole('button', { name: 'Jetzt tauschen' }).click();
    await until('nicht gekauft', async () => /Die App kauft diesen Token nicht\./.test(await ask.innerText()), 10);
    assert.equal(await authCount('Tausch bestätigen'), asked, 'ohne Fingerabdruck/PIN, nichts gesendet');
    await shot('17b-token-falle');
    fakeTokens = false;
    assert.match((await ask.innerText()).replace(/[\u00a0\u202f]/g, ' '), /0,1 ETH tauschen \(≈ [\d.,]+ \$\)[\s\S]*Du bekommst etwa [\d.,]+ USDC \(≈ [\d.,]+ \$\), mindestens [\d.,]+/);
    await ask.getByRole('button', { name: 'Abbrechen' }).click();
    await ask.waitFor({ state: 'detached' });
  }
  await from.selectOption({ index: fromOptions.findIndex((option) => option.startsWith('USDC · ')) });
  await until('Ziel-Token für USDC', async () => (await toOptions()).includes('WETH'), 10);
  await dialog.getByLabel('Zu').selectOption({ label: 'WETH' });
  await dialog.getByLabel('Betrag', { exact: true }).fill('100000000');
  await dialog.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await dialog.getByText('So viel USDC hat die Wallet nicht').waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('2.500');
  await dialog.getByText('„2.500“ kann zweierlei heißen').waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('30');
  // the quote follows the typing: what comes out and the ways to choose from, the best one taken, before any tap
  const quoted = async () => (await dialog.locator('.swap-out.quoted').count()) === 1;
  await until('Kurs beim Tippen', quoted, 30);
  const quoteText = await dialog.innerText();
  assert.ok(quoteText.includes('bester Weg, automatisch') && quoteText.includes('Kurs') && /Mindestens\s+[\d,.]+ WETH ≈ [\d,.]+ \$/.test(quoteText), quoteText);
  assert.match(await dialog.locator('.swap-way.best.chosen').innerText(), /^Aero CL(50|100)\s*bester Weg\n0,0\d+\n(Gas [\d,.]+ \$ · )?geprobt$/, 'der beste Weg ist vorgewählt, an der Chain geprobt');
  assert.ok((await dialog.locator('.swap-way:not(.failed)').count()) >= 2, 'mehr als ein Weg zur Wahl');
  // what comes out in dollars too, and what the swap costs in value (pool fee, price impact)
  const outUsd = await dialog.locator('.swap-out-usd').innerText();
  // (the wallet values WETH from another pool of the test chain, whose price the earlier scenarios moved: no arbitrage)
  assert.match(outUsd, /^≈ \d+,\d\d \$ \([−+]?\d+(,\d+)? %\)$/, outUsd);
  const outDollars = Number(outUsd.slice(2).split(' ')[0]!.replace(',', '.'));
  assert.ok(outDollars > 25 && outDollars < 35, outUsd);
  assert.match(await dialog.locator('.swap-box.pay .swap-usd').innerText(), /^≈ 30,00 \$$/);
  await shot('18a-swap');
  // the choice of the token to buy: the wallet's tokens first, then the token list of the chain, with a search
  await dialog.getByRole('button', { name: 'Ziel-Token wählen' }).click();
  const picker = page.locator('.dialog.picker');
  await picker.waitFor();
  const pickerText = await picker.innerText();
  // (the headings of the sections are upper case by CSS, innerText too)
  for (const part of ['Token auf Base', 'Im Wallet und bekannt', 'Stablecoins', 'Krypto']) {
    assert.ok(pickerText.toLowerCase().includes(part.toLowerCase()), `Token-Auswahl: ${part}\n${pickerText.slice(0, 400)}`);
  }
  await shot('18b-token-auswahl');
  await picker.getByLabel('Token suchen').fill('weth');
  await until('Suche nach WETH', async () => (await picker.locator('.token-pick').first().getAttribute('aria-label')) === 'WETH wählen');
  await picker.locator('.token-pick').first().click();
  await picker.waitFor({ state: 'detached' });
  assert.equal(await dialog.getByLabel('Zu').inputValue(), wethAddress, 'WETH der Wallet gewählt');
  assert.equal(await dialog.getByLabel('Betrag', { exact: true }).inputValue(), '30', 'die Auswahl lässt das Formular stehen');
  // the pool that is not the best one, taken with a tap: its numbers stand there at once, nobody is asked again
  await until('Angebot nach der Auswahl', quoted, 30);
  const wayId = async (kind: string) => (await dialog.locator(`.swap-way${kind}`).getAttribute('data-id')) ?? '';
  const [id50, id100] = [`pool:aero:${(await pool50.pool.getAddress()).toLowerCase()}`, `pool:aero:${(await pool.getAddress()).toLowerCase()}`];
  const bestWay = await wayId('.best');
  assert.ok([id50, id100].includes(bestWay), bestWay);
  const otherWay = bestWay === id50 ? id100 : id50;
  const otherRow = dialog.locator(`.swap-way[data-id="${otherWay}"]`);
  assert.match((await otherRow.innerText()).replace(/[\u00a0\u202f]/g, ' '), /^Aero CL(50|100)\n0,0\d+\n(weniger als )?[\d.,]+ (\$|%) weniger/, 'was der andere Weg weniger bringt');
  const kyberAsked = () => apiCalls.filter((call) => call.url.startsWith('https://aggregator-api.kyberswap.com/')).length;
  const askedBefore = kyberAsked();
  const outText = () => dialog.locator('.swap-out').innerText();
  const bestOut = await outText();
  await otherRow.click();
  await until('anderer Weg gewählt', async () => (await quoted()) && (await wayId('.chosen')) === otherWay, 10);
  assert.ok(Number((await outText()).replace(',', '.')) < Number(bestOut.replace(',', '.')), `weniger als ${bestOut}: ${await outText()}`);
  assert.match(await dialog.innerText(), /Weg selbst gewählt/);
  assert.equal(await wayId('.best'), bestWay, 'der beste bleibt gekennzeichnet');
  assert.equal(kyberAsked(), askedBefore, 'nichts neu gefragt');
  await shot('18c-weg-selbst-gewaehlt');
  // another amount: the way chosen stays chosen
  await dialog.getByLabel('Betrag', { exact: true }).fill('31');
  await until('Angebot über 31 USDC', quoted, 30);
  assert.equal(await wayId('.chosen'), otherWay, 'die Wahl gilt auch für den nächsten Betrag');
  await dialog.getByLabel('Betrag', { exact: true }).fill('30');
  await until('Angebot über 30 USDC', quoted, 30);
  assert.equal(await wayId('.chosen'), otherWay);
  await dialog.getByRole('button', { name: 'Tauschen', exact: true }).click();
  const swapBox = page.locator('.dialog', { hasText: 'Tausch bestätigen' });
  await swapBox.waitFor();
  const swapText = await swapBox.innerText();
  assert.ok(swapText.includes('30 USDC tauschen (≈ 30,00 $)') && /Du bekommst etwa [\d,.]+ WETH \(≈ [\d,.]+ \$\), mindestens [\d,.]+ \(≈ [\d,.]+ \$\)/.test(swapText), swapText);
  assert.ok(/Gewählter Weg: direkt im Pool Aero CL(50|100) auf Base/.test(swapText) && !swapText.includes('Verglichen:'), swapText);
  await shot('18-tauschen');
  // meanwhile somebody else buys WETH in that pool: the last trial says no before anything is sent, and the other ways
  // stand there to go on with
  const otherSpacing = otherWay === id50 ? 50 : 100;
  const otherTick = Number((await (otherWay === id50 ? pool50.pool : pool).slot0()).tick);
  await moveTo(otherTick + (isWethToken0 ? 150 : -150), otherSpacing);
  await swapBox.getByRole('button', { name: 'Jetzt tauschen' }).click();
  const refusedBox = page.getByRole('dialog', { name: 'Der Tausch ging nicht' });
  await until('Fenster mit den anderen Wegen', async () => (await refusedBox.locator('.swap-way.chosen').count()) === 1, 60);
  assert.match((await refusedBox.locator('.swap-refused').innerText()).replace(/[\u00a0\u202f]/g, ' '), /^(Der Tausch würde gerade scheitern: .+|Es kämen jetzt nur [\d,]+ WETH in der Wallet an, weniger als das Minimum)\. Die App hat nichts gesendet, getauscht ist nichts und bezahlt auch nichts\.$/);
  assert.equal(await refusedBox.locator('.swap-way.chosen').getAttribute('data-id'), bestWay, 'der nächste Weg ist vorgewählt');
  assert.match(await refusedBox.locator(`.swap-way[data-id="${otherWay}"]`).innerText(), /⚠ eben gescheitert/);
  assert.match(await refusedBox.innerText(), /Bester Weg: direkt im Pool Aero CL(50|100) auf Base/);
  assert.equal((await d.usdc.balanceOf(bot.address)) as bigint, usdcBefore, 'nichts gesendet');
  assert.equal(await page.locator('.toast.going').count(), 0, 'keine Meldung bleibt stehen');
  await shot('18d-tausch-ging-nicht');
  await refusedBox.getByRole('button', { name: 'Jetzt tauschen' }).click();
  await until('getauscht', async () => ((await d.weth.balanceOf(bot.address)) as bigint) > wethBefore, 60);
  await moveTo(otherTick, otherSpacing);
  assert.equal((await d.usdc.balanceOf(bot.address)) as bigint, usdcBefore - usdc('30'), 'genau 30 USDC getauscht');
  const gotWeth = Number(((await d.weth.balanceOf(bot.address)) as bigint) - wethBefore) / 1e18;
  assert.ok(gotWeth > 0.005 && gotWeth < 0.02, `etwa 0,01 WETH für 30 USDC: ${gotWeth}`);
  assert.equal(await authCount('Tausch bestätigen'), 2, 'jeder Versuch mit Fingerabdruck/PIN');
  // the swap tab lists it under the form, the wallet card on the overview too
  await until('unter „Letzte Tausche“', async () => (await page.locator('section.recent-swaps').innerText().catch(() => '')).includes('30 USDC →'), 30);
  // the tokens stay chosen for the next one, the amount does not
  const inForm = async () => [
    (await dialog.getByLabel('Von', { exact: true }).locator('option:checked').innerText()).split(' ')[0],
    await dialog.getByLabel('Zu').inputValue(),
    await dialog.getByLabel('Betrag', { exact: true }).inputValue(),
    await dialog.getByLabel('Slippage').inputValue(),
  ];
  await until('Formular nach dem Tausch', async () => (await dialog.getByLabel('Betrag', { exact: true }).inputValue()) === '', 30);
  assert.deepEqual(await inForm(), ['USDC', wethAddress, '', '0.5']);
  assert.match(await dialog.innerText(), /bester Weg, automatisch/, 'die Wahl galt für diesen Tausch');
  // what is typed outlives a new reading of the balances (a bot or a payment changes them at any time): before, the form
  // went back to its first token and the amount typed next was meant for that one
  await dialog.getByLabel('Slippage').selectOption('1');
  await dialog.getByLabel('Betrag', { exact: true }).fill('12');
  await dialog.evaluate((card) => ((card as Element & { drawnBefore?: boolean }).drawnBefore = true));
  await (await d.deployer.sendTransaction({ to: bot.address, value: 1n })).wait();
  await gotoTab('Übersicht');
  await page.locator('.wallet-more').click();
  await until('Guthaben neu gelesen', async () => page.locator('.wallet-more').isEnabled(), 120);
  await gotoTab('Swap');
  assert.equal(await dialog.evaluate((card) => (card as Element & { drawnBefore?: boolean }).drawnBefore ?? false), false, 'das Formular ist neu gezeichnet');
  assert.deepEqual(await inForm(), ['USDC', wethAddress, '12', '1'], 'Token, Betrag und Slippage sind noch da');
  await until('neues Angebot für den Betrag', async () => (await dialog.locator('.swap-out.quoted').count()) === 1, 60);
  await dialog.getByLabel('Betrag', { exact: true }).fill('');
  await gotoTab('Übersicht');
  await until('im Wallet-Verlauf', async () => (await page.locator('.recent-card .wallet-tx').first().innerText().catch(() => '')).includes('30 USDC →'), 30);
  assert.ok(apiCalls.some((call) => call.url.startsWith('https://aggregator-api.kyberswap.com/base/api/v1/routes')), 'KyberSwap gefragt');
  assert.ok(apiCalls.some((call) => call.url.startsWith('https://api.paraswap.io/prices/')), 'Velora gefragt');
  ok(`Tauschen: 30 USDC gegen ${gotWeth.toFixed(5)} WETH, mit Dollarwert (${outUsd}), Mindestbetrag und Fingerabdruck/PIN; ETH ohne bekanntes WETH und zu viel werden abgelehnt; ohne Antwort von KyberSwap und Velora direkt im Pool`);
  ok('Wege: jeder an der Chain geprobt, der beste vorgewählt, ein anderer mit einem Tipp; ging er beim Bestätigen nicht mehr, wurde nichts gesendet, und die übrigen standen sofort zur Wahl');

  // the position card points to a pool of the same tokens that paid clearly more
  await gotoTab('Positionen');
  const hint = firstCard.locator('.pool-hint');
  await until('Hinweis besserer Pool', async () => (await hint.count()) === 1, 30);
  const hintText = (await hint.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.ok(hintText.includes('Besserer Pool für WETH/USDC') && hintText.includes('75 %') && hintText.includes('48 %'), hintText);
  await hint.scrollIntoViewIfNeeded().catch(() => undefined); // the card may be redrawn meanwhile
  await shot('19-besserer-pool');
  ok('Positionskarte: Hinweis auf einen besseren Pool derselben Token (Ø 30 Tage 75 % statt 48 %)');

  // open a position there: only USDC in, the app swaps the right part, mints and stakes
  const slotsBefore = (await settingsNow()).slots.length;
  // both pools at one price again (the trades above moved only one): else opening in the cheaper one shows a gain
  await moveTo(await tick(), 50);
  // meanwhile 500 USDC arrive from somewhere else: paid in, no profit of the wallet
  const worthNow = async () => parseWorth((await storage()).gesamtwertVerlauf);
  await until('Gesamtguthaben aufgezeichnet', async () => ((await worthNow())?.points.length ?? 0) >= 1, 60);
  const worthBefore = (await worthNow())!;
  await (await (d.usdc.connect(d.deployer) as Contract).mint(bot.address, usdc('500'))).wait();
  // WETH too, right after the app's own swap: what comes in now is not what the next swap brings (it stays out of the position)
  await (await (d.weth.connect(d.deployer) as Contract).mint(bot.address, weth('0.05'))).wait();
  const usdcStart = (await d.usdc.balanceOf(bot.address)) as bigint;
  const wethStart = (await d.weth.balanceOf(bot.address)) as bigint;
  const gasStart = await provider.getBalance(bot.address);
  await hint.getByRole('button', { name: 'Dort anlegen' }).click();
  dialog = page.locator('.dialog', { hasText: 'Position anlegen · WETH/USDC' });
  await dialog.getByText('Preis jetzt').waitFor({ timeout: 30_000 });
  assert.ok((await dialog.innerText()).includes('Pool CL50'), await dialog.innerText());
  // the test chain's own WETH and USDC carry famous names at addresses no list has: said with the addresses, before money goes in
  assert.match(await dialog.locator('.pool-unchecked').innerText(), /^⚠ (WETH|USDC) \(0x\S+\) und (WETH|USDC) \(0x\S+\) stehen in keiner Token-Liste der App: .+ Vergleiche vorher die Adresse\.$/);
  await dialog.locator('.field', { hasText: 'USDC (im Wallet' }).locator('input').fill('200');
  await dialog.getByRole('button', { name: '±10 %' }).click();
  // another token chosen for the payment and taken back: its amount goes with it, and nothing is swapped (until 2.3.0 the
  // app then paid with the first token of the list)
  const payWith = dialog.getByLabel('Mit Token bezahlen');
  if (!(await payWith.isVisible())) await dialog.locator('summary', { hasText: 'Mit einem anderen Token bezahlen' }).click();
  await payWith.selectOption({ index: 1 });
  await dialog.getByLabel('Betrag des anderen Tokens').fill('5');
  await payWith.selectOption('');
  assert.equal(await dialog.getByLabel('Betrag des anderen Tokens').inputValue(), '');
  await shot('20-position-anlegen');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const createBox = page.locator('.dialog', { hasText: 'Position anlegen?' });
  await createBox.waitFor({ timeout: 30_000 });
  const createText = await createBox.innerText();
  assert.ok(createText.includes('Range ±10 %') && createText.includes('Ins Verhältnis tauschen') && createText.includes('im Gauge staken'), createText);
  await shot('21-position-bestaetigen');
  await createBox.getByRole('button', { name: 'Jetzt anlegen' }).click();
  const newDialog = page.locator('.dialog', { hasText: 'Wie soll der Bot sie verwalten?' });
  await newDialog.waitFor({ timeout: 90_000 });
  await newDialog.locator('label.option', { hasText: 'Nur beobachten' }).click();
  await newDialog.getByRole('button', { name: 'Übernehmen' }).click();
  await until('Position in der App', async () => (await settingsNow()).slots.length === slotsBefore + 1, 10);
  const created = (await settingsNow()).slots.at(-1)!;
  assert.equal(created.mode, 'beobachten');
  const createdId = BigInt(created.positionId);
  assert.equal(getAddress(await d.npm.ownerOf(createdId)), getAddress(await pool50.gauge.getAddress()), 'gestakt im Gauge des CL50-Pools');
  const createdPos = await d.npm.positions(createdId);
  assert.equal(Number(createdPos.tickSpacing), 50);
  assert.ok((createdPos.liquidity as bigint) > 0n);
  const usdcUsed = Number(usdcStart - ((await d.usdc.balanceOf(bot.address)) as bigint)) / 1e6;
  const wethDiff = Number(((await d.weth.balanceOf(bot.address)) as bigint) - wethStart) / 1e18;
  assert.ok(usdcUsed > 199 && usdcUsed <= 200, `USDC eingesetzt: ${usdcUsed}`);
  assert.ok(Math.abs(wethDiff) * 3000 < 2, `WETH der Wallet kaum verändert (Rest < 1 %): ${wethDiff}`);
  assert.equal(await authCount('Position anlegen'), 1, 'neue Position mit Fingerabdruck/PIN');
  await gotoTab('Übersicht');
  // (the money paid in above may be noticed after it, and then stands on top)
  await until('Position im Wallet-Verlauf', async () => (await page.locator('.recent-card .wallet-tx', { hasText: `Position #${createdId} WETH/USDC angelegt` }).count()) === 1, 30);
  // its record begins with what it took out of the wallet, so opening it shows as the small loss it is
  const record = JSON.parse((await storage())[`position/${(created as { id: string }).id}`]!).stats as Stats;
  const ethPrice = 1.0001 ** ((await tick()) * (BigInt(await token0.getAddress()) === BigInt(wethAddress) ? 1 : -1)) * 1e12;
  const gasUsd = (Number(gasStart - (await provider.getBalance(bot.address))) / 1e18) * ethPrice;
  const tookOut = usdcUsed - wethDiff * ethPrice + gasUsd;
  console.log(`  aus der Wallet: ${tookOut.toFixed(2)} $ (davon Gas ${gasUsd.toFixed(2)} $), Aufzeichnung ${record.samples[0]!.v.toFixed(2)} $`);
  assert.ok(record.opened && Math.abs(record.samples[0]!.v - tookOut) < 1, `Einsatz ${record.samples[0]!.v} statt ${tookOut}`);
  const openingResult = positionResult(record, Date.now())!.pnl.find((entry) => entry.key === 'gesamt')!.amount;
  assert.ok(openingResult < -gasUsd + 0.5 && openingResult > -gasUsd - 3, `Ergebnis gleich nach dem Anlegen: ${openingResult}`);
  // the whole wallet: the 500 USDC were paid in, only the costs of the way count
  let worthAfter = worthBefore;
  await until(
    'Gesamtguthaben danach',
    async () => {
      worthAfter = (await worthNow()) ?? worthBefore;
      return worthAfter.look.positions[(created as { id: string }).id] !== undefined;
    },
    60,
  );
  const [, value0, gain0] = worthBefore.points.at(-1)!;
  const [, value1, gain1] = worthAfter.points.at(-1)!;
  console.log(`  Anlegen: ${openingResult.toFixed(2)} $; Gesamtguthaben ${value0} → ${value1}, davon Gewinn/Verlust ${(gain1 - gain0).toFixed(2)} $`);
  // (the wallet holds 10,000 ETH: its price moves by some hundred dollars between two looks, that is profit or loss)
  assert.ok(Math.abs(value1 - value0 - (gain1 - gain0) - 500 - 0.05 * ethPrice) < 10, 'eingezahltes Geld ist kein Gewinn');
  assert.match((await card.innerText()).replace(/[\u00a0\u202f]/g, ' '), /(Eingezahlt|Ausgezahlt) in dieser Zeit: [\d.]+,\d\d \$\. Das zählt nicht als (Gewinn|Verlust)\./);
  await card.scrollIntoViewIfNeeded().catch(() => undefined);
  await shot('22-wallet-verlauf');
  ok(`Position aus dem Hinweis angelegt: #${createdId} im CL50-Pool mit 200 USDC (davon ein Teil getauscht), ±10 %, gestakt, im Bot (nur beobachten)`);

  // from the pool finder: every pool the bot can manage has „Im Bot anlegen“
  await gotoTab('Pools');
  const finder = page.locator('section.pool-finder');
  await finder.getByRole('group', { name: 'Kategorie' }).getByRole('button', { name: 'Alle', exact: true }).click();
  await finder.getByLabel('Pools suchen').fill('weth usdc');
  // the list is filtered 250 ms after typing and then replaced: tap only after that, or the tap hits the old list
  // the two Aero pools of the pair (the old Aerodrome pool is not shown, see above)
  await until('gefiltert', async () => (await finder.locator('li.pool').count()) === 2, 10);
  const ethRow = finder.locator('li.pool', { hasText: 'CL100' }).first();
  await ethRow.getByRole('button', { name: 'Im Bot anlegen' }).click();
  dialog = page.locator('.dialog', { hasText: 'Position anlegen · WETH/USDC' });
  await dialog.getByText('Preis jetzt').waitFor({ timeout: 60_000 }).catch(async (error: Error) => {
    await shot('fehler-finder-anlegen');
    console.log(await page.locator('.dialog').allInnerTexts().catch(() => []));
    throw error;
  });
  assert.ok((await dialog.innerText()).includes('Pool CL100'), await dialog.innerText());
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await finder.getByLabel('Pools suchen').fill('');
  await until('alle Pools', async () => (await finder.locator('li.pool').count()) === 7, 10); // ALL_POOLS of the pool finder block
  assert.equal(await finder.locator('li.pool', { hasText: 'Arbitrum' }).getByRole('button', { name: 'Im Bot anlegen' }).count(), 1, 'Uniswap auf Arbitrum auch');
  ok('Pool-Finder: „Im Bot anlegen“ an Bot-fähigen Pools öffnet den Dialog für genau diesen Pool');

  // a coin that only calls itself a dollar (Lydia USAD, at its real address on Base): said on the card of its pool, in the
  // form before money goes in, and before it is bought; everything else goes on
  {
    const USAD = getAddress('0x3d66e6fe9a3cf698db5af3d70830b299c9235151');
    const model = await (await deploy(d.deployer, 'Mocks', ['Lydia USAD', 'USAD', 18], {}, 'TestToken')).getAddress();
    await provider.send('anvil_setCode', [USAD, await provider.getCode(model)]);
    for (const slot of [3, 4, 5]) await provider.send('anvil_setStorageAt', [USAD, toBeHex(slot, 32), await provider.getStorage(model, slot)]);
    const usad = new Contract(USAD, d.weth.interface, d.deployer);
    await (await usad.mint(lp.address, weth('20000'))).wait();
    const first = BigInt(USAD) < BigInt(usdcAddress);
    const pair: [Contract, Contract] = first ? [usad, d.usdc] : [d.usdc, usad];
    const raw = first ? 1e-12 : 1e12;
    await (await d.factory['createPool(address,address,int24,uint160)'](await pair[0].getAddress(), await pair[1].getAddress(), 50, BigInt(Math.floor(Math.sqrt(raw) * 2 ** 48)) * 2n ** 48n)).wait();
    const middle = Math.floor(Math.log(raw) / Math.log(1.0001) / 50) * 50;
    await mint(lp, pair, 50, middle - 1000, middle + 1000, first ? [weth('20000'), usdc('20000')] : [usdc('20000'), weth('20000')]);
    const said = 'USAD nennt sich Dollar, aber niemand Bekanntes steht dafür ein: Der Coin kann wertlos sein.';
    const yieldCalls = async () => Number(await page.evaluate(() => localStorage.getItem('__yieldCalls') ?? '0'));
    const before = await yieldCalls();
    await page.evaluate((tokens) => localStorage.setItem('__falseDollar', tokens), JSON.stringify([USAD, usdcAddress]));
    await refreshFinder(finder);
    const row = finder.locator('li.pool', { hasText: 'USAD/USDC' });
    await until('Pool mit USAD im Finder', async () => (await yieldCalls()) === before + 1 && (await row.count()) === 1, 30);
    assert.equal(await row.locator('.pool-false-dollar').innerText(), said);
    assert.equal(await finder.locator('.pool-false-dollar').count(), 1, 'nur an diesem Pool');
    await showClosed(true);
    const toggle = row.locator('.head-toggle');
    if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
    assert.equal(await row.locator('.pool-false-dollar').isVisible(), true, 'auch an der zugeklappten Zeile');
    await scrollTo(row);
    await shot('22b-kein-dollar-karte');
    await toggle.click();
    await showClosed(false);
    await row.getByRole('button', { name: 'Im Bot anlegen' }).click();
    dialog = page.locator('.dialog', { hasText: 'Position anlegen · USAD/USDC' });
    await dialog.getByText('Preis jetzt').waitFor({ timeout: 60_000 });
    assert.equal(await dialog.locator('.pool-false-dollar').innerText(), `⚠ ${said}`);
    // (USAD itself the app knows: only the test chain's USDC stands in no list)
    assert.match(await dialog.locator('.pool-unchecked').innerText(), /^⚠ USDC \(0x\S+\) steht in keiner Token-Liste der App/);
    await shot('22c-kein-dollar-anlegen');
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await page.evaluate(() => localStorage.removeItem('__falseDollar'));
    await refreshFinder(finder);
    await until('ohne den Pool mit USAD', async () => (await yieldCalls()) === before + 2 && (await row.count()) === 0, 30);

    // bought in the wallet: before the amount is confirmed, and again in the question itself
    await gotoTab('Swap');
    const form = page.locator('section.swap-card');
    const pick = async (symbol: string, search: string) => {
      await form.getByRole('button', { name: 'Ziel-Token wählen' }).click();
      const list = page.locator('.dialog.picker');
      await list.getByLabel('Token suchen').fill(search);
      await until(`Suche nach ${symbol}`, async () => (await list.locator('.token-pick').first().getAttribute('aria-label')) === `${symbol} wählen`);
      await list.locator('.token-pick').first().click();
      await list.waitFor({ state: 'detached' });
    };
    const chosen = await form.getByLabel('Zu').inputValue();
    await pick('USAD', 'lydia');
    await form.getByLabel('Betrag', { exact: true }).fill('5');
    await until('Angebot für USAD', async () => (await form.locator('.swap-out.quoted').count()) === 1, 60);
    assert.equal(await form.locator('.token-false-dollar').innerText(), `⚠ ${said}`);
    assert.equal(await form.locator('.token-unlisted').count(), 0, 'in der Liste steht er ja');
    await scrollTo(form.locator('.token-false-dollar'));
    await shot('22d-kein-dollar-tausch');
    await form.getByRole('button', { name: 'Tauschen', exact: true }).click();
    const ask = page.locator('.dialog', { hasText: 'Tausch bestätigen' });
    await ask.waitFor();
    assert.equal(await ask.locator('.token-false-dollar').innerText(), `⚠ ${said}`);
    await ask.getByRole('button', { name: 'Abbrechen' }).click();
    await ask.waitFor({ state: 'detached' });
    await form.getByLabel('Betrag', { exact: true }).fill('');
    await pick('WETH', 'weth');
    assert.equal(await form.getByLabel('Zu').inputValue(), chosen, 'wieder WETH');
    await gotoTab('Pools');
  }
  ok('Coin, der sich nur Dollar nennt (USAD): Hinweis an der Zeile des Pools (auch zugeklappt), beim Anlegen und vor dem Kauf');

  // DEXe: the gauges of Aero as the pool finder read them (1.33.0): how many, AERO of a day, the best APR ±1.5 %
  await gotoTab('DEXe');
  await page.locator('.dex-picker').getByRole('button', { name: 'Aero', exact: true }).click();
  {
    const farms = page.locator('section.dex-farms');
    await until('Gauges im Reiter DEXe', async () => (await farms.locator('.dex-farm-stats').count()) === 1, 20);
    const farmText = (await farms.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(farmText, /Pools mit Gauge \(AERO\)/i, farmText);
    const shown = Number(/POOLS\s+(\d+)/i.exec(farmText)?.[1]);
    assert.ok(shown >= 3, `Zahl der Pools: ${farmText}`);
    assert.match(farmText, /AERO am Tag\s+≈/i, farmText);
    const best = farms.locator('li.dex-farm');
    assert.ok((await best.count()) >= 1, `beste Pools: ${farmText}`);
    // sorted by the APR of a new position ±1.5 %
    const aprs = (await best.locator('.range-cell:nth-child(2) dd').allInnerTexts()).map((value) => Number(value.replace(/[^\d,]/g, '').replace(',', '.')));
    assert.deepEqual(aprs, [...aprs].sort((a, b) => b - a), `absteigend: ${aprs.join(', ')}`);
    await shot('22a-dexe-aero-gauges');
    // "Anlegen" opens the dialog for that pool
    const pair = await best.first().locator('.dex-farm-name strong').innerText();
    await best.first().getByRole('button', { name: 'Anlegen' }).click();
    const create = page.locator('.dialog', { hasText: `Position anlegen · ${pair}` });
    await create.getByText('Preis jetzt').waitFor({ timeout: 60_000 });
    await create.getByRole('button', { name: 'Abbrechen' }).click();
  }
  ok('DEXe: Karte „Pools mit Gauge (AERO)“ mit Zahl der Pools, AERO am Tag und den besten Pools nach APR ±1,5 %; „Anlegen“ öffnet den Dialog des Pools');
  // PancakeSwap V3 next to Uniswap V3
  await page.locator('.dex-picker').getByRole('button', { name: 'PancakeSwap V3' }).click();
  await until('PancakeSwap', async () => (await text()).includes('pancake.xyz'), 10);
  // 1.31.0: the CAKE farm of the MasterChef V3 (BNB Chain); the card names it, a farmed position keeps its fees
  for (const part of ['CAKE-Rewards in der Farm', 'Gebühren auch in der Farm', 'Farmen auf BNB Chain', 'MasterChef V3', 'behält PancakeSwap einen Teil']) {
    assert.ok((await text()).includes(part), `PancakeSwap-Karte nennt „${part}“`);
  }
  // the test chain has no BNB Chain: the farms card says where its numbers come from
  assert.match(await page.locator('section.dex-farms').innerText(), /CAKE-Farmen[\s\S]*Pool-Finder/i);
  await shot('23-dexe-pancakeswap');
  await page.locator('.dex-picker').getByRole('button', { name: 'SushiSwap V3' }).click();
  await until('SushiSwap', async () => (await text()).includes('www.sushi.com'), 10);
  await page.locator('.dex-picker').getByRole('button', { name: 'Uniswap V4' }).click();
  await until('Uniswap V4', async () => (await text()).includes('Pools ohne Hook'), 10);
  assert.ok((await text()).includes('nimmt er mehr als 3 %, tauscht sie dort nicht'), await text());
  assert.ok((await text()).includes('Permit2') && (await text()).includes('Vorhandene Uniswap V4-Position hinzufügen'), await text());
  await shot('23b-dexe-uniswap-v4');
  // Fables (1.34.0): Uniswap V4 pools with its hook on the Robinhood Chain, FABLES when staked
  await page.locator('.dex-picker').getByRole('button', { name: 'Fables', exact: true }).click();
  await until('Fables', async () => (await text()).includes('www.fables.fi'), 10);
  for (const part of ['FABLES-Rewards beim Staken', 'Keine NFTs (Anteile)', 'Robinhood Chain', 'Fee Credits', 'Pools mit ETH (z. B. ETH/USDG) gehen ab 1.41.0']) {
    assert.ok((await text()).includes(part), `Fables-Karte nennt „${part}“`);
  }
  await shot('23d-dexe-fables');
  // Nest (1.36.0): Algebra Integral pools on HyperEVM, NEST for the wallet while in range, counted by Nest's server
  await page.locator('.dex-picker').getByRole('button', { name: 'Nest', exact: true }).click();
  await until('Nest', async () => (await text()).includes('app.usenest.xyz'), 10);
  for (const part of ['NEST-Rewards ohne Staken', 'Gebühren an die Voter', 'HyperEVM', 'für die ganze Wallet', 'Server von Nest']) {
    assert.ok((await text()).includes(part), `Nest-Karte nennt „${part}“`);
  }
  await shot('23e-dexe-nest');
  // KittenSwap (1.37.0): Algebra Integral on HyperEVM like Thena, KITTEN in the farm, quotes through the own quoter
  await page.locator('.dex-picker').getByRole('button', { name: 'KittenSwap', exact: true }).click();
  await until('KittenSwap', async () => (await text()).includes('app.kittenswap.finance'), 10);
  for (const part of ['KITTEN-Rewards in der Farm', 'Gebühren-Pools ohne Farm', 'HyperEVM', 'WHYPE/USDC', 'simulierten Aufruf']) {
    assert.ok((await text()).includes(part), `KittenSwap-Karte nennt „${part}“`);
  }
  await shot('23f-dexe-kittenswap');
  // Hybra (1.38.0): Slipstream pools with Blackhole's gauges on HyperEVM, HYBR (as rHYBR, redeemed) when staked
  await page.locator('.dex-picker').getByRole('button', { name: 'Hybra', exact: true }).click();
  await until('Hybra', async () => (await text()).includes('www.hybra.finance'), 10);
  for (const part of ['HYBR-Rewards beim Staken', 'Gebühren an die Voter', 'Pools nach Tick-Spacing', 'HyperEVM', 'rHYBR', '80 %']) {
    assert.ok((await text()).includes(part), `Hybra-Karte nennt „${part}“`);
  }
  await shot('23g-dexe-hybra');
  // Supernova (1.39.0): Algebra Integral on Ethereum like Blackhole, NOVA in the farm, swapped over an aggregator
  // when that gives more than Supernova's own pool
  await page.locator('.dex-picker').getByRole('button', { name: 'Supernova', exact: true }).click();
  await until('Supernova', async () => (await text()).includes('supernova.xyz'), 10);
  for (const part of ['NOVA-Rewards in der Farm', 'Gebühren an die Voter', 'Pools nach Tick-Spacing', 'Ethereum', 'KyberSwap bzw. Velora']) {
    assert.ok((await text()).includes(part), `Supernova-Karte nennt „${part}“`);
  }
  await shot('23h-dexe-supernova');
  // Alandale (1.40.0): built like Nest on the Robinhood Chain, LUTE for the whole wallet from Alandale's server
  await page.locator('.dex-picker').getByRole('button', { name: 'Alandale', exact: true }).click();
  await until('Alandale', async () => (await text()).includes('app.alandale.xyz'), 10);
  for (const part of ['LUTE-Rewards ohne Staken', 'Gebühren an die Voter', 'Dynamische Gebühr', 'Robinhood Chain', 'ganze Wallet']) {
    assert.ok((await text()).includes(part), `Alandale-Karte nennt „${part}“`);
  }
  await shot('23i-dexe-alandale');
  // Agni on Mantle (2.3.3), and the first Aerodrome and Velodrome: their pools go on, their gauges pay nothing any more
  await page.locator('.dex-picker').getByRole('button', { name: 'Agni', exact: true }).click();
  await until('Agni', async () => (await text()).includes('agni.finance'), 10);
  for (const part of ['Mantle', 'Kopie von PancakeSwap V3', '32 bis 34 %', 'fragt dich der Browser der App erst']) assert.ok((await text()).includes(part), `Agni-Karte nennt „${part}“`);
  await shot('23j-dexe-agni');
  for (const [name, host, chains, picture] of [['Aerodrome (alt)', 'aerodrome.finance', ['Base'], '23k-dexe-aerodrome-alt'], ['Velodrome (alt)', 'velodrome.finance', ['OP Mainnet', 'Ink', 'Unichain'], '23l-dexe-velodrome-alt']] as const) {
    await page.locator('.dex-picker').getByRole('button', { name, exact: true }).click();
    await until(name, async () => (await page.locator('.dex-detail').innerText()).includes(host), 10);
    const card = (await text()).replace(/[\u00a0\u202f]/g, ' ');
    for (const part of ['Keine AERO-Rewards mehr', 'Alle Gebühren an die Liquidität', 'seit dem 22.10.2026 nichts', 'zweimal in den Händen von Betrügern', `Vorhandene ${name}-Position hinzufügen`, 'verdient da nichts mehr', ...chains]) {
      assert.ok(card.includes(part), `${name}: „${part}“`);
    }
    assert.equal(card.includes('gestakte'), false, 'nichts zu staken');
    await shot(picture);
  }
  // Algebra DEXes (one pool per pair, dynamic fee)
  await page.locator('.dex-picker').getByRole('button', { name: 'Camelot V3' }).click();
  await until('Camelot', async () => (await text()).includes('app.camelot.exchange') && (await text()).includes('Algebra'), 10);
  assert.ok((await text()).includes('Arbitrum'), 'Camelot auf Arbitrum');
  await page.locator('.dex-picker').getByRole('button', { name: 'QuickSwap V3' }).click();
  await until('QuickSwap', async () => (await text()).includes('quickswap.exchange') && (await text()).includes('Polygon'), 10);
  await shot('23c-dexe-quickswap');
  await page.locator('.dex-picker').getByRole('button', { name: 'Uniswap V3' }).click();
  await until('Uniswap', async () => (await text()).includes('app.uniswap.org') && !(await text()).includes('Pools ohne Hook'), 10);
  ok('Reiter DEXe: Uniswap V3 und V4, Fables, PancakeSwap V3 (mit CAKE-Farm), SushiSwap V3, Agni, das alte Aerodrome und Velodrome, QuickSwap V3 und Camelot V3 zur Auswahl');
}

// ================================================================== bridge with Relay (played)
console.log('\n=== Bridge (Relay, gespielt) ===');
{
  relayDown.delete('/chains');
  await gotoTab('Swap');
  await page.locator('.swap-modes').getByRole('button', { name: 'Bridge' }).click();
  const fromChain = page.getByLabel('Von Chain');
  await fromChain.waitFor({ timeout: 30_000 });
  ok('Bridge: Relay war beim ersten Öffnen weg, die Chains kommen von selbst nach');
  // 1 January 2027: Relay had switched most chains off. The page names them instead of only leaving them out
  {
    const note = page.locator('section.relay-off');
    await note.waitFor();
    const words = (await note.innerText()).replace(/\s+/g, ' ');
    assert.match(words, /^Relay hat gerade 3 Chains abgeschaltet: .*Base/);
    assert.match(words, /Warte mit der Bridge lieber/);
    const base = fromChain.locator('option', { hasText: 'Base (bei Relay gerade aus)' });
    assert.equal(await base.isDisabled(), true);
    await note.scrollIntoViewIfNeeded();
    await shot('27a-bridge-relay-aus');
    await note.getByRole('button', { name: 'Jetzt nachsehen' }).click();
    await until('noch aus', async () => /Bei Relay sind noch 3 Chains aus/.test((await page.locator('.toasts').innerText()).replace(/\s+/g, ' ')), 10);
    relayOff.clear();
    await note.getByRole('button', { name: 'Jetzt nachsehen' }).click();
    await until('alle Chains wieder an', async () => (await note.count()) === 0 && (await fromChain.locator('option[value="8453"]:not([disabled])').count()) === 1, 10);
    ok('Bridge: abgeschaltete Chains stehen mit Namen da und lassen sich nicht wählen; „Jetzt nachsehen“ bringt sie zurück');
  }
  await fromChain.selectOption('8453');
  await until('USDC zum Senden', async () => (await page.getByLabel('Token senden').locator(`option[value="${usdcAddress}"]`).count()) === 1, 30);
  await page.getByLabel('Token senden').selectOption(usdcAddress);
  await page.getByLabel('Nach Chain').selectOption('42161');
  await page.getByLabel('Token erhalten').selectOption('0x0000000000000000000000000000000000000000');
  // to somebody else: named, and an address that only looks like one money went to before is an alarm here too
  {
    const receiver = new Wallet(KEYS[6]!).address;
    const card = page.locator('section.bridge-card');
    const field = card.getByLabel('Empfänger');
    await card.locator('details.bridge-more summary').click();
    await field.fill(`${receiver.slice(0, 6).toLowerCase()}${'0'.repeat(32)}${receiver.slice(-4).toLowerCase()}`);
    await field.press('Tab');
    await card.getByText('Vorsicht: Diese Adresse sieht fast aus wie').waitFor();
    assert.match(await card.locator('.bridge-destination').innerText(), /^Geht an 0x.+, nicht an deine Wallet\.$/);
    await shot('27b-bridge-doppelgaenger');
    await field.fill(receiver);
    await field.press('Tab');
    await card.getByText(/-mal (dorthin )?gesendet/).waitFor();
    await field.fill('');
    await field.press('Tab');
    await until('wieder die eigene Wallet', async () => (await card.locator('.bridge-destination').count()) === 0);
    await card.getByLabel('Betrag', { exact: true }).fill('1.500');
    await page.getByRole('button', { name: 'Angebot holen' }).click();
    await card.getByText('„1.500“ kann zweierlei heißen').waitFor();
  }
  await page.getByLabel('Betrag', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Angebot holen' }).click();
  const offer = page.locator('section.bridge-plan');
  await offer.waitFor({ timeout: 30_000 });
  const offerText = await offer.innerText();
  assert.ok(/5 USDC auf Base/.test(offerText) && /etwa 0,00349\d* ETH auf Arbitrum/.test(offerText) && offerText.includes('2 Transaktionen (Freigabe, Einzahlung)'), offerText);
  // what arrives, in dollars as Relay values it
  assert.match(await page.locator('.bridge-side-head strong').innerText(), /^≈ 0,00349\d* ETH · 4,96 \$$/);
  const quoteCall = apiCalls.findLast((call) => call.url.endsWith('/quote/v2'))!;
  const quoteBody = JSON.parse(quoteCall.body);
  assert.equal(quoteBody.user.toLowerCase(), bot.address.toLowerCase());
  assert.equal(quoteBody.recipient.toLowerCase(), bot.address.toLowerCase(), 'an die eigene Adresse');
  assert.equal(String(quoteBody.amount), '5000000');
  assert.equal(String(quoteBody.destinationChainId), '42161');
  await shot('24-bridge-angebot');
  await offer.getByRole('button', { name: 'Jetzt senden' }).click();
  await until('Freigabe für Relay', async () => ((await d.usdc.allowance(bot.address, RELAY_DEPOSIT)) as bigint) === usdc('5'), 60);
  await until('angekommen', async () => (await text()).includes('Angekommen'), 60);
  // Relay said "pending" first: the app waited, on the phone's timer (the page's own is throttled in the background)
  assert.ok((await page.evaluate(() => (window as any).__timers)) > 0, 'Warten über den Timer des Handys');
  assert.equal(((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === 'Bridge bestätigen').length, 1, 'Bridge mit Fingerabdruck/PIN');
  await shot('25-bridge-angekommen');
  ok('Bridge: Angebot von Relay geprüft (Token, Betrag, Empfänger, Freigabe nur für den Einzahlungsvertrag), Freigabe genau 5 USDC und Einzahlung gesendet, Status „Angekommen“');
}

console.log('\n=== Bridge: Relay-API-Schlüssel wird beim Speichern geprüft ===');
{
  const savedKey = async () => (JSON.parse((await storage()).einstellungen!) as { relayApiKey?: string }).relayApiKey;
  const openKey = async () => {
    await gotoTab('Einstellungen');
    await page.getByRole('button', { name: 'Bridge einstellen' }).click();
    await page.locator('.dialog').waitFor();
  };
  const dialog = page.locator('.dialog');
  const field = dialog.getByLabel('Relay-API-Schlüssel');
  const state = dialog.locator('.relay-key-state');
  const save = () => dialog.getByRole('button', { name: 'Speichern' }).click();
  const toastsGone = () => until('Meldungen weg', async () => (await page.locator('.toasts > *').count()) === 0, 20);
  assert.equal(await savedKey(), undefined);
  await openKey();
  // what is pasted can be read (an id or a name copied instead of the key shows at once)
  assert.equal(await field.getAttribute('type'), 'text');
  await save();
  await state.getByText('Bitte erst den Schlüssel einfügen.').waitFor();
  // the texts next to the key in Relay's dashboard are told apart without asking Relay
  const before = apiCalls.length;
  await field.fill('app_id_0123456789abcdef');
  await save();
  await state.getByText(/nur eine Kennung/).waitFor();
  await field.fill('0b1c...e9f0');
  await save();
  await state.getByText(/nur die gekürzte Anzeige/).waitFor();
  assert.equal(apiCalls.slice(before).filter((call) => call.url.includes('relay.link')).length, 0);
  // a key Relay does not know is not saved
  await field.fill('ein-falscher-schluessel');
  await save();
  await state.getByText(/^Nicht gespeichert: Relay kennt diesen Schlüssel nicht\. Kopier ihn/).waitFor({ timeout: 30_000 });
  assert.equal(await savedKey(), undefined);
  await toastsGone();
  await shot('25a-relay-schluessel-falsch');
  await field.fill(` ${relayKey}\n`);
  await save();
  await page.getByText('Gespeichert: Relay nimmt den Schlüssel an.').waitFor({ timeout: 30_000 });
  assert.equal(await savedKey(), relayKey, 'ohne Leerzeichen');
  assert.equal(await dialog.count(), 0);
  assert.match(await page.getByRole('button', { name: 'Bridge einstellen' }).innerText(), /API-Schlüssel gespeichert/);
  // opened again: the saved key by its end, and whether Relay still takes it
  await openKey();
  await state.getByText(`Gespeichert: ein Schlüssel mit ${relayKey.length} Zeichen, Ende „e9f0“. Relay nimmt ihn an.`).waitFor({ timeout: 30_000 });
  assert.equal(await field.inputValue(), '', 'der Schlüssel selbst steht nirgends');
  await toastsGone();
  await shot('25b-relay-schluessel-gespeichert');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();

  // with the key the offers come from /quote/v3: read the same way, with Relay's fee in the details
  const ask = async () => {
    await gotoTab('Swap');
    await page.locator('.swap-modes').getByRole('button', { name: 'Bridge' }).click();
    await page.getByLabel('Betrag', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Angebot holen' }).click();
    await page.locator('section.bridge-plan').waitFor({ timeout: 30_000 });
    return page.locator('section.bridge-plan').innerText();
  };
  let calls = apiCalls.length;
  const offer = await ask();
  assert.ok(/5 USDC auf Base/.test(offer) && /etwa 0,00349\d* ETH auf Arbitrum/.test(offer), offer);
  // (below one dollar two digits that count: a small fee is never "0,00 $")
  assert.match(offer, /Relay-Gebühr: 0,024\s\$/);
  assert.deepEqual(apiCalls.slice(calls).filter((call) => call.url.includes('/quote/')).map((call) => [new URL(call.url).pathname, call.headers['x-api-key']]), [['/quote/v3', relayKey]]);
  assert.equal(await page.locator('section.relay-key-notice').count(), 0, 'mit gültigem Schlüssel kein Hinweis');

  // the key is switched off at Relay: the bridge goes on without it and says what is wrong
  relayKey = 'ein-anderer-schluessel';
  calls = apiCalls.length;
  await page.getByLabel('Betrag', { exact: true }).fill('4');
  const without = await ask();
  assert.match(without, /5 USDC auf Base/);
  assert.deepEqual(apiCalls.slice(calls).filter((call) => call.url.includes('/quote/')).map((call) => [new URL(call.url).pathname, 'x-api-key' in call.headers]), [['/quote/v3', true], ['/quote/v2', false]]);
  const notice = page.locator('section.relay-key-notice');
  assert.match(await notice.innerText(), /Relay kennt deinen gespeicherten API-Schlüssel nicht\. Kopier ihn[\s\S]*Bis dahin fragt die App ohne ihn/);
  await shot('25c-relay-schluessel-abgelehnt');
  await notice.getByRole('button', { name: 'Schlüssel neu eintragen' }).click();
  await state.getByText(/Ende „e9f0“\. Relay kennt ihn nicht\./).waitFor({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Schlüssel löschen' }).click();
  await page.getByText('Relay-Schlüssel gelöscht.').waitFor();
  assert.equal(await savedKey(), undefined);
  ok('Relay-Schlüssel: Kennung und gekürzte Anzeige erkannt, falscher Schlüssel nicht gespeichert, richtiger geprüft und gespeichert; Angebote damit aus /quote/v3 mit Gebühr; ein abgelehnter Schlüssel hält die Bridge nicht auf und steht als Hinweis da');
}

// ================================================================== HyperCore
console.log('\n=== HyperCore: HYPE in der Wallet, Bridge HyperEVM ↔ HyperCore, Tauschen, große Blöcke ===');
{
  const auths = async () => (await page.evaluate(() => (window as any).__auths)) as string[];
  await hyperProvider.send('anvil_setBalance', [bot.address, toBeHex(parseUnits('2', 18))]);
  await gotoTab('Swap');
  await page.locator('.swap-modes').getByRole('button', { name: 'Bridge' }).click();
  // the tokens of the chains did not come either: they are asked for again without a new start of the app
  relayDown.clear();
  assert.equal(relayLists, 0);
  await until('Token der Bridge nach dem Ausfall geholt', async () => relayLists >= 2, 90);
  ok('Bridge: auch die Token der Chains kommen nach einem Ausfall von selbst nach');
  const card = page.locator('section.hypercore-bridge');
  await card.waitFor({ timeout: 30_000 });
  // the card reads HyperEVM again once its last reading is a minute old (an earlier one may have seen anvil's start
  // balance); a tap on the direction draws it again
  await until('HYPE auf HyperEVM gelesen', async () => {
    await card.getByRole('button', { name: 'Nach HyperCore', exact: true }).click();
    return /HyperEVM\s+2 HYPE/.test(await card.innerText());
  }, 150);
  assert.match(await card.innerText(), /HyperCore\s+0 HYPE/);
  await card.getByLabel('HYPE-Betrag').fill('1,5');
  await card.getByRole('button', { name: 'Nach HyperCore übertragen' }).click();
  const confirm = page.locator('.dialog');
  assert.match(await confirm.innerText(), /1,5 HYPE von HyperEVM nach HyperCore/);
  await confirm.getByRole('button', { name: 'Übertragen' }).click();
  await until('HYPE auf HyperCore', async () => /HyperCore\s+1,5 HYPE/.test(await page.locator('section.hypercore-bridge').innerText()), 90);
  assert.equal(await hyperProvider.getBalance(HYPE_SYSTEM_ADDRESS), parseUnits('1.5', 18), 'an 0x2222…2222 auf HyperEVM');
  assert.ok((await auths()).includes('HYPE nach HyperCore'), 'mit Fingerabdruck/PIN');
  await shot('26a-hypercore-bridge');
  ok('HyperCore-Bridge: 1,5 HYPE von HyperEVM an 0x2222…2222 gesendet, auf HyperCore angekommen');

  // back to HyperEVM: a transfer signed by the wallet (the test checks the signature)
  const evmBefore = await hyperProvider.getBalance(bot.address);
  const bridge = page.locator('section.hypercore-bridge');
  await bridge.getByRole('button', { name: 'Nach HyperEVM', exact: true }).click();
  await page.locator('section.hypercore-bridge').getByLabel('HYPE-Betrag').fill('0,5');
  await page.locator('section.hypercore-bridge').getByRole('button', { name: 'Nach HyperEVM übertragen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Übertragen' }).click();
  await until('HYPE zurück auf HyperEVM', async () => /HyperCore\s+1 HYPE/.test(await page.locator('section.hypercore-bridge').innerText()), 90);
  assert.equal((await hyperProvider.getBalance(bot.address)) - evmBefore, parseUnits('0.5', 18));
  const send = core.actions.find((entry) => entry.type === 'spotSend')!;
  assert.equal(send.signer, bot.address, 'von der Wallet signiert');
  assert.equal(send.action.amount, '0.5');
  // (up to 2.0.0 the history threw away what happened on HyperCore)
  await until('Rückweg im Verlauf', async () => /0,5 HYPE nach HyperEVM/.test(await page.locator('main').innerText()), 15);
  ok('HyperCore-Bridge: 0,5 HYPE zurück nach HyperEVM (spotSend, von der Wallet signiert)');

  // the wallet card lists HYPE on HyperCore and counts it in the total
  await gotoTab('Übersicht');
  const coreRow = page.locator('li.wallet-core');
  await until('HYPE auf HyperCore in der Wallet', async () => (await coreRow.count()) === 1, 60);
  assert.match(await coreRow.innerText(), /HYPE\s+HyperCore[\s\S]*63,7\d \$[\s\S]*\b1\b/);
  assert.match(await totalParts(), /HyperCore[\s\S]*?63,7\d \$/);
  await shot('26b-wallet-hypercore');
  ok('Wallet: HYPE auf HyperCore in der Token-Liste, mit Dollarwert im Gesamtguthaben');

  // swap on HyperCore: a tap on the row opens it
  await coreRow.click();
  const swap = page.locator('section.hypercore-swap');
  await swap.waitFor({ timeout: 30_000 });
  await until('Tausch-Formular', async () => (await swap.getByLabel('Betrag').count()) === 1, 30);
  await swap.getByLabel('Betrag').fill('0,1');
  await swap.getByRole('button', { name: 'Kurs holen' }).click();
  await until('Mindestwert', async () => /ab 10 \$/.test(await page.locator('section.hypercore-swap').innerText()), 30);
  await page.locator('section.hypercore-swap').getByLabel('Betrag').fill('0,5');
  await page.locator('section.hypercore-swap').getByRole('button', { name: 'Kurs holen' }).click();
  const plan = page.locator('.core-plan');
  await plan.waitFor({ timeout: 30_000 });
  const coreGet = page.locator('section.hypercore-swap .swap-box.get');
  assert.match(await coreGet.locator('.swap-out.quoted').innerText(), /^31,8\d*$/);
  assert.equal(await coreGet.locator('.swap-token-symbol').innerText(), 'USDC');
  assert.match(await plan.innerText(), /Mindestens: 31,\d+ USDC/);
  await shot('26c-hypercore-tauschen');
  await plan.getByRole('button', { name: 'Tauschen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Tauschen' }).click();
  await until('Order ausgeführt', async () => core.usdc > 0, 60);
  const order = core.actions.find((entry) => entry.type === 'order')!;
  assert.equal(order.signer, bot.address);
  const wire = (order.action.orders as { b: boolean; s: string; p: string }[])[0];
  assert.deepEqual([wire.b, wire.s], [false, '0.5']);
  assert.ok(Number(wire.p) < 63.778 && Number(wire.p) > 62, `Preisgrenze ${wire.p}`);
  assert.ok((await auths()).includes('HYPE → USDC auf HyperCore'));
  ok('Tauschen auf HyperCore: Mindestwert 10 $, 0,5 HYPE → USDC als IOC-Order mit Preisgrenze, von der Wallet signiert');

  // USDT0 (a token linked to an ERC-20 on HyperEVM): a test token at its real address, with the name, symbol and
  // decimals of one deployed on this chain (storage slots 3 to 5 of OpenZeppelin's ERC20)
  {
    const model = await deploy(hyperDeployer, 'Mocks', ['USDT0', 'USDT0', 6], {}, 'TestToken');
    const modelAddress = await model.getAddress();
    await hyperProvider.send('anvil_setCode', [USDT0_EVM, await hyperProvider.getCode(modelAddress)]);
    for (const slot of [3, 4, 5]) {
      await hyperProvider.send('anvil_setStorageAt', [USDT0_EVM, toBeHex(slot, 32), await hyperProvider.getStorage(modelAddress, slot)]);
    }
    const usdt0 = new Contract(USDT0_EVM, ['function mint(address,uint256)'], hyperDeployer);
    await (await usdt0.mint(bot.address, parseUnits('50', 6))).wait();
  }

  // USDC between spot and perps on HyperCore (usdClassTransfer, signed by the wallet)
  await gotoTab('Swap');
  await page.locator('.swap-modes').getByRole('button', { name: 'Bridge' }).click();
  const perps = page.locator('section.hypercore-perps');
  await perps.waitFor({ timeout: 60_000 });
  assert.match(await perps.innerText(), /Spot\s+31,8\d* USDC[\s\S]*Perps\s+0 USDC/);
  await perps.getByLabel('USDC-Betrag (Perps)').fill('20');
  await perps.getByRole('button', { name: 'Ins Perps-Konto übertragen' }).click();
  assert.match(await page.locator('.dialog').innerText(), /20 USDC vom Spot- ins Perps-Konto/);
  await page.locator('.dialog').getByRole('button', { name: 'Übertragen' }).click();
  await until('USDC im Perps-Konto', async () => core.perp === 20 && /Perps\s+20 USDC/.test(await page.locator('section.hypercore-perps').innerText()), 60);
  const classTransfer = core.actions.find((entry) => entry.type === 'usdClassTransfer')!;
  assert.equal(classTransfer.signer, bot.address, 'von der Wallet signiert');
  assert.deepEqual([classTransfer.action.amount, classTransfer.action.toPerp], ['20', true]);
  assert.ok((await auths()).includes('USDC ins Perps-Konto'));
  await shot('26d-hypercore-perps');
  ok('HyperCore Perps: 20 USDC vom Spot- ins Perps-Konto (usdClassTransfer, von der Wallet signiert)');

  // HLP: 25 USDC, 5 of them still in the spot account; locked for four days, then all back
  const hlp = page.locator('section.hypercore-hlp');
  await until('HLP-Karte', async () => /Letzte 12 Monate [\d,]+ %/.test((await hlp.innerText()).replace(/\u00a0/g, ' ')), 60);
  await hlp.getByLabel('USDC-Betrag (HLP)').fill('9999');
  await hlp.getByRole('button', { name: 'In HLP anlegen' }).click();
  assert.match(await hlp.getByRole('alert').innerText(), /auf HyperCore nicht frei/);
  await hlp.getByLabel('USDC-Betrag (HLP)').fill('25');
  await hlp.getByRole('button', { name: 'In HLP anlegen' }).click();
  assert.match(await page.locator('.dialog').innerText(), /25 USDC in den HLP-Vault[\s\S]*4 Tage gesperrt/);
  await page.locator('.dialog').getByRole('button', { name: 'Anlegen', exact: true }).click();
  await until('USDC in HLP', async () => core.hlp === 25 && /Angelegt\s+25 USDC/.test(await hlp.innerText()), 60);
  assert.ok(core.perp < 1e-9, `aus Spot nur, was im Perps-Konto fehlte (${core.perp})`);
  const vaultTransfer = core.actions.find((entry) => entry.type === 'vaultTransfer')!;
  assert.equal(vaultTransfer.signer, bot.address, 'von der Wallet signiert');
  assert.deepEqual([vaultTransfer.action.usd, vaultTransfer.action.isDeposit], [25_000_000, true]);
  assert.ok((await auths()).includes('USDC in HLP anlegen'));
  await hlp.getByRole('button', { name: 'Zurückholen', exact: true }).click();
  assert.match(await hlp.innerText(), /Gesperrt bis /);
  assert.ok(await hlp.getByRole('button', { name: 'Aus HLP zurückholen' }).isDisabled(), 'gesperrt: kein Knopf');
  await scrollTo(hlp);
  await shot('26e-hypercore-hlp');
  await gotoTab('Übersicht');
  await until('HLP in der Wallet', async () => /Hyperliquid HLP[\s\S]*25,00 \$/.test((await page.locator('.wallet-hl-vault').innerText()).replace(/\u00a0/g, ' ')), 30);
  core.hlpLockedUntil = Date.now() - 1000;
  await gotoTab('Swap');
  await page.locator('.swap-modes').getByRole('button', { name: 'Bridge' }).click();
  await page.evaluate(() => (window as any).aeroApp.onAlarm?.());
  await until('Sperre vorbei', async () => !(await hlp.getByRole('button', { name: 'Aus HLP zurückholen' }).isDisabled()), 120);
  await hlp.getByRole('button', { name: 'Max' }).click();
  await hlp.getByRole('button', { name: 'Aus HLP zurückholen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Zurückholen', exact: true }).click();
  await until('HLP leer', async () => core.hlp === 0 && Math.abs(core.perp - 25) < 1e-9 && /Angelegt\s+0 USDC/.test(await hlp.innerText()), 60);
  // the rest of the test counts on 20 USDC in the perps account
  core.usdc += 5;
  core.perp = 20;
  ok('HLP-Vault: 25 USDC angelegt (5 davon erst aus dem Spot-Konto), in der Wallet mitgezählt, 4 Tage gesperrt, danach alles zurück');

  // USDT0 to HyperCore: an ERC-20 transfer to its system address 0x20…010c, back with spotSend to the same address
  const usdt0Bridge = () => page.locator('section.hypercore-bridge');
  await usdt0Bridge().getByLabel('Token', { exact: true }).selectOption('268');
  await until('USDT0 auf HyperEVM gelesen', async () => {
    await usdt0Bridge().getByRole('button', { name: 'Nach HyperCore', exact: true }).click();
    return /HyperEVM\s+50 USDT0/.test(await usdt0Bridge().innerText());
  }, 120);
  await usdt0Bridge().getByLabel('USDT0-Betrag').fill('25');
  await usdt0Bridge().getByRole('button', { name: 'Nach HyperCore übertragen' }).click();
  const usdt0Confirm = await page.locator('.dialog').innerText();
  assert.match(usdt0Confirm, /25 USDT0 von HyperEVM nach HyperCore/);
  assert.ok(usdt0Confirm.includes(USDT0_SYSTEM), 'Ziel ist die Systemadresse von USDT0');
  await page.locator('.dialog').getByRole('button', { name: 'Übertragen' }).click();
  await until('USDT0 auf HyperCore', async () => /HyperCore\s+25 USDT0/.test(await usdt0Bridge().innerText()), 90);
  const usdt0Read = new Contract(USDT0_EVM, ['function balanceOf(address) view returns (uint256)'], hyperProvider);
  assert.equal(await usdt0Read.balanceOf(USDT0_SYSTEM), parseUnits('25', 6), 'an 0x20…010c auf HyperEVM');
  await usdt0Bridge().getByRole('button', { name: 'Nach HyperEVM', exact: true }).click();
  await usdt0Bridge().getByLabel('USDT0-Betrag').fill('10');
  await usdt0Bridge().getByRole('button', { name: 'Nach HyperEVM übertragen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Übertragen' }).click();
  await until('USDT0 zurück auf HyperEVM', async () => /HyperCore\s+15 USDT0/.test(await usdt0Bridge().innerText()), 90);
  assert.equal(await usdt0Read.balanceOf(bot.address), parseUnits('35', 6));
  const usdt0Send = core.actions.filter((entry) => entry.type === 'spotSend').at(-1)!;
  assert.deepEqual([usdt0Send.signer, usdt0Send.action.token, usdt0Send.action.amount], [bot.address, USDT0_ID, '10']);
  await shot('26e-hypercore-usdt0');
  ok('HyperCore-Bridge: 25 USDT0 an 0x20…010c (ERC-20), 10 USDT0 zurück per spotSend an dieselbe Adresse');

  // the wallet card: USDT0 on HyperCore and the perps account
  await gotoTab('Übersicht');
  await until('Perps-Konto in der Wallet', async () => (await page.locator('li.wallet-perps').count()) === 1, 60);
  assert.match(await page.locator('li.wallet-perps').innerText(), /USDC\s+HyperCore Perps[\s\S]*20,00 \$/);
  assert.match(await page.locator('li.wallet-core').filter({ hasText: 'USDT0' }).innerText(), /USDT0\s+HyperCore[\s\S]*\b15\b/);
  ok('Wallet: USDT0 auf HyperCore und das Perps-Konto (20 USDC) in der Token-Liste');

  // HyperEVM's big blocks: switched on HyperCore, seen by eth_usingBigBlocks
  await gotoTab('Übersicht');
  const switchButton = page.locator('.core-blocks-switch');
  await until('Schalter große Blöcke', async () => (await switchButton.count()) === 1, 90);
  assert.equal(await switchButton.innerText(), 'Große Blöcke einschalten');
  await switchButton.click();
  await page.locator('.dialog').getByRole('button', { name: 'Einschalten' }).click();
  await until('große Blöcke an', async () => core.bigBlocks && (await page.locator('.core-blocks').innerText()).includes('große Blöcke an'), 60);
  assert.equal(core.actions.find((entry) => entry.type === 'evmUserModify')?.signer, bot.address);
  await page.locator('.core-blocks-switch').click();
  await page.locator('.dialog').getByRole('button', { name: 'Ausschalten' }).click();
  await until('kleine Blöcke', async () => !core.bigBlocks, 60);
  ok('Große Blöcke von HyperEVM: ein- und ausgeschaltet (evmUserModify, von der Wallet signiert)');

  // a page in the app's browser sends a transaction of about 4 million gas: more than a small block holds, so the
  // app moves the wallet to the big blocks for it and back once it is mined
  // aero.xyz's page of the test is closed by now: its requests go straight into the app's wallet channel
  const eth = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    const answer = await page.evaluate(
      ([m, p]: readonly [string, unknown[]]) =>
        new Promise<string>((resolve) => {
          const w = window as any;
          w.__walletIntercept = (_id: number, a: string) => {
            w.__walletIntercept = undefined;
            resolve(a);
          };
          w.aeroApp.walletRequest(4242, 'https://aero.xyz', JSON.stringify({ id: 1, method: m, params: p }));
        }),
      [method, params] as const,
    );
    const parsed = JSON.parse(answer) as { result?: T; error?: { message: string } };
    if (parsed.error) throw new Error(parsed.error.message);
    return parsed.result as T;
  };
  const BURNER = '0x00000000000000000000000000000000000b10c5';
  await hyperProvider.send('anvil_setCode', [BURNER, '0x620249f05b600190038060045700']); // a loop of 150,000 rounds
  await eth('wallet_switchEthereumChain', [{ chainId: '0x3e7' }]);
  const switchesBefore = core.actions.filter((entry) => entry.type === 'evmUserModify').length;
  const bigHash = await eth<string>('eth_sendTransaction', [{ from: bot.address, to: BURNER, data: '0x01' }]);
  const bigConfirm = (await page.evaluate(() => (window as any).__confirms)).at(-1);
  assert.ok(
    bigConfirm.lines.some((line: string) => /^Große Blöcke: Die Transaktion braucht \d\.\d{3}\.\d{3} Gas, mehr als ein kleiner Block von HyperEVM fasst/.test(line)),
    'die Bestätigung nennt die großen Blöcke',
  );
  const bigReceipt = await hyperProvider.waitForTransaction(bigHash, 1, 60_000);
  assert.equal(bigReceipt?.status, 1);
  assert.ok((await hyperProvider.getTransaction(bigHash))!.gasLimit > 3_000_000n, 'mehr Gas als ein kleiner Block fasst');
  await until('zurück auf kleine Blöcke', async () => !core.bigBlocks, 60);
  assert.deepEqual(
    core.actions.filter((entry) => entry.type === 'evmUserModify').slice(switchesBefore).map((entry) => entry.action.usingBigBlocks),
    [true, false],
  );
  await eth('wallet_switchEthereumChain', [{ chainId: '0x2105' }]);
  ok('Browser: eine Seite sendet knapp 4 Mio. Gas auf HyperEVM, die App schaltet dafür auf große Blöcke und danach zurück');
}

// ================================================================== vaults
console.log('\n=== Vaults: finden, einzahlen, „Meine Vaults“, abheben ===');
{
  const authCount = async (title: string) => ((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === title).length;
  const shares = async () => (await vault.balanceOf(bot.address)) as bigint;
  await gotoTab('Pools');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /Vaults/ }).click();
  const finder = page.locator('section.vault-finder');
  await finder.waitFor();
  await until('Vaults geladen', async () => (await finder.locator('li.vault').count()) >= 2, 30);
  const rows = finder.locator('li.vault');
  const row = rows.filter({ hasText: 'Steakhouse USDC' });
  const lending = rows.filter({ hasText: 'Aave' });
  assert.equal(await row.count(), 1, await finder.innerText());
  assert.ok((await row.innerText()).includes('Morpho'), await row.innerText());
  assert.equal(await row.locator('.vault-deposit').count(), 1, 'Morpho-Vault in der App einzahlbar');
  assert.equal(await lending.locator('.vault-deposit').count(), 0, 'Aave nicht in der App einzahlbar');
  // the protocols' logos are built in (no grey placeholder while the logo service loads)
  for (const [name, vault] of [['Morpho', row], ['Aave', lending]] as const) {
    const src = await vault.locator('.pool-venue img.inline-logo').first().getAttribute('src');
    assert.ok(src?.startsWith('data:image/'), `Logo von ${name} eingebaut: ${src?.slice(0, 40)}`);
  }
  for (const cls of ['llama-yields', 'llama-swap']) {
    const src = await page.locator(`.llama-card .${cls} img.inline-logo`).getAttribute('src');
    assert.ok(src?.startsWith('data:image/'), `Logo in ${cls} eingebaut`);
  }
  // the vault's own page from DefiLlama's details, outside the app's browser (no wallet site)
  await row.getByRole('button', { name: 'Vault bei Morpho öffnen' }).click();
  await until('Seite des Vaults geöffnet', async () => (await page.evaluate(() => (window as any).__browser)) === VAULT_PAGE, 10);
  // history of the vault from DefiLlama
  await row.getByRole('button', { name: 'Verlauf' }).click();
  const vaultHistory = page.locator('.dialog', { hasText: 'Verlauf Steakhouse USDC' });
  await until('Verlauf des Vaults', async () => (await vaultHistory.locator('.history-svg').count()) === 2, 10);
  assert.ok(apiCalls.some((call) => call.url === 'https://yields.llama.fi/chart/vault-usdc'), 'Verlauf des Vaults gefragt');
  await vaultHistory.getByRole('button', { name: 'Abbrechen' }).click();
  // the group "BTC" has none of them, "Stables" both
  await finder.locator('.segmented.vault-groups').getByRole('button', { name: 'BTC' }).click();
  await until('Gruppe BTC', async () => (await finder.locator('li.vault').count()) === 0, 10);
  await finder.locator('.segmented.vault-groups').getByRole('button', { name: 'Stables' }).click();
  await until('Gruppe Stables', async () => (await finder.locator('li.vault').count()) >= 2, 10);
  // built in since 1.14.1: the page does not ask the logo service (Logos.java) for it
  assert.ok(!logoRequests.some((url) => url.includes('morpho-blue')), 'Logo des Protokolls eingebaut, nicht über /logo');
  await shot('26-vault-finder');
  ok('Vault-Finder: Umschalter Pools | Vaults, Morpho-Vault einzahlbar, Aave nur als Link, „Zum Vault“ öffnet die Seite aus DefiLlamas Details, Gruppen');

  // deposit 1,000 USDC: the address comes from DefiLlama's details (pool_old)
  const usdcBefore = (await d.usdc.balanceOf(bot.address)) as bigint;
  await finder.locator('li.vault', { hasText: 'Steakhouse USDC' }).locator('.vault-deposit').click();
  let dialog = page.locator('.dialog', { hasText: 'Einzahlen · Steakhouse USDC' });
  await dialog.getByText(/steakUSDC/).waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('100000000');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText(/Zu wenig USDC im Wallet/).waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('1000');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const confirm = page.locator('.dialog', { hasText: 'In den Vault einzahlen?' });
  await confirm.waitFor();
  assert.ok((await confirm.innerText()).includes('1.000 USDC'), await confirm.innerText());
  await shot('27-vault-einzahlen');
  await confirm.getByRole('button', { name: 'Jetzt einzahlen' }).click();
  await until('Anteile im Vault', async () => (await shares()) > 0n, 60);
  assert.equal(usdcBefore - ((await d.usdc.balanceOf(bot.address)) as bigint), usdc('1000'), 'genau 1.000 USDC eingezahlt');
  assert.equal((await d.usdc.allowance(bot.address, vaultAddress)) as bigint, 0n, 'Freigabe nur für den Betrag');
  assert.equal(await authCount('In Vault einzahlen'), 1, 'Einzahlen mit Fingerabdruck/PIN');
  const mine = page.locator('section.my-vaults');
  await until('Meine Vaults', async () => /Steakhouse USDC[\s\S]*1\.000/.test(await mine.innerText().catch(() => '')), 30);
  let saved = await storage();
  assert.equal(JSON.parse(saved.myVaults!)[0].address, vaultAddress, 'Vault unter „Meine Vaults“ gespeichert');
  assert.ok(/eingezahlt/.test(saved.walletHistory ?? ''), 'im Verlauf der Wallet');
  await shot('28-meine-vaults');
  ok('Einzahlen: 1.000 USDC in den Vault (Adresse aus DefiLlamas Details, Freigabe genau für den Betrag, Fingerabdruck/PIN), „Meine Vaults“ zeigt den Wert');

  // the vault counts in the wallet's total
  await gotoTab('Übersicht');
  const vaultsCard = page.locator('section.vaults-card');
  await until('Vault auf der Übersicht', async () => /^Vaults\s+1\.000,00 \$[\s\S]*Steakhouse USDC/.test((await vaultsCard.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 30);
  assert.match(await totalParts(), /Vaults\s+1 Vault\s+1\.000,00 \$/, 'Vault im Gesamtguthaben aufgeteilt');
  ok('Wallet-Karte: „In Vaults (1)“ zählt im Gesamtguthaben mit');

  // withdraw 400 USDC (not everything): the vault stays in the list
  await gotoTab('Vaults');
  await mine.waitFor();
  await mine.getByRole('button', { name: 'Abheben' }).click();
  dialog = page.locator('.dialog', { hasText: 'Abheben · Steakhouse USDC' });
  await dialog.getByText(/Im Vault: 1\.000/).waitFor();
  await dialog.locator('label.switch', { hasText: 'Alles abheben' }).click();
  await dialog.getByLabel('Betrag', { exact: true }).fill('5000');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText(/Im Vault sind nur 1\.000 USDC/).waitFor();
  await dialog.getByLabel('Betrag', { exact: true }).fill('400');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const out = page.locator('.dialog', { hasText: 'Aus dem Vault abheben?' });
  await out.waitFor();
  const usdcMid = (await d.usdc.balanceOf(bot.address)) as bigint;
  await out.getByRole('button', { name: 'Jetzt abheben' }).click();
  await until('abgehoben', async () => ((await d.usdc.balanceOf(bot.address)) as bigint) - usdcMid === usdc('400'), 60);
  assert.equal(await authCount('Aus Vault abheben'), 1, 'Abheben mit Fingerabdruck/PIN');
  await until('Rest im Vault', async () => /600/.test(await mine.innerText().catch(() => '')), 30);
  saved = await storage();
  assert.equal(JSON.parse(saved.myVaults!).length, 1, 'Vault bleibt unter „Meine Vaults“');
  await shot('29-vault-abgehoben');
  ok('Abheben: zu viel abgelehnt, 400 USDC abgehoben (Fingerabdruck/PIN), 600 USDC bleiben im Vault und unter „Meine Vaults“');

  // a vault with a redemption delay after deposits (like IPOR Fusion): warned before, refused with the time, then fine
  await (await (vault.connect(d.deployer) as Contract).setLock(3600)).wait();
  await finder.locator('li.vault', { hasText: 'Steakhouse USDC' }).locator('.vault-deposit').click();
  dialog = page.locator('.dialog', { hasText: 'Einzahlen · Steakhouse USDC' });
  await dialog.getByLabel('Betrag', { exact: true }).fill('100');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const locked = page.locator('.dialog', { hasText: 'In den Vault einzahlen?' });
  await locked.waitFor();
  assert.match(await locked.innerText(), /Abheben 1 h gesperrt|Abheben 60 min gesperrt|Abheben 1 Stunde gesperrt/, await locked.innerText());
  await locked.getByRole('button', { name: 'Jetzt einzahlen' }).click();
  await until('700 im Vault', async () => /700/.test(await mine.innerText().catch(() => '')), 60);
  await mine.getByRole('button', { name: 'Abheben' }).click();
  dialog = page.locator('.dialog', { hasText: 'Abheben · Steakhouse USDC' });
  await dialog.getByText(/Im Vault: 700/).waitFor();
  await dialog.locator('label.switch', { hasText: 'Alles abheben' }).click();
  await dialog.getByLabel('Betrag', { exact: true }).fill('50');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText(/sperrt das Abheben nach dem Einzahlen noch bis/).waitFor();
  await shot('29b-vault-sperrfrist');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await provider.send('evm_increaseTime', [3601]);
  await provider.send('evm_mine', []);
  await mine.getByRole('button', { name: 'Abheben' }).click();
  dialog = page.locator('.dialog', { hasText: 'Abheben · Steakhouse USDC' });
  await dialog.getByText(/Im Vault: 700/).waitFor();
  await dialog.locator('label.switch', { hasText: 'Alles abheben' }).click();
  await dialog.getByLabel('Betrag', { exact: true }).fill('50');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const after = page.locator('.dialog', { hasText: 'Aus dem Vault abheben?' });
  await after.waitFor();
  const usdcLocked = (await d.usdc.balanceOf(bot.address)) as bigint;
  await after.getByRole('button', { name: 'Jetzt abheben' }).click();
  await until('nach der Sperrfrist abgehoben', async () => ((await d.usdc.balanceOf(bot.address)) as bigint) - usdcLocked === usdc('50'), 60);
  await (await (vault.connect(d.deployer) as Contract).setLock(0)).wait();
  ok('Sperrfrist: vor dem Einzahlen gewarnt, Abheben in der Frist mit Uhrzeit abgelehnt, danach 50 USDC abgehoben');

  // a vault that keeps a part of the money: said in large before an amount is typed, again before sending, and on the way out
  await (await (vault.connect(d.deployer) as Contract).setFees(30, 120)).wait();
  await finder.locator('li.vault', { hasText: 'Steakhouse USDC' }).locator('.vault-deposit').click();
  dialog = page.locator('.dialog', { hasText: 'Einzahlen · Steakhouse USDC' });
  const costBox = dialog.locator('.vault-cost');
  await costBox.waitFor();
  const plainText = async (where: Locator) => (await where.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(await plainText(costBox), /1,5 %\s+Kosten, einmal rein und wieder raus\s+Der Vault behält 0,3 % beim Einzahlen und 1,2 % beim Abheben\.\s+Beim jetzigen APY ist das erst nach etwa \d+ (Tagen|Monaten) wieder verdient\./);
  await dialog.getByLabel('Betrag', { exact: true }).fill('100');
  await shot('29c-vault-kosten');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const costly = page.locator('.dialog', { hasText: 'In den Vault einzahlen?' });
  await costly.waitFor();
  assert.match(await plainText(costly), /Kosten des Vaults: 0,3 % beim Einzahlen und 1,2 % beim Abheben\. Einmal rein und wieder raus behält er davon etwa 1,49\d* USDC \(≈ 1,\d+ \$\)\./);
  await costly.getByRole('button', { name: 'Abbrechen' }).click();
  await mine.getByRole('button', { name: 'Abheben' }).click();
  dialog = page.locator('.dialog', { hasText: 'Abheben · Steakhouse USDC' });
  await dialog.locator('label.switch', { hasText: 'Alles abheben' }).click();
  await dialog.getByLabel('Betrag', { exact: true }).fill('50');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  const paying = page.locator('.dialog', { hasText: 'Aus dem Vault abheben?' });
  await paying.waitFor();
  assert.match(await plainText(paying), /Der Vault behält beim Abheben 1,2 %: etwa 0,60\d* USDC \(≈ [\d,]+ \$\) zusätzlich\./);
  await paying.getByRole('button', { name: 'Abbrechen' }).click();
  await (await (vault.connect(d.deployer) as Contract).setFees(0, 0)).wait();
  ok('Kosten eines Vaults (0,3 % rein, 1,2 % raus): groß im Formular mit der Zeit, bis sie verdient sind, als Betrag vor dem Senden und beim Abheben');

  await page.locator('.segmented.finder-modes').getByRole('button', { name: /Pools/ }).click();
}

// ================================================================== ETFs and stocks
console.log('\n=== ETFs & Aktien: tokenisierte ETFs, Aktien, Edelmetalle, Rohstoffe ===');
{
  await gotoTab('Pools');
  // the pool finder has groups for precious metals, commodities and ETFs
  const poolGroups = page.locator('.pool-finder .segmented.groups');
  for (const name of ['Edelmetalle', 'Rohstoffe', 'ETFs']) assert.equal(await poolGroups.getByRole('button', { name, exact: true }).count(), 1, `Gruppe ${name}`);
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
  await page.locator('section.etf-finder').waitFor();
  const etfs = page.locator('ol.etf-list > li.etf');
  // Tether's gold and PAXG take turns at the top (by liquidity): the card is found by its name
  const paxGold = etfs.filter({ hasText: 'PAX Gold' }).first();
  await until('ETF-Liste', async () => (await etfs.count()) > 5);
  // read when the tab opened, but DexScreener does not answer: the tab says so, and of when the numbers are that stand there
  // (a tap while the reading runs would only wait for it)
  const etfState = async () => (await page.locator('.etf-finder .finder-state').innerText()).replace(/[\u00a0\u202f]/g, ' ');
  await until('erste Abfrage vorbei', async () => /^Kurse auf Solana von Jupiter, Stand [\d.]+, [\d:]+ · Liquidität außer auf Solana vom \d\d\.\d\d\.\d{4} · /.test(await etfState()), 60);
  assert.ok(/PAXG|XAUt/.test(await etfs.first().innerText()), 'am meisten Liquidität zuerst');
  assert.deepEqual(await page.locator('.etf-finder .alert.warn').allInnerTexts(), ['Kurse nicht geladen (DexScreener: gerade gestört, Fehler 503).']);
  // "Kurse aktualisieren": PAXG on Ethereum with price and its pool
  rwaLive = true;
  const callsBefore = apiCalls.length;
  await page.getByRole('button', { name: 'Kurse aktualisieren' }).click();
  await until('Kurs von PAXG', async () => (await paxGold.innerText()).includes('3.628,56'), 60);
  const paxg = await paxGold.innerText();
  for (const part of ['PAXG', 'PAX Gold', 'Gold', 'Paxos', 'Ethereum']) assert.ok(paxg.includes(part), `PAXG-Karte: ${part}\n${paxg}`);
  // the pools that earn: PAXG/XAUt (Uniswap V3 on Ethereum), with its APR and "Im Bot anlegen"
  // (the pool finder gets the catalog's pools after the last of their calls)
  const paxgPools = paxGold.locator('.etf-pool');
  await until('Pool mit Ertrag bei PAXG', async () => (await paxgPools.count()) >= 1, 60);
  const paxgPool = await paxgPools.first().innerText();
  assert.ok(paxgPool.includes('PAXG/XAUt') && /\d+,\d+\s%/.test(paxgPool) && paxgPool.includes('Im Bot anlegen'), paxgPool);
  // "Mit Ertrag": only tokens with such a pool (PAXG and XAUt share it)
  await page.getByRole('button', { name: 'Nur mit Pool, der Ertrag bringt' }).click();
  await until('nur mit Ertrag', async () => {
    const withPool = await etfs.evaluateAll((items) => items.map((item) => item.querySelector('.etf-pool') !== null));
    return withPool.length >= 1 && withPool.every(Boolean);
  });
  await shot('13f-etf-ertrag');
  await page.getByRole('button', { name: 'Nur mit Pool, der Ertrag bringt' }).click();
  // every pool of the catalog's tokens the bot can manage, with DexScreener's numbers: GLD/USDG of Robinhood
  {
    const screener = apiCalls.slice(callsBefore).filter((call) => call.url.startsWith('https://api.dexscreener.com/latest/dex/pairs/'));
    // (the catalog's pools in batches, and a few for the cards on screen whose APR by range is read; 300 a minute are free)
    console.log(`  ${screener.length} Abfragen bei DexScreener`);
    assert.ok(screener.length >= 1 && screener.length <= 30, screener.map((call) => call.url.split('/pairs/')[1]).join('\n'));
    assert.ok(screener.every((call) => call.url.split('/pairs/')[1]!.split('/')[1]!.split(',').length <= 30));
    await page.getByLabel('ETFs suchen').fill('SPDR Gold');
    await until('Suche „SPDR Gold“', async () => (await etfs.count()) >= 1 && !(await etfs.first().innerText()).includes('PAX Gold'));
    const gld = page.locator('ol.etf-list > li.etf', { hasText: 'Robinhood' }).filter({ has: page.locator('.etf-pool', { hasText: 'USDG/GLD' }) });
    await until('GLD/USDG aus DexScreener', async () => (await gld.count()) >= 1, 30);
    const row = await gld.first().locator('.etf-pool', { hasText: 'USDG/GLD' }).innerText();
    assert.ok(row.includes('Uniswap V3') && row.includes('Robinhood') && /\d+,\d+\s%/.test(row), row);
    await shot('13i-etf-dexscreener');
    await page.getByLabel('ETFs suchen').fill('');
    await page.getByLabel('ETFs suchen').press('Enter');
    await until('wieder alle', async () => (await paxGold.count()) === 1);
  }
  await until('alle Kurse', async () => /^Kurse von DexScreener \(Solana: Jupiter, X Layer: GeckoTerminal\), Stand [\d.]+, [\d:]+ · Das eigene Verzeichnis der App fehlt gerade: /.test(await etfState()), 60);
  assert.deepEqual(await page.locator('.etf-finder .alert.warn').allInnerTexts(), [], 'alle antworten');
  // GeckoTerminal is asked for the tokens on X Layer alone
  const multi = apiCalls.slice(callsBefore).filter((call) => call.url.includes('/tokens/multi/'));
  assert.ok(multi.length >= 1 && multi.length <= 4 && multi.every(({ url }) => url.includes('/networks/x-layer/') && url.split('/tokens/multi/')[1]!.split(',').length <= 30), multi.map(({ url }) => url).join('\n'));
  // the pools on funds by APR, above the tokens: one pool once, the best first, no pool of a metal or a stock among them
  const top = page.locator('.etf-top');
  const topRows = top.locator('.etf-top-pool');
  await until('Pools nach APR', async () => (await topRows.count()) >= 3, 60);
  {
    const rows = await topRows.allInnerTexts();
    const aprs = rows.map((row) => Number(/([\d.]+,\d+|\d+)\s%\s*APR/.exec(row)?.[1]?.replace(/\./g, '').replace(',', '.')));
    assert.ok(aprs.every((apr) => apr > 0) && aprs.every((apr, n) => n === 0 || apr <= aprs[n - 1]!), `nach APR: ${aprs}\n${rows.join('\n--\n')}`);
    // (which one leads depends on the catalog: since 29.12.2026 it knows a pool SPY/USDG of Ramses that earns more)
    const gldRow = rows.find((row) => row.includes('USDG/GLD'));
    assert.ok(gldRow?.includes('Uniswap V3') && gldRow.includes('mit Stablecoin'), rows.join('\n--\n'));
    assert.ok(rows.some((row) => row.includes('SPY/USDG')), rows.join('\n'));
    assert.ok(!rows.some((row) => /PAXG|XAUt|NVDA/.test(row)), rows.join('\n'));
    assert.equal(await topRows.first().getByRole('button', { name: /^Im Bot anlegen/ }).count(), 1);
    await shot('13m-etf-pools-nach-apr');
    // a pool whose hook keeps a part of every swap says so on its row and on top of the form, before anything is read
    await page.getByRole('button', { name: 'Fonds und Aktien zu Künstliche Intelligenz' }).click();
    const hooked = topRows.filter({ hasText: 'gAIX' });
    await until('KI-Körbe', async () => (await hooked.count()) === 1 && !(await top.innerText()).includes('USDG/GLD'));
    // (the app reads both parts on the real chain, and the operator changes them: 0.7 and 0.3 % in the morning of
    // 23.12.2026, 1 and 0.4 % two days later; so the numbers must fit together and be the same on the card and in the form)
    const strip = /^([\d,]+)\s% je Tausch\s+([\d,]+)\s% behält der Hook, ([\d,]+)\s% die Einzahler$/.exec(await hooked.locator('.hook-fee.strip').innerText());
    assert.ok(strip, `Streifen der Karte: ${await hooked.locator('.hook-fee.strip').innerText()}`);
    const [whole, kept, theirs] = [strip[1]!, strip[2]!, strip[3]!];
    const pips = (text: string) => Math.round(Number(text.replace(',', '.')) * 10_000);
    // (each of the three is rounded for itself)
    assert.ok(Math.abs(pips(whole) - pips(kept) - pips(theirs)) <= 100, `der Hook und die Einzahler ergeben zusammen die Gebühr: ${whole} = ${kept} + ${theirs}`);
    assert.ok(pips(kept) > 0 && pips(theirs) > 0 && pips(whole) <= 30_000);
    // the deposits get their part of the day's volume (6.89 % a year for 0.3 %), not what a swap costs
    const yearly = Number(/([\d.]+,\d+|\d+)\s%\s*APR/.exec(await hooked.innerText())?.[1]?.replace(/\./g, '').replace(',', '.'));
    const at = (part: number) => (6.89 * part) / 3_000;
    assert.ok(yearly > at(pips(theirs) - 500) * 0.99 && yearly < at(pips(theirs) + 500) * 1.01, `APR ${yearly} % bei ${theirs} % für die Einzahler`);
    await shot('13n-etf-ki-hook');
    await hooked.getByRole('button', { name: /^Im Bot anlegen/ }).click();
    const box = page.locator('.dialog .hook-fee');
    await box.first().waitFor();
    const said = await box.first().innerText();
    for (const part of [new RegExp(`^${whole}\\s%`), /Gebühr je Tausch, mit Hook/, new RegExp(`${theirs}\\s% bekommen die Einzahler, ${kept}\\s% behält der Betreiber`)]) assert.match(said, part);
    const size = await box.locator('.hook-fee-number').first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    assert.ok(size >= 22, `die Zahl steht groß da: ${size} px`);
    await shot('13o-anlegen-hook-gebuehr');
    await page.locator('.dialog').getByRole('button', { name: /Abbrechen|Schließen/ }).first().click();
    await page.getByLabel('ETFs suchen').fill('');
    await page.getByLabel('ETFs suchen').press('Enter');
    await until('wieder alle Pools', async () => (await topRows.count()) >= 3);
  }
  // precious metals only
  const etfGroups = page.locator('.segmented.etf-groups');
  await etfGroups.getByRole('button', { name: 'Edelmetalle', exact: true }).click();
  await until('nur Edelmetalle', async () =>
    (await page.locator('ol.etf-list > li.etf .fee-pill').allInnerTexts()).every((kind) => ['Gold', 'Silber', 'Platin & Palladium'].includes(kind)),
  );
  await shot('13c-etf-edelmetalle');
  // MSCI World: none with trading, the note says so; VTx has no pool, but traders on Solana
  await etfGroups.getByRole('button', { name: 'Welt', exact: true }).click();
  await page.locator('.etf-world-note').waitFor();
  assert.match(await page.locator('.etf-world-note').innerText(), /MSCI World/);
  // no pool on a world fund: those on the S&P 500 stand in, and the note says why
  await until('S&P-500-Pools statt Welt', async () => /S&P-500-Pools/i.test(await top.innerText()));
  assert.match(await page.locator('.etf-world-note').innerText(), /Pools auf den S&P 500 unten/);
  assert.match(await top.innerText(), /SPY\/USDG/);
  assert.ok(!(await top.innerText()).includes('USDG/GLD'));
  await shot('13p-etf-welt');
  await until('VTx ohne Filter', async () => (await page.locator('ol.etf-list').innerText()).includes('VTx'));
  await page.getByRole('button', { name: 'Nur handelbare' }).click();
  // (traders sell VTx on Solana since 1.69.0; the token nobody trades is hidden)
  await until('VTx handelbar, URTHon nicht', async () => {
    const text = await page.locator('.etf-results').innerText();
    return text.includes('VTx') && !text.includes('URTHon') && text.includes('ausgeblendet');
  });
  await page.getByRole('button', { name: 'Nur handelbare' }).click();
  // Europe (also the UCITS funds): listed without any chip, each with where to get it (no DEX pool on the app's
  // chains); the baskets of coins with what they hold, the fund's provider, an old ticker
  await etfGroups.getByRole('button', { name: 'Europa', exact: true }).click();
  await until('Europa', async () => (await page.locator('ol.etf-list > li.etf .fee-pill').allInnerTexts()).includes('Europa'));
  {
    const dax = page.locator('ol.etf-list > li.etf', { hasText: 'DAX' }).first();
    assert.match(await dax.locator('.etf-untraded').innerText(), /Noch kein DEX-Pool[\s\S]*xStocks/);
    assert.equal(await dax.getByRole('button', { name: /kaufen$/ }).count(), 0, 'ohne Pool kein „Kaufen“');
  }
  await shot('13h-etf-europa');
  await etfGroups.getByRole('button', { name: 'Krypto-Körbe', exact: true }).click();
  await until('Körbe', async () => (await page.locator('ol.etf-list > li.etf .etf-basket').count()) >= 1);
  assert.match(await page.locator('ol.etf-list > li.etf .etf-basket').first().innerText(), /^Korb: \S+ \d+(,\d)? %/);
  await shot('13g-etf-koerbe');
  await etfGroups.getByRole('button', { name: 'Alle', exact: true }).click();
  await page.getByLabel('Fonds', { exact: true }).selectOption('iShares');
  await until('nur iShares', async () => {
    const texts = await etfs.allInnerTexts();
    return texts.length >= 1 && texts.every((text) => text.includes('iShares'));
  });
  await page.getByLabel('Fonds', { exact: true }).selectOption('');
  await page.getByLabel('ETFs suchen').fill('arkb');
  await until('ARKB heißt TBIT', async () => {
    const text = await page.locator('ol.etf-list').innerText().catch(() => '');
    return text.includes('TBIT') && text.includes('21Shares') && text.includes('Früher ARKB');
  });
  // the genuine MSCI World token of Ondo, made but issued to nobody; Auxite's warning is open on the card
  {
    const card = (symbol: string) => page.locator('ol.etf-list > li.etf', { has: page.locator('.pool-pair strong', { hasText: new RegExp(`^${symbol}$`) }) });
    await page.getByLabel('ETFs suchen').fill('msci world');
    await until('URTHon', async () => (await card('URTHon').count()) === 1);
    assert.match(await top.innerText(), /S&P-500-Pools[\s\S]*Auf einen Welt-ETF gibt es keinen Pool mit Ertrag[\s\S]*SPY\/USDG/i);
    assert.match(await card('URTHon').locator('.etf-untraded').innerText(), /Noch kein DEX-Pool/);
    assert.equal(await card('URTHon').getByRole('button', { name: /kaufen$/ }).count(), 0);
    await page.getByLabel('ETFs suchen').fill('auxite');
    await until('AUXG', async () => (await card('AUXG').count()) === 1);
    assert.match(await card('AUXG').locator('.etf-warning').innerText(), /verkaufen kannst du dort nur sehr kleine Beträge/);
    await shot('13l-etf-warnung');
  }
  await page.getByLabel('ETFs suchen').fill('');
  await page.getByLabel('ETFs suchen').press('Enter');
  // search: S&P 500
  await etfGroups.getByRole('button', { name: 'Alle', exact: true }).click();
  await page.getByLabel('ETFs suchen').fill('S&P 500');
  await until('S&P 500', async () => {
    const list = await page.locator('ol.etf-list').innerText();
    return list.includes('SPY') && !list.includes('PAXG');
  });
  await shot('13d-etf-suche');
  await page.getByLabel('ETFs suchen').fill('');
  await page.getByLabel('ETFs suchen').press('Enter');
  await until('wieder alle', async () => (await paxGold.count()) === 1);
  ok('ETFs & Aktien: Katalog mit Kursen von DexScreener (ohne Antwort steht es da, und von wann die Zahlen sind), alle Token (ohne DEX-Pool mit Hinweis, „Handelbar“ blendet sie aus), Gruppen mit Europa, Hinweis zum MSCI World, Suche; alle Pools des Katalogs mit den Zahlen von DexScreener (GLD/USDG, Uniswap V3)');

  // the tokenized stocks: DexScreener's numbers on the EVM chains, Jupiter's on Solana, and a token of Coinbase that is in
  // no list and that the app found on Base
  {
    const search = page.getByLabel('ETFs suchen');
    const stock = (name: string) => etfs.filter({ has: page.locator('.pool-pair strong', { hasText: new RegExp(`^${name}$`) }) });
    await etfGroups.getByRole('button', { name: 'Aktien', exact: true }).click();
    await until('nur Aktien', async () => {
      const kinds = await etfs.locator('.fee-pill').allInnerTexts();
      return kinds.length >= 20 && kinds.every((kind) => kind === 'Aktie' || kind === 'Vorbörslich');
    });
    await until('neuer Token von Coinbase gefunden', async () => /davon 1 neu auf Base gefunden/.test(await page.locator('.etf-finder .finder-state').innerText()), 60);
    await shot('13k-aktien');
    await search.fill('nvidia');
    const nvda = stock('NVDA').filter({ hasText: 'Robinhood' });
    await until('Kurs von NVDA', async () => (await nvda.count()) === 1 && (await nvda.innerText()).includes('135,30 $'), 30);
    const nvdaText = await nvda.innerText();
    for (const part of ['Aktie', 'NVIDIA', 'Robinhood Chain', '1,4 Mio. $', '5,7 Mio. $']) assert.ok(nvdaText.includes(part), `NVDA: ${part}\n${nvdaText}`);
    assert.equal(await nvda.getByRole('button', { name: 'NVDA kaufen' }).count(), 1);
    // xStocks' NVIDIA: on Solana (price of Jupiter) and on X Layer in one card
    const nvdax = stock('NVDAx').filter({ hasText: 'xStocks' });
    await until('NVDAx auf Solana', async () => /Solana: 2,2 Mio\. \$/.test(await nvdax.innerText()), 30);
    assert.match(await nvdax.innerText(), /X Layer als wNVDAx/);
    await shot('13l-aktien-nvidia');
    // X Layer, which DexScreener does not know: the price of GeckoTerminal
    await search.fill('tsmc x layer');
    await until('Kurs auf X Layer', async () => (await stock('TSMx').count()) === 1 && (await stock('TSMx').innerText()).includes('245,50 $'), 30);
    // the found one: its card says who issues it, its logo is not the one of a coin
    await search.fill('zett test');
    await until('Karte des gefundenen Tokens', async () => (await etfs.count()) === 1 && (await etfs.first().innerText()).includes('ZZTc'));
    const found = await etfs.first().innerText();
    for (const part of ['Zett Test, Inc.', '206,15 $', '211 Tsd. $', 'Coinbase', 'Base']) assert.ok(found.includes(part), `gefundener Token: ${part}\n${found}`);
    // AMC: the V3 pool against USDG counts, not the larger one against a meme coin; RGTI has only a pool in name
    await search.fill('amc entertainment robinhood');
    await until('AMC', async () => (await stock('AMC').count()) === 1 && (await stock('AMC').innerText()).includes('104 Tsd. $'), 30);
    await search.fill('rigetti robinhood');
    await until('RGTI', async () => (await stock('RGTI').count()) === 1 && /Noch kein DEX-Pool auf den Chains der App/.test(await stock('RGTI').innerText()), 30);
    assert.equal(await stock('RGTI').getByRole('button', { name: 'RGTI kaufen' }).count(), 0, 'ohne echten Pool kein „Kaufen“');
    // Hyperliquid's perps on shares and on companies before their listing, with the names the exchanges give them
    await search.fill('');
    await search.press('Enter');
    const rows = page.locator('section.hl-card ol.hl-list > li.hl-market');
    await until('Aktien auf Hyperliquid', async () => (await rows.count()) === 9, 30);
    const names = await rows.locator('.pool-pair strong').allInnerTexts();
    assert.deepEqual(names, ['TSLA', 'ANT', 'OPENAI', 'AMD', 'SKHYNIX', 'NVDAX', 'UNITY', 'AVGO', 'TENCENT'], 'am meisten gehandelt zuerst');
    const openai = await rows.nth(2).innerText();
    assert.ok(/Vorbörslich/.test(openai) && /Mrd\. \$/.test(openai) && /Noch an keiner Börse/.test(openai), openai);
    await shot('13m-aktien-hyperliquid');
    await rows.filter({ hasText: 'NVDAX' }).getByRole('button', { name: 'NVDAx auf HyperEVM im ETF-Katalog', exact: true }).click();
    await until('NVDAx im Katalog', async () => (await etfs.count()) === 1 && (await etfs.first().innerText()).includes('xStocks'));
    await search.fill('');
    await search.press('Enter');
    await etfGroups.getByRole('button', { name: 'Alle', exact: true }).click();
    await until('wieder alle', async () => (await paxGold.count()) === 1);
    // (the market's price of the tokens in the pools on screen is asked as well, src/market-price.ts: once each)
    const alone = apiCalls.slice(callsBefore).flatMap((call) => /^https:\/\/api\.dexscreener\.com\/token-pairs\/v1\/robinhood\/(0x[0-9a-f]{40})$/i.exec(call.url)?.[1]?.toLowerCase() ?? []);
    const unsure = ['0x05a3d1cd21d0c88145e82600e62e7e496e0f222b', '0x284358abc07f9359f19f4b5b4ac91901be2597ba']; // AMC, RGTI
    // (and the pools of a fund whose row is open, src/app/pool-lookup.ts: once more each; here every row opens by itself)
    const open = (token: string) => fundAddresses().has(`4663:${token}`);
    const others = alone.filter((token) => !unsure.includes(token) && !open(token));
    const often = (token: string) => alone.filter((entry) => entry === token).length;
    assert.ok(unsure.every((token) => alone.includes(token) && often(token) <= 3), `AMC und RGTI einzeln gefragt: ${alone.join(', ')}`);
    assert.ok(alone.filter((token) => !unsure.includes(token)).every((token) => often(token) <= (open(token) ? 2 : 1)), `nichts doppelt: ${alone.join(', ')}`);
    assert.ok(others.length <= 6, `sonst nur die Token der Pools auf dem Bildschirm: ${others.join(', ')}`);
  }
  ok('Aktien: Kurs und Liquidität von DexScreener und Jupiter, nur echte Pools zählen (AMC, RGTI), neuer Token von Coinbase selbst gefunden, Aktien und vorbörsliche Firmen auf Hyperliquid');

  // ETF: the markets of Hyperliquid (perps of the HIP-3 DEXes and of Hyperliquid's own, fund and gold tokens on
  // HyperCore) under the catalog, with the same group and search; only shown, the button "Hyperliquid" opens the market in the browser
  {
    const hl = page.locator('section.hl-card');
    const markets = hl.locator('ol.hl-list > li.hl-market');
    await until('Märkte von Hyperliquid', async () => (await markets.count()) === 10, 60);
    assert.ok(apiCalls.some((call) => call.url === 'https://api.hyperliquid.xyz/info' && /"type":"metaAndAssetCtxs","dex":"xyz"/.test(call.body)), 'Märkte von XYZ gefragt');
    assert.match(await hl.locator('.hl-count').innerText(), /^31 Märkte auf Hyperliquid · 24 Perps, 7 Token auf HyperCore · 6 eingestellte ausgeblendet$/);
    const nasdaq = await markets.first().innerText();
    assert.ok(/XYZ100[\s\S]*Perp[\s\S]*Nasdaq 100 · XYZ/.test(nasdaq), nasdaq);
    assert.equal(await markets.first().locator('.pool-stat').count(), 6, 'Volumen, Open Interest, Funding, Hebel, Art, Sicherheit');
    assert.match(await hl.locator('.hl-state').innerText(), /^Kurse, Volumen und Funding von Hyperliquid, Stand /);
    await hl.getByRole('button', { name: /^Mehr von Hyperliquid/ }).click();
    await until('alle 31', async () => (await markets.count()) === 31);
    // the search field above was left with Enter just before: its timer must not fold the list again
    await page.waitForTimeout(400);
    assert.equal(await markets.count(), 31, 'die Liste bleibt offen');
    // the search of the tab finds them by German words, the group of the tab chooses them
    await page.getByLabel('ETFs suchen').fill('öl');
    await until('Öl auf Hyperliquid', async () => (await markets.count()) === 1 && (await markets.first().innerText()).includes('Rohöl WTI'));
    await page.getByLabel('ETFs suchen').fill('hyperliquid');
    await until('alle Märkte, dazu die Aktie von Hyperliquid Strategies', async () => (await markets.count()) === 10 && (await etfs.count()) === 1 && (await etfs.first().innerText()).includes('Hyperliquid Strategies'));
    await shot('13j-etf-hyperliquid');
    // the doubt about HyperCore's "SPY"
    const spy = markets.filter({ has: page.locator('.pool-pair strong', { hasText: /^SPY$/ }) });
    await page.getByLabel('ETFs suchen').fill('spy');
    await until('SPY auf HyperCore', async () => (await spy.count()) === 1);
    assert.match(await spy.locator('.hl-warning').innerText(), /Herausgeber unbekannt/);
    assert.match(await spy.innerText(), /Gehandelt gegen\s+USDC/);
    await page.getByLabel('ETFs suchen').fill('');
    await page.getByLabel('ETFs suchen').press('Enter');
    await page.locator('.segmented.etf-groups').getByRole('button', { name: 'Edelmetalle', exact: true }).click();
    await until('Gold auf Hyperliquid', async () => {
      const kinds = await markets.locator('.fee-pill').allInnerTexts();
      return kinds.length === 4 && kinds.every((kind) => kind === 'Gold');
    });
    // Tether Gold on HyperCore is the catalog's XAUt0 on HyperEVM: "Auf HyperEVM" shows its card
    const xaut = markets.filter({ has: page.locator('.pool-pair strong', { hasText: /^XAUT0$/ }) });
    await xaut.getByRole('button', { name: 'XAUt0 auf HyperEVM im ETF-Katalog' }).click();
    await until('XAUt0 im Katalog', async () => {
      const text = await page.locator('ol.etf-list').innerText().catch(() => '');
      return text.includes('XAUt0') && text.includes('HyperEVM');
    });
    // the market's page on Hyperliquid, in the phone's browser
    await page.getByLabel('ETFs suchen').fill('');
    await page.getByLabel('ETFs suchen').press('Enter');
    await page.locator('.segmented.etf-groups').getByRole('button', { name: 'USA', exact: true }).click();
    await hl.getByRole('button', { name: 'S&P 500 (xyz:SP500) auf Hyperliquid öffnen' }).click();
    await until('Seite von Hyperliquid', async () => (await page.evaluate(() => (window as any).__browser)) === 'https://app.hyperliquid.xyz/trade/xyz:SP500', 10);
    await page.locator('.segmented.etf-groups').getByRole('button', { name: 'Alle', exact: true }).click();
    await until('wieder alle', async () => (await paxGold.count()) === 1);
  }
  ok('ETFs & Aktien: Märkte auf Hyperliquid (Perps von XYZ, EntropyIO, Paragon und Hyperliquid, Token auf HyperCore mit Warnung), Gruppe und Suche des Reiters, XAUt0 auf HyperEVM im Katalog');

  // "Pools": the pool finder with the token's pools on all its chains; PAXG/XAUt is in it, as precious metal
  await paxGold.getByRole('button', { name: 'Pools mit PAXG', exact: true }).click();
  await page.locator('section.pool-finder').waitFor();
  assert.equal(await page.getByLabel('Pools suchen').inputValue(), '');
  const onlyPaxg = page.locator('section.pool-finder').getByRole('button', { name: /mit PAXG/ });
  await onlyPaxg.waitFor();
  const goldPool = page.locator('ol.pool-list > li.pool', { hasText: 'PAXG/XAUt' });
  await goldPool.waitFor();
  assert.ok((await goldPool.innerText()).includes('Gold/Gold'));
  assert.ok((await page.locator('ol.pool-list > li.pool').allInnerTexts()).every((text) => text.includes('PAXG')), 'nur Pools mit PAXG');
  await onlyPaxg.click();
  await onlyPaxg.waitFor({ state: 'detached' });
  await poolGroups.getByRole('button', { name: 'Edelmetalle', exact: true }).click();
  await until('Gruppe Edelmetalle', async () => (await page.locator('ol.pool-list > li.pool').count()) >= 1);
  assert.ok((await page.locator('ol.pool-list').innerText()).includes('PAXG/XAUt'));
  await shot('13e-pools-edelmetalle');
  await poolGroups.getByRole('button', { name: 'Alle', exact: true }).click();
  ok('Pool-Finder: Gruppen Edelmetalle, Rohstoffe, ETFs; Pools der Token nur über ihre Adresse');

  // "Kaufen": the swap with PAXG as the target; no balance on Ethereum here, so the way there (bridge)
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
  await paxGold.getByRole('button', { name: 'PAXG kaufen' }).click();
  const missing = page.locator('.swap-preset-missing');
  await missing.waitFor();
  assert.ok((await missing.innerText()).includes('PAXG kaufen auf Ethereum'));
  await until('kein Guthaben auf Ethereum', async () => (await missing.innerText()).includes('Kein Guthaben auf Ethereum'), 60);
  await missing.getByRole('button', { name: 'Anderen Token tauschen' }).click();
  await page.locator('.swap-card select[aria-label="Von"]').waitFor();
  ok('ETF kaufen: Swap mit dem Token als Ziel, ohne Guthaben auf der Chain der Weg über die Bridge');
  await gotoTab('Pools');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /Pools/ }).click();
}

// ================================================================== solana
console.log('\n=== Solana: Wallet, Senden, Tauschen über mehrere Quellen, ETF auf Solana kaufen ===');
// money that comes by itself while the wallet sends nothing on its chain: looked for at the end of this part
await (await (d.usdc.connect(d.deployer) as Contract).mint(bot.address, usdc('33'))).wait();
{
  await gotoTab('Übersicht');
  const solCard = page.locator('section.solana-card');
  const solTotal = async () => solCard.locator('.solana-total').innerText();
  // the seed phrase's account 3 on Solana (Phantom's path), 2 SOL at 150 $
  await until('Solana-Guthaben', async () => /^300,00\s\$$/.test(await solTotal()), 60);
  await solCard.getByRole('button', { name: 'Solana-Adresse kopieren' }).click();
  assert.equal(await page.evaluate(() => (window as any).__copied), SOL_PAIR.address, 'Adresse wie in Phantom (Konto 3)');
  assert.match(await totalParts(), /Solana[\s\S]*?300,00 \$/, 'Solana im Gesamtguthaben');
  // the address with its code: the same button as for the EVM chains, then the choice
  await onSolana('Empfangen');
  await page.locator('.dialog', { hasText: SOL_PAIR.address.slice(0, 4) }).waitFor();
  await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).or(page.locator('.dialog').getByRole('button', { name: 'Abbrechen' })).first().click();
  await shot('39-solana-wallet');

  // staked SOL: the best yield on the card, the tokens in the dialog, a tap leads to the swap with the token to buy
  const staking = solCard.locator('.solana-staking');
  assert.match((await staking.innerText()).replace(/[\u00a0\u202f]/g, ' '), /SOL staken: etwa 5,22 % im Jahr/);
  await staking.getByRole('button', { name: 'SOL staken' }).click();
  const stakes = page.locator('.dialog .staking-option');
  assert.deepEqual(await stakes.locator('strong').allInnerTexts(), ['JupSOL', 'JitoSOL'], 'nach Ertrag sortiert');
  await shot('39a-sol-staken');
  await page.locator('.dialog').getByRole('button', { name: 'SOL gegen JupSOL tauschen' }).click();
  await until('Tausch auf Solana mit JupSOL als Ziel', async () => /JupSOL/.test(await page.locator('section.solana-swap').innerText()), 20);
  assert.equal(await page.locator('.dialog').count(), 0, 'der Dialog ist zu');
  await gotoTab('Übersicht');

  // send: refused to the own address, then 0,25 SOL to another wallet, signed by the app and checked by the node
  const RECIPIENT = newSolanaKeypair().address;
  await onSolana('Senden');
  const dialog = page.locator('.dialog');
  await dialog.getByLabel('Empfänger').fill(SOL_PAIR.address);
  await dialog.getByLabel('Betrag', { exact: true }).fill('0,25');
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await dialog.getByText('Das ist die eigene Adresse').waitFor();
  await dialog.getByLabel('Empfänger').fill(RECIPIENT);
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await page.getByRole('dialog', { name: 'Senden bestätigen' }).waitFor();
  const sendText = await dialog.innerText();
  assert.ok(sendText.includes('0,25 SOL') && sendText.includes(RECIPIENT) && /Gebühr 0,0000\d+ SOL/.test(sendText), sendText);
  await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
  await until('SOL angekommen', async () => solana.lamports(RECIPIENT) === 250_000_000n, 60);
  const sendFee = 1_750_000_000n - solana.lamports(SOL_PAIR.address);
  assert.ok(sendFee >= 5_000n && sendFee < 50_000n, `Gebühr ${sendFee} Lamports`);
  assert.equal(((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === 'Senden auf Solana').length, 1, 'Senden mit Fingerabdruck/PIN');
  await until('Guthaben nach dem Senden', async () => /^262,[45]\d\s\$$/.test(await solTotal()), 60);
  // an address that only looks like the one just sent to: the same alarm as on the EVM chains
  const solTwin = `${RECIPIENT.slice(0, 20)}${RECIPIENT[20] === 'A' ? 'B' : 'A'}${RECIPIENT.slice(21)}`;
  await onSolana('Senden');
  await dialog.getByLabel('Empfänger').fill(solTwin);
  await dialog.getByText('Vorsicht: Diese Adresse sieht fast aus wie').waitFor();
  await dialog.locator('.send-choice.recent', { hasText: RECIPIENT.slice(0, 4) }).click();
  await dialog.getByText('Schon 1-mal dorthin gesendet').waitFor();
  await shot('39c-solana-senden');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  ok(`Solana: Wallet aus der Seed-Phrase wie Phantom, Guthaben im Gesamtguthaben, 0,25 SOL gesendet (simuliert, signiert, bestätigt; Gebühr ${sendFee} Lamports)`);

  // swap SOL -> USDC: all sources asked, Raydium and Relay without a way, Jupiter's transaction checked by simulation
  // from the token itself: its page offers to send and to swap it
  await page.locator('.tokens-card .solana-token', { hasText: 'SOL' }).first().click();
  await page.getByRole('dialog', { name: 'SOL auf Solana' }).getByRole('button', { name: 'Tauschen' }).click();
  await page.locator('.swap-modes').getByRole('button', { name: 'Solana' }).waitFor();
  const swap = page.locator('section.solana-swap');
  await swap.getByLabel('Zu').waitFor();
  assert.equal(await swap.getByLabel('Von').inputValue(), '11111111111111111111111111111111', 'zahlt mit SOL');
  await swap.getByLabel('Zu').selectOption(USDC_MINT);
  await swap.getByLabel('Betrag', { exact: true }).fill('0,5');
  const plan = swap.locator('.solana-plan');
  // two ways: the second one taken by hand, it does not go, and the first one stands there to go on with
  raydiumOffers = true;
  await swap.getByRole('button', { name: 'Angebote holen' }).click();
  await plan.waitFor({ timeout: 30_000 });
  const solWay = (id: string) => plan.locator(`.swap-way[data-id="${id}"]`);
  assert.match(await solWay('jupiter').innerText(), /^Jupiter\s*bester Weg\n75$/);
  assert.match((await solWay('raydium').innerText()).replace(/[\u00a0\u202f]/g, ' '), /^Raydium\n74,625\n0,3[78] \$ weniger \(0,5 %\)$/);
  await solWay('raydium').click();
  await plan.getByRole('button', { name: 'Tauschen über Raydium' }).waitFor({ timeout: 10_000 });
  assert.match(await plan.innerText(), /^Mindestens 74,25\d* USDC · über Raydium/);
  await shot('40c-solana-weg-gewaehlt');
  await plan.getByRole('button', { name: 'Tauschen über Raydium' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tauschen auf Solana' });
  assert.match(await sheet.innerText(), /Über Raydium, selbst gewählt\./);
  await sheet.getByRole('button', { name: 'Tauschen', exact: true }).click();
  await until('die übrigen Wege nach der Absage', async () => (await solWay('raydium').locator('.swap-way-warning').innerText().catch(() => '')) === '⚠ eben gescheitert', 60);
  assert.match(await swap.locator('.warning[role="alert"]').innerText(), /^Der Weg hat die Prüfung nicht bestanden, getauscht ist nichts\. Raydium: kein Weg$/);
  assert.equal(await plan.locator('.swap-way.chosen').getAttribute('data-id'), 'jupiter', 'der nächste Weg ist vorgewählt');
  await plan.getByRole('button', { name: 'Tauschen über Jupiter' }).waitFor();
  await shot('40d-solana-weg-gescheitert');
  assert.equal(solana.landed.length, 1, 'nichts gesendet');
  raydiumOffers = false;
  await swap.getByRole('button', { name: 'Angebote holen' }).click();
  await until('Angebot ohne Raydium', async () => (await solWay('raydium').getAttribute('class').catch(() => ''))?.includes('failed') ?? false, 30);
  await plan.locator('.solana-ways-refused:not([open]) > summary').click();
  const planText = await plan.innerText();
  assert.equal(await swap.locator('.swap-box.get .swap-out.quoted').innerText(), '75');
  assert.ok(planText.includes('USDC') && planText.includes('Jupiter') && planText.includes('Orca Whirlpool'), planText);
  assert.equal(await plan.locator('.swap-way.failed').count(), 3, 'Raydium, Relay und die Händler ohne Weg');
  assert.match(planText, /Händler\s+kein Angebot/);
  assert.match(planText, /Raydium\s+kein Weg/);
  assert.ok(!planText.includes('ROUTE_NOT_FOUND') && planText.includes('Für dieses Paar hat Relay gerade keinen Weg.'), planText);
  await shot('40-solana-tauschen');
  await plan.getByRole('button', { name: 'Tauschen über Jupiter' }).click();
  await page.getByRole('dialog', { name: 'Tauschen auf Solana' }).getByRole('button', { name: 'Tauschen', exact: true }).click();
  await until('USDC auf Solana', async () => solana.tokenBalance(SOL_PAIR.address, USDC_MINT) === 75_000_000n, 60);
  const swapCost = 1_250_000_000n - solana.lamports(SOL_PAIR.address);
  // fee and the new token account (rent)
  assert.ok(swapCost > 2_039_280n && swapCost < 2_100_000n, `Kosten ${swapCost} Lamports`);
  assert.equal(solana.landed.length, 2, 'zwei Transaktionen auf Solana');
  await gotoTab('Übersicht');
  await until('USDC auf Solana in der Token-Liste', async () => (await page.locator('.tokens-card .wallet-token', { hasText: /^USDC[\s\S]*Solana/ }).count()) === 1, 60);
  assert.match(await page.locator('.tokens-card .wallet-token', { hasText: /^USDC[\s\S]*Solana/ }).innerText(), /[\d.]+,\d\d\s\$/);
  // the same coin on several chains is one line; behind it, how much is where
  await page.locator('.tokens-card .wallet-coin', { hasText: /^USDC/ }).click();
  assert.match((await page.locator('.dialog .coin-places').innerText()).replace(/[\u00a0\u202f]/g, ' '), /USDC\s+Solana\s+75,00 \$/);
  await shot('40b-usdc-auf-mehreren-chains');
  await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
  ok('Solana-Tausch: Jupiter, Raydium und Relay gefragt, Jupiters Transaktion vor dem Signieren geprüft und simuliert, 0,5 SOL → 75 USDC; ein selbst gewählter Weg, der nicht geht, kostet nichts und macht dem nächsten Platz');

  // idle dollars can earn interest: the row names Jupiter Lend's rate, the dialog leads into the swap USDC -> jlUSDC
  const lending = solCard.locator('.solana-lending');
  await until('Zinsangebot auf der Solana-Karte', async () => /USDC verzinsen: etwa 4,\d+\s% im Jahr/.test(await lending.innerText().catch(() => '')), 30);
  await lending.getByRole('button', { name: 'Verzinsen' }).click();
  const lendDialog = page.getByRole('dialog', { name: 'Dollar verzinsen' });
  assert.deepEqual(await lendDialog.locator('.staking-option strong').allInnerTexts(), ['USDG', 'USDC', 'USDT'], 'nur Dollar, der beste Zins zuerst');
  assert.match(await lendDialog.innerText(), /USDC\n3\d\d,\d+ Mio\. \$ verliehen, \d+,\d+ Mio\. \$ sofort abhebbar · frei 75/);
  await shot('40a-solana-zinsen');
  await lendDialog.getByRole('button', { name: 'USDC gegen jlUSDC tauschen' }).click();
  await swap.getByLabel('Zu').waitFor();
  assert.deepEqual([await swap.getByLabel('Von').inputValue(), await swap.getByLabel('Zu').inputValue()], [USDC_MINT, '9BEcn9aPEmhSPbPQeFGjidRiEKki46fVQDyPpSQXPA2D'], 'Tausch USDC in jlUSDC vorbereitet');
  ok('Dollar auf Solana verzinsen: Zeile mit dem Zins von Jupiter Lend, Übersicht je Dollar-Token, „Verzinsen“ öffnet den Tausch in jlUSDC');

  // the ETF tab buys PAXG on Solana: the swap opens in the Solana mode with PAXG as the target
  await gotoTab('Pools');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
  const paxgCard = page.locator('ol.etf-list > li.etf', { hasText: 'PAX Gold' }).first();
  await paxgCard.getByRole('button', { name: 'PAXG auf Solana kaufen' }).click();
  await swap.getByLabel('Zu').waitFor();
  assert.equal(await page.locator('nav.tabbar [aria-selected="true"]').getAttribute('aria-label'), 'Swap');
  assert.equal(await swap.getByLabel('Zu').inputValue(), PAXG_SOL, 'PAXG auf Solana als Ziel');
  ok('ETF auf Solana kaufen: der Swap öffnet sich im Modus Solana mit dem Token als Ziel');

  await page.locator('.swap-modes').getByRole('button', { name: 'Tauschen', exact: true }).click();

  // positions on Solana: the pools of GLDx from the ETF tab (Orca answers with its real list, Raydium has none), the
  // form to open one, and a real Orca position of GLDx/USDC (its accounts from mainnet) that the wallet's search finds
  type FixtureAccount = { address: string; owner: string; lamports: string; data: string };
  const fixtureAccount = (entry: FixtureAccount) => ({ lamports: BigInt(entry.lamports), owner: entry.owner, data: decodeBase64(entry.data) });
  const accountFixture = (name: string) => JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', `${name}.json`), 'utf8')) as FixtureAccount;
  for (const name of ['solana-orca-pool', 'solana-orca-position', 'solana-orca-tickarray-lower', 'solana-orca-tickarray-upper']) {
    const entry = accountFixture(name);
    solana.setAccount(entry.address, fixtureAccount(entry));
  }
  const mints = JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'solana-mints.json'), 'utf8')) as FixtureAccount[];
  solana.setAccount(GLDX_SOL, fixtureAccount(mints.find((entry) => entry.address === GLDX_SOL)!), 8);
  const ORCA_POOL = accountFixture('solana-orca-pool').address;
  const ORCA_POSITION = accountFixture('solana-orca-position').address;
  const ORCA_NFT = parseOrcaPosition(ORCA_POSITION, fixtureAccount(accountFixture('solana-orca-position')).data).mint;
  solana.addMint(ORCA_NFT, 0, TOKEN_2022_PROGRAM);
  solana.setTokens(SOL_PAIR.address, ORCA_NFT, 1n, TOKEN_2022_PROGRAM);

  // Byreal's pool of SPYx with its vaults (30 SPYx and 20,000 USDC): a node that names none of its pools counts as silent
  {
    const { spyxPool, spyxConfig } = byrealSpyx;
    for (const { address, owner, lamports, data } of [spyxPool, spyxConfig]) solana.setAccount(address, { lamports: BigInt(lamports), owner, data: decodeBase64(data) });
    const pool = parseClmmPool('byreal', spyxPool.address, decodeBase64(spyxPool.data));
    for (const [vault, mint, amount] of [[pool.vaultA, pool.mintA, 30n * 10n ** 8n], [pool.vaultB, pool.mintB, 20_000n * 10n ** 6n]] as const) {
      const data = new Uint8Array(165);
      data.set(publicKeyBytes(mint), 0);
      data.set(u64Bytes(amount), 64);
      data[108] = 1;
      solana.setAccount(vault, { lamports: 2_039_280n, owner: TOKEN_PROGRAM, data });
    }
  }
  // what DexScreener knows of Orca's pool: 100 $ in its last hour (the dialog reads the pool, the finder shows it later)
  const orcaTrading = { pairAddress: accountFixture('solana-orca-pool').address, priceUsd: '150', volume: { h24: 90_000, h6: 20_000, h1: 100 }, liquidity: { usd: 160_000 } };
  solanaPairs = [orcaTrading];
  await gotoTab('Pools');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
  await page.getByLabel('ETFs suchen').fill('gldx');
  const gldxCard = page.locator('ol.etf-list > li.etf', { has: page.getByRole('button', { name: 'Pools mit GLDx auf Solana' }) });
  await until('GLDx in der Liste', async () => (await gldxCard.count()) === 1, 30);
  await gldxCard.getByRole('button', { name: 'Pools mit GLDx auf Solana' }).click();
  const poolsDialog = page.getByRole('dialog', { name: 'GLDx: Pools auf Solana' });
  await until('Pools auf Solana', async () => (await poolsDialog.locator('.solana-pool').count()) === 2, 30);
  const poolRows = await poolsDialog.locator('.solana-pool').allInnerTexts();
  assert.match(poolRows[0]!, /GLDx\/USDC[\s\S]*Orca · 0,04 % · Pool-Schnitt \d[\s\S]*±0,5 %[\s\S]*±10 %[\s\S]*TVL \d/, poolRows[0]);
  assert.match(poolRows[1]!, /GLDx\/PAXG[\s\S]*Orca · 0,01 %/, poolRows[1]);
  assert.ok(apiCalls.some((call) => call.url.includes(`mint1=${GLDX_SOL}`)), 'Raydium gefragt');
  assert.equal(apiCalls.filter((call) => call.url.startsWith('https://dlmm.datapi.meteora.ag/') && call.url.includes(GLDX_SOL)).length, 2, 'Meteora gefragt, GLDx als erster und als zweiter Token');
  assert.equal(await poolsDialog.getByText(/antwortet gerade nicht|antworten gerade nicht/).count(), 0);
  // the APR of each range right in the row, once the pool is read (the same numbers as in the finder)
  await until('APR je Range im Dialog', async () => !/liest die Liquidität/.test(await poolsDialog.locator('.solana-pool').first().innerText()), 30);
  console.log(`  ${(await poolsDialog.locator('.solana-pool').first().innerText()).replace(/\s+/g, ' ')}`);
  await shot('42-solana-pools');
  await poolsDialog.getByRole('button', { name: 'In GLDx/USDC (Orca) anlegen' }).click();
  const createDialog = page.getByRole('dialog', { name: 'GLDx/USDC auf Orca anlegen' });
  await createDialog.waitFor();
  // laid out like the form of the EVM chains: both tokens, the same proposals for the range and a free field
  assert.match(await createDialog.innerText(), /GLDx \(nichts im Wallet\)[\s\S]*USDC \(im Wallet 75\)/);
  assert.equal(await createDialog.getByLabel('Betrag GLDx').isDisabled(), true, 'GLDx liegt nicht in der Wallet');
  // (below each width what it would earn, once the pool is read)
  assert.deepEqual((await createDialog.locator('.solana-range-chips button').allInnerTexts()).map((text) => text.split('\n')[0]!.replace(/\s/g, ' ')), ['±0,5 %', '±1,5 %', '±3,5 %', '±10 %', 'Automatisch']);
  // the shares stand at both tokens, grey where the wallet has nothing
  assert.deepEqual(await createDialog.locator('.share-buttons').evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll('button')].map((button) => `${button.textContent}${button.disabled ? ' (grau)' : ''}`).join(' '))), [
    '25 % (grau) 50 % (grau) 75 % (grau) Max (grau)',
    '25 % 50 % 75 % Max',
  ]);
  const usdcField = createDialog.getByLabel('Betrag USDC', { exact: true });
  for (const [button, text] of [['25 % USDC', '18,75'], ['50 % USDC', '37,5'], ['75 % USDC', '56,25'], ['Max USDC', '75']] as const) {
    await createDialog.getByRole('button', { name: button, exact: true }).click();
    assert.equal(await usdcField.inputValue(), text, button);
  }
  // what it costs, read from the pool: the rent of the position comes back, that of a missing tick array does not
  const costs = createDialog.locator('.create-costs');
  await until('Kosten im Formular', async () => /kommt beim Auflösen zurück/.test(await costs.innerText().catch(() => '')), 30);
  assert.match(await costs.innerText(), /Miete der Position \(0,00\d+ SOL\), kommt beim Auflösen zurück/);
  await until('Einsatz in Dollar', async () => /Einsatz ≈ 75,00\s\$/.test(await createDialog.innerText()), 10);
  await createDialog.locator('.solana-range-chips').getByRole('button', { name: '±10 %' }).click();
  assert.equal(await createDialog.getByLabel('Range in Prozent').inputValue(), '10');
  await until('Range ±10 %', async () => /Range: 30\d,?\d* bis 3[67]\d,?\d* USDC je GLDx/.test(await createDialog.innerText()), 20);
  await until('neue Tick-Arrays', async () => /kostet diese Range einmalig, kommt nicht zurück[\s\S]*Tick-Array/.test(await costs.innerText()), 20);
  await shot('43a-solana-anlegen-kosten');
  // a width of one's own
  await createDialog.getByLabel('Range in Prozent').fill('2,75');
  assert.equal(await createDialog.locator('.solana-range-chips .selected').count(), 0, 'keiner der Vorschläge');
  await until('eigene Range', async () => /Range: 32\d,?\d* bis 34\d,?\d* USDC je GLDx/.test(await createDialog.innerText()), 20);
  await usdcField.fill('100');
  await createDialog.getByRole('button', { name: 'Anlegen' }).click();
  await createDialog.getByText('So viel USDC hat die Wallet nicht.').waitFor();
  await shot('43-solana-anlegen');
  await createDialog.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByLabel('ETFs suchen').fill('');
  await page.getByLabel('ETFs suchen').press('Enter');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /Pools/ }).click();
  ok('Pools auf Solana: der ETF-Reiter fragt die Börsen dort (echte Antwort von Orca für GLDx), „Anlegen“ öffnet das Formular mit den Token der Wallet');

  // the wallet's search finds the position (its NFT is in the wallet) and adds it in "Nur beobachten"
  await gotoTab('Positionen');
  const solPositions = page.locator('section.solana-positions');
  await solPositions.waitFor();
  const solPosition = solPositions.locator('section.solana-position');
  assert.equal(await solPosition.count(), 0, 'noch keine Solana-Position');
  await solPositions.getByRole('button', { name: 'Positionen der Solana-Wallet suchen' }).click();
  await until('Solana-Position gefunden', async () => (await solPosition.count()) === 1, 30);
  await until('Solana-Position gelesen', async () => (await solPosition.locator('.range-track.in').count()) === 1, 30);
  // built like the cards of the EVM chains
  for (const part of ['.position-head h2', '.position-head .position-worth strong', '.position-stats .stat-apr strong', '.rewards-hero', '.range-box .range-track.in .range-marker', '.position-ops .op.increase-position', '.info-row', '.position-actions']) {
    assert.ok((await solPosition.locator(part).count()) >= 1, `Karte: ${part}`);
  }
  assert.deepEqual(await solPosition.locator('.position-ops .op').allInnerTexts(), ['Abholen', 'Erhöhen', 'Mehr', 'Verringern', 'Auflösen']);
  const positionText = await solPosition.innerText();
  assert.ok(positionText.includes('GLDx/USDC') && positionText.includes('Orca · Solana'), positionText);
  assert.match(positionText, /32\d,\d+\s+336,\d+\s+34\d,\d+\s+USDC je GLDx[\s\S]*Beim Rebalance\s+±[\d,]+ % um den Preis \(jetzt 3\d\d,\d+ – 3\d\d,\d+\)/, positionText);
  assert.match(positionText, /OFFENE GEBÜHREN[\s\S]*[\d.,]+\s\$/i, positionText);
  await solPosition.locator('details.solana-value summary').click();
  assert.match(await solPosition.locator('details.solana-value').innerText(), /In der Position[\s\S]*[\d.,]+ GLDx \([\d.,]+\s\$\) \+ [\d.,]+ USDC[\s\S]*Miete \(kommt zurück\)/i);
  await solPosition.locator('details.solana-value summary').click();
  await until('APR live der Solana-Position', async () => /APR LIVE\s+[\d.,]+\s?%/i.test(await solPosition.locator('.position-stats').innerText()), 30);
  const savedSolana = async () => JSON.parse((await storage()).solanaPositions ?? '[]') as { dex: string; pool: string; mint: string; mode: string; job?: unknown; lastError?: string }[];
  assert.deepEqual((await savedSolana()).map((slot) => [slot.dex, slot.pool, slot.mint, slot.mode]), [['orca', ORCA_POOL, ORCA_NFT, 'beobachten']]);
  await shot('44-solana-position');

  // "Range & APR": the APR of each width and what is left of it after the rebalances, the best one marked
  await solPosition.getByRole('button', { name: 'Range & APR' }).click();
  const rangeForm = page.locator('.dialog', { hasText: 'Range & APR · GLDx/USDC' });
  const aprRows = rangeForm.locator('button.apr-row');
  await until('Range & APR der Solana-Position', async () => (await aprRows.count()) >= 9, 30);
  const aprTable = (await aprRows.allInnerTexts()).map((row) => row.split('\n').map((cell) => cell.trim()).filter(Boolean));
  const aprs = aprTable.map((row) => Number(row.find((cell) => /^[\d.,]+ %$/.test(cell))!.replace(/[^\d,]/g, '').replace(',', '.')));
  assert.ok(aprs.every((apr, i) => apr > 0 && (i === 0 || apr <= aprs[i - 1]!)), aprTable.map((row) => row.join(' | ')).join('\n'));
  assert.ok(aprTable.every((row) => /^[+−]?[\d.]+(,\d+)? %$/.test(row.at(-1)!)), aprTable.map((row) => row.join(' | ')).join('\n'));
  assert.equal(await rangeForm.locator('button.apr-row.best').count(), 1, 'die beste Breite ist markiert');
  assert.match(await rangeForm.innerText(), /Schwankung des Paars \d+ % im Jahr/);
  await shot('44b-solana-range-apr');
  // below and above of different width, by hand
  const settingsOf = async () => (await savedSolana())[0] as unknown as { waitSeconds: number; autoRange?: boolean; compoundAuto?: boolean; rangePercent: number; rangeBelow?: number; rangeAbove?: number };
  await rangeForm.getByLabel('Abstand nach unten in Prozent').fill('3');
  await rangeForm.getByLabel('Abstand nach oben in Prozent').fill('8');
  await rangeForm.getByRole('button', { name: 'Speichern' }).click();
  await until('eigene Range gespeichert', async () => (await settingsOf()).rangeBelow === 3 && (await settingsOf()).rangeAbove === 8, 10);
  assert.ok((await settingsOf()).rangePercent > 3 && (await settingsOf()).rangePercent < 8);
  await until('eigene Range auf der Karte', async () => /Beim Rebalance\s+−3 % \/ \+8 % um den Preis/.test(await solPosition.innerText()), 10);
  await shot('44a-solana-eigene-range');

  // the bot's settings, as on the EVM chains: width "automatisch", the waiting time and the compound in a dialog
  assert.deepEqual([(await settingsOf()).waitSeconds, (await settingsOf()).compoundAuto], [30, true], 'neue Position: 30 s Wartezeit, Compound automatisch');
  await solPosition.getByRole('button', { name: 'Range & APR' }).click();
  await rangeForm.getByText('Automatisch: die Breite mit der besten Netto-APR').click();
  await rangeForm.getByRole('button', { name: 'Speichern' }).click();
  await solPosition.getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const solSettings = page.locator('.dialog', { hasText: 'Einstellungen · GLDx/USDC' });
  await solSettings.getByLabel('Wartezeit in Sekunden').fill('300');
  await solSettings.getByRole('button', { name: 'Speichern' }).click();
  await until('Einstellungen der Solana-Position', async () => (await settingsOf()).autoRange === true && (await settingsOf()).waitSeconds === 300, 10);

  // "Automatisch" asks first; the bot then reads it on its rounds (in range, nothing to do)
  await solPosition.getByRole('group', { name: 'Modus' }).getByRole('button', { name: 'Automatisch' }).click();
  const autoDialog = page.getByRole('dialog', { name: 'Automatisch handeln?' });
  assert.match(await autoDialog.innerText(), /Liegt der Preis 5 Minuten außerhalb der Range[\s\S]*sobald es sich lohnt/);
  await autoDialog.getByRole('button', { name: 'Ja, automatisch' }).click();
  await until('Solana-Position automatisch', async () => (await savedSolana())[0]?.mode === 'automatisch', 10);
  await sleep(6_000);
  assert.equal((await savedSolana())[0]?.job, undefined, 'im Bereich: nichts zu tun');
  assert.equal((await savedSolana())[0]?.lastError, undefined);
  await until('Compound automatisch an der Karte', async () => /Auto-Compound\s+automatisch bei etwa [\d.,]+\s\$ Erträgen \(gerade [\d.,]+\s\$\)/i.test(await solPosition.locator('.info-row', { hasText: 'Auto-Compound' }).innerText()), 30);

  // "Auflösen" asks how to pay out; "Schutz" opens the protection's form with this position (Solana's DEXes swap)
  await solPosition.getByRole('button', { name: 'Auflösen', exact: true }).click();
  const solExit = page.locator('.dialog', { hasText: 'Auszahlen als' });
  const payouts = await solExit.getByLabel('Auszahlen als').locator('option').allInnerTexts();
  assert.ok(payouts.length === 3 && payouts.some((text) => text.includes('USDC')) && payouts.some((text) => text.includes('GLDx')), payouts.join(' | '));
  await shot('44c-solana-aufloesen');
  await solExit.getByRole('button', { name: 'Abbrechen' }).click();
  await solPosition.getByRole('button', { name: 'Positions-Schutz anlegen' }).click();
  const solGuard = page.locator('.dialog', { hasText: 'Positions-Schutz anlegen' });
  await solGuard.waitFor();
  assert.match(await solGuard.getByLabel('Position', { exact: true }).locator('option:checked').innerText(), /GLDx\/USDC/);
  await until('Ergebnis im Solana-Formular', async () => /Jetzt [+−]?[\d,]+\s%[\s\S]*Danach liegt alles in USDC/.test(await solGuard.innerText()), 30);
  await shot('44d-solana-verlust-stop');
  await solGuard.getByRole('button', { name: 'Auslöser Kurs-Grenze' }).click();
  await solGuard.getByLabel('Token, dessen Kurs zählt').selectOption({ label: 'GLDx' });
  const limitField = solGuard.getByLabel('Kurs-Grenze in Dollar');
  await until('Kurs von GLDx im Formular', async () => /3\d\d(,\d+)?\s\$/.test(await solGuard.innerText()), 30);
  await limitField.fill('100');
  await solGuard.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await until('Schutz der Solana-Position', async () => /Löst GLDx\/USDC auf, wenn GLDx auf 100/.test(await solPosition.locator('.position-guard').innerText().catch(() => '')), 30);
  const solGuards = async () => (JSON.parse((await storage()).einstellungen!).bots as { id: string; kind: string; chainId: string; mode: string }[]).filter((bot) => bot.kind === 'guard' && bot.chainId === '792703809');
  assert.deepEqual((await solGuards()).map((bot) => bot.mode), ['test']);
  const solGuardId = (await solGuards())[0]!.id;
  await until('Schutz der Solana-Position geprüft', async () => /GLDx 3\d\d,\d+ \$ · löst bei 100,00 \$ oder darunter aus/.test((JSON.parse((await storage())[`bot/${solGuardId}`] ?? '{}') as { note?: string }).note ?? ''), 60);
  await shot('44d-solana-schutz');
  await solPosition.getByRole('group', { name: 'Modus' }).getByRole('button', { name: 'Nur beobachten' }).click();
  await until('wieder Nur beobachten', async () => (await savedSolana())[0]?.mode === 'beobachten', 10);

  // the NFT is no token of the Solana card (nothing to send or swap there); the card names it
  await gotoTab('Übersicht');
  await until('NFT der Position in der Solana-Karte', async () => /^1 NFT ansehen$/.test(await solCard.locator('.solana-nfts').innerText().catch(() => '')), 90);
  assert.equal(await solCard.locator(`li.solana-token[data-key="${ORCA_NFT}"]`).count(), 0, 'das NFT steht nicht in der Token-Liste');

  // removed from the app and added again by the position's address
  await gotoTab('Positionen');
  await solPosition.getByRole('button', { name: 'Entfernen', exact: true }).click();
  await page.getByRole('dialog', { name: 'Position entfernen?' }).getByRole('button', { name: 'Entfernen' }).click();
  await until('Solana-Position entfernt', async () => (await solPosition.count()) === 0 && (await savedSolana()).length === 0, 10);
  // its protection notices and is done; it goes again (the bots' own checks come later)
  await gotoTab('Bots');
  await until('Schutz ohne Position beendet', async () => /nicht mehr in der App/.test((JSON.parse((await storage())[`bot/${solGuardId}`] ?? '{}') as { note?: string }).note ?? ''), 60);
  await (await openBot(solGuardId)).getByRole('button', { name: 'Löschen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
  await until('Schutz gelöscht', async () => (await solGuards()).length === 0, 10);

  // a price order on Solana: 10 % of the free SOL into USDC once SOL costs 100 $ or more (it costs 150 $); the bot swaps
  // over the best of Jupiter, Raydium and Relay with the app's Solana wallet
  type SolOrder = { id: string; kind: string; chainId: string };
  const solOrders = async () => (JSON.parse((await storage()).einstellungen!).bots as SolOrder[]).filter((bot) => bot.kind === 'order' && bot.chainId === '792703809');
  await openTemplates();
  await page.getByRole('button', { name: 'Kurs-Order anlegen', exact: true }).click();
  const solOrder = page.locator('.dialog', { hasText: 'Kurs-Order anlegen' });
  await solOrder.getByLabel('Chain', { exact: true }).selectOption({ label: 'Solana' });
  await until('Token auf Solana im Formular', async () => (await solOrder.getByLabel('Token', { exact: true }).locator('option').allInnerTexts()).includes('cbBTC'), 30);
  const chosen = async (label: string) => solOrder.getByLabel(label, { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '');
  assert.deepEqual([await chosen('Token'), await chosen('Gegen-Token')], ['SOL', 'USDC'], 'Vorwahl: SOL gegen den Dollar');
  await until('Kurs von SOL im Formular', async () => /Kurs jetzt: 150,00\s\$/.test(await solOrder.innerText()), 30);
  await solOrder.getByLabel('Anteil in Prozent').fill('10');
  await solOrder.getByRole('button', { name: 'Modus Automatisch' }).click();
  // "1.234" may be a thousand or a little more than one: a price is never guessed
  await solOrder.getByLabel('Auslösepreis in Dollar').fill('1.234');
  await solOrder.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await until('Rückfrage zu „1.234“', async () => /1\.234.*(1234|1,234)/s.test(await solOrder.innerText()), 10);
  assert.equal((await solOrders()).length, 0, 'nichts angelegt');
  await solOrder.getByLabel('Auslösepreis in Dollar').fill('100');
  assert.equal((await solOrder.locator('p.error').allInnerTexts()).join(''), '', 'verbessert: die Rückfrage geht weg');
  await shot('44e-solana-kurs-order');
  const solBefore = solana.lamports(SOL_PAIR.address);
  const usdcBefore = solana.tokenBalance(SOL_PAIR.address, USDC_MINT);
  await solOrder.getByRole('button', { name: 'Anlegen', exact: true }).click();
  await until('Kurs-Order auf Solana ausgeführt', async () => solana.tokenBalance(SOL_PAIR.address, USDC_MINT) > usdcBefore, 90);
  // a tenth of what is free: 0.03 SOL always stay for fees and rent
  const solSold = (solBefore - 30_000_000n) / 10n;
  assert.equal(solana.tokenBalance(SOL_PAIR.address, USDC_MINT) - usdcBefore, (solSold * BigInt(SOL_PRICE)) / 1000n, 'genau 10 % des freien SOL verkauft');
  const solOrderId = (await solOrders())[0]!.id;
  const orderCard = botPage(solOrderId);
  const orderState = async () => JSON.parse((await storage())[`bot/${solOrderId}`] ?? '{}') as { done?: boolean; inFlight?: unknown; history?: { text: string; hash?: string }[] };
  await until('Order erledigt', async () => (await orderState()).done === true, 30);
  assert.equal((await orderState()).inFlight, undefined);
  assert.match((await orderState()).history![0]!.text, /^0,1\d* SOL → 1\d,\d+ USDC \(Jupiter\)$/);
  assert.equal((await orderState()).history![0]!.hash, solana.landed.at(-1), 'die Signatur steht im Verlauf');
  await openBot(solOrderId);
  await until('Order auf der Karte', async () => /Solana[\s\S]*Ausgeführt bei 150,00\s\$/.test(await orderCard.innerText()), 30);
  await orderCard.locator('summary', { hasText: 'Verlauf' }).click();
  await until('Verkauf im Verlauf der Karte', async () => /SOL → 1\d,\d+ USDC/.test(await orderCard.innerText()), 10);
  await shot('44f-solana-order-erledigt');
  await orderCard.getByRole('button', { name: 'Löschen' }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
  await until('Order gelöscht', async () => (await solOrders()).length === 0, 10);
  ok('Kurs-Order auf Solana: Chain „Solana“ im Formular mit den Token der Solana-Wallet, Gewinnmitnahme verkauft 10 % des freien SOL über Jupiter, Signatur im Verlauf');

  // the yield optimizer on Solana: only dollars, Jupiter Lend as the one place (nothing to choose between)
  await openTemplates();
  await page.getByRole('button', { name: 'Zins-Optimierer anlegen', exact: true }).click();
  const solYield = page.locator('.dialog', { hasText: 'Zins-Optimierer anlegen' });
  await solYield.getByLabel('Chain', { exact: true }).selectOption({ label: 'Solana' });
  await until('Dollar auf Solana im Formular', async () => (await solYield.getByLabel('Token', { exact: true }).locator('option').allInnerTexts()).includes('USDC'), 30);
  const lendable = await solYield.getByLabel('Token', { exact: true }).locator('option').allInnerTexts();
  assert.ok(!lendable.includes('SOL') && !lendable.includes('cbBTC'), lendable.join(', '));
  assert.match(await solYield.innerText(), /Verleiht bei Jupiter Lend/);
  assert.equal(await solYield.getByLabel('Mindest-TVL').isVisible(), false);
  assert.equal(await solYield.getByLabel('Wechsel ab Prozentpunkten').isVisible(), false);
  await shot('44i-solana-zins-optimierer');
  await solYield.getByRole('button', { name: 'Abbrechen' }).click();
  ok('Zins-Optimierer auf Solana: nur Dollar, Jupiter Lend als Ort, ohne die Felder für Vaults');
  await gotoTab('Positionen');
  await solPositions.getByLabel('Adresse der Solana-Position').fill(ORCA_POOL);
  await solPositions.getByRole('button', { name: 'Hinzufügen' }).click();
  // the app's own notice (a toast in the page, not Android's)
  await until('Pool statt Position abgelehnt', async () => (await page.locator('.toast', { hasText: /keine Position \(ein Pool\?\)/ }).count()) > 0, 30);
  await solPositions.getByLabel('Adresse der Solana-Position').fill(ORCA_POSITION);
  await solPositions.getByRole('button', { name: 'Hinzufügen' }).click();
  await until('über die Adresse hinzugefügt', async () => (await solPosition.count()) === 1 && (await savedSolana()).length === 1, 30);
  ok('Solana-Positionen: Orca-Position (GLDx/USDC, echte Konten) über die Suche der Wallet gefunden, Range, Beträge und Erträge gelesen, „Automatisch“ mit Rückfrage, das NFT nicht als Token; „Range & APR“ je Breite mit Netto-Werten, Range/Wartezeit/Compound an der Karte, „Auszahlen als“ und Positions-Schutz (Testmodus); entfernt und über die Adresse wieder hinzugefügt (ein Pool wird abgelehnt)');

  // NFTs over all chains: what the explorer names and the chain confirms, positions protected, bait folded away, sending
  {
    const cats = await deploy(d.deployer, 'MockNfts', ['Beispiel-Katzen', 'KATZE'], {}, 'TestNft');
    const cards = await deploy(d.deployer, 'MockNfts', ['https://cards.example.org/{id}.json'], {}, 'TestCards');
    const [catsAt, cardsAt, managerAt] = [await cats.getAddress(), await cards.getAddress(), npmAddress];
    const drawn = `data:application/json;base64,${Buffer.from(JSON.stringify({ name: 'Gemalt', image_data: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#e4572e"/></svg>' })).toString('base64')}`;
    const make = async (contract: Contract, ...args: unknown[]) => (await (contract as any).mint(...args)).wait();
    await make(cats, bot.address, 7n, `ipfs://${CAT_FOLDER}/7.json`);
    await make(cats, bot.address, 8n, drawn);
    // (once in this wallet, given on long ago: the explorer still names it)
    await make(cats, await d.deployer.getAddress(), 9n, '');
    await make(cards, bot.address, 3n, 5n);
    const came = (contractAddress: string, tokenID: string, tokenName: string, tokenSymbol: string, kind: '721' | '1155') => nftTransfers.push({ contractAddress, tokenID, tokenName, tokenSymbol, to: bot.address, kind });
    came(catsAt, '7', 'Beispiel-Katzen', 'KATZE', '721');
    came(catsAt, '8', 'Beispiel-Katzen', 'KATZE', '721');
    came(catsAt, '9', 'Beispiel-Katzen', 'KATZE', '721');
    came(cardsAt, '3', 'Visit reward.example.com to claim', 'GIFT', '1155');
    const position = await (d.npm as any).tokenOfOwnerByIndex(bot.address, 0n).catch(() => undefined);
    assert.notEqual(position, undefined, 'die Wallet hält eine Position von Aero');
    came(managerAt, String(position), 'Slipstream Position NFT v1', 'AERO-CL-POS', '721');

    // Solana: a Core asset, and the position of the wallet under a name that says nothing
    const [coreAsset, gift] = [encodeBase58(new Uint8Array(32).fill(41)), SOL_PAIR.address];
    solana.setAccount(coreAsset, { lamports: 3_000_000n, owner: CORE_PROGRAM, data: Uint8Array.from([1, ...decodeBase58(gift), ...new Uint8Array(40)]) });
    solana.assets.push(
      { id: coreAsset, interface: 'MplCoreAsset', content: { json_uri: '', files: [], metadata: { name: 'Kernstück' }, links: {} }, ownership: { owner: gift } } as never,
      { id: ORCA_NFT, interface: 'Custom', content: { json_uri: '', files: [], metadata: { name: 'Urkunde' }, links: {} }, ownership: { owner: gift }, token_info: { decimals: 0, balance: 1, token_program: TOKEN_2022_PROGRAM } } as never,
    );

    await gotoTab('Übersicht');
    await page.locator('.tokens-card, .wallet-card').getByRole('button', { name: /^NFTs/ }).first().click();
    const wall = page.locator('.nft-wall');
    await wall.waitFor();
    const tile = (name: string) => wall.locator('.nft-tile', { hasText: name });
    await until('NFTs von Base und Solana', async () => (await tile('Minka').count()) === 1 && (await tile('Gemalt').count()) === 1 && (await tile('Kernstück').count()) === 1, 60);
    await until('Bild über das Gateway', async () => (await tile('Minka').locator('img').count()) > 0 && pictureRequests.length === 1, 10);
    assert.equal(await tile('#9').count(), 0, 'was der Wallet nicht mehr gehört, steht nicht da');
    await until('überall gesucht', async () => /Stand \d/.test(await wall.locator('.nft-state').innerText()), 90);
    assert.match(await wall.innerText(), /Nicht durchsucht, weil der Explorer sie nicht kennt: Robinhood Chain/);
    await shot('64-nfts');
    // bait: folded away, nothing of it fetched
    await wall.locator('.nft-group.bait summary').click();
    await tile('Visit reward.example.com').click();
    await dialog.getByText('Dieses NFT sieht nach Betrug aus').waitFor();
    assert.ok(!apiCalls.some((call) => call.url.includes('cards.example.org')), 'keine Anfrage an die Seite des Köders');
    await dialog.getByRole('button', { name: '‹ Alle NFTs' }).click();
    await wall.locator('.nft-group.positions summary').click();
    await wall.locator('.nft-group.positions .nft-tile').first().click();
    await dialog.getByText('Das ist eine Liquiditätsposition').waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Senden', exact: true }).count(), 0, 'eine Position lässt sich hier nicht senden');
    await dialog.getByRole('button', { name: '‹ Alle NFTs' }).click();
    // one is sent: the question names it, the chain moves it, it leaves the wall
    await tile('Minka').click();
    await dialog.getByText('getigert').waitFor();
    await shot('64b-nft');
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await dialog.getByLabel('Empfänger').fill(usdcAddress);
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    await dialog.getByText('Der Empfänger ist ein Vertrag und nimmt dieses NFT nicht an.').waitFor();
    const taker = new Wallet(KEYS[7]!).address;
    await dialog.getByLabel('Empfänger').fill(taker);
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    const question = page.locator('.dialog', { hasText: 'Überweisung bestätigen' });
    await question.waitFor();
    assert.match(await question.innerText(), new RegExp(`Minka senden[\\s\\S]*An: ${taker}[\\s\\S]*Netzwerk: Base[\\s\\S]*Gas: höchstens`));
    await question.getByRole('button', { name: 'Jetzt senden' }).click();
    await until('Minka beim Empfänger', async () => (await (cats as any).ownerOf(7n)) === taker, 30);
    await until('im Verlauf', async () => /Minka gesendet/.test(JSON.stringify(await storage())), 20);

    // Solana: the position stays whatever it is called, the Core asset goes
    await page.locator('.solana-nfts, .token-links button', { hasText: 'NFT' }).first().click();
    await wall.waitFor();
    await until('Minka ist weg', async () => (await tile('Minka').count()) === 0 && (await tile('Urkunde').count()) === 1, 30);
    const newOwner = encodeBase58(new Uint8Array(32).fill(9));
    await tile('Urkunde').click();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await dialog.getByLabel('Empfänger').fill(newOwner);
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    await dialog.getByText('Das ist eine Liquiditätsposition: Mit ihr ginge das Geld darin weg').waitFor();
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    await page.locator('.solana-nfts, .token-links button', { hasText: 'NFT' }).first().click();
    await tile('Kernstück').click();
    await dialog.getByRole('button', { name: 'Senden', exact: true }).click();
    await dialog.getByLabel('Empfänger').fill(newOwner);
    await dialog.getByRole('button', { name: 'Weiter' }).click();
    await page.locator('.dialog', { hasText: 'Kernstück senden' }).getByRole('button', { name: 'Senden', exact: true }).click();
    await until('Kernstück beim Empfänger', async () => encodeBase58(solana.data(coreAsset).slice(1, 33)) === newOwner, 30);
    ok('NFTs: über alle Chains gefunden und an der Chain geprüft, Bild über IPFS und direkt von der Chain, Position geschützt (auch unter anderem Namen), Köder eingeklappt und nicht geladen, auf Base und Solana gesendet');
  }
  await gotoTab('Pools');

  // the finder's APR by range for Solana's pools: Orca's GLDx/USDC by its ticks (Orca's API names the pool), Meteora's
  // SPYx/SOL by its bins (the pair at the address of preset 71); real accounts of mainnet (test/fixtures)
  {
    const depthFixture = JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'solana-depth.json'), 'utf8')) as {
      accounts: Record<string, { owner: string; lamports: number; data: string }>;
      meteora: { pair: string };
    };
    solanaPairs = [
      { pairAddress: depthFixture.meteora.pair, priceUsd: '150', volume: { h24: 65_432, h6: 15_000 }, liquidity: { usd: 121_000 } },
      orcaTrading,
    ];
    for (const [address, entry] of Object.entries(depthFixture.accounts)) {
      // the mock's own SOL and USDC stay (the swaps above use them)
      if (address === WSOL_MINT || address === USDC_MINT) continue;
      solana.setAccount(address, { lamports: BigInt(entry.lamports), owner: entry.owner, data: decodeBase64(entry.data) });
    }
    const yieldCalls = async () => Number(await page.evaluate(() => localStorage.getItem('__yieldCalls') ?? '0'));
    await page.locator('.segmented.finder-modes').getByRole('button', { name: /^Pools/ }).click();
    const finder = page.locator('section.pool-finder');
    await finder.waitFor();
    await page.evaluate(() => localStorage.setItem('__solanaPools', '1'));
    const before = await yieldCalls();
    await refreshFinder(finder);
    await until('mit den Solana-Pools neu gelesen', async () => (await yieldCalls()) === before + 1, 10);
    // the reading is shown once DefiLlama's list is in (13 entries and the four of Solana)
    await until('Liste mit den Solana-Pools gezeigt', async () => /17 Einträge von DefiLlama/.test(await finder.innerText()), 120);
    const rows = finder.locator('li.pool');
    const cellsOf = async (box: ReturnType<typeof page.locator>) =>
      (await box.locator('tbody tr').first().locator('td').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));

    // what a token keeps of every transfer stands on the card before anything is opened: read from the chain. Above 3 %
    // the app puts no money in, so there is no button for it
    await finder.getByLabel('Pools suchen').fill('pct');
    const taking = (symbol: string) => rows.filter({ hasText: `${symbol}/USDC` });
    await until('Transfergebühr auf den Karten', async () => (await rows.locator('.hook-fee.strip').count()) === 2, 30);
    assert.match(await taking('ONEPCT').locator('.hook-fee.strip').innerText(), /^1\s% je Bewegung\s+behält der Herausgeber von ONEPCT$/);
    assert.match(await taking('FOURPCT').locator('.hook-fee.strip').innerText(), /^4\s% je Bewegung\s+behält der Herausgeber von FOURPCT\. Über 3\s% zahlt die App nicht ein$/);
    assert.equal(await taking('ONEPCT').getByRole('button', { name: 'Im Bot anlegen' }).count(), 1);
    assert.equal(await taking('FOURPCT').getByRole('button', { name: 'Im Bot anlegen' }).count(), 0);
    // a token Jupiter has not checked is named on the closed card, a checked one is not
    await until('ungeprüfter Token auf der Karte', async () => (await rows.locator('.pool-unchecked').count()) === 1, 60);
    assert.match(await taking('FOURPCT').locator('.pool-unchecked').innerText(), /^FOURPCT ist bei Jupiter nicht geprüft: Fälschungen tragen oft den Namen eines bekannten Coins oder einer Aktie\.$/);
    await scrollTo(taking('FOURPCT'));
    await shot('13k0-pool-transfergebuehr');
    ok('Pool-Finder: Was ein Solana-Token bei jedem Transfer einbehält, steht auf der Karte (von der Chain gelesen); über 3 % ohne „Im Bot anlegen“');

    await finder.getByLabel('Pools suchen').fill('gldx');
    const orca = rows.filter({ hasText: 'GLDx/USDC' });
    await until('Orca-Pool im Finder', async () => (await orca.count()) === 1, 20);
    const orcaBox = orca.locator('.range-aprs:not(.pending)');
    await until('APR je Range am Orca-Pool', async () => (await orcaBox.count()) === 1, 30);
    const orcaText = ((await orcaBox.textContent()) ?? '').replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(orcaText.includes('Gebühren') && orcaText.includes('±10 %') && orcaText.includes('Liquidität, die gerade am Preis liegt'), orcaText);
    assert.ok(!orcaText.includes('Bins'), orcaText);
    const orcaCells = await cellsOf(orcaBox);
    assert.equal(orcaCells.length, 4, orcaText);
    assert.ok(orcaCells.every((value, index) => value > 0 && (index === 0 || value <= orcaCells[index - 1]!)), `enger = mehr: ${orcaCells.join(', ')}`);
    assert.ok(apiCalls.some((call) => call.url.includes(`tokensBothOf=${GLDX_SOL}`)), 'Orca nach dem Paar gefragt');
    // the last hour below the day: hardly anybody traded, so it comes to a fraction of it
    const hourCells = (await orcaBox.locator('tr.range-apr-hour td').allInnerTexts()).map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')));
    assert.equal(hourCells.length, 4, orcaText);
    assert.ok(hourCells.every((value, index) => value > 0 && value < orcaCells[index]! / 2), `Stunde ${hourCells.join(', ')} gegen Tag ${orcaCells.join(', ')}`);
    await scrollTo(orca);
    await shot('13k5-pool-letzte-stunde');

    await finder.getByLabel('Pools suchen').fill('spyx');
    const meteora = rows.filter({ hasText: 'SPYx/SOL' });
    await until('Meteora-Pool im Finder', async () => (await meteora.count()) === 1, 20);
    const meteoraBox = meteora.locator('.range-aprs:not(.pending)');
    await until('APR je Range am Meteora-Pool', async () => (await meteoraBox.count()) === 1, 30);
    const meteoraText = ((await meteoraBox.textContent()) ?? '').replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(meteoraText.includes('Gebühren') && meteoraText.includes('Bins von je 0,2 %'), meteoraText);
    assert.deepEqual(await meteoraBox.locator('tr.range-apr-bins td').allInnerTexts(), ['5', '15', '35', '69']);
    const meteoraCells = await cellsOf(meteoraBox);
    assert.equal(meteoraCells.length, 4, meteoraText);
    assert.ok(meteoraCells.every((value, index) => value > 0 && (index === 0 || value < meteoraCells[index - 1]!)), `enger = mehr: ${meteoraCells.join(', ')}`);
    await scrollTo(meteora);
    await shot('13k-pool-meteora-range');

    // the pair holds 28.4 SPYx and 670.6 SOL (121,000 $ at the prices of the mock) where DefiLlama counted 200,000 $:
    // the card says so and reckons with the rest (its part of the fees: the APR stays)
    const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ');
    assert.match(plain(await meteora.locator('p.pool-check').textContent()), /^Nachgeprüft: Im Pool liegen jetzt 12\d\.\d{3}(,\d+)? \$ statt 200\.000(,\d+)? \$\. DefiLlama nennt 30(,0+)? %\.$/);
    assert.ok(apiCalls.some((call) => call.url.startsWith('https://api.dexscreener.com/latest/dex/pairs/solana/') && call.url.includes(depthFixture.meteora.pair)), 'DexScreener nach dem Handel von jetzt gefragt');
    assert.equal(await meteora.locator('.tag-emptied').count(), 0);
    assert.match(plain(await meteora.locator('.pool-stats').innerText()), /TVL jetzt/i);

    // emptied: DefiLlama counted 3 million $ when the fees of its APR were paid. The card strikes the APR through, and
    // the pool goes to the end of the list
    await page.evaluate(() => localStorage.setItem('__spyxTvl', '3000000'));
    await refreshFinder(finder);
    // (the finder also reads by itself every few minutes)
    await until('Liste mit dem geleerten Pool', async () => (await yieldCalls()) >= before + 2, 20);
    await until('geleerter Pool erkannt', async () => (await meteora.locator('.tag-emptied').count()) === 1, 60);
    assert.match(plain(await meteora.locator('p.pool-check').textContent()), /^Fast leer: Im Pool liegen nur noch 12\d\.\d{3}(,\d+)? \$ statt 3\.000\.000(,\d+)? \$\. Das Geld, das die \d+(,\d+)? % verdient hat, ist abgezogen\.$/);
    assert.match(plain(await meteora.locator('.pool-apr').innerText()), /gilt nicht mehr/);
    assert.match(plain(await meteora.locator('.pool-apr strong.gone s').innerText()), /^30(,0+)? %$/);
    assert.match(plain(await meteora.locator('.pool-stats').innerText()), /Vol\. 24 h\s+65 Tsd/i);
    await scrollTo(meteora);
    await shot('13k2-pool-geleert');
    // "Im Bot anlegen": Jupiter knows no route for the pair (HTTP 400), the pool is found on the chain all the same.
    // Its price is far off the mock's market: the form warns and wants a second tap
    await meteora.getByRole('button', { name: 'Im Bot anlegen' }).click();
    const pairDialog = page.getByRole('dialog', { name: 'SPYx/SOL auf Meteora' });
    await pairDialog.waitFor();
    await until('Meteora-Pool trotz „keine Route“ gefunden', async () => (await pairDialog.locator('.solana-pool.chosen').count()) === 1, 30);
    const chosen = plain(await pairDialog.innerText());
    assert.ok(chosen.includes('Das ist der Pool aus dem Pool-Finder.') && /Im Pool liegen nur noch 12\d\.\d{3} \$ statt 3\.000\.000 \$/.test(chosen), chosen);
    await shot('13k3-pool-geleert-dialog');
    await pairDialog.getByRole('button', { name: 'In SPYx/SOL (Meteora) anlegen' }).click();
    const poolForm = page.getByRole('dialog', { name: 'SPYx/SOL auf Meteora anlegen' });
    await poolForm.waitFor();
    await until('Preis mit dem Markt verglichen', async () => /Der Preis im Pool liegt etwa \d+ % über dem Marktpreis/.test(plain(await poolForm.innerText())), 30);
    await poolForm.getByLabel('Betrag SOL', { exact: true }).fill('0,1');
    await poolForm.getByRole('button', { name: 'Anlegen', exact: true }).click();
    assert.match(plain(await poolForm.locator('p.error').innerText()), /tippe noch einmal auf „Anlegen“/);
    await scrollTo(poolForm.locator('.pool-health'));
    await shot('13k4-pool-neben-dem-markt');
    await poolForm.getByRole('button', { name: 'Abbrechen' }).click();
    await finder.getByLabel('Pools suchen').fill('');
    // (the whole list again: with the search still applied the pool would be the last one anyway)
    await until('ganze Liste ohne Suche', async () => (await rows.count()) > 5, 10);
    await until('geleerter Pool am Ende der Liste', async () => {
      while ((await finder.getByRole('button', { name: /Mehr anzeigen|weitere/ }).count()) > 0) await finder.getByRole('button', { name: /Mehr anzeigen|weitere/ }).first().click();
      return /SPYx\/SOL/.test(await rows.last().innerText());
    }, 20);
    ok('Pool-Finder: Meteora-Pool, aus dem Geld abgezogen wurde: „Nachgeprüft: Im Pool liegen jetzt …“ mit dem Handel von jetzt (DexScreener), fast leer = APR durchgestrichen und letzter Platz; gefunden, obwohl Jupiter keine Route kennt (HTTP 400); Warnung vor dem Anlegen, Preis neben dem Markt braucht ein zweites Tippen');

    await page.evaluate(() => {
      localStorage.removeItem('__solanaPools');
      localStorage.removeItem('__spyxTvl');
    });
    await refreshFinder(finder);
    await until('ohne die Solana-Pools', async () => /13 Einträge von DefiLlama/.test(await finder.innerText()), 120);

    // a Meteora pool of GLDx/USDC pays 90 % where the position's Orca pool pays 30 % (35 % less Orca's 13 % of the fees):
    // its card says so
    await page.evaluate(() => {
      localStorage.setItem('__solanaPools', '1');
      localStorage.setItem('__gldxMeteora', '1');
    });
    // the whole long list: what each source brings is drawn together, or no tap comes through for seconds
    await page.evaluate(() => {
      const w = window as any;
      w.__drawn = 0;
      w.__drawnBy = new MutationObserver((records) => void (records.some((record) => [...record.removedNodes].some((node) => node.nodeName === 'NAV')) && w.__drawn++));
      w.__drawnBy.observe(document.querySelector('main')!, { childList: true });
    });
    await refreshFinder(finder);
    await until('Liste mit dem Meteora-Pool', async () => /18 Einträge von DefiLlama/.test(await finder.innerText()), 120);
    await until('Pool-Finder fertig geladen', async () => finder.getByRole('button', { name: 'Aktualisieren' }).isEnabled(), 120);
    const drawnMeanwhile = await page.evaluate(() => {
      (window as any).__drawnBy.disconnect();
      return (window as any).__drawn as number;
    });
    assert.ok(drawnMeanwhile <= 5, `„Aktualisieren“ mit ${await rows.count()} Pools: ${drawnMeanwhile}-mal gezeichnet`);
    await gotoTab('Positionen');
    const solHint = page.locator('section.solana-position .pool-hint');
    await until('Hinweis auf den besseren Pool', async () => /Besserer Pool für GLDx\/USDC/.test(await solHint.innerText().catch(() => '')), 30);
    assert.match((await solHint.innerText()).replace(/[\u00a0\u202f]/g, ' '), /Meteora 0,1 % · Bin-Schritt 10: Ø 30 Tage 90 % statt 30(,\d+)? % in diesem Pool/);
    await scrollTo(solHint);
    await shot('44g-solana-besserer-pool');
    // the pool switcher takes the position from here: its form names the better pool, without the way over chains
    await solHint.getByRole('button', { name: 'Von selbst umziehen' }).click();
    const switchDialog = page.getByRole('dialog', { name: /Pool-Wechsler/ });
    await switchDialog.waitFor();
    assert.match(await switchDialog.getByLabel('Position').locator('option:checked').innerText(), /GLDx\/USDC Orca · Solana/);
    const better = (await switchDialog.locator('.bots-switch-now').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(better, /^Jetzt besser: Meteora 0,1 % · Bin-Schritt 10 mit Ø 30 Tage 90 % statt 30(,\d+)? %\./);
    assert.equal(await switchDialog.getByLabel('Auch auf anderen Chains').isVisible(), false, 'nur Pools auf Solana');
    await scrollTo(switchDialog.locator('.bots-switch-now'));
    await shot('44h-solana-pool-wechsler');
    await switchDialog.getByRole('button', { name: 'Abbrechen' }).click();
    await solHint.getByRole('button', { name: 'Dort anlegen' }).click();
    const meteoraDialog = page.getByRole('dialog', { name: 'GLDx/USDC auf Meteora' });
    await meteoraDialog.waitFor();
    await meteoraDialog.getByRole('button', { name: 'Schließen' }).last().click();
    await page.evaluate(() => {
      localStorage.removeItem('__solanaPools');
      localStorage.removeItem('__gldxMeteora');
    });
    await gotoTab('Pools');
    await refreshFinder(finder);
    await until('wieder ohne die Solana-Pools', async () => /13 Einträge von DefiLlama/.test(await finder.innerText()), 120);

    // the pages of the DEXes DefiLlama does not list join the list on their own
    // (a reading that runs would take the first pages without them)
    const pageCalls = () => apiCalls.filter((call) => call.url.includes('api.geckoterminal.com') && call.url.includes('/dexes/')).length;
    await until('Seiten der DEXe zu Ende gefragt', async () => {
      const asked = pageCalls();
      await sleep(1_500);
      return asked > 0 && asked % 15 === 0 && pageCalls() === asked;
    }, 60);
    pagesLive = true;
    await refreshFinder(finder);
    await finder.getByLabel('Pools suchen').fill('pons');
    const ramses = rows.filter({ hasText: 'PONS/WETH' });
    await until('Ramses-Pool von GeckoTerminal im Finder', async () => (await ramses.count()) === 1, 40);
    const ramsesText = (await ramses.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    // 2.4 million $ of a day × 1 %, a quarter to the protocol, over 397,149 $
    assert.ok(ramsesText.includes('Ramses V3') && ramsesText.includes('Robinhood Chain') && /1\.652 %/.test(ramsesText), ramsesText);
    assert.ok(apiCalls.some((call) => call.url.includes('/networks/bsc/dexes/pancakeswap-v3-bsc/pools?page=5&')), 'alle Seiten gefragt');
    await scrollTo(ramses);
    await shot('13l-pool-ramses-seite');
    await finder.getByLabel('Pools suchen').fill('');
  }
  ok('Pool-Finder: Seiten der DEXe, die DefiLlama nicht führt (Ramses V3 auf der Robinhood Chain), Gebühren nach Abzug des Protokolls');
  ok('Pool-Finder auf Solana: „APR je Range“ für Orca (GLDx/USDC, Ticks wie Uniswap) und Meteora (SPYx/SOL, Bins, das Paar an der Adresse seines Presets), echte Konten von Mainnet');

  // the app's directory of pools: every pool of a fund on every chain, what it earns, what the bot cannot manage; and the
  // search for a pool that is not in it, checked on its (real) chain
  {
    directoryLive = true;
    const finder = page.locator('.pool-finder');
    const rows = finder.locator('ol.pool-list > li.pool');
    const count = async () => Number(/^([\d.]+) Pools?$/.exec((await finder.locator('.pool-count').innerText()).trim())?.[1]?.replace(/\./g, ''));
    const listed = readDirectory({ ...JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'pool-verzeichnis.json'), 'utf8')), at: 1 });
    await gotoTab('Pools');
    await refreshFinder(finder);
    await finder.getByLabel('Pools suchen').fill('spyx ink');
    const big = rows.filter({ hasText: 'USDG/wSPYx' }).filter({ hasText: 'Uniswap V4' });
    // (the list follows the typing a moment later: before, this pool stands among all others)
    let names: string[] = [];
    await until('wSPYx/USDG auf Ink aus dem Verzeichnis', async () => (names = await rows.locator('.pool-name').allInnerTexts()).every((name) => /SPYx/.test(name)) && (await big.count()) === 1, 40);
    assert.ok(names.length >= 8, names.join(', '));
    // (the fee is what the pool leaves its positions: 0.2 %, a hook keeps nothing of it here)
    const bigText = (await big.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(/0,2 %/.test(bigText) && bigText.includes('Ink') && /nur Gebühren/.test(bigText), bigText);
    await shot('13p-pools-spyx-ink');
    // the same words with a space or the fund's name; a filler word changes nothing
    const found = await count();
    await finder.getByLabel('Pools suchen').fill('wrapped spyx ink');
    await until('„wrapped“ stört nicht', async () => (await count()) === found, 10);
    // fees alone, or a farming token too: the choice is above the list, each row says what it earns
    await finder.getByLabel('Pools suchen').fill('spy');
    await until('alle S&P-500-Pools', async () => (await count()) > found, 10);
    const all = await count();
    const earns = finder.locator('.segmented.earns button');
    assert.deepEqual(await earns.allInnerTexts(), ['Alle', 'Nur Gebühren', 'Mit Farming-Token']);
    await earns.nth(1).click();
    await until('nur Gebühren', async () => (await earns.nth(1).getAttribute('aria-pressed')) === 'true');
    const fees = await count();
    assert.ok((await rows.locator('.range-made, .pool-earns').allInnerTexts()).every((text) => !/AERO|CAKE|Farming/.test(text)), 'nur Pools ohne Farming-Token');
    await shot('13q-pools-nur-gebuehren');
    await earns.nth(2).click();
    await until('mit Farming-Token', async () => (await earns.nth(2).getAttribute('aria-pressed')) === 'true');
    const farming = (await finder.locator('.pool-count').count()) ? await count() : 0;
    assert.equal(fees + farming, all, `${fees} nur Gebühren, ${farming} mit Farming-Token, zusammen ${all}`);
    await shot('13r-pools-farming');
    await earns.nth(0).click();
    // what the bot cannot manage, with the reason
    const others = finder.locator('details.unmanaged');
    assert.match((await others.locator('summary').innerText()).replace(/[\u00a0\u202f]/g, ' '), /^\d+ weitere Pools \([\d.,]+ (Tsd\. |Mio\. )?\$\), die der Bot nicht verwalten kann$/);
    await others.locator('summary').click();
    const why = await others.locator('.unmanaged-why').allInnerTexts();
    assert.ok(why.length >= 3 && why.includes('V2: keine Range') && why.every((text) => text.trim().length > 5), why.join(' | '));
    await scrollTo(others);
    await shot('13s-pools-nicht-verwaltbar');
    // what was found on each chain, how much of it is listed, and why the rest is not
    const seen = finder.locator('details.finder-found');
    assert.equal(await seen.locator('.found-chains').count(), 0, 'erst beim Öffnen gebaut');
    await seen.locator(':scope > summary').click();
    const plain = async (part: import('playwright').Locator) => (await part.innerText()).replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
    await until('Zählung je Chain', async () => (await seen.locator('.found-chains > li').count()) === DIRECTORY_COUNTS.length + 1);
    assert.match(await plain(seen.locator('p').first()), /Es fand 14\.705 Pools ab 1\.000 \$ auf den DEXen, die der Bot verwaltet: 4\.241 stehen in der Liste, 10\.464 nicht\./);
    assert.deepEqual(await seen.locator('.found-chains strong').allInnerTexts(), ['Solana', 'Base', 'Robinhood Chain', 'Mantle'], 'die meisten Pools zuerst');
    const solanaCounts = seen.locator('[data-key="gefunden-solana"]');
    await solanaCounts.locator('summary').click();
    assert.match(await plain(solanaCounts), /^Solana 1\.752 1\.036 879 unbekannter Token 60 Nachahmer .* 2 etwas ganz Neues$/, 'einen Grund, den diese App noch nicht kennt, sagt das Verzeichnis selbst');
    // (it stays open while the page is drawn anew)
    await earns.nth(1).click();
    await earns.nth(0).click();
    assert.equal(await solanaCounts.locator('.found-why').isVisible(), true);
    await seen.locator('.found-reasons > summary').click();
    assert.match(await plain(seen.locator('.found-reasons')), /Nachahmer Einer seiner Token heißt nur so wie ein bekannter Coin/);
    await scrollTo(seen);
    await shot('13s2-pools-gefunden');
    await seen.locator(':scope > summary').click();
    // a pool nobody listed yet: its address is pasted, DexScreener names it, the chain confirms it
    const [v2] = (JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'dexscreener-lookup.json'), 'utf8')) as { v2Pool: { pairs: { pairAddress: string }[] } }).v2Pool.pairs;
    V2_PAIRS.set(`4663:${v2!.pairAddress.toLowerCase()}`, { reserve0: weth('6.6516'), reserve1: usdc('4930.3187') });
    await finder.getByLabel('Pools suchen').fill(v2!.pairAddress);
    const line = finder.locator('.pool-lookup');
    await until('V2-Pool erklärt', async () => (await line.count()) === 1 && /V2-Pool: Dort gibt es keine Range/.test(await line.innerText()), 40);
    await shot('13t-pool-adresse-v2');
    // (the test plays only some of the chains: the others may not answer, and the app says so)
    await finder.getByLabel('Pools suchen').fill(`0x${'12'.repeat(20)}`);
    await until('unbekannte Adresse erklärt', async () => (await line.count()) === 1 && /^(Unter dieser Adresse gibt es auf den Chains der App keinen Pool|Bisher kein Pool gefunden, aber )/.test(await line.innerText()), 40);
    // the same on Solana, whose addresses say nothing in small letters: a pool of Orca's joins the list and opens as the
    // one asked for, a token brings its pools of all three DEXes, and what the bot cannot manage says why
    {
      placesLive = true;
      const place = JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'solana-place.json'), 'utf8')) as {
        accounts: Record<string, { owner: string; lamports: number; data: string }>;
        one: { orca: { data: { address: string } } };
        of: { orca: { data: { address: string }[] }; raydium: { data: { data: object[] } }; meteoraX: { data: object[] }; meteoraY: { data: object[] } };
        screener: { cpmm: { pairs: { pairAddress: string }[] } };
      };
      for (const [address, entry] of Object.entries(place.accounts)) solana.setAccount(address, { lamports: BigInt(entry.lamports), owner: entry.owner, data: decodeBase64(entry.data) });
      const said = async () => ((await line.count()) === 1 ? (await line.innerText()).replace(/[\u00a0\u202f]/g, ' ') : '');
      const orcaPool = place.one.orca.data.address;
      await finder.getByLabel('Pools suchen').fill(`${orcaPool} `);
      await until('Orca-Pool per Adresse', async () => /^1 weiterer Pool bei Orca, Raydium, Meteora, Byreal und PancakeSwap gefunden\.$/.test(await said()), 40);
      assert.equal(await count(), 1);
      const onOrca = (await rows.first().innerText()).replace(/[\u00a0\u202f]/g, ' ');
      assert.ok(onOrca.includes('SPYx/USDC') && /Orca/.test(onOrca) && /Solana/.test(onOrca) && /0,02 %/.test(onOrca), onOrca);
      await shot('13t2-pool-adresse-solana');
      await rows.first().getByRole('button', { name: 'Im Bot anlegen' }).click();
      const asked = page.getByRole('dialog', { name: 'SPYx/USDC auf Orca' });
      await until('der gesuchte Pool im Dialog', async () => (await asked.locator('.solana-pool.chosen').count()) === 1, 30);
      assert.match(await asked.innerText(), /Das ist der Pool aus dem Pool-Finder\./);
      await asked.getByRole('button', { name: 'Schließen' }).last().click();
      const spyx = 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W';
      await finder.getByLabel('Pools suchen').fill(spyx);
      await until('Pools von SPYx bei den Börsen', async () => /^\d+ weitere Pools bei Orca, Raydium, Meteora, Byreal und PancakeSwap gefunden\.$/.test(await said()), 40);
      const venues = (await rows.locator('.pool-venue').allInnerTexts()).join(' | ');
      assert.ok(['Orca', 'Raydium', 'Meteora', 'Byreal', 'PancakeSwap'].every((dex) => venues.includes(dex)), venues);
      assert.match(await rows.filter({ hasText: 'Byreal' }).first().innerText(), /Quelle: GeckoTerminal/, 'DexScreener kennt Byreal nicht');
      await shot('13t3-token-adresse-solana');
      await finder.getByLabel('Pools suchen').fill(place.screener.cpmm.pairs[0]!.pairAddress);
      await until('Pool ohne Range auf Solana erklärt', async () => /^Memestonk\/SPYx \(Raydium CPMM, Solana\) kann der Bot nicht verwalten\. Jede Position gilt dort für alle Preise/.test(await said()), 40);
      await finder.getByLabel('Pools suchen').fill(encodeBase58(new Uint8Array(32).fill(7)));
      await until('leere Adresse auf Solana erklärt', async () => (await said()) === 'Unter dieser Adresse gibt es auf Solana weder einen Pool noch einen Token.', 40);
      ok('Pool-Finder: eingefügte Adressen von Solana: ein Pool von Orca kommt in die Liste und geht als der gesuchte auf, ein Token bringt seine Pools bei Orca, Raydium, Meteora, Byreal und PancakeSwap, ein Pool ohne Range und eine leere Adresse sind erklärt');
    }
    // from the tab with the funds: all pools of one of them, on all chains, until the choice is taken away
    await finder.getByLabel('Pools suchen').fill('');
    await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
    await page.getByLabel('ETFs suchen').fill('SPYx');
    const card = page.locator('ol.etf-list > li.etf').filter({ has: page.locator('.pool-name', { hasText: /^SPYx/ }) }).first();
    const toAll = card.locator('.etf-pools');
    await until('Knopf für alle Pools', async () => (await toAll.count()) === 1 && /^Alle \d+ Pools$/.test(await toAll.innerText()), 40);
    const promised = Number(/\d+/.exec(await toAll.innerText())![0]);
    await scrollTo(card);
    await shot('13u-etf-alle-pools');
    await toAll.click();
    const chip = finder.getByRole('button', { name: 'Filter „mit SPYx“ entfernen' });
    await chip.waitFor();
    assert.equal(await count(), promised, 'so viele, wie die Karte sagt');
    const chains = new Set(await rows.locator('.pool-venue').allInnerTexts());
    assert.ok(chains.size > 1, [...chains].join(' | '));
    await chip.click();
    await until('wieder alle Pools', async () => (await count()) > promised, 10);
    // a stock newer than the app: the directory names it, its pool and its card are there; the bots leave it alone
    await finder.getByLabel('Pools suchen').fill('zzzt ink');
    await until('Pool einer neuen Aktie', async () => (await count()) === 1 && (await rows.first().innerText()).includes('ZZZTx'), 10);
    await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
    await page.getByLabel('ETFs suchen').fill('zzzt');
    const fresh = page.locator('ol.etf-list > li.etf').filter({ has: page.locator('.pool-name', { hasText: /^ZZZTx/ }) }).first();
    await until('Karte der neuen Aktie', async () => /^Neu seit dem letzten Update der App/.test(await fresh.locator('.etf-new').innerText().catch(() => '')), 20);
    assert.equal(await fresh.locator('.etf-plan').count(), 0, 'kein Sparplan darauf');
    assert.equal(await fresh.locator('.etf-buy').count(), 1, 'von Hand kaufen geht');
    await scrollTo(fresh);
    await shot('13v-etf-neu-seit-update');
    await page.getByLabel('ETFs suchen').fill('');
    await page.locator('.segmented.finder-modes').getByRole('button', { name: 'Pools', exact: true }).click();
    await finder.getByLabel('Pools suchen').fill('');
    directoryLive = false;
    ok(`Pool-Verzeichnis: ${listed.pools.length} Pools geladen, „spyx ink“ findet ${found}, Auswahl ${fees} nur Gebühren und ${farming} mit Farming-Token, ${why.length} nicht verwaltbare mit Grund, eingefügte Adressen am Pool geprüft, „Alle ${promised} Pools“ von SPYx über alle Chains`);
  }

  // every service with data is out and the app starts anew: a number that cannot be read says so, "…" never stays
  // (a photo of 24.12.2026 showed "APR …" at a Meteora position for good: GeckoTerminal did not answer)
  {
    servicesDown = true;
    await page.evaluate(() => location.reload()).catch(() => undefined);
    await page.waitForLoadState();
    for (const tab of ['Positionen', 'Übersicht', 'DEXe', 'Pools', 'Swap', 'Bots', 'Verlauf', 'Einstellungen']) {
      await gotoTab(tab);
      await nothingOpen(tab);
      if (tab === 'Positionen' || tab === 'Übersicht') await shot(`44x-ohne-dienste-${tab === 'Positionen' ? 'positionen' : 'uebersicht'}`);
      if (tab === 'Pools') {
        for (const mode of [/Vaults/, /ETF/, /Pools/]) {
          await page.locator('.segmented.finder-modes').getByRole('button', { name: mode }).click();
          await nothingOpen(`Pools ${mode}`);
        }
      }
    }
    await gotoTab('Übersicht');
    const solanaTotal = (await page.locator('section.solana-card').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    const evmTotal = (await page.locator('section.wallet-card').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.ok(!/Vaults 0,00 \$/.test(evmTotal) && !/Solana 0,00 \$/.test(evmTotal), evmTotal.slice(0, 500));
    assert.match(solanaTotal, /, Kurse von \d\d:\d\d/, solanaTotal.slice(0, 200));
    assert.ok(!/\n0,00 \$/.test(solanaTotal.slice(0, 120)), solanaTotal.slice(0, 200));
    await gotoTab('Positionen');
    const hero = async (card: Locator) => (await card.locator('.position-stats').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    const solanaHero = await hero(page.locator('section.solana-position').first());
    // names and dollars stay too, from the last answers: no "Xsv9/EPjF", no value in a token, no "0,00 $" for a full wallet
    const cardText = (await page.locator('section.solana-position').first().innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(cardText, /GLDx\/USDC[\s\S]*\s13\.\d{3},\d\d \$/, cardText.slice(0, 300));
    assert.match(solanaHero, /APR( gemessen)?\s+(–|[\d.,]+ %)[\s\S]*\S/, `ohne Zahl steht der Grund da: ${solanaHero}`);
    // back again: the numbers come by themselves
    servicesDown = false;
    await until('APR der Solana-Position wieder da', async () => /APR live\s+[\d.,]+ %/.test(await hero(page.locator('section.solana-position').first())), 200);
    ok(`Alle Datendienste aus, App neu gestartet: Auf Karten, Kurzliste und Guthaben bleibt kein „…“ stehen (Solana: „${solanaHero.replace(/\s+/g, ' ')}“), danach kommt die APR von selbst zurück`);
  }

  // a world fund without any pool: a trader sells it at a fixed price (it has none in stock before the signature)
  solana.addMint(VTX_SOL, 8, TOKEN_2022_PROGRAM);
  solana.setLamports(TRADER_PAIR.address, 10n ** 9n);
  solana.setTokens(TRADER_PAIR.address, USDC_MINT, 0n);
  solana.setTokens(TRADER_PAIR.address, VTX_SOL, 0n, TOKEN_2022_PROGRAM);
  await gotoTab('Pools');
  await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
  await page.getByLabel('ETFs suchen').fill('vtx');
  const vtxCard = page.locator('ol.etf-list > li.etf', { hasText: 'Vanguard Total World xStock' });
  await until('VTx in der Liste', async () => (await vtxCard.count()) === 1, 30);
  const vtxText = (await vtxCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.match(vtxText, /Solana: Händler zum festen Preis \(kaufen und wieder verkaufen kostet etwa [\d,]+ %\)[\s\S]*Kein Pool, also auch kein Ertrag aus Gebühren/);
  assert.equal(await vtxCard.getByRole('button', { name: 'Pools mit VTx auf Solana' }).count(), 0);
  await shot('41-etf-haendler');
  await vtxCard.getByRole('button', { name: 'VTx auf Solana kaufen' }).click();
  await swap.getByLabel('Zu').waitFor();
  assert.equal(await swap.getByLabel('Zu').inputValue(), VTX_SOL);
  await swap.getByLabel('Von').selectOption(USDC_MINT);
  await swap.getByLabel('Betrag', { exact: true }).fill('30,04');
  await swap.getByRole('button', { name: 'Angebote holen' }).click();
  await plan.waitFor({ timeout: 30_000 });
  const vtxPlan = (await plan.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  const outcome = (part: string) => swap.locator(`.swap-box.get ${part}`).innerText();
  assert.equal(`${await outcome('.swap-out')} ${await outcome('.swap-token-symbol')} ${(await outcome('.swap-out-usd')).replace(/[\u00a0\u202f]/g, ' ')}`, '0,2 VTx ≈ 29,98 $', 'was herauskommt, mit seinem Wert');
  assert.match(vtxPlan, /Kostet etwa 0,06 \$ \(0,2 %\)[\s\S]*Fester Preis eines Händlers/, 'mit dem Marktwert, nicht mit dem alten Kurs');
  await shot('41a-haendler-angebot');
  const lamportsBefore = solana.lamports(SOL_PAIR.address);
  const dollarsBefore = solana.tokenBalance(SOL_PAIR.address, USDC_MINT);
  await plan.getByRole('button', { name: 'Tauschen über Händler' }).click();
  await page.getByRole('dialog', { name: 'Tauschen auf Solana' }).getByRole('button', { name: 'Tauschen', exact: true }).click();
  await until('VTx im Wallet', async () => solana.tokenBalance(SOL_PAIR.address, VTX_SOL, TOKEN_2022_PROGRAM) === 20_000_000n, 60);
  assert.equal(solana.tokenBalance(SOL_PAIR.address, USDC_MINT), dollarsBefore - 30_040_000n);
  assert.equal(lamportsBefore - solana.lamports(SOL_PAIR.address), 2_039_280n, 'nur das Pfand des Kontos: die Gebühr zahlt der Händler');
  await until('Kauf im Verlauf', async () => /30,04 USDC → 0,2 VTx über Händler/.test((await storage()).protokoll ?? ''), 30);
  ok('Welt-ETF ohne Pool: beim Händler gekauft (fester Preis, Kosten mit dem Marktwert groß davor, zwei Unterschriften, geprüft und simuliert, obwohl er ihn erst danach auf Lager hat)');
}

// ================================================================== WalletConnect
// (the page was loaded again meanwhile: what it said before stands in the kept list)
await until('Geldeingang gemeldet', async () => ((await page.evaluate(() => JSON.parse(localStorage.getItem('__notes') ?? '[]'))) as string[]).some((note) => /^Geldeingang.*33 USDC auf Base/.test(note)), 200);
{
  const arrived = (JSON.parse((await storage()).walletHistory ?? '[]') as { kind: string; title: string }[]).filter((entry) => entry.kind === 'receive').map((entry) => entry.title);
  assert.equal(arrived.filter((title) => title === '33 USDC erhalten').length, 1, `einmal: ${arrived.join(' | ')}`);
  console.log(`  alle Eingänge bis hier: ${arrived.join(' | ')}`);
  // 25 of 50 USDT0 went to HyperCore and 10 came back, all of it by the wallet itself
  assert.ok(!arrived.some((title) => /^(35|25|10) USDT0/.test(title)), arrived.join(' | '));
}
ok('Geldeingang: 33 USDC von außen erkannt, gemeldet und im Verlauf, eigene Transaktionen nicht');

console.log('\n=== WalletConnect: eine Seite außerhalb des Browsers der App (wie Safari auf dem iPhone) ===');
{
  // the DEX page: the official client of WalletConnect, as DEX pages use it
  const dex = await SignClient.init({
    projectId: 'b'.repeat(32),
    relayUrl: wcRelay.url,
    metadata: { name: 'Test-DEX', description: 'DEX im Test', url: 'https://dex.example', icons: [] },
    storageOptions: { database: ':memory:' },
    telemetryEnabled: false,
    logger: 'silent',
  } as Parameters<typeof SignClient.init>[0]);
  const deleted: string[] = [];
  dex.on('session_delete', (event) => deleted.push(event.topic));
  const wcDialog = (name: string) => page.getByRole('dialog', { name });
  const authsOf = async (title: string) => ((await page.evaluate(() => (window as any).__auths)) as string[]).filter((entry) => entry === title).length;

  const { uri, approval: approvalOf } = await dex.connect({
    optionalNamespaces: {
      eip155: { chains: ['eip155:8453', 'eip155:424242'], methods: ['eth_sendTransaction', 'personal_sign'], events: ['chainChanged', 'accountsChanged'] },
      solana: { chains: ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'], methods: ['solana_signMessage', 'solana_signTransaction'], events: [] },
    },
  });
  const approval = approvalOf();
  await gotoTab('Einstellungen');
  const wcCard = page.locator('section.wc-card');
  assert.ok((await wcCard.innerText()).includes('Keine Seite verbunden'), await wcCard.innerText());
  await wcCard.getByRole('button', { name: 'Mit einer Seite verbinden' }).click();
  await wcDialog('Mit einer Seite verbinden').getByLabel('WalletConnect-Link').fill(uri!);
  await shot('41-walletconnect-link');
  await wcDialog('Mit einer Seite verbinden').getByRole('button', { name: 'Verbinden', exact: true }).click();
  const ask = wcDialog('Verbindung zulassen?');
  await ask.waitFor({ timeout: 30_000 }).catch(async (error: unknown) => {
    // what the app said and what reached the relay
    console.log('Meldungen:', await page.locator('.toast').allInnerTexts());
    console.log('Protokoll:', JSON.parse((await storage()).protokoll ?? '[]').slice(-12).map((entry: { text: string }) => entry.text));
    console.log('Relay:', wcRelay.connections.length, 'Verbindungen', JSON.stringify(wcRelay.published));
    console.log('Gespeichert:', (await storage()).walletconnect?.slice(0, 400));
    throw error;
  });
  const askText = await ask.innerText();
  for (const part of ['Test-DEX möchte sich mit der Wallet der App verbinden', 'https://dex.example', 'Base', 'Diese Seite kennt die App nicht', SOL_PAIR.address]) assert.ok(askText.includes(part), `${part}: ${askText}`);
  assert.ok(!askText.includes('424242'), 'eine Chain, die die App nicht kennt, bleibt draußen');
  await shot('42-walletconnect-zulassen');
  await ask.getByRole('button', { name: 'Verbinden', exact: true }).click();
  const session = await approval;
  assert.deepEqual(session.namespaces.eip155!.accounts, [`eip155:8453:${bot.address}`]);
  assert.deepEqual(session.namespaces.solana!.accounts, [`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:${SOL_PAIR.address}`]);
  assert.equal(session.peer.metadata.name, 'Conan Money');
  await until('Verbindung in der Karte', async () => (await wcCard.innerText()).includes('Test-DEX'), 20);
  ok('WalletConnect: Link der Seite eingefügt, Verbindung mit Name, Adresse und Warnung bestätigt; die Seite sieht die EVM-Adresse (nur Base, die unbekannte Chain bleibt draußen) und die Solana-Adresse');

  // a signature: the app's dialog, then the page gets it (and it is the wallet's)
  const signed = dex.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x48616c6c6f20446578', bot.address] } });
  const signDialog = wcDialog('Nachricht signieren?');
  await signDialog.waitFor({ timeout: 30_000 });
  assert.ok((await signDialog.innerText()).includes('Hallo Dex'), await signDialog.innerText());
  assert.ok((await signDialog.innerText()).includes('über WalletConnect'));
  await signDialog.getByRole('button', { name: 'Signieren', exact: true }).click();
  assert.equal(verifyMessage('Hallo Dex', await signed), getAddress(bot.address), 'Signatur der Wallet');

  // the user says no: the page gets "rejected" (5000)
  const refused = assert.rejects(
    dex.request({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x4e6f63686d616c', bot.address] } }),
    (error: { code?: number }) => error.code === 5000,
  );
  await signDialog.waitFor({ timeout: 30_000 });
  await signDialog.getByRole('button', { name: 'Abbrechen' }).click();
  await refused;

  // a transaction: described like in the app's browser, sent by the app, its hash goes to the page
  const SPENDER = '0x000000000000000000000000000000000000dEaD';
  const approveData = new Interface(['function approve(address spender, uint256 amount)']).encodeFunctionData('approve', [SPENDER, 5_000_000n]);
  const authsBefore = await authsOf('Transaktion senden?');
  const sent = dex.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'eth_sendTransaction', params: [{ from: bot.address, to: usdcAddress, data: approveData }] } });
  const txDialog = wcDialog('Transaktion senden?');
  await txDialog.waitFor({ timeout: 60_000 });
  const txText = await txDialog.innerText();
  assert.ok(/Freigabe|Erlaubnis|approve/i.test(txText) && txText.includes('USDC'), txText);
  await shot('43-walletconnect-transaktion');
  await txDialog.getByRole('button', { name: 'Senden', exact: true }).click();
  const hash = await sent;
  assert.match(hash, /^0x[0-9a-f]{64}$/);
  await until('Transaktion gemined', async () => (await provider.getTransactionReceipt(hash))?.status === 1, 60);
  assert.equal(await (d.usdc.connect(provider) as Contract).allowance(bot.address, SPENDER), 5_000_000n, 'Freigabe auf der Chain');
  assert.equal((await authsOf('Transaktion senden?')) - authsBefore, 1, 'mit Fingerabdruck/PIN bestätigt');
  ok('WalletConnect: Nachricht signiert (Signatur der Wallet), abgelehnt (Seite bekommt 5000), Freigabe als Transaktion beschrieben, mit Fingerabdruck/PIN gesendet und gemined');

  // Solana: a message signed with the Solana key
  const message = new TextEncoder().encode('Hallo Solana');
  const solanaSigned = dex.request<{ signature: string }>({
    topic: session.topic,
    chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    request: { method: 'solana_signMessage', params: { message: encodeBase58(message), pubkey: SOL_PAIR.address } },
  });
  const solDialog = wcDialog('Nachricht unterschreiben?');
  await solDialog.waitFor({ timeout: 30_000 });
  await solDialog.getByRole('button', { name: 'Unterschreiben', exact: true }).click();
  const { signature } = await solanaSigned;
  assert.ok(ed25519.verify(decodeBase58(signature), message, decodeBase58(SOL_PAIR.address)), 'Solana-Signatur der Wallet');
  ok('WalletConnect: Solana-Nachricht mit dem Solana-Schlüssel unterschrieben');

  // the app goes to the background (the iPhone suspends it): the page's request waits at the relay
  await page.evaluate(() => (window as any).aeroApp.onPause());
  await sleep(300);
  const later = dex.request<string>({ topic: session.topic, chainId: 'eip155:8453', request: { method: 'personal_sign', params: ['0x5370c3a474', bot.address] } });
  await sleep(1500);
  assert.equal(await signDialog.count(), 0, 'kein Dialog, solange die App weg ist');
  await page.evaluate(() => (window as any).aeroApp.onResume());
  await signDialog.waitFor({ timeout: 30_000 });
  await signDialog.getByRole('button', { name: 'Signieren', exact: true }).click();
  assert.equal(verifyMessage('Spät', await later), getAddress(bot.address));
  ok('WalletConnect: App im Hintergrund, die Anfrage wartete am Relay und kam beim Zurückkehren');

  // disconnecting in the app: the page learns it
  await gotoTab('Einstellungen');
  await wcCard.getByRole('button', { name: 'Verbindung mit Test-DEX trennen' }).click();
  await until('Seite getrennt', async () => deleted.includes(session.topic), 20);
  await until('Karte ohne Verbindung', async () => (await wcCard.innerText()).includes('Keine Seite verbunden'), 20);
  ok('WalletConnect: in der App getrennt, die Seite bekommt session_delete');
  await dex.core.relayer.transportClose().catch(() => undefined);
}

// ================================================================== bots
console.log('\n=== Bots: Sparplan, Kurs-Orders, Vorschlag, Zins-Optimierer, Ernte-Bot, Not-Aus ===');
{
  type SavedBot = { id: string; kind: string; mode: string; type?: string; enabled: boolean; startAt?: number };
  type SavedState = { history?: { text: string; test?: boolean; ok: boolean }[]; done?: boolean; note?: string; pending?: unknown; vault?: { address: string } };
  const authCount = async (title: string) => ((await page.evaluate(() => (window as any).__auths)) as string[]).filter((t) => t === title).length;
  const notes = async () => (await page.evaluate(() => (window as any).__notifications)) as string[];
  const savedBots = async () => (JSON.parse((await storage()).einstellungen!).bots ?? []) as SavedBot[];
  const botState = async (id: string) => JSON.parse((await storage())[`bot/${id}`] ?? '{}') as SavedState;
  const history = async (id: string) => ((await botState(id)).history ?? []).map((entry) => `${entry.test ? 'Test|' : ''}${entry.ok ? 'ok' : 'nein'}|${entry.text}`);
  const row = botLine;
  const balance = async (token: Contract) => (await token.balanceOf(bot.address)) as bigint;
  const status = page.locator('section.bots-status');
  /** The form of a new bot, once its token lists are loaded. */
  const newBot = async (name: string, select?: string) => {
    await openTemplates();
    await page.getByRole('button', { name: `${name} anlegen`, exact: true }).click();
    const form = page.locator('.dialog', { hasText: `${name} anlegen` });
    await form.waitFor();
    if (select) await until(`Token im Formular ${name}`, async () => !(await form.getByLabel(select, { exact: true }).locator('option').allInnerTexts()).includes('Lade Token …'), 30);
    return form;
  };
  /** The bot added last (the list in the settings). */
  const added = async (count: number) => {
    await until(`${count} Bots angelegt`, async () => (await savedBots()).length === count, 10);
    return (await savedBots()).at(-1)!;
  };

  // the tests before moved the pools apart (nobody trades between them here), by more than a bot accepts of a price
  await moveTo(await tick(), 50);
  await gotoTab('Bots');
  // without a bot the tab shows what there is to choose from
  await page.locator('.bots-templates').waitFor();
  assert.equal(await status.count(), 0, 'ohne Bot kein Not-Aus');
  assert.equal(await page.locator('button.bots-template').count(), 10, 'zehn Vorlagen');
  // each template says how it works (folded)
  const guide = page.locator('.bots-templates details', { hasText: 'So arbeitet er' }).first();
  await guide.locator('summary').click();
  assert.ok(/Wann[\s\S]*Was[\s\S]*Schutz/.test(await guide.innerText()), await guide.innerText());
  await guide.locator('summary').click();
  // the screenshot without the messages of the vault test
  await until('keine Meldungen mehr', async () => (await page.locator('.toasts > *').count()) === 0, 30);
  await shot('30-bots-leer');
  ok('Reiter Bots ohne Bot: zehn Vorlagen mit „So arbeitet er“');

  // the next such weekday (0 = Sunday) at least two days ahead, for a form's date; one of the exchange's holidays is left out
  const dayAt = async (weekday: number, hour: number) => {
    for (let days = 2; ; days += 7) {
      const [text, at] = await page.evaluate(
        ([day, clock, ahead]) => {
          const date = new Date(Date.now() + ahead! * 86_400_000);
          while (date.getDay() !== day) date.setDate(date.getDate() + 1);
          const two = (value: number) => String(value).padStart(2, '0');
          const local = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(clock!)}:07`;
          return [local, new Date(local).getTime()] as const;
        },
        [weekday, hour, days],
      );
      if (weekday === 0 || weekday === 6 || usMarketOpen(at)) return text;
    }
  };
  // a savings plan from the card of a fund: IVVc on Base, which the wallet does not hold
  {
    const autoFirst = await authCount('Bot automatisch handeln lassen');
    // Coinbase's IVVc on Base at its real address (its name, symbol and decimals are in the storage slots 3 to 5), with a
    // pool against USDC without a gauge: about 140,000 $ within ±10 %, so 100 $ cost next to nothing and 45,000 $ far too much
    const IVVC = getAddress('0xb200000000000000000000edd89a22daa6fc7810');
    const model = await (await deploy(d.deployer, 'Mocks', ['iShares Core S&P 500 ETF', 'IVVc', 18], {}, 'TestToken')).getAddress();
    await provider.send('anvil_setCode', [IVVC, await provider.getCode(model)]);
    for (const slot of [3, 4, 5]) await provider.send('anvil_setStorageAt', [IVVC, toBeHex(slot, 32), await provider.getStorage(model, slot)]);
    const ivvc = new Contract(IVVC, d.weth.interface, d.deployer);
    await (await ivvc.mint(lp.address, weth('1000'))).wait();
    {
      const first = BigInt(IVVC) < BigInt(usdcAddress);
      const raw = first ? 700 / 1e12 : 1e12 / 700;
      const pair: [Contract, Contract] = first ? [ivvc, d.usdc] : [d.usdc, ivvc];
      await (await d.factory['createPool(address,address,int24,uint160)'](await pair[0].getAddress(), await pair[1].getAddress(), 50, BigInt(Math.floor(Math.sqrt(raw) * 2 ** 48)) * 2n ** 48n)).wait();
      const middle = Math.floor(Math.log(raw) / Math.log(1.0001) / 50) * 50;
      await mint(lp, pair, 50, middle - 1000, middle + 1000, first ? [weth('100'), usdc('70000')] : [usdc('70000'), weth('100')]);
    }
    await gotoTab('Pools');
    await page.locator('.segmented.finder-modes').getByRole('button', { name: /ETF/ }).click();
    await page.getByLabel('ETFs suchen').fill('IVVc');
    const fund = page.locator('ol.etf-list > li.etf', { hasText: 'iShares Core S&P 500 ETF' }).filter({ hasText: 'IVVc' });
    await until('IVVc im ETF-Reiter', async () => (await fund.count()) === 1);
    await scrollTo(fund);
    await shot('30a-etf-sparplan-knopf');
    await fund.getByRole('button', { name: 'Sparplan für IVVc' }).click();
    const form = page.locator('.dialog', { hasText: 'Sparplan anlegen' });
    await form.waitFor();
    const chosen = async (label: string) => form.getByLabel(label, { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '');
    await until('IVVc und USDC vorgewählt', async () => (await chosen('Kaufen')) === 'IVVc' && (await chosen('Zahlen mit')) === 'USDC', 30);
    // what a buy costs, before the plan exists
    const cost = form.locator('.buy-cost');
    await form.getByLabel('Betrag je Kauf').fill('100');
    await until('Kosten des Kaufs', async () => /Für 100 USDC bekommst du jetzt etwa 0,14\d* IVVc/.test((await cost.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 60);
    const cheap = (await cost.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(cheap, /^0,\d+ %\s+kostet jeder Kauf, etwa 0,\d+ \$/, cheap);
    assert.match(cheap, /Weg: Aero CL50/, cheap);
    assert.equal(await form.locator('.buy-cost.good').count(), 1, cheap);
    await scrollTo(cost);
    await shot('30b-sparplan-kosten');
    // far too much for the pool: red, and the reason the bot would not buy
    await form.getByLabel('Betrag je Kauf').fill('45000');
    // the bot buys only up to its limit: the box says what that costs, not what 45,000 would
    await until('Kosten bis zum Limit', async () => /Für 250 USDC \(mehr lässt „Höchstens je Aktion“ nicht zu\) bekommst du jetzt etwa 0,3[56]\d* IVVc/.test((await cost.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 60);
    assert.equal(await form.locator('.buy-cost.good').count(), 1);
    const limits = [form.getByLabel('Höchstens am Tag in Dollar'), form.getByLabel('Höchstens je Aktion in Dollar')];
    const limitsBefore = await Promise.all(limits.map((limit) => limit.inputValue()));
    for (const limit of limits) await limit.fill('50000');
    await until('zu teuer', async () => (await form.locator('.buy-cost.bad').count()) === 1 && /So kauft der Bot nicht: Er lässt höchstens 2\s% Verlust zu/.test(await cost.innerText()), 60);
    await scrollTo(cost);
    await shot('30c-sparplan-zu-teuer');
    for (const [index, limit] of limits.entries()) await limit.fill(limitsBefore[index]!);
    await form.getByLabel('Betrag je Kauf').fill('100');
    // the search in the form: kinds, words, the most liquid first; a token without a pool here says so
    await form.getByRole('button', { name: 'ETF, Aktie, Metall oder Korb suchen' }).click();
    const picks = form.locator('.buy-search-panel:not([hidden]) .buy-pick');
    await until('Liste im Formular', async () => (await picks.count()) === 8);
    const kinds = await form.locator('.buy-search-panel:not([hidden]) .buy-search-kinds button').allInnerTexts();
    assert.deepEqual(kinds.slice(0, 2), ['Alle', 'ETFs und Fonds']);
    assert.ok(kinds.includes('Aktien') && kinds.includes('Krypto'), kinds.join());
    await form.getByLabel('ETF, Aktie oder anderen Token suchen').fill('nvidia');
    await until('Suche im Formular', async () => (await picks.count()) >= 1 && (await picks.allInnerTexts()).every((text) => /nvidia|nvda/i.test(text)), 10);
    // (the basket's search is in the form too, hidden)
    await scrollTo(form.locator('.buy-search').first());
    await shot('30d-sparplan-suche');
    await form.getByRole('button', { name: 'NVDAc wählen', exact: true }).click();
    assert.equal(await chosen('Kaufen'), 'NVDAc');
    assert.ok(await form.locator('.buy-search-panel').first().isHidden(), 'Suche zu nach der Wahl');
    await until('kein Weg für NVDAc', async () => /NVDAc lässt sich hier gerade nicht kaufen/.test(await cost.innerText().catch(() => '')), 60);
    await form.getByRole('button', { name: 'ETF, Aktie, Metall oder Korb suchen' }).click();
    await form.getByLabel('ETF, Aktie oder anderen Token suchen').fill('ivv');
    await until('IVVc gefunden', async () => /IVVc/.test((await picks.allInnerTexts())[0] ?? ''), 10);
    await form.getByRole('button', { name: 'IVVc wählen', exact: true }).click();
    await until('Kosten wieder da', async () => (await form.locator('.buy-cost.good').count()) === 1, 60);
    // the exchange in New York: a date on a Saturday gets a hint, a Wednesday afternoon none
    await form.getByLabel('Erster Kauf', { exact: true }).selectOption('at');
    await form.getByLabel('Termin des Kaufs').fill(await dayAt(6, 17));
    await form.getByLabel('Termin des Kaufs').dispatchEvent('change');
    await until('Hinweis am Samstag', async () => (await form.locator('.buy-hours').count()) === 1, 10);
    await form.getByLabel('Termin des Kaufs').fill(await dayAt(3, 17));
    await form.getByLabel('Termin des Kaufs').dispatchEvent('change');
    await until('kein Hinweis am Mittwoch', async () => (await form.locator('.buy-hours').count()) === 0, 10);
    await form.getByLabel('Erster Kauf', { exact: true }).selectOption('now');
    // automatic: the next pass buys the fund for real, once
    await form.getByRole('button', { name: 'Modus Automatisch' }).click();
    const usdcFirst = await balance(d.usdc);
    await form.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const plan = await added(1);
    assert.equal(await authCount('Bot automatisch handeln lassen'), autoFirst + 1);
    // the app goes on in the tab "Bots"
    await until('Reiter Bots', async () => (await page.locator('nav.tabbar [aria-selected="true"]').getAttribute('aria-label')) === 'Bots', 10);
    const planCard = await openBot(plan.id);
    await until('Karte des ETF-Sparplans', async () => (await planCard.innerText()).includes('100 USDC → IVVc wöchentlich'), 10);
    await until('ETF gekauft', async () => (await balance(ivvc)) > 0n, 90);
    const got = Number(formatUnits(await balance(ivvc), 18));
    assert.ok(got > 0.141 && got < 0.1429, `100 $ zu 700 $: ${got}`);
    assert.equal(usdcFirst - (await balance(d.usdc)), usdc('100'), 'genau 100 USDC');
    await until('Kauf auf der Karte', async () => /Gekauft: [\d,.]+ IVVc für 100 USDC/.test(await planCard.innerText()), 30);
    await scrollTo(planCard);
    await shot('30e-sparplan-etf-gekauft');
    await planCard.getByRole('button', { name: 'Löschen' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
    await until('ETF-Sparplan gelöscht', async () => (await savedBots()).length === 0, 10);
    ok(`Sparplan auf einen ETF: Knopf im ETF-Reiter, Suche im Formular, Kosten vorher groß (grün, zu teuer rot mit Grund), 100 USDC → ${got.toFixed(5)} IVVc gekauft, ohne ihn vorher zu halten`);
  }

  // a savings plan on a basket: a fund and a coin, equal shares first, then the user's own; one buy, two swaps
  {
    const autoFirst = await authCount('Bot automatisch handeln lassen');
    const form = await newBot('Sparplan', 'Zahlen mit');
    await until('USDC vorgewählt', async () => (await form.getByLabel('Zahlen mit', { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '')) === 'USDC', 30);
    await form.getByRole('button', { name: 'Korb aus mehreren' }).click();
    assert.ok(await form.getByLabel('Kaufen', { exact: true }).isHidden(), 'ein einzelner Token ist weg');
    await form.getByLabel('Betrag je Kauf').fill('100');
    await form.getByRole('button', { name: 'ETF, Aktie, Metall oder Krypto hinzufügen' }).click();
    const search = form.getByLabel('Token für den Korb suchen');
    for (const [term, name] of [['ivv', 'IVVc'], ['weth', 'WETH']] as const) {
      await search.fill(term);
      const pick = form.locator('.basket-editor .buy-pick').filter({ hasText: { IVVc: 'iShares', WETH: 'Im Wallet' }[name] }).first();
      await until(`${name} gefunden`, async () => (await pick.count()) === 1, 10);
      await pick.click();
      await until(`${name} im Korb`, async () => (await form.getByLabel(`Anteil ${name} in Prozent`, { exact: true }).count()) === 1, 10);
    }
    assert.match(await form.locator('.basket-sum').innerText(), /2 Token zu je 50\s%/);
    await until('Kosten des Korbs', async () => /^\d[\d,]*\s%\s+kostet jeder Kauf des Korbs/.test(await form.locator('.basket-cost-holder').innerText().catch(() => '')), 90);
    await scrollTo(form.locator('.basket-editor'));
    await shot('30f-korb-gleichmaessig');
    // the exchange in New York: closed on a Saturday, then the form names the fund; open on a Wednesday afternoon
    await form.getByLabel('Erster Kauf', { exact: true }).selectOption('at');
    for (const [weekday, hints] of [[6, 1], [3, 0]] as const) {
      await form.getByLabel('Termin des Kaufs').fill(await dayAt(weekday, 17));
      await form.getByLabel('Termin des Kaufs').dispatchEvent('change');
      await until(`Börsenzeit im Korb (Wochentag ${weekday})`, async () => (await form.locator('.buy-hours').count()) === hints, 10);
      if (hints) assert.match(await form.locator('.buy-hours').innerText(), /New York zu ist: IVVc kann dann/);
    }
    await form.getByLabel('Erster Kauf', { exact: true }).selectOption('now');
    // own shares: 60/50 is too much, one tap brings it to 100
    await form.getByRole('button', { name: 'Eigene Aufteilung' }).click();
    for (const [name, share] of [['IVVc', '60'], ['WETH', '50']] as const) await form.getByLabel(`Anteil ${name} in Prozent`, { exact: true }).fill(share);
    assert.equal(await form.locator('.basket-split button.active').innerText(), 'Eigene Aufteilung');
    await until('Summe zu hoch', async () => /110\s% statt 100\s%/.test(await form.locator('.basket-sum').innerText()), 10);
    await form.getByRole('button', { name: 'Anlegen', exact: true }).click();
    await until('nicht angelegt', async () => /statt 100\s%/.test(await form.locator('p.error').innerText()), 10);
    for (const [name, share] of [['IVVc', '60'], ['WETH', '40']] as const) await form.getByLabel(`Anteil ${name} in Prozent`, { exact: true }).fill(share);
    await until('Summe stimmt', async () => /Zusammen 100\s%/.test(await form.locator('.basket-sum').innerText()), 10);
    await until('Kosten der eigenen Aufteilung', async () => /kostet jeder Kauf des Korbs/.test(await form.locator('.basket-cost-holder').innerText().catch(() => '')), 90);
    await scrollTo(form.locator('.basket-editor'));
    await shot('30g-korb-eigene-aufteilung');
    const fund = new Contract(getAddress('0xb200000000000000000000edd89a22daa6fc7810'), d.weth.interface, d.deployer);
    const start = await Promise.all([balance(d.usdc), balance(fund), balance(d.weth)]);
    await form.getByRole('button', { name: 'Modus Automatisch' }).click();
    await form.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const plan = await added(1);
    assert.equal(await authCount('Bot automatisch handeln lassen'), autoFirst + 1, 'einmal bestätigt');
    const planCard = await openBot(plan.id);
    await until('Karte des Korbs', async () => (await planCard.innerText()).includes('100 USDC → Korb (IVVc, WETH)'), 10);
    await until('Korb gekauft', async () => (await history(plan.id)).filter((line) => /\|ok\|/.test(line) || /^ok\|/.test(line)).length >= 2, 150);
    const end = await Promise.all([balance(d.usdc), balance(fund), balance(d.weth)]);
    assert.equal(start[0]! - end[0]!, usdc('100'), 'genau 100 USDC');
    for (const index of [1, 2]) assert.ok(end[index]! > start[index]!, `Token ${index} gekauft`);
    await until('Stand des Korbs', async () => /Eingezahlt 100(,00)?\s\$, jetzt wert/.test(await planCard.locator('.basket-card').innerText()), 30);
    const stand = (await planCard.locator('.basket-stand').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(stand, /IVVc[\s\S]*(59|60)[,\d]* von 60 %[\s\S]*WETH[\s\S]*(39|40)[,\d]* von 40 %/, stand);
    await scrollTo(planCard);
    await shot('30h-korb-karte');
    // half of it back, then all of it: the costs stand there first, and only what the plan bought is sold
    const saleAuth = await authCount('Sparplan verkaufen');
    for (const [share, off] of [['50 %', false], ['Alles', true]] as const) {
      await planCard.getByRole('button', { name: 'Korb verkaufen' }).click();
      const dialog = page.locator('.dialog');
      await dialog.locator('.plan-sale-shares').getByRole('button', { name: share }).click();
      // tapped before the costs are known: nothing is sold
      if (!off) await dialog.getByRole('button', { name: 'Jetzt verkaufen' }).click();
      await until(`Kosten des Verkaufs (${share})`, async () => /^\d[\d,]*\s%\s+kostet der Verkauf/.test(await dialog.locator('.plan-sale-cost').innerText().catch(() => '')), 60);
      const text = (await dialog.innerText()).replace(/[\u00a0\u202f]/g, ' ');
      assert.match(text, /Du bekommst etwa \d+(,\d+)? USDC/, text);
      assert.match(text, /IVVc[\s\S]*kostet [\d,]+ %[\s\S]*WETH[\s\S]*kostet [\d,]+ %/, text);
      assert.equal(await dialog.getByLabel('Sparplan danach ausschalten').isChecked(), off, 'bei „Alles“ schaltet er den Sparplan mit aus');
      const cash = await balance(d.usdc);
      await shot(off ? '30h2-korb-alles-verkaufen' : '30h1-korb-halb-verkaufen');
      await dialog.getByRole('button', { name: 'Jetzt verkaufen' }).click();
      await until(`Verkauft (${share})`, async () => /Bisher verkauft für [\d,]+\s\$/.test(await planCard.locator('.plan-sale').innerText().catch(() => '')) && (await balance(d.usdc)) > cash + usdc('40'), 120);
      await until('Verkauf fertig', async () => (await planCard.locator('.plan-sale .alert').count()) === 0, 60);
      if (!off) assert.match((await planCard.locator('.basket-card').innerText()).replace(/[\u00a0\u202f]/g, ' '), /Eingezahlt (49,99|50)(,00)? \$/);
    }
    assert.equal(await authCount('Sparplan verkaufen'), saleAuth + 2, 'jeder Verkauf einmal bestätigt');
    const back = await Promise.all([balance(d.usdc), balance(fund), balance(d.weth)]);
    assert.ok(back[0]! > start[0]! - usdc('2') && back[0]! <= start[0]!, `fast alles zurück: ${start[0]! - back[0]!}`);
    for (const index of [1, 2]) assert.ok(back[index]! >= start[index]! && back[index]! - start[index]! < end[index]! / 1_000_000n, `Token ${index}: was vorher im Wallet lag, bleibt (vorher ${start[index]}, gekauft ${end[index]! - start[index]!}, jetzt ${back[index]})`);
    assert.match(await planCard.locator('.basket-card').innerText(), /Alles verkauft/, 'nicht „Noch nichts gekauft“');
    await until('nichts mehr zu verkaufen', async () => (await planCard.getByRole('button', { name: 'Korb verkaufen' }).count()) === 0, 10);
    assert.equal((await savedBots()).find((bot) => bot.id === plan.id)?.enabled, false, 'der Sparplan ist aus');
    await scrollTo(planCard);
    await shot('30h3-korb-verkauft');
    ok('Korb verkaufen: erst die Hälfte, dann alles, Kosten vorher groß, nur was der Sparplan kaufte; bei „Alles“ ist er danach aus');
    await planCard.getByRole('button', { name: 'Löschen' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
    await until('Korb gelöscht', async () => (await savedBots()).length === 0, 10);
    ok(`Korb-Sparplan: IVVc und WETH gesucht, gleichmäßig oder 60/40, falsche Summe abgelehnt, Kosten vorher groß; ein Kauf über 100 USDC wurde zu zwei Tauschen, die Karte zeigt Anteile und Wert`);
  }

  // "Geld arbeitet bis zum Kauf": the plan buys, the rest waits in a vault; the next buy takes its money out of it; back
  {
    const inVault = async () => (await vault.balanceOf(bot.address)) as bigint;
    const start = { usdc: await balance(d.usdc), weth: await balance(d.weth), shares: await inVault() };
    const form = await newBot('Sparplan', 'Zahlen mit');
    await until('Vorwahl Zahlen mit', async () => (await form.getByLabel('Zahlen mit', { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '')) === 'USDC', 10);
    await form.getByLabel('Kaufen', { exact: true }).selectOption({ label: 'WETH' });
    await form.getByLabel('Betrag je Kauf').fill('50');
    await form.getByLabel('Wie oft', { exact: true }).selectOption({ label: 'wöchentlich' });
    const park = form.locator('.park-form');
    assert.equal(await park.locator('.buy-cost').count(), 0, 'aus, bis man es einschaltet');
    await park.locator('label.switch').click();
    const cost = park.locator('.park-cost');
    await until('Kosten und Zinsen vor dem Einschalten', async () => /kostet das Gas, dafür etwa [\d.,]+\s\$ Zinsen/.test(await cost.innerText().catch(() => '')), 60);
    const costText = (await cost.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(costText, /Steakhouse USDC \(Morpho\), zurzeit [\d,]+ % im Jahr, TVL 50 Mio\. \$/, costText);
    assert.match(costText, /Risiko: Ein Vault ist ein fremder Vertrag/, costText);
    await scrollTo(park);
    await shot('30j-geld-arbeitet-anlegen');
    await form.getByRole('button', { name: 'Modus Automatisch' }).click();
    await form.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const plan = await added(1);
    assert.equal((plan as { park?: boolean }).park, true);
    const card = await openBot(plan.id);
    await until('erster Kauf', async () => (await balance(d.weth)) > start.weth, 120);
    await until('der Rest liegt im Vault', async () => (await inVault()) > start.shares, 120);
    const left = await balance(d.usdc);
    const parked = start.usdc - left - usdc('50');
    assert.ok(parked > usdc('100') && left < start.usdc / 2n, `im Vault ${formatUnits(parked, 6)}, im Wallet ${formatUnits(left, 6)} USDC`);
    assert.equal((await d.usdc.allowance(bot.address, vaultAddress)) as bigint, 0n, 'Freigabe nur für den Betrag');
    const box = card.locator('.plan-parked');
    await until('Vault auf der Karte', async () => (await box.innerText().catch(() => '')).includes('Steakhouse USDC'), 30);
    assert.match(await card.locator('.park-block').innerText(), /Zum Kauf holt der Bot, was er braucht, aus dem Vault/);
    await scrollTo(card.locator('.park-block'));
    await shot('30k-geld-arbeitet-karte');
    // gas is dear on this chain: the bot keeps the next buys in the wallet and takes several at once out of the vault
    assert.match(costText, /der Bot holt das Geld für \d+ Käufe auf einmal/, costText);
    // (crumbs of a position stay outside too)
    assert.ok(left >= usdc('50') && left % usdc('50') < usdc('0.01'), `mehrere Käufe bleiben draußen: ${formatUnits(left, 6)} USDC`);
    // the user spends most of that elsewhere: for the next buy the wallet has too little, the money comes out of the
    // vault first, in the same pass
    const spent = left - usdc('20');
    await provider.send('anvil_impersonateAccount', [bot.address]);
    await provider.waitForTransaction((await provider.send('eth_sendTransaction', [{ from: bot.address, to: await d.usdc.getAddress(), data: d.usdc.interface.encodeFunctionData('transfer', [await d.deployer.getAddress(), spent]) }])) as string);
    await provider.send('anvil_stopImpersonatingAccount', [bot.address]);
    assert.equal(await balance(d.usdc), usdc('20'));
    const [wethThen, sharesThen] = [await balance(d.weth), await inVault()];
    await card.getByRole('button', { name: 'Jetzt prüfen' }).click();
    await until('Kauf mit Geld aus dem Vault', async () => (await balance(d.weth)) > wethThen, 120);
    assert.ok((await inVault()) < sharesThen, 'aus dem Vault geholt');
    assert.ok((await balance(d.usdc)) >= usdc('50'), `mit dem Kauf kam das Geld für die nächsten: ${formatUnits(await balance(d.usdc), 6)} USDC im Wallet`);
    await until('beides im Verlauf des Bots', async () => (await history(plan.id)).some((line) => /USDC aus Steakhouse USDC geholt \(für den Kauf\)/.test(line)), 20);
    // off: everything is back at once
    await card.getByRole('button', { name: 'Zurück ins Wallet holen' }).click();
    await until('Gas vor dem Zurückholen', async () => /\$\s+kostet das Gas, sonst nichts/.test(await page.locator('.dialog .buy-cost').innerText().catch(() => '')), 20);
    await shot('30l-geld-arbeitet-zurueck');
    await page.locator('.dialog', { hasText: 'Zurück ins Wallet holen?' }).getByRole('button', { name: 'Zurückholen', exact: true }).click();
    await until('alles zurück', async () => (await inVault()) <= start.shares + 1n, 120);
    const end = await balance(d.usdc);
    assert.ok(end + spent >= start.usdc - usdc('100') - 10n && end + spent <= start.usdc - usdc('100') + usdc('1'), `zwei Käufe zu 50, der Rest ist da: ${formatUnits(start.usdc - end - spent, 6)}`);
    await until('ausgeschaltet', async () => !((await savedBots())[0] as { park?: boolean }).park && (await box.count()) === 0, 20);
    await card.getByRole('button', { name: 'Löschen' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Löschen', exact: true }).click();
    await until('Sparplan gelöscht', async () => (await savedBots()).length === 0, 10);
    ok(`Geld arbeitet bis zum Kauf: Gas und Zinsen stehen vorher da, ${formatUnits(parked, 6)} USDC liegen im Vault, der nächste Kauf holt sich sein Geld dort, beim Ausschalten ist alles zurück`);
  }

  // on Solana: large coins by their name, and what the app does not list from Jupiter's search (only what Jupiter checked)
  {
    const form = await newBot('Sparplan', 'Zahlen mit');
    await form.getByRole('button', { name: 'Korb aus mehreren' }).click();
    await form.getByLabel('Chain', { exact: true }).selectOption({ label: 'Solana' });
    await form.getByRole('button', { name: 'ETF, Aktie, Metall oder Krypto hinzufügen' }).click();
    const search = form.getByLabel('Token für den Korb suchen');
    await search.fill('hyperliquid');
    await form.getByRole('button', { name: 'HYPE in den Korb', exact: true }).click();
    await search.fill('moodeng');
    const found = form.locator('.basket-editor .buy-pick', { hasText: 'MOODENG' });
    await until('MOODENG bei Jupiter gefunden', async () => (await found.count()) === 1, 15);
    assert.match(await form.locator('.basket-editor .buy-found').innerText(), /von Jupiter geprüft/);
    await found.click();
    await until('beide im Korb', async () => (await form.locator('.basket-row').count()) === 2, 10);
    const rows = (await form.locator('.basket-list').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(rows, /HYPE\s+Krypto · Hyperliquid[\s\S]*MOODENG\s+Krypto · Moo Deng/, rows);
    await scrollTo(form.locator('.basket-editor'));
    await shot('30i-korb-solana');
    await form.getByRole('button', { name: 'Abbrechen' }).click();
    ok('Korb auf Solana: große Coins über ihren Namen, weitere über Jupiter (nur geprüfte, die Fälschung mit demselben Namen nicht)');
  }

  // (the price order on Solana was confirmed before)
  const autoBefore = await authCount('Bot automatisch handeln lassen');
  // savings plan 100 USDC -> WETH: new bots start in test mode, they work everything out and send nothing
  const usdcStart = await balance(d.usdc);
  const wethStart = await balance(d.weth);
  let dialog = await newBot('Sparplan', 'Zahlen mit');
  // a new plan pays with a stablecoin and buys the gas coin (not twice ETH)
  const picked = async (label: string) => dialog.getByLabel(label, { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '');
  await until('Vorwahl Zahlen mit', async () => (await picked('Zahlen mit')) === 'USDC', 10);
  assert.equal(await picked('Kaufen'), 'ETH');
  await dialog.getByLabel('Kaufen', { exact: true }).selectOption({ label: 'WETH' });
  // the amount is in the token paid: the field says so and shows the dollars, and warns above the limit per action
  await dialog.getByLabel('Betrag je Kauf').fill('300');
  const amountHint = dialog.locator('label.field', { hasText: 'Betrag je Kauf' }).locator('.bots-amount-usd');
  await until('Dollarwert des Betrags', async () => /^≈\s300,00\s\$ · über „Höchstens je Aktion“: gekauft wird je Kauf für höchstens 250\s\$$/.test(await amountHint.innerText()), 10);
  assert.ok((await dialog.innerText()).includes('Betrag je Kauf in USDC'), await dialog.innerText());
  await dialog.getByLabel('Betrag je Kauf').fill('100');
  await until('Dollarwert ohne Warnung', async () => /^≈\s100,00\s\$$/.test(await amountHint.innerText()), 10);
  await shot('31-sparplan-anlegen');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const dca = await added(1);
  assert.equal(dca.mode, 'test', 'neuer Bot im Testmodus');
  const dcaCard = await openBot(dca.id);
  await dcaCard.waitFor();
  assert.ok((await dcaCard.innerText()).includes('100 USDC → WETH täglich'), await dcaCard.innerText());
  // its page says what the bot does with its settings (folded)
  await dcaCard.locator('summary', { hasText: 'Was er tut' }).click();
  assert.ok(/Was er tut[\s\S]*Kauft täglich WETH für 100 USDC auf Base\./i.test(await dcaCard.innerText()), await dcaCard.innerText());
  // the bots run after each pass of the position bots; "Jetzt prüfen" runs one at once
  await dcaCard.getByRole('button', { name: 'Jetzt prüfen' }).click();
  await until('Test des Sparplans', async () => (await history(dca.id)).some((line) => /^Test\|ok\|Test: 100 USDC → WETH$/.test(line)), 60);
  assert.equal(await balance(d.usdc), usdcStart, 'im Testmodus nichts getauscht');
  assert.equal(await balance(d.weth), wethStart);
  await dcaCard.locator('summary', { hasText: 'Verlauf' }).click();
  await until('Verlauf auf der Karte', async () => /Test: 100 USDC → WETH[\s\S]*Test, nichts gesendet/.test(await dcaCard.innerText()), 10);
  await shot('32-sparplan-test');
  ok('Sparplan im Testmodus: rechnet 100 USDC → WETH mit echtem Kurs durch, im Verlauf „Test, nichts gesendet“, kein Tausch');

  // automatic: confirmed once with fingerprint/PIN, then the next pass buys for real (one purchase, the next tomorrow)
  await dcaCard.getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = page.locator('.dialog', { hasText: 'Sparplan bearbeiten' });
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('Automatik gespeichert', async () => (await savedBots())[0]?.mode === 'auto', 10);
  assert.equal(await authCount('Bot automatisch handeln lassen'), autoBefore + 1, 'Automatik mit Fingerabdruck/PIN bestätigt');
  // a new mode keeps the planned turn (tomorrow, the time of the test run): "Jetzt prüfen" buys once more at once
  await sleep(3000);
  assert.equal(await balance(d.weth), wethStart, 'kein Kauf vor dem Termin');
  await dcaCard.getByRole('button', { name: 'Jetzt prüfen' }).click();
  await until('Sparplan kauft', async () => (await balance(d.weth)) > wethStart, 90);
  assert.equal(usdcStart - (await balance(d.usdc)), usdc('100'), 'genau 100 USDC ausgegeben');
  const bought = Number(formatUnits((await balance(d.weth)) - wethStart, 18));
  assert.ok(bought > 0.01 && bought < 0.1, `etwa 0,03 WETH für 100 USDC: ${bought}`);
  await until('Kauf auf der Karte', async () => /Gekauft: [\d,.]+ WETH für 100 USDC/.test(await dcaCard.innerText()), 30);
  assert.ok((await notes()).some((note) => /^Sparplan · Base: 100 USDC → [\d,.]+ WETH/.test(note)), 'Meldung nach dem Kauf');
  assert.ok(/Sparplan/.test((await storage()).walletHistory ?? ''), 'Kauf im Verlauf der Wallet');
  await sleep(6000); // a few more passes: no second purchase today
  assert.equal(usdcStart - (await balance(d.usdc)), usdc('100'), 'nur ein Kauf');
  // the next debit to the minute, with the weekday, the turns after it and how far the money reaches
  const dcaNext = dcaCard.locator('.bots-dca-next');
  // (in the half minute after its turn it is "1 Tag")
  await until('nächste Abbuchung auf der Karte', async () => /^Nächste Abbuchung\n\w\w\., \d\d\.\d\d\.\d{4}, \d\d:\d\d Uhr\n100 USDC → WETH \(≈\s[\d.,]+\s\$\) · in (\d+ Std\.|1 Tag)/i.test(await dcaNext.innerText()), 30);
  assert.ok(/Danach: \w\w\.,\s\d\d\.\d\d\.,\s\d\d:\d\d\sUhr · /.test(await dcaNext.innerText()), await dcaNext.innerText());
  assert.ok(/Frei im Wallet: [\d.,]+ USDC, reicht für \d+ Käufe/.test(await dcaNext.innerText()), await dcaNext.innerText());
  assert.ok(/Erinnerung 12 Stunden vorher/.test(await dcaNext.innerText()), await dcaNext.innerText());
  assert.ok(!/nächste Prüfung/.test(await dcaCard.innerText()), `Zeitpunkt nur einmal: ${await dcaCard.innerText()}`);
  await shot('33-sparplan-gekauft');
  // a time to the minute chosen in the form: the card shows exactly it
  await dcaCard.getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = page.locator('.dialog', { hasText: 'Sparplan bearbeiten' });
  assert.ok(/^Wie geplant: \w\w\., /.test(await dialog.getByLabel('Nächster Kauf', { exact: true }).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent ?? '')));
  await dialog.getByLabel('Nächster Kauf', { exact: true }).selectOption('at');
  // the page runs in Europe/Berlin: the time is read and shown there
  const termin = await page.evaluate(() => {
    const day = new Date(Date.now() + 3 * 86_400_000);
    const two = (value: number) => String(value).padStart(2, '0');
    const value = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}T08:17`;
    const at = new Date(value).getTime();
    return { value, at, text: `${new Date(at).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}, 08:17 Uhr` };
  });
  await dialog.getByLabel('Termin des Kaufs').fill(termin.value);
  await shot('33a-sparplan-termin');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('Termin gespeichert', async () => (await savedBots())[0]?.startAt === termin.at, 10);
  const terminText = termin.text;
  await until('Termin auf der Karte', async () => (await dcaNext.innerText()).includes(terminText), 10);
  assert.equal(usdcStart - (await balance(d.usdc)), usdc('100'), 'kein Kauf durch das Speichern');
  ok(`Sparplan automatisch (einmal mit Fingerabdruck/PIN bestätigt): 100 USDC → ${bought.toFixed(5)} WETH im Pool, Meldung, Verlauf der Wallet, der nächste Kauf erst morgen`);

  // price alarm: reports once when the condition held twice in a row (at least 10 s apart)
  dialog = await newBot('Kurs-Order', 'Token');
  await dialog.getByLabel('Art der Order').selectOption({ label: 'Preisalarm über' });
  await dialog.getByLabel('Token', { exact: true }).selectOption({ label: 'WETH' });
  await until('Kurs im Formular', async () => /Kurs jetzt: [\d.,]+\s\$/.test(await dialog.innerText()), 30);
  assert.ok(await dialog.getByLabel('Gegen-Token', { exact: true }).isHidden(), 'ein Alarm braucht keinen Gegen-Token');
  assert.ok(await dialog.getByLabel('Modus Testmodus').isHidden(), 'ein Alarm meldet nur: kein Modus');
  await dialog.getByLabel('Auslösepreis in Dollar').fill('100');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const alarm = await added(2);
  await until('Preisalarm', async () => (await notes()).some((note) => /^Kurs-Order · Base: Preisalarm über: WETH kostet [\d.,]+ \$ \(über 100,00 \$\)\.$/.test(note)), 60);
  await until('Alarm erledigt', async () => (await botState(alarm.id)).done === true, 10);
  await until('Alarm auf der Karte', async () => /Ausgelöst .* bei [\d.,]+\s\$/.test(await (await openBot(alarm.id)).innerText()), 10);
  assert.ok(/Nur Meldung/.test(await (await openBot(alarm.id)).innerText()) && !/Testmodus/.test(await (await openBot(alarm.id)).innerText()), await (await openBot(alarm.id)).innerText());
  ok('Preisalarm: meldet sich einmal, wenn WETH über 100 $ liegt (zweimal hintereinander geprüft), dann erledigt');

  // take-profit in the mode "ask": the bot proposes, the overview says so, the user confirms with fingerprint/PIN
  dialog = await newBot('Kurs-Order', 'Token');
  assert.equal(await dialog.getByLabel('Art der Order').inputValue(), 'take-profit');
  await dialog.getByLabel('Token', { exact: true }).selectOption({ label: 'WETH' });
  await dialog.getByLabel('Gegen-Token', { exact: true }).selectOption({ label: 'USDC' });
  await dialog.getByLabel('Auslösepreis in Dollar').fill('100');
  await dialog.getByLabel('Anteil in Prozent').fill('1');
  await dialog.getByLabel('Höchstens je Aktion in Dollar').fill('5000');
  await dialog.getByLabel('Höchstens am Tag in Dollar').fill('10000');
  await dialog.getByRole('button', { name: 'Modus Vorher fragen' }).click();
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const takeProfit = await added(3);
  assert.equal(takeProfit.mode, 'ask');
  const proposals = page.locator('section.bots-proposals');
  await until('Vorschlag', async () => (await proposals.count()) === 1, 60);
  const proposalText = await proposals.innerText();
  assert.ok(/Ein Vorschlag wartet[\s\S]*[\d,.]+ WETH → USDC verkaufen \(Gewinnmitnahme, Kurs [\d.,]+\s\$\)/.test(proposalText), proposalText);
  assert.ok((await notes()).some((note) => note.startsWith('Kurs-Order · Base: Vorschlag: ')), 'Meldung mit dem Vorschlag');
  await shot('34-bots-vorschlag');
  await gotoTab('Übersicht');
  const notice = page.locator('section.bots-notice');
  await notice.waitFor();
  assert.ok((await notice.innerText()).includes('Ein Bot wartet auf deine Bestätigung.'), await notice.innerText());
  assert.equal(await page.locator('nav.tabbar [aria-label="Bots"] .tab-dot').count(), 1, 'Punkt am Reiter Bots');
  await notice.getByRole('button', { name: 'Ansehen' }).click();
  await page.locator('nav.tabbar [aria-selected="true"][aria-label="Bots"]').waitFor();
  const usdcBeforeSale = await balance(d.usdc);
  const wethBeforeSale = await balance(d.weth);
  await proposals.getByRole('button', { name: 'Ausführen' }).click();
  await until('Gewinnmitnahme verkauft', async () => (await balance(d.usdc)) > usdcBeforeSale, 90);
  const sold = wethBeforeSale - (await balance(d.weth));
  assert.ok(sold > 0n && sold <= wethBeforeSale / 100n + 1n, `höchstens 1 % der WETH verkauft: ${formatUnits(sold, 18)}`);
  assert.equal(await authCount('Vorschlag ausführen'), 1, 'Vorschlag mit Fingerabdruck/PIN ausgeführt');
  await until('Order erledigt', async () => (await botState(takeProfit.id)).done === true, 30);
  await until('kein Vorschlag mehr', async () => (await proposals.count()) === 0, 10);
  assert.equal(await page.locator('nav.tabbar [aria-label="Bots"] .tab-dot').count(), 0, 'kein Punkt mehr am Reiter');
  ok(`Gewinnmitnahme „Vorher fragen“: Vorschlag mit Meldung, Hinweis auf der Übersicht und Punkt am Reiter, mit Fingerabdruck/PIN ausgeführt (${formatUnits(sold, 18)} WETH → USDC)`);

  // yield optimizer: parks what lies idle in the best vault the app can deposit to (the finder's Morpho vault)
  const sharesBefore = (await vault.balanceOf(bot.address)) as bigint;
  const usdcIdle = await balance(d.usdc);
  const keep = usdcIdle / 1_000_000n - 300n; // whole USDC: about 300 USDC lie idle
  dialog = await newBot('Zins-Optimierer', 'Token');
  // only tokens with a vault the app can deposit to on the chain
  assert.deepEqual(await dialog.getByLabel('Token', { exact: true }).locator('option').allInnerTexts(), ['USDC']);
  await until('Zahl der Vaults', async () => (await dialog.innerText()).includes('1 Vault im Vault-Finder'), 10);
  await dialog.getByLabel('Bleibt im Wallet').fill(String(keep));
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await shot('35-zins-optimierer');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const yieldBot = await added(4);
  assert.equal(await authCount('Bot automatisch handeln lassen'), autoBefore + 2, 'Automatik mit Fingerabdruck/PIN bestätigt');
  await until('Zins-Optimierer parkt', async () => ((await vault.balanceOf(bot.address)) as bigint) > sharesBefore, 90);
  const parked = usdcIdle - (await balance(d.usdc));
  assert.ok(parked > 0n && parked <= usdcIdle - keep * 1_000_000n, `höchstens 300 USDC geparkt: ${formatUnits(parked, 6)}`);
  assert.equal((await d.usdc.allowance(bot.address, vaultAddress)) as bigint, 0n, 'Freigabe nur für den Betrag');
  // the card shows where the money lies, what went in, its worth and the rate
  const yieldBox = (await openBot(yieldBot.id)).locator('.yield-parked');
  await until('Vault auf der Karte', async () => (await yieldBox.innerText().catch(() => '')).includes('Steakhouse USDC'), 30);
  const yieldBoxText = (await yieldBox.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  for (const part of ['Morpho', 'Base', 'Eingezahlt', 'Wert jetzt', 'APR', 'Zinsen bisher']) assert.ok(yieldBoxText.toLowerCase().includes(part.toLowerCase()), `${part}: ${yieldBoxText}`);
  assert.match(yieldBoxText, /APR\s*[\d,]+ %/);
  const parkedVault = (await botState(yieldBot.id)).vault as { address: string; inUsd?: number; valueUsd?: number; apy?: number; shares?: string };
  assert.equal(getAddress(parkedVault.address), getAddress(vaultAddress));
  assert.ok((parkedVault.inUsd ?? 0) > 0 && (parkedVault.apy ?? 0) > 0, `Buch des Vaults: ${JSON.stringify(parkedVault)}`);
  assert.equal(BigInt(parkedVault.shares ?? '0'), ((await vault.balanceOf(bot.address)) as bigint) - sharesBefore, 'nur seine eigenen Anteile');
  await scrollTo(await openBot(yieldBot.id));
  await shot('35b-zins-optimierer-vault');
  assert.ok((await notes()).some((note) => /^Zins-Optimierer · Base: [\d.,]+ USDC in Steakhouse USDC geparkt \(Morpho, [\d,]+ %\)$/.test(note)), 'Meldung nach dem Parken');
  assert.ok(/geparkt/.test((await storage()).walletHistory ?? ''), 'im Verlauf der Wallet');
  ok(`Zins-Optimierer automatisch: ${formatUnits(parked, 6)} USDC (was über „Bleibt im Wallet“ liegt) in den Morpho-Vault des Vault-Finders, Freigabe nur für den Betrag, Karte mit Eingezahlt, Wert, APR und Zinsen, nur eigene Anteile`);

  // harvest bot: Merkl's reward (0.05 WETH in the Distributor's tree) claimed with its proof, then swapped to USDC
  const rewardAmount = HAND_CLAIM + weth('0.05');
  merklReward = await merklTree(rewardAmount);
  dialog = await newBot('Ernte-Bot');
  assert.equal(await dialog.getByRole('button', { name: 'Base', exact: true }).getAttribute('aria-pressed'), 'true', 'Chain der Positionen vorgewählt');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const harvest = await added(5);
  // test mode: Merkl is asked, the Distributor's root and the claim are checked, nothing is sent
  await until('Test der Ernte', async () => (await history(harvest.id)).some((line) => /^Test\|ok\|Test: Merkl-Rewards auf Base abholen \(0,05 WETH, ≈ 150 \$\) und in einen Stablecoin tauschen$/.test(line)), 60);
  assert.equal(((await merkl.claimed(bot.address, wethAddress)) as { amount: bigint }).amount, HAND_CLAIM, 'im Testmodus nicht abgeholt');
  assert.ok(apiCalls.some((call) => call.url === `https://api.merkl.xyz/v4/users/${bot.address}/rewards?chainId=8453`), 'Merkl gefragt');
  const wethBeforeHarvest = await balance(d.weth);
  const usdcBeforeHarvest = await balance(d.usdc);
  await (await openBot(harvest.id)).getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = page.locator('.dialog', { hasText: 'Ernte-Bot bearbeiten' });
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('Rewards abgeholt', async () => ((await merkl.claimed(bot.address, wethAddress)) as { amount: bigint }).amount === rewardAmount, 90);
  await until('Rewards getauscht', async () => (await history(harvest.id)).some((line) => /^ok\|0,05 WETH → [\d.,]+ USDC/.test(line)), 60);
  assert.equal(await balance(d.weth), wethBeforeHarvest, 'nur die abgeholten WETH getauscht');
  assert.ok((await balance(d.usdc)) > usdcBeforeHarvest, 'USDC aus den Rewards');
  assert.ok(/Merkl-Rewards abgeholt \(0,05 WETH\)/.test((await storage()).walletHistory ?? ''), 'Abholen im Verlauf der Wallet');
  assert.ok((await notes()).some((note) => note.startsWith('Ernte-Bot · Base: Merkl-Rewards abgeholt: 0,05 WETH')), 'Meldung nach dem Abholen');
  // Merkl's API still says nothing was claimed: the Distributor's count prevents a second claim
  await (await openBot(harvest.id)).getByRole('button', { name: 'Jetzt prüfen' }).click();
  await until('nichts mehr offen', async () => /Base: 0,00 \$ offen, holt ab 5,00 \$/.test((await botState(harvest.id)).note ?? ''), 30);
  assert.equal(await balance(d.weth), wethBeforeHarvest, 'kein zweites Abholen');
  ok('Ernte-Bot: Merkl-Rewards (0,05 WETH) erst im Testmodus geprüft, dann mit Beweis beim Distributor abgeholt und in USDC getauscht; kein zweites Abholen, obwohl Merkls API nachhinkt');

  /** The price of WETH the order form shows ("Kurs jetzt: 3.012,34 $"). */
  const formPrice = async (form: ReturnType<typeof page.locator>) => {
    let found = 0;
    await until('Kurs im Formular', async () => {
      const match = /Kurs jetzt: ([\d.,]+)\s\$/.exec(await form.innerText());
      found = match ? Number(match[1]!.replaceAll('.', '').replace(',', '.')) : 0;
      return found > 0;
    }, 30);
    return found;
  };
  const priceText = (value: number) => value.toFixed(2).replace('.', ',');
  const orderForm = async (type: string) => {
    const form = await newBot('Kurs-Order', 'Token');
    await form.getByLabel('Art der Order').selectOption({ label: type });
    await form.getByLabel('Token', { exact: true }).selectOption({ label: 'WETH' });
    await form.getByLabel('Gegen-Token', { exact: true }).selectOption({ label: 'USDC' });
    return form;
  };

  // buy limit: WETH costs less than the limit, so it buys for 50 USDC (automatic)
  dialog = await orderForm('Kauf-Limit');
  const wethNow = await formPrice(dialog);
  // the learning trader below compares Hyperliquid's ETH with the wallet's price of WETH
  ethCandlePrice = wethNow;
  await dialog.getByLabel('Auslösepreis in Dollar').fill(priceText(wethNow * 1.5));
  await dialog.getByLabel('Betrag des Kaufs').fill('50');
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const buyLimit = await added(6);
  const usdcBeforeLimit = await balance(d.usdc);
  const wethBeforeLimit = await balance(d.weth);
  await until('Kauf-Limit kauft', async () => (await botState(buyLimit.id)).done === true, 90);
  assert.equal(usdcBeforeLimit - (await balance(d.usdc)), usdc('50'), 'genau 50 USDC ausgegeben');
  assert.ok((await balance(d.weth)) > wethBeforeLimit, 'WETH gekauft');
  assert.ok((await history(buyLimit.id)).some((line) => /^ok\|.*USDC → .*WETH/.test(line)), (await history(buyLimit.id)).join('\n'));
  ok(`Kauf-Limit automatisch: WETH unter ${priceText(wethNow * 1.5)} $ → für 50 USDC gekauft, danach erledigt`);

  // stop-loss: WETH is below the stop, so it sells 1 % of the free WETH into USDC (automatic, also above the gas limit)
  dialog = await orderForm('Stop-Loss');
  await dialog.getByLabel('Auslösepreis in Dollar').fill(priceText((await formPrice(dialog)) * 1.5));
  await dialog.getByLabel('Anteil in Prozent').fill('1');
  await dialog.getByLabel('Höchstens je Aktion in Dollar').fill('5000');
  await dialog.getByLabel('Höchstens am Tag in Dollar').fill('10000');
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const stopLoss = await added(7);
  const wethBeforeStop = await balance(d.weth);
  const usdcBeforeStop = await balance(d.usdc);
  await until('Stop-Loss verkauft', async () => (await botState(stopLoss.id)).done === true, 90);
  const stopSold = wethBeforeStop - (await balance(d.weth));
  assert.ok(stopSold > 0n && stopSold <= wethBeforeStop / 100n + 1n, `höchstens 1 % der WETH verkauft: ${formatUnits(stopSold, 18)}`);
  assert.ok((await balance(d.usdc)) > usdcBeforeStop, 'USDC aus dem Verkauf');
  assert.ok((await notes()).some((note) => note.startsWith('Kurs-Order · Base: ') && /WETH → [\d.,]+ USDC/.test(note)), 'Meldung nach dem Verkauf');
  ok(`Stop-Loss automatisch: Kurs unter der Grenze, ${formatUnits(stopSold, 18)} WETH (1 %) → USDC, danach erledigt`);

  // trailing stop in the test mode: it keeps the highest price; a fall of the price in the pool by more than 0.5 %
  // sets it off (worked out, nothing sent)
  dialog = await orderForm('Trailing-Stop');
  await dialog.getByLabel('Abstand in Prozent').fill('0,5');
  await dialog.getByLabel('Anteil in Prozent').fill('1');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const trailing = await added(8);
  await until('Höchstkurs gemerkt', async () => ((await botState(trailing.id)) as { peakUsd?: number }).peakUsd !== undefined, 60);
  assert.ok(/Höchstkurs [\d.,]+\s\$/.test(await (await openBot(trailing.id)).innerText()), await (await openBot(trailing.id)).innerText());
  const wethFirst = getAddress(await token0.getAddress()) === getAddress(wethAddress);
  const tickBefore = await tick();
  // WETH 0.7 % cheaper in the pool the wallet takes its price from
  await moveTo(wethFirst ? tickBefore - 70 : tickBefore + 70);
  const wethBeforeTrail = await balance(d.weth);
  await until('Trailing-Stop im Test', async () => (await history(trailing.id)).some((line) => /^Test\|ok\|Test: .*WETH → USDC verkaufen \(Trailing-Stop/.test(line)), 90);
  assert.equal(await balance(d.weth), wethBeforeTrail, 'im Testmodus nichts verkauft');
  await moveTo(tickBefore);
  ok('Trailing-Stop im Testmodus: merkt sich den Höchstkurs, löst nach 0,7 % Rückgang aus, verkauft nichts');

  // gas guard: buys the gas coin when it falls below the limit; on the test chain there is no price for ETH (its WETH
  // is a mock without a pool of the oracle), so it says so
  dialog = await newBot('Gas-Wächter');
  await dialog.getByLabel('Untergrenze in Dollar').fill('5');
  await dialog.getByLabel('Auffüllen bis in Dollar').fill('20');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const gasBot = await added(9);
  await (await openBot(gasBot.id)).getByRole('button', { name: 'Jetzt prüfen' }).click();
  await until('Gas-Wächter geprüft', async () => /Base: (kein Kurs für ETH|wartet auf einen Rebalance|[\d.,]+ \$ ETH)/.test((await botState(gasBot.id)).note ?? ''), 60);
  assert.ok(/Kauft ETH nach|ETH/.test(await (await openBot(gasBot.id)).innerText()));
  ok(`Gas-Wächter: prüft Base („${(await botState(gasBot.id)).note}“)`);

  // position protection on the CL50 position (only watched): first in the test mode, then automatic: it is closed
  const slots = JSON.parse((await storage()).einstellungen!).slots as { id: string; positionId: string; mode: string }[];
  let guarded: { id: string; positionId: string } | undefined;
  for (const slot of slots.filter((entry) => entry.mode === 'beobachten')) {
    if (Number((await d.npm.positions(BigInt(slot.positionId))).tickSpacing) === 50) guarded = slot;
  }
  assert.ok(guarded, 'beobachtete Position im CL50-Pool');
  const guardedId = BigInt(guarded!.positionId);
  dialog = await newBot('Positions-Schutz');
  const positionPick = dialog.getByLabel('Position', { exact: true });
  const optionValue = await positionPick.locator('option', { hasText: `#${guardedId}` }).getAttribute('value');
  await positionPick.selectOption(optionValue!);
  // first the loss stop: what the position made so far, the limit, where everything goes and what that costs
  const spaced = async (part: Locator) => (await part.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  await until('Ergebnis im Formular', async () => /Jetzt [+−][\d,]+ % \([+−][\d.,]+ \$\)/.test(await spaced(dialog)), 60);
  await dialog.getByRole('button', { name: 'Verlust 5 %' }).click();
  await dialog.getByLabel('Gewinn und Verlust zählen ab').selectOption('now');
  assert.match(await spaced(dialog), /Löst auf, wenn ab jetzt etwa [\d.,]+ \$ verloren sind[\s\S]*Danach liegt alles in USDC\. Kosten dabei: Gas und Tauschgebühr/);
  // a gain beside it, or instead of it; neither is said
  await dialog.getByRole('button', { name: 'Verlust aus' }).click();
  await dialog.getByText('Trag einen Verlust, einen Gewinn oder beides ein.').waitFor();
  await dialog.getByRole('button', { name: 'Verlust 5 %' }).click();
  await dialog.getByRole('button', { name: 'Gewinn 20 %' }).click();
  assert.match(await spaced(dialog), /Nimmt den Gewinn mit, wenn ab jetzt etwa [\d.,]+ \$ dazugekommen sind/);
  await shot('38a-verlust-stop');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const lossStop = await added(10);
  assert.deepEqual([lossStop.trigger, lossStop.lossPercent, lossStop.gainPercent, lossStop.lossFrom, lossStop.sell, lossStop.mode], ['loss', 5, 20, 'now', true, 'test']);
  await until('Verlust-Stop geprüft', async () => /^(Ohne Gewinn oder Verlust( \([+−]\d,\d\d \$\))?|(Verlust|Gewinn) 0,\d+ % \([+−][\d.,]+ \$\)) seit \d\d\.\d\d\. · löst bei 5 % Verlust oder 20 % Gewinn aus$/.test((await botState(lossStop.id)).note ?? ''), 90);
  await (await openBot(lossStop.id)).getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = page.locator('.dialog', { hasText: 'Positions-Schutz bearbeiten' });
  await dialog.getByRole('button', { name: 'Auslöser Kurs-Grenze' }).click();
  await dialog.getByLabel('Token, dessen Kurs zählt').selectOption({ label: 'WETH' });
  const guardPrice = await formPrice(dialog);
  await dialog.getByLabel('Kurs-Grenze in Dollar').fill(priceText(guardPrice * 1.5));
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  const guard = await added(10);
  assert.deepEqual([guard.id, guard.mode, guard.trigger], [lossStop.id, 'test', 'price']);
  await until('Schutz im Test', async () => (await history(guard.id)).some((line) => /^Test\|ok\|Test: WETH\/USDC auflösen \(Kurs-Grenze, WETH/.test(line)), 90);
  assert.ok((await d.npm.positions(guardedId)).liquidity > 0n, 'im Testmodus bleibt die Position');
  await until('Hinweis auf der Karte', async () => /Im Testmodus ausgelöst \(Kurs-Grenze/.test(await (await openBot(guard.id)).innerText()), 10);
  await gotoTab('Positionen');
  const guardedCard = page.locator('section.position', { hasText: `#${guardedId}` });
  // the test run is done until "Bearbeiten": the card says it went off and that the position stays
  const guardLine = await guardedCard.locator('.position-guard').innerText();
  assert.ok(/Schutz im Testmodus ausgelöst: Löst WETH\/USDC auf, wenn WETH auf .*Die Position bleibt/.test(guardLine), `die Position nennt ihren Schutz: ${guardLine}`);
  await gotoTab('Bots');
  await shot('38-schutz-test');
  // automatic: closes the position (unstake, withdraw, collect, WETH -> USDC), the slot leaves the app
  await (await openBot(guard.id)).getByRole('button', { name: 'Bearbeiten' }).click();
  dialog = page.locator('.dialog', { hasText: 'Positions-Schutz bearbeiten' });
  await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('Position aufgelöst', async () => !JSON.parse((await storage()).einstellungen!).slots.some((slot: { id: string }) => slot.id === guarded!.id), 180);
  assert.equal((await d.npm.positions(guardedId)).liquidity, 0n, 'Liquidität abgezogen');
  assert.equal(getAddress(await d.npm.ownerOf(guardedId)), getAddress(bot.address), 'aus dem Gauge geholt');
  assert.ok((await history(guard.id)).some((line) => /^ok\|WETH\/USDC wird aufgelöst \(Kurs-Grenze/.test(line)), (await history(guard.id)).join('\n'));
  await until('Schutz beendet', async () => /aufgelöst/.test((await botState(guard.id)).note ?? ''), 30);
  await gotoTab('Verlauf');
  const ended = page.locator('#beendet');
  await ended.waitFor();
  assert.ok((await ended.innerText()).includes(`#${guardedId}`), await ended.innerText());
  await gotoTab('Bots');
  ok(`Positions-Schutz: im Testmodus nur gerechnet, automatisch #${guardedId} aufgelöst (aus dem Gauge, Liquidität 0, aus der App, unter „Beendete Positionen“)`);

  // pool switcher (1.56.0): the automatic CL100 position moves on its own into the CL50 pool, which the finder shows
  // with Ø 30 days 75 % instead of 48 % (the test waits 5 seconds instead of a day): exit, then the same tokens there
  {
    type Slot = { id: string; positionId: string; mode: string; range: unknown; stake: string; compoundHours: number };
    const slotsNow = JSON.parse((await storage()).einstellungen!).slots as Slot[];
    const currentId = async (slot: Slot) => BigInt((JSON.parse((await storage())[`position/${slot.id}`] ?? '{}') as { tokenId?: string }).tokenId ?? slot.positionId);
    let moving: Slot | undefined;
    let oldId = 0n;
    for (const slot of slotsNow.filter((entry) => entry.mode === 'automatisch')) {
      const id = await currentId(slot);
      const position = await d.npm.positions(id);
      if (Number(position.tickSpacing) === 100 && (position.liquidity as bigint) > 0n) {
        moving = slot;
        oldId = id;
        break;
      }
    }
    assert.ok(moving, 'automatische Position im CL100-Pool');
    const oldLiquidity = (await d.npm.positions(oldId)).liquidity as bigint;
    const wasStaked = getAddress(await d.npm.ownerOf(oldId)) !== getAddress(bot.address);
    // past a minimum stake time of the gauge (20 blocks here): inside it the switcher waits, or the AERO were lost
    await mine(25, 2);
    await gotoTab('Positionen');
    const movingCard = page.locator('section.position', { hasText: `#${oldId}` });
    await until('Hinweis an der Position', async () => (await movingCard.locator('.pool-hint-switch').count()) === 1, 60);
    await movingCard.locator('.pool-hint-switch').click();
    dialog = page.locator('.dialog', { hasText: 'Pool-Wechsler anlegen' });
    await dialog.waitFor();
    const formText = (await dialog.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(formText, /Jetzt besser: .* mit Ø 30 Tage 75 % statt 48 %/, formText);
    assert.equal(await dialog.getByLabel('Position', { exact: true }).inputValue(), moving!.id, 'die Position des Hinweises gewählt');
    // other chains only when asked for: on, the same pool is still the better one (the test's other chains pay less)
    const crossSwitch = dialog.locator('label.switch', { hasText: 'Auch auf anderen Chains' });
    assert.equal(await crossSwitch.locator('input').isChecked(), false, 'andere Chains erst auf Wunsch');
    await crossSwitch.click();
    assert.equal(await crossSwitch.locator('input').isChecked(), true);
    assert.match((await dialog.locator('.bots-switch-now').innerText()).replace(/[\u00a0\u202f]/g, ' '), /Jetzt besser: .* mit Ø 30 Tage 75 % statt 48 %/);
    await crossSwitch.click();
    await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
    await shot('38m-pool-wechsler');
    await moveTo((await tick()) - 500, 50);
    const switchCount = (await savedBots()).length;
    await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const switcher = await added(switchCount + 1);
    assert.equal(switcher.kind, 'switch');
    // nobody arbitrages the pools here: the CL50 pool stands 5 % beside the market (moved so above). A deposit there would
    // lose that much, so the switcher stays and says why, and the old position is not touched
    await until('kein Umzug in einen Pool neben dem Markt', async () => /Dorthin zieht er nicht um: Der Preis im Pool liegt etwa [\d,]+ % (unter|über) dem Marktpreis/.test(((await botState(switcher.id)).note ?? '').replace(/[\u00a0\u202f]/g, ' ')), 120);
    assert.equal((await d.npm.positions(oldId)).liquidity, oldLiquidity, 'die alte Position bleibt, wie sie ist');
    assert.ok(JSON.parse((await storage()).einstellungen!).slots.some((slot: { id: string }) => slot.id === moving!.id), 'und in der App');
    await moveTo(await tick(), 50);
    // at the market's price the move goes on (exit, then the new position in the CL50 pool); on its own the switcher looks
    // again after half an hour
    await gotoTab('Bots');
    await (await openBot(switcher.id)).getByRole('button', { name: 'Jetzt prüfen' }).click();
    await until('Umzug fertig', async () => (await history(switcher.id)).some((line) => /^ok\|WETH\/USDC ist umgezogen: neue Position #\d+ in Aero CL50/.test(line)), 240).catch(async (error: Error) => {
      console.log((await history(switcher.id)).join('\n'), (await botState(switcher.id)).note);
      throw error;
    });
    assert.ok((await history(switcher.id)).some((line) => /^ok\|WETH\/USDC zieht um \(Aero CL100 → Aero CL50\)/.test(line)), (await history(switcher.id)).join('\n'));
    // the old position: empty, back in the wallet, out of the app (under the ended ones)
    assert.equal((await d.npm.positions(oldId)).liquidity, 0n, 'alte Position leer');
    assert.equal(getAddress(await d.npm.ownerOf(oldId)), getAddress(bot.address), 'alte Position aus dem Gauge');
    const after = JSON.parse((await storage()).einstellungen!) as { slots: Slot[]; bots: { id: string; slotId?: string }[] };
    assert.ok(!after.slots.some((slot) => slot.id === moving!.id), 'alte Position aus der App');
    // the new one: the CL50 pool, staked like the old one, with its settings, watched by the switcher
    const newSlot = after.slots.find((slot) => slot.id === after.bots.find((entry) => entry.id === switcher.id)!.slotId)!;
    assert.ok(newSlot, 'der Pool-Wechsler folgt der neuen Position');
    const newId = BigInt(newSlot.positionId);
    const newPosition = await d.npm.positions(newId);
    assert.equal(Number(newPosition.tickSpacing), 50, 'neue Position im CL50-Pool');
    assert.ok((newPosition.liquidity as bigint) > 0n);
    if (wasStaked) assert.equal(getAddress(await d.npm.ownerOf(newId)), getAddress(await pool50.gauge.getAddress()), 'gestakt wie die alte');
    assert.equal(newSlot.mode, 'automatisch');
    assert.equal(newSlot.stake, moving!.stake);
    assert.equal(newSlot.compoundHours, moving!.compoundHours);
    assert.ok(JSON.stringify(newSlot.range) === JSON.stringify(moving!.range) || (newSlot.range as { art: string }).art === 'manuell', `Range wie die alte: ${JSON.stringify(newSlot.range)}`);
    // the first position of this test moved: the checks of the key vault and of removing the wallet look at the new one
    if (`position/${moving!.id}` === stateKey) stateKey = `position/${newSlot.id}`;
    // the steps after this one move the pools' prices: the new position only watched, like the CL50 one before 1.56.0
    await until('kein Rebalance offen', async () => !JSON.parse((await storage())[`position/${newSlot.id}`] ?? '{}').rebalance, 120);
    await gotoTab('Positionen');
    await page.locator('section.position', { hasText: `#${newId}` }).getByRole('button', { name: 'Nur beobachten', exact: true }).click();
    await until('neue Position nur beobachtet', async () => (JSON.parse((await storage()).einstellungen!).slots as Slot[]).some((slot) => slot.id === newSlot.id && slot.mode === 'beobachten'), 20);
    await gotoTab('Bots');
    await until('Karte des Pool-Wechslers', async () => /ist umgezogen/.test(await (await openBot(switcher.id)).innerText()), 20);
    await scrollTo(await openBot(switcher.id));
    await shot('38n-pool-wechsler-umgezogen');
    ok(`Pool-Wechsler: Position #${oldId} (Aero CL100, Liquidität ${oldLiquidity}) von selbst in Aero CL50 umgezogen: aufgelöst, mit denselben Token als #${newId}${wasStaked ? ' gestakt' : ''} neu angelegt, mit den alten Einstellungen; der Bot folgt der neuen Position`);
  }

  // learning trader: replays the past on Hyperliquid's candles (played by the test), learns on paper; a new budget
  const botsBefore = (await savedBots()).length;
  dialog = await newBot('Lern-Trader', 'Token, den der Bot handelt');
  await dialog.getByLabel('Token, den der Bot handelt', { exact: true }).selectOption({ label: 'WETH' });
  await dialog.getByLabel('Kauft mit (Stablecoin)', { exact: true }).selectOption({ label: 'USDC' });
  assert.equal(await dialog.getByLabel('Budget in Dollar', { exact: true }).inputValue(), '500');
  // new bots go by the market cycle; this one by the entries as before
  assert.equal(await dialog.getByLabel('Wie er lernt', { exact: true }).inputValue(), 'cycle');
  assert.ok(await dialog.getByLabel('Kerzen', { exact: true }).isHidden());
  await dialog.getByLabel('Wie er lernt', { exact: true }).selectOption('patterns');
  await dialog.getByLabel('Kerzen', { exact: true }).selectOption('4h');
  assert.ok(/Frei im Wallet: [\d.,]+ USDC/.test(await dialog.innerText()), 'freies USDC unter dem Budget');
  await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
  const learnBot = await added(botsBefore + 1);
  assert.equal(learnBot.kind, 'trader');
  assert.equal(learnBot.mode, 'test', 'neue Bots starten im Testmodus');
  await until('Rückblick des Lern-Traders', async () => (await history(learnBot.id)).some((line) => /\|Rückblick über \d+ 4-Stunden-Kerzen/.test(line)), 120);
  assert.ok(apiCalls.some((call) => call.url === 'https://api.hyperliquid.xyz/info' && /"coin":"ETH","interval":"4h"/.test(call.body)), 'Kerzen von Hyperliquid');
  {
    const traderCard = await openBot(learnBot.id);
    await until('Karte des Lern-Traders', async () => (await traderCard.locator('ol.trader-road li').count()) === 5, 30);
    const text = await traderCard.innerText();
    // headings are set in capitals by the CSS (innerText gives them so)
    for (const part of ['Road to Glory', 'Rookie', 'Glory', 'Zugewiesen', 'Im Testmodus bleibt das Budget unberührt']) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `${part}: ${text}`);
    assert.equal(await traderCard.locator('svg.trader-curve').count(), 1, 'Kurve des Buchs');
    assert.equal(await traderCard.locator('[aria-current="step"]').count(), 1, 'Level jetzt markiert');
    await traderCard.getByRole('button', { name: 'Budget ändern' }).click();
    const budget = page.locator('.dialog', { hasText: 'Budget zuweisen' });
    await budget.waitFor();
    await budget.getByLabel('Budget in Dollar', { exact: true }).fill('750');
    await budget.getByRole('button', { name: 'Zuweisen', exact: true }).click();
    await until('Budget gespeichert', async () => (JSON.parse((await storage()).einstellungen!).bots as { id: string; budgetUsd?: number }[]).some((b) => b.id === learnBot.id && b.budgetUsd === 750), 10);
    assert.ok((await history(learnBot.id)).some((line) => /^ok\|Budget zugewiesen: 750 \$ \(Kapital vorher 500 \$\)/.test(line)), (await history(learnBot.id)).join('\n'));
    assert.equal(await authCount('Budget erhöhen'), 0, 'im Testmodus ohne Fingerabdruck/PIN');
    // a protected space between the number and "$" (glueUnits)
    await until('neues Budget auf der Karte', async () => /750\s\$/.test(await traderCard.innerText()), 10);
    await scrollTo(traderCard);
    await shot('38b-lern-trader');
  }
  ok('Lern-Trader: im Testmodus angelegt (WETH/USDC, 4-Stunden-Kerzen, Budget 500 $), Rückblick über die Kerzen von Hyperliquid, Karte mit Road to Glory und Kurve; Budget über „Budget ändern“ auf 750 $');

  // with real money: the learner at the level "Trader" with its own trades (written into its saved state, as if it had
  // earned them) and a buy signal of EMA-Kreuz 9/21 (stop 2 ATR); automatic: it buys WETH with 25 % of its capital of
  // 750 $, then WETH falls in the pool and it sells at the stop, the loss lowers its capital
  {
    const traderCard = await openBot(learnBot.id);
    await traderCard.getByRole('button', { name: 'Bearbeiten' }).click();
    dialog = page.locator('.dialog', { hasText: 'Lern-Trader bearbeiten' });
    await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await until('Lern-Trader automatisch', async () => (await savedBots()).some((entry) => entry.id === learnBot.id && entry.mode === 'auto'), 10);
    const before = await storage();
    const learner = parseLearner(before[`botlearn/${learnBot.id}`], Date.now());
    assert.ok(learner.evaluated > 0, 'Lernstand gespeichert');
    learner.level = LIVE_LEVEL;
    learner.ownTrades = Math.max(learner.ownTrades, OWN_TRADES_FOR_LIVE);
    learner.halted = undefined;
    learner.position = undefined;
    const traderState = JSON.parse(before[`bot/${learnBot.id}`]!) as { lastPrice?: number; trade?: unknown; nextAt?: number };
    const wethUsd = traderState.lastPrice!;
    assert.ok(wethUsd > 0, 'Kurs von WETH gemerkt');
    const decision: EnterDecision = {
      action: 'enter',
      variant: 'ema-cross:9-21:A',
      atr: wethUsd * 0.0025,
      signalTime: learner.evaluated,
      live: true,
      fraction: 0.25,
      why: 'Einstieg: EMA-Kreuz 9/21 (Test).',
    };
    traderState.trade = { action: 'enter', at: Date.now(), why: decision.why, decision };
    // no new candle in between (the replay's learning stays as it is)
    traderState.nextAt = Date.now() + 3_600_000;
    // both WETH/USDC pools at one price (nobody arbitrages them here): the bot buys in the cheaper one, the wallet
    // takes its price from the deeper one
    await moveTo(await tick(), 50);
    const usdcBeforeBuy = await balance(d.usdc);
    const wethBeforeBuy = await balance(d.weth);
    await page
      .evaluate(
        ([learnKey, learnText, stateKey, stateText]) => {
          const native = (window as any).AeroNative;
          native.storageSet(learnKey, learnText);
          native.storageSet(stateKey, stateText);
          location.reload();
        },
        [`botlearn/${learnBot.id}`, serializeLearner(learner), `bot/${learnBot.id}`, JSON.stringify(traderState)],
      )
      .catch(() => undefined);
    await page.waitForLoadState();
    await until('Kauf mit echtem Geld', async () => (await history(learnBot.id)).some((line) => /^ok\|Kauf: /.test(line)), 180);
    const spent = usdcBeforeBuy - (await balance(d.usdc));
    const boughtWeth = (await balance(d.weth)) - wethBeforeBuy;
    assert.ok(spent > usdc('180') && spent <= usdc('187.5'), `25 % von 750 $: ${formatUnits(spent, 6)} USDC`);
    assert.ok(boughtWeth > 0n, 'WETH gekauft');
    const afterBuy = await botState(learnBot.id) as { holding?: { amount: string; usd: number } };
    assert.equal(afterBuy.holding?.amount, boughtWeth.toString(), 'der Bot weiß, was er hält');
    const bought = parseLearner((await storage())[`botlearn/${learnBot.id}`], Date.now());
    assert.equal(bought.position?.live, true, 'Position mit echtem Geld');
    assert.ok(bought.position!.stop < bought.position!.entry, 'Stopp unter dem Kaufkurs');
    await gotoTab('Bots');
    await until('Karte mit offener Position', async () => /WETH/.test(await (await openBot(learnBot.id)).innerText()), 30);
    await scrollTo(await openBot(learnBot.id));
    await shot('38c-lern-trader-kauf');

    // WETH 1 % cheaper in the pool: below the stop (0,5 % under the buy), the bot sells all it bought
    const wethFirstNow = getAddress(await token0.getAddress()) === getAddress(wethAddress);
    const tickBeforeStop = await tick();
    const tick50BeforeStop = Number((await pool50.pool.slot0()).tick);
    const stopTick = wethFirstNow ? tickBeforeStop - 100 : tickBeforeStop + 100;
    await moveTo(stopTick);
    await moveTo(stopTick, 50);
    const usdcBeforeSell = await balance(d.usdc);
    await until('Verkauf am Stopp', async () => (await history(learnBot.id)).some((line) => /^ok\|Verkauf: /.test(line)), 180);
    assert.equal(await balance(d.weth), wethBeforeBuy, 'alles verkauft, was er gekauft hat');
    assert.ok((await balance(d.usdc)) > usdcBeforeSell, 'USDC aus dem Verkauf');
    const afterSell = await botState(learnBot.id) as { holding?: unknown; capitalUsd?: number; profitUsd?: number };
    assert.equal(afterSell.holding, undefined);
    assert.ok((afterSell.profitUsd ?? 0) < 0 && (afterSell.capitalUsd ?? 750) < 750, `Verlust senkt das Kapital: ${JSON.stringify(afterSell)}`);
    const sold = parseLearner((await storage())[`botlearn/${learnBot.id}`], Date.now());
    assert.equal(sold.position, undefined);
    assert.equal(sold.trades[0]?.live, true, 'echter Trade im Buch');
    assert.equal(sold.trades[0]?.reason, 'stop');
    assert.ok(sold.trades[0]!.ret < 0, 'mit Verlust');
    await moveTo(tickBeforeStop);
    await moveTo(tick50BeforeStop, 50);
    ok(`Lern-Trader mit echtem Geld (Level Trader, automatisch): Kauf von WETH für ${formatUnits(spent, 6)} USDC (25 % von 750 $), Stopp nach 1 % Rückgang, alles verkauft, Verlust ${(afterSell.profitUsd ?? 0).toFixed(2)} $ im Kapital und als echter Trade im Buch`);
  }

  // by the market cycle: the old bot switches with one tap, starts a new book and shows the phase, its mistakes and what
  // it tried against them on twelve coins
  {
    cycleCandles = true;
    const traderCard = await openBot(learnBot.id);
    await until('Umstellen angeboten', async () => (await traderCard.locator('.cycle-switch').count()) === 1, 20);
    await traderCard.getByRole('button', { name: 'Umstellen' }).click();
    await until('umgestellt', async () => (await savedBots()).some((entry) => entry.id === learnBot.id && (entry as { method?: string }).method === 'cycle'), 20);
    await until('Marktphase auf der Karte', async () => (await traderCard.locator('.cycle-phase .cycle-row').count()) === 2, 150);
    const text = (await traderCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(text, /Erfahrung mit genau dieser Phase: [+−][\d,]+ % in den 10 Tagen danach/i, text);
    assert.match(text, /Aus Fehlern lernen/i);
    assert.match(text, /\d+ Verluste?, im Schnitt/, text);
    assert.equal(await traderCard.locator('.cycle-switch').count(), 0);
    const learner = parseLearner((await storage())[`botlearn/${learnBot.id}`], Date.now());
    assert.ok(learner.cycle && learner.replay!.trades >= 2, JSON.stringify(learner.replay));
    assert.ok(new Set(apiCalls.filter((call) => /"interval":"1d"/.test(call.body)).map((call) => /"coin":"(\w+)"/.exec(call.body)![1])).size >= 12, 'Lernrunde über zwölf Coins');
    await traderCard.locator('details', { hasText: 'Was er über Marktphasen weiß' }).first().locator('summary').click();
    assert.equal(await traderCard.locator('.cycle-cell').count(), 16);
    // the plan at the top: what it does now, and at which closes it buys or sells
    const planText = (await traderCard.locator('.bot-plan').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(planText, /Plan\s+(Abwarten|Dabei): /i, planText);
    assert.match(planText, learner.position ? /Verkauft/ : /Kauft[^\n]*\n+\s*\S+ über etwa|Kauft nach dem nächsten/, planText);
    assert.match(planText, /Einmal am Tag nach dem Tagesschluss/, planText);
    await scrollTo(traderCard);
    await shot('38r-lern-trader-plan');
    await scrollTo(traderCard.locator('.cycle-phase'));
    await shot('38o-lern-trader-zyklus');
    await scrollTo(traderCard.locator('.cycle-mistakes'));
    await shot('38p-lern-trader-fehler');
    cycleCandles = false;
    ok(`Lern-Trader nach Marktzyklen: mit einem Tipp umgestellt, neues Buch aus dem Rückblick (${learner.replay!.trades} Trades), Marktphase mit Erfahrung, Karte der Phasen, Ursachen der Verluste und geprüfte Gegenmittel`);
  }

  // portfolio trader: only ETH on Base (the other coins have no candles in the test); first on paper with the review of
  // the rule, then automatic: it buys WETH with its budget of 300 $ in the local pool
  {
    const before = (await savedBots()).length;
    dialog = await newBot('Portfolio-Trader');
    const coinChips = dialog.locator('.portfolio-coin-chips .chip');
    assert.equal(await dialog.locator('.portfolio-coin-chips .chip.selected').count(), 9, 'neun Coins vorgewählt');
    // where its money comes from: the stablecoin with the most in the wallet, picked beforehand
    const sourceSelect = dialog.getByLabel('Geld aus', { exact: true });
    await until('Geld aus: USDC auf Base', async () => /^USDC auf Base · [\d.,]+ im Wallet$/.test(((await sourceSelect.locator('option:checked').innerText().catch(() => '')) || '').trim()), 15).catch(async (error) => {
      throw new Error(`${(error as Error).message}\nAuswahl: ${await sourceSelect.evaluate((element) => [...(element as HTMLSelectElement).options].map((option) => `${option.selected ? '*' : ''}${option.text}`).join(' | ')).catch(() => '?')}`);
    });
    // a budget too small for its coins: the form says it would buy nothing
    const budgetHint = dialog.locator('.portfolio-budget-hint');
    await dialog.getByLabel('Budget in Dollar', { exact: true }).fill('20');
    await until('Hinweis: zu kleines Budget', async () => /^So kauft er nie: Mit 20,00 \$ auf 9 Coins ist ein Anteil etwa 2,22 \$, höchstens 4,44 \$\. Käufe unter 10,00 \$ lässt er aus/.test((await budgetHint.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 5);
    assert.ok(await budgetHint.evaluate((element) => element.classList.contains('warn')), 'als Warnung');
    await scrollTo(budgetHint);
    await shot('38a-portfolio-budget-klein');
    for (const chip of await coinChips.all()) {
      const name = await chip.getAttribute('aria-label');
      if ((await chip.getAttribute('aria-pressed')) === 'true' && name !== 'ETH') await chip.click();
    }
    for (const chip of await dialog.locator('.bots-chain-chips .chip').all()) {
      const name = await chip.getAttribute('aria-label');
      if (((await chip.getAttribute('aria-pressed')) === 'true') !== (name === 'Base')) await chip.click();
    }
    // 37 coins to pick (XRP among them); the form says when a picked coin is on none of the picked chains
    assert.equal(await coinChips.count(), 37, 'Coins zur Wahl');
    const missingHint = dialog.locator('.portfolio-coin-missing');
    assert.equal(await missingHint.isVisible(), false, 'ETH gibt es auf Base');
    await dialog.locator('.portfolio-coin-chips .chip[aria-label="SOL"]').click();
    await until('Hinweis zu SOL', async () => /Nicht auf den gewählten Chains: SOL \(BNB Chain\)/.test(await missingHint.innerText().catch(() => '')), 5);
    await dialog.locator('.portfolio-coin-chips .chip[aria-label="SOL"]').click();
    await until('Hinweis weg', async () => !(await missingHint.isVisible()), 5);
    await dialog.getByLabel('Budget in Dollar', { exact: true }).fill('300');
    await until('Hinweis: Geld aus USDC auf Base', async () => /^Sein freies Geld \(was nicht in Coins steckt\) legt er in USDC auf Base für sich zurück; dort liegen [\d.,]+ USDC\.$/.test((await budgetHint.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 5);
    // interest on the free money only with the user's consent: off in a new bot
    assert.equal(await dialog.getByLabel('Freies Geld verzinsen').isChecked(), false, 'Zinsen nur mit Zustimmung');
    await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const pfBot = (await added(before + 1)) as SavedBot & { coins?: string[]; chains?: string[]; risk?: string; parkCash?: boolean; source?: { chainId: string; token: string; symbol?: string } };
    assert.ok(!pfBot.parkCash, 'ohne Zustimmung kein Parken');
    assert.equal(pfBot.source?.chainId, '8453');
    assert.equal(pfBot.source?.token.toLowerCase(), usdcAddress.toLowerCase());
    assert.equal(pfBot.source?.symbol, 'USDC');
    assert.equal(pfBot.kind, 'portfolio');
    assert.deepEqual(pfBot.coins, ['ETH']);
    assert.deepEqual(pfBot.chains, ['8453']);
    assert.equal(pfBot.risk, 'calm');
    assert.equal(pfBot.mode, 'test');
    await until('Rückblick des Portfolio-Traders', async () => (await history(pfBot.id)).some((line) => /\|Rückblick über \d+ Tage/.test(line)), 120);
    assert.ok(apiCalls.some((call) => call.url === 'https://api.hyperliquid.xyz/info' && /"coin":"ETH","interval":"1d"/.test(call.body)), 'Tageskerzen von Hyperliquid');
    await until('Papier-Kauf', async () => (await history(pfBot.id)).some((line) => /^Test\|ok\|Papier-Kauf: ETH/.test(line)), 60);
    const pfCard = await openBot(pfBot.id);
    await until('Karte des Portfolio-Traders', async () => (await pfCard.locator('li.portfolio-coin').count()) === 1, 30);
    const text = await pfCard.innerText();
    for (const part of ['Wert jetzt', 'Ergebnis Papier', 'Rückblick', 'Nur halten', 'Größter Rückgang']) assert.ok(text.toLowerCase().includes(part.toLowerCase()), `${part}: ${text}`);
    assert.equal(await pfCard.locator('svg.trader-curve').count(), 1, 'Kurve des Rückblicks');
    // in the test mode nothing of the wallet is kept for it
    assert.match((await pfCard.locator('.portfolio-wallet').innerText()).replace(/[\u00a0\u202f]/g, ' '), /Im Wallet für den Bot\s*Geld aus USDC auf Base\s*Testmodus: Er rechnet nur auf dem Papier/i);
    assert.equal(await pfCard.locator('li.portfolio-coin.wanted').count(), 1, 'ETH im Aufwärtstrend');
    // one coin: its slot is the whole capital
    assert.match(await pfCard.locator('.portfolio-slot').innerText(), /Anteil\s+100\s%/);
    // the review with the chart tools on top (they inform, the trend decides)
    const toolRows = pfCard.locator('.portfolio-tools-list li');
    assert.equal(await toolRows.count(), 6, 'sechs Zusatz-Werkzeuge im Rückblick (mit der Bitcoin-Marktlage)');
    const toolsText = (await pfCard.locator('.portfolio-tools').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    for (const part of ['Zusatz-Werkzeuge', 'Fibonacci', 'RSI', 'MACD', 'ADX', 'Überkauft abbauen', 'Bitcoin-Marktlage', 'größter Rückgang', 'Regel']) assert.ok(toolsText.includes(part) || toolsText.includes(part.toUpperCase()), `${part}: ${toolsText}`);
    assert.ok(apiCalls.some((call) => call.url === 'https://api.hyperliquid.xyz/info' && /"coin":"BTC","interval":"1d"/.test(call.body)), 'Tageskerzen von Bitcoin für die Marktlage');
    // the market (Bitcoin fell below its 200-day average), the free money on paper with the vault's interest
    const marketText = (await pfCard.locator('.portfolio-market').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(marketText, /Marktlage:\s*Bitcoin [\d,]+ % unter seinem 200-Tage-Schnitt/);
    // without consent: the free money stays in the wallet; the card names the vault it could use
    await until('Karte ohne Zinsen', async () => /ohne Zinsen; andere Bots fassen es nicht an\. Möglich wären gerade [\d,]+ % in Steakhouse USDC/.test((await pfCard.locator('.portfolio-cash').innerText()).replace(/[\u00a0\u202f]/g, ' ')), 30);
    assert.equal(await pfCard.locator('.portfolio-parked').count(), 0);
    await scrollTo(pfCard);
    await pfCard.getByRole('button', { name: 'Zinsen erlauben …' }).click();
    const consent = page.locator('.dialog', { hasText: 'Zinsen auf freies Geld erlauben?' });
    const consentText = (await consent.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(consentText, /Jetzt wäre es Steakhouse USDC \(Morpho, Base, TVL [\d,]+ Mio\. \$\) mit [\d,]+ % im Jahr; frei sind [\d.,]+ \$/);
    for (const part of ['nur seine eigenen Anteile', 'für die anderen Bots gesperrt', 'Risiko']) assert.ok(consentText.includes(part), `${part}: ${consentText}`);
    await shot('38c-zinsen-zustimmung');
    await consent.getByRole('button', { name: 'Erlauben', exact: true }).click();
    await until('Zustimmung gespeichert', async () => (await savedBots()).some((entry) => entry.id === pfBot.id && (entry as { parkCash?: boolean }).parkCash === true), 10);
    const pfParked = pfCard.locator('.portfolio-parked');
    await until('Papier-Zinsen', async () => /Steakhouse USDC/.test(await pfParked.innerText().catch(() => '')), 60);
    const paperBox = (await pfParked.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    for (const part of ['auf dem Papier', 'Gerechnet mit', 'Wert jetzt', 'APR', 'Zinsen bisher']) assert.ok(paperBox.toLowerCase().includes(part.toLowerCase()), `${part}: ${paperBox}`);
    assert.equal(await pfCard.getByRole('button', { name: 'Zinsen ausschalten' }).count(), 1);
    assert.match((await pfCard.locator('.portfolio-cash-review').innerText()).replace(/[\u00a0\u202f]/g, ' '), /Zinsen auf das freie Geld: [+−][\d.,]+ % statt/);
    const pfPlan = (await pfCard.locator('.bot-plan').innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match(pfPlan, /Plan\s+(Abwarten|Meist abwarten|Dabei sein): /i, pfPlan);
    assert.match(pfPlan, /freies Geld verzinst er auf dem Papier mit [\d,]+ % im Jahr/, pfPlan);
    assert.match(pfPlan, /Einmal am Tag nach dem Tagesschluss, nächstes Mal /, pfPlan);
    await scrollTo(pfCard);
    await shot('38d-portfolio-trader');
    // the coin's chart analysis, folded under its row
    const analysis = pfCard.locator('details.portfolio-analysis');
    assert.equal(await analysis.count(), 1, 'Analyse je Coin');
    await analysis.locator('summary').click();
    await until('Analyse aufgeklappt', async () => (await analysis.getAttribute('open')) !== null, 5);
    // the bots tab glues numbers and units with a no-break space
    const analysisText = (await analysis.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    for (const part of ['Fibonacci', 'Fibonacci-Stufen', '23,6 %', '61,8 %', 'RSI (14)', 'MACD', 'ADX (14)', 'Bollinger (20, 2)', 'entscheiden nicht mit']) assert.ok(analysisText.includes(part), `${part}: ${analysisText}`);
    // funding of ETH's perpetual: 0,00412 % an hour is 36,1 % a year
    assert.match(analysisText, /Funding\s*\+36,1 % im Jahr, hoch: .* offene Kontrakte 2,1 Mrd\. \$/);
    assert.match(analysisText, /Unterstützung|Widerstand/);
    await scrollTo(analysis);
    await shot('38e-portfolio-analyse');

    // the two risks side by side on the card: the other one is a tap and a question away, at any time, and back again
    {
      const nbsp = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');
      const risks = pfCard.locator('.portfolio-risks');
      const choice = (word: string) => risks.getByRole('button', { name: new RegExp(`^Risiko ${word}`) });
      for (const word of ['Ruhig', 'Normal']) assert.match(nbsp(await choice(word).innerText()), /[+−][\d.,]+ %\s+Rückgang bis −[\d,]+ %/, word);
      assert.deepEqual([await choice('Ruhig').getAttribute('aria-pressed'), await choice('Normal').getAttribute('aria-pressed')], ['true', 'false']);
      await scrollTo(risks);
      await shot('38o-portfolio-risiko');
      await choice('Normal').click();
      const question = page.locator('.dialog', { hasText: 'Auf „Normal“ wechseln?' });
      const asked = nbsp(await question.innerText());
      assert.match(asked, /Heute will er damit 100 % seines Kapitals in Coins halten, mit „Ruhig“ sind es \d+ %\./);
      for (const part of ['Länger zurück, mit dem Absturz von 2022', '+142 % bei höchstens 42 % Rückgang', 'Sein Not-Stopp steht bei 35 % Rückgang', 'Testmodus', 'Zurückwechseln geht jederzeit']) assert.ok(asked.includes(part), `${part}: ${asked}`);
      await shot('38p-portfolio-risiko-frage');
      const riskOf = async () => ((await savedBots()).find((entry) => entry.id === pfBot.id) as { risk?: string } | undefined)?.risk;
      const buys = async () => (await history(pfBot.id)).filter((line) => /^Test\|ok\|Papier-Kauf: ETH/.test(line)).length;
      const buysBefore = await buys();
      await question.getByRole('button', { name: 'Wechseln', exact: true }).click();
      await until('Risiko „Normal“ gespeichert', async () => (await riskOf()) === 'normal', 10);
      // the bot looks at once: it buys the rest of the coin's slot on paper and works out its review with the new risk
      await until('Papier-Kauf mit „Normal“', async () => (await buys()) > buysBefore, 60);
      await until('Karte: „Normal“ gewählt, Rückblick neu', async () => (await choice('Normal').getAttribute('aria-pressed')) === 'true' && /Regel „Normal“, so wie/.test(nbsp(await pfCard.locator('.portfolio-review').innerText().catch(() => ''))), 60);
      assert.ok((await history(pfBot.id)).some((line) => /Risiko „Normal“ statt „Ruhig“/.test(line)), 'im Verlauf des Bots');
      await choice('Ruhig').click();
      await page.locator('.dialog', { hasText: 'Auf „Ruhig“ wechseln?' }).getByRole('button', { name: 'Wechseln', exact: true }).click();
      await until('Risiko „Ruhig“ gespeichert', async () => (await riskOf()) === 'calm', 10);
      // sold at the price it bought at: a small loss, the costs of the swaps
      await until('Papier-Verkauf mit „Ruhig“', async () => (await history(pfBot.id)).some((line) => /^Test\|nein\|Papier-Verkauf: ETH .* · −0,\d+ \$/.test(line)), 60);
      ok('Portfolio-Trader: Risiko „Ruhig“ und „Normal“ nebeneinander auf der Karte mit Rückblick, Wechsel mit Rückfrage (Anteil heute, Absturz 2022, Not-Stopp) und wieder zurück, der Bot passt gleich an, was er hält');
    }

    await pfCard.getByRole('button', { name: 'Bearbeiten' }).click();
    dialog = page.locator('.dialog', { hasText: 'Portfolio-Trader bearbeiten' });
    await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
    const usdcBefore = await balance(d.usdc);
    const wethBefore = await balance(d.weth);
    cheapTips = true;
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await until('Portfolio-Trader automatisch', async () => (await savedBots()).some((entry) => entry.id === pfBot.id && entry.mode === 'auto'), 10);
    await until('Kauf mit echtem Geld', async () => (await history(pfBot.id)).some((line) => /^ok\|Kauf ETH: /.test(line)), 180);
    const spent = usdcBefore - (await balance(d.usdc));
    const bought = (await balance(d.weth)) - wethBefore;
    // "calm" takes less of a coin that swings hard (ETH's daily candles: about 95 % a year): about half the budget
    assert.ok(spent > usdc('100') && spent <= usdc('240'), `Kauf: ${formatUnits(spent, 6)} USDC`);
    assert.ok(bought > 0n, 'WETH gekauft');
    const pfState = (await botState(pfBot.id)) as SavedState & { portfolio?: { paper: boolean; holdings: Record<string, { amount: string; chainId: string }> } };
    assert.equal(pfState.portfolio?.paper, false);
    assert.equal(pfState.portfolio?.holdings.ETH?.amount, bought.toString(), 'der Bot weiß, was er hält');
    assert.equal(pfState.portfolio?.holdings.ETH?.chainId, '8453');
    await until('Karte mit WETH auf Base', async () => /Hält\s[\s\S]*Base/.test(await (await openBot(pfBot.id)).innerText()), 30);
    // the rest of the budget waits in the vault until the next buy (Steakhouse USDC: 50 Mio. $, 7,5 %)
    let parkedShares: bigint;
    {
      const vaultBefore = (await vault.balanceOf(bot.address)) as bigint;
      await until('freies Geld geparkt', async () => (await history(pfBot.id)).some((line) => /^ok\|.*freies Geld in Steakhouse USDC geparkt/.test(line)), 120);
      parkedShares = ((await vault.balanceOf(bot.address)) as bigint) - vaultBefore;
      assert.ok(parkedShares > 0n, 'Anteile am Vault dazu');
      // the card: how much went into which vault, what it is worth, at which rate
      const liveBox = (await openBot(pfBot.id)).locator('.portfolio-parked');
      await until('Karte mit dem Vault', async () => /Eingezahlt\s*[\d.,]+\s\$/.test((await liveBox.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 30);
      const liveText = (await liveBox.innerText()).replace(/[\u00a0\u202f]/g, ' ');
      for (const part of ['Steakhouse USDC', 'Morpho', 'Base', 'Wert jetzt', 'Zinsen bisher']) assert.ok(liveText.includes(part), `${part}: ${liveText}`);
      assert.match(liveText, /APR\s*[\d,]+ %/);
      const liveCash = ((await botState(pfBot.id)) as { portfolio?: { cash?: { shares?: string; inUsd?: number } } }).portfolio?.cash;
      assert.equal(BigInt(liveCash?.shares ?? '0'), parkedShares, 'der Bot kennt seine eigenen Anteile');
      // the card is drawn anew now and then: scroll again if it was replaced under the scroll
      await scrollTo((await openBot(pfBot.id)).locator('.portfolio-cash-box'));
      await shot('38f-portfolio-zinsen');
      // which money of the wallet is the bot's: its vault and its coins (the rest of its budget), locked for other bots
      const walletBox = (await openBot(pfBot.id)).locator('.portfolio-wallet');
      await until('Im Wallet für den Bot', async () => /Steakhouse USDC[\s\S]*in Coins/.test((await walletBox.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 60);
      const walletText = (await walletBox.innerText()).replace(/[\u00a0\u202f]/g, ' ');
      for (const part of ['Geld aus USDC auf Base', 'für die anderen Bots gesperrt']) assert.ok(walletText.includes(part), `${part}: ${walletText}`);
      await scrollTo(walletBox);
      await shot('38g-portfolio-wallet');
      // the wallet's list on the overview names what the bot holds
      await gotoTab('Übersicht');
      const reserved = page.locator('.wallet-token .wallet-reserved', { hasText: 'für Portfolio-Trader' });
      await until('Wallet: WETH für den Portfolio-Trader', async () => (await reserved.count()) > 0, 60);
      assert.match((await reserved.first().innerText()).replace(/[\u00a0\u202f]/g, ' '), /^[\d.,]+ für .*Portfolio-Trader/);
      await scrollTo(reserved.first());
      await shot('8b-wallet-fuer-bots');
      await gotoTab('Bots');
    }
    cheapTips = false;
    ok(`Portfolio-Trader: im Testmodus angelegt (ETH, Base, Budget 300 $; 37 Coins zur Wahl, Hinweis bei SOL ohne BNB Chain), Rückblick mit sechs Zusatz-Werkzeugen und Zinsen über die Tageskerzen von Hyperliquid, Marktlage, Analyse mit Fibonacci, RSI, MACD, ADX, Funding; Papier-Kauf; Zinsen erst nach Zustimmung auf der Karte (Dialog nennt Vault und APR), Papier-Zinsen; Geld aus USDC auf Base vorgewählt, Warnung bei 20 $ auf 9 Coins; automatisch Kauf von WETH für ${formatUnits(spent, 6)} USDC („Ruhig“ bei starker Schwankung), den Rest in Steakhouse USDC geparkt (${formatUnits(parkedShares, 6)} eigene Anteile, Karte mit Eingezahlt, Wert, APR, Zinsen), „Im Wallet für den Bot“ und Zeile in der Wallet`);

    // the portfolio trader on Hyperliquid's perps with leverage: on paper first, then automatic with the perps account
    const beforePerps = (await savedBots()).length;
    dialog = await newBot('Portfolio-Trader');
    await dialog.getByLabel('Handelt auf', { exact: true }).selectOption('perps');
    assert.ok(await dialog.locator('.portfolio-spot-fields').evaluate((element) => element.classList.contains('hidden')), 'ohne Chains und „Geld aus“');
    for (const chip of await dialog.locator('.portfolio-coin-chips .chip').all()) {
      const name = await chip.getAttribute('aria-label');
      if (((await chip.getAttribute('aria-pressed')) === 'true') !== (name === 'ETH')) await chip.click();
    }
    await dialog.getByLabel('Hebel', { exact: true }).selectOption('2');
    // "Normal" can always be picked: the leverage goes back to 1×; more leverage then says it needs the calm risk
    const leverageSelect = dialog.getByLabel('Hebel', { exact: true });
    const perpsHint = async () => (await dialog.locator('.portfolio-perps-hint').innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ');
    await dialog.getByLabel('Risiko', { exact: true }).selectOption('normal');
    await until('Hinweis: Hebel jetzt 1×', async () => /^Der Hebel steht jetzt auf 1×/.test(await perpsHint()), 5);
    assert.equal(await leverageSelect.inputValue(), '1');
    await leverageSelect.selectOption('2');
    await until('Hinweis: Hebel nur mit „Ruhig“', async () => /nur mit dem Risiko „Ruhig“/.test(await perpsHint()), 5);
    await dialog.getByLabel('Risiko', { exact: true }).selectOption('calm');
    assert.equal(await perpsHint(), '');
    await dialog.locator('label.switch', { hasText: 'Short im Abwärtstrend' }).click();
    await dialog.getByLabel('Budget in Dollar', { exact: true }).fill('400');
    await scrollTo(dialog.locator('.portfolio-perps-fields'));
    await shot('38h-portfolio-perps-formular');
    await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const perpsBot = (await added(beforePerps + 1)) as SavedBot & { venue?: string; leverage?: number; shorts?: boolean; chains?: string[] };
    assert.equal(perpsBot.venue, 'perps');
    assert.equal(perpsBot.leverage, 2);
    assert.equal(perpsBot.shorts, true);
    assert.deepEqual(perpsBot.chains, []);
    await until('Rückblick auf Hyperliquid', async () => (await history(perpsBot.id)).some((line) => /\|Rückblick über \d+ Tage .* auf Hyperliquid mit Hebel 2× und Shorts/.test(line)), 120);
    await until('Papier-Position ETH', async () => (await history(perpsBot.id)).some((line) => /^Test\|ok\|Papier: ETH-Perp kaufen/.test(line)), 60);
    const perpsCard = await openBot(perpsBot.id);
    await until('Karte: ETH long', async () => (await perpsCard.locator('li.portfolio-perp.long').count()) === 1, 30);
    const perpsText = (await perpsCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    // labels are written in capitals by the style sheet: compared without case
    for (const part of ['Hyperliquid Perps · Hebel 2× · Short im Abwärtstrend', 'In Positionen', 'Stop 1.800', 'Dieselben Coins ohne Hebel auf DEXen', 'je Order']) assert.ok(perpsText.toLowerCase().includes(part.toLowerCase()), `${part}: ${perpsText}`);
    assert.match(perpsText, /In Positionen\s+4\d\d \$ \(1,0\d×\)/i, 'Positionen gleich nach dem Papier-Kauf');
    await scrollTo(perpsCard.locator('.portfolio-perps'));
    await shot('38i-portfolio-perps-papier');
    // automatic: the perps account holds 600 USDC; the bot sets the leverage, buys at once, then places its stop
    core.perp = 600;
    await perpsCard.getByRole('button', { name: 'Bearbeiten' }).click();
    dialog = page.locator('.dialog', { hasText: 'Portfolio-Trader bearbeiten' });
    await dialog.getByRole('button', { name: 'Modus Automatisch' }).click();
    await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
    await until('Order auf Hyperliquid', async () => core.positions.has('ETH'), 120);
    const leverageSet = core.actions.find((entry) => entry.type === 'updateLeverage');
    assert.equal(leverageSet?.action.leverage, 2, 'Hebel 2× an der Börse');
    assert.equal(leverageSet?.action.isCross, true, 'Cross-Marge');
    assert.equal(leverageSet?.signer, bot.address, 'vom Wallet signiert');
    const perpsPosition = core.positions.get('ETH')!;
    assert.ok(perpsPosition.size > 0 && perpsPosition.size * 3000 <= 800 + 1, `Position ${perpsPosition.size * 3000} $ (höchstens 2 × 400 $)`);
    await until('Stop an der Börse', async () => core.stops.some((stop) => stop.coin === 'ETH'), 120);
    const perpsStop = core.stops.find((stop) => stop.coin === 'ETH')!;
    assert.equal(perpsStop.isBuy, false);
    assert.ok(Math.abs(perpsStop.size - perpsPosition.size) < 1e-4, 'Stop so groß wie die Position');
    assert.ok(Math.abs(perpsStop.triggerPx - 1800) < 1, `Stop 40 % unter 3.000 $: ${perpsStop.triggerPx}`);
    await until('Karte zeigt die Position gleich nach der Order', async () => /In Positionen\s+4\d\d \$ \(1,0\d×\)/i.test((await perpsCard.innerText()).replace(/[\u00a0\u202f]/g, ' ')), 20);
    await until('Karte: Perps-Konto und Stop', async () => /Perps-Konto: [\d.,]+\s\$/.test((await perpsCard.innerText()).replace(/[\u00a0\u202f]/g, ' ')) && /Stop 1\.800/.test((await perpsCard.innerText()).replace(/[\u00a0\u202f]/g, ' ')), 60);
    await scrollTo(perpsCard.locator('.portfolio-perps'));
    await shot('38j-portfolio-perps');
    // "Alle Positionen schließen": reduce-only at the exchange, its stop cancelled, then no real money until allowed again
    const authsBefore = await authCount('Alle Positionen schließen');
    await perpsCard.getByRole('button', { name: 'Alle Positionen schließen' }).click();
    await page.locator('.dialog', { hasText: 'Alle Positionen schließen?' }).getByRole('button', { name: 'Alle schließen', exact: true }).click();
    await until('Positionen geschlossen', async () => !core.positions.has('ETH') && !core.stops.some((stop) => stop.coin === 'ETH'), 120);
    const closing = core.actions.filter((entry) => entry.type === 'order').at(-1)!;
    assert.equal((closing.action.orders as { r: boolean }[])[0]!.r, true, 'nur reduzierend');
    assert.equal(await authCount('Alle Positionen schließen'), authsBefore + 1, 'mit Fingerabdruck/PIN');
    await until('Karte: von dir ausgelöst', async () => /Von dir ausgelöst/.test(await perpsCard.innerText()) && (await perpsCard.locator('li.portfolio-perp.long').count()) === 0, 60);
    ok(`Portfolio-Trader auf Hyperliquid Perps: Formular mit „Handelt auf“, Hebel 2×, Short im Abwärtstrend (Hebel nur mit „Ruhig“), Rückblick mit Hebel und Vergleich zu DEXen, Papier-Position ETH long; automatisch Hebel 2× (Cross) gesetzt, ETH-Perp für ${Math.round(perpsPosition.size * 3000)} $ gekauft, Stop an der Börse bei ${perpsStop.triggerPx} $, Karte mit Perps-Konto und Stop; „Alle Positionen schließen“ schließt nur reduzierend und löscht den Stop`);
  }

  // the funding carry on paper: the coin that paid most over three weeks (ETH 36 % a year, BTC 11 %), both legs
  {
    const beforeCarry = (await savedBots()).length;
    const ordersBeforeCarry = core.actions.filter((entry) => entry.type === 'order').length;
    const dialog = await newBot('Funding-Carry');
    for (const chip of await dialog.locator('.carry-coin-chips .chip').all()) {
      const name = await chip.getAttribute('aria-label');
      if (((await chip.getAttribute('aria-pressed')) === 'true') !== (name === 'BTC' || name === 'ETH')) await chip.click();
    }
    assert.equal(await dialog.getByLabel('Hebel des Shorts', { exact: true }).inputValue(), '2', 'Hebel 2× vorgewählt');
    await dialog.getByLabel('Budget in Dollar', { exact: true }).fill('600');
    await shot('38k-carry-formular');
    await dialog.getByRole('button', { name: 'Anlegen', exact: true }).click();
    const carryBot = (await added(beforeCarry + 1)) as SavedBot & { coins?: string[]; leverage?: number; budgetUsd?: number };
    assert.deepEqual(carryBot.coins, ['BTC', 'ETH']);
    assert.equal(carryBot.leverage, 2);
    assert.equal(carryBot.mode, 'test');
    await until('Papier-Carry in ETH', async () => (await history(carryBot.id)).some((line) => /^Test\|ok\|Papier: Carry in ETH/.test(line)), 120);
    const carryCard = await openBot(carryBot.id);
    await until('Karte: Funding der Coins', async () => (await carryCard.locator('table.carry-yields tr.chosen').count()) === 1, 30);
    const carryText = (await carryCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    assert.match((await carryCard.locator('table.carry-yields tr.chosen').innerText()).replace(/[\u00a0\u202f]/g, ' '), /ETH ✓\s+36,09 % im Jahr\s+24,06 %/);
    for (const part of ['UETH im Spot-Konto', 'ETH short', 'Funding bisher', 'Wechsel erst ab 4 Punkten']) assert.ok(carryText.includes(part), `${part}: ${carryText}`);
    assert.equal(core.actions.filter((entry) => entry.type === 'order').length, ordersBeforeCarry, 'im Testmodus nichts an die Börse');
    await scrollTo(carryCard.locator('.carry-box'));
    await shot('38l-carry-papier');
    ok('Funding-Carry: Formular (Coins, Budget, Hebel 2×), auf dem Papier ETH gewählt (36 % Funding im Jahr gegen 11 % bei BTC, aufs Kapital 24 %), Spot und Short gleich groß, Karte mit Tabelle der Coins; nichts an die Börse');
  }

  // emergency stop: one switch stops all bots; on again only with fingerprint/PIN
  await gotoTab('Bots');
  await status.locator('label.switch').click();
  await until('Not-Aus', async () => (await status.innerText()).includes('Not-Aus: alle Bots stehen'), 10);
  assert.equal(JSON.parse((await storage()).einstellungen!).botsHalted, true, 'Not-Aus gespeichert');
  await shot('36-bots-not-aus');
  assert.ok(await (await openBot(dca.id)).getByRole('button', { name: 'Jetzt prüfen' }).isDisabled(), '„Jetzt prüfen“ gesperrt');
  assert.match(await botPage(dca.id).locator('.bots-standing').innerText(), /Der Not-Aus ist an: Kein Bot handelt/, 'der Not-Aus steht auch auf der Seite des Bots');
  await gotoTab('Bots');
  await status.locator('label.switch').click();
  await until('wieder an', async () => /\d+ Bots an/.test(await status.innerText()), 10);
  assert.equal(await authCount('Bots wieder einschalten'), 1, 'Einschalten mit Fingerabdruck/PIN');
  assert.equal(JSON.parse((await storage()).einstellungen!).botsHalted, false);
  // the background off: every bot says so on its own page (found on the virtual phone on 30.12.2026: "Startet beim nächsten Durchlauf", and none came)
  {
    assert.equal(await (await openBot(dca.id)).locator('.bots-standing').count(), 0, 'solange alles läuft, steht dort nichts');
    await gotoTab('Übersicht');
    await page.locator('.home-account').click();
    await page.locator('.dialog label.switch', { hasText: 'Bot im Hintergrund' }).click();
    await until('Bot aus', async () => !(await page.evaluate(() => (window as any).__bot.enabled)), 10);
    await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
    const off = (await openBot(dca.id)).locator('.bots-standing');
    assert.match(await off.innerText(), /laufen zusammen mit dem Bot im Hintergrund, und der ist aus/);
    assert.match(await botPage(dca.id).innerText(), /Gekauft wird erst, wenn er an ist/);
    await shot('36b-bot-hintergrund-aus');
    await off.getByRole('button', { name: 'Hintergrund einschalten' }).click();
    await until('Bot wieder an', async () => Boolean(await page.evaluate(() => (window as any).__bot.enabled)), 10);
    await off.waitFor({ state: 'detached' });
    await gotoTab('Bots');
  }
  // orders that are done and a protection that has acted do not count as on, and their cards are short
  const done = (await Promise.all((await savedBots()).map(async (bot) => (await botState(bot.id)).done))).filter(Boolean).length;
  assert.ok(done >= 4, `${done} erledigt`);
  assert.ok((await status.innerText()).includes(`${15 - done} Bots an`), await status.innerText());
  // the list: who acts with real money, who does not, and the finished ones folded away
  const groups = page.locator('.bots-group');
  const titles = await groups.locator('h2').allInnerTexts();
  assert.deepEqual(titles, ['Mit echtem Geld', 'Ohne echtes Geld', 'Erledigt'], titles.join(' | '));
  const paper = await groups.nth(1).innerText();
  assert.match(paper, /sendet nichts[\s\S]*Testmodus/);
  assert.ok(!/Testmodus|Papier/.test(await groups.first().innerText()), await groups.first().innerText());
  const finished = page.locator('.bots-row.finished');
  assert.equal(await finished.count(), done);
  assert.equal(await finished.first().isVisible(), false, 'Erledigte sind zugeklappt');
  assert.ok((await page.evaluate(() => document.querySelector('main')!.scrollHeight)) < 1_600, 'alle Bots auf höchstens zwei Bildschirmen');
  await page.locator('.bots-finished > summary').click();
  const doneCard = await openBot((await finished.first().getAttribute('data-id'))!);
  assert.equal(await doneCard.getByRole('button', { name: 'Jetzt prüfen' }).count(), 0);
  assert.ok(!/Was er tut/i.test(await doneCard.innerText()));
  await doneCard.locator('summary', { hasText: 'Was er tat' }).click();
  await until('aufgeklappt', async () => doneCard.locator('.bots-lines').first().isVisible(), 5);
  // the phone's back button leads from the page of a bot to the list, then to the overview
  assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), true);
  await status.waitFor();
  // the mode is changed on the page of the bot: acting on its own only after a question and fingerprint or PIN
  {
    const asked = await authCount('Bot automatisch handeln lassen');
    const gas = (await savedBots()).find((entry) => entry.kind === 'gas')!;
    const gasCard = await openBot(gas.id);
    await gasCard.getByRole('button', { name: 'Automatisch', exact: true }).click();
    const ask = page.locator('.dialog', { hasText: 'Automatisch handeln?' });
    assert.match(await ask.innerText(), /Seine Limits: bis [\d.,]+\s\$ je Aktion/);
    await ask.getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal((await savedBots()).find((entry) => entry.id === gas.id)!.mode, 'test', 'abgebrochen: bleibt im Testmodus');
    await gasCard.getByRole('button', { name: 'Automatisch', exact: true }).click();
    await ask.getByRole('button', { name: 'Ja, automatisch' }).click();
    await until('Modus gespeichert', async () => (await savedBots()).find((entry) => entry.id === gas.id)!.mode === 'auto', 10);
    assert.equal(await authCount('Bot automatisch handeln lassen'), asked + 1, 'mit Fingerabdruck/PIN');
    await gasCard.getByRole('button', { name: 'Testmodus', exact: true }).click();
    await until('wieder im Testmodus', async () => (await savedBots()).find((entry) => entry.id === gas.id)!.mode === 'test', 10);
  }
  await gotoTab('Bots');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('37-bots');
  ok('Hintergrund aus oder Not-Aus: steht auf der Liste und auf der Seite jedes Bots, einschalten geht dort');
  ok('Not-Aus: ein Schalter hält alle Bots an („Jetzt prüfen“ gesperrt), wieder an nur mit Fingerabdruck/PIN; Liste nach echtem Geld getrennt, Modus auf der Seite des Bots');
}

// from here on the page as it is without a tap: what the search and the measuring below look at
await showClosed(true);
if (process.env.JOBS) await serveJobs(process.env.JOBS, { page, provider, origin: ORIGIN, gotoTab, pageFaults, pageErrors, openEnds });

// ================================================================== how quick the app is with everything in it
console.log('\n=== Tempo: alle Reiter mit allen Positionen und Bots, Prozessor auf ein Sechstel gebremst ===');
{
  const cdp = await page.context().newCDPSession(page);
  const tab = (name: string) => `nav.tabbar [aria-label="${name}"]`;
  const switchTo = (selector: string) =>
    page.evaluate(async (what) => {
      const button = document.querySelector<HTMLElement>(what)!;
      const start = performance.now();
      // (asked for first: what the page builds after the picture is not part of it)
      const picture = new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      button.click();
      await picture;
      return performance.now() - start;
    }, selector);
  // each page the way one gets there: by its tab, by the buttons of "Finden" and by those of the overview's head
  const ways: Record<string, string> = {
    Positionen: tab('Positionen'),
    Pools: tab('Finden'),
    DEXe: '.finder-modes button:last-child',
    'Pools (wieder)': '.finder-modes button:first-child',
    Swap: tab('Swap'),
    Bots: tab('Bots'),
    'Ein Bot': '.bots-row .bots-open',
    'Bots (Liste)': '.back-button',
    Übersicht: tab('Übersicht'),
    Verlauf: '.open-verlauf',
    zurück: '.back-button',
    Optionen: '.open-einstellungen',
  };
  const tabs = Object.keys(ways);
  const times = new Map<string, number[]>(tabs.map((name) => [name, []]));
  // (the tab keeps the page of a bot that was open: the way begins at the list)
  await gotoTab('Bots');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  if (process.env.PROFILE) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  for (let round = 0; round < 5; round++) {
    for (const name of tabs) {
      times.get(name)!.push(await switchTo(ways[name]!));
      await page.locator('main:not([aria-busy])').waitFor();
      await sleep(400);
    }
  }
  if (process.env.PROFILE) writeFileSync(process.env.PROFILE, JSON.stringify((await cdp.send('Profiler.stop')).profile));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1]!;
  const line = tabs.map((name) => `${name} ${Math.round(middle(times.get(name)!))} (${times.get(name)!.map(Math.round).join('/')})`).join(', ');
  console.log(`Reiterwechsel in ms: ${line}`);
  for (const name of tabs) assert.ok(middle(times.get(name)!) < 450, `${name}: ${line}`);
  ok('Tempo: jeder Reiter steht auch auf einem sechsmal langsameren Prozessor in unter einer halben Sekunde');

  // left alone, a page is only drawn anew when something on it changed (the bots here look every few seconds, a phone's
  // every minute): what nobody sees must not cost a drawing
  const LOOK_MS = 6_000;
  const calm: string[] = [];
  const restless: string[] = [];
  let most = 0;
  for (const name of tabs) {
    await page.locator(ways[name]!).first().click();
    await until(`${name} fertig gezeichnet`, async () => (await page.locator('main:not([aria-busy])').count()) === 1, 20);
    await sleep(3_000);
    const { draws, lines } = await drawsWithin(LOOK_MS);
    calm.push(`${name} ${draws}${draws ? ` (${lines.map((line) => line || 'nichts anders').join(' | ')})` : ''}`);
    // (these show nothing the bots change; every half minute the times on a page move on)
    if (/^(Pools|DEXe|Swap|Optionen)/.test(name) && draws > 2) restless.push(calm.at(-1)!);
    most = Math.max(most, draws);
  }
  console.log(`Neu gezeichnet in ${LOOK_MS / 1000} s ohne Berührung: ${calm.join(', ')}`);
  assert.deepEqual(restless, [], 'diese Seiten zeichnen sich neu, obwohl sich nichts ändert');
  assert.ok(most <= 6, `eine Seite zeichnet sich dauernd neu: ${calm.join(', ')}`);
}

// ================================================================== key vault not readable at the start
console.log('\n=== Tresor beim Start nicht lesbar (Keystore noch nicht bereit) ===');
{
  // an entry that cannot be shown: its card says so, the others and the tabs stay
  const key = Object.keys(await storage()).find((entry) => entry.startsWith('bot/'))!;
  const good = (await storage())[key]!;
  // (as the very last thing before the page goes: the running bots save their entries until then)
  const write = (text: string) =>
    page.evaluate(([at, value]) => {
      window.addEventListener('pagehide', () => {
        const fake = JSON.parse(localStorage.getItem('__fake')!);
        fake[at!] = value;
        localStorage.setItem('__fake', JSON.stringify(fake));
      });
    }, [key, text]);
  await gotoTab('Bots');
  const all = await page.locator('.bots-row').count();
  // holes in it are mended when it is read: every card is there
  await write(JSON.stringify({ ...JSON.parse(good), history: [null, 5, { at: 1 }], prices: null, failures: null }));
  await page.reload();
  await gotoTab('Bots');
  assert.deepEqual([await page.locator('.broken').count(), await page.locator('.bots-row').count()], [0, all], 'Löcher im Eintrag stören nicht');
  // what no reader can guess: something else where a sentence should be (and the bot rests, so that it stays there)
  await write(JSON.stringify({ ...JSON.parse(good), note: { a: 1 }, retryAt: 4e12, nextAt: 4e12, done: undefined, pending: undefined }));
  await page.reload();
  await gotoTab('Bots');
  assert.equal(await page.locator('.bots-row').count(), all, 'die Liste ist da');
  const ill = page.locator(`.bots-row[data-id="${key.slice('bot/'.length)}"]`);
  if (!(await ill.isVisible())) await page.locator('.bots-finished > summary').click();
  await ill.locator('.bots-open').click();
  await page.locator('.card.broken').getByText('Dieser Bot lässt sich nicht anzeigen').waitFor();
  assert.equal(await page.locator('.card.broken').getByRole('button', { name: 'Löschen' }).count(), 1);
  await shot('37b-bot-kaputt');
  assert.match((await storage()).protokoll ?? '', /lässt sich nicht anzeigen\. Es ist nichts verloren[^"]*Technischer Grund: /, 'der Grund steht im Protokoll');
  // the app is started by a payment link: it waits for the balances instead of losing the link
  const sheet = page.locator('.dialog');
  const startWith = (link: string) => page.evaluate((text) => sessionStorage.setItem('__startLink', text), link);
  const payee = new Wallet(KEYS[6]!).address;
  await startWith(`ethereum:${payee}@8453?value=2e15`);
  await write(good);
  await page.reload();
  await until('Formular nach dem Start durch einen Link', async () => (await sheet.getByLabel('Betrag', { exact: true }).inputValue().catch(() => '')) === '0,002', 60);
  assert.equal(await sheet.getByLabel('Empfänger').inputValue(), payee);
  await sheet.getByRole('button', { name: 'Abbrechen' }).click();
  const solPayee = newSolanaKeypair().address;
  await startWith(`solana:${solPayee}?amount=0.050&label=Laden`);
  await page.reload();
  await until('Solana-Formular nach dem Start durch einen Link', async () => (await page.getByRole('dialog', { name: 'Senden auf Solana' }).count()) === 1, 60);
  assert.equal(await sheet.getByLabel('Empfänger').inputValue(), solPayee);
  assert.equal(await sheet.getByLabel('Betrag', { exact: true }).inputValue(), '0,05');
  await sheet.getByText('Angabe im Link: Laden').waitFor();
  await shot('70-start-durch-solana-link');
  await sheet.getByRole('button', { name: 'Abbrechen' }).click();
  await gotoTab('Bots');
  await until('wieder alle Bots', async () => (await page.locator('.bots-row').count()) === all, 20);
  ok('Ein kaputter Eintrag: seine Karte sagt es und lässt sich löschen, alle anderen Bots und die Reiter bleiben');
}
await page.evaluate(() => localStorage.setItem('__tresorKaputt', '1'));
await page.reload();
await page.getByText(/Schlüssel ist gerade nicht lesbar/).waitFor();
saved = await storage();
assert.equal(JSON.parse(saved.einstellungen!).running, true, 'der Bot bleibt eingeschaltet');
assert.ok(saved.__tresor, 'der Schlüssel bleibt im Tresor');
assert.ok(saved[stateKey], 'die Positionsdaten bleiben');
assert.equal(await page.evaluate(() => (window as any).__bot.enabled), true, 'der Hintergrunddienst bleibt an');
await page.evaluate(() => localStorage.removeItem('__tresorKaputt'));
await page.evaluate(() => (window as any).aeroApp.onAlarm());
await until('Kopfzeile nach der Erholung', async () => /Bot läuft/.test(await page.locator('.home-account').innerText()), 30);
// the Solana key was as unreadable: without it the bot would leave the positions there alone until the next start
assert.ok(unpackKeys(saved.__tresor!).solana, 'Solana-Schlüssel im Tresor');
await page.locator('section.solana-card').getByRole('button', { name: 'Solana-Adresse kopieren' }).waitFor();
await gotoTab('Positionen');
await until('Position nach Erholung', async () => /APR live/i.test(await page.locator('section.position').first().innerText()), 60);
ok('Tresor beim Start nicht lesbar: Bot bleibt an, der nächste Weckruf lädt den Schlüssel und macht weiter');

// ================================================================== daily summary, watchdog, approvals, table, backup
console.log('\n=== Tagesbericht, Wächter, Freigaben, Tabelle, Sicherung ===');
{
  const plain = async (locator: import('playwright').Locator) => (await locator.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  const dialog = page.locator('.dialog');
  // the day's summary counts as sent until the test wants it: a pass while the hour is being changed sends none
  const reportDay = (day?: string) =>
    page.evaluate((text) => {
      const now = new Date();
      (window as any).AeroNative.storageSet('tagesbericht', text ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
    }, day);
  await reportDay();
  await gotoTab('Einstellungen');
  // the summary: from this hour on, none sent yet today
  await page.getByRole('button', { name: 'Tagesbericht und Wächter einstellen' }).click();
  assert.equal(await dialog.getByLabel('Uhrzeit des Tagesberichts').inputValue(), '20', 'ohne Wahl um 20 Uhr');
  await dialog.getByLabel('Adresse des Wächters').fill('http://hc-ping.com/abc');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  await until('nur https', async () => /https:\/\//.test(await dialog.locator('.error').innerText()), 10);
  await dialog.getByLabel('Adresse des Wächters').fill('https://hc-ping.com/test-1234');
  await dialog.getByLabel('Uhrzeit des Tagesberichts').selectOption('0');
  await shot('50-tagesbericht');
  const before = pings.length;
  await dialog.getByRole('button', { name: 'Speichern und Wächter testen' }).click();
  await until('Wächter angerufen', async () => pings.length > before, 20);
  assert.equal(pings.at(-1), 'https://hc-ping.com/test-1234|', 'nichts über die Wallet');
  await dialog.getByRole('button', { name: 'Speichern', exact: true }).click();
  const reports = async () => ((await page.evaluate(() => (window as any).__notifications)) as string[]).filter((note) => note.startsWith('Tagesbericht'));
  const sent = (await reports()).length;
  await reportDay('2020-01-01');
  await until('Tagesbericht', async () => (await reports()).length > sent, 120);
  const report = (await reports()).at(-1)!;
  assert.match(report, /24 h: [+−]?[\d.]+,\d\d \$/);
  assert.match(report, /\d+ Positionen?, [\d.]+,\d\d \$|Eine Position, /);
  await sleep(3000);
  assert.equal((await reports()).length, sent + 1, 'nur einmal am Tag');
  await until('Wächter aus dem Prüflauf', async () => pings.length > before + 1, 60);
  ok(`Tagesbericht um die eingestellte Stunde, einmal („${report.slice(0, 110)} …“); Wächter angerufen, ohne Daten der Wallet`);

  // approvals: what the "page" aero.xyz was allowed before, unlimited; taken back
  await gotoTab('Einstellungen');
  await page.getByRole('button', { name: 'Freigaben ansehen' }).click();
  await until('Suche fertig', async () => !(await dialog.locator('.approvals-state').innerText()).startsWith('Sucht'), 120);
  const rows = dialog.locator('.approval-chain li');
  // (the position manager of the test chain is none the app knows by name)
  const unlimited = rows.filter({ hasText: 'Unbegrenzt USDC' }).filter({ hasText: `${npmAddress.slice(0, 6)}…${npmAddress.slice(-4)}` });
  assert.equal(await unlimited.count(), 1, await dialog.innerText());
  assert.match(await plain(unlimited), /könnte jetzt [\d.]+,\d\d \$ nehmen/);
  assert.ok((await d.usdc.allowance(bot.address, npmAddress)) > 2n ** 127n);
  await shot('51-freigaben');
  await unlimited.getByRole('button', { name: /entziehen/ }).click();
  await until('Freigabe entzogen', async () => (await d.usdc.allowance(bot.address, npmAddress)) === 0n && (await unlimited.count()) === 0, 90);
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  ok('Freigaben: unbegrenzte Freigabe aus dem Browser gefunden (Vertrag, Betrag in Gefahr) und mit einer Transaktion entzogen');

  // the history as a table
  const overdue = async () => (JSON.parse((await storage())['kassenbuch-offen'] ?? '[]') as { at: number; chainId: string; hash: string; kind: string; title: string; tries?: number }[]).filter((entry) => Date.now() - entry.at >= 100_000);
  await until('Kassenbuch gelesen', async () => JSON.parse((await storage()).kassenbuch ?? '[]').length > 0 && (await overdue()).every((entry) => entry.tries), 150);
  // what is asked for again and again: only what the played services named and no chain ever had
  for (const entry of await overdue()) {
    console.log(`  noch offen: ${entry.kind} „${entry.title}“, Chain ${entry.chainId}, ${entry.hash}, ${entry.tries} Versuche`);
    if (entry.chainId === '8453') assert.equal(await provider.getTransactionReceipt(entry.hash), null, `nicht gelesen, obwohl die Chain sie kennt: ${JSON.stringify(entry)}`);
  }
  await gotoTab('Verlauf');
  const span = page.locator('.ledger-card').getByLabel('Zeitraum der Tabelle');
  assert.match(await span.inputValue(), /^\d{4}$/, 'zuerst das laufende Jahr');
  // everything: this run may have begun last year (31.12.2026, 23:50)
  await span.selectOption('');
  // the page drawn anew keeps the choice (until 2.3.2 it jumped back to this year)
  await gotoTab('Positionen');
  await gotoTab('Verlauf');
  assert.equal(await span.inputValue(), '', 'die Wahl bleibt');
  await page.locator('.ledger-card').getByRole('button', { name: 'Als Tabelle speichern' }).click();
  const savedFile = async () => JSON.parse((await page.evaluate(() => localStorage.getItem('__saved'))) ?? '{}') as { name?: string; mime?: string; text?: string };
  await until('Tabelle gespeichert', async () => (await savedFile()).mime === 'text/csv', 20);
  const table = await savedFile();
  assert.match(table.name!, /^Conan-Money-Verlauf-alles\.csv$/);
  const lines = table.text!.replace(/^\ufeff/, '').trimEnd().split('\r\n');
  assert.ok(lines[0]!.startsWith('Datum;Uhrzeit;Chain;Art;Vorgang;Token;Menge;Kurs USD;Wert USD'), lines[0]);
  assert.ok(lines.length > 60, `${lines.length} Zeilen`);
  for (const part of [';Position angelegt;Rebalance ', ';Liquidität entnommen;', ';Rewards getauscht;', ';Netzwerkgebühr;', ';Im Browser;', ';Gestakt;', ';Freigabe entzogen;', ';Bridge;', ';Solana;']) {
    assert.ok(lines.some((line) => line.includes(part)), `Zeile „${part}“ fehlt:\n${lines.slice(0, 40).join('\n')}`);
  }
  // the first rebalance: its deposit takes both tokens out of the wallet
  const deposit = lines.filter((line) => line.includes(';Position angelegt;Rebalance ')).slice(0, 2).map((line) => line.split(';'));
  assert.deepEqual(deposit.map((cells) => cells[5]).sort(), ['USDC', 'WETH'], JSON.stringify(deposit));
  assert.ok(deposit.every((cells) => cells[6]!.startsWith('-')), JSON.stringify(deposit));
  // prices: this chain's stablecoin is only known once the wallet was read, so not every early row has one
  const priced = lines.slice(1).map((line) => line.split(';')).filter((cells) => cells[7] !== '');
  assert.ok(priced.length > 0 && priced.every((cells) => /^-?\d/.test(cells[8]!)), `Zeilen mit Kurs: ${priced.length}`);
  await scrollTo(page.locator('.ledger-card'));
  await shot('52-tabelle');
  ok(`Verlauf als Tabelle: ${lines.length - 1} Zeilen mit Token, Menge, Kurs, Wert und Netzwerkgebühr, von EVM und Solana, benannt nach Vorgang`);

  // the tax overview of the same transactions: euros, what is not known is asked for
  {
    const taxCard = page.locator('.tax-card');
    const taxText = async () => (await taxCard.innerText()).replace(/[\u00a0\u202f]/g, ' ');
    await until('Steuer-Übersicht', async () => (await taxCard.locator('.tax-stat').count()) === 4, 60);
    await scrollTo(taxCard);
    await shot('52a-steuer');
    const text = await taxText();
    assert.match(text, /Gewinn, bis 1 Jahr gehalten\s+−?[\d.]+,\d\d €\s+davon Positionen −?[\d.]+,\d\d €[\s\S]*Erträge\s+[\d.]+,\d\d €[\s\S]*Netzwerkgebühren\s+([\d.]+,\d\d €)\s+\d+ Transaktionen/, text);
    // the gas on Base has its price; only HYPE has none here
    const [, sent = '0', open = '0'] = /(\d+) Transaktionen(?:, (\d+) ohne Kurs des Gas-Coins)?/.exec(text)!;
    assert.ok(Number(open) < Number(sent) / 2, `Gas ohne Kurs: ${open} von ${sent}`);
    assert.match(text, /keine Steuerberatung/);
    // the wallet's coins from before the app: sold without a known buying
    assert.match(text, /ETH für [\d.]+,\d\d € verkauft, der Kauf ist nicht bekannt/, text);
    const gainOf = (from: string) => Number(/bis 1 Jahr gehalten\s+(−?[\d.]+,\d\d) €/.exec(from)![1]!.replace('−', '-').replaceAll('.', '').replace(',', '.'));
    await taxCard.getByRole('button', { name: 'Kaufkurs von ETH eintragen' }).click();
    // a thousand euros, or one? asked, never guessed
    await dialog.getByLabel('Kaufkurs in Euro je ETH').fill('1.000');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await until('Rückfrage zum Kaufkurs', async () => /„1\.000“ kann zweierlei heißen/.test((await page.locator('.toasts').allInnerTexts()).join(' ')) && (await dialog.count()) === 1, 10);
    await dialog.getByLabel('Kaufkurs in Euro je ETH').fill('99999999999999');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await until('zu hoher Kaufkurs', async () => /So viel kostet kein Token/.test((await page.locator('.toasts').allInnerTexts()).join(' ')) && (await dialog.count()) === 1, 10);
    await dialog.getByLabel('Kaufkurs in Euro je ETH').fill('1000');
    assert.ok(!/zweierlei/.test((await page.locator('.toasts').allInnerTexts()).join(' ')), 'berichtigt: Die Rückfrage geht');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await until('Kaufkurs zählt', async () => /ETH: von dir eingetragen, 1\.000,00 € je Stück/.test(await taxText()) && !/ETH für .* verkauft, der Kauf ist nicht bekannt/.test(await taxText()), 20);
    assert.ok(gainOf(await taxText()) > gainOf(text), 'ETH für 1.000 € gekauft und teurer verkauft');
    await page.locator('.tax-how summary').click();
    await shot('52b-steuer-kaufkurs');
    await taxCard.getByRole('button', { name: 'Steuer-Tabelle speichern' }).click();
    await until('Steuer-Tabelle gespeichert', async () => /^Conan-Money-Steuer-\d{4}\.csv$/.test((await savedFile()).name ?? ''), 20);
    const taxLines = (await savedFile()).text!.split('\r\n');
    assert.ok(taxLines.filter((line) => line.startsWith('Verkauf;')).length > 20, taxLines.slice(0, 10).join('\n'));
    assert.ok(taxLines.some((line) => line.startsWith('Ertrag;') && line.includes(';AERO;')), 'die AERO-Rewards sind Erträge');
    assert.ok(taxLines.some((line) => line.startsWith('Summe Gewinn bis 1 Jahr;')));
    assert.deepEqual(JSON.parse((await storage()).steuer!).known, { ETH: { price: 1000 } });
    ok('Steuer-Übersicht: Gewinne, Erträge und Gebühren des Jahres in Euro, unbekannter Kauf getrennt und mit eigenem Kaufkurs gerechnet, Tabelle gespeichert');

    // two buys from before: much ETH 355 days ago (cheap: free of tax in a few days), AERO a month ago (dear: a loss)
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    const old: [Date, { token: string; symbol: string; amount: number; usd: number }][] = [
      [ago(355), { token: 'native', symbol: 'ETH', amount: 5_000, usd: 100 }],
      [ago(30), { token: await d.aero.getAddress(), symbol: 'AERO', amount: 1_000_000, usd: 50 }],
    ];
    const kept = await page.evaluate(
      (buys) => {
        const native = (window as any).AeroNative;
        const before: Record<string, string | null> = { kassenbuch: native.storageGet('kassenbuch') };
        for (const { at, month, move } of buys) {
          const key = `kassenbuch/${month}`;
          before[key] ??= native.storageGet(key);
          const list = JSON.parse(native.storageGet(key) ?? '[]');
          native.storageSet(key, JSON.stringify([{ at, chainId: '8453', hash: `0x${at.toString(16)}`, kind: 'Tausch', title: 'früher gekauft', moves: [move, { token: '0xusdc', symbol: 'USDC', amount: -move.amount * move.usd, usd: 1 }] }, ...list]));
          native.storageSet('kassenbuch', JSON.stringify([...new Set([...JSON.parse(native.storageGet('kassenbuch') ?? '[]'), month])].sort()));
        }
        return before;
      },
      old.map(([day, move]) => ({ at: day.getTime(), month: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`, move })),
    );
    await taxCard.getByRole('button', { name: 'Kaufkurs von ETH ändern' }).click();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    const yearEnd = taxCard.locator('.tax-year-end');
    if (new Date().getMonth() === 11) {
      await until('Verluste zum Jahresende', async () => /Im Minus: zählt bei einem Verkauf bis 31\.12\.[\s\S]*AERO\s+−[\d.]+,\d\d €/.test((await yearEnd.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 20);
      assert.ok(!/ETH/.test(await yearEnd.innerText()), 'ETH steht im Plus');
      await scrollTo(yearEnd);
      await shot('52g-steuer-jahresende');
    } else assert.equal(await yearEnd.count(), 0, 'nur im Dezember');
    // before the sale: how many days until it is free
    await gotoTab('Swap');
    const swap = page.locator('.swap-card');
    const own = await swap.getByLabel('Von', { exact: true }).locator('option').allInnerTexts();
    await swap.getByLabel('Von', { exact: true }).selectOption({ index: own.findIndex((name) => /^ETH · Base/.test(name)) });
    await swap.getByLabel('Betrag', { exact: true }).fill('0,5');
    const note = swap.locator('.tax-hint');
    await until('Hinweis vor dem Verkauf', async () => /^Noch 1[01] Tage warten, dann ist der Verkauf steuerfrei/.test((await note.innerText().catch(() => '')).replace(/[\u00a0\u202f]/g, ' ')), 90);
    await scrollTo(note);
    await shot('52h-steuer-hinweis');
    await swap.getByRole('button', { name: 'Tauschen', exact: true }).click();
    const question = page.locator('.dialog', { hasText: 'Tausch bestätigen' });
    await until('Hinweis in der Frage', async () => (await question.locator('.tax-hint.wait').count()) === 1, 60);
    await question.getByRole('button', { name: 'Abbrechen' }).click();
    await swap.getByLabel('Betrag', { exact: true }).fill('');
    await page.evaluate((before) => {
      const native = (window as any).AeroNative;
      for (const [key, value] of Object.entries(before)) value === null ? native.storageRemove(key) : native.storageSet(key, value);
    }, kept);
    ok('Steuer-Hinweis: vor dem Verkauf stehen die Tage, bis er steuerfrei ist, im Dezember die Käufe im Minus');
  }

  // amounts in euros: what the user's money is worth everywhere, the bots go on in dollars
  {
    const amountOf = (text: string) => Number(/([\d.]+,\d\d)/.exec(text)![1]!.replace(/\./g, '').replace(',', '.'));
    const total = () => page.locator('.wallet-total').first().innerText();
    await gotoTab('Übersicht');
    await until('Gesamtguthaben in Dollar', async () => /\d\s*\$/.test(await total()), 60);
    const usd = amountOf(await total());
    await gotoTab('Einstellungen');
    const row = page.locator('.currency-row');
    await row.getByRole('button', { name: 'Euro' }).click();
    await until('Euro-Kurs', async () => /1 € = 1,08 \$/.test((await row.innerText()).replace(/[\u00a0\u202f]/g, ' ')), 60);
    await scrollTo(row);
    await shot('52c-euro-einstellung');
    await gotoTab('Übersicht');
    await until('Gesamtguthaben in Euro', async () => /\d\s*€/.test(await total()), 30);
    const eur = amountOf(await total());
    assert.ok(Math.abs(eur * 1.08 - usd) < usd * 0.02, `${usd} $ sind bei 1,08 $ je Euro nicht ${eur} €`);
    await shot('52d-euro-uebersicht');
    // (what stays in dollars has its own name: the dollar tokens' watch and the bots)
    const left = await page.locator('main .wallet-card, main .positions-card, main .overview-positions').allInnerTexts();
    assert.ok(!left.some((text) => /\d[\u00a0 ]\$/.test(text)), `noch in Dollar: ${left.join(' | ').match(/.{0,60}\d[\u00a0 ]\$/g)?.join(' … ')}`);
    await gotoTab('Positionen');
    await until('Positionen in Euro', async () => /\d\s€/.test(await page.locator('main').innerText()), 20);
    await shot('52e-euro-positionen');
    const inDollars = (await page.locator('main').innerText()).match(/.{0,40}\d[\u00a0 ]\$/g) ?? [];
    assert.deepEqual(inDollars.filter((text) => !/(ab|über|je) [\d.,]+[\u00a0 ]\$/.test(text)), [], 'keine Beträge in Dollar auf den Karten');
    await gotoTab('Pools');
    await until('Pools in Euro', async () => /TVL\s+[\d.,]+[\s\u00a0](Tsd\.|Mio\.)?\s*€/.test(await page.locator('main').innerText()), 30);
    await shot('52f-euro-pools');
    await gotoTab('Bots');
    assert.ok(!/\d\s€/.test(await page.locator('main').innerText()), 'die Bots bleiben in Dollar');
    await gotoTab('Einstellungen');
    await row.getByRole('button', { name: 'Dollar' }).click();
    await gotoTab('Übersicht');
    await until('wieder in Dollar', async () => /\d\s*\$/.test(await total()), 20);
    ok(`Beträge in Euro: ${usd} $ = ${eur} €, auch Positionen und Pools; Bots, Grenzen und Filter bleiben in Dollar, mit einem Tipp zurück`);
  }

  // the backup: encrypted, without the key; brought back after a change
  await gotoTab('Einstellungen');
  await page.getByRole('button', { name: 'Sicherung öffnen' }).click();
  await dialog.getByLabel('Passwort der Sicherung').fill('kurz');
  await dialog.getByRole('button', { name: 'Datei speichern' }).click();
  await until('zu kurz', async () => /mindestens 8/.test(await dialog.locator('.error').innerText()), 10);
  await dialog.getByLabel('Passwort der Sicherung').fill('ein gutes Passwort');
  await dialog.getByLabel('Passwort wiederholen').fill('ein gutes Passwort');
  await shot('53-sicherung');
  await dialog.getByRole('button', { name: 'Datei speichern' }).click();
  await until('Sicherung gespeichert', async () => /^Conan-Money-Sicherung-/.test((await savedFile()).name ?? ''), 60);
  const file = (await savedFile()).text!;
  const all = await storage();
  assert.ok(!file.includes(bot.address) && !file.includes(all.__tresor!.slice(2, 40)) && !file.includes('einstellungen'), 'nur verschlüsselt');
  const statsBefore = JSON.parse(all[stateKey]!).stats;
  await until('Dialog zu', async () => (await dialog.count()) === 0, 10);
  // the phone lost its record: the position's profit and loss is gone
  await page.evaluate((key) => {
    const native = (window as any).AeroNative;
    const state = JSON.parse(native.storageGet(key));
    delete state.stats;
    native.storageSet(key, JSON.stringify(state));
    native.storageRemove('kassenbuch');
  }, stateKey);
  await page.getByRole('button', { name: 'Sicherung öffnen' }).click();
  await dialog.locator('.backup-load').click();
  await until('Datei gewählt', async () => (await dialog.innerText()).includes('Sicherung öffnen'), 10);
  await dialog.getByLabel('Passwort der Sicherung').fill('ein falsches Passwort');
  await dialog.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await until('falsches Passwort', async () => /Passwort passt nicht/.test(await dialog.locator('.error').innerText()), 30);
  await dialog.getByLabel('Passwort der Sicherung').fill('ein gutes Passwort');
  await dialog.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await until('Nachfrage', async () => (await dialog.innerText()).includes('Sicherung zurückholen?'), 30);
  assert.match(await plain(dialog), /\d+ Position(en)?, 15 Bots, [\d.]+ Transaktionen/);
  await shot('54-sicherung-zurueck');
  // it waits until nothing of the app is under way
  for (let attempt = 0; attempt < 30 && (await dialog.count()); attempt++) {
    await dialog.getByRole('button', { name: 'Zurückholen', exact: true }).click().catch(() => undefined);
    await sleep(3000);
  }
  await page.waitForLoadState();
  await until('App neu gestartet', async () => (await page.getByText('Bot im Hintergrund').count()) > 0, 60);
  const back = await storage();
  assert.deepEqual(JSON.parse(back[stateKey]!).stats.samples[0], statsBefore.samples[0], 'Gewinn/Verlust wieder da');
  assert.ok(JSON.parse(back.kassenbuch!).length > 0, 'Kassenbuch wieder da');
  const restored = JSON.parse(back.einstellungen!);
  assert.equal(restored.running, false, 'Bot aus');
  assert.equal(restored.botsHalted, true, 'Bots angehalten');
  assert.ok(back.__tresor, 'der Schlüssel blieb');
  assert.ok((JSON.parse(back.protokoll!) as { text?: string }[]).some((entry) => /^Sicherung vom .* zurückgeholt/.test(entry.text ?? '')), 'im Protokoll');
  ok('Sicherung: verschlüsselte Datei ohne Schlüssel, falsches Passwort abgelehnt, zurückgeholt mit Gewinn/Verlust und Kassenbuch; Bot aus, Bots angehalten');
}

// ================================================================== remove the wallet
console.log('\n=== Wallet entfernen ===');
/** The confirmed removal: the page starts anew, nothing that still ran for the old wallet reaches the next one. */
const removed = async (confirm: () => Promise<void>) => {
  await page.evaluate(() => ((window as any).__oldPage = true));
  await confirm();
  await until('Seite neu gestartet', async () => (await page.evaluate(() => (window as any).__oldPage).catch(() => true)) === undefined, 30);
  await page.getByText('Conan Money einrichten').waitFor();
};
// the bot runs, so that a pass can be under way when the wallet goes
await gotoTab('Übersicht');
await page.locator('.home-account').click();
await page.locator('.dialog label.switch', { hasText: 'Bot im Hintergrund' }).click();
await page.locator('.dialog').getByRole('button', { name: 'Schließen' }).click();
await until('Bot an', async () => (await page.evaluate(() => localStorage.getItem('__botNow'))) === 'true', 20);
await gotoTab('Einstellungen');
// without fingerprint or PIN the wallet stays
await page.evaluate(() => {
  (window as any).__authAnswer = false;
});
await page.getByRole('button', { name: 'Wallet entfernen' }).click();
await page.getByText('Wallet aus der App entfernen?').waitFor();
await page.locator('.dialog').getByRole('button', { name: 'Entfernen' }).click();
await sleep(500);
assert.ok((await storage()).__tresor, 'ohne Fingerabdruck/PIN bleibt der Schlüssel');
assert.ok(((await page.evaluate(() => (window as any).__auths)) as string[]).includes('Wallet entfernen'));
await page.evaluate(() => {
  (window as any).__authAnswer = true;
});
await page.getByRole('button', { name: 'Wallet entfernen' }).click();
await page.getByText('Wallet aus der App entfernen?').waitFor();
// (the nodes hang meanwhile: the bot's pass does not end, the app says what it does and goes on without it)
nodesHang = true;
await page.evaluate(() => (window as any).aeroApp.onAlarm());
await sleep(2_000);
assert.ok(await page.evaluate(() => (window as any).__cycles.begin > (window as any).__cycles.end), 'ein Durchgang des Bots läuft und kommt nicht weiter');
const removalBegan = Date.now();
await removed(async () => {
  await page.locator('.dialog').getByRole('button', { name: 'Entfernen' }).click();
  const veil = page.getByRole('alertdialog', { name: 'Wallet wird entfernt …' });
  await veil.waitFor({ timeout: 5_000 });
  await shot('90-wallet-wird-entfernt');
  assert.equal(await veil.getByRole('button').count(), 0);
  assert.equal(await page.evaluate(() => (window as any).aeroApp.onBack()), true, 'die Zurück-Taste schließt es nicht');
  assert.equal(await veil.count(), 1);
});
nodesHang = false;
assert.ok(Date.now() - removalBegan < 25_000, `entfernt nach ${Date.now() - removalBegan} ms`);
saved = await storage();
assert.equal(saved.__tresor, undefined, 'Schlüssel gelöscht');
assert.equal(saved[stateKey], undefined, 'Positionsdaten gelöscht');
assert.equal(saved.walletHistory, undefined, 'Verlauf der Wallet gelöscht');
assert.equal(saved.myVaults, undefined, '„Meine Vaults“ gelöscht');
assert.equal(saved.solanaPositions, undefined, 'Solana-Positionen gelöscht');
assert.ok(!Object.keys(saved).some((key) => key.startsWith('bot/')), 'Zustände der Bots gelöscht');
assert.ok(!Object.keys(saved).some((key) => key.startsWith('kassenbuch') || key === 'freigaben'), 'Kassenbuch und Freigaben gelöscht');
assert.deepEqual(JSON.parse(saved.einstellungen ?? '{}').bots ?? [], [], 'Bots gelöscht');
// (as the old page left it, the new one has not said anything yet)
assert.equal(await page.evaluate(() => localStorage.getItem('__botNow')), 'false', 'Hintergrunddienst aus');
ok('Wallet entfernt: Schlüssel, Positionsdaten (auch die Solana-Positionen) und Bots gelöscht, Hintergrunddienst aus');

// ================================================================== a new device: the app finds the positions itself
console.log('\n=== Neues Gerät: Positionen der Wallet finden ===');
// like the web app on an iPhone next to the Android app: nothing of this wallet on the device (the network settings
// stay, the local chain stands in for Base)
await page
  .evaluate(() => {
    const all = JSON.parse(localStorage.getItem('__fake') ?? '{}');
    delete all.beendet;
    all.vertraege = JSON.stringify({ ...JSON.parse(all.vertraege), findPositions: true });
    localStorage.setItem('__fake', JSON.stringify(all));
    location.reload();
  })
  .catch(() => undefined);
await page.waitForLoadState();
await page.getByText('Conan Money einrichten').waitFor();
{
  // a wallet made in the app: the words are asked before anything is kept, and "Zurück" shows the same ones
  const dialog = page.locator('.dialog');
  await shot('65-einrichten');
  walletMade = true;
  await page.getByRole('button', { name: 'Neue Wallet anlegen' }).click();
  const words = async () => dialog.locator('.phrase-grid li strong').allInnerTexts();
  const phrase = await words();
  assert.equal(phrase.length, 12);
  await shot('66-neue-wallet');
  await dialog.getByRole('button', { name: 'Ich habe sie aufgeschrieben' }).click();
  const questions = dialog.locator('.phrase-question');
  await questions.first().waitFor();
  assert.equal(await questions.count(), 3);
  await dialog.getByRole('button', { name: 'Prüfen' }).click();
  await dialog.getByText('Wähle für jede Frage ein Wort.').waitFor();
  const answer = async (right: boolean) => {
    for (const question of await questions.all()) {
      const word = phrase[Number(await question.getAttribute('data-id')) - 1]!;
      const chips = question.locator('.chip');
      const all = await chips.allInnerTexts();
      await chips.nth(right ? all.indexOf(word) : all.findIndex((entry) => entry !== word)).click();
    }
    await dialog.getByRole('button', { name: 'Prüfen' }).click();
  };
  await answer(false);
  await dialog.getByText('Das stimmt nicht mit deiner Phrase überein').waitFor();
  assert.equal((await storage()).__tresor, undefined, 'vor der Prüfung ist nichts gespeichert');
  await dialog.getByRole('button', { name: 'Zurück' }).click();
  await until('dieselben Wörter', async () => (await words()).join(' ') === phrase.join(' '), 10);
  await dialog.getByRole('button', { name: 'Ich habe sie aufgeschrieben' }).click();
  await questions.first().waitFor();
  await answer(true);
  await page.locator('.home-account').waitFor({ timeout: 30_000 });
  const keys = unpackKeys((await storage()).__tresor!);
  assert.equal(keys.evm, HDNodeWallet.fromPhrase(phrase.join(' '), undefined, "m/44'/60'/0'/0/0").privateKey, 'Konto 1 wie in MetaMask');
  assert.equal(keys.phrase, phrase.join(' '));
  assert.ok(keys.solana);
  // the next account comes from the same words, without typing anything
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Konto hinzufügen' }).click();
  await dialog.getByRole('button', { name: 'Neues Konto anlegen' }).click();
  await page.locator('.side-account').waitFor();
  assert.equal(unpackKeys((await storage()).__tresor!).accounts?.[0]?.evm, HDNodeWallet.fromPhrase(phrase.join(' '), undefined, "m/44'/60'/0'/0/1").privateKey);
  await page.locator('.home-account').click();
  await dialog.getByRole('button', { name: 'Bot-Konto bearbeiten' }).click();
  await dialog.getByRole('button', { name: 'Seed-Phrase anzeigen' }).click();
  await until('Seed-Phrase nach der Bestätigung', async () => (await words()).join(' ') === phrase.join(' '), 10);
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await gotoTab('Einstellungen');
  await page.getByRole('button', { name: 'Wallet entfernen' }).click();
  await page.getByText('Ohne deine zwölf Wörter auf Papier kommt danach niemand mehr an das Geld').waitFor();
  await removed(() => dialog.getByRole('button', { name: 'Entfernen' }).click());
  assert.equal((await storage()).aktivesKonto, undefined);
  ok('Neue Wallet: zwölf Wörter, drei davon abgefragt (falsch: nichts gespeichert), Konten wie in MetaMask, nächstes Konto aus denselben Wörtern, Phrase nur mit Fingerabdruck/PIN, vor dem Entfernen gewarnt');
}
await page.locator('textarea').first().fill(KEYS[2]!);
await page.getByRole('button', { name: 'Speichern und weiter' }).click();
await page.getByText('Bot im Hintergrund').waitFor();
await until(
  'Positionen von selbst gefunden',
  // positions come in one DEX after the other; the search is over when the log names what it added. The slowest part asks
  // the real node of the Robinhood Chain for the logs of Fables' hooks: 139 requests in December 2026, some 2.5 minutes,
  // and more as the chain grows
  async () =>
    (JSON.parse((await storage()).einstellungen!).slots as unknown[]).length > 0 &&
    (JSON.parse((await storage()).protokoll ?? '[]') as Array<{ text?: string }>).some((entry) => /der Wallet gefunden und hinzugefügt/.test(entry.text ?? '')),
  420,
);
const foundSlots = JSON.parse((await storage()).einstellungen!).slots as { positionId: string; mode: string }[];
// the positions the wallet still has staked (#zapId was sent away above): the NFT lies in a gauge, not in the wallet
const stakedFound: string[] = [];
for (const slot of foundSlots) {
  if (getAddress(await d.npm.ownerOf(BigInt(slot.positionId))) !== getAddress(bot.address)) stakedFound.push(slot.positionId);
}
assert.ok(stakedFound.length > 0, `eine gestakte Position ist dabei (${foundSlots.map((slot) => slot.positionId).join(', ')})`);
const stakedId = stakedFound[0]!;
assert.ok(foundSlots.every((slot) => slot.mode === 'beobachten'), 'alle nur beobachtet: auf dem zweiten Gerät rebalanced der Bot nicht');
// the notice is a toast in the page (gone after a few seconds); the log keeps it
const searchLog = JSON.parse((await storage()).protokoll ?? '[]') as Array<{ text?: string }>;
assert.ok(searchLog.some((entry) => /der Wallet gefunden und hinzugefügt/.test(entry.text ?? '')), 'Hinweis im Protokoll');
await gotoTab('Positionen');
const foundCard = page.locator('section.position', { hasText: `#${stakedId}` });
await until('gefundene Karte gestakt', async () => (await foundCard.count()) === 1 && (await foundCard.innerText()).includes('Gestakt · verdient AERO'), 90);
await shot('41-positionen-gefunden');
ok(`Neues Gerät (wie die Web-App auf dem iPhone): ${foundSlots.length} Position(en) der Wallet von selbst gefunden, auch die gestakte #${stakedId}, alle „Nur beobachten“`);

// ================================================================== the same wallet on two devices
console.log('\n=== Zwei Geräte, ein Stand ===');
{
  const old = BigInt((foundSlots.find((slot) => slot.positionId !== stakedId) ?? foundSlots[0]!).positionId);
  // by its own number: the card of the new one names the old one in its history ("#13 → #14")
  const cardOf = (id: bigint) => page.locator('section.position', { has: page.locator('.position-id', { hasText: new RegExp(`#${id}\\s*$`) }) });
  const slotId = (JSON.parse((await storage()).einstellungen!).slots as { id: string; positionId: string }[]).find((slot) => slot.positionId === old.toString())!.id;
  const recordOf = async (id: string) => (JSON.parse((await storage())[`position/${id}`] ?? '{}') as { stats?: { samples: { t: number }[] } }).stats;
  await until('Aufzeichnung der alten Position', async () => ((await recordOf(slotId))?.samples.length ?? 0) > 0, 60);
  const since = (await recordOf(slotId))!.samples[0]!.t;
  const { slots: before } = JSON.parse((await storage()).einstellungen!) as { slots: unknown[] };
  // the app is closed here, as on an iPhone; on the other device its bot rebalances: everything out, a new position from it
  // (closed: a page of the same address without the app in it; on about:blank the Java part of the test has no storage)
  const address = page.url();
  await page.goto(new URL(CLOSED, address).href);
  const npmBot = d.npm.connect(bot) as Contract;
  const was = await d.npm.positions(old);
  if (getAddress(await d.npm.ownerOf(old)) === gaugeAddress) await (await (gauge.connect(bot) as Contract).withdraw(old)).wait();
  const [weth0, usdc0] = (await Promise.all([d.weth.balanceOf(bot.address), d.usdc.balanceOf(bot.address)])) as [bigint, bigint];
  await (
    await npmBot.multicall([
      npmBot.interface.encodeFunctionData('decreaseLiquidity', [{ tokenId: old, liquidity: was.liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n }]),
      npmBot.interface.encodeFunctionData('collect', [{ tokenId: old, recipient: bot.address, amount0Max: 2n ** 128n - 1n, amount1Max: 2n ** 128n - 1n }]),
      npmBot.interface.encodeFunctionData('burn', [old]),
    ])
  ).wait();
  const [weth1, usdc1] = (await Promise.all([d.weth.balanceOf(bot.address), d.usdc.balanceOf(bot.address)])) as [bigint, bigint];
  const out = [weth1 - weth0, usdc1 - usdc0];
  const spacing = Number(was.tickSpacing);
  const at = Math.floor((await tick()) / spacing) * spacing;
  // (exactly the amounts, as every bot approves them)
  await (await (d.weth.connect(bot) as Contract).approve(npmAddress, out[0]!)).wait();
  await (await (d.usdc.connect(bot) as Contract).approve(npmAddress, out[1]!)).wait();
  const receipt = await (
    await npmBot.mint({
      token0: was.token0,
      token1: was.token1,
      tickSpacing: was.tickSpacing,
      tickLower: at - 5 * spacing,
      tickUpper: at + 6 * spacing,
      amount0Desired: getAddress(was.token0) === wethAddress ? out[0] : out[1],
      amount1Desired: getAddress(was.token0) === wethAddress ? out[1] : out[0],
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: bot.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  const minted = receipt!.logs.find((log: { address: string; topics: string[] }) => log.address === npmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]!) === 0n)!;
  const anew = BigInt(minted.topics[3]!);
  // opened again: nothing to tap, the old one leaves and the new one comes by itself
  await page.goto(address);
  await gotoTab('Positionen');
  await until('die neue Position ist da, die alte weg', async () => (await cardOf(anew).count()) === 1 && (await cardOf(old).count()) === 0, 150);
  const { slots: after } = JSON.parse((await storage()).einstellungen!) as { slots: { id: string; positionId: string; mode: string }[] };
  assert.equal(after.length, before.length, 'keine doppelt, keine zu viel');
  const now = after.find((slot) => slot.positionId === anew.toString())!;
  assert.equal(now.mode, 'beobachten');
  await until('Aufzeichnung fortgeführt', async () => (await recordOf(now.id))?.samples[0]?.t === since, 60);
  await until('Zeile zum Abgleich', async () => /^Mit der Wallet abgeglichen: \d\d:\d\d Uhr/.test(await page.locator('main .compare-line').first().innerText()), 60);
  // (the new one took over the clock of the old one, but was never rebalanced or compounded by this app)
  const cardText = (await cardOf(anew).innerText()).replace(/[\u00a0\u202f]/g, ' ');
  assert.ok(!/letzte[rs]? (Compound |Rebalance )?vor/i.test(cardText), cardText);
  await shot('41a-zwei-geraete');
  ok(`Zwei Geräte, ein Stand: Auf dem anderen Gerät neu aufgestellt (#${old} → #${anew}); beim nächsten Öffnen ist die alte von selbst heraus, die neue da, mit dem Ergebnis der alten`);
}

// ================================================================== close all positions at once
console.log('\n=== Alle Positionen auflösen ===');
{
  const openSlots = JSON.parse((await storage()).einstellungen!).slots as unknown[];
  await gotoTab('Übersicht');
  await page.locator('label.switch', { hasText: 'Bot im Hintergrund' }).click();
  await until('Bot an', async () => JSON.parse((await storage()).einstellungen!).running === true, 10);
  await gotoTab('Positionen');
  await until('alle gelesen', async () => (await page.locator('section.position').count()) === openSlots.length, 90);
  const held = async () => Promise.all([d.usdc, d.weth, d.aero].map(async (token) => (await token.balanceOf(bot.address)) as bigint));
  const before = await held();
  const said = async () => (JSON.parse((await storage()).protokoll ?? '[]') as Array<{ t?: number; text?: string }>).map((entry) => entry.text ?? '');
  const saidBefore = (await said()).length;
  const dialog = page.locator('.dialog');
  await until('Dialog mit allen', async () => {
    await page.getByRole('button', { name: 'Alle Positionen auflösen' }).click();
    if ((await dialog.innerText()).includes(openSlots.length === 1 ? 'Eine Position auflösen?' : `Alle ${openSlots.length} Positionen auflösen?`)) return true;
    await dialog.getByRole('button', { name: 'Abbrechen' }).click();
    return false;
  }, 90);
  assert.equal(await dialog.locator('.close-all-list li').count(), openSlots.length);
  assert.equal(await dialog.getByLabel('Auszahlen als').inputValue(), 'dollar', 'in Dollar vorgewählt');
  await shot('55-alle-aufloesen');
  await dialog.getByRole('button', { name: 'Alle auflösen', exact: true }).click();
  await until('alle Positionen aufgelöst', async () => (JSON.parse((await storage()).einstellungen!).slots as unknown[]).length === 0, 300);
  // the other token of each pair (and the rewards) went into dollars: nothing of them is left over
  const [usdcNow, wethNow, aeroNow] = await held();
  const words = (await said()).slice(saidBefore > 40 ? -40 : saidBefore);
  assert.ok(usdcNow! > before[0]!, 'in Dollar ausgezahlt');
  assert.ok(wethNow! <= before[1]! + weth('0.0001') && aeroNow! <= before[2]! + weth('0.01'), `übrig: ${formatUnits(wethNow! - before[1]!, 18)} WETH, ${formatUnits(aeroNow! - before[2]!, 18)} AERO\n${words.join('\n')}`);
  await until('keine Karte mehr', async () => (await page.locator('section.position').count()) === 0, 30);
  ok(`Alle auflösen: ${openSlots.length} Positionen mit einem Knopf (Liste, Fingerabdruck/PIN), in Dollar ausgezahlt`);
}

assert.ok(rpcCalls.batched > 0 && rpcCalls.inBatches > rpcCalls.batched * 2, `Multicall3 genutzt: ${JSON.stringify(rpcCalls)}`);
ok(
  `Lesende Aufrufe gebündelt: ${rpcCalls.inBatches} in ${rpcCalls.batched} Multicall3-Anfragen, ${rpcCalls.alone} einzeln`,
);

assert.deepEqual(pageErrors, [], `Fehler in der Seite: ${pageErrors.join('; ')}`);
assert.deepEqual(faultsSeen, [], `Auf den Bildern:\n${faultsSeen.join('\n')}`);
ok('Jedes Bild geprüft: kein „NaN“ oder „undefined“, keine doppelten Wörter, Beträge mit Komma, Symbole vor dem Text, nichts läuft aus dem Bild');
await browser.close();
console.log(`\nAlle App-Szenarien bestanden (Screenshots: ${SHOTS}):\n${results.join('\n')}`);
process.exit(0);

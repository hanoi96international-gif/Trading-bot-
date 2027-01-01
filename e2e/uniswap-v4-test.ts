// End-to-end test of the bot with Uniswap V4 positions on a local anvil chain (no real money). The contracts are
// the published, compiled Uniswap V4 artifacts (npm packages @uniswap/v4-core 1.0.2, v4-periphery 1.0.3,
// universal-router 2.0.0, the versions deployed on the real chains): PoolManager, PositionManager, StateView,
// V4Quoter, UniversalRouter, Permit2 (its runtime code at the canonical address) and WETH9.
// V1: native ETH/USDC position, price rises above the range, rebalance with the real start command
// V2: compound of that position (fees in WETH and USDC)
// V3: plain ERC-20 pool, price falls below the range, rebalance in the process
// V4: status with POSITION_ID shows the plan; POOL_ADRESSE alone is refused with a clear text
// V5: the app's trades (swap, „Im Bot anlegen“) in V4 pools
// V6: pools with a hook: one without rights to change amounts is managed, one with "returns delta" rights refused
// V8: the value in dollars where only the position's own pool, with an unusual fee, prices the token
// V9: the pool's books of the last day (finder, "APR je Range") against what a position earned
// V10: the ways of a swap in pools whose hook takes a share, refuses the quoter or lets nobody swap, and tokens that keep a
//      part of a transfer or cannot be sold: what the trial at the chain says is what the swap brings, to the last digit
// V11: what the finder's card says lies in a pool nobody is in, and in one with money beside the price only
// Preparation: e2e/vorbereiten.sh, then: npm run e2e:uniswap-v4
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AbiCoder,
  Contract,
  ContractFactory,
  JsonRpcProvider,
  MaxUint256,
  NonceManager,
  Wallet,
  ZeroAddress,
  ZeroHash,
  getAddress,
  parseUnits,
  type Signer,
  id,
  zeroPadValue,
} from 'ethers';
import { ERC20_ABI, PERMIT2_ABI } from '../src/abis.ts';
import { NotSentError, type SwapPlan, Trader, type TraderOptions } from '../src/app/trader.ts';
import type { WalletHome } from '../src/app/wallet-home.ts';
import { Chain, SendLock } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { PERMIT2 } from '../src/dexes.ts';
import { fileDocument } from '../src/files.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import { MULTICALL3_CODE } from '../src/multicall3-code.ts';
import type { Notifier } from '../src/notify.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, StateStore } from '../src/state.ts';
import {
  ACTIONS,
  type PoolKey,
  decodePositionInfo,
  liquidityForAmounts,
  pairKey,
  poolIdOf,
  sqrtPriceX96AtTick,
} from '../src/uniswap-v4.ts';
import { checkPoolBooks } from './buecher-pruefung.ts';
import { KEYS, TestWallet, deploy } from './deploy.ts';

const BOT = fileURLToPath(new URL('..', import.meta.url));
const ARTIFACTS = fileURLToPath(new URL('./uniswap-v4-artefakte', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8551);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'uniswap-v4-e2e-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const coder = AbiCoder.defaultAbiCoder();
/** SETTLE_PAIR: pays both currencies from the caller (the bot itself does not use it). */
const SETTLE_PAIR = 0x0d;
const KEY_TYPE = 'tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)';

function v4Artifact(name: string): { abi: unknown[]; bytecode: string } {
  const file = `${ARTIFACTS}/${name}.json`;
  if (!existsSync(file)) throw new Error(`${file} fehlt. Zuerst e2e/vorbereiten.sh ausführen.`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function deployV4(signer: Signer, name: string, args: unknown[]): Promise<Contract> {
  const art = v4Artifact(name);
  const contract = await new ContractFactory(art.abi as never, art.bytecode, signer).deploy(...args);
  await contract.waitForDeployment();
  return contract as unknown as Contract;
}

// ------------------------------------------------------------------ chain with the Uniswap V4 contracts
const anvil = spawn(ANVIL, ['--chain-id', '8453', '--port', String(PORT), '--silent'], { stdio: 'ignore' });
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, undefined, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await new JsonRpcProvider(RPC, 8453, { staticNetwork: true }).getBlockNumber();
    break;
  } catch {
    if (i > 100) throw new Error('anvil startet nicht');
    await sleep(100);
  }
}

const deployerWallet = new TestWallet(KEYS[0]!, provider);
const deployer = new NonceManager(deployerWallet);
const me = deployerWallet.address;
await provider.send('anvil_setCode', [PERMIT2, readFileSync(`${ARTIFACTS}/Permit2.runtime.hex`, 'utf8').trim()]);
const poolManager = await deployV4(deployer, 'PoolManager', [me]);
const pmAddress = await poolManager.getAddress();
const wethContract = await deployV4(deployer, 'WETH9', []);
const wethAddress = await wethContract.getAddress();
// the token descriptor only renders the NFT picture (tokenURI), which the bot never asks for
const posm = await deployV4(deployer, 'PositionManager', [pmAddress, PERMIT2, 300_000n, ZeroAddress, wethAddress]);
const posmAddress = await posm.getAddress();
const stateView = await deployV4(deployer, 'StateView', [pmAddress]);
const quoter = await deployV4(deployer, 'V4Quoter', [pmAddress]);
// the router's Uniswap V2 and V3 parts are not used (no factories here)
const router = await deployV4(deployer, 'UniversalRouter', [
  [PERMIT2, wethAddress, ZeroAddress, ZeroAddress, ZeroHash, ZeroHash, pmAddress, ZeroAddress, posmAddress],
]);
const routerAddress = await router.getAddress();
const quoterAddress = await quoter.getAddress();
const stateViewAddress = await stateView.getAddress();
const swapHelper = await deployV4(deployer, 'PoolSwapTest', [pmAddress]);
const swapHelperAddress = await swapHelper.getAddress();
const permit2 = new Contract(PERMIT2, PERMIT2_ABI, provider);

const usdcToken = await deploy(deployer, 'Mocks', ['USD Coin', 'USDC', 6], {}, 'TestToken');
const otherToken = await deploy(deployer, 'Mocks', ['Test Token', 'TKN', 18], {}, 'TestToken');
const usdcAddress = getAddress(await usdcToken.getAddress());
const otherAddress = getAddress(await otherToken.getAddress());
const erc20 = new Contract(ZeroAddress, ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)'], provider);
const balanceOf = (token: string, owner: string): Promise<bigint> => (erc20.attach(token) as Contract).balanceOf(owner);

// pool A: native ETH / USDC, 0.3 %, at 3000 USDC per ETH (ETH is currency0, address 0)
const keyA = pairKey(ZeroAddress, usdcAddress, 3000, 60);
// pool B: USDC / TKN, 0.05 %, at 2 USDC per TKN
const keyB = pairKey(usdcAddress, otherAddress, 500, 10);
const usdcIs0InB = getAddress(keyB.currency0) === usdcAddress;
function sqrtPriceFor(raw1per0: number): bigint {
  return BigInt(Math.floor(Math.sqrt(raw1per0) * 2 ** 48)) * 2n ** 48n;
}
await (await poolManager.connect(deployer).getFunction('initialize')(keyTuple(keyA), sqrtPriceFor(3000 * 10 ** (6 - 18)))).wait();
await (
  await poolManager
    .connect(deployer)
    .getFunction('initialize')(keyTuple(keyB), sqrtPriceFor(usdcIs0InB ? 0.5 * 10 ** (18 - 6) : 2 * 10 ** (6 - 18)))
).wait();

const lp = new TestWallet(KEYS[1]!, provider);
const botA = new TestWallet(KEYS[2]!, provider);
const trader = new TestWallet(KEYS[3]!, provider);
const botB = new TestWallet(KEYS[4]!, provider);
const eth = (value: string) => parseUnits(value, 18);
const usdc = (value: string) => parseUnits(value, 6);
await provider.send('anvil_setBalance', [trader.address, `0x${eth('10000000').toString(16)}`]);
await provider.send('anvil_setBalance', [lp.address, `0x${eth('10000000').toString(16)}`]);
for (const wallet of [lp, botA, trader, botB]) {
  const big = wallet === lp || wallet === trader;
  await (await usdcToken.mint(wallet.address, usdc(big ? '300000000' : '50000'))).wait();
  await (await otherToken.mint(wallet.address, eth(big ? '100000000' : '10000'))).wait();
}

// ------------------------------------------------------------------ helpers
function keyTuple(key: PoolKey): [string, string, number, number, string] {
  return [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks];
}

async function slot0(key: PoolKey): Promise<{ sqrtPriceX96: bigint; tick: number }> {
  const s = await stateView.getSlot0(poolIdOf(key));
  return { sqrtPriceX96: s.sqrtPriceX96 as bigint, tick: Number(s.tick) };
}

async function tick(key: PoolKey): Promise<number> {
  return (await slot0(key)).tick;
}

/** ERC-20 → Permit2 → spender, unlimited (only for the test's own wallets). */
async function allowThroughPermit2(token: string, signer: Wallet, spender: string): Promise<void> {
  const t = new Contract(token, ['function approve(address,uint256) returns (bool)'], signer);
  await (await t.getFunction('approve')(PERMIT2, MaxUint256)).wait();
  await (await (permit2.connect(signer) as Contract).getFunction('approve')(token, spender, (1n << 160n) - 1n, (1n << 48n) - 1n)).wait();
}

/** Takes back the test's own allowances of a bot wallet (the checks below are about what the bot allows). */
async function revokeTestAllowances(signer: Wallet, tokens: string[]): Promise<void> {
  for (const token of tokens) {
    const t = new Contract(token, ['function approve(address,uint256) returns (bool)'], signer);
    await (await t.getFunction('approve')(PERMIT2, 0n)).wait();
    await (await (permit2.connect(signer) as Contract).getFunction('approve')(token, posmAddress, 0n, 0n)).wait();
  }
}

/** Mints a position the way app.uniswap.org does: MINT_POSITION, SETTLE_PAIR, native coin paid with the call. */
async function mintPosition(signer: Wallet, key: PoolKey, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint): Promise<bigint> {
  const native = key.currency0 === ZeroAddress;
  for (const currency of [key.currency0, key.currency1]) if (currency !== ZeroAddress) await allowThroughPermit2(currency, signer, posmAddress);
  const { sqrtPriceX96 } = await slot0(key);
  const liquidity = liquidityForAmounts(sqrtPriceX96, sqrtPriceX96AtTick(tickLower), sqrtPriceX96AtTick(tickUpper), amount0, amount1);
  const actions: number[] = [ACTIONS.MINT_POSITION, SETTLE_PAIR];
  const params = [
    coder.encode(
      [KEY_TYPE, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'],
      [keyTuple(key), tickLower, tickUpper, liquidity, amount0 + amount0 / 100n + 1n, amount1 + amount1 / 100n + 1n, signer.address, '0x'],
    ),
    coder.encode(['address', 'address'], [key.currency0, key.currency1]),
  ];
  if (native) {
    actions.push(ACTIONS.SWEEP);
    params.push(coder.encode(['address', 'address'], [ZeroAddress, signer.address]));
  }
  const data = coder.encode(['bytes', 'bytes[]'], [Uint8Array.from(actions), params]);
  const receipt = await (
    await (posm.connect(signer) as Contract).getFunction('modifyLiquidities')(data, 2n ** 40n, {
      value: native ? amount0 + amount0 / 100n + 1n : 0n,
    })
  ).wait();
  for (const log of receipt.logs) {
    if (getAddress(log.address) === posmAddress && log.topics[0] === TRANSFER && BigInt(log.topics[1]) === 0n) return BigInt(log.topics[3]);
  }
  throw new Error('keine Positions-ID');
}

/** Moves the price of a pool to `target` with one big trade (the price limit stops it there). */
async function moveTo(key: PoolKey, target: number): Promise<void> {
  const current = await tick(key);
  const zeroForOne = target < current;
  const tokenIn = zeroForOne ? key.currency0 : key.currency1;
  const big = tokenIn === usdcAddress ? usdc('200000000') : eth('1000000');
  let value = 0n;
  if (tokenIn === ZeroAddress) value = big;
  else {
    const t = new Contract(tokenIn, ['function approve(address,uint256) returns (bool)'], trader);
    await (await t.getFunction('approve')(swapHelperAddress, MaxUint256)).wait();
  }
  await (
    await (swapHelper.connect(trader) as Contract).getFunction('swap')(
      keyTuple(key),
      [zeroForOne, -big, sqrtPriceX96AtTick(target)],
      [false, false],
      '0x',
      { value },
    )
  ).wait();
  console.log(`Preis bewegt: Tick ${current} -> ${await tick(key)}`);
}

async function positionOf(id: bigint) {
  const [{ info }, liquidity] = await Promise.all([posm.getPoolAndPositionInfo(id), posm.getPositionLiquidity(id)]);
  const decoded = decodePositionInfo(BigInt(info));
  return { tickLower: decoded.tickLower, tickUpper: decoded.tickUpper, liquidity: liquidity as bigint };
}

/** Value of a position plus extra tokens, in currency1 units at the current price (floats). */
async function value(key: PoolKey, id: bigint | undefined, extra0: bigint, extra1: bigint): Promise<number> {
  const sp = Number((await slot0(key)).sqrtPriceX96) / 2 ** 96;
  let amount0 = Number(extra0);
  let amount1 = Number(extra1);
  if (id !== undefined) {
    const p = await positionOf(id);
    const sa = Math.sqrt(1.0001 ** p.tickLower);
    const sb = Math.sqrt(1.0001 ** p.tickUpper);
    const s = Math.min(Math.max(sp, sa), sb);
    amount0 += (Number(p.liquidity) * (sb - s)) / (s * sb);
    amount1 += Number(p.liquidity) * (s - sa);
  }
  return amount0 * sp * sp + amount1;
}

function readState(file: string): BotState {
  return JSON.parse(readFileSync(file, 'utf8')) as BotState;
}

function env(extra: Record<string, string>): Record<string, string> {
  return {
    RPC_URL: RPC,
    DEX: 'uniswap-v4',
    TESTMODUS: 'nein',
    TESTCHAIN: 'ja',
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    POSITION_MANAGER_ADRESSE: posmAddress,
    ROUTER_ADRESSE: routerAddress,
    QUOTER_ADRESSE: quoterAddress,
    STATEVIEW_ADRESSE: stateViewAddress,
    ENV_DATEI: join(WORK, 'keine.env'),
    ...extra,
  };
}

function notifier(prefix: string, lines: string[]): Notifier {
  const push = (kind: string, message: string) => {
    lines.push(message);
    console.log(`  [${prefix}${kind}] ${message.replace(/\n/g, '\n    ')}`);
  };
  return { log: (m) => push('', m), warn: (m) => push(' WARNUNG', m), notify: async (m) => push(' MELDUNG', m) };
}

async function inProcessBot(prefix: string, key: string, extraEnv: Record<string, string>, lines: string[]): Promise<Rebalancer> {
  const cfg = readConfig(env({ PRIVATE_KEY: key, ...extraEnv }));
  const p = new JsonRpcProvider(RPC, undefined, { staticNetwork: true, pollingInterval: 100, cacheTimeout: -1 });
  const wallet = new Wallet(key, p);
  const out = notifier(prefix, lines);
  const bot = new Rebalancer(cfg, new Chain(p, wallet, 8453n, out.log), new StateStore(fileDocument(cfg.stateFile)), out, wallet.address);
  await bot.init();
  return bot;
}

/** The app's trader over the parts of its wallet the trades use: this chain, its keys (with the engine's send lock), WETH, token data. */
function appTrader(user: Wallet, options: TraderOptions = {}): Trader {
  const lock = new SendLock();
  const wallet = {
    provider: () => provider,
    requireEngine: () => ({ address: user.address, sendLock: () => lock, signerOn: () => user }),
    fees: async () => ({ tip: 1_000_000n, maxFee: 5_000_000_000n }),
    oracle: async () => ({ gasWethAddress: wethAddress, usd: async () => undefined, elsewhere: async () => ({ silent: false }), stableAddresses: () => [usdcAddress], learnPool: () => undefined }),
    token: async (_chain: string, address: string) => {
      const token = new Contract(address, ERC20_ABI, provider);
      return { symbol: (await token.symbol()) as string, decimals: Number(await token.decimals()) };
    },
  } as unknown as WalletHome;
  const contracts = {
    positionManager: ZeroAddress,
    swapRouter: ZeroAddress,
    quoter: ZeroAddress,
    swapPriorityFeeGwei: 0,
    uniswapV4: { positionManager: posmAddress, stateView: stateViewAddress, quoter: quoterAddress, swapRouter: routerAddress },
  };
  return new Trader(wallet, contracts, [], options);
}

/** Runs the real start command (npm start / npm run status) as a separate process. */
async function runCli(prefix: string, args: string[], extraEnv: Record<string, string>, until?: () => boolean) {
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts', ...args], {
    cwd: BOT,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...env(extraEnv) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const onData = (chunk: Buffer) => {
    output += chunk.toString();
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`  [${prefix}] ${line}`);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  if (until) {
    const started = Date.now();
    while (!until() && child.exitCode === null) {
      if (Date.now() - started > 180_000) {
        child.kill('SIGKILL');
        throw new Error(`${prefix}: Zeitüberschreitung`);
      }
      await sleep(250);
    }
    child.kill('SIGINT');
  }
  return { code: await exited, output };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** What the bot gave the V4 contracts: no unlimited ERC-20 allowance to Permit2, Permit2 allowances used up or short. */
async function assertNoStandingAllowances(owner: string, tokens: string[]): Promise<void> {
  const now = (await provider.getBlock('latest'))!.timestamp;
  for (const token of tokens) {
    const toPermit2 = (await (erc20.attach(token) as Contract).allowance(owner, PERMIT2)) as bigint;
    assert.ok(toPermit2 < 2n ** 128n, `keine unbegrenzte Freigabe an Permit2 (${token})`);
    for (const spender of [posmAddress, routerAddress]) {
      const a = await permit2.allowance(owner, token, spender);
      assert.ok(a.amount < 2n ** 128n, 'Permit2-Freigabe begrenzt');
      if (a.amount > 0n) assert.ok(Number(a.expiration) <= now + 8 * 24 * 3600, 'Permit2-Freigabe läuft ab');
    }
  }
}

const PERMIT_TOPIC = id('Permit(address,address,address,uint160,uint48,uint48)');
const APPROVAL_TOPIC = id('Approval(address,address,address,uint160,uint48)');

/** Since `fromBlock` the owner allowed the V4 contracts only by signatures (Permit events), no Permit2.approve. */
async function assertSignedPermits(owner: string, fromBlock: number): Promise<number> {
  const logs = (topic: string) => provider.getLogs({ address: PERMIT2, fromBlock, toBlock: 'latest', topics: [topic, zeroPadValue(owner, 32)] });
  const [permits, approvals] = await Promise.all([logs(PERMIT_TOPIC), logs(APPROVAL_TOPIC)]);
  assert.equal(approvals.length, 0, 'keine Permit2.approve-Transaktion');
  assert.ok(permits.length > 0, 'Freigaben über signierte Permits');
  return permits.length;
}

const results: string[] = [];
function ok(message: string): void {
  results.push(`✔ ${message}`);
  console.log(`✔ ${message}`);
}

// ------------------------------------------------------------------ market liquidity
{
  const start = await tick(keyA);
  await mintPosition(lp, keyA, Math.floor((start - 30_000) / 60) * 60, Math.floor((start + 30_000) / 60) * 60, eth('2000'), usdc('6000000'));
  const startB = await tick(keyB);
  const [b0, b1] = usdcIs0InB ? [usdc('2000000'), eth('1000000')] : [eth('1000000'), usdc('2000000')];
  await mintPosition(lp, keyB, Math.floor((startB - 20_000) / 10) * 10, Math.floor((startB + 20_000) / 10) * 10, b0, b1);
}

// ================================================================== V1: native ETH pool, real start command
console.log('\n=== V1: Uniswap-V4-Position ETH/USDC (natives ETH), Preis steigt über den Bereich (echtes Startkommando) ===');
const stateFile = join(WORK, 'v4.json');
let foreignA: [bigint, bigint];
let current: bigint;
{
  const base = Math.floor((await tick(keyA)) / 60) * 60;
  const id = await mintPosition(botA, keyA, base - 600, base + 600, eth('1'), usdc('3000'));
  await revokeTestAllowances(botA, [usdcAddress]);
  foreignA = [await balanceOf(wethAddress, botA.address), await balanceOf(usdcAddress, botA.address)];
  for (let i = 0; i < 2; i++) {
    await moveTo(keyA, base + 500);
    await moveTo(keyA, base - 500);
  }
  await moveTo(keyA, base + 600 + 300);
  const ethBefore = await provider.getBalance(botA.address);
  const v1Start = (await provider.getBlockNumber()) + 1;

  const extra = { ZUSTAND_DATEI: stateFile, POSITION_ID: id.toString() };
  const run = await runCli('V1-start', [], { ...extra, PRIVATE_KEY: KEYS[2]! }, () => {
    const state = existsSync(stateFile) ? readState(stateFile) : undefined;
    return state?.history.length === 1 && !state.rebalance;
  });
  assert.equal(run.code, 0, 'Bot muss nach Strg+C sauber beenden');
  assert.ok(!run.output.includes('Quoter nicht verfügbar'), 'V4Quoter muss antworten');

  const state = readState(stateFile);
  current = BigInt(state.tokenId!);
  assert.notEqual(current, id);
  assert.equal((await positionOf(id)).liquidity, 0n, 'alte Position muss leer sein');
  assert.equal(getAddress(await posm.ownerOf(current)), botA.address, 'neue Position liegt im Wallet');
  const p = await positionOf(current);
  const now = await tick(keyA);
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich muss den Preis enthalten');
  assert.equal(p.tickUpper - p.tickLower, 1200, 'Breite bleibt gleich');
  assert.equal(Math.abs(p.tickLower % 60), 0, 'Ticks auf dem Raster des Pools');
  const info = await posm.getPoolAndPositionInfo(current);
  assert.equal(info.poolKey.currency0, ZeroAddress, 'gleicher Pool (natives ETH)');
  assert.equal(Number(info.poolKey.fee), 3000);
  const after = [await balanceOf(wethAddress, botA.address), await balanceOf(usdcAddress, botA.address)];
  assert.equal(after[0]! - foreignA[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (WETH für natives ETH)');
  assert.equal(after[1]! - foreignA[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (USDC)');
  const gasSpent = ethBefore - (await provider.getBalance(botA.address));
  assert.ok(gasSpent >= 0n && gasSpent < eth('0.01'), `Gas-ETH nur für Gas genutzt (${gasSpent})`);
  const rest = await value(keyA, undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(keyA, current, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  Rest im Wallet: ${((rest / total) * 100).toFixed(3)} % des Werts`);
  assert.ok(rest / total < 0.01, 'Rest unter 1 %');
  assert.ok(run.output.includes('Uniswap V4'), 'Meldungen nennen Uniswap V4');
  await assertNoStandingAllowances(botA.address, [wethAddress, usdcAddress]);
  const v1Permits = await assertSignedPermits(botA.address, v1Start);
  ok(`V1: abziehen (ETH als WETH), über den UniversalRouter tauschen, neu anlegen: #${id} -> #${current}, Rest unter 1 %`);
  ok(`V1: Permit2-Freigaben als Signatur in der Transaktion (${v1Permits} Permits, keine Permit2.approve-Transaktion)`);
  ok('V1: Startkommando mit DEX=uniswap-v4, Gas-ETH und fremdes Guthaben unangetastet, Freigaben begrenzt, sauberes Beenden');
}

// ================================================================== V2: compound
console.log('\n=== V2: Compound der Uniswap-V4-Position (Gebühren in ETH und USDC wieder einzahlen) ===');
{
  const before = await positionOf(current);
  const mid = Math.round((before.tickLower + before.tickUpper) / 2);
  for (let i = 0; i < 3; i++) {
    await moveTo(keyA, mid + 400);
    await moveTo(keyA, mid - 400);
  }
  await moveTo(keyA, mid);
  const lines: string[] = [];
  const bot = await inProcessBot('V2', KEYS[2]!, { ZUSTAND_DATEI: stateFile }, lines);
  const view0 = bot.status().position!;
  assert.ok(view0.fees0 > 0 && view0.fees1 > 0, 'Ansicht zeigt offene Gebühren (StateView)');
  bot.requestCompound();
  await bot.tick();
  const state = readState(stateFile);
  assert.equal(state.rebalance, undefined, 'Compound muss in einem Durchlauf fertig sein');
  assert.equal(state.tokenId, current.toString(), 'Compound behält die Position');
  assert.equal(state.history.at(-1)?.kind, 'compound');
  const after = await positionOf(current);
  assert.ok(after.liquidity > before.liquidity, 'Liquidität muss gestiegen sein');
  assert.equal(after.tickLower, before.tickLower);
  assert.equal(after.tickUpper, before.tickUpper);
  const wallet = [await balanceOf(wethAddress, botA.address), await balanceOf(usdcAddress, botA.address)];
  assert.equal(wallet[0]! - foreignA[0], BigInt(state.leftover0), 'Reste stimmen (WETH)');
  assert.equal(wallet[1]! - foreignA[1], BigInt(state.leftover1), 'Reste stimmen (USDC)');
  const view = bot.status().position!;
  assert.equal(view.feeTier, 3000, 'Ansicht zeigt die Gebührenstufe');
  assert.equal(view.hasGauge, false);
  assert.equal(view.apr?.feesOnly, true, 'APR nur aus Gebühren');
  await assertNoStandingAllowances(botA.address, [wethAddress, usdcAddress]);
  ok(`V2: Gebühren eingesammelt, getauscht und in #${current} eingezahlt (Liquidität +${((Number(after.liquidity) / Number(before.liquidity) - 1) * 100).toFixed(3)} %)`);
}

// ================================================================== V3: ERC-20 pool, price falls below the range
console.log('\n=== V3: Uniswap-V4-Position USDC/TKN (0,05 %), Preis fällt unter den Bereich ===');
{
  const base = Math.floor((await tick(keyB)) / 10) * 10;
  const [a0, a1] = usdcIs0InB ? [usdc('2000'), eth('1000')] : [eth('1000'), usdc('2000')];
  const id = await mintPosition(botB, keyB, base - 200, base + 200, a0, a1);
  await revokeTestAllowances(botB, [usdcAddress, otherAddress]);
  const token0 = getAddress(keyB.currency0);
  const token1 = getAddress(keyB.currency1);
  const foreign = [await balanceOf(token0, botB.address), await balanceOf(token1, botB.address)];
  await moveTo(keyB, base + 150);
  await moveTo(keyB, base - 200 - 100);
  const file = join(WORK, 'v4b.json');
  const lines: string[] = [];
  const bot = await inProcessBot('V3', KEYS[4]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString() }, lines);
  for (let i = 0; i < 6; i++) {
    await bot.tick();
    const state = readState(file);
    if (state.history.length === 1 && !state.rebalance) break;
  }
  const state = readState(file);
  assert.equal(state.history.length, 1, 'ein Rebalance');
  const next = BigInt(state.tokenId!);
  assert.notEqual(next, id);
  assert.equal((await positionOf(id)).liquidity, 0n);
  const p = await positionOf(next);
  const now = await tick(keyB);
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich enthält den Preis');
  assert.equal(p.tickUpper - p.tickLower, 400);
  const wallet = [await balanceOf(token0, botB.address), await balanceOf(token1, botB.address)];
  assert.equal(wallet[0]! - foreign[0]!, BigInt(state.leftover0), 'Reste stimmen (token0)');
  assert.equal(wallet[1]! - foreign[1]!, BigInt(state.leftover1), 'Reste stimmen (token1)');
  const rest = await value(keyB, undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(keyB, next, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  Rest im Wallet: ${((rest / total) * 100).toFixed(3)} % des Werts`);
  assert.ok(rest / total < 0.01, 'Rest unter 1 %');
  await assertNoStandingAllowances(botB.address, [token0, token1]);
  ok(`V3: Token-Pool ohne natives ETH: #${id} -> #${next}, Rest unter 1 %`);
}

// ================================================================== V4: status
console.log('\n=== V4: Statusabfrage mit POSITION_ID; POOL_ADRESSE allein wird abgelehnt ===');
{
  await moveTo(keyA, (await positionOf(current)).tickLower - 200);
  const other = join(WORK, 'v4-status.json');
  const run = await runCli('V4-status', ['--einmal'], { ZUSTAND_DATEI: other, POSITION_ID: current.toString(), PRIVATE_KEY: KEYS[2]! });
  assert.equal(run.code, 0);
  assert.ok(run.output.includes(`#${current}`), 'zeigt die Position');
  assert.ok(run.output.includes('TESTMODUS') && run.output.includes('Liquidität abziehen'), 'zeigt den Plan');
  const byPool = await runCli('V4-pool', ['--einmal'], { ZUSTAND_DATEI: join(WORK, 'v4-pool.json'), POOL_ADRESSE: posmAddress, PRIVATE_KEY: KEYS[2]! });
  assert.notEqual(byPool.code, 0, 'ohne POSITION_ID kein Start');
  assert.ok(byPool.output.includes('POSITION_ID'), 'Hinweis auf POSITION_ID');
  ok('V4: Statusabfrage zeigt Position und Plan, sendet nichts; ohne POSITION_ID ein klarer Hinweis');
}

// ================================================================== V5: the app's trades in V4 pools
console.log('\n=== V5: App: Tauschen und „Im Bot anlegen“ in Uniswap-V4-Pools (Trader, Permit2, natives ETH) ===');
{
  const user = new Wallet(KEYS[6]!, provider);
  await (await usdcToken.mint(user.address, usdc('10000'))).wait();
  const v5Start = (await provider.getBlockNumber()) + 1;
  // (the trial of a swap reads the gas coin of the wallet through it)
  await provider.send('anvil_setCode', [MULTICALL3, MULTICALL3_CODE]);
  const trader = appTrader(user);
  const progress = (text: string) => console.log(`  [V5] ${text}`);
  const ethOf = () => provider.getBalance(user.address);

  // ETH -> USDC: the direct V4 pool (native coin), wrapped first, the router unwraps it
  const plan = await trader.prepareSwap({ chainId: '8453', amount: '0,2', tokenOut: usdcAddress });
  assert.equal(plan.via, 'pool');
  assert.equal(plan.dex, 'uniswap-v4');
  assert.equal(plan.v4Key?.currency0, ZeroAddress, 'der ETH-Pool');
  assert.equal(plan.tried, 'goes', 'an der Chain geprobt');
  const usdcBefore = await balanceOf(usdcAddress, user.address);
  const swapped = await trader.swap(plan, progress);
  assert.equal((await balanceOf(usdcAddress, user.address)) - usdcBefore, swapped.received);
  assert.equal(swapped.received, plan.quoteOut, 'genau, was die Probe sagte');
  assert.equal(await balanceOf(wethAddress, user.address), 0n, 'kein WETH bleibt liegen');

  // USDC -> ETH: the router wraps what the pool pays, the app unwraps it
  const back = await trader.prepareSwap({ chainId: '8453', amount: '100', tokenIn: usdcAddress });
  assert.equal(back.dex, 'uniswap-v4');
  assert.ok(back.unwrapOut);
  const ethBefore = await ethOf();
  const returned = await trader.swap(back, progress);
  assert.ok(returned.received >= back.minOut);
  assert.ok((await ethOf()) > ethBefore, 'ETH angekommen');
  assert.equal(await balanceOf(wethAddress, user.address), 0n);

  // new position from the pool finder: ETH/USDC 0.3 % as DefiLlama lists it (native coin = address 0)
  const info = await trader.poolInfo({ chainId: '8453', dex: 'uniswap-v4', tokens: [ZeroAddress, usdcAddress], fee: 3000 });
  assert.equal(info.pool, poolIdOf(keyA));
  assert.equal(info.token0.address, wethAddress, 'natives ETH als WETH');
  assert.equal(info.ethFor, 0, 'ETH der Wallet zählt mit');
  const create = await trader.planCreate({ info, amount0: '0,5', amount1: '', rangePercent: 5, stake: false });
  assert.ok(create.wrap > 0n && create.swap?.zeroForOne === true, 'ETH umwandeln, halb in USDC tauschen');
  const created = await trader.create(create, progress);
  const position = await positionOf(BigInt(created.tokenId));
  assert.equal(getAddress(await posm.ownerOf(BigInt(created.tokenId))), user.address);
  const now = await tick(keyA);
  assert.ok(position.tickLower < now && now < position.tickUpper && position.liquidity > 0n, 'Position um den Preis');
  const restValue = await value(keyA, undefined, created.rest0, created.rest1);
  const posValue = await value(keyA, BigInt(created.tokenId), 0n, 0n);
  assert.ok(restValue / (restValue + posValue) < 0.02, `Rest klein (${((restValue / (restValue + posValue)) * 100).toFixed(2)} %)`);
  await assertNoStandingAllowances(user.address, [wethAddress, usdcAddress]);
  await assertSignedPermits(user.address, v5Start);

  // ERC-20 pool by the finder's fee tier
  const infoB = await trader.poolInfo({ chainId: '8453', dex: 'uniswap-v4', tokens: [usdcAddress, otherAddress], fee: 500 });
  assert.equal(infoB.pool, poolIdOf(keyB));
  const createB = await trader.planCreate({
    info: infoB,
    amount0: usdcIs0InB ? '1000' : '',
    amount1: usdcIs0InB ? '' : '1000',
    rangePercent: 3,
    stake: false,
  });
  const createdB = await trader.create(createB, progress);
  assert.ok((await positionOf(BigInt(createdB.tokenId))).liquidity > 0n);
  ok(`V5: App tauscht ETH ↔ USDC direkt im V4-Pool und legt Positionen an (#${created.tokenId} ETH/USDC, #${createdB.tokenId} USDC/TKN)`);

  // ETH -> TKN: no pool of the pair, so in two steps through USDC (pool A, then pool B), the minimum checked again
  // before the second step (the chain without an aggregator, like Robinhood Chain)
  const twoStep = await trader.prepareSwap({ chainId: '8453', amount: '0,05', tokenOut: otherAddress });
  assert.equal(twoStep.via, 'pool');
  assert.equal(twoStep.next?.mid.address, usdcAddress, 'über USDC');
  assert.equal(twoStep.pool, poolIdOf(keyA));
  assert.equal(twoStep.next?.pool, poolIdOf(keyB));
  assert.ok(twoStep.lines.some((line) => line.includes('in zwei Schritten über USDC')), twoStep.lines.join('\n'));
  const tknBefore = await balanceOf(otherAddress, user.address);
  const usdcMid = await balanceOf(usdcAddress, user.address);
  // (the position above left its rest as WETH: only what the swap adds counts)
  const wethMid = await balanceOf(wethAddress, user.address);
  const viaUsdc = await trader.swap(twoStep, progress);
  assert.equal((await balanceOf(otherAddress, user.address)) - tknBefore, viaUsdc.received);
  assert.equal(viaUsdc.received, twoStep.quoteOut, 'auch über zwei Pools genau, was die Probe sagte');
  assert.equal(await balanceOf(usdcAddress, user.address), usdcMid, 'kein USDC bleibt liegen');
  assert.equal(await balanceOf(wethAddress, user.address), wethMid, 'kein WETH bleibt liegen');
  ok(`V5: ETH → USDC → TKN in zwei Schritten (${(Number(viaUsdc.received) / 1e18).toFixed(4)} TKN für 0,05 ETH)`);

  // a position the app could take over: the bot reads it like any other
  const lines: string[] = [];
  const bot = await inProcessBot('V5', KEYS[6]!, { ZUSTAND_DATEI: join(WORK, 'v5.json'), POSITION_ID: created.tokenId }, lines);
  assert.equal(bot.status().position?.feeTier, 3000);
}

// ================================================================== V6: pools with a hook
console.log('\n=== V6: Pools mit Hook: ohne Rechte an den Beträgen verwaltet, mit Delta-Rechten abgelehnt ===');
{
  // A hook answers every call with its selector and zeros (96 bytes: enough for beforeSwap, which wants exactly
  // that). Its permissions are the lowest 14 bits of its address: 0x0AC0 = before add and remove liquidity, before
  // and after swap, no "returns delta" rights; 0x0AC4 adds the right to change the amounts of a swap.
  const hookCode = '0x60003560e01c60e01b60005260606000f3';
  const hookOk = getAddress('0x1000000000000000000000000000000000000ac0');
  const hookDelta = getAddress('0x1000000000000000000000000000000000000ac4');
  for (const hook of [hookOk, hookDelta]) await provider.send('anvil_setCode', [hook, hookCode]);
  const keyH = pairKey(usdcAddress, otherAddress, 3000, 60, hookOk);
  const keyD = pairKey(usdcAddress, otherAddress, 3000, 60, hookDelta);
  const usdcIs0 = getAddress(keyH.currency0) === usdcAddress;
  for (const key of [keyH, keyD]) {
    await (
      await poolManager.connect(deployer).getFunction('initialize')(keyTuple(key), sqrtPriceFor(usdcIs0 ? 0.5 * 10 ** (18 - 6) : 2 * 10 ** (6 - 18)))
    ).wait();
  }
  const start = await tick(keyH);
  const [w0, w1] = usdcIs0 ? [usdc('2000000'), eth('1000000')] : [eth('1000000'), usdc('2000000')];
  await mintPosition(lp, keyH, Math.floor((start - 20_000) / 60) * 60, Math.floor((start + 20_000) / 60) * 60, w0, w1);
  const botH = new TestWallet(KEYS[5]!, provider);
  await (await usdcToken.mint(botH.address, usdc('50000'))).wait();
  await (await otherToken.mint(botH.address, eth('10000'))).wait();
  const base = Math.floor(start / 60) * 60;
  const [a0, a1] = usdcIs0 ? [usdc('2000'), eth('1000')] : [eth('1000'), usdc('2000')];
  const id = await mintPosition(botH, keyH, base - 300, base + 300, a0, a1);
  const refused = await mintPosition(botH, keyD, base - 300, base + 300, a0 / 10n, a1 / 10n);
  await revokeTestAllowances(botH, [usdcAddress, otherAddress]);
  const foreign = [await balanceOf(keyH.currency0, botH.address), await balanceOf(keyH.currency1, botH.address)];
  await moveTo(keyH, base + 300 + 120);
  // (as arbitrage would: the pair's pool without a hook goes there too, else the bot waits for the two to agree)
  await moveTo(keyB, base + 300 + 120);

  const file = join(WORK, 'v6.json');
  const lines: string[] = [];
  const bot = await inProcessBot('V6', KEYS[5]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString() }, lines);
  for (let i = 0; i < 6; i++) {
    await bot.tick();
    const state = readState(file);
    if (state.history.length === 1 && !state.rebalance) break;
  }
  const state = readState(file);
  assert.equal(state.history.length, 1, 'ein Rebalance im Pool mit Hook');
  const next = BigInt(state.tokenId!);
  assert.notEqual(next, id);
  const { poolKey } = await posm.getPoolAndPositionInfo(next);
  assert.equal(getAddress(poolKey.hooks), hookOk, 'neue Position im selben Pool mit Hook');
  const p = await positionOf(next);
  const now = await tick(keyH);
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich enthält den Preis');
  const wallet = [await balanceOf(keyH.currency0, botH.address), await balanceOf(keyH.currency1, botH.address)];
  assert.equal(wallet[0]! - foreign[0]!, BigInt(state.leftover0), 'Reste stimmen (token0)');
  assert.equal(wallet[1]! - foreign[1]!, BigInt(state.leftover1), 'Reste stimmen (token1)');
  assert.ok(lines.some((line) => line.includes('Hook') && line.includes('ohne Rechte')), 'Hinweis auf den Hook im Protokoll');
  await assertNoStandingAllowances(botH.address, [usdcAddress, otherAddress]);

  // a hook that may change amounts: refused with a clear text, nothing sent
  const nonce = await provider.getTransactionCount(botH.address);
  await assert.rejects(
    inProcessBot('V6', KEYS[5]!, { ZUSTAND_DATEI: join(WORK, 'v6-delta.json'), POSITION_ID: refused.toString() }, []),
    (error: Error) => /Hook/.test(error.message) && /Beträge/.test(error.message),
  );
  assert.equal(await provider.getTransactionCount(botH.address), nonce, 'nichts gesendet');
  ok(`V6: Pool mit Hook ohne Rechte an den Beträgen rebalanced (#${id} -> #${next}), Hook mit Delta-Rechten abgelehnt (#${refused})`);
}

// ================================================================== V7: claim, decrease, increase (native ETH pool)
console.log('\n=== V7: Uniswap V4 ETH/USDC: Gebühren abholen, halbieren (beide Token), mit nur USDC erhöhen ===');
{
  const owner = new TestWallet(KEYS[6]!, provider);
  await (await usdcToken.mint(owner.address, usdc('20000'))).wait();
  const base = Math.floor((await tick(keyA)) / 60) * 60;
  const id = await mintPosition(owner, keyA, base - 1200, base + 1200, eth('1'), usdc('3000'));
  await revokeTestAllowances(owner, [usdcAddress]);
  for (let i = 0; i < 2; i++) {
    await moveTo(keyA, base + 300);
    await moveTo(keyA, base - 300);
  }
  await moveTo(keyA, base);
  const file = join(WORK, 'v7.json');
  const lines: string[] = [];
  // the observe mode: what the user asks for in the app runs all the same
  const bot = await inProcessBot('V7', KEYS[6]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString(), TESTMODUS: 'ja' }, lines);
  await bot.tick();
  const view = bot.status().position!;
  assert.ok(view.fees0 > 0 && view.fees1 > 0, 'Gebühren offen (StateView)');
  const start = await positionOf(id);
  const wallet = async () => [await balanceOf(wethAddress, owner.address), await balanceOf(usdcAddress, owner.address)] as const;
  const before = await wallet();
  bot.requestClaim();
  await bot.tick();
  let state = readState(file);
  assert.equal(state.rebalance, undefined, 'Abholen in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'claim');
  const claimed = await wallet();
  assert.ok(claimed[0] > before[0] && claimed[1] > before[1], 'Gebühren als WETH und USDC im Wallet');
  assert.equal((await positionOf(id)).liquidity, start.liquidity, 'Liquidität unverändert');
  ok(`V7: Gebühren der V4-Position #${id} abgeholt (ETH als WETH), Position unverändert`);

  bot.requestDecrease(50);
  await bot.tick();
  state = readState(file);
  assert.equal(state.rebalance, undefined, 'Verringern in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'decrease');
  const half = await positionOf(id);
  assert.ok(Math.abs(Number(half.liquidity) / Number(start.liquidity) - 0.5) < 0.001, 'die Hälfte bleibt');
  const decreased = await wallet();
  assert.ok(decreased[0] > claimed[0] && decreased[1] > claimed[1], 'beide Token ins Wallet');
  ok(`V7: V4-Position #${id} halbiert, WETH und USDC im Wallet`);

  const add = usdc('1500');
  bot.requestIncrease(0n, add);
  await bot.tick();
  state = readState(file);
  assert.equal(state.rebalance, undefined, 'Erhöhen in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'increase');
  const increased = await positionOf(id);
  assert.ok(increased.liquidity > half.liquidity, 'mehr Liquidität');
  const after = await wallet();
  const spent = decreased[1] - after[1];
  assert.ok(spent >= (add * 99n) / 100n, `die USDC sind eingezahlt (${spent})`);
  const rest = await value(keyA, undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const paid = await value(keyA, undefined, 0n, add);
  assert.ok(rest / paid < 0.02, `Rest unter 2 % (${((rest / paid) * 100).toFixed(2)} %)`);
  await assertNoStandingAllowances(owner.address, [wethAddress, usdcAddress]);
  ok(`V7: V4-Position #${id} mit 1.500 USDC erhöht (Tausch über den UniversalRouter, Rest ${((rest / paid) * 100).toFixed(2)} %)`);
}

// ================================================================== V8: dollars where only the position's own pool has a price
console.log('\n=== V8: Token, den nur der eigene Pool mit einer ungewöhnlichen Gebühr (0,25 %, Tick-Abstand 25) bepreist: Wert in Dollar ===');
{
  const rareToken = await deploy(deployer, 'Mocks', ['Rare Token', 'RARE', 18], {}, 'TestToken');
  const rare = getAddress(await rareToken.getAddress());
  const key = pairKey(usdcAddress, rare, 2500, 25);
  const usdcIs0 = getAddress(key.currency0) === usdcAddress;
  // 80 USDC per RARE
  await (await poolManager.connect(deployer).getFunction('initialize')(keyTuple(key), sqrtPriceFor(usdcIs0 ? 10 ** (18 - 6) / 80 : 80 * 10 ** (6 - 18)))).wait();
  const owner = new TestWallet(KEYS[5]!, provider);
  for (const wallet of [lp, owner]) await (await rareToken.mint(wallet.address, eth('100000'))).wait();
  const start = Math.floor((await tick(key)) / 25) * 25;
  const amounts = (dollars: number): [bigint, bigint] => {
    const both = [usdc(String(dollars)), eth(String(dollars / 80))] as const;
    return usdcIs0 ? [both[0], both[1]] : [both[1], both[0]];
  };
  await mintPosition(lp, key, start - 20_000, start + 20_000, ...amounts(400_000));
  const id = await mintPosition(owner, key, start - 500, start + 500, ...amounts(1_000));
  await revokeTestAllowances(owner, [usdcAddress, rare]);
  const file = join(WORK, 'v8.json');
  const bot = await inProcessBot('V8', KEYS[5]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString(), TESTMODUS: 'ja' }, []);
  await bot.tick();
  const view = bot.status().position!;
  assert.equal(view.unit, 'USD');
  assert.ok(Math.abs((usdcIs0 ? view.usd1! : view.usd0!) / 80 - 1) < 0.01, `RARE zu ${usdcIs0 ? view.usd1 : view.usd0} $`);
  assert.ok(view.totalValue! > 1_500 && view.totalValue! < 2_010, `Wert ${view.totalValue} $`);
  assert.equal(view.apr?.noPrice, undefined);
  ok(`V8: Position #${id} in Dollar bewertet (${view.totalValue!.toFixed(2)} $), obwohl den Token kein anderer Pool bepreist`);

  // the prices cannot be read for a moment: the last ones stay on the card, the course of the value records nothing
  const silent = (each: Rebalancer) => {
    (each as unknown as { oracle: { usd: () => Promise<undefined> } }).oracle.usd = async () => undefined;
  };
  const course = JSON.stringify(readState(file).stats?.earn);
  silent(bot);
  await bot.tick();
  const kept = bot.status().position!;
  assert.equal(kept.unit, 'USD');
  assert.ok(Math.abs(kept.totalValue! / view.totalValue! - 1) < 0.001, `Wert bleibt (${kept.totalValue} $)`);
  assert.equal(kept.apr?.noPrice, undefined, 'auch die APR rechnet mit den letzten Preisen');
  assert.equal(JSON.stringify(readState(file).stats?.earn), course, 'mit alten Preisen nichts aufgezeichnet');
  // no price for longer than an hour: no value and no APR rather than 0 or another unit
  (bot as unknown as { lastPrices: Map<string, unknown> }).lastPrices.clear();
  await bot.tick();
  const without = bot.status().position!;
  assert.deepEqual([without.unit, without.totalValue, without.apr?.noPrice], ['USD', undefined, true]);
  ok('V8: ohne Preis bleibt der letzte Wert eine Stunde stehen, danach steht kein Wert statt eines falschen');
}

// ================================================================== V9: the pool's books of the last day (finder, "APR je Range")
console.log('\n=== V9: was der Pool über den letzten Tag weiß, gegen den Verdienst einer echten Position ===');
{
  const wildToken = await deploy(deployer, 'Mocks', ['Wild Token', 'WILD', 18], {}, 'TestToken');
  const wild = getAddress(await wildToken.getAddress());
  const key = pairKey(usdcAddress, wild, 3000, 60);
  const usdcIs0 = getAddress(key.currency0) === usdcAddress;
  // 80 USDC per WILD
  await (await poolManager.connect(deployer).getFunction('initialize')(keyTuple(key), sqrtPriceFor(usdcIs0 ? 10 ** (18 - 6) / 80 : 80 * 10 ** (6 - 18)))).wait();
  for (const wallet of [lp, trader]) await (await wildToken.mint(wallet.address, eth('100000000'))).wait();
  const centre = Math.round((await tick(key)) / 60) * 60;
  const both = [usdc('10000'), eth('125')] as const;
  const shares: [bigint, bigint] = usdcIs0 ? [both[0], both[1]] : [both[1], both[0]];
  for (const ticks of [30_000, 1_800, 1_500, 1_200]) await mintPosition(lp, key, centre - ticks, centre + ticks, ...shares);
  // up to the nearest tick above; below, where ticks this young may have started anew, up to the last one asked
  const [tickLower, tickUpper, liquidity] = [centre - 1_800, centre + 1_200, 10n ** 18n];
  const inside = new Contract(await stateView.getAddress(), ['function getFeeGrowthInside(bytes32,int24,int24) view returns (uint256, uint256)'], provider);
  const report = await checkPoolBooks({
    provider,
    pool: { address: poolIdOf(key), style: 'v4', stateView: await stateView.getAddress(), tickSpacing: 60 },
    centre,
    move: (target) => moveTo(key, target),
    earned: async (block) => {
      const grown = (await inside.getFunction('getFeeGrowthInside')(poolIdOf(key), tickLower, tickUpper, { blockTag: block })) as [bigint, bigint];
      return grown.map((value) => (BigInt.asIntN(256, value) * liquidity) >> 128n) as [bigint, bigint];
    },
    liquidity,
  });
  ok(`V9: ${report}`);
}

// ================================================================== V10: hooks and tokens that behave differently
console.log('\n=== V10: Wege zum Auswählen: Hooks, die nehmen, schweigen oder ablehnen, Token mit Steuer und ohne Verkauf ===');
{
  const user = new TestWallet(KEYS[7]!, provider);
  await (await usdcToken.mint(user.address, usdc('10000'))).wait();
  const v10Start = (await provider.getBlockNumber()) + 1;
  const pools: { address: string; tokens: [string, string]; liquidityUsd: number }[] = [];
  const trader = appTrader(user, { marketPools: async (_chain, token) => pools.filter(({ tokens }) => tokens.includes(token.toLowerCase())) });
  const progress = (text: string) => console.log(`  [V10] ${text}`);
  const idOf = (key: PoolKey) => `pool:uniswap-v4:${poolIdOf(key).toLowerCase()}`;
  /** A pool of a token against USDC at a price in dollars, as deep as 400,000 $, known to the market. */
  const open = async (token: Contract, price: number, fee: number, tickSpacing: number, hook = ZeroAddress): Promise<PoolKey> => {
    const address = getAddress(await token.getAddress());
    const key = pairKey(usdcAddress, address, fee, tickSpacing, hook);
    const usdcIs0 = getAddress(key.currency0) === usdcAddress;
    await (await poolManager.connect(deployer).getFunction('initialize')(keyTuple(key), sqrtPriceFor(usdcIs0 ? 10 ** (18 - 6) / price : price * 10 ** (6 - 18)))).wait();
    const centre = Math.floor((await tick(key)) / tickSpacing) * tickSpacing;
    const [dollars, tokens] = [usdc('200000'), parseUnits((200_000 / price).toFixed(6), 18)];
    await mintPosition(lp, key, centre - 200 * tickSpacing, centre + 200 * tickSpacing, ...((usdcIs0 ? [dollars, tokens] : [tokens, dollars]) as [bigint, bigint]));
    pools.push({ address: poolIdOf(key).toLowerCase(), tokens: [key.currency0.toLowerCase(), key.currency1.toLowerCase()], liquidityUsd: 400_000 });
    return key;
  };
  /** The hook at an address whose last bits allow it to act before and after a swap and to take a share. */
  const model = await deploy(deployer, 'MockV4', [], {}, 'MockHook');
  const hookAt = async (address: string): Promise<Contract> => {
    await provider.send('anvil_setCode', [address, await provider.getCode(await model.getAddress())]);
    return model.attach(address) as Contract;
  };
  /** Swaps as planned: what arrives is what the trial said, to the last digit. */
  const swapped = async (plan: SwapPlan): Promise<bigint> => {
    const token = plan.tokenOut.address;
    const before = await balanceOf(token, user.address);
    const { received } = await trader.swap(plan, progress);
    assert.equal((await balanceOf(token, user.address)) - before, received);
    assert.equal(received, plan.quoteOut, `${plan.wayLabel}: genau, was die Probe sagte`);
    return received;
  };

  // one token, four pools: the cheapest lets nobody swap, the next refuses the quoter only, the third takes 1 %
  const hooked = await deploy(deployer, 'Mocks', ['Hooked', 'HOOK', 18], {}, 'TestToken');
  const hookedAddress = getAddress(await hooked.getAddress());
  await (await hooked.mint(lp.address, eth('100000000'))).wait();
  const [shut, quiet, takes] = await Promise.all(['1', '2', '3'].map((digit) => hookAt(getAddress(`0x${digit}0000000000000000000000000000000000000c4`))));
  await (await shut!.set(0, ZeroAddress, true)).wait();
  await (await quiet!.set(0, quoterAddress, false)).wait();
  await (await takes!.set(100, ZeroAddress, false)).wait();
  const plainKey = await open(hooked, 2, 3000, 60);
  const takesKey = await open(hooked, 1.9, 500, 10, await takes!.getAddress());
  const quietKey = await open(hooked, 1.8, 3000, 60, await quiet!.getAddress());
  const shutKey = await open(hooked, 1.7, 3000, 60, await shut!.getAddress());
  const buy = { chainId: '8453', amount: '100', tokenIn: usdcAddress, tokenOut: hookedAddress, byHand: true };
  const offer = await trader.prepareSwap(buy);
  for (const { label, amountOut, hookPips, error, best } of offer.quotes) progress(`${label}: ${amountOut !== undefined ? (Number(amountOut) / 1e18).toFixed(4) : error}${hookPips !== undefined ? `, ${hookPips / 10_000} %` : ''}${best ? ' (bester)' : ''}`);
  assert.deepEqual(offer.quotes.map((quote) => quote.id), [quietKey, takesKey, plainKey, shutKey].map(idOf), 'nach dem, was ankommt');
  const quoteOf = (key: PoolKey) => offer.quotes.find((quote) => quote.id === idOf(key))!;
  assert.ok(quoteOf(quietKey).best && quoteOf(quietKey).chosen && offer.quotes.slice(0, 3).every((quote) => quote.tried), 'geprobt, der beste vorgewählt');
  assert.match(quoteOf(shutKey).error!, /^würde scheitern: .*Trading not open/);
  assert.ok(Math.abs(quoteOf(takesKey).hookPips! - 10_500) < 100, `0,05 % Pool und 1 % Hook: ${quoteOf(takesKey).hookPips}`);
  // (told by the pool's price, so with what the amount itself moves it)
  assert.ok(quoteOf(quietKey).hookPips! >= 3_000 && quoteOf(quietKey).hookPips! < 3_400, `am Kurs des Pools gemessen: ${quoteOf(quietKey).hookPips}`);
  for (const key of [quietKey, takesKey, plainKey]) {
    const plan = await trader.prepareSwap({ ...buy, way: idOf(key) });
    assert.equal(plan.quotes.find((quote) => quote.chosen)?.id, idOf(key));
    await swapped(plan);
  }
  assert.ok((await balanceOf(hookedAddress, await takes!.getAddress())) > eth('0.5'), 'der Hook bekam sein Prozent');
  ok('V10: vier Pools eines Tokens: Den, dessen Hook die Preisabfrage ablehnt, findet die Probe als besten; der geschlossene steht mit Grund da; in dreien getauscht, es kam auf die letzte Stelle an, was dastand');

  // the operator of the best pool closes it while the question is open: nothing goes out, the next best takes over
  const late = await trader.prepareSwap(buy);
  assert.equal(late.quotes.find((quote) => quote.chosen)?.id, idOf(quietKey));
  await (await quiet!.set(0, ZeroAddress, true)).wait();
  const nonce = await provider.getTransactionCount(user.address);
  await assert.rejects(trader.swap(late, progress), (error: Error) => error instanceof NotSentError && /Trading not open.*Die App hat nichts gesendet/.test(error.message));
  assert.equal(await provider.getTransactionCount(user.address), nonce, 'nichts gesendet');
  const next = await trader.besides(late, idOf(quietKey));
  assert.equal(next.quotes.find((quote) => quote.chosen)?.id, idOf(takesKey));
  await swapped(next);
  // and one that suddenly wants more than a bot may pay: shown, never taken by itself
  await (await takes!.set(800, ZeroAddress, false)).wait();
  const dear = await trader.prepareSwap(buy);
  assert.equal(dear.quotes.find((quote) => quote.chosen)?.id, idOf(plainKey));
  assert.match(dear.quotes.find((quote) => quote.id === idOf(takesKey))!.caution!, /kostet 8,0?\d*\s%, das bestimmt sein Hook/);
  assert.equal((await trader.prepareSwap({ ...buy, byHand: false })).quotes.find((quote) => quote.chosen)?.id, idOf(plainKey), 'auch nicht für einen Bot');
  await swapped(await trader.chooseWay(dear, idOf(takesKey)));
  ok('V10: Macht ein Hook nach dem Angebot zu, geht nichts hinaus und der nächste Weg übernimmt; nimmt er 8 %, wählt ihn die App nie von selbst, von Hand geht er');

  // a token that keeps 5 % of every transfer: what arrives stands there, and it can be sold again (paid in first)
  const taxed = await deploy(deployer, 'MockV4', ['Taxed', 'TAX', 500], {}, 'TaxToken');
  const taxedAddress = getAddress(await taxed.getAddress());
  await (await taxed.mint(lp.address, eth('100000000'))).wait();
  await (await taxed.spare(lp.address)).wait();
  const taxKey = await open(taxed, 2, 3000, 60);
  const buyTaxed = await trader.prepareSwap({ ...buy, tokenOut: taxedAddress });
  const wanted = (100 / 2) * 0.997 * 0.95;
  assert.ok(Math.abs(Number(buyTaxed.quoteOut) / 1e18 / wanted - 1) < 0.002, `${Number(buyTaxed.quoteOut) / 1e18} statt ${wanted}`);
  const { sale } = buyTaxed.quotes.find((quote) => quote.id === idOf(taxKey))!;
  assert.ok(sale?.kind === 'sells' && Math.abs(sale.back - 0.997 ** 2 * 0.95 ** 2) < 0.005, `Verkauf gleich danach: ${JSON.stringify(sale)}`);
  const gotTaxed = await swapped(buyTaxed);
  const sellTaxed = await trader.prepareSwap({ chainId: '8453', amount: (Number(gotTaxed / 10n ** 12n) / 1e6 - 0.01).toFixed(6), tokenIn: taxedAddress, tokenOut: usdcAddress, byHand: true });
  assert.equal(sellTaxed.settleFirst, true, 'erst einzahlen, dann tauschen');
  await swapped(sellTaxed);
  // and one that lets everybody buy and nobody sell: said before it is bought
  const trap = await deploy(deployer, 'MockV4', ['Trap', 'TRAP', 0], {}, 'TaxToken');
  await (await trap.mint(lp.address, eth('100000000'))).wait();
  await (await trap.spare(lp.address)).wait();
  await (await trap.setNoSaleTo(pmAddress)).wait();
  await open(trap, 2, 3000, 60);
  const buyTrap = await trader.prepareSwap({ ...buy, tokenOut: getAddress(await trap.getAddress()) });
  assert.deepEqual(buyTrap.quotes[0]!.sale, { kind: 'fails', reason: 'der Token lehnt die Überweisung ab', sure: true });
  assert.equal(buyTrap.mustChoose, true, 'von selbst geht die App dort nicht hinein');
  assert.ok(buyTrap.warnings.some((line) => /nicht wieder verkaufen, auch eine Stunde später nicht/.test(line)), buyTrap.warnings.join('\n'));
  // a pool whose hook lets everybody buy and nobody sell: the same trap, as long as it is the only one
  const caught = await deploy(deployer, 'Mocks', ['Caught', 'CATCH', 18], {}, 'TestToken');
  const caughtAddress = getAddress(await caught.getAddress());
  await (await caught.mint(lp.address, eth('100000000'))).wait();
  const oneWay = await hookAt(getAddress('0x40000000000000000000000000000000000000c4'));
  await (await oneWay.setOnlyBuys(caughtAddress)).wait();
  const oneWayKey = await open(caught, 1.9, 3000, 60, await oneWay.getAddress());
  const alone = await trader.prepareSwap({ ...buy, tokenOut: caughtAddress });
  assert.deepEqual([alone.mustChoose, alone.quotes[0]!.sale?.kind], [true, 'fails']);
  // with a second pool that takes the token back it is none
  await open(caught, 2, 3000, 60);
  const free = await trader.prepareSwap({ ...buy, tokenOut: caughtAddress });
  assert.equal(free.quotes.find((quote) => quote.chosen)?.id, idOf(oneWayKey));
  assert.ok(free.quotes.every((quote) => quote.sale?.kind === 'sells') && !free.warnings.some((line) => /verkaufen/.test(line)), free.warnings.join('\n'));
  await assertNoStandingAllowances(user.address, [usdcAddress, hookedAddress, taxedAddress]);
  await assertSignedPermits(user.address, v10Start);
  ok('V10: Token mit 5 % Steuer gekauft und verkauft (erst eingezahlt, dann getauscht), beides mit dem Betrag, der ankam; ein Token, den niemand verkaufen kann, wird vor dem Kauf genannt und nie von selbst genommen, außer ein anderer Pool nimmt ihn zurück');
}

// ================================================================== V11: a pool everybody left
console.log('\n=== V11: was in einem Pool liegt, in dem am Kurs niemand ist ===');
{
  const quietToken = await deploy(deployer, 'Mocks', ['Quiet Token', 'QUIET', 18], {}, 'TestToken');
  const address = getAddress(await quietToken.getAddress());
  const reader = appTrader(new Wallet(KEYS[6]!, provider));
  for (const [fee, spacing] of [[3000, 60], [100, 1]] as const) {
    const key = pairKey(usdcAddress, address, fee, spacing);
    const usdcIs0 = getAddress(key.currency0) === usdcAddress;
    await (await poolManager.connect(deployer).getFunction('initialize')(keyTuple(key), sqrtPriceFor(usdcIs0 ? 10 ** (18 - 6) / 80 : 80 * 10 ** (6 - 18)))).wait();
    await (await quietToken.mint(lp.address, eth('100000000'))).wait();
    const look = () => reader.poolDepth({ chainId: '8453', dex: 'uniswap-v4', tokens: [key.currency0, key.currency1], fee, tickSpacing: spacing, address: poolIdOf(key) } as Parameters<Trader['poolDepth']>[0]);
    const empty = await look();
    assert.deepEqual([empty.liquidity, empty.held0, empty.held1], [0n, 0n, 0n], 'niemand darin');
    // money above and below the price, none at it: one token in each
    const centre = Math.round((await tick(key)) / spacing) * spacing;
    const lies = async () => [await balanceOf(key.currency0, pmAddress), await balanceOf(key.currency1, pmAddress)] as const;
    const before = await lies();
    const [dollars, tokens] = [usdc('5000'), eth('70')];
    const [above, below] = usdcIs0 ? [dollars, tokens] : [tokens, dollars];
    await mintPosition(lp, key, centre + 100 * spacing, centre + 900 * spacing, above, 0n);
    await mintPosition(lp, key, centre - 700 * spacing, centre - 50 * spacing, 0n, below);
    const [paid0, paid1] = (await lies()).map((now, at) => now - before[at]!) as [bigint, bigint];
    const beside = await look();
    assert.equal(beside.liquidity, 0n);
    for (const [said, paid] of [[beside.held0, paid0], [beside.held1, paid1]] as const) assert.ok(paid > 0n && Math.abs(Number(said) / Number(paid) - 1) < 1e-6, `${said} statt ${paid}`);
    // with somebody at the price DexScreener tells
    await mintPosition(lp, key, centre - 10 * spacing, centre + 10 * spacing, above, below);
    const lively = await look();
    assert.deepEqual([lively.liquidity > 0n, lively.held0, lively.held1], [true, undefined, undefined]);
  }
  ok('V11: Ein Pool ohne eine Position gilt als leer, einer mit Geld nur neben dem Kurs hat genau das darin, was eingezahlt wurde (Tick-Abstand 60 und 1)');
}

console.log(`\nAlle Uniswap-V4-Szenarien bestanden:\n${results.join('\n')}`);
process.exit(0);

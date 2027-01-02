// End-to-end test of the bot with Uniswap V3 positions on a local anvil chain (no real money). The contracts are
// the published, compiled Uniswap V3 artifacts (npm packages @uniswap/v3-core, v3-periphery, swap-router-contracts),
// the same bytecode as on the real chains. With E2E_DEX=pancake-v3 the same scenarios run against PancakeSwap V3,
// compiled from its sources by vorbereiten.sh (the pool byte for byte as deployed, its V3 SwapRouter and QuoterV2).
// With E2E_DEX=sushi-v3 against SushiSwap V3: a copy of Uniswap V3 (same factory, pool and position manager), but
// with the first V3 SwapRouter (deadline in the parameters) instead of SwapRouter02.
// Preparation: e2e/vorbereiten.sh, then: npm run e2e:uniswap, npm run e2e:pancake and npm run e2e:sushi
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, ContractFactory, JsonRpcProvider, MaxUint256, NonceManager, Wallet, getAddress, parseUnits, type Signer } from 'ethers';
import { Chain } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { fileDocument } from '../src/files.ts';
import type { Notifier } from '../src/notify.ts';
import { finalResult } from '../src/pnl.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, StateStore } from '../src/state.ts';
import { quoteWithCode } from '../src/swap-quoter.ts';
import { checkPoolBooks } from './buecher-pruefung.ts';
import { KEYS, TestWallet, deploy } from './deploy.ts';

const BOT = fileURLToPath(new URL('..', import.meta.url));
const UNI = fileURLToPath(new URL('./.soldeps/node_modules/@uniswap', import.meta.url));
const PANCAKE = fileURLToPath(new URL('./pancake-artefakte', import.meta.url));
const DEX = process.env.E2E_DEX === 'pancake-v3' || process.env.E2E_DEX === 'sushi-v3' ? process.env.E2E_DEX : 'uniswap-v3';
const PANCAKE_DEX = DEX === 'pancake-v3';
const SUSHI_DEX = DEX === 'sushi-v3';
/** The first V3 SwapRouter: the deadline is a field of the swap parameters. */
const OLD_ROUTER = PANCAKE_DEX || SUSHI_DEX;
const DEX_NAME = PANCAKE_DEX ? 'PancakeSwap' : SUSHI_DEX ? 'SushiSwap' : 'Uniswap';
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? (PANCAKE_DEX ? 8549 : SUSHI_DEX ? 8550 : 8548));
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'uniswap-e2e-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
// Uniswap: 0.3 %, tick spacing 60; PancakeSwap: 0.25 %, tick spacing 50
const FEE = PANCAKE_DEX ? 2500 : 3000;
const SPACING = PANCAKE_DEX ? 50 : 60;

function uniswapArtifact(path: string): { abi: unknown[]; bytecode: string } {
  const file = `${UNI}/${path}`;
  if (!existsSync(file)) throw new Error(`${file} fehlt. Zuerst e2e/vorbereiten.sh ausführen.`);
  const json = JSON.parse(readFileSync(file, 'utf8'));
  return { abi: json.abi, bytecode: json.bytecode };
}

function pancakeArtifact(name: string): { abi: unknown[]; bytecode: string } {
  const file = `${PANCAKE}/${name}.json`;
  if (!existsSync(file)) throw new Error(`${file} fehlt. Zuerst e2e/vorbereiten.sh ausführen.`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

async function deployUniswap(signer: Signer, path: string, args: unknown[]): Promise<Contract> {
  const art = PANCAKE_DEX && !path.includes('/') ? pancakeArtifact(path) : uniswapArtifact(path);
  const contract = await new ContractFactory(art.abi as never, art.bytecode, signer).deploy(...args);
  await contract.waitForDeployment();
  return contract as unknown as Contract;
}

// ------------------------------------------------------------------ chain with the Uniswap contracts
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
const wethToken = await deploy(deployer, 'Mocks', ['Wrapped Ether', 'WETH', 18], {}, 'TestToken');
const usdcToken = await deploy(deployer, 'Mocks', ['USD Coin', 'USDC', 6], {}, 'TestToken');
const wethAddress = await wethToken.getAddress();
let factory: Contract;
let npm: Contract;
let router: Contract;
let quoter: Contract;
if (PANCAKE_DEX) {
  // PancakeSwap creates pools in a separate deployer; position manager, router and quoter know both
  const poolDeployer = await deployUniswap(deployer, 'PancakeV3PoolDeployer', []);
  const poolDeployerAddress = await poolDeployer.getAddress();
  factory = await deployUniswap(deployer, 'PancakeV3Factory', [poolDeployerAddress]);
  await (await poolDeployer.setFactoryAddress(await factory.getAddress())).wait();
  const core = [poolDeployerAddress, await factory.getAddress(), wethAddress];
  npm = await deployUniswap(deployer, 'NonfungiblePositionManager', [...core, me]);
  router = await deployUniswap(deployer, 'SwapRouter', core);
  quoter = await deployUniswap(deployer, 'QuoterV2', core);
} else {
  factory = await deployUniswap(deployer, 'v3-core/artifacts/contracts/UniswapV3Factory.sol/UniswapV3Factory.json', []);
  const factoryAddress = await factory.getAddress();
  // the token descriptor only renders the NFT picture (tokenURI), which the bot never asks for
  npm = await deployUniswap(
    deployer,
    'v3-periphery/artifacts/contracts/NonfungiblePositionManager.sol/NonfungiblePositionManager.json',
    [factoryAddress, wethAddress, me],
  );
  // SwapRouter02 also routes Uniswap V2; there is no V2 factory here, the bot only uses the V3 part.
  // SushiSwap V3 runs the first SwapRouter of v3-periphery.
  router = SUSHI_DEX
    ? await deployUniswap(deployer, 'v3-periphery/artifacts/contracts/SwapRouter.sol/SwapRouter.json', [factoryAddress, wethAddress])
    : await deployUniswap(
        deployer,
        'swap-router-contracts/artifacts/contracts/SwapRouter02.sol/SwapRouter02.json',
        [me, factoryAddress, await npm.getAddress(), wethAddress],
      );
  quoter = await deployUniswap(deployer, 'v3-periphery/artifacts/contracts/lens/QuoterV2.sol/QuoterV2.json', [factoryAddress, wethAddress]);
}
const npmAddress = await npm.getAddress();
const routerAddress = await router.getAddress();
const quoterAddress = await quoter.getAddress();

// pool WETH/USDC 0.3 % at 3000 USDC per WETH
const isWethToken0 = BigInt(wethAddress) < BigInt(await usdcToken.getAddress());
const [token0, token1] = isWethToken0 ? [wethToken, usdcToken] : [usdcToken, wethToken];
{
  const human1per0 = isWethToken0 ? 3000 : 1 / 3000;
  const raw = human1per0 * 10 ** (isWethToken0 ? 6 - 18 : 18 - 6);
  const sqrtPriceX96 = BigInt(Math.floor(Math.sqrt(raw) * 2 ** 48)) * 2n ** 48n;
  await (
    await npm.createAndInitializePoolIfNecessary(await token0.getAddress(), await token1.getAddress(), FEE, sqrtPriceX96)
  ).wait();
}
const poolAddress: string = await factory.getPool(await token0.getAddress(), await token1.getAddress(), FEE);
const pool = new Contract(
  poolAddress,
  (PANCAKE_DEX ? pancakeArtifact('PancakeV3Pool') : uniswapArtifact('v3-core/artifacts/contracts/UniswapV3Pool.sol/UniswapV3Pool.json')).abi as never,
  provider,
);

const lp = new TestWallet(KEYS[1]!, provider);
const botA = new TestWallet(KEYS[2]!, provider);
const trader = new TestWallet(KEYS[3]!, provider);
const weth = (value: string) => parseUnits(value, 18);
const usdc = (value: string) => parseUnits(value, 6);
const amounts = (wethAmount: string, usdcAmount: string): [bigint, bigint] =>
  isWethToken0 ? [weth(wethAmount), usdc(usdcAmount)] : [usdc(usdcAmount), weth(wethAmount)];
for (const wallet of [lp, botA, trader]) {
  const big = wallet !== botA;
  await (await wethToken.mint(wallet.address, weth(big ? '100000' : '10'))).wait();
  await (await usdcToken.mint(wallet.address, usdc(big ? '300000000' : '50000'))).wait();
}

// ------------------------------------------------------------------ helpers
async function tick(of: Contract = pool): Promise<number> {
  return Number((await of.slot0()).tick);
}

async function approveMax(token: Contract, signer: Signer, spender: string): Promise<void> {
  await (await (token.connect(signer) as Contract).approve(spender, MaxUint256)).wait();
}

async function mintPosition(signer: Wallet, tickLower: number, tickUpper: number, [amount0, amount1]: [bigint, bigint], fee = FEE) {
  await approveMax(token0, signer, npmAddress);
  await approveMax(token1, signer, npmAddress);
  const receipt = await (
    await (npm.connect(signer) as Contract).mint({
      token0: await token0.getAddress(),
      token1: await token1.getAddress(),
      fee,
      tickLower,
      tickUpper,
      amount0Desired: amount0,
      amount1Desired: amount1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: signer.address,
      deadline: 2n ** 40n,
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

/** The pair's other pools with money in them: arbitrage keeps them at the main one's price, else the bots wait for that. */
const besides: Array<[fee: number, pool: Contract]> = [];

/** Moves the pool price to `target` with one big trade through the router (the price limit stops it there). */
async function moveTo(target: number, fee = FEE, of: Contract = pool): Promise<void> {
  const current = await tick(of);
  const zeroForOne = target < current;
  const [tokenIn, tokenOut] = zeroForOne ? [token0, token1] : [token1, token0];
  await approveMax(tokenIn, trader, routerAddress);
  const params = {
    tokenIn: await tokenIn.getAddress(),
    tokenOut: await tokenOut.getAddress(),
    fee,
    recipient: trader.address,
    amountIn: (await tokenIn.symbol()) === 'WETH' ? weth('50000') : usdc('150000000'),
    amountOutMinimum: 0n,
    sqrtPriceLimitX96: sqrtAtTick(target),
  };
  // PancakeSwap's V3 SwapRouter takes the deadline in the parameters, SwapRouter02 does not
  await (await (router.connect(trader) as Contract).exactInputSingle(OLD_ROUTER ? { ...params, deadline: 2n ** 40n } : params)).wait();
  console.log(`Preis bewegt: Tick ${current} -> ${await tick(of)}`);
  if (of !== pool) return;
  for (const [otherFee, other] of besides) if (Math.abs((await tick(other)) - target) > 1) await moveTo(target, otherFee, other);
}

async function balances(address: string): Promise<[bigint, bigint]> {
  return [await token0.balanceOf(address), await token1.balanceOf(address)];
}

async function positionOf(id: bigint) {
  const p = await npm.positions(id);
  return { fee: Number(p.fee), tickLower: Number(p.tickLower), tickUpper: Number(p.tickUpper), liquidity: p.liquidity as bigint };
}

/** Value of a position plus extra tokens, in token1 units at the current price (floats). */
async function value(id: bigint | undefined, extra0: bigint, extra1: bigint): Promise<number> {
  const sp = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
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
    DEX,
    TESTMODUS: 'nein',
    // (SushiSwap's run goes without: its USDC is a token nobody knows, and the pair has no price in dollars)
    ...(DEX === 'sushi-v3' ? {} : { TESTCHAIN: 'ja' }),
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    POSITION_MANAGER_ADRESSE: npmAddress,
    ROUTER_ADRESSE: routerAddress,
    QUOTER_ADRESSE: quoterAddress,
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

/** Runs the real start command (npm start / npm run status) as a separate process. */
async function runCli(prefix: string, args: string[], extraEnv: Record<string, string>, until?: () => boolean) {
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts', ...args], {
    cwd: BOT,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NODE_OPTIONS: `--import=${new URL('./unbekannter-markt.mjs', import.meta.url)}`, ...env(extraEnv) },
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

/** ONLY=U7: one scenario alone (U2 and U3 go on with U1's position: ONLY=U1,U2,U3). */
const wanted = (name: string) => !process.env.ONLY || process.env.ONLY.split(',').includes(name);
const results: string[] = [];
function ok(message: string): void {
  results.push(`✔ ${message}`);
  console.log(`✔ ${message}`);
}

// ------------------------------------------------------------------ market liquidity
{
  const start = await tick();
  const [lower, upper] = [Math.floor((start - 30_000) / SPACING) * SPACING, Math.floor((start + 30_000) / SPACING) * SPACING];
  await mintPosition(lp, lower, upper, amounts('2000', '6000000'));
}

// ================================================================== the app's own quoter (Ramses V3, PancakeSwap on Robinhood Chain) against QuoterV2
{
  // the code of src/swap-quoter.ts placed in eth_call (a state override) quotes like the DEX's QuoterV2: same
  // amount out and price after, in both directions (PancakeSwap's pools call pancakeV3SwapCallback, answered too)
  const quoterV2 = new Contract(quoterAddress, ['function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)'], provider);
  for (const [tokenIn, tokenOut, amount] of [
    [wethAddress, await usdcToken.getAddress(), weth('3')],
    [await usdcToken.getAddress(), wethAddress, usdc('25000')],
  ] as const) {
    const expected = await quoterV2.quoteExactInputSingle.staticCall({ tokenIn, tokenOut, amountIn: amount, fee: FEE, sqrtPriceLimitX96: 0n });
    const own = await quoteWithCode(provider, poolAddress, BigInt(tokenIn) < BigInt(tokenOut), amount, lp.address);
    assert.equal(own.amountOut, expected.amountOut as bigint, 'Betrag wie QuoterV2');
    assert.equal(own.sqrtPriceX96After, expected.sqrtPriceX96After as bigint, 'Preis danach wie QuoterV2');
  }
  ok(`Eigener Quoter (State-Override, für Ramses V3 und PancakeSwap auf der Robinhood Chain) rechnet wie der QuoterV2 von ${DEX_NAME}: Betrag und Preis danach, beide Richtungen`);
}

// ================================================================== U1: rebalance with the real start command
const stateFile = join(WORK, 'u.json');
let foreign: [bigint, bigint];
let current: bigint;
if (wanted('U1')) {
  console.log(`\n=== U1: ${DEX_NAME}-Position, Preis steigt über den Bereich (echtes Startkommando) ===`);
  const base = Math.floor((await tick()) / SPACING) * SPACING;
  const id = await mintPosition(botA, base - 600, base + 600, amounts('1', '3000'));
  foreign = await balances(botA.address);
  // trading fees for the position while it is in range
  for (let i = 0; i < 2; i++) {
    await moveTo(base + 500);
    await moveTo(base - 500);
  }
  await moveTo(base + 600 + 300);

  const extra = { ZUSTAND_DATEI: stateFile, POSITION_ID: id.toString() };
  const run = await runCli('U1-start', [], { ...extra, PRIVATE_KEY: KEYS[2]! }, () => {
    const state = existsSync(stateFile) ? readState(stateFile) : undefined;
    return state?.history.length === 1 && !state.rebalance;
  });
  assert.equal(run.code, 0, 'Bot muss nach Strg+C sauber beenden');
  assert.ok(!run.output.includes('Quoter nicht verfügbar'), 'QuoterV2 muss antworten');

  const state = readState(stateFile);
  current = BigInt(state.tokenId!);
  assert.notEqual(current, id);
  assert.equal((await positionOf(id)).liquidity, 0n, 'alte Position muss leer sein');
  assert.equal(getAddress(await npm.ownerOf(current)), botA.address, 'neue Position liegt im Wallet (kein Gauge)');
  const p = await positionOf(current);
  assert.equal(p.fee, FEE, 'gleiche Gebührenstufe, gleicher Pool');
  const now = await tick();
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich muss den Preis enthalten');
  assert.equal(p.tickUpper - p.tickLower, 1200, 'Breite bleibt gleich');
  assert.equal(Math.abs(p.tickLower % SPACING), 0, 'Ticks auf dem Raster der Gebührenstufe');
  const after = await balances(botA.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(current, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  Rest im Wallet: ${((rest / total) * 100).toFixed(3)} % des Werts`);
  assert.ok(rest / total < 0.01, 'Rest unter 1 %');
  assert.ok(run.output.includes(DEX_NAME), `Meldungen nennen ${DEX_NAME}`);
  ok(
    `U1: abziehen, einsammeln, über ${OLD_ROUTER ? 'den V3 SwapRouter' : 'SwapRouter02'} tauschen, neu anlegen ` +
      `(${PANCAKE_DEX ? '0,25' : '0,3'} %): #${id} -> #${current}, Rest unter 1 %`,
  );
  ok(`U1: Startkommando mit DEX=${DEX}, fremdes Guthaben unangetastet, sauberes Beenden`);
}

// ================================================================== U2: compound
if (wanted('U2')) {
  console.log(`\n=== U2: Compound einer ${DEX_NAME}-Position (Gebühren wieder einzahlen) ===`);
  const before = await positionOf(current);
  const mid = Math.round((before.tickLower + before.tickUpper) / 2);
  for (let i = 0; i < 3; i++) {
    await moveTo(mid + 400);
    await moveTo(mid - 400);
  }
  await moveTo(mid);
  const lines: string[] = [];
  const bot = await inProcessBot('U2', KEYS[2]!, { ZUSTAND_DATEI: stateFile }, lines);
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
  const wallet = await balances(botA.address);
  assert.equal(wallet[0] - foreign[0], BigInt(state.leftover0), 'Reste stimmen (token0)');
  assert.equal(wallet[1] - foreign[1], BigInt(state.leftover1), 'Reste stimmen (token1)');
  const view = bot.status().position!;
  assert.equal(view.feeTier, FEE, 'Ansicht zeigt die Gebührenstufe');
  assert.equal(view.hasGauge, false);
  assert.equal(view.apr?.feesOnly, true, 'APR nur aus Gebühren');
  ok(`U2: Gebühren eingesammelt, getauscht und in #${current} eingezahlt (Liquidität +${((Number(after.liquidity) / Number(before.liquidity) - 1) * 100).toFixed(3)} %)`);
}

// ================================================================== U3: status, position found by pool
if (wanted('U3')) {
  console.log('\n=== U3: Statusabfrage, Position über POOL_ADRESSE gefunden ===');
  await moveTo((await positionOf(current)).tickLower - 200);
  const other = join(WORK, 'u3.json');
  const run = await runCli('U3-status', ['--einmal'], { ZUSTAND_DATEI: other, POOL_ADRESSE: poolAddress, PRIVATE_KEY: KEYS[2]! });
  assert.equal(run.code, 0);
  assert.ok(run.output.includes(`#${current}`), 'findet die Position über den Pool');
  assert.ok(run.output.includes('TESTMODUS') && run.output.includes('Liquidität abziehen'), 'zeigt den Plan');
  ok(`U3: Statusabfrage findet die ${DEX_NAME}-Position über den Pool und zeigt den Plan, sendet nichts`);
}

// ================================================================== U4: thin pool
if (wanted('U4')) {
  console.log(`\n=== U4: dünner Pool (0,05 %): jemand schiebt nur ihn weg; dann schöbe der ganze Tausch den Preis aus der Range ===`);
  const THIN_FEE = 500;
  const THIN_SPACING = 10;
  {
    const human1per0 = isWethToken0 ? 3000 : 1 / 3000;
    const raw = human1per0 * 10 ** (isWethToken0 ? 6 - 18 : 18 - 6);
    const sqrtPriceX96 = BigInt(Math.floor(Math.sqrt(raw) * 2 ** 48)) * 2n ** 48n;
    await (
      await npm.createAndInitializePoolIfNecessary(await token0.getAddress(), await token1.getAddress(), THIN_FEE, sqrtPriceX96)
    ).wait();
  }
  const thinAddress: string = await factory.getPool(await token0.getAddress(), await token1.getAddress(), THIN_FEE);
  const thin = new Contract(thinAddress, pool.interface, provider);
  // little market liquidity over a wide range: the own position is most of what is in range
  const start = await tick(thin);
  const wide = Math.floor(30_000 / THIN_SPACING) * THIN_SPACING;
  const startBase = Math.floor(start / THIN_SPACING) * THIN_SPACING;
  await mintPosition(lp, startBase - wide, startBase + wide, amounts('3', '9000'), THIN_FEE);
  const owner = new TestWallet(KEYS[4]!, provider);
  await (await wethToken.mint(owner.address, weth('2'))).wait();
  await (await usdcToken.mint(owner.address, usdc('6000'))).wait();
  const id = await mintPosition(owner, startBase - 600, startBase + 600, amounts('1', '3000'), THIN_FEE);
  await moveTo(startBase + 600 + 200, THIN_FEE, thin);
  const market = await tick(thin);
  /** Everything the wallet owns (one position and its tokens), in token1 units at the thin pool's price. */
  const worth = async (position: bigint) => {
    const sp = Number((await thin.slot0()).sqrtPriceX96) / 2 ** 96;
    const p = await positionOf(position);
    const s = Math.min(Math.max(sp, Math.sqrt(1.0001 ** p.tickLower)), Math.sqrt(1.0001 ** p.tickUpper));
    const [wallet0, wallet1] = await balances(owner.address);
    const in0 = (Number(p.liquidity) * (Math.sqrt(1.0001 ** p.tickUpper) - s)) / (s * Math.sqrt(1.0001 ** p.tickUpper));
    const in1 = Number(p.liquidity) * (s - Math.sqrt(1.0001 ** p.tickLower));
    return { inPosition: in0 * sp * sp + in1, total: (in0 + Number(wallet0)) * sp * sp + in1 + Number(wallet1) };
  };
  const before = await worth(id);
  const file = join(WORK, 'u4.json');
  const lines: string[] = [];
  const bot = await inProcessBot('U4', KEYS[4]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString() }, lines);
  // (SushiSwap's run knows no dollar: nobody names another price there, and the pool's is taken)
  if (!SUSHI_DEX) {
    // the pair's other pool still names the old price: the position stays as it is
    await bot.tick();
    await bot.tick();
    assert.match(bot.status().priceDoubt ?? '', /^Der Preis im Pool liegt etwa \d+(,\d)? % (über|unter) dem Marktpreis$/);
    assert.deepEqual([readState(file).rebalance, readState(file).history.length], [undefined, 0], 'der Bot wartet, bis der Preis passt');
    assert.ok((await positionOf(id)).liquidity > 0n);
  }
  // that one goes there, too: the price is right now, but the swap would push it far away. Nothing goes out, however long
  await moveTo(market);
  for (let look = 0; look < 4; look++) await bot.tick();
  assert.match(bot.status().swapDoubt ?? '', /^Der Tausch würde gerade .* kosten \(Price Impact und Gebühr\), höchstens .* sind erlaubt$/);
  assert.deepEqual([readState(file).rebalance, readState(file).history.length], [undefined, 0], 'der Bot wartet, bis der Tausch günstig ist');
  assert.equal(await tick(thin), market, 'der Bot hat den Preis nicht bewegt');
  assert.equal((await worth(id)).total, before.total, 'kein Cent verloren');
  // by hand neither
  bot.requestRebalance();
  await bot.tick();
  assert.deepEqual([readState(file).rebalance, readState(file).history.length], [undefined, 0], 'auch von Hand nicht');
  assert.ok(lines.some((line) => /nicht neu aufgestellt\. Der Tausch würde/.test(line)));
  // others bring money into the pool: now it costs next to nothing, and the bot goes on by itself
  const around = Math.floor(market / THIN_SPACING) * THIN_SPACING;
  const deep = await mintPosition(lp, around - 1000, around + 1000, amounts('100', '300000'), THIN_FEE);
  for (let round = 0; round < 6; round++) {
    await bot.tick();
    const state = readState(file);
    if (state.history.length === 1 && !state.rebalance) break;
  }
  const state = readState(file);
  assert.equal(state.history.length, 1, 'Rebalance muss fertig werden');
  assert.deepEqual([state.rebalance, bot.status().priceDoubt, bot.status().swapDoubt], [undefined, undefined, undefined]);
  const next = BigInt(state.tokenId!);
  const p = await positionOf(next);
  const now = await tick(thin);
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich enthält den Preis');
  await moveTo(market, THIN_FEE, thin);
  const after = await worth(next);
  console.log(`  Tick ${market} -> ${now}: Wert ${((after.total / before.total - 1) * 100).toFixed(3)} %, in der Position ${((after.inPosition / before.inPosition) * 100).toFixed(1)} % des alten Positionswerts`);
  assert.ok(after.total / before.total > 0.997, 'höchstens 0,3 % für den ganzen Rebalance');
  assert.ok(after.inPosition / before.inPosition > 0.99, 'fast alles wieder in der Position');
  // gone again: for the next scenarios this pool is no market
  const { liquidity } = await positionOf(deep);
  await (await (npm.connect(lp) as Contract).decreaseLiquidity({ tokenId: deep, liquidity, amount0Min: 0, amount1Min: 0, deadline: 2n ** 40n })).wait();
  ok(`U4: dünner Pool: ${SUSHI_DEX ? '' : 'nur er weggeschoben: der Bot wartet; '}der Tausch wäre zu teuer: nichts geht hinaus, auch von Hand nicht; mit Geld im Pool geht es von selbst weiter (#${id} -> #${next})`);
}

// ================================================================== U5: claim, decrease, increase
if (wanted('U5')) {
  console.log(`\n=== U5: ${DEX_NAME}: Gebühren abholen, um 30 % verringern (alles in USDC), mit nur WETH erhöhen ===`);
  const owner = new TestWallet(KEYS[5]!, provider);
  await (await wethToken.mint(owner.address, weth('5'))).wait();
  await (await usdcToken.mint(owner.address, usdc('15000'))).wait();
  const wethIndex = isWethToken0 ? 0 : 1;
  const usdcIndex = 1 - wethIndex;
  const centre = Math.floor((await tick()) / SPACING) * SPACING;
  const id = await mintPosition(owner, centre - 20 * SPACING, centre + 20 * SPACING, amounts('1', '3000'));
  for (let i = 0; i < 2; i++) {
    await moveTo(centre + 5 * SPACING);
    await moveTo(centre - 5 * SPACING);
  }
  await moveTo(centre);
  const file = join(WORK, 'u5.json');
  const lines: string[] = [];
  // the observe mode: what the user asks for in the app runs all the same
  const bot = await inProcessBot('U5', KEYS[5]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString(), TESTMODUS: 'ja' }, lines);
  await bot.tick();
  const view = bot.status().position!;
  assert.ok(view.fees0 > 0 && view.fees1 > 0, 'Gebühren offen');
  const start = await positionOf(id);
  const before = await balances(owner.address);
  bot.requestClaim();
  await bot.tick();
  let state = readState(file);
  assert.equal(state.rebalance, undefined, 'Abholen in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'claim');
  const claimed = await balances(owner.address);
  assert.ok(claimed[0] > before[0] && claimed[1] > before[1], 'Gebühren im Wallet');
  assert.equal((await positionOf(id)).liquidity, start.liquidity, 'Liquidität unverändert');
  ok(`U5: Gebühren der ${DEX_NAME}-Position #${id} abgeholt, Position unverändert`);

  bot.requestDecrease(30, { to: await usdcToken.getAddress() });
  await bot.tick();
  state = readState(file);
  assert.equal(state.rebalance, undefined, 'Verringern in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'decrease');
  const decreased = await positionOf(id);
  const kept = Number(decreased.liquidity) / Number(start.liquidity);
  assert.ok(Math.abs(kept - 0.7) < 0.001, `70 % bleiben (${(kept * 100).toFixed(2)} %)`);
  const afterDecrease = await balances(owner.address);
  assert.ok(afterDecrease[wethIndex]! <= claimed[wethIndex]!, 'kein WETH dazu: in USDC getauscht');
  assert.ok(afterDecrease[usdcIndex]! > claimed[usdcIndex]!, 'USDC dazu');
  ok(`U5: ${DEX_NAME}-Position #${id} um 30 % verringert, alles in USDC`);

  const add = weth('0.5');
  bot.requestIncrease(wethIndex === 0 ? add : 0n, wethIndex === 1 ? add : 0n);
  await bot.tick();
  state = readState(file);
  assert.equal(state.rebalance, undefined, 'Erhöhen in einem Durchlauf');
  assert.equal(state.history.at(-1)?.kind, 'increase');
  assert.equal(state.tokenId, id.toString());
  const increased = await positionOf(id);
  assert.ok(increased.liquidity > decreased.liquidity, 'mehr Liquidität');
  assert.equal(increased.tickLower, start.tickLower, 'Range bleibt');
  const afterIncrease = await balances(owner.address);
  const spent = afterDecrease[wethIndex]! - afterIncrease[wethIndex]!;
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const paid = await value(undefined, wethIndex === 0 ? add : 0n, wethIndex === 1 ? add : 0n);
  assert.ok(spent >= (add * 99n) / 100n, `das WETH ist eingezahlt (${spent})`);
  assert.ok(rest / paid < 0.02, `Rest unter 2 % (${((rest / paid) * 100).toFixed(2)} %)`);
  ok(`U5: ${DEX_NAME}-Position #${id} mit 0,5 WETH erhöht (Teil im Pool getauscht, Rest ${((rest / paid) * 100).toFixed(2)} %)`);
}

// ================================================================== U6: the pool's books of the last day (finder, "APR je Range")
if (wanted('U6')) {
  console.log(`\n=== U6: ${DEX_NAME}: was der Pool über den letzten Tag weiß, gegen den Verdienst einer echten Position ===`);
  const [fee, spacing] = [10_000, 200];
  const now = (await pool.slot0()).sqrtPriceX96 as bigint;
  await (await npm.createAndInitializePoolIfNecessary(await token0.getAddress(), await token1.getAddress(), fee, now)).wait();
  const address: string = await factory.getPool(await token0.getAddress(), await token1.getAddress(), fee);
  const wild = new Contract(address, pool.interface, provider);
  const base = Math.round((await tick(wild)) / spacing) * spacing;
  const around = (ticks: number, share: [bigint, bigint]) => mintPosition(lp, base - ticks, base + ticks, share, fee);
  await around(30_000, amounts('3', '9000'));
  const id = await around(2_000, amounts('3', '9000'));
  const nearest = await around(1_200, amounts('3', '9000'));
  const { liquidity } = await positionOf(id);
  const max = 2n ** 128n - 1n;
  const report = await checkPoolBooks({
    provider,
    pool: { address, tickSpacing: spacing },
    centre: base,
    move: (target) => moveTo(target, fee, wild),
    reopen: async () => {
      const own = npm.connect(lp) as Contract;
      await (await own.decreaseLiquidity({ tokenId: nearest, liquidity: (await positionOf(nearest)).liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n })).wait();
      await around(1_200, amounts('3', '9000'));
    },
    earned: async (block) => {
      const [fees0, fees1] = await (npm.connect(provider) as Contract).collect.staticCall({ tokenId: id, recipient: lp.address, amount0Max: max, amount1Max: max }, { from: lp.address, blockTag: block });
      return [fees0 as bigint, fees1 as bigint];
    },
    liquidity,
  });
  ok(`U6: ${DEX_NAME}: ${report}`);
  besides.push([fee, wild]);
}

// ================================================================== U7: profit and loss against what the wallet really has
if (wanted('U7')) {
  console.log(`\n=== U7: ${DEX_NAME}: angezeigter Gewinn/Verlust gegen das wirkliche Vermögen ===`);
  const owner = new TestWallet(KEYS[6]!, provider);
  await (await wethToken.mint(owner.address, weth('5'))).wait();
  await (await usdcToken.mint(owner.address, usdc('15000'))).wait();
  const wethIndex = isWethToken0 ? 0 : 1;
  const centre = Math.floor((await tick()) / SPACING) * SPACING;
  let id = await mintPosition(owner, centre - 5 * SPACING, centre + 5 * SPACING, amounts('1', '3000'));
  const file = join(WORK, 'u7.json');
  const lines: string[] = [];
  const bot = await inProcessBot('U7', KEYS[6]!, { ZUSTAND_DATEI: file, POSITION_ID: id.toString() }, lines);
  /** The position with its open fees and the bot's rest, in token1 (raw). */
  const inPosition = async () => {
    const state = readState(file);
    const [rest0, rest1] = [BigInt(state.leftover0), BigInt(state.leftover1)];
    if (!state.tokenId) return value(undefined, rest0, rest1);
    id = BigInt(state.tokenId);
    const max = 2n ** 128n - 1n;
    const [fees0, fees1] = await (npm.connect(provider) as Contract).collect.staticCall({ tokenId: id, recipient: owner.address, amount0Max: max, amount1Max: max }, { from: owner.address });
    return value(id, rest0 + (fees0 as bigint), rest1 + (fees1 as bigint));
  };
  /** The wallet without the bot's rest. */
  const own = async () => {
    const state = readState(file);
    const [wallet0, wallet1] = await balances(owner.address);
    return [wallet0 - BigInt(state.leftover0), wallet1 - BigInt(state.leftover1)] as const;
  };
  // prices are kept for a minute; here they move many times in a second
  const freshPrices = () => (bot as unknown as { oracle: { prices: Map<string, unknown> } }).oracle.prices.clear();
  await bot.tick();
  const start = await inPosition();
  let wallet = await own();
  let flows = 0;
  const unit = 10 ** (isWethToken0 ? 6 : 18);
  const usd = isWethToken0 ? 1 : 3000;
  const seen: string[] = [];
  /** `flows`: what went to the wallet (+) or came from it (−), at the price of that moment. */
  const check = async (what: string, final = false) => {
    freshPrices();
    if (!final) {
      await bot.tick();
      // what was asked for swapped and moved the price: once more at the price after it
      freshPrices();
      await bot.tick();
    }
    const now = await own();
    flows += await value(undefined, now[0] - wallet[0], now[1] - wallet[1]);
    wallet = now;
    const real = (((final ? 0 : await inPosition()) + flows - start) / unit) * usd;
    const stats = readState(file).stats!;
    const shown = (final ? finalResult(stats)!.amount : bot.status().result!.pnl.find((entry) => entry.key === 'gesamt')!.amount) * usd;
    seen.push(`${what} ${shown.toFixed(2)}`);
    if (process.env.LOG) console.log(JSON.stringify({ ...stats, samples: stats.samples.slice(0, 1) }));
    console.log(`  ${what}: Bot ${shown.toFixed(3)} $, wirklich ${real.toFixed(3)} $`);
    assert.ok(Math.abs(shown - real) < 0.5, `${what}: der Bot zeigt ${shown.toFixed(2)} $, wirklich sind es ${real.toFixed(2)} $`);
  };
  /** The user works on the position elsewhere, later than the bot's own last transaction. */
  const elsewhere = async (change: (npm: Contract) => Promise<void>) => {
    (bot as unknown as { ownTxAt: number }).ownTxAt = 0;
    await bot.tick();
    await change(npm.connect(owner) as Contract);
  };
  await check('Anfang');
  for (let round = 1; round <= 2; round++) {
    const p = await positionOf(id);
    const mid = Math.round((p.tickLower + p.tickUpper) / 2);
    await moveTo(mid + 3 * SPACING);
    await moveTo(mid - 3 * SPACING);
    await moveTo(round === 1 ? p.tickUpper + 2 * SPACING : p.tickLower - 2 * SPACING);
    for (let i = 0; i < 6; i++) {
      freshPrices();
      await bot.tick();
      const state = readState(file);
      if (state.history.length === round && !state.rebalance) break;
    }
    assert.equal(readState(file).history.length, round, 'Rebalance fertig');
    await check(`Rebalance ${round}`);
  }
  const earn = async () => {
    const p = await positionOf(id);
    const mid = Math.round((p.tickLower + p.tickUpper) / 2);
    await moveTo(mid + 3 * SPACING);
    await moveTo(mid - 3 * SPACING);
    freshPrices();
  };
  await earn();
  bot.requestCompound();
  await check('Compound');
  bot.requestDecrease(30, { to: await usdcToken.getAddress() });
  await check('verringert');
  await earn();
  bot.requestClaim();
  await check('abgeholt');
  bot.requestIncrease(wethIndex === 0 ? weth('0.5') : 0n, wethIndex === 1 ? weth('0.5') : 0n);
  await check('erhöht');
  await earn();
  await elsewhere(async (manager) => {
    const { liquidity } = await positionOf(id);
    const max = 2n ** 128n - 1n;
    await (await manager.decreaseLiquidity({ tokenId: id, liquidity: liquidity / 4n, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n })).wait();
    await (await manager.collect({ tokenId: id, recipient: owner.address, amount0Max: max, amount1Max: max })).wait();
  });
  await check('woanders ein Viertel abgezogen');
  assert.ok(lines.some((line) => /außerhalb des Bots geändert: .* herausgenommen, Erträge von .* abgeholt/.test(line)), 'gemeldet');
  await elsewhere(async (manager) => {
    const [amount0Desired, amount1Desired] = amounts('0.3', '900');
    await (await manager.increaseLiquidity({ tokenId: id, amount0Desired, amount1Desired, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n })).wait();
  });
  await check('woanders eingezahlt');
  assert.ok(lines.some((line) => /außerhalb des Bots geändert: .* eingezahlt/.test(line)), 'gemeldet');
  bot.requestExit(await usdcToken.getAddress(), 'Test');
  await bot.tick();
  assert.ok(!readState(file).rebalance, 'aufgelöst');
  await check('aufgelöst', true);
  ok(`U7: ${DEX_NAME}: Gewinn/Verlust stimmt bei jedem Schritt mit dem Vermögen überein (${seen.join(', ')} $)`);
}

console.log(`\nAlle ${DEX_NAME}-Szenarien bestanden:\n${results.join('\n')}`);
process.exit(0);

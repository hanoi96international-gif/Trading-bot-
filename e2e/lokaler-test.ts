// End-to-end test of the bot against the real Aero CL contracts on a local anvil chain (no real money).
// Preparation: e2e/vorbereiten.sh, then: npm run e2e
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, ContractFactory, JsonRpcProvider, MaxUint256, Transaction, Wallet, formatUnits, getAddress, parseEther, parseUnits, toQuantity, type Signer } from 'ethers';
import { Chain } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { fileDocument } from '../src/files.ts';
import { symmetricPercent } from '../src/math.ts';
import type { Notifier } from '../src/notify.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { AERO_ADAPTER } from '../src/dex-adapter.ts';
import type { AggregatorRoute, SwapAggregator } from '../src/app/aggregator.ts';
import { type BotState, StateStore } from '../src/state.ts';
import { KEYS, TestWallet, createPool, deploy, deployAero } from './deploy.ts';

const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8546);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'aero-e2e-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// ------------------------------------------------------------------ chain with the real contracts
const anvil = spawn(ANVIL, ['--chain-id', '8453', '--disable-code-size-limit', '--port', String(PORT), '--silent'], {
  stdio: 'ignore',
});
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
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

const d = await deployAero(RPC);
const provider = d.provider;
const { pool, gauge, token0, token1 } = await createPool(d, d.weth, d.usdc, 100, 3000);
const npmAddress = await d.npm.getAddress();
const routerAddress = await d.router.getAddress();
const quoterAddress = await d.quoter.getAddress();
const poolAddress = await pool.getAddress();
const gaugeAddress = await gauge.getAddress();
const isWethToken0 = (await token0.symbol()) === 'WETH';
const dec1 = Number(await token1.decimals());
// a longer minimum stake time than the default 5 blocks, to see the bot wait for it
await (await d.gaugeFactory.setMinStakeBlocks(gaugeAddress, 30)).wait();

// the bot under test signs with its own Wallet; these are for the test's own transactions
const lp = new TestWallet(KEYS[1]!, provider);
const botA = new TestWallet(KEYS[2]!, provider);
const trader = new TestWallet(KEYS[3]!, provider);
const botB = new TestWallet(KEYS[4]!, provider);
const weth = (value: string) => parseUnits(value, 18);
const usdc = (value: string) => parseUnits(value, 6);
/** Token amounts in pool order (amount0, amount1). */
const amounts = (wethAmount: string, usdcAmount: string): [bigint, bigint] =>
  isWethToken0 ? [weth(wethAmount), usdc(usdcAmount)] : [usdc(usdcAmount), weth(wethAmount)];

for (const wallet of [lp, botA, trader, botB]) {
  const big = wallet === lp || wallet === trader;
  await (await d.weth.mint(wallet.address, weth(big ? '100000' : '10'))).wait();
  await (await d.usdc.mint(wallet.address, usdc(big ? '300000000' : '50000'))).wait();
}

// ------------------------------------------------------------------ helpers
async function tick(): Promise<number> {
  return Number((await pool.slot0()).tick);
}

async function approveMax(token: Contract, signer: Signer, spender: string): Promise<void> {
  await (await (token.connect(signer) as Contract).approve(spender, MaxUint256)).wait();
}

async function mintPosition(signer: Wallet, tickLower: number, tickUpper: number, [amount0, amount1]: [bigint, bigint]) {
  await approveMax(token0, signer, npmAddress);
  await approveMax(token1, signer, npmAddress);
  const receipt = await (
    await (d.npm.connect(signer) as Contract).mint({
      token0: await token0.getAddress(),
      token1: await token1.getAddress(),
      tickSpacing: 100,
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

/** Moves the pool price to `target` with one big trade (the price limit stops it there). */
/** Another pool of the pair with money in it: arbitrage keeps it at the main one's price, else the bots wait for that. */
let besides: Contract | undefined;

async function moveTo(target: number, of: Contract = pool, tickSpacing = 100): Promise<void> {
  const tick = async () => Number((await of.slot0()).tick);
  const current = await tick();
  const zeroForOne = target < current;
  const [tokenIn, tokenOut] = zeroForOne ? [token0, token1] : [token1, token0];
  await approveMax(tokenIn, trader, routerAddress);
  const params = {
    tokenIn: await tokenIn.getAddress(),
    tokenOut: await tokenOut.getAddress(),
    tickSpacing,
    recipient: trader.address,
    deadline: 2n ** 40n,
    amountIn: (await tokenIn.symbol()) === 'WETH' ? weth('50000') : usdc('150000000'),
    amountOutMinimum: 0n,
    sqrtPriceLimitX96: sqrtAtTick(target),
  };
  await (await (d.router.connect(trader) as Contract).exactInputSingle(params)).wait();
  console.log(`Preis bewegt: Tick ${current} -> ${await tick()}`);
  if (of === pool && besides && Math.abs(Number((await besides.slot0()).tick) - target) > 1) await moveTo(target, besides, 1);
}

async function mine(blocks: number, seconds = 0): Promise<void> {
  if (seconds) await provider.send('evm_increaseTime', [seconds]);
  await provider.send('anvil_mine', [`0x${blocks.toString(16)}`]);
}

async function balances(address: string): Promise<[bigint, bigint]> {
  return [await token0.balanceOf(address), await token1.balanceOf(address)];
}

async function positionOf(id: bigint) {
  const p = await d.npm.positions(id);
  return { tickLower: Number(p.tickLower), tickUpper: Number(p.tickUpper), liquidity: p.liquidity as bigint };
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
    TESTMODUS: 'nein',
    TESTCHAIN: 'ja',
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

/** Provider that can refuse to broadcast (a crash between signing and sending) or let the user act right after. */
/** State reads a node that lags behind answers from an older block. */
const LAGGING_READS: Record<string, number> = { eth_call: 1, eth_estimateGas: 1, eth_getBalance: 1, eth_getTransactionCount: 1, eth_getCode: 1 };

class CrashProvider extends JsonRpcProvider {
  blockBroadcast = false;
  /**
   * > 0: a busy chain. Transactions with a lower priority fee are taken by the node (it answers with the hash) but
   * never get into a block (held here), like a swap with the minimal fee while blocks are full.
   */
  minTip = 0n;
  /** Signed transactions the busy chain took and never mined. */
  readonly held: string[] = [];
  /**
   * > 0: for this long after each receipt the state reads come from a node one block behind (public RPCs answer
   * from several nodes). Reads at a later block fail there with "header not found". eth_blockNumber is not
   * affected, as if another node answered it.
   */
  lagMs = 0;
  /** Answers that came from the lagging node. */
  staleAnswers = 0;
  private lagUntil = 0;
  private lagBlock = 0;
  override async send(method: string, params: Array<any> | Record<string, any>): Promise<any> {
    if (method === 'eth_sendRawTransaction' && this.minTip > 0n && Array.isArray(params)) {
      const tx = Transaction.from(params[0] as string);
      if ((tx.maxPriorityFeePerGas ?? 0n) < this.minTip) {
        if (!this.held.includes(tx.hash!)) this.held.push(tx.hash!);
        return tx.hash;
      }
    }
    const index = LAGGING_READS[method];
    if (index !== undefined && Array.isArray(params) && Date.now() < this.lagUntil) {
      const tag = params[index];
      if (tag === undefined || tag === 'latest' || tag === 'pending') {
        const pinned = [...params];
        pinned[index] = toQuantity(this.lagBlock);
        params = pinned;
        this.staleAnswers++;
      } else if (typeof tag === 'string' && tag.startsWith('0x') && Number(tag) > this.lagBlock) {
        this.staleAnswers++;
        throw this.getRpcError({ method, params, id: 0, jsonrpc: '2.0' }, { id: 0, error: { code: -32000, message: 'header not found' } });
      }
    }
    const result = await super.send(method, params);
    // a new block: for a while the node behind answers the reads (asking for the same receipt again does not
    // make it lag again)
    if (this.lagMs > 0 && method === 'eth_getTransactionReceipt' && result?.blockNumber && Number(result.blockNumber) - 1 > this.lagBlock) {
      this.lagBlock = Number(result.blockNumber) - 1;
      this.lagUntil = Date.now() + this.lagMs;
    }
    return result;
  }
  /** Runs once, right after the next transaction reached the chain: something the user does by hand meanwhile. */
  afterBroadcast?: () => Promise<void>;
  /** Runs after every transaction that reached the chain: other traders in the same blocks. */
  everyBroadcast?: (tx: Transaction) => Promise<void>;
  override async broadcastTransaction(signedTx: string) {
    if (this.blockBroadcast) throw new Error('simulierter Absturz vor dem Senden');
    const response = await super.broadcastTransaction(signedTx);
    const hook = this.afterBroadcast;
    this.afterBroadcast = undefined;
    await hook?.();
    await this.everyBroadcast?.(Transaction.from(signedTx));
    return response;
  }
}

/** State file that stops being written once `freezeWhen` matched: simulates the process dying there. */
class FreezingStore extends StateStore {
  private frozen = false;
  constructor(
    path: string,
    private readonly freezeWhen: (state: BotState) => boolean,
  ) {
    super(fileDocument(path));
  }
  override save(state: BotState): void {
    if (this.frozen) throw new Error('simulierter Absturz (Prozess beendet)');
    super.save(state);
    if (this.freezeWhen(state)) this.frozen = true;
  }
}

async function inProcessBot(
  prefix: string,
  key: string,
  extraEnv: Record<string, string>,
  lines: string[],
  options: {
    store?: StateStore;
    blockBroadcast?: boolean;
    afterBroadcast?: () => Promise<void>;
    everyBroadcast?: (tx: Transaction) => Promise<void>;
    lagMs?: number;
    onProvider?: (provider: CrashProvider) => void;
    /** Wait this long (ms) for a block before a transaction goes out again with higher fees. */
    speedUpMs?: number;
    /** Aggregators for the reward swap (scenario R). */
    aggregators?: readonly SwapAggregator[];
    /** Hub tokens of the reward swap (scenario H). */
    rewardHubs?: readonly string[];
    /** Volatility of the pair for the range optimizer (scenario O). */
    volatility?: (symbol0: string, symbol1: string) => Promise<number | undefined>;
  } = {},
): Promise<Rebalancer> {
  const cfg = readConfig(env({ PRIVATE_KEY: key, ...extraEnv }));
  const p = new CrashProvider(RPC, undefined, { staticNetwork: true, pollingInterval: 100, cacheTimeout: -1 });
  p.blockBroadcast = options.blockBroadcast ?? false;
  p.lagMs = options.lagMs ?? 0;
  options.onProvider?.(p);
  p.afterBroadcast = options.afterBroadcast;
  p.everyBroadcast = options.everyBroadcast;
  const wallet = new Wallet(key, p);
  const out = notifier(prefix, lines);
  const store = options.store ?? new StateStore(fileDocument(cfg.stateFile));
  const chain = new Chain(p, wallet, 8453n, out.log);
  chain.speedUpMs = options.speedUpMs;
  const bot = new Rebalancer(cfg, chain, store, out, wallet.address, {
    aggregators: options.aggregators,
    rewardHubs: options.rewardHubs,
    volatility: options.volatility,
  });
  await bot.init();
  return bot;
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

const results: string[] = [];
function ok(message: string): void {
  results.push(`✔ ${message}`);
  console.log(`✔ ${message}`);
}

// ------------------------------------------------------------------ market liquidity
{
  const start = await tick();
  const [lower, upper] = [Math.floor((start - 30_000) / 100) * 100, Math.floor((start + 30_000) / 100) * 100];
  await mintPosition(lp, lower, upper, amounts('2000', '6000000'));
}

// ================================================================== A: staked position, price rises
console.log('\n=== A: gestakte Position, Preis steigt über den Bereich (echtes Startkommando) ===');
{
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botA, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botA) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botA) as Contract).deposit(id)).wait();
  const foreign = await balances(botA.address);
  await mine(1, 3600); // AERO emissions accrue while in range
  await moveTo(base + 500 + 300);
  await mine(14); // staked for about 18 of the 30 minimum blocks: waiting for the rest pays off

  const stateFile = join(WORK, 'a.json');
  const lines: string[] = [];
  const extra = { ZUSTAND_DATEI: stateFile, POOL_ADRESSE: poolAddress };
  const first = await inProcessBot('A', KEYS[2]!, extra, lines);
  await first.tick();
  assert.equal(readState(stateFile).rebalance, undefined, 'muss die Mindest-Stakezeit abwarten');
  assert.ok(lines.some((line) => line.includes('Mindest-Stakezeit')));
  ok('A: findet die gestakte Position über POOL_ADRESSE und wartet die Mindest-Stakezeit ab');
  // earned() takes the whole penalty off inside the minimum stake time: the view reads the rewards without it
  const viewA = first.status().position!;
  assert.equal(await gauge['earned(address,uint256[])']!(botA.address, [id]), 0n, 'earned() ist in der Mindest-Stakezeit 0');
  assert.equal(viewA.rewards, 0);
  assert.ok(viewA.rewardsLocked !== undefined && viewA.rewardsLocked > 0, 'gesperrte Rewards werden angezeigt');
  assert.ok(viewA.penaltyEndBlock, 'Ende der Mindest-Stakezeit bekannt');
  console.log(`  in der Mindest-Stakezeit: ${viewA.rewardsLocked} AERO gesperrt, earned() 0`);
  ok('A: zeigt die in der Mindest-Stakezeit gesperrten AERO-Rewards (earned() sagt 0)');
  await mine(30);

  const aeroBefore: bigint = await d.aero.balanceOf(botA.address);
  const run = await runCli('A-start', [], { ...extra, PRIVATE_KEY: KEYS[2]! }, () => {
    const state = existsSync(stateFile) ? readState(stateFile) : undefined;
    return state?.history.length === 1 && !state.rebalance;
  });
  assert.equal(run.code, 0, 'Bot muss nach Strg+C sauber beenden');
  assert.ok(!run.output.includes('Quoter nicht verfügbar'));
  assert.ok(!existsSync(`${stateFile}.lock`), 'Lock-Datei muss weg sein');

  const state = readState(stateFile);
  const newId = BigInt(state.tokenId!);
  assert.equal((await positionOf(id)).liquidity, 0n, 'alte Position muss leer sein');
  assert.equal(getAddress(await d.npm.ownerOf(newId)), gaugeAddress, 'neue Position muss gestakt sein');
  assert.ok(await gauge.stakedContains(botA.address, newId));
  const p = await positionOf(newId);
  const now = await tick();
  assert.ok(p.tickLower <= now && now < p.tickUpper, 'neuer Bereich muss den Preis enthalten');
  assert.equal(p.tickUpper - p.tickLower, 1000, 'Breite bleibt gleich');
  const paid = Number(formatUnits((await d.aero.balanceOf(botA.address)) - aeroBefore, 18));
  assert.ok(paid > 0, 'AERO-Rewards beim Entstaken ausgezahlt');
  // after the minimum stake time the gauge pays what the view showed as held back (plus what accrued since)
  assert.ok(paid >= viewA.rewardsLocked! * 0.999, `ausgezahlt ${paid}, vorher gesperrt angezeigt ${viewA.rewardsLocked}`);
  const after = await balances(botA.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(newId, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  Positionswert ${(total / 10 ** dec1).toFixed(2)} USDC, davon Rest im Wallet ${(rest / 10 ** dec1).toFixed(4)} USDC`);
  assert.ok(rest / total < 0.01, 'Rest unter 1 %');
  ok(`A: entstaken, abziehen, tauschen, neu anlegen, staken: #${id} -> #${newId}, Rest unter 1 %`);
  ok('A: fremdes Guthaben unangetastet, AERO ausgezahlt, Lock-Datei entfernt, sauberes Beenden');
}

// ================================================================== B: unstaked, price falls, crashes
console.log('\n=== B: ungestakte Position, Preis fällt, zwei Abstürze mitten im Rebalance ===');
const stateB = join(WORK, 'b.json');
const base = Math.floor((await tick()) / 100) * 100;
const firstB = await mintPosition(botB, base - 300, base + 300, amounts('2', '6000'));
const foreignB = await balances(botB.address);
{
  // trading fees for the position: trades back and forth while it is in range
  for (let i = 0; i < 3; i++) {
    await moveTo(base + 250);
    await moveTo(base - 250);
  }
  await moveTo(base - 300 - 400);
  const extra = { ZUSTAND_DATEI: stateB, POSITION_ID: firstB.toString(), RANGE_BREITE_PROZENT: '10' };
  const lines: string[] = [];

  // 1) crash after signing the withdrawal, before it reached the node
  const run1 = await inProcessBot('B1', KEYS[4]!, extra, lines, {
    store: new FreezingStore(stateB, (s) => s.rebalance?.pendingTx?.kind === 'withdraw'),
    blockBroadcast: true,
    // the run waits for the transaction and sends it again with higher fees: that save is where the process died
    speedUpMs: 2000,
  });
  await run1.tick();
  assert.equal(readState(stateB).rebalance?.pendingTx?.kind, 'withdraw');
  assert.ok((await positionOf(firstB)).liquidity > 0n);
  ok('B: Absturz zwischen Signieren und Senden: signierte Transaktion steht im Zustand');

  // 2) restart, this time the process dies right after the swap was sent
  const run2 = await inProcessBot('B2', KEYS[4]!, extra, lines, {
    store: new FreezingStore(stateB, (s) => s.rebalance?.pendingTx?.kind === 'swap'),
  });
  await run2.tick();
  let state = readState(stateB);
  assert.equal((await positionOf(firstB)).liquidity, 0n, 'Abzug muss nach dem Neustart erfolgt sein');
  assert.equal(state.rebalance?.pendingTx?.kind, 'swap');
  assert.equal((await provider.getTransactionReceipt(state.rebalance!.pendingTx!.hash))?.status, 1);
  ok('B: Neustart sendet die gespeicherte Transaktion; Absturz direkt nach dem Swap');

  // another wallet must not take over the open rebalance (app: key entered again after the vault was lost)
  await assert.rejects(inProcessBot('B-fremd', KEYS[5]!, extra, lines), /Rebalance offen, der zu Wallet 0x[0-9a-fA-F]{40} gehört/);
  assert.equal(readState(stateB).rebalance?.pendingTx?.kind, 'swap', 'Zustand unverändert');
  assert.equal(readState(stateB).account, botB.address);
  assert.equal(readState(stateB).chainId, '8453');
  ok('B: eine andere Wallet übernimmt den offenen Rebalance nicht');

  // 3) restart, must pick up the swap result and finish
  const run3 = await inProcessBot('B3', KEYS[4]!, extra, lines);
  await run3.tick();
  state = readState(stateB);
  assert.equal(state.rebalance, undefined);
  assert.equal(state.history.length, 1);
  const newId = BigInt(state.tokenId!);
  assert.equal(getAddress(await d.npm.ownerOf(newId)), botB.address);
  const p = await positionOf(newId);
  const now = await tick();
  assert.ok(p.tickLower <= now && now < p.tickUpper);
  // RANGE_BREITE_PROZENT=10: 10 % below to 10 % above the price at the rebalance (rounded to the tick spacing)
  const percent = symmetricPercent(p.tickLower, p.tickUpper);
  assert.ok(Math.abs(percent - 10) < 0.6, `±10 % aus RANGE_BREITE_PROZENT, ist ±${percent.toFixed(2)} %`);
  const after = await balances(botB.address);
  assert.equal(after[0] - foreignB[0], BigInt(state.leftover0));
  assert.equal(after[1] - foreignB[1], BigInt(state.leftover1));
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  assert.ok(rest / (await value(newId, BigInt(state.leftover0), BigInt(state.leftover1))) < 0.01);
  assert.ok(!lines.some((line) => line.includes('Quoter nicht verfügbar')));
  ok(`B: nach zwei Abstürzen korrekt fertig: #${firstB} -> #${newId} (±10 %), Buchhaltung stimmt`);
}

// ================================================================== C: lost transaction
console.log('\n=== C: signierte Transaktion geht verloren (Nonce anderweitig benutzt) ===');
{
  let state = readState(stateB);
  const id = BigInt(state.tokenId!);
  await moveTo((await positionOf(id)).tickUpper + 200);
  const extra = { ZUSTAND_DATEI: stateB, RANGE_BREITE_PROZENT: '10' };
  const lines: string[] = [];
  const run1 = await inProcessBot('C1', KEYS[4]!, extra, lines, {
    store: new FreezingStore(stateB, (s) => s.rebalance?.pendingTx?.kind === 'withdraw'),
    blockBroadcast: true,
    speedUpMs: 2000,
  });
  await run1.tick();
  const lost = readState(stateB).rebalance!.pendingTx!;
  // something else is sent from the wallet with the same nonce
  await (await botB.sendTransaction({ to: botB.address, value: 0n, nonce: lost.nonce })).wait();
  const run2 = await inProcessBot('C2', KEYS[4]!, extra, lines);
  const started = Date.now();
  await run2.tick();
  // a lagging node looks the same for a moment: the step is sent again only when it still looks so a minute later
  // (the run waits for that minute itself, the next check could come late)
  const waited = lines.findIndex((line) => line.includes('Ich prüfe in einer Minute noch einmal'));
  const resent = lines.findIndex((line) => line.includes('nicht ausgeführt'));
  assert.ok(waited >= 0 && waited < resent, 'erst geprüft, dann neu gesendet');
  assert.ok(Date.now() - started >= 60_000, 'neu gesendet erst nach einer Minute');
  state = readState(stateB);
  assert.equal(state.rebalance, undefined);
  assert.equal(state.history.length, 2);
  assert.ok(lines.some((line) => line.includes('nicht ausgeführt')));
  const p = await positionOf(BigInt(state.tokenId!));
  const now = await tick();
  assert.ok(p.tickLower <= now && now < p.tickUpper);
  const after = await balances(botB.address);
  assert.equal(after[0] - foreignB[0], BigInt(state.leftover0), 'Reste korrekt übernommen (token0)');
  assert.equal(after[1] - foreignB[1], BigInt(state.leftover1), 'Reste korrekt übernommen (token1)');
  ok(`C: verlorene Transaktion erst nach einer Minute neu gesendet, im selben Durchlauf: #${id} -> #${state.tokenId}, Reste mitverwendet`);
}

// ================================================================== D: status check
console.log('\n=== D: Statusabfrage (npm run status) ===');
{
  await moveTo((await positionOf(BigInt(readState(stateB).tokenId!))).tickLower - 200);
  const before = statSync(stateB).mtimeMs;
  const run = await runCli('D-status', ['--einmal'], { ZUSTAND_DATEI: stateB, PRIVATE_KEY: KEYS[4]! });
  assert.equal(run.code, 0);
  assert.ok(run.output.includes('TESTMODUS') && run.output.includes('Liquidität abziehen'));
  assert.equal(statSync(stateB).mtimeMs, before, 'Statusabfrage darf die Zustandsdatei nicht schreiben');
  ok('D: Statusabfrage zeigt den Plan, sendet nichts, Zustandsdatei unverändert');
}

// ================================================================== F: compound, unstaked position
console.log('\n=== F: Compound einer ungestakten Position (Gebühren wieder einzahlen) ===');
{
  const id = BigInt(readState(stateB).tokenId!);
  const before = await positionOf(id);
  const mid = Math.round((before.tickLower + before.tickUpper) / 2);
  // trading fees inside the range
  for (let i = 0; i < 3; i++) {
    await moveTo(mid + 400);
    await moveTo(mid - 400);
  }
  await moveTo(mid);
  // what the pool owes the position now is what "Verdient" must grow by
  const owed = await (d.npm.connect(botB) as Contract).collect!.staticCall({ tokenId: id, recipient: botB.address, amount0Max: 2n ** 128n - 1n, amount1Max: 2n ** 128n - 1n });
  const owedValue = (await value(undefined, owed[0], owed[1])) / 10 ** dec1;
  const earnedBefore = readState(stateB).stats?.earn;
  const lines: string[] = [];
  const bot = await inProcessBot('F', KEYS[4]!, { ZUSTAND_DATEI: stateB, RANGE_BREITE_PROZENT: '10' }, lines);
  bot.requestCompound();
  await bot.tick();
  const state = readState(stateB);
  assert.equal(state.rebalance, undefined, 'Compound muss in einem Durchlauf fertig sein');
  assert.equal(state.tokenId, id.toString(), 'Compound behält die Position');
  assert.equal(state.history.at(-1)?.kind, 'compound');
  const after = await positionOf(id);
  assert.ok(after.liquidity > before.liquidity, 'Liquidität muss gestiegen sein');
  assert.equal(after.tickLower, before.tickLower, 'Range bleibt (unten)');
  assert.equal(after.tickUpper, before.tickUpper, 'Range bleibt (oben)');
  const wallet = await balances(botB.address);
  assert.equal(wallet[0] - foreignB[0], BigInt(state.leftover0), 'Reste stimmen (token0)');
  assert.equal(wallet[1] - foreignB[1], BigInt(state.leftover1), 'Reste stimmen (token1)');
  // the record: the fees it earned, the compound's swap and gas as costs, nothing counted twice after the collect
  await bot.tick();
  const stats = readState(stateB).stats!;
  assert.ok(stats.earn && earnedBefore, `Verdienst aufgezeichnet (${JSON.stringify(stats.earn)})`);
  // what was open at the last look before is booked already; if that look was at the position before this one (the
  // rebalance took its fees), nothing of this one is
  const open = earnedBefore.open.id === stats.earn.open.id ? earnedBefore.open : { fees0: 0, fees1: 0 };
  const booked = (await value(undefined, BigInt(Math.round(open.fees0 * 10 ** (24 - dec1))), BigInt(Math.round(open.fees1 * 10 ** dec1)))) / 10 ** dec1;
  const fees = stats.earn.fees - earnedBefore.fees + booked;
  console.log(`  verdient ${fees.toFixed(4)} ${stats.unit}, dem Pool nach ${owedValue.toFixed(4)}, Tauschkosten ${stats.earn.swaps.toFixed(4)}`);
  assert.ok(Math.abs(fees - owedValue) < owedValue * 0.02, `Verdienst ${fees} gegen ${owedValue}`);
  assert.ok(stats.earn.swaps >= 0 && stats.earn.swaps < owedValue, `Tauschkosten ${stats.earn.swaps}`);
  const share = readState(stateB).swapShare;
  assert.ok(share !== undefined && share > 0 && share < 0.02, `Anteil der Tauschkosten ${share}`);
  ok(`F: Gebühren eingesammelt, getauscht und in #${id} eingezahlt (Liquidität +${((Number(after.liquidity) / Number(before.liquidity) - 1) * 100).toFixed(3)} %)`);
  // out of range again for the next scenario
  await moveTo(after.tickLower - 200);
}

// ================================================================== E: position emptied by hand
console.log('\n=== E: Position wird während des Rebalance von Hand aufgelöst ===');
{
  const id = BigInt(readState(stateB).tokenId!);
  const extra = { ZUSTAND_DATEI: stateB, RANGE_BREITE_PROZENT: '10' };
  const lines: string[] = [];
  const run1 = await inProcessBot('E1', KEYS[4]!, extra, lines, {
    store: new FreezingStore(stateB, (s) => s.rebalance?.pendingTx?.kind === 'withdraw'),
    blockBroadcast: true,
    speedUpMs: 2000,
  });
  await run1.tick();
  const nonce = readState(stateB).rebalance!.pendingTx!.nonce;
  // the user empties the position on the website (same wallet, so the nonce of the stored transaction)
  const npm = d.npm.connect(botB) as Contract;
  const calls = [
    npm.interface.encodeFunctionData('decreaseLiquidity', [
      { tokenId: id, liquidity: (await positionOf(id)).liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n },
    ]),
    npm.interface.encodeFunctionData('collect', [
      { tokenId: id, recipient: botB.address, amount0Max: 2n ** 128n - 1n, amount1Max: 2n ** 128n - 1n },
    ]),
  ];
  await (await npm.multicall(calls, { nonce })).wait();
  const wallet = await balances(botB.address);
  const run2 = await inProcessBot('E2', KEYS[4]!, extra, lines);
  // the stored withdrawal never went out and its nonce is used: after a minute (in this run) the step is looked at
  // again, and the position is empty
  await run2.tick();
  const state = readState(stateB);
  assert.equal(state.rebalance, undefined, 'Rebalance muss abgebrochen sein');
  assert.equal(state.tokenId, id.toString());
  assert.deepEqual(await balances(botB.address), wallet, 'Bot darf die Tokens nicht anfassen');
  assert.ok(lines.some((line) => line.includes('von Hand aufgelöst')));
  ok('E: von Hand geleerte Position erkannt, Rebalance abgebrochen, Wallet nicht angefasst');
}

// ================================================================== G, H, I: position leaves the wallet midway
console.log('\n=== G/H/I: Position verlässt mitten im Vorgang das Wallet ===');
const botC = new TestWallet(KEYS[5]!, provider);
await (await d.weth.mint(botC.address, weth('10'))).wait();
await (await d.usdc.mint(botC.address, usdc('50000'))).wait();
const centerC = Math.floor((await tick()) / 100) * 100;
const positionG = await mintPosition(botC, centerC - 1000, centerC + 1000, amounts('1', '3000'));
const positionH = await mintPosition(botC, centerC - 1000, centerC + 1000, amounts('1', '3000'));
const positionI = await mintPosition(botC, centerC - 1000, centerC + 1000, amounts('1', '3000'));
// trading fees for G and H
for (let i = 0; i < 2; i++) {
  await moveTo(centerC + 400);
  await moveTo(centerC - 400);
}
await moveTo(centerC + 50);

/** Empties a position completely and closes it (burn), as one can do on the website. */
async function closeByHand(id: bigint): Promise<void> {
  const npm = d.npm.connect(botC) as Contract;
  const calls: string[] = [];
  const liquidity = (await positionOf(id)).liquidity;
  if (liquidity > 0n) {
    calls.push(
      npm.interface.encodeFunctionData('decreaseLiquidity', [
        { tokenId: id, liquidity, amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n },
      ]),
    );
  }
  calls.push(
    npm.interface.encodeFunctionData('collect', [
      { tokenId: id, recipient: botC.address, amount0Max: 2n ** 128n - 1n, amount1Max: 2n ** 128n - 1n },
    ]),
  );
  calls.push(npm.interface.encodeFunctionData('burn', [id]));
  await (await npm.multicall(calls)).wait();
}

{
  // G: sent to another wallet right after the bot collected the fees
  const stateG = join(WORK, 'g.json');
  const lines: string[] = [];
  const liquidity = (await positionOf(positionG)).liquidity;
  const foreign = await balances(botC.address);
  const bot = await inProcessBot('G', KEYS[5]!, { ZUSTAND_DATEI: stateG, POSITION_ID: positionG.toString() }, lines, {
    afterBroadcast: async () => {
      assert.equal(readState(stateG).rebalance?.pendingTx?.kind, 'collect');
      await (await (d.npm.connect(botC) as Contract).transferFrom(botC.address, trader.address, positionG)).wait();
    },
  });
  bot.requestCompound();
  await bot.tick();
  const state = readState(stateG);
  assert.equal(state.rebalance, undefined, 'Compound muss abgebrochen sein');
  assert.ok(lines.some((line) => line.includes(`sie gehört jetzt ${trader.address}`)));
  assert.equal((await positionOf(positionG)).liquidity, liquidity, 'nichts in die fremde Position eingezahlt');
  const after = await balances(botC.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'eingesammelte Gebühren bleiben als Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'eingesammelte Gebühren bleiben als Rest (token1)');
  assert.ok(BigInt(state.leftover0) + BigInt(state.leftover1) > 0n);
  await bot.tick();
  assert.ok(lines.some((line) => line.includes('gehört nicht mehr zur Wallet')));
  assert.equal(readState(stateG).rebalance, undefined);
  // the other wallet stakes it: in the gauge, but not for this wallet; even a manual rebalance must not start
  await (await (d.npm.connect(trader) as Contract).approve(gaugeAddress, positionG)).wait();
  await (await (gauge.connect(trader) as Contract).deposit(positionG)).wait();
  assert.ok(await gauge.stakedContains(trader.address, positionG));
  const before = lines.length;
  bot.requestRebalance();
  await bot.tick();
  assert.equal(readState(stateG).rebalance, undefined, 'kein Rebalance für eine fremd gestakte Position');
  assert.ok(!lines.slice(before).some((line) => line.includes('Starte')));
  ok('G: Position mitten im Compound weggeschickt: abgebrochen, nichts in die fremde Position eingezahlt');
  ok('G: danach (auch für die andere Wallet gestakt) fasst der Bot sie nicht mehr an');
}

{
  // H: emptied and closed on the website right after the bot collected the fees
  const stateH = join(WORK, 'h.json');
  const lines: string[] = [];
  const bot = await inProcessBot('H', KEYS[5]!, { ZUSTAND_DATEI: stateH, POSITION_ID: positionH.toString() }, lines, {
    afterBroadcast: async () => {
      assert.equal(readState(stateH).rebalance?.pendingTx?.kind, 'collect');
      await closeByHand(positionH);
    },
  });
  bot.requestCompound();
  await bot.tick();
  assert.equal(readState(stateH).rebalance, undefined, 'Compound muss abgebrochen sein');
  assert.ok(lines.some((line) => line.includes(`Position #${positionH} gibt es nicht mehr`)));
  await assert.rejects(bot.tick(), /gibt es im Aero-Position-Manager auf Base nicht \(mehr\)/);
  ok('H: Position mitten im Compound auf der Website aufgelöst: abgebrochen, danach klare Meldung');
}

{
  // I: the rebalance withdrew the old position, the process died, then the empty position was closed by hand
  const stateI = join(WORK, 'i.json');
  const lines: string[] = [];
  const extra = { ZUSTAND_DATEI: stateI, POSITION_ID: positionI.toString() };
  await moveTo(centerC + 1000 + 300);
  const run1 = await inProcessBot('I1', KEYS[5]!, extra, lines, {
    store: new FreezingStore(stateI, (s) => s.rebalance?.pendingTx?.kind === 'withdraw'),
  });
  await run1.tick();
  assert.equal(readState(stateI).rebalance?.pendingTx?.kind, 'withdraw');
  assert.equal((await positionOf(positionI)).liquidity, 0n, 'Abzug ist durch');
  await closeByHand(positionI);
  const run2 = await inProcessBot('I2', KEYS[5]!, extra, lines);
  await run2.tick();
  const state = readState(stateI);
  assert.equal(state.rebalance, undefined, 'Rebalance muss fertig sein');
  assert.equal(state.history.length, 1);
  const newId = BigInt(state.tokenId!);
  assert.notEqual(newId, positionI);
  assert.equal(getAddress(await d.npm.ownerOf(newId)), botC.address);
  const p = await positionOf(newId);
  const now = await tick();
  assert.ok(p.liquidity > 0n && p.tickLower <= now && now < p.tickUpper, 'neue Position im Bereich');
  assert.ok(lines.some((line) => line.includes(`Position #${positionI} gibt es nicht mehr`)));
  // right after the rebalance the bot shows the new position, not the old one until the next check
  const view = run2.status().position;
  assert.equal(view?.tokenId, newId.toString(), 'Ansicht zeigt sofort die neue Position');
  assert.equal(view?.inRange, true);
  assert.equal(view?.range.tickLower, Number(p.tickLower));
  ok(`I: alte Position nach dem Abziehen von Hand geschlossen: Rebalance läuft trotzdem fertig (#${positionI} -> #${newId}), Ansicht sofort neu`);
}

// ================================================================== S: stake switch of the app
console.log('\n=== S: Schalter Staken (AERO-Rewards) / Entstaken (Gebühren) ===');
{
  const botS = new TestWallet(KEYS[6]!, provider);
  await (await d.weth.mint(botS.address, weth('10'))).wait();
  await (await d.usdc.mint(botS.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botS, base - 1000, base + 1000, amounts('1', '3000'));
  const stateS = join(WORK, 's.json');
  const lines: string[] = [];
  const extra = { ZUSTAND_DATEI: stateS, POSITION_ID: id.toString() };

  // observe mode: only a preview
  const preview = await inProcessBot('S0', KEYS[6]!, { ...extra, TESTMODUS: 'ja' }, lines);
  preview.requestStake(true);
  await preview.tick();
  assert.equal(getAddress(await d.npm.ownerOf(id)), botS.address, 'Vorschau sendet nichts');
  assert.ok(lines.some((line) => line.includes('würde ich jetzt staken')));

  const bot = await inProcessBot('S', KEYS[6]!, extra, lines);
  await bot.tick();
  const before = await positionOf(id);
  bot.requestStake(true);
  assert.equal(bot.status().stakeRequested, true);
  await bot.tick();
  let state = readState(stateS);
  assert.equal(state.rebalance, undefined, 'Staken muss in einem Durchlauf fertig sein');
  assert.equal(state.tokenId, id.toString(), 'Staken behält die Position');
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'Position liegt im Gauge');
  assert.ok(await gauge.stakedContains(botS.address, id));
  assert.equal(state.history.at(-1)?.staking, 'gestaked');
  assert.equal(bot.status().position?.staked, true, 'Ansicht zeigt sofort gestakt');
  assert.equal(bot.status().stakeRequested, undefined);
  assert.ok((await positionOf(id)).liquidity >= before.liquidity);
  assert.ok(lines.some((line) => line.includes('ist gestakt und verdient jetzt AERO-Rewards')));
  ok(`S: Position #${id} per Schalter gestakt (Gebühren eingezahlt), Ansicht sofort aktuell`);

  await mine(1, 3600); // AERO emissions accrue
  await mine(35); // past the minimum stake time of 30 blocks
  const staked = await positionOf(id);
  const aeroBefore: bigint = await d.aero.balanceOf(botS.address);
  bot.requestStake(false);
  await bot.tick();
  state = readState(stateS);
  assert.equal(state.rebalance, undefined, 'Entstaken muss in einem Durchlauf fertig sein');
  assert.equal(getAddress(await d.npm.ownerOf(id)), botS.address, 'Position wieder im Wallet');
  assert.ok(!(await gauge.stakedContains(botS.address, id)));
  assert.equal(state.history.at(-1)?.staking, 'entstaked');
  assert.equal(bot.status().position?.staked, false, 'Ansicht zeigt sofort entstakt');
  const after = await positionOf(id);
  const aeroAfter: bigint = await d.aero.balanceOf(botS.address);
  assert.ok(after.liquidity >= staked.liquidity);
  assert.ok(after.liquidity > staked.liquidity || aeroAfter > aeroBefore, 'AERO eingezahlt oder im Wallet');
  assert.ok(lines.some((line) => line.includes('ist entstakt und verdient jetzt Handelsgebühren')));
  ok(`S: per Schalter entstakt, AERO-Rewards ausgezahlt (${aeroAfter > aeroBefore ? 'im Wallet' : 'eingezahlt'})`);

  // with a fixed setting the next rebalance keeps the choice; "auto" follows the position
  await moveTo(base + 1000 + 300);
  await bot.tick();
  state = readState(stateS);
  assert.equal(state.history.length, 3, 'Rebalance nach dem Wechsel');
  const newId = BigInt(state.tokenId!);
  assert.equal(getAddress(await d.npm.ownerOf(newId)), botS.address, 'neue Position bleibt ungestakt (auto)');
  ok(`S: Rebalance danach behält die Wahl (#${id} -> #${newId} ungestakt)`);
}

// ================================================================== T: very narrow stable range
console.log('\n=== T: Stable-Pool mit ±0,035 %: was nicht passt, wird nachgelegt ===');
{
  const eurc = await deploy(d.deployer, 'Mocks', ['Euro Coin', 'EURC', 6], {}, 'TestToken');
  const usdt = await deploy(d.deployer, 'Mocks', ['Tether USD', 'USDT', 6], {}, 'TestToken');
  const stable = await createPool(d, eurc, usdt, 1, 1.0748);
  const s0 = stable.token0;
  const s1 = stable.token1;
  const [s0Address, s1Address] = [await s0.getAddress(), await s1.getAddress()];
  const stablePool = stable.pool;
  const stableTick = async () => Number((await stablePool.slot0()).tick);
  const botT = new TestWallet(KEYS[7]!, provider);
  for (const wallet of [lp, trader, botT]) {
    await (await eurc.mint(wallet.address, usdc(wallet === botT ? '100' : '1000000'))).wait();
    await (await usdt.mint(wallet.address, usdc(wallet === botT ? '100' : '1000000'))).wait();
    for (const token of [s0, s1]) {
      await approveMax(token, wallet, npmAddress);
      await approveMax(token, wallet, routerAddress);
    }
  }
  const mintStable = async (signer: Wallet, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint) => {
    const receipt = await (
      await (d.npm.connect(signer) as Contract).mint({
        token0: s0Address,
        token1: s1Address,
        tickSpacing: 1,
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
  };
  /** Moves the stable pool to `target` (or as far as a small trade gets it). */
  const moveStable = async (target: number, amount = '100000') => {
    const current = await stableTick();
    if (current === target) return;
    const zeroForOne = target < current;
    const params = {
      tokenIn: zeroForOne ? s0Address : s1Address,
      tokenOut: zeroForOne ? s1Address : s0Address,
      tickSpacing: 1,
      recipient: trader.address,
      deadline: 2n ** 40n,
      amountIn: usdc(amount),
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: sqrtAtTick(zeroForOne ? target : target + 1) - (zeroForOne ? 0n : 1n),
    };
    await (await (d.router.connect(trader) as Contract).exactInputSingle(params)).wait();
  };
  const center = await stableTick();
  // a thin market around the price, so that every swap moves it
  await mintStable(lp, center - 30, center + 30, usdc('400'), usdc('400'));
  const idT = await mintStable(botT, center - 3, center + 4, usdc('3'), usdc('3'));
  const stateT = join(WORK, 't.json');
  const lines: string[] = [];
  const extra = { ZUSTAND_DATEI: stateT, POSITION_ID: idT.toString(), STAKEN: 'nein' };
  const watcher = await inProcessBot('T0', KEYS[7]!, { ...extra, TESTMODUS: 'ja' }, lines);
  await watcher.tick();
  await moveStable(center + 6);
  assert.ok((await stableTick()) >= center + 4, 'Preis über dem Bereich');

  // another trader moves the price inside the new range right after the bot's swap: the mint takes only a part
  let traded = false;
  const bot = await inProcessBot('T', KEYS[7]!, extra, lines, {
    everyBroadcast: async () => {
      if (traded || readState(stateT).rebalance?.pendingTx?.kind !== 'swap') return;
      traded = true;
      const rb = readState(stateT).rebalance!;
      await moveStable(rb.tickLower! + 1, '50');
    },
  });
  await bot.tick();
  const state = readState(stateT);
  assert.ok(traded, 'fremder Trade zwischen Swap und Anlegen');
  assert.equal(state.rebalance, undefined, 'Rebalance muss fertig sein');
  const newT = BigInt(state.tokenId!);
  assert.notEqual(newT, idT);
  assert.ok(lines.some((line) => line.includes('werden passend getauscht und nachgelegt')), 'Rest wird nachgelegt');
  // the top-up pays into the new position: exactly one new position, nothing else of the bot's in the wallet
  const minted = lines.filter((line) => /^Neue Position #\d+:/.test(line));
  assert.equal(minted.length, 1, `genau eine neue Position, nicht: ${minted.join(' | ')}`);
  assert.ok(lines.some((line) => line.startsWith(`In Position #${newT} einzahlen`)), 'Nachlegen per Einzahlen');
  assert.equal(await d.npm.balanceOf(botT.address), 2n, 'alte (leere) und neue Position, keine weitere');
  const shareOfRest = async (id: bigint, rest0: bigint, rest1: bigint) => {
    const p = await d.npm.positions(id);
    const sp = Number((await stablePool.slot0()).sqrtPriceX96) / 2 ** 96;
    const sa = Math.sqrt(1.0001 ** Number(p.tickLower));
    const sb = Math.sqrt(1.0001 ** Number(p.tickUpper));
    const sc = Math.min(Math.max(sp, sa), sb);
    const held = (Number(p.liquidity) * (sb - sc)) / (sc * sb) * sp * sp + Number(p.liquidity) * (sc - sa);
    const rest = Number(rest0) * sp * sp + Number(rest1);
    return rest / (held + rest);
  };
  const share = await shareOfRest(newT, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  Rest im Wallet nach dem Rebalance: ${(share * 100).toFixed(2)} % des Werts`);
  assert.ok(share < 0.02, `Rest muss unter 2 % liegen, ist ${(share * 100).toFixed(2)} %`);
  ok(`T: ±0,035 %-Range, fremder Trade zwischen Swap und Anlegen: Rest nachgelegt (#${idT} -> #${newT}, Rest ${(share * 100).toFixed(2)} %)`);

  // leftovers lying in the wallet (as after older versions) go into the position without a rebalance
  const saved = readState(stateT);
  saved.leftover0 = (BigInt(saved.leftover0) + usdc('2')).toString();
  saved.leftover1 = (BigInt(saved.leftover1) + usdc('1')).toString();
  writeFileSync(stateT, JSON.stringify(saved, null, 2));
  const before = await d.npm.positions(newT);
  const again = await inProcessBot('T2', KEYS[7]!, { ...extra, AUTO_COMPOUND_STUNDEN: '0' }, lines);
  await again.tick();
  const after = readState(stateT);
  assert.equal(after.rebalance, undefined);
  assert.equal(after.tokenId, newT.toString(), 'gleiche Position');
  assert.ok((await d.npm.positions(newT)).liquidity > before.liquidity, 'Rest eingezahlt');
  const share2 = await shareOfRest(newT, BigInt(after.leftover0), BigInt(after.leftover1));
  assert.ok(share2 < 0.03, `Rest muss unter 3 % liegen, ist ${(share2 * 100).toFixed(2)} %`);
  ok(`T: Rest im Wallet ohne Rebalance eingezahlt (auch mit Auto-Compound aus), danach ${(share2 * 100).toFixed(2)} %`);
}

// ================================================================== L: RPC node that lags behind
console.log('\n=== L: gestakte Position, das RPC liefert nach jeder Transaktion kurz den alten Stand ===');
{
  // a fresh wallet: the eight test keys are all in use
  const botL = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botL.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botL.address, weth('10'))).wait();
  await (await d.usdc.mint(botL.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botL, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botL) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botL) as Contract).deposit(id)).wait();
  const foreign = await balances(botL.address);
  await mine(1, 3600); // AERO emissions accrue
  await mine(35); // past the minimum stake time
  await moveTo(base - 500 - 300);

  const stateL = join(WORK, 'l.json');
  const lines: string[] = [];
  let lagging: CrashProvider | undefined;
  const bot = await inProcessBot('L', botL.privateKey, { ZUSTAND_DATEI: stateL, POSITION_ID: id.toString() }, lines, {
    lagMs: 2500,
    onProvider: (p) => (lagging = p),
  });
  await bot.tick();
  const state = readState(stateL);
  assert.ok(lagging!.staleAnswers > 0, 'der Test muss alte Antworten geliefert haben');
  assert.equal(state.rebalance, undefined, 'Rebalance muss in einem Durchlauf fertig sein');
  assert.equal(state.history.length, 1);
  assert.ok(!lines.some((line) => /von Hand|abgebrochen|angehalten|pausiert/.test(line)), 'kein Abbruch, keine Pause');
  const newId = BigInt(state.tokenId!);
  assert.equal((await positionOf(id)).liquidity, 0n, 'alte Position muss leer sein');
  assert.equal(getAddress(await d.npm.ownerOf(newId)), gaugeAddress, 'neue Position muss gestakt sein');
  assert.ok(await gauge.stakedContains(botL.address, newId));
  const after = await balances(botL.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(newId, BigInt(state.leftover0), BigInt(state.leftover1));
  console.log(`  ${lagging!.staleAnswers} alte Antworten des RPC, Rest im Wallet ${((rest / total) * 100).toFixed(3)} % des Werts`);
  assert.ok(rest / total < 0.01, 'Rest unter 1 % (volle Summe eingezahlt)');
  ok(`L: nachhinkendes RPC: entstaken, abziehen, tauschen, anlegen, staken in einem Durchlauf (#${id} -> #${newId})`);
}

// ================================================================== W: a swap waits for its block (busy chain)
console.log('\n=== W: volle Chain: der Tausch mit minimaler Priority-Fee kommt nicht in einen Block ===');
{
  const botW = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botW.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botW.address, weth('10'))).wait();
  await (await d.usdc.mint(botW.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botW, base - 500, base + 500, amounts('1', '3000'));
  const foreign = await balances(botW.address);
  await moveTo(base + 500 + 300);

  const stateW = join(WORK, 'w.json');
  const lines: string[] = [];
  let busy: CrashProvider | undefined;
  const bot = await inProcessBot('W', botW.privateKey, { ZUSTAND_DATEI: stateW, POSITION_ID: id.toString() }, lines, {
    // the swap goes out with 1 wei priority fee, the other steps with the node's usual one
    onProvider: (p) => {
      busy = p;
      p.minTip = 1000n;
    },
    speedUpMs: 3000,
  });
  const started = Date.now();
  await bot.tick();
  const seconds = (Date.now() - started) / 1000;
  const state = readState(stateW);
  assert.ok(busy!.held.length >= 1, 'der Tausch mit minimaler Fee muss liegengeblieben sein');
  for (const hash of busy!.held) assert.equal(await provider.getTransactionReceipt(hash), null);
  assert.equal(state.rebalance, undefined, 'Rebalance muss im selben Durchlauf fertig sein');
  assert.equal(state.history.length, 1);
  assert.ok(lines.some((line) => /mit höherer Gebühr neu gesendet/.test(line)), 'neu gesendet mit höherer Gebühr');
  assert.ok(!lines.some((line) => /abgebrochen|angehalten|pausiert|hängt seit/.test(line)), 'kein Abbruch, keine Pause');
  const newId = BigInt(state.tokenId!);
  assert.equal((await positionOf(id)).liquidity, 0n, 'alte Position muss leer sein');
  assert.ok((await positionOf(newId)).liquidity > 0n);
  const after = await balances(botW.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  const rest = await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1));
  const total = await value(newId, BigInt(state.leftover0), BigInt(state.leftover1));
  assert.ok(rest / total < 0.01, 'Rest unter 1 % (volle Summe eingezahlt)');
  ok(`W: Tausch blieb mit minimaler Fee liegen, nach 3 s mit höherer Gebühr neu gesendet, Rebalance in einem Durchlauf (${seconds.toFixed(0)} s, #${id} -> #${newId})`);
}

// ================================================================== X: exit (close the position)
console.log('\n=== X: Position auflösen: gestakt, alles in USDC; ungestakt, beide Token behalten ===');
{
  const botX = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botX.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botX.address, weth('10'))).wait();
  await (await d.usdc.mint(botX.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botX, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botX) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botX) as Contract).deposit(id)).wait();
  await mine(1, 3600); // AERO emissions accrue
  await mine(35); // past the minimum stake time
  const stateX = join(WORK, 'x.json');
  const lines: string[] = [];
  // the observe mode: an exit asked for runs all the same (the user or a protection bot decided)
  const bot = await inProcessBot('X', botX.privateKey, { ZUSTAND_DATEI: stateX, POSITION_ID: id.toString(), TESTMODUS: 'ja' }, lines);
  await bot.tick();
  const sp = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
  const worth = await value(id, 0n, 0n);
  const before = await balances(botX.address);
  const aeroBefore: bigint = await d.aero.balanceOf(botX.address);
  const usdcAddress = await d.usdc.getAddress();
  bot.requestExit(usdcAddress, 'Test');
  assert.equal(bot.status().exitRequested, true);
  assert.throws(() => bot.requestCompound(), /aufgelöst/, 'nichts anderes, solange das Auflösen offen ist');
  await bot.tick();
  const state = readState(stateX);
  assert.equal(state.rebalance, undefined, 'Auflösen muss in einem Durchlauf fertig sein');
  assert.ok(state.exited, 'als aufgelöst gespeichert');
  assert.equal(state.history.at(-1)?.kind, 'exit');
  assert.equal(state.leftover0, '0');
  assert.equal(state.leftover1, '0');
  assert.equal((await positionOf(id)).liquidity, 0n, 'Position muss leer sein');
  assert.equal(getAddress(await d.npm.ownerOf(id)), botX.address, 'NFT zurück im Wallet');
  assert.ok(!(await gauge.stakedContains(botX.address, id)), 'nicht mehr im Gauge');
  const after = await balances(botX.address);
  const wethIndex = isWethToken0 ? 0 : 1;
  const usdcIndex = 1 - wethIndex;
  assert.ok(after[wethIndex] <= before[wethIndex], 'kein WETH dazu: alles in USDC getauscht');
  const gained = [after[0] - before[0], after[1] - before[1]];
  const gainedValue = Number(gained[0]!) * sp * sp + Number(gained[1]!);
  console.log(`  Wert der Position ${(worth / 10 ** dec1).toFixed(4)}, im Wallet dazu ${(gainedValue / 10 ** dec1).toFixed(4)} (Einheit token1)`);
  assert.ok(after[usdcIndex] > before[usdcIndex], 'USDC dazu');
  assert.ok(gainedValue / worth > 0.98, `mindestens 98 % des Werts im Wallet, sind ${((gainedValue / worth) * 100).toFixed(2)} %`);
  assert.ok(lines.some((line) => line.includes('ist aufgelöst')), 'Meldung „aufgelöst“');
  const aeroAfter: bigint = await d.aero.balanceOf(botX.address);
  assert.ok(aeroAfter >= aeroBefore, 'AERO ausgezahlt (oder getauscht)');
  await bot.tick();
  assert.ok(bot.status().exited, 'Status zeigt aufgelöst');
  assert.equal(bot.status().position?.empty, true);
  ok(`X: gestakte Position #${id} im Beobachten-Modus aufgelöst, alles in USDC (${((gainedValue / worth) * 100).toFixed(2)} % des Werts)`);

  // unstaked, both tokens kept
  const id2 = await mintPosition(botX, base - 1000, base + 1000, amounts('1', '3000'));
  const stateX2 = join(WORK, 'x2.json');
  const bot2 = await inProcessBot('X2', botX.privateKey, { ZUSTAND_DATEI: stateX2, POSITION_ID: id2.toString() }, lines);
  await bot2.tick();
  const p2 = await positionOf(id2);
  const before2 = await balances(botX.address);
  bot2.requestExit(undefined);
  await bot2.tick();
  const state2 = readState(stateX2);
  assert.equal(state2.rebalance, undefined);
  assert.ok(state2.exited);
  assert.equal((await positionOf(id2)).liquidity, 0n);
  const after2 = await balances(botX.address);
  const sp2 = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
  const sa = Math.sqrt(1.0001 ** p2.tickLower);
  const sb = Math.sqrt(1.0001 ** p2.tickUpper);
  const expected0 = (Number(p2.liquidity) * (sb - sp2)) / (sp2 * sb);
  const expected1 = Number(p2.liquidity) * (sp2 - sa);
  const got0 = Number(after2[0] - before2[0]);
  const got1 = Number(after2[1] - before2[1]);
  assert.ok(Math.abs(got0 / expected0 - 1) < 0.001 && Math.abs(got1 / expected1 - 1) < 0.001, 'beide Token wie in der Position, ohne Tausch');
  // what the exit paid is kept for the pool switcher: exactly what came into the wallet
  const token0Address = await token0.getAddress();
  const token1Address = await token1.getAddress();
  const paidOf = (address: string) => BigInt(state2.exited?.paid?.find((token) => token.address.toLowerCase() === address.toLowerCase())?.amount ?? '0');
  assert.equal(paidOf(token0Address), after2[0] - before2[0], 'ausgezahlt token0 wie im Wallet');
  assert.equal(paidOf(token1Address), after2[1] - before2[1], 'ausgezahlt token1 wie im Wallet');
  ok(`X: ungestakte Position #${id2} aufgelöst, beide Token im Wallet (kein Tausch)`);
}

// ================================================================== P: change a position (claim, increase, decrease)
console.log('\n=== P: Erträge abholen, erhöhen und verringern: gestakt (im Beobachten-Modus) und ungestakt ===');
{
  const botP = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botP.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botP.address, weth('10'))).wait();
  await (await d.usdc.mint(botP.address, usdc('50000'))).wait();
  const wethIndex = isWethToken0 ? 0 : 1;
  const usdcIndex = 1 - wethIndex;
  const usdcAddress = await d.usdc.getAddress();
  const aeroAddress = await d.aero.getAddress();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botP, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botP) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botP) as Contract).deposit(id)).wait();
  await mine(1, 3600); // AERO emissions accrue, inside the minimum stake time (30 blocks)
  const stateP = join(WORK, 'p.json');
  const lines: string[] = [];
  const bot = await inProcessBot('P', botP.privateKey, { ZUSTAND_DATEI: stateP, POSITION_ID: id.toString(), TESTMODUS: 'ja' }, lines);
  await bot.tick();

  // P1: a claim inside the minimum stake time waits for its end (claiming then would forfeit the AERO)
  const liquidity1 = (await positionOf(id)).liquidity;
  bot.requestClaim();
  await bot.tick();
  assert.equal(bot.status().request?.kind, 'claim', 'Abholen wartet');
  assert.match(bot.status().request?.note ?? '', /Mindest-Stakezeit/);
  assert.equal(readState(stateP).rebalance, undefined, 'nichts gesendet');
  assert.throws(() => bot.requestDecrease(50), /wartet schon ein Abholen/, 'nur ein Auftrag zur Zeit');
  await mine(35);
  const aeroBefore: bigint = await d.aero.balanceOf(botP.address);
  const before1 = await balances(botP.address);
  await bot.tick();
  let state = readState(stateP);
  assert.equal(state.rebalance, undefined, 'Abholen in einem Durchlauf fertig');
  assert.equal(state.history.at(-1)?.kind, 'claim');
  assert.equal(bot.status().request, undefined);
  const aeroGot = ((await d.aero.balanceOf(botP.address)) as bigint) - aeroBefore;
  assert.ok(aeroGot > 0n, 'AERO im Wallet');
  assert.deepEqual(await balances(botP.address), before1, 'kein Tausch, keine Pool-Token');
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'bleibt gestakt');
  assert.ok(await gauge.stakedContains(botP.address, id));
  assert.equal((await positionOf(id)).liquidity, liquidity1, 'Liquidität unverändert');
  assert.equal(bot.takePayout(), undefined, 'ohne Ziel-Token nichts zu tauschen');
  ok(`P: gestakte Position #${id}: Abholen wartet auf die Mindest-Stakezeit, dann ${formatUnits(aeroGot, 18)} AERO über claimEmissions, bleibt gestakt`);

  // P2: increase with USDC only: out of the gauge, part swapped to WETH, paid in, back into the gauge
  const before2 = await balances(botP.address);
  const add = usdc('1000');
  bot.requestIncrease(usdcIndex === 0 ? add : 0n, usdcIndex === 1 ? add : 0n);
  await bot.tick();
  state = readState(stateP);
  assert.equal(state.rebalance, undefined, 'Erhöhen in einem Durchlauf fertig');
  assert.equal(state.history.at(-1)?.kind, 'increase');
  assert.equal(state.tokenId, id.toString(), 'dieselbe Position');
  const liquidity2 = (await positionOf(id)).liquidity;
  assert.ok(liquidity2 > liquidity1, 'mehr Liquidität');
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'wieder gestakt');
  const after2 = await balances(botP.address);
  const spent = before2[usdcIndex]! - after2[usdcIndex]!;
  assert.ok(spent > (add * 98n) / 100n && spent <= add + BigInt(state.leftover0) + BigInt(state.leftover1), `gut 1000 USDC eingezahlt (${formatUnits(spent, 6)})`);
  assert.ok(after2[wethIndex]! <= before2[wethIndex]! + BigInt(wethIndex === 0 ? state.leftover0 : state.leftover1), 'kein WETH dazu (außer dem Rest)');
  console.log(`  Liquidität ${liquidity1} -> ${liquidity2}, Wert der Position jetzt ${((await value(id, 0n, 0n)) / 10 ** dec1).toFixed(2)} (token1)`);
  ok(`P: gestakte Position #${id} mit nur USDC erhöht (entstaken, tauschen, einzahlen, staken), ${formatUnits(spent, 6)} USDC`);

  // P3: decrease 40 % into USDC inside the new minimum stake time: waits; cancelled; asked again with "now"
  bot.requestDecrease(40, { to: usdcAddress });
  await bot.tick();
  assert.equal(bot.status().request?.kind, 'decrease', 'Verringern wartet auf die Mindest-Stakezeit');
  assert.equal(bot.cancelRequest(), true);
  assert.equal(bot.status().request, undefined);
  const before3 = await balances(botP.address);
  bot.requestDecrease(40, { to: usdcAddress, now: true });
  await bot.tick();
  state = readState(stateP);
  assert.equal(state.rebalance, undefined, 'Verringern in einem Durchlauf fertig');
  assert.equal(state.history.at(-1)?.kind, 'decrease');
  const liquidity3 = (await positionOf(id)).liquidity;
  const kept = Number(liquidity3) / Number(liquidity2);
  assert.ok(Math.abs(kept - 0.6) < 0.001, `60 % der Liquidität bleiben (${(kept * 100).toFixed(2)} %)`);
  assert.equal(getAddress(await d.npm.ownerOf(id)), gaugeAddress, 'wieder gestakt');
  const after3 = await balances(botP.address);
  // staking again collects the fees the position earned on the bot's own swap: a little WETH comes back (dust)
  const wethDust = after3[wethIndex]! - before3[wethIndex]!;
  assert.ok(wethDust <= weth('0.0005'), `kein WETH dazu außer Gebühren-Staub: in USDC getauscht (${formatUnits(wethDust, 18)})`);
  assert.ok(after3[usdcIndex]! > before3[usdcIndex]!, 'USDC dazu');
  assert.ok(lines.some((line) => /verfallen beim Verringern/.test(line)), 'Warnung: Rewards verfallen');
  ok(`P: gestakte Position #${id} in der Mindest-Stakezeit um 40 % verringert („nicht warten“), alles in USDC, wieder gestakt`);

  // P4: an unstaked position: the fees are paid out, the position stays as it is
  const id2 = await mintPosition(botP, base - 1000, base + 1000, amounts('1', '3000'));
  const stateP2 = join(WORK, 'p2.json');
  const bot2 = await inProcessBot('P2', botP.privateKey, { ZUSTAND_DATEI: stateP2, POSITION_ID: id2.toString(), TESTMODUS: 'ja' }, lines);
  const start = await tick();
  await moveTo(start + 60);
  await moveTo(start);
  await bot2.tick();
  const view = bot2.status().position!;
  assert.ok(view.fees0 > 0 && view.fees1 > 0, 'Gebühren offen');
  const liquidity4 = (await positionOf(id2)).liquidity;
  const before4 = await balances(botP.address);
  bot2.requestClaim();
  await bot2.tick();
  let state2 = readState(stateP2);
  assert.equal(state2.rebalance, undefined);
  assert.equal(state2.history.at(-1)?.kind, 'claim');
  const after4 = await balances(botP.address);
  const fee0 = Number(formatUnits(after4[0] - before4[0], Number(await token0.decimals())));
  const fee1 = Number(formatUnits(after4[1] - before4[1], dec1));
  assert.ok(Math.abs(fee0 / view.fees0 - 1) < 0.01 && Math.abs(fee1 / view.fees1 - 1) < 0.01, `Gebühren wie angezeigt (${fee0}, ${fee1})`);
  assert.equal((await positionOf(id2)).liquidity, liquidity4, 'Liquidität unverändert');
  assert.equal(getAddress(await d.npm.ownerOf(id2)), botP.address);
  await bot2.tick();
  assert.equal(bot2.status().position!.fees0, 0, 'keine offenen Gebühren mehr');
  ok(`P: ungestakte Position #${id2}: Gebühren abgeholt (${fee0} und ${fee1}), Position unverändert`);

  // P5: decrease by half, both tokens kept; then 25 % into another token (the app swaps it afterwards)
  const p5 = await positionOf(id2);
  const before5 = await balances(botP.address);
  bot2.requestDecrease(50);
  await bot2.tick();
  state2 = readState(stateP2);
  assert.equal(state2.rebalance, undefined);
  assert.equal(state2.history.at(-1)?.kind, 'decrease');
  const liquidity5 = (await positionOf(id2)).liquidity;
  assert.ok(Math.abs(Number(liquidity5) / Number(p5.liquidity) - 0.5) < 0.001, 'die Hälfte bleibt');
  const after5 = await balances(botP.address);
  const sp5 = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
  const sa = Math.sqrt(1.0001 ** p5.tickLower);
  const sb = Math.sqrt(1.0001 ** p5.tickUpper);
  const half = Number(p5.liquidity - liquidity5);
  const expected0 = (half * (sb - sp5)) / (sp5 * sb);
  const expected1 = half * (sp5 - sa);
  const got0 = Number(after5[0] - before5[0]);
  const got1 = Number(after5[1] - before5[1]);
  assert.ok(Math.abs(got0 / expected0 - 1) < 0.001 && Math.abs(got1 / expected1 - 1) < 0.001, 'beide Token wie abgezogen, ohne Tausch');
  assert.equal(bot2.takePayout(), undefined);
  const before6 = await balances(botP.address);
  bot2.requestDecrease(25, { zapTo: aeroAddress });
  await bot2.tick();
  const payout = bot2.takePayout();
  assert.ok(payout, 'Auszahlung für den Tausch');
  assert.equal(payout.zapTo, aeroAddress);
  assert.equal(payout.kind, 'decrease');
  const after6 = await balances(botP.address);
  const paid = new Map(payout.tokens.map((token) => [getAddress(token.address), BigInt(token.amount)]));
  assert.equal(paid.get(getAddress(await token0.getAddress())), after6[0] - before6[0], 'token0 wie ausgezahlt');
  assert.equal(paid.get(getAddress(await token1.getAddress())), after6[1] - before6[1], 'token1 wie ausgezahlt');
  assert.equal(bot2.takePayout(), undefined, 'nur einmal');
  assert.equal(readState(stateP2).payout, undefined, 'gespeichert ohne Auszahlung');
  ok(`P: ungestakte Position #${id2} um 50 % (beide Token) und um 25 % (für den Tausch in AERO) verringert`);

  // P6: increase with both tokens (an unstaked position, no gauge step)
  const liquidity7 = (await positionOf(id2)).liquidity;
  const before7 = await balances(botP.address);
  const [add0, add1] = amounts('0.2', '600');
  bot2.requestIncrease(add0, add1);
  await bot2.tick();
  state2 = readState(stateP2);
  assert.equal(state2.rebalance, undefined);
  assert.equal(state2.history.at(-1)?.kind, 'increase');
  assert.ok((await positionOf(id2)).liquidity > liquidity7, 'mehr Liquidität');
  const after7 = await balances(botP.address);
  const valueIn = await value(undefined, before7[0] - after7[0], before7[1] - after7[1]);
  const valueAdded = await value(undefined, add0, add1);
  assert.ok(valueIn / valueAdded > 0.97, `fast alles eingezahlt (${((valueIn / valueAdded) * 100).toFixed(2)} %)`);
  assert.equal(getAddress(await d.npm.ownerOf(id2)), botP.address, 'nicht gestakt');
  ok(`P: ungestakte Position #${id2} mit beiden Token erhöht (${((valueIn / valueAdded) * 100).toFixed(2)} % eingezahlt)`);
}

// ================================================================== R: the reward swap over an aggregator
console.log('\n=== R: AERO über einen Aggregator getauscht, wenn er mehr bringt als der eigene Pool ===');
{
  // a pool AERO/USDC (1 USDC per AERO) with liquidity: the bot's own way for the AERO
  const aeroPool = await createPool(d, d.aero, d.usdc, 100, 1);
  const aeroIs0 = getAddress(await aeroPool.token0.getAddress()) === getAddress(await d.aero.getAddress());
  await (await d.aero.mint(lp.address, parseEther('1000000'))).wait();
  await approveMax(d.aero, lp, npmAddress);
  await approveMax(d.usdc, lp, npmAddress);
  const aeroTick = Number((await aeroPool.pool.slot0()).tick);
  const aeroLp = [parseEther('500000'), usdc('500000')];
  await (
    await (d.npm.connect(lp) as Contract).mint({
      token0: await aeroPool.token0.getAddress(),
      token1: await aeroPool.token1.getAddress(),
      tickSpacing: 100,
      tickLower: Math.floor(aeroTick / 100) * 100 - 20_000,
      tickUpper: Math.floor(aeroTick / 100) * 100 + 20_000,
      amount0Desired: aeroIs0 ? aeroLp[0] : aeroLp[1],
      amount1Desired: aeroIs0 ? aeroLp[1] : aeroLp[0],
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: lp.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  // the aggregator promises twice what the pool gives for USDC (nothing for WETH); its transaction swaps in the same
  // pool through the router, so the bot's approval, transaction and accounting run as with a real one
  const aeroAddress = getAddress(await d.aero.getAddress());
  const usdcAddress = getAddress(await d.usdc.getAddress());
  const asked: string[] = [];
  let built = 0;
  const aggregator: SwapAggregator = {
    id: 'kyberswap',
    name: 'Test-Aggregator',
    supports: (chainId) => chainId === '8453',
    route: async (chainId, tokenIn, tokenOut, amountIn) => {
      asked.push(`${tokenIn}>${tokenOut}`);
      if (getAddress(tokenIn!) !== aeroAddress || getAddress(tokenOut!) !== usdcAddress) return undefined;
      return { aggregator: 'kyberswap', chainId, amountIn, amountOut: (amountIn / 10n ** 12n) * 2n, gas: 300_000n, sources: ['test'], summary: {} } satisfies AggregatorRoute;
    },
    build: async (route, expect) => {
      built++;
      assert.equal(getAddress(expect.recipient), getAddress(botR.address), 'an das eigene Wallet');
      assert.equal(expect.amountIn, route.amountIn, 'genau der Betrag');
      const data = AERO_ADAPTER.swapData({ tokenIn: aeroAddress, tokenOut: usdcAddress, key: 100, recipient: expect.recipient, deadline: 2n ** 40n, amountIn: expect.amountIn, amountOutMinimum: 0n });
      return { to: routerAddress, data, value: 0n, amountOut: route.amountOut, minOut: expect.minOut };
    },
  };
  const botR = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botR.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botR.address, weth('10'))).wait();
  await (await d.usdc.mint(botR.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botR, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botR) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botR) as Contract).deposit(id)).wait();
  const foreign = await balances(botR.address);
  await mine(1, 3600); // AERO emissions accrue
  await mine(35); // past the minimum stake time
  await moveTo(base - 500 - 300);
  const stateR = join(WORK, 'r.json');
  const lines: string[] = [];
  const bot = await inProcessBot('R', botR.privateKey, { ZUSTAND_DATEI: stateR, POSITION_ID: id.toString() }, lines, { aggregators: [aggregator] });
  await bot.tick();
  const state = readState(stateR);
  assert.equal(state.rebalance, undefined, 'Rebalance fertig');
  assert.equal(built, 1, 'ein Tausch über den Aggregator');
  assert.ok(asked.length >= 2, 'beide Token des Paars angefragt');
  assert.ok(lines.some((line) => /Tausche [\d.,]+ AERO über Test-Aggregator gegen mindestens/.test(line)), 'Tausch über den Aggregator im Protokoll');
  assert.equal((await d.aero.balanceOf(botR.address)) as bigint, 0n, 'alle AERO getauscht');
  assert.equal((await d.aero.allowance(botR.address, routerAddress)) as bigint, 0n, 'Freigabe genau für den Betrag, aufgebraucht');
  const after = await balances(botR.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  assert.ok(getAddress(await d.npm.ownerOf(BigInt(state.tokenId!))) === gaugeAddress, 'neue Position gestakt');
  ok(`R: AERO beim Rebalance über einen Aggregator getauscht (der mehr bot als der Pool AERO/USDC), Freigabe nur für den Betrag`);
}

// ================================================================== W: the swap into the ratio over an aggregator
console.log('\n=== W: Tausch beim Rebalance über einen Aggregator, wenn er mehr bringt als der eigene Pool ===');
{
  // a second pool of the pair with a lower fee: the best market, which only the aggregator knows
  const cheap = await createPool(d, d.weth, d.usdc, 1, 3000);
  const cheapTick = Number((await cheap.pool.slot0()).tick);
  const [deep0, deep1] = amounts('3000', '9000000');
  await (
    await (d.npm.connect(lp) as Contract).mint({
      token0: await token0.getAddress(),
      token1: await token1.getAddress(),
      tickSpacing: 1,
      tickLower: cheapTick - 30_000,
      tickUpper: cheapTick + 30_000,
      amount0Desired: deep0,
      amount1Desired: deep1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: lp.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();
  const wallet = new TestWallet(Wallet.createRandom().privateKey, provider);
  let broken = false;
  let built = 0;
  const aggregator: SwapAggregator = {
    id: 'kyberswap',
    name: 'Test-Aggregator',
    supports: (chainId) => chainId === '8453',
    route: async (chainId, tokenIn, tokenOut, amountIn) => {
      const quote = await AERO_ADAPTER.quote(new Contract(quoterAddress, AERO_ADAPTER.quoterAbi, provider), { pool: await cheap.pool.getAddress(), tokenIn: tokenIn!, tokenOut: tokenOut!, amountIn, key: 1 }, wallet.address);
      return { aggregator: 'kyberswap', chainId, amountIn, amountOut: quote.amountOut, gas: 300_000n, sources: ['test'], summary: { tokenIn, tokenOut } } satisfies AggregatorRoute;
    },
    build: async (route, expect) => {
      built++;
      assert.equal(getAddress(expect.recipient), getAddress(wallet.address), 'an das eigene Wallet');
      assert.ok(expect.minOut < route.amountOut && expect.minOut * 100n > route.amountOut * 90n, 'Mindestbetrag am Angebot');
      // broken: a market maker's price that is gone (the swap reverts)
      const amountOutMinimum = broken ? route.amountOut * 2n : expect.minOut;
      const data = AERO_ADAPTER.swapData({ tokenIn: expect.tokenIn!, tokenOut: expect.tokenOut!, key: 1, recipient: expect.recipient, deadline: 2n ** 40n, amountIn: expect.amountIn, amountOutMinimum });
      return { to: routerAddress, data, value: 0n, amountOut: route.amountOut, minOut: expect.minOut };
    },
  };
  await provider.send('anvil_setBalance', [wallet.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(wallet.address, weth('10'))).wait();
  await (await d.usdc.mint(wallet.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(wallet, base - 500, base + 500, amounts('1', '3000'));
  const foreign = await balances(wallet.address);
  const stateW = join(WORK, 'w.json');
  const lines: string[] = [];
  const bot = await inProcessBot('W', wallet.privateKey, { ZUSTAND_DATEI: stateW, POSITION_ID: id.toString() }, lines, { aggregators: [aggregator] });
  // `edge`: ticks the other pool is ahead of the own one in the direction of the swap
  const rebalance = async (target: number, edge: number) => {
    const falls = target < (await tick());
    await moveTo(target);
    await moveTo(target + (falls ? edge : -edge), cheap.pool, 1);
    const moved = await tick();
    const from = lines.length;
    await bot.tick();
    const state = readState(stateW);
    assert.equal(state.rebalance, undefined, `Rebalance fertig: ${lines.slice(from).join(' | ')}`);
    const position = await positionOf(BigInt(state.tokenId!));
    const now = await tick();
    assert.ok(position.tickLower <= now && now < position.tickUpper, 'Range um den Preis');
    const after = await balances(wallet.address);
    assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
    assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
    const rest = (await value(undefined, BigInt(state.leftover0), BigInt(state.leftover1))) / (await value(BigInt(state.tokenId!), 0n, 0n));
    assert.ok(rest < 0.01, `Rest unter 1 % (${rest})`);
    return { state, said: lines.slice(from), untouched: now === moved };
  };
  await bot.tick();
  // without dollar prices (this chain has none) 0.05 % more is not enough to be sure of the gas
  await rebalance(base + 700, 0);
  assert.equal(built, 0, 'nicht für einen kleinen Vorteil');
  const first = await rebalance(base - 800, 40);
  assert.equal(built, 1, 'über den Aggregator');
  const line = first.said.find((text) => /Tausche [\d.,]+ (WETH|USDC) über Test-Aggregator gegen mindestens .* % mehr als im eigenen Pool/.test(text));
  assert.ok(line, first.said.join(' | '));
  assert.ok(first.untouched, 'der eigene Pool blieb unberührt');
  assert.equal(first.state.stats?.earn !== undefined, true, 'Verdienst aufgezeichnet');
  // the offer is gone when the transaction goes out: the own pool swaps in the same run
  broken = true;
  built = 0;
  const second = await rebalance(base + 700, 40);
  assert.equal(built, 1, 'der Aggregator bekommt einen Versuch');
  assert.ok(second.said.some((text) => /Tausch über Test-Aggregator ging nicht .*Ich tausche im eigenen Pool/.test(text)), second.said.join(' | '));
  assert.ok(second.said.some((text) => /Tausche [\d.,]+ (WETH|USDC) gegen mindestens/.test(text)), 'Tausch im eigenen Pool');
  // and the next rebalance asks it again
  broken = false;
  const third = await rebalance(base - 800, 40);
  assert.ok(third.said.some((text) => /über Test-Aggregator gegen mindestens/.test(text)), third.said.join(' | '));
  besides = cheap.pool;
  ok(`W: Rebalance tauscht über den besseren Weg (${/\(([^)]*mehr als im eigenen Pool)\)/.exec(line!)?.[1]}), der eigene Pool bleibt unberührt; scheitert er, tauscht der Bot im selben Durchlauf im eigenen Pool`);
}

// ================================================================== H: the reward over a hub token (two swaps)
console.log('\n=== H: AERO ohne direkten Pool über USDC in die Token des Paars getauscht ===');
{
  // a pool WETH/TKN with a gauge: AERO has no pool to WETH or TKN, only AERO/USDC (scenario R), and USDC goes to
  // WETH in the main pool
  const tkn = await deploy(d.deployer, 'Mocks', ['Test Token', 'TKN', 18], {}, 'TestToken');
  const hubPool = await createPool(d, d.weth, tkn, 100, 2);
  const hubPoolAddress = await hubPool.pool.getAddress();
  const hubGauge = await hubPool.gauge.getAddress();
  const t0 = hubPool.token0;
  const t1 = hubPool.token1;
  const hubTick = async () => Number((await hubPool.pool.slot0()).tick);
  const big = parseEther('1000000');
  for (const token of [d.weth, tkn]) {
    await (await token.mint(lp.address, big)).wait();
    await (await token.mint(trader.address, big)).wait();
    await approveMax(token, lp, npmAddress);
    await approveMax(token, trader, routerAddress);
  }
  const mintIn = async (signer: Wallet, tickLower: number, tickUpper: number, amount: bigint) => {
    await approveMax(t0, signer, npmAddress);
    await approveMax(t1, signer, npmAddress);
    const receipt = await (
      await (d.npm.connect(signer) as Contract).mint({
        token0: await t0.getAddress(),
        token1: await t1.getAddress(),
        tickSpacing: 100,
        tickLower,
        tickUpper,
        amount0Desired: amount,
        amount1Desired: amount * 2n,
        amount0Min: 0n,
        amount1Min: 0n,
        recipient: signer.address,
        deadline: 2n ** 40n,
        sqrtPriceX96: 0n,
      })
    ).wait();
    for (const log of receipt.logs) {
      if (log.address === npmAddress && log.topics[0] === TRANSFER && log.topics.length === 4 && BigInt(log.topics[1]) === 0n) return BigInt(log.topics[3]);
    }
    throw new Error('keine Positions-ID');
  };
  const start = Math.floor((await hubTick()) / 100) * 100;
  await mintIn(lp, start - 20_000, start + 20_000, parseEther('50000'));
  const botH = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botH.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botH.address, weth('10'))).wait();
  await (await tkn.mint(botH.address, parseEther('20'))).wait();
  const id = await mintIn(botH, start - 500, start + 500, parseEther('5'));
  await (await (d.npm.connect(botH) as Contract).approve(hubGauge, id)).wait();
  await (await (hubPool.gauge.connect(botH) as Contract).deposit(id)).wait();
  const before = await Promise.all([t0.balanceOf(botH.address), t1.balanceOf(botH.address)]) as [bigint, bigint];
  await mine(1, 3600); // AERO emissions accrue
  await mine(10); // past the minimum stake time
  // the price leaves the range: one big trade with a price limit
  const target = start - 500 - 300;
  await (
    await (d.router.connect(trader) as Contract).exactInputSingle({
      tokenIn: await t0.getAddress(),
      tokenOut: await t1.getAddress(),
      tickSpacing: 100,
      recipient: trader.address,
      deadline: 2n ** 40n,
      amountIn: parseEther('500000'),
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: sqrtAtTick(target),
    })
  ).wait();
  assert.ok((await hubTick()) < start - 500, 'Preis außerhalb der Range');
  const usdcAddress = getAddress(await d.usdc.getAddress());
  const stateH = join(WORK, 'h.json');
  const lines: string[] = [];
  const bot = await inProcessBot('H', botH.privateKey, { ZUSTAND_DATEI: stateH, POSITION_ID: id.toString() }, lines, { rewardHubs: [usdcAddress] });
  await bot.tick();
  const state = readState(stateH);
  assert.equal(state.rebalance, undefined, 'Rebalance fertig');
  assert.ok(lines.some((line) => /Tausch in zwei Schritten über USDC/.test(line)), 'Umweg über USDC im Protokoll');
  assert.ok(lines.some((line) => /AERO gegen mindestens [\d.,]+ USDC \(1\. Schritt\)/.test(line)), '1. Schritt');
  assert.ok(lines.some((line) => /USDC gegen mindestens [\d.,]+ WETH \(2\. Schritt\)/.test(line)), '2. Schritt in WETH');
  assert.equal((await d.aero.balanceOf(botH.address)) as bigint, 0n, 'alle AERO getauscht');
  assert.equal((await d.usdc.balanceOf(botH.address)) as bigint, 0n, 'kein USDC übrig');
  assert.equal((await d.aero.allowance(botH.address, routerAddress)) as bigint, 0n, 'Freigabe AERO aufgebraucht');
  assert.equal((await d.usdc.allowance(botH.address, routerAddress)) as bigint, 0n, 'Freigabe USDC aufgebraucht');
  const after = await Promise.all([t0.balanceOf(botH.address), t1.balanceOf(botH.address)]) as [bigint, bigint];
  assert.equal(after[0] - before[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - before[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  assert.equal(getAddress(await d.npm.ownerOf(BigInt(state.tokenId!))), getAddress(hubGauge), 'neue Position gestakt');
  assert.equal(getAddress(state.pool ?? hubPoolAddress), getAddress(hubPoolAddress));
  ok(`H: AERO ohne direkten Pool über USDC in WETH getauscht (zwei Tausche), neue Position gestakt`);
}

// ================================================================== N: narrow range on a coarse grid (±0.5 % on CL100)
console.log('\n=== N: ±0,5 % auf CL100, fremder Trade schiebt den Preis zwischen Tausch und Anlegen an den Rand ===');
{
  const botN = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botN.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botN.address, weth('10'))).wait();
  await (await d.usdc.mint(botN.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botN, base - 100, base + 100, amounts('0.5', '1500'));
  await moveTo(base - 100 - 250);
  const stateN = join(WORK, 'n.json');
  const lines: string[] = [];
  let moved: number | undefined;
  const bot = await inProcessBot(
    'N',
    botN.privateKey,
    { ZUSTAND_DATEI: stateN, POSITION_ID: id.toString(), STAKEN: 'nein', RANGE_BREITE_PROZENT: '0.5' },
    lines,
    {
      everyBroadcast: async () => {
        const rb = readState(stateN).rebalance;
        if (moved !== undefined || rb?.pendingTx?.kind !== 'swap' || rb.tickUpper === undefined) return;
        // right after the bot's swap another trader takes the price 5 ticks below the planned upper bound
        moved = rb.tickUpper - 5;
        await moveTo(moved);
      },
    },
  );
  await bot.tick();
  const state = readState(stateN);
  assert.ok(moved !== undefined, 'fremder Trade nach dem Tausch');
  assert.equal(state.rebalance, undefined, 'Rebalance fertig');
  assert.ok(lines.some((line) => line.includes('an den Rand des geplanten Bereichs gewandert')), 'Bereich neu um den Preis gelegt');
  const minted = lines.filter((line) => /^Neue Position #\d+:/.test(line));
  assert.equal(minted.length, 1, `genau eine neue Position, nicht: ${minted.join(' | ')}`);
  const next = BigInt(state.tokenId!);
  const position = await positionOf(next);
  const now = await tick();
  const room = Math.min(now - Number(position.tickLower), Number(position.tickUpper) - now);
  assert.ok(room >= 20, `Preis mindestens 20 Ticks (0,2 %) vom Rand, ist ${room} in [${position.tickLower}, ${position.tickUpper}) bei ${now}`);
  assert.ok(Number(position.tickUpper) - Number(position.tickLower) <= 200, 'höchstens zwei Schritte breit');
  ok(`N: ±0,5 % auf CL100, Preis nach dem Tausch an den Rand geschoben: Bereich neu um den Preis gelegt (#${id} -> #${next}, ${room} Ticks Abstand zum Rand)`);
}

// ================================================================== O: range optimizer (RANGE_BREITE_PROZENT=auto)
console.log('\n=== O: Range automatisch: ruhiges Paar eng, wildes Paar breit, ohne Schwankung die Breite vom Start ===');
{
  const botO = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botO.address, toQuantity(parseEther('100'))]);
  await (await d.weth.mint(botO.address, weth('10'))).wait();
  await (await d.usdc.mint(botO.address, usdc('50000'))).wait();
  // the pool earns fees (as the pool tape tells them): an unstaked position earns them
  const [fee0, fee1] = amounts('0.0002', '0.6');
  await (await d.poolTape.setFeeRate(poolAddress, fee0, fee1)).wait();
  await mine(5, 3600); // the tape tells a rate over at least 10 minutes
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botO, base - 100, base + 100, amounts('0.5', '1500'));
  const stateO = join(WORK, 'o.json');
  const lines: string[] = [];
  let sigma: number | undefined = 0.05;
  let asked = 0;
  const bot = await inProcessBot(
    'O',
    botO.privateKey,
    { ZUSTAND_DATEI: stateO, POSITION_ID: id.toString(), STAKEN: 'nein', RANGE_BREITE_PROZENT: 'auto' },
    lines,
    { volatility: async () => (asked++, sigma) },
  );
  const sign = (text: string) => Number(text.replace('−', '-').replace(/\./g, '').replace(',', '.'));
  /** The width the bot chose at the rebalance and the net APR it listed for each candidate. */
  const choice = (from: number) => {
    const line = lines.slice(from).find((l) => l.startsWith('Range automatisch: ±'));
    assert.ok(line, `Wahl im Protokoll: ${lines.slice(from).join(' | ')}`);
    const chosen = sign(/^Range automatisch: ±([\d,]+) %/.exec(line)![1]!);
    const nets = [...line.matchAll(/±([\d,]+) % ([+−][\d.]+) %/g)].map((m) => ({ percent: sign(m[1]!), net: sign(m[2]!) }));
    return { chosen, nets };
  };
  const rebalanceOut = async () => {
    const before = BigInt(readState(stateO).tokenId!);
    const position = await positionOf(before);
    await moveTo(Number(position.tickUpper) + 150);
    const from = lines.length;
    await bot.tick();
    const state = readState(stateO);
    assert.equal(state.rebalance, undefined, 'Rebalance fertig');
    const next = BigInt(state.tokenId!);
    assert.notEqual(next, before, 'neue Position');
    return { from, position: await positionOf(next) };
  };
  const widthOf = (position: { tickLower: bigint | number; tickUpper: bigint | number }) => Number(position.tickUpper) - Number(position.tickLower);
  const ticksFor = (percent: number) => 2 * Math.log(1 + percent / 100) / Math.log(1.0001);

  const calm = await rebalanceOut();
  const first = choice(calm.from);
  assert.ok(first.nets.length >= 6, `Netto je Breite (${first.nets.length})`);
  const best1 = first.nets.reduce((a, b) => (b.net > a.net ? b : a));
  assert.equal(first.chosen, best1.percent, 'die Breite mit der besten Netto-APR');
  assert.ok(Math.abs(widthOf(calm.position) - ticksFor(first.chosen)) <= 200, `Breite passt zu ±${first.chosen} % (${widthOf(calm.position)} Ticks)`);

  sigma = 3;
  const wild = await rebalanceOut();
  const second = choice(wild.from);
  assert.ok(second.chosen > first.chosen, `wildes Paar breiter (±${second.chosen} % statt ±${first.chosen} %)`);
  assert.ok(Math.abs(widthOf(wild.position) - ticksFor(second.chosen)) <= 200, `Breite passt zu ±${second.chosen} % (${widthOf(wild.position)} Ticks)`);

  sigma = undefined;
  const unknown = await rebalanceOut();
  assert.ok(lines.slice(unknown.from).some((l) => l.includes('Schwankung des Paars ist nicht bekannt')), 'ohne Schwankung: Hinweis');
  assert.ok(widthOf(unknown.position) <= 200, `Breite vom Start (±1 %: ${widthOf(unknown.position)} Ticks)`);

  // tokens that only bear the names (in no list of the app): the candles of the real coins say nothing about them
  sigma = 0.05;
  (bot as unknown as { cfg: { testChain?: boolean } }).cfg.testChain = undefined;
  const before = asked;
  const named = await rebalanceOut();
  assert.equal(asked, before, 'die Schwankung des echten Coins wird nicht gefragt');
  assert.ok(lines.slice(named.from).some((l) => l.includes('Schwankung des Paars ist nicht bekannt')), 'Nachahmer: Hinweis');
  await (await d.poolTape.setFeeRate(poolAddress, 0, 0)).wait();
  ok(`O: Range automatisch: ruhig ±${first.chosen} %, wild ±${second.chosen} %, ohne Schwankung die Breite vom Start`);
}

// ================================================================== Q: too little ETH for gas
console.log('\n=== Q: wenig ETH für Gas: Gas aus dem Budget nachgekauft; ohne Weg dazu wartet der Rebalance ===');
{
  // the chain's WETH at Base's address (the real WETH9 code, its name, symbol and decimals copied), with a pool to
  // USDC: the oracle prices gas there and the bot swaps a part of its budget into it
  const BASE_WETH = '0x4200000000000000000000000000000000000006';
  const weth9 = JSON.parse(readFileSync(fileURLToPath(new URL('uniswap-v4-artefakte/WETH9.json', import.meta.url)), 'utf8')) as { abi: unknown[]; bytecode: string };
  const template = (await (await new ContractFactory(weth9.abi as never, weth9.bytecode, d.deployer).deploy()).waitForDeployment()) as unknown as Contract;
  await provider.send('anvil_setCode', [BASE_WETH, await provider.getCode(await template.getAddress())]);
  for (let slot = 0; slot < 3; slot++) {
    await provider.send('anvil_setStorageAt', [BASE_WETH, toQuantity(slot), await provider.getStorage(await template.getAddress(), slot)]);
  }
  const gasWeth = template.attach(BASE_WETH) as Contract;
  assert.equal(await gasWeth.symbol(), 'WETH');
  const gasPool = await createPool(d, gasWeth, d.usdc, 100, 3000);
  await (await (gasWeth.connect(lp) as Contract).deposit({ value: parseEther('100') })).wait();
  await approveMax(gasWeth, lp, npmAddress);
  await approveMax(d.usdc, lp, npmAddress);
  const gasTick = Number((await gasPool.pool.slot0()).tick);
  const wethIs0 = getAddress(await gasPool.token0.getAddress()) === getAddress(BASE_WETH);
  const lpAmounts = [parseEther('100'), usdc('300000')];
  await (
    await (d.npm.connect(lp) as Contract).mint({
      token0: await gasPool.token0.getAddress(),
      token1: await gasPool.token1.getAddress(),
      tickSpacing: 100,
      tickLower: Math.floor(gasTick / 100) * 100 - 10_000,
      tickUpper: Math.floor(gasTick / 100) * 100 + 10_000,
      amount0Desired: wethIs0 ? lpAmounts[0] : lpAmounts[1],
      amount1Desired: wethIs0 ? lpAmounts[1] : lpAmounts[0],
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: lp.address,
      deadline: 2n ** 40n,
      sqrtPriceX96: 0n,
    })
  ).wait();

  /** Wallet change = leftovers, up to the fees staking pays out (a few millionths). */
  const stakeDust = (after: [bigint, bigint], before: [bigint, bigint], state: BotState, what: string) => {
    const dust = amounts('0.000001', '0.01');
    for (const index of [0, 1] as const) {
      const extra = after[index] - before[index] - BigInt(index === 0 ? state.leftover0 : state.leftover1);
      assert.ok(extra >= 0n && extra <= dust[index], `Wallet-Änderung = Rest (token${index}, ${what}): ${extra} darüber`);
    }
  };

  /** A staked position out of range, rebalanced by a bot whose ETH is cut right after the withdraw. */
  const gasRun = async (name: string, keepFees: bigint) => {
    const wallet = new TestWallet(Wallet.createRandom().privateKey, provider);
    await provider.send('anvil_setBalance', [wallet.address, toQuantity(parseEther('100'))]);
    await (await d.weth.mint(wallet.address, weth('10'))).wait();
    await (await d.usdc.mint(wallet.address, usdc('50000'))).wait();
    const base = Math.floor((await tick()) / 100) * 100;
    const id = await mintPosition(wallet, base - 500, base + 500, amounts('1', '3000'));
    await (await (d.npm.connect(wallet) as Contract).approve(gaugeAddress, id)).wait();
    await (await (gauge.connect(wallet) as Contract).deposit(id)).wait();
    const foreign = await balances(wallet.address);
    await mine(1, 3600);
    await mine(35);
    await moveTo(base - 500 - 300);
    const stateFile = join(WORK, `${name.toLowerCase()}.json`);
    const lines: string[] = [];
    let cut: bigint | undefined;
    const bot = await inProcessBot(name, wallet.privateKey, { ZUSTAND_DATEI: stateFile, POSITION_ID: id.toString() }, lines, {
      everyBroadcast: async (tx) => {
        // right after the withdraw (the tokens are in the wallet now): as much ETH as `keepFees` withdraws cost
        if (cut !== undefined || getAddress(tx.to!) !== getAddress(npmAddress)) return;
        const receipt = await provider.getTransactionReceipt(tx.hash!);
        cut = receipt!.gasUsed * receipt!.gasPrice * keepFees;
        await provider.send('anvil_setBalance', [wallet.address, toQuantity(cut)]);
      },
    });
    return { wallet, id, foreign, stateFile, lines, bot, cutAt: () => cut };
  };

  // 1. a few withdraws worth of ETH: the rest of the rebalance would need more, the budget pays for gas
  {
    const run = await gasRun('Q', 6n);
    await run.bot.tick();
    const state = readState(run.stateFile);
    assert.ok(run.cutAt() !== undefined, 'ETH nach dem Abziehen gekürzt');
    assert.equal(state.rebalance, undefined, `Rebalance fertig: ${run.lines.slice(-5).join(' | ')}`);
    assert.ok(run.lines.some((line) => /Für Gas: [\d.,]+ USDC gegen mindestens [\d.,]+ WETH tauschen/.test(line)), 'Tausch USDC → WETH für Gas');
    assert.ok(run.lines.some((line) => /Gas aus dem Budget nachgekauft: [\d,]+ ETH/.test(line)), 'Gas nachgekauft');
    assert.ok(!run.lines.some((line) => /fehlgeschlagen \(\d\/5\)/.test(line)), 'kein Fehler gezählt');
    const eth = await provider.getBalance(run.wallet.address);
    assert.ok(eth > run.cutAt()!, `mehr ETH als nach dem Kürzen (${formatUnits(eth, 18)} ETH)`);
    assert.equal((await gasWeth.balanceOf(run.wallet.address)) as bigint, 0n, 'das WETH für Gas ist ganz umgewandelt');
    assert.equal((await d.usdc.allowance(run.wallet.address, routerAddress)) as bigint, 0n, 'Freigabe USDC aufgebraucht');
    // staking pays the new position's fees to the wallet (its top-up swap ran in its own pool): dust on top
    stakeDust(await balances(run.wallet.address), run.foreign, state, 'das Gas kam aus dem Budget');
    assert.equal(getAddress(await d.npm.ownerOf(BigInt(state.tokenId!))), getAddress(gaugeAddress), 'neue Position gestakt');
    assert.ok(state.txFeeWei !== undefined && BigInt(state.txFeeWei) > 0n, 'Gaskosten je Transaktion gemerkt');
    ok(`Q: zu wenig ETH für den Rest des Rebalance: ${formatUnits(eth - run.cutAt()!, 18)} ETH aus dem Budget (USDC) nachgekauft, Rebalance fertig`);
  }

  // 2. not even the gas for the top-up: the rebalance waits (told once, no failures), and goes on once ETH is there
  {
    const run = await gasRun('Q2', 0n);
    await run.bot.tick();
    let state = readState(run.stateFile);
    assert.ok(state.rebalance, 'Rebalance offen');
    assert.equal(state.rebalance.gasShort, true, 'wartet auf Gas');
    assert.ok(state.rebalance.retryAt !== undefined, 'pausiert');
    assert.equal(state.rebalance.gasTopUp, undefined, 'kein halber Nachkauf offen');
    assert.equal(run.lines.filter((line) => /⛽ Rebalance wartet: Zu wenig ETH für Gas auf Base/.test(line)).length, 1, 'einmal gemeldet');
    assert.ok(!run.lines.some((line) => /fehlgeschlagen \(\d\/5\)/.test(line)), 'kein Fehler gezählt');
    await provider.send('anvil_setBalance', [run.wallet.address, toQuantity(parseEther('1'))]);
    run.bot.resume();
    await run.bot.tick();
    state = readState(run.stateFile);
    assert.equal(state.rebalance, undefined, `Rebalance fertig: ${run.lines.slice(-5).join(' | ')}`);
    assert.ok(!run.lines.some((line) => /Gas aus dem Budget nachgekauft/.test(line)), 'mit genug ETH kein Nachkauf');
    stakeDust(await balances(run.wallet.address), run.foreign, state, 'nach dem Warten');
    ok('Q: ohne ETH für Gas wartet der Rebalance (einmal gemeldet, kein Fehler gezählt) und läuft weiter, sobald ETH da ist');
  }
}

// ================================================================== K: rewards not worth their swap yet
console.log('\n=== K: Rewards, die den Tausch nicht lohnen, bleiben im Wallet und gehen mit den nächsten ===');
{
  const botK = new TestWallet(Wallet.createRandom().privateKey, provider);
  // much ETH: a transaction may "cost" a lot in this test without a top-up of gas
  await provider.send('anvil_setBalance', [botK.address, toQuantity(10n ** 26n)]);
  await (await d.weth.mint(botK.address, weth('10'))).wait();
  await (await d.usdc.mint(botK.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botK, base - 500, base + 500, amounts('1', '3000'));
  await (await (d.npm.connect(botK) as Contract).approve(gaugeAddress, id)).wait();
  await (await (gauge.connect(botK) as Contract).deposit(id)).wait();
  const foreign = await balances(botK.address);
  await mine(1, 3600);
  await mine(35);
  await moveTo(base - 500 - 300);
  const stateK = join(WORK, 'k.json');
  // what a transaction cost lately, as if gas were dear: the AERO are worth less than three times their swap
  writeFileSync(stateK, JSON.stringify({ version: 1, configuredPositionId: id.toString(), tokenId: id.toString(), leftover0: '0', leftover1: '0', history: [], txFeeWei: (10n ** 21n).toString() }));
  const lines: string[] = [];
  let bot = await inProcessBot('K', botK.privateKey, { ZUSTAND_DATEI: stateK, POSITION_ID: id.toString() }, lines);
  await bot.tick();
  let state = readState(stateK);
  assert.equal(state.rebalance, undefined, 'Rebalance fertig');
  const kept = (await d.aero.balanceOf(botK.address)) as bigint;
  assert.ok(kept > 0n, 'AERO im Wallet behalten');
  assert.equal(state.rewardCarry?.amount, kept.toString(), 'als Rewards der Position gemerkt');
  assert.ok(lines.some((line) => /AERO \(etwa [\d.,]+ \$\) lohnen den Tausch noch nicht/.test(line)), 'Grund im Protokoll');
  assert.ok(!lines.some((line) => /^Tausche [\d.,]+ AERO/.test(line)), 'kein Tausch der AERO');
  // gas is cheap again: the next rebalance swaps the new AERO and the kept ones
  delete state.txFeeWei;
  writeFileSync(stateK, JSON.stringify(state));
  const second = BigInt(state.tokenId!);
  await mine(1, 3600);
  await mine(35);
  await moveTo((await positionOf(second)).tickUpper + 300);
  bot = await inProcessBot('K', botK.privateKey, { ZUSTAND_DATEI: stateK, POSITION_ID: id.toString() }, lines);
  await bot.tick();
  state = readState(stateK);
  assert.equal(state.rebalance, undefined, 'zweiter Rebalance fertig');
  assert.equal(state.rewardCarry, undefined, 'nichts mehr gemerkt');
  assert.equal((await d.aero.balanceOf(botK.address)) as bigint, 0n, 'alle AERO getauscht, die behaltenen mit');
  const swapped = lines.map((line) => /^Tausche ([\d.,]+) AERO/.exec(line)?.[1]).filter((amount): amount is string => amount !== undefined);
  assert.equal(swapped.length, 1, 'ein Tausch');
  assert.ok(Number(swapped[0]!.replace(/\./g, '').replace(',', '.')) > Number(formatUnits(kept, 18)), 'mehr als die neuen AERO allein');
  const after = await balances(botK.address);
  assert.equal(after[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(after[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  ok(`K: ${formatUnits(kept, 18)} AERO lohnten den Tausch nicht (teures Gas), blieben im Wallet und gingen mit dem nächsten Rebalance`);
}

console.log('\n=== Y: Compound automatisch nach Gas: erst wenn die Erträge den besten Punkt erreichen ===');
{
  const botY = new TestWallet(Wallet.createRandom().privateKey, provider);
  await provider.send('anvil_setBalance', [botY.address, toQuantity(parseEther('10'))]);
  await (await d.weth.mint(botY.address, weth('10'))).wait();
  await (await d.usdc.mint(botY.address, usdc('50000'))).wait();
  const base = Math.floor((await tick()) / 100) * 100;
  const id = await mintPosition(botY, base - 500, base + 500, amounts('1', '3000'));
  const foreign = await balances(botY.address);
  const before = await positionOf(id);
  const stateY = join(WORK, 'y.json');
  // the last compound five hours ago: the earliest point of "automatisch" (4 h) has passed
  writeFileSync(stateY, JSON.stringify({ version: 1, configuredPositionId: id.toString(), tokenId: id.toString(), leftover0: '0', leftover1: '0', history: [], lastCompoundAt: Date.now() - 5 * 3_600_000 }));
  const lines: string[] = [];
  const look = async () => {
    const bot = await inProcessBot('Y', botY.privateKey, { ZUSTAND_DATEI: stateY, POSITION_ID: id.toString(), AUTO_COMPOUND_STUNDEN: 'auto' }, lines);
    await bot.tick();
    return { bot, state: readState(stateY) };
  };
  // a few fees: not yet worth a compound
  await moveTo(base + 60);
  await moveTo(base);
  let { bot, state } = await look();
  let compound = bot.status().compound;
  assert.equal(compound.auto, true, 'Auto-Compound nach Gas');
  assert.ok((compound.earnedUsd ?? 0) > 0, 'Erträge in Dollar bekannt');
  assert.ok(compound.targetUsd !== undefined && compound.targetUsd > compound.earnedUsd!, 'Ziel über den Erträgen');
  assert.equal(state.history.length, 0, 'noch kein Compound');
  const target = compound.targetUsd!;
  console.log(`  Erträge ${compound.earnedUsd!.toFixed(4)} $, Ziel ${target.toFixed(4)} $: kein Compound`);
  // trading fees until they reach the point
  let rounds = 0;
  while (state.history.length === 0) {
    assert.ok(++rounds <= 12, 'Ziel erreicht nach höchstens 12 Runden mit Gebühren');
    for (let i = 0; i < 2; i++) {
      await moveTo(base + 450);
      await moveTo(base - 450);
    }
    await moveTo(base);
    ({ bot, state } = await look());
    compound = bot.status().compound;
    if (state.history.length === 0) console.log(`  Runde ${rounds}: Erträge ${(compound.earnedUsd ?? 0).toFixed(4)} $ von ${(compound.targetUsd ?? 0).toFixed(4)} $`);
  }
  assert.equal(state.rebalance, undefined, 'Compound in einem Durchlauf fertig');
  assert.equal(state.history.at(-1)?.kind, 'compound', 'ein Compound');
  assert.equal(state.tokenId, id.toString(), 'Compound behält die Position');
  assert.ok(lines.some((line) => /Compound: Erträge ca\. [\d.,]+ \$ erreichen den besten Punkt für das Gas/.test(line)), 'Grund im Protokoll');
  const after = await positionOf(id);
  assert.ok(after.liquidity > before.liquidity, 'Liquidität gestiegen');
  const wallet = await balances(botY.address);
  assert.equal(wallet[0] - foreign[0], BigInt(state.leftover0), 'Wallet-Änderung = Rest (token0)');
  assert.equal(wallet[1] - foreign[1], BigInt(state.leftover1), 'Wallet-Änderung = Rest (token1)');
  // right after it: the earliest point of the next one lies four hours ahead
  ({ bot, state } = await look());
  assert.equal(state.history.length, 1, 'kein zweiter Compound gleich danach');
  ok(`Y: Compound nach Gas erst ab ${target.toFixed(2)} $ Erträgen (nach ${rounds} Runden mit Gebühren), dann in einem Durchlauf`);
}

console.log(`\nAlle Szenarien bestanden:\n${results.join('\n')}`);
process.exit(0);

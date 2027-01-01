// The bot with Fables on a local fork of Robinhood Chain (no real money: anvil copies the chain state, every
// transaction stays local). Real hooks, pools, registry and stream of Fables:
// 1. USDG/cbBTC (a hook of the current build): the app's „Position anlegen“ (src/app/trader.ts) deposits 300 USDG
//    through the hook and stakes the shares; a large swap moves the price out of the range; the bot (start command,
//    DEX=fables, POSITION_ID = the range id) withdraws, claims the booked fees, swaps, deposits around the price and
//    stakes the new shares.
// 2. USDG/GLD (a hook of the legacy build: the 4-argument stake): a position unstaked, swaps back and forth earn it
//    fees, the bot compounds them (claimFees, then a deposit into the same range); then out of range and a rebalance
//    that stakes the new position.
// 3. FABLES: the proofs file of fables.fi (the same for every wallet) and a wallet of it with FABLES to claim: its
//    claim through the stream mints exactly what the app computes (cumulative less claimed).
// 4. Pools with native ETH (the bot books it as WETH): ETH/USDG (legacy hook) created unstaked from USDG, its fees
//    (paid as ETH) compounded, a rebalance that stakes, then decrease and increase; ETH/PONS (current hook) created
//    from ETH and rebalanced. After each part the wallet's ETH changed by exactly the gas of the bot's transactions
//    (all ETH of the pool wrapped and unwrapped exactly), its WETH and the other token by the bot's booked rest.
// Usage: NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost npm run e2e:fables-fork (FORK_URL, E2E_PORT,
// FABLES_TEIL=cbbtc | gld | stream | eth for one part)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, MaxUint256, Network, Wallet, formatUnits, getAddress, parseEther, parseUnits } from 'ethers';
import type { Engine } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { type PoolInfo, Trader } from '../src/app/trader.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { Chain, SendLock } from '../src/chain.ts';
import { PERMIT2, dexContracts, dexInfo } from '../src/dexes.ts';
import {
  FABLES_CURRENT_HOOKS,
  FABLES_LEGACY_HOOKS,
  FABLES_PROOFS_URL,
  FABLES_STREAM,
  FABLES_STREAM_ABI,
  FABLES_TOKEN,
  FablesLedger,
  FablesStream,
  type FablesRange,
  streamClaimCall,
  streamKey,
} from '../src/fables.ts';
import { readConfig } from '../src/config.ts';
import { fileDocument } from '../src/files.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, StateStore } from '../src/state.ts';
import { UniswapV4, isNativeCurrency, permit2ApproveData, swapData } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

const CHAIN_ID = '4663';
const DEX = 'fables';
const USDG = getAddress('0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168');
const CBBTC = getAddress('0xCEC185eB182c47d1bA1EFc84e6959e18cd620Be4');
const GLD = getAddress('0xC9a981FEE1F9DEc688bb123ccDeCc63D0deBFC4e');
const POOL_MANAGER = getAddress('0x8366a39CC670B4001A1121B8F6A443A643e40951');
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8559);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'fables-fork-'));

const anvil = spawn(
  ANVIL,
  [
    '--fork-url',
    process.env.FORK_URL ?? 'https://rpc.mainnet.chain.robinhood.com',
    '--chain-id',
    CHAIN_ID,
    '--port',
    String(PORT),
    '--silent',
    '--retries',
    '20',
    '--fork-retry-backoff',
    '2000',
  ],
  { stdio: 'ignore' },
);
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const network = new Network(`fork-${CHAIN_ID}`, BigInt(CHAIN_ID));
const provider = new JsonRpcProvider(RPC, network, { staticNetwork: network, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The receipt of a transaction sent to the fork (asked again while the forked RPC refuses). */
async function mined(sent: Promise<{ hash: string }>) {
  const { hash } = await sent;
  for (let i = 0; i < 300; i++) {
    const receipt = await provider.getTransactionReceipt(hash).catch(() => null);
    if (receipt) {
      assert.equal(receipt.status, 1, `Transaktion ${hash} gescheitert`);
      return receipt;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`keine Quittung für ${hash}`);
}

const contracts = dexContracts(DEX, CHAIN_ID)!;
assert.ok(contracts.stateView && contracts.rewardToken, 'Fables-Verträge in dexes.ts');
assert.equal(getAddress(contracts.rewardToken!), getAddress(FABLES_TOKEN), 'FABLES als Reward');
assert.equal(dexInfo(DEX).gaugeReward, 'FABLES');
const v4 = new UniswapV4(
  { positionManager: contracts.positionManager, stateView: contracts.stateView!, quoter: contracts.quoter, swapRouter: contracts.swapRouter },
  provider,
);
assert.equal(await v4.init(), undefined, 'Uniswap V4 auf der Robinhood Chain');
const ledger = new FablesLedger(provider);

// the well-known test keys carry EIP-7702 delegations on real chains: the fork's test wallets are plain accounts
const botKey = KEYS[5]!;
const bot = new Wallet(botKey, provider);
const whale = new TestWallet(KEYS[6]!, provider);
for (const address of [bot.address, whale.address]) {
  await provider.send('anvil_setCode', [address, '0x']);
  await provider.send('anvil_setBalance', [address, `0x${parseEther('50').toString(16)}`]);
}

const erc20 = (address: string, signer: unknown = provider) =>
  new Contract(
    address,
    [
      'function balanceOf(address) view returns (uint256)',
      'function transfer(address,uint256) returns (bool)',
      'function approve(address,uint256) returns (bool)',
      'function decimals() view returns (uint8)',
    ],
    signer as never,
  );
// tokens from the PoolManager: it holds what the V4 pools hold
await provider.send('anvil_impersonateAccount', [POOL_MANAGER]);
// gas for the impersonated PoolManager on top of its own ETH (that is what the pools with native ETH hold)
await provider.send('anvil_setBalance', [POOL_MANAGER, `0x${((await provider.getBalance(POOL_MANAGER)) + parseEther('10')).toString(16)}`]);
const manager = await provider.getSigner(POOL_MANAGER);
const give = async (token: string, to: string, amount: bigint) => mined(erc20(token, manager).transfer(to, amount));

await give(USDG, bot.address, parseUnits('1000', 6));
// the pools grew: pushing the price of ETH/USDG out of ±3 % takes a few hundred thousand USDG
await give(USDG, whale.address, parseUnits('1000000', 6));

// the whale swaps through the UniversalRouter (Permit2, as the app does); WETH from its own ETH
await provider.send('anvil_setBalance', [whale.address, `0x${parseEther('5000').toString(16)}`]);
await mined(whale.sendTransaction({ to: v4.weth, data: '0xd0e30db0', value: parseEther('2000') }));
for (const token of [USDG, CBBTC, GLD, v4.weth]) {
  await mined(erc20(token, whale).approve(PERMIT2, MaxUint256));
  await mined(whale.sendTransaction({ to: PERMIT2, data: permit2ApproveData(token, contracts.swapRouter, 2n ** 160n - 1n, 2 ** 47) }));
}
async function swap(key: FablesRange['key'], tokenIn: string, amountIn: bigint) {
  // a pool with native ETH: the whale pays and gets WETH (the router wraps and unwraps)
  const zeroForOne = isNativeCurrency(key.currency0) ? getAddress(tokenIn) === v4.weth : getAddress(key.currency0) === getAddress(tokenIn);
  const data = swapData({ key, zeroForOne, amountIn, amountOutMinimum: 0n, weth: v4.weth, deadline: 2n ** 40n, hopPrice: v4.hopPrice });
  await mined(whale.sendTransaction({ to: contracts.swapRouter, data }));
}

/** Buys `token` for `usdg` and sells just that again: the pool earns two fees and its price is where it was. */
async function thereAndBack(key: FablesRange['key'], token: string, usdg: bigint) {
  const before = (await erc20(token).balanceOf(whale.address)) as bigint;
  await swap(key, USDG, usdg);
  await swap(key, token, ((await erc20(token).balanceOf(whale.address)) as bigint) - before);
}

// the app's wallet part, with an engine that only signs; every request goes to the fork, never to the real chain
const settings = defaultSettings();
settings.chains[CHAIN_ID] = { rpcUrl: RPC };
const sendLock = new SendLock();
const engine = { address: bot.address, signerOn: (p: JsonRpcProvider) => new Wallet(botKey, p), sendLock: () => sendLock } as unknown as Engine;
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
const trader = new Trader(wallet, DEFAULT_CONTRACTS);
const log = (text: string) => console.log(`  … ${text}`);

/** „Position anlegen“ of the app: 300 USDG into the pool of USDG and `other`, ±3 % (`poolId`: that pool of the pair). */
/**
 * Narrow, so that a push of a good percent leaves it: at a price more than 2 % off the market the bot does not rebalance
 * (src/price-trust.ts), and the market does not move with the copy.
 */
const RANGE_PERCENT = 1;

async function create(other: string, stake: boolean, poolId?: string): Promise<{ info: PoolInfo; range: FablesRange }> {
  const info = await trader.poolInfo({ chainId: CHAIN_ID, dex: DEX, tokens: [other, USDG], address: poolId });
  assert.ok(info.v4Key && info.v4Key.hooks !== '0x0000000000000000000000000000000000000000', 'Pool mit Hook');
  if (stake) assert.equal(info.gauge, info.v4Key.hooks, 'Markt verdient FABLES: staken im Hook');
  const usdgIs0 = getAddress(info.token0.address) === USDG;
  const plan = await trader.planCreate({ info, amount0: usdgIs0 ? '300' : '', amount1: usdgIs0 ? '' : '300', rangePercent: RANGE_PERCENT, stake });
  console.log(`\n=== Anlegen ${info.token0.symbol}/${info.token1.symbol} (Hook ${info.v4Key.hooks}) ===\n${plan.lines.join('\n')}`);
  const before = (await erc20(USDG).balanceOf(bot.address)) as bigint;
  const result = await trader.create(plan, log);
  const used = before - ((await erc20(USDG).balanceOf(bot.address)) as bigint);
  assert.ok(used > parseUnits('290', 6) && used <= parseUnits('300', 6), `USDG eingesetzt ${used}`);
  // what the position did not take stays in the wallet: under 6 % of the 300 USDG (so narrow a range wants another ratio
  // after a move of a few hundredths of a percent, and the own swap moves the price as much)
  const rest0 = Number(formatUnits(result.rest0, info.token0.decimals));
  const rest1 = Number(formatUnits(result.rest1, info.token1.decimals));
  const restUsd = usdgIs0 ? rest0 + rest1 / plan.info.price : rest1 + rest0 * plan.info.price;
  assert.ok(restUsd < 18, `Rest ${restUsd.toFixed(2)} USDG`);
  console.log(`  Rest im Wallet ≈ ${restUsd.toFixed(2)} USDG`);
  assert.equal(result.staked, stake, stake ? 'gestakt' : 'nicht gestakt');
  const range = await ledger.range(BigInt(result.tokenId));
  assert.ok(range, 'Hook kennt die Range');
  assert.equal(getAddress(range.hook), getAddress(info.v4Key.hooks), 'Range im Hook des Pools');
  assert.deepEqual([range.tickLower, range.tickUpper], [plan.tickLower, plan.tickUpper], 'Range wie geplant');
  const holding = await ledger.holding(range, bot.address);
  assert.ok(holding.shares > 0n, 'Anteile im Wallet');
  assert.equal(holding.staked, stake ? holding.shares : 0n, stake ? 'alle Anteile gestakt' : 'nichts gestakt');
  return { info, range };
}

/**
 * Swaps `tokenIn` until the price leaves the range, in steps that grow slowly. Where no other range lies beyond that
 * side, the price runs to the end of the scale and no bot could rebalance: then it goes to the other side (`back`).
 */
async function pushOut(range: FablesRange, tokenIn: string, start: bigint, back?: { token: string; start: bigint }): Promise<number> {
  let amount = start / 20n;
  for (let i = 0; i < 60; i++) {
    await swap(range.key, tokenIn, amount);
    const { tick } = await v4.slot0(range.poolId);
    if (tick < range.tickLower - range.key.tickSpacing || tick >= range.tickUpper + range.key.tickSpacing) {
      const [liquidity] = await v4.feeGrowth(range.poolId);
      if (liquidity > 0n) return tick;
      if (!back) throw new Error('Außerhalb der Range hat der Pool keine Liquidität');
      console.log('  (auf dieser Seite hat der Pool keine Liquidität: der Preis geht auf die andere)');
      return pushOut(range, back.token, back.start);
    }
    amount = (amount * 115n) / 100n;
  }
  throw new Error('Preis bleibt in der Range');
}

const stateFiles = new Map<string, string>();
/** The bot's start command on the fork, with the proxy of this machine for fables.fi's proofs file. */
function startBot(name: string, tokenId: string, testMode: 'ja' | 'nein', extra: Record<string, string> = {}) {
  const stateFile = stateFiles.get(name) ?? join(WORK, `${name}.json`);
  stateFiles.set(name, stateFile);
  const passed = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => /^(https?_proxy|no_proxy|node_use_env_proxy|node_extra_ca_certs|ssl_cert_file)$/i.test(key)),
  ) as Record<string, string>;
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
    cwd: BOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      ...passed,
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
      RPC_URL: RPC,
      DEX,
      TESTMODUS: testMode,
      WARTEZEIT_SEKUNDEN: '0',
      PRUEF_INTERVALL_SEKUNDEN: '5',
      RANGE_BREITE_PROZENT: '3',
      PRIVATE_KEY: botKey,
      POSITION_ID: tokenId,
      ZUSTAND_DATEI: stateFile,
      ENV_DATEI: join(WORK, 'keine.env'),
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const run = {
    child,
    output: '',
    state: () => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as BotState) : undefined),
    exited: new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code))),
  };
  const onData = (chunk: Buffer) => {
    run.output += chunk.toString();
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`  [Bot] ${line}`);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  return run;
}
async function until(run: ReturnType<typeof startBot>, done: () => boolean, ms: number) {
  const started = Date.now();
  while (!done() && run.child.exitCode === null) {
    if (Date.now() - started > ms) {
      run.child.kill('SIGKILL');
      throw new Error('Zeitüberschreitung');
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  run.child.kill('SIGINT');
  assert.equal(await run.exited, 0, 'Bot beendet sauber');
}

/**
 * After a rebalance: the old range empty with its fees claimed, the new one around the price, the rest as booked.
 * `booked` is the bot's own rest before the run (a compound's rest stays the bot's and is counted again).
 */
async function checkRebalanced(
  old: FablesRange,
  state: BotState,
  before: bigint[],
  tokens: string[],
  staked: boolean,
  booked: [bigint, bigint] = [0n, 0n],
) {
  const next = BigInt(state.tokenId!);
  assert.notEqual(next, old.id, 'neue Range');
  const range = (await ledger.range(next))!;
  assert.ok(range, 'Hook kennt die neue Range');
  assert.equal(range.poolId, old.poolId, 'derselbe Pool');
  const { tick } = await v4.slot0(range.poolId);
  assert.ok(range.tickLower <= tick && tick < range.tickUpper, 'neue Range enthält den Preis');
  const holding = await ledger.holding(range, bot.address);
  assert.ok(holding.shares > 0n, 'Anteile der neuen Range');
  assert.equal(holding.staked, staked ? holding.shares : 0n, staked ? 'neue Anteile gestakt' : 'neue Anteile nicht gestakt');
  const gone = await ledger.holding(old, bot.address);
  assert.deepEqual([gone.shares, gone.staked, gone.owed0, gone.owed1], [0n, 0n, 0n, 0n], 'alte Range leer, Gebühren abgeholt');
  const after = [(await erc20(tokens[0]!).balanceOf(bot.address)) as bigint, (await erc20(tokens[1]!).balanceOf(bot.address)) as bigint];
  assert.equal(after[0]! - before[0]!, BigInt(state.leftover0) - booked[0], 'Rest token0 = Wallet-Änderung');
  assert.equal(after[1]! - before[1]!, BigInt(state.leftover1) - booked[1], 'Rest token1 = Wallet-Änderung');
  return range;
}
const balances = async (tokens: string[]) => Promise.all(tokens.map(async (token) => (await erc20(token).balanceOf(bot.address)) as bigint));
const results: string[] = [];
/** FABLES_TEIL=cbbtc | gld | stream | eth | pons: only that part (each on its own fork, E2E_PORT: they can run side by side). */
const part = process.env.FABLES_TEIL;
const runs = (name: 'cbbtc' | 'gld' | 'stream' | 'eth' | 'pons') => !part || part === name;
/** The first range of USDG/GLD: the start command keeps its POSITION_ID (its state names the current one). */
let gldFirstId: string | undefined;

// ------------------------------------------------------------------ 1. USDG/cbBTC: staked, rebalance
if (runs('cbbtc')) {
  const { info, range } = await create(CBBTC, true);
  assert.ok(FABLES_CURRENT_HOOKS.map((hook) => getAddress(hook)).includes(getAddress(range.hook)), 'Hook des aktuellen Builds');
  const tokens = [info.token0.address, info.token1.address];
  // USDG buys cbBTC: the price falls out of the range
  const moved = await pushOut(range, USDG, parseUnits('20000', 6));
  const before = await balances(tokens);
  const run = startBot('cbbtc', range.id.toString(), 'nein');
  await until(run, () => run.state()?.history.length === 1 && !run.state()?.rebalance, 600_000);
  const state = run.state()!;
  const next = await checkRebalanced(range, state, before, tokens, true);
  assert.match(run.output, /Position staken \(verdient FABLES statt Handelsgebühren\)/, 'neue Anteile gestakt');
  assert.ok(!/gescheitert|Fehler/i.test(run.output), 'ohne Fehler');
  // observed: the start line names Fables and the staked shares (the fee APR comes after ten minutes of measuring)
  const observe = startBot('cbbtc', range.id.toString(), 'ja');
  await until(observe, () => /Im Bereich/.test(observe.output), 120_000);
  assert.match(observe.output, /USDG\/cbBTC, Fables, dynamische Gebühr, Tick-Spacing \d+, gestakt \(verdient FABLES statt Handelsgebühren\)/);
  results.push(
    `USDG/cbBTC (Hook ${range.hook.slice(0, 8)}…): angelegt und gestakt, Preis auf Tick ${moved} geschoben, Rebalance ` +
      `in Range ${next.tickLower}..${next.tickUpper} (gestakt), Rest ${formatUnits(BigInt(state.leftover0), info.token0.decimals)} ` +
      `${info.token0.symbol} und ${formatUnits(BigInt(state.leftover1), info.token1.decimals)} ${info.token1.symbol}`,
  );
}

// ------------------------------------------------------------------ 2. USDG/GLD: unstaked, compound, rebalance staked
if (runs('gld')) {
  const { info, range } = await create(GLD, false);
  gldFirstId = range.id.toString();
  assert.ok(FABLES_LEGACY_HOOKS.map((hook) => getAddress(hook)).includes(getAddress(range.hook)), 'Hook des alten Builds');
  const tokens = [info.token0.address, info.token1.address];
  // swaps back and forth inside the range: the position earns fees
  const gldDecimals = Number(await erc20(GLD).decimals());
  await give(GLD, whale.address, parseUnits('400', gldDecimals));
  for (let i = 0; i < 10; i++) {
    await thereAndBack(range.key, GLD, parseUnits('5000', 6));
  }
  const sharesBefore = (await ledger.holding(range, bot.address)).shares;
  const compound = startBot('gld', range.id.toString(), 'nein', { AUTO_COMPOUND_STUNDEN: '0.001', STAKEN: 'nein' });
  await until(compound, () => run2Done(compound), 300_000);
  const afterCompound = compound.state()!;
  assert.equal(afterCompound.history.at(-1)?.kind, 'compound', 'Compound im Verlauf');
  assert.equal(afterCompound.tokenId, range.id.toString(), 'Compound behält die Range');
  const held = await ledger.holding(range, bot.address);
  assert.ok(held.shares > sharesBefore, `Anteile eingezahlt (${sharesBefore} → ${held.shares})`);
  assert.deepEqual([held.owed0, held.owed1], [0n, 0n], 'Gebühren abgeholt');
  assert.match(compound.output, /Gebühren abholen/);
  // out of the range, then a rebalance that stakes (the legacy hook's stake has 4 arguments)
  const moved = await pushOut(range, GLD, parseUnits('5', gldDecimals), { token: USDG, start: parseUnits('1600', 6) });
  const before = await balances(tokens);
  const run = startBot('gld', range.id.toString(), 'nein', { STAKEN: 'ja' });
  await until(run, () => run.state()?.history.length === 2 && !run.state()?.rebalance, 600_000);
  const state = run.state()!;
  const booked: [bigint, bigint] = [BigInt(afterCompound.leftover0), BigInt(afterCompound.leftover1)];
  const next = await checkRebalanced(range, state, before, tokens, true, booked);
  results.push(
    `USDG/GLD (alter Hook ${range.hook.slice(0, 8)}…): ungestakt angelegt, Compound der Gebühren (Anteile +` +
      `${((Number(held.shares) / Number(sharesBefore) - 1) * 100).toFixed(2)} %), Preis auf Tick ${moved}, Rebalance in Range ` +
      `${next.tickLower}..${next.tickUpper} und gestakt`,
  );
}
// ------------------------------------------------------------------ 2b. the same position: claim, decrease, increase
if (runs('gld')) {
  const stateFile = stateFiles.get('gld')!;
  const first = JSON.parse(readFileSync(stateFile, 'utf8')) as BotState & { positionId?: string };
  const lines: string[] = [];
  const out = {
    log: (m: string) => (lines.push(m), console.log(`  [App] ${m}`)),
    warn: (m: string) => (lines.push(m), console.log(`  [App WARNUNG] ${m}`)),
    notify: async (m: string) => void (lines.push(m), console.log(`  [App MELDUNG] ${m}`)),
  };
  const cfg = readConfig({
    RPC_URL: RPC,
    DEX,
    TESTMODUS: 'nein',
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    RANGE_BREITE_PROZENT: '3',
    PRIVATE_KEY: botKey,
    POSITION_ID: process.env.FABLES_GLD_ID ?? gldFirstId!,
    ZUSTAND_DATEI: stateFile,
    ENV_DATEI: join(WORK, 'keine.env'),
  });
  cfg.positionManager ||= contracts.positionManager;
  cfg.swapRouter ||= contracts.swapRouter;
  cfg.quoter ||= contracts.quoter;
  cfg.stateView ||= contracts.stateView;
  cfg.maxGasGwei = 0;
  const p = new JsonRpcProvider(RPC, network, { staticNetwork: network, pollingInterval: 100, cacheTimeout: -1 });
  const signer = new Wallet(botKey, p);
  const fetchJson = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(60_000) })).json();
  const app = new Rebalancer(cfg, new Chain(p, signer, BigInt(CHAIN_ID), out.log), new StateStore(fileDocument(stateFile)), out, signer.address, {
    fetchJson,
  });
  await app.init();
  const range = (await ledger.range(BigInt(first.tokenId!)))!;
  const run = async (kind: string) => {
    for (let i = 0; i < 6 && (i === 0 || app.status().rebalance); i++) await app.tick();
    const state = JSON.parse(readFileSync(stateFile, 'utf8')) as BotState;
    assert.equal(state.rebalance, undefined, `${kind} fertig`);
    assert.equal(state.history.at(-1)?.kind, kind, `${kind} im Verlauf`);
  };
  // the bot's last top-up swapped inside its own new range: those few fees may be there, a first claim takes them
  app.requestClaim();
  await app.tick();
  const start = await ledger.holding(range, bot.address);
  assert.equal(start.staked, start.shares, 'gestakt vor den Aufträgen');
  assert.deepEqual([start.owed0, start.owed1], [0n, 0n], 'nichts mehr offen');
  // staked shares earn no fees (they go to the voters) and the fork's wallet has no FABLES in the stream: nothing to claim
  const historyBefore = (JSON.parse(readFileSync(stateFile, 'utf8')) as BotState).history.length;
  app.requestClaim();
  await app.tick();
  const afterClaim = JSON.parse(readFileSync(stateFile, 'utf8')) as BotState;
  assert.equal(afterClaim.rebalance, undefined, 'kein Auftrag offen');
  assert.equal(afterClaim.history.length, historyBefore, 'nichts abgeholt, kein Eintrag');
  assert.ok(lines.some((line) => /keine offenen Erträge/.test(line)), 'Meldung „keine offenen Erträge“');
  assert.deepEqual(await ledger.holding(range, bot.address), start, 'Abholen ändert die Anteile nicht');
  const before = await balances([USDG, GLD]);
  app.requestDecrease(50);
  await run('decrease');
  const half = await ledger.holding(range, bot.address);
  assert.ok(Math.abs(Number(half.shares) / Number(start.shares) - 0.5) < 0.001, `die Hälfte bleibt (${half.shares} von ${start.shares})`);
  assert.equal(half.staked, half.shares, 'der Rest bleibt gestakt');
  const decreased = await balances([USDG, GLD]);
  assert.ok(decreased[0]! > before[0]! && decreased[1]! > before[1]!, 'beide Token ins Wallet');
  const add = parseUnits('100', 6);
  app.requestIncrease(add, 0n);
  await run('increase');
  const more = await ledger.holding(range, bot.address);
  assert.ok(more.shares > half.shares, 'mehr Anteile');
  assert.equal(more.staked, more.shares, 'wieder ganz gestakt');
  const spent = decreased[0]! - (await balances([USDG, GLD]))[0]!;
  assert.ok(spent >= (add * 98n) / 100n, `die USDG sind eingezahlt (${spent})`);
  results.push(`USDG/GLD: Abholen ohne Erträge (Meldung), Verringern um 50 % (Rest gestakt) und Erhöhen mit 100 USDG (wieder gestakt) über die Aufträge der App`);
}

// ------------------------------------------------------------------ 4. pools with native ETH
/** Gas the bot paid in blocks from..to (the fork mines one block per transaction). */
async function gasPaid(from: number, to: number): Promise<bigint> {
  let paid = 0n;
  for (let n = from; n <= to; n++) {
    const block = await provider.getBlock(n, true);
    for (const tx of block?.prefetchedTransactions ?? []) {
      if (getAddress(tx.from) !== bot.address) continue;
      paid += (await provider.getTransactionReceipt(tx.hash))!.fee;
    }
  }
  return paid;
}
/** The wallet's ETH changed by exactly the gas of its transactions since `start` (no ETH of the pool left over). */
async function onlyGas(start: { block: number; eth: bigint }, what: string) {
  const end = await provider.getBlockNumber();
  const paid = await gasPaid(start.block + 1, end);
  const eth = await provider.getBalance(bot.address);
  assert.equal(start.eth - eth, paid, `${what}: ETH der Wallet nur um das Gas geändert (${formatUnits(start.eth - eth, 18)} ETH, Gas ${formatUnits(paid, 18)})`);
}
const mark = async () => ({ block: await provider.getBlockNumber(), eth: await provider.getBalance(bot.address) });
const ETH_USDG_POOL = '0xbac3aa3b91584a53a579b3c999a56756e954e59247e497bad1d25a4334bde551';
const ETH_PONS_POOL = '0xb59001413cb070e28433826f927b7265a0813213ba21f454d86896cee3cce674';
const PONS = getAddress('0x39dBED3a2bd333467115dE45665cC57F813C4571');
await give(USDG, bot.address, parseUnits('1000', 6));
let ethFirstId: string | undefined;
if (runs('eth')) {
  const start = await mark();
  const { info, range } = await create(v4.weth, false, ETH_USDG_POOL);
  ethFirstId = range.id.toString();
  assert.ok(isNativeCurrency(range.key.currency0), 'Pool mit nativem ETH');
  assert.equal(getAddress(info.token0.address), v4.weth, 'ETH als WETH gebucht');
  assert.ok(FABLES_LEGACY_HOOKS.map((hook) => getAddress(hook)).includes(getAddress(range.hook)), 'Hook des alten Builds');
  // „Position anlegen“: the USDG swapped into WETH, unwrapped for the deposit, the refund wrapped back
  await onlyGas(start, 'Anlegen ETH/USDG');
  const tokens = [info.token0.address, info.token1.address];
  // enough fees that a compound is worth twice its gas (the bot waits below that); the pool's dynamic fee varies
  for (let i = 0; i < 10; i++) {
    await thereAndBack(range.key, v4.weth, parseUnits('12000', 6));
  }
  const fees = await ledger.holding(range, bot.address);
  const sharesBefore = fees.shares;
  const beforeCompound = await balances(tokens);
  const compoundStart = await mark();
  const compound = startBot('eth', range.id.toString(), 'nein', { AUTO_COMPOUND_STUNDEN: '0.001', STAKEN: 'nein' });
  await until(compound, () => run2Done(compound), 300_000);
  const afterCompound = compound.state()!;
  assert.equal(afterCompound.history.at(-1)?.kind, 'compound', 'Compound im Verlauf');
  assert.equal(afterCompound.tokenId, range.id.toString(), 'Compound behält die Range');
  const held = await ledger.holding(range, bot.address);
  assert.ok(held.shares > sharesBefore, `Anteile eingezahlt (${sharesBefore} → ${held.shares})`);
  assert.deepEqual([held.owed0, held.owed1], [0n, 0n], 'Gebühren abgeholt');
  // the fees came as ETH and go into the deposit as they are (no wrap and unwrap in between), a refund of the hook is
  // WETH again: onlyGas and the leftovers below show that every wei of ETH was booked
  assert.match(compound.output, /Gebühren eingesammelt/, 'Gebühren abgeholt');
  if (!/Kein Swap nötig/.test(compound.output)) console.log('  (Compound mit Tausch)');
  else assert.doesNotMatch(compound.output, /in ETH umwandeln \(für die Einzahlung\)/, 'ETH der Gebühren ohne Umweg eingezahlt');
  await onlyGas(compoundStart, 'Compound ETH/USDG');
  const afterCompoundBalances = await balances(tokens);
  assert.equal(afterCompoundBalances[0]! - beforeCompound[0]!, BigInt(afterCompound.leftover0), 'Rest WETH = Wallet-Änderung');
  assert.equal(afterCompoundBalances[1]! - beforeCompound[1]!, BigInt(afterCompound.leftover1), 'Rest USDG = Wallet-Änderung');
  // out of the range (USDG buys ETH), a rebalance that stakes
  const moved = await pushOut(range, USDG, parseUnits('20000', 6));
  const before = await balances(tokens);
  const rebalanceStart = await mark();
  const run = startBot('eth', range.id.toString(), 'nein', { STAKEN: 'ja' });
  await until(run, () => run.state()?.history.length === 2 && !run.state()?.rebalance, 600_000);
  const state = run.state()!;
  const booked: [bigint, bigint] = [BigInt(afterCompound.leftover0), BigInt(afterCompound.leftover1)];
  const next = await checkRebalanced(range, state, before, tokens, true, booked);
  await onlyGas(rebalanceStart, 'Rebalance ETH/USDG');
  assert.ok(!/gescheitert|Fehler/i.test(run.output), 'ohne Fehler');
  results.push(
    `ETH/USDG (natives ETH, alter Hook ${range.hook.slice(0, 8)}…): aus USDG angelegt, Compound der Gebühren in ETH (Anteile +` +
      `${((Number(held.shares) / Number(sharesBefore) - 1) * 100).toFixed(2)} %), Preis auf Tick ${moved}, Rebalance in Range ` +
      `${next.tickLower}..${next.tickUpper} und gestakt; ETH der Wallet jeweils nur ums Gas geändert`,
  );
}
// the same position through the app's requests: decrease 50 %, increase with 100 USDG
if (runs('eth')) {
  const stateFile = stateFiles.get('eth')!;
  const first = JSON.parse(readFileSync(stateFile, 'utf8')) as BotState;
  const lines: string[] = [];
  const out = {
    log: (m: string) => (lines.push(m), console.log(`  [App] ${m}`)),
    warn: (m: string) => (lines.push(m), console.log(`  [App WARNUNG] ${m}`)),
    notify: async (m: string) => void (lines.push(m), console.log(`  [App MELDUNG] ${m}`)),
  };
  const cfg = readConfig({
    RPC_URL: RPC,
    DEX,
    TESTMODUS: 'nein',
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    RANGE_BREITE_PROZENT: '3',
    PRIVATE_KEY: botKey,
    POSITION_ID: ethFirstId!,
    ZUSTAND_DATEI: stateFile,
    ENV_DATEI: join(WORK, 'keine.env'),
  });
  cfg.positionManager ||= contracts.positionManager;
  cfg.swapRouter ||= contracts.swapRouter;
  cfg.quoter ||= contracts.quoter;
  cfg.stateView ||= contracts.stateView;
  cfg.maxGasGwei = 0;
  const p = new JsonRpcProvider(RPC, network, { staticNetwork: network, pollingInterval: 100, cacheTimeout: -1 });
  const signer = new Wallet(botKey, p);
  const app = new Rebalancer(cfg, new Chain(p, signer, BigInt(CHAIN_ID), out.log), new StateStore(fileDocument(stateFile)), out, signer.address, {});
  await app.init();
  const range = (await ledger.range(BigInt(first.tokenId!)))!;
  const run = async (kind: string) => {
    for (let i = 0; i < 8 && (i === 0 || app.status().rebalance); i++) await app.tick();
    const state = JSON.parse(readFileSync(stateFile, 'utf8')) as BotState;
    assert.equal(state.rebalance, undefined, `${kind} fertig`);
    assert.equal(state.history.at(-1)?.kind, kind, `${kind} im Verlauf`);
    return state;
  };
  const startHolding = await ledger.holding(range, bot.address);
  const tokens = [v4.weth, USDG];
  const before = await balances(tokens);
  const decreaseStart = await mark();
  app.requestDecrease(50);
  await run('decrease');
  const half = await ledger.holding(range, bot.address);
  assert.ok(Math.abs(Number(half.shares) / Number(startHolding.shares) - 0.5) < 0.001, `die Hälfte bleibt (${half.shares} von ${startHolding.shares})`);
  assert.equal(half.staked, half.shares, 'der Rest bleibt gestakt');
  const decreased = await balances(tokens);
  assert.ok(decreased[0]! > before[0]! && decreased[1]! > before[1]!, 'WETH und USDG ins Wallet');
  await onlyGas(decreaseStart, 'Verringern ETH/USDG');
  const increaseStart = await mark();
  const add = parseUnits('100', 6);
  app.requestIncrease(0n, add);
  await run('increase');
  const more = await ledger.holding(range, bot.address);
  assert.ok(more.shares > half.shares, 'mehr Anteile');
  assert.equal(more.staked, more.shares, 'wieder ganz gestakt');
  await onlyGas(increaseStart, 'Erhöhen ETH/USDG');
  results.push('ETH/USDG: Verringern um 50 % (WETH und USDG ins Wallet) und Erhöhen mit 100 USDG (wieder gestakt) über die Aufträge der App; ETH nur ums Gas geändert');
}
// ETH/PONS (a hook of the current build): created from ETH, rebalanced
if (runs('pons')) {
  const start = await mark();
  const info = await trader.poolInfo({ chainId: CHAIN_ID, dex: DEX, tokens: [v4.weth, PONS], address: ETH_PONS_POOL });
  // (little: on 1 January 2027 there was not enough in the pool for 0.015 ETH in so narrow a range, which the app refuses)
  assert.ok(info.v4Key && isNativeCurrency(info.v4Key.currency0), 'ETH/PONS mit nativem ETH');
  assert.ok(FABLES_CURRENT_HOOKS.map((hook) => getAddress(hook)).includes(getAddress(info.v4Key.hooks)), 'Hook des aktuellen Builds');
  const plan = await trader.planCreate({ info, amount0: '0.004', amount1: '', rangePercent: RANGE_PERCENT, stake: info.gauge !== undefined });
  console.log(`\n=== Anlegen ETH/PONS (Hook ${info.v4Key.hooks}) ===\n${plan.lines.join('\n')}`);
  const wethBefore = (await erc20(v4.weth).balanceOf(bot.address)) as bigint;
  const result = await trader.create(plan, log);
  const range = (await ledger.range(BigInt(result.tokenId)))!;
  assert.ok((await ledger.holding(range, bot.address)).shares > 0n, 'Anteile im Wallet');
  // ETH paid: only what the plan wrapped (the WETH of the wallet goes first) and the gas; the unwrap for the deposit and
  // the refund wrapped back cancel out exactly
  const paid = await gasPaid(start.block + 1, await provider.getBlockNumber());
  assert.equal(start.eth - (await provider.getBalance(bot.address)), plan.wrap + paid, `ETH: ${formatUnits(plan.wrap, 18)} umgewandelt plus Gas`);
  console.log(`  WETH vorher ${formatUnits(wethBefore, 18)}, nachher ${formatUnits((await erc20(v4.weth).balanceOf(bot.address)) as bigint, 18)}`);
  const tokens = [info.token0.address, info.token1.address];
  // (small steps: the pool is thin, and more than 2 % beside the market the bot rightly waits)
  const moved = await pushOut(range, v4.weth, parseEther('0.02'));
  const before = await balances(tokens);
  const rebalanceStart = await mark();
  const run = startBot('pons', range.id.toString(), 'nein', { STAKEN: info.gauge ? 'ja' : 'nein' });
  await until(run, () => run.state()?.history.length === 1 && !run.state()?.rebalance, 600_000);
  const state = run.state()!;
  const next = await checkRebalanced(range, state, before, tokens, !!info.gauge);
  await onlyGas(rebalanceStart, 'Rebalance ETH/PONS');
  results.push(
    `ETH/PONS (natives ETH, aktueller Hook ${range.hook.slice(0, 8)}…): aus 0,004 ETH angelegt${info.gauge ? ' und gestakt' : ''}, Preis auf Tick ` +
      `${moved}, Rebalance in Range ${next.tickLower}..${next.tickUpper}; ETH nur ums Gas geändert`,
  );
}

function run2Done(run: ReturnType<typeof startBot>): boolean {
  const state = run.state();
  return state?.history.length === 1 && !state.rebalance;
}

// ------------------------------------------------------------------ 3. FABLES from the stream, for a wallet of the file
if (runs('stream')) {
  const fetchJson = async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    assert.equal(response.status, 200, `${url}: HTTP ${response.status}`);
    return response.json();
  };
  const stream = new FablesStream(provider, fetchJson);
  const file = await stream.proofs();
  const streamContract = new Contract(FABLES_STREAM, FABLES_STREAM_ABI, provider);
  let claimer: { address: string; owed: bigint } | undefined;
  const leaves = [...file.leaves.entries()];
  for (let i = 0; i < leaves.length && !claimer; i += 50) {
    const batch = leaves.slice(i, i + 50);
    const claimed = await Promise.all(batch.map(([, leaf]) => streamContract.claimedOf(streamKey(leaf.kind, leaf.id)) as Promise<bigint>));
    for (let j = 0; j < batch.length; j++) {
      const owed = batch[j]![1].cumulative - claimed[j]!;
      // a plain wallet (no code) with at least one FABLES open
      if (owed >= parseEther('1') && (await provider.getCode(batch[j]![0])) === '0x') {
        claimer = { address: getAddress(batch[j]![0]), owed };
        break;
      }
    }
  }
  assert.ok(claimer, `eine Wallet mit offenen FABLES in ${FABLES_PROOFS_URL}`);
  const owed = await stream.owed(claimer.address);
  assert.equal(owed.amount, claimer.owed, 'App rechnet dasselbe wie die Kette');
  await provider.send('anvil_impersonateAccount', [claimer.address]);
  await provider.send('anvil_setBalance', [claimer.address, `0x${parseEther('1').toString(16)}`]);
  const before = (await erc20(FABLES_TOKEN).balanceOf(claimer.address)) as bigint;
  await mined((await provider.getSigner(claimer.address)).sendTransaction({ to: FABLES_STREAM, data: streamClaimCall(owed.leaf!) }));
  const got = ((await erc20(FABLES_TOKEN).balanceOf(claimer.address)) as bigint) - before;
  assert.equal(got, owed.amount, 'FABLES wie berechnet ins Wallet');
  assert.equal((await stream.owed(claimer.address)).amount, 0n, 'danach nichts mehr offen');
  results.push(`FABLES: Beweis-Datei (${file.leaves.size} Wallets, asOf ${file.asOf}), ${formatUnits(got, 18)} FABLES für eine Wallet daraus abgeholt`);
}

console.log(`\n✔ Fables-Fork (Robinhood Chain):\n${results.map((line) => `  • ${line}`).join('\n')}`);
process.exit(0);

// The bot with Pharaoh V3 (Avalanche) on a local fork of the chain (no real money: anvil copies the chain state,
// every transaction stays local). Checks the addresses of dexes.ts (the start command takes them from there), the
// Pharaoh calls of src/dex-adapter.ts against the deployed bytecode (positions without nonce, mint without start
// price, factory through the pool deployer, router and QuoterV2 with tick spacing) and the PHAR rewards: a narrow
// position in the real WAVAX/USDC pool earns PHAR while the fork's clock runs an hour, a large swap moves the price
// out of its range, the bot withdraws it, claims the PHAR in the same transaction, swaps them and mints a new
// position around the price.
// Usage: npm run e2e:pharaoh-fork (FORK_URL overrides the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, MaxUint256, Network, getAddress, keccak256, parseEther, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { PHARAOH_FACTORY_ABI, PHARAOH_POSITION_MANAGER_ABI, PHARAOH_ROUTER_ABI } from '../src/abis.ts';
import { dexAdapter, factoryOf } from '../src/dex-adapter.ts';
import { dexContracts } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { KEYS, TestWallet } from './deploy.ts';

const CHAIN_ID = '43114';
const WAVAX = '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7';
const USDC = '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E'; // Circle's USDC: balances at slot 9
const SPACING = 10;
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8554);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'pharaoh-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// public RPCs limit the requests: anvil retries a refused one after a pause instead of failing
const anvil = spawn(
  ANVIL,
  [
    '--fork-url',
    process.env.FORK_URL ?? 'https://avalanche-c-chain-rpc.publicnode.com',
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
const network = new Network('fork-avalanche', BigInt(CHAIN_ID));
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

const adapter = dexAdapter('pharaoh-v3');
const contracts = dexContracts('pharaoh-v3', CHAIN_ID)!;
const rewards = adapter.positionRewards!;
const bot = new TestWallet(KEYS[5]!, provider);
const whale = new TestWallet(KEYS[6]!, provider);
const npm = new Contract(contracts.positionManager, PHARAOH_POSITION_MANAGER_ABI, bot);
const factoryAddress = await factoryOf(adapter, contracts.positionManager, provider);
assert.equal(await factoryOf(adapter, contracts.swapRouter, provider), factoryAddress, 'Router gehört zur selben Factory');
const factory = new Contract(factoryAddress, PHARAOH_FACTORY_ABI, provider);
assert.ok((await adapter.keys(factory)).includes(SPACING), 'Tick-Spacing 10 freigeschaltet');
const poolAddress = await adapter.poolOf(factory, WAVAX, USDC, SPACING);
const pool = adapter.pool(poolAddress, provider);
assert.equal(getAddress(await pool.token0()), WAVAX, 'token0 ist WAVAX');
const gauge = await rewards.gaugeOf(poolAddress, provider);
const phar = getAddress(contracts.rewardToken!);
assert.ok((await rewards.tokens(gauge, provider)).includes(phar), 'Gauge zahlt PHAR');
const erc20 = (address: string, signer = bot) =>
  new Contract(
    address,
    [
      'function balanceOf(address) view returns (uint256)',
      'function approve(address,uint256) returns (bool)',
      'function deposit() payable',
    ],
    signer,
  );
const wavax = erc20(WAVAX);
const usdc = erc20(USDC);
const pharToken = erc20(phar);

// AVAX for gas and the position, wrapped; USDC written into Circle's balance slot
const avaxIn = parseEther('100');
await provider.send('anvil_setBalance', [bot.address, toBeHex(avaxIn + parseEther('20'))]);
await mined(wavax.deposit({ value: avaxIn }));
const usdcSlot = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [bot.address, 9]));
await provider.send('anvil_setStorageAt', [USDC, usdcSlot, zeroPadValue(toBeHex(parseUnits('1000', 6)), 32)]);

// a narrow position around the price (two tick spacings): it earns PHAR while in range
const { tick } = await pool.slot0();
const lower = Math.floor(Number(tick) / SPACING) * SPACING - SPACING;
const upper = lower + 3 * SPACING;
await mined(wavax.approve(contracts.positionManager, MaxUint256));
await mined(usdc.approve(contracts.positionManager, MaxUint256));
const receipt = await mined(
  npm.mint({
    token0: WAVAX,
    token1: USDC,
    tickSpacing: SPACING,
    tickLower: lower,
    tickUpper: upper,
    amount0Desired: avaxIn,
    amount1Desired: parseUnits('1000', 6),
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
  }),
);
await mined(wavax.approve(contracts.positionManager, 0n));
await mined(usdc.approve(contracts.positionManager, 0n));
const id = BigInt(receipt.logs.find((l) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER)!.topics[3]!);
const read = await npm.positions(id);
assert.equal(Number(read.tickSpacing), SPACING, 'positions() ohne nonce/operator gelesen');
console.log(`Position #${id} im echten Pool ${poolAddress}, Tick ${tick}, Bereich ${lower}..${upper}, Gauge ${gauge}`);

// an hour in range: the gauge owes the position PHAR
await provider.send('evm_increaseTime', [3600]);
await provider.send('evm_mine', []);
const earned = await rewards.earned(gauge, phar, id, provider);
assert.ok(earned > 0n, 'PHAR nach einer Stunde im Bereich');
console.log(`Offene PHAR nach einer Stunde: ${Number(earned) / 1e18}`);

// someone sells a lot of AVAX: the price leaves the narrow range
const sell = parseEther('20000');
await provider.send('anvil_setBalance', [whale.address, toBeHex(sell + parseEther('10'))]);
await mined(erc20(WAVAX, whale).deposit({ value: sell }));
await mined(erc20(WAVAX, whale).approve(contracts.swapRouter, sell));
await mined(
  new Contract(contracts.swapRouter, PHARAOH_ROUTER_ABI, whale).exactInputSingle({
    tokenIn: WAVAX,
    tokenOut: USDC,
    tickSpacing: SPACING,
    recipient: whale.address,
    deadline: 2n ** 40n,
    amountIn: sell,
    amountOutMinimum: 0n,
    sqrtPriceLimitX96: 0n,
  }),
);
const moved = Number((await pool.slot0()).tick);
assert.ok(moved < lower, `Preis unter dem Bereich (Tick ${moved})`);
const before = [await wavax.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
const pharBefore = (await pharToken.balanceOf(bot.address)) as bigint;

const stateFile = join(WORK, 'fork.json');
const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
  cwd: BOT,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    RPC_URL: RPC,
    DEX: 'pharaoh-v3',
    TESTMODUS: 'nein',
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    RANGE_BREITE_PROZENT: '3',
    PRIVATE_KEY: KEYS[5]!,
    POSITION_ID: id.toString(),
    ZUSTAND_DATEI: stateFile,
    ENV_DATEI: join(WORK, 'keine.env'),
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
    throw new Error('Zeitüberschreitung');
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
assert.equal(Number(position.tickSpacing), SPACING, 'derselbe Pool');
assert.equal(getAddress(await npm.ownerOf(next)), bot.address);
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.equal(await rewards.earned(gauge, phar, id, provider), 0n, 'PHAR der alten Position abgeholt');
assert.match(output, /PHAR-Rewards erhalten/, 'PHAR beim Abziehen erhalten');
assert.match(output, /Liquidität abziehen, Gebühren und PHAR-Rewards einsammeln/);
assert.equal((await pharToken.balanceOf(bot.address)) as bigint, pharBefore, 'PHAR getauscht, nichts bleibt im Wallet');
assert.ok(!output.includes('Quoter nicht verfügbar'), 'Quotes mit dem QuoterV2 von Pharaoh');
const after = [await wavax.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest WAVAX = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest USDC = Wallet-Änderung');
// the new position in range, observed: the gauge's PHAR of this week in its APR (every position in range earns them)
const observeFile = join(WORK, 'beobachten.json');
const observe = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
  cwd: BOT,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    RPC_URL: RPC,
    DEX: 'pharaoh-v3',
    TESTMODUS: 'ja',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    PRIVATE_KEY: KEYS[5]!,
    POSITION_ID: next.toString(),
    ZUSTAND_DATEI: observeFile,
    ENV_DATEI: join(WORK, 'keine.env'),
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let observed = '';
const onObserved = (chunk: Buffer) => {
  observed += chunk.toString();
  for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`  [Bot] ${line}`);
};
observe.stdout.on('data', onObserved);
observe.stderr.on('data', onObserved);
const observeExit = new Promise<number | null>((resolve) => observe.on('exit', (code) => resolve(code)));
const watched = Date.now();
while (!/APR jetzt/.test(observed) && observe.exitCode === null && Date.now() - watched < 120_000) await new Promise((resolve) => setTimeout(resolve, 250));
observe.kill('SIGINT');
assert.equal(await observeExit, 0, 'Bot (beobachten) beendet sauber');
const aprLine = observed.split('\n').find((line) => line.includes('APR jetzt'));
const aprMatch = aprLine ? /PHAR-Rewards \(an der Position\) ([\d.,]+) %/.exec(aprLine) : null;
assert.ok(aprMatch, `APR-Zeile mit PHAR: ${aprLine}`);
const pharApr = Number(aprMatch[1]!.replace(/\./g, '').replace(',', '.'));
assert.ok(pharApr > 0, `PHAR-APR der neuen Position über 0 (${aprMatch[1]} %)`);
console.log(`PHAR-APR der neuen Position: ${aprMatch[1]} % (Rate des Gauges dieser Woche)`);

console.log(
  `\n✔ Pharaoh-Fork: Position #${id} -> #${next} im echten Pool, Adressen aus dexes.ts, PHAR abgeholt und getauscht, ` +
    `Rest ${state.leftover0} wei WAVAX und ${state.leftover1} USDC-Einheiten`,
);
process.exit(0);

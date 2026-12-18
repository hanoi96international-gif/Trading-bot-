// The bot with PancakeSwap V3 and its CAKE farm (MasterChef V3) on a local fork of BNB Chain (no real money: anvil
// copies the chain state, every transaction stays local). Checks the MasterChef and CAKE of dexes.ts (the start
// command takes them from there), the selectors of src/masterchef.ts against the MasterChef's code, and the farm: a
// narrow position in the real USDT/WBNB 0.05 % pool goes into the real MasterChef (safeTransferFrom of the NFT, as the
// app does it), earns CAKE while the fork's clock runs an hour, a large swap moves the price out of its range, the bot
// takes the position out of the farm together with its CAKE (one transaction), withdraws, swaps the CAKE, mints a new
// position around the price and brings it into the farm again. Then the APR the bot shows, and an auto-compound that
// harvests CAKE and fees and pays them in through the MasterChef without leaving the farm.
// Usage: npm run e2e:pancake-farm-fork (FORK_URL overrides the RPC, E2E_PORT the port)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, Interface, JsonRpcProvider, MaxUint256, Network, ZeroAddress, getAddress, parseEther } from 'ethers';
import { PANCAKE_ROUTER_ABI, UNISWAP_POSITION_MANAGER_ABI } from '../src/abis.ts';
import { chefGaugeOf, farmedPositions, LM_POOL_ABI, MASTERCHEF_V3_ABI, MasterChef, stakeData } from '../src/masterchef.ts';
import { dexAdapter, factoryOf } from '../src/dex-adapter.ts';
import { dexContracts, dexInfo } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

const CHAIN_ID = '56';
const DEX = 'pancake-v3';
const WBNB = '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c';
const USDT = '0x55d398326f99059fF775485246999027B3197955';
/** USDT/WBNB 0.05 %: a farm with a large share of the CAKE (pid 5, 18.12.2026: 1205 of 10186 allocation points). */
const FEE = 500;
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8556);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'pancake-farm-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// public RPCs limit the requests: anvil retries a refused one after a pause instead of failing
const anvil = spawn(
  ANVIL,
  [
    '--fork-url',
    process.env.FORK_URL ?? 'https://bsc-rpc.publicnode.com',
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

const adapter = dexAdapter(DEX);
const symbol = dexInfo(DEX).farming!;
assert.equal(symbol, 'CAKE');
const contracts = dexContracts(DEX, CHAIN_ID)!;
const chefAddress = getAddress(contracts.masterChef!);
const cake = getAddress(contracts.rewardToken!);
const bot = new TestWallet(KEYS[5]!, provider);
const whale = new TestWallet(KEYS[6]!, provider);
const npm = new Contract(contracts.positionManager, UNISWAP_POSITION_MANAGER_ABI, bot);
// the well-known test keys carry EIP-7702 delegations on real chains (sweepers whose onERC721Received passes an NFT
// on): the fork's test wallets must be plain accounts, or the MasterChef's safeTransferFrom back to the wallet reverts
for (const wallet of [bot, whale]) await provider.send('anvil_setCode', [wallet.address, '0x']);
const factoryAddress = await factoryOf(adapter, contracts.positionManager, provider);
assert.equal(await factoryOf(adapter, contracts.swapRouter, provider), factoryAddress, 'Router gehört zur selben Factory');
const factory = new Contract(factoryAddress, adapter.factoryAbi, provider);
const poolAddress = await adapter.poolOf(factory, WBNB, USDT, FEE);
assert.notEqual(poolAddress, ZeroAddress, 'Pool gefunden');
const pool = adapter.pool(poolAddress, provider);
const token0 = getAddress(await pool.token0());
const token1 = getAddress(await pool.token1());
const spacing = Number(await pool.tickSpacing());

/**
 * True if the code compares against the selector of `fragment` in its dispatcher: the selector is pushed as a
 * constant (PUSH4, or a shorter PUSH where it starts with zero bytes: withdraw(uint256,address) is 0x00f714ce).
 */
function dispatches(code: string, fragment: unknown): boolean {
  let selector = (fragment as { selector: string }).selector.slice(2);
  while (selector.startsWith('00')) selector = selector.slice(2);
  const push = (0x5f + selector.length / 2).toString(16);
  return code.includes(`${push}${selector}`);
}
const signature = (fragment: unknown) => (fragment as { format(): string }).format();

// the MasterChef of dexes.ts: its code has every function the app calls, it farms for the position manager and pays
// CAKE, and the pool's farm is the one the adapter names
const code = await provider.getCode(chefAddress);
for (const fragment of new Interface(MASTERCHEF_V3_ABI).fragments) {
  if (fragment.type === 'function') assert.ok(dispatches(code, fragment), `MasterChef hat ${signature(fragment)}`);
}
const chefRead = new Contract(chefAddress, MASTERCHEF_V3_ABI, provider);
assert.equal(getAddress(await chefRead.CAKE()), cake, 'CAKE des MasterChefs');
const chef = (await MasterChef.connect(CHAIN_ID, contracts.positionManager, provider))!;
assert.ok(chef, 'MasterChef farmt für den Position-Manager');
assert.equal(await chefGaugeOf(poolAddress, provider), chefAddress, 'Adapter nennt den MasterChef als Farm des Pools');
assert.ok(await chef.active(poolAddress), 'Farm des Pools zahlt CAKE');
const lmPool = getAddress(await new Contract(poolAddress, ['function lmPool() view returns (address)'], provider).lmPool());
const lmCode = await provider.getCode(lmPool);
for (const fragment of new Interface(LM_POOL_ABI).fragments) assert.ok(dispatches(lmCode, fragment), `LM-Pool hat ${signature(fragment)}`);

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
const router = (signer: TestWallet) => new Contract(contracts.swapRouter, PANCAKE_ROUTER_ABI, signer);
const swap = (signer: TestWallet, tokenIn: string, tokenOut: string, amountIn: bigint, limit = 0n) =>
  mined(
    router(signer).exactInputSingle({
      tokenIn,
      tokenOut,
      fee: FEE,
      recipient: signer.address,
      deadline: 2n ** 40n,
      amountIn,
      amountOutMinimum: 0n,
      sqrtPriceLimitX96: limit,
    }),
  );

// the whale: plenty of WBNB for small swaps (the liquidity mining pool books CAKE at every swap) and the big one
const sell = parseEther('20000');
await provider.send('anvil_setBalance', [whale.address, `0x${(sell + parseEther('100')).toString(16)}`]);
await mined(erc20(WBNB, whale).deposit({ value: sell + parseEther('10') }));
await mined(erc20(WBNB, whale).approve(contracts.swapRouter, MaxUint256));
/** A small swap: the pool books the CAKE of the time passed (the liquidity mining pool's views do not). */
const poke = () => swap(whale, WBNB, USDT, parseEther('0.001'));

// 4 BNB, wrapped; half of it swapped to USDT in the pool itself
const amount = parseEther('4');
await provider.send('anvil_setBalance', [bot.address, `0x${(amount + parseEther('5')).toString(16)}`]);
await mined(erc20(WBNB).deposit({ value: amount }));
await mined(erc20(WBNB).approve(contracts.swapRouter, amount / 2n));
await swap(bot, WBNB, USDT, amount / 2n);

// a narrow position around the price (three tick spacings)
const { tick } = await pool.slot0();
const lower = Math.floor(Number(tick) / spacing) * spacing - spacing;
const upper = lower + 3 * spacing;
const balance0 = (await erc20(token0).balanceOf(bot.address)) as bigint;
const balance1 = (await erc20(token1).balanceOf(bot.address)) as bigint;
await mined(erc20(token0).approve(contracts.positionManager, MaxUint256));
await mined(erc20(token1).approve(contracts.positionManager, MaxUint256));
const receipt = await mined(
  bot.sendTransaction({
    to: contracts.positionManager,
    data: adapter.mintData({
      token0,
      token1,
      key: FEE,
      tickLower: lower,
      tickUpper: upper,
      amount0Desired: balance0,
      amount1Desired: balance1,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: bot.address,
      deadline: 2n ** 40n,
    }),
  }),
);
await mined(erc20(token0).approve(contracts.positionManager, 0n));
await mined(erc20(token1).approve(contracts.positionManager, 0n));
const id = BigInt(
  receipt.logs.find((l) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER)!.topics[3]!,
);

// into the farm as the app does it: the NFT goes to the MasterChef, which books it for the wallet
await mined(bot.sendTransaction({ to: contracts.positionManager, data: stakeData(bot.address, chefAddress, id) }));
assert.equal(getAddress(await npm.ownerOf(id)), chefAddress, 'NFT im MasterChef');
assert.equal(await chef.userOf(id), bot.address, 'MasterChef bucht die Position für die Wallet');
assert.deepEqual(await farmedPositions(chefAddress, provider, bot.address), [id], 'MasterChef listet die Position der Wallet');
const rates = await chef.rates(poolAddress);
assert.ok(rates.cakePerSecond > 0, 'Farm zahlt gerade CAKE');
console.log(
  `Position #${id} im echten Pool ${poolAddress} (Tick ${tick}, Bereich ${lower}..${upper}) im MasterChef ${chefAddress}, ` +
    `${((rates.cakePerSecond * 86400) / 1e18).toFixed(1)} CAKE/Tag für die ganze Farm`,
);

// an hour in range: the farm owes the position CAKE
await provider.send('evm_increaseTime', [3600]);
await provider.send('evm_mine', []);
await poke();
const pending = await chef.pendingCake(id);
assert.ok(pending > 0n, 'CAKE nach einer Stunde im Bereich');
console.log(`Offene CAKE nach einer Stunde: ${Number(pending) / 1e18}`);

// someone sells a lot of WBNB: the price leaves the range (the swap stops at the limit price)
const down = WBNB === token0;
const margin = 2 * spacing;
await swap(whale, WBNB, USDT, sell, sqrtPriceX96AtTick(down ? lower - margin : upper + margin));
const moved = Number((await pool.slot0()).tick);
assert.ok(down ? moved < lower : moved >= upper, `Preis außerhalb des Bereichs (Tick ${moved})`);
const before = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
const cakeBefore = (await erc20(cake).balanceOf(bot.address)) as bigint;
const gasBefore = await provider.getBalance(bot.address);

const stateFile = join(WORK, 'fork.json');
/** The bot's start command on the fork (TESTMODUS ja: it only observes). */
function startBot(tokenId: bigint, testMode: 'ja' | 'nein', extra: Record<string, string> = {}) {
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
    cwd: BOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      RPC_URL: RPC,
      DEX,
      TESTMODUS: testMode,
      WARTEZEIT_SEKUNDEN: '0',
      PRUEF_INTERVALL_SEKUNDEN: '5',
      RANGE_BREITE_PROZENT: '3',
      PRIVATE_KEY: KEYS[5]!,
      POSITION_ID: tokenId.toString(),
      ZUSTAND_DATEI: stateFile,
      ENV_DATEI: join(WORK, 'keine.env'),
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const run = { child, output: '', exited: new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code))) };
  const onData = (chunk: Buffer) => {
    run.output += chunk.toString();
    for (const line of chunk.toString().split('\n')) if (line.trim()) console.log(`  [Bot] ${line}`);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  return run;
}
const readState = () => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as BotState) : undefined);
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

// the rebalance: out of the farm with the CAKE, withdraw, swap the CAKE and the tokens, mint, into the farm again
const run = startBot(id, 'nein');
await until(run, () => readState()?.history.length === 1 && !readState()?.rebalance, 600_000);
const state = readState()!;
const next = BigInt(state.tokenId!);
assert.notEqual(next, id, 'neue Position');
const position = await npm.positions(next);
const now = Number((await pool.slot0()).tick);
assert.ok(Number(position.tickLower) <= now && now < Number(position.tickUpper), 'neuer Bereich enthält den Preis');
assert.equal(adapter.positionKey(position), FEE, 'derselbe Pool');
assert.equal(getAddress(await npm.ownerOf(next)), chefAddress, 'neue Position im MasterChef');
assert.equal(await chef.userOf(next), bot.address, 'für die Wallet gebucht');
assert.equal(getAddress(await npm.ownerOf(id)), bot.address, 'alte Position zurück im Wallet');
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.equal(await chef.userOf(id), ZeroAddress, 'alte Position nicht mehr in der Farm');
const cakeLine = /CAKE-Rewards erhalten: ([\d.,]+) CAKE/i.exec(run.output);
assert.ok(cakeLine, 'CAKE beim Verlassen der Farm erhalten');
assert.match(run.output, /aus der Farm nehmen/, 'Schritt „aus der Farm nehmen“');
assert.match(run.output, /in die Farm bringen/, 'Schritt „in die Farm bringen“');
assert.match(run.output, /CAKE getauscht/, 'CAKE in die Pool-Tokens getauscht');
assert.equal((await erc20(cake).balanceOf(bot.address)) as bigint, cakeBefore, 'CAKE getauscht, nichts bleibt im Wallet');
const after = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest token0 = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest token1 = Wallet-Änderung');
const gasRebalance = gasBefore - (await provider.getBalance(bot.address));

// the new position in range, observed: what the farm pays it and the fees. The start command keeps the first
// POSITION_ID, as the .env of a user does (another one would start a new state)
const observe = startBot(id, 'ja');
await until(observe, () => /APR jetzt/.test(observe.output), 120_000);
const aprLine = observe.output.split('\n').find((line) => line.includes('APR jetzt'));
assert.ok(aprLine, 'APR-Zeile beim Start');
const aprMatch = /CAKE-Rewards \(in der Farm\) ([\d.,]+) %, Handelsgebühren ([\d.,]+ %|unbekannt|–)/i.exec(aprLine);
assert.ok(aprMatch, `APR-Zeile lesbar: ${aprLine}`);
const cakeApr = Number(aprMatch[1]!.replace(/\./g, '').replace(',', '.'));
assert.ok(cakeApr > 0, `CAKE-APR der neuen Position über 0 (${aprMatch[1]} %)`);
assert.match(observe.output, /in der CAKE-Farm \(gestaked\)/, 'Startzeile nennt die Farm');

// another hour in the farm, then the auto-compound: CAKE and fees through the MasterChef (harvest and collect in one
// multicall), the CAKE swapped, everything paid in through the MasterChef; the position never leaves the farm
await provider.send('evm_increaseTime', [3600]);
await provider.send('evm_mine', []);
await poke();
const owed = await chef.pendingCake(next);
assert.ok(owed > 0n, 'CAKE der neuen Position nach einer Stunde');
const liquidityBefore = (await npm.positions(next)).liquidity as bigint;
const gasBeforeCompound = await provider.getBalance(bot.address);
const compound = startBot(id, 'nein', { AUTO_COMPOUND_STUNDEN: '0.001' });
await until(compound, () => readState()?.history.length === 2 && !readState()?.rebalance, 300_000);
const afterCompound = readState()!;
assert.equal(afterCompound.history.at(-1)?.kind, 'compound', 'Compound im Verlauf');
assert.equal(afterCompound.tokenId, next.toString(), 'Compound behält die Position');
assert.equal(getAddress(await npm.ownerOf(next)), chefAddress, 'Position nach dem Compound weiter im MasterChef');
assert.equal(await chef.userOf(next), bot.address, 'weiter für die Wallet gebucht');
const liquidityAfter = (await npm.positions(next)).liquidity as bigint;
assert.ok(liquidityAfter > liquidityBefore, 'Liquidität eingezahlt');
assert.match(compound.output, /CAKE-Rewards und Gebühren abholen \(die Position bleibt in der Farm\)/);
assert.match(compound.output, /\(sie bleibt in der Farm\)/, 'Einzahlung über den MasterChef');
assert.ok(!/aus der Farm nehmen/.test(compound.output), 'Compound verlässt die Farm nicht');
assert.equal((await erc20(cake).balanceOf(bot.address)) as bigint, cakeBefore, 'CAKE getauscht');
assert.ok((await chef.pendingCake(next)) < owed, 'CAKE abgeholt');
const gasCompound = gasBeforeCompound - (await provider.getBalance(bot.address));
const compoundCake = /CAKE-Rewards erhalten: ([\d.,]+) CAKE/i.exec(compound.output);
console.log(
  `\n✔ PancakeSwap-Farm-Fork (BNB Chain): MasterChef und CAKE aus dexes.ts, Selektoren im Code, Position #${id} -> ` +
    `#${next} im echten Pool, mit ${cakeLine[1]} CAKE aus der Farm geholt, CAKE getauscht, neue Position wieder im ` +
    `MasterChef (CAKE-APR ${aprMatch[1]} %, Gebühren ${aprMatch[2]}), Rest ${state.leftover0} und ${state.leftover1} ` +
    `Einheiten, Gas ${(Number(gasRebalance) / 1e18).toFixed(6)} BNB; Compound in der Farm: ${compoundCake?.[1] ?? '?'} CAKE ` +
    `abgeholt, Liquidität +${((Number(liquidityAfter) / Number(liquidityBefore) - 1) * 100).toFixed(2)} %, Gas ` +
    `${(Number(gasCompound) / 1e18).toFixed(6)} BNB`,
);
process.exit(0);

// The bot in a real Uniswap V4 pool whose hook takes a part of every swap and has no say in deposits and withdrawals
// (Goldstein's gAIX/USDG on Robinhood Chain: 0.3 % to the positions; its operator raised the hook's part from 0.7 to 1 % on 23.12.2026), on a local
// fork (no real money). A position with only USDG beside the price is out of range at once: the bot withdraws it,
// swaps about half with the hook's part paid, and mints a new one around the price. Then the same pool as if its
// hook took 5 % more: no swap there. npm run e2e:hook-fork (E2E_FORK_URL sets the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, formatUnits, getAddress, keccak256, parseEther, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { dexContracts } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { ACTIONS, HookCostError, PERMIT2_EXPIRY_SECONDS, UniswapV4, amountsForLiquidityExact, hookProblem, hookTakesFromSwaps, liquidityForAmounts, permit2ApproveData, pipsText, poolIdOf, sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

const BOT = fileURLToPath(new URL('..', import.meta.url));
const FORK = process.env.E2E_FORK_URL ?? 'https://rpc.mainnet.chain.robinhood.com';
const PORT = Number(process.env.E2E_PORT ?? 8558);
const RPC = `http://127.0.0.1:${PORT}`;
const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const POOL = '0xca9668280f36d33e1f2d4718d7d90a3cbcb84dec9a5959af16a98a9616a2fdeb';
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const coder = AbiCoder.defaultAbiCoder();

const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', FORK, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, 4663, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
const contracts = dexContracts('uniswap-v4', '4663')!;
const v4 = new UniswapV4({ positionManager: contracts.positionManager, stateView: contracts.stateView!, quoter: contracts.quoter, swapRouter: contracts.swapRouter }, provider);
assert.equal(await v4.init(), undefined, 'Verträge aus dexes.ts passen zusammen');
const key = await v4.poolKey(POOL);
assert.equal(poolIdOf(key), POOL);
assert.ok(hookTakesFromSwaps(key.hooks) && !hookProblem(key.hooks), 'Hook nimmt bei Tauschen, der Bot verwaltet den Pool');
const fee = (await v4.hookFee(key))!;
console.log(`Hook-Gebühr: ${fee.totalPips} ppm je Tausch, ${fee.lpPips} für die Einzahler, ${fee.hookPips} für den Hook`);
assert.ok(fee.lpPips === 3000 && fee.hookPips > 0 && fee.totalPips === fee.lpPips + fee.hookPips && fee.totalPips <= 30_000, 'Gebühr in den Grenzen, in denen der Bot tauscht');

const bot = new TestWallet(KEYS[5]!, provider);
await provider.send('anvil_setCode', [bot.address, '0x']);
await provider.send('anvil_setBalance', [bot.address, toBeHex(parseEther('5'))]);
const usdg = new Contract(USDG, ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)'], bot);
const other = new Contract(getAddress(key.currency0) === USDG ? key.currency1 : key.currency0, ['function balanceOf(address) view returns (uint256)'], provider);
const deal = parseUnits('400', 6);
for (let index = 0; ; index++) {
  assert.ok(index < 40, 'USDG per Speicher gesetzt');
  const slot = keccak256(coder.encode(['address', 'uint256'], [bot.address, index]));
  const before = (await provider.send('eth_getStorageAt', [USDG, slot, 'latest'])) as string;
  await provider.send('anvil_setStorageAt', [USDG, slot, zeroPadValue(toBeHex(deal), 32)]);
  if (((await usdg.balanceOf(bot.address)) as bigint) === deal) break;
  await provider.send('anvil_setStorageAt', [USDG, slot, zeroPadValue(before, 32)]);
}

// 200 USDG beside the price: USDG is token1, so the range lies below it
assert.equal(getAddress(key.currency1), USDG);
const { tick } = await v4.slot0(POOL);
const upper = Math.floor((tick - 30) / key.tickSpacing) * key.tickSpacing;
const lower = upper - 10 * key.tickSpacing;
const amount1 = parseUnits('200', 6);
const liquidity = liquidityForAmounts(sqrtPriceX96AtTick(tick), sqrtPriceX96AtTick(lower), sqrtPriceX96AtTick(upper), 0n, amount1);
await (await usdg.approve(PERMIT2, amount1)).wait();
const now = (await provider.getBlock('latest'))!.timestamp;
await (await bot.sendTransaction({ to: PERMIT2, data: permit2ApproveData(USDG, contracts.positionManager, amount1, now + PERMIT2_EXPIRY_SECONDS) })).wait();
const data = coder.encode(
  ['bytes', 'bytes[]'],
  [
    Uint8Array.from([ACTIONS.MINT_POSITION, 0x0d]),
    [
      coder.encode(
        ['tuple(address,address,uint24,int24,address)', 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'],
        [[key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks], lower, upper, liquidity, 0n, amount1, bot.address, '0x'],
      ),
      coder.encode(['address', 'address'], [key.currency0, key.currency1]),
    ],
  ],
);
const receipt = await (await (v4.npm.connect(bot) as Contract).getFunction('modifyLiquidities')(data, 2n ** 40n)).wait();
const id = BigInt(receipt.logs.find((l: { address: string; topics: string[] }) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER).topics[3]);
console.log(`Position #${id} (200 USDG), Tick ${tick}, Bereich ${lower}..${upper}`);

const stateFile = join(mkdtempSync(join(tmpdir(), 'hook-fork-')), 'fork.json');
const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
  cwd: BOT,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    RPC_URL: RPC,
    DEX: 'uniswap-v4',
    TESTMODUS: 'nein',
    WARTEZEIT_SEKUNDEN: '0',
    PRUEF_INTERVALL_SEKUNDEN: '5',
    RANGE_BREITE_PROZENT: '3',
    PRIVATE_KEY: KEYS[5]!,
    POSITION_ID: id.toString(),
    ZUSTAND_DATEI: stateFile,
    ENV_DATEI: `${stateFile}.env`,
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
const readState = () => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, 'utf8')) as BotState) : undefined);
const started = Date.now();
while (!(readState()?.history.length === 1 && !readState()?.rebalance) && child.exitCode === null) {
  if (Date.now() - started > 300_000) {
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
const position = (await v4.position(next))!;
const after = await v4.slot0(POOL);
assert.equal(position.poolId, POOL, 'derselbe Pool');
assert.ok(position.tickLower <= after.tick && after.tick < position.tickUpper, 'neuer Bereich enthält den Preis');
assert.equal((await v4.position(id))?.liquidity ?? 0n, 0n, 'alte Position leer');
assert.ok(output.includes(`Jeder Tausch in diesem Pool kostet ${pipsText(fee.totalPips)}`), 'das Protokoll nennt, was ein Tausch kostet');
assert.ok(!output.includes('Quoter nicht verfügbar'));
// all of it is in the new position or in the wallet, less what the swap of about half cost (the pool's fee on about 100 USDG)
const usual = 100 * fee.totalPips;
const held = amountsForLiquidityExact(position.liquidity, after.sqrtPriceX96, sqrtPriceX96AtTick(position.tickLower), sqrtPriceX96AtTick(position.tickUpper), false);
const price = (Number(after.sqrtPriceX96) / 2 ** 96) ** 2;
const worth = Number(held.amount0 + ((await other.balanceOf(bot.address)) as bigint)) * price + Number(held.amount1 + ((await usdg.balanceOf(bot.address)) as bigint));
const lost = Number(deal) - worth;
assert.ok(lost > 0.6 * usual && lost < 1.6 * usual, `der Tausch kostete ${(lost / 1e6).toFixed(2)} USDG`);
console.log(`\n✔ Rebalance #${id} → #${next}: von ${formatUnits(deal, 6)} USDG sind ${(worth / 1e6).toFixed(2)} da, der Tausch kostete ${(lost / 1e6).toFixed(2)}`);

// a hook that takes 5 % more: the quoter's answers made that much worse (what the bot sees of any hook)
const greedy = new UniswapV4(v4.addresses, provider);
const staticCall = async (...args: unknown[]) => {
  const result = await v4.quoter.quoteExactInputSingle.staticCall(...args);
  return { amountOut: ((result.amountOut as bigint) * 95n) / 100n };
};
Object.defineProperty(greedy, 'quoter', { value: { quoteExactInputSingle: { staticCall } } });
await assert.rejects(greedy.quote(key, false, parseUnits('50', 6), bot.address), (error: Error) => error instanceof HookCostError && /Über 3 %/.test(error.message));
const quoted = await v4.quote(key, false, parseUnits('50', 6), bot.address);
assert.ok(Math.abs(quoted.hookCostPips! - fee.totalPips) < 1_500, `Kosten im Quote ${quoted.hookCostPips}`);
console.log('✔ nimmt der Hook 5 %, tauscht der Bot dort nicht');
process.exit(0);

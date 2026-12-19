// The bot with Hybra on a local fork of HyperEVM (no real money: anvil copies the chain state, every transaction stays
// local). Checks the addresses of dexes.ts (position manager, router, HYBR; no quoter on the chain: the bot's quotes run
// the own quoter of src/swap-quoter.ts) and Hybra's gauges (src/hybra.ts): a position in the real pool WHYPE/USDC is
// staked as the app does it (approve, deposit), the search finds it as the wallet's (the gauge answers earned() only to
// its depositor: Multicall3 placed at the wallet for one eth_call), it earns rHYBR while the fork's clock runs an hour,
// the GaugeManager pays them as HYBR, a large swap moves the price out of the range, the bot unstakes (the rewards come
// as HYBR, redeemed at rHYBR's rate), withdraws, swaps the HYBR, mints around the price and stakes the new position.
// Then the APR line and an auto-compound (unstake, swap, increase, stake again).
// Usage: npm run e2e:hybra-fork (FORK_URL overrides the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, MaxUint256, Network, ZeroAddress, getAddress, keccak256, parseEther, zeroPadValue, type TransactionRequest } from 'ethers';
import { POSITION_MANAGER_ABI, ROUTER_ABI } from '../src/abis.ts';
import { dexAdapter, factoryOf } from '../src/dex-adapter.ts';
import { dexContracts } from '../src/dexes.ts';
import { HybraGauges, claimData, depositData, hybraStakedPositions } from '../src/hybra.ts';
import { MULTICALL3 } from '../src/multicall.ts';
import type { BotState } from '../src/state.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

const CHAIN_ID = '999';
const WHYPE = '0x5555555555555555555555555555555555555555';
const USDC = '0xb88339CB7199b77E23DB6E890353E22632Ba630f';
const TICK_SPACING = 50;
/** WHYPE for the position (half swapped to USDC first) and what the whale sells to push the price out of the range. */
const AMOUNT = parseEther('15');
const WHALE = parseEther('200000');
/**
 * The position manager's next token id (uint176 _nextId in slot 14, below uint80 _nextPoolId). HyperEVM's RPCs answer
 * every block with the newest state: positions minted on the chain meanwhile would get the fork's next ids. The fork's
 * counter moves far ahead of the chain's.
 */
const NEXT_ID_SLOT = '0xe';
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8562);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'hybra-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const anvil = spawn(
  ANVIL,
  [
    '--fork-url',
    process.env.FORK_URL ?? 'https://rpc.hypurrscan.io',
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
const network = new Network('fork-999', 999n);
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

/** The receipt of a transaction sent to the fork; a failed one shows its failing calls (anvil's call tracer). */
async function mined(sent: Promise<{ hash: string }>) {
  const { hash } = await sent;
  for (let i = 0; i < 300; i++) {
    const receipt = await provider.getTransactionReceipt(hash).catch(() => null);
    if (receipt) {
      if (receipt.status !== 1) {
        const trace = await provider.send('debug_traceTransaction', [hash, { tracer: 'callTracer' }]).catch(() => undefined);
        const failed = (call: { to?: string; error?: string; input?: string; output?: string; calls?: unknown[] }, depth = 0): string[] => [
          ...(call.error ? [`${'  '.repeat(depth)}${call.to} ${call.error} (Aufruf ${call.input?.slice(0, 10)}, Antwort ${call.output ?? '–'})`] : []),
          ...((call.calls ?? []) as (typeof call)[]).flatMap((inner) => failed(inner, depth + 1)),
        ];
        if (trace) console.log(failed(trace).join('\n'));
      }
      assert.equal(receipt.status, 1, `Transaktion ${hash} gescheitert`);
      return receipt;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`keine Quittung für ${hash}`);
}

/** Test wallets with a gas limit that fits HyperEVM's small blocks (3 million gas). */
class ForkWallet extends TestWallet {
  override sendTransaction(tx: TransactionRequest) {
    return super.sendTransaction({ ...tx, gasLimit: tx.gasLimit ?? 2_500_000n });
  }
}
const bot = new ForkWallet(KEYS[5]!, provider);
const whale = new ForkWallet(KEYS[6]!, provider);
// the anvil keys carry an EIP-7702 delegation on HyperEVM: plain accounts here
for (const account of [bot.address, whale.address]) await provider.send('anvil_setCode', [account, '0x']);

const adapter = dexAdapter('hybra');
const contracts = dexContracts('hybra', CHAIN_ID)!;
const npm = new Contract(contracts.positionManager, POSITION_MANAGER_ABI, bot);
{
  const word = BigInt(await provider.send('eth_getStorageAt', [contracts.positionManager, NEXT_ID_SLOT, 'latest']));
  const low = (1n << 176n) - 1n;
  const nextId = word & low;
  assert.ok(nextId > 200_000n && nextId < 100_000_000n, `nächste Positionsnummer im Speicherplatz ${NEXT_ID_SLOT} (${nextId})`);
  await provider.send('anvil_setStorageAt', [contracts.positionManager, NEXT_ID_SLOT, `0x${((word & ~low) | (nextId + 50_000_000n)).toString(16).padStart(64, '0')}`]);
}
const factoryAddress = await factoryOf(adapter, contracts.positionManager, provider);
assert.equal(await factoryOf(adapter, contracts.swapRouter, provider), factoryAddress, 'Router gehört zur selben Factory');
const factory = new Contract(factoryAddress, adapter.factoryAbi, provider);
assert.ok((await adapter.keys(factory)).includes(TICK_SPACING), `Tick-Spacing ${TICK_SPACING} bekannt`);
const poolAddress = await adapter.poolOf(factory, WHYPE, USDC, TICK_SPACING);
assert.notEqual(poolAddress, ZeroAddress, 'Pool gefunden');
const pool = adapter.pool(poolAddress, provider);
const gauge = await adapter.gaugeOf(poolAddress, provider);
assert.notEqual(gauge, ZeroAddress, 'Gauge des Pools');
const token0 = getAddress(await pool.token0());
const token1 = getAddress(await pool.token1());
const hybr = getAddress(contracts.rewardToken!);
const gauges = new HybraGauges(provider);
assert.equal(await gauges.redeemShare(gauge), 0.8, 'rHYBR zu 80 % in HYBR');
const erc20 = (address: string, signer = bot) =>
  new Contract(
    address,
    ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function deposit() payable'],
    signer,
  );
const router = (signer: TestWallet) => new Contract(contracts.swapRouter, ROUTER_ABI, signer);

// WHYPE, half of it swapped to USDC in the pool itself
await provider.send('anvil_setBalance', [bot.address, `0x${(AMOUNT + parseEther('5')).toString(16)}`]);
await mined(erc20(WHYPE).deposit({ value: AMOUNT }));
await mined(erc20(WHYPE).approve(contracts.swapRouter, AMOUNT / 2n));
await mined(
  router(bot).exactInputSingle({
    tokenIn: WHYPE,
    tokenOut: USDC,
    tickSpacing: TICK_SPACING,
    recipient: bot.address,
    deadline: 2n ** 40n,
    amountIn: AMOUNT / 2n,
    amountOutMinimum: 0n,
    sqrtPriceLimitX96: 0n,
  }),
);

// a narrow position around the price (three tick spacings)
const { tick } = await pool.slot0();
const lower = Math.floor(Number(tick) / TICK_SPACING) * TICK_SPACING - TICK_SPACING;
const upper = lower + 3 * TICK_SPACING;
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
      key: TICK_SPACING,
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
const id = BigInt(receipt.logs.find((l) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER)!.topics[3]!);
assert.equal(adapter.positionKey(await npm.positions(id)), TICK_SPACING, 'Schlüssel der Position');

// staked as the app does it: the gauge may take the NFT, then deposit
await mined(npm.approve(gauge, id));
await mined(bot.sendTransaction({ to: gauge, data: depositData(id) }));
assert.equal(getAddress(await npm.ownerOf(id)), gauge, 'NFT liegt im Gauge');
assert.ok(await gauges.stakedFor(gauge, id, bot.address), 'für die Wallet gestaked (earned() als die Wallet)');
assert.ok(!(await gauges.stakedFor(gauge, id, whale.address)), 'für eine andere Wallet nicht');
// the search over all 215 pools and their 1053 staked NFTs takes 5 s on the chain (checked live) but far too long on the
// fork, which fetches every storage slot on its own: the factory's list of pools (address[] allPools in slot 11) is cut
// down to the test's pool, the search then reads that pool's gauge (36 NFTs of other wallets and the test's)
{
  const listSlot = 11n;
  assert.equal(BigInt(await provider.send('eth_getStorageAt', [factoryAddress, `0x${listSlot.toString(16)}`, 'latest'])) > 100n, true, 'Länge von allPools im Speicherplatz 11');
  const first = BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(['uint256'], [listSlot])));
  await provider.send('anvil_setStorageAt', [factoryAddress, `0x${listSlot.toString(16)}`, `0x${'1'.padStart(64, '0')}`]);
  await provider.send('anvil_setStorageAt', [factoryAddress, `0x${first.toString(16)}`, zeroPadValue(poolAddress, 32)]);
}
const found = await hybraStakedPositions((data) => provider.call({ to: MULTICALL3, data }), provider, factoryAddress, contracts.positionManager, bot.address);
assert.deepEqual(
  found.map((each) => [each.tokenId, each.pool, each.gauge]),
  [[id, poolAddress, gauge]],
  'die Suche findet genau die gestakte Position der Wallet',
);
console.log(`Position #${id} im echten Pool ${poolAddress} (Tick ${tick}, Bereich ${lower}..${upper}) im Gauge ${gauge}; Suche: ${found.length} Treffer`);

// an hour in range: the gauge owes rHYBR, the GaugeManager pays them as HYBR (80 %), the position stays staked
await provider.send('evm_increaseTime', [3600]);
await provider.send('evm_mine', []);
const owed = (await gauges.earned(gauge, id, bot.address))!;
assert.ok(owed > 0n, 'HYBR nach einer Stunde im Bereich');
const hybrBeforeClaim = (await erc20(hybr).balanceOf(bot.address)) as bigint;
await mined(bot.sendTransaction({ to: await gauges.manager(gauge), data: claimData(gauge, [id]) }));
const claimed = ((await erc20(hybr).balanceOf(bot.address)) as bigint) - hybrBeforeClaim;
assert.ok(claimed >= owed && claimed < (owed * 101n) / 100n, `Abholen über den GaugeManager: ${claimed} HYBR (angezeigt ${owed})`);
assert.equal(getAddress(await npm.ownerOf(id)), gauge, 'nach dem Abholen weiter gestaked');
console.log(`Offene HYBR nach einer Stunde: ${Number(owed) / 1e18}, abgeholt ${Number(claimed) / 1e18}`);
// the claimed HYBR leave the wallet, so the bot's own reward swap is measured alone
await mined(new Contract(hybr, ['function transfer(address,uint256) returns (bool)'], bot).transfer(whale.address, claimed));
await provider.send('evm_increaseTime', [3600]);
await provider.send('evm_mine', []);

// someone sells a lot of WHYPE: the price leaves the range (the swap stops at the limit price)
const down = getAddress(WHYPE) === token0;
const margin = 2 * TICK_SPACING;
const limit = sqrtPriceX96AtTick(down ? lower - margin : upper + margin);
await provider.send('anvil_setBalance', [whale.address, `0x${(WHALE + parseEther('10')).toString(16)}`]);
await mined(erc20(WHYPE, whale).deposit({ value: WHALE }));
await mined(erc20(WHYPE, whale).approve(contracts.swapRouter, WHALE));
await mined(
  router(whale).exactInputSingle({
    tokenIn: WHYPE,
    tokenOut: USDC,
    tickSpacing: TICK_SPACING,
    recipient: whale.address,
    deadline: 2n ** 40n,
    amountIn: WHALE,
    amountOutMinimum: 0n,
    sqrtPriceLimitX96: limit,
  }),
);
const moved = Number((await pool.slot0()).tick);
assert.ok(down ? moved < lower : moved >= upper, `Preis außerhalb des Bereichs (Tick ${moved})`);
const before = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
const hybrBefore = (await erc20(hybr).balanceOf(bot.address)) as bigint;

const stateFile = join(WORK, 'fork.json');
/** The bot's start command on the fork (TESTMODUS ja: it only observes). */
function startBot(tokenId: bigint, testMode: 'ja' | 'nein', extra: Record<string, string> = {}) {
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
    cwd: BOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      RPC_URL: RPC,
      DEX: 'hybra',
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
async function until(run: ReturnType<typeof startBot>, done: () => boolean, ms: number): Promise<void> {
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

const run = startBot(id, 'nein');
await until(run, () => readState()?.history.length === 1 && !readState()?.rebalance, 600_000);
const state = readState()!;
const next = BigInt(state.tokenId!);
assert.notEqual(next, id, 'neue Position');
const position = await npm.positions(next);
const now = Number((await pool.slot0()).tick);
assert.ok(Number(position.tickLower) <= now && now < Number(position.tickUpper), 'neuer Bereich enthält den Preis');
assert.equal(adapter.positionKey(position), TICK_SPACING, 'derselbe Pool');
assert.equal(getAddress(await npm.ownerOf(next)), gauge, 'neue Position im Gauge');
assert.ok(await gauges.stakedFor(gauge, next, bot.address), 'neue Position für die Wallet gestaked');
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.equal(getAddress(await npm.ownerOf(id)), bot.address, 'alte Position zurück im Wallet');
assert.match(run.output, /HYBR-Rewards erhalten/, 'HYBR beim Entstaken erhalten');
assert.match(run.output, /aus dem Gauge holen/, 'Schritt „aus dem Gauge holen“');
assert.equal((await erc20(hybr).balanceOf(bot.address)) as bigint, hybrBefore, 'HYBR getauscht, nichts bleibt im Wallet');
assert.ok(!run.output.includes('Quoter nicht verfügbar'), 'Quotes mit dem eigenen Quoter');
const after = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest token0 = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest token1 = Wallet-Änderung');

// observed: the APR of the staked position (HYBR at the conversion rate; the fees go to the voters)
const observe = startBot(id, 'ja');
await until(observe, () => /APR jetzt/.test(observe.output), 120_000);
const aprLine = observe.output.split('\n').find((line) => line.includes('APR jetzt'));
const aprMatch = /HYBR-Rewards \(gestaked\) ([\d.,]+) %/.exec(aprLine ?? '');
assert.ok(aprMatch, `APR-Zeile lesbar: ${aprLine}`);
assert.ok(Number(aprMatch[1]!.replace(/\./g, '').replace(',', '.')) > 0, `HYBR-APR über 0 (${aprMatch[1]} %)`);
// Hybra's pools give unstaked liquidity no fees (unstakedFee 100 %): 0 % at once, not "unbekannt" until measured
assert.match(aprLine ?? '', /Handelsgebühren \(ungestaked\) 0 %/, `Gebühren ungestaked 0 % (${aprLine})`);

// twelve hours later the auto-compound: unstake (HYBR), swap, pay into the same position, stake it again
await provider.send('evm_increaseTime', [12 * 3600]);
await provider.send('evm_mine', []);
const owedNext = (await gauges.earned(gauge, next, bot.address))!;
assert.ok(owedNext > 0n, 'HYBR der neuen Position');
const liquidityBefore = (await npm.positions(next)).liquidity as bigint;
const compound = startBot(id, 'nein', { AUTO_COMPOUND_STUNDEN: '0.001' });
await until(compound, () => readState()?.history.length === 2 && !readState()?.rebalance, 300_000);
const afterCompound = readState()!;
assert.equal(afterCompound.history.at(-1)?.kind, 'compound', 'Compound im Verlauf');
assert.equal(afterCompound.tokenId, next.toString(), 'Compound behält die Position');
assert.equal(getAddress(await npm.ownerOf(next)), gauge, 'nach dem Compound wieder im Gauge');
assert.ok(await gauges.stakedFor(gauge, next, bot.address), 'wieder für die Wallet gestaked');
const liquidityAfter = (await npm.positions(next)).liquidity as bigint;
assert.ok(liquidityAfter > liquidityBefore, 'Liquidität eingezahlt');
assert.equal((await erc20(hybr).balanceOf(bot.address)) as bigint, hybrBefore, 'HYBR getauscht');
console.log(
  `\n✔ Hybra-Fork: Position #${id} -> #${next} im echten Pool, Adressen aus dexes.ts, Suche als Wallet, Abholen über den ` +
    `GaugeManager (${Number(claimed) / 1e18} HYBR), Rebalance aus dem Gauge mit HYBR-Tausch, neue Position wieder gestaked ` +
    `(HYBR-APR ${aprMatch[1]} %), Rest ${state.leftover0} und ${state.leftover1} Einheiten; Compound: ${Number(owedNext) / 1e18} HYBR, ` +
    `Liquidität +${((Number(liquidityAfter) / Number(liquidityBefore) - 1) * 100).toFixed(2)} %`,
);
process.exit(0);

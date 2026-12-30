// The bot with Algebra Integral and its eternal farming on a local fork of the chain (no real money: anvil copies the
// chain state, every transaction stays local): Blackhole CLMM on Avalanche (default), Thena Integral on BNB Chain,
// KittenSwap on HyperEVM or Supernova on Ethereum (no quoter on the chain at the last two: the bot's quotes run the own
// quoter of src/swap-quoter.ts). On Ethereum the bot may swap the NOVA over KyberSwap or Velora (their real APIs, the
// route built for the chain of now).
// Checks the addresses of dexes.ts and the deployers of dex-adapter.ts (the start command takes them from there), the
// Integral calls (positions and mint with deployer, router and QuoterV2 with deployer) and the farming: a position in
// a real farm pool enters the real farm (approveForFarming, enterFarming as the app does it), earns the reward token
// while the fork's clock runs an hour, a large swap moves the price out of its range, the bot leaves the farm and
// takes the rewards in one transaction, withdraws, swaps the rewards, mints a new position around the price and
// brings it into the farm again.
// Usage: npm run e2e:integral-fork (FORK_CHAIN=43114 Blackhole, 56 Thena, 999 KittenSwap, 1 Supernova; FORK_URL overrides the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, MaxUint256, Network, ZeroAddress, getAddress, parseEther, type TransactionRequest } from 'ethers';
import { INTEGRAL_POSITION_MANAGER_ABI, INTEGRAL_ROUTER_ABI } from '../src/abis.ts';
import { AlgebraFarming, approveForFarmingData, enterFarmingData, feesToVoters } from '../src/algebra-farming.ts';
import { dexAdapter, factoryOf } from '../src/dex-adapter.ts';
import { type DexId, dexContracts, dexInfo } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

interface ForkSetup {
  dex: DexId;
  rpc: string;
  /** The wrapped gas coin (one token of the pool) and the other token. */
  wrapped: string;
  other: string;
  /** Pool key: tick spacing (Blackhole, one deployer each) or 0 (Thena, KittenSwap: one pool per pair). */
  key: number;
  /** The pool's deployer for the router (Blackhole: per tick spacing; Thena: the standard pools, 0). */
  deployer: string;
  /** Gas coin wrapped for the position; half of it is swapped to the other token first. */
  amount: string;
  /** Gas coin the whale sells to push the price out of the range (the swap stops at the limit price). */
  whale: string;
  /**
   * Hours in the farm before the compound (default 1): the rewards have to be worth more than the bot's dust share of
   * the position (0.1 %), else it keeps them as rest (KITTEN: about 1 $ an hour for this position).
   */
  compoundHours?: number;
  /**
   * Storage slot of the position manager's next token id (uint176 _nextId, below uint80 _nextPoolId). HyperEVM's RPCs
   * answer every block with the newest state (checked 19.12.2026: a pool's price 3000 blocks ago equals the price
   * now), so the fork mixes in what the chain does meanwhile: positions minted there get the fork's next ids and are
   * farmed there ("Token already farmed"). The fork's counter moves far ahead of the chain's.
   */
  nextIdSlot?: number;
}

const SETUPS: Record<string, ForkSetup> = {
  '43114': {
    dex: 'blackhole-clmm',
    rpc: 'https://avalanche-c-chain-rpc.publicnode.com',
    wrapped: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
    other: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', // USDC
    key: 200,
    deployer: '0x5D433A94A4a2aA8f9AA34D8D15692Dc2E9960584',
    amount: '40',
    whale: '200000',
  },
  '56': {
    dex: 'thena-integral',
    rpc: 'https://bsc-rpc.publicnode.com',
    wrapped: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    other: '0x55d398326f99059fF775485246999027B3197955', // USDT
    key: 0,
    deployer: ZeroAddress,
    amount: '4',
    whale: '20000',
  },
  '999': {
    dex: 'kittenswap',
    // rpc.hyperliquid.xyz answers state at the fork's block with newer state now and then (positions minted on the
    // chain since then collide with the fork's): rpc.hypurrscan.io keeps the old blocks
    rpc: 'https://rpc.hypurrscan.io',
    wrapped: '0x5555555555555555555555555555555555555555', // WHYPE
    other: '0xb88339CB7199b77E23DB6E890353E22632Ba630f', // USDC
    key: 0,
    deployer: ZeroAddress,
    amount: '15',
    whale: '200000',
    compoundHours: 12,
    nextIdSlot: 16,
  },
  '1': {
    dex: 'supernova-cl',
    rpc: 'https://ethereum-rpc.publicnode.com',
    wrapped: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH
    other: '0xdAC17F958D2ee523a2206206994597C13D831ec7', // USDT
    key: 10,
    deployer: '0x1C798614ef4C6A8F8a1aaB25785714933E59E963',
    amount: '0.5',
    whale: '2000',
  },
};

const CHAIN_ID = process.env.FORK_CHAIN ?? '43114';
const setup = SETUPS[CHAIN_ID];
if (!setup) throw new Error(`FORK_CHAIN ${CHAIN_ID}: nur ${Object.keys(SETUPS).join(', ')}`);
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8555);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'integral-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// public RPCs limit the requests: anvil retries a refused one after a pause instead of failing
const anvil = spawn(
  ANVIL,
  [
    '--fork-url',
    process.env.FORK_URL ?? setup.rpc,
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
      if (receipt.status !== 1) {
        // where it failed: the calls of the transaction with their errors (anvil's call tracer)
        const trace = await provider.send('debug_traceTransaction', [hash, { tracer: 'callTracer' }]).catch(() => undefined);
        const failed = (call: { to?: string; error?: string; gasUsed?: string; output?: string; input?: string; calls?: unknown[] }, depth = 0): string[] => [
          ...(call.error
            ? [`${'  '.repeat(depth)}${call.to} ${call.error} (Gas ${Number(call.gasUsed ?? 0)}, Aufruf ${call.input?.slice(0, 10)}, Antwort ${call.output ?? '–'})`]
            : []),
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

const adapter = dexAdapter(setup.dex);
const info = dexInfo(setup.dex);
const symbol = info.farming!;
const contracts = dexContracts(setup.dex, CHAIN_ID)!;
/** Test wallets; on HyperEVM with a gas limit that fits its small blocks (3 million gas). */
class ForkWallet extends TestWallet {
  override sendTransaction(tx: TransactionRequest) {
    return super.sendTransaction(CHAIN_ID === '999' ? { ...tx, gasLimit: tx.gasLimit ?? 2_500_000n } : tx);
  }
}
const bot = new ForkWallet(KEYS[5]!, provider);
const whale = new ForkWallet(KEYS[6]!, provider);
// the anvil keys carry an EIP-7702 delegation on some chains (HyperEVM, BNB Chain): plain accounts here
for (const account of [bot.address, whale.address]) await provider.send('anvil_setCode', [account, '0x']);
const npm = new Contract(contracts.positionManager, INTEGRAL_POSITION_MANAGER_ABI, bot);
if (setup.nextIdSlot !== undefined) {
  const slot = `0x${setup.nextIdSlot.toString(16)}`;
  const word = BigInt(await provider.send('eth_getStorageAt', [contracts.positionManager, slot, 'latest']));
  const low = (1n << 176n) - 1n;
  const nextId = word & low;
  assert.ok(nextId > 100_000n && nextId < 100_000_000n, `nächste Positionsnummer im Speicherplatz ${slot} (${nextId})`);
  await provider.send('anvil_setStorageAt', [contracts.positionManager, slot, `0x${((word & ~low) | (nextId + 50_000_000n)).toString(16).padStart(64, '0')}`]);
}
const factoryAddress = await factoryOf(adapter, contracts.positionManager, provider);
assert.equal(await factoryOf(adapter, contracts.swapRouter, provider), factoryAddress, 'Router gehört zur selben Factory');
const factory = new Contract(factoryAddress, adapter.factoryAbi, provider);
assert.ok((await adapter.keys(factory)).includes(setup.key), `Schlüssel ${setup.key} bekannt`);
const poolAddress = await adapter.poolOf(factory, setup.wrapped, setup.other, setup.key);
assert.notEqual(poolAddress, ZeroAddress, 'Pool gefunden');
assert.equal(await adapter.poolKey(poolAddress, provider), setup.key, 'Schlüssel des Pools');
const pool = adapter.pool(poolAddress, provider);
const token0 = getAddress(await pool.token0());
const token1 = getAddress(await pool.token1());
const spacing = Number(await pool.tickSpacing());
const farming = (await AlgebraFarming.connect(contracts.positionManager, provider, {
  reward: contracts.rewardToken,
  bonus: contracts.bonusRewardToken,
}))!;
assert.ok(farming, 'Farming-Center am Position-Manager');
const farm = await farming.activeFarm(poolAddress);
assert.ok(farm, 'aktive Farm im Pool');
const reward = getAddress(contracts.rewardToken!);
assert.equal(farm.key.rewardToken, reward, `Farm zahlt ${symbol}`);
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
const router = (signer: TestWallet) => new Contract(contracts.swapRouter, INTEGRAL_ROUTER_ABI, signer);

// the gas coin, wrapped; half of it swapped to the other token in the pool itself
const amount = parseEther(setup.amount);
await provider.send('anvil_setBalance', [bot.address, `0x${(amount + parseEther('5')).toString(16)}`]);
await mined(erc20(setup.wrapped).deposit({ value: amount }));
await mined(erc20(setup.wrapped).approve(contracts.swapRouter, amount / 2n));
await mined(
  router(bot).exactInputSingle({
    tokenIn: setup.wrapped,
    tokenOut: setup.other,
    deployer: setup.deployer,
    recipient: bot.address,
    deadline: 2n ** 40n,
    amountIn: amount / 2n,
    amountOutMinimum: 0n,
    limitSqrtPrice: 0n,
  }),
);

// a narrow position around the price (three tick spacings, at least the farm's minimal width)
const { tick } = await pool.slot0();
const step = Math.max(spacing, Math.ceil(farm.minimalPositionWidth / 3 / spacing) * spacing);
const lower = Math.floor(Number(tick) / step) * step - step;
const upper = lower + 3 * step;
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
      key: setup.key,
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
const read = await npm.positions(id);
assert.equal(getAddress(read.deployer), getAddress(setup.deployer), 'positions() mit Deployer gelesen');
assert.equal(adapter.positionKey(read), setup.key, 'Schlüssel der Position');

// into the farm as the app does it (approval at the position manager, then the farming center); the NFT stays
await mined(bot.sendTransaction({ to: contracts.positionManager, data: approveForFarmingData(id, farming.center) }));
assert.ok(await farming.approvedForFarming(id), 'Farming freigegeben');
await mined(bot.sendTransaction({ to: farming.center, data: enterFarmingData(farm.key, id) }));
assert.ok(await farming.isFarmed(id), 'Position in der Farm');
assert.deepEqual(await farming.farmedKey(id), farm.key, 'Schlüssel der Farm am Farming-Center');
assert.equal(getAddress(await npm.ownerOf(id)), bot.address, 'NFT bleibt im Wallet');
const rates = await farming.rates(farm);
console.log(
  `Position #${id} im echten Pool ${poolAddress} (Tick ${tick}, Bereich ${lower}..${upper}) in der Farm ` +
    `${farm.virtualPool}, ${Number(rates.rewardPerSecond) / 1e18} ${symbol}/s für die ganze Farm`,
);

// an hour in range: the farm owes the position rewards
// (long enough that the rewards are worth the gas of their swap, whatever the token costs now, but well before the farm
// has paid out what it holds: Blackhole and Thena fill it for a week, until Thursday 00:00 UTC, and after that the farm
// pays nothing on a copy, where nobody fills it again)
const { reserve0 } = (await new Contract(farm.virtualPool, ['function rewardReserves() view returns (uint128 reserve0, uint128 reserve1)'], provider).rewardReserves()) as { reserve0: bigint };
const filledFor = Number(reserve0) / Number(rates.rewardPerSecond) / 3600;
const EARN_HOURS = Math.min(36, Math.floor(filledFor / 3));
assert.ok(EARN_HOURS >= 1, `Die Farm hat nur noch für ${filledFor.toFixed(1)} Stunden Rewards: nach Donnerstag 00:00 UTC wiederholen`);
await provider.send('evm_increaseTime', [3600 * EARN_HOURS]);
await provider.send('evm_mine', []);
const earned = await farming.earned(farm.key, id, bot.address);
assert.ok(earned.reward > 0n, `${symbol} nach ${EARN_HOURS} Stunden im Bereich`);
console.log(`Offene ${symbol} nach ${EARN_HOURS} Stunden: ${Number(earned.reward) / 1e18}`);

// someone sells a lot of the gas coin: the price leaves the range (the swap stops at the limit price)
const down = getAddress(setup.wrapped) === token0;
const margin = 2 * step;
const limit = sqrtPriceX96AtTick(down ? lower - margin : upper + margin);
const sell = parseEther(setup.whale);
await provider.send('anvil_setBalance', [whale.address, `0x${(sell + parseEther('10')).toString(16)}`]);
await mined(erc20(setup.wrapped, whale).deposit({ value: sell }));
await mined(erc20(setup.wrapped, whale).approve(contracts.swapRouter, sell));
await mined(
  router(whale).exactInputSingle({
    tokenIn: setup.wrapped,
    tokenOut: setup.other,
    deployer: setup.deployer,
    recipient: whale.address,
    deadline: 2n ** 40n,
    amountIn: sell,
    amountOutMinimum: 0n,
    limitSqrtPrice: limit,
  }),
);
const moved = Number((await pool.slot0()).tick);
assert.ok(down ? moved < lower : moved >= upper, `Preis außerhalb des Bereichs (Tick ${moved})`);
const before = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
const rewardBefore = (await erc20(reward).balanceOf(bot.address)) as bigint;

const stateFile = join(WORK, 'fork.json');
/** The bot's start command on the fork (TESTMODUS ja: it only observes). */
function startBot(tokenId: bigint, testMode: 'ja' | 'nein', extra: Record<string, string> = {}) {
  const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
    cwd: BOT,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      RPC_URL: RPC,
      DEX: setup.dex,
      TESTMODUS: testMode,
      WARTEZEIT_SEKUNDEN: '0',
      PRUEF_INTERVALL_SEKUNDEN: '5',
      RANGE_BREITE_PROZENT: '3',
      PRIVATE_KEY: KEYS[5]!,
      POSITION_ID: tokenId.toString(),
      ZUSTAND_DATEI: stateFile,
      ENV_DATEI: join(WORK, 'keine.env'),
      // the aggregators' APIs (the reward swap) through the sandbox's proxy, the fork directly
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) => /^(https?_proxy|no_proxy|node_use_env_proxy|node_extra_ca_certs|ssl_cert_file)$/i.test(name)),
      ),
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
const run = startBot(id, 'nein');
const { child, exited } = run;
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
assert.equal(adapter.positionKey(position), setup.key, 'derselbe Pool');
assert.equal(getAddress(await npm.ownerOf(next)), bot.address, 'neue Position im Wallet');
assert.ok(await farming.isFarmed(next), 'neue Position wieder in der Farm');
assert.deepEqual(await farming.farmedKey(next), farm.key, 'dieselbe Farm');
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.ok(!(await farming.isFarmed(id)), 'alte Position nicht mehr in der Farm');
assert.match(run.output, new RegExp(`${symbol}-Rewards erhalten`), `${symbol} beim Verlassen der Farm erhalten`);
assert.match(run.output, /aus der Farm/, 'Schritt „aus der Farm holen“');
assert.match(run.output, /in die Farm/, 'Schritt „in die Farm bringen“');
const swappedWith = /über (KyberSwap|Velora)/.exec(run.output)?.[1];
console.log(`${symbol} getauscht ${swappedWith ? `über ${swappedWith}` : 'im Pool des DEX'}`);
const rewardAfter = (await erc20(reward).balanceOf(bot.address)) as bigint;
assert.equal(rewardAfter, rewardBefore, `${symbol} getauscht, nichts bleibt im Wallet`);
assert.ok(!run.output.includes('Quoter nicht verfügbar'), 'Quotes mit dem QuoterV2 von Algebra Integral bzw. dem eigenen Quoter');
const after = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest token0 = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest token1 = Wallet-Änderung');
// the new position in range, observed: what the farm pays it (the fees of these pools go to the voters). The start
// command keeps the first POSITION_ID, as the .env of a user does (another one would start a new state)
const observe = startBot(id, 'ja');
const watched = Date.now();
while (!/APR jetzt/.test(observe.output) && observe.child.exitCode === null && Date.now() - watched < 120_000) {
  await new Promise((resolve) => setTimeout(resolve, 250));
}
observe.child.kill('SIGINT');
assert.equal(await observe.exited, 0, 'Bot (beobachten) beendet sauber');
const aprLine = observe.output.split('\n').find((line) => line.includes('APR jetzt'));
assert.ok(aprLine, 'APR-Zeile beim Start');
const aprMatch = new RegExp(`${symbol}-Rewards \\(in der Farm\\) ([\\d.,]+) %, Handelsgebühren ([\\d.,]+|unbekannt)`).exec(aprLine);
assert.ok(aprMatch, `APR-Zeile lesbar: ${aprLine}`);
const rewardApr = Number(aprMatch[1]!.replace(/\./g, '').replace(',', '.'));
assert.ok(rewardApr > 0, `${symbol}-APR der neuen Position über 0 (${aprMatch[1]} %)`);
if (await feesToVoters(poolAddress, provider)) assert.equal(aprMatch[2], '0', 'Gebühren gehen an die Voter: 0 %');
// more time in the farm (an hour, KittenSwap 12), then the auto-compound: the rewards are collected without leaving the
// farm, swapped and paid into the same position, which stays farmed (its liquidity changes inside the farm)
await provider.send('evm_increaseTime', [3600 * (setup.compoundHours ?? 1)]);
await provider.send('evm_mine', []);
const owed = await farming.earned(farm.key, next, bot.address);
assert.ok(owed.reward > 0n, `${symbol} der neuen Position nach ${setup.compoundHours ?? 1} h`);
const liquidityBefore = (await npm.positions(next)).liquidity as bigint;
const compound = startBot(id, 'nein', { AUTO_COMPOUND_STUNDEN: '0.001' });
const compounded = Date.now();
while (
  !(readState()?.history.length === 2 && !readState()?.rebalance) &&
  compound.child.exitCode === null &&
  Date.now() - compounded < 300_000
) {
  await new Promise((resolve) => setTimeout(resolve, 250));
}
compound.child.kill('SIGINT');
assert.equal(await compound.exited, 0, 'Bot (Compound) beendet sauber');
const afterCompound = readState()!;
assert.equal(afterCompound.history.at(-1)?.kind, 'compound', 'Compound im Verlauf');
assert.equal(afterCompound.tokenId, next.toString(), 'Compound behält die Position');
assert.ok(await farming.isFarmed(next), 'Position nach dem Compound weiter in der Farm');
assert.deepEqual(await farming.farmedKey(next), farm.key, 'dieselbe Farm');
const liquidityAfter = (await npm.positions(next)).liquidity as bigint;
assert.ok(liquidityAfter > liquidityBefore, 'Liquidität eingezahlt');
assert.match(compound.output, new RegExp(`${symbol}-Rewards abholen \\(die Position bleibt in der Farm\\)`));
assert.ok(!/aus der Farm nehmen/.test(compound.output), 'Compound verlässt die Farm nicht');
assert.equal((await erc20(reward).balanceOf(bot.address)) as bigint, rewardBefore, `${symbol} getauscht`);
assert.ok((await farming.earned(farm.key, next, bot.address)).reward < owed.reward, 'Rewards abgeholt');
console.log(
  `\n✔ ${adapter.name}-Fork: Position #${id} -> #${next} im echten Pool, Adressen aus dexes.ts, aus der Farm geholt, ` +
    `${symbol} abgeholt und getauscht, neue Position wieder in der Farm (${symbol}-APR ${aprMatch[1]} %), ` +
    `Rest ${state.leftover0} und ${state.leftover1} Einheiten; Compound in der Farm: ${Number(owed.reward) / 1e18} ` +
    `${symbol} abgeholt, Liquidität +${((Number(liquidityAfter) / Number(liquidityBefore) - 1) * 100).toFixed(2)} %`,
);
process.exit(0);

// The bot with a real Algebra DEX on a local fork (no real money: anvil copies the chain state, every transaction
// stays local): QuickSwap V3 on Polygon (WPOL/USDC) or Camelot V3 on Arbitrum (WETH/USDC). Checks the contract
// addresses of dexes.ts (the start command takes them from there), the Algebra calls of src/dex-adapter.ts against
// the deployed bytecode (globalState, poolByPair, mint without fee, the router's exactInputSingle, the quoter without
// a price after the swap) and real liquidity. A position just above the price (only the wrapped gas coin) is out of
// range at once: the bot withdraws it, swaps about half and mints a new position around the price.
// Usage: FORK_CHAIN=137 (default) or 42161 npm run e2e:algebra-fork (FORK_URL overrides the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, MaxUint256, Network, getAddress, keccak256, parseEther, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import { ALGEBRA_FACTORY_ABI, ALGEBRA_POSITION_MANAGER_ABI } from '../src/abis.ts';
import { dexAdapter } from '../src/dex-adapter.ts';
import { type DexId, dexContracts } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { KEYS, TestWallet } from './deploy.ts';

interface ForkChain {
  dex: DexId;
  rpc: string;
  /** Wrapped gas coin (token0 of the pool) and Circle's USDC (token1). */
  wrapped: string;
  usdc: string;
  /** Gas coins wrapped for the position. */
  amount: string;
}

const FORK_CHAINS: Record<string, ForkChain> = {
  '137': {
    dex: 'quickswap-v3',
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    wrapped: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
    usdc: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    amount: '5000',
  },
  '42161': {
    dex: 'camelot-v3',
    rpc: 'https://arb1.arbitrum.io/rpc',
    wrapped: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    amount: '0.2',
  },
};

const CHAIN_ID = process.env.FORK_CHAIN ?? '137';
const chain = FORK_CHAINS[CHAIN_ID];
if (!chain) throw new Error(`FORK_CHAIN ${CHAIN_ID}: nur ${Object.keys(FORK_CHAINS).join(', ')}`);
const BOT = fileURLToPath(new URL('..', import.meta.url));
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8553);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'algebra-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

// public RPCs limit the requests: anvil retries a refused one after a pause instead of failing
const anvil = spawn(
  ANVIL,
  ['--fork-url', process.env.FORK_URL ?? chain.rpc, '--chain-id', CHAIN_ID, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'],
  { stdio: 'ignore' },
);
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
// a network without ethers' plugins (for 137 it would ask Polygon's gas station for fees, outside the fork)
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

/**
 * The receipt of a transaction sent to the fork. Until anvil has it, it asks the forked RPC, which may refuse
 * (publicnode wants a token for that): asked again.
 */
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

const adapter = dexAdapter(chain.dex);
const contracts = dexContracts(chain.dex, CHAIN_ID)!;
const bot = new TestWallet(KEYS[5]!, provider);
const npm = new Contract(contracts.positionManager, ALGEBRA_POSITION_MANAGER_ABI, bot);
const factory = new Contract(getAddress(await npm.factory()), ALGEBRA_FACTORY_ABI, provider);
const poolAddress = await adapter.poolOf(factory, chain.wrapped, chain.usdc, 0);
const pool = adapter.pool(poolAddress, provider);
assert.equal(getAddress(await pool.token0()), getAddress(chain.wrapped), 'token0 ist der Gas-Coin');
const token = (address: string) =>
  new Contract(
    address,
    ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function deposit() payable'],
    bot,
  );
const wrapped = token(chain.wrapped);
const usdc = token(chain.usdc);

// the gas coin for gas and the position, wrapped; a little USDC (Circle keeps balances at slot 9) to see leftovers
const amount0 = parseEther(chain.amount);
await provider.send('anvil_setBalance', [bot.address, toBeHex(amount0 + parseEther(CHAIN_ID === '137' ? '200' : '1'))]);
await mined(wrapped.deposit({ value: amount0 }));
const slot = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [bot.address, 9]));
await provider.send('anvil_setStorageAt', [chain.usdc, slot, zeroPadValue(toBeHex(parseUnits('1', 6)), 32)]);

// a position just above the price: only token0, out of range
const [{ tick }, spacingRead] = await Promise.all([pool.slot0(), pool.tickSpacing()]);
const spacing = Number(spacingRead);
const lower = Math.ceil((Number(tick) + spacing) / spacing) * spacing;
const upper = lower + 10 * spacing;
await mined(wrapped.approve(contracts.positionManager, MaxUint256));
const receipt = await mined(
  npm.mint({
    token0: chain.wrapped,
    token1: chain.usdc,
    tickLower: lower,
    tickUpper: upper,
    amount0Desired: amount0,
    amount1Desired: 0n,
    amount0Min: 0n,
    amount1Min: 0n,
    recipient: bot.address,
    deadline: 2n ** 40n,
  }),
);
await mined(wrapped.approve(contracts.positionManager, 0n));
const id = BigInt(
  receipt.logs.find((l) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER)!.topics[3]!,
);
console.log(`Position #${id} im echten ${adapter.name}-Pool ${poolAddress}, Tick ${tick}, Abstand ${spacing}, Bereich ${lower}..${upper}`);
const before = [await wrapped.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
const gasBefore = await provider.getBalance(bot.address);

const stateFile = join(WORK, 'fork.json');
const child = spawn(join(BOT, 'node_modules', '.bin', 'tsx'), ['src/index.ts'], {
  cwd: BOT,
  env: {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    RPC_URL: RPC,
    DEX: chain.dex,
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
assert.equal(await adapter.poolOf(factory, position.token0, position.token1, 0), poolAddress, 'derselbe Pool');
assert.equal(getAddress(await npm.ownerOf(next)), bot.address);
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
const after = [await wrapped.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest Gas-Coin = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest USDC = Wallet-Änderung');
// what stayed outside the position: under 1 % of the amount (valued at the pool price)
const sqrt = Number((await pool.slot0()).sqrtPriceX96) / 2 ** 96;
const usdcPerUnit = sqrt * sqrt; // raw token1 per raw token0
const restValue = Number(BigInt(state.leftover0)) * usdcPerUnit + Number(BigInt(state.leftover1));
const total = Number(amount0) * usdcPerUnit;
assert.ok(restValue < total * 0.01, `Rest ${(restValue / 1e6).toFixed(2)} USDC von ${(total / 1e6).toFixed(2)}`);
assert.ok(!output.includes('Quoter nicht verfügbar'), 'Quotes mit dem Algebra-Quoter');
assert.ok(/Getauscht: /.test(output), 'getauscht');
const gas = gasBefore - (await provider.getBalance(bot.address));
console.log(
  `\n✔ ${adapter.name}-Fork (Chain ${CHAIN_ID}): Position #${id} -> #${next} im echten Pool, Adressen aus dexes.ts, ` +
    `Rest ${(restValue / 1e6).toFixed(2)} von ${(total / 1e6).toFixed(2)} USDC, Gas ${gas} wei`,
);
process.exit(0);

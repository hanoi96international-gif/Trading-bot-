// The bot with the real Uniswap V4 contracts and the real ETH/USDC pool (0.05 %) on a local fork of Base (no
// real money: anvil copies the chain state, every transaction stays local). Checks what the local test cannot:
// the contract addresses of dexes.ts (the start command takes them from there), the deployed bytecode and real
// liquidity. A position just above the price (only ETH) is out of range at once: the bot withdraws it, swaps
// about half through the UniversalRouter and mints a new position around the price.
// Permit2 allowances: by signatures in the bot's swap and mint (a plain wallet, as the app's); with FORK_7702=1 the
// test key keeps its EIP-7702 delegation of the real chain and the bot falls back to approval transactions (Permit2
// would check a signature with the delegate's code).
// Usage: npm run e2e:uniswap-v4-fork (E2E_FORK_URL sets the RPC to fork, default mainnet.base.org)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AbiCoder, Contract, JsonRpcProvider, ZeroAddress, getAddress, id as eventTopic, parseUnits, zeroPadValue } from 'ethers';
import { dexContracts } from '../src/dexes.ts';
import type { BotState } from '../src/state.ts';
import { ACTIONS, UniswapV4, liquidityForAmounts, pairKey, poolIdOf, sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS, TestWallet } from './deploy.ts';

const BOT = fileURLToPath(new URL('..', import.meta.url));
// publicnode.com answers requests for older blocks (a fork) only with a token
const FORK = process.env.E2E_FORK_URL ?? 'https://mainnet.base.org';
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8552);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'uniswap-v4-fork-'));
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const coder = AbiCoder.defaultAbiCoder();
const KEY_TYPE = 'tuple(address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)';
const SETTLE_PAIR = 0x0d;

const anvil = spawn(ANVIL, ['--fork-url', FORK, '--chain-id', '8453', '--port', String(PORT), '--silent'], { stdio: 'ignore' });
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, 8453, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const contracts = dexContracts('uniswap-v4', '8453')!;
const v4 = new UniswapV4(
  { positionManager: contracts.positionManager, stateView: contracts.stateView!, quoter: contracts.quoter, swapRouter: contracts.swapRouter },
  provider,
);
assert.equal(await v4.init(), undefined, 'Verträge aus dexes.ts passen zusammen');
const key = pairKey(ZeroAddress, USDC, 500, 10);
const bot = new TestWallet(KEYS[5]!, provider);
const delegated = process.env.FORK_7702 === '1';
if (!delegated) await provider.send('anvil_setCode', [bot.address, '0x']);
assert.equal((await provider.getCode(bot.address)) !== '0x', delegated, delegated ? 'Testschlüssel mit EIP-7702-Delegation' : 'Wallet ohne Code');
const usdc = new Contract(USDC, ['function balanceOf(address) view returns (uint256)'], provider);
const weth = new Contract(v4.weth, ['function balanceOf(address) view returns (uint256)'], provider);

// a position of 0.5 ETH just above the price: only ETH, out of range
const { tick } = await v4.slot0(poolIdOf(key));
const lower = Math.ceil((tick + 30) / 10) * 10;
const upper = lower + 400;
const amount0 = parseUnits('0.5', 18);
const liquidity = liquidityForAmounts(sqrtPriceX96AtTick(tick), sqrtPriceX96AtTick(lower), sqrtPriceX96AtTick(upper), amount0, 0n);
const data = coder.encode(
  ['bytes', 'bytes[]'],
  [
    Uint8Array.from([ACTIONS.MINT_POSITION, SETTLE_PAIR, ACTIONS.SWEEP]),
    [
      coder.encode(
        [KEY_TYPE, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'],
        [[key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks], lower, upper, liquidity, amount0, 0n, bot.address, '0x'],
      ),
      coder.encode(['address', 'address'], [key.currency0, key.currency1]),
      coder.encode(['address', 'address'], [ZeroAddress, bot.address]),
    ],
  ],
);
const receipt = await (await (v4.npm.connect(bot) as Contract).getFunction('modifyLiquidities')(data, 2n ** 40n, { value: amount0 })).wait();
const id = BigInt(receipt.logs.find((l: { topics: string[] }) => l.topics[0] === TRANSFER && BigInt(l.topics[1]!) === 0n).topics[3]);
const mintBlock = receipt.blockNumber + 1;
console.log(`Position #${id} im echten ETH/USDC-Pool (0,05 %), Tick ${tick}, Bereich ${lower}..${upper}`);
const before = [await weth.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
const ethBefore = await provider.getBalance(bot.address);

const stateFile = join(WORK, 'fork.json');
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
const now = (await v4.slot0(position.poolId)).tick;
assert.ok(position.tickLower <= now && now < position.tickUpper, 'neuer Bereich enthält den Preis');
assert.equal(position.key.fee, 500, 'derselbe Pool');
assert.equal(getAddress(await v4.npm.ownerOf(next)), bot.address);
const after = [await weth.balanceOf(bot.address), await usdc.balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(state.leftover0), 'Rest WETH = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(state.leftover1), 'Rest USDC = Wallet-Änderung');
const gas = ethBefore - (await provider.getBalance(bot.address));
// 1.9.2 needed 0.00079 ETH here. Since 1.9.3 the mint keeps a margin for price moves (±0.05 %), which a ±2 % range
// pays with about 2.5 % of the tokens: one increase more (about 0.0003 ETH at this fork's gas price), no approvals
assert.ok(gas >= 0n && gas < parseUnits('0.0012', 18), `Gas-ETH nur für Gas (${gas})`);
// USDC moved by each swap ("Getauscht: −0,227 WETH, +306,979 USDC"): a top-up may correct the ratio a little, but
// no swap back and forth as in 1.9.2 (15 % too much, then back)
const germanNumber = (text: string) => Number(text.replace(/\./g, '').replace(',', '.'));
const usdcSwapped = [...output.matchAll(/Getauscht: .*?[+−]([\d.,]+) USDC/g)].map((match) => germanNumber(match[1]!));
assert.ok(usdcSwapped.length >= 1 && usdcSwapped.length <= 2, `ein oder zwei Tausche (${usdcSwapped.length})`);
if (usdcSwapped.length === 2) assert.ok(usdcSwapped[1]! < usdcSwapped[0]! * 0.02, `zweiter Tausch klein (${usdcSwapped.join(' / ')} USDC)`);
const topUp = output.indexOf('Nicht alles hat gepasst');
assert.ok(topUp < 0 || !output.slice(topUp).includes('für den Position-Manager freigeben'), 'Nachlegen ohne neue Freigabe für den Position-Manager');
assert.ok(!output.includes('Quoter nicht verfügbar'));
// Permit2 events of the bot's wallet since the position was minted by the test: signatures or approvals
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const permit2Logs = (event: string) =>
  provider.getLogs({ address: PERMIT2, fromBlock: mintBlock, toBlock: 'latest', topics: [eventTopic(event), zeroPadValue(bot.address, 32)] });
const [permits, approvals] = await Promise.all([
  permit2Logs('Permit(address,address,address,uint160,uint48,uint48)'),
  permit2Logs('Approval(address,address,address,uint160,uint48)'),
]);
if (delegated) assert.ok(permits.length === 0 && approvals.length > 0, `mit Delegation Freigabe-Transaktionen (${permits.length}/${approvals.length})`);
else assert.ok(permits.length > 0 && approvals.length === 0, `ohne Code nur Signaturen (${permits.length}/${approvals.length})`);
const how = delegated ? `${approvals.length} Permit2-Freigaben als Transaktion (EIP-7702-Wallet)` : `${permits.length} Permit2-Signaturen, keine Freigabe-Transaktion`;
console.log(`\n✔ Base-Fork: Position #${id} -> #${next} im echten ETH/USDC-Pool, Adressen aus dexes.ts, Gas ${gas} wei, ${how}`);
process.exit(0);

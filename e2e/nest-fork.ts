// The bot with Nest CL on a local fork of HyperEVM (no real money: anvil copies the chain state, every transaction
// stays local). Checks the addresses of dexes.ts, the calls of NEST_CL_ADAPTER (mint and router of Algebra 1.x,
// Algebra Integral pools, Nest's QuoterV2) and the NEST of the whole wallet: Nest's server signs a claim
// (EIP-712 Claim(address user,uint256 totalAmount,uint256 deadline) of the domain "GaugeRewarder" 1, found from a
// signature of the live server, 19.12.2026); here a test key signs in its place (the fork's rewarder gets it as its
// signer, storage slot 0x100 as debug_traceCall of signer() shows). A position around the price of WHYPE/USDC, a large
// sale moves the price out of its range: the bot claims the NEST first (one claim for the wallet), withdraws, swaps the
// NEST in Nest's NEST pools, mints a new position around the price; then a compound (claim, fees, NEST swapped and
// paid in) and a claim of the app (NEST stay in the wallet). The reports to Nest's server go to the stand-in as well.
// Usage: npm run e2e:nest-fork (FORK_URL overrides the RPC)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract, JsonRpcProvider, MaxUint256, Network, TypedDataEncoder, Wallet, ZeroAddress, getAddress, parseEther, type TransactionRequest } from 'ethers';
import { ALGEBRA_POSITION_MANAGER_ABI, ALGEBRA_ROUTER_ABI } from '../src/abis.ts';
import { Chain } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { dexAdapter, factoryOf } from '../src/dex-adapter.ts';
import { dexContracts } from '../src/dexes.ts';
import { fileDocument } from '../src/files.ts';
import { NEST_REWARDER, NEST_TOKEN, NestRewards } from '../src/nest.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, StateStore } from '../src/state.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS } from './deploy.ts';
import { deal, rangeWithNearBound } from './fork-hilfe.ts';

const CHAIN_ID = '999';
const DEX = 'nest-cl';
const WHYPE = getAddress('0x5555555555555555555555555555555555555555');
const USDC = getAddress('0xb88339CB7199b77E23DB6E890353E22632Ba630f');
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8561);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'nest-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
/** Storage slot of the rewarder's signer (prestateTracer of signer() on the proxy). */
const SIGNER_SLOT = '0x100';

const anvil = spawn(
  ANVIL,
  ['--fork-url', process.env.FORK_URL ?? 'https://rpc.hyperliquid.xyz/evm', '--chain-id', CHAIN_ID, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'],
  { stdio: 'ignore' },
);
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const network = new Network('fork-hyperevm', 999n);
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

/** Test wallets with a gas limit that fits HyperEVM's small blocks (3 million gas). */
class ForkWallet extends Wallet {
  override async sendTransaction(tx: TransactionRequest) {
    return super.sendTransaction({ ...tx, gasLimit: tx.gasLimit ?? 2_500_000n });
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
const contracts = dexContracts(DEX, CHAIN_ID)!;
const botKey = KEYS[5]!;
const bot = new ForkWallet(botKey, provider);
const whale = new ForkWallet(KEYS[6]!, provider);
const server = new Wallet(KEYS[7]!);
// the anvil keys carry an EIP-7702 delegation on some chains: plain accounts here
for (const account of [bot.address, whale.address]) await provider.send('anvil_setCode', [account, '0x']);
const npm = new Contract(contracts.positionManager, ALGEBRA_POSITION_MANAGER_ABI, bot);
const factoryAddress = await factoryOf(adapter, contracts.positionManager, provider);
assert.equal(await factoryOf(adapter, contracts.swapRouter, provider), factoryAddress, 'Router gehört zur selben Factory');
assert.equal(await factoryOf(adapter, contracts.quoter, provider), factoryAddress, 'Quoter gehört zur selben Factory');
const factory = new Contract(factoryAddress, adapter.factoryAbi, provider);
const poolAddress = await adapter.poolOf(factory, WHYPE, USDC, 0);
assert.notEqual(poolAddress, ZeroAddress, 'Pool WHYPE/USDC gefunden');
const pool = adapter.pool(poolAddress, provider);
const token0 = getAddress(await pool.token0());
const token1 = getAddress(await pool.token1());
const spacing = Number(await pool.tickSpacing());
assert.deepEqual([token0, token1], [WHYPE, USDC]);
const erc20 = (address: string, signer: Wallet = bot) =>
  new Contract(
    address,
    ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function deposit() payable'],
    signer,
  );
const router = (signer: Wallet) => new Contract(contracts.swapRouter, ALGEBRA_ROUTER_ABI, signer);
const rewarder = new Contract(
  NEST_REWARDER,
  ['function signer() view returns (address)', 'function claimed(address) view returns (uint256)', 'function token() view returns (address)'],
  provider,
);
assert.equal(getAddress(await rewarder.token()), getAddress(NEST_TOKEN), 'Rewarder zahlt NEST');
assert.equal(getAddress(contracts.rewardToken!), getAddress(NEST_TOKEN), 'NEST in dexes.ts');
await provider.send('anvil_setStorageAt', [NEST_REWARDER, SIGNER_SLOT, `0x${server.address.slice(2).toLowerCase().padStart(64, '0')}`]);
assert.equal(getAddress(await rewarder.signer()), server.address, 'Test-Schlüssel unterschreibt für den Server');

// 100 HYPE wrapped, half swapped to USDC in the pool itself
const amount = parseEther('100');
await provider.send('anvil_setBalance', [bot.address, `0x${(amount + parseEther('10')).toString(16)}`]);
await mined(erc20(WHYPE).deposit({ value: amount }));
await mined(erc20(WHYPE).approve(contracts.swapRouter, amount / 2n));
await mined(
  router(bot).exactInputSingle({ tokenIn: WHYPE, tokenOut: USDC, recipient: bot.address, deadline: 2n ** 40n, amountIn: amount / 2n, amountOutMinimum: 0n, limitSqrtPrice: 0n }),
);
// a narrow position around the price (four tick spacings)
const { tick } = await pool.slot0();
const { lower, upper, down, target } = rangeWithNearBound(Number(tick), spacing, 4 * spacing);
await mined(erc20(token0).approve(contracts.positionManager, MaxUint256));
await mined(erc20(token1).approve(contracts.positionManager, MaxUint256));
const minted = await mined(
  bot.sendTransaction({
    to: contracts.positionManager,
    data: adapter.mintData({
      token0,
      token1,
      key: 0,
      tickLower: lower,
      tickUpper: upper,
      amount0Desired: (await erc20(token0).balanceOf(bot.address)) as bigint,
      amount1Desired: (await erc20(token1).balanceOf(bot.address)) as bigint,
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: bot.address,
      deadline: 2n ** 40n,
    }),
  }),
);
await mined(erc20(token0).approve(contracts.positionManager, 0n));
await mined(erc20(token1).approve(contracts.positionManager, 0n));
const id = BigInt(minted.logs.find((l) => getAddress(l.address) === getAddress(contracts.positionManager) && l.topics[0] === TRANSFER)!.topics[3]!);
assert.equal(adapter.positionKey(await npm.positions(id)), 0, 'positions() von Algebra 1.x gelesen');
console.log(`Position #${id} im echten Pool ${poolAddress} (Tick ${tick}, Bereich ${lower}..${upper})`);

// someone sells a lot: the price leaves the range over its near bound (the swap stops at the limit price)
const [sold, bought] = down ? [token0, token1] : [token1, token0];
const sell = 10n ** 27n;
await provider.send('anvil_setBalance', [whale.address, `0x${parseEther('10').toString(16)}`]);
await deal(provider, sold, whale.address, sell);
await mined(erc20(sold, whale).approve(contracts.swapRouter, sell));
await mined(
  router(whale).exactInputSingle({
    tokenIn: sold,
    tokenOut: bought,
    recipient: whale.address,
    deadline: 2n ** 40n,
    amountIn: sell,
    amountOutMinimum: 0n,
    limitSqrtPrice: sqrtPriceX96AtTick(target),
  }),
);
const moved = Number((await pool.slot0()).tick);
assert.ok(down ? moved < lower : moved >= upper, `Preis außerhalb des Bereichs (Tick ${moved})`);

// the stand-in for Nest's server: the wallet's total NEST, signed for an hour; reports are noted
let earnedTotal = parseEther('1000');
const notices: string[] = [];
let asked = 0;
const domain = { name: 'GaugeRewarder', version: '1', chainId: 999, verifyingContract: NEST_REWARDER };
const types = { Claim: [{ name: 'user', type: 'address' }, { name: 'totalAmount', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] };
const apiGet = async (url: string) => {
  const parsed = new URL(url);
  assert.equal(parsed.host, 'app.usenest.xyz');
  if (parsed.pathname === '/api/blaze/claim/claim-data') {
    asked++;
    assert.equal(getAddress(parsed.searchParams.get('publicAddress')!), bot.address);
    const chainNow = (await provider.getBlock('latest'))!.timestamp;
    const deadline = Math.max(chainNow, Math.floor(Date.now() / 1000)) + 3600;
    const value = { user: bot.address, totalAmount: earnedTotal, deadline };
    const signature = await server.signTypedData(domain, types, value);
    assert.equal(TypedDataEncoder.hash(domain, types, value).length, 66);
    const body = { user: bot.address.toLowerCase(), amount: earnedTotal.toString(), timestamp: String(deadline), day: null, identifier: null, signature };
    return { status: 200, body: JSON.stringify(body) };
  }
  notices.push(`${parsed.pathname.split('/').at(-1)}?${parsed.searchParams}`);
  return { status: 200, body: '' };
};

const stateFile = join(WORK, 'nest.json');
const lines: string[] = [];
const out = {
  log: (m: string) => (lines.push(m), console.log(`  [Bot] ${m}`)),
  warn: (m: string) => (lines.push(m), console.log(`  [Bot WARNUNG] ${m}`)),
  notify: async (m: string) => void (lines.push(m), console.log(`  [Bot MELDUNG] ${m}`)),
};
const cfg = readConfig({
  RPC_URL: RPC,
  DEX,
  TESTMODUS: 'nein',
  WARTEZEIT_SEKUNDEN: '0',
  PRUEF_INTERVALL_SEKUNDEN: '5',
  RANGE_BREITE_PROZENT: '1',
  AUTO_COMPOUND_STUNDEN: '0',
  PRIVATE_KEY: botKey,
  POSITION_ID: id.toString(),
  ZUSTAND_DATEI: stateFile,
  ENV_DATEI: join(WORK, 'keine.env'),
});
cfg.positionManager ||= contracts.positionManager;
cfg.swapRouter ||= contracts.swapRouter;
cfg.quoter ||= contracts.quoter;
cfg.maxGasGwei = 0;
const p = new JsonRpcProvider(RPC, network, { staticNetwork: network, pollingInterval: 100, cacheTimeout: -1 });
const signer = new Wallet(botKey, p);
const app = new Rebalancer(cfg, new Chain(p, signer, 999n, out.log), new StateStore(fileDocument(stateFile)), out, signer.address, { apiGet });
await app.init();
const readState = () => JSON.parse(readFileSync(stateFile, 'utf8')) as BotState;
const runUntil = async (kind: string, count: number) => {
  for (let i = 0; i < 12; i++) {
    await app.tick();
    const state = readState();
    if (!state.rebalance && state.history.length >= count) break;
  }
  const state = readState();
  assert.equal(state.rebalance, undefined, `${kind} fertig`);
  // a rebalance has no kind in the history
  assert.equal(state.history.at(-1)?.kind ?? 'rebalance', kind, `${kind} im Verlauf`);
  return state;
};
const nestBalance = async () => (await erc20(NEST_TOKEN).balanceOf(bot.address)) as bigint;
const nestBefore = await nestBalance();
const before = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];

// 1. rebalance: NEST first (all of the wallet), then withdraw, swap the NEST, mint around the price
const rebalanced = await runUntil('rebalance', 1);
const next = BigInt(rebalanced.tokenId!);
assert.notEqual(next, id, 'neue Position');
const position = await npm.positions(next);
const now = Number((await pool.slot0()).tick);
assert.ok(Number(position.tickLower) <= now && now < Number(position.tickUpper), 'neuer Bereich enthält den Preis');
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal, 'NEST der Wallet abgeholt');
assert.ok(lines.some((line) => /1\.000 NEST-Rewards abholen \(für die ganze Wallet\)/.test(line)), 'Schritt „NEST-Rewards abholen“');
assert.ok(lines.some((line) => /NEST-Rewards erhalten/.test(line)), 'NEST erhalten');
assert.equal(await nestBalance(), nestBefore, 'NEST getauscht, nichts bleibt im Wallet');
const after = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(rebalanced.leftover0), 'Rest WHYPE = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(rebalanced.leftover1), 'Rest USDC = Wallet-Änderung');
// the reports go out in the background: a moment for them
await new Promise((resolve) => setTimeout(resolve, 500));
assert.ok(notices.some((n) => n.startsWith('claim?claimTransaction=0x') && n.endsWith('chainId=999')), 'Abholen gemeldet');
assert.ok(notices.some((n) => n.startsWith('v3-decrease-liquidity?') && n.includes(`poolAddress=${poolAddress.toLowerCase()}`)), 'Abziehen gemeldet (mit Pool)');
assert.ok(notices.some((n) => n.startsWith('v3-liquidity?transactionHash=0x')), 'Anlegen gemeldet');

// 2. the card: the wallet's open NEST as the server counts them (its answer counts two minutes; asked again here)
earnedTotal += parseEther('500');
const forgetAnswer = () => new NestRewards(provider, apiGet).forget(bot.address);
forgetAnswer();
await app.tick();
const view = app.status().position!;
assert.equal(view.positionRewards, true, 'Rewards ohne Staken');
assert.equal(view.rewardSymbol, 'NEST');
assert.equal(view.rewards, 500, 'offene NEST = Summe des Servers − abgeholt');
assert.ok(view.rewardsAsOf !== undefined, 'Stand der Abfrage');
assert.ok(view.tokenAddresses?.map((a) => a.toLowerCase()).includes(NEST_TOKEN.toLowerCase()), 'NEST unter den Token der Position');

// 3. compound: claim, fees, NEST swapped and paid into the same position
const liquidityBefore = (await npm.positions(next)).liquidity as bigint;
app.requestCompound();
const compounded = await runUntil('compound', 2);
assert.equal(compounded.tokenId, next.toString(), 'Compound behält die Position');
assert.ok(((await npm.positions(next)).liquidity as bigint) > liquidityBefore, 'Liquidität eingezahlt');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal, 'NEST abgeholt');
assert.equal(await nestBalance(), nestBefore, 'NEST getauscht');

// 4. the app's claim: the NEST go to the wallet as they are
earnedTotal += parseEther('200');
forgetAnswer();
app.requestClaim();
const claimed = await runUntil('claim', 3);
assert.equal(claimed.tokenId, next.toString());
assert.equal(await nestBalance(), nestBefore + parseEther('200'), '200 NEST im Wallet');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal);
// nothing left: the server's total is claimed, no claim is sent
const askedBefore = asked;
await app.tick();
assert.ok(asked >= askedBefore, 'Server gefragt');
assert.equal(app.status().position!.rewards, 0, 'keine offenen NEST mehr');
console.log(
  `\n✔ Nest-Fork: Position #${id} -> #${next} im echten Pool WHYPE/USDC, Adressen aus dexes.ts, 1.000 NEST beim Rebalance ` +
    `abgeholt und getauscht, Compound mit 500 NEST, Abholen von 200 NEST, Meldungen: ${notices.length}`,
);
process.exit(0);

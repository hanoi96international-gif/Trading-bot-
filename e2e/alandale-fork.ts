// The bot with Alandale on a local fork of the Robinhood Chain (no real money: anvil copies the chain state, every
// transaction stays local). Checks the addresses of dexes.ts, the calls of ALANDALE_ADAPTER (mint and router of
// Algebra 1.x, Algebra Integral pools, the app's own quoter) and the LUTE of the whole wallet: Alandale's server signs a
// claim at its GaugeRewarder (the same contract as Nest's: EIP-712 Claim(address user,uint256 totalAmount,uint256
// deadline) of the domain "GaugeRewarder" 1, signer in storage slot 0x100); here a test key signs in its place. A
// position around the price of WETH/USDG, a large sale moves the price out of its range: the bot claims the LUTE first
// (one claim for the wallet), withdraws, swaps the LUTE in Alandale's LUTE pools, mints a new position around the
// price; then a compound (claim, LUTE swapped and paid in) and a claim of the app (LUTE stay in the wallet). Alandale's
// server hears nothing from the bot (its app reports nothing either).
// Usage: npm run e2e:alandale-fork (FORK_URL overrides the RPC)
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
import { ALANDALE_REWARDER, ALANDALE_SERVER, NestRewards } from '../src/nest.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { type BotState, StateStore } from '../src/state.ts';
import { sqrtPriceX96AtTick } from '../src/uniswap-v4.ts';
import { KEYS } from './deploy.ts';
import { deal, rangeWithNearBound } from './fork-hilfe.ts';

const CHAIN_ID = '4663';
const DEX = 'alandale';
const WETH = getAddress('0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73');
const USDG = getAddress('0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168');
const LUTE = getAddress('0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA');
const TOKEN = parseEther('1');
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8563);
const RPC = `http://127.0.0.1:${PORT}`;
const WORK = mkdtempSync(join(tmpdir(), 'alandale-fork-'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
/** Storage slot of the rewarder's signer (prestateTracer of signer() on the proxy). */
const SIGNER_SLOT = '0x100';

const anvil = spawn(
  ANVIL,
  ['--fork-url', process.env.FORK_URL ?? 'https://rpc.mainnet.chain.robinhood.com', '--chain-id', CHAIN_ID, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'],
  { stdio: 'ignore' },
);
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const network = new Network('fork-robinhood', 4663n);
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

/** Test wallets with a fixed gas limit (no estimate against the forked state). */
class ForkWallet extends Wallet {
  override async sendTransaction(tx: TransactionRequest) {
    return super.sendTransaction({ ...tx, gasLimit: tx.gasLimit ?? 3_000_000n });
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
const factory = new Contract(factoryAddress, adapter.factoryAbi, provider);
const poolAddress = await adapter.poolOf(factory, WETH, USDG, 0);
assert.notEqual(poolAddress, ZeroAddress, 'Pool WETH/USDG gefunden');
const pool = adapter.pool(poolAddress, provider);
const token0 = getAddress(await pool.token0());
const token1 = getAddress(await pool.token1());
const spacing = Number(await pool.tickSpacing());
assert.deepEqual([token0, token1], [WETH, USDG]);
const erc20 = (address: string, signer: Wallet = bot) =>
  new Contract(
    address,
    ['function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'function approve(address,uint256) returns (bool)', 'function deposit() payable'],
    signer,
  );
const router = (signer: Wallet) => new Contract(contracts.swapRouter, ALGEBRA_ROUTER_ABI, signer);
const rewarder = new Contract(
  ALANDALE_REWARDER,
  ['function signer() view returns (address)', 'function claimed(address) view returns (uint256)', 'function token() view returns (address)'],
  provider,
);
assert.equal(getAddress(await rewarder.token()), LUTE, 'Rewarder zahlt LUTE');
assert.equal(getAddress(contracts.rewardToken!), LUTE, 'LUTE in dexes.ts');
await provider.send('anvil_setStorageAt', [ALANDALE_REWARDER, SIGNER_SLOT, `0x${server.address.slice(2).toLowerCase().padStart(64, '0')}`]);
assert.equal(getAddress(await rewarder.signer()), server.address, 'Test-Schlüssel unterschreibt für den Server');

// 0.4 ETH wrapped, half swapped to USDG in the pool itself (a small pool: about 11 thousand dollars, December 2026)
const amount = parseEther('0.4');
await provider.send('anvil_setBalance', [bot.address, `0x${(amount + parseEther('10')).toString(16)}`]);
await mined(erc20(WETH).deposit({ value: amount }));
await mined(erc20(WETH).approve(contracts.swapRouter, amount / 2n));
await mined(
  router(bot).exactInputSingle({ tokenIn: WETH, tokenOut: USDG, recipient: bot.address, deadline: 2n ** 40n, amountIn: amount / 2n, amountOutMinimum: 0n, limitSqrtPrice: 0n }),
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
// (not the same number for every token: USDG keeps balances in fewer bits than WETH)
const sell = 10n ** (9n + BigInt(await erc20(sold).decimals()));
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

// the stand-in for Alandale's server: the wallet's total LUTE, signed for 30 days (like the live server); the rewarder
// pays from what the gauges handed it
const paid = (await erc20(LUTE).balanceOf(ALANDALE_REWARDER)) as bigint;
// (enough that swapping them is worth the gas: 1,000 LUTE were worth 0.16 dollars on 30.12.2026)
const part = parseEther('50000');
assert.ok(paid > part * 3n, `Rewarder hält LUTE (${paid})`);
const lute = (amount: bigint) => Number(amount / TOKEN).toLocaleString('de-DE');
console.log(`Rewarder: ${lute(paid)} LUTE, je Schritt ${lute(part)}`);
let earnedTotal = part;
const last = part / 5n;
const notices: string[] = [];
let asked = 0;
const domain = { name: 'GaugeRewarder', version: '1', chainId: 4663, verifyingContract: ALANDALE_REWARDER };
const types = { Claim: [{ name: 'user', type: 'address' }, { name: 'totalAmount', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] };
const apiGet = async (url: string) => {
  const parsed = new URL(url);
  assert.equal(parsed.host, 'app.alandale.xyz');
  if (parsed.pathname === '/api/claim') {
    asked++;
    assert.equal(getAddress(parsed.searchParams.get('address')!), bot.address);
    const chainNow = (await provider.getBlock('latest'))!.timestamp;
    const deadline = Math.max(chainNow, Math.floor(Date.now() / 1000)) + 30 * 86400;
    const value = { user: bot.address, totalAmount: earnedTotal, deadline };
    const signature = await server.signTypedData(domain, types, value);
    assert.equal(TypedDataEncoder.hash(domain, types, value).length, 66);
    const body = { totalAmount: earnedTotal.toString(), deadline: String(deadline), signature };
    return { status: 200, body: JSON.stringify(body) };
  }
  notices.push(`${parsed.pathname.split('/').at(-1)}?${parsed.searchParams}`);
  return { status: 200, body: '' };
};

const stateFile = join(WORK, 'alandale.json');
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
assert.equal(cfg.quoter, contracts.quoter, 'eigener Quoter');
cfg.maxGasGwei = 0;
const p = new JsonRpcProvider(RPC, network, { staticNetwork: network, pollingInterval: 100, cacheTimeout: -1 });
const signer = new Wallet(botKey, p);
const app = new Rebalancer(cfg, new Chain(p, signer, 4663n, out.log), new StateStore(fileDocument(stateFile)), out, signer.address, { apiGet });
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
const nestBalance = async () => (await erc20(LUTE).balanceOf(bot.address)) as bigint;
const nestBefore = await nestBalance();
const before = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];

// 1. rebalance: LUTE first (all of the wallet), then withdraw, swap the LUTE, mint around the price
const rebalanced = await runUntil('rebalance', 1);
const next = BigInt(rebalanced.tokenId!);
assert.notEqual(next, id, 'neue Position');
const position = await npm.positions(next);
const now = Number((await pool.slot0()).tick);
assert.ok(Number(position.tickLower) <= now && now < Number(position.tickUpper), 'neuer Bereich enthält den Preis');
assert.equal((await npm.positions(id)).liquidity, 0n, 'alte Position leer');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal, 'LUTE der Wallet abgeholt');
assert.ok(lines.some((line) => line.includes(`${lute(part)} LUTE-Rewards abholen (für die ganze Wallet)`)), 'Schritt „LUTE-Rewards abholen“');
assert.ok(lines.some((line) => /LUTE-Rewards erhalten/.test(line)), 'LUTE erhalten');
assert.equal(await nestBalance(), nestBefore, 'LUTE getauscht, nichts bleibt im Wallet');
const after = [await erc20(token0).balanceOf(bot.address), await erc20(token1).balanceOf(bot.address)] as bigint[];
assert.equal(after[0]! - before[0]!, BigInt(rebalanced.leftover0), 'Rest WETH = Wallet-Änderung');
assert.equal(after[1]! - before[1]!, BigInt(rebalanced.leftover1), 'Rest USDG = Wallet-Änderung');
// Alandale's server hears nothing from the bot (unlike Nest's)
await new Promise((resolve) => setTimeout(resolve, 500));
assert.deepEqual(notices, [], 'keine Meldungen an den Server');

// 2. the card: the wallet's open LUTE as the server counts them (its answer counts two minutes; asked again here)
earnedTotal += part;
const forgetAnswer = () => new NestRewards(provider, apiGet, Date.now, ALANDALE_SERVER).forget(bot.address);
forgetAnswer();
await app.tick();
const view = app.status().position!;
assert.equal(view.positionRewards, true, 'Rewards ohne Staken');
assert.equal(view.rewardSymbol, 'LUTE');
assert.equal(view.rewards, Number(part / TOKEN), 'offene LUTE = Summe des Servers − abgeholt');
assert.ok(view.rewardsAsOf !== undefined, 'Stand der Abfrage');
assert.ok(view.tokenAddresses?.map((a) => a.toLowerCase()).includes(LUTE.toLowerCase()), 'LUTE unter den Token der Position');

// 3. compound: claim, LUTE swapped and paid into the same position
const liquidityBefore = (await npm.positions(next)).liquidity as bigint;
app.requestCompound();
const compounded = await runUntil('compound', 2);
assert.equal(compounded.tokenId, next.toString(), 'Compound behält die Position');
assert.ok(((await npm.positions(next)).liquidity as bigint) > liquidityBefore, 'Liquidität eingezahlt');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal, 'LUTE abgeholt');
assert.equal(await nestBalance(), nestBefore, 'LUTE getauscht');

// 4. the app's claim: the LUTE go to the wallet as they are
earnedTotal += last;
forgetAnswer();
app.requestClaim();
const claimed = await runUntil('claim', 3);
assert.equal(claimed.tokenId, next.toString());
assert.equal(await nestBalance(), nestBefore + last, 'LUTE im Wallet');
assert.equal((await rewarder.claimed(bot.address)) as bigint, earnedTotal);
// nothing left: the server's total is claimed, no claim is sent
const askedBefore = asked;
await app.tick();
assert.ok(asked >= askedBefore, 'Server gefragt');
assert.equal(app.status().position!.rewards, 0, 'keine offenen LUTE mehr');
console.log(
  `\n✔ Alandale-Fork: Position #${id} -> #${next} im echten Pool WETH/USDG, Adressen aus dexes.ts, ${lute(part)} LUTE beim Rebalance ` +
    `abgeholt und getauscht, Compound mit ebenso vielen, Abholen von ${lute(last)} LUTE, keine Meldungen an den Server`,
);
process.exit(0);

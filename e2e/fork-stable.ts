// Check against a fork of Base (real contracts and pools, no real money): a stablecoin position in a pool with little money
// (PancakeSwap V3 EURC/USDC, 0.01 %), out of its range. While no aggregator answers, the swap would cost far too much in the
// own pool: nothing goes out, by hand neither. With KyberSwap back, the bot goes on by itself. npm run fork:stable
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract, JsonRpcProvider, NonceManager, Wallet, parseEther } from 'ethers';
import { KyberClient } from '../src/app/aggregator.ts';
import type { ApiRequest } from '../src/app/device.ts';
import { Chain } from '../src/chain.ts';
import { readConfig } from '../src/config.ts';
import { dexContracts } from '../src/dexes.ts';
import { fileDocument } from '../src/files.ts';
import { Rebalancer } from '../src/rebalancer.ts';
import { StateStore } from '../src/state.ts';

const PORT = Number(process.env.E2E_PORT ?? 8617);
const RPC = `http://127.0.0.1:${PORT}`;
const EURC = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
/** The big pool of the pair: its EURC pay for the position here. */
const HOLDER = '0x7279c08a36333e12c3fc81747963264c100d66fb';
/** Half of it is swapped; the day's money in the pool decides how much is too much for it. */
const AMOUNT = BigInt(process.env.FORK_EURC ?? '2000') * 1_000_000n;
const pancake = dexContracts('pancake-v3', '8453')!;
const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', process.env.FORK_URL ?? 'https://mainnet.base.org', '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, 8453, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
// see fork-aggregator.ts: market makers whose prices are only good for one block refuse on a fork
const POOLS_ONLY = 'includedSources=uniswap,uniswapv3,pancake-v3,sushiswap-v3,aerodrome,aerodrome-cl,curve-stable-ng';
let silent = true;
const kyber = new KyberClient(async (request: ApiRequest) => {
  if (silent) throw new Error('keine Antwort');
  const url = /\/routes\?/.test(request.url) ? `${request.url}&${POOLS_ONLY}` : request.url;
  const response = await fetch(url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(20_000) });
  return { status: response.status, body: await response.text() };
});

const key = new Wallet(Wallet.createRandom().privateKey);
const signer = new NonceManager(key.connect(provider));
for (const address of [key.address, HOLDER]) await provider.send('anvil_setBalance', [address, `0x${parseEther('3').toString(16)}`]);
await provider.send('anvil_impersonateAccount', [HOLDER]);
const erc20 = ['function transfer(address,uint256) returns (bool)', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)'];
await (await (new Contract(EURC, erc20, await provider.getSigner(HOLDER)).transfer as (to: string, amount: bigint) => Promise<{ wait(): Promise<unknown> }>)(key.address, AMOUNT)).wait();
const npm = new Contract(
  pancake.positionManager,
  [
    'function mint((address,address,uint24,int24,int24,uint256,uint256,uint256,uint256,address,uint256)) payable returns (uint256,uint128,uint256,uint256)',
    'function factory() view returns (address)',
    'function decreaseLiquidity((uint256,uint128,uint256,uint256,uint256)) returns (uint256,uint256)',
    'function positions(uint256) view returns (uint96,address,address,address,uint24,int24,int24,uint128 liquidity,uint256,uint256,uint128,uint128)',
  ],
  signer,
);
const factory = new Contract(await npm.factory!(), ['function getPool(address,address,uint24) view returns (address)'], provider);
const pool = new Contract(await factory.getPool!(EURC, USDC, 100), ['function slot0() view returns (uint160 root,int24 tick,uint16,uint16,uint16,uint32,bool)'], provider);
const { root, tick } = await pool.slot0!();
const price = (Number(root) / 2 ** 96) ** 2;
await (await new Contract(EURC, erc20, signer).approve!(pancake.positionManager, AMOUNT)).wait();
// just above the price: all of it is EURC, and half has to be sold
const lower = Number(tick) + 2;
const receipt = await (await npm.mint!([EURC, USDC, 100, lower, lower + 20, AMOUNT, 0, 0, 0, key.address, 2 ** 40], { gasLimit: 1_000_000 })).wait();
const tokenId = String(BigInt(receipt.logs.find((log: { address: string; topics: string[] }) => log.address.toLowerCase() === pancake.positionManager.toLowerCase() && log.topics.length === 4)!.topics[3]));

const work = mkdtempSync(join(tmpdir(), 'fork-stable-'));
const said: string[] = [];
const say = (text: string) => {
  said.push(text);
  console.log(`  ${text.split('\n')[0]!.slice(0, 280)}`);
};
const file = join(work, 'state.json');
const cfg = readConfig({ RPC_URL: RPC, DEX: 'pancake-v3', POSITION_MANAGER_ADRESSE: pancake.positionManager, ROUTER_ADRESSE: pancake.swapRouter, QUOTER_ADRESSE: pancake.quoter, TESTMODUS: 'nein', WARTEZEIT_SEKUNDEN: '0', PRUEF_INTERVALL_SEKUNDEN: '5', PRIVATE_KEY: key.privateKey, POSITION_ID: tokenId, ZUSTAND_DATEI: file, ENV_DATEI: join(work, 'keine.env') });
const bot = new Rebalancer(cfg, new Chain(provider, key.connect(provider), 8453n, say), new StateStore(fileDocument(file)), { log: say, warn: (text) => say(`WARNUNG ${text}`), notify: async (text) => say(`MELDUNG ${text}`) }, key.address, { aggregators: [kyber] });
await bot.init();
const sentBefore = await provider.getTransactionCount(key.address);
const { liquidity } = await npm.positions!(tokenId);
for (let i = 0; i < 3; i++) await bot.tick();
bot.requestRebalance();
await bot.tick();
const reason = bot.status().swapDoubt ?? said.find((text) => /nicht neu aufgestellt/.test(text)) ?? '';
assert.match(reason, /Der Tausch würde gerade .* kosten/, `der Pool ist heute tiefer: FORK_EURC höher setzen (${reason})`);
assert.equal(await provider.getTransactionCount(key.address), sentBefore, 'nichts gesendet');
assert.equal((await npm.positions!(tokenId)).liquidity, liquidity, 'die Position ist unberührt');
console.log(`✔ Dünner Stable-Pool, Vermittler stumm: ${/gerade (.*?) kosten/.exec(reason)?.[1]} hätte der Tausch gekostet; nichts gesendet, auch von Hand nicht`);

silent = false;
for (let i = 0; i < 40 && !said.some((text) => /Rebalance fertig/.test(text)); i++) {
  await bot.tick();
  await provider.send('evm_mine', []);
}
assert.ok(said.some((text) => /Rebalance fertig/.test(text)), 'Rebalance fertig');
assert.ok(said.some((text) => /^Tausche .* über KyberSwap/.test(text)), 'über KyberSwap getauscht');
const { swaps } = bot.status().stats?.earn ?? { swaps: NaN };
const share = Math.abs(swaps) / ((Number(AMOUNT) / 1e6) * price);
assert.ok(share < 0.001, `Kosten des Tauschs: ${(share * 100).toFixed(3)} % des Geldes`);
console.log(`✔ Vermittler wieder da: von selbst neu aufgestellt, der Tausch kostete ${(share * 100).toFixed(3)} % des Geldes`);
process.exit(0);

// Check against a fork of Base (real pools and contracts, no real money): the app's swap and „Position anlegen“
// (src/app/trader.ts) for Aero, Uniswap V3, PancakeSwap V3 and SushiSwap V3, each WETH/USDC with only USDC in (the
// app swaps the right part), Aero staked in its gauge. A fresh random wallet gets ETH from anvil.
// Needs anvil and a Base RPC: FORK_URL=https://… (default: base-rpc.publicnode.com). npm run fork:anlegen
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Contract, JsonRpcProvider, Wallet, getAddress, parseEther, parseUnits } from 'ethers';
import { type DexId, dexContracts } from '../src/dexes.ts';
import type { Engine } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { type PoolInfo, Trader } from '../src/app/trader.ts';
import { WalletHome } from '../src/app/wallet-home.ts';

const FORK_URL = process.env.FORK_URL ?? 'https://base-rpc.publicnode.com';
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8601);
const RPC = `http://127.0.0.1:${PORT}`;
const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

const anvil = spawn(ANVIL, ['--fork-url', FORK_URL, '--port', String(PORT), '--silent'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, 8453, { staticNetwork: true });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const key = Wallet.createRandom();
const me = key.address;
await provider.send('anvil_setBalance', [me, `0x${parseEther('5').toString(16)}`]);

// the app's wallet part, with an engine that only signs; every request goes to the fork, never to the real chain
const settings = defaultSettings();
settings.chains['8453'] = { rpcUrl: RPC };
const engine = {
  address: me,
  signerOn: (p: JsonRpcProvider) => key.connect(p),
  sendLock: () => ({ run: <T>(job: () => Promise<T>) => job() }),
} as unknown as Engine;
const wallet = new WalletHome({
  engine: () => engine,
  settings,
  contracts: DEFAULT_CONTRACTS,
  post: async (url, body) => {
    if (url !== RPC) throw new Error(`nur der Fork: ${url}`);
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    return { status: response.status, body: await response.text() };
  },
});
const trader = new Trader(wallet, DEFAULT_CONTRACTS);
const erc20 = (address: string) => new Contract(address, ['function balanceOf(address) view returns (uint256)'], provider);
const results: string[] = [];
const log = (text: string) => console.log(`  … ${text}`);

// ------------------------------------------------------------------ swap: 1 ETH to USDC (the best direct pool)
{
  const plan = await trader.prepareSwap({ chainId: '8453', tokenOut: USDC, amount: '1', slippagePercent: 0.5 });
  console.log(plan.lines.join('\n'));
  const { received } = await trader.swap(plan, log);
  assert.ok(received >= plan.minOut, 'mindestens der Mindestbetrag');
  results.push(`Tausch 1 ETH → ${Number(received) / 1e6} USDC (${plan.wayLabel})`);
}

// ------------------------------------------------------------------ positions: 300 USDC each, ±5 %
const targets: { dex: DexId; keys: number[] }[] = [
  { dex: 'aero', keys: [100] },
  { dex: 'uniswap-v3', keys: [500, 3000, 100] },
  { dex: 'pancake-v3', keys: [100, 500, 2500] },
  { dex: 'sushi-v3', keys: [500, 3000, 100] },
];
for (const { dex, keys } of targets) {
  let info: PoolInfo | undefined;
  for (const key of keys) {
    try {
      info = await trader.poolInfo(dex === 'aero' ? { chainId: '8453', dex, tokens: [WETH, USDC], tickSpacing: key } : { chainId: '8453', dex, tokens: [WETH, USDC], fee: key });
      break;
    } catch (error) {
      log(`${dex} ${key}: ${(error as Error).message}`);
    }
  }
  if (!info) {
    results.push(`${dex}: kein WETH/USDC-Pool auf Base gefunden`);
    continue;
  }
  const usdcIs0 = getAddress(info.token0.address) === getAddress(USDC);
  const plan = await trader.planCreate({
    info,
    amount0: usdcIs0 ? '300' : '',
    amount1: usdcIs0 ? '' : '300',
    rangePercent: 5,
    stake: dex === 'aero',
  });
  console.log(`\n=== ${dex} (Schlüssel ${info.key}) ===\n${plan.lines.join('\n')}`);
  const usdcBefore = (await erc20(USDC).balanceOf(me)) as bigint;
  const result = await trader.create(plan, log);
  const used = usdcBefore - ((await erc20(USDC).balanceOf(me)) as bigint);
  assert.ok(used > parseUnits('299', 6) && used <= parseUnits('300', 6), `${dex}: USDC eingesetzt ${used}`);
  const npm = new Contract(
    info.dex === 'aero' ? DEFAULT_CONTRACTS.positionManager : dexContracts(info.dex, '8453')!.positionManager,
    ['function ownerOf(uint256) view returns (address)'],
    provider,
  );
  const owner = getAddress(await npm.ownerOf(BigInt(result.tokenId)));
  if (dex === 'aero') assert.equal(owner, getAddress(info.gauge!), 'Aero: im Gauge gestaked');
  else assert.equal(owner, me, `${dex}: Position in der Wallet`);
  results.push(
    `${dex}: Position #${result.tokenId} (Pool ${info.key}) mit 300 USDC, ±5 %${result.staked ? ', gestaked' : ''}, Rest ${Number(result.rest0)} / ${Number(result.rest1)} (Roheinheiten)`,
  );
}

console.log(`\nFork-Prüfung bestanden:\n${results.map((line) => `✔ ${line}`).join('\n')}`);
process.exit(0);

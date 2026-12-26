// Check against a fork of Base, Arbitrum, Ethereum or OP Mainnet (FORK_CHAIN; real vaults, no real money): the vault
// finder's best vaults on that chain that the app can
// deposit into (ERC-4626), their addresses from DefiLlama's details, then deposit, part withdrawal and withdrawal of
// everything with src/app/vault-trader.ts. USDC vaults get 100 USDC (swapped from ETH first), WETH vaults 0.05 ETH
// (wrapped by the app); FORK_DEAL=1 puts the USDC into the wallet without a swap (slow RPCs). Needs anvil, an RPC of the chain (FORK_URL) and yields.llama.fi. npm run fork:vaults
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { AbiCoder, JsonRpcProvider, Wallet, keccak256, parseEther, parseUnits, toBeHex, zeroPadValue } from 'ethers';
import type { Engine } from '../src/app/engine.ts';
import { PoolDetailsClient } from '../src/app/pool-details.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { Trader } from '../src/app/trader.ts';
import { VaultTrader } from '../src/app/vault-trader.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { SendLock } from '../src/chain.ts';
import { type FinderVault, finderVaults, rankVaults } from '../src/vaults.ts';

/** Chains with ETH as gas: an RPC that can be forked, USDC and WETH. */
const FORK_CHAINS: Record<string, { name: string; rpc: string; usdc: string; weth: string }> = {
  '8453': { name: 'Base', rpc: 'https://mainnet.base.org', usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', weth: '0x4200000000000000000000000000000000000006' },
  '42161': { name: 'Arbitrum', rpc: 'https://arb1.arbitrum.io/rpc', usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', weth: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' },
  '1': { name: 'Ethereum', rpc: 'https://ethereum-rpc.publicnode.com', usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', weth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' },
  '10': { name: 'OP Mainnet', rpc: 'https://mainnet.optimism.io', usdc: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85', weth: '0x4200000000000000000000000000000000000006' },
};
const CHAIN = process.env.FORK_CHAIN ?? '8453';
const FORK = FORK_CHAINS[CHAIN];
if (!FORK) throw new Error(`FORK_CHAIN ${CHAIN}: nur ${Object.keys(FORK_CHAINS).join(', ')}`);
const FORK_URL = process.env.FORK_URL ?? FORK.rpc;
const ANVIL = process.env.ANVIL ?? 'anvil';
const PORT = Number(process.env.E2E_PORT ?? 8602);
const RPC = `http://127.0.0.1:${PORT}`;
const WETH = FORK.weth.toLowerCase();
const USDC = FORK.usdc;
const WANTED = Number(process.env.VAULTS ?? 8);

// the vaults first (before the fork, so the fork's block is new)
const response = await fetch('https://yields.llama.fi/pools');
const list = ((await response.json()) as { data: unknown[] }).data;
const vaults = rankVaults(finderVaults(list as never), { group: 'all', depositOnly: true, minTvlUsd: 1_000_000 }).filter(
  (vault) => vault.chainId === CHAIN && vault.asset && [USDC.toLowerCase(), WETH].includes(vault.asset.toLowerCase()),
);
const chosen: FinderVault[] = [];
for (const vault of vaults) {
  // a few of each protocol, the best first
  if (chosen.filter((other) => other.project === vault.project).length >= 2) continue;
  chosen.push(vault);
  if (chosen.length >= WANTED) break;
}
const details = new PoolDetailsClient(async (request) => {
  const answer = await fetch(request.url);
  return { status: answer.status, body: await answer.text() };
});

// public RPCs limit the requests: anvil retries a refused one after a pause instead of failing
const anvil = spawn(ANVIL, ['--fork-url', FORK_URL, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], {
  stdio: 'ignore',
});
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, Number(CHAIN), { staticNetwork: true });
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
await provider.send('anvil_setBalance', [key.address, `0x${parseEther('5').toString(16)}`]);
const settings = defaultSettings();
settings.chains[CHAIN] = { rpcUrl: RPC };
// the app's lock (one transaction at a time, nonce and block of the last one)
const sendLock = new SendLock();
const engine = {
  address: key.address,
  signerOn: (p: JsonRpcProvider) => key.connect(p),
  sendLock: () => sendLock,
} as unknown as Engine;
const wallet = new WalletHome({
  engine: () => engine,
  settings,
  contracts: DEFAULT_CONTRACTS,
  post: async (url, body) => {
    if (url !== RPC) throw new Error(`nur der Fork: ${url}`);
    const answer = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    return { status: answer.status, body: await answer.text() };
  },
});
const trader = new Trader(wallet, DEFAULT_CONTRACTS);
const vaultTrader = new VaultTrader(wallet);
const log = (text: string) => console.log(`  … ${text}`);
if (process.env.FORK_DEAL) {
  // slow RPCs (Ethereum over publicnode): 5,000 USDC straight into the wallet instead of quotes over all pools (the
  // mapping of balances is slot 9 of Circle's USDC on every chain here)
  const slot = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [key.address, 9]));
  await provider.send('anvil_setStorageAt', [USDC, slot, zeroPadValue(toBeHex(parseUnits('5000', 6)), 32)]);
  const usdc = (await wallet.token(CHAIN, USDC))!;
  assert.equal(usdc.symbol, 'USDC');
} else {
  const plan = await trader.prepareSwap({ chainId: CHAIN, tokenOut: USDC, amount: '1.5', slippagePercent: 0.5 });
  await trader.swap(plan, log);
}

const results: string[] = [];
let worked = 0;
for (const vault of chosen) {
  console.log(`\n=== ${vault.name} (${vault.protocol}, APY ${vault.apy.toFixed(2)} %, TVL ${(vault.tvlUsd / 1e6).toFixed(1)} M$) ===`);
  try {
    const { address } = await details.details(vault.id);
    if (!address) {
      results.push(`– ${vault.protocol} ${vault.name}: DefiLlama nennt keine Adresse`);
      continue;
    }
    const weth = vault.asset!.toLowerCase() === WETH;
    let info = await vaultTrader.inspect(CHAIN, address, vault.asset);
    console.log(`${info.name} (${info.symbol}) ${address}, Token ${info.asset.symbol}`);
    const plan = await vaultTrader.planDeposit(info, weth ? '0.05' : '100');
    console.log(plan.lines.join('\n'));
    for (const warning of plan.warnings) console.log(`⚠ ${warning}`);
    const deposited = await vaultTrader.deposit(plan, log);
    assert.ok(deposited.shares * 10_000n >= plan.shares * 9_800n, 'Anteile wie angezeigt');
    info = await vaultTrader.inspect(CHAIN, address, vault.asset);
    const [holding] = await vaultTrader.holdings([
      { chainId: CHAIN, address, name: info.name, protocol: vault.protocol, asset: info.asset.address, assetSymbol: info.asset.symbol, assetDecimals: info.asset.decimals, shareDecimals: info.decimals },
    ]);
    assert.equal(holding!.shares, info.shares);
    // some vaults lock what was just paid in for a moment (IPOR Fusion: a second): the app names the time, then it goes
    const takePart = async () => {
      const part = await vaultTrader.planWithdraw(info, false, weth ? '0.01' : '20', false);
      return { part, partResult: await vaultTrader.withdraw(part, log) };
    };
    const { part, partResult } = await takePart().catch(async (error: Error) => {
      if (!/Sperrfrist/.test(error.message)) throw error;
      console.log(`⚠ ${error.message}`);
      await provider.send('evm_increaseTime', [60]);
      await provider.send('evm_mine', []);
      return takePart();
    });
    assert.ok(partResult.received >= part.assets - 2n, 'Teil abgehoben');
    info = await vaultTrader.inspect(CHAIN, address, vault.asset);
    // the raw call: ethers answers the same getBalance within 250 ms from its cache, and the local fork is faster
    const nativeOf = async () => BigInt(await provider.send('eth_getBalance', [key.address, 'latest']));
    const nativeBefore = await nativeOf();
    const all = await vaultTrader.planWithdraw(info, true, '', true);
    for (const warning of all.warnings) console.log(`⚠ ${warning}`);
    const allResult = await vaultTrader.withdraw(all, log);
    const after = await vaultTrader.inspect(CHAIN, address, vault.asset);
    const back = Number(partResult.received + allResult.received) / 10 ** info.asset.decimals;
    if (weth) {
      assert.ok((await nativeOf()) > nativeBefore, 'als ETH zurück');
    }
    worked++;
    results.push(
      `✔ ${vault.protocol} ${info.name}: ${weth ? '0,05 WETH (aus ETH)' : '100 USDC'} eingezahlt → ${Number(deposited.shares) / 10 ** info.decimals} ${info.symbol}, zurück ${back.toFixed(6)} ${info.asset.symbol}${after.shares > 0n ? `, Rest ${after.shares} Anteile` : ''}`,
    );
  } catch (error) {
    results.push(`✘ ${vault.protocol} ${vault.name}: ${(error as Error).message}`);
  }
}
console.log(`\nFork-Prüfung Vaults (${chosen.length} der besten einzahlbaren auf ${FORK.name}):`);
for (const line of results) console.log(line);
assert.ok(worked >= Math.min(3, chosen.length), 'mindestens drei Vaults gehen');
process.exit(0);

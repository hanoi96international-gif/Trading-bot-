// Check against a fork of a chain (real contracts, no real money): what the pool switcher sends over Relay when a
// position moves to another chain. A live quote of api.relay.link for each token, checked by the app (relay.ts), its
// approval and deposit sent to the fork by the app's bridge (bridge.ts): the amount leaves the wallet, nothing more.
// The arrival on the other chain is Relay's part and cannot be seen on a fork. Without a key Relay allows few quotes:
// the script asks for one per token. FORK_CHAIN=8453 (Base to Arbitrum, default) or 42161 (back). npm run fork:relay
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { AbiCoder, Contract, JsonRpcProvider, Wallet, formatUnits, keccak256, parseEther, parseUnits, toBeHex } from 'ethers';
import { Bridge } from '../src/app/bridge.ts';
import type { ApiRequest } from '../src/app/device.ts';
import type { Engine } from '../src/app/engine.ts';
import { RelayClient, type RelayToken } from '../src/app/relay.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { SendLock } from '../src/chain.ts';
import { chainLabel } from '../src/chains.ts';

const WETH: Record<string, string> = { '8453': '0x4200000000000000000000000000000000000006', '42161': '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1' };
const USDC: Record<string, string> = { '8453': '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', '42161': '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' };
const RPCS: Record<string, string> = { '8453': 'https://mainnet.base.org', '42161': 'https://arb1.arbitrum.io/rpc' };
/** Slot of the balances in Circle's USDC. */
const USDC_BALANCES = 9;

const FROM = process.env.FORK_CHAIN ?? '8453';
if (!RPCS[FROM]) throw new Error(`FORK_CHAIN ${FROM}: nur ${Object.keys(RPCS).join(', ')}`);
const TO = FROM === '8453' ? '42161' : '8453';
const PORT = Number(process.env.E2E_PORT ?? 8612);
const RPC = `http://127.0.0.1:${PORT}`;
const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', process.env.FORK_URL ?? RPCS[FROM]!, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, Number(FROM), { staticNetwork: true });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const key = Wallet.createRandom().connect(provider);
await provider.send('anvil_setBalance', [key.address, `0x${parseEther('3').toString(16)}`]);
await provider.send('anvil_setStorageAt', [
  USDC[FROM],
  keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [key.address, USDC_BALANCES])),
  toBeHex(parseUnits('2000', 6), 32),
]);
await (await key.sendTransaction({ to: WETH[FROM], value: parseEther('1') })).wait();

const settings = defaultSettings();
settings.chains[FROM] = { rpcUrl: RPC };
const sendLock = new SendLock();
const engine = { address: key.address, signerOn: (p: JsonRpcProvider) => key.connect(p), sendLock: () => sendLock } as unknown as Engine;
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
const relay = new RelayClient(async (request: ApiRequest) => {
  const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: await response.text() };
}, () => undefined);
const bridge = new Bridge(wallet, relay);

const token = (chainId: string, address: string, symbol: string, decimals: number) => ({ chainId, address, symbol, decimals }) as RelayToken;
for (const [symbol, list, decimals, amount] of [
  ['USDC', USDC, 6, '1000'],
  ['WETH', WETH, 18, '0.5'],
] as const) {
  const contract = new Contract(list[FROM]!, ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)'], provider);
  const before = (await contract.balanceOf!(key.address)) as bigint;
  const plan = await bridge.prepare({ from: token(FROM, list[FROM]!, symbol, decimals), to: token(TO, list[TO]!, symbol, decimals), amount, slippagePercent: 1 });
  const { quote } = plan;
  const sent = parseUnits(amount, decimals);
  assert.equal(quote.amountIn, sent);
  assert.ok(quote.minOut <= quote.amountOut && quote.minOut >= (sent * 98n) / 100n, `mindestens ${quote.minOut}`);
  assert.ok(quote.requestId, 'Relay nennt die Nummer, mit der der Bot den Weg verfolgt');
  const result = await bridge.execute(plan, () => undefined);
  const after = (await contract.balanceOf!(key.address)) as bigint;
  assert.equal(before - after, sent, 'genau der Betrag ging ab');
  for (const tx of quote.txs) if (tx.approve) assert.equal(await contract.allowance!(key.address, tx.approve.spender), 0n, 'keine Freigabe bleibt übrig');
  const status = await relay.status(quote);
  console.log(
    `✔ Relay ${chainLabel(FROM)} → ${chainLabel(TO)}: ${amount} ${symbol} eingezahlt (${result.hashes.length} Transaktionen), Angebot ${formatUnits(quote.amountOut, decimals)} (${(
      (Number(quote.amountOut - sent) / Number(sent)) *
      100
    ).toFixed(3)} %), etwa ${quote.seconds} s, Stand bei Relay „${status.state}“`,
  );
}
process.exit(0);

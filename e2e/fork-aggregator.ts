// Check against a fork of a chain (real contracts, no real money): swaps of the app over KyberSwap and Velora, each with
// a live route of its API, built and checked by the app (src/app/aggregator.ts, velora.ts) and sent to the fork over the
// trader (approval of the amount, receipt, what arrived): the gas coin into USDC, USDC into a coin, that coin back into
// the gas coin. Needs aggregator-api.kyberswap.com and api.paraswap.io.
// FORK_CHAIN=8453 (Base, default) or 42161 (Arbitrum); FORK_AGGREGATORS=kyberswap,velora picks. npm run fork:aggregator
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { JsonRpcProvider, Wallet, formatUnits, parseEther, parseUnits } from 'ethers';
import { KyberClient, type SwapAggregator } from '../src/app/aggregator.ts';
import type { ApiRequest } from '../src/app/device.ts';
import type { Engine } from '../src/app/engine.ts';
import { DEFAULT_CONTRACTS, defaultSettings } from '../src/app/settings.ts';
import { type SwapPlan, Trader } from '../src/app/trader.ts';
import { VeloraClient } from '../src/app/velora.ts';
import { WalletHome } from '../src/app/wallet-home.ts';
import { SendLock } from '../src/chain.ts';
import { chainLabel } from '../src/chains.ts';

const CHAINS: Record<string, { rpc: string; usdc: string; coin: string; coinSymbol: string }> = {
  '8453': {
    rpc: 'https://base-rpc.publicnode.com',
    usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    coin: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
    coinSymbol: 'cbBTC',
  },
  '42161': {
    rpc: 'https://arb1.arbitrum.io/rpc',
    usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    coin: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f',
    coinSymbol: 'WBTC',
  },
};
const CHAIN_ID = process.env.FORK_CHAIN ?? '8453';
const chain = CHAINS[CHAIN_ID];
if (!chain) throw new Error(`FORK_CHAIN ${CHAIN_ID}: nur ${Object.keys(CHAINS).join(', ')}`);
const PORT = Number(process.env.E2E_PORT ?? 8611);
const RPC = `http://127.0.0.1:${PORT}`;
const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--fork-url', process.env.FORK_URL ?? chain.rpc, '--port', String(PORT), '--silent', '--retries', '20', '--fork-retry-backoff', '2000'], { stdio: 'ignore' });
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(RPC, Number(CHAIN_ID), { staticNetwork: true });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 300) throw new Error('anvil startet nicht (Fork)');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

// Velora likes to route over market makers whose prices are only good for the block they were written in; on a fork these
// refuse (the same transaction simulated on the live chain goes through, 22.12.2026), and since December 2026 KyberSwap
// does so, too (its ways with Metric or DODO: 13 of 13 went through on the live chains, 26.12.2026). FORK_LIVE_MAKERS=1
// leaves them in.
const POOLS_ONLY = 'includeDEXS=UniswapV3,UniswapV2,PancakeswapV3,SushiSwapV3,CurveV1,CamelotV3';
const KYBER_POOLS_ONLY = 'includedSources=uniswap,uniswapv3,pancake-v3,sushiswap-v3,aerodrome,aerodrome-cl,camelot-v3,curve-stable-ng,curve-tricrypto-ng';
const requester = async (request: ApiRequest) => {
  if (!process.env.FORK_LIVE_MAKERS && request.url.startsWith('https://api.paraswap.io/prices')) request = { ...request, url: `${request.url}&${POOLS_ONLY}` };
  if (!process.env.FORK_LIVE_MAKERS && /kyberswap\.com\/[^?]+\/routes\?/.test(request.url)) request = { ...request, url: `${request.url}&${KYBER_POOLS_ONLY}` };
  const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: await response.text() };
};
const wanted = (process.env.FORK_AGGREGATORS ?? 'kyberswap,velora').split(',');
const clients: SwapAggregator[] = [new KyberClient(requester), new VeloraClient(requester)].filter((client) => wanted.includes(client.id));
const settings = defaultSettings();
settings.chains[CHAIN_ID] = { rpcUrl: RPC };

for (const client of clients) {
  const key = Wallet.createRandom();
  await provider.send('anvil_setBalance', [key.address, `0x${parseEther('3').toString(16)}`]);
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
  const trader = new Trader(wallet, DEFAULT_CONTRACTS, [client]);
  const decimals: Record<string, number> = { [chain.usdc]: 6, [chain.coin]: 8 };
  /** One swap of the app over this aggregator: route, checked transaction, approval of the amount, what arrived. */
  const swap = async (tokenIn: string | undefined, tokenOut: string | undefined, amount: string, label: string): Promise<bigint> => {
    const [dIn, dOut] = [tokenIn ? decimals[tokenIn]! : 18, tokenOut ? decimals[tokenOut]! : 18];
    const route = await client.route(CHAIN_ID, tokenIn, tokenOut, parseUnits(amount, dIn), { in: dIn, out: dOut });
    assert.ok(route, `${client.name}: kein Weg für ${label}`);
    const minOut = (route.amountOut * 99n) / 100n;
    // the plan of the app for this way (prepareSwap would first ask every pool of the chain over the public RPC)
    const ref = (token: string | undefined, decimalsOf: number) => ({ address: token ?? '', symbol: token ? token.slice(0, 6) : 'ETH', decimals: decimalsOf });
    const plan = {
      chainId: CHAIN_ID,
      via: client.id,
      wayLabel: client.name,
      route,
      tokenIn: ref(tokenIn, dIn),
      tokenOut: ref(tokenOut, dOut),
      symbolIn: tokenIn ? tokenIn.slice(0, 6) : 'ETH',
      symbolOut: tokenOut ? tokenOut.slice(0, 6) : 'ETH',
      nativeIn: !tokenIn,
      nativeOut: !tokenOut,
      amountIn: route.amountIn,
      quoteOut: route.amountOut,
      minOut,
      slippagePercent: 1,
    } as unknown as SwapPlan;
    const result = await trader.swap(plan, () => undefined);
    assert.ok(result.received >= minOut, `${label}: ${result.received} statt mindestens ${minOut}`);
    assert.equal(result.hashes.length, tokenIn ? 2 : 1, tokenIn ? 'Freigabe und Tausch' : 'nur der Tausch');
    const off = (Number(result.received - route.amountOut) / Number(route.amountOut)) * 100;
    console.log(`✔ ${client.name} auf ${chainLabel(CHAIN_ID)}: ${label}, ${amount} → ${formatUnits(result.received, dOut)} (Angebot ${off >= 0 ? '+' : ''}${off.toFixed(3)} %, über ${route.sources.slice(0, 4).join(', ')})`);
    return result.received;
  };
  const usdc = await swap(undefined, chain.usdc, '1', 'ETH → USDC');
  const coin = await swap(chain.usdc, chain.coin, formatUnits(usdc / 2n, 6), `USDC → ${chain.coinSymbol}`);
  await swap(chain.coin, undefined, formatUnits(coin, 8), `${chain.coinSymbol} → ETH`);
}
process.exit(0);

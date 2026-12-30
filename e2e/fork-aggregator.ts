// Check against a fork of a chain (real contracts, no real money): swaps of the app over KyberSwap and Velora, each with
// a live route of its API, built and checked by the app (src/app/aggregator.ts, velora.ts) and sent to the fork over the
// trader (approval of the amount, receipt, what arrived): the gas coin into USDC, USDC into a coin, that coin back into
// the gas coin. Needs aggregator-api.kyberswap.com and api.paraswap.io.
// FORK_CHAIN=8453 (Base, default), 42161 (Arbitrum), 4663 (Robinhood Chain), 57073 (Ink, KyberSwap only) or 999 (HyperEVM); FORK_AGGREGATORS=kyberswap,velora picks. npm run fork:aggregator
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

interface ForkChain {
  rpc: string;
  /** The gas coin's symbol and what the first swap sells of it. */
  gas?: { symbol: string; amount: string };
  usdc: string;
  coin: string;
  coinSymbol: string;
  /** Decimals of the coin (8 for the wrapped bitcoins). */
  coinDecimals?: number;
  /** KyberSwap's sources on this chain whose prices are the pools' own. */
  sources?: string;
}

const CHAINS: Record<string, ForkChain> = {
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
  '4663': {
    rpc: 'https://rpc.mainnet.chain.robinhood.com',
    usdc: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
    coin: '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec',
    coinSymbol: 'NVDA',
    coinDecimals: 18,
    sources: 'uniswapv3,uniswap-v4',
  },
  '57073': {
    rpc: 'https://rpc-gel.inkonchain.com',
    usdc: '0x0200C29006150606B650577BBE7B6248F58470c1',
    coin: '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98',
    coinSymbol: 'kBTC',
    sources: 'uniswapv3,uniswap-v4,aero-cl',
  },
  '999': {
    rpc: 'https://rpc.hyperliquid.xyz/evm',
    gas: { symbol: 'HYPE', amount: '20' },
    usdc: '0xb88339CB7199b77E23DB6E890353E22632Ba630f',
    coin: '0x9FDBdA0A5e284c32744D2f17Ee5c74B284993463',
    coinSymbol: 'UBTC',
    sources: 'uniswapv3,project-x,hyperswap-v3,ramses-v3',
  },
  '5042': {
    rpc: 'https://rpc.mainnet.arc.io',
    gas: { symbol: 'USDC', amount: '100' },
    usdc: '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1', // EURC
    coin: '0x171a4217b86a807a64eb94757db6849fb4bdbaa0',
    coinSymbol: 'cirBTC',
    sources: 'uniswapv3,uniswap-v4,aero-cl',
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
  if (!process.env.FORK_LIVE_MAKERS && /kyberswap\.com\/[^?]+\/routes\?/.test(request.url)) request = { ...request, url: `${request.url}&${chain.sources ? `includedSources=${chain.sources}` : KYBER_POOLS_ONLY}` };
  const response = await fetch(request.url, { method: request.method, headers: { 'content-type': 'application/json', ...(request.headers ?? {}) }, body: request.body, signal: AbortSignal.timeout(30_000) });
  return { status: response.status, body: await response.text() };
};
const wanted = (process.env.FORK_AGGREGATORS ?? 'kyberswap,velora').split(',');
const clients: SwapAggregator[] = [new KyberClient(requester), new VeloraClient(requester)].filter((client) => wanted.includes(client.id) && client.supports(CHAIN_ID));
const gas = chain.gas ?? { symbol: 'ETH', amount: '1' };
const settings = defaultSettings();
settings.chains[CHAIN_ID] = { rpcUrl: RPC };

for (const client of clients) {
  const key = Wallet.createRandom();
  await provider.send('anvil_setBalance', [key.address, `0x${(parseEther(gas.amount) * 3n).toString(16)}`]);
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
  const decimals: Record<string, number> = { [chain.usdc]: 6, [chain.coin]: chain.coinDecimals ?? 8 };
  /** One swap of the app over this aggregator: route, checked transaction, approval of the amount, what arrived. */
  const swap = async (tokenIn: string | undefined, tokenOut: string | undefined, amount: string, label: string): Promise<bigint> => {
    const [dIn, dOut] = [tokenIn ? decimals[tokenIn]! : 18, tokenOut ? decimals[tokenOut]! : 18];
    const route = await client.route(CHAIN_ID, tokenIn, tokenOut, parseUnits(amount, dIn), { in: dIn, out: dOut });
    assert.ok(route, `${client.name}: kein Weg für ${label}`);
    const minOut = (route.amountOut * 99n) / 100n;
    // the plan of the app for this way (prepareSwap would first ask every pool of the chain over the public RPC)
    const ref = (token: string | undefined, decimalsOf: number) => ({ address: token ?? '', symbol: token ? token.slice(0, 6) : gas.symbol, decimals: decimalsOf });
    const plan = {
      chainId: CHAIN_ID,
      via: client.id,
      wayLabel: client.name,
      route,
      tokenIn: ref(tokenIn, dIn),
      tokenOut: ref(tokenOut, dOut),
      symbolIn: tokenIn ? tokenIn.slice(0, 6) : gas.symbol,
      symbolOut: tokenOut ? tokenOut.slice(0, 6) : gas.symbol,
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
  const usdc = await swap(undefined, chain.usdc, gas.amount, `${gas.symbol} → Dollar`);
  const coin = await swap(chain.usdc, chain.coin, formatUnits(usdc / 2n, 6), `Dollar → ${chain.coinSymbol}`);
  await swap(chain.coin, undefined, formatUnits(coin, chain.coinDecimals ?? 8), `${chain.coinSymbol} → ${gas.symbol}`);
}
process.exit(0);

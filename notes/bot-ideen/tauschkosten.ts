// What a swap really costs over the best way (KyberSwap or Velora): there and back again with the output, half of what is
// lost. Against the assumption of src/range-economics.ts (the pool's own fee + 0.02 %). npx tsx notes/bot-ideen/tauschkosten.ts
import { KyberClient } from '../../src/app/aggregator.ts';
import { VeloraClient } from '../../src/app/velora.ts';

type Token = [address: string, decimals: number, usd: number];
const T: Record<string, Record<string, Token>> = {
  '8453': { WETH: ['0x4200000000000000000000000000000000000006', 18, 0], USDC: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 6, 1], cbBTC: ['0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 8, 0], AERO: ['0x940181a94A35A4569E4529A3CDfB74e38FD98631', 18, 0], VIRTUAL: ['0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', 18, 0] },
  '42161': { WETH: ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 18, 0], USDC: ['0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6, 1], ARB: ['0x912CE59144191C1204E64559FE8253a0e49E6548', 18, 0], WBTC: ['0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', 8, 0] },
  '56': { WBNB: ['0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 18, 0], USDT: ['0x55d398326f99059fF775485246999027B3197955', 18, 1], CAKE: ['0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', 18, 0] },
  '137': { WPOL: ['0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', 18, 0], USDC: ['0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 6, 1], WETH: ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', 18, 0] },
  '43114': { WAVAX: ['0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7', 18, 0], USDC: ['0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', 6, 1] },
};
/** Pairs with the fee of the pool the app would hold a position in (percent). */
const PAIRS: [string, string, string, number[]][] = [
  ['8453', 'USDC', 'WETH', [0.05, 0.3]],
  ['8453', 'USDC', 'cbBTC', [0.05]],
  ['8453', 'USDC', 'AERO', [0.05, 0.3]],
  ['8453', 'USDC', 'VIRTUAL', [0.3, 1]],
  ['42161', 'USDC', 'WETH', [0.05, 0.3]],
  ['42161', 'USDC', 'ARB', [0.05, 0.3]],
  ['42161', 'USDC', 'WBTC', [0.05]],
  ['56', 'USDT', 'WBNB', [0.01, 0.05]],
  ['56', 'USDT', 'CAKE', [0.25]],
  ['137', 'USDC', 'WPOL', [0.05]],
  ['137', 'USDC', 'WETH', [0.05]],
  ['43114', 'USDC', 'WAVAX', [0.05]],
];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const requester = async (request: { method: string; url: string; body?: string; headers?: Record<string, string> }) => {
  for (let i = 0; ; i++) {
    const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(12_000) });
    const body = await response.text();
    if (response.status !== 429 || i > 2) return { status: response.status, body };
    await wait(2500);
  }
};
const clients = [new KyberClient(requester as never), new VeloraClient(requester as never)];
const best = async (chainId: string, a: Token, b: Token, amount: bigint) => {
  const offers = await Promise.all(clients.map((client) => client.route(chainId, a[0], b[0], amount, { in: a[1], out: b[1] }).catch(() => undefined)));
  return offers.reduce((most, offer) => (offer && offer.amountOut > most ? offer.amountOut : most), 0n);
};
const rows = await Promise.all(
  [...new Set(PAIRS.map((pair) => pair[0]))].map(async (chain, lane) => {
    await wait(lane * 300);
    const out: string[] = [];
    for (const [chainId, quote, coin, fees] of PAIRS.filter((pair) => pair[0] === chain)) {
      const [a, b] = [T[chainId]![quote]!, T[chainId]![coin]!];
      const costs: number[] = [];
      for (const usd of [250, 1500, 7500]) {
        const amount = BigInt(usd) * 10n ** BigInt(a[1]);
        const there = await best(chainId, a, b, amount);
        const back = there > 0n ? await best(chainId, b, a, there) : 0n;
        costs.push(back > 0n ? (1 - Number(back) / Number(amount)) / 2 : NaN);
        await wait(250);
      }
      out.push(`${chainId.padEnd(6)} ${`${coin}/${quote}`.padEnd(13)} ${costs.map((cost) => `${(cost * 100).toFixed(3)} %`.padStart(9)).join(' ')}   Annahme ${fees.map((fee) => `${(fee + 0.02).toFixed(2)} %`).join(' / ')}`);
    }
    return out;
  }),
);
console.log(`Chain  Paar             250 $    1500 $    7500 $   (Kosten eines Tauschs)\n${rows.flat().join('\n')}`);

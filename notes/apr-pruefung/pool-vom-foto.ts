// The pool of the user's photo with the app's own code, live: Meteora's SQQQ pairs, found on the chain, what they hold
// now against DefiLlama's TVL, and their price against Jupiter's. Reads only.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/pool-vom-foto.ts [symbol]
import { SolanaPositions } from '../../src/app/solana-positions.ts';
import { SolanaTokens } from '../../src/app/solana-wallet.ts';
import { SOLANA_RPCS, SolanaRpc } from '../../src/solana/rpc.ts';

const symbol = process.argv[2] ?? 'SQQQ';
const requester = async (r: { method: string; url: string }) => {
  const response = await fetch(r.url, { method: r.method });
  return { status: response.status, body: await response.text() };
};
const post = async (url: string, body: string) => {
  const response = await fetch(url, { method: 'POST', body, headers: { 'content-type': 'application/json' } });
  return { status: response.status, body: await response.text() };
};
const kept = new Map<string, string>();
const positions = new SolanaPositions({
  storage: { get: (key) => kept.get(key), set: (key, value) => void kept.set(key, value), remove: (key) => void kept.delete(key) },
  requester: requester as never,
  log: () => undefined,
  changed: () => undefined,
  rpc: new SolanaRpc(post as never, SOLANA_RPCS.slice(0, 1)),
  tokens: new SolanaTokens(requester as never),
});
type Llama = { project: string; symbol: string; poolMeta: string; tvlUsd: number; apyBase: number; underlyingTokens: string[] };
const all = ((await (await fetch('https://yields.llama.fi/pools')).json()) as { data: Llama[] }).data;
for (const pool of all.filter((entry) => entry.project === 'meteora-dlmm' && entry.symbol.toUpperCase().includes(symbol)).slice(0, 5)) {
  const [, fee, step] = /([\d.]+)%.*binStep (\d+)/.exec(pool.poolMeta)!;
  const [a, b] = pool.underlyingTokens as [string, string];
  const head = `${pool.symbol} ${pool.poolMeta}: DefiLlama ${Math.round(pool.tvlUsd)} $, ${Math.round(pool.apyBase)} %`;
  try {
    const offers = await positions.poolsForPair(a, b, 'meteora', { feeRate: Math.round(Number(fee) * 10_000), binStep: Number(step), tvlUsd: pool.tvlUsd });
    const gap = offers[0] ? await positions.marketGap('meteora', offers[0].address) : undefined;
    console.log(head, '→', offers.map((offer) => `${offer.address.slice(0, 6)}… ${offer.tvlUsd.toFixed(0)} $${offer.wanted ? ' (gemeint)' : ''}`).join(', '), '· Preis neben dem Markt', gap === undefined ? '?' : `${(gap * 100).toFixed(2)} %`);
  } catch (error) {
    console.log(head, '→', (error as Error).message);
  }
}

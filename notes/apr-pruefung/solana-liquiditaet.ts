// How much the liquidity at the price of Orca's and Raydium's largest pools changes from moment to moment: read every
// two seconds for a minute, with the tick and the fee growth. L at one look against the mean the fees met.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/solana-liquiditaet.ts <buch.json> [seconds, 60]
import { readFileSync } from 'node:fs';
import { parseRaydiumPool } from '../../src/solana/raydium-clmm.ts';
import { parseOrcaPool } from '../../src/solana/whirlpool.ts';
import { post } from './app-liste.ts';

const { entries } = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { entries: any[] };
const PART = 5;
const seconds = Number(process.argv[3] ?? 60);
const pools = entries.filter((entry) => ['orca', 'raydium'].includes(entry.pool.solana) && (entry.pool.volumeUsd1d ?? 0) > 200_000).slice(0, 15);
const read = async () => {
  // the free node takes only a few accounts a call
  const parts = Array.from({ length: Math.ceil(pools.length / PART) }, (_, i) => pools.slice(i * PART, i * PART + PART).map((entry) => entry.address));
  const value = (
    await Promise.all(
      parts.map(async (part) => {
        const { body } = await post('https://solana-rpc.publicnode.com', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [part, { encoding: 'base64', commitment: 'processed' }] }), 15_000);
        const answer = JSON.parse(body);
        if (!answer.result) throw new Error(body.slice(0, 160));
        return answer.result.value as ({ data: [string, string] } | null)[];
      }),
    )
  ).flat();
  return value.map((account, i) => {
    if (!account) return undefined;
    const data = Buffer.from(account.data[0], 'base64');
    const state = (pools[i].pool.solana === 'orca' ? parseOrcaPool(pools[i].address, data) : parseRaydiumPool('raydium', pools[i].address, data)) as any;
    return { liquidity: Number(state.liquidity), tick: state.tick ?? state.tickCurrent ?? state.tickCurrentIndex, sqrt: Number(state.sqrtPriceX64 ?? state.sqrtPrice) };
  });
};
const rows: Awaited<ReturnType<typeof read>>[] = [];
const end = Date.now() + seconds * 1_000;
while (Date.now() < end) {
  const at = Date.now();
  await read().then((row) => rows.push(row), (error: Error) => console.log(error.message.slice(0, 80)));
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, 2_000 - (Date.now() - at))));
}
const q = (values: number[], share: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * share)]!;
pools.forEach((entry, i) => {
  const own = rows.map((row) => row[i]).filter((row) => row !== undefined);
  if (!own.length) return;
  const L = own.map((row) => row!.liquidity);
  const mean = L.reduce((a, b) => a + b, 0) / L.length;
  // weighted by the way of the price
  let way = 0;
  let weighed = 0;
  for (let k = 1; k < own.length; k++) {
    const step = Math.abs(own[k]!.sqrt - own[k - 1]!.sqrt);
    way += step;
    weighed += step * ((L[k]! + L[k - 1]!) / 2);
  }
  console.log(`${entry.pool.solana.padEnd(8)}${entry.pool.pair.padEnd(14)} ${(entry.depth?.fee ?? entry.pool.fee ?? 0) / 10_000} %  ${own.length} Blicke; L/Mitte: ${(q(L, 0) / mean).toFixed(2)} / ${(q(L, 0.1) / mean).toFixed(2)} / ${(q(L, 0.5) / mean).toFixed(2)} / ${(q(L, 0.9) / mean).toFixed(2)} / ${(q(L, 1) / mean).toFixed(2)}; auf dem Weg des Preises ${way ? (weighed / way / mean).toFixed(2) : '–'}; damals gemerkt ${(Number(entry.book?.liquidity ?? entry.depth?.liquidity) / mean).toFixed(2)}; Ticks ${q(own.map((row) => row!.tick), 0)} … ${q(own.map((row) => row!.tick), 1)}`);
});
process.exit(0);

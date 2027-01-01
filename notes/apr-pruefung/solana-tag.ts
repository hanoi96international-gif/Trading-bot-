// What Orca's and Raydium's pools really paid over about the last day, although Solana's nodes keep no old states: a
// position remembers the pool's fee growth at its last touch. A position with wide ticks that was touched a day ago is
// a reading of the pool's books of then. Found through the tick arrays away from the price: only liquidity moves touch
// them, no swaps.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/apr-pruefung/solana-tag.ts <buch.json> [pools, 8] [orca|raydium] [address]
import { readFileSync } from 'node:fs';
import { SOLANA_RPCS, SolanaRpc } from '../../src/solana/rpc.ts';
import { clmmProgram, parseClmmPool, parseClmmPosition, ticksPerArray } from '../../src/solana/clmm-programs.ts';
import { orcaTickArrayAddress, orcaTickGrowth } from '../../src/solana/whirlpool.ts';
import { raydiumTickArrayAddress, raydiumTickGrowth } from '../../src/solana/raydium-clmm.ts';
import { post } from './app-liste.ts';

const [file, many = '8', only, address] = process.argv.slice(2);
const { entries } = JSON.parse(readFileSync(file!, 'utf8')) as { entries: any[] };
const HOUR = 3_600;
const U128 = 1n << 128n;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let turn: Promise<unknown> = Promise.resolve();
const slowly = (url: string, body: string, timeoutMs?: number) => {
  const answer = turn.then(async () => {
    for (let round = 0; ; round++) {
      const got = await post(url, body, timeoutMs);
      if ((got.status !== 429 && !/Rate limit/.test(got.body.slice(0, 200))) || round >= 5) return got;
      await pause(1_500 * (round + 1));
    }
  });
  turn = answer.catch(() => undefined).then(() => pause(60));
  return answer;
};
const rpc = new SolanaRpc(slowly as never, SOLANA_RPCS.slice(0, 1));
const signatures = async (address: string, limit: number) => {
  const { body } = await slowly(SOLANA_RPCS[0]!, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [address, { limit }] }), 15_000);
  return ((JSON.parse(body).result ?? []) as { signature: string; blockTime: number; err: unknown }[]).filter((entry) => !entry.err);
};

const seen = new Set<string>();
const pools = entries.filter((entry) => ['orca', 'raydium'].includes(entry.pool.solana) && (!only || entry.pool.solana === only) && (!address || entry.address === address) && (entry.pool.volumeUsd1d ?? 0) > 15_000 && entry.gauge.feesUsdYear > 1_000 && !seen.has(entry.address) && seen.add(entry.address));
for (const entry of pools.slice(0, Number(many))) {
  const orca = entry.pool.solana === 'orca';
  const dex = orca ? 'orca' : 'raydium';
  const name = `${entry.pool.solana.padEnd(8)}${entry.pool.pair.padEnd(13)}`;
  try {
    const parse = (data: Uint8Array) => parseClmmPool(dex, entry.address, data);
    const first = parse((await rpc.accounts([entry.address]))[0]!.data);
    const span = first.tickSpacing * ticksPerArray(dex);
    const startOf = (tick: number) => Math.floor(tick / span) * span;
    const arrayOf = (start: number) => (orca ? orcaTickArrayAddress(entry.address, start) : raydiumTickArrayAddress('raydium', entry.address, start));
    // away from the price: 8 to 60 per cent, and the two ends of all prices
    const edge = 443_636;
    const starts = [...new Set([800, 1_500, 2_200, 3_000, 4_500].flatMap((far) => [first.tickCurrent - far, first.tickCurrent + far]).concat(-edge, edge).map(startOf))].filter((start) => Math.abs(first.tickCurrent - start - span / 2) > span / 2 + 400);
    const now = Date.now() / 1000;
    const touched = (await Promise.all(starts.map((start) => signatures(arrayOf(start), 300)))).flat().filter((each, i, all) => now - each.blockTime > 6 * HOUR && now - each.blockTime < 72 * HOUR && all.findIndex((x) => x.signature === each.signature) === i);
    touched.sort((a, b) => Math.abs(now - a.blockTime - 24 * HOUR) - Math.abs(now - b.blockTime - 24 * HOUR));
    let found: { hours: number; perDay: number; range: string } | undefined;
    const results: (typeof found)[] = [];
    for (const each of touched.slice(0, 45)) {
      const accounts = (await rpc.transactionAccounts(each.signature)) ?? [];
      const raw = await rpc.accounts(accounts.slice(0, 40));
      for (const [i, account] of raw.entries()) {
        if (account?.owner !== clmmProgram(dex)) continue;
        let position;
        try {
          position = parseClmmPosition(dex, accounts[i]!, account.data);
        } catch {
          continue;
        }
        if (position.pool !== entry.address || Math.min(first.tickCurrent - position.tickLower, position.tickUpper - first.tickCurrent) < 450) continue;
        const last = (await signatures(accounts[i]!, 5))[0];
        if (!last || now - last.blockTime < 6 * HOUR || now - last.blockTime > 80 * HOUR) continue;
        const [state, lowerRaw, upperRaw] = await rpc.accounts([entry.address, arrayOf(startOf(position.tickLower)), arrayOf(startOf(position.tickUpper))]);
        const pool = parse(state!.data);
        const grown = orca ? orcaTickGrowth : raydiumTickGrowth;
        const [lower, upper] = [grown(lowerRaw!.data, position.tickLower, pool.tickSpacing), grown(upperRaw!.data, position.tickUpper, pool.tickSpacing)];
        if (!lower || !upper) continue;
        const since = (global: bigint, below: bigint, above: bigint, then: bigint) => Number(BigInt.asUintN(128, global - below - above - then + 3n * U128)) / 2 ** 64;
        const [a, b] = [since(pool.feeGrowthGlobalA, lower.feeOutsideA, upper.feeOutsideA, position.feeCheckpointA), since(pool.feeGrowthGlobalB, lower.feeOutsideB, upper.feeOutsideB, position.feeCheckpointB)];
        const price = 1.0001 ** pool.tickCurrent * 10 ** (entry.depth.decimals0 - entry.depth.decimals1);
        const usd1 = entry.depth.usd1 ?? entry.depth.usd0 / price;
        const usd0 = entry.depth.usd0 ?? usd1 * price;
        const hours = (Date.now() / 1000 - last.blockTime) / HOUR;
        results.push({ hours, perDay: ((((a * usd0) / 10 ** entry.depth.decimals0 + (b * usd1) / 10 ** entry.depth.decimals1) * Number(pool.liquidity)) / hours) * 24, range: `${position.tickLower}…${position.tickUpper}` });
      }
      if (results.length >= 3 || Date.now() / 1000 - now > 50) break;
    }
    const card = entry.gauge.feesUsdYear / 365;
    const gecko = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${entry.address}`).then((r) => r.json() as any).catch(() => undefined);
    console.log(`${name} Karte ${card.toFixed(1)} $/Tag (DEX selbst ${entry.depth.live?.feesUsd1d?.toFixed(1)}); Umsatz DexScreener ${Math.round(entry.days?.h24 ?? 0)}, GeckoTerminal ${Math.round(gecko?.data?.attributes?.volume_usd?.h24 ?? 0)}, Quelle ${Math.round(entry.pool.volumeUsd1d ?? 0)}`);
    for (const each of results) console.log(`      Buch über ${each!.hours.toFixed(1)} h: ${each!.perDay.toFixed(1)} $/Tag → Karte/Buch ${(card / each!.perDay).toFixed(2)} (${each!.range})`);
    if (!results.length) console.log(`      keine passende Position (${touched.length} Änderungen in der Zeit)`);
  } catch (error) {
    console.log(`${name} ${(error as Error).message.slice(0, 120)}`);
  }
}
process.exit(0);

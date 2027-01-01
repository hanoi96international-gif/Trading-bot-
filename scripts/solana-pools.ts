// For scripts/rwa-katalog.mjs: the pools of the catalog's tokens on Solana the app can open a position in (Orca
// whirlpools, Raydium's concentrated pools, Meteora's DLMM pairs). DefiLlama, the pool finder's source there, lists
// pools from 10,000 $ on only, and a fund's pool is often smaller. DexScreener names the 30 largest pools of a token (on
// 1 January 2027 GLDx/XAUt0 on Raydium with 36,700 $ was not among them), the directory has the rest from the DEXes' own
// lists; the DEX, the tokens and the fee come from the pool's own account. In the app DexScreener brings the live numbers
// (src/app/catalog-pools.ts), and the fee read here makes the APR.
import { mintInfoOf } from '../src/app/solana-positions.ts';
import { decodeBase64 } from '../src/solana/base.ts';
import { METEORA_DLMM_PROGRAM, baseFeeRate, parseDlmmPair } from '../src/solana/meteora-dlmm.ts';
import { parseRaydiumFeeRate, parseRaydiumPool, raydiumDexOf } from '../src/solana/raydium-clmm.ts';
import { SolanaRpc } from '../src/solana/rpc.ts';
import type { SolanaClmmDex } from '../src/pools.ts';
import { WHIRLPOOL_PROGRAM, parseOrcaPool } from '../src/solana/whirlpool.ts';

export interface SolanaCatalogPool {
  address: string;
  dex: SolanaClmmDex;
  /** The whole fee of a swap in millionths (Meteora: the base fee). */
  fee: number;
  binStep?: number;
  /** Mints in the pool's order. */
  tokens: [string, string];
  /** What each token keeps of every transfer, in hundredths of a percent (only where one keeps something). */
  transferBps?: [number, number];
}

/** SOL, the dollars and bitcoin: what funds and stocks are traded against there. */
export const SOLANA_PARTNERS: readonly string[] = [
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',
  'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr',
  'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
  'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
];

const RPC = 'https://solana-rpc.publicnode.com';
const DEXES: Record<string, RegExp> = { raydium: /^CLMM$/, orca: /^wp$/i, meteora: /^DLMM/ };

type Json = { owner: string; data: [string, string] } | null;

/** All accounts of a program that are `bytes` long. Of the nodes without a key only the official one answers this. */
export async function programAccounts(program: string, bytes: number): Promise<{ address: string; data: Uint8Array }[]> {
  const post = async (url: string, body: string, timeoutMs: number) => {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(timeoutMs) });
    return { status: response.status, body: await response.text() };
  };
  const rpc = new SolanaRpc(post, ['https://api.mainnet-beta.solana.com']);
  for (let attempt = 1; ; attempt++) {
    try {
      return await rpc.programAccounts(program, bytes);
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 5_000 * attempt));
    }
  }
}

/** The accounts of these addresses, in their order; null for one that does not exist. */
export async function accounts(addresses: readonly string[]): Promise<Json[]> {
  const out: Json[] = new Array<Json>(addresses.length).fill(null);
  let next = 0;
  // publicnode refuses more keys in one call, and more than one such call in a request; six at a time it answers all
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < addresses.length) {
        const at = next;
        next += 5;
        // (it lets nobody ask fast: a refusal is waited out)
        for (let attempt = 1; ; attempt++) {
          const json = await fetch(RPC, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [addresses.slice(at, at + 5), { encoding: 'base64' }] }),
            signal: AbortSignal.timeout(20_000),
          })
            .then(async (response) => (await response.json()) as { result?: { value: Json[] }; error?: { message: string } })
            .catch((error: unknown) => ({ result: undefined, error: { message: String(error) } }));
          if (json.result) {
            json.result.value.forEach((account, index) => (out[at + index] = account));
            break;
          }
          if (attempt >= 6) throw new Error(`Solana: ${json.error?.message ?? 'keine Antwort'}`);
          await new Promise<void>((resolve) => setTimeout(resolve, 3_000 * attempt));
        }
      }
    }),
  );
  return out;
}

type Listed = { address: string; tokens: readonly [string, string]; tvlUsd: number };

/** Of the directory's pools on Solana those of `mints` against one of them or a partner, with enough in them. */
export const poolsOfMints = (listed: readonly Listed[], mints: ReadonlySet<string>, partners: ReadonlySet<string>, minUsd: number): string[] =>
  listed
    .filter(({ tokens, tvlUsd }) => tvlUsd >= minUsd && tokens.some((token) => mints.has(token)) && tokens.every((token) => mints.has(token) || partners.has(token)))
    .map(({ address }) => address);

/**
 * `mints`: the catalog's tokens; `partners`: the other tokens a pool may hold (no coins with a made-up price); `listed`:
 * the directory's pools on Solana.
 */
export async function solanaPools(
  mints: readonly string[],
  partners: ReadonlySet<string>,
  minUsd: number,
  cached: (name: string, url: string, pauseMs: number) => Promise<unknown>,
  listed: readonly Listed[] = [],
): Promise<SolanaCatalogPool[]> {
  type Pair = { dexId?: string; labels?: string[]; pairAddress?: string; baseToken?: { address?: string }; quoteToken?: { address?: string }; liquidity?: { usd?: number } };
  const found = new Set(poolsOfMints(listed, new Set(mints), partners, minUsd));
  for (const mint of [...new Set(mints)].sort()) {
    const pairs = await cached(`ds-pairs-solana-${mint}.json`, `https://api.dexscreener.com/token-pairs/v1/solana/${mint}`, 250);
    for (const pair of Array.isArray(pairs) ? (pairs as Pair[]) : []) {
      const label = DEXES[pair.dexId ?? ''];
      if (!label || !pair.pairAddress || !pair.labels?.some((name) => label.test(name))) continue;
      if (!((pair.liquidity?.usd ?? 0) >= minUsd)) continue;
      if (![pair.baseToken?.address, pair.quoteToken?.address].every((token) => token !== undefined && (token === mint || partners.has(token)))) continue;
      found.add(pair.pairAddress);
    }
  }
  const addresses = [...found].sort();
  const read = await accounts(addresses);
  const out: SolanaCatalogPool[] = [];
  const configs = new Map<string, string>();
  for (const [i, address] of addresses.entries()) {
    const account = read[i];
    if (!account) continue;
    const data = decodeBase64(account.data[0]);
    if (account.owner === METEORA_DLMM_PROGRAM) {
      const pair = parseDlmmPair(address, data);
      if (pair.status === 0) out.push({ address, dex: 'meteora', fee: Number(baseFeeRate(pair)) / 1000, binStep: pair.binStep, tokens: [pair.mintX, pair.mintY] });
    } else if (account.owner === WHIRLPOOL_PROGRAM) {
      const pool = parseOrcaPool(address, data);
      out.push({ address, dex: 'orca', fee: pool.feeRate!, tokens: [pool.mintA, pool.mintB] });
    } else {
      const dex = raydiumDexOf(account.owner);
      if (!dex) continue;
      const pool = parseRaydiumPool(dex, address, data);
      if (pool.feeRate === undefined) configs.set(address, pool.config);
      out.push({ address, dex, fee: pool.feeRate ?? 0, tokens: [pool.mintA, pool.mintB] });
    }
  }
  // Raydium keeps the fee in the pool's config
  const names = [...new Set(configs.values())];
  const fees = new Map((await accounts(names)).map((account, i) => [names[i]!, account ? parseRaydiumFeeRate(decodeBase64(account.data[0])) : 0]));
  for (const pool of out) if (configs.has(pool.address)) pool.fee = fees.get(configs.get(pool.address)!) ?? 0;
  // tokens that keep a part of every transfer (DiversiFi's baskets: 0.5 %): the app says so, and Meteora's pools of them
  // are left out (its deposits by bins do not know such a fee)
  const kept = [...new Set(out.flatMap((pool) => pool.tokens))];
  const taken = new Map(
    (await accounts(kept)).map((account, i) => {
      const info = account ? mintInfoOf({ ...account, data: decodeBase64(account.data[0]) } as never) : undefined;
      return [kept[i]!, info?.blocked ? Infinity : (info?.transferFee?.bps ?? 0)];
    }),
  );
  return out.flatMap((pool) => {
    const bps = pool.tokens.map((mint) => taken.get(mint) ?? 0) as [number, number];
    if (!(pool.fee > 0 && pool.fee <= 30_000) || bps.includes(Infinity)) return [];
    if (bps[0] + bps[1] === 0) return [pool];
    return pool.dex === 'meteora' ? [] : [{ ...pool, transferBps: bps }];
  });
}

// Raydium's list of CLMM pools of a token (api-v3.raydium.io): what the app offers for a new Solana position, with
// TVL and APR as Raydium computes them (fees of a day, a week or a month over the pool's TVL, plus farm rewards).
import { RAYDIUM_CLMM_PROGRAM } from '../solana/raydium-clmm.ts';
import { NATIVE_SOL, WSOL_MINT } from '../solana/programs.ts';
import type { Requester } from './relay.ts';

export const RAYDIUM_POOLS_API = 'https://api-v3.raydium.io';
const TIMEOUT_MS = 20_000;
/** Pools below this TVL are left out (a position would move the price and earn little). */
export const RAYDIUM_MIN_TVL_USD = 1_000;

export interface RaydiumPool {
  id: string;
  mint0: string;
  mint1: string;
  symbol0: string;
  symbol1: string;
  decimals0: number;
  decimals1: number;
  logo0?: string;
  logo1?: string;
  /** Fee of a swap (0.001 = 0.1 %). */
  feeRate: number;
  tickSpacing: number;
  tvlUsd: number;
  /** Price of token 0 in token 1. */
  price: number;
  /** APR in percent over a day, a week and a month (fees and rewards). */
  aprDay: number;
  aprWeek: number;
  aprMonth: number;
  /** Part of the day's APR paid as farm rewards. */
  rewardAprDay: number;
  volumeDayUsd: number;
  /** The fee changes with the market (the bot plans with the configured fee, so such pools are left out). */
  dynamicFee: boolean;
}

export class RaydiumPoolsError extends Error {}

export function raydiumPoolsUrl(mint: string): string {
  const query = new URLSearchParams({
    mint1: mint === NATIVE_SOL ? WSOL_MINT : mint,
    poolType: 'concentrated',
    poolSortField: 'liquidity',
    sortType: 'desc',
    pageSize: '20',
    page: '1',
  });
  return `${RAYDIUM_POOLS_API}/pools/info/mint?${query}`;
}

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

interface ApiMint {
  address?: unknown;
  symbol?: unknown;
  decimals?: unknown;
  logoURI?: unknown;
}

interface ApiPeriod {
  apr?: unknown;
  volume?: unknown;
  rewardApr?: unknown;
}

/** The CLMM pools of an answer of `/pools/info/mint`, the largest first; others (AMM, CPMM) are left out. */
export function parseRaydiumPools(json: unknown): RaydiumPool[] {
  const root = json as { success?: unknown; data?: { data?: unknown } };
  if (root?.success !== true || !Array.isArray(root.data?.data)) throw new RaydiumPoolsError('Unerwartete Antwort von Raydium.');
  const out: RaydiumPool[] = [];
  for (const entry of root.data.data as Record<string, unknown>[]) {
    if (!entry || entry.programId !== RAYDIUM_CLMM_PROGRAM || entry.type !== 'Concentrated') continue;
    const id = text(entry.id);
    const a = entry.mintA as ApiMint | undefined;
    const b = entry.mintB as ApiMint | undefined;
    const config = entry.config as { tickSpacing?: unknown } | undefined;
    const mint0 = text(a?.address);
    const mint1 = text(b?.address);
    const tickSpacing = num(config?.tickSpacing);
    if (!id || !mint0 || !mint1 || !(tickSpacing > 0)) continue;
    const day = (entry.day ?? {}) as ApiPeriod;
    const week = (entry.week ?? {}) as ApiPeriod;
    const month = (entry.month ?? {}) as ApiPeriod;
    const rewards = Array.isArray(day.rewardApr) ? (day.rewardApr as unknown[]).reduce<number>((sum, value) => sum + num(value), 0) : 0;
    out.push({
      id,
      mint0,
      mint1,
      symbol0: text(a?.symbol) ?? mint0.slice(0, 4),
      symbol1: text(b?.symbol) ?? mint1.slice(0, 4),
      decimals0: num(a?.decimals),
      decimals1: num(b?.decimals),
      logo0: text(a?.logoURI),
      logo1: text(b?.logoURI),
      feeRate: num(entry.feeRate),
      tickSpacing,
      tvlUsd: num(entry.tvl),
      price: num(entry.price),
      aprDay: num(day.apr),
      aprWeek: num(week.apr),
      aprMonth: num(month.apr),
      rewardAprDay: rewards,
      volumeDayUsd: num(day.volume),
      dynamicFee: entry.hasDynamicFee === true,
    });
  }
  return out.sort((x, y) => y.tvlUsd - x.tvlUsd);
}

/** Pools of a token the bot can manage (CLMM, fixed fee, some TVL). */
export async function raydiumPools(requester: Requester | undefined, mint: string): Promise<RaydiumPool[]> {
  if (!requester) throw new RaydiumPoolsError('Diese App-Version kann Raydium nicht fragen. Bitte die App aktualisieren.');
  const response = await requester({ method: 'GET', url: raydiumPoolsUrl(mint) }, TIMEOUT_MS);
  if (response.status !== 200) throw new RaydiumPoolsError(`Raydium antwortet nicht (HTTP ${response.status}).`);
  let json: unknown;
  try {
    json = JSON.parse(response.body);
  } catch {
    throw new RaydiumPoolsError('Unlesbare Antwort von Raydium.');
  }
  return parseRaydiumPools(json).filter((pool) => !pool.dynamicFee && pool.tvlUsd >= RAYDIUM_MIN_TVL_USD);
}

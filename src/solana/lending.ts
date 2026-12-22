// Interest on dollars on Solana: Jupiter Lend's "Earn" hands out a token for the deposit (jlUSDC …) whose worth in the
// deposited token grows with the interest. Jupiter swaps in and out of it at exactly that worth (no pool, no loss), so
// the app's swap is all it takes. Rates, sizes and what can be withdrawn now come from lite-api.jup.ag.

export interface SolLend {
  /** The token one gets (jlUSDC). */
  mint: string;
  symbol: string;
  /** The token one puts in. */
  asset: string;
  assetSymbol: string;
  /** Percent a year, with Jupiter's own top-up (`rewardApy` of it). */
  apy: number;
  rewardApy: number;
  /** Everything deposited, and what can be withdrawn at once (in the asset). */
  total: number;
  withdrawable: number;
  /** One share in the asset. */
  sharePrice: number;
}

/** More than lending dollars can yield: a mistake of the source. */
const MAX_APY = 40;

/** Jupiter's answer (rates in hundredths of a percent, amounts raw), only the deposits of `assets`, the best first. */
export function parseLend(json: unknown, assets: ReadonlySet<string>): SolLend[] {
  if (!Array.isArray(json)) return [];
  const out: SolLend[] = [];
  for (const entry of json as Record<string, unknown>[]) {
    const asset = entry?.asset as { address?: unknown; symbol?: unknown; decimals?: unknown } | undefined;
    const { address, symbol } = entry ?? {};
    if (typeof address !== 'string' || typeof symbol !== 'string' || typeof asset?.address !== 'string' || typeof asset.symbol !== 'string' || !assets.has(asset.address)) continue;
    const unit = 10 ** Number(asset.decimals);
    const apy = Number(entry.totalRate) / 100;
    const rewardApy = Number(entry.rewardsRate) / 100;
    const total = Number(entry.totalAssets) / unit;
    const withdrawable = Number((entry.liquiditySupplyData as { withdrawable?: unknown } | undefined)?.withdrawable) / unit;
    const sharePrice = Number(entry.convertToAssets) / unit;
    if (![apy, total, withdrawable, sharePrice].every((value) => Number.isFinite(value) && value > 0) || apy > MAX_APY) continue;
    out.push({ mint: address, symbol, asset: asset.address, assetSymbol: asset.symbol, apy, rewardApy: Number.isFinite(rewardApy) ? rewardApy : 0, total, withdrawable, sharePrice });
  }
  return out.sort((a, b) => b.apy - a.apy);
}

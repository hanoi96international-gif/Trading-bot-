// When fees and rewards should go back into a position ("Automatisch (nach Gas)"): each compound costs gas, waiting
// costs the interest on the interest. With a value P earning at a rate r and G dollars of gas per compound, the year's
// loss is G/T + P·r²·T/2 for compounds every T; it is least when the earnings reach sqrt(2·G·P), whatever the APR.
// Simulated over a year (21.12.2026, a swap of half the earnings at 0,05 % on top): on Ethereum (10.000 $, 50 % APR,
// 7 $ gas) a daily compound left +32 %, none +50 %, this rule +62 %; on Base (300 $, 100 %, 0,07 $) daily +157 %, this
// rule +167 %; on Base (50.000 $, 300 %) every 5 hours +1.902 % instead of daily +1.882 %.

/** At most this often (staking again starts an Aero gauge's minimum stake time anew, in which a rebalance waits). */
export const COMPOUND_AUTO_MIN_HOURS = 4;

/** Earnings in dollars at which a compound pays best: sqrt(2 × gas × value of the position). */
export function compoundTarget(valueUsd: number, gasUsd: number): number {
  if (!(valueUsd > 0) || !(gasUsd > 0)) return 0;
  return Math.sqrt(2 * gasUsd * valueUsd);
}

/** About how many hours earnings at `aprPercent` take to reach the target from `earnedUsd` (undefined without an APR). */
export function hoursToTarget(valueUsd: number, earnedUsd: number, targetUsd: number, aprPercent: number | undefined): number | undefined {
  if (aprPercent === undefined || !(aprPercent > 0) || !(valueUsd > 0)) return undefined;
  const perHour = (valueUsd * aprPercent) / 100 / 8760;
  return Math.max(0, targetUsd - earnedUsd) / perHour;
}

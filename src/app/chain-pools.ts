// The pools with a gauge of Aero (on all of its chains) and of up. (Robinhood Chain), read through the app's RPCs for
// the pool finder (src/gauge-pools.ts). Base goes first: AERO's dollar price there is the price of the reward tokens on
// Aero's other chains (they are redeemed for AERO), which have no pools of their own.
import type { Provider } from 'ethers';
import { REWARD_TOKENS } from '../apr.ts';
import { chainInfo } from '../chains.ts';
import { dexContracts } from '../dexes.ts';
import { type GaugeDexTarget, type GaugeScan, gaugeFinderPools, newScanMemory, scanGaugePools } from '../gauge-pools.ts';
import { MULTICALL3 } from '../multicall.ts';
import { dexPoolUrl, geckoPoolUrl } from '../pool-sources.ts';
import { type FinderPool, MIN_TVL_USD } from '../pools.ts';
import { knownStables } from '../prices.ts';
import type { ChainPoolReader } from './pool-finder.ts';
import { type AppSettings, type ContractSettings, dexChainIds, knownChainIds } from './settings.ts';

/**
 * Where the finder looks: Aero on every chain of the app with Aero, up. on Robinhood Chain. A test setup (its own
 * contracts with a reward token) has only its local chains (those with an own RPC).
 */
export function gaugeTargets(settings: AppSettings, contracts: ContractSettings): GaugeDexTarget[] {
  const test = contracts.rewardToken !== undefined;
  const targets: GaugeDexTarget[] = [];
  for (const chainId of dexChainIds(settings, 'aero', contracts)) {
    if (test && !settings.chains[chainId]?.rpcUrl) continue;
    const rewardToken = contracts.rewardToken ?? REWARD_TOKENS[chainId];
    if (!rewardToken || !contracts.positionManager) continue;
    targets.push({
      chainId,
      dex: 'aero',
      positionManager: contracts.positionManager,
      rewardToken,
      stables: knownStables(chainId),
      ...(test ? { stablesBySymbol: true } : {}),
    });
  }
  const up = dexContracts('up', '4663');
  if (!test && up?.rewardToken && knownChainIds(settings).includes('4663')) {
    targets.push({ chainId: '4663', dex: 'up', positionManager: up.positionManager, rewardToken: up.rewardToken, classic: true, stables: knownStables('4663') });
  }
  return targets;
}

export class ChainPools implements ChainPoolReader {
  /** Pools of each factory, tokens and tick spacing of each pool, symbols: they never change. */
  private readonly memory = newScanMemory();

  constructor(
    private readonly targets: () => GaugeDexTarget[],
    /** A provider of the chain for one reading (destroyed afterwards). */
    private readonly connect: (chainId: string) => Provider,
  ) {}

  async read(): Promise<{ pools: FinderPool[]; failed: string[] }> {
    const targets = this.targets();
    const pools: FinderPool[] = [];
    const failed: string[] = [];
    const providers = new Map<string, Provider>();
    const providerOf = (chainId: string) => {
      let provider = providers.get(chainId);
      if (!provider) {
        provider = this.connect(chainId);
        providers.set(chainId, provider);
      }
      return provider;
    };
    const run = async (target: GaugeDexTarget): Promise<GaugeScan | undefined> => {
      const name = chainInfo(target.chainId)?.name ?? `Chain ${target.chainId}`;
      try {
        const provider = providerOf(target.chainId);
        const scan = await scanGaugePools((data) => provider.call({ to: MULTICALL3, data }), target, this.memory);
        pools.push(
          ...gaugeFinderPools(
            scan,
            {
              chain: name,
              project: target.dex === 'up' ? 'up' : 'aero-slipstream',
              reward: target.dex === 'up' ? 'UP' : 'AERO',
              url: (address) =>
                dexPoolUrl({ bot: target.dex, chainId: target.chainId, address }) ??
                geckoPoolUrl(target.chainId, address) ??
                `${chainInfo(target.chainId)?.explorer ?? ''}/address/${address}`,
            },
            MIN_TVL_USD,
          ),
        );
        return scan;
      } catch (error) {
        failed.push(`${target.dex === 'up' ? 'up.' : 'Aero'} ${name}: ${short(error)}`);
        return undefined;
      }
    };
    try {
      const base = targets.find((target) => target.chainId === '8453' && target.dex === 'aero');
      const baseScan = base ? await run(base) : undefined;
      const aeroUsd = base && baseScan?.prices.get(base.rewardToken.toLowerCase());
      await Promise.all(
        targets.filter((target) => target !== base).map((target) => run(target.dex === 'aero' && aeroUsd ? { ...target, rewardUsd: aeroUsd } : target)),
      );
    } finally {
      for (const provider of providers.values()) provider.destroy();
    }
    return { pools, failed };
  }
}

function short(error: unknown): string {
  const text = error instanceof Error ? ((error as { shortMessage?: string }).shortMessage ?? error.message) : String(error);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

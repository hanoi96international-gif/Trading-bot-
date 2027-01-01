// The pools with a gauge of Aero (on all of its chains) and of up. (Robinhood Chain), PancakeSwap's CAKE farms (BNB
// Chain) and the farms of Supernova, Blackhole, Thena and KittenSwap, read through the app's RPCs for the pool finder (src/gauge-pools.ts). All
// at once; only for AERO's dollar price the others wait for Base: it is the price of the reward tokens on Aero's other chains
// (they are redeemed for AERO), which have no pools of their own.
import { type Provider, isAddress } from 'ethers';
import { REWARD_TOKENS } from '../apr.ts';
import { chainInfo } from '../chains.ts';
import { PANCAKE_MASTERCHEFS, dexContracts } from '../dexes.ts';
import { BLACKHOLE_DEPLOYERS, SUPERNOVA_DEPLOYERS } from '../dex-adapter.ts';
import { type AlgebraFarmList, type GaugeDexTarget, type GaugeScan, canScanFew, expectedGrowth, gaugeFinderPools, newScanMemory, scanGaugePools, tapeGrowth } from '../gauge-pools.ts';
import { MULTICALL3 } from '../multicall.ts';
import { PoolBooks, bookStyle } from '../pool-books.ts';
import { dexPoolUrl, geckoPoolUrl } from '../pool-sources.ts';
import { type FinderPool, HYBRA_REDEEM_SHARE, MIN_TVL_USD } from '../pools.ts';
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
  // PancakeSwap's farms pay CAKE on BNB Chain only (December 2026; the MasterChefs of the other chains have no
  // allocation points)
  const pancake = dexContracts('pancake-v3', '56');
  const chef = PANCAKE_MASTERCHEFS['56'];
  if (!test && pancake && chef && knownChainIds(settings).includes('56')) {
    targets.push({ chainId: '56', dex: 'pancake-v3', positionManager: pancake.positionManager, rewardToken: chef.cake, masterChef: chef.masterChef, stables: knownStables('56') });
  }
  // the eternal farms of Algebra Integral: their pools from the gauge manager or voter of the DEX
  for (const farm of ALGEBRA_FARMS) {
    const contracts = dexContracts(farm.dex, farm.chainId);
    if (test || !contracts?.rewardToken || !knownChainIds(settings).includes(farm.chainId)) continue;
    targets.push({
      chainId: farm.chainId,
      dex: farm.dex,
      positionManager: contracts.positionManager,
      rewardToken: contracts.rewardToken,
      algebraFarms: { ...farm.list, ...(contracts.bonusRewardToken ? { bonusToken: contracts.bonusRewardToken } : {}) },
      stables: knownStables(farm.chainId),
    });
  }
  // Hybra: the pools of its factory with a gauge, rate and period at the pool, rHYBR worth 80 % in HYBR
  const hybra = dexContracts('hybra', '999');
  if (!test && hybra?.rewardToken && knownChainIds(settings).includes('999')) {
    targets.push({ chainId: '999', dex: 'hybra', positionManager: hybra.positionManager, rewardToken: hybra.rewardToken, classic: true, rewardAtPool: true, rewardShare: HYBRA_REDEEM_SHARE, stables: knownStables('999') });
  }
  // Pharaoh and Ramses (Ramses V3): the pools of the voter, the gauge pays every position in range
  for (const { dex, chainId, voter } of RAMSES_VOTERS) {
    const contracts = dexContracts(dex, chainId);
    if (test || !contracts?.rewardToken || !knownChainIds(settings).includes(chainId)) continue;
    targets.push({ chainId, dex, positionManager: contracts.positionManager, rewardToken: contracts.rewardToken, voter, stables: knownStables(chainId) });
  }
  return targets;
}

/** The voters of the Ramses V3 DEXes with rewards (factory.voter(), checked on-chain 19.12.2026: 56 and 52 pools). */
const RAMSES_VOTERS: { dex: 'pharaoh-v3' | 'ramses-v3'; chainId: string; voter: string }[] = [
  { dex: 'pharaoh-v3', chainId: '43114', voter: '0x922b9Ca8e2207bfB850B6FF647c054d4b58a2Aa7' },
  { dex: 'ramses-v3', chainId: '999', voter: '0x9aab8C415aF5936b09C595B09B1ff15cbaDCD843' },
];

/**
 * Where the Algebra DEXes list the pools of their farms (checked on-chain 19.12.2026): Supernova's and Blackhole's
 * GaugeManager (pools(i), 66 and 148 pools with the classic pairs among them; the token's minter names Blackhole's),
 * Thena's voter (pools(i), poolsLength 198, from the community vault of a farm pool), KittenSwap's voter (from KITTEN's
 * minter; no getter by index, its function 0xd41dcbea gives all 65 pools of the farms).
 */
const ALGEBRA_FARMS: { dex: Extract<GaugeDexTarget['dex'], 'supernova-cl' | 'blackhole-clmm' | 'thena-integral' | 'kittenswap'>; chainId: string; list: AlgebraFarmList }[] = [
  { dex: 'supernova-cl', chainId: '1', list: { address: '0x19a410046Afc4203AEcE5fbFc7A6Ac1a4F517AE2', kind: 'indexed', deployers: SUPERNOVA_DEPLOYERS } },
  { dex: 'blackhole-clmm', chainId: '43114', list: { address: '0x59aa177312Ff6Bdf39C8Af6F46dAe217bf76CBf6', kind: 'indexed', deployers: BLACKHOLE_DEPLOYERS } },
  { dex: 'thena-integral', chainId: '56', list: { address: '0x8FBB1ECEbb9E9839bC0dE00b9c4C585CabDD0462', kind: 'indexed' } },
  { dex: 'kittenswap', chainId: '999', list: { address: '0xb7F7053F7e6c210e6777D5BA758E4b3ECa6C88A0', kind: 'array', selector: '0xd41dcbea' } },
];

/** The smallest farm of Supernova, Blackhole, Thena, KittenSwap, Hybra, Pharaoh and Ramses the finder lists. */
const FARM_MIN_TVL_USD = 100;

/** DefiLlama's slug (names and logos like its entries), the reward and the name in a failure note. */
const FINDER_NAMES: Record<GaugeDexTarget['dex'], { project: string; reward: string; label: string }> = {
  aero: { project: 'aero-slipstream', reward: 'AERO', label: 'Aero' },
  up: { project: 'up', reward: 'UP', label: 'up.' },
  'pancake-v3': { project: 'pancakeswap-amm-v3', reward: 'CAKE', label: 'PancakeSwap' },
  'supernova-cl': { project: 'supernova-cl', reward: 'NOVA', label: 'Supernova' },
  'blackhole-clmm': { project: 'blackhole-clmm', reward: 'BLACK', label: 'Blackhole' },
  'thena-integral': { project: 'thena-integral', reward: 'THE', label: 'Thena' },
  kittenswap: { project: 'kittenswap-algebra', reward: 'KITTEN', label: 'KittenSwap' },
  hybra: { project: 'hybra-v4', reward: 'HYBR', label: 'Hybra' },
  'pharaoh-v3': { project: 'pharaoh-v3', reward: 'PHAR', label: 'Pharaoh' },
  'ramses-v3': { project: 'ramses-cl-v2', reward: 'RAM', label: 'Ramses' },
};

export class ChainPools implements ChainPoolReader {
  /** Pools of each factory, tokens and tick spacing of each pool, symbols: they never change. */
  private readonly memory = newScanMemory();
  private readonly books: PoolBooks;
  /** What each DEX on a chain had the last time it answered. */
  private readonly last = new Map<string, { at: number; pools: FinderPool[] }>();

  constructor(
    private readonly targets: () => GaugeDexTarget[],
    /** A provider of the chain for one reading (destroyed afterwards). */
    private readonly connect: (chainId: string) => Provider,
    /**
     * Dollar price of a token from the wallet's price oracle: for a farm's reward that no pool of the scan prices
     * (NOVA, BLACK: their pools with enough money are not farmed).
     */
    private readonly priceOf?: (chainId: string, token: string) => Promise<number | undefined>,
    /** The node of a chain for states of yesterday, if not the usual one (src/pool-books.ts). */
    pastNode?: (chainId: string) => Provider | undefined,
  ) {
    this.books = new PoolBooks({ node: pastNode });
  }

  /**
   * Prices the pools of the scan do not give: the reward token, and at the farms of the smaller DEXes the tokens of
   * farms that pay (most of their pools are too thin to price a token from; the wallet's oracle reads the deeper pools
   * of Uniswap and the other DEXes of the chain). `all`: of a few pools, which hardly price each other, every token.
   */
  private async addPrices(target: GaugeDexTarget, scan: GaugeScan, all = false): Promise<void> {
    if (!this.priceOf) return;
    const wanted = new Set<string>([target.rewardToken]);
    if (all || target.algebraFarms || target.voter || target.rewardAtPool) {
      for (const read of scan.pools) {
        if (!all && !((read.emissionsPerSecond ?? 0) > 0)) continue;
        wanted.add(read.token0);
        wanted.add(read.token1);
      }
    }
    const missing = [...wanted].filter((token) => !scan.prices.has(token.toLowerCase()));
    for (let start = 0; start < missing.length; start += PRICE_PARALLEL) {
      await Promise.all(
        missing.slice(start, start + PRICE_PARALLEL).map(async (token) => {
          const usd = await this.priceOf!(target.chainId, token).catch(() => undefined);
          if (usd !== undefined && Number.isFinite(usd) && usd > 0) scan.prices.set(token.toLowerCase(), usd);
        }),
      );
    }
  }

  /**
   * One DEX on one chain: its pools for the finder (`only`: of these alone). `aeroUsd`: what AERO costs on Base, asked for
   * where the pools of the chain do not say it; `told`: the scan, before what takes longer.
   */
  private async poolsOf(target: GaugeDexTarget, provider: Provider, aeroUsd: () => Promise<number | undefined>, only?: readonly string[], told?: (scan: GaugeScan) => void): Promise<FinderPool[]> {
    const call = (data: string) => provider.call({ to: MULTICALL3, data });
    const scan = await scanGaugePools(call, target, this.memory, Date.now(), only);
    told?.(scan);
    const reward = target.rewardToken.toLowerCase();
    if (target.dex === 'aero' && !scan.prices.has(reward)) {
      const usd = await aeroUsd();
      if (usd) scan.prices.set(reward, usd);
    }
    // what the pools' own books say of the last day (nodes without old states: the finder reckons it)
    const [growth] = await Promise.all([
      this.books.growth(target.chainId, provider, scan.pools.map((pool) => ({ address: pool.address, style: bookStyle(target.dex), tickSpacing: pool.tickSpacing, expected: expectedGrowth(pool) }))),
      this.addPrices(target, scan, only !== undefined),
    ]);
    const booked = growth.some(Boolean) ? growth : await tapeGrowth(call, scan).catch(() => growth);
    scan.pools.forEach((pool, index) => (pool.growth = booked[index]));
    return gaugeFinderPools(
      scan,
      {
        chain: chainName(target),
        project: FINDER_NAMES[target.dex].project,
        reward: FINDER_NAMES[target.dex].reward,
        url: (address) =>
          dexPoolUrl({ bot: target.dex, chainId: target.chainId, address }) ??
          geckoPoolUrl(target.chainId, address) ??
          `${chainInfo(target.chainId)?.explorer ?? ''}/address/${address}`,
      },
      // the farms of the smaller DEXes are often small: every farm from 100 $ on (Supernova has 52, most below 1,000 $)
      target.algebraFarms || target.voter || target.rewardAtPool ? FARM_MIN_TVL_USD : MIN_TVL_USD,
    );
  }

  /** What AERO costs, from the wallet's oracle; the whole scan of Base, which says it as well, takes ten times as long. */
  private aeroPrice(base: GaugeDexTarget | undefined): Promise<number | undefined> {
    return base && this.priceOf ? this.priceOf(base.chainId, base.rewardToken).then((usd) => (usd !== undefined && Number.isFinite(usd) && usd > 0 ? usd : undefined), () => undefined) : Promise.resolve(undefined);
  }

  /** `came`: told the pools of each DEX on a chain as soon as it is read (some need ten times as long as others). */
  async read(came?: (pools: readonly FinderPool[]) => void): Promise<{ pools: FinderPool[]; failed: string[] }> {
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
    const base = targets.find(isBase);
    let tellAero: (usd: number | undefined) => void = () => undefined;
    const fromBase = new Promise<number | undefined>((resolve) => (tellAero = resolve));
    if (!base) tellAero(undefined);
    let aero: Promise<number | undefined> | undefined;
    const aeroUsd = () => (aero ??= Promise.race([fromBase, this.aeroPrice(base).then((usd) => usd ?? fromBase)]));
    const run = async (target: GaugeDexTarget): Promise<void> => {
      try {
        const found = await this.poolsOf(target, providerOf(target.chainId), target === base ? async () => undefined : aeroUsd, undefined, (scan) => target === base && tellAero(scan.prices.get(target.rewardToken.toLowerCase())));
        this.last.set(nameOf(target), { at: Date.now(), pools: found });
        pools.push(...found);
        came?.(found);
      } catch (error) {
        // (silent this time: its pools stay as they were, otherwise their cards lose what the gauges pay)
        const before = this.last.get(nameOf(target));
        if (before && Date.now() - before.at < SILENT_KEEPS_MS) pools.push(...before.pools);
        failed.push(`${FINDER_NAMES[target.dex].label} ${chainName(target)}: ${short(error)}`);
      } finally {
        // (Base did not answer: the others do without the price)
        if (target === base) tellAero(undefined);
      }
    };
    try {
      await Promise.all(targets.map(run));
    } finally {
      for (const provider of providers.values()) provider.destroy();
    }
    return { pools, failed };
  }

  /**
   * Some pools before all the others: those on the screen, while `read` is under way (it reads 1,500 of them, which takes a
   * phone 10 to 20 seconds). Nothing is said of a pool that cannot be read alone; `read` will have it.
   */
  async few(wanted: readonly Pick<FinderPool, 'bot' | 'chainId' | 'address'>[], came: (pools: readonly FinderPool[]) => void): Promise<void> {
    const targets = this.targets();
    let aero: Promise<number | undefined> | undefined;
    const aeroUsd = () => (aero ??= this.aeroPrice(targets.find(isBase)));
    await Promise.all(
      targets.filter(canScanFew).map(async (target) => {
        const only = wanted.flatMap(({ bot, chainId, address }) => (bot === target.dex && chainId === target.chainId && address && isAddress(address) ? [address] : []));
        if (!only.length) return;
        const provider = this.connect(target.chainId);
        try {
          const found = await this.poolsOf(target, provider, aeroUsd, only);
          if (found.length) came(found);
        } catch {
          // (said by `read`)
        } finally {
          provider.destroy();
        }
      }),
    );
  }
}

/** How long the pools of a chain that does not answer any more stay as they were last read. */
const SILENT_KEEPS_MS = 6 * 3_600_000;

const nameOf = (target: GaugeDexTarget): string => `${target.chainId}:${target.dex}`;
const isBase = (target: GaugeDexTarget): boolean => target.chainId === '8453' && target.dex === 'aero';
const chainName = (target: GaugeDexTarget): string => chainInfo(target.chainId)?.name ?? `Chain ${target.chainId}`;

/** Tokens priced from the wallet's oracle at a time. */
const PRICE_PARALLEL = 6;

function short(error: unknown): string {
  const text = error instanceof Error ? ((error as { shortMessage?: string }).shortMessage ?? error.message) : String(error);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

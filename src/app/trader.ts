// Trades from the wallet of the app: swapping one token for another, and opening a new position in a pool of the
// pool finder (swap to the ratio the range needs, mint, stake at Aero). Everything is worked out and shown first;
// nothing is signed before the user confirmed it (and, with the app lock, gave the fingerprint or PIN). Every swap
// and mint carries a minimum the chain enforces, approvals are for the amount needed only.
import { Contract, Interface, ZeroAddress, formatUnits, getAddress, parseUnits } from 'ethers';
import { COMMON_POOL_ABI, ERC20_ABI, GAUGE_ABI } from '../abis.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { dexAdapter } from '../dex-adapter.ts';
import { BOT_DEX_IDS, type DexId, dexInfo } from '../dexes.ts';
import {
  applySlippage,
  estimateSwap,
  rangeFromPercent,
  refineSwap,
  sqrtPriceAtTick,
  sqrtPriceX96ToNumber,
  toBigIntFloor,
  valueInToken1,
} from '../math.ts';
import { knownWeth } from '../prices.ts';
import { type AggregatorRoute, type KyberClient, sourceName } from './aggregator.ts';
import { mintedPositions } from './browser-wallet.ts';
import { dexContractsOn } from './settings.ts';
import { sendAndWait } from './tx.ts';
import { type WalletHome, formatAmount, shortError } from './wallet-home.ts';

export class TradeError extends Error {}

const WETH_ABI = ['function deposit() payable', 'function withdraw(uint256 amount)'];
const NPM_FACTORY_ABI = ['function factory() view returns (address)'];
const NFT_APPROVE_ABI = ['function approve(address to, uint256 tokenId)'];
const weth9 = new Interface(WETH_ABI);
const erc20 = new Interface(ERC20_ABI);
const nft = new Interface(NFT_APPROVE_ABI);
const gaugeIface = new Interface(GAUGE_ABI);
/** Below this share of the value a swap to the ratio is not worth its gas. */
const DUST_FRACTION = 0.001;
/** Rough gas of each step, only for the "at most" line and the balance check before anything is sent. */
const GAS = { wrap: 60_000n, approve: 70_000n, swap: 260_000n, unwrap: 60_000n, mint: 600_000n, stake: 450_000n };
/** Gas coin kept back when ETH is used for a trade: the following steps still need gas. */
const RESERVE_STEPS = 6n;
export const DEFAULT_SLIPPAGE = 0.5;

export interface TokenRef {
  address: string;
  symbol: string;
  decimals: number;
}

/** A step that is reported while a trade runs. */
export type Progress = (text: string) => void;

// ------------------------------------------------------------------ swap

export interface SwapRequest {
  chainId: string;
  /** Token contract, or undefined for the gas coin (ETH). */
  tokenIn?: string;
  tokenOut?: string;
  /** Amount in whole tokens, as typed ("0,5" or "0.5"). */
  amount: string;
  slippagePercent?: number;
}

export interface SwapPlan {
  chainId: string;
  /** Through the app's direct pool, or KyberSwap's route over all DEXes of the chain. */
  via: 'pool' | 'kyber';
  /** The direct pool (via 'pool'). */
  dex?: DexId;
  pool?: string;
  key?: number;
  /** KyberSwap's route (via 'kyber'). */
  route?: AggregatorRoute;
  /** Token contracts; for the gas coin its wrapped form (direct pool) or the gas coin's own description. */
  tokenIn: TokenRef;
  tokenOut: TokenRef;
  /** The gas coin is sold or bought. */
  nativeIn: boolean;
  nativeOut: boolean;
  /** ETH in: wrap it first; ETH out: unwrap what the swap brings (direct pool only). */
  wrapIn: boolean;
  unwrapOut: boolean;
  amountIn: bigint;
  quoteOut: bigint;
  minOut: bigint;
  slippagePercent: number;
  symbolIn: string;
  symbolOut: string;
  /** Short name of the way, for the history ("Aero CL100", "KyberSwap"). */
  wayLabel: string;
  lines: string[];
  warnings: string[];
}

// ------------------------------------------------------------------ new position

/** A pool of the pool finder the bot can manage. */
export interface PoolTarget {
  chainId: string;
  dex: DexId;
  tokens: readonly string[];
  /** Fee tier (Uniswap, PancakeSwap) or tick spacing (Aero), if the finder knows it. */
  fee?: number;
  tickSpacing?: number;
}

export interface PoolInfo {
  chainId: string;
  dex: DexId;
  pool: string;
  key: number;
  tickSpacing: number;
  /** Fee of the pool in millionths (Aero: the current dynamic fee). */
  fee: number;
  token0: TokenRef;
  token1: TokenRef;
  /** In the wallet; with ETH where one of the tokens is wrapped ETH (minus the gas reserve). */
  balance0: bigint;
  balance1: bigint;
  /** Wrapped ETH is token0 or token1 and the wallet holds ETH that can be wrapped. */
  ethFor?: 0 | 1;
  ethAvailable: bigint;
  /** Human price of token0 in token1. */
  price: number;
  tick: number;
  sqrtPriceX96: bigint;
  gauge?: string;
  /** Dollar prices, where known. */
  usd0?: number;
  usd1?: number;
}

export interface CreateRequest {
  info: PoolInfo;
  /** Amounts to use, in whole tokens as typed (empty: nothing of that token). */
  amount0: string;
  amount1: string;
  /** Range: ± this many percent around the price. */
  rangePercent: number;
  /** Stake in the gauge right after the mint (Aero, pools with a gauge). */
  stake: boolean;
  slippagePercent?: number;
}

export interface CreatePlan {
  info: PoolInfo;
  tickLower: number;
  tickUpper: number;
  priceLower: number;
  priceUpper: number;
  budget0: bigint;
  budget1: bigint;
  /** ETH to wrap before anything else. */
  wrap: bigint;
  swap?: { zeroForOne: boolean; amountIn: bigint; quoteOut: bigint; minOut: bigint };
  stake: boolean;
  slippagePercent: number;
  lines: string[];
  warnings: string[];
}

export interface CreateResult {
  tokenId: string;
  /** The mint. */
  hash: string;
  staked: boolean;
  /** Of the budget, left in the wallet (did not fit the ratio exactly). */
  rest0: bigint;
  rest1: bigint;
}

export class Trader {
  constructor(
    private readonly wallet: WalletHome,
    private readonly contracts: Parameters<typeof dexContractsOn>[2],
    /** KyberSwap: swaps over all DEXes of a chain where the direct pools give less. */
    private readonly aggregator?: KyberClient,
  ) {}

  // ---------------------------------------------------------------- swap

  /**
   * Finds the best way for a swap: the direct pool with the best quote among the app's DEXes of the chain, or
   * KyberSwap's route over all DEXes if it brings more. Works out the swap: nothing is sent.
   */
  async prepareSwap(request: SwapRequest): Promise<SwapPlan> {
    const engine = this.wallet.requireEngine();
    const { chainId } = request;
    const provider = this.wallet.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    const weth = await this.wrappedGas(chainId);
    const inRef = request.tokenIn ? await this.tokenRef(chainId, request.tokenIn) : undefined;
    const outRef = request.tokenOut ? await this.tokenRef(chainId, request.tokenOut) : undefined;
    const directIn = inRef ?? weth;
    const directOut = outRef ?? weth;
    if (!inRef && !outRef) throw new TradeError('Das ist zweimal derselbe Token.');
    if (inRef && outRef && inRef.address === outRef.address) throw new TradeError('Das ist zweimal derselbe Token.');
    if (directIn && directOut && directIn.address === directOut.address) {
      throw new TradeError(`${gasSymbol} und W${gasSymbol} sind gleich viel wert: dafür braucht es keinen Tausch.`);
    }
    const decimalsIn = inRef?.decimals ?? 18;
    const amountIn = parseAmount(request.amount, decimalsIn);
    const slippage = request.slippagePercent ?? DEFAULT_SLIPPAGE;
    const [native, balanceIn, { maxFee }] = await Promise.all([
      provider.getBalance(engine.address),
      inRef ? this.balanceOf(chainId, inRef.address, engine.address) : Promise.resolve(0n),
      this.wallet.fees(provider),
    ]);
    const gas = (inRef ? 0n : GAS.wrap) + GAS.approve + GAS.swap + (outRef ? 0n : GAS.unwrap);
    const gasCost = gas * maxFee;
    if (inRef) {
      if (amountIn > balanceIn) throw new TradeError(`So viel ${inRef.symbol} hat die Wallet nicht (${formatAmount(balanceIn, inRef.decimals)}).`);
      if (gasCost > native) throw new TradeError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
    } else if (amountIn + gasCost > native) {
      throw new TradeError(`So viel ${gasSymbol} hat die Wallet nicht, mit Gas (${formatAmount(native, 18)} ${gasSymbol}).`);
    }
    // both ways at once: the app's direct pools and KyberSwap
    let aggregatorError: string | undefined;
    const [direct, route] = await Promise.all([
      directIn && directOut ? this.bestQuote(chainId, directIn.address, directOut.address, amountIn) : Promise.resolve(undefined),
      this.aggregator?.supports(chainId)
        ? this.aggregator.route(chainId, inRef?.address, outRef?.address, amountIn).catch((error: unknown) => {
            aggregatorError = (error as Error).message;
            return undefined;
          })
        : Promise.resolve(undefined),
    ]);
    const useRoute = route !== undefined && (!direct || route.amountOut > direct.amountOut);
    if (!direct && !useRoute) {
      if (!weth && (!inRef || !outRef)) {
        throw new TradeError(`${gasSymbol} lässt sich auf ${chainLabel(chainId)} hier nicht tauschen. Nimm dafür W${gasSymbol}.`);
      }
      const symbols = `${inRef?.symbol ?? gasSymbol} → ${outRef?.symbol ?? gasSymbol}`;
      throw new TradeError(
        aggregatorError ?? `Kein Weg für ${symbols} auf ${chainLabel(chainId)} gefunden (weder ein direkter Pool noch über KyberSwap).`,
      );
    }
    const gasRef = (address: string | undefined): TokenRef => ({ address: address ?? ZeroAddress, symbol: gasSymbol, decimals: 18 });
    const tokenIn = useRoute ? (inRef ?? gasRef(weth?.address)) : directIn!;
    const tokenOut = useRoute ? (outRef ?? gasRef(weth?.address)) : directOut!;
    const quoteOut = useRoute ? route!.amountOut : direct!.amountOut;
    const minOut = applySlippage(quoteOut, slippage);
    const symbolIn = inRef ? inRef.symbol : gasSymbol;
    const symbolOut = outRef ? outRef.symbol : gasSymbol;
    const warnings: string[] = [];
    const [usdIn, usdOut] = await Promise.all([
      directIn ? this.usd(chainId, directIn.address) : Promise.resolve(undefined),
      directOut ? this.usd(chainId, directOut.address) : Promise.resolve(undefined),
    ]);
    if (usdIn !== undefined && usdOut !== undefined) {
      const valueIn = Number(formatUnits(amountIn, decimalsIn)) * usdIn;
      const valueOut = Number(formatUnits(quoteOut, tokenOut.decimals)) * usdOut;
      if (valueIn > 0 && valueOut < valueIn * 0.97) {
        warnings.push(`Du bekommst etwa ${Math.round((1 - valueOut / valueIn) * 100)} % weniger Wert, als du gibst (wenig Liquidität oder ein großer Betrag).`);
      }
    }
    let way: string;
    let wayLabel: string;
    if (useRoute) {
      const sources = route!.sources.map(sourceName);
      const better =
        direct && direct.amountOut > 0n
          ? ` (${((Number(route!.amountOut) / Number(direct.amountOut) - 1) * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} % mehr als der beste direkte Pool)`
          : '';
      way = `Weg: KyberSwap über ${sources.slice(0, 4).join(', ') || 'mehrere Pools'}${sources.length > 4 ? ' …' : ''}${better}`;
      wayLabel = 'KyberSwap';
    } else {
      way = `Pool: ${dexInfo(direct!.dex).name} ${keyLabel(direct!.dex, direct!.key)} auf ${chainLabel(chainId)}`;
      wayLabel = `${dexInfo(direct!.dex).name} ${keyLabel(direct!.dex, direct!.key)}`;
    }
    const gasShown = useRoute ? ((route!.gas > 0n ? route!.gas : GAS.swap) + GAS.approve) * maxFee : gasCost;
    return {
      chainId,
      via: useRoute ? 'kyber' : 'pool',
      dex: useRoute ? undefined : direct!.dex,
      pool: useRoute ? undefined : direct!.pool,
      key: useRoute ? undefined : direct!.key,
      route: useRoute ? route : undefined,
      tokenIn,
      tokenOut,
      nativeIn: !inRef,
      nativeOut: !outRef,
      wrapIn: !useRoute && !inRef,
      unwrapOut: !useRoute && !outRef,
      amountIn,
      quoteOut,
      minOut,
      slippagePercent: slippage,
      symbolIn,
      symbolOut,
      wayLabel,
      lines: [
        `${formatAmount(amountIn, decimalsIn)} ${symbolIn} tauschen`,
        `Du bekommst etwa ${formatAmount(quoteOut, tokenOut.decimals)} ${symbolOut}, mindestens ${formatAmount(minOut, tokenOut.decimals)} (Slippage ${slippage.toLocaleString('de-DE')} %)`,
        way,
        `Gas: höchstens etwa ${formatAmount(gasShown, 18)} ${gasSymbol}`,
      ],
      warnings,
    };
  }

  /** Sends the swap (after the user confirmed it): wrap, approve, swap, unwrap, one after the other. */
  async swap(plan: SwapPlan, progress: Progress): Promise<{ hashes: string[]; swapHash: string; received: bigint }> {
    if (plan.via === 'kyber') return this.swapViaAggregator(plan, progress);
    const engine = this.wallet.requireEngine();
    const { chainId } = plan;
    const dex = plan.dex!;
    const contracts = dexContractsOn(dex, chainId, this.contracts);
    const adapter = dexAdapter(dex);
    const hashes: string[] = [];
    return engine.sendLock(chainId).run(async () => {
      if (plan.wrapIn) {
        progress(`${plan.symbolIn} in ${plan.tokenIn.symbol} umwandeln …`);
        hashes.push(await this.send(chainId, plan.tokenIn.address, weth9.encodeFunctionData('deposit'), plan.amountIn));
      }
      const approve = await this.approve(chainId, plan.tokenIn, contracts.swapRouter, plan.amountIn, progress);
      if (approve) hashes.push(approve);
      const before = await this.balanceOf(chainId, plan.tokenOut.address, engine.address);
      progress(`Tausche ${formatAmount(plan.amountIn, plan.tokenIn.decimals)} ${plan.tokenIn.symbol} …`);
      const data = adapter.swapData({
        tokenIn: plan.tokenIn.address,
        tokenOut: plan.tokenOut.address,
        key: plan.key!,
        recipient: engine.address,
        deadline: await this.deadline(chainId),
        amountIn: plan.amountIn,
        amountOutMinimum: plan.minOut,
      });
      const swapHash = await this.send(chainId, contracts.swapRouter, data);
      hashes.push(swapHash);
      const received = (await this.balanceOf(chainId, plan.tokenOut.address, engine.address)) - before;
      if (plan.unwrapOut && received > 0n) {
        progress(`${plan.tokenOut.symbol} in ${plan.symbolOut} umwandeln …`);
        hashes.push(await this.send(chainId, plan.tokenOut.address, weth9.encodeFunctionData('withdraw', [received])));
      }
      return { hashes, swapHash, received };
    });
  }

  /** KyberSwap: the transaction is built now and checked (receiver, amount, minimum), then approve and swap. */
  private async swapViaAggregator(plan: SwapPlan, progress: Progress): Promise<{ hashes: string[]; swapHash: string; received: bigint }> {
    const engine = this.wallet.requireEngine();
    const { chainId } = plan;
    if (!this.aggregator || !plan.route) throw new TradeError('KyberSwap ist nicht verfügbar.');
    const aggregator = this.aggregator;
    const hashes: string[] = [];
    const provider = this.wallet.provider(chainId);
    return engine.sendLock(chainId).run(async () => {
      progress('Hole die Transaktion von KyberSwap …');
      let tx;
      try {
        tx = await aggregator.build(
          plan.route!,
          {
            tokenIn: plan.nativeIn ? undefined : plan.tokenIn.address,
            tokenOut: plan.nativeOut ? undefined : plan.tokenOut.address,
            amountIn: plan.amountIn,
            recipient: engine.address,
            minOut: plan.minOut,
          },
          plan.slippagePercent,
          await this.deadline(chainId),
        );
      } catch (error) {
        throw new TradeError((error as Error).message);
      }
      if (!plan.nativeIn) {
        const approve = await this.approve(chainId, plan.tokenIn, tx.to, plan.amountIn, progress);
        if (approve) hashes.push(approve);
      }
      const balance = () => (plan.nativeOut ? provider.getBalance(engine.address) : this.balanceOf(chainId, plan.tokenOut.address, engine.address));
      const before = await balance();
      progress(`Tausche ${formatAmount(plan.amountIn, plan.tokenIn.decimals)} ${plan.symbolIn} über KyberSwap …`);
      const receipt = await this.sendForReceipt(chainId, tx.to, tx.data, tx.value);
      hashes.push(receipt.hash);
      // the gas coin bought: the fee of the swap itself came out of the same balance
      const fee = plan.nativeOut ? receipt.gasUsed * receipt.gasPrice : 0n;
      const received = (await balance()) - before + fee;
      return { hashes, swapHash: receipt.hash, received };
    });
  }

  /** Most of the gas coin a swap can use: the balance minus the gas of wrap, approve and swap, with room. */
  async maxNative(chainId: string): Promise<bigint> {
    const engine = this.wallet.requireEngine();
    const provider = this.wallet.provider(chainId);
    const [native, { maxFee }] = await Promise.all([provider.getBalance(engine.address), this.wallet.fees(provider)]);
    const reserve = ((GAS.wrap + GAS.approve + GAS.swap) * maxFee * 3n) / 2n;
    return native > reserve ? native - reserve : 0n;
  }

  /** Best direct pool for a pair among the DEXes of the chain, by the quoted output. */
  private async bestQuote(
    chainId: string,
    tokenIn: string,
    tokenOut: string,
    amountIn: bigint,
  ): Promise<{ dex: DexId; pool: string; key: number; amountOut: bigint } | undefined> {
    const provider = this.wallet.provider(chainId);
    const from = this.wallet.requireEngine().address;
    let best: { dex: DexId; pool: string; key: number; amountOut: bigint } | undefined;
    for (const dex of BOT_DEX_IDS) {
      const contracts = dexContractsOn(dex, chainId, this.contracts);
      if (!contracts.positionManager || !contracts.quoter) continue;
      const adapter = dexAdapter(dex);
      let factory: Contract;
      let keys: number[];
      try {
        if ((await provider.getCode(contracts.positionManager)) === '0x') continue;
        const address = getAddress(await new Contract(contracts.positionManager, NPM_FACTORY_ABI, provider).factory());
        factory = new Contract(address, adapter.factoryAbi, provider);
        keys = await adapter.keys(factory);
      } catch {
        continue;
      }
      const quoter = new Contract(contracts.quoter, adapter.quoterAbi, provider);
      for (const key of keys) {
        try {
          const pool = getAddress(await factory.getPool(tokenIn, tokenOut, key));
          if (pool === ZeroAddress) continue;
          if ((await new Contract(pool, COMMON_POOL_ABI, provider).liquidity()) === 0n) continue;
          const { amountOut } = await adapter.quote(quoter, { pool, tokenIn, tokenOut, key, amountIn }, from);
          if (!best || amountOut > best.amountOut) best = { dex, pool, key, amountOut };
        } catch {
          // a pool without enough liquidity for the amount (the quote reverts) is skipped
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- new position

  /** Reads the pool of a finder entry and what the wallet holds of its tokens. */
  /** Address of the pool (with the most liquidity, if the key is not known); for the link to its page. */
  async poolAddress(target: PoolTarget): Promise<string> {
    return (await this.findPool(target)).pool;
  }

  private async findPool(target: PoolTarget): Promise<{ pool: string; key: number; liquidity: bigint }> {
    const { chainId, dex } = target;
    const contracts = dexContractsOn(dex, chainId, this.contracts);
    if (!contracts.positionManager) throw new TradeError(`${dexInfo(dex).name} gibt es für den Bot auf ${chainLabel(chainId)} nicht.`);
    if (target.tokens.length !== 2) throw new TradeError('Die Token-Adressen des Pools sind nicht bekannt.');
    const provider = this.wallet.provider(chainId);
    const adapter = dexAdapter(dex);
    const factory = new Contract(
      getAddress(await new Contract(contracts.positionManager, NPM_FACTORY_ABI, provider).factory()),
      adapter.factoryAbi,
      provider,
    );
    const wanted = dex === 'aero' ? target.tickSpacing : target.fee;
    const keys = wanted !== undefined ? [wanted] : await adapter.keys(factory);
    // without a known key: the pool of the pair with the most liquidity
    let found: { pool: string; key: number; liquidity: bigint } | undefined;
    for (const key of keys) {
      const pool = getAddress(await factory.getPool(target.tokens[0], target.tokens[1], key));
      if (pool === ZeroAddress) continue;
      const liquidity = (await new Contract(pool, COMMON_POOL_ABI, provider).liquidity()) as bigint;
      if (!found || liquidity > found.liquidity) found = { pool, key, liquidity };
    }
    if (!found) throw new TradeError('Den Pool gibt es auf der Chain nicht (mehr).');
    return found;
  }

  async poolInfo(target: PoolTarget): Promise<PoolInfo> {
    const engine = this.wallet.requireEngine();
    const { chainId, dex } = target;
    const provider = this.wallet.provider(chainId);
    const adapter = dexAdapter(dex);
    const found = await this.findPool(target);
    const poolContract = new Contract(found.pool, COMMON_POOL_ABI, provider);
    const [slot0, fee, spacing, address0, address1] = await Promise.all([
      poolContract.slot0(),
      poolContract.fee(),
      poolContract.tickSpacing(),
      poolContract.token0(),
      poolContract.token1(),
    ]);
    const [token0, token1] = await Promise.all([this.tokenRef(chainId, address0), this.tokenRef(chainId, address1)]);
    const [raw0, raw1, native, weth, { maxFee }] = await Promise.all([
      this.balanceOf(chainId, token0.address, engine.address),
      this.balanceOf(chainId, token1.address, engine.address),
      provider.getBalance(engine.address),
      this.wrappedGas(chainId),
      this.wallet.fees(provider),
    ]);
    const ethFor = weth?.address === token0.address ? 0 : weth?.address === token1.address ? 1 : undefined;
    const reserve = (GAS.mint + GAS.stake + GAS.swap + 3n * GAS.approve) * maxFee * 2n;
    const ethAvailable = ethFor !== undefined && native > reserve ? native - reserve : 0n;
    const gauge = adapter.gauges ? await adapter.gaugeOf(found.pool, provider).catch(() => ZeroAddress) : ZeroAddress;
    const sqrtPriceX96 = slot0.sqrtPriceX96 as bigint;
    const sqrtP = sqrtPriceX96ToNumber(sqrtPriceX96);
    const [usd0, usd1] = await Promise.all([this.usd(chainId, token0.address), this.usd(chainId, token1.address)]);
    return {
      chainId,
      dex,
      pool: found.pool,
      key: found.key,
      tickSpacing: Number(spacing),
      fee: Number(fee),
      token0,
      token1,
      balance0: raw0 + (ethFor === 0 ? ethAvailable : 0n),
      balance1: raw1 + (ethFor === 1 ? ethAvailable : 0n),
      ethFor,
      ethAvailable,
      price: sqrtP * sqrtP * 10 ** (token0.decimals - token1.decimals),
      tick: Number(slot0.tick),
      sqrtPriceX96,
      gauge: gauge === ZeroAddress ? undefined : gauge,
      usd0,
      usd1,
    };
  }

  /** Works out range, swap and mint for a new position: nothing is sent. */
  async planCreate(request: CreateRequest): Promise<CreatePlan> {
    const engine = this.wallet.requireEngine();
    const { info } = request;
    const chainId = info.chainId;
    const provider = this.wallet.provider(chainId);
    const gasSymbol = chainInfo(chainId)?.gasSymbol ?? 'ETH';
    if (!(request.rangePercent > 0 && request.rangePercent < 100)) throw new TradeError('Die Range muss zwischen 0 und 100 % liegen.');
    const budget0 = request.amount0.trim() ? parseAmount(request.amount0, info.token0.decimals) : 0n;
    const budget1 = request.amount1.trim() ? parseAmount(request.amount1, info.token1.decimals) : 0n;
    if (budget0 === 0n && budget1 === 0n) throw new TradeError('Gib einen Betrag für mindestens einen der beiden Token ein.');
    // fresh balances and price (the dialog may have been open a while)
    const fresh = await this.poolInfo({ chainId, dex: info.dex, tokens: [info.token0.address, info.token1.address], fee: info.key, tickSpacing: info.key });
    if (budget0 > fresh.balance0) throw new TradeError(`So viel ${info.token0.symbol} hat die Wallet nicht (${formatAmount(fresh.balance0, info.token0.decimals)}).`);
    if (budget1 > fresh.balance1) throw new TradeError(`So viel ${info.token1.symbol} hat die Wallet nicht (${formatAmount(fresh.balance1, info.token1.decimals)}).`);
    const raw = [
      await this.balanceOf(chainId, info.token0.address, engine.address),
      await this.balanceOf(chainId, info.token1.address, engine.address),
    ];
    const wrap = fresh.ethFor === undefined ? 0n : max0((fresh.ethFor === 0 ? budget0 : budget1) - raw[fresh.ethFor]!);

    const range = rangeFromPercent(fresh.tick, fresh.tickSpacing, request.rangePercent, request.rangePercent);
    const sqrtP = sqrtPriceX96ToNumber(fresh.sqrtPriceX96);
    const sqrtA = sqrtPriceAtTick(range.tickLower);
    const sqrtB = sqrtPriceAtTick(range.tickUpper);
    const slippage = request.slippagePercent ?? DEFAULT_SLIPPAGE;
    const ratio = await this.planRatio(fresh, budget0, budget1, sqrtP, sqrtA, sqrtB);
    // the swap runs in this pool: in a thin pool it moves the price, past the range the position would take only
    // one token and the other would stay in the wallet
    const impact = ratio ? Math.abs((ratio.sqrtPriceAfter / sqrtP) ** 2 - 1) * 100 : 0;
    const advice = 'Weniger einsetzen, eine breitere Range wählen, beide Token mitbringen oder einen größeren Pool nehmen.';
    if (ratio && !(ratio.sqrtPriceAfter > sqrtA && ratio.sqrtPriceAfter < sqrtB)) {
      throw new TradeError(`Der Pool hat zu wenig Liquidität für diesen Betrag: Der Tausch ins Verhältnis schöbe den Preis ${impactText(impact)} aus der Range. ${advice}`);
    }
    // what the position takes at the price after the swap (the rest stays in the wallet): where even a small swap
    // moves the price a lot, the swap that keeps the price in the range is too small to bring the ratio
    const share = ratio
      ? rangeShare(
          Number(ratio.zeroForOne ? budget0 - ratio.amountIn : budget0 + ratio.quoteOut),
          Number(ratio.zeroForOne ? budget1 + ratio.quoteOut : budget1 - ratio.amountIn),
          ratio.sqrtPriceAfter,
          sqrtA,
          sqrtB,
        )
      : rangeShare(Number(budget0), Number(budget1), sqrtP, sqrtA, sqrtB);
    if (share < 0.9) {
      throw new TradeError(
        `Der Pool hat zu wenig Liquidität für diesen Betrag: In die Position käme nur etwa ${formatPercent(share * 100)} davon${impact >= 1 ? ` (der Tausch ins Verhältnis bewegt den Preis ${impactText(impact)})` : ''}. ${advice}`,
      );
    }
    const swap = ratio
      ? { zeroForOne: ratio.zeroForOne, amountIn: ratio.amountIn, quoteOut: ratio.quoteOut, minOut: applySlippage(ratio.quoteOut, slippage) }
      : undefined;
    const stake = request.stake && fresh.gauge !== undefined;
    const { maxFee } = await this.wallet.fees(provider);
    const gas =
      (wrap > 0n ? GAS.wrap : 0n) + (swap ? GAS.approve + GAS.swap : 0n) + 2n * GAS.approve + GAS.mint + (stake ? GAS.stake : 0n);
    const native = await provider.getBalance(engine.address);
    if (wrap + gas * maxFee > native) throw new TradeError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(chainId)}.`);
    const decimalsShift = 10 ** (fresh.token0.decimals - fresh.token1.decimals);
    const priceLower = Math.pow(1.0001, range.tickLower) * decimalsShift;
    const priceUpper = Math.pow(1.0001, range.tickUpper) * decimalsShift;
    const t0 = fresh.token0;
    const t1 = fresh.token1;
    const valueUsd =
      fresh.usd0 !== undefined && fresh.usd1 !== undefined
        ? Number(formatUnits(budget0, t0.decimals)) * fresh.usd0 + Number(formatUnits(budget1, t1.decimals)) * fresh.usd1
        : undefined;
    const lines = [
      `${dexInfo(fresh.dex).name} ${t0.symbol}/${t1.symbol} ${keyLabel(fresh.dex, fresh.key)} auf ${chainLabel(chainId)}`,
      `Einsatz: ${formatAmount(budget0, t0.decimals)} ${t0.symbol} + ${formatAmount(budget1, t1.decimals)} ${t1.symbol}${valueUsd !== undefined ? ` (≈ ${valueUsd.toLocaleString('de-DE', { style: 'currency', currency: 'USD' })})` : ''}`,
      `Range ±${request.rangePercent.toLocaleString('de-DE')} %: ${formatPrice(priceLower)} – ${formatPrice(priceUpper)} ${t1.symbol} je ${t0.symbol} (jetzt ${formatPrice(fresh.price)})`,
    ];
    if (wrap > 0n) lines.push(`Erst ${formatAmount(wrap, 18)} ${gasSymbol} in W${gasSymbol} umwandeln`);
    if (swap) {
      const [tin, tout] = swap.zeroForOne ? [t0, t1] : [t1, t0];
      lines.push(
        `Ins Verhältnis tauschen: ${formatAmount(swap.amountIn, tin.decimals)} ${tin.symbol} gegen mindestens ${formatAmount(swap.minOut, tout.decimals)} ${tout.symbol}`,
      );
    }
    lines.push(stake ? 'Danach im Gauge staken: verdient Rewards statt Gebühren' : fresh.gauge ? 'Nicht staken: verdient Handelsgebühren' : 'Verdient Handelsgebühren (kein Gauge)');
    lines.push(`Gas: höchstens etwa ${formatAmount(gas * maxFee, 18)} ${gasSymbol}`);
    const warnings: string[] = [];
    if (request.rangePercent < 1) warnings.push('Sehr enge Range: der Preis verlässt sie oft, jeder Rebalance kostet Gas und Tauschgebühren.');
    if (impact >= 1) {
      warnings.push(`Wenig Liquidität: Der Tausch ins Verhältnis bewegt den Preis im Pool ${impactText(impact)}; das kostet entsprechend.`);
    }
    return {
      info: fresh,
      tickLower: range.tickLower,
      tickUpper: range.tickUpper,
      priceLower,
      priceUpper,
      budget0,
      budget1,
      wrap,
      swap,
      stake,
      slippagePercent: slippage,
      lines,
      warnings,
    };
  }

  /** The swap that brings the budget to the ratio of the range (as the bot plans it at a rebalance). */
  private async planRatio(
    info: PoolInfo,
    budget0: bigint,
    budget1: bigint,
    sqrtP: number,
    sqrtA: number,
    sqrtB: number,
  ): Promise<{ zeroForOne: boolean; amountIn: bigint; quoteOut: bigint; sqrtPriceAfter: number } | undefined> {
    const x0 = Number(budget0);
    const x1 = Number(budget1);
    const total = valueInToken1(x0, x1, sqrtP);
    const plan = estimateSwap(x0, x1, sqrtP, sqrtA, sqrtB, info.fee / 1_000_000);
    const available = plan.zeroForOne ? budget0 : budget1;
    const isDust = (amount: bigint) =>
      amount === 0n || (plan.zeroForOne ? Number(amount) * sqrtP * sqrtP : Number(amount)) < total * DUST_FRACTION;
    let amountIn = toBigIntFloor(plan.amountIn, available);
    let quoted: { amountOut: bigint; sqrtPriceX96After: bigint } | undefined;
    for (let round = 0; round < 6; round++) {
      if (isDust(amountIn)) return undefined;
      const quote = await this.quotePool(info, plan.zeroForOne, amountIn);
      quoted = quote;
      const next = refineSwap(
        x0,
        x1,
        { zeroForOne: plan.zeroForOne, amountIn: Number(amountIn) },
        Number(quote.amountOut),
        sqrtPriceX96ToNumber(quote.sqrtPriceX96After),
        sqrtA,
        sqrtB,
      );
      const nextAmount = toBigIntFloor(next.amountIn, available);
      const diff = nextAmount > amountIn ? nextAmount - amountIn : amountIn - nextAmount;
      if (diff * 2000n <= amountIn) break;
      amountIn = nextAmount;
      quoted = undefined;
    }
    if (isDust(amountIn)) return undefined;
    quoted ??= await this.quotePool(info, plan.zeroForOne, amountIn);
    return {
      zeroForOne: plan.zeroForOne,
      amountIn,
      quoteOut: quoted.amountOut,
      sqrtPriceAfter: sqrtPriceX96ToNumber(quoted.sqrtPriceX96After),
    };
  }

  private async quotePool(info: PoolInfo, zeroForOne: boolean, amountIn: bigint) {
    const contracts = dexContractsOn(info.dex, info.chainId, this.contracts);
    const adapter = dexAdapter(info.dex);
    const quoter = new Contract(contracts.quoter, adapter.quoterAbi, this.wallet.provider(info.chainId));
    const [tokenIn, tokenOut] = zeroForOne ? [info.token0, info.token1] : [info.token1, info.token0];
    try {
      return await adapter.quote(
        quoter,
        { pool: info.pool, tokenIn: tokenIn.address, tokenOut: tokenOut.address, key: info.key, amountIn },
        this.wallet.requireEngine().address,
      );
    } catch (error) {
      throw new TradeError(`Der Quoter von ${dexInfo(info.dex).name} antwortet nicht: ${shortError(error)}`);
    }
  }

  /**
   * Opens the position (after the user confirmed it): wrap, swap to the ratio, mint, stake. Stops at the first
   * step that fails: what was done stays done (tokens in the wallet, never lost).
   */
  async create(plan: CreatePlan, progress: Progress): Promise<CreateResult> {
    const engine = this.wallet.requireEngine();
    const { info } = plan;
    const chainId = info.chainId;
    const contracts = dexContractsOn(info.dex, chainId, this.contracts);
    const adapter = dexAdapter(info.dex);
    const me = engine.address;
    return engine.sendLock(chainId).run(async () => {
      let budget0 = plan.budget0;
      let budget1 = plan.budget1;
      if (plan.wrap > 0n) {
        const weth = info.ethFor === 0 ? info.token0 : info.token1;
        progress(`${formatAmount(plan.wrap, 18)} ETH in ${weth.symbol} umwandeln …`);
        await this.send(chainId, weth.address, weth9.encodeFunctionData('deposit'), plan.wrap);
      }
      if (plan.swap) {
        const { zeroForOne, amountIn, minOut } = plan.swap;
        const [tokenIn, tokenOut] = zeroForOne ? [info.token0, info.token1] : [info.token1, info.token0];
        await this.approve(chainId, tokenIn, contracts.swapRouter, amountIn, progress);
        const before = await this.balanceOf(chainId, tokenOut.address, me);
        progress(`Ins Verhältnis tauschen: ${formatAmount(amountIn, tokenIn.decimals)} ${tokenIn.symbol} …`);
        await this.send(
          chainId,
          contracts.swapRouter,
          adapter.swapData({
            tokenIn: tokenIn.address,
            tokenOut: tokenOut.address,
            key: info.key,
            recipient: me,
            deadline: await this.deadline(chainId),
            amountIn,
            amountOutMinimum: minOut,
          }),
        );
        const got = (await this.balanceOf(chainId, tokenOut.address, me)) - before;
        if (zeroForOne) {
          budget0 -= amountIn;
          budget1 += got;
        } else {
          budget1 -= amountIn;
          budget0 += got;
        }
      }
      const [balance0, balance1] = await Promise.all([
        this.balanceOf(chainId, info.token0.address, me),
        this.balanceOf(chainId, info.token1.address, me),
      ]);
      const amount0 = budget0 < balance0 ? budget0 : balance0;
      const amount1 = budget1 < balance1 ? budget1 : balance1;
      await this.approve(chainId, info.token0, contracts.positionManager, amount0, progress);
      await this.approve(chainId, info.token1, contracts.positionManager, amount1, progress);
      const npm = new Contract(contracts.positionManager, adapter.positionManagerAbi, this.wallet.provider(chainId));
      const params = {
        token0: info.token0.address,
        token1: info.token1.address,
        key: info.key,
        tickLower: plan.tickLower,
        tickUpper: plan.tickUpper,
        amount0Desired: amount0,
        amount1Desired: amount1,
        amount0Min: 0n,
        amount1Min: 0n,
        recipient: me,
        deadline: await this.deadline(chainId),
      };
      let expected: { amount0: bigint; amount1: bigint };
      try {
        expected = await adapter.mintStatic(npm, params, me);
      } catch (error) {
        throw new TradeError(`Die Position ließe sich so nicht anlegen: ${shortError(error)}`);
      }
      params.amount0Min = applySlippage(expected.amount0, plan.slippagePercent);
      params.amount1Min = applySlippage(expected.amount1, plan.slippagePercent);
      progress('Position anlegen …');
      const receipt = await this.sendForReceipt(chainId, contracts.positionManager, adapter.mintData(params));
      const ids = mintedPositions(receipt.logs, contracts.positionManager, me);
      if (!ids.length) throw new TradeError('Die neue Position ist in der Transaktion nicht zu finden. Suche sie im Reiter unter „Positionen der Wallet suchen“.');
      const tokenId = ids[0]!;
      let staked = false;
      if (plan.stake && info.gauge) {
        try {
          progress('Im Gauge staken …');
          await this.send(chainId, contracts.positionManager, nft.encodeFunctionData('approve', [info.gauge, BigInt(tokenId)]));
          await this.send(chainId, info.gauge, gaugeIface.encodeFunctionData('deposit', [BigInt(tokenId)]));
          staked = true;
        } catch (error) {
          // the position exists: the bot can stake it later (switch in the position card)
          progress(`Staken hat nicht geklappt (${error instanceof Error ? error.message : String(error)}). Die Position ist angelegt, staken geht später in der Positionskarte.`);
        }
      }
      const [after0, after1] = await Promise.all([
        this.balanceOf(chainId, info.token0.address, me),
        this.balanceOf(chainId, info.token1.address, me),
      ]);
      return {
        tokenId,
        hash: receipt.hash,
        staked,
        rest0: min(max0(budget0 - (balance0 - after0)), after0),
        rest1: min(max0(budget1 - (balance1 - after1)), after1),
      };
    });
  }

  // ---------------------------------------------------------------- helpers

  /** Wrapped gas coin of the chain (WETH), if the app knows it and it exists there. */
  private async wrappedGas(chainId: string): Promise<TokenRef | undefined> {
    const oracle = await this.wallet.oracle(chainId);
    const address = oracle?.gasWethAddress ?? knownWeth(chainId);
    if (!address) return undefined;
    try {
      return await this.tokenRef(chainId, address);
    } catch {
      return undefined;
    }
  }

  private async tokenRef(chainId: string, address: string): Promise<TokenRef> {
    const checked = getAddress(address);
    const meta = await this.wallet.token(chainId, checked);
    if (!meta) throw new TradeError(`Den Token ${checked} gibt es auf ${chainLabel(chainId)} nicht.`);
    return { address: checked, ...meta };
  }

  private async usd(chainId: string, address: string): Promise<number | undefined> {
    try {
      return await (await this.wallet.oracle(chainId))?.usd(address);
    } catch {
      return undefined;
    }
  }

  private async balanceOf(chainId: string, token: string, account: string): Promise<bigint> {
    return (await new Contract(token, ERC20_ABI, this.wallet.provider(chainId)).balanceOf(account)) as bigint;
  }

  /** Approval of exactly what the next step needs (none if enough is approved already). */
  private async approve(chainId: string, token: TokenRef, spender: string, amount: bigint, progress: Progress): Promise<string | undefined> {
    if (amount === 0n) return undefined;
    const me = this.wallet.requireEngine().address;
    const allowance = (await new Contract(token.address, ERC20_ABI, this.wallet.provider(chainId)).allowance(me, spender)) as bigint;
    if (allowance >= amount) return undefined;
    progress(`${token.symbol} freigeben …`);
    return this.send(chainId, token.address, erc20.encodeFunctionData('approve', [spender, amount]));
  }

  private async deadline(chainId: string): Promise<bigint> {
    const block = await this.wallet.provider(chainId).getBlock('latest');
    return BigInt(block?.timestamp ?? Math.floor(Date.now() / 1000)) + 600n;
  }

  private async send(chainId: string, to: string, data: string, value = 0n): Promise<string> {
    return (await this.sendForReceipt(chainId, to, data, value)).hash;
  }

  /** Signs and sends one transaction and waits until it is mined; throws if it failed. Inside the send lock. */
  private sendForReceipt(chainId: string, to: string, data: string, value = 0n) {
    return sendAndWait(this.wallet, chainId, { to, data, value }, (message) => new TradeError(message));
  }
}

/** "0.3 %" for a fee tier, "CL100" for a tick spacing. */
export function keyLabel(dex: DexId, key: number): string {
  return dex === 'aero' ? `CL${key}` : `${(key / 10_000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`;
}

/** An amount typed by the user ("0,5" or "0.5") in units of the token; throws TradeError if it is none or not above 0. */
export function parseAmount(text: string, decimals: number): bigint {
  let amount: bigint;
  try {
    amount = parseUnits(text.trim().replace(/\s/g, '').replace(',', '.'), decimals);
  } catch {
    throw new TradeError(`Der Betrag ist keine Zahl mit höchstens ${decimals} Nachkommastellen.`);
  }
  if (amount <= 0n) throw new TradeError('Der Betrag muss größer als 0 sein.');
  return amount;
}

function formatPrice(value: number): string {
  return value.toLocaleString('de-DE', { maximumSignificantDigits: 6 });
}

function max0(value: bigint): bigint {
  return value > 0n ? value : 0n;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** "um etwa 3,2 %", or "um über 100 %" (an empty pool would show absurd numbers). */
function impactText(percent: number): string {
  return percent > 100 ? 'um über 100 %' : `um etwa ${formatPercent(percent)}`;
}

/**
 * Share of the value (0…1) that a position in [sqrtA, sqrtB] takes from x0/x1 at the price sqrtP (raw units, the
 * square root of token1 per token0); the rest would stay in the wallet.
 */
export function rangeShare(x0: number, x1: number, sqrtP: number, sqrtA: number, sqrtB: number): number {
  const total = x0 * sqrtP * sqrtP + x1;
  if (!(total > 0)) return 1;
  const s = Math.min(Math.max(sqrtP, sqrtA), sqrtB);
  const per0 = 1 / s - 1 / sqrtB;
  const per1 = s - sqrtA;
  const liquidity = Math.min(per0 > 0 ? x0 / per0 : Infinity, per1 > 0 ? x1 / per1 : Infinity);
  if (!Number.isFinite(liquidity)) return 1;
  return Math.min(1, (liquidity * per0 * sqrtP * sqrtP + liquidity * per1) / total);
}

/** 1.234 -> "1,2 %". */
function formatPercent(value: number): string {
  return `${value.toLocaleString('de-DE', { maximumFractionDigits: value < 10 ? 1 : 0 })} %`;
}

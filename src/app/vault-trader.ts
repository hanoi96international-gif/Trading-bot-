// Deposits into vaults of the vault finder and withdrawals from them, for vaults that follow ERC-4626 (one token in,
// shares out; Morpho, Euler, Yearn V3, Fluid, Spark, IPOR, ...). Everything is read and checked on chain first: the
// token of the vault must be the one DefiLlama names, the vault must hold money, the preview of the shares must match
// their price, and the deposit is simulated before it is sent. Approvals are for the amount only. ERC-4626 has no
// minimum for the shares, so the simulation right before sending (in the same send lock) stands in for it.
import { Contract, type TransactionReceipt, getAddress } from 'ethers';
import { lazyInterface } from '../lazy-interface.ts';
import { ERC20_ABI } from '../abis.ts';
import { contractSaysNo } from '../apr.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { isDollarAt } from '../fund-tokens.ts';
import { knownWeth } from '../prices.ts';
import type { SavedVault } from './my-vaults.ts';
import { type Progress, TradeError, type TokenRef, parseAmount } from './trader.ts';
import { money as shownMoney } from './dom.ts';
import { tokenFlows } from './ledger.ts';
import { refusal, shortError, silence } from './chain-error.ts';
import { type TxWatch, afterwards, approveCalls, sendAndWait } from './tx.ts';
import { type WalletHome, formatAmount, mostText } from './wallet-home.ts';

export const VAULT_ABI = [
  'function asset() view returns (address)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
  'function convertToShares(uint256 assets) view returns (uint256)',
  'function previewDeposit(uint256 assets) view returns (uint256)',
  'function previewRedeem(uint256 shares) view returns (uint256)',
  'function maxDeposit(address receiver) view returns (uint256)',
  'function maxRedeem(address owner) view returns (uint256)',
  'function maxWithdraw(address owner) view returns (uint256)',
  'function deposit(uint256 assets, address receiver) returns (uint256 shares)',
  'function redeem(uint256 shares, address receiver, address owner) returns (uint256 assets)',
  'function withdraw(uint256 assets, address receiver, address owner) returns (uint256 shares)',
] as const;

const vaultIface = lazyInterface(VAULT_ABI);
const weth9 = lazyInterface(['function deposit() payable', 'function withdraw(uint256 amount)']);
/** Rough gas of each step (the "at most" line and the balance check). */
const GAS = { wrap: 60_000n, approve: 70_000n, deposit: 450_000n, redeem: 450_000n, unwrap: 60_000n };
/** The shares of a deposit may be this much below their price (entry fee, rounding) before the app refuses. */
const MAX_DEPOSIT_LOSS_BPS = 200n;

/** What the vault itself keeps, as a part of the money: of a deposit, and of a withdrawal. */
export interface VaultCost {
  deposit: number;
  withdraw: number;
}
/** Below this it is rounding, not a fee. */
const NO_COST = 0.0001;

/** From the vault's own previews of `amount`: the shares it gives and their worth without fees, and what it pays for them. */
export function vaultCostOf(answer: { shares: bigint; fairShares: bigint; worth: bigint; paid: bigint }): VaultCost | undefined {
  const { shares, fairShares, worth, paid } = answer;
  // (a vault that pays out only later may answer 0: that says nothing about a fee)
  if (shares <= 0n || fairShares <= 0n || worth <= 0n || paid <= 0n) return undefined;
  const lost = (got: bigint, fair: bigint) => {
    const part = Number(((fair - got) * 1_000_000n) / fair) / 1_000_000;
    return part >= NO_COST ? part : 0;
  };
  return { deposit: lost(shares, fairShares), withdraw: lost(paid, worth) };
}

/** Once in and out again, as a part of the money. */
export function roundTrip(cost: VaultCost | undefined): number {
  return cost ? 1 - (1 - cost.deposit) * (1 - cost.withdraw) : 0;
}

const partText = (part: number) => `${(part * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })}\u00a0%`;

/** "0,3 % beim Einzahlen und 1,2 % beim Abheben" */
export function vaultCostText(cost: VaultCost): string {
  return [cost.deposit > 0 ? `${partText(cost.deposit)} beim Einzahlen` : '', cost.withdraw > 0 ? `${partText(cost.withdraw)} beim Abheben` : ''].filter(Boolean).join(' und ');
}

/** How long the yield works for the vault's own fees alone: "etwa 4 Monate"; undefined without a yield. */
export function costEarnedIn(cost: VaultCost, apy: number | undefined): string | undefined {
  if (!apy || !(apy > 0)) return undefined;
  const days = (roundTrip(cost) * 100 * 365) / apy;
  if (days < 1.5) return 'etwa einem Tag';
  if (days < 60) return `etwa ${Math.round(days)} Tagen`;
  if (days < 730) return `etwa ${Math.round(days / 30.4)} Monaten`;
  return `etwa ${Math.round(days / 365)} Jahren`;
}

export interface VaultInfo {
  chainId: string;
  address: string;
  name: string;
  /** Symbol and decimals of the shares. */
  symbol: string;
  decimals: number;
  asset: TokenRef;
  totalAssets: bigint;
  /** Shares of the wallet and what they are worth in the token now. */
  shares: bigint;
  assets: bigint;
  /** The token in the wallet, and ETH that can be wrapped if the token is the chain's WETH. */
  balance: bigint;
  /** Gas coin available for wrapping (the balance minus gas for the steps), if the token is WETH. */
  ethAvailable?: bigint;
  /** Price of the token in dollars, if the app's oracle knows it. */
  usd?: number;
  /** What the vault keeps of a deposit and of a withdrawal; undefined when it does not say. */
  cost?: VaultCost;
}

export interface VaultDepositPlan {
  info: VaultInfo;
  amount: bigint;
  /** ETH wrapped into WETH first. */
  wrap: bigint;
  /** Shares the vault says the deposit gives. */
  shares: bigint;
  lines: string[];
  warnings: string[];
}

export interface VaultWithdrawPlan {
  info: VaultInfo;
  /** Redeem these shares (all), or withdraw `assets` of the token. */
  shares?: bigint;
  assets: bigint;
  /** WETH back into ETH afterwards. */
  unwrap: boolean;
  lines: string[];
  warnings: string[];
}

export interface VaultHolding {
  vault: SavedVault;
  shares: bigint;
  assets: bigint;
  usd?: number;
  error?: string;
}

export class VaultTrader {
  constructor(private readonly wallet: WalletHome) {}

  /** Reads the vault and checks that it is an ERC-4626 vault of `expectedAsset` (if given) with money in it. */
  async inspect(chainId: string, vaultAddress: string, expectedAsset?: string): Promise<VaultInfo> {
    const engine = this.wallet.requireEngine();
    const provider = this.wallet.provider(chainId);
    const address = getAddress(vaultAddress);
    if ((await provider.getCode(address)) === '0x') throw new TradeError(`Unter ${address} gibt es auf ${chainLabel(chainId)} keinen Vertrag.`);
    const vault = new Contract(address, VAULT_ABI, provider);
    let assetAddress: string;
    let decimals: number;
    let totalAssets: bigint;
    let totalSupply: bigint;
    try {
      [assetAddress, decimals, totalAssets, totalSupply] = await Promise.all([
        vault.asset().then((value: string) => getAddress(value)),
        vault.decimals().then(Number),
        vault.totalAssets() as Promise<bigint>,
        vault.totalSupply() as Promise<bigint>,
      ]);
    } catch (error) {
      // a revert: the contract has not these functions; anything else: the chain did not answer
      if (contractSaysNo(error)) {
        throw new TradeError(`Das ist kein Vault nach ERC-4626, die App kann hier nicht selbst einzahlen (${shortError(error)}).`);
      }
      throw new TradeError(`Der Vault ist gerade nicht lesbar: ${shortError(error)}`, silence(error));
    }
    if (expectedAsset && assetAddress.toLowerCase() !== expectedAsset.toLowerCase()) {
      throw new TradeError(`Der Vault verwaltet ${assetAddress}, nicht den Token aus der Liste (${expectedAsset}). Die App zahlt nicht ein.`);
    }
    if (totalAssets === 0n || totalSupply === 0n) throw new TradeError('Der Vault ist leer: die App zahlt nicht als Erste ein.');
    const [name, symbol] = await Promise.all([
      (vault.name() as Promise<string>).catch(() => 'Vault'),
      (vault.symbol() as Promise<string>).catch(() => 'Anteile'),
    ]);
    const meta = await this.wallet.token(chainId, assetAddress);
    if (!meta) throw new TradeError(`Den Token ${assetAddress} des Vaults gibt es auf ${chainLabel(chainId)} nicht.`);
    const asset: TokenRef = { address: assetAddress, ...meta };
    const unit = 10n ** BigInt(decimals);
    const perShare = (await vault.convertToAssets(unit)) as bigint;
    if (perShare === 0n) throw new TradeError('Der Vault rechnet seine Anteile mit 0 – die App zahlt nicht ein.');
    const shares = (await vault.balanceOf(engine.address)) as bigint;
    const assets = shares > 0n ? await this.sharesWorth(vault, shares) : 0n;
    const balance = (await new Contract(assetAddress, ERC20_ABI, provider).balanceOf(engine.address)) as bigint;
    let ethAvailable: bigint | undefined;
    if (await this.isWeth(chainId, assetAddress)) {
      const native = await provider.getBalance(engine.address);
      const { maxFee } = await this.wallet.fees(provider);
      const reserve = ((GAS.wrap + GAS.approve + GAS.deposit + GAS.redeem) * maxFee * 3n) / 2n;
      ethAvailable = native > reserve ? native - reserve : 0n;
    }
    return {
      chainId,
      address,
      name,
      symbol,
      decimals,
      asset,
      totalAssets,
      shares,
      assets,
      balance,
      ethAvailable,
      usd: await this.usd(chainId, assetAddress),
      cost: await this.readCost(vault, asset.decimals),
    };
  }

  /** The vault's fees, from its previews of one whole token (enough units that rounding is no fee). */
  private async readCost(vault: Contract, decimals: number): Promise<VaultCost | undefined> {
    const amount = 10n ** BigInt(Math.max(decimals, 6));
    try {
      const [shares, fairShares] = (await Promise.all([vault.previewDeposit!(amount), vault.convertToShares!(amount)])) as [bigint, bigint];
      if (shares === 0n) return undefined;
      const [worth, paid] = (await Promise.all([vault.convertToAssets!(shares), vault.previewRedeem!(shares)])) as [bigint, bigint];
      return vaultCostOf({ shares, fairShares, worth, paid });
    } catch {
      // some vaults answer no preview (or none while they are full): then nothing is claimed about their fees
      return undefined;
    }
  }

  /** Works out a deposit of `amount` (typed) and checks it; nothing is sent. */
  async planDeposit(info: VaultInfo, amountText: string): Promise<VaultDepositPlan> {
    const engine = this.wallet.requireEngine();
    const { chainId, asset } = info;
    const provider = this.wallet.provider(chainId);
    const vault = new Contract(info.address, VAULT_ABI, provider);
    const amount = parseAmount(amountText, asset.decimals);
    let wrap = 0n;
    if (amount > info.balance) {
      const missing = amount - info.balance;
      if (info.ethAvailable === undefined || missing > info.ethAvailable) {
        const most = info.balance + (info.ethAvailable ?? 0n);
        throw new TradeError(`Zu wenig ${asset.symbol} im Wallet: höchstens ${formatAmount(most, asset.decimals)}${info.ethAvailable ? ` (${gasSymbol(chainId)} eingerechnet, etwas bleibt fürs Gas)` : ''}.`);
      }
      wrap = missing;
    }
    const warnings: string[] = [];
    const max = (await (vault.maxDeposit(engine.address) as Promise<bigint>).catch(() => undefined)) as bigint | undefined;
    // 0 is "no deposits" by the standard, but some vaults (Morpho V2) cannot tell and answer 0: the simulation decides
    if (max !== undefined && max > 0n && max < amount) {
      throw new TradeError(`Der Vault nimmt gerade höchstens ${formatAmount(max, asset.decimals)} ${asset.symbol}.`);
    }
    let shares: bigint;
    let fair: bigint;
    try {
      [shares, fair] = await Promise.all([vault.previewDeposit(amount) as Promise<bigint>, vault.convertToShares(amount) as Promise<bigint>]);
    } catch (error) {
      throw vaultRefusal('Der Vault nimmt gerade keine Einzahlung an', error);
    }
    if (shares === 0n) throw new TradeError('Für diesen Betrag gäbe der Vault keine Anteile.');
    if (shares * 10_000n < fair * (10_000n - MAX_DEPOSIT_LOSS_BPS)) {
      throw new TradeError('Der Vault gäbe über 2 % weniger Anteile, als sie wert sind (Gebühr beim Einzahlen). Die App zahlt nicht ein.');
    }
    const { maxFee } = await this.wallet.fees(provider);
    const gas = ((wrap > 0n ? GAS.wrap : 0n) + GAS.approve + GAS.deposit) * maxFee;
    const native = await provider.getBalance(engine.address);
    if (native < gas + wrap) throw new TradeError(`Zu wenig ${gasSymbol(chainId)} fürs Gas auf ${chainLabel(chainId)}.`);
    const worth = info.usd !== undefined ? ` (≈ ${dollars(Number(amount) / 10 ** asset.decimals * info.usd)})` : '';
    const lines = [
      `${formatAmount(amount, asset.decimals)} ${asset.symbol}${worth} in ${info.name} einzahlen`,
      wrap > 0n ? `Davon ${formatAmount(wrap, 18)} ${gasSymbol(chainId)} erst in ${asset.symbol} umwandeln` : '',
      `Du bekommst etwa ${formatAmount(shares, info.decimals)} ${info.symbol} (Anteile am Vault, abhebbar mit Ertrag)`,
      `Vault ${info.address} auf ${chainLabel(chainId)}`,
      `Gas: ${mostText(gas, gasSymbol(chainId), true)}`,
    ].filter(Boolean);
    const lost = roundTrip(info.cost);
    if (info.cost && lost > 0) {
      const part = (Number(amount) / 10 ** asset.decimals) * lost;
      const money = info.usd !== undefined ? ` (≈ ${dollars(part * info.usd)})` : '';
      warnings.push(`Kosten des Vaults: ${vaultCostText(info.cost)}. Einmal rein und wieder raus behält er davon etwa ${formatAmount(BigInt(Math.round(part * 10 ** asset.decimals)), asset.decimals)} ${asset.symbol}${money}.`);
    }
    if (max === 0n) warnings.push('Der Vault nennt keine Obergrenze für Einzahlungen; die App prüft vor dem Senden, ob er sie annimmt.');
    const delay = await this.redemptionDelay(chainId, info.address);
    if (delay !== undefined && delay >= 60) warnings.push(`Nach dem Einzahlen ist Abheben ${duration(delay)} gesperrt (Sperrfrist des Vaults).`);
    return { info, amount, wrap, shares, lines, warnings };
  }

  /** Sends the deposit (after the user confirmed it): wrap, approve, simulate, deposit. `watch` hears of the deposit itself. */
  async deposit(plan: VaultDepositPlan, progress: Progress, watch?: TxWatch): Promise<{ hashes: string[]; hash: string; shares: bigint }> {
    const engine = this.wallet.requireEngine();
    const { info, amount } = plan;
    const { chainId, asset } = info;
    const provider = this.wallet.provider(chainId);
    const vault = new Contract(info.address, VAULT_ABI, provider);
    const hashes: string[] = [];
    return engine.sendLock(chainId).run(async () => {
      if (plan.wrap > 0n) {
        progress(`${gasSymbol(chainId)} in ${asset.symbol} umwandeln …`);
        hashes.push(await this.send(chainId, asset.address, weth9.encodeFunctionData('deposit'), plan.wrap));
      }
      for (const approve of await approveCalls(provider, engine.address, asset.address, info.address, amount)) {
        progress(`${asset.symbol} freigeben …`);
        hashes.push(await this.send(chainId, asset.address, approve));
      }
      const data = vaultIface.encodeFunctionData('deposit', [amount, engine.address]);
      // what the deposit gives right now: no fewer shares than shown, else nothing is sent
      let simulated: bigint;
      try {
        const result = await provider.call({ from: engine.address, to: info.address, data });
        simulated = vaultIface.decodeFunctionResult('deposit', result)[0] as bigint;
      } catch (error) {
        throw vaultRefusal('Der Vault nimmt die Einzahlung nicht an', error);
      }
      if (simulated * 10_000n < plan.shares * (10_000n - MAX_DEPOSIT_LOSS_BPS)) {
        throw new TradeError(`Der Vault gäbe jetzt nur ${formatAmount(simulated, info.decimals)} statt ${formatAmount(plan.shares, info.decimals)} Anteile. Nichts eingezahlt.`);
      }
      const before = (await vault.balanceOf(engine.address)) as bigint;
      progress(`Zahle ${formatAmount(amount, asset.decimals)} ${asset.symbol} ein …`);
      const receipt = await this.sendForReceipt(chainId, info.address, data, 0n, watch);
      hashes.push(receipt.hash);
      const shares = await afterwards(
        async () => ((await vault.balanceOf(engine.address, { blockTag: receipt.blockNumber })) as bigint) - before,
        () => sharesIn(receipt, info.address, engine.address) ?? simulated,
      );
      return { hashes, hash: receipt.hash, shares };
    });
  }

  /**
   * Works out a withdrawal: everything (`all`, by shares) or `amountText` of the token. `ownShares`: only these of the
   * wallet's shares are the caller's (a bot that shares the vault with another bot or the user's own deposit).
   */
  async planWithdraw(info: VaultInfo, all: boolean, amountText: string, unwrap: boolean, ownShares?: bigint): Promise<VaultWithdrawPlan> {
    const engine = this.wallet.requireEngine();
    const { chainId, asset } = info;
    const provider = this.wallet.provider(chainId);
    const vault = new Contract(info.address, VAULT_ABI, provider);
    const mine = ownShares !== undefined && ownShares < info.shares ? ownShares : info.shares;
    if (mine <= 0n) throw new TradeError('Keine Anteile an diesem Vault im Wallet.');
    const mineAssets = mine === info.shares ? info.assets : (info.assets * mine) / info.shares;
    const warnings: string[] = [];
    let shares: bigint | undefined;
    let assets: bigint;
    // 0 from maxRedeem/maxWithdraw is "nothing" by the standard, but some vaults (Morpho V2) cannot tell and answer
    // 0: then the simulation before sending decides
    if (all) {
      const max = (await (vault.maxRedeem(engine.address) as Promise<bigint>).catch(() => 0n)) as bigint;
      shares = max > 0n && max < mine ? max : mine;
      if (shares < mine) warnings.push('Der Vault gibt gerade nicht alles frei (verliehen): abgehoben wird, was geht, der Rest bleibt im Vault.');
      assets = (await (vault.previewRedeem(shares) as Promise<bigint>).catch(() => vault.convertToAssets(shares))) as bigint;
    } else {
      assets = parseAmount(amountText, asset.decimals);
      if (assets > mineAssets) throw new TradeError(`Im Vault sind nur ${formatAmount(mineAssets, asset.decimals)} ${asset.symbol}.`);
      const max = (await (vault.maxWithdraw(engine.address) as Promise<bigint>).catch(() => 0n)) as bigint;
      if (max > 0n && assets > max) throw new TradeError(`Gerade höchstens ${formatAmount(max, asset.decimals)} ${asset.symbol} abhebbar.`);
    }
    const data =
      shares !== undefined
        ? vaultIface.encodeFunctionData('redeem', [shares, engine.address, engine.address])
        : vaultIface.encodeFunctionData('withdraw', [assets, engine.address, engine.address]);
    try {
      await provider.call({ from: engine.address, to: info.address, data });
    } catch (error) {
      throw withdrawError(error);
    }
    const weth = await this.isWeth(chainId, asset.address);
    const { maxFee } = await this.wallet.fees(provider);
    const gas = (GAS.redeem + (unwrap && weth ? GAS.unwrap : 0n)) * maxFee;
    if ((await provider.getBalance(engine.address)) < gas) throw new TradeError(`Zu wenig ${gasSymbol(chainId)} fürs Gas auf ${chainLabel(chainId)}.`);
    const worth = info.usd !== undefined ? ` (≈ ${dollars(Number(assets) / 10 ** asset.decimals * info.usd)})` : '';
    const lines = [
      `${shares !== undefined ? 'Alles' : formatAmount(assets, asset.decimals) + ' ' + asset.symbol} aus ${info.name} abheben`,
      `Du bekommst etwa ${formatAmount(assets, asset.decimals)} ${asset.symbol}${worth}${unwrap && weth ? ` als ${gasSymbol(chainId)}` : ''}`,
      `Gas: ${mostText(gas, gasSymbol(chainId), true)}`,
    ];
    if (info.cost && info.cost.withdraw > 0) {
      // a redemption names what is left after the fee, a withdrawal what arrives: the fee comes on top of both
      const fee = (Number(assets) / 10 ** asset.decimals) * (info.cost.withdraw / (1 - info.cost.withdraw));
      const money = info.usd !== undefined ? ` (≈ ${dollars(fee * info.usd)})` : '';
      warnings.push(`Der Vault behält beim Abheben ${partText(info.cost.withdraw)}: etwa ${formatAmount(BigInt(Math.round(fee * 10 ** asset.decimals)), asset.decimals)} ${asset.symbol}${money}${shares !== undefined ? ', oben schon abgezogen' : ' zusätzlich'}.`);
    }
    return { info, shares, assets, unwrap: unwrap && weth, lines, warnings };
  }

  /** Sends the withdrawal (after the user confirmed it), then WETH back into ETH if asked. */
  async withdraw(plan: VaultWithdrawPlan, progress: Progress, watch?: TxWatch): Promise<{ hashes: string[]; hash: string; received: bigint; burned: bigint }> {
    const engine = this.wallet.requireEngine();
    const { info } = plan;
    const { chainId, asset } = info;
    const token = new Contract(asset.address, ERC20_ABI, this.wallet.provider(chainId));
    const vaultShares = new Contract(info.address, VAULT_ABI, this.wallet.provider(chainId));
    const hashes: string[] = [];
    return engine.sendLock(chainId).run(async () => {
      const [before, sharesBefore] = await Promise.all([token.balanceOf(engine.address) as Promise<bigint>, vaultShares.balanceOf(engine.address) as Promise<bigint>]);
      progress(`Hebe ${plan.shares !== undefined ? 'alles' : `${formatAmount(plan.assets, asset.decimals)} ${asset.symbol}`} ab …`);
      const data =
        plan.shares !== undefined
          ? vaultIface.encodeFunctionData('redeem', [plan.shares, engine.address, engine.address])
          : vaultIface.encodeFunctionData('withdraw', [plan.assets, engine.address, engine.address]);
      // the vault must pay out now (a vault that only queues the withdrawal is left to its own page)
      try {
        const result = await this.wallet.provider(chainId).call({ from: engine.address, to: info.address, data });
        if (plan.shares !== undefined) {
          const out = vaultIface.decodeFunctionResult('redeem', result)[0] as bigint;
          if (out * 100n < plan.assets * 99n) throw new TradeError(`Der Vault zahlt jetzt nur ${formatAmount(out, asset.decimals)} ${asset.symbol} aus. Nichts abgehoben.`);
        }
      } catch (error) {
        if (error instanceof TradeError) throw error;
        throw withdrawError(error);
      }
      const receipt = await this.sendForReceipt(chainId, info.address, data, 0n, watch);
      const { hash, blockNumber: blockTag } = receipt;
      hashes.push(hash);
      // what came, and the shares the withdrawal took (a bot books only its own)
      const { received, burned } = await afterwards(
        async () => {
          const [after, sharesAfter] = await Promise.all([token.balanceOf(engine.address, { blockTag }) as Promise<bigint>, vaultShares.balanceOf(engine.address, { blockTag }) as Promise<bigint>]);
          return { received: after - before, burned: sharesBefore > sharesAfter ? sharesBefore - sharesAfter : 0n };
        },
        () => {
          const flows = tokenFlows(receipt, engine.address);
          return { received: flows.get(getAddress(asset.address)) ?? plan.assets, burned: -(flows.get(getAddress(info.address)) ?? -(plan.shares ?? 0n)) };
        },
      );
      if (received === 0n) throw new TradeError(`Der Vault hat nichts ausgezahlt (Tx ${hash}); die Auszahlung steht vielleicht in seiner Warteschlange, siehe Seite des Vaults.`);
      if (plan.unwrap && received > 0n) {
        progress(`${asset.symbol} in ${gasSymbol(chainId)} umwandeln …`);
        try {
          hashes.push(await this.send(chainId, asset.address, weth9.encodeFunctionData('withdraw', [received])));
        } catch (error) {
          // the money is out of the vault: no failure, it lies there in its wrapped form
          progress(`Das Umwandeln in ${gasSymbol(chainId)} hat nicht geklappt (${(error as Error).message}): Es liegt als ${asset.symbol} im Wallet, gleich viel wert.`);
        }
      }
      return { hashes, hash, received, burned };
    });
  }

  /** The saved vaults with the wallet's shares, their worth in the token and in dollars. */
  async holdings(vaults: readonly SavedVault[]): Promise<VaultHolding[]> {
    const engine = this.wallet.requireEngine();
    return Promise.all(
      vaults.map(async (saved): Promise<VaultHolding> => {
        try {
          const vault = new Contract(saved.address, VAULT_ABI, this.wallet.provider(saved.chainId));
          const shares = (await vault.balanceOf(engine.address)) as bigint;
          const assets = shares > 0n ? await this.sharesWorth(vault, shares) : 0n;
          const price = assets > 0n ? await this.wallet.shownPrice(saved.chainId, saved.asset, isDollarAt(saved.chainId, saved.asset, saved.assetSymbol)) : { usd: 0 };
          return { vault: saved, shares, assets, usd: price === undefined ? undefined : (Number(assets) / 10 ** saved.assetDecimals) * price.usd };
        } catch (error) {
          return { vault: saved, shares: 0n, assets: 0n, error: shortError(error) };
        }
      }),
    );
  }

  private async sharesWorth(vault: Contract, shares: bigint): Promise<bigint> {
    try {
      return (await vault.previewRedeem(shares)) as bigint;
    } catch {
      return (await vault.convertToAssets(shares)) as bigint;
    }
  }

  /**
   * Lock after a deposit in seconds, where the vault has one: IPOR Fusion vaults (Harvest's Autopilot too) ask
   * their access manager, which refuses withdrawals for REDEMPTION_DELAY_IN_SECONDS after each deposit.
   */
  private async redemptionDelay(chainId: string, vault: string): Promise<number | undefined> {
    try {
      const provider = this.wallet.provider(chainId);
      const authority = (await new Contract(vault, ['function authority() view returns (address)'], provider).authority()) as string;
      const manager = new Contract(authority, ['function REDEMPTION_DELAY_IN_SECONDS() view returns (uint256)'], provider);
      return Number(await manager.REDEMPTION_DELAY_IN_SECONDS());
    } catch {
      return undefined;
    }
  }

  private async isWeth(chainId: string, address: string): Promise<boolean> {
    const oracle = await this.wallet.oracle(chainId).catch(() => undefined);
    const weth = oracle?.gasWethAddress ?? knownWeth(chainId);
    return weth !== undefined && weth.toLowerCase() === address.toLowerCase();
  }

  private async usd(chainId: string, address: string): Promise<number | undefined> {
    try {
      return await (await this.wallet.oracle(chainId))?.usd(address);
    } catch {
      return undefined;
    }
  }

  private async send(chainId: string, to: string, data: string, value = 0n): Promise<string> {
    return (await this.sendForReceipt(chainId, to, data, value)).hash;
  }

  private sendForReceipt(chainId: string, to: string, data: string, value = 0n, watch?: TxWatch) {
    return sendAndWait(this.wallet, chainId, { to, data, value }, (message) => new TradeError(message), undefined, undefined, watch);
  }
}

/** The shares of a vault a transaction brought to `account`, by its receipt. */
export function sharesIn(receipt: Pick<TransactionReceipt, 'logs'>, vault: string, account: string): bigint | undefined {
  const got = tokenFlows(receipt, account).get(getAddress(vault));
  return got !== undefined && got > 0n ? got : undefined;
}

/** IPOR Fusion's access manager: AccountIsLocked(uint256 unlockTime). */
const ACCOUNT_IS_LOCKED = '0xa592703b';

/** Why a withdrawal would fail, readable: a lock after the deposit with its end, else the vault's own reason. */
export function withdrawError(error: unknown): TradeError {
  const e = error as { data?: unknown; info?: { error?: { data?: unknown } }; error?: { data?: unknown } };
  const data = [e?.data, e?.info?.error?.data, e?.error?.data].find((value): value is string => typeof value === 'string');
  const text = shortError(error);
  const locked = data?.startsWith(ACCOUNT_IS_LOCKED)
    ? data.slice(10, 74)
    : new RegExp(`${ACCOUNT_IS_LOCKED}[^0-9a-fA-F]*([0-9a-fA-F]{64})`).exec(text)?.[1];
  if (locked && /^[0-9a-fA-F]{64}$/.test(locked)) {
    const until = Number(BigInt(`0x${locked}`)) * 1000;
    const when = new Date(until).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    return new TradeError(`Der Vault sperrt das Abheben nach dem Einzahlen noch bis ${when} (Sperrfrist). Danach noch einmal versuchen.`);
  }
  return vaultRefusal('Der Vault zahlt gerade nicht aus (oft ist sein Geld verliehen)', error);
}

/** The vault said `no`, or nobody said anything: then only that, and a bot waits for the chain. */
export function vaultRefusal(no: string, error: unknown): TradeError {
  return new TradeError(...refusal(no, 'was der Vault dazu sagt', error));
}

/** 90 -> "1,5 Minuten", 86400 -> "1 Tag". */
function duration(seconds: number): string {
  const unit = (value: number, one: string, many: string) => `${value.toLocaleString('de-DE', { maximumFractionDigits: 1 })} ${value === 1 ? one : many}`;
  if (seconds >= 86_400) return unit(seconds / 86_400, 'Tag', 'Tage');
  if (seconds >= 3_600) return unit(seconds / 3_600, 'Stunde', 'Stunden');
  return unit(seconds / 60, 'Minute', 'Minuten');
}

function gasSymbol(chainId: string): string {
  return chainInfo(chainId)?.gasSymbol ?? 'ETH';
}

function dollars(value: number): string {
  return shownMoney(value);
}

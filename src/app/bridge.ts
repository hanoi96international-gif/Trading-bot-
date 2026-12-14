// Sending money to another chain (or another token) with Relay from the app's wallet: works out the quote after
// checking the balance, sends the approval and the deposit under the chain's send lock, and follows the transfer
// until it arrived. Nothing is sent before the user confirmed the quote.
import { Contract, formatUnits, getAddress, isAddress, parseUnits } from 'ethers';
import { ERC20_ABI } from '../abis.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { type BridgeQuote, type BridgeStatus, NATIVE, RelayClient, RelayError, type RelayToken, isFinal } from './relay.ts';
import { sendAndWait } from './tx.ts';
import { type WalletHome, formatAmount } from './wallet-home.ts';

export class BridgeError extends Error {}

/** Rough gas of an approval and a deposit, for the balance check. */
const GAS_RESERVE = 400_000n;
/** A quote older than this is asked for again before it is sent. */
export const QUOTE_MAX_AGE_MS = 45_000;

export interface BridgeInput {
  from: RelayToken;
  to: RelayToken;
  /** In whole tokens, as typed. */
  amount: string;
  /** Another address; empty: this wallet. */
  recipient?: string;
  slippagePercent?: number;
}

export interface BridgePlan {
  quote: BridgeQuote;
  input: BridgeInput;
  at: number;
  lines: string[];
  warnings: string[];
}

export interface BridgeResult {
  hashes: string[];
  /** The transaction that hands the money to Relay. */
  depositHash: string;
}

export class Bridge {
  constructor(
    private readonly wallet: WalletHome,
    readonly relay: RelayClient,
  ) {}

  /** Balance of a token in this wallet on a chain the app can read (undefined: no RPC there). */
  async balance(token: RelayToken): Promise<bigint | undefined> {
    if (!chainInfo(token.chainId)) return undefined;
    const me = this.wallet.requireEngine().address;
    const provider = this.wallet.provider(token.chainId);
    if (token.address === NATIVE) return provider.getBalance(me);
    return (await new Contract(token.address, ERC20_ABI, provider).balanceOf(me)) as bigint;
  }

  /** Most of a token that can be bridged: the balance, for the gas coin minus the gas of the deposit. */
  async max(token: RelayToken): Promise<bigint> {
    const balance = (await this.balance(token)) ?? 0n;
    if (token.address !== NATIVE) return balance;
    const { maxFee } = await this.wallet.fees(this.wallet.provider(token.chainId));
    const reserve = GAS_RESERVE * maxFee * 2n;
    return balance > reserve ? balance - reserve : 0n;
  }

  /** Checks the input and the balance, then asks Relay: nothing is sent. */
  async prepare(input: BridgeInput): Promise<BridgePlan> {
    const engine = this.wallet.requireEngine();
    const { from, to } = input;
    if (!chainInfo(from.chainId)) throw new BridgeError(`Von ${chainName(from.chainId)} kann die App nicht senden (kein Netzwerk eingerichtet).`);
    if (from.chainId === to.chainId && from.address === to.address) throw new BridgeError('Start und Ziel sind gleich.');
    let amount: bigint;
    try {
      amount = parseUnits(input.amount.trim().replace(/\s/g, '').replace(',', '.'), from.decimals);
    } catch {
      throw new BridgeError(`Der Betrag ist keine Zahl mit höchstens ${from.decimals} Nachkommastellen.`);
    }
    if (amount <= 0n) throw new BridgeError('Der Betrag muss größer als 0 sein.');
    const recipientText = (input.recipient ?? '').trim();
    if (recipientText && !isAddress(recipientText)) throw new BridgeError('Die Empfänger-Adresse ist keine gültige Adresse (0x…).');
    const recipient = recipientText ? getAddress(recipientText.toLowerCase()) : engine.address;
    const provider = this.wallet.provider(from.chainId);
    const gasSymbol = chainInfo(from.chainId)?.gasSymbol ?? 'ETH';
    const [native, balance, { maxFee }] = await Promise.all([
      provider.getBalance(engine.address),
      this.balance(from),
      this.wallet.fees(provider),
    ]);
    const gasCost = GAS_RESERVE * maxFee;
    if (from.address === NATIVE) {
      if (amount + gasCost > native) throw new BridgeError(`So viel ${gasSymbol} hat die Wallet nicht, mit Gas (${formatAmount(native, 18)} ${gasSymbol}).`);
    } else {
      if (amount > (balance ?? 0n)) throw new BridgeError(`So viel ${from.symbol} hat die Wallet nicht (${formatAmount(balance ?? 0n, from.decimals)}).`);
      if (gasCost > native) throw new BridgeError(`Zu wenig ${gasSymbol} für das Gas auf ${chainLabel(from.chainId)}.`);
    }
    let quote: BridgeQuote;
    try {
      quote = await this.relay.quote({
        user: engine.address,
        recipient,
        fromChainId: from.chainId,
        toChainId: to.chainId,
        fromToken: from.address,
        toToken: to.address,
        amount,
        slippagePercent: input.slippagePercent,
      });
    } catch (error) {
      throw new BridgeError(error instanceof RelayError ? error.message : String((error as Error).message ?? error));
    }
    return { quote, input, at: Date.now(), ...describe(quote, recipient !== engine.address, gasCost, gasSymbol) };
  }

  /** Sends the approval (if one is needed) and the deposit, one after the other, inside the send lock. */
  async execute(plan: BridgePlan, progress: (text: string) => void): Promise<BridgeResult> {
    const engine = this.wallet.requireEngine();
    const { quote } = plan;
    const chainId = quote.request.fromChainId;
    const fail = (message: string) => new BridgeError(message);
    return engine.sendLock(chainId).run(async () => {
      const hashes: string[] = [];
      let depositHash: string | undefined;
      for (const tx of quote.txs) {
        if (tx.approve) {
          const token = new Contract(tx.approve.token, ERC20_ABI, this.wallet.provider(chainId));
          const allowance = (await token.allowance(engine.address, tx.approve.spender)) as bigint;
          if (allowance >= tx.approve.amount) continue;
          progress(`${quote.tokenIn.symbol} für Relay freigeben …`);
        } else {
          progress(`An Relay senden (${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol}) …`);
        }
        const receipt = await sendAndWait(this.wallet, chainId, { to: tx.to, data: tx.data, value: tx.value }, fail);
        hashes.push(receipt.hash);
        if (!tx.approve) depositHash = receipt.hash;
      }
      if (!depositHash) throw new BridgeError('Relay hat keine Einzahlung geschickt.');
      return { hashes, depositHash };
    });
  }

  /** Follows the transfer until it arrived, failed or the time is up (then the last state). */
  async follow(quote: BridgeQuote, onStatus: (status: BridgeStatus) => void, timeoutMs = 30 * 60_000): Promise<BridgeStatus> {
    const end = Date.now() + timeoutMs;
    let last: BridgeStatus = { state: 'unknown', inTxHashes: [], txHashes: [] };
    let wait = 2000;
    while (Date.now() < end) {
      try {
        const status = await this.relay.status(quote);
        if (status.state !== last.state) onStatus(status);
        last = status;
        if (isFinal(status.state)) return status;
      } catch {
        // the status API may not know the request for a moment; keep asking
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait + 1000, 10_000);
    }
    return last;
  }
}

/** Name of a chain: the app's, or Relay's, or the id. */
export function chainName(chainId: string, relayName?: string): string {
  return chainInfo(chainId) ? chainLabel(chainId) : (relayName ?? `Chain ${chainId}`);
}

function describe(quote: BridgeQuote, otherRecipient: boolean, gasCost: bigint, gasSymbol: string): { lines: string[]; warnings: string[] } {
  const { tokenIn, tokenOut } = quote;
  const fromChain = chainName(tokenIn.chainId);
  const toChain = chainName(tokenOut.chainId);
  const usd = (value?: number) => (value === undefined ? '' : ` (≈ ${value.toLocaleString('de-DE', { style: 'currency', currency: 'USD' })})`);
  const lines = [
    `${formatAmount(quote.amountIn, tokenIn.decimals)} ${tokenIn.symbol} auf ${fromChain}${usd(quote.usdIn)}`,
    `→ etwa ${formatAmount(quote.amountOut, tokenOut.decimals)} ${tokenOut.symbol} auf ${toChain}${usd(quote.usdOut)}`,
    `Mindestens ${formatAmount(quote.minOut, tokenOut.decimals)} ${tokenOut.symbol}, sonst erstattet Relay zurück`,
  ];
  if (quote.seconds !== undefined) lines.push(`Dauer: etwa ${quote.seconds < 60 ? `${Math.max(1, Math.round(quote.seconds))} s` : `${Math.round(quote.seconds / 60)} min`}`);
  const feeUsd = quote.fees.find((fee) => fee.label.startsWith('Relay'))?.usd;
  if (feeUsd !== undefined) lines.push(`Relay-Gebühr: ${feeUsd.toLocaleString('de-DE', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })}`);
  lines.push(`Gas: höchstens etwa ${formatAmount(gasCost * 2n, 18)} ${gasSymbol}`);
  lines.push(`${quote.txs.length === 1 ? 'Eine Transaktion' : `${quote.txs.length} Transaktionen`} (${quote.txs.map((tx) => (tx.approve ? 'Freigabe' : 'Einzahlung')).join(', ')})`);
  const warnings: string[] = [];
  if (otherRecipient) warnings.push(`Das Geld geht an ${quote.request.recipient}, nicht an diese Wallet.`);
  if (quote.impactPercent !== undefined && quote.impactPercent < -3) {
    warnings.push(`Du bekommst etwa ${Math.abs(quote.impactPercent).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % weniger Wert, als du gibst.`);
  }
  if (!chainInfo(tokenOut.chainId)) warnings.push(`${toChain} ist in der App nicht eingerichtet: das Guthaben dort zeigt die App nicht an (die Adresse ist dieselbe).`);
  return { lines, warnings };
}

/** Whole tokens for an input field. */
export function plainAmount(value: bigint, decimals: number): string {
  return formatUnits(value, decimals);
}

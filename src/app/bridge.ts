// Sending money to another chain (or another token) with Relay from the app's wallet: works out the quote after
// checking the balance, sends the approval and the deposit under the chain's send lock, and follows the transfer
// until it arrived. Nothing is sent before the user confirmed the quote.
import { Contract, formatUnits, getAddress, isAddress, parseUnits } from 'ethers';
import { ERC20_ABI } from '../abis.ts';
import { chainInfo, chainLabel } from '../chains.ts';
import { isSolanaAddress } from '../solana/base.ts';
import { NATIVE_SOL } from '../solana/programs.ts';
import { sleep } from '../timers.ts';
import { silence } from './chain-error.ts';
import { money } from './dom.ts';
import { type BridgeQuote, type BridgeStatus, NATIVE, RelayClient, RelayError, type RelayToken, SOLANA_CHAIN_ID, isFinal } from './relay.ts';
import type { SolanaTrader } from './solana-swap.ts';
import type { SolanaWallet } from './solana-wallet.ts';
import { sendAndWait } from './tx.ts';
import { type WalletHome, formatAmount, mostText } from './wallet-home.ts';

export class BridgeError extends Error {}

/** Rough gas of an approval and a deposit, for the balance check. */
const GAS_RESERVE = 400_000n;
/** A quote older than this is asked for again before it is sent. */
export const QUOTE_MAX_AGE_MS = 45_000;
/** SOL kept for the fee and new token accounts when bridging from Solana. */
const SOL_RESERVE = 10_000_000n;

/** The app's Solana wallet, if one is set up (Solana card on the overview). */
export interface SolanaSide {
  address: string;
  wallet: SolanaWallet;
  trader: SolanaTrader;
}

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
  /** The money goes to somebody else. */
  otherRecipient: boolean;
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
    private readonly solana: () => SolanaSide | undefined = () => undefined,
  ) {}

  /** Before a bot sends money on its own (see RelayClient.checkCalm). */
  checkCalm(fromChainId: string, toChainId: string): Promise<void> {
    return this.relay.checkCalm(fromChainId, toChainId);
  }

  /** The Solana wallet, if the app has one. */
  get solanaSide(): SolanaSide | undefined {
    return this.solana();
  }

  /** The address of the app's wallet on the EVM chains, once it is set up. */
  get evmAddress(): string | undefined {
    return this.wallet.engineAddress();
  }

  /** Lamports and the amount of a token in the Solana wallet. */
  private async solanaBalance(token: RelayToken): Promise<{ lamports: bigint; amount: bigint } | undefined> {
    const side = this.solana();
    if (!side) return undefined;
    const balances = side.wallet.known && Date.now() - side.wallet.known.updatedAt < 30_000 ? side.wallet.known : await side.wallet.balances();
    const lamports = balances.holdings.find((holding) => holding.mint === NATIVE_SOL)?.amount ?? 0n;
    const amount = token.address === NATIVE_SOL ? lamports : (balances.holdings.find((holding) => holding.mint === token.address)?.amount ?? 0n);
    return { lamports, amount };
  }

  /** Balance of a token in this wallet on a chain the app can read (undefined: no RPC there). */
  async balance(token: RelayToken): Promise<bigint | undefined> {
    if (token.chainId === SOLANA_CHAIN_ID) return (await this.solanaBalance(token))?.amount;
    if (!chainInfo(token.chainId)) return undefined;
    const me = this.wallet.requireEngine().address;
    const provider = this.wallet.provider(token.chainId);
    if (token.address === NATIVE) return provider.getBalance(me);
    return (await new Contract(token.address, ERC20_ABI, provider).balanceOf(me)) as bigint;
  }

  /** Most of a token that can be bridged: the balance, for the gas coin minus the gas of the deposit. */
  async max(token: RelayToken): Promise<bigint> {
    const balance = (await this.balance(token)) ?? 0n;
    if (token.chainId === SOLANA_CHAIN_ID) {
      if (token.address !== NATIVE_SOL) return balance;
      return balance > SOL_RESERVE ? balance - SOL_RESERVE : 0n;
    }
    if (token.address !== NATIVE) return balance;
    const { maxFee } = await this.wallet.fees(this.wallet.provider(token.chainId));
    const reserve = GAS_RESERVE * maxFee * 2n;
    return balance > reserve ? balance - reserve : 0n;
  }

  /** Checks the input and the balance, then asks Relay: nothing is sent. */
  async prepare(input: BridgeInput): Promise<BridgePlan> {
    const engine = this.wallet.requireEngine();
    const { from, to } = input;
    const fromSolana = from.chainId === SOLANA_CHAIN_ID;
    const toSolana = to.chainId === SOLANA_CHAIN_ID;
    const side = this.solana();
    if (fromSolana ? !side : !chainInfo(from.chainId)) {
      throw new BridgeError(
        fromSolana ? 'Von Solana sendet die App erst mit einer Solana-Wallet (Übersicht → Solana-Wallet einrichten).' : `Von ${chainName(from.chainId)} kann die App nicht senden (kein Netzwerk eingerichtet).`,
      );
    }
    if (from.chainId === to.chainId && from.address === to.address) throw new BridgeError('Start und Ziel sind gleich.');
    let amount: bigint;
    try {
      amount = parseUnits(input.amount.trim().replace(/\s/g, '').replace(',', '.'), from.decimals);
    } catch {
      throw new BridgeError(`Der Betrag ist keine Zahl mit höchstens ${from.decimals} Nachkommastellen.`);
    }
    if (amount <= 0n) throw new BridgeError('Der Betrag muss größer als 0 sein.');
    const recipientText = (input.recipient ?? '').trim();
    let recipient: string;
    if (toSolana) {
      if (recipientText && !isSolanaAddress(recipientText)) throw new BridgeError('Die Empfänger-Adresse ist keine Solana-Adresse.');
      const own = recipientText || side?.address;
      if (!own) throw new BridgeError('Ziel Solana: Richte zuerst die Solana-Wallet ein (Übersicht) oder trag eine Solana-Adresse als Empfänger ein.');
      recipient = own;
    } else {
      if (recipientText && !isAddress(recipientText)) throw new BridgeError('Die Empfänger-Adresse ist keine gültige Adresse (0x…).');
      recipient = recipientText ? getAddress(recipientText.toLowerCase()) : engine.address;
    }
    const ownRecipient = recipient === (toSolana ? side?.address : engine.address);
    if (fromSolana) return this.prepareFromSolana(input, side!, amount, recipient, ownRecipient);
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
      throw new BridgeError(error instanceof RelayError ? error.message : String((error as Error).message ?? error), silence(error));
    }
    return { quote, input, at: Date.now(), otherRecipient: !ownRecipient, ...describe(quote, !ownRecipient, mostText(gasCost * 2n, gasSymbol, true)) };
  }

  private async prepareFromSolana(input: BridgeInput, side: SolanaSide, amount: bigint, recipient: string, ownRecipient: boolean): Promise<BridgePlan> {
    const { from, to } = input;
    const held = await this.solanaBalance(from);
    if (!held) throw new BridgeError('Die Solana-Wallet ist nicht lesbar.');
    if (from.address === NATIVE_SOL) {
      if (amount + SOL_RESERVE > held.lamports) throw new BridgeError(`So viel SOL hat die Wallet nicht, mit Gebühren (${formatAmount(held.lamports, 9)} SOL).`);
    } else {
      if (amount > held.amount) throw new BridgeError(`So viel ${from.symbol} hat die Solana-Wallet nicht (${formatAmount(held.amount, from.decimals)}).`);
      if (held.lamports < SOL_RESERVE / 2n) throw new BridgeError('Zu wenig SOL für die Gebühr auf Solana.');
    }
    let quote: BridgeQuote;
    try {
      quote = await this.relay.quote({
        user: side.address,
        recipient,
        fromChainId: from.chainId,
        toChainId: to.chainId,
        fromToken: from.address,
        toToken: to.address,
        amount,
        slippagePercent: input.slippagePercent,
      });
    } catch (error) {
      throw new BridgeError(error instanceof RelayError ? error.message : String((error as Error).message ?? error), silence(error));
    }
    return { quote, input, at: Date.now(), otherRecipient: !ownRecipient, ...describe(quote, !ownRecipient, 'meist unter 0,001 SOL (ein neues Konto bei Relay einmalig etwas mehr)') };
  }

  /** Sends the approval (if one is needed) and the deposit, one after the other, inside the send lock. `out` hears of each version of the deposit before it goes out. */
  async execute(plan: BridgePlan, progress: (text: string) => void, out?: (deposit: { hash: string; nonce?: number; validUntil?: number }) => void): Promise<BridgeResult> {
    const { quote } = plan;
    if (quote.solana) {
      const side = this.solana();
      if (!side || side.address !== quote.request.user) throw new BridgeError('Die Solana-Wallet hat sich geändert. Bitte neu berechnen.');
      progress(`An Relay senden (${formatAmount(quote.amountIn, quote.tokenIn.decimals)} ${quote.tokenIn.symbol}) …`);
      const signature = await side.trader.sendRelayStep(quote.solana, { mint: quote.request.fromToken, amount: quote.amountIn }, progress, (tx) => out?.({ hash: tx.signature, validUntil: tx.lastValidBlockHeight }));
      return { hashes: [signature], depositHash: signature };
    }
    const engine = this.wallet.requireEngine();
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
        const receipt = await sendAndWait(this.wallet, chainId, { to: tx.to, data: tx.data, value: tx.value }, fail, undefined, undefined, {
          signed: (hash, nonce) => {
            if (!tx.approve) out?.({ hash, nonce });
          },
        });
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
      await sleep(wait);
      wait = Math.min(wait + 1000, 10_000);
    }
    return last;
  }
}

/** Name of a chain: the app's, or Relay's, or the id. */
export function chainName(chainId: string, relayName?: string): string {
  if (chainId === SOLANA_CHAIN_ID) return 'Solana';
  return chainInfo(chainId) ? chainLabel(chainId) : (relayName ?? `Chain ${chainId}`);
}

/** "7xKX…abcd" for a Solana address, "0x1234…abcd" for an EVM one. */
export function shortDestination(address: string): string {
  return address.startsWith('0x') ? `${address.slice(0, 6)}…${address.slice(-4)}` : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export interface DestinationNote {
  text: string;
  /** Not the app's own wallet, or no wallet there yet. */
  warn: boolean;
  /** Another receiver was typed. */
  other?: boolean;
}

/**
 * Where the money goes, shown under "Nach" before a quote is asked for. Solana has its own address (another key,
 * base58), so a transfer between the EVM chains and Solana names the wallet it arrives in; between EVM chains the
 * address stays the same and nothing is shown unless another recipient is typed.
 */
export function destinationNote(input: { fromChain: string; toChain: string; recipient: string; evmAddress?: string; solanaAddress?: string }): DestinationNote | undefined {
  const toSolana = input.toChain === SOLANA_CHAIN_ID;
  const crossing = toSolana !== (input.fromChain === SOLANA_CHAIN_ID);
  const typed = input.recipient.trim();
  const own = toSolana ? input.solanaAddress : input.evmAddress;
  if (typed) {
    const valid = toSolana ? isSolanaAddress(typed) : isAddress(typed);
    if (!valid) return undefined;
    const same = toSolana ? typed === own : own !== undefined && typed.toLowerCase() === own.toLowerCase();
    if (!same) return { text: `Geht an ${shortDestination(typed)}, nicht an deine Wallet.`, warn: true, other: true };
  }
  if (!crossing) return undefined;
  if (toSolana) {
    if (!own) return { text: 'Keine Solana-Wallet in der App: auf der Übersicht einrichten oder unter „Empfänger und Slippage“ eine Solana-Adresse eintragen.', warn: true };
    return { text: `Geht an deine Solana-Wallet ${shortDestination(own)} (Solana hat eine eigene Adresse).`, warn: false };
  }
  if (!own) return undefined;
  return { text: `Geht an deine Wallet ${shortDestination(own)} (dieselbe Adresse auf allen EVM-Chains).`, warn: false };
}

/** One of the fees of an offer, in its token and in money. */
export const feeLine = ({ label, amount, symbol, usd }: BridgeQuote['fees'][number]): string =>
  `${label}: ${Number(amount).toLocaleString('de-DE', { maximumSignificantDigits: 4 })} ${symbol}${usd === undefined ? '' : ` (${money(usd)})`}`;

/** What the bridge will do, in the lines before the confirmation. */
export function describe(quote: BridgeQuote, otherRecipient: boolean, gasText: string): { lines: string[]; warnings: string[] } {
  const { tokenIn, tokenOut } = quote;
  const fromChain = chainName(tokenIn.chainId);
  const toChain = chainName(tokenOut.chainId);
  const usd = (value?: number) => (value === undefined ? '' : ` (≈ ${money(value)})`);
  const lines = [
    `${formatAmount(quote.amountIn, tokenIn.decimals)} ${tokenIn.symbol} auf ${fromChain}${usd(quote.usdIn)}`,
    `→ etwa ${formatAmount(quote.amountOut, tokenOut.decimals)} ${tokenOut.symbol} auf ${toChain}${usd(quote.usdOut)}`,
    `Mindestens ${formatAmount(quote.minOut, tokenOut.decimals)} ${tokenOut.symbol}, sonst erstattet Relay zurück`,
  ];
  if (quote.seconds !== undefined) lines.push(`Dauer: etwa ${quote.seconds < 60 ? `${Math.max(1, Math.round(quote.seconds))} s` : `${Math.round(quote.seconds / 60)} min`}`);
  const feeUsd = quote.fees.find((fee) => fee.label.startsWith('Relay'))?.usd;
  if (feeUsd !== undefined) lines.push(`Relay-Gebühr: ${money(feeUsd)}`);
  // between the EVM chains and Solana the address changes: name the wallet that receives (in full, to compare)
  if (!otherRecipient && (tokenIn.chainId === SOLANA_CHAIN_ID) !== (tokenOut.chainId === SOLANA_CHAIN_ID)) {
    lines.push(`An: deine ${tokenOut.chainId === SOLANA_CHAIN_ID ? 'Solana-Wallet' : 'Wallet'} ${quote.request.recipient}`);
  }
  lines.push(`${quote.solana ? 'Gebühr' : 'Gas'}: ${gasText}`);
  lines.push(
    quote.solana
      ? 'Eine Transaktion auf Solana (vor dem Senden simuliert: es geht nicht mehr als der Betrag ab)'
      : `${quote.txs.length === 1 ? 'Eine Transaktion' : `${quote.txs.length} Transaktionen`} (${quote.txs.map((tx) => (tx.approve ? 'Freigabe' : 'Einzahlung')).join(', ')})`,
  );
  const warnings: string[] = [];
  if (otherRecipient) warnings.push(`Das Geld geht an ${quote.request.recipient}, nicht an diese Wallet.`);
  if (quote.impactPercent !== undefined && quote.impactPercent < -3) {
    warnings.push(`Du bekommst etwa ${Math.abs(quote.impactPercent).toLocaleString('de-DE', { maximumFractionDigits: 1 })} % weniger Wert, als du gibst.`);
  }
  if (!chainInfo(tokenOut.chainId) && tokenOut.chainId !== SOLANA_CHAIN_ID) {
    warnings.push(`${toChain} ist in der App nicht eingerichtet: das Guthaben dort zeigt die App nicht an (die Adresse ist dieselbe).`);
  }
  return { lines, warnings };
}

/** Whole tokens for an input field: with a comma, or "4.461" would be read as a thousand or asked about. */
export function plainAmount(value: bigint, decimals: number): string {
  return formatUnits(value, decimals).replace(/\.0$/, '').replace('.', ',');
}

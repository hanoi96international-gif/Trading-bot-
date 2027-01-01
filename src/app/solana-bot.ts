// The Solana wallet for the savings plan and the price orders (bot-runner.ts): what it holds, prices from Jupiter, swaps
// over the best of Jupiter, Raydium and Relay (solana-swap.ts, checked and simulated like every swap on Solana). A
// swap is found again by its signature if the app ends while it runs.
import { NATIVE as NATIVE_TOKEN } from '../bots.ts';
import { silentCause } from '../no-connection.ts';
import type { SolLend } from '../solana/lending.ts';
import { NATIVE_SOL, SOLANA_DOLLARS, SOL_DECIMALS, WSOL_MINT } from '../solana/programs.ts';
import type { SolanaPositions } from './solana-positions.ts';
import { OWN_SIGNATURE, SOURCE_NAMES, type SolanaSwapPlan, type SolanaTrader } from './solana-swap.ts';
import type { SolanaHolding, SolanaWallet } from './solana-wallet.ts';

/** SOL that always stays in the wallet: fees, and the rent of token accounts and of the positions' bot. */
const SOL_KEPT = 30_000_000n;
/** A swap needs this much SOL at least: its fee and the rent of the account of a new token (0.002 SOL). */
const SOL_FOR_SWAP = 4_000_000n;
/** Buying SOL needs less: the fee, and the rent of the account the SOL passes through (paid back at once). */
const SOL_TO_BUY_SOL = 2_300_000n;

/** Something the wallet lacks: the bot waits, it is no failure. */
export class SolanaShort extends Error {}

export interface SolanaBotToken {
  mint: string;
  symbol: string;
  decimals: number;
  /** Shown amount = amount × this (xStocks); prices are per shown token. */
  multiplier: number;
  /** What the token keeps of every transfer, in hundredths of a percent (Token-2022). */
  transferFeeBps?: number;
}

/** A swap that was signed: its signature tells later whether it went through. */
export interface SolanaSigned {
  signature: string;
  lastValidBlockHeight: number;
  received: bigint;
}

export class SolanaBotWallet {
  private readonly known = new Map<string, SolanaBotToken>();

  constructor(
    /** The wallet and its trader; undefined without a Solana key in the app. */
    private readonly open: () => { wallet: SolanaWallet; trader: SolanaTrader } | undefined,
    private readonly positions: Pick<SolanaPositions, 'reserved' | 'working'>,
  ) {}

  get ready(): boolean {
    return this.open() !== undefined;
  }

  /** A position's bot is in the middle of its transactions: other bots wait. */
  get busy(): boolean {
    return this.positions.working();
  }

  private need(): { wallet: SolanaWallet; trader: SolanaTrader } {
    const opened = this.open();
    if (!opened) throw new SolanaShort('In der App ist keine Solana-Wallet eingerichtet.');
    return opened;
  }

  async token(token: string): Promise<SolanaBotToken> {
    if (token === NATIVE_TOKEN) return { mint: NATIVE_SOL, symbol: 'SOL', decimals: SOL_DECIMALS, multiplier: 1 };
    const kept = this.known.get(token);
    if (kept) return kept;
    const { wallet } = this.need();
    const [mint, infos] = await Promise.all([wallet.rpc.mintInfo(token), wallet.tokens.info([token])]);
    if (!mint) throw new Error(`${token.slice(0, 6)}… ist auf Solana kein Token.`);
    const meta = { mint: token, symbol: infos.get(token)?.symbol ?? `${token.slice(0, 4)}…`, decimals: mint.decimals, multiplier: mint.uiMultiplier ?? 1, ...(mint.transferFeeBps ? { transferFeeBps: mint.transferFeeBps } : {}) };
    // the factor of a scaled token changes with its dividends: read again after a start of the app; a transfer fee can
    // change any day: read each time
    if (infos.has(token) && !mint.transferFeeBps) this.known.set(token, meta);
    return meta;
  }

  /** Dollars per shown token, at most `maxAgeMs` old. */
  async usd(token: string, maxAgeMs?: number): Promise<number | undefined> {
    const mint = token === NATIVE_TOKEN ? WSOL_MINT : token;
    const info = (await this.need().wallet.tokens.info([mint], maxAgeMs)).get(mint);
    // Jupiter is out: no price is no failure of the bot, it asks again soon
    if (info && (info.rescued || (info.usdPrice === undefined && info.lastUsd !== undefined))) throw new Error('Jupiter antwortet gerade nicht.', silentCause());
    return info?.usdPrice;
  }

  private async holding(token: string): Promise<{ holding: SolanaHolding | undefined; sol: bigint }> {
    const { holdings } = await this.need().wallet.balances();
    const mint = token === NATIVE_TOKEN ? NATIVE_SOL : token;
    return { holding: holdings.find((entry) => entry.mint === mint), sol: holdings.find((entry) => entry.mint === NATIVE_SOL)?.amount ?? 0n };
  }

  /** All of a token in the wallet, raw. */
  async balance(token: string): Promise<bigint> {
    return (await this.holding(token)).holding?.amount ?? 0n;
  }

  /** Interest on dollars at Jupiter Lend, the best first. */
  async lend(): Promise<SolLend[]> {
    return this.need().wallet.tokens.lend(SOLANA_DOLLARS);
  }

  /** The dollar tokens in the wallet (mints). */
  async dollars(): Promise<string[]> {
    const { holdings } = await this.need().wallet.balances();
    return holdings.filter((holding) => SOLANA_DOLLARS.has(holding.mint) && holding.amount > 0n).map((holding) => holding.mint);
  }

  /** What a bot may use: the balance less what the positions' bot keeps, for SOL also less the reserve for fees. */
  async free(token: string): Promise<bigint> {
    const { holding } = await this.holding(token);
    if (!holding) return 0n;
    const kept = this.positions.reserved(token === NATIVE_TOKEN ? WSOL_MINT : token) + (token === NATIVE_TOKEN ? SOL_KEPT : 0n);
    return holding.amount > kept ? holding.amount - kept : 0n;
  }

  async plan(tokenIn: string, tokenOut: string, amount: bigint, slippagePercent: number): Promise<SolanaSwapPlan> {
    const { holding, sol } = await this.holding(tokenIn);
    if (!holding || holding.amount < amount) throw new SolanaShort('So viel hat die Solana-Wallet nicht.');
    const needed = tokenOut === NATIVE_TOKEN ? SOL_TO_BUY_SOL : SOL_FOR_SWAP;
    if (sol < needed + (tokenIn === NATIVE_TOKEN ? amount : 0n)) {
      throw new SolanaShort(
        tokenOut === NATIVE_TOKEN
          ? 'Zu wenig SOL auf Solana, um noch welches zu kaufen (etwa 0,0023 SOL braucht der Tausch selbst): bitte SOL ins Wallet schicken.'
          : 'Zu wenig SOL für die Gebühren auf Solana (etwa 0,004 SOL müssen da sein).',
      );
    }
    return this.need().trader.prepare(holding, tokenOut === NATIVE_TOKEN ? NATIVE_SOL : tokenOut, amount, Math.round(slippagePercent * 100), { traders: true });
  }

  /** What a swap would bring now, whatever the wallet holds: nothing is sent. */
  async probe(tokenIn: string, tokenOut: string, amount: bigint, slippagePercent: number): Promise<SolanaSwapPlan> {
    const paid = await this.token(tokenIn);
    const uiAmount = (Number(amount) / 10 ** paid.decimals) * paid.multiplier;
    const holding: SolanaHolding = { mint: paid.mint, symbol: paid.symbol, decimals: paid.decimals, amount, uiAmount, accounts: [], verified: true };
    return this.need().trader.prepare(holding, tokenOut === NATIVE_TOKEN ? NATIVE_SOL : tokenOut, amount, Math.round(slippagePercent * 100), { traders: true });
  }

  /** Sends the swap; `signed` is called just before it goes out. */
  async swap(plan: SolanaSwapPlan, progress: (text: string) => void, signed: (sent: SolanaSigned) => void): Promise<{ signature: string; received: bigint; way: string }> {
    const result = await this.need().trader.swap(plan, progress, signed);
    return { signature: result.signature, received: result.received, way: SOURCE_NAMES[result.source] };
  }

  /** Whether a node of Solana answers (to tell a failure from a phone without network). */
  async reachable(): Promise<boolean> {
    try {
      await this.need().wallet.rpc.blockHeight();
      return true;
    } catch (error) {
      return error instanceof SolanaShort;
    }
  }

  /** What became of a signed swap: through, failed or expired (nothing moved), or still open. */
  async outcome(sent: { signature: string; lastValidBlockHeight: number }): Promise<'done' | 'nothing' | 'open'> {
    const { wallet, trader } = this.need();
    const { rpc } = wallet;
    // the height first: a transaction not found after its last block will not come any more
    const height = await rpc.blockHeight();
    if (sent.signature.startsWith(OWN_SIGNATURE)) {
      // a trader's trade: its id is the trader's signature, so it is found by the wallet's own
      const found = await trader.find(sent.signature);
      if (found) {
        sent.signature = found.signature;
        return found.err ? 'nothing' : 'done';
      }
      return height > sent.lastValidBlockHeight + 30 ? 'nothing' : 'open';
    }
    const status = await rpc.status(sent.signature);
    if (status?.err) return 'nothing';
    if (status?.confirmed) return 'done';
    if (status) return 'open';
    // nodes forget a status after a few minutes, the transaction itself stays
    const landed = await rpc.landed(sent.signature);
    if (landed) return landed.err ? 'nothing' : 'done';
    return height > sent.lastValidBlockHeight + 30 ? 'nothing' : 'open';
  }
}

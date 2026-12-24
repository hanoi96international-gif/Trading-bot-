// The Solana wallet of the app: balances (SOL and all tokens, also Token-2022 such as xStocks), names, logos and
// prices from Jupiter, sending SOL and tokens. The key stays in this object; nothing leaves the phone but the signed
// transaction.
import { formatUnits, parseUnits } from 'ethers';
import { isOnCurve, isSolanaAddress, publicKeyBytes } from '../solana/base.ts';
import { SolanaGuardError, checkMessage, checkSimulation, messageFee } from '../solana/guard.ts';
import { type SolanaKeypair, signBytes } from '../solana/keys.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  NATIVE_SOL,
  SOL_DECIMALS,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_ACCOUNT_RENT,
  TOKEN_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  setComputeUnitPrice,
  transferChecked,
  transferSol,
} from '../solana/programs.ts';
import { type SolLend, parseLend } from '../solana/lending.ts';
import { type SolanaRpc, type TokenHolding, sendAndConfirm } from '../solana/rpc.ts';
import {
  type Instruction,
  type LookupTable,
  type ParsedMessage,
  addSignature,
  compileLegacyMessage,
  parseLookupTable,
  parseMessage,
  parseTransaction,
  serializeTransaction,
  signTransaction,
  unsignedTransaction,
  writableAccounts,
} from '../solana/tx.ts';
import type { Requester } from './relay.ts';

export const JUPITER_API = 'https://lite-api.jup.ag';
const TIMEOUT_MS = 20_000;
const INFO_TTL_MS = 5 * 60_000;
/** Priority of the app's own transfers: 100.000 micro-lamports × 60.000 units = 0,000006 SOL. */
const TRANSFER_UNIT_PRICE = 100_000n;
const TRANSFER_UNITS = 60_000;

export class SolanaWalletError extends Error {}

export interface SolanaTokenInfo {
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  program: string;
  logoUrl?: string;
  usdPrice?: number;
  /** Jupiter checked the token (fakes with real names are common). */
  verified: boolean;
  liquidityUsd?: number;
}

export interface SolanaHolding {
  /** Mint, or NATIVE_SOL for SOL itself. */
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  /** Raw amount over all token accounts of this mint. */
  amount: bigint;
  /** Amount for people (Token-2022 with a scaled amount already applied). */
  uiAmount: number;
  usd?: number;
  logoUrl?: string;
  program?: string;
  /** Token accounts, the fullest first. */
  accounts: { address: string; amount: bigint }[];
  verified: boolean;
}

export interface SolanaBalances {
  address: string;
  /** SOL first, then the most valuable. */
  holdings: SolanaHolding[];
  totalUsd: number;
  updatedAt: number;
}

export interface SolanaSendPlan {
  mint: string;
  symbol: string;
  to: string;
  amount: bigint;
  decimals: number;
  /** Amount as shown (scaled tokens included). */
  uiAmount: number;
  usd?: number;
  /** Fee and, for a token, the account the receiver gets (rent), in lamports. */
  costLamports: bigint;
  createsAccount: boolean;
  /** The address is not a normal wallet (a program address, e.g. a multisig vault). */
  offCurve: boolean;
  instructions: Instruction[];
}

/** Jupiter's token list entries (tokens/v2): name, logo, price, checked or not. */
export function parseJupiterTokens(json: unknown): SolanaTokenInfo[] {
  if (!Array.isArray(json)) return [];
  const out: SolanaTokenInfo[] = [];
  for (const entry of json as Record<string, unknown>[]) {
    const mint = typeof entry.id === 'string' ? entry.id : undefined;
    const decimals = Number(entry.decimals);
    if (!mint || !Number.isInteger(decimals) || decimals < 0 || decimals > 30) continue;
    const price = Number(entry.usdPrice);
    const liquidity = Number(entry.liquidity);
    out.push({
      mint,
      symbol: typeof entry.symbol === 'string' && entry.symbol ? entry.symbol.slice(0, 20) : mint.slice(0, 4),
      name: typeof entry.name === 'string' ? entry.name.slice(0, 60) : undefined,
      decimals,
      program: entry.tokenProgram === TOKEN_2022_PROGRAM ? TOKEN_2022_PROGRAM : TOKEN_PROGRAM,
      logoUrl: typeof entry.icon === 'string' && entry.icon.startsWith('https://') ? entry.icon : undefined,
      usdPrice: Number.isFinite(price) && price > 0 ? price : undefined,
      verified: entry.isVerified === true,
      liquidityUsd: Number.isFinite(liquidity) ? liquidity : undefined,
    });
  }
  return out;
}

/** Token accounts in Jupiter's answer of /ultra/v1/holdings (only those of the two token programs). */
export function parseJupiterHoldings(json: unknown): TokenHolding[] {
  const tokens = (json as { tokens?: unknown } | null)?.tokens;
  if (!tokens || typeof tokens !== 'object') throw new SolanaWalletError('Unerwartete Antwort von Jupiter (Guthaben).');
  const out: TokenHolding[] = [];
  for (const [mint, list] of Object.entries(tokens as Record<string, unknown>)) {
    if (!isSolanaAddress(mint) || !Array.isArray(list)) continue;
    for (const entry of list as Record<string, unknown>[]) {
      const program = entry.programId;
      if (program !== TOKEN_PROGRAM && program !== TOKEN_2022_PROGRAM) continue;
      if (typeof entry.account !== 'string' || !isSolanaAddress(entry.account)) continue;
      if (typeof entry.amount !== 'string' || !/^\d+$/.test(entry.amount)) continue;
      const decimals = Number(entry.decimals);
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) continue;
      const ui = typeof entry.uiAmountString === 'string' ? entry.uiAmountString : String(entry.uiAmount ?? '0');
      out.push({ account: entry.account, mint, program, amount: BigInt(entry.amount), decimals, uiAmount: ui });
    }
  }
  return out;
}

/** Names, logos and prices of Solana tokens from Jupiter (keyless), cached a few minutes. */
export class SolanaTokens {
  private readonly cache = new Map<string, { at: number; info: SolanaTokenInfo | null }>();
  private readonly pending = new Map<string, Promise<void>>();

  constructor(private readonly requester: Requester | undefined) {}

  /** What is already known of a mint (no request): for logos while a list is drawn. */
  known(mint: string): SolanaTokenInfo | undefined {
    return this.cache.get(mint)?.info ?? undefined;
  }

  get available(): boolean {
    return this.requester !== undefined;
  }

  /**
   * The token accounts of a wallet from Jupiter: the way when no RPC node serves getTokenAccountsByOwner (publicnode
   * wants a token for it, the official node refuses requests from a browser).
   */
  async holdings(owner: string): Promise<TokenHolding[]> {
    const json = (await this.get(`/ultra/v1/holdings/${owner}`)) as { tokens?: Record<string, unknown> };
    return parseJupiterHoldings(json);
  }

  /** Interest on dollars at Jupiter Lend, the best first (src/solana/lending.ts). */
  async lend(assets: ReadonlySet<string>): Promise<SolLend[]> {
    return parseLend(await this.get('/lend/v1/earn/tokens'), assets);
  }

  private async get(path: string): Promise<unknown> {
    if (!this.requester) throw new SolanaWalletError('Diese App-Version kann Jupiter nicht fragen. Bitte die App aktualisieren.');
    const response = await this.requester({ method: 'GET', url: `${JUPITER_API}${path}` }, TIMEOUT_MS);
    if (response.status !== 200) throw new SolanaWalletError(`Jupiter antwortet mit HTTP ${response.status}.`);
    return JSON.parse(response.body) as unknown;
  }

  /**
   * Info of the mints (those Jupiter does not know are missing in the map). A mint already asked for waits for that
   * answer (Jupiter allows only a few calls in a row without a key).
   */
  async info(mints: string[], maxAgeMs = INFO_TTL_MS): Promise<Map<string, SolanaTokenInfo>> {
    const now = Date.now();
    const unique = [...new Set(mints)];
    const waits = new Set<Promise<void>>();
    const ask: string[] = [];
    for (const mint of unique) {
      const known = this.cache.get(mint);
      if (known && now - known.at <= maxAgeMs) continue;
      const pending = this.pending.get(mint);
      if (pending) waits.add(pending);
      else ask.push(mint);
    }
    for (let i = 0; i < ask.length; i += 100) {
      const part = ask.slice(i, i + 100);
      const job = (async () => {
        const found = new Map(parseJupiterTokens(await this.get(`/tokens/v2/search?query=${part.join(',')}`)).map((info) => [info.mint, info]));
        for (const mint of part) this.cache.set(mint, { at: Date.now(), info: found.get(mint) ?? null });
      })();
      const done = job.finally(() => {
        for (const mint of part) if (this.pending.get(mint) === done) this.pending.delete(mint);
      });
      for (const mint of part) this.pending.set(mint, done);
      waits.add(done);
    }
    await Promise.all(waits);
    const out = new Map<string, SolanaTokenInfo>();
    for (const mint of unique) {
      const info = this.cache.get(mint)?.info;
      if (info) out.set(mint, info);
    }
    return out;
  }

  /** Tokens matching a name, symbol or mint (checked ones first). */
  async search(term: string): Promise<SolanaTokenInfo[]> {
    const found = parseJupiterTokens(await this.get(`/tokens/v2/search?query=${encodeURIComponent(term.trim())}`));
    for (const info of found) this.cache.set(info.mint, { at: Date.now(), info });
    return found.sort((a, b) => Number(b.verified) - Number(a.verified) || (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
  }
}

/** Amount typed by the user in raw units; scaled tokens (xStocks) by the ratio of raw to shown amount. */
export function rawAmount(text: string, holding: Pick<SolanaHolding, 'decimals' | 'amount' | 'uiAmount'>): bigint {
  let typed: bigint;
  try {
    typed = parseUnits(text.trim().replace(/\s/g, '').replace(',', '.'), holding.decimals);
  } catch {
    throw new SolanaWalletError(`Der Betrag ist keine Zahl mit höchstens ${holding.decimals} Nachkommastellen.`);
  }
  if (typed <= 0n) throw new SolanaWalletError('Der Betrag muss größer als 0 sein.');
  if (holding.amount <= 0n || !(holding.uiAmount > 0)) return typed;
  const shown = parseUnits(holding.uiAmount.toFixed(holding.decimals), holding.decimals);
  const plain = holding.amount;
  // within the rounding of a float: no scaling
  if (shown === 0n || Math.abs(Number(shown) / Number(plain) - 1) < 1e-9) return typed;
  return (typed * plain) / shown;
}

export function formatSol(lamports: bigint): string {
  return Number(formatUnits(lamports, SOL_DECIMALS)).toLocaleString('de-DE', { maximumFractionDigits: 6 });
}

export class SolanaWallet {
  private last?: SolanaBalances;

  constructor(
    readonly rpc: SolanaRpc,
    readonly tokens: SolanaTokens,
    private readonly pair: SolanaKeypair,
  ) {}

  get address(): string {
    return this.pair.address;
  }

  /** Last balances read (for the send dialog). */
  get known(): SolanaBalances | undefined {
    return this.last;
  }

  /**
   * All token accounts of the wallet: from the node, else from Jupiter's list (publicnode wants a token for
   * getTokenAccountsByOwner, the official node refuses browsers; the amounts are checked again by every simulation).
   */
  tokenAccounts(): Promise<TokenHolding[]> {
    return this.rpc
      .tokenHoldings(this.address)
      .catch((error: unknown) => (this.tokens.available ? this.tokens.holdings(this.address) : Promise.reject(error)));
  }

  async balances(): Promise<SolanaBalances> {
    const [lamports, accounts] = await Promise.all([this.rpc.balance(this.address), this.tokenAccounts()]);
    const byMint = new Map<string, SolanaHolding>();
    for (const account of accounts) {
      const held = byMint.get(account.mint);
      const ui = Number(account.uiAmount);
      if (held) {
        held.amount += account.amount;
        held.uiAmount += ui;
        held.accounts.push({ address: account.account, amount: account.amount });
      } else {
        byMint.set(account.mint, {
          mint: account.mint,
          symbol: account.mint.slice(0, 4),
          decimals: account.decimals,
          amount: account.amount,
          uiAmount: ui,
          program: account.program,
          accounts: [{ address: account.account, amount: account.amount }],
          verified: false,
        });
      }
    }
    let infos = new Map<string, SolanaTokenInfo>();
    try {
      infos = await this.tokens.info([WSOL_MINT, ...byMint.keys()]);
    } catch {
      // without Jupiter: amounts without names and prices
    }
    const sol: SolanaHolding = {
      mint: NATIVE_SOL,
      symbol: 'SOL',
      name: 'Solana',
      decimals: SOL_DECIMALS,
      amount: lamports,
      uiAmount: Number(formatUnits(lamports, SOL_DECIMALS)),
      logoUrl: infos.get(WSOL_MINT)?.logoUrl,
      accounts: [{ address: this.address, amount: lamports }],
      verified: true,
    };
    const solPrice = infos.get(WSOL_MINT)?.usdPrice;
    if (solPrice !== undefined) sol.usd = sol.uiAmount * solPrice;
    const tokens = [...byMint.values()].filter((holding) => holding.amount > 0n);
    for (const holding of tokens) {
      holding.accounts.sort((a, b) => (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1));
      const info = infos.get(holding.mint);
      if (!info) continue;
      holding.symbol = info.symbol;
      holding.name = info.name;
      holding.logoUrl = info.logoUrl;
      holding.verified = info.verified;
      if (info.usdPrice !== undefined) holding.usd = holding.uiAmount * info.usdPrice;
    }
    tokens.sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || a.symbol.localeCompare(b.symbol));
    const holdings = [sol, ...tokens];
    this.last = {
      address: this.address,
      holdings,
      totalUsd: holdings.reduce((sum, holding) => sum + (holding.usd ?? 0), 0),
      updatedAt: Date.now(),
    };
    return this.last;
  }

  /** Checks a transfer and simulates it; nothing is signed yet. */
  async prepareSend(request: { mint: string; to: string; amount: string }): Promise<SolanaSendPlan> {
    let to: string;
    try {
      publicKeyBytes(request.to);
      to = request.to.trim();
    } catch {
      throw new SolanaWalletError('Das ist keine Solana-Adresse (Base58, 32 bis 44 Zeichen).');
    }
    if (to === this.address) throw new SolanaWalletError('Das ist die eigene Adresse.');
    const balances = this.last ?? (await this.balances());
    const holding = balances.holdings.find((entry) => entry.mint === request.mint);
    if (!holding || holding.amount <= 0n) throw new SolanaWalletError('Davon hat die Wallet nichts.');
    const amount = rawAmount(request.amount, holding);
    if (amount > holding.amount) throw new SolanaWalletError('So viel hat die Wallet nicht.');
    const offCurve = !isOnCurve(publicKeyBytes(to));
    const instructions: Instruction[] = [setComputeUnitLimit(TRANSFER_UNITS), setComputeUnitPrice(TRANSFER_UNIT_PRICE)];
    let createsAccount = false;
    if (holding.mint === NATIVE_SOL) {
      instructions.push(transferSol(this.address, to, amount));
    } else {
      const program = holding.program ?? TOKEN_PROGRAM;
      const destination = associatedTokenAddress(to, holding.mint, program);
      const [existing] = await this.rpc.accounts([destination]);
      createsAccount = !existing;
      if (createsAccount) instructions.push(createAssociatedTokenAccountIdempotent(this.address, to, holding.mint, program));
      // from the fullest account (normally the associated one), as much as it holds
      const source = holding.accounts[0];
      if (source.amount < amount) throw new SolanaWalletError('Der Betrag liegt auf mehreren Token-Konten; sende höchstens den Betrag des größten.');
      instructions.push(transferChecked(source.address, holding.mint, destination, this.address, amount, holding.decimals, program));
    }
    const { blockhash } = await this.rpc.latestBlockhash();
    const message = parseMessage(compileLegacyMessage(this.address, instructions, blockhash));
    const fee = messageFee(message);
    const costLamports = fee + (createsAccount ? TOKEN_ACCOUNT_RENT : 0n);
    const spentSol = holding.mint === NATIVE_SOL ? amount : 0n;
    const solHolding = balances.holdings[0];
    if (solHolding.amount < spentSol + costLamports) {
      throw new SolanaWalletError(`Zu wenig SOL für die Gebühr: nötig sind ${formatSol(spentSol + costLamports)} SOL.`);
    }
    await this.simulate(message, instructions, holding.mint === NATIVE_SOL ? undefined : holding, amount, costLamports);
    const ui = holding.amount > 0n ? (holding.uiAmount * Number(amount)) / Number(holding.amount) : 0;
    return {
      mint: holding.mint,
      symbol: holding.symbol,
      to,
      amount,
      decimals: holding.decimals,
      uiAmount: ui,
      usd: holding.usd !== undefined && holding.amount > 0n ? (holding.usd * Number(amount)) / Number(holding.amount) : undefined,
      costLamports,
      createsAccount,
      offCurve,
      instructions,
    };
  }

  private async simulate(
    message: ReturnType<typeof parseMessage>,
    instructions: Instruction[],
    token: SolanaHolding | undefined,
    amount: bigint,
    costLamports: bigint,
  ): Promise<void> {
    checkMessage(message, this.address, new Set([SYSTEM_PROGRAM, COMPUTE_BUDGET_PROGRAM, ASSOCIATED_TOKEN_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM]));
    const watched = await this.watchList(message, token ? token.accounts.map((account) => account.address) : []);
    const before = await this.rpc.accounts(watched);
    const result = await this.rpc.simulate(unsignedTransaction(compileLegacyMessage(this.address, instructions, message.recentBlockhash)), watched);
    if (result.err) throw new SolanaWalletError(`Die Simulation scheitert: ${simulationText(result.err, result.logs)}`);
    try {
      checkSimulation(watched, before, result.accounts, {
        owner: this.address,
        programs: new Set(),
        spend: { mint: token?.mint, amount },
        maxSolCost: costLamports,
        networkFee: messageFee(message),
      });
    } catch (error) {
      if (error instanceof SolanaGuardError) throw new SolanaWalletError(error.message);
      throw error;
    }
  }

  /** Signs with a fresh blockhash and sends; resolves with the signature once confirmed. */
  async send(plan: SolanaSendPlan, onStatus?: (text: string) => void): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.rpc.latestBlockhash();
    const transaction = parseTransaction(unsignedTransaction(compileLegacyMessage(this.address, plan.instructions, blockhash)));
    return sendAndConfirm(this.rpc, this.sign(transaction), lastValidBlockHeight, onStatus);
  }

  /**
   * The accounts a check compares before and after a simulation: the wallet and those of `candidates` (its token
   * accounts, also ones that do not exist yet) that the transaction may write. An account it cannot write cannot
   * change, and the node returns at most as many accounts as the transaction has.
   */
  async watchList(message: ParsedMessage, candidates: Iterable<string>): Promise<string[]> {
    const writable = new Set(await this.writableAccounts(message));
    const list = [this.address];
    for (const address of candidates) if (address !== this.address && writable.has(address) && !list.includes(address)) list.push(address);
    return list;
  }

  /** Every account the transaction can write: its writable static keys and those of its lookup tables. */
  async writableAccounts(message: ParsedMessage): Promise<string[]> {
    return [...writableAccounts(message, await this.lookupTables(message))];
  }

  /** The address lookup tables a transaction uses, read from the chain (one that cannot be read is missing). */
  async lookupTables(message: ParsedMessage): Promise<LookupTable[]> {
    if (!message.lookups.length) return [];
    const addresses = message.lookups.map((lookup) => lookup.table);
    const accounts = await this.rpc.accounts(addresses);
    return addresses.flatMap((address, i) => {
      const table = accounts[i] ? parseLookupTable(address, accounts[i]!.data) : undefined;
      return table ? [table] : [];
    });
  }

  /** Signs a transaction that was checked before (only the wallet's own code calls this). */
  sign(transaction: ReturnType<typeof parseTransaction>): Uint8Array {
    return signTransaction(transaction, this.pair);
  }

  /**
   * The wallet's own signature in its slot of a transaction a page built and the user agreed to; the other
   * signatures stay as they are, also empty ones (the page adds them later).
   */
  signOwn(transaction: ReturnType<typeof parseTransaction>): Uint8Array {
    return serializeTransaction(addSignature(transaction, this.pair).signatures, transaction.messageBytes);
  }

  /** Signature of a message a page asked for (the user agreed; it is no transaction, checked before). */
  signMessage(message: Uint8Array): Uint8Array {
    return signBytes(this.pair, message);
  }
}

/** Short reason of a failed simulation: the program's own message if its log has one. */
export function simulationText(err: unknown, logs: string[]): string {
  const lines = [...logs].reverse();
  const anchor = lines.find((line) => line.includes('Error Message:'));
  const message = anchor ? anchor.slice(anchor.indexOf('Error Message:') + 15) : lines.find((line) => /Error: |insufficient|failed:/.test(line));
  const text = message?.replace(/^Program log: /, '').replace(/^Program \w+ /, '') ?? JSON.stringify(err);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

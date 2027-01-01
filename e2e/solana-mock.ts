// A small Solana for the app test: accounts in memory, the JSON-RPC calls the app makes (balances, accounts,
// blockhash, simulate, send, status) and the instructions its transactions use (system transfer, associated token
// account, transferChecked, compute budget). A swap of "Jupiter" is played by a mock instruction to Jupiter's program
// id: it takes lamports from the wallet into a pool and credits tokens to the wallet's account. Sent transactions
// must carry a valid ed25519 signature of the fee payer.
import { ed25519 } from '@noble/curves/ed25519';
import { decodeBase64, encodeBase58, encodeBase64, publicKeyBytes, readU64, u64Bytes } from '../src/solana/base.ts';
import { messageFee } from '../src/solana/guard.ts';
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  MEMO_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_ACCOUNT_RENT,
  TOKEN_PROGRAM,
  associatedTokenAddress,
  parseTokenAccount,
} from '../src/solana/programs.ts';
import { CORE_PROGRAM } from '../src/solana/nft.ts';
import { RFQ_PROGRAM } from '../src/solana/rfq.ts';
import { type ParsedTransaction, isStaticWritable, parseTransaction } from '../src/solana/tx.ts';

export const MOCK_JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
/** First bytes of the mock swap instruction ("MOCKSWAP"), then u64 lamports in, u64 tokens out. */
const SWAP_TAG = new TextEncoder().encode('MOCKSWAP');

interface Account {
  lamports: bigint;
  owner: string;
  data: Uint8Array;
}

export class SolanaMockError extends Error {}

/** A token account of 165 bytes: mint, owner, amount, no delegate, initialized, no close authority. */
export function tokenAccountData(mint: string, owner: string, amount: bigint): Uint8Array {
  const data = new Uint8Array(165);
  data.set(publicKeyBytes(mint), 0);
  data.set(publicKeyBytes(owner), 32);
  data.set(u64Bytes(amount), 64);
  data[108] = 1;
  return data;
}

function mintData(decimals: number): Uint8Array {
  const data = new Uint8Array(82);
  data[44] = decimals;
  data[45] = 1;
  return data;
}

export class SolanaMock {
  private accounts = new Map<string, Account>();
  private readonly decimals = new Map<string, number>();
  private readonly statuses = new Map<string, { err: unknown }>();
  private height = 1_000;
  /** Every call by method (the test counts sends). */
  readonly calls = new Map<string, number>();
  /** Signatures of transactions that landed, in order. */
  readonly landed: string[] = [];

  addMint(mint: string, decimals: number, program = TOKEN_PROGRAM): void {
    this.decimals.set(mint, decimals);
    this.accounts.set(mint, { lamports: 1_461_600n, owner: program, data: mintData(decimals) });
  }

  /** An account as it is on mainnet (a pool, a position, a tick array, a mint with its decimals). */
  setAccount(address: string, account: { lamports: bigint; owner: string; data: Uint8Array }, decimals?: number): void {
    this.accounts.set(address, { lamports: account.lamports, owner: account.owner, data: account.data.slice() });
    if (decimals !== undefined) this.decimals.set(address, decimals);
  }

  data(address: string): Uint8Array {
    return this.accounts.get(address)!.data;
  }

  setLamports(address: string, lamports: bigint): void {
    const account = this.accounts.get(address);
    if (account) account.lamports = lamports;
    else this.accounts.set(address, { lamports, owner: SYSTEM_PROGRAM, data: new Uint8Array() });
  }

  lamports(address: string): bigint {
    return this.accounts.get(address)?.lamports ?? 0n;
  }

  /** Tokens of `owner` in its associated account of `mint`. */
  tokenBalance(owner: string, mint: string, program = TOKEN_PROGRAM): bigint {
    const account = this.accounts.get(associatedTokenAddress(owner, mint, program));
    return account ? (parseTokenAccount(account.data)?.amount ?? 0n) : 0n;
  }

  setTokens(owner: string, mint: string, amount: bigint, program = TOKEN_PROGRAM): string {
    const address = associatedTokenAddress(owner, mint, program);
    this.accounts.set(address, { lamports: TOKEN_ACCOUNT_RENT, owner: program, data: tokenAccountData(mint, owner, amount) });
    return address;
  }

  /** Answers one JSON-RPC request (body as the app sends it). */
  handle(body: string): string {
    const request = JSON.parse(body) as { id: number; method: string; params: unknown[] };
    this.calls.set(request.method, (this.calls.get(request.method) ?? 0) + 1);
    try {
      return JSON.stringify({ jsonrpc: '2.0', id: request.id, result: this.answer(request.method, request.params) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32002, message } });
    }
  }

  /** What getAssetsByOwner knows (as mainnet writes it); a Core asset is one account of its program with its owner in it. */
  readonly assets: { id: string; interface: string; ownership: { owner: string }; token_info?: unknown }[] = [];

  private answer(method: string, params: unknown[]): unknown {
    const context = { context: { slot: this.height + 50_000 } };
    switch (method) {
      case 'getAssetsByOwner': {
        const { ownerAddress, page } = params as unknown as { ownerAddress: string; page: number };
        const ownerOf = (id: string) => encodeBase58(this.accounts.get(id)!.data.slice(1, 33));
        const items = this.assets.filter((asset) => (asset.interface === 'MplCoreAsset' ? ownerOf(asset.id) === ownerAddress : this.tokenBalance(ownerAddress, asset.id) + this.tokenBalance(ownerAddress, asset.id, TOKEN_2022_PROGRAM) > 0n));
        return { total: items.length, limit: 250, page, items: page === 1 ? items : [] };
      }
      case 'getBalance':
        return { ...context, value: Number(this.lamports(params[0] as string)) };
      case 'getTokenAccountsByOwner': {
        const owner = params[0] as string;
        const program = (params[1] as { programId: string }).programId;
        const value = [...this.accounts.entries()].flatMap(([pubkey, account]) => {
          if (account.owner !== program) return [];
          const parsed = parseTokenAccount(account.data);
          if (!parsed || parsed.owner !== owner) return [];
          const decimals = this.decimals.get(parsed.mint) ?? 0;
          const uiAmountString = (Number(parsed.amount) / 10 ** decimals).toString();
          return [
            {
              pubkey,
              account: {
                lamports: Number(account.lamports),
                owner: account.owner,
                executable: false,
                data: {
                  program: 'spl-token',
                  parsed: { type: 'account', info: { mint: parsed.mint, owner, tokenAmount: { amount: parsed.amount.toString(), decimals, uiAmountString } } },
                },
              },
            },
          ];
        });
        return { ...context, value };
      }
      case 'getMultipleAccounts': {
        const list = params[0] as string[];
        if (list.length > 10) throw new SolanaMockError('A maximum of 10 accounts is allowed');
        return { ...context, value: list.map((address) => this.json(this.accounts.get(address))) };
      }
      case 'getProgramAccounts': {
        const [program, { filters }] = params as [string, { filters: { dataSize: number }[] }];
        return [...this.accounts.entries()].flatMap(([pubkey, account]) => (account.owner === program && account.data.length === filters[0]!.dataSize ? [{ pubkey, account: this.json(account) }] : []));
      }
      case 'getLatestBlockhash':
        return { ...context, value: { blockhash: encodeBase58(new Uint8Array(32).fill(7)), lastValidBlockHeight: this.height + 150 } };
      case 'getMinimumBalanceForRentExemption':
        // (bytes + 128) × 2.575 lamports, as mainnet answered in December 2026 (10.240 bytes: 0,0267 SOL)
        return Math.ceil(((params[0] as number) + 128) * 2575);
      case 'getBlockHeight':
        return this.height;
      case 'simulateTransaction': {
        const transaction = parseTransaction(decodeBase64(params[0] as string));
        const options = params[1] as { accounts?: { addresses: string[] } };
        const addresses = options.accounts?.addresses ?? [];
        if (addresses.length > transaction.message.staticKeys.length) {
          throw new SolanaMockError(`Too many accounts provided; max ${transaction.message.staticKeys.length}`);
        }
        const copy = new Map([...this.accounts.entries()].map(([key, account]) => [key, { ...account, data: account.data.slice() }]));
        let err: unknown = null;
        const logs: string[] = [];
        try {
          this.apply(transaction, copy);
        } catch (error) {
          err = { InstructionError: [0, { Custom: 1 }] };
          logs.push(`Program log: Error: ${(error as Error).message}`);
        }
        return { ...context, value: { err, logs, unitsConsumed: 50_000, accounts: addresses.map((address) => this.json(copy.get(address))) } };
      }
      case 'sendTransaction': {
        const transaction = parseTransaction(decodeBase64(params[0] as string));
        const payer = transaction.message.staticKeys[0];
        if (!ed25519.verify(transaction.signatures[0], transaction.messageBytes, publicKeyBytes(payer))) {
          throw new SolanaMockError('Transaction signature verification failure');
        }
        // every signer must have signed (a trader's offer has two)
        transaction.signatures.forEach((entry, i) => {
          if (!ed25519.verify(entry, transaction.messageBytes, publicKeyBytes(transaction.message.staticKeys[i]!))) throw new SolanaMockError('Transaction signature verification failure');
        });
        const signature = encodeBase58(transaction.signatures[0]);
        if (this.statuses.has(signature)) return signature;
        const copy = new Map([...this.accounts.entries()].map(([key, account]) => [key, { ...account, data: account.data.slice() }]));
        this.apply(transaction, copy);
        this.accounts = copy;
        this.statuses.set(signature, { err: null });
        this.landed.push(signature);
        this.height++;
        return signature;
      }
      case 'getSignatureStatuses': {
        const signatures = params[0] as string[];
        return {
          ...context,
          value: signatures.map((signature) => {
            const status = this.statuses.get(signature);
            return status ? { slot: this.height, confirmations: null, err: status.err, confirmationStatus: 'confirmed' } : null;
          }),
        };
      }
      case 'getTransaction': {
        const status = this.statuses.get(params[0] as string);
        return status ? { transaction: { signatures: [params[0]] }, meta: { err: status.err } } : null;
      }
      case 'getSignaturesForAddress':
        // the search for Meteora positions: the wallet of the test has none
        return [];
      default:
        throw new SolanaMockError(`Method not found: ${method}`);
    }
  }

  private json(account: Account | undefined): unknown {
    if (!account) return null;
    return { lamports: Number(account.lamports), owner: account.owner, executable: false, rentEpoch: 0, space: account.data.length, data: [encodeBase64(account.data), 'base64'] };
  }

  /** Runs the instructions on `state`; throws if one fails (then nothing of the transaction counts). */
  private apply(transaction: ParsedTransaction, state: Map<string, Account>): void {
    const { message } = transaction;
    if (message.lookups.length) throw new SolanaMockError('lookup tables are not played by the mock');
    const keys = message.staticKeys;
    const payer = keys[0];
    const debit = (address: string, lamports: bigint) => {
      const account = state.get(address);
      if (!account || account.lamports < lamports) throw new SolanaMockError(`insufficient lamports ${address}`);
      account.lamports -= lamports;
    };
    const credit = (address: string, lamports: bigint) => {
      const account = state.get(address);
      if (account) account.lamports += lamports;
      else state.set(address, { lamports, owner: SYSTEM_PROGRAM, data: new Uint8Array() });
    };
    const tokens = (address: string) => {
      const account = state.get(address);
      const parsed = account ? parseTokenAccount(account.data) : undefined;
      if (!account || !parsed) throw new SolanaMockError(`not a token account ${address}`);
      return { account, parsed };
    };
    debit(payer, messageFee(message));
    for (const instruction of message.instructions) {
      const program = keys[instruction.programIdIndex];
      const accounts = instruction.accounts.map((index) => keys[index]);
      const writable = (n: number) => isStaticWritable(message, instruction.accounts[n]);
      const signer = (n: number) => instruction.accounts[n] < message.numRequiredSignatures;
      const data = instruction.data;
      if (program === COMPUTE_BUDGET_PROGRAM || program === MEMO_PROGRAM) continue;
      if (program === CORE_PROGRAM && data[0] === 14 && data[1] === 0) {
        // TransferV1: the authority signs, the asset names its new owner
        const [asset, , , authority, receiver] = accounts;
        const account = state.get(asset!);
        if (!account || account.owner !== CORE_PROGRAM || !writable(0)) throw new SolanaMockError('no asset');
        if (!signer(3) || encodeBase58(account.data.slice(1, 33)) !== authority) throw new SolanaMockError('Invalid Authority');
        account.data.set(publicKeyBytes(receiver!), 1);
      } else if (program === SYSTEM_PROGRAM && data[0] === 2) {
        if (!signer(0) || !writable(0) || !writable(1)) throw new SolanaMockError('transfer: missing signer');
        const lamports = readU64(data, 4);
        debit(accounts[0], lamports);
        credit(accounts[1], lamports);
      } else if (program === ASSOCIATED_TOKEN_PROGRAM && (data.length === 0 || data[0] === 0 || data[0] === 1)) {
        const [funder, address, owner, mint, , tokenProgram] = accounts;
        if (associatedTokenAddress(owner, mint, tokenProgram) !== address) throw new SolanaMockError('wrong associated address');
        if (state.has(address)) {
          if (data[0] === 1) continue;
          throw new SolanaMockError('account already exists');
        }
        debit(funder, TOKEN_ACCOUNT_RENT);
        state.set(address, { lamports: TOKEN_ACCOUNT_RENT, owner: tokenProgram, data: tokenAccountData(mint, owner, 0n) });
      } else if ((program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM) && data[0] === 12) {
        const [source, mint, destination, owner] = accounts;
        const amount = readU64(data, 1);
        if (data[9] !== this.decimals.get(mint)) throw new SolanaMockError('wrong decimals');
        const from = tokens(source);
        const to = tokens(destination);
        if (!signer(3) || from.parsed.owner !== owner) throw new SolanaMockError('owner does not match');
        if (from.parsed.mint !== mint || to.parsed.mint !== mint) throw new SolanaMockError('mint mismatch');
        if (from.parsed.amount < amount) throw new SolanaMockError('insufficient funds');
        from.account.data.set(u64Bytes(from.parsed.amount - amount), 64);
        to.account.data.set(u64Bytes(to.parsed.amount + amount), 64);
      } else if (program === MOCK_JUPITER_PROGRAM && SWAP_TAG.every((byte, i) => data[i] === byte)) {
        const [user, pool, destination] = accounts;
        if (!signer(0)) throw new SolanaMockError('swap: missing signer');
        const lamportsIn = readU64(data, 8);
        const tokensOut = readU64(data, 16);
        debit(user, lamportsIn);
        credit(pool, lamportsIn);
        const to = tokens(destination);
        if (to.parsed.owner !== user) throw new SolanaMockError('swap: foreign destination');
        to.account.data.set(u64Bytes(to.parsed.amount + tokensOut), 64);
      } else if (program === RFQ_PROGRAM) {
        // a trader's offer: both sign, the token out of its stock against the wallet's
        const [taker, maker, takerIn, makerIn, takerOut, makerOut] = accounts as [string, string, string, string, string, string];
        if (!signer(0) || !signer(1)) throw new SolanaMockError('fill: missing signer');
        const move = (source: string, destination: string, owner: string, amount: bigint) => {
          const from = tokens(source);
          const to = tokens(destination);
          if (from.parsed.owner !== owner || from.parsed.mint !== to.parsed.mint) throw new SolanaMockError('fill: wrong account');
          if (from.parsed.amount < amount) throw new SolanaMockError('insufficient funds');
          from.account.data.set(u64Bytes(from.parsed.amount - amount), 64);
          to.account.data.set(u64Bytes(to.parsed.amount + amount), 64);
        };
        move(takerIn, makerIn, taker, readU64(data, 8));
        move(makerOut, takerOut, maker, readU64(data, 16));
      } else {
        throw new SolanaMockError(`unknown instruction of ${program}`);
      }
    }
  }
}

/** Data of the mock swap instruction. */
export function mockSwapData(lamportsIn: bigint, tokensOut: bigint): Uint8Array {
  const data = new Uint8Array(24);
  data.set(SWAP_TAG, 0);
  data.set(u64Bytes(lamportsIn), 8);
  data.set(u64Bytes(tokensOut), 16);
  return data;
}

// A fake Solana chain for the bot of src/app/solana-positions.ts: a real Orca pool and position (mainnet, 17.12.2026),
// a wallet holding its NFT, and the effects of the Whirlpool program and of swaps on the balances.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBase58, decodeBase64 } from '../../src/solana/base.ts';
import { amountsForLiquidity, sqrtPriceAtTick, tickAtSqrtPrice } from '../../src/solana/clmm-math.ts';
import { widthPercent } from '../../src/solana/clmm-plan.ts';
import { newSolanaKeypair } from '../../src/solana/keys.ts';
import { anchorDiscriminator } from '../../src/solana/layout.ts';
import { NATIVE_SOL, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT, associatedTokenAddress } from '../../src/solana/programs.ts';
import type { RawAccount } from '../../src/solana/rpc.ts';
import type { Instruction } from '../../src/solana/tx.ts';
import { WHIRLPOOL_PROGRAM, orcaPositionAddress, parseOrcaPool, parseOrcaPosition } from '../../src/solana/whirlpool.ts';
import { SolanaPositions, type SolanaPositionsHooks } from '../../src/app/solana-positions.ts';

export interface Fixture {
  address: string;
  owner: string;
  lamports: string;
  data: string;
}
export const fixture = (name: string): Fixture => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
export const raw = (f: Fixture): RawAccount => ({ lamports: BigInt(f.lamports), owner: f.owner, data: decodeBase64(f.data), executable: false });

export const orcaPool = fixture('solana-orca-pool');
export const orcaPosition = fixture('solana-orca-position');

/** A second pool of the same two tokens at the same price (for a move). */
export const OTHER_POOL = '7qbRF6YsyGuLUVs6Y1q64bdVrfe4ZcUUz1JRdoVNUJnm';

const DECREASE = anchorDiscriminator('global', 'decrease_liquidity_v2');
const INCREASE = anchorDiscriminator('global', 'increase_liquidity_v2');
const RESET = anchorDiscriminator('global', 'reset_position_range');
const OPEN = anchorDiscriminator('global', 'open_position_with_token_extensions');
const CLOSE = anchorDiscriminator('global', 'close_position_with_token_extensions');

function startsWith(data: Uint8Array, prefix: Uint8Array): boolean {
  return prefix.every((byte, i) => data[i] === byte);
}

/** An Orca pool whose price fell below the fixture's position, a wallet holding its NFT, and the programs' effects. */
/** A dollar token the played pool does not have. */
export const USDT_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

export function fakeOrca(options: { inRange?: boolean } = {}) {
  const owner = newSolanaKeypair();
  const poolData = new Uint8Array(raw(orcaPool).data);
  const positionData = new Uint8Array(raw(orcaPosition).data);
  const position = parseOrcaPosition(orcaPosition.address, positionData);
  // the price falls 150 ticks below the position: all of it is token A now (or it sits in the middle of the range)
  const tick = options.inRange ? Math.floor((position.tickLower + position.tickUpper) / 2) : position.tickLower - 150;
  /** Somebody trades: the pool's price is at this tick from now on. */
  const moveTo = (to: number) => {
    const sqrt = sqrtPriceAtTick(to, 'orca');
    for (let i = 0; i < 16; i++) poolData[65 + i] = Number((sqrt >> BigInt(8 * i)) & 0xffn);
    new DataView(poolData.buffer).setInt32(81, tickAtSqrtPrice(sqrt, 'orca'), true);
  };
  moveTo(tick);
  const pool = parseOrcaPool(orcaPool.address, poolData);
  /** Position accounts by address (the fixture's and the ones the bot opens) and the NFTs in the wallet. */
  const positions = new Map<string, Uint8Array>([[orcaPosition.address, positionData]]);
  const nfts = new Set([position.mint]);
  /** NFTs that lie in another wallet now. */
  const sentAway = new Set<string>();
  const setLiquidity = (data: Uint8Array, value: bigint) => {
    for (let i = 0; i < 16; i++) data[72 + i] = Number((value >> BigInt(8 * i)) & 0xffn);
  };
  const state = {
    a: 0n,
    b: 0n,
    sol: 2_000_000_000n,
    /** What each transaction costs in SOL beside the pair (lamports). */
    fee: 0n,
    /** Other tokens in the wallet (rewards not in the pair). */
    rewards: new Map<string, bigint>(),
    sent: [] as string[],
    /** Dollars (raw, 6 decimals) of a token the pair does not have. */
    dollars: 0n,
    crashAfter: '',
    crashed: false,
    signers: [] as (string | undefined)[],
    /** The wallet's transactions, newest first (the search for its positions reads them). */
    signatures: ['tx-1'],
    /** The node gives none of them, nor the token accounts (or only the accounts not). */
    silent: false as boolean | 'accounts',
    /** How often the token accounts were listed: one search each. */
    searches: 0,
    /** Mints Jupiter has not checked. */
    unchecked: new Set<string>(),
  };
  /** Dollar prices Jupiter names (a token without one has none). */
  const prices = new Map([[USDC_MINT, 1]]);
  const decimals = (mint: string) => (mint === USDC_MINT || mint === USDT_MINT ? 6 : 8);
  const mintAccount = (mint: string): RawAccount => {
    const data = new Uint8Array(82);
    data[44] = decimals(mint);
    data[45] = 1;
    return { lamports: 1_000_000n, owner: mint === USDC_MINT ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM, data, executable: false };
  };
  const nftAccount = (mint: string): RawAccount => {
    const data = new Uint8Array(165);
    data.set(decodeBase58(mint), 0);
    data.set(decodeBase58(owner.address), 32);
    new DataView(data.buffer).setBigUint64(64, 1n, true);
    data[108] = 1;
    return { lamports: 2_074_080n, owner: TOKEN_2022_PROGRAM, data, executable: false };
  };
  const ticks = [fixture('solana-orca-tickarray-lower'), fixture('solana-orca-tickarray-upper')];
  const accounts = async (addresses: string[]) =>
    addresses.map((address): RawAccount | undefined => {
      if (address === orcaPool.address || address === OTHER_POOL) return { ...raw(orcaPool), data: new Uint8Array(poolData) };
      const held = positions.get(address);
      if (held) return { ...raw(orcaPosition), data: new Uint8Array(held) };
      if (nfts.has(address)) return mintAccount('nft');
      const nft = [...nfts].find((mint) => associatedTokenAddress(owner.address, mint, TOKEN_2022_PROGRAM) === address);
      if (nft && !sentAway.has(nft)) return nftAccount(nft);
      const array = ticks.find((entry) => entry.address === address);
      if (array) return raw(array);
      if ([pool.mintA, pool.mintB, USDT_MINT, ...pool.rewards.map((reward) => reward.mint)].includes(address)) return mintAccount(address);
      return undefined;
    });
  const rpc = {
    accounts,
    status: async () => ({ confirmed: true, err: null }),
    blockHeight: async () => 1,
    rentExempt: async (bytes: number) => BigInt(bytes + 128) * 2575n,
    signatures: async (_address: string, { until, limit }: { until?: string; limit?: number }) => {
      if (state.silent === true) throw new Error('solana-rpc.publicnode.com antwortet mit HTTP 429');
      const to = until === undefined ? -1 : state.signatures.indexOf(until);
      return state.signatures.slice(0, to < 0 ? limit : Math.min(to, limit ?? to)).map((signature) => ({ signature, slot: 1 }));
    },
    transactionAccounts: async () => [owner.address],
    accountHeads: async (addresses: string[]) => addresses.map(() => undefined),
  };
  const wallet = {
    address: owner.address,
    rpc,
    tokenAccounts: async () => {
      state.searches++;
      if (state.silent) throw new Error('solana-rpc.publicnode.com antwortet mit HTTP 429');
      return [...nfts].filter((mint) => !sentAway.has(mint)).map((mint) => ({ mint, amount: 1n, decimals: 0, account: associatedTokenAddress(owner.address, mint, TOKEN_2022_PROGRAM) }));
    },
    tokens: {
      known: () => undefined,
      unchecked: (mint: string) => state.unchecked.has(mint),
      info: async () =>
        new Map([...prices].map(([mint, usdPrice]) => [mint, { mint, symbol: mint === USDC_MINT ? 'USDC' : mint.slice(0, 4), decimals: decimals(mint), program: TOKEN_PROGRAM, usdPrice, verified: true }])),
    },
    balances: async () => ({
      address: owner.address,
      holdings: [
        { mint: pool.mintA, symbol: 'A', decimals: 8, amount: state.a, uiAmount: Number(state.a) / 1e8, accounts: [], verified: true },
        { mint: pool.mintB, symbol: 'B', decimals: 6, amount: state.b, uiAmount: Number(state.b) / 1e6, accounts: [], verified: true },
      ],
      totalUsd: 0,
      updatedAt: Date.now(),
    }),
  };
  const priceRaw = () => (Number(parseOrcaPool(orcaPool.address, poolData).sqrtPrice) / 2 ** 64) ** 2;
  /** Dollars per whole token A (B is USDC). */
  const priceUsd = () => priceRaw() * 100;
  const trader = {
    prepare: async (holding: { mint: string }, out: string, amount: bigint) => {
      const sellA = holding.mint === pool.mintA;
      const outAmount = sellA ? BigInt(Math.floor(Number(amount) * priceRaw() * 0.997)) : BigInt(Math.floor((Number(amount) / priceRaw()) * 0.997));
      // a dollar token the pair does not have
      if (out !== NATIVE_SOL && out !== pool.mintA && out !== pool.mintB) {
        const dollars = BigInt(Math.floor(((sellA ? (Number(amount) / 1e8) * priceUsd() : Number(amount) / 1e6) * 0.997) * 1e6));
        return { amount, sellA, dollars, quotes: [{ outAmount: dollars }] };
      }
      // SOL at its price
      if (out === NATIVE_SOL) {
        const usd = sellA ? (Number(amount) / 1e8) * priceUsd() : Number(amount) / 1e6;
        return { amount, sellA, sol: true, quotes: [{ outAmount: BigInt(Math.floor((usd / prices.get(WSOL_MINT)!) * 1e9 * 0.997)) }] };
      }
      return { amount, sellA, quotes: [{ outAmount }] };
    },
    swap: async (
      plan: { amount: bigint; sellA: boolean; sol?: boolean; dollars?: bigint },
      _status: unknown,
      onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void,
    ) => {
      if (plan.sol) {
        // SOL at its price
        const usd = Number(plan.amount) * (plan.sellA ? priceUsd() / 1e8 : 1 / 1e6);
        const received = BigInt(Math.floor((usd / prices.get(WSOL_MINT)!) * 1e9 * 0.997));
        onSigned?.({ signature: 'sol-sig', lastValidBlockHeight: 100, received });
        if (plan.sellA) state.a -= plan.amount;
        else state.b -= plan.amount;
        state.sol += received;
        state.sent.push('sol');
        return { signature: 'sol-sig', source: 'jupiter', received, costLamports: 0n };
      }
      if (plan.dollars !== undefined) {
        onSigned?.({ signature: 'dollar-sig', lastValidBlockHeight: 100, received: plan.dollars });
        if (plan.sellA) state.a -= plan.amount;
        else state.b -= plan.amount;
        state.dollars += plan.dollars;
        state.sent.push('dollar');
        return { signature: 'dollar-sig', source: 'jupiter', received: plan.dollars, costLamports: 0n };
      }
      // at the pool's price less 0.3 %
      const received = plan.sellA
        ? BigInt(Math.floor(Number(plan.amount) * priceRaw() * 0.997))
        : BigInt(Math.floor((Number(plan.amount) / priceRaw()) * 0.997));
      onSigned?.({ signature: 'swap-sig', lastValidBlockHeight: 100, received });
      if (plan.sellA) {
        state.a -= plan.amount;
        state.b += received;
      } else {
        state.b -= plan.amount;
        state.a += received;
      }
      state.sent.push('swap');
      return { signature: 'swap-sig', source: 'jupiter', received, costLamports: 0n };
    },
  };
  /** Plays the Whirlpool program on the fake chain: what the bot's own transactions do. */
  const effects = (instructions: Instruction[]) => {
    const current = parseOrcaPool(orcaPool.address, poolData);
    for (const instruction of instructions) {
      if (instruction.programId !== WHIRLPOOL_PROGRAM) continue;
      const data = instruction.data;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (startsWith(data, OPEN)) {
        // an empty position of a new NFT (the mint is a new keypair that signs)
        const [address, mint] = [instruction.keys[2]!, instruction.keys[3]!];
        assert.ok(mint.isSigner && !positions.has(address.pubkey) && !nfts.has(mint.pubkey), 'eine neue Position mit neuem NFT');
        const opened = new Uint8Array(positionData.length);
        opened.set(raw(orcaPosition).data.slice(0, 8), 0);
        const into = instruction.keys.some((key) => key.pubkey === OTHER_POOL) ? OTHER_POOL : orcaPool.address;
        opened.set(decodeBase58(into), 8);
        opened.set(decodeBase58(mint.pubkey), 40);
        new DataView(opened.buffer).setInt32(88, view.getInt32(8, true), true);
        new DataView(opened.buffer).setInt32(92, view.getInt32(12, true), true);
        positions.set(address.pubkey, opened);
        nfts.add(mint.pubkey);
        state.sent.push('open');
        continue;
      }
      const address = instruction.keys.map((key) => key.pubkey).find((key) => positions.has(key));
      if (!address) continue;
      const target = positions.get(address)!;
      if (startsWith(data, CLOSE)) {
        assert.equal(parseOrcaPosition(address, target).liquidity, 0n, 'nur eine leere Position wird geschlossen');
        nfts.delete(parseOrcaPosition(address, target).mint);
        positions.delete(address);
        state.sent.push('close');
        continue;
      }
      const now = parseOrcaPosition(address, target);
      const u128 = (at: number) => view.getBigUint64(at, true) + (view.getBigUint64(at + 8, true) << 64n);
      const sqrtLower = sqrtPriceAtTick(now.tickLower, 'orca');
      const sqrtUpper = sqrtPriceAtTick(now.tickUpper, 'orca');
      if (startsWith(data, DECREASE)) {
        const liquidity = u128(8);
        const out = amountsForLiquidity(current.sqrtPrice, sqrtLower, sqrtUpper, liquidity, false);
        assert.ok(out.a >= view.getBigUint64(24, true) && out.b >= view.getBigUint64(32, true), 'Mindestbeträge erreicht');
        state.a += out.a;
        state.b += out.b;
        setLiquidity(target, now.liquidity - liquidity);
        state.sent.push('decrease');
      } else if (startsWith(data, RESET)) {
        assert.equal(now.liquidity, 0n, 'nur eine leere Position wird verschoben');
        new DataView(target.buffer).setInt32(88, view.getInt32(8, true), true);
        new DataView(target.buffer).setInt32(92, view.getInt32(12, true), true);
        state.sent.push('reset');
      } else if (startsWith(data, INCREASE)) {
        const liquidity = u128(8);
        const need = amountsForLiquidity(current.sqrtPrice, sqrtLower, sqrtUpper, liquidity, true);
        assert.ok(need.a <= view.getBigUint64(24, true) && need.b <= view.getBigUint64(32, true), 'innerhalb der Höchstbeträge');
        assert.ok(need.a <= state.a && need.b <= state.b, 'so viel hat die Wallet');
        state.a -= need.a;
        state.b -= need.b;
        setLiquidity(target, now.liquidity + liquidity);
        state.sent.push('increase');
      }
    }
  };
  /** On another device: the position is closed, and one with the same liquidity and range opened in the pool. */
  const openedElsewhere = (from = position.mint): string => {
    const [address, data] = [...positions].find(([, each]) => parseOrcaPosition('', each).mint === from)!;
    const { address: mint } = newSolanaKeypair();
    const opened = new Uint8Array(data);
    opened.set(decodeBase58(mint), 40);
    positions.delete(address);
    nfts.delete(from);
    positions.set(orcaPositionAddress(mint), opened);
    nfts.add(mint);
    state.signatures.unshift(`tx-${state.signatures.length + 1}`);
    return mint;
  };
  return { owner, pool, position, state, wallet, trader, effects, positionData, positions, nfts, sentAway, openedElsewhere, moveTo, priceRaw, priceUsd, prices };
}

/** The transactions in order: `first`, then at most two top-ups (swap the rest into the ratio, put it in). */
export function assertSent(sent: string[], first: string[]): void {
  assert.deepEqual(sent.slice(0, first.length), first);
  const rest = sent.slice(first.length);
  assert.ok(rest.length <= 4 && rest.every((entry, i) => entry === (i % 2 ? 'increase' : 'swap')), `danach nur Nachlegen: ${rest.join(', ')}`);
}

export function memoryStorage() {
  const map = new Map<string, string>();
  return { map, get: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
}

export function botOn(
  fake: ReturnType<typeof fakeOrca>,
  storage: ReturnType<typeof memoryStorage>,
  clock: { now: number },
  hooks: Partial<Pick<SolanaPositionsHooks, 'requester' | 'dailyLimit' | 'volatility' | 'succeeded' | 'market'>> = {},
) {
  const logs: string[] = [];
  const notes: string[] = [];
  const positions = new SolanaPositions({
    storage,
    requester: undefined,
    notify: (text) => notes.push(text),
    ...hooks,
    log: (_level, text) => logs.push(text),
    changed: () => undefined,
    now: () => clock.now,
    quickRetryMs: [1, 1],
  });
  positions.attach(fake.wallet as never, fake.trader as never);
  type Out = { signature: string; lastValid: number; changeA: string; changeB: string; mark?: string; gained?: Record<string, string>; sol?: string; at: number };
  const internal = positions as unknown as {
    send: (
      instructions: Instruction[],
      spend: Map<string, bigint>,
      progress: unknown,
      options: { job?: { out?: Out }; mark?: string; signer?: { address: string } },
    ) => Promise<{ signature: string; changeA: bigint; changeB: bigint; sol: bigint }>;
    snapshot: () => Promise<{ a: bigint; b: bigint; sol: bigint }>;
    save: () => void;
  };
  internal.snapshot = async () => ({ a: fake.state.a, b: fake.state.b, sol: fake.state.sol });
  internal.send = async (instructions, _spend, _progress, options) => {
    // the changes the simulation would show: the effects on a copy of the balances
    const before = { a: fake.state.a, b: fake.state.b, rewards: new Map(fake.state.rewards) };
    fake.state.signers.push(options.signer?.address);
    fake.effects(instructions);
    const signature = `sig-${fake.state.sent.length}`;
    const changeA = fake.state.a - before.a;
    const changeB = fake.state.b - before.b;
    const gained = Object.fromEntries(
      [...fake.state.rewards]
        .filter(([mint, amount]) => amount > (before.rewards.get(mint) ?? 0n))
        .map(([mint, amount]) => [mint, (amount - (before.rewards.get(mint) ?? 0n)).toString()]),
    );
    if (options.job) {
      options.job.out = {
        signature,
        lastValid: 100,
        changeA: changeA.toString(),
        changeB: changeB.toString(),
        mark: options.mark,
        ...(Object.keys(gained).length ? { gained } : {}),
        ...(fake.state.fee ? { sol: (-fake.state.fee).toString() } : {}),
        at: clock.now,
      };
      internal.save();
    }
    if (fake.state.crashAfter && fake.state.sent.includes(fake.state.crashAfter)) {
      // the app dies here: this instance never goes on (a later one starts from the storage)
      fake.state.crashAfter = '';
      fake.state.crashed = true;
      return new Promise<never>(() => undefined);
    }
    return { signature, changeA, changeB, sol: -fake.state.fee };
  };
  /** ± percent of the position's range now. */
  const width = () => {
    const now = parseOrcaPosition(orcaPosition.address, fake.positionData);
    return widthPercent(now.tickLower, now.tickUpper);
  };
  return { positions, logs, notes, widthPercent: width };
}


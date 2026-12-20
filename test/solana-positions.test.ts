// Solana positions (src/app/solana-positions.ts, src/solana/clmm-plan.ts): real accounts of an Orca pool and
// position and of a Raydium pool (mainnet, 17.12.2026), real answers of Raydium's and Orca's pool APIs, and the bot's
// rebalance of an Orca position on a fake chain that plays the program's effects (also after a crash mid-way).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { useDelay } from '../src/timers.ts';
import { decodeBase58, decodeBase64, publicKeyBytes } from '../src/solana/base.ts';
import { amountsForLiquidity, sqrtPriceAtTick, tickAtSqrtPrice } from '../src/solana/clmm-math.ts';
import { depositAmounts, openPlan, rangeAround, swapForRange, withdrawPlan, collectPlan } from '../src/solana/clmm-plan.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';
import { anchorDiscriminator } from '../src/solana/layout.ts';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, associatedTokenAddress, mintUiMultiplier } from '../src/solana/programs.ts';
import type { RawAccount } from '../src/solana/rpc.ts';
import { MAX_TRANSACTION_BYTES, compileLegacyMessage, unsignedTransaction, type Instruction } from '../src/solana/tx.ts';
import { WHIRLPOOL_PROGRAM, orcaPositionAddress, parseOrcaPool, parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { RAYDIUM_CLMM_PROGRAM, parseRaydiumPool, parseRaydiumPosition } from '../src/solana/raydium-clmm.ts';
import {
  OUT_OF_RANGE_MS,
  SOLANA_POSITIONS_KEY,
  SolanaPositionError,
  SolanaPositions,
  METEORA_SEARCH_KEY,
  checkOwnSimulation,
  loadSlots,
  mintInfoOf,
  parseOrcaPools,
  parseRaydiumPools,
  withdrawMinimums,
} from '../src/app/solana-positions.ts';

interface Fixture {
  address: string;
  owner: string;
  lamports: string;
  data: string;
}
const fixture = (name: string): Fixture => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const raw = (f: Fixture): RawAccount => ({ lamports: BigInt(f.lamports), owner: f.owner, data: decodeBase64(f.data), executable: false });

const orcaPool = fixture('solana-orca-pool');
const orcaPosition = fixture('solana-orca-position');
const raydiumPool = fixture('solana-raydium-pool');
const raydiumPosition = fixture('solana-raydium-position');

test('Pool-Listen von Raydium und Orca (echte Antworten): Adresse, Paar, Gebühr, TVL, APR', () => {
  const raydium = parseRaydiumPools(JSON.parse(readFileSync(new URL('./fixtures/raydium-clmm-pools.json', import.meta.url), 'utf8')));
  assert.ok(raydium.length >= 1);
  const qqq = raydium.find((pool) => pool.address === 'GMjGLWzvK75LPetrgAmdeXnvxc4fUuQPwJxeQqTDU1aG')!;
  assert.equal(qqq.dex, 'raydium');
  assert.equal(`${qqq.symbolA}/${qqq.symbolB}`, 'QQQx/USDC');
  assert.equal(qqq.feeRate, 1000, '0,1 %');
  assert.ok(qqq.tvlUsd > 100_000 && qqq.apr !== undefined && qqq.apr >= 0);
  const orca = parseOrcaPools(JSON.parse(readFileSync(new URL('./fixtures/orca-pools.json', import.meta.url), 'utf8')));
  assert.ok(orca.length >= 1);
  for (const pool of orca) {
    assert.equal(pool.dex, 'orca');
    assert.ok(pool.tvlUsd > 0 && pool.feeRate > 0 && pool.apr !== undefined);
    assert.ok([pool.mintA, pool.mintB].includes('Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ'));
  }
  assert.deepEqual(parseRaydiumPools({ data: { data: [{ programId: 'x', id: 'y' }] } }), [], 'fremde Programme fallen weg');
  assert.deepEqual(parseOrcaPools({}), []);
});

test('Mints: xStock (Token-2022, Transfer-Hook ohne Programm) geht, ein Hook mit Programm oder eine Transfergebühr nicht', () => {
  const [qqqx, usdc] = (JSON.parse(readFileSync(new URL('./fixtures/solana-mints.json', import.meta.url), 'utf8')) as Fixture[]).map(raw);
  const xstock = mintInfoOf(qqqx!)!;
  assert.equal(xstock.program, TOKEN_2022_PROGRAM);
  assert.equal(xstock.decimals, 8);
  assert.equal(xstock.blocked, undefined, 'QQQx hat die Erweiterung Transfer-Hook, aber kein Programm darin');
  assert.deepEqual(mintInfoOf(usdc!), { program: TOKEN_PROGRAM, decimals: 6 });
  // the same mint with a hook program set
  const data = new Uint8Array(qqqx!.data);
  const view = new DataView(data.buffer);
  let at = 166;
  let hooked = false;
  while (at + 4 <= data.length) {
    const type = view.getUint16(at, true);
    const length = view.getUint16(at + 2, true);
    if (type === 14) {
      data.set(publicKeyBytes(WHIRLPOOL_PROGRAM), at + 4 + 32);
      hooked = true;
    }
    at += 4 + length;
  }
  assert.ok(hooked, 'die Fixture hat eine Transfer-Hook-Erweiterung');
  assert.equal(mintInfoOf({ ...qqqx!, data })!.blocked, 'Token mit Transfer-Hook');
  // a mint with only a transfer fee extension (type 1, 108 bytes) of 0.5 %
  const fee = new Uint8Array(166 + 4 + 108);
  fee.set(usdc!.data.slice(0, 82));
  fee[165] = 1;
  new DataView(fee.buffer).setUint16(166, 1, true);
  new DataView(fee.buffer).setUint16(168, 108, true);
  new DataView(fee.buffer).setUint16(170 + 106, 50, true);
  assert.equal(mintInfoOf({ ...usdc!, owner: TOKEN_2022_PROGRAM, data: fee })!.blocked, 'Token mit Transfergebühr');
  assert.equal(mintInfoOf({ ...usdc!, owner: 'ComputeBudget111111111111111111111111111111' }), undefined);
});

test('Abziehen: Mindestbeträge unter den Beträgen beim Preis, nicht viel darunter; Pläne passen in eine Transaktion', () => {
  const owner = newSolanaKeypair().address;
  for (const [poolFixture, positionFixture] of [
    [orcaPool, orcaPosition],
    [raydiumPool, raydiumPosition],
  ] as const) {
    const orca = poolFixture.owner === WHIRLPOOL_PROGRAM;
    const pool = orca ? parseOrcaPool(poolFixture.address, raw(poolFixture).data) : parseRaydiumPool(poolFixture.address, raw(poolFixture).data);
    const position = orca ? parseOrcaPosition(positionFixture.address, raw(positionFixture).data) : parseRaydiumPosition(positionFixture.address, raw(positionFixture).data);
    const now = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(position.tickLower, pool.dex), sqrtPriceAtTick(position.tickUpper, pool.dex), position.liquidity, false);
    const minimum = withdrawMinimums(pool, position);
    assert.ok(minimum.a <= now.a && minimum.b <= now.b, `${pool.dex}: nie über den Beträgen jetzt`);
    // exactly the amounts at a price 0.5 % higher (token A) and 0.5 % lower (token B), less the rounding room
    const sqrtLower = sqrtPriceAtTick(position.tickLower, pool.dex);
    const sqrtUpper = sqrtPriceAtTick(position.tickUpper, pool.dex);
    const high = amountsForLiquidity((pool.sqrtPrice * 10_025n) / 10_000n, sqrtLower, sqrtUpper, position.liquidity, false);
    const low = amountsForLiquidity((pool.sqrtPrice * 9_975n) / 10_000n, sqrtLower, sqrtUpper, position.liquidity, false);
    assert.ok(minimum.a * 1000n >= high.a * 998n && minimum.b * 1000n >= low.b * 998n, `${pool.dex}: die Beträge bei ±0,5 % Preis`);
    const keys = {
      owner,
      pool,
      programA: pool.mintA === USDC_MINT ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM,
      programB: pool.mintB === USDC_MINT ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM,
      position,
      nftAccount: associatedTokenAddress(owner, position.mint, TOKEN_2022_PROGRAM),
      nftProgram: TOKEN_2022_PROGRAM,
      rewardPrograms: new Map(pool.rewards.map((reward) => [reward.mint, TOKEN_PROGRAM])),
    };
    const size = (instructions: Instruction[], signers = 1) =>
      unsignedTransaction(compileLegacyMessage(owner, instructions, '11111111111111111111111111111111')).length + (signers - 1) * 0;
    for (const plan of [withdrawPlan(keys, minimum.a, minimum.b, true), withdrawPlan(keys, minimum.a, minimum.b, false), collectPlan(keys)]) {
      assert.ok(size(plan) <= MAX_TRANSACTION_BYTES, `${pool.dex}: ${size(plan)} Bytes`);
    }
    const range = rangeAround(pool, 5, 5);
    const amounts = depositAmounts(pool.dex, pool.sqrtPrice, range.tickLower, range.tickUpper, now.a, now.b);
    const mint = newSolanaKeypair().address;
    const open = openPlan({ owner, pool, programA: keys.programA, programB: keys.programB, liquidity: amounts.liquidity, maxA: amounts.maxA, maxB: amounts.maxB, mint, tickLower: range.tickLower, tickUpper: range.tickUpper });
    assert.ok(size(open.instructions) <= MAX_TRANSACTION_BYTES, `${pool.dex}: Anlegen ${size(open.instructions)} Bytes`);
    if (orca) assert.equal(open.position, orcaPositionAddress(mint));
  }
});

test('Range um den Preis, Tausch ins Verhältnis, Liquidität aus dem Budget', () => {
  const pool = parseOrcaPool(orcaPool.address, raw(orcaPool).data);
  const range = rangeAround(pool, 5, 5);
  assert.ok(range.tickLower <= pool.tickCurrent && pool.tickCurrent < range.tickUpper, 'der Preis liegt drin');
  assert.equal(range.tickLower % pool.tickSpacing, 0);
  assert.equal(range.tickUpper % pool.tickSpacing, 0);
  // −5 % are about 513 ticks below, +5 % about 488 above
  assert.ok(Math.abs(pool.tickCurrent - range.tickLower - 513) <= pool.tickSpacing + 1);
  assert.ok(Math.abs(range.tickUpper - pool.tickCurrent - 488) <= pool.tickSpacing + 1);
  const narrow = rangeAround(pool, 0.001, 0.001);
  assert.ok(narrow.tickUpper - narrow.tickLower >= pool.tickSpacing && narrow.tickLower <= pool.tickCurrent && pool.tickCurrent < narrow.tickUpper);

  const lower = sqrtPriceAtTick(range.tickLower, 'orca');
  const upper = sqrtPriceAtTick(range.tickUpper, 'orca');
  const onlyA = swapForRange(pool.sqrtPrice, lower, upper, 10n ** 10n, 0n)!;
  assert.equal(onlyA.sell, 'A');
  assert.ok(onlyA.amount > 0n && onlyA.amount < 10n ** 10n);
  const onlyB = swapForRange(pool.sqrtPrice, lower, upper, 0n, 10n ** 12n)!;
  assert.equal(onlyB.sell, 'B');
  // after a swap at the pool's price the split fits: nothing more to swap
  const p = (Number(pool.sqrtPrice) / 2 ** 64) ** 2;
  const a = 10n ** 10n - onlyA.amount;
  const b = BigInt(Math.floor(Number(onlyA.amount) * p));
  assert.equal(swapForRange(pool.sqrtPrice, lower, upper, a, b), undefined);
  const deposit = depositAmounts('orca', pool.sqrtPrice, range.tickLower, range.tickUpper, a, b);
  assert.ok(deposit.liquidity > 0n && deposit.needA <= a && deposit.needB <= b);
  assert.ok(deposit.needA * 100n >= a * 95n || deposit.needB * 100n >= b * 95n, 'fast alles kommt hinein');
});

test('Eigene Simulation: mehr Token als geplant, ein fremder Besitzer oder zu viel SOL werden abgelehnt', () => {
  const owner = newSolanaKeypair().address;
  const other = newSolanaKeypair().address;
  const mint = 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ';
  const account = (who: string, amount: bigint): RawAccount => {
    const data = new Uint8Array(165);
    data.set(decodeBase58(mint), 0);
    data.set(decodeBase58(who), 32);
    new DataView(data.buffer).setBigUint64(64, amount, true);
    data[108] = 1;
    return { lamports: 2_039_280n, owner: TOKEN_2022_PROGRAM, data, executable: false };
  };
  const wallet = (lamports: bigint): RawAccount => ({ lamports, owner: '11111111111111111111111111111111', data: new Uint8Array(), executable: false });
  const addresses = [owner, associatedTokenAddress(owner, mint, TOKEN_2022_PROGRAM)];
  const before = [wallet(1_000_000_000n), account(owner, 1_000n)];
  checkOwnSimulation(owner, addresses, before, [wallet(999_990_000n), account(owner, 600n)], new Map([[mint, 400n]]), 100_000n);
  assert.throws(() => checkOwnSimulation(owner, addresses, before, [wallet(999_990_000n), account(owner, 500n)], new Map([[mint, 400n]]), 100_000n), SolanaPositionError);
  assert.throws(() => checkOwnSimulation(owner, addresses, before, [wallet(999_990_000n), account(other, 1_000n)], new Map(), 100_000n), /jemand anderem/);
  assert.throws(() => checkOwnSimulation(owner, addresses, before, [wallet(800_000_000n), account(owner, 1_000n)], new Map(), 100_000n), /mehr SOL/);
});

test('Gespeicherte Positionen: kaputte Einträge fallen weg', () => {
  assert.deepEqual(loadSlots(undefined), []);
  assert.deepEqual(loadSlots('{kaputt'), []);
  const slots = loadSlots(
    JSON.stringify([
      { id: 'sol-orca-x', dex: 'orca', pool: orcaPool.address, mint: '', history: [] },
      { id: 'sol-meteora-y', dex: 'meteora', pool: orcaPool.address, mint: '', history: [] },
      { id: 'b', dex: 'phoenix', pool: orcaPool.address },
      null,
    ]),
  );
  assert.deepEqual(
    slots.map((slot) => slot.dex),
    ['orca', 'meteora'],
  );
});

// ---------------------------------------------------------------- the bot on a fake chain

const DECREASE = anchorDiscriminator('global', 'decrease_liquidity_v2');
const INCREASE = anchorDiscriminator('global', 'increase_liquidity_v2');
const RESET = anchorDiscriminator('global', 'reset_position_range');
const OPEN = anchorDiscriminator('global', 'open_position_with_token_extensions');

function startsWith(data: Uint8Array, prefix: Uint8Array): boolean {
  return prefix.every((byte, i) => data[i] === byte);
}

/** An Orca pool whose price fell below the fixture's position, a wallet holding its NFT, and the programs' effects. */
function fakeOrca() {
  const owner = newSolanaKeypair();
  const poolData = new Uint8Array(raw(orcaPool).data);
  const positionData = new Uint8Array(raw(orcaPosition).data);
  const position = parseOrcaPosition(orcaPosition.address, positionData);
  // the price falls 150 ticks below the position: all of it is token A now
  const tick = position.tickLower - 150;
  const sqrt = sqrtPriceAtTick(tick, 'orca');
  const poolView = new DataView(poolData.buffer);
  for (let i = 0; i < 16; i++) poolData[65 + i] = Number((sqrt >> BigInt(8 * i)) & 0xffn);
  poolView.setInt32(81, tickAtSqrtPrice(sqrt, 'orca'), true);
  const pool = parseOrcaPool(orcaPool.address, poolData);
  /** Position accounts by address (the fixture's and the ones the bot opens) and the NFTs in the wallet. */
  const positions = new Map<string, Uint8Array>([[orcaPosition.address, positionData]]);
  const nfts = new Set([position.mint]);
  const setLiquidity = (data: Uint8Array, value: bigint) => {
    for (let i = 0; i < 16; i++) data[72 + i] = Number((value >> BigInt(8 * i)) & 0xffn);
  };
  const state = {
    a: 0n,
    b: 0n,
    sol: 2_000_000_000n,
    /** Other tokens in the wallet (rewards not in the pair). */
    rewards: new Map<string, bigint>(),
    sent: [] as string[],
    crashAfter: '',
    crashed: false,
    signers: [] as (string | undefined)[],
  };
  const decimals = (mint: string) => (mint === USDC_MINT ? 6 : 8);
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
      if (address === orcaPool.address) return { ...raw(orcaPool), data: new Uint8Array(poolData) };
      const held = positions.get(address);
      if (held) return { ...raw(orcaPosition), data: new Uint8Array(held) };
      if (nfts.has(address)) return mintAccount('nft');
      const nft = [...nfts].find((mint) => associatedTokenAddress(owner.address, mint, TOKEN_2022_PROGRAM) === address);
      if (nft) return nftAccount(nft);
      const array = ticks.find((entry) => entry.address === address);
      if (array) return raw(array);
      if ([pool.mintA, pool.mintB, ...pool.rewards.map((reward) => reward.mint)].includes(address)) return mintAccount(address);
      return undefined;
    });
  const rpc = {
    accounts,
    status: async () => ({ confirmed: true, err: null }),
    blockHeight: async () => 1,
    rentExempt: async (bytes: number) => BigInt(bytes + 128) * 2575n,
  };
  const wallet = {
    address: owner.address,
    rpc,
    tokens: { info: async () => new Map([[USDC_MINT, { mint: USDC_MINT, symbol: 'USDC', decimals: 6, program: TOKEN_PROGRAM, usdPrice: 1, verified: true }]]) },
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
  const trader = {
    prepare: async (holding: { mint: string }, _out: string, amount: bigint) => ({ amount, sellA: holding.mint === pool.mintA }),
    swap: async (
      plan: { amount: bigint; sellA: boolean },
      _status: unknown,
      onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void,
    ) => {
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
        opened.set(decodeBase58(orcaPool.address), 8);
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
  return { owner, pool, position, state, wallet, trader, effects, positionData, positions, priceRaw };
}

/** The transactions in order: `first`, then at most two top-ups (swap the rest into the ratio, put it in). */
function assertSent(sent: string[], first: string[]): void {
  assert.deepEqual(sent.slice(0, first.length), first);
  const rest = sent.slice(first.length);
  assert.ok(rest.length <= 4 && rest.every((entry, i) => entry === (i % 2 ? 'increase' : 'swap')), `danach nur Nachlegen: ${rest.join(', ')}`);
}

function memoryStorage() {
  const map = new Map<string, string>();
  return { map, get: (key: string) => map.get(key), set: (key: string, value: string) => void map.set(key, value), remove: (key: string) => void map.delete(key) };
}

function botOn(fake: ReturnType<typeof fakeOrca>, storage: ReturnType<typeof memoryStorage>, clock: { now: number }) {
  const logs: string[] = [];
  const positions = new SolanaPositions({
    storage,
    requester: undefined,
    log: (_level, text) => logs.push(text),
    changed: () => undefined,
    now: () => clock.now,
    quickRetryMs: [1, 1],
  });
  positions.attach(fake.wallet as never, fake.trader as never);
  type Out = { signature: string; lastValid: number; changeA: string; changeB: string; mark?: string; gained?: Record<string, string>; at: number };
  const internal = positions as unknown as {
    send: (
      instructions: Instruction[],
      spend: Map<string, bigint>,
      progress: unknown,
      options: { job?: { out?: Out }; mark?: string; signer?: { address: string } },
    ) => Promise<{ signature: string; changeA: bigint; changeB: bigint }>;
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
    return { signature, changeA, changeB };
  };
  return { positions, logs };
}

test('Bot: Orca-Position außerhalb der Range wird nach 10 Minuten rebalanced (gleiches NFT, neue Range um den Preis)', async () => {
  const fake = fakeOrca();
  const storage = memoryStorage();
  const clock = { now: 1_800_000_000_000 };
  const { positions, logs } = botOn(fake, storage, clock);
  const slot = await positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  positions.update(slot.id, { mode: 'automatisch', rangePercent: 5 });
  const view = positions.view(slot.id)!;
  assert.equal(view.inRange, false);
  assert.ok(view.amountA > 0n && view.amountB === 0n, 'unter der Range: alles Token A');

  await positions.run();
  assert.equal(slot.job, undefined, 'noch nicht: erst 10 Minuten außerhalb');
  assert.ok(slot.outSince);
  clock.now += OUT_OF_RANGE_MS + 1_000;
  await positions.run();
  assert.equal(slot.job, undefined, `fertig (${slot.lastError ?? ''})`);
  assertSent(fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  const after = parseOrcaPosition(orcaPosition.address, fake.positionData);
  assert.equal(slot.mint, fake.position.mint, 'Orca: dasselbe NFT');
  assert.ok(after.tickLower <= fake.pool.tickCurrent && fake.pool.tickCurrent < after.tickUpper, 'neue Range um den Preis');
  assert.ok(after.liquidity > 0n);
  // what stayed in the wallet is the bot's leftover, small against the position
  const price = (Number(fake.pool.sqrtPrice) / 2 ** 64) ** 2;
  const total = Number(view.amountA) * price;
  const left = Number(BigInt(slot.leftoverA ?? '0')) * price + Number(BigInt(slot.leftoverB ?? '0'));
  assert.ok(left / total < 0.005, `Rest ${((left / total) * 100).toFixed(2)} %`);
  assert.equal(left, Number(fake.state.a) * price + Number(fake.state.b), 'der Rest ist genau, was im Wallet liegt');
  assert.ok(logs.some((text) => /Neue Range um den Preis/.test(text)));
  assert.ok(JSON.parse(storage.map.get(SOLANA_POSITIONS_KEY)!)[0].history.length >= 4, 'Verlauf gespeichert');
});

test('Bot: Rewards in einem anderen Token tauscht der Rebalance in den Token des Paars; kleine bleiben im Wallet', async () => {
  const fake = fakeOrca();
  const storage = memoryStorage();
  const clock = { now: 1_800_000_000_000 };
  // two reward tokens the withdraw brings: 5 RWD at 2 $ and 50 DUST at 0.01 $ (both 6 decimals)
  const rwd = newSolanaKeypair().address;
  const dust = newSolanaKeypair().address;
  const prices = new Map([
    [rwd, { symbol: 'RWD', usdPrice: 2 }],
    [dust, { symbol: 'DUST', usdPrice: 0.01 }],
  ]);
  const mintOf = (): RawAccount => {
    const data = new Uint8Array(82);
    data[44] = 6;
    data[45] = 1;
    return { lamports: 1_000_000n, owner: TOKEN_PROGRAM, data, executable: false };
  };
  const accounts = fake.wallet.rpc.accounts;
  fake.wallet.rpc.accounts = async (addresses: string[]) =>
    (await accounts(addresses)).map((account, i) => account ?? (prices.has(addresses[i]!) ? mintOf() : undefined));
  const info = fake.wallet.tokens.info;
  fake.wallet.tokens.info = async () => {
    const map = await info();
    for (const [mint, entry] of prices) map.set(mint, { mint, symbol: entry.symbol, decimals: 6, program: TOKEN_PROGRAM, usdPrice: entry.usdPrice, verified: true } as never);
    return map;
  };
  const balances = fake.wallet.balances;
  fake.wallet.balances = async () => {
    const shown = await balances();
    for (const [mint, amount] of fake.state.rewards) {
      shown.holdings.push({ mint, symbol: prices.get(mint)!.symbol, decimals: 6, amount, uiAmount: Number(amount) / 1e6, accounts: [], verified: true });
    }
    return shown;
  };
  const effects = fake.effects;
  fake.effects = (instructions: Instruction[]) => {
    const count = fake.state.sent.length;
    effects(instructions);
    if (fake.state.sent.slice(count).includes('decrease')) {
      fake.state.rewards.set(rwd, (fake.state.rewards.get(rwd) ?? 0n) + 5_000_000n);
      fake.state.rewards.set(dust, (fake.state.rewards.get(dust) ?? 0n) + 50_000_000n);
    }
  };
  const swapped: { mint: string; out: string; amount: bigint }[] = [];
  const prepare = fake.trader.prepare;
  const swap = fake.trader.swap;
  fake.trader.prepare = (async (holding: { mint: string }, out: string, amount: bigint) =>
    prices.has(holding.mint) ? { amount, reward: holding.mint, out } : prepare(holding, out, amount)) as typeof prepare;
  fake.trader.swap = (async (plan: { amount: bigint; sellA: boolean; reward?: string; out?: string }, status: unknown, onSigned?: (sent: { signature: string; lastValidBlockHeight: number; received: bigint }) => void) => {
    if (!plan.reward) return swap(plan, status, onSigned);
    // 2 $ a token into USDC (6 decimals) less 0.3 %
    assert.equal(plan.out, USDC_MINT, 'in den Token des Paars, von dem das Budget weniger hat (USDC)');
    const received = (plan.amount * 2n * 997n) / 1000n;
    onSigned?.({ signature: 'reward-sig', lastValidBlockHeight: 100, received });
    fake.state.rewards.set(plan.reward, fake.state.rewards.get(plan.reward)! - plan.amount);
    fake.state.b += received;
    fake.state.sent.push('reward-swap');
    swapped.push({ mint: plan.reward, out: plan.out!, amount: plan.amount });
    return { signature: 'reward-sig', source: 'jupiter', received, costLamports: 0n };
  }) as typeof swap;
  const { positions } = botOn(fake, storage, clock);
  const slot = await positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  positions.update(slot.id, { mode: 'automatisch', rangePercent: 5 });
  await positions.run();
  clock.now += OUT_OF_RANGE_MS + 1_000;
  await positions.run();
  assert.equal(slot.job, undefined, `fertig (${slot.lastError ?? ''})`);
  assertSent(fake.state.sent, ['decrease', 'reward-swap', 'swap', 'reset', 'increase']);
  assert.deepEqual(swapped, [{ mint: rwd, out: USDC_MINT, amount: 5_000_000n }], 'nur RWD getauscht, ganz');
  assert.equal(fake.state.rewards.get(rwd), 0n);
  assert.equal(fake.state.rewards.get(dust), 50_000_000n, 'DUST (0,50 $) bleibt im Wallet');
  const texts = slot.history.map((entry) => entry.text);
  assert.ok(texts.some((text) => /Reward in einen Token des Paars getauscht/.test(text)));
  assert.ok(texts.some((text) => /DUST-Reward: weniger als 1 \$ wert, nicht getauscht; er bleibt im Wallet/.test(text)));
  // the reward's USDC went into the position: what stays is the bot's small rest
  const price = (Number(fake.pool.sqrtPrice) / 2 ** 64) ** 2;
  const left = Number(BigInt(slot.leftoverA ?? '0')) * price + Number(BigInt(slot.leftoverB ?? '0'));
  assert.equal(left, Number(fake.state.a) * price + Number(fake.state.b), 'der Rest ist genau, was im Wallet liegt');
});

test('Bot: nach einem Absturz mitten im Rebalance macht er beim nächsten Start dort weiter (ohne doppelte Transaktion)', async () => {
  const fake = fakeOrca();
  const storage = memoryStorage();
  const clock = { now: 1_800_000_000_000 };
  const first = botOn(fake, storage, clock);
  const slot = await first.positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  first.positions.update(slot.id, { mode: 'automatisch' });
  await first.positions.run();
  clock.now += OUT_OF_RANGE_MS + 1_000;
  // the app dies right after the deposit landed, before it noted the end of the job
  fake.state.crashAfter = 'increase';
  void first.positions.run();
  for (let i = 0; i < 1000 && !fake.state.crashed; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(fake.state.crashed);
  const stored = JSON.parse(storage.map.get(SOLANA_POSITIONS_KEY)!)[0];
  assert.equal(stored.job.step, 'deposit');
  assert.ok(stored.job.out?.signature && BigInt(stored.job.out.changeA) < 0n, 'die Transaktion und was sie bewegt, sind gespeichert');

  // a new start: the bot looks at the chain and finishes the job
  clock.now += 60_000;
  const second = botOn(fake, storage, clock);
  const restored = second.positions.list[0]!;
  restored.retryAt = undefined;
  await second.positions.run();
  assert.equal(restored.job, undefined, `fertig (${restored.lastError ?? ''})`);
  assertSent(fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  assert.equal(fake.state.sent.filter((entry) => entry === 'reset').length, 1, 'nichts doppelt gesendet');
  assert.ok(restored.history.some((entry) => /Neue Range/.test(entry.text)));
});

test('Anlegen nur mit USDC: der Bot tauscht ins Verhältnis und legt eine neue Orca-Position um den Preis an', async () => {
  const fake = fakeOrca();
  fake.state.b = 500_000_000n;
  const storage = memoryStorage();
  const clock = { now: 1_800_000_000_000 };
  const { positions, logs } = botOn(fake, storage, clock);
  const steps: string[] = [];
  const slot = await positions.create({ dex: 'orca', pool: fake.pool.address, amountA: 0n, amountB: 500_000_000n, rangePercent: 5, mode: 'automatisch' }, (text) => steps.push(text));
  assertSent(fake.state.sent, ['swap', 'open', 'increase']);
  assert.equal(slot.job, undefined);
  assert.ok(slot.mint && slot.mint !== fake.position.mint, 'ein neues NFT');
  assert.ok(fake.state.signers.includes(slot.mint), 'das neue NFT hat die Transaktion mit unterschrieben');
  const view = await positions.read(slot);
  assert.ok(view.position && view.position.liquidity > 0n && view.inRange && !view.notOwned, 'die neue Position gehört der Wallet und liegt um den Preis');
  // ±5 %: about 513 ticks below the price and 488 above
  assert.ok(Math.abs(view.pool.tickCurrent - view.position.tickLower - 513) <= 4 && Math.abs(view.position.tickUpper - view.pool.tickCurrent - 488) <= 4, 'Range ±5 %');
  // what stayed in the wallet is the leftover of the bot, small against the 500 USDC
  const left = Number(fake.state.a) * fake.priceRaw() + Number(fake.state.b);
  assert.ok(left / 500e6 < 0.005, `Rest ${((left / 500e6) * 100).toFixed(2)} %`);
  // the rest of an opening is the user's money (it stays in the wallet), not the bot's
  assert.equal(slot.leftoverA, undefined);
  assert.equal(slot.leftoverB, undefined);
  assert.equal(JSON.parse(storage.map.get(SOLANA_POSITIONS_KEY)!)[0].mint, slot.mint, 'gespeichert');
  assert.ok(steps.includes('Lege die Position an …'), steps.join(' | '));
  assert.ok(logs.some((text) => /Position angelegt/.test(text)));

  // too little for any liquidity: nothing is opened, and the app says so
  const small = fakeOrca();
  small.state.b = 1n;
  const second = botOn(small, memoryStorage(), clock);
  await assert.rejects(
    second.positions.create({ dex: 'orca', pool: small.pool.address, amountA: 0n, amountB: 1n, rangePercent: 5, mode: 'beobachten' }, () => undefined),
    SolanaPositionError,
  );
  assert.equal(second.positions.list.length, 0, 'kein leerer Eintrag');
  assert.ok(!small.state.sent.includes('open'));
});

test('Mints: der Faktor der angezeigten Menge (Scaled UI Amount) aus dem echten SPYx-Mint, ein neuer Faktor ab seiner Zeit', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/solana-spyx-mint.json', import.meta.url), 'utf8')) as { owner: string; data: string };
  const data = decodeBase64(fixture.data);
  const now = 1_798_000_000;
  assert.equal(mintUiMultiplier(fixture.owner, data, now), 1.0097654634480615);
  const info = mintInfoOf({ lamports: 1n, owner: fixture.owner, data, executable: false }, now * 1000)!;
  assert.equal(info.decimals, 8);
  assert.equal(info.uiMultiplier, 1.0097654634480615);
  assert.equal(info.blocked, undefined);
  // a new multiplier (after a split) counts from its time on: find the extension (type 25) and change it
  const changed = data.slice();
  const view = new DataView(changed.buffer);
  let at = 166;
  while (view.getUint16(at, true) !== 25) at += 4 + view.getUint16(at + 2, true);
  view.setBigInt64(at + 4 + 40, BigInt(now + 3600), true);
  view.setFloat64(at + 4 + 48, 2.0194, true);
  assert.equal(mintUiMultiplier(fixture.owner, changed, now), 1.0097654634480615);
  assert.equal(mintUiMultiplier(fixture.owner, changed, now + 3600), 2.0194);
  // the classic token program and Token-2022 without the extension: no factor
  assert.equal(mintUiMultiplier(TOKEN_PROGRAM, data, now), undefined);
  assert.equal(mintUiMultiplier(TOKEN_2022_PROGRAM, data.slice(0, 166), now), undefined);
});

test('Suche nach Meteora-Positionen: über die Transaktionen der Wallet, merkt sich den Stand, überspringt unlesbare, hält an einer Grenze an', async () => {
  const owner = newSolanaKeypair().address;
  const stranger = newSolanaKeypair().address;
  const pair = newSolanaKeypair().address;
  const mine = newSolanaKeypair().address;
  const theirs = newSolanaKeypair().address;
  const other = newSolanaKeypair().address;
  const head = (who: string) => {
    const data = new Uint8Array(72);
    data.set([117, 176, 212, 199, 245, 180, 133, 182], 0);
    data.set(decodeBase58(pair), 8);
    data.set(decodeBase58(who), 40);
    return { lamports: 1n, owner: 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', data, executable: false };
  };
  // the wallet's transactions, newest first; tx-2 is in a format the node will not give, tx-4 hits a limit once
  let history = ['tx-3', 'tx-2', 'tx-1'];
  let limited = false;
  const reads: string[] = [];
  const rpc = {
    signatures: async (_address: string, options: { until?: string }) => {
      const to = options.until ? history.indexOf(options.until) : -1;
      return history.slice(0, to < 0 ? undefined : to).map((signature) => ({ signature, slot: 1 }));
    },
    transactionAccounts: async (signature: string) => {
      reads.push(signature);
      if (signature === 'tx-2') throw new Error('solana-rpc.publicnode.com: Transaction version (2) is not supported by the requesting client');
      if (signature === 'tx-4' && !limited) {
        limited = true;
        throw new Error('solana-rpc.publicnode.com antwortet mit HTTP 429');
      }
      if (signature === 'tx-1') return [owner, mine, theirs, 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', 'SysvarRent111111111111111111111111111111111'];
      if (signature === 'tx-4') return [owner, other, 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo'];
      return [owner, newSolanaKeypair().address];
    },
    accountHeads: async (addresses: string[]) => addresses.map((address) => (address === mine || address === other ? head(owner) : address === theirs ? head(stranger) : undefined)),
  };
  const storage = memoryStorage();
  const positions = new SolanaPositions({ storage, requester: undefined, log: () => undefined, changed: () => undefined, now: () => 1 });
  positions.attach({ address: owner, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map() } } as never, undefined as never);

  assert.deepEqual(await positions.discover(), [{ dex: 'meteora', mint: mine, pool: pair }], 'nur die eigene Position');
  assert.deepEqual(reads, ['tx-3', 'tx-2', 'tx-1'], 'jede Transaktion einmal, die unlesbare übersprungen');
  const state = JSON.parse(storage.map.get(METEORA_SEARCH_KEY)!);
  assert.equal(state.newest, 'tx-3');
  assert.deepEqual(state.pending, []);

  // later: the found one is looked at again (it was not added), new transactions only; a limit stops for now
  history = ['tx-5', 'tx-4', ...history];
  reads.length = 0;
  assert.deepEqual(await positions.discover(), [{ dex: 'meteora', mint: mine, pool: pair }], 'gemerkte Position wieder dabei');
  assert.deepEqual(reads, ['tx-5', 'tx-4'], 'nur die neuen, an der Grenze angehalten');
  assert.deepEqual(JSON.parse(storage.map.get(METEORA_SEARCH_KEY)!).pending, ['tx-4'], 'tx-4 wartet auf die nächste Suche');
  reads.length = 0;
  const third = await positions.discover();
  assert.deepEqual(reads, ['tx-4']);
  assert.deepEqual(
    third.map((entry) => entry.mint).sort(),
    [mine, other].sort(),
    'beide Positionen der Wallet',
  );
  // another wallet starts from the beginning and finds only its own (in the same transaction)
  positions.attach({ address: stranger, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map() } } as never, undefined as never);
  assert.deepEqual(
    (await positions.discover()).map((entry) => entry.mint),
    [theirs],
    'eine andere Wallet findet nur ihre eigene',
  );
});

test('Suche nach Meteora-Positionen: eine Wallet mit mehr als 1.000 Transaktionen wird Seite für Seite bis zur ersten gelesen', async () => {
  useDelay(async () => undefined);
  try {
    const owner = newSolanaKeypair().address;
    const pair = newSolanaKeypair().address;
    const old = newSolanaKeypair().address;
    const recent = newSolanaKeypair().address;
    const head = () => {
      const data = new Uint8Array(72);
      data.set([117, 176, 212, 199, 245, 180, 133, 182], 0);
      data.set(decodeBase58(pair), 8);
      data.set(decodeBase58(owner), 40);
      return { lamports: 1n, owner: 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo', data, executable: false };
    };
    // 2.500 transactions, newest first; the position of tx-200 is old (the third page), every 100th failed
    let history = Array.from({ length: 2500 }, (_, i) => `tx-${2500 - i}`);
    const pages: { before?: string; until?: string }[] = [];
    const rpc = {
      signatures: async (_address: string, options: { before?: string; until?: string; limit?: number }) => {
        pages.push({ before: options.before, until: options.until });
        const from = options.before ? history.indexOf(options.before) + 1 : 0;
        const to = options.until ? history.indexOf(options.until) : history.length;
        return history.slice(from, Math.min(to, from + (options.limit ?? 1000))).map((signature) => ({ signature, slot: 1, ...(Number(signature.slice(3)) % 100 === 0 && signature !== 'tx-200' ? { failed: true } : {}) }));
      },
      transactionAccounts: async (signature: string) => {
        if (signature === 'tx-200') return [owner, old, 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo'];
        if (signature === 'tx-3001') return [owner, recent, 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo'];
        return [owner];
      },
      accountHeads: async (addresses: string[]) => addresses.map((address) => (address === old || address === recent ? head() : undefined)),
    };
    const storage = memoryStorage();
    const positions = new SolanaPositions({ storage, requester: undefined, log: () => undefined, changed: () => undefined, now: () => 1 });
    positions.attach({ address: owner, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map() } } as never, undefined as never);
    let found: string[] = [];
    let searches = 0;
    while (!found.includes(old) && searches < 40) {
      found = (await positions.discover()).map((entry) => entry.mint);
      searches++;
    }
    assert.deepEqual(found, [old], 'die Position aus der dritten Seite');
    const state = JSON.parse(storage.map.get(METEORA_SEARCH_KEY)!);
    assert.equal(state.newest, 'tx-2500');
    // pages: the newest (later searches only ask for new ones), then two older ones before the last of each, up to the first
    assert.deepEqual(pages[0], { before: undefined, until: undefined });
    assert.deepEqual(pages.filter((page) => page.before), [{ before: 'tx-1501', until: undefined }, { before: 'tx-501', until: undefined }]);
    assert.equal(state.older, undefined, 'bis zur ersten gelesen');
    // 1.200 new ones since (more than a page): the gap is listed down to the newest of before, not further
    history = [...Array.from({ length: 1200 }, (_, i) => `tx-${3700 - i}`), ...history];
    pages.length = 0;
    const olderLeft = () => JSON.parse(storage.map.get(METEORA_SEARCH_KEY)!).older !== undefined;
    for (let i = 0; i < 20 && (!found.includes(recent) || olderLeft()); i++) found = (await positions.discover()).map((entry) => entry.mint);
    assert.ok(found.includes(recent), 'die neue Position in der Lücke');
    assert.deepEqual(pages[0], { before: undefined, until: 'tx-2500' });
    assert.ok(pages.some((page) => page.before === 'tx-2701' && page.until === 'tx-2500'));
    assert.equal(JSON.parse(storage.map.get(METEORA_SEARCH_KEY)!).older, undefined);
  } finally {
    useDelay(undefined);
  }
});

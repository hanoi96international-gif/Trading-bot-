// Solana positions (src/app/solana-positions.ts, src/solana/clmm-plan.ts): real accounts of an Orca pool and
// position and of a Raydium pool (mainnet, 17.12.2026), real answers of Raydium's and Orca's pool APIs, and the bot's
// rebalance of an Orca position on a fake chain that plays the program's effects (also after a crash mid-way).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { silentCause } from '../src/no-connection.ts';
import { useDelay } from '../src/timers.ts';
import { decodeBase58, decodeBase64, publicKeyBytes } from '../src/solana/base.ts';
import { amountsForLiquidity, sqrtPriceAtTick } from '../src/solana/clmm-math.ts';
import { depositAmounts, openPlan, rangeAround, swapForRange, withdrawPlan, collectPlan } from '../src/solana/clmm-plan.ts';
import { newSolanaKeypair } from '../src/solana/keys.ts';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, WSOL_MINT, associatedTokenAddress, mintTransferFeeBps, mintUiMultiplier } from '../src/solana/programs.ts';
import type { RawAccount } from '../src/solana/rpc.ts';
import { MAX_TRANSACTION_BYTES, compileLegacyMessage, unsignedTransaction, type Instruction } from '../src/solana/tx.ts';
import { WHIRLPOOL_PROGRAM, orcaPositionAddress, parseOrcaPool, parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { parseRaydiumPool, parseRaydiumPosition } from '../src/solana/raydium-clmm.ts';
import {
  DEFAULT_WAIT_SECONDS,
  SOLANA_POSITIONS_KEY,
  SolanaPositionError,
  SolanaPositions,
  METEORA_SEARCH_KEY,
  checkOwnSimulation,
  loadSlots,
  afterTransferFee,
  mintInfoOf,
  parseMeteoraPools,
  parseOrcaPools,
  parseRaydiumPools,
  withdrawMinimums,
} from '../src/app/solana-positions.ts';
import { assertSent, botOn, fakeOrca, memoryStorage } from './helpers/fake-orca.ts';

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
  // the protocol keeps 12 % and the fund 4 % of the fee: 84 % of 524.54 $ of the day (Raydium names an APR of 8.22 % on all of it)
  assert.ok(Math.abs(qqq.apr - 8.22 * 0.84) < 1e-6, `${qqq.apr}`);
  assert.ok(Math.abs(qqq.feesUsd1d! - 524.5399286292563 * 0.84) < 1e-6);
  assert.deepEqual(raydium.map((pool) => pool.rate), [661.0195739755976, 659.8691148911442], 'so viele USDC für einen Token');
  const orca = parseOrcaPools(JSON.parse(readFileSync(new URL('./fixtures/orca-pools.json', import.meta.url), 'utf8')));
  assert.ok(orca.length >= 1);
  for (const pool of orca) {
    assert.equal(pool.dex, 'orca');
    assert.ok(pool.tvlUsd > 0 && pool.feeRate > 0 && pool.apr !== undefined);
    assert.ok([pool.mintA, pool.mintB].includes('Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ'));
    // Orca keeps 13 % of the fee
    assert.ok(Math.abs(pool.feesUsd1d! * 36_500 - pool.apr! * pool.tvlUsd) < 1e-3 * pool.tvlUsd);
  }
  assert.deepEqual(orca.map((pool) => pool.rate?.toFixed(6)), ['0.922007', '0.087036']);
  assert.deepEqual(parseRaydiumPools({ data: { data: [{ programId: 'x', id: 'y' }] } }), [], 'fremde Programme fallen weg');
  assert.deepEqual(parseOrcaPools({}), []);
});

test('Pool-Liste von Meteora (echte Antwort): Bin-Schritt, Grundgebühr, was die Anleger bekamen, Mengen wie im Wallet', () => {
  const answer = JSON.parse(readFileSync(new URL('./fixtures/meteora-dlmm-pools.json', import.meta.url), 'utf8')) as { data: any[] };
  const pools = parseMeteoraPools(answer);
  const [sol, spyx, ant, hidden] = pools;
  assert.deepEqual([sol!.dex, sol!.address, sol!.symbolA, sol!.symbolB, sol!.feeRate, sol!.binStep], ['meteora', '5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6', 'SOL', 'USDC', 400, 4]);
  assert.deepEqual([sol!.mintA, sol!.mintB, sol!.createdAt, sol!.held], [WSOL_MINT, USDC_MINT, 1_711_766_862_000, [26_424.551612138, 1_314_884.019558]]);
  // its fees are without the protocol's tenth: 5,917 $ of 14.97 million $ at 0.04 %
  assert.ok(Math.abs(sol!.feesUsd1d! / (sol!.volumeUsd1d! * 0.0004) - 0.99) < 0.02, `${sol!.feesUsd1d}`);
  assert.ok(Math.abs(sol!.apr! - (sol!.feesUsd1d! / sol!.tvlUsd) * 36_500) < 1e-9);
  // amounts with the factor of a scaled token in them (Orca's and Raydium's are without)
  assert.deepEqual([spyx!.symbolA, spyx!.heldAsShown], ['SPYx', true]);
  assert.deepEqual([ant!.symbolA, ant!.feeRate, Math.round(ant!.tvlUsd / 1e6)], ['ANTFUN', 300, 7]);
  // one Meteora hides counts no money there; what lies in it is still said
  assert.deepEqual([hidden!.tvlUsd, hidden!.apr, Math.round(hidden!.held![1])], [0, undefined, 5_021]);
  assert.deepEqual(pools.map((pool) => pool.rate), [61.210205369146145, 11.904413336234397, 0.004631376176282909, 1.00000066095929]);
  // what is broken is left out
  const [entry] = answer.data;
  const broken = [null, {}, { ...entry, address: '0x12' }, { ...entry, token_y: {} }, { ...entry, pool_config: undefined }, { ...entry, pool_config: { ...entry.pool_config, bin_step: 0 } }, { ...entry, tvl: 'viel' }];
  assert.deepEqual([parseMeteoraPools({ data: broken }), parseMeteoraPools({ data: 7 }), parseMeteoraPools(undefined)], [[], [], []]);
  const bare = parseMeteoraPools({ data: [{ ...entry, fees: undefined, volume: null, token_x_amount: null, created_at: null }] })[0]!;
  assert.deepEqual([bare.feesUsd1d, bare.volumeUsd1d, bare.held, bare.apr, bare.createdAt], [undefined, undefined, undefined, undefined, undefined]);
  for (const current_price of [0, null, undefined, 'viel']) assert.ok(!('rate' in parseMeteoraPools({ data: [{ ...entry, current_price }] })[0]!), 'kein Kurs ist nicht null');
});

test('Mints: xStock (Token-2022, Transfer-Hook ohne Programm) geht, ein Hook mit Programm nicht; eine Transfergebühr bis 3 %', () => {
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
  new DataView(fee.buffer).setBigUint64(170 + 98, 1_000n, true);
  const taking = mintInfoOf({ ...usdc!, owner: TOKEN_2022_PROGRAM, data: fee }, 5_000)!;
  assert.deepEqual([taking.blocked, taking.transferFee], [undefined, { bps: 50, max: 1_000n }]);
  assert.ok(taking.goodUntil! > 5_000 && taking.goodUntil! < 5_000 + 3_600_000, 'read again soon: its owner can change the fee');
  assert.deepEqual([mintTransferFeeBps(TOKEN_2022_PROGRAM, fee), mintTransferFeeBps(TOKEN_PROGRAM, fee), mintTransferFeeBps(TOKEN_2022_PROGRAM, usdc!.data), mintTransferFeeBps(TOKEN_2022_PROGRAM, qqqx!.data)], [50, 0, 0, 0]);
  // the program rounds its fee up, at most the cap
  assert.equal(afterTransferFee(10_000n, taking.transferFee), 9_950n);
  assert.equal(afterTransferFee(10_001n, taking.transferFee), 9_950n);
  assert.equal(afterTransferFee(10_000_000n, taking.transferFee), 9_999_000n);
  assert.equal(afterTransferFee(10_000n, undefined), 10_000n);
  // the fee announced for the epoch after next counts already; above 3 % the app stays away
  new DataView(fee.buffer).setUint16(170 + 88, 301, true);
  assert.equal(mintInfoOf({ ...usdc!, owner: TOKEN_2022_PROGRAM, data: fee })!.blocked, 'Der Token nimmt 3,01 % bei jedem Transfer');
  assert.equal(mintTransferFeeBps(TOKEN_2022_PROGRAM, fee), 301, 'the higher of the fee of now and the announced one');
  assert.equal(mintInfoOf({ ...usdc!, owner: 'ComputeBudget111111111111111111111111111111' }), undefined);
});

test('Transfergebühren der Pools auf dem Bildschirm: einmal gelesen, ohne Wallet, nach einem Fehler später noch einmal', async () => {
  const [plain, taking, gone] = [newSolanaKeypair().address, newSolanaKeypair().address, newSolanaKeypair().address];
  const mint = (bps: number): RawAccount => {
    const data = new Uint8Array(166 + 4 + 108);
    data[44] = 6;
    data[165] = 1;
    const view = new DataView(data.buffer);
    view.setUint16(166, 1, true);
    view.setUint16(168, 108, true);
    view.setUint16(170 + 106, bps, true);
    return { lamports: 1n, owner: TOKEN_2022_PROGRAM, data, executable: false };
  };
  const state = { fails: true, bps: 250, asked: [] as string[][] };
  const rpc = {
    accounts: async (addresses: string[]) => {
      state.asked.push(addresses);
      if (state.fails) throw new Error('429');
      return addresses.map((address) => (address === gone ? undefined : mint(address === taking ? state.bps : 0)));
    },
  };
  const clock = { now: 1_800_000_000_000 };
  const positions = new SolanaPositions({ storage: memoryStorage(), rpc, now: () => clock.now, changed: () => undefined } as never);
  let drawn = 0;
  const warm = async () => {
    positions.warmMints([plain, taking, gone, taking], () => drawn++);
    await new Promise((resolve) => setImmediate(resolve));
  };
  await warm();
  assert.equal(positions.transferFeeOf([plain, taking]), undefined);
  state.fails = false;
  await warm();
  assert.equal(state.asked.length, 1, 'nach einem Fehler nicht sofort wieder');
  clock.now += 60_000;
  await warm();
  assert.deepEqual([state.asked[1], drawn], [[plain, taking, gone], 1]);
  assert.deepEqual(positions.transferFeeOf([plain, taking]), { index: 1, bps: 250 });
  assert.equal(positions.transferFeeOf([plain, gone]), undefined);
  await warm();
  assert.equal(state.asked.length, 2, 'bekannte und unbekannte Token nicht noch einmal');
  // the issuer raises the fee: read again after a while, only the token that can take one
  state.bps = 1_000;
  clock.now += 24 * 3_600_000;
  await warm();
  assert.ok(state.asked[2]!.includes(taking) && !state.asked[2]!.includes(gone));
  assert.deepEqual(positions.transferFeeOf([taking, plain]), { index: 0, bps: 1_000 });
});

test('Abziehen: Mindestbeträge unter den Beträgen beim Preis, nicht viel darunter; Pläne passen in eine Transaktion', () => {
  const owner = newSolanaKeypair().address;
  for (const [poolFixture, positionFixture] of [
    [orcaPool, orcaPosition],
    [raydiumPool, raydiumPosition],
  ] as const) {
    const orca = poolFixture.owner === WHIRLPOOL_PROGRAM;
    const pool = orca ? parseOrcaPool(poolFixture.address, raw(poolFixture).data) : parseRaydiumPool('raydium', poolFixture.address, raw(poolFixture).data);
    const position = orca ? parseOrcaPosition(positionFixture.address, raw(positionFixture).data) : parseRaydiumPosition('raydium', positionFixture.address, raw(positionFixture).data);
    const now = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(position.tickLower, pool.dex), sqrtPriceAtTick(position.tickUpper, pool.dex), position.liquidity, false);
    const minimum = withdrawMinimums(pool, position);
    const fee = { bps: 50, max: 1n << 60n };
    const taken = withdrawMinimums(pool, position, { a: fee });
    assert.deepEqual([taken.a, taken.b], [afterTransferFee(minimum.a, fee), minimum.b], `${pool.dex}: nach der Transfergebühr`);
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

test('Bot: Orca-Position außerhalb der Range wird nach der Wartezeit rebalanced (gleiches NFT, neue Range um den Preis)', async () => {
  const fake = fakeOrca();
  const storage = memoryStorage();
  const clock = { now: 1_800_000_000_000 };
  const { positions, logs } = botOn(fake, storage, clock);
  const slot = await positions.add({ dex: 'orca', mint: fake.position.mint, pool: fake.pool.address });
  positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  const view = positions.view(slot.id)!;
  assert.equal(view.inRange, false);
  assert.ok(view.amountA > 0n && view.amountB === 0n, 'unter der Range: alles Token A');

  await positions.run();
  assert.equal(slot.job, undefined, 'noch nicht: erst die Wartezeit außerhalb');
  assert.ok(slot.outSince);
  clock.now += DEFAULT_WAIT_SECONDS * 1000 + 1_000;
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
  // the next start knows the pair before anything is read
  const name = positions.label(slot);
  const { positions: next } = botOn(fake, storage, clock);
  assert.match(name, new RegExp(`^${view.tokenA.symbol}/${view.tokenB.symbol} `));
  assert.deepEqual([next.view(slot.id), next.label(next.list[0]!)], [undefined, name]);
});

/** A rebalance whose withdraw brings two rewards; `offer` plays the best way for them (undefined: nobody answers). */
async function rebalanceWithRewards(offer: () => number | undefined) {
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
  const asked = { times: 0 };
  const rewardOffer = (amount: bigint) => {
    asked.times++;
    const share = offer();
    if (share === undefined) throw new Error('Kein Angebot: Jupiter antwortet nicht', silentCause());
    return (amount * 2n * BigInt(Math.round(share * 1000))) / 1000n;
  };
  const prepare = fake.trader.prepare;
  const swap = fake.trader.swap;
  fake.trader.prepare = (async (holding: { mint: string }, out: string, amount: bigint) =>
    prices.has(holding.mint) ? { amount, reward: holding.mint, out, quotes: [{ outAmount: rewardOffer(amount) }] } : prepare(holding, out, amount)) as typeof prepare;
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
  positions.update(slot.id, { mode: 'automatisch', range: { below: 5, above: 5 } });
  await positions.run();
  clock.now += DEFAULT_WAIT_SECONDS * 1000 + 1_000;
  await positions.run();
  return { fake, clock, positions, slot, swapped, asked, rwd, dust };
}

test('Bot: Rewards, für die es keinen guten Preis gibt, bleiben im Wallet; schweigt der Tauschdienst, fragt er nach einer Pause noch einmal', async () => {
  const bad = await rebalanceWithRewards(() => 0.5);
  assert.equal(bad.slot.job, undefined, bad.slot.lastError);
  assertSent(bad.fake.state.sent, ['decrease', 'swap', 'reset', 'increase']);
  assert.equal(bad.fake.state.rewards.get(bad.rwd), 5_000_000n, 'RWD bleibt');
  assert.ok(bad.slot.history.some((entry) => /RWD-Reward: Der Tausch von RWD läge 50 % unter dem Marktkurs und unterblieb; er bleibt im Wallet\./.test(entry.text)), bad.slot.history.map((entry) => entry.text).join('\n'));
  // nobody answers at first: the reward is not given up for it
  let answers = false;
  const quiet = await rebalanceWithRewards(() => (answers ? 0.997 : undefined));
  assert.equal(quiet.slot.job?.step, 'reward');
  answers = true;
  quiet.clock.now += 3_600_000;
  await quiet.positions.run();
  assert.equal(quiet.slot.job, undefined, quiet.slot.lastError);
  assert.equal(quiet.swapped.length, 1);
  // it stays silent: the position does not wait for ever
  const gone = await rebalanceWithRewards(() => undefined);
  gone.clock.now += 3_600_000;
  await gone.positions.run();
  assert.equal(gone.slot.job, undefined, gone.slot.lastError);
  assert.deepEqual([gone.asked.times, gone.swapped.length], [6, 0]);
});

test('Bot: Rewards in einem anderen Token tauscht der Rebalance in den Token des Paars; kleine bleiben im Wallet', async () => {
  const { fake, slot, swapped, rwd, dust } = await rebalanceWithRewards(() => 0.997);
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
  clock.now += DEFAULT_WAIT_SECONDS * 1000 + 1_000;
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
  positions.attach({ address: owner, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map(), known: () => undefined } } as never, undefined as never);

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
  positions.attach({ address: stranger, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map(), known: () => undefined } } as never, undefined as never);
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
    positions.attach({ address: owner, rpc, tokenAccounts: async () => [], tokens: { info: async () => new Map(), known: () => undefined } } as never, undefined as never);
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

test('Pool-Finder: Schweigt Jupiter, werden Kurse und Logos der gezeigten Solana-Pools noch einmal gefragt, sonst nur einmal', async () => {
  const [a, b] = [newSolanaKeypair().address, newSolanaKeypair().address];
  let now = 1_000_000;
  let silent = true;
  const asked: string[][] = [];
  const tokens = {
    info: async (mints: string[]) => {
      asked.push(mints);
      if (silent) throw new Error('Jupiter antwortet mit HTTP 503.');
      return new Map();
    },
    known: (mint: string) => (silent ? undefined : { mint, symbol: 'JUP', logoUrl: 'https://static.datapi.jup.ag/token-icons/x' }),
    unchecked: () => (silent ? undefined : false),
  };
  const positions = new SolanaPositions({ storage: memoryStorage(), requester: undefined, tokens: tokens as never, log: () => undefined, changed: () => undefined, now: () => now });
  let drawn = 0;
  const ask = async () => {
    positions.warmPrices([a, b], () => drawn++);
    await new Promise(setImmediate);
    now += 31_000;
  };
  await ask();
  assert.equal(positions.logoOf(a), undefined);
  silent = false;
  await ask();
  await ask();
  assert.deepEqual([asked.length, drawn], [2, 1]);
  assert.match(positions.logoOf(a)!, /^https:/);
});

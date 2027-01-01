// The app's position instructions (src/solana/clmm-plan.ts) against the real programs of Orca, Raydium, Byreal and
// PancakeSwap (LiteSVM, mainnet snapshot of their pools, some with wrapped SOL): open, fees as computed, increase, out of
// range, withdraw, move (Orca) or reopen (the others), close. Amounts are checked to the unit at the pools' vaults.
// Before: NODE_USE_ENV_PROXY=1 npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import type { ClmmDex, ClmmPool, ClmmPosition, TickGrowth } from '../src/solana/clmm.ts';
import { pendingEarnings } from '../src/solana/clmm.ts';
import { alignTick, amountsForLiquidity, priceOfSqrt, sqrtPriceAtTick, tickArrayStart } from '../src/solana/clmm-math.ts';
import { type PositionKeys, collectPlan, depositAmounts, increasePlan, openPlan, rangeAround, resetPlan, withdrawPlan } from '../src/solana/clmm-plan.ts';
import { type SolanaKeypair, newSolanaKeypair } from '../src/solana/keys.ts';
import {
  TOKEN_2022_PROGRAM,
  WSOL_MINT,
  associatedTokenAddress,
  createAssociatedTokenAccountIdempotent,
  setComputeUnitLimit,
  syncNative,
  transferSol,
} from '../src/solana/programs.ts';
import {
  type RaydiumDex,
  RAYDIUM_TICKS_PER_ARRAY,
  growthOfArray,
  parseRaydiumPool,
  parseRaydiumPosition,
  raydiumTickArrayAddress,
  raydiumRangeAccounts,
  raydiumTickGrowth,
} from '../src/solana/raydium-clmm.ts';
import { type Instruction, addSignature, compileLegacyMessage, parseTransaction, signTransaction, unsignedTransaction } from '../src/solana/tx.ts';
import { ORCA_TICKS_PER_ARRAY, orcaTickArrayAddress, orcaTickGrowth, parseOrcaPool, parseOrcaPosition } from '../src/solana/whirlpool.ts';
import { poolSwap, swapStops } from './solana-swaps.ts';
import { DEX_NAMES, afterTransferFee, mintInfoOf } from '../src/app/solana-positions.ts';
import { SOLANA_PROGRAMS, SvmChain, TEST_POOLS } from './solana-svm.ts';

let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(SOLANA_PROGRAMS);

function send(payer: SolanaKeypair, instructions: Instruction[], signers: SolanaKeypair[] = []): string {
  return chain.send(payer, instructions, signers);
}

function readPool(address: string, dex: ClmmDex): ClmmPool {
  const data = chain.get(address)!.data;
  return dex === 'orca' ? parseOrcaPool(address, data) : parseRaydiumPool(dex, address, data);
}

function readPosition(address: string, dex: ClmmDex): ClmmPosition {
  const data = chain.get(address)!.data;
  return dex === 'orca' ? parseOrcaPosition(address, data) : parseRaydiumPosition(dex, address, data);
}

function tickGrowth(pool: ClmmPool, tick: number): TickGrowth {
  const perArray = pool.dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY;
  const start = tickArrayStart(tick, pool.tickSpacing, perArray);
  const address = pool.dex === 'orca' ? orcaTickArrayAddress(pool.address, start) : raydiumTickArrayAddress(pool.dex, pool.address, start);
  const data = chain.get(address)!.data;
  const growth = pool.dex === 'orca' ? orcaTickGrowth(data, tick, pool.tickSpacing) : raydiumTickGrowth(data, tick, pool.tickSpacing);
  assert.ok(growth, `Tick ${tick} im Tick-Array`);
  return growth;
}

function fund(owner: SolanaKeypair, mint: string, program: string, amount: bigint): void {
  chain.fund(owner, mint, program, amount);
}

/** What the wallet holds of a token: SOL counts its lamports (wrapped SOL is unwrapped after each plan). */
function held(owner: string, mint: string, program: string): bigint {
  return mint === WSOL_MINT ? chain.get(owner)!.lamports : chain.tokenAmount(associatedTokenAddress(owner, mint, program));
}

function reviveRaydiumRewards(address: string, dex: RaydiumDex): void {
  chain.reviveRaydiumRewards(address, dex);
}

/** What a token keeps of a transfer (QUANTUM: 0.5 %). */
const feeOf = (mint: string) => mintInfoOf({ owner: chain.get(mint)!.owner, data: chain.get(mint)!.data } as never)!.transferFee;

/** The deposit a budget pays for as the bot computes it: what arrives in the pool, at most the budget leaves the wallet. */
function depositFor(pool: ClmmPool, lower: number, upper: number, a: bigint, b: bigint): ReturnType<typeof depositAmounts> {
  const arrives = [afterTransferFee(a, feeOf(pool.mintA)), afterTransferFee(b, feeOf(pool.mintB))] as const;
  return { ...depositAmounts(pool.dex, pool.sqrtPrice, lower, upper, ...arrives), maxA: a, maxB: b };
}

async function scenario(name: string, dex: ClmmDex, address: string, feesIn?: 'A' | 'B'): Promise<void> {
  if (dex !== 'orca') reviveRaydiumRewards(address, dex);
  if (dex === 'byreal') chain.steadyByrealFee(address);
  const owner = newSolanaKeypair();
  chain.airdrop(owner.address, 20_000_000_000n);
  let pool = readPool(address, dex);
  const programA = chain.get(pool.mintA)!.owner;
  const programB = chain.get(pool.mintB)!.owner;
  const decimalsA = pool.decimalsA ?? chain.get(pool.mintA)!.data[44];
  const decimalsB = pool.decimalsB ?? chain.get(pool.mintB)!.data[44];
  const label = `${name} (${DEX_NAMES[dex]})`;
  const vault = () => ({ a: chain.tokenAmount(pool.vaultA), b: chain.tokenAmount(pool.vaultB) });
  // budget: half a percent of what the pool holds of each token
  const budgetA = vault().a / 200n;
  const budgetB = vault().b / 200n;
  for (const [mint, program, amount] of [
    [pool.mintA, programA, budgetA],
    [pool.mintB, programB, budgetB],
  ] as const) {
    if (mint === WSOL_MINT) chain.airdrop(owner.address, amount);
    else fund(owner, mint, program, amount);
  }
  const rewardPrograms = new Map(pool.rewards.map((reward) => [reward.mint, chain.get(reward.mint)!.owner]));

  // open ±2 % around the price
  const range = rangeAround(pool, 2, 2);
  const deposit = depositFor(pool, range.tickLower, range.tickUpper, budgetA, budgetB);
  const mint = newSolanaKeypair();
  const opened = openPlan({ owner: owner.address, pool, programA, programB, ...deposit, mint: mint.address, ...range });
  let before = vault();
  send(owner, opened.instructions, [mint]);
  let after = vault();
  let position = readPosition(opened.position, dex);
  assert.equal(position.liquidity, deposit.liquidity);
  assert.equal(position.tickLower, range.tickLower);
  assert.equal(position.tickUpper, range.tickUpper);
  assert.equal(position.pool, pool.address);
  assert.equal(after.a - before.a, deposit.needA, 'Token A wie berechnet');
  assert.equal(after.b - before.b, deposit.needB, 'Token B wie berechnet');
  const nftAccount = associatedTokenAddress(owner.address, mint.address, TOKEN_2022_PROGRAM);
  assert.equal(chain.tokenAmount(nftAccount), 1n);
  if (pool.mintA === WSOL_MINT || pool.mintB === WSOL_MINT) {
    assert.equal(chain.get(associatedTokenAddress(owner.address, WSOL_MINT)), undefined, 'kein Wrapped-SOL-Konto übrig');
  }
  const frozen = chain.get(nftAccount)!.data[108] === 2;
  ok(`${label}: angelegt ±2 % (Ticks ${range.tickLower}…${range.tickUpper}), Beträge genau wie berechnet${frozen ? ', NFT gesperrt' : ''}`);

  const keys = (): PositionKeys => ({
    owner: owner.address,
    pool,
    programA,
    programB,
    position,
    nftAccount,
    nftProgram: TOKEN_2022_PROGRAM,
    rewardPrograms,
  });

  // a stranger trades both ways inside the range: fees for the position
  const trader = newSolanaKeypair();
  chain.airdrop(trader.address, 5_000_000_000n);
  fund(trader, pool.mintA, programA, vault().a * 20n);
  fund(trader, pool.mintB, programB, vault().b * 20n);
  const exists = (account: string) => chain.get(account) !== undefined;
  const swap = (aToB: boolean, amount: bigint, sqrtPriceLimit?: bigint) => {
    pool = readPool(address, dex);
    send(trader, [setComputeUnitLimit(1_400_000), poolSwap({ owner: trader.address, pool, programA, programB, aToB, amount, exists, sqrtPriceLimit })]);
    pool = readPool(address, dex);
  };
  // at most ±1 % from here: a pool can be thin on the day of the snapshot
  const center = pool.sqrtPrice;
  for (let i = 0; i < 3; i++) {
    swap(true, budgetA / 2n, (center * 9_950n) / 10_000n);
    swap(false, budgetB / 2n, (center * 10_050n) / 10_000n);
  }
  assert.ok(pool.tickCurrent >= range.tickLower && pool.tickCurrent < range.tickUpper, 'Preis noch im Bereich');

  // fees and rewards as the app computes them = what collecting pays
  chain.setTime(chain.time + 3_600);
  pool = readPool(address, dex);
  position = readPosition(opened.position, dex);
  const pending = pendingEarnings(pool, position, tickGrowth(pool, position.tickLower), tickGrowth(pool, position.tickUpper), BigInt(chain.time));
  assert.deepEqual([pending.feeA > 0n, pending.feeB > 0n], [feesIn !== 'B', feesIn !== 'A'], `Gebühren in ${feesIn ? `Token ${feesIn} allein` : 'beiden Token'}`);
  for (const reward of pending.rewards) assert.ok(reward.amount > 0n || !pool.rewards.some((r) => r.mint === reward.mint && r.emissionsPerSecondX64 > 0n), `Reward ${reward.mint} offen`);
  before = vault();
  const rewardsBefore = pool.rewards.map((reward) => chain.tokenAmount(reward.vault));
  send(owner, collectPlan(keys()));
  after = vault();
  assert.equal(before.a - after.a, pending.feeA, 'Gebühren A wie berechnet');
  assert.equal(before.b - after.b, pending.feeB, 'Gebühren B wie berechnet');
  pool.rewards.forEach((reward, i) => {
    const paid = rewardsBefore[i] - chain.tokenAmount(reward.vault);
    // the program rounds once per update; the app's estimate may be one unit above
    assert.ok(paid <= pending.rewards[i].amount && pending.rewards[i].amount - paid <= 1n, `Reward ${reward.mint} wie berechnet (${paid} zu ${pending.rewards[i].amount})`);
  });
  const rewardText = pool.rewards.length ? `, ${pool.rewards.length} Reward(s) wie berechnet` : '';
  ok(`${label}: Gebühren abgeholt genau wie berechnet (${pending.feeA} A, ${pending.feeB} B)${rewardText}`);

  // increase with what is left in the wallet (keeping SOL for fees and rent)
  pool = readPool(address, dex);
  position = readPosition(opened.position, dex);
  const reserve = 100_000_000n;
  const spareA = pool.mintA === WSOL_MINT ? budgetA / 4n : held(owner.address, pool.mintA, programA);
  const spareB = pool.mintB === WSOL_MINT ? budgetB / 4n : held(owner.address, pool.mintB, programB);
  assert.ok(chain.get(owner.address)!.lamports > reserve);
  const more = depositFor(pool, position.tickLower, position.tickUpper, spareA, spareB);
  before = vault();
  send(owner, increasePlan(keys(), { owner: owner.address, pool, programA, programB, ...more }));
  after = vault();
  const liquidityBefore = position.liquidity;
  position = readPosition(opened.position, dex);
  assert.equal(position.liquidity, liquidityBefore + more.liquidity);
  assert.equal(after.a - before.a, more.needA);
  assert.equal(after.b - before.b, more.needB);
  ok(`${label}: erhöht, Beträge genau wie berechnet`);

  // large sales move the price below the range
  for (const stop of swapStops(pool, sqrtPriceAtTick(position.tickLower - 3 * pool.tickSpacing, dex))) swap(true, vault().a * 5n, stop);
  assert.ok(pool.tickCurrent < position.tickLower, 'Preis unter dem Bereich');
  pool = readPool(address, dex);
  position = readPosition(opened.position, dex);
  const fees = pendingEarnings(pool, position, tickGrowth(pool, position.tickLower), tickGrowth(pool, position.tickUpper), BigInt(chain.time));
  const out = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(position.tickLower, dex), sqrtPriceAtTick(position.tickUpper, dex), position.liquidity, false);
  assert.equal(out.b, 0n, 'unter dem Bereich nur Token A');
  before = vault();
  const close = dex !== 'orca';
  send(owner, withdrawPlan(keys(), afterTransferFee(out.a, feeOf(pool.mintA)), 0n, close));
  after = vault();
  assert.equal(before.a - after.a, out.a + fees.feeA, 'abgezogen A wie berechnet (mit Gebühren)');
  assert.equal(before.b - after.b, fees.feeB, 'abgezogen B: nur Gebühren');
  if (close) {
    assert.equal(chain.get(opened.position), undefined, 'Positionskonto geschlossen');
    assert.equal(chain.get(nftAccount), undefined, 'NFT-Konto geschlossen');
    assert.equal(chain.get(mint.address), undefined, 'NFT verbrannt');
  } else {
    position = readPosition(opened.position, dex);
    assert.equal(position.liquidity, 0n);
    assert.equal(position.feeOwedA + position.feeOwedB, 0n);
  }
  ok(`${label}: Preis unter dem Bereich, alles abgezogen genau wie berechnet${close ? ', Position geschlossen' : ', Position bleibt leer offen'}`);

  // new range around the new price with token A only (no swap here: a range above the price takes only A)
  pool = readPool(address, dex);
  // the range starts above the price (and above the band of depositAmounts) for a deposit of A alone
  const lower = alignTick(pool.tickCurrent + Math.max(30, 2 * pool.tickSpacing), pool.tickSpacing, 'up');
  const upper = lower + Math.max(4 * pool.tickSpacing, alignTick(300, pool.tickSpacing, 'up'));
  const amountA = out.a / 2n;
  const again = depositFor(pool, lower, upper, amountA, 0n);
  assert.ok(again.liquidity > 0n && again.needB === 0n);
  before = vault();
  let positionAddress: string;
  let nft = nftAccount;
  if (dex === 'orca') {
    send(owner, resetPlan(keys(), { owner: owner.address, pool, programA, programB, ...again, tickLower: lower, tickUpper: upper }));
    positionAddress = opened.position;
  } else {
    const mint2 = newSolanaKeypair();
    const reopened = openPlan({ owner: owner.address, pool, programA, programB, ...again, mint: mint2.address, tickLower: lower, tickUpper: upper });
    send(owner, reopened.instructions, [mint2]);
    positionAddress = reopened.position;
    nft = associatedTokenAddress(owner.address, mint2.address, TOKEN_2022_PROGRAM);
  }
  after = vault();
  position = readPosition(positionAddress, dex);
  assert.equal(position.tickLower, lower);
  assert.equal(position.tickUpper, upper);
  assert.equal(position.liquidity, again.liquidity);
  assert.equal(after.a - before.a, again.needA);
  assert.equal(after.b - before.b, 0n);
  ok(`${label}: ${dex === 'orca' ? 'leere Position in den neuen Bereich verschoben (gleiches NFT)' : 'neue Position im neuen Bereich'}, Beträge genau wie berechnet`);

  // far range: the tick arrays there are missing (not in the snapshot) and are created on the way
  pool = readPool(address, dex);
  const farLower = tickArrayStart(pool.tickCurrent, pool.tickSpacing, dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY) + 20 * pool.tickSpacing * (dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY);
  const farUpper = farLower + 8 * pool.tickSpacing;
  const farStart = tickArrayStart(farLower, pool.tickSpacing, dex === 'orca' ? ORCA_TICKS_PER_ARRAY : RAYDIUM_TICKS_PER_ARRAY);
  const farArray = dex === 'orca' ? orcaTickArrayAddress(pool.address, farStart) : raydiumTickArrayAddress(dex, pool.address, farStart);
  assert.equal(chain.get(farArray), undefined, 'Tick-Array fehlt noch');
  const far = depositFor(pool, farLower, farUpper, out.a / 10n, 0n);
  const mint3 = newSolanaKeypair();
  const needed = dex === 'orca' ? [] : raydiumRangeAccounts(pool, farLower, farUpper);
  assert.ok(needed.every((account) => chain.get(account.address) === undefined), 'noch keins der Konten des Bereichs');
  const farPlan = openPlan({ owner: owner.address, pool, programA, programB, ...far, mint: mint3.address, tickLower: farLower, tickUpper: farUpper });
  send(owner, farPlan.instructions, [mint3]);
  assert.ok(chain.get(farArray), 'Tick-Array angelegt');
  for (const { address: made, bytes } of needed) assert.equal(chain.get(made)?.data.length, bytes, 'Konto des Bereichs so groß, wie die App seine Miete rechnet');
  // a second range in the same array: where arrays grow, this one grows by what the app reckons
  if (dex !== 'orca') {
    const [lower2, upper2] = [farLower + 16 * pool.tickSpacing, farUpper + 16 * pool.tickSpacing];
    const [array, ...range] = raydiumRangeAccounts(pool, lower2, upper2);
    const before2 = chain.get(array!.address)!.data.length;
    const grows = growthOfArray(chain.get(array!.address)!.data, array!.ticks ?? [], pool.tickSpacing);
    assert.equal(grows > 0, dex === 'byreal');
    const mint4 = newSolanaKeypair();
    const plan4 = openPlan({ owner: owner.address, pool, programA, programB, ...depositFor(pool, lower2, upper2, out.a / 20n, 0n), mint: mint4.address, tickLower: lower2, tickUpper: upper2 });
    send(owner, plan4.instructions, [mint4]);
    assert.equal(chain.get(array!.address)!.data.length - before2, grows, 'Tick-Array gewachsen wie gerechnet');
    for (const { address: made, bytes } of range) assert.equal(chain.get(made)?.data.length, bytes);
    position = readPosition(plan4.position, dex);
    const take = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(lower2, dex), sqrtPriceAtTick(upper2, dex), position.liquidity, false);
    send(owner, withdrawPlan({ ...keys(), position, nftAccount: associatedTokenAddress(owner.address, mint4.address, TOKEN_2022_PROGRAM) }, afterTransferFee(take.a, feeOf(pool.mintA)), 0n, true));
    ok(`${label}: Konten des Bereichs so groß wie gerechnet (${needed.map(({ bytes }) => bytes).join(' und ')} Bytes${grows ? `, für zwei Ticks mehr ${grows}` : ''})`);
  }
  assert.equal(readPosition(farPlan.position, dex).liquidity, far.liquidity);
  ok(`${label}: Bereich weit über dem Preis, fehlendes Tick-Array beim Anlegen erstellt`);

  // close both: everything out, NFT burnt, rent back
  for (const [address2, nftAddress, mintAddress] of [
    [positionAddress, nft, readPosition(positionAddress, dex).mint],
    [farPlan.position, associatedTokenAddress(owner.address, mint3.address, TOKEN_2022_PROGRAM), mint3.address],
  ] as const) {
    pool = readPool(address, dex);
    position = readPosition(address2, dex);
    const lamports = chain.get(owner.address)!.lamports;
    const take = amountsForLiquidity(pool.sqrtPrice, sqrtPriceAtTick(position.tickLower, dex), sqrtPriceAtTick(position.tickUpper, dex), position.liquidity, false);
    send(owner, withdrawPlan({ ...keys(), position, nftAccount: nftAddress }, afterTransferFee(take.a, feeOf(pool.mintA)), afterTransferFee(take.b, feeOf(pool.mintB)), true));
    assert.equal(chain.get(address2), undefined);
    assert.equal(chain.get(nftAddress), undefined);
    assert.equal(chain.get(mintAddress), undefined);
    assert.ok(chain.get(owner.address)!.lamports > lamports, 'Miete zurück');
  }
  const price = priceOfSqrt(pool.sqrtPrice, decimalsA, decimalsB);
  ok(`${label}: beide Positionen aufgelöst und geschlossen, Miete zurück (Preis jetzt ${price.toPrecision(5)})`);
}

const pools: Record<string, { dex: ClmmDex; address: string; feesIn?: 'A' | 'B' }> = TEST_POOLS;
for (const [name, { dex, address, feesIn }] of Object.entries(pools)) if (!process.env.ONLY || process.env.ONLY.split(',').includes(name)) await scenario(name, dex, address, feesIn);
console.log(`${passed} Prüfungen grün`);

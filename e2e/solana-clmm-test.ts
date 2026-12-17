// Raydium CLMM against the real program (LiteSVM, mainnet snapshot of the QQQx/USDC pool): the app's own
// instructions open a position, collect fees, take liquidity out and close it. Before: npx tsx e2e/solana-artefakte.ts
import assert from 'node:assert/strict';
import { SolanaRpc } from '../src/solana/rpc.ts';
import { newSolanaKeypair, type SolanaKeypair } from '../src/solana/keys.ts';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, USDC_MINT, associatedTokenAddress, createAssociatedTokenAccountIdempotent, setComputeUnitLimit } from '../src/solana/programs.ts';
import * as clmm from '../src/solana/raydium-clmm.ts';
import { type Instruction, compileLegacyMessage, signWithAll } from '../src/solana/tx.ts';
import { RAYDIUM_PROGRAMS, SvmChain, TEST_POOLS } from './solana-svm.ts';

const QQQX = 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ';
let passed = 0;
function ok(name: string): void {
  passed++;
  console.log(`✔ ${name}`);
}

const chain = new SvmChain(RAYDIUM_PROGRAMS);
const rpc = new SolanaRpc(chain.post, ['http://svm']);
const wallet = newSolanaKeypair();
chain.airdrop(wallet.address, 10_000_000_000n);

function send(instructions: Instruction[], signers: SolanaKeypair[] = []): string {
  const message = compileLegacyMessage(wallet.address, [setComputeUnitLimit(600_000), ...instructions], chain.svm.latestBlockhash());
  return chain.execute(signWithAll(message, [wallet, ...signers]));
}

async function readPool(address: string): Promise<clmm.ClmmPool> {
  const [account] = await rpc.accounts([address]);
  return clmm.parsePool(address, account!.data);
}

async function main(): Promise<void> {
  // the layouts match the real accounts
  const pool = await readPool(TEST_POOLS.qqqx);
  assert.equal(pool.mint0, QQQX);
  assert.equal(pool.mint1, USDC_MINT);
  const tokens: clmm.PoolTokens = { pool, program0: TOKEN_2022_PROGRAM, program1: TOKEN_PROGRAM };
  const [account0, account1] = clmm.walletTokenAccounts(wallet.address, tokens);
  send([
    createAssociatedTokenAccountIdempotent(wallet.address, wallet.address, QQQX, TOKEN_2022_PROGRAM),
    createAssociatedTokenAccountIdempotent(wallet.address, wallet.address, USDC_MINT, TOKEN_PROGRAM),
  ]);
  chain.setTokenAmount(account0, 10n * 10n ** 8n); // 10 QQQx
  chain.setTokenAmount(account1, 10_000n * 10n ** 6n); // 10,000 USDC
  ok('Wallet mit QQQx (Token-2022) und USDC');

  // open ±2 % around the price with all USDC and as much QQQx as fits
  const price = clmm.priceOf(pool.sqrtPriceX64, pool.decimals0, pool.decimals1);
  const tickLower = clmm.tickForPrice(price * 0.98, pool.decimals0, pool.decimals1, pool.tickSpacing);
  const tickUpper = clmm.tickForPrice(price * 1.02, pool.decimals0, pool.decimals1, pool.tickSpacing);
  const liquidity = clmm.liquidityForAmounts(pool.tickCurrent, pool.sqrtPriceX64, tickLower, tickUpper, 10n * 10n ** 8n, 3_000n * 10n ** 6n);
  const [need0, need1] = clmm.amountsForLiquidity(pool.tickCurrent, pool.sqrtPriceX64, tickLower, tickUpper, liquidity, true);
  const nft = newSolanaKeypair();
  send(
    [clmm.openPositionInstruction({ owner: wallet.address, nftMint: nft.address, tokens, tickLower, tickUpper, liquidity, amount0Max: need0, amount1Max: need1 })],
    [nft],
  );
  const positionAddress = clmm.positionAddress(nft.address);
  const [positionAccount] = await rpc.accounts([positionAddress]);
  assert.equal(positionAccount!.data.length, clmm.PERSONAL_POSITION_SIZE);
  let position = clmm.parsePosition(positionAddress, positionAccount!.data);
  assert.equal(position.liquidity, liquidity);
  assert.equal(position.tickLower, tickLower);
  assert.equal(position.pool, pool.address);
  assert.equal(chain.tokenAmount(account0), 10n * 10n ** 8n - need0, 'QQQx genau wie berechnet');
  assert.equal(chain.tokenAmount(account1), 10_000n * 10n ** 6n - need1, 'USDC genau wie berechnet');
  const nftAccount = associatedTokenAddress(wallet.address, nft.address, TOKEN_2022_PROGRAM);
  assert.equal(chain.tokenAmount(nftAccount), 1n);
  const frozen = chain.get(nftAccount)!.data[108] === 2;
  ok(`Position angelegt: ${Number(need0) / 1e8} QQQx + ${Number(need1) / 1e6} USDC, Beträge wie berechnet${frozen ? ', NFT gesperrt (xStocks)' : ''}`);
  console.log(`  Preis ${price.toFixed(2)}, Ticks ${tickLower}…${tickUpper}`);

  // a stranger trades both ways: fees for the position, price ends a little lower
  const trader = newSolanaKeypair();
  chain.airdrop(trader.address, 1_000_000_000n);
  const traderTokens = clmm.walletTokenAccounts(trader.address, tokens);
  const sendAs = (who: SolanaKeypair, instructions: Instruction[]) =>
    chain.execute(signWithAll(compileLegacyMessage(who.address, [setComputeUnitLimit(800_000), ...instructions], chain.svm.latestBlockhash()), [who]));
  sendAs(trader, [
    createAssociatedTokenAccountIdempotent(trader.address, trader.address, QQQX, TOKEN_2022_PROGRAM),
    createAssociatedTokenAccountIdempotent(trader.address, trader.address, USDC_MINT, TOKEN_PROGRAM),
  ]);
  chain.setTokenAmount(traderTokens[0], 500n * 10n ** 8n);
  chain.setTokenAmount(traderTokens[1], 300_000n * 10n ** 6n);
  const config = pool.ammConfig;
  const extension = chain.get(clmm.bitmapExtensionAddress(pool.address)) ? clmm.bitmapExtensionAddress(pool.address) : undefined;
  const feeRate = clmm.parseAmmConfig(chain.get(config)!.data).tradeFeeRate;
  let simulated = 0;
  async function swap(zeroForOne: boolean, amount: bigint): Promise<void> {
    const now = await readPool(pool.address);
    const starts = clmm.swapTickArrayStarts(now, zeroForOne, 4);
    const arrays = starts.map((start) => clmm.tickArrayAddress(now.address, start)).filter((address) => chain.get(address));
    // the app's simulation of the swap must give what the program does
    const simulation = clmm.simulateSwap(now, arrays.map((address) => clmm.parseTickArray(chain.get(address)!.data)), zeroForOne, amount, feeRate);
    const outAccount = traderTokens[zeroForOne ? 1 : 0];
    const before = chain.tokenAmount(outAccount);
    sendAs(trader, [
      clmm.swapInstruction({ owner: trader.address, tokens: { ...tokens, pool: now }, config, zeroForOne, amount, minimumOut: 0n, tickArrays: arrays, bitmapExtension: extension }),
    ]);
    const done = await readPool(pool.address);
    assert.ok(simulation.complete);
    assert.equal(chain.tokenAmount(outAccount) - before, simulation.amountOut, 'Tausch wie simuliert');
    assert.equal(done.sqrtPriceX64, simulation.sqrtPriceX64, 'Preis nach dem Tausch wie simuliert');
    assert.equal(done.tickCurrent, simulation.tickCurrent, 'Tick nach dem Tausch wie simuliert');
    assert.equal(done.liquidity, simulation.liquidity, 'Liquidität nach dem Tausch wie simuliert');
    simulated++;
  }
  for (let i = 0; i < 3; i++) {
    await swap(false, 100_000n * 10n ** 6n);
    await swap(true, 150n * 10n ** 8n);
  }
  // a large sale across many ticks
  await swap(true, 300n * 10n ** 8n);
  await swap(false, 200_000n * 10n ** 6n);
  let after = await readPool(pool.address);
  ok(`Fremde Tausche im echten Pool, alle ${simulated} genau wie simuliert, Preis jetzt ${clmm.priceOf(after.sqrtPriceX64, after.decimals0, after.decimals1).toFixed(2)}`);

  // fees the app computes = fees a decrease of 0 pays
  const lowerStart = clmm.tickArrayStartIndex(tickLower, pool.tickSpacing);
  const upperStart = clmm.tickArrayStartIndex(tickUpper, pool.tickSpacing);
  const [lowerAccount, upperAccount, positionNow] = await rpc.accounts([
    clmm.tickArrayAddress(pool.address, lowerStart),
    clmm.tickArrayAddress(pool.address, upperStart),
    positionAddress,
  ]);
  position = clmm.parsePosition(positionAddress, positionNow!.data);
  const pending = clmm.pendingEarnings(
    after,
    position,
    clmm.tickIn(clmm.parseTickArray(lowerAccount!.data), tickLower, pool.tickSpacing),
    clmm.tickIn(clmm.parseTickArray(upperAccount!.data), tickUpper, pool.tickSpacing),
  );
  assert.ok(pending.fees0 > 0n && pending.fees1 > 0n, 'Gebühren in beiden Token');
  const ref: clmm.PositionRef = { position, nftProgram: TOKEN_2022_PROGRAM };
  const before0 = chain.tokenAmount(account0);
  const before1 = chain.tokenAmount(account1);
  send([clmm.decreaseLiquidityInstruction({ owner: wallet.address, tokens: { ...tokens, pool: after }, ref, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, rewards: [] })]);
  assert.equal(chain.tokenAmount(account0) - before0, pending.fees0, 'Gebühren QQQx wie berechnet');
  assert.equal(chain.tokenAmount(account1) - before1, pending.fees1, 'Gebühren USDC wie berechnet');
  ok(`Gebühren abgeholt wie berechnet: ${Number(pending.fees0) / 1e8} QQQx + ${Number(pending.fees1) / 1e6} USDC`);

  // increase with the rest, then take everything out and close in one transaction
  after = await readPool(pool.address);
  const [positionAgain] = await rpc.accounts([positionAddress]);
  position = clmm.parsePosition(positionAddress, positionAgain!.data);
  const add = clmm.liquidityForAmounts(after.tickCurrent, after.sqrtPriceX64, tickLower, tickUpper, chain.tokenAmount(account0), chain.tokenAmount(account1));
  const [add0, add1] = clmm.amountsForLiquidity(after.tickCurrent, after.sqrtPriceX64, tickLower, tickUpper, add, true);
  const held0 = chain.tokenAmount(account0);
  const held1 = chain.tokenAmount(account1);
  send([clmm.increaseLiquidityInstruction({ owner: wallet.address, tokens: { ...tokens, pool: after }, ref: { ...ref, position }, liquidity: add, amount0Max: add0, amount1Max: add1 })]);
  assert.equal(held0 - chain.tokenAmount(account0), add0);
  assert.equal(held1 - chain.tokenAmount(account1), add1);
  const [positionIncreased] = await rpc.accounts([positionAddress]);
  position = clmm.parsePosition(positionAddress, positionIncreased!.data);
  assert.equal(position.liquidity, liquidity + add);
  ok('Erhöht mit dem Rest, Beträge wie berechnet');

  const [out0, out1] = clmm.amountsForLiquidity(after.tickCurrent, after.sqrtPriceX64, tickLower, tickUpper, position.liquidity, false);
  const lamportsBefore = chain.get(wallet.address)!.lamports;
  const kept0 = chain.tokenAmount(account0);
  const kept1 = chain.tokenAmount(account1);
  send([
    clmm.decreaseLiquidityInstruction({ owner: wallet.address, tokens: { ...tokens, pool: after }, ref: { ...ref, position }, liquidity: position.liquidity, amount0Min: out0, amount1Min: out1, rewards: [] }),
    clmm.closePositionInstruction(wallet.address, { ...ref, position }),
  ]);
  assert.equal(chain.get(positionAddress), undefined, 'Positionskonto geschlossen');
  assert.equal(chain.get(nftAccount), undefined, 'NFT-Konto geschlossen');
  assert.equal(chain.tokenAmount(account0) - kept0, out0);
  assert.equal(chain.tokenAmount(account1) - kept1, out1);
  assert.ok(chain.get(wallet.address)!.lamports > lamportsBefore, 'Miete zurück');
  ok(`Aufgelöst und geschlossen: ${Number(out0) / 1e8} QQQx + ${Number(out1) / 1e6} USDC, Miete zurück`);
}

await main();
console.log(`${passed} Prüfungen grün`);

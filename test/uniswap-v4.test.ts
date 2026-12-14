import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, ZeroAddress, keccak256 } from 'ethers';
import { UNIVERSAL_ROUTER_ABI, V4_POSITION_MANAGER_ABI } from '../src/abis.ts';
import { UNISWAP_V4_ADAPTER, dexAdapter } from '../src/dex-adapter.ts';
import { sqrtPriceAtTick } from '../src/math.ts';
import { nativeSymbol } from '../src/rebalancer.ts';
import {
  ACTIONS,
  ADDRESS_THIS,
  COMMANDS,
  CONTRACT_BALANCE,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  MSG_SENDER,
  amountsForLiquidityExact,
  candidateKeys,
  decodePositionInfo,
  depositData,
  feesEarned,
  liquidityForAmounts,
  pairKey,
  poolIdOf,
  priceAfter,
  sqrtPriceX96AtTick,
  swapData,
  withdrawData,
} from '../src/uniswap-v4.ts';

const coder = AbiCoder.defaultAbiCoder();
const npm = new Interface(V4_POSITION_MANAGER_ABI);
const router = new Interface(UNIVERSAL_ROUTER_ABI);
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const TOKEN = '0x00000000000000000000000000000000000000A1';
const ME = '0x00000000000000000000000000000000000000C3';
const KEY_TYPE = 'tuple(address,address,uint24,int24,address)';

/** Actions and their parameters of modifyLiquidities calldata. */
function unlock(data: string): { actions: number[]; params: string[]; deadline: bigint } {
  const [unlockData, deadline] = npm.decodeFunctionData('modifyLiquidities', data);
  const [actions, params] = coder.decode(['bytes', 'bytes[]'], unlockData);
  return { actions: [...Buffer.from((actions as string).slice(2), 'hex')], params: [...params] as string[], deadline };
}

test('TickMath: exact sqrt prices of the contracts', () => {
  assert.equal(sqrtPriceX96AtTick(0), 1n << 96n);
  assert.equal(sqrtPriceX96AtTick(-887272), MIN_SQRT_PRICE);
  assert.equal(sqrtPriceX96AtTick(887272), MAX_SQRT_PRICE);
  // known values of the V3/V4 TickMath
  assert.equal(sqrtPriceX96AtTick(1), 79232123823359799118286999568n);
  assert.equal(sqrtPriceX96AtTick(-1), 79224201403219477170569942574n);
  for (const tick of [-200_000, -50_123, -60, 60, 12_345, 199_980]) {
    const exact = Number(sqrtPriceX96AtTick(tick)) / 2 ** 96;
    assert.ok(Math.abs(exact / sqrtPriceAtTick(tick) - 1) < 1e-9, `tick ${tick}`);
  }
  assert.throws(() => sqrtPriceX96AtTick(887273));
});

test('liquidity math: the amounts of a liquidity never exceed the amounts it was computed from', () => {
  const sqrtA = sqrtPriceX96AtTick(-600);
  const sqrtB = sqrtPriceX96AtTick(600);
  const sqrtP = sqrtPriceX96AtTick(37);
  const amount0 = 10n ** 18n;
  const amount1 = 3000n * 10n ** 6n;
  const liquidity = liquidityForAmounts(sqrtP, sqrtA, sqrtB, amount0, amount1);
  assert.ok(liquidity > 0n);
  const paid = amountsForLiquidityExact(liquidity, sqrtP, sqrtA, sqrtB, true);
  assert.ok(paid.amount0 <= amount0 && paid.amount1 <= amount1);
  // one of the two is the limit: almost all of it is used
  assert.ok(paid.amount0 * 1000n >= amount0 * 999n || paid.amount1 * 1000n >= amount1 * 999n);
  const back = amountsForLiquidityExact(liquidity, sqrtP, sqrtA, sqrtB, false);
  assert.ok(back.amount0 <= paid.amount0 && paid.amount0 - back.amount0 <= 1n);
  assert.ok(back.amount1 <= paid.amount1 && paid.amount1 - back.amount1 <= 1n);
  // below the range only token0, above only token1
  assert.equal(amountsForLiquidityExact(liquidity, sqrtPriceX96AtTick(-700), sqrtA, sqrtB, true).amount1, 0n);
  assert.equal(amountsForLiquidityExact(liquidity, sqrtPriceX96AtTick(700), sqrtA, sqrtB, true).amount0, 0n);
  assert.equal(liquidityForAmounts(sqrtPriceX96AtTick(700), sqrtA, sqrtB, amount0, 0n), 0n);
});

test('fees of a position: growth difference times liquidity, also across the wrap-around', () => {
  const q128 = 1n << 128n;
  assert.equal(feesEarned(10n ** 18n, 5n * q128, 3n * q128), 2n * 10n ** 18n);
  const max = (1n << 256n) - 1n;
  assert.equal(feesEarned(1000n, q128 - 1n, max), 1000n);
});

test('pool key, id and position info', () => {
  const key = pairKey(USDC, ZeroAddress, 500, 10);
  assert.equal(key.currency0, ZeroAddress);
  assert.equal(key.currency1, USDC);
  assert.equal(poolIdOf(key), keccak256(coder.encode(['address', 'address', 'uint24', 'int24', 'address'], [ZeroAddress, USDC, 500, 10, ZeroAddress])));
  // PositionInfo: pool id prefix | tickUpper | tickLower | subscriber
  const prefix = BigInt(poolIdOf(key).slice(0, 52));
  const info = (prefix << 56n) | ((BigInt(-100 + 0x1000000) & 0xffffffn) << 32n) | ((BigInt(-300 + 0x1000000) & 0xffffffn) << 8n) | 1n;
  const decoded = decodePositionInfo(info);
  assert.equal(decoded.tickLower, -300);
  assert.equal(decoded.tickUpper, -100);
  assert.equal(decoded.hasSubscriber, true);
  assert.equal(decoded.poolIdPrefix, poolIdOf(key).slice(0, 52));
  // WETH pools also count with the native coin (for prices)
  const keys = candidateKeys(WETH, USDC, WETH);
  assert.equal(keys.length, 8);
  assert.ok(keys.some((k) => k.currency0 === ZeroAddress && k.fee === 500 && k.tickSpacing === 10));
});

test('withdraw: decrease, then both tokens to the caller; the native coin wrapped into WETH', () => {
  const plain = unlock(
    withdrawData({ tokenId: 7n, liquidity: 1000n, amount0Min: 1n, amount1Min: 2n, key: pairKey(TOKEN, USDC, 3000, 60), weth: WETH, deadline: 99n }),
  );
  assert.deepEqual(plain.actions, [ACTIONS.DECREASE_LIQUIDITY, ACTIONS.TAKE_PAIR]);
  assert.equal(plain.deadline, 99n);
  const [tokenId, liquidity, min0, min1, hook] = coder.decode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], plain.params[0]!);
  assert.deepEqual([tokenId, liquidity, min0, min1, hook], [7n, 1000n, 1n, 2n, '0x']);
  assert.deepEqual(coder.decode(['address', 'address', 'address'], plain.params[1]!).toArray(), [TOKEN, USDC, MSG_SENDER]);

  const native = unlock(
    withdrawData({ tokenId: 7n, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, key: pairKey(ZeroAddress, USDC, 500, 10), weth: WETH, deadline: 99n }),
  );
  assert.deepEqual(native.actions, [ACTIONS.DECREASE_LIQUIDITY, ACTIONS.TAKE, ACTIONS.TAKE, ACTIONS.WRAP, ACTIONS.SWEEP]);
  assert.deepEqual(coder.decode(['address', 'address', 'uint256'], native.params[1]!).toArray(), [ZeroAddress, ADDRESS_THIS, 0n]);
  assert.deepEqual(coder.decode(['address', 'address', 'uint256'], native.params[2]!).toArray(), [USDC, MSG_SENDER, 0n]);
  assert.equal(coder.decode(['uint256'], native.params[3]!)[0], CONTRACT_BALANCE);
  assert.deepEqual(coder.decode(['address', 'address'], native.params[4]!).toArray(), [WETH, MSG_SENDER]);
});

test('mint and increase: liquidity with maximum amounts; WETH unwrapped for the native coin, the rest back as WETH', () => {
  const key = pairKey(ZeroAddress, USDC, 500, 10);
  const mint = unlock(
    depositData({ key, liquidity: 5000n, amount0Max: 10n, amount1Max: 20n, weth: WETH, deadline: 1n, mint: { tickLower: -10, tickUpper: 10, owner: ME } }),
  );
  assert.deepEqual(mint.actions, [
    ACTIONS.SETTLE,
    ACTIONS.TAKE,
    ACTIONS.UNWRAP,
    ACTIONS.MINT_POSITION,
    ACTIONS.CLOSE_CURRENCY,
    ACTIONS.CLOSE_CURRENCY,
    ACTIONS.WRAP,
    ACTIONS.SWEEP,
  ]);
  assert.deepEqual(coder.decode(['address', 'uint256', 'bool'], mint.params[0]!).toArray(), [WETH, 10n, true]);
  assert.deepEqual(coder.decode(['address', 'address', 'uint256'], mint.params[1]!).toArray(), [WETH, ADDRESS_THIS, 0n]);
  assert.equal(coder.decode(['uint256'], mint.params[2]!)[0], 10n);
  const decoded = coder.decode([KEY_TYPE, 'int24', 'int24', 'uint256', 'uint128', 'uint128', 'address', 'bytes'], mint.params[3]!);
  assert.deepEqual(decoded[0].toArray(), [ZeroAddress, USDC, 500n, 10n, ZeroAddress]);
  assert.deepEqual(decoded.toArray().slice(1), [-10n, 10n, 5000n, 10n, 20n, ME, '0x']);
  assert.equal(coder.decode(['address'], mint.params[4]!)[0], ZeroAddress);
  assert.equal(coder.decode(['address'], mint.params[5]!)[0], USDC);

  const increase = unlock(depositData({ key: pairKey(TOKEN, USDC, 3000, 60), liquidity: 1n, amount0Max: 2n, amount1Max: 3n, weth: WETH, deadline: 1n, tokenId: 9n }));
  assert.deepEqual(increase.actions, [ACTIONS.INCREASE_LIQUIDITY, ACTIONS.CLOSE_CURRENCY, ACTIONS.CLOSE_CURRENCY]);
  assert.deepEqual(coder.decode(['uint256', 'uint256', 'uint128', 'uint128', 'bytes'], increase.params[0]!).toArray(), [9n, 1n, 2n, 3n, '0x']);
  // only token1 for the native pool: no WETH round trip
  const oneSided = unlock(depositData({ key, liquidity: 1n, amount0Max: 0n, amount1Max: 3n, weth: WETH, deadline: 1n, tokenId: 9n }));
  assert.deepEqual(oneSided.actions, [ACTIONS.INCREASE_LIQUIDITY, ACTIONS.CLOSE_CURRENCY, ACTIONS.CLOSE_CURRENCY]);
  assert.throws(() => depositData({ key, liquidity: 1n, amount0Max: 0n, amount1Max: 3n, weth: WETH, deadline: 1n }));
});

test('swaps through the UniversalRouter: native coin in as WETH (unwrapped), out as WETH (wrapped)', () => {
  const key = pairKey(ZeroAddress, USDC, 500, 10);
  const decode = (data: string) => {
    const [commands, inputs, deadline] = router.decodeFunctionData('execute', data);
    return { commands: [...Buffer.from((commands as string).slice(2), 'hex')], inputs: [...inputs] as string[], deadline };
  };
  const swapActions = (input: string) => {
    const [actions, params] = coder.decode(['bytes', 'bytes[]'], input);
    return { actions: [...Buffer.from((actions as string).slice(2), 'hex')], params: [...params] as string[] };
  };
  const sell = decode(swapData({ key, zeroForOne: true, amountIn: 100n, amountOutMinimum: 90n, weth: WETH, deadline: 5n }));
  assert.deepEqual(sell.commands, [COMMANDS.PERMIT2_TRANSFER_FROM, COMMANDS.UNWRAP_WETH, COMMANDS.V4_SWAP]);
  assert.equal(sell.deadline, 5n);
  assert.deepEqual(coder.decode(['address', 'address', 'uint160'], sell.inputs[0]!).toArray(), [WETH, ADDRESS_THIS, 100n]);
  assert.deepEqual(coder.decode(['address', 'uint256'], sell.inputs[1]!).toArray(), [ADDRESS_THIS, 100n]);
  const sellSwap = swapActions(sell.inputs[2]!);
  assert.deepEqual(sellSwap.actions, [ACTIONS.SWAP_EXACT_IN_SINGLE, ACTIONS.SETTLE, ACTIONS.TAKE_ALL]);
  const [params] = coder.decode([`tuple(${KEY_TYPE},bool,uint128,uint128,bytes)`], sellSwap.params[0]!);
  assert.deepEqual([params[1], params[2], params[3]], [true, 100n, 90n]);
  assert.deepEqual(coder.decode(['address', 'uint256', 'bool'], sellSwap.params[1]!).toArray(), [ZeroAddress, 0n, false]);
  assert.deepEqual(coder.decode(['address', 'uint256'], sellSwap.params[2]!).toArray(), [USDC, 90n]);

  const buy = decode(swapData({ key, zeroForOne: false, amountIn: 100n, amountOutMinimum: 1n, weth: WETH, deadline: 5n }));
  assert.deepEqual(buy.commands, [COMMANDS.V4_SWAP, COMMANDS.WRAP_ETH]);
  const buySwap = swapActions(buy.inputs[0]!);
  assert.deepEqual(buySwap.actions, [ACTIONS.SWAP_EXACT_IN_SINGLE, ACTIONS.SETTLE_ALL, ACTIONS.TAKE]);
  assert.deepEqual(coder.decode(['address', 'uint256'], buySwap.params[1]!).toArray(), [USDC, 100n]);
  assert.deepEqual(coder.decode(['address', 'uint256'], buy.inputs[1]!).toArray(), [MSG_SENDER, CONTRACT_BALANCE]);

  const plain = decode(swapData({ key: pairKey(TOKEN, USDC, 3000, 60), zeroForOne: false, amountIn: 7n, amountOutMinimum: 6n, weth: WETH, deadline: 5n }));
  assert.deepEqual(plain.commands, [COMMANDS.V4_SWAP]);
  assert.deepEqual(swapActions(plain.inputs[0]!).actions, [ACTIONS.SWAP_EXACT_IN_SINGLE, ACTIONS.SETTLE_ALL, ACTIONS.TAKE_ALL]);
});

test('price after a quoted swap and other small things', () => {
  const sqrtP = 1n << 96n;
  const liquidity = 10n ** 18n;
  // token1 out lowers the price, token0 out raises it
  assert.ok(priceAfter(sqrtP, liquidity, true, 10n ** 15n) < sqrtP);
  assert.ok(priceAfter(sqrtP, liquidity, false, 10n ** 15n) > sqrtP);
  assert.equal(priceAfter(sqrtP, 0n, true, 1n), MIN_SQRT_PRICE);
  assert.equal(priceAfter(sqrtP, liquidity, false, 2n * 10n ** 18n), MAX_SQRT_PRICE);
  assert.equal(nativeSymbol('WETH'), 'ETH');
  assert.equal(nativeSymbol('WBNB'), 'BNB');
  assert.equal(nativeSymbol('USDC'), 'USDC');
  assert.equal(dexAdapter('uniswap-v4'), UNISWAP_V4_ADAPTER);
  assert.equal(UNISWAP_V4_ADAPTER.gauges, false);
  assert.throws(() => UNISWAP_V4_ADAPTER.mintData({} as never), /uniswap-v4\.ts/);
  assert.throws(() => dexAdapter('nope' as never), /Unbekannter DEX/);
});

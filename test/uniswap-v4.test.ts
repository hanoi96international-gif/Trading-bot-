import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AbiCoder, Interface, Wallet, ZeroAddress, keccak256, toBeHex, verifyTypedData, zeroPadValue } from 'ethers';
import { UNIVERSAL_ROUTER_ABI, V4_POSITION_MANAGER_ABI, V4_QUOTER_ABI, V4_STATE_VIEW_ABI } from '../src/abis.ts';
import { UNISWAP_V4_ADAPTER, dexAdapter } from '../src/dex-adapter.ts';
import { sqrtPriceAtTick } from '../src/math.ts';
import { nativeSymbol } from '../src/rebalancer.ts';
import {
  ACTIONS,
  ADDRESS_THIS,
  COMMANDS,
  CONTRACT_BALANCE,
  HookCostError,
  MAX_SQRT_PRICE,
  MIN_SQRT_PRICE,
  MSG_SENDER,
  UniswapV4,
  amountsForLiquidityExact,
  candidateKeys,
  decodePositionInfo,
  depositData,
  feesEarned,
  findOwnedPositions,
  hookFeeLines,
  hookLeavesLiquidityAlone,
  hookProblem,
  hookTakesFromSwaps,
  isUnwrappable,
  pipsText,
  spotLossPips,
  keysForPair,
  namedLogLimit,
  liquidityForAmounts,
  impliedFeePips,
  marginalPriceAfter,
  pairKey,
  poolIdOf,
  priceAfter,
  sqrtPriceX96AtTick,
  swapFeePips,
  swapData,
  routerChecksHopPrice,
  permit2TypedData,
  signPermit,
  withPositionManagerPermits,
  withdrawData,
} from '../src/uniswap-v4.ts';
import { PERMIT2 } from '../src/dexes.ts';

const coder = AbiCoder.defaultAbiCoder();
const npm = new Interface(V4_POSITION_MANAGER_ABI);
const router = new Interface(UNIVERSAL_ROUTER_ABI);
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WETH = '0x4200000000000000000000000000000000000006';
const TOKEN = '0x00000000000000000000000000000000000000A1';
const ME = '0x00000000000000000000000000000000000000C3';
const KEY_TYPE = 'tuple(address,address,uint24,int24,address)';
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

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

  // newer routers (Robinhood Chain): the single swap carries minHopPriceX36 (0: no check) before hookData
  const hop = decode(
    swapData({ key: pairKey(TOKEN, USDC, 100, 1), zeroForOne: true, amountIn: 7n, amountOutMinimum: 6n, weth: WETH, deadline: 5n, hopPrice: true }),
  );
  const [hopParams] = coder.decode([`tuple(${KEY_TYPE},bool,uint128,uint128,uint256,bytes)`], swapActions(hop.inputs[0]!).params[0]!);
  assert.deepEqual([hopParams[1], hopParams[2], hopParams[3], hopParams[4], hopParams[5]], [true, 7n, 6n, 0n, '0x']);
});

test('swaps that pay first (a token that keeps part of a transfer): SETTLE of the amount, then all that arrived is swapped', () => {
  const read = (data: string) => {
    const [commands, inputs] = router.decodeFunctionData('execute', data);
    const [actions, params] = coder.decode(['bytes', 'bytes[]'], (inputs as string[])[(inputs as string[]).length - ((commands as string).endsWith('0b') ? 2 : 1)]!);
    return { commands: [...Buffer.from((commands as string).slice(2), 'hex')], actions: [...Buffer.from((actions as string).slice(2), 'hex')], params: [...params] as string[] };
  };
  const input = { amountIn: 100n, amountOutMinimum: 80n, weth: WETH, deadline: 5n, settleFirst: true };
  const plain = read(swapData({ key: pairKey(TOKEN, USDC, 3000, 60), zeroForOne: true, ...input }));
  assert.deepEqual([plain.commands, plain.actions], [[COMMANDS.V4_SWAP], [ACTIONS.SETTLE, ACTIONS.SWAP_EXACT_IN_SINGLE, ACTIONS.TAKE_ALL]]);
  // the payer is the wallet; 0 as the amount of the swap means what was paid in
  assert.deepEqual(coder.decode(['address', 'uint256', 'bool'], plain.params[0]!).toArray(), [TOKEN, 100n, true]);
  const [params] = coder.decode([`tuple(${KEY_TYPE},bool,uint128,uint128,bytes)`], plain.params[1]!);
  assert.deepEqual([params[1], params[2], params[3]], [true, 0n, 80n]);
  // … for the native coin: it comes out of the pool as before
  const forEth = read(swapData({ key: pairKey(ZeroAddress, TOKEN, 3000, 60), zeroForOne: false, ...input }));
  assert.deepEqual([forEth.commands, forEth.actions], [[COMMANDS.V4_SWAP, COMMANDS.WRAP_ETH], [ACTIONS.SETTLE, ACTIONS.SWAP_EXACT_IN_SINGLE, ACTIONS.TAKE]]);
  // the native coin itself keeps nothing: nothing changes there
  const eth = { key: pairKey(ZeroAddress, TOKEN, 3000, 60), zeroForOne: true, ...input };
  assert.equal(swapData(eth), swapData({ ...eth, settleFirst: undefined }));
});

test('a hook that takes too much: the bot gets an error, somebody who chooses gets the amount and what it costs', async () => {
  const HOOK = `0x${'22'.repeat(19)}cc`;
  const quoterIface = new Interface(V4_QUOTER_ABI);
  const view = new Interface(V4_STATE_VIEW_ABI);
  const quoter = `0x${'aa'.repeat(20)}`;
  const stateView = `0x${'bb'.repeat(20)}`;
  // price 1, plenty of liquidity; the hook keeps `takes` of what comes out
  let takes = 0.1;
  const call = async ({ to, data }: { to: string; data: string }): Promise<string> => {
    if (to.toLowerCase() === quoter) {
      const [{ exactAmount }] = quoterIface.decodeFunctionData('quoteExactInputSingle', data) as unknown as [{ exactAmount: bigint }];
      return quoterIface.encodeFunctionResult('quoteExactInputSingle', [(exactAmount * BigInt(Math.round((1 - takes) * 1000))) / 1000n, 1n]);
    }
    const name = view.parseTransaction({ data })!.name;
    return view.encodeFunctionResult(name, name === 'getSlot0' ? [2n ** 96n, 0, 0, 0] : [10n ** 30n]);
  };
  const v4 = new UniswapV4({ positionManager: ME, swapRouter: ME, stateView, quoter } as never, { call, resolveName: async (name: string) => name } as never);
  const key = pairKey(TOKEN, USDC, 0, 60, HOOK);
  const amount = 10n ** 12n;
  await assert.rejects(v4.quote(key, true, amount, ME), (error: Error) => error instanceof HookCostError && /Ein Tausch dort kostet 10.%\./.test(error.message));
  const answer = await v4.quote(key, true, amount, ME, false, true);
  assert.deepEqual([answer.amountOut, answer.tooDear], [(amount * 9n) / 10n, 100_000]);
  takes = 0.02;
  const fair = await v4.quote(key, true, amount, ME, false, true);
  assert.deepEqual([fair.tooDear, fair.hookCostPips], [undefined, 20_000], '2 % darf auch der Bot zahlen');
  assert.equal(await v4.spotLoss(key, true, amount, (amount * 95n) / 100n), 50_000);
});

test('tells routers with the per-hop price check by their code', () => {
  // selector of V4TooLittleReceivedPerHopSingle(uint256,uint256), byte-aligned in the code
  assert.equal(routerChecksHopPrice('0x60806040634713c18b5f'), true);
  assert.equal(routerChecksHopPrice('0x6080604063' + '8b063d73'), false);
  // only at a byte boundary
  assert.equal(routerChecksHopPrice('0x64713c18b0'), false);
  assert.equal(routerChecksHopPrice('0x'), false);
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

test('pool keys of a finder pair: native coin and WETH both, usual and custom fee tiers, never ETH/WETH', () => {
  const weth = '0x4200000000000000000000000000000000000006';
  const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const fromNative = keysForPair(ZeroAddress, usdc, weth, 500);
  assert.deepEqual(
    fromNative.map((key) => [key.currency0, key.fee, key.tickSpacing]),
    [
      [ZeroAddress, 500, 10],
      [weth, 500, 10],
    ],
    'DefiLlama schreibt natives ETH als Adresse 0: beide Pools probieren',
  );
  assert.equal(keysForPair(weth, usdc, weth).length, 8, 'ohne Gebühr die vier üblichen Stufen, je mit ETH und WETH');
  assert.deepEqual(
    keysForPair(usdc, TOKEN, undefined, 200).map((key) => [key.fee, key.tickSpacing]),
    [[200, 4]],
    'eigene Gebührenstufe: Tick-Spacing wie die Uniswap-App (Gebühr / 50)',
  );
  assert.deepEqual(keysForPair(ZeroAddress, weth, weth), [], 'ETH/WETH ist kein Paar');
  for (const key of fromNative) assert.ok(BigInt(key.currency0) < BigInt(key.currency1) && key.hooks === ZeroAddress);
});

test('the chain\'s own coin where nothing wraps it (USDC on Arc): not a pool for the bot, the pools of the token USDC are', () => {
  const ARC = '5042';
  const token = '0x3600000000000000000000000000000000000000';
  assert.equal(isUnwrappable(ARC, { currency0: ZeroAddress }), true);
  assert.equal(isUnwrappable(ARC, { currency0: token }), false, 'dasselbe Geld, aber als Token');
  for (const chainId of ['1', '8453', '999', '5000']) assert.equal(isUnwrappable(chainId, { currency0: ZeroAddress }), false, `${chainId}: dort gibt es eine eingewickelte Fassung`);
});

test('positions found through the Transfer logs: newest first, still owned, narrower ranges when refused', async () => {
  const npm = '0x7C5f5A4bBd8fD63184577525326123B519429bDc';
  const owners = new Map<bigint, string>([
    [10n, ME],
    [11n, TOKEN], // sold since
    [12n, ME],
  ]);
  const transfers = [
    { block: 95_000, id: 10n },
    { block: 99_000, id: 11n },
    { block: 99_500, id: 12n },
  ];
  const ranges: [number, number][] = [];
  const provider = {
    getBlockNumber: async () => 100_000,
    getLogs: async (filter: { fromBlock: number; toBlock: number; topics: (string | null)[] }) => {
      ranges.push([filter.fromBlock, filter.toBlock]);
      if (filter.toBlock - filter.fromBlock >= 5000) throw new Error('exceed maximum block range: 5000');
      assert.equal(BigInt(filter.topics[2]!), BigInt(ME), 'nur Transfers an die Wallet');
      return transfers
        .filter((t) => t.block >= filter.fromBlock && t.block <= filter.toBlock)
        .map((t) => ({ topics: [TRANSFER, zeroPadValue(TOKEN, 32), zeroPadValue(ME, 32), zeroPadValue(toBeHex(t.id), 32)] }));
    },
    call: async (tx: { data: string }) => {
      const iface = new Interface(V4_POSITION_MANAGER_ABI);
      const call = iface.parseTransaction({ data: tx.data })!;
      if (call.name === 'balanceOf') return iface.encodeFunctionResult('balanceOf', [2n]);
      const owner = owners.get(call.args[0] as bigint);
      return iface.encodeFunctionResult('ownerOf', [owner]);
    },
  };
  const result = await findOwnedPositions(provider as never, npm, ME);
  assert.deepEqual(result.ids, [12n, 10n]);
  assert.equal(result.complete, true);
  assert.deepEqual(ranges[0], [0, 100_000], 'erst weit (500.000 Blöcke, ab Block 0)');
  assert.deepEqual(ranges[1], [95_001, 100_000], 'abgelehnt: die genannte Grenze von 5.000 Blöcken');
  assert.deepEqual(ranges[2], [90_001, 95_000]);

  ranges.length = 0;
  const short = await findOwnedPositions(provider as never, npm, ME, { span: 1000, maxRequests: 2 });
  assert.deepEqual(short.ids, [12n]);
  assert.equal(short.complete, false, 'nicht alle gefunden: ältere mit Nummer');
  assert.equal(ranges.length, 2, 'Ablehnungen zählen nicht, Antworten schon');

  // an RPC that answers only recent blocks: smaller ranges, then the search ends with what it found
  const recent = { ...provider, getLogs: async (filter: { fromBlock: number; toBlock: number; topics: (string | null)[] }) => {
    if (filter.fromBlock < 99_000) throw new Error('Archive requests require a personal token');
    return provider.getLogs(filter);
  } };
  const partial = await findOwnedPositions(recent as never, npm, ME);
  assert.deepEqual(partial.ids, [12n]);
  assert.equal(partial.complete, false);
});

test('block range limits named by public RPCs', () => {
  const rpc = (message: string) => ({ message: 'could not coalesce error', error: { code: -32701, message } });
  assert.equal(namedLogLimit(rpc('exceed maximum block range: 50000'), 500_000), 50_000);
  assert.equal(namedLogLimit(rpc('query exceeds max block range 10000'), 50_000), 10_000);
  assert.equal(namedLogLimit(rpc('eth_getLogs is limited to a 10,000 range'), 50_000), 10_000);
  assert.equal(namedLogLimit(rpc('block range greater than 1000 max'), 500_000), 1000);
  assert.equal(namedLogLimit(new Error('exceed maximum block range: 5000'), 10_000), 5000, 'auch in der Meldung selbst');
  assert.equal(namedLogLimit(rpc('exceed maximum block range: 50000'), 50_000), undefined, 'nicht kleiner: nichts gelernt');
  assert.equal(namedLogLimit(rpc('Archive requests require a personal token'), 50_000), undefined);
  assert.equal(namedLogLimit(rpc('ranges over 100 blocks are not supported on free plan'), 50_000), 100);
});

test('V4 swap fee: LP fee plus the protocol fee of the direction, as v4-core computes it', () => {
  // Base ETH/USDC 0.05 %: 0.0125 % protocol fee both ways (Uniswap's fee switch)
  assert.equal(swapFeePips(512125, 500, true), 625);
  assert.equal(swapFeePips(512125, 500, false), 625);
  assert.equal(swapFeePips(0, 3000, true), 3000);
  // different per direction: lower 12 bits zeroForOne, upper 12 bits oneForZero; rounding as in the contract
  const fee = (200 << 12) | 100;
  assert.equal(swapFeePips(fee, 500_000, true), 100 + 500_000 - 50);
  assert.equal(swapFeePips(fee, 500_000, false), 200 + 500_000 - 100);
});

test('V4 price after a swap from the marginal rate of two quotes', () => {
  const Q96 = 2 ** 96;
  const sqrtOf = (price: number) => BigInt(Math.round(Math.sqrt(price) * Q96));
  const priceOf = (sqrtX96: bigint) => (Number(sqrtX96) / Q96) ** 2;
  const before = sqrtOf(2.1);
  // token0 in: 1e12 more gives 2e12 · (1 − 0.3 %) more token1 at the end, the price there is 2
  const down = marginalPriceAfter(before, true, 10n ** 12n, (2n * 10n ** 12n * 997n) / 1000n, 3000)!;
  assert.ok(Math.abs(priceOf(down) / 2 - 1) < 1e-9, `price ${priceOf(down)}`);
  // token1 in: 1e12 more gives 1e12 · (1 − 0.3 %) / 2.2 more token0, the price there is 2.2
  const up = marginalPriceAfter(before, false, 10n ** 12n, BigInt(Math.round((1e12 * 0.997) / 2.2)), 3000)!;
  assert.ok(Math.abs(priceOf(up) / 2.2 - 1) < 1e-9, `price ${priceOf(up)}`);
  // never beyond the price before (a swap moves it one way only), and too coarse a difference is no answer
  assert.equal(marginalPriceAfter(sqrtOf(1.9), true, 10n ** 12n, 2n * 10n ** 12n, 0), sqrtOf(1.9));
  assert.equal(marginalPriceAfter(sqrtOf(2.3), false, 10n ** 12n, 10n ** 12n / 2n, 0), sqrtOf(2.3));
  assert.equal(marginalPriceAfter(before, true, 10n, 9_999n, 0), undefined);
  // ETH/USDC scale (18 and 6 decimals): 1374 USDC per ETH is 1.374e-9 raw
  const raw = 1374e-12;
  const eth = marginalPriceAfter(sqrtOf(raw * 1.01), true, 10n ** 15n, 1_374_000n * 9995n / 10_000n, 500)!;
  assert.ok(Math.abs(priceOf(eth) / raw - 1) < 1e-6, `price ${priceOf(eth)}`);
});

test('hooks: managed without "returns delta" rights (lowest 4 bits of the address), refused with them', () => {
  assert.equal(hookProblem(ZeroAddress), undefined, 'no hook');
  // before add and remove liquidity, before and after swap: may only refuse, not change amounts
  assert.equal(hookProblem('0x1000000000000000000000000000000000000ac0'), undefined);
  const delta = hookProblem('0x1000000000000000000000000000000000000ac4');
  assert.ok(delta && /Beträge verändern/.test(delta) && /Tausche \(nachher\)/.test(delta), delta);
  const all = hookProblem('0x000000000000000000000000000000000000000f')!;
  assert.ok(/Einzahlungen/.test(all) && /Auszahlungen/.test(all) && /Tausche \(vorher\)/.test(all), all);
});

test('hooks: one that only has a say in swaps may take a part of them, one with rights around liquidity is not for the app', () => {
  // the hook of a real pool: after initialize, before and after swap, both with their "returns delta"
  const swaps = '0x71b971dAbD4c91b3ED84E5e35d6237d5ef8550CC';
  assert.equal(hookProblem(swaps), undefined);
  assert.ok(hookLeavesLiquidityAlone(swaps) && hookTakesFromSwaps(swaps));
  assert.ok(hookLeavesLiquidityAlone(ZeroAddress) && !hookTakesFromSwaps(ZeroAddress));
  // before and after swap without taking anything
  assert.ok(hookLeavesLiquidityAlone('0x10000000000000000000000000000000000000c0') && !hookTakesFromSwaps('0x10000000000000000000000000000000000000c0'));
  // before/after adding, before/after removing, and their deltas
  for (const right of [1 << 11, 1 << 10, 1 << 9, 1 << 8, 1 << 1, 1]) {
    const hook = `0x${(BigInt(1) << 156n | BigInt(right)).toString(16).padStart(40, '0')}`;
    assert.equal(hookLeavesLiquidityAlone(hook), false, `right ${right}`);
  }
});

test('hooks: what a swap costs, said in one sentence each; the loss against the price of the pool', () => {
  assert.deepEqual([pipsText(10_000), pipsText(7_000), pipsText(500), pipsText(2_147)], ['1 %', '0,7 %', '0,05 %', '0,21 %']);
  // stable coins: two digits would say "0 %"
  assert.deepEqual([pipsText(5), pipsText(8), pipsText(100), pipsText(625), pipsText(0)], ['0,0005 %', '0,0008 %', '0,01 %', '0,0625 %', '0 %']);
  const lines = hookFeeLines({ hook: '0x1', lpPips: 3_000, hookPips: 7_000, totalPips: 10_000 });
  assert.match(lines[0]!, /kostet 1 %: 0,3 % bekommen die Einzahler, 0,7 % behält der Betreiber/);
  assert.match(hookFeeLines({ hook: '0x1', lpPips: 500, hookPips: 0, totalPips: 500 })[0]!, /setzt ein Hook, sie kann sich ändern: gerade 0,05 %/);
  const one = 1n << 96n; // price 1
  assert.equal(spotLossPips(one, true, 1_000_000n, 990_000n), 10_000);
  assert.equal(spotLossPips(one, false, 1_000_000n, 990_000n), 10_000);
  // price 4 (token1 per token0): 1,000,000 token0 bring 4,000,000 token1
  assert.equal(spotLossPips(one * 2n, true, 1_000_000n, 3_960_000n), 10_000);
  assert.equal(spotLossPips(one * 2n, false, 4_000_000n, 990_000n), 10_000);
});

test('impliedFeePips: the fee a quote paid, from price and liquidity in range (dynamic fees set by a hook)', () => {
  const L = 10n ** 18n;
  const sqrtP = 2n ** 96n; // price 1
  // 0.3 % fee, both directions: the output of a swap that crosses no tick, as the pool computes it
  const inAfterFee = (amountIn: bigint) => (amountIn * 997n) / 1000n;
  // zeroForOne: 1/√P' = 1/√P + Δx/L, out = L·(√P − √P')
  const amountIn = 10n ** 12n;
  const x = Number(inAfterFee(amountIn));
  const next = 1 / (1 + x / Number(L));
  const out0 = BigInt(Math.floor(Number(L) * (1 - next)));
  assert.ok(Math.abs(impliedFeePips(sqrtP, L, true, amountIn, out0)! - 3000) <= 2);
  // oneForZero: √P' = √P + Δy/L, out = L·(1/√P − 1/√P')
  const up = 1 + x / Number(L);
  const out1 = BigInt(Math.floor(Number(L) * (1 - 1 / up)));
  assert.ok(Math.abs(impliedFeePips(sqrtP, L, false, amountIn, out1)! - 3000) <= 2);
  assert.equal(impliedFeePips(sqrtP, L, true, amountIn, 10n), undefined, 'too little output to tell');
  assert.equal(impliedFeePips(sqrtP, 0n, true, amountIn, out0), undefined, 'no liquidity');
});

test('Permit2 signature: signed for Permit2 of the chain, sent with the swap (PERMIT2_PERMIT first) and the mint (multicall)', async () => {
  const wallet = new Wallet('0x' + '11'.repeat(32));
  const token = '0x' + '22'.repeat(20);
  const spender = '0x' + '33'.repeat(20);
  const permit = await signPermit(wallet, 8453n, { token, amount: 123_456n, expiration: 1_800_000_000, nonce: 7, spender, sigDeadline: 1_799_999_000n });
  const { domain, types, value } = permit2TypedData(8453n, permit);
  assert.deepEqual(domain, { name: 'Permit2', chainId: 8453n, verifyingContract: PERMIT2 });
  assert.equal(verifyTypedData(domain, types, value, permit.signature), wallet.address, 'the wallet signed it');
  // another chain or a changed amount: not this signature
  const other = permit2TypedData(1n, permit);
  assert.notEqual(verifyTypedData(other.domain, other.types, other.value, permit.signature), wallet.address);

  const key = { currency0: ZeroAddress, currency1: token, fee: 500, tickSpacing: 10, hooks: ZeroAddress };
  const data = swapData({ key, zeroForOne: false, amountIn: 123_456n, amountOutMinimum: 1n, weth: '0x' + '44'.repeat(20), deadline: 99n, permit });
  const [commands, inputs] = router.decodeFunctionData('execute', data) as unknown as [string, string[]];
  assert.equal(commands.slice(0, 4), '0x' + COMMANDS.PERMIT2_PERMIT.toString(16).padStart(2, '0'), 'the permit comes first');
  const [single, signature] = coder.decode(['tuple(tuple(address,uint160,uint48,uint48),address,uint256)', 'bytes'], inputs[0]!);
  assert.deepEqual(
    [single[0][0].toLowerCase(), single[0][1], single[0][2], single[0][3], single[1].toLowerCase(), single[2]],
    [token, 123_456n, 1_800_000_000n, 7n, spender, 1_799_999_000n],
  );
  assert.equal(signature, permit.signature);
  assert.equal(swapData({ key, zeroForOne: false, amountIn: 1n, amountOutMinimum: 1n, weth: ZeroAddress, deadline: 99n }).includes('0a10'), false);

  const mint = '0xdd46508f';
  assert.equal(withPositionManagerPermits(wallet.address, [undefined, undefined], mint), mint, 'nothing to permit: the call as it is');
  const [calls] = npm.decodeFunctionData('multicall', withPositionManagerPermits(wallet.address, [permit, undefined], mint)) as unknown as [string[]];
  assert.equal(calls.length, 2);
  assert.equal(calls[1], mint, 'the call last');
  const decoded = npm.decodeFunctionData('permit', calls[0]!);
  assert.equal(decoded[0], wallet.address);
  assert.equal(decoded[2], permit.signature);
});

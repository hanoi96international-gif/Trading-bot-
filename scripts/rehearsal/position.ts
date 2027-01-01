// Opens a position in a pool of a chain the way the app does, swaps in it, collects, takes all of it out again and burns
// it: worked out by the node in one eth_call (src/rehearsal.ts), nothing is signed or sent. For chains of which no copy
// can be made (Arc: its USDC is a part of the chain), and for a DEX that is new in the app.
// The steps are played at the address of somebody who holds both tokens, by default another pool of the pair; if nobody
// does, at the address of somebody with one of them, who buys the other in the pool first.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/position.ts <chainId> <dex> <pool or pool id> [holder]
import { Contract, Interface, getAddress, id } from 'ethers';
import type { PostRpcProvider } from '../../src/app/platform.ts';
import { chainInfo } from '../../src/chains.ts';
import { dexAdapter } from '../../src/dex-adapter.ts';
import { type DexId, PERMIT2, dexContracts } from '../../src/dexes.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { type RehearsalStep, type StepResult, refusalWords, rehearse, wordOf } from '../../src/rehearsal.ts';
import { UniswapV4, depositData, liquidityForAmounts, permit2ApproveData, sqrtPriceX96AtTick, swapData, withdrawData } from '../../src/uniswap-v4.ts';
import { providerOf } from '../finder-list.ts';

const [chainId, dexId, poolId, given] = process.argv.slice(2) as [string, DexId, string, string?];
const provider: PostRpcProvider = providerOf(chainId);
const contracts = dexContracts(dexId, chainId)!;
const erc20 = new Interface(['function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)']);
const token = (address: string) => new Contract(address, erc20, provider);
const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
const onV4 = dexId === 'uniswap-v4';

// the pool
const v4 = onV4 ? new UniswapV4({ ...contracts, stateView: contracts.stateView! }, provider) : undefined;
const wrong = await v4?.init();
if (wrong) throw new Error(wrong);
const key = await v4?.poolKey(poolId.toLowerCase());
const adapter = onV4 ? undefined : dexAdapter(dexId);
const pool = adapter?.pool(poolId, provider);
const tokens = (key ? [key.currency0, key.currency1] : await Promise.all([pool!.token0!(), pool!.token1!()])).map((address) => getAddress(address as string)) as [string, string];
const spacing = key ? key.tickSpacing : Number(await pool!.tickSpacing!());
const poolKey = key ? 0 : Number(await adapter!.poolKey(poolId, provider));
const slot0 = v4 ? await v4.slot0(poolId.toLowerCase()) : await pool!.slot0!();
const [root, tick] = [BigInt(slot0.sqrtPriceX96), Number(slot0.tick)];
const [symbols, decimals] = [await Promise.all(tokens.map((address) => token(address).symbol!() as Promise<string>)), await Promise.all(tokens.map((address) => token(address).decimals!().then(Number) as Promise<number>))];
const text = (amount: bigint | undefined, side: 0 | 1) => (amount === undefined ? '?' : `${(Number(amount) / 10 ** decimals[side]!).toPrecision(6)} ${symbols[side]}`);
const balancesOf = (owner: string) => Promise.all(tokens.map((address) => token(address).balanceOf!(owner) as Promise<bigint>));

// who has both tokens: another pool of the pair, else somebody who got one of them lately (never one of the DEX's own
// contracts: the steps need the code at its address)
const own = new Set([...tokens, poolId, contracts.positionManager, contracts.swapRouter, contracts.quoter, contracts.stateView, v4 ? await v4.npm.poolManager!() : undefined].map((address) => String(address).toLowerCase()));
async function pairPools(): Promise<string[]> {
  const pairs = await fetch(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${tokens[0]}`).then((response) => response.json()).catch(() => []);
  const ours = (side: string | undefined) => tokens.some((address) => address.toLowerCase() === side?.toLowerCase());
  return (Array.isArray(pairs) ? pairs : []).filter((pair: any) => /^0x[0-9a-f]{40}$/i.test(pair.pairAddress) && ours(pair.baseToken?.address) && ours(pair.quoteToken?.address)).map((pair: any) => pair.pairAddress as string);
}
async function receivers(): Promise<string[]> {
  const head = await provider.getBlockNumber();
  const seen = new Set<string>();
  const step = Number(process.env.LOG_BLOCKS ?? 5_000);
  for (let back = 0; back < 12 && seen.size < 400; back++) {
    for (const address of tokens) {
      const logs = await provider.getLogs({ address, topics: [id('Transfer(address,address,uint256)')], fromBlock: head - (back + 1) * step + 1, toBlock: head - back * step }).catch(() => []);
      for (const log of logs.slice(-300)) if (log.topics[2]) seen.add(`0x${log.topics[2].slice(26)}`);
    }
  }
  return [...seen];
}
let me: string | undefined;
let has: bigint[] = [];
for (const candidates of [async () => (given ? [given] : await pairPools()), receivers]) {
  const list = (await candidates()).filter((address) => !own.has(address.toLowerCase()));
  const held = await Promise.all(list.map((address) => balancesOf(address).catch(() => [0n, 0n])));
  // the one whose smaller side is the largest, both told as parts of the most anybody here has
  const [most0, most1] = [0, 1].map((side) => held.reduce((top, one) => (one[side]! > top ? one[side]! : top), 1n)) as [bigint, bigint];
  let best = 0;
  list.forEach((address, index) => {
    const both = Math.min(Number(held[index]![0]!) / Number(most0), Number(held[index]![1]!) / Number(most1));
    if (both > best && held[index]!.every((amount) => amount > 1_000n)) [best, me, has] = [both, getAddress(address), held[index]!];
  });
  if (me) break;
}
// nobody has both: somebody with one of them buys the other in this very pool first, for a price moved by about 0.5 %
let buys: { side: 0 | 1; amount: bigint } | undefined;
if (!me) {
  const depth = v4 ? ((await v4.stateView.getLiquidity!(poolId)) as bigint) : ((await new Contract(poolId, ['function liquidity() view returns (uint128)'], provider).liquidity!()) as bigint);
  const wanted = [((depth << 96n) / root) / 400n, (depth * root) / (1n << 96n) / 400n] as const;
  const lists = await Promise.all(tokens.map((address) => fetch(`${DEXSCREENER_API}/token-pairs/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`).then((response) => response.json()).catch(() => [])));
  const holders = [...new Set([...(given ? [given] : []), ...lists.flatMap((list) => (Array.isArray(list) ? list : []).map((pair: any) => String(pair.pairAddress))), ...(await receivers())])]
    .filter((address) => /^0x[0-9a-f]{40}$/i.test(address) && !own.has(address.toLowerCase()));
  const held = await Promise.all(holders.map((address) => balancesOf(address).catch(() => [0n, 0n])));
  for (const side of [0, 1] as const) {
    const index = held.findIndex((one) => wanted[side] > 1_000n && one[side]! > wanted[side] * 3n);
    if (index < 0 || me) continue;
    [me, buys] = [getAddress(holders[index]!), { side, amount: wanted[side] }];
  }
}
if (!me) throw new Error('niemand gefunden, der einen der beiden Token hält: als letztes Argument angeben');
const approve = (address: string, spender: string): RehearsalStep => ({ to: address, data: erc20.encodeFunctionData('approve', [spender, (1n << 255n) - 1n]) });
const look = (side: 0 | 1): RehearsalStep => ({ to: tokens[side], data: erc20.encodeFunctionData('balanceOf', [me!]) });
const until = Number(deadline);
const MAX = (1n << 128n) - 1n;
const allow = onV4
  ? tokens.flatMap((address) => [approve(address, PERMIT2), ...[contracts.positionManager, contracts.swapRouter].map((spender) => ({ to: PERMIT2, data: permit2ApproveData(address, spender, (1n << 160n) - 1n, until) }))])
  : tokens.flatMap((address) => [contracts.positionManager, contracts.swapRouter].map((spender) => approve(address, spender)));
const swapping = (side: 0 | 1, amountIn: bigint): RehearsalStep => ({
  to: contracts.swapRouter,
  data: key
    ? swapData({ key, zeroForOne: side === 0, amountIn, amountOutMinimum: 0n, weth: v4!.weth, deadline, hopPrice: v4!.hopPrice })
    : adapter!.swapData({ tokenIn: tokens[side], tokenOut: tokens[side === 0 ? 1 : 0], key: poolKey, recipient: me!, deadline, amountIn, amountOutMinimum: 0n }),
});
const why = (results: readonly StepResult[] | undefined, steps: readonly RehearsalStep[]) => {
  const at = results?.findIndex(({ ok }) => !ok) ?? -1;
  return !results ? 'keine Antwort' : at < 0 ? undefined : `Schritt ${at + 1} von ${steps.length}: ${refusalWords(results[at]!.data) || results[at]!.data.slice(0, 74)}`;
};
const before: RehearsalStep[] = buys ? [swapping(buys.side, buys.amount)] : [];
if (buys) {
  const steps = [...allow, ...before, look(0), look(1)];
  const [bought] = await rehearse(provider, me, [steps]);
  const failed = why(bought, steps);
  if (failed) throw new Error(`Kauf des anderen Token: ${failed}`);
  has = [wordOf(bought!.at(-2))!, wordOf(bought!.at(-1))!];
  console.log(`niemand hält beide Token: ${me} tauscht hier zuerst ${text(buys.amount, buys.side)}`);
}
console.log(`${chainInfo(chainId)?.name} ${dexId} ${symbols.join('/')} (Schlüssel ${key ? `${key.fee}/${spacing}` : poolKey}), gespielt an ${me} mit ${text(has[0]!, 0)} und ${text(has[1]!, 1)}`);

// a position of a tenth of what they hold, about 2 % around the price
const near = (at: number) => Math.floor(at / spacing) * spacing;
const [lower, upper] = [near(tick - Math.max(200, spacing)), near(tick + Math.max(200, spacing)) + spacing];
const [low, high] = [sqrtPriceX96AtTick(lower), sqrtPriceX96AtTick(upper)];
const [most0, most1] = [has[0]! / 10n, has[1]! / 10n];
const liquidity = liquidityForAmounts(root, low, high, most0, most1);
const part = buys ? 60n : 99n; // (the price moved a little since `root` was read when something was bought before)
const mint: RehearsalStep = {
  to: contracts.positionManager,
  data: key
    ? depositData({ key, liquidity: (liquidity * part) / 100n, amount0Max: most0, amount1Max: most1, weth: v4!.weth, deadline, mint: { tickLower: lower, tickUpper: upper, owner: me } })
    : adapter!.mintData({ token0: tokens[0], token1: tokens[1], key: poolKey, tickLower: lower, tickUpper: upper, amount0Desired: most0, amount1Desired: most1, amount0Min: 0n, amount1Min: 0n, recipient: me, deadline }),
};
const first = [...allow, ...before, mint];
const [opened] = await rehearse(provider, me, [first]);
const failed = why(opened, first);
if (failed) throw new Error(`Anlegen: ${failed}`);
const tokenId = key ? ((await v4!.npm.nextTokenId!()) as bigint) : wordOf(opened!.at(-1))!;

// the same once more, with everything after it
const npm = new Interface([
  'function decreaseLiquidity((uint256 tokenId, uint128 liquidity, uint256 amount0Min, uint256 amount1Min, uint256 deadline) params) payable returns (uint256, uint256)',
  'function collect((uint256 tokenId, address recipient, uint128 amount0Max, uint128 amount1Max) params) payable returns (uint256, uint256)',
  'function burn(uint256 tokenId) payable',
]);
const made = key ? (liquidity * part) / 100n : BigInt(`0x${opened!.at(-1)!.data.slice(66, 130)}`);
const swapIn = most1 / 50n;
const swap = swapping(1, swapIn);
const out: RehearsalStep[] = key
  ? [
      { to: contracts.positionManager, data: withdrawData({ tokenId, liquidity: 0n, amount0Min: 0n, amount1Min: 0n, key, weth: v4!.weth, deadline }) },
      look(0),
      look(1),
      { to: contracts.positionManager, data: withdrawData({ tokenId, liquidity: made, amount0Min: 0n, amount1Min: 0n, key, weth: v4!.weth, deadline }) },
    ]
  : [
      { to: contracts.positionManager, data: npm.encodeFunctionData('collect', [[tokenId, me, MAX, MAX]]) },
      look(0),
      look(1),
      { to: contracts.positionManager, data: npm.encodeFunctionData('decreaseLiquidity', [[tokenId, made, 0n, 0n, deadline]]) },
      { to: contracts.positionManager, data: npm.encodeFunctionData('collect', [[tokenId, me, MAX, MAX]]) },
      { to: contracts.positionManager, data: npm.encodeFunctionData('burn', [tokenId]) },
    ];
const all = [...allow, ...before, look(0), look(1), mint, look(0), look(1), swap, look(0), look(1), ...out, look(0), look(1)];
const [played] = await rehearse(provider, me, [all]);
const broken = why(played, all);
if (broken) throw new Error(`Ablauf: ${broken}`);
const seen = all.flatMap((step, index) => (step.data.startsWith(erc20.getFunction('balanceOf')!.selector) ? [wordOf(played![index])!] : []));
const at = (turn: number) => [seen[turn * 2]!, seen[turn * 2 + 1]!] as const;
const change = (from: number, to: number) => ([0, 1] as const).map((side) => `${at(to)[side] >= at(from)[side] ? '+' : '−'}${text(at(to)[side] >= at(from)[side] ? at(to)[side] - at(from)[side] : at(from)[side] - at(to)[side], side)}`).join(', ');
const gas = (step: RehearsalStep) => played![all.indexOf(step)]!.gas;
console.log(`  angelegt #${tokenId} (Ticks ${lower} bis ${upper}): ${change(0, 1)}, Gas ${gas(mint)}`);
console.log(`  getauscht: ${change(1, 2)}, Gas ${gas(swap)}`);
console.log(`  Gebühren: ${change(2, 3)}`);
console.log(`  aufgelöst: ${change(3, 4)}, Gas ${played!.slice(-out.length - 2 + 3, -2).reduce((sum, step) => sum + step.gas, 0n)}`);
console.log(`  unter dem Strich: ${change(0, 4)}`);
process.exit(0);

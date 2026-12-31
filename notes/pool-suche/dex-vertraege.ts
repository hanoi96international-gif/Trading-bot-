// The contracts of a DEX that is new to the app, from one of its pools: its factory (and who may change it), the
// position manager (the owner in the pool's Mint events), the routers (the senders in its Swap events that name the same
// factory). What a contract is, is told by what it answers and which calls its code knows, never by its name.
// Usage: NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/dex-vertraege.ts <chainId> <pool> [<pool> …]   (about 20 s a pool)
import { Contract, getAddress, id } from 'ethers';
import { chainInfo } from '../../src/chains.ts';
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { providerOf } from '../../scripts/finder-list.ts';

const [chainId, ...pools] = process.argv.slice(2) as [string, ...string[]];
const provider: any = providerOf(chainId);
const WINDOWS = Number(process.env.FENSTER ?? 12);
/** An answer of a contract, "-" where it has none. */
const ask = async (address: string, signature: string, ...args: unknown[]): Promise<string> => {
  try {
    return String(await new Contract(address, [`function ${signature}`], provider)[signature.split('(')[0]!]!(...args));
  } catch {
    return '-';
  }
};
const MINT = id('Mint(address,address,int24,int24,uint128,uint256,uint256)');
/** Swap of Uniswap V3 and Algebra, of PancakeSwap (two more amounts), of Algebra Integral (two more fees). */
const SWAPS = ['Swap(address,address,int256,int256,uint160,uint128,int24)', 'Swap(address,address,int256,int256,uint160,uint128,int24,uint128,uint128)', 'Swap(address,address,int256,int256,uint160,uint128,int24,uint24,uint24)'].map(id);
const CALLS: [string, string][] = [
  ['414bf389', 'exactInputSingle mit deadline (erster SwapRouter)'],
  ['04e45aaf', 'exactInputSingle ohne deadline (SwapRouter02)'],
  ['a026383e', 'exactInputSingle nach tickSpacing (Slipstream)'],
  ['bc651188', 'exactInputSingle ohne Gebühr (Algebra)'],
  ['1679c792', 'exactInputSingle mit deployer (Algebra Integral)'],
  ['c6a5026a', 'quoteExactInputSingle (QuoterV2)'],
  ['88316456', 'mint nach Gebühr (Uniswap)'],
  ['b5007d1f', 'mint nach tickSpacing (Slipstream)'],
  ['fe3f3be7', 'mint mit deployer (Algebra Integral)'],
];

const head = await provider.getBlock('latest');
/** The block of a time: a guess by the blocks' pace, set right by asking. */
async function blockAt(time: number): Promise<number> {
  let [low, high] = [1, head.number as number];
  let [lowTime, highTime] = [Number((await provider.getBlock(1)).timestamp), Number(head.timestamp)];
  for (let turn = 0; turn < 40 && high - low > 1; turn++) {
    // by proportion, now and then by halves (chains whose pace changed)
    const guess = turn % 3 === 2 ? Math.floor((low + high) / 2) : low + Math.floor(((time - lowTime) / Math.max(1, highTime - lowTime)) * (high - low));
    const at = Math.min(high - 1, Math.max(low + 1, guess));
    const block = await provider.getBlock(at);
    if (!block) return high;
    if (Number(block.timestamp) <= time) [low, lowTime] = [at, Number(block.timestamp)];
    else [high, highTime] = [at, Number(block.timestamp)];
  }
  return low;
}
/** Logs of a pool in windows, forwards from a block or backwards from the head; what the node refuses is counted. */
async function logsOf(address: string, topics: unknown[], from: number, step: number, windows: number): Promise<{ logs: any[]; refused: number }> {
  const parts = await Promise.all(Array.from({ length: windows }, (_, index) => {
    const start = Math.max(0, from + index * step);
    return start > head.number ? [] : provider.getLogs({ address, topics, fromBlock: start, toBlock: Math.min(head.number, start + step - 1) }).catch(() => undefined);
  }));
  return { logs: parts.flatMap((part) => part ?? []), refused: parts.filter((part) => part === undefined).length };
}
const count = (logs: any[], topic: number): [string, number][] => {
  const seen = new Map<string, number>();
  for (const log of logs) if (log.topics[topic]) seen.set(getAddress(`0x${log.topics[topic].slice(26)}`), (seen.get(getAddress(`0x${log.topics[topic].slice(26)}`)) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1]);
};
async function describe(address: string): Promise<string> {
  const code = await provider.getCode(address);
  if (code === '0x') return 'keine Verträge dort';
  const [name, factory, weth, native, manager] = await Promise.all([ask(address, 'name() view returns (string)'), ask(address, 'factory() view returns (address)'), ask(address, 'WETH9() view returns (address)'), ask(address, 'WNativeToken() view returns (address)'), ask(address, 'positionManager() view returns (address)')]);
  const calls = CALLS.filter(([selector]) => code.includes(selector)).map(([, words]) => words);
  return `${(code.length - 2) / 2} Bytes, name ${name}, factory ${factory}, WETH9 ${weth !== '-' ? weth : native}, positionManager ${manager}; kennt: ${calls.join(', ') || 'nichts davon'}`;
}

for (const pool of pools.map((address) => getAddress(address))) {
  const [factory, fee, spacing, token0, token1, liquidity] = await Promise.all(['factory() view returns (address)', 'fee() view returns (uint24)', 'tickSpacing() view returns (int24)', 'token0() view returns (address)', 'token1() view returns (address)', 'liquidity() view returns (uint128)'].map((call) => ask(pool, call)));
  const [symbol0, symbol1, owner, poolDeployer] = await Promise.all([ask(token0!, 'symbol() view returns (string)'), ask(token1!, 'symbol() view returns (string)'), ask(factory!, 'owner() view returns (address)'), ask(factory!, 'poolDeployer() view returns (address)')]);
  console.log(`\n${chainInfo(chainId)?.name} ${symbol0}/${symbol1} ${pool}\n  Fabrik ${factory}, Besitzer ${owner}, poolDeployer ${poolDeployer}; Gebühr ${fee}, Tick-Abstand ${spacing}, Liquidität ${liquidity}`);
  const pair: any = (await fetch(`${DEXSCREENER_API}/latest/dex/pairs/${DEXSCREENER_CHAINS[chainId]}/${pool}`).then((answer) => answer.json()).catch(() => undefined))?.pairs?.[0];
  console.log(`  DexScreener: ${pair ? `${pair.dexId} ${(pair.labels ?? []).join()} ${Math.round(pair.liquidity?.usd ?? 0)} $, ${Math.round(pair.volume?.h24 ?? 0)} $/Tag, angelegt ${pair.pairCreatedAt ? new Date(pair.pairCreatedAt).toISOString().slice(0, 16) : '?'}` : 'kennt den Pool nicht'}`);
  const step = Number(process.env.BLOECKE ?? 1_000);
  if (pair?.pairCreatedAt) {
    const born = await blockAt(Math.floor(pair.pairCreatedAt / 1000) - 5);
    const minted = await logsOf(pool, [MINT], born, step, WINDOWS);
    console.log(`  Mint ab Block ${born}: ${minted.logs.length}${minted.refused ? ` (${minted.refused} Abfragen abgelehnt)` : ''}`);
    for (const [address, times] of count(minted.logs, 1).slice(0, 4)) console.log(`    Besitzer der Liquidität ${address} (${times}): ${await describe(address)}`);
  }
  const lately = await logsOf(pool, [MINT], head.number - WINDOWS * step, step, WINDOWS);
  console.log(`  Mint der letzten ${WINDOWS * step} Blöcke: ${lately.logs.length}${lately.refused ? ` (${lately.refused} Abfragen abgelehnt)` : ''}`);
  for (const [address, times] of count(lately.logs, 1).slice(0, 4)) console.log(`    Besitzer der Liquidität ${address} (${times}): ${await describe(address)}`);
  const swapped = await logsOf(pool, [SWAPS], head.number - WINDOWS * step, step, WINDOWS);
  const senders = count(swapped.logs, 1);
  console.log(`  Tausche der letzten ${WINDOWS * step} Blöcke: ${swapped.logs.length}, ${senders.length} Absender${swapped.refused ? ` (${swapped.refused} Abfragen abgelehnt)` : ''}`);
  const same = await Promise.all(senders.slice(0, 40).map(async ([address, times]) => ({ address, times, factory: await ask(address, 'factory() view returns (address)') })));
  for (const { address, times } of same.filter((one) => one.factory !== '-' && (one.factory === factory || one.factory === poolDeployer))) console.log(`    Router ${address} (${times}): ${await describe(address)}`);
}
process.exit(0);

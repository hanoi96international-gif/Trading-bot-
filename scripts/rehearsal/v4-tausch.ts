// Swaps in the V4 pools of a chain as the app sends them, worked out by the node (eth_simulateV1, nothing is sent):
// the app's quote against what arrives. One or two pools per hook, and the largest without one.
// Usage: POOLS=<folder with v4-<chainId>.json from scripts/pool-scan/zaehlen.ts> \
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/rehearsal/v4-tausch.ts <chainId> [hooks] [plain]
// Results and what they mean: notes/tausch/README.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { AbiCoder, Interface, JsonRpcProvider, Network, ZeroAddress, getAddress, formatUnits } from 'ethers';
import { chainInfo } from '../../src/chains.ts';
import { dexContracts } from '../../src/dexes.ts';
import { PERMIT2 } from '../../src/dexes.ts';
import { UniswapV4, permit2ApproveData, swapData, type PoolKey, hookTakesFromSwaps, hookLeavesLiquidityAlone } from '../../src/uniswap-v4.ts';

const [chainId, maxHooks = '60', maxPlain = '20'] = process.argv.slice(2) as [string, string?, string?];
const S = process.env.POOLS ?? 'dist/pool-scan';
const chain = chainInfo(chainId)!;
const provider = new JsonRpcProvider(process.env.RPC ?? chain.rpcUrl, Network.from(Number(chainId)), { staticNetwork: true, batchMaxCount: 10, batchStallTime: 5 });
const contracts = dexContracts('uniswap-v4', chainId)!;
const v4 = new UniswapV4({ positionManager: contracts.positionManager, stateView: contracts.factory ?? (contracts as any).stateView, quoter: contracts.quoter, swapRouter: contracts.swapRouter } as any, provider);
const problem = await v4.init();
if (problem) throw new Error(problem);
const manager = getAddress(await v4.npm.poolManager());
type Row = { id: string; tokens: [string, string]; key: number; spacing: number; hook: string; slot0: string; liquidity: string };
const data = JSON.parse(readFileSync(`${S}/v4-${chainId}.json`, 'utf8')) as { usd: [string, number][]; decimals: [string, number][]; rows: Row[] };
const lower = <T,>(list: [string, T][]) => new Map(list.map(([key, value]) => [key.toLowerCase(), value]));
const usd = lower(data.usd);
const decimals = lower(data.decimals);
const wethKey = v4.weth.toLowerCase();
const priceOf = (token: string) => usd.get(token.toLowerCase()) ?? (token === ZeroAddress ? usd.get(wethKey) : undefined);
const decimalsOf = (token: string) => decimals.get(token.toLowerCase()) ?? (token === ZeroAddress ? 18 : undefined);
/** Dollars of the known side within a percent of the price: how deep the pool is there. */
const depth = (row: Row) => {
  const sqrt = Number(BigInt(row.slot0) & ((1n << 160n) - 1n)) / 2 ** 96;
  const L = Number(row.liquidity);
  let best = 0;
  row.tokens.forEach((token, i) => {
    const price = priceOf(token);
    const dec = decimalsOf(token);
    if (price === undefined || dec === undefined || !(sqrt > 0)) return;
    const amount = i === 0 ? (L / sqrt) * 0.005 : L * sqrt * 0.005;
    best = Math.max(best, (amount / 10 ** dec) * price);
  });
  return best;
};
const rows = data.rows.map((row) => ({ row, depth: depth(row) })).filter((entry) => entry.depth > 100 && entry.depth < 1e9).sort((a, b) => b.depth - a.depth);
const hooks = new Map<string, number>();
const picked: typeof rows = [];
let plain = 0;
for (const entry of rows) {
  const hook = entry.row.hook.toLowerCase();
  if (hook === ZeroAddress) { if (plain++ < Number(maxPlain)) picked.push(entry); continue; }
  const seen = hooks.get(hook) ?? 0;
  if (seen >= 1 || (seen === 0 && hooks.size >= Number(maxHooks))) continue;
  hooks.set(hook, seen + 1);
  picked.push(entry);
}
const allHooks = new Set(rows.map(({ row }) => row.hook.toLowerCase()));
console.log(`${chain.name}: ${rows.length} Pools mit Tiefe über 100 $, ${allHooks.size - 1} Hooks; geprüft: ${picked.length}`);

const ME = '0x1111222233334444555566667777888899990000';
const erc20 = new Interface(['function transfer(address,uint256) returns (bool)', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function deposit() payable', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)']);
const errors = new Interface(['error V4TooLittleReceived(uint256,uint256)', 'error WrappedError(address target, bytes4 selector, bytes reason, bytes details)', 'error Error(string)', 'error Panic(uint256)', 'error ExecutionFailed(uint256 commandIndex, bytes message)', 'error CurrencyNotSettled()', 'error InsufficientAllowance(uint256)', 'error AllowanceExpired(uint256)', 'error PoolNotInitialized()', 'error SliceOutOfBounds()', 'error UnexpectedRevertBytes(bytes)', 'error QuoteSwap(uint256)', 'error NotEnoughLiquidity(bytes32)', 'error InvalidEthSender()', 'error HookNotImplemented()']);
const say = (hex: string | undefined): string => {
  if (!hex || hex === '0x') return 'ohne Grund';
  try {
    const parsed = errors.parseError(hex);
    if (parsed?.name === 'WrappedError') return `Hook ${parsed.args[0].slice(0, 8)} ${parsed.args[1]}: ${say(parsed.args[2])}`;
    if (parsed?.name === 'ExecutionFailed') return `Befehl ${parsed.args[0]}: ${say(parsed.args[1])}`;
    if (parsed?.name === 'UnexpectedRevertBytes') return `Quoter: ${say(parsed.args[0])}`;
    if (parsed) return `${parsed.name}(${parsed.args.map(String).join(', ').slice(0, 90)})`;
  } catch {}
  return hex.slice(0, 10) + (hex.length > 10 ? `… (${(hex.length - 2) / 2} Bytes)` : '');
};
interface SimCall { from: string; to: string; data: string; value?: string }
async function simulate(calls: SimCall[]): Promise<{ status: string; returnData: string; error?: { message: string; data?: string }; gasUsed: string }[]> {
  const result = await provider.send('eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: { [ME]: { balance: '0x3635c9adc5dea00000' } }, calls }], validation: false, traceTransfers: false }, 'latest']);
  return result[0].calls;
}
const word = (hex: string) => (hex && hex !== '0x' ? BigInt(hex.slice(0, 66)) : 0n);
/** What a swap of `amountIn` through the router brings, as the app sends it. */
async function real(key: PoolKey, zeroForOne: boolean, amountIn: bigint): Promise<{ out?: bigint; gas?: number; error?: string }> {
  const [cIn, cOut] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const [tokenIn, tokenOut] = [v4.bookToken(cIn), v4.bookToken(cOut)];
  const fund: SimCall = tokenIn === v4.weth ? { from: ME, to: tokenIn, data: erc20.encodeFunctionData('deposit'), value: `0x${amountIn.toString(16)}` } : { from: manager, to: tokenIn, data: erc20.encodeFunctionData('transfer', [ME, amountIn]) };
  const balance: SimCall = { from: ME, to: tokenOut, data: erc20.encodeFunctionData('balanceOf', [ME]) };
  const held: SimCall = { from: ME, to: tokenIn, data: erc20.encodeFunctionData('balanceOf', [ME]) };
  const calls: SimCall[] = [
    fund, held,
    { from: ME, to: tokenIn, data: erc20.encodeFunctionData('approve', [PERMIT2, amountIn]) },
    { from: ME, to: PERMIT2, data: permit2ApproveData(tokenIn, contracts.swapRouter, amountIn, Math.floor(Date.now() / 1000) + 86_400) },
    balance,
    { from: ME, to: contracts.swapRouter, data: swapData({ key, zeroForOne, amountIn, amountOutMinimum: 0n, weth: v4.weth, deadline: 2n ** 40n, hopPrice: v4.hopPrice }) },
    balance,
  ];
  const done = await simulate(calls);
  if (done[0]!.status !== '0x1') return { error: `kein Guthaben zum Testen (${say(done[0]!.error?.data ?? done[0]!.returnData)})` };
  if (word(done[1]!.returnData) < amountIn) return { error: `Steuer beim Überweisen: ${word(done[1]!.returnData)} von ${amountIn}` };
  // (0x3f68539a: a token that lets Permit2 take everything anyway refuses an approval; the app asks the allowance first)
  const fixed = String(done[2]!.error?.data ?? done[2]!.returnData).startsWith('0x3f68539a');
  for (const [i, name] of [[2, 'approve'], [3, 'Permit2']] as const) if (done[i]!.status !== '0x1' && !(i === 2 && fixed)) return { error: `${name}: ${say(done[i]!.error?.data ?? done[i]!.returnData)}` };
  if (done[5]!.status !== '0x1') return { error: say(done[5]!.error?.data ?? done[5]!.returnData) || done[5]!.error?.message };
  return { out: word(done[6]!.returnData) - word(done[4]!.returnData), gas: Number(done[5]!.gasUsed) };
}
/** Buys and sells all of it again in the same block: what comes back of what was paid. */
async function roundTrip(key: PoolKey, buyZeroForOne: boolean, amountIn: bigint, bought: bigint): Promise<{ out?: bigint; error?: string }> {
  const [cIn, cOut] = buyZeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const [pay, get] = [v4.bookToken(cIn), v4.bookToken(cOut)];
  const until = Math.floor(Date.now() / 1000) + 86_400;
  const leg = (token: string, amount: bigint, zeroForOne: boolean): SimCall[] => [
    { from: ME, to: token, data: erc20.encodeFunctionData('approve', [PERMIT2, amount]) },
    { from: ME, to: PERMIT2, data: permit2ApproveData(token, contracts.swapRouter, amount, until) },
    { from: ME, to: contracts.swapRouter, data: swapData({ key, zeroForOne, amountIn: amount, amountOutMinimum: 0n, weth: v4.weth, deadline: 2n ** 40n, hopPrice: v4.hopPrice }) },
  ];
  const fund: SimCall = pay === v4.weth ? { from: ME, to: pay, data: erc20.encodeFunctionData('deposit'), value: `0x${amountIn.toString(16)}` } : { from: manager, to: pay, data: erc20.encodeFunctionData('transfer', [ME, amountIn]) };
  const balance: SimCall = { from: ME, to: pay, data: erc20.encodeFunctionData('balanceOf', [ME]) };
  const done = await simulate([fund, ...leg(pay, amountIn, buyZeroForOne), balance, ...leg(get, bought, !buyZeroForOne), balance]);
  if (done[3]!.status !== '0x1') return { error: `Kauf: ${say(done[3]!.error?.data ?? done[3]!.returnData)}` };
  if (done[7]!.status !== '0x1') return { error: `Verkauf: ${say(done[7]!.error?.data ?? done[7]!.returnData)}` };
  return { out: word(done[8]!.returnData) - word(done[4]!.returnData) };
}
const reasonOf = (error: any): string => {
  const hex = error?.data ?? error?.info?.error?.data;
  if (typeof hex === 'string' && hex !== '0x') return say(hex);
  return String(error?.shortMessage ?? error?.message ?? error).slice(0, 140);
};
const out: any[] = [];
let next = 0;
const text = async (token: string) => {
  if (token === ZeroAddress) return chain.gasSymbol ?? 'ETH';
  try { return erc20.decodeFunctionResult('symbol', await provider.call({ to: token, data: erc20.encodeFunctionData('symbol') }))[0] as string; } catch { return token.slice(0, 8); }
};
await Promise.all(Array.from({ length: 6 }, async () => {
  for (;;) {
    const entry = picked[next++];
    if (!entry) return;
    const { row } = entry;
    const key: PoolKey = { currency0: getAddress(row.tokens[0]), currency1: getAddress(row.tokens[1]), fee: row.key, tickSpacing: row.spacing, hooks: getAddress(row.hook) };
    const knownIs0 = priceOf(row.tokens[0]) !== undefined;
    const known = row.tokens[knownIs0 ? 0 : 1];
    const amountIn = BigInt(Math.floor((25 / priceOf(known)!) * 10 ** decimalsOf(known)!));
    const record: any = { id: row.id, hook: row.hook, fee: row.key, depth: Math.round(entry.depth) };
    try {
      record.pair = (await Promise.all(row.tokens.map(text))).join('/');
      for (const way of ['kauf', 'verkauf'] as const) {
        const zeroForOne = way === 'kauf' ? knownIs0 : !knownIs0;
        const amount = way === 'kauf' ? amountIn : record.kauf?.quote ? BigInt(record.kauf.quote) : undefined;
        if (!amount) break;
        if (way === 'verkauf') {
          if (record.kauf?.real === undefined) break;
          const back = await roundTrip(key, knownIs0, amountIn, BigInt(record.kauf.real)).catch((error) => ({ error: `Simulation: ${reasonOf(error)}` }) as { out?: bigint; error?: string });
          record.zurueck = back.out === undefined ? { error: back.error } : { verlust: Number(((amountIn - back.out) * 1_000_000n) / amountIn) / 10_000 };
        }
        const [quote, actual] = await Promise.all([
          v4.quote(key, zeroForOne, amount, ME, false).then(({ amountOut }) => ({ amountOut }), (error) => ({ error: reasonOf(error) })),
          real(key, zeroForOne, amount).catch((error) => ({ error: `Simulation: ${reasonOf(error)}` }) as { out?: bigint; gas?: number; error?: string }),
        ]);
        record[way] = {
          quote: 'amountOut' in quote ? String(quote.amountOut) : undefined, quoteError: 'error' in quote ? quote.error : undefined,
          real: actual.out === undefined ? undefined : String(actual.out), realError: actual.error, gas: actual.gas,
          diff: 'amountOut' in quote && actual.out !== undefined && quote.amountOut ? Number(((actual.out - quote.amountOut) * 1_000_000n) / quote.amountOut) / 10_000 : undefined,
        };
      }
    } catch (error) { record.error = reasonOf(error); }
    out.push(record);
  }
}));
writeFileSync(`${S}/tausch-${chainId}.json`, JSON.stringify(out, null, 1));
const count = { gleich: 0, wenigerAlsHalbProzent: 0, schlechter: 0, quoteOkRealNicht: 0, quoteNichtRealOk: 0, beideNicht: 0, nichtPruefbar: 0 };
for (const record of out.sort((a, b) => b.depth - a.depth)) {
  for (const way of ['kauf', 'verkauf'] as const) {
    const r = record[way];
    if (!r) continue;
    const bits = BigInt(record.hook) & 0x3fffn;
    const tag = record.hook === ZeroAddress ? 'ohne Hook' : `Hook ${record.hook.slice(0, 8)} ${bits.toString(2).padStart(14, '0')}${hookTakesFromSwaps(record.hook) ? ' nimmt' : ''}${hookLeavesLiquidityAlone(record.hook) ? '' : ' redet bei Ein-/Auszahlen mit'}`;
    let kind: keyof typeof count;
    if (r.realError?.startsWith('kein Guthaben') || r.realError?.startsWith('Steuer beim')) kind = 'nichtPruefbar';
    else if (r.quote && r.real !== undefined) kind = r.diff > -0.0001 ? 'gleich' : r.diff > -0.5 ? 'wenigerAlsHalbProzent' : 'schlechter';
    else if (r.quote) kind = 'quoteOkRealNicht';
    else if (r.real !== undefined) kind = 'quoteNichtRealOk';
    else kind = 'beideNicht';
    count[kind]++;
    if (kind !== 'gleich') console.log(`${kind.padEnd(22)} ${way.padEnd(8)} ${String(record.pair).slice(0, 26).padEnd(26)} ${String(record.depth).padStart(9)} $ ${tag} | Quote ${r.quote ? 'ok' : r.quoteError} | echt ${r.real !== undefined ? `${r.diff ?? '?'} %` : r.realError} | ${record.id.slice(0, 10)}`);
  }
}
const trips = out.filter((record) => record.zurueck);
const lost = trips.filter((record) => record.zurueck.verlust !== undefined).map((record) => record.zurueck.verlust as number).sort((a, b) => a - b);
for (const record of trips) if (record.zurueck.error || record.zurueck.verlust > 10) console.log(`hin und zurueck        ${String(record.pair).slice(0, 26).padEnd(26)} ${record.zurueck.error ?? `${record.zurueck.verlust.toFixed(1)} % weg`} | Hook ${record.hook === ZeroAddress ? 'keiner' : record.hook.slice(0, 10)} | ${record.id.slice(0, 10)}`);
console.log(`Hin und zurück: ${trips.length} geprüft, Mitte ${lost[lost.length >> 1]?.toFixed(2)} % weg, über 10 %: ${lost.filter((each) => each > 10).length}, Verkauf unmöglich: ${trips.filter((record) => record.zurueck.error).length}`);
console.log(JSON.stringify(count));
provider.destroy();

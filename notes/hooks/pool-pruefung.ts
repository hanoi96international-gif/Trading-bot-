// What a Uniswap V4 pool with a hook really does to liquidity: the hook's rights and owner, the pool's fee of now, the
// swaps of the last blocks with the fee each paid, and whether that fee reached the liquidity (feeGrowthGlobal).
// NODE_USE_ENV_PROXY=1 npx tsx notes/hooks/pool-pruefung.ts <poolId> <hook> [blocks]
import { AbiCoder, Contract, JsonRpcProvider, id as topic, keccak256, toBeHex } from 'ethers';
const [poolId, hook, span = '400000'] = process.argv.slice(2);
const p = new JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com', 4663, { staticNetwork: true, batchMaxCount: 1 });
const PM = '0x8366a39CC670B4001A1121B8F6A443A643e40951';
const VIEW = '0xF3334192D15450CdD385c8B70e03f9A6bD9E673b';
const view = new Contract(VIEW, ['function getSlot0(bytes32) view returns (uint160 p,int24 t,uint24 protocolFee,uint24 lpFee)', 'function getFeeGrowthGlobals(bytes32) view returns (uint256 a,uint256 b)', 'function getLiquidity(bytes32) view returns (uint128)'], p);
const flags = ['afterRemoveReturnsDelta', 'afterAddReturnsDelta', 'afterSwapReturnsDelta', 'beforeSwapReturnsDelta', 'afterDonate', 'beforeDonate', 'afterSwap', 'beforeSwap', 'afterRemoveLiquidity', 'beforeRemoveLiquidity', 'afterAddLiquidity', 'beforeAddLiquidity', 'afterInitialize', 'beforeInitialize'];
const bits = Number(BigInt(hook!) & 0x3fffn);
console.log('Rechte:', flags.filter((_, i) => bits & (1 << i)).join(', '));
const code = await p.getCode(hook!);
const slot = await p.getStorage(hook!, '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc');
console.log('Code', (code.length - 2) / 2, 'Byte, EIP-1967-Implementierung', slot);
const selectors = [...new Set([...code.matchAll(/63([0-9a-f]{8})14/g)].map((m) => `0x${m[1]}`))];
console.log('Selektoren', selectors.join(' '));
for (const name of ['owner()', 'poolManager()', 'feeRecipient()', 'treasury()', 'protocolFeeBps()', 'fee()', 'baseFee()', 'admin()', 'paused()']) {
  try { console.log(name, await p.call({ to: hook, data: topic(name).slice(0, 10) })); } catch { /* not there */ }
}
const now = await p.getBlockNumber();
const s = await view.getSlot0(poolId); const g = await view.getFeeGrowthGlobals(poolId); const L = await view.getLiquidity(poolId);
console.log('Block', now, 'Tick', s.t, 'lpFee', s.lpFee, 'protocolFee', s.protocolFee, 'L', L, 'growth', g.a, g.b);
const swap = topic('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)');
let to = now; const logs: any[] = []; const end = Math.max(0, now - Number(span));
while (to > end && logs.length < 60) { const from = Math.max(end, to - 9999); try { logs.unshift(...(await p.getLogs({ address: PM, topics: [swap, poolId!], fromBlock: from, toBlock: to }))); } catch (e) { console.log(String(e).slice(0, 120)); break; } to = from - 1; }
console.log(logs.length, 'Swaps seit Block', to);
for (const log of logs.slice(-14)) {
  const [a0, a1, , liq, tick, fee] = AbiCoder.defaultAbiCoder().decode(['int128', 'int128', 'uint160', 'uint128', 'int24', 'uint24'], log.data);
  const receipt = await p.getTransactionReceipt(log.transactionHash);
  const transfers = receipt!.logs.filter((l) => l.topics[0] === topic('Transfer(address,address,uint256)') && l.topics.length === 3 && (l.topics[2]!.endsWith(hook!.slice(2).toLowerCase()) || l.topics[1]!.endsWith(hook!.slice(2).toLowerCase())));
  console.log(log.blockNumber, 'a0', a0, 'a1', a1, 'Gebühr', fee, 'L', liq, 'Tick', tick, 'Hook-Überweisungen', transfers.map((t) => `${t.address.slice(0, 8)} ${t.topics[1]!.slice(-6)}→${t.topics[2]!.slice(-6)} ${BigInt(t.data)}`).join(' | ') || '-', log.transactionHash);
}

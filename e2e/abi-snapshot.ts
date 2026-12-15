// Writes test/aero-abi-snapshot.json from the compiled Aero contracts (run e2e/vorbereiten.sh first) and the
// published Uniswap V3 and V4 artifacts (npm packages, installed by vorbereiten.sh): for every function the bot calls,
// the full signature as compiled. test/abi.test.ts compares against it.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Interface } from 'ethers';
import * as abis from '../src/abis.ts';

const out = process.env.SLIPSTREAM_OUT ?? fileURLToPath(new URL('./metadex-slipstream-public/out', import.meta.url));
const uni = fileURLToPath(new URL('./.soldeps/node_modules/@uniswap', import.meta.url));
const v4 = fileURLToPath(new URL('./uniswap-v4-artefakte', import.meta.url));
const target = fileURLToPath(new URL('../test/aero-abi-snapshot.json', import.meta.url));

/** ABI name in src/abis.ts → compiled contract name and its artifact file. */
const contracts: Record<string, [string, string]> = {
  POSITION_MANAGER_ABI: ['NonfungiblePositionManager', `${out}/NonfungiblePositionManager.sol/NonfungiblePositionManager.json`],
  FACTORY_ABI: ['CLFactory', `${out}/CLFactory.sol/CLFactory.json`],
  POOL_ABI: ['CLPool', `${out}/CLPool.sol/CLPool.json`],
  GAUGE_ABI: ['CLGauge', `${out}/CLGauge.sol/CLGauge.json`],
  GAUGE_FACTORY_ABI: ['CLGaugeFactory', `${out}/CLGaugeFactory.sol/CLGaugeFactory.json`],
  LEAF_VOTER_ABI: ['ILeafVoter', `${out}/ILeafVoter.sol/ILeafVoter.json`],
  ROUTER_ABI: ['SwapRouter', `${out}/SwapRouter.sol/SwapRouter.json`],
  QUOTER_ABI: ['Metaquoter', `${out}/Metaquoter.sol/Metaquoter.json`],
  UNISWAP_POSITION_MANAGER_ABI: [
    'Uniswap NonfungiblePositionManager',
    `${uni}/v3-periphery/artifacts/contracts/NonfungiblePositionManager.sol/NonfungiblePositionManager.json`,
  ],
  UNISWAP_FACTORY_ABI: ['UniswapV3Factory', `${uni}/v3-core/artifacts/contracts/UniswapV3Factory.sol/UniswapV3Factory.json`],
  UNISWAP_POOL: ['UniswapV3Pool', `${uni}/v3-core/artifacts/contracts/UniswapV3Pool.sol/UniswapV3Pool.json`],
  UNISWAP_ROUTER_ABI: ['SwapRouter02', `${uni}/swap-router-contracts/artifacts/contracts/SwapRouter02.sol/SwapRouter02.json`],
  UNISWAP_QUOTER_ABI: ['QuoterV2', `${uni}/v3-periphery/artifacts/contracts/lens/QuoterV2.sol/QuoterV2.json`],
  V4_POSITION_MANAGER_ABI: ['V4 PositionManager', `${v4}/PositionManager.json`],
  V4_STATE_VIEW_ABI: ['StateView', `${v4}/StateView.json`],
  V4_QUOTER_ABI: ['V4Quoter', `${v4}/V4Quoter.json`],
  UNIVERSAL_ROUTER_ABI: ['UniversalRouter', `${v4}/UniversalRouter.json`],
};
// COMMON_POOL_ABI is read from both pool kinds: its functions are recorded for CLPool and UniswapV3Pool
const used: Record<string, readonly string[]> = {
  ...(abis as unknown as Record<string, readonly string[]>),
  POOL_ABI: [...abis.POOL_ABI, ...abis.COMMON_POOL_ABI],
  UNISWAP_POOL: abis.COMMON_POOL_ABI,
};
const snapshot: Record<string, Record<string, string>> = {};
for (const [name, [contract, file]] of Object.entries(contracts)) {
  const compiled = new Interface(JSON.parse(readFileSync(file, 'utf8')).abi);
  snapshot[contract] = {};
  new Interface(used[name]!).forEachFunction((fn) => {
    const real = compiled.getFunction(fn.format('sighash'));
    if (!real) throw new Error(`${contract}: ${fn.format('sighash')} gibt es im kompilierten Vertrag nicht`);
    snapshot[contract]![fn.format('sighash')] = real.format('full');
  });
}
writeFileSync(target, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`${target} geschrieben.`);

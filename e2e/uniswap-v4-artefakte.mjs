// Extracts the Uniswap V4 contracts the local V4 test deploys from the published npm packages (compiled by
// Uniswap, the bytecode deployed on the real chains) into small {abi, bytecode} files:
// PoolManager (@uniswap/v4-core 1.0.2), PositionManager, StateView, V4Quoter and the Permit2 runtime code
// (@uniswap/v4-periphery 1.0.3), UniversalRouter 2.0.0 and WETH9 (@uniswap/universal-router 2.0.0).
// Usage: node uniswap-v4-artefakte.mjs <folder with the unpacked packages> <output folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('Aufruf: node uniswap-v4-artefakte.mjs <entpackt> <ziel>');
mkdirSync(to, { recursive: true });

const ARTIFACTS = {
  PoolManager: 'v4-core/package/out/PoolManager.sol/PoolManager.json',
  PositionManager: 'v4-periphery/package/foundry-out/PositionManager.sol/PositionManager.json',
  StateView: 'v4-periphery/package/foundry-out/StateView.sol/StateView.json',
  V4Quoter: 'v4-periphery/package/foundry-out/V4Quoter.sol/V4Quoter.json',
  UniversalRouter: 'universal-router/package/out/UniversalRouter.sol/UniversalRouter.json',
  WETH9: 'universal-router/package/lib/v3-periphery/test/contracts/WETH9.json',
  // test helper of v4-core: swaps up to a price limit (the UniversalRouter has none), only for moving the price
  PoolSwapTest: 'v4-core/package/out/PoolSwapTest.sol/PoolSwapTest.json',
};
for (const [name, path] of Object.entries(ARTIFACTS)) {
  const json = JSON.parse(readFileSync(join(from, path), 'utf8'));
  const bytecode = typeof json.bytecode === 'string' ? json.bytecode : json.bytecode.object;
  if (Object.keys(json.bytecode?.linkReferences ?? {}).length) throw new Error(`${name}: Bibliotheken nicht unterstützt`);
  writeFileSync(join(to, `${name}.json`), JSON.stringify({ abi: json.abi, bytecode: bytecode.startsWith('0x') ? bytecode : `0x${bytecode}` }));
}

// Permit2 is compiled with via-IR; Uniswap ships its runtime code for tests, placed at the canonical address
const source = readFileSync(join(from, 'v4-periphery/package/lib/permit2/test/utils/DeployPermit2.sol'), 'utf8');
const code = /hex"([0-9a-f]+)"/.exec(source)?.[1];
if (!code) throw new Error('Permit2-Code nicht gefunden');
writeFileSync(join(to, 'Permit2.runtime.hex'), `0x${code}`);
console.log(`Uniswap-V4-Artefakte in ${to}`);

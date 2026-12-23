// Extracts the Algebra contracts the local test deploys from the published npm packages (compiled by Algebra) into
// small {abi, bytecode} files: Algebra 1.0 as QuickSwap runs it (@cryptoalgebra/core 2.0.0, periphery 1.0.0) into
// <output>/algebra-1, Algebra Integral as Blackhole, Thena, Supernova and KittenSwap run it (integral-core 1.2.10,
// integral-periphery 1.2.5) into <output>/algebra.
// Usage: node algebra-artefakte.mjs <folder with the unpacked packages> <output folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { keccak256 } from 'ethers';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('Aufruf: node algebra-artefakte.mjs <entpackt> <ziel>');

const VERSIONS = { 'algebra-1': ['core', 'periphery'], algebra: ['integral-core', 'integral-periphery'] };
const read = (pkg, path) => JSON.parse(readFileSync(join(from, pkg, 'package/artifacts/contracts', path), 'utf8'));
for (const [style, [core, periphery]] of Object.entries(VERSIONS)) {
  mkdirSync(join(to, style), { recursive: true });
  // factory and position manager work out the address of a pool from the hash of the pool's code: that of this compile
  const pool = read(core, 'AlgebraPool.sol/AlgebraPool.json');
  const source = readFileSync(join(from, periphery, 'package/contracts/libraries/PoolAddress.sol'), 'utf8');
  const hash = /POOL_INIT_CODE_HASH = 0x([0-9a-f]{64})/.exec(source)?.[1];
  if (!hash) throw new Error(`${periphery}: POOL_INIT_CODE_HASH nicht gefunden`);
  const own = keccak256(pool.bytecode).slice(2);
  const write = (name, { abi, bytecode }) => writeFileSync(join(to, style, `${name}.json`), JSON.stringify({ abi, bytecode: bytecode.replaceAll(hash, own) }));
  write('AlgebraPool', pool);
  for (const name of ['AlgebraFactory', 'AlgebraPoolDeployer']) write(name, read(core, `${name}.sol/${name}.json`));
  const manager = read(periphery, 'NonfungiblePositionManager.sol/NonfungiblePositionManager.json');
  if (!manager.bytecode.includes(hash)) throw new Error(`${periphery}: der Position-Manager kennt den Hash nicht`);
  write('NonfungiblePositionManager', manager);
}
// test helpers of integral-core: a token, and swaps up to a price (the calls to the pool are the same in both versions)
for (const name of ['TestERC20', 'TestAlgebraCallee']) {
  const { abi, bytecode } = read('integral-core', `test/${name}.sol/${name}.json`);
  writeFileSync(join(to, `${name}.json`), JSON.stringify({ abi, bytecode }));
}
console.log(`Algebra-Artefakte in ${to}`);

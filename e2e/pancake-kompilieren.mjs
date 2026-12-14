// Compiles the PancakeSwap V3 contracts the bot uses (pool deployer, factory, position manager, V3 SwapRouter,
// QuoterV2) from github.com/pancakeswap/pancake-v3-contracts with the settings of its hardhat configs, for
// uniswap-test.ts with E2E_DEX=pancake-v3. Checks that the pool comes out byte for byte as deployed: its init code
// hash must be the one the position manager computes pool addresses with (and PancakeSwap's SDK lists).
// Called by vorbereiten.sh: node pancake-kompilieren.mjs <solc 0.7.6> <checkout> <node_modules> <output dir>
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { keccak256 } from 'ethers';

// real paths: solc refuses files whose real path is outside the allowed directories (symlinked folders)
const [solc, checkout, modules, out] = process.argv.slice(2).map((arg, index) => (index === 3 ? resolve(arg) : realpathSync(resolve(arg))));
if (!solc || !checkout || !modules || !out) throw new Error('Aufruf: node pancake-kompilieren.mjs <solc> <checkout> <node_modules> <ziel>');
const INIT_CODE_HASH = '0x6ce8eb472fa82df5469c6ab6d485f17c3ad13c8cd7af59b3d4a8026c5ce0f7e2';

const remappings = [
  `@pancakeswap/v3-core/=${checkout}/projects/v3-core/`,
  `@pancakeswap/v3-lm-pool/=${checkout}/projects/v3-lm-pool/`,
  `@openzeppelin/contracts/=${modules}/@openzeppelin/contracts/`,
  `@uniswap/lib/=${modules}/@uniswap/lib/`,
  `base64-sol/=${modules}/base64-sol/`,
];

/** One compilation unit, as hardhat builds it: the file and its imports with the file's settings. */
function compile(file, runs) {
  const input = {
    language: 'Solidity',
    sources: { [file]: { urls: [file] } },
    settings: {
      evmVersion: 'istanbul',
      optimizer: { enabled: true, runs },
      metadata: { bytecodeHash: 'none' },
      remappings,
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
    },
  };
  const result = spawnSync(solc, ['--standard-json', '--allow-paths', `${checkout},${modules}`], {
    input: JSON.stringify(input),
    maxBuffer: 256 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`solc: ${result.stderr}`);
  const output = JSON.parse(result.stdout.toString());
  const errors = (output.errors ?? []).filter((error) => error.severity === 'error');
  if (errors.length) throw new Error(errors.map((error) => error.formattedMessage).join('\n'));
  return output.contracts;
}

function save(contracts, file, name) {
  const contract = contracts[file][name];
  const artifact = { abi: contract.abi, bytecode: `0x${contract.evm.bytecode.object}` };
  writeFileSync(join(out, `${name}.json`), JSON.stringify(artifact));
  return artifact;
}

mkdirSync(out, { recursive: true });
const core = `${checkout}/projects/v3-core/contracts`;
const periphery = `${checkout}/projects/v3-periphery/contracts`;

const deployerUnit = compile(`${core}/PancakeV3PoolDeployer.sol`, 400);
save(deployerUnit, `${core}/PancakeV3PoolDeployer.sol`, 'PancakeV3PoolDeployer');
const pool = save(deployerUnit, `${core}/PancakeV3Pool.sol`, 'PancakeV3Pool');
const hash = keccak256(pool.bytecode);
if (hash !== INIT_CODE_HASH) throw new Error(`Der Pool ist nicht der veröffentlichte (Init-Code-Hash ${hash}).`);
save(compile(`${core}/PancakeV3Factory.sol`, 1_000_000), `${core}/PancakeV3Factory.sol`, 'PancakeV3Factory');
save(compile(`${periphery}/NonfungiblePositionManager.sol`, 2_000), `${periphery}/NonfungiblePositionManager.sol`, 'NonfungiblePositionManager');
save(compile(`${periphery}/SwapRouter.sol`, 1_000_000), `${periphery}/SwapRouter.sol`, 'SwapRouter');
save(compile(`${periphery}/lens/QuoterV2.sol`, 1_000_000), `${periphery}/lens/QuoterV2.sol`, 'QuoterV2');
console.log(`PancakeSwap V3 kompiliert, Init-Code-Hash des Pools wie veröffentlicht (${hash}).`);

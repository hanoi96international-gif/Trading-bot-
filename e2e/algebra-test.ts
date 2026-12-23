// What an Algebra pool's own books say of the last day (src/pool-books.ts, "APR je Range" of the pool finder) against
// what a real position earned, on a local chain with Algebra's published contracts: Algebra 1.0 as QuickSwap V3 runs it
// (one bit per tick spacing in the bitmap, a clock at each tick) and Algebra Integral as Blackhole, Thena, Supernova and
// KittenSwap run it (one bit per tick, ticks linked with each other, no clock). Camelot V3 has the bitmap of the second
// with the ticks of the first. The bot itself against real Algebra pools: algebra-fork.ts, integral-fork.ts.
// Usage: npm run e2e:algebra (needs e2e/vorbereiten.sh and anvil; E2E_PORT, default 8557)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Contract, ContractFactory, JsonRpcProvider, MaxUint256, NonceManager, ZeroAddress, getCreateAddress } from 'ethers';
import { type BookedPool } from '../src/pool-books.ts';
import { checkPoolBooks } from './buecher-pruefung.ts';
import { KEYS, TestWallet } from './deploy.ts';

const PORT = Number(process.env.E2E_PORT ?? 8557);
const ARTIFACTS = fileURLToPath(new URL('./algebra-artefakte', import.meta.url));
const artifact = (name: string): { abi: never[]; bytecode: string } => {
  const file = `${ARTIFACTS}/${name}.json`;
  if (!existsSync(file)) throw new Error(`${file} fehlt. Zuerst e2e/vorbereiten.sh ausführen.`);
  return JSON.parse(readFileSync(file, 'utf8'));
};

const anvil = spawn(process.env.ANVIL ?? 'anvil', ['--port', String(PORT), '--silent', '--disable-code-size-limit', '--gas-limit', '200000000'], { stdio: 'ignore' });
anvil.on('error', (error) => {
  console.error(`anvil konnte nicht gestartet werden (${error.message}). Ist Foundry installiert?`);
  process.exit(1);
});
process.on('exit', () => anvil.kill());
const provider = new JsonRpcProvider(`http://127.0.0.1:${PORT}`, 31337, { staticNetwork: true, pollingInterval: 50, cacheTimeout: -1 });
for (let i = 0; ; i++) {
  try {
    await provider.getBlockNumber();
    break;
  } catch {
    if (i > 100) throw new Error('anvil startet nicht');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const wallet = new TestWallet(KEYS[0]!, provider);
const me = wallet.address;
const signer = new NonceManager(wallet);
async function deploy(name: string, args: unknown[]): Promise<Contract> {
  const { abi, bytecode } = artifact(name);
  const contract = await new ContractFactory(abi, bytecode, signer).deploy(...args, { gasLimit: 60_000_000n });
  await contract.waitForDeployment();
  return contract as unknown as Contract;
}
const done = async (sent: Promise<{ wait: () => Promise<unknown> }>) => (await sent).wait() as Promise<{ logs: { topics: readonly string[]; address: string }[] }>;
const sqrtAtTick = (tick: number) => BigInt(Math.round(1.0001 ** (tick / 2) * 2 ** 48)) << 48n;

/** Fixed: an estimate falls short when the transaction lands later than it was made (the pool writes its books then). */
const GAS = { gasLimit: 12_000_000n };
const results: string[] = [];
for (const [name, style] of [
  ['A1: Algebra 1.0 (QuickSwap V3)', 'algebra-1'],
  ['A2: Algebra Integral (Blackhole, Thena, Supernova, KittenSwap)', 'algebra'],
] as [string, NonNullable<BookedPool['style']>][]) {
  console.log(`\n=== ${name}: was der Pool über den letzten Tag weiß, gegen den Verdienst einer echten Position ===`);
  let factory: Contract;
  let deployer: string;
  if (style === 'algebra-1') {
    const poolDeployer = await deploy('algebra-1/AlgebraPoolDeployer', []);
    deployer = await poolDeployer.getAddress();
    factory = await deploy('algebra-1/AlgebraFactory', [deployer, me]);
    await done(poolDeployer.setFactory!(await factory.getAddress()));
  } else {
    // factory and deployer know each other from the start
    deployer = getCreateAddress({ from: me, nonce: (await signer.getNonce()) + 1 });
    factory = await deploy('algebra/AlgebraFactory', [deployer]);
    assert.equal(await (await deploy('algebra/AlgebraPoolDeployer', [await factory.getAddress()])).getAddress(), deployer);
  }
  const npm = await deploy(`${style}/NonfungiblePositionManager`, [await factory.getAddress(), me, me, deployer]);
  const callee = await deploy('TestAlgebraCallee', []);
  const tokens = [await deploy('TestERC20', [10n ** 40n]), await deploy('TestERC20', [10n ** 40n])];
  for (const token of tokens) for (const spender of [npm, callee]) await done(token.approve!(await spender.getAddress(), MaxUint256));
  const [token0, token1] = (await Promise.all(tokens.map((token) => token.getAddress()))).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  await done(style === 'algebra' ? factory.createPool!(token0, token1, '0x', { gasLimit: 60_000_000n }) : factory.createPool!(token0, token1, { gasLimit: 60_000_000n }));
  const address: string = await factory.poolByPair!(token0, token1);
  const pool = new Contract(address, artifact(`${style}/AlgebraPool`).abi, signer);
  // a price of about 1, a little beside a tick
  await done(pool.initialize!(sqrtAtTick(7)));
  const spacing = Number(await pool.tickSpacing!());
  const tick = async () => Number((await pool.globalState!()).tick);

  const around = async (ticks: number): Promise<bigint> => {
    const wide = Math.round(ticks / spacing) * spacing;
    const params = { token0, token1, deployer: ZeroAddress, tickLower: -wide, tickUpper: wide, amount0Desired: 10n ** 22n, amount1Desired: 10n ** 22n, amount0Min: 0n, amount1Min: 0n, recipient: me, deadline: 2n ** 40n };
    const receipt = await done(npm.mint!(params, GAS));
    const npmAddress = await npm.getAddress();
    return BigInt(receipt.logs.find((log) => log.address === npmAddress && BigInt(log.topics[1] ?? 1) === 0n && log.topics.length === 4)!.topics[3]!);
  };
  await around(30_000);
  const id = await around(2_040);
  const nearest = await around(1_200);
  const liquidityOf = async (tokenId: bigint) => (await npm.positions!(tokenId)).liquidity as bigint;
  const max = 2n ** 128n - 1n;
  const report = await checkPoolBooks({
    provider,
    pool: { address, style, tickSpacing: spacing },
    centre: 0,
    move: async (target) => {
      const from = await tick();
      await done(target > from ? callee.swapToHigherSqrtPrice!(address, sqrtAtTick(target), me, GAS) : callee.swapToLowerSqrtPrice!(address, sqrtAtTick(target), me, GAS));
      console.log(`Preis bewegt: Tick ${from} -> ${await tick()}`);
    },
    reopen: async () => {
      await done(npm.decreaseLiquidity!({ tokenId: nearest, liquidity: await liquidityOf(nearest), amount0Min: 0n, amount1Min: 0n, deadline: 2n ** 40n }, GAS));
      await around(1_200);
    },
    earned: async (block) => {
      const [fees0, fees1] = await npm.collect!.staticCall({ tokenId: id, recipient: me, amount0Max: max, amount1Max: max }, { from: me, blockTag: block });
      return [fees0 as bigint, fees1 as bigint];
    },
    liquidity: await liquidityOf(id),
  });
  results.push(`✔ ${name}: ${report}`);
  console.log(results.at(-1));
}
console.log(`\nAlle Algebra-Prüfungen bestanden:\n${results.join('\n')}`);
process.exit(0);

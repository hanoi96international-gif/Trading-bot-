import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Interface } from 'ethers';
import * as abis from '../src/abis.ts';

// aero-abi-snapshot.json holds the signatures of the compiled Aero contracts
// (github.com/dromos-labs/metadex-slipstream-public, version 1.1.0, solc 0.7.6) and of the published Uniswap V3
// artifacts (@uniswap/v3-core 1.0.1, v3-periphery 1.4.4, swap-router-contracts 1.3.1, v4-periphery 1.0.3,
// universal-router 2.0.0). e2e/abi-snapshot.ts writes it.
const snapshot: Record<string, Record<string, string>> = JSON.parse(
  readFileSync(new URL('./aero-abi-snapshot.json', import.meta.url), 'utf8'),
);

/** Contract → ABIs the bot uses for it, and whether outputs may be a leading part of the real ones. */
const contracts: Record<string, { abi: readonly string[]; prefix?: boolean }> = {
  NonfungiblePositionManager: { abi: abis.POSITION_MANAGER_ABI },
  CLFactory: { abi: abis.FACTORY_ABI },
  CLPool: { abi: abis.POOL_ABI },
  'CLPool (common)': { abi: abis.COMMON_POOL_ABI, prefix: true },
  CLGauge: { abi: abis.GAUGE_ABI },
  CLGaugeFactory: { abi: abis.GAUGE_FACTORY_ABI },
  ILeafVoter: { abi: abis.LEAF_VOTER_ABI },
  SwapRouter: { abi: abis.ROUTER_ABI },
  Metaquoter: { abi: abis.QUOTER_ABI },
  'Uniswap NonfungiblePositionManager': { abi: abis.UNISWAP_POSITION_MANAGER_ABI },
  UniswapV3Factory: { abi: abis.UNISWAP_FACTORY_ABI },
  UniswapV3Pool: { abi: abis.COMMON_POOL_ABI, prefix: true },
  SwapRouter02: { abi: abis.UNISWAP_ROUTER_ABI },
  QuoterV2: { abi: abis.UNISWAP_QUOTER_ABI },
  'V4 PositionManager': { abi: abis.V4_POSITION_MANAGER_ABI },
  StateView: { abi: abis.V4_STATE_VIEW_ABI },
  V4Quoter: { abi: abis.V4_QUOTER_ABI },
  UniversalRouter: { abi: abis.UNIVERSAL_ROUTER_ABI },
};

for (const [name, { abi, prefix }] of Object.entries(contracts)) {
  const contract = name.replace(' (common)', '');
  test(`${name}: inputs, outputs and mutability match the compiled contract`, () => {
    new Interface(abi).forEachFunction((mine) => {
      const real = snapshot[contract]?.[mine.format('sighash')];
      assert.ok(real, `${contract}.${mine.format('sighash')} fehlt im Snapshot`);
      const compiled = new Interface([real]).getFunction(mine.name)!;
      assert.equal(mine.selector, compiled.selector);
      assert.equal(mine.stateMutability, compiled.stateMutability, `${mine.name}: mutability`);
      const expected = compiled.outputs.map((output) => output.format('sighash'));
      assert.deepEqual(
        mine.outputs.map((output) => output.format('sighash')),
        prefix ? expected.slice(0, mine.outputs.length) : expected,
        `${mine.name}: outputs`,
      );
    });
  });
}

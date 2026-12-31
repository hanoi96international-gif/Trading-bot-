import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeError } from 'ethers';
import { VaultBook } from '../src/app/my-vaults.ts';
import { memoryStorage } from '../src/app/platform.ts';
import { costEarnedIn, roundTrip, vaultCostOf, vaultCostText, vaultRefusal, withdrawError } from '../src/app/vault-trader.ts';
import { isSilentService } from '../src/no-connection.ts';
import type { YieldPool } from '../src/pools.ts';
import { finderVaults, keepBestVaults, rankVaults, vaultScore } from '../src/vaults.ts';

const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const entry = (patch: Partial<YieldPool>): YieldPool => ({
  pool: 'id-1',
  chain: 'Base',
  project: 'morpho-blue',
  symbol: 'STEAKUSDC',
  tvlUsd: 50_000_000,
  apy: 5,
  apyBase: 4,
  apyReward: 1,
  apyMean30d: 4.5,
  count: 200,
  stablecoin: true,
  exposure: 'single',
  underlyingTokens: [USDC_BASE],
  ...patch,
});

test('finderVaults: known protocols, single tokens with money and a yield, on EVM chains', () => {
  const vaults = finderVaults([
    entry({}),
    entry({ pool: 'pool', exposure: 'multi', symbol: 'WETH-USDC' }),
    entry({ pool: 'rwa', project: 'blackrock-buidl' }),
    entry({ pool: 'small', tvlUsd: 50_000 }),
    entry({ pool: 'collateral', apy: 0, apyBase: 0, apyReward: 0 }),
    entry({ pool: 'crazy', apy: 900 }),
    entry({ pool: 'sol', chain: 'Solana', underlyingTokens: ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'] }),
    entry({ pool: 'aave', project: 'aave-v3', symbol: 'USDC' }),
    entry({ pool: 'pt', project: 'pendle-v2', symbol: 'SUSDE', poolMeta: 'For buying PT-sUSDe-25FEB2027' }),
    entry({ pool: 'pendle-lp', project: 'pendle-v2', symbol: 'SUSDE', poolMeta: 'For LP | Maturity 25FEB2027' }),
    entry({ pool: 'eth', project: 'euler-v2', symbol: 'WETH', stablecoin: false, poolMeta: 'K3 Capital Earn WETH', chain: 'Arbitrum' }),
    entry({ pool: 'yo', project: 'yo-protocol', symbol: 'USDC', poolMeta: 'yoUSD' }),
  ]);
  assert.deepEqual(
    vaults.map((vault) => vault.id),
    ['id-1', 'aave', 'pt', 'eth', 'yo'],
  );
  const morpho = vaults[0]!;
  assert.equal(morpho.protocol, 'Morpho');
  assert.equal(morpho.kind, 'vault');
  assert.equal(morpho.assetSymbol, 'USDC');
  assert.equal(morpho.group, 'stable');
  assert.equal(morpho.chainId, '8453');
  assert.equal(morpho.deposit, true, 'ERC-4626 on a chain of the app');
  assert.equal(vaults[1]!.kind, 'lending');
  assert.equal(vaults[1]!.deposit, undefined, 'Aave is no ERC-4626 vault');
  assert.equal(vaults[2]!.kind, 'fixed');
  assert.equal(vaults[2]!.name, 'PT-sUSDe-25FEB2027');
  assert.equal(vaults[3]!.name, 'K3 Capital Earn WETH');
  assert.equal(vaults[3]!.group, 'eth');
  assert.equal(vaults[4]!.name, 'yoUSD');
  assert.equal(vaults[4]!.deposit, undefined, 'YO only through its page');
});

test('rankVaults: groups, kinds, search, steady APY before a spike', () => {
  const vaults = finderVaults([
    entry({ pool: 'steady', apy: 6, apyMean30d: 6, tvlUsd: 20_000_000 }),
    entry({ pool: 'spike', apy: 40, apyMean30d: 3, tvlUsd: 20_000_000 }),
    entry({ pool: 'small', apy: 9, apyMean30d: 9, tvlUsd: 200_000 }),
    entry({ pool: 'btc', symbol: 'CBBTC', project: 'aave-v3', stablecoin: false, apy: 1, underlyingTokens: ['0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf'] }),
  ]);
  assert.deepEqual(
    rankVaults(vaults, { group: 'stable' }).map((vault) => vault.id),
    ['steady', 'small', 'spike'],
  );
  assert.ok(vaultScore(vaults[0]!) > vaultScore(vaults[1]!));
  assert.deepEqual(rankVaults(vaults, { group: 'all', sort: 'apy' }).map((vault) => vault.id)[0], 'spike');
  // the other way round: lowest APY first, the same TVL rule on ties
  assert.deepEqual(
    rankVaults(vaults, { group: 'all', sort: 'apy', ascending: true }).map((vault) => vault.id),
    ['btc', 'steady', 'small', 'spike'],
  );
  assert.deepEqual(rankVaults(vaults, { group: 'stable', sort: 'tvl', ascending: true }).map((vault) => vault.id)[0], 'small');
  assert.deepEqual(rankVaults(vaults, { group: 'btc' }).map((vault) => vault.id), ['btc']);
  assert.deepEqual(rankVaults(vaults, { group: 'all', kind: 'lending' }).map((vault) => vault.id), ['btc']);
  assert.deepEqual(rankVaults(vaults, { group: 'all', minTvlUsd: 1_000_000, query: 'usdc base' }).map((vault) => vault.id), ['steady', 'spike']);
  assert.deepEqual(rankVaults(vaults, { group: 'all', query: '0x833589' }).length, 3);
  assert.equal(keepBestVaults(vaults).length, 4);
});

test('VaultBook: one entry per chain and vault, the newest first', () => {
  const book = new VaultBook(memoryStorage());
  const vault = {
    chainId: '8453',
    address: '0xbeef01aaa2a0000000000000000000000000beef',
    name: 'Steakhouse USDC',
    protocol: 'Morpho',
    asset: USDC_BASE,
    assetSymbol: 'USDC',
    assetDecimals: 6,
    shareDecimals: 18,
  };
  book.add(vault);
  book.add({ ...vault, address: vault.address.toUpperCase().replace('0X', '0x'), name: 'Steakhouse USDC 2' });
  book.add({ ...vault, chainId: '1' });
  assert.deepEqual(book.list().map((entry) => [entry.chainId, entry.name]), [
    ['1', 'Steakhouse USDC'],
    ['8453', 'Steakhouse USDC 2'],
  ]);
  book.remove('8453', vault.address);
  assert.equal(book.list().length, 1);
});

test('withdrawError: the lock after a deposit with its end, else the reason', () => {
  const until = BigInt(Date.UTC(2026, 11, 14, 23, 20, 1) / 1000).toString(16).padStart(64, '0');
  assert.match(withdrawError({ data: `0xa592703b${until}` }).message, /sperrt das Abheben nach dem Einzahlen noch bis 15\.12\.|bis 14\.12\./);
  assert.match(withdrawError(new Error(`execution reverted: custom error 0xa592703b: ${until}`)).message, /Sperrfrist/);
  assert.match(withdrawError(new Error('execution reverted: liquidity')).message, /zahlt gerade nicht aus.*liquidity/);
});

test('vaultRefusal: what the vault said, or that nobody answered; only that is a silence', () => {
  const silent = makeError('RPC nicht erreichbar', 'NETWORK_ERROR', { event: 'request' });
  const no = vaultRefusal('Der Vault nimmt die Einzahlung nicht an', new Error('execution reverted: cap reached'));
  assert.match(no.message, /^Der Vault nimmt die Einzahlung nicht an: .*cap reached/);
  assert.equal(isSilentService(no), false);
  for (const error of [vaultRefusal('Der Vault nimmt die Einzahlung nicht an', silent), withdrawError(silent)]) {
    assert.match(error.message, /^Die Chain antwortet gerade nicht, was der Vault dazu sagt, weiß die App nicht: /);
    assert.ok(!/nimmt|zahlt gerade nicht aus/.test(error.message), error.message);
    assert.equal(isSilentService(error), true);
  }
});

test('Vaults: Was der Vault beim Einzahlen und Abheben behält, kommt aus seinen eigenen Angaben', () => {
  // the numbers of "Base cbETH Loooper" (IPOR Fusion) on 26.12.2026 for 0.1 WETH
  const looper = vaultCostOf({ shares: 9631341752584014271n, fairShares: 9660322720746253030n, worth: 99699999999999999n, paid: 98496775117618158n })!;
  assert.equal(vaultCostText(looper), '0,3\u00a0% beim Einzahlen und 1,21\u00a0% beim Abheben');
  assert.ok(Math.abs(roundTrip(looper) - 0.01503) < 0.0001, `${roundTrip(looper)}`);
  assert.equal(costEarnedIn(looper, 4.13), 'etwa 4 Monaten');
  assert.equal(costEarnedIn(looper, undefined), undefined);
  // rounding is no fee, no answer says nothing
  assert.equal(roundTrip(vaultCostOf({ shares: 94936826n, fairShares: 94936826n, worth: 99999999n, paid: 99999999n })), 0);
  assert.equal(vaultCostOf({ shares: 1n, fairShares: 1n, worth: 1n, paid: 0n }), undefined);
  assert.equal(roundTrip(undefined), 0);
});

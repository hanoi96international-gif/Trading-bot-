import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LearnedToken } from '../src/learned-tokens.ts';
import { packDirectory } from '../src/pool-directory.ts';
import { RWA_TOKENS, warningOf } from '../src/rwa.ts';
import { directoryTokens, fundsForCatalog } from '../scripts/gelernte-token.ts';

const at = (pair: string) => `0x${pair.repeat(20)}`;
const fund = (chainId: string, address: string, symbol: string, issuer: string, more: Partial<LearnedToken> = {}): LearnedToken => ({ chainId, address, symbol, name: `Fonds ${symbol}`, issuer, fund: true, liquidityUsd: 2_000, ...more });

const folder = mkdtempSync(join(tmpdir(), 'verzeichnis-'));
after(() => rmSync(folder, { recursive: true, force: true }));

test('a fund learned on another chain joins the entry of the same issuer, one nobody has becomes a new one', () => {
  const catalog = [
    { symbol: 'USPXx', issuer: 'xstocks', ticker: 'USPX', chains: [{ chainId: '1', address: at('01'), liquidityUsd: 5_000 }] },
    { symbol: 'SOXSon', issuer: 'ondo', ticker: 'SOXS', chains: [{ chainId: '56', address: at('02'), liquidityUsd: 5_000 }] },
    { symbol: 'CMC20', issuer: 'reserve', chains: [{ chainId: '56', address: at('03'), liquidityUsd: 5_000 }] },
  ];
  const wrapped = fund('5000', at('a1'), 'wUSPXx', 'xstocks');
  const bear = fund('1', at('a2'), 'SOXSon', 'ondo', { leverage: -3 });
  const other = fund('4663', at('a3'), 'USPXon', 'ondo');
  const tokens = [
    wrapped,
    bear,
    other,
    // the catalog has this contract, a stock is none of its business, and Solana's come from Jupiter
    fund('56', at('02'), 'SOXSon', 'ondo'),
    fund('56', at('a4'), 'NOKB', 'bstocks', { fund: false }),
    fund('solana', 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', 'SPYx', 'xstocks'),
    // the same contract named twice counts once
    { ...other },
  ];
  const { joined, fresh } = fundsForCatalog(tokens, catalog);
  assert.deepEqual(joined, [
    { fund: catalog[0], chain: { chainId: '5000', address: at('a1'), liquidityUsd: 2_000, symbol: 'wUSPXx' } },
    { fund: catalog[1], chain: { chainId: '1', address: at('a2'), liquidityUsd: 2_000 } },
  ]);
  assert.deepEqual(fresh, [other]);
});

test('the tokens come out of a directory as the program writes it', async () => {
  const tokens = [fund('56', at('b1'), 'ZZZon', 'ondo'), fund('56', at('b2'), 'ZZZB', 'bstocks', { fund: false })];
  const file = join(folder, 'pools.json');
  writeFileSync(file, JSON.stringify(packDirectory({ at: 1, pools: [], others: [], onSolana: [], solana: [], tokens })));
  assert.deepEqual((await directoryTokens(file)).map(({ symbol, fund: isFund }) => [symbol, isFund]), [['ZZZon', true], ['ZZZB', false]]);
});

test('a basket that somebody else put together at Reserve warns of them, the others of Reserve do not', () => {
  assert.match(warningOf({ issuer: 'reserve', provider: 'Flap' })!, /Flap/);
  assert.equal(warningOf({ issuer: 'reserve' }), undefined);
  assert.match(warningOf({ issuer: 'openstocks' })!, /junger Anbieter/);
  assert.equal(warningOf({ issuer: 'ondo', provider: 'iShares' }), undefined);
  // every basket of Flap's in the catalog, whoever adds it
  for (const token of RWA_TOKENS.filter(({ name }) => /^flap /i.test(name))) assert.match(warningOf(token) ?? '', /Flap/, token.symbol);
});

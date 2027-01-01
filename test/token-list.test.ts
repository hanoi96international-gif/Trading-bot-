import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CURRENCIES } from '../src/currencies.ts';
import { type ListedToken, LISTED_GROUPS, LISTED_GROUP_NAMES, issuerName, listedGroup, listedToken, listedTokens, searchListed } from '../src/token-list.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';

const token = (symbol: string, name: string, overrides: Partial<ListedToken> = {}): ListedToken => ({
  chainId: '4663',
  address: `0x${(symbol.length * 7919 + name.length).toString(16).padStart(40, '0')}`,
  symbol,
  name,
  decimals: 18,
  kind: 'stock',
  issuer: 'robinhood',
  liquidityUsd: 10_000,
  ...overrides,
});

test('search of the token list: the symbol first, then its beginning, then the name; every word must match', () => {
  const tokens = [
    token('NVDAon', 'NVIDIA', { issuer: 'ondo', liquidityUsd: 50_000 }),
    token('AAPL', 'Apple', { liquidityUsd: 900_000 }),
    token('NVDA', 'NVIDIA', { liquidityUsd: 1_400_000 }),
    token('HOOD', 'Robinhood Markets', { liquidityUsd: 300_000 }),
    token('SPY', 'SPDR S&P 500 ETF Trust', { kind: 'fund' }),
    token('USDG', 'Global Dollar', { kind: 'stable', issuer: '' }),
  ];
  assert.deepEqual(searchListed(tokens, 'nvda').map((entry) => entry.symbol), ['NVDA', 'NVDAon']);
  assert.deepEqual(searchListed(tokens, 'apple').map((entry) => entry.symbol), ['AAPL']);
  // "hood" is a symbol, "robinhood" the issuer of all the stock tokens but the one of Ondo
  assert.equal(searchListed(tokens, 'hood')[0]!.symbol, 'HOOD');
  assert.deepEqual(searchListed(tokens, 'robinhood markets').map((entry) => entry.symbol), ['HOOD']);
  assert.ok(!searchListed(tokens, 'robinhood').some((entry) => entry.symbol === 'NVDAon'));
  // the kind's name, the address, and no word at all (the whole list)
  assert.deepEqual(searchListed(tokens, 'stablecoins').map((entry) => entry.symbol), ['USDG']);
  assert.deepEqual(searchListed(tokens, tokens[1]!.address.toUpperCase().replace('0X', '0x')).map((entry) => entry.symbol), ['AAPL']);
  assert.equal(searchListed(tokens, '  ').length, tokens.length);
  assert.deepEqual(searchListed(tokens, 'nvidia ondo').map((entry) => entry.symbol), ['NVDAon']);
});

test('the generated token list: real addresses, every kind named, the most liquid first', () => {
  assert.equal(issuerName('xstocks'), 'xStocks');
  assert.equal(issuerName(''), undefined);
  for (const group of LISTED_GROUPS) assert.ok(LISTED_GROUP_NAMES[group]);
  for (const [chainId, rows] of Object.entries(TOKEN_LIST)) {
    const tokens = listedTokens(chainId);
    assert.equal(tokens.length, rows.length);
    const seen = new Set<string>();
    tokens.forEach((entry, index) => {
      assert.match(entry.address, /^0x[0-9a-fA-F]{40}$/);
      assert.ok(!seen.has(entry.address), `${entry.symbol} doppelt auf ${chainId}`);
      seen.add(entry.address);
      assert.ok(entry.decimals === undefined || (Number.isInteger(entry.decimals) && entry.decimals >= 0 && entry.decimals <= 36));
      assert.ok(LISTED_GROUPS.includes(listedGroup(entry)));
      // (a coin of another currency is a stablecoin, but never one of dollars)
      assert.equal(listedGroup(entry), entry.currency ? 'currency' : entry.kind);
      if (entry.currency) assert.ok(entry.kind === 'stable' && CURRENCIES[entry.currency] && entry.currency !== 'USD', `${entry.symbol} auf ${chainId}`);
      if (index) assert.ok(tokens[index - 1]!.liquidityUsd >= entry.liquidityUsd);
      assert.equal(listedToken(chainId, entry.address.toLowerCase()), entry);
    });
  }
  assert.equal(listedToken('4663', undefined), undefined);
  assert.equal(listedToken(undefined, '0x0000000000000000000000000000000000000001'), undefined);
});

// The search of the token lists: what a word finds, and what it must not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetsOf } from '../src/buyable.ts';
import { rankRwa } from '../src/rwa.ts';
import { matchesWords, searchWords } from '../src/search.ts';
import { listedTokens, searchListed } from '../src/token-list.ts';

test('short words only where a word begins, addresses only by an address', () => {
  const text = 'nvdax nvidia xstock 0x4abb9cc67bd3da9eb966d1159a71a0e68bd15432 s&p 500 edelmetall';
  const finds = (query: string) => matchesWords(text, searchWords(query));
  assert.ok(finds('NVDA'));
  assert.ok(finds('s&p 500'));
  assert.ok(finds('stock'));
  assert.ok(finds('0x4abb9cc6'));
  assert.ok(finds(''));
  for (const query of ['dax', 'abb', 'meta', '9cc67bd3']) assert.ok(!finds(query), query);
});

test('ETF tab: the index, the theme and the ticker that were asked for', () => {
  const found = (query: string) => rankRwa({ group: 'all', query }, new Map(), undefined, assetsOf()).map((entry) => entry.token);
  // until 2.1.0 "S&P 500" listed QQQ and its triple short too, and "dax" NVIDIA
  assert.ok(found('S&P 500').length > 15);
  assert.ok(found('S&P 500').every((token) => !['QQQ', 'SQQQ', 'IWM', 'DIA'].includes(token.ticker ?? '')));
  assert.ok(found('nasdaq').some((token) => token.ticker === 'QQQ'));
  assert.deepEqual([...new Set(found('dax').map((token) => token.ticker))].sort(), ['DAX', 'EWG']);
  assert.equal(found('v')[0]!.name, 'Visa');
  assert.equal(found('meta')[0]!.ticker, 'META');
  assert.ok(found('dividende').some((token) => token.ticker === 'SCHD'));
  assert.ok(found('indien').some((token) => token.ticker === 'INDA'));
  // every entry is found by its own symbol, ticker, name and address
  for (const token of assetsOf()) {
    for (const query of [token.symbol, token.name, token.ticker, token.chains[0]?.address]) {
      if (query) assert.ok(found(query).includes(token), `${query} → ${token.id}`);
    }
  }
});

test('token list: a coin by the name inside its symbol, no address by three letters', () => {
  const base = listedTokens('8453');
  assert.ok(searchListed(base, 'btc').some((token) => token.symbol === 'cbBTC'));
  for (const token of searchListed(base, 'abb')) assert.match(`${token.symbol} ${token.name}`, /abb/i);
});

test('what holds stocks or bets on one share is no bond, and a doubled short carries its factor', () => {
  const kinds = new Map(assetsOf().map((token) => [token.ticker, token.kind]));
  assert.equal(kinds.get('MSTY'), 'sectors');
  assert.equal(kinds.get('IQQQ'), 'usa');
  assert.equal(kinds.get('SPSK'), 'bonds');
  assert.equal(kinds.get('ECH'), 'regions');
  assert.equal(assetsOf().find((token) => token.ticker === 'TBT')?.leverage, -2);
});

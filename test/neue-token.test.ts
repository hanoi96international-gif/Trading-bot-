import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { everyToken } from '../src/pool-factories.ts';
import { rwaTokenAt } from '../src/rwa.ts';
import { stockTokenAt } from '../src/stock-tokens.ts';
import { type Sources, newOnSolana, newTokensOn } from '../scripts/neue-token.ts';
import type { XstockMakers } from '../scripts/xstocks.ts';
import { type ChainContract, issuerChain } from './helpers/issuer-chain.ts';

const at = (pair: string) => `0x${pair.repeat(20)}`;
const sources = (more: Partial<Sources> = {}): Sources => ({ robinhood: new Set(), coins: new Map(), listed: new Set(), makers: {}, ...more });
/** A chain where the blueprints of the tokens the app knows are nobody's, with what a test adds. */
const chain = (more: Record<string, ChainContract>) => issuerChain(more);

test('of the tokens in the pools of a chain only those of an issuer are learned, with the money in their pools', async () => {
  const futu = at('4a');
  const forged = at('4b');
  const listed = everyToken('4663').find((address) => stockTokenAt('4663', address)?.issuer === 'robinhood')!;
  const node = chain({
    [futu]: { name: 'Futu Holdings • Robinhood Token', symbol: 'FUTU' },
    // the same words, but Robinhood's factory never made it
    [forged]: { name: 'Futu Holdings • Robinhood Token', symbol: 'FUTU' },
    [listed]: { name: 'x', symbol: 'x' },
  });
  const seen = new Map([[futu, 3_371.4], [forged, 900_000], [listed, 5_000], [at('00'), 7]]);
  const { tokens, named, open, mute } = await newTokensOn('4663', node, seen, sources({ robinhood: new Set([futu, listed]) }));
  assert.deepEqual(tokens, [{ chainId: '4663', address: futu, symbol: 'FUTU', name: 'Futu Holdings', issuer: 'robinhood', fund: false, liquidityUsd: 3_371 }]);
  // what the app knows, and the chain's own coin, are not even asked for their names
  assert.deepEqual(named.map(({ address }) => address).sort(), [futu, forged]);
  assert.deepEqual([open, mute], [[], 0]);
});

// (not all of them carry its name: some only its symbol)
test('a wrapped xStock is called after the one inside, a fund counts as one, and so does its factor', async () => {
  // (addresses no list of the app will ever have; the arithmetic that proves the real ones: xstocks.test.ts)
  const bank = { address: at('6a'), name: 'Bank Of Nowhere xStock', symbol: 'BANKNx' };
  const wrapped = { address: at('6b'), name: 'Wrapped BANKNx', symbol: 'wBANKNx' };
  const backed = { made: (address: string) => (address === bank.address ? 1 : undefined), wraps: (address: string, _name: string, _symbol: string, inside: string) => address === wrapped.address && inside === bank.address } as unknown as XstockMakers;
  const node = chain({ [bank.address]: bank, [wrapped.address]: { ...wrapped, asset: bank.address, logic: at('66') } });
  const { tokens } = await newTokensOn('56', node, new Map([[wrapped.address, 87_120]]), sources({ xstocks: backed }));
  assert.deepEqual(tokens, [{ chainId: '56', address: wrapped.address, symbol: 'wBANKNx', name: 'Bank Of Nowhere', issuer: 'xstocks', fund: false, liquidityUsd: 87_120 }]);

  const bear = at('5c');
  const three = await newTokensOn('4663', chain({ [bear]: { name: 'Direxion Daily Test Bear 3X ETF • Robinhood Token', symbol: 'ZZZS' } }), new Map([[bear, 1_520]]), sources({ robinhood: new Set([bear]) }));
  assert.deepEqual(three.tokens.map(({ name, fund, leverage }) => [name, fund, leverage]), [['Direxion Daily Test Bear 3X ETF', true, -3]]);
});

test('whom nobody vouches for is not learned but named, the most money first; who made a token is asked only once', async () => {
  // three tokens of bStocks the app knows, on one blueprint, and two more on it that somebody made
  const known = everyToken('56').filter((address) => (rwaTokenAt('56', address) ?? stockTokenAt('56', address))?.issuer === 'bstocks').slice(0, 3);
  assert.equal(known.length, 3);
  const beacon = at('b5');
  const [small, large] = [at('d1'), at('d2')];
  const node = chain({ ...Object.fromEntries(known.map((address) => [address, { beacon }])), [small]: { name: 'Klein', symbol: 'KLEINB', beacon }, [large]: { name: 'Gross', symbol: 'GROSSB', beacon } });
  const asked = globalThis.fetch;
  let questions = 0;
  globalThis.fetch = (async () => (questions++, new Response('{}'))) as typeof fetch;
  try {
    // (the runs hand on what GoPlus said of the makers)
    const notes = { [`56:${small}`]: at('99'), [`56:${large}`]: at('99') };
    const { tokens, open } = await newTokensOn('56', node, new Map([[small, 600], [large, 9_000]]), sources({ makers: notes }));
    assert.deepEqual([tokens, open.map(({ symbol, issuer }) => [symbol, issuer])], [[], [['GROSSB', 'bstocks'], ['KLEINB', 'bstocks']]]);
    assert.equal(questions, 0);
  } finally {
    globalThis.fetch = asked;
  }
});

/** Real answers, but four of the mints are ones no list of the app will ever have. */
const answers = readFileSync(new URL('./fixtures/jupiter-verified.json', import.meta.url), 'utf8')
  .replaceAll('Xswbpc8UqU6e1j9QZEWCjBMjyvz4twqD7PCy6j2e7jj', `Xs${'n'.repeat(41)}`)
  .replaceAll('bbahNA5vT9WJeYft8tALrH1LXWffjwqVoUbqYa1ondo', `bb${'n'.repeat(37)}ondo`)
  .replaceAll('XsHtf5RpxsQ7jeJ9ivNewouZKJHbPxhPoEy6yYvULr7', `Xs${'m'.repeat(41)}`)
  // (gold of an issuer Jupiter does not name: the app would know nothing to say about it)
  .replaceAll('AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P', `Ay${'n'.repeat(42)}`);
const JUPITER = JSON.parse(answers) as { verified: { id: string; symbol: string }[]; pairs: unknown[] };

test('on Solana: what Jupiter has checked and no list of the app has, by DexScreener\'s money where Jupiter misses the pool', async () => {
  const asked: string[] = [];
  const answer = (pairs: unknown) => async (url: string) => (asked.push(url), url.includes('jup.ag') ? JUPITER.verified : pairs);
  assert.deepEqual(await newOnSolana(answer(JUPITER.pairs), 1_000), [
    { chainId: 'solana', address: `Xs${'n'.repeat(41)}`, symbol: 'SNDKx', name: 'Sandisk Corporation', issuer: 'xstocks', fund: false, liquidityUsd: 13_456 },
    { chainId: 'solana', address: `bb${'n'.repeat(37)}ondo`, symbol: 'GOOGLon', name: 'Alphabet Class A', issuer: 'ondo', fund: false, liquidityUsd: 2_323 },
    { chainId: 'solana', address: `Xs${'m'.repeat(41)}`, symbol: 'ABTx', name: 'Abbott', issuer: 'xstocks', fund: false, liquidityUsd: 1_989 },
  ]);
  // DexScreener is asked only for those Jupiter has next to no money for
  assert.equal(asked.length, 2);
  assert.equal(asked[1]!.includes(JUPITER.verified.find(({ symbol }) => symbol === 'SPYx')!.id), false, 'SPYx hat bei Jupiter Millionen');
  // a higher bar, and a DexScreener that knows none of them
  assert.deepEqual((await newOnSolana(answer(JUPITER.pairs), 5_000)).map(({ symbol }) => symbol), ['SNDKx']);
  assert.deepEqual(await newOnSolana(answer([]), 1_000), []);
  // no list is an error, never "nothing new"
  await assert.rejects(newOnSolana(async () => ({ error: 'x' }), 1_000), /Jupiter: unerwartete Antwort/);
});

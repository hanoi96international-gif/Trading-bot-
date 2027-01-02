import { issuerOfCoin } from '../scripts/rwa-namen.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { everyToken } from '../src/pool-factories.ts';
import { rwaTokenAt } from '../src/rwa.ts';
import { learnTokens } from '../src/learned-tokens.ts';
import { solanaStock, stockTokenAt } from '../src/stock-tokens.ts';
import { createdAddress } from '../scripts/herausgeber.ts';
import { type Sources, assetOf, newOnSolana, newTokensOn } from '../scripts/neue-token.ts';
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

test('OpenStocks: its wallet vouches for a token on its blueprint, and the app calls it a company before its listing', async () => {
  const logic = '0xf00c955954d1f59c671c24d8b3f840c6c65a788c';
  // (addresses no list of the app will ever have; the blueprint is known although no token on it is)
  const [real, forged] = [at('0a'), at('0b')];
  const node = chain({ [real]: { name: 'OpenAI', symbol: 'oOPENAI', logic }, [forged]: { name: 'OpenAI', symbol: 'oOPENAI', logic } });
  const makers = { [`56:${real}`]: '0x0b35796712976e0457d2f6050bb4466737b9cf60', [`56:${forged}`]: at('99') };
  const { tokens, open } = await newTokensOn('56', node, new Map([[real, 12_551.2], [forged, 1_610]]), sources({ makers }));
  assert.deepEqual(tokens, [{ chainId: '56', address: real, symbol: 'oOPENAI', name: 'OpenAI', issuer: 'openstocks', fund: false, liquidityUsd: 12_551 }]);
  assert.deepEqual(open.map(({ address, issuer }) => [address, issuer]), [[forged, 'openstocks']]);
  // no exchange has a price for it: it goes by the company, without a ticker, on Solana as well
  const onSolana = assetOf('solana', `So${'n'.repeat(42)}`, 'tKalshi', 'Kalshi (Tessera)', 'tessera');
  try {
    learnTokens([...tokens, onSolana]);
    const { kind, ticker, issuer } = stockTokenAt('56', real)!;
    assert.deepEqual([kind, ticker, issuer], ['preipo', undefined, 'openstocks']);
    assert.equal(solanaStock(onSolana.address)![3], 'preipo');
  } finally {
    learnTokens([]);
  }
});

test('Dinari: the factory made the wrapped share too, of which its register knows nothing; both follow the same company', async () => {
  const factory = '0xb4ca72ea4d072c779254269fd56093d3adf603b8';
  // (numbers the factory has not reached in the app's lists: 433 on 31.12.2026)
  const [share, wrapped, forged] = [createdAddress(factory, 5_001), createdAddress(factory, 5_002), at('0c')];
  const says = { name: 'Wrapped Nowhere Steel ETF - Dinari', symbol: 'NWST.dw' };
  const node = issuerChain({ [factory]: { made: 5_003, yes: { '0x25f28f16': [share] } }, [share]: { name: 'Nowhere Steel ETF - Dinari', symbol: 'NWST' }, [wrapped]: says, [forged]: says });
  const { tokens, open } = await newTokensOn('42161', node, new Map([[share, 700], [wrapped, 5_120], [forged, 9_000]]), sources());
  assert.deepEqual(tokens.map(({ address, symbol, name, issuer, fund, liquidityUsd }) => [address, symbol, name, issuer, fund, liquidityUsd]), [
    [share, 'NWST', 'Nowhere Steel ETF', 'dinari', true, 700],
    [wrapped, 'NWST.dw', 'Nowhere Steel ETF', 'dinari', true, 5_120],
  ]);
  assert.deepEqual(open, []);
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

test('a coin without a name or symbol in CoinGecko\'s list is no token of an issuer, and stops nothing', () => {
  assert.equal(issuerOfCoin({ name: null, symbol: 'x' }), undefined);
  assert.equal(issuerOfCoin({ name: 'Tesla (Ondo Tokenized Stock)', symbol: null }), undefined);
  assert.ok(issuerOfCoin({ name: 'Tesla (Ondo Tokenized Stock)', symbol: 'TSLAon' }));
});

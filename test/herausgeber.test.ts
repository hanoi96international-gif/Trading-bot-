import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coinbaseTokenAddress } from '../src/coinbase-tokens.ts';
import { type Blueprint, type Node, type Witnesses, blueprintOwners, blueprintsOf, createdAddress, factoryTokens, namesOf, tokensOfIssuers } from '../scripts/herausgeber.ts';
import type { NamedToken } from '../scripts/xstocks.ts';
import { type ChainContract, issuerChain, makers } from './helpers/issuer-chain.ts';

const at = (pair: string) => `0x${pair.repeat(20)}`;
/** The blueprint of bStocks on BNB Chain and the wallet that makes its tokens. */
const BSTOCKS = at('b5');
const BSTOCKS_WALLET = '0x64fdaf82d69d5a8ab409331e3042042e8a178d53';
const KNOWN = ['11', '12', '13'].map(at);
const NOKIA: NamedToken = { address: '0x7c4d7a180d737dd5a70d8065a90e6746a69c37ea', name: 'Nokia', symbol: 'NOKB' };

/** BNB Chain with three bStocks the app knows, a coin of nobody's, and what a test adds. */
const chain = (more: Record<string, ChainContract>) => issuerChain({ ...Object.fromEntries(KNOWN.map((address) => [address, { name: 'x', symbol: 'xB', beacon: BSTOCKS }])), [at('c0')]: { name: 'Coin', symbol: 'COIN' }, ...more });
const witnesses = (more: Partial<Witnesses> = {}): Witnesses => ({ known: [...KNOWN, at('c0')], issuerOf: (address) => (KNOWN.includes(address) ? 'bstocks' : undefined), waitMs: 1, ...more });
const ask = (node: Node, seen: readonly NamedToken[], more: Partial<Witnesses> = {}, chainId = '56') => tokensOfIssuers(chainId, node, seen, witnesses(more));

test('a blueprint is that of an issuer when all tokens the app knows on it are his', () => {
  const plans = new Map<string, Blueprint>([...KNOWN.map((address): [string, Blueprint] => [address, { beacon: BSTOCKS, logic: at('77') }]), [at('c0'), {}]]);
  const issuerOf = (address: string) => (KNOWN.includes(address) ? 'bstocks' : undefined);
  assert.equal(blueprintOwners('1', plans, issuerOf).get(BSTOCKS), 'bstocks');
  // two are too few, and one of somebody else (or a coin of nobody's) makes it nobody's
  assert.equal(blueprintOwners('1', new Map([...plans].slice(1)), issuerOf).get(BSTOCKS), undefined);
  assert.equal(blueprintOwners('1', new Map([...plans, [at('c1'), { beacon: BSTOCKS }]]), issuerOf).get(BSTOCKS), undefined);
  // the bridge of a chain makes the tokens of thousands of people after one blueprint
  const bridge = '0xe72ba9418b5f2ce0a6a40501fe77c6839aa37333';
  assert.equal(blueprintOwners('42161', new Map(KNOWN.map((address) => [address, { beacon: bridge }])), issuerOf).size, 0);
});

test('on the blueprint of an issuer the wallet that made the token decides', async () => {
  const node = chain({ [NOKIA.address]: { ...NOKIA, beacon: BSTOCKS } });
  const good = await ask(node, [NOKIA], { makerOf: async () => BSTOCKS_WALLET.toUpperCase().replace('0X', '0x') });
  assert.deepEqual(good, { proven: [{ ...NOKIA, issuer: 'bstocks', by: 'Ersteller' }], open: [], mute: 0 });
  // anyone can let a token of his own point at that blueprint: without the wallet it is only reported
  for (const makerOf of [undefined, async () => undefined, async () => at('99')]) {
    assert.deepEqual(await ask(node, [NOKIA], { ...(makerOf ? { makerOf } : {}) }), { proven: [], open: [{ ...NOKIA, issuer: 'bstocks' }], mute: 0 });
  }
  // that wallet on another chain proves nothing either
  const known = { known: KNOWN, issuerOf: () => 'bstocks' };
  assert.equal((await ask(node, [NOKIA], { ...known, makerOf: async () => BSTOCKS_WALLET }, '137')).proven.length, 0);
});

test('a token that only bears the name is never even asked about', async () => {
  const fakes: NamedToken[] = [
    { address: at('f1'), name: 'Nokia', symbol: 'NOKB' },
    { address: at('f2'), name: 'Tesla xStock', symbol: 'TSLAx' },
    { address: at('f3'), name: 'NVIDIA • Robinhood Token', symbol: 'NVDA' },
    // … nor one with a blueprint of its own
    { address: at('f4'), name: 'Tesla xStock', symbol: 'TSLAx' },
  ];
  const node = chain({ [at('f1')]: fakes[0]!, [at('f2')]: fakes[1]!, [at('f3')]: fakes[2]!, [at('f4')]: { ...fakes[3]!, logic: at('66') } });
  let asked = 0;
  const found = await ask(node, fakes, { xstocks: makers(), robinhood: new Set([at('aa')]), makerOf: async () => (asked++, BSTOCKS_WALLET) });
  assert.deepEqual(found, { proven: [], open: [], mute: 0 });
  assert.equal(asked, 0);
});

test('the issuer\'s own register comes before anybody else', async () => {
  const token: NamedToken = { address: at('0d'), name: 'GameStop (Ondo Tokenized)', symbol: 'GMEon' };
  const other: NamedToken = { ...token, address: at('0e') };
  const node = issuerChain({ '0x2c158bc456e027b2affccadf1bdbd9f5fc4c5c8c': { yes: { '0x5c0478d1': [token.address] } }, '0x60b5e7eecb2aee0382db86491b8cffa39347c747': { yes: { '0x25f28f16': [], '0x858ef0a6': [] } } });
  assert.deepEqual(await ask(node, [token, other], {}, '1'), { proven: [{ ...token, issuer: 'ondo', by: 'Register' }], open: [], mute: 0 });
});

test('what a factory made is told by its address', async () => {
  // the first contract of the best known example (a wallet's first contract: github.com/ethereum/go-ethereum crypto_test.go)
  assert.equal(createdAddress('0x970e8128ab834e8eac17ab8e3812f010678cf791', 0), '0x333c3310824b7c685133f2bedb2ca4b8b4df633d');
  assert.equal(createdAddress('0x970e8128ab834e8eac17ab8e3812f010678cf791', 1), '0x8bda78331c916a08481428e4b07c96d3e916d165');
  // Anchored's 121st, on every one of its chains (over 127 and over 255 the number is written longer)
  const anchored = '0x500769f4544c5cc75436a615101f27ff4350469a';
  const waterdrop: NamedToken = { address: '0x6458d4844ccaad06dbf566d1df93d8815f89d9b0', name: 'Waterdrop Inc aStock', symbol: 'aWDH' };
  const node = issuerChain({ [anchored]: { made: 122 }, [waterdrop.address]: waterdrop });
  const made = await factoryTokens('8453', node);
  assert.equal(made.size, 122);
  assert.equal(made.get(waterdrop.address), 'anchored');
  assert.deepEqual((await ask(node, [waterdrop, { ...waterdrop, address: at('f5') }], {}, '8453')).proven, [{ ...waterdrop, issuer: 'anchored', by: 'Fabrik' }]);
  assert.equal(new Set(Array.from({ length: 300 }, (_, number) => createdAddress(anchored, number))).size, 300);
  // a counter that cannot be one of these factories stops the search
  await assert.rejects(factoryTokens('8453', issuerChain({ [anchored]: { made: 50_000 } })), /das passt nicht/);
});

test('Coinbase by its number, Robinhood by its factory, a wrapped xStock with the name of the one inside', async () => {
  const coinbase: NamedToken = { address: coinbaseTokenAddress(7), name: 'Seven', symbol: 'SEVc' };
  const base = await ask(issuerChain({}), [coinbase, { ...coinbase, address: at('b2') }], { known: [] }, '8453');
  assert.deepEqual(base, { proven: [{ ...coinbase, issuer: 'coinbase', by: 'Rechnung' }], open: [], mute: 0 });

  const futu: NamedToken = { address: at('4a'), name: 'Futu Holdings • Robinhood Token', symbol: 'FUTU' };
  assert.deepEqual((await ask(issuerChain({}), [futu], { known: [], robinhood: new Set([futu.address]) }, '4663')).proven, [{ ...futu, issuer: 'robinhood', by: 'Fabrik' }]);

  const bank: NamedToken = { address: '0xf758e87ca18824b767aa4f3ed58c188d3babe428', name: 'Bank Of China xStock', symbol: 'BANKCx' };
  const wrapped: NamedToken = { address: '0xdd5126d49b4c1e075c5b4249e289f1a00cc0a285', name: 'Wrapped Bank Of China xStock', symbol: 'wBANKCx' };
  const node = chain({ [bank.address]: bank, [wrapped.address]: { ...wrapped, asset: bank.address, logic: at('66') } });
  assert.deepEqual((await ask(node, [wrapped], { xstocks: makers() })).proven, [{ ...wrapped, issuer: 'xstocks', by: 'Rechnung', plain: { name: bank.name, symbol: bank.symbol } }]);
});

test('CoinGecko is heard last, and never against the blueprint', async () => {
  const gold: NamedToken = { address: at('90'), name: 'Kinesis Gold', symbol: 'KAU' };
  const node = chain({ [NOKIA.address]: { ...NOKIA, beacon: BSTOCKS }, [gold.address]: gold });
  const coinAt = (names: Record<string, string>) => (_: string, address: string) => names[address];
  const makerOf = async () => at('99');
  assert.deepEqual((await ask(node, [NOKIA, gold], { makerOf, coinAt: coinAt({ [NOKIA.address]: 'bstocks', [gold.address]: 'kinesis' }) })).proven.map(({ symbol, issuer, by }) => [symbol, issuer, by]), [['NOKB', 'bstocks', 'CoinGecko'], ['KAU', 'kinesis', 'CoinGecko']]);
  // it names another issuer than the blueprint: one of the two is wrong, so nobody vouches
  const torn = await ask(node, [NOKIA], { makerOf, coinAt: coinAt({ [NOKIA.address]: 'ondo' }) });
  assert.deepEqual([torn.proven, torn.open], [[], [{ ...NOKIA, issuer: 'bstocks' }]]);
});

test('a node that turns questions away is asked again, one that stays silent is counted', async () => {
  const contracts = { [NOKIA.address]: { ...NOKIA, beacon: BSTOCKS }, ...Object.fromEntries(KNOWN.map((address) => [address, { beacon: BSTOCKS }])) };
  const patient = await ask(issuerChain(contracts, 4), [NOKIA], { makerOf: async () => BSTOCKS_WALLET });
  assert.deepEqual([patient.proven.length, patient.mute], [1, 0]);
  const silent = await ask(issuerChain(contracts, 1_000), [NOKIA], { makerOf: async () => BSTOCKS_WALLET });
  assert.equal(silent.proven.length, 0);
  assert.ok(silent.mute >= 4, `nur ${silent.mute} stumme gezählt`);
  assert.deepEqual(await namesOf(issuerChain(contracts, 1_000), [NOKIA.address], 1), { named: [], mute: 1 });
  assert.deepEqual(await namesOf(issuerChain(contracts, 2), [NOKIA.address, at('00')], 1), { named: [NOKIA, { address: at('00'), name: '', symbol: '' }], mute: 0 });
});

test('a node that cannot work out so many calls in one gets fewer: nobody goes unnamed', async () => {
  const tokens = Array.from({ length: 210 }, (_, number): NamedToken => ({ address: `0x${number.toString(16).padStart(40, '0')}`, name: `Token ${number}`, symbol: `T${number}` }));
  const node = issuerChain(Object.fromEntries(tokens.map((token) => [token.address, token])), 0, 400);
  const { named, mute } = await namesOf(node, tokens.map(({ address }) => address), 1);
  assert.equal(mute, 0);
  assert.deepEqual(named.sort((a, b) => a.address.localeCompare(b.address)), tokens);
});

test('Base\'s built-in tokens have no code to look into: they do not spoil the look at the others', async () => {
  const node = issuerChain({ [KNOWN[0]!]: { beacon: BSTOCKS, logic: at('77') } });
  const builtIn = coinbaseTokenAddress(3);
  const strict: Node = { ...node, send: async (method, params) => {
    const codes = (params as [unknown, unknown, Record<string, unknown>])[2];
    // (as the node of Base does: such an address answers with something of its own)
    if (Object.keys(codes).some((address) => address.startsWith('0xb200'))) return '0x';
    return node.send(method, params);
  } };
  assert.deepEqual([...await blueprintsOf(strict, [builtIn, KNOWN[0]!, at('c0')], 1)], [[builtIn, {}], [KNOWN[0]!, { beacon: BSTOCKS, logic: at('77') }], [at('c0'), {}]]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SOLANA_CHAIN } from '../src/bots.ts';
import { BUY_KINDS, BUY_MIN_USD, type BuyableToken, assetAt, assetsOf, buyableTokens, foundCoins, nextUsMarketOpen, placeOn, placesOf, planPlace, sameCoinIn, searchBuyable, symbolOn, usMarketDay, usMarketOpen } from '../src/buyable.ts';
import { CHAINS } from '../src/chains.ts';
import { isStableSymbol } from '../src/prices.ts';
import { type RwaLive, type RwaToken, rwaKey } from '../src/rwa.ts';

const at = (n: number) => `0x${n.toString(16).padStart(40, 'a')}`;
const token = (patch: Partial<RwaToken>): RwaToken => ({ id: 'x', symbol: 'SPYx', name: 'SP500 xStock', issuer: 'xstocks', kind: 'usa', ticker: 'SPY', chains: [], ...patch }) as RwaToken;

test('buyable: everything of the tab "ETF" and the coins of the token list, no stablecoin, each address once', () => {
  for (const chainId of ['1', '56', '4663', '8453', SOLANA_CHAIN]) {
    const tokens = buyableTokens(chainId);
    assert.ok(tokens.length > 20, `${chainId}: ${tokens.length}`);
    const addresses = tokens.map((entry) => (chainId === SOLANA_CHAIN ? entry.address : entry.address.toLowerCase()));
    assert.equal(new Set(addresses).size, addresses.length, `${chainId}: jede Adresse einmal`);
    assert.ok(tokens.every((entry) => entry.chainId === chainId && BUY_KINDS.includes(entry.kind) && (entry.liquidityUsd >= BUY_MIN_USD || (chainId === SOLANA_CHAIN && entry.traders))));
    assert.ok(tokens.every((entry, index) => index === 0 || tokens[index - 1]!.liquidityUsd >= entry.liquidityUsd), 'die größte Liquidität zuerst');
    assert.ok(!tokens.some((entry) => ['USDC', 'USDT', 'USDG'].includes(entry.symbol)), 'kein Stablecoin');
  }
  // (Wormhole's copy of USDT on BNB Chain is no dollar of the app's lists, and still nothing to save in; FRAX is the
  // renamed shares of the project, its dollar is called frxUSD since)
  for (const { id } of CHAINS) assert.deepEqual(buyableTokens(id).filter(({ symbol }) => isStableSymbol(symbol)).map(({ address }) => address), id === '1' ? ['0x3432B6A60D23Ca0dFCa7761B7ab56459D9C964D0'] : [], id);
});

test('buyable: the search takes every word, the ticker itself first, and the kind', () => {
  const tokens = buyableTokens('8453');
  assert.ok(tokens.some((entry) => entry.kind === 'crypto') && tokens.some((entry) => entry.kind === 'stock'));
  const nvidia = searchBuyable(tokens, 'nvda');
  assert.ok(nvidia.length > 0);
  assert.equal(nvidia[0]!.asset?.ticker, 'NVDA');
  assert.ok(searchBuyable(tokens, 's&p 500').every((entry) => entry.text.includes('s&p') && entry.text.includes('500')));
  assert.ok(searchBuyable(tokens, 'gold', 'metal').every((entry) => entry.kind === 'metal'));
  assert.deepEqual(searchBuyable(tokens, 'gibt es nicht'), []);
  assert.equal(searchBuyable(tokens, '').length, tokens.length);
  // the list given is not sorted anew
  const order = tokens.map((entry) => entry.address);
  searchBuyable(tokens, 'a');
  assert.deepEqual(tokens.map((entry) => entry.address), order);
});

test('buyable: a basket that moves to another chain takes no token that only bears the name', () => {
  const coin = (address: string, patch: Partial<BuyableToken> = {}): BuyableToken => ({ chainId: '8453', address, symbol: 'AAVE', name: 'AAVE', kind: 'crypto', liquidityUsd: 0, text: 'aave', ...patch });
  const [fake, real] = [coin(at(1), { unchecked: true }), coin(at(2))];
  assert.equal(sameCoinIn([fake], 'AAVE'), undefined);
  assert.equal(sameCoinIn([fake, real], 'AAVE')?.address, at(2));
  assert.equal(sameCoinIn([real], undefined), undefined);
  assert.equal(sameCoinIn([coin(at(3), { kind: 'stock' })], 'AAVE'), undefined);
  // what the Solana wallet holds: Jupiter's word goes with it
  const own = buyableTokens(SOLANA_CHAIN, [], undefined, [{ token: 'FakeAave', symbol: 'AAVE', unchecked: true }, { token: 'RealAave', symbol: 'AAVE' }]);
  assert.equal(sameCoinIn(own, 'AAVE')?.address, 'RealAave');
});

test('buyable: the live liquidity counts, a token with next to nothing left is not offered', () => {
  const spy = token({ chains: [{ chainId: '1', address: at(1), liquidityUsd: 500_000, symbol: 'wSPYx' }, { chainId: '57073', address: at(2), liquidityUsd: 20_000 }] as RwaToken['chains'], solana: { address: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W', liquidityUsd: 3_000_000 } } as Partial<RwaToken>);
  const live = new Map<string, RwaLive>([[rwaKey('1', at(1)), { liquidityUsd: 40 } as RwaLive]]);
  assert.deepEqual(placesOf(spy).map((place) => place.chainId), [SOLANA_CHAIN, '1', '57073']);
  assert.deepEqual(placesOf(spy, live).map((place) => place.chainId), [SOLANA_CHAIN, '57073']);
  assert.equal(placeOn(spy, '10'), undefined);
  assert.ok(buyableTokens('1', [spy]).some((entry) => entry.asset === spy));
  assert.ok(!buyableTokens('1', [spy], live).some((entry) => entry.asset === spy));
  // the EVM chains trade its wrapped form
  assert.deepEqual([symbolOn(spy, '1', at(1).toUpperCase().replace('0X', '0x')), symbolOn(spy, '57073', at(2)), symbolOn(spy, SOLANA_CHAIN, 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W')], ['wSPYx', 'SPYx', 'SPYx']);
  assert.equal(assetAt([spy], '1', at(1).toUpperCase().replace('0X', '0x')), spy);
  assert.equal(assetAt([spy], '57073', at(1)), undefined, 'nur auf seiner Chain');
  assert.equal(assetAt([spy], SOLANA_CHAIN, 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W'), spy);
});

test('buyable: a plan starts where the wallet has dollars and the token is deep, else where it trades most', () => {
  const places = [
    { chainId: SOLANA_CHAIN, address: 'm', liquidityUsd: 3_000_000 },
    { chainId: '1', address: at(1), liquidityUsd: 50_000 },
    { chainId: '8453', address: at(2), liquidityUsd: 2_000 },
  ];
  const dollars = (held: Record<string, number>) => (chainId: string) => held[chainId] ?? 0;
  assert.equal(planPlace(places, dollars({}))!.chainId, SOLANA_CHAIN);
  assert.equal(planPlace(places, dollars({ '1': 200, [SOLANA_CHAIN]: 20 }))!.chainId, '1');
  assert.equal(planPlace(places, dollars({ '8453': 900 }))!.chainId, SOLANA_CHAIN, 'zu wenig Liquidität auf Base');
  assert.equal(planPlace([places[2]!], dollars({}))!.chainId, '8453', 'sonst gibt es ihn nirgends');
  assert.equal(planPlace([], dollars({ '1': 5 })), undefined);
});

test('buyable: assets found by the app belong to it', () => {
  const found = token({ id: 'found', symbol: 'ZZTc', chains: [{ chainId: '8453', address: at(9), liquidityUsd: 9_000 }] as RwaToken['chains'] });
  assert.ok(!assetsOf().includes(found) && assetsOf([found]).includes(found));
});

test('New York: Monday to Friday 9:30 to 16:00 there, in summer and winter', () => {
  const open = (iso: string) => usMarketOpen(Date.parse(iso));
  assert.deepEqual(['2026-12-23T14:29:00Z', '2026-12-23T14:30:00Z', '2026-12-23T20:59:00Z', '2026-12-23T21:00:00Z'].map(open), [false, true, true, false]);
  assert.deepEqual(['2026-07-01T13:29:00Z', '2026-07-01T13:30:00Z', '2026-07-01T20:00:00Z'].map(open), [false, true, false]);
  assert.equal(open('2026-12-26T16:00:00Z'), false, 'Samstag');
  assert.equal(open('2026-12-23T05:00:00Z'), false, 'Mitternacht in New York');
});

test('Suche bei Jupiter: nur geprüfte Token mit genug Liquidität, keine Dollar-Token, nichts doppelt', () => {
  const known = buyableTokens(SOLANA_CHAIN);
  const listed = known[0]!;
  const found = foundCoins(
    [
      { mint: 'klein', symbol: 'HYPE', verified: true, liquidityUsd: 20_000 },
      { mint: 'falsch', symbol: 'HYPE', verified: false, liquidityUsd: 9e6 },
      { mint: 'echt', symbol: 'HYPE', name: 'Hyperliquid', verified: true, liquidityUsd: 3e6 },
      { mint: 'gross', symbol: 'PENGU', verified: true, liquidityUsd: 7e6 },
      { mint: 'dollar', symbol: 'USDX', verified: true, liquidityUsd: 8e6 },
      { mint: listed.address, symbol: listed.symbol, verified: true, liquidityUsd: 8e6 },
      { mint: 'ohne', symbol: 'LEER', verified: true },
    ],
    known,
    (_mint, symbol) => symbol === 'USDX',
  );
  assert.deepEqual(found.map((token) => [token.address, token.kind, token.name]), [['gross', 'crypto', 'PENGU'], ['echt', 'crypto', 'Hyperliquid']]);
});

test('Börse in New York: Feiertage und kurze Tage nach ihren eigenen Regeln', () => {
  const days = (year: number, kind: string) => {
    const out: string[] = [];
    for (let at = Date.UTC(year, 0, 1); new Date(at).getUTCFullYear() === year; at += 86_400_000) {
      const date = new Date(at);
      if (date.getUTCDay() % 6 !== 0 && usMarketDay(year, date.getUTCMonth() + 1, date.getUTCDate()) === kind) out.push(`${date.getUTCMonth() + 1}/${date.getUTCDate()}`);
    }
    return out.join(' ');
  };
  // as the exchange published them
  assert.equal(days(2024, 'closed'), '1/1 1/15 2/19 3/29 5/27 6/19 7/4 9/2 11/28 12/25');
  assert.equal(days(2024, 'short'), '7/3 11/29 12/24');
  assert.equal(days(2025, 'closed'), '1/1 1/20 2/17 4/18 5/26 6/19 7/4 9/1 11/27 12/25');
  assert.equal(days(2025, 'short'), '7/3 11/28 12/24');
  assert.equal(days(2026, 'closed'), '1/1 1/19 2/16 4/3 5/25 6/19 7/3 9/7 11/26 12/25');
  assert.equal(days(2026, 'short'), '11/27 12/24');
  assert.equal(days(2027, 'closed'), '1/1 1/18 2/15 3/26 5/31 6/18 7/5 9/6 11/25 12/24');
  // New Year on a Saturday is not kept on the Friday before
  assert.equal(days(2021, 'closed').includes('12/31'), false);
  assert.equal(days(2022, 'closed').startsWith('1/17'), true);
  // Christmas Eve: open at noon in New York, closed from 13:00 on; the next session is Monday's
  assert.equal(usMarketOpen(Date.UTC(2026, 11, 24, 17)), true);
  assert.equal(usMarketOpen(Date.UTC(2026, 11, 24, 18, 5)), false);
  assert.equal(usMarketOpen(Date.UTC(2026, 11, 25, 16)), false);
  assert.equal(new Date(nextUsMarketOpen(Date.UTC(2026, 11, 24, 18, 5))).toISOString(), '2026-12-28T14:30:00.000Z');
  // Thursday to Tuesday, the longest break
  assert.equal(new Date(nextUsMarketOpen(Date.UTC(2027, 6, 2, 21))).toISOString(), '2027-07-06T13:30:00.000Z');
});

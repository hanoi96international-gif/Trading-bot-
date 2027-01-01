import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbiCoder, keccak256, toBeHex } from 'ethers';
import { AGAINST_COIN, AGAINST_FUND, AGAINST_LISTED, type Candidate, MOST_OF_KNOWN, TURNS, Tally, amountsIn, countedNumbers, demandsOf, isAlive, isBlank, isForsaken, isHollow, isIdle, isSoldOut, isTurnOf, largeEnough, lastNumbers, marketOf, parOf, plainName, rateIn, unfitBecause, withAmounts } from '../scripts/pool-scan/auswahl.ts';
import { type Coin, type ScannedPool, coinsOn, knownWorth, listOf, marketPrices, slotsOn, tableOf } from '../scripts/pool-scan/lesen.ts';
import { BROKEN_DOLLARS, CURRENCY_TOKENS, UNPROVEN_DOLLARS } from '../src/currency-data.ts';
import { dexContracts } from '../src/dexes.ts';
import { everyToken, readGeckoPools } from '../src/pool-factories.ts';
import { type PoolNumbers, fairlyPriced, screenedPool, withHeld } from '../src/pool-numbers.ts';
import { fundAddresses, isMoney, trustedToken } from '../src/fund-tokens.ts';
import { listedTokens } from '../src/token-list.ts';

const WETH = '0x4200000000000000000000000000000000000006';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const NATIVE = `0x${'0'.repeat(40)}`;
const NOW = Date.UTC(2026, 11, 31);
const NOBODY = `0x${'ab'.repeat(20)}`;
const ELSEWHERE = `0x${'cd'.repeat(20)}`;
/** What somebody else lists: a coin of its own the app's list does not have. */
const listed = new Set([`8453:${ELSEWHERE}`]);
const FUND = [...fundAddresses().values()].find(({ chainId }) => chainId === '8453')!.address;
const EURO = listedTokens('8453').find(({ symbol }) => symbol === 'EURC')!.address.toLowerCase();
const coins = new Map<string, Coin>([
  [WETH, { usd: 2_000, decimals: 18 }],
  [NATIVE, { usd: 2_000, decimals: 18 }],
  [USDC, { usd: 1, decimals: 6 }],
  [EURO, { decimals: 6 }],
  [FUND, { usd: 100, decimals: 18 }],
]);
const pool = (tokens: [string, string], held: [bigint, bigint]): ScannedPool => ({ dex: 'uniswap-v3', address: `0x${'12'.repeat(20)}`, tokens, key: 500, held });
const eth = (amount: number) => BigInt(Math.round(amount * 1e6)) * 10n ** 12n;
const usd = (amount: number) => BigInt(Math.round(amount * 1e6));

/** A position manager with nothing but these words in its storage. */
const manager = (words: Record<string, string>) => {
  const kept = new Map(Object.entries(words).map(([slot, word]) => [BigInt(slot), word]));
  return { getStorage: async (_address: unknown, slot: unknown) => kept.get(BigInt(slot as string)) ?? toBeHex(0, 32) };
};
const entry = (slot: number, word = 0n) => String(BigInt(keccak256(AbiCoder.defaultAbiCoder().encode(['uint256', 'uint256'], [1n, slot]))) + word);

test('the list of a position manager is found by its counter, two slots on or three (Velodrome on Ink and Unichain)', async () => {
  // as it stood on 31 December 2026: pools above positions in one word, tick spacing above the second token in another
  const counter = (pools: bigint, positions: bigint) => toBeHex((pools << 176n) | positions, 32);
  const firstPool = (other: string) => ({ [entry(12)]: toBeHex(WETH, 32), [entry(12, 1n)]: toBeHex((100n << 160n) | BigInt(other), 32) });
  const op = manager({ 14: counter(137n, 53_896_410n), ...firstPool('0xc40f949f8a4e094d1b49a23ea9241d289b7b2819') });
  assert.deepEqual(await listOf(op, NOBODY), { slot: 12, end: 137, deployers: false });
  const ink = manager({ 15: counter(82n, 1_796_924n), ...firstPool('0xf1815bd50389c46847f0bda824ec8da914045d14') });
  assert.deepEqual(await listOf(ink, NOBODY), { slot: 12, end: 82, deployers: false }, 'hieß bis zum 31.12.2026 „Liste nicht gefunden“');
  assert.equal(await listOf(manager({ 15: counter(82n, 1_796_924n) }), NOBODY), undefined, 'ein Zähler ohne Liste davor');
  // Algebra Integral writes who made a pool before its tokens, or nothing for the usual one (Blackhole, Thena)
  const integral = (maker: string) => manager({ 13: counter(907n, 55_000n), [entry(11)]: toBeHex(maker, 32), [entry(11, 1n)]: toBeHex(WETH, 32), [entry(11, 2n)]: toBeHex('0xc40f949f8a4e094d1b49a23ea9241d289b7b2819', 32) });
  for (const maker of [NATIVE, NOBODY]) assert.deepEqual(await listOf(integral(maker), NOBODY), { slot: 11, end: 907, deployers: true }, maker);
});

test('a pool with an unknown token DexScreener has forgotten: the known money the chain counted decides, not its silence', () => {
  const idle = (countedUsd: number | undefined, silent = false, wanted: Parameters<typeof isIdle>[1] = AGAINST_COIN) => isIdle({ ...(countedUsd === undefined ? {} : { countedUsd }), silent }, wanted, NOW);
  assert.equal(idle(24_999), true);
  assert.equal(idle(25_000), false, 'so viel zählt auch ohne Handel');
  assert.equal(idle(undefined), true, 'niemand hat gezählt');
  assert.equal(idle(24_999, false, AGAINST_FUND), true);
  assert.equal(idle(0, true), false, 'es hat nicht geantwortet');
  assert.equal(isIdle({ silent: false }, undefined, NOW), false, 'zwei bekannte Token');
  assert.equal(idle(0, false, AGAINST_LISTED), false, 'da muss niemand handeln');
  // with numbers: too little trading and too little money, by the larger of the two counts
  const numbers: PoolNumbers = { symbols: new Map(), tvlUsd: 20_000, knownUsd: 10_000, volumeUsd1d: 999, prices: new Map(), createdAt: NOW - 30 * 86_400_000 };
  assert.equal(isIdle({ numbers, silent: false }, AGAINST_COIN, NOW), true);
  assert.equal(isIdle({ numbers: { ...numbers, volumeUsd1d: 1_000 }, silent: false }, AGAINST_COIN, NOW), false);
  assert.equal(isIdle({ numbers, countedUsd: 25_000, silent: false }, AGAINST_COIN, NOW), false, 'es zählt zu wenig');
  assert.equal(isIdle({ numbers: { ...numbers, tvlUsd: 25_000 }, countedUsd: 1, silent: false }, AGAINST_COIN, NOW), false);
  assert.equal(isIdle({ numbers, silent: true }, AGAINST_COIN, NOW), false);
});

test('a pool another source names and the app had better not show: empty, made up or not for the bot; never a small or quiet one', () => {
  const numbers = (knownUsd: number, tvlUsd = 2 * knownUsd): PoolNumbers => ({ symbols: new Map(), tvlUsd, knownUsd, volumeUsd1d: 0 });
  assert.equal(isBlank({ bare: true }), true, 'auf der Chain liegt nichts darin');
  // the coin of its maker against next to nothing (DYPE/USDT on 31.12.2026: 263,667 $ named, 354 $ of them real)
  assert.equal(isBlank({ numbers: numbers(354, 263_667), why: 'unbekannter Token' }), true);
  assert.equal(isBlank({ numbers: numbers(499), why: 'unbekannter Token' }), true);
  assert.equal(isBlank({ numbers: numbers(1_000, 25_000), why: 'unbekannter Token' }), true, 'mehr als das Zwanzigfache');
  assert.equal(isBlank({ countedUsd: 499, why: 'unbekannter Token' }), true);
  // small, quiet, or of a token nobody lists: real, and shown with a word about it
  for (const real of [{ numbers: numbers(500), why: 'unbekannter Token' }, { countedUsd: 500, why: 'unbekannter Token' }, { numbers: numbers(600) }, { numbers: numbers(5_000, 90_000), why: 'unbekannter Token' }] as const) assert.equal(isBlank(real), false, JSON.stringify(real));
  // what the other source says is far from what lies in it (USDC/AVLT and CRD/USDT on 31.12.2026; ITCHAT/ADS is real and too small)
  assert.equal(isBlank({ numbers: numbers(3_504), why: 'unbekannter Token', claimedUsd: 169_994 }), true);
  assert.equal(isBlank({ numbers: numbers(3_504), claimedUsd: 21_025 }), true, 'mehr als das Dreifache');
  assert.equal(isBlank({ numbers: numbers(3_504), why: 'unbekannter Token', claimedUsd: 21_024 }), false, 'das Dreifache');
  assert.equal(isBlank({ claimedUsd: 474_499 }), false, 'niemand hat gezählt');
  // what the bot cannot do, and what is not what its name says
  for (const why of ['Hook redet mit', 'Hook zu teuer', 'Hook nicht messbar', 'Gebühr zu hoch', 'Token mit Abzug', 'keine Range', 'Nachahmer', 'ohne Namen', 'Geld nur in unbekannten Token', 'Kurs nur aus diesem Pool', 'V4 nicht auf der Chain'] as const) assert.equal(isBlank({ numbers: numbers(90_000), why }), true, why);
  // nobody answered: that says nothing against a pool
  for (const why of ['stumm', 'Schlüssel unbekannt'] as const) assert.equal(isBlank({ numbers: numbers(10), bare: true, why }), false, why);
  assert.equal(isBlank({}), false, 'niemand hat gezählt');
});

test('two known tokens: money is enough, nobody has to trade; one without a price needs half of it', () => {
  assert.equal(demandsOf('8453', [WETH, USDC]), undefined);
  assert.equal(largeEnough('8453', pool([WETH, USDC], [eth(0.25), usd(499)]), coins), false);
  assert.equal(largeEnough('8453', pool([WETH, USDC], [eth(0.25), usd(501)]), coins), true);
  // (nobody says what the euro costs: the dollars count, and the euros are worth about the same)
  assert.equal(largeEnough('8453', pool([EURO, USDC], [usd(9_000), usd(499)]), coins), false);
  assert.equal(largeEnough('8453', pool([EURO, USDC], [usd(9_000), usd(501)]), coins), true);
});

test('a coin nobody trades counts what it is meant to be worth: a dollar, or its currency at its rate; never one that lost its dollar', async () => {
  const rates = new Map([['EUR', { usd: 1.18 }], ['MXN', { usd: 0.055 }]]);
  const par = parOf('137', rates);
  const [eure, emxn, ejpy] = ['EUR', 'MXN', 'JPY'].map((code) => CURRENCY_TOKENS[code]!['137']![0]!);
  const dollar = listedTokens('137').find(({ symbol }) => symbol === 'USDT0' || symbol === 'USDT')!.address;
  assert.deepEqual([par(eure!), par(emxn!), par(ejpy!), par(dollar), par(dollar.toLowerCase()), par(NOBODY), par(WETH)], [1.18, 0.055, undefined, 1, 1, undefined, undefined]);
  for (const table of [BROKEN_DOLLARS, UNPROVEN_DOLLARS]) for (const [chainId, tokens] of Object.entries(table)) for (const token of tokens) assert.equal(parOf(chainId, rates)(token), undefined, `${chainId} ${token}`);

  // the market comes first, then the pools of the chain, then that
  const mute = { call: async () => assert.fail('keine Antwort') } as never;
  const usdOf = async (_chain: string, token: string) => (token === emxn ? 0.05 : undefined);
  const read = await coinsOn('137', mute, usdOf, new Map([[eure!, 1.2]]), par);
  assert.deepEqual([read.get(eure!)?.usd, read.get(emxn!)?.usd, read.get(dollar.toLowerCase())?.usd, read.get(ejpy!)?.usd], [1.2, 0.05, 1, undefined]);
  assert.equal(read.size >= everyToken('137').length, true);
  // a pool of two such coins was worth nothing
  const both: ScannedPool = { dex: 'uniswap-v3', address: NOBODY, tokens: [eure!, emxn!], key: 500, held: [10n ** BigInt(read.get(eure!)!.decimals) * 1_000n, 0n] };
  assert.deepEqual([knownWorth(both, await coinsOn('137', mute, async () => undefined, new Map(), par)), knownWorth(both, await coinsOn('137', mute, async () => undefined))], [1_180, 0]);
});

test('the coins only others list are asked for in turns: every one of them once in three runs', () => {
  const tokens = Array.from({ length: 300 }, (_, at) => `0x${(at * 7_919).toString(16).padStart(40, '0')}`);
  const turns = tokens.map((token) => Array.from({ length: TURNS }, (_, turn) => isTurnOf(token, turn)).filter(Boolean).length);
  assert.deepEqual([...new Set(turns)], [1]);
  const first = tokens.filter((token) => isTurnOf(token, 0)).length;
  assert.equal(first > 60 && first < 140, true, `${first} von 300`);
  assert.deepEqual(tokens.filter((token) => isTurnOf(token, TURNS)), tokens.filter((token) => isTurnOf(token, 0)));
});

test('an unknown token: less is asked of a pool with a fund, a stock, a metal or a currency than of one with a coin', () => {
  assert.equal(demandsOf('8453', [WETH, NOBODY]), AGAINST_COIN);
  assert.equal(demandsOf('8453', [NATIVE, NOBODY]), AGAINST_COIN);
  assert.equal(demandsOf('8453', [FUND, NOBODY]), AGAINST_FUND);
  assert.equal(demandsOf('8453', [NOBODY, EURO]), AGAINST_FUND);
  assert.equal(largeEnough('8453', pool([USDC, NOBODY], [usd(2_499), 1n]), coins), false);
  assert.equal(largeEnough('8453', pool([USDC, NOBODY], [usd(2_501), 1n]), coins), true);
  assert.equal(largeEnough('8453', pool([FUND, NOBODY], [eth(5.01), 1n]), coins), true, '501 $ des Fonds');
  assert.equal(largeEnough('8453', pool([FUND, NOBODY], [eth(4.99), 1n]), coins), false);
});

test('a coin somebody else lists: only money is asked for, against a token the app knows', () => {
  assert.equal(demandsOf('8453', [WETH, ELSEWHERE], listed), AGAINST_LISTED);
  assert.equal(demandsOf('8453', [FUND, ELSEWHERE], listed), AGAINST_LISTED);
  assert.equal(demandsOf('8453', [WETH, ELSEWHERE]), AGAINST_COIN, 'ohne die Liste kennt ihn niemand');
  assert.equal(demandsOf('10', [WETH, ELSEWHERE], listed), AGAINST_COIN, 'nur auf seiner Chain');
  assert.equal(demandsOf('8453', [NOBODY, ELSEWHERE], listed), AGAINST_COIN, 'gegen einen, den niemand kennt');
  assert.equal(demandsOf('8453', [ELSEWHERE, ELSEWHERE], listed), AGAINST_COIN, 'keinen davon kennt die App');
  assert.equal(largeEnough('8453', pool([USDC, ELSEWHERE], [usd(501), 1n]), coins, listed), true);
  assert.equal(largeEnough('8453', pool([USDC, ELSEWHERE], [usd(499), 1n]), coins, listed), false);
  assert.equal(largeEnough('8453', pool([USDC, ELSEWHERE], [usd(501), 1n]), coins), false);
  const quiet = { tvlUsd: 1_000, knownUsd: 500, volumeUsd1d: 0, createdAt: NOW };
  assert.equal(isAlive(quiet, AGAINST_LISTED, NOW), true, 'niemand handelt, heute angelegt');
  assert.equal(isAlive({ ...quiet, tvlUsd: 999 }, AGAINST_LISTED, NOW), false);
  assert.equal(isAlive({ ...quiet, knownUsd: 499 }, AGAINST_LISTED, NOW), false);
});

test('with a lot of the known token in it a pool is listed though nobody trades, and on its first day with as much trading', () => {
  const day = 86_400_000;
  assert.equal(isAlive({ tvlUsd: 50_000, knownUsd: 25_000, volumeUsd1d: 0, createdAt: NOW - 3 * day }, AGAINST_COIN, NOW), true);
  assert.equal(isAlive({ tvlUsd: 50_000, knownUsd: 24_999, volumeUsd1d: 0, createdAt: NOW - 3 * day }, AGAINST_COIN, NOW), false);
  assert.equal(isAlive({ tvlUsd: 50_000, knownUsd: 25_000, volumeUsd1d: 25_000, createdAt: NOW }, AGAINST_COIN, NOW), true);
  assert.equal(isAlive({ tvlUsd: 50_000, knownUsd: 25_000, volumeUsd1d: 24_999, createdAt: NOW }, AGAINST_COIN, NOW), false);
  assert.equal(isAlive({ tvlUsd: 50_000, knownUsd: 24_999, volumeUsd1d: 1e6, createdAt: NOW }, AGAINST_COIN, NOW), false);
});

test('what a pool holds counts up to twenty times what of it lies in tokens the app knows', () => {
  assert.equal(MOST_OF_KNOWN, 20);
  assert.equal(isHollow({ tvlUsd: 10_000, knownUsd: 500 }), false);
  assert.equal(isHollow({ tvlUsd: 10_001, knownUsd: 500 }), true);
  assert.equal(isHollow({ tvlUsd: 50_031_000, knownUsd: 27_053 }), true, 'POO/USDT');
});

test('a name is a name, not a line of advertising', () => {
  for (const good of ['SAN', 'uniBTC', '比特币', 'BRK.B', 'USD₮0', 'Unishop.ai', 'SPX 500']) assert.equal(plainName(good), true, good);
  for (const bad of ['', '  ', 'https://claim', 'www.gift', 'Visit gift.com', 't.me/coin', 'claim.xyz', 'x'.repeat(25), 'USD\u202ePOC']) assert.equal(plainName(bad), false, bad);
});

test('why a pool with money is not listed', () => {
  const day = 86_400_000;
  const prices = (first: string, second: string): Map<string, number> => new Map([[first, first === FUND ? 100 : 1], [second, second === FUND ? 100 : 1]]);
  const made = (tokens: [string, string], symbol: string, more: Partial<PoolNumbers> = {}, rest: Partial<Candidate> = {}): Candidate => ({
    chainId: '8453',
    tokens,
    fund: false,
    numbers: { symbols: new Map([[tokens[0], 'USDC'], [tokens[1], symbol]]), prices: prices(...tokens), tvlUsd: 20_000, knownUsd: 10_000, volumeUsd1d: 5_000, createdAt: NOW - 9 * day, ...more },
    ...rest,
  });
  const market = (chainId: string, token: string) => (chainId === '8453' ? ({ [USDC]: 1, [FUND]: 100 } as Record<string, number>)[token] : undefined);
  const why = (candidate: Candidate) => unfitBecause(candidate, { listed, market, now: NOW });
  assert.equal(why(made([USDC, NOBODY], 'NEW')), undefined);
  assert.equal(why(made([USDC, NOBODY], 'NEW', { volumeUsd1d: 10 })), 'unbekannter Token');
  assert.equal(why(made([USDC, ELSEWHERE], 'SAN', { volumeUsd1d: 0 })), undefined, 'anderswo gelistet');
  assert.equal(why(made([USDC, NOBODY], 'NEW', { tvlUsd: 1e6 })), 'Geld nur in unbekannten Token');
  assert.equal(why(made([USDC, ELSEWHERE], 'SAN', { tvlUsd: 1e6 })), 'Geld nur in unbekannten Token', 'auch bei einem gelisteten Coin');
  // the names of big coins and of funds, at an address nobody lists
  assert.equal(why(made([USDC, NOBODY], 'TRX')), 'Nachahmer');
  assert.equal(why(made([USDC, NOBODY], 'NVDAx')), 'Nachahmer');
  assert.equal(why(made([USDC, ELSEWHERE], 'TRX')), undefined, 'ein echter Coin, der so heißt');
  assert.equal(why(made([USDC, NOBODY], '')), 'ohne Namen');
  assert.equal(why(made([USDC, NOBODY], 'NEW', { symbols: new Map([[USDC, ''], [NOBODY, 'NEW']]) })), undefined, 'den bekannten kennt die App selbst');
  assert.equal(why(made([USDC, NOBODY], 'claim.xyz')), 'ohne Namen');
  assert.equal(why(made([USDC, ELSEWHERE], 'claim.xyz')), 'ohne Namen');
  // the known one must cost there what it costs elsewhere
  assert.equal(why(made([USDC, NOBODY], 'NEW', { prices: new Map([[USDC, 3], [NOBODY, 1]]) })), 'Kurs nur aus diesem Pool');
  assert.equal(why(made([USDC, NOBODY], 'NEW', { prices: undefined })), 'Kurs nur aus diesem Pool');
  // two tokens the app knows: money is enough, except that a fund may not have a price of its own
  assert.equal(why(made([USDC, WETH], 'WETH', { tvlUsd: 1e9, knownUsd: 1, volumeUsd1d: 0, prices: undefined })), undefined);
  assert.equal(why(made([USDC, FUND], 'NVDAc', { volumeUsd1d: 0 }, { fund: true })), undefined);
  // … and the numbers of the last run are not judged a second time, but the names are
  assert.equal(why(made([USDC, NOBODY], 'NEW', { volumeUsd1d: 0, prices: undefined }, { stayed: true })), undefined);
  assert.equal(why(made([USDC, NOBODY], 'TRX', { volumeUsd1d: 0, prices: undefined }, { stayed: true })), 'Nachahmer');
  assert.equal(why({ ...made([USDC, NOBODY], 'NEW'), tokens: undefined }), undefined, 'die Token nennt erst die Chain');
});

test('what a token costs elsewhere is what the middle dollar traded of it was traded at, not the word of the largest pool', () => {
  const [ether, tether, dollar] = ['0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', '0xdac17f958d2ee523a2206206994597c13d831ec7', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'];
  const named = (tokens: string[], prices: [string, number][], volumeUsd1d: number, tvlUsd: number, chainId = '1') => ({ chainId, tokens, numbers: { symbols: new Map(), tvlUsd, knownUsd: tvlUsd, volumeUsd1d, gecko: false, prices: new Map(prices) } as unknown as PoolNumbers });
  // DexScreener on 31.12.2026: three coins on Curve, "2.3 billion $" in it at another price of ETH, and the pools ETH is traded in
  const curve = named([ether, tether], [[ether, 0.031], [tether, 1]], 322_507, 2_322_044_706);
  const pools = [
    curve,
    named([ether, dollar], [[ether, 1_648.97], [dollar, 1]], 24_591_839, 74_416_889),
    named([ether, dollar], [[ether, 1_650.26], [dollar, 0.9996]], 43_348_633, 60_768_828),
    named([ether, tether], [[ether, 1_651.98], [tether, 0.9989]], 41_472_874, 14_979_968),
  ];
  const market = marketOf(pools);
  assert.equal(market.get(`1:${ether}`), 1_650.26);
  assert.ok(market.get(`1:${tether}`)! > 0.99);
  // the coin of the chain costs what the wrapped one does, and a token against one the app does not know says nothing
  assert.equal(marketOf([named([NATIVE, dollar], [[NATIVE, 1_700], [dollar, 1]], 10, 10)]).get(`1:${ether}`), 1_700);
  assert.equal(marketOf([named([ether, NOBODY], [[ether, 9], [NOBODY, 9]], 1e6, 1e6), { chainId: '1', tokens: [ether, dollar] }]).size, 0);
  // where nobody trades the money in the pools counts, and one of three does not outweigh the others
  const idle = [named([ether, dollar], [[ether, 1_600]], 0, 500), named([ether, dollar], [[ether, 1_640]], 0, 400), named([ether, dollar], [[ether, 9]], 0, 600)];
  assert.equal(marketOf(idle).get(`1:${ether}`), 1_600);
  // each chain has its own price
  assert.deepEqual([...marketOf([named([WETH, USDC], [[WETH, 2_000]], 1, 1, '8453'), ...idle]).keys()].sort(), [`1:${ether}`, `8453:${WETH}`]);
  // so CULT against ETH is as fair as it was
  const cult = { chainId: '1', tokens: [ether, NOBODY] as [string, string], fund: false, numbers: { ...named([], [[ether, 1_655], [NOBODY, 0.0000002]], 10_964, 2_762_443).numbers, symbols: new Map([[ether, 'WETH'], [NOBODY, 'CULT']]), knownUsd: 1_844_154 } };
  const because = (at: ReadonlyMap<string, number>) => unfitBecause(cult, { listed: new Set([`1:${NOBODY}`]), market: (chainId, token) => at.get(`${chainId}:${token}`), now: NOW });
  assert.deepEqual([because(market), because(new Map([[`1:${ether}`, 0.031]]))], [undefined, 'Kurs nur aus diesem Pool']);
});

test('what hardly anybody trades costs what the app says of it, else what the money behind the prices does', () => {
  // GYEN on Ethereum, 31.12.2026: 0.00174 $ in pools with 55 $ in them, 0.00616 $ by the rate of the yen
  const [gyen, dollar] = ['0xc08512927d12348f6620a698105e1baac6ecd911', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'];
  const pool = (usd: number, volumeUsd1d: number, provenUsd?: number, tvlUsd = 55) => ({ chainId: '1', tokens: [gyen, dollar], numbers: { symbols: new Map(), tvlUsd, knownUsd: tvlUsd, volumeUsd1d, prices: new Map([[gyen, usd], [dollar, 1]]), ...(provenUsd === undefined ? {} : { provenUsd }) } as PoolNumbers });
  const known = (_chain: string, token: string) => (token === gyen ? 0.00616 : undefined);
  const costs = (pools: ReturnType<typeof pool>[], said: Parameters<typeof marketOf>[1] = known) => marketOf(pools, said).get(`1:${gyen}`);
  assert.equal(costs([pool(0.00174, 999)]), 0.00616);
  assert.equal(costs([pool(0.00174, 1_000)]), 0.00174, 'ab 1.000 $ am Tag sagt es der Handel');
  assert.equal(costs([pool(0.00174, 600), pool(0.0018, 600)]), 0.00174, 'zusammen');
  assert.equal(costs([pool(0.00174, 999)], () => undefined), 0.00174, 'niemand sonst weiß etwas');
  // where nobody trades the money that stands behind a price counts, not all that lies there
  assert.equal(costs([pool(0.001, 0, 6, 9_000), pool(0.006, 0, 700, 800)], () => undefined), 0.006);
  assert.equal(costs([pool(0.001, 0, undefined, 9_000), pool(0.006, 0, 700, 800)], () => undefined), 0.001, 'ohne Mengen zählt, was darin liegt');
  assert.equal(costs([pool(0.001, 5_000, 0)], () => undefined), undefined, 'auf einer Seite liegt nichts');
});

test('three pools that held billions on 31.12.2026: a price at the end of its scale, one that is made up, one nobody knows', () => {
  const answers = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-falsche-kurse.json', import.meta.url), 'utf8')) as Record<'slis' | 'noice' | 'metab', unknown[]>;
  const [slis, wbnb, metab] = ['0xb0b84d294e0c75a6abe60171b70edeb2efd14a1b', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', '0x7425889fe94f9d693e8daefe88bcced6acfef4c0'];
  const far = screenedPool('56', answers.slis[0])!;
  assert.ok(far.numbers.prices!.get(slis)! > 1e26 && far.numbers.provenUsd === 0);
  assert.equal(marketOf([{ chainId: '56', ...far }]).size, 0);
  // 0.337 slisBNB and 1.46 WBNB lie in it: at the price of the market 1,200 $
  const amounts = new Map([[slis, 0.337], [wbnb, 1.46]]);
  const real = withHeld('56', far.numbers, amounts, false, (token) => (token === slis ? 640 : token === wbnb ? 615 : undefined));
  assert.deepEqual([Math.round(real.tvlUsd), Math.round(real.knownUsd)], [1_114, 1_114]);
  assert.equal(withHeld('56', far.numbers, amounts), far.numbers, 'ohne Marktpreis lieber gar keine Zahl als eine unmögliche');
  // Metric's price of METAB is the ratio of what lies in the pool, 46,139 $ for a share worth 701 $
  const four = answers.metab.map((pair) => ({ chainId: '56', ...screenedPool('56', pair)! }));
  assert.deepEqual([four[0]!.numbers.prices, four[0]!.numbers.volumeUsd1d > 100_000], [undefined, true]);
  assert.equal(marketOf(four).get(`56:${metab}`), 700.89);
  // no pool holds a billion, whoever says so
  const numbers = (tvlUsd: number): PoolNumbers => ({ symbols: new Map(), tvlUsd, knownUsd: tvlUsd, volumeUsd1d: 1e6 });
  const why = (tvlUsd: number) => unfitBecause({ chainId: '56', tokens: [slis, wbnb], fund: false, numbers: numbers(tvlUsd) }, { listed, market: () => 1, now: NOW });
  assert.deepEqual([why(1e9), why(1.01e9)], [undefined, 'Kurs nur aus diesem Pool']);
});

test('what a pool holds of a coin that only calls itself a dollar is no known money: it takes real money on the other side', async () => {
  const answers = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-falsche-dollar.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  const read = (name: string, chainId: string) => ({ chainId, fund: false, ...screenedPool(chainId, answers[name])! });
  const pools = [read('usad', '8453'), read('usdx', '56'), read('btcusd', '8453'), read('msusd', '8453'), read('usdr', '1')];
  // 51 million "Lydia USAD" against 320 USDT led the list of the largest pools
  assert.deepEqual(pools.map(({ numbers }) => [Math.round(numbers.tvlUsd), Math.round(numbers.knownUsd)]), [[51_011_126, 892], [12_504_673, 994], [2_766_614, 1_176], [418_596, 259_112], [196_275, 95_008]]);
  // (whichever of the two it names first)
  const { baseToken, quoteToken, liquidity } = answers.usad as { baseToken: object; quoteToken: object; liquidity: { base: number; quote: number; usd: number } };
  const turned = screenedPool('8453', { ...(answers.usad as object), baseToken: quoteToken, quoteToken: baseToken, priceNative: '0.9990047', priceUsd: '0.9989', liquidity: { base: liquidity.quote, quote: liquidity.base, usd: liquidity.usd } })!;
  assert.deepEqual([Math.round(turned.numbers.tvlUsd), Math.round(turned.numbers.knownUsd)], [51_011_126, 320]);
  const market = marketOf(pools);
  const why = (pool: Candidate) => unfitBecause(pool, { listed: new Set(), market: (chainId, token) => market.get(`${chainId}:${token}`), now: NOW });
  assert.deepEqual(pools.map(why), ['Geld nur in unbekannten Token', 'Geld nur in unbekannten Token', 'Geld nur in unbekannten Token', undefined, undefined]);
  // (too little of it, or none that is real: the same reason, and "nobody knows the token" for a coin that is in no list)
  const small = (pool: Candidate, tokens = pool.tokens!): string | undefined => why({ ...pool, tokens, numbers: { ...pool.numbers, tvlUsd: 1_200, knownUsd: 499 } });
  assert.deepEqual([small(pools[3]!), small(pools[3]!, [pools[3]!.tokens[0], NOBODY]), small(pools[3]!, [pools[3]!.tokens[1], NOBODY])], ['Geld nur in unbekannten Token', 'unbekannter Token', 'unbekannter Token']);
  // … and the app hides them, whoever else names them
  assert.deepEqual(pools.map((pool) => isBlank({ numbers: pool.numbers, why: why(pool) })), [true, true, true, false, false]);

  // what the chain says of them: 50 million USDX against eight cents, and the same with a coin nobody knows
  const [USDX, USDT, USAD] = ['0x69633de1d26d6fbe7cf47b96bc12c410d50618d8', '0x55d398326f99059ff775485246999027b3197955', '0x3d66e6fe9a3cf698db5af3d70830b299c9235151'];
  const costs = (token: string) => (token === USDX ? 0.74 : token === USDT ? 1 : undefined);
  const counted = countedNumbers('56', new Map([[USDT, 0.084], [USDX, 5e7]]), costs, () => 'X')!;
  assert.deepEqual([counted.tvlUsd, counted.knownUsd], [37_000_000.084, 0.084]);
  const held = (dollars: number, coins: number) => withHeld('56', { ...counted, tvlUsd: 50, knownUsd: 50 }, new Map([[USDT, dollars], [USDX, coins]]), true, costs);
  assert.deepEqual([held(0.084, 5e7).tvlUsd, held(10, 10).knownUsd], [50, 10], 'mehr nur, wenn alles davon Geld ist');
  // the other token must cost there what it costs elsewhere, as beside a coin nobody knows
  const priced = (usd: number) => fairlyPriced('56', { tokens: [USDT, USDX], numbers: { ...counted, prices: new Map([[USDT, usd], [USDX, 1]]) } }, costs);
  assert.deepEqual([priced(1), priced(2.1)], [true, false]);

  // … and where nobody says anything of it this time, the millions of the last directory do not count for it
  const last = (tokens: [string, string]) => lastNumbers({ chainId: '56', tokens, symbols: ['USDT', 'X'], tvlUsd: 49_255_636, volumeUsd1d: 1 });
  assert.deepEqual([last([USDT, USDX]).knownUsd, last([USDT, NOBODY]).knownUsd, last([USDT, USDX]).tvlUsd, last([USDT, USDX]).symbols.get(USDT)], [0, 49_255_636, 49_255_636, 'USDT']);
  const stays = (tokens: [string, string]) => unfitBecause({ chainId: '56', tokens, fund: false, numbers: last(tokens), stayed: true }, { listed: new Set(), market: costs, now: NOW });
  assert.deepEqual([stays([USDT, USDX]), stays([USDT, NOBODY])], ['Geld nur in unbekannten Token', undefined]);

  // so a pool of one is asked for as much as that of a coin somebody lists, and its own money does not count in the lists of the DEXes
  assert.ok(trustedToken('56', USDX) && !isMoney('56', USDX) && !isMoney('8453', USAD) && isMoney('56', USDT) && isMoney('8453', EURO) && isMoney('8453', FUND) && !isMoney('8453', NOBODY));
  assert.deepEqual([demandsOf('56', [USDT, USDX]), demandsOf('56', [USDX, NOBODY]), demandsOf('8453', [USDC, WETH])], [AGAINST_LISTED, AGAINST_COIN, undefined]);
  const there = await coinsOn('56', { call: async () => assert.fail('keine Antwort') } as never, async (_chain, token) => costs(token), new Map());
  assert.deepEqual([there.get(USDX), there.get(USDT)], [{ usd: 0.74, decimals: 18, hollow: true }, { usd: 1, decimals: 18 }]);
  const on56 = (dollars: number, coins: number): ScannedPool => ({ ...pool([USDT, USDX], [eth(dollars), eth(coins)]) });
  assert.deepEqual([knownWorth(on56(500, 5e7), there), largeEnough('56', on56(499, 5e7), there), largeEnough('56', on56(500, 5e7), there)], [500, false, true]);
  // (the contract that goes through a DEX's list does not ask for them either)
  const two = new Map([[USDT, there.get(USDT)!], [USDX, there.get(USDX)!]]);
  assert.deepEqual([tableOf(two, 500, true).includes(USDT.slice(2)), tableOf(two, 500, true).includes(USDX.slice(2))], [true, false]);
});

test('a pool everybody left stands anywhere: far from the market and nobody trades', () => {
  // OHM/sUSDS on Ethereum, 7.7 million $ of OHM at the end of the scale
  assert.equal(isForsaken(3.4e38, [22, 1.08], 0), true);
  assert.equal(isForsaken(20, [22, 1.08], 0), false, 'am Markt');
  assert.deepEqual([isForsaken(10.9, [22, 1], 0), isForsaken(11.1, [22, 1], 0), isForsaken(43.9, [22, 1], 0), isForsaken(44.1, [22, 1], 0)], [true, false, false, true]);
  // where people trade, somebody pays that price
  assert.deepEqual([isForsaken(100, [22, 1], 99), isForsaken(100, [22, 1], 100)], [true, false]);
  // without a price of both, or an answer of the chain, nothing speaks against it
  assert.deepEqual([isForsaken(undefined, [22, 1], 0), isForsaken(100, [undefined, 1], 0), isForsaken(100, [22, undefined], 0)], [false, false, false]);
});

test('a pool somebody bought out stands at the end of the scale: there is no price to deposit at', () => {
  const root = (tick: number) => BigInt(Math.round(1.0001 ** (tick / 2) * 2 ** 40)) << 56n;
  // WDOGE/WETH on Ethereum with 487 WETH nobody collected, sUSDS/USDC on Base (31.12.2026)
  assert.deepEqual([isSoldOut(4_295_128_740n), isSoldOut(1_461_446_703_485_210_103_287_273_052_203_988_822_378_723_970_341n)], [true, true]);
  assert.deepEqual([isSoldOut(4_295_128_740n | (0xf2764n << 160n)), isSoldOut(1_461_446_703_485_210_103_287_273_052_203_988_822_378_723_970_341n | (0xd89e7n << 160n))], [true, true], 'Uniswap V4: dahinter steht der Tick');
  // whoever left one unit there stands a hair beside it
  assert.deepEqual([isSoldOut(root(887_200)), isSoldOut(4_295_128_739n + 40_000_000n)], [true, true]);
  // the cheapest coins people really trade: FOOM against WBTC, ERBB against USDT, and two dollars
  assert.deepEqual([isSoldOut(root(505_166)), isSoldOut(BigInt(Math.round(1.0001 ** (-490_006 / 2) * 2 ** 96))), isSoldOut(root(0))], [false, false, false]);
  assert.deepEqual([isSoldOut(undefined), isSoldOut(0n)], [false, false], 'keine Antwort sagt nichts');
});

test('the first price of a token is one with money on both sides of its pool, or none', async () => {
  // DexScreener on 31.12.2026: a share at 7.41 $ in a pool of 1,949 $ with 63 cents against it, a coin at 0.985 $ against 8 cents
  const sided = JSON.parse(readFileSync(new URL('./fixtures/dexscreener-einseitig.json', import.meta.url), 'utf8')) as Record<'wyfi' | 'usdx' | 'googlb', unknown[]>;
  const [wyfi, usdx, googlb] = ['0x9e7abd3c9139d14e4c86dce0e455aab7a0c2fb3e', '0x69633de1d26d6fbe7cf47b96bc12c410d50618d8', '0x3f53de71c126bdabae20f9cd64848d317f6c3238'];
  const named = async (chainId: string, token: string, pools: unknown[]) => [...(await marketPrices(chainId, [token], async () => pools))];
  assert.deepEqual(await named('4663', wyfi, sided.wyfi.slice(0, 1)), []);
  assert.deepEqual(await named('56', usdx, sided.usdx.slice(1, 2)), []);
  assert.deepEqual(await named('56', googlb, sided.googlb), [[googlb, 280.41]]);
  // a chain DexScreener does not know is not asked for
  assert.deepEqual(await named('196', googlb, sided.googlb), []);
  // one part of 30 without an answer, or with one that is none, leaves the prices of the others and is counted
  const many = [googlb, ...Array.from({ length: 61 }, (_, i) => `0x${String(i + 1).padStart(40, '0')}`)];
  let mute = 0;
  const some = await marketPrices('56', many, async (url) => (url.includes(googlb) ? sided.googlb : url.includes(many[40]!) ? Promise.reject(new Error('HTTP 429')) : { error: 'busy' }), (tokens) => void (mute += tokens));
  assert.deepEqual([[...some], mute], [[[googlb, 280.41]], 32]);
});

test('where the price of each pool stands: slot0, the globalState of Algebra, the reader of Uniswap V4', async () => {
  const [v3, algebra, silent, v4] = [`0x${'11'.repeat(20)}`, `0x${'22'.repeat(20)}`, `0x${'33'.repeat(20)}`, `0x${'44'.repeat(32)}`];
  const refusing = `0x${'55'.repeat(20)}`;
  const view = dexContracts('uniswap-v4', '8453')!.stateView!.toLowerCase();
  const coder = AbiCoder.defaultAbiCoder();
  const words = (...values: bigint[]) => coder.encode(values.map(() => 'uint256'), values);
  let sent = 0;
  const provider = {
    call: async ({ data }: { data?: string | null }) => {
      sent++;
      const [calls] = coder.decode(['tuple(address to, bool may, bytes data)[]'], `0x${data!.slice(10)}`) as unknown as [{ to: string; data: string }[]];
      return coder.encode(['tuple(bool ok, bytes data)[]'], [calls.map(({ to, data: asked }) => {
        const at = `${to.toLowerCase()} ${asked.slice(0, 10)}`;
        if (at === `${v3} 0x3850c7bd`) return [true, words(7n, 1n, 2n)];
        if (at === `${algebra} 0xe76c01e4`) return [true, words(8n, 1n)];
        if (at === `${view} 0xc815641c` && asked.slice(10) === v4.slice(2)) return [true, words(9n, 0n)];
        // (a refusal with its reason is long enough for a price)
        if (to.toLowerCase() === refusing) return [false, `0x08c379a0${coder.encode(['string'], ['paused']).slice(2)}`];
        return [false, '0x'];
      })]);
    },
  };
  assert.deepEqual([...(await slotsOn('8453', provider as never, [v3, algebra, silent, refusing, v4]))].sort(), [[v3, 7n], [algebra, 8n], [v4, 9n]].sort());
  assert.equal(sent, 1, 'alle auf einmal gefragt');
  // (Mantle has no Uniswap V4: such an id cannot be asked for there)
  assert.equal((await slotsOn('5000', provider as never, [v4])).size, 0);
});

test('a pool with a token nobody lists is alive with money, trading and some days behind it', () => {
  const now = NOW;
  const numbers: PoolNumbers = { symbols: new Map(), tvlUsd: 10_000, knownUsd: 2_500, volumeUsd1d: 1_000, createdAt: now - 3 * 86_400_000 };
  assert.equal(isAlive(numbers, AGAINST_COIN, now), true);
  for (const less of [{ tvlUsd: 9_999 }, { knownUsd: 2_499 }, { volumeUsd1d: 999 }, { createdAt: now - 2.9 * 86_400_000 }]) assert.equal(isAlive({ ...numbers, ...less }, AGAINST_COIN, now), false, JSON.stringify(less));
  assert.equal(isAlive({ ...numbers, createdAt: undefined }, AGAINST_COIN, now), true, 'niemand nennt den Tag');
  assert.equal(isAlive({ ...numbers, tvlUsd: 1_000, knownUsd: 500, volumeUsd1d: 100 }, AGAINST_FUND, now), true);
  assert.equal(isAlive({ ...numbers, tvlUsd: 1_000, knownUsd: 500, volumeUsd1d: 99 }, AGAINST_FUND, now), false);
});

test('what lies in a pool: in whole tokens, the own coin of the chain by the address its pool has for it, nothing where the decimals are unknown', () => {
  const digits = (token: string) => ({ [USDC]: 6, [NOBODY]: 9 })[token];
  assert.deepEqual([...amountsIn({ tokens: [NATIVE, USDC], held: [eth(1.5), usd(20)] }, digits)!], [[NATIVE, 1.5], [USDC, 20]]);
  assert.deepEqual([...amountsIn({ tokens: [USDC, NOBODY], held: [usd(20), 5_000_000_000n] }, digits)!], [[USDC, 20], [NOBODY, 5]]);
  assert.equal(amountsIn({ tokens: [USDC, `0x${'cd'.repeat(20)}`], held: [usd(20), 1n] }, digits), undefined);
  assert.equal(amountsIn({ tokens: [USDC, NOBODY] }, digits), undefined, 'kein Knoten hat es gesagt');
});

test('numbers of a pool only the chain knows: at the prices of the market', () => {
  const [priceOf, symbolOf] = [(token: string) => coins.get(token)?.usd, (token: string) => (token === WETH ? 'WETH' : undefined)];
  const numbers = countedNumbers('8453', new Map([[WETH, 1.5], [USDC, 20]]), priceOf, symbolOf)!;
  assert.deepEqual([numbers.tvlUsd, numbers.knownUsd, numbers.volumeUsd1d, numbers.gecko], [3_020, 3_020, 0, true]);
  assert.deepEqual([...numbers.symbols], [[WETH, 'WETH'], [USDC, '']]);
  assert.deepEqual([...numbers.prices!], [[WETH, 2_000], [USDC, 1]]);
  // no price for one of them: the pool's own (`rate`), and no more than lies against it
  assert.equal(countedNumbers('8453', new Map([[EURO, 5], [USDC, 20]]), priceOf, symbolOf), undefined, 'und der Pool nennt keinen');
  assert.equal(countedNumbers('8453', new Map([[EURO, 5], [NOBODY, 20]]), priceOf, symbolOf, 1), undefined, 'für keinen von beiden');
  const euro = countedNumbers('8453', new Map([[EURO, 5], [USDC, 20]]), priceOf, symbolOf, 1.06)!;
  assert.deepEqual([euro.tvlUsd, euro.knownUsd, euro.prices!.get(EURO)], [25.3, 25.3, 1.06]);
  const second = countedNumbers('8453', new Map([[WETH, 1], [NOBODY, 4]]), priceOf, symbolOf, 5)!;
  assert.deepEqual([second.tvlUsd, second.knownUsd, second.prices!.get(NOBODY)], [3_600, 2_000, 400], '5 davon für einen Ether');
  const madeUp = countedNumbers('8453', new Map([[USDC, 600], [NOBODY, 1e9]]), priceOf, symbolOf, 1)!;
  assert.deepEqual([madeUp.tvlUsd, madeUp.knownUsd], [1_200, 600], 'eine Milliarde zum selbst gemachten Kurs');
});

test('a pool only GeckoTerminal names: in which of its two tokens the money lies the chain says', () => {
  // its answer of 31.12.2026 for USDG against syrupUSDG, which no list had then (the list of the app has it since: another
  // address stands for a coin nobody lists)
  const answer = readFileSync(new URL('./fixtures/gecko-syrupusdg.json', import.meta.url), 'utf8').replaceAll('0xe1b0dc5a21b10f1634fbfbe9976fba2ee2e1c762', '0x00000000000000000000000000000000000c0143');
  const [[address, named] = assert.fail()] = readGeckoPools('42161', JSON.parse(answer));
  const [usdg, syrup] = [...named.symbols.keys()] as [string, string];
  assert.deepEqual([Math.round(named.tvlUsd), named.knownUsd], [958_767, 0]);
  const priceOf = (token: string) => (token === usdg ? 1 : undefined);
  const nameless = () => undefined;
  const held = new Map([[usdg, 654_847], [syrup, 325_600]]);
  const real = withAmounts('42161', { address, numbers: named, rate: 0.945 }, held, priceOf, nameless)!;
  assert.deepEqual([Math.round(real.tvlUsd), Math.round(real.knownUsd)], [999_397, 654_847]);
  assert.deepEqual([real.volumeUsd1d, real.createdAt, [...real.symbols.values()]], [named.volumeUsd1d, named.createdAt, ['USDG', 'syrupUSDG']]);
  // all of it in the coin nobody knows is no money, and where no node says the price of the pool nothing is known of it
  assert.deepEqual([withAmounts('42161', { address, numbers: named, rate: 0.945 }, new Map([[usdg, 0], [syrup, 900_000]]), priceOf, nameless)!.tvlUsd], [0]);
  assert.equal(withAmounts('42161', { address, numbers: named }, held, priceOf, nameless), named);
  // DexScreener says itself what lies where: its numbers stay as long as they are about right
  const { gecko: _gecko, ...screener } = { ...named, knownUsd: 600_000 };
  assert.equal(withAmounts('42161', { address, numbers: screener, rate: 0.945 }, held, priceOf, nameless), screener);
  assert.equal(withAmounts('42161', { address, rate: 0.945 }, held, priceOf, nameless)?.knownUsd, 654_847, 'niemand nennt Zahlen');
});

test('the price of a pool of Uniswap V4 in its slot0: in whole tokens, of the second for one of the first', () => {
  const slot0 = (price: number) => BigInt(Math.round(Math.sqrt(price) * 2 ** 48)) << 48n;
  // 2,000 USDC (6 decimals) for one ether (18): the raw price is 2,000 * 10^6 / 10^18
  assert.ok(Math.abs(rateIn(slot0(2_000e-12), [18, 6])! - 2_000) < 0.01);
  assert.ok(Math.abs(rateIn(slot0(2_000e-12) | (0xffffn << 160n), [18, 6])! - 2_000) < 0.01, 'dahinter stehen Tick und Gebühr');
  assert.equal(rateIn(0n, [18, 6]), undefined);
  assert.equal(rateIn(undefined, [18, 6]), undefined);
  assert.equal(rateIn(slot0(1), [18, undefined]), undefined);
});

test('the count of a chain: what is listed and why the rest is not', () => {
  const tally = new Tally();
  tally.listed('1');
  tally.listed('1');
  tally.out('1', 'Hook zu teuer', 9_000);
  for (const dollars of [1_000, 2_000]) tally.out('1', 'unbekannter Token', dollars);
  tally.out('10', 'unbekannter Token', 100_000);
  assert.deepEqual(tally.chain('1'), { listed: 2, out: [{ reason: 'unbekannter Token', count: 2, usd: 3_000 }, { reason: 'Hook zu teuer', count: 1, usd: 9_000 }] });
  assert.deepEqual(tally.reasons(), [{ reason: 'unbekannter Token', count: 3, usd: 103_000 }, { reason: 'Hook zu teuer', count: 1, usd: 9_000 }]);
  assert.deepEqual(tally.ids(), ['1', '10']);
});

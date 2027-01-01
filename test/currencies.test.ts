// Which coin stands for which currency: told by its address, never by its name, and never taken for a dollar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAINS } from '../src/chains.ts';
import { CURRENCIES, CURRENCY_CODES, currencyAt, currencyLabel, currencyNamed, currencyWords, isBrokenDollar, isCurrency, isDoubtfulDollar, isNoDollar } from '../src/currencies.ts';
import { BROKEN_DOLLARS, CURRENCY_TOKENS, UNPROVEN_DOLLARS } from '../src/currency-data.ts';
import { getAddress } from 'ethers';
import { type RateFeed, RATE_FEEDS, rateOf, readRates } from '../src/exchange-rates.ts';
import { famousName, fundWords, isDollarAt, isStranger, movesAsNamed, poolWords, trustedToken, watchedDollar } from '../src/fund-tokens.ts';
import { falseDollarText, falseDollars } from '../src/app/hook-fee-ui.ts';
import { partnersOn } from '../src/pool-factories.ts';
import { type FinderPool, assetOf, assetOfToken, classify, currenciesOf, currencyCounts, keepBest, rankPools, reclassify } from '../src/pools.ts';
import { PriceOracle, knownStables, knownTokens, listedDollar } from '../src/prices.ts';
import { listedTokens, searchListed } from '../src/token-list.ts';
import { TOKEN_LIST } from '../src/token-list-data.ts';
import { finderVaults } from '../src/vaults.ts';
import { buyableTokens, coinKind, searchBuyable } from '../src/buyable.ts';
import { SOLANA_CHAIN } from '../src/bots.ts';
import { type ByChain, keepEarlier } from '../scripts/waehrungen-stand.ts';

const ZCHF = '0xb58e61c3098d85632df34eecfb899a1ed80921cb';
const CHFAU = '0xbd4dfc058eb95b8de5ceaf39966a1a70f5556f78';
const EURC = '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const NOBODY = '0x1234567890123456789012345678901234567890';
/** By chain: the coins that lost their dollar, and those nobody answers for. */
const DOUBTFUL = Object.fromEntries(CHAINS.map(({ id }) => [id, [...(BROKEN_DOLLARS[id] ?? []), ...(UNPROVEN_DOLLARS[id] ?? [])]]));

test('the table of currencies: each has a name, each contract stands once, for one currency, on a chain of the app', () => {
  const chains = new Set([...CHAINS.map(({ id }) => id), 'solana']);
  const seen = new Map<string, string>();
  for (const [code, tokens] of Object.entries(CURRENCY_TOKENS)) {
    assert.ok(isCurrency(code) && code !== 'USD', `${code} hat keinen Namen`);
    assert.ok(CURRENCIES[code]!.name && CURRENCIES[code]!.sign);
    for (const [chainId, addresses] of Object.entries(tokens)) {
      assert.ok(chains.has(chainId), chainId);
      for (const address of addresses) {
        assert.match(address, chainId === 'solana' ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/ : /^0x[0-9a-f]{40}$/);
        assert.equal(seen.get(`${chainId}:${address}`), undefined, `${address} doppelt`);
        seen.set(`${chainId}:${address}`, code);
        assert.equal(currencyAt(chainId === 'solana' ? undefined : chainId, chainId === 'solana' ? address : address.toUpperCase().replace('0X', '0x')), code);
      }
    }
  }
  assert.ok(seen.size > 200, String(seen.size));
  assert.equal(currencyAt('8453', ZCHF), undefined, 'an der Adresse von Ethereum steht auf Base nichts');
  assert.equal(currencyAt(undefined, undefined), undefined);
  for (const code of ['EUR', 'CHF', 'GBP', 'JPY', 'AUD', 'CAD', 'BRL', 'MXN', 'SGD', 'IDR', 'TRY', 'ZAR', 'KRW']) assert.ok(CURRENCY_TOKENS[code], `${code} fehlt`);
});

test('no list calls a coin of another currency a dollar, nor one whose name speaks of a currency', () => {
  const names = /\b(eur|euro|chf|franc|franken|gbp|pound|sterling|jpy|yen|aud|australian|cad|canadian|sgd|singapore|hkd|cnh|cny|yuan|krw|brl|mxn|peso|lira|zar|rand|naira|rupiah|ringgit|hryvnia)\b/i;
  for (const [chainId, rows] of Object.entries(TOKEN_LIST)) {
    for (const [address, symbol, name, , kind] of rows) {
      const code = currencyAt(chainId, address);
      if (code) assert.equal(kind, 'stable', `${symbol} (${code}) auf ${chainId} ist ein Stablecoin`);
      else if (kind === 'stable') assert.ok(!names.test(`${symbol} ${name}`), `${symbol} „${name}“ auf ${chainId} (${address}) steht für eine Währung, die niemand einträgt`);
      if (kind === 'stable') assert.ok(!isDoubtfulDollar(chainId, address), `${symbol} auf ${chainId} ist keinen Dollar wert`);
    }
    for (const stable of knownStables(chainId)) assert.equal(currencyAt(chainId, stable), undefined, `${stable} zählt als 1 $`);
    // what a fund is looked for against, beside the chain's main coins (EURC on Base is one): dollars, no francs
    const main = new Set(knownTokens(chainId).map((token) => token.toLowerCase()));
    for (const partner of partnersOn(chainId)) assert.ok(main.has(partner) || !currencyAt(chainId, partner), `${partner} auf ${chainId}`);
  }
});

test('a coin counts as a dollar by its address: not one of another currency, none that lost it, none that only bears the name', () => {
  assert.ok(isDollarAt('1', USDC, 'USDC'));
  assert.ok(isDollarAt('8453', '0x04c0599ae5a44757c0af6f9ec3b93da8976c150a', 'weETH') === false);
  for (const [address, symbol] of [[ZCHF, 'ZCHF'], [EURC, 'EURC'], [CHFAU, 'CHFAU']] as const) assert.ok(!isDollarAt('1', address, symbol), symbol);
  // even if it called itself a dollar
  assert.ok(!isDollarAt('1', ZCHF, 'USDC'));
  assert.ok(!isDollarAt('1', NOBODY, 'USDC'));
  // nor for a name nobody guards: any coin can be called CASH, and deUSD and sUSD lost their dollar without being in a list
  for (const symbol of ['CASH', 'DEUSD', 'SUSD', 'USDX', 'BOLD']) assert.ok(!isDollarAt('1', NOBODY, symbol), symbol);
  // a dollar's name the list calls crypto is none either: what it is worth was looked at when the list was made
  for (const { id } of CHAINS) for (const token of listedTokens(id)) if (token.kind !== 'stable') assert.ok(!isDollarAt(id, token.address, token.symbol), `${token.symbol} auf ${id}`);
  // each main dollar of a chain is one, whether a list has it or not
  for (const { id } of CHAINS) for (const stable of knownStables(id)) assert.ok(isDollarAt(id, stable, 'USDC') && listedDollar(id, stable), `${stable} auf ${id}`);
  assert.equal(listedDollar('1', EURC), false, 'ein Stablecoin, aber kein Dollar');
  assert.equal(listedDollar('1', undefined), undefined);
  assert.equal(listedDollar('31337', NOBODY), undefined, 'von einer Test-Chain weiß keine Liste');
  assert.ok(isDollarAt('1', undefined, 'USDC'), 'ohne Adresse gilt der Name');
  assert.ok(isDollarAt(undefined, NOBODY, 'USDC'), 'eine Test-Chain hat ihren eigenen Dollar');
  // USDX on BNB Chain stood at 71 % of a dollar, and the shares FXS are called FRAX now
  const usdx = Object.entries(DOUBTFUL).flatMap(([chainId, tokens]) => tokens.map((token) => [chainId, token] as const));
  assert.ok(usdx.length > 20);
  for (const [chainId, token] of usdx) assert.ok(!isDollarAt(chainId, token, 'USDX'), `${token} auf ${chainId}`);
  assert.ok(isNoDollar('0x3432B6A60D23Ca0dFCa7761B7ab56459D9C964D0') && !isDollarAt('1', '0x3432B6A60D23Ca0dFCa7761B7ab56459D9C964D0', 'FRAX'));
  // a dollar only the list knows, by no famous name
  const quiet = listedTokens('1').find((token) => token.kind === 'stable' && !token.currency && !/^(USD|DAI|GHO|LUSD|FRAX|CRVUSD|PYUSD|BOLD)/i.test(token.symbol))!;
  assert.ok(isDollarAt('1', quiet.address, quiet.symbol), quiet.symbol);
});

test('two tables of coins that call themselves a dollar: those that cost less, and those nobody answers for', () => {
  const seen = new Set<string>();
  for (const table of [BROKEN_DOLLARS, UNPROVEN_DOLLARS]) {
    for (const [chainId, tokens] of Object.entries(table)) {
      assert.ok(CHAINS.some(({ id }) => id === chainId), chainId);
      for (const token of tokens) {
        assert.match(token, /^0x[0-9a-f]{40}$/);
        assert.ok(!seen.has(`${chainId}:${token}`), `${token} auf ${chainId} steht zweimal`);
        seen.add(`${chainId}:${token}`);
        const written = getAddress(token);
        assert.ok(isDoubtfulDollar(chainId, written) && isBrokenDollar(chainId, written) === (table === BROKEN_DOLLARS), `${token} auf ${chainId}`);
        assert.equal(currencyAt(chainId, token), undefined, `${token} auf ${chainId} steht für eine andere Währung`);
      }
    }
  }
  assert.ok(isBrokenDollar('56', '0x69633DE1d26d6FbE7cf47b96bc12c410d50618D8'), 'USDX: verlor im November 2025 seinen Dollar');
  assert.ok(isDoubtfulDollar('8453', '0x3d66e6fe9a3cf698db5af3d70830b299c9235151') && !isBrokenDollar('8453', '0x3d66e6fe9a3cf698db5af3d70830b299c9235151'), 'USAD steht bei 1 $, nur bürgt niemand für ihn');
  assert.ok(!isDoubtfulDollar('1', '0x0d86883faf4ffd7aeb116390af37746f45b6f378'), 'USD3 ist verzinst, an ihm ist nichts zweifelhaft');
  assert.ok(!isDoubtfulDollar(undefined, USDC) && !isDoubtfulDollar('1', undefined) && !isDoubtfulDollar('1', USDC));
});

test('before money goes into it the app says of a coin that it is no dollar, whatever it calls itself', () => {
  const [USDX, USDT, USAD] = ['0x69633dE1d26d6FbE7cf47b96bc12c410d50618D8', '0x55d398326f99059fF775485246999027B3197955', '0x3d66E6fE9a3cF698DB5AF3D70830B299c9235151'];
  const [lost, never] = [falseDollars('56', [USDT, USDX], ['USDT', 'USDX']), falseDollars('8453', [USAD], ['USAD'])];
  assert.deepEqual([lost, never], [[{ symbol: 'USDX', broken: true }], [{ symbol: 'USAD', broken: false }]]);
  assert.deepEqual([falseDollars('1', [USDX], ['USDX']), falseDollars('1', [USDC, ZCHF, WETH], ['USDC', 'ZCHF', 'WETH'])], [[], []], 'nur an seiner Adresse, auf seiner Chain');
  assert.deepEqual(falseDollars('56', [USDX], []).map(falseDollarText), ['Einer der Token hat seinen Dollarwert verloren und ist weniger wert, als der Name sagt.']);
  assert.equal(falseDollarText(never[0]!), 'USAD nennt sich Dollar, aber niemand Bekanntes steht dafür ein: Der Coin kann wertlos sein.');
});

test('the stablecoin watch: a coin the lists call a dollar, or did, at once; one that only calls itself so from when it was seen at one', () => {
  assert.equal(watchedDollar('1', USDC, 'USDC'), 'sure');
  for (const [chainId, tokens] of Object.entries(BROKEN_DOLLARS)) for (const token of tokens) assert.equal(watchedDollar(chainId, getAddress(token), 'ABCD'), 'sure', `${token} auf ${chainId}`);
  for (const [chainId, tokens] of Object.entries(UNPROVEN_DOLLARS)) for (const token of tokens) assert.equal(watchedDollar(chainId, getAddress(token), 'ABCD'), 'named', `${token} auf ${chainId}`);
  assert.equal(watchedDollar('1', NOBODY, 'CASH'), 'named', 'in keiner Liste');
  assert.equal(watchedDollar(undefined, NOBODY, 'USDC'), 'sure', 'Test-Chain: der Name zählt');
  // an imitator, the renamed shares FRAX, a coin of another currency whatever it calls itself, and no dollar at all
  assert.equal(watchedDollar('1', NOBODY, 'USDC'), undefined);
  assert.equal(watchedDollar('1', listedTokens('1').find((token) => token.symbol === 'FRAX' && token.kind === 'crypto')!.address, 'FRAX'), undefined);
  assert.equal(watchedDollar('1', ZCHF, 'CASH'), undefined);
  assert.equal(watchedDollar('1', WETH, 'WETH'), undefined);
});

test('no coin that lost its dollar, stands for another currency or only bears the name is ever the measure of other prices', () => {
  for (const { id } of CHAINS) {
    const oracle = () => new PriceOracle({} as never, undefined, BigInt(id));
    const own = oracle().stableAddresses().length;
    const wrong = [...DOUBTFUL[id]!, ...Object.values(CURRENCY_TOKENS).flatMap((chains) => chains[id] ?? []), ...(TOKEN_LIST[id]?.length ? [NOBODY] : [])];
    // whatever dollar's name it takes
    for (const symbol of ['USDC', 'FRAX', 'DAI', 'USD1']) {
      const asked = oracle();
      asked.learn(wrong.map((address) => ({ address: getAddress(address), symbol, decimals: 18 })));
      assert.equal(asked.stableAddresses().length, own, `${symbol} auf ${id}`);
    }
  }
  const frax = getAddress('0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0');
  const ethereum = new PriceOracle({} as never, undefined, 1n);
  ethereum.learn([{ address: frax, symbol: 'FRAX', decimals: 18 }]);
  assert.ok(!ethereum.stableAddresses().includes(frax), 'FRAX stand auf Ethereum als 1 $ da und kostete 0,24');
  // a chain of the tests has a dollar no list knows
  const test = new PriceOracle({} as never, undefined, 31337n);
  test.learn([{ address: getAddress(NOBODY), symbol: 'USDC', decimals: 6 }]);
  assert.deepEqual(test.stableAddresses(), [getAddress(NOBODY)]);
});

test('a price moves as the name says only where the name is true: the range a bot chooses hangs on it', () => {
  assert.ok(movesAsNamed('1', USDC, 'USDC') && movesAsNamed('1', WETH, 'WETH') && movesAsNamed('1', EURC, 'EURC'));
  assert.ok(!movesAsNamed('1', NOBODY, 'WETH') && !movesAsNamed('1', NOBODY, 'EURC'), 'ein Nachahmer');
  assert.ok(!movesAsNamed('1', '0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0', 'FRAX'), 'die umbenannten Anteile FXS schwanken wie ein Coin, nicht wie ein Dollar');
  assert.ok(movesAsNamed('1', NOBODY, 'XYZ'), 'wer keinen bekannten Namen trägt, täuscht auch keinen vor');
});

test('pools of stablecoins are in the currencies of their coins', () => {
  assert.deepEqual(classify('ZCHF-USDC', '1', [ZCHF, USDC]), { categories: ['stable'], kind: 'CHF/USD' });
  assert.deepEqual(classify('EURC-CHFAU', '1', [EURC, CHFAU]), { categories: ['stable'], kind: 'EUR/CHF' });
  // against a coin of crypto the currency is named, a dollar stays "Stable"
  assert.deepEqual(classify('WETH-ZCHF', '1', [WETH, ZCHF]), { categories: ['crypto'], kind: 'ETH/CHF' });
  assert.deepEqual(classify('WETH-USDC', '1', [WETH, USDC]), { categories: ['crypto'], kind: 'ETH/Stable' });
  // a name alone is no franc: neither at an address nobody knows nor at one of something else
  assert.deepEqual(classify('ZCHF-USDC', '1', [NOBODY, USDC]), { categories: ['crypto'], kind: 'Stable/Andere' });
  assert.deepEqual(classify('XYZ-USDC', '1', [ZCHF, USDC]), { categories: ['stable'], kind: 'CHF/USD' }, 'und umgekehrt zählt die Adresse, nicht der Name');
  // without addresses the name is all there is
  assert.deepEqual(classify('ZCHF-USDC'), { categories: ['stable'], kind: 'CHF/USD' });
  assert.deepEqual(classify('EURC-USDC'), { categories: ['stable'], kind: 'EUR/USD' });
  // (Unit's Solana stood among the dollars until 2.3.2)
  assert.equal(assetOf('USOL'), 'other');
  assert.equal(assetOfToken('8453', NOBODY, 'EURC'), 'other');
  // a dollar by its address too: any coin can be called USDM, and what lost its dollar keeps its name
  for (const symbol of ['USDC', 'USDM', 'CASH', 'SUSDE']) assert.equal(assetOfToken('1', NOBODY, symbol), 'other', symbol);
  for (const [chainId, tokens] of Object.entries(DOUBTFUL)) for (const token of tokens) assert.equal(assetOfToken(chainId, token, 'USDX'), 'other', token);
  for (const { id } of CHAINS) for (const stable of knownStables(id)) assert.equal(assetOfToken(id, stable, 'USDC'), 'USD', `${stable} auf ${id}`);
  assert.equal(assetOfToken('31337', NOBODY, 'USDC'), 'USD', 'eine Test-Chain hat keine Liste');
  // Solana: by the mint
  const eurc = CURRENCY_TOKENS.EUR!.solana!.find((mint) => mint.startsWith('Hzwqb'))!;
  assert.equal(assetOfToken(undefined, eurc, 'EURC'), 'EUR');
  assert.equal(assetOfToken(undefined, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'USDC'), 'USD');
  assert.equal(assetOfToken(undefined, 'So11111111111111111111111111111111111111112', 'ZCHF'), 'other', 'ein Name an fremder Adresse');
});

const pool = (id: string, pair: string, tokens: string[], more: Partial<FinderPool> = {}): FinderPool => {
  const { categories, kind } = classify(pair, '1', tokens)!;
  return { id, chain: 'Ethereum', chainId: '1', project: 'uniswap-v3', dex: 'Uniswap V3', bot: 'uniswap-v3', pair: pair.replace('-', '/'), tokens, categories, kind, tvlUsd: 50_000, apy: 10, url: '', ...more } as FinderPool;
};

test('the finder: by currency, counted, and found by the words for it', async () => {
  const pools = [
    pool('chf', 'ZCHF-USDC', [ZCHF, USDC]),
    pool('chf-eur', 'EURC-CHFAU', [EURC, CHFAU]),
    pool('eur', 'EURC-USDC', [EURC, USDC]),
    pool('usd', 'USDC-USDT', [USDC, '0xdac17f958d2ee523a2206206994597c13d831ec7']),
    pool('eth', 'WETH-ZCHF', [WETH, ZCHF]),
  ];
  assert.deepEqual(currenciesOf(pools[1]!), ['EUR', 'CHF']);
  assert.deepEqual(currenciesOf(pools[4]!), [], 'kein Pool aus Stablecoins');
  assert.deepEqual([...currencyCounts(pools)], [['USD', 1], ['EUR', 2], ['CHF', 2]], 'Dollar nur, wo beide Seiten Dollar sind');
  const found = (filter: object) => rankPools(pools, { group: 'all', wordsOf: (entry) => poolWords(entry.chainId, entry.tokens), ...filter }).map(({ id }) => id).sort();
  assert.deepEqual(found({ group: 'stable', currency: 'CHF' }), ['chf', 'chf-eur']);
  assert.deepEqual(found({ group: 'stable', currency: 'USD' }), ['usd']);
  assert.deepEqual(found({ query: 'franken' }), ['chf', 'chf-eur', 'eth']);
  assert.deepEqual(found({ query: 'schweizer franken' }), ['chf', 'chf-eur', 'eth']);
  assert.deepEqual(found({ query: 'chf usdc' }), ['chf']);
  assert.deepEqual(found({ query: 'fremdwährung' }), ['chf', 'chf-eur', 'eth', 'eur']);
  assert.deepEqual(found({ query: 'euro' }), ['chf-eur', 'eur']);
  assert.deepEqual(found({ query: 'yen' }), []);
  assert.equal(fundWords('1', [ZCHF]), '', 'ein Franken ist kein Fonds');
  // few of them are the best of any order: they are kept for the next start all the same
  const many = Array.from({ length: 30 }, (_, i) => pool(`d${i}`, 'USDC-USDT', [USDC, '0xdac17f958d2ee523a2206206994597c13d831ec7'], { tvlUsd: 1e6 + i, apy: 50 + i }));
  assert.ok((await keepBest([...many, ...pools], 3)).some(({ id }) => id === 'chf'));
  // a pool kept by an older version gets its currency when it is read again
  assert.equal(reclassify({ ...pools[0]!, categories: ['crypto'], kind: 'Stable/Andere' }).kind, 'CHF/USD');
});

test('a coin of a currency is known to the app, and one that only bears its name is a stranger', () => {
  assert.ok(trustedToken('1', CHFAU));
  assert.ok(famousName('EURC') && famousName('ZCHF') && famousName('EURØP'));
  assert.ok(isStranger('8453', NOBODY, 'EURC'));
  assert.ok(!isStranger('1', EURC, 'EURC'));
  assert.equal(currencyNamed('CNH₮'), 'CNY');
  assert.equal(currencyNamed('USDC'), undefined);
  assert.equal(currencyLabel('CHF'), 'Franken (CHF)');
  assert.ok(CURRENCY_CODES.indexOf('USD') === 0 && !/fremd/.test(currencyWords('USD')) && /fremdwährung/.test(currencyWords('CHF')));
});

test('the choice of tokens and the savings plan: francs and yen by their name, no dollar to buy', () => {
  const listed = listedTokens('1');
  assert.ok(searchListed(listed, 'franken').some(({ symbol }) => symbol === 'ZCHF'));
  assert.ok(searchListed(listed, 'franken').every(({ currency }) => currency === 'CHF' || currency === undefined));
  assert.ok(searchListed(listed, 'yen').every(({ currency, name }) => currency === 'JPY' || /yen/i.test(name)));
  const buyable = buyableTokens('1');
  const zchf = searchBuyable(buyable, 'franken', 'currency');
  assert.ok(zchf.some(({ symbol }) => symbol === 'ZCHF'), 'Franken lassen sich besparen');
  assert.ok(buyable.every(({ address, kind }) => (kind === 'currency') === Boolean(currencyAt('1', address))));
  for (const { id } of CHAINS) for (const { address, symbol } of buyableTokens(id)) assert.ok(!isDollarAt(id, address, symbol) && !isDoubtfulDollar(id, address), `${symbol} auf ${id}: ein Dollar als Kauf`);
  const mint = CURRENCY_TOKENS.EUR!.solana![0]!;
  assert.equal(coinKind(SOLANA_CHAIN, mint).kind, 'currency');
  assert.equal(coinKind('1', WETH).kind, 'crypto');
});

test('a vault for francs or euros stands among the stablecoins, by the contract it takes', () => {
  const entry = (patch: object) => ({ pool: 'v', chain: 'Ethereum', project: 'aave-v3', symbol: 'ZCHF', tvlUsd: 5e6, apy: 5, apyBase: 5, exposure: 'single', stablecoin: false, underlyingTokens: [ZCHF], count: 90, ...patch });
  const [vault] = finderVaults([entry({})] as never);
  assert.equal(vault?.group, 'stable');
  const [other] = finderVaults([entry({ underlyingTokens: [NOBODY] })] as never);
  assert.equal(other?.group, 'other', 'nur der Name');
  // a dollar that lost its dollar is none, though DefiLlama still calls it stable
  for (const token of DOUBTFUL['1']!) assert.equal(finderVaults([entry({ symbol: 'USDX', stablecoin: true, underlyingTokens: [token] })] as never)[0]?.group, 'other', token);
  assert.equal(finderVaults([entry({ symbol: 'USDC', stablecoin: true, underlyingTokens: [USDC] })] as never)[0]?.group, 'stable');
});

test('what a franc is worth comes from the chain; an old or senseless answer says nothing', async () => {
  const now = Date.UTC(2026, 11, 30, 12);
  const answer = (usd: number, at: number) => `0x${[1n, BigInt(Math.round(usd * 1e8)), BigInt(Math.floor(at / 1000)), BigInt(Math.floor(at / 1000)), 1n].map((value) => value.toString(16).padStart(64, '0')).join('')}`;
  assert.deepEqual(rateOf(answer(1.1514, now - 60_000), now), { usd: 1.1514, at: now - 60_000 });
  assert.equal(rateOf(answer(1.1514, now - 6 * 86_400_000), now), undefined, 'eine Woche alt');
  assert.equal(rateOf(answer(0, now), now), undefined);
  assert.equal(rateOf('0x', now), undefined);
  const asked: RateFeed[] = [];
  const rates = await readRates(async (feed) => {
    asked.push(feed);
    if (feed.address === RATE_FEEDS.EUR!.address) throw new Error('still');
    return answer(1.15, Date.now());
  }, ['EUR', 'CHF']);
  assert.deepEqual([[...rates.keys()], asked.length], [['CHF'], 2], 'eine stumme Antwort nimmt den anderen nichts');
});

test('a new run of the lists keeps what the last one found, unless it looked and found otherwise', () => {
  const now: ByChain = new Map([['1', new Set(['0xa'])]]);
  assert.deepEqual(keepEarlier(now, { '1': ['0xa', '0xb', '0xc'], '56': ['0xb'], solana: ['Mint'] }, new Set(['1:0xc', '56:0xa'])), ['1:0xb', '56:0xb', 'solana:Mint']);
  assert.deepEqual([...now].map(([chainId, tokens]) => [chainId, ...tokens]), [['1', '0xa', '0xb'], ['56', '0xb'], ['solana', 'Mint']]);
});

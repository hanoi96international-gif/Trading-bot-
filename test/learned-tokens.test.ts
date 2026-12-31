import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { assetsOf } from '../src/buyable.ts';
import { coinbaseTokenAddress } from '../src/coinbase-tokens.ts';
import { CHAINS } from '../src/chains.ts';
import { listedToken } from '../src/token-list.ts';
import { fundAddresses, strangers, trustedToken } from '../src/fund-tokens.ts';
import { knownTokens } from '../src/prices.ts';
import { type LearnedToken, learnTokens, learnedTokens } from '../src/learned-tokens.ts';
import { packDirectory, readDirectory } from '../src/pool-directory.ts';
import { PoolListing } from '../src/app/pool-listing.ts';
import { StockMarket } from '../src/app/stock-market.ts';
import type { AppPlatform } from '../src/app/device.ts';
import { classify } from '../src/pools.ts';
import { RWA_SOLANA, RWA_TOKENS, onlyLearned, rwaTokenAt, rwaTokenOnSolana } from '../src/rwa.ts';
import { solanaStock, stockTokenAt, stockTokens } from '../src/stock-tokens.ts';
import { assetOf, newTokens } from '../scripts/neue-token.ts';
import { issuerOfCoin, shortName } from '../scripts/rwa-namen.mjs';

const STOCK = `0x${'a1'.repeat(20)}`;
const FUND = `0x${'b2'.repeat(20)}`;
const SPY_THERE = `0x${'c3'.repeat(20)}`;
const MINT = 'HooDYv5RewLRiMLnEVq3VJqdqxhuE6c5eYvqejMC3e9B';
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

const stock: LearnedToken = { chainId: '8453', address: STOCK, symbol: 'ZZZQx', name: 'Neue Firma', issuer: 'xstocks', fund: false, liquidityUsd: 8_000 };
const fund: LearnedToken = { chainId: '56', address: FUND, symbol: 'ZZZFon', name: 'Neuer Fonds 3x', issuer: 'ondo', fund: true, leverage: 3, liquidityUsd: 5_000 };

afterEach(() => void learnTokens([]));

test('a new stock and a new fund are known everywhere at once, and gone again without the directory', () => {
  const before = [RWA_TOKENS.length, stockTokens().length, fundAddresses().size];
  assert.equal(stockTokenAt('8453', STOCK), undefined);
  assert.equal(trustedToken('8453', STOCK), false);
  assert.equal(learnTokens([stock, fund]), true);
  assert.equal(learnTokens([stock, fund]), false, 'dasselbe noch einmal ändert nichts');
  assert.deepEqual([RWA_TOKENS.length, stockTokens().length, fundAddresses().size], [before[0]! + 1, before[1]! + 1, before[2]! + 2]);
  assert.deepEqual([stockTokenAt('8453', STOCK)?.ticker, stockTokenAt('8453', STOCK)?.issuer], ['ZZZQ', 'xstocks']);
  const entry = rwaTokenAt('56', FUND)!;
  assert.deepEqual([entry.ticker, entry.leverage, entry.issuer, entry.kind], ['ZZZF', 3, 'ondo', 'other']);
  assert.equal(trustedToken('8453', STOCK), true);
  // the finder puts their pools where the others of the kind are
  assert.equal(classify('USDC-ZZZQx', '8453', [USDC, STOCK])?.categories.includes('stock'), true);
  assert.equal(classify('USDT-ZZZFon', '56', [`0x${'d4'.repeat(20)}`, FUND])?.categories.includes('etf'), true);
  learnTokens([]);
  assert.deepEqual([RWA_TOKENS.length, stockTokens().length, fundAddresses().size], before);
  assert.equal(rwaTokenAt('56', FUND), undefined);
});

test('a fund the catalog has gets one chain more, not a second entry', () => {
  const spy = RWA_TOKENS.find((token) => token.issuer === 'ondo' && token.ticker === 'SPY')!;
  const [count, chains] = [RWA_TOKENS.length, spy.chains.length];
  learnTokens([{ chainId: '4663', address: SPY_THERE, symbol: 'SPYon', name: 'SPDR S&P 500 ETF', issuer: 'ondo', fund: true, liquidityUsd: 9_000 }]);
  assert.equal(RWA_TOKENS.length, count);
  const now = rwaTokenAt('4663', SPY_THERE)!;
  assert.deepEqual([now.id, now.chains.length], [spy.id, chains + 1]);
  assert.equal(now.chains.find((chain) => chain.address === SPY_THERE)?.learned, true);
  assert.equal(onlyLearned(now), false, 'auf den anderen Chains kaufen ihn die Bots wie bisher');
});

test('no bot buys what only the directory names', () => {
  const choices = assetsOf().length;
  learnTokens([stock, fund, { chainId: '4663', address: SPY_THERE, symbol: 'SPYon', name: 'SPDR S&P 500 ETF', issuer: 'ondo', fund: true, liquidityUsd: 9_000 }]);
  const now = assetsOf();
  assert.equal(now.length, choices);
  assert.equal(now.some((token) => token.chains.some((chain) => [STOCK, FUND, SPY_THERE].includes(chain.address))), false);
  assert.equal(onlyLearned(stockTokenAt('8453', STOCK)!), true);
});

test('Coinbase\'s tokens prove themselves by their address: the bots buy them as before, an address made up is refused', () => {
  const address = coinbaseTokenAddress(1_234);
  const token: LearnedToken = { chainId: '8453', address, symbol: 'ZZZCc', name: 'Neu bei Coinbase', issuer: 'coinbase', fund: false, liquidityUsd: 8_000 };
  // the app found it by itself before: it is not in the list twice
  const market = new StockMarket({ storage: { get: () => JSON.stringify({ updatedAt: Date.now(), live: [], found: [[address, 'ZZZCc', 'Neu bei Coinbase', 8_000]] }), set: () => undefined }, request: undefined } as never, () => undefined);
  assert.equal(market.state().found.length, 1);
  learnTokens([token]);
  assert.equal(market.state().found.length, 0);
  assert.equal(stockTokenAt('8453', address)?.chains[0]?.learned, undefined);
  assert.equal(assetsOf(market.state().found).filter((entry) => entry.chains.some((chain) => chain.address === address)).length, 1);
  const file = (tokens: LearnedToken[]) => readDirectory(JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [], solana: [], tokens }))));
  assert.deepEqual(file([token]).tokens, [token]);
  assert.deepEqual(file([{ ...token, address: STOCK }]).tokens, []);
});

test('a new stock on Solana', () => {
  learnTokens([{ chainId: RWA_SOLANA, address: MINT, symbol: 'ZZHOOD', name: 'Neu auf Solana', issuer: 'backpack', fund: false, liquidityUsd: 13_000 }]);
  assert.equal(solanaStock(MINT)?.[1], 'ZZHOOD');
  assert.equal(rwaTokenOnSolana(MINT), undefined);
  assert.equal(stockTokens().find((token) => token.solana?.address === MINT)?.solana?.learned, true);
});

test('directory: what stands in the file about a token is checked before it counts', () => {
  const whole = JSON.parse(JSON.stringify(packDirectory({ at: 1, pools: [], others: [], solana: [], tokens: [stock, fund] })));
  assert.deepEqual(readDirectory(whole).tokens, [fund, stock], 'nach Chain und Adresse geordnet');
  const row = whole.n[1] as unknown[];
  const broken: [string, unknown[]][] = [
    ['fremder Emittent', [...row.slice(0, 4), 'other', ...row.slice(5)]],
    ['unbekannter Emittent', [...row.slice(0, 4), 'irgendwer', ...row.slice(5)]],
    ['Emittent aus dem Prototyp', [...row.slice(0, 4), 'toString', ...row.slice(5)]],
    ['unbekannte Chain', ['31337', ...row.slice(1)]],
    ['keine Adresse', [row[0], '0x12', ...row.slice(2)]],
    ['Text mit Steuerzeichen', [...row.slice(0, 3), 'Neue\u202eFirma', ...row.slice(4)]],
    ['zu langer Name', [...row.slice(0, 3), 'x'.repeat(500), ...row.slice(4)]],
    ['Hebel 900', [...row.slice(0, 7), 900]],
    ['negative Liquidität', [...row.slice(0, 6), -1]],
  ];
  for (const [what, entry] of broken) assert.deepEqual(readDirectory({ ...whole, n: [entry] }).tokens, [], what);
  assert.deepEqual(readDirectory({ ...whole, n: 'nichts' }).tokens, []);
  const { n: _n, ...older } = whole;
  assert.deepEqual(readDirectory(older).tokens, [], 'ein Verzeichnis ohne neue Token');
});

test('listing: the app learns the tokens with the directory and still knows them after a start without a network', async () => {
  const kept = new Map<string, string>();
  const platformOf = (answer: () => { status: number; body: string }) =>
    ({
      storage: { get: (key: string) => kept.get(key), set: (key: string, value: string) => void kept.set(key, value), remove: (key: string) => void kept.delete(key) },
      request: async () => answer(),
    }) as unknown as AppPlatform;
  const listing = new PoolListing(platformOf(() => ({ status: 200, body: JSON.stringify(packDirectory({ at: Date.now(), pools: [], others: [], solana: [], tokens: [stock] })) })));
  assert.deepEqual(learnedTokens(), []);
  await listing.refresh();
  assert.deepEqual(learnedTokens(), [stock]);
  learnTokens([]);
  new PoolListing(platformOf(() => ({ status: 503, body: '' })));
  assert.deepEqual(learnedTokens(), [stock]);
  // a broken store holds nothing up
  learnTokens([]);
  kept.set([...kept.keys()][0]!, '{"kaputt');
  new PoolListing(platformOf(() => ({ status: 503, body: '' })));
  assert.deepEqual(learnedTokens(), []);
});

test('whose token it is: by the name CoinGecko gives it and the form of its symbol', () => {
  const cases: [string, string, string | undefined][] = [
    ['CRCLON', 'Circle Internet Group (Ondo Tokenized Stock)', 'ondo'],
    ['SPCXX', 'SpaceX xStock', 'xstocks'],
    ['CSCO', 'Cisco Systems, Inc. • Robinhood Token', 'robinhood'],
    ['MEITUANB', 'Meituan (bStocks Tokenized Stock)', 'bstocks'],
    ['AMCC', 'AMC Entertainment (Coinbase Tokenized Stock)', 'coinbase'],
    ['AWDH', 'Western Digital aStock', 'anchored'],
    ['SKHYNIXS', 'SK Hynix (Stove Tokenized Stock)', 'stove'],
    ['HOOD', 'Robinhood (Backpack Securities)', 'backpack'],
    ['BSPYX', 'Backed SPDR S&P 500', 'backed'],
    // coins that only play with such a name, and shares that move only between checked wallets
    ['BBB', 'Backed By Belief', undefined],
    ['ONDO', 'Ondo', undefined],
    ['AAPL', 'Apple (Securitize Tokenized Stock)', undefined],
    ['HOODIE', 'Robinhood Inu', undefined],
  ];
  for (const [symbol, name, issuer] of cases) assert.equal(issuerOfCoin({ symbol, name }), issuer, name);
  assert.equal(shortName('Cisco Systems, Inc. • Robinhood Token'), 'Cisco Systems, Inc.');
  assert.equal(shortName('NVIDIA (Robinhood Tokenized Stock)'), 'NVIDIA');
});

test('a token of an issuer as the directory names it', () => {
  assert.deepEqual(assetOf('56', FUND.toUpperCase().replace('0X', '0x'), 'SOXSON', 'Direxion Daily Semiconductor Bear 3X Shares (Ondo Tokenized ETF)', 'ondo'), {
    chainId: '56', address: FUND, symbol: 'SOXSON', name: 'Direxion Daily Semiconductor Bear 3X Shares', issuer: 'ondo', fund: true, leverage: -3, liquidityUsd: 0,
  });
  assert.deepEqual([assetOf('8453', STOCK, 'BACc', 'Bank of America (Coinbase Tokenized Stock)', 'coinbase')].map(({ name, fund: isFund, leverage }) => [name, isFund, leverage]), [['Bank of America', false, undefined]]);
  // whatever the name says: the ticker is a fund's
  assert.equal(assetOf('1', FUND, 'SPYx', 'SP500 xStock', 'xstocks').fund, true);
});

test('the main coins of every chain are known by their address, listed or not', () => {
  const unknown = CHAINS.flatMap(({ id }) => knownTokens(id).filter((token) => !trustedToken(id, token)).map((token) => `${id}:${token}`));
  assert.deepEqual(unknown, []);
  assert.equal(trustedToken('56', '0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9d'), false, 'eine andere Adresse mit demselben Namen nicht');
});

test('ein fremder Token mit bekanntem Namen fällt auf, ein echter nicht (30.12.2026)', () => {
  const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  // Uniswap V3 on Ethereum lists this pool as USDC/WETH: a joke with a trillion pieces
  const JOKE = '0x9abc68b33961268a3ea4116214d7039226de01e1';
  assert.deepEqual(strangers('1', [USDC, WETH], ['USDC', 'WETH']), []);
  assert.deepEqual(strangers('1', [JOKE, WETH], ['USDC', 'WETH']), [0]);
  // the sources do not keep the order of the addresses
  assert.deepEqual(strangers('1', [WETH, JOKE], ['USDC', 'WETH']), [0]);
  assert.deepEqual(strangers('1', [USDC, JOKE], ['USDT', 'USDC']), [0], 'der echte USDC bleibt der echte');
  // an unknown token with a name of its own is no imitation
  assert.deepEqual(strangers('1', [JOKE, WETH], ['GRIN', 'WETH']), []);
  assert.deepEqual(strangers('1', [JOKE, WETH], ['GRIN', 'ETH', 'WETH']), [], 'Namen und Token passen nicht zusammen');
  // ETH itself has no address; the lists call WETH ETH and USDT0 USDT
  assert.deepEqual(strangers('1', ['0x0000000000000000000000000000000000000000', USDC], ['ETH', 'USDC']), []);
  assert.deepEqual(strangers('1', [JOKE, WETH], ['ETH', 'GRIN']), []);
  const USDT0 = '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9';
  assert.equal(listedToken('42161', USDT0)?.symbol, 'USDT0');
  assert.deepEqual(strangers('42161', [JOKE, USDT0], ['USDT', 'GRIN']), []);
  // two on Base that are worth nothing, and Binance's own UNI, which CoinGecko does not name
  const WETH_BASE = '0x4200000000000000000000000000000000000006';
  assert.deepEqual(strangers('8453', ['0x60bc28525602c813c835fa708668ec8bdbbf7a53', WETH_BASE], ['USDT', 'WETH']), [0]);
  assert.deepEqual(strangers('8453', [WETH_BASE, '0x2150ffa1b3a5c9c9fa6ff6ef1c7b68dd8d67716b'], ['WETH', 'XRP']), [1]);
  assert.deepEqual(strangers('56', ['0xbf5140a22578168fd562dccf235e5d43a02ce9b1', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c'], ['UNI', 'WBNB']), []);
  assert.deepEqual(strangers('137', ['0x553d3d295e0f695b9228246232edf400ed3560b5', '0x7ceb23fd6bc0add59e62ac25578270cff1b9f619'], ['PAXG', 'WETH']), []);
});

test('Verzeichnis, neue Token: Was ein Dienst nicht beantwortet, fragt er am Ende noch einmal; was dann fehlt, steht mit Grund im Protokoll', async (t) => {
  const [one, two] = [`0x${'c1'.repeat(20)}`, `0x${'c2'.repeat(20)}`];
  const list = [
    ...Array.from({ length: 5_001 }, (_, at) => ({ id: `coin-${at}`, symbol: 'x', name: 'Coin', platforms: {} })),
    { id: 'one-xstock', symbol: 'onex', name: 'One xStock', platforms: { 'x-layer': one } },
    { id: 'two-xstock', symbol: 'twox', name: 'Two xStock', platforms: { base: two } },
  ];
  t.mock.method(globalThis, 'fetch', async (url: unknown) => (String(url).includes('coins/list') ? Response.json(list) : Response.json({ error: { message: 'no' } }, { status: 400 })));
  // (the other lists wait between their tries)
  t.mock.method(globalThis, 'setTimeout', ((work: () => void) => setImmediate(work)) as never);
  const run = async (geckoFails: number, screenerFails: number) => {
    const said: string[] = [];
    const asked = { gecko: 0, screener: 0 };
    const tokens = await newTokens(
      {
        gecko: async (url) => {
          if (asked.gecko++ < geckoFails) throw new Error(`HTTP 429: ${url}`);
          return { data: [{ attributes: { address: one, symbol: 'ONEx', total_reserve_in_usd: '5000' } }] };
        },
        screener: async (url) => {
          if (!url.includes('/tokens/v1/')) return { pairs: [] };
          return asked.screener++ < screenerFails ? undefined : [];
        },
        node: () => ({ call: async () => Promise.reject(new Error('no node')) }) as never,
        each: async (entries, _atOnce, work) => {
          for (const entry of entries) await work(entry);
        },
        say: (...text) => void said.push(text.join(' ')),
      },
      0,
    );
    return { tokens: tokens.map(({ chainId, address, liquidityUsd }) => [chainId, address, liquidityUsd]), said: said.join('\n'), asked };
  };
  const found = [['196', one, 5000]];
  const calm = await run(0, 0);
  assert.deepEqual([calm.tokens, calm.asked], [found, { gecko: 1, screener: 1 }]);
  assert.match(calm.said, /, 0 noch einmal gefragt, 0 ohne Antwort$/);
  const again = await run(1, 1);
  assert.deepEqual([again.tokens, again.asked], [found, { gecko: 2, screener: 2 }]);
  assert.match(again.said, /, 2 noch einmal gefragt, 0 ohne Antwort$/);
  const silent = await run(9, 9);
  assert.deepEqual(silent.tokens, []);
  assert.match(silent.said, /, 2 noch einmal gefragt, 2 ohne Antwort: DexScreener, 1 Token auf 8453 \(keine brauchbare Antwort\); GeckoTerminal, 1 Token auf 196 ab ONEX \(HTTP 429\)$/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { symbolOn } from '../src/buyable.ts';
import { finderPools } from '../src/pools.ts';
import type { YieldPool } from '../src/pools.ts';
import { geckoNetwork } from '../src/gecko-networks.ts';
import { RWA_ISSUERS, RWA_TOKENS, inRwaGroup, rankRwa, rwaLogoUrl, rwaTokenAt } from '../src/rwa.ts';
import { SOLANA_STOCKS } from '../src/solana-list-data.ts';
import { assetLogoUrl, foundCoinbaseToken, solanaStock, stockName, stockTicker, stockTokenAt, stockTokens } from '../src/stock-tokens.ts';

const NVDA_ROBINHOOD = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const NVDAC = '0xb20000000000000000000078ee7ce2fe4908108c';

test('the ticker behind an issuer\'s symbol', () => {
  const cases: Array<[symbol: string, issuer: string, ticker: string]> = [
    ['NVDAon', 'ondo', 'NVDA'],
    ['NVDAx', 'xstocks', 'NVDA'],
    ['wNVDAx', 'xstocks', 'NVDA'],
    ['WMTx', 'xstocks', 'WMT'],
    ['NVDAB', 'bstocks', 'NVDA'],
    ['BABAB', 'bstocks', 'BABA'],
    ['NVDAc', 'coinbase', 'NVDA'],
    ['rAAPL', 'reality', 'AAPL'],
    ['wtCOIN', 'st0x', 'COIN'],
    ['EQNVDA', 'eqx', 'NVDA'],
    ['tOpenAI', 'tessera', 'OPENAI'],
    ['NVDA', 'robinhood', 'NVDA'],
    [' MU ', 'backpack', 'MU'],
  ];
  for (const [symbol, issuer, ticker] of cases) assert.equal(stockTicker(symbol, issuer), ticker, `${symbol} von ${issuer}`);
});

test('the tokenized stocks: one entry per issuer and company, with all of its chains', () => {
  const tokens = stockTokens();
  assert.ok(tokens.length > 200);
  const ids = new Set<string>();
  const places = new Set<string>();
  for (const token of tokens) {
    assert.ok(!ids.has(token.id), `${token.id} doppelt`);
    ids.add(token.id);
    assert.ok(token.name && token.symbol && RWA_ISSUERS[token.issuer], token.id);
    assert.ok(token.kind === 'stock' ? token.ticker : token.kind === 'preipo' && !token.ticker, token.id);
    assert.ok(token.chains.length || token.solana, token.id);
    assert.ok(inRwaGroup(token, 'stocks'), `${token.id}: Gruppe Aktien`);
    token.chains.forEach((chain, index) => {
      assert.match(chain.address, /^0x[0-9a-f]{40}$/);
      assert.ok(geckoNetwork(chain.chainId), `${token.id}: Chain ${chain.chainId}`);
      assert.equal(rwaTokenAt(chain.chainId, chain.address), undefined, `${token.id} steht schon im Katalog`);
      if (index) assert.ok(token.chains[index - 1]!.liquidityUsd >= chain.liquidityUsd);
      assert.ok(!places.has(`${chain.chainId}:${chain.address}`), `${token.id}: Adresse doppelt`);
      places.add(`${chain.chainId}:${chain.address}`);
      assert.equal(stockTokenAt(chain.chainId, chain.address.toUpperCase().replace('0X', '0x')), token);
    });
  }
  // Ondo's NVIDIA on Ethereum and BNB Chain is one entry, the one of xStocks another
  const nvidia = tokens.filter((token) => token.ticker === 'NVDA');
  assert.ok(nvidia.length >= 6, nvidia.map((token) => token.issuer).join(', '));
  assert.equal(new Set(nvidia.map((token) => token.issuer)).size, nvidia.length);
  assert.ok(nvidia.find((token) => token.issuer === 'ondo')!.chains.length >= 2);
  const xstock = nvidia.find((token) => token.issuer === 'xstocks')!;
  assert.ok(xstock.solana && xstock.chains.some((chain) => chain.chainId === '196'), 'Solana und X Layer');
  // the EVM chains trade its wrapped form; the card goes by the plain name, as on Solana
  const nameOn = (id: string, chainId: string) => {
    const token = tokens.find((entry) => entry.id === id)!;
    return [token.symbol, symbolOn(token, chainId, token.chains.find((chain) => chain.chainId === chainId)!.address)];
  };
  assert.deepEqual(nameOn('aktie-xstocks-nvda', '196'), ['NVDAx', 'wNVDAx']);
  // Ethereum has both forms: each address goes by its own name
  const nvdax = tokens.find((token) => token.id === 'aktie-xstocks-nvda')!;
  assert.deepEqual(
    ['0xc845b2894dbddd03858fd2d643b4ef725fe0849d', '0xa8ddb5cd96b5222afe198316e9a57caa642850d5'].map((address) => symbolOn(nvdax, '1', address)),
    ['NVDAx', 'wNVDAx'],
  );
  assert.equal(tokens.find((token) => token.id === 'aktie-xstocks-tcent')!.symbol, 'wTCENTx');
  assert.equal(stockTokenAt('4663', NVDA_ROBINHOOD)?.issuer, 'robinhood');
  assert.equal(stockTokenAt('8453', NVDAC)?.issuer, 'coinbase');
  assert.equal(stockTokenAt('1', NVDA_ROBINHOOD), undefined);
  assert.equal(stockTokenAt(undefined, NVDA_ROBINHOOD), undefined);
  assert.equal(stockName('nvda'), 'NVIDIA');
  assert.equal(stockName('GIBTSNICHT'), undefined);
  // found with the rules of the tab: ticker, company, issuer, chain
  const found = (query: string) => rankRwa({ group: 'stocks', query }, new Map(), undefined, tokens).map((entry) => entry.token.id);
  assert.deepEqual(found('nvidia coinbase'), ['aktie-coinbase-nvda']);
  assert.deepEqual(found('wnvdax'), ['aktie-xstocks-nvda']);
  assert.ok(found('spacex').length >= 3);
});

test('stocks on Solana by their mint; their pools are stock pools', () => {
  for (const [mint, symbol, , kind] of SOLANA_STOCKS) {
    assert.match(mint, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, symbol);
    assert.ok(kind === 'stock' || kind === 'preipo');
  }
  const [mint, symbol] = SOLANA_STOCKS[0]!;
  assert.equal(solanaStock(mint)?.[1], symbol);
  assert.equal(solanaStock(mint.toLowerCase()), undefined, 'Groß- und Kleinschreibung zählt dort');
  assert.equal(solanaStock(undefined), undefined);
  const pool = {
    pool: 'x',
    chain: 'Solana',
    project: 'orca-dex',
    symbol: 'NVDAX-USDC',
    underlyingTokens: ['Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
    tvlUsd: 500_000,
    apyBase: 20,
    apyReward: 0,
    apy: 20,
    volumeUsd1d: 100_000,
  } as Partial<YieldPool> as YieldPool;
  assert.deepEqual(finderPools([pool])[0]?.categories, ['stock']);
});

test('a logo for a ticker from any issuer; a token of Coinbase the app found itself', () => {
  assert.match(assetLogoUrl('nvda')!, /^https:\/\/(coin-images\.coingecko\.com|static\.datapi\.jup\.ag)\//);
  assert.equal(assetLogoUrl('GIBTSNICHT'), undefined);
  assert.equal(assetLogoUrl(undefined), undefined);
  const address = '0xB200000000000000000000ABCDEFABCDEFABCDEF';
  assert.deepEqual(foundCoinbaseToken(address, 'RDDTc', 'Reddit, Inc.', 1_867), {
    id: 'aktie-coinbase-rddt',
    symbol: 'RDDTc',
    name: 'Reddit, Inc.',
    issuer: 'coinbase',
    kind: 'stock',
    ticker: 'RDDT',
    fromChain: true,
    chains: [{ chainId: '8453', address: address.toLowerCase(), liquidityUsd: 1_867 }],
  });
  // a fund the catalog knows from another issuer: the same kind, provider and leverage
  const gold = foundCoinbaseToken(address, 'GLDc', 'SPDR Gold Shares', 5_000);
  assert.equal(gold.kind, 'gold');
  assert.equal(gold.provider, RWA_TOKENS.find((token) => token.ticker === 'GLD')!.provider);
  assert.equal(foundCoinbaseToken(address, 'TQQQc', 'ProShares UltraPro QQQ', 5_000).leverage, 3, 'mit Hebel-Warnung');
  // a fund nobody else has: told by its name
  const fund = foundCoinbaseToken(address, 'ZZZZc', 'iShares Something New ETF', 5_000);
  assert.equal(fund.kind, 'other');
  assert.equal(fund.provider, 'iShares');
  assert.equal(rwaLogoUrl(fund), undefined);
  assert.equal(foundCoinbaseToken(address, 'YYYYc', 'Vanguard Something Fund', 5_000).kind, 'other');
});

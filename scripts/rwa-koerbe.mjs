// What the index tokens of the ETF catalog hold (Reserve's folios, Index Coop's sets), read from their contracts and
// valued with CoinGecko's prices. A basket counts only when it is whole: every part has a price, and the parts together
// are worth what the token itself costs. Until 2.1.0 parts without a price were left out silently and a price came from
// any pool: one index showed 94 % BCH, another two of its nine stocks.
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-koerbe.mjs     # reads all baskets again and writes them into src/rwa-data.ts
//
// scripts/rwa-katalog.mjs takes them from here too.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Interface, decodeBytes32String } from 'ethers';
import { DEXSCREENER_CHAINS } from './dexscreener.mjs';
import { RPCS, ethCall } from './rpc.mjs';

/** How the contract of an index token (CoinGecko's id) tells its basket. */
export const BASKET_CONTRACTS = {
  'cf-large-cap-index': 'folio',
  'coinmarketcap-20-index-dtf': 'folio',
  'bloomberg-galaxy-crypto-index': 'folio',
  'reserve-magnificent-7-dtf': 'folio',
  'reserve-ai-infrastructure-dtf': 'folio',
  'reserve-ai-power-dtf': 'folio',
  'reserve-ai-photonics-dtf': 'folio',
  'reserve-robotics-dtf': 'folio',
  'reserve-ai-capacity-and-neocloud-dtf': 'folio',
  'flap-quantum-index': 'folio',
  'flap-elon-musk-index': 'folio',
  'defipulse-index': 'set',
  'metaverse-index': 'set',
  'bankless-bed-index': 'set',
  'index-avalanche-defi': 'set',
};

/** CoinGecko's names of the chains with such tokens. */
const PLATFORMS = { 1: 'ethereum', 8453: 'base', 56: 'binance-smart-chain', 57073: 'ink' };
/** How far the parts together may be off the price of the token itself (a thin pool of the token strays a little). */
const NAV_TOLERANCE = 0.1;

const FOLIO = new Interface(['function totalAssets() view returns (address[] assets, uint256[] amounts)']);
const ERC20 = new Interface(['function decimals() view returns (uint8)', 'function symbol() view returns (string)', 'function totalSupply() view returns (uint256)']);
const SET = new Interface([
  'function getComponents() view returns (address[])',
  'function getTotalComponentRealUnits(address component) view returns (int256)',
]);

const read = async (chainId, to, contract, name, args = []) => contract.decodeFunctionResult(name, await ethCall(chainId, to, contract.encodeFunctionData(name, args)));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function json(url) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (response.ok) return response.json();
    if (attempt >= 8 || (response.status !== 429 && response.status < 500)) throw new Error(`HTTP ${response.status} ${url}`);
    await pause(15_000);
  }
}

/** "cbBTC" -> "BTC", "WETH" -> "ETH": what a part of a basket is. */
function partName(symbol) {
  const upper = symbol.toUpperCase();
  const named = { WETH: 'ETH', WBTC: 'BTC', BTCB: 'BTC', 'BTC.B': 'BTC', WBNB: 'BNB', WAVAX: 'AVAX', WPOL: 'POL', WMATIC: 'POL' }[upper];
  if (named) return named;
  return /^CB[A-Z]{2,}$/.test(upper) ? upper.slice(2) : symbol;
}

/** A token's symbol; the oldest ones (MKR) write it as 32 bytes. */
async function symbolOf(chainId, address) {
  const data = await ethCall(chainId, address, ERC20.encodeFunctionData('symbol'));
  return data.length === 66 ? decodeBytes32String(data) : ERC20.decodeFunctionResult('symbol', data)[0];
}

/** What one token of the index holds, in whole tokens per part. */
async function partsOf(chainId, address, how) {
  let held;
  if (how === 'folio') {
    const [assets, amounts] = await read(chainId, address, FOLIO, 'totalAssets');
    const [supply] = await read(chainId, address, ERC20, 'totalSupply');
    held = assets.map((asset, i) => ({ address: asset.toLowerCase(), each: Number(amounts[i]) / (Number(supply) / 1e18) }));
  } else {
    const [components] = await read(chainId, address, SET, 'getComponents');
    held = [];
    for (const component of components) {
      const [units] = await read(chainId, address, SET, 'getTotalComponentRealUnits', [component]);
      held.push({ address: component.toLowerCase(), each: Number(units) });
    }
  }
  const out = [];
  for (const part of held) {
    if (!(part.each > 0)) continue;
    const [decimals] = await read(chainId, part.address, ERC20, 'decimals');
    out.push({ chainId, address: part.address, symbol: await symbolOf(chainId, part.address), amount: part.each / 10 ** Number(decimals) });
  }
  return out;
}

/**
 * The baskets of `tokens` (id, chains: chainId and address), by id: the parts by value, the largest first. One that
 * cannot be read whole is missing, and the console says why.
 */
export async function readBaskets(tokens) {
  const wanted = [];
  for (const { id, chains } of tokens) {
    const how = BASKET_CONTRACTS[id];
    if (!how) continue;
    for (const { chainId, address } of chains) {
      if (!RPCS[chainId] || !PLATFORMS[chainId]) continue;
      try {
        wanted.push({ id, chainId, address, parts: await partsOf(chainId, address, how) });
        break;
      } catch (error) {
        console.error(`Korb von ${id} auf ${chainId}: ${error.message}`);
      }
    }
  }
  if (!wanted.length) return new Map();
  // CoinGecko: the coin of each contract, then the prices of all of them at once
  const coins = new Map();
  for (const coin of await json('https://api.coingecko.com/api/v3/coins/list?include_platform=true')) {
    for (const [platform, address] of Object.entries(coin.platforms ?? {})) if (address) coins.set(`${platform}:${address.toLowerCase()}`, coin.id);
  }
  const coinOf = (chainId, address) => coins.get(`${PLATFORMS[chainId]}:${address}`);
  const ids = [...new Set(wanted.flatMap(({ id, parts }) => [id, ...parts.map((part) => coinOf(part.chainId, part.address))]).filter(Boolean))];
  const prices = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    if (start) await pause(15_000);
    for (const coin of await json(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=250&ids=${ids.slice(start, start + 100).join(',')}`)) {
      if (coin.current_price > 0) prices.set(coin.id, coin.current_price);
    }
  }
  const out = new Map();
  for (const { id, chainId, address, parts } of wanted) {
    const valued = [];
    for (const part of parts) valued.push({ ...part, value: part.amount * (prices.get(coinOf(chainId, part.address)) ?? (await poolPrice(chainId, part.address))) });
    const unpriced = valued.filter((part) => !(part.value >= 0)).map((part) => part.symbol);
    if (!valued.length || unpriced.length) {
      console.error(`Korb von ${id}: ohne Kurs ${unpriced.join(', ') || '(leer)'}`);
      continue;
    }
    const total = valued.reduce((sum, part) => sum + part.value, 0);
    const own = prices.get(id) ?? (await poolPrice(chainId, address));
    if (!(Math.abs(total / own - 1) <= NAV_TOLERANCE)) {
      console.error(`Korb von ${id}: Teile zusammen ${total.toFixed(4)} $, der Token kostet ${own}`);
      continue;
    }
    const bySymbol = new Map();
    for (const part of valued) bySymbol.set(partName(part.symbol), (bySymbol.get(partName(part.symbol)) ?? 0) + part.value / total);
    out.set(
      id,
      [...bySymbol]
        .map(([symbol, share]) => ({ symbol, share: Math.round(share * 1000) / 1000 }))
        .filter((part) => part.share >= 0.001)
        .sort((a, b) => b.share - a.share),
    );
    console.log(`${id}: ${parts.length} Teile, zusammen ${total.toFixed(4)} $ bei ${own} $ je Token`);
  }
  return out;
}

/** The price in the deepest pool of a token CoinGecko has none of (the sum of the parts shows whether it is right). */
async function poolPrice(chainId, address) {
  const pairs = await json(`https://api.dexscreener.com/tokens/v1/${DEXSCREENER_CHAINS[chainId]}/${address}`);
  const [best] = pairs.filter((pair) => pair.baseToken.address.toLowerCase() === address).sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
  return Number(best?.priceUsd);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = new URL('../src/rwa-data.ts', import.meta.url);
  const today = new Date().toISOString().slice(0, 10);
  const { RWA_TOKENS } = await import('../src/rwa-data.ts');
  const baskets = await readBaskets(RWA_TOKENS);
  const written = (value) => JSON.stringify(value, null, 1).replace(/\n\s*/g, ' ');
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => {
      const id = /^ {2}\{ "id": "([^"]+)"/.exec(line)?.[1];
      if (!id || !BASKET_CONTRACTS[id]) return line;
      const bare = line.replace(/ "basket": \[.*?\],(?: "basketAt": "[^"]*",)?/, '');
      const basket = baskets.get(id);
      return basket ? bare.replace(/ ("marketCapUsd"|"image"|"chains")/, ` "basket": ${written(basket)}, "basketAt": "${today}", $1`) : bare;
    });
  writeFileSync(file, lines.join('\n'));
}

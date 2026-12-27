// Tokens that look like funds, stocks or metals and that no catalog of the app knows: DexScreener's search by ticker and
// by issuer instead of by known address. What it finds must be looked at by hand: most are imitations or meme coins.
//   NODE_USE_ENV_PROXY=1 npx tsx notes/pool-suche/unbekannte-token.ts [smallest liquidity, 1000] [pools.json]      (about 1 min)
import { DEXSCREENER_API, DEXSCREENER_CHAINS } from '../../src/pool-sources.ts';
import { RWA_TOKENS } from '../../src/rwa.ts';
import { SOLANA_STOCKS } from '../../src/solana-list-data.ts';
import { stockTokens } from '../../src/stock-tokens.ts';
import { CHAINS } from '../../src/chains.ts';
import { listedTokens } from '../../src/token-list.ts';
import { readDirectory } from '../../src/pool-directory.ts';
import { learnTokens } from '../../src/learned-tokens.ts';
import { readFileSync } from 'node:fs';

const LEAST = Number(process.argv[2] ?? 1_000);
// with a directory of pools: what that one has found since counts as known too
if (process.argv[3]) learnTokens(readDirectory(JSON.parse(readFileSync(process.argv[3], 'utf8'))).tokens);
const TICKERS =
  'SPY VOO IVV SPYM QQQ TQQQ SQQQ DIA IWM VTI VT VEA VWO EEM EFA TLT IEF SHY SGOV BIL AGG BND LQD HYG GLD IAU SLV PPLT PALL USO UNG URA DBC SMH SOXX SOXL XLE XLF XLK XLV ARKK KWEB FXI EWJ EWG INDA MSCI STOXX DAX NVDA TSLA AAPL MSFT GOOGL AMZN META COIN MSTR HOOD CRCL PLTR AMD AVGO NFLX GME SPCX OPENAI ANTHROPIC';
const PATTERNS = (ticker: string) => [ticker, `${ticker}x`, `w${ticker}x`, `${ticker}on`, `b${ticker}`, `${ticker}c`, `d${ticker}`];
const ISSUERS = ['xStock', 'Ondo Tokenized', 'Dinari', 'Backed', 'tokenized stock', 'tokenized ETF', 'Robinhood Token', 'Swarm', 'Superstate', 'bStocks', 'Coinbase tokenized', 'S&P 500', 'Nasdaq 100', 'MSCI World', 'Treasury ETF', 'Gold ETF', 'Silver ETF'];

const chainOf = new Map(Object.entries(DEXSCREENER_CHAINS).map(([id, name]) => [name, id]));
const known = new Set<string>();
for (const token of [...RWA_TOKENS, ...stockTokens()]) {
  for (const chain of token.chains) known.add(`${chain.chainId}:${chain.address.toLowerCase()}`);
  if (token.solana) known.add(`solana:${token.solana.address}`);
}
for (const [mint] of SOLANA_STOCKS) known.add(`solana:${mint}`);
for (const { id } of CHAINS) {
  for (const token of listedTokens(id)) known.add(`${id}:${token.address.toLowerCase()}`);
}
const words = new Set(TICKERS.split(' ').flatMap((ticker) => PATTERNS(ticker).map((word) => word.toLowerCase())));
interface Side { address: string; symbol: string; name: string }
interface Found { chainId: string; dexId: string; pairAddress: string; baseToken: Side; quoteToken: Side; liquidity?: { usd?: number }; volume?: { h24?: number } }
const seen = new Map<string, { chain: string; side: Side; usd: number; volume: number; pools: Set<string> }>();
let silent = 0;
const ask = async (query: string) => {
  let answer: unknown;
  for (let attempt = 1; attempt <= 4 && !answer; attempt++) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, 5_000 * attempt));
    answer = await fetch(`${DEXSCREENER_API}/latest/dex/search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined);
  }
  if (!answer) silent++;
  for (const pair of ((answer as { pairs?: Found[] } | undefined)?.pairs ?? [])) {
    const chain = pair.chainId === 'solana' ? 'solana' : chainOf.get(pair.chainId);
    if (!chain || (pair.liquidity?.usd ?? 0) < LEAST) continue;
    for (const side of [pair.baseToken, pair.quoteToken]) {
      const address = chain === 'solana' ? side.address : side.address.toLowerCase();
      if (known.has(`${chain}:${address}`)) continue;
      const looks = words.has(side.symbol.toLowerCase()) || /xstock|ondo tokenized|dinari|tokenized|\bETF\b|S&P|nasdaq|treasur|bstock/i.test(side.name);
      if (!looks) continue;
      const entry = seen.get(`${chain}:${address}`) ?? { chain, side, usd: 0, volume: 0, pools: new Set() };
      if (!entry.pools.has(pair.pairAddress)) {
        entry.pools.add(pair.pairAddress);
        entry.usd += pair.liquidity?.usd ?? 0;
        entry.volume += pair.volume?.h24 ?? 0;
      }
      seen.set(`${chain}:${address}`, entry);
    }
  }
};
const queries = [...TICKERS.split(' ').flatMap((ticker) => [ticker, `${ticker}x`, `${ticker}on`]), ...ISSUERS];
for (let at = 0; at < queries.length; at += 10) {
  await Promise.all(queries.slice(at, at + 10).map(ask));
  await new Promise((resolve) => setTimeout(resolve, 2_000));
}
console.log(`${queries.length} Suchen, ${silent} ohne Antwort, ${known.size} bekannte Token, ${seen.size} unbekannte ab ${LEAST} $`);
for (const [key, { side, usd, volume, pools }] of [...seen].sort((a, b) => b[1].volume - a[1].volume)) {
  console.log(`${String(Math.round(usd)).padStart(9)} $  ${String(Math.round(volume)).padStart(9)} $/Tag  ${pools.size}  ${side.symbol.padEnd(10)} ${side.name.slice(0, 44).padEnd(45)} ${key}`);
}

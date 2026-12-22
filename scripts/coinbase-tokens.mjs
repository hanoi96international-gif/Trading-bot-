// Every tokenized stock and fund of Coinbase on Base, read from the chain, for the scripts that write the catalogs
// (rwa-katalog.mjs, token-liste.mjs): CoinGecko lists new ones late or never. The addresses follow from Coinbase's
// contract and a running number (src/coinbase-tokens.ts), so nothing has to be searched, and a token at such an address
// can only be Coinbase's. Run alone, it prints them with their supply and their liquidity at DexScreener:
//
//   NODE_USE_ENV_PROXY=1 npx tsx scripts/coinbase-tokens.mjs
import { pathToFileURL } from 'node:url';
import { Interface } from 'ethers';
import { COINBASE_CHAIN, COINBASE_LAST_NUMBER, coinbaseTokenAddress } from '../src/coinbase-tokens.ts';
import { dexscreenerTokens } from './dexscreener.mjs';

const RPC = 'https://mainnet.base.org';
const MULTICALL3 = '0xca11bde05977b3631167028862be2a173976ca11';
const AGGREGATE = new Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) returns ((bool success, bytes returnData)[])']);
const TOKEN = new Interface(['function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)', 'function totalSupply() view returns (uint256)']);
const FIELDS = ['name', 'symbol', 'decimals', 'totalSupply'];
/** Tokens read in one call. */
const PER_CALL = 75;

async function ethCall(data) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: MULTICALL3, data }, 'latest'] }),
      });
      const body = await response.json();
      if (typeof body.result !== 'string') throw new Error(body.error?.message ?? `HTTP ${response.status}`);
      return body.result;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
}

/**
 * The tokens by number: address (small letters), symbol, name, decimals and supply (0: made, but none issued yet).
 * Reads on until a whole call finds no token more.
 */
export async function coinbaseTokens() {
  const tokens = [];
  for (let from = 1; ; from += PER_CALL) {
    const part = Array.from({ length: PER_CALL }, (_, index) => ({ number: from + index, address: coinbaseTokenAddress(from + index) }));
    const calls = part.flatMap(({ address }) => FIELDS.map((name) => ({ target: address, allowFailure: true, callData: TOKEN.encodeFunctionData(name) })));
    const [answers] = AGGREGATE.decodeFunctionResult('aggregate3', await ethCall(AGGREGATE.encodeFunctionData('aggregate3', [calls])));
    let found = 0;
    part.forEach(({ number, address }, index) => {
      const read = (at) => {
        const { success, returnData } = answers[index * FIELDS.length + at];
        try {
          return success && returnData !== '0x' ? TOKEN.decodeFunctionResult(FIELDS[at], returnData)[0] : undefined;
        } catch {
          return undefined;
        }
      };
      const [name, symbol, decimals, supply] = [read(0), read(1), read(2), read(3)];
      if (!symbol || decimals === undefined) return;
      found++;
      tokens.push({ number, address, symbol: symbol.trim(), name: name.replace(/\s+/g, ' ').trim(), decimals: Number(decimals), supply: Number(supply) / 10 ** Number(decimals) });
    });
    if (!found && from > COINBASE_LAST_NUMBER) return tokens;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tokens = await coinbaseTokens();
  const uncached = async (_name, url, waitMs) => {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response.json();
  };
  const market = await dexscreenerTokens(uncached, COINBASE_CHAIN, tokens.map((token) => token.address));
  const rows = tokens.map((token) => ({ ...token, liquidity: market.get(token.address)?.liquidity ?? 0 })).sort((a, b) => b.liquidity - a.liquidity || a.number - b.number);
  for (const row of rows.filter((entry) => entry.liquidity > 0)) console.log(String(Math.round(row.liquidity)).padStart(9), '$', row.symbol.padEnd(7), `Nr. ${row.number}`, row.address, row.name);
  console.log(`${tokens.length} Token, höchste Nummer ${tokens.at(-1)?.number}, ausgegeben ${tokens.filter((token) => token.supply > 0).length}, an DEXen ${rows.filter((row) => row.liquidity > 0).length}`);
}

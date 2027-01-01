// Tokenized stocks, and shares of companies before their listing, for the tab "ETF" (group "Aktien") and for the pool
// finder: on the EVM chains from the list of known tokens (src/token-list-data.ts), on Solana from Jupiter's verified
// tokens (src/solana-list-data.ts). The stocks of one issuer count as one entry with all of its chains, like the funds
// of the catalog (src/rwa.ts). Matched by address only: anyone can make a token with a company's name.
import { COINBASE_CHAIN } from './coinbase-tokens.ts';
import { learnedTokens, onLearned, provenToken } from './learned-tokens.ts';
import { type RwaIssuer, type RwaToken, RWA_ISSUERS, RWA_SOLANA, RWA_TOKENS, rwaKey, rwaLogoUrl, rwaTokenAt, sellsBeforeListing, stockTicker } from './rwa.ts';
import { SOLANA_STOCKS } from './solana-list-data.ts';
import { TOKEN_LIST } from './token-list-data.ts';

/** [mint, symbol, name, kind, issuer, liquidity in dollars, icon at Jupiter's image server], as the script writes them. */
export type SolanaStockRow = readonly [string, string, string, 'stock' | 'preipo', string, number, string];

const issuerOf = (issuer: string): RwaIssuer => (Object.prototype.hasOwnProperty.call(RWA_ISSUERS, issuer) ? (issuer as RwaIssuer) : 'other');

export { stockTicker };

let tokens: readonly RwaToken[] | undefined;
onLearned(() => {
  tokens = undefined;
  mints = undefined;
  names = undefined;
  byAddress = undefined;
  logos = undefined;
});

/** Of the two names of an xStock the one without the "w" of its wrapped form. */
const plainOf = (symbol: string, other: string): string => (symbol === `w${other}` ? other : symbol);

/** The tokenized stocks, one entry per issuer and company with its chains (most liquidity first in each). */
export function stockTokens(): readonly RwaToken[] {
  if (tokens) return tokens;
  const byStock = new Map<string, RwaToken>();
  const entry = (issuer: string, symbol: string, name: string, kind: 'stock' | 'preipo' = sellsBeforeListing(issuer) ? 'preipo' : 'stock'): RwaToken => {
    const ticker = stockTicker(symbol, issuer);
    // the shares before the listing go by the company's name, not by a ticker
    const key = `${issuerOf(issuer)}:${ticker}`;
    let token = byStock.get(key);
    if (!token) {
      token = {
        id: `aktie-${issuerOf(issuer)}-${ticker.toLowerCase()}`,
        symbol,
        name,
        issuer: issuerOf(issuer),
        kind,
        ...(kind === 'stock' ? { ticker } : {}),
        fromChain: true,
        chains: [],
      };
      byStock.set(key, token);
    }
    return token;
  };
  for (const [chainId, rows] of Object.entries(TOKEN_LIST)) {
    for (const [address, symbol, name, , kind, issuer, logo, liquidityUsd] of rows) {
      // a fund of the catalog that the list counts as a stock is in the tab already
      if (kind !== 'stock' || rwaTokenAt(chainId, address)) continue;
      const token = entry(issuer, symbol, name);
      token.chains.push({ chainId, address: address.toLowerCase(), liquidityUsd, symbol });
      if (logo && !token.image) token.image = logo;
    }
  }
  for (const [mint, symbol, name, kind, issuer, liquidityUsd, icon] of SOLANA_STOCKS) {
    const token = entry(issuer, symbol, name, kind);
    // Jupiter lists a second token of the same share rarely: the more liquid one counts
    if (token.solana && token.solana.liquidityUsd >= liquidityUsd) continue;
    token.solana = { address: mint, liquidityUsd };
    if (icon) token.solanaIcon = icon;
    token.symbol = plainOf(token.symbol, symbol);
  }
  // what got its first pool after the app was made
  const listed = new Set([...byStock.values()].flatMap((token) => [...token.chains.map((chain) => rwaKey(chain.chainId, chain.address)), ...(token.solana ? [rwaKey(RWA_SOLANA, token.solana.address)] : [])]));
  for (const { chainId, address, symbol, name, issuer, fund, liquidityUsd } of learnedTokens()) {
    if (fund || listed.has(rwaKey(chainId, address)) || rwaTokenAt(chainId, address)) continue;
    const token = entry(issuer, symbol, name);
    if (chainId !== RWA_SOLANA) token.chains.push({ chainId, address, liquidityUsd, symbol, ...(provenToken(chainId, address) ? {} : { learned: true as const }) });
    else token.solana ??= { address, liquidityUsd, learned: true };
  }
  for (const token of byStock.values()) {
    token.chains.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
    // most EVM chains trade the wrapped form of an xStock: the card goes by the plain name and says so where it differs
    for (const chain of token.chains) token.symbol = plainOf(token.symbol, chain.symbol!);
    for (const chain of token.chains) if (chain.symbol === token.symbol) delete chain.symbol;
  }
  tokens = [...byStock.values()];
  return tokens;
}

let mints: Map<string, SolanaStockRow> | undefined;

/** The tokenized stocks on Solana. */
export function solanaStocks(): SolanaStockRow[] {
  return [...stockMints().values()];
}

/** A tokenized stock on Solana by its mint. */
export const solanaStock = (mint: string | undefined): SolanaStockRow | undefined => (mint ? stockMints().get(mint) : undefined);

function stockMints(): ReadonlyMap<string, SolanaStockRow> {
  return (mints ??= new Map<string, SolanaStockRow>([
    ...learnedTokens().flatMap(({ chainId, address, symbol, name, issuer, fund, liquidityUsd }) => (chainId === RWA_SOLANA && !fund ? [[address, [address, symbol, name, sellsBeforeListing(issuer) ? 'preipo' : 'stock', issuer, liquidityUsd, '']] as const] : [])),
    ...SOLANA_STOCKS.map((row) => [row[0], row] as const),
  ]));
}

let names: Map<string, string> | undefined;

/** The company of a ticker, as the lists of tokenized stocks name it ("NVDA" → "NVIDIA"). */
export function stockName(ticker: string): string | undefined {
  if (!names) {
    names = new Map();
    for (const token of stockTokens()) {
      if (!token.ticker) continue;
      const before = names.get(token.ticker);
      // the shortest name is the plainest ("NVIDIA", not "NVIDIA Corporation")
      if (!before || token.name.length < before.length) names.set(token.ticker, token.name);
    }
  }
  return names.get(ticker.toUpperCase());
}

let byAddress: Map<string, RwaToken> | undefined;

/** A tokenized stock of the lists at an address on an EVM chain. */
export function stockTokenAt(chainId: string | undefined, address: string | undefined): RwaToken | undefined {
  if (!chainId || !address) return undefined;
  if (!byAddress) {
    byAddress = new Map();
    for (const token of stockTokens()) for (const chain of token.chains) byAddress.set(rwaKey(chain.chainId, chain.address), token);
  }
  return byAddress.get(rwaKey(chainId, address));
}

let logos: Map<string, string> | undefined;

/**
 * A logo for the share, fund or company with this ticker, from any issuer's token on it: for a token without a logo of
 * its own and for Hyperliquid's markets.
 */
export function assetLogoUrl(ticker: string | undefined): string | undefined {
  if (!ticker) return undefined;
  if (!logos) {
    logos = new Map();
    for (const token of [...stockTokens(), ...RWA_TOKENS]) {
      const key = token.ticker ?? (token.kind === 'preipo' ? stockTicker(token.symbol, token.issuer) : undefined);
      const url = key ? rwaLogoUrl(token) : undefined;
      if (url && !logos.has(key!)) logos.set(key!, url);
    }
  }
  return logos.get(ticker.toUpperCase());
}

/**
 * A token of Coinbase the lists do not have, found on Base by its number (src/app/stock-market.ts). What it follows
 * says another issuer's token with the same ticker (TLTc: the fund of TLTon), else its name.
 */
export function foundCoinbaseToken(address: string, symbol: string, name: string, liquidityUsd: number): RwaToken {
  const ticker = stockTicker(symbol, 'coinbase');
  const fund = RWA_TOKENS.find((token) => token.ticker === ticker);
  const provider = fund?.provider ?? (/^ishares\b/i.test(name) ? 'iShares' : undefined);
  return {
    id: `aktie-coinbase-${ticker.toLowerCase()}`,
    symbol,
    name,
    issuer: 'coinbase',
    kind: fund?.kind ?? (/\b(etf|fund)\b|^ishares\b/i.test(name) ? 'other' : 'stock'),
    ticker,
    ...(provider ? { provider } : {}),
    ...(fund?.leverage !== undefined ? { leverage: fund.leverage } : {}),
    fromChain: true,
    chains: [{ chainId: COINBASE_CHAIN, address: address.toLowerCase(), liquidityUsd }],
  };
}

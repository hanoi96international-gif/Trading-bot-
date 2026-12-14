// Logos of tokens, chains and DEXes, bundled with the app (src/app/logo-data.ts, made by scripts/logos.mjs). The
// page loads nothing from the internet; a token without a logo gets a round sign with its mark or first letter.
import { chainInfo } from '../chains.ts';
import { h } from './dom.ts';
import { CHAIN_LOGOS, DEX_LOGOS, TOKEN_LOGOS } from './logo-data.ts';

/** Wrapped and bridged forms that look like the token itself. */
const TOKEN_ALIASES: Record<string, string> = {
  WETH: 'ETH',
  'WETH.E': 'ETH',
  USDBC: 'USDC',
  'USDC.E': 'USDC',
  USDT0: 'USDT',
  'USD₮0': 'USDT',
  'USDT.E': 'USDT',
  'BTC.B': 'BTC',
  WSOL: 'SOL',
  WPOL: 'POL',
  MATIC: 'POL',
  WMATIC: 'POL',
  WBNB: 'BNB',
  EUROC: 'EURC',
};

/** DefiLlama's chain names that differ from the app's. */
const CHAIN_ALIASES: Record<string, string> = {
  optimism: 'OP Mainnet',
  'op mainnet': 'OP Mainnet',
  binance: 'BSC',
  'bnb chain': 'BSC',
  bsc: 'BSC',
  'arbitrum one': 'Arbitrum',
  xdai: 'Gnosis',
  'zksync era': 'zkSync Era',
  era: 'zkSync Era',
  'world chain': 'World Chain',
  robinhood: 'Robinhood Chain',
};

const CHAIN_BY_LOWER = new Map(Object.entries(CHAIN_LOGOS).map(([name, url]) => [name.toLowerCase(), url]));

export function tokenLogoUrl(symbol: string): string | undefined {
  const upper = symbol.trim().toUpperCase();
  return TOKEN_LOGOS[upper] ?? TOKEN_LOGOS[TOKEN_ALIASES[upper] ?? ''];
}

/** Logo of a chain by its id ("8453") or its name ("Base", DefiLlama's "Optimism" …). */
export function chainLogoUrl(chain: string): string | undefined {
  const name = /^\d+$/.test(chain) ? chainInfo(chain)?.name : chain;
  if (!name) return undefined;
  const lower = name.toLowerCase();
  return CHAIN_BY_LOWER.get(lower) ?? CHAIN_LOGOS[CHAIN_ALIASES[lower] ?? ''];
}

/** Logo of a DEX by the app's id ("aero", "uniswap-v3") or a name ("Aero Slipstream", "Uniswap V3" …). */
export function dexLogoUrl(dex: string): string | undefined {
  const lower = dex.toLowerCase();
  if (lower === 'aero' || lower.startsWith('aero')) return TOKEN_LOGOS.AERO;
  if (lower.startsWith('velodrome')) return TOKEN_LOGOS.VELO;
  if (lower.startsWith('uniswap')) return DEX_LOGOS['uniswap-v3'];
  if (lower.startsWith('pancake')) return DEX_LOGOS['pancake-v3'];
  if (lower.startsWith('balancer')) return DEX_LOGOS.balancer;
  if (lower.startsWith('sushi')) return DEX_LOGOS.sushiswap;
  if (lower.startsWith('curve')) return TOKEN_LOGOS.CRV;
  return undefined;
}

function img(url: string, className: string): HTMLImageElement {
  const element = h('img', { class: className, src: url, alt: '', 'aria-hidden': 'true' });
  element.decoding = 'async';
  return element;
}

/** Round sign of a token: its logo, else its usual mark (Ξ, $, ₿ …) or first letter; with the chain's logo small. */
export function tokenAvatar(symbol: string, chainId?: string): HTMLElement {
  const url = tokenLogoUrl(symbol);
  const avatar = h('span', { class: `token-avatar${url ? ' has-logo' : ''}`, 'aria-hidden': 'true' });
  if (url) {
    avatar.appendChild(img(url, 'token-logo'));
  } else {
    const mark = TOKEN_MARKS[symbol.toUpperCase()];
    avatar.setAttribute('data-initial', mark ?? symbol.replace(/^(W|cb)(?=[A-Z])/, '').slice(0, 1).toUpperCase());
    if (mark) avatar.classList.add('token-mark');
    avatar.style.background = tokenColor(symbol);
  }
  const chain = chainId ? chainLogoUrl(chainId) : undefined;
  if (chain) avatar.appendChild(img(chain, 'chain-badge'));
  return avatar;
}

/** Two (or three) token signs overlapping, like a pool on a DEX's page. */
export function pairLogos(symbols: readonly string[], size: 'small' | 'normal' = 'normal'): HTMLElement {
  const box = h('span', { class: `pair-logos ${size}`, 'aria-hidden': 'true' });
  for (const symbol of symbols.slice(0, 3)) box.appendChild(tokenAvatar(symbol));
  return box;
}

/** Symbols of a pair as the app writes it ("WETH/USDC", DefiLlama's "WETH-USDC"). */
export function pairSymbols(pair: string): string[] {
  return pair.split(/[/-]/).map((part) => part.trim()).filter(Boolean);
}

/** Small logo before a name (chain or DEX), nothing if there is none. */
export function inlineLogo(url: string | undefined): HTMLElement | null {
  return url ? img(url, 'inline-logo') : null;
}

const TOKEN_MARKS: Record<string, string> = {
  ETH: 'Ξ',
  WETH: 'Ξ',
  USDC: '$',
  USDBC: '$',
  USDS: '$',
  USDT: '₮',
  DAI: '◈',
  EURC: '€',
  BTC: '₿',
  WBTC: '₿',
  CBBTC: '₿',
  LBTC: '₿',
  WSTETH: 'Ξ',
  WEETH: 'Ξ',
};

/** Colour of a token's round sign (the usual colours of the big tokens, others from the name). */
export function tokenColor(symbol: string): string {
  const known: Record<string, string> = {
    ETH: '#627eea',
    WETH: '#627eea',
    USDC: '#2775ca',
    USDT: '#26a17b',
    EURC: '#3b6fd8',
    DAI: '#f4b731',
    CBBTC: '#f7931a',
    WBTC: '#f7931a',
    BTC: '#f7931a',
    AERO: '#1a5cff',
    VELO: '#e3342f',
    OP: '#ff0420',
    ARB: '#28a0f0',
    XRP: '#4b5563',
    POL: '#8247e5',
    BNB: '#f0b90b',
  };
  const hit = known[symbol.toUpperCase()];
  if (hit) return hit;
  let hash = 0;
  for (const char of symbol) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return `hsl(${hash}, 45%, 42%)`;
}

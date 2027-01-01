// Logos of tokens, chains and DEXes. The common ones are bundled with the app (src/app/logo-data.ts, made by
// scripts/logos.mjs, and the DEXes web3icons lacks in src/app/dex-logo-data.ts, made by scripts/dex-logos.mjs); any other token is looked up by its address: the page asks its own origin for /logo?src=…,
// the Java side (Logos.java) fetches the picture from DefiLlama, SmolDapp or Trust Wallet, or from CoinGecko where these
// have none (src/app/token-logo-data.ts, made by scripts/token-logos.ts), and keeps it. The page
// itself still loads nothing from the internet. Without any logo a token gets a round sign with its first letter.
import { getAddress } from 'ethers';
import { HYPERCORE_ID, SOLANA_RELAY_ID, chainInfo } from '../chains.ts';
import { CURRENCIES, currencyAt } from '../currencies.ts';
import { NO_LOGO, isStranger } from '../fund-tokens.ts';
import { listedToken } from '../token-list.ts';
import { h } from './dom.ts';
import { CHAIN_EXTRA_LOGOS, DEX_EXTRA_LOGOS, PROTOCOL_LOGOS } from './dex-logo-data.ts';
import { CHAIN_LOGOS, DEX_LOGOS, TOKEN_LOGOS } from './logo-data.ts';
import { TOKEN_LOGO_PATHS, TOKEN_LOGO_PREFIX } from './token-logo-data.ts';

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
  xlayer: 'X Layer',
};

const CHAIN_BY_LOWER = new Map(Object.entries(CHAIN_LOGOS).map(([name, url]) => [name.toLowerCase(), url]));

/** Logos of tokens whose symbol says too little ("O" is the name of several tokens), by chain and address. */
const ADDRESS_LOGOS: Record<string, string> = {
  // o1.exchange (O) on Base, from DefiLlama's token icons
  '8453:0x182fa643e5f29d5eca75e7b9cf9336a3fe4620b2':
    'data:image/webp;base64,UklGRpYCAABXRUJQVlA4TIkCAAAvP8APAM18gSGi/3GbiOh/WCRv235Wzi/JMWpbqy67Mlbusl2by67srvu/2Fjbtm0dTVAkZ66k9lt9mbk6+apRfxWBpI3r3/lH0LZtnPGn/DcmoNEPr1AqEACTR4hylEBAHM0sPTIG/dLpK0CC5TqtiFk8GipZOjPLFwmhE2K/FlwK/9GAn8BnRpCwnHw8okKWT0QAgx4FFQCK6QLhkc1gqhx+IwnDo0p5hqe/n5FClNsfLAJ+JMggkREmiIIwIlDAo6qcHo2fsKisxKMr8R4EbxqUhir5IdUAgMkDjAaUggrcQIIrs5xUB7uDAqepdC/4PrkNtbunUhTLGd36S+KDJr2NquHvfTPfZ3KLI3QFsVBRBjL5bVEZs/x0EhLgFL0q/jG5BBhUsqB4MqONFQBUBghpX77BgyogACbsFGgHAOwzAGHkBfuAnJDH6Os/cFmCh7zLCid1/pNsVzcTo7yCryLP1u6TXuLgDuPvisLYyQu32F/TdILgEm05RhQv0S0yqockm+AulwMiNEjDbDjyEKBRWUGw5crwjWnMMM/84G1mgj2xFRBBhTz2LM8gAMonnKUilBvbnCqs4ofYHQIkQhQq7CIfO3AhcP6ofquagQkERG5QCbepjyTUo3DnkWzjh2mBk0XlbWVoCPu4ju8Gh5n2DhXhLkO+A72UfqrY1SUnBA4RTjHs1zQ6JG4bSXw3yk6wZTSsaPdl5telmGwIDGIbQE3uFg4BsYRgF8BRErGAEr1uOKkDxxAoUlw5ATBggau+D7B6kSaQTrZs6SEYCLwaoNSkmo1n5XnOqKPloGI4wsn7E4Y9xPIOo95BxTApBpSxrDwFfv//BoTiVd4zPM0alSgt4xVGAA==',
  // the reward tokens of the farming DEXes carry the DEX's logo
  '43114:0x13a466998ce03db73abc2d4df3bbd845ed1f28e7': DEX_EXTRA_LOGOS['pharaoh-v3']!, // PHAR
  '43114:0xcd94a87696fac69edae3a70fe5725307ae1c43f6': DEX_EXTRA_LOGOS['blackhole-clmm']!, // BLACK
  '56:0xf4c8e32eadec4bfe97e0f595add0f4450a863a11': DEX_EXTRA_LOGOS['thena-integral']!, // THE
  '4663:0x57c0e45cb534413d1c20a4240955d6bb250bb4f1': DEX_EXTRA_LOGOS.up!, // UP
  '999:0x555570a286f15ebdfe42b66ede2f724aa1ab5555': DEX_EXTRA_LOGOS['ramses-v3']!, // RAM
  '4663:0xb63d07cef74be747231d601bb2faa6b252c68106': DEX_EXTRA_LOGOS.fables!, // FABLES
  '999:0x07c57e32a3c29d5659bda1d3efc2e7bf004e3035': DEX_EXTRA_LOGOS['nest-cl']!, // NEST
  '999:0x618275f8efe54c2afa87bfb9f210a52f0ff89364': DEX_EXTRA_LOGOS.kittenswap!, // KITTEN
  '999:0x067b0c72aa4c6bd3bfefff443c536dcd6a25a9c8': DEX_EXTRA_LOGOS.hybra!, // HYBR
  '1:0x00da8466b296e382e5da2bf20962d0cb87200c78': DEX_EXTRA_LOGOS['supernova-cl']!, // NOVA
  '4663:0xd1e861cc5eee7ea88649206b74504d78ccd7aeea': DEX_EXTRA_LOGOS.alandale!, // LUTE
};

/** Trust Wallet's folder names of the chains (github.com/trustwallet/assets/blockchains). */
const TRUSTWALLET_CHAINS: Record<string, string> = {
  '1': 'ethereum',
  '8453': 'base',
  '42161': 'arbitrum',
  '10': 'optimism',
  '56': 'smartchain',
  '137': 'polygon',
  '43114': 'avalanchec',
  '59144': 'linea',
  '324': 'zksync',
  '130': 'unichain',
  '146': 'sonic',
  '100': 'xdai',
  '42220': 'celo',
  '5000': 'mantle',
  '81457': 'blast',
  '534352': 'scroll',
};

/** The token stands for the gas coin (no contract): ETH, BNB … are known by their symbol. */
function isNative(address: string | undefined): boolean {
  return !address || /^0x0{40}$/i.test(address) || /^0xe{40}$/i.test(address);
}

export function tokenLogoUrl(symbol: string, chainId?: string, address?: string): string | undefined {
  if (chainId && address && !isNative(address)) {
    const own = ADDRESS_LOGOS[`${chainId}:${address.toLowerCase()}`];
    if (own) return own;
  }
  const upper = symbol.trim().toUpperCase();
  return TOKEN_LOGOS[upper] ?? TOKEN_LOGOS[TOKEN_ALIASES[upper] ?? ''];
}

/** Path of the page's logo service: Logos.java on Android, the service worker of the web app (sw.js). */
let logoPath = '/logo';

/** The web app lives in a folder of its host (GitHub Pages): its logo service is relative to the page. */
export function setLogoService(path: string): void {
  logoPath = path;
}

function isServiceLogo(url: string): boolean {
  return url.startsWith(`${logoPath}?`);
}

/** Address of the page's logo service for a list of sources, the first that answers with a picture wins. */
function logoService(sources: string[]): string {
  return `${logoPath}?${sources.map((source) => `src=${encodeURIComponent(source)}`).join('&')}`;
}

/** The logo of a token by its contract, fetched by the app (undefined for the gas coin or without a chain). */
export function remoteTokenLogoUrl(chainId: string | undefined, address: string | undefined): string | undefined {
  if (!chainId || !/^\d+$/.test(chainId) || isNative(address) || !/^0x[0-9a-fA-F]{40}$/.test(address!)) return undefined;
  const lower = address!.toLowerCase();
  // the others have none of these (scripts/token-logos.ts)
  const known = TOKEN_LOGO_PATHS[`${chainId}:${lower}`];
  if (known) return logoService([`${TOKEN_LOGO_PREFIX}${known}`]);
  const sources = [
    `https://token-icons.llamao.fi/icons/tokens/${chainId}/${lower}?h=64&w=64`,
    `https://raw.githubusercontent.com/SmolDapp/tokenAssets/main/tokens/${chainId}/${lower}/logo-128.png`,
  ];
  const trust = TRUSTWALLET_CHAINS[chainId];
  if (trust) sources.push(`https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/${trust}/assets/${getAddress(lower)}/logo.png`);
  return logoService(sources);
}

/** A logo of another source (Relay's token list): only through the app's logo service. */
export function remoteLogoUrl(url: string | undefined): string | undefined {
  return url && /^https:\/\//.test(url) ? logoService([url]) : undefined;
}

/** DefiLlama's logo of a protocol by its slug ("sushiswap-v3"): built in for the vault protocols, else fetched. */
export function protocolLogoUrl(slug: string): string {
  const lower = slug.toLowerCase();
  return PROTOCOL_LOGOS[lower] ?? logoService([`https://icons.llamao.fi/icons/protocols/${encodeURIComponent(lower)}?w=48&h=48`]);
}

/** Logo of a chain by its id ("8453") or its name ("Base", DefiLlama's "Optimism" …). */
export function chainLogoUrl(chain: string): string | undefined {
  const name = chain === HYPERCORE_ID ? 'HyperCore' : chain === SOLANA_RELAY_ID ? 'Solana' : /^\d+$/.test(chain) ? chainInfo(chain)?.name : chain;
  if (!name) return undefined;
  const lower = name.toLowerCase();
  const bundled = CHAIN_BY_LOWER.get(lower) ?? CHAIN_LOGOS[CHAIN_ALIASES[lower] ?? ''];
  if (bundled) return bundled;
  // other chains: DefiLlama's icon by the chain's name (fetched by the app, a letter if it has none); HyperEVM is
  // DefiLlama's "Hyperliquid L1" with the icon "hyperliquid"
  const llama = lower === 'hyperevm' || lower === 'hypercore' || lower === 'hyperliquid l1' ? 'hyperliquid' : lower;
  // X Layer, HyperEVM and Solana are built in (scripts/dex-logos.mjs)
  return CHAIN_EXTRA_LOGOS[llama] ?? logoService([`https://icons.llamao.fi/icons/chains/rsz_${encodeURIComponent(llama)}?w=48&h=48`]);
}

/**
 * Logo of a DEX by the app's id ("aero", "uniswap-v3"), a name ("Aero", "Uniswap V3" …) or DefiLlama's
 * slug; DEXes the app does not bundle come from DefiLlama when the slug is given.
 */
export function dexLogoUrl(dex: string, slug?: string): string | undefined {
  const lower = dex.toLowerCase();
  if (lower === 'aero' || lower.startsWith('aero')) return TOKEN_LOGOS.AERO;
  if (lower.startsWith('velodrome')) return TOKEN_LOGOS.VELO;
  if (lower.startsWith('uniswap')) return DEX_LOGOS['uniswap-v3'];
  if (lower.startsWith('pancake')) return DEX_LOGOS['pancake-v3'];
  if (lower.startsWith('balancer')) return DEX_LOGOS.balancer;
  if (lower.startsWith('sushi')) return DEX_LOGOS.sushiswap;
  // built in (scripts/dex-logos.mjs, DefiLlama's protocol icons): before, the phone fetched them and showed grey
  if (lower.startsWith('fluxion')) return DEX_EXTRA_LOGOS.fluxion;
  // HyperEVM: DefiLlama's protocols "project-x" and "hyperswap-v3"
  if (lower.startsWith('project x') || lower.startsWith('project-x') || lower === 'prjx') return DEX_EXTRA_LOGOS['project-x'];
  if (lower.startsWith('hyperswap')) return DEX_EXTRA_LOGOS['hyperswap-v3'];
  // the Solana DEXes of the app: DefiLlama's protocols "orca" and "raydium"
  if (lower.startsWith('orca')) return DEX_EXTRA_LOGOS.orca;
  if (lower.startsWith('raydium')) return DEX_EXTRA_LOGOS.raydium;
  if (lower.startsWith('meteora')) return DEX_EXTRA_LOGOS.meteora;
  if (lower.startsWith('byreal')) return DEX_EXTRA_LOGOS.byreal;
  if (lower.startsWith('curve')) return TOKEN_LOGOS.CRV;
  if (lower.startsWith('quickswap')) return DEX_EXTRA_LOGOS['quickswap-v3'];
  if (lower.startsWith('camelot')) return DEX_EXTRA_LOGOS['camelot-v3'];
  if (lower.startsWith('pharaoh')) return DEX_EXTRA_LOGOS['pharaoh-v3'];
  // Ramses: DefiLlama's protocol of its CL pools ("ramses-cl-v2")
  if (lower.startsWith('ramses')) return DEX_EXTRA_LOGOS['ramses-v3'];
  if (lower.startsWith('blackhole')) return DEX_EXTRA_LOGOS['blackhole-clmm'];
  if (lower.startsWith('thena')) return DEX_EXTRA_LOGOS['thena-integral'];
  // up. (Robinhood Chain): DefiLlama's protocol "up"
  if (lower === 'up' || lower === 'up.' || lower.startsWith('up v') || lower.startsWith('up (')) return DEX_EXTRA_LOGOS.up;
  // Fables (Robinhood Chain): DefiLlama's protocol "fables"
  if (lower.startsWith('fables')) return DEX_EXTRA_LOGOS.fables;
  // Nest (HyperEVM): DefiLlama's protocol "nest-cl"
  if (lower === 'nest' || lower.startsWith('nest cl') || lower.startsWith('nest-cl')) return DEX_EXTRA_LOGOS['nest-cl'];
  // KittenSwap (HyperEVM): DefiLlama's protocol "kittenswap-algebra"
  if (lower.startsWith('kittenswap') || lower.startsWith('kitten swap')) return DEX_EXTRA_LOGOS.kittenswap;
  // Hybra (HyperEVM): DefiLlama's protocol "hybra-v4"
  if (lower.startsWith('hybra')) return DEX_EXTRA_LOGOS.hybra;
  // Supernova (Ethereum): DefiLlama's protocol "supernova-cl"
  if (lower.startsWith('supernova')) return DEX_EXTRA_LOGOS['supernova-cl'];
  // Alandale (Robinhood Chain): DefiLlama's protocol "alandale-v3"
  if (lower.startsWith('alandale')) return DEX_EXTRA_LOGOS.alandale;
  // CommunityV3 (Ethereum): DefiLlama's protocol "communityv3"
  if (lower.startsWith('community')) return DEX_EXTRA_LOGOS['community-v3'];
  // Agni (Mantle): DefiLlama's protocol "agni-finance"
  if (lower.startsWith('agni')) return DEX_EXTRA_LOGOS.agni;
  return slug ? protocolLogoUrl(slug) : undefined;
}

function img(url: string, className: string, onMissing?: () => HTMLElement | void): HTMLImageElement {
  const element = h('img', { class: className, src: url, alt: '', 'aria-hidden': 'true' });
  element.decoding = 'async';
  if (isServiceLogo(url)) element.loading = 'lazy';
  element.addEventListener('error', () => {
    // a stand-in (the name's letters) takes its place, else it goes
    const stand = onMissing?.();
    if (stand) element.replaceWith(stand);
    else element.remove();
  });
  return element;
}

/** The letters of a name on its colour, in place of a missing logo ("Project X" → "PX", "Ramses V3" → "R"). */
export function logoMark(name: string, kind?: string): HTMLElement {
  const words = name.replace(/\b(V\d+|CLMM|CL|DEX|Integral|Finance|Exchange)\b/gi, ' ').trim().split(/[\s.\-_]+/).filter(Boolean);
  const letters = (words.length > 1 ? words.slice(0, 2).map((word) => word.charAt(0)).join('') : (words[0] ?? name).slice(0, 2)).toUpperCase();
  const mark = h('span', { class: `${kind ? `inline-logo ${kind}` : 'inline-logo'} logo-mark`, 'aria-hidden': 'true' }, letters);
  mark.style.background = tokenColor(name);
  return mark;
}

/**
 * The round sign with the token's mark or first letter (also shown while its logo loads, and if it has none); "?" for one
 * that only bears a known name. `sign`: that of the currency a coin stands for ("Fr", "£").
 */
function initial(avatar: HTMLElement, symbol: string, stranger = false, sign?: string): void {
  const mark = stranger ? '?' : (TOKEN_MARKS[symbol.toUpperCase()] ?? sign);
  avatar.setAttribute('data-initial', mark ?? symbol.replace(/^(W|cb)(?=[A-Z])/, '').slice(0, 1).toUpperCase());
  if (mark) avatar.classList.add([...mark].length > 1 ? 'token-sign' : 'token-mark');
  avatar.style.background = tokenColor(symbol);
}

/**
 * The picture of a token: bundled, else by its address on the chain. A tokenized stock, fund or metal of the token list
 * (src/token-list.ts) shows its own logo first. `share` says that the symbol is the ticker of a share or fund: such a
 * ticker may be a coin's symbol as well ("ANT", "NOW", "NEAR"), whose bundled logo it must not get. Nor must a token
 * that borrows the name of a big coin (`stranger`; `isStranger`, NO_LOGO): in the pool list a worthless "USDC" looked
 * like the real one.
 */
export function tokenPicture(symbol: string, chainId?: string, address?: string, logoUrl?: string, share = false): { url?: string; stranger: boolean } {
  const listed = listedToken(chainId, address);
  const asset = listed?.logoUrl && listed.kind !== 'crypto' && listed.kind !== 'stable' ? remoteLogoUrl(listed.logoUrl) : undefined;
  const stranger = logoUrl === NO_LOGO || isStranger(chainId, address, symbol);
  const bundled = stranger || share || listed?.kind === 'stock' || listed?.kind === 'fund' ? undefined : tokenLogoUrl(symbol, chainId, address);
  return { url: asset ?? bundled ?? remoteLogoUrl(logoUrl ?? listed?.logoUrl) ?? remoteTokenLogoUrl(chainId, address), stranger };
}

/** Round sign of a token: its picture, else its usual mark (Ξ, $, ₿ …) or first letter; with the chain's logo small. */
export function tokenAvatar(symbol: string, chainId?: string, address?: string, logoUrl?: string, chainBadge = true, share = false): HTMLElement {
  const { url, stranger } = tokenPicture(symbol, chainId, address, logoUrl, share);
  const sign = CURRENCIES[currencyAt(chainId, address) ?? '']?.sign;
  const avatar = h('span', { class: `token-avatar${url ? ' has-logo' : ''}`, 'aria-hidden': 'true' });
  if (url) {
    const remote = isServiceLogo(url);
    // a logo that has to be fetched shows the letter until it is there (and stays so if there is none)
    if (remote) initial(avatar, symbol, stranger, sign);
    const logo = img(url, 'token-logo', () => {
      avatar.classList.remove('has-logo');
      if (!remote) initial(avatar, symbol, stranger, sign);
    });
    if (remote) {
      logo.addEventListener('load', () => {
        avatar.style.background = '';
        avatar.removeAttribute('data-initial');
      });
    }
    avatar.appendChild(logo);
  } else {
    initial(avatar, symbol, stranger, sign);
  }
  const chain = chainId && chainBadge ? chainLogoUrl(chainId) : undefined;
  if (chain) avatar.appendChild(img(chain, 'chain-badge'));
  return avatar;
}

/**
 * Two (or three) token signs overlapping, like a pool on a DEX's page. With the chain and the token addresses the
 * logos of less known tokens are looked up too.
 */
export function pairLogos(
  symbols: readonly string[],
  size: 'small' | 'normal' = 'normal',
  chainId?: string,
  addresses?: readonly string[],
  logoUrls?: readonly (string | undefined)[],
  /** The chain's small logo on the pair (where no line below names the chain). */
  badge?: string,
): HTMLElement {
  const box = h('span', { class: `pair-logos ${size}`, 'aria-hidden': 'true' });
  const sameCount = addresses?.length === symbols.length;
  // the chain's badge belongs to the pair, not to each token
  symbols.slice(0, 3).forEach((symbol, index) =>
    box.appendChild(tokenAvatar(symbol, chainId, sameCount ? addresses![index] : undefined, logoUrls?.[index], false)),
  );
  const chain = badge ? chainLogoUrl(badge) : undefined;
  if (chain) box.appendChild(img(chain, 'chain-badge'));
  return box;
}

/** Symbols of a pair as the app writes it ("WETH/USDC", DefiLlama's "WETH-USDC"). */
export function pairSymbols(pair: string): string[] {
  return pair.split(/[/-]/).map((part) => part.trim()).filter(Boolean);
}

/**
 * Small logo before a name (chain or DEX), nothing if there is none. `kind` "dex" draws it as a rounded square
 * (DEX logos are often square: a circle would cut their corners off).
 */
export function inlineLogo(url: string | undefined, kind?: string, name?: string): HTMLElement | null {
  if (!url) return name ? logoMark(name, kind) : null;
  return img(url, kind ? `inline-logo ${kind}` : 'inline-logo', name ? () => logoMark(name, kind) : undefined);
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

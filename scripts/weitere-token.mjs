// Tokenized funds, metals and stocks that neither CoinGecko's categories nor the issuers' own contracts or factories
// tell, for the scripts that write the catalogs (rwa-katalog.mjs, token-liste.mjs). Entered by hand after a comparison with DefiLlama's list
// of real-world assets (23.12.2026, notes/aktien-etf/README.md); its site refuses programs, so it is no source for the
// scripts. Each contract was read on its chain. A name alone proves nothing: three other contracts call themselves
// "iShares MSCI World ETF (Ondo Tokenized)", but only Ondo's own are proxies of its beacon.
/** "GOOGLx 22.2 NVDAx 20.1" -> what one token of a basket holds, by value. */
const partsOf = (text) => [...text.matchAll(/(\S+) ([\d.]+)/g)].map(([, symbol, percent]) => ({ symbol, share: Math.round(Number(percent) * 10) / 1000 }));

/** The day the vaults behind the baskets below were read. */
export const HAND_BASKETS_AT = '2026-12-23';

export const HAND_TOKENS = [
  {
    // issued by nobody yet (total supply 0): in the catalog so that a search for "MSCI World" finds the genuine one
    id: 'ondo-urthon',
    symbol: 'URTHon',
    name: 'iShares MSCI World ETF (Ondo Tokenized)',
    issuer: 'ondo',
    kind: 'fund',
    chains: { 1: '0x3be850ca398e9036a78981d4fbc0338303182f19', 56: '0xdc8b42d2f2d0a6d4fb0663f8cf53df43f1fd9259' },
  },
  // Auxite (Aurum Ledger Ltd): a token is one gram, vault in Istanbul; pools on Aero with hardly any USDC in them
  { id: 'auxite-gold', symbol: 'AUXG', name: 'Auxite Gold', issuer: 'auxite', kind: 'metal', chains: { 8453: '0xcef9d7593e8ba796ee05c54b8983b7749bb1218a' } },
  { id: 'auxite-silver', symbol: 'AUXS', name: 'Auxite Silver', issuer: 'auxite', kind: 'metal', chains: { 8453: '0xb0ac63aed12b5a0ee710618d99444bf126068c1a' } },
  { id: 'auxite-platinum', symbol: 'AUXPT', name: 'Auxite Platinum', issuer: 'auxite', kind: 'metal', chains: { 8453: '0x39f314fb20668997a2addab1ea9236e0072d5e2d' } },
  { id: 'auxite-palladium', symbol: 'AUXPD', name: 'Auxite Palladium', issuer: 'auxite', kind: 'metal', chains: { 8453: '0x6e4837fcf158d15abfdf90b3954d041d452be832' } },
  // Centrifuge's freely traded share of New York Life's fund of US high-yield bonds
  { id: 'hyb-derwa', symbol: 'deHYB', name: 'HYB deRWA (NYLIM US High Yield Bond Fund)', issuer: 'centrifuge', kind: 'fund', chains: { 1: '0xc5a9f6edb48160ed9d9fb156a23c39d7140457ee', 10: '0xc5a9f6edb48160ed9d9fb156a23c39d7140457ee', 196: '0xc5a9f6edb48160ed9d9fb156a23c39d7140457ee' } },
  // Baskets of tokenized stocks whose providers no list knows, found by what they hold (notes/aktien-etf/koerbe-suche.ts)
  // and at Jupiter; that the vault holds the parts was read on the chain on 23.12.2026 (`basket`: by value that day).
  // DiversiFi (Solana): its other baskets MUSK4, SAMA4 and TRUMP3 are left out (no vault with stocks found, or coins only).
  ...[
    ['frontier', 'FRONTIER', 'AI Frontier (DiversiFi)', 'sectors', '58QyXQ1UDgHh64EiTsCeevVM9cLPqBDNf3qZE6EdfUhZ', '0a9cc3c880ab6a6e0ceed872b5c9489e2e2afaffa77958edcc53fef17bb16d67', 'Anthropic 25.3 SpaceX 22.8 METAx 21.3 GOOGLx 18.8 OpenAI 11.8'],
    ['quantum', 'QUANTUM', 'Quantum Index (DiversiFi)', 'sectors', 'QNTMzcEgmsTDz4wT7WPqRunJur6qWXUg4xDE2HWgC9M', 'b3a2aa6e1dc60afb531cb291ad300b6fef3386556b2d1a51d40b7f98e8ea39c1', 'GOOGLx 22.2 NVDAx 20.1 ZEC 16.7 NEAR 16.7 QTC 9 IBM 6.1 QUBT 5.8 IONQ 3.4'],
    ['mag7', 'MAG7', 'Magnificent 7 (DiversiFi)', 'usa', 'MAG7thcoWx4Q77jkmWDzjcTstsMkExUiMhc7sMSwxtg', '33440c2ccfe64c2a86c5ead0f218e2ef025c7489ae8754c39ced2b7e9bbdddeb', 'META 15 AMZN 14.9 AAPL 14.9 GOOGL 14.5 TSLA 14.1 MSFT 13.5 NVDA 12.8'],
    ['jensen', 'JENSEN', 'Jensen Index: NVIDIA & Partner (DiversiFi)', 'sectors', '5kop9u6Dg5iSmJ3qBnL3SsazBZkcAY3nw3wJrAq4h2gK', '6bb6fabe72ca8649aba9f33b53ab46912ebe11e8fb694551153b4e5b8433a272', 'NVDA 54.2 INTC 29.9 PLTRx 10.4 NOK 5.4'],
    ['gta6', 'GTA6', 'GTA6: Gaming-Aktien (DiversiFi)', 'sectors', 'GTA6ot7gjnojk8WwAoxKrqDkrLtCPtSfzAikk6zu2koH', '00f57afc85a0828aee9a2ccd6089a9f48c2aadb07e2ea3dc8e2c7aa7d89cb191', 'TTWO 46.4 MSFT 20.8 GMEx 15.6 NVDA 11.2 AMD 5.9'],
    ['musk', 'MUSK', 'MUSK Index: Tesla, SpaceX, Neuralink (DiversiFi)', 'sectors', 'MUSKtxveEkz1AmVhtrzbjXvHyHhKd8S3pNenCmwsd9a', 'e37d8132fd7fc083ed6e102816526da810a3a965b9e33c50769d067f4836ef91', 'TSLAx 40.4 SpaceX 39.7 Neuralink 19.8'],
    ['cramer', 'CRAMER', 'Inverse Cramer Index (DiversiFi)', 'sectors', 'peV9vtCTYauAHPmxmcyGM36U5JAhwPupNfsvPaLDe8U', 'fd685feed53222d381b2c29edd81cf903698588fc85fec9a1c42c83a20402cfb', 'SNAP 22.7 SPYx 20.7 NKE 20.1 MSTRx 18.7 RKLB 10.3 IREN 6.9 USDC 0.7'],
    ['saylor', 'SAYLOR3', 'Saylor Index: Strategy & Bitcoin (DiversiFi)', 'index', '5MQhtwFmgwZugLUaA7JRzGptrdCURormQLERHo7Av3JT', '52fdcd12df883568990db0ce7b15ce28f1e1c915b2ba4b474a68298757382638', 'MSTR 34.6 BTC 34.3 STRCx 31.1'],
    ['sbf', 'SBF', 'SBF Index: Anthropic, Solana, Robinhood (DiversiFi)', 'index', 'SBFfiiCTiBDdkw6zbFsG7iEe2GJLxkN5h1u55b1mxjY', '45e4378ec400d46410531177cdc9cd60306c8febf7cfe3e92ac1f0f7ecd47cec', 'Anthropic 42.1 SOL 19.9 HOOD 18.1 CRCLx 10 JTO 9.7'],
    ['privacy', 'PRIVACY', 'Privacy Index (DiversiFi)', 'index', 'DGuudmnJZ6yeFJTQEM1FgFeWB7dz2mo8sqjRqDWDfhLn', 'f827a10320b49de588ea363549e66e2bf5a328935a01bdcdeba512ea243d6609', 'CYPH 56.5 ZEC 15.6 XMR 13.4 NEAR 9.7 ZAMA 4.9'],
  ].map(([id, symbol, name, group, solana, icon, basket]) => ({
    id: `diversifi-${id}`, symbol, name, issuer: 'diversifi', kind: 'fund', group, chains: {}, solana, solanaIcon: `${icon}.webp`, basket: partsOf(basket),
  })),
  // Goldstein (Robinhood Chain): shares of a vault, redeemed against USDG; gHOOD holds coins of that chain, no stocks.
  // Their Uniswap V4 pools have a hook that may change the amounts of a swap (0x71b9…50cc): none for the bot
  { id: 'goldstein-ai', symbol: 'gAIX', name: 'Goldstein Global AI Leaders', issuer: 'goldstein', kind: 'fund', group: 'sectors', chains: { 4663: '0x0a4be7073bc336e451082502d768e8d644ca780c' }, basket: partsOf('NVDA 14 Anthropic 12 SpaceX 12 TSLA 12 MSFT 11 META 11 AMZN 11 GOOGL 11 MU 6') },
  { id: 'goldstein-hood', symbol: 'gHOOD', name: 'Goldstein Robinhood Chain Index', issuer: 'goldstein', kind: 'fund', group: 'index', chains: { 4663: '0x5be5b092ad0d1f0c81f394f0e00086196115779c' } },
  // Two baskets that Flap, a young platform on BNB Chain, put together at Reserve (31.12.2026): ordinary folios of version
  // 5.0.0 made by Flap's wallet 0x57d5…c5c9, each with a pool against USDT on PancakeSwap V3; the parts tells the contract
  { id: 'flap-quantum-index', symbol: 'FQI', name: 'Flap Quantum Index', issuer: 'reserve', kind: 'fund', group: 'sectors', provider: 'Flap', chains: { 56: '0xf9973eb58045da17066bc8fc4807602852547777' } },
  { id: 'flap-elon-musk-index', symbol: 'FMUSK', name: 'Flap Elon Musk Index', issuer: 'reserve', kind: 'fund', group: 'sectors', provider: 'Flap', chains: { 56: '0xfe1049935c793a8ba171ea5f2e2c5562bed07777' } },
  // stocks whose first real pools opened on 23.12.2026 on BNB Chain (addresses from CoinGecko's list)
  { symbol: 'BYDB', name: 'BYD Company (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xed207f059a40c220db06bce64f8a6f2bd288d28f' } },
  { symbol: 'GIGADEVB', name: 'GigaDevice Semiconductor (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xcf79221b50fe0d319811eadb8e4987a3223e5cfe' } },
  { symbol: 'TTWOB', name: 'Take-Two Interactive Software (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0x253905a715d855c99661edc73261134eded405be' } },
  { symbol: 'USDEB', name: 'StablecoinX (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xdfd3ba51d4591f243481a6f26059d1a5ee95252f' } },
  { symbol: 'JDon', name: 'JD.com (Ondo Tokenized Stock)', issuer: 'ondo', kind: 'stock', chains: { 56: '0xe92be960ae64f6a914ca77014cac9e56de7f36c1' } },
  { symbol: 'MCDon', name: "McDonald's (Ondo Tokenized Stock)", issuer: 'ondo', kind: 'stock', chains: { 56: '0x995add4ba29a628a57930a8a185c62ca044ec090' } },
  // Wrapped xStocks where neither CoinGecko nor DefiLlama's list of pools has them; each names a genuine xStock as its asset()
  { symbol: 'wMSTRx', name: 'MicroStrategy', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0x30987adf0b11dc698438a99ba04ec3a1ab2c7eab' } },
  { symbol: 'wSPCXx', name: 'SpaceX', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0x8e2eed8b8b5e13ea7bf38e50d7821d2c57309072' } },
  { symbol: 'wNFLXx', name: 'Netflix', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0x7d87fd6a379714194a797c0bbb8b40c30d250856' } },
  { symbol: 'wNVDAx', name: 'NVIDIA', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0xa8ddb5cd96b5222afe198316e9a57caa642850d5' } },
  { symbol: 'wPLTRx', name: 'Palantir', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0x4a2df09536f62341c9f946427d16414c04e21342' } },
  { symbol: 'wTSLAx', name: 'Tesla', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171' } },
  { symbol: 'wANTx', name: 'Anthropic', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0xabec6aeab037b77c09a2a99264f9c81a35b02649' } },
  { symbol: 'wAAPLx', name: 'Apple', issuer: 'xstocks', kind: 'stock', chains: { 57073: '0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f', 1: '0x943bf64d566c32a2bcd41ac92fb63c111cc9de8f' } },
  { symbol: 'wMUx', name: 'Micron Technology', issuer: 'xstocks', kind: 'stock', chains: { 1: '0xe2047ee3bddb5c99ae428ab83df63f8730698e30', 999: '0xe2047ee3bddb5c99ae428ab83df63f8730698e30' } },
  { symbol: 'wAMDx', name: 'AMD', issuer: 'xstocks', kind: 'stock', chains: { 1: '0xee7ccb0d37a12862e7f92f6c92a93d9c2d304266' } },
  { symbol: 'wTTWOx', name: 'Take-Two Interactive Software', issuer: 'xstocks', kind: 'stock', chains: { 56: '0xc30a91a854cfff001656cea8f76005009bf62546' } },
  { symbol: 'wPOPMTx', name: 'Pop Mart International', issuer: 'xstocks', kind: 'stock', chains: { 56: '0x4ebf5fd25b02022afad96e2fa25da54a246fded0' } },
  { symbol: 'wXIAOx', name: 'Xiaomi', issuer: 'xstocks', kind: 'stock', chains: { 56: '0x076cf393e701839fc7a5832d2c68aafa235682ae' } },
  // ST0x's wrappers of two European shares on Base, proxies of the same beacon as those CoinGecko lists
  { symbol: 'wtSOI', name: 'Soitec', issuer: 'st0x', kind: 'stock', chains: { 8453: '0xd50020eca7caac05ba7e7571c7b498781ca98d47' } },
  { symbol: 'wtTPRO', name: 'Technoprobe', issuer: 'st0x', kind: 'stock', chains: { 8453: '0x5ed9f297f10e2b72950f5abc2c2b770ee831805b' } },
];

const logo = (path) => `https://coin-images.coingecko.com/coins/images/${path}`;
/**
 * Genuine bridged copies of well-known coins with too little liquidity for the list, or that CoinGecko does not name:
 * without them the app would warn of them as of a token that only borrows the name (`strangers` in fund-tokens.ts).
 * Checked on 30.12.2026: Binance's own tokens have the owner of its listed ones, Polygon's bridge names UNI and PAXG
 * of Ethereum for its two, the contract that swaps MATIC for POL names MATIC; CoinGecko lists the other three.
 * Checked on 31.12.2026, when the directory of pools left theirs out as namesakes: HYPE's bridge on HyperEVM holds the
 * 2,657.823 there are on Robinhood Chain and Arbitrum together, the one on BNB Chain was made by Celer's bridge alone
 * (which is that of the chain); Wormhole's bridge on Base names TRX and WBNB of BNB Chain for its two, Arbitrum's own
 * bridge names the PAXG of Ethereum, and Universal's XRP on Unichain is the contract it has on Base. A price like the
 * real one proves nothing: a "TRX" on Ethereum has it too, 100 billion of them made at once by nobody one knows.
 */
export const HAND_COINS = [
  { symbol: 'UNI', name: 'Uniswap', kind: 'crypto', image: logo('12504/small/uniswap-logo.png'), chains: { 56: '0xbf5140a22578168fd562dccf235e5d43a02ce9b1', 137: '0xb33eaad8d922b1083446dc23f610c2567fb5180f' } },
  { symbol: 'MATIC', name: 'Matic Token', kind: 'crypto', image: logo('32440/small/pol.png'), chains: { 1: '0x7d1afa7b718fb893db30a3abc0cfc608aacfebb0', 56: '0xcc42724c6683b7e57334c4e856f4c9965ed682bd' } },
  { symbol: 'PAXG', name: 'PAX Gold', kind: 'metal', image: logo('9519/small/asset-paxg.png'), chains: { 137: '0x553d3d295e0f695b9228246232edf400ed3560b5', 42161: '0xfeb4dfc8c4cf7ed305bb08065d08ec6ee6728429' } },
  { symbol: 'HYPE', name: 'Bridged HYPE', kind: 'crypto', image: logo('68481/small/hype.png'), chains: { 4663: '0xd6adce5eac5f40d29e2101436c38cf1cee8f4856', 42161: '0x0e867974275cd31c25015c2753c9d75f9f355379', 56: '0xaed86a53a8f3dbba4fb6ae7a5f65f337c606bf28' } },
  { symbol: 'TRX', name: 'TRON (Wormhole)', kind: 'crypto', image: logo('15468/small/NxLfA-LK_400x400.png'), chains: { 8453: '0xfa1df3f6108db461fd89437f320fe50c125af5f0' } },
  { symbol: 'WBNB', name: 'Wrapped BNB (Wormhole)', kind: 'crypto', image: logo('22884/small/BNB_wh_small.png'), chains: { 8453: '0x7fdaa50d7399ac436943028eda6ed9a1bd89509f' } },
  { symbol: 'XRP', name: 'XRP (Universal)', kind: 'crypto', image: logo('51658/small/UA-XRP_1.png'), chains: { 130: '0x2615a94df961278dcbc41fb0a54fec5f10a693ae' } },
  { symbol: 'USD1', name: 'USD1', kind: 'stable', image: logo('54977/small/USD1_1000x1000_transparent.png'), chains: { 5000: '0x111111d2bf19e43c34263401e0cad979ed1cdb61' } },
  { symbol: 'DOGE', name: 'Dogecoin', kind: 'crypto', image: logo('5/small/dogecoin.png'), chains: { 43114: '0x846e52d0dd71c2fdc891538b2d37ff84345c7b9f' } },
  // CoinGecko lists it in no category of stablecoins; its home page is usdhl.xyz. Whether it is a dollar, offene-listen.ts says
  { symbol: 'USDHL', name: 'Hyper USD', kind: 'crypto', image: logo('66679/small/usdhl.jpg'), chains: { 999: '0xb50a96253abdf803d85efcdce07ad8becbc52bd5' } },
  { symbol: 'SOL', name: 'Solana', kind: 'crypto', image: logo('4128/small/solana.png'), chains: { 43114: '0x634608ed64c61ca9e741f8095193c0bfa0fa19cc' } },
];

// Tokenized funds, metals and stocks that neither CoinGecko's categories nor the issuers' own contracts or factories
// tell, for the scripts that write the catalogs (rwa-katalog.mjs, token-liste.mjs). Entered by hand after a comparison with DefiLlama's list
// of real-world assets (23.12.2026, notes/aktien-etf/README.md); its site refuses programs, so it is no source for the
// scripts. Each contract was read on its chain. A name alone proves nothing: three other contracts call themselves
// "iShares MSCI World ETF (Ondo Tokenized)", but only Ondo's own are proxies of its beacon.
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
  // stocks whose first real pools opened on 23.12.2026 on BNB Chain (addresses from CoinGecko's list)
  { symbol: 'BYDB', name: 'BYD Company (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xed207f059a40c220db06bce64f8a6f2bd288d28f' } },
  { symbol: 'GIGADEVB', name: 'GigaDevice Semiconductor (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xcf79221b50fe0d319811eadb8e4987a3223e5cfe' } },
  { symbol: 'TTWOB', name: 'Take-Two Interactive Software (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0x253905a715d855c99661edc73261134eded405be' } },
  { symbol: 'USDEB', name: 'StablecoinX (bStocks Tokenized Stock)', issuer: 'bstocks', kind: 'stock', chains: { 56: '0xdfd3ba51d4591f243481a6f26059d1a5ee95252f' } },
  { symbol: 'JDon', name: 'JD.com (Ondo Tokenized Stock)', issuer: 'ondo', kind: 'stock', chains: { 56: '0xe92be960ae64f6a914ca77014cac9e56de7f36c1' } },
];

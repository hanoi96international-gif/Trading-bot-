// Coins of a currency entered by hand, for scripts/offene-listen.ts: those of which DefiLlama's list names no contract
// (it reads them with a program of their own, whose addresses are here), and a few it does not have, each with the place
// its address comes from. Read on 30.12.2026. Not in here on purpose:
//  - coins of the ruble: A7A5 may not be traded in the EU (sanctions), the others stand close to it,
//  - "South African Tether" (XZAR), "The Digital Euro", "EUR CoinVertible" at a second address and the like: nobody
//    names their issuer, and the names are borrowed.

export interface HandCurrency {
  currency: string;
  symbol: string;
  name: string;
  /** Contract by chain ("solana": the mint). */
  chains: Readonly<Record<string, string>>;
  /** It earns interest: worth more than its currency, and every day a little more. */
  grows?: true;
}

export const HAND_CURRENCIES: readonly HandCurrency[] = [
  // DefiLlama's programs: src/adapters/peggedAssets/<name>/index.ts
  { currency: 'EUR', symbol: 'EURC', name: 'Euro Coin (Circle)', chains: { 1: '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c', 43114: '0xc891eb4cbdeff6e073e859e987815ed1505c2acd', 8453: '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42', 5042: '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1', 57073: '0x7956db5b0e49d12cf9f1216bbb8f60e2d719a63f', 137: '0x8a037dbca8134ffc72c362e394e35e0cad618f85', 10: '0xdcb612005417dc906ff72c87df732e5a90d49e11', solana: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr' } },
  { currency: 'EUR', symbol: 'EUROe', name: 'EUROe', chains: { 1: '0x820802fa8a99901f52e39acd21177b0be6ee2974', 137: '0x820802fa8a99901f52e39acd21177b0be6ee2974', 43114: '0x820802fa8a99901f52e39acd21177b0be6ee2974', 10: '0x820802fa8a99901f52e39acd21177b0be6ee2974', 42161: '0xcf985aba4647a432e60efceeb8054bbd64244305', solana: '2VhjJ9WxaGC3EZFwJG9BDUs9KxKCAjQY4vgd1qxgYWVg' } },
  // (Monerium: two contracts a chain keep the same books, the older one is still in use)
  { currency: 'EUR', symbol: 'EURe', name: 'Monerium EURe', chains: { 1: '0x39b8b6385416f4ca36a20319f70d28621895279d', 137: '0xe0aea583266584dafbb3f9c3211d5588c73fea8d', 42161: '0x0c06ccf38114ddfc35e07427b9424adcca9f44f8', 8453: '0xbf6e2966a9c3d99c9e4d069e04f7bdb9c8aa762c' } },
  { currency: 'EUR', symbol: 'EURe', name: 'Monerium EURe', chains: { 1: '0x3231cb76718cdef2155fc47b5286d82e6eda273f', 137: '0x18ec0a6e18e5bc3784fdd3a3634b31245ab704f6' } },
  { currency: 'EUR', symbol: 'EURS', name: 'STASIS EURO', chains: { 1: '0xdb25f211ab05b1c97d595516f45794528a807ad8', 137: '0xe111178a87a3bff0c8d18decba5798827539ae99' } },
  { currency: 'EUR', symbol: 'EURØP', name: 'EURØP (Schuman)', chains: { 1: '0x888883b5f5d21fb10dfeb70e8f9722b9fb0e5e51', 137: '0x888883b5f5d21fb10dfeb70e8f9722b9fb0e5e51', 43114: '0x8835a2f66a7aaccb297cb985831a616b75e2e16c', solana: 'euro5sNHrZC2wu2RoLvy6xxoVMc3Qnd1vjxoWf4MftA' } },
  { currency: 'EUR', symbol: 'EURR', name: 'StablR Euro', chains: { 1: '0x50753cfaf86c094925bf976f218d043f8791e408', solana: 'HViRSvsTpwubWHevjSPxNB22Fg3kdzXtedfQXmMoHtoZ' } },
  { currency: 'JPY', symbol: 'GYEN', name: 'GMO Yen', chains: { 1: '0xc08512927d12348f6620a698105e1baac6ecd911', 10: '0x589d35656641d6ab57a545f08cf473ecd9b6d5f7', 42161: '0x589d35656641d6ab57a545f08cf473ecd9b6d5f7', 130: '0xad173f5b5fe39dd1183a0d3c49c57629a574c36f' } },
  { currency: 'JPY', symbol: 'JPYSC', name: 'JPYSC (Shinsei Trust)', chains: { 1: '0x6781d5631bfe47432b089e64e3eab3b6edd26177' } },
  { currency: 'SGD', symbol: 'XSGD', name: 'XSGD (StraitsX)', chains: { 1: '0x70e8de73ce538da2beed35d14187f6959a8eca96', 43114: '0xb2f85b7ab3c2b6f62df06de6ae7d09c010a5096e', 137: '0xdc3326e71d45186f113a2f448984ca0e8d201995', 8453: '0x0a4c9cb2778ab3302996a34befcf9a8bc288c33b', solana: '71S9cppWipeUEQDFngYwxjoxB6Sz1MUqX72byLsVYJqy' } },
  { currency: 'KRW', symbol: 'KRW1', name: 'KRW1', chains: { 1: '0xb83fc84df7028251066c25f5d61d12fd9d9c8be4' } },
  { currency: 'KRW', symbol: 'KRWQ', name: 'KRWQ', chains: { 1: '0xc00db6b41473d065027f5ed6fada20fde75f142e', 8453: '0x370923d39f139c64813f173a1bf0b4f9ba36a24f' } },
  { currency: 'HKD', symbol: 'HKDAP', name: 'HKD At Par (Anchorpoint)', chains: { 1: '0x87622385f960fccb3121d6d0a9513bd1d9bed6ca' } },
  { currency: 'MXN', symbol: 'MXN₮', name: 'Tether MXN', chains: { 1: '0xed03ed872159e199065401b6d0d487d78d9464aa' } },
  // BRZ: the Superchain's list (Ethereum, Base, OP Mainnet); on BNB Chain and Polygon as Transfero's page names it
  { currency: 'BRL', symbol: 'BRZ', name: 'Brazilian Digital (Transfero)', chains: { 1: '0x01d33fd36ec67c6ada32cf36b31e88ee190b1839', 8453: '0xe9185ee218cae427af7b9764a011bb89fea761b4', 10: '0xe9185ee218cae427af7b9764a011bb89fea761b4', 137: '0x4ed141110f6eeeaba9a1df36d8c26f684d2475dc' } },
  // MXNB: docs.bitso.com/juno/docs/mxnb-on-arbitrum; the same contract stands on the other chains
  { currency: 'MXN', symbol: 'MXNB', name: 'MXNB (Bitso)', chains: { 42161: '0xf197ffc28c23e0309b5559e7a166f2c6164c80aa', 1: '0xf197ffc28c23e0309b5559e7a166f2c6164c80aa', 8453: '0xf197ffc28c23e0309b5559e7a166f2c6164c80aa', 43114: '0xf197ffc28c23e0309b5559e7a166f2c6164c80aa' } },
  // EUR0: docs.usual.money, fact sheet of EUR0
  { currency: 'EUR', symbol: 'EUR0', name: 'Usual EUR', chains: { 1: '0x3c89cd1884e7bef73ca3ef08d2ef6ec338fd8e49' } },
  // IDRX: the Superchain's list for Base; the contract of BNB Chain and Polygon as Coinbase names it
  { currency: 'IDR', symbol: 'IDRX', name: 'IDRX', chains: { 8453: '0x18bc5bcc660cf2b9ce3cd51a404afe1a0cbd3c22', 56: '0x649a2da7b28e0d54c13d5eff95d3a660652742cc', 137: '0x649a2da7b28e0d54c13d5eff95d3a660652742cc' } },
  // PHPC: help pages of Coins.ph
  { currency: 'PHP', symbol: 'PHPC', name: 'Philippine Peso Coin (Coins.ph)', chains: { 137: '0x87a25dc121db52369f4a9971f664ae5e372cf69a' } },
  // VNDC (ONUS): in the lists of PancakeSwap's repository (coingecko.json)
  { currency: 'VND', symbol: 'VNDC', name: 'VNDC', chains: { 56: '0xdde5b33a56f3f1c22e5a6bd8429e6ad508bff24e' } },
  // Found missing on 30.12.2026 by the cross-check with CoinGecko's lists of the coins of a currency: DefiLlama's list has
  // some of them without their contracts, some not at all. Each contract was read on its chain (name, symbol, amount).
  // EURAU: allunity.com/llms.txt names the contract, the same on every chain; CHFAU: Coinbase's page of the coin
  { currency: 'EUR', symbol: 'EURAU', name: 'AllUnity EUR', chains: { 1: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 10: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 56: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 137: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 5042: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 8453: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', 42161: '0x4933a85b5b5466fbaf179f72d3de273c287ec2c2', solana: '9pCWprxbZMW2rYSMhPTeoyLMV2sN2WJqshdT7DQVt6hS' } },
  { currency: 'CHF', symbol: 'CHFAU', name: 'AllUnity CHF', chains: { 1: '0xbd4dfc058eb95b8de5ceaf39966a1a70f5556f78', 137: '0xbd4dfc058eb95b8de5ceaf39966a1a70f5556f78', 5042: '0xc6df1b92a6ae61a27059c41e541a91ce8dcb1605', 8453: '0xbd4dfc058eb95b8de5ceaf39966a1a70f5556f78', solana: '3GJfXJvPcjuAu6VQZmcs9pAXQau8nz3z88CCpBztgQSv' } },
  { currency: 'EUR', symbol: 'EURA', name: 'EURA (Angle)', chains: { 56: '0x12f31b73d812c6bb0d735a218c086d44d5fe5f89', 8453: '0xa61beb4a3d02decb01039e378237032b351125b4' } },
  { currency: 'EUR', symbol: 'EUROT', name: 'Token Teknoloji A.Ş. EURO', chains: { 137: '0x14eb40fb7900185c01adc6a5b8ac506d8a600e3c', 43114: '0x14eb40fb7900185c01adc6a5b8ac506d8a600e3c' } },
  { currency: 'EUR', symbol: 'jEUR', name: 'Jarvis Synthetic Euro', chains: { 1: '0x0f17bc9a994b87b5225cfb6a2cd4d667adb4f20b', 56: '0x23b8683ff98f9e4781552dfe6f12aa32814924e8', 137: '0x4e3decbb3645551b8a19f0ea1678079fcb33fb4c', 8453: '0x4154550f4db74dc38d1fe98e1f3f28ed6dad627d' } },
  // (JPYC: the older contract is still in use beside the one of the licensed coin)
  { currency: 'JPY', symbol: 'JPYC', name: 'JPY Coin (JPYC, erster Vertrag)', chains: { 1: '0x431d5dff03120afa4bdf332c61a6e1766ef37bdb', 137: '0x431d5dff03120afa4bdf332c61a6e1766ef37bdb', 43114: '0x431d5dff03120afa4bdf332c61a6e1766ef37bdb' } },
  { currency: 'JPY', symbol: 'GYEN', name: 'GMO Yen', chains: { solana: 'Crn4x1Y2HUKko7ox2EZMT6N2t2ZyH7eKtwkBGVnhEq1g' } },
  { currency: 'CNY', symbol: 'AxCNH', name: 'AxCNH (AnchorX)', chains: { 1: '0x2925ac3be7d585874b88ea51ed50add376ad8239' } },
  { currency: 'IDR', symbol: 'IDRX', name: 'IDRX', chains: { solana: 'idrxZcP8xiKkYk6XGD4uz1dxEYCWSgKDHqgjsBbwDur' } },
  { currency: 'KRW', symbol: 'KRW1', name: 'KRW1', chains: { 137: '0xa5a7b3933b89d386f1cc2efb9c932cc1dd08ed45', 5042: '0x303dbb88ba14626c7a927e983b73267c575315f7', 43114: '0x45617d14ff85f0f93ac9ab33f4344e87ea6669fd' } },
  { currency: 'MXN', symbol: 'eMXN', name: 'Telcoin MXN', chains: { 137: '0x68727e573d21a49c767c3c86a92d9f24bd933c99' } },
  { currency: 'MXN', symbol: 'wMXN', name: 'Mexican Peso (Ripio)', chains: { 999: '0x337e7456b420bd3481e7fa61fa9850343d610d34', 5042: '0x337e7456b420bd3481e7fa61fa9850343d610d34' } },
  { currency: 'ARS', symbol: 'wARS', name: 'Argentine Peso (Ripio)', chains: { 999: '0x0dc4f92879b7670e5f4e4e6e3c801d229129d90d', 5042: '0x0dc4f92879b7670e5f4e4e6e3c801d229129d90d' } },
  { currency: 'BRL', symbol: 'wBRL', name: 'Brazilian Real (Ripio)', chains: { 999: '0xd76f5faf6888e24d9f04bf92a0c8b921fe4390e0', 5042: '0xd76f5faf6888e24d9f04bf92a0c8b921fe4390e0' } },
  { currency: 'CLP', symbol: 'wCLP', name: 'Chilean Peso (Ripio)', chains: { 999: '0x61d450a098b6a7f69fc4b98ce68198fe59768651', 5042: '0x61d450a098b6a7f69fc4b98ce68198fe59768651' } },
  { currency: 'COP', symbol: 'wCOP', name: 'Colombian Peso (Ripio)', chains: { 999: '0x8a1d45e102e886510e891d2ec656a708991e2d76', 5042: '0x8a1d45e102e886510e891d2ec656a708991e2d76' } },
  { currency: 'PEN', symbol: 'wPEN', name: 'Peruvian Sol (Ripio)', chains: { 999: '0x4f34c8b3b5fb6d98da888f0fea543d4d9c9f2ebe', 5042: '0x4f34c8b3b5fb6d98da888f0fea543d4d9c9f2ebe' } },
  // wUYU: CoinGecko's page of the coin (uruguayan-peso); made like wARS, wBRL, wMXN … of the same issuer, on the same chains
  { currency: 'UYU', symbol: 'wUYU', name: 'Uruguayan Peso (Ripio)', chains: { 1: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602', 8453: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602', 56: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602', 137: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602', 999: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602', 5042: '0x0b16f64948468a54ab3736a5da1a8eb83d46d602' } },
  { currency: 'SGD', symbol: 'XSGD', name: 'XSGD (StraitsX)', chains: { 42161: '0xe333e7754a2dc1e020a162ecab019254b9dab653' } },
  { currency: 'TRY', symbol: 'TRYB', name: 'BiLira', chains: { 5042: '0xfb0705023603dc86325b83d9ff6b0da7921fec17' } },
  { currency: 'TRY', symbol: 'wiTRY', name: 'Wrapped iTRY (verzinste Lira)', grows: true, chains: { 1: '0xe346c29b5b60ef870b9724c57ccfbbc631e47dee', 4663: '0x15b271d9012b5820fc42b1c495b4c1e206547de5' } },
];

/** Contracts of the open lists that stay out, by "chain:address", and why. */
export const NOT_LISTED: Readonly<Record<string, string>> = {
  '1:0xc581b735a1688071a1746c968e0798d642ede491': 'EURT: Tether nimmt ihn seit dem 27.11.2025 nicht mehr zurück',
  '137:0x7bdf330f423ea880ff95fc41a280fd5ecfd3d09f': 'EURT: wie oben',
  '1:0x6e109e9dd7fa1a58bc3eff667e8e41fc3cc07aef': 'CNH₮: Tether hat ihn eingestellt, seit Juli 2026 fehlt er in seiner Übersicht (DefiLlama)',
  '8453:0x043eb4b75d0805c43d7c834902e335621983cf03': 'CADC (Deprecated): der alte Vertrag, abgelöst durch 0x5e63…b5e4',
};

/** Tokens that bear the name of a dollar and are none, by "chain:address". */
export const NOT_DOLLARS: Readonly<Record<string, string>> = {
  '1:0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0': 'FRAX: heißt seit der Umbenennung so, ist der frühere Anteils-Token FXS',
  '56:0xe48a3d7d0bc88d552f730b62c006bc925eadb9ee': 'FRAX: wie oben',
  '42161:0x9d2f299715d94d8a7e6f5eaa8e654e8c74a988a7': 'FRAX: wie oben',
};

/**
 * Dollars no open list names on their chain, by "chain:address", and what proves them (scripts/dollar-nachweis.ts), each
 * read on its chain on 31.12.2026. Looked at that day and left out, because nobody answers for them: USAD, AIUSD and BtcUSD
 * on Base, AXD on Avalanche, USDR "Ring USD" on Ethereum (DefiLlama leaves it out of Ring's own money on purpose).
 */
export const HAND_DOLLARS: Readonly<Record<string, string>> = {
  '1:0x956f47f50a910163d8bf957cf5846d573e7f87ca': 'FEI: aufgegeben, aber 0x7842186CDd11270C4Af8C0A99A5E0589c7F249ce gibt für 1 FEI 1 DAI (2,77 Mio. DAI lagen darin, 4,1 Mio. FEI sind ausgegeben)',
  '1:0xa3fe5c7596024e6811e14f029937d5bd8ae485b3': 'thUSD (Theo): DefiLlama-Adapters, projects/theo-network-thusd nennt die Reserven (thBILL, USDC, abgesichertes Gold)',
  '10:0x1217bfe6c773eec6cc4a38b5dc45b92292b6e189': 'oUSDT: Hyperlanes Register (warp_routes/oUSDT), hinterlegt mit USDT auf Ethereum (300.242) und Celo',
  '56:0x4268b8f0b87b6eae5d897996e6b845ddbd99adf3': 'axlUSDC: Axelars Gateway 0x304acf330bbE08d1e512eefaa92F6a57871fD895 nennt den Vertrag (tokenAddresses)',
  '137:0xa3fa99a148fa48d14ed51d610c367c61876997f1': 'miMATIC (MAI): der Dollar von QiDao, DefiLlama-Adapters, projects/qidao (mit Umtausch-Vertrag)',
  '8453:0x1217bfe6c773eec6cc4a38b5dc45b92292b6e189': 'oUSDT: wie auf OP Mainnet',
  '43114:0x9a5926fd88f747c357738b1e82afb46ab80f0a6b': 'USAT: derselbe Eigner (0x62b3a0f6ffc5efd7692053A9040fE44F9AC8c5Cb) wie beim Vertrag auf Ethereum, den DefiLlama führt',
};

/** Worth more than a dollar and every day a little more, though no list has it as such, by "chain:address", and what says so. */
export const HAND_GROWS: Readonly<Record<string, string>> = {
  '1:0x0d86883faf4ffd7aeb116390af37746f45b6f378': 'USD3 (Reserve): 1,148 Dollar je Stück am 31.12.2026; in DefiLlamas Liste auskommentiert, weil verzinst',
};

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
}

export const HAND_CURRENCIES: readonly HandCurrency[] = [
  // DefiLlama's programs: src/adapters/peggedAssets/<name>/index.ts
  { currency: 'EUR', symbol: 'EURC', name: 'Euro Coin (Circle)', chains: { 1: '0x1abaea1f7c830bd89acc67ec4af516284b1bc33c', 43114: '0xc891eb4cbdeff6e073e859e987815ed1505c2acd', 8453: '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42', 5042: '0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1', 57073: '0x7956db5b0e49d12cf9f1216bbb8f60e2d719a63f', 137: '0x8a037dbca8134ffc72c362e394e35e0cad618f85', solana: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr' } },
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
  { currency: 'CNY', symbol: 'CNH₮', name: 'Tether CNH', chains: { 1: '0x6e109e9dd7fa1a58bc3eff667e8e41fc3cc07aef' } },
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
];

/** Contracts of the open lists that stay out, by "chain:address", and why. */
export const NOT_LISTED: Readonly<Record<string, string>> = {
  '1:0xc581b735a1688071a1746c968e0798d642ede491': 'EURT: Tether nimmt ihn seit dem 27.11.2025 nicht mehr zurück',
  '137:0x7bdf330f423ea880ff95fc41a280fd5ecfd3d09f': 'EURT: wie oben',
  '8453:0x043eb4b75d0805c43d7c834902e335621983cf03': 'CADC (Deprecated): der alte Vertrag, abgelöst durch 0x5e63…b5e4',
};

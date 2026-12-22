# Sind alle ETFs, Krypto-Körbe, Aktien, Wertpapiere und Edelmetalle erfasst? (22.12.2026)

Frage des Nutzers vom 22.12.2026. Verglichen wurden die Listen der App (Stand 1.65.0) mit CoinGecko (4.012 Token der
Emittenten), Jupiters geprüfter Liste, DexScreener, DefiLlamas Pools und allen Märkten von Hyperliquid.

**Ergebnis: nein.** Es fehlten vor allem Aktien und fast alles auf Solana. Die Lücken schließt 1.66.0 (in Arbeit).

## Was fehlte, und was davon gebaut ist

Gebaut heißt: im Code auf dem Branch, `tsc` sauber, aber noch ohne neue Tests und nicht released.

| Lücke | Stand |
|---|---|
| 353 Solana-Pools mit Aktien-Token (62,8 Mio. $) standen im Pool-Finder als „Krypto“ | gebaut (`stock-tokens.ts`, `pools.ts`), jetzt 303 Pools „Aktien“ und 35 „ETF“ |
| Aktien gab es im Reiter „ETF“ gar nicht | gebaut: Gruppe „Aktien“, 376 Einträge (358 Aktien, 18 vorbörslich) |
| Emittenten Backpack, PreStocks, Tessera; xStocks auf Solana | gebaut |
| Fonds nur auf Solana (QQQ, SPY, DRAM, COPX, URA, USO …) | gebaut (Katalog hat 510 statt 483 Token) |
| X Layer: 37 verpackte xStocks mit 16 Mio. $ in Pools (DexScreener kennt die Chain nicht, CoinGecko die Hüllen nicht) | gebaut (`scripts/wrapped-xstocks.mjs`: Hülle zählt nur, wenn ihr `asset()` ein xStock aus CoinGecko ist) |
| Mantle (Fluxion): wTSLAx, wGOOGLx, wNVDAx …; HyperEVM: wNVDAx | gebaut |
| deSPXA, deJAAA (Centrifuge), thBILL, USDY, CETES, TESOURO, WTIC | gebaut |
| Gehebelte ETFs waren absichtlich weggelassen | gebaut, nur gehandelte (13), mit Warnung auf der Karte |
| Hyperliquid-Karte: 158 von 201 laufenden Märkten verborgen (Aktien, vorbörslich, Währungen) | **offen**, siehe unten |
| Coinbase auf Base: neun Token, die CoinGecko noch nicht führt | **offen**, siehe unten |
| Robinhood MNST (`0x22d8e3b004288da6da60195a17031eba47d537e7`, 68 Tsd. $), Ondo MCDon auf BNB (`0x995add4ba29a628a57930a8a185c62ca044ec090`, 59 Tsd. $) | **offen** (Robinhood: `robinhoodTokens()` aus `rwa-katalog.mjs` auch in `token-liste.mjs` nutzen) |

**Bleibt mit Absicht draußen:** Fonds nur für zugelassene Anleger (BUIDL, OUSG, USYC, Spiko, JAAA, STAC …), Chains, die die
App nicht hat (Sui, Celo, TON, Plasma, Monad: zusammen unter etwa 1 Mio. $), Pools von Metric, und Fälschungen gleichen
Namens (auf der Robinhood Chain MCD „Meridian Capital“ und NET „NetNet“, auf Ethereum GME, MSTR, FXI).

## Offen: Coinbase auf Base

SOXXc `0xb200000000000000000000efd976d1442314ec82` (440 Tsd. $), IQQc `0xb20000000000000000000054e32549296d805cb2`
(367), NOWc `0xb20000000000000000000082cd2c7801305808df` (253), WDCc `0xb2000000000000000000008fde21a1f5c69fec0b` (214),
ADBEc `0xb20000000000000000000034533ed3961f222cd4`, CRWVc `0xb200000000000000000000f111184a74720787e6`, UBERc
`0xb200000000000000000000cae20cb1446462e24c`, SNOWc `0xb2000000000000000000004acdc9a922fcfbcc7f`, GMEc
`0xb2000000000000000000007790ed6e48e06ed935` (je etwa 210). Alle in Pools von Aero (Slipstream).

**Die Echtheit ist noch nicht bewiesen.** Name, Nachkommastellen und `contractURI` (api.coinbase.com) passen zu den bekannten,
aber beides kann jeder in einen Token schreiben, auch die Adressform. Beweis wäre: dieselbe Adresse prägt bekannte und neue
Token (Absender der Transfers von 0x0; ein Versuch über `eth_getLogs` an mainnet.base.org lief in die Zeitgrenze), oder
Coinbases Metadaten nennen den Vertrag (api.coinbase.com ist in der Umgebung nicht frei), oder CoinGecko führt sie später.

## Offen: Hyperliquid

- Eine Abfrage mehr: `POST /info {"type":"perpConciseAnnotations"}` → `[[id, {category, displayName?, keywords?}], …]` für alle
  HIP-3-Märkte. Kategorien: `stocks`/`stock`, `preipo`, `fx`/`FX`, `commodities`, `indices`, `rates`, `crypto`. Ohne
  Kategorie: `io:MSFT`, `io:AMD`, `mkts:BVIV`.
- Plan: neue Arten `stock`, `preipo`, `fx` (Kind `stock`, `preipo`, `other`) in `src/hyperliquid-funds.ts`; Name aus einer
  Tabelle, sonst `stockName(ticker)`, sonst Hyperliquids Name mit Hinweis; Coins bleiben draußen; `FORMAT` in
  `src/app/hl-funds.ts` erhöhen.
- Namen, die `stockName` nicht oder falsch kennt: SKHX SK hynix (Korea), SKHY SK hynix (ADS), SMSN Samsung Electronics, USAR USA
  Rare Earth, SOFTBANK SoftBank Group, HYUNDAI Hyundai Motor, KIOXIA Kioxia, PURRDAT Hyperliquid Strategies, BIRD Smartbird,
  MINIMAX MiniMax, QNT Quantinuum, WDC Western Digital, ZHIPU Zhipu AI, STRC Strategy (Vorzugsaktie „Stretch“), BOT
  RoboStrategy, IBIDEN Ibiden, GIGADEV GigaDevice, SHAZ SharonAI, CXMT ChangXin Memory, UNITREE Unitree Robotics, SHEIN Shein,
  UMC United Microelectronics, CAMBRICON Cambricon, TWST Twist Bioscience, AMEC AMEC, RELIANCE Reliance Industries, JIO Jio
  Platforms, ICE Intercontinental Exchange, ADVANTEST Advantest, ANTH und ANT Anthropic, OAI OpenAI, OURA Oura, CIFR Cipher
  Digital, TCNT und TENCENT Tencent, XIAOMI Xiaomi, PANW Palo Alto Networks, CRWD CrowdStrike, AMAT Applied Materials, BX
  Blackstone, GEV GE Vernova, COHR Coherent, EBAY eBay, LRCX Lam Research, U Unity, CRDO Credo, NOW ServiceNow, STX Seagate,
  GLW Corning, TER Teradyne, CVX Chevron, APP AppLovin, GPRO GoPro, MELI MercadoLibre, VST Vistra, CIEN Ciena, ACN Accenture,
  NBIS Nebius, RTX RTX, SOFI SoFi.
- ETFs, die in `HL_PERP_FUNDS` fehlen: KSTR KraneShares China STAR 50, LYTE Roundhill Photonics & Optics, NCLD Roundhill Neocloud;
  gehebelt SNXX Tradr 2× Long SNDK, MUU Direxion 2× MU, NVDL 2× Nvidia; dazu VXX (VIX-Futures), VOL, BVIV
  (Bitcoin-Schwankung), DXY (Dollar-Index); Währungen EUR, GBP, JPY, KRW.
- Aktien am Spotmarkt (HyperCore) nach Token-Id: NVDAX `0x8e3a7531199e3f0d6e616a1f9edae9a3`, SKHYX
  `0xd7721f1acc95fd05516bdc5138ded7bc`, MUX `0x6679db5a5be138456cf95b1fc7e870a5`, ANTX `0x62b49ad298b4b4e1a25724612f9da220`:
  von derselben Adresse ausgegeben wie SPYX und QQQX, die die App schon als xStocks führt (geprüft mit `tokenDetails`).
  EQNVDA `0xfcf10d9a2abb0db07aba1bedffb62508`, EQMU `0x61c8a247686d0e6e2589b0b3d8a54055`, EQSPCX
  `0x112d84b7a42e962197fac264c83a982c`, EQANT `0x1247a62c5c066fe47b0ee8db7b1b9136` (EQX, wenig bekannt). SNDKX, SPCXX, TSLAX,
  AAPLX und CRCLX derselben Adresse haben keinen Handel.

## Listen neu erzeugen

Reihenfolge, alle mit demselben Ordner als Zwischenspeicher (aus dem Speicher Sekunden, frisch deutlich länger:
CoinGecko lässt nur wenige Abfragen in der Minute zu):

```bash
NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs <ordner>
NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs <ordner>
NODE_USE_ENV_PROXY=1 node scripts/solana-liste.mjs <ordner>
```

Danach `notes/aktien-etf/uebersehene-pools.ts` (Pools mit Aktien-Namen an unbekannten Adressen) und
`notes/aktien-etf/coinbase-auf-base.mjs` ansehen.

## Quellen

CoinGecko, Jupiter, DexScreener, DefiLlama, Hyperliquid (22.12.2026).
Backpack: <https://learn.backpack.exchange/articles/what-is-backpack-securities>. PreStocks:
<https://solanacompass.com/projects/prestocks>, <https://sacra.com/c/prestocks/>. Tessera:
<https://www.coingecko.com/en/categories/tokenized-pre-ipo-stocks>. Der Hinweis zu Centrifuge (`RWA_ISSUERS.centrifuge`)
ist nicht mit einer Quelle belegt.

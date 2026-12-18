# Farming-Analyse (Stand 18.12.2026 abends, nicht abgeschlossen)

Frage des Nutzers: Welche DEXe auf den Chains der App zahlen konzentrierten Positionen einen eigenen Reward-Token (wie
Aero)? Ziel: alle tragfähigen Farmen in den Bot einbauen, mit APR je Range im Pool-Finder. Regel: nichts Ungeprüftes
(jede Adresse an der Chain, jeder Selektor gegen den Bytecode, Zahlen mit Quelle und Datum).

## Kandidaten aus DefiLlama (yields.llama.fi/pools, 18.12.2026)

Gezählt: Pools auf Chains der App mit `apyReward > 0`, je Projekt. „Rewards im Jahr“ = Σ TVL × apyReward. Skripte:
`notes/farming-skripte/analyse1.js` (Rangliste) und `analyse2.js <projekt …>` (Einzelheiten); sie lesen `pools.json`
aus ihrem Ordner (nicht im Repo, `curl -o notes/farming-skripte/pools.json https://yields.llama.fi/pools`).

| DEX (DefiLlama) | Chain | Pools mit Rewards | TVL | Rewards im Jahr | Reward-Token | Stand im Bot |
|---|---|---|---|---|---|---|
| aero-slipstream | Base u. a. | 245 | 107,8 Mio. $ | 125,7 Mio. $ | AERO | drin |
| fables | Robinhood | 23 | 2,65 Mio. $ | 10,7 Mio. $ (TVL-gewichtet ~400 %) | `0xb63d…8106` | offen |
| pharaoh-v3 | Avalanche | 6 | 11,3 Mio. $ | 7,3 Mio. $ | PHAR | drin (1.12.0) |
| nest-cl | HyperEVM | 31 | 20,4 Mio. $ | 6,6 Mio. $ | NEST `0x07c5…3035` | offen |
| ramses-cl-v2 | HyperEVM | 19 | 1,8 Mio. $ | 2,9 Mio. $ | RAM | drin (Ramses V3, 1.25.0) |
| CAKE-Farmen (MasterChef V3) | BNB Chain | 54 (an der Chain, DefiLlama führt PancakeSwap auf BNB Chain nicht) | – | ~3.100 CAKE am Tag | CAKE | **in 1.31.0 released** (Bot, Trader, Pool-Finder mit APR je Range; Fork-Test grün) |
| kittenswap-algebra | HyperEVM | 4 | 0,45 Mio. $ | 0,62 Mio. $ | KITTEN `0x6182…9364` | offen |
| blackhole-clmm | Avalanche | 13 | 1,1 Mio. $ | 0,47 Mio. $ | BLACK | drin (1.13.0) |
| supernova-cl | Ethereum | 5 | 0,36 Mio. $ | 163 Mio. $ (APR bis 85.000 %, unplausibel, prüfen) | SUPER `0x00Da…0c78` | offen |
| hybra-v4 | HyperEVM | 13 | 0,37 Mio. $ | 0,28 Mio. $ | `0x067b…a9C8` | offen |
| thena-integral | BNB Chain | 10 | 0,5 Mio. $ | 0,20 Mio. $ | THE | drin (1.13.0) |
| alien-base-v3 | Base | 8 | 0,34 Mio. $ | 0,06 Mio. $ | ALB | offen (Hinweis: Rewards evtl. nur für ALM-/LP-Token) |
| alandale-v3 | Robinhood | 4 | 0,12 Mio. $ | 0,04 Mio. $ | `0xD1e8…AEeA` | offen |
| arrowfarm | Robinhood | 2 | 0,05 Mio. $ | 0,26 Mio. $ | `0x416D…7148` | offen (fremde Farm für LP anderer DEXe) |
| Hydrex | Base | nicht bei DefiLlama gefunden | – | – | – | offen (Algebra mit Voter, Skripte t1/t2) |

Nicht als Farm gezählt: Merkl-Kampagnen an einzelnen Uniswap-/SushiSwap-Pools (holt der Ernte-Bot ab), Curve, Convex,
Lending, Vaults. Project X und HyperSwap (HyperEVM) haben laut DefiLlama keine Rewards.

## Befunde an der Chain

- **CAKE (BNB Chain):** MasterChef V3 `0x556B…d59e`, CAKE `0x0E09…cE82`; Ethereum, Base, Arbitrum ohne laufende Farmen
  (Einzelheiten in CLAUDE.md „WIP 1.31.0“). Fork-Test `npm run e2e:pancake-farm-fork` grün.
- **Stolperstein Fork-Tests:** Die bekannten anvil-Testschlüssel haben auf echten Chains EIP-7702-Delegationen an
  Sweeper-Verträge (Code `0xef0100…`); deren `onERC721Received` leitet ein NFT weiter, `safeTransferFrom` an die
  Test-Wallet revertiert dann ohne Fehlertext. Im Fork deshalb `anvil_setCode(wallet, '0x')`.
- Die übrigen Kandidaten sind an der Chain noch nicht fertig geprüft (Teilergebnisse in `notes/farming-skripte/t*.js`).

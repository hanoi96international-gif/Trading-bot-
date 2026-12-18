# Farming-Analyse (Stand 18.12.2026 nachts, nicht abgeschlossen)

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
| fables | Robinhood | 23 | 2,65 Mio. $ | 10,7 Mio. $ (TVL-gewichtet ~400 %) | FABLES `0xb63d…8106` | **in Arbeit** (Branch `claude/wizardly-maxwell-lyk1it`: Bot, Trader, Pool-Finder, Fork-Test; noch nicht released) |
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
- **Fables (Robinhood Chain, 4663), geprüft am 18.12.2026:** ve(3,3)-DEX auf Uniswap V4 (PoolManager `0x8366…0951`).
  Pools mit dynamischer Gebühr (Schlüssel-Gebühr `0x800000`) und Hook; der Hook führt ein ERC-6909-Buch: eine Position
  ist eine Range (Pool, Ticks) mit Anteilen (1 Anteil = 1 Einheit Liquidität), **kein NFT**. `rangeId =
  keccak256(abi.encode(poolId, tickLower, tickUpper))`. Einzahlen mit ERC-20-Freigabe an den Hook, Abziehen nie
  gesperrt (entstakt selbst und bucht die Gebühren), `claimFees` zahlt die gebuchten Gebühren abzüglich einer
  Claim-Gebühr (ungestaked). Gestakte Anteile bleiben im Wallet; ihre Gebühren gehen an die Voter, das Wallet
  verdient FABLES. Staken nur, wenn der Gauge verdient (`isGaugeEarning` am Ballot-Gate `0x7157…338e`). Zwei
  Generationen Hooks: 9 alte (staken mit 4 Argumenten, z. B. USDG/GLD `0xB608…a080`), 4 neue (5 Argumente, z. B.
  USDG/cbBTC `0x08E5…A080`); Liste in `src/fables.ts`, Registry `0x159a…3ef3` (`activePools`). Hook-Flags
  beforeInitialize und beforeSwap (`0x2080`), ohne Return-Delta: Tausche über den UniversalRouter wie in jedem V4-Pool.
  FABLES: stündliche Merkle-Wurzeln am Stream `0x4aa5…a14c`, Beweise für alle Wallets in einer Datei
  (`fables-proofs.s3.amazonaws.com/stream/latest.json`), `claim(kind 0, wallet, cumulative, proof)` prägt FABLES
  ins Wallet (geprüft mit einer echten Wallet aus der Datei auf dem Fork). Laut fables.fi ist die Ausschüttung
  min(Anteil an der Ausschüttung im Bereich, Fee Credits aus den eigenen gestakten Gebühren × Faktor); „Actual rewards
  can be below the displayed APR, including zero“. Indexer `POST www.fables.fi/api/indexer` (`op: ranges`) nennt die
  Ranges eines Wallets. **Kein CORS** bei S3 und www.fables.fi: Die Web-App kann FABLES nicht abholen und Positionen
  nicht suchen (Android und Rechner-Bot schon). DefiLlama `fables`: 24 Zeilen, `apyReward` = Durchschnitt im Bereich
  (gleich für jede Breite); Pools mit nativem ETH sind (noch) nicht für den Bot.
  Fork-Test `npm run e2e:fables-fork`: Anlegen und Staken (neuer Hook), Rebalance über den Rechner-Bot, Compound der
  Gebühren und Rebalance mit Staken (alter Hook), Abholen/Verringern/Erhöhen, FABLES-Claim.
- Die übrigen Kandidaten sind an der Chain noch nicht fertig geprüft (Teilergebnisse in `notes/farming-skripte/t*.js`).

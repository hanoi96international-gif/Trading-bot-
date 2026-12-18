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
| fables | Robinhood | 23 | 2,65 Mio. $ | 10,7 Mio. $ (TVL-gewichtet ~400 %) | FABLES `0xb63d…8106` | **in Arbeit** (Bot, Trader, Pool-Finder, Fork-Test; geplant als 1.34.0) |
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

## Fables (Robinhood Chain), geprüft am 18.12.2026

Quellen: Verträge an der Chain (rpc.mainnet.chain.robinhood.com), Selektoren aus dem Bytecode über
api.openchain.xyz, DefiLlama-Adapter `src/adaptors/fables/index.js` und `math.js` (yield-server, master), Code und
Doku der Seite www.fables.fi (Bundles unter `/assets/`), Dateien unter fables-proofs.s3.amazonaws.com. Skripte in
`notes/farming-skripte/fables/` (CommonJS, `NODE_USE_ENV_PROXY=1 node <datei>.cjs`).

**Aufbau (anders als Aero/CAKE):** Uniswap-V4-Pools (PoolManager `0x8366…0951`, StateView `0xf333…673b`, wie in
`dexes.ts`) mit einem Fables-Hook. Der Hook hat nur `beforeInitialize` und `beforeSwap` (Adressbits `0x2080`, keine
„returns delta“-Rechte) und setzt die dynamische Gebühr (`fee` = `0x800000`, gerade 0,6 % im Pool `0xfed6…`, Deckel
`maxFee` 5 %). **Derselbe Hook führt das Buch der Positionen:** Eine Position ist kein NFT, sondern ein Anteil an einer
Range (ERC-6909 im Hook, Id `rangeId(poolId, tickLower, tickUpper)`, ein Anteil = eine Einheit Liquidität). Der Hook
hält die Liquidität selbst im PoolManager.

- Hooks: `0x08E5…a080` (die meisten der 88 Pools, `NativeNotSupported`), dazu eigene Hooks einzelner Pools, z. B.
  ETH/USDG `0x06a8…6080` (natives ETH, eigener Code mit `weth()`). Liste: Registry `0x159a…ef3`
  `activePools()` → (PoolKey, poolId, active), 88 aktiv.
- Funktionen am Hook (Selektor im Bytecode, Name aus openchain): `deposit(key,tl,tu,liquidity,amount0Max,amount1Max,
  deadline)`, `withdraw(key,tl,tu,liquidity,to,amount0Min,amount1Min,deadline)`, `withdrawAndClaim(…, uint16 maxClaimFeeBps)`
  (nur Haupt-Hook), `claimFees(key,tl,tu,to,uint16 maxClaimFeeBps)`, `stake(key,tl,tu,liquidity)` (ETH-Hook) bzw.
  `stake(key,tl,tu,liquidity,uint256)` (Haupt-Hook; echte Aufrufe mit 0), `unstake(key,tl,tu,liquidity)`,
  `rangeId`, `rangeKey(id)`, `userPosition(id,user)`, ERC-6909 `balanceOf`/`transfer`/`approve`/`setOperator`.
  Echte Transaktionen dekodiert: `stake` 150.822 Gas, `withdrawAndClaim` 193.371, `claimFees` 221.420.
- Token gehen beim Einzahlen direkt vom Wallet an den PoolManager (ERC-20-Freigabe an den Hook, kein Permit2).
- Lens `0xE44c…ED6c` (aus dem Code der Seite): `userRanges(hook, owner, ids)` gibt je Range Key, Ticks, `shares`,
  `staked`, offene Gebühren, Beträge, im Bereich ja/nein; an der Chain gelesen.
- **Gestakt** heißt: Die Anteile bleiben im Wallet (`balanceOf` unverändert), alle Swap-Gebühren gehen an die Voter, die
  Position verdient FABLES. **Ungestakt** behält sie die Gebühren abzüglich der Claim-Fee (`claimFeeBps` 1000 = 10 %).
  Staken geht nur, wenn der Voter `0x7157…338e` den Gauge als `isGaugeEarning(poolId)` führt.
- **FABLES-Rewards:** wöchentliches Budget (Stream `0x4aa5…a14c` `weeklyBudget(2971)` = 9.298.827 FABLES; Epoche 2971
  läuft bis Di 22.12.2026), je Pool aus `fables-proofs.s3.amazonaws.com/budgets/<woche>.json` (`lpBudgets`, `refDepth`,
  `refTick`; ETH/USDG 2,47 Mio. FABLES in der Woche). Stündlich verteilt auf die im Bereich gestakte Liquidität (laut
  Doku über „Fee Credits“: höchstens der Anteil am Bereich, begrenzt durch die erzeugten Gebühren × Multiplikator), unter
  `refDepth` anteilig weniger. Abholen je **Wallet** über alle Positionen: Stream `claim(uint8 kind, uint256 id, uint256
  cumulative, bytes32[] proof)`, `kind` 0 = Wallet (`id` = Adresse als Zahl), 1 = veFABLES-Lock; zahlt
  `cumulative − claimedOf(keyOf(kind,id))`, gemintet vom Minter `0x3c16…d422`. Beweise in
  `…/stream/latest.json` (2,6 MB, alle Blätter), Blatt = `keccak256(keccak256(abi.encode(uint8,uint256,uint256)))`,
  Beweis mit sortierten Paaren. Geprüft: 200 Blätter gegen die Wurzel, Wurzel = `rootAt(rootCount−1)` (stündlich neu),
  `keyOf` wie berechnet. Echter Claim: 94.472 Gas.
- Preis FABLES laut Budgetdatei (`meta.fablesUsd1e18`): 0,0109 $.
- **CORS:** www.fables.fi und das S3-Bucket schicken keinen `Access-Control-Allow-Origin`: Die iPhone-Web-App kann
  Beweise, Budgets und den Indexer nicht lesen (nur die Android-App und der Rechner-Bot).
- Ein Forken der Robinhood Chain scheiterte früher an Aero (ArbSys); für Fables noch nicht versucht.

**Folgen für den Einbau:** eigener Positionstyp (Range-Anteile am Hook statt NFT), Rebalance = `unstake` →
`withdrawAndClaim` → Tausch → `deposit` → `stake`; FABLES wie Merkl über Beweise abholen; APR je Range aus Budget und
gestakter Tiefe (Indexer `www.fables.fi/api/indexer?op=stakeddepth`). Pools mit nativem ETH brauchen einen eigenen Weg.

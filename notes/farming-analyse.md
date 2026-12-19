# Farming-Analyse (Stand 19.12.2026, alle Kandidaten der Liste geprüft)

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
| fables | Robinhood | 23 | 2,65 Mio. $ | 10,7 Mio. $ (TVL-gewichtet ~400 %) | FABLES `0xb63d…8106` | drin (1.34.0) |
| pharaoh-v3 | Avalanche | 6 | 11,3 Mio. $ | 7,3 Mio. $ | PHAR | drin (1.12.0) |
| nest-cl | HyperEVM | 31 | 20,4 Mio. $ | 6,6 Mio. $ | NEST `0x07c5…3035` | drin (1.36.0, siehe unten) |
| ramses-cl-v2 | HyperEVM | 19 | 1,8 Mio. $ | 2,9 Mio. $ | RAM | drin (Ramses V3, 1.25.0) |
| CAKE-Farmen (MasterChef V3) | BNB Chain | 54 (an der Chain, DefiLlama führt PancakeSwap auf BNB Chain nicht) | – | ~3.100 CAKE am Tag | CAKE | **in 1.31.0 released** (Bot, Trader, Pool-Finder mit APR je Range; Fork-Test grün) |
| kittenswap-algebra | HyperEVM | 4 | 0,45 Mio. $ | 0,62 Mio. $ | KITTEN `0x6182…9364` | drin (1.37.0, siehe unten) |
| blackhole-clmm | Avalanche | 13 | 1,1 Mio. $ | 0,47 Mio. $ | BLACK | drin (1.13.0) |
| supernova-cl | Ethereum | 5 | 0,36 Mio. $ | DefiLlama 163 Mio. $ (Rechenweise, siehe unten), an der Chain ≈ 80 Tsd. $ (≈ 218 $ am Tag) | NOVA `0x00Da…0c78` | drin (1.39.0, siehe unten) |
| hybra-v4 | HyperEVM | 13 | 0,37 Mio. $ | 0,28 Mio. $ | HYBR `0x067b…a9C8` (als rHYBR) | drin (1.38.0, siehe unten) |
| thena-integral | BNB Chain | 10 | 0,5 Mio. $ | 0,20 Mio. $ | THE | drin (1.13.0) |
| alien-base-v3 | Base | 8 | 0,34 Mio. $ | 0,06 Mio. $ | ALB | **weggelassen:** ALB nur für Bunni-LP-Token (ERC-20), nicht für NFT-Positionen (siehe unten) |
| alandale-v3 | Robinhood | 5 | 0,14 Mio. $ | 0,045 Mio. $ | LUTE `0xD1e8…AEeA` | drin (1.40.0, wie Nest: LUTE für die Wallet über den Server von Alandale, siehe unten) |
| arrowfarm | Robinhood | 2 | 0,05 Mio. $ | 0,26 Mio. $ | `0x416D…7148` | **weggelassen:** ARROWFARM nur für Anteile der eigenen CLM-Vaults (siehe unten) |
| Hydrex | Base | nicht bei DefiLlama gefunden | – | – | oHYDX | **weggelassen:** oHYDX nur für ICHI-Vault-Anteile, klassische LP-Token und Lending-Vaults; NFT-Positionen ohne Rewards und meist ohne Gebühren (siehe unten) |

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

## Nest CL (HyperEVM), geprüft am 19.12.2026

Eingebaut in 1.36.0 (`src/nest.ts`, DEX `nest-cl`, Fork-Test `npm run e2e:nest-fork`). Alles an der Chain bzw. am
Server von Nest geprüft (nur lesen; Unterschriften und Abholung nur auf einem Fork):

- **Verträge:** Position-Manager `0xEAF58788a405F3253814b4559391a22bE8616250`, SwapRouter
  `0xaA26B8e5Cadd04430c32787eCC3AA325e99681e9`, QuoterV2 `0xBea20609A4772311c5b81F814Cd4f9ECaEF5DFAd`; alle drei
  melden `factory()` = `0xF77Bd082c627aA54591cF2f2EaA811fd1AB3b1F3` (Pool-Deployer `0x6012…3Fec`). Selektoren gegen
  den Bytecode: `mint` 0x9cc1a283 (Algebra 1.x, ohne Deployer), `exactInputSingle` 0xbc651188, Quoter
  `quoteExactInputSingle((tokenIn, tokenOut, amountIn, limitSqrtPrice))` 0x5e5e6e0f (gibt `sqrtPriceX96After`).
- **Pools:** Algebra Integral (`globalState` mit sechs Feldern, `fee()` des Plugins), ein Pool je Paar
  (`poolByPair`). WHYPE/USDC `0xBE512f5881b85c48D9C17BC5bb2bE047d156D696` (Tick-Spacing 5, `fee()` 1000,
  `communityFee` 1000 = alle Gebühren an die Voter). Für den Tausch der NEST: NEST/WHYPE `0x535F…3Fa`, NEST/USDC
  `0xdb54…8D`; NEST/USD₮0 gibt es nicht.
- **NEST:** `0x07c57E32a3C29D5659bda1d3EFC2E7BF004E3035`. Positionen bleiben im Wallet (kein Staken) und verdienen
  NEST, solange der Preis in ihrer Range ist; gezählt vom Server von Nest („Blaze“) für die ganze Wallet.
- **Abholen:** `GET https://app.usenest.xyz/api/blaze/claim/claim-data?publicAddress=<adresse>` (CORS `*`) gibt
  `{user, amount, timestamp, day, identifier, signature}`: `amount` ist der Gesamtbetrag seit Beginn (wächst mit jeder
  Abfrage), `timestamp` die Frist (jetzt + 1 h); HTTP 400 „User has no points to claim“ für Wallets ohne NEST. Vertrag
  `GaugeRewarder` (Proxy `0xfF0124cf664240e5573282511042d7033C3f22eA`, `token()` = NEST, `claimed(user)`, Unterzeichner
  im Speicherplatz 0x100, gefunden mit `debug_traceCall`/prestateTracer auf einem Fork). EIP-712 aus einer echten
  Unterschrift zurückgerechnet: Domain `{name: 'GaugeRewarder', version: '1', chainId: 999, verifyingContract}`, Typ
  `Claim(address user,uint256 totalAmount,uint256 deadline)`. Mit `identifier` null passt die Unterschrift zu
  `claim(uint256,uint256,bytes)` (0x5eddd157; `eth_call` aus einer echten Wallet ging durch, 103.534 Gas); die Form
  `claim(uint256,uint256,bytes32,bytes)` (0xbbfe899f) mit Null lehnt der Vertrag ab (`InvalidSignature()`).
- **Meldungen:** Die Seite von Nest meldet jede Transaktion an
  `https://app.usenest.xyz/api/listener/api/transaction-notification/` (`v3-liquidity?transactionHash&chainId`,
  `v3-decrease-liquidity?…&poolAddress&chainId`, `v3-burn?…`, `claim?claimTransaction&chainId`); der Server liest dann
  den Beleg (bei falschem Hash „Failed to sync V3 liquidity transaction“). Die App meldet wie die Seite.
- **DefiLlama:** Projekt `nest-cl` (36 Pools am 19.12.2026, `apyBase` leer, `apyReward` z. B. WHYPE/USDC 41,6 %,
  `poolMeta` = Gebühr), Chain „Hyperliquid L1“; Logo-Slug `nest-cl`.
- **Grenzen:** NEST gelten je Wallet für alle Nest-Positionen (ein Compound zieht alles in eine Position); ohne
  Antwort des Servers keine Abholung (die NEST bleiben auf app.usenest.xyz abholbar); Gebühren verdient eine Position
  in Pools mit NEST nicht.

## KittenSwap (HyperEVM), geprüft am 19.12.2026

Eingebaut in 1.37.0 (DEX `kittenswap`, `KITTENSWAP_ADAPTER` in `src/dex-adapter.ts`, Fork-Test `FORK_CHAIN=999 npm run
e2e:integral-fork`). Alles an der Chain geprüft (nur lesen; Skripte `notes/farming-skripte/kitten/k1.cjs` bis `k7.cjs`,
`NODE_USE_ENV_PROXY=1 node k1.cjs <pool>`):

- **Aufbau:** Algebra Integral 1.2 wie Thena. Factory `0x5f95E92c338e6453111Fc55ee66D4AafccE661A7` (Pool-Deployer
  `0x88813b47D2687ceA50DBfd644EeFE17294E10303`, `defaultCommunityFee` 75, Init-Code-Hash `0x6244…f15c`), Position-Manager
  `0x9ea4459c8DefBF561495d95414b9CF1E2242a3E2` („Algebra Positions NFT-V2“, meldet Factory, Deployer, WHYPE und das
  Farming-Center), SwapRouter `0x4e73E421480a7E0C24fB3c11019254edE194f736` (gefunden über die Absender der Swap-Events
  der Pools; meldet Factory, Deployer und WHYPE). Selektoren gegen den Bytecode: `mint` mit Deployer 0xfe3f3be7,
  `exactInputSingle` mit Deployer 0x1679c792, `approveForFarming`, `farmingApprovals`, `tokenFarmedIn`.
- **Kein Quoter** gefunden (der Besitzer der Factory ist ein Vertrag mit Nonce 1; kein Explorer erreichbar). Die App
  rechnet Kurse mit ihrem eigenen Quoter (`scripts/quoter/SwapQuoter.sol`, jetzt mit `algebraSwapCallback` und dem
  Preis aus `globalState()`); live per `eth_call` mit State-Override: 1 WHYPE → 66,06 USDC, 1 USDC → 0,01513 WHYPE.
- **Farmen:** auf den Standard-Pools (`poolByPair`, Deployer 0), `communityFee` 1000 (alle Gebühren an die Voter).
  Farming-Center `0x211BD8917d433B7cC1F4497AbA906554Ab6ee479`, Eternal Farming `0xf3b57fE4d5D0927C3A5e549CB6aF1866687e2D62`
  (`incentiveKeys(pool)` wie bei Blackhole, 65 Incentives). Key = (KITTEN, WHYPE, Pool, Nonce), z. B. WHYPE/USDC
  `0x12Df9913E9E08453440e3C4B1aE73819160b513E` Nonce 43, `minimalPositionWidth` 0, 4,66 KITTEN/s; WHYPE/KITTEN
  `0x71d1FDE797e1810711E4C9abcFcA6Ef04C266196` Nonce 33 (Pool für den Tausch der KITTEN). KITTEN
  `0x618275F8EFE54c2afa87bfB9F210A52F0fF89364` (18 Stellen).
- **Pools ohne Farm:** Für manche Paare gibt es einen zweiten Pool eines anderen Deployers, z. B. WHYPE/USDC
  `0x65818645F86F5019680Ad79Ba7606943D672A5e9` (`communityFee` 75, DefiLlama „Dynamic Fees“, gut 1 Mio. $ TVL). In
  30.000 Blöcken kam dort keine Liquidität über den Position-Manager dazu (vermutlich von einem Liquiditäts-Manager);
  wie bei Thena nicht für den Bot. Der Pool-Finder zeigt nur Pools mit `apyReward` als Bot-fähig.
- **DefiLlama:** Projekt `kittenswap-algebra` (Adapter liest den Subgraph von KittenSwap: Farmen über
  `eternalFarmings.rewardRate`, Gebühren aus `poolHourData` mal Anteil der LPs), 6 Pools am 19.12.2026, 4 mit KITTEN
  (WHYPE/USDC 245 %, WHYPE/KITTEN 48 %, WHYPE/USD₮0 41 %, WHYPE/KHYPE 0,4 %). Logo-Slug `kittenswap-algebra`.
- **Stolperstein HyperEVM:** rpc.hyperliquid.xyz und rpc.hypurrscan.io beantworten jeden Block mit dem neuesten Zustand
  (Preis eines Pools 3000 Blöcke zurück = jetzt; Multicall3 `getBlockNumber()` an einem alten Block gibt den neuesten).
  Folgen: (1) Eine Kopie mit anvil mischt Live-Zustand ein (im Fork-Test kollidierten neue echte Positionen mit den
  Nummern der Kopie: „Token already farmed“; der Test setzt deshalb `_nextId` des Position-Managers, Speicherplatz 16,
  50 Mio. weiter). (2) Der Rückblick der Gebühren-APR (`FeeGrowthReader.pastSample`, seit 1.33.0) bekam auf HyperEVM den
  heutigen Stand als den von vor einer Stunde, die Gebühren-APR von Project X, HyperSwap und Ramses dort war in den
  ersten Stunden viel zu niedrig; seit 1.37.0 prüft er mit `getBlockNumber()`, an welchem Block der Aufruf lief.


## Hybra (HyperEVM), geprüft am 19.12.2026

Eingebaut in 1.38.0 (DEX `hybra`, `HYBRA_ADAPTER` in `src/dex-adapter.ts`, Gauges in `src/hybra.ts`, Fork-Test `npm run
e2e:hybra-fork`). Quelltext: öffentliches Repo des Audits code-423n4/2025-10-hybra-finance (`ve33/contracts/CLGauge/
GaugeCL.sol`, `GaugeManager.sol`, `RewardHYBR.sol`), alles an der Chain geprüft (nur lesen; Skripte
`notes/farming-skripte/hybra/h1.cjs` bis `h11.cjs`, `NODE_USE_ENV_PROXY=1 node h1.cjs`, RPC über `HYPER_RPC`).

- **Aufbau:** Pools des ersten Aerodrome Slipstream (Pool mit `gauge()`, `stakedLiquidity`, `rewardRate`,
  `rewardReserve`, `periodFinish`, `unstakedFee`), Gauges von Blackholes ve(3,3). CL-Factory
  `0x32b9dA73215255d50D84FeB51540B75acC1324c2` (215 Pools, Tick-Spacings 1, 5, 10, 50, 100, 150, 200, 2000, dynamische
  Gebühr), Position-Manager `0xcc9E3991360229Fd13694022b9456D371f1a2568` („Hybra Position NFT“, `mint` mit 12 Feldern
  wie Aero), SwapRouter `0xbEc2Bf10B7172C8E5621569bD285E9adB1806426` (aus den Absendern der Swap-Events, `factory()` =
  CL-Factory, `exactInputSingle` wie Slipstream). Kein Quoter gefunden: der eigene Quoter der App rechnet richtig (die
  Pools rufen `uniswapV3SwapCallback`; live 1 WHYPE → 65,94 USDC).
- **Gebühren:** `unstakedFee` 1e6 (100 %): ungestakt verdient eine Position keine Gebühren; die Gebühren gestakter
  Liquidität gehen an die Voter. Eine Position verdient also nur gestakt, und nur HYBR.
- **Gauge (GaugeCL):** `deposit(tokenId)` (Freigabe des NFT an den Gauge, sammelt offene Gebühren an den Absender),
  `withdraw(tokenId, redeemType)` zahlt die Rewards beim Verlassen aus; `getReward` nur über den GaugeManager
  `0x742CAA5bA7C92ca6CFeBfD0e73c21739b3b65d5e` (`DISTRIBUTION()` des Gauges, `claimRewards(gauge, ids, redeemType)`
  durch den Besitzer). `earned(tokenId)` nur für den Einzahler (`_stakes[msg.sender]`, sonst „Not Staked“); kein
  `stakedValues`/`stakedContains`, kein Getter `periodFinish()`; Getter `rHYBR()`, `poolAddress()`, `VE()`,
  `DISTRIBUTION()`, Dauer 604800 s. Keine Mindest-Stakezeit. 67 Gauges mit 1053 gestakten NFTs (19.12.2026).
- **Rewards als rHYBR** (`0x6879db7E84C38E5F580B464D2F19E91E09f4bc98`), beim Abholen eingelöst: Typ 0 = HYBR
  (`0x067b0C72aa4C6Bd3BFEFfF443c536DCd6a25a9C8`) zum `fixedConversionRate` (8000 = 80 %, der Rest geht an gHYBR),
  Typ 1 = veHYBR mit längster Sperre, Typ 2 = gHYBR (`0x348b11cBb801fAB12834E66691b7f25fe72B8aa5`, 24 h
  Transfersperre, Abheben nur als gesperrte veNFT mit 1 % Gebühr). Der Bot nimmt Typ 0 und tauscht die HYBR; die APR
  rechnet die App deshalb mit 80 % der Emissionen (auch im Pool-Finder: DefiLlamas `apyReward` von `hybra-v4` mal 0,8).
- **Gestakte Positionen eines Wallets finden:** Die NFTs eines Gauges über `NPM.balanceOf(gauge)` und
  `tokenOfOwnerByIndex`; ob eins dem Wallet gehört, verrät nur `earned` mit dem Wallet als Absender. Dafür legt die App
  für einen `eth_call` den Code von Multicall3 an die Adresse des Wallets (State-Override): dessen Aufrufe kommen dann
  vom Wallet. Live auf beiden RPCs von HyperEVM geprüft (alle 1053 NFTs in einem Aufruf, gut 6,8 Mio. Gas; die App fragt
  je 300, ≈ 2 Mio. Gas, halbiert bei einer Ablehnung).
- **DefiLlama:** Projekt `hybra-v4`, 13 Pools mit HYBR am 18.12.2026. Logo-Slug `hybra-v4`.

## Supernova CL (Ethereum), geprüft am 19.12.2026

Eingebaut in 1.39.0 (DEX `supernova-cl`, `SUPERNOVA_ADAPTER` in `src/dex-adapter.ts`, Fork-Test `FORK_CHAIN=1 npm run
e2e:integral-fork`). Alles an der Chain geprüft (nur lesen; Skripte `notes/farming-skripte/supernova/s1.cjs` bis
`s7.cjs`, `NODE_USE_ENV_PROXY=1 node s1.cjs`), dazu DefiLlamas Adapter `src/adaptors/supernova-cl/index.js`.

- **Aufbau wie Blackhole:** Algebra Integral 1.2 mit Eternal Farming. Factory `0x44B7fBd4D87149eFa5347c451E74B9FD18E89c55`
  (Pool-Deployer `0x45bC0f9855A626743d57D37D989F3B9462dEbA45`), keine Standard-Pools (`poolByPair` 0), je Tick-Spacing ein
  eigener Deployer (alle Positionen des Position-Managers über Multicall3 gelesen, je Deployer alle Pools mit demselben
  Tick-Spacing): CL1 `0xC815B4E0aBAe3155F8f4F9E404f17c9Fa6928eB8`, CL10 `0x1C798614ef4C6A8F8a1aaB25785714933E59E963`, CL50
  `0x44Acd9579650D300EbBEAc2E483b97FdCACdDDC0`, CL200 `0x42F5Ecd6497d42E093dE05BEC73E33CeB82493Da`. Position-Manager
  `0x00d5BbD0Fe275EFEE371a2B34d0a4b95B0C8aaaa` („Supernova Positions NFT-V1“, meldet Factory, Deployer, WETH und das
  Farming-Center; `mint` mit Deployer 0xfe3f3be7), SwapRouter `0x72D63A5B080e1B89cC93F9B9F50cbfA5e291c8ac` (aus den Absendern
  der Swap-Events, meldet Factory, Deployer und WETH, `exactInputSingle` mit Deployer 0x1679c792). Kein Quoter gefunden: der
  eigene Quoter der App rechnet über `algebraSwapCallback` (live auf ethereum-rpc.publicnode.com mit State-Override:
  1 WETH → 1.566,75 USDT im Pool WETH/USDT CL10).
- **Farmen:** Farming-Center `0x428EA5b4ac84aB687851E6A2688411BDbd6C91AF`, Eternal Farming
  `0x1e862624EdA92B8Fe532c16253356d17dd70A337` (`incentiveKeys(pool)` wie bei Blackhole, 52 Incentives), Key = (NOVA, NOVA,
  Pool, Nonce). Die Gauges (`GaugeManager 0x19a4…7AE2`.`gauges(pool)`, z. B. `0xf699…5f3a` für WETH/USDT) melden dasselbe
  Farming-Center, `rewardRate()` = Rate des virtuellen Pools. Alle Farm-Pools: `communityFee` 1000 (alle Gebühren an die
  Voter). Von 11.742 Positionen haben 328 Liquidität, 280 davon sind in einer Farm (NFT im Wallet, wie bei Blackhole).
- **NOVA:** `0x00Da8466B296E382E5Da2Bf20962D0cB87200c78` (18 Stellen), Kurs ≈ 0,00047 $, voll verwässert ≈ 82 Tsd. $
  (DexScreener). Liquidität fast nur in Supernovas einfachen Pools (NOVA/SUPER 46 Tsd. $, NOVA/WETH 16 Tsd. $, NOVA/USDC
  5,5 Tsd. $); der einzige CL-Pool ist NOVA/USDT CL200 `0x233AB72c3a6e03Aa3A2E896AB9ec1866dc0A9448` (623 $). Verkauf von
  57.000 NOVA (≈ 27 $): im CL-Pool 26,51 USDT, über KyberSwap 26,81 $ (einfache Pools von Supernova, dann Uniswap), Velora
  26,51 $. Deshalb tauscht der Bot Rewards seit 1.39.0 auch über die Aggregatoren, wenn das mehr bringt.
- **Warum DefiLlama bis 42.000 % zeigt:** Der Adapter teilt die Rewards eines Jahres durch den Wert der Liquidität in
  **einer** Tick-Stufe um den Preis (`getActiveAmounts`: von `floor(tick/ts)·ts` bis `+ts`, mit der ganzen Liquidität des
  Pools), wie aero.xyz für die engste Range. Bei CL10 (0,1 %) ist das sehr wenig Geld. Rechnet man mit dem TVL, kommen die
  163 Mio. $ „Rewards im Jahr“ der Rangliste heraus. An der Chain (Rate × NOVA-Kurs): WETH/USDT 112 $ am Tag, XAUt/USDT
  54 $, USDT/SUPER 28 $, WBTC/WETH 16 $, USDC/USDT 8 $.
- **APR einer neuen Position mit 1.000 $** (Anteil an der Liquidität des virtuellen Pools, 19.12.2026): WETH/USDT ±0,5 %
  2.009 %, ±1,5 % 999 %, ±3,5 % 500 %, ±10 % 193 %; XAUt/USDT ±1,5 % 75 %; WBTC/WETH ±1,5 % 305 %; USDT/SUPER ±1,5 %
  811 %; USDC/USDT 0,5 %. Die Farmen sind sehr klein: Jede größere Einzahlung senkt die APR stark (10.000 $ in WETH/USDT
  ±1,5 % ≈ 310 %), und der NOVA-Kurs hängt an wenig Liquidität. Der Pool-Finder rechnet DefiLlamas Zahl deshalb auf die
  Rewards im Jahr zurück (APR × Wert einer Tick-Stufe) und zeigt die APR je Range wie bei den anderen Farmen.
- **Gas:** am 19.12.2026 ≈ 0,06 gwei auf Ethereum, ein Rebalance mit Farm (≈ 1,5 Mio. Gas) also wenige Cent.

## Alandale (Robinhood Chain), an der Chain geprüft am 19.12.2026 (eingebaut in 1.40.0)

Skripte: `notes/farming-skripte/alandale/` (`s1` Voter, Minter und alle Pools mit Gauge, `s2` Implementierung hinter
einem Proxy und Selektoren, `s3` was ein Gauge nimmt, `s4` Factory und Plugin, `s5` wohin die LUTE eines Gauges gehen,
`s6` Position-Manager und Router aus den Events eines Pools). Quelle der DefiLlama-Zahlen: Adapter `alandale-v3` im
Repository DefiLlama/yield-server (Subgraph bei Goldsky, Voter, Minter).

- **Aufbau wie Nest:** Pools von Algebra Integral (Factory `0x16494A80E08Bcb9285D87b67149d7b01774D82F8`,
  Pool-Deployer `0x2FAdF533d9A098310007978730554F842547FC5F`, Standard-Tick-Spacing 60, `globalState` mit sechs
  Feldern, Gebühr vom Plugin), aber Position-Manager und Router ohne Deployer wie Algebra 1.x: Position-Manager
  `0xe62a5F67516dBDBA2Aa28b1512C8Ff44E42cB5c3` („Alandale Positions NFT-V2“, LUTE-POS, `mint` mit zehn Feldern,
  `farmingCenter()` 0), SwapRouter `0x8971d5A8F950F021e97583855925B021bfaE2b35` (`exactInputSingle` mit sieben
  Feldern, WNative = WETH der Robinhood Chain). Einen Quoter haben wir nicht gefunden (eigener Quoter per
  State-Override geht auf dem RPC der Robinhood Chain).
- **Voter** `0x4cF1c47B95031cD2bb1d102021D8Ede60392971C` (Proxy, Implementierung `0x0d27…7d1b`, wie Blackholes
  VoterV3: `pools(i)`, `poolToGauge`, `weightsPerEpoch`, `totalWeightsPerEpoch`), Minter `0x782355E7771A9Aa0834de4Ae981DCF3b7aeC11e6`
  (`weekly` ≈ 10,98 Mio. LUTE, `teamRate` 5 %), LUTE `0xD1e861CC5Eee7eA88649206b74504D78CCD7AEeA` (18 Stellen).
  67 Pools mit Gauge, viele Aktien- und Meme-Token gegen WETH oder USDG; alle mit `communityFee` 1000 (die
  Handelsgebühren gehen ganz an die Voter).
- **Rewards nicht im Gauge:** Die Gauges (Implementierung `0xac7b…067b`) sind klassische Gauges mit `TOKEN()` = Pool,
  `totalSupply` 0 und `rewardRate` 0. Beim Verteilen der Epoche gibt das Gauge seine LUTE sofort weiter an
  `0x8A76f49e091F21C896122B4879541930322b799D` (Beispiel: WETH/SPY, 774.888 LUTE in Block 139.896.873). Das ist ein
  **GaugeRewarder** wie bei Nest (EIP-712-Name „GaugeRewarder“, Version 1, `token()` = LUTE, `signer()`
  `0x9Fd7…b115`, `claimed(address)`, `claim(uint256,uint256,bytes)` 0x5eddd157, `claimFor(address,uint256,uint256,bytes)`).
  Ein Server von Alandale zählt also, was jede Wallet im Bereich verdient, und signiert die Summe. Keine Algebra-Farm
  (`farmingAddress` der Plugin-Factory 0, `incentive()` 0).
- **Größe:** DefiLlama 19.12.2026: fünf Pools, zusammen etwa 136 Tsd. $ TVL und gut 45 Tsd. $ LUTE im Jahr (USDG/NET
  76 Tsd. $ bei 11 %, WETH/SPY 23 Tsd. $ bei 31 %, WETH/LUTE 16 Tsd. $ bei 172 %, WETH/USDG und USDe/USDG je etwa
  11 Tsd. $ bei 8 bzw. 14 %). DefiLlama rechnet die APR über den ganzen TVL (nicht über eine Tick-Spanne).
- **Server (geprüft 19.12.2026, `s7`, `s8`):** Die Seite (Next.js) fragt `GET app.alandale.xyz/api/claim?address=<wallet>`:
  `{totalAmount, deadline, signature}` (Strings, Frist etwa 30 Tage) oder `null` ohne LUTE; kein Feld mit der Wallet,
  **kein CORS-Header** (die Web-App kann ihn nicht lesen). Die Wallets aus dem Ereignis `0x34fc…` des Rewarders (nicht
  indiziert: Wallet, Betrag, bisher abgeholt): `eth_call` der Abholung als Wallet geht durch (90.721 Gas), von einer
  anderen Adresse `InvalidSignature()` (0x8baa579f). Die Seite meldet ihrem Server keine Transaktionen (anders als Nest).
- **Einbau (released in 1.40.0):** DEX `alandale` wie Nest (`walletRewards`,
  `ALANDALE_ADAPTER`, `RewardServer` in `src/nest.ts`: `NEST_SERVER`, `ALANDALE_SERVER`).

## Hydrex (Base), an der Chain geprüft am 19.12.2026: weggelassen

Skripte `notes/farming-skripte/hydrex/` (`x1`–`x5`, Multicall-Helfer `mc.cjs`).

- **Aufbau:** Algebra Integral 1.2. Position-Manager `0xC63E9672f8e93234C73cE954a1d1292e4103Ab86` („Algebra Positions
  NFT-V2“, 6.858 NFTs), Factory `0x36077D39cdC65E1e3FB65810430E5b2c4D5fA29E`, Pool-Deployer
  `0x1595A5D101d69D2a2bAB2976839cC8eeEb13Ab94`, Farming-Center `0xB781A7afCf46dEC1Fa16a722eFD25433D1B9F261`, Eternal
  Farming `0xdFEB2C88C32311792665b8626093193b959138D3`. Voter `0xc69E3eF39E3fFBcE2A1c570f8d3ADF76909ef17b` (Proxy,
  Implementierung `0x9cb9…7233`), ve `0x25B2…d1e1`, HYDX `0x00000e7efa313F4E11Bfff432471eD9423AC6B30`.
- **Eternal Farming leer:** `numOfIncentives()` 0; kein Plugin der 252 Algebra-Pools hat eine Farm (`incentive()` 0).
- **Gauges sind ERC-20-Gauges** (`stakeToken()`, `deposit(uint256 amount)`, `earned(address,address)`, kein
  `onERC721Received`). Reward ist **oHYDX** `0xA1136031150E50B015b41f1ca6B2e99e49D8cB78` („Option to buy HYDX w/
  USDC“, `discount()` 30, Zahlung in USDC). Von den 440 Pools des Voters sind 152 ICHI-Vaults (z. B.
  „IV-HYDX-0-WETH-USDC“), 36 andere ERC-20 (sAMM/vAMM-LP, steakUSDC, eUSDC) und 252 Algebra-Pools. Alle oHYDX gehen
  an die ersten beiden Gruppen (am 19.12.2026 gut 58.700 bzw. 187.700 oHYDX am Tag, davon 181.500 an einen
  Testpool „sAMM-SGT1/SGT2“); die Gauges der 252 Algebra-Pools haben `stakeToken` = Pool (kein ERC-20), Rate 0 und
  nichts gestaked.
- **Gebühren:** 250 der 252 Algebra-Pools haben `communityFee` 1000 (alle Gebühren an die Voter). Eine eigene
  NFT-Position verdiente dort weder Rewards noch Gebühren.
- **Entscheidung:** nicht einbauen. Der Bot verwaltet eigene Positionen; Anteile an ICHI-Vaults wären ein anderes
  Produkt (der Vault rebalanced selbst).

## Alien Base (Base), an der Chain geprüft am 19.12.2026: weggelassen

Skript `notes/farming-skripte/alienbase/a1.cjs`; Quelle DefiLlama-Adapter `alien-base-v3` (`albReward.js`).

- Die Rewards kommen vom Distributor `0xe98af15fdc6f64ef81e53e0ae8ac8da31c577fc4` (der alte MasterChef hat
  allocPoint 0). Seine 13 Farmen (`poolInfo(pid).lpToken`) sind alle **Bunni-LP-Token** (ERC-20, z. B. „Bunni
  ALB/WETH LP“ `0x45Aa…B017`, keine ERC-721-Schnittstelle); 11 zahlen, zusammen gut 69.000 ALB am Tag.
- Die Zeilen mit `apyReward` bei DefiLlama („Ultra Narrow“, „Narrow“, „Wide“, „Infinite“) sind diese Bunni-Token; die
  Pools selbst (Gebührenstufen) haben keine Rewards.
- **Entscheidung:** nicht einbauen (eigene NFT-Positionen bekommen kein ALB).

## Arrowfarm (Robinhood Chain), an der Chain geprüft am 19.12.2026: weggelassen

Skripte `notes/farming-skripte/arrowfarm/` (`f1`–`f4`); Quelle DefiLlama-Adapter `arrowfarm`.

- Arrowfarm ist ein Vault-Anbieter (CLM: „Arrowfarm UniV3 NVDA-USDG CLM“, „Arrowfarm Velo PONS-ETH CLM“, „Arrowfarm
  Fables USDG-GLD CLM“ …; Vault-Factory `0x086d837E84A59aB0E91861A773c8130ce4265440`, Strategy-Factory
  `0xd626504db63FBe10Ea98a99f52717c5315e9eD46`). ARROWFARM `0x416D0C4B431Cfa33b4A4974e3DfC9f5089137148` prägt nur
  der ArrowChef `0x0591F89386eBfF9AA52903939774E218eA25eC55` (Proxy, Implementierung `0xd43f…e395`,
  `deposit(address token, uint256 amount)`, `arrowPerSecond` 0,00267 ≈ 230 ARROWFARM am Tag, `emissionEnd`
  1820155650).
- Seine 37 Pools (`poolTokens(i)`) sind 36 Anteile eigener Arrowfarm-Vaults und „Arrow Steakhouse USDG“, alle ERC-20,
  keine NFT-Positionen.
- **Entscheidung:** nicht einbauen.


## Alle Pools aller Anbieter: Zählung je DEX (19.12.2026, Auftrag „Es müssen von allen Anbietern alle Pools gefunden werden“)

Anlass: Meldung „Supernova werden nur wenige Verträge angezeigt“. DefiLlama (`yields.llama.fi/pools`, 19.12.2026)
führt je DEX nur einen Teil der Pools mit Rewards. Gezählt an der Chain (nur lesen, Skripte im Scratchpad, Ergebnis mit
dem Code der App `ChainPools.read` und dem Preis-Orakel der Wallet):

| DEX | Liste an der Chain | Pools mit Farm/Gauge | DefiLlama | Pool-Finder ab 1.44.0 (ab 100 $ TVL, mit Preis) |
|---|---|---|---|---|
| Supernova (Ethereum) | GaugeManager `0x19a4…7AE2`, `pools(i)`: 66 | 52 | 5 | 37 |
| Blackhole (Avalanche) | GaugeManager `0x59aa177312Ff6Bdf39C8Af6F46dAe217bf76CBf6` (aus `BLACK.minter()._gaugeManager()`): 148 | 58 | 13 | 42 |
| Thena (BNB Chain) | Voter `0x8FBB1ECEbb9E9839bC0dE00b9c4C585CabDD0462` (`voter()` des Community-Vaults eines Farm-Pools), `poolsLength` 198 | 96 | 9 | 31 |
| KittenSwap (HyperEVM) | Voter `0xb7F7053F7e6c210e6777D5BA758E4b3ECa6C88A0` (aus `KITTEN.minter().voter()`), Funktion `0xd41dcbea` → `address[]` | 65 | 4 | 9 |
| Hybra (HyperEVM) | Factory `0x32b9…24c2`, `allPools`: 215 | 67 (mit Gauge und Rate) | 13 | 21 |
| Pharaoh (Avalanche) | Voter `0x922b…2Aa7`, `getAllPools`: 56 | 30 (Gauge zahlt PHAR) | 6 | 13 |
| Ramses (HyperEVM) | Voter `0x9aab8C415aF5936b09C595B09B1ff15cbaDCD843` (`factory.voter()`): 52 | 45 | 19 | 19 |

Gründe für die Lücke zwischen „mit Farm“ und „Pool-Finder“: TVL unter 100 $ (viele Farmen sind fast leer) oder kein
Preis für einen Token (weder die Pools des DEX noch das Orakel der Wallet kennen ihn). Die Zahlen der Algebra-Farmen:
`rewardRates` des virtuellen Pools (bei Blackhole und Supernova Reward und Bonus derselbe Token), 0 wenn `deactivated`
oder der Vorrat (`rewardReserves`) leer ist; `currentLiquidity` = Liquidität in der Farm am Preis; `communityFee` 1000
heißt: alle Gebühren an die Voter (bei allen Farmen von Supernova, Blackhole, KittenSwap; Thena teils weniger).

Noch nicht von der Chain gelesen (Grund):
- **Nest CL** (DefiLlama 36): NEST zahlt der Server von Nest je Wallet, keine Rate je Pool an der Chain.
- **Alandale** (DefiLlama 5): LUTE über den Server, an der Chain bekommen nur diese fünf Pools LUTE (siehe oben).
- **Fables** (DefiLlama 23 von 88 Pools der Registry): FABLES je Stunde über Merkle-Roots, keine Rate je Pool; die
  übrigen Pools der Registry hätten nur Gebühren (nicht eingebaut).
- **Uniswap V3/V4, SushiSwap, PancakeSwap ohne Farm, QuickSwap, Camelot, Project X, HyperSwap, Fluxion:** keine Rewards
  an der Chain; DefiLlama, KyberSwap Earn, GeckoTerminal (Trends) und Merkl liefern die Pools mit nennenswertem TVL.
  Lücke: PancakeSwap V3 auf der BNB Chain ohne Farm führt DefiLlama gar nicht (nur KyberSwap/GeckoTerminal).

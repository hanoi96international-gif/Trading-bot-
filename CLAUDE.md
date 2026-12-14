# Hinweise für Claude-Sessions (Übergabe)

Diese Datei hält fest, was eine neue Session über das Projekt wissen muss. Sie enthält bewusst keine
persönlichen Daten: Das Repo ist öffentlich. Bei jeder Übergabe den Abschnitt „Stand und offene Punkte“
aktualisieren.

## Projekt und Zusammenarbeit

- „Conan Money“ (bis 1.4.0 „Aero-Bot“) ist eine Android-App und ein Rechner-Bot. Er verwaltet Liquiditätspositionen auf aero.xyz (Aerodrome Slipstream CL auf Base und den anderen Aero-Chains):
  - Rebalance
  - Compound
  - Staken bzw. Entstaken
  - eingebauter Browser mit Wallet für aero.xyz
  - Pool-Finder

  Die Bedienung ist in der README beschrieben, der Abschnitt „Für Entwickler“ erklärt den Aufbau.
- Mit dem Nutzer wird **Deutsch** gesprochen. **Code-Kommentare** schreibst du auf **Englisch**.
- Releases gehen auf `main`. Der Nutzer hat das erlaubt, und die installierten Apps holen Updates aus `main` (`release/version.json`).
  - Gearbeitet wird auf dem Branch, den die Session vorgibt.
  - Vor dem Push auf main prüfen: `git fetch origin main && git merge-base --is-ancestor origin/main HEAD`.
  - Dann pushen: `git push origin <branch>:main`.

### Regeln

- Keine Geheimnisse ins Repo: keine `.env`, keine Schlüssel, kein Keystore. Das Repo ist öffentlich.
- Keine persönlichen Daten des Nutzers ins Repo. Dazu gehören auch Positionsnummern und Beträge aus Screenshots.
- Die Wallet-App nimmt private Schlüssel entgegen. Deshalb **nicht** als Artifact veröffentlichen.
- Kein Pull Request ohne Auftrag.
- Keine Modellnamen in Commits. Die Trailer der Commit-Nachricht gibt die jeweilige Session vor.
- Keystore-Passwörter nie ausgeben. Vor jedem Release das APK-Zertifikat prüfen, siehe unten.

## Stand und offene Punkte (15.12.2026, Arbeit an 1.9.0, noch NICHT veröffentlicht)

Die Session endete bei knappem Kontext mitten in 1.9.0. Alles ist auf dem Branch committet, **nicht** auf `main`.
Die App beim Nutzer ist 1.8.0. Gebaut wird noch mit versionCode 19; für das Release auf 20 / '1.9.0' setzen.

Letzte Wünsche des Nutzers (wörtlich zusammengefasst):
- „Bei den Pools wird man immer auf die aero Startseite weitergeleitet nicht in den Pool selbst“ (**erledigt**)
- „Funktioniert Position anlegen?“ (**ja**, Fork-Prüfung unten; dem Nutzer noch nicht geantwortet)
- „Zusätzlich die besten verfügbaren vaults finden“ (**weitgehend fertig**, siehe unten)
- „Was ist mit Uniswap V4? Es gibt doch noch viele weitere DEXe“ (offen)
- „Man muss aus der App sich direkt mit DefiLlama verbinden und interagieren können“ (offen, Deutung siehe unten)
- „Wir dürfen uns nicht nur auf die Base-Chain spezialisieren. Auch Robinhood, Avalanche, Polygon etc.“ (offen)
- „Bereich Pools aufteilen in Pools und Vaults“ (**als Umschalter erledigt**, siehe unten)

**Schon gemacht in 1.9.0 (Commits auf dem Branch):**
- **„Zum Pool“** statt „Bei Aero öffnen“:
  - `src/app/pool-details.ts` (`PoolDetailsClient`) fragt `https://yields.llama.fi/poolsEnriched?pool=<id>` ab. Die Antwort liefert `url` (die Seite des Pools bzw. Vaults) und `pool_old` (darin oft die Adresse; `addressIn` findet sie).
  - Ohne Link baut die App für Aero `https://app.aero.xyz/pools/<chain>-<pool>`: Die Adresse kommt von der Chain über `Trader.poolAddress`/`findPool`.
  - Wallet-Seiten öffnen sich im App-Browser (`openPage` → `isWalletOrigin`), andere im Handy-Browser.
  - `Http.java` `API_HOSTS` enthält jetzt auch `yields.llama.fi`.
  - Der Pool-Finder zeigt bei Aero-Pools eine Pille „CL50“.
  - Test: `test/pool-details.test.ts`. Im App-Test beantwortet der Fake `poolsEnriched`: für `btc-aero` mit einem Link, für die übrigen leer, dann greift der Ausweg über die CL50-Adresse.
- **Fork-Prüfung „Position anlegen“** (`npm run fork:anlegen`, `e2e/fork-anlegen.ts`, Base-Fork, Port 8601): bestanden.
  - Ablauf: 1 ETH → USDC, dann je eine Position mit 300 USDC und ±5 %.
  - Geprüft für Aero CL100 (gestaked), Uniswap V3 0,05 %, PancakeSwap V3 0,01 % und SushiSwap V3 0,05 %. Der Rest bleibt im Staub-Bereich.
- **Vault-Finder:**
  - `src/vaults.ts`:
    - `finderVaults` liest Einträge aus DefiLlama mit `exposure: single`.
    - `PROTOCOLS` ist eine Whitelist ohne KYC/RWA. Sie umfasst Lending (Aave, Compound, Fluid, Spark, Venus, Moonwell …), Vaults (Morpho, Euler, Yearn, IPOR, Harvest, Beefy, Lagoon …) und Festzins (nur Pendle PT).
    - Filter: TVL ab 100 Tsd. $, APY zwischen 0,05 und 200 %.
    - `rankVaults` und `vaultScore`: min(APY, Ø30) × log10(TVL)² × Historie.
    - Gruppen: Stables/ETH/BTC/Andere. `keepBestVaults` legt fest, was gespeichert wird.
  - `Yields.java`: behält jetzt auch `single`-Einträge mit TVL ≥ 100 Tsd. $ und apy > 0,05 (+0,7 MB).
  - `PoolFinder.state().vaults`; gespeichert in `poolfinder2.vaults`.
- **Reiter Pools geteilt:** Umschalter `.segmented.finder-modes` „Pools | Vaults“ (`finderMode` in ui.ts).
  - Vaults: „Meine Vaults“ und `VaultView.finderCard()` (`src/app/vault-ui.ts`).
  - Bedienelemente: Gruppen `.segmented.vault-groups`, Art-Chips `.vault-kinds`, Chain, Protokoll, „Nur in der App einzahlbar“.
  - Liste: `ol.vault-list > li.vault`. Knöpfe: Einzahlen, „Zum Vault“ (poolsEnriched-Link), DefiLlama.
- **Einzahlen/Abheben ERC-4626** (`src/app/vault-trader.ts`, `VaultTrader`):
  - `inspect` prüft `asset()` gegen DefiLlamas Token und ob der Vault Geld hält.
  - `planDeposit`: Bei `maxDeposit` = 0 gilt die Grenze als unbekannt (Morpho V2). Wenn previewDeposit mehr als 2 % unter convertToShares liegt, lehnt die App ab. ETH wird bei WETH gewrapped.
  - `deposit`: Freigabe nur des Betrags, dann `eth_call`-Simulation und erst danach senden.
  - `planWithdraw`/`withdraw`: alles (redeem) oder ein Betrag (withdraw). Vorher Simulation; wenn nichts ausgezahlt wird, kommt ein Fehler. Optional zurück in ETH.
  - `holdings`: Wert der gespeicherten Vaults.
  - „Meine Vaults“ liegt in `src/app/my-vaults.ts` (`VaultBook`, Speicher `myVaults`) und zählt im Gesamtguthaben mit (Wallet-Karte „In Vaults (n)“).
  - Verlauf: Art `vault`, Symbol `vault` in icons.ts.
  - In der App einzahlbar (`erc4626: true`): Fluid, Morpho, Euler, Yearn, Spark Savings, Sky, IPOR, Harvest.
  - YO und Superform sind bewusst **nicht** einzahlbar: Abheben dort ist gesperrt bzw. asynchron.
- **Fork-Prüfung Vaults** (`npm run fork:vaults`, `e2e/fork-vaults.ts`, Port 8602, die besten einzahlbaren auf Base):
  - Erster Lauf grün für Harvest USDC, Fluid USDC, Yearn ysUSDC und IPOR cbETH Looper (WETH aus ETH, zurück als ETH).
  - Morpho NOONECOUSDC scheiterte am Teil-Abheben (`maxWithdraw` = 0 bei Morpho V2). Das ist danach behoben (0 = unbekannt), aber **noch nicht erneut geprüft**.
  - SIRLOINUSDC scheiterte an einem Speicherfehler des Fork-RPC, nicht an der App.
  - Zweiter Lauf (9 Vaults) nach der Morpho-Korrektur: grün für Harvest USDC, Morpho Noon und Steakhouse (sirloinUSDC), Fluid USDC, Yearn ysUSDC und Yearn True Yield Dollar.
  - **IPOR Fusion (beide) und Harvest Autopilot (WETH):** Einzahlen ging, das Abheben direkt danach lehnte die Simulation ab, mit `custom error 0xa592703b(<Unix-Zeit>)`. Das ist eine Sperrfrist nach dem Einzahlen (Redemption Delay bis zu dieser Zeit). Es wurde nichts gesendet, das Geld bleibt abhebbar.
  - **To-do:** den Fehler `0xa592703b` dekodieren und „abhebbar ab <Zeit>“ zeigen; vor dem Einzahlen bei IPOR/Harvest Autopilot auf die Sperrfrist hinweisen.
- `e2e/Mocks.sol` hat jetzt `MockVault` (minimales ERC-4626) und ist kompiliert (forge build). **Noch nicht** in `e2e/app-test.ts` eingebaut.

**Nächste Schritte (in dieser Reihenfolge):**
1. Sperrfrist (IPOR/Harvest Autopilot, siehe oben) im Text zeigen. Danach den App-Test für Vaults schreiben:
   - `MockVault` mit USDC in `app-test.ts` deployen.
   - Im Fake `yieldPools` einen `single`-Eintrag mit `project: 'morpho-blue'` anlegen.
   - `poolsEnriched` soll die Adresse in `pool_old` liefern.
   - Testablauf: Umschalter Vaults, Einzahlen, „Meine Vaults“, Abheben. Den Screenshot an den Nutzer schicken.
   - Den App-Test komplett laufen lassen (mindestens die Pool-Finder-Schritte mit „Zum Pool“ sind neu).
2. **Mehr Chains für den Bot:** Robinhood Chain (4663), Avalanche, Polygon, BNB.
   - Wallet, Tauschen und Bridge haben diese Chains schon.
   - Für Pools fehlen Verträge in `dexes.ts`: Uniswap V3 gibt es auf Avalanche, Polygon und BNB; PancakeSwap auf BNB, auf Robinhood ohne Quoter.
   - Der Aero-Bot läuft nur, wo es Aero gibt.
   - Prüfen, welche Chains in `appChainId` und `knownChainIds` stehen und ob „Im Bot anlegen“ und „Einzahlen“ dort erscheinen; die Chain muss unter Optionen → Netzwerke eingerichtet sein.
3. **Uniswap V4 im Bot** (alter Punkt 3 unten), danach weitere DEXe: Aerodrome und Velodrome alt, Camelot, QuickSwap, Trader Joe; das sind teils Algebra-Forks mit eigenen Adaptern.
4. **„Direkt mit DefiLlama verbinden und interagieren“:** Den Nutzer fragen, was genau gemeint ist. Mögliche Deutungen:
   - Pool- und Vault-Seiten direkt aus DefiLlama: geht jetzt über poolsEnriched.
   - Weitere Daten in der App: APY-Verlauf (`yields.llama.fi/chart/<id>`), Protokoll-TVL.
   - Die DefiLlama-Seite im App-Browser mit Wallet; dafür bräuchte `defillama.com` eine Wallet-Freigabe in BrowserPane.
5. Release 1.9.0:
   - versionCode 20; Tests laufen lassen: `npm test`, `tsc`, `test:app`, `e2e` falls nötig.
   - Bauen, `release.mjs`, Zertifikat prüfen, Branch und main pushen.
   - README ergänzen (Vaults, „Zum Pool“) und diese Datei aktualisieren.

Davor 1.8.0 (veröffentlicht):

### 1.8.0 (15.12.2026)

**1.8.0** (versionCode 19), Wünsche des Nutzers (mit Screenshots von KyberSwap „Earn“): gestakter Betrag im
Guthaben, Uniswap V4, Reiter „Bridge“ mit relay.link, Pool-Finder wie KyberSwap, Tauschen und eigene Positionen,
die rebalanced werden, Logos (der Token „O“ des Nutzers hatte keins), „DEXe weiter ausweiten, alles was geht, die
App muss ein kompletter Allrounder sein“.

- **Wallet-Karte:** „Gesamtguthaben“ = Wallet + Positionen, darunter `.wallet-split` (Wallet / Positionen / davon
  gestaked) und „In Positionen (n)“ (`walletHoldings`, `positionWorthUsd`). Schnellknöpfe Empfangen, Senden,
  Tauschen, Bridge, aero.xyz.
- **Logos aus dem Netz** (zusätzlich zu `logo-data.ts`): Die Oberfläche fragt `/logo?src=…&src=…` an,
  `Logos.java` holt die erste Quelle (nur Hosts raw.githubusercontent.com, token-icons.llamao.fi, icons.llamao.fi,
  assets.relay.link, coin-images.coingecko.com, assets.coingecko.com; max. 400 KB, Cache 30 Tage, „fehlt“ 24 h).
  `logos.ts`: `remoteTokenLogoUrl(chainId, address)` (llamao, SmolDapp, Trust Wallet), `ADDRESS_LOGOS` (u. a. O),
  `chainLogoUrl` fällt auf DefiLlama-Chain-Icons zurück, `protocolLogoUrl`. `tokenAvatar(symbol, chainId?,
  address?, logoUrl?, chainBadge)`, `pairLogos(symbols, size, chainId?, addresses?)`: überall Adressen mitgeben.
- **Neue Chains** (`src/chains.ts`, `aero: false`): BNB Chain 56, Polygon 137, Avalanche 43114, Unichain 130.
  `AERO_CHAINS` = Chains mit Aero. Preise in der Wallet (`WalletHome.oracle`): Aero-Factory, dazu Uniswap V3 und
  PancakeSwap V3 als `PriceSource` außer auf Base/OP (`AERO_MARKETS`); auf Unichain keine Preise.
- **SushiSwap V3** (`sushi-v3`, Base/Ethereum/Arbitrum/OP/BNB/Polygon): Uniswap-Kopie, alter V3-SwapRouter (auf
  Base on-chain geprüft: kein `factoryV2`, Factory = die des NPM), `SUSHI_V3_ADAPTER`. Browser lässt www.sushi.com zu.
  Rechner-Bot `DEX=sushi-v3`, lokaler Test `npm run e2e:sushi` (Port 8550, Uniswap-Artefakte + v3-periphery
  SwapRouter). Uniswap V3 jetzt auch auf BNB/Polygon/Avalanche, PancakeSwap auf BNB.
- **`BOT_DEX_IDS`** (`src/dexes.ts`) = aero, uniswap-v3, pancake-v3, sushi-v3: nur diese in Schleifen
  (Trader, Browser-Wallet, Positionssuche). **`dexAdapter()` fällt sonst still auf den Aero-Adapter zurück**, deshalb
  darf `uniswap-v4` dort nie hinkommen. `OTHER_DEX_IDS` (Reiter DEXe) ohne V4.
- **Uniswap V4:** Verträge in `dexes.ts` (PositionManager, StateView, PoolManager, UniversalRouter, Permit2), Pools
  im Pool-Finder (nicht Bot-fähig), beim Tauschen über KyberSwap nutzbar. **Bot-Verwaltung fehlt** (geplant 1.9.0,
  siehe Offen).
- **Tauschen über KyberSwap** (`src/app/aggregator.ts`, `KyberClient`): `GET /{chain}/api/v1/routes`, dann
  `POST …/route/build`, Header `x-client-id: conan-money`, ohne Schlüssel. `Trader.prepareSwap` fragt direkte Pools
  (alle `BOT_DEX_IDS`) und KyberSwap parallel, nimmt das Bessere; ohne Antwort von KyberSwap nur direkt.
  `checkRouterCall` dekodiert `swap`/`swapSimpleMode` und prüft Router `0x6131…37b5`, Token, Betrag, Empfänger,
  keine Fee-Receiver, value, minReturn ≥ angezeigtes Minimum. `build` verengt die Slippage bis zu 2-mal, weil Build
  manchmal etwas weniger liefert als die Route. Auf einem Base-Fork mit echten Routen ausgeführt (ETH→USDC,
  USDC→O). Chains: 1, 10, 56, 130, 137, 8453, 42161, 43114.
- **Zap:** im Dialog „Position anlegen“ unter „Mit einem anderen Token bezahlen“: erst tauschen (bester Weg), dann
  `planCreate` mit der eingetragenen plus der getauschten Menge (`confirmZap`, `afterCreate`).
- **Bridge** (Reiter `bridge`, `src/app/relay.ts`, `bridge.ts`, `bridge-ui.ts`): Relay `/chains` (6 h Cache),
  `/currencies/v2`, `/quote/v2` ohne Schlüssel bzw. `/quote/v3` mit `x-api-key` (Optionen → „Bridge (Relay)“,
  `settings.relayApiKey`), `/intents/status/v3`. `parseQuote` prüft alles vor dem Signieren (Token/Chains/Betrag/
  Empfänger wie angefragt, nur `kind: transaction`, `from` = Wallet, Chain = Start, Freigabe nur des Tokens, ≤ Betrag,
  Spender = `to` einer späteren Einzahlung; value ≤ Betrag bei ETH, sonst 0; Status-Pfad nach Muster). Der
  Einzahlungsvertrag `0x4cD0…BC31` steht nicht in `/chains`, deshalb die Spender-Regel. Angebot älter als 45 s →
  neu holen. **`/quote/v2` wird ab 9.1.2027 gedrosselt und am 23.2.2027 abgeschaltet** (siehe Offen).
- **Pool-Finder wie KyberSwap:** Auswahl-Chips (`PoolTag`: Hervorgehoben, Hohe APR, Solide Erträge, Geringe
  Schwankung, Farming) und Favoriten (Stern, Speicher `poolFavorites`, max. 100), „APR über“ 24 h/7 T/30 T
  (`windowApy`, `dailyPer1000`), Sortierung „Empfohlen“ (`poolScore` = APR × log10(TVL) × Historie, Standard),
  Chain/Protokoll sichtbar, Suche auch nach Token-Adresse, Zeile mit Logos, Gebühren-Pille, je 1.000 $/Tag.
  DefiLlama-Felder in `Yields.java` dazu: apyBase7d, apyPct1D/7D/30D, volumeUsd7d, sigma, ilRisk, stablecoin.
- **Java:** `Http.request` (GET/POST mit Headern, nur `api.relay.link` und `aggregator-api.kyberswap.com`),
  `NativeBridge.httpRequest`, `device.ts` `platform.request`. Neue Version nötig, sonst „App aktualisieren“.
- **App-Test:** `fakeNative.httpRequest` → `__apiRequest` im Test: Relay aus `test/fixtures` (Adressen auf die
  lokale Chain umgeschrieben, Einzahlung an `0x4cD0…` ohne Code), KyberSwap antwortet 503 (Ausweg direkt im Pool).
  Der alte Fehler „Im Bot anlegen“ aus dem Finder war ein Wettlauf im Test: Die Suche ersetzt die Liste 250 ms nach
  dem Tippen, der Klick traf die alte Liste. Der Test wartet jetzt auf die gefilterte Liste.

Tests für 1.8.0 (alle grün): `npm test` (116), `tsc`, `npm run e2e` (A–I, S, T), `e2e:uniswap`, `e2e:pancake`,
`e2e:sushi` (U1–U3), `npm run test:app` (72 ✔, erstmals seit 1.7.0 komplett inkl. Bridge, Tresor, Wallet entfernen),
`assembleRelease`/`lintRelease`, Zertifikat geprüft. Live gegen die echten APIs aus der Sandbox: Relay (Chains,
Token, Angebote v2), KyberSwap (Routen und Build, auf einem Base-Fork ausgeführt), Preise auf BNB/Polygon/Arbitrum
über Uniswap/PancakeSwap. Nur in Chromium (412 px) geprüft, nicht am Gerät.

Davor **1.7.1** (versionCode 18): Logos (Wunsch des Nutzers: „Alle Logos müssen eingearbeitet werden“). Token-, Chain-
und DEX-Logos als data:-URLs in `src/app/logo-data.ts` (erzeugt von `scripts/logos.mjs` aus `@web3icons/core`
4.0.62, Variante „background“, und WebP-Logos per Token-Adresse; alle Quellen MIT, Details unten).
`src/app/logos.ts`: `tokenAvatar(symbol, chainId?)` (Logo mit Chain-Abzeichen, sonst Zeichen/Buchstabe),
`pairLogos`, `inlineLogo(chainLogoUrl|dexLogoUrl)`. Eingebaut in Wallet-Liste, Kurzliste, Positionskarte (Kopf),
Pool-Finder-Zeilen, beste Pools, Chain-Pillen im Kopf, DEXe-Auswahl und -Karten, aero.xyz-Karte. Logos werden nach
**Symbol** gewählt (Aliase wie WETH→ETH, USDbC→USDC); ein fremder Token mit Symbol „USDC“ bekäme das USDC-Logo.
Auf Wunsch „Mehr Logos, gerade für Token“: 394 Token (230 von web3icons, die übrigen per Adresse aus den
DefiLlama-Daten von trustwallet/assets bzw. SmolDapp/tokenAssets, 72-px-WebP; Liste in `scripts/logo-tokens.json`).
`logo-data.ts` ist 1,3 MB groß, `app.js` 1,9 MB, APK 2,2 MB. Logos auch in Tauschen/Anlegen-Dialog und bei Rewards.
Behoben: Suchfeld im Pool-Finder zeichnete beim Verlassen (`change`) die Liste neu, der erste Tipp ging verloren.
Der in 1.7.1 offene Fehler im App-Test („Im Bot anlegen“ aus der Finder-Zeile) ist in 1.8.0 gelöst (Wettlauf im
Test, siehe oben).
Logos neu erzeugen: `@web3icons/core` von npm entpacken, fehlende Logos als `<SYMBOL>.webp` in einen Ordner, dann
`node scripts/logos.mjs <paket> <ordner>`.

**Update-Hinweis:** Direkt nach dem Push meldet die App oft noch „neueste Version“ (so beim Nutzer nach 1.7.0).
`Updater.java` hängt schon seit 1.2.0 `?t=<Zeit>` an (der CDN-Cache wird damit umgangen, `x-cache: MISS`), trotzdem
liefert raw.githubusercontent.com den Stand von `main` noch einige Minuten alt. Dem Nutzer sagen: nach 5 min „Nach
Updates suchen“. Abhilfe wäre, über `api.github.com` erst den Commit von `main` zu lesen und `version.json` per
Commit-Hash zu laden (Limit 60 Anfragen/h ohne Token).


Davor **1.7.0** (versionCode 17): die offenen Punkte 3 und 5 aus 1.6.0 (Wallet ausbauen, Pool-Finder
ausbauen) und der Wunsch des Nutzers „Die Rewards müssen immer direkt ins Auge stechen und nicht zusammengeklappt“.

Tests für 1.7.0: `npm test` (103), `tsc`, `npm run e2e:uniswap` und `npm run e2e:pancake` (grün),
`assembleRelease` (lintRelease lief im Build davor ohne Fehler), Zertifikat geprüft. `npm run e2e` (Aero) in dieser
Session **nicht** gelaufen (Bot-Kern nur über den Adapter für PancakeSwap erweitert). `npm run test:app`: grün bis
einschließlich „Tauschen“, „Hinweis besserer Pool“ und „Position aus dem Hinweis angelegt“ (#10 im CL50-Pool,
gestaked). Danach brach der Lauf bei „Im Bot anlegen“ aus der Pool-Finder-Zeile ab (Dialog zeigte nach 30 s nicht
„Pool CL100“); Stand siehe 1.7.1 „Offen“. Restliche Schritte prüfen (Pool-Finder-Zeile, DEXe/PancakeSwap,
Tresor, Wallet entfernen inkl. Löschen von `walletHistory`). Behoben in 1.7.0 während des Tests: Guthaben wurden bis zu 2 min
zwischengespeichert, auch wenn neue Positions-Token dazukamen (`balancesKey` in `loadBalances`); „Tauschen“ bietet
die Token der Positionen an (`positionTokens()`). Gradle: `maven-mirror.gradle` setzt die Spiegel jetzt an den
Anfang (`addFirst`), sonst 429 von repo.maven.apache.org über das Plugin-Portal.

- **Rewards immer sichtbar:** `rewardsHero(view)` in der Positionskarte direkt unter dem Wert (grün, groß:
  „Offene AERO-Rewards“ gestaked, „Offene Gebühren“ ungestaked), `openEarnings(view)` in jeder Zeile der Kurzliste
  (`.summary-rewards`), `openTotal(status)` als Summe aller Positionen auf der Übersicht. **Nie in `<details>`.**
- **PancakeSwap V3** als dritter DEX (`pancake-v3`, Base/Ethereum/Arbitrum): Verträge in `src/dexes.ts` (on-chain
  geprüft: dieselbe Factory `0x0BFb…1865` und derselbe Deployer `0x41ff…71c9` auf allen drei, WETH der Chain),
  `PANCAKE_V3_ADAPTER` in `src/dex-adapter.ts` (Gebührenstufen 100/500/2500/10000, alter V3-SwapRouter mit
  `deadline` in den Parametern, `PANCAKE_ROUTER_ABI`). Kein Gauge, kein CAKE-Farming (MasterChef nimmt das NFT aus
  der Wallet). Reiter „DEXe“ mit Auswahl Uniswap/PancakeSwap (`dexPicker`, `dexCard`), Browser lässt
  pancakeswap.finance zu (`BrowserPane.java`, `isWalletOrigin`). DefiLlama-Slug `pancakeswap-amm-v3` ist Bot-fähig.
  Rechner-Bot: `DEX=pancake-v3`. Lokaler Test `npm run e2e:pancake` (U1–U3 wie Uniswap, Port 8549).
- **Velodrome nicht ergänzt:** Auf OP Mainnet ist Aero der Nachfolger (die App kann OP schon über Aero); die alten
  Velodrome-Slipstream-Verträge sind andere (wie `aerodrome-slipstream`) und bleiben „nicht Bot-fähig“.
- **Tauschen in der Wallet** (`src/app/trader.ts`, `Trader.prepareSwap`/`swap`): bester direkter Pool über alle
  DEXe der Chain (Quote je Gebührenstufe/Tick-Spacing), Mindestbetrag mit Slippage, Freigabe nur des Betrags,
  ETH über WETH `deposit`/`withdraw` (WETH aus dem Orakel oder `knownWeth`). Alles unter `engine.sendLock(chainId)`.
- **Position aus dem Pool-Finder anlegen** (`Trader.poolInfo`/`planCreate`/`create`): Knopf „Im Bot anlegen“ an
  jedem Bot-fähigen Pool mit Chain und Token-Adressen, Dialog `createDialog(pool)` (Beträge mit Max, ETH zählt bei
  WETH mit, Range-Chips, Staken bei Gauge), Verhältnis-Tausch wie `planSwap` im Rebalancer (estimateSwap +
  refineSwap mit Quotes), `mintStatic` → Mindestmengen, Mint, `mintedPositions` → Nummer, Staken, dann
  `engine.addPosition` und der Dialog „Neue Position“ (Modus). Fingerabdruck/PIN vorher (`runTrade`).
- **Hinweis „Besserer Pool“** (`betterPool` in `src/pools.ts`, `betterPoolHint` in der Positionskarte): gleiche
  Chain und Token, Bot-fähig, Ø 30 Tage ≥ 1,25 × und ≥ +5 Punkte, TVL ≥ 250 Tsd. $; „Dort anlegen“ öffnet
  `createDialog`, „Im Pool-Finder vergleichen“ setzt den Filter. Braucht den eigenen Pool im Finder (sonst nichts).
- **Wallet:** Schnellknopf „Tauschen“ (vier Knöpfe), Token-Zeichen (`tokenAvatar`: Ξ, $, ₮, ◈, €, ₿), „Letzte
  Transaktionen“ (`src/app/wallet-history.ts`, Speicher-Schlüssel `walletHistory`, max. 50, Explorer-Link).
- Tests: `test/wallet-history.test.ts` (Verlauf, `keyLabel`), `test/dex-adapter.test.ts` (Pancake),
  `test/pools.test.ts` (`betterPool`), App-Test-Abschnitt „Tauschen, besserer Pool, Position aus dem Pool-Finder“.

Aus 1.6.0: neue Optik der ganzen App (Wunsch des Nutzers: „Optik stark überarbeiten, teilweise unübersichtlich“).

- **Design-System** in `web/style.css` (komplett neu): Variablen `--bg`, `--card`, `--card2`, `--card3`, `--accent`,
  `--good`/`--bad`/`--warn` mit `-soft`, Radius 18/12. Symbole als Inline-SVG aus `src/app/icons.ts` (`icon(name)`),
  keine Emojis mehr in Leiste und Listen.
- **Übersicht:** Kopf mit Logo und Adress-Pille (kopiert), Wallet-Karte mit Schnellknöpfen (Empfangen, Senden,
  aero.xyz) und Token-Avataren, Positionen als Zeilen, Gewinn/Verlust mit Zeitraum-Umschalter (`pnlPeriod`),
  Verlauf mit Symbolen (`ul.events`). Die aero.xyz-Karte ist nicht mehr auf der Übersicht, nur im Reiter „Aero“.
- **Positionskarte** (`slotCard`): Kopf, Wert/APR-live-Block, Range-Balken mit Marker (`rangeBox`), Modus,
  Erträge-Schalter (`earningsBox`), Auto-Compound-Zeile, darunter zugeklappte `<details>`: „Zusammensetzung des
  Werts“, „Gewinn/Verlust“, „Verlauf“.
- **Protokoll** (`logCard`/`logLine`): Tage als Überschrift, Filter Alles/Wichtiges (`logImportant`), Text über
  `src/app/log-text.ts` (Links als „Tx 0x…“, Hashes gekürzt, lange Zahlen gerundet; Tests in `test/log-text.test.ts`).
- **Pool-Finder:** Suche mit Aktualisieren-Knopf, Gruppen, Schalter „Bot-fähig“ sichtbar, übrige Filter in
  `details('pool-filter', …)`. **Optionen:** Navigationszeilen „Bot und Telegram“ / „Netzwerke“ (aria-label mit
  „… einstellen“), Schalter mit Untertitel (`switchRow(label, input, sub)`).
- Wallet: ETH bekommt den Dollarpreis von WETH, wenn das Orakel das Gas-Token nicht direkt bewerten kann.
- Tests für 1.6.0: `npm test` (98), `tsc`, `npm run test:app` (58 ✔), `assembleRelease`/`lintRelease` (0 Fehler).
  `e2e` und `e2e:uniswap` nicht erneut (Bot-Kern unverändert). Nur in Chromium (412 px) geprüft, nicht am Gerät.

Aus 1.5.0: neuer Name und Logo.

- **Name „Conan Money“** (Wunsch des Nutzers): App-Name, Texte, Benachrichtigungen, Wallet-Name nach EIP-6963,
  Telegram-Präfix des Rechner-Bots. **Unverändert und bewusst so:** Paketname `de.aerobot.rebalancer` (sonst kein
  Update über die alte App), APK-Dateinamen `aero-bot…apk` (`Updater.java` bis 1.4.0 lädt nur diese Namen),
  Keystore-Name, User-Agent `AeroBot`, `isAeroBot`, interne Speicher-Schlüssel.
- **Logo:** das Foto der Katze Conan des Nutzers (ohne Metadaten, Display-P3 nach sRGB umgerechnet). Dateien:
  `src/assets/logo.webp` (Web-Kopf, EIP-6963-Icon, gebündelt als data:-URL), `res/mipmap-*/ic_launcher_photo.webp`
  (adaptives Icon, Hintergrundebene; kein monochrome, Lint-Warnung `MonochromeLauncherIcon` ist bewusst),
  `res/drawable-nodpi/intro_conan.webp` (Startbildschirm), `logo_conan.webp` (Sperrbildschirm).
- **Startbildschirm** in `MainActivity.showIntro()`: Foto über den ganzen Bildschirm, „Conan Money“ unten, 1,6 s
  oder bis Antippen, nur bei `onCreate` ohne gespeicherten Zustand. Liegt über dem Sperrbildschirm; der
  Fingerabdruck-Dialog darf gleich darüber aufgehen.
- Tests für 1.5.0: `npm test` (93), `tsc`, `npm run test:app`, `assembleRelease`/`lintRelease` (0 Fehler).
  `e2e` und `e2e:uniswap` nicht erneut, der Bot-Kern ist unverändert. Startbildschirm und Icon nur als Vorschau
  geprüft, nicht auf einem Gerät.

Vor dem Release 1.4.0 waren alle Tests grün:

- `npm test`: 93
- `tsc`
- `npm run e2e`: Szenarien A–I, S, T
- `npm run e2e:uniswap`: U1–U3 (neu)
- `npm run test:app` (mit Wallet, Senden, Sicherheit, neuem Pool-Finder)
- `assembleRelease` und `lintRelease` (0 Fehler)

Bestätigt: 1.3.0 zahlt den Rest im Wallet an einer echten Position ein (Screenshot des Nutzers, Rest fast 0).

Neu in 1.4.0:

- **Pool-Finder überarbeitet:** Der DefiLlama-Filter `outlier` wird nicht mehr benutzt (er warf die größten und
  besten Pools raus, deshalb sah der Nutzer anderswo mehr APR). „OP Mainnet“ ist als Chain-Name dazu, Mindest-TVL
  10 Tsd. $. Gruppen Alle/BTC/ETH/XRP/Stables, Suche, Filter Chain/DEX/TVL, Sortierungen, „gerade hoch“.
  „Bot-fähig“ nur für `aero-slipstream` (das alte `aerodrome-slipstream` sind andere Verträge) und `uniswap-v3`
  auf Chains der App. Mit echten DefiLlama-Daten geprüft (15.301 Pools, `yields.llama.fi` war diesmal erreichbar).
- **Mehrere DEXe, zuerst Uniswap V3** (Reiter „DEXe“): `src/dexes.ts` (Verträge je Chain, on-chain geprüft),
  `src/dex-adapter.ts` (Pool-Schlüssel tickSpacing bzw. fee, Mint, Swap über SwapRouter02 in `multicall(deadline,…)`,
  QuoterV2, kein Gauge). Gebühren-APR für Uniswap misst `FeeGrowthReader` (`src/apr.ts`) aus feeGrowthGlobal.
  Rechner-Bot: env `DEX=uniswap-v3`. Browser der App lässt app.uniswap.org zu.
- **Wallet:** Karte oben auf der Übersicht (`src/app/wallet-home.ts`): Guthaben mit Dollarwert, Empfangen mit
  QR-Code (npm `qrcode-generator`), Senden mit Prüfungen, Zusammenfassung und Fingerabdruck/PIN.
- **App-Sperre** (`AppLock.java`): Sperrbildschirm beim Öffnen und nach wählbarer Zeit, BiometricPrompt
  (Fingerabdruck, Gesicht oder PIN; Android 8/9 PIN-Bildschirm). Bestätigt auch Überweisungen, Transaktionen im
  Browser und „Wallet entfernen“. Abschalten nur mit Fingerabdruck/PIN. Kein Bild in der App-Übersicht (Android 13+).
- **Play-Protect-Warnung:** lässt sich nicht per Code abschalten (Google kennt die App nicht). Die App hat keine
  Berechtigungen, die zum Blockieren führen (SMS, Bedienungshilfen, Benachrichtigungszugriff), targetSdk 36.
  Was hilft, steht in der README unter „Play-Protect-Warnung beim Installieren“: beim Installieren „App scannen“,
  Entwickler-Verifizierung (kostenloses Konto „limited distribution“, bis 20 Geräte; global ab 2027 Pflicht),
  Einspruchsformular mit der SHA-256 der APK. Das muss der Nutzer selbst tun (Google-Konto).

Offen, in dieser Reihenfolge:

1. **1.8.0 am Handy bestätigen:** Gesamtguthaben mit Positionen und gestaktem Anteil, Logos (Token „O“, fehlt noch
   eins?), Bridge mit einem kleinen Betrag (z. B. 2 USDC Base → Arbitrum), Tauschen eines kleinen Betrags (Weg
   „KyberSwap“ oder Pool), „Im Bot anlegen“ mit „Mit einem anderen Token bezahlen“, Pool-Finder (Auswahl-Chips,
   Favoriten, APR über 7 T/30 T), SushiSwap im Reiter DEXe, Wallet auf BNB Chain/Polygon. Dazu weiter offen aus
   1.4.0–1.7.1: Optik (Rückmeldung), App-Icon und Startbildschirm, App-Sperre, Senden, Rewards-Anzeige.
   `Logos.java`, `Http.request`, `Yields.java` und `AppLock.java` sind nur im Build, im App-Test (mit Platzhaltern)
   und gegen die echten APIs aus der Sandbox geprüft, nicht auf einem Gerät.
2. **Relay-Schlüssel vor dem 23.2.2027:** `/quote/v2` (ohne Schlüssel) wird ab 9.1.2027 gedrosselt und am 23.2.2027
   abgeschaltet. Der Nutzer muss bei relay.link einen API-Schlüssel beantragen und unter Optionen → „Bridge (Relay)“
   eintragen (die App nutzt dann `/quote/v3`). `/quote/v3` ist nur mit Fixture-Format getestet (Schritte mit
   `data`/`check` direkt am Schritt), nicht mit echtem Schlüssel.
3. **Uniswap V4 im Bot (1.9.0):** Adapter und Rebalancer-Weg für den PositionManager (`modifyLiquidities` mit
   Actions, `StateView` statt `slot0`/`positions`, Permit2, natives ETH, Positionen nicht aufzählbar → über
   Transfer-Logs finden), zunächst nur Pools ohne Hooks; lokaler Test mit den V4-Artefakten. Danach `uniswap-v4` in
   `BOT_SLUGS`, `BOT_DEX_IDS`, `OTHER_DEX_IDS`.
4. **Uniswap, PancakeSwap und SushiSwap an einer echten Position prüfen** (kleine Position auf Base). Lokal mit
   echtem Bytecode getestet, nicht mit Mainnet-Liquidität.
5. **„Die App soll wie meine neue Wallet-App werden“:** Screenshots der Wallet-App des Nutzers fehlen weiter. Noch
   nicht: Verlauf eingehender Überweisungen (bräuchte einen Indexer), weitere Chains (Linea, Scroll, Mantle …: Relay
   und KyberSwap kennen sie, die App noch nicht).
6. **Play Protect:** Wenn der Nutzer ein Konto in der Android Developer Console anlegt, Paketname
   `de.aerobot.rebalancer` und das Zertifikat (SHA-256 unten) registrieren lassen.
7. **Pool-Finder:** „Besserer Pool“ zeigt nur Pools derselben Chain; mit der Bridge wäre „auf anderer Chain anlegen“
   jetzt möglich (Bridge, dann Anlegen). PancakeSwap auf Robinhood Chain (4663): QuoterV2 dort unbekannt.

## Umgebung einrichten (Cloud-Sandbox)

Hinweis: Für die Session gibt es eine eigene Umgebung „Trading-bot-“. Sie erlaubt zusätzlich dl.google.com
(Android-SDK), die RPCs mainnet.base.org, base-rpc.publicnode.com, ethereum-rpc.publicnode.com, arb1.arbitrum.io,
mainnet.optimism.io, bsc/polygon/avalanche-*.publicnode.com, mainnet.unichain.org, dazu yields.llama.fi,
api.relay.link, aggregator-api.kyberswap.com und die Logo-Seiten (token-icons.llamao.fi, icons.llamao.fi,
assets.smold.app, coin-images.coingecko.com, assets.relay.link). Node-`fetch` braucht in der Sandbox
`NODE_USE_ENV_PROXY=1` (gegen anvil zusätzlich `NO_PROXY=127.0.0.1,localhost`). Ein Base-Fork geht mit
`anvil --fork-url https://base-rpc.publicnode.com` (mainnet.base.org antwortete beim Fork einmal „block not found“).
tsx-Skripte, die `src/` importieren, müssen im Repo liegen (aus dem Scratchpad: TransformError), danach löschen.
`e2e/vorbereiten.sh` holt auch PancakeSwap (Quelltext, kompiliert mit solc 0.7.6 über `e2e/pancake-kompilieren.mjs`).

In der Sandbox sind vorhanden:

- Node 20+, JDK 17
- Gradle unter `/opt/gradle-8.14.3/bin/gradle`
- Playwright mit Chromium

`repo.maven.apache.org` und auch `repo1.maven.org` können dort mit 429 antworten, deshalb gibt es das Init-Skript
unten (zuerst Googles Spiegel von Maven Central).

```bash
S=<scratchpad>            # Werkzeuge außerhalb des Repos
npm ci

# Android-SDK (Plattform 36, Build-Tools 35)
mkdir -p $S/android-sdk && cd $S/android-sdk
curl -sSfL -o cmdline.zip https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip
unzip -q cmdline.zip && mkdir -p cmdline-tools/latest && mv cmdline-tools/bin cmdline-tools/lib cmdline-tools/NOTICE.txt cmdline-tools/source.properties cmdline-tools/latest/
yes | ./cmdline-tools/latest/bin/sdkmanager --sdk_root=$PWD "platforms;android-36" "build-tools;35.0.0" "platform-tools"
echo "sdk.dir=$S/android-sdk" > <repo>/android/local.properties     # gitignored

# Maven Central über repo1.maven.org (Gradle-Init-Skript, nur im Scratchpad)
cat > $S/maven-mirror.gradle <<'EOF'
settingsEvaluated { settings ->
    [settings.pluginManagement.repositories, settings.dependencyResolutionManagement.repositories].each { repos ->
        repos.removeIf { it instanceof MavenArtifactRepository && it.url.toString().contains('repo.maven.apache.org') }
        def central = repos.maven { url 'https://repo1.maven.org/maven2/' }
        repos.remove(central); repos.addFirst(central)
        def mirror = repos.maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }
        repos.remove(mirror); repos.addFirst(mirror)
    }
}
EOF

# Foundry (anvil, forge) und solc 0.7.6 für die lokalen Tests
mkdir -p $S/tools && cd $S/tools
curl -sSfL -o foundry.tgz https://github.com/foundry-rs/foundry/releases/download/stable/foundry_stable_linux_amd64.tar.gz && tar xzf foundry.tgz
curl -sSfL -o solc-0.7.6 https://github.com/ethereum/solidity/releases/download/v0.7.6/solc-static-linux && chmod +x solc-0.7.6
cd <repo> && PATH=$S/tools:$PATH SOLC=$S/tools/solc-0.7.6 bash e2e/vorbereiten.sh   # Aero-CL-Verträge kompilieren, Uniswap-Artefakte holen
```

**Signierschlüssel:**

- Der Nutzer hat `aero-bot-release.jks` und `keystore.properties` und lädt sie in der Session hoch.
- Die jks ins Scratchpad kopieren, **nie** ins Repo.
- `android/keystore.properties` (gitignored) aus der hochgeladenen Datei erzeugen und dabei `storeFile=` auf den absoluten Pfad der jks setzen.
- Danach `git check-ignore android/keystore.properties` prüfen.
- Ohne denselben Keystore lassen sich Updates nicht über die installierte App installieren.
- SHA-256 des Zertifikats: `62b408a0a99283f3b789d3168d938ee03c32f14e42bf47bf69edee690211f556`

## Bauen, testen, veröffentlichen

```bash
npm test                     # Unit-Tests
npx tsc --noEmit -p .        # prüft src und test, nicht e2e
npm run build:web            # dist/web/app.js
PATH=$S/tools:$PATH npm run e2e        # lokale Chain mit echten Aero-Verträgen (mehrere Minuten)
PATH=$S/tools:$PATH npm run e2e:uniswap   # lokale Chain mit dem echten Uniswap-V3-Bytecode (Port 8548)
PATH=$S/tools:$PATH npm run e2e:pancake   # dasselbe mit PancakeSwap V3 (Port 8549)
PATH=$S/tools:$PATH npm run e2e:sushi     # dasselbe als SushiSwap V3 (Uniswap-Bytecode, alter SwapRouter, Port 8550)
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run fork:anlegen  # Base-Fork: Anlegen je DEX
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run fork:vaults   # Base-Fork: Vaults
PATH=$S/tools:$PATH npm run test:app   # App in Chromium, Java-Teil durch fakeNative ersetzt, Screenshots in dist/screenshots
cd android && /opt/gradle-8.14.3/bin/gradle --no-daemon -q -I $S/maven-mirror.gradle assembleRelease lintRelease
```

Release:

1. In `android/app/build.gradle` `versionCode` +1 und `versionName` setzen.
2. Bauen.
3. `node scripts/release.mjs "Neuerung 1" "Neuerung 2" …` aufrufen. Das Skript:
   - prüft das Zertifikat,
   - schreibt `release/aero-bot-<ver>.apk` und löscht die alte,
   - schreibt `aero-bot.apk`, `.sha256` und `version.json`,
   - setzt den Download-Link in der README.
4. Selbst prüfen: `apksigner verify --print-certs` → SHA-256 wie oben.
5. Committen, den Branch pushen und dann `main`.
6. Kontrolle: `https://raw.githubusercontent.com/hanoi96international-gif/Trading-bot-/main/release/version.json` zeigt die neue Version. Die Apps suchen beim Öffnen (wenn die letzte Suche älter als 5 min ist) und im Hintergrund stündlich (`Updater.java`).

## Code-Karte

- `src/rebalancer.ts`: Bot-Kern für App und Rechner.
  - Zustandsmaschine `RebalanceState` (`src/state.ts`) mit den Schritten unstake → withdraw → collect → swapReward → swap → mint / increase → stake.
  - `kind: 'rebalance' | 'compound'`, Flags `switchStake` und `topUps`.
  - `state.leftover0/1` ist der eigene Rest des Bots.
  - Jeder Schritt wird gespeichert, ein Absturz mitten im Ablauf ist sicher.
- `src/app/engine.ts`: mehrere Positionen (Slots), Stake-Schalter (`requestStake`), Compound von Hand, Verlauf.
- `src/app/ui.ts`: Oberfläche mit 7 Reitern: Übersicht, Aero, DEXe, Pools, Bridge, Verlauf, Optionen. Dazu `icons.ts`
  (SVG-Symbole), `log-text.ts` (Protokolltext) und `web/style.css` (Design-System).
- `src/app/settings.ts`: Einstellungen. **Slot-Objekte nicht ersetzen**, die Engine hält Referenzen darauf.
- `src/app/device.ts`: Brücke zum Java-Teil, Antworten über `window.__aeroHttp`.
- `src/pools.ts` und `src/app/pool-finder.ts`: Filter, Klassifizierung und Ranking des Pool-Finders.
- `src/dexes.ts` und `src/dex-adapter.ts`: DEXe (Aero, Uniswap V3, PancakeSwap V3, SushiSwap V3; Uniswap V4 nur
  Verträge), ihre Verträge je Chain und die Unterschiede. `BOT_DEX_IDS` = was der Bot verwalten kann.
  Slots mit `dex` (Id `pos-<dex>-<chain>-<nr>`, Aero ohne dex wie bisher).
- `src/app/wallet-home.ts`: Guthaben, Preise (`oracle`), Senden (Prüfungen, Gas, Signieren unter `engine.sendLock`).
- `src/vaults.ts`, `src/app/vault-ui.ts`, `vault-trader.ts`, `my-vaults.ts`, `pool-details.ts`: Vault-Finder, ERC-4626
  Einzahlen/Abheben, „Meine Vaults“, Links zu Pool/Vault-Seiten (DefiLlama poolsEnriched).
- `src/app/trader.ts` (Tauschen, Anlegen), `aggregator.ts` (KyberSwap), `relay.ts`/`bridge.ts`/`bridge-ui.ts`
  (Bridge), `tx.ts` (`sendAndWait`), `logos.ts`/`logo-data.ts` (Logos), `wallet-history.ts` (Verlauf).
- `src/app/browser-wallet.ts` und `src/inpage/provider.ts`: Wallet im eingebauten Browser (EIP-1193/6963).
- `android/app/src/main/java/de/aerobot/rebalancer/`:
  - NativeBridge, Http (RPC, Telegram, `request` für Relay/KyberSwap), Yields (DefiLlama), Logos (Logo-Dienst),
    AppLock (Sperre, Fingerabdruck/PIN),
  - Updater, KeyVault, BotService,
  - BrowserPane, EngineHost, Storage, Notifications.
- `e2e/lokaler-test.ts`: Szenarien gegen echte Aero-Verträge auf anvil. Dazu gehören S (Stake-Schalter) und T (enge Stable-Range, fremder Trade zwischen Swap und Mint → Nachlegen, Rest ohne Rebalance eingezahlt).
- `e2e/uniswap-test.ts`: Uniswap V3 auf anvil (U1 Rebalance über das Startkommando, U2 Compound, U3 Status), mit
  `E2E_DEX=pancake-v3` bzw. `sushi-v3` dieselben Szenarien für PancakeSwap und SushiSwap.
- `e2e/app-test.ts`: die App in Playwright mit `fakeNative` (dort auch `lockStatus`, `setLock`, `authenticate`,
  `httpRequest` → `__apiRequest` mit nachgespieltem Relay und KyberSwap).

## Stolpersteine

- **Kein `increaseStakedLiquidity` beim Aero CLGauge.** Für eine gestakte Position braucht es den Ablauf: entstaken → increase → staken. Beim Entstaken in der Mindest-Stakezeit verfallen Rewards, deshalb wird vorher gewartet.
- **Nachlegen darf keine zweite Position minten.** `complete('swap')` geht bei `topUps !== undefined` zu `increase`. In `stepMint` gibt es zusätzlich einen Schutz.
- **Aufgeklappte Abschnitte im App-Test:** Details der Positionskarte (zum Beispiel „Zusammensetzung des Werts“)
  sind zugeklappte `<details>`. `innerText` enthält ihren Inhalt erst nach `summary` anklicken.
- **Reiter im App-Test über ihren Namen** (`aria-label`): Der Reiter Einstellungen zeigt sichtbar „Optionen“, der
  Positionen-Reiter heißt „Aero“. `gotoTab('Einstellungen')` und `gotoTab('Aero')`.
- **`test/aero-abi-snapshot.json` neu erzeugen** nach Änderungen an `src/abis.ts`: `npx tsx e2e/abi-snapshot.ts`
  (braucht die Aero-Kompilate und die Uniswap-Artefakte aus `e2e/vorbereiten.sh`).
- **Eigene CSS-Klassen für neue Listen im App-Test** (zum Beispiel `.best-pool`), sonst zählen Selektoren falsch.
- **Nur `gh api` (REST) funktioniert.** GraphQL, `gh pr` und `gh issue` gehen nicht.
- **Suchfeld im App-Test:** Der Pool-Finder filtert 250 ms nach dem Tippen und ersetzt dann die Liste. Erst auf die
  gefilterte Liste warten (`until(… count() === n)`), dann klicken, sonst trifft der Klick die alte Liste.
- **Pool-Finder-Selektoren:** Gruppen sind `.segmented.groups button`, Zeitraum `.segmented.windows`, Auswahl-Chips
  `.tag-chips` (aria-label = Name, auch „Favoriten“).
- **Neuer DEX:** in `dexes.ts` (Verträge, `BOT_DEX_IDS`), `dex-adapter.ts` (`dexAdapter`), `pools.ts` (`BOT_SLUGS`),
  `settings.ts` (`testContracts`), `config.ts` (Liste der DEXe des Rechner-Bots), Browser-Freigabe
  (`BrowserPane.java`, `browser-wallet.ts`), e2e-Test. Vorher Router-Typ on-chain prüfen (SwapRouter02 hat
  `factoryV2()`, der alte nicht).
- **Der Nutzer arbeitet am Handy.** Screenshots aus `dist/screenshots` zuschneiden und schicken.

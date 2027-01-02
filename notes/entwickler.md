# Für Entwickler: Aufbau und was in welcher Version neu war

[Zurück zur Übersicht](../README.md)

## Selbst bauen

Voraussetzungen: Node.js 20.12 oder neuer, JDK 17 und das Android-SDK (Plattform 36, Build-Tools 35).

```bash
git clone https://github.com/hanoi96international-gif/Trading-bot-.git
cd Trading-bot-
npm ci
cd android
echo "sdk.dir=/pfad/zum/android-sdk" > local.properties
./gradlew assembleRelease
```

Die APK liegt dann in `android/app/build/outputs/apk/release/`. Die Oberfläche (`npm run build:web`) wird
dabei mitgebaut. Zum Signieren eine Datei `android/keystore.properties` anlegen und den Keystore
daneben legen (`android/aero-bot-release.jks`). Beide gehören nicht ins Repository, `.gitignore` hält sie
heraus. Ein relativer Pfad bei `storeFile` zählt ab `android/app/`:

```properties
storeFile=../aero-bot-release.jks
storePassword=…
keyAlias=aerobot
keyPassword=…
```

Updates lassen sich nur mit **demselben** Keystore installieren. Geht er verloren, muss die App deinstalliert
und neu eingerichtet werden.

## Befehle, Aufbau und Versionen

```bash
npm test            # Unit-Tests (Range-, Swap-, APR- und Gewinn/Verlust-Rechnung, Einstellungen, Browser-Wallet, ABI-Abgleich)
npm run check       # TypeScript-Typprüfung
npm run build:web   # Oberfläche der App bauen (dist/web, wird ins Android-Projekt kopiert)
npm run test:web    # Web-App für iPhone und iPad in Chromium prüfen (nach build:web)
npm run e2e:walletconnect   # die WalletConnect-Wallet der App gegen den offiziellen Client von WalletConnect
npm run release -- "Was neu ist" "Noch etwas"   # nach ./gradlew assembleRelease: release/ mit APK, Prüfsumme, version.json
```

**Farben (ab 1.45.0):** Die Farbschicht steht am Ende von `web/style.css` (Abschnitt „color (1.45.0)“). Jede Karte
nimmt ihre Tönung aus `--tint` (drei Zahlen „r, g, b“, damit `rgba(var(--tint), a)` geht; kein `color-mix`, ältere
WebViews kennen es nicht); eine neue Karte bekommt eine eigene Klasse und die Farbe ihres Bereichs (`--tint-blue`,
`--tint-green`, `--tint-pink`, `--tint-violet`, `--tint-cyan`, `--tint-teal`, `--tint-orange`, `--tint-gold`). Die
Reiter tragen `tab-<id>`, die Schnellknöpfe `quick-<icon>`. `scripts/preview-css.mjs` zeigt gespeicherte Seiten des
App-Tests mit dem aktuellen Stylesheet. Hintergrund `#080a13` auch in `colors.xml`, in den Java-Ansichten und im
PWA-Manifest.

Eine neue Version veröffentlichen: in `android/app/build.gradle` `versionCode` erhöhen und `versionName`
setzen, in `android/` `./gradlew assembleRelease`, dann `npm run release -- "…"` mit den Neuerungen. Das
Skript prüft die Signatur und schreibt `release/aero-bot-<Version>.apk` (ältere davon löscht es),
`aero-bot.apk`, `aero-bot.apk.sha256` und `version.json`, und setzt den Download-Link in der README
auf die neue Datei.
Sobald das in `main` ist, zeigen die installierten Apps „Update verfügbar“.

Aufbau der App: Oberfläche und Bot-Kern (dieselben TypeScript-Dateien wie beim Rechner-Bot, `src/app/`
plus `src/rebalancer.ts`) laufen in einer WebView ohne eigenen Netzzugang (Content-Security-Policy
`connect-src 'none'`, ab 1.25.0 nur der WebSocket zum Relay von WalletConnect). Netzwerk, Speicher,
Schlüssel-Tresor, Weckalarme und Hintergrunddienst kommen aus dem Java-Teil in
`android/app/src/main/java/de/aerobot/rebalancer/`.

WalletConnect (ab 1.25.0): `src/walletconnect/` ist eine eigene, kleine Wallet-Seite des Sign-Protokolls v2 (ohne
das SDK): `crypto.ts` (Link `wc:…`, X25519, HKDF, ChaCha20-Poly1305, Umschläge Typ 0/1, JWT des Relays mit
did:key), `client.ts` (Relay über WebSocket, Pairing, Session, Anfragen, Antworten, Ereignisse; Zustand im Speicher
`walletconnect`, beantwortete Anfragen merkt er sich, falls der Relay sie noch einmal liefert). `src/app/
walletconnect-ui.ts` verbindet das mit der App: Karte „Mit Seiten verbinden“, Vorschlag, und für Anfragen dieselbe
`BrowserWallet` (mit `anyPage`) bzw. `SolanaDappWallet` wie der Browser der App, mit einem Dialog der App statt des
Android-Dialogs. Die App verbindet sich nur, solange sie vorne ist; der Relay hält Anfragen bis dahin.
`e2e/walletconnect-test.ts` prüft gegen `@walletconnect/sign-client` (wie DEX-Seiten es benutzen) über einen Relay
im Speicher (`e2e/walletconnect-relay.ts`; die neueren Clients schicken Vorschlag und Zusage mit eigenen
Relay-Methoden `wc_proposeSession`/`wc_approveSession` und abonnieren das Thema dabei nicht selbst). Im App-Test
leitet Playwright den WebSocket der Seite dorthin um (`routeWebSocket` gilt nur für Seiten, die danach geladen
werden).

Portfolio-Trader (ab 1.26.0): Regel und Rückblick in `src/trading/portfolio.ts`, ausgeführt von
`src/app/bot-runner.ts` (`stepPortfolio`, `portfolioBuy`, `portfolioSell`, `portfolioBridge`), Karte in
`src/app/portfolio-ui.ts`. Ab 1.29.0: Anteile nach Schwankung (`portfolioSlots`, `SLOT_VOL_DAYS` 60, `SLOT_CAP` 2,
`CoinSignal.slot`), Analyse je Coin in `src/trading/analysis.ts` (`analyseCoin`, `fibSwing`, `analysisLines`), die
Werkzeuge des Rückblicks `PORTFOLIO_TOOLS` (`reviewPortfolio(…, tools)` → `review.tools`). Gespeicherte Tageskerzen
sind `[Zeit, Schluss, Hoch, Tief]` (vorher `[Zeit, Schluss]`); `PORTFOLIO_RULE` steht im Buch (`book.rule`), ein
Bot mit älterer Regel liest die Kerzen neu und rechnet den Rückblick neu. Ab 1.52.0 Regel 3: `TREND_DAYS` 40/80/160,
`TREND_BAND` 0,02 (`trendSides` läuft einmal über die Kerzen und hält die Seite je Durchschnitt; `Series.sides`), das
Marktlage-Werkzeug nimmt `Series.average(200)`. Perps: `syncPerps` (jetzt async) liest bei verschwundenen oder
kleineren Positionen `userFillsByTime` (`userFillsRequest`, `parseFills`, `closedByFills` in
`src/hyperliquid-perps.ts`; zuerst die Ausführungen der Stop-Order `stopOid`, sonst alle nach `book.perpsSeenAt`, dem
Ende des letzten Blicks). Sparplan ab 1.52.0: `DcaBot.remindHours` (`remindHoursOf`, ohne Wahl `defaultRemindHours`),
`DcaBot.startAt` (Termin aus dem Formular, `add`/`update` setzen `nextAt`), `BotState.funds` (`DcaFunds`, gelesen von
`watchDcaFunds`/`dcaFunds` im Runner), `remindedFor`, `shortToldFor`/`shortToldAt`; Regeln rein in `src/bots.ts`
(`dcaCovers`, `dcaWatchTimes`, `dcaNotice`, `dcaNextLook` für `wanted()`, `dcaFundsText`, `dcaTurns`), Termine als
`exactWhenText`/`countdownText` (`bot-runner.ts`), Karte `.bots-dca-next` (`dcaPlanBlock`), Hinweis der Übersicht
`.bots-short-notice` (`shortPlans`). Ab 1.30.0: freies Geld im Vault
(`PortfolioBot.parkCash`, `PortfolioBook.cash`/`interestUsd`, `parkCash`/`unparkCash`/`paperInterest`/`readCash` im
Bot-Runner, Vaults über `cashVaults` aus dem Vault-Finder), Rückblick mit Zinsen (`reviewPortfolio(…, { cashApy })` →
`review.cash`), Bitcoin immer mitgeladen (`marketRegime` → `book.market`, Werkzeug `market`), Funding aus
`metaAndAssetCtxs` (`parseHyperliquidContexts` in `src/trading/candles.ts` → `CoinSignal.funding`,
`openInterestUsd`). Gesamtguthaben über die Zeit: `src/app/worth-history.ts` (Speicher `gesamtwertVerlauf`, seit 1.68.0
Fassung 2: je Blick alle Bestände mit Menge und Kurs, dazu die Ergebnisse der Positionen aus ihren eigenen Aufzeichnungen; `compare` zerlegt die
Änderung in Ergebnis und Zahlung, `travelling` hält halbe Wege wie eine Bridge fest). `ui.ts` `worthNow` sammelt den Blick ein: Eine neue Quelle
für Geld (Chain, Dienst) muss dort hinein, sonst zählt ihr Geld als ausgezahlt.
Ab 1.30.1: eigene Anteile je Bot (`PortfolioCash.shares`, `ParkedVault.shares`; `cashShares`/`yieldShares` rechnen
Bücher älterer Versionen einmal aus, `VaultTrader.planWithdraw(…, ownShares)`, `withdraw` gibt `burned`), das freie
Geld der Portfolio-Trader ist über `spendable` → `portfolioReserved`/`workOutReserve` für alle anderen Bots gesperrt,
Zustimmung `BotRunner.setParkCash`, Anzeige `parkedBox` in `portfolio-ui.ts` (auch für den Zins-Optimierer:
`ParkedVault.inUsd`/`valueUsd`/`apy`/`earnedUsd`), `cashChoices` und `finderVault` für die Karte.
Ab 1.32.0: Quelle `PortfolioBot.source` (Formular „Geld aus“), `PortfolioBook.spots` (Dollar in anderen Stablecoins,
gebucht von `creditSpot`/`debitSpot` bei Verkauf, Bridge, Kauf, Vault), `workOutReserve` gibt je Bot `BotReserve`
(Teile, gewünscht, fehlend; erst `spots`, dann die Quelle, ohne Quelle die größten), `ownStables` begrenzt Kauf, Bridge
und Parken auf das eigene Geld, `portfolioWallet`/`walletReserved` für Karte und Wallet-Liste (einmal je Minute neu,
dann `touch`), `portfolioBudgetCheck`/`portfolioBudgetText` und `PORTFOLIO_MIN_TRADE_USD` in `src/trading/portfolio.ts`,
`PortfolioBook.parkNote`, `PORTFOLIO_CASH_MIN_USD` 10.
Ab 1.53.0:
- `act` prüft nur Pläne mit `limited` gegen `limitProblem` (seit 1.51.0).
- `stepPortfolio` fängt die Fehler eines Coins ab (`book.blocked`). Ein Fehler, nachdem schon etwas gesendet war
  (`planRuns`), beendet den Durchlauf. Andere Fehler wirft er nur, wenn sonst nichts ging.
- `unparkCash` holt die Summe aller Käufe auf einmal.
- `checkHolding` vergleicht das Buch mit dem Wallet ohne die Coins anderer Bots (`traderReserved`); ein Fehlbetrag
  zählt erst nach `PORTFOLIO_SHORT_MS`. `coinsGone` bucht ihn als Entnahme: `capitalUsd` minus Kosten, `peakUsd` minus
  Wert, `PortfolioBook.withdrawnUsd` für das Ergebnis der Karte.
- `PORTFOLIO_REVIEW_MS`: der Rückblick monatlich.
- `coinPriceNow`/`paperPrice`: Papier zum Kurs von jetzt.
- `PortfolioBook.noData`/`young` für die Karte.
- `CANDLE_LARGE_PAUSE_MS`/`CANDLE_LIMIT_WAIT_MS` (`hooks.candlePauseMs` für Tests).
- `portfolioMoves` kauft einen Coin, den er noch nicht hält, ab `minUsd` (wie `runRule`).
- `portfolioBuildDays`/`portfolioBuildText` für Formular und Karte.

Ab 1.66.0 (Risiko auf der Karte): `BotRunner.setRisk` ersetzt die Einstellungen durch `withRisk(bot, risk)` (Hebel über
1× nur mit `calm`), auch bei Pause und ausgelöstem Not-Stopp; den hebt nur `update` (das Formular) auf. Ist nur das
Risiko anders (`portfolioRuleKey`), kommen die neuen Ziele sofort aus den gespeicherten Kerzen (`storedSignals`), und
`PortfolioBook.risks` (`RiskComparison`: Ergebnis und Rückgang mit jedem Risiko über dieselben Tage, `riskComparison`)
bleibt stehen. `riskShares` rechnet für die Rückfrage den Anteil in Coins heute mit beiden. `portfolioReviewDue` holt
den Rückblick neu, wenn er älter als einen Monat ist oder die beiden Risiken fehlen. Ändert der Nutzer etwas, während
die Kerzen laden, gibt `portfolioDay` `false` zurück und verwirft das Ergebnis; `checkNow` liest den Bot nach dem
Warten neu. Für alle Bots: `act` sendet nichts, wenn der Bot während der Kursabfrage gestoppt, geändert oder gelöscht
wurde. Karte: `riskBox`/`riskDialog` in `portfolio-ui.ts`, gemessene Zahlen seit 2021 in `PORTFOLIO_RISK_LONG`.
- Rebalancer: `planSwap` zählt den Wert der Position für die Tausch-Schwelle (`DUST_FRACTION`) nur, wenn das Budget
  ohne Tausch zum größten Teil passt (`fittingValue`). `RebalanceState.deposited` trennt in `finish` einen Compound
  bzw. eine Erhöhung ohne Einzahlung („ging diesmal nichts hinein“, „ist nicht erhöht“).
- `runBot`: ein Fehler ohne Antwort des Netzes (`BotNoAnswer`, `isNoAnswer`, sonst `eth_blockNumber` der Chain mit
  15 s Frist in `noConnection`) geht an `offline()` statt `failed()` (`OFFLINE_RETRY_MS`, `OFFLINE_TELL_MS`,
  `BotState.offlineSince/offlineTries/offlineTold`, `online()`). `run` nimmt `leftOut` zuerst.
- `stepGas`/`stepHarvest` fangen den Fehler einer Chain ab (Notiz je Chain); er gilt nur, wenn keine Chain ging oder
  schon etwas gesendet war (`planRuns`).
- `cutTo` (hinter `cutToRoom` und neu `cutToAction`): ein Rest des Tages unter `ROOM_STUB_SHARE` (1 %) des Limits je
  Aktion oder ein Schnitt unter `MIN_ACTION_USD` ist `undefined` (wartet auf den nächsten Tag). Stop-Loss und
  Trailing-Stop: `cutToAction`, `limited: false`.
- Zins-Optimierer: Wechsel mit `limited: false`, freies Geld nur bis `cutToRoom` (`idleAlong`); `rememberVault`
  löscht `betterId`/`betterSince` nur bei einem anderen Vault.
- Sparplan: mit `dipBoost` und zu wenig für den 1,5-fachen Betrag der normale (`base`); `dcaFunds` zählt einen
  Rücksetzer nur nach unten.
- `perpsStops`: setzt neue Stops vor dem Löschen der alten (`place[].old`), nicht gelöschte bleiben in
  `book.stopOids` und gehen beim nächsten Blick.
- `swapRewards`: nach `MAX_SWAP_TRIES` gescheiterten Tauschen bleibt der Reward im Wallet.
Hyperliquid im Reiter „ETF & Aktien“: `src/hyperliquid-funds.ts` (Namen und Arten: erst die Tabelle nach Ticker, dann die
Kategorie, die der Betreiber angibt: `perpConciseAnnotations`; Spot-Token nur über ihre Token-Id), `src/app/hl-funds.ts`.

HyperCore (ab 1.27.0): `src/hypercore.ts` (MessagePack, Hash und Signatur der Aktionen wie Hyperliquids Python-SDK
`hyperliquid/utils/signing.py`: Überweisungen als lesbare EIP-712-Daten „HyperliquidSignTransaction“, Orders und
`evmUserModify` als „L1-Aktion“ mit Domain „Exchange“ und Chain-Id 1337; Spot-Markt, Guthaben und Orderbuch lesen,
`planCoreSwap`), Oberfläche in `src/app/hypercore-ui.ts` (`HyperCoreView`: Zeilen der Wallet, Bridge-Karte,
Tausch-Karte, Schalter der Blöcke). Ab 1.43.0 `systemAddress`, `bridgeToken` (Dezimalstellen auf HyperEVM =
`weiDecimals + evm_extra_wei_decimals` aus `spotMeta`), `crossingWei`, `toCoreTransferData`, `usdcDepositData`
(`deposit(amount, destinationDex)` der CoreDepositWallet, 4294967295 = Spot), `usdClassTransferAction` und
`parsePerpAccount` (`clearinghouseState`). Gaslimit auf HyperEVM: `fitGasLimit` und `usesBigBlocks` in `src/chain.ts`
(`eth_usingBigBlocks`, zwei Minuten gemerkt). Im Verlauf hat HyperCore die Id 1337 (wie bei Relay). Ab 1.28.0
schaltet `Chain.send` bei einem `BlockGasError`, der in einen großen Block passt, über `Chain.bigBlocks` um
(`BigBlockSwitch` in `src/chain.ts`, umgesetzt von `HyperBigBlocks` in `src/hypercore-blocks.ts`: `userRole` auf
HyperCore, bei „missing“ 0,1 HYPE an `0x2222…2222`, `evmUserModify`, warten auf `eth_usingBigBlocks`, nach der
Quittung zurück). Die Engine hält eins je Chain mit großen Blöcken (`Engine.bigBlockSwitch`, gemerkt unter
`grosseBloecke:<chain>:<adresse>`, zurückgeschaltet auch am Ende jedes Durchlaufs); der Browser der App
(`browser-wallet.ts`) und der Rechner-Bot (`src/index.ts`) nutzen dasselbe.

Hängende Transaktionen (ab 1.28.1): `Chain.sendOnce` wartet `speedUpAfterMs()` (45 s, mit großen Blöcken 150 s) auf
die Quittung und wirft dann `PendingError`. `Rebalancer.settlePending` fragt `Chain.checkPending(tx, waitMs)` (alle
Versionen: `PendingTx.replaced`; Status `pending` mit `waitsFor`, wenn eine frühere Nonce der Wallet offen ist),
beschleunigt mit `Chain.speedUp` (gleiche Nonce und gleicher Inhalt, Gebühren aus `fasterFees`; die neue Version wird
vor dem Senden gespeichert), höchstens `MAX_SPEED_UPS` mal, und ersetzt eine blockierende frühere Transaktion nach
`BLOCKED_CANCEL_MS` (`Chain.cancel`). `runRebalance` bleibt dabei im Durchlauf (`RUN_BUDGET_MS` 10 min).
`sendAndWait` (`src/app/tx.ts`) beschleunigt ebenso. `PostRpcProvider` mit `relayTransactions` (nur ohne eigene
RPC-URL, `publicRpcsOnly`) schickt `eth_sendRawTransaction` zusätzlich an die anderen RPCs der Chain. Test:
`test/speed-up.test.ts`, Szenario W in `e2e/lokaler-test.ts` (`CrashProvider.minTip`: eine volle Chain nimmt den
Tausch mit 1 wei an und baut ihn nie in einen Block ein).

Lern-Trader (ab 1.25.0): `src/trading/` (Kerzen, Indikatoren, Bibliothek der Einstiege, Backtest, Statistik, Lernen
und Level), ausgeführt von `src/app/bot-runner.ts` (`stepTrader`, `traderTrade`), Karte in `src/app/trader-ui.ts`.

Web-App für iPhone und iPad (ab 1.19.0): `npm run build:web` baut zusätzlich `dist/pwa` aus `src/app/web-main.ts`.
`src/app/web-platform.ts` spielt dort den Java-Teil: Es baut dasselbe Objekt `AeroNative` wie `NativeBridge.java`
(Speicher in IndexedDB, Netz über `fetch` mit denselben erlaubten Hosts wie `Http.java`, die DefiLlama-Liste gefiltert
wie in `Yields.java`, Benachrichtigungen und Logo-Dienst über den Service Worker `web/pwa/sw.js`, Sperre und
Bestätigen mit Face ID oder Passwort, Web Locks gegen eine zweite Instanz), danach startet `main.ts` unverändert.
`src/app/web-vault.ts` verschlüsselt den Schlüssel: ein zufälliger Datenschlüssel, verschlossen einmal mit dem
Passwort (PBKDF2-SHA256, 600.000 Runden) und einmal mit der PRF-Ausgabe eines Passkeys (HKDF), jeweils AES-256-GCM
mit dem Zweck als zusätzlichen Daten. `scripts/release.mjs` kopiert `dist/pwa` nach `docs/`, das GitHub Pages
ausliefert (Einstellung des Repositorys: Pages, Branch `main`, Ordner `/docs`). `npm run test:web` prüft die
Web-App in Chromium mit iPhone-Maßen und einem virtuellen Passkey (Tresor, Face ID, zweiter Tab, Service Worker).
Ab 1.28.1 meldet `main.ts` offene Rebalances an die Plattform (`setOperation`, Text aus `engine.openOperations()`);
`src/app/web-operation.ts` (`OperationWatch`) hält dann den Bildschirm an (Wake Lock), zeigt beim Verlassen der App
eine Erinnerung über den Service Worker und erkennt Pausen der Seite an einer Lücke im Herzschlag (5 s, ab 90 s gilt
die Seite als angehalten; Desktop-Browser drosseln versteckte Timer auf etwa einen je Minute). Eine Pause geht über
`onFrozen` als Warnung ins Protokoll der offenen Positionen (`frozenNote`). Android braucht das nicht
(`setOperation` fehlt dort, der Hintergrunddienst läuft weiter).
Ab 1.35.0 hält `src/app/web-viewport.ts` (`watchViewport`, aus `web-main.ts`) die Reiter-Leiste an der Unterkante:
Es vergleicht bei jeder Änderung von `visualViewport`, beim Scrollen, bei Fokus und Klassenwechseln von body die
Lage der Leiste mit dem sichtbaren Bereich und schiebt sie über `--bar-shift-x/-y` nach unten zurück (`barShift`,
nie nach oben, nicht bei Zoom); bei offener Tastatur (`keyboardOpen`) trägt body die Klasse `typing`, die Leiste ist
dann weg. Dazu `maximum-scale=1` in `web/pwa/index.html` und 16 px in Feldern auf iOS (`@supports
(-webkit-touch-callout: none)` in `web/style.css`), damit iOS beim Tippen nicht zoomt; `html.web-app` gibt oben
Platz für die Statusleiste. `npm run test:web` spielt den Fehler mit einem verschobenen `visualViewport` nach.
Ab 1.36.1 scrollt in der Web-App das Dokument nicht mehr (`html.web-app`: html und body 100 % hoch, `overflow:
hidden`), die Seite scrollt in `#app`. Code, der die Seite scrollt, nimmt `pageScroller()`/`scrollPage()` aus
`src/app/dom.ts` (in der Android-App das Dokument), nicht `window.scrollTo`. `watchViewport` setzt ein von iOS
verschobenes Dokument auf 0 zurück, sobald kein Feld den Fokus hat.
Die Logos der DEXe, Chains und Reward-Token ohne Logo in `@web3icons/core` schreibt `scripts/dex-logos.mjs` nach
`src/app/dex-logo-data.ts` (`DEX_EXTRA_LOGOS`, `PROTOCOL_LOGOS`, `CHAIN_EXTRA_LOGOS`); neu laufen lassen, wenn ein
DEX dazukommt (braucht icons.llamao.fi).

Solana (ab 1.21.0), ohne `@solana/web3.js` (nur `@noble/curves` und `@noble/hashes`):
- **Portfolio-Trader mit Hebel (ab 1.50.0):** `src/hyperliquid-perps.ts` (Markt aus `metaAndAssetCtxs`, Konto aus
  `clearinghouseState`, `frontendOpenOrders`; Orders wie hyperliquid-python-sdk: `perpOrderWire` mit den Schlüsseln
  `a, b, p, s, r, t`, Stop als `trigger` mit `isMarket, triggerPx, tpsl`, `updateLeverageAction`, `cancelAction`;
  Preise 5 signifikante Stellen und höchstens 6 − szDecimals Nachkommastellen; getestet mit den Signaturen aus
  `tests/signing_test.py` des SDK). `src/trading/portfolio-perps.ts`: `perpsMoves` (Ziel = `signedWeight` × Hebel ×
  Kapital, Band wie auf Spot, Wechsel long/short schließt zuerst), `perpsStopDistance`, `stopIsStale`. Rückblick:
  `reviewPortfolio(…, { perps })` mit Hebel, Shorts (`PERPS_SHORT_RULE` 'net'), Funding je Tag, Stop und Liquidation
  (alle Coins am Tagestief gegen 3 % Erhaltungsmarge). `bot-runner.ts` `stepPortfolioPerps`: Papier
  (`paperPerpsLook`/`paperPerpsFill`) oder echt (`syncPerps` gleicht Buch und Konto ab, `perpsTrade` über `act`,
  `perpsStops`), signiert mit `signL1Action` wie die HyperCore-Karte (`coreNonce` geteilt). Ab 1.51.0:
  `PortfolioBook.perpsOrder` vor dem Senden gespeichert, `takeOverLostOrder` übernimmt eine Position, die eine Order
  ohne Antwort gemacht hat (eine Ablehnung der Börse ist `CoreRefusal` und lässt nichts offen); `perpsStops` läuft auch
  gleich nach einer Order, `safeStopPx`/`stopBeyondLiquidation` halten den Stop 3 % vor der Liquidation;
  `BotRunner.closePerps` („Alle Positionen schließen“) über den Not-Stopp-Weg.
- **Keine doppelte Aktion (ab 1.51.0):** `BotRunner.act` speichert vor `plan.run` `state.inFlight` (Titel, Dollar, Chain,
  Nonce `latest` der Wallet; nicht für Hyperliquid, dort `perpsOrder`), gelöscht nach dem Buchen oder bei einem klaren
  Fehler; nur „Keine Bestätigung“ lässt ihn stehen. `step` ruft zuerst `settleInFlight` (Nonce gleich → weiter, offene
  Transaktion → warten bis 30 min, neue Nonce → „Unklar, ob …“, zählt fürs Tageslimit, Sparplan nächster Termin, sonst
  30 min Pause).

- `src/solana/`: `base.ts` (Base58, Base64, compact-u16), `keys.ts` (ed25519, Ableitung wie Phantom über SLIP-0010
  m/44'/501'/n'/0', Import als Base58 oder Zahlenliste), `programs.ts` (System, Token, Token-2022, Token-Konten
  (ATA, PDA), Compute-Budget, Memo; `mintUiMultiplier` liest die Extension `ScaledUiAmount`, Typ 25, aus dem
  Mint-Konto, ab 1.47.0), `tx.ts` (Nachrichten legacy und v0 mit Lookup-Tables, lesen und bauen),
  `rpc.ts` (`SolanaRpc` über mehrere Knoten: publicnode lehnt `getTokenAccountsByOwner` ab und gibt höchstens 10
  Konten je `getMultipleAccounts`; `sendAndConfirm`), `guard.ts` (`checkMessage`: Gebühr zahlt die Wallet, sie
  unterschreibt allein, nur erlaubte Programme; `checkSimulation`: Konten der Wallet nach der Simulation).
- `src/app/solana-wallet.ts` (Guthaben, Senden; ohne Token-Konten vom Knoten die Liste von Jupiter
  `/ultra/v1/holdings`), `src/app/solana-swap.ts` (`SolanaTrader`: Jupiter, Raydium und Relay gleichzeitig,
  `SOURCE_PROGRAMS` je Quelle), `src/app/solana-ui.ts` (`SolanaView`: Karte auf der Übersicht, Modus „Solana“ des
  Reiters Swap). Der Schlüssel liegt im Tresor neben dem der EVM-Wallet (`src/app/vault-secret.ts`,
  `packKeys`/`unpackKeys`). Bridge: `relaySolanaStep` in `src/app/relay.ts`, `prepareFromSolana` in
  `src/app/bridge.ts` (Relay-Chain 792703809).
- Tests: `test/solana.test.ts` (Testvektor von SLIP-0010, die Adresse, die Phantom für die bekannte Test-Phrase zeigt, Transaktionen), `test/solana-app.test.ts` (mit
  echten Antworten von Jupiter, Raydium und Relay in `test/fixtures/`). Im App-Test spielt `e2e/solana-mock.ts`
  (`SolanaMock`) eine Solana-Chain im Speicher nach: Guthaben, Token-Konten, Simulation, Senden mit Prüfung der
  Unterschrift und ein Tausch-Programm unter der Adresse von Jupiter.

Solana-Positionen (ab 1.22.0): `src/solana/clmm-math.ts` (Q64.64, Ticks, Liquidität und Beträge wie die Programme),
`layout.ts` (Anchor-Konten und Instruktionen), `whirlpool.ts` und `raydium-clmm.ts` (Pools, Positionen, Tick-Arrays,
PDAs, Instruktionen), `clmm.ts` (`pendingEarnings`), `clmm-plan.ts` (Abholen, Abziehen, Anlegen, bei Orca Verschieben
über `reset_position_range`, Einzahlen; `rangeAround`, `swapForRange`, `depositAmounts`). `src/app/solana-positions.ts`
(`SolanaPositions`: Lesen, Suchen, Knöpfe und der Bot als Ablauf withdraw → reward → swap → deposit; jeder Schritt im
`job` gespeichert, die Transaktion vor dem Senden in `job.out`; `checkOwnSimulation`; ab 1.53.0 merkt `send` andere
Token, die eine Transaktion laut Simulation bringt, in `out.gained`, und `rewardStep` tauscht sie ab
`REWARD_SWAP_MIN_USD` über den `SolanaTrader`; `discoverMeteora` findet Meteora-Positionen über
`getSignaturesForAddress` der Wallet (ab 1.53.0 seitenweise zurück: `older`/`olderUntil` im Stand, auch über eine
Lücke von mehr als einer Seite), `getTransaction` einzeln mit `maxSupportedTransactionVersion` 1 (auf Mainnet
gibt es seit 2026 Transaktionen der Version 1, mit 0 lehnt der Knoten sie ab) und den Kopf der Konten
(`getMultipleAccounts` mit `dataSlice`, `positionHead`); Stand im Speicher `solanaMeteoraSearch`), `src/app/solana-positions-ui.ts`
(Karten, Dialoge), Speicher `solanaPositions`. Tests: `test/solana-positions.test.ts` (echte Konten eines Orca- und
eines Raydium-Pools, echte Antworten der Pool-Schnittstellen, der Bot auf einer nachgespielten Chain: Rebalance,
Absturz mitten im Rebalance, Anlegen); im App-Test liegen die Konten von Orca im `SolanaMock`. Die Instruktionen sind
an Mainnet als echte Besitzer simuliert (nichts gesendet).

Neu in 2.4.2: **Was ein Tausch kosten darf** steht an einer Stelle, `src/swap-guard.ts` (`swapLimit`, `swapCost`, `swapDoubt`, `guardedSlippage`): Kosten gegen den Preis des Pools direkt davor, Gebühr und Price Impact zusammen. Ein Paar aus zwei Währungen (`isSteadyPair`, nach der Adresse) hat eine engere Grenze und eine engere Slippage.
EVM (`rebalancer.ts`): `waitsForSwap` fragt vor dem Abziehen (Stand `BotState.swapDoubt`, Anzeige `BotStatus.swapDoubt`), `tooDear` in `stepSwap` vor jedem Absenden (Stand `RebalanceState.swapDoubt`, `retryAt` in 30 Sekunden; Range und Tausch werden bei jedem Blick neu geplant, der Vermittler neu gefragt), `rewardLoss` für Rewards.
Solana (`solana-positions.ts`): `waitsForSwap`/`swapDoubtOf` davor (`SolanaSlot.swapDoubt`, `holdOf` = `swap`, `nextLook` 30 Sekunden), `dearSwap` in `swapStep`, `pauseForSwap` mittendrin. Die alte Grenze `SWAP_MAX_LOSS` (5 % gegen den Markt) gilt zusätzlich.
Messungen: `notes/tausch/stable-kosten.ts` (Kosten in allen Stable-Pools), `notes/tausch/grenze-pruefen.ts` (wen die Grenze aufhält). Gegenproben: `notes/tausch/gegenproben/`.

Neu in 2.4.1: Eine leere Antwort ist nur so viel wert wie der Knoten dahinter. Am 01.01.2027 hatte Inks Gateway seine Knoten verloren und las „latest“ am Block 0: `eth_getCode` „0x“, Guthaben und Nonce 0, und ein Bündel über Multicall3 (das es dort schon gibt) kam mit „Erfolg“ und lauter „0x“ zurück. Die App hielt das für die Wahrheit, weil „0x“ bei einem Aufruf sonst „kein Vertrag“ heißt (`isDefinite`).
Jetzt fragt `PostRpcProvider` nach jeder leeren Antwort auf „latest“ (`foundNothing`) den Knoten nach seinem Block (`behindNothing`, gilt 2 Sekunden; ein Bündel mit frischer Blockzeit beweist es ebenso), und jedes Bündel fragt die Zeit seines Blocks mit ab: Ist sie über 30 Tage alt (`isAncient`), zählt das ganze Bündel nicht. Nennt der Knoten keinen Block, kommt der nächste dran, sonst heißt es „keine Antwort“. „Kein Multicall3“ gilt nur noch zehn Minuten.
Dazu, als zweite Sicherung: Ein Vertrag, den die App selbst nennt (`isOwnManager`), ist da, was immer ein Knoten sagt. Fehlt er, wirft der Bot `contractNotYet` (ein `LaggingNodeError`, er wartet) statt `ConfigError` (er hält an): in `Rebalancer.initV3`, `connectChef`, `UniswapV4.init`, `farmedPositions` und `Engine.findOn`. An allen 14 echten Chains nachgesehen: kein genannter Vertrag fehlt. Auf einer Test-Chain (`rewardToken` gesetzt) bleibt es beim `ConfigError`.
dRPC ohne Knoten für eine Chain antwortet mit HTTP 400 und „the method eth_call does not exist/is not available“: gilt als Störung, wenn es eine Methode ist, die jeder Knoten hat (`EVERY_NODE_HAS`). Ob ein Knoten als Ersatz taugt, sagt `notes/tempo/knoten-pruefen.ts` (ohne Argumente: alle Knoten der App).
Bridge: `parseChains` lässt abgeschaltete Chains in der Liste (`off`), `ownOff` nennt die der App. Die Liste gilt 30 Minuten, solange etwas aus ist 5 (`chainsFresh`, `keepFresh` liest sie neu und zeichnet nur, wenn sich etwas geändert hat; bis 2.4.0 bis zum Neustart der App). `CHAIN_DISABLED` auf ein Angebot zählt wie ein stummer Dienst. Bots fragen vor jedem eigenen Senden `checkCalm`: Ab drei abgeschalteten Chains der App (`MANY_OFF`) oder wenn eine der beiden aus ist, geht nichts hinaus. Auch als Quelle für Tausche auf Solana fällt Relay dann weg (`trouble` in `solana-swap.ts`; die anderen Quellen bleiben).
Ein `null`, wo immer eine Zahl steht (`NEVER_NULL`: Gaspreis, Blocknummer, `eth_call` …), ist ebenso keine Antwort. Bis 2.4.0 stolperte der Code darüber und der Bot zählte es als eigenen Fehler („die Antwort war unvollständig“); gefunden vom Zufallsklicker mit gestörten Antworten.
Orders bei Hyperliquid: `parseExchange` kennt nur „ok“ und „err“; alles andere sagt nichts über den Auftrag und wirft wie eine ausgebliebene Antwort. `orderOutcome` ist die eine Stelle, die das Ergebnis einer Order liest; `lost` heißt: angenommen, aber die Antwort sagt nicht, was daraus wurde. Dann sieht die App im Guthaben nach, der Portfolio-Bot übernimmt beim nächsten Blick, was ausgeführt wurde (`perpsOrder` bleibt stehen), und der Carry lässt den Short stehen, statt ihn zu schließen und gekaufte Coins zu vergessen.
Die echten Antworten von dem Tag: `test/fixtures/relay-chains-2027-01-01.json`, `test/node-trouble.test.ts`, `test/lost-nodes.test.ts`, `test/bridge-off.test.ts`; Gegenproben `notes/pool-suche/gegenproben/stoerung-*.json`.

Neu in 2.4.0: Byreal und PancakeSwap auf Solana. Beide sind Abkömmlinge von Raydiums CLMM-Programm. `raydium-clmm.ts` nimmt deshalb überall den DEX als erstes Argument (`RaydiumDex`, `raydiumProgram`, `raydiumDexOf`); `clmm-programs.ts` ist die eine Stelle, an der Orca und die drei zusammenkommen (Programm ↔ DEX, Pool, Position, Tick-Arrays, `positionCandidates` für die Suche nach dem NFT, `rangeAccounts` für die Miete). Nirgends mehr „orca oder sonst raydium“ schreiben.
Was sie unterscheidet: **Byreal** hat Tick-Arrays, die mit ihren Ticks wachsen (`growthOfArray`: Die Miete dafür zahlt, wer den Tick zuerst benutzt), und eine eigene Gebühr je Pool statt der aus der Config (`parseRaydiumPool`, Byte 393). Bei vier Pools bewegt sich die Gebühr mit dem Markt und der Größe des Tauschs (`movingFee`, Byte 1096, Bit 4; USDC/USDT, SOL/USDC, USD1/USDC). Der feste Teil sagt dann fast nichts (0,0001 %); `feeRate` ist dort der gemessene Schnitt: Der Pool zählt selbst, was hereinkam und was seine Anleger davon bekamen (`meanFee`). Der Schnitt wandert: Einen Pool mit Adresse nie an seiner Gebühr wiedererkennen (`offerLike`).
Byreals eigener Server weist manche Länder ab (403, auch die USA, wo das Verzeichnis gebaut wird). Deshalb fragt ihn niemand: Alle Pools kommen in einer Antwort aus den Konten des Programms (`SolanaRpc.programAccounts`, `byrealPoolsIn`, `chainOffers`), 137 Pools in 0,3 Sekunden. Das beantwortet von den Knoten ohne Schlüssel nur `api.mainnet-beta.solana.com`, und Browser weist er ab: Die Web-App nimmt dann die Pools des Verzeichnisses (`hooks.listed`). Den Umsatz sagt das Verzeichnis, sonst GeckoTerminal (`tradeOf`); weiß es keiner, steht keine APR da.
**PancakeSwap** hat noch das Konto je Range (`protocol_position`, 225 Bytes), das Raydium abgeschafft hat. Seine Liste sieht aus wie die von Raydium und ist es nicht ganz: höchstens 100 Pools je Seite (bei mehr HTTP 422), die Pools direkt in `data`, das Ende in `pagination.totalPages`, der Preis andersherum (so viele A für ein B). Echte Antworten: `test/fixtures/solana-pancake-antworten.json`. Fremde Webseiten lässt der Server nicht fragen (kein CORS): Die Web-App nimmt wie bei Byreal die Pools des Verzeichnisses und liest sie an der Chain (`pancakeNamed`, `listedPools`), und die App auf Android tut dasselbe, wenn er schweigt. 16 seiner 20 größten Pools sind Nachahmer („ՍЅᎠТ“ gegen 3 Cent echtes USDT): `uncounted` zählt einen Pool mit unbekanntem Token höchstens doppelt so hoch wie seine ärmere Seite, auch wenn kein Kurs da ist.
Die Namen und die Liste der DEXe auf Solana stehen in `pools.ts` (`SOLANA_DEX_IDS`, `SOLANA_DEX_NAMES`, `solanaDexNames`, `isSolanaDex`): Texte zählen die DEXe nicht mehr selbst auf. DexScreener kennt Byreal nicht und nennt PancakeSwap dort `pancakeswap`; DefiLlama kennt keinen der beiden. Tests: `solana-clmm-programs` (echte Konten in `test/fixtures/solana-byreal-pancake.json`), `solana-place`, `solana-verzeichnis`, an den echten Programmen `e2e/solana-clmm-test.ts`.
`npx tsc` prüft `e2e`, `scripts` und `notes` nicht: Nach einer Änderung an einer Signatur dort nach den Aufrufen suchen.
Kleines aus den letzten Läufen: Byreals Pools verlinken auf GeckoTerminal (`solanaEntry`; DexScreener kennt den DEX nicht, die Seite wäre leer). Ein Kaufkurs für die Steuer über 10 Millionen Euro je Stück wird abgelehnt (`costProblem`, `tax.ts`; gefunden vom Zufallsklicker).
„Tag je 1.000 $“ unter einem Cent steht als „< 0,01 $“ da (`dailyText`, `dom.ts`; auf 360 Punkten war „0,000018“ abgeschnitten).

Ebenfalls neu in 2.4.0, für das Tempo: `Trader.readAhead` liest die Pools eines Paars, sobald beide Token im Tauschformular stehen; `prepareSwap` fragt die Wege, während es Guthaben und Gas liest (`asking`). Das Pool-Verzeichnis kommt in Portionen herein (`inPieces`, `mapInPieces` in `breathe.ts`, `readingDirectory`). Ein Knoten, der seinen neuesten Block nicht findet, gilt als gestört (`troubleOf`), der Grundpreis kommt dann über `latestBaseFee`.

Neu in 2.3.4: „Finden“ reagiert sofort und liest die APR je Range in Sekunden. Auswahlfelder: `onChoice` (`dom.ts`) gibt den Fokus ab, bevor neu gezeichnet wird (die Seite wird nicht gezeichnet, solange ein Feld den Fokus hat, und ein `<select>` behält ihn nach der Wahl); gilt für Finden, Bridge, Solana, HyperCore und die Steuertabelle.
Was den Prozessor belegte: ethers wandelte jede einfache Frage siebenmal um. `light-read.ts` schreibt und liest die häufigsten von Hand (Pool eines Paars, Preis, Liquidität, Guthaben), `PostRpcProvider.call` gibt einfache Aufrufe unverändert weiter, `address-hash.ts` merkt sich die Prüfsummen der Adressen, `plainWords` (`lazy-interface.ts`) schreibt Adressen und Zahlen selbst, `tapeRows` (`gauge-pools.ts`) liest nur die gebrauchten Spalten der Bänder von Aero.
Was wartete: `RangeReader` liest 30 statt 4 Pools zugleich und vergisst, was nicht mehr zu sehen ist. `ChainPools.read` fragt alle Chains zugleich und meldet jede für sich; `ChainPools.few` und `PoolFinder.first` lesen die Aero-Pools auf dem Bildschirm vor den 1.500 übrigen (`scanGaugePools(…, only)`, die Factory muss sie kennen). Bis eine Chain neu gelesen ist, bleiben die letzten Gauges stehen; schweigt sie, sechs Stunden lang (`SILENT_KEEPS_MS`).
`takeSoon` stellt die Liste nicht für jede der zwölf Quellen einzeln neu zusammen. Java: `Lanes` statt eines festen Vorrats von vier Threads: vier Anfragen je Host, 24 insgesamt; `http.maxConnections` entsprechend.
Messen: `scripts/rehearsal/finden.ts <Gruppe> 4` (echte Daten, Prozessor auf ein Viertel, Bahnen wie am Handy; `PROFILE=` und `TRACE=`, lesbarer Bau mit `READABLE=1 npm run build:web`, danach ohne neu bauen). Tests: `light-read` (alles gegen ethers), `lazy-interface`, `gauge-pools`, `pool-finder`, `range-reader`, `LanesTest`; der App-Test wählt in Auswahlfeldern jetzt wie ein Finger (mit Fokus).

Neu in 2.3.3: Kein Tausch der Bots ohne Prüfung. Solana (`solana-positions.ts`): `refusal` vergleicht jedes Angebot mit `fairOut` (Marktkurs, sonst Kurs des Pools; `SWAP_MAX_LOSS` 5 % plus Transfergebühr) und gilt in `swapStep`, für Rewards, beim Auflösen und in `buySol`.
`withoutSwap`: Compound und Erhöhen zahlen ohne Tausch ein, Rebalance und Umzug warten mit `SolanaPoorOffer` (`tellPoorOffer` meldet einmal); nach `MARKET_DOUBT_MS` (1 Stunde) und bei allem von Hand (`job.ownPrice`) zählt der Kurs des Pools. Davor steht `farDoubt`: Passt der Preis des Pools nicht zum Markt, beginnt der Rebalance gar nicht erst. `REWARD_TRIES`: zwei Runden mit Minuten dazwischen, wenn alle Tausch-Dienste schweigen.
`SwapPlan.unmeasured` (`trader.ts`): Ohne Dollarkurs ließ sich der Verlust auch nicht messen (`silent`: keine Antwort, `small`: Betrag zu klein für eine Probe, `IMPACT_PARTS`); `checkImpact` (`bot-runner.ts`), `zapProblem` und der Kostenkasten (`BuyProbe.unmeasured`) lehnen dann ab. `checkBridge`: was eine Überweisung der Bots mit Relay höchstens kosten darf (`maxLossPercent` plus `BRIDGE_FEE_ROOM_USD`),
nach den Kursen der App, sonst denen von Relay, sonst dem Verhältnis der Mengen. `silentCause` (`no-connection.ts`) und `silence` (`chain-error.ts`): Wer einen Fehler neu in Worte fasst, hängt damit die Ursache an, sonst zählt ein stummer Dienst doch als Fehlschlag. `troubleOf` und `rpc.ts`: Ein nacktes Wort oder eine Zahl statt eines JSON-Objekts ist keine Antwort.
`tableYear` (`tools-ui.ts`): das gewählte Jahr der Tabelle übersteht das Neuzeichnen.
Tests: `solana-loss` (neu), `solana-price-doubt`, `solana-positions`, `bot-runner`, `zap`, `swap-ways`, `node-trouble`, `solana-send`, `solana-orders`, `bridge-destination`. `swapStops` (`e2e/solana-swaps.ts`) teilt große Kursbewegungen im Test auf.
Neu in 2.3.3 (Rewards auf den EVM-Chains): Kommt das Angebot von KyberSwap oder Velora für die Rewards nicht durch, hält das den Ablauf nicht mehr auf (`stepSwapReward` in `rebalancer.ts`): Die eigenen Pools des DEX tauschen, wenn sie höchstens 5 % weniger zahlen (`REWARD_OWN_LOSS`), sonst fragt der Bot bis zu dreimal neu (`REWARD_OFFERS`, `rb.rewardOffers`) und behält die Rewards dann im Wallet, für den nächsten Tausch (`rewardCarry`). Vorher pausierte der Bot nach fünf Fehlern immer wieder, und beim Rebalance lag das Geld so lange im Wallet. Ein stummer Dienst ist kein „kein Weg“: Auch dann fragt er neu. Test: `reward-offer`.

Neu in 2.3.3 (Kurs trotz Staub): Hatte der einzige Pool eines Tokens weniger als 500 $ hinter seinem Preis und stimmte dieser mit dem Markt überein, verwarf `PriceOracle.look` beide (seit dem Marktkurs in `prices.ts`, auch in 2.3.2): kein Kurs, „unbekannt“ bei der APR der Rewards (BLACK auf Avalanche, NOVA auf Ethereum). Nur wenn die beiden sich widersprachen, galt der Marktkurs. Jetzt gilt er auch dann. Gefunden von den Proben an Kopien. Der Rechner-Bot nimmt außerdem ein doppelt zugestelltes Strg+C (tsx unter Last) nicht mehr als „sofort abbrechen“ (`SAME_SIGNAL_MS` in `index.ts`).

Neu in 2.3.3 (Tauschen): `Trader.prepareSwap` (`trader.ts`) sammelt mit `byHand: true` alle Wege (`Offer.ways`, je Weg eine feste Kennung: `pool:<dex>:<pool>`, `mid:<token>`, `kyberswap`, `velora`), probt sie an der Chain und macht aus einem davon den Plan (`planOf`). `chooseWay(plan, id)` nimmt einen anderen, ohne neu zu fragen; `renew` rechnet denselben Tausch neu,
`besides(plan, failed)` nimmt nach einem Fehlschlag den nächstbesten. Von selbst nimmt die App nie einen Weg über `MAX_HOOK_SWAP_COST_PIPS` und keinen zu einem Token, der sich nicht wieder verkaufen lässt (`mustChoose`: Es muss jemand antippen). `swap-ways-ui.ts`: `wayLines` und `waysList` (die Liste), `SwapChoice` (dieselbe Auswahl in einem Fenster).
Die Probe: `rehearsal.ts` legt der Wallet für einen einzelnen `eth_call` den Code von `scripts/rehearsal/Rehearsal.sol` an ihre Adresse (`rehearsal-code.ts`, erzeugt mit `scripts/rehearsal/uebersetzen.ts`) und spielt Freigabe, Permit2 und Tausch hintereinander; `playAsWallet` spielt dasselbe als echte Transaktionen (`eth_simulateV1`), wo der Knoten das kann. `swap-trial.ts`:
`tryWays` (goes, fails, doubt, unknown), `trySale` (Rückweg nach dem Kauf), `saleAnywhere` (`trader.ts`: Sperrt nur der eigene Pool den Verkauf, zählt ein anderer). „unknown“ heißt nie „geht nicht“. Vor dem Senden probt `lastTrial` noch einmal; geht es nicht, wirft er `NotSentError`: nichts gesendet, nichts bezahlt.
`isTrap` (`trader.ts`): ein Token, der sich nicht verkaufen lässt oder dabei weniger als die Hälfte bringt; die App nimmt ihn nie von selbst. `marketSilent` (`TraderOptions`): Niemand konnte sagen, welche Pools es gibt, das ist kein „Kein Weg“. `TwoStep.silent`: ein zweiter Pool, dessen Hook den Quoter ablehnt, wird an der Chain geprobt.
`twoSteps`: Von Hand darf auch der erste der zwei Schritte durch einen Pool mit teurem Hook gehen (sonst ließe sich nicht verkaufen, was so gekauft wurde); `hookPips` des Wegs ist der teurere der beiden, und lehnt schon der Hook des ersten die Preisabfrage ab, nennt die Absage ihn (`mute`). Token mit Steuer in V4: `settleFirst` zahlt erst ein und tauscht, was ankam. Tests: `rehearsal`, `swap-trial`, `swap-choice`, `swap-list`, `solana-rfq`; an echten Verträgen `e2e:uniswap-v4`, V10, mit `e2e/MockV4.sol` (`TaxToken`, `MockHook`).
Neu in 2.3.3 (Schweigen): `chain-error.ts` sagt für jede Stelle, ob jemand nein sagte oder niemand antwortete: `isSilence`, `refusal(nein, offen, fehler)` für den Satz dazu, `silence(fehler)` als `cause` an einen neuen Fehler, damit er weiter als Schweigen erkennbar bleibt (sonst zählt ein Bot ihn als Fehlschlag und schaltet sich nach fünf aus). `PriceOracle.unanswered(token)`: Es fehlt der Kurs, weil jemand
schwieg, nicht weil es keinen gibt. In `bot-runner.ts`: `noPrice`, `gasToWeigh` (Gas ohne Kurs ist nicht kostenlos), `wentWrong` (entscheidet zwischen `offline` und `failed`) und `lookAgainAt` (ein Blick, der nichts tat, zählt nicht als Erfolg und setzt keine lange Pause).
Neu in 2.3.3 (zwei Geräte): `wallet-look.ts` (`lookAtWallet`: zwei Anfragen je Chain, `withWitness`/`provenGone`: erst zwei Zeugen, dann ist eine Position weg, `searchDue`: wann neu gesucht wird) und `Engine.compare`; Solana in `solana-positions.ts`. Was über das Schließen der App hinweg gelten soll, liegt im Speicher: iOS startet die Web-App jedes Mal neu. Tests: `two-devices`, `solana-two-devices`.
Neu in 2.3.3 (Währungen): `currencies.ts` und `currency-data.ts` (erzeugt mit `scripts/offene-listen.ts`, Nachweise von Hand in `scripts/waehrungen-hand.ts`; was einen Dollar-Coin belegt, entscheidet `judgeDollar` in `scripts/dollar-nachweis.ts`, die Belege stehen in `scripts/dollar-belege.ts`): `currencyAt` nennt die Währung eines Coins, `isDollarAt` (`fund-tokens.ts`) sagt, was als 1 $ zählt, beides nach der Adresse. `exchange-rates.ts` liest die Wechselkurse aus den Feeds von Chainlink. Auf einer Test-Chain kennt keine Liste die Token: dort `isDollarAt`/`poolStableIndex`
ohne Chain-Nummer aufrufen (`dollarSide` in `ui.ts`). Test: `currencies`.
Neu in 2.3.3 (DEXe): Uniswap V3 und V4 auf Arc und HyperEVM, CommunityV3 (`community-v3`, Ethereum) und SushiSwap V3 auf der Robinhood Chain (`dexes.ts`). Nachbauten von Uniswap V3 mit dem ersten SwapRouter sind in `dex-adapter.ts` nur noch eine Zeile: `feeKeyedAdapter(id, name, stufen, FIRST_ROUTER)`; fehlt auf der Chain ein Quoter, steht in `dexes.ts` `SWAP_QUOTER_ADDRESS`, und
`isOwnQuoter`/`ownQuote` rechnen mit dem eigenen. `isUnwrappable` (`uniswap-v4.ts`): Pools mit der eigenen Münze der Chain, wo sie sich nicht einwickeln lässt (Arc). Die Seite eines DEX, dessen Betreiber niemand nennt, kommt nicht in `ORIGINS`: Dort fragt der Browser erst. Tests: `dex-adapter`, `uniswap-v4`, `pool-verify`, und `manual` vergleicht die Tabelle der Chains
in `anleitung/dexe.md` mit `dexes.ts`. `lastReinvested` (`state.ts`): Auf der Karte steht als „letzter Compound“ nur einer, den es gab; `lastCompoundAt` ist die Uhr des nächsten und läuft auch ab dem ersten Blick auf eine Position.
Seit dem 31.12.2026 dazu Agni auf Mantle (`agni`) und die ersten Verträge von Aerodrome und Velodrome (`aerodrome`, `aerodrome-2`, `aerodrome-3`, `velodrome`): dieselbe Bauart wie `up.` und Hybra (erstes Slipstream). In der App sind die drei von Aerodrome **ein** DEX: `partOf`, `shownDex()`, `SHOWN_DEX_IDS`, `setsOf()` in `dexes.ts`; wer eine Liste von DEXen zeigt, nimmt `SHOWN_DEX_IDS`, wer Verträge fragt, `DEX_IDS`.
`inDeadGauge` (`rebalancer.ts`): Eine Position liegt noch in einem Gauge, der nichts mehr zahlt. `sites.ts`: Seiten von Aerodrome und Velodrome wurden zweimal übernommen (`TAKEN_BEFORE`), deshalb fragt der Browser dort erst; `ALIKE` warnt vor Adressen, die nur ähnlich heißen. Tests: `first-slipstream`, `sites`.
Neu in 2.3.3 (Pools): Das Verzeichnis-Programm liest die Listen der DEXe selbst; Aufbau, Regeln und Messungen in `notes/pool-suche/README.md`. In der App: `src/screener.ts` ist die eine Stelle, die Antworten von DexScreener deutet: `provenUsd` (wie viel Geld hinter einem Preis steht: höchstens das Zehnfache der kleineren Seite), `priceUnknown`, `isUnpriced`, `MOST_POOL_USD`. Wer dort einen Kurs holt, geht darüber.
`pool-numbers.ts`: `withHeld` zählt zum Kurs des Marktes, wenn der des Pools fehlt oder nicht passt (`isFair`). `pool-listing.ts`: `gone(pool)` blendet aus, was das frische Verzeichnis als leer oder verschwunden kennt (`blanks`); `counts()` für „Was auf jeder Chain gefunden wurde“ (`found-ui.ts`, Gründe in `refusal-text.ts`). `pool-lookup.ts` sucht auch nach Solana-Adressen; über die Adresse findet man auch, was die Liste weglässt.
Neu in 2.3.3 (was ein Dollar ist): Auf einer Chain der App entscheidet die Adresse (`listedDollar` in `prices.ts`, `isDollarAt`), überall: Kurse, Bots, Stablecoin-Wächter, Steuer, Vaults, Finder, Range auf Solana. Der Name zählt nur auf einer Test-Chain (`contracts.wrappedGas` gesetzt) oder ohne Adresse. Vorher galt FRAX auf Ethereum (die umbenannten FXS-Anteile, 0,24 $) als 1 $. `movesAsNamed` (`fund-tokens.ts`): läuft ein Token wie die Währung in seinem Namen. Der Stablecoin-Wächter
greift bei einem Coin, den nur der Name ausweist, erst ein, wenn er vorher wirklich bei 1 $ stand (`PEG_STOOD_PERCENT`, `peg-watch.ts`). Die Steuer nimmt einen Dollar-Coin nur aus, wenn er innerhalb von 5 % bei 1 $ stand (`DOLLAR_BAND`). `currency-data.ts` hat dazu zwei Tabellen: `BROKEN_DOLLARS` (haben ihren Dollar verloren) und `UNPROVEN_DOLLARS` (heißen so, niemand steht dafür ein); `isDoubtfulDollar` fragt beide, `watchedDollar` (`fund-tokens.ts`) sagt dem Stablecoin-Wächter, auf wen er trotzdem aufpasst.
Neu in 2.3.3 (was bekanntes Geld ist): `isMoney` (`fund-tokens.ts`) = bekannter Token, aber kein zweifelhafter Dollar. Wer zählt, was in einem Pool an bekanntem Geld liegt, fragt `isMoney`; wer wissen will, ob ein Token der ist, der er zu sein scheint, weiter `trustedToken`. `falseDollars`/`falseDollarText` (`hook-fee-ui.ts`): die Warnung auf Karte, beim Anlegen und vor dem Tausch (`FinderPool.falseDollars`). Tests: `pool-auswahl`, `pool-factories`, `pool-sources`, `currencies`.
Neu in 2.3.3 (Kurse aus V4-Pools): Ein Pool von Uniswap V4 nennt einen Kurs nur, wenn er 100 $ davon auszahlen könnte (`hasMoney` in `prices.ts` fragt den Quoter, `V4Source.quoter`); wer einen `PriceOracle` mit V4 baut, gibt den Quoter mit. Auf Arc ist die Münze der Chain ein Token, kein WETH (`gasIsToken`).
Neu in 2.3.3 (Tausch-Angebote): `quoters.ts` kennt alle Quoter; `platform.ts` bündelt Kursfragen (`MAX_QUOTES` 10 je Aufruf, `MAX_BATCH`, bei `TOO_MUCH` halbiert es), V4-Pools mit Hook gehen einzeln. `pool-map.ts` merkt sich die Pools eines Paars. Gemessen in `notes/tausch/README.md`. Test: `quotes-together`.
Neu in 2.3.3 (Schlüssel von V4-Pools): Nennt weder der PositionManager noch das Verzeichnis den Schlüssel eines Pools (Gebühr, Schrittweite, Hook), fragt `V4Keys` (`v4-keys.ts`) erst die Chain, ob es überhaupt ein Pool von Uniswap ist (`slot0`; Calamari auf Ink nummeriert genauso), dann KyberSwap, dann sucht `keyAtBirth` (`pool-birth.ts`) den Eintrag seiner Gründung in den Aufzeichnungen der Chain, um die Zeit herum, die DexScreener oder
GeckoTerminal nennt. Gefundenes gilt für immer, „nicht genannt“ 10 Minuten, Schweigen eine Minute; der Tausch wartet höchstens 4 Sekunden (`KEY_WAIT_MS`). `V4_UNLISTED` (`pool-sources.ts`): Chains, deren V4-Pools DexScreener nicht kennt; dort und auf X Layer nennt GeckoTerminal die Pools eines Token (`market-price.ts`, `pool-lookup.ts`). Tests: `v4-keys`, `pool-keys`, `prices`, `pool-lookup`; Messung an allen Chains: `scripts/rehearsal/wege-probe.ts`.
Neu in 2.3.3 (Geld in Euro): Kein `style: 'currency'` mehr im Code (ein Test sucht danach): `money`/`compactUsd` zeigen die gewählte Währung, `dollarText`/`dollarMoney`/`compactDollars` bleiben bei Dollar (Bots, ihre Grenzen, Filter, Hyperliquid).
Neu in 2.3.3 (Fonds-Seite): `stock-market.ts` holt alle Kurse der Seite „ETFs & Aktien“ (DexScreener, auf Solana Jupiter, auf X Layer GeckoTerminal), die Token mit dem meisten Geld zuerst (nach dem Verzeichnis von heute, sonst der mitgelieferten Liste; auch die einzelne Nachfrage zu einem Token steht an der Stelle, die sein Geld ihr gibt, `StockCall.usd`); was nicht antwortet, behält seine Zahlen und wird nach einer Minute einzeln nachgefragt. Vorher las `rwa-market.ts` Fonds und Metalle bei GeckoTerminal.
`catalog-pools.ts` liest die Pools, mit denen die App gebaut ist, und fragt nichts, solange das Verzeichnis von heute ist. `PoolListing.counted()` zählt Geld und Umsatz eines Token über alle seine Pools. `gecko-networks.ts` ist die eine Liste der Chain-Namen bei GeckoTerminal. Tests: `stock-market`, `catalog-pools`, `pool-directory`, `rwa`.
Neu in 2.3.3 (Verzeichnis, nach dem fünften Probelauf): `symbolAt` (`fund-tokens.ts`) nennt einen Token aus den Listen der App, wenn ein Pool ohne Namen kommt, weil ihn nur die Chain kennt. `listOf` (`scripts/pool-scan/lesen.ts`) findet die Liste der Pools eines Position-Managers auch in der jüngeren Fassung von Velodrome (Zähler einen Speicherplatz später). `solana-verzeichnis.ts` behält bei einer stummen Börse nur deren Pools vom letzten Mal. Tests: `pool-lookup`, `pool-auswahl`, `solana-verzeichnis`.
Neu in 2.3.3 (behauptetes Geld): `MOST_CLAIMED` (`pool-numbers.ts`, das Dreifache): So viel mehr, als die Chain zeigt, darf eine Quelle von einem Pool behaupten. `isHearsay` (`pool-sources.ts`): ein Pool mit einem unbekannten Token, den nur GeckoTerminal nennt; in der App steht er nur, wenn auch das Verzeichnis ihn hat. `ownOf` (`pool-finder.ts`): Was die App von einem Pool selbst gelesen hat, geht vor. `mergePools` lässt jeden Pool über `MOST_POOL_USD` weg, egal wer ihn nennt.
Im Verzeichnis-Programm zählt `withAmounts` (`scripts/pool-scan/auswahl.ts`) an der Chain, in welchem der beiden Token das Geld liegt (GeckoTerminal sagt nur die Summe); Schlüssel unbekannter V4-Pools liest es aus dem Log ihrer Gründung und merkt sie sich (`keys` in `zustand.json`). Tests: `pool-directory`, `pool-sources`, `pool-auswahl`.
Neu in 2.3.3 (Listen): `scripts/dexscreener.mjs` nennt zu jedem Token `proven`, das Geld auf der kleineren Seite seiner Pools; danach richtet sich, was `token-liste.mjs` neu aufnimmt. `isOffDollar` (dort): Ein neuer Stablecoin ohne eigene Währung muss 0,90 bis 1,10 $ kosten, denn in der App gilt er als 1 $, bis `offene-listen.ts` nach einem Beleg gesucht hat (ohne Beleg wird er Krypto und steht in `UNPROVEN_DOLLARS`).
`gelernte-token.ts` liest Token, Pools und Geld aus dem Verzeichnis (`directory`, `directoryPools`, `directoryMoney`), weil DexScreener höchstens 30 Pools je Token nennt; auch `rwa-katalog.mjs` nimmt sie. Die Bots bieten keinen Fonds an, dessen Coin ein kaputter Dollar ist (`isDoubtfulDollar` in `buyable.ts`). `amountSoFar` (`bots.ts`): Was neben einem Betragsfeld als Wert steht, solange getippt wird; „1e99“ und Negatives zählen als 0.
Neu in 2.3.3 (Prüfen): `scripts/gegenprobe.py` lässt die Tests zuerst ohne Änderung laufen: Ein Test, der in der Kopie immer scheitert, sah vorher aus wie einer, der alles bemerkt. `scripts/weicher-app-test.mjs` macht aus dem App-Test eine Fassung, die Fehlschläge nur meldet (`WEICH …`) und weiterläuft; `e2e/leere-chains.ts` spielt die übrigen Chains, damit der App-Test keine echten Knoten fragt. `scripts/build-web.mjs` bricht ab, wenn die Seite Funktionen benutzt, die Chrome 80 nicht kennt und die niemand nachreicht (`old-webview.ts`).

Neu in 2.3.2: `troubleOf` (`platform.ts`) erkennt Antworten eines Knotens, die keine sind, obwohl HTTP 200 dasteht (Webseite, Störungstext, Block 0 auf `eth_blockNumber`): Dann fragt die App den nächsten. `NODE_OWN_TROUBLE` (`chain.ts`) ist die eine Liste solcher Texte, auch für `isNoAnswer`.
Jede Bündelung fragt die Uhrzeit des Blocks mit; `standsStill`/`noteChain` stellen einen Knoten, dessen neuester Block hinter den anderen steht, für 10 Minuten ans Ende (Solana: `rpc.ts`, nach `context.slot`). `MAX_NODE_LAG` (`rebalancer.ts`): Ein Block weit vor dem Staken ist kein Grund zu warten, sondern ein Knoten ohne Stand. Tests: `node-trouble`, `solana-still`.
`Turns` (`turns.ts`, aus `jupiter.ts` herausgelöst) hält das Limit eines Dienstes ein, jetzt auch bei KyberSwap (20 je 10 Sekunden für alle hinter einer Internet-Adresse; nach einer Absage in 3 Sekunden wieder, höchstens 12 Sekunden lang).
KyberSwap bedient auch HyperEVM, Robinhood Chain, Ink und Arc, Velora HyperEVM und Robinhood Chain. `OWN_DEXES_CHAINS` (`screener.ts`): Dort zählen weiter nur Pools der eigenen DEXe, und ein Tausch rechnet zwei eigene Pools neben den Angeboten der Vermittler. Auf Arc ist der Gas-Coin USDC ohne eingewickelte Fassung: Ihn tauscht nur KyberSwap, sein Kurs ist 1 $.
Fehlt beim Tausch ein Dollarkurs, fragt `impactOf` (`trader.ts`) denselben Weg nach einem Hundertstel des Betrags; `SwapPlan.impact` ist der Anteil, den der ganze Betrag schlechter wegkommt. Er steht als Warnung da und hält Bots (`planSwap`), den Auszahlungs-Tausch (`zapProblem`) und den Kostenkasten (`BuyProbe.impact`) auf.
`PoolListing.poolsOf` und `mergedPools` (`market-price.ts`): Der Tausch nimmt die V4-Pools eines Paars von DexScreener und aus dem eigenen Verzeichnis, denn DexScreener streicht stille. `reasonOf` (`readable.ts`) schreibt den Namen eines Dienstes vor seinen Fehlertext, wenn der ihn nicht schon nennt. `leadText` nennt keinen Vorsprung in Prozent, wenn der andere Weg nicht einmal ein Zehntel bringt.
`no-connection.ts`: `NoConnectionError` ist die Anfrage an einen Dienst, auf die gar nichts kam; `device.ts` macht ihn aus jedem Fehler des Java-Teils, der keine eigene Absage der App ist, die Clients (Relay, KyberSwap, Velora, Jupiter, die Tausch-Dienste auf Solana) hängen ihn als `cause` an ihren Fehler. `isSilentService` fragt danach;
`BotRunner.noConnection` zählt ihn nicht als Fehlschlag. Bewusst nicht in `isNoAnswer` (`chain.ts`): Das meint den Knoten, auf den ein Rebalance wartet; auf einen stummen Server für Rewards wartet er nicht. `Trouble.java`: die Texte dazu auf Deutsch (`Trouble.Own` = Absage der App selbst). `standing` (`bots-ui.ts`): „Hintergrund aus“ und Not-Aus auf jeder Bot-Seite.
`pointText` (`bot-runner.ts`) schreibt eine Zeit nach „seit“ und „bis“, `whenText` alle anderen. `npm run check:wege` (`e2e/wege-live.ts`) vergleicht an den echten Chains, welchen Weg der Tausch nimmt und ob er vor einem schlechten Kurs warnt; gesendet wird nichts. Tests: `aggregator`, `swap-ways`, `screener`, `no-connection`, `bot-runner`, `TroubleTest.java`.

Neu in 2.3.1: Kennzahlen auf Fonds- und Aktienkarten (`.pool-stats`) stehen zu dritt, wo „502,1 Mio. $“ dreimal hinpasst, sonst zu zweit; den Betrag „Du bekommst“ schreibt überall `showOut` (`swap-boxes.ts`), das lange Zahlen kleiner setzt. `checkedPool` (`pool-check.ts`) ändert an einem schon berichtigten Pool nichts mehr; der Eintrag trägt dafür `fee`, `lpShare` und `dayFeesUsd` (Gebühren des ganzen Tages, wenn die APR nur einen Teil davon zählt).
`renewed` (`pool-directory.ts`) übernimmt die Gebühr der Chain. `pipsText` (`uniswap-v4.ts`) ist die eine Schreibweise für Gebühren von Pools (unter 0,1 % mit vier Stellen). `contractSaysNo` (`apr.ts`): sagt der Vertrag nein oder nur ein überlasteter Knoten; benutzt von `pool-verify.ts`, `hybra.ts`,
`vault-trader.ts` und den Skripten. `verdictCounts`/`keptVerdict` (`pool-verify.ts`): Eine Absage gilt im Verzeichnis erst lange, wenn ein zweiter Lauf sie bestätigt. `widestSpan` (`scripts/pool-logs.ts`) wirft, statt „keine Logs“ zu melden. Tests: `pool-check`, `pool-directory`, `pool-verify`, `pool-logs`, `hybra`, `uniswap-v4`.
Kurse (`prices.ts`): `Quote.from` nennt den Pool hinter einem Kurs; bestätigt ihn der Markt nicht, prüft `hasMoney`, ob wirklich Geld darin liegt (100 $, 10 Minuten gemerkt), sonst zählt der nächste. `addSource`: ein DEX, der erst später antwortet;
`WalletHome.askSilentSources` fragt stumme alle 30 s nach. Ein Pool aus zwei unbekannten Token, dessen Geld nur GeckoTerminal zählt, kommt nicht in die Liste (`outOfThinAir`). Tests: `prices`, `wallet-prices`, `pool-sources`.
`v4Held`/`v4Numbers`/`PoolPurse.lookV4` (`pool-factories.ts`): was in einem V4-Pool liegt, aus seinen Ticks; benutzt vom Verzeichnis und von `pool-lookup.ts`. `emptyAtPrice` (`pools.ts`): niemand am Kurs, also keine Gebühren-APR.
`SolanaTokens.unchecked`/`SolanaPositions.uncheckedOf`/`askUnchecked`: Token, die Jupiter nicht geprüft hat; `withTokenNotes` (`ui.ts`) hängt sie an den Pool (`FinderPool.unchecked`), `feeStrips` zeigt sie. `trustedToken` kennt jetzt alle eingebauten
Hauptmünzen jeder Chain. Tests: `pool-factories`, `pools`, `solana-tokens`, `learned-tokens`.
`strangers` (`fund-tokens.ts`): Token auf den EVM-Chains, die wie ein großer Coin heißen und in keiner Liste stehen (feste Namensliste `FAMOUS` und die Dollar-Coins; eine breitere Liste hätte auch echte wie UniBTC angeprangert). Sie laufen über
denselben Weg wie die ungeprüften auf Solana (`unchecked`, `uncheckedText`). Echte Kopien, die dabei auffielen, stehen in `HAND_COINS` (`scripts/weitere-token.mjs`), je mit Nachweis.
`PriceOracle.learn` (`prices.ts`): Ein Token wird nur Preis-Anker (1 $, und Maß für alles, was gegen ihn gehandelt wird), wenn eine Liste der App seine Adresse kennt (`mayAnchor`). Bis 2.3.0 genügte der Name: Ein fremder „USDC“ in einer Position
oder in der Token-Liste des Wallets zählte voll mit. Nach dem Namen geht es nur noch auf Test-Chains: ohne Liste, in der App über `contracts.wrappedGas`, beim Rechner-Bot über `TESTCHAIN=ja` (`Config.testChain`, `useNames`; nur für die Ketten-Tests).
`weakDollar` (`bot-runner.ts`): Der Positions-Schutz tauscht nichts in einen Nachahmer (`isStranger`, auf Solana `askUnchecked`), auch bei Bots, die schon angelegt sind; beim Anlegen wählt `ui.ts` den Dollar des Paars nach der Adresse
(`isStranger`, `SolanaPositions.isDollar`). Das Formular des Schutzes sagt es vorher (`doubted` in `ui.ts`, `BotPosition.tokens[].doubt`). Der Stablecoin-Wächter ebenso (`PegPosition.other.doubt`: Position bleibt, der Nutzer entscheidet). `payoutField` und `exitDialog` nennen einen Nachahmer mit Adresse; ein geschenkter „USDC“ im Wallet steht
nicht zur Wahl. `betterPoolElsewhere` (`pools.ts`, Pool-Wechsler und Hinweis an der Position) vergleicht Paare zwischen Chains nach Namen und nimmt deshalb nur Pools, deren Token beide in einer Liste stehen. Zieht ein Sparplan-Korb auf eine andere Chain um, sucht `sameCoinIn` (`buyable.ts`) denselben Coin nur unter bekannten (`unchecked`: nur im Wallet, keine Liste). Die Schwankung eines Paars (Kerzen von Hyperliquid) geht nach dem Namen: bei Nachahmern wird sie nicht gefragt (`chooseAutoPercent`, `netRangeText`). `recordExit` (`rebalancer.ts`) schreibt den Schlusswert auch für Positionen, die in token1 statt in Dollar rechnen; `e2e:sushi` läuft deshalb ohne `TESTCHAIN`, also ohne Dollar-Kurs. `inDollars` (`dollar-view.ts`) hält es ebenso.
`tokenPicture` (`logos.ts`): welches Bild ein Token bekommt; ein Nachahmer (`isStranger`, auf Solana `NO_LOGO` aus `logoOf`) nie das des Coins. `tokenCaution` (`ui.ts`): vor dem Kauf eines Token, den keine Liste kennt. `SolanaHolding.verified` ist
`undefined`, solange Jupiter schweigt. `PoolLookup.ofTokens` (`pool-lookup.ts`): nach ausbleibender Antwort fragt eine gezeichnete Karte erst nach einer Minute wieder (`silentAt`), eine getippte Suche sofort. `BridgeView.keepFresh` holt Chains und Token
von Relay nach einem Ausfall nach. `UI.leaving`: Fenster über allem, solange die App etwas beendet und neu startet (Wallet entfernen, Sicherung zurückholen); `stopBot` (`main.ts`) wartet dabei höchstens 10 Sekunden auf den laufenden Durchgang.
`draw-pace.ts` (`DrawPace`): Was aus dem Hintergrund kommt (Quellen der Pool-Liste, APR je Range, Kurse, Logos, letzte Stunde), zeichnet über `updateInTurn` gemeinsam und wartet danach fünfmal so lang, wie das Zeichnen dauerte (höchstens 5 s). Was der Nutzer
antippt, zeichnet weiter sofort (`update`). `shareButtons` (`position-card.ts`): nur die Antwort auf den letzten Tipp zählt. `scripts/token-logos.ts` bricht ab, wenn eine Bildquelle nicht erreichbar ist (aus der Cloud oft: token-icons.llamao.fi), statt 974 Token für bildlos zu halten.

Neu in 2.3.0 (Pools): `scripts/pool-verzeichnis.ts` stellt das Verzeichnis der Pools zusammen (GitHub Action `pool-verzeichnis.yml`, frühestens alle zweieinhalb Stunden, siehe `notes/pool-suche/README.md`, Zweig `pool-daten`, ein einziger Commit; der eigene Stand `zustand.json` liegt daneben):
jeder Token auf Fonds, Aktien und Metalle bei DexScreener und GeckoTerminal, die Factorys jedes DEX (`poolOf` für jede Gebührenstufe), die Logs der Chains (`pool-logs.ts`) und die übliche Liste der App (`finder-list.ts`). Jeder
Pool wird auf seiner Chain nachgesehen (`pool-verify.ts`: DEX an der Factory, Gebühr, Anteil der Positionen, Hook gemessen), der Umsatz kommt von DexScreener, das Geld im Pool bei zwei bekannten Token von der Chain (`pool-numbers.ts`: `withHeld`).
`pool-directory.ts`: Aufbau der Datei (`packDirectory`/`readDirectory`, alles Fremde geprüft gelesen) und was die App daraus macht (`directoryEntry`; `otherEntry` für Pools, die der Bot nicht verwalten kann, mit Grund `Refusal`,
Texte in `refusal-text.ts`). `pool-listing.ts` (`PoolListing`) holt die Datei höchstens alle 30 Minuten; ihre Zahlen gelten 20 Stunden (`DIRECTORY_OLD_MS`); fehlt sie, zeigt der Finder, was die anderen Quellen nennen.
`learned-tokens.ts`: Token bekannter Emittenten, die erst nach dem Bau der App einen Pool bekamen. `scripts/neue-token.ts` sucht sie bei jedem Lauf (CoinGeckos ganze Liste über `issuerOfCoin` in `rwa-namen.mjs`, Robinhoods Factory,
Coinbases Vertrag, verpackte xStocks über `asset()`), das Verzeichnis nennt sie (`n`, geprüft gelesen mit `readTokens`), `PoolListing` merkt sie sich (`neueToken`). `RWA_TOKENS` ist deshalb veränderlich: Wer daraus etwas aufhebt,
hört auf `onLearned` oder vergleicht die Liste. Bots kaufen sie nie (`assetsOf`, `onlyLearned`): Was ein Bot kauft, steht in den Listen, mit denen die App gebaut ist.
`pool-lookup.ts` (`PoolLookup`): Suche nach einem Pool, den keine Liste kennt (Adresse, Pool-Id oder „Token Chain“): DexScreener nennt ihn, `PoolVerifier` prüft ihn auf der Chain. `fund-tokens.ts`: Adressen, Namen und Themen aller
Fonds-Token (`fundWords`: womit die Suche sie findet, `trustedToken`). `earnsOf`/`earnsText` (`pools.ts`): woraus ein Pool seinen Ertrag hat, nur Gebühren oder ein Farming-Token; Auswahl `earnsPick` (`finder-controls.ts`), an jeder Zeile
über `rangeStrip`. `Holding` (`pools.ts`): alle Pools eines Fonds über alle Chains (Knopf „Alle N Pools“ in `rwa-ui.ts`). `POOL_SHARE_DEXES` (`pool-check.ts`): DEXe, bei denen der Pool selbst sagt, wie viel der Gebühren den
Positionen bleibt.
Dazu `pool-factories.ts`: `factoryPools` (Pools eines Token bei den Factorys selbst), `PoolPurse` (was darin liegt, von der Chain), `readGeckoPools` (Umsatz stiller Pools). Benutzt vom Verzeichnis, von `pool-lookup.ts` (eingefügte Adresse; Fonds nur, solange das Verzeichnis fehlt) und über `scripts/stille-pools.ts` von Katalog und Token-Liste.
`partnersOn`: die Gegenstücke, mit denen gefragt wird (bekannte Token der Chain zuerst). Ein stummes Paar ist kein Paar ohne Pool: `poolsOfPair` wirft, `factoryPools` fragt nach den Pausen in `waits` noch einmal und zählt den Rest (`silent`).
`scripts/pool-keys.ts`: der Schlüssel eines V4-Pools aus der Vergangenheit seiner Chain (`blockAt`: Block einer Zeit, auch wenn die Chain ihr Tempo geändert hat; `birthOf`: ab wann es den Pool gibt; `keyFromPast`); welche Knoten alte Blöcke
hergeben, steht in `PAST_NODES`.

Neu in 2.3.0 (Bots): `park.ts` (ohne Netz: wie viel, wie viele Käufe auf einmal, lohnt es sich) und `park-ui.ts`: „Geld arbeitet bis zum Kauf“ für Sparplan und Kauf-Order. In `bot-runner.ts` legt `parkWaiting` das wartende Geld weg
(höchstens einmal am Tag, nach dem ersten Mal nur, was seit gestern liegt), `parkRoom` lässt den anderen Bots ihr Geld, `moneyForBuy` holt es im selben Durchlauf vor dem Kauf. Gibt ein Vault gerade nichts heraus, behält der Kauf
seinen Termin.
Neu in 2.3.0 (Steuer): `tax-hint.ts` (`saleHint`, `losses`) rechnet auf `openLots` (`tax.ts`: was noch gehalten wird, zuerst gekauft zuerst); `TaxView.saleNote` steht beim Tauschen (EVM und Solana) und bei „Sparplan verkaufen“,
`yearEnd` im Dezember in der Steuer-Übersicht. Nicht für Dollar, Euro und Fonds-Token (`yearCounts`).
Neu in 2.3.0 (Zeichnen): Die Signatur einer Seite enthält nur, was man sieht; der App-Test zählt am Ende je Seite, wie oft sie sich unberührt neu zeichnet.
`RangeReader.notify` zeichnet erst wieder, wenn fünfmal so viel Zeit vergangen ist, wie das letzte Zeichnen samt Anordnen und Malen brauchte (`whenPainted`; bei 211 Pools 400 ms je Bild, davon 300 nach `onChange`), und erst dann zählt `version` hoch: Die Seite wird aus vielen Gründen gefragt, ob sie neu zeichnen soll, und fände sonst jedes Mal etwas Neues.
Tests dazu: `pool-directory`, `learned-tokens`, `pool-lookup`, `pool-check`, `park`, `bot-runner`, `solana-orders`, `tax-hint`; im App-Test das Verzeichnis (`test/fixtures/pool-verzeichnis.json`, ein Ausschnitt des echten).

Neu in 2.2.0 (Browser): `BrowserPane` zeigt mehrere Tabs, jeder eine eigene WebView (`BrowserTab`; wer lange nicht dran war, schläft: Adresse und Verlauf bleiben, die WebView geht). `hide` legt den Browser hinter die App
(Leiste unten, `browser-ui.ts`), `close` schließt ihn und löscht alles. Suche auf der Seite, Schriftgröße und Rechner-Ansicht stehen ebenfalls dort; `Look.java` hält Farben und Teile der selbst gezeichneten Fenster. `PullWebView`: Ziehen zum Neuladen nach dem, was die Seite nicht selbst verscrollt.
Eine Frage der Wallet kommt immer mit dem Tab, der sie stellt (`questions.ts`).
Neu in 2.2.0 (Bots): `gainPercent` am Positions-Schutz (Gewinnmitnahme) neben `lossPercent`, entschieden in `guardReached`. `plan-book.ts`: was ein Sparplan je Token gekauft hat und was davon ein Verkauf ist; `plan-sale-ui.ts`: „Verkaufen“ am Sparplan, Kosten je Token
vorher über `BotRunner.saleOffer`, Verkauf über `sellPlan`.
Neu in 2.2.0 (Euro): `currency.ts`. Gerechnet und gespeichert wird immer in Dollar; nur `money` und Verwandte (`dom.ts`) schreiben Euro, `fromShown` liest ein Feld zurück. Bots, ihre Grenzen, Filter und Hyperliquid bleiben in Dollar.
Neu in 2.2.0 (NFTs): `nfts.ts` (ohne Netz: Liste von Routescan lesen, `nftSource` für IPFS, Arweave und Daten in der Chain, `isPosition`, `isLock`, `looksLikeBait`), `nft-book.ts` (`NftBook`: der Explorer nennt nur, was einmal kam;
ob es noch da ist, sagt die Chain), `nft-ui.ts` (Wand und Seite eines NFT), `solana/nft.ts` und `solana/nft-transfer.ts` (fünf Arten auf Solana, gegen das Mainnet simuliert mit `scripts/solana-nft-check.ts`), `prepareNftSend`
(`wallet-home.ts`), `sendNft` (`solana-wallet.ts`). Bilder holt der Java-Teil (`/bild?src=`, `Pictures.java`, `Gateways.java`), in der Web-App der Service Worker: nur `ipfs.filebase.io` und `arweave.net` (samt dem einen Sprung zu
`<datei>.arweave.net`, den Arweave ohne „https:“ schreibt; in der Web-App `fetchText`). Angaben fragt die App mit `Accept: */*`, sonst schreibt Arweave die Weiterleitung in eine JSON-Antwort. Server einzelner Sammlungen fragt die App nie (`NftData.elsewhere`): Wer sie betreibt, sähe IP und Wallet. ipfs.io liefert seit dem 21.09.2026 nichts mehr an Programme.
`numbers.ts` `tokenText`: die eine Schreibweise für Token-Mengen (ganze Einheiten nie gerundet). `wallet-home.ts` `mostText`: „höchstens … ETH“ bzw. „weniger als 0,000001 ETH“.
`breather.ts` (`Breather`): zählt, wie oft die Seite gezeichnet wird, ohne dass der Browser dazwischen an die Reihe kommt; ab 40-mal wartet das nächste Zeichnen eine Sekunde. `refreshReserveShown` (`bot-runner.ts`) rechnet das freie Geld der
Portfolio-Trader für die Seite immer neu aus und nimmt nie das Ergebnis eines Durchlaufs (`reserve`), das für die Seite schon zu alt sein kann.
Tests dazu: `breather`, `nfts`, `nft-book`, `nft-send`, `solana-nft`, `browser-tabs`, `currency`, `plan-book`, `GatewaysTest`, `HostsTest`; im App-Test `e2e/MockNfts.sol` (OpenZeppelin).

Neu in 2.1.1 (Durchsicht der ganzen App): `keepFresh` (`ui.ts`, `solana-ui.ts`) fragt alle 15 Sekunden nach, was eine offene Seite beim Zeichnen anfordert; ohne das blieb eine Zahl nach einem Ausfall weg,
solange sich sonst nichts änderte. `rowOf`/`isTableOf` (`solana-positions.ts`): APR der Range von jetzt, auch gleich nach einem Rebalance. `KnownPair` (`state.ts`) und `Slot.saved` (`engine.ts`): Paar, Nummer und Verlauf einer
Position stehen auch ohne Netz da; `isGone` (dort und in `SolanaPositions`): Geschlossenes, Geleertes und Weggeschicktes zählt nicht mehr als Geld in Positionen, und seine Karte bietet nichts mehr an. `search.ts` (`searchWords`, `matchesWords`): eine Suche für Fonds, Token und Hyperliquid, kurze Wörter nur
am Wortanfang; `RWA_THEMES` mit deutschen Begriffen. `scripts/rwa-koerbe.mjs`: Körbe der Index-Token mit Gegenprobe am Preis, `basketAt` nennt den Stand. `signed.ts` `toneOf`: Farbe nach dem geschriebenen Vorzeichen. `curve-chart.ts`: eine
Kurve für alle Bots. `dom.ts`: `append` klebt Zahl und Einheit in jedem Text zusammen, `compactUsd` ist die einzige Kurzform für Dollar.
`JupiterAccess` (`jupiter.ts`, jetzt in `main.ts` angelegt und auch von `StockMarket` benutzt): Nach „zu viele Anfragen“ warten die nächsten Fragen der Reihe nach (`Turns`: Token, Kurse und Guthaben 5 je 10 Sekunden, Angebote
getrennt davon), höchstens 45 Sekunden; ein unterschriebener Tausch wartet nie. `turnedAway` (`aggregator.ts`): 403, 429 und Störungen bei KyberSwap und Velora sind ein Fehler, kein „kein Weg“. `token-logo-data.ts` (erzeugt mit
`scripts/token-logos.ts`): Bilder der Token, die keine andere Quelle der App hat; `warmSolana` (`ui.ts`) fragt fehlende Logos und Kurse der gezeigten Solana-Pools nach. Die Anleitung steht seitdem nach Themen in `anleitung/`.
`VaultInfo.cost` (`vault-trader.ts`, `readCost`): was ein ERC-4626-Vault beim Einzahlen und Abheben behält, aus seinen eigenen Previews (`previewDeposit` gegen `convertToShares`, `previewRedeem` gegen `convertToAssets`);
`vaultCostBox` (`hook-fee-ui.ts`) zeigt es im Formular, `tooDear` (`bot-runner.ts`) hält Zins-Optimierer und Portfolio-Trader ab 0,1 % davon fern.
`bot-plan.ts` (`portfolioPlan`, `traderPlan`) und `plan-ui.ts`: der Kasten „Plan“ der beiden Trader. Die Kurse kommen aus `closeForAverages` und `closeToLose` (`trading/portfolio.ts`): der nächste Tagesschluss, ab dem ein Durchschnitt
mehr bzw. weniger zählt (der Schluss steckt selbst im Durchschnitt; gegen die Regel geprüft an 1.262 Fällen). Gespeichert in `CoinSignal.next`/`lose` und `CycleState.plan`; fehlen sie nach dem Update, rechnet der Bot beim nächsten Durchlauf neu.
`range-apr-ui.ts`: APR je Range an jeder Pool-Zeile (`rangeStrip`), in Dialogen (`liveRangeStrip`, füllt sich über `RangeReader.readNow`) und auf den Range-Tasten beim Anlegen (`rangeChoice`); welcher Weg der bessere ist, sagt
`bestRangeAprs` (`pools.ts`); `aprSplit` zeigt, woraus eine APR besteht. `finder-controls.ts`: `finderPick` (Chain und DEX über der Liste), `listHead` (Zahl und Sortierung). Jeder DEX und jede Chain hat genau einen Namen (`reclassify`, Test „one name for each DEX and each chain“),
sonst stehen sie in der Auswahl doppelt. `swap-boxes.ts`: „Du zahlst“ und „Du bekommst“ für Solana und HyperCore wie auf den EVM-Chains. `dotted` (`dom.ts`): Angaben mit „ · “ dazwischen, die nur an den Punkten umbrechen.
`RangeReader.retry` (aus `keepFresh`): Pools auf dem Bildschirm, deren Lesen scheiterte, werden nach 45 Sekunden wieder gefragt (dann doppelt so lange, höchstens 10 Minuten); Gelesenes bleibt bis `CHECK_FRESH_MS` stehen. Dasselbe,
wenn nur DexScreener schwieg (`liveMissing`, `LiveTradingReader.answered`): ohne seine Antwort fehlen „Letzte Stunde“ und die Prüfung des Pools. `ShutPoolError` (`solana-positions.ts`) und `FinderPool.shut`: Pools ohne Range
(Splash von Orca); `staysOut` (`pools.ts`) sagt, wo die App keine Position anlegt. Orcas `hasWarning` sperrt seit 2.3.3 nicht mehr: Es heißt nur, dass Orca einen der Token nicht eingestuft hat (`SolanaPoolOffer.unrated`).

Neu in 2.1.0 (Design): Die Oberfläche hat fünf Reiter (`TABS` in `ui.ts`); DEXe, Verlauf und Optionen sind Seiten darin (`PAGES`, `finderPage`, `returnTo`). `position-card.ts`: gemeinsame Teile der Positionskarte für EVM
und Solana (`positionHead`, `rangeBar`, `positionStats`, `summaryRow`), `moreSection` („Mehr“: gebaut erst beim Öffnen, offen über das Neuzeichnen hinweg) und `headButton` (Zeilen zum Aufklappen bei Pools, Vaults und Fonds).
`home-tokens.ts`: eine Token-Liste für alle Chains (`homeRows`; zusammengefasst wird nur, was die Adresse als denselben Coin ausweist). `bots-ui.ts`: Liste nach echtem Geld (`withRealMoney`), je Bot eine Seite. Farben in
`web/style.css` unter „colors (2.1.0)“: Blau zum Antippen, Grün und Rot nur für Gewinn und Verlust, Gelb nur für Warnungen. Tests dazu: `home-tokens`, `position-card`; `e2e/suche/` ist der Zufallsklicker durch die App.
Entwurf und Regeln: `notes/design-2.1/README.md`.

Neu in 2.0.1: `TxWatch` und `afterwards` (`tx.ts`), `broadcast` (`chain.ts`): Jede Transaktion wird gemerkt, bevor sie hinausgeht; keine Antwort ist keine Ablehnung, und was durch ist, endet nie als Fehler.
`onRecord` (`wallet-history.ts`): im Verlauf ab dem Absenden; `settlePending` (`ui.ts`) sieht nach einem Neustart nach. Bots: `BotInFlight.swap`/`tx`/`parked` und `becameOf` (`bot-runner.ts`) buchen nach dem Beleg im
Block; `HalfwayError`, wenn von zwei Tauschen nur der erste durch ist. Solana: `sendSigned` und `SolanaRpcError.afterSilence` (`rpc.ts`). HyperCore: `sendAction` (`hypercore.ts`). `saved.ts` (`savedEntries`, `isPlain`:
Gespeichertes wird geprüft gelesen), `multicall.ts` (Antworten von Hand gelesen, hundertmal schneller als mit ethers), `breathe.ts` (lange Arbeit in Stücken von 8 ms), `checksum.ts`, `csv.ts`, `dollar-view.ts`
(Positionen in Dollar auch ohne Kursdienst). Tests dazu: `broadcast`, `solana-send`, `saved`, `multicall-decode`, `breathe`, `csv`, `dollar-view`, `damaged-answers`.

Neu in 2.0.0, zweite Prüfung: `numbers.ts` (`typedAmount`: getippte Beträge, überall gleich gelesen), `readable.ts` (`plainLine`, `tokenName`: Texte von Fremden in Fragen), `LockClock.java` (wann die App gesperrt ist,
mit Java-Tests), `scripts/narrow.mjs` (alle Ansichten des App-Tests noch einmal auf schmalen Handys: Rand und Kontrast), `test/page-tricks.test.ts` (womit Seiten zu täuschen versuchen),
`stages.ts` (Reiter kommen in Stufen: zuerst, was auf dem Bildschirm steht).

Neu in 2.0.0: `accounts.ts` (`Accounts`, `WalletSigner`: was eine Wallet zum Handeln braucht, hat die `Engine` und jedes weitere Konto), `accounts-ui.ts` (`AccountsView`, `Purse` = Konto mit
eigener `WalletHome`, eigenem `Trader` und Verlauf; `ui.purse()` ist das gewählte, `ui.botPurse()` das der Bots), `vault-secret.ts` (Zeile `weitere:` mit Konten und Phrase), `send-ui.ts`, `address-book.ts`,
`names.ts` (ENS über den Universal Resolver, Basenames direkt auf Base), `payment-link.ts` (`readLink`: einzige Stelle, die Codes und Links deutet), `scanner.ts` (BarcodeDetector, sonst jsQR), `token-chart.ts`,
`token-ui.ts`, `sites.ts` (hereingelassene Seiten), `tx-preview.ts` (`eth_simulateV1`), `browser-ui.ts` (Startseite, erlaubte Seiten, `browserStorage` = versiegelter Speicher), `browser-guard.ts` mit
`src/inpage/guard.ts` (Schutz für Phrase und Schlüssel, `npm run test:guard`), `incoming.ts` (Geldeingang über die Anzahl gesendeter Transaktionen), `gestures.ts`. Android: `BrowserPane` (Browser), `FraudList` und
`Hosts` (Betrugsliste, Adressen, Tracker; reine Java-Tests mit `gradlew testReleaseUnitTest`), `openWalletBrowser`, `takeLink`,
`haptic`, `share`, `copySecret` in `NativeBridge`, Kamera nur für die eigene Seite (`EngineHost.askCamera`), `res/xml/shortcuts.xml`. Der App-Test spielt die Kamera mit einem Film (`qrFilm`).
**Test-App:** `gradlew assembleTrial` baut „Conan Test“ (`de.aerobot.rebalancer.test`): neben der echten App, eigene Daten, keine Updates.

Neu in 1.70.2: `src/app/jupiter.ts` (`JupiterAccess`: alle Anfragen an Jupiter gehen durch `request`; mit Schlüssel an api.jup.ag, sonst an lite-api.jup.ag, nach dessen Abschaltung von
selbst an den neuen), `hourApr` (`pools.ts`) mit `momentShare`/`feeKept` am Gauge, `src/app/unproven.ts` (`Proven`: Hinweis an Funktionen, die noch nie mit echtem Geld liefen), `Stats.gasOpen`,
`h()` setzt `.icon-words` (Symbol vor dem Text in Knöpfen und Überschriften). Der App-Test prüft jedes Bild (`pageFaults`).

Neu in 1.70.1: `foundCoins` (`buyable.ts`) und `solanaSearch` für die Suche bei Jupiter, `patient`/`isBusyAnswer` im `BotRunner` (HTTP 429: Pause statt Fehlversuch).

Neu in 1.70.0: **Korb** `src/basket.ts` (Anteile, `buyShares`, `splitAmount`), `DcaBot.basket`/`basketEven`/`basketHold`; `stepBasket`/`buyBasket`/`endBasket` im
`BotRunner` mit `state.run` (offene Teile, über Neustarts) und `state.parts` (Gekauftes je Token), `src/app/basket-ui.ts` (Formular und Karte). **Marktzyklus**
`src/trading/cycle.ts` (Phasen, Regel `runCycle`, Wissen `learnWeeks`, Fehler `mistakeOf`, Gegenmittel `tryRemedy`), Anbindung in `learner.ts` (`learnCycle`,
`replayCycle`, `StepOptions.cycle`), `cycleInput` im `BotRunner` (Speicher `zyklus-wissen`, `zyklus-btc`), `src/app/cycle-ui.ts`. Startwissen
`src/trading/knowledge-data.ts`, neu mit `notes/lern-bot/wissen.ts`. `TraderBot.method`: ohne Angabe die alten Einstiege.

Neu in 1.69.0: **Stablecoin-Wächter** `src/pegs.ts` (Regeln, `judgePeg`), `src/app/peg-watch.ts` (Ablauf, Speicher `stablecoinWaechter`/`stablecoinStand`),
`peg-ui.ts`; `setStablePrice`/`stableRate` in `prices.ts`. **Verlust-Stop** im Positions-Schutz: `trigger: 'loss'`, `guardLoss`/`checkGuardLoss` in `bots.ts`,
`lossOf` im `BotRunner`; Auflösen in einen Dollar-Token außerhalb des Paars: `zap` (EVM, `ZapQueue`) bzw. `to` in `exitStep` (Solana, `job.dollars`,
`job.kept`). **Händler auf Solana:** `src/solana/rfq.ts` (`checkRfqMessage`, `withAmountOut`), Quelle `traders` in `solana-swap.ts` (nur mit `{ traders: true }`,
nie für den Bot der Positionen: Die Kennung der Transaktion ist die Unterschrift des Händlers und erst danach bekannt; Bots merken sich `rfq:<eigene
Unterschrift>` und finden sie mit `rpc.signedBy`). Katalog `src/rwa-traders-data.ts`, neu mit `npx tsx scripts/solana-haendler.ts`. **Steuer:** `src/tax.ts`
(rein, aus dem Kassenbuch), `src/app/tax-ui.ts`, Euro-Kurs `eur` an jeder Zeile. **Kurse nach einem Sprung:** `movedAway` (`prices.ts`) vergleicht den Preis im Pool
mit den gemerkten Dollarkursen und liest sie dann neu (`PriceOracle.again`, auf Solana `priceAgain`); vor einem automatischen Rebalance fragt der Bot
`guarded` → `BotRunner.blocksRebalance`. **Zahlen ohne Antwort:** `cardApr` (`position-card.ts`) ist die eine Regel für die APR beider Karten: Zahl, gemessen
oder „–“ mit Grund, „…“ nur beim ersten Lesen (`aprError`, `aprFailed`). `feesOf` fragt GeckoTerminal, dann DexScreener; `SolanaTokens.rescue` ersetzt Jupiter
(`rescued`, `lastUsd`). Der App-Test „Alle Datendienste aus“ prüft alle Reiter.

Karten und Geld (ab 1.68.0): `src/app/position-card.ts` enthält die Bausteine der Positionskarte (`positionHead`, `positionHero`, `rangeBlock`,
`opsRow`, `modeSection`, `compoundInfo`, `valueParts`, `eventLine`) und `shareButtons`; `slotCard` in `ui.ts` und `card` in
`solana-positions-ui.ts` bauen beide daraus: Wer das Aussehen ändert, ändert es dort für beide. Eigene Range: `rangeBelow`/`rangeAbove` am Slot,
`rangeOf`, `setRange` (`rangePercent` bleibt die gleich dichte ±Breite, `equalWidth`), Meteora über `binsAround`. `createLook` liest vor dem
Anlegen Range, Miete und fehlende Arrays; `liveApr`/`wantRanges` für „APR live“. Gewinn und Verlust: `putIn` (was Anlegen und Erhöhen aus der
Wallet nahm), `own` in `send` (Miete der eigenen Konten ist kein Geld der Position), `bookForeignFlows` (`src/pnl.ts`) für Änderungen außerhalb,
nach jeder eigenen Transaktion `touched`. **Prüfung gegen das wirkliche Vermögen:** `ONLY=result npx tsx e2e/solana-positions-test.ts`,
`e2e/solana-meteora-positions-test.ts`, `ONLY=U7 npm run e2e:uniswap` (mit `LOG=1` Schritt für Schritt).

Einstellungen und Rechnung (ab 1.58.0): `decide` in `SolanaPositions` (Wartezeit, `holdOf`: `limit` bzw. `guard`,
`compoundDue`), `src/app/solana-market.ts` (`SolanaCandles` über GeckoTerminal, `solanaRangeTable` aus Liquidität am
Preis, Gebühren und `netRange`; `AUTO_RANGE_WIDTHS` liegt in `src/range-economics.ts`), `ranges`/`rangeTable`
(`LP_FEE_SHARE`: Anteil der LPs an der Gebühr), `buySol`/`waitForSol` (`SolanaShortOfSol`, `shortOfSol` erkennt auch eine
Simulation, der SOL fehlt), Auflösen als Ablauf `kind: 'exit'` (`requestExit` macht aus einem laufenden Rebalance ein
Auflösen, `exitStep` tauscht). Der Positions-Schutz geht über `BotSolana` in `src/app/bot-runner.ts`
(`stepSolanaGuard`; Chain `SOLANA_RELAY_ID`). Umzug in einen anderen Pool (ab 1.62.0, `stepSolanaSwitch`): `findPool` holt
die Adresse zum Eintrag des Pool-Finders (Gebühr und TVL, bei Meteora der Bin-Schritt), `lookAtMove` prüft und rechnet,
`requestMove` macht daraus ein Auflösen mit `SolanaJob.move`/`back`; `moveOn` hängt denselben Slot an den neuen Pool und
geht als `create` weiter (Beträge getauscht, wenn der DEX das Paar andersherum führt), nach `MOVE_MAX_FAILURES` Runden
zurück. Tests: `test/solana-bot.test.ts` mit `test/helpers/fake-orca.ts` (echte
Konten, die Wirkung des Programms nachgespielt), Schutz in `test/bot-runner.test.ts`, in `npm run e2e:solana` ein
Rebalance mit fast keinem SOL, der Schutz gegen das echte Programm von Raydium und ein Umzug Raydium → Meteora → Raydium.

Meteora DLMM (ab 1.48.0): `src/solana/meteora-dlmm.ts` (Konten nach IDL 0.13.1, an der Chain geprüft: Paar 904 Bytes,
Bin-Array 10.136 Bytes mit 70 Bins zu 144 Bytes ab Byte 56, Position 8.120 Bytes plus 112 je Bin über 70; PDAs
`bin_array`, `bitmap`, `__event_authority`; Preis je Bin, Gebühr `feeRate`, offene Gebühren und Rewards
`positionHoldings` wie das SDK; Instruktionen `initialize_bin_array`, `initialize_position2`,
`add_liquidity_by_strategy2` mit SpotImBalanced, `remove_liquidity_by_range2`, `claim_fee2`, `claim_reward2`,
`close_position2`, `swap2`; optionale Konten als Programm-Id, Bin-Arrays als weitere Konten). `meteora-plan.ts`
(Abholen, Abziehen mit oder ohne Schließen, Anlegen, Erhöhen; Token-Konten, WSOL, fehlende Bin-Arrays;
`meteoraSwapForRange`). In `src/app/solana-positions.ts` sind `SolanaDex`, `SolanaPool` und `SolanaPosition` Vereinigungen aus
CL-Pools und Meteora (`MeteoraPool`, `MeteoraPosition`: Bins als „Ticks“, die Adresse des Kontos als `mint`);
`meteoraStep` ist der Bot (Rebalance schließt das Konto, `job.newMint` ist das neue). Paare je Token-Paar über
Jupiters Quote (`dexes=Meteora+DLMM`, `onlyDirectRoutes`), weil die Schnittstelle von Meteora (dlmm-api.meteora.ag)
nicht mehr antwortet und publicnode `getProgramAccounts` ablehnt. Tests: `test/meteora-dlmm.test.ts` (echte Konten
`test/fixtures/meteora-sol-usdc.json`), `e2e/solana-meteora-test.ts` (das echte Programm in LiteSVM mit einem
Schnappschuss von SOL/USDC Bin-Schritt 1 und SPYx/SOL Bin-Schritt 20: Einzahlen, Tausche, Gebühren, Abziehen,
Schließen, Bin-Array anlegen) und `e2e/solana-meteora-positions-test.ts` (der Bot der App gegen das echte Programm:
Anlegen, Rebalance mit neuem Konto, Compound, Erhöhen, Verringern, Auflösen, Hinzufügen per Adresse), beide Teil von `npm run e2e:solana`.

Positionen der Wallet finden (ab 1.22.0): `Engine.findAllPositions` sucht auf allen Chains und DEXen; gestakte
Positionen von Aero und up. über `src/staked-positions.ts` (alle Pools der Factory → `gauge()` → `stakedValues(owner)`,
über Multicall3; die Liste der Pools bleibt im Speicher). `autoFindPositions` in `ui.ts` (Marke
`positionSearch:<adresse>`: `done:<zeit>` oder `try:<n>`, höchstens 3 Versuche) und in `solana-ui.ts`
(`solanaPositionSearch:<adresse>`).

Ramses V3 (ab 1.21.0): `RAMSES_V3_ADAPTER` in `src/dex-adapter.ts` ist der von Pharaoh ohne PHAR-Rewards und mit
eigenem Quoter. `src/swap-quoter.ts` legt den Code von `scripts/quoter/SwapQuoter.sol` (solc 0.7.6,
`--optimize --bin-runtime`) per State-Override an `SWAP_QUOTER_ADDRESS` und ruft `quote(pool, zeroForOne,
amountIn)` mit `eth_call`; der Vertrag ruft `swap` am Pool und bricht im Callback mit Betrag und Preis ab. Das geht
mit jedem Pool im Stil von Uniswap V3 (Callback `uniswapV3SwapCallback`; nicht PancakeSwap). `e2e/uniswap-test.ts`
vergleicht ihn mit dem QuoterV2, `FORK_CHAIN=4663 FORK_DEXES=ramses-v3 npm run fork:anlegen` legt eine Position mit
den echten Verträgen an.

Name und Logo (ab 1.5.0 „Conan Money“): Der Paketname bleibt `de.aerobot.rebalancer`, sonst ließe sich die App nicht
über die alte installieren. Das Logo liegt als `src/assets/logo.webp` (Kopf der Oberfläche und Wallet-Icon nach
EIP-6963; `scripts/build-web.mjs` bündelt es als data:-URL), als App-Icon in `res/mipmap-*/ic_launcher_photo.webp`
(Hintergrundebene des adaptiven Icons), für den Startbildschirm in `res/drawable-nodpi/intro_conan.webp` und für den
Sperrbildschirm in `res/drawable-nodpi/logo_conan.webp`. Die Bilder sind ohne Metadaten gespeichert.

Mehrere DEXe: `src/dexes.ts` listet je DEX die Verträge je Chain, `src/dex-adapter.ts` kapselt, worin sie sich
unterscheiden (Pool-Schlüssel Tick-Spacing bei Aero, Gebührenstufe bei Uniswap, PancakeSwap und SushiSwap; Mint, Swap
und Quote; Gauge ja/nein). PancakeSwap V3 ist ein Uniswap-Fork; anders sind nur die Gebührenstufen (2500 statt 3000)
und der Router (der alte V3-SwapRouter mit `deadline` in den Parametern statt SwapRouter02 mit
`multicall(deadline, …)`). SushiSwap V3 ist Uniswap V3 mit dem alten V3-SwapRouter. `BOT_DEX_IDS` in `src/dexes.ts`
sind die DEXe, die der Bot verwalten kann. Der Rebalancer ruft für die V3-artigen DEXe nur den Adapter. Blackhole CLMM,
Thena Integral und KittenSwap (Algebra Integral, Pools und Positionen mit Deployer) farmen statt zu staken: `src/algebra-farming.ts`
liest die Farm eines Pools und baut die Aufrufe am Farming-Center; die Position bleibt im Wallet. PancakeSwaps
CAKE-Farm (ab 1.31.0, `src/masterchef.ts`, `DexContracts.masterChef`) nimmt das NFT dagegen auf (`safeTransferFrom` an
den MasterChef V3): Entstaken ist `withdraw(tokenId, to)` (holt die CAKE mit), Compound, Erhöhen und Verringern laufen
über die gleichnamigen Funktionen des MasterChefs (`harvest`, `collect`, `increaseLiquidity`, `decreaseLiquidity` in
einem `multicall`), ohne die Farm zu verlassen. Die Rate einer Farm ist `getLatestPeriodInfo(pool).cakePerSecond`
(mit 1e12 zusätzlicher Genauigkeit), geteilt durch `lmPool().lmLiquidity()` (die gefarmte Liquidität im Bereich);
der Pool-Finder liest alle Farmen über `poolLength`/`poolInfo(pid)` (`scanChefPools` in `src/gauge-pools.ts`).
Ab 1.33.0 liest `scanChefPools` auch das sechste Wort von `slot0` (`feeProtocol`: je 16 Bit der Anteil des Protokolls
für token0 und token1 in Zehntausendsteln, `PancakeV3Pool.swap` zieht `feeAmount * feeProtocol / 10000` ab;
`GaugePoolRead.lpFeeShare`, `GaugeAprs.lpFeeShare`). `PoolFinder.loadScreener` (`src/app/pool-finder.ts`) fragt nach
dem Lesen der Chain DexScreener nach den Farmen (`farmScreenerPools`, `dexscreenerPoolUrls`, `parseDexscreenerPools`
in `src/pool-sources.ts`); `mergePools` nimmt dann die Gebühren eines Tages über den TVL der Chain als `apyBase`.
Pools von GeckoTerminal und DexScreener (nur Volumen) rechnen die Gebühren mit `lpShare(dex, fee, chainId)`: der Anteil
der Liquidität je DEX, Chain und Stufe, am 22.12.2026 an den Pools gelesen. Ab 1.44.0 liest dieselbe Quelle die Farmen der Algebra-DEXe (`scanAlgebraFarms`: `GaugeDexTarget.algebraFarms`
mit der Pool-Liste `pools(i)` bzw. einem Aufruf, der `address[]` gibt; Prüfung über `poolByPair`/`customPoolByPair` mit
dem Deployer des Tick-Abstands, `plugin().incentive()` = virtueller Pool, `rewardRates`/`rewardReserves`/
`currentLiquidity`/`deactivated`, `communityFee` aus `globalState` → `lpFeeShare`, `GaugeAprs.farm` `'algebra'`,
`farmKeepsFees`), Hybra (`classic` mit `rewardAtPool` und `rewardShare`) und die Voter von Ramses V3 (`voter`:
`getAllPools`, `gaugeForPool`, `rewardRate(token)`, `plain` `'position'` mit `rewardsFromChain`); Adressen in
`src/app/chain-pools.ts` (`ALGEBRA_FARMS`, `RAMSES_VOTERS`). `ChainPools.addPrices` fragt das Orakel der Wallet
(`AppUi.tokenUsd`) nach Token, die die Pools nicht bewerten. `matchLlama` ordnet Pools mit Tick-Abstand ohne Gegenstück
bei DefiLlama über ein ähnliches TVL zu (±50 %). Gebühren-APR ohne Tapes (`FeeGrowthReader` in `src/apr.ts`, Uniswap, PancakeSwap, SushiSwap, up. …): Beim
ersten Lesen eines Pools sucht er im Hintergrund `feeGrowthGlobal` von vor einer Stunde (sonst 20 bzw. 11 Minuten;
Blockzeit aus zwei Block-Köpfen), die nächste Prüfung hat dann schon eine Rate; ein Knoten ohne den alten Zustand lässt
es beim Messen. Ab 1.37.0 fragt er dabei Multicall3 `getBlockNumber()` am alten Block (`blockOfCall`): Die RPCs von
HyperEVM beantworten jeden Block mit dem neuesten Zustand, der Rückblick hätte dort eine Gebühren-APR von fast 0 ergeben;
läuft der Aufruf an einem anderen Block, misst er wie ohne alten Zustand.

„APR je Range“ für Pools ohne Gauge (ab 1.35.0): `RangeReader` (`src/app/range-reader.ts`) liest für die gezeigten
Karten (`poolResults`, `depthReadable`) im Hintergrund `Trader.poolDepth` (Pool wie „Im Bot anlegen“ über
`locate`, dazu `liquidity()` bzw. `StateView.getLiquidity`, Preise über das Orakel), höchstens vier zugleich, 10 min
gemerkt (`DEPTH_FRESH_MS`), die Seite über `version` in `poolSignature`. `poolDepthGauge` (`src/gauge-pools.ts`) baut
daraus wie `gaugePoolNumbers` die Liquidität je Breite (`unitValue`, `rangeFromPercent`) und ein `GaugeAprs` mit
`plain: 'position' | 'farm'` (`plainRewards`: Algebra-Farm, Rewards an der Position, Merkl); `rangeAprBox` zeigt dann
„Gebühren“, „Rewards (…)“ bzw. „In der Farm (…)“ und „Zusammen“.

Bücher der Pools (ab 1.66.2, `src/pool-books.ts`): `PoolBooks.growth` liest den Zuwachs von `feeGrowthGlobal` (Uniswap V3 und
Verwandte), `totalFeeGrowth…Token` (Algebra) bzw. `getFeeGrowthGlobals` (Uniswap V4, StateView) seit dem Block von vor 24
Stunden. Den Block sucht es einmal über die Uhr von Multicall3 (23 bis 25 h alt gilt er weiter); ein Knoten ohne alte Stände oder
einer, der den Block übergeht (HyperEVM), wird 30 min nicht mehr gefragt, länger als 8 s wartet niemand. Für Avalanche gibt es
dafür einen eigenen Knoten (`pastRpcUrl` in `src/chains.ts`, nur mit den voreingestellten RPCs, `pastNodes` in
`wallet-home.ts`). Ohne alten Stand merkt sich `BookMemory` die Zähler der angesehenen Pools (Speicher `poolBooks`, Solana
`solanaPoolBooks`; höchstens 250 Pools, alle 8 h ein Stand) und vergleicht mit dem Stand von vor 18 bis 48 h. Das Ergebnis
geht als `growth` in `PoolDepth` bzw. `GaugePoolRead`. Tausche, die den Preis weit wegreißen, stehen im Zähler, nicht im
Verdienst einer Position: `boundsOf` sucht über die Bitmap der Ticks bis zu drei belegte je Seite jenseits von ±10 %,
`beyondOf` liest, was der Pool dahinter gezählt hat (`feeGrowthOutside`, Uniswap V4 über `getTickInfo`), `around` zieht es ab
(`near`). Ein Tick, der aufgegeben und neu belegt wurde, zählt von vorn: darüber zu wenig (deshalb gilt der größte Wert der
Seite), darunter zu viel (erkannt an `secondsOutside`; Uniswap V4 hat das nicht, dort gilt, was mindestens zwei Ticks sagen).
Algebra (ab 1.66.3): Bitmap `tickTable`, in 1.0 (QuickSwap) ein Bit je Tick-Abstand, bei Camelot und Integral eins je Tick;
`ticks` hat in Integral 6 Wörter ohne Uhr (dort gilt wie bei V4, was mindestens zwei Ticks sagen).
Für ganze Listen wird nur gefragt, wo der Zähler über dem 1,5-Fachen von `expectedGrowth` liegt; ohne `near` (Solana,
keine passenden Ticks) gilt er bis zum Dreifachen der Gebühren des Tages (`believable`). Gegen echte Positionen
geprüft in `e2e/buecher-pruefung.ts` (U6, V9, A1 und A2). `growth` wird in `liquidityUsd` zu `ranges[].bookedApr`: die APR einer kleinen
Position; `rangeApr` (`src/pools.ts`) verdünnt sie mit dem eigenen Betrag und gibt nie mehr als alle Gebühren des Pools.
Aero ohne alten Stand: `tapeGrowth` liest die Gebühren in 24 Teilen des Tages vom Pool-Tape. `usualLiquidity`/`usualStaked` sind
die mittlere Liquidität am Preis der letzten 24 h aus den Tapes. Den Anteil der Positionen an der Gebühr liest `slotFeeShare`
aus `slot0` (Uniswap V3, PancakeSwap, SushiSwap, Fluxion, Project X, HyperSwap); damit rechnet `bookedFees`
(`src/pool-check.ts`) die Gebühren des Tages. Bei QuickSwap und Camelot steht er in `globalState` (`algebraFeeShare`);
`withPoolShare` rechnet damit die Gebühren der Quelle um (KyberSwap nennt die ganzen, die anderen 85 %). Messungen und Skripte: `notes/apr-pruefung/README.md`.

Solana (ab 1.49.0): `depthReadable` nimmt Pools mit `solana`; gelesen wird über `SolanaPositions.poolDepth`
(`src/app/solana-positions.ts`, ohne Wallet über `hooks.rpc`/`hooks.tokens` der `SolanaView`). Orca/Raydium: Angebot
aus `poolsForPair` (Gebühr muss stimmen, TVL höchstens Faktor 4 daneben, `DEPTH_TVL_FACTOR`), Pool von der Chain,
`sqrtPrice` Q64.64 → Q64.96, dann `poolDepthGauge`. Meteora: `meteoraPresets` liest die Preset-Parameter v2
(`meteoraPresetAddress`, Seeds `preset_parameter2` + Index u16; `parseDlmmPreset`: Bin-Schritt @8, Base-Faktor @10,
Index @28, Potenz @30) seitenweise zu 50 bis zu einer leeren Seite und hält sie eine Woche (Speicher `meteoraPresets`);
`meteoraPairCandidates` leitet die Paar-Adressen ab ([Mints, Bin-Schritt] für alte Paare wie SOL/USDC, [Mints,
Bin-Schritt, Base-Faktor], [Preset, Mints] für neuere wie SPYx/SOL aus Preset 71; Mints nach Bytes sortiert), ohne
Treffer `jupiterMeteoraKeys`. `meteoraDepth` nimmt den Median von `binLiquidity` (x · Preis + y) der Bins aktiv ±2
(`DEPTH_BINS_EACH_SIDE`), `binDepthGauge` (`src/gauge-pools.ts`) die Bins je Breite (`binsForPercent`) mit
`GaugeAprs.bins`. Dollarkurse: Jupiter (`warmPrices` fragt die Mints der gezeigten Karten in einem Aufruf, gleiche
Anfragen teilt `SolanaTokens.info`), sonst Dollar-Stablecoins (`SOLANA_DOLLARS`), sonst TVL über die Bestände der
Tresore (`usdFromTvl`). Test: `test/solana-depth.test.ts` mit echten Konten (`test/fixtures/solana-depth.json`).

Nachgeprüfte Zahlen (ab 1.66.1, `src/pool-check.ts`, `checkedPool`): `Trader.poolDepth` liest auch die Bestände des
Pool-Vertrags (`held0`/`held1`, nicht bei Uniswap V4), seine Adresse und Gebühr, `SolanaPositions.poolDepth` die der Tresore
(ein fehlendes Konto heißt unbekannt, nicht leer) und bei Orca und Raydium die Gebühren aus deren API; `depthDollars` macht
daraus Dollar, bei Uniswap V4 zählt DexScreeners TVL (aus den Ticks nachgerechnet, es stimmt). `LiveTradingReader` (`src/app/live-trading.ts`) fragt DexScreener nach 24 h, 6 h und TVL (bis 30 Pools je
Abfrage, 5 min behalten). Unter bzw. über `SAME_TVL` (80 %) gilt das TVL der Chain, außer DexScreener stimmt der Quelle zu;
ab dem Doppelten (`SAME_FEES`) gelten die Gebühren von jetzt, nach oben nur, solange in den letzten 6 Stunden gehandelt wurde.
Liegt weniger im Pool, zählt der Handel der letzten 6 Stunden mit; auf Solana (dort zählt DefiLlama das TVL richtig) und ohne
Zahlen zum Handel verdient der Rest höchstens seinen Teil. `check.emptied` („Fast leer“): unter 1.000 $, unter 15 % (Solana
oder Handel unbekannt) oder unter der Hälfte mit weniger als der halben APR. `RangeReader.checked` hält das Ergebnis 30 min
(`CHECK_FRESH_MS`), `checkedAll` gibt `rankPools` die Liste damit; gelesen wird immer mit den Zahlen der Quelle, denn sie
unterscheiden die Pools eines Paars. Schwellen und Messung: `notes/apr-pruefung/README.md`, nachrechnen mit
`regel-probe.ts` dort. `SOLANA_LP_SHARE` (`src/pools.ts`) ist der Anteil der Liquidität an der Gebühr bei Orca und Raydium,
`takeChain` (`src/pool-sources.ts`) nimmt TVL und Rewards der Chain, wo sie mehr als ein Fünftel neben
DefiLlama liegen, `ownNumbers` rechnet Pharaoh und Ramses ganz von der Chain (`swapFee`, `lpFeeShare` aus `slot0`); ohne
Lesung fehlen deren Pools. Der Preis im Pool gegen die Dollarkurse steht in `src/pool-health.ts` (`marketGap`, `isOffMarket` ab
`OFF_MARKET` 2 % + Gebühr, nach oben und unten gleich weit): `Trader.planCreate` hängt die Warnung an den Plan, Solana
fragt `SolanaPositions.marketGap` im Dialog und nimmt erst das zweite „Anlegen“ an, `findPool` und `poorTarget`
(`bot-runner.ts`) halten den Pool-Wechsler heraus. Meteoras Paar für „Im Bot anlegen“ findet `meteoraOffers` über
Bin-Schritt und Gebühr an der Chain, Jupiter ergänzt nur (HTTP 400 = keine Route, kein Ausfall); ohne Preis für beide Token
ist das Angebot `unpriced`, nicht leer. Tests: `test/pool-check.test.ts`, `test/pool-health.test.ts`,
`test/solana-depth.test.ts`, `test/range-reader.test.ts`; live `notes/apr-pruefung/pool-vom-foto.ts` und `meteora-bestand.ts`.

Fables (ab 1.34.0, `src/fables.ts`, DEX `fables`, `FABLES_ADAPTER` = der Adapter von Uniswap V4) sind V4-Pools, deren
Hook die Liquidität selbst hält: Eine Position ist eine Range (`rangeId = keccak256(abi.encode(poolId, tickLower,
tickUpper))`) mit ERC-6909-Anteilen der Wallet, kein NFT. `FablesLedger` liest Range, Anteile, gestakte Anteile,
gebuchte Gebühren, die Claim-Fee und über das Ballot-Gate, ob der Markt gerade FABLES verdient (Registry der Pools
10 min gemerkt); die Hooks des ersten Baus (`FABLES_LEGACY_HOOKS`) haben `stake` mit vier statt fünf Argumenten und kein
`withdrawAndClaim`. Der Rebalancer hat eigene Zweige: Abziehen über den Hook (entstakt selbst), `claimFees` für die
gebuchten Gebühren, Einzahlen mit Freigabe an den Hook (nicht Permit2), Staken, FABLES abholen. `FablesStream` holt die
Beweis-Datei (`FABLES_PROOFS_URL`, eine für alle Wallets, je Durchlauf einmal) und nimmt sie nur, wenn ihre Wurzel unter
den letzten drei des Stream-Vertrags ist; abgeholt wird `kumuliert − claimedOf(keyOf(0, wallet))`. Quellen
(`StreamSource`): S3 und die Kopie auf GitHub (`FABLES_MIRROR_URL`, Teil `<erstes Byte der Adresse>.json`, geschrieben
von `scripts/fables-spiegel.mjs` im Workflow `.github/workflows/fables-spiegel.yml` auf den Branch `fables-daten`, ein
Commit, mit `-f` ersetzt); die Web-App nur die Kopie (`EngineOptions.fablesDirect` false). Ohne Datei der neuesten
Roots nimmt `owed` den höchsten Stand einer älteren Datei oder des gemerkten Blatts (`BotState.fablesProof`), wenn der
Stream dessen Root in der letzten Woche gebucht hat (`posted`: Index aus den Stunden seit der Abrechnung ± 2), als
`atLeast` ohne Claim. Positionssuche (`Engine.findFables`, nur wenn die Wallet auf 4663 schon
Transaktionen hat): `scanFablesRanges` liest die ERC-6909-`Transfer` der 13 Hooks mit `to` = Wallet (ab
`FABLES_HOOK_FIRST_BLOCK`, Fenster `FABLES_LOG_SPAN` 10 Mio. Blöcke oder die Grenze, die das RPC nennt, 500 ms Abstand,
Code 429 bis viermal nach 4 s, eigener `PostRpcProvider`; bricht das RPC ab, speichert `keep` den Stand mit `next` je
Hook), der Stand je Wallet liegt unter `fablesSuche:<adresse>` (`parseLogScan`; gelöscht mit
der Wallet); dazu, wo erlaubt, der Indexer von fables.fi (`FABLES_INDEXER_URL`). Jede Range an der Chain geprüft
(`ledger.range` zuerst am Hook aus dem Log). Uniswap V4 allgemein: Die dynamische Gebühr eines Hooks meldet StateView als 0; `UniswapV4.quote` liest sie aus
einem dritten, kleinen Kurs (`impliedFeePips`). Pool-Finder: DefiLlama-Projekt `fables`, „APR je Range“ aus
`fablesGauge` (`GaugeAprs.flatApr`: jede Breite dieselbe APR). Pools mit nativem ETH (ab 1.41.0): `meta.token0` ist WETH
(`bookToken`), Schritte `wrap`/`unwrap` (TxKind) mit `RebalanceState.wrapNative` (ETH der Operation, noch nicht
umgewandelt) und `unwrapped` (für eine Einzahlung umgewandelt). Die Schleife wandelt vor jedem Schritt außer collect,
swapReward, mint und increase um (`KEEP_NATIVE_STEPS`, `keepsNative`); der Tausch eines Rebalance oder Compounds nur,
wenn er WETH verkauft (`stepSwap`), so geht ETH ohne Umweg in die Einzahlung. `depositFables` zahlt mit `value`, `finish` geht mit offenem ETH über den
Schritt stake (der dann ohne `stakeAfter` nur beendet). Beträge: `nativeFlow` (Abziehen und Einzahlen über
`nativeBalanceChange` in `src/chain.ts`: Guthaben am Block minus am Block davor plus Gebühr, nur wenn die Wallet im Block
genau diese Transaktion hat; Gebühren aus `FeesClaimed`). Gemessene APR gestakter Anteile der letzten abgerechneten
Woche: `Engine.fablesStakedApr` aus `/api/staked-apr` (`fablesAprUrl`), in der Web-App aus der Kopie `stream/apr.json`
auf `fables-daten` (`FABLES_MIRROR_APR_URL`, `scripts/fables-spiegel.mjs`; nur, wenn sie von der letzten Woche ist).

Gebühren ungestakter Fables-Positionen im Pool-Finder (ab 1.60.0): `src/fables-fees.ts` (`readFablesFees`: Volumen von
DexScreener über die Pool-Id, mittlere Gebühr aus den `Swap`-Events der letzten 90.000 Blöcke am PoolManager, Preis und
Liquidität aus der StateView; `FABLES_LP_SHARE` 0,9), gelesen von `src/app/fables-pools.ts` (30 min gemerkt, Speicher
`fablesFees`), eingefügt mit `withFablesFees` am Ende von `compose`. Gegenprobe mit allen `Swap`-Events eines Tages
(Gebühr je Liquidität): USDG/cbBTC 371 gegen 382 %, PONS/USDG 1.786 gegen 1.735 %, ETH/USDG vorsichtiger (359 gegen 530 %).

Uniswap-V4-Positionen einer Wallet (ab 1.60.0): `src/owner-scan.ts` legt den Code von `scripts/owner-scan/OwnerScan.sol`
für einen `eth_call` an die Adresse des PositionManagers (State-Override) und liest dessen Besitzer-Mapping
(Speicherplatz 2, ERC-721 von solmate) für 20.000 Nummern auf einmal (gut 45 Mio. Gas; bei „out of gas“ halbiert), von
der neuesten rückwärts, bis `balanceOf` erreicht ist oder 60 s um sind. Der Stand je Chain und Wallet liegt unter
`v4Suche:<chain>:<adresse>` (`parseOwnerScan`; gelöscht mit der Wallet); die nächste Suche liest nur neue Nummern und den
Rest. Ohne State-Overrides am RPC gilt die alte Suche über die Logs (`findOwnedPositions`).

Seiten der DEXe (ab 1.60.0): `GECKO_PAGES` in `src/pool-sources.ts`, gelesen von `src/app/dex-pages.ts` (`DexPages`: eine
Abfrage alle 2,5 s, nach HTTP 429 einmal nach 20 s neu, eine Stunde gültig, Speicher `dexPages`). Uniswap V4 nennt dort
keine Gebühr: `v4Pool` (`src/app/main.ts`) liest den Pool-Schlüssel am PositionManager und bei Hooks, was sie nehmen.
Gebühren-Pools von Thena und KittenSwap: `hasFeePools(dex)`, Schlüssel `FEE_POOL_KEY` (1) neben dem Farm-Pool (0), eigener
Deployer in `src/dex-adapter.ts` (`THENA_FEE_DEPLOYER`, `KITTEN_FEE_DEPLOYER`, `feePools` am Adapter), `FinderPool.feePool`.
Der Kopf der drei Listen unter „Finden“ kommt aus `src/app/finder-controls.ts` (`FilterPanel`, `sortBar`, `finderPick`).

Start der App (ab 1.60.0): Die ABIs stehen als Text im Code; `lazyInterface` (`src/lazy-interface.ts`) liest einen erst bei
der ersten Benutzung und gilt überall als `Interface` von ethers. Gemessen mit sechsfach gebremstem Prozessor: Ausführen
des Skripts beim Start 185 statt 850 ms. Neue ABIs auf Modulebene immer über `lazyInterface`, nie `new Interface`. Die
eingebetteten Logos (1,6 MB) kosten beim Start nur etwa 40 ms und bleiben deshalb im Skript.

Zins-Optimierer auf Solana (ab 1.62.0): `stepSolanaYield` in `src/app/bot-runner.ts` (`SolanaBotWallet.lend`, Tausch über
`botSwap`, eigene Anteile in `BotState.vault`, nach einem Absturz gebucht in `settleSolana`). Tests in
`test/solana-orders.test.ts`.

Dollar verzinsen (ab 1.61.0): `src/solana/lending.ts` (`parseLend`) liest `lite-api.jup.ag/lend/v1/earn/tokens` über
`SolanaTokens.lend` (alle 30 min, nur mit Dollar in der Wallet), `SolanaView.lendingRow`/`lendingDialog`; getauscht wird wie
sonst über `SolanaTrader` (Jupiters Route „Jupiter Lend Earn“). Test: `test/solana-lending.test.ts` mit einer echten Antwort.

SOL staken (ab 1.60.0): `src/solana/staking.ts` (`SOL_STAKE_TOKENS`, `solStaking` aus DefiLlamas Liste, die der
Pool-Finder ohnehin lädt), Karte und Dialog in `src/app/solana-ui.ts`; getauscht wird wie jeder Token (`SolanaTrader`).

Hybra (ab 1.38.0, DEX `hybra`, `HYBRA_ADAPTER` in `src/dex-adapter.ts`, `src/hybra.ts`): Pools, Position-Manager und
Router wie Aeros erstes Slipstream (`classicGauges`), Quote mit dem eigenen Quoter, Gauges von Blackhole
(`hybraGauges`; Quelltext in code-423n4/2025-10-hybra-finance, `ve33/contracts/CLGauge/GaugeCL.sol`): `withdraw(id, 0)`
zahlt die rHYBR beim Entstaken als HYBR aus (`RewardHYBR.redeemFor`, Typ 0), `claimRewards(gauge, ids, 0)` am
GaugeManager (`DISTRIBUTION()`) ohne Entstaken, `earned(id)` nur mit dem Absender, der gestakt hat (`HybraGauges` liest
es mit `from`, „Not Staked“ heißt: nicht diese Wallet). Für viele Positionen auf einmal legt `asOwnerCall` den Code von
Multicall3 (`src/multicall3-code.ts`) für einen `eth_call` an die Adresse der Wallet (State-Override), so kommen die
Aufrufe von ihr (`hybraStakedPositions` für die Suche der App, `stakedInGauge` für den Rechner-Bot). Reward-Rate und
Ende der Periode liest `ClassicGaugeReader` bei Hybra am Pool (das Gauge hat kein `periodFinish()`), die Emissionen zählen
mit dem Satz von rHYBR (`fixedConversionRate`); der Pool-Finder rechnet mit `HYBRA_REDEEM_SHARE` (0,8).

Supernova (ab 1.39.0, DEX `supernova-cl`, `SUPERNOVA_ADAPTER` in `src/dex-adapter.ts`): Algebra Integral 1.2 wie
Blackhole (`algebraIntegralAdapter` mit einem Deployer je Tick-Spacing, keine Standard-Pools), Farm über
`src/algebra-farming.ts` (`incentiveKeys(pool)`, Key NOVA/NOVA/Pool/Nonce), Quote mit dem eigenen Quoter
(`quoteWithCode`). Pool-Finder: DefiLlamas `apyReward` gilt dort für eine Tick-Spanne; `finderPools` legt ihn als
`FinderPool.narrowReward` ab (nicht in `apy`), `poolDepthGauge` (`src/gauge-pools.ts`) rechnet daraus mit der
Liquidität am Preis (eine Tick-Spanne, an der Chain gelesen) die Rewards im Jahr, `poolRow` zeigt die APR erst danach.
Befunde und Skripte: `notes/farming-analyse.md` („Supernova CL“), `notes/farming-skripte/supernova/`.

Rewards über Aggregatoren (ab 1.39.0, `RebalancerOptions.aggregators`; App: `Engine.aggregators()` mit `KyberClient`
und `VeloraClient` über `apiRequest`, Rechner-Bot über `fetch`): `stepSwapReward` vergleicht den besten direkten Pool
(`rewardRoute`) mit den Wegen der Aggregatoren zu token0 und token1 (`aggregatorRewardRoute`, Wert in token1 zum Preis
des Pools); nur wenn ein Aggregator um `AGGREGATOR_REWARD_EDGE` (1 %) mehr bringt, baut `swapRewardWith` dessen
Transaktion (geprüft vom Client, Mindestbetrag aus der eigenen Slippage, kein `value`), gibt genau den Betrag frei und
sendet sie über `sendSwap`; Buchung wie beim Tausch im Pool. Scheitert der Bau, bleibt es beim Pool. Test: e2e-Szenario R
in `e2e/lokaler-test.ts` (ein Test-Aggregator bietet mehr als der Pool AERO/USDC, seine Transaktion tauscht über den
Router). `approveCalls`
(`src/app/tx.ts`): Freigaben von Trader und Vaults setzen eine Rest-Freigabe erst auf 0, wenn der Token (USDT auf
Ethereum) sonst ablehnt.

KittenSwap (ab 1.37.0, DEX `kittenswap`, `KITTENSWAP_ADAPTER` in `src/dex-adapter.ts`): Algebra Integral 1.2 wie Thena
(`algebraIntegralAdapter` mit den Standard-Pools, Deployer 0), Farm über `src/algebra-farming.ts` (Key aus
`incentiveKeys(pool)`, KITTEN mit WHYPE als Bonus). Ohne Quoter an der Chain nimmt `quote` den eigenen Quoter
(`quoteWithCode`); `scripts/quoter/SwapQuoter.sol` beantwortet dafür auch `algebraSwapCallback` und liest den Preis
danach aus `globalState()`.

Nest (ab 1.36.0, DEX `nest-cl`, `NEST_CL_ADAPTER` in `src/dex-adapter.ts`, `src/nest.ts`): Pools von Algebra Integral
(`globalState` mit sechs Feldern, `fee()` des Plugins), aber Position-Manager, Router und QuoterV2 von Algebra 1.x
(ohne Deployer; der Quoter nimmt `(tokenIn, tokenOut, amountIn, limitSqrtPrice)` und nennt den Preis danach), ein Pool
je Paar (`poolByPair`). `DexInfo.walletRewards`: Die NEST gehören der Wallet, nicht der Position. `NestRewards` fragt
`/api/blaze/claim/claim-data?publicAddress=` (CORS `*`, 2 min gemerkt; HTTP 400 heißt „nichts abzuholen“) und zieht
`claimed(user)` am `GaugeRewarder` (`0xfF01…22eA`) ab. Die Antwort ist ein laufender Gesamtbetrag mit einer
EIP-712-Unterschrift (Domain „GaugeRewarder“, Version 1, `Claim(address user,uint256 totalAmount,uint256 deadline)`,
eine Stunde gültig); ohne `identifier` geht sie an `claim(uint256,uint256,bytes)` (die Form mit `bytes32` lehnt der
Vertrag mit einer Null dann ab). Der Rebalancer holt die NEST im ersten Schritt (`claimNest`, bei Rebalance, Compound,
Auflösen und Abholen; scheitert es, geht der Ablauf ohne weiter) und tauscht sie wie andere Rewards (`swapReward`).
Nach Mint, Erhöhen, Verringern und Abholen meldet er den Hash an `/api/listener/api/transaction-notification/`
(`notifyNest`, wie die Seite von Nest; ohne Fehler bei keiner Antwort). Der Trader meldet eine neue Position ebenso.

Alandale (ab 1.40.0, DEX `alandale`, `ALANDALE_ADAPTER` in `src/dex-adapter.ts`) ist wie Nest gebaut (Algebra-1.x-
Position-Manager und Router auf Pools von Algebra Integral), hat aber keinen Quoter an der Chain (`quoteWithCode`).
`src/nest.ts` kennt dafür je DEX einen `RewardServer` (`rewardServer(dex)`: Seite, Rewarder, URL der Abfrage, Parser,
ob Meldungen erwartet werden, ob der Server CORS erlaubt). Alandale: `GET app.alandale.xyz/api/claim?address=` gibt
`{totalAmount, deadline, signature}` oder `null` (`parseAlandaleClaim`), Rewarder `0x8A76…799D`, keine Meldungen, kein
CORS. Ohne CORS legt der Rebalancer in der Web-App (`RebalancerOptions.inBrowser`, von der Engine zusammen mit
`fablesDirect` false gesetzt) keine `NestRewards` an: Rebalance und Compound laufen ohne LUTE, die Karte nennt den Grund.

Uniswap-V4-Pools mit Hook (ab 1.66.3): Die Rechte stehen in den niedrigsten 14 Bits der Hook-Adresse. `hookProblem` (vorhandene
Positionen): keine „returns delta“-Rechte beim Ein- und Auszahlen; `hookLeavesLiquidityAlone` (neue): gar keine Rechte dort.
`UniswapV4.hookFee(key)` misst mit dem Quoter in beiden Richtungen, was ein Tausch gegen den Preis des Pools verliert, und
liest den Teil der Positionen (`HookFee`: `lpPips`, `hookPips`, `totalPips`); `quote` wirft über `MAX_HOOK_SWAP_COST_PIPS` (3 %) einen
`HookCostError`. Liste: `NODE_USE_ENV_PROXY=1 npx tsx scripts/hook-pools.ts <cache-ordner> [seiten]` schreibt
`src/hook-pool-data.ts` aus den Seiten von GeckoTerminal und den Verträgen (ab 10.000 $, nur Pools, deren Einzahler etwas bekommen).
Die Zahlen bringt das Verzeichnis, ohne es DexScreener über `CatalogPools` (`catalog-pools.ts`), das die Hooks danach neu fragt (`withHookNow`: eine Gebühr kann sich stündlich ändern).
Anzeige: `src/app/hook-fee-ui.ts` (Kasten und Streifen, auch für Transfergebühren). Tests: `test/uniswap-v4.test.ts`,
`test/pool-sources.test.ts`, App-Test (gAIX) und `npm run e2e:hook-fork` (Kopie der Robinhood Chain, Port 8558: Rebalance in gAIX/USDG mit
dem echten Hook; nähme der Hook 5 % mehr, tauscht der Bot dort nicht); das Anlegen prüft `npm run fork:anlegen` mit `FORK_CHAIN=4663`. Zählung vom 23.12.2026: `notes/hooks/README.md`.

Uniswap V4 (`src/uniswap-v4.ts`) ist anders gebaut: ein PoolManager für alle Pools (Pool = Schlüssel aus Token,
Gebühr, Tick-Spacing und Hook, die Id ist dessen Hash), Positionen im PositionManager, der `modifyLiquidities` mit
einer Liste von Aktionen nimmt (DECREASE, MINT, INCREASE, SETTLE, TAKE, CLOSE_CURRENCY, WRAP, UNWRAP, SWEEP), Lesen
über StateView statt `slot0()`/`positions()`, Tausch über den UniversalRouter (`V4_SWAP`), Token über Permit2. Das
Modul rechnet die Liquidität mit denselben Ganzzahl-Formeln wie die Verträge (TickMath, LiquidityAmounts) und baut
alle Aufrufe; der Rebalancer hat für V4 eigene Zweige (Abziehen, Einsammeln mit DECREASE 0, Einzahlen über
Liquidität statt Beträge, Freigaben über Permit2; ab 1.42.0 als Signatur in der Transaktion: `signPermit`,
`permit2TypedData`, Befehl `PERMIT2_PERMIT` vor dem Tausch (`swapData` mit `permit`), `withPositionManagerPermits`
für `multicall(permit…, modifyLiquidities)`; eine Wallet mit Code bekommt weiter `Permit2.approve`). Natives ETH läuft im Wallet als WETH, damit jeder Fluss eine
ERC-20-Überweisung im Beleg ist (Reste und Erträge exakt wie bei V3). `dexAdapter()` wirft bei einem unbekannten DEX,
statt still auf Aero zu fallen. Der V4-Quoter nennt keinen Preis nach dem Tausch: `UniswapV4.quote` bestimmt ihn aus
dem Grenzpreis einer zweiten Quote für 0,1 % mehr (stimmt auch, wenn der Tausch Ticks kreuzt), und die Gebühr eines
Tauschs enthält die Protokollgebühr von Uniswap, wo sie eingeschaltet ist (`swapFeePips`).

RPC der App: `PostRpcProvider` (`src/app/platform.ts`) sammelt einfache `eth_call` (nur `to`/`data`, Block
`latest`, kein `from`, `value`, `gas` oder State-Override) einige Microtasks lang (kein Timer, Hintergrundseiten
laufen verspätet; Wartezeiten des Bots laufen ab 1.11.1 über `sleep` aus `src/timers.ts`, das in der App den Timer
des Handys nimmt, `NativeBridge.timer`, und `CycleWatch.java` hält das Handy wach, solange ein Lauf vorankommt) und schickt bis zu 50 davon als ein `Multicall3.aggregate3` (`src/multicall.ts`). Ein Revert mit
Daten wird wie die Antwort der Node zum `CALL_EXCEPTION`; ein Revert ohne Daten (könnte Gas im Bündel gewesen sein)
und eine abgelehnte Bündelung gehen einzeln noch einmal; keine Antwort des Netzes lehnt alle Aufrufe des Bündels mit
diesem Fehler ab; antwortet Multicall3 nicht (leere Antwort), fragt der Provider auf der Chain nur noch einzeln. Im
Vertrag ist `msg.sender` dann Multicall3: Aufrufe, die davon abhängen (Quotes, Simulationen), haben ein `from` und
gehen einzeln. Der Rechner-Bot nutzt den `JsonRpcProvider` von ethers, der Anfragen selbst als JSON-RPC-Liste bündelt.
Damit Bündel entstehen, stellen Preise (`src/prices.ts`), Wallet, Rebalancer (Lesen der Position, Ansicht) und
Positionssuche ihre Aufrufe parallel.

Compound nach Gas (ab 1.57.0): `src/compound-timing.ts` (`compoundTarget` = √(2 · Gas · Wert), `hoursToTarget`,
`COMPOUND_AUTO_MIN_HOURS` 4). `Config.compoundAuto` (Rechner-Bot `AUTO_COMPOUND_STUNDEN=auto`, App `SlotSettings.compoundAuto`,
Patch `compoundHours: 'auto'`, `newSlot` an, `AppSettings.compoundAutoDefault`: Positionen mit dem alten Standard 24 h
einmal umgestellt). `Rebalancer.compoundDue`: mit `compoundAuto` alle 5 min ein Blick (`COMPOUND_AUTO_LOOK_MS`),
frühestens 4 h nach dem letzten Compound/Rebalance, fällig ab max(Ziel, 2 × Gas); `compoundWorth` zählt Reste und
behaltene Rewards (`rewardCarry`) mit; ohne Preise der Plan aus `compoundHours`. `BotStatus.compound.auto/targetUsd/
earnedUsd/next` für die Karte (`compoundRow`). Der Pool-Wechsler übernimmt die Einstellung. e2e-Szenario **Y**.

Wenig Gas (ab 1.57.0): `Chain.send` liest das Guthaben des Gas-Coins mit (am `readTag`). Deckt es Gaslimit ×
Gebühren-Obergrenze (2 × Grundpreis + Tip) + `value` nicht, senkt `fitFeeCap` die Obergrenze auf das, was es deckt,
solange sie mindestens `minFeeCap` (1,25 × Grundpreis + Tip) bleibt; sonst wirft `send` vor dem Signieren einen
`GasShortError` (`have`, `want`). Schlägt schon die Schätzung fehl, weil die Node sie auf Guthaben / Obergrenze
begrenzt, fragt `estimateWithLittleGas` mit `minFeeCap` und zuletzt ohne Gebühren: klappt nur das, fehlt Gas, sonst
ist es ein echter Revert. Eine Ablehnung der Node („insufficient funds for gas * price + value: … have … want …“)
wird über `gasShortOf` ebenfalls zum `GasShortError`; `sendAndWait` (`src/app/tx.ts`) senkt die Obergrenze genauso.
Im Rebalancer zählt `GasShortError` nicht als Fehler (`onGasShort`): Der Reward-Tausch wird ausgelassen
(`keepReward`, `BotState.rewardCarry`), sonst Gas aus dem Budget gekauft, sonst wartet der Vorgang
(`RebalanceState.gasShort`, `retryAt` + 5 min, eine Meldung). Vorbeugend prüft `checkGasForRest` einmal je
Rebalance, sobald das Budget im Wallet ist (Schritt `swapReward` bzw. `swap`), ob das Guthaben `GAS_REST_TXS` (9)
Transaktionen zur doppelten Gebühr deckt; die Gebühr einer Transaktion ist der gleitende Mittelwert der Belege
(`BotState.txFeeWei`, aus `recordGas`, vorher 400.000 Gas zum Grundpreis). `planGasTopUp` kauft Gas für
`GAS_TOP_UP_TXS` (30) Transaktionen, höchstens 3 % des Budgets und 25 $: WETH des Paars wird umgewandelt
(`gasUnwrap`), sonst der Token mit dem größeren Anteil im Pool des DEX gegen das WETH der Chain getauscht
(`gasSwap`, `gasRoute`, ein Pool mit weniger als 90 % des erwarteten Ertrags gilt als zu dünn) und umgewandelt.
WETH9 meldet beim Umwandeln kein Transfer-Event: gebucht wird der gesendete Betrag. Das Gas verlässt die Position
(`recordPayout`), was es kostet, bucht `recordGas`. `RebalanceState.gasTopUp` speichert den Stand vor jeder
Transaktion. Der Reward-Tausch läuft nur, wenn der Reward mindestens `REWARD_SWAP_GAS_FACTOR` (3) × das Gas von
Freigabe und Tausch wert ist (`rewardWorthSwapping`); behaltene Rewards zählen im Wert der Position und in
`walletTokens` (wie das Budget eines offenen Vorgangs), damit andere Bots sie nicht ausgeben. Der Gas-Wächter darf
auf einer Chain handeln, deren offene Vorgänge alle auf Gas warten (`Engine.chainWaitsForGas`). e2e-Szenarien **Q**
(ETH nach dem Abziehen gekürzt: USDC → WETH9 an der Adresse von Base, umgewandelt; ohne ETH: wartet, eine Meldung,
läuft nach „Jetzt weiter“) und **K** (teures Gas: AERO behalten, beim nächsten Rebalance mitgetauscht).

Sparplan auf alles, was handelt (ab 1.67.0): `src/buyable.ts` (rein) macht aus Katalog, Aktien, Funden (`StockMarket`) und Token-Liste die Auswahl
einer Chain (`buyableTokens`, `searchBuyable`), nennt die Orte eines Eintrags (`placesOf`) und den für einen neuen Plan (`planPlace`).
`src/app/buy-choice-ui.ts`: Suche im Formular (`buySearch`; nicht `openPicker`, das schlösse den Dialog), Kostenkasten (`buyCostBox`) und Hinweise
(`assetNotes`). Die Zahlen kommen aus `BotRunner.probeBuy`: `SwapRequest.probe` rechnet einen Tausch ohne Blick auf das Guthaben,
`SolanaBotWallet.probe` dasselbe auf Solana. `BotPreset.buy` öffnet das Formular mit einem Token (`savingsPlan` in `ui.ts`). `stepDca` lässt
automatische Käufe ohne Kurs oder mit unpassendem Kurs (`PRICE_DOUBT_PERCENT`) aus, ohne den Termin zu verlieren (`retryAt`).
Wege im Trader: `marketKeys` holt die V4-Pools eines Paars, die der Markt kennt (`MarketPrices.poolsOf`, DexScreener, 10 min gemerkt; Schlüssel vom
PositionManager oder über `v4KeyLookup`), `marketBetween` die Token zwischen zwei Pools, ohne Antwort des Markts die größten der Token-Liste; `SwapPlan.hook`
nennt die Kosten eines Hooks. `PriceOracle` fragt auf X Layer auch die Pools gegen xBTC, xETH und wSPYx (`HUBS`). Nachmessen, was kaufbar ist:
`notes/aktien-etf/kaufbar.ts`; auf einer Kopie der Robinhood Chain wirklich kaufen: `FORK_CHAIN=4663 FORK_DEAL=1 FORK_SWAPS=1 npm run fork:anlegen`.

Sparplan, Kurs-Order und Gas-Wächter auf Solana (ab 1.61.0): Der Ausführer (`bot-runner.ts`) rechnet mit denselben Regeln; bei
`chainId === SOLANA_RELAY_ID` kommen Token, Kurs, freies Guthaben, Tausch und Bestätigung aus `SolanaBotWallet`
(`src/app/solana-bot.ts`, über `SolanaView.botWallet`). `botSwap` gibt für beide Welten einen `BotSwap` (Zeilen und
`run`). `SolanaTrader.swap` meldet über `onSigned` Signatur, letzten gültigen Block und Beträge, `act` speichert sie in
`BotInFlight.solana`, `settleSolana` fragt nach einem Neustart den Status, sonst `getTransaction` (`SolanaRpc.landed`).
`SolanaPositions.reserved(mint)` und `working()` halten das Geld der Positionen heraus. `TokenMeta.multiplier` ist der
Faktor der xStocks (`shownAmount`, `rawAmount`). Fehler ohne Antwort (Knoten, Jupiter mit 429) sind `BotNoAnswer`, zu
wenig SOL ist `BotSkip` (`solanaStep`). Mints stehen in den Einstellungen so, wie sie sind (base58 unterscheidet Groß
und Klein), nur die Schlüssel von `labels` sind klein geschrieben. Tests: `test/solana-orders.test.ts`, im App-Test eine
Gewinnmitnahme SOL → USDC.

Nodes, die hinterherhängen (ab 1.54.0): Öffentliche RPCs verteilen Anfragen auf mehrere Nodes, die von Ink ging in
25 Anfragen einmal einen Block zurück. `RpcOptions.ownTxBlock` (Wallet, Browser, Engine: `SendLock.readTag`, der
Block der letzten eigenen Transaktion für 60 s) schaltet drei Dinge ein: Ein Bündel fragt Multicall3
`getBlockNumber()` mit und geht neu, solange die Antwort vor diesem Block liegt (aus auf Arbitrum und der Robinhood
Chain, dort ist `block.number` im Vertrag der Block von Ethereum; eine Antwort mehr als 1.000 Blöcke zurück schaltet
es ebenso ab). Eine Simulation oder Schätzung mit `from` am neuesten Block, die scheitert, wird am Block der eigenen
Transaktion geprüft (`afterOwnTx`): scheitert sie dort auch, ist es ein echter Revert, sonst fragt der Provider neu
(höchstens 6-mal, Pausen 1, 2, … 6 s), die Antwort einer Node von vorher wird nie genommen. Lesen an diesem oder
einem neueren Block wartet, solange eine Node „header not found“ meldet (`untilNodeKnows`). `revertMeaning`
(`src/chain.ts`) übersetzt bekannte Reverts (ERC-20, Permit2, Router, Position-Manager) in Worte. Test:
`test/lagging-node.test.ts`; `FORK_LAG=1 npm run fork:anlegen` schaltet einen Proxy vor den Fork, der ein Drittel der
Antworten vom Block davor gibt (mit dem Code von 1.53.0: „execution reverted: STF“ beim Tausch nach der Freigabe).

Enge Ranges (ab 1.54.0): `rangeFromPercent` (`src/math.ts`) hält den Preis mindestens `RANGE_EDGE_SHARE` (0,2) eines
Schritts von den Grenzen fern, sonst legt es die Schritte um die Mitte der gewünschten Grenzen bzw. zwei Schritte um
den Preis; `gridRangeNote` nennt die Abweichung von der gewünschten Breite. Der Rebalancer legt vor dem Anlegen
neu (`driftedToEdge`, `RebalanceState.recentres`, `MAX_RECENTRES` 2), wenn der Preis näher als ein Fünftel eines
Schritts (oder ein Zehntel der Range) an einer Grenze liegt. `CreatePlan.rangePercent` geht an den Dialog „Neue
Position“ (`wantedRange` in `ui.ts`). e2e-Szenario N (`e2e/lokaler-test.ts`).

Range-Optimierer (ab 1.55.0): `src/range-economics.ts` (`netRange`: APR × Zeit in der Range − LVR − Rebalances ×
(halber Tausch + Gas); `lvrPerVariance`, `rebalancesPerYear`, `earningApr`, `rebalanceCosts`, `bestNetRange`),
`src/app/pair-volatility.ts` (`PairVolatility`: Stundenkerzen von Hyperliquid, je Coin 1 h gemerkt, geteilt über
`Engine.pairVolatility()`). `Config.autoRange` (`RangeSetting` `{ art: 'auto' }`, `RANGE_BREITE_PROZENT=auto`): der
Rebalancer wählt im Schritt swap (`chooseAutoPercent`, `RebalanceState.autoPercent`, 0 = keine Wahl) aus
`AUTO_RANGE_WIDTHS` mit `RebalancerOptions.volatility`. Tests: `test/range-economics.test.ts` (Formel gegen eine
Simulation), e2e-Szenario O.

Pool-Wechsler (ab 1.56.0): `src/pool-switch.ts` (rein: `switchCandidate` über `betterPool` mit `minPoints`,
`switchEconomics` Mehrertrag eines Monats gegen Gas `SWITCH_GAS` und halben Tausch, `switchHeld` 24 Stunden,
`moveAmounts`), `SwitchBot`/`PoolMove` in `src/bots.ts`, `stepSwitch`/`continueMove`/`createMoved`/`retarget` in
`src/app/bot-runner.ts`. Das Auflösen merkt sich, was es ins Wallet brachte (`BotState.exited.paid`, in der Engine
`EndedPosition.paid` unter „Beendete Positionen“); der Wechsler nimmt davon höchstens, was das Wallet hält
(`moveAmounts`), legt über `Trader.poolInfo`/`planCreate`/`create` an und übernimmt die Position mit
`Engine.addPosition` und `updatePosition`. Während des Umzugs reserviert `traderReserved` die Token. Tests:
`test/pool-switch.test.ts`, drei Abläufe in `test/bot-runner.test.ts`, e2e-Szenario X (Auszahlung = Änderung des
Wallets), im App-Test ein echter Umzug Aero CL100 → CL50 auf der lokalen Chain (`ContractSettings.switchHoldSeconds`
statt eines Tages).

Über Chains (ab 1.57.0, `SwitchBot.crossChain`): `chooseSwitch` nimmt `betterPoolElsewhere` (mit `minPoints` und den
Chains aus `knownChainIds`) nur, wenn es den besten Pool der eigenen Chain um die Hälfte und `CROSS_MIN_POINTS`
übertrifft; `moveTokenPairs` ordnet die Token über `sameAssetOf` zu. `crossRoute` liest vor dem Auflösen den neuen Pool
(`Trader.poolInfo`), prüft das Gas dort und holt für beide Token ein Angebot ohne Guthaben (`BotBridge.relay.quote`);
dessen Gebühren gehen als `bridgeUsd` in `switchEconomics`. Der Umzug bekommt die Phase `bridge` (`PoolMove.bridges`,
`MoveBridge`, `back` = alter Pool): `sendMoveBridge` schickt je Durchlauf einen Token über `Bridge.prepare`/`execute`
und speichert vorher `sending` mit den Guthaben davor; `settleMoveSend` entscheidet nach einem Neustart am Guthaben der
alten Chain, `followMoveBridge` an dem der neuen (höchstens, was Relay nannte) oder an Relays Status (`refund`).
Tests: zwei in `test/pool-switch.test.ts`, drei Abläufe in `test/bot-runner.test.ts` (Umzug nach Arbitrum, Rückfall in
den alten Pool, verlorene Antwort und Erstattung).

Ein weiterer V3-artiger DEX braucht einen Eintrag in beiden Dateien, eine Prüfung der Signaturen in
`e2e/abi-snapshot.ts` und einen lokalen Test wie `e2e/uniswap-test.ts`.

Die Oberfläche (`src/app/ui.ts`) baut die Seite des Reiters neu auf, wenn sich ändert, was sie zeigt (`pageSignature`;
„Finden“ ohne Positionen, Protokoll und Uhr, sonst baute er seine vielen Karten nach jeder Abfrage neu).
`src/app/page-memory.ts` (ab 1.16.1) hält dabei fest, was nur auf der Seite steht: seitlich geschobene Leisten,
gescrollte Kästen und aufgeklappte Abschnitte je Ansicht. Liegt ein Finger auf dem Bildschirm, läuft die Seite noch
nach oder ist Text markiert, wartet ein Neuaufbau, den niemand angetippt hat (Daten aus dem Hintergrund, die Uhr);
die Antwort auf einen Tipp kommt sofort.

Wallet und App-Sperre: `src/app/wallet-home.ts` liest Guthaben und baut Überweisungen (Prüfungen, Gas, Signieren
unter der Nonce-Sperre der Chain); `src/app/trader.ts` tauscht (bester direkter Pool aller DEXe) und legt Positionen
aus dem Pool-Finder an (Verhältnis-Tausch wie beim Rebalance, Mint mit Mindestmengen, Staken), beides unter derselben
Sperre; `src/app/wallet-history.ts` hält die letzten Transaktionen der Wallet; `src/app/logos.ts` zeigt die Logos aus
`src/app/logo-data.ts`. Die Datei erzeugt `scripts/logos.mjs` aus dem npm-Paket `@web3icons/core` und einigen Logos
von github.com/trustwallet/assets (beide MIT), als data:-URLs; fehlende Logos fragt die Oberfläche als
`/logo?src=…` an, `Logos.java` holt sie nur von festen Logo-Seiten und speichert sie im Cache der App.
`src/app/aggregator.ts` (KyberSwap: Route, Build, Prüfung der Router-Daten), `src/app/relay.ts` und
`src/app/bridge.ts` / `bridge-ui.ts` (Relay: Chains, Token, Angebot mit Prüfung, Senden, Status) erreichen ihre APIs
über `Http.request` (nur die Hosts der Liste dort). `RelayClient.rawQuote` fragt mit Schlüssel `/quote/v3` (flache
Schritte, Gebühren `execution`/`platform`/`app`, `originGas`, `requestId` oben; `stepItems`, `parseFeesV3`), ohne
`/quote/v2`; lehnt Relay den Schlüssel ab (401/403), folgt dieselbe Anfrage ohne ihn an `/quote/v2`, und `keyProblem`
steht im Reiter „Bridge“. `checkKey` prüft einen Schlüssel mit leerer Anfrage: Relay sieht ihn sich vor der Anfrage an
(401 unbekannt, 403 eingeschränkt, 400 gut; gemessen am 22.12.2026 ohne und mit falschem Schlüssel, die Antworten mit
gültigem Schlüssel nur aus Relays Doku nachgebaut: `test/helpers/relay-v3.ts`). `cleanRelayKey` (`settings.ts`) erkennt
Kennungen und die gekürzte Anzeige; `src/app/tx.ts` sendet eine Transaktion und wartet auf die Quittung.
`AppLock.java` zeigt den Sperrbildschirm und fragt per `BiometricPrompt`
(Fingerabdruck, Gesicht oder PIN; Android 8 und 9: PIN-Bildschirm des Systems).

Bots (ab 1.15.0): `src/bots.ts` enthält nur Regeln ohne Netz (Typen und Prüfung der Einstellungen, Limits je Aktion
und Tag, Zeitplan, Rücksetzer-Faktor, Auslösen der Kurs-Orders, Schritt des Zins-Optimierers, Auswahl der
Merkl-Rewards, Texte), `src/merkl.ts` die Merkl-API (`/v4/users/{Adresse}/rewards`) und den Distributor (`claim`,
`getMerkleRoot`, `claimed`). `src/app/bot-runner.ts` (`BotRunner`) führt die Bots aus: nach jedem Durchlauf der
Positionen (drittes Argument von `CycleDriver`), Tausche über `Trader.prepareSwap`/`swap`, Vaults über `VaultTrader`,
das Abholen über `sendAndWait` unter der Nonce-Sperre der Chain; Kurs-Orders lesen Kurse, die höchstens 5 Sekunden alt
sind (`PriceOracle.usd(address, maxAgeMs)`). `src/app/bots-ui.ts` ist der Reiter (CSS-Klassen mit dem Präfix
`bots-`). Tests: `test/bots.test.ts`, `test/merkl.test.ts` (eine echte Antwort von Merkl als Fixture) und
`test/bot-runner.test.ts` (der Ausführer mit nachgebauter Engine, Wallet und Trader). Der App-Test spielt Sparplan,
Kurs-Orders, Zins-Optimierer, Ernte-Bot und Not-Aus gegen die lokale Chain durch, mit einem nachgebauten
Merkl-Distributor (`MockMerklDistributor` in `e2e/Mocks.sol`, dieselbe Prüfung des Beweises wie das Original).

Rewards bei Merkl (ab 1.59.0): `src/app/merkl-rewards.ts` (`MerklRewardsBook`) liest die offenen Rewards aller Chains
in einer Anfrage, zählt mit `openMerklRewards` am Distributor nach (Merkls API hinkt nach einem Abholen nach), merkt
sie sich (`merklOffen`) und holt sie ab (`prepare` prüft und simuliert, `claim` sendet). `src/app/merkl-ui.ts` ist die
Karte der Übersicht, der Tausch danach läuft über die `ZapQueue`. `claimedTokens` in `src/merkl.ts` liest aus den
Transfers der Transaktion, was ankam (Hüllen von Merkl verbrennen sich beim Abholen und zahlen den echten Token);
Ernte-Bot und Karte teilen sich diese Prüfungen. Tests: `test/merkl-rewards.test.ts`, `test/pool-finder.test.ts`, der
App-Test („Rewards bei Merkl“) und **`npm run fork:merkl`** (`FORK_CHAIN`, Standard Base): der echte Distributor auf
einer Kopie der Chain mit Wallets, die gerade Rewards offen haben.
Ab 1.16.0 spielt er auch Kauf-Limit, Stop-Loss, Trailing-Stop (Kurs per Tausch im lokalen Pool bewegt), Gas-Wächter
und den Positions-Schutz (erst Testmodus, dann Auflösen) durch. Auflösen ist im Rebalancer der Ablauf `kind: 'exit'`
(`src/state.ts`), der Schutz `GuardBot` in `src/bots.ts`; e2e-Szenario X in `e2e/lokaler-test.ts`.

Einzahlung bei Relay auf einem Fork (nach 1.63.0): **`npm run fork:relay`** (`e2e/fork-relay.ts`, `FORK_CHAIN=8453` oder
`42161`): echte Angebote von api.relay.link für USDC und WETH auf die andere Chain, Freigabe und Einzahlung der App auf dem
Fork; es geht genau der Betrag ab. Die Ankunft auf der anderen Chain ist Relays Teil und auf einem Fork nicht zu sehen.

Tausch über KyberSwap und Velora auf einem Fork (ab 1.62.0): **`npm run fork:aggregator`** (`e2e/fork-aggregator.ts`,
`FORK_CHAIN` 8453 oder 42161, `FORK_AGGREGATORS`): echte Angebote, von der App geprüft und ausgeführt (ETH → USDC →
cbBTC/WBTC → ETH). Velora nimmt gern Marktmacher, deren Preise nur für den nächsten Block gelten; auf einem Fork lehnen
sie ab, deshalb fragt der Test dort nur nach Pools (auf der echten Chain simuliert geht auch dieser Weg).

Verdienst, Sicherung, Freigaben, Tabelle, Bericht (ab 1.64.0): `src/earnings.ts` rechnet aus jedem Blick auf eine
Position (offene Gebühren, Rewards, Mengen), was dazukam; ein Rückgang der offenen Beträge gilt als abgeholt. Kein
Schritt des Bots muss etwas buchen, das gilt für jeden DEX und Solana (`Stats.earn`, Anzeige `src/app/result-ui.ts`).
`src/app/tools-ui.ts` (`ToolsView`) hat die Dialoge, dahinter `backup.ts` (Datei wie der Tresor der Web-App
verschlüsselt, `restoreBackup` lässt offene Vorgänge weg), `approvals.ts` (`scanApprovals`: `isDefinite` trennt „kein
solcher Vertrag“ von „keine Antwort“), `ledger.ts` (Kassenbuch: Warteschlange `kassenbuch-offen`, je Monat ein
Eintrag), `daily-report.ts`, `heartbeat.ts`. `src/private-rpc.ts` nennt die privaten RPCs; `platform.saveFile` und
`openFile` öffnen auf Android den Dateidialog (`Documents.java`).

Tausch beim Rebalance über einen Aggregator (ab 1.64.0): `pairRoute` in `src/rebalancer.ts` fragt den eigenen Quoter und
alle `aggregators` zugleich, `routeWorthIt` entscheidet, `swapPairWith` sendet; `RebalanceState.routeTried` sorgt für
genau einen Versuch je Tausch, danach gilt der eigene Pool. Szenario W in `e2e/lokaler-test.ts`. Was ein Tausch gegen
den Kurs davor kostete, merkt sich `BotState.swapShare` (Solana: `SolanaSlot.swapShare`) als laufendes Mittel;
`swapCostOf` in `src/range-economics.ts` rechnet damit.

HLP (ab 1.64.0): `vaultTransferAction`, `parseVaultEquities`, `parseVaultRecord` in `src/hypercore.ts`, Karte `hlpCard`
in `src/app/hypercore-ui.ts`. **`npm run check:hyperliquid`** (`e2e/hyperliquid-live.ts`) schickt jede Aktion, die die App
signieren kann, mit einem Wegwerf-Schlüssel ohne Konto an die echte Börse (sie nennt in der Absage die Adresse, die sie aus
der Signatur liest) und liest Konten, die gerade handeln, mit den Lesern der App. Die Rendite kommt aus `pnlHistory` und `accountValueHistory` (Gewinn je Schritt durch den
mittleren Wert), nicht aus Hyperliquids Feld `apr`.

Gewinn/Verlust je Position (ab 1.63.0): Die Aufzeichnung (`Stats` im gespeicherten Zustand) rechnet `src/pnl.ts` aus:
`positionResult` mit dem Wert von jetzt oder dem letzten bekannten (`asOf`), `joinStats` hängt zwei Aufzeichnungen
aneinander, `resultTotal` bildet die Summe. `SlotStatus.result` gibt es damit schon, bevor der Bot einer Position geladen
ist (`Engine.savedStats`). Welche Position eine beendete fortführt, entscheidet `succeeds` in `src/app/engine.ts`
(`continueRecords` nach jedem Durchlauf; der Pool-Wechsler setzt `SlotSettings.follows`). Solana: `record`, `result`,
`continueRecords` in `src/app/solana-positions.ts`; Geld hinein oder heraus merkt sich `flowFrom`, SOL für Gebühren und
Mieten `costs`. Anzeige: `src/app/result-ui.ts`. Tests: `test/pnl.test.ts`, `test/position-record.test.ts`,
`test/solana-pnl.test.ts`, App-Test (Neustart ohne Netz, Position außerhalb der App neu aufgestellt).

Erhöhen, Verringern, Abholen (ab 1.19.0): `Rebalancer.requestIncrease`/`requestDecrease`/`requestClaim`/
`cancelRequest` (über die gleichnamigen Methoden der Engine). Erhöhen ist ein Compound mit `added0/added1`
(`beginCompound(…, { added })`), Verringern der Ablauf `kind: 'decrease'` (unstake → withdraw mit `share` → collect →
swapReward → swap wie beim Auflösen → stake), Abholen `kind: 'claim'` mit dem neuen Schritt `claim` (`stepClaim`).
Inhalt der Mindest-Stakezeit: `waitsForStakeTime`. Gewinn/Verlust bucht Einzahlungen als negative und Auszahlungen als
positive `payout` (`recordPoolPayout`). Mit `zapTo` speichert der Bot die Auszahlung (`BotState.payout`), die Engine
reicht sie über `onPayout` an die App, und `src/app/zap.ts` (`ZapQueue`, Speicher `zapQueue`) tauscht sie über den
Trader. Tests: `test/zap.test.ts`, e2e-Szenario P in `e2e/lokaler-test.ts` (Aero gestakt und ungestakt), U5 in
`e2e/uniswap-test.ts` (auch PancakeSwap und SushiSwap) und V7 in `e2e/uniswap-v4-test.ts`.

ETF-Reiter (ab 1.16.0): `src/rwa.ts` (Typen, Gruppen, Emittenten, Suche und Sortierung, Zuordnung über die Adresse
`rwaTokenAt`), `src/rwa-data.ts` (Katalog `RWA_TOKENS` und
seit 1.20.0 `RWA_POOLS`, erzeugt mit `NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-katalog.mjs <cache-ordner>` aus
CoinGecko (Kategorien und die ganze Liste), der Fabrik von Robinhood, DexScreener (Liquidität, alle Paare je Token,
Solana), den von Hand eingetragenen Token in `scripts/weitere-token.mjs` und den Verträgen: `scripts/rwa-pools.ts` prüft jeden Pool gegen die Factory der DEXe der App bzw. über
`poolKeys` des V4-PositionManagers und `hookLeavesLiquidityAlone`, dazu misst es mit `hookFee`, was ein Hook nimmt (`RwaPool.hook`); die Körbe der Index-Token liest
`scripts/rwa-koerbe.mjs` (`totalAssets()` der Reserve-Folios, `getComponents()` der Sets von Index Coop; allein: `NODE_USE_ENV_PROXY=1 npx tsx scripts/rwa-koerbe.mjs`, eine Minute) und nimmt sie nur, wenn die Teile
zusammen so viel wert sind, wie der Token kostet. CoinGecko braucht Pausen und drosselt stark, ein Lauf ohne Cache dauerte
am 17.12.2026 gut eine Stunde), `src/app/catalog-pools.ts` (die Pools aus `RWA_POOLS`, `HOOK_POOLS` und `RWA_SOLANA_POOLS`
mit den Zahlen von DexScreener, solange das eigene Verzeichnis fehlt; `dexscreenerPools`, `dexscreenerPoolUrls`,
`parseDexscreenerPools` in `src/pool-sources.ts`, APR aus Volumen × Gebühr / TVL; Aero und up. kommen mit ihren Rewards aus
der Quelle „Chain“), `src/app/stock-market.ts` (Kurse, siehe nächster Absatz) und `src/app/rwa-ui.ts`
(`EtfView`; die Pools mit Ertrag kommen über `PoolFinder.poolsWith` und `earningPools` in `src/pools.ts`; „Pools nach APR“ aus
`src/etf-pools.ts`). Ab 1.66.3 dazu `RWA_SOLANA_POOLS` (`scripts/solana-pools.ts`: Pools der Token auf Orca, Raydium und Meteora,
`transferBps` = Transfergebühr je Seite) und `HOOK_POOLS` (`src/hook-pool-data.ts`, unten). Tests: `test/etf-pools.test.ts`,
`test/rwa.test.ts` und `test/catalog-pools.test.ts` mit echten Antworten von DexScreener (`test/fixtures/dexscreener-pairs.json`).

Aktien im selben Reiter (ab 1.66.0): `src/stock-tokens.ts` (`stockTokens`: ein Eintrag je Emittent und Firma, aus der
Token-Liste und `src/solana-list-data.ts`; `stockTokenAt`, `solanaStock`, `stockName`), `src/app/stock-market.ts`
(`StockMarket`: Kurse von allem, was der Reiter zeigt, von DexScreener, Jupiter und für X Layer GeckoTerminal, die mit dem meisten
Geld zuerst; was nicht antwortet, fragt sie nach einer Minute allein noch einmal. Das Geld in allen Pools zusammen kommt aus dem
eigenen Verzeichnis: `PoolListing.counted`, `withCounted` in `src/rwa.ts`. Einmal am Tag sucht sie neue Token von Coinbase und, solange
das Verzeichnis fehlt, erste Pools der Fonds ohne Pool (`askQuiet`)), `src/screener.ts` (welcher Pool zählt: `poolSide`, `bestPools`; `tokens/v1` nennt je Token nur einen Pool,
oft nicht den besten: zweifelhafte und solche mit weniger als der Hälfte der bekannten Liquidität fragt die App mit
`token-pairs/v1` einzeln nach; `withReserves` liest auf Base, was die Pools wirklich halten; `appDex` und
`OWN_DEXES_CHAINS`, bis 2.3.1 `DIRECT_ONLY_CHAINS`: wo nur Pools der eigenen DEXe zählen) und `src/coinbase-tokens.ts` (Adresse aus Coinbases Vertrag und der
laufenden Nummer, `newestCoinbaseNumber` liest die höchste an der Chain). Dieselben Regeln gelten in den Skripten
(`scripts/dexscreener.mjs`, `scripts/coinbase-tokens.mjs`, `scripts/robinhood-tokens.mjs`). Nur neue Token von Coinbase und
Robinhood nachtragen, ohne CoinGecko (Minuten statt einer Stunde; die Token-Liste liest dabei auch die Liquidität neu):
`NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs --nur-neue <cache-ordner>`, danach dasselbe mit
`scripts/rwa-katalog.mjs`; dabei `COINBASE_LAST_NUMBER` erhöhen. Die Liste für Solana schreibt
`NODE_USE_ENV_PROXY=1 node scripts/solana-liste.mjs <cache-ordner>`. Tests: `test/stock-tokens.test.ts`,
`test/stock-market.test.ts`, `test/screener.test.ts`, `test/coinbase-tokens.test.ts`, Block „Aktien“ im App-Test.

Token-Liste des Swaps (ab 1.17.0): `src/token-list.ts` (`listedTokens`, `listedToken`, `searchListed`) und
`src/token-list-data.ts`, erzeugt mit `NODE_USE_ENV_PROXY=1 npx tsx scripts/token-liste.mjs <cache-ordner>` aus CoinGecko
(Coins, Kategorien, Adressen, Logos), DexScreener (Liquidität, `scripts/dexscreener.mjs`, etwa 300 Abfragen in der
Minute) und den Verträgen (Nachkommastellen über Multicall3, wo die Umgebung ein RPC hat; sonst liest die App sie).
Token der letzten Liste, die CoinGecko nicht mehr nennt, bleiben, solange ihre Pools tief genug sind. Der Weg über einen
Zwischen-Token ist `bestTwoStep` im Trader (`SwapPlan.next`).

Der Browser der App (`BrowserPane.java`) ist eine zweite WebView nur für die Seiten der DEXe (aero.xyz, app.uniswap.org,
pancake.xyz, www.sushi.com, QuickSwap, Camelot, Pharaoh, Blackhole, Thena, up., Ramses) und DefiLlama. Vor jeder Seite setzt
sie `src/inpage/provider.ts` ein, einen EIP-1193-Provider, der sich auch per EIP-6963 als „Conan Money“
(mit dem Logo) meldet. Dessen Anfragen gehen über einen `WebMessageListener` (nur für `https://aero.xyz` mit Subdomains und
`https://app.uniswap.org`, `https://pancake.xyz`, `https://pancakeswap.finance`, `https://www.sushi.com` und den übrigen)
an die Bot-WebView, wo `src/app/browser-wallet.ts` sie beantwortet: Lesen geht unverändert an die RPC der
gewählten Chain, Transaktionen und Signaturen erst nach dem Dialog, den der Java-Teil als eigenes
Android-Fenster zeigt. Gesendet wird unter derselben Nonce-Sperre je Chain wie beim Bot.

`test/aero-abi-snapshot.json` enthält die Funktionssignaturen aus den kompilierten Aero-Verträgen und den
veröffentlichten Uniswap-V3-Artefakten (npm-Pakete `@uniswap/v3-core`, `v3-periphery`, `swap-router-contracts`);
`test/abi.test.ts` prüft, dass der Bot genau diese aufruft. Neu erzeugen (nach `e2e/vorbereiten.sh`):
`npx tsx e2e/abi-snapshot.ts`.

**Test gegen die echten Aero-Verträge** (lokal, ohne echtes Geld): `e2e/vorbereiten.sh` lädt die
Aero-CL-Verträge ([dromos-labs/metadex-slipstream-public](https://github.com/dromos-labs/metadex-slipstream-public),
Stand des Starts) und kompiliert sie mit [Foundry](https://getfoundry.sh). `npm run e2e` startet dann eine
lokale Chain mit Pool, Gauge, Gauge-Tape, Position-Manager, Router und Quoter und spielt durch:

- gestakte Position läuft nach oben aus dem Bereich: Entstaken, Abziehen, Tauschen, Neuanlegen, Staken
  über das echte Startkommando, inklusive Warten auf die Mindest-Stakezeit;
- ungestakte Position läuft nach unten aus dem Bereich, der Bot „stürzt“ zweimal mitten im Rebalance ab
  (vor dem Senden und direkt nach dem Swap) und macht danach korrekt weiter;
- eine signierte Transaktion geht verloren, der Bot erkennt das, prüft nach einer Minute noch einmal
  (eine nachhinkende Node könnte sie sonst fälschlich als verloren melden) und sendet den Schritt dann neu;
- `npm run status` zeigt den Plan, ohne etwas zu senden;
- Auto-Compound einer ungestakten Position: Gebühren einsammeln, tauschen, in dieselbe Position einzahlen;
- die Position wird mitten im Rebalance von Hand aufgelöst, der Bot bricht ab, ohne etwas anzufassen;
- die Position wird mitten im Compound an eine andere Wallet geschickt bzw. auf der Website geschlossen: der
  Bot bricht ab und zahlt nichts in die fremde Position ein, die eingesammelten Gebühren bleiben als Rest;
- die alte Position wird nach dem Abziehen geschlossen, während der Bot „abgestürzt“ ist: nach dem Neustart
  legt er die neue Position trotzdem fertig an.

Geprüft wird jeweils auch, dass fremdes Guthaben im Wallet unangetastet bleibt und die Reste stimmen.

**Test gegen Uniswap V3** (`npm run e2e:uniswap`, nach `e2e/vorbereiten.sh`): Die lokale Chain bekommt die
veröffentlichten, kompilierten Uniswap-V3-Verträge (Factory, NonfungiblePositionManager, SwapRouter02, QuoterV2;
derselbe Bytecode wie auf den echten Chains). Durchgespielt werden ein Rebalance über das echte Startkommando mit
`DEX=uniswap-v3` (gleiche Gebührenstufe, Ticks auf deren Raster, Rest unter 1 %), ein Compound und die
Statusabfrage, die die Position über `POOL_ADRESSE` findet.

**Test gegen PancakeSwap V3** (`npm run e2e:pancake`): dieselben Szenarien mit `DEX=pancake-v3`. `e2e/vorbereiten.sh`
holt dafür den Quelltext von [pancake-v3-contracts](https://github.com/pancakeswap/pancake-v3-contracts) (fester
Commit) und kompiliert PoolDeployer, Factory, NonfungiblePositionManager, SwapRouter und QuoterV2 mit solc 0.7.6
(`e2e/pancake-kompilieren.mjs`, prüft den Init-Code-Hash der Pools gegen den der echten Chains).

**Test der CAKE-Farm** (`npm run e2e:pancake-farm-fork`, ab 1.31.0): Fork der BNB Chain (Port 8556, `FORK_URL`
ändert das RPC) mit dem echten MasterChef V3 und dem echten USDT/WBNB-Pool 0,05 %. Prüft die Selektoren von
`src/masterchef.ts` gegen den Code des MasterChefs, bringt eine enge Position in die Farm, lässt die Uhr eine Stunde
laufen, schiebt den Preis heraus und lässt das Startkommando rebalancen (aus der Farm mit den CAKE, Tausch, neue
Position wieder in der Farm), dann ein Compound in der Farm. Die bekannten Testschlüssel haben auf echten Chains eine
EIP-7702-Delegation an einen „Sweeper“, der ein empfangenes NFT weiterschickt: Der Test setzt den Code der
Test-Wallets mit `anvil_setCode` auf leer. Das gilt für jeden Fork-Test, der ein NFT an eine Test-Wallet schickt.

**Test von Fables** (`npm run e2e:fables-fork`, ab 1.34.0): Fork der Robinhood Chain (Port 8559, `FORK_URL` ändert
das RPC) mit den echten Hooks, Pools, der Registry und dem Stream; Token holt der Test per Impersonation vom
PoolManager. (1) USDG/cbBTC mit einem Hook des neuen Baus: „Position anlegen“ des Traders (300 USDG ±3 %, gestakt),
großer Tausch aus der Range, Rebalance über das Startkommando mit Tausch, Nachlegen und Staken, Beobachten-Lauf;
(2) USDG/GLD mit einem Hook des ersten Baus: ungestakt, Compound der Gebühren (`claimFees`, dann Einzahlen in dieselbe
Range), Rebalance mit Staken, dann im Prozess Abholen, Verringern um 50 % und Erhöhen um 100 USDG; (3) FABLES-Claim
einer echten Wallet aus der Beweis-Datei, Betrag wie von der App gerechnet; (4, ab 1.41.0, allein mit
`FABLES_TEIL=eth`) Pools mit nativem ETH: ETH/USDG (alter Hook) aus USDG angelegt, Compound der Gebühren in ETH,
Rebalance mit Staken, Verringern um 50 % und Erhöhen um 100 USDG; ETH/PONS (neuer Hook) aus ETH angelegt und
rebalanced. Nach jedem Teil hat sich das ETH der Wallet genau um das Gas ihrer Transaktionen geändert (alles ETH des
Pools exakt umgewandelt), WETH und der andere Token um den gebuchten Rest.

**Test von Nest** (`npm run e2e:nest-fork`, ab 1.36.0): Fork von HyperEVM (Port 8561, `FORK_URL` ändert das RPC)
mit den echten Verträgen und Pools von Nest. Der Test ersetzt den Unterzeichner des `GaugeRewarder` (Speicherplatz
0x100) durch einen eigenen Schlüssel und spielt den Server von Nest nach (Unterschriften wie der echte, Meldungen
gezählt). Eine Position im Pool WHYPE/USDC, ein großer Verkauf aus der Range, dann ein Rebalance mit 1.000 NEST
(abgeholt, getauscht, neu angelegt; Meldungen für Abholen, Abziehen und Anlegen), die Karte mit den offenen NEST, ein
Compound mit 500 NEST und „Abholen“ von 200 NEST ins Wallet. „Position anlegen“ prüft `FORK_CHAIN=999
FORK_DEXES=nest-cl npm run fork:anlegen` (300 USDC ±5 %, Meldung an den Server).

**Test von Alandale** (`npm run e2e:alandale-fork`, ab 1.40.0): Fork der Robinhood Chain (Port 8563) mit den echten
Verträgen und Pools von Alandale, gebaut wie der Test von Nest: eigener Unterzeichner im `GaugeRewarder`
(Speicherplatz 0x100), nachgespielter Server (`/api/claim?address=`), eine Position im Pool WETH/USDG, Rebalance mit
1.000 LUTE, Compound mit 500 LUTE, „Abholen“ von 200 LUTE; geprüft wird auch, dass die App dem Server nichts meldet.
„Position anlegen“: `FORK_CHAIN=4663 FORK_DEXES=alandale FORK_DEAL=1 npm run fork:anlegen` (300 USDG ±5 %).

**Test gegen SushiSwap V3** (`npm run e2e:sushi`): dieselben Szenarien mit `DEX=sushi-v3`, mit den Uniswap-Verträgen
und dem ersten V3-SwapRouter aus `@uniswap/v3-periphery` (wie SushiSwap ihn auf den echten Chains nutzt).

**Test gegen Uniswap V4** (`npm run e2e:uniswap-v4`): `e2e/vorbereiten.sh` holt die veröffentlichten, kompilierten
Verträge aus den npm-Paketen `@uniswap/v4-core` 1.0.2, `v4-periphery` 1.0.3 und `universal-router` 2.0.0
(`e2e/uniswap-v4-artefakte.mjs`, nur die nötigen Dateien): PoolManager, PositionManager, StateView, V4Quoter,
UniversalRouter, WETH9 und Permit2 (dessen Laufzeit-Code an der echten Adresse). Durchgespielt werden: V1 Rebalance
einer ETH/USDC-Position mit nativem ETH über das echte Startkommando (`DEX=uniswap-v4`; Gas-ETH unberührt, Freigaben
begrenzt), V2 Compound, V3 ein reiner Token-Pool, V4 Statusabfrage und die Meldung ohne `POSITION_ID`, V5 die App:
Tauschen ETH↔USDC direkt im V4-Pool und „Im Bot anlegen“ (Trader). Seit 1.42.0 prüft er an den Events von Permit2,
dass Bot und App nur signierte Permits nutzen (keine `Permit2.approve`-Transaktion).

**Test gegen Algebra** (`npm run e2e:algebra`, ab 1.66.3, Port 8557): die kompilierten Verträge aus den npm-Paketen
`@cryptoalgebra/core` 2.0.0 und `periphery` 1.0.0 (Algebra 1.0, wie QuickSwap) sowie `integral-core` 1.2.10 und
`integral-periphery` 1.2.5 (Integral, wie Blackhole und Thena); `e2e/algebra-artefakte.mjs` holt sie aus den Paketen und setzt
den Code-Hash des Pools in Factory und Position-Manager ein (der veröffentlichte passt nicht zum veröffentlichten Pool). A1 und A2
vergleichen `PoolBooks.growth` mit dem, was eine echte Position verdient hat, auch nach einem Tausch weit weg vom Preis.

**Test auf einer Kopie von Base** (`npm run e2e:uniswap-v4-fork`, braucht Internet): anvil kopiert den Stand von Base
(`E2E_FORK_URL`, Standard `https://mainnet.base.org`), der Bot arbeitet mit den echten V4-Verträgen aus
`src/dexes.ts` im echten ETH/USDC-Pool (0,05 %): eine Position knapp über dem Preis wird abgezogen, zur Hälfte
getauscht und neu angelegt. Alles bleibt lokal. Standard: Wallet ohne Code, Permit2-Freigaben als Signatur; mit
`FORK_7702=1` behält der Testschlüssel seine EIP-7702-Delegation der echten Chain, dann Freigabe-Transaktionen.

**Test mit Farming auf einer Kopie von Avalanche, BNB Chain bzw. HyperEVM** (`npm run e2e:integral-fork`, `FORK_CHAIN=43114`
für Blackhole, `56` für Thena, `999` für KittenSwap, `1` für Supernova auf Ethereum): Eine Position kommt in die echte Farm, verdient eine Stunde, ein
Verkauf schiebt den Preis aus der Range; der Bot holt sie aus der Farm, tauscht die Rewards, legt neu an und bringt sie
wieder in die Farm. Danach ein Compound in der Farm (bei KittenSwap nach 12 Stunden, sonst lägen die KITTEN unter der
Staubgrenze des Bots). Auf HyperEVM schicken die Test-Wallets höchstens 2,5 Mio. Gas (kleine Blöcke).

**Test von Hybra auf einer Kopie von HyperEVM** (`npm run e2e:hybra-fork`, Port 8562): Eine Position im echten Pool
WHYPE/USDC CL50 wird gestakt wie in der App, die Suche findet sie als die der Wallet, nach einer Stunde zahlt der
GaugeManager die HYBR aus (80 % der rHYBR); ein Verkauf schiebt den Preis aus der Range, der Bot holt die Position aus
dem Gauge (mit den HYBR), tauscht sie, legt neu an und staked wieder. Danach die APR-Zeile und ein Compound nach 12
Stunden.

**Test der App** (`npm run test:app`, braucht zusätzlich Playwright mit Chromium): Die gebaute Oberfläche
läuft in Chromium, der Java-Teil wird durch einen Platzhalter ersetzt, die Chain ist dieselbe lokale wie oben.
Durchgespielt werden Einrichtung mit falschem Schlüssel und mit Seed-Phrase (Konto 3), Position hinzufügen
mit APR live, Range-Dialog mit APR je Range und eigener Eingabe, Modus „Automatisch“, ein automatischer
Rebalance mit Staken, ein Compound mit AERO-Tausch, Netzwerke einstellen, Neustart der App und „Wallet
entfernen“. Dazu der Browser: Er spielt aero.xyz nach (Wallet per EIP-6963 finden, verbinden, Chain
wechseln, unbekannte Chain und `eth_sign` abgelehnt, Anfragen fremder Seiten abgewiesen), gibt Token frei
und legt über den echten Position-Manager eine Position an. Die erste wird im Dialog abgelehnt und
nicht gesendet, die zweite bestätigt. Danach muss die Position von selbst in der App stehen und nach dem
Schließen des Browsers der Dialog „Neue Position“ kommen. Anschließend wird sie im Browser gestakt
(Freigabe für den Gauge, Einzahlen), und die App muss sie als gestakt zeigen und weiter verwalten. Eine
weitere Position legt ein Hilfsvertrag an und stakt sie im selben Schritt für die Wallet (wie „Deposit“ auf
aero.xyz); auch sie muss von selbst in die App kommen. Beim Neustart muss die App eine solche Position, die
sie verpasst hat, aus dem Protokoll nachholen. Danach wird je eine Position auf der Chain geschlossen, geleert und an
eine andere Wallet geschickt: Die App muss sie als „Nicht mehr da“ zeigen und nach der Bestätigung von selbst
entfernen, mit Benachrichtigung, die übrigen bleiben. Und ohne Bot muss die offene App alle 15 Sekunden neu lesen, im
Hintergrund gar nicht und beim Öffnen sofort. Außerdem: der Titel der Benachrichtigung nach dem
Rebalance („✅ Rebalanced · …“), die Reiter mit Zurück-Taste, der Pool-Finder (Gruppen, Suche, „Bot-fähig“
für Aero und Uniswap V3, nicht für altes Aerodrome), die Wallet (Guthaben, QR-Code, Senden von USDC und ETH mit
Prüfungen und Fingerabdruck/PIN; abgelehnt wird nichts gesendet), Tauschen von USDC gegen WETH im Pool mit dem besten
Kurs, die immer sichtbaren Rewards, der Hinweis auf einen besseren Pool (zweiter WETH/USDC-Pool mit CL50) mit
„Dort anlegen“ (nur USDC eingesetzt, Tausch ins Verhältnis, Anlegen, Staken, danach im Bot), „Im Bot anlegen“ im
Pool-Finder, die Auswahl „Hervorgehoben“, Favoriten und APR über 30 Tage im Pool-Finder, die Bridge mit einem
nachgespielten Relay (Angebot geprüft, Freigabe genau des Betrags, Einzahlung gesendet, Status „Angekommen“), der
Ausweg ohne Antwort von KyberSwap (direkt im Pool), der Verlauf der Wallet und PancakeSwap unter „DEXe“, die Sicherheits-Einstellungen, der Hinweis bei ausgeschalteten
Benachrichtigungen, die Test-Benachrichtigung und die Update-Karte („Nach Updates suchen“, Neuerungen, Download). Screenshots landen im
Ordner aus `SCREENSHOTS`.

Factory-Registry, Voter und Voting-Rewards stammen aus anderen Aero-Repositories und sind im Test durch
einfache Platzhalter (`e2e/Mocks.sol`) ersetzt, ebenso das Pool-Tape, dessen Quelltext nicht öffentlich ist.

Verwendete Verträge (auf allen Aero-Chains gleich, laut `deployment-addresses/cl-*.json` im Aero-Repository):

| Vertrag | Adresse |
|---|---|
| Position-Manager (NFT „AERO-CL“) | `0x4857DB576eE0e45F10525eC59527BfD10beeC60b` |
| Swap-Router | `0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418` |
| Metaquoter | `0x1dDfeC5058180C207F55BB77D95AcDd0d8227868` |

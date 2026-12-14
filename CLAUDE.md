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

## IN ARBEIT (Übergabe 14.12.2026, Session voll): Bridge, Uniswap V4, weitere DEXe, Wallet-Logos

Aufträge des Nutzers (noch offen, alle in die nächste Version 1.7.0):
1. „Uniswap v4 und weitere DEXe müssen verfügbar sein“
2. „relay.link als Bridge als extra Reiter in der App, damit Bridgen einfach über die App geht“
3. „In der Wallet sollen die richtigen Logos implementiert werden“ (Token-Logos statt Buchstaben-Avatar in
   `walletCard`/`.token-avatar`; Logos z. B. aus Relay `/chains` → `featuredTokens[].metadata.logoURI`, aber CSP
   `img-src 'self' data:` erlaubt keine fremden URLs: Logos als kleine WebP-Dateien in `src/assets/tokens/` bündeln
   (dataurl-Loader) für ETH, WETH, USDC, USDT, cbBTC, AERO, DAI, EURC …; sonst Buchstabe wie bisher)

Schon gemacht (Commit „WIP“ auf dem Branch, nicht auf main, kompiliert mit tsc, Java nicht gebaut):
- `Http.request` + `NativeBridge.httpRequest(id, method, url, body, headersJson, timeoutMs)` (GET/POST, nur https,
  Header-Prüfung); TS: `RequestFn`/`fetchRequest` in `src/http.ts`, `AppPlatform.request` in `src/app/device.ts`.
  Im App-Test fehlt `httpRequest` in `fakeNative` noch (dort Relay-Antworten nachbauen).

**Relay (Ergebnisse der Recherche, docs.relay.link/llms.txt ist erreichbar):**
- `GET https://api.relay.link/chains`: ohne Schlüssel. Alle App-Chains dabei (Base, Ethereum, Arbitrum, OP, Ink,
  Robinhood 4663, Arc 5042). `protocol.v2.depository` überall `0x4cd00e387622c35bddb9b4c962c136462338bc31`,
  `protocol.v2.chainId` Namen wie "base"/"arbitrum", `contracts` (auch verschachtelt `v3`, teils leere Strings).
- `POST /quote` (alt) geht OHNE Schlüssel, aber seit 11.12.2026 gedrosselt, ab 9.1.2027 stärker, **abgeschaltet
  23.02.2027**. `POST /quote/v3` braucht `x-api-key` (Schlüssel gehört NICHT ins Repo; Plan: Nutzer trägt eigenen
  kostenlosen Schlüssel von dashboard.relay.link in der App ein, gespeichert lokal wie der Telegram-Token).
  v3-Body zusätzlich `includeProtocolData: true`; v3-Steps flach (`step.data`), alt `step.items[].data`.
- Body: `{user, originChainId, destinationChainId, originCurrency, destinationCurrency, amount, tradeType:
  'EXACT_INPUT'}` (nativ = 0x000…0). Antwort: ETH → ein Step `deposit` an Depository, `depositNative(address
  depositor, bytes32 id)` = 0x49290c1c, value = amount. USDC → Step `approve` (Token, Spender = Depository) +
  `depositErc20(address,address,uint256,bytes32)` = 0xe8017952. `details.currencyOut.amount/minimumAmount`,
  `details.timeEstimate` (s), `details.totalImpact.usd`, `protocol.v2.orderId` (= letzte bytes32 des Deposits),
  `protocol.v2.orderData.output.payments[0].{recipient,currency,minimumAmount}`.
- Prüfen vor dem Signieren (geplant): jede Tx chainId = Start-Chain, from = Wallet; nur approve an Spender aus
  Relays Verträgen und Deposit an die Depository aus `/chains` (nicht aus dem Angebot); depositor = Wallet, Betrag
  und Token wie angefragt, id = orderId; Empfänger = eigene Adresse; Signatur-Steps ablehnen → relay.link im Browser.
- Status: `GET /intents/status/v3?requestId=` ohne Schlüssel; final nur `success` und `refund` (`failure` weiter
  abfragen). relay.link selbst antwortet curl mit 429 (Cloudflare), im Browser geht es.
- Reiter „Bridge“ (7. Reiter, Tabbar prüfen): Formular Von/Nach/Token/Betrag/Max → Angebot → Bestätigung mit
  Fingerabdruck → Txs nacheinander (Allowance vorher prüfen) → Status-Liste (Speicher-Schlüssel z. B. `bridges`).
  Dazu Knopf „relay.link öffnen“: `relay.link` in `BrowserPane.ORIGINS`/`isWalletSite` und `isWalletOrigin`
  (`browser-wallet.ts`) aufnehmen; dort Depository-Aufrufe lesbar beschreiben.

**Uniswap V4 (Plan, Quellen per npm: @uniswap/v4-periphery 1.0.3, v4-core, universal-router; github raw = 403):**
- Adressen (developers.uniswap.org/docs/protocols/v4/deployments), on-chain noch prüfen (POSM.poolManager(),
  permit2()): Base PM 0x498581ff718922c3f8e6a244956af099b2652b2b, POSM 0x7c5f5a4bbd8fd63184577525326123b519429bdc,
  StateView 0xa3c0c9b65bad0b08107aa264b0f3db444b867a71, Quoter 0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47,
  UR 0x6ff5693b99212da76ad316178a184ab56d299b43; Ethereum PM 0x000000000004444c5dc75cB358380D2e3dE08A90, POSM
  0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e, StateView 0x7ffe42c4a5deea5b0fec41c94c136cf115597227, Quoter
  0x99bd42B2B22e531f283b7F8a86dFf631EB16A9D1, UR 0x66a9893cc07d91d95644aedd05d03f95e1dba8af; Arbitrum PM
  0x360e68faccca8ca495c1b759fd9eee466db9fb32, POSM 0xd88f38f930b7952f2db2432cb002e7abbf3dd869, StateView
  0x76fd297e2d437cd7f76d50f01afe6160f86e9990, Quoter 0x8928074CA1b241D8Ec02815881c1Af11E8bC5219, UR
  0xa51afafe0263b40edaef0df8781ea9aa03e381a3; OP PM 0x9a13f98cb987694c9f086b1f5eb990eea8264ec3, POSM
  0x3c3ea4b57a46241e54610e5f022e5c45859a1017, StateView 0xc18a3169788f4f75a170290584eca6395c75ecdb, Quoter
  0xd673F731EDFe5AaF1bDa7FD43D13Bbb5150B87Ca, UR 0x851116d9223fabed8e56c0e6b8ad0c31d98b3507; Ink PM
  0x360e68…, POSM 0x1b35d13a2e2528f192637f14b05f0dc0e7deb566, StateView 0x76fd29…, Quoter 0x892807…, UR
  0x112908dac86e20e7241b0927479ea3bf935d1fa0. Permit2 überall 0x000000000022D473030F116dDEE9F6B43aC78BA3.
- POSM `modifyLiquidities(bytes unlockData, uint256 deadline)`, unlockData = abi.encode(bytes actions, bytes[]
  params). Actions: INCREASE 0x00, DECREASE 0x01, MINT 0x02 (Liquidität statt Beträge! + amount0Max/1Max), BURN
  0x03, SETTLE 0x0b, SETTLE_PAIR 0x0d, TAKE 0x0e, TAKE_PAIR 0x11, CLOSE_CURRENCY 0x12, SWEEP 0x14, WRAP 0x15,
  UNWRAP 0x16; Konstanten OPEN_DELTA 0, CONTRACT_BALANCE 1<<255, MSG_SENDER address(1), ADDRESS_THIS address(2).
  Decrease sammelt Gebühren mit (Collect = Decrease mit 0). Increase: CLOSE_CURRENCY statt SETTLE_PAIR (Gebühren
  können Delta positiv machen). POSM ist NICHT enumerable (Positionen nur per Nummer/Browser-Erkennung).
- Nur Pools ohne Hook (hooks = 0x0). Natives ETH: im Wallet als WETH führen, damit alle Flüsse Transfer-Logs sind
  (Abziehen: TAKE nativ an ADDRESS_THIS → WRAP(CONTRACT_BALANCE) → SWEEP(WETH, MSG_SENDER); Einzahlen: SETTLE(WETH,
  Betrag, payerIsUser) → TAKE(WETH, ADDRESS_THIS) → UNWRAP → MINT → SETTLE(nativ, OPEN_DELTA, false) → Rest WRAP+
  SWEEP). Gegenpartei in `netTokenFlow` = PoolManager und POSM statt Pool-Adresse. Swap über Universal Router
  (V4_SWAP), Freigaben über Permit2 (token.approve(Permit2) + Permit2.approve(token, UR/POSM, amount, expiration)).
- V4Quoter liefert keinen Preis danach: √P1 = (amountOut/amountInNetto)/√P0 (zeroForOne) bzw. (amountInNetto/
  amountOut)/√P0 (oneForZero), amountInNetto = amountIn·(1−fee).
- Bot-Kern: ~56 Stellen in `src/rebalancer.ts` nutzen NPM/Pool/Factory direkt (positions, decreaseLiquidity,
  collect, increaseLiquidity, getPool, slot0, readPosition, poolMeta, readPool, findPosition, planSwap/quote,
  complete(): netTokenFlow mit rb.pool). Plan: Schnittstelle „Positions-Backend“ (V3-artig vs. V4) einziehen; V3-Pfad
  muss sich identisch verhalten (e2e A–I, S, T, U1–U3). Test für V4 gegen Fork: `anvil --fork-url
  https://mainnet.base.org` (erreichbar).
- **Weitere DEXe zuerst (einfach, V3-Forks über `src/dex-adapter.ts`):** PancakeSwap V3 (Router SmartRouter mit
  multicall(deadline), slot0 mit uint32 feeProtocol), SushiSwap V3 (alter SwapRouter mit deadline im Struct →
  eigener swapData). Adressen je Chain on-chain prüfen (npm.factory() == router.factory()).

## Stand und offene Punkte (14.12.2026, Version 1.6.0)

Veröffentlicht ist **1.6.0** (versionCode 16): neue Optik der ganzen App (Wunsch des Nutzers: „Optik stark
überarbeiten, teilweise unübersichtlich“). Bot-Kern und Engine unverändert.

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

1. **1.6.0 am Handy bestätigen:** neue Optik (Rückmeldung des Nutzers einholen, was noch unübersichtlich ist),
   App-Icon und Startbildschirm mit Conan, Name „Conan Money“; dazu aus 1.4.0: App-Sperre (Fingerabdruck), Wallet-Karte mit echten Guthaben auf Base, Senden
   eines kleinen Betrags, Pool-Finder mit echten Daten. `Yields.java` und `AppLock.java` sind nur im Build und mit
   Platzhaltern geprüft, nicht auf einem echten Gerät.
2. **Uniswap an einer echten Position prüfen** (zum Beispiel kleine Position auf Base). Lokal mit dem echten
   Uniswap-Bytecode getestet, aber nicht mit Mainnet-Liquidität. Das Preisorakel nutzt Aero-Pools (für den
   Dollarwert), getauscht wird nur im Uniswap-Pool.
3. **„Die App soll wie meine neue Wallet-App werden“:** Die Grundfunktionen sind da. Screenshots der Wallet-App
   des Nutzers fehlen weiter; damit Aussehen und fehlende Funktionen angleichen (zum Beispiel Token-Liste mit
   Logos, Verlauf der Überweisungen, Swap in der Wallet, weitere Chains).
4. **Play Protect:** Wenn der Nutzer ein Konto in der Android Developer Console anlegt, Paketname
   `de.aerobot.rebalancer` und das Zertifikat (SHA-256 unten) registrieren lassen.
5. **Pool-Finder ausbauen:** aus dem Finder direkt eine Position im Bot anlegen (heute öffnet er nur die Seite
   des DEX), Hinweis auf einen besseren Pool für dieselben Token, weitere DEXe (PancakeSwap V3 und Velodrome
   ließen sich über `src/dex-adapter.ts` ergänzen).

## Umgebung einrichten (Cloud-Sandbox)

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
        repos.maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }
        repos.maven { url 'https://repo1.maven.org/maven2/' }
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
- `src/app/ui.ts`: Oberfläche mit 6 Reitern: Übersicht, Aero, DEXe, Pools, Verlauf, Optionen. Dazu `icons.ts`
  (SVG-Symbole), `log-text.ts` (Protokolltext) und `web/style.css` (Design-System).
- `src/app/settings.ts`: Einstellungen. **Slot-Objekte nicht ersetzen**, die Engine hält Referenzen darauf.
- `src/app/device.ts`: Brücke zum Java-Teil, Antworten über `window.__aeroHttp`.
- `src/pools.ts` und `src/app/pool-finder.ts`: Filter, Klassifizierung und Ranking des Pool-Finders.
- `src/dexes.ts` und `src/dex-adapter.ts`: DEXe (Aero, Uniswap V3), ihre Verträge je Chain und die Unterschiede.
  Slots mit `dex` (Id `pos-<dex>-<chain>-<nr>`, Aero ohne dex wie bisher).
- `src/app/wallet-home.ts`: Guthaben, Senden (Prüfungen, Gas, Signieren unter `engine.sendLock`).
- `src/app/browser-wallet.ts` und `src/inpage/provider.ts`: Wallet im eingebauten Browser (EIP-1193/6963).
- `android/app/src/main/java/de/aerobot/rebalancer/`:
  - NativeBridge, Http, Yields (DefiLlama), AppLock (Sperre, Fingerabdruck/PIN),
  - Updater, KeyVault, BotService,
  - BrowserPane, EngineHost, Storage, Notifications.
- `e2e/lokaler-test.ts`: Szenarien gegen echte Aero-Verträge auf anvil. Dazu gehören S (Stake-Schalter) und T (enge Stable-Range, fremder Trade zwischen Swap und Mint → Nachlegen, Rest ohne Rebalance eingezahlt).
- `e2e/uniswap-test.ts`: Uniswap V3 auf anvil (U1 Rebalance über das Startkommando, U2 Compound, U3 Status).
- `e2e/app-test.ts`: die App in Playwright mit `fakeNative` (dort auch `lockStatus`, `setLock`, `authenticate`).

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
- **Der Nutzer arbeitet am Handy.** Screenshots aus `dist/screenshots` zuschneiden und schicken.

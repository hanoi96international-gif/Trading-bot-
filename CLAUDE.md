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

## Stand und offene Punkte (14.12.2026, 1.7.0 in Arbeit, veröffentlicht ist 1.6.0)

**1.7.0 ist NICHT veröffentlicht** (Session-Limit). Der Code liegt auf dem Branch `claude/busy-mayer-5ci8vi`,
`main` ist noch 1.6.0 (versionCode 16, `build.gradle` unverändert). Inhalt: die offenen Punkte 3 und 5 aus 1.6.0
(Wallet ausbauen, Pool-Finder ausbauen) und der Wunsch des Nutzers „Die Rewards müssen immer direkt ins Auge
stechen und nicht zusammengeklappt“.

**Nächste Schritte für 1.7.0:**

1. App-Test reparieren: `npm run test:app` bricht im neuen Abschnitt „Tauschen, besserer Pool, Position aus dem
   Pool-Finder“ ab (`e2e/app-test.ts`, etwa Zeile 1386): `getByLabel('Zu').selectOption({ label: 'USDC' })` findet
   die Option nicht, nachdem „Von“ auf ETH gestellt wurde. Ursache noch unklar: `fillTargets()` in
   `swapDialog()` (`src/app/ui.ts`) prüfen (wird es beim `change` von „Von“ ausgeführt? Stehen die lokalen Token
   in `this.balances.tokens`?). Zum Untersuchen: Anfang von `app-test.ts` bis zur Netzwerk-Einrichtung kopieren,
   Position hinzufügen, Tauschen-Dialog öffnen und die Optionen ausgeben. Alles davor im App-Test ist grün
   (inkl. „Rewards immer sichtbar“). Die Schritte danach (Tausch, Hinweis, „Dort anlegen“, „Im Bot anlegen“,
   DEXe) sind noch nie gelaufen.
2. Danach: `npm test` (zuletzt 103 grün), `tsc` (grün), `npm run e2e` (Aero, in dieser Session nicht gelaufen),
   `e2e:uniswap` und `e2e:pancake` (grün), `build:web`, `test:app`, Screenshots 18–23 zuschneiden und dem Nutzer
   schicken, `versionCode 17` / `versionName '1.7.0'`, `assembleRelease lintRelease`, `node scripts/release.mjs
   "…"`, Zertifikat prüfen, Branch und main pushen. README ist für 1.7.0 schon geschrieben.
3. Kurz bei „Nicht erreichbar: Base“ im Screenshot `8-uebersicht` nachsehen (Guthaben einmal nicht lesbar,
   beim nächsten Lesen ging es; vermutlich vorübergehend, der Wallet-Test war grün).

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
  `test/pools.test.ts` (`betterPool`), App-Test-Szenarien im neuen Abschnitt (noch nicht grün, siehe oben).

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

1. **1.7.0 fertigstellen (siehe oben), dann am Handy bestätigen:** Rewards-Anzeige (sticht sie ins Auge?), Tauschen eines kleinen Betrags auf Base,
   „Im Bot anlegen“ mit einem kleinen Betrag, Verlauf der Wallet; dazu weiter offen aus 1.4.0–1.6.0: neue Optik
   (Rückmeldung, was noch unübersichtlich ist), App-Icon und Startbildschirm, App-Sperre (Fingerabdruck),
   Wallet-Karte mit echten Guthaben, Senden, Pool-Finder mit echten Daten. `Yields.java` und `AppLock.java` sind nur
   im Build und mit Platzhaltern geprüft, nicht auf einem echten Gerät.
2. **Uniswap und PancakeSwap an einer echten Position prüfen** (zum Beispiel kleine Position auf Base). Lokal mit
   dem echten Bytecode getestet (Uniswap: veröffentlichte Artefakte; PancakeSwap: aus dem Quelltext mit passendem
   Init-Code-Hash), aber nicht mit Mainnet-Liquidität. Das Preisorakel nutzt Aero-Pools (für den Dollarwert); auf
   Ethereum und Arbitrum gibt es keine Aero-Pools, dort fehlen Dollarwerte (Tauschen geht trotzdem, WETH über
   `knownWeth`).
3. **„Die App soll wie meine neue Wallet-App werden“:** Token-Zeichen, Verlauf, Tauschen sind da. Screenshots der
   Wallet-App des Nutzers fehlen weiter; damit Aussehen angleichen. Noch nicht: echte Token-Logos (Bilder aus dem
   Netz will die Oberfläche nicht laden, CSP `connect-src 'none'`), Tausch über mehrere Pools (nur direkte Pools),
   Verlauf eingehender Überweisungen (bräuchte einen Indexer), weitere Chains (BNB Chain usw.).
4. **Play Protect:** Wenn der Nutzer ein Konto in der Android Developer Console anlegt, Paketname
   `de.aerobot.rebalancer` und das Zertifikat (SHA-256 unten) registrieren lassen.
5. **Pool-Finder:** Hinweis auf einen besseren Pool zeigt nur Pools derselben Chain; über Chains hinweg vergleichen
   wäre möglich, bräuchte aber eine Brücke. PancakeSwap auf Robinhood Chain (4663) hat laut SDK Verträge, der
   QuoterV2 dort ist nicht bekannt, deshalb fehlt die Chain.

## Umgebung einrichten (Cloud-Sandbox)

Hinweis: Für die Session wurde eine eigene Umgebung „Trading-bot-“ angelegt (erlaubt zusätzlich dl.google.com für
das Android-SDK, mainnet.base.org, ethereum-rpc.publicnode.com, arb1.arbitrum.io, yields.llama.fi). Node-`fetch`
braucht in der Sandbox `NODE_USE_ENV_PROXY=1`. `e2e/vorbereiten.sh` holt jetzt auch PancakeSwap (Quelltext,
kompiliert mit solc 0.7.6 über `e2e/pancake-kompilieren.mjs`).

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

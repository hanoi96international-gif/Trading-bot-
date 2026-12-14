# Hinweise für Claude-Sessions (Übergabe)

Diese Datei hält fest, was eine neue Session über das Projekt wissen muss. Sie enthält bewusst keine
persönlichen Daten: Das Repo ist öffentlich. Bei jeder Übergabe den Abschnitt „Stand und offene Punkte“
aktualisieren.

## Projekt und Zusammenarbeit

- „Aero-Bot“ ist eine Android-App und ein Rechner-Bot. Er verwaltet Liquiditätspositionen auf aero.xyz (Aerodrome Slipstream CL auf Base und den anderen Aero-Chains):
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

## Stand und offene Punkte (14.12.2026, Version 1.3.0)

Veröffentlicht ist **1.3.0** (versionCode 13). Vor dem Release waren alle Tests grün:

- `npm test`: 81
- `tsc`
- `npm run e2e`: Szenarien A–I, S, T
- `npm run test:app`
- `assembleRelease` und `lintRelease`

Neu in 1.3.0:

- **Nachlegen:** Was nach dem Mint bzw. Increase nicht ins Verhältnis passt (≥ 1 %), wird getauscht und in dieselbe Position nachgezahlt, höchstens 4 Runden.
- **Rest im Wallet:** Ab 3 % des Werts wird er von selbst eingezahlt. Ein Fehlversuch wird erst nach 1 h wiederholt.
- **Schalter „Erträge“:** AERO-Rewards (staken) oder Gebühren (entstaken).
- **Wert mit Aufteilung:** In der Position, Rest im Wallet, offene Erträge.
- **Pool-Finder** mit DefiLlama-Daten: lädt beim Start, beim Zurückkehren (wenn älter als 5 min) und über den Knopf „Aktualisieren“.
- **Fehler behoben:** Positions-Einstellungen gingen nach einer globalen Änderung verloren.

Offen, in dieser Reihenfolge:

1. **1.3.0 an einer echten Position bestätigen.** Bei sehr engen Ranges (Stablecoin-Paar, ±0,03 %) blieb vor 1.3.0 ein großer Rest im Wallet.
   - Nach dem Update soll der Bot den Rest von selbst einzahlen.
   - Der Nutzer schickt dazu einen Screenshot der Positionskarte.
   - Falls der Rest nicht eingezahlt wird, im Protokoll und im Code nachsehen: `compoundDue`, `leftoversDue`, `compoundWorth`, `afterDeposit`, `topUpDue` in `src/rebalancer.ts`.
   - Beachten: Der Bot zählt nur seinen **eigenen** Rest (`state.leftover0/1`), fremdes Guthaben fasst er nicht an.
2. **Pool-Finder an echten Daten prüfen.** `yields.llama.fi` war aus der Sandbox nicht erreichbar. `Yields.java` ist nur mit Beispieldaten aus dem App-Test geprüft. Bei Fehlern kommen Feldnamen, Format, Größe oder der Timeout (90 s) in Frage.
3. **Mehrere DEXe, zuerst Uniswap.** Der Kern ist heute Aero-spezifisch: Slipstream-NonfungiblePositionManager, Pools über tickSpacing, CLGauge, Aero-Router und -Quoter.
   - Vorschlag: eine DEX-Adapter-Schnittstelle mit
     - Position-Manager und Factory (Pool-Schlüssel fee **oder** tickSpacing),
     - Router und Quoter,
     - optional Gauge,
     - Chains.
   - Danach `isAeroPool` in `src/pools.ts` zu „Bot-fähig je DEX“ erweitern.
4. **„Die App soll wie meine neue Wallet-App werden“:** Screenshots der Wallet-App sind erbeten, aber noch nicht da. Danach sinnvolle Funktionen vorschlagen.
5. **Pool-Finder ausbauen**, zum Beispiel aus dem Finder direkt eine Position anlegen (für Aero über den eingebauten Browser) oder auf einen besseren Pool für dieselben Token hinweisen.

## Umgebung einrichten (Cloud-Sandbox)

In der Sandbox sind vorhanden:

- Node 20+, JDK 17
- Gradle unter `/opt/gradle-8.14.3/bin/gradle`
- Playwright mit Chromium

`repo.maven.apache.org` kann dort mit 429 antworten, deshalb gibt es das Init-Skript unten.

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
        repos.maven { url 'https://repo1.maven.org/maven2/' }
    }
}
EOF

# Foundry (anvil, forge) und solc 0.7.6 für die lokalen Tests
mkdir -p $S/tools && cd $S/tools
curl -sSfL -o foundry.tgz https://github.com/foundry-rs/foundry/releases/download/stable/foundry_stable_linux_amd64.tar.gz && tar xzf foundry.tgz
curl -sSfL -o solc-0.7.6 https://github.com/ethereum/solidity/releases/download/v0.7.6/solc-static-linux && chmod +x solc-0.7.6
cd <repo> && PATH=$S/tools:$PATH SOLC=$S/tools/solc-0.7.6 bash e2e/vorbereiten.sh   # Aero-CL-Verträge holen und kompilieren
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
- `src/app/ui.ts`: Oberfläche mit 5 Reitern: Übersicht, Positionen, Pools, Verlauf, Einstellungen.
- `src/app/settings.ts`: Einstellungen. **Slot-Objekte nicht ersetzen**, die Engine hält Referenzen darauf.
- `src/app/device.ts`: Brücke zum Java-Teil, Antworten über `window.__aeroHttp`.
- `src/pools.ts` und `src/app/pool-finder.ts`: Filter, Klassifizierung und Ranking des Pool-Finders.
- `src/app/browser-wallet.ts` und `src/inpage/provider.ts`: Wallet im eingebauten Browser (EIP-1193/6963).
- `android/app/src/main/java/de/aerobot/rebalancer/`:
  - NativeBridge, Http, Yields (DefiLlama),
  - Updater, KeyVault, BotService,
  - BrowserPane, EngineHost, Storage, Notifications.
- `e2e/lokaler-test.ts`: Szenarien gegen echte Aero-Verträge auf anvil. Dazu gehören S (Stake-Schalter) und T (enge Stable-Range, fremder Trade zwischen Swap und Mint → Nachlegen, Rest ohne Rebalance eingezahlt).
- `e2e/app-test.ts`: die App in Playwright mit `fakeNative`.

## Stolpersteine

- **Kein `increaseStakedLiquidity` beim Aero CLGauge.** Für eine gestakte Position braucht es den Ablauf: entstaken → increase → staken. Beim Entstaken in der Mindest-Stakezeit verfallen Rewards, deshalb wird vorher gewartet.
- **Nachlegen darf keine zweite Position minten.** `complete('swap')` geht bei `topUps !== undefined` zu `increase`. In `stepMint` gibt es zusätzlich einen Schutz.
- **Eigene CSS-Klassen für neue Listen im App-Test** (zum Beispiel `.best-pool`), sonst zählen Selektoren falsch.
- **Nur `gh api` (REST) funktioniert.** GraphQL, `gh pr` und `gh issue` gehen nicht.
- **Der Nutzer arbeitet am Handy.** Screenshots aus `dist/screenshots` zuschneiden und schicken.

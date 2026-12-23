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

## Stand und offene Punkte (23.12.2026, released ist 1.66.2)

### Übergabe (23.12.2026 nachmittags, siebenundzwanzigster Stand): hier anfangen

**Stand:** 1.66.2 (versionCode 96) ist auf `main`. Angefangen ist nichts.

**Die To-do-Liste ist `notes/offene-punkte.md`.** Sie gilt statt aller älteren Listen in `notes/verlauf.md`.

**Letzte Aufträge** (Branch `claude/peaceful-darwin-288356`), erledigt mit 1.66.2:
- „APR je Range … Überall nachrechnen. Die Werte müssen stimmen!“: auf allen Chains und DEXen gegen die Bücher der Pools gerechnet
  und berichtigt, Ergebnisse und was offen blieb in `notes/apr-pruefung/README.md`.
- Foto „Wert muss in Dollar angezeigt werden wie sonst“ (Uniswap V4 auf Ink).

**Als Nächstes:**
1. Das Wichtigste liegt beim Nutzer (Teil 1 bis 3 der Liste): Prüfung am Handy, Fotos. Meldet er einen Fehler, geht der vor
   allem anderen.
2. Ab dem 24.12.2026 prüfbar: Auf Chains ohne alten Stand gilt am Tag nach dem ersten Ansehen der gemerkte Zähler (Teil 4, Punkt 5).
3. **Kamino auf Solana:** Frage vom 22.12.2026, Empfehlung nicht bauen, der Nutzer hat nicht geantwortet: nicht bauen, bis er
   es verlangt (`notes/kamino/README.md`).

**Nicht fragen:** nach dem Relay-Schlüssel für die Cloud-Umgebung (der Nutzer hat das Formular abgelehnt).
**Nicht wieder vorschlagen:** eine längere oder automatische Wartezeit vor dem Rebalance („Nein daran Nix ändern“).

**Release-Weg, der sich bewährt hat (1.57.0 bis 1.66.2):** Code committen, `git worktree add --detach <ordner> <commit>`,
dort `node_modules` und die Artefakte aus `e2e/` als Symlinks (`.soldeps`, `metadex-slipstream-public`,
`pancake-artefakte`, `pancake-v3-contracts`, `uniswap-v4-artefakte`, `solana-artefakte`), `android/local.properties` und
`android/keystore.properties` als Kopie. Dann `npm run build:web`, `test:app` (eigener `E2E_PORT`, knapp 12 min),
`test:web`, Gradle mit `-Xlint:all --rerun-tasks`, `scripts/release.mjs`, Zertifikat, Commit mit genannten Pfaden (nicht
die Symlinks), Vorfahren-Prüfung, Push auf Branch und `main`. Während ein App-Test läuft, in dessen Ordner kein
`build:web`, auch nicht über Gradle (das baut die Seite selbst neu). Ketten-Tests und App-Test laufen gut nebeneinander.

**Umgebung:** „Trading-bot-“ (`env_013qUU7gmuiNfVY6Vp3pkHne`, 23.12.2026). Frei sind neben Paketquellen und GitHub die Knoten der
Chains, DefiLlama, Relay, KyberSwap (auch earn-service), Hyperliquid und seit dem 23.12.2026 solana-rpc.publicnode.com,
lite-api.jup.ag, api.orca.so, api-v3.raydium.io, api.geckoterminal.com, api.dexscreener.com, api.merkl.xyz,
rpc-gel.inkonchain.com, rpc.xlayer.tech, rpc.mantle.xyz und rpc.mainnet.arc.io. Das Setup-Skript lief (Werkzeuge in
`/opt/conan-tools`, `npm ci`, `android/local.properties`, e2e-Artefakte). `e2e:solana` braucht in der Sandbox
`NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost`. Der Klon ist gekürzt: Die Zählung fehlender Commits je Branch stimmt darin
nicht, dann nach dem Datum der Branches sehen (`git for-each-ref --sort=-committerdate`).
Der **Keystore** liegt nur im Scratchpad dieser Session; eine neue Session braucht ihn für ein Release wieder vom Nutzer.

### 1.66.2 (released 23.12.2026, Branch `claude/peaceful-darwin-288356`, versionCode 96): „APR je Range“ aus den Büchern

Bedienung in der README („Neu in 1.66.2“ beim Pool-Finder und beim Wert der Position), Aufbau dort unter „Für Entwickler“ („Bücher
der Pools“). Messungen: `notes/apr-pruefung/README.md`. Was nicht im Code steht:
- **Eine Tick-Grenze ist keine feste Marke:** Wird ein Tick aufgegeben und neu belegt, zählt der Pool dort von vorn. Drei Fassungen
  der Rechnung waren deshalb falsch, zwei fielen erst an echten Verträgen auf (`e2e/buecher-pruefung.ts`, U6 und V9). Änderungen
  an `src/pool-books.ts` immer mit `e2e:uniswap` und `e2e:uniswap-v4` prüfen, danach live mit `grenzen-probe.ts`.
- **anvil** behält nur einige hundert alte Stände: Im Test sind die Blöcke 6 min lang, `PoolBooks` sieht jeden als 20.
- **Dollarpreise** (`src/prices.ts`, `src/market-price.ts`): Der tiefste Pool zählt, nicht der erste; unter 250.000 $ Tiefe und bei
  Nebentoken fragt die App zusätzlich DexScreener. Liquidität bei einem unsinnigen Preis kostet nichts und sieht tief aus.
- **Farmen von Algebra (Blackhole):** Die Liquidität des Vortags sagt den nächsten Tag schlechter voraus als der Augenblick
  (`farm-vorhersage.ts`): nicht umbauen.
- **Kein `.at(-1)` in App-Code:** `build:web` bricht dann ab und lässt `dist/web` ohne `index.html` zurück; der App-Test scheitert
  danach am ersten Bild.
- **`e2e/solana-meteora-test.ts`** rechnet mit den heutigen Konten der echten Pools: Ein Anteil am aktiven Bin kann etwas mehr wert sein, als
  eingezahlt wurde (deshalb die Grenze aus dem Bin selbst).
- **Ungeklärt:** Ein App-Test von vier brach ab, weil der Pool-Finder über 3 min „Chain lädt …“ zeigte (sonst 0,2 s; gegen den lokalen Knoten,
  ohne Last). In drei Läufen mit Mitschrift kam es nicht wieder. `until` nennt jetzt beim Abbruch die offenen Anfragen: dort zuerst
  hinsehen.
- **Tests:** `npm test` 740, `tsc`, `npm run test:app` 113 ✔ (3 von 4 Läufen, siehe oben), `npm run test:web` 14 ✔, `npm run e2e` 80 ✔,
  `e2e:solana` alle vier Teile, `e2e:uniswap`/`pancake`/`sushi` mit U6, `e2e:uniswap-v4` mit V8 und V9; aus einer sauberen
  `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert,
  Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.66.1 (released 23.12.2026, Branch `claude/peaceful-darwin-288356`, versionCode 95): die APR nachgeprüft

Bedienung in der README („Neu in 1.66.1“ beim Pool-Finder), Aufbau dort unter „Für Entwickler“ („Nachgeprüfte Zahlen“).
Alle Messungen, Tabellen und Skripte: `notes/apr-pruefung/`. Was nicht im Code steht:
- **Weniger Geld im Pool als gezählt hat zwei Ursachen:** abgezogen (Solana) oder von DefiLlama falsch gezählt (Uniswap V3 auf
  Avalanche, HyperSwap). Erst der Handel von jetzt (DexScreener) trennt sie. Die erste Fassung der Regel hielt gesunde Pools für
  leer; `regel-probe.ts` rechnet jede Änderung über die gemessenen 3.406 Pools.
- **Pharaoh und Ramses:** DefiLlamas Rewards und Gebühren sind dort falsch. Antwortet die Chain nicht, fehlen diese Pools lieber
  (der Kopf des Finders nennt die Chain).
- **Uniswap V4:** Der Bestand eines Pools steht in keinem Guthaben, die App nimmt DexScreeners TVL. Aus den Ticks nachgerechnet
  stimmt es (16 Pools, höchstens 4 % daneben), KyberSwaps TVL nicht (`v4-bestand.ts`).
- **Der freie Zugang zu Jupiter** lehnt viele Abfragen hintereinander ab. Dann zählen die Kurse von vorher und auf Solana
  DexScreeners TVL.
- **App-Test:** Der Pool-Finder liest von selbst alle paar Minuten: Abrufe dort nie auf eine genaue Zahl prüfen. TVL und Rewards
  der nachgespielten Liste müssen zu den Pools der lokalen Chain passen, sonst zählen deren Zahlen.
- **Nebenbei gefunden:** In den Suchfeldern von Pools, Vaults und ETF ging ein Tipp auf einen Knopf verloren, wenn er binnen 250 ms
  nach der letzten Taste kam: `change` feuert zwischen Drücken und Loslassen, und die Seite zeichnete sich ganz neu. Beim
  Verlassen eines Felds deshalb nie `render(true)`, nur die Liste.
- **App-Test, zwei falsche Wartebedingungen:** „Zap out“ hielt die AERO-Rewards aus dem Gauge für den Tausch, und „geleerter Pool am
  Ende der Liste“ prüfte die noch gefilterte Liste (dort ist er immer der letzte). Nach `fill('')` erst auf die ganze Liste
  warten.
- **App-Test, Pool-Wechsler:** Die Pools der lokalen Chain gleicht niemand an. Seit 1.66.1 lehnt der Pool-Wechsler einen Pool neben
  dem Markt ab und schaut erst nach 30 min wieder: vor jedem Umzug im Test also `moveTo(await tick(), 50)`, danach „Jetzt prüfen“.
- **Tests (alle grün):** `npm test` 727, `tsc`, `npm run test:app` 113 ✔, `npm run test:web` 15 ✔, `npm run e2e` 80 ✔,
  `e2e:solana` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 18 ✔, `e2e:uniswap-v4` 24 ✔; aus einer sauberen `git worktree`:
  `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat
  geprüft. Nicht am Gerät, nicht mit echtem Geld.

### Ältere Versionen und Übergaben

Alles bis 1.66.0 (Inhalt, Messungen, Befunde an der Chain, Prüfungen, alte Übergaben und To-do-Listen) steht unverändert in
**`notes/verlauf.md`**. Die Datei ist groß: nicht ganz lesen, sondern darin suchen (`grep -n "1.36.0" notes/verlauf.md`, ein
DEX- oder Bot-Name, ein Fehlertext), bevor du etwas an einem Teil änderst, der dort beschrieben ist, oder etwas neu
misst. Verweise unten wie „siehe 1.9.0“ meinen Abschnitte dort.

### Releases und Branches

- Released wird auf `main`. **Vor jedem Release und vor jedem Push auf main** prüfen, ob main weitergelaufen ist und ob ein
  anderer Branch Commits hat, die hier fehlen (parallele Sessions haben schon dieselbe Versionsnummer gebaut):
  `git fetch origin; for b in $(git branch -r | grep -v HEAD); do n=$(git rev-list --count HEAD..$b); [ "$n" -gt 0 ] && echo
  "$b $n"; done`.
- Bekannt und **bewusst nicht** übernommen (alte Zwischenstände, Inhalt später anders released):
  `claude/festive-ramanujan-5i6cty` (3 Commits), `claude/hopeful-euler-lexxz8` (1), `claude/lucid-hawking-861ivi` (1),
  `wip-mehrere-chains` (1). `fables-daten` ist der Daten-Spiegel für die Web-App (`fables-spiegel.yml`), kein Code.

## Umgebung einrichten (Cloud-Sandbox)

Hinweis: Für die Session gibt es eine eigene, persönliche Umgebung „Trading-bot-“ (am 15.12.2026 neu angelegt, die
alte gab es nicht mehr). Sie erlaubt zusätzlich zu den Paket-Registries und GitHub (auch raw.githubusercontent.com):
dl.google.com (Android-SDK), yields.llama.fi, earn-service.kyberswap.com, aggregator-api.kyberswap.com, api.merkl.xyz,
api.geckoterminal.com, api.paraswap.io, api.gopluslabs.io, mainnet.base.org und icons.llamao.fi. **Nicht** darin
(bei Bedarf mit der Umgebungs-Freigabe ergänzen): die übrigen RPCs für Forks (publicnode für Ethereum/BSC/Polygon/
Avalanche/Arbitrum, api.avax.network, mainnet.optimism.io, mainnet.unichain.org, rpc.mainnet.chain.robinhood.com),
api.llama.fi, api.relay.link, blackhole.xyz, thena.fi und weitere Logo-Seiten (token-icons.llamao.fi, assets.smold.app,
coin-images.coingecko.com, assets.relay.link). Node-`fetch` braucht in der Sandbox
`NODE_USE_ENV_PROXY=1` (gegen anvil zusätzlich `NO_PROXY=127.0.0.1,localhost`). Ein Base-Fork ging zuletzt nur mit
`anvil --fork-url https://mainnet.base.org` (publicnode verlangt für ältere Blöcke inzwischen einen Token: „Archive
requests require a personal token“; früher war es umgekehrt, mainnet.base.org meldete einmal „block not found“).
tsx-Skripte, die `src/` importieren, müssen im Repo liegen (aus dem Scratchpad: TransformError), danach löschen.
`e2e/vorbereiten.sh` holt auch PancakeSwap (Quelltext, kompiliert mit solc 0.7.6 über `e2e/pancake-kompilieren.mjs`)
und die Uniswap-V4-Artefakte (`npm pack` von v4-core, v4-periphery, universal-router; `e2e/uniswap-v4-artefakte.mjs`
schreibt `e2e/uniswap-v4-artefakte/`, gitignored).

**Setup-Skript der Umgebung (an der heutigen Umgebung gespeichert am 22.12.2026, an einer früheren am 16.12.2026):** Es läuft, wenn ein Container frisch gebaut
wird, und legt Android-SDK, Gradle 8.14.9, Foundry, solc 0.7.6 und die Init-Skripte `maven-mirror.gradle` und
`xlint.gradle` nach **`/opt/conan-tools`**. Ist der Checkout `Trading-bot-` da, folgen `npm ci`,
`android/local.properties` und `e2e/vorbereiten.sh`; scheitert dieser Teil, startet die Session trotzdem (Meldung
„Vorbereitung fehlgeschlagen“). In einer neuen Session also `S=/opt/conan-tools` statt des Scratchpads.
- Von Hand in der Session vom 16.12. geprüft (aus `/home/user`, danach 245 Tests grün).
- Beim Start der Session für 1.19.0 lief es (Werkzeuge, `npm ci`, `local.properties`, e2e-Artefakte waren da). Fehlt
  `/opt/conan-tools` trotzdem einmal, die Schritte unten mit `S=/opt/conan-tools` ausführen (etwa 5 min).
- Eine frühere Übergabe meldete schon einmal ein gespeichertes Skript; an der Umgebung stand damals aber keins.

Der Keystore kommt weiter vom Nutzer.

In der Sandbox sind vorhanden:

- Node 20+, JDK 17
- Gradle unter `/opt/gradle-8.14.3/bin/gradle`
- Playwright mit Chromium

`repo.maven.apache.org` und auch `repo1.maven.org` können dort mit 429 antworten, deshalb gibt es das Init-Skript
unten (zuerst Googles Spiegel von Maven Central, repo1 als letzter Ausweg; mit repo1 vor `google()` scheiterte der
Build für 1.13.0 einmal an `androidx.annotation:annotation-experimental`).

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
# Reihenfolge: Googles Spiegel zuerst, dann google() (androidx), repo1 nur als letzter Ausweg. Steht repo1 vor
# google(), bricht Gradle bei einem 429 von repo1 für androidx-Artefakte ab, statt google() zu fragen.
cat > $S/maven-mirror.gradle <<'EOF'
settingsEvaluated { settings ->
    [settings.pluginManagement.repositories, settings.dependencyResolutionManagement.repositories].each { repos ->
        repos.removeIf { it instanceof MavenArtifactRepository && it.url.toString().contains('repo.maven.apache.org') }
        def mirror = repos.maven { url 'https://maven-central.storage-download.googleapis.com/maven2/' }
        repos.remove(mirror); repos.addFirst(mirror)
        repos.maven { url 'https://repo1.maven.org/maven2/' }
    }
}
EOF

# Optional: alle Java-Compiler-Warnungen zeigen (Gradle-Init-Skript, nur im Scratchpad)
cat > $S/xlint.gradle <<'EOF'
allprojects {
    tasks.withType(JavaCompile).configureEach { options.compilerArgs += ['-Xlint:all'] }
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
PATH=$S/tools:$PATH npm run e2e:uniswap-v4   # Uniswap V4 mit echten Artefakten (V1–V5, Port 8551)
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run e2e:uniswap-v4-fork   # Base-Fork, Port 8552
FORK_CHAIN=8453 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run fork:anlegen  # Fork: Anlegen je DEX (8453, 56, 137, 43114, 4663, 130)
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run fork:vaults   # Base-Fork: Vaults
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run e2e:pharaoh-fork   # Avalanche-Fork: Pharaoh mit PHAR (Port 8554)
FORK_CHAIN=43114|56 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run e2e:integral-fork   # Blackhole bzw. Thena mit Farm (Port 8555)
PATH=$S/tools:$PATH npm run test:app   # App in Chromium, Java-Teil durch fakeNative ersetzt, Screenshots in dist/screenshots
cd android && $S/gradle-8.14.9/bin/gradle --no-daemon -q -I $S/maven-mirror.gradle assembleRelease lintRelease
# Warnungen: android/app/build/reports/lint-results-release.xml muss ohne <issue sein (Stand: 0); javac-Warnungen
# zusätzlich mit -I $S/xlint.gradle --rerun-tasks (Stand: 0)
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
- `src/app/ui.ts`: Oberfläche mit 8 Reitern: Übersicht, Positionen (alle DEXe), DEXe (Kacheln, mit Aero), Pools,
  Swap (Tauschen | Bridge), Bots, Verlauf, Optionen. Dazu `icons.ts`
  (SVG-Symbole), `log-text.ts` (Protokolltext) und `web/style.css` (Design-System).
  - `render()` baut `<main>` neu, wenn sich `pageSignature` ändert (je Reiter eigene Daten, siehe 1.16.1).
  - `page-memory.ts` (`PageMemory`) rettet Scrollstand und offene `<details>` über das Neuzeichnen und hält
    Neuzeichnungen zurück, solange der Nutzer die Seite berührt (`busy()`).
- `src/app/settings.ts`: Einstellungen. **Slot-Objekte nicht ersetzen**, die Engine hält Referenzen darauf.
- `src/app/device.ts`: Brücke zum Java-Teil, Antworten über `window.__aeroHttp`.
- `src/pools.ts` und `src/app/pool-finder.ts`: Filter, Klassifizierung und Ranking des Pool-Finders;
  `src/pool-sources.ts`: KyberSwap Earn, Merkl, GeckoTerminal und `mergePools`; `src/app/token-safety.ts` (GoPlus).
- `src/dexes.ts` und `src/dex-adapter.ts`: DEXe (Aero, Uniswap V3 und V4, PancakeSwap V3, SushiSwap V3, QuickSwap V3
  und Camelot V3 auf Algebra, Pharaoh V3 auf Ramses V3, Blackhole CLMM und Thena Integral auf Algebra Integral),
  ihre Verträge je Chain und die Unterschiede. `farmingDex(dex)` = Eternal Farming (Blackhole, Thena). `BOT_DEX_IDS` =
  was der Bot verwalten kann, `isV3Style(dex)` = Pool-Vertrag und V3-Router, `onePoolPerPair(dex)` = Algebra,
  `keyedByTickSpacing(dex)` = Aero und Pharaoh, `factoryOf(adapter, …)` = Factory eines Position-Managers/Routers,
  `adapter.positionRewards` = Rewards ohne Staken (Pharaoh). Pools und Factory **nur über
  `adapter.poolOf`/`adapter.pool`** lesen (Algebra hat `poolByPair` und `globalState`). Slots mit `dex` (Id
  `pos-<dex>-<chain>-<nr>`, Aero ohne dex wie bisher).
- `src/algebra-farming.ts`: Eternal Farming von Algebra Integral (aktive Farm eines Pools, Key, offene Rewards,
  Raten, Calldata für Farming-Center und Position-Manager). „Gestaked“ heißt dort „in der Farm“, das NFT bleibt im
  Wallet.
- `src/pool-books.ts`: was ein Pool über den letzten Tag weiß (`PoolBooks`, `BookMemory`), für „APR je Range“; `src/market-price.ts`:
  Marktkurs von DexScreener als Kontrolle für `src/prices.ts` (`PriceOracle`).
- `src/gauge-rewards.ts`: AERO einer gestakten Position ohne die Strafe der Mindest-Stakezeit (`grossRewards`) und
  die Regel, ob Warten bis zum Ende der Frist lohnt (`penaltyWaitPaysOff`).
- `src/uniswap-v4.ts`: alles Uniswap-V4-Eigene (PoolKey, Mathe, Calldata für PositionManager und UniversalRouter,
  Lesen über StateView, Permit2, Positionssuche über Transfer-Logs).
- `src/app/wallet-home.ts`: Guthaben, Preise (`oracle`), Senden (Prüfungen, Gas, Signieren unter `engine.sendLock`).
- `src/vaults.ts`, `src/app/vault-ui.ts`, `vault-trader.ts`, `my-vaults.ts`, `pool-details.ts`: Vault-Finder, ERC-4626
  Einzahlen/Abheben, „Meine Vaults“, Links zu Pool/Vault-Seiten (DefiLlama poolsEnriched).
- `src/app/trader.ts` (Tauschen über den besten Weg, Anlegen), `aggregator.ts` (KyberSwap, Schnittstelle
  `SwapAggregator`), `velora.ts` (Velora/ParaSwap), `relay.ts`/`bridge.ts`/`bridge-ui.ts`
  (Bridge), `tx.ts` (`sendAndWait`), `logos.ts`/`logo-data.ts` (Logos), `wallet-history.ts` (Verlauf).
- `src/bots.ts` (Regeln der Bots, ohne Netz), `src/merkl.ts` (Merkl-API und Distributor), `src/app/bot-runner.ts`
  (`BotRunner`: führt die Bots nach jedem Durchlauf aus), `src/app/bots-ui.ts` (Reiter Bots, CSS-Präfix `bots-`).
- `src/app/browser-wallet.ts` und `src/inpage/provider.ts`: Wallet im eingebauten Browser (EIP-1193/6963).
- `src/app/web-platform.ts`, `web-vault.ts`, `web-main.ts`, `web/pwa/`: Web-App für iPhone und iPad (spielt den
  Java-Teil im Browser, Tresor mit Passwort/Passkey, Service Worker). Gebaut nach `dist/pwa`, released nach `docs/`
  (GitHub Pages). Test `npm run test:web` (`e2e/web-app-test.ts`, Port 8590, virtueller Passkey mit PRF).
- `android/app/src/main/java/de/aerobot/rebalancer/`:
  - NativeBridge, Http (RPC, Telegram, `request` für Relay/KyberSwap), Yields (DefiLlama), Logos (Logo-Dienst),
    AppLock (Sperre, Fingerabdruck/PIN),
  - Updater, KeyVault, BotService,
  - BrowserPane, EngineHost, Storage, Notifications.
- `e2e/lokaler-test.ts`: Szenarien gegen echte Aero-Verträge auf anvil. Dazu gehören S (Stake-Schalter) und T (enge Stable-Range, fremder Trade zwischen Swap und Mint → Nachlegen, Rest ohne Rebalance eingezahlt).
- `e2e/uniswap-test.ts`: Uniswap V3 auf anvil (U1 Rebalance über das Startkommando, U2 Compound, U3 Status), mit
  `E2E_DEX=pancake-v3` bzw. `sushi-v3` dieselben Szenarien für PancakeSwap und SushiSwap.
- `e2e/uniswap-v4-test.ts` (V1–V5 auf anvil mit echten V4-Artefakten) und `e2e/uniswap-v4-fork.ts` (Base-Fork).
- `e2e/app-test.ts`: die App in Playwright mit `fakeNative` (dort auch `lockStatus`, `setLock`, `authenticate`,
  `httpRequest` → `__apiRequest` mit nachgespieltem Relay und KyberSwap).

## Stolpersteine

- **Staken sammelt Gebühren ein (Aero):** `CLGauge._deposit` schickt die offenen Gebühren der Position an den
  Besitzer. Nach „Verringern, alles in USDC“ kommt deshalb beim Wieder-Staken etwas vom anderen Token ins Wallet (die
  Gebühren aus dem eigenen Tausch des Bots). Das ist Staub; die Tests erlauben ihn.

- **App-Icon bleibt das Foto der Katze.** Keine monochrome Ebene ins adaptive Icon: Mit „Designten Symbolen“
  (Android 13+) zeigte der Launcher sonst die statt des Fotos. Der Nutzer will ausdrücklich seine Katze
  („Ich will weiter meine Katze haben“). Die Lint-Warnung `MonochromeLauncherIcon` ist in
  `mipmap-anydpi/ic_launcher.xml` per `tools:ignore` abgeschaltet.

- **`earned()` des Aero-Gauges ist in der Mindest-Stakezeit 0** (zieht die Strafe schon ab). Für die Anzeige und
  den Betrag, der verfallen würde, `grossRewards` aus `src/gauge-rewards.ts` nehmen; als „lohnt sich“-Prüfung
  taugt `earned()` dort nicht.
- **Kein `increaseStakedLiquidity` beim Aero CLGauge.** Für eine gestakte Position braucht es den Ablauf: entstaken → increase → staken. Beim Entstaken in der Mindest-Stakezeit verfallen Rewards, deshalb wird vorher gewartet.
- **Nachlegen darf keine zweite Position minten.** `complete('swap')` geht bei `topUps !== undefined` zu `increase`. In `stepMint` gibt es zusätzlich einen Schutz.
- **Aufgeklappte Abschnitte im App-Test:** Details der Positionskarte (zum Beispiel „Zusammensetzung des Werts“)
  sind zugeklappte `<details>`. `innerText` enthält ihren Inhalt erst nach `summary` anklicken.
- **Reiter im App-Test über ihren Namen** (`aria-label`): Der Reiter Einstellungen zeigt sichtbar „Optionen“.
  `gotoTab('Einstellungen')`, `gotoTab('Positionen')`, `gotoTab('Swap')`, `gotoTab('Bots')`. Der Tausch-Knopf der Wallet-Karte öffnet den
  Reiter Swap; danach für die Wallet-Karte erst `gotoTab('Übersicht')`.
- **`test/aero-abi-snapshot.json` neu erzeugen** nach Änderungen an `src/abis.ts`: `npx tsx e2e/abi-snapshot.ts`
  (braucht die Aero-Kompilate und die Uniswap-Artefakte aus `e2e/vorbereiten.sh`).
- **Eigene CSS-Klassen für neue Listen im App-Test** (zum Beispiel `.best-pool`), sonst zählen Selektoren falsch.
- **Nur `gh api` (REST) funktioniert.** GraphQL, `gh pr` und `gh issue` gehen nicht.
- **Seite scrollen (seit 1.36.1):** nie `window.scrollTo`/`window.scrollY`, sondern `pageScroller()`/`scrollPage()`
  aus `src/app/dom.ts`: In der Web-App scrollt `#app`, das Dokument steht immer oben.
- **Web-App (seit 1.19.0):** Neue Methoden an `AeroNativeBridge` (`device.ts`) brauchen eine Umsetzung in
  `web-platform.ts` (`makeBridge`), sonst fehlt die Funktion auf dem iPhone; Texte, die Android nennen
  (Fingerabdruck, Keystore, Installer, Hintergrund), über `isWeb()` in `ui.ts` unterscheiden. Neue Hosts für
  `httpRequest` in `Http.java` **und** `API_HOSTS` in `web-platform.ts` eintragen (und prüfen, ob der Dienst CORS
  erlaubt). Pfade relativ halten (`logo?src=`, `version.json`): Die Seite liegt unter `/Trading-bot-/`.
- **Suchfeld im App-Test:** Der Pool-Finder filtert 250 ms nach dem Tippen und ersetzt dann die Liste. Erst auf die
  gefilterte Liste warten (`until(… count() === n)`), dann klicken, sonst trifft der Klick die alte Liste.
- **Pool-Finder-Selektoren:** Gruppen sind `.segmented.groups button`, Zeitraum `.segmented.windows`, Auswahl-Chips
  `.tag-chips` (aria-label = Name, auch „Favoriten“), Sortierung `.segmented.sorts` (aria-label „Sortieren nach …“),
  Richtung `.sort-direction`. Text in Flex-Containern: `innerText` trennt Flex-Elemente mit Zeilenumbruch
  (deshalb ist `.pool-foot` ein Block).
- **Texte im Reiter Bots:** Zwischen Zahl und „$“/„%“ steht ein geschütztes Leerzeichen (`glueUnits`). Regexe im
  App-Test, die Text aus dem DOM lesen, brauchen `\s\$` statt ` \$`; Benachrichtigungen und gespeicherte Texte haben
  normale Leerzeichen.
- **APR aus den Quellen:** `lpApr`/`apr` von KyberSwap Earn nie direkt übernehmen (`kyberFeeApr` deckelt mit den
  Gebühren eines Tages), DefiLlamas `apyMean30d` nur über `steadyApy`/`windowApy` lesen (`meanDistorted`).
- **Bots und Beträge:** Getippte Beträge der Bots immer über `normalizeAmount` (bots.ts) speichern und lesen; `parseAmount`
  aus `trader.ts` liest „1.000“ als 1.
- **Optik prüfen ohne ganzen Test:** `node scripts/preview-css.mjs <screenshot-name>` (siehe Release 1.14.0).
- **Neuzeichnen der Seite (seit 1.16.1):**
  - Neue Daten eines Reiters gehören in seinen Teil von `pageSignature`, sonst erscheinen sie nicht.
  - Neue Leisten und Abschnitte bekommen eine eigene Klasse; Karten in Listen, die sich umsortieren, ein `data-key`.
    Daran erkennt `PageMemory` sie nach dem Neuzeichnen wieder.
  - Was nach einem Tipp sofort sichtbar sein muss, ruft `update(true)`. Ein `update()` aus dem Hintergrund wartet,
    solange der Nutzer die Seite berührt.
  - Im App-Test scrollt Playwright vor Klicks selbst. Deshalb zählt ein Scrollen in `busy()` nur bis `FLING_MS` nach
    einer Berührung, sonst warteten Neuzeichnungen im Test.
- **PancakeSwap heißt jetzt pancake.xyz** (`pancakeswap.finance` leitet mit 302 dorthin um). Beide Hosts stehen in
  `BrowserPane.java` und `isWalletOrigin`.
- **Neuer DEX:** in `dexes.ts` (Verträge, `BOT_DEX_IDS`), `dex-adapter.ts` (`dexAdapter`, wirft bei unbekannten; `poolOf`,
  `pool`, Quote mit Preis danach, `factoryOf` ohne `factory()` am Position-Manager), `pools.ts` (`BOT_SLUGS`), `logos.ts` (`dexLogoUrl`), Text im Reiter DEXe (`ui.ts` `dexCard`),
  `settings.ts` (`testContracts`), `config.ts` (Liste der DEXe des Rechner-Bots), Browser-Freigabe
  (`BrowserPane.java`, `browser-wallet.ts`), e2e-Test. Vorher Router-Typ on-chain prüfen (SwapRouter02 hat
  `factoryV2()`, der alte nicht).
- **Uniswap V4:** Tokens fließen über den PoolManager, nicht über einen Pool-Vertrag (`flowSource` ist dort
  `undefined`); natives ETH immer als WETH buchen. Im e2e-Test gibt der eigene Mint-Helfer unbegrenzte Freigaben:
  danach `revokeTestAllowances`, sonst schlägt die Prüfung „keine unbegrenzte Freigabe“ an. `eth_getLogs` der
  öffentlichen RPCs ist begrenzt (siehe 1.9.0); mainnet.base.org antwortet darauf mit 429.
- **Multicall3 im App-Provider:** Einfache `eth_call` laufen über Multicall3, dort ist `msg.sender` Multicall3.
  Aufrufe, die vom Absender abhängen (Quotes, Simulationen, `staticCall` im Namen der Wallet), brauchen ein `from`,
  dann gehen sie einzeln. Neue lokale App-Tests brauchen Multicall3 per `anvil_setCode` (`MULTICALL3_CODE` aus `src/multicall3-code.ts`).
  Ohne Multicall3 fragt der Provider einzeln: Das funktioniert, prüft die Bündelung aber nicht.
- **Lesen nach eigenen Transaktionen:** Was die letzte Transaktion zeigen muss (Guthaben, Besitz, Liquidität), am
  `chain.readTag` lesen; vor Schätzen/Senden `caughtUp()` bzw. `waitForBlock(lock.minBlock)`; Nonce nur über
  `nextNonce`. Ein neues Wallet-Gerüst im Test braucht einen echten `SendLock`.
- **Der Nutzer arbeitet am Handy.** Screenshots aus `dist/screenshots` zuschneiden und schicken.
- **Uniswap-V4-Hooks:** Die Rechte stehen in den niedrigsten 14 Bits der Hook-Adresse, die vier „returns delta“-Rechte
  in den niedrigsten 4 (`hookProblem` in `uniswap-v4.ts`). Im e2e-Test braucht ein Hook eine Adresse mit passenden
  Bits und Code, der den Selektor zurückgibt (`anvil_setCode`).
- **Forks gegen öffentliche RPCs:** siehe „Fork-Hinweise“ unter den Tests von 1.11.0 (`FORK_DEAL`, `--retries`,
  `mined()`, eigenes `Network` für Polygon).
- **Farming (Blackhole, Thena):** „Gestaked“ heißt „in der Farm“ (`tokenFarmedIn` = Farming-Center), das NFT bleibt
  im Wallet. `DexInfo.gauges` ist true, `adapter.gauges` false. Thenas EternalFarming kennt kein `incentiveKeys(pool)`
  (Nonces durchprobieren). Die Farm-Pools geben alle Gebühren an die Voter (communityFee 1000): ungefarmt verdient
  eine Position nichts. `collectRewards` der laufenden Verträge gibt zwei Werte zurück (das npm-Kompilat 1.2.5 drei).
- **Warten im Bot nur über `sleep` aus `src/timers.ts`**, nie `setTimeout` direkt: In der App läuft es über den Timer
  des Handys (die WebView drosselt Timer im Hintergrund). Jede Anfrage und jeder Timer ist zugleich ein Lebenszeichen
  für `CycleWatch.java`; ein Lauf ohne Lebenszeichen für 5 min gilt als hängend und die Seite wird neu gestartet.

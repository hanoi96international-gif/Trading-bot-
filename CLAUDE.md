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

## Stand und offene Punkte (25.12.2026, released ist 2.0.0)

### Übergabe (25.12.2026, siebenunddreißigster Stand): hier anfangen

**Stand:** Auf `main` ist 2.0.0 (versionCode 104), veröffentlicht am 25.12.2026 auf den Wunsch „Direkt Release aber erst wenn alles funktioniert und die Tests alle sauber sind und keine Fehler mehr gefunden werden“.

**Die To-do-Liste ist `notes/offene-punkte.md`.** Sie gilt statt aller älteren Listen in `notes/verlauf.md`.

**Letzter Auftrag** (Branch `claude/affectionate-euler-nk5alm`): „Analysiere weitere bots, Verbesserungen …“ (zwei Vorschlagslisten, Messungen in `notes/bot-ideen/README.md`, Abschnitte 11 bis 19), daraus
gewählt: Sparplan-Korb, „das man einfach von allem auswählen kann als etf, Edelmetall, Kyoto, Aktien etc“, gleichmäßig oder individuell, und „Der Lern bot muss aus seinen Fehlern lernen … Zyklen besser
analysieren und mehr Wissen aneignen“. Beides mit 1.70.0 erledigt. Bei den übrigen Vorschlägen ist er „noch skeptisch“: nicht von selbst bauen.
Dauerhaft gilt vom Nutzer: **„Immer direkt mit fixen nicht liegen lassen“** und (25.12.2026) **„Jede Lücke egal wie klein immer direkt fixen / Gar nicht erst beiseite schieben“**: nichts auf eine
spätere Version vormerken, auch keine Schönheitsfehler. Kosten müssen vorher angezeigt werden,
„das es direkt ins Auge fällt“, für alles Neue, was Geld kostet.
**Dem Nutzer nicht wieder „vollständig“ melden,** solange nur einzelne Quellen verglichen sind: Er hatte zweimal recht, dass etwas fehlte.

**Version 2.0.0:** Plan, Vergleich mit MetaMask, beide Fehleranalysen und die Design-Analyse in `notes/version-2.0.md`. „Conan Test“ (`assembleTrial`, eigene applicationId) steht neben der echten App; ihre APK geht nur
über den Chat, nicht ins Repo.
**Geprüft vor dem Release (25.12.2026):** `npm test` 950, `test:app` 129 ✔ ohne Bildfund und danach `scripts/narrow.mjs` (184 Ansichten auf 344, 360, 412), `test:web` 15, `test:guard` 19, `e2e` 40,
`uniswap`/`pancake`/`sushi` je 11, `uniswap-v4` 15, `algebra` 2, `e2e:solana` 98, 13 Java-Tests, Lint 0, Warnungen 0, Zertifikat, Update-Probe von 1.70.2. Kopien echter Chains: Base, BNB Chain, Avalanche, Robinhood
Chain (je DEX eine eigene Kopie, der Knoten hält alte Stände nur kurz). Web-App in WebKit (Safari-Technik). Sperre, PIN, Browser und Betrugsliste auf vollständigem Android 14 im Emulator.
**Von hier nicht prüfbar:** KyberSwap und Velora (Hosts gesperrt; ihr Code ist seit 1.70.2 unverändert, der Ausweichweg des Bots ist geprüft), Fingerabdruck, echtes Handy, echtes Geld.
**Offene Frage an den Nutzer (Design, für 2.1, nicht von selbst bauen):** fünf statt acht Reiter, Positionen in der Übersicht direkt unter dem Gesamtguthaben, Stablecoin-Wächter als eine Zeile.
**„Schnell und komplett flüssig“ (Nutzer, 25.12.2026):** Start 0,7 s auf ein Sechstel gebremst, Scrollen durchgehend 60 Bilder je Sekunde; den Reiterwechsel mit allen Bots misst der App-Test. Neues daran messen.
**Nächster Auftrag: echte iOS-App** („Webapp reicht nicht mehr … Für iOS ist es ohne Hintergrund aktualisieren komplett nutzlos“, 25.12.2026). Erst `notes/ios-app/README.md` lesen: iOS lässt nichts regelmäßig im Hintergrund
laufen, der Bot braucht dafür einen Server oder Rechner. Zwei Entscheidungen liegen beim Nutzer.
**Nutzer (25.12.2026): „Auch jeden harmlosen oder erklären Befund lösen“.** Ein Befund ist erst erledigt, wenn er weg ist, nicht wenn er erklärt ist. Danach fanden sich hinter „harmlosen“ Anzeigen echte Fehler: Gas ohne
Kurs stand in der Übersicht als 0,00 $, und die Seite baute sich alle 2 Sekunden neu, weil sich eine unsichtbare Nachkommastelle änderte.
**Virtuelles Handy läuft in der Sandbox** (Android 16 als Sparfassung, vollständiges Android 14 mit PIN und Bildern): `notes/virtuelles-handy/README.md`. Vor jeder Änderung am Java-Teil dort prüfen, der App-Test
sieht davon nichts. Fingerabdruck geht nur beim Nutzer.
**Gewinnanzeige:** Bis 1.70.2 konnte ein Neustart Gewinn und Einzahlung verschieben (Token, die im ersten Blick fehlten, galten als ausgezahlt). Seit 2.0 `withUnread` in `worth-history.ts`.
**Lehre aus dem App-Test:** Eine gekürzte Fassung (Abschnitte weglassen) hilft, schnell nach hinten zu kommen, bricht aber an Stellen ab, die frühere Abschnitte voraussetzen (SOL-Kurs aus dem ETF-Abschnitt,
Zeilen der Steuertabelle, Zahl der Bots). Vor jeder Vermutung messen: Drei Fehlschläge beim Geldeingang hatten drei verschiedene Ursachen, der vierte lag am Test (Neuladen löschte seine Liste).

**Als Nächstes:**
1. Das Wichtigste liegt beim Nutzer (Teil 1 bis 3 der Liste): Prüfung am Handy, Fotos. Meldet er einen Fehler, geht der vor allem anderen. Der Kauf bei einem Händler auf Solana (VTx) ist ihm
   zu unsicher: nicht dazu drängen.
2. „Vielleicht später“ (Nutzer): Betrieb ohne Handy. Nicht von selbst anfangen. **Verworfen:** Kamino, weitere Chains, Merkl mit Anmeldung.

**Nicht fragen:** nach dem Relay-Schlüssel für die Cloud-Umgebung (der Nutzer hat das Formular abgelehnt).
**Nicht wieder vorschlagen:** eine längere oder automatische Wartezeit vor dem Rebalance („Nein daran Nix ändern“).

**Release-Weg, der sich bewährt hat (1.57.0 bis 1.70.0):** Code committen, `git worktree add --detach <ordner> <commit>`,
dort `node_modules` und die Artefakte aus `e2e/` als Symlinks (`.soldeps`, `metadex-slipstream-public`,
`pancake-artefakte`, `pancake-v3-contracts`, `uniswap-v4-artefakte`, `solana-artefakte`, `algebra-artefakte`), `android/local.properties` und
`android/keystore.properties` als Kopie. Dann `npm run build:web`, `test:app` (eigener `E2E_PORT`, knapp 12 min),
`test:web`, Gradle mit `-Xlint:all --rerun-tasks`, `scripts/release.mjs`, Zertifikat, Commit mit genannten Pfaden (nicht
die Symlinks), Vorfahren-Prüfung, Push auf Branch und `main`. Während ein App-Test läuft, in dessen Ordner kein
`build:web`, auch nicht über Gradle (das baut die Seite selbst neu). Ketten-Tests und App-Test laufen gut nebeneinander.

**Umgebung:** „Trading-bot-“ (`env_013qUU7gmuiNfVY6Vp3pkHne`, 23.12.2026). Frei sind neben Paketquellen und GitHub die Knoten der
Chains, DefiLlama, Relay, KyberSwap (auch earn-service), Hyperliquid und seit dem 23.12.2026 solana-rpc.publicnode.com,
lite-api.jup.ag, api.orca.so, api-v3.raydium.io, api.geckoterminal.com, api.dexscreener.com, api.merkl.xyz,
rpc-gel.inkonchain.com, rpc.xlayer.tech, rpc.mantle.xyz, rpc.mainnet.arc.io, api.coingecko.com, coinmarketcap.com, defillama.com
(weist Skripte mit 403 ab: nicht umgehen), app.rwa.xyz und xstocks.com. Das Setup-Skript lief (Werkzeuge in
`/opt/conan-tools`, `npm ci`, `android/local.properties`, e2e-Artefakte). `e2e:solana` braucht in der Sandbox
`NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost`. Der Klon ist gekürzt: Die Zählung fehlender Commits je Branch stimmt darin
nicht, dann nach dem Datum der Branches sehen (`git for-each-ref --sort=-committerdate`).
Der **Keystore** liegt nur im Scratchpad dieser Session; eine neue Session braucht ihn für ein Release wieder vom Nutzer.

### 1.70.2 (released 24.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 103): alle Bilder gesichtet, Jupiter-Zugang

Auftrag: eigene Mängelliste nach 1.70.1, „1-8 direkt umsetzen“. Was nicht im Code steht:
- **Alle 168 Bilder des App-Tests angesehen** (in Karten zerlegt, Doppelte aussortiert: 463 Karten auf 49 Blättern). Funde, die kein Test bemerkt hatte: Entnahme zählte nach einem Neustart ohne
  Netz als Gewinn (alter Wert plus neue Auszahlung), Gas ohne Kurs blieb für immer 0,00 $, Perps-Karte zeigte den Stand vor der Order, „–“ für 0 AERO, „bis Block 142“ statt Uhrzeit, Symbole
  über dem Text. Seitdem prüft `pageFaults` im App-Test jedes Bild; was es findet, sammelt der Lauf bis zum Ende.
- **Jupiter:** live geprüft (24.12.2026): api.jup.ag hat dieselben Pfade, ohne Schlüssel 5 Anfragen je 10 s, falscher Schlüssel 401, CORS mit `x-api-key` erlaubt. lite-api ging da noch.
- **Android-Emulator:** galt hier als aussichtslos (WebView stürzt ab). Gelöst, siehe `notes/virtuelles-handy/README.md`.
- **Nie mit echtem Geld:** `check:hyperliquid` und `fork:relay` am 24.12.2026 wieder bestanden; `check:privat` geht aus der Sandbox nicht (Knoten nicht freigegeben).
- **Tests:** `npm test` 883, `npm run test:app` 123 ✔ (`sort -u`), `npm run test:web` 15 ✔, `e2e` 40, `uniswap`/`pancake`/`sushi` je 11, `uniswap-v4` 15, `algebra` 2 (je einmal gezählt), `e2e:solana` 98 ✔,
  Lint 0, Warnungen 0, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.
- **Nutzer (24.12.2026):** „Mach es zu einer richtigen App nicht nur eine kleine Web App / Richtige wallet / Gegen das was das hier kann kann MetaMask einpacken“: nächstes Ziel, Version 2.0.

### 1.70.1 (released 24.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 102): Korb nachgebessert

Auftrag „Weiter“ nach 1.70.0: den neuen Code noch einmal kritisch gelesen und live geprüft (nur Angebote, nichts gesendet). Was dabei auffiel und behoben ist:
- Ein Token, dessen Vertrag nicht mehr antwortet, brach den ganzen Korb ab; jetzt hält er nur sich selbst auf. Ohne Kurs des Zahltokens wird automatisch nichts mehr nachgekauft.
- **Jupiter ohne Schlüssel:** etwa 60 Anfragen je Minute, ein Token kostet 2 bis 3. Mehrere hintereinander brachten 429, und das Formular nannte den Token „nicht kaufbar“. Seitdem Pausen
  (`patient`, 1,2 s zwischen zwei Teilen). Bei Live-Proben in der Sandbox zählt mit, was dort nebenher läuft.
- Jupiters Suche findet Coins nur über das Kürzel („hyperliquid“ ergibt nichts Geprüftes): Bekannte stehen deshalb mit Namen in `SOLANA_COINS`.
- **Lern-Trader nach Zyklen:** Ein Hindernis des Moments (Geld, Limit, Gas) macht den Trade nicht mehr zum Papier-Trade, er versucht es nach dem nächsten Tagesschluss wieder (`later` in
  `traderTrade`); bei den Mustern bleibt es beim Papier. Zwischen zwei Tagesschlüssen stand auf der Karte der Satz der Muster („Kein Einstieg …“); jetzt `cycle.why`.
- **Stablecoin-Wächter:** Das Schild sagte „Alle bei 1 $“, auch wenn ein Kurs fehlte oder die Quelle seit Stunden schwieg. Jetzt `pegBadge` und `PEG_STALE_MS` (`pegs.ts`). Gefunden beim
  Ansehen eines Bildes aus dem App-Test, kein Test hatte es bemerkt: Bilder neuer Abschnitte immer ansehen, auch das, was daneben steht.
- **Börse in New York:** `usMarketDay` (`buyable.ts`) rechnet Feiertage und kurze Tage nach den Regeln der Börse aus (an 2021 bis 2027 geprüft); Sonderschließungen kennt sie nicht.
- **Prozent am Gesamtguthaben:** `worthChange` teilte nur durch das im Schnitt eingesetzte Geld, eine frische Einzahlung zählte fast nicht: absurd hohe Werte. Jetzt mindestens das Geld,
  das jetzt drin ist. Ebenfalls auf einem Bild aufgefallen.
- **Level im Rückblick (24.12.2026):** ETH und SOL Trader (echtes Geld erlaubt), BTC, BNB und LINK Lehrling, HYPE und AAVE Rookie. BTC bleibt also vorerst auf dem Papier.
- **Base-Blöcke (0,2 s):** in der App geprüft, nichts zählt Blöcke als Zeit: V4-Positionen über die Nummern (`owner-scan.ts`), Mindest-Stakezeit und Bücher messen die Blockzeit selbst.
- **Tests:** `npm test` 857, `npm run test:app` 122 ✔ (das Protokoll listet jede am Ende noch einmal: `sort -u` zählen), `npm run test:web` 15 ✔, Ketten-Tests alle grün (Zahlen wie bei 1.70.0;
  danach kamen nur noch Oberfläche, Wächter, Börsenkalender und Lern-Trader dazu). Lint 0, Warnungen 0, Zertifikat geprüft. Nicht am Gerät, nicht mit echtem Geld.

### 1.70.0 (released 24.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 101): Korb-Sparplan, Lern-Trader nach Marktzyklen

Bedienung in der README („Korb-Sparplan“, „Lern-Trader nach Marktzyklen“), Aufbau dort unter „Für Entwickler“ („Neu in 1.70.0“). Was nicht im Code steht:
- **Korb:** Der Termin rückt beim Beginn des Kaufs weiter, `state.run` läuft unabhängig davon (über Neustarts, Wochenenden, bis zum nächsten Termin). Jeder Teil ist ein eigener `act` mit `part`; ohne
  `part` meldet `act` jeden Tausch einzeln. Unklare Tausche (`inFlight.part`) werden nie wiederholt. Wechselt der Modus, zählt die alte Bestätigung nicht.
- **Lern-Trader: erst messen, dann bauen** (`notes/lern-bot/README.md`). Aus Mustern auszuwählen verliert auf jede Art, die probiert wurde; nach Verlusten vorsichtiger zu werden und engere Stopps
  schaden. Nicht noch einmal versuchen. Neue Regeln immer an Coins **und** am zurückgehaltenen Zeitraum ab 07/2024 prüfen, der ist jetzt aber einmal angesehen.
- Im Rückblick zählt das Startwissen nicht mit (es kennt die Zukunft). Die Position, mit der der Rückblick endet, bleibt Papier, echtes Geld erst beim nächsten Einstieg.
- **Bots von früher** haben kein `method` und laufen mit den Mustern weiter; „Umstellen“ auf der Karte beginnt neu.
- **`[hidden]` wirkte nicht** bei Klassen mit eigenem `display` (`.field`, `.switch`, `.segmented`): Im Formular stand „Termin“ immer da. Seitdem gilt `[hidden] { display: none !important }`.
- **Kein `label` um Knöpfe:** Ein Tipp auf den Text drückt den ersten Knopf.
- **Base macht seit dem 05.11.2026 alle 0,2 s einen Block:** Skripte lesen Zeitstempel, zählen nie Blöcke (die App misst die Blockzeit selbst).
- **Kurzfassungen des App-Tests:** Abschnitte mit echten Tauschen des Lern-Traders brauchen Pools aus früheren Abschnitten. Zwei gleiche Felder im Formular (eines ausgeblendet) brechen Selektoren.
- **Tests:** `npm test` 848, `tsc`, `npm run test:app` 121 ✔, `npm run test:web` 15 ✔, `npm run e2e` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 22 ✔, `e2e:uniswap-v4` 30 ✔, `e2e:algebra` 4 ✔,
  `e2e:solana` 98 ✔. Aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft. Nicht am
  Gerät, nicht mit echtem Geld.

### 1.69.0 (released 24.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 100): Wächter, Verlust-Stop, Händler, Steuer

Bedienung in der README („Verlust-Stop“, „Stablecoin-Wächter“, „Fonds ohne Pool: Händler“, „Steuer-Übersicht“), Aufbau dort unter „Für Entwickler“ („Neu in 1.69.0“). Was
nicht im Code steht:
- **Händler (RFQ):** Bauart je Händler verschieden (`notes/aktien-etf/README.md`). Die Regel ist nicht die Liste der Programme, sondern: Die Wallet darf nur in `createIdempotent` und
  `fill` vorkommen. Nicht lockern. Händler ohne Bestand lassen sich nur mit `withAmountOut` simulieren. Kurs von Fonds ohne Pool nie aus Jupiters `usdPrice`, sondern aus dem
  Angebot (`quote.usd`). Die Kennung der Transaktion gibt es erst nach dem Absenden, deshalb nie für den Bot der Positionen.
- **Live prüfen ohne Geld:** `SolanaTrader.check` mit einer fremden, öffentlichen Adresse als `taker` (die Wallet-Klasse mit überschriebener `address`) simuliert an der echten Chain.
  `solana-rpc.publicnode.com` antwortet nach vielen Anfragen mit 429: mit Pausen wiederholen.
- **Gemerkte Dollarkurse (60 s, auf Solana 5 min) verdecken einen Kurssturz:** Der Wert der Position war danach zu hoch und der Bot stellte sie neu auf, bevor der Schutz den Verlust
  sah. Seitdem liest er die Kurse neu, sobald der Pool mehr als 0,3 % davon abweicht (`movedAway`), und fragt den Schutz direkt vor jedem Rebalance.
- **Keine Zahl darf an einer einzigen Quelle hängen und kein „…“ stehen bleiben** (Nutzer, 24.12.2026: „Sei bitte was solche Sachen angeht sehr gründlich das das nicht wieder
  passiert“). Neue Anzeige: erst Zahl, sonst zweite Quelle, sonst „–“ mit Grund. Der App-Test „Alle Datendienste aus“ schaltet jeden Dienst ab und sucht in allen acht Reitern
  nach offenen Platzhaltern; danach die Bilder `44x-ohne-dienste-*` ansehen: So fiel auf, dass ohne Jupiter „Xsv9/EPjF“ und „0,00 $“ für ein volles Wallet dastand.
- **APR auf Solana ohne Zahl** hieß: GeckoTerminal antwortete nicht (nur etwa 30 Anfragen je Minute). In der Cloud-Umgebung ist `api.geckoterminal.com` manchmal gesperrt; das
  spielt genau diesen Fall durch.
- **Verlust-Stop:** hängt an `result` der Position; nie auslösen, solange `asOf` gesetzt ist oder ein Vorgang läuft (die Token sind unterwegs). Nach einem Pool-Umzug beginnt die
  Aufzeichnung kurz neu, `RECORD_JOIN_MS` wartet das ab.
- **Steuer:** Titel und Art im Kassenbuch sind Teil der Rechnung („Rebalance WETH/USDC“, „Gebühren eingesammelt“): Wer sie ändert, prüft `test/tax.test.ts`. Ein Einsammeln beim
  Rebalance enthält das Kapital, beim Compound nur Gebühren.
- **App-Test:** Der nachgespielte DexScreener antwortet sonst mit 503, dann fragt die App eine Weile gar nicht. „Reiter“ am Ende eines neuen Abschnitts wieder auf den alten stellen.
- **Tests:** `npm test` 822, `tsc`, `npm run test:app` 119 ✔, `npm run test:web` 15 ✔, `npm run e2e` 80 ✔, `e2e:uniswap`/`pancake`/`sushi` je 22 ✔, `e2e:uniswap-v4` 30 ✔, `e2e:algebra`,
  `e2e:solana` 98 ✔. Aus einer sauberen `git worktree`: `assembleRelease`/`lintRelease` mit `-Xlint:all --rerun-tasks`: 0 Lint-Hinweise, 0 Warnungen, signiert, Zertifikat geprüft. Nicht am
  Gerät, nicht mit echtem Geld.

### Ältere Versionen und Übergaben

Alles bis 1.68.0 (Inhalt, Messungen, Befunde an der Chain, Prüfungen, alte Übergaben und To-do-Listen) steht unverändert in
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
  `wip-mehrere-chains` (1), `claude/peaceful-darwin-288356` (1, Zwischenstand zu 1.68.0). `fables-daten` ist der Daten-Spiegel für die Web-App (`fables-spiegel.yml`), kein Code.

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
schreibt `e2e/uniswap-v4-artefakte/`, gitignored) und seit 1.66.3 Algebra (`e2e/algebra-artefakte.mjs`, ebenso).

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
PATH=$S/tools:$PATH npm run e2e:uniswap-v4   # Uniswap V4 mit echten Artefakten (V1–V9, Port 8551)
PATH=$S/tools:$PATH npm run e2e:algebra   # Bücher der Pools: Algebra 1.0 und Integral (Port 8557)
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run e2e:uniswap-v4-fork   # Base-Fork, Port 8552
NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost PATH=$S/tools:$PATH npm run e2e:hook-fork   # Robinhood-Fork: Rebalance im Pool mit Hook (gAIX), Port 8558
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
- `src/buyable.ts` (was Sparplan und Kurs-Order je Chain kaufen können), `src/app/buy-choice-ui.ts` (Suche im Formular, Kostenkasten),
  `BotRunner.probeBuy` und `SwapRequest.probe` (ein Tausch ohne Guthaben gerechnet).
- `src/etf-pools.ts` („Pools nach APR“ im ETF-Reiter), `src/hook-pool-data.ts` (V4-Pools mit Hook, erzeugt mit `scripts/hook-pools.ts`),
  `src/app/hook-fee-ui.ts` (auffällige Anzeige von Hook- und Transfergebühren: Karte, Formular, Bestätigung, Position).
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

- **Senden (ab 2.0.1):** Jede neue Transaktion geht über `sendAndWait` mit `TxWatch` (EVM), `sendAndConfirm`/`sendSigned` (Solana) oder `sendAction` (HyperCore) hinaus und wird in `signed` gemerkt, **bevor** sie hinausgeht
  (Hand: `onRecord`, Bots: `signed`/`keepTx`). „Keine Antwort“ ist keine Ablehnung: nie „Senden fehlgeschlagen“ melden und nie neu signieren, solange es nicht sicher ist (`neverOut`, `minedOf`). Nach dem Beleg darf nichts
  mehr werfen, was der Aufrufer für einen Fehlschlag hält (`afterwards`); sonst macht ein Bot es noch einmal. Der Text „Keine Bestätigung“ in einem Fehler heißt überall „offen“.
- **Beträge der Bots (ab 2.0.1):** Gespeichertes über `storedAmount`, Getipptes über `typedNumber`/`normalizeAmount`, Felder mit `exactInput` füllen. Einen gespeicherten Text nie noch einmal als getippt lesen: „0.125“
  wurde sonst 125.
- **Gespeichertes lesen (ab 2.0.1):** Listen über `savedEntries` (`saved.ts`). Ein kaputter Eintrag darf weder den Start noch eine Seite aufhalten. Ist der Stand eines Bots unlesbar, geht der Bot aus (`lostState`), er
  beginnt nie von vorn.
- **Rechnen ohne Ruckeln (ab 2.0.1):** Schleifen über Hunderte Pools rufen `await breathe()`; ethers' Decoder nie auf große gebündelte Antworten loslassen (`decodeAggregate3` nehmen).
- **Alle Seiten öffnen im Wallet-Browser (ab 2.0):** neue Links über `ui.openPage(url)`, nie `platform.openUrl` (nur für Seiten, an denen sich der Nutzer mit E-Mail anmeldet: Schlüssel für Relay,
  Jupiter, WalletConnect). Neuer DEX: Host in `BrowserPane.java` (`ORIGINS` **und** `isWalletSite`) und `isWalletOrigin`; ein Test vergleicht die drei.
- **Neuzeichnen (ab 2.0):** `asShown` (`page-memory.ts`) rundet Zahlen für die Signatur der Seite auf das, was man sieht. Werte, die von der Uhrzeit abhängen (Prozent, APR), gehören in `RATES`. Hintergrund-
  Änderungen **nicht** zeitlich zusammenfassen: Dieselben Aufrufe melden auch das Tippen auf Umschalter (ausprobiert, der App-Test brach ab).
- **Gesten (ab 2.0):** Bewegungen immer mit `followTouch` (`gestures.ts`) bis zum Ende verfolgen: Zeichnet sich die Seite unter dem Finger neu, kommen `touchmove` und `touchend` nur noch beim alten Element an, und das
  Zeichen zum Neuladen oder ein halb gezogenes Fenster blieb hängen. Abläufe, die von selbst fertig werden, zeichnen über `drawWhenDone()`, nie direkt über `render(true)`.
- **Fehlercodes in Worten (ab 2.0):** `readable` (`src/readable.ts`) übersetzt „HTTP 503“ und Ähnliches in `h()`, im Protokoll und in Benachrichtigungen. Im Code bleiben die Codes, Wiederholungen richten sich danach.
  Wer `textContent` direkt setzt, ruft es selbst auf. Vorzeichen über `signed` (`src/signed.ts`): kein „+0,00 $“.
- **Gas ohne Kurs** wird nachgetragen: solange der Bot läuft in `valueGas`, bei beendeten Positionen über `priceEndedGas`. Beim Update von 1.70.2 kann der Gewinn deshalb um genau dieses Gas sinken: Es fehlte dort.
- **Letzter Wert einer Position (ab 2.0):** `stats.last` (`keepValue`) wird alle 5 Minuten gespeichert. Nach einem Neustart ohne Netz gilt er, nicht die stündliche Aufzeichnung. Kopien für beendete Positionen über
  `closeRecord`.
- **Zeichnen in Stufen (ab 2.0):** `later(() => karte)` (`src/app/stages.ts`) für alles, was unter dem Bildschirm liegt: Beim Öffnen eines Reiters kommt es erst nach dem ersten Bild, sonst sofort. Solange noch etwas fehlt,
  trägt `main` das Attribut `aria-busy`; der App-Test wartet in `gotoTab` darauf. Nach dem Zeichnen nichts abfragen, was den Browser zwingt, die ganze Seite auszumessen (`scrollTop = 0`, `offsetWidth` auf vollen Seiten).
  Der App-Test misst alle Reiter mit allen Bots, auf ein Sechstel gebremst (`PROFILE=<datei>` schreibt dazu ein Profil).
- **Verlauf der Wallet (ab 2.0):** Ein Tausch steht ab dem Absenden darin (`sent`), sein Ausgang kommt über `add` oder nach einem Neustart über `settled`. Alle Fassungen einer Transaktion (beschleunigt, gestoppt) stehen in
  `also`, die Abbrüche in `stops`: Welche davon in den Block kam, entscheidet, was der Verlauf zeigt. Die Chain zeigt einen Tausch einen Moment früher als der Verlauf: im Test auf den Eintrag warten.
- **„Keine Antwort“ in Fehlertexten (ab 2.0):** Vor jedem „gibt es nicht“ oder „fehlt“ mit `isNoAnswer` (`chain.ts`) prüfen, ob der Knoten nur schwieg. In `trader.ts` sammelt `missed` stumme Pools, `twice` fragt nach.
- **Schmale Handys (ab 2.0):** Klapphandys haben außen 344 bis 384 Punkte. `scripts/narrow.mjs` läuft nach jedem App-Test; eine neue Zeile mit mehreren Knöpfen dort ansehen.
- **App-Sperre:** Regeln nur in `LockClock.java` ändern (Java-Tests). Was über der Sperre stehen könnte (eigene Fenster), schließt `BrowserPane.onLocked`.
- **`KeyVault`:** Der Keystore-Schlüssel darf nur weichen, wenn er den Tresor auch nicht mehr lesen kann (`sealAgain`).
- **Test-Chain mit der Nummer von Base:** Ihr WETH hat eine eigene Adresse. `contracts.wrappedGas` geht deshalb an `PriceOracle.useWrappedGas`; ohne das hatte Gas im App-Test nie einen Kurs, und Fehler darin fielen nicht auf.
- **Summen in Dollar (ab 2.0):** für EVM-Guthaben `shownTotal` und `withoutText` (`wallet-home.ts`), nie `totalUsd` direkt anzeigen: Ein Token ohne Kurs zählt darin als 0. Was vor einem Verlust warnt
  („Konto entfernen“), darf nicht am Dollarwert hängen.
- **Konten (ab 2.0):** Formulare handeln mit `ui.purse()`, alles für Bots und Positionen mit `this.wallet`/`this.trader` (Bot-Konto). Den Tresor nur über `packKeys({ ...unpackKeys(alt), … })` neu schreiben,
  sonst gehen weitere Konten und die Phrase verloren.
- **Was ein Knoten antwortet, nie blind unterschreiben** (`isSameTx` beim Beschleunigen).
- **„Keine Antwort“ ist nicht „nichts da“:** `WalletBalances.looked` sagt, welche Token wirklich beantwortet wurden. Ein stummer Token steht mit seinem letzten Bestand in der Liste. Wer Stände
  vergleicht (Geldeingang), muss das beachten, sonst „kommt“ beim nächsten Blick das ganze Guthaben an.
- **Erster Blick nach dem App-Start:** Netz, Positionen und ihre Token sind da oft noch nicht bereit. Nichts, was dabei scheitert, darf eine lange Wartezeit auslösen (`LookClock`).
- **Pools eines Paars gelten eine Stunde** (`POOLS_TTL_MS` in `prices.ts`): Die App läuft wochenlang, neue Pools müssen ohne Neustart dazukommen.
- **Adresszeile des Wallet-Browsers:** Der Name einer Seite erscheint erst, wenn sie da ist (`entered` aus `doUpdateVisitedHistory`), nie schon in `onPageStarted`: Sonst steht eine Betrugsseite unter fremdem Namen.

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
- **Getippte Beträge (ab 2.0):** immer über `typedAmount` (`numbers.ts`), die Anzeige daneben über `typedValue`, der Hinweis über `amountHint`. „1.000“ wirft `AmountError` mit der Rückfrage. Bei den Bots weiter
  `normalizeAmount` (bots.ts). `parseAmount` aus `trader.ts` ist nur für interne Texte mit Punkt und liest „1.000“ als 1.
- **Texte von Fremden in Fragen (ab 2.0):** Token-Namen über `tokenName`, jede Zeile einer Frage über `plainLine` (`readable.ts`; `ask` in beiden Wallets macht das schon). Mengen in Fragen über `amountOf`: Antwortet
  der Token nicht, steht „eine unbekannte Menge“ da, nie eine Zahl mit geratenen Stellen.
- **Antworten nur ins offene Fenster (ab 2.0):** Wer in einem Dialog etwas nachliest und danach den nächsten öffnet, geht über `whileOpen` (ui.ts); sonst erscheint die Frage auch nach „Abbrechen“.
- **Hook-Pool gAIX auf Robinhood:** Der Betreiber ändert seine Gebühr mehrmals am Tag (beide Teile). Tests vergleichen die Zahlen miteinander, nie mit einem festen Wert.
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
  in den niedrigsten 4. Neue Positionen nur, wo der Hook rund um Ein- und Auszahlen gar kein Recht hat (`hookLeavesLiquidityAlone`)
  und ein Tausch höchstens 3 % kostet (`hookFee`, gemessen); vorhandene prüft `hookProblem` (`uniswap-v4.ts`). Im e2e-Test braucht ein Hook eine Adresse mit passenden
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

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

  Die Bedienung steht nach Themen in `anleitung/` (Übersicht: README), Aufbau und Neuerungen je Version in `notes/entwickler.md`.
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

## Stand und offene Punkte (01.01.2027, released ist 2.3.2)

### Übergabe (01.01.2027, neunundfünfzigster Stand): hier anfangen

**Zuerst nach neueren Branches sehen** (`git fetch origin; git for-each-ref --sort=-committerdate refs/remotes | head`): Eine neue Session beginnt bei `main`, die neueste Übergabe liegt oft auf einem Branch. Am 31.12.2026 übersah ich das und merkte es erst vor dem Release; der Nutzer fand es zu Recht „ärgerlich“.
**Stand:** Auf `main` ist 2.3.2 (versionCode 111). **Alles andere liegt auf `claude/optimistic-pasteur-8b8kwk`** („Alles zusammenführen“, Nutzer, 01.01.2027): `claude/confident-albattani-56h6z0` mit den vier Aufträgen vom 30.12.2026 und allen Branches davor, dazu die Prüfung jedes Tauschs der Bots (Abschnitt „2.3.3“). Nächste Version 2.3.3 (versionCode 112), ein gemeinsames Release, sobald alles geprüft ist; kein Teil-Release vorab.
**Zuerst `notes/offene-punkte.md`, Teil 0, „Hier weitermachen“:** Der Code ist zusammengeführt; Unit-Tests, alle sechs Ketten-Tests, `e2e:solana`, `test:web` und `test:guard` bestehen darauf. Es fehlen App-Test (im ersten Drittel ohne Meldung), Java-Tests, Lint, Zufallsklicker, Update-Probe und die Reste der großen Arbeit. Den Keystore braucht die nächste Session wieder vom Nutzer (die alte Sandbox ist dann weg).
**Was fehlt und in welcher Reihenfolge, steht in `notes/offene-punkte.md`, Teil 0 (zehn Punkte, 1, 2, 3 und 8 erledigt).** Nach jedem fertigen Stück committen und pushen.
Auftrag des Nutzers: „Weiter mit Übergabe / Claude.md und to do Liste / Alles abarbeiten“, „Du hast alles Berechtigungen die du brauchst“ (Umgebung, Push, Release auf `main`; nicht: Pull Requests), „Alles was nicht übernommen wird löschen“ (fünf alte Branches, siehe „Releases und Branches“: aus der Cloud abgelehnt).
- **Was ein Dollar ist, braucht einen Beleg an der Adresse** (`scripts/dollar-nachweis.ts`): eine offene Liste, die den Vertrag nennt, oder die Chain (Umtausch 1:1, derselbe Eigner wie beim Original, hinterlegtes Geld). Eine Kategorie bei CoinGecko ist keiner, ein Kurs auch nicht: Hinter einem echten Dollar (thUSD) lagen 20.600 $, hinter einem ohne jeden Bürgen 16.300 $; der Markt kann nur widerlegen.
  Den **Text** eines Programms nie nur durchsuchen: BtcUSD stand bei DefiLlama im Kommentar, der sagt, dass er ungedeckt ist. Ein Coin ohne Beleg ist in einem Pool kein Geld (`isMoney`, `fund-tokens.ts`): USAD/USDT stand mit 51 Mio. $ da, darin lagen 320 USDT.
- **Ein V4-Pool sagt einen Kurs auch ohne einen Cent darin:** Er muss 100 $ auszahlen können, sonst zählt er im Kursleser nicht (`prices.ts`; USDX stand mit 1 statt 0,74 $ da).
- **Eine Antwort im Test, die es so nie gibt, deckt Fehler zu:** Drei Tests spielten DexScreener mit Geld, aber ohne Preis nach. In 9.895 echten Antworten kommt das nicht vor. Antworten abschreiben, nicht ausdenken.
- **Neuer Container:** `e2e/vorbereiten.sh` einmal laufen lassen, auch wenn die Artefakte da sind: `MockV4.sol` und andere eigene Test-Verträge sind sonst nicht übersetzt.
- **Ergebnisse langer Läufe sofort ins Repo:** Der vierte Probelauf (40 Minuten) lag nur in der Sandbox und war mit ihr weg, vergleichen ließ sich der fünfte nur noch mit dem veröffentlichten Verzeichnis.
- **Schweigt ein Teil, darf nicht alles ausfallen:** Antwortete DexScreener auf eine von vielen Anfragen einer Chain nicht, fehlte die ganze Chain, und eine stumme Börse auf Solana nahm die beiden anderen mit. Wer in Teilen fragt, fängt jeden Teil einzeln ab, meldet ihn und behält dessen alten Stand.
- **A Abgleich zweier Geräte** ist fertig. Zwei Regeln daraus: Eine Position verschwindet nur nach **zwei Zeugen** (zwei Knoten oder zwei Blicke im Abstand von 20 Sekunden), nie weil ein Knoten schweigt.
  Und was über das Schließen der App hinweg gelten soll, gehört in den Speicher, nicht in eine Variable: iOS startet die Web-App bei jedem Öffnen neu. Was je Gerät verschieden bleibt (Gewinn seit Beginn, Bots, Verlauf, Favoriten, Einstellungen), ist dem Nutzer am 31.12.2026 gesagt; ob er dafür einen eigenen Abgleich will, hat er noch nicht beantwortet.
- **B Tauschen:** alle Wege wählbar, jeder vorher an der Chain geprobt; ganz gegengelesen. Ein Angebot brauchte 5 s, weil das Handy höchstens vier Anfragen zugleich schickt und die App 240 stellte. **Bei allem, was die App liest, die Zahl der Anfragen zählen, nicht nur die Dauer am Rechner** (`notes/tausch/README.md`, „Das Tempo eines Angebots“).
- **C und D Pools und Token** („Wirklich alles !“, „Wir verlassen uns zu sehr auf coingecko“): Das Verzeichnis-Programm liest jeden Pool aus den Verträgen der DEXe (sechster Probelauf 8.449 statt 4.182), Solana aus den Listen von Orca, Raydium und Meteora (2.541 statt 533), neue Fonds-Token aus den Verträgen der Herausgeber. Die Fonds-Seite nimmt Kurse von DexScreener und Jupiter, das Geld aus dem Verzeichnis; GeckoTerminal nur noch für X Layer.
  **Es läuft noch nicht auf `main`**, erst zusammen mit der App 2.3.3. Regeln, Zahlen, alle Fallen: `notes/pool-suche/README.md`, letzter Abschnitt.
- **Was wie ein Dollar heißt, ist keiner,** bis eine Adresse es beweist: FRAX auf Ethereum (wirklich 0,24 $) galt überall als 1 $, auch in den Bots und der Steuer. Was ein Dollar ist, fragt nur `isDollarAt` (`fund-tokens.ts`), welche Währung ein Coin hat, nur `currencyAt` (`currencies.ts`), beides nach der Adresse, nie nach dem Symbol.
  `src/currency-data.ts` ist erzeugt (`scripts/offene-listen.ts`), Nachweise von Hand in `scripts/waehrungen-hand.ts`. Keine Rubel-Coins (Sanktionen).
- **Ein Preis ist so viel wert wie das Geld auf der kleineren Seite des Pools** (`provenUsd`, `screener.ts`): Ein großer Pool, in dem fast nur ein Token liegt, nannte WYFI 7,41 statt 46,88 $. Kurse aus DexScreener nur über `screener.ts` holen.
- **Eine Zahl, die es nicht geben kann, ist ein Fund:** Drei Pools standen im Probelauf mit bis zu 10²⁶ $. Nach jedem Lauf nach Geld, Handel und APR sortieren und oben nachsehen. Welche Token ein V4-Pool hält, sagt nur die Chain, keine Quelle.
- **DEXe altern, und ein Name sagt nicht, wessen Pool es ist:** Uniswap V3 und V4 gab es auf Arc und HyperEVM seit September; das alte Aerodrome (22 Mio. $) heißt bei DexScreener wie das neue. Vor größeren Releases `uni-vergleich.ts`, `dexe-je-chain.ts` und `fremde-dexe.ts` (fragt jeden weggelassenen Pool nach seiner Fabrik) laufen lassen, alle in `notes/pool-suche/`.
- **Die Münze der Chain** heißt in V4-Pools Adresse null: Kurse nur über `pricedAs` (`pool-numbers.ts`). Auf Arc ist sie USDC und lässt sich nicht einwickeln; solche Pools lässt die App aus (`isUnwrappable`).
- **Probe an einer Chain, von der keine Kopie geht:** `scripts/rehearsal/position.ts <chain> <dex> <pool>` spielt Anlegen, Tauschen, Gebühren und Auflösen in einem einzigen `eth_call` durch, nichts wird gesendet. Code für so einen Aufruf an eine fremde Adresse zu legen, nimmt jeder Knoten der App an, auf allen 14 Chains; `eth_simulateV1` fehlt auf Avalanche, X Layer, HyperEVM und Arc.
- **Gegenprobe:** `scripts/gegenprobe.py` nimmt Änderungen einzeln zurück und sagt, ob ein Test es bemerkt. Es meldete einmal lauter Häkchen, weil gar kein Test gelaufen war; jetzt sagt es das. Jedes Prüfmittel muss sagen, wie viel es geprüft hat und wie weit es ist.
- **Eine Warnung nachlesen, bevor man danach handelt:** Orcas `hasWarning` hielt die App seit 2.1.1 für eine Warnung vor dem Pool. Sie heißt nur, dass Orca einen Token nicht eingestuft hat, auch den echten LINK.
- **Quellen:** DexScreeners `tokens/v1` nennt nur einen Pool je Token (nur für Kurse), alle nennt `token-pairs/v1`; blind ist es für V4 auf Arbitrum, Polygon und OP Mainnet und für ganz X Layer. GeckoTerminal erlaubt 30 Anfragen je Minute und Adresse: nie zwei Skripte zugleich fragen lassen.
- **Volle Läufe der Listen-Skripte** (`token-liste.mjs`, `rwa-katalog.mjs`) ergänzen seit dem 27.12.2026 nur noch. Vorher hätte einer 100 Token und 12 Fonds gestrichen, bloß weil an dem Tag kein Pool gemeldet war. Nach jedem Lauf alt gegen neu vergleichen.
- **Eine leere Antwort von DexScreener heißt nicht „kein Pool“:** Es streicht Pools ohne Handel nach ein bis zwei Tagen und kennt X Layer nicht. Pools eines Token deshalb über `factoryPools` und `PoolPurse` (`src/pool-factories.ts`) lesen.
- **Guthaben** in Bots und Tausch über `SendLock.readNow` lesen: Am Block der eigenen letzten Transaktion allein bleibt eine Minute lang unsichtbar, was danach ging oder kam.

**Die To-do-Liste ist `notes/offene-punkte.md`.** Sie gilt statt aller älteren Listen in `notes/verlauf.md`.

**Früherer Auftrag** (Branch `claude/affectionate-euler-nk5alm`): „Analysiere weitere bots, Verbesserungen …“ (zwei Vorschlagslisten, Messungen in `notes/bot-ideen/README.md`, Abschnitte 11 bis 19), daraus
gewählt: Sparplan-Korb, „das man einfach von allem auswählen kann als etf, Edelmetall, Kyoto, Aktien etc“, gleichmäßig oder individuell, und „Der Lern bot muss aus seinen Fehlern lernen … Zyklen besser
analysieren und mehr Wissen aneignen“. Beides mit 1.70.0 erledigt. Bei den übrigen Vorschlägen ist er „noch skeptisch“: nicht von selbst bauen.
Dauerhaft gilt vom Nutzer: **„Immer direkt mit fixen nicht liegen lassen“** und (25.12.2026) **„Jede Lücke egal wie klein immer direkt fixen / Gar nicht erst beiseite schieben“**: nichts auf eine
spätere Version vormerken, auch keine Schönheitsfehler. Kosten müssen vorher angezeigt werden,
„das es direkt ins Auge fällt“, für alles Neue, was Geld kostet.
**Dem Nutzer nicht wieder „vollständig“ melden,** solange nur einzelne Quellen verglichen sind: Er hatte zweimal recht, dass etwas fehlte.

**Version 2.0.0:** Plan, Vergleich mit MetaMask, beide Fehleranalysen und die Design-Analyse in `notes/version-2.0.md`. „Conan Test“ (`assembleTrial`, eigene applicationId) steht neben der echten App; ihre APK geht nur
über den Chat, nicht ins Repo.
**Geprüft vor 2.1.0 (25.12.2026):** `npm test` 1014, `test:app` 130 ✔ ohne Bildfund und danach `scripts/narrow.mjs` (188 Ansichten auf 344, 360, 412), `test:web` 15, `test:guard` 19, `e2e` 40,
`uniswap`/`pancake`/`sushi` je 11, `uniswap-v4` 15, `algebra` 2, `e2e:solana` 98, 13 Java-Tests, Lint 0, Warnungen 0, Zertifikat, Web-App in WebKit. Die Fork-Proben (`fork:anlegen`, `fork:vaults`) liefen zuletzt vor
2.0.1; am Senden hat sich seitdem nichts geändert (nach 2.1.0 in `trader.ts`, `vaults.ts`, `rebalancer.ts` und `chain.ts` nur Texte, Anzeige und toter Code). Zufallsklicker auf dem neuen Design: fünf normale Läufe, acht mit gestörten Antworten, acht auf 344 Punkten, je 0
Funde; ein Drittel der beschädigten Speicher-Einträge (207 Fälle) ohne Fund. Update-Probe 2.0.1 → 2.1.0 auf dem virtuellen Android 14: Wallet, Verlauf und Protokoll da, 0 Fehler, alle Seiten offen.
**Von hier nicht prüfbar:** Fingerabdruck, echtes Handy, echtes Geld. (KyberSwap und Velora sind seit dem 26.12.2026 erreichbar und auf Kopien von Base und Arbitrum geprüft: `fork:aggregator`.)
**Design (ab 2.1.0):** `notes/design-2.1/README.md`; Regeln unten bei „Stolpersteine“ (Gestaltung).
**„Schnell und komplett flüssig“ (Nutzer, 25.12.2026):** Start 0,7 s auf ein Sechstel gebremst, Scrollen durchgehend 60 Bilder je Sekunde; den Reiterwechsel mit allen Bots misst der App-Test (2.1.0: 57 bis 198 ms je Seite, gebremst). Neues daran messen.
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

**Release-Weg, der sich bewährt hat (1.57.0 bis 2.3.2):** Code committen, `git worktree add --detach <ordner> <commit>`,
dort `node_modules` und die Artefakte aus `e2e/` als Symlinks (`.soldeps`, `metadex-slipstream-public`,
`pancake-artefakte`, `pancake-v3-contracts`, `uniswap-v4-artefakte`, `solana-artefakte`, `algebra-artefakte`), `android/local.properties` und
`android/keystore.properties` als Kopie. Dann `npm run build:web`, `test:app` (eigener `E2E_PORT`, knapp 12 min),
`test:web`, Gradle mit `-Xlint:all --rerun-tasks`, `scripts/release.mjs`, Zertifikat, Commit mit genannten Pfaden (nicht
die Symlinks), Vorfahren-Prüfung, Push auf Branch und `main`. Während ein App-Test läuft, in dessen Ordner kein
`build:web`, auch nicht über Gradle (das baut die Seite selbst neu). Ketten-Tests und App-Test laufen gut nebeneinander.

**Umgebung (01.01.2027, mit `get_environment` nachgesehen):** Jede Session kann in einer anderen laufen, auch am selben Tag: am Anfang nachsehen, statt dieser Liste zu glauben. Diese hier war `env_013qUU7gmuiNfVY6Vp3pkHne`, „Trading-bot-“, mit dem Repo verknüpft. **Dort gesperrt** sind api.jup.ag, api.gopluslabs.io, api.paraswap.io (Velora), `dlmm.datapi.meteora.ag`, `token-icons.llamao.fi`, `sourcify.dev`,
die privaten Knoten (rpc.mevblocker.io, rpc.flashbots.net, rpc.48.club, bscrpc.pancakeswap.finance), api.routescan.io, ipfs.filebase.io, arweave.net und die eigene Web-App. Die folgende Liste galt für die der anderen Session:
**Umgebung (31.12.2026, 16 Uhr UTC, mit `get_environment` nachgesehen):** Es gibt `env_01PqbSQQu9g4NWyDkwmrhwnh`, „Trading-bot-“, persönlich, mit dem Repo verknüpft (die andere, `env_017U…`, ist weg), und die leere „Default“. Umgebungen kamen und gingen am selben Tag: am Anfang nachsehen, welche es ist, statt dieser Liste zu glauben.
Das Setup-Skript legt die Werkzeuge nach `/opt/conan-tools`, dazu `npm ci`, `android/local.properties` und die e2e-Artefakte, aber auf dem Stand von `main`: Auf einem anderen Branch `bash e2e/vorbereiten.sh` noch einmal laufen lassen (`PATH=/opt/conan-tools/tools:$PATH SOLC=/opt/conan-tools/tools/solc-0.7.6`). Der Klon ist gekürzt: Die Zählung fehlender Commits je Branch stimmt darin nicht, dann nach dem Datum der Branches sehen.
**Frei:** DexScreener, GeckoTerminal, CoinGecko, Orca, Raydium, Meteora (`dlmm.datapi.meteora.ag`; `dlmm-api` gibt es nicht mehr, 404), Jupiter (`api.jup.ag`: ohne Schlüssel 5 Anfragen je 10 Sekunden, `lite-api.jup.ag`), GoPlus, KyberSwap, Velora, Merkl, DefiLlama (`yields.llama.fi`, `api.llama.fi`), Relay, Hyperliquid, `app.rwa.xyz`, `sourcify.dev`, die Knoten aller 14 Chains und von Solana, die privaten (`rpc.mevblocker.io`, `rpc.flashbots.net`, `rpc.48.club`, `bscrpc.pancakeswap.finance`), die Logos (`icons.llamao.fi`, `token-icons.llamao.fi`, CoinGecko) und die eigene Web-App.
**Gesperrt:** `api.routescan.io`, `ipfs.filebase.io`, `arweave.net` (Bilder der NFTs), `xstocks.com`, `drpc.org` außer Base und Ethereum, `polygon-rpc.com`. Freigeben mit `update_environment` (der Nutzer bestätigt). `defillama.com` weist Skripte ab (403): nicht umgehen.
Node-`fetch` braucht `NODE_USE_ENV_PROXY=1`, gegen anvil und in `e2e:solana` dazu `NO_PROXY=127.0.0.1,localhost`. Der **Keystore** liegt nirgends in der Cloud: Für ein Release braucht jede Session ihn wieder vom Nutzer.

### 2.3.3 (in Arbeit, Branch `claude/optimistic-pasteur-8b8kwk`): Kein Tausch der Bots ohne Prüfung

Auftrag: „Weiter mit Übergabe und to do Liste“. Aufbau in `notes/entwickler.md` („Neu in 2.3.3“), Liste in `notes/offene-punkte.md` (Punkte 31 bis 39). Was nicht im Code steht:
- **Code vom Vortag noch einmal lesen lohnt sich:** Alles hier fand sich beim Lesen von 2.3.2, kein Test hatte es gezeigt. Gesucht wurde nach derselben Lücke an den Nachbarstellen: „Die Prüfung gilt beim Auflösen“ hieß, dass sie beim Rebalance fehlte.
- **Wer einen Fehler neu verpackt, verliert die Ursache.** `new XError(text)` ohne `cause` macht aus einem stummen Dienst einen Fehlschlag. Immer `silence(error)` (`chain-error.ts`) mitgeben, oder `silentCause(...)`, wo es keinen Fehler gibt.
- **Eine Grenze braucht einen Ausweg:** Die erste Fassung ließ einen Rebalance ohne Ende warten, wenn der Marktkurs eines seltenen Token nicht stimmt. Wer etwas anhält, das Geld aus dem Pool genommen hat, sagt es dem Nutzer und legt fest, wann es weitergeht.
- **Nachgespielte Angebote waren unmöglich gut oder schlecht** (Unit-Tests und `e2e:solana`), weil bisher niemand auf sie sah. Ein Test, der nach einer neuen Prüfung bricht, kann eine falsche Attrappe haben: erst nachrechnen, dann entscheiden.
- **App-Test über den Jahreswechsel:** Er brach zweimal ab, weil das neue Jahr begann und weil der Test in UTC rechnete, der Browser in Berliner Zeit. Jetzt haben beide dieselbe Uhr (`ZONE`). Beim Nachsehen fiel ein Fehler der App daneben auf (gewähltes Jahr der Tabelle ging beim Neuzeichnen verloren).
- **Zwei Schutzregeln auf Solana, die zusammen gelten:** `farDoubt` fragt, ob der Preis des Pools stimmt (sonst bleibt die Position, wie sie ist), `refusal`, ob das Angebot zum Kurs passt. Wer von Hand neu aufstellt oder „Jetzt weiter“ tippt, hat den Preis des Pools gewählt (`job.ownPrice`): Dann gilt er auch für das Angebot.
- **Zwei Stände zusammenführen:** Git meldete 47 Konflikte; die gefährlicheren Stellen meldete es nicht (zwei Fassungen derselben Idee nebeneinander, zwei Schutzregeln, die sich gegenseitig aufhalten). Nach dem Auflösen den Unterschied zu **beiden** Ständen lesen.
- **Geprüft am 31.12.2026, vor dem Zusammenführen:** `npm test` 1251, App-Test ganz bestanden samt 221 schmalen Ansichten auf fünf Breiten, `test:web` 17, `test:guard` 19, `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4`, `algebra` und `e2e:solana` (98) bestanden, 20 Java-Tests, Lint 0, Warnungen 0. Zufallsklicker: fünf Läufe normal, vier schmal, vier mit
  gestörten Antworten (866 gestört), ohne Fund. Update-Probe 2.3.2 → 2.3.3 im Browser bestanden; am Java-Teil hat sich nichts geändert, das virtuelle Handy lief deshalb nicht. Forks nicht wiederholt.
- **Ein Test, der nur einen Pool bewegt, hält den Bot an:** Seit 2.3.3 vergleicht er vor jedem automatischen Rebalance mit den anderen Pools des Paars und dem Marktkurs. In Tests den „Markt“ mitziehen (`besides`, `solMarket`, `moveTo(…, 50)`), nicht den Schutz abschalten.
- **Scheitert nach dem Zusammenführen ein Test, zuerst denselben Test auf dem unveränderten Stand** laufen lassen (Worktree, 20 Sekunden): So war klar, dass es nicht am Zusammenführen lag.
- **Gegenprobe als Skript:** Jede Änderung einzeln in einer Kopie zurücknehmen, mindestens ein Test muss scheitern (29 von 29). Dauert mit den betroffenen Testdateien eine Minute.

### 2.3.2 (released 30.12.2026, Branch `claude/magical-fermi-924d9i`, versionCode 111): Knoten, die nur so tun, Vermittler auf jungen Chains, Tausch ohne Kurs

Auftrag: „Weiter mit den offenen Punkten“: die Proben nachholen, die bei 2.3.1 offen blieben. Aufbau in `notes/entwickler.md` („Neu in 2.3.2“), Liste in `notes/offene-punkte.md` (Punkte 22 bis 30). Was nicht im Code steht:
- **Den Anfang machten die Proben an Kopien echter Chains,** kein Unit-Test: Sie liefen zuletzt vor 2.1.1, weil „sich am Senden nichts geändert hat“. Geändert hatte sich die Welt draußen. Vor jedem größeren Release laufen lassen, mehrere Reihen nebeneinander.
- **HTTP 200 ist keine Antwort,** und Block 0 auch nicht: Störungstexte stehen in `NODE_OWN_TROUBLE` (`chain.ts`). Ein neuer Text gehört dort hinein, nicht in eine zweite Liste.
- **Welche Chains ein Dienst bedient, altert.** Vor größeren Releases einmal mit `npm run check:wege` nachsehen (vergleicht an den echten Chains, sendet nichts) und nicht in der eigenen Liste.
- **Feste Zahlen in Fork-Proben altern** (Beträge, Dauer einer Farm, Tiefe eines Pools): Bricht eine ab, nachsehen, ob die Zahl noch zur Chain passt. Meist lag es daran, aber nicht immer: Zwei Abbrüche waren Fehler der App (Knoten ohne Stand, KyberSwaps Limit).
- **Eine fehlende Zahl darf keine Prüfung abschalten:** Ohne Dollarkurs fielen Warnung und Verlust-Grenze der Bots still weg. Wer eine Prüfung an einen Wert hängt, der fehlen kann, sagt, was dann gilt (`SwapPlan.impact`, `checkImpact`).
- **Arc auf einer Kopie geht nicht** (USDC ist dort ein Teil der Chain selbst, kein Vertrag): nur an der echten Chain simulieren. HyperEVM: `FORK_URL=https://rpc.hyperliquid.xyz/evm`. Robinhood Chain in Stücken, siehe „2.1.1“.
- **Eine Probe, die abbricht, ernst nehmen, auch wenn der Grund bekannt scheint:** „Robinhood hält alte Stände nur kurz“ stimmte, aber HAS fand die App auch einzeln nicht: Der Tausch kannte stille V4-Pools nicht, obwohl sie im eigenen Verzeichnis stehen. Wer Pools eines Token braucht, fragt DexScreener **und** `PoolListing.poolsOf`.
- **Zwei App-Tests und der Klicker laufen nebeneinander,** auch die Messung des Tempos besteht dabei (4 Kerne). Nur das virtuelle Handy braucht den Rechner allein.
- **Ein stummer Dienst ist kein Fehler des Bots, ein stummer Knoten wieder etwas anderes:** `isSilentService` (`no-connection.ts`) für Dienste, `isNoAnswer` (`chain.ts`) für den Knoten. Erst hatte ich beides zusammengelegt: Dann hätte ein Rebalance auf einen toten Server für Rewards gewartet.
- **Antworten in Tests so nachspielen, wie der Java-Teil sie wirklich gibt** (`Http.java`: Anfrage scheitert, kein Status 0). Deshalb fiel seit den ersten Bots niemandem auf, dass sie sich bei fünf stummen Antworten ausschalteten; gezeigt hat es das virtuelle Handy.
- **Hängt das virtuelle Handy beim Start** (adb nach 5 Minuten noch „offline“, sonst nach 90 Sekunden da), einfach neu starten, nicht warten.
- **Geprüft am 30.12.2026:** `npm test` 1232, App-Test sechsmal ganz bestanden samt 221 schmalen Ansichten, `test:web` 17, `test:guard` 19, `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4`, `algebra` und `e2e:solana` (98) bestanden, 20 Java-Tests, Lint 0, Warnungen 0. Zufallsklicker: fünf Läufe normal, zwölf schmal, acht mit
  gestörten Antworten (2.316 gestört), am Ende ohne Fund. Alle Forks (`notes/offene-punkte.md`, Punkt 22). Update-Probe 2.3.0 → 2.3.2 auf dem virtuellen
  Android 14: Tresor, Einstellungen, Verlauf und Bots gleich, jede Seite offen, keine Fehler; danach noch eine Anzeige berichtigt („Fehler 2 von 5“ stand neben „Keine Verbindung“; Unit-Test mit `isFailing`).

### 2.3.1 (released 30.12.2026, Branch `claude/magical-fermi-924d9i`, versionCode 110): Nachahmer, APR und Pool-Verzeichnis nachgeprüft

Auftrag: „Weiter mit den offenen Punkten“. Aufbau in `notes/entwickler.md` („Neu in 2.3.1“), Messungen in `notes/pool-suche/README.md` und `notes/apr-pruefung/README.md`. Was nicht im Code steht:
- **Eine Störung ist keine Absage.** ethers macht aus jeder Fehlerantwort auf einen Aufruf eine `CALL_EXCEPTION`, auch aus „zu viele Anfragen“. 77 echte Pools auf Base fehlten deshalb seit dem 27.12. (90 Tage gesperrt). Ob der Vertrag nein sagt, entscheidet nur `contractSaysNo` (`src/apr.ts`); was lange gilt, muss ein zweiter Lauf bestätigen.
- **`checkedPool` zweimal angewandt muss dasselbe ergeben wie einmal:** erst in der Liste (`renewed`), dann auf der gelesenen Karte (`RangeReader.checked`). PONS/WETH hatte dort 88,8 und dann 7,1 %.
- **Eine neue Regel zuerst an echten Pools ausprobieren.** „Umsatz verwerfen, wenn die Bücher widersprechen“ bestand jeden Test und lag am ersten echten Pool falsch; zurückgenommen (`notes/pool-suche/README.md`, letzter Abschnitt). Nicht wieder bauen.
- **Die Liste einmal nach jeder Spalte sortieren und oben nachsehen.** Nach Geld sortiert standen oben 2,85 und 1,85 Milliarden Dollar, die es nicht gibt (`notes/apr-pruefung/README.md`). Dahinter: Ein Kurs aus einem Pool mit 1,43 USDT, und ein DEX, der bis zum nächsten App-Start fehlte, wenn er einmal schwieg.
- **Ein Test, der ohne die Änderung auch besteht, prüft nichts.** Immer die Gegenprobe machen: Kopie von `src` und `test` ins Scratchpad, Änderung dort zurücknehmen, der neue Test muss scheitern (am 29.12. war einer so geschrieben, dass er nie scheitern konnte).
- **Dieselbe APR bei ±0,5 % und ±10 % ist erfunden** (außer Fables): Am Kurs liegt dann niemand, und die Karte teilte die Gebühren des Tages durch die eigenen 1.000 $ (bis 25.821 %). Jetzt `emptyAtPrice`; Grenze an 2.500 Pools gemessen (`LEAST_AT_PRICE`).
- **Eine Erklärung für eine Abweichung ist erst eine, wenn sie nachgesehen ist:** „Geld neben dem Kurs“ stimmte bei einem von acht Pools; beim Nachsehen fiel der leere Pool auf und dahinter der Fehler darüber.
- **Rückgabewert von Hintergrund-Befehlen,** schon wieder: „exit code 0“ gehörte zum letzten `tail`, der App-Test war abgebrochen. Immer `r=$?` merken und mit `exit $r` enden.
- **Weicher App-Test:** `assert` und `until` nur melden lassen (Kopie im Prüf-Ordner) zeigt alle Stellen auf einmal; 0 Meldungen zählen wie bestanden. Neue Katalog-Daten können Reihenfolgen ändern: im Test nie „der erste ist X“ aus echten Daten.
- **Ein Name beweist nichts, auch nicht gegenüber den eigenen Bildern:** Nachahmer („USDC“ auf Ethereum, zwei „USDT“ auf Base) trugen in der App das Logo des echten Coins, weil die mitgelieferten Logos nach dem Namen gehen. Gefunden nur, weil
  jemand das Logo-Skript las. Wer etwas nach dem Symbol nachschlägt, fragt vorher `isStranger`/`trustedToken` (`fund-tokens.ts`).
- **Eine Regel für Test-Chains lief auf allen Chains:** `PriceOracle.learn` machte jeden Token namens „USDC“ zu 1 $ und zum Maß anderer Kurse. Gefunden beim Suchen nach weiteren Stellen, die nach dem Namen gehen. Nach einem solchen Fund immer
  alle Stellen durchgehen (`grep` nach `isStableSymbol`, `isDollarToken`, `STABLE_SYMBOLS`).
- **Nach jeder Änderung an `prices.ts` oder `rebalancer.ts` auch die Ketten-Tests** (`e2e:uniswap` usw.), nicht nur Unit- und App-Test: Drei von ihnen brachen nach `mayAnchor` ab. Und die Meldung ernst nehmen, statt nur den Test anzupassen:
  „der Bot zeigt 0,00 $, wirklich sind es −153,64 $“ war ein alter Fehler (Schlusswert ohne Dollar-Kurs), den die Tests bis dahin nie sehen konnten, weil ihr „USDC“ immer einen Kurs hatte. `e2e:sushi` läuft seitdem ohne Kurs.
- **Der gefährlichste Fund stand am Ende der Durchsicht:** Positions-Schutz und Stablecoin-Wächter hätten im Ernstfall den echten Token in einen „USDC“ verkauft, der nur so heißt, der Pool-Wechsler eine Position in so einen Pool gezogen. Stellen, an denen ein Bot
  verkauft oder umzieht, zuerst ansehen, nicht zuletzt. Neue Vergleiche nach dem Namen immer mit `isStranger` oder `trustedToken`.
- **Antworten fremder Dienste einmal ganz ansehen:** GoPlus nennt Fälschungen samt Adresse des echten Token (`fake_token`), die App las seit Monaten daran vorbei. Vor dem Einbau an 85 echten Token gemessen: keiner zu Unrecht.
- **Vor einer Behebung nachsehen, ob es sie schon gibt:** Der eingebaute Browser nennt fremde Token längst mit Adresse („ohne Kurs“); eine zweite Kennzeichnung ist wieder draußen (`test/page-tricks.test.ts` hat es gezeigt).
- **Eine Fehlerzeile im Protokoll, die jeder Lauf hat, ist ein Fund:** „Logs auf 999: rate limited“ hieß, dass HyperEVM nie gelesen wurde. Gelöst nicht mit mehr Geduld, sondern mit einer Quelle, die dasselbe ganz weiß (`everyToken`, `notes/pool-suche/README.md`, letzter Abschnitt).
- **Ein Protokoll muss sagen, was fehlt,** zum dritten Mal: BNB Chain fiel aus einem Probelauf ohne ein Wort heraus (`if (!span) return`). Nach jedem Lauf der Action die Chains in der Zeile „Logs der Chains“ zählen.

- **Wer nach einem Fehlschlag sofort vergisst, dass er gefragt hat, fragt ohne Ende:** Die Fonds-Seite suchte ohne Netz mit jedem Zeichnen an den Factorys aller Chains (Prozessor durchgehend voll, wenige Zeichnungen, deshalb sah `kreis` nichts; aufgefallen
  nur, weil ein Klick hing). `kreis` misst jetzt auch die Rechenzeit. Und das Gegenteil ist genauso ein Fehler: „beim nächsten Start der App wieder“ heißt bei dieser App Wochen (Token der Bridge). Richtig ist: nach einer Minute wieder, angestoßen von `keepFresh`.
- **Ein Fund des Klickers lohnt auch, wenn er harmlos aussieht** („nichts mehr zum Tippen da“, weil die Seite neu lud): Dahinter wartete „Wallet entfernen“ still auf den Durchgang des Bots, bei trägen Knoten minutenlang. Wer die App dann schloss, hielt den
  Schlüssel für gelöscht. Was nach einer Bestätigung noch dauert, zeigt jetzt `leaving` (`ui.ts`), und das Warten hat eine Grenze.
- **Ein Klick, den der App-Test nicht loswird, ist einer, den auch der Nutzer nicht loswird:** „Aktualisieren“ in der langen Pool-Liste zeichnete mit jeder Quelle neu, 5 bis 8 mal je 0,3 bis 0,8 Sekunden am Stück. Zuerst sah es nach einem Wackler aus (allein ging der Klick durch);
  gezeigt hat es erst ein Mitschnitt der langen Aufgaben im Browser. Neue Hintergrund-Leser zeichnen deshalb über `updateInTurn`, nie über `update`.
- **Ein stummer Knopf im Klicker führte zu einem teuren Fehler daneben:** „50 % ETH“ sagte nichts, wenn die Chain schwieg. Beim Lesen der Nachbarn: `Number('')` ist 0, also hieß „Keinen“ beim Bezahlen „der erste Token der Liste“. Nie `liste[Number(select.value)]` ohne Prüfung auf ''.
  Der Weg „Mit einem anderen Token bezahlen“ stand bis dahin in keinem App-Test.
- **`allInnerTexts` liest in zwei Schritten:** Zeichnet die App dazwischen neu, fehlen die Zeilenumbrüche. Der App-Test ersetzt es deshalb an einer Stelle.
- **`e2e:solana` vor jedem Release laufen lassen,** auch ohne Änderung an Solana: Es holt frische Daten der Chain. Diesmal fehlte einer Attrappe eine neue Methode, und GLDx/USDC hatte fast kein USDC mehr (der Test schiebt den Kurs jetzt dorthin, wo Geld liegt).
- **„0 Funde“ kann heißen, dass nichts geprüft wurde.** Der Zufallsklicker traf bei offenem Fenster die Seite dahinter (1 von 45 Klicks kam an), mindestens seit 2.1.1: Was unten bei 2.1.1 bis 2.3.0 über seine Läufe steht, gilt nicht für Fenster und
  Formulare. Aufgefallen nur, weil zwei Läufe genau dieselben Schrittzahlen hatten. Seitdem sagt jeder Lauf, wie viele Klicks ankamen, und `stoerung`, wie viele Antworten gestört waren. Wer ein Prüfmittel baut, lässt es melden, wie viel es geprüft hat.
- **Aufträge der Fehlersuche gehören in einen Ordner im Repo** (`e2e/suche/…`): Außerhalb lädt tsx eine zweite Kopie von `haken.ts`. Schalter deshalb nur über `ctx`.
- **Geprüft am 30.12.2026:** `npm test` 1206, App-Test ganz bestanden samt 220 schmalen Ansichten auf fünf Breiten, `test:web` 17, `test:guard` 19, `e2e:solana` 98, `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4` und `algebra` bestanden, 18 Java-Tests, Lint 0, Warnungen 0.
  Zufallsklicker normal, schmal und mit gestörten Antworten; `kreis` über 28 Seiten; 648 beschädigte Speicher-Einträge: am Ende ohne Fund. Update-Probe 2.3.0 → 2.3.1 im Browser bestanden (Tresor gleich, nichts verloren, jede Seite offen), auf dem virtuellen Android
  nicht wiederholt: Am Java-Teil hat sich nichts geändert.
- **Schmal heißt auch 360:** Auf Fonds- und Aktienkarten stand dort seit 2.1.0 „502,1 Mi…“, und `narrow.mjs` meldete „jeder Text ist lesbar“, weil es nur nach Rand und Farbe sah. Es sucht jetzt auch abgeschnittene Zahlen und zerrissene Wörter, auf fünf Breiten.

### 2.3.0 (released 27.12.2026, Branch `claude/exciting-clarke-eofqga`, versionCode 109): alle Pools suchen, Geld arbeitet bis zum Kauf, Steuer-Hinweis

Auftrag: „Ich habe immer noch das Gefühl das nicht alle Pools gefunden werden und die apr immer noch nicht passen … Mehr Pools wie wspyx/usdg Pool auf ink / Man muss auch selektieren können ob man farming token verdient oder mir Gebühren /
Bitte gib alles“. Aufbau in `notes/entwickler.md` („Neu in 2.3.0“), die Suche samt ihren blinden Stellen in `notes/pool-suche/README.md`. Was nicht im Code steht:
- **Er hatte recht:** 342 Pools fehlten, danach noch einmal 90, in denen gerade niemand handelte. **Lehre: Eine Suche, die vom eigenen Katalog ausgeht, findet nie, was dem Katalog fehlt.** Weiter gilt: nicht „vollständig“ melden.
- **Schweigen ist keine Antwort,** wieder: `poolsOfPair` machte aus einem stummen Knoten „kein Pool“, der erste ganze Lauf hatte deshalb still Lücken. Und die Liste der Gegenstücke kam aus den Pools, die schon bekannt waren: USDT auf BNB Chain fehlte.
- **Das Verzeichnis** baut die GitHub Action `pool-verzeichnis.yml` auf `main` mehrmals am Tag (rund 35 min; GitHub startet weit seltener, als der Plan sagt) auf den Zweig `pool-daten`. Fehlt es, fragt die App bei einer Suche nach einem Fonds die Factorys selbst.
- **Eine lange Pool-Liste kam nicht zur Ruhe:** Jedes gelesene Paket zeichnete die ganze Seite neu; bei 211 Pools brauchte ein Tipp auf „Aktualisieren“ bis zu 10 Sekunden. Jetzt wartet `RangeReader.notify` fünfmal so lang, wie das letzte Zeichnen dauerte. **Lehre: nachmessen, ob eine Behebung wirkt.** Die erste Fassung
  maß nur das Bauen der Seite, nicht das Anordnen und Malen (drei Viertel der Zeit), und der App-Test blieb am selben Tag noch einmal an derselben Stelle hängen.
- **DexScreener verzählt sich beim Geld in manchen Pools** (GMEc auf Base: 323 $ statt 210 Tsd. $). Über den Inhalt entscheidet im Verzeichnis die Chain (`withHeld`). Zuerst hieß es „der Knoten war überlastet“: plausibel und falsch. Fehlt etwas, bis zur einzelnen Zahl nachsehen.
- **Geprüft am 27.12.2026:** `npm test` 1171, App-Test ganz bestanden samt 217 schmalen Ansichten (344, 360, 412) ohne Bildfund, `test:web` 17, `test:guard` 19, `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4`, `algebra` und `e2e:solana` (98) bestanden, Java-Tests, Lint 0, Warnungen 0.
  Zufallsklicker: fünf Läufe normal, acht schmal, vier mit gestörten Antworten; `kreis` über 28 Seiten; 648 beschädigte Speicher-Einträge: ohne Fund. Update-Probe 2.2.0 → 2.3.0 auf dem virtuellen Android 14 bestanden (Tresor, Einstellungen, Bots, Verlauf gleich, jede Seite offen).
- **Der App-Test räumt hinter sich auf:** Er schrieb nach dem Steuer-Teil leere Monate zurück, die es vorher nicht gab, und „Wallet entfernen“ meldete sie als nicht gelöscht. Vor der Suche in der App nachsehen, ob der Test selbst die Spur gelegt hat.
- **Bilder ansehen lohnt sich weiter:** Die Rückfrage „1.000 kann zweierlei heißen“ stand noch da, als der Betrag längst berichtigt war (`openDialog` nimmt sie jetzt beim Tippen weg). Kein Test hatte danach gesehen.

### 2.2.0 (released 26.12.2026, Branch `claude/exciting-clarke-eofqga`, versionCode 108): Browser mit Tabs, Gewinnmitnahme, Sparplan verkaufen, Euro, NFTs

Aufbau in `notes/entwickler.md` („Neu in 2.2.0“). Was nicht im Code steht:
- **Den Auszahlplan (Punkt 6) wollte der Nutzer nicht** („Verstehe den usecase vom auszahlbot nicht wirklich“): nicht wieder vorschlagen. Weitere Bot-Ideen sind gemessen (`notes/bot-ideen/README.md`, 20 bis 26); empfohlen nur
  „Geld arbeitet bis zum Kauf“ und ein Steuer-Hinweis; beides hat er am 27.12.2026 beauftragt, released mit 2.3.0.
- **NFTs:** ipfs.io liefert seit dem 21.09.2026 nichts mehr an Programme (deshalb Filebase); Blockscout steht hinter einer Abfrage gegen Programme: nicht umgehen. Server einzelner Sammlungen fragt die App bewusst nie
  (IP und Wallet), dann steht „Bild auf fremder Seite“ da. Ein Explorer sagt nur, was einmal kam; ob es noch da ist, sagt die Chain.
- **Fund der Probe auf dem virtuellen Handy, den kein Test zeigte:** Arweave leitet ohne „https:“ weiter (`//name.arweave.net/…`), die App folgte dem nicht, also kein Bild von Arweave. Die Tests hatten die Antwort so nachgespielt,
  wie man sie erwartet. Lehre: Antworten fremder Dienste für Tests abschreiben, nicht ausdenken. Und mit genau den Kopfzeilen fragen, die die App schickt: Auf `Accept: application/json` packt Arweave die Weiterleitung
  in eine eigene JSON-Antwort (`nft-book.ts` fragt deshalb mit `*/*`).
- **Der Zufallsklicker fand wieder etwas,** das kein geschriebener Test sah: Im Verlauf einer Solana-Position stand „Fehler“ über „Fehler: …“ (`afterTitle`). Dazu beim Ansehen der Handy-Probe: Bei offenem Browser las ein
  Vorleseprogramm die App dahinter vor (`Layers.java` ordnet jetzt Seite, Browser und Sperre).
- **Die App konnte stehen bleiben** (mindestens seit 2.0.0, bis 2.1.1): Hielt ein Portfolio-Trader echtes Geld im Wallet, fragte die Übersicht nach einer Minute im Kreis nach dessen freiem Geld. Die Antwort war schon da, änderte nichts,
  zeichnete aber neu, und das ohne Pause: kein Tippen mehr, der Speicher lief voll. Gefunden nur, weil die Update-Probe eine Seite lang offen ließ. Der Verdacht fiel zuerst auf die Browser-Engine, weil der Debugger nicht anhielt
  (das Ausklappen des Speichers dauerte zu lange); mit mehr Geduld zeigte er die Schleife. Behoben in `refreshReserveShown`, dazu `Breather` als Sicherung für jede solche Schleife und `kreis` als Suche danach.
- **Geprüft am 26.12.2026:** `npm test` 1093, App-Test samt 206 schmalen Ansichten (344, 360, 412) ohne Bildfund, `test:web` 16, `test:guard` 19, `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4`, `algebra` und `e2e:solana` (98) bestanden, Java-Tests, Lint 0,
  Warnungen 0. Zufallsklicker: zehn Läufe normal, vier schmal, acht mit gestörten Antworten. Update-Probe 2.1.1 → 2.2.0 auf denselben Daten bestanden (Tresor, Token, Positionen, 15 Bots, Einstellungen gleich). `kreis` über 28 Seiten: keine zeichnet sich im Kreis. Am Senden der Positionen hat sich nichts geändert, die Forks liefen deshalb nicht neu. Auf dem virtuellen Android 14 Browser, Tabs, Vorleser und Bilder bestanden
  (`notes/virtuelles-handy/`): Ein ✘ dort war zweimal ein echter Fehler und zweimal eine falsche Messung (das „langsame“ Bild lag schon im Speicher). Vor einem Umbau die Messung prüfen.
- **Virtuelles Handy:** nimmt nur APKs mit dem Wegwerf-Schlüssel (`notes/virtuelles-handy/README.md`) und ist etwa 300-mal langsamer: Ein ✘ kann bloß Zeitablauf sein, dann den Schritt einzeln wiederholen.

### 2.1.1 (released 26.12.2026, Branch `claude/exciting-clarke-eofqga`, versionCode 107): Durchsicht der ganzen App, APR je Range, Plan der Trader

Aufbau in `notes/entwickler.md` („Neu in 2.1.1“). Gefunden und behoben, was kein Test gezeigt hatte:
- **Falsche Angaben im Fonds-Katalog:** CMC20 stand mit 94 % BCH da (richtig: 70 % BTC, 0,3 % BCH), fünf weitere Körbe zeigten nur die Teile, die zufällig einen Kurs hatten. 25 Fonds in der falschen Gruppe (ein Optionsfonds auf
  Strategy unter „Anleihen“), ein Short mit Hebel −2 auf US-Anleihen ohne Hebel-Warnung. „S&P 500“ fand Nasdaq-Fonds. Lehre: Erzeugte Daten brauchen eine Gegenprobe (Summe des Korbs gegen den Preis des Token), nicht nur einen Lauf ohne Fehler.
- **Nach einem Ausfall blieb eine Zahl weg,** solange sich auf der Seite sonst nichts änderte: Vieles wird nur beim Zeichnen angefordert. Jetzt fragt `keepFresh` alle 15 s nach. Neue Quellen, die beim Zeichnen lesen, dort eintragen.
- **Solana:** Nach einem automatischen Rebalance stand bis zu 10 Minuten „Umsatz des Pools gerade nicht lesbar“, obwohl alles gelesen war.
- **Ohne Netz nach einem Neustart** fehlten Paar, Verlauf und die richtige Nummer einer Position; die Summe zählte geschlossene und weggeschickte Positionen mit ihrem alten Wert weiter mit. Karten von Positionen, die es nicht mehr gibt, boten weiter
  Compound und Umzug an und nannten einen Tagesverdienst (EVM und Solana, jetzt `isGone` an beiden Stellen).
- Dazu Kleineres: abgeschnittene Zahlen am Diagramm, Zeilenumbruch zwischen Zahl und Einheit, Meldungen, die nach dem Erledigen stehen blieben, Fachwörter, Farben gegen die Regel.
- **Kein Fund** beim Lesen von Senden, Signieren und Tresor und bei `npm audit`.
- **Danach („alles was noch offen ist fixen“):** `Turns` in `jupiter.ts` hält Jupiters Limit ein, `turnedAway` in `aggregator.ts` trennt „Störung“ von „kein Weg“, `token-logo-data.ts` (erzeugt mit `scripts/token-logos.ts`) füllt fehlende Logos.
  Lehre: Ein Skript, das eine Datei erzeugt und sie zugleich über die App liest, hält beim zweiten Lauf alles für vorhanden und schreibt sie leer. Das alte Ergebnis immer übernehmen und bei deutlich weniger Einträgen abbrechen.
- **Vaults behielten unbemerkt Geld ein** (7 von 194, alle IPOR, bis 2,5 % rein und raus): Die Fork-Probe hatte es seit Monaten in ihrer Ausgabe stehen („eingezahlt 0,05, zurück 0,04925“) und meldete ✔. Lehre: Beträge in den Ergebnissen lesen,
  nicht nur die Häkchen. Jetzt `VaultInfo.cost`: große Anzeige im Formular, die Bots lassen solche Vaults aus.
- **„Lern bot und Portfolio bot haben … kaum oder gar keine trades gemacht“ (Nutzer, 26.12.2026):** kein Fehler. Mit echten Tageskerzen und dem ganzen Ablauf (`BotRunner`, auch mit tagelang schlafendem Handy) nachgespielt: Bitcoin unter allen
  drei Schnitten seit 13.11., der Lern-Trader durfte nicht kaufen, der Portfolio-Trader kaufte zweimal klein. Die Karte sagte es nur nicht. Darauf der Nutzer: „Es muss gerade bei den bots eine Strategie bzw. Ein Plan vorliegen“, daher der
  Kasten „Plan“ (`bot-plan.ts`). Jeder neue Bot, der wartet, sagt, worauf (Kurs, Datum), nicht nur, dass er wartet.
- Dabei gefunden: Der Portfolio-Trader übersprang einen Vault für immer statt einen Tag (`state.skip` wurde nur beim Zins-Optimierer aufgeräumt), und auf dem Papier zählten Zinsen von Vaults, die er mit echtem Geld auslässt.
- **KyberSwap auf Kopien einer Chain** nur über echte Pools (`e2e/fork-aggregator.ts`): Preise von Market-Makern gelten einen Block lang, auf der Kopie scheitern sie, an der echten Chain gingen 13 von 13 durch.
- **Geprüft am 26.12.2026, letzter Stand:** `npm test` 1047, `test:app` 132 ✔ und 193 schmale Ansichten, `test:web` 15, `test:guard` 19, `e2e` 40, `uniswap`/`pancake`/`sushi` je 11, `uniswap-v4` 15, `algebra` 2, `e2e:solana` 98, 13 Java-Tests,
  Lint 0, Warnungen 0; die Forks siehe `notes/offene-punkte.md`, Teil 0. Update-Probe 2.1.0 → 2.1.1 auf dem virtuellen Android 14 bestanden. Zufallsklicker:
  fünf Läufe normal, vier schmal, vier mit gestörten Antworten, 621 beschädigte Speicher-Einträge, ohne Fehler der App (ein „geht nicht auf“, während `apksigner` lief; einzeln 27-mal wiederholt: kein Fund).
- **Eine Grenze im Test, die reißt, ist oft ein Fund:** „21 Abfragen bei DexScreener“ (erlaubt 20) kam daher, dass die neuen Pool-Zeilen jeden Pool einzeln fragten. Jetzt fragt `RangeReader` (`ahead`) alle gezeigten Pools einer Chain auf einmal.
- **„Ich will die echten apr je Range sehen / So muss ich es erst über mehr öffnen“ (Nutzer, 26.12.2026):** Mit 2.1.0 war die APR je Range hinter das Aufklappen gerutscht, vorn stand groß der Pool-Schnitt. Lehre für jede Vereinfachung:
  Was der Nutzer zum Entscheiden braucht, bleibt auf der zugeklappten Zeile. Dazu eigene Auswahl für DEX neben der für die Chain; Näheres in `notes/design-2.1/README.md`.
- **Der Zufallsklicker neben einem Gradle-Bau** meldet Reiter als „geht nicht auf“ (3 Sekunden Frist): dann allein wiederholen und in der Seite messen, nicht mit der Uhr von Playwright.
- **Der App-Test fand beim zweiten Umbau, was die Vorschau nicht zeigte:** (1) `loadBalances` zeichnete mit `update(true)` jede Seite neu, auch die Pool-Liste. `update(true)` nur nach einem Tippen; was im Hintergrund fertig wird, `update()`.
  (2) Ein Pool, dessen Lesen einmal scheiterte, blieb 10 Minuten ohne APR je Range (`RangeReader.retry`), und schwieg nur DexScreener, fehlte die Pool-Prüfung genauso lang (`liveMissing`). (3) Der Kasten „Pools mit Ertrag“ lief aus
  dem Bild: Wer ein Bauteil in eine andere Karte setzt, sieht sich alle Stellen aufgeklappt an, nicht nur die Liste.
- **„Gerade nicht lesbar“, das nie vergeht, hat einen Grund:** Orca warnt selbst vor manchen Pools (`hasWarning`, 21 der 250 größten). Die App ließ sie still weg und meldete „gibt es nicht (mehr)“. (Am 31.12.2026 gemessen: Die Warnung
  gilt nie dem Pool, sondern heißt, dass Orca einen Token nicht eingestuft hat, auch den echten TAO, LINK oder AAVE. Seit 2.3.3 wird dort angelegt, `unrated`; gesperrt bleiben nur Splash-Pools, `shut`.)
- **Robinhood-Kopie (4663):** Der öffentliche Knoten hält alte Stände nur wenige Minuten. In einem Stück bricht `fork:anlegen` ab, je DEX (`FORK_DEXES=…`) und je Tausch (`FORK_SWAPS=…`) einzeln mit `FORK_DEAL=1` geht alles durch. Aero geht auf
  einer Kopie dort nie (`fee()` fragt Arbitrum-Systemverträge), an der echten Chain schon.
- **Fallstrick beim Prüfen:** Endet ein Befehl auf `; echo …`, ist sein Rückgabewert der von `echo`. Einmal deshalb zu früh „durch“ gemeldet; seitdem zählt das Ende des Protokolls.

### 2.1.0 (released 25.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 106): neues Design

Aufbau in `anleitung/positionen.md` („Aufbau der App“) und `notes/entwickler.md` („Neu in 2.1.0“), Entwurf in `notes/design-2.1/`. Was nicht im Code steht:
- **Der Umbau fand vier alte Fehler,** die kein Test gezeigt hatte: Das Tausch-Formular setzte sich bei jedem Lesen der Guthaben (etwa jede Minute) auf den ersten Token zurück, ein danach getippter Betrag galt dann
  einem anderen Coin (jetzt `swapDraft`; ein Betrag bleibt nie bei einem anderen Token stehen, auch auf Solana, HyperCore und Bridge). Schwieg Jupiter, nahm ein Token, den niemand
  kennt (das NFT einer Position), oder der Fehler einer fremden Anfrage allen anderen Namen und Kurse („Kurse gerade nicht lesbar“; jetzt `info`/`ask` in `solana-wallet.ts`). „Pro Tag“ zählte Positionen außerhalb ihres Bereichs mit. Ein ausgeschalteter Bot sagte nicht, dass er noch Geld hält
  (`stillHolds`).
- **Gefunden wurde der erste über einen Wackler im App-Test** („30 USDC getauscht“): Statt neu zu starten, die Meldung ernst genommen („execution reverted“ ohne Grund = `deposit` am Test-WETH, also 30 ETH). Seitdem
  druckt der App-Test bei einem Abbruch, was die Chain abgelehnt hat.
- **Weicher Probelauf:** Beim großen Umbau hilft eine Kopie des App-Tests, in der `assert` und `until` nur melden statt abzubrechen; ein Lauf zeigt dann viele Stellen auf einmal. Daneben läuft der strenge.

### 2.0.1 (released 25.12.2026, Branch `claude/affectionate-euler-nk5alm`, versionCode 105): Fehlersuche von A bis Z

Aufbau in `notes/entwickler.md` („Neu in 2.0.1“), Regeln daraus unten bei „Stolpersteine“. Was nicht im Code steht:
- **Wichtigster Fund:** Brach das Netz beim Absenden ab oder beendete Android die App zwischen Absenden und Bestätigung, galt der Vorgang als gescheitert oder unklar. Eine Kurs-Order kaufte nach 30 Minuten noch
  einmal, von Hand sendete man leicht doppelt. Gefunden beim Lesen, kein Test hatte es bemerkt; jetzt prüft es der App-Test (`lostAnswers`).
- **Beträge mit genau drei Nachkommastellen** in Sparplan, Kurs-Order und „Bleibt im Wallet“ las der Bot seit 1.64.0 tausendfach (nur das Limit je Aktion bremste). Dem Nutzer gesagt; er sollte seine Bots ansehen.
- **Steuer:** Die Jahresfrist zählt nach ganzen Tagen (§§ 187, 188 BGB), nicht nach Stunden.
- **Suchmittel, die sich gelohnt haben:** ein Zufallsklicker durch die App des App-Tests (normal, auf 344 Punkten, mit einem Drittel gestörter Antworten), jeder Speicher-Eintrag auf neun Arten beschädigt, ein Profil der
  ersten Sekunden, und vor allem jede Stelle lesen, an der nach einer bestätigten Transaktion noch etwas scheitern kann.

### Ältere Versionen und Übergaben

Alles bis 1.70.2 (Inhalt, Messungen, Befunde an der Chain, Prüfungen, alte Übergaben und To-do-Listen) steht unverändert in
**`notes/verlauf.md`**. Die Datei ist groß: nicht ganz lesen, sondern darin suchen (`grep -n "1.36.0" notes/verlauf.md`, ein
DEX- oder Bot-Name, ein Fehlertext), bevor du etwas an einem Teil änderst, der dort beschrieben ist, oder etwas neu
misst. Verweise unten wie „siehe 1.9.0“ meinen Abschnitte dort.

### Releases und Branches

- Released wird auf `main`. **Vor jedem Release und vor jedem Push auf main** prüfen, ob main weitergelaufen ist und ob ein
  anderer Branch Commits hat, die hier fehlen (parallele Sessions haben schon dieselbe Versionsnummer gebaut):
  `git fetch origin; for b in $(git branch -r | grep -v HEAD); do n=$(git rev-list --count HEAD..$b); [ "$n" -gt 0 ] && echo
  "$b $n"; done`.
- Bekannt und **bewusst nicht** übernommen (alte Zwischenstände, Inhalt später anders released; letzter Commit in Klammern):
  `claude/festive-ramanujan-5i6cty` (958e23f, 3 Commits), `claude/hopeful-euler-lexxz8` (0a0cdc3), `claude/lucid-hawking-861ivi` (ad304eb),
  `wip-mehrere-chains` (262048b), `claude/peaceful-darwin-288356` (a8dab54, Zwischenstand zu 1.68.0). **Der Nutzer will sie gelöscht haben** (31.12.2026); aus der Cloud lehnt GitHub das Löschen ab (403), er kann es auf der Seite „Branches“ selbst.
- **Nie löschen:** `pool-daten` ist das veröffentlichte Pool-Verzeichnis, `fables-daten` der Daten-Spiegel für die Web-App (`fables-spiegel.yml`): beide lesen die installierten Apps.

## Umgebung einrichten (Cloud-Sandbox)

Hinweis: Welche Umgebung es gerade gibt und was sie freigibt, steht oben unter „Umgebung“; nachsehen mit `get_environment`. Node-`fetch` braucht in der Sandbox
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
- `src/app/ui.ts`: Oberfläche mit fünf Reitern (seit 2.1.0): Übersicht, Positionen, Finden (Pools, Vaults, ETFs, DEXe),
  Swap (Tauschen | Solana | HyperCore | Bridge), Bots. Seiten ohne eigenen Reiter stehen in `PAGES`: DEXe (gehört zu
  Finden), Verlauf und Optionen (Uhr und Zahnrad auf der Übersicht, `returnTo` führt zurück). Dazu `icons.ts`
  (SVG-Symbole), `log-text.ts` (Protokolltext) und `web/style.css` (Design-System).
  - `position-card.ts`: Teile der Positionskarte für EVM und Solana (Kopf, Balken `rangeBar`, `positionStats`), dazu
    `moreSection` („Mehr“: wird erst beim Öffnen gebaut, bleibt über das Neuzeichnen offen) und `headButton` (die ganze
    Zeile eines Pools, Vaults oder Fonds klappt auf).
  - `range-apr-ui.ts`: APR je Range an Pool-Zeilen (`rangeStrip`), in Dialogen (`liveRangeStrip`) und auf Range-Tasten (`rangeChoice`); `swap-boxes.ts`: Tausch-Felder für Solana und HyperCore.
  - `home-tokens.ts`: eine Token-Liste für EVM, Solana und HyperCore; `sameCoin` fasst nur zusammen, was an der Adresse
    als echt bekannt ist.
  - `bots-ui.ts`: Liste (`groups`, `botRow`) und je Bot eine Seite (`show`, `leave`; auch `'new'` und `'peg'`).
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
- `src/currency.ts` (Dollar oder Euro in der Anzeige), `src/plan-book.ts` und `src/app/plan-sale-ui.ts` (Sparplan verkaufen), `src/nfts.ts`, `src/app/nft-book.ts`, `src/app/nft-ui.ts`, `src/solana/nft.ts`, `src/solana/nft-transfer.ts` (NFTs).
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
  `SwapAggregator`; `CHAINS` = wo er Angebote macht), `turns.ts` (Limits fremder Dienste), `velora.ts` (Velora/ParaSwap), `relay.ts`/`bridge.ts`/`bridge-ui.ts`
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
  - BrowserPane (Tabs: BrowserTab, Ziehen: PullWebView, Aussehen: Look), Gateways/Pictures (Bilder der NFTs), EngineHost, Storage, Notifications.
- `e2e/lokaler-test.ts`: Szenarien gegen echte Aero-Verträge auf anvil. Dazu gehören S (Stake-Schalter) und T (enge Stable-Range, fremder Trade zwischen Swap und Mint → Nachlegen, Rest ohne Rebalance eingezahlt).
- `e2e/uniswap-test.ts`: Uniswap V3 auf anvil (U1 Rebalance über das Startkommando, U2 Compound, U3 Status), mit
  `E2E_DEX=pancake-v3` bzw. `sushi-v3` dieselben Szenarien für PancakeSwap und SushiSwap.
- `e2e/uniswap-v4-test.ts` (V1–V5 auf anvil mit echten V4-Artefakten) und `e2e/uniswap-v4-fork.ts` (Base-Fork).
- `e2e/app-test.ts`: die App in Playwright mit `fakeNative` (dort auch `lockStatus`, `setLock`, `authenticate`,
  `httpRequest` → `__apiRequest` mit nachgespieltem Relay und KyberSwap).

## Stolpersteine

- **Was ein Dollar ist (ab 2.3.3):** nur `isDollarAt` und `listedDollar`, nach der Adresse; der Name zählt nur auf einer Test-Chain. Neue Vergleiche mit „USDC“ oder `isStableSymbol` sind fast immer ein Fehler. Soll ein Test-Token als Dollar gelten, braucht der Test `wrappedGas` oder eine Adresse aus der Liste.
- **Kurse fremder Dienste (ab 2.3.3):** nur über `screener.ts` (`provenUsd`, `isUnpriced`, `priceUnknown`), nie `priceUsd` direkt lesen.
- **Kursfragen an Quoter (ab 2.3.3):** laufen gebündelt (`quoters.ts`, höchstens 10 je Aufruf); V4-Pools mit Hook einzeln. Die Quoter kommen von selbst aus `dexes.ts`; einer, dessen Antwort vom Absender abhängt, muss dort (`isQuote`) heraus.
- **Ein DEX mit mehreren Verträgen (ab 2.3.3):** Listen für den Nutzer über `SHOWN_DEX_IDS`/`shownDex`, Abfragen an Verträge über `DEX_IDS`.
- **Beträge anzeigen (ab 2.2.0):** Gerechnet und gespeichert wird in Dollar; wer Geld schreibt, geht über `money`/`compactUsd` (sie zeigen auf Wunsch Euro, `currency.ts`), Eingaben über `fromShown`. Bots, ihre Grenzen und Hyperliquid
  bleiben in Dollar (`dollarText`). Token-Mengen über `tokenText` (`numbers.ts`), höchste Kosten über `mostText` (`wallet-home.ts`).
- **Bekannte Namen (ab 2.3.1):** Kommt ein großer Coin dazu, gehört sein Symbol in `FAMOUS` (`fund-tokens.ts`); fällt dabei ein echter, aber nicht gelisteter Token auf (Brücke, Binance-Kopie), in `HAND_COINS` (`scripts/weitere-token.mjs`), mit
  Nachweis. Neue Vergleiche: `token-liste.mjs --nur-neue` (mit `npx tsx`) ergänzt nur.
- **NFTs (ab 2.2.0):** Eine Position ist auch ein NFT: `isPosition` hält sie vom Senden ab (Verträge aus `DEX_IDS`, neue DEXe kommen von selbst dazu; bei Solana nach dem Namen). Bilder nur über `/bild?src=` (Android `Gateways.java`, Web-App `sw.js`, beide mit derselben Liste).
- **Browser (ab 2.2.0):** Alles, was zu einer Seite gehört, steht am `BrowserTab`, nicht am `BrowserPane`; eine Antwort geht an den Tab, der gefragt hat, auch wenn gerade ein anderer vorn ist.
- **Texte (nach 2.1.0):** `append` in `dom.ts` klebt Zahl und Einheit in jedem Text zusammen (geschütztes Leerzeichen): nie `textContent` mit einer Beschriftung vergleichen, sondern über die Stelle oder ein Attribut gehen.
  Dollar kurz nur über `compactUsd`, im Pool über `dollars`. Farbe einer Zahl über `toneOf` (nach dem geschriebenen Vorzeichen: 0 % ist weder grün noch rot). Eine Meldung, die auf „…“ endet, gilt als unterwegs und verschwindet mit der nächsten.
- **Suche nach Fonds und Token (nach 2.1.0):** über `searchWords`/`matchesWords` (`search.ts`), neue Begriffe in `RWA_THEMES` (`rwa.ts`). Nie nach Buchstaben mitten im Wort suchen, solange das Wort kurz ist.
- **Position ohne Netz:** Was die Karte ohne Antwort der Chain zeigen soll, gehört in `Slot.saved` (`engine.ts`) bzw. `SolanaSlot.pair`. Zählt etwas als Geld oder bietet etwas zum Tun an, vorher `isGone` fragen (`engine.ts` und `SolanaPositions.isGone`).

- **Gebühr eines Pools anzeigen (ab 2.3.1):** nur über `pipsText` (`uniswap-v4.ts`): Stablecoin-Pools nehmen 0,0005 %, mit zwei Stellen stand „0 %“ da.
- **Nie im Kreis zeichnen (ab 2.2.0):** Wer beim Zeichnen etwas nachliest und danach neu zeichnen lässt, braucht ein eigenes Mindestalter, das die Antwort auch wirklich erfüllt, und eine Wartezeit nach einem Fehlschlag. Eine zwischengespeicherte
  Antwort, die für die Seite schon zu alt ist, dreht sich sonst ohne Ende. `Breather` (`breather.ts`) bremst das und meldet „Die Seite zeichnet sich ohne Pause immer wieder neu.“ als Fehler; der App-Test schlägt darauf an. Suche: `e2e/suche/auftraege/kreis.job.ts`.
- **Gestaltung (ab 2.1.0):** Eine Hauptfarbe: Blau (`--accent`, gefüllt `--accent-fill`, Schrift `--accent-ink`) ist alles, was man antippt. Grün und Rot nur für Gewinn und Verlust, Gelb nur für Warnungen; APR, TVL und
  andere Zahlen, die etwas nur versprechen, sind weiß. Flächen ohne Rand und Verlauf. Karten zeigen das Wichtigste, der Rest liegt hinter „Mehr“. **Immer sichtbar bleiben Kosten, Limits und Warnungen**, auch an einer
  zugeklappten Zeile (`feeStrips`, `pool-note`, Hebel, Emittent). Was mit echtem Geld handelt, steht getrennt von dem, was nur rechnet (`withRealMoney`: ein Lern-Trader unter Level Trader zählt nicht dazu).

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
- **Reiter und Seiten im App-Test** (seit 2.1.0): `gotoTab` kennt die fünf Reiter und dazu `'DEXe'`, `'Pools'`, `'Verlauf'` und
  `'Einstellungen'` (geht den Weg des Nutzers). Bots: `openBot(id)` öffnet die Seite eines Bots, `gotoTab('Bots')` führt immer zur
  Liste. Alles hinter „Mehr“ und aufklappbare Zeilen öffnet der Test von selbst, sobald es da ist (`MutationObserver` im
  Init-Skript); `showClosed(true)` zeigt die Seite ohne Antippen.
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
- **Pool-Finder-Selektoren:** APR je Range auf der Zeile `.range-strip .range-cell`, Range-Tasten beim Anlegen `.range-chips button` (Zeile 1 die Range, Zeile 2 die APR). Gruppen sind `.segmented.groups button`, Zeitraum `.segmented.windows`, Auswahl-Chips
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

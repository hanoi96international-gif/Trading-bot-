# Offene Punkte (Stand 01.01.2027, released ist 2.4.1)

Zusammengeführt aus allen Übergaben in CLAUDE.md, der README, den Notizen und dem Code. Jeder Punkt ist gegen den
Stand im Repo geprüft; Erledigtes aus alten Listen steht hier nicht mehr.

## 0. Aufträge des Nutzers, die gerade laufen

**Foto: hohe „Tauschkosten beim Rebalance“ bei einem Stable-Paar** („Wie ist das bei stables möglich ????“, Nutzer, 02.01.2027). Ursache am Code und an echten Pools eingegrenzt, **noch nichts geändert**:
- [ ] **Keine Obergrenze für die Kosten des Tauschs im eigenen Pool.** Die Slippage schützt nur gegen Änderungen nach dem Angebot, nicht gegen ein schlechtes Angebot; `MIN_RANGE_SHARE` (0,9) lässt bis zu 10 % durch, `e2e` U4 erlaubt 3 %. Gemessen mit `notes/tausch/stable-kosten.ts` (372 $ je Tausch, 421 Stable-Pools, 02.01.2027): In 109 kostet die schlechtere Richtung über 0,5 %, in 100 über 1 %, in tiefen Pools 0,01 bis 0,06 %. Über KyberSwap kosteten USDC/EURC und USDC/USDT auf Base rund 0,01 bis 0,05 %; schweigt es (6 s) oder scheitert es, tauscht der Bot ohne Grenze im eigenen Pool.
- [ ] **`OFF_MARKET` (2 %) ist für Stables zu grob.** Schiebt jemand den Kurs eines dünnen Pools um 1 %, stellt der Bot dort neu auf; der Unterschied zum Markt steht dann als Tauschkosten da (`recordSwapCost` rechnet gegen den Kurs des Pools).
- [ ] Offen, welcher der beiden Wege es beim Nutzer war: Das sagt das Protokoll (Zeilen „Tausche … gegen mindestens …“). Dieselben zwei Stellen auf Solana prüfen.
- [ ] Entscheidung des Nutzers: Was tut der Bot, wenn der Tausch zu teuer ist? Eine Wartezeit vor dem Rebalance hat er früher abgelehnt.

**Foto „Angehalten: Auf Ink gibt es … keinen Uniswap V3-Position-Manager“** und **„Bei Bridge sind base ink etc. Weg“** (Nutzer, 01.01.2027), beides released mit 2.4.1:
- [x] Ink: Der Knoten zeigte die Chain am Block 0. Eine leere Antwort zählt jetzt nur noch von einem Knoten, der einen Block nennt; ein Vertrag, den die App selbst nennt, hält nie mehr eine Position an.
- [x] Inks Ersatz-Knoten war abgeschaltet (niemandem fiel es auf, weil der erste immer ging): ersetzt, ebenso bei Polygon; Arc hat jetzt drei.
- [x] Bridge: Relay hatte nach einem Angriff auf sich selbst alle Chains abgeschaltet und schaltet sie nach und nach wieder ein. Die App nennt sie jetzt mit Namen und fragt von selbst nach.
- [ ] **Robinhood Chain hat weiter nur einen Knoten.** Geprüft und verworfen: thirdweb (weist fast jede Anfrage ab). dRPC und PublicNode bieten die Chain nicht an.
- [ ] Idee, nicht gebaut: ein zweiter Anbieter für die Bridge. Fällt Relay aus, geht heute gar nichts.

**„Wenn ich von empfohlen auf apr 24hr Wechsel oder so macht er das nicht oder dauert ewig / Pools mit apr laden dauert auch ewig“** (Nutzer, 01.01.2027), released mit 2.3.4:
- [x] Die Reihenfolge wechselt nach 0,1 s, die APR je Range steht nach 3 bis 10 statt nach 20 bis 35 Sekunden (`notes/tempo/README.md`).
- [ ] Noch schneller ginge es mit dem Kurs aus dem Pool selbst statt der Suche über alle DEXe (Idee dort, nicht gebaut).

**Byreal und PancakeSwap auf Solana in die App** (2.4.0, Aufbau und Fallen in `notes/entwickler.md`, „Neu in 2.4.0“):
- [x] Anlegen, Rebalance, Compound, Auflösen an den echten Programmen (`e2e/solana-clmm-test.ts`).
- [x] An den echten Diensten ausprobiert, und dabei war das meiste falsch: PancakeSwap antwortet auf 1.000 Pools mit einem Fehler (höchstens 100), nennt den Preis andersherum als Raydium und legt die Liste woanders hin; Byreals Server weist ganze Länder ab. Jetzt kommen Byreals Pools aus der Chain.
- [x] 59 Pools von Byreal und 38 von PancakeSwap kämen heute ins Verzeichnis; die Nachahmer oben in PancakeSwaps Liste nicht.
- [ ] Die Adresse, unter der Byreal einen einzelnen Pool zeigt, ist nicht belegt (die Seite weist die Cloud ab): Der Link führt auf die Startseite.

**Aufträge vom 30.12.2026, released mit 2.3.3** (01.01.2027, versionCode 112, Branch `claude/nifty-lovelace-vqaopp`).
Messungen, Zahlen und Gründe: `notes/pool-suche/README.md`, `notes/tausch/README.md`, `notes/aktien-etf/README.md`, `notes/herausgeber/README.md`; Aufbau: `notes/entwickler.md`, „Neu in 2.3.3“.

**„Weiter mit Übergabe vom 01.01.27 / Alles offenen abschließend fixen und dann released“** (Nutzer, 01.01.2027):
- [x] Beide Stände zusammengeführt (47 Konflikte), `job.ownPrice` auf Solana.
- [x] **App-Test** streng ganz durch: 293 ✔ und 235 schmale Ansichten; Bilder angesehen.
- [x] **Java-Tests, Lint, Warnungen:** 20 Tests, 0, 0; Zertifikat stimmt.
- [x] **Gegenproben** `alle.sh` ganz: 669 ✔, jede Änderung bemerkt ein Test; danach 8 dazu (`tausch-zweischritt`, `fonds-reihe`).
- [x] **Release 2.3.3.** Der erste Lauf des neuen Verzeichnis-Programms auf `main` (01.01.2027, 05:46 UTC) brauchte 45 Minuten und fand, was der siebte Probelauf fand: 8.369 Pools auf den EVM-Chains und 2.537 auf Solana, jede Chain dabei, mit dem Code der App gelesen.
- [x] Auch ein geplanter Lauf ist von selbst durchgelaufen (01.01.2027, 13:24 UTC, 43 Minuten, auf dem neuen Zwischenstand): 8.379 Pools auf den EVM-Chains, alle 14 dabei, 2.553 auf Solana, obenauf nur echtes Geld.
- [x] Der erste Lauf mit Byreal und PancakeSwap (gestartet durch das Release 2.4.0, fertig 14:20 UTC): PancakeSwap mit 38 Pools drin, **Byreal fehlte**, weil GeckoTerminal eine von fünf Fragen abwies. Jetzt fragt das Programm jeden Teil einzeln nach (acht Runden, je eine Minute Abstand), und ein stummer Teil lässt nur seine Pools beim alten Stand (`PartlySilent`, `scripts/solana-verzeichnis.ts`).
- [x] Der Lauf danach (01.01.2027, 15:07 UTC, 41 Minuten): Byreal mit 59 und PancakeSwap mit 39 Pools drin, keine Nachahmer obenauf; 8.375 Pools auf den EVM-Chains, 2.649 auf Solana, alle 14 Chains dabei.
- [x] **Ketten-Tests, `e2e:solana`, `test:web`, `test:guard`, `check:privat`, `check:hyperliquid`, `check:wege`** bestanden.
- [x] **Verzeichnis ausgewertet** (`ohne-verzeichnis.ts`, `fremde-dexe.ts`, Stichprobe aus `blanks`), siebter Lauf: 8.376 Pools auf den EVM-Chains, 2.538 auf Solana, gesichert in `notes/pool-suche/lauf7/`.
- [x] **Fonds-Seite und Tausch an echten Daten gemessen** (`notes/aktien-etf/README.md`, `notes/tausch/README.md`).
- [x] **Listen erneuert:** Token-Liste (1.994 statt 1.858), Fonds-Katalog, Währungen, Logos; verloren ging nur wA7A5 (Rubel, gewollt).
- [x] **Zufallsklicker:** fünf Läufe normal, vier schmal, vier mit gestörten Antworten, 639 beschädigte Speicher-Einträge, `kreis` über alle Seiten: einziger Fund „1e99“ (Punkt 50); auf dem letzten Stand noch einmal neun Läufe ohne Fund.
- [x] **Update-Probe 2.3.2 → 2.3.3** im Browser und auf dem virtuellen Android 14: Tresor gleich, nichts verloren, jede Seite offen, keine Fehler.
- [x] **Kopien der Chains:** Anlegen auf jeder Chain, von der eine Kopie geht, auch die neuen DEXe, dazu Farmen, Vaults, Bridge, Merkl und Hook.

Dabei gefunden und behoben:
40. **Rewards:** Ging das Angebot von KyberSwap oder Velora für die Rewards nicht durch, blieb der ganze Ablauf daran hängen, beim Rebalance mit dem Geld im Wallet. Jetzt tauschen die eigenen Pools, oder die Rewards bleiben für das nächste Mal liegen.
41. **Kurs trotz Staub:** Hatte der einzige Pool eines Token kaum Geld und stimmte sein Preis mit dem Markt überein, galt keiner von beiden („unbekannt“ bei der APR der Rewards, BLACK und NOVA).
42. **Gekauft, aber nicht verkäuflich:** Was von Hand über zwei Schritte durch einen Pool mit teurem Hook gekauft wurde (SIPHON auf Ink), ließ sich über denselben Weg nicht verkaufen. Jetzt geht es, und der Weg zeigt die Gebühr des Hooks. Lehnt ein Hook schon die Preisabfrage ab, nennt die Meldung ihn.
43. **Fonds-Seite:** Der erste volle Bildschirm brauchte 14,7 Sekunden, weil die einzelnen Nachfragen am Ende der Schlange standen; jetzt 4,2.
44. **Proben mit leeren Häkchen:** Einige Proben an Kopien meldeten „bestanden“, ohne bei dem genannten DEX etwas angelegt zu haben. Jetzt scheitern sie dann.
45. **Rechner-Bot:** Ein doppelt zugestelltes Strg+C galt als „sofort abbrechen“. Und vier Skripte importierten Namen, die es nicht mehr gibt (`test/script-imports.test.ts` prüft das jetzt).
46. **Token-Liste mit blinden Flecken:** USDfr (2,7 Mio. $ in einem Pool) fehlte, weil CoinGecko den Coin in keiner der abgefragten Kategorien führt. Jetzt liest das Skript alle Stablecoins und nimmt das Geld auch aus dem Verzeichnis: DexScreener kannte von syrupUSDG auf Arbitrum (989 Tsd. $) und SolvBTC auf Ink keinen Pool. Dazu der uruguayische Peso (wUYU).
47. **Ein Dollar für 97 $:** FDUSD stand auf Ethereum an einem Tag mit 97 $ da und hätte damit seinen Status als Dollar verloren. Ein Kurs ab 2 $ sagt etwas über den Pool, nicht über den Coin (`NO_INTEREST`).
48. **Keine Aktie ohne Emittent:** StoxFi und andere Projekte aus CoinGeckos Kategorie „Aktien“ kamen als Aktie in die Liste; ohne bekannten Emittenten gelten sie als Krypto und stehen im Protokoll.
49. **Fonds-Katalog und die Grenze von 30:** DexScreener nennt höchstens 30 Pools je Token, der Rest fiel still weg (auf Solana einer mit 36.700 $). Der Katalog liest jetzt auch das Verzeichnis: 378 statt 315 Pools, auf Solana 114 statt 96.
50. **„1e99“ im Sparplan** (Zufallsklicker): galt neben dem Feld als Zahl und lief aus dem Bild. Speichern ließ es sich nie.
51. **Die weite Suche brachte Müll mit:** Ein zweiter Lauf hätte USDA („500 Mio. $“ gegen 4 USDC), pmUSD (0,31 $), Basis Cash (0,0008 $) und den Rubel-Coin A7A5 als 1 $ aufgenommen. Jetzt zählt nur Geld auf beiden Seiten des Pools, ein neuer Dollar muss 0,90 bis 1,10 $ kosten, und Rubel-Coins sind draußen, auch wA7A5, das schon in der Liste stand.
52. **Ein kaputter Dollar als „Index“:** Neutrinos USDN (0,015 $) heißt bei CoinGecko jetzt „Index Token“ und stand nach dem neuen Katalog bei den Bots zur Wahl. Was seinen Dollar verloren hat, bieten sie nicht mehr an.


**In dieser Session erledigt (31.12.2026 mittags):** die neun fehlenden Tests zu den Gegenproben; Bridge und Anlegen zeigen Beträge in der gewählten Währung; schweigt DexScreener bei einem Teil der Token oder eine Börse auf Solana, fällt nicht mehr alles andere mit aus; Fonds-Seite mit Kursen von DexScreener und Jupiter statt GeckoTerminal, das Geld aus dem eigenen Verzeichnis; fünfter Probelauf;
Pools ohne Namen und die Liste des alten Velodrome auf Ink und Unichain; Anleitung zu Fonds, Steuer (Dollar-Coins) und Tausch.

**Branches** (31.12.2026 alle 48 angesehen). Der Nutzer will die nicht übernommenen löschen lassen („Alles was nicht übernommen wird löschen“): Das sind `claude/hopeful-euler-lexxz8`, `claude/lucid-hawking-861ivi`, `wip-mehrere-chains`, `claude/peaceful-darwin-288356` und `claude/festive-ramanujan-5i6cty`. **Aus der Cloud ging es nicht** (GitHub-Zugang der Session: 403, ohne Grund); sie stehen alle noch da.
Er kann sie auf der Seite „Branches“ des Repos selbst löschen. Dort fehlt dann nichts, was die App heute kann. **Nie löschen:** `main`, `pool-daten` (das veröffentlichte Verzeichnis) und `fables-daten` (Daten der Web-App). 36 weitere alte Branches stecken ganz in `main` oder hier: nur auf seine Antwort hin löschen. Offene Pull Requests gibt es keine.

**Beim Nutzer:** ob er einen Abgleich für das will, was je Gerät verschieden bleibt (unten, A); das Löschen der fünf Branches (die 36 übrigen kann er mit weglöschen, wenn er will); der Keystore noch einmal, falls eine andere Session das Release macht.

**C. Alle Pools, alle Währungen, Aktien, ETFs, Rohstoffe, Metalle, Körbe** („Es fehlen so viele Pools / Bei stables fehlen die ganzen ausländischen Währungen / CHF, gbp, ausd etc etc. / … / Gib dieses Mal dein bestes und löse das“, „Sind die ganzen Pools und alle Fremdwährungen eingebaut ?“,
„ETFs und Aktien fehlen ebenso noch / Stelll bitte endlich sicher dass wirklich alle Pools gefunden werden / Und wenn ich alle sagen meine ich alle / Fremdwöhrngen, Aktien, Rohstoffe, Edelmetall, krypto baskets. Etf etc / Wirklich alles !“)

*C1. Pools auf den EVM-Chains*
- [x] Jeder Pool jedes DEX der App direkt aus dessen Vertrag (`scripts/pool-scan/`); Änderungen A bis F im Programm. **Sechster Probelauf: 8.449 Pools und 2.541 auf Solana, veröffentlicht sind 4.182 und 533.**
- [x] Neue DEXe: Uniswap V3 und V4 auf Arc und HyperEVM, CommunityV3 (Ethereum), SushiSwap (Robinhood Chain), Agni (Mantle), das alte Aerodrome (Base, drei Verträge) und Velodrome (OP Mainnet, Ink, Unichain). Jeder am echten Knoten durchgespielt (Anlegen, Tauschen, Gebühren, Auflösen; nichts gesendet). Alle 14 Chains nach fremden DEXen durchgesehen, auch nach der Fabrik.
- [x] Die zwei zugesagten Vereinfachungen im Finder: 51 statt 90 ms.
- [x] Fehler bei Kursen und Geld: Kurse aus einseitigen Pools (WYFI 7,41 statt 46,88 $), Pools mit erfundenen Milliarden, leere V4-Pools, verlassene Pools weit neben dem Markt.
- [x] Avalanche: StateView, Quoter und Router von Uniswap V4 stehen nicht in Uniswaps Liste, gelten aber: Byte für Byte derselbe Code wie auf Base, Ethereum, Arbitrum, BNB Chain und Polygon, derselbe PoolManager wie in der Liste. `uni-vergleich.ts` prüft das jetzt mit (braucht das Repo Uniswap/contracts, lesbar über `add_repo`); alle anderen Chains stimmen (31.12.2026).
- [x] Zweifelhafte Pools nachgesehen (31.12.2026): BTC.b/cbBTC auf Ethereum `0x9c25d738109f…` ist echt (BTC.b hat dort denselben Eigner, Router und dieselbe Kasse wie LBTC von Lombard; 85 BTC.b und 15 cbBTC liegen darin); USDM/USDT ist echt (11,6 Mio. USDT), PRIME/USAT auf Avalanche auch; USAD/USDT nicht (oben Punkt 2). V4-Pools: Das Geld nach den Ticks und bei DexScreener stimmt bei 1.621 von 1.687 auf 5 % überein; die übrigen verwaltet ein Betreiber, der die Liquidität alle paar Minuten verschiebt (Ink: Summe je Token nie mehr, als im PoolManager liegt).

*C2. Solana*
- [x] Alle Pools von Orca, Raydium und Meteora mit ihren eigenen Zahlen: 2.689 statt 533. Suche nach einer eingefügten Solana-Adresse. Leere Einträge von DefiLlama fallen weg.
- [x] Die alten Pools, die fehlen (noch 8): alle Splash-Pools von Orca, bei denen sich kein Bereich wählen lässt; das Verzeichnis nennt sie mit diesem Grund. tGBP/USDC ist der echte (DefiLlama nennt genau diesen Vertrag im Programm von tGBP). Raydium-Pools mit Gebühr nur in einem Token (239 der 807 im Verzeichnis, 16,6 Mio. $) und mit steigender Gebühr (241): Die App rechnet und zieht sie genau ein, seit dem 31.12.2026 zwei davon in `e2e:solana` (SPCX/USDC, SPY/USDC).
- [x] **Byreal und PancakeSwap auf Solana** (2.4.0, oben unter 0).

*C3. Fremdwährungen*
- [x] 289 Verträge in 26 Währungen an der Adresse erkannt, mit Wechselkurs; Gruppe „Stables“ mit Auswahl der Währung.
- [x] **Was ein Dollar ist, sagt überall nur noch die Adresse** (Kurse, Bots, Wächter, Steuer, Vaults, Finder, Solana). Vorher galt FRAX auf Ethereum, wirklich 0,24 $, als 1 $: Guthaben zu hoch, Bots hielten es für einen Stablecoin, die Steuer-Übersicht ließ den Verkauf aus.
- [x] Bilder der Währungen auf 344, 360 und 412 angesehen, auch mit 15 Währungen in der Reihe (01.01.2027). Kandidaten ohne Nachweis: `notes/herausgeber/README.md`, „Währungen ohne Nachweis“.

*C4. Aktien, ETFs, Metalle, Rohstoffe, Körbe* (`notes/herausgeber/README.md`)
- [x] Neue Token an den Büchern, Fabriken und Wallets der Herausgeber erkannt (`scripts/herausgeber.ts`, `neue-token.ts`): 108 gelernte Token im Verzeichnis. FQI und FMUSK mit Hinweis auf den jungen Anbieter. Die Listen-Skripte übernehmen gelernte Token (`scripts/gelernte-token.ts`) und sind am 01.01.2027 gelaufen: 137 Token mehr in der Liste, Fonds-Katalog mit 378 statt 315 Pools.
- [x] Metalle, Rohstoffe und Krypto-Körbe ohne Beweis: weggelassen, Gründe je Token in `notes/herausgeber/README.md`, „Braucht noch einen Beweis“ (14 von 17 haben gar keinen Pool, der ins Verzeichnis käme). Tests für OpenStocks, Dinaris verpackte `.dw` und die Art „vor dem Börsengang“ stehen (`test/neue-token.test.ts`).

*C5. Nachweis statt „vollständig“*
- [x] „Was auf jeder Chain gefunden wurde“ in der Hilfe des Finders: wie viele Pools es gibt, wie viele in der Liste stehen, warum der Rest fehlt.

**D. Weg von CoinGecko, alle Quellen** („Wir verlassen uns zu sehr auf coingecko und das halte ich für keine gute Lösung“, „21shares hat meiner Meinung nach auch ETFs und Aktien Token auf DEX genauso wie Robin hood und Coinbase etc / Ich bin mir sicher du hast immer noch nicht alle Quellen“): Quellen sind die Chains und die Herausgeber, CoinGecko und GeckoTerminal nur noch Gegenprobe.
- [x] 21Shares nachgesehen: gibt selbst keine Aktien- oder ETF-Token aus, nur verpackte Coins; sein Bitcoin-ETF ist als Dinari-Token in der App. Die acht größten Herausgeber sind alle dabei.
- [x] Pools kommen aus den Verträgen der DEXe, neue Fonds-Token aus den Verträgen der Herausgeber. CoinGecko sagt nur noch, ob ein fremder Token anderswo als Coin geführt wird.
- [x] Fonds-Seite: Kurse von DexScreener und Jupiter, das Geld aus dem eigenen Verzeichnis; GeckoTerminal nur noch für X Layer, das DexScreener nicht kennt.
- [ ] Hängt noch daran: `scripts/token-liste.mjs`, `scripts/weitere-token.mjs` (Liste der Coins), GeckoTerminals Seiten in `src/pool-sources.ts` und `src/app/dex-pages.ts` (dort, wo DexScreener blind ist, gibt es keine andere Quelle für den Umsatz).

**B. Tauschen: Alternativen wählen, V4 und Hooks** („Bei den swap wird zwar der beste Weg vorverlegt aber es müssen auch die Alternativen ausgewählt werden können / Ich hatte oft Probleme beim swap mit hooks oder v4 Pools“). `notes/tausch/README.md`.
- [x] Alle Wege wählbar, jeder vorher an der Chain geprobt, nächster Weg nach einem Fehlschlag, Warnung vor Token, die man nicht mehr verkaufen kann. Ganz gegengelesen. Ein Angebot auf Base dauert 1,5 statt 5 s.
- [x] An echten Chains gemessen (alle 14, Zahlen: `notes/tausch/README.md`, oben) (`scripts/rehearsal/v4-tausch.ts` mit dem Weg der App).
- [x] Das erste Angebot nach dem Start: auf Base und Ethereum 0,5 statt 1 bis 5 s, HyperEVM 3 bis 4 statt 6 bis 7 s (ab 2.4.0, `notes/tausch/README.md`).

**A. Zwei Geräte, ein Stand** („Wenn ich die selbe wallet auf der iOS Web App und auf einem android Gerät verwenden müssen beide den selben Stand anzeigen / Wenn ich die Web os App auf dem iPhone öffne werden alte Positionen angezeigt und es wird nicht korrekt synchronisiert“)
- [x] Die App vergleicht beim Start, beim Zurückkommen, beim Ziehen und jede Minute mit den Chains (`src/app/wallet-look.ts`, `Engine.compare`): Verschwundenes geht nach zwei übereinstimmenden Zeugen, Neues kommt dazu, eine Nachfolgerin übernimmt die Aufzeichnung, Bots folgen ihr. EVM und Solana. App-Test auf 185bdac ganz bestanden.
- [x] Der App-Test prüft auf der Karte der neuen Position, dass dort nicht „letzter vor …“ steht (im weichen Lauf ohne Meldung).
- [ ] Am 31.12.2026 gesagt und gefragt, Antwort steht aus: Was die Chain nicht weiß, bleibt je Gerät verschieden (Gewinn seit Beginn, Bots, Verlauf, Favoriten, Einstellungen). Frage: ob er dafür einen eigenen verschlüsselten Abgleich will (Daten gingen dann über fremde Server: seine Entscheidung) oder ob die Sicherungsdatei reicht. Nicht von selbst bauen.

**Geprüft (31.12.2026):** `npm test` 1.481 von 1.481 und Typprüfung auf b521c03; `e2e`, `uniswap`, `pancake`, `sushi`, `uniswap-v4` und `algebra` nach den Punkten 1 bis 3; alle Listen mit Gegenproben; weicher App-Test auf 7f30638 (zwei Meldungen, beide lagen an erfundenen Antworten im Test und sind behoben).
**Noch nicht gelaufen:** strenger App-Test, `test:web`, `test:guard`, `e2e:solana`, Java-Tests und Lint, Forks, virtuelles Handy, Zufallsklicker. **Nicht „vollständig“ melden.**

**2.3.2 ist seit dem 30.12.2026 veröffentlicht** (Punkte 22 bis 30 unten). **2.3.1 seit demselben Tag** (alles unten ab „Nachgesehen am 29.12.2026“, das die App betrifft). **2.3.0 seit dem 27.12.2026** („1-4 umsetzen“, Nutzer, 27.12.2026).

**„Ich habe immer noch das Gefühl das nicht alle Pools gefunden werden und die apr immer noch nicht passen / … / Mehr Pools wie wspyx/usdg Pool auf ink / Man muss auch selektieren können ob man farming token verdient oder mir
Gebühren / Bitte gib alles“** (Nutzer, 27.12.2026). Er hatte recht: 342 Pools fehlten. Was fehlte, warum, was die App jetzt tut und wo sie weiter blind ist: `notes/pool-suche/README.md`. **Nicht „vollständig“ melden.**

Fertig, released mit 2.3.0:
- Eigenes Pool-Verzeichnis: Ein Programm auf GitHub sammelt die Pools. Der letzte Lauf vor dem Release fand 3.244 Pools, davon 1.056 mit einem Fonds, einer Aktie oder einem Metall (erster Probelauf am selben Tag: 886), auch solche, in denen gerade niemand handelt.
- Neue Fonds- und Aktien-Token kommen ohne App-Update dazu; die Bots kaufen sie erst nach einem Update (Coinbase-Token sofort, ihre Adresse beweist sie).
- Token-Liste ganz neu gelesen: 61 Token mehr, keiner weg. Fonds-Katalog: kein Fonds fehlte, 13 Pools mehr. Volle Läufe streichen nichts mehr.
- Die Karte eines Fonds sagt, wie der Token auf einer Chain heißt (wSPYx auf Ink), und die Suche findet ihn so.
- Auswahl „Alle / Nur Gebühren / Mit Farming-Token“; APR an 193 Pools über einen Tag geprüft.
- „Geld arbeitet bis zum Kauf“ und der Steuer-Hinweis vor Verkäufen (Auftrag „Alles was noch offen ist der Reihe nach abarbeiten“, 27.12.2026).
- Bots lesen das Guthaben am neuesten Block: Was gerade weg- oder dazukam, sahen sie vorher bis zu einer Minute nicht.

- Seiten „DEXe“, „Optionen“ und „Verlauf“ hängen nur noch an dem, was sie zeigen (der strenge App-Test fand „DEXe“ dreimal in 6 Sekunden neu gezeichnet, ohne dass sich etwas änderte).

**Nachgesehen am 29.12.2026** (Branch `claude/magical-fermi-924d9i`, Einzelheiten in `notes/pool-suche/README.md`, „Wie oft es läuft“):
1. Das Verzeichnis entsteht auf `main` ohne Fehler (sechs Läufe, zuletzt 3.341 Pools, 1.110 davon mit Fonds, Aktie oder Metall), aber GitHub startet nur alle 6 bis 11 Stunden statt alle drei. Die Action steht jetzt öfter im Plan und läuft nur weiter, wenn sie fällig ist.
2. Gefunden und behoben: Die Suche in den Aufzeichnungen der Chains stand auf BNB Chain und HyperEVM seit dem ersten Lauf still, und das Protokoll sagte nichts davon.
3. **Beides wirkt erst, wenn es auf `main` ist** (geplante Läufe nimmt GitHub nur von dort). Danach nachsehen: Kommt etwa alle drei bis fünf Stunden ein Verzeichnis, und nennt das Protokoll offene Blöcke auf einer Chain in zwei Läufen hintereinander?
   Den Push auf `main` nach einem sauberen Probelauf hat der Nutzer am 29.12.2026 erlaubt („Ja“).
   **Seit dem 29.12.2026 auf `main`, zwei Läufe ohne Fehler:** 3.408 und 3.426 Pools, 64 der zu Unrecht abgelehnten zurück, jede Chain steht im Protokoll, keine mit offenen Blöcken in beiden Läufen.
   **Noch gefunden und behoben:** 77 echte Pools auf Base fehlten seit dem 27.12., weil „zu viele Anfragen“ als „andere Bauart“ galt (`notes/pool-suche/README.md`, „Zu Unrecht abgelehnt“); und BNB Chain fiel im ersten Probelauf ohne ein Wort aus der Log-Suche.
4. `scripts/token-liste.mjs` zählt weiter nur, was DexScreener meldet; Token, die nur stille Pools haben, kommen über das Verzeichnis (`neue-token.ts`) in die App.
5. Jahreswechsel geprüft: 40 Testdateien mit verstellter Uhr (Neujahr 2027, 29.02.2028) ohne Fund; der Steuer-Teil nimmt im neuen Jahr den zuletzt gelesenen Euro-Kurs.

6. **Die APR auf der Karte passte bei einigen Pools nicht zur Liste** (PONS/WETH auf Ramses: 88,8 % in der Liste, 7,1 % auf der Karte): Die Gebühr der Chain wurde beim zweiten Blick noch einmal abgezogen. Behoben, dazu nennt die Karte jetzt die Gebühr, die der Pool selbst nennt (vorher bei 112 von 2.922 Pools eine andere), und
   winzige Gebühren stehen nicht mehr als „0 %“ da (`notes/apr-pruefung/README.md`, „Der zweite Blick“). Released mit 2.3.1.

7. **Falsche Milliarden in der Pool-Liste und Kurse aus leeren Pools** (`notes/apr-pruefung/README.md`, „Milliarden, die es nicht gibt“): behoben, ebenso ein DEX, der nach einem Start ohne Netz bis zum nächsten App-Start in den Kursen fehlte. Released mit 2.3.1.
8. Token-Liste und Fonds-Katalog neu gelesen, nichts verloren, die neuen Token gegen ihre Chain geprüft. Gebrückte und gestakte Coins (BTCB und ETH auf BNB Chain, stETH, rETH, LBTC, sUSDe …) fehlten bisher ganz, weil sie bei CoinGecko in
   eigenen Kategorien stehen; Mantle und HyperEVM kannten nicht einmal ihre eigenen Hauptmünzen als „geprüft“. Released mit 2.3.1.
9. **Nachahmer auf Solana:** 841 von 1.372 Token in den Solana-Pools des Pool-Finders sind bei Jupiter nicht geprüft, darunter Dutzende, die BTC, USDT oder MONERO heißen. Das steht jetzt auf der Karte und im Formular vor dem Einzahlen (vorher
   nur beim Tauschen). Released mit 2.3.1.
   Auf den EVM-Chains (30.12.2026): 22 Token in 3.881 Pools heißen wie ein großer Coin und standen in keiner Liste. Acht davon sind echt (UNI und MATIC auf BNB Chain, UNI und PAXG auf Polygon …; an Eigentümer, Brücke oder CoinGecko nachgesehen)
   und stehen jetzt in der Token-Liste, vor den anderen warnt die App. Dabei gefunden und behoben: Nachahmer bekamen das Logo des echten Coins (die mitgelieferten Bilder gehen nach dem Namen); der Tausch in einen Token per Adresse
   warnte auf den EVM-Chains vor gar nichts, auch nicht vor einem unverkäuflichen; schwieg Jupiter, stand in der Wallet bei jedem Solana-Token „nicht geprüft“. GoPlus nennt Fälschungen in einem
   eigenen Feld (`fake_token`, samt Adresse des echten), das die App nie gelesen hatte: Jetzt legt sie dort nichts an und kauft nichts. Gemessen: drei Fälschungen erkannt, keiner von 85 echten Token der Liste betroffen.
10. **Stille Pools** fielen aus dem Verzeichnis, obwohl Geld darin lag, und V4-Pools ohne Quelle fehlten ganz: behoben (`notes/pool-suche/README.md`, „Was in einem stillen Pool liegt“).
11. **Erfundene APR, wenn am Kurs gerade niemand liegt** (26 von 3.523 Pools, bis 25.821 % für jede Range): behoben (`notes/apr-pruefung/README.md`, „Niemand am Kurs“). Released mit 2.3.1.
12. **Alles durchgesehen, was einen Token nur am Namen erkennt** (30.12.2026). Am schwersten wog: Positions-Schutz und Stablecoin-Wächter hätten im Ernstfall den echten Token in einen „USDC“ getauscht, der nur so heißt, und der Pool-Wechsler (nur mit „Auch auf anderen Chains“) hätte einen Pool damit als besseren angesehen.
   Die ersten beiden tauschen dann jetzt nichts, der Wechsler zieht nur noch zu Token, die eine Liste kennt. Außerdem: Ein
   Nachahmer galt überall als 1 $, stand beim Auflösen ununterscheidbar neben dem echten, konnte beim Umzug eines Sparplan-Korbs auf eine andere Chain gewählt werden und gab den Kerzen für die Range-Breite seinen Namen. Dass je ein Bot so getauscht hätte, ist nicht bekannt.
   Bewusst nicht geändert: Die Steuer-Liste kennt nur Symbole. Der Verkauf eines falschen „USDC“ zählt dort wie der eines echten; dabei geht es um Cent-Beträge, denn mehr bekommt man für ihn nicht.
13. **Endergebnis ohne Dollar-Kurs:** Eine aufgelöste Position, deren Token keinen Dollar-Kurs haben, meldete den letzten aufgezeichneten Wert statt ihres Ergebnisses (bei jungen 0). Behoben, von `e2e:sushi` geprüft. Released mit 2.3.1.
14. **HyperEVM, Mantle und Arc** sucht das Verzeichnis jetzt über jedes Paar der bekannten Token statt über die Aufzeichnungen der Chain: Dort fehlten auf HyperEVM seit Tagen 212.000 Blöcke, und kein Lauf hätte sie je aufgeholt (`notes/pool-suche/README.md`, letzter Abschnitt).

15. **Abgeschnittene Beträge auf schmalen Handys** (schon ab 360 Punkten): „502,1 Mi…“ auf Fonds- und Aktienkarten, „Firmenwert“ auf 344 Punkten mitten im Wort getrennt, im Tausch auf Solana und HyperCore fehlten langen Beträgen die letzten Ziffern. Behoben. Released mit 2.3.1.
16. **Zufallsklicker berichtigt:** Seine Läufe seit 2.1.1 hatten Fenster und Formulare kaum berührt (`e2e/suche/README.md`). Nachgeholt am 30.12.2026 mit dem berichtigten: 18 Läufe normal, 8 schmal, 4 mit gestörten Antworten (992 gestört), über 90 % der Klicks angekommen; einziger Fund war Punkt 15.
17. **Verzeichnis auf `main`** (e705900, 30.12.2026, 08:48 UTC): 3.489 Pools, 1.162 davon mit Fonds, Aktie oder Metall, jede Chain im Protokoll. Beim nächsten Nachsehen: Kommen die geplanten Läufe, und bleiben die Zahlen in dieser Größe?
18. **Nach einem Ausfall** (gefunden bei der Kontrolle vor 2.3.1): Ohne Netz fragte die Fonds-Seite bei jedem Zeichnen sofort wieder und suchte an den Factorys aller Chains; der Prozessor kam nicht zur Ruhe. Umgekehrt fehlten die Token einer Chain
   in der Bridge nach einer einzigen Störung bis zum nächsten Start der App. Beides behoben; die Suche `kreis` misst seitdem auch die Rechenzeit.
19. **Wallet entfernen:** Nach der Bestätigung wartete die App still auf den Durchgang des Bots, bei trägen Knoten minutenlang. Wer sie dann schloss, hielt den Schlüssel für gelöscht. Jetzt ein Fenster bis zum Neustart, höchstens etwa 13 Sekunden; ebenso beim Zurückholen einer Sicherung.
20. **Lange Pool-Liste:** „Aktualisieren“ zeichnete mit jeder Quelle neu, sekundenlang kam kein Tipp durch. Behoben (`draw-pace.ts`), gemessen an 216 Pools: 1 bis 2 statt 5 bis 8 Zeichnungen, bis der Tipp durch ist.
21. **Beträge und Token:** „Keinen“ unter „Mit einem anderen Token bezahlen“ meinte den ersten Token der Liste; „50 % / Max“ des Gas-Coins schwiegen, wenn die Chain schwieg; ein Betrag blieb beim Wechsel des Tokens stehen (Senden, auch auf Solana). Alles behoben und im App-Test.

**Nachgeholt nach 2.3.1** (30.12.2026, „Weiter mit den offenen Punkten“), released mit 2.3.2:
22. **Alle Proben an Kopien echter Chains** (zuletzt vor 2.1.1 gelaufen) bestanden: Anlegen auf Base, BNB Chain, Polygon, Avalanche und Unichain, Vaults, Rebalance über Vermittler, Uniswap V4, Hook-Pool, Nest, Hybra, Alandale, Pharaoh, Blackhole, Thena, Algebra, PancakeSwap-Farm, Fables, Merkl.
   Ebenso Robinhood Chain in Stücken: Anlegen auf Uniswap V3 und V4, Ramses, Alandale und PancakeSwap, Tausche in SPY, NBIS, HAS und gAIX. SushiSwap auf Polygon hat keinen Pool Gas-Coin/USDC mehr mit genug Geld; die App lehnt dort richtig ab.
23. **Knoten, die nur so tun, als antworteten sie:** Manche schicken bei einer Störung HTTP 200 mit einem Störungstext, einer Webseite oder „Block 0“, andere stehen Stunden still und antworten mit alten Zahlen. Die App fragt dann jetzt den nächsten. Davor konnte ein Rebalance deshalb unnötig warten.
24. **KyberSwap und Velora auf den jungen Chains:** KyberSwap bedient inzwischen Robinhood Chain, HyperEVM, Ink und Arc, Velora Robinhood Chain und HyperEVM; die App wusste es nicht und tauschte dort nur im eigenen Pool. Gemessen auf Ink: 100 $ in wSPYx brachten vorher halb so viel. Verträge und Tausche auf Kopien geprüft (Arc nur simuliert).
25. **Tausch ohne Dollarkurs:** Kannte die App einen Kurs nicht, warnte sie vor einem schlechten Tausch gar nicht, und die Bots hätten ihn gemacht. Jetzt vergleicht sie mit einem Hundertstel des Betrags (auf Solana mit der Preiswirkung aus dem Angebot), warnt, und die Bots lassen es.
26. **KyberSwaps Limit** (20 Anfragen in 10 Sekunden für alle hinter einer Internet-Adresse) hält die App jetzt ein, statt „kein Angebot“ zu melden.
27. **Stille Uniswap-V4-Pools beim Tauschen:** Für HAS auf Robinhood Chain hieß es „Kein Weg“, obwohl zwei Pools im eigenen Verzeichnis stehen: Der Tausch fragte nur DexScreener, und das streicht Pools ohne Handel. Jetzt fragt er auch das Verzeichnis (`PoolListing.poolsOf`).
28. **Zufallsklicker mit gestörten Antworten** (30.12.2026, 1.403 gestört, dazu fünf Läufe normal und vier schmal): Zwei Texte berichtigt, danach noch zwölf Läufe ohne Fund („Relay Relay bekommt …“; „abgelehnt, Fehler 200“ hieß eine Antwort, die nur unlesbar war).
29. **Probe auf dem virtuellen Handy, 2.3.0 → 2.3.2** (30.12.2026): Zeigte, dass die Seite eines Bots „Startet beim nächsten Durchlauf“ sagt, obwohl der Bot im Hintergrund aus ist und keiner kommt; der Hinweis samt Knopf stand nur auf der Liste. Jetzt steht er (wie der Not-Aus) auf jeder Bot-Seite. Dort hieß es außerdem „gekauft wird erst, wenn die App läuft“; richtig ist: erst, wenn der Hintergrund an ist.
30. **Bots schalteten sich aus, obwohl nur ein Dienst schwieg** (gefunden auf dem virtuellen Handy, seit es die Bots gibt): Kam auf Android von Hyperliquid, Merkl, Relay, KyberSwap oder Jupiter gar keine Antwort, zählte das als „Fehler 1 von 5“, und nach fünfen ging der Bot aus. Jetzt heißt es „Keine Verbindung (seit …)“, und er versucht es weiter. Kein Test hatte es gezeigt, weil sie „keine Antwort“ als Status 0 nachspielten; der Java-Teil der App lässt die Anfrage aber scheitern.
    Dazu: Fehlertexte aus dem Java-Teil auf Deutsch statt „IOException: Unexpected response code …“; die Portfolio-Trader nennen den Grund, statt „Noch keine Kursdaten“ zu wiederholen; „Fehler 2 von 5“ steht nicht mehr neben „Keine Verbindung“, und die Liste der Bots zeigt eine stumme Leitung auch; „Empfangen“ öffnet sich mit der Adresse auch, wenn der QR-Code nicht gezeichnet werden kann; „seit um 14:35“ heißt „seit 14:35“.

**Nachgesehen und behoben nach 2.3.2** (31.12.2026, „Weiter mit Übergabe und to do Liste“), für 2.3.3:
31. **Tausch auf Solana um jeden Preis:** Beim Rebalance, Compound, Erhöhen und Umzug, bei Rewards und beim Kauf von SOL für die Gebühren nahm der Bot auf Solana das beste Angebot, gleich wie schlecht es war; nur Auflösen und Schutz hatten eine Grenze. Jetzt gilt überall höchstens 5 % unter dem Marktkurs.
   Dass je ein Bot so getauscht hätte, ist nicht bekannt.
32. **Fehlender Kurs, zweiter Teil** (zu 25): Schwieg der Dienst bei der Probe mit einem Hundertstel des Betrags, oder war der Betrag dafür zu klein, tauschten die Bots ohne jede Prüfung. Jetzt lassen sie es.
33. **Bridge der Bots:** Portfolio-Trader und Pool-Wechsler prüften nicht, was am Ziel ankommt. Jetzt höchstens 2 % und 1 $ Verlust (bei 0,5 % Slippage).
34. **Stumme Dienste, zweiter Teil** (zu 30): Fasste die App den Fehler neu in Worte („Kein Weg …“, „Anlegen in … ging nicht“), ging die Ursache verloren, und er zählte doch als Fehler des Bots. Behoben an allen gefundenen Stellen. Ein Reward auf Solana galt nach 13 Sekunden Stille als unverkäuflich, jetzt wartet der Bot ein paar Minuten.
35. **`npm audit`:** vier Meldungen mit Stufe „hoch“ in Hilfspaketen (ws, es-toolkit), jetzt 0.
36. **`e2e:solana`** scheiterte an der frischen Chain: Fremde Tausche im Test schoben den Kurs weiter, als eine Transaktion reicht. Jetzt in Etappen (`swapStops`).
37. **Verzeichnis auf `main`** (zu 3 und 17): Fünf geplante Läufe zwischen dem 30.12., 16:37 und dem 31.12., 18:15 UTC ohne Fehler, alle 5 bis 8 Stunden einer; 4.234 Pools, 1.175 davon mit Fonds, Aktie oder Metall, jede Chain im Protokoll. „1 ohne Antwort“ bei „Neue Token“ stand fast in jedem Lauf: Beim Nachstellen war es eine der rund 25 Abfragen für X Layer bei GeckoTerminal, abgewiesen mit 429. Jetzt fragt das Skript am Ende noch einmal, und was dann fehlt, steht mit Grund im Protokoll. (Seit dem Zusammenführen gilt die neue Fassung von `scripts/neue-token.ts` aus der großen Arbeit; die Nachfrage am Ende gibt es darin nicht mehr, sie fragt je Quelle mehrmals.)
38. An echten Diensten bestanden (31.12.2026): `check:hyperliquid`, `check:wege` (ohne Velora), `fork:relay` Base → Arbitrum. Nicht möglich, weil gesperrt: `check:privat`, Velora, GoPlus.
39. **„Alle Transaktionen als Tabelle“ vergaß das gewählte Jahr:** Zeichnete sich die Seite „Verlauf“ zwischen Auswählen und Speichern neu, stand wieder das neueste da, und gespeichert wurde das falsche Jahr. Behoben. Aufgefallen, weil der App-Test über den Jahreswechsel lief; alle anderen Auswahlfelder merken sich ihre Wahl.

**„1-8 außer 6 umsetzen / Verstehe den usecase vom auszahlbot nicht wirklich / Weitere bot Vorschläge analysiere. Und die anderen Punkte der Reihe nach umsetzen“** (Nutzer, 26.12.2026), released mit 2.2.0:
1. Browser minimieren statt schließen, 2. mehrere Tabs, 3. auf der Seite suchen, Ziehen zum Neuladen, Schriftgröße, Rechner-Ansicht, 4. Gewinnmitnahme für Positionen, 5. Sparplan (auch Korb) verkaufen, 7. Beträge in Euro,
8. NFTs ansehen und senden. **Punkt 6 (Auszahlplan) ist verworfen.** Bot-Ideen gemessen: `notes/bot-ideen/README.md`, Abschnitte 20 bis 26. Die zwei empfohlenen („Geld arbeitet bis zum Kauf“
und der Hinweis „in 12 Tagen steuerfrei“ vor Verkäufen) sind seit 2.3.0 dabei.

**Durchsicht der ganzen App** (Nutzer, 26.12.2026: „Bist du mit der App zufrieden ? Vollständig analysieren“): Funde behoben, Liste in CLAUDE.md („2.1.1“).

**„Ja und alles was noch offen ist fixen“** (Nutzer, 26.12.2026), danach „Alles sichern und to do aktualisieren“. Alles released mit 2.1.1.

Erledigt:
- Jupiter ohne Schlüssel hält sein Limit ein (60 Anfragen auf einmal: alle beantwortet, höchstens 21 s); der Reiter Aktien nimmt denselben Zugang wie der Rest.
- KyberSwap und Velora: Störungen heißen nicht mehr „kein Weg“. Beide sind jetzt aus der Cloud erreichbar und geprüft (je 3 Tausche auf Kopien von Base und Arbitrum).
- Graue Token-Logos: 87 Bilder dazu; Solana-Pools bei „ETF & Aktien“ zeigen Jupiters Logos. Rund 415 kleine oder junge Token haben auch bei CoinGecko keins und behalten den Buchstaben.
- README geteilt: Anleitung in `anleitung/`, Aufbau in `notes/entwickler.md`. Fremdes Python-Paket entfernt.
- An echten Diensten noch einmal bestanden: `check:hyperliquid`, `check:privat`, `fork:relay` (beide Richtungen), `fork:rebalance`, `fork:merkl`, `fork:aggregator`. Thena-Bonus: 33 Pools gelesen, keiner zahlt einen.

- **Bots** (Nutzer: „Der lern bot und der Portfolio bot haben im tesmodus seit Tagen kaum oder gar keine trades gemacht / Ist das so gewollt?“, „Es muss gerade bei den bots eine Strategie bzw. Ein Plan vorliegen“): kein Fehler, der
  Markt steht seit dem 13.11.2026 unter allen Durchschnitten. Oben auf der Seite beider Trader steht jetzt ein „Plan“ mit den Kursen für Kauf und Verkauf; seit 2.1.1.
- **Vaults, die Geld einbehalten** (7 von 194 gemessen, bis 2,5 % rein und raus): Kosten stehen groß im Formular, die Bots lassen sie aus.
- Kopien der Chains: `fork:vaults`, `fork:anlegen` (8453, 56, 137, 43114, 130 und in Stücken 4663), `e2e:uniswap-v4-fork`, `e2e:hook-fork`, `e2e:pharaoh-fork` und `e2e:integral-fork` (43114 und 56) bestanden, alle mit `FORK_DEAL=1`.
- **Pools und Design** (Nutzer: „Die Darstellung der Pools muss optimiert werden / Ich will die echten apr je Range sehen / So muss ich es erst über mehr öffnen“, „Finde beim Design nach der Umstellung auf 2.1 weiter Verbesserungen“,
  „Die DEX soll auf individuell ausgewählt werden nicht nur blockchain“): APR je Range auf jeder Zeile und auf den Range-Tasten beim Anlegen, Chain und DEX als zwei Auswahlfelder, dazu die Liste in `notes/design-2.1/README.md`.
- **Orcas eigene Warnung** (etwa jeder zwölfte größere Orca-Pool) steht auf der Karte, statt „APR je Range gerade nicht lesbar“; angelegt wird dort nicht mehr. (Am 31.12.2026 berichtigt: Sie sagt nur, dass Orca einen Token nicht eingestuft hat; ab 2.3.3 wird dort angelegt.)

- **Update-Probe 2.1.0 → 2.1.1** auf dem virtuellen Android 14 bestanden (`notes/virtuelles-handy/README.md`). Alle Tests bestanden, Zahlen in CLAUDE.md („2.1.1“).

- **Hänger behoben** (steckte auch in 2.1.1): Hielt ein Portfolio-Trader echtes Geld, blieb die App nach etwa einer Minute auf der Übersicht stehen. Im Testmodus nicht. Einzelheiten in CLAUDE.md („2.2.0“).
- **2.2.0 geprüft:** alle Tests, Zufallsklicker und Speicher-Einträge ohne offenen Fund, Update-Probe 2.1.1 → 2.2.0 auf denselben Daten, Browser und NFT-Bilder auf dem virtuellen Android 14 (`notes/virtuelles-handy/README.md`), Zahlen in CLAUDE.md („2.2.0“).
- **Zufallsklicker** auf dem Stand von 2.1.1 ohne Fehler der App: fünf Läufe normal, vier schmal, vier mit gestörten Antworten, 621 beschädigte Speicher-Einträge.

- **APR-Prüfung über einen ganzen Tag** (27.12.2026): 193 Pools, Median Karte/Buch 1,01; ein Fehler gefunden und behoben (Alandale), `notes/apr-pruefung/README.md`. Routescan (Liste der NFTs) antwortete auch am 27.12. sechsmal nur mit 429: Die Adresse der Cloud ist
  gedrosselt, am Handy ist es nicht geprüft.

Wartet auf den Nutzer:
2. **iOS-App:** die zwei Entscheidungen aus `notes/ios-app/README.md`: Wo läuft der Bot rund um die Uhr, und Apple Developer Program (99 $ im Jahr) ja oder nein.

**Version 2.0** ist seit dem 25.12.2026 veröffentlicht („Direkt Release aber erst wenn alles funktioniert und die Tests alle sauber sind und keine Fehler mehr gefunden werden“). Was gebaut, geprüft und gefunden
wurde: `notes/version-2.0.md`.

**Nächster großer Auftrag: echte iOS-App** (Nutzer, 25.12.2026): „Webapp reicht nicht mehr / Es ist eine vollständige App / So muss es auch für iOS sein / Für iOS ist es ohne Hintergrund aktualisieren komplett
nutzlos“. Fakten, Folgen und die zwei Entscheidungen, die er treffen muss: `notes/ios-app/README.md`. Damit rückt auch „Betrieb ohne Handy“ nach vorn: Ohne ihn arbeitet auf dem iPhone nichts im Hintergrund.

**Design:** entschieden und gebaut mit 2.1.0 („Welches Design findest du besser?“, dann „Ja bitte / Mach es so optimal wie möglich“, dann „Mach direkt das Release ich vertraue dir“). Was gilt: `notes/design-2.1/README.md`.

Erledigt: Die fünf Punkte vom 23.12.2026 abends (Gewinn/Verlust, eigene Range, 25/50/75 %/Max, Kosten und APR im Formular, Karten wie bei EVM) sind mit
1.68.0 erledigt. Regel des Nutzers seitdem: „Immer direkt mit fixen nicht liegen lassen“.

**Entschieden am 24.12.2026** (Nutzer: „1, 2 und 4 umsetzt und 3 als vielleicht zurückstellen ;-7 verwerfen“, danach: „Vllt noch den rebalancer stop bot?“):
Stablecoin-Wächter, Fonds bei den Händlern von Jupiter, Steuer-Übersicht und Verlust-Stop sind mit 1.69.0 gebaut. **Vielleicht später:** Betrieb ohne Handy
(eigener kleiner Rechner oder Server); nicht von selbst anfangen. Verworfen: Kamino, weitere Chains, Merkl mit Anmeldung (Teil 6).

„Sind alle ETFs, Körbe, Aktien enthalten?“ (23.12.2026) ist beantwortet und mit 1.66.3 ergänzt (`notes/aktien-etf/README.md`). „APR je Range überall nachrechnen“ und „Wert muss in Dollar angezeigt werden“ (beide 23.12.2026) sind mit 1.66.2 erledigt, die
technischen Reste davon mit 1.66.3; was erst mit der Zeit prüfbar ist, steht in Teil 4.

## 1. Sofort, nur der Nutzer (Geld und Fristen)

Erledigt (Nutzer, 22.12.2026): Arbitrum-Position, ETH aufgefüllt, Relay-Schlüssel eingetragen (die Bridge läuft damit; beim
ersten Mal war ein falscher Text eingefügt, seit 1.66.0 prüft die App das).

1. **Google-Registrierung: jetzt nichts tun** (berichtigt am 22.12.2026): Das kostenlose Konto nimmt nur Paketnamen, die es
   auf Android noch nie gab, geht hier also nicht; das volle kostet 25 $ und verlangt den Ausweis. Pflicht wird es 2027, ohne
   Termin für Deutschland, und ein kostenloser Umweg am Handy bleibt.

Alle Schritte zum Mitmachen: `notes/anleitung-nutzer.md`.

## 2. Am Gerät prüfen, nur der Nutzer

Kein Release seit 1.31.0 ist am Gerät oder mit echtem Geld geprüft, nur auf Kopien der Chains.

- **Neu in 2.3.0:** (1) Finden → Pools: „spyx ink“ suchen. Stehen dort mehrere Pools, auch wSPYx/USDG, und bei jedem die APR je Range? (2) „Nur Gebühren“ und „Mit Farming-Token“ antippen: Stimmt, woraus jeder Pool verdient? (3) Fehlt ein Pool, den du auf der Seite
  eines DEX siehst? Seine Adresse einfügen; kommt er dann, fehlt er nur in der Liste: bitte nennen. (4) Sparplan oder Kauf-Order: „Geld arbeitet bis zum Kauf“ zuerst im Testmodus. (5) Vor einem Tausch: Passt der Hinweis zur Jahresfrist?
- **Neu in 2.2.0:** (1) DEX im Browser öffnen, minimieren, in der App etwas ansehen, über die Leiste unten zurück: Steht die Seite noch da, und ist die Wallet noch verbunden? (2) Zweiten Tab öffnen, wechseln, einen schließen.
  (3) Seite nach unten ziehen: lädt sie neu, und nur ganz oben? (4) Übersicht → „NFTs“ unter den Token: Stimmen Zahl und Bilder? Ein NFT an ein eigenes zweites Konto senden. (5) Optionen → „Beträge in“ → Euro: Passen die Beträge?
  (6) An einer Position „Schutz“ → „Gewinn & Verlust“ im Testmodus. (7) Sparplan → „Verkaufen“: Stehen die Kosten da, bevor etwas geschieht?
- **Neu in 2.1.1:** (1) Finden: Steht die APR je Range auf jeder Zeile, und wirkt die Auswahl nach Chain und DEX? (2) Lern-Trader und Portfolio-Trader öffnen: Oben steht der „Plan“ mit den Kursen für den nächsten
  Kauf. Steht dort „Umstellen“, handelt der Lern-Trader noch nach dem alten Muster und fast nie.
- **Neu in 2.1.0:** (1) Stimmt auf der Übersicht jeder Token und jede Position noch, und steht derselbe Coin auf mehreren Chains in einer Zeile? (2) Reiter Bots: Steht bei jedem Bot die richtige Gruppe („Mit echtem
  Geld“ oder „Ohne echtes Geld“)? Sagt einer „Aus, hält aber noch …“? (3) Fehlt etwas, das früher ohne Antippen zu sehen war? Dann kommt es zurück.
- **Neu in 2.0.1:** (1) **Bots ansehen:** Stand in einem Sparplan, einer Kurs-Order oder bei „Bleibt im Wallet“ ein Betrag mit genau drei Nachkommastellen (zum Beispiel 0,125)? Bis 2.0.0 las der Bot ihn
  tausendfach; nur das Limit je Aktion bremste ihn. Hat ein Bot einmal mehr gekauft als gedacht? (2) Verlauf: Steht eine alte Bridge noch auf „läuft“? Neue enden jetzt von selbst.
- **Neu in 2.0.0:** (1) **Vor dem Update** Seed-Phrase oder Schlüssel aufschreiben, auch den von Solana: Zurück auf 1.70.2 geht nur mit Löschen der App. (2) Danach: Sind Positionen, Bots und Guthaben da wie vorher?
  **Bestätigt (Nutzer, 25.12.2026):** Update am echten Handy, die Wallet war ohne erneute Eingabe der Seed-Phrase da. Offen: Positionen, Bots, Guthaben.
  (3) Öffnen mit Fingerabdruck; die App während der Frage verlassen und wiederkommen: Sie muss gesperrt sein. (4) „Scannen“: einen QR-Code mit der eigenen Adresse lesen. (5) Reiter DEXe → DEX öffnen, „Wallet erlauben“,
  verbinden. (6) Kleinen Betrag an sich selbst senden. (7) App-Symbol lange drücken: Kurzbefehle. (8) Am Klapphandy außen und innen: Ragt etwas über den Rand?
- **Neu in 1.70.1:** Sparplan-Korb auf Solana: „hype“ oder „zcash“ tippen, stehen Kosten an jedem Token? Karte „Stablecoin-Wächter“: Steht dort „ohne Kurs“, welcher Token ist es (Foto)?
  Passt die Prozentzahl unter dem Gesamtguthaben?
- **Neu in 1.70.0:** (1) Reiter Bots → Sparplan → „Korb aus mehreren“: Token suchen, Anteile eintragen, Kosten ansehen; erst im Testmodus, dann klein. Stimmen auf der Karte Anteile und Wert?
  (2) Lern-Trader: auf der Karte „Umstellen“ (oder neu anlegen, großer Coin). Nach etwa einer Minute müssen Marktphase, Buch und „Aus Fehlern lernen“ dastehen.
- **Neu in 1.69.0:** (1) An einer Position auf „Schutz“: Steht unter „Verlust-Stop“ das richtige Ergebnis, passt es zur Karte? Mit „Ab jetzt“ und 10 % im Testmodus
  anlegen. (2) Reiter Bots: Zeigt die Karte „Stablecoin-Wächter“ alle deine Dollar-Token mit Kurs? (3) Reiter Pools → „ETF & Aktien“ → „VTx“ → „Auf Solana kaufen“ mit
  etwa 10 USDC: **Der einzige Teil, der nur mit echtem Geld prüfbar ist.** Klappt es nicht, den Text der Meldung schicken; es darf dann nichts fehlen. Danach zurück in USDC.
  (4) Reiter Verlauf → „Steuer-Übersicht“: Kaufkurs eintragen, passen die Zahlen ungefähr? (5) Steht an der Meteora-Position jetzt eine APR?
  **Antwort des Nutzers (24.12.2026):** (5) ja, erledigt. (1) testet er noch. (3) ist ihm zu unsicher: nicht wieder dazu drängen.
- **Neu in 1.68.0:** Reiter Positionen: Sieht eine Solana-Karte so aus wie eine EVM-Karte (Foto)? Dort „Range & APR“ öffnen, unten und oben
  verschieden eintragen, speichern. Klein auf Solana anlegen: 25 %, 50 %, „Max“ tippen, steht „Was es kostet“ gut sichtbar da? Direkt danach muss
  Gewinn/Verlust ein kleines Minus zeigen (die Kosten des Anlegens). Übersicht: Etwas einzahlen; unter dem Gesamtguthaben muss „Eingezahlt …“
  stehen, der Gewinn darf nicht springen.
- **Neu in 1.67.0:** „ETF & Aktien“ → bei einem S&P-500-Token (IVVc auf Base oder SPYx auf Solana) auf „Sparplan“: Öffnet sich das Formular mit diesem
  Token, und steht groß da, was ein Kauf kostet? Einen kleinen Betrag im Testmodus, dann „Vorher fragen“ laufen lassen. Im Formular nach „NVIDIA“ suchen.
  Im Reiter Swap auf der Robinhood Chain oder X Layer eine Aktie klein kaufen (dort gibt es neue Wege).
- **Neu in 1.66.3:** „ETF & Aktien“ → „Pools nach APR“, Knöpfe „KI“ und „Quanten“. Einen Uniswap-V4-Pool mit Hook öffnen (gAIX/USDG auf der Robinhood
  Chain): Steht die Gebühr groß da, bevor du etwas einträgst? Klein anlegen und wieder auflösen. QUANTUM/SOL auf Raydium ebenso.
  Suche nach „MSCI World“ (URTHon mit „Noch kein DEX-Pool“), nach „Auxite“ (Warnung auf der Karte), nach
  „CETES“ (Pool auf Base) und nach „Palantir“ (auch auf Ink).
  Reiter Pools: ins Suchfeld tippen, während oben noch geladen wird. „lädt …“ muss verschwinden und „Aktualisieren“
  wieder gehen, ohne das Feld zu verlassen.
- **Neu in 1.66.2:** Steht bei der Uniswap-V4-Position auf Ink jetzt alles in Dollar und eine APR über 0? Reiter Pools: Auf
  Ethereum, BNB Chain, Arbitrum, Polygon, HyperEVM, Robinhood Chain und Solana denselben Pool an zwei Tagen ansehen, am zweiten
  Tag darf sich „APR je Range“ deutlich ändern (dann zählt, was seit gestern wirklich verdient wurde).
- **Neu in 1.66.1:** Reiter Pools: Steht auf manchen Karten „Nachgeprüft: …“ oder „Fast leer“, und passt die Zahl zur Seite des
  Pools? „Im Bot anlegen“ bei einem Meteora-Pool mit „Fast leer“: Jetzt muss sich das Formular öffnen, mit der Warnung (dort
  nichts einzahlen). Der Pool vom Foto (SQQQ/SOL) steht nicht mehr in DefiLlamas Liste.
- **Neu in 1.66.0:** Reiter Pools → „ETF & Aktien“ (Gruppe Aktien, Hyperliquid-Karte), eine Aktie klein kaufen und wieder
  verkaufen; auf der Karte des Portfolio-Traders „Ruhig“ und „Normal“ wechseln; mit Relay-Schlüssel ein Angebot der
  Bridge holen, auch von Solana aus (bis 1.65.0 ging das mit Schlüssel nicht).
- **Neu in 1.65.0:** Bei „Range automatisch“ im Protokoll schauen, ob die gewählte Breite nach dem zweiten Rebalance
  passt (in Pools ab 0,3 % oft enger als bisher). Eine neue Sicherung speichern: Erst sie enthält die Verträge, die du im
  Browser freigegeben hast.
- **Neu in 1.64.0:** „Verdient“ und „Gegen nur halten“ auf jeder Karte (zählt ab dem Update); Sicherung speichern und die
  Datei an einen anderen Ort legen; Freigaben ansehen; Tagesbericht um 20 Uhr; Wächter bei healthchecks.io einrichten;
  Tabelle speichern; im Protokoll beim Rebalance „über KyberSwap/Velora … mehr als im eigenen Pool“; HLP klein (4 Tage
  gesperrt!); „Alle Positionen auflösen“ nur, wenn du wirklich alles raus willst.
- **Gewinn/Verlust (ab 1.63.0):** Steht er direkt nach dem Update auf der Übersicht und auf jeder Karte, und bleibt er beim
  nächsten Rebalance stehen?
- **Rebalance:** Arbitrum-Position nach dem Auffüllen von ETH: Läuft er bis zum Ende durch (Foto vom Protokoll)? Enge
  Range (±0,5 %), Pool auf Ink eröffnen (früher „execution error“), wenig Gas (Protokoll
  „Gebühren-Obergrenze … gesenkt“, „⛽ Gas aus dem Budget nachgekauft“).
- **Automatik:** „Compound automatisch (nach Gas)“, „Range automatisch“, Tageslimit bei engen Ranges.
- **Bots klein mit echtem Geld (erst Testmodus):** Sparplan, Kurs-Order, Zins-Optimierer, Ernte-Bot, Gas-Wächter,
  Positions-Schutz, Portfolio-Trader (Spot und Perps), Funding-Carry, Pool-Wechsler (auch über Chains).
- **Neuere DEXe:** Fables, Alandale, Supernova, Hybra, KittenSwap, Nest, CAKE-Farm, Blackhole/Thena, QuickSwap/Camelot,
  Pharaoh (PHAR in der APR), Uniswap V4, PancakeSwap auf der Robinhood Chain.
- **Solana:** Orca, Raydium, Meteora (ab 1.58.0: „Range & APR“, Range automatisch, Wartezeit, Schutz, „Auszahlen als“,
  SOL-Nachkauf), xStocks, Jupiter, Solana-Wallet für Seiten.
- **HyperCore:** Bridge, Spot ↔ Perps, große Blöcke.
- **Solana-Bots (ab 1.61.0):** Sparplan auf Solana erst im Testmodus, „Verzinsen“ und „Zurück“ mit kleinem Betrag; ab
  1.62.0 Pool-Wechsler (Testmodus) und Zins-Optimierer.
- **Merkl (ab 1.59.0):** Karte „Rewards bei Merkl“ auf der Übersicht, „Abholen“.
- **iPhone-Web-App:** Reiter-Leiste, WalletConnect, Face ID / Touch ID, Fables-Suche, Bildschirm an.

## 3. Antworten und Material vom Nutzer

1. **Fables-Spiegel:** läuft etwa 3- bis 6-mal am Tag statt alle 15 min (21.12.2026: 02:33, 09:37, 19:30 UTC, 22.12.:
   01:48, 08:03 UTC, alle erfolgreich). Empfehlung: so lassen; sonst externer Zeitgeber (braucht einen GitHub-Schlüssel des Nutzers). Seit 1.47.0 gefragt.
2. **Graue Token-Logos:** Ursache gefunden und behoben (seit 2.1.1). Danach noch ein grauer Kreis bei einem bekannten Token: Foto.
3. **„Die App hat noch zu viele Fehler“:** Fotos der Fehler.
4. **„Wie meine neue Wallet-App“:** Screenshots.
5. **Gemessen, nicht gebaut, nur mit Zustimmung:** RSI-Stimme nur für „Ruhig“. (Risiko „Ruhig“/„Normal“: seit 1.66.0 auf
   der Karte jederzeit wählbar, wie vom Nutzer gewünscht. Zinsen auf freies Geld: je Bot mit „Zinsen erlauben …“.)

## 4. Technisch offen (ohne Auftrag), nach Nutzen

**Vorgeschlagen am 24.12.2026** (Messungen: `notes/bot-ideen/README.md`, Abschnitte 11 bis 19). Antwort des Nutzers auf die erste Liste (Verlust-Stop für alle, Pool-Wächter,
Lohnt-sich-Wächter, Schwankung für alle EVM-Pools, „Nur prüfen“): „Gefällt mir irgendwie Nix“, „1 eventuell“ (Verlust-Stop für alle Positionen). Die anderen vier nicht noch einmal vorschlagen.
Antwort auf die zweite Liste: eigener Korb „perfekt für einen sparplan“ (gebaut mit 1.70.0); bei „Range automatisch“ bis ±50 %, Widget und Verlust-Stop für alle „noch skeptisch“: nicht von selbst bauen.
Dazu: „Der Lern bot muss aus seinen Fehlern lernen … Zyklen besser analysieren und mehr Wissen aneignen“ (gebaut mit 1.70.0, Messung `notes/lern-bot/README.md`). Abgeraten: Wiedereinstieg nach dem Stop,
LP-Autopilot, Funding-Carry mit Aktien, Orders bei Jupiter.

**Dem Nutzer gesagt, keine Antwort nötig (24.12.2026):** Der Lern-Trader nach Marktzyklen darf nach dem Rückblick nur bei ETH und SOL echtes Geld nutzen; BTC, BNB, LINK, HYPE und AAVE bleiben auf dem
Papier, bei etwa 4 bis 5 Trades im Jahr lange. Nur ändern, wenn er es möchte.

Erledigt in 1.60.0: Uniswap-V4-Suche ohne Zeitgrenze, Lücken im Pool-Finder (Seiten der DEXe, Gebühren-Pools von
Thena/KittenSwap, Fables ohne FABLES, Pool über die Adresse), Kopf des Reiters Pools, Startzeit, Fables-APR in der Web-App, SOL staken, gemessenes Ergebnis am Lern-Trader.

Erledigt in 1.61.0: Sparplan, Kurs-Order und Gas-Wächter auf Solana, Dollar auf Solana verzinsen (Jupiter Lend), Hinweis
auf bessere Solana-Pools, Token-Liste und ETF-Katalog vom 22.12.2026.

Erledigt in 1.62.0: Pool-Wechsler und Zins-Optimierer auf Solana, Anteil des Protokolls auf Unichain gelesen (nichts),
Tausche über KyberSwap und Velora auf Forks ausgeführt.

Erledigt in 1.63.0: Gewinn/Verlust übersteht Neustart, Update und Rebalance, auch auf Solana; die Seite zeichnet sich ohne
Netz nicht mehr ständig neu. CLAUDE.md gekürzt (31 statt 480 KB, Rest in `notes/verlauf.md`).

Geprüft, nicht nötig: Ernte-Bot auf Solana (Merkl hat kein Solana; Rewards der DEXe hängen an der Position).

0. **Steuerreform beobachten:** Ein Entwurf des Finanzministeriums vom 30.09.2026 will Gewinne aus Coins, die ab dem 01.01.2027 gekauft werden, mit 25 % besteuern; die Jahresfrist gälte dann nur noch für ältere Käufe. Wird er Gesetz,
   müssen die Texte „in Deutschland steuerfrei“ in `src/app/tax-ui.ts` und die Anleitung geändert werden. Stand 31.12.2026: nicht beschlossen, auch nicht in der letzten Sitzung des Kabinetts am 16.12.2026; ein neuer Termin ist nicht bekannt (nur Suchergebnisse gelesen). Ein Gesetz von 2027 könnte trotzdem für Käufe ab dem 01.01.2027 gelten: Der Satz in der App („könnte … wegfallen, Entwurf, nicht beschlossen“) stimmt weiter.
1. **Web-App:** LUTE von Alandale nicht abholbar (Server ohne CORS, ohne eigenen Server nicht lösbar).
2. **Reste der APR-Prüfung** (`notes/apr-pruefung/README.md`): am 24.12.2026 noch einmal geprüft (84 Pools, Median 1,03; über 24 h auf Base und Ink fast genau).
   Der ganze Tag auf Chains ohne alte Stände ist seit dem 27.12.2026 geprüft (193 Pools, Median 1,01). Am 29.12.2026 noch die Zähler von 152 Pools gegen den Umsatz: Median 1,00. Bekannt und so gelassen: Bei Token ohne verlässlichen Kurs (GROW, GULD, RALLY) nennt DexScreener einen viel zu hohen
   Umsatz; die APR stimmt dort trotzdem, falsch ist nur „Vol. 24 h“. Das Mittel über 30 Tage bleibt überall die Zahl der Quelle.

Erledigt in 1.64.0: alle acht Vorschläge aus der Analyse vom 22.12.2026 („Alles umsetzen“): Verdienst je Position,
Sicherung, Freigaben, Tagesbericht, „Alle Positionen auflösen“, Wächter, privat senden, Tabelle. Dazu Tausch beim
Rebalance über KyberSwap/Velora, wenn er mehr bringt, und die Karte für den HLP-Vault. Zeilenumbruch im Hinweis „Besserer
Pool“ und benannte Hyperliquid-Signaturen im Browser.

Recherche zu Bots (22.12.2026, `notes/bot-ideen/README.md`, Abschnitte 3 bis 8): gemessen und **nicht** gebaut, weil kein
verlässliches Plus: Neuaufstellen ohne Tausch, Donchian-, Momentum- und Schwankungs-Regeln für den Portfolio-Trader,
Sparplan nach Kurs, eigener Bot für Stablecoin-Paare, feste Zinsen über Pendle (der Vault-Finder zeigt sie).

Erledigt in 1.65.0: echte Tauschkosten in „Range automatisch“, Rückerstattung der Bridge als ETH, Prüfung der
Hyperliquid-Aktionen an der echten Börse, Durchsicht des Codes von 1.64.0 (zwei Fehler in der Sicherung behoben).

Erledigt in 1.66.0: Aktien und fehlende Fonds (`notes/aktien-etf/README.md`), Risiko des Portfolio-Traders auf der Karte,
Prüfung des Relay-Schlüssels, Bridge von Solana aus mit Schlüssel.

3. **Suche nach Fables-Positionen auf einem neuen Gerät** dauert etwa 2,5 min, und dabei bleibt es (gemessen am 23.12.2026): Der Knoten der Robinhood
   Chain erlaubt 10 Mio. Blöcke nur für einen einzelnen Hook, für alle 13 zugleich nur 100.000, ohne Adresse nur 30.000; gebündelte
   Anfragen weist er mit 429 ab. Nicht noch einmal versuchen.

Erledigt in 1.69.0: APR an Meteora-Karten ohne GeckoTerminal (Foto des Nutzers vom 24.12.2026), Wert folgt einem Kurssprung sofort, Stablecoin-Wächter, Verlust-Stop, 152 Fonds bei Händlern auf Solana (auch als Sparplan), Steuer-Übersicht, „Auflösen in Dollar“ auf Solana auch für Paare ohne
Dollar-Token, Erlös im Ergebnis, wenn die App mitten im Auflösen endet.

Erledigt in 1.68.0: Gewinn/Verlust gegen das wirkliche Vermögen geprüft und berichtigt, Gesamtguthaben ohne Einzahlungen im Gewinn, Solana-Karten und
-Formulare wie auf den EVM-Chains, Solana-Positionen in Kurzliste und Verlauf der Übersicht.

Erledigt in 1.66.3: Ausreißer im Zähler von Algebra-Pools, Anteil der Positionen bei QuickSwap und Camelot aus dem Pool, stehendes
„lädt …“ bei aktivem Suchfeld (daran brach ein App-Test von vieren ab), neue Positionen nach einer Zeit ohne Netz schneller gefunden,
Raydiums Umsatz mit dem von GeckoTerminal (an der Chain nachgezählt), Listen mit DefiLlama und zehn weiteren Quellen verglichen, ETF-Pools
nach APR, Körbe auf KI und Quanten, Uniswap-V4-Pools mit Hook (`notes/hooks/README.md`), Token mit Transfergebühr (Hinweis auf jeder Karte),
Solana-Wallet sofort nach der Einrichtung, Pool-Finder ohne Neuaufbau bei jeder Solana-Abfrage.

Erledigt in 1.66.2: „APR je Range“ auf allen Chains gegen die Bücher der Pools, Beträge immer in Dollar, Schalter „Automatisch
rebalancen“ im Solana-Formular.

Erledigt in 1.66.1: APR aller Pools gegen Chain, Handel und Bücher der Pools geprüft und berichtigt, Meteora-Pools ohne Route
bei Jupiter, Preis im Pool gegen den Markt vor dem Anlegen.
## 5. Fehlende Prüfungen mit echten Verträgen

- Perps und Funding-Carry: Signaturen und Lesen sind an der echten Börse geprüft (`npm run check:hyperliquid`,
  22.12.2026), eine Order mit Geld nie. Der Ablauf der Bots nur gegen eine nachgespielte Börse.
- Pool-Wechsler über Chains: Angebot und Einzahlung bei Relay sind mit echten Angeboten auf Forks geprüft (`npm run
  fork:relay`, 22.12.2026, Base ↔ Arbitrum, USDC und WETH, −0,01 bis −0,07 %); Ankunft und Rückerstattung nur
  nachgespielt (den Status echter Vorgänge gibt Relay nur mit Schlüssel heraus: mit dem Schlüssel des Nutzers prüfbar).
- Privat senden (Ethereum, BNB Chain): Die echten Knoten antworten wie erwartet (`npm run check:privat`), ein echter Tausch darüber steht aus.
- HLP: Der Server nahm die Signatur an (Wegwerf-Schlüssel ohne Konto), nie mit echtem Geld eingezahlt.
- Händler auf Solana: Angebote und Prüfung sind an der echten Chain simuliert, abgeschickt (`/ultra/v1/execute`) nur nachgespielt.
- Thena-Bonus in der APR (am 26.12.2026 noch einmal gelesen: 33 Pools, 31 zahlen THE, keiner einen Bonus).
- Status echter Bridge-Vorgänge: `GET /intents/status/v3` antwortet zwar ohne Schlüssel, braucht aber die `requestId` aus dem
  Angebot. Versucht am 22.12.2026: Die Nummer in den Einzahlungen auf der Chain ist eine andere (Antwort „unknown“), und eine
  Liste der Vorgänge (`/requests/v3`) gibt es nur mit Schlüssel.
- Relay mit Schlüssel (`/quote/v3`): Antworten mit gültigem Schlüssel sind nur aus Relays Doku nachgebaut
  (`test/helpers/relay-v3.ts`), die Bridge des Nutzers lief damit schon in 1.65.0 (zwischen EVM-Chains). In der Cloud-Umgebung ist
  `api.relay.link` seit dem 22.12.2026 frei; einen Schlüssel dafür wollte der Nutzer dort nicht hinterlegen: nicht noch
  einmal danach fragen.

## 6. Entschieden, nicht bauen

Nutzer, 24.12.2026: Kamino auf Solana (`notes/kamino/README.md`), weitere Chains (Monad, Sonic, Linea, Celo, Scroll), Merkl-Kampagnen mit Anmeldung („Subscribed“, TEL).
Wartezeit bleibt 30 s (Nutzer, 21.12.2026); delta-neutrale Position, asymmetrische Range, Volatilitäts-Pause
(gemessen, kein Plus); Neuaufstellen ohne Tausch, andere Regeln für Portfolio-Trader und Sparplan (22.12.2026, kein Plus); Arbitrage/MEV, Sniping, Copy-Trading, Grid-Trading; Hydrex, Alien Base, Arrowfarm, Metric;
Uniswap-V4-Pools, deren Hook bei Ein- und Auszahlungen mitredet oder mehr als 3 % je Tausch nimmt; ETH/WETH-Pools. (V4-Pools mit den
übrigen Hooks sind seit 1.66.3 drin, auf Wunsch des Nutzers.) Seit 1.60.0 auch: Trader Joe (27 Pools, 3,7 Mio. $ TVL, eigenes Modell), Logos aus `app.js`
auslagern (nur 40 ms).
